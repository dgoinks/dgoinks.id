import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  inventoryBalances,
  inventoryMovements,
  partnerApplications,
  partnerApprovalHistory,
  partnerProfiles,
  productPrices,
  products,
  productVariants,
  resellerPackageItems,
  resellerPackageOrders,
  resellerPackagePayments,
  resellerPackages,
  resellerPackageStockReservations,
  users,
  warehouses,
  webhookEvents,
} from '../db/schema';
import {
  computeResellerPackagePricingBreakdown,
  derivePartnershipLifecycleStatus,
  isPackagePurchasable,
  PACKAGE_PAYMENT_STATUSES,
  validateResellerPackageDraft,
  type PackagePaymentStatus,
  type ResellerPackageItemInput,
} from '../shared/resellerPackages';
import { isAdminRole } from './auth';
import { emitAdminNotification } from './enterpriseNotifications';
import { requireEnterprisePermission } from './enterpriseAdminRoutes';
import {
  ensureResellerWarehouse,
  getWarehouseOwnerMeta,
  upsertBalanceAndSyncLegacyStock,
} from './inventoryHelpers';
import { createAndQueueBusinessNotification } from './notificationEngine';
import {
  requireAuth,
  requireSameOriginForCookieMutation,
  resolveSessionUser,
  writeAuditLog,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';

function parseIntOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

function parseIntOrZero(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

function generatePkgOrderNumber(): string {
  const d = new Date();
  const stamp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `PKG-${stamp}-${rnd}`;
}

function generatePkgPaymentRef(): string {
  const rnd = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `PKGPAY-${Date.now().toString(36).toUpperCase()}-${rnd}`;
}

function normalizePkgCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function loadEnrichedPackages(db: DbInstance, options?: { onlyPurchasable?: boolean }) {
  const [pkgRows, pkgItems, whRows, balRows, orderRows, prodRows, varRows, priceRows] =
    await Promise.all([
      db
        .select()
        .from(resellerPackages)
        .where(sql`COALESCE(${resellerPackages.partnerTier}, 'reseller') != 'dgoinks_hub'`)
        .orderBy(asc(resellerPackages.sortOrder), asc(resellerPackages.name)),
      db.select().from(resellerPackageItems),
      db.select().from(warehouses),
      db.select().from(inventoryBalances),
      db
        .select({
          id: resellerPackageOrders.id,
          packageId: resellerPackageOrders.packageId,
          paymentStatus: resellerPackageOrders.paymentStatus,
          totalAmountSnapshot: resellerPackageOrders.totalAmountSnapshot,
        })
        .from(resellerPackageOrders),
      db.select({ id: products.id, name: products.name, sku: products.sku, priceAmount: products.priceAmount }).from(products),
      db.select().from(productVariants),
      db.select().from(productPrices).where(eq(productPrices.isActive, true)),
    ]);

  const whMap = new Map(whRows.map((w) => [w.id, w]));
  const prodMap = new Map(prodRows.map((p) => [p.id, p]));
  const varMap = new Map(varRows.map((v) => [v.id, v]));
  const availMap = new Map<string, number>();
  for (const b of balRows) {
    availMap.set(`${b.warehouseId}::${b.productId}::${b.variantKey}`, b.quantityAvailable);
  }

  const retailPriceByProd = new Map<string, number>();
  for (const pr of priceRows) {
    if (pr.priceType === 'retail' && pr.amount > 0) {
      retailPriceByProd.set(pr.productId, pr.amount);
    }
  }

  const itemsByPkg = new Map<string, typeof pkgItems>();
  for (const it of pkgItems) {
    const list = itemsByPkg.get(it.packageId) ?? [];
    list.push(it);
    itemsByPkg.set(it.packageId, list);
  }

  const statsByPkg = new Map<
    string,
    { buyersCount: number; paidOrdersCount: number; totalRevenue: number }
  >();
  for (const ord of orderRows) {
    const entry = statsByPkg.get(ord.packageId) ?? {
      buyersCount: 0,
      paidOrdersCount: 0,
      totalRevenue: 0,
    };
    entry.buyersCount += 1;
    if (ord.paymentStatus === 'PAID') {
      entry.paidOrdersCount += 1;
      entry.totalRevenue += ord.totalAmountSnapshot;
    }
    statsByPkg.set(ord.packageId, entry);
  }

  const enriched = pkgRows.map((pkg) => {
    const whId = pkg.sourceWarehouseId || 'wh-main-central';
    const rawItems = itemsByPkg.get(pkg.id) ?? [];
    const hydratedItems: ResellerPackageItemInput[] = rawItems.map((it) => {
      const prod = prodMap.get(it.productId);
      const variant = it.variantId ? varMap.get(it.variantId) : null;
      const vKey = it.variantKey || (it.variantId ? it.variantId : '__BASE__');
      const availableStock = availMap.get(`${whId}::${it.productId}::${vKey}`) ?? 0;
      const retailRef =
        it.unitRetailPriceSnapshot ??
        retailPriceByProd.get(it.productId) ??
        prod?.priceAmount ??
        null;
      return {
        id: it.id,
        productId: it.productId,
        variantId: it.variantId,
        variantKey: vKey,
        quantity: it.quantity,
        productNameSnapshot: prod?.name || it.productNameSnapshot || it.productId,
        variantNameSnapshot: variant?.variantName || it.variantNameSnapshot || null,
        skuSnapshot: variant?.sku || prod?.sku || it.skuSnapshot || null,
        unitHppSnapshot: it.unitHppSnapshot ?? null,
        unitRetailPriceSnapshot: retailRef,
        availableStock,
      };
    });

    const validation = validateResellerPackageDraft({
      code: pkg.code,
      name: pkg.name,
      description: pkg.description,
      imageUrl: pkg.imageUrl,
      isActive: Boolean(pkg.isActive),
      isPublished: Boolean(pkg.isPublished),
      isMandatory: Boolean(pkg.isMandatory),
      maxPurchasesPerUser: pkg.maxPurchasesPerUser,
      shippingRule: pkg.shippingRule,
      isRenewable: Boolean(pkg.isRenewable),
      validityDays: pkg.validityDays,
      sourceWarehouseId: pkg.sourceWarehouseId,
      benefitsText: pkg.benefitsText,
      termsText: pkg.termsText,
      hppTotalAmount: pkg.hppTotalAmount,
      packagingCostAmount: pkg.packagingCostAmount,
      preparationCostAmount: pkg.preparationCostAmount,
      paymentFeeAmount: pkg.paymentFeeAmount,
      shippingCostAmount: pkg.shippingCostAmount,
      reserveCostAmount: pkg.reserveCostAmount,
      marginAmount: pkg.marginAmount,
      packagePriceAmount: pkg.packagePriceAmount,
      items: hydratedItems,
    });

    const purchasable = isPackagePurchasable({
      isActive: Boolean(pkg.isActive),
      isPublished: Boolean(pkg.isPublished),
      hppTotalAmount: pkg.hppTotalAmount,
      packagePriceAmount: pkg.packagePriceAmount,
      packagingCostAmount: pkg.packagingCostAmount,
      preparationCostAmount: pkg.preparationCostAmount,
      paymentFeeAmount: pkg.paymentFeeAmount,
      shippingCostAmount: pkg.shippingCostAmount,
      reserveCostAmount: pkg.reserveCostAmount,
      marginAmount: pkg.marginAmount,
      sourceWarehouseId: pkg.sourceWarehouseId,
      items: hydratedItems,
    });

    const wh = pkg.sourceWarehouseId ? whMap.get(pkg.sourceWarehouseId) : null;
    const stats = statsByPkg.get(pkg.id) ?? {
      buyersCount: 0,
      paidOrdersCount: 0,
      totalRevenue: 0,
    };

    return {
      ...pkg,
      isActive: Boolean(pkg.isActive),
      isPublished: Boolean(pkg.isPublished),
      isMandatory: Boolean(pkg.isMandatory),
      isRenewable: Boolean(pkg.isRenewable),
      sourceWarehouseName: wh?.name ?? pkg.sourceWarehouseId ?? null,
      items: hydratedItems,
      totalUnits: hydratedItems.reduce((sum, i) => sum + i.quantity, 0),
      breakdown: validation.breakdown,
      validation: {
        valid: validation.valid,
        readyForPurchase: purchasable,
        errors: validation.errors,
        warnings: validation.warnings,
      },
      purchasable,
      stats,
    };
  });

  if (options?.onlyPurchasable) {
    return enriched.filter((p) => p.purchasable);
  }
  return enriched;
}

async function applyPackagePaymentTransition(params: {
  db: DbInstance;
  packageOrderId: string;
  paymentId: string;
  nextStatus: PackagePaymentStatus;
  amountPaid?: number;
  externalTransactionId?: string | null;
  providerPayload?: unknown;
  actorUserId: string | null;
  notes?: string | null;
}): Promise<{ ok: boolean; status: number; message: string; idempotentReplay?: boolean }> {
  const { db, packageOrderId, paymentId, nextStatus, actorUserId } = params;

  const [orderRows, payRows] = await Promise.all([
    db.select().from(resellerPackageOrders).where(eq(resellerPackageOrders.id, packageOrderId)).limit(1),
    db.select().from(resellerPackagePayments).where(eq(resellerPackagePayments.id, paymentId)).limit(1),
  ]);

  if (orderRows.length === 0 || payRows.length === 0) {
    return { ok: false, status: 404, message: 'Pesanan atau tagihan paket reseller tidak ditemukan.' };
  }

  const order = orderRows[0];
  const payment = payRows[0];

  if (payment.status === nextStatus && order.paymentStatus === nextStatus) {
    return {
      ok: true,
      status: 200,
      idempotentReplay: true,
      message: `Status pembayaran paket ${order.orderNumber} sudah berada pada status ${nextStatus}.`,
    };
  }

  if (nextStatus === 'PAID' && params.amountPaid !== undefined && params.amountPaid < payment.amountExpected) {
    return {
      ok: false,
      status: 400,
      message: `Nominal pembayaran (${params.amountPaid}) lebih kecil dari total tagihan paket (${payment.amountExpected}).`,
    };
  }

  const nowIso = new Date().toISOString();
  const isReleasingStatus = ['FAILED', 'EXPIRED', 'REFUNDED'].includes(nextStatus);
  const srcOwner = await getWarehouseOwnerMeta(db, order.sourceWarehouseId);

  await db.transaction(async (tx) => {
    const activeReservations = await tx
      .select()
      .from(resellerPackageStockReservations)
      .where(
        and(
          eq(resellerPackageStockReservations.packageOrderId, order.id),
          eq(resellerPackageStockReservations.status, 'active')
        )
      );

    if (nextStatus === 'PAID') {
      // Commit active stock reservations so reserved stock becomes permanently sold/allocated
      for (const r of activeReservations) {
        await upsertBalanceAndSyncLegacyStock(tx, {
          productId: r.productId,
          variantId: r.variantId,
          warehouseId: r.warehouseId,
          reservedDelta: -r.quantityReserved,
        });
      }
      if (activeReservations.length > 0) {
        await tx
          .update(resellerPackageStockReservations)
          .set({ status: 'committed', updatedAt: nowIso })
          .where(
            and(
              eq(resellerPackageStockReservations.packageOrderId, order.id),
              eq(resellerPackageStockReservations.status, 'active')
            )
          );
      }

      await tx
        .update(resellerPackagePayments)
        .set({
          status: 'PAID',
          amountPaid: params.amountPaid ?? payment.amountExpected,
          externalTransactionId: params.externalTransactionId ?? payment.externalTransactionId,
          providerPayloadJson: params.providerPayload
            ? JSON.stringify(params.providerPayload)
            : payment.providerPayloadJson,
          verifiedByUserId: actorUserId,
          verifiedAt: nowIso,
          notes: params.notes ?? payment.notes,
          updatedAt: nowIso,
        })
        .where(eq(resellerPackagePayments.id, payment.id));

      await tx
        .update(resellerPackageOrders)
        .set({
          paymentStatus: 'PAID',
          fulfillmentStatus:
            order.fulfillmentStatus === 'DISPATCHED' || order.fulfillmentStatus === 'RECEIVED'
              ? order.fulfillmentStatus
              : 'READY_FOR_DISPATCH',
          paidAt: order.paidAt || nowIso,
          updatedAt: nowIso,
        })
        .where(eq(resellerPackageOrders.id, order.id));

      // Move application to under_review (NEVER auto-approve reseller role on payment!)
      if (order.applicationId) {
        const appRows = await tx
          .select({ reviewStatus: partnerApplications.reviewStatus })
          .from(partnerApplications)
          .where(eq(partnerApplications.id, order.applicationId))
          .limit(1);
        if (
          appRows.length > 0 &&
          ['pending_review', 'application_submitted', 'revision_required'].includes(
            appRows[0].reviewStatus
          )
        ) {
          await tx
            .update(partnerApplications)
            .set({ reviewStatus: 'under_review' })
            .where(eq(partnerApplications.id, order.applicationId));
          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: order.applicationId,
            fromStatus: appRows[0].reviewStatus,
            toStatus: 'under_review',
            decisionReason: `Pembayaran paket ${order.orderNumber} terverifikasi (PAID). Menunggu persetujuan admin.`,
            actorUserId,
          });
        }
      }
    } else if (isReleasingStatus) {
      // Release reserved stock cleanly back to warehouse available stock
      for (const r of activeReservations) {
        const snap = await upsertBalanceAndSyncLegacyStock(tx, {
          productId: r.productId,
          variantId: r.variantId,
          warehouseId: r.warehouseId,
          availableDelta: r.quantityReserved,
          reservedDelta: -r.quantityReserved,
        });
        await tx.insert(inventoryMovements).values({
          id: crypto.randomUUID(),
          productId: r.productId,
          variantId: r.variantId,
          warehouseId: r.warehouseId,
          movementType: 'adjustment_increase',
          quantityDelta: r.quantityReserved,
          quantityBefore: snap.beforeAvailable,
          quantityAfter: snap.afterAvailable,
          referenceType: 'reseller_package_order',
          referenceId: order.id,
          stockOwnerType: srcOwner.stockOwnerType,
          stockOwnerPartnerId: srcOwner.stockOwnerPartnerId,
          reason: `Reservasi stok paket ${order.orderNumber} dilepas (${nextStatus})`,
          actorUserId,
        });
      }
      if (activeReservations.length > 0) {
        await tx
          .update(resellerPackageStockReservations)
          .set({ status: 'released', updatedAt: nowIso })
          .where(
            and(
              eq(resellerPackageStockReservations.packageOrderId, order.id),
              eq(resellerPackageStockReservations.status, 'active')
            )
          );
      }

      await tx
        .update(resellerPackagePayments)
        .set({
          status: nextStatus,
          verifiedByUserId: actorUserId,
          verifiedAt: nowIso,
          notes: params.notes ?? payment.notes,
          providerPayloadJson: params.providerPayload
            ? JSON.stringify(params.providerPayload)
            : payment.providerPayloadJson,
          updatedAt: nowIso,
        })
        .where(eq(resellerPackagePayments.id, payment.id));

      await tx
        .update(resellerPackageOrders)
        .set({
          paymentStatus: nextStatus,
          fulfillmentStatus: nextStatus === 'REFUNDED' ? 'REFUNDED' : 'CANCELLED',
          cancelledAt: nowIso,
          updatedAt: nowIso,
        })
        .where(eq(resellerPackageOrders.id, order.id));
    } else {
      await tx
        .update(resellerPackagePayments)
        .set({
          status: nextStatus,
          notes: params.notes ?? payment.notes,
          updatedAt: nowIso,
        })
        .where(eq(resellerPackagePayments.id, payment.id));

      await tx
        .update(resellerPackageOrders)
        .set({
          paymentStatus: nextStatus,
          updatedAt: nowIso,
        })
        .where(eq(resellerPackageOrders.id, order.id));
    }
  });

  await writeAuditLog(
    db,
    actorUserId,
    `reseller_package_payment_${nextStatus.toLowerCase()}`,
    'reseller_package_payments',
    payment.id,
    {
      packageOrderId: order.id,
      orderNumber: order.orderNumber,
      fromStatus: payment.status,
      toStatus: nextStatus,
      amountExpected: payment.amountExpected,
      amountPaid: params.amountPaid ?? payment.amountPaid,
      notes: params.notes ?? null,
    }
  );

  await createAndQueueBusinessNotification(db, {
    recipientUserId: order.userId,
    category: 'payment',
    messageGroup: 'transactional',
    notificationType: `reseller_package_payment_${nextStatus.toLowerCase()}`,
    title:
      nextStatus === 'PAID'
        ? `Pembayaran Paket ${order.orderNumber} Terverifikasi`
        : `Status Pembayaran Paket ${order.orderNumber}: ${nextStatus}`,
    message:
      nextStatus === 'PAID'
        ? `Pembayaran paket "${order.packageNameSnapshot}" telah diverifikasi. Pengajuan reseller Anda masuk tahap peninjauan admin.`
        : `Status pembayaran paket "${order.packageNameSnapshot}" diperbarui menjadi ${nextStatus}.`,
    relatedEntityType: 'reseller_package_orders',
    relatedRecordId: order.id,
    priority: nextStatus === 'PAID' || nextStatus === 'FAILED' ? 'high' : 'normal',
  });

  return {
    ok: true,
    status: 200,
    message: `Status pembayaran paket ${order.orderNumber} diperbarui menjadi ${nextStatus}.`,
  };
}

export function registerResellerPackageRoutes(app: Express) {
  // Master Rebuild Guard: Zero-Stock Affiliate Reseller Policy locks down starter-stock reseller package mutations
  const blockDeprecatedStockPackageFlow = (_req: Request, res: Response) => {
    return res.status(410).json({
      ok: false,
      code: 'DEPRECATED_STOCK_RESELLER_FLOW',
      message:
        'Model Reseller paket stok telah dihentikan. Pendaftaran Affiliate Reseller DGOINKS kini 100% tanpa stok dengan biaya pendaftaran resmi Rp50.000 melalui Kemitraan Saya setelah persetujuan awal Admin.',
    });
  };
  app.post('/api/reseller/register-application', blockDeprecatedStockPackageFlow);
  app.post('/api/reseller-packages/orders/:id/initiate-payment', blockDeprecatedStockPackageFlow);
  app.post('/api/reseller-packages/orders/:id/payment-proof', blockDeprecatedStockPackageFlow);
  app.post('/api/payments/reseller-package/webhook', blockDeprecatedStockPackageFlow);
  app.post('/api/reseller/my-package/:orderId/confirm-receipt', blockDeprecatedStockPackageFlow);
  app.post('/api/enterprise/reseller-packages', blockDeprecatedStockPackageFlow);
  app.patch('/api/enterprise/reseller-packages/:id', blockDeprecatedStockPackageFlow);
  app.delete('/api/enterprise/reseller-packages/:id', blockDeprecatedStockPackageFlow);
  app.patch('/api/enterprise/reseller-package-payments/:paymentId/verify', blockDeprecatedStockPackageFlow);
  app.patch('/api/enterprise/reseller-package-orders/:orderId/dispatch', blockDeprecatedStockPackageFlow);

  // ===========================================================================
  // 1. Public & Authenticated Package Catalog (Purchasable Packages Only)
  // ===========================================================================
  app.get('/api/reseller-packages', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({ configured: false, items: [], message: config.message });
    }

    try {
      const sessionUser = await resolveSessionUser(req).catch(() => null);
      const purchasablePackages = await loadEnrichedPackages(db, { onlyPurchasable: true });

      const userOrderCounts = new Map<string, number>();
      if (sessionUser) {
        const myOrders = await db
          .select({
            packageId: resellerPackageOrders.packageId,
            paymentStatus: resellerPackageOrders.paymentStatus,
          })
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.userId, sessionUser.id));

        for (const o of myOrders) {
          if (!['FAILED', 'EXPIRED', 'REFUNDED'].includes(o.paymentStatus)) {
            userOrderCounts.set(o.packageId, (userOrderCounts.get(o.packageId) ?? 0) + 1);
          }
        }
      }

      return res.json({
        configured: true,
        items: purchasablePackages.map((pkg) => ({
          id: pkg.id,
          code: pkg.code,
          name: pkg.name,
          description: pkg.description,
          imageUrl: pkg.imageUrl,
          isMandatory: pkg.isMandatory,
          maxPurchasesPerUser: pkg.maxPurchasesPerUser,
          shippingRule: pkg.shippingRule,
          isRenewable: pkg.isRenewable,
          validityDays: pkg.validityDays,
          sourceWarehouseId: pkg.sourceWarehouseId,
          sourceWarehouseName: pkg.sourceWarehouseName,
          currency: pkg.currency,
          benefitsText: pkg.benefitsText,
          termsText: pkg.termsText,
          totalUnits: pkg.totalUnits,
          items: pkg.items,
          breakdown: pkg.breakdown,
          myPurchaseCount: userOrderCounts.get(pkg.id) ?? 0,
        })),
      });
    } catch (err) {
      return res.status(500).json({
        configured: true,
        items: [],
        message: err instanceof Error ? err.message : 'Gagal memuat paket reseller.',
      });
    }
  });

  // ===========================================================================
  // 2. Customer Reseller Application & Single-Account Package Registration
  // ===========================================================================
  app.get('/api/reseller-packages/my-status', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    try {
      const [apps, pkgOrders, pkgPayments] = await Promise.all([
        db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.userId, user.id))
          .orderBy(desc(partnerApplications.createdAt)),
        db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.userId, user.id))
          .orderBy(desc(resellerPackageOrders.createdAt)),
        db
          .select()
          .from(resellerPackagePayments)
          .where(eq(resellerPackagePayments.userId, user.id))
          .orderBy(desc(resellerPackagePayments.createdAt)),
      ]);

      const appIds = apps.map((a) => a.id);
      const historyRows =
        appIds.length > 0
          ? await db
              .select()
              .from(partnerApprovalHistory)
              .where(inArray(partnerApprovalHistory.applicationId, appIds))
              .orderBy(asc(partnerApprovalHistory.createdAt))
          : [];

      const historyByApp = new Map<string, typeof historyRows>();
      for (const h of historyRows) {
        const list = historyByApp.get(h.applicationId) ?? [];
        list.push(h);
        historyByApp.set(h.applicationId, list);
      }

      const paymentsByOrder = new Map<string, (typeof pkgPayments)[number]>();
      for (const p of pkgPayments) {
        if (!paymentsByOrder.has(p.packageOrderId)) {
          paymentsByOrder.set(p.packageOrderId, p);
        }
      }

      const latestApp = apps[0] ?? null;
      const latestOrder = pkgOrders[0] ?? null;

      const lifecycleStatus = derivePartnershipLifecycleStatus({
        roleCode: user.roleCode,
        verificationStatus: user.partnerProfile?.verificationStatus ?? null,
        applicationStatus: latestApp?.reviewStatus ?? null,
        paymentStatus: latestOrder?.paymentStatus ?? null,
        packageTotalAmount: latestOrder?.totalAmountSnapshot ?? null,
      });

      return res.json({
        ok: true,
        memberId: user.memberId,
        roleCode: user.roleCode,
        lifecycleStatus,
        applications: apps.map((a) => ({
          ...a,
          history: historyByApp.get(a.id) ?? [],
        })),
        packageOrders: pkgOrders.map((o) => ({
          ...o,
          items: safeJsonParse<ResellerPackageItemInput[]>(o.itemsSnapshotJson, []),
          shippingAddress: safeJsonParse<Record<string, unknown> | null>(o.shippingAddressJson, null),
          payment: paymentsByOrder.get(o.id) ?? null,
        })),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat status pendaftaran reseller.',
      });
    }
  });

  app.post(
    '/api/reseller/register-application',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;

      if (isAdminRole(user.roleCode)) {
        return res.status(403).json({
          ok: false,
          message: 'Akun administrator tidak dapat mendaftar sebagai reseller menggunakan akun staf.',
        });
      }

      const packageId = String(req.body?.packageId ?? '').trim();
      const companyOrStoreName = String(req.body?.companyOrStoreName ?? '').trim();
      const applicantName = String(req.body?.applicantName ?? user.fullName ?? '').trim();
      const phoneWhatsapp = String(req.body?.phoneWhatsapp ?? user.phoneWhatsapp ?? '').trim();
      const cityProvince = String(req.body?.cityProvince ?? '').trim();
      const district = String(req.body?.district ?? '').trim() || null;
      const streetAddress = String(req.body?.streetAddress ?? '').trim();
      const postalCode = String(req.body?.postalCode ?? '').trim() || null;
      const businessSummary = String(req.body?.businessSummary ?? '').trim();
      const paymentMethod = String(req.body?.paymentMethod ?? 'bank_transfer').trim() || 'bank_transfer';
      const acceptedTerms = Boolean(req.body?.acceptedTerms);
      const idempotencyKey =
        String(req.body?.idempotencyKey ?? '').trim() ||
        `rslreg-${user.id}-${packageId}-${crypto.randomUUID()}`;

      if (!packageId) {
        return res.status(400).json({ ok: false, message: 'Pilih paket reseller terlebih dahulu.' });
      }
      if (!acceptedTerms) {
        return res.status(400).json({
          ok: false,
          message: 'Anda wajib menyetujui Syarat & Ketentuan Kemitraan Reseller DGOINKS.',
        });
      }
      if (companyOrStoreName.length < 2 || applicantName.length < 2 || phoneWhatsapp.length < 8) {
        return res.status(400).json({
          ok: false,
          message: 'Nama lengkap, nama toko/usaha, dan nomor WhatsApp aktif wajib diisi.',
        });
      }
      if (cityProvince.length < 3 || streetAddress.length < 6) {
        return res.status(400).json({
          ok: false,
          message: 'Kota/provinsi dan alamat lengkap pengiriman paket wajib diisi.',
        });
      }
      if (businessSummary.length < 10) {
        return res.status(400).json({
          ok: false,
          message: 'Isi ringkasan rencana pemasaran / saluran penjualan minimal 10 karakter.',
        });
      }

      try {
        // Idempotent replay check
        const existingOrderRows = await db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.idempotencyKey, idempotencyKey))
          .limit(1);

        if (existingOrderRows.length > 0) {
          const existingOrder = existingOrderRows[0];
          if (existingOrder.userId !== user.id) {
            return res.status(409).json({ ok: false, message: 'Idempotency key conflict.' });
          }
          const payRows = await db
            .select()
            .from(resellerPackagePayments)
            .where(eq(resellerPackagePayments.packageOrderId, existingOrder.id))
            .limit(1);
          return res.status(200).json({
            ok: true,
            idempotentReplay: true,
            order: existingOrder,
            payment: payRows[0] ?? null,
            applicationId: existingOrder.applicationId,
            message: `Pengajuan & pesanan paket ${existingOrder.orderNumber} sudah tercatat.`,
          });
        }

        // Block duplicate pending reseller applications on same account
        const existingPendingApps = await db
          .select()
          .from(partnerApplications)
          .where(
            and(
              eq(partnerApplications.userId, user.id),
              eq(partnerApplications.partnershipTier, 'reseller')
            )
          );
        const hasOpenPending = existingPendingApps.some((a) =>
          ['application_submitted', 'pending_review', 'under_review', 'revision_required'].includes(
            a.reviewStatus
          )
        );
        if (hasOpenPending && user.roleCode === 'customer_member') {
          return res.status(409).json({
            ok: false,
            message:
              'Akun Anda sudah memiliki pengajuan reseller yang sedang diproses. Pantau status pada panel kemitraan Anda.',
          });
        }

        // Load and strictly validate target package
        const purchasable = await loadEnrichedPackages(db, { onlyPurchasable: false });
        const pkg = purchasable.find((p) => p.id === packageId);
        if (!pkg) {
          return res.status(404).json({ ok: false, message: 'Paket reseller tidak ditemukan.' });
        }
        if (!pkg.purchasable || !pkg.breakdown) {
          return res.status(400).json({
            ok: false,
            message:
              pkg.validation.errors[0] ||
              'Paket belum siap dibeli karena HPP, harga, komposisi produk fisik, atau stok gudang belum memenuhi ketentuan.',
          });
        }

        // Enforce maxPurchasesPerUser
        const priorPurchases = await db
          .select({ id: resellerPackageOrders.id, paymentStatus: resellerPackageOrders.paymentStatus })
          .from(resellerPackageOrders)
          .where(
            and(
              eq(resellerPackageOrders.userId, user.id),
              eq(resellerPackageOrders.packageId, pkg.id)
            )
          );
        const countedPurchases = priorPurchases.filter(
          (p) => !['FAILED', 'EXPIRED', 'REFUNDED'].includes(p.paymentStatus)
        ).length;
        if (countedPurchases >= pkg.maxPurchasesPerUser) {
          return res.status(409).json({
            ok: false,
            message: `Anda telah mencapai batas maksimal pembelian (${pkg.maxPurchasesPerUser}x) untuk paket "${pkg.name}".`,
          });
        }

        if (user.roleCode === 'reseller' && !pkg.isRenewable) {
          return res.status(409).json({
            ok: false,
            message:
              'Akun Anda sudah berstatus Reseller aktif. Gunakan menu Beli Stok untuk pengadaan stok tambahan.',
          });
        }

        const sourceWarehouseId = pkg.sourceWarehouseId || 'wh-main-central';
        const srcOwner = await getWarehouseOwnerMeta(db, sourceWarehouseId);
        const nowIso = new Date().toISOString();
        const applicationId = crypto.randomUUID();
        const orderId = crypto.randomUUID();
        const paymentId = crypto.randomUUID();
        const orderNumber = generatePkgOrderNumber();
        const paymentReference = generatePkgPaymentRef();
        const breakdown = pkg.breakdown;
        const isFreePackage = breakdown.totalCheckoutAmount <= 0;
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        const shippingSnapshot = {
          recipientName: applicantName,
          phoneWhatsapp,
          streetLine: streetAddress,
          district,
          cityProvince,
          postalCode,
        };

        await db.transaction(async (tx) => {
          // 1. Verify live stock balance for every physical SKU item first
          for (const item of pkg.items) {
            const vKey = item.variantKey || '__BASE__';
            const balRows = await tx
              .select({ quantityAvailable: inventoryBalances.quantityAvailable })
              .from(inventoryBalances)
              .where(
                and(
                  eq(inventoryBalances.warehouseId, sourceWarehouseId),
                  eq(inventoryBalances.productId, item.productId),
                  eq(inventoryBalances.variantKey, vKey)
                )
              )
              .limit(1);

            const liveAvail = Number(balRows[0]?.quantityAvailable ?? 0);
            if (liveAvail < item.quantity) {
              throw new Error(
                `Stok gudang untuk "${item.productNameSnapshot || item.productId}" tidak mencukupi (tersedia ${liveAvail}, dibutuhkan ${item.quantity}).`
              );
            }
          }

          // 2. Create partner application bound to same userId and same sequential memberId
          await tx.insert(partnerApplications).values({
            id: applicationId,
            userId: user.id,
            applicantMemberId: user.memberId,
            applicantName,
            companyOrStoreName,
            email: user.email,
            phoneWhatsapp,
            cityProvince,
            district,
            partnershipTier: 'reseller',
            businessSummary,
            businessDetailsJson: JSON.stringify({
              shippingAddress: shippingSnapshot,
              packageId: pkg.id,
              packageName: pkg.name,
              orderNumber,
            }),
            acceptedTermsAt: nowIso,
            reviewStatus: 'pending_review',
            packageId: pkg.id,
            packageOrderId: orderId,
          });

          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId,
            fromStatus: null,
            toStatus: 'application_submitted',
            decisionReason: `Pengajuan reseller diajukan dengan paket "${pkg.name}" (${orderNumber}).`,
            actorUserId: user.id,
            actorEmail: user.email,
          });

          // 3. Create immutable itemized snapshot order before child FK records
          await tx.insert(resellerPackageOrders).values({
            id: orderId,
            orderNumber,
            idempotencyKey,
            userId: user.id,
            memberIdSnapshot: user.memberId,
            applicationId,
            packageId: pkg.id,
            sourceWarehouseId,
            packageNameSnapshot: pkg.name,
            packageCodeSnapshot: pkg.code,
            packageTermsSnapshot: pkg.termsText || null,
            itemsSnapshotJson: JSON.stringify(pkg.items),
            packageFeeSnapshot: breakdown.packageFeeAmount,
            productValueSnapshot: breakdown.productValueAmount,
            hppTotalSnapshot: breakdown.hppTotalAmount,
            packagingCostSnapshot: breakdown.packagingCostAmount,
            preparationCostSnapshot: breakdown.preparationCostAmount,
            paymentFeeSnapshot: breakdown.paymentFeeAmount,
            shippingCostSnapshot: breakdown.shippingCostSeparatelyAmount,
            reserveCostSnapshot: breakdown.reserveCostAmount,
            marginSnapshot: breakdown.marginAmount,
            otherFeesSnapshot: breakdown.otherTransactionFeesAmount,
            additionalStockSnapshot: 0,
            totalAmountSnapshot: breakdown.totalCheckoutAmount,
            currency: pkg.currency || 'IDR',
            paymentStatus: isFreePackage ? 'PAID' : 'UNPAID',
            fulfillmentStatus: isFreePackage ? 'READY_FOR_DISPATCH' : 'PENDING_PAYMENT',
            shippingAddressJson: JSON.stringify(shippingSnapshot),
            paidAt: isFreePackage ? nowIso : null,
            createdAt: nowIso,
            updatedAt: nowIso,
          });

          // 4. Reserve stock atomically inside sourceWarehouseId
          for (const item of pkg.items) {
            const vKey = item.variantKey || '__BASE__';
            const snap = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId ?? null,
              warehouseId: sourceWarehouseId,
              availableDelta: -item.quantity,
              reservedDelta: item.quantity,
            });

            await tx.insert(resellerPackageStockReservations).values({
              id: crypto.randomUUID(),
              packageOrderId: orderId,
              warehouseId: sourceWarehouseId,
              productId: item.productId,
              variantId: item.variantId ?? null,
              variantKey: vKey,
              quantityReserved: item.quantity,
              status: 'active',
            });

            await tx.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId: item.productId,
              variantId: item.variantId ?? null,
              warehouseId: sourceWarehouseId,
              movementType: 'adjustment_decrease',
              quantityDelta: -item.quantity,
              quantityBefore: snap.beforeAvailable,
              quantityAfter: snap.afterAvailable,
              referenceType: 'reseller_package_order',
              referenceId: orderId,
              stockOwnerType: srcOwner.stockOwnerType,
              stockOwnerPartnerId: srcOwner.stockOwnerPartnerId,
              reason: `Reservasi stok paket kemitraan ${orderNumber} (${pkg.name})`,
              actorUserId: user.id,
            });
          }

          // 5. Create payment ledger entry
          await tx.insert(resellerPackagePayments).values({
            id: paymentId,
            packageOrderId: orderId,
            userId: user.id,
            paymentReference,
            paymentMethod,
            providerKey: paymentMethod === 'virtual_account' ? 'va_manual_or_webhook' : 'manual_transfer',
            amountExpected: breakdown.totalCheckoutAmount,
            amountPaid: isFreePackage ? breakdown.totalCheckoutAmount : 0,
            currency: pkg.currency || 'IDR',
            status: isFreePackage ? 'PAID' : 'UNPAID',
            expiresAt,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        });

        await writeAuditLog(
          db,
          user.id,
          'reseller_package_registration_submitted',
          'reseller_package_orders',
          orderId,
          {
            orderNumber,
            memberId: user.memberId,
            packageId: pkg.id,
            packageName: pkg.name,
            totalAmount: breakdown.totalCheckoutAmount,
            applicationId,
          }
        );

        await emitAdminNotification(db, {
          category: 'partner_application',
          title: `Pengajuan Reseller + Paket (${orderNumber})`,
          message: `${applicantName} (${user.memberId}) mengajukan kemitraan Reseller dengan paket ${pkg.name} senilai ${pkg.currency} ${breakdown.totalCheckoutAmount.toLocaleString('id-ID')}.`,
          severity: 'info',
          targetEntity: 'reseller_package_orders',
          targetId: orderId,
          createdByUserId: user.id,
        });

        await createAndQueueBusinessNotification(db, {
          recipientUserId: user.id,
          category: 'partner',
          messageGroup: 'transactional',
          notificationType: 'reseller_application_submitted',
          title: `Pengajuan Reseller ${orderNumber} Diterima`,
          message: `Pengajuan reseller Anda (${user.memberId}) untuk paket "${pkg.name}" telah tercatat. Selesaikan pembayaran paket sesuai rincian tagihan untuk proses verifikasi admin.`,
          relatedEntityType: 'reseller_package_orders',
          relatedRecordId: orderId,
          priority: 'high',
        });

        const [createdOrder, createdPay] = await Promise.all([
          db.select().from(resellerPackageOrders).where(eq(resellerPackageOrders.id, orderId)).limit(1),
          db.select().from(resellerPackagePayments).where(eq(resellerPackagePayments.id, paymentId)).limit(1),
        ]);

        return res.status(201).json({
          ok: true,
          applicationId,
          order: createdOrder[0],
          payment: createdPay[0],
          message: `Pengajuan reseller dan pesanan paket ${orderNumber} berhasil dibuat pada akun ${user.memberId}.`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memproses pendaftaran reseller.';
        return res.status(/tidak mencukupi|Insufficient available stock/i.test(msg) ? 409 : 500).json({
          ok: false,
          message: msg,
        });
      }
    }
  );

  // Customer initiates payment session OR submits transfer proof (NEVER sets PAID)
  app.post(
    '/api/reseller-packages/orders/:id/initiate-payment',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const orderId = String(req.params.id ?? '').trim();
      const paymentMethod = String(req.body?.paymentMethod ?? 'bank_transfer').trim() || 'bank_transfer';

      try {
        const orderRows = await db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.id, orderId))
          .limit(1);
        if (orderRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan paket tidak ditemukan.' });
        }
        const order = orderRows[0];
        if (order.userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }
        if (['PAID', 'REFUNDED'].includes(order.paymentStatus)) {
          return res.status(400).json({
            ok: false,
            message: `Pesanan sudah berstatus ${order.paymentStatus}.`,
          });
        }

        const payRows = await db
          .select()
          .from(resellerPackagePayments)
          .where(eq(resellerPackagePayments.packageOrderId, order.id))
          .limit(1);

        const nowIso = new Date().toISOString();
        const payment = payRows[0];
        if (!payment) {
          return res.status(404).json({ ok: false, message: 'Data tagihan pembayaran tidak ditemukan.' });
        }

        await db.transaction(async (tx) => {
          await tx
            .update(resellerPackagePayments)
            .set({
              paymentMethod,
              status: 'PENDING',
              updatedAt: nowIso,
            })
            .where(eq(resellerPackagePayments.id, payment.id));

          await tx
            .update(resellerPackageOrders)
            .set({
              paymentStatus: 'PENDING',
              updatedAt: nowIso,
            })
            .where(eq(resellerPackageOrders.id, order.id));
        });

        const refreshed = await db
          .select()
          .from(resellerPackagePayments)
          .where(eq(resellerPackagePayments.id, payment.id))
          .limit(1);

        return res.json({
          ok: true,
          payment: refreshed[0],
          message: `Instruksi pembayaran ${payment.paymentReference} siap. Pembayaran akan aktif setelah verifikasi resmi.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memulai pembayaran paket.',
        });
      }
    }
  );

  app.post(
    '/api/reseller-packages/orders/:id/payment-proof',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const orderId = String(req.params.id ?? '').trim();
      const proofReference = String(req.body?.proofReference ?? '').trim();
      const proofImageUrl = String(req.body?.proofImageUrl ?? '').trim() || null;
      const notes = String(req.body?.notes ?? '').trim() || null;

      if (proofReference.length < 3) {
        return res.status(400).json({
          ok: false,
          message: 'Masukkan nomor referensi / catatan bukti transfer minimal 3 karakter.',
        });
      }

      if (proofImageUrl && !/^(https?:\/\/|\/)/i.test(proofImageUrl)) {
        return res.status(400).json({
          ok: false,
          message: 'URL bukti gambar harus diawali https://, http://, atau /.',
        });
      }

      try {
        const orderRows = await db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.id, orderId))
          .limit(1);
        if (orderRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan paket tidak ditemukan.' });
        }
        const order = orderRows[0];
        if (order.userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }
        if (order.paymentStatus === 'PAID') {
          return res.status(400).json({ ok: false, message: 'Pembayaran paket ini sudah terverifikasi lunas.' });
        }

        const payRows = await db
          .select()
          .from(resellerPackagePayments)
          .where(eq(resellerPackagePayments.packageOrderId, order.id))
          .limit(1);
        const payment = payRows[0];
        if (!payment) {
          return res.status(404).json({ ok: false, message: 'Tagihan paket tidak ditemukan.' });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx
            .update(resellerPackagePayments)
            .set({
              proofReference,
              proofImageUrl,
              notes: notes ?? payment.notes,
              status: 'PENDING',
              updatedAt: nowIso,
            })
            .where(eq(resellerPackagePayments.id, payment.id));

          await tx
            .update(resellerPackageOrders)
            .set({
              paymentStatus: 'PENDING',
              updatedAt: nowIso,
            })
            .where(eq(resellerPackageOrders.id, order.id));
        });

        await writeAuditLog(
          db,
          user.id,
          'reseller_package_payment_proof_submitted',
          'reseller_package_payments',
          payment.id,
          { orderNumber: order.orderNumber, proofReference }
        );

        await emitAdminNotification(db, {
          category: 'partner_application',
          title: `Bukti Pembayaran Paket Dikirim (${order.orderNumber})`,
          message: `${user.fullName} (${user.memberId}) mengirim referensi pembayaran ${proofReference} untuk paket ${order.packageNameSnapshot}.`,
          severity: 'info',
          targetEntity: 'reseller_package_payments',
          targetId: payment.id,
          createdByUserId: user.id,
        });

        return res.json({
          ok: true,
          message: `Bukti pembayaran ${proofReference} berhasil dikirim dan menunggu verifikasi Finance / Admin.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengirim bukti pembayaran paket.',
        });
      }
    }
  );

  // ===========================================================================
  // 3. Payment Gateway Webhook (Strict HMAC / Secret Verification + Idempotency)
  // ===========================================================================
  app.post('/api/payments/reseller-package/webhook', async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) return res.status(503).json({ ok: false, message: 'Database unavailable.' });

    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET?.trim() || '';
    if (!webhookSecret) {
      return res.status(503).json({
        ok: false,
        message: 'PAYMENT_WEBHOOK_SECRET is not configured on the server.',
      });
    }

    const rawBodyStr = JSON.stringify(req.body ?? {});
    const providedSig = String(
      req.headers['x-payment-signature'] ?? req.headers['x-webhook-signature'] ?? ''
    ).trim();
    const providedHeaderSecret = String(req.headers['x-webhook-secret'] ?? '').trim();

    let signatureVerified = false;
    if (providedSig) {
      const expectedHmac = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBodyStr)
        .digest('hex');
      const cleanProvided = providedSig.replace(/^sha256=/i, '');
      const a = Buffer.from(cleanProvided, 'utf8');
      const b = Buffer.from(expectedHmac, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        signatureVerified = true;
      }
    } else if (providedHeaderSecret) {
      const a = Buffer.from(providedHeaderSecret, 'utf8');
      const b = Buffer.from(webhookSecret, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        signatureVerified = true;
      }
    }

    const externalEventId = String(
      req.body?.eventId ?? req.body?.externalTransactionId ?? req.body?.id ?? ''
    ).trim();
    const payloadHash = crypto.createHash('sha256').update(rawBodyStr).digest('hex');

    if (!signatureVerified) {
      await db
        .insert(webhookEvents)
        .values({
          id: crypto.randomUUID(),
          provider: 'reseller_package_payment',
          externalEventId: externalEventId || `rejected-${payloadHash.slice(0, 16)}`,
          signatureVerified: false,
          payloadHash,
          processingStatus: 'rejected_signature',
          rawSummaryJson: JSON.stringify({
            orderNumber: req.body?.orderNumber ?? null,
            status: req.body?.status ?? null,
          }),
        })
        .onConflictDoNothing();

      return res.status(401).json({
        ok: false,
        message: 'Invalid or missing payment webhook signature.',
      });
    }

    const paymentReference = String(req.body?.paymentReference ?? '').trim();
    const orderNumber = String(req.body?.orderNumber ?? '').trim();
    const nextStatusRaw = String(req.body?.status ?? '').trim().toUpperCase();
    const amountPaid =
      req.body?.amountPaid !== undefined ? Math.round(Number(req.body.amountPaid)) : undefined;

    if (!PACKAGE_PAYMENT_STATUSES.includes(nextStatusRaw as PackagePaymentStatus)) {
      return res.status(400).json({ ok: false, message: 'Invalid payment webhook status.' });
    }

    if (externalEventId) {
      const existingEvt = await db
        .select()
        .from(webhookEvents)
        .where(
          and(
            eq(webhookEvents.provider, 'reseller_package_payment'),
            eq(webhookEvents.externalEventId, externalEventId)
          )
        )
        .limit(1);
      if (existingEvt.length > 0 && existingEvt[0].processingStatus === 'processed') {
        return res.json({
          ok: true,
          idempotentReplay: true,
          message: 'Webhook event already processed.',
        });
      }
    }

    try {
      const payRows = paymentReference
        ? await db
            .select()
            .from(resellerPackagePayments)
            .where(eq(resellerPackagePayments.paymentReference, paymentReference))
            .limit(1)
        : orderNumber
          ? await db
              .select({
                id: resellerPackagePayments.id,
                packageOrderId: resellerPackagePayments.packageOrderId,
              })
              .from(resellerPackagePayments)
              .innerJoin(
                resellerPackageOrders,
                eq(resellerPackagePayments.packageOrderId, resellerPackageOrders.id)
              )
              .where(eq(resellerPackageOrders.orderNumber, orderNumber))
              .limit(1)
          : [];

      if (payRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Matching package payment not found.' });
      }

      const targetPay = payRows[0];
      const result = await applyPackagePaymentTransition({
        db,
        packageOrderId: targetPay.packageOrderId,
        paymentId: targetPay.id,
        nextStatus: nextStatusRaw as PackagePaymentStatus,
        amountPaid,
        externalTransactionId: externalEventId || null,
        providerPayload: req.body,
        actorUserId: null,
        notes: `Verified via payment webhook (${externalEventId || 'signed'})`,
      });

      await db
        .insert(webhookEvents)
        .values({
          id: crypto.randomUUID(),
          provider: 'reseller_package_payment',
          externalEventId: externalEventId || `${targetPay.id}-${nextStatusRaw}-${Date.now()}`,
          signatureVerified: true,
          payloadHash,
          processingStatus: result.ok ? 'processed' : 'rejected_replay',
          relatedMessageId: targetPay.id,
          rawSummaryJson: JSON.stringify({
            status: nextStatusRaw,
            amountPaid: amountPaid ?? null,
          }),
        })
        .onConflictDoNothing();

      return res.status(result.status).json({
        ok: result.ok,
        idempotentReplay: result.idempotentReplay,
        message: result.message,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Webhook processing failed.',
      });
    }
  });

  // ===========================================================================
  // 4. Reseller Workspace Endpoints: My Package & Confirm Receipt + Sales Report
  // ===========================================================================
  app.get('/api/reseller/my-package', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    try {
      const [orderRows, payRows, whRows] = await Promise.all([
        db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.userId, user.id))
          .orderBy(desc(resellerPackageOrders.createdAt)),
        db
          .select()
          .from(resellerPackagePayments)
          .where(eq(resellerPackagePayments.userId, user.id))
          .orderBy(desc(resellerPackagePayments.createdAt)),
        db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses),
      ]);

      const whMap = new Map(whRows.map((w) => [w.id, w.name]));
      const payByOrder = new Map<string, (typeof payRows)[number]>();
      for (const p of payRows) {
        if (!payByOrder.has(p.packageOrderId)) payByOrder.set(p.packageOrderId, p);
      }

      const items = orderRows.map((o) => ({
        ...o,
        sourceWarehouseName: whMap.get(o.sourceWarehouseId) ?? o.sourceWarehouseId,
        targetResellerWarehouseName: o.targetResellerWarehouseId
          ? whMap.get(o.targetResellerWarehouseId) ?? o.targetResellerWarehouseId
          : null,
        items: safeJsonParse<ResellerPackageItemInput[]>(o.itemsSnapshotJson, []),
        shippingAddress: safeJsonParse<Record<string, unknown> | null>(o.shippingAddressJson, null),
        payment: payByOrder.get(o.id) ?? null,
      }));

      return res.json({
        ok: true,
        activePackage: {
          packageId: user.partnerProfile?.activePackageId ?? items[0]?.packageId ?? null,
          packageOrderId: user.partnerProfile?.activePackageOrderId ?? items[0]?.id ?? null,
          packageName:
            user.partnerProfile?.packageNameSnapshot ?? items[0]?.packageNameSnapshot ?? null,
          packageExpiresAt: user.partnerProfile?.packageExpiresAt ?? null,
        },
        orders: items,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat informasi paket reseller.',
      });
    }
  });

  app.post(
    '/api/reseller/my-package/:orderId/confirm-receipt',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const orderId = String(req.params.orderId ?? '').trim();

      if (
        !user.partnerProfile ||
        user.partnerProfile.partnerTier !== 'reseller' ||
        user.partnerProfile.verificationStatus !== 'approved'
      ) {
        return res.status(403).json({
          ok: false,
          message:
            'Hanya Reseller aktif yang telah disetujui administrator dapat mengonfirmasi penerimaan paket ke inventaris Own Stock.',
        });
      }

      try {
        const rows = await db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.id, orderId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan paket tidak ditemukan.' });
        }
        const order = rows[0];
        if (order.userId !== user.id) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak berwenang mengonfirmasi penerimaan paket milik akun lain.',
          });
        }
        if (order.fulfillmentStatus === 'RECEIVED') {
          return res.json({
            ok: true,
            idempotentReplay: true,
            message: `Penerimaan paket ${order.orderNumber} sudah dikonfirmasi sebelumnya.`,
          });
        }
        if (order.paymentStatus !== 'PAID') {
          return res.status(400).json({
            ok: false,
            message: 'Pembayaran paket harus terverifikasi PAID sebelum penerimaan dapat dikonfirmasi.',
          });
        }
        if (order.fulfillmentStatus !== 'DISPATCHED') {
          return res.status(400).json({
            ok: false,
            message: 'Paket harus dikirim oleh admin/gudang terlebih dahulu sebelum konfirmasi terima.',
          });
        }

        const wh = await ensureResellerWarehouse(db, {
          id: user.partnerProfile.id,
          partnerCode: user.partnerProfile.partnerCode,
          businessName: user.partnerProfile.businessName,
          contactPerson: user.partnerProfile.contactPerson,
          phoneWhatsapp: user.partnerProfile.phoneWhatsapp,
          cityProvince: user.partnerProfile.cityProvince,
          publicAddress: user.partnerProfile.publicAddress,
        });

        const pkgItems = safeJsonParse<ResellerPackageItemInput[]>(order.itemsSnapshotJson, []);
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          for (const item of pkgItems) {
            if (!item.productId || !Number.isInteger(item.quantity) || item.quantity <= 0) continue;
            const snap = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId ?? null,
              warehouseId: wh.id,
              availableDelta: item.quantity,
            });
            await tx.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId: item.productId,
              variantId: item.variantId ?? null,
              warehouseId: wh.id,
              movementType: 'purchase_receipt',
              quantityDelta: item.quantity,
              quantityBefore: snap.beforeAvailable,
              quantityAfter: snap.afterAvailable,
              referenceType: 'reseller_package_order',
              referenceId: order.id,
              stockOwnerType: 'reseller',
              stockOwnerPartnerId: user.partnerProfile!.id,
              reason: `Penerimaan paket kemitraan ${order.orderNumber} (${order.packageNameSnapshot}) dikonfirmasi reseller`,
              actorUserId: user.id,
            });
          }

          await tx
            .update(resellerPackageOrders)
            .set({
              targetResellerWarehouseId: wh.id,
              fulfillmentStatus: 'RECEIVED',
              receivedAt: nowIso,
              receiptConfirmedByUserId: user.id,
              updatedAt: nowIso,
            })
            .where(eq(resellerPackageOrders.id, order.id));

          await tx
            .update(partnerProfiles)
            .set({
              activePackageId: order.packageId,
              activePackageOrderId: order.id,
              packageNameSnapshot: order.packageNameSnapshot,
              updatedAt: nowIso,
            })
            .where(eq(partnerProfiles.id, user.partnerProfile!.id));
        });

        await writeAuditLog(
          db,
          user.id,
          'reseller_package_receipt_confirmed',
          'reseller_package_orders',
          order.id,
          {
            orderNumber: order.orderNumber,
            targetResellerWarehouseId: wh.id,
            itemsCredited: pkgItems.length,
          }
        );

        return res.json({
          ok: true,
          message: `Penerimaan paket ${order.orderNumber} dikonfirmasi. Produk fisik resmi masuk ke inventaris Own Stock Anda.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengonfirmasi penerimaan paket.',
        });
      }
    }
  );

  // ===========================================================================
  // 5. Enterprise Admin Package Management CRUD, Payments, Dispatch & Reports
  // ===========================================================================
  app.get(
    '/api/enterprise/reseller-packages',
    requireEnterprisePermission('reseller_packages', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [packages, warehouseList, productList, variantList, rulesRes] = await Promise.all([
          loadEnrichedPackages(db, { onlyPurchasable: false }),
          db
            .select({
              id: warehouses.id,
              code: warehouses.code,
              name: warehouses.name,
              warehouseType: warehouses.warehouseType,
              cityProvince: warehouses.cityProvince,
            })
            .from(warehouses)
            .where(eq(warehouses.status, 'active'))
            .orderBy(asc(warehouses.name)),
          db
            .select({
              id: products.id,
              sku: products.sku,
              name: products.name,
              priceAmount: products.priceAmount,
              status: products.status,
              unitLabel: products.unitLabel,
            })
            .from(products)
            .where(eq(products.status, 'active'))
            .orderBy(asc(products.name)),
          db
            .select({
              id: productVariants.id,
              productId: productVariants.productId,
              sku: productVariants.sku,
              variantName: productVariants.variantName,
            })
            .from(productVariants)
            .where(eq(productVariants.status, 'active')),
          db.select().from(inventoryBalances),
        ]);

        const stockMap = new Map<string, number>();
        for (const b of rulesRes) {
          stockMap.set(`${b.warehouseId}::${b.productId}::${b.variantKey}`, b.quantityAvailable);
        }

        return res.json({
          ok: true,
          packages,
          warehouses: warehouseList.filter((w) => ['main', 'dgoinks_hub', 'distributor'].includes(w.warehouseType)),
          products: productList,
          variants: variantList,
          stockIndex: Object.fromEntries(stockMap.entries()),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat modul Manajemen Paket Reseller.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/reseller-packages',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('reseller_packages', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;

      const name = String(req.body?.name ?? '').trim();
      const rawCode = String(req.body?.code ?? name);
      const code = normalizePkgCode(rawCode) || `PKG_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const description = String(req.body?.description ?? '').trim() || null;
      const imageUrl = String(req.body?.imageUrl ?? '').trim() || null;
      const isActive = Boolean(req.body?.isActive);
      const isPublished = Boolean(req.body?.isPublished);
      const isMandatory = req.body?.isMandatory !== undefined ? Boolean(req.body.isMandatory) : true;
      const maxPurchasesPerUser = Math.max(1, Math.floor(Number(req.body?.maxPurchasesPerUser ?? 1) || 1));
      const shippingRule = String(req.body?.shippingRule ?? 'flat_configured').trim() || 'flat_configured';
      const isRenewable = Boolean(req.body?.isRenewable);
      const validityDays = parseIntOrNull(req.body?.validityDays);
      const sourceWarehouseId = String(req.body?.sourceWarehouseId ?? 'wh-main-central').trim() || null;
      const hppTotalAmount = parseIntOrNull(req.body?.hppTotalAmount);
      const packagingCostAmount = parseIntOrZero(req.body?.packagingCostAmount);
      const preparationCostAmount = parseIntOrZero(req.body?.preparationCostAmount);
      const paymentFeeAmount = parseIntOrZero(req.body?.paymentFeeAmount);
      const shippingCostAmount = parseIntOrZero(req.body?.shippingCostAmount);
      const reserveCostAmount = parseIntOrZero(req.body?.reserveCostAmount);
      const marginAmount = parseIntOrZero(req.body?.marginAmount);
      const packagePriceAmount = parseIntOrNull(req.body?.packagePriceAmount);
      const benefitsText = String(req.body?.benefitsText ?? '').trim() || null;
      const termsText = String(req.body?.termsText ?? '').trim() || null;
      const sortOrder = parseIntOrZero(req.body?.sortOrder);
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (imageUrl && !/^(https?:\/\/|\/)/i.test(imageUrl)) {
        return res.status(400).json({ ok: false, message: 'URL gambar harus diawali https://, http://, atau /.' });
      }

      try {
        // Hydrate product stock for validation
        const whId = sourceWarehouseId || 'wh-main-central';
        const [prodRows, varRows, balRows] = await Promise.all([
          db.select().from(products),
          db.select().from(productVariants),
          db.select().from(inventoryBalances).where(eq(inventoryBalances.warehouseId, whId)),
        ]);
        const prodMap = new Map(prodRows.map((p) => [p.id, p]));
        const varMap = new Map(varRows.map((v) => [v.id, v]));
        const availMap = new Map(balRows.map((b) => [`${b.productId}::${b.variantKey}`, b.quantityAvailable]));

        const preparedItems: ResellerPackageItemInput[] = rawItems.map(
          (it: { productId?: unknown; variantId?: unknown; quantity?: unknown; unitHppSnapshot?: unknown }) => {
            const productId = String(it.productId ?? '').trim();
            const variantId = it.variantId ? String(it.variantId).trim() : null;
            const variantKey = variantId || '__BASE__';
            const prod = prodMap.get(productId);
            const variant = variantId ? varMap.get(variantId) : null;
            return {
              productId,
              variantId,
              variantKey,
              quantity: Math.floor(Number(it.quantity ?? 0)),
              productNameSnapshot: prod?.name ?? productId,
              variantNameSnapshot: variant?.variantName ?? null,
              skuSnapshot: variant?.sku ?? prod?.sku ?? null,
              unitHppSnapshot: parseIntOrNull(it.unitHppSnapshot),
              unitRetailPriceSnapshot: prod?.priceAmount ?? null,
              availableStock: availMap.get(`${productId}::${variantKey}`) ?? 0,
            };
          }
        );

        const validation = validateResellerPackageDraft({
          code,
          name,
          description,
          imageUrl,
          isActive,
          isPublished,
          isMandatory,
          maxPurchasesPerUser,
          shippingRule,
          isRenewable,
          validityDays: Number.isNaN(validityDays) ? null : validityDays,
          sourceWarehouseId,
          benefitsText,
          termsText,
          hppTotalAmount: Number.isNaN(hppTotalAmount) ? null : hppTotalAmount,
          packagingCostAmount,
          preparationCostAmount,
          paymentFeeAmount,
          shippingCostAmount,
          reserveCostAmount,
          marginAmount,
          packagePriceAmount: Number.isNaN(packagePriceAmount) ? null : packagePriceAmount,
          items: preparedItems,
        });

        // Strict validation: Always require valid HPP pricing, SKU composition, and stock availability when creating active/published packages, OR enforce structural rules
        if (!validation.valid) {
          return res.status(400).json({
            ok: false,
            message: validation.errors[0],
            errors: validation.errors,
          });
        }

        const pkgId = crypto.randomUUID();
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          await tx.insert(resellerPackages).values({
            id: pkgId,
            code,
            name,
            description,
            imageUrl,
            isActive,
            isPublished,
            isMandatory,
            maxPurchasesPerUser,
            shippingRule,
            isRenewable,
            validityDays: Number.isNaN(validityDays) ? null : validityDays,
            sourceWarehouseId,
            hppTotalAmount: validation.breakdown?.hppTotalAmount ?? hppTotalAmount,
            packagingCostAmount,
            preparationCostAmount,
            paymentFeeAmount,
            shippingCostAmount,
            reserveCostAmount,
            marginAmount: validation.breakdown?.marginAmount ?? marginAmount,
            packagePriceAmount: validation.breakdown?.totalCheckoutAmount ?? packagePriceAmount,
            currency: 'IDR',
            benefitsText,
            termsText,
            sortOrder,
            createdByUserId: actor.id,
            updatedByUserId: actor.id,
            createdAt: nowIso,
            updatedAt: nowIso,
          });

          for (const it of preparedItems) {
            await tx.insert(resellerPackageItems).values({
              id: crypto.randomUUID(),
              packageId: pkgId,
              productId: it.productId,
              variantId: it.variantId ?? null,
              variantKey: it.variantKey || '__BASE__',
              quantity: it.quantity,
              productNameSnapshot: it.productNameSnapshot ?? null,
              variantNameSnapshot: it.variantNameSnapshot ?? null,
              skuSnapshot: it.skuSnapshot ?? null,
              unitHppSnapshot: it.unitHppSnapshot ?? null,
              unitRetailPriceSnapshot: it.unitRetailPriceSnapshot ?? null,
            });
          }
        });

        await writeAuditLog(db, actor.id, 'reseller_package_created', 'reseller_packages', pkgId, {
          code,
          name,
          isActive,
          isPublished,
          hppTotalAmount,
          packagePriceAmount,
          itemsCount: preparedItems.length,
        });

        return res.status(201).json({
          ok: true,
          id: pkgId,
          message: `Paket reseller "${name}" berhasil disimpan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat paket reseller.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/reseller-packages/:id',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('reseller_packages', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const pkgId = String(req.params.id ?? '').trim();

      try {
        const existingRows = await db
          .select()
          .from(resellerPackages)
          .where(eq(resellerPackages.id, pkgId))
          .limit(1);
        if (existingRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Paket reseller tidak ditemukan.' });
        }
        const existing = existingRows[0];
        const existingItems = await db
          .select()
          .from(resellerPackageItems)
          .where(eq(resellerPackageItems.packageId, pkgId));

        const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
        const code =
          req.body?.code !== undefined
            ? normalizePkgCode(String(req.body.code)) || existing.code
            : existing.code;
        const description =
          req.body?.description !== undefined
            ? String(req.body.description ?? '').trim() || null
            : existing.description;
        const imageUrl =
          req.body?.imageUrl !== undefined
            ? String(req.body.imageUrl ?? '').trim() || null
            : existing.imageUrl;
        const isActive =
          req.body?.isActive !== undefined ? Boolean(req.body.isActive) : Boolean(existing.isActive);
        const isPublished =
          req.body?.isPublished !== undefined
            ? Boolean(req.body.isPublished)
            : Boolean(existing.isPublished);
        const isMandatory =
          req.body?.isMandatory !== undefined
            ? Boolean(req.body.isMandatory)
            : Boolean(existing.isMandatory);
        const maxPurchasesPerUser =
          req.body?.maxPurchasesPerUser !== undefined
            ? Math.max(1, Math.floor(Number(req.body.maxPurchasesPerUser) || 1))
            : existing.maxPurchasesPerUser;
        const shippingRule =
          req.body?.shippingRule !== undefined
            ? String(req.body.shippingRule).trim() || 'flat_configured'
            : existing.shippingRule;
        const isRenewable =
          req.body?.isRenewable !== undefined
            ? Boolean(req.body.isRenewable)
            : Boolean(existing.isRenewable);
        const validityDays =
          req.body?.validityDays !== undefined
            ? parseIntOrNull(req.body.validityDays)
            : existing.validityDays;
        const sourceWarehouseId =
          req.body?.sourceWarehouseId !== undefined
            ? String(req.body.sourceWarehouseId ?? '').trim() || null
            : existing.sourceWarehouseId;
        const hppTotalAmount =
          req.body?.hppTotalAmount !== undefined
            ? parseIntOrNull(req.body.hppTotalAmount)
            : existing.hppTotalAmount;
        const packagingCostAmount =
          req.body?.packagingCostAmount !== undefined
            ? parseIntOrZero(req.body.packagingCostAmount)
            : existing.packagingCostAmount;
        const preparationCostAmount =
          req.body?.preparationCostAmount !== undefined
            ? parseIntOrZero(req.body.preparationCostAmount)
            : existing.preparationCostAmount;
        const paymentFeeAmount =
          req.body?.paymentFeeAmount !== undefined
            ? parseIntOrZero(req.body.paymentFeeAmount)
            : existing.paymentFeeAmount;
        const shippingCostAmount =
          req.body?.shippingCostAmount !== undefined
            ? parseIntOrZero(req.body.shippingCostAmount)
            : existing.shippingCostAmount;
        const reserveCostAmount =
          req.body?.reserveCostAmount !== undefined
            ? parseIntOrZero(req.body.reserveCostAmount)
            : existing.reserveCostAmount;
        const marginAmount =
          req.body?.marginAmount !== undefined
            ? parseIntOrZero(req.body.marginAmount)
            : existing.marginAmount;
        const packagePriceAmount =
          req.body?.packagePriceAmount !== undefined
            ? parseIntOrNull(req.body.packagePriceAmount)
            : existing.packagePriceAmount;
        const benefitsText =
          req.body?.benefitsText !== undefined
            ? String(req.body.benefitsText ?? '').trim() || null
            : existing.benefitsText;
        const termsText =
          req.body?.termsText !== undefined
            ? String(req.body.termsText ?? '').trim() || null
            : existing.termsText;
        const sortOrder =
          req.body?.sortOrder !== undefined ? parseIntOrZero(req.body.sortOrder) : existing.sortOrder;

        if (imageUrl && !/^(https?:\/\/|\/)/i.test(imageUrl)) {
          return res.status(400).json({ ok: false, message: 'URL gambar harus diawali https://, http://, atau /.' });
        }

        const whId = sourceWarehouseId || 'wh-main-central';
        const [prodRows, varRows, balRows] = await Promise.all([
          db.select().from(products),
          db.select().from(productVariants),
          db.select().from(inventoryBalances).where(eq(inventoryBalances.warehouseId, whId)),
        ]);
        const prodMap = new Map(prodRows.map((p) => [p.id, p]));
        const varMap = new Map(varRows.map((v) => [v.id, v]));
        const availMap = new Map(balRows.map((b) => [`${b.productId}::${b.variantKey}`, b.quantityAvailable]));

        const sourceItemsInput = Array.isArray(req.body?.items)
          ? req.body.items
          : existingItems.map((it) => ({
              productId: it.productId,
              variantId: it.variantId,
              quantity: it.quantity,
              unitHppSnapshot: it.unitHppSnapshot,
            }));

        const preparedItems: ResellerPackageItemInput[] = sourceItemsInput.map(
          (it: { productId?: unknown; variantId?: unknown; quantity?: unknown; unitHppSnapshot?: unknown }) => {
            const productId = String(it.productId ?? '').trim();
            const variantId = it.variantId ? String(it.variantId).trim() : null;
            const variantKey = variantId || '__BASE__';
            const prod = prodMap.get(productId);
            const variant = variantId ? varMap.get(variantId) : null;
            return {
              productId,
              variantId,
              variantKey,
              quantity: Math.floor(Number(it.quantity ?? 0)),
              productNameSnapshot: prod?.name ?? productId,
              variantNameSnapshot: variant?.variantName ?? null,
              skuSnapshot: variant?.sku ?? prod?.sku ?? null,
              unitHppSnapshot: parseIntOrNull(it.unitHppSnapshot),
              unitRetailPriceSnapshot: prod?.priceAmount ?? null,
              availableStock: availMap.get(`${productId}::${variantKey}`) ?? 0,
            };
          }
        );

        const validation = validateResellerPackageDraft({
          code,
          name,
          description,
          imageUrl,
          isActive,
          isPublished,
          isMandatory,
          maxPurchasesPerUser,
          shippingRule,
          isRenewable,
          validityDays: Number.isNaN(validityDays) ? null : validityDays,
          sourceWarehouseId,
          benefitsText,
          termsText,
          hppTotalAmount: Number.isNaN(hppTotalAmount) ? null : hppTotalAmount,
          packagingCostAmount,
          preparationCostAmount,
          paymentFeeAmount,
          shippingCostAmount,
          reserveCostAmount,
          marginAmount,
          packagePriceAmount: Number.isNaN(packagePriceAmount) ? null : packagePriceAmount,
          items: preparedItems,
        });

        // Allow saving inactive/unpublished metadata-only drafts while prohibiting activation/publishing without valid HPP, SKU items, & stock
        if ((isActive || isPublished) && !validation.valid) {
          return res.status(400).json({
            ok: false,
            message: validation.errors[0],
            errors: validation.errors,
          });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx
            .update(resellerPackages)
            .set({
              code,
              name,
              description,
              imageUrl,
              isActive,
              isPublished,
              isMandatory,
              maxPurchasesPerUser,
              shippingRule,
              isRenewable,
              validityDays: Number.isNaN(validityDays) ? null : validityDays,
              sourceWarehouseId,
              hppTotalAmount: Number.isNaN(hppTotalAmount) ? null : hppTotalAmount,
              packagingCostAmount,
              preparationCostAmount,
              paymentFeeAmount,
              shippingCostAmount,
              reserveCostAmount,
              marginAmount: validation.breakdown?.marginAmount ?? marginAmount,
              packagePriceAmount: Number.isNaN(packagePriceAmount) ? null : packagePriceAmount,
              benefitsText,
              termsText,
              sortOrder,
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            })
            .where(eq(resellerPackages.id, pkgId));

          if (Array.isArray(req.body?.items)) {
            await tx.delete(resellerPackageItems).where(eq(resellerPackageItems.packageId, pkgId));
            for (const it of preparedItems) {
              await tx.insert(resellerPackageItems).values({
                id: crypto.randomUUID(),
                packageId: pkgId,
                productId: it.productId,
                variantId: it.variantId ?? null,
                variantKey: it.variantKey || '__BASE__',
                quantity: it.quantity,
                productNameSnapshot: it.productNameSnapshot ?? null,
                variantNameSnapshot: it.variantNameSnapshot ?? null,
                skuSnapshot: it.skuSnapshot ?? null,
                unitHppSnapshot: it.unitHppSnapshot ?? null,
                unitRetailPriceSnapshot: it.unitRetailPriceSnapshot ?? null,
              });
            }
          }
        });

        await writeAuditLog(db, actor.id, 'reseller_package_updated', 'reseller_packages', pkgId, {
          name,
          isActive,
          isPublished,
          hppTotalAmount,
          packagePriceAmount,
          note: 'Existing order snapshots preserved immutably',
        });

        return res.json({
          ok: true,
          message: `Paket "${name}" berhasil diperbarui (snapshot transaksi lama tetap terjaga).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui paket reseller.',
        });
      }
    }
  );

  app.delete(
    '/api/enterprise/reseller-packages/:id',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('reseller_packages', 'delete'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const pkgId = String(req.params.id ?? '').trim();

      try {
        const linkedOrders = await db
          .select({ total: sql<number>`COUNT(*)` })
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.packageId, pkgId));
        if (Number(linkedOrders[0]?.total ?? 0) > 0) {
          return res.status(409).json({
            ok: false,
            message:
              'Paket ini sudah memiliki riwayat transaksi pembeli. Nonaktifkan paket saja agar snapshot historis tetap utuh.',
          });
        }

        await db.delete(resellerPackages).where(eq(resellerPackages.id, pkgId));
        await writeAuditLog(db, actor.id, 'reseller_package_deleted', 'reseller_packages', pkgId);
        return res.json({ ok: true, message: 'Draf paket berhasil dihapus.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menghapus paket.',
        });
      }
    }
  );

  // Admin list of package orders, payments, dispatch & package sales report
  app.get(
    '/api/enterprise/reseller-package-orders',
    requireEnterprisePermission('reseller_packages', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const paymentStatus = String(req.query.paymentStatus ?? 'all').trim();
      const fulfillmentStatus = String(req.query.fulfillmentStatus ?? 'all').trim();

      try {
        const [orderRows, payRows, userRows, appRows] = await Promise.all([
          db.select().from(resellerPackageOrders).orderBy(desc(resellerPackageOrders.createdAt)),
          db.select().from(resellerPackagePayments).orderBy(desc(resellerPackagePayments.createdAt)),
          db
            .select({
              id: users.id,
              memberId: users.memberId,
              fullName: users.fullName,
              email: users.email,
              phoneWhatsapp: users.phoneWhatsapp,
            })
            .from(users),
          db
            .select({
              id: partnerApplications.id,
              reviewStatus: partnerApplications.reviewStatus,
              companyOrStoreName: partnerApplications.companyOrStoreName,
            })
            .from(partnerApplications),
        ]);

        const userMap = new Map(userRows.map((u) => [u.id, u]));
        const appMap = new Map(appRows.map((a) => [a.id, a]));
        const payMap = new Map<string, (typeof payRows)[number]>();
        for (const p of payRows) {
          if (!payMap.has(p.packageOrderId)) payMap.set(p.packageOrderId, p);
        }

        const hydrated = orderRows
          .map((o) => {
            const buyer = userMap.get(o.userId);
            const appRow = o.applicationId ? appMap.get(o.applicationId) : null;
            const pay = payMap.get(o.id) ?? null;
            return {
              ...o,
              buyerName: buyer?.fullName ?? null,
              buyerEmail: buyer?.email ?? null,
              buyerPhone: buyer?.phoneWhatsapp ?? null,
              companyOrStoreName: appRow?.companyOrStoreName ?? null,
              applicationReviewStatus: appRow?.reviewStatus ?? null,
              items: safeJsonParse<ResellerPackageItemInput[]>(o.itemsSnapshotJson, []),
              shippingAddress: safeJsonParse<Record<string, unknown> | null>(
                o.shippingAddressJson,
                null
              ),
              payment: pay,
            };
          })
          .filter((o) => {
            if (paymentStatus !== 'all' && o.paymentStatus !== paymentStatus) return false;
            if (fulfillmentStatus !== 'all' && o.fulfillmentStatus !== fulfillmentStatus) return false;
            if (!q) return true;
            return `${o.orderNumber} ${o.memberIdSnapshot} ${o.buyerName ?? ''} ${
              o.buyerEmail ?? ''
            } ${o.buyerPhone ?? ''} ${o.packageNameSnapshot}`
              .toLowerCase()
              .includes(q);
          });

        // Sales report aggregated by packageId
        const reportMap = new Map<
          string,
          {
            packageId: string;
            packageName: string;
            totalOrders: number;
            paidOrders: number;
            pendingOrders: number;
            dispatchedOrders: number;
            receivedOrders: number;
            verifiedRevenue: number;
            hppTotal: number;
            shippingTotal: number;
          }
        >();

        for (const o of orderRows) {
          const entry = reportMap.get(o.packageId) ?? {
            packageId: o.packageId,
            packageName: o.packageNameSnapshot,
            totalOrders: 0,
            paidOrders: 0,
            pendingOrders: 0,
            dispatchedOrders: 0,
            receivedOrders: 0,
            verifiedRevenue: 0,
            hppTotal: 0,
            shippingTotal: 0,
          };
          entry.totalOrders += 1;
          if (o.paymentStatus === 'PAID') {
            entry.paidOrders += 1;
            entry.verifiedRevenue += o.totalAmountSnapshot;
            entry.hppTotal += o.hppTotalSnapshot;
            entry.shippingTotal += o.shippingCostSnapshot;
          } else if (o.paymentStatus === 'UNPAID' || o.paymentStatus === 'PENDING') {
            entry.pendingOrders += 1;
          }
          if (o.fulfillmentStatus === 'DISPATCHED') entry.dispatchedOrders += 1;
          if (o.fulfillmentStatus === 'RECEIVED') entry.receivedOrders += 1;
          reportMap.set(o.packageId, entry);
        }

        return res.json({
          ok: true,
          orders: hydrated,
          salesReport: Array.from(reportMap.values()),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat pesanan paket reseller.',
        });
      }
    }
  );

  // Admin/Finance manual payment verification
  app.patch(
    '/api/enterprise/reseller-package-payments/:paymentId/verify',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('reseller_packages', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const paymentId = String(req.params.paymentId ?? '').trim();
      const nextStatusRaw = String(req.body?.status ?? '').trim().toUpperCase();
      const notes = String(req.body?.notes ?? '').trim() || null;
      const amountPaid =
        req.body?.amountPaid !== undefined ? Math.round(Number(req.body.amountPaid)) : undefined;

      if (!PACKAGE_PAYMENT_STATUSES.includes(nextStatusRaw as PackagePaymentStatus)) {
        return res.status(400).json({ ok: false, message: 'Status verifikasi pembayaran tidak valid.' });
      }

      try {
        const payRows = await db
          .select()
          .from(resellerPackagePayments)
          .where(eq(resellerPackagePayments.id, paymentId))
          .limit(1);
        if (payRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Tagihan paket tidak ditemukan.' });
        }

        const result = await applyPackagePaymentTransition({
          db,
          packageOrderId: payRows[0].packageOrderId,
          paymentId,
          nextStatus: nextStatusRaw as PackagePaymentStatus,
          amountPaid,
          actorUserId: actor.id,
          notes: notes ?? `Diverifikasi manual oleh ${actor.email}`,
        });

        return res.status(result.status).json({
          ok: result.ok,
          idempotentReplay: result.idempotentReplay,
          message: result.message,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memverifikasi pembayaran paket.',
        });
      }
    }
  );

  // Admin / Order Manager dispatches physical starter package
  app.patch(
    '/api/enterprise/reseller-package-orders/:orderId/dispatch',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('reseller_packages', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const orderId = String(req.params.orderId ?? '').trim();
      const courierName = String(req.body?.courierName ?? '').trim();
      const trackingNumber = String(req.body?.trackingNumber ?? '').trim();

      if (courierName.length < 2 || trackingNumber.length < 3) {
        return res.status(400).json({
          ok: false,
          message: 'Nama kurir dan nomor resi / referensi pengiriman wajib diisi.',
        });
      }

      try {
        const orderRows = await db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.id, orderId))
          .limit(1);
        if (orderRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan paket tidak ditemukan.' });
        }
        const order = orderRows[0];

        if (order.paymentStatus !== 'PAID') {
          return res.status(400).json({
            ok: false,
            message: 'Paket hanya dapat dikirim setelah pembayaran berstatus PAID.',
          });
        }

        const ppRows = await db
          .select()
          .from(partnerProfiles)
          .where(eq(partnerProfiles.userId, order.userId))
          .limit(1);
        if (ppRows.length === 0 || ppRows[0].verificationStatus !== 'approved') {
          return res.status(400).json({
            ok: false,
            message:
              'Pengajuan kemitraan reseller harus disetujui admin terlebih dahulu sebelum pengiriman paket.',
          });
        }

        const nowIso = new Date().toISOString();
        await db
          .update(resellerPackageOrders)
          .set({
            courierName,
            trackingNumber,
            fulfillmentStatus: 'DISPATCHED',
            dispatchedAt: nowIso,
            updatedAt: nowIso,
          })
          .where(eq(resellerPackageOrders.id, order.id));

        await writeAuditLog(
          db,
          actor.id,
          'reseller_package_order_dispatched',
          'reseller_package_orders',
          order.id,
          { orderNumber: order.orderNumber, courierName, trackingNumber }
        );

        await createAndQueueBusinessNotification(db, {
          recipientUserId: order.userId,
          category: 'order',
          messageGroup: 'transactional',
          notificationType: 'reseller_package_dispatched',
          title: `Paket Kemitraan ${order.orderNumber} Dikirim`,
          message: `Paket "${order.packageNameSnapshot}" dikirim via ${courierName} (Resi: ${trackingNumber}). Konfirmasi terima paket di menu Paket Kemitraan Saya setelah barang diterima.`,
          relatedEntityType: 'reseller_package_orders',
          relatedRecordId: order.id,
          priority: 'high',
        });

        return res.json({
          ok: true,
          message: `Paket ${order.orderNumber} berhasil dikirim via ${courierName} (${trackingNumber}).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengirim paket reseller.',
        });
      }
    }
  );
}
