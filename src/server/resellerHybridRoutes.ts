import crypto from 'node:crypto';
import type { Express, NextFunction, Response } from 'express';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  administrativeNotifications,
  commissionPolicies,
  commissionRecords,
  faqs,
  fulfillments,
  hubProfiles,
  inventoryBalances,
  inventoryMovements,
  notificationRecipients,
  orderItems,
  orders,
  orderStatusHistory,
  partnerProfiles,
  partnerWallets,
  payments,
  productCategories,
  productPrices,
  products,
  productVariants,
  referralRelationships,
  resellerCustomers,
  resellerPackageOrders,
  resellerPricingRules,
  resellerStockOrderItems,
  resellerStockOrders,
  stockReservations,
  users,
  warehouses,
} from '../db/schema';
import { generateOrderNumber, isStockReservedStatus, type OrderStatus } from '../shared/commerce';
import { hasOperationalCapability, generateOperationalCode } from '../shared/operations';
import {
  computeItemGrossProfit,
  evaluateHybridCartSources,
  resolveStockOwnerFromWarehouse,
  validateResellerPricingRuleInput,
  validateResellerSellingPrice,
  type FulfillmentSourceType,
  type HybridSourceSelectionItem,
} from '../shared/resellerHybrid';
import { isAdminRole } from './auth';
import { emitAdminNotification } from './enterpriseNotifications';
import {
  ensureResellerWarehouse,
  getWarehouseOwnerMeta,
  releaseOrderStockReservationsTx,
  upsertBalanceAndSyncLegacyStock,
} from './inventoryHelpers';
import { createAndQueueBusinessNotification } from './notificationEngine';
import { requireCapability } from './rbac';
import {
  type AuthedRequest,
  loadAuthenticatedUserById,
  requireAuth,
  resolveSessionUser,
  writeAuditLog,
} from './stage2Routes';

interface ResellerContext {
  partnerId: string;
  partnerCode: string;
  businessName: string;
  userId: string;
  resellerWarehouseId: string;
  resellerWarehouseName: string;
}

type ResellerAuthedRequest = AuthedRequest & { resellerCtx?: ResellerContext };

async function requireApprovedReseller(
  req: ResellerAuthedRequest,
  res: Response,
  next: NextFunction
) {
  const config = getTursoConfigStatus();
  const db = getDb();
  if (!config.configured || !db) {
    return res.status(503).json({ ok: false, message: config.message });
  }

  try {
    const user = await resolveSessionUser(req);
    if (!user) {
      return res.status(401).json({
        ok: false,
        message: 'Authentication required. Please sign in to continue.',
      });
    }

    const pp = user.partnerProfile;
    if (!pp || pp.partnerTier !== 'reseller' || pp.verificationStatus !== 'approved') {
      return res.status(403).json({
        ok: false,
        message:
          'Akses khusus untuk Affiliate Reseller DGOINKS yang telah diverifikasi dan diaktifkan administrator.',
      });
    }

    req.authUser = user;
    req.resellerCtx = {
      partnerId: pp.id,
      partnerCode: pp.partnerCode,
      businessName: pp.businessName,
      userId: user.id,
      resellerWarehouseId: '',
      resellerWarehouseName: 'Affiliate Tanpa Gudang',
    };

    return next();
  } catch (err) {
    return res.status(500).json({
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to verify reseller access.',
    });
  }
}

export function registerResellerHybridRoutes(app: Express) {
  const blockDeprecatedStockResellerFlow = (
    req: AuthedRequest,
    res: Response,
    next: NextFunction
  ) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      return next();
    }
    return res.status(410).json({
      ok: false,
      deprecated: true,
      code: 'AFFILIATE_ZERO_STOCK_POLICY',
      message:
        'Kebijakan resmi DGOINKS: Model Reseller adalah Affiliate Tanpa Stok. Alur pembelian stok reseller, dropship, pelanggan reseller manual, dan harga reseller 3-lapis sudah dinonaktifkan.',
    });
  };

  app.use('/api/operations/reseller-pricing', blockDeprecatedStockResellerFlow);
  app.use('/api/reseller/stock-orders', blockDeprecatedStockResellerFlow);
  app.use('/api/operations/reseller-stock-orders', blockDeprecatedStockResellerFlow);
  app.use('/api/reseller/orders', blockDeprecatedStockResellerFlow);
  app.use('/api/reseller/customers', blockDeprecatedStockResellerFlow);

  const canReadPricingOrCatalog = async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction
  ) => {
    const db = getDb();
    if (!db) return res.status(503).json({ ok: false, message: 'Database unavailable.' });
    const user = await resolveSessionUser(req);
    if (!user) return res.status(401).json({ ok: false, message: 'Authentication required.' });
    const allowed =
      hasOperationalCapability(user.roleCode, user.secondaryRoles, 'pricing.manage') ||
      hasOperationalCapability(user.roleCode, user.secondaryRoles, 'catalog.manage') ||
      hasOperationalCapability(user.roleCode, user.secondaryRoles, 'operations.dashboard.read');
    if (!allowed) {
      return res.status(403).json({ ok: false, message: 'Insufficient permissions.' });
    }
    req.authUser = user;
    return next();
  };

  // ===========================================================================
  // 1. Admin 3-Tier Reseller Pricing Configuration (No Fabricated Margins)
  // ===========================================================================
  app.get(
    '/api/operations/reseller-pricing',
    canReadPricingOrCatalog,
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [prodRows, varRows, ruleRows] = await Promise.all([
          db
            .select({
              id: products.id,
              sku: products.sku,
              name: products.name,
              categoryName: productCategories.name,
              priceAmount: products.priceAmount,
              currency: products.currency,
              status: products.status,
              unitLabel: products.unitLabel,
            })
            .from(products)
            .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
            .orderBy(asc(products.name)),
          db
            .select()
            .from(productVariants)
            .orderBy(asc(productVariants.sortOrder), asc(productVariants.variantName)),
          db.select().from(resellerPricingRules),
        ]);

        const ruleMap = new Map(
          ruleRows.map((r) => [`${r.productId}::${r.variantKey || '__BASE__'}`, r])
        );
        const variantsByProd = new Map<string, typeof varRows>();
        for (const v of varRows) {
          const list = variantsByProd.get(v.productId) ?? [];
          list.push(v);
          variantsByProd.set(v.productId, list);
        }

        const items = prodRows.map((p) => {
          const baseRule = ruleMap.get(`${p.id}::__BASE__`) ?? null;
          const variants = (variantsByProd.get(p.id) ?? []).map((v) => ({
            ...v,
            rule: ruleMap.get(`${p.id}::${v.id}`) ?? null,
          }));
          return {
            ...p,
            baseRule,
            variants,
          };
        });

        return res.json({ items });
      } catch (err) {
        return res.status(500).json({
          items: [],
          message: err instanceof Error ? err.message : 'Unable to load reseller pricing rules.',
        });
      }
    }
  );

  app.put(
    '/api/operations/reseller-pricing',
    requireCapability('pricing.manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;

      const productId = String(req.body?.productId ?? '').trim();
      const variantId = req.body?.variantId ? String(req.body.variantId).trim() : null;
      const variantKey = variantId || '__BASE__';

      const parseNullableInt = (val: unknown): number | null => {
        if (val === null || val === undefined || val === '') return null;
        const n = Number(val);
        return Number.isFinite(n) ? Math.round(n) : NaN;
      };

      const ruleInput = {
        companyBasePrice: parseNullableInt(req.body?.companyBasePrice),
        resellerSpecialPrice: parseNullableInt(req.body?.resellerSpecialPrice),
        recommendedRetailPrice: parseNullableInt(req.body?.recommendedRetailPrice),
        minSellingPrice: parseNullableInt(req.body?.minSellingPrice),
        maxSellingPrice: parseNullableInt(req.body?.maxSellingPrice),
        isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true,
      };

      if (!productId) {
        return res.status(400).json({ ok: false, message: 'productId is required.' });
      }

      const validation = validateResellerPricingRuleInput(ruleInput);
      if (!validation.valid) {
        return res.status(400).json({
          ok: false,
          message: Object.values(validation.errors)[0] || 'Invalid reseller pricing rule.',
          errors: validation.errors,
        });
      }

      try {
        const prodRows = await db
          .select({ id: products.id, name: products.name, currency: products.currency })
          .from(products)
          .where(eq(products.id, productId))
          .limit(1);
        if (prodRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Product not found.' });
        }

        const nowIso = new Date().toISOString();
        const existing = await db
          .select()
          .from(resellerPricingRules)
          .where(
            and(
              eq(resellerPricingRules.productId, productId),
              eq(resellerPricingRules.variantKey, variantKey)
            )
          )
          .limit(1);

        let ruleId: string;
        await db.transaction(async (tx) => {
          if (existing.length > 0) {
            ruleId = existing[0].id;
            await tx
              .update(resellerPricingRules)
              .set({
                companyBasePrice: ruleInput.companyBasePrice,
                resellerSpecialPrice: ruleInput.resellerSpecialPrice,
                recommendedRetailPrice: ruleInput.recommendedRetailPrice,
                minSellingPrice: ruleInput.minSellingPrice,
                maxSellingPrice: ruleInput.maxSellingPrice,
                isActive: ruleInput.isActive,
                updatedByUserId: actor.id,
                updatedAt: nowIso,
              })
              .where(eq(resellerPricingRules.id, ruleId));
          } else {
            ruleId = crypto.randomUUID();
            await tx.insert(resellerPricingRules).values({
              id: ruleId,
              productId,
              variantId,
              variantKey,
              companyBasePrice: ruleInput.companyBasePrice,
              resellerSpecialPrice: ruleInput.resellerSpecialPrice,
              recommendedRetailPrice: ruleInput.recommendedRetailPrice,
              minSellingPrice: ruleInput.minSellingPrice,
              maxSellingPrice: ruleInput.maxSellingPrice,
              currency: prodRows[0].currency || 'IDR',
              isActive: ruleInput.isActive,
              updatedByUserId: actor.id,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }

          // Keep base tier reseller price synchronized on product_prices when active & configured
          if (!variantId && ruleInput.resellerSpecialPrice && ruleInput.resellerSpecialPrice > 0) {
            const existingTierPrice = await tx
              .select({ id: productPrices.id })
              .from(productPrices)
              .where(
                and(
                  eq(productPrices.productId, productId),
                  eq(productPrices.priceType, 'reseller')
                )
              )
              .limit(1);

            if (existingTierPrice.length > 0) {
              await tx
                .update(productPrices)
                .set({
                  amount: ruleInput.resellerSpecialPrice,
                  isActive: ruleInput.isActive,
                  updatedAt: nowIso,
                })
                .where(eq(productPrices.id, existingTierPrice[0].id));
            } else {
              await tx.insert(productPrices).values({
                id: crypto.randomUUID(),
                productId,
                priceType: 'reseller',
                amount: ruleInput.resellerSpecialPrice,
                currency: prodRows[0].currency || 'IDR',
                minQty: 1,
                isActive: ruleInput.isActive,
              });
            }
          }
        });

        await writeAuditLog(db, actor.id, 'reseller_pricing_rule_saved', 'reseller_pricing_rules', productId, {
          variantId,
          variantKey,
          ...ruleInput,
        });

        return res.json({
          ok: true,
          message: `Kebijakan harga reseller 3-lapis untuk "${prodRows[0].name}" berhasil disimpan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to save reseller pricing rule.',
        });
      }
    }
  );

  // ===========================================================================
  // 2. Reseller Hybrid Workspace Endpoints (/api/reseller/*)
  // ===========================================================================

  // 2a. Dashboard Overview (100% Real DB Data)
  app.get(
    '/api/reseller/dashboard',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;

      try {
        const [resellerOrders, stockBalances, customerCountRows, stockPos, activePolicies] =
          await Promise.all([
            db
              .select()
              .from(orders)
              .where(eq(orders.resellerPartnerId, ctx.partnerId))
              .orderBy(desc(orders.createdAt)),
            db
              .select()
              .from(inventoryBalances)
              .where(eq(inventoryBalances.warehouseId, ctx.resellerWarehouseId)),
            db
              .select({ total: sql<number>`COUNT(*)` })
              .from(resellerCustomers)
              .where(eq(resellerCustomers.resellerPartnerId, ctx.partnerId)),
            db
              .select()
              .from(resellerStockOrders)
              .where(eq(resellerStockOrders.resellerPartnerId, ctx.partnerId))
              .orderBy(desc(resellerStockOrders.createdAt)),
            db
              .select({ id: commissionPolicies.id })
              .from(commissionPolicies)
              .where(eq(commissionPolicies.policyStatus, 'active')),
          ]);

        const nonCancelledOrders = resellerOrders.filter((o) => o.orderStatus !== 'cancelled');
        const orderIds = nonCancelledOrders.map((o) => o.id);
        const itemRows =
          orderIds.length > 0
            ? await db
                .select()
                .from(orderItems)
                .where(inArray(orderItems.orderId, orderIds))
            : [];

        let ownStockSalesAmount = 0;
        let dropshipSalesAmount = 0;
        let estimatedGrossProfit = 0;

        for (const it of itemRows) {
          if (it.fulfillmentSourceType === 'reseller_own_stock') {
            ownStockSalesAmount += it.lineTotalAmount;
          } else {
            dropshipSalesAmount += it.lineTotalAmount;
          }
          estimatedGrossProfit += it.estimatedGrossProfit ?? 0;
        }

        const activeOrdersCount = resellerOrders.filter((o) =>
          [
            'pending',
            'awaiting_payment',
            'pending_payment',
            'payment_pending_verification',
            'paid',
            'confirmed',
            'processing',
            'ready_for_fulfillment',
            'shipped',
          ].includes(o.orderStatus)
        ).length;

        const ownStockUnitsAvailable = stockBalances.reduce(
          (sum, b) => sum + Number(b.quantityAvailable ?? 0),
          0
        );
        const ownStockUnitsReserved = stockBalances.reduce(
          (sum, b) => sum + Number(b.quantityReserved ?? 0),
          0
        );
        const ownStockUnitsIncoming = stockBalances.reduce(
          (sum, b) => sum + Number(b.quantityIncoming ?? 0),
          0
        );

        const totalSalesAmount = nonCancelledOrders.reduce(
          (sum, o) => sum + Number(o.totalAmount ?? 0),
          0
        );

        const pkgOrders = await db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.userId, ctx.userId))
          .orderBy(desc(resellerPackageOrders.createdAt))
          .limit(1);
        const latestPkgOrder = pkgOrders[0] ?? null;

        return res.json({
          metrics: {
            totalSalesAmount,
            totalOrdersCount: nonCancelledOrders.length,
            activeOrdersCount,
            ownStockUnitsAvailable,
            ownStockUnitsReserved,
            ownStockUnitsIncoming,
            ownStockSalesAmount,
            dropshipSalesAmount,
            estimatedGrossProfit,
            customerCount: Number(customerCountRows[0]?.total ?? 0),
            stockPoCount: stockPos.length,
            pendingStockPoCount: stockPos.filter((p) =>
              ['pending_payment', 'payment_pending_verification', 'paid_verified', 'dispatched'].includes(
                p.status
              )
            ).length,
          },
          packageOverview: {
            packageName:
              req.authUser?.partnerProfile?.packageNameSnapshot ??
              latestPkgOrder?.packageNameSnapshot ??
              null,
            packageOrderNumber: latestPkgOrder?.orderNumber ?? null,
            packagePaymentStatus: latestPkgOrder?.paymentStatus ?? null,
            packageFulfillmentStatus: latestPkgOrder?.fulfillmentStatus ?? null,
            registeredAt: req.authUser?.partnerProfile?.approvedAt ?? req.authUser?.createdAt ?? null,
            packageExpiresAt: req.authUser?.partnerProfile?.packageExpiresAt ?? null,
            verificationStatus: req.authUser?.partnerProfile?.verificationStatus ?? 'approved',
          },
          commissionPolicyActive: activePolicies.length > 0,
          resellerWarehouse: {
            id: ctx.resellerWarehouseId,
            name: ctx.resellerWarehouseName,
          },
          recentOrders: resellerOrders.slice(0, 6),
        });
      } catch (err) {
        return res.status(500).json({
          message: err instanceof Error ? err.message : 'Unable to load reseller dashboard.',
        });
      }
    }
  );

  // 2a-bis. Reseller Sales Report Endpoint (Real DB Aggregation by Mode & Period)
  app.get(
    '/api/reseller/sales-report',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const modeFilter = String(req.query.mode ?? 'all').trim();

      try {
        const allOrders = await db
          .select()
          .from(orders)
          .where(eq(orders.resellerPartnerId, ctx.partnerId))
          .orderBy(desc(orders.createdAt));

        const validOrders = allOrders.filter(
          (o) =>
            o.orderStatus !== 'cancelled' &&
            (modeFilter === 'all' ? true : o.fulfillmentMode === modeFilter)
        );
        const orderIds = validOrders.map((o) => o.id);
        const itemRows =
          orderIds.length > 0
            ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds))
            : [];

        let ownStockRevenue = 0;
        let ownStockUnits = 0;
        let dropshipRevenue = 0;
        let dropshipUnits = 0;
        let grossProfitTotal = 0;

        for (const it of itemRows) {
          if (it.fulfillmentSourceType === 'reseller_own_stock') {
            ownStockRevenue += it.lineTotalAmount;
            ownStockUnits += it.quantity;
          } else {
            dropshipRevenue += it.lineTotalAmount;
            dropshipUnits += it.quantity;
          }
          grossProfitTotal += it.estimatedGrossProfit ?? 0;
        }

        return res.json({
          ok: true,
          summary: {
            ordersCount: validOrders.length,
            totalRevenue: validOrders.reduce((s, o) => s + o.totalAmount, 0),
            ownStockRevenue,
            ownStockUnits,
            dropshipRevenue,
            dropshipUnits,
            estimatedGrossProfit: grossProfitTotal,
          },
          orders: validOrders.slice(0, 50),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat laporan penjualan reseller.',
        });
      }
    }
  );

  // 2b. Reseller Profile & Permitted Bank Details
  app.patch(
    '/api/reseller/profile',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const user = req.authUser!;

      const bankName =
        req.body?.bankName !== undefined ? String(req.body.bankName ?? '').trim() || null : undefined;
      const bankAccountNumber =
        req.body?.bankAccountNumber !== undefined
          ? String(req.body.bankAccountNumber ?? '').trim() || null
          : undefined;
      const bankAccountHolder =
        req.body?.bankAccountHolder !== undefined
          ? String(req.body.bankAccountHolder ?? '').trim() || null
          : undefined;
      const publicAddress =
        req.body?.publicAddress !== undefined
          ? String(req.body.publicAddress ?? '').trim() || null
          : undefined;
      const operatingHours =
        req.body?.operatingHours !== undefined
          ? String(req.body.operatingHours ?? '').trim() || null
          : undefined;

      if (bankAccountNumber && !/^[0-9\-\s]{5,32}$/.test(bankAccountNumber)) {
        return res.status(400).json({
          ok: false,
          message: 'Nomor rekening harus terdiri dari 5–32 digit angka.',
        });
      }

      try {
        const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
        if (bankName !== undefined) updates.bankName = bankName;
        if (bankAccountNumber !== undefined) updates.bankAccountNumber = bankAccountNumber;
        if (bankAccountHolder !== undefined) updates.bankAccountHolder = bankAccountHolder;
        if (publicAddress !== undefined) updates.publicAddress = publicAddress;
        if (operatingHours !== undefined) updates.operatingHours = operatingHours;

        await db.update(partnerProfiles).set(updates).where(eq(partnerProfiles.id, ctx.partnerId));

        await writeAuditLog(db, user.id, 'reseller_profile_updated', 'partner_profiles', ctx.partnerId, {
          updatedBankInfo:
            bankName !== undefined || bankAccountNumber !== undefined || bankAccountHolder !== undefined,
        });

        const updatedUser = await loadAuthenticatedUserById(db, user.id);
        return res.json({
          ok: true,
          user: updatedUser,
          message: 'Profil kemitraan dan data rekening reseller berhasil diperbarui.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update reseller profile.',
        });
      }
    }
  );

  // 2c. Reseller Customers CRUD (Strictly Scoped to resellerPartnerId)
  app.get(
    '/api/reseller/customers',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      try {
        const items = await db
          .select()
          .from(resellerCustomers)
          .where(eq(resellerCustomers.resellerPartnerId, ctx.partnerId))
          .orderBy(desc(resellerCustomers.createdAt));
        return res.json({ items });
      } catch (err) {
        return res.status(500).json({
          items: [],
          message: err instanceof Error ? err.message : 'Unable to load reseller customers.',
        });
      }
    }
  );

  app.post(
    '/api/reseller/customers',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;

      const fullName = String(req.body?.fullName ?? '').trim();
      const phoneWhatsapp = String(req.body?.phoneWhatsapp ?? '').trim();
      const email = String(req.body?.email ?? '').trim().toLowerCase() || null;
      const streetLine = String(req.body?.streetLine ?? '').trim();
      const district = String(req.body?.district ?? '').trim() || null;
      const city = String(req.body?.city ?? '').trim();
      const province = String(req.body?.province ?? '').trim();
      const postalCode = String(req.body?.postalCode ?? '').trim() || null;
      const notes = String(req.body?.notes ?? '').trim() || null;

      if (fullName.length < 2 || phoneWhatsapp.length < 8 || streetLine.length < 5 || city.length < 2 || province.length < 2) {
        return res.status(400).json({
          ok: false,
          message:
            'Nama pelanggan, nomor WhatsApp/HP, alamat jalan, kota, dan provinsi wajib diisi lengkap.',
        });
      }

      try {
        const id = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        await db.insert(resellerCustomers).values({
          id,
          resellerPartnerId: ctx.partnerId,
          fullName,
          phoneWhatsapp,
          email,
          streetLine,
          district,
          city,
          province,
          postalCode,
          notes,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        const created = await db
          .select()
          .from(resellerCustomers)
          .where(eq(resellerCustomers.id, id))
          .limit(1);

        return res.status(201).json({
          ok: true,
          item: created[0],
          message: `Pelanggan "${fullName}" berhasil ditambahkan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to create reseller customer.',
        });
      }
    }
  );

  app.patch(
    '/api/reseller/customers/:id',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const id = String(req.params.id ?? '').trim();

      try {
        const rows = await db
          .select()
          .from(resellerCustomers)
          .where(eq(resellerCustomers.id, id))
          .limit(1);

        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Customer not found.' });
        }
        if (rows[0].resellerPartnerId !== ctx.partnerId) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak memiliki izin mengubah pelanggan milik reseller lain.',
          });
        }

        const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
        if (req.body?.fullName !== undefined) updates.fullName = String(req.body.fullName).trim();
        if (req.body?.phoneWhatsapp !== undefined)
          updates.phoneWhatsapp = String(req.body.phoneWhatsapp).trim();
        if (req.body?.email !== undefined)
          updates.email = String(req.body.email ?? '').trim().toLowerCase() || null;
        if (req.body?.streetLine !== undefined)
          updates.streetLine = String(req.body.streetLine).trim();
        if (req.body?.district !== undefined)
          updates.district = String(req.body.district ?? '').trim() || null;
        if (req.body?.city !== undefined) updates.city = String(req.body.city).trim();
        if (req.body?.province !== undefined) updates.province = String(req.body.province).trim();
        if (req.body?.postalCode !== undefined)
          updates.postalCode = String(req.body.postalCode ?? '').trim() || null;
        if (req.body?.notes !== undefined)
          updates.notes = String(req.body.notes ?? '').trim() || null;

        await db.update(resellerCustomers).set(updates).where(eq(resellerCustomers.id, id));
        const refreshed = await db
          .select()
          .from(resellerCustomers)
          .where(eq(resellerCustomers.id, id))
          .limit(1);

        return res.json({
          ok: true,
          item: refreshed[0],
          message: 'Data pelanggan berhasil diperbarui.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update reseller customer.',
        });
      }
    }
  );

  // 2d. Reseller Catalog with 3-Tier Pricing + Multi-Source Fulfillment Availability
  app.get(
    '/api/reseller/catalog',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;

      try {
        const [prodRows, varRows, ruleRows, allWarehouses, balanceRows, partnerRows, hubProfileRows] =
          await Promise.all([
            db
              .select({
                id: products.id,
                sku: products.sku,
                slug: products.slug,
                name: products.name,
                categoryName: productCategories.name,
                unitLabel: products.unitLabel,
                priceAmount: products.priceAmount,
                currency: products.currency,
                imageUrl: products.imageUrl,
                status: products.status,
              })
              .from(products)
              .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
              .where(eq(products.status, 'active'))
              .orderBy(asc(products.name)),
            db
              .select()
              .from(productVariants)
              .where(eq(productVariants.status, 'active'))
              .orderBy(asc(productVariants.sortOrder)),
            db.select().from(resellerPricingRules),
            db.select().from(warehouses).where(eq(warehouses.status, 'active')).orderBy(asc(warehouses.name)),
            db.select().from(inventoryBalances),
            db
              .select({
                id: partnerProfiles.id,
                userId: partnerProfiles.userId,
                partnerCode: partnerProfiles.partnerCode,
                partnerTier: partnerProfiles.partnerTier,
                verificationStatus: partnerProfiles.verificationStatus,
                businessName: partnerProfiles.businessName,
                cityProvince: partnerProfiles.cityProvince,
              })
              .from(partnerProfiles),
            db.select().from(hubProfiles),
          ]);

        const partnerMap = new Map(partnerRows.map((p) => [p.id, p]));
        const hubProfileByPartner = new Map(hubProfileRows.map((hp) => [hp.partnerProfileId, hp]));
        const ruleMap = new Map(
          ruleRows.map((r) => [`${r.productId}::${r.variantKey || '__BASE__'}`, r])
        );
        const variantsByProd = new Map<string, typeof varRows>();
        for (const v of varRows) {
          const list = variantsByProd.get(v.productId) ?? [];
          list.push(v);
          variantsByProd.set(v.productId, list);
        }

        // Map balances by (warehouseId, productId, variantKey)
        const availByKey = new Map<string, number>();
        for (const b of balanceRows) {
          availByKey.set(`${b.warehouseId}::${b.productId}::${b.variantKey}`, b.quantityAvailable);
        }

        const isActiveHubWarehouse = (
          w: (typeof allWarehouses)[number],
          flag: 'resellerStockSaleEnabled' | 'dropshipEnabled'
        ) => {
          if (w.warehouseType !== 'dgoinks_hub') return true;
          if (!w.partnerProfileId) return false;
          const pInfo = partnerMap.get(w.partnerProfileId);
          const hp = hubProfileByPartner.get(w.partnerProfileId);
          return Boolean(
            pInfo &&
              pInfo.verificationStatus === 'approved' &&
              hp &&
              hp.operationalStatus === 'ACTIVE' &&
              hp[flag]
          );
        };

        const procurementWarehouses = allWarehouses.filter(
          (w) =>
            ['main', 'dgoinks_hub'].includes(w.warehouseType) &&
            isActiveHubWarehouse(w, 'resellerStockSaleEnabled')
        );
        const dropshipWarehouses = allWarehouses.filter(
          (w) =>
            ['dgoinks_hub', 'main'].includes(w.warehouseType) &&
            isActiveHubWarehouse(w, 'dropshipEnabled')
        );

        const buildSkuEntry = (
          prod: (typeof prodRows)[number],
          variant: (typeof varRows)[number] | null
        ) => {
          const vKey = variant ? variant.id : '__BASE__';
          const rule = ruleMap.get(`${prod.id}::${vKey}`) ?? null;
          const ownStockAvail =
            availByKey.get(`${ctx.resellerWarehouseId}::${prod.id}::${vKey}`) ?? 0;

          const procurementSources = procurementWarehouses.map((w) => {
            const pInfo = w.partnerProfileId ? partnerMap.get(w.partnerProfileId) : null;
            return {
              warehouseId: w.id,
              warehouseName: w.name,
              warehouseType: w.warehouseType,
              cityProvince: w.cityProvince,
              partnerProfileId: w.partnerProfileId,
              partnerCode: pInfo?.partnerCode ?? null,
              availableQty: availByKey.get(`${w.id}::${prod.id}::${vKey}`) ?? 0,
            };
          });

          const dropshipSources = dropshipWarehouses.map((w) => {
            const sourceType: FulfillmentSourceType =
              w.warehouseType === 'dgoinks_hub' ? 'dropship_hub' : 'dropship_central';
            return {
              sourceType,
              warehouseId: w.id,
              warehouseName: w.name,
              warehouseType: w.warehouseType,
              cityProvince: w.cityProvince,
              partnerProfileId: w.partnerProfileId,
              availableQty: availByKey.get(`${w.id}::${prod.id}::${vKey}`) ?? 0,
              etaLabel: w.warehouseType === 'dgoinks_hub' ? '1–2 Hari Kerja (Hub)' : '2–4 Hari Kerja (Gudang Pusat)',
            };
          });

          return {
            productId: prod.id,
            variantId: variant?.id ?? null,
            variantKey: vKey,
            variantName: variant?.variantName ?? null,
            sku: variant?.sku ?? prod.sku,
            name: prod.name,
            categoryName: prod.categoryName,
            unitLabel: prod.unitLabel,
            imageUrl: prod.imageUrl,
            currency: prod.currency,
            pricingRule: rule
              ? {
                  id: rule.id,
                  companyBasePrice: rule.companyBasePrice,
                  resellerSpecialPrice: rule.resellerSpecialPrice,
                  recommendedRetailPrice: rule.recommendedRetailPrice,
                  minSellingPrice: rule.minSellingPrice,
                  maxSellingPrice: rule.maxSellingPrice,
                  isActive: Boolean(rule.isActive),
                }
              : null,
            ownStock: {
              warehouseId: ctx.resellerWarehouseId,
              warehouseName: ctx.resellerWarehouseName,
              availableQty: ownStockAvail,
            },
            procurementSources,
            dropshipSources,
          };
        };

        const items: Array<ReturnType<typeof buildSkuEntry>> = [];
        for (const p of prodRows) {
          const pVars = variantsByProd.get(p.id) ?? [];
          if (pVars.length === 0) {
            items.push(buildSkuEntry(p, null));
          } else {
            // Also include base if a base rule exists, plus variants
            for (const v of pVars) {
              items.push(buildSkuEntry(p, v));
            }
          }
        }

        return res.json({
          resellerWarehouse: {
            id: ctx.resellerWarehouseId,
            name: ctx.resellerWarehouseName,
          },
          items,
        });
      } catch (err) {
        return res.status(500).json({
          items: [],
          message: err instanceof Error ? err.message : 'Unable to load reseller catalog.',
        });
      }
    }
  );

  // ===========================================================================
  // 3. Own Stock Procurement (Beli Stok -> Verifikasi -> Kirim -> Konfirmasi Terima)
  // ===========================================================================
  app.get(
    '/api/reseller/stock-orders',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;

      try {
        const [poRows, whRows] = await Promise.all([
          db
            .select()
            .from(resellerStockOrders)
            .where(eq(resellerStockOrders.resellerPartnerId, ctx.partnerId))
            .orderBy(desc(resellerStockOrders.createdAt)),
          db.select().from(warehouses),
        ]);
        const whMap = new Map(whRows.map((w) => [w.id, w]));

        const poIds = poRows.map((p) => p.id);
        const itemRows =
          poIds.length > 0
            ? await db
                .select()
                .from(resellerStockOrderItems)
                .where(inArray(resellerStockOrderItems.stockOrderId, poIds))
            : [];
        const itemsByPo = new Map<string, typeof itemRows>();
        for (const it of itemRows) {
          const list = itemsByPo.get(it.stockOrderId) ?? [];
          list.push(it);
          itemsByPo.set(it.stockOrderId, list);
        }

        return res.json({
          items: poRows.map((po) => ({
            ...po,
            sourceWarehouseName: whMap.get(po.sourceWarehouseId)?.name ?? po.sourceWarehouseId,
            sourceWarehouseType: whMap.get(po.sourceWarehouseId)?.warehouseType ?? 'main',
            targetWarehouseName:
              whMap.get(po.targetResellerWarehouseId)?.name ?? ctx.resellerWarehouseName,
            items: itemsByPo.get(po.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          items: [],
          message: err instanceof Error ? err.message : 'Unable to load stock purchase orders.',
        });
      }
    }
  );

  app.post(
    '/api/reseller/stock-orders',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const user = req.authUser!;

      const sourceWarehouseId = String(req.body?.sourceWarehouseId ?? '').trim();
      const paymentMethod = String(req.body?.paymentMethod ?? 'bank_transfer').trim() || 'bank_transfer';
      const notes = String(req.body?.notes ?? '').trim() || null;
      const shippingCostAmount = Math.max(0, Math.round(Number(req.body?.shippingCostAmount ?? 0)));
      const rawLines = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!sourceWarehouseId) {
        return res.status(400).json({
          ok: false,
          message: 'Pilih sumber pembelian stok (Gudang Pusat / DGOINKS Hub).',
        });
      }
      if (rawLines.length === 0) {
        return res.status(400).json({
          ok: false,
          message: 'Tambahkan minimal satu produk ke pesanan pembelian stok.',
        });
      }

      try {
        const whRows = await db
          .select()
          .from(warehouses)
          .where(eq(warehouses.id, sourceWarehouseId))
          .limit(1);
        if (whRows.length === 0 || whRows[0].status !== 'active') {
          return res.status(404).json({ ok: false, message: 'Gudang sumber tidak ditemukan.' });
        }
        const sourceWh = whRows[0];
        if (!['main', 'dgoinks_hub'].includes(sourceWh.warehouseType)) {
          return res.status(400).json({
            ok: false,
            message: 'Pembelian stok hanya dapat berasal dari Gudang Pusat Perusahaan atau DGOINKS Hub.',
          });
        }
        let targetHubOwnerUserId: string | null = null;
        if (sourceWh.warehouseType === 'dgoinks_hub') {
          const [hubPartnerRows, hubProfileRows] = sourceWh.partnerProfileId
            ? await Promise.all([
                db
                  .select({
                    id: partnerProfiles.id,
                    userId: partnerProfiles.userId,
                    verificationStatus: partnerProfiles.verificationStatus,
                  })
                  .from(partnerProfiles)
                  .where(eq(partnerProfiles.id, sourceWh.partnerProfileId))
                  .limit(1),
                db
                  .select()
                  .from(hubProfiles)
                  .where(eq(hubProfiles.partnerProfileId, sourceWh.partnerProfileId))
                  .limit(1),
              ])
            : [[], []];
          const hp = hubProfileRows[0];
          const partnerRow = hubPartnerRows[0];
          if (
            !partnerRow ||
            partnerRow.verificationStatus !== 'approved' ||
            !hp ||
            hp.operationalStatus !== 'ACTIVE' ||
            !hp.resellerStockSaleEnabled
          ) {
            return res.status(403).json({
              ok: false,
              message: 'DGOINKS Hub sumber ini sedang tidak aktif atau tidak melayani pembelian stok reseller.',
            });
          }
          targetHubOwnerUserId = partnerRow.userId;
        }

        const sourceTier = sourceWh.warehouseType === 'dgoinks_hub' ? 'dgoinks_hub' : 'hq';

        const prodIds: string[] = Array.from(
          new Set<string>(rawLines.map((l: { productId?: unknown }) => String(l.productId ?? '')))
        );
        const [prodRows, varRows, ruleRows] = await Promise.all([
          db.select().from(products).where(inArray(products.id, prodIds)),
          db.select().from(productVariants).where(inArray(productVariants.productId, prodIds)),
          db.select().from(resellerPricingRules).where(inArray(resellerPricingRules.productId, prodIds)),
        ]);

        const prodMap = new Map(prodRows.map((p) => [p.id, p]));
        const varMap = new Map(varRows.map((v) => [v.id, v]));
        const ruleMap = new Map(
          ruleRows.map((r) => [`${r.productId}::${r.variantKey || '__BASE__'}`, r])
        );

        const preparedItems: Array<{
          productId: string;
          variantId: string | null;
          variantKey: string;
          productName: string;
          variantName: string | null;
          sku: string | null;
          companyBasePrice: number | null;
          resellerPrice: number;
          quantity: number;
          lineTotal: number;
        }> = [];

        for (const raw of rawLines) {
          const productId = String(raw.productId ?? '').trim();
          const variantId = raw.variantId ? String(raw.variantId).trim() : null;
          const variantKey = variantId || '__BASE__';
          const quantity = Math.floor(Number(raw.quantity ?? 0));

          const prod = prodMap.get(productId);
          if (!prod || prod.status !== 'active') {
            return res.status(400).json({ ok: false, message: 'Produk tidak aktif atau tidak ditemukan.' });
          }
          if (!Number.isInteger(quantity) || quantity <= 0) {
            return res.status(400).json({
              ok: false,
              message: `Kuantitas pembelian "${prod.name}" harus bilangan bulat positif.`,
            });
          }

          const variant = variantId ? varMap.get(variantId) ?? null : null;
          const rule = ruleMap.get(`${productId}::${variantKey}`) ?? null;
          if (!rule || !rule.isActive || rule.resellerSpecialPrice == null || rule.resellerSpecialPrice <= 0) {
            return res.status(400).json({
              ok: false,
              message: `Harga khusus reseller untuk "${prod.name}" belum dikonfigurasi oleh administrator.`,
            });
          }

          preparedItems.push({
            productId,
            variantId,
            variantKey,
            productName: prod.name,
            variantName: variant?.variantName ?? null,
            sku: variant?.sku ?? prod.sku,
            companyBasePrice: rule.companyBasePrice ?? null,
            resellerPrice: rule.resellerSpecialPrice,
            quantity,
            lineTotal: rule.resellerSpecialPrice * quantity,
          });
        }

        const subtotalAmount = preparedItems.reduce((sum, it) => sum + it.lineTotal, 0);
        const totalAmount = subtotalAmount + shippingCostAmount;
        const poId = crypto.randomUUID();
        const poNumber = generateOperationalCode('RPO', crypto.randomBytes(3).toString('hex'));
        const nowIso = new Date().toISOString();
        const srcOwner = resolveStockOwnerFromWarehouse(sourceWh);

        await db.transaction(async (tx) => {
          await tx.insert(resellerStockOrders).values({
            id: poId,
            poNumber,
            resellerPartnerId: ctx.partnerId,
            resellerUserId: user.id,
            sourceWarehouseId,
            sourcePartnerId: sourceWh.partnerProfileId,
            sourceTier,
            targetResellerWarehouseId: ctx.resellerWarehouseId,
            status: 'pending_payment',
            paymentMethod,
            paymentStatus: 'unpaid',
            subtotalAmount,
            shippingCostAmount,
            totalAmount,
            currency: 'IDR',
            notes,
            createdAt: nowIso,
            updatedAt: nowIso,
          });

          for (const item of preparedItems) {
            await tx.insert(resellerStockOrderItems).values({
              id: crypto.randomUUID(),
              stockOrderId: poId,
              productId: item.productId,
              variantId: item.variantId,
              variantKey: item.variantKey,
              productNameSnapshot: item.productName,
              variantNameSnapshot: item.variantName,
              skuSnapshot: item.sku,
              companyBasePriceSnapshot: item.companyBasePrice,
              resellerPriceSnapshot: item.resellerPrice,
              quantityOrdered: item.quantity,
              quantityReceived: 0,
              lineTotalAmount: item.lineTotal,
            });

            // Reserve from source warehouse and mark incoming at reseller warehouse.
            // Reseller available own stock is NOT credited until receipt is confirmed!
            const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: sourceWarehouseId,
              availableDelta: -item.quantity,
              reservedDelta: item.quantity,
              outgoingDelta: item.quantity,
            });

            await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: ctx.resellerWarehouseId,
              incomingDelta: item.quantity,
            });

            await tx.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: sourceWarehouseId,
              movementType: 'sales_deduction',
              quantityDelta: -item.quantity,
              quantityBefore: beforeAvailable,
              quantityAfter: afterAvailable,
              referenceType: 'reseller_stock_po',
              referenceId: poId,
              stockOwnerType: srcOwner.stockOwnerType,
              stockOwnerPartnerId: srcOwner.stockOwnerPartnerId,
              reason: `Reservasi pengadaan Own Stock Reseller ${poNumber} (${ctx.businessName})`,
              actorUserId: user.id,
            });
          }
        });

        await writeAuditLog(db, user.id, 'reseller_stock_po_created', 'reseller_stock_orders', poId, {
          poNumber,
          sourceWarehouseId,
          totalAmount,
        });

        await emitAdminNotification(db, {
          category: 'order',
          title: `PO Stok Reseller Baru (${poNumber})`,
          message: `${ctx.businessName} membuat pesanan pembelian stok ${poNumber} dari ${sourceWh.name}.`,
          severity: 'info',
          targetEntity: 'reseller_stock_orders',
          targetId: poId,
          createdByUserId: user.id,
        });

        if (targetHubOwnerUserId && targetHubOwnerUserId !== user.id) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: targetHubOwnerUserId,
            category: 'partner',
            messageGroup: 'operational',
            notificationType: 'reseller_stock_po_at_hub',
            title: `PO Stok Reseller Masuk (${poNumber})`,
            message: `${ctx.businessName} memesan pengadaan Own Stock ${poNumber} dari DGOINKS Hub Anda.`,
            relatedEntityType: 'reseller_stock_orders',
            relatedRecordId: poId,
            priority: 'high',
            idempotencyKey: `hub_rpo:${poId}:${targetHubOwnerUserId}`,
          });
        }

        return res.status(201).json({
          ok: true,
          id: poId,
          poNumber,
          message: `PO Stok ${poNumber} dibuat. Stok akan masuk ke inventaris Anda setelah pembayaran diverifikasi, barang dikirim, dan Anda mengonfirmasi penerimaan.`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to create stock purchase order.';
        return res.status(/Insufficient available stock|Negative stock/i.test(msg) ? 409 : 500).json({
          ok: false,
          message: msg,
        });
      }
    }
  );

  app.patch(
    '/api/reseller/stock-orders/:id/payment-reference',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const user = req.authUser!;
      const poId = String(req.params.id ?? '').trim();
      const paymentReference = String(req.body?.paymentReference ?? '').trim();

      if (paymentReference.length < 3) {
        return res.status(400).json({
          ok: false,
          message: 'Masukkan nomor referensi pembayaran yang valid (minimal 3 karakter).',
        });
      }

      try {
        const rows = await db
          .select()
          .from(resellerStockOrders)
          .where(eq(resellerStockOrders.id, poId))
          .limit(1);
        if (rows.length === 0) return res.status(404).json({ ok: false, message: 'PO not found.' });
        const po = rows[0];
        if (po.resellerPartnerId !== ctx.partnerId) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }
        if (po.status !== 'pending_payment' && po.status !== 'payment_pending_verification') {
          return res.status(400).json({
            ok: false,
            message: 'Referensi pembayaran hanya dapat dikirim saat menunggu pembayaran.',
          });
        }

        await db
          .update(resellerStockOrders)
          .set({
            paymentReference,
            paymentStatus: 'pending_verification',
            status: 'payment_pending_verification',
            updatedAt: new Date().toISOString(),
          })
          .where(eq(resellerStockOrders.id, poId));

        await writeAuditLog(db, user.id, 'reseller_stock_po_payment_submitted', 'reseller_stock_orders', poId, {
          poNumber: po.poNumber,
          paymentReference,
        });

        return res.json({
          ok: true,
          message: `Referensi pembayaran untuk ${po.poNumber} berhasil dikirim untuk diverifikasi.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to submit payment reference.',
        });
      }
    }
  );

  // Reseller Confirms Receipt -> ONLY HERE does stock enter Reseller Own Stock!
  app.post(
    '/api/reseller/stock-orders/:id/confirm-receipt',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const user = req.authUser!;
      const poId = String(req.params.id ?? '').trim();

      try {
        const rows = await db
          .select()
          .from(resellerStockOrders)
          .where(eq(resellerStockOrders.id, poId))
          .limit(1);
        if (rows.length === 0) return res.status(404).json({ ok: false, message: 'PO not found.' });
        const po = rows[0];

        if (po.resellerPartnerId !== ctx.partnerId) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak berwenang mengonfirmasi PO stok milik reseller lain.',
          });
        }
        if (po.status === 'received') {
          return res.json({
            ok: true,
            idempotentReplay: true,
            message: `Penerimaan PO ${po.poNumber} sudah dikonfirmasi sebelumnya.`,
          });
        }
        if (po.status !== 'dispatched' && po.status !== 'paid_verified') {
          return res.status(400).json({
            ok: false,
            message:
              'Konfirmasi penerimaan barang hanya dapat dilakukan setelah pembayaran terverifikasi dan barang dikirim / siap diambil.',
          });
        }

        const poItems = await db
          .select()
          .from(resellerStockOrderItems)
          .where(eq(resellerStockOrderItems.stockOrderId, poId));

        const nowIso = new Date().toISOString();
        const srcOwner = await getWarehouseOwnerMeta(db, po.sourceWarehouseId);

        await db.transaction(async (tx) => {
          for (const item of poItems) {
            const qty = item.quantityOrdered;

            // Finalize outgoing reservation at source warehouse
            const srcSnap = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: po.sourceWarehouseId,
              reservedDelta: -qty,
              outgoingDelta: -qty,
            });

            await tx.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: po.sourceWarehouseId,
              movementType: 'transfer_out',
              quantityDelta: 0,
              quantityBefore: srcSnap.beforeAvailable,
              quantityAfter: srcSnap.afterAvailable,
              referenceType: 'reseller_stock_po',
              referenceId: poId,
              stockOwnerType: srcOwner.stockOwnerType,
              stockOwnerPartnerId: srcOwner.stockOwnerPartnerId,
              reason: `Serah terima stok PO ${po.poNumber} dikonfirmasi reseller ${ctx.businessName}`,
              actorUserId: user.id,
            });

            // Credit Reseller Own Stock ONLY AFTER receipt confirmation
            const rslSnap = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: po.targetResellerWarehouseId,
              availableDelta: qty,
              incomingDelta: -qty,
            });

            await tx.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: po.targetResellerWarehouseId,
              movementType: 'purchase_receipt',
              quantityDelta: qty,
              quantityBefore: rslSnap.beforeAvailable,
              quantityAfter: rslSnap.afterAvailable,
              referenceType: 'reseller_stock_po',
              referenceId: poId,
              stockOwnerType: 'reseller',
              stockOwnerPartnerId: ctx.partnerId,
              reason: `Penerimaan Own Stock Reseller ${po.poNumber} dikonfirmasi (${qty} unit)`,
              actorUserId: user.id,
            });

            await tx
              .update(resellerStockOrderItems)
              .set({ quantityReceived: qty })
              .where(eq(resellerStockOrderItems.id, item.id));
          }

          await tx
            .update(resellerStockOrders)
            .set({
              status: 'received',
              receivedAt: nowIso,
              confirmedByUserId: user.id,
              updatedAt: nowIso,
            })
            .where(eq(resellerStockOrders.id, poId));
        });

        await writeAuditLog(db, user.id, 'reseller_stock_po_receipt_confirmed', 'reseller_stock_orders', poId, {
          poNumber: po.poNumber,
          targetResellerWarehouseId: po.targetResellerWarehouseId,
        });

        return res.json({
          ok: true,
          message: `Penerimaan barang PO ${po.poNumber} dikonfirmasi. Stok resmi masuk ke inventaris Own Stock Anda.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to confirm receipt.',
        });
      }
    }
  );

  // Staff / Hub / Distributor Queue for Reseller Stock POs
  app.get(
    '/api/operations/reseller-stock-orders',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const isAdminOrOps =
        isAdminRole(user.roleCode) ||
        hasOperationalCapability(user.roleCode, user.secondaryRoles, 'orders.manage') ||
        hasOperationalCapability(user.roleCode, user.secondaryRoles, 'payments.verify');
      const partner = user.partnerProfile;
      const isApprovedSourcePartner =
        partner &&
        partner.verificationStatus === 'approved' &&
        partner.partnerTier === 'dgoinks_hub';

      if (!isAdminOrOps && !isApprovedSourcePartner) {
        return res.status(403).json({
          items: [],
          message: 'Akses hanya untuk Admin atau DGOINKS Hub pengirim stok.',
        });
      }

      try {
        const [poRows, whRows, partnerRows, itemRows] = await Promise.all([
          isAdminOrOps
            ? db.select().from(resellerStockOrders).orderBy(desc(resellerStockOrders.createdAt))
            : db
                .select()
                .from(resellerStockOrders)
                .where(eq(resellerStockOrders.sourcePartnerId, partner!.id))
                .orderBy(desc(resellerStockOrders.createdAt)),
          db.select().from(warehouses),
          db
            .select({
              id: partnerProfiles.id,
              businessName: partnerProfiles.businessName,
              partnerCode: partnerProfiles.partnerCode,
            })
            .from(partnerProfiles),
          db.select().from(resellerStockOrderItems),
        ]);

        const whMap = new Map(whRows.map((w) => [w.id, w]));
        const partnerMap = new Map(partnerRows.map((p) => [p.id, p]));
        const itemsByPo = new Map<string, typeof itemRows>();
        for (const it of itemRows) {
          const list = itemsByPo.get(it.stockOrderId) ?? [];
          list.push(it);
          itemsByPo.set(it.stockOrderId, list);
        }

        return res.json({
          items: poRows.map((po) => ({
            ...po,
            resellerBusinessName:
              partnerMap.get(po.resellerPartnerId)?.businessName ?? po.resellerPartnerId,
            resellerPartnerCode:
              partnerMap.get(po.resellerPartnerId)?.partnerCode ?? '',
            sourceWarehouseName: whMap.get(po.sourceWarehouseId)?.name ?? po.sourceWarehouseId,
            items: itemsByPo.get(po.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          items: [],
          message: err instanceof Error ? err.message : 'Unable to load reseller stock POs.',
        });
      }
    }
  );

  app.patch(
    '/api/operations/reseller-stock-orders/:id',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const poId = String(req.params.id ?? '').trim();
      const nextStatus = String(req.body?.status ?? '').trim();
      const courierName = req.body?.courierName ? String(req.body.courierName).trim() : null;
      const trackingNumber = req.body?.trackingNumber
        ? String(req.body.trackingNumber).trim()
        : null;

      if (!['paid_verified', 'dispatched', 'cancelled'].includes(nextStatus)) {
        return res.status(400).json({ ok: false, message: 'Status PO reseller tidak valid.' });
      }

      const isAdminOrOps =
        isAdminRole(actor.roleCode) ||
        hasOperationalCapability(actor.roleCode, actor.secondaryRoles, 'orders.manage') ||
        hasOperationalCapability(actor.roleCode, actor.secondaryRoles, 'payments.verify');
      const partner = actor.partnerProfile;
      const isApprovedSourcePartner =
        partner &&
        partner.verificationStatus === 'approved' &&
        partner.partnerTier === 'dgoinks_hub';

      try {
        const rows = await db
          .select()
          .from(resellerStockOrders)
          .where(eq(resellerStockOrders.id, poId))
          .limit(1);
        if (rows.length === 0) return res.status(404).json({ ok: false, message: 'PO not found.' });
        const po = rows[0];

        if (!isAdminOrOps && (!isApprovedSourcePartner || po.sourcePartnerId !== partner!.id)) {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang memproses PO ini.' });
        }

        if (po.status === 'received' || po.status === 'cancelled') {
          return res.status(400).json({
            ok: false,
            message: `PO dalam status "${po.status}" tidak dapat diubah lagi.`,
          });
        }

        const nowIso = new Date().toISOString();
        const poItems = await db
          .select()
          .from(resellerStockOrderItems)
          .where(eq(resellerStockOrderItems.stockOrderId, poId));
        const srcOwner = await getWarehouseOwnerMeta(db, po.sourceWarehouseId);

        await db.transaction(async (tx) => {
          if (nextStatus === 'paid_verified') {
            await tx
              .update(resellerStockOrders)
              .set({
                status: 'paid_verified',
                paymentStatus: 'paid',
                paidAt: nowIso,
                updatedAt: nowIso,
              })
              .where(eq(resellerStockOrders.id, poId));
          } else if (nextStatus === 'dispatched') {
            if (po.paymentStatus !== 'paid') {
              throw new Error('Pembayaran PO harus diverifikasi terlebih dahulu sebelum dikirim.');
            }
            await tx
              .update(resellerStockOrders)
              .set({
                status: 'dispatched',
                courierName: courierName ?? po.courierName,
                trackingNumber: trackingNumber ?? po.trackingNumber,
                dispatchedAt: nowIso,
                updatedAt: nowIso,
              })
              .where(eq(resellerStockOrders.id, poId));
          } else if (nextStatus === 'cancelled') {
            for (const item of poItems) {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: po.sourceWarehouseId,
                availableDelta: item.quantityOrdered,
                reservedDelta: -item.quantityOrdered,
                outgoingDelta: -item.quantityOrdered,
              });
              await upsertBalanceAndSyncLegacyStock(tx, {
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: po.targetResellerWarehouseId,
                incomingDelta: -item.quantityOrdered,
              });
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: po.sourceWarehouseId,
                movementType: 'adjustment_increase',
                quantityDelta: item.quantityOrdered,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'reseller_stock_po',
                referenceId: poId,
                stockOwnerType: srcOwner.stockOwnerType,
                stockOwnerPartnerId: srcOwner.stockOwnerPartnerId,
                reason: `Pelepasan reservasi PO stok reseller ${po.poNumber} dibatalkan`,
                actorUserId: actor.id,
              });
            }
            await tx
              .update(resellerStockOrders)
              .set({ status: 'cancelled', updatedAt: nowIso })
              .where(eq(resellerStockOrders.id, poId));
          }
        });

        await writeAuditLog(db, actor.id, `reseller_stock_po_${nextStatus}`, 'reseller_stock_orders', poId, {
          poNumber: po.poNumber,
          courierName,
          trackingNumber,
        });

        await createAndQueueBusinessNotification(db, {
          recipientUserId: po.resellerUserId,
          category: 'order',
          messageGroup: 'operational',
          notificationType: `reseller_po_${nextStatus}`,
          title: `Status PO Stok ${po.poNumber}: ${nextStatus.toUpperCase()}`,
          message:
            nextStatus === 'dispatched'
              ? `Barang PO ${po.poNumber} telah dikirim (${courierName || 'Kurir'} ${trackingNumber || ''}). Silakan konfirmasi penerimaan setelah barang tiba.`
              : `PO Stok ${po.poNumber} diperbarui ke status ${nextStatus}.`,
          relatedEntityType: 'reseller_stock_orders',
          relatedRecordId: poId,
        });

        return res.json({
          ok: true,
          message: `PO Stok ${po.poNumber} diperbarui ke status "${nextStatus}".`,
        });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update stock PO.',
        });
      }
    }
  );

  // 2e. Reseller Own-Stock Inventory & Movement Ledger
  app.get(
    '/api/reseller/inventory',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;

      try {
        const rows = await db
          .select({
            id: inventoryBalances.id,
            productId: inventoryBalances.productId,
            productName: products.name,
            productSku: products.sku,
            variantId: inventoryBalances.variantId,
            variantKey: inventoryBalances.variantKey,
            variantName: productVariants.variantName,
            variantSku: productVariants.sku,
            warehouseId: inventoryBalances.warehouseId,
            quantityAvailable: inventoryBalances.quantityAvailable,
            quantityReserved: inventoryBalances.quantityReserved,
            quantityIncoming: inventoryBalances.quantityIncoming,
            quantityOutgoing: inventoryBalances.quantityOutgoing,
            reorderThreshold: inventoryBalances.reorderThreshold,
            updatedAt: inventoryBalances.updatedAt,
          })
          .from(inventoryBalances)
          .innerJoin(products, eq(inventoryBalances.productId, products.id))
          .leftJoin(productVariants, eq(inventoryBalances.variantId, productVariants.id))
          .where(eq(inventoryBalances.warehouseId, ctx.resellerWarehouseId))
          .orderBy(asc(products.name));

        return res.json({
          warehouse: {
            id: ctx.resellerWarehouseId,
            name: ctx.resellerWarehouseName,
            stockOwnerType: 'reseller',
            stockOwnerPartnerId: ctx.partnerId,
          },
          items: rows,
        });
      } catch (err) {
        return res.status(500).json({
          items: [],
          message: err instanceof Error ? err.message : 'Unable to load reseller inventory.',
        });
      }
    }
  );

  app.get(
    '/api/reseller/inventory/movements',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;

      try {
        const rows = await db
          .select({
            id: inventoryMovements.id,
            productId: inventoryMovements.productId,
            productName: products.name,
            variantName: productVariants.variantName,
            warehouseId: inventoryMovements.warehouseId,
            warehouseName: warehouses.name,
            movementType: inventoryMovements.movementType,
            quantityDelta: inventoryMovements.quantityDelta,
            quantityBefore: inventoryMovements.quantityBefore,
            quantityAfter: inventoryMovements.quantityAfter,
            referenceType: inventoryMovements.referenceType,
            referenceId: inventoryMovements.referenceId,
            stockOwnerType: inventoryMovements.stockOwnerType,
            stockOwnerPartnerId: inventoryMovements.stockOwnerPartnerId,
            reason: inventoryMovements.reason,
            actorName: users.fullName,
            createdAt: inventoryMovements.createdAt,
          })
          .from(inventoryMovements)
          .innerJoin(products, eq(inventoryMovements.productId, products.id))
          .innerJoin(warehouses, eq(inventoryMovements.warehouseId, warehouses.id))
          .leftJoin(productVariants, eq(inventoryMovements.variantId, productVariants.id))
          .leftJoin(users, eq(inventoryMovements.actorUserId, users.id))
          .where(eq(inventoryMovements.warehouseId, ctx.resellerWarehouseId))
          .orderBy(desc(inventoryMovements.createdAt))
          .limit(200);

        return res.json({ items: rows });
      } catch (err) {
        return res.status(500).json({
          items: [],
          message: err instanceof Error ? err.message : 'Unable to load inventory movements.',
        });
      }
    }
  );

  // ===========================================================================
  // 4. Hybrid / Own-Stock / Dropship Sales & POS Orders (/api/reseller/orders*)
  // ===========================================================================
  async function evaluateAndPrepareResellerOrder(params: {
    db: NonNullable<ReturnType<typeof getDb>>;
    ctx: ResellerContext;
    body: any;
  }) {
    const { db, ctx, body } = params;
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const confirmSourceChanges = Boolean(body?.confirmSourceChanges);

    if (rawItems.length === 0) {
      return {
        ok: false as const,
        status: 400,
        message: 'Tambahkan minimal satu item ke pesanan penjualan.',
      };
    }

    const prodIds: string[] = Array.from(
      new Set<string>(rawItems.map((i: { productId?: unknown }) => String(i.productId ?? '')))
    );
    const requestedWhIds: string[] = Array.from(
      new Set<string>(
        rawItems
          .map((i: { warehouseId?: unknown }) => String(i.warehouseId ?? ctx.resellerWarehouseId).trim())
          .filter(Boolean)
      )
    );

    const [prodRows, varRows, ruleRows, whRows, balRows] = await Promise.all([
      db.select().from(products).where(inArray(products.id, prodIds)),
      db.select().from(productVariants).where(inArray(productVariants.productId, prodIds)),
      db.select().from(resellerPricingRules).where(inArray(resellerPricingRules.productId, prodIds)),
      db.select().from(warehouses).where(inArray(warehouses.id, requestedWhIds)),
      db.select().from(inventoryBalances).where(inArray(inventoryBalances.warehouseId, requestedWhIds)),
    ]);

    const prodMap = new Map(prodRows.map((p) => [p.id, p]));
    const varMap = new Map(varRows.map((v) => [v.id, v]));
    const ruleMap = new Map(
      ruleRows.map((r) => [`${r.productId}::${r.variantKey || '__BASE__'}`, r])
    );
    const whMap = new Map(whRows.map((w) => [w.id, w]));
    const availByKey = new Map<string, number>();
    for (const b of balRows) {
      availByKey.set(`${b.warehouseId}::${b.productId}::${b.variantKey}`, b.quantityAvailable);
    }

    const hybridEvalItems: HybridSourceSelectionItem[] = [];
    const resolvedLines: Array<{
      productId: string;
      variantId: string | null;
      variantKey: string;
      productName: string;
      variantName: string | null;
      sku: string | null;
      quantity: number;
      fulfillmentSourceType: FulfillmentSourceType;
      warehouseId: string;
      warehouseName: string;
      warehousePartnerId: string | null;
      companyBasePrice: number | null;
      resellerSpecialPrice: number;
      actualSellingPrice: number;
      lineTotalAmount: number;
      estimatedGrossProfit: number;
      shippingCostShare: number;
    }> = [];

    for (let idx = 0; idx < rawItems.length; idx++) {
      const raw = rawItems[idx];
      const productId = String(raw.productId ?? '').trim();
      const variantId = raw.variantId ? String(raw.variantId).trim() : null;
      const variantKey = variantId || '__BASE__';
      const quantity = Math.floor(Number(raw.quantity ?? 0));
      const fulfillmentSourceType = String(
        raw.fulfillmentSourceType ?? 'reseller_own_stock'
      ).trim() as FulfillmentSourceType;
      const warehouseId =
        fulfillmentSourceType === 'reseller_own_stock'
          ? ctx.resellerWarehouseId
          : String(raw.warehouseId ?? '').trim();

      const prod = prodMap.get(productId);
      if (!prod || prod.status !== 'active') {
        return {
          ok: false as const,
          status: 400,
          message: `Produk pada baris #${idx + 1} tidak ditemukan atau tidak aktif.`,
        };
      }

      const wh = whMap.get(warehouseId);
      if (!wh || wh.status !== 'active') {
        return {
          ok: false as const,
          status: 400,
          message: `Gudang sumber pemenuhan untuk "${prod.name}" tidak valid atau nonaktif.`,
        };
      }

      // Enforce strict consistency between sourceType and warehouseType
      if (fulfillmentSourceType === 'reseller_own_stock' && wh.id !== ctx.resellerWarehouseId) {
        return {
          ok: false as const,
          status: 403,
          message: `Own Stock hanya boleh mengambil stok dari gudang milik Anda (${ctx.resellerWarehouseName}).`,
        };
      }
      if (fulfillmentSourceType === 'dropship_hub' && wh.warehouseType !== 'dgoinks_hub') {
        return {
          ok: false as const,
          status: 400,
          message: `Sumber Dropship Hub untuk "${prod.name}" harus memilih gudang DGOINKS Hub.`,
        };
      }
      if (fulfillmentSourceType === 'dropship_hub') {
        const [hpRows, ppRows] = wh.partnerProfileId
          ? await Promise.all([
              db
                .select()
                .from(hubProfiles)
                .where(eq(hubProfiles.partnerProfileId, wh.partnerProfileId))
                .limit(1),
              db
                .select({ verificationStatus: partnerProfiles.verificationStatus })
                .from(partnerProfiles)
                .where(eq(partnerProfiles.id, wh.partnerProfileId))
                .limit(1),
            ])
          : [[], []];
        const hp = hpRows[0];
        const pp = ppRows[0];
        if (!pp || pp.verificationStatus !== 'approved' || !hp || hp.operationalStatus !== 'ACTIVE' || !hp.dropshipEnabled) {
          return {
            ok: false as const,
            status: 403,
            message: `DGOINKS Hub "${wh.name}" belum aktif atau layanan Dropship dinonaktifkan oleh Admin.`,
          };
        }
      }
      if (fulfillmentSourceType === 'dropship_central' && wh.warehouseType !== 'main') {
        return {
          ok: false as const,
          status: 400,
          message: `Sumber Dropship Gudang Pusat untuk "${prod.name}" harus memilih gudang pusat perusahaan.`,
        };
      }

      const rule = ruleMap.get(`${productId}::${variantKey}`) ?? null;
      const requestedSellingPrice =
        raw.actualSellingPrice !== undefined && raw.actualSellingPrice !== null
          ? Number(raw.actualSellingPrice)
          : null;

      const priceCheck = validateResellerSellingPrice({
        rule: rule
          ? {
              companyBasePrice: rule.companyBasePrice,
              resellerSpecialPrice: rule.resellerSpecialPrice,
              recommendedRetailPrice: rule.recommendedRetailPrice,
              minSellingPrice: rule.minSellingPrice,
              maxSellingPrice: rule.maxSellingPrice,
              isActive: Boolean(rule.isActive),
            }
          : null,
        actualSellingPrice: requestedSellingPrice,
        productName: prod.name,
      });

      if (!priceCheck.valid) {
        return {
          ok: false as const,
          status: 400,
          message: priceCheck.reason || `Harga jual "${prod.name}" melanggar kebijakan harga perusahaan.`,
        };
      }

      const variant = variantId ? varMap.get(variantId) ?? null : null;
      const shippingFeeForSource = Math.max(0, Math.round(Number(raw.shippingFeeForSource ?? 0)));
      const etaLabel =
        String(raw.etaLabel ?? '').trim() ||
        (fulfillmentSourceType === 'reseller_own_stock'
          ? 'Langsung / Pengiriman Reseller'
          : fulfillmentSourceType === 'dropship_hub'
            ? '1–2 Hari Kerja (Hub)'
            : '2–4 Hari Kerja (Gudang Pusat)');

      hybridEvalItems.push({
        lineKey: `${idx}:${productId}:${variantKey}`,
        productId,
        variantId,
        productName: prod.name,
        quantity,
        fulfillmentSourceType,
        warehouseId: wh.id,
        warehouseLabel: wh.name,
        unitSellingPrice: priceCheck.normalizedPrice,
        resellerSpecialPrice: priceCheck.resellerSpecialPrice,
        shippingFeeForSource,
        etaLabel,
        previousSourceType: raw.previousSourceType ?? null,
        previousWarehouseId: raw.previousWarehouseId ?? null,
        previousUnitSellingPrice:
          raw.previousUnitSellingPrice != null ? Number(raw.previousUnitSellingPrice) : null,
        previousShippingFee:
          raw.previousShippingFee != null ? Number(raw.previousShippingFee) : null,
        previousEtaLabel: raw.previousEtaLabel ?? null,
      });

      const lineTotalAmount = priceCheck.normalizedPrice * quantity;
      const estimatedGrossProfit = computeItemGrossProfit({
        actualSellingPrice: priceCheck.normalizedPrice,
        resellerSpecialPrice: priceCheck.resellerSpecialPrice,
        quantity,
      });

      resolvedLines.push({
        productId,
        variantId,
        variantKey,
        productName: prod.name,
        variantName: variant?.variantName ?? null,
        sku: variant?.sku ?? prod.sku,
        quantity,
        fulfillmentSourceType,
        warehouseId: wh.id,
        warehouseName: wh.name,
        warehousePartnerId: wh.partnerProfileId ?? null,
        companyBasePrice: priceCheck.companyBasePrice,
        resellerSpecialPrice: priceCheck.resellerSpecialPrice,
        actualSellingPrice: priceCheck.normalizedPrice,
        lineTotalAmount,
        estimatedGrossProfit,
        shippingCostShare: shippingFeeForSource,
      });
    }

    const evaluation = evaluateHybridCartSources({
      items: hybridEvalItems,
      warehouseAvailableStockByKey: availByKey,
      confirmSourceChanges,
    });

    if (!evaluation.valid) {
      return {
        ok: false as const,
        status: evaluation.requiresSourceChangeConfirmation ? 409 : 400,
        message: evaluation.errors[0] || 'Validasi keranjang hybrid gagal.',
        evaluation,
      };
    }

    return {
      ok: true as const,
      evaluation,
      resolvedLines,
    };
  }

  app.post(
    '/api/reseller/orders/quote',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      try {
        const result = await evaluateAndPrepareResellerOrder({ db, ctx, body: req.body });
        if (!result.ok) {
          return res.status(result.status).json({
            ok: false,
            message: result.message,
            evaluation: result.evaluation ?? null,
          });
        }
        return res.json({
          ok: true,
          evaluation: result.evaluation,
          lines: result.resolvedLines,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to quote hybrid order.',
        });
      }
    }
  );

  app.post(
    '/api/reseller/orders',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const user = req.authUser!;

      const paymentMethod = String(req.body?.paymentMethod ?? 'bank_transfer').trim() || 'bank_transfer';
      const notes = String(req.body?.notes ?? '').trim() || null;
      const resellerCustomerIdInput = req.body?.resellerCustomerId
        ? String(req.body.resellerCustomerId).trim()
        : null;
      const deliveryMode = String(req.body?.deliveryMode ?? 'delivery') === 'pickup' ? 'pickup' : 'delivery';

      try {
        // Resolve customer snapshot from saved resellerCustomers or inline shipping fields
        let customerId: string | null = resellerCustomerIdInput;
        let shippingSnapshot: {
          deliveryMode: 'delivery' | 'pickup';
          recipientName: string;
          phoneWhatsapp: string;
          streetLine: string;
          district: string | null;
          city: string;
          province: string;
          postalCode: string | null;
        };

        if (customerId) {
          const custRows = await db
            .select()
            .from(resellerCustomers)
            .where(eq(resellerCustomers.id, customerId))
            .limit(1);
          if (custRows.length === 0) {
            return res.status(404).json({ ok: false, message: 'Pelanggan reseller tidak ditemukan.' });
          }
          if (custRows[0].resellerPartnerId !== ctx.partnerId) {
            return res.status(403).json({
              ok: false,
              message: 'Anda tidak memiliki akses ke pelanggan milik reseller lain.',
            });
          }
          const c = custRows[0];
          shippingSnapshot = {
            deliveryMode,
            recipientName: c.fullName,
            phoneWhatsapp: c.phoneWhatsapp,
            streetLine: c.streetLine,
            district: c.district ?? null,
            city: c.city,
            province: c.province,
            postalCode: c.postalCode ?? null,
          };
        } else {
          const recipientName = String(req.body?.recipientName ?? '').trim();
          const phoneWhatsapp = String(req.body?.phoneWhatsapp ?? '').trim();
          const streetLine = String(req.body?.streetLine ?? '').trim();
          const district = String(req.body?.district ?? '').trim() || null;
          const city = String(req.body?.city ?? '').trim();
          const province = String(req.body?.province ?? '').trim();
          const postalCode = String(req.body?.postalCode ?? '').trim() || null;

          if (recipientName.length < 2 || phoneWhatsapp.length < 8 || streetLine.length < 4 || city.length < 2 || province.length < 2) {
            return res.status(400).json({
              ok: false,
              message: 'Lengkapi data penerima dan alamat pengiriman pelanggan.',
            });
          }

          shippingSnapshot = {
            deliveryMode,
            recipientName,
            phoneWhatsapp,
            streetLine,
            district,
            city,
            province,
            postalCode,
          };
        }

        const prep = await evaluateAndPrepareResellerOrder({ db, ctx, body: req.body });
        if (!prep.ok) {
          return res.status(prep.status).json({
            ok: false,
            message: prep.message,
            evaluation: prep.evaluation ?? null,
          });
        }

        const { evaluation, resolvedLines } = prep;
        const orderId = crypto.randomUUID();
        const orderNumber = generateOrderNumber();
        const nowIso = new Date().toISOString();
        const primaryWarehouseId = resolvedLines[0].warehouseId;
        const primaryLocationLabel =
          evaluation.fulfillmentMode === 'hybrid'
            ? `Hybrid Multi-Sumber (${evaluation.distinctWarehouseCount} Gudang)`
            : resolvedLines[0].warehouseName;

        const sourceConfirmationNote =
          evaluation.sourceChangeWarnings.length > 0
            ? JSON.stringify(evaluation.sourceChangeWarnings)
            : null;

        await db.transaction(async (tx) => {
          // 1. Create main order record
          await tx.insert(orders).values({
            id: orderId,
            orderNumber,
            buyerUserId: user.id,
            guestName: shippingSnapshot.recipientName,
            guestPhone: shippingSnapshot.phoneWhatsapp,
            warehouseId: primaryWarehouseId,
            fulfillmentPartnerId:
              evaluation.fulfillmentMode === 'own_stock'
                ? ctx.partnerId
                : resolvedLines[0].warehousePartnerId,
            fulfillmentLocationLabel: primaryLocationLabel,
            fulfillmentStatus: 'pending',
            shippingSnapshotJson: JSON.stringify(shippingSnapshot),
            orderChannel: 'reseller_pos',
            orderStatus: 'pending_payment',
            priceTierSnapshot: 'reseller_controlled_retail',
            subtotalAmount: evaluation.totalSubtotalAmount,
            shippingCostAmount: evaluation.totalShippingAmount,
            discountAmount: 0,
            totalAmount: evaluation.grandTotalAmount,
            currency: 'IDR',
            notes,
            resellerPartnerId: ctx.partnerId,
            resellerCustomerId: customerId,
            fulfillmentMode: evaluation.fulfillmentMode,
            estimatedGrossProfit: evaluation.totalEstimatedGrossProfit,
            sourceConfirmationNote,
            createdAt: nowIso,
            updatedAt: nowIso,
          });

          // 2. Insert each item with STRICTLY ONE fulfillment source & immutable pricing snapshots,
          //    and atomically reserve stock at THAT item's warehouse only.
          const distinctWhIds = new Set<string>();
          for (const line of resolvedLines) {
            distinctWhIds.add(line.warehouseId);

            await tx.insert(orderItems).values({
              id: crypto.randomUUID(),
              orderId,
              productId: line.productId,
              variantId: line.variantId,
              skuSnapshot: line.sku,
              variantNameSnapshot: line.variantName,
              productNameSnapshot: line.productName,
              unitPriceAmount: line.actualSellingPrice,
              quantity: line.quantity,
              lineTotalAmount: line.lineTotalAmount,
              fulfillmentSourceType: line.fulfillmentSourceType,
              fulfillmentWarehouseId: line.warehouseId,
              fulfillmentPartnerId: line.warehousePartnerId,
              fulfillmentSourceLabel: line.warehouseName,
              companyBasePriceSnapshot: line.companyBasePrice,
              resellerPriceSnapshot: line.resellerSpecialPrice,
              actualSellingPriceSnapshot: line.actualSellingPrice,
              estimatedGrossProfit: line.estimatedGrossProfit,
              shippingCostShare: line.shippingCostShare,
              fulfillmentStatus: 'pending',
            });

            // Reserve ONLY from this item's designated warehouse
            const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: line.productId,
              variantId: line.variantId,
              warehouseId: line.warehouseId,
              availableDelta: -line.quantity,
              reservedDelta: line.quantity,
            });

            await tx.insert(stockReservations).values({
              id: crypto.randomUUID(),
              orderId,
              warehouseId: line.warehouseId,
              productId: line.productId,
              variantId: line.variantId,
              quantityReserved: line.quantity,
              status: 'active',
            });

            // Owner of stock movement ALWAYS reflects the physical warehouse owner
            // Dropship NEVER credits or assigns stock ownership to reseller!
            const whOwner = await getWarehouseOwnerMeta(tx, line.warehouseId);
            await tx.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId: line.productId,
              variantId: line.variantId,
              warehouseId: line.warehouseId,
              movementType: 'sales_deduction',
              quantityDelta: -line.quantity,
              quantityBefore: beforeAvailable,
              quantityAfter: afterAvailable,
              referenceType: 'order',
              referenceId: orderId,
              stockOwnerType: whOwner.stockOwnerType,
              stockOwnerPartnerId: whOwner.stockOwnerPartnerId,
              reason: `Reservasi ${line.fulfillmentSourceType} pesanan ${orderNumber} (${ctx.businessName})`,
              actorUserId: user.id,
            });
          }

          // Create fulfillment tracking record per distinct source warehouse
          for (const whId of distinctWhIds) {
            await tx.insert(fulfillments).values({
              id: crypto.randomUUID(),
              fulfillmentNumber: generateOperationalCode('FUL', crypto.randomBytes(3).toString('hex')),
              orderId,
              warehouseId: whId,
              status: 'pending',
              notes: `Sumber ${whId === ctx.resellerWarehouseId ? 'Own Stock Reseller' : 'Dropship Hub/Pusat'}`,
            });
          }

          await tx.insert(payments).values({
            id: crypto.randomUUID(),
            orderId,
            paymentMethod,
            amountPaid: 0,
            currency: 'IDR',
            paymentStatus: 'unpaid',
          });

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId,
            fromStatus: null,
            toStatus: 'pending_payment',
            changedByUserId: user.id,
            reason: `Pesanan reseller (${evaluation.fulfillmentMode}) dibuat oleh ${ctx.businessName}`,
          });
        });

        await writeAuditLog(db, user.id, 'reseller_hybrid_order_created', 'orders', orderId, {
          orderNumber,
          fulfillmentMode: evaluation.fulfillmentMode,
          totalAmount: evaluation.grandTotalAmount,
          estimatedGrossProfit: evaluation.totalEstimatedGrossProfit,
          itemCount: resolvedLines.length,
        });

        const hubPartnerIdsToNotify = Array.from(
          new Set(
            resolvedLines
              .filter((l) => l.fulfillmentSourceType === 'dropship_hub' && l.warehousePartnerId)
              .map((l) => l.warehousePartnerId!)
          )
        );
        if (hubPartnerIdsToNotify.length > 0) {
          const hubOwners = await db
            .select({ id: partnerProfiles.id, userId: partnerProfiles.userId })
            .from(partnerProfiles)
            .where(inArray(partnerProfiles.id, hubPartnerIdsToNotify));
          for (const ho of hubOwners) {
            if (ho.userId !== user.id) {
              await createAndQueueBusinessNotification(db, {
                recipientUserId: ho.userId,
                category: 'order',
                messageGroup: 'operational',
                notificationType: 'hub_dropship_order_created',
                title: `Pesanan Dropship Baru (${orderNumber})`,
                message: `Pesanan Dropship ${orderNumber} dari ${ctx.businessName} perlu diproses oleh DGOINKS Hub Anda.`,
                relatedEntityType: 'orders',
                relatedRecordId: orderId,
                priority: 'high',
                idempotencyKey: `hub_dropship_new:${orderId}:${ho.userId}`,
              });
            }
          }
        }

        return res.status(201).json({
          ok: true,
          id: orderId,
          orderNumber,
          fulfillmentMode: evaluation.fulfillmentMode,
          totalAmount: evaluation.grandTotalAmount,
          estimatedGrossProfit: evaluation.totalEstimatedGrossProfit,
          message: `Pesanan ${orderNumber} (${evaluation.fulfillmentMode.toUpperCase()}) berhasil dibuat dengan reservasi stok atomik.`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to create reseller order.';
        return res.status(/Insufficient available stock|Negative stock/i.test(msg) ? 409 : 500).json({
          ok: false,
          message: msg,
        });
      }
    }
  );

  app.get(
    '/api/reseller/orders',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const modeFilter = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';

      try {
        const orderRows = await db
          .select()
          .from(orders)
          .where(eq(orders.resellerPartnerId, ctx.partnerId))
          .orderBy(desc(orders.createdAt));

        const filteredOrders = modeFilter
          ? orderRows.filter((o) => o.fulfillmentMode === modeFilter)
          : orderRows;

        if (filteredOrders.length === 0) {
          return res.json({ items: [] });
        }

        const orderIds = filteredOrders.map((o) => o.id);
        const [itemRows, payRows, fulRows, whRows] = await Promise.all([
          db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
          db.select().from(payments).where(inArray(payments.orderId, orderIds)),
          db.select().from(fulfillments).where(inArray(fulfillments.orderId, orderIds)),
          db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses),
        ]);

        const whMap = new Map(whRows.map((w) => [w.id, w.name]));
        const itemsByOrder = new Map<string, typeof itemRows>();
        for (const it of itemRows) {
          const list = itemsByOrder.get(it.orderId) ?? [];
          list.push(it);
          itemsByOrder.set(it.orderId, list);
        }
        const payByOrder = new Map(payRows.map((p) => [p.orderId, p]));
        const fulByOrder = new Map<string, Array<(typeof fulRows)[number] & { warehouseName: string }>>();
        for (const f of fulRows) {
          const list = fulByOrder.get(f.orderId) ?? [];
          list.push({ ...f, warehouseName: whMap.get(f.warehouseId) ?? f.warehouseId });
          fulByOrder.set(f.orderId, list);
        }

        return res.json({
          items: filteredOrders.map((o) => {
            let shippingSnapshot = null;
            try {
              shippingSnapshot = o.shippingSnapshotJson ? JSON.parse(o.shippingSnapshotJson) : null;
            } catch {
              shippingSnapshot = null;
            }
            return {
              ...o,
              shippingSnapshot,
              items: itemsByOrder.get(o.id) ?? [],
              payment: payByOrder.get(o.id) ?? null,
              fulfillments: fulByOrder.get(o.id) ?? [],
            };
          }),
        });
      } catch (err) {
        return res.status(500).json({
          items: [],
          message: err instanceof Error ? err.message : 'Unable to load reseller orders.',
        });
      }
    }
  );

  app.get(
    '/api/reseller/orders/:id',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const orderId = String(req.params.id ?? '').trim();

      try {
        const orderRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
        if (orderRows.length === 0) return res.status(404).json({ ok: false, message: 'Order not found.' });
        const order = orderRows[0];
        if (order.resellerPartnerId !== ctx.partnerId) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak memiliki izin melihat detail pesanan reseller lain.',
          });
        }

        const [items, payRows, fulRows, historyRows, whRows] = await Promise.all([
          db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
          db.select().from(payments).where(eq(payments.orderId, orderId)),
          db.select().from(fulfillments).where(eq(fulfillments.orderId, orderId)),
          db
            .select()
            .from(orderStatusHistory)
            .where(eq(orderStatusHistory.orderId, orderId))
            .orderBy(asc(orderStatusHistory.createdAt)),
          db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses),
        ]);

        const whMap = new Map(whRows.map((w) => [w.id, w.name]));
        let shippingSnapshot = null;
        try {
          shippingSnapshot = order.shippingSnapshotJson ? JSON.parse(order.shippingSnapshotJson) : null;
        } catch {
          shippingSnapshot = null;
        }

        return res.json({
          ok: true,
          order: {
            ...order,
            shippingSnapshot,
            items,
            payment: payRows[0] ?? null,
            fulfillments: fulRows.map((f) => ({
              ...f,
              warehouseName: whMap.get(f.warehouseId) ?? f.warehouseId,
            })),
            statusHistory: historyRows,
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load order detail.',
        });
      }
    }
  );

  app.post(
    '/api/reseller/orders/:id/cancel',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;
      const user = req.authUser!;
      const orderId = String(req.params.id ?? '').trim();

      try {
        const orderRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
        if (orderRows.length === 0) return res.status(404).json({ ok: false, message: 'Order not found.' });
        const order = orderRows[0];

        if (order.resellerPartnerId !== ctx.partnerId) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak memiliki izin membatalkan pesanan milik reseller lain.',
          });
        }

        if (['shipped', 'completed', 'cancelled', 'returned'].includes(order.orderStatus)) {
          return res.status(400).json({
            ok: false,
            message: `Pesanan berstatus "${order.orderStatus}" tidak dapat dibatalkan.`,
          });
        }

        const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          await tx
            .update(orders)
            .set({ orderStatus: 'cancelled', updatedAt: nowIso })
            .where(eq(orders.id, orderId));

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId,
            fromStatus: order.orderStatus,
            toStatus: 'cancelled',
            changedByUserId: user.id,
            reason: `Dibatalkan oleh reseller ${ctx.businessName}`,
          });

          if (isStockReservedStatus(order.orderStatus as OrderStatus)) {
            await releaseOrderStockReservationsTx(tx, {
              orderId,
              orderNumber: order.orderNumber,
              fallbackWarehouseId: order.warehouseId || ctx.resellerWarehouseId,
              items,
              actorUserId: user.id,
              reason: `Pelepasan reservasi pembatalan pesanan reseller ${order.orderNumber}`,
            });
          }
        });

        await writeAuditLog(db, user.id, 'reseller_order_cancelled', 'orders', orderId, {
          orderNumber: order.orderNumber,
        });

        return res.json({
          ok: true,
          message: `Pesanan ${order.orderNumber} dibatalkan dan seluruh reservasi stok gudang asal telah dilepaskan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to cancel reseller order.',
        });
      }
    }
  );

  // ===========================================================================
  // 5. Reseller Finance (Gross Profit Strictly Separated from Company Commission)
  // ===========================================================================
  app.get(
    '/api/reseller/finance',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.resellerCtx!;

      try {
        const [resellerOrders, stockPos, activePolicies] = await Promise.all([
          db
            .select()
            .from(orders)
            .where(eq(orders.resellerPartnerId, ctx.partnerId))
            .orderBy(desc(orders.createdAt)),
          db
            .select()
            .from(resellerStockOrders)
            .where(eq(resellerStockOrders.resellerPartnerId, ctx.partnerId))
            .orderBy(desc(resellerStockOrders.createdAt)),
          db
            .select()
            .from(commissionPolicies)
            .where(eq(commissionPolicies.policyStatus, 'active')),
        ]);

        const validOrders = resellerOrders.filter((o) => o.orderStatus !== 'cancelled');
        const orderIds = validOrders.map((o) => o.id);
        const [itemRows, payRows] =
          orderIds.length > 0
            ? await Promise.all([
                db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
                db.select().from(payments).where(inArray(payments.orderId, orderIds)),
              ])
            : [[], []];

        let ownStockSales = 0;
        let dropshipSales = 0;
        let grossProfitOwnStock = 0;
        let grossProfitDropship = 0;

        for (const it of itemRows) {
          const gp = it.estimatedGrossProfit ?? 0;
          if (it.fulfillmentSourceType === 'reseller_own_stock') {
            ownStockSales += it.lineTotalAmount;
            grossProfitOwnStock += gp;
          } else {
            dropshipSales += it.lineTotalAmount;
            grossProfitDropship += gp;
          }
        }

        const totalSalesAmount = validOrders.reduce((s, o) => s + Number(o.totalAmount ?? 0), 0);
        const totalGrossProfit = grossProfitOwnStock + grossProfitDropship;
        const stockProcurementTotal = stockPos
          .filter((p) => p.status !== 'cancelled')
          .reduce((s, p) => s + Number(p.totalAmount ?? 0), 0);

        const approvedActivePolicies = activePolicies.filter((p) => Boolean(p.approvedByUserId));
        const commissionEnabled = approvedActivePolicies.length > 0;

        let wallet = null;
        let commissions: unknown[] = [];
        if (commissionEnabled) {
          const [walletRows, commRows] = await Promise.all([
            db
              .select()
              .from(partnerWallets)
              .where(eq(partnerWallets.partnerId, ctx.partnerId))
              .limit(1),
            db
              .select()
              .from(commissionRecords)
              .where(eq(commissionRecords.partnerId, ctx.partnerId))
              .orderBy(desc(commissionRecords.createdAt)),
          ]);
          wallet = walletRows[0] ?? null;
          commissions = commRows;
        }

        const ordMap = new Map(resellerOrders.map((o) => [o.id, o.orderNumber]));

        return res.json({
          summary: {
            totalSalesAmount,
            ownStockSales,
            dropshipSales,
            grossProfitOwnStock,
            grossProfitDropship,
            totalGrossProfit,
            stockProcurementTotal,
          },
          paymentHistory: payRows.map((p) => ({
            ...p,
            orderNumber: ordMap.get(p.orderId) ?? p.orderId,
          })),
          commissionPolicy: {
            enabled: commissionEnabled,
            activePolicies: approvedActivePolicies.map((p) => ({
              id: p.id,
              code: p.code,
              name: p.name,
            })),
            note: commissionEnabled
              ? 'Kebijakan komisi resmi perusahaan aktif. Komisi perusahaan dihitung terpisah dari keuntungan kotor penjualan reseller.'
              : 'Kebijakan komisi perusahaan belum disahkan atau belum diaktifkan. Hanya keuntungan kotor hasil selisih harga jual terhadap harga khusus reseller yang dicatat.',
          },
          wallet,
          commissions,
        });
      } catch (err) {
        return res.status(500).json({
          message: err instanceof Error ? err.message : 'Unable to load reseller finance data.',
        });
      }
    }
  );

  // ===========================================================================
  // 6. Reseller Services (Level-1 Direct Referral ONLY, Notifications, Help Center)
  // ===========================================================================
  app.get(
    '/api/reseller/services',
    requireApprovedReseller,
    async (req: ResellerAuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;

      try {
        const [directRefs, notifRows, faqRows] = await Promise.all([
          db
            .select({
              id: referralRelationships.id,
              referredUserId: referralRelationships.referredUserId,
              referredMemberId: referralRelationships.referredMemberId,
              status: referralRelationships.status,
              attributionSource: referralRelationships.attributionSource,
              createdAt: referralRelationships.createdAt,
              referredFullName: users.fullName,
            })
            .from(referralRelationships)
            .leftJoin(users, eq(referralRelationships.referredUserId, users.id))
            .where(eq(referralRelationships.referrerUserId, user.id))
            .orderBy(desc(referralRelationships.createdAt)),
          db
            .select({
              recipientId: notificationRecipients.id,
              notificationId: administrativeNotifications.id,
              category: administrativeNotifications.category,
              title: administrativeNotifications.title,
              message: administrativeNotifications.message,
              severity: administrativeNotifications.severity,
              isRead: notificationRecipients.isRead,
              createdAt: administrativeNotifications.createdAt,
            })
            .from(notificationRecipients)
            .innerJoin(
              administrativeNotifications,
              eq(notificationRecipients.notificationId, administrativeNotifications.id)
            )
            .where(eq(notificationRecipients.recipientUserId, user.id))
            .orderBy(desc(administrativeNotifications.createdAt))
            .limit(30),
          db
            .select()
            .from(faqs)
            .where(eq(faqs.isPublished, true))
            .orderBy(asc(faqs.sortOrder)),
        ]);

        return res.json({
          referral: {
            memberId: user.memberId,
            levelLimit: 1,
            mlmProhibited: true,
            directReferrals: directRefs,
          },
          notifications: notifRows,
          faqs: faqRows,
        });
      } catch (err) {
        return res.status(500).json({
          message: err instanceof Error ? err.message : 'Unable to load reseller services.',
        });
      }
    }
  );
}
