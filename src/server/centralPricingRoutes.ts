import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  inventoryBalances,
  inventoryMovements,
  inventoryStocks,
  orderItems,
  pricingBundleItems,
  pricingBundles,
  pricingChangeLogs,
  pricingChangeProposals,
  pricingPromotionUsages,
  pricingPromotions,
  productBrands,
  productCategories,
  productHppProfiles,
  productImages,
  productPriceSchedules,
  productPrices,
  products,
  productVariants,
  suppliers,
  systemSettings,
  users,
  warehouses,
} from '../db/schema';
import {
  applyPriceRounding,
  calculateProcurementOrUmkmHpp,
  calculateProductHppFromBreakdown,
  canTransitionPriceProposal,
  COST_ALLOCATION_METHODS,
  DEFAULT_CENTRAL_PRICING_POLICY,
  evaluatePricingEligibility,
  evaluatePromotionForOrderLines,
  HPP_COMPLETENESS_STATUSES,
  PRODUCT_SOURCE_TYPES,
  PROMO_BURDEN_BEARERS,
  resolvePromoCostSplit,
  ROUNDING_MODES,
  simulateCentralPricing,
  simulateMultiScenarioPricing,
  validatePhysicalProductKind,
  validatePromotionMarginGuard,
  type CentralPricingPolicy,
  type CostAllocationMethod,
  type HppCompletenessStatus,
  type PriceProposalStatus,
  type ProductSourceType,
  type PromoBurdenBearer,
  type RoundingMode,
} from '../shared/centralPricing';
import {
  OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
  validateProductAffiliateEligibility,
} from '../shared/commissionWallet';
import {
  generateOperationalCode,
  PRODUCT_STATUSES,
  validateSkuCode,
} from '../shared/operations';
import {
  detectProductDuplicates,
  slugifyIndonesianProductName,
} from '../shared/productWizard';
import { normalizeSlug } from './auth';
import {
  activateDuePriceSchedules,
  applyApprovedProposalToCatalog,
  getCentralPricingPolicy,
  loadActiveCustomerBundlesPublic,
  loadActivePricingContext,
  resolveProductTierWithContext,
} from './centralPricingHelpers';
import { requireEnterprisePermission } from './enterpriseAdminRoutes';
import { emitAdminNotification } from './enterpriseNotifications';
import {
  requireSameOriginForCookieMutation,
  resolveSessionUser,
  writeAuditLog,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';

function requireSuperAdminOnly(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = req.authUser;
  if (!user) {
    return res.status(401).json({ ok: false, message: 'Autentikasi diperlukan.' });
  }
  const rolesSet = new Set([user.roleCode, ...(user.secondaryRoles ?? [])]);
  if (!rolesSet.has('super_admin')) {
    return res.status(403).json({
      ok: false,
      message: 'Akses ditolak: hanya Super Admin PT AINK JAYA SEJAHTERA yang diizinkan melakukan tindakan ini.',
    });
  }
  return next();
}

function requireFinanceOrSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = req.authUser;
  if (!user) {
    return res.status(401).json({ ok: false, message: 'Autentikasi diperlukan.' });
  }
  const rolesSet = new Set([user.roleCode, ...(user.secondaryRoles ?? [])]);
  if (!rolesSet.has('super_admin') && !rolesSet.has('finance_officer')) {
    return res.status(403).json({
      ok: false,
      message: 'Akses ditolak: pemeriksaan HPP dan kelayakan margin membutuhkan peran Admin Keuangan atau Super Admin.',
    });
  }
  return next();
}

async function isSkuUsedElsewhere(
  db: DbInstance,
  sku: string,
  excludeProductId?: string
): Promise<boolean> {
  const pRows = await db
    .select({ id: products.id })
    .from(products)
    .where(excludeProductId ? and(eq(products.sku, sku), ne(products.id, excludeProductId)) : eq(products.sku, sku))
    .limit(1);
  if (pRows.length > 0) return true;
  const vRows = await db
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(eq(productVariants.sku, sku))
    .limit(1);
  return vRows.length > 0;
}

async function syncPromoToPosSettings(db: DbInstance) {
  try {
    const activePromos = await db
      .select()
      .from(pricingPromotions)
      .where(eq(pricingPromotions.status, 'active'));

    const serialized = activePromos
      .filter((p) => Boolean(p.code) && (p.channelScope === 'all' || p.channelScope === 'hub_pos'))
      .map((p) => ({
        code: String(p.code).toUpperCase(),
        label: p.name,
        discountType: p.promoType === 'percentage' ? 'percentage' : 'fixed',
        discountValue: p.discountValue,
        maxDiscountAmount: p.maxDiscountAmount ?? undefined,
        minSubtotal: p.minPurchaseAmount ?? 0,
        active: true,
        validFrom: p.startsAt ?? undefined,
        validUntil: p.endsAt ?? undefined,
      }));

    await db
      .insert(systemSettings)
      .values({
        id: 'set_pos_authorized_promos',
        settingGroup: 'orders',
        settingKey: 'pos.authorized_promos',
        valueJson: JSON.stringify(serialized),
        isSensitive: false,
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          valueJson: JSON.stringify(serialized),
          updatedAt: new Date().toISOString(),
        },
      });
  } catch {
    // Non-fatal POS promo sync
  }
}

export function registerCentralPricingRoutes(app: Express) {
  const canViewPricing = requireEnterprisePermission('pricing_management', 'view');
  const canCreatePricing = requireEnterprisePermission('pricing_management', 'create');
  const canUpdatePricing = requireEnterprisePermission('pricing_management', 'update');

  // ---------------------------------------------------------------------------
  // 1. Public & POS Safe Active Promotions / Bundles / Cart Quote (NO HPP / NO HUB PRICE)
  // ---------------------------------------------------------------------------
  app.get('/api/pricing/active-promotions', async (_req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({ ok: true, promotions: [], bundles: [] });
    }
    try {
      const nowIso = new Date().toISOString();
      await activateDuePriceSchedules(db, nowIso);
      const [promos, bundles] = await Promise.all([
        db.select().from(pricingPromotions).where(eq(pricingPromotions.status, 'active')),
        loadActiveCustomerBundlesPublic(db, nowIso),
      ]);
      const nowMs = Date.parse(nowIso);
      const safePromos = promos
        .filter((p) => {
          if (p.maxQuota != null && p.maxQuota > 0 && p.usedQuota >= p.maxQuota) return false;
          if (p.startsAt && Number.isFinite(Date.parse(p.startsAt)) && nowMs < Date.parse(p.startsAt)) return false;
          if (p.endsAt && Number.isFinite(Date.parse(p.endsAt)) && nowMs > Date.parse(p.endsAt)) return false;
          return true;
        })
        .map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          description: p.description,
          promoType: p.promoType,
          discountValue: p.discountValue,
          maxDiscountAmount: p.maxDiscountAmount,
          minPurchaseAmount: p.minPurchaseAmount,
          scopeType: p.scopeType,
          targetCategoryId: p.targetCategoryId,
          targetProductId: p.targetProductId,
          channelScope: p.channelScope,
          startsAt: p.startsAt,
          endsAt: p.endsAt,
        }));
      return res.json({ ok: true, promotions: safePromos, bundles });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        promotions: [],
        bundles: [],
        message: err instanceof Error ? err.message : 'Gagal memuat promosi aktif.',
      });
    }
  });

  app.post('/api/pricing/quote', async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) {
      return res.status(503).json({ ok: false, message: 'Database belum terhubung.' });
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const promoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode.trim() : null;
    const channel = req.body?.channel === 'hub_pos' ? 'hub_pos' : 'website';
    if (rawItems.length === 0) {
      return res.status(400).json({ ok: false, message: 'Item keranjang wajib diisi.' });
    }

    try {
      const sessionUser = await resolveSessionUser(req).catch(() => null);
      const nowIso = new Date().toISOString();
      const prodIds = [...new Set<string>(rawItems.map((i: any) => String(i?.productId ?? '').trim()).filter(Boolean))];
      if (prodIds.length === 0) {
        return res.status(400).json({ ok: false, message: 'Produk tidak valid.' });
      }

      const [prodRows, ctx] = await Promise.all([
        db.select().from(products).where(inArray(products.id, prodIds)),
        loadActivePricingContext(db, prodIds, nowIso),
      ]);
      const prodMap = new Map(prodRows.map((p) => [p.id, p]));

      const isPartner = sessionUser?.partnerProfile?.verificationStatus === 'approved';
      const tier =
        channel === 'website'
          ? sessionUser && sessionUser.roleCode !== 'guest_customer'
            ? isPartner && sessionUser.roleCode === 'reseller'
              ? 'reseller'
              : 'member'
            : 'retail'
          : req.body?.buyerTier === 'reseller'
            ? 'reseller'
            : req.body?.buyerTier === 'member'
              ? 'member'
              : 'retail';

      let subtotalAmount = 0;
      const resolvedItems: Array<{
        productId: string;
        variantId: string | null;
        categoryId: string | null;
        unitPriceAmount: number;
        quantity: number;
        lineTotalAmount: number;
      }> = [];

      for (const it of rawItems) {
        const pid = String(it?.productId ?? '').trim();
        const vid = it?.variantId ? String(it.variantId).trim() : null;
        const qty = Math.max(1, Math.floor(Number(it?.quantity ?? 1)));
        const prod = prodMap.get(pid);
        if (!prod || prod.status !== 'active') {
          return res.status(400).json({ ok: false, message: 'Produk tidak tersedia atau nonaktif.' });
        }
        const resolvedUnit =
          resolveProductTierWithContext({
            candidates: ctx.candidates,
            policy: ctx.policy,
            productId: pid,
            variantId: vid,
            priceType: tier,
            fallbackBasePrice: prod.priceAmount,
            quantity: qty,
            atIso: nowIso,
          }) ??
          resolveProductTierWithContext({
            candidates: ctx.candidates,
            policy: ctx.policy,
            productId: pid,
            variantId: vid,
            priceType: 'retail',
            fallbackBasePrice: prod.priceAmount,
            quantity: qty,
            atIso: nowIso,
          }) ??
          0;
        if (resolvedUnit <= 0) {
          return res.status(400).json({ ok: false, message: `Harga resmi untuk "${prod.name}" belum aktif.` });
        }
        const lineTotal = resolvedUnit * qty;
        subtotalAmount += lineTotal;
        resolvedItems.push({
          productId: pid,
          variantId: vid,
          categoryId: prod.categoryId ?? null,
          unitPriceAmount: resolvedUnit,
          quantity: qty,
          lineTotalAmount: lineTotal,
        });
      }

      const promoEval = evaluatePromotionForOrderLines({
        promotions: ctx.activePromotions,
        promoCode,
        channel,
        subtotalAmount,
        lines: resolvedItems,
        atIso: nowIso,
      });

      if (!promoEval.valid) {
        return res.status(400).json({ ok: false, message: promoEval.reason ?? 'Kode promo tidak berlaku.' });
      }

      return res.json({
        ok: true,
        subtotalAmount,
        discountAmount: promoEval.discountAmount,
        netTotalAmount: Math.max(0, subtotalAmount - promoEval.discountAmount),
        appliedPromo: promoEval.appliedPromo
          ? {
              id: promoEval.appliedPromo.id,
              code: promoEval.appliedPromo.code,
              name: promoEval.appliedPromo.name,
              promoType: promoEval.appliedPromo.promoType,
            }
          : null,
        items: resolvedItems,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menghitung simulasi keranjang.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Super Admin Centralized Pricing Workspace (Protected RBAC; 403 for non-admin/Hub/Affiliate)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/pricing/workspace', canViewPricing, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const nowIso = new Date().toISOString();
      await activateDuePriceSchedules(db, nowIso);
      const policy = await getCentralPricingPolicy(db);

      const [
        cats,
        brandRows,
        prods,
        vars,
        basePrices,
        schedPrices,
        hppRows,
        promos,
        bundles,
        bundleItems,
        proposals,
        logs,
        userRows,
        imgRows,
        balRows,
        whRows,
        stockFallbackRows,
        supplierRows,
      ] = await Promise.all([
        db.select().from(productCategories).orderBy(asc(productCategories.sortOrder), asc(productCategories.name)),
        db.select().from(productBrands).orderBy(desc(productBrands.isOwnBrand), asc(productBrands.name)),
        db.select().from(products).orderBy(desc(products.createdAt), asc(products.name)),
        db.select().from(productVariants).orderBy(asc(productVariants.sortOrder)),
        db.select().from(productPrices),
        db.select().from(productPriceSchedules).orderBy(desc(productPriceSchedules.validFrom)),
        db.select().from(productHppProfiles).orderBy(desc(productHppProfiles.effectiveFrom), desc(productHppProfiles.createdAt)),
        db.select().from(pricingPromotions).orderBy(desc(pricingPromotions.createdAt)),
        db.select().from(pricingBundles).orderBy(desc(pricingBundles.createdAt)),
        db.select().from(pricingBundleItems),
        db.select().from(pricingChangeProposals).orderBy(desc(pricingChangeProposals.createdAt)),
        db.select().from(pricingChangeLogs).orderBy(desc(pricingChangeLogs.createdAt)).limit(200),
        db.select({ id: users.id, email: users.email, fullName: users.fullName }).from(users),
        db.select().from(productImages).orderBy(desc(productImages.isPrimary), asc(productImages.sortOrder)),
        db.select().from(inventoryBalances),
        db.select().from(warehouses).orderBy(asc(warehouses.warehouseType), asc(warehouses.name)),
        db.select().from(inventoryStocks),
        db.select().from(suppliers).orderBy(asc(suppliers.name)),
      ]);

      const catMap = new Map(cats.map((c) => [c.id, c]));
      const brandMap = new Map(brandRows.map((b) => [b.id, b]));
      const userMap = new Map(userRows.map((u) => [u.id, u]));
      const whMap = new Map(whRows.map((w) => [w.id, w]));
      const supplierMap = new Map(supplierRows.map((s) => [s.id, s]));

      const allCandidates = [
        ...schedPrices.map((s) => ({
          id: s.id,
          productId: s.productId,
          variantId: s.variantId,
          priceType: s.priceType,
          amount: s.amount,
          currency: s.currency,
          minQty: s.minQty,
          isActive: Boolean(s.isActive),
          validFrom: s.validFrom,
          validUntil: s.validUntil,
          regionCode: s.regionCode,
        })),
        ...basePrices.map((b) => ({
          id: b.id,
          productId: b.productId,
          variantId: b.variantId,
          priceType: b.priceType,
          amount: b.amount,
          currency: b.currency,
          minQty: b.minQty,
          isActive: Boolean(b.isActive),
          validFrom: b.validFrom,
          validUntil: b.validUntil,
          regionCode: b.regionCode,
        })),
      ];

      const enrichedProducts = prods.map((p) => {
        const activeHpp = hppRows.find(
          (h) => h.productId === p.id && h.variantKey === '__BASE__' && h.status === 'active'
        );
        const hppUnitAmount = activeHpp?.unitHppAmount ?? p.verifiedHppAmount ?? null;
        const sourceType = ((p.sourceType ?? activeHpp?.sourceType ?? 'SELF_PRODUCED') as ProductSourceType);
        const supplierRecord = p.supplierId ? supplierMap.get(p.supplierId) ?? null : null;
        const supplierOrUmkmName =
          p.supplierOrUmkmName ?? activeHpp?.supplierOrUmkmName ?? supplierRecord?.name ?? null;

        let unknownCostFields: string[] = [];
        if (activeHpp?.unknownCostFieldsJson) {
          try {
            const parsedUnknown = JSON.parse(activeHpp.unknownCostFieldsJson);
            if (Array.isArray(parsedUnknown)) {
              unknownCostFields = parsedUnknown.map((x) => String(x));
            }
          } catch {
            unknownCostFields = [];
          }
        }
        const hppCompletenessStatus: HppCompletenessStatus =
          hppUnitAmount != null && hppUnitAmount > 0
            ? ((activeHpp?.hppCompletenessStatus ?? p.hppCompletenessStatus ?? 'VERIFIED') as HppCompletenessStatus)
            : 'BELUM_DIISI';

        const retailPrice = resolveProductTierWithContext({
          candidates: allCandidates,
          policy,
          productId: p.id,
          priceType: 'retail',
          fallbackBasePrice: p.priceAmount,
          atIso: nowIso,
        });
        const memberPrice = resolveProductTierWithContext({
          candidates: allCandidates,
          policy,
          productId: p.id,
          priceType: 'member',
          fallbackBasePrice: null,
          atIso: nowIso,
        });
        const resellerPrice = resolveProductTierWithContext({
          candidates: allCandidates,
          policy,
          productId: p.id,
          priceType: 'reseller',
          fallbackBasePrice: null,
          atIso: nowIso,
        });
        const hubPrice = resolveProductTierWithContext({
          candidates: allCandidates,
          policy,
          productId: p.id,
          priceType: 'hub',
          fallbackBasePrice: null,
          atIso: nowIso,
        });

        const eligibility = evaluatePricingEligibility({
          hppUnitAmount,
          hppCompletenessStatus,
          sourceType,
          unknownCostFields,
          retailPriceAmount: retailPrice,
          hubPriceAmount: hubPrice,
          companyOpsCostPerUnit: activeHpp?.companyOpsCostPerUnit ?? 0,
          hubDistributionCostPerUnit: activeHpp?.hubDistributionCostPerUnit ?? 0,
          taxAndTransactionFeePerUnit: activeHpp?.taxAndTransactionFeePerUnit ?? 0,
          hubMarginTargetBps: policy.defaultHubMarginTargetBps,
          affiliateCommissionBps: p.commissionRateBps ?? policy.defaultAffiliateCommissionBps,
          roundingMode: policy.roundingMode,
          minCentralContributionAmount: policy.minCentralContributionAmount,
          affiliateCalculationRule: policy.promoAffiliateCalculationRule,
        });
        const simulation = eligibility.simulation;

        const prodImages = imgRows.filter((im) => im.productId === p.id);
        const primaryImage =
          prodImages.find((im) => im.isPrimary)?.imageUrl ?? prodImages[0]?.imageUrl ?? p.imageUrl ?? null;
        const prodBalances = balRows.filter((b) => b.productId === p.id);
        const totalAvailBal = prodBalances.reduce((sum, b) => sum + Number(b.quantityAvailable ?? 0), 0);
        const totalReservedBal = prodBalances.reduce((sum, b) => sum + Number(b.quantityReserved ?? 0), 0);
        const totalIncomingBal = prodBalances.reduce((sum, b) => sum + Number(b.quantityIncoming ?? 0), 0);
        const totalDamagedBal = prodBalances.reduce((sum, b) => sum + Number(b.quantityDamaged ?? 0), 0);
        const totalExpiredBal = prodBalances.reduce((sum, b) => sum + Number(b.quantityExpired ?? 0), 0);
        const fallbackAvail = stockFallbackRows
          .filter((s) => s.productId === p.id)
          .reduce((sum, s) => sum + Number(s.quantityAvailable ?? 0), 0);

        return {
          ...p,
          brandName: p.brandId ? brandMap.get(p.brandId)?.name ?? p.brandName ?? null : p.brandName ?? null,
          sourceType,
          supplierId: p.supplierId ?? activeHpp?.supplierId ?? null,
          supplierOrUmkmName,
          hppCompletenessStatus,
          hppDetailStatus: activeHpp?.hppDetailStatus ?? (unknownCostFields.length > 0 ? 'BELUM_TERPERINCI' : hppUnitAmount ? 'SUDAH_DIHITUNG' : 'BELUM_TERPERINCI'),
          costAllocationMethod: activeHpp?.costAllocationMethod ?? 'equal_unit',
          pricingEligibilityStatus: eligibility.status,
          unknownCostFields,
          imageUrl: primaryImage,
          isFeatured: Boolean(p.isFeatured),
          affiliateEligible: Boolean(p.affiliateEligible),
          categoryName: p.categoryId ? catMap.get(p.categoryId)?.name ?? null : null,
          hppStatus: hppUnitAmount != null && hppUnitAmount > 0 ? 'SET' : 'BELUM DIISI',
          hppUnitAmount,
          activeHppProfile: activeHpp ?? null,
          hppHistory: hppRows.filter((h) => h.productId === p.id),
          retailPrice,
          memberPrice,
          resellerPrice,
          hubPrice,
          variants: vars.filter((v) => v.productId === p.id),
          schedules: schedPrices.filter((s) => s.productId === p.id),
          images: prodImages,
          availableStock: prodBalances.length > 0 ? totalAvailBal : fallbackAvail,
          reservedStock: totalReservedBal,
          incomingStock: totalIncomingBal,
          damagedStock: totalDamagedBal,
          expiredStock: totalExpiredBal,
          stockByWarehouse: prodBalances.map((b) => ({
            warehouseId: b.warehouseId,
            warehouseName: whMap.get(b.warehouseId)?.name ?? b.warehouseId,
            warehouseType: whMap.get(b.warehouseId)?.warehouseType ?? 'main',
            quantityAvailable: Number(b.quantityAvailable ?? 0),
            quantityReserved: Number(b.quantityReserved ?? 0),
            quantityIncoming: Number(b.quantityIncoming ?? 0),
            quantityDamaged: Number(b.quantityDamaged ?? 0),
            quantityExpired: Number(b.quantityExpired ?? 0),
            reorderThreshold: Number(b.reorderThreshold ?? 10),
          })),
          simulation,
          eligibility,
        };
      });

      const activeList = enrichedProducts.filter((p) => p.status === 'active');
      const marginSummary = {
        totalActiveProducts: activeList.length,
        missingHppCount: activeList.filter((p) => p.hppStatus === 'BELUM DIISI').length,
        provisionalHppCount: enrichedProducts.filter(
          (p) => p.hppCompletenessStatus === 'PROVISIONAL' || p.hppCompletenessStatus === 'NEEDS_UPDATE'
        ).length,
        selfProducedCount: enrichedProducts.filter((p) => p.sourceType === 'SELF_PRODUCED').length,
        supplierProductsCount: enrichedProducts.filter((p) => p.sourceType === 'SUPPLIER_PURCHASED').length,
        umkmProductsCount: enrichedProducts.filter((p) => p.sourceType === 'UMKM_LOCAL').length,
        consignmentProductsCount: enrichedProducts.filter((p) => p.sourceType === 'CONSIGNMENT').length,
        layakCount: enrichedProducts.filter((p) => p.eligibility.status === 'LAYAK').length,
        perluTinjauanCount: enrichedProducts.filter((p) => p.eligibility.status === 'PERLU_TINJAUAN').length,
        tidakLayakCount: enrichedProducts.filter((p) => p.eligibility.status === 'TIDAK_LAYAK').length,
        missingHubPriceCount: activeList.filter((p) => p.hubPrice == null || p.hubPrice <= 0).length,
        missingRetailPriceCount: activeList.filter((p) => p.retailPrice == null || p.retailPrice <= 0).length,
        hubMarginBelowTargetCount: activeList.filter(
          (p) => p.simulation.hubGrossMarginPct != null && !p.simulation.hubMarginMeetsTarget
        ).length,
        insufficientCentralContributionCount: activeList.filter(
          (p) =>
            p.simulation.centralNetContributionAfterAllCosts != null &&
            p.simulation.centralNetContributionAfterAllCosts < policy.minCentralContributionAmount
        ).length,
        activePromosCount: promos.filter((pr) => pr.status === 'active').length,
        pendingProposalsCount: proposals.filter(
          (pr) => pr.status === 'PENDING_FINANCE_REVIEW' || pr.status === 'PENDING_SUPER_ADMIN_APPROVAL'
        ).length,
      };

      const prodNameMap = new Map(prods.map((p) => [p.id, { name: p.name, sku: p.sku }]));

      return res.json({
        ok: true,
        policy,
        categories: cats,
        brands: brandRows,
        suppliers: supplierRows.map((s) => ({ ...s, city: s.cityProvince })),
        warehouses: whRows.filter((w) => w.status === 'active'),
        products: enrichedProducts,
        marginSummary,
        promotions: promos,
        bundles: bundles.map((b) => ({
          ...b,
          items: bundleItems
            .filter((bi) => bi.bundleId === b.id)
            .map((bi) => ({
              ...bi,
              productName: prodNameMap.get(bi.productId)?.name ?? bi.productId,
              sku: prodNameMap.get(bi.productId)?.sku ?? null,
            })),
        })),
        proposals: proposals.map((pr) => ({
          ...pr,
          productName: pr.productId ? prodNameMap.get(pr.productId)?.name ?? pr.productId : null,
          productSku: pr.productId ? prodNameMap.get(pr.productId)?.sku ?? null : null,
          proposerName: userMap.get(pr.proposedByUserId)?.fullName ?? pr.proposedByUserId,
          financeReviewerName: pr.financeReviewedByUserId
            ? userMap.get(pr.financeReviewedByUserId)?.fullName ?? pr.financeReviewedByUserId
            : null,
          approverName: pr.approvedByUserId
            ? userMap.get(pr.approvedByUserId)?.fullName ?? pr.approvedByUserId
            : null,
        })),
        historyLogs: logs.map((l) => ({
          ...l,
          productName: l.productId ? prodNameMap.get(l.productId)?.name ?? l.productId : null,
          productSku: l.productId ? prodNameMap.get(l.productId)?.sku ?? null : null,
          actorName: l.actorUserId ? userMap.get(l.actorUserId)?.fullName ?? l.actorEmail : l.actorEmail,
        })),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat pusat pengendalian harga.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Master Product Create / Update (Single Source of Truth)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/pricing/products',
    requireSameOriginForCookieMutation,
    canCreatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const name = String(req.body?.name ?? '').trim();
      const slug = normalizeSlug(String(req.body?.slug ?? name));
      if (name.length < 2 || !slug) {
        return res.status(400).json({ ok: false, message: 'Nama produk dan slug valid wajib diisi.' });
      }
      const rawSku = String(req.body?.sku ?? '').trim();
      let cleanSku: string | null = null;
      if (rawSku) {
        const chk = validateSkuCode(rawSku);
        if (!chk.valid) return res.status(400).json({ ok: false, message: chk.error });
        cleanSku = chk.normalized;
        if (await isSkuUsedElsewhere(db, cleanSku)) {
          return res.status(409).json({ ok: false, message: `SKU "${cleanSku}" sudah digunakan.` });
        }
      }
      const kindCheck = validatePhysicalProductKind(req.body?.productKind);
      if (!kindCheck.valid) {
        return res.status(400).json({ ok: false, message: kindCheck.error });
      }
      const statusRaw = String(req.body?.status ?? 'draft').trim();
      if (!PRODUCT_STATUSES.includes(statusRaw as any)) {
        return res.status(400).json({ ok: false, message: 'Status produk tidak valid.' });
      }
      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      try {
        const brandId = String(req.body?.brandId ?? '').trim() || null;
        let brandName = String(req.body?.brandName ?? '').trim() || null;
        if (brandId && !brandName) {
          const bRows = await db.select({ name: productBrands.name }).from(productBrands).where(eq(productBrands.id, brandId)).limit(1);
          brandName = bRows[0]?.name ?? null;
        }
        await db.insert(products).values({
          id,
          categoryId: String(req.body?.categoryId ?? '').trim() || null,
          brandId,
          brandName,
          productKind: 'physical',
          slug,
          sku: cleanSku,
          barcode: String(req.body?.barcode ?? '').trim() || null,
          name,
          shortDescription: String(req.body?.shortDescription ?? '').trim() || null,
          description: String(req.body?.description ?? '').trim() || null,
          naturalIngredients: String(req.body?.naturalIngredients ?? '').trim() || null,
          packagingInfo: String(req.body?.packagingInfo ?? '').trim() || null,
          storageInstructions: String(req.body?.storageInstructions ?? '').trim() || null,
          unitLabel: String(req.body?.unitLabel ?? '').trim() || null,
          weightVolumeLabel: String(req.body?.weightVolumeLabel ?? '').trim() || null,
          salesStartDate: String(req.body?.salesStartDate ?? '').trim() || null,
          shelfLifeInfo: String(req.body?.shelfLifeInfo ?? '').trim() || null,
          imageUrl: String(req.body?.imageUrl ?? '').trim() || null,
          status: statusRaw,
          priceAmount: null, // Never invent simulated retail price on master creation without HPP & approval
          verifiedHppAmount: null,
          affiliateEligible: false,
          commissionEligibilityStatus: 'not_configured',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        await writeAuditLog(db, actor.id, 'central_master_product_created', 'products', id, {
          name,
          sku: cleanSku,
          barcode: req.body?.barcode ?? null,
          productKind: 'physical',
        });
        return res.status(201).json({
          ok: true,
          id,
          message: `Master produk "${name}" berhasil dibuat (HPP: BELUM DIISI).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat master produk.',
        });
      }
    }
  );

  app.patch(
    '/api/admin/pricing/products/:id',
    requireSameOriginForCookieMutation,
    canUpdatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const productId = String(req.params.id ?? '').trim();
      try {
        const existingRows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
        if (existingRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Produk tidak ditemukan.' });
        }
        const existing = existingRows[0];
        const nowIso = new Date().toISOString();
        const updates: Record<string, unknown> = { updatedAt: nowIso };

        if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
          updates.name = req.body.name.trim();
        }
        if (req.body?.sku !== undefined) {
          const rawSku = String(req.body.sku ?? '').trim();
          if (!rawSku) updates.sku = null;
          else {
            const chk = validateSkuCode(rawSku);
            if (!chk.valid) return res.status(400).json({ ok: false, message: chk.error });
            if (await isSkuUsedElsewhere(db, chk.normalized, productId)) {
              return res.status(409).json({ ok: false, message: `SKU "${chk.normalized}" sudah digunakan.` });
            }
            updates.sku = chk.normalized;
          }
        }
        for (const f of [
          'barcode',
          'categoryId',
          'shortDescription',
          'description',
          'unitLabel',
          'weightVolumeLabel',
          'salesStartDate',
          'shelfLifeInfo',
          'storageInstructions',
          'packagingInfo',
          'imageUrl',
        ] as const) {
          if (req.body?.[f] !== undefined) {
            updates[f] = String(req.body[f] ?? '').trim() || null;
          }
        }
        if (typeof req.body?.status === 'string') {
          const st = req.body.status.trim();
          if (!PRODUCT_STATUSES.includes(st as any)) {
            return res.status(400).json({ ok: false, message: 'Status produk tidak valid.' });
          }
          // Block activating if no retail price and no HPP when strict mode requested? Keep flexible unless affiliateEnabled
          updates.status = st;
        }

        if (req.body?.affiliateEligible !== undefined || req.body?.commissionRateBps !== undefined) {
          const nextEligible =
            typeof req.body?.affiliateEligible === 'boolean'
              ? req.body.affiliateEligible
              : Boolean(existing.affiliateEligible);
          const nextRateBps =
            req.body?.commissionRateBps !== undefined
              ? req.body.commissionRateBps === null || req.body.commissionRateBps === ''
                ? null
                : Math.round(Number(req.body.commissionRateBps))
              : existing.commissionRateBps;
          const affCheck = validateProductAffiliateEligibility({
            priceAmount: existing.priceAmount,
            verifiedHppAmount: existing.verifiedHppAmount,
            affiliateEligible: nextEligible,
            commissionRateBps: nextRateBps,
            defaultRateBps: OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
          });
          if (!affCheck.valid) {
            return res.status(400).json({ ok: false, message: affCheck.error });
          }
          updates.affiliateEligible = nextEligible;
          updates.commissionRateBps = nextRateBps;
          updates.commissionEligibilityStatus = affCheck.eligibilityStatus;
        }

        if (req.body?.productKind !== undefined) {
          const kindCheck = validatePhysicalProductKind(req.body.productKind);
          if (!kindCheck.valid) {
            return res.status(400).json({ ok: false, message: kindCheck.error });
          }
          updates.productKind = 'physical';
        }
        if (req.body?.brandId !== undefined) {
          const bId = String(req.body.brandId ?? '').trim() || null;
          updates.brandId = bId;
          if (bId) {
            const bRows = await db.select({ name: productBrands.name }).from(productBrands).where(eq(productBrands.id, bId)).limit(1);
            updates.brandName = bRows[0]?.name ?? (req.body?.brandName ? String(req.body.brandName).trim() : null);
          } else {
            updates.brandName = req.body?.brandName ? String(req.body.brandName).trim() : null;
          }
        } else if (req.body?.brandName !== undefined) {
          updates.brandName = String(req.body.brandName ?? '').trim() || null;
        }
        await db.update(products).set(updates).where(eq(products.id, productId));
        await writeAuditLog(db, actor.id, 'central_master_product_updated', 'products', productId, updates);
        return res.json({ ok: true, message: 'Data Master Produk berhasil diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui Master Produk.',
        });
      }
    }
  );

  // Archive product instead of hard deleting historical records
  app.post(
    '/api/admin/pricing/products/:id/archive',
    requireSameOriginForCookieMutation,
    canUpdatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const productId = String(req.params.id ?? '').trim();
      try {
        const existing = await db.select().from(products).where(eq(products.id, productId)).limit(1);
        if (existing.length === 0) {
          return res.status(404).json({ ok: false, message: 'Produk tidak ditemukan.' });
        }
        const nowIso = new Date().toISOString();
        await db
          .update(products)
          .set({ status: 'archived', archivedAt: nowIso, updatedAt: nowIso })
          .where(eq(products.id, productId));
        await writeAuditLog(db, actor.id, 'central_product_archived', 'products', productId, {
          name: existing[0].name,
          reason: String(req.body?.reason ?? 'Diarsipkan melalui manajemen produk'),
        });
        return res.json({
          ok: true,
          message: `Produk "${existing[0].name}" diarsipkan. Seluruh riwayat transaksi, HPP, dan stok tetap tersimpan aman.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengarsipkan produk.',
        });
      }
    }
  );

  app.delete(
    '/api/admin/pricing/products/:id',
    requireSameOriginForCookieMutation,
    canUpdatePricing,
    requireSuperAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const productId = String(req.params.id ?? '').trim();
      try {
        const [orderRefs, moveRefs, hppRefs] = await Promise.all([
          db.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.productId, productId)).limit(1),
          db.select({ id: inventoryMovements.id }).from(inventoryMovements).where(eq(inventoryMovements.productId, productId)).limit(1),
          db.select({ id: productHppProfiles.id }).from(productHppProfiles).where(eq(productHppProfiles.productId, productId)).limit(1),
        ]);
        if (orderRefs.length > 0 || moveRefs.length > 0 || hppRefs.length > 0) {
          return res.status(409).json({
            ok: false,
            message:
              'Produk memiliki riwayat transaksi, mutasi stok, atau HPP historis sehingga tidak dapat dihapus permanen. Gunakan Arsipkan Produk.',
          });
        }
        await db.update(products).set({ status: 'archived', archivedAt: new Date().toISOString() }).where(eq(products.id, productId));
        return res.json({
          ok: true,
          message: 'Produk dipindahkan ke arsip demi integritas audit sistem.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses pengarsipan produk.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3A. Unified 6-Step Product Wizard Endpoints (Duplicate Check & Atomic Save)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/pricing/check-duplicate', canViewPricing, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const name = String(req.query.name ?? '').trim();
    const sku = String(req.query.sku ?? '').trim();
    const slug = String(req.query.slug ?? '').trim();
    const barcode = String(req.query.barcode ?? '').trim();
    const excludeProductId = String(req.query.excludeProductId ?? '').trim() || null;

    try {
      const existingProducts = await db
        .select({
          id: products.id,
          name: products.name,
          sku: products.sku,
          slug: products.slug,
          barcode: products.barcode,
        })
        .from(products);

      const dup = detectProductDuplicates({
        name,
        sku,
        slug,
        barcode,
        editingProductId: excludeProductId,
        existingProducts,
      });

      return res.json({ ok: true, ...dup });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memeriksa duplikasi produk.',
      });
    }
  });

  app.post(
    '/api/admin/pricing/wizard-save',
    requireSameOriginForCookieMutation,
    canCreatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rolesSet = new Set([actor.roleCode, ...(actor.secondaryRoles ?? [])]);
      const isSuperAdmin = rolesSet.has('super_admin');
      const policy = await getCentralPricingPolicy(db);

      const kindCheck = validatePhysicalProductKind(req.body?.productKind);
      if (!kindCheck.valid) {
        return res.status(400).json({ ok: false, message: kindCheck.error });
      }

      const editingProductId = String(req.body?.editingProductId ?? '').trim() || null;
      const modeRaw = String(req.body?.mode ?? 'draft').trim(); // 'draft' | 'save' | 'submit_approval' | 'publish'
      const mode = modeRaw === 'publish' || modeRaw === 'submit_approval' ? modeRaw : 'draft';

      if (mode === 'publish' && !isSuperAdmin) {
        return res.status(403).json({
          ok: false,
          message: 'Hanya Super Admin PT AINK JAYA SEJAHTERA yang dapat menerbitkan produk & harga secara langsung.',
        });
      }

      const name = String(req.body?.name ?? '').trim();
      const rawSlug = String(req.body?.slug ?? '').trim() || slugifyIndonesianProductName(name);
      const slug = normalizeSlug(rawSlug || name);
      if (name.length < 2 || !slug) {
        return res.status(400).json({ ok: false, message: 'Nama produk (min. 2 karakter) dan slug valid wajib diisi.' });
      }

      const rawSku = String(req.body?.sku ?? '').trim();
      let cleanSku: string | null = null;
      if (rawSku) {
        const chk = validateSkuCode(rawSku);
        if (!chk.valid) {
          return res.status(400).json({ ok: false, message: 'Format SKU tidak valid (gunakan huruf besar, angka, atau tanda hubung).' });
        }
        cleanSku = chk.normalized;
      }

      const barcode = String(req.body?.barcode ?? '').trim() || null;

      try {
        const allProducts = await db
          .select({
            id: products.id,
            name: products.name,
            sku: products.sku,
            slug: products.slug,
            barcode: products.barcode,
          })
          .from(products);

        const dup = detectProductDuplicates({
          name,
          sku: cleanSku ?? '',
          slug,
          barcode: barcode ?? '',
          editingProductId,
          existingProducts: allProducts,
        });

        if (dup.hasBlockingDuplicate) {
          return res.status(409).json({
            ok: false,
            message: dup.messages[0] ?? 'Kode SKU atau slug produk sudah terdaftar.',
          });
        }

        if (cleanSku && (await isSkuUsedElsewhere(db, cleanSku, editingProductId ?? undefined))) {
          return res.status(409).json({
            ok: false,
            message: `Kode SKU "${cleanSku}" sudah digunakan produk atau varian lain.`,
          });
        }

        const existingRows = editingProductId
          ? await db.select().from(products).where(eq(products.id, editingProductId)).limit(1)
          : [];
        if (editingProductId && existingRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Produk yang akan diperbarui tidak ditemukan.' });
        }
        const existingProd = existingRows[0] ?? null;

        const brandIdRaw =
          req.body?.brandId !== undefined
            ? String(req.body.brandId ?? '').trim() || null
            : existingProd?.brandId ?? null;
        let brandName =
          req.body?.brandName !== undefined
            ? String(req.body.brandName ?? '').trim() || null
            : existingProd?.brandName ?? null;
        if (brandIdRaw && !brandName) {
          const bRows = await db
            .select({ name: productBrands.name })
            .from(productBrands)
            .where(eq(productBrands.id, brandIdRaw))
            .limit(1);
          if (bRows[0]?.name) brandName = bRows[0].name;
        }

        const sourceTypeRaw = String(req.body?.sourceType ?? existingProd?.sourceType ?? 'SELF_PRODUCED').trim();
        const sourceType: ProductSourceType = PRODUCT_SOURCE_TYPES.includes(sourceTypeRaw as any)
          ? (sourceTypeRaw as ProductSourceType)
          : 'SELF_PRODUCED';
        const supplierIdRaw =
          req.body?.supplierId !== undefined
            ? String(req.body.supplierId ?? '').trim() || null
            : existingProd?.supplierId ?? null;
        let supplierOrUmkmName =
          req.body?.supplierOrUmkmName !== undefined
            ? String(req.body.supplierOrUmkmName ?? '').trim() || null
            : existingProd?.supplierOrUmkmName ?? null;
        if (supplierIdRaw && !supplierOrUmkmName) {
          const sRows = await db
            .select({ name: suppliers.name })
            .from(suppliers)
            .where(eq(suppliers.id, supplierIdRaw))
            .limit(1);
          if (sRows[0]?.name) supplierOrUmkmName = sRows[0].name;
        }
        const consignmentPartnerName =
          req.body?.consignmentPartnerName !== undefined
            ? String(req.body.consignmentPartnerName ?? '').trim() || null
            : existingProd?.consignmentPartnerName ?? null;
        const consignmentCommissionBps =
          req.body?.consignmentCommissionBps !== undefined && String(req.body.consignmentCommissionBps).trim() !== ''
            ? Math.max(0, Math.min(9000, Math.round(Number(req.body.consignmentCommissionBps))))
            : existingProd?.consignmentCommissionBps ?? null;
        const consignmentSettlementDays =
          req.body?.consignmentSettlementDays !== undefined && String(req.body.consignmentSettlementDays).trim() !== ''
            ? Math.max(1, Math.round(Number(req.body.consignmentSettlementDays)))
            : existingProd?.consignmentSettlementDays ?? null;

        // Parse source-aware HPP section if provided
        const hasHppInput = Boolean(req.body?.hpp && typeof req.body.hpp === 'object' && req.body.hpp.enabled);
        let parsedUnitHpp: number | null = null;
        let parsedTotalCost = 0;
        let parsedBatchUnits = 1;
        let parsedSellableUnits = 1;
        let parsedCompleteness: HppCompletenessStatus =
          existingProd?.verifiedHppAmount && existingProd.verifiedHppAmount > 0
            ? ((existingProd.hppCompletenessStatus as HppCompletenessStatus) ?? 'VERIFIED')
            : 'BELUM_DIISI';
        let parsedUnknownCostFields: string[] = [];
        let hppPayloadObject: Record<string, unknown> | null = null;

        const parseNullableCostBody = (v: unknown): number | null => {
          if (v === null || v === undefined || String(v).trim() === '') return null;
          const n = Math.round(Number(v));
          return Number.isFinite(n) ? n : null;
        };

        if (hasHppInput) {
          const h = req.body.hpp;
          const hSourceRaw = String(h.sourceType ?? sourceType).trim();
          const hSourceType: ProductSourceType = PRODUCT_SOURCE_TYPES.includes(hSourceRaw as any)
            ? (hSourceRaw as ProductSourceType)
            : sourceType;
          const allocRaw = String(h.costAllocationMethod ?? 'equal_unit').trim();
          const costAllocationMethod: CostAllocationMethod = COST_ALLOCATION_METHODS.includes(allocRaw as any)
            ? (allocRaw as CostAllocationMethod)
            : 'equal_unit';

          if (hSourceType === 'SUPPLIER_PURCHASED' || hSourceType === 'UMKM_LOCAL' || hSourceType === 'CONSIGNMENT') {
            const procCalc = calculateProcurementOrUmkmHpp({
              sourceType: hSourceType,
              purchasePricePerUnit: Number(h.purchasePricePerUnit ?? 0),
              purchaseUnitLabel: String(h.purchaseUnitLabel ?? req.body?.unitLabel ?? 'Unit'),
              unitsPerPurchasePack: Number(h.unitsPerPurchasePack ?? 1),
              purchaseQty: Number(h.purchaseQty ?? 1),
              purchaseDiscountAmount: Number(h.purchaseDiscountAmount ?? 0),
              freightCost: parseNullableCostBody(h.freightCost),
              repackagingCost: parseNullableCostBody(h.repackagingCost),
              handlingCost: parseNullableCostBody(h.handlingCost),
              otherDirectCost: parseNullableCostBody(h.otherDirectCost),
              companyOpsCostPerUnit: Number(h.companyOpsCostPerUnit ?? 0),
              hubDistributionCostPerUnit: Number(h.hubDistributionCostPerUnit ?? 0),
              taxAndTransactionFeePerUnit: Number(h.taxAndTransactionFeePerUnit ?? 0),
              requestedCompletenessStatus: HPP_COMPLETENESS_STATUSES.includes(h.requestedCompletenessStatus)
                ? h.requestedCompletenessStatus
                : undefined,
            });
            if (!procCalc.valid) {
              return res.status(400).json({ ok: false, message: procCalc.error ?? 'Perhitungan modal/HPP belum valid.' });
            }
            parsedUnitHpp = procCalc.unitHppAmount;
            parsedTotalCost = procCalc.netPurchaseTotal + procCalc.knownDirectCostsTotal;
            parsedBatchUnits = procCalc.totalSellableUnits;
            parsedSellableUnits = procCalc.totalSellableUnits;
            parsedCompleteness = procCalc.hppCompletenessStatus;
            parsedUnknownCostFields = procCalc.unknownCostFields;
            hppPayloadObject = {
              sourceType: hSourceType,
              hppCompletenessStatus: procCalc.hppCompletenessStatus,
              hppDetailStatus: procCalc.hppDetailStatus,
              costAllocationMethod,
              supplierId: supplierIdRaw,
              supplierOrUmkmName,
              consignmentPartnerName,
              consignmentCommissionBps,
              consignmentSettlementDays,
              consignmentShareBps: consignmentCommissionBps,
              consignmentPayoutAmount: parsedUnitHpp,
              purchaseUnitLabel: procCalc.purchaseUnitLabel,
              unitsPerPurchasePack: procCalc.unitsPerPurchasePack,
              purchasePricePerUnit: Math.round(Number(h.purchasePricePerUnit ?? 0)),
              purchaseQty: procCalc.purchaseQty,
              purchaseDiscountAmount: procCalc.purchaseDiscountAmount,
              freightCost: procCalc.freightCost,
              repackagingCost: procCalc.repackagingCost,
              handlingCost: procCalc.handlingCost,
              otherDirectCost: procCalc.otherDirectCost,
              purchaseDate: h.purchaseDate ? String(h.purchaseDate).trim() : null,
              proofUrl: h.proofUrl ? String(h.proofUrl).trim() : null,
              agreementNotes: h.agreementNotes ? String(h.agreementNotes).trim() : null,
              unknownCostFields: procCalc.unknownCostFields,
              rawMaterialMainCost: procCalc.netPurchaseTotal,
              rawMaterialAuxCost: 0,
              packagingPrimaryCost: procCalc.repackagingCost ?? 0,
              packagingSecondaryLabelCost: 0,
              directLaborCost: 0,
              productionUtilitiesCost: 0,
              equipmentDepreciationCost: 0,
              qualityControlCost: procCalc.handlingCost ?? 0,
              productionWasteCost: 0,
              otherProductionCost: (procCalc.freightCost ?? 0) + (procCalc.otherDirectCost ?? 0),
              batchOutputUnits: parsedBatchUnits,
              sellableUnits: parsedSellableUnits,
              totalProductionCost: parsedTotalCost,
              unitHppAmount: parsedUnitHpp,
              companyOpsCostPerUnit: Math.max(0, Math.round(Number(h.companyOpsCostPerUnit ?? 0))),
              hubDistributionCostPerUnit: Math.max(0, Math.round(Number(h.hubDistributionCostPerUnit ?? 0))),
              taxAndTransactionFeePerUnit: Math.max(0, Math.round(Number(h.taxAndTransactionFeePerUnit ?? 0))),
            };
          } else {
            const selfCalc = calculateProductHppFromBreakdown({
              rawMaterialMainCost: Number(h.rawMaterialMainCost ?? 0),
              rawMaterialAuxCost: Number(h.rawMaterialAuxCost ?? 0),
              packagingPrimaryCost: Number(h.packagingPrimaryCost ?? 0),
              packagingSecondaryLabelCost: Number(h.packagingSecondaryLabelCost ?? 0),
              directLaborCost: Number(h.directLaborCost ?? 0),
              productionUtilitiesCost: Number(h.productionUtilitiesCost ?? 0),
              equipmentDepreciationCost: Number(h.equipmentDepreciationCost ?? 0),
              qualityControlCost: Number(h.qualityControlCost ?? 0),
              productionWasteCost: Number(h.productionWasteCost ?? 0),
              otherProductionCost: Number(h.otherProductionCost ?? 0),
              batchOutputUnits: Number(h.batchOutputUnits ?? 0),
              sellableUnits: Number(h.sellableUnits ?? 0),
              companyOpsCostPerUnit: Number(h.companyOpsCostPerUnit ?? 0),
              hubDistributionCostPerUnit: Number(h.hubDistributionCostPerUnit ?? 0),
              taxAndTransactionFeePerUnit: Number(h.taxAndTransactionFeePerUnit ?? 0),
            });
            if (!selfCalc.valid) {
              return res.status(400).json({ ok: false, message: selfCalc.error ?? 'Perhitungan HPP belum valid.' });
            }
            parsedUnitHpp = selfCalc.unitHppAmount;
            parsedTotalCost = selfCalc.totalProductionCost;
            parsedBatchUnits = selfCalc.batchOutputUnits;
            parsedSellableUnits = selfCalc.sellableUnits;
            parsedCompleteness =
              h.requestedCompletenessStatus === 'PROVISIONAL' || h.requestedCompletenessStatus === 'NEEDS_UPDATE'
                ? h.requestedCompletenessStatus
                : 'VERIFIED';
            hppPayloadObject = {
              sourceType: 'SELF_PRODUCED',
              hppCompletenessStatus: parsedCompleteness,
              hppDetailStatus: 'SUDAH_DIHITUNG',
              costAllocationMethod,
              unknownCostFields: [],
              ...selfCalc.breakdown,
              batchOutputUnits: selfCalc.batchOutputUnits,
              sellableUnits: selfCalc.sellableUnits,
              totalProductionCost: selfCalc.totalProductionCost,
              unitHppAmount: selfCalc.unitHppAmount,
              companyOpsCostPerUnit: Math.max(0, Math.round(Number(h.companyOpsCostPerUnit ?? 0))),
              hubDistributionCostPerUnit: Math.max(0, Math.round(Number(h.hubDistributionCostPerUnit ?? 0))),
              taxAndTransactionFeePerUnit: Math.max(0, Math.round(Number(h.taxAndTransactionFeePerUnit ?? 0))),
            };
          }
        }

        const effectiveHppAmount =
          mode === 'publish' && parsedUnitHpp != null
            ? parsedUnitHpp
            : existingProd?.verifiedHppAmount ?? parsedUnitHpp;

        // Parse Pricing section
        const pricingObj = req.body?.pricing && typeof req.body.pricing === 'object' ? req.body.pricing : {};
        const parseOptPrice = (val: unknown): number | null => {
          if (val == null || String(val).trim() === '') return null;
          const n = Math.round(Number(val));
          return Number.isFinite(n) && n > 0 ? n : -1;
        };

        const retailAmount = parseOptPrice(pricingObj.retailPrice);
        const memberAmount = parseOptPrice(pricingObj.memberPrice);
        const resellerAmount = parseOptPrice(pricingObj.resellerPrice);
        const hubAmount = parseOptPrice(pricingObj.hubPrice);

        for (const [label, v] of [
          ['Harga Jual Resmi', retailAmount],
          ['Harga Member', memberAmount],
          ['Harga Reseller', resellerAmount],
          ['Harga Pengadaan Hub', hubAmount],
        ] as const) {
          if (v === -1) {
            return res.status(400).json({ ok: false, message: `${label} harus berupa angka lebih dari Rp 0.` });
          }
        }

        const eligibility = evaluatePricingEligibility({
          hppUnitAmount: effectiveHppAmount,
          hppCompletenessStatus: effectiveHppAmount && effectiveHppAmount > 0 ? parsedCompleteness : 'BELUM_DIISI',
          sourceType,
          unknownCostFields: parsedUnknownCostFields,
          retailPriceAmount: retailAmount,
          hubPriceAmount: hubAmount,
          companyOpsCostPerUnit: Number(req.body?.hpp?.companyOpsCostPerUnit ?? 0),
          hubDistributionCostPerUnit: Number(req.body?.hpp?.hubDistributionCostPerUnit ?? 0),
          taxAndTransactionFeePerUnit: Number(req.body?.hpp?.taxAndTransactionFeePerUnit ?? 0),
          hubMarginTargetBps: policy.defaultHubMarginTargetBps,
          affiliateCommissionBps: pricingObj.commissionRateBps
            ? Number(pricingObj.commissionRateBps)
            : policy.defaultAffiliateCommissionBps,
          roundingMode: policy.roundingMode,
          minCentralContributionAmount: policy.minCentralContributionAmount,
          affiliateCalculationRule: policy.promoAffiliateCalculationRule,
        });

        // Publish guard: never allow publish with missing HPP or missing retail/hub price or TIDAK_LAYAK feasibility
        if (mode === 'publish') {
          if (!effectiveHppAmount || effectiveHppAmount <= 0) {
            return res.status(400).json({
              ok: false,
              message: 'Produk tidak dapat diterbitkan sebelum HPP atau modal beli per unit diisi.',
            });
          }
          if (!retailAmount || !hubAmount) {
            return res.status(400).json({
              ok: false,
              message: 'Harga Jual Resmi dan Harga Pengadaan DGOINKS HUB wajib diisi sebelum diterbitkan.',
            });
          }
          if (eligibility.status === 'TIDAK_LAYAK') {
            const firstCritical = eligibility.checks.find((c) => c.severity === 'critical');
            return res.status(400).json({
              ok: false,
              message: firstCritical?.detail ?? 'Struktur harga belum memenuhi syarat kelayakan perusahaan.',
            });
          }
        }

        const requestedStatus = String(req.body?.status ?? 'draft').trim();
        const finalStatus =
          mode === 'publish'
            ? 'active'
            : mode === 'submit_approval'
              ? existingProd?.status === 'active'
                ? 'active'
                : 'draft'
              : PRODUCT_STATUSES.includes(requestedStatus as any)
                ? requestedStatus === 'active' && !isSuperAdmin && (!effectiveHppAmount || !retailAmount)
                  ? 'draft'
                  : requestedStatus
                : 'draft';

        const nowIso = new Date().toISOString();
        const productId = editingProductId ?? crypto.randomUUID();
        const primaryImageUrl = String(req.body?.imageUrl ?? '').trim() || null;
        const rawGallery = Array.isArray(req.body?.galleryUrls)
          ? (req.body.galleryUrls as unknown[]).map((u) => String(u ?? '').trim()).filter(Boolean)
          : [];
        const uniqueImages = Array.from(
          new Set([primaryImageUrl, ...rawGallery].filter((u): u is string => Boolean(u)))
        );

        const affiliateEligibleRequested =
          pricingObj.affiliateEligible !== undefined ? Boolean(pricingObj.affiliateEligible) : false;
        const commBpsRaw = pricingObj.commissionRateBps;
        const commissionRateBps =
          commBpsRaw != null && String(commBpsRaw).trim() !== '' ? Math.round(Number(commBpsRaw)) : null;

        const hppForAffCheck = effectiveHppAmount ?? parsedUnitHpp;
        const retailForAffCheck = retailAmount ?? existingProd?.priceAmount ?? null;
        let affiliateEligible = false;
        let commissionEligibilityStatus = existingProd?.commissionEligibilityStatus ?? 'not_configured';
        let affiliateIneligibleReason: string | null = existingProd?.affiliateIneligibleReason ?? null;
        if (affiliateEligibleRequested && hppForAffCheck && retailForAffCheck) {
          const affCheck = validateProductAffiliateEligibility({
            priceAmount: retailForAffCheck,
            verifiedHppAmount: hppForAffCheck,
            affiliateEligible: true,
            commissionRateBps,
            defaultRateBps: policy.defaultAffiliateCommissionBps,
          });
          if (affCheck.valid) {
            affiliateEligible = true;
            commissionEligibilityStatus = affCheck.eligibilityStatus;
            affiliateIneligibleReason = null;
          } else {
            affiliateEligible = false;
            commissionEligibilityStatus = affCheck.eligibilityStatus;
            affiliateIneligibleReason = affCheck.error ?? 'Margin tidak mencukupi untuk Affiliate.';
          }
        } else if (!affiliateEligibleRequested) {
          affiliateEligible = false;
          commissionEligibilityStatus = 'not_configured';
          affiliateIneligibleReason = null;
        }

        // Step 1: Upsert core product row
        if (existingProd) {
          await db
            .update(products)
            .set({
              categoryId: String(req.body?.categoryId ?? '').trim() || null,
              brandId: brandIdRaw,
              brandName,
              productKind: 'physical',
              sourceType,
              supplierId: supplierIdRaw,
              supplierOrUmkmName,
              consignmentPartnerName,
              consignmentCommissionBps,
              consignmentSettlementDays,
              hppCompletenessStatus: parsedUnitHpp ? parsedCompleteness : existingProd.hppCompletenessStatus,
              pricingEligibilityStatus: eligibility.status,
              slug,
              sku: cleanSku,
              barcode,
              name,
              shortDescription: String(req.body?.shortDescription ?? '').trim() || null,
              description: String(req.body?.description ?? '').trim() || null,
              naturalIngredients: String(req.body?.naturalIngredients ?? '').trim() || null,
              nutritionInfo: String(req.body?.nutritionInfo ?? '').trim() || null,
              verifiedBenefits: String(req.body?.verifiedBenefits ?? '').trim() || null,
              intendedUse: String(req.body?.intendedUse ?? '').trim() || null,
              packagingInfo: String(req.body?.packagingInfo ?? '').trim() || null,
              storageInstructions: String(req.body?.storageInstructions ?? '').trim() || null,
              originInfo: String(req.body?.originInfo ?? '').trim() || null,
              halalReference: String(req.body?.halalReference ?? '').trim() || null,
              unitLabel: String(req.body?.unitLabel ?? '').trim() || null,
              weightVolumeLabel: String(req.body?.weightVolumeLabel ?? '').trim() || null,
              salesStartDate: String(req.body?.salesStartDate ?? '').trim() || null,
              shelfLifeInfo: String(req.body?.shelfLifeInfo ?? '').trim() || null,
              imageUrl: primaryImageUrl ?? uniqueImages[0] ?? null,
              galleryImagesJson: uniqueImages.length > 0 ? JSON.stringify(uniqueImages) : null,
              isFeatured: Boolean(req.body?.isFeatured),
              status: finalStatus,
              affiliateEligible,
              commissionRateBps,
              commissionEligibilityStatus,
              affiliateIneligibleReason,
              archivedAt: finalStatus === 'archived' ? nowIso : null,
              updatedAt: nowIso,
            })
            .where(eq(products.id, productId));
        } else {
          await db.insert(products).values({
            id: productId,
            categoryId: String(req.body?.categoryId ?? '').trim() || null,
            brandId: brandIdRaw,
            brandName,
            productKind: 'physical',
            sourceType,
            supplierId: supplierIdRaw,
            supplierOrUmkmName,
            consignmentPartnerName,
            consignmentCommissionBps,
            consignmentSettlementDays,
            hppCompletenessStatus: parsedUnitHpp ? parsedCompleteness : 'BELUM_DIISI',
            pricingEligibilityStatus: eligibility.status,
            slug,
            sku: cleanSku,
            barcode,
            name,
            shortDescription: String(req.body?.shortDescription ?? '').trim() || null,
            description: String(req.body?.description ?? '').trim() || null,
            naturalIngredients: String(req.body?.naturalIngredients ?? '').trim() || null,
            nutritionInfo: String(req.body?.nutritionInfo ?? '').trim() || null,
            verifiedBenefits: String(req.body?.verifiedBenefits ?? '').trim() || null,
            intendedUse: String(req.body?.intendedUse ?? '').trim() || null,
            packagingInfo: String(req.body?.packagingInfo ?? '').trim() || null,
            storageInstructions: String(req.body?.storageInstructions ?? '').trim() || null,
            originInfo: String(req.body?.originInfo ?? '').trim() || null,
            halalReference: String(req.body?.halalReference ?? '').trim() || null,
            unitLabel: String(req.body?.unitLabel ?? '').trim() || null,
            weightVolumeLabel: String(req.body?.weightVolumeLabel ?? '').trim() || null,
            salesStartDate: String(req.body?.salesStartDate ?? '').trim() || null,
            shelfLifeInfo: String(req.body?.shelfLifeInfo ?? '').trim() || null,
            imageUrl: primaryImageUrl ?? uniqueImages[0] ?? null,
            galleryImagesJson: uniqueImages.length > 0 ? JSON.stringify(uniqueImages) : null,
            isFeatured: Boolean(req.body?.isFeatured),
            status: finalStatus,
            priceAmount: null,
            verifiedHppAmount: null,
            affiliateEligible,
            commissionRateBps,
            commissionEligibilityStatus,
            affiliateIneligibleReason,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        // Step 2: Sync product_images cleanly when images were provided
        if (uniqueImages.length > 0) {
          await db.delete(productImages).where(eq(productImages.productId, productId));
          for (let i = 0; i < uniqueImages.length; i += 1) {
            const url = uniqueImages[i];
            await db.insert(productImages).values({
              id: crypto.randomUUID(),
              productId,
              variantId: null,
              imageUrl: url,
              storagePath: url.startsWith('/uploads/') ? url : null,
              altText: name,
              isPrimary: i === 0,
              sortOrder: i,
            });
          }
        }

        // Step 3: Submit / Apply HPP if supplied
        const createdProposalNumbers: string[] = [];
        const hppSubmitDirect = mode === 'publish' && isSuperAdmin;
        if (parsedUnitHpp != null && hppPayloadObject && (mode === 'publish' || mode === 'submit_approval')) {
          const h = req.body.hpp;
          const proposalId = crypto.randomUUID();
          const proposalNumber = generateOperationalCode('HPP', crypto.randomBytes(3).toString('hex'));
          const hppPayloadJson = JSON.stringify(hppPayloadObject);

          await db.insert(pricingChangeProposals).values({
            id: proposalId,
            proposalNumber,
            proposalType: 'hpp',
            productId,
            variantId: null,
            variantKey: '__BASE__',
            targetPriceType: 'hpp',
            oldAmount: existingProd?.verifiedHppAmount ?? null,
            proposedAmount: parsedUnitHpp,
            oldValueJson:
              existingProd?.verifiedHppAmount != null
                ? JSON.stringify({ unitHppAmount: existingProd.verifiedHppAmount })
                : null,
            newValueJson: hppPayloadJson,
            effectiveFrom: nowIso,
            changeReason: String(h.changeReason ?? 'Penetapan HPP melalui Formulir Produk Terpadu').trim(),
            status: hppSubmitDirect ? 'APPROVED' : 'PENDING_FINANCE_REVIEW',
            proposedByUserId: actor.id,
            proposedByRole: actor.roleCode,
            financeReviewedByUserId: hppSubmitDirect ? actor.id : null,
            financeReviewedAt: hppSubmitDirect ? nowIso : null,
            approvedByUserId: hppSubmitDirect ? actor.id : null,
            approvedAt: hppSubmitDirect ? nowIso : null,
          });
          if (hppSubmitDirect) {
            await applyApprovedProposalToCatalog(db, proposalId, nowIso);
          } else {
            createdProposalNumbers.push(proposalNumber);
          }
        }

        // Step 4: Submit / Apply Tier Prices (hub, retail, member, reseller)
        if (mode === 'publish' || mode === 'submit_approval') {
          const priceEntries: Array<{ type: 'hub' | 'retail' | 'member' | 'reseller'; amount: number | null }> = [
            { type: 'hub', amount: hubAmount },
            { type: 'retail', amount: retailAmount },
            { type: 'member', amount: memberAmount },
            { type: 'reseller', amount: resellerAmount },
          ];
          const priceReason =
            String(pricingObj.priceChangeReason ?? 'Penetapan harga resmi melalui Formulir Produk Terpadu').trim();

          for (const entry of priceEntries) {
            if (!entry.amount || entry.amount <= 0) continue;
            const roundedAmount = applyPriceRounding(entry.amount, policy.roundingMode);
            const propId = crypto.randomUUID();
            const propNo = generateOperationalCode('PRC', crypto.randomBytes(3).toString('hex'));
            const directApply = mode === 'publish' && isSuperAdmin;
            const initialStatus: PriceProposalStatus = directApply
              ? 'APPROVED'
              : policy.requireFinanceReviewBeforeSuperAdmin
                ? 'PENDING_FINANCE_REVIEW'
                : 'PENDING_SUPER_ADMIN_APPROVAL';

            await db.insert(pricingChangeProposals).values({
              id: propId,
              proposalNumber: propNo,
              proposalType: entry.type === 'hub' ? 'hub_price' : 'retail_price',
              productId,
              variantId: null,
              variantKey: '__BASE__',
              targetPriceType: entry.type,
              regionCode: null,
              oldAmount: null,
              proposedAmount: roundedAmount,
              oldValueJson: JSON.stringify({ amount: null }),
              newValueJson: JSON.stringify({ amount: roundedAmount, targetPriceType: entry.type }),
              effectiveFrom: nowIso,
              changeReason: priceReason,
              status: initialStatus,
              proposedByUserId: actor.id,
              proposedByRole: actor.roleCode,
              financeReviewedByUserId: directApply ? actor.id : null,
              financeReviewedAt: directApply ? nowIso : null,
              approvedByUserId: directApply ? actor.id : null,
              approvedAt: directApply ? nowIso : null,
            });
            if (directApply) {
              await applyApprovedProposalToCatalog(db, propId, nowIso);
            } else {
              createdProposalNumbers.push(propNo);
            }
          }
        }

        // Step 5: Handle initial or additional warehouse inventory (including damaged/expired tracking)
        const invObj = req.body?.inventory && typeof req.body.inventory === 'object' ? req.body.inventory : {};
        const qtyDelta = Math.max(0, Math.floor(Number(invObj.initialStock ?? 0)));
        const damagedDelta = Math.max(0, Math.floor(Number(invObj.initialDamagedStock ?? 0)));
        const expiredDelta = Math.max(0, Math.floor(Number(invObj.initialExpiredStock ?? 0)));
        const reorderThreshold = Math.max(0, Math.floor(Number(invObj.reorderThreshold ?? 10)));
        const warehouseId = String(invObj.warehouseId ?? 'wh-main-central').trim() || 'wh-main-central';
        if (qtyDelta > 0 || damagedDelta > 0 || expiredDelta > 0) {
          const whRows = await db.select().from(warehouses).where(eq(warehouses.id, warehouseId)).limit(1);
          const whName = whRows[0]?.name ?? 'Gudang Pusat';
          const existingBal = await db
            .select()
            .from(inventoryBalances)
            .where(
              and(
                eq(inventoryBalances.productId, productId),
                eq(inventoryBalances.variantKey, '__BASE__'),
                eq(inventoryBalances.warehouseId, warehouseId)
              )
            )
            .limit(1);

          const beforeQty = Number(existingBal[0]?.quantityAvailable ?? 0);
          const afterQty = beforeQty + qtyDelta;
          const afterDamaged = Number(existingBal[0]?.quantityDamaged ?? 0) + damagedDelta;
          const afterExpired = Number(existingBal[0]?.quantityExpired ?? 0) + expiredDelta;

          if (existingBal.length > 0) {
            await db
              .update(inventoryBalances)
              .set({
                quantityAvailable: afterQty,
                quantityDamaged: afterDamaged,
                quantityExpired: afterExpired,
                reorderThreshold,
                updatedAt: nowIso,
              })
              .where(eq(inventoryBalances.id, existingBal[0].id));
          } else {
            await db.insert(inventoryBalances).values({
              id: crypto.randomUUID(),
              productId,
              variantId: null,
              variantKey: '__BASE__',
              warehouseId,
              quantityAvailable: afterQty,
              quantityReserved: 0,
              quantityIncoming: 0,
              quantityOutgoing: 0,
              quantityDamaged: afterDamaged,
              quantityExpired: afterExpired,
              reorderThreshold,
            });
          }

          if (qtyDelta > 0) {
            const existingStockSummary = await db
              .select()
              .from(inventoryStocks)
              .where(eq(inventoryStocks.productId, productId))
              .limit(1);
            if (existingStockSummary.length > 0) {
              await db
                .update(inventoryStocks)
                .set({
                  quantityAvailable: Number(existingStockSummary[0].quantityAvailable ?? 0) + qtyDelta,
                  updatedAt: nowIso,
                })
                .where(eq(inventoryStocks.id, existingStockSummary[0].id));
            } else {
              await db.insert(inventoryStocks).values({
                id: crypto.randomUUID(),
                productId,
                partnerProfileId: null,
                locationLabel: whName,
                quantityAvailable: qtyDelta,
                quantityReserved: 0,
              });
            }

            await db.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId,
              variantId: null,
              warehouseId,
              movementType: 'adjustment_increase',
              quantityDelta: qtyDelta,
              quantityBefore: beforeQty,
              quantityAfter: afterQty,
              referenceType: 'manual_adjustment',
              referenceId: productId,
              stockOwnerType: 'company',
              reason:
                String(invObj.stockNote ?? '').trim() ||
                (editingProductId ? 'Penambahan stok dari edit produk' : 'Stok awal produk baru'),
              actorUserId: actor.id,
              createdAt: nowIso,
            });
          }

          if (damagedDelta > 0 || expiredDelta > 0) {
            await db.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId,
              variantId: null,
              warehouseId,
              movementType: 'damage_expiry',
              quantityDelta: -(damagedDelta + expiredDelta),
              quantityBefore: afterQty,
              quantityAfter: afterQty,
              referenceType: 'manual_adjustment',
              referenceId: productId,
              stockOwnerType: 'company',
              reason: `Pencatatan stok rusak (${damagedDelta}) & kedaluwarsa (${expiredDelta}) saat input produk`,
              actorUserId: actor.id,
              createdAt: nowIso,
            });
          }
        }

        await writeAuditLog(
          db,
          actor.id,
          editingProductId ? 'central_product_wizard_updated' : 'central_product_wizard_created',
          'products',
          productId,
          {
            mode,
            name,
            sku: cleanSku,
            status: finalStatus,
            qtyDelta,
            proposalsCreated: createdProposalNumbers,
          }
        );

        if (mode === 'publish' || mode === 'submit_approval') {
          await emitAdminNotification(db, {
            category: 'governance',
            title:
              mode === 'publish'
                ? `Produk diterbitkan: ${name}`
                : `Pengajuan produk & harga baru: ${name}`,
            message:
              mode === 'publish'
                ? `${name} (${cleanSku ?? slug}) aktif di Website, POS DGOINKS HUB, dan Inventori.`
                : `${actor.fullName} mengajukan persetujuan HPP/harga untuk ${name} (${createdProposalNumbers.join(', ')}).`,
            severity: mode === 'submit_approval' ? 'warning' : 'info',
            targetEntity: 'products',
            targetId: productId,
            createdByUserId: actor.id,
          });
        }

        return res.status(editingProductId ? 200 : 201).json({
          ok: true,
          id: productId,
          status: finalStatus,
          sourceType,
          hppCompletenessStatus: parsedCompleteness,
          pricingEligibilityStatus: eligibility.status,
          proposalsCreated: createdProposalNumbers,
          message:
            mode === 'publish'
              ? `Produk "${name}" berhasil diterbitkan dan tersinkron ke Website, POS Hub, dan Persediaan.`
              : mode === 'submit_approval'
                ? `Produk "${name}" disimpan dan usulan HPP/harga (${createdProposalNumbers.length} pengajuan) dikirim ke antrean persetujuan.`
                : `Produk "${name}" berhasil disimpan sebagai draf.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan formulir produk terpadu.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3B. Product Category Create / Update (Single product_categories Table)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/pricing/categories',
    requireSameOriginForCookieMutation,
    canCreatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const name = String(req.body?.name ?? '').trim();
      const slug = normalizeSlug(String(req.body?.slug ?? name));
      const description = String(req.body?.description ?? '').trim() || null;
      const sortOrder = Number(req.body?.sortOrder ?? 0) || 0;

      if (name.length < 2 || !slug) {
        return res.status(400).json({ ok: false, message: 'Nama kategori dan slug valid wajib diisi.' });
      }
      try {
        const id = crypto.randomUUID();
        await db.insert(productCategories).values({
          id,
          slug,
          name,
          description,
          sortOrder,
          status: 'active',
          isActive: true,
        });
        await writeAuditLog(db, actor.id, 'central_category_created', 'product_categories', id, {
          name,
          slug,
        });
        return res.status(201).json({ ok: true, id, message: `Kategori "${name}" berhasil ditambahkan.` });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menambahkan kategori produk.',
        });
      }
    }
  );

  app.patch(
    '/api/admin/pricing/categories/:id',
    requireSameOriginForCookieMutation,
    canUpdatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '').trim();
      try {
        const existing = await db.select().from(productCategories).where(eq(productCategories.id, id)).limit(1);
        if (existing.length === 0) {
          return res.status(404).json({ ok: false, message: 'Kategori produk tidak ditemukan.' });
        }
        const updates: Record<string, unknown> = {};
        if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
          updates.name = req.body.name.trim();
        }
        if (typeof req.body?.slug === 'string' && req.body.slug.trim()) {
          const cleanSlug = normalizeSlug(req.body.slug);
          if (!cleanSlug) return res.status(400).json({ ok: false, message: 'Slug kategori tidak valid.' });
          updates.slug = cleanSlug;
        }
        if (req.body?.description !== undefined) {
          updates.description = String(req.body.description ?? '').trim() || null;
        }
        if (req.body?.sortOrder !== undefined) {
          updates.sortOrder = Number(req.body.sortOrder) || 0;
        }
        if (typeof req.body?.isActive === 'boolean') {
          updates.isActive = req.body.isActive;
          updates.status = req.body.isActive ? 'active' : 'inactive';
        }
        await db.update(productCategories).set(updates).where(eq(productCategories.id, id));
        await writeAuditLog(db, actor.id, 'central_category_updated', 'product_categories', id, updates);
        return res.json({ ok: true, message: 'Kategori produk berhasil diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui kategori produk.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3C. Suppliers & UMKM Mitra Lokal Registry (Reuses single `suppliers` table)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/pricing/suppliers', canViewPricing, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const rows = await db.select().from(suppliers).orderBy(asc(suppliers.name));
      return res.json({
        ok: true,
        suppliers: rows.map((s) => ({ ...s, city: s.cityProvince })),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat data pemasok & UMKM.',
      });
    }
  });

  app.post(
    '/api/admin/pricing/suppliers',
    requireSameOriginForCookieMutation,
    canCreatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const name = String(req.body?.name ?? '').trim();
      const partnerKindRaw = String(req.body?.partnerKind ?? 'pemasok').trim().toLowerCase();
      const partnerKind = ['pemasok', 'umkm', 'produsen'].includes(partnerKindRaw)
        ? partnerKindRaw
        : 'pemasok';
      if (name.length < 2) {
        return res.status(400).json({ ok: false, message: 'Nama pemasok atau UMKM minimal 2 karakter.' });
      }
      const code =
        String(req.body?.code ?? '').trim().toUpperCase() ||
        generateOperationalCode(partnerKind === 'umkm' ? 'UMK' : 'SUP', crypto.randomBytes(2).toString('hex'));

      try {
        const id = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        const cityProvince =
          String(req.body?.cityProvince ?? req.body?.city ?? '').trim() || 'Indonesia';
        await db.insert(suppliers).values({
          id,
          code,
          name,
          partnerKind,
          contactPerson: String(req.body?.contactPerson ?? '').trim() || '-',
          phone: String(req.body?.phone ?? '').trim() || '-',
          email: String(req.body?.email ?? '').trim() || null,
          cityProvince,
          address: String(req.body?.address ?? '').trim() || null,
          bankAccountInfo: String(req.body?.bankAccountInfo ?? '').trim() || null,
          notes: String(req.body?.notes ?? '').trim() || null,
          status: 'active',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        await writeAuditLog(db, actor.id, 'central_supplier_umkm_created', 'suppliers', id, {
          name,
          code,
          partnerKind,
        });
        return res.status(201).json({
          ok: true,
          id,
          code,
          message: `Data ${partnerKind === 'umkm' ? 'Mitra UMKM' : 'Pemasok'} "${name}" berhasil disimpan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan data pemasok / UMKM.',
        });
      }
    }
  );

  app.patch(
    '/api/admin/pricing/suppliers/:id',
    requireSameOriginForCookieMutation,
    canUpdatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '').trim();
      try {
        const existing = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
        if (existing.length === 0) {
          return res.status(404).json({ ok: false, message: 'Data pemasok / UMKM tidak ditemukan.' });
        }
        const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
        if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
          updates.name = req.body.name.trim();
        }
        if (typeof req.body?.partnerKind === 'string' && ['pemasok', 'umkm', 'produsen'].includes(req.body.partnerKind)) {
          updates.partnerKind = req.body.partnerKind;
        }
        if (req.body?.contactPerson !== undefined) {
          updates.contactPerson = String(req.body.contactPerson ?? '').trim() || '-';
        }
        if (req.body?.phone !== undefined) {
          updates.phone = String(req.body.phone ?? '').trim() || '-';
        }
        if (req.body?.cityProvince !== undefined || req.body?.city !== undefined) {
          updates.cityProvince =
            String(req.body?.cityProvince ?? req.body?.city ?? '').trim() || 'Indonesia';
        }
        for (const f of ['email', 'address', 'bankAccountInfo', 'notes', 'status'] as const) {
          if (req.body?.[f] !== undefined) {
            updates[f] = String(req.body[f] ?? '').trim() || null;
          }
        }
        await db.update(suppliers).set(updates).where(eq(suppliers.id, id));
        await writeAuditLog(db, actor.id, 'central_supplier_umkm_updated', 'suppliers', id, updates);
        return res.json({ ok: true, message: 'Data pemasok / UMKM berhasil diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui data pemasok / UMKM.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 4. HPP Source-Aware Entry (Self-Produced, Supplier, or Simple UMKM Modal)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/pricing/hpp',
    requireSameOriginForCookieMutation,
    canUpdatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rolesSet = new Set([actor.roleCode, ...(actor.secondaryRoles ?? [])]);
      const isSuperAdmin = rolesSet.has('super_admin');

      const productId = String(req.body?.productId ?? '').trim();
      const variantId = req.body?.variantId ? String(req.body.variantId).trim() : null;
      const variantKey = variantId || '__BASE__';
      const effectiveFrom = String(req.body?.effectiveFrom ?? '').trim() || new Date().toISOString();
      const changeReason =
        String(req.body?.changeReason ?? '').trim() || 'Pembaruan struktur HPP / modal produk';
      const applyImmediately = Boolean(req.body?.applyImmediately) && isSuperAdmin;

      if (!productId) {
        return res.status(400).json({ ok: false, message: 'Product ID wajib dipilih.' });
      }

      try {
        const prodRows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
        if (prodRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Produk tidak ditemukan.' });
        }
        const prod = prodRows[0];

        const sourceTypeRaw = String(req.body?.sourceType ?? prod.sourceType ?? 'SELF_PRODUCED').trim();
        const sourceType: ProductSourceType = PRODUCT_SOURCE_TYPES.includes(sourceTypeRaw as any)
          ? (sourceTypeRaw as ProductSourceType)
          : 'SELF_PRODUCED';

        const parseNullable = (v: unknown): number | null => {
          if (v === null || v === undefined || String(v).trim() === '') return null;
          const n = Math.round(Number(v));
          return Number.isFinite(n) ? n : null;
        };

        let unitHppAmount = 0;
        let totalCost = 0;
        let payloadObj: Record<string, unknown> = {};
        let hppCompletenessStatus: HppCompletenessStatus = 'VERIFIED';

        const allocRaw = String(req.body?.costAllocationMethod ?? 'equal_unit').trim();
        const costAllocationMethod: CostAllocationMethod = COST_ALLOCATION_METHODS.includes(allocRaw as any)
          ? (allocRaw as CostAllocationMethod)
          : 'equal_unit';

        if (sourceType === 'SUPPLIER_PURCHASED' || sourceType === 'UMKM_LOCAL' || sourceType === 'CONSIGNMENT') {
          const supplierId = req.body?.supplierId !== undefined ? String(req.body.supplierId ?? '').trim() || null : prod.supplierId;
          let supplierOrUmkmName =
            req.body?.supplierOrUmkmName !== undefined
              ? String(req.body.supplierOrUmkmName ?? '').trim() || null
              : prod.supplierOrUmkmName;
          if (supplierId && !supplierOrUmkmName) {
            const sr = await db.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
            if (sr[0]?.name) supplierOrUmkmName = sr[0].name;
          }
          const consignmentPartnerName =
            req.body?.consignmentPartnerName !== undefined
              ? String(req.body.consignmentPartnerName ?? '').trim() || null
              : prod.consignmentPartnerName;
          const consignmentCommissionBps =
            req.body?.consignmentCommissionBps !== undefined && String(req.body.consignmentCommissionBps).trim() !== ''
              ? Math.max(0, Math.min(9000, Math.round(Number(req.body.consignmentCommissionBps))))
              : prod.consignmentCommissionBps;
          const consignmentSettlementDays =
            req.body?.consignmentSettlementDays !== undefined && String(req.body.consignmentSettlementDays).trim() !== ''
              ? Math.max(1, Math.round(Number(req.body.consignmentSettlementDays)))
              : prod.consignmentSettlementDays;

          const procCalc = calculateProcurementOrUmkmHpp({
            sourceType,
            purchasePricePerUnit: Number(req.body?.purchasePricePerUnit ?? 0),
            purchaseUnitLabel: String(req.body?.purchaseUnitLabel ?? prod.unitLabel ?? 'Unit'),
            unitsPerPurchasePack: Number(req.body?.unitsPerPurchasePack ?? 1),
            purchaseQty: Number(req.body?.purchaseQty ?? 1),
            purchaseDiscountAmount: Number(req.body?.purchaseDiscountAmount ?? 0),
            freightCost: parseNullable(req.body?.freightCost),
            repackagingCost: parseNullable(req.body?.repackagingCost),
            handlingCost: parseNullable(req.body?.handlingCost),
            otherDirectCost: parseNullable(req.body?.otherDirectCost),
            companyOpsCostPerUnit: Number(req.body?.companyOpsCostPerUnit ?? 0),
            hubDistributionCostPerUnit: Number(req.body?.hubDistributionCostPerUnit ?? 0),
            taxAndTransactionFeePerUnit: Number(req.body?.taxAndTransactionFeePerUnit ?? 0),
            requestedCompletenessStatus: HPP_COMPLETENESS_STATUSES.includes(req.body?.requestedCompletenessStatus)
              ? req.body.requestedCompletenessStatus
              : undefined,
          });
          if (!procCalc.valid) {
            return res.status(400).json({ ok: false, message: procCalc.error });
          }
          unitHppAmount = procCalc.unitHppAmount;
          totalCost = procCalc.netPurchaseTotal + procCalc.knownDirectCostsTotal;
          hppCompletenessStatus = procCalc.hppCompletenessStatus;
          payloadObj = {
            sourceType,
            hppCompletenessStatus,
            hppDetailStatus: procCalc.hppDetailStatus,
            costAllocationMethod,
            supplierId,
            supplierOrUmkmName,
            consignmentPartnerName,
            consignmentCommissionBps,
            consignmentSettlementDays,
            consignmentShareBps: consignmentCommissionBps,
            consignmentPayoutAmount: unitHppAmount,
            purchaseUnitLabel: procCalc.purchaseUnitLabel,
            unitsPerPurchasePack: procCalc.unitsPerPurchasePack,
            purchasePricePerUnit: Math.round(Number(req.body?.purchasePricePerUnit ?? 0)),
            purchaseQty: procCalc.purchaseQty,
            purchaseDiscountAmount: procCalc.purchaseDiscountAmount,
            freightCost: procCalc.freightCost,
            repackagingCost: procCalc.repackagingCost,
            handlingCost: procCalc.handlingCost,
            otherDirectCost: procCalc.otherDirectCost,
            purchaseDate: req.body?.purchaseDate ? String(req.body.purchaseDate).trim() : null,
            proofUrl: req.body?.proofUrl ? String(req.body.proofUrl).trim() : null,
            agreementNotes: req.body?.agreementNotes ? String(req.body.agreementNotes).trim() : null,
            unknownCostFields: procCalc.unknownCostFields,
            rawMaterialMainCost: procCalc.netPurchaseTotal,
            rawMaterialAuxCost: 0,
            packagingPrimaryCost: procCalc.repackagingCost ?? 0,
            packagingSecondaryLabelCost: 0,
            directLaborCost: 0,
            productionUtilitiesCost: 0,
            equipmentDepreciationCost: 0,
            qualityControlCost: procCalc.handlingCost ?? 0,
            productionWasteCost: 0,
            otherProductionCost: (procCalc.freightCost ?? 0) + (procCalc.otherDirectCost ?? 0),
            batchOutputUnits: procCalc.totalSellableUnits,
            sellableUnits: procCalc.totalSellableUnits,
            totalProductionCost: totalCost,
            unitHppAmount,
            companyOpsCostPerUnit: Math.max(0, Math.round(Number(req.body?.companyOpsCostPerUnit ?? 0))),
            hubDistributionCostPerUnit: Math.max(0, Math.round(Number(req.body?.hubDistributionCostPerUnit ?? 0))),
            taxAndTransactionFeePerUnit: Math.max(0, Math.round(Number(req.body?.taxAndTransactionFeePerUnit ?? 0))),
          };
        } else {
          const hppCalc = calculateProductHppFromBreakdown({
            rawMaterialMainCost: Number(req.body?.rawMaterialMainCost ?? 0),
            rawMaterialAuxCost: Number(req.body?.rawMaterialAuxCost ?? 0),
            packagingPrimaryCost: Number(req.body?.packagingPrimaryCost ?? 0),
            packagingSecondaryLabelCost: Number(req.body?.packagingSecondaryLabelCost ?? 0),
            directLaborCost: Number(req.body?.directLaborCost ?? 0),
            productionUtilitiesCost: Number(req.body?.productionUtilitiesCost ?? 0),
            equipmentDepreciationCost: Number(req.body?.equipmentDepreciationCost ?? 0),
            qualityControlCost: Number(req.body?.qualityControlCost ?? 0),
            productionWasteCost: Number(req.body?.productionWasteCost ?? 0),
            otherProductionCost: Number(req.body?.otherProductionCost ?? 0),
            batchOutputUnits: Number(req.body?.batchOutputUnits ?? 0),
            sellableUnits: Number(req.body?.sellableUnits ?? 0),
            companyOpsCostPerUnit: Number(req.body?.companyOpsCostPerUnit ?? 0),
            hubDistributionCostPerUnit: Number(req.body?.hubDistributionCostPerUnit ?? 0),
            taxAndTransactionFeePerUnit: Number(req.body?.taxAndTransactionFeePerUnit ?? 0),
          });
          if (!hppCalc.valid) {
            return res.status(400).json({ ok: false, message: hppCalc.error });
          }
          unitHppAmount = hppCalc.unitHppAmount;
          totalCost = hppCalc.totalProductionCost;
          hppCompletenessStatus =
            req.body?.requestedCompletenessStatus === 'PROVISIONAL' ||
            req.body?.requestedCompletenessStatus === 'NEEDS_UPDATE'
              ? req.body.requestedCompletenessStatus
              : 'VERIFIED';
          payloadObj = {
            sourceType: 'SELF_PRODUCED',
            hppCompletenessStatus,
            hppDetailStatus: 'SUDAH_DIHITUNG',
            costAllocationMethod,
            unknownCostFields: [],
            ...hppCalc.breakdown,
            batchOutputUnits: hppCalc.batchOutputUnits,
            sellableUnits: hppCalc.sellableUnits,
            totalProductionCost: hppCalc.totalProductionCost,
            unitHppAmount,
            companyOpsCostPerUnit: Math.max(0, Math.round(Number(req.body?.companyOpsCostPerUnit ?? 0))),
            hubDistributionCostPerUnit: Math.max(0, Math.round(Number(req.body?.hubDistributionCostPerUnit ?? 0))),
            taxAndTransactionFeePerUnit: Math.max(0, Math.round(Number(req.body?.taxAndTransactionFeePerUnit ?? 0))),
          };
        }

        const nowIso = new Date().toISOString();
        const proposalId = crypto.randomUUID();
        const proposalNumber = generateOperationalCode('HPP', crypto.randomBytes(3).toString('hex'));

        await db.insert(pricingChangeProposals).values({
          id: proposalId,
          proposalNumber,
          proposalType: 'hpp',
          productId,
          variantId,
          variantKey,
          targetPriceType: 'hpp',
          oldAmount: prod.verifiedHppAmount ?? null,
          proposedAmount: unitHppAmount,
          oldValueJson: prod.verifiedHppAmount != null ? JSON.stringify({ unitHppAmount: prod.verifiedHppAmount }) : null,
          newValueJson: JSON.stringify(payloadObj),
          effectiveFrom,
          changeReason,
          status: applyImmediately ? 'APPROVED' : 'PENDING_FINANCE_REVIEW',
          proposedByUserId: actor.id,
          proposedByRole: actor.roleCode,
          financeReviewedByUserId: applyImmediately ? actor.id : null,
          financeReviewedAt: applyImmediately ? nowIso : null,
          approvedByUserId: applyImmediately ? actor.id : null,
          approvedAt: applyImmediately ? nowIso : null,
        });

        if (applyImmediately) {
          await applyApprovedProposalToCatalog(db, proposalId, nowIso);
        }

        await writeAuditLog(db, actor.id, 'central_hpp_submitted', 'pricing_change_proposals', proposalId, {
          productId,
          sourceType,
          hppCompletenessStatus,
          unitHppAmount,
          applyImmediately,
        });

        return res.status(201).json({
          ok: true,
          proposalId,
          proposalNumber,
          sourceType,
          hppCompletenessStatus,
          unitHppAmount,
          totalProductionCost: totalCost,
          status: applyImmediately ? 'APPLIED' : 'PENDING_FINANCE_REVIEW',
          message: applyImmediately
            ? `HPP per unit Rp${unitHppAmount.toLocaleString('id-ID')} (${hppCompletenessStatus}) langsung diaktifkan.`
            : `Usulan HPP ${proposalNumber} (Rp${unitHppAmount.toLocaleString('id-ID')}/unit) dikirim ke antrean verifikasi Admin Keuangan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan HPP produk.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 4A. Brands CRUD (Single `product_brands` Registry)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/pricing/brands', canViewPricing, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const rows = await db
        .select()
        .from(productBrands)
        .orderBy(desc(productBrands.isOwnBrand), asc(productBrands.name));
      return res.json({ ok: true, brands: rows });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat daftar merek.',
      });
    }
  });

  app.post(
    '/api/admin/pricing/brands',
    requireSameOriginForCookieMutation,
    canCreatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const name = String(req.body?.name ?? '').trim();
      if (name.length < 2) {
        return res.status(400).json({ ok: false, message: 'Nama merek minimal 2 karakter.' });
      }
      const slug = normalizeSlug(String(req.body?.slug ?? name));
      const code =
        String(req.body?.code ?? '').trim().toUpperCase() ||
        generateOperationalCode('BRD', crypto.randomBytes(2).toString('hex'));
      try {
        const id = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        await db.insert(productBrands).values({
          id,
          code,
          slug,
          name,
          description: req.body?.description ? String(req.body.description).trim() : null,
          logoUrl: req.body?.logoUrl ? String(req.body.logoUrl).trim() : null,
          isOwnBrand: Boolean(req.body?.isOwnBrand),
          status: req.body?.status === 'inactive' ? 'inactive' : 'active',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        await writeAuditLog(db, actor.id, 'central_brand_created', 'product_brands', id, { name, code });
        return res.status(201).json({ ok: true, id, code, message: `Merek "${name}" berhasil ditambahkan.` });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menambahkan merek.',
        });
      }
    }
  );

  app.patch(
    '/api/admin/pricing/brands/:id',
    requireSameOriginForCookieMutation,
    canUpdatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '').trim();
      try {
        const existing = await db.select().from(productBrands).where(eq(productBrands.id, id)).limit(1);
        if (existing.length === 0) {
          return res.status(404).json({ ok: false, message: 'Merek tidak ditemukan.' });
        }
        const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
        if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
          updates.name = req.body.name.trim();
        }
        if (req.body?.description !== undefined) {
          updates.description = String(req.body.description ?? '').trim() || null;
        }
        if (typeof req.body?.isOwnBrand === 'boolean') {
          updates.isOwnBrand = req.body.isOwnBrand;
        }
        if (typeof req.body?.status === 'string') {
          updates.status = req.body.status === 'inactive' ? 'inactive' : 'active';
        }
        await db.update(productBrands).set(updates).where(eq(productBrands.id, id));
        await writeAuditLog(db, actor.id, 'central_brand_updated', 'product_brands', id, updates);
        return res.json({ ok: true, message: 'Data merek berhasil diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui merek.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. Interactive Price, Margin & 7-Point Feasibility Simulator
  // ---------------------------------------------------------------------------
  app.post('/api/admin/pricing/calculator/simulate', canViewPricing, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const policy = await getCentralPricingPolicy(db);
    const promoBorneByRaw = String(req.body?.promoBorneBy ?? 'company').trim();
    const promoBorneBy: PromoBurdenBearer = PROMO_BURDEN_BEARERS.includes(promoBorneByRaw as any)
      ? (promoBorneByRaw as PromoBurdenBearer)
      : 'company';
    const result = simulateCentralPricing({
      hppUnitAmount: req.body?.hppUnitAmount != null ? Number(req.body.hppUnitAmount) : null,
      retailPriceAmount:
        req.body?.retailPriceAmount != null ? Number(req.body.retailPriceAmount) : null,
      hubPriceAmount: req.body?.hubPriceAmount != null ? Number(req.body.hubPriceAmount) : null,
      companyOpsCostPerUnit: Number(req.body?.companyOpsCostPerUnit ?? 0),
      hubDistributionCostPerUnit: Number(req.body?.hubDistributionCostPerUnit ?? 0),
      taxAndTransactionFeePerUnit: Number(req.body?.taxAndTransactionFeePerUnit ?? 0),
      promoDiscountPerUnit: Number(req.body?.promoDiscountPerUnit ?? 0),
      promoBorneBy,
      companyPromoSharePct: req.body?.companyPromoSharePct != null ? Number(req.body.companyPromoSharePct) : undefined,
      hubPromoSharePct: req.body?.hubPromoSharePct != null ? Number(req.body.hubPromoSharePct) : undefined,
      hubMarginTargetBps: Number(req.body?.hubMarginTargetBps ?? policy.defaultHubMarginTargetBps),
      affiliateCommissionBps: Number(
        req.body?.affiliateCommissionBps ?? policy.defaultAffiliateCommissionBps
      ),
      roundingMode: (req.body?.roundingMode as RoundingMode) ?? policy.roundingMode,
      minCentralContributionAmount: policy.minCentralContributionAmount,
      affiliateCalculationRule: policy.promoAffiliateCalculationRule,
    });
    return res.json({ ok: true, simulation: result });
  });

  app.post('/api/admin/pricing/calculator/multi-scenario', canViewPricing, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const policy = await getCentralPricingPolicy(db);
    const scenarios = simulateMultiScenarioPricing({
      hppUnitAmount: Number(req.body?.hppUnitAmount ?? 0),
      retailPriceAmount: Number(req.body?.retailPriceAmount ?? 0),
      hubPriceAmount: req.body?.hubPriceAmount != null ? Number(req.body.hubPriceAmount) : null,
      companyOpsCostPerUnit: Number(req.body?.companyOpsCostPerUnit ?? 0),
      hubDistributionCostPerUnit: Number(req.body?.hubDistributionCostPerUnit ?? 0),
      taxAndTransactionFeePerUnit: Number(req.body?.taxAndTransactionFeePerUnit ?? 0),
      promoDiscountPerUnit: Number(req.body?.promoDiscountPerUnit ?? 0),
      hubMarginTargetBps: Number(req.body?.hubMarginTargetBps ?? policy.defaultHubMarginTargetBps),
      affiliateCommissionBps: Number(
        req.body?.affiliateCommissionBps ?? policy.defaultAffiliateCommissionBps
      ),
      minCentralContributionAmount: policy.minCentralContributionAmount,
    });
    return res.json({ ok: true, scenarios });
  });

  app.post('/api/admin/pricing/feasibility/evaluate', canViewPricing, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const policy = await getCentralPricingPolicy(db);
    const promoBorneByRaw = String(req.body?.promoBorneBy ?? 'company').trim();
    const promoBorneBy: PromoBurdenBearer = PROMO_BURDEN_BEARERS.includes(promoBorneByRaw as any)
      ? (promoBorneByRaw as PromoBurdenBearer)
      : 'company';
    const eligibility = evaluatePricingEligibility({
      hppUnitAmount: req.body?.hppUnitAmount != null ? Number(req.body.hppUnitAmount) : null,
      hppCompletenessStatus: req.body?.hppCompletenessStatus ?? null,
      sourceType: req.body?.sourceType ?? 'SELF_PRODUCED',
      unknownCostFields: Array.isArray(req.body?.unknownCostFields) ? req.body.unknownCostFields : [],
      retailPriceAmount:
        req.body?.retailPriceAmount != null ? Number(req.body.retailPriceAmount) : null,
      hubPriceAmount: req.body?.hubPriceAmount != null ? Number(req.body.hubPriceAmount) : null,
      companyOpsCostPerUnit: Number(req.body?.companyOpsCostPerUnit ?? 0),
      hubDistributionCostPerUnit: Number(req.body?.hubDistributionCostPerUnit ?? 0),
      taxAndTransactionFeePerUnit: Number(req.body?.taxAndTransactionFeePerUnit ?? 0),
      promoDiscountPerUnit: Number(req.body?.promoDiscountPerUnit ?? 0),
      promoBorneBy,
      companyPromoSharePct: req.body?.companyPromoSharePct != null ? Number(req.body.companyPromoSharePct) : undefined,
      hubPromoSharePct: req.body?.hubPromoSharePct != null ? Number(req.body.hubPromoSharePct) : undefined,
      hubMarginTargetBps: Number(req.body?.hubMarginTargetBps ?? policy.defaultHubMarginTargetBps),
      affiliateCommissionBps: Number(
        req.body?.affiliateCommissionBps ?? policy.defaultAffiliateCommissionBps
      ),
      roundingMode: (req.body?.roundingMode as RoundingMode) ?? policy.roundingMode,
      minCentralContributionAmount: policy.minCentralContributionAmount,
      affiliateCalculationRule: policy.promoAffiliateCalculationRule,
    });
    return res.json({ ok: true, eligibility });
  });

  // ---------------------------------------------------------------------------
  // 6. Propose or Directly Apply Hub / Retail / Member / Reseller Price
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/pricing/proposals',
    requireSameOriginForCookieMutation,
    canCreatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rolesSet = new Set([actor.roleCode, ...(actor.secondaryRoles ?? [])]);
      const isSuperAdmin = rolesSet.has('super_admin');
      const policy = await getCentralPricingPolicy(db);

      const productId = String(req.body?.productId ?? '').trim();
      const variantId = req.body?.variantId ? String(req.body.variantId).trim() : null;
      const variantKey = variantId || '__BASE__';
      const targetPriceType = String(req.body?.targetPriceType ?? '').trim(); // retail | member | reseller | hub
      const regionCode = req.body?.regionCode ? String(req.body.regionCode).trim().toUpperCase() : null;
      const rawAmount = Math.round(Number(req.body?.proposedAmount ?? 0));
      const roundingMode = (req.body?.roundingMode as RoundingMode) ?? policy.roundingMode;
      const proposedAmount = applyPriceRounding(rawAmount, roundingMode);
      const effectiveFrom = String(req.body?.effectiveFrom ?? '').trim() || new Date().toISOString();
      const effectiveUntil = req.body?.effectiveUntil ? String(req.body.effectiveUntil).trim() : null;
      const changeReason = String(req.body?.changeReason ?? '').trim();
      const applyImmediately = Boolean(req.body?.applyImmediately) && isSuperAdmin;

      if (!productId || !['retail', 'member', 'reseller', 'hub'].includes(targetPriceType)) {
        return res.status(400).json({ ok: false, message: 'Produk dan jenis harga target wajib valid.' });
      }
      if (!Number.isFinite(proposedAmount) || proposedAmount <= 0) {
        return res.status(400).json({ ok: false, message: 'Nominal harga harus lebih dari Rp0.' });
      }
      if (changeReason.length < 3) {
        return res.status(400).json({ ok: false, message: 'Alasan perubahan harga wajib diisi minimal 3 karakter.' });
      }
      if (regionCode) {
        if (!isSuperAdmin) {
          return res.status(403).json({
            ok: false,
            message: 'Harga per wilayah hanya boleh diatur oleh Super Admin.',
          });
        }
        if (!policy.regionalPricingEnabled) {
          return res.status(400).json({
            ok: false,
            message: 'Kebijakan harga per wilayah saat ini NONAKTIF. Aktifkan terlebih dahulu pada Pengaturan Kebijakan Harga.',
          });
        }
      }

      try {
        const prodRows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
        if (prodRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Produk tidak ditemukan.' });
        }
        const prod = prodRows[0];

        const [hppRows, ctx] = await Promise.all([
          db
            .select()
            .from(productHppProfiles)
            .where(and(eq(productHppProfiles.productId, productId), eq(productHppProfiles.status, 'active')))
            .limit(1),
          loadActivePricingContext(db, [productId]),
        ]);
        const activeHpp = hppRows[0] ?? null;
        const currentHpp = activeHpp?.unitHppAmount ?? prod.verifiedHppAmount ?? null;

        // Guard: NEVER publish official price if HPP is missing ("BELUM DIISI")
        if ((currentHpp == null || currentHpp <= 0) && applyImmediately) {
          return res.status(400).json({
            ok: false,
            message: `HPP produk "${prod.name}" berstatus BELUM DIISI. Isi dan aktifkan HPP terlebih dahulu sebelum menerbitkan harga resmi.`,
          });
        }

        const currentRetail = resolveProductTierWithContext({
          candidates: ctx.candidates,
          policy,
          productId,
          variantId,
          priceType: 'retail',
          fallbackBasePrice: prod.priceAmount,
        });
        const currentHub = resolveProductTierWithContext({
          candidates: ctx.candidates,
          policy,
          productId,
          variantId,
          priceType: 'hub',
          fallbackBasePrice: null,
        });

        const simRetail = targetPriceType === 'retail' ? proposedAmount : currentRetail;
        const simHub = targetPriceType === 'hub' ? proposedAmount : currentHub;
        const simulation = simulateCentralPricing({
          hppUnitAmount: currentHpp,
          retailPriceAmount: simRetail,
          hubPriceAmount: simHub,
          companyOpsCostPerUnit: activeHpp?.companyOpsCostPerUnit ?? 0,
          hubDistributionCostPerUnit: activeHpp?.hubDistributionCostPerUnit ?? 0,
          taxAndTransactionFeePerUnit: activeHpp?.taxAndTransactionFeePerUnit ?? 0,
          hubMarginTargetBps: policy.defaultHubMarginTargetBps,
          affiliateCommissionBps: prod.commissionRateBps ?? policy.defaultAffiliateCommissionBps,
          roundingMode,
          minCentralContributionAmount: policy.minCentralContributionAmount,
          affiliateCalculationRule: policy.promoAffiliateCalculationRule,
        });

        const oldAmount = resolveProductTierWithContext({
          candidates: ctx.candidates,
          policy,
          productId,
          variantId,
          priceType: targetPriceType,
          fallbackBasePrice: targetPriceType === 'retail' ? prod.priceAmount : null,
        });

        const proposalType = targetPriceType === 'hub' ? 'hub_price' : 'retail_price';
        const nowIso = new Date().toISOString();
        const isFutureSchedule = Date.parse(effectiveFrom) > Date.parse(nowIso) + 5000;
        const initialStatus: PriceProposalStatus = applyImmediately
          ? isFutureSchedule
            ? 'SCHEDULED'
            : 'APPROVED'
          : policy.requireFinanceReviewBeforeSuperAdmin
            ? 'PENDING_FINANCE_REVIEW'
            : 'PENDING_SUPER_ADMIN_APPROVAL';

        const proposalId = crypto.randomUUID();
        const proposalNumber = generateOperationalCode('PRC', crypto.randomBytes(3).toString('hex'));

        await db.insert(pricingChangeProposals).values({
          id: proposalId,
          proposalNumber,
          proposalType,
          productId,
          variantId,
          variantKey,
          targetPriceType,
          regionCode,
          oldAmount: oldAmount ?? null,
          proposedAmount,
          oldValueJson: JSON.stringify({ amount: oldAmount ?? null }),
          newValueJson: JSON.stringify({
            amount: proposedAmount,
            targetPriceType,
            regionCode,
          }),
          simulationSnapshotJson: JSON.stringify(simulation),
          effectiveFrom,
          effectiveUntil,
          changeReason,
          status: initialStatus,
          proposedByUserId: actor.id,
          proposedByRole: actor.roleCode,
          financeReviewedByUserId: applyImmediately ? actor.id : null,
          financeReviewedAt: applyImmediately ? nowIso : null,
          approvedByUserId: applyImmediately ? actor.id : null,
          approvedAt: applyImmediately ? nowIso : null,
        });

        if (applyImmediately && !isFutureSchedule) {
          await applyApprovedProposalToCatalog(db, proposalId, nowIso);
        }

        await writeAuditLog(
          db,
          actor.id,
          applyImmediately ? 'central_price_applied_direct' : 'central_price_proposed',
          'pricing_change_proposals',
          proposalId,
          {
            productId,
            targetPriceType,
            oldAmount,
            proposedAmount,
            status: initialStatus,
          }
        );

        return res.status(201).json({
          ok: true,
          proposalId,
          proposalNumber,
          status: applyImmediately && !isFutureSchedule ? 'APPLIED' : initialStatus,
          proposedAmount,
          simulation,
          message:
            applyImmediately && !isFutureSchedule
              ? `Harga ${targetPriceType.toUpperCase()} Rp${proposedAmount.toLocaleString('id-ID')} langsung diterapkan ke seluruh ekosistem.`
              : applyImmediately && isFutureSchedule
                ? `Harga ${targetPriceType.toUpperCase()} dijadwalkan berlaku pada ${effectiveFrom}.`
                : `Usulan perubahan harga ${proposalNumber} masuk ke alur persetujuan (${initialStatus}).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat usulan harga.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 7. Finance Verification Step (Admin Keuangan)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/pricing/proposals/:id/finance-review',
    requireSameOriginForCookieMutation,
    canViewPricing,
    requireFinanceOrSuperAdmin,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const proposalId = String(req.params.id ?? '').trim();
      const decision = String(req.body?.decision ?? '').trim(); // verify | revision | reject
      const financeNotes = String(req.body?.financeNotes ?? '').trim() || 'Diverifikasi Admin Keuangan';

      if (!['verify', 'revision', 'reject'].includes(decision)) {
        return res.status(400).json({ ok: false, message: 'Keputusan pemeriksaan keuangan tidak valid.' });
      }

      try {
        const rows = await db
          .select()
          .from(pricingChangeProposals)
          .where(eq(pricingChangeProposals.id, proposalId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Usulan harga tidak ditemukan.' });
        }
        const prop = rows[0];
        if (prop.status !== 'PENDING_FINANCE_REVIEW') {
          return res.status(400).json({
            ok: false,
            message: `Usulan berstatus "${prop.status}" tidak dalam tahap pemeriksaan keuangan.`,
          });
        }
        if (prop.proposedByUserId === actor.id && actor.roleCode !== 'super_admin') {
          return res.status(403).json({
            ok: false,
            message: 'Pemisahan tugas: pengusul harga tidak boleh memverifikasi usulannya sendiri.',
          });
        }

        const nextStatus: PriceProposalStatus =
          decision === 'verify'
            ? 'PENDING_SUPER_ADMIN_APPROVAL'
            : decision === 'revision'
              ? 'REVISION_REQUIRED'
              : 'REJECTED';

        if (!canTransitionPriceProposal(prop.status as PriceProposalStatus, nextStatus)) {
          return res.status(400).json({ ok: false, message: 'Transisi status persetujuan tidak diizinkan.' });
        }

        const nowIso = new Date().toISOString();
        await db
          .update(pricingChangeProposals)
          .set({
            status: nextStatus,
            financeReviewedByUserId: actor.id,
            financeReviewedAt: nowIso,
            financeNotes,
            rejectedReason: decision === 'reject' ? financeNotes : prop.rejectedReason,
            updatedAt: nowIso,
          })
          .where(eq(pricingChangeProposals.id, proposalId));

        await writeAuditLog(db, actor.id, 'central_price_finance_reviewed', 'pricing_change_proposals', proposalId, {
          decision,
          nextStatus,
          financeNotes,
        });

        return res.json({
          ok: true,
          status: nextStatus,
          message:
            nextStatus === 'PENDING_SUPER_ADMIN_APPROVAL'
              ? 'Verifikasi keuangan selesai. Usulan diteruskan ke Super Admin untuk persetujuan final.'
              : `Status usulan diperbarui menjadi ${nextStatus}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses verifikasi keuangan.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 8. Final Super Admin Approval / Rejection (Super Admin ONLY)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/pricing/proposals/:id/decision',
    requireSameOriginForCookieMutation,
    canViewPricing,
    requireSuperAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const proposalId = String(req.params.id ?? '').trim();
      const decision = String(req.body?.decision ?? '').trim(); // approve | reject | revision
      const notes = String(req.body?.notes ?? '').trim();

      if (!['approve', 'reject', 'revision'].includes(decision)) {
        return res.status(400).json({ ok: false, message: 'Keputusan persetujuan tidak valid.' });
      }

      try {
        const rows = await db
          .select()
          .from(pricingChangeProposals)
          .where(eq(pricingChangeProposals.id, proposalId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Usulan harga tidak ditemukan.' });
        }
        const prop = rows[0];
        if (
          prop.status !== 'PENDING_SUPER_ADMIN_APPROVAL' &&
          prop.status !== 'PENDING_FINANCE_REVIEW'
        ) {
          return res.status(400).json({
            ok: false,
            message: `Usulan berstatus "${prop.status}" tidak dapat diputuskan lagi.`,
          });
        }

        const nowIso = new Date().toISOString();

        if (decision === 'approve') {
          // Ensure HPP exists before publishing retail/hub price
          if (prop.proposalType !== 'hpp' && prop.productId) {
            const pRows = await db
              .select({ verifiedHppAmount: products.verifiedHppAmount, name: products.name })
              .from(products)
              .where(eq(products.id, prop.productId))
              .limit(1);
            const hasHpp = pRows[0]?.verifiedHppAmount != null && pRows[0].verifiedHppAmount > 0;
            if (!hasHpp) {
              return res.status(400).json({
                ok: false,
                message: `Tidak dapat menyetujui harga "${pRows[0]?.name ?? prop.productId}" karena HPP berstatus BELUM DIISI.`,
              });
            }
          }

          const effectiveMs = Date.parse(prop.effectiveFrom);
          const isFutureSchedule = Number.isFinite(effectiveMs) && effectiveMs > Date.parse(nowIso) + 5000;

          await db
            .update(pricingChangeProposals)
            .set({
              status: isFutureSchedule ? 'SCHEDULED' : 'APPROVED',
              approvedByUserId: actor.id,
              approvedAt: nowIso,
              updatedAt: nowIso,
            })
            .where(eq(pricingChangeProposals.id, proposalId));

          if (!isFutureSchedule) {
            await applyApprovedProposalToCatalog(db, proposalId, nowIso);
          }

          await writeAuditLog(db, actor.id, 'central_price_approved', 'pricing_change_proposals', proposalId, {
            scheduled: isFutureSchedule,
            effectiveFrom: prop.effectiveFrom,
            notes,
          });

          return res.json({
            ok: true,
            status: isFutureSchedule ? 'SCHEDULED' : 'APPLIED',
            message: isFutureSchedule
              ? `Usulan disetujui dan dijadwalkan aktif mulai ${prop.effectiveFrom}.`
              : `Usulan disetujui oleh Super Admin dan langsung aktif di seluruh sistem.`,
          });
        }

        const nextStatus = decision === 'revision' ? 'REVISION_REQUIRED' : 'REJECTED';
        await db
          .update(pricingChangeProposals)
          .set({
            status: nextStatus,
            approvedByUserId: actor.id,
            approvedAt: nowIso,
            rejectedReason: notes || 'Ditolak oleh Super Admin',
            updatedAt: nowIso,
          })
          .where(eq(pricingChangeProposals.id, proposalId));

        await writeAuditLog(db, actor.id, 'central_price_rejected', 'pricing_change_proposals', proposalId, {
          status: nextStatus,
          notes,
        });

        return res.json({
          ok: true,
          status: nextStatus,
          message: `Usulan ditandai sebagai ${nextStatus}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses keputusan Super Admin.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 9. Promotions & Discounts (Margin Guard + Super Admin Override)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/pricing/promotions',
    requireSameOriginForCookieMutation,
    canCreatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rolesSet = new Set([actor.roleCode, ...(actor.secondaryRoles ?? [])]);
      const isSuperAdmin = rolesSet.has('super_admin');
      const policy = await getCentralPricingPolicy(db);

      const name = String(req.body?.name ?? '').trim();
      const codeRaw = req.body?.code ? String(req.body.code).trim().toUpperCase() : null;
      const promoType = String(req.body?.promoType ?? 'percentage').trim() as
        | 'percentage'
        | 'fixed'
        | 'period_special'
        | 'bundle';
      const discountValue = Math.round(Number(req.body?.discountValue ?? 0));
      const maxDiscountAmount =
        req.body?.maxDiscountAmount != null && String(req.body.maxDiscountAmount).trim() !== ''
          ? Math.max(0, Math.round(Number(req.body.maxDiscountAmount)))
          : null;
      const minPurchaseAmount = Math.max(0, Math.round(Number(req.body?.minPurchaseAmount ?? 0)));
      const scopeType = (String(req.body?.scopeType ?? 'all').trim() as 'all' | 'category' | 'product');
      const targetCategoryId = req.body?.targetCategoryId ? String(req.body.targetCategoryId).trim() : null;
      const targetProductId = req.body?.targetProductId ? String(req.body.targetProductId).trim() : null;
      const channelScope = (String(req.body?.channelScope ?? 'all').trim() as 'all' | 'website' | 'hub_pos');
      const startsAt = req.body?.startsAt ? String(req.body.startsAt).trim() : null;
      const endsAt = req.body?.endsAt ? String(req.body.endsAt).trim() : null;
      const maxQuota =
        req.body?.maxQuota != null && String(req.body.maxQuota).trim() !== ''
          ? Math.max(1, Math.floor(Number(req.body.maxQuota)))
          : null;
      const perUserLimit =
        req.body?.perUserLimit != null && String(req.body.perUserLimit).trim() !== ''
          ? Math.max(1, Math.floor(Number(req.body.perUserLimit)))
          : null;
      const bearerRaw = String(req.body?.burdenBearer ?? 'company').trim();
      const burdenBearer: PromoBurdenBearer = PROMO_BURDEN_BEARERS.includes(bearerRaw as any)
        ? (bearerRaw as PromoBurdenBearer)
        : 'company';
      const rawCompShare =
        req.body?.companySharePct != null && String(req.body.companySharePct).trim() !== ''
          ? Math.round(Number(req.body.companySharePct))
          : undefined;
      const rawHubShare =
        req.body?.hubSharePct != null && String(req.body.hubSharePct).trim() !== ''
          ? Math.round(Number(req.body.hubSharePct))
          : undefined;
      if (burdenBearer === 'shared') {
        const compPctCheck = rawCompShare ?? (rawHubShare != null ? 100 - rawHubShare : 50);
        const hubPctCheck = rawHubShare ?? (rawCompShare != null ? 100 - rawCompShare : 50);
        if (
          !Number.isFinite(compPctCheck) ||
          !Number.isFinite(hubPctCheck) ||
          compPctCheck < 0 ||
          hubPctCheck < 0 ||
          compPctCheck + hubPctCheck !== 100
        ) {
          return res.status(400).json({
            ok: false,
            message: 'Total porsi PT AINK dan DGOINKS HUB untuk skema promo bersama harus berjumlah 100%.',
          });
        }
      }
      const splitCheck = resolvePromoCostSplit(discountValue, burdenBearer, rawCompShare, rawHubShare);
      const allowOverride = Boolean(req.body?.allowBelowMinMarginOverride);
      const overrideReason = req.body?.overrideReason ? String(req.body.overrideReason).trim() : null;
      const requestedStatus = String(req.body?.status ?? 'active').trim();

      if (name.length < 3) {
        return res.status(400).json({ ok: false, message: 'Nama kampanye promosi minimal 3 karakter.' });
      }
      if (!Number.isFinite(discountValue) || discountValue <= 0) {
        return res.status(400).json({ ok: false, message: 'Nilai diskon harus lebih dari 0.' });
      }
      if (promoType === 'percentage' && discountValue > 90) {
        return res.status(400).json({ ok: false, message: 'Diskon persentase tidak boleh melebihi 90%.' });
      }

      try {
        // Load scoped sample products for financial margin guard check
        const allProds = await db.select().from(products).where(eq(products.status, 'active'));
        const scopedProds = allProds.filter((p) => {
          if (scopeType === 'product') return p.id === targetProductId;
          if (scopeType === 'category') return p.categoryId === targetCategoryId;
          return true;
        });
        const scopedIds = scopedProds.map((p) => p.id);
        const [ctx, hppRows] = await Promise.all([
          loadActivePricingContext(db, scopedIds),
          scopedIds.length > 0
            ? db
                .select()
                .from(productHppProfiles)
                .where(and(inArray(productHppProfiles.productId, scopedIds), eq(productHppProfiles.status, 'active')))
            : Promise.resolve([]),
        ]);

        const sampleItems = scopedProds.map((p) => {
          const h = hppRows.find((r) => r.productId === p.id && r.variantKey === '__BASE__');
          return {
            productId: p.id,
            productName: p.name,
            hppUnitAmount: h?.unitHppAmount ?? p.verifiedHppAmount ?? null,
            retailPriceAmount: resolveProductTierWithContext({
              candidates: ctx.candidates,
              policy,
              productId: p.id,
              priceType: 'retail',
              fallbackBasePrice: p.priceAmount,
            }),
            hubPriceAmount: resolveProductTierWithContext({
              candidates: ctx.candidates,
              policy,
              productId: p.id,
              priceType: 'hub',
              fallbackBasePrice: null,
            }),
            companyOpsCostPerUnit: h?.companyOpsCostPerUnit ?? 0,
            hubDistributionCostPerUnit: h?.hubDistributionCostPerUnit ?? 0,
            taxAndTransactionFeePerUnit: h?.taxAndTransactionFeePerUnit ?? 0,
          };
        });

        const guard = validatePromotionMarginGuard({
          promoType,
          discountValue,
          maxDiscountAmount,
          sampleItems,
          burdenBearer,
          companySharePct: splitCheck.companySharePct,
          hubSharePct: splitCheck.hubSharePct,
          policy,
          allowOverride,
          overrideReason,
          isSuperAdmin,
        });

        if (!guard.valid) {
          return res.status(400).json({
            ok: false,
            message: guard.reason,
            simulatedWorstContribution: guard.simulatedWorstContribution,
          });
        }

        const promoId = crypto.randomUUID();
        const finalStatus = isSuperAdmin
          ? requestedStatus === 'draft'
            ? 'draft'
            : 'active'
          : 'pending_approval';
        const nowIso = new Date().toISOString();

        await db.insert(pricingPromotions).values({
          id: promoId,
          code: codeRaw,
          name,
          description: req.body?.description ? String(req.body.description).trim() : null,
          promoType,
          discountValue,
          maxDiscountAmount,
          minPurchaseAmount,
          scopeType,
          targetCategoryId,
          targetProductId,
          channelScope,
          startsAt,
          endsAt,
          maxQuota,
          usedQuota: 0,
          perUserLimit,
          burdenBearer,
          companySharePct: splitCheck.companySharePct,
          hubSharePct: splitCheck.hubSharePct,
          affiliateCommissionRule: policy.promoAffiliateCalculationRule,
          status: finalStatus,
          allowBelowMinMarginOverride: allowOverride && isSuperAdmin,
          overrideReason: allowOverride && isSuperAdmin ? overrideReason : null,
          simulatedWorstContribution: guard.simulatedWorstContribution,
          createdByUserId: actor.id,
          approvedByUserId: isSuperAdmin ? actor.id : null,
          approvedAt: isSuperAdmin ? nowIso : null,
        });

        await syncPromoToPosSettings(db);
        await db.insert(pricingChangeLogs).values({
          id: crypto.randomUUID(),
          changeCategory: 'promotion',
          newAmount: discountValue,
          newJson: JSON.stringify({
            code: codeRaw,
            name,
            promoType,
            discountValue,
            burdenBearer,
            companySharePct: splitCheck.companySharePct,
            hubSharePct: splitCheck.hubSharePct,
          }),
          changeReason: overrideReason || `Pembuatan kampanye promosi ${name}`,
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
        });

        return res.status(201).json({
          ok: true,
          id: promoId,
          status: finalStatus,
          burdenBearer,
          companySharePct: splitCheck.companySharePct,
          hubSharePct: splitCheck.hubSharePct,
          simulatedWorstContribution: guard.simulatedWorstContribution,
          message:
            finalStatus === 'active'
              ? `Promosi "${name}" aktif dan tersinkron ke Website & POS Hub.`
              : `Promosi "${name}" diajukan menunggu persetujuan Super Admin.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan promosi.',
        });
      }
    }
  );

  app.patch(
    '/api/admin/pricing/promotions/:id',
    requireSameOriginForCookieMutation,
    canUpdatePricing,
    requireSuperAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const promoId = String(req.params.id ?? '').trim();
      const nextStatus = String(req.body?.status ?? '').trim();
      if (!['active', 'paused', 'ended', 'rejected'].includes(nextStatus)) {
        return res.status(400).json({ ok: false, message: 'Status promosi tidak valid.' });
      }
      try {
        const nowIso = new Date().toISOString();
        await db
          .update(pricingPromotions)
          .set({
            status: nextStatus,
            approvedByUserId: nextStatus === 'active' ? actor.id : undefined,
            approvedAt: nextStatus === 'active' ? nowIso : undefined,
            updatedAt: nowIso,
          })
          .where(eq(pricingPromotions.id, promoId));
        await syncPromoToPosSettings(db);
        return res.json({ ok: true, message: `Status promosi diperbarui menjadi ${nextStatus}.` });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui promosi.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 10. Product Bundling Management
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/pricing/bundles',
    requireSameOriginForCookieMutation,
    canCreatePricing,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rolesSet = new Set([actor.roleCode, ...(actor.secondaryRoles ?? [])]);
      const isSuperAdmin = rolesSet.has('super_admin');
      const policy = await getCentralPricingPolicy(db);

      const bundleCode = String(req.body?.bundleCode ?? '').trim().toUpperCase();
      const name = String(req.body?.name ?? '').trim();
      const bundleRetailPrice = Math.round(Number(req.body?.bundleRetailPrice ?? 0));
      const bundleHubPrice = Math.round(Number(req.body?.bundleHubPrice ?? 0));
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!bundleCode || name.length < 3 || rawItems.length === 0) {
        return res.status(400).json({
          ok: false,
          message: 'Kode bundle, nama bundle, dan minimal 1 item produk wajib diisi.',
        });
      }
      if (bundleRetailPrice <= 0 || bundleHubPrice <= 0) {
        return res.status(400).json({
          ok: false,
          message: 'Harga jual bundle dan harga pengadaan Hub bundle wajib lebih dari Rp0.',
        });
      }

      try {
        const prodIds = [...new Set<string>(rawItems.map((i: any) => String(i?.productId ?? '').trim()).filter(Boolean))];
        const [prodRows, ctx] = await Promise.all([
          db.select().from(products).where(inArray(products.id, prodIds)),
          loadActivePricingContext(db, prodIds),
        ]);
        const prodMap = new Map(prodRows.map((p) => [p.id, p]));

        let normalTotalRetail = 0;
        let bundleHppTotal = 0;
        const preparedItems: Array<{
          productId: string;
          variantId: string | null;
          quantity: number;
          unitRetailSnapshot: number;
          unitHppSnapshot: number;
        }> = [];

        for (const it of rawItems) {
          const pid = String(it?.productId ?? '').trim();
          const qty = Math.max(1, Math.floor(Number(it?.quantity ?? 1)));
          const p = prodMap.get(pid);
          if (!p) return res.status(400).json({ ok: false, message: 'Produk item bundle tidak ditemukan.' });
          if (p.verifiedHppAmount == null || p.verifiedHppAmount <= 0) {
            return res.status(400).json({
              ok: false,
              message: `Produk "${p.name}" belum memiliki HPP (BELUM DIISI). Lengkapi HPP sebelum dimasukkan ke bundle.`,
            });
          }
          const unitRetail =
            resolveProductTierWithContext({
              candidates: ctx.candidates,
              policy,
              productId: pid,
              priceType: 'retail',
              fallbackBasePrice: p.priceAmount,
            }) ?? 0;
          normalTotalRetail += unitRetail * qty;
          bundleHppTotal += p.verifiedHppAmount * qty;
          preparedItems.push({
            productId: pid,
            variantId: it?.variantId ? String(it.variantId).trim() : null,
            quantity: qty,
            unitRetailSnapshot: unitRetail,
            unitHppSnapshot: p.verifiedHppAmount,
          });
        }

        const sim = simulateCentralPricing({
          hppUnitAmount: bundleHppTotal,
          retailPriceAmount: bundleRetailPrice,
          hubPriceAmount: bundleHubPrice,
          hubMarginTargetBps: policy.defaultHubMarginTargetBps,
          affiliateCommissionBps: policy.defaultAffiliateCommissionBps,
          minCentralContributionAmount: policy.minCentralContributionAmount,
        });

        if ((sim.centralNetContributionAfterAllCosts ?? -1) < policy.minCentralContributionAmount && !isSuperAdmin) {
          return res.status(400).json({
            ok: false,
            message: 'Sisa kontribusi pusat paket bundle di bawah batas minimum kebijakan.',
          });
        }

        const bundleId = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        const status = isSuperAdmin && req.body?.status !== 'draft' ? 'active' : 'draft';

        await db.transaction(async (tx) => {
          await tx.insert(pricingBundles).values({
            id: bundleId,
            bundleCode,
            name,
            description: req.body?.description ? String(req.body.description).trim() : null,
            channelScope: String(req.body?.channelScope ?? 'all'),
            normalTotalRetailPrice: normalTotalRetail,
            bundleRetailPrice,
            bundleHubPrice,
            bundleHppTotal,
            startsAt: req.body?.startsAt ? String(req.body.startsAt).trim() : null,
            endsAt: req.body?.endsAt ? String(req.body.endsAt).trim() : null,
            status,
            createdByUserId: actor.id,
            approvedByUserId: isSuperAdmin ? actor.id : null,
            approvedAt: isSuperAdmin ? nowIso : null,
          });
          for (const item of preparedItems) {
            await tx.insert(pricingBundleItems).values({
              id: crypto.randomUUID(),
              bundleId,
              ...item,
            });
          }
        });

        await writeAuditLog(db, actor.id, 'central_bundle_created', 'pricing_bundles', bundleId, {
          bundleCode,
          bundleRetailPrice,
          bundleHubPrice,
          bundleHppTotal,
          status,
        });

        return res.status(201).json({
          ok: true,
          id: bundleId,
          status,
          simulation: sim,
          message: `Paket bundle "${name}" berhasil disimpan (${status}).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat paket bundle.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 11. Centralized Pricing Policy Settings (Super Admin ONLY; Regional Toggle Off by Default)
  // ---------------------------------------------------------------------------
  app.put(
    '/api/admin/pricing/policy',
    requireSameOriginForCookieMutation,
    canViewPricing,
    requireSuperAdminOnly,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const current = await getCentralPricingPolicy(db);

      const roundingRaw = String(req.body?.roundingMode ?? current.roundingMode).trim() as RoundingMode;
      if (!ROUNDING_MODES.includes(roundingRaw)) {
        return res.status(400).json({ ok: false, message: 'Mode pembulatan harga tidak valid.' });
      }

      const nextPolicy: CentralPricingPolicy = {
        defaultHubMarginTargetBps: Math.max(
          100,
          Math.min(
            5000,
            Math.round(Number(req.body?.defaultHubMarginTargetBps ?? current.defaultHubMarginTargetBps))
          )
        ),
        defaultAffiliateCommissionBps: Math.max(
          0,
          Math.min(
            5000,
            Math.round(
              Number(req.body?.defaultAffiliateCommissionBps ?? current.defaultAffiliateCommissionBps)
            )
          )
        ),
        roundingMode: roundingRaw,
        minCentralContributionAmount: Math.round(
          Number(req.body?.minCentralContributionAmount ?? current.minCentralContributionAmount)
        ),
        minCentralGrossMarginBps: Math.max(
          0,
          Math.min(
            5000,
            Math.round(Number(req.body?.minCentralGrossMarginBps ?? current.minCentralGrossMarginBps))
          )
        ),
        allowNegativePromoOverride: Boolean(
          req.body?.allowNegativePromoOverride ?? current.allowNegativePromoOverride
        ),
        regionalPricingEnabled: Boolean(
          req.body?.regionalPricingEnabled ?? current.regionalPricingEnabled
        ),
        requireFinanceReviewBeforeSuperAdmin:
          req.body?.requireFinanceReviewBeforeSuperAdmin !== undefined
            ? Boolean(req.body.requireFinanceReviewBeforeSuperAdmin)
            : current.requireFinanceReviewBeforeSuperAdmin,
        promoAffiliateCalculationRule:
          req.body?.promoAffiliateCalculationRule === 'before_promo_retail'
            ? 'before_promo_retail'
            : 'after_promo_net',
      };

      const nowIso = new Date().toISOString();
      try {
        await db
          .insert(systemSettings)
          .values({
            id: 'set_pricing_central_policy',
            settingGroup: 'pricing',
            settingKey: 'pricing.central_policy',
            valueJson: JSON.stringify(nextPolicy),
            isSensitive: false,
            updatedByUserId: actor.id,
            updatedAt: nowIso,
          })
          .onConflictDoUpdate({
            target: systemSettings.settingKey,
            set: {
              valueJson: JSON.stringify(nextPolicy),
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            },
          });

        // Also sync affiliate.default_commission_rate_bps to stay single-source-of-truth with Commission Engine
        await db
          .insert(systemSettings)
          .values({
            id: 'set_affiliate_default_commission_rate_bps',
            settingGroup: 'finance',
            settingKey: 'affiliate.default_commission_rate_bps',
            valueJson: JSON.stringify(nextPolicy.defaultAffiliateCommissionBps),
            isSensitive: false,
            updatedByUserId: actor.id,
            updatedAt: nowIso,
          })
          .onConflictDoUpdate({
            target: systemSettings.settingKey,
            set: {
              valueJson: JSON.stringify(nextPolicy.defaultAffiliateCommissionBps),
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            },
          });

        await db.insert(pricingChangeLogs).values({
          id: crypto.randomUUID(),
          changeCategory: 'policy',
          previousJson: JSON.stringify(current),
          newJson: JSON.stringify(nextPolicy),
          changeReason: String(req.body?.changeReason ?? 'Pembaruan kebijakan harga terpusat oleh Super Admin'),
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
        });

        await writeAuditLog(db, actor.id, 'central_pricing_policy_updated', 'system_settings', 'pricing.central_policy', {
          ...nextPolicy,
        });

        return res.json({
          ok: true,
          policy: nextPolicy,
          message: 'Kebijakan harga terpusat berhasil disimpan & disinkronkan.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan kebijakan harga.',
        });
      }
    }
  );
}
