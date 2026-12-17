import crypto from 'node:crypto';
import { and, desc, eq, inArray, lte } from 'drizzle-orm';
import {
  pricingBundles,
  pricingBundleItems,
  pricingChangeLogs,
  pricingChangeProposals,
  pricingPromotions,
  productCategories,
  productHppProfiles,
  productPriceSchedules,
  productPrices,
  products,
  systemSettings,
} from '../db/schema';
import {
  DEFAULT_CENTRAL_PRICING_POLICY,
  evaluatePricingEligibility,
  evaluatePromotionForOrderLines,
  resolveScheduledEffectiveTierPrice,
  type CentralPricingPolicy,
  type HppCompletenessStatus,
  type PriceRecordCandidate,
  type ProductSourceType,
  type PromotionRuleSpec,
} from '../shared/centralPricing';
import { validateProductAffiliateEligibility } from '../shared/commissionWallet';
import type { DbInstance } from './stage2Routes';

export async function getCentralPricingPolicy(db: DbInstance): Promise<CentralPricingPolicy> {
  try {
    const rows = await db
      .select({ settingKey: systemSettings.settingKey, valueJson: systemSettings.valueJson })
      .from(systemSettings)
      .where(inArray(systemSettings.settingKey, ['pricing.central_policy', 'affiliate.default_commission_rate_bps']));

    const policyRow = rows.find((r) => r.settingKey === 'pricing.central_policy');
    const affRateRow = rows.find((r) => r.settingKey === 'affiliate.default_commission_rate_bps');
    const affRateParsed = affRateRow?.valueJson ? Number(JSON.parse(affRateRow.valueJson)) : NaN;
    const fallbackAffBps =
      Number.isFinite(affRateParsed) && affRateParsed > 0
        ? affRateParsed
        : DEFAULT_CENTRAL_PRICING_POLICY.defaultAffiliateCommissionBps;

    if (policyRow?.valueJson) {
      const parsed = JSON.parse(policyRow.valueJson);
      return {
        ...DEFAULT_CENTRAL_PRICING_POLICY,
        ...parsed,
        defaultHubMarginTargetBps: Number(
          parsed.defaultHubMarginTargetBps ?? DEFAULT_CENTRAL_PRICING_POLICY.defaultHubMarginTargetBps
        ),
        defaultAffiliateCommissionBps: Number(
          parsed.defaultAffiliateCommissionBps ?? fallbackAffBps
        ),
        minCentralContributionAmount: Number(
          parsed.minCentralContributionAmount ??
            DEFAULT_CENTRAL_PRICING_POLICY.minCentralContributionAmount
        ),
        minCentralGrossMarginBps: Number(
          parsed.minCentralGrossMarginBps ?? DEFAULT_CENTRAL_PRICING_POLICY.minCentralGrossMarginBps
        ),
        regionalPricingEnabled: Boolean(parsed.regionalPricingEnabled ?? false),
        allowNegativePromoOverride: Boolean(parsed.allowNegativePromoOverride ?? false),
        requireFinanceReviewBeforeSuperAdmin:
          parsed.requireFinanceReviewBeforeSuperAdmin !== false,
      };
    }
    return {
      ...DEFAULT_CENTRAL_PRICING_POLICY,
      defaultAffiliateCommissionBps: fallbackAffBps,
    };
  } catch {
    // Fallback cleanly to defaults
  }
  return { ...DEFAULT_CENTRAL_PRICING_POLICY };
}

/**
 * Automatically applies any approved scheduled price or HPP proposals whose effectiveFrom <= now.
 * Strictly preserves past order snapshots and writes immutable change logs once per proposal.
 */
export async function activateDuePriceSchedules(
  db: DbInstance,
  nowIso: string = new Date().toISOString()
): Promise<number> {
  let activatedCount = 0;
  try {
    const dueProposals = await db
      .select()
      .from(pricingChangeProposals)
      .where(
        and(
          eq(pricingChangeProposals.status, 'SCHEDULED'),
          lte(pricingChangeProposals.effectiveFrom, nowIso)
        )
      );

    for (const prop of dueProposals) {
      await applyApprovedProposalToCatalog(db, prop.id, nowIso);
      activatedCount += 1;
    }
  } catch {
    // Ignore transient schedule activation errors if schema tables are mid-bootstrap
  }
  return activatedCount;
}

export async function applyApprovedProposalToCatalog(
  db: DbInstance,
  proposalId: string,
  nowIso: string = new Date().toISOString()
): Promise<void> {
  const rows = await db
    .select()
    .from(pricingChangeProposals)
    .where(eq(pricingChangeProposals.id, proposalId))
    .limit(1);
  if (rows.length === 0) return;
  const prop = rows[0];
  if (prop.status !== 'APPROVED' && prop.status !== 'SCHEDULED') return;

  const variantKey = prop.variantKey || '__BASE__';
  const variantId = prop.variantId ?? null;

  await db.transaction(async (tx) => {
    if (prop.proposalType === 'hpp' && prop.productId) {
      let parsedNew: Record<string, unknown> = {};
      try {
        parsedNew = JSON.parse(prop.newValueJson);
      } catch {
        parsedNew = {};
      }
      await tx
        .update(productHppProfiles)
        .set({ status: 'superseded', updatedAt: nowIso })
        .where(
          and(
            eq(productHppProfiles.productId, prop.productId),
            eq(productHppProfiles.variantKey, variantKey),
            eq(productHppProfiles.status, 'active')
          )
        );

      const hppProfileId = crypto.randomUUID();
      const sourceType = String(parsedNew.sourceType ?? 'SELF_PRODUCED');
      const hppCompletenessStatus = String(parsedNew.hppCompletenessStatus ?? 'VERIFIED');
      const hppDetailStatus = String(parsedNew.hppDetailStatus ?? 'SUDAH_DIHITUNG');
      const costAllocationMethod = String(parsedNew.costAllocationMethod ?? 'equal_unit');
      const nullableInt = (val: unknown): number | null => {
        if (val === null || val === undefined || val === '') return null;
        const n = Math.round(Number(val));
        return Number.isFinite(n) && n >= 0 ? n : null;
      };

      await tx.insert(productHppProfiles).values({
        id: hppProfileId,
        productId: prop.productId,
        variantId,
        variantKey,
        sourceType,
        hppCompletenessStatus,
        hppDetailStatus,
        costAllocationMethod,
        consignmentShareBps: nullableInt(parsedNew.consignmentShareBps),
        consignmentPayoutAmount: nullableInt(parsedNew.consignmentPayoutAmount),
        supplierId: parsedNew.supplierId ? String(parsedNew.supplierId) : null,
        supplierOrUmkmName: parsedNew.supplierOrUmkmName ? String(parsedNew.supplierOrUmkmName) : null,
        purchaseUnitLabel: parsedNew.purchaseUnitLabel ? String(parsedNew.purchaseUnitLabel) : null,
        unitsPerPurchasePack: Math.max(1, Math.floor(Number(parsedNew.unitsPerPurchasePack ?? 1))),
        purchasePricePerUnit:
          parsedNew.purchasePricePerUnit != null ? Math.round(Number(parsedNew.purchasePricePerUnit)) : 0,
        purchaseQty: Math.max(1, Math.floor(Number(parsedNew.purchaseQty ?? 1))),
        purchaseDiscountAmount: Math.max(0, Math.round(Number(parsedNew.purchaseDiscountAmount ?? 0))),
        freightCost: nullableInt(parsedNew.freightCost),
        repackagingCost: nullableInt(parsedNew.repackagingCost),
        handlingCost: nullableInt(parsedNew.handlingCost),
        otherDirectCost: nullableInt(parsedNew.otherDirectCost),
        purchaseDate: parsedNew.purchaseDate ? String(parsedNew.purchaseDate) : null,
        proofUrl: parsedNew.proofUrl ? String(parsedNew.proofUrl) : null,
        agreementNotes: parsedNew.agreementNotes ? String(parsedNew.agreementNotes) : null,
        unknownCostFieldsJson: Array.isArray(parsedNew.unknownCostFields)
          ? JSON.stringify(parsedNew.unknownCostFields)
          : null,
        rawMaterialMainCost: Number(parsedNew.rawMaterialMainCost ?? 0),
        rawMaterialAuxCost: Number(parsedNew.rawMaterialAuxCost ?? 0),
        packagingPrimaryCost: Number(parsedNew.packagingPrimaryCost ?? 0),
        packagingSecondaryLabelCost: Number(parsedNew.packagingSecondaryLabelCost ?? 0),
        directLaborCost: Number(parsedNew.directLaborCost ?? 0),
        productionUtilitiesCost: Number(parsedNew.productionUtilitiesCost ?? 0),
        equipmentDepreciationCost: Number(parsedNew.equipmentDepreciationCost ?? 0),
        qualityControlCost: Number(parsedNew.qualityControlCost ?? 0),
        productionWasteCost: Number(parsedNew.productionWasteCost ?? 0),
        otherProductionCost: Number(parsedNew.otherProductionCost ?? 0),
        batchOutputUnits: Math.max(1, Number(parsedNew.batchOutputUnits ?? 1)),
        sellableUnits: Math.max(1, Number(parsedNew.sellableUnits ?? 1)),
        totalProductionCost: Number(parsedNew.totalProductionCost ?? prop.proposedAmount),
        unitHppAmount: prop.proposedAmount,
        companyOpsCostPerUnit: Number(parsedNew.companyOpsCostPerUnit ?? 0),
        hubDistributionCostPerUnit: Number(parsedNew.hubDistributionCostPerUnit ?? 0),
        taxAndTransactionFeePerUnit: Number(parsedNew.taxAndTransactionFeePerUnit ?? 0),
        effectiveFrom: prop.effectiveFrom,
        notes: prop.changeReason,
        status: 'active',
        createdByUserId: prop.proposedByUserId,
        verifiedByUserId: prop.financeReviewedByUserId ?? prop.approvedByUserId,
        approvedByUserId: prop.approvedByUserId,
        approvedAt: prop.approvedAt ?? nowIso,
      });

      if (!variantId) {
        const prodUpdate: Record<string, unknown> = {
          verifiedHppAmount: prop.proposedAmount,
          sourceType,
          hppCompletenessStatus,
          marginReviewedByUserId: prop.approvedByUserId ?? prop.financeReviewedByUserId,
          marginReviewedAt: nowIso,
          updatedAt: nowIso,
        };
        if (parsedNew.supplierId !== undefined) {
          prodUpdate.supplierId = parsedNew.supplierId ? String(parsedNew.supplierId) : null;
        }
        if (parsedNew.supplierOrUmkmName !== undefined) {
          prodUpdate.supplierOrUmkmName = parsedNew.supplierOrUmkmName
            ? String(parsedNew.supplierOrUmkmName)
            : null;
        }
        if (parsedNew.consignmentPartnerName !== undefined) {
          prodUpdate.consignmentPartnerName = parsedNew.consignmentPartnerName
            ? String(parsedNew.consignmentPartnerName)
            : null;
        }
        if (parsedNew.consignmentCommissionBps !== undefined) {
          prodUpdate.consignmentCommissionBps = nullableInt(parsedNew.consignmentCommissionBps);
        }
        if (parsedNew.consignmentSettlementDays !== undefined) {
          prodUpdate.consignmentSettlementDays = nullableInt(parsedNew.consignmentSettlementDays);
        }
        await tx.update(products).set(prodUpdate).where(eq(products.id, prop.productId));
      }
    } else if (prop.productId && prop.targetPriceType && prop.targetPriceType !== 'hpp') {
      const priceType = prop.targetPriceType;
      // Record active schedule row
      await tx.insert(productPriceSchedules).values({
        id: crypto.randomUUID(),
        productId: prop.productId,
        variantId,
        variantKey,
        priceType,
        amount: prop.proposedAmount,
        currency: 'IDR',
        minQty: 1,
        regionCode: prop.regionCode ?? null,
        validFrom: prop.effectiveFrom,
        validUntil: prop.effectiveUntil ?? null,
        isActive: true,
        proposalId: prop.id,
        approvedByUserId: prop.approvedByUserId,
      });

      // If standard national price (no regionCode), also upsert canonical product_prices row
      if (!prop.regionCode) {
        const existingTier = await tx
          .select({ id: productPrices.id })
          .from(productPrices)
          .where(
            and(
              eq(productPrices.productId, prop.productId),
              eq(productPrices.variantKey, variantKey),
              eq(productPrices.priceType, priceType),
              eq(productPrices.minQty, 1)
            )
          )
          .limit(1);

        if (existingTier.length > 0) {
          await tx
            .update(productPrices)
            .set({
              amount: prop.proposedAmount,
              isActive: true,
              validFrom: prop.effectiveFrom,
              validUntil: prop.effectiveUntil ?? null,
              updatedAt: nowIso,
            })
            .where(eq(productPrices.id, existingTier[0].id));
        } else {
          await tx.insert(productPrices).values({
            id: crypto.randomUUID(),
            productId: prop.productId,
            variantId,
            variantKey,
            priceType,
            amount: prop.proposedAmount,
            currency: 'IDR',
            minQty: 1,
            isActive: true,
            validFrom: prop.effectiveFrom,
            validUntil: prop.effectiveUntil ?? null,
          });
        }

        if (!variantId && priceType === 'retail') {
          await tx
            .update(products)
            .set({ priceAmount: prop.proposedAmount, updatedAt: nowIso })
            .where(eq(products.id, prop.productId));
        }
      }
    }

    await tx
      .update(pricingChangeProposals)
      .set({
        status: 'APPLIED',
        appliedAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(pricingChangeProposals.id, prop.id));

    await tx.insert(pricingChangeLogs).values({
      id: crypto.randomUUID(),
      productId: prop.productId,
      variantId,
      changeCategory: prop.targetPriceType ?? prop.proposalType,
      previousAmount: prop.oldAmount,
      newAmount: prop.proposedAmount,
      previousJson: prop.oldValueJson,
      newJson: prop.newValueJson,
      effectiveFrom: prop.effectiveFrom,
      changeReason: prop.changeReason,
      proposalId: prop.id,
      actorUserId: prop.approvedByUserId ?? prop.proposedByUserId,
      actorRole: 'super_admin',
    });
  });

  if (prop.productId && !variantId) {
    try {
      const [prodRows, hppRows, priceRows, policy] = await Promise.all([
        db.select().from(products).where(eq(products.id, prop.productId)).limit(1),
        db
          .select()
          .from(productHppProfiles)
          .where(
            and(
              eq(productHppProfiles.productId, prop.productId),
              eq(productHppProfiles.variantKey, '__BASE__'),
              eq(productHppProfiles.status, 'active')
            )
          )
          .limit(1),
        db
          .select()
          .from(productPrices)
          .where(
            and(
              eq(productPrices.productId, prop.productId),
              eq(productPrices.variantKey, '__BASE__'),
              eq(productPrices.isActive, true)
            )
          ),
        getCentralPricingPolicy(db),
      ]);
      const prod = prodRows[0];
      if (prod) {
        const activeHpp = hppRows[0] ?? null;
        const retailRow = priceRows.find((r) => r.priceType === 'retail');
        const hubRow = priceRows.find((r) => r.priceType === 'hub');
        let unknownFields: string[] = [];
        if (activeHpp?.unknownCostFieldsJson) {
          try {
            unknownFields = JSON.parse(activeHpp.unknownCostFieldsJson);
          } catch {
            unknownFields = [];
          }
        }
        const hppAmount = activeHpp?.unitHppAmount ?? prod.verifiedHppAmount ?? null;
        const elig = evaluatePricingEligibility({
          hppUnitAmount: hppAmount,
          hppCompletenessStatus:
            hppAmount && hppAmount > 0
              ? ((activeHpp?.hppCompletenessStatus ??
                  prod.hppCompletenessStatus ??
                  'VERIFIED') as HppCompletenessStatus)
              : 'BELUM_DIISI',
          sourceType: (activeHpp?.sourceType ?? prod.sourceType ?? 'SELF_PRODUCED') as ProductSourceType,
          unknownCostFields: unknownFields,
          retailPriceAmount: retailRow?.amount ?? prod.priceAmount ?? null,
          hubPriceAmount: hubRow?.amount ?? null,
          companyOpsCostPerUnit: activeHpp?.companyOpsCostPerUnit ?? 0,
          hubDistributionCostPerUnit: activeHpp?.hubDistributionCostPerUnit ?? 0,
          taxAndTransactionFeePerUnit: activeHpp?.taxAndTransactionFeePerUnit ?? 0,
          hubMarginTargetBps: policy.defaultHubMarginTargetBps,
          affiliateCommissionBps: prod.commissionRateBps ?? policy.defaultAffiliateCommissionBps,
          roundingMode: policy.roundingMode,
          minCentralContributionAmount: policy.minCentralContributionAmount,
          affiliateCalculationRule: policy.promoAffiliateCalculationRule,
        });
        const effectiveRetailForComm = retailRow?.amount ?? prod.priceAmount ?? null;
        let nextCommEligibilityStatus = prod.commissionEligibilityStatus ?? 'not_configured';
        let nextAffiliateEligible = Boolean(prod.affiliateEligible);
        let nextIneligibleReason: string | null = prod.affiliateIneligibleReason ?? null;
        if (nextAffiliateEligible && hppAmount && effectiveRetailForComm) {
          const affRes = validateProductAffiliateEligibility({
            priceAmount: effectiveRetailForComm,
            verifiedHppAmount: hppAmount,
            affiliateEligible: true,
            commissionRateBps: prod.commissionRateBps,
            defaultRateBps: policy.defaultAffiliateCommissionBps,
          });
          if (!affRes.valid) {
            nextAffiliateEligible = false;
            nextCommEligibilityStatus = affRes.eligibilityStatus;
            nextIneligibleReason = affRes.error ?? 'Margin bersih tidak mencukupi untuk komisi Affiliate 5%.';
          } else if (elig.status === 'TIDAK_LAYAK') {
            nextAffiliateEligible = false;
            nextCommEligibilityStatus = 'ineligible';
            nextIneligibleReason =
              elig.checks.find((c) => !c.passed && c.severity === 'critical')?.detail ??
              elig.summaryLabel ??
              'Kontribusi bersih pusat (setelah harga Hub & HPP) tidak mencukupi untuk komisi Affiliate.';
          } else {
            nextAffiliateEligible = true;
            nextCommEligibilityStatus = affRes.eligibilityStatus;
            nextIneligibleReason = null;
          }
        }
        await db
          .update(products)
          .set({
            pricingEligibilityStatus: elig.status,
            affiliateEligible: nextAffiliateEligible,
            commissionEligibilityStatus: nextCommEligibilityStatus,
            affiliateIneligibleReason: nextIneligibleReason,
            updatedAt: nowIso,
          })
          .where(eq(products.id, prod.id));
      }
    } catch {
      // Non-fatal eligibility status sync
    }
  }
}

export async function loadActivePricingContext(
  db: DbInstance,
  productIds: string[],
  atIso: string = new Date().toISOString()
) {
  await activateDuePriceSchedules(db, atIso);
  const policy = await getCentralPricingPolicy(db);

  if (productIds.length === 0) {
    return {
      policy,
      candidates: [] as PriceRecordCandidate[],
      activePromotions: [] as PromotionRuleSpec[],
    };
  }

  const [basePrices, schedPrices, promoRows] = await Promise.all([
    db
      .select()
      .from(productPrices)
      .where(and(inArray(productPrices.productId, productIds), eq(productPrices.isActive, true))),
    db
      .select()
      .from(productPriceSchedules)
      .where(
        and(
          inArray(productPriceSchedules.productId, productIds),
          eq(productPriceSchedules.isActive, true)
        )
      )
      .orderBy(desc(productPriceSchedules.validFrom), desc(productPriceSchedules.createdAt)),
    db.select().from(pricingPromotions).where(eq(pricingPromotions.status, 'active')),
  ]);

  const candidates: PriceRecordCandidate[] = [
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

  const activePromotions: PromotionRuleSpec[] = promoRows.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    promoType: p.promoType as PromotionRuleSpec['promoType'],
    discountValue: p.discountValue,
    maxDiscountAmount: p.maxDiscountAmount,
    minPurchaseAmount: p.minPurchaseAmount,
    scopeType: p.scopeType as PromotionRuleSpec['scopeType'],
    targetCategoryId: p.targetCategoryId,
    targetProductId: p.targetProductId,
    channelScope: p.channelScope as PromotionRuleSpec['channelScope'],
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    maxQuota: p.maxQuota,
    usedQuota: p.usedQuota,
    perUserLimit: p.perUserLimit,
    burdenBearer: (
      p.burdenBearer === 'hub' || p.burdenBearer === 'shared' ? p.burdenBearer : 'company'
    ) as 'company' | 'hub' | 'shared',
    companySharePct: p.companySharePct ?? (p.burdenBearer === 'hub' ? 0 : 100),
    hubSharePct: p.hubSharePct ?? (p.burdenBearer === 'hub' ? 100 : 0),
    status: p.status,
    allowBelowMinMarginOverride: Boolean(p.allowBelowMinMarginOverride),
    overrideReason: p.overrideReason,
  }));

  return { policy, candidates, activePromotions };
}

export function resolveProductTierWithContext(params: {
  candidates: PriceRecordCandidate[];
  policy: CentralPricingPolicy;
  productId: string;
  variantId?: string | null;
  priceType: string;
  fallbackBasePrice: number | null;
  quantity?: number;
  atIso?: string;
  regionCode?: string | null;
}): number | null {
  const res = resolveScheduledEffectiveTierPrice({
    priceRows: params.candidates,
    fallbackBasePrice: params.fallbackBasePrice,
    productId: params.productId,
    variantId: params.variantId,
    priceType: params.priceType,
    quantity: params.quantity,
    atIso: params.atIso,
    regionCode: params.regionCode,
    regionalPricingEnabled: params.policy.regionalPricingEnabled,
  });
  return res.amount;
}

export async function evaluateCartPromotionsServer(params: {
  db: DbInstance;
  promoCode?: string | null;
  channel: 'website' | 'hub_pos';
  subtotalAmount: number;
  lines: Array<{ productId: string; categoryId: string | null; lineTotalAmount: number }>;
  atIso?: string;
}) {
  const { activePromotions } = await loadActivePricingContext(
    params.db,
    [...new Set(params.lines.map((l) => l.productId))],
    params.atIso
  );
  return evaluatePromotionForOrderLines({
    promotions: activePromotions,
    promoCode: params.promoCode,
    channel: params.channel,
    subtotalAmount: params.subtotalAmount,
    lines: params.lines,
    atIso: params.atIso,
  });
}

export async function loadActiveCustomerBundlesPublic(db: DbInstance, atIso: string = new Date().toISOString()) {
  const [bundles, items, prods] = await Promise.all([
    db.select().from(pricingBundles).where(eq(pricingBundles.status, 'active')),
    db.select().from(pricingBundleItems),
    db
      .select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        imageUrl: products.imageUrl,
        categoryName: productCategories.name,
      })
      .from(products)
      .leftJoin(productCategories, eq(products.categoryId, productCategories.id)),
  ]);
  const prodMap = new Map(prods.map((p) => [p.id, p]));
  const itemsByBundle = new Map<string, typeof items>();
  for (const it of items) {
    const arr = itemsByBundle.get(it.bundleId) ?? [];
    arr.push(it);
    itemsByBundle.set(it.bundleId, arr);
  }
  const nowMs = Date.parse(atIso);
  return bundles
    .filter((b) => {
      if (b.startsAt && Number.isFinite(Date.parse(b.startsAt)) && nowMs < Date.parse(b.startsAt)) {
        return false;
      }
      if (b.endsAt && Number.isFinite(Date.parse(b.endsAt)) && nowMs > Date.parse(b.endsAt)) {
        return false;
      }
      return true;
    })
    .map((b) => ({
      id: b.id,
      bundleCode: b.bundleCode,
      name: b.name,
      description: b.description,
      channelScope: b.channelScope,
      normalTotalRetailPrice: b.normalTotalRetailPrice,
      bundleRetailPrice: b.bundleRetailPrice,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      // Confidential HPP and Hub price strictly stripped from public bundle payload!
      items: (itemsByBundle.get(b.id) ?? []).map((it) => {
        const p = prodMap.get(it.productId);
        return {
          productId: it.productId,
          variantId: it.variantId,
          productName: p?.name ?? it.productId,
          sku: p?.sku ?? null,
          quantity: it.quantity,
          unitRetailSnapshot: it.unitRetailSnapshot,
        };
      }),
    }));
}
