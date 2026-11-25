import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  auditLogs,
  commissionPolicies,
  commissionRecords,
  financialAuditLogs,
  financialReconciliation,
  goodsReceipts,
  inventoryBalances,
  inventoryMovements,
  orderItems,
  orders,
  partnerApplications,
  partnerProfiles,
  partnerWallets,
  payments,
  productCategories,
  products,
  productVariants,
  purchaseOrders,
  reconciliationFindingHistory,
  reconciliationFindings,
  referralRelationships,
  returns,
  roles,
  settlementBatches,
  settlementItems,
  stockTransfers,
  suppliers,
  users,
  walletLedger,
  warehouses,
} from '../db/schema';
import {
  buildAdvancedReportDataset,
  computeCommissionWalletAnalytics,
  computeCustomerAnalytics,
  computeExecutiveDashboardMetrics,
  computeInventoryAnalytics,
  computePartnerAnalytics,
  computeProductAnalytics,
  computeSalesAnalytics,
  detectReconciliationDiscrepancies,
  formatJakartaDateTime,
  resolveBiDateWindow,
  resolveRoleDataScope,
  type BiDatasetBundle,
  type ExtraReportTables,
  type InspectionStatus,
} from '../shared/businessIntelligence';
import { deriveWalletBalancesFromLedger, type CommissionPolicyRule } from '../shared/commissionWallet';
import { buildSafeCsvContent, evaluatePermissionFromGrants } from '../shared/enterpriseAdmin';
import { buildReportPdfBytes } from '../shared/pdfExport';
import { resolveUserGrants, requireEnterprisePermission } from './enterpriseAdminRoutes';
import { notifyAdminsDirectInAppOnly } from './notificationEngine';
import { writeFinancialAuditLog } from './prompt6FinanceRoutes';
import {
  requireAuth,
  requireSameOriginForCookieMutation,
  writeAuditLog,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';

function genCode(prefix: string): string {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${day}-${rand}`;
}

async function safeSelect<T>(fn: () => Promise<T[]>): Promise<T[]> {
  try {
    return await fn();
  } catch {
    return [];
  }
}

export async function loadBiDatasetBundle(db: DbInstance): Promise<{
  bundle: BiDatasetBundle;
  extra: ExtraReportTables;
  filterOptions: {
    categories: Array<{ id: string; name: string }>;
    products: Array<{ id: string; sku: string | null; name: string }>;
    warehouses: Array<{ id: string; code: string; name: string }>;
    suppliers: Array<{ id: string; code: string; name: string }>;
    distributors: Array<{ id: string; partnerCode: string; businessName: string }>;
    hubs: Array<{ id: string; partnerCode: string; businessName: string }>;
    resellers: Array<{ id: string; partnerCode: string; businessName: string }>;
  };
}> {
  const [
    userRows,
    partnerRows,
    appRows,
    categoryRows,
    productRows,
    variantRows,
    warehouseRows,
    supplierRows,
    orderRows,
    orderItemRows,
    paymentRows,
    returnRows,
    balanceRows,
    movementRows,
    transferRows,
    poRows,
    receiptRows,
    policyRows,
    commissionRows,
    walletRows,
    ledgerRows,
    batchRows,
    batchItemRows,
    referralRows,
    auditRows,
    finAuditRows,
  ] = await Promise.all([
    safeSelect(() =>
      db
        .select({
          id: users.id,
          memberId: users.memberId,
          fullName: users.fullName,
          email: users.email,
          phoneWhatsapp: users.phoneWhatsapp,
          roleCode: roles.code,
          accountStatus: users.accountStatus,
          referredByMemberId: users.referredByMemberId,
          createdAt: users.createdAt,
        })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .orderBy(desc(users.createdAt))
    ),
    safeSelect(() => db.select().from(partnerProfiles).orderBy(desc(partnerProfiles.createdAt))),
    safeSelect(() => db.select().from(partnerApplications).orderBy(desc(partnerApplications.createdAt))),
    safeSelect(() => db.select().from(productCategories)),
    safeSelect(() => db.select().from(products)),
    safeSelect(() => db.select().from(productVariants)),
    safeSelect(() => db.select().from(warehouses)),
    safeSelect(() => db.select().from(suppliers)),
    safeSelect(() => db.select().from(orders).orderBy(desc(orders.createdAt))),
    safeSelect(() => db.select().from(orderItems)),
    safeSelect(() => db.select().from(payments).orderBy(desc(payments.createdAt))),
    safeSelect(() => db.select().from(returns).orderBy(desc(returns.createdAt))),
    safeSelect(() => db.select().from(inventoryBalances)),
    safeSelect(() => db.select().from(inventoryMovements).orderBy(desc(inventoryMovements.createdAt))),
    safeSelect(() => db.select().from(stockTransfers).orderBy(desc(stockTransfers.createdAt))),
    safeSelect(() => db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.createdAt))),
    safeSelect(() => db.select().from(goodsReceipts).orderBy(desc(goodsReceipts.receivedAt))),
    safeSelect(() => db.select().from(commissionPolicies)),
    safeSelect(() => db.select().from(commissionRecords).orderBy(desc(commissionRecords.calculatedAt))),
    safeSelect(() => db.select().from(partnerWallets)),
    safeSelect(() => db.select().from(walletLedger).orderBy(desc(walletLedger.createdAt))),
    safeSelect(() => db.select().from(settlementBatches).orderBy(desc(settlementBatches.createdAt))),
    safeSelect(() => db.select().from(settlementItems)),
    safeSelect(() => db.select().from(referralRelationships)),
    safeSelect(() => db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(500)),
    safeSelect(() =>
      db.select().from(financialAuditLogs).orderBy(desc(financialAuditLogs.createdAt)).limit(500)
    ),
  ]);

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const catMap = new Map(categoryRows.map((c) => [c.id, c]));
  const prodMap = new Map(productRows.map((p) => [p.id, p]));
  const varMap = new Map(variantRows.map((v) => [v.id, v]));
  const whMap = new Map(warehouseRows.map((w) => [w.id, w]));
  const supMap = new Map(supplierRows.map((s) => [s.id, s]));
  const partnerMap = new Map(partnerRows.map((p) => [p.id, p]));
  const ordMap = new Map(orderRows.map((o) => [o.id, o]));
  const polMap = new Map(policyRows.map((p) => [p.id, p]));

  const bundle: BiDatasetBundle = {
    users: userRows.map((u) => ({
      id: u.id,
      memberId: u.memberId,
      fullName: u.fullName,
      email: u.email,
      phoneWhatsapp: u.phoneWhatsapp,
      roleCode: u.roleCode,
      accountStatus: u.accountStatus,
      referredByMemberId: u.referredByMemberId,
      createdAt: u.createdAt,
    })),
    partners: partnerRows.map((p) => ({
      id: p.id,
      userId: p.userId,
      partnerCode: p.partnerCode,
      partnerTier: p.partnerTier,
      businessName: p.businessName,
      contactPerson: p.contactPerson,
      phoneWhatsapp: p.phoneWhatsapp,
      cityProvince: p.cityProvince,
      verificationStatus: p.verificationStatus,
      isPublicListed: Boolean(p.isPublicListed),
      approvedAt: p.approvedAt,
      createdAt: p.createdAt,
    })),
    applications: appRows.map((a) => ({
      id: a.id,
      applicantName: a.applicantName,
      companyOrStoreName: a.companyOrStoreName,
      email: a.email,
      cityProvince: a.cityProvince,
      partnershipTier: a.partnershipTier,
      reviewStatus: a.reviewStatus,
      reviewedAt: a.reviewedAt,
      createdAt: a.createdAt,
    })),
    products: productRows.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      categoryId: p.categoryId,
      categoryName: p.categoryId ? catMap.get(p.categoryId)?.name ?? null : null,
      priceAmount: p.priceAmount,
      currency: p.currency,
      status: p.status,
      createdAt: p.createdAt,
    })),
    orders: orderRows.map((o) => {
      const buyer = o.buyerUserId ? userMap.get(o.buyerUserId) : undefined;
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        buyerUserId: o.buyerUserId,
        buyerRoleCode: buyer?.roleCode ?? 'guest_customer',
        buyerName: buyer?.fullName ?? null,
        guestName: o.guestName,
        fulfillmentPartnerId: o.fulfillmentPartnerId,
        warehouseId: o.warehouseId,
        orderChannel: o.orderChannel,
        orderStatus: o.orderStatus,
        fulfillmentStatus: o.fulfillmentStatus,
        subtotalAmount: o.subtotalAmount,
        shippingCostAmount: o.shippingCostAmount,
        discountAmount: o.discountAmount,
        totalAmount: o.totalAmount,
        currency: o.currency,
        idempotencyKey: o.idempotencyKey,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
      };
    }),
    orderItems: orderItemRows.map((it) => ({
      id: it.id,
      orderId: it.orderId,
      productId: it.productId,
      variantId: it.variantId,
      skuSnapshot: it.skuSnapshot,
      productNameSnapshot: it.productNameSnapshot,
      unitPriceAmount: it.unitPriceAmount,
      quantity: it.quantity,
      lineTotalAmount: it.lineTotalAmount,
    })),
    payments: paymentRows.map((p) => ({
      id: p.id,
      orderId: p.orderId,
      paymentMethod: p.paymentMethod,
      paymentReference: p.paymentReference,
      amountPaid: p.amountPaid,
      currency: p.currency,
      paymentStatus: p.paymentStatus,
      paidAt: p.paidAt,
      createdAt: p.createdAt,
    })),
    returns: returnRows.map((r) => ({
      id: r.id,
      returnNumber: r.returnNumber,
      orderId: r.orderId,
      warehouseId: r.warehouseId,
      status: r.status,
      reason: r.reason,
      refundPrepStatus: r.refundPrepStatus,
      createdAt: r.createdAt,
    })),
    inventoryBalances: balanceRows.map((b) => {
      const prod = prodMap.get(b.productId);
      const wh = whMap.get(b.warehouseId);
      const variant = b.variantId ? varMap.get(b.variantId) : undefined;
      return {
        id: b.id,
        productId: b.productId,
        productName: prod?.name ?? b.productId,
        productSku: prod?.sku ?? null,
        categoryId: prod?.categoryId ?? null,
        warehouseId: b.warehouseId,
        warehouseName: wh?.name ?? b.warehouseId,
        warehouseType: wh?.warehouseType ?? 'main',
        partnerProfileId: wh?.partnerProfileId ?? null,
        variantId: b.variantId,
        variantName: variant?.variantName ?? null,
        quantityAvailable: b.quantityAvailable,
        quantityReserved: b.quantityReserved,
        quantityIncoming: b.quantityIncoming,
        quantityOutgoing: b.quantityOutgoing,
        reorderThreshold: b.reorderThreshold,
        updatedAt: b.updatedAt,
      };
    }),
    inventoryMovements: movementRows.map((m) => ({
      id: m.id,
      productId: m.productId,
      productName: prodMap.get(m.productId)?.name ?? m.productId,
      warehouseId: m.warehouseId,
      warehouseName: whMap.get(m.warehouseId)?.name ?? m.warehouseId,
      movementType: m.movementType,
      quantityDelta: m.quantityDelta,
      quantityBefore: m.quantityBefore,
      quantityAfter: m.quantityAfter,
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      reason: m.reason,
      createdAt: m.createdAt,
    })),
    stockTransfers: transferRows.map((t) => ({
      id: t.id,
      transferNumber: t.transferNumber,
      sourceWarehouseId: t.sourceWarehouseId,
      sourceWarehouseName: whMap.get(t.sourceWarehouseId)?.name ?? t.sourceWarehouseId,
      targetWarehouseId: t.targetWarehouseId,
      targetWarehouseName: whMap.get(t.targetWarehouseId)?.name ?? t.targetWarehouseId,
      status: t.status,
      requestedAt: t.requestedAt,
      approvedAt: t.approvedAt,
      dispatchedAt: t.dispatchedAt,
      receivedAt: t.receivedAt,
      createdAt: t.createdAt,
    })),
    purchaseOrders: poRows.map((po) => ({
      id: po.id,
      poNumber: po.poNumber,
      supplierId: po.supplierId,
      supplierName: supMap.get(po.supplierId)?.name ?? po.supplierId,
      targetWarehouseId: po.targetWarehouseId,
      warehouseName: whMap.get(po.targetWarehouseId)?.name ?? po.targetWarehouseId,
      status: po.status,
      subtotalAmount: po.subtotalAmount,
      totalAmount: po.totalAmount,
      currency: po.currency,
      orderedAt: po.orderedAt,
      createdAt: po.createdAt,
    })),
    policies: policyRows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      policyStatus: p.policyStatus,
      mlmProhibited: Boolean(p.mlmProhibited),
      applicablePartnerTier: p.applicablePartnerTier as CommissionPolicyRule['applicablePartnerTier'],
      applicableTransactionType:
        p.applicableTransactionType as CommissionPolicyRule['applicableTransactionType'],
      calculationBasis: p.calculationBasis as CommissionPolicyRule['calculationBasis'],
      commissionType: p.commissionType as CommissionPolicyRule['commissionType'],
      commissionRateBps: p.commissionRateBps,
      fixedAmount: p.fixedAmount,
      minOrderAmount: p.minOrderAmount,
      maxLimitAmount: p.maxLimitAmount,
      effectiveStartAt: p.effectiveStartAt,
      effectiveEndAt: p.effectiveEndAt,
      approvedByUserId: p.approvedByUserId,
    })),
    commissions: commissionRows.map((c) => {
      const pt = partnerMap.get(c.partnerId);
      const pol = polMap.get(c.policyId);
      const srcOrd = ordMap.get(c.sourceOrderId);
      return {
        id: c.id,
        commissionNumber: c.commissionNumber,
        partnerId: c.partnerId,
        partnerUserId: c.partnerUserId,
        partnerCode: pt?.partnerCode ?? c.partnerId,
        partnerName: pt?.businessName ?? '-',
        partnerTier: c.partnerTier,
        sourceOrderId: c.sourceOrderId,
        sourceOrderNumber: c.sourceOrderNumber || srcOrd?.orderNumber || c.sourceOrderId,
        sourcePaymentId: c.sourcePaymentId,
        policyId: c.policyId,
        policyCode: pol?.code ?? null,
        policyStatus: pol?.policyStatus ?? null,
        referralRelationshipId: c.referralRelationshipId,
        commissionType: c.commissionType,
        calculationBasis: c.calculationBasis,
        eligibleBaseAmount: c.eligibleBaseAmount,
        commissionAmount: c.commissionAmount,
        currency: c.currency,
        status: c.status,
        calculatedAt: c.calculatedAt,
      };
    }),
    wallets: walletRows.map((w) => {
      const pt = partnerMap.get(w.partnerId);
      return {
        id: w.id,
        partnerId: w.partnerId,
        partnerCode: pt?.partnerCode ?? w.partnerId,
        partnerName: pt?.businessName ?? '-',
        partnerTier: pt?.partnerTier ?? 'reseller',
        availableBalance: w.availableBalance,
        pendingBalance: w.pendingBalance,
        reservedBalance: w.reservedBalance,
        totalCredited: w.totalCredited,
        totalDebited: w.totalDebited,
        status: w.status,
      };
    }),
    walletLedger: ledgerRows.map((l) => {
      const pt = partnerMap.get(l.partnerId);
      return {
        id: l.id,
        walletId: l.walletId,
        partnerId: l.partnerId,
        partnerCode: pt?.partnerCode ?? l.partnerId,
        partnerName: pt?.businessName ?? '-',
        entryNumber: l.entryNumber,
        transactionType: l.transactionType,
        direction: l.direction,
        amount: l.amount,
        balanceBeforeAvailable: l.balanceBeforeAvailable,
        balanceAfterAvailable: l.balanceAfterAvailable,
        referenceType: l.referenceType,
        referenceId: l.referenceId,
        description: l.description,
        createdAt: l.createdAt,
      };
    }),
    settlementBatches: batchRows.map((b) => {
      const pt = partnerMap.get(b.partnerId);
      return {
        id: b.id,
        batchNumber: b.batchNumber,
        partnerId: b.partnerId,
        partnerCode: pt?.partnerCode ?? b.partnerId,
        partnerName: pt?.businessName ?? '-',
        walletId: b.walletId,
        currency: b.currency,
        totalAmount: b.totalAmount,
        payoutChannelLabel: b.payoutChannelLabel,
        externalReference: b.externalReference,
        status: b.status,
        createdAt: b.createdAt,
        paidAt: b.paidAt,
        reconciledAt: b.reconciledAt,
      };
    }),
    settlementItems: batchItemRows.map((it) => ({
      id: it.id,
      batchId: it.batchId,
      commissionId: it.commissionId,
      description: it.description,
      amount: it.amount,
    })),
    referralLinks: referralRows.map((r) => ({
      id: r.id,
      referrerUserId: r.referrerUserId,
      referredUserId: r.referredUserId,
      status: r.status,
      createdAt: r.createdAt,
    })),
  };

  const extra: ExtraReportTables = {
    warehouses: warehouseRows.map((w) => ({
      id: w.id,
      code: w.code,
      name: w.name,
      partnerProfileId: w.partnerProfileId,
      warehouseType: w.warehouseType,
    })),
    suppliers: supplierRows.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
    })),
    categories: categoryRows.map((c) => ({
      id: c.id,
      name: c.name,
    })),
    goodsReceipts: receiptRows.map((r) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      purchaseOrderId: r.purchaseOrderId,
      warehouseId: r.warehouseId,
      receivedAt: r.receivedAt,
    })),
    adminLogs: auditRows.map((a) => ({
      id: a.id,
      actorUserId: a.actorUserId,
      actorEmail: a.actorUserId ? userMap.get(a.actorUserId)?.email ?? null : null,
      actorRole: a.actorRole,
      action: a.action,
      targetTable: a.targetTable,
      targetId: a.targetId,
      createdAt: a.createdAt,
    })),
    financialAuditLogs: finAuditRows.map((f) => ({
      id: f.id,
      actorUserId: f.actorUserId,
      actorEmail: f.actorUserId ? userMap.get(f.actorUserId)?.email ?? null : null,
      actorRole: f.actorRole,
      eventType: f.eventType,
      action: f.action,
      targetTable: f.targetTable,
      targetId: f.targetId,
      amount: f.amount,
      createdAt: f.createdAt,
    })),
  };

  const filterOptions = {
    categories: categoryRows.map((c) => ({ id: c.id, name: c.name })),
    products: productRows.map((p) => ({ id: p.id, sku: p.sku, name: p.name })),
    warehouses: warehouseRows.map((w) => ({ id: w.id, code: w.code, name: w.name })),
    suppliers: supplierRows.map((s) => ({ id: s.id, code: s.code, name: s.name })),
    distributors: partnerRows
      .filter((p) => p.partnerTier === 'distributor')
      .map((p) => ({ id: p.id, partnerCode: p.partnerCode, businessName: p.businessName })),
    hubs: partnerRows
      .filter((p) => p.partnerTier === 'dgoinks_hub')
      .map((p) => ({ id: p.id, partnerCode: p.partnerCode, businessName: p.businessName })),
    resellers: partnerRows
      .filter((p) => p.partnerTier === 'reseller')
      .map((p) => ({ id: p.id, partnerCode: p.partnerCode, businessName: p.businessName })),
  };

  return { bundle, extra, filterOptions };
}

function readWindowFromQuery(query: Record<string, unknown>) {
  return resolveBiDateWindow({
    period: typeof query.period === 'string' ? query.period : 'all',
    dateFrom: typeof query.dateFrom === 'string' ? query.dateFrom : undefined,
    dateTo: typeof query.dateTo === 'string' ? query.dateTo : undefined,
    month: typeof query.month === 'string' ? query.month : undefined,
    year: typeof query.year === 'string' ? query.year : undefined,
  });
}

function readReportFiltersFromQuery(query: Record<string, unknown>) {
  const rawType = typeof query.type === 'string' ? query.type : 'sales';
  const normalizedType = rawType === 'activity' ? 'admin_activity' : rawType;
  return {
    reportType: normalizedType,
    q: typeof query.q === 'string' ? query.q : undefined,
    dateFrom: typeof query.dateFrom === 'string' ? query.dateFrom : undefined,
    dateTo: typeof query.dateTo === 'string' ? query.dateTo : undefined,
    month: typeof query.month === 'string' ? query.month : undefined,
    year: typeof query.year === 'string' ? query.year : undefined,
    status: typeof query.status === 'string' ? query.status : undefined,
    categoryId: typeof query.categoryId === 'string' ? query.categoryId : undefined,
    productId: typeof query.productId === 'string' ? query.productId : undefined,
    customerType: typeof query.customerType === 'string' ? query.customerType : undefined,
    partnerTier: typeof query.partnerTier === 'string' ? query.partnerTier : undefined,
    distributorId: typeof query.distributorId === 'string' ? query.distributorId : undefined,
    hubId: typeof query.hubId === 'string' ? query.hubId : undefined,
    resellerId: typeof query.resellerId === 'string' ? query.resellerId : undefined,
    warehouseId: typeof query.warehouseId === 'string' ? query.warehouseId : undefined,
    supplierId: typeof query.supplierId === 'string' ? query.supplierId : undefined,
  };
}

export function registerPrompt7BiRoutes(app: Express) {
  // ---------------------------------------------------------------------------
  // B. Enterprise Executive Dashboard (17 KPIs + Strict Revenue Separation)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/bi/executive',
    requireEnterprisePermission('dashboard', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const window = readWindowFromQuery(req.query as Record<string, unknown>);
        const { bundle } = await loadBiDatasetBundle(db);
        const executive = computeExecutiveDashboardMetrics(bundle, window);

        return res.json({
          ok: true,
          window,
          executive,
          metadata: {
            lastUpdatedWib: formatJakartaDateTime(new Date()),
            dataSource:
              'Turso Cloud DB (users, partner_profiles, partner_applications, products, orders, payments, inventory_balances, purchase_orders, commission_policies, commission_records, wallet_ledger, settlement_batches)',
            periodLabel: window.label,
            processingStatus: 'Real-time database aggregation (Asia/Jakarta)',
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat dasbor eksekutif.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // C. Enterprise Business Intelligence Module (6 Pillars)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/bi/analytics',
    requireEnterprisePermission('bi_analytics', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const window = readWindowFromQuery(req.query as Record<string, unknown>);
        const { bundle, filterOptions } = await loadBiDatasetBundle(db);

        const executive = computeExecutiveDashboardMetrics(bundle, window);
        const customerAnalytics = computeCustomerAnalytics(bundle, window);
        const partnerAnalytics = computePartnerAnalytics(bundle, window);
        const salesAnalytics = computeSalesAnalytics(bundle, window);
        const productAnalytics = computeProductAnalytics(bundle, window);
        const inventoryAnalytics = computeInventoryAnalytics(bundle, window);
        const commissionWalletAnalytics = computeCommissionWalletAnalytics(bundle, window);

        return res.json({
          ok: true,
          window,
          executive,
          customerAnalytics,
          partnerAnalytics,
          salesAnalytics,
          productAnalytics,
          inventoryAnalytics,
          commissionWalletAnalytics,
          filterOptions,
          metadata: {
            lastUpdatedWib: formatJakartaDateTime(new Date()),
            dataSource: 'Turso Cloud DB (Multi-Domain Relational & Ledger Tables)',
            periodLabel: window.label,
            processingStatus: 'Verified Direct-Query BI Computation (Zero Mock Data)',
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat modul Business Intelligence.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // D. Advanced Reporting Center (17 Reports, 13 Filters, JSON + Safe CSV + PDF)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/bi/reports',
    requireEnterprisePermission('reports', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const format = String(req.query.format ?? 'json').trim().toLowerCase();
      const pageRaw = Number(req.query.page ?? 1);
      const sizeRaw = Number(req.query.pageSize ?? 25);
      const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
      const pageSize = Number.isFinite(sizeRaw) && sizeRaw >= 1 ? Math.min(200, Math.floor(sizeRaw)) : 25;

      if (format === 'csv' || format === 'pdf') {
        const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, user);
        const canExport =
          isSuperAdmin || evaluatePermissionFromGrants(roleCodes, grants, 'reports', 'export');
        if (!canExport) {
          return res.status(403).json({
            ok: false,
            message: `Izin "reports.export" diperlukan untuk mengekspor laporan ${format.toUpperCase()}.`,
          });
        }
      }

      try {
        const filters = readReportFiltersFromQuery(req.query as Record<string, unknown>);
        const { bundle, extra, filterOptions } = await loadBiDatasetBundle(db);
        const scope = resolveRoleDataScope({
          userId: user.id,
          roleCode: user.roleCode,
          secondaryRoles: user.secondaryRoles,
          partnerId: user.partnerProfile?.id,
          partnerTier: user.partnerProfile?.partnerTier,
        });

        const dataset = buildAdvancedReportDataset({
          bundle,
          extra,
          filters,
          scope,
          creatorIdentity: `${user.fullName} (${user.email} · ${user.roleCode})`,
        });

        if (format === 'csv') {
          const csvBody = buildSafeCsvContent(dataset.headers, dataset.rows);
          await writeAuditLog(
            db,
            user.id,
            'report_exported_csv',
            'reports',
            dataset.reportType,
            {
              reportType: dataset.reportType,
              rowCount: dataset.rows.length,
              filters: dataset.appliedFiltersSummary,
            },
            { actorRole: user.roleCode, eventType: 'operations' }
          );
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="dgoinks-${dataset.reportType}-report.csv"`
          );
          return res.status(200).send(csvBody);
        }

        if (format === 'pdf') {
          const pdfBytes = buildReportPdfBytes({
            title: dataset.title,
            periodLabel: dataset.periodLabel,
            generatedAtWib: dataset.generatedAtWib,
            filtersSummary: dataset.appliedFiltersSummary,
            dataSource: dataset.dataSource,
            creatorIdentity: dataset.creatorIdentity,
            summaryItems: dataset.summaryItems,
            headers: dataset.headers,
            rows: dataset.rows,
            totalsRow: dataset.totalsRow,
          });
          await writeAuditLog(
            db,
            user.id,
            'report_exported_pdf',
            'reports',
            dataset.reportType,
            {
              reportType: dataset.reportType,
              rowCount: dataset.rows.length,
              filters: dataset.appliedFiltersSummary,
            },
            { actorRole: user.roleCode, eventType: 'operations' }
          );
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Length', String(pdfBytes.byteLength));
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="dgoinks-${dataset.reportType}-report.pdf"`
          );
          return res.status(200).send(Buffer.from(pdfBytes));
        }

        const total = dataset.rows.length;
        const offset = (page - 1) * pageSize;
        const pagedRows = dataset.rows.slice(offset, offset + pageSize);

        return res.json({
          ok: true,
          reportType: dataset.reportType,
          title: dataset.title,
          periodLabel: dataset.periodLabel,
          generatedAtWib: dataset.generatedAtWib,
          appliedFiltersSummary: dataset.appliedFiltersSummary,
          dataSource: dataset.dataSource,
          creatorIdentity: dataset.creatorIdentity,
          summaryItems: dataset.summaryItems,
          headers: dataset.headers,
          rows: pagedRows,
          totalsRow: dataset.totalsRow,
          dataNote: dataset.dataNote,
          total,
          page,
          pageSize,
          filterOptions,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyusun laporan lanjutan.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // E. Automated Financial Reconciliation Center (7 Entities + 10 Rules + Review)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/reconciliation/findings',
    requireEnterprisePermission('reconciliation', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const statusFilter = String(req.query.status ?? '').trim().toUpperCase();
      const typeFilter = String(req.query.discrepancyType ?? '').trim();
      const q = String(req.query.q ?? '').trim().toLowerCase();

      try {
        const [
          findingRows,
          historyRows,
          runRows,
          userRows,
          ordersCount,
          paymentsCount,
          commissionsCount,
          ledgerCount,
          batchesCount,
          itemsCount,
        ] = await Promise.all([
          safeSelect(() =>
            db.select().from(reconciliationFindings).orderBy(desc(reconciliationFindings.updatedAt))
          ),
          safeSelect(() =>
            db
              .select()
              .from(reconciliationFindingHistory)
              .orderBy(desc(reconciliationFindingHistory.createdAt))
              .limit(400)
          ),
          safeSelect(() =>
            db
              .select()
              .from(financialReconciliation)
              .orderBy(desc(financialReconciliation.createdAt))
              .limit(20)
          ),
          safeSelect(() => db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users)),
          safeSelect(() => db.select({ id: orders.id }).from(orders)),
          safeSelect(() => db.select({ id: payments.id }).from(payments)),
          safeSelect(() => db.select({ id: commissionRecords.id }).from(commissionRecords)),
          safeSelect(() => db.select({ id: walletLedger.id }).from(walletLedger)),
          safeSelect(() => db.select({ id: settlementBatches.id }).from(settlementBatches)),
          safeSelect(() => db.select({ id: settlementItems.id }).from(settlementItems)),
        ]);

        const userMap = new Map(userRows.map((u) => [u.id, u]));
        const historyByFinding = new Map<
          string,
          Array<{
            id: string;
            fromStatus: string | null;
            toStatus: string;
            actorName: string;
            notes: string | null;
            createdAtWib: string;
          }>
        >();
        for (const h of historyRows) {
          const list = historyByFinding.get(h.findingId) ?? [];
          list.push({
            id: h.id,
            fromStatus: h.fromStatus,
            toStatus: h.toStatus,
            actorName: h.actorUserId ? userMap.get(h.actorUserId)?.fullName ?? h.actorUserId : 'System',
            notes: h.notes,
            createdAtWib: formatJakartaDateTime(h.createdAt),
          });
          historyByFinding.set(h.findingId, list);
        }

        const filtered = findingRows
          .filter((f) => !statusFilter || f.inspectionStatus === statusFilter)
          .filter((f) => !typeFilter || f.discrepancyType === typeFilter)
          .filter(
            (f) =>
              !q ||
              `${f.findingNumber} ${f.referenceNumber} ${f.discrepancyLabel} ${f.followUpNotes ?? ''}`
                .toLowerCase()
                .includes(q)
          )
          .map((f) => ({
            ...f,
            transactionDateWib: f.transactionDate ? formatJakartaDateTime(f.transactionDate) : '-',
            inspectedAtWib: f.inspectedAt ? formatJakartaDateTime(f.inspectedAt) : null,
            inspectedByName: f.inspectedByUserId
              ? userMap.get(f.inspectedByUserId)?.fullName ?? f.inspectedByUserId
              : null,
            details: f.detailsJson
              ? (() => {
                  try {
                    return JSON.parse(f.detailsJson);
                  } catch {
                    return null;
                  }
                })()
              : null,
            history: historyByFinding.get(f.id) ?? [],
          }));

        const summary = {
          totalFindings: findingRows.length,
          matchedCount: findingRows.filter((f) => f.inspectionStatus === 'MATCHED').length,
          unmatchedCount: findingRows.filter((f) => f.inspectionStatus === 'UNMATCHED').length,
          discrepancyCount: findingRows.filter((f) => f.inspectionStatus === 'DISCREPANCY').length,
          underReviewCount: findingRows.filter((f) => f.inspectionStatus === 'UNDER_REVIEW').length,
          resolvedCount: findingRows.filter((f) => f.inspectionStatus === 'RESOLVED').length,
        };

        return res.json({
          ok: true,
          summary,
          linkedEntities: {
            orders: ordersCount.length,
            payments: paymentsCount.length,
            commissionRecords: commissionsCount.length,
            walletLedger: ledgerCount.length,
            settlementBatches: batchesCount.length,
            settlementItems: itemsCount.length,
            reconciliationRuns: runRows.length,
          },
          items: filtered,
          recentRuns: runRows.map((r) => ({
            ...r,
            createdAtWib: formatJakartaDateTime(r.createdAt),
            reconciledByName: r.reconciledByUserId
              ? userMap.get(r.reconciledByUserId)?.fullName ?? r.reconciledByUserId
              : 'System',
          })),
          metadata: {
            lastUpdatedWib: formatJakartaDateTime(new Date()),
            dataSource:
              'orders + payments + commission_records + wallet_ledger + settlement_batches + settlement_items + financial_reconciliation',
            periodLabel: 'Seluruh Riwayat Tercatat (Asia/Jakarta)',
            processingStatus: 'Pemeriksaan Audit Keuangan Non-Destruktif',
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat temuan rekonsiliasi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/reconciliation/scan',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('reconciliation', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const periodLabel = String(req.body?.periodLabel ?? '').trim() || `Audit ${formatJakartaDateTime(new Date())}`;
      const notes = String(req.body?.notes ?? '').trim() || null;

      try {
        const { bundle } = await loadBiDatasetBundle(db);
        const detection = detectReconciliationDiscrepancies(bundle);
        const exec = computeExecutiveDashboardMetrics(bundle, resolveBiDateWindow({ period: 'all' }));

        const totalWalletCredits = bundle.walletLedger
          .filter((l) => l.direction === 'credit' || l.transactionType === 'COMMISSION_CREDIT')
          .reduce((s, l) => s + l.amount, 0);
        const totalWalletDebits = bundle.walletLedger
          .filter((l) => l.direction === 'debit')
          .reduce((s, l) => s + l.amount, 0);
        const totalSettlementPaid = bundle.settlementBatches
          .filter((b) => b.status === 'PAID' || b.status === 'RECONCILED')
          .reduce((s, b) => s + b.totalAmount, 0);
        const walletReportedAvailable = bundle.wallets.reduce((s, w) => s + w.availableBalance, 0);
        const varianceAmount = Math.abs(
          exec.ledgerDerivedWalletTotalAvailable - walletReportedAvailable
        );

        const recId = crypto.randomUUID();
        const recNum = genCode('REC');
        const mismatchCount = detection.discrepancyCount + detection.unmatchedCount;

        await db.insert(financialReconciliation).values({
          id: recId,
          reconciliationNumber: recNum,
          periodLabel,
          partnerId: null,
          totalVerifiedSales: exec.financialSeparation.verifiedPaidSalesValue,
          totalEligibleCommissions: bundle.commissions.reduce((s, c) => s + c.commissionAmount, 0),
          totalWalletCredits,
          totalWalletDebits,
          totalSettlementReserved: exec.ledgerDerivedWalletTotalReserved,
          totalSettlementPaid,
          ledgerSumAvailable: exec.ledgerDerivedWalletTotalAvailable,
          walletReportedAvailable,
          varianceAmount,
          mismatchCount,
          mismatchDetailsJson: JSON.stringify(detection.findings.slice(0, 50)),
          status: mismatchCount > 0 ? 'mismatch_detected' : 'matched',
          reconciledByUserId: user.id,
          notes,
        });

        const existingRows = await safeSelect(() => db.select().from(reconciliationFindings));
        const existingByKey = new Map<string, typeof existingRows[number]>();
        for (const row of existingRows) {
          existingByKey.set(
            `${row.referenceType}::${row.referenceId ?? 'none'}::${row.discrepancyType}`,
            row
          );
        }

        const nowIso = new Date().toISOString();
        let createdCount = 0;
        let updatedCount = 0;

        for (const f of detection.findings) {
          const key = `${f.referenceType}::${f.referenceId ?? 'none'}::${f.discrepancyType}`;
          const existing = existingByKey.get(key);
          if (existing) {
            // Preserve manual officer inspection statuses (UNDER_REVIEW / RESOLVED)
            if (existing.inspectionStatus === 'UNDER_REVIEW' || existing.inspectionStatus === 'RESOLVED') {
              await db
                .update(reconciliationFindings)
                .set({
                  reconciliationId: recId,
                  nominalAmount: f.nominalAmount,
                  detailsJson: JSON.stringify(f.details),
                  updatedAt: nowIso,
                })
                .where(eq(reconciliationFindings.id, existing.id));
            } else {
              await db
                .update(reconciliationFindings)
                .set({
                  reconciliationId: recId,
                  discrepancyLabel: f.discrepancyLabel,
                  severity: f.severity,
                  nominalAmount: f.nominalAmount,
                  inspectionStatus: f.inspectionStatus,
                  detailsJson: JSON.stringify(f.details),
                  updatedAt: nowIso,
                })
                .where(eq(reconciliationFindings.id, existing.id));
            }
            updatedCount += 1;
          } else {
            const fid = crypto.randomUUID();
            await db.insert(reconciliationFindings).values({
              id: fid,
              findingNumber: genCode('FND'),
              reconciliationId: recId,
              referenceType: f.referenceType,
              referenceId: f.referenceId,
              referenceNumber: f.referenceNumber,
              discrepancyType: f.discrepancyType,
              discrepancyLabel: f.discrepancyLabel,
              severity: f.severity,
              nominalAmount: f.nominalAmount,
              currency: f.currency,
              transactionDate: f.transactionDate,
              inspectionStatus: f.inspectionStatus,
              dataSource: f.dataSource,
              relatedOrderId: f.relatedOrderId ?? null,
              relatedPaymentId: f.relatedPaymentId ?? null,
              relatedCommissionId: f.relatedCommissionId ?? null,
              relatedWalletId: f.relatedWalletId ?? null,
              relatedBatchId: f.relatedBatchId ?? null,
              detailsJson: JSON.stringify(f.details),
            });
            await db.insert(reconciliationFindingHistory).values({
              id: crypto.randomUUID(),
              findingId: fid,
              fromStatus: null,
              toStatus: f.inspectionStatus,
              actorUserId: user.id,
              notes: `Terdeteksi saat pemindaian rekonsiliasi ${recNum}`,
            });
            createdCount += 1;
          }
        }

        await writeFinancialAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.roleCode,
          eventType: 'reconciliation_scan',
          action: 'reconciliation_scan_executed',
          targetTable: 'financial_reconciliation',
          targetId: recId,
          amount: varianceAmount,
          details: {
            reconciliationNumber: recNum,
            findingsTotal: detection.findings.length,
            createdCount,
            updatedCount,
            mismatchCount,
          },
        });

        await writeAuditLog(
          db,
          user.id,
          'reconciliation_scan_executed',
          'reconciliation_findings',
          recId,
          { reconciliationNumber: recNum, mismatchCount },
          { actorRole: user.roleCode, eventType: 'finance' }
        );

        if (mismatchCount > 0) {
          await notifyAdminsDirectInAppOnly(db, {
            category: 'finance',
            notificationType: 'reconciliation_discrepancy_detected',
            title: `Selisih Rekonsiliasi Terdeteksi (${recNum})`,
            message: `Pemindaian ${recNum} menemukan ${mismatchCount} temuan selisih yang memerlukan pemeriksaan Finance/Admin.`,
            relatedEntityType: 'financial_reconciliation',
            relatedRecordId: recId,
            priority: 'high',
            roleCodes: ['super_admin', 'admin', 'finance_controller'],
          });
        }

        return res.status(201).json({
          ok: true,
          reconciliationId: recId,
          reconciliationNumber: recNum,
          totalFindings: detection.findings.length,
          createdCount,
          updatedCount,
          matchedCount: detection.matchedCount,
          unmatchedCount: detection.unmatchedCount,
          discrepancyCount: detection.discrepancyCount,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menjalankan pemeriksaan rekonsiliasi.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/reconciliation/findings/:id',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('reconciliation', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const findingId = String(req.params.id ?? '').trim();
      const nextStatus = String(req.body?.inspectionStatus ?? '').trim().toUpperCase() as InspectionStatus;
      const followUpNotes = String(req.body?.followUpNotes ?? '').trim();

      if (!['UNDER_REVIEW', 'RESOLVED', 'DISCREPANCY', 'UNMATCHED'].includes(nextStatus)) {
        return res.status(400).json({
          ok: false,
          message: 'Status pemeriksaan tidak valid. Gunakan UNDER_REVIEW atau RESOLVED.',
        });
      }
      if (followUpNotes.length < 5) {
        return res.status(400).json({
          ok: false,
          message: 'Catatan tindak lanjut pemeriksaan wajib diisi minimal 5 karakter.',
        });
      }

      try {
        const existingRows = await db
          .select()
          .from(reconciliationFindings)
          .where(eq(reconciliationFindings.id, findingId))
          .limit(1);

        if (existingRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Temuan rekonsiliasi tidak ditemukan.' });
        }

        const existing = existingRows[0];
        const nowIso = new Date().toISOString();

        await db
          .update(reconciliationFindings)
          .set({
            inspectionStatus: nextStatus,
            followUpNotes,
            inspectedByUserId: user.id,
            inspectedAt: nowIso,
            updatedAt: nowIso,
          })
          .where(eq(reconciliationFindings.id, findingId));

        await db.insert(reconciliationFindingHistory).values({
          id: crypto.randomUUID(),
          findingId,
          fromStatus: existing.inspectionStatus,
          toStatus: nextStatus,
          actorUserId: user.id,
          notes: followUpNotes,
        });

        await writeFinancialAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.roleCode,
          eventType: 'reconciliation_inspection',
          action: `finding_${nextStatus.toLowerCase()}`,
          targetTable: 'reconciliation_findings',
          targetId: findingId,
          amount: existing.nominalAmount,
          details: {
            findingNumber: existing.findingNumber,
            fromStatus: existing.inspectionStatus,
            toStatus: nextStatus,
            followUpNotes,
          },
        });

        await writeAuditLog(
          db,
          user.id,
          `reconciliation_finding_${nextStatus.toLowerCase()}`,
          'reconciliation_findings',
          findingId,
          { fromStatus: existing.inspectionStatus, toStatus: nextStatus },
          { actorRole: user.roleCode, eventType: 'finance' }
        );

        return res.json({
          ok: true,
          id: findingId,
          inspectionStatus: nextStatus,
          followUpNotes,
          inspectedAtWib: formatJakartaDateTime(nowIso),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui status temuan rekonsiliasi.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // F. Role-Scoped Portal BI & Self-Service Reports (Partner & Customer Scoped)
  // ---------------------------------------------------------------------------
  app.get('/api/portal/bi/overview', requireAuth, async (req: AuthedRequest, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    const user = req.authUser!;
    try {
      const window = readWindowFromQuery(req.query as Record<string, unknown>);
      const scope = resolveRoleDataScope({
        userId: user.id,
        roleCode: user.roleCode,
        secondaryRoles: user.secondaryRoles,
        partnerId: user.partnerProfile?.id,
        partnerTier: user.partnerProfile?.partnerTier,
      });

      const { bundle, extra } = await loadBiDatasetBundle(db);
      const scopedPartnerId = scope.partnerId ?? null;
      const scopedWarehouseIds = scopedPartnerId
        ? new Set(
            extra.warehouses
              .filter((w) => w.partnerProfileId === scopedPartnerId)
              .map((w) => w.id)
          )
        : new Set<string>();

      const scopedOrders = bundle.orders.filter((o) => {
        if (scope.level === 'enterprise_all') return true;
        if (scope.level === 'partner_scoped') {
          return o.buyerUserId === user.id || o.fulfillmentPartnerId === scopedPartnerId;
        }
        return o.buyerUserId === user.id;
      });
      const scopedOrderIds = new Set(scopedOrders.map((o) => o.id));
      const scopedPayments = bundle.payments.filter((p) => scopedOrderIds.has(p.orderId));

      const paidOrderIds = new Set(
        scopedPayments.filter((p) => p.paymentStatus === 'paid').map((p) => p.orderId)
      );
      const grossOrderValue = scopedOrders
        .filter((o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'returned')
        .reduce((s, o) => s + o.totalAmount, 0);
      const verifiedPaidValue = scopedOrders
        .filter((o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'returned' && paidOrderIds.has(o.id))
        .reduce((s, o) => s + o.totalAmount, 0);

      const scopedInventory = scopedPartnerId
        ? bundle.inventoryBalances.filter(
            (b) => b.partnerProfileId === scopedPartnerId || scopedWarehouseIds.has(b.warehouseId)
          )
        : [];
      const totalStockUnits = scopedInventory.reduce((s, b) => s + b.quantityAvailable, 0);
      const lowStockCount = scopedInventory.filter(
        (b) => b.quantityAvailable <= b.reorderThreshold
      ).length;

      const scopedCommissions = scopedPartnerId
        ? bundle.commissions.filter((c) => c.partnerId === scopedPartnerId)
        : [];
      const totalCommissionCredited = scopedCommissions
        .filter((c) => c.status === 'credited')
        .reduce((s, c) => s + c.commissionAmount, 0);
      const totalCommissionPending = scopedCommissions
        .filter((c) => c.status === 'pending_review' || c.status === 'approved')
        .reduce((s, c) => s + c.commissionAmount, 0);

      const ownWallet = scopedPartnerId
        ? bundle.wallets.find((w) => w.partnerId === scopedPartnerId) ?? null
        : null;
      const ownLedger = ownWallet
        ? bundle.walletLedger.filter((l) => l.walletId === ownWallet.id)
        : [];
      const derivedWallet = ownWallet
        ? deriveWalletBalancesFromLedger(
            ownLedger.map((l) => ({ transactionType: l.transactionType, amount: l.amount })),
            0
          )
        : { availableBalance: 0, reservedBalance: 0, totalCredited: 0, totalDebited: 0 };

      const scopedSettlements = scopedPartnerId
        ? bundle.settlementBatches.filter((b) => b.partnerId === scopedPartnerId)
        : [];

      const allowedReportTypes =
        scope.level === 'customer_own'
          ? ['orders', 'payments']
          : ['orders', 'sales', 'payments', 'inventory', 'movements', 'commissions', 'wallets', 'settlements'];

      return res.json({
        ok: true,
        scope,
        window,
        allowedReportTypes,
        summary: {
          ordersCount: scopedOrders.length,
          verifiedPaidOrdersCount: paidOrderIds.size,
          grossOrderValue,
          verifiedPaidValue,
          stockUnits: totalStockUnits,
          lowStockCount,
          commissionCredited: totalCommissionCredited,
          commissionPending: totalCommissionPending,
          walletAvailableBalance: derivedWallet.availableBalance,
          walletReservedBalance: derivedWallet.reservedBalance,
          settlementBatchesCount: scopedSettlements.length,
          directReferralsCount: bundle.referralLinks.filter((r) => r.referrerUserId === user.id).length,
        },
        metadata: {
          lastUpdatedWib: formatJakartaDateTime(new Date()),
          dataSource: `Turso Cloud DB (Data Terbatas Sesuai Peran: ${user.roleCode})`,
          periodLabel: window.label,
          processingStatus: 'Data Disaring Khusus Akun / Mitra Anda',
        },
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat analitik portal.',
      });
    }
  });

  app.get('/api/portal/bi/reports', requireAuth, async (req: AuthedRequest, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    const user = req.authUser!;
    const format = String(req.query.format ?? 'json').trim().toLowerCase();
    const filters = readReportFiltersFromQuery(req.query as Record<string, unknown>);
    const scope = resolveRoleDataScope({
      userId: user.id,
      roleCode: user.roleCode,
      secondaryRoles: user.secondaryRoles,
      partnerId: user.partnerProfile?.id,
      partnerTier: user.partnerProfile?.partnerTier,
    });

    const allowedForCustomer = new Set(['orders', 'payments']);
    const allowedForPartner = new Set([
      'orders',
      'sales',
      'payments',
      'inventory',
      'movements',
      'commissions',
      'wallets',
      'settlements',
    ]);

    if (scope.level === 'customer_own' && !allowedForCustomer.has(filters.reportType)) {
      return res.status(403).json({
        ok: false,
        message: 'Akun pelanggan hanya dapat mengakses laporan pesanan dan pembayaran pribadi.',
      });
    }
    if (scope.level === 'partner_scoped' && !allowedForPartner.has(filters.reportType)) {
      return res.status(403).json({
        ok: false,
        message: 'Laporan internal perusahaan atau data mitra lain tidak tersedia untuk akun mitra ini.',
      });
    }

    try {
      const { bundle, extra } = await loadBiDatasetBundle(db);
      const dataset = buildAdvancedReportDataset({
        bundle,
        extra,
        filters,
        scope,
        creatorIdentity: `${user.fullName} (${user.email} · ${user.roleCode})`,
      });

      if (format === 'csv') {
        const csvBody = buildSafeCsvContent(dataset.headers, dataset.rows);
        await writeAuditLog(
          db,
          user.id,
          'portal_report_exported_csv',
          'reports',
          dataset.reportType,
          { reportType: dataset.reportType, scope: scope.level, rowCount: dataset.rows.length },
          { actorRole: user.roleCode, eventType: 'portal' }
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="dgoinks-portal-${dataset.reportType}.csv"`
        );
        return res.status(200).send(csvBody);
      }

      if (format === 'pdf') {
        const pdfBytes = buildReportPdfBytes({
          title: dataset.title,
          periodLabel: dataset.periodLabel,
          generatedAtWib: dataset.generatedAtWib,
          filtersSummary: dataset.appliedFiltersSummary,
          dataSource: dataset.dataSource,
          creatorIdentity: dataset.creatorIdentity,
          summaryItems: dataset.summaryItems,
          headers: dataset.headers,
          rows: dataset.rows,
          totalsRow: dataset.totalsRow,
        });
        await writeAuditLog(
          db,
          user.id,
          'portal_report_exported_pdf',
          'reports',
          dataset.reportType,
          { reportType: dataset.reportType, scope: scope.level, rowCount: dataset.rows.length },
          { actorRole: user.roleCode, eventType: 'portal' }
        );
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Length', String(pdfBytes.byteLength));
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="dgoinks-portal-${dataset.reportType}.pdf"`
        );
        return res.status(200).send(Buffer.from(pdfBytes));
      }

      return res.json({
        ok: true,
        ...dataset,
        total: dataset.rows.length,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat laporan portal.',
      });
    }
  });
}
