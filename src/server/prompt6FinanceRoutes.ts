import crypto from 'node:crypto';
import type { Express, NextFunction, Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  affiliateClickEvents,
  affiliatePayoutRequests,
  affiliateProfiles,
  commissionPolicies,
  commissionPolicyVersions,
  commissionRecords,
  commissionStatusHistory,
  financialAuditLogs,
  financialReconciliation,
  hubPosTransactions,
  hubProcurementOrders,
  hubProfiles,
  orderItems,
  orders,
  partnerProfiles,
  partnerWallets,
  payments,
  products,
  referralRelationships,
  resellerPackageOrders,
  settlementBatches,
  settlementItems,
  settlementStatusHistory,
  systemSettings,
  users,
  walletAdjustments,
  walletLedger,
} from '../db/schema';
import {
  canApplyWalletOutflow,
  canApproveWithSeparation,
  canTransitionSettlementStatus,
  computeCommissionForTransaction,
  computeNetEligibleAffiliateCommission,
  deriveWalletBalancesFromLedger,
  evaluateReconciliationSummary,
  mapCommissionLifecycleStatus,
  OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
  validateCommissionPolicyInput,
  validateDirectReferralPair,
  type ApplicablePartnerTier,
  type ApplicableTransactionType,
  type CalculationBasis,
  type CommissionType,
  type SettlementBatchStatus,
} from '../shared/commissionWallet';
import { buildSafeCsvContent, evaluatePermissionFromGrants, isEnterpriseConsoleRole } from '../shared/enterpriseAdmin';
import {
  computeThreeGroupFinancialLedger,
  maskBankAccountNumber,
  normalizeHubPaymentVerificationStatus,
} from '../shared/hubHybridPayment';
import { DEFAULT_ORDER_RESERVATION_TTL_MINUTES, getOrderReservationTtlMinutes } from './hubHybridPaymentHelpers';
import { emitAdminNotification } from './enterpriseNotifications';
import { createAndQueueBusinessNotification } from './notificationEngine';
import { getCentralPricingPolicy } from './centralPricingHelpers';
import {
  requireAuth,
  requireSameOriginForCookieMutation,
  resolveSessionUser,
  writeAuditLog,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';
import { resolveUserGrants } from './enterpriseAdminRoutes';
import { generatePartnerCode } from './auth';
import {
  getAffiliateAttributionSettings,
  isSelfReferralByIdentity,
  saveAffiliateAttributionSettings,
} from './affiliateAttributionHelpers';
import {
  evaluateHistoricalOrderForCommissionAudit,
  type HistoricalAttributedSkippedRow,
  type HistoricalCommissionCandidateRow,
} from '../shared/historicalCommissionReconciliation';

function generateFinanceCode(prefix: string): string {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${d}-${rand}`;
}

export async function writeFinancialAuditLog(
  db: DbInstance,
  params: {
    actorUserId: string | null;
    actorRole?: string | null;
    eventType: string;
    action: string;
    targetTable: string;
    targetId?: string | null;
    amount?: number | null;
    currency?: string | null;
    details?: Record<string, unknown>;
  }
) {
  try {
    await db.insert(financialAuditLogs).values({
      id: crypto.randomUUID(),
      actorUserId: params.actorUserId,
      actorRole: params.actorRole ?? null,
      eventType: params.eventType,
      action: params.action,
      targetTable: params.targetTable,
      targetId: params.targetId ?? null,
      amount: params.amount ?? null,
      currency: params.currency ?? 'IDR',
      detailsJson: params.details ? JSON.stringify(params.details) : null,
    });
  } catch {
    // Non-fatal financial audit write
  }
}

export async function recordDirectReferralRelationshipInTx(
  tx: Parameters<Parameters<DbInstance['transaction']>[0]>[0],
  params: {
    referrerUserId: string;
    referrerMemberId: string;
    referredUserId: string;
    referredMemberId: string;
    attributionSource?: string;
    notes?: string | null;
  }
) {
  const existing = await tx
    .select({ id: referralRelationships.id })
    .from(referralRelationships)
    .where(eq(referralRelationships.referredUserId, params.referredUserId))
    .limit(1);

  const check = validateDirectReferralPair({
    referrerUserId: params.referrerUserId,
    referredUserId: params.referredUserId,
    referrerMemberId: params.referrerMemberId,
    referredMemberId: params.referredMemberId,
    existingReferrerForReferred: existing[0]?.id ?? null,
  });
  if (!check.valid) {
    throw new Error(check.reason ?? 'Relasi referral langsung tidak valid.');
  }

  await tx.insert(referralRelationships).values({
    id: crypto.randomUUID(),
    referrerUserId: params.referrerUserId,
    referrerMemberId: params.referrerMemberId,
    referredUserId: params.referredUserId,
    referredMemberId: params.referredMemberId,
    status: 'active',
    attributionSource: params.attributionSource ?? 'registration',
    notes: params.notes ?? null,
  });
}

async function ensureWalletExistsInTx(
  tx: Parameters<Parameters<DbInstance['transaction']>[0]>[0],
  partnerId: string,
  userId: string,
  currency = 'IDR'
) {
  const existing = await tx
    .select()
    .from(partnerWallets)
    .where(eq(partnerWallets.partnerId, partnerId))
    .limit(1);
  if (existing.length > 0) {
    return existing[0];
  }
  const walletId = crypto.randomUUID();
  await tx.insert(partnerWallets).values({
    id: walletId,
    partnerId,
    userId,
    currency,
    availableBalance: 0,
    pendingBalance: 0,
    reservedBalance: 0,
    totalCredited: 0,
    totalDebited: 0,
    status: 'active',
  });
  const created = await tx
    .select()
    .from(partnerWallets)
    .where(eq(partnerWallets.id, walletId))
    .limit(1);
  return created[0];
}

async function recalculateAndSyncWalletInTx(
  tx: Parameters<Parameters<DbInstance['transaction']>[0]>[0],
  walletId: string,
  partnerId: string,
  nowIso: string
) {
  const [ledgerRows, commRows] = await Promise.all([
    tx
      .select({
        transactionType: walletLedger.transactionType,
        amount: walletLedger.amount,
      })
      .from(walletLedger)
      .where(eq(walletLedger.walletId, walletId))
      .orderBy(asc(sql`rowid`)),
    tx
      .select({
        status: commissionRecords.status,
        commissionAmount: commissionRecords.commissionAmount,
      })
      .from(commissionRecords)
      .where(eq(commissionRecords.partnerId, partnerId)),
  ]);

  const pendingCommSum = commRows
    .filter((c) => c.status === 'pending_review' || c.status === 'approved')
    .reduce((sum, c) => sum + Math.max(0, Number(c.commissionAmount || 0)), 0);

  const derived = deriveWalletBalancesFromLedger(ledgerRows, pendingCommSum);

  await tx
    .update(partnerWallets)
    .set({
      availableBalance: derived.availableBalance,
      pendingBalance: derived.pendingBalance,
      reservedBalance: derived.reservedBalance,
      totalCredited: derived.totalCredited,
      totalDebited: derived.totalDebited,
      lastLedgerEntryAt: nowIso,
      updatedAt: nowIso,
    })
    .where(eq(partnerWallets.id, walletId));

  return derived;
}

async function getDefaultAffiliateRateSetting(db: DbInstance): Promise<number> {
  const rows = await db
    .select({ valueJson: systemSettings.valueJson })
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, 'affiliate.default_commission_rate_bps'))
    .limit(1);
  let raw: unknown = OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS;
  if (rows[0]?.valueJson != null) {
    try {
      raw = JSON.parse(rows[0].valueJson);
    } catch {
      raw = rows[0].valueJson;
    }
  }
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 5000) {
    return parsed;
  }
  return OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS;
}

async function getAffiliateBudgetCapSetting(db: DbInstance): Promise<number | null> {
  const rows = await db
    .select({ valueJson: systemSettings.valueJson })
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, 'finance.affiliate_commission_budget_idr'))
    .limit(1);
  if (!rows[0]?.valueJson) return null;
  try {
    const parsed = JSON.parse(rows[0].valueJson);
    if (parsed == null) return null;
    const num = Math.round(Number(parsed));
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

async function loadHubCentricFinanceLedger(db: DbInstance) {
  const [
    hubPartners,
    hubProfileRows,
    procRows,
    pkgOrderRows,
    allOrders,
    allPayments,
    allOrderItems,
    allCommissions,
    allAffiliates,
    allPayoutRequests,
    allSettBatches,
    affiliateBudgetCapIdr,
    orderReservationTtlMinutes,
  ] = await Promise.all([
    db
      .select({
        id: partnerProfiles.id,
        partnerCode: partnerProfiles.partnerCode,
        businessName: partnerProfiles.businessName,
        cityProvince: partnerProfiles.cityProvince,
        verificationStatus: partnerProfiles.verificationStatus,
      })
      .from(partnerProfiles)
      .where(eq(partnerProfiles.partnerTier, 'dgoinks_hub')),
    db.select().from(hubProfiles),
    db.select().from(hubProcurementOrders),
    db.select().from(resellerPackageOrders),
    db.select().from(orders),
    db.select().from(payments),
    db.select().from(orderItems),
    db.select().from(commissionRecords),
    db.select().from(affiliateProfiles),
    db.select().from(affiliatePayoutRequests),
    db.select({ id: settlementBatches.id, partnerId: settlementBatches.partnerId }).from(settlementBatches),
    getAffiliateBudgetCapSetting(db),
    getOrderReservationTtlMinutes(db),
  ]);

  const hubPartnerSet = new Set(hubPartners.map((h) => h.id));
  const hubProfileByPartnerId = new Map(hubProfileRows.map((hp) => [hp.partnerProfileId, hp]));
  const payByOrderId = new Map(allPayments.map((p) => [p.orderId, p]));
  const itemsByOrderId = new Map<string, Array<typeof orderItems.$inferSelect>>();
  for (const it of allOrderItems) {
    const list = itemsByOrderId.get(it.orderId) ?? [];
    list.push(it);
    itemsByOrderId.set(it.orderId, list);
  }

  // Group 1: Company HQ PT AINK JAYA SEJAHTERA Inflows
  const hqProcurementOrdersCount = procRows.filter(
    (po) => !['CANCELLED', 'REJECTED'].includes(String(po.status).toUpperCase())
  ).length;
  const hqProcurementPaidRevenue = procRows
    .filter((po) => String(po.paymentStatus).toUpperCase() === 'PAID')
    .reduce((sum, po) => sum + Math.max(0, Number(po.totalAmount || 0)), 0);
  const hqProcurementPendingValue = procRows
    .filter(
      (po) =>
        String(po.paymentStatus).toUpperCase() !== 'PAID' &&
        !['CANCELLED', 'REJECTED'].includes(String(po.status).toUpperCase())
    )
    .reduce((sum, po) => sum + Math.max(0, Number(po.totalAmount || 0)), 0);
  const hqPackagePaidRevenue = pkgOrderRows
    .filter((pkg) => pkg.paymentStatus === 'paid')
    .reduce((sum, pkg) => sum + Math.max(0, Number(pkg.totalAmountSnapshot || 0)), 0);

  // Group 2: DGOINKS Hub Direct Sales (Non-Corporate Cashflow)
  let hubPosPaidSales = 0;
  let hubOnlinePaidSales = 0;
  let hubPendingVerificationTotal = 0;
  let hubTotalRefunds = 0;
  let hubRecordedCogs = 0;
  let cogsItemCount = 0;
  let totalPaidHubItemsCount = 0;

  type HubStatsBucket = {
    directSalesVerifiedTotal: number;
    posSalesTotal: number;
    websiteSalesTotal: number;
    pendingVerificationTotal: number;
    refundedTotal: number;
    recordedCogsTotal: number;
    hqProcurementPaidTotal: number;
  };
  const perHubStats = new Map<string, HubStatsBucket>();
  const getBucket = (partnerId: string): HubStatsBucket => {
    const existing = perHubStats.get(partnerId);
    if (existing) return existing;
    const init: HubStatsBucket = {
      directSalesVerifiedTotal: 0,
      posSalesTotal: 0,
      websiteSalesTotal: 0,
      pendingVerificationTotal: 0,
      refundedTotal: 0,
      recordedCogsTotal: 0,
      hqProcurementPaidTotal: 0,
    };
    perHubStats.set(partnerId, init);
    return init;
  };

  for (const po of procRows) {
    if (String(po.paymentStatus).toUpperCase() === 'PAID' && po.hubPartnerId) {
      getBucket(po.hubPartnerId).hqProcurementPaidTotal += Math.max(0, Number(po.totalAmount || 0));
    }
  }

  for (const ord of allOrders) {
    if (ord.orderChannel === 'registration_fee') continue;
    const partnerId = ord.fulfillmentPartnerId;
    if (!partnerId || !hubPartnerSet.has(partnerId)) continue;
    const pay = payByOrderId.get(ord.id);
    const bucket = getBucket(partnerId);

    if (ord.refundStatus === 'completed' || pay?.paymentStatus === 'refunded') {
      const refAmt = Math.max(0, Number(ord.refundAmount ?? ord.totalAmount ?? 0));
      hubTotalRefunds += refAmt;
      bucket.refundedTotal += refAmt;
      continue;
    }

    if (pay?.paymentStatus === 'pending_verification') {
      const amt = Math.max(0, Number(ord.totalAmount || 0));
      hubPendingVerificationTotal += amt;
      bucket.pendingVerificationTotal += amt;
      continue;
    }

    if (pay?.paymentStatus === 'paid' && ord.orderStatus !== 'cancelled') {
      const amt = Math.max(0, Number(ord.totalAmount || 0));
      bucket.directSalesVerifiedTotal += amt;
      if (ord.orderChannel === 'hub_pos') {
        hubPosPaidSales += amt;
        bucket.posSalesTotal += amt;
      } else {
        hubOnlinePaidSales += amt;
        bucket.websiteSalesTotal += amt;
      }
      const items = itemsByOrderId.get(ord.id) ?? [];
      for (const it of items) {
        totalPaidHubItemsCount += 1;
        if (it.hubPurchaseCostSnapshot != null) {
          cogsItemCount += 1;
          const lineCogs = Math.max(0, Number(it.hubPurchaseCostSnapshot));
          hubRecordedCogs += lineCogs;
          bucket.recordedCogsTotal += lineCogs;
        }
      }
    }
  }

  // Group 3: Affiliate 5% HQ Liability
  const affiliatePendingAmount = allCommissions
    .filter((c) => c.status === 'pending_review')
    .reduce((sum, c) => sum + Math.max(0, Number(c.commissionAmount || 0)), 0);
  const affiliateApprovedAmount = allCommissions
    .filter((c) => (c.status === 'approved' || c.status === 'credited') && !c.paidAt)
    .reduce((sum, c) => sum + Math.max(0, Number(c.commissionAmount || 0)), 0);
  const affiliatePaidOutAmount = allPayoutRequests
    .filter((p) => p.status === 'paid')
    .reduce((sum, p) => sum + Math.max(0, Number(p.requestedAmount || 0)), 0);

  const hubPaidCustomerGrossSales = hubPosPaidSales + hubOnlinePaidSales;
  const ledger = computeThreeGroupFinancialLedger({
    hqProcurementPaidRevenue,
    hqProcurementPendingValue,
    hqPackagePaidRevenue,
    hubPaidCustomerGrossSales,
    hubPosPaidSales,
    hubOnlinePaidSales,
    hubRecordedCogs,
    hubTotalRefunds,
    affiliatePendingAmount,
    affiliateApprovedAmount,
    affiliatePaidOutAmount,
    affiliateBudgetCapIdr,
  });

  const cogsBasisStatus =
    totalPaidHubItemsCount === 0
      ? 'no_sales_yet'
      : cogsItemCount === totalPaidHubItemsCount
        ? 'full'
        : cogsItemCount > 0
          ? 'partial'
          : 'missing';

  const hubsSummary = hubPartners.map((h) => {
    const hp = hubProfileByPartnerId.get(h.id);
    const verStatus = normalizeHubPaymentVerificationStatus(hp?.paymentVerificationStatus);
    const stats = getBucket(h.id);
    const grossMarginTotal =
      Math.max(0, stats.directSalesVerifiedTotal - stats.refundedTotal) - stats.recordedCogsTotal;
    return {
      partnerId: h.id,
      partnerCode: h.partnerCode,
      businessName: h.businessName,
      cityProvince: h.cityProvince,
      operationalStatus: hp?.operationalStatus ?? h.verificationStatus,
      paymentVerificationStatus: verStatus,
      isPersonalAccount: Boolean(hp?.paymentIsPersonalAccount),
      personalAccountApprovedByAdmin: Boolean(hp?.paymentPersonalAccountApprovedByUserId),
      maskedPaymentSummary: hp?.paymentBankName
        ? `${hp.paymentBankName} ${maskBankAccountNumber(hp.paymentAccountNumber) ?? ''}${hp.paymentQrisMerchantId ? ' + QRIS' : ''}`
        : hp?.paymentQrisMerchantId
          ? `QRIS (${hp.paymentQrisMerchantId})`
          : 'Belum dikonfigurasi',
      hqProcurementPaidTotal: stats.hqProcurementPaidTotal,
      directSalesVerifiedTotal: stats.directSalesVerifiedTotal,
      posSalesTotal: stats.posSalesTotal,
      websiteSalesTotal: stats.websiteSalesTotal,
      pendingVerificationTotal: stats.pendingVerificationTotal,
      refundedTotal: stats.refundedTotal,
      recordedCogsTotal: stats.recordedCogsTotal,
      grossMarginTotal,
      affiliateCommissionDeductedFromHubTotal: 0,
      hqSettlementOwedToHubs: 0,
    };
  });

  const activeHubsCount = hubPartners.filter((h) => {
    const hp = hubProfileByPartnerId.get(h.id);
    return (hp?.operationalStatus ?? '').toUpperCase() === 'ACTIVE' || h.verificationStatus === 'approved';
  }).length;
  const verifiedPaymentHubsCount = hubsSummary.filter((h) => h.paymentVerificationStatus === 'VERIFIED').length;
  const pendingHubPaymentVerificationsCount = hubsSummary.filter(
    (h) => h.paymentVerificationStatus === 'PENDING_VERIFICATION'
  ).length;
  const unverifiedPaymentHubsCount = hubsSummary.length - verifiedPaymentHubsCount;
  const hubSettlementBatchesCount = allSettBatches.filter((b) => hubPartnerSet.has(b.partnerId)).length;

  return {
    ledger,
    cogsBasisStatus,
    cogsNote:
      cogsBasisStatus === 'full'
        ? 'HPP/COGS tercatat penuh per item dari harga tebus PO Hub ke Pusat.'
        : cogsBasisStatus === 'partial'
          ? 'Sebagian transaksi lama belum memiliki snapshot HPP item; hanya item ber-snapshot yang dihitung.'
          : cogsBasisStatus === 'no_sales_yet'
            ? 'Belum ada penjualan pelanggan Hub terverifikasi.'
            : 'Snapshot HPP belum tersedia untuk item terjual.',
    hubsSummary,
    reservationTtlMinutes: orderReservationTtlMinutes ?? DEFAULT_ORDER_RESERVATION_TTL_MINUTES,
    metrics: {
      activeHubsCount,
      verifiedPaymentHubsCount,
      unverifiedPaymentHubsCount,
      pendingHubPaymentVerificationsCount,
      hqProcurementOrdersCount,
      hqProcurementPaidTotal: hqProcurementPaidRevenue,
      hubDirectSalesVerifiedTotal: hubPaidCustomerGrossSales,
      hubDirectSalesPosTotal: hubPosPaidSales,
      hubDirectSalesWebsiteTotal: hubOnlinePaidSales,
      hubPendingVerificationTotal,
      hubRefundedTotal: hubTotalRefunds,
      hubVerifiedGrossMarginTotal: ledger.group2HubDirectSales.hubGrossMargin,
      activeAffiliatesCount: allAffiliates.filter(
        (a) => String(a.activationStatus).toUpperCase() === 'ACTIVE'
      ).length,
      affiliatePendingCommissionTotal: affiliatePendingAmount,
      affiliateApprovedCommissionTotal: affiliateApprovedAmount,
      affiliatePaidPayoutTotal: affiliatePaidOutAmount,
      affiliateCommissionDeductedFromHubTotal: 0,
      affiliateBudgetCapIdr,
      hqSettlementOwedToHubs: 0,
      hqCustomerSalesSettlementBatches: hubSettlementBatchesCount,
    },
  };
}

/**
 * Evaluates verified paid order against ONLY active, approved, non-MLM commission policies.
 * Enforces Net Eligible Product Sales exclusions (shipping, tax, service fee, transaction fee,
 * discounts, ineligible products, cancelled/refunded orders) and strictly 1 referral commission per order.
 */
export async function evaluateAndRecordOrderCommissions(
  db: DbInstance,
  orderId: string,
  actorUserId: string | null
): Promise<{ createdCount: number; skippedReason?: string }> {
  const [
    orderRows,
    orderItemRowsWithProd,
    payRows,
    activePoliciesRaw,
    existingCommissions,
    defaultAffiliateRateBps,
    attrPolicy,
    centralPricingPolicy,
  ] = await Promise.all([
    db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
    db
      .select({
        productId: orderItems.productId,
        productName: orderItems.productNameSnapshot,
        quantity: orderItems.quantity,
        lineTotalAmount: orderItems.lineTotalAmount,
        affiliateEligibleSnapshot: orderItems.affiliateEligibleSnapshot,
        commissionRateBpsSnapshot: orderItems.commissionRateBpsSnapshot,
        prodAffiliateEligible: products.affiliateEligible,
        prodCommissionEligibilityStatus: products.commissionEligibilityStatus,
        prodCommissionRateBps: products.commissionRateBps,
      })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(eq(orderItems.orderId, orderId)),
    db.select().from(payments).where(eq(payments.orderId, orderId)),
    db
      .select()
      .from(commissionPolicies)
      .where(and(eq(commissionPolicies.policyStatus, 'active'), eq(commissionPolicies.mlmProhibited, true))),
    db.select().from(commissionRecords).where(eq(commissionRecords.sourceOrderId, orderId)),
    getDefaultAffiliateRateSetting(db),
    getAffiliateAttributionSettings(db),
    getCentralPricingPolicy(db),
  ]);

  if (orderRows.length === 0) {
    return { createdCount: 0, skippedReason: 'Order not found.' };
  }
  const order = orderRows[0];

  if (order.orderChannel === 'registration_fee') {
    return { createdCount: 0, skippedReason: 'Biaya registrasi mitra tidak menghasilkan komisi.' };
  }

  if (activePoliciesRaw.length === 0) {
    return { createdCount: 0, skippedReason: 'Tidak ada kebijakan komisi aktif yang disetujui.' };
  }

  // Prioritize explicit custom policies over the corporate default policy so custom policies apply cleanly
  // while preserving strictly 1 direct referral affiliate commission per order.
  const activePolicies = [...activePoliciesRaw].sort((a, b) => {
    const aIsDefault = a.code === 'OFFICIAL_AFFILIATE_5PCT' ? 1 : 0;
    const bIsDefault = b.code === 'OFFICIAL_AFFILIATE_5PCT' ? 1 : 0;
    return aIsDefault - bIsDefault;
  });

  const paidPayment = payRows.find((p) => p.paymentStatus === 'paid');
  if (!paidPayment) {
    return { createdCount: 0, skippedReason: 'Pembayaran pesanan belum berstatus lunas (paid).' };
  }
  if (order.orderStatus === 'cancelled' || order.orderStatus === 'returned') {
    return { createdCount: 0, skippedReason: 'Pesanan dibatalkan atau diretur.' };
  }

  const existingKeys = new Set(existingCommissions.map((c) => c.idempotencyKey));
  const policyById = new Map(activePolicies.map((p) => [p.id, p]));
  const directReferralPaidPartners = new Set<string>();
  for (const existingComm of existingCommissions) {
    if (existingComm.status === 'cancelled' || existingComm.status === 'rejected') continue;
    const existingPol = existingComm.policyId ? policyById.get(existingComm.policyId) : null;
    if (
      existingComm.policyId === 'comm_policy_affiliate_official_5pct' ||
      existingPol?.applicableTransactionType === 'direct_referral_sale'
    ) {
      directReferralPaidPartners.add(existingComm.partnerId);
    }
  }

  // Identify up to three legitimate direct attribution relationships (all single-level, zero MLM):
  // 1) Direct Referrer Partner (from referral_relationships / users.referredByMemberId)
  // 2) Fulfillment Partner (fulfillmentPartnerId)
  // 3) Buyer's own approved Partner profile (if purchasing on partner_order)
  type CandidateAttribution = {
    partnerId: string;
    partnerUserId: string;
    partnerTier: string;
    partnerVerificationStatus: string;
    hasDirectReferralLink: boolean;
    referralRelationshipId: string | null;
    isPartnerFulfillment: boolean;
    isPartnerOwnOrder: boolean;
    affiliateCode: string | null;
    affiliateLinkId: string | null;
  };

  const candidates = new Map<string, CandidateAttribution>();

  const upsertCandidate = async (
    partnerRow: typeof partnerProfiles.$inferSelect,
    flags: Partial<
      Pick<
        CandidateAttribution,
        | 'hasDirectReferralLink'
        | 'referralRelationshipId'
        | 'isPartnerFulfillment'
        | 'isPartnerOwnOrder'
        | 'affiliateCode'
        | 'affiliateLinkId'
      >
    >
  ) => {
    const existing = candidates.get(partnerRow.id) ?? {
      partnerId: partnerRow.id,
      partnerUserId: partnerRow.userId,
      partnerTier: partnerRow.partnerTier,
      partnerVerificationStatus: partnerRow.verificationStatus,
      hasDirectReferralLink: false,
      referralRelationshipId: null,
      isPartnerFulfillment: false,
      isPartnerOwnOrder: false,
      affiliateCode: null,
      affiliateLinkId: null,
    };
    candidates.set(partnerRow.id, {
      ...existing,
      hasDirectReferralLink: existing.hasDirectReferralLink || Boolean(flags.hasDirectReferralLink),
      referralRelationshipId: flags.referralRelationshipId ?? existing.referralRelationshipId,
      isPartnerFulfillment: existing.isPartnerFulfillment || Boolean(flags.isPartnerFulfillment),
      isPartnerOwnOrder: existing.isPartnerOwnOrder || Boolean(flags.isPartnerOwnOrder),
      affiliateCode: flags.affiliateCode ?? existing.affiliateCode,
      affiliateLinkId: flags.affiliateLinkId ?? existing.affiliateLinkId,
    });
  };

  const buyerIdentityRow = order.buyerUserId
    ? (
        await db
          .select({
            id: users.id,
            email: users.email,
            phoneWhatsapp: users.phoneWhatsapp,
            referredByMemberId: users.referredByMemberId,
          })
          .from(users)
          .where(eq(users.id, order.buyerUserId))
          .limit(1)
      )[0] ?? null
    : null;
  const buyerEmailForGuard = buyerIdentityRow?.email ?? order.guestEmail ?? null;
  const buyerPhoneForGuard = buyerIdentityRow?.phoneWhatsapp ?? order.guestPhone ?? null;

  // Exclusive Level-1 Direct Referral Attribution:
  // 1) Order carries explicit affiliate link attribution (orders.affiliateUserId) -> wins 100%, NEVER double-pays signup referrer
  let hasOrderLinkReferral = false;
  if (order.affiliateUserId && order.affiliateUserId !== order.buyerUserId) {
    const [affRows, affPartnerRows, affOwnerRows] = await Promise.all([
      db
        .select()
        .from(affiliateProfiles)
        .where(eq(affiliateProfiles.userId, order.affiliateUserId))
        .limit(1),
      db
        .select()
        .from(partnerProfiles)
        .where(eq(partnerProfiles.userId, order.affiliateUserId))
        .limit(1),
      db
        .select({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          phoneWhatsapp: users.phoneWhatsapp,
        })
        .from(users)
        .where(eq(users.id, order.affiliateUserId))
        .limit(1),
    ]);

    const selfCheck = isSelfReferralByIdentity({
      affiliateUserId: order.affiliateUserId,
      affiliateEmail: affOwnerRows[0]?.email,
      affiliatePhone: affOwnerRows[0]?.phoneWhatsapp,
      buyerUserId: order.buyerUserId,
      buyerEmail: buyerEmailForGuard,
      buyerPhone: buyerPhoneForGuard,
    });

    if (String(affRows[0]?.activationStatus ?? '').toUpperCase() === 'ACTIVE' && !selfCheck.isSelf) {
      let partnerProfileRow = affPartnerRows[0] ?? null;
      if (!partnerProfileRow) {
        const createdPartnerId = crypto.randomUUID();
        const partnerCode = generatePartnerCode('reseller');
        await db.insert(partnerProfiles).values({
          id: createdPartnerId,
          userId: order.affiliateUserId,
          partnerCode,
          partnerTier: 'reseller',
          businessName: affOwnerRows[0]?.fullName || `Affiliate ${affRows[0].affiliateCode}`,
          contactPerson: affOwnerRows[0]?.fullName || 'Affiliate DGOINKS',
          phoneWhatsapp: affOwnerRows[0]?.phoneWhatsapp || '-',
          cityProvince: 'Indonesia',
          verificationStatus: 'approved',
          approvedAt: new Date().toISOString(),
        });
        const insertedPartner = await db
          .select()
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, createdPartnerId))
          .limit(1);
        partnerProfileRow = insertedPartner[0] ?? null;
      }
      if (partnerProfileRow) {
        hasOrderLinkReferral = true;
        candidates.set(partnerProfileRow.id, {
          partnerId: partnerProfileRow.id,
          partnerUserId: partnerProfileRow.userId,
          partnerTier: 'reseller',
          partnerVerificationStatus: 'approved',
          hasDirectReferralLink: true,
          referralRelationshipId: null,
          isPartnerFulfillment: false,
          isPartnerOwnOrder: false,
          affiliateCode: order.affiliateCode ?? affRows[0].affiliateCode,
          affiliateLinkId: order.affiliateLinkId ?? null,
        });
      }
    }
  }

  // 2) Only fallback to member signup referral if NO order-level affiliate link exists & policy allows repeat purchase fallback
  if (order.buyerUserId) {
    if (!hasOrderLinkReferral && !order.affiliateUserId && attrPolicy.repeatPurchaseRule !== 'link_only') {
      const refRows = await db
        .select()
        .from(referralRelationships)
        .where(
          and(
            eq(referralRelationships.referredUserId, order.buyerUserId),
            eq(referralRelationships.status, 'active')
          )
        )
        .limit(1);

      let referrerUserId = refRows[0]?.referrerUserId ?? null;
      const referralRelId = refRows[0]?.id ?? null;

      if (!referrerUserId && buyerIdentityRow?.referredByMemberId) {
        const uRefRows = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.memberId, buyerIdentityRow.referredByMemberId))
          .limit(1);
        referrerUserId = uRefRows[0]?.id ?? null;
      }

      if (referrerUserId && referrerUserId !== order.buyerUserId) {
        const [refPartnerRows, refAffRows, refOwnerRows] = await Promise.all([
          db
            .select()
            .from(partnerProfiles)
            .where(eq(partnerProfiles.userId, referrerUserId))
            .limit(1),
          db
            .select({
              affiliateCode: affiliateProfiles.affiliateCode,
              activationStatus: affiliateProfiles.activationStatus,
            })
            .from(affiliateProfiles)
            .where(eq(affiliateProfiles.userId, referrerUserId))
            .limit(1),
          db
            .select({ email: users.email, phoneWhatsapp: users.phoneWhatsapp })
            .from(users)
            .where(eq(users.id, referrerUserId))
            .limit(1),
        ]);
        const refSelfCheck = isSelfReferralByIdentity({
          affiliateUserId: referrerUserId,
          affiliateEmail: refOwnerRows[0]?.email,
          affiliatePhone: refOwnerRows[0]?.phoneWhatsapp,
          buyerUserId: order.buyerUserId,
          buyerEmail: buyerEmailForGuard,
          buyerPhone: buyerPhoneForGuard,
        });
        const affActiveOrNotAffiliate =
          refAffRows.length === 0 ||
          String(refAffRows[0].activationStatus ?? '').toUpperCase() === 'ACTIVE';
        if (refPartnerRows[0] && affActiveOrNotAffiliate && !refSelfCheck.isSelf) {
          await upsertCandidate(refPartnerRows[0], {
            hasDirectReferralLink: true,
            referralRelationshipId: referralRelId,
            affiliateCode: refAffRows[0]?.affiliateCode ?? null,
          });
        }
      }
    }

    const buyerPartnerRows = await db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, order.buyerUserId))
      .limit(1);
    if (buyerPartnerRows[0]) {
      await upsertCandidate(buyerPartnerRows[0], { isPartnerOwnOrder: true });
    }
  }

  if (order.fulfillmentPartnerId) {
    const fulPartnerRows = await db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.id, order.fulfillmentPartnerId))
      .limit(1);
    if (fulPartnerRows[0]) {
      await upsertCandidate(fulPartnerRows[0], { isPartnerFulfillment: true });
    }
  }

  if (candidates.size === 0) {
    return { createdCount: 0, skippedReason: 'Tidak ada mitra terverifikasi yang terkait langsung dengan pesanan ini.' };
  }

  let createdCount = 0;

  for (const cand of candidates.values()) {
    for (const pol of activePolicies) {
      if (
        pol.applicableTransactionType === 'direct_referral_sale' &&
        directReferralPaidPartners.has(cand.partnerId)
      ) {
        continue;
      }

      const decision = computeCommissionForTransaction({
        orderId: order.id,
        orderNumber: order.orderNumber,
        orderStatus: order.orderStatus,
        paymentStatus: paidPayment.paymentStatus,
        orderSubtotalAmount: order.subtotalAmount,
        orderShippingAmount: order.shippingCostAmount,
        orderDiscountAmount: order.discountAmount,
        orderTotalAmount: order.totalAmount,
        orderCreatedAt: order.createdAt,
        buyerUserId: order.buyerUserId,
        partnerId: cand.partnerId,
        partnerUserId: cand.partnerUserId,
        partnerTier: cand.partnerTier,
        partnerVerificationStatus: cand.partnerVerificationStatus,
        hasDirectReferralLink: cand.hasDirectReferralLink,
        isPartnerFulfillment: cand.isPartnerFulfillment,
        isPartnerOwnOrder: cand.isPartnerOwnOrder,
        policy: {
          id: pol.id,
          code: pol.code,
          policyStatus: pol.policyStatus,
          mlmProhibited: Boolean(pol.mlmProhibited),
          applicablePartnerTier: pol.applicablePartnerTier,
          applicableTransactionType: pol.applicableTransactionType,
          calculationBasis: pol.calculationBasis,
          commissionType: pol.commissionType,
          commissionRateBps: pol.commissionRateBps,
          fixedAmount: pol.fixedAmount,
          minOrderAmount: pol.minOrderAmount,
          maxLimitAmount: pol.maxLimitAmount,
          effectiveStartAt: pol.effectiveStartAt,
          effectiveEndAt: pol.effectiveEndAt,
          approvedByUserId: pol.approvedByUserId,
        },
        existingIdempotencyKeys: existingKeys,
      });

      if (!decision.eligible || decision.duplicate) {
        continue;
      }

      let finalEligibleBaseAmount = decision.eligibleBaseAmount;
      let finalCommissionAmount = decision.commissionAmount;
      let finalRateBpsApplied: number | null =
        pol.commissionType === 'percentage' ? pol.commissionRateBps : null;
      let finalExcludedAmount =
        Math.max(0, Number(order.shippingCostAmount || 0)) +
        Math.max(0, Number(order.taxAmount || 0)) +
        Math.max(0, Number(order.serviceFeeAmount || 0)) +
        Math.max(0, Number(order.transactionFeeAmount || 0)) +
        Math.max(0, Number(order.discountAmount || 0));
      let breakdownJson: string | null = null;

      if (pol.calculationBasis === 'net_eligible_product_sales') {
        if (orderItemRowsWithProd.length === 0) {
          continue;
        }
        const effectiveDefaultRate =
          pol.code === 'OFFICIAL_AFFILIATE_5PCT'
            ? defaultAffiliateRateBps
            : Number(pol.commissionRateBps ?? defaultAffiliateRateBps);

        const effectiveDiscountForCommission =
          centralPricingPolicy.promoAffiliateCalculationRule === 'before_promo_retail'
            ? 0
            : Number(order.discountAmount || 0);

        const netCalc = computeNetEligibleAffiliateCommission({
          items: orderItemRowsWithProd.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: Number(it.quantity || 0),
            lineTotalAmount: Number(it.lineTotalAmount || 0),
            affiliateEligible:
              it.affiliateEligibleSnapshot != null
                ? Boolean(it.affiliateEligibleSnapshot)
                : Boolean(it.prodAffiliateEligible),
            commissionEligibilityStatus:
              it.affiliateEligibleSnapshot != null
                ? it.affiliateEligibleSnapshot
                  ? 'eligible'
                  : 'ineligible'
                : String(it.prodCommissionEligibilityStatus ?? 'not_configured'),
            productCommissionRateBps:
              it.commissionRateBpsSnapshot ?? it.prodCommissionRateBps ?? null,
          })),
          orderDiscountAmount: effectiveDiscountForCommission,
          orderShippingAmount: order.shippingCostAmount,
          orderTaxAmount: order.taxAmount,
          orderServiceFeeAmount: order.serviceFeeAmount,
          orderTransactionFeeAmount: order.transactionFeeAmount,
          defaultRateBps: effectiveDefaultRate,
        });

        if (!netCalc.eligible || netCalc.commissionAmount <= 0) {
          continue;
        }
        if (pol.minOrderAmount > 0 && netCalc.eligibleBaseAmount < pol.minOrderAmount) {
          continue;
        }

        finalEligibleBaseAmount = netCalc.eligibleBaseAmount;
        finalExcludedAmount = netCalc.excludedAmount;
        finalRateBpsApplied = netCalc.effectiveRateBps;
        finalCommissionAmount =
          pol.maxLimitAmount != null && pol.maxLimitAmount > 0
            ? Math.min(netCalc.commissionAmount, pol.maxLimitAmount)
            : netCalc.commissionAmount;
        breakdownJson = JSON.stringify(netCalc.lineBreakdowns);
      } else {
        // Legacy custom calculationBasis: still exclude items explicitly marked 'ineligible'
        const explicitIneligibleSum = orderItemRowsWithProd
          .filter((it) => it.prodCommissionEligibilityStatus === 'ineligible')
          .reduce((s, it) => s + Math.max(0, Number(it.lineTotalAmount || 0)), 0);
        if (explicitIneligibleSum > 0 && pol.calculationBasis !== 'order_total') {
          finalEligibleBaseAmount = Math.max(0, finalEligibleBaseAmount - explicitIneligibleSum);
          finalExcludedAmount += explicitIneligibleSum;
          if (finalEligibleBaseAmount <= 0) continue;
          if (pol.commissionType === 'percentage' && pol.commissionRateBps) {
            finalCommissionAmount = Math.round(
              (finalEligibleBaseAmount * pol.commissionRateBps) / 10000
            );
            if (pol.maxLimitAmount != null && pol.maxLimitAmount > 0) {
              finalCommissionAmount = Math.min(finalCommissionAmount, pol.maxLimitAmount);
            }
          }
          if (finalCommissionAmount <= 0) continue;
        }
      }

      const policyVersions = await db
        .select({ id: commissionPolicyVersions.id })
        .from(commissionPolicyVersions)
        .where(
          and(
            eq(commissionPolicyVersions.policyId, pol.id),
            eq(commissionPolicyVersions.versionNumber, pol.activeVersion)
          )
        )
        .limit(1);

      const commId = crypto.randomUUID();
      const commNumber = generateFinanceCode('COM');
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.insert(commissionRecords).values({
          id: commId,
          commissionNumber: commNumber,
          partnerId: cand.partnerId,
          partnerUserId: cand.partnerUserId,
          partnerTier: cand.partnerTier,
          sourceOrderId: order.id,
          sourceOrderNumber: order.orderNumber,
          sourcePaymentId: paidPayment.id,
          policyId: pol.id,
          policyVersionId: policyVersions[0]?.id ?? null,
          referralRelationshipId: cand.referralRelationshipId,
          commissionType: pol.commissionType,
          calculationBasis: pol.calculationBasis,
          eligibleBaseAmount: finalEligibleBaseAmount,
          excludedAmount: finalExcludedAmount,
          rateBpsApplied: finalRateBpsApplied,
          fixedAmountApplied: pol.commissionType === 'fixed_amount' ? pol.fixedAmount : null,
          commissionAmount: finalCommissionAmount,
          currency: order.currency,
          breakdownJson,
          idempotencyKey: decision.idempotencyKey,
          status: 'pending_review',
          calculatedAt: nowIso,
          affiliateCode: cand.affiliateCode ?? order.affiliateCode ?? null,
          affiliateLinkId: cand.affiliateLinkId ?? order.affiliateLinkId ?? null,
          affiliateClickId: cand.hasDirectReferralLink ? order.affiliateClickId ?? null : null,
          affiliateAttributionSource: cand.hasDirectReferralLink
            ? order.affiliateAttributionSource ?? (cand.referralRelationshipId ? 'member_referral' : null)
            : null,
          customerType:
            order.customerType === 'guest' || order.customerType === 'member'
              ? order.customerType
              : order.buyerUserId
                ? 'member'
                : 'guest',
          refundedAmount: 0,
        });

        await tx.insert(commissionStatusHistory).values({
          id: crypto.randomUUID(),
          commissionId: commId,
          fromStatus: null,
          toStatus: 'pending_review',
          actorUserId,
          reason: `Dihitung otomatis dari transaksi terverifikasi ${order.orderNumber} (Kebijakan: ${pol.code})`,
        });

        const wallet = await ensureWalletExistsInTx(tx, cand.partnerId, cand.partnerUserId, order.currency);
        await recalculateAndSyncWalletInTx(tx, wallet.id, cand.partnerId, nowIso);

        if (cand.partnerTier === 'reseller') {
          await tx
            .update(affiliateProfiles)
            .set({
              totalCommissionEarned: sql`${affiliateProfiles.totalCommissionEarned} + ${finalCommissionAmount}`,
              updatedAt: nowIso,
            })
            .where(eq(affiliateProfiles.userId, cand.partnerUserId));
        }
      });

      existingKeys.add(decision.idempotencyKey);
      if (pol.applicableTransactionType === 'direct_referral_sale') {
        directReferralPaidPartners.add(cand.partnerId);
      }
      createdCount += 1;

      await writeFinancialAuditLog(db, {
        actorUserId,
        eventType: 'commission',
        action: 'commission_calculated',
        targetTable: 'commission_records',
        targetId: commId,
        amount: finalCommissionAmount,
        currency: order.currency,
        details: {
          commissionNumber: commNumber,
          orderId: order.id,
          orderNumber: order.orderNumber,
          partnerId: cand.partnerId,
          policyCode: pol.code,
          eligibleBaseAmount: finalEligibleBaseAmount,
          excludedAmount: finalExcludedAmount,
          rateBpsApplied: finalRateBpsApplied,
        },
      });

      await createAndQueueBusinessNotification(db, {
        recipientUserId: cand.partnerUserId,
        category: 'finance',
        messageGroup: 'transactional',
        notificationType: 'commission_recorded',
        title: `Komisi ${commNumber} Tercatat (${order.orderNumber})`,
        message: `Komisi senilai Rp ${finalCommissionAmount.toLocaleString('id-ID')} dari pesanan ${order.orderNumber} tercatat berdasarkan kebijakan ${pol.code} (menunggu peninjauan).`,
        relatedEntityType: 'commission_records',
        relatedRecordId: commId,
        priority: 'normal',
        idempotencyKey: `comm_rec:${commId}:${cand.partnerUserId}`,
        emailTemplateKey: 'commission_status',
        whatsappTemplateKey: 'wa_commission_recorded',
        templateVariables: {
          commissionNumber: commNumber,
          orderNumber: order.orderNumber,
          amount: `Rp ${finalCommissionAmount.toLocaleString('id-ID')}`,
          status: 'pending_review',
        },
      });
    }
  }

  if (order.orderStatus === 'completed' || order.orderStatus === 'delivered') {
    await autoApproveCommissionOnOrderDelivered(db, order.id, actorUserId).catch(() => undefined);
  }

  return { createdCount };
}

/**
 * Cancels pending commissions or reverses already-credited commissions if an order is cancelled or returned.
 */
export async function cancelOrReverseOrderCommissions(
  db: DbInstance,
  orderId: string,
  actorUserId: string | null,
  reason: string
): Promise<{ cancelledCount: number; reversedCount: number }> {
  const existing = await db
    .select()
    .from(commissionRecords)
    .where(eq(commissionRecords.sourceOrderId, orderId));

  if (existing.length === 0) {
    return { cancelledCount: 0, reversedCount: 0 };
  }

  let cancelledCount = 0;
  let reversedCount = 0;
  const nowIso = new Date().toISOString();

  for (const comm of existing) {
    if (comm.status === 'cancelled' || comm.status === 'rejected' || comm.status === 'reversed') {
      continue;
    }

    if (comm.status === 'pending_review' || comm.status === 'approved') {
      await db.transaction(async (tx) => {
        await tx
          .update(commissionRecords)
          .set({ status: 'cancelled', decisionNotes: reason, updatedAt: nowIso })
          .where(eq(commissionRecords.id, comm.id));

        await tx.insert(commissionStatusHistory).values({
          id: crypto.randomUUID(),
          commissionId: comm.id,
          fromStatus: comm.status,
          toStatus: 'cancelled',
          actorUserId,
          reason,
        });

        const walletRows = await tx
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.partnerId, comm.partnerId))
          .limit(1);
        if (walletRows[0]) {
          await recalculateAndSyncWalletInTx(tx, walletRows[0].id, comm.partnerId, nowIso);
        }

        if (comm.partnerTier === 'reseller') {
          await tx
            .update(affiliateProfiles)
            .set({
              totalCommissionEarned: sql`MAX(0, ${affiliateProfiles.totalCommissionEarned} - ${comm.commissionAmount})`,
              updatedAt: nowIso,
            })
            .where(eq(affiliateProfiles.userId, comm.partnerUserId));
        }
      });

      cancelledCount += 1;
      await writeFinancialAuditLog(db, {
        actorUserId,
        eventType: 'commission',
        action: 'commission_cancelled_order',
        targetTable: 'commission_records',
        targetId: comm.id,
        amount: comm.commissionAmount,
        currency: comm.currency,
        details: { commissionNumber: comm.commissionNumber, orderId, reason },
      });

      await createAndQueueBusinessNotification(db, {
        recipientUserId: comm.partnerUserId,
        category: 'finance',
        messageGroup: 'transactional',
        notificationType: 'commission_cancelled',
        title: `Komisi ${comm.commissionNumber} Dibatalkan`,
        message: `Komisi ${comm.commissionNumber} dibatalkan karena: ${reason}.`,
        relatedEntityType: 'commission_records',
        relatedRecordId: comm.id,
        priority: 'normal',
        idempotencyKey: `comm_cancel:${comm.id}`,
        emailTemplateKey: 'commission_status',
        templateVariables: {
          commissionNumber: comm.commissionNumber,
          amount: `Rp ${comm.commissionAmount.toLocaleString('id-ID')}`,
          status: 'cancelled',
        },
      });
    } else if (comm.status === 'credited') {
      await db.transaction(async (tx) => {
        const wallet = await ensureWalletExistsInTx(tx, comm.partnerId, comm.partnerUserId, comm.currency);
        const beforeAvail = wallet.availableBalance;
        const afterAvail = beforeAvail - comm.commissionAmount;
        const ledgerId = crypto.randomUUID();

        await tx.insert(walletLedger).values({
          id: ledgerId,
          walletId: wallet.id,
          partnerId: comm.partnerId,
          entryNumber: generateFinanceCode('LDG'),
          transactionType: 'COMMISSION_REVERSAL',
          direction: 'debit',
          amount: comm.commissionAmount,
          balanceBeforeAvailable: beforeAvail,
          balanceAfterAvailable: afterAvail,
          balanceBeforeReserved: wallet.reservedBalance,
          balanceAfterReserved: wallet.reservedBalance,
          referenceType: 'commission_reversal',
          referenceId: comm.id,
          idempotencyKey: `REV:${comm.id}`,
          description: `Pembalikan komisi ${comm.commissionNumber}: ${reason}`,
          createdByUserId: actorUserId,
          approvedByUserId: actorUserId,
        });

        await tx
          .update(commissionRecords)
          .set({ status: 'reversed', decisionNotes: reason, updatedAt: nowIso })
          .where(eq(commissionRecords.id, comm.id));

        await tx.insert(commissionStatusHistory).values({
          id: crypto.randomUUID(),
          commissionId: comm.id,
          fromStatus: 'credited',
          toStatus: 'reversed',
          actorUserId,
          reason,
        });

        await recalculateAndSyncWalletInTx(tx, wallet.id, comm.partnerId, nowIso);

        if (comm.partnerTier === 'reseller') {
          await tx
            .update(affiliateProfiles)
            .set({
              totalCommissionEarned: sql`MAX(0, ${affiliateProfiles.totalCommissionEarned} - ${comm.commissionAmount})`,
              updatedAt: nowIso,
            })
            .where(eq(affiliateProfiles.userId, comm.partnerUserId));
        }
      });

      reversedCount += 1;
      await writeFinancialAuditLog(db, {
        actorUserId,
        eventType: 'commission',
        action: 'commission_reversed_order',
        targetTable: 'commission_records',
        targetId: comm.id,
        amount: comm.commissionAmount,
        currency: comm.currency,
        details: { commissionNumber: comm.commissionNumber, orderId, reason },
      });

      await createAndQueueBusinessNotification(db, {
        recipientUserId: comm.partnerUserId,
        category: 'finance',
        messageGroup: 'transactional',
        notificationType: 'commission_reversed',
        title: `Komisi ${comm.commissionNumber} Dibalikkan`,
        message: `Komisi ${comm.commissionNumber} sebesar Rp ${comm.commissionAmount.toLocaleString('id-ID')} dibalikkan karena: ${reason}.`,
        relatedEntityType: 'commission_records',
        relatedRecordId: comm.id,
        priority: 'high',
        idempotencyKey: `comm_rev_order:${comm.id}`,
        emailTemplateKey: 'commission_status',
        templateVariables: {
          commissionNumber: comm.commissionNumber,
          amount: `Rp ${comm.commissionAmount.toLocaleString('id-ID')}`,
          status: 'reversed',
        },
      });
    }
  }

  return { cancelledCount, reversedCount };
}

export async function partiallyReverseOrderCommissions(
  db: DbInstance,
  params: {
    orderId: string;
    refundDeltaAmount: number;
    orderTotalAmount: number;
    actorUserId: string | null;
    reason: string;
    idempotencyToken: string;
  }
): Promise<{ adjustedCount: number; totalCommissionReduced: number }> {
  if (params.orderTotalAmount <= 0 || params.refundDeltaAmount <= 0) {
    return { adjustedCount: 0, totalCommissionReduced: 0 };
  }
  const ratio = Math.min(1, params.refundDeltaAmount / params.orderTotalAmount);
  if (ratio >= 0.9999) {
    const full = await cancelOrReverseOrderCommissions(
      db,
      params.orderId,
      params.actorUserId,
      params.reason
    );
    return { adjustedCount: full.cancelledCount + full.reversedCount, totalCommissionReduced: 0 };
  }

  const existing = await db
    .select()
    .from(commissionRecords)
    .where(eq(commissionRecords.sourceOrderId, params.orderId));

  let adjustedCount = 0;
  let totalCommissionReduced = 0;
  const nowIso = new Date().toISOString();

  for (const comm of existing) {
    if (comm.status === 'cancelled' || comm.status === 'rejected' || comm.status === 'reversed') {
      continue;
    }
    const reduction = Math.min(comm.commissionAmount, Math.max(0, Math.round(comm.commissionAmount * ratio)));
    if (reduction <= 0) continue;

    const remaining = Math.max(0, comm.commissionAmount - reduction);
    if (remaining === 0) {
      await cancelOrReverseOrderCommissions(db, params.orderId, params.actorUserId, params.reason);
      adjustedCount += 1;
      totalCommissionReduced += comm.commissionAmount;
      continue;
    }

    const ledgerIdem = `PARTIAL_REV:${comm.id}:${params.idempotencyToken}`;
    const dupLedger = await db
      .select({ id: walletLedger.id })
      .from(walletLedger)
      .where(eq(walletLedger.idempotencyKey, ledgerIdem))
      .limit(1);
    if (dupLedger.length > 0) continue;

    await db.transaction(async (tx) => {
      await tx
        .update(commissionRecords)
        .set({
          commissionAmount: remaining,
          decisionNotes: `${comm.decisionNotes ? `${comm.decisionNotes} | ` : ''}Partial refund -Rp ${reduction.toLocaleString('id-ID')}: ${params.reason}`,
          updatedAt: nowIso,
        })
        .where(eq(commissionRecords.id, comm.id));

      if (comm.status === 'credited') {
        const wallet = await ensureWalletExistsInTx(tx, comm.partnerId, comm.partnerUserId, comm.currency);
        const beforeAvail = wallet.availableBalance;
        const afterAvail = beforeAvail - reduction;
        await tx.insert(walletLedger).values({
          id: crypto.randomUUID(),
          walletId: wallet.id,
          partnerId: comm.partnerId,
          entryNumber: generateFinanceCode('LDG'),
          transactionType: 'COMMISSION_REVERSAL',
          direction: 'debit',
          amount: reduction,
          balanceBeforeAvailable: beforeAvail,
          balanceAfterAvailable: afterAvail,
          balanceBeforeReserved: wallet.reservedBalance,
          balanceAfterReserved: wallet.reservedBalance,
          referenceType: 'commission_partial_reversal',
          referenceId: comm.id,
          idempotencyKey: ledgerIdem,
          description: `Pembalikan sebagian komisi ${comm.commissionNumber}: ${params.reason}`,
          createdByUserId: params.actorUserId,
          approvedByUserId: params.actorUserId,
        });
        await recalculateAndSyncWalletInTx(tx, wallet.id, comm.partnerId, nowIso);
      } else {
        const walletRows = await tx
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.partnerId, comm.partnerId))
          .limit(1);
        if (walletRows[0]) {
          await recalculateAndSyncWalletInTx(tx, walletRows[0].id, comm.partnerId, nowIso);
        }
      }

      await tx.insert(commissionStatusHistory).values({
        id: crypto.randomUUID(),
        commissionId: comm.id,
        fromStatus: comm.status,
        toStatus: comm.status,
        actorUserId: params.actorUserId,
        reason: `Penyesuaian partial refund -Rp ${reduction.toLocaleString('id-ID')}: ${params.reason}`,
      });

      if (comm.partnerTier === 'reseller') {
        await tx
          .update(affiliateProfiles)
          .set({
            totalCommissionEarned: sql`MAX(0, ${affiliateProfiles.totalCommissionEarned} - ${reduction})`,
            updatedAt: nowIso,
          })
          .where(eq(affiliateProfiles.userId, comm.partnerUserId));
      }
    });

    adjustedCount += 1;
    totalCommissionReduced += reduction;

    await writeFinancialAuditLog(db, {
      actorUserId: params.actorUserId,
      eventType: 'commission',
      action: 'commission_partial_reversed_refund',
      targetTable: 'commission_records',
      targetId: comm.id,
      amount: reduction,
      currency: comm.currency,
      details: {
        commissionNumber: comm.commissionNumber,
        orderId: params.orderId,
        reduction,
        remaining,
        reason: params.reason,
      },
    });
  }

  return { adjustedCount, totalCommissionReduced };
}

/**
 * Automatically approves and credits pending_review affiliate commissions when order delivery completes,
 * if affiliate.attribution_policy.autoApproveOnDelivery is enabled. Strictly idempotent per commission.
 */
export async function autoApproveCommissionOnOrderDelivered(
  db: DbInstance,
  orderId: string,
  actorUserId: string | null
): Promise<{ approvedCount: number }> {
  const attrPolicy = await getAffiliateAttributionSettings(db);
  if (!attrPolicy.autoApproveOnDelivery) {
    return { approvedCount: 0 };
  }

  const pendingComms = await db
    .select()
    .from(commissionRecords)
    .where(and(eq(commissionRecords.sourceOrderId, orderId), eq(commissionRecords.status, 'pending_review')));

  if (pendingComms.length === 0) {
    return { approvedCount: 0 };
  }

  const nowIso = new Date().toISOString();
  let approvedCount = 0;

  for (const comm of pendingComms) {
    const ledgerIdempotency = `COMM_CR:${comm.id}`;
    const existingLedger = await db
      .select({ id: walletLedger.id })
      .from(walletLedger)
      .where(eq(walletLedger.idempotencyKey, ledgerIdempotency))
      .limit(1);

    if (existingLedger.length > 0) {
      continue;
    }

    let credited = false;
    await db.transaction(async (tx) => {
      const wallet = await ensureWalletExistsInTx(tx, comm.partnerId, comm.partnerUserId, comm.currency);
      if (wallet.status === 'frozen') {
        return;
      }
      const beforeAvail = wallet.availableBalance;
      const afterAvail = beforeAvail + comm.commissionAmount;
      const ledgerId = crypto.randomUUID();

      await tx.insert(walletLedger).values({
        id: ledgerId,
        walletId: wallet.id,
        partnerId: comm.partnerId,
        entryNumber: generateFinanceCode('LDG'),
        transactionType: 'COMMISSION_CREDIT',
        direction: 'credit',
        amount: comm.commissionAmount,
        balanceBeforeAvailable: beforeAvail,
        balanceAfterAvailable: afterAvail,
        balanceBeforeReserved: wallet.reservedBalance,
        balanceAfterReserved: wallet.reservedBalance,
        referenceType: 'commission',
        referenceId: comm.id,
        idempotencyKey: ledgerIdempotency,
        description: `Kredit otomatis setelah pesanan terkirim (${comm.commissionNumber} · Order ${comm.sourceOrderNumber})`,
        createdByUserId: actorUserId,
        approvedByUserId: actorUserId,
      });

      await tx
        .update(commissionRecords)
        .set({
          status: 'credited',
          reviewedByUserId: actorUserId,
          reviewedAt: nowIso,
          approvedByUserId: actorUserId,
          approvedAt: nowIso,
          creditedLedgerId: ledgerId,
          decisionNotes: 'Disetujui otomatis setelah pesanan terkirim (delivered)',
          updatedAt: nowIso,
        })
        .where(eq(commissionRecords.id, comm.id));

      await tx.insert(commissionStatusHistory).values({
        id: crypto.randomUUID(),
        commissionId: comm.id,
        fromStatus: 'pending_review',
        toStatus: 'credited',
        actorUserId,
        reason: 'Disetujui otomatis setelah pesanan berstatus delivered',
      });

      await recalculateAndSyncWalletInTx(tx, wallet.id, comm.partnerId, nowIso);
      credited = true;
    });

    if (credited) {
      approvedCount += 1;
      await writeFinancialAuditLog(db, {
        actorUserId,
        eventType: 'commission',
        action: 'commission_auto_approved_on_delivery',
        targetTable: 'commission_records',
        targetId: comm.id,
        amount: comm.commissionAmount,
        currency: comm.currency,
        details: {
          commissionNumber: comm.commissionNumber,
          orderId,
        },
      });
      await createAndQueueBusinessNotification(db, {
        recipientUserId: comm.partnerUserId,
        category: 'commission',
        messageGroup: 'transactional',
        notificationType: 'commission_approved',
        title: `Komisi Affiliate ${comm.commissionNumber} Disetujui`,
        message: `Komisi sebesar Rp ${comm.commissionAmount.toLocaleString('id-ID')} dari pesanan ${comm.sourceOrderNumber} otomatis disetujui & dikreditkan setelah pesanan diterima pelanggan.`,
        relatedEntityType: 'commission_records',
        relatedRecordId: comm.id,
        priority: 'normal',
        idempotencyKey: `comm_auto_approved:${comm.id}`,
      }).catch(() => undefined);
    }
  }

  return { approvedCount };
}

/**
 * Pro-rates or fully reverses order commissions on verified product returns (partial or full).
 */
export async function adjustOrderCommissionsOnReturn(
  db: DbInstance,
  orderId: string,
  returnId: string,
  returnItemsList: Array<{
    orderItemId: string;
    quantityRequested: number;
    quantityApprovedRestock?: number;
    quantityDamaged?: number;
  }>,
  actorUserId: string | null,
  reason: string
): Promise<{ adjustedCount: number; reversedCount: number }> {
  const [commRows, orderRows, orderItemRows] = await Promise.all([
    db.select().from(commissionRecords).where(eq(commissionRecords.sourceOrderId, orderId)),
    db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
    db
      .select({
        id: orderItems.id,
        quantity: orderItems.quantity,
        lineTotalAmount: orderItems.lineTotalAmount,
        eligibleLineAmountSnapshot: orderItems.eligibleLineAmountSnapshot,
        affiliateEligibleSnapshot: orderItems.affiliateEligibleSnapshot,
        prodAffiliateEligible: products.affiliateEligible,
        prodCommissionEligibilityStatus: products.commissionEligibilityStatus,
      })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(eq(orderItems.orderId, orderId)),
  ]);

  if (commRows.length === 0 || orderRows.length === 0) {
    return { adjustedCount: 0, reversedCount: 0 };
  }

  const order = orderRows[0];
  const orderItemMap = new Map(orderItemRows.map((it) => [it.id, it]));

  let totalEligibleRaw = 0;
  let totalOrderEligibleQty = 0;
  for (const it of orderItemRows) {
    const isElig =
      it.affiliateEligibleSnapshot != null
        ? Boolean(it.affiliateEligibleSnapshot)
        : Boolean(it.prodAffiliateEligible && it.prodCommissionEligibilityStatus === 'eligible');
    if (isElig) {
      totalEligibleRaw += Math.max(0, Number(it.lineTotalAmount || 0));
      totalOrderEligibleQty += Math.max(0, Number(it.quantity || 0));
    }
  }

  const orderDiscount = Math.max(0, Number(order.discountAmount || 0));
  const netRatio =
    totalEligibleRaw > 0 && orderDiscount > 0
      ? Math.max(0, totalEligibleRaw - orderDiscount) / totalEligibleRaw
      : 1;

  let returnedEligibleAmount = 0;
  let totalReturnedEligibleQty = 0;
  for (const rItem of returnItemsList) {
    const oi = orderItemMap.get(rItem.orderItemId);
    if (!oi) continue;
    const isElig =
      oi.affiliateEligibleSnapshot != null
        ? Boolean(oi.affiliateEligibleSnapshot)
        : Boolean(oi.prodAffiliateEligible && oi.prodCommissionEligibilityStatus === 'eligible');
    if (!isElig) continue;
    const returnedQty = Math.min(
      Math.max(1, Number(oi.quantity || 1)),
      Math.max(
        0,
        Number(rItem.quantityApprovedRestock || 0) + Number(rItem.quantityDamaged || 0) ||
          Number(rItem.quantityRequested || 0)
      )
    );
    if (returnedQty <= 0) continue;
    const baseLine =
      oi.eligibleLineAmountSnapshot != null
        ? Math.max(0, Number(oi.eligibleLineAmountSnapshot))
        : Math.max(0, Number(oi.lineTotalAmount || 0));
    const unitGross = baseLine / Math.max(1, Number(oi.quantity || 1));
    returnedEligibleAmount += Math.round(unitGross * returnedQty * netRatio);
    totalReturnedEligibleQty += returnedQty;
  }

  if (returnedEligibleAmount <= 0) {
    return { adjustedCount: 0, reversedCount: 0 };
  }

  const isFullEligibleQtyReturn =
    totalOrderEligibleQty > 0 && totalReturnedEligibleQty >= totalOrderEligibleQty;

  const nowIso = new Date().toISOString();
  let adjustedCount = 0;
  let reversedCount = 0;

  for (const comm of commRows) {
    if (['cancelled', 'rejected', 'reversed'].includes(comm.status)) {
      continue;
    }

    const currentBase = Math.max(0, Number(comm.eligibleBaseAmount || 0));
    const appliedReturn = isFullEligibleQtyReturn
      ? currentBase
      : Math.min(currentBase, returnedEligibleAmount);
    const newBase = Math.max(0, currentBase - appliedReturn);
    const newRefunded = Math.max(0, Number(comm.refundedAmount || 0)) + appliedReturn;

    if (comm.calculationBasis !== 'net_eligible_product_sales' || newBase <= 0) {
      // Full reversal or cancellation
      if (comm.status === 'pending_review' || comm.status === 'approved') {
        await db.transaction(async (tx) => {
          await tx
            .update(commissionRecords)
            .set({
              status: 'cancelled',
              refundedAmount: newRefunded,
              decisionNotes: reason,
              updatedAt: nowIso,
            })
            .where(eq(commissionRecords.id, comm.id));

          await tx.insert(commissionStatusHistory).values({
            id: crypto.randomUUID(),
            commissionId: comm.id,
            fromStatus: comm.status,
            toStatus: 'cancelled',
            actorUserId,
            reason,
          });

          const walletRows = await tx
            .select()
            .from(partnerWallets)
            .where(eq(partnerWallets.partnerId, comm.partnerId))
            .limit(1);
          if (walletRows[0]) {
            await recalculateAndSyncWalletInTx(tx, walletRows[0].id, comm.partnerId, nowIso);
          }
        });
        reversedCount += 1;
      } else if (comm.status === 'credited') {
        const revKey = `REV:${comm.id}`;
        const existingRev = await db
          .select({ id: walletLedger.id })
          .from(walletLedger)
          .where(eq(walletLedger.idempotencyKey, revKey))
          .limit(1);
        if (existingRev.length > 0) continue;

        await db.transaction(async (tx) => {
          const wallet = await ensureWalletExistsInTx(tx, comm.partnerId, comm.partnerUserId, comm.currency);
          const beforeAvail = wallet.availableBalance;
          const afterAvail = beforeAvail - comm.commissionAmount;

          await tx.insert(walletLedger).values({
            id: crypto.randomUUID(),
            walletId: wallet.id,
            partnerId: comm.partnerId,
            entryNumber: generateFinanceCode('LDG'),
            transactionType: 'COMMISSION_REVERSAL',
            direction: 'debit',
            amount: comm.commissionAmount,
            balanceBeforeAvailable: beforeAvail,
            balanceAfterAvailable: afterAvail,
            balanceBeforeReserved: wallet.reservedBalance,
            balanceAfterReserved: wallet.reservedBalance,
            referenceType: 'commission_reversal',
            referenceId: comm.id,
            idempotencyKey: revKey,
            description: `Pembalikan penuh komisi ${comm.commissionNumber}: ${reason}`,
            createdByUserId: actorUserId,
            approvedByUserId: actorUserId,
          });

          await tx
            .update(commissionRecords)
            .set({
              status: 'reversed',
              refundedAmount: newRefunded,
              decisionNotes: reason,
              updatedAt: nowIso,
            })
            .where(eq(commissionRecords.id, comm.id));

          await tx.insert(commissionStatusHistory).values({
            id: crypto.randomUUID(),
            commissionId: comm.id,
            fromStatus: 'credited',
            toStatus: 'reversed',
            actorUserId,
            reason,
          });

          if (comm.partnerTier === 'reseller') {
            await tx
              .update(affiliateProfiles)
              .set({
                totalCommissionEarned: sql`MAX(0, ${affiliateProfiles.totalCommissionEarned} - ${comm.commissionAmount})`,
                updatedAt: nowIso,
              })
              .where(eq(affiliateProfiles.userId, comm.partnerUserId));
          }

          await recalculateAndSyncWalletInTx(tx, wallet.id, comm.partnerId, nowIso);
        });
        reversedCount += 1;
      }

      await writeFinancialAuditLog(db, {
        actorUserId,
        eventType: 'commission',
        action: 'commission_full_return_reversed',
        targetTable: 'commission_records',
        targetId: comm.id,
        amount: comm.commissionAmount,
        currency: comm.currency,
        details: { returnId, orderId, refundedAmount: newRefunded, reason },
      });
    } else {
      // Partial return pro-rating
      const rateBps = Number(comm.rateBpsApplied ?? OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS);
      const newCommission = Math.round((newBase * rateBps) / 10000);
      const delta = Math.max(0, Number(comm.commissionAmount) - newCommission);
      const partKey = `PART_REV:${comm.id}:${returnId}`;

      const existingPart = await db
        .select({ id: walletLedger.id })
        .from(walletLedger)
        .where(eq(walletLedger.idempotencyKey, partKey))
        .limit(1);
      if (existingPart.length > 0) continue;

      await db.transaction(async (tx) => {
        if (comm.status === 'credited' && delta > 0) {
          const wallet = await ensureWalletExistsInTx(tx, comm.partnerId, comm.partnerUserId, comm.currency);
          const beforeAvail = wallet.availableBalance;
          const afterAvail = beforeAvail - delta;

          await tx.insert(walletLedger).values({
            id: crypto.randomUUID(),
            walletId: wallet.id,
            partnerId: comm.partnerId,
            entryNumber: generateFinanceCode('LDG'),
            transactionType: 'COMMISSION_REVERSAL',
            direction: 'debit',
            amount: delta,
            balanceBeforeAvailable: beforeAvail,
            balanceAfterAvailable: afterAvail,
            balanceBeforeReserved: wallet.reservedBalance,
            balanceAfterReserved: wallet.reservedBalance,
            referenceType: 'commission_reversal',
            referenceId: comm.id,
            idempotencyKey: partKey,
            description: `Penyesuaian komisi retur sebagian (${comm.commissionNumber}): -Rp ${delta.toLocaleString('id-ID')}`,
            createdByUserId: actorUserId,
            approvedByUserId: actorUserId,
          });
        }

        await tx
          .update(commissionRecords)
          .set({
            eligibleBaseAmount: newBase,
            refundedAmount: newRefunded,
            commissionAmount: newCommission,
            decisionNotes: reason,
            updatedAt: nowIso,
          })
          .where(eq(commissionRecords.id, comm.id));

        await tx.insert(commissionStatusHistory).values({
          id: crypto.randomUUID(),
          commissionId: comm.id,
          fromStatus: comm.status,
          toStatus: comm.status,
          actorUserId,
          reason: `Penyesuaian retur sebagian (${reason}): dasar Rp ${newBase.toLocaleString('id-ID')}, komisi Rp ${newCommission.toLocaleString('id-ID')}`,
        });

        if (comm.partnerTier === 'reseller' && delta > 0) {
          await tx
            .update(affiliateProfiles)
            .set({
              totalCommissionEarned: sql`MAX(0, ${affiliateProfiles.totalCommissionEarned} - ${delta})`,
              updatedAt: nowIso,
            })
            .where(eq(affiliateProfiles.userId, comm.partnerUserId));
        }

        const walletRows = await tx
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.partnerId, comm.partnerId))
          .limit(1);
        if (walletRows[0]) {
          await recalculateAndSyncWalletInTx(tx, walletRows[0].id, comm.partnerId, nowIso);
        }
      });

      adjustedCount += 1;
      await writeFinancialAuditLog(db, {
        actorUserId,
        eventType: 'commission',
        action: 'commission_partial_return_adjusted',
        targetTable: 'commission_records',
        targetId: comm.id,
        amount: delta,
        currency: comm.currency,
        details: {
          returnId,
          orderId,
          previousCommissionAmount: comm.commissionAmount,
          newCommissionAmount: newCommission,
          newEligibleBaseAmount: newBase,
          refundedAmount: newRefunded,
          reason,
        },
      });
    }
  }

  return { adjustedCount, reversedCount };
}

function requireFinancePermission(
  moduleKey: 'commissions' | 'finance',
  actionKey: 'view' | 'create' | 'update' | 'approve' | 'reject' | 'export'
) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }
    try {
      const user = await resolveSessionUser(req);
      if (!user) {
        return res.status(401).json({ ok: false, message: 'Autentikasi diperlukan.' });
      }
      const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, user);
      const hasAnyEnterpriseRole =
        isEnterpriseConsoleRole(user.roleCode, user.secondaryRoles) || grants.length > 0;
      if (!hasAnyEnterpriseRole) {
        return res.status(403).json({
          ok: false,
          message: 'Akses terbatas untuk staf operasional/keuangan PT AINK JAYA SEJAHTERA.',
        });
      }
      const allowed =
        isSuperAdmin || evaluatePermissionFromGrants(roleCodes, grants, moduleKey, actionKey);
      if (!allowed) {
        return res.status(403).json({
          ok: false,
          message: `Izin RBAC tidak mencukupi: "${moduleKey}.${actionKey}" diperlukan.`,
        });
      }
      req.authUser = user;
      return next();
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memeriksa izin keuangan.',
      });
    }
  };
}

export function registerPrompt6FinanceRoutes(app: Express) {
  // ---------------------------------------------------------------------------
  // 1. Customer & Partner Portal Scoped Endpoints (Strict Own-Data Isolation)
  // ---------------------------------------------------------------------------
  app.get('/api/portal/referrals', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    try {
      const relRows = await db
        .select({
          id: referralRelationships.id,
          referredUserId: referralRelationships.referredUserId,
          referredMemberId: referralRelationships.referredMemberId,
          status: referralRelationships.status,
          attributionSource: referralRelationships.attributionSource,
          createdAt: referralRelationships.createdAt,
          referredName: users.fullName,
        })
        .from(referralRelationships)
        .leftJoin(users, eq(referralRelationships.referredUserId, users.id))
        .where(eq(referralRelationships.referrerUserId, user.id))
        .orderBy(desc(referralRelationships.createdAt));

      const referredUserIds = relRows.map((r) => r.referredUserId);
      const orderCounts = new Map<string, number>();
      if (referredUserIds.length > 0) {
        const ordRows = await db
          .select({ buyerUserId: orders.buyerUserId })
          .from(orders)
          .where(inArray(orders.buyerUserId, referredUserIds));
        for (const o of ordRows) {
          if (o.buyerUserId) {
            orderCounts.set(o.buyerUserId, (orderCounts.get(o.buyerUserId) ?? 0) + 1);
          }
        }
      }

      let referredBy: { memberId: string; fullName: string } | null = null;
      const myRefRel = await db
        .select({
          memberId: referralRelationships.referrerMemberId,
          fullName: users.fullName,
        })
        .from(referralRelationships)
        .leftJoin(users, eq(referralRelationships.referrerUserId, users.id))
        .where(eq(referralRelationships.referredUserId, user.id))
        .limit(1);
      if (myRefRel[0]) {
        referredBy = {
          memberId: myRefRel[0].memberId,
          fullName: myRefRel[0].fullName ?? myRefRel[0].memberId,
        };
      } else if (user.referredByMemberId) {
        const refUserRow = await db
          .select({ memberId: users.memberId, fullName: users.fullName })
          .from(users)
          .where(eq(users.memberId, user.referredByMemberId))
          .limit(1);
        referredBy = refUserRow[0]
          ? { memberId: refUserRow[0].memberId ?? user.referredByMemberId, fullName: refUserRow[0].fullName }
          : { memberId: user.referredByMemberId, fullName: user.referredByMemberId };
      }

      return res.json({
        ok: true,
        myMemberId: user.memberId,
        directReferralOnly: true,
        referredBy,
        items: relRows.map((r) => ({
          id: r.id,
          referredMemberId: r.referredMemberId,
          referredName: r.referredName ?? 'Member DGOINKS',
          status: r.status,
          attributionSource: r.attributionSource,
          ordersCount: orderCounts.get(r.referredUserId) ?? 0,
          createdAt: r.createdAt,
        })),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat referral langsung.',
      });
    }
  });

  app.get('/api/portal/wallet', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const partner = user.partnerProfile;

    try {
      const [activePolicies, refRows] = await Promise.all([
        db
          .select({
            id: commissionPolicies.id,
            code: commissionPolicies.code,
            name: commissionPolicies.name,
            applicablePartnerTier: commissionPolicies.applicablePartnerTier,
            commissionType: commissionPolicies.commissionType,
            commissionRateBps: commissionPolicies.commissionRateBps,
            fixedAmount: commissionPolicies.fixedAmount,
          })
          .from(commissionPolicies)
          .where(eq(commissionPolicies.policyStatus, 'active')),
        db
          .select({ id: referralRelationships.id })
          .from(referralRelationships)
          .where(eq(referralRelationships.referrerUserId, user.id)),
      ]);

      if (!partner || partner.verificationStatus !== 'approved') {
        return res.json({
          ok: true,
          isApprovedPartner: false,
          partnerStatus: partner?.verificationStatus ?? 'none',
          directReferralsCount: refRows.length,
          activePoliciesCount: activePolicies.length,
          wallet: null,
          summary: {
            availableBalance: 0,
            pendingBalance: 0,
            reservedBalance: 0,
            totalCredited: 0,
            totalDebited: 0,
          },
          commissions: [],
          ledger: [],
          settlements: [],
          message:
            'Dompet Mitra & pencairan komisi tersedia khusus setelah pengajuan kemitraan Anda disetujui dan kebijakan aktif berlaku.',
        });
      }

      const [walletRows, commRows, ledgerRows, settlementRows] = await Promise.all([
        db
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.partnerId, partner.id))
          .limit(1),
        db
          .select()
          .from(commissionRecords)
          .where(eq(commissionRecords.partnerId, partner.id))
          .orderBy(desc(commissionRecords.createdAt)),
        db
          .select()
          .from(walletLedger)
          .where(eq(walletLedger.partnerId, partner.id))
          .orderBy(desc(sql`rowid`)),
        db
          .select()
          .from(settlementBatches)
          .where(eq(settlementBatches.partnerId, partner.id))
          .orderBy(desc(settlementBatches.createdAt)),
      ]);

      const pendingSum = commRows
        .filter((c) => c.status === 'pending_review' || c.status === 'approved')
        .reduce((s, c) => s + Math.max(0, c.commissionAmount), 0);
      const derived = deriveWalletBalancesFromLedger(
        [...ledgerRows].reverse().map((l) => ({
          transactionType: l.transactionType,
          amount: l.amount,
        })),
        pendingSum
      );

      return res.json({
        ok: true,
        isApprovedPartner: true,
        partnerStatus: partner.verificationStatus,
        partnerCode: partner.partnerCode,
        partnerTier: partner.partnerTier,
        directReferralsCount: refRows.length,
        activePoliciesCount: activePolicies.length,
        executionMode: 'manual_preparation_only',
        wallet: walletRows[0] ?? null,
        summary: derived,
        commissions: commRows,
        ledger: ledgerRows,
        settlements: settlementRows,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat dompet mitra.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Enterprise Finance & Commission Overview Dashboard Metrics
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/overview',
    requireFinancePermission('commissions', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [policies, comms, wallets, adjustments, batches, reconciliations, refs, partners] =
          await Promise.all([
            db.select().from(commissionPolicies).orderBy(desc(commissionPolicies.updatedAt)),
            db.select().from(commissionRecords).orderBy(desc(commissionRecords.createdAt)),
            db.select().from(partnerWallets),
            db.select().from(walletAdjustments).orderBy(desc(walletAdjustments.createdAt)),
            db.select().from(settlementBatches).orderBy(desc(settlementBatches.createdAt)),
            db.select().from(financialReconciliation).orderBy(desc(financialReconciliation.createdAt)).limit(5),
            db.select({ id: referralRelationships.id }).from(referralRelationships),
            db.select({ id: partnerProfiles.id, partnerTier: partnerProfiles.partnerTier, verificationStatus: partnerProfiles.verificationStatus }).from(partnerProfiles),
          ]);

        const activePolicies = policies.filter((p) => p.policyStatus === 'active');
        const pendingReviewCommissions = comms.filter((c) => c.status === 'pending_review');
        const approvedOrCreditedComms = comms.filter((c) => c.status === 'approved' || c.status === 'credited');
        const totalCommissionPendingAmount = pendingReviewCommissions.reduce((s, c) => s + c.commissionAmount, 0);
        const totalCommissionCreditedAmount = comms
          .filter((c) => c.status === 'credited')
          .reduce((s, c) => s + c.commissionAmount, 0);

        const totalWalletAvailable = wallets.reduce((s, w) => s + w.availableBalance, 0);
        const totalWalletReserved = wallets.reduce((s, w) => s + w.reservedBalance, 0);
        const totalWalletPending = wallets.reduce((s, w) => s + w.pendingBalance, 0);

        // Monthly series from actual commission_records
        const monthlyMap = new Map<string, { month: string; pending: number; credited: number; count: number }>();
        for (const c of comms) {
          const m = c.calculatedAt.slice(0, 7);
          const cur = monthlyMap.get(m) ?? { month: m, pending: 0, credited: 0, count: 0 };
          cur.count += 1;
          if (c.status === 'credited') cur.credited += c.commissionAmount;
          if (c.status === 'pending_review' || c.status === 'approved') cur.pending += c.commissionAmount;
          monthlyMap.set(m, cur);
        }

        // Tier distribution from actual commission_records
        const tierMap = new Map<string, { tier: string; amount: number; count: number }>();
        for (const c of approvedOrCreditedComms.concat(pendingReviewCommissions)) {
          const cur = tierMap.get(c.partnerTier) ?? { tier: c.partnerTier, amount: 0, count: 0 };
          cur.amount += c.commissionAmount;
          cur.count += 1;
          tierMap.set(c.partnerTier, cur);
        }

        return res.json({
          ok: true,
          mlmProhibited: true,
          directReferralOnly: true,
          payoutExecutionMode: 'manual_preparation_only',
          kpis: {
            activePoliciesCount: activePolicies.length,
            totalPoliciesCount: policies.length,
            totalCommissionsCount: comms.length,
            pendingReviewCount: pendingReviewCommissions.length,
            totalCommissionPendingAmount,
            totalCommissionCreditedAmount,
            activeWalletsCount: wallets.filter((w) => w.status === 'active').length,
            totalWalletAvailable,
            totalWalletReserved,
            totalWalletPending,
            pendingAdjustmentsCount: adjustments.filter((a) => a.status === 'pending_approval').length,
            openSettlementsCount: batches.filter((b) =>
              ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING'].includes(b.status)
            ).length,
            directReferralsCount: refs.length,
            approvedPartnersCount: partners.filter((p) => p.verificationStatus === 'approved').length,
          },
          monthlySeries: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
          tierBreakdown: Array.from(tierMap.values()).sort((a, b) => b.amount - a.amount),
          latestReconciliation: reconciliations[0] ?? null,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat ringkasan keuangan.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3. Commission Policy CRUD, Versioning & Separation-of-Duties Approval
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/policies',
    requireFinancePermission('commissions', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [policies, versions] = await Promise.all([
          db.select().from(commissionPolicies).orderBy(desc(commissionPolicies.createdAt)),
          db.select().from(commissionPolicyVersions).orderBy(desc(commissionPolicyVersions.versionNumber)),
        ]);

        const verByPolicy = new Map<string, typeof versions>();
        for (const v of versions) {
          const list = verByPolicy.get(v.policyId) ?? [];
          list.push(v);
          verByPolicy.set(v.policyId, list);
        }

        return res.json({
          ok: true,
          items: policies.map((p) => ({
            ...p,
            versions: verByPolicy.get(p.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat kebijakan komisi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/policies',
    requireSameOriginForCookieMutation,
    requireFinancePermission('commissions', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const payload = {
        code: String(req.body?.code ?? '').trim().toUpperCase(),
        name: String(req.body?.name ?? '').trim(),
        description: String(req.body?.description ?? '').trim(),
        applicablePartnerTier: String(req.body?.applicablePartnerTier ?? 'all').trim() as ApplicablePartnerTier,
        applicableTransactionType: String(req.body?.applicableTransactionType ?? 'all_verified_sales').trim() as ApplicableTransactionType,
        calculationBasis: String(req.body?.calculationBasis ?? 'subtotal_excluding_shipping').trim() as CalculationBasis,
        commissionType: String(req.body?.commissionType ?? 'percentage').trim() as CommissionType,
        commissionRateBps:
          req.body?.commissionRateBps != null && req.body?.commissionRateBps !== ''
            ? Number(req.body.commissionRateBps)
            : null,
        fixedAmount:
          req.body?.fixedAmount != null && req.body?.fixedAmount !== ''
            ? Number(req.body.fixedAmount)
            : null,
        minOrderAmount: Number(req.body?.minOrderAmount ?? 0),
        maxLimitAmount:
          req.body?.maxLimitAmount != null && req.body?.maxLimitAmount !== ''
            ? Number(req.body.maxLimitAmount)
            : null,
        effectiveStartAt: req.body?.effectiveStartAt ? String(req.body.effectiveStartAt).trim() : null,
        effectiveEndAt: req.body?.effectiveEndAt ? String(req.body.effectiveEndAt).trim() : null,
        mlmProhibited: req.body?.mlmProhibited !== false,
      };

      const validation = validateCommissionPolicyInput(payload);
      if (!validation.valid) {
        return res.status(400).json({
          ok: false,
          message: Object.values(validation.errors)[0] ?? 'Data kebijakan tidak valid.',
          errors: validation.errors,
        });
      }

      try {
        const dup = await db
          .select({ id: commissionPolicies.id })
          .from(commissionPolicies)
          .where(eq(commissionPolicies.code, payload.code))
          .limit(1);
        if (dup.length > 0) {
          return res.status(409).json({
            ok: false,
            message: `Kode kebijakan "${payload.code}" sudah terdaftar.`,
          });
        }

        const policyId = crypto.randomUUID();
        const initialStatus = req.body?.submitForApproval ? 'pending_approval' : 'draft';
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          await tx.insert(commissionPolicies).values({
            id: policyId,
            code: payload.code,
            name: payload.name,
            description: payload.description,
            policyStatus: initialStatus,
            mlmProhibited: true,
            applicablePartnerTier: payload.applicablePartnerTier,
            applicableTransactionType: payload.applicableTransactionType,
            calculationBasis: payload.calculationBasis,
            commissionType: payload.commissionType,
            commissionRateBps: payload.commissionType === 'percentage' ? payload.commissionRateBps : null,
            fixedAmount: payload.commissionType === 'fixed_amount' ? payload.fixedAmount : null,
            minOrderAmount: Math.max(0, Math.round(payload.minOrderAmount)),
            maxLimitAmount: payload.maxLimitAmount,
            effectiveStartAt: payload.effectiveStartAt,
            effectiveEndAt: payload.effectiveEndAt,
            activeVersion: 1,
            rulesJson: JSON.stringify({ ...payload, directReferralOnly: true, mlmProhibited: true }),
            createdByUserId: actor.id,
            updatedByUserId: actor.id,
            createdAt: nowIso,
            updatedAt: nowIso,
          });

          await tx.insert(commissionPolicyVersions).values({
            id: crypto.randomUUID(),
            policyId,
            versionNumber: 1,
            snapshotJson: JSON.stringify(payload),
            changeSummary: 'Pembuatan draf kebijakan komisi awal',
            createdByUserId: actor.id,
          });
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'policy',
          action: 'commission_policy_created',
          targetTable: 'commission_policies',
          targetId: policyId,
          details: { code: payload.code, initialStatus },
        });
        await writeAuditLog(db, actor.id, 'commission_policy_created', 'commission_policies', policyId, {
          code: payload.code,
          status: initialStatus,
        });

        return res.status(201).json({
          ok: true,
          id: policyId,
          status: initialStatus,
          message: `Kebijakan "${payload.code}" tersimpan sebagai ${initialStatus}. Persetujuan administrator lain diperlukan sebelum aktif.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat kebijakan komisi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/policies/:id/approve',
    requireSameOriginForCookieMutation,
    requireFinancePermission('commissions', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '');

      try {
        const rows = await db
          .select()
          .from(commissionPolicies)
          .where(eq(commissionPolicies.id, id))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Kebijakan tidak ditemukan.' });
        }
        const pol = rows[0];

        if (!pol.mlmProhibited) {
          return res.status(400).json({ ok: false, message: 'Kebijakan yang melanggar larangan MLM tidak boleh diaktifkan.' });
        }

        const hasRate =
          (pol.commissionType === 'percentage' && Number(pol.commissionRateBps ?? 0) > 0) ||
          (pol.commissionType === 'fixed_amount' && Number(pol.fixedAmount ?? 0) > 0);
        if (!hasRate) {
          return res.status(400).json({
            ok: false,
            message: 'Kebijakan tanpa tarif persentase atau nominal tetap yang sah tidak dapat diaktifkan.',
          });
        }

        const sod = canApproveWithSeparation({
          actorUserId: actor.id,
          creatorOrRequesterUserId: pol.createdByUserId,
        });
        if (!sod.allowed) {
          return res.status(403).json({ ok: false, message: sod.reason });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx
            .update(commissionPolicies)
            .set({
              policyStatus: 'active',
              approvedByUserId: actor.id,
              approvedAt: nowIso,
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            })
            .where(eq(commissionPolicies.id, id));

          await tx
            .update(commissionPolicyVersions)
            .set({
              approvedByUserId: actor.id,
              approvedAt: nowIso,
            })
            .where(
              and(
                eq(commissionPolicyVersions.policyId, id),
                eq(commissionPolicyVersions.versionNumber, pol.activeVersion)
              )
            );
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'policy',
          action: 'commission_policy_approved',
          targetTable: 'commission_policies',
          targetId: id,
          details: { code: pol.code, version: pol.activeVersion },
        });
        await emitAdminNotification(db, {
          category: 'system',
          title: `Kebijakan Komisi Diaktifkan (${pol.code})`,
          message: `${actor.email} menyetujui & mengaktifkan kebijakan komisi ${pol.name}.`,
          severity: 'info',
          targetEntity: 'commission_policies',
          targetId: id,
          createdByUserId: actor.id,
        });

        return res.json({
          ok: true,
          message: `Kebijakan ${pol.code} telah disetujui dan berstatus AKTIF.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyetujui kebijakan komisi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/policies/:id/deactivate',
    requireSameOriginForCookieMutation,
    requireFinancePermission('commissions', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '');
      const nextStatus = req.body?.status === 'archived' ? 'archived' : 'inactive';
      try {
        const rows = await db
          .select()
          .from(commissionPolicies)
          .where(eq(commissionPolicies.id, id))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Kebijakan tidak ditemukan.' });
        }
        await db
          .update(commissionPolicies)
          .set({
            policyStatus: nextStatus,
            updatedByUserId: actor.id,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(commissionPolicies.id, id));

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'policy',
          action: `commission_policy_${nextStatus}`,
          targetTable: 'commission_policies',
          targetId: id,
          details: { code: rows[0].code },
        });

        return res.json({ ok: true, message: `Kebijakan diubah menjadi ${nextStatus}.` });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menonaktifkan kebijakan.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 4. Commission Queue, Evaluation & Approval / Rejection / Reversal
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/commissions',
    requireFinancePermission('commissions', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const status = String(req.query.status ?? 'all').trim();
      const customerTypeFilter = String(req.query.customerType ?? 'all').trim().toLowerCase();
      const resellerIdFilter = String(req.query.resellerId ?? '').trim();
      const dateFrom = String(req.query.dateFrom ?? '').trim();
      const dateTo = String(req.query.dateTo ?? '').trim();
      const q = String(req.query.q ?? '').trim().toLowerCase();
      try {
        const rows = await db
          .select({
            id: commissionRecords.id,
            commissionNumber: commissionRecords.commissionNumber,
            partnerId: commissionRecords.partnerId,
            partnerUserId: commissionRecords.partnerUserId,
            partnerName: partnerProfiles.businessName,
            partnerCode: partnerProfiles.partnerCode,
            partnerTier: commissionRecords.partnerTier,
            sourceOrderId: commissionRecords.sourceOrderId,
            sourceOrderNumber: commissionRecords.sourceOrderNumber,
            policyId: commissionRecords.policyId,
            policyCode: commissionPolicies.code,
            policyName: commissionPolicies.name,
            commissionType: commissionRecords.commissionType,
            calculationBasis: commissionRecords.calculationBasis,
            eligibleBaseAmount: commissionRecords.eligibleBaseAmount,
            excludedAmount: commissionRecords.excludedAmount,
            refundedAmount: commissionRecords.refundedAmount,
            rateBpsApplied: commissionRecords.rateBpsApplied,
            fixedAmountApplied: commissionRecords.fixedAmountApplied,
            commissionAmount: commissionRecords.commissionAmount,
            currency: commissionRecords.currency,
            breakdownJson: commissionRecords.breakdownJson,
            paidAt: commissionRecords.paidAt,
            payoutRequestId: commissionRecords.payoutRequestId,
            status: commissionRecords.status,
            calculatedAt: commissionRecords.calculatedAt,
            approvedAt: commissionRecords.approvedAt,
            decisionNotes: commissionRecords.decisionNotes,
            affiliateCode: commissionRecords.affiliateCode,
            affiliateLinkId: commissionRecords.affiliateLinkId,
            affiliateClickId: commissionRecords.affiliateClickId,
            affiliateAttributionSource: commissionRecords.affiliateAttributionSource,
            customerType: commissionRecords.customerType,
            clickCreatedAt: affiliateClickEvents.createdAt,
            clickRefererUrl: affiliateClickEvents.refererUrl,
            clickIpHash: affiliateClickEvents.ipHash,
            walletAvailableBalance: partnerWallets.availableBalance,
          })
          .from(commissionRecords)
          .leftJoin(partnerProfiles, eq(commissionRecords.partnerId, partnerProfiles.id))
          .leftJoin(commissionPolicies, eq(commissionRecords.policyId, commissionPolicies.id))
          .leftJoin(affiliateClickEvents, eq(commissionRecords.affiliateClickId, affiliateClickEvents.id))
          .leftJoin(partnerWallets, eq(commissionRecords.partnerId, partnerWallets.partnerId))
          .orderBy(desc(commissionRecords.createdAt));

        const enriched = rows.map((r) => {
          const anomalyFlags: string[] = [];
          if ((r.walletAvailableBalance ?? 0) < 0) anomalyFlags.push('negative_wallet_balance');
          if (!r.affiliateClickId && r.affiliateAttributionSource === 'explicit_code') {
            anomalyFlags.push('no_click_trace');
          }
          if (r.excludedAmount > 0 && r.eligibleBaseAmount > 0 && r.excludedAmount > r.eligibleBaseAmount) {
            anomalyFlags.push('high_exclusion_ratio');
          }
          return {
            ...r,
            customerType: (r.customerType ?? 'member') as 'guest' | 'member',
            canonicalStatus: mapCommissionLifecycleStatus(r.status, {
              isPaidOut: Boolean(r.paidAt),
            }),
            anomalyFlags,
          };
        });

        const filtered = enriched.filter((r) => {
          if (status !== 'all') {
            if (
              status === 'Pending' ||
              status === 'Approved' ||
              status === 'Paid' ||
              status === 'Reversed' ||
              status === 'Cancelled'
            ) {
              if (r.canonicalStatus !== status) return false;
            } else if (r.status !== status) {
              return false;
            }
          }
          if (customerTypeFilter !== 'all' && r.customerType !== customerTypeFilter) {
            return false;
          }
          if (
            resellerIdFilter &&
            r.partnerId !== resellerIdFilter &&
            r.partnerUserId !== resellerIdFilter &&
            r.affiliateCode !== resellerIdFilter
          ) {
            return false;
          }
          if (dateFrom && r.calculatedAt < dateFrom) return false;
          if (dateTo && r.calculatedAt.slice(0, 10) > dateTo) return false;
          if (!q) return true;
          return `${r.commissionNumber} ${r.sourceOrderNumber} ${r.partnerName ?? ''} ${r.partnerCode ?? ''} ${r.policyCode ?? ''} ${r.affiliateCode ?? ''}`
            .toLowerCase()
            .includes(q);
        });

        return res.json({ ok: true, items: filtered });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat daftar komisi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/commissions/:id/adjust',
    requireSameOriginForCookieMutation,
    requireFinancePermission('commissions', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '');
      const newCommissionAmount = Math.round(Number(req.body?.newCommissionAmount ?? NaN));
      const newEligibleBaseAmountRaw =
        req.body?.newEligibleBaseAmount !== undefined
          ? Math.round(Number(req.body.newEligibleBaseAmount))
          : undefined;
      const reason = String(req.body?.reason ?? '').trim();

      if (!Number.isFinite(newCommissionAmount) || newCommissionAmount < 0) {
        return res.status(400).json({ ok: false, message: 'Nominal komisi baru tidak valid.' });
      }
      if (newEligibleBaseAmountRaw !== undefined && (!Number.isFinite(newEligibleBaseAmountRaw) || newEligibleBaseAmountRaw < 0)) {
        return res.status(400).json({ ok: false, message: 'Dasar penjualan bersih baru tidak valid.' });
      }
      if (reason.length < 5) {
        return res.status(400).json({ ok: false, message: 'Alasan penyesuaian wajib diisi (minimal 5 karakter).' });
      }

      try {
        const rows = await db
          .select()
          .from(commissionRecords)
          .where(eq(commissionRecords.id, id))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Catatan komisi tidak ditemukan.' });
        }
        const comm = rows[0];
        const sod = canApproveWithSeparation({
          actorUserId: actor.id,
          beneficiaryUserId: comm.partnerUserId,
        });
        if (!sod.allowed) {
          return res.status(403).json({ ok: false, message: sod.reason });
        }
        if (comm.paidAt || ['paid', 'reversed', 'cancelled', 'rejected'].includes(comm.status)) {
          return res.status(400).json({
            ok: false,
            message: `Komisi berstatus "${comm.status}" atau sudah dibayar tidak dapat disesuaikan manual.`,
          });
        }
        if (comm.status !== 'pending_review' && comm.status !== 'approved') {
          return res.status(400).json({
            ok: false,
            message: 'Penyesuaian manual hanya berlaku untuk komisi yang belum dikreditkan (pending/approved).',
          });
        }

        const nowIso = new Date().toISOString();
        const prevComm = comm.commissionAmount;
        const prevBase = comm.eligibleBaseAmount;
        const nextBase = newEligibleBaseAmountRaw !== undefined ? newEligibleBaseAmountRaw : prevBase;
        const delta = newCommissionAmount - prevComm;

        await db.transaction(async (tx) => {
          await tx
            .update(commissionRecords)
            .set({
              commissionAmount: newCommissionAmount,
              eligibleBaseAmount: nextBase,
              decisionNotes: reason,
              reviewedByUserId: actor.id,
              reviewedAt: nowIso,
              updatedAt: nowIso,
            })
            .where(eq(commissionRecords.id, comm.id));

          await tx.insert(commissionStatusHistory).values({
            id: crypto.randomUUID(),
            commissionId: comm.id,
            fromStatus: comm.status,
            toStatus: comm.status,
            actorUserId: actor.id,
            reason: `Penyesuaian manual Finance (${prevComm} -> ${newCommissionAmount}): ${reason}`,
          });

          if (comm.partnerTier === 'reseller' && delta !== 0) {
            await tx
              .update(affiliateProfiles)
              .set({
                totalCommissionEarned: sql`MAX(0, ${affiliateProfiles.totalCommissionEarned} + ${delta})`,
                updatedAt: nowIso,
              })
              .where(eq(affiliateProfiles.userId, comm.partnerUserId));
          }

          const walletRows = await tx
            .select()
            .from(partnerWallets)
            .where(eq(partnerWallets.partnerId, comm.partnerId))
            .limit(1);
          if (walletRows[0]) {
            await recalculateAndSyncWalletInTx(tx, walletRows[0].id, comm.partnerId, nowIso);
          }
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'commission',
          action: 'commission_manually_adjusted',
          targetTable: 'commission_records',
          targetId: comm.id,
          amount: newCommissionAmount,
          currency: comm.currency,
          details: {
            commissionNumber: comm.commissionNumber,
            previousCommissionAmount: prevComm,
            newCommissionAmount,
            previousEligibleBaseAmount: prevBase,
            newEligibleBaseAmount: nextBase,
            reason,
          },
        });

        return res.json({
          ok: true,
          commissionAmount: newCommissionAmount,
          eligibleBaseAmount: nextBase,
          message: `Komisi ${comm.commissionNumber} disesuaikan menjadi Rp ${newCommissionAmount.toLocaleString('id-ID')}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyesuaikan komisi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/commissions/evaluate/:orderId',
    requireSameOriginForCookieMutation,
    requireFinancePermission('commissions', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const orderId = String(req.params.orderId ?? '');
      try {
        const result = await evaluateAndRecordOrderCommissions(db, orderId, actor.id);
        return res.json({
          ok: true,
          createdCount: result.createdCount,
          message:
            result.createdCount > 0
              ? `${result.createdCount} catatan komisi berhasil dihitung (pending_review).`
              : result.skippedReason ?? 'Tidak ada komisi baru yang memenuhi syarat.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengevaluasi komisi pesanan.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/commissions/:id/decision',
    requireSameOriginForCookieMutation,
    requireFinancePermission('commissions', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '');
      const action = String(req.body?.action ?? '').trim(); // approve | reject | reverse
      const notes = String(req.body?.notes ?? '').trim() || null;

      if (!['approve', 'reject', 'reverse'].includes(action)) {
        return res.status(400).json({ ok: false, message: 'Aksi komisi tidak valid.' });
      }

      try {
        const rows = await db
          .select()
          .from(commissionRecords)
          .where(eq(commissionRecords.id, id))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Catatan komisi tidak ditemukan.' });
        }
        const comm = rows[0];

        const sod = canApproveWithSeparation({
          actorUserId: actor.id,
          beneficiaryUserId: comm.partnerUserId,
        });
        if (!sod.allowed) {
          return res.status(403).json({ ok: false, message: sod.reason });
        }

        const nowIso = new Date().toISOString();

        if (action === 'approve') {
          if (comm.status !== 'pending_review') {
            return res.status(400).json({
              ok: false,
              message: `Komisi berstatus "${comm.status}" tidak dapat disetujui ulang.`,
            });
          }

          await db.transaction(async (tx) => {
            const wallet = await ensureWalletExistsInTx(tx, comm.partnerId, comm.partnerUserId, comm.currency);
            if (wallet.status === 'frozen') {
              throw new Error('Dompet mitra sedang dibekukan; tidak dapat mengkredit komisi baru.');
            }
            const beforeAvail = wallet.availableBalance;
            const afterAvail = beforeAvail + comm.commissionAmount;
            const ledgerId = crypto.randomUUID();

            await tx.insert(walletLedger).values({
              id: ledgerId,
              walletId: wallet.id,
              partnerId: comm.partnerId,
              entryNumber: generateFinanceCode('LDG'),
              transactionType: 'COMMISSION_CREDIT',
              direction: 'credit',
              amount: comm.commissionAmount,
              balanceBeforeAvailable: beforeAvail,
              balanceAfterAvailable: afterAvail,
              balanceBeforeReserved: wallet.reservedBalance,
              balanceAfterReserved: wallet.reservedBalance,
              referenceType: 'commission',
              referenceId: comm.id,
              idempotencyKey: `COMM_CR:${comm.id}`,
              description: `Kredit komisi disetujui (${comm.commissionNumber} · Order ${comm.sourceOrderNumber})`,
              createdByUserId: actor.id,
              approvedByUserId: actor.id,
            });

            await tx
              .update(commissionRecords)
              .set({
                status: 'credited',
                reviewedByUserId: actor.id,
                reviewedAt: nowIso,
                approvedByUserId: actor.id,
                approvedAt: nowIso,
                creditedLedgerId: ledgerId,
                decisionNotes: notes,
                updatedAt: nowIso,
              })
              .where(eq(commissionRecords.id, comm.id));

            await tx.insert(commissionStatusHistory).values({
              id: crypto.randomUUID(),
              commissionId: comm.id,
              fromStatus: comm.status,
              toStatus: 'credited',
              actorUserId: actor.id,
              reason: notes ?? 'Disetujui dan dikreditkan ke Dompet Mitra',
            });

            await recalculateAndSyncWalletInTx(tx, wallet.id, comm.partnerId, nowIso);
          });

          await writeFinancialAuditLog(db, {
            actorUserId: actor.id,
            actorRole: actor.roleCode,
            eventType: 'commission',
            action: 'commission_approved_and_credited',
            targetTable: 'commission_records',
            targetId: comm.id,
            amount: comm.commissionAmount,
            currency: comm.currency,
            details: { commissionNumber: comm.commissionNumber, notes },
          });

          await createAndQueueBusinessNotification(db, {
            recipientUserId: comm.partnerUserId,
            category: 'finance',
            messageGroup: 'transactional',
            notificationType: 'commission_approved',
            title: `Komisi ${comm.commissionNumber} Disetujui & Dikreditkan`,
            message: `Komisi sebesar Rp ${comm.commissionAmount.toLocaleString('id-ID')} (${comm.commissionNumber}) telah disetujui dan dikreditkan ke saldo Dompet Mitra Anda.`,
            relatedEntityType: 'commission_records',
            relatedRecordId: comm.id,
            priority: 'high',
            idempotencyKey: `comm_approved:${comm.id}`,
            emailTemplateKey: 'commission_status',
            templateVariables: {
              commissionNumber: comm.commissionNumber,
              amount: `Rp ${comm.commissionAmount.toLocaleString('id-ID')}`,
              status: 'credited',
            },
          });

          return res.json({
            ok: true,
            status: 'credited',
            message: `Komisi ${comm.commissionNumber} disetujui dan dikreditkan ke ledger Dompet Mitra.`,
          });
        }

        if (action === 'reject') {
          if (comm.status !== 'pending_review') {
            return res.status(400).json({
              ok: false,
              message: `Komisi berstatus "${comm.status}" tidak dapat ditolak.`,
            });
          }
          await db.transaction(async (tx) => {
            await tx
              .update(commissionRecords)
              .set({
                status: 'rejected',
                reviewedByUserId: actor.id,
                reviewedAt: nowIso,
                decisionNotes: notes ?? 'Ditolak oleh Finance/Admin',
                updatedAt: nowIso,
              })
              .where(eq(commissionRecords.id, comm.id));

            await tx.insert(commissionStatusHistory).values({
              id: crypto.randomUUID(),
              commissionId: comm.id,
              fromStatus: comm.status,
              toStatus: 'rejected',
              actorUserId: actor.id,
              reason: notes ?? 'Ditolak oleh Finance/Admin',
            });

            const walletRows = await tx
              .select()
              .from(partnerWallets)
              .where(eq(partnerWallets.partnerId, comm.partnerId))
              .limit(1);
            if (walletRows[0]) {
              await recalculateAndSyncWalletInTx(tx, walletRows[0].id, comm.partnerId, nowIso);
            }
          });

          await writeFinancialAuditLog(db, {
            actorUserId: actor.id,
            actorRole: actor.roleCode,
            eventType: 'commission',
            action: 'commission_rejected',
            targetTable: 'commission_records',
            targetId: comm.id,
            amount: comm.commissionAmount,
            currency: comm.currency,
            details: { commissionNumber: comm.commissionNumber, notes },
          });

          await createAndQueueBusinessNotification(db, {
            recipientUserId: comm.partnerUserId,
            category: 'finance',
            messageGroup: 'transactional',
            notificationType: 'commission_rejected',
            title: `Komisi ${comm.commissionNumber} Ditolak`,
            message: `Komisi ${comm.commissionNumber} ditolak${notes ? `: ${notes}` : '.'}`,
            relatedEntityType: 'commission_records',
            relatedRecordId: comm.id,
            priority: 'normal',
            idempotencyKey: `comm_rejected:${comm.id}`,
            emailTemplateKey: 'commission_status',
            templateVariables: {
              commissionNumber: comm.commissionNumber,
              amount: `Rp ${comm.commissionAmount.toLocaleString('id-ID')}`,
              status: 'rejected',
            },
          });

          return res.json({ ok: true, status: 'rejected', message: `Komisi ${comm.commissionNumber} ditolak.` });
        }

        // action === 'reverse'
        if (comm.status !== 'credited') {
          return res.status(400).json({
            ok: false,
            message: 'Hanya komisi berstatus "credited" yang dapat dibalikkan (reversed).',
          });
        }
        if (!notes) {
          return res.status(400).json({
            ok: false,
            message: 'Alasan pembalikan komisi wajib diisi untuk jejak audit.',
          });
        }

        await db.transaction(async (tx) => {
          const wallet = await ensureWalletExistsInTx(tx, comm.partnerId, comm.partnerUserId, comm.currency);
          const beforeAvail = wallet.availableBalance;
          const afterAvail = beforeAvail - comm.commissionAmount;
          const ledgerId = crypto.randomUUID();

          await tx.insert(walletLedger).values({
            id: ledgerId,
            walletId: wallet.id,
            partnerId: comm.partnerId,
            entryNumber: generateFinanceCode('LDG'),
            transactionType: 'COMMISSION_REVERSAL',
            direction: 'debit',
            amount: comm.commissionAmount,
            balanceBeforeAvailable: beforeAvail,
            balanceAfterAvailable: afterAvail,
            balanceBeforeReserved: wallet.reservedBalance,
            balanceAfterReserved: wallet.reservedBalance,
            referenceType: 'commission_reversal',
            referenceId: comm.id,
            idempotencyKey: `COMM_REV:${comm.id}`,
            description: `Pembalikan komisi manual ${comm.commissionNumber}: ${notes}`,
            createdByUserId: actor.id,
            approvedByUserId: actor.id,
          });

          await tx
            .update(commissionRecords)
            .set({ status: 'reversed', decisionNotes: notes, updatedAt: nowIso })
            .where(eq(commissionRecords.id, comm.id));

          await tx.insert(commissionStatusHistory).values({
            id: crypto.randomUUID(),
            commissionId: comm.id,
            fromStatus: 'credited',
            toStatus: 'reversed',
            actorUserId: actor.id,
            reason: notes,
          });

          await recalculateAndSyncWalletInTx(tx, wallet.id, comm.partnerId, nowIso);
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'commission',
          action: 'commission_reversed',
          targetTable: 'commission_records',
          targetId: comm.id,
          amount: comm.commissionAmount,
          currency: comm.currency,
          details: { commissionNumber: comm.commissionNumber, notes },
        });

        await createAndQueueBusinessNotification(db, {
          recipientUserId: comm.partnerUserId,
          category: 'finance',
          messageGroup: 'transactional',
          notificationType: 'commission_reversed',
          title: `Pembalikan Komisi ${comm.commissionNumber}`,
          message: `Komisi ${comm.commissionNumber} sebesar Rp ${comm.commissionAmount.toLocaleString('id-ID')} dibalikkan di ledger dompet: ${notes}.`,
          relatedEntityType: 'commission_records',
          relatedRecordId: comm.id,
          priority: 'high',
          idempotencyKey: `comm_reversed:${comm.id}`,
          emailTemplateKey: 'commission_status',
          templateVariables: {
            commissionNumber: comm.commissionNumber,
            amount: `Rp ${comm.commissionAmount.toLocaleString('id-ID')}`,
            status: 'reversed',
          },
        });

        return res.json({ ok: true, status: 'reversed', message: `Komisi ${comm.commissionNumber} dibalikkan di ledger.` });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses keputusan komisi.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. Direct Referral Directory (Single-Level Only)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/referrals',
    requireFinancePermission('commissions', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [relRows, allUsers] = await Promise.all([
          db.select().from(referralRelationships).orderBy(desc(referralRelationships.createdAt)),
          db
            .select({ id: users.id, fullName: users.fullName, email: users.email, memberId: users.memberId })
            .from(users),
        ]);
        const userMap = new Map(allUsers.map((u) => [u.id, u]));

        return res.json({
          ok: true,
          directReferralOnly: true,
          mlmProhibited: true,
          items: relRows.map((r) => ({
            ...r,
            referrerName: userMap.get(r.referrerUserId)?.fullName ?? '-',
            referrerEmail: userMap.get(r.referrerUserId)?.email ?? '-',
            referredName: userMap.get(r.referredUserId)?.fullName ?? '-',
            referredEmail: userMap.get(r.referredUserId)?.email ?? '-',
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat relasi referral.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 6. Partner Wallets, Ledger History & Adjustments (Ledger-Derived, SoD)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/wallets',
    requireFinancePermission('finance', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [wallets, partners, adjustments] = await Promise.all([
          db.select().from(partnerWallets).orderBy(desc(partnerWallets.updatedAt)),
          db
            .select({
              id: partnerProfiles.id,
              userId: partnerProfiles.userId,
              partnerCode: partnerProfiles.partnerCode,
              partnerTier: partnerProfiles.partnerTier,
              businessName: partnerProfiles.businessName,
              verificationStatus: partnerProfiles.verificationStatus,
            })
            .from(partnerProfiles),
          db.select().from(walletAdjustments).orderBy(desc(walletAdjustments.createdAt)).limit(50),
        ]);

        const partnerMap = new Map(partners.map((p) => [p.id, p]));
        return res.json({
          ok: true,
          wallets: wallets.map((w) => ({
            ...w,
            partner: partnerMap.get(w.partnerId) ?? null,
          })),
          approvedPartnersWithoutWallet: partners.filter(
            (p) => p.verificationStatus === 'approved' && !wallets.some((w) => w.partnerId === p.id)
          ),
          adjustments: adjustments.map((a) => ({
            ...a,
            partnerName: partnerMap.get(a.partnerId)?.businessName ?? a.partnerId,
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat data dompet mitra.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/wallets/ensure/:partnerId',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const partnerId = String(req.params.partnerId ?? '');
      try {
        const partnerRows = await db
          .select()
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, partnerId))
          .limit(1);
        if (partnerRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Mitra tidak ditemukan.' });
        }
        const partner = partnerRows[0];
        if (partner.verificationStatus !== 'approved') {
          return res.status(400).json({
            ok: false,
            message: 'Hanya mitra terverifikasi (approved) yang berhak memiliki Dompet Mitra.',
          });
        }
        const wallet = await db.transaction(async (tx) =>
          ensureWalletExistsInTx(tx, partner.id, partner.userId, 'IDR')
        );
        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'wallet',
          action: 'wallet_initialized',
          targetTable: 'partner_wallets',
          targetId: wallet.id,
          details: { partnerId: partner.id, partnerCode: partner.partnerCode },
        });
        return res.status(201).json({ ok: true, wallet, message: 'Dompet mitra siap digunakan.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menginisialisasi dompet.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/finance/wallets/:walletId/ledger',
    requireFinancePermission('finance', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const walletId = String(req.params.walletId ?? '');
      try {
        const rows = await db
          .select()
          .from(walletLedger)
          .where(eq(walletLedger.walletId, walletId))
          .orderBy(desc(sql`rowid`));
        return res.json({ ok: true, items: rows });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat riwayat ledger.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/finance/wallets/:walletId/status',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const walletId = String(req.params.walletId ?? '');
      const nextStatus = req.body?.status === 'frozen' ? 'frozen' : 'active';
      try {
        await db
          .update(partnerWallets)
          .set({ status: nextStatus, updatedAt: new Date().toISOString() })
          .where(eq(partnerWallets.id, walletId));
        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'wallet',
          action: nextStatus === 'frozen' ? 'wallet_frozen' : 'wallet_unfrozen',
          targetTable: 'partner_wallets',
          targetId: walletId,
        });
        return res.json({ ok: true, status: nextStatus, message: `Status dompet diubah ke ${nextStatus}.` });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengubah status dompet.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/adjustments',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const walletId = String(req.body?.walletId ?? '').trim();
      const adjustmentType = req.body?.adjustmentType === 'debit' ? 'debit' : 'credit';
      const amount = Math.round(Number(req.body?.amount ?? 0));
      const reason = String(req.body?.reason ?? '').trim();
      const supportingReference = String(req.body?.supportingReference ?? '').trim() || null;

      if (!walletId || !Number.isInteger(amount) || amount <= 0 || reason.length < 5) {
        return res.status(400).json({
          ok: false,
          message: 'Wallet ID, nominal positif (> 0), dan alasan penyesuaian minimal 5 karakter wajib diisi.',
        });
      }

      try {
        const wRows = await db
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.id, walletId))
          .limit(1);
        if (wRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Dompet mitra tidak ditemukan.' });
        }
        const wallet = wRows[0];

        if (adjustmentType === 'debit') {
          const check = canApplyWalletOutflow({
            walletStatus: wallet.status,
            availableBalance: wallet.availableBalance,
            amount,
          });
          if (!check.allowed) {
            return res.status(400).json({ ok: false, message: check.reason });
          }
        }

        const adjId = crypto.randomUUID();
        const adjNum = generateFinanceCode('ADJ');

        await db.insert(walletAdjustments).values({
          id: adjId,
          adjustmentNumber: adjNum,
          walletId: wallet.id,
          partnerId: wallet.partnerId,
          adjustmentType,
          amount,
          currency: wallet.currency,
          reason,
          supportingReference,
          status: 'pending_approval',
          requestedByUserId: actor.id,
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'adjustment',
          action: 'wallet_adjustment_requested',
          targetTable: 'wallet_adjustments',
          targetId: adjId,
          amount,
          currency: wallet.currency,
          details: { adjustmentNumber: adjNum, adjustmentType, reason },
        });

        return res.status(201).json({
          ok: true,
          id: adjId,
          adjustmentNumber: adjNum,
          message: `Permintaan penyesuaian ${adjNum} dibuat (menunggu persetujuan Finance/Admin lain).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat pengajuan penyesuaian saldo.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/adjustments/:id/decision',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '');
      const action = req.body?.action === 'reject' ? 'reject' : 'approve';
      const decisionNotes = String(req.body?.decisionNotes ?? '').trim() || null;

      try {
        const rows = await db
          .select()
          .from(walletAdjustments)
          .where(eq(walletAdjustments.id, id))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan penyesuaian tidak ditemukan.' });
        }
        const adj = rows[0];
        if (adj.status !== 'pending_approval') {
          return res.status(400).json({ ok: false, message: 'Pengajuan ini sudah diproses sebelumnya.' });
        }

        const wRows = await db
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.id, adj.walletId))
          .limit(1);
        if (wRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Dompet terkait tidak ditemukan.' });
        }
        const wallet = wRows[0];

        const sod = canApproveWithSeparation({
          actorUserId: actor.id,
          creatorOrRequesterUserId: adj.requestedByUserId,
          beneficiaryUserId: wallet.userId,
        });
        if (!sod.allowed) {
          return res.status(403).json({ ok: false, message: sod.reason });
        }

        const nowIso = new Date().toISOString();

        if (action === 'reject') {
          await db
            .update(walletAdjustments)
            .set({
              status: 'rejected',
              approvedByUserId: actor.id,
              approvedAt: nowIso,
              decisionNotes,
              updatedAt: nowIso,
            })
            .where(eq(walletAdjustments.id, id));
          await writeFinancialAuditLog(db, {
            actorUserId: actor.id,
            actorRole: actor.roleCode,
            eventType: 'adjustment',
            action: 'wallet_adjustment_rejected',
            targetTable: 'wallet_adjustments',
            targetId: id,
            amount: adj.amount,
            currency: adj.currency,
          });
          return res.json({ ok: true, status: 'rejected', message: `Penyesuaian ${adj.adjustmentNumber} ditolak.` });
        }

        await db.transaction(async (tx) => {
          const curWalletRows = await tx
            .select()
            .from(partnerWallets)
            .where(eq(partnerWallets.id, wallet.id))
            .limit(1);
          const curWallet = curWalletRows[0];

          if (adj.adjustmentType === 'debit') {
            const check = canApplyWalletOutflow({
              walletStatus: curWallet.status,
              availableBalance: curWallet.availableBalance,
              amount: adj.amount,
            });
            if (!check.allowed) {
              throw new Error(check.reason);
            }
          }

          const ledgerId = crypto.randomUUID();
          const isCredit = adj.adjustmentType === 'credit';
          const beforeAvail = curWallet.availableBalance;
          const afterAvail = isCredit ? beforeAvail + adj.amount : beforeAvail - adj.amount;

          await tx.insert(walletLedger).values({
            id: ledgerId,
            walletId: curWallet.id,
            partnerId: curWallet.partnerId,
            entryNumber: generateFinanceCode('LDG'),
            transactionType: isCredit ? 'MANUAL_ADJUSTMENT_CREDIT' : 'MANUAL_ADJUSTMENT_DEBIT',
            direction: isCredit ? 'credit' : 'debit',
            amount: adj.amount,
            balanceBeforeAvailable: beforeAvail,
            balanceAfterAvailable: afterAvail,
            balanceBeforeReserved: curWallet.reservedBalance,
            balanceAfterReserved: curWallet.reservedBalance,
            referenceType: 'adjustment',
            referenceId: adj.id,
            idempotencyKey: `ADJ:${adj.id}`,
            description: `${isCredit ? 'Kredit' : 'Debit'} penyesuaian ${adj.adjustmentNumber}: ${adj.reason}`,
            createdByUserId: adj.requestedByUserId,
            approvedByUserId: actor.id,
          });

          await tx
            .update(walletAdjustments)
            .set({
              status: 'applied',
              approvedByUserId: actor.id,
              approvedAt: nowIso,
              decisionNotes,
              ledgerEntryId: ledgerId,
              updatedAt: nowIso,
            })
            .where(eq(walletAdjustments.id, adj.id));

          await recalculateAndSyncWalletInTx(tx, curWallet.id, curWallet.partnerId, nowIso);
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'adjustment',
          action: 'wallet_adjustment_applied',
          targetTable: 'wallet_adjustments',
          targetId: id,
          amount: adj.amount,
          currency: adj.currency,
          details: { adjustmentNumber: adj.adjustmentNumber, adjustmentType: adj.adjustmentType },
        });

        await createAndQueueBusinessNotification(db, {
          recipientUserId: wallet.userId,
          category: 'finance',
          messageGroup: 'transactional',
          notificationType: 'wallet_ledger_updated',
          title: `Pembaruan Saldo Dompet (${adj.adjustmentNumber})`,
          message: `Penyesuaian ${adj.adjustmentType === 'credit' ? 'kredit' : 'debit'} sebesar Rp ${adj.amount.toLocaleString('id-ID')} telah dicatat pada buku besar Dompet Mitra Anda.`,
          relatedEntityType: 'wallet_adjustments',
          relatedRecordId: id,
          priority: 'normal',
          idempotencyKey: `wallet_adj:${id}`,
        });

        return res.json({
          ok: true,
          status: 'applied',
          message: `Penyesuaian ${adj.adjustmentNumber} disetujui dan dicatat pada buku besar.`,
        });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses penyesuaian.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 7. Settlement Preparation & Controlled State Machine
  //    (Real automated bank/gateway transfer execution remains disabled)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/settlements',
    requireFinancePermission('finance', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [batches, items, history, partners] = await Promise.all([
          db.select().from(settlementBatches).orderBy(desc(settlementBatches.createdAt)),
          db.select().from(settlementItems),
          db.select().from(settlementStatusHistory).orderBy(desc(settlementStatusHistory.createdAt)),
          db
            .select({
              id: partnerProfiles.id,
              businessName: partnerProfiles.businessName,
              partnerCode: partnerProfiles.partnerCode,
              partnerTier: partnerProfiles.partnerTier,
            })
            .from(partnerProfiles),
        ]);

        const partnerMap = new Map(partners.map((p) => [p.id, p]));
        const itemsByBatch = new Map<string, typeof items>();
        for (const it of items) {
          const list = itemsByBatch.get(it.batchId) ?? [];
          list.push(it);
          itemsByBatch.set(it.batchId, list);
        }
        const histByBatch = new Map<string, typeof history>();
        for (const h of history) {
          const list = histByBatch.get(h.batchId) ?? [];
          list.push(h);
          histByBatch.set(h.batchId, list);
        }

        return res.json({
          ok: true,
          executionMode: 'manual_preparation_only',
          automatedBankExecutionEnabled: false,
          items: batches.map((b) => ({
            ...b,
            partnerName: partnerMap.get(b.partnerId)?.businessName ?? b.partnerId,
            partnerCode: partnerMap.get(b.partnerId)?.partnerCode ?? '-',
            lineItems: itemsByBatch.get(b.id) ?? [],
            history: histByBatch.get(b.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat daftar settlement.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/settlements',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const walletId = String(req.body?.walletId ?? '').trim();
      const totalAmount = Math.round(Number(req.body?.totalAmount ?? 0));
      const payoutChannelLabel = String(req.body?.payoutChannelLabel ?? 'Manual Bank Transfer (Persiapan)').trim();
      const notes = String(req.body?.notes ?? '').trim() || null;

      if (!walletId || !Number.isInteger(totalAmount) || totalAmount <= 0) {
        return res.status(400).json({
          ok: false,
          message: 'Dompet mitra dan nominal persiapan settlement (> 0) wajib diisi.',
        });
      }

      try {
        const wRows = await db
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.id, walletId))
          .limit(1);
        if (wRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Dompet mitra tidak ditemukan.' });
        }
        const wallet = wRows[0];

        const partnerRows = await db
          .select({ partnerTier: partnerProfiles.partnerTier, businessName: partnerProfiles.businessName })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, wallet.partnerId))
          .limit(1);
        if (partnerRows[0]?.partnerTier === 'dgoinks_hub') {
          return res.status(400).json({
            ok: false,
            message:
              'Perusahaan Pusat tidak membuat batch settlement penjualan untuk DGOINKS Hub. Seluruh pembayaran pelanggan masuk langsung ke rekening/QRIS resmi DGOINKS Hub.',
          });
        }

        const check = canApplyWalletOutflow({
          walletStatus: wallet.status,
          availableBalance: wallet.availableBalance,
          amount: totalAmount,
        });
        if (!check.allowed) {
          return res.status(400).json({ ok: false, message: check.reason });
        }

        const batchId = crypto.randomUUID();
        const batchNumber = generateFinanceCode('STL');
        const submitImmediately = Boolean(req.body?.submitImmediately);
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          await tx.insert(settlementBatches).values({
            id: batchId,
            batchNumber,
            partnerId: wallet.partnerId,
            walletId: wallet.id,
            currency: wallet.currency,
            totalAmount,
            payoutChannelLabel,
            executionMode: 'manual_preparation_only',
            status: submitImmediately ? 'PENDING_APPROVAL' : 'DRAFT',
            createdByUserId: actor.id,
            submittedAt: submitImmediately ? nowIso : null,
            notes,
          });

          await tx.insert(settlementItems).values({
            id: crypto.randomUUID(),
            batchId,
            description: `Persiapan pencairan saldo tersedia Dompet Mitra (${payoutChannelLabel})`,
            amount: totalAmount,
          });

          await tx.insert(settlementStatusHistory).values({
            id: crypto.randomUUID(),
            batchId,
            fromStatus: null,
            toStatus: submitImmediately ? 'PENDING_APPROVAL' : 'DRAFT',
            actorUserId: actor.id,
            reason: notes ?? 'Draft persiapan settlement dibuat',
          });

          if (submitImmediately) {
            const beforeAvail = wallet.availableBalance;
            const afterAvail = beforeAvail - totalAmount;
            await tx.insert(walletLedger).values({
              id: crypto.randomUUID(),
              walletId: wallet.id,
              partnerId: wallet.partnerId,
              entryNumber: generateFinanceCode('LDG'),
              transactionType: 'SETTLEMENT_RESERVATION',
              direction: 'debit',
              amount: totalAmount,
              balanceBeforeAvailable: beforeAvail,
              balanceAfterAvailable: afterAvail,
              balanceBeforeReserved: wallet.reservedBalance,
              balanceAfterReserved: wallet.reservedBalance + totalAmount,
              referenceType: 'settlement',
              referenceId: batchId,
              idempotencyKey: `STL_RES:${batchId}`,
              description: `Pencadangan dana untuk pengajuan settlement ${batchNumber}`,
              createdByUserId: actor.id,
            });
            await recalculateAndSyncWalletInTx(tx, wallet.id, wallet.partnerId, nowIso);
          }
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'settlement',
          action: 'settlement_batch_created',
          targetTable: 'settlement_batches',
          targetId: batchId,
          amount: totalAmount,
          currency: wallet.currency,
          details: { batchNumber, submitImmediately },
        });

        await createAndQueueBusinessNotification(db, {
          recipientUserId: wallet.userId,
          category: 'finance',
          messageGroup: 'transactional',
          notificationType: 'settlement_created',
          title: `Batch Settlement ${batchNumber} Dibuat`,
          message: `Batch settlement ${batchNumber} senilai Rp ${totalAmount.toLocaleString('id-ID')} (${payoutChannelLabel}) dibuat dengan status ${submitImmediately ? 'PENDING_APPROVAL' : 'DRAFT'}.`,
          relatedEntityType: 'settlement_batches',
          relatedRecordId: batchId,
          priority: 'normal',
          idempotencyKey: `stl_created:${batchId}`,
          emailTemplateKey: 'settlement_status',
          whatsappTemplateKey: 'wa_settlement_status',
          templateVariables: {
            batchNumber,
            amount: `Rp ${totalAmount.toLocaleString('id-ID')}`,
            status: submitImmediately ? 'PENDING_APPROVAL' : 'DRAFT',
          },
        });

        return res.status(201).json({
          ok: true,
          id: batchId,
          batchNumber,
          message: `Batch settlement ${batchNumber} berhasil disiapkan (eksekusi otomatis nonaktif).`,
        });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat batch settlement.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/settlements/:id/transition',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '');
      const toStatus = String(req.body?.toStatus ?? '').trim() as SettlementBatchStatus;
      const reason = String(req.body?.reason ?? '').trim() || null;
      const externalReference = String(req.body?.externalReference ?? '').trim() || null;

      try {
        const bRows = await db
          .select()
          .from(settlementBatches)
          .where(eq(settlementBatches.id, id))
          .limit(1);
        if (bRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Batch settlement tidak ditemukan.' });
        }
        const batch = bRows[0];
        const fromStatus = batch.status as SettlementBatchStatus;

        if (!canTransitionSettlementStatus(fromStatus, toStatus)) {
          return res.status(400).json({
            ok: false,
            message: `Transisi settlement dari "${fromStatus}" ke "${toStatus}" tidak diizinkan.`,
          });
        }

        const wRows = await db
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.id, batch.walletId))
          .limit(1);
        const wallet = wRows[0];
        if (!wallet) {
          return res.status(404).json({ ok: false, message: 'Dompet mitra terkait tidak ditemukan.' });
        }

        if (toStatus === 'APPROVED') {
          const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, actor);
          const hasApprovePerm =
            isSuperAdmin || evaluatePermissionFromGrants(roleCodes, grants, 'finance', 'approve');
          if (!hasApprovePerm) {
            return res.status(403).json({
              ok: false,
              message: 'Izin "finance.approve" diperlukan untuk menyetujui settlement.',
            });
          }
          const sod = canApproveWithSeparation({
            actorUserId: actor.id,
            creatorOrRequesterUserId: batch.createdByUserId,
            beneficiaryUserId: wallet.userId,
          });
          if (!sod.allowed) {
            return res.status(403).json({ ok: false, message: sod.reason });
          }
        }

        if (toStatus === 'PAID' && !externalReference) {
          return res.status(400).json({
            ok: false,
            message: 'Referensi bukti transfer manual wajib dicatat sebelum menandai PAID.',
          });
        }

        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          const curWallet = (
            await tx.select().from(partnerWallets).where(eq(partnerWallets.id, wallet.id)).limit(1)
          )[0];

          const existingReserve = await tx
            .select({ id: walletLedger.id })
            .from(walletLedger)
            .where(eq(walletLedger.idempotencyKey, `STL_RES:${batch.id}`))
            .limit(1);

          // Ensure funds are reserved upon submission to PENDING_APPROVAL
          if (toStatus === 'PENDING_APPROVAL' && existingReserve.length === 0) {
            const check = canApplyWalletOutflow({
              walletStatus: curWallet.status,
              availableBalance: curWallet.availableBalance,
              amount: batch.totalAmount,
            });
            if (!check.allowed) {
              throw new Error(check.reason);
            }
            await tx.insert(walletLedger).values({
              id: crypto.randomUUID(),
              walletId: curWallet.id,
              partnerId: curWallet.partnerId,
              entryNumber: generateFinanceCode('LDG'),
              transactionType: 'SETTLEMENT_RESERVATION',
              direction: 'debit',
              amount: batch.totalAmount,
              balanceBeforeAvailable: curWallet.availableBalance,
              balanceAfterAvailable: curWallet.availableBalance - batch.totalAmount,
              balanceBeforeReserved: curWallet.reservedBalance,
              balanceAfterReserved: curWallet.reservedBalance + batch.totalAmount,
              referenceType: 'settlement',
              referenceId: batch.id,
              idempotencyKey: `STL_RES:${batch.id}`,
              description: `Pencadangan dana untuk persetujuan settlement ${batch.batchNumber}`,
              createdByUserId: actor.id,
            });
          }

          // Release reserved funds if cancelled or failed (and reservation occurred)
          if ((toStatus === 'CANCELLED' || toStatus === 'FAILED') && existingReserve.length > 0) {
            const existingRelease = await tx
              .select({ id: walletLedger.id })
              .from(walletLedger)
              .where(eq(walletLedger.idempotencyKey, `STL_REL:${batch.id}`))
              .limit(1);
            if (existingRelease.length === 0) {
              await tx.insert(walletLedger).values({
                id: crypto.randomUUID(),
                walletId: curWallet.id,
                partnerId: curWallet.partnerId,
                entryNumber: generateFinanceCode('LDG'),
                transactionType: 'SETTLEMENT_RELEASE',
                direction: 'credit',
                amount: batch.totalAmount,
                balanceBeforeAvailable: curWallet.availableBalance,
                balanceAfterAvailable: curWallet.availableBalance + batch.totalAmount,
                balanceBeforeReserved: curWallet.reservedBalance,
                balanceAfterReserved: Math.max(0, curWallet.reservedBalance - batch.totalAmount),
                referenceType: 'settlement',
                referenceId: batch.id,
                idempotencyKey: `STL_REL:${batch.id}`,
                description: `Pelepasan dana cadangan settlement ${batch.batchNumber} (${toStatus})`,
                createdByUserId: actor.id,
              });
            }
          }

          // Finalize reserved -> debited when PAID is recorded with manual external reference
          if (toStatus === 'PAID') {
            if (curWallet.reservedBalance < batch.totalAmount) {
              throw new Error('Saldo dicadangkan (reserved) tidak mencukupi untuk menyelesaikan debit settlement.');
            }
            await tx.insert(walletLedger).values({
              id: crypto.randomUUID(),
              walletId: curWallet.id,
              partnerId: curWallet.partnerId,
              entryNumber: generateFinanceCode('LDG'),
              transactionType: 'SETTLEMENT_DEBIT',
              direction: 'debit',
              amount: batch.totalAmount,
              balanceBeforeAvailable: curWallet.availableBalance,
              balanceAfterAvailable: curWallet.availableBalance,
              balanceBeforeReserved: curWallet.reservedBalance,
              balanceAfterReserved: curWallet.reservedBalance - batch.totalAmount,
              referenceType: 'settlement',
              referenceId: batch.id,
              idempotencyKey: `STL_DEB:${batch.id}`,
              description: `Debit settlement ${batch.batchNumber} selesai (Ref: ${externalReference})`,
              createdByUserId: actor.id,
              approvedByUserId: batch.approvedByUserId ?? actor.id,
            });
          }

          const updates: Record<string, unknown> = {
            status: toStatus,
            updatedAt: nowIso,
          };
          if (toStatus === 'PENDING_APPROVAL') updates.submittedAt = nowIso;
          if (toStatus === 'APPROVED') {
            updates.approvedByUserId = actor.id;
            updates.approvedAt = nowIso;
          }
          if (toStatus === 'PROCESSING') updates.processedAt = nowIso;
          if (toStatus === 'PAID') {
            updates.paidAt = nowIso;
            updates.externalReference = externalReference;
          }
          if (toStatus === 'RECONCILED') updates.reconciledAt = nowIso;

          await tx.update(settlementBatches).set(updates).where(eq(settlementBatches.id, id));

          await tx.insert(settlementStatusHistory).values({
            id: crypto.randomUUID(),
            batchId: id,
            fromStatus,
            toStatus,
            actorUserId: actor.id,
            reason: reason ?? (externalReference ? `Ref: ${externalReference}` : `Status diubah ke ${toStatus}`),
          });

          await recalculateAndSyncWalletInTx(tx, curWallet.id, curWallet.partnerId, nowIso);
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'settlement',
          action: `settlement_${toStatus.toLowerCase()}`,
          targetTable: 'settlement_batches',
          targetId: id,
          amount: batch.totalAmount,
          currency: batch.currency,
          details: { batchNumber: batch.batchNumber, fromStatus, toStatus, externalReference, reason },
        });

        await createAndQueueBusinessNotification(db, {
          recipientUserId: wallet.userId,
          category: 'finance',
          messageGroup: 'transactional',
          notificationType: `settlement_${toStatus.toLowerCase()}`,
          title: `Status Settlement ${batch.batchNumber}: ${toStatus}`,
          message: `Status settlement ${batch.batchNumber} senilai Rp ${batch.totalAmount.toLocaleString('id-ID')} diperbarui dari ${fromStatus} menjadi ${toStatus}.`,
          relatedEntityType: 'settlement_batches',
          relatedRecordId: id,
          priority: toStatus === 'PAID' || toStatus === 'FAILED' ? 'high' : 'normal',
          idempotencyKey: `stl_status:${id}:${toStatus}`,
          emailTemplateKey: 'settlement_status',
          whatsappTemplateKey: 'wa_settlement_status',
          templateVariables: {
            batchNumber: batch.batchNumber,
            amount: `Rp ${batch.totalAmount.toLocaleString('id-ID')}`,
            status: toStatus,
          },
        });

        return res.json({
          ok: true,
          status: toStatus,
          message: `Status settlement ${batch.batchNumber} diperbarui ke ${toStatus}.`,
        });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui status settlement.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 8. Financial Reconciliation Runner & History
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/reconciliations',
    requireFinancePermission('finance', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const rows = await db
          .select()
          .from(financialReconciliation)
          .orderBy(desc(financialReconciliation.createdAt))
          .limit(30);
        return res.json({ ok: true, items: rows });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat riwayat rekonsiliasi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/reconciliations',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const periodLabel = String(req.body?.periodLabel ?? new Date().toISOString().slice(0, 7)).trim();
      const notes = String(req.body?.notes ?? '').trim() || null;

      try {
        const [paidOrders, wallets, ledgerEntries, comms, batches] = await Promise.all([
          db
            .select({
              totalAmount: orders.totalAmount,
              orderStatus: orders.orderStatus,
              paymentStatus: payments.paymentStatus,
            })
            .from(orders)
            .innerJoin(payments, eq(orders.id, payments.orderId))
            .where(eq(payments.paymentStatus, 'paid')),
          db.select().from(partnerWallets),
          db
            .select()
            .from(walletLedger)
            .orderBy(asc(sql`rowid`)),
          db.select().from(commissionRecords),
          db.select().from(settlementBatches),
        ]);

        const totalVerifiedSales = paidOrders
          .filter((o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'returned')
          .reduce((s, o) => s + Math.max(0, o.totalAmount), 0);

        const totalEligibleCommissions = comms
          .filter((c) => ['pending_review', 'approved', 'credited'].includes(c.status))
          .reduce((s, c) => s + c.commissionAmount, 0);

        const totalCreditedCommRecords = comms
          .filter((c) => c.status === 'credited')
          .reduce((s, c) => s + c.commissionAmount, 0);

        let totalCreditedCommLedger = 0;
        const ledgerByWallet = new Map<string, Array<{ transactionType: string; amount: number }>>();
        for (const e of ledgerEntries) {
          const list = ledgerByWallet.get(e.walletId) ?? [];
          list.push({ transactionType: e.transactionType, amount: e.amount });
          ledgerByWallet.set(e.walletId, list);
          if (e.transactionType === 'COMMISSION_CREDIT') {
            totalCreditedCommLedger += e.amount;
          } else if (e.transactionType === 'COMMISSION_REVERSAL') {
            totalCreditedCommLedger -= e.amount;
          }
        }

        let ledgerSumAvailable = 0;
        let ledgerSumReserved = 0;
        let totalWalletCredits = 0;
        let totalWalletDebits = 0;
        let negativeAnomalyCount = 0;

        for (const w of wallets) {
          const d = deriveWalletBalancesFromLedger(ledgerByWallet.get(w.id) ?? [], 0);
          ledgerSumAvailable += d.availableBalance;
          ledgerSumReserved += d.reservedBalance;
          totalWalletCredits += d.totalCredited;
          totalWalletDebits += d.totalDebited;
          if (d.negativeBalanceAnomaly) negativeAnomalyCount += 1;
        }

        const walletReportedAvailable = wallets.reduce((s, w) => s + w.availableBalance, 0);
        const walletReportedReserved = wallets.reduce((s, w) => s + w.reservedBalance, 0);

        const evalRes = evaluateReconciliationSummary({
          walletReportedAvailable,
          walletReportedReserved,
          ledgerSumAvailable,
          ledgerSumReserved,
          totalCreditedCommissionLedger: totalCreditedCommLedger,
          totalCreditedCommissionRecords: totalCreditedCommRecords,
          negativeAnomalyCount,
        });

        const totalSettlementReserved = batches
          .filter((b) => ['PENDING_APPROVAL', 'APPROVED', 'PROCESSING'].includes(b.status))
          .reduce((s, b) => s + b.totalAmount, 0);
        const totalSettlementPaid = batches
          .filter((b) => b.status === 'PAID' || b.status === 'RECONCILED')
          .reduce((s, b) => s + b.totalAmount, 0);

        const recId = crypto.randomUUID();
        const recNum = generateFinanceCode('REC');

        await db.insert(financialReconciliation).values({
          id: recId,
          reconciliationNumber: recNum,
          periodLabel,
          totalVerifiedSales,
          totalEligibleCommissions,
          totalWalletCredits,
          totalWalletDebits,
          totalSettlementReserved,
          totalSettlementPaid,
          ledgerSumAvailable,
          walletReportedAvailable,
          varianceAmount: evalRes.varianceAmount,
          mismatchCount: evalRes.mismatchCount,
          mismatchDetailsJson: JSON.stringify(evalRes.mismatches),
          status: evalRes.status,
          reconciledByUserId: actor.id,
          notes,
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'reconciliation',
          action: 'reconciliation_executed',
          targetTable: 'financial_reconciliation',
          targetId: recId,
          amount: evalRes.varianceAmount,
          details: {
            reconciliationNumber: recNum,
            status: evalRes.status,
            mismatchCount: evalRes.mismatchCount,
          },
        });

        return res.status(201).json({
          ok: true,
          reconciliationNumber: recNum,
          evaluation: evalRes,
          message:
            evalRes.status === 'matched'
              ? `Rekonsiliasi ${recNum} COCOK (0 selisih).`
              : `Rekonsiliasi ${recNum} mendeteksi ${evalRes.mismatchCount} ketidaksesuaian.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menjalankan rekonsiliasi keuangan.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 9. Financial Audit Logs & Exportable Partner Financial Reports
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/audit-logs',
    requireFinancePermission('finance', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const rows = await db
          .select({
            id: financialAuditLogs.id,
            actorEmail: users.email,
            actorName: users.fullName,
            actorRole: financialAuditLogs.actorRole,
            eventType: financialAuditLogs.eventType,
            action: financialAuditLogs.action,
            targetTable: financialAuditLogs.targetTable,
            targetId: financialAuditLogs.targetId,
            amount: financialAuditLogs.amount,
            currency: financialAuditLogs.currency,
            detailsJson: financialAuditLogs.detailsJson,
            createdAt: financialAuditLogs.createdAt,
          })
          .from(financialAuditLogs)
          .leftJoin(users, eq(financialAuditLogs.actorUserId, users.id))
          .orderBy(desc(financialAuditLogs.createdAt))
          .limit(150);

        return res.json({ ok: true, items: rows });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat audit trail keuangan.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/finance/reports',
    requireFinancePermission('finance', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const type = String(req.query.type ?? 'commission_by_partner').trim();
      const format = String(req.query.format ?? 'json').trim();

      if (format === 'csv') {
        const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, actor);
        const canExport =
          isSuperAdmin || evaluatePermissionFromGrants(roleCodes, grants, 'finance', 'export');
        if (!canExport) {
          return res.status(403).json({
            ok: false,
            message: 'Izin "finance.export" diperlukan untuk mengekspor laporan CSV.',
          });
        }
      }

      try {
        let headers: string[] = [];
        let rows: Array<Array<string | number | boolean | null>> = [];

        if (type === 'wallet_balances') {
          const data = await db
            .select({
              partnerCode: partnerProfiles.partnerCode,
              businessName: partnerProfiles.businessName,
              partnerTier: partnerProfiles.partnerTier,
              availableBalance: partnerWallets.availableBalance,
              pendingBalance: partnerWallets.pendingBalance,
              reservedBalance: partnerWallets.reservedBalance,
              totalCredited: partnerWallets.totalCredited,
              totalDebited: partnerWallets.totalDebited,
              status: partnerWallets.status,
            })
            .from(partnerWallets)
            .innerJoin(partnerProfiles, eq(partnerWallets.partnerId, partnerProfiles.id));

          headers = ['Kode Mitra', 'Nama Usaha', 'Kategori', 'Tersedia', 'Tertunda', 'Dicadangkan', 'Total Kredit', 'Total Debit', 'Status'];
          rows = data.map((d) => [
            d.partnerCode,
            d.businessName,
            d.partnerTier,
            d.availableBalance,
            d.pendingBalance,
            d.reservedBalance,
            d.totalCredited,
            d.totalDebited,
            d.status,
          ]);
        } else if (type === 'settlements') {
          const data = await db
            .select({
              batchNumber: settlementBatches.batchNumber,
              partnerCode: partnerProfiles.partnerCode,
              businessName: partnerProfiles.businessName,
              totalAmount: settlementBatches.totalAmount,
              status: settlementBatches.status,
              externalReference: settlementBatches.externalReference,
              createdAt: settlementBatches.createdAt,
            })
            .from(settlementBatches)
            .innerJoin(partnerProfiles, eq(settlementBatches.partnerId, partnerProfiles.id))
            .orderBy(desc(settlementBatches.createdAt));

          headers = ['No. Batch', 'Kode Mitra', 'Mitra', 'Nominal (IDR)', 'Status', 'Referensi Eksternal', 'Dibuat'];
          rows = data.map((d) => [
            d.batchNumber,
            d.partnerCode,
            d.businessName,
            d.totalAmount,
            d.status,
            d.externalReference ?? '-',
            d.createdAt,
          ]);
        } else if (type === 'hub_centric_ledger') {
          const overview = await loadHubCentricFinanceLedger(db);
          headers = [
            'Kelompok Keuangan',
            'Metrik',
            'Nominal (IDR)',
            'Keterangan',
          ];
          const l = overview.ledger;
          rows = [
            ['1. Keuangan Perusahaan Pusat (PT AINK JAYA SEJAHTERA)', 'Pengadaan Stok Hub Lunas (PO Hub -> HQ)', l.group1CompanyHqFinance.hqProcurementPaidRevenue, l.group1CompanyHqFinance.note],
            ['1. Keuangan Perusahaan Pusat (PT AINK JAYA SEJAHTERA)', 'Tagihan Pengadaan Stok Hub Menunggu Bayar', l.group1CompanyHqFinance.hqProcurementPendingValue, 'Piutang PO Hub ke Pusat'],
            ['1. Keuangan Perusahaan Pusat (PT AINK JAYA SEJAHTERA)', 'Penerimaan Paket Kemitraan Hub/Reseller', l.group1CompanyHqFinance.hqPackagePaidRevenue, 'Biaya pendaftaran/paket'],
            ['1. Keuangan Perusahaan Pusat (PT AINK JAYA SEJAHTERA)', 'Total Penerimaan Terverifikasi Pusat', l.group1CompanyHqFinance.hqTotalVerifiedRevenue, 'Pendapatan riil Pusat'],
            ['2. Penjualan Langsung DGOINKS Hub (Non-Kas Pusat)', 'Penjualan Pelanggan POS Hub (Terverifikasi)', l.group2HubDirectSales.hubPosPaidSales, 'Masuk langsung ke rekening/QRIS Hub'],
            ['2. Penjualan Langsung DGOINKS Hub (Non-Kas Pusat)', 'Penjualan Pelanggan Website/Pickup Hub (Terverifikasi)', l.group2HubDirectSales.hubOnlinePaidSales, 'Masuk langsung ke rekening/QRIS Hub'],
            ['2. Penjualan Langsung DGOINKS Hub (Non-Kas Pusat)', 'Total Penjualan Pelanggan Hub (Gross)', l.group2HubDirectSales.hubGrossSalesTotal, l.group2HubDirectSales.note],
            ['2. Penjualan Langsung DGOINKS Hub (Non-Kas Pusat)', 'Total Refund Pelanggan di Hub', l.group2HubDirectSales.hubTotalRefunds, 'Dikelola Hub'],
            ['2. Penjualan Langsung DGOINKS Hub (Non-Kas Pusat)', 'HPP Stok Hub (COGS Pembelian ke Pusat)', l.group2HubDirectSales.hubCogsTotal, overview.cogsNote],
            ['2. Penjualan Langsung DGOINKS Hub (Non-Kas Pusat)', 'Estimasi Margin Kotor Hub', l.group2HubDirectSales.hubGrossMargin, 'Tidak pernah dipotong komisi affiliate'],
            ['3. Kewajiban Komisi Affiliate (Ditanggung Pusat)', 'Komisi Affiliate Menunggu Review', l.group3AffiliateLiability.affiliatePendingAmount, l.group3AffiliateLiability.note],
            ['3. Kewajiban Komisi Affiliate (Ditanggung Pusat)', 'Komisi Affiliate Disetujui / Siap Cair', l.group3AffiliateLiability.affiliateApprovedAmount, 'Kewajiban HQ ke Affiliate'],
            ['3. Kewajiban Komisi Affiliate (Ditanggung Pusat)', 'Komisi Affiliate Sudah Dibayarkan Pusat', l.group3AffiliateLiability.affiliatePaidOutAmount, 'Realisasi payout HQ'],
            ['3. Kewajiban Komisi Affiliate (Ditanggung Pusat)', 'Potongan Komisi dari Margin Hub', 0, 'Selalu Rp 0 (ditanggung 100% Pusat)'],
          ];
        } else if (type === 'hub_margin_summary') {
          const overview = await loadHubCentricFinanceLedger(db);
          headers = [
            'Kode Hub',
            'Nama Hub',
            'Status Pembayaran Hub',
            'PO Dibayar ke Pusat (IDR)',
            'Penjualan Pelanggan Terverifikasi (IDR)',
            'Menunggu Verifikasi (IDR)',
            'Refund Hub (IDR)',
            'HPP Tercatat (IDR)',
            'Margin Kotor Hub (IDR)',
            'Potongan Komisi Affiliate dari Hub (IDR)',
          ];
          rows = overview.hubsSummary.map((h) => [
            h.partnerCode,
            h.businessName,
            h.paymentVerificationStatus,
            h.hqProcurementPaidTotal,
            h.directSalesVerifiedTotal,
            h.pendingVerificationTotal,
            h.refundedTotal,
            h.recordedCogsTotal,
            h.grossMarginTotal,
            0,
          ]);
        } else {
          // commission_by_partner
          const data = await db
            .select({
              commissionNumber: commissionRecords.commissionNumber,
              sourceOrderNumber: commissionRecords.sourceOrderNumber,
              partnerCode: partnerProfiles.partnerCode,
              businessName: partnerProfiles.businessName,
              partnerTier: commissionRecords.partnerTier,
              eligibleBaseAmount: commissionRecords.eligibleBaseAmount,
              commissionAmount: commissionRecords.commissionAmount,
              status: commissionRecords.status,
              calculatedAt: commissionRecords.calculatedAt,
            })
            .from(commissionRecords)
            .innerJoin(partnerProfiles, eq(commissionRecords.partnerId, partnerProfiles.id))
            .orderBy(desc(commissionRecords.calculatedAt));

          headers = ['No. Komisi', 'No. Pesanan', 'Kode Mitra', 'Mitra', 'Kategori', 'Dasar (IDR)', 'Komisi (IDR)', 'Status', 'Tanggal'];
          rows = data.map((d) => [
            d.commissionNumber,
            d.sourceOrderNumber,
            d.partnerCode,
            d.businessName,
            d.partnerTier,
            d.eligibleBaseAmount,
            d.commissionAmount,
            d.status,
            d.calculatedAt,
          ]);
        }

        if (format === 'csv') {
          const csvBody = buildSafeCsvContent(headers, rows);
          await writeFinancialAuditLog(db, {
            actorUserId: actor.id,
            actorRole: actor.roleCode,
            eventType: 'report',
            action: 'financial_report_exported',
            targetTable: 'reports',
            targetId: type,
            details: { rowCount: rows.length },
          });
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="dgoinks-finance-${type}.csv"`);
          return res.send(csvBody);
        }

        return res.json({ ok: true, reportType: type, headers, rows, total: rows.length });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat laporan keuangan.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 9b. Hub-Centric Hybrid Financial Overview & Affiliate Budget Cap
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/hub-centric-overview',
    requireFinancePermission('finance', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const format = String(req.query.format ?? 'json').trim().toLowerCase();

      if (format === 'csv') {
        const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, actor);
        const canExport =
          isSuperAdmin || evaluatePermissionFromGrants(roleCodes, grants, 'finance', 'export');
        if (!canExport) {
          return res.status(403).json({
            ok: false,
            message: 'Izin "finance.export" diperlukan untuk mengekspor ikhtisar CSV.',
          });
        }
      }

      try {
        const overview = await loadHubCentricFinanceLedger(db);
        if (format === 'csv') {
          const headers = [
            'Kode Hub',
            'Nama Hub',
            'Status Pembayaran Hub',
            'Rekening/QRIS',
            'PO Dibayar ke Pusat (IDR)',
            'Penjualan Pelanggan Hub (IDR)',
            'Menunggu Verifikasi (IDR)',
            'Refund Hub (IDR)',
            'HPP Tercatat (IDR)',
            'Margin Kotor Hub (IDR)',
            'Komisi Affiliate Dipotong dari Hub (IDR)',
          ];
          const csvRows = overview.hubsSummary.map((h) => [
            h.partnerCode,
            h.businessName,
            h.paymentVerificationStatus,
            h.maskedPaymentSummary,
            h.hqProcurementPaidTotal,
            h.directSalesVerifiedTotal,
            h.pendingVerificationTotal,
            h.refundedTotal,
            h.recordedCogsTotal,
            h.grossMarginTotal,
            0,
          ]);
          const csvBody = buildSafeCsvContent(headers, csvRows);
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="dgoinks-hub-centric-ledger.csv"'
          );
          return res.send(csvBody);
        }

        return res.json({
          ok: true,
          ...overview,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Gagal memuat ikhtisar keuangan Hub-Centric.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/finance/affiliate-budget',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rawBudget = req.body?.affiliateBudgetCapIdr;
      const rawTtl = req.body?.orderReservationTtlMinutes;

      let parsedBudget: number | null | undefined = undefined;
      if (rawBudget !== undefined) {
        if (rawBudget === null || rawBudget === '') {
          parsedBudget = null;
        } else {
          const num = Math.round(Number(rawBudget));
          if (!Number.isFinite(num) || num < 0) {
            return res.status(400).json({
              ok: false,
              message: 'Batas anggaran komisi affiliate harus berupa angka >= 0 atau kosong.',
            });
          }
          parsedBudget = num === 0 ? null : num;
        }
      }

      let parsedTtl: number | undefined = undefined;
      if (rawTtl !== undefined) {
        const ttl = Math.round(Number(rawTtl));
        if (!Number.isFinite(ttl) || ttl < 15 || ttl > 10080) {
          return res.status(400).json({
            ok: false,
            message: 'Batas waktu reservasi stok pesanan (TTL) harus antara 15 hingga 10080 menit.',
          });
        }
        parsedTtl = ttl;
      }

      if (parsedBudget === undefined && parsedTtl === undefined) {
        return res.status(400).json({
          ok: false,
          message: 'Tidak ada parameter anggaran affiliate atau TTL reservasi yang dikirim.',
        });
      }

      try {
        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          if (parsedBudget !== undefined) {
            await tx
              .insert(systemSettings)
              .values({
                id: 'set_affiliate_commission_budget_idr',
                settingGroup: 'finance',
                settingKey: 'finance.affiliate_commission_budget_idr',
                valueJson: JSON.stringify(parsedBudget),
                isSensitive: false,
                updatedByUserId: actor.id,
                updatedAt: nowIso,
              })
              .onConflictDoUpdate({
                target: systemSettings.settingKey,
                set: {
                  valueJson: JSON.stringify(parsedBudget),
                  updatedByUserId: actor.id,
                  updatedAt: nowIso,
                },
              });
          }
          if (parsedTtl !== undefined) {
            await tx
              .insert(systemSettings)
              .values({
                id: 'set_order_reservation_ttl_minutes',
                settingGroup: 'finance',
                settingKey: 'finance.order_reservation_ttl_minutes',
                valueJson: JSON.stringify(parsedTtl),
                isSensitive: false,
                updatedByUserId: actor.id,
                updatedAt: nowIso,
              })
              .onConflictDoUpdate({
                target: systemSettings.settingKey,
                set: {
                  valueJson: JSON.stringify(parsedTtl),
                  updatedByUserId: actor.id,
                  updatedAt: nowIso,
                },
              });
          }
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'policy',
          action: 'affiliate_budget_and_ttl_updated',
          targetTable: 'system_settings',
          targetId: 'finance.affiliate_commission_budget_idr',
          amount: parsedBudget ?? null,
          details: {
            affiliateBudgetCapIdr: parsedBudget,
            orderReservationTtlMinutes: parsedTtl,
          },
        });

        const overview = await loadHubCentricFinanceLedger(db);
        return res.json({
          ok: true,
          message: 'Kebijakan anggaran komisi affiliate Pusat & batas reservasi stok diperbarui.',
          ...overview,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Gagal memperbarui anggaran komisi affiliate.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 10. Official Affiliate Policy Config & Affiliate Payout Governance
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/affiliate-policy-config',
    requireFinancePermission('commissions', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [defaultRateBps, officialPolicies, productRows] = await Promise.all([
          getDefaultAffiliateRateSetting(db),
          db
            .select()
            .from(commissionPolicies)
            .where(eq(commissionPolicies.code, 'OFFICIAL_AFFILIATE_5PCT'))
            .limit(1),
          db
            .select({
              id: products.id,
              affiliateEligible: products.affiliateEligible,
              commissionEligibilityStatus: products.commissionEligibilityStatus,
            })
            .from(products)
            .where(eq(products.status, 'active')),
        ]);

        return res.json({
          ok: true,
          defaultRateBps,
          defaultRatePercent: Number((defaultRateBps / 100).toFixed(2)),
          calculationBasis: 'net_eligible_product_sales',
          officialPolicy: officialPolicies[0] ?? null,
          productStats: {
            totalActive: productRows.length,
            eligible: productRows.filter(
              (p) => p.affiliateEligible && p.commissionEligibilityStatus === 'eligible'
            ).length,
            ineligible: productRows.filter((p) => p.commissionEligibilityStatus === 'ineligible')
              .length,
            notConfigured: productRows.filter(
              (p) => !p.affiliateEligible && p.commissionEligibilityStatus === 'not_configured'
            ).length,
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error ? err.message : 'Gagal memuat konfigurasi kebijakan affiliate.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/finance/affiliate-policy-config',
    requireSameOriginForCookieMutation,
    requireFinancePermission('commissions', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rawBps =
        req.body?.defaultRateBps !== undefined
          ? Math.round(Number(req.body.defaultRateBps))
          : req.body?.defaultRatePercent !== undefined
            ? Math.round(Number(req.body.defaultRatePercent) * 100)
            : NaN;

      if (!Number.isInteger(rawBps) || rawBps <= 0 || rawBps > 5000) {
        return res.status(400).json({
          ok: false,
          message:
            'Tarif komisi default harus antara 0,01% (1 bps) hingga 50,00% (5000 bps).',
        });
      }

      try {
        const nowIso = new Date().toISOString();
        const prevBps = await getDefaultAffiliateRateSetting(db);
        const currentCentralPolicy = await getCentralPricingPolicy(db);

        await db.transaction(async (tx) => {
          await tx
            .insert(systemSettings)
            .values({
              id: 'set_affiliate_default_rate_bps',
              settingGroup: 'finance',
              settingKey: 'affiliate.default_commission_rate_bps',
              valueJson: JSON.stringify(rawBps),
              isSensitive: false,
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            })
            .onConflictDoUpdate({
              target: systemSettings.settingKey,
              set: {
                valueJson: JSON.stringify(rawBps),
                updatedByUserId: actor.id,
                updatedAt: nowIso,
              },
            });

          await tx
            .insert(systemSettings)
            .values({
              id: 'set_pricing_central_policy',
              settingGroup: 'pricing',
              settingKey: 'pricing.central_policy',
              valueJson: JSON.stringify({
                ...currentCentralPolicy,
                defaultAffiliateCommissionBps: rawBps,
              }),
              isSensitive: false,
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            })
            .onConflictDoUpdate({
              target: systemSettings.settingKey,
              set: {
                valueJson: JSON.stringify({
                  ...currentCentralPolicy,
                  defaultAffiliateCommissionBps: rawBps,
                }),
                updatedByUserId: actor.id,
                updatedAt: nowIso,
              },
            });

          await tx
            .update(commissionPolicies)
            .set({
              commissionRateBps: rawBps,
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            })
            .where(eq(commissionPolicies.id, 'comm_policy_affiliate_official_5pct'));
        });

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'policy',
          action: 'default_affiliate_rate_updated',
          targetTable: 'system_settings',
          targetId: 'affiliate.default_commission_rate_bps',
          details: {
            previousRateBps: prevBps,
            newRateBps: rawBps,
            historicalRecordsUntouched: true,
          },
        });

        return res.json({
          ok: true,
          defaultRateBps: rawBps,
          defaultRatePercent: Number((rawBps / 100).toFixed(2)),
          message: `Tarif default affiliate diperbarui menjadi ${(rawBps / 100).toFixed(2).replace(/\.00$/, '')}%. Catatan komisi historis tetap tidak berubah.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error ? err.message : 'Gagal memperbarui tarif default affiliate.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/finance/attribution-settings',
    requireFinancePermission('commissions', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const settings = await getAffiliateAttributionSettings(db);
        return res.json({ ok: true, settings });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error ? err.message : 'Gagal memuat pengaturan atribusi affiliate.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/finance/attribution-settings',
    requireSameOriginForCookieMutation,
    requireFinancePermission('commissions', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      try {
        const prev = await getAffiliateAttributionSettings(db);
        const saved = await saveAffiliateAttributionSettings(
          db,
          {
            model: req.body?.model,
            cookieTtlDays: req.body?.cookieTtlDays,
            repeatPurchaseRule: req.body?.repeatPurchaseRule,
            expiredReferralHandling: req.body?.expiredReferralHandling,
            autoApproveOnDelivery: req.body?.autoApproveOnDelivery,
          },
          actor.id
        );

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'policy',
          action: 'affiliate_attribution_policy_updated',
          targetTable: 'system_settings',
          targetId: 'affiliate.attribution_policy',
          details: { previous: prev, updated: saved },
        });

        return res.json({
          ok: true,
          settings: saved,
          message: 'Kebijakan atribusi affiliate berhasil diperbarui.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error ? err.message : 'Gagal menyimpan pengaturan atribusi affiliate.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/finance/affiliate-payouts',
    requireFinancePermission('finance', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const rows = await db
          .select({
            id: affiliatePayoutRequests.id,
            payoutNumber: affiliatePayoutRequests.payoutNumber,
            affiliateProfileId: affiliatePayoutRequests.affiliateProfileId,
            userId: affiliatePayoutRequests.userId,
            requestedAmount: affiliatePayoutRequests.requestedAmount,
            currency: affiliatePayoutRequests.currency,
            bankName: affiliatePayoutRequests.bankName,
            bankAccountNumber: affiliatePayoutRequests.bankAccountNumber,
            bankAccountHolder: affiliatePayoutRequests.bankAccountHolder,
            status: affiliatePayoutRequests.status,
            paymentReference: affiliatePayoutRequests.paymentReference,
            notes: affiliatePayoutRequests.notes,
            processedByUserId: affiliatePayoutRequests.processedByUserId,
            processedAt: affiliatePayoutRequests.processedAt,
            createdAt: affiliatePayoutRequests.createdAt,
            affiliateCode: affiliateProfiles.affiliateCode,
            fullName: users.fullName,
            email: users.email,
          })
          .from(affiliatePayoutRequests)
          .leftJoin(
            affiliateProfiles,
            eq(affiliatePayoutRequests.affiliateProfileId, affiliateProfiles.id)
          )
          .leftJoin(users, eq(affiliatePayoutRequests.userId, users.id))
          .orderBy(desc(affiliatePayoutRequests.createdAt));

        return res.json({ ok: true, items: rows });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error ? err.message : 'Gagal memuat daftar pengajuan pencairan.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/affiliate-payouts/:id/process',
    requireSameOriginForCookieMutation,
    requireFinancePermission('finance', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const result = await processAffiliatePayoutDecision(db, {
        payoutId: String(req.params.id ?? '').trim(),
        actorUserId: actor.id,
        actorRole: actor.roleCode,
        decision: String(req.body?.decision ?? '').trim(),
        paymentReference: req.body?.paymentReference
          ? String(req.body.paymentReference).trim()
          : null,
        notes: req.body?.notes ? String(req.body.notes).trim() : null,
      });
      return res.status(result.statusCode).json(result.body);
    }
  );

  // ---------------------------------------------------------------------------
  // Stage 4: Historical Affiliate Commission Audit (Dry-Run & Super Admin Approval)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/finance/affiliate-reconciliation/preview',
    async (req: AuthedRequest, res: Response) => {
      const config = getTursoConfigStatus();
      const db = getDb();
      if (!config.configured || !db) {
        return res.status(503).json({ ok: false, message: config.message });
      }
      try {
        const user = await resolveSessionUser(req);
        if (!user) {
          return res.status(401).json({ ok: false, message: 'Autentikasi diperlukan.' });
        }
        const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, user);
        const canView =
          isSuperAdmin ||
          evaluatePermissionFromGrants(roleCodes, grants, 'commissions', 'view') ||
          evaluatePermissionFromGrants(roleCodes, grants, 'finance', 'view') ||
          evaluatePermissionFromGrants(roleCodes, grants, 'reconciliation', 'view');
        if (!canView) {
          return res.status(403).json({
            ok: false,
            message: 'Izin RBAC tidak mencukupi untuk melihat pratinjau rekonsiliasi komisi.',
          });
        }

        const preview = await buildHistoricalCommissionAuditPreview(db);
        return res.json({
          ok: true,
          dryRun: true,
          canApprovePosting: isSuperAdmin,
          ...preview,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Gagal menjalankan simulasi dry-run rekonsiliasi komisi historis.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/finance/affiliate-reconciliation/approve',
    requireSameOriginForCookieMutation,
    async (req: AuthedRequest, res: Response) => {
      const config = getTursoConfigStatus();
      const db = getDb();
      if (!config.configured || !db) {
        return res.status(503).json({ ok: false, message: config.message });
      }
      try {
        const user = await resolveSessionUser(req);
        if (!user) {
          return res.status(401).json({ ok: false, message: 'Autentikasi diperlukan.' });
        }
        const { isSuperAdmin } = await resolveUserGrants(db, user);
        if (!isSuperAdmin) {
          return res.status(403).json({
            ok: false,
            message:
              'Hanya Super Admin PT AINK JAYA SEJAHTERA yang berwenang menyetujui dan memposting komisi historis.',
          });
        }

        const confirmApproval = req.body?.confirmApproval === true;
        const auditReason = String(req.body?.auditReason ?? '').trim();
        const approveAllEligible = req.body?.approveAllEligible === true;
        const orderIds = Array.isArray(req.body?.orderIds)
          ? req.body.orderIds.map((v: unknown) => String(v ?? '').trim()).filter(Boolean)
          : [];

        if (!confirmApproval) {
          return res.status(400).json({
            ok: false,
            message:
              'Konfirmasi persetujuan eksplisit (confirmApproval=true) wajib dicentang sebelum posting saldo komisi historis.',
          });
        }
        if (auditReason.length < 5) {
          return res.status(400).json({
            ok: false,
            message: 'Alasan audit persetujuan minimal 5 karakter wajib diisi.',
          });
        }
        if (!approveAllEligible && orderIds.length === 0) {
          return res.status(400).json({
            ok: false,
            message:
              'Pilih minimal satu pesanan yang terlewat atau aktifkan mode approveAllEligible.',
          });
        }

        const result = await approveHistoricalCommissionReconciliation(db, {
          actorUserId: user.id,
          actorRole: user.roleCode,
          orderIds,
          approveAllEligible,
          auditReason,
        });
        return res.json(result);
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Gagal menyetujui dan memposting rekonsiliasi komisi historis.',
        });
      }
    }
  );
}

export interface HistoricalCommissionAuditPreviewResult {
  items: HistoricalCommissionCandidateRow[];
  skippedAttributedOrders: HistoricalAttributedSkippedRow[];
  summary: {
    totalPaidOrdersScanned: number;
    eligibleMissingOrdersCount: number;
    skippedAttributedCount: number;
    totalNetEligibleBaseAmount: number;
    totalExpectedCommissionAmount: number;
    totalAlreadyRecordedAmount: number;
    totalDeltaCommissionAmount: number;
    byTargetStatus: {
      credited: number;
      pending_review: number;
    };
  };
}

/**
 * Stage 4 Read-Only Dry-Run Audit:
 * Scans all paid historical orders (Website, HUB Pickup/Delivery, POS HUB)
 * that have valid Level-1 Affiliate attribution and missing/underpaid commission records.
 * Strictly performs ZERO database mutations.
 */
export async function buildHistoricalCommissionAuditPreview(
  db: DbInstance
): Promise<HistoricalCommissionAuditPreviewResult> {
  const paidPayments = await db
    .select()
    .from(payments)
    .where(eq(payments.paymentStatus, 'paid'));

  if (paidPayments.length === 0) {
    return {
      items: [],
      skippedAttributedOrders: [],
      summary: {
        totalPaidOrdersScanned: 0,
        eligibleMissingOrdersCount: 0,
        skippedAttributedCount: 0,
        totalNetEligibleBaseAmount: 0,
        totalExpectedCommissionAmount: 0,
        totalAlreadyRecordedAmount: 0,
        totalDeltaCommissionAmount: 0,
        byTargetStatus: { credited: 0, pending_review: 0 },
      },
    };
  }

  const paidPaymentByOrderId = new Map<string, typeof payments.$inferSelect>();
  for (const pay of paidPayments) {
    if (!paidPaymentByOrderId.has(pay.orderId)) {
      paidPaymentByOrderId.set(pay.orderId, pay);
    }
  }

  const paidOrderIds = Array.from(paidPaymentByOrderId.keys());

  const [
    allOrders,
    allOrderItems,
    allAffiliates,
    allPartners,
    allUsers,
    allReferrals,
    allCommissions,
    defaultAffiliateRateBps,
    attrPolicy,
    centralPricingPolicy,
  ] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(inArray(orders.id, paidOrderIds))
      .orderBy(desc(orders.createdAt)),
    db
      .select({
        orderId: orderItems.orderId,
        productId: orderItems.productId,
        productName: orderItems.productNameSnapshot,
        quantity: orderItems.quantity,
        lineTotalAmount: orderItems.lineTotalAmount,
        affiliateEligibleSnapshot: orderItems.affiliateEligibleSnapshot,
        commissionRateBpsSnapshot: orderItems.commissionRateBpsSnapshot,
        prodAffiliateEligible: products.affiliateEligible,
        prodCommissionEligibilityStatus: products.commissionEligibilityStatus,
        prodCommissionRateBps: products.commissionRateBps,
      })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(inArray(orderItems.orderId, paidOrderIds)),
    db.select().from(affiliateProfiles),
    db.select().from(partnerProfiles),
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        phoneWhatsapp: users.phoneWhatsapp,
        memberId: users.memberId,
        referredByMemberId: users.referredByMemberId,
      })
      .from(users),
    db
      .select()
      .from(referralRelationships)
      .where(eq(referralRelationships.status, 'active')),
    db
      .select()
      .from(commissionRecords)
      .where(inArray(commissionRecords.sourceOrderId, paidOrderIds)),
    getDefaultAffiliateRateSetting(db),
    getAffiliateAttributionSettings(db),
    getCentralPricingPolicy(db),
  ]);

  const affiliateByUserId = new Map(allAffiliates.map((a) => [a.userId, a]));
  const partnerById = new Map(allPartners.map((p) => [p.id, p]));
  const partnerByUserId = new Map(allPartners.map((p) => [p.userId, p]));
  const userById = new Map(allUsers.map((u) => [u.id, u]));
  const userByMemberId = new Map(
    allUsers.filter((u) => u.memberId).map((u) => [String(u.memberId), u])
  );
  const referralByReferredUserId = new Map(
    allReferrals.map((r) => [r.referredUserId, r])
  );

  const itemsByOrderId = new Map<string, typeof allOrderItems>();
  for (const it of allOrderItems) {
    const arr = itemsByOrderId.get(it.orderId) ?? [];
    arr.push(it);
    itemsByOrderId.set(it.orderId, arr);
  }

  const commissionsByOrderId = new Map<string, (typeof commissionRecords.$inferSelect)[]>();
  for (const comm of allCommissions) {
    if (!comm.sourceOrderId) continue;
    const arr = commissionsByOrderId.get(comm.sourceOrderId) ?? [];
    arr.push(comm);
    commissionsByOrderId.set(comm.sourceOrderId, arr);
  }

  const rows: HistoricalCommissionCandidateRow[] = [];
  const skippedAttributedOrders: HistoricalAttributedSkippedRow[] = [];

  for (const order of allOrders) {
    const paidPayment = paidPaymentByOrderId.get(order.id);
    if (!paidPayment) continue;

    const buyerUser = order.buyerUserId ? userById.get(order.buyerUserId) ?? null : null;
    const buyerEmail = buyerUser?.email ?? order.guestEmail ?? null;
    const buyerPhone = buyerUser?.phoneWhatsapp ?? order.guestPhone ?? null;

    let resolvedAffiliate: typeof affiliateProfiles.$inferSelect | null = null;
    let resolvedReferralRelId: string | null = null;

    if (order.affiliateUserId && order.affiliateUserId !== order.buyerUserId) {
      const aff = affiliateByUserId.get(order.affiliateUserId) ?? null;
      const affOwner = userById.get(order.affiliateUserId) ?? null;
      const selfCheck = isSelfReferralByIdentity({
        affiliateUserId: order.affiliateUserId,
        affiliateEmail: affOwner?.email,
        affiliatePhone: affOwner?.phoneWhatsapp,
        buyerUserId: order.buyerUserId,
        buyerEmail,
        buyerPhone,
      });
      if (aff && String(aff.activationStatus ?? '').toUpperCase() === 'ACTIVE' && !selfCheck.isSelf) {
        resolvedAffiliate = aff;
      }
    } else if (
      order.buyerUserId &&
      !order.affiliateUserId &&
      attrPolicy.repeatPurchaseRule !== 'link_only'
    ) {
      const rel = referralByReferredUserId.get(order.buyerUserId) ?? null;
      let referrerUserId = rel?.referrerUserId ?? null;
      if (!referrerUserId && buyerUser?.referredByMemberId) {
        referrerUserId = userByMemberId.get(buyerUser.referredByMemberId)?.id ?? null;
      }
      if (referrerUserId && referrerUserId !== order.buyerUserId) {
        const aff = affiliateByUserId.get(referrerUserId) ?? null;
        const affOwner = userById.get(referrerUserId) ?? null;
        const selfCheck = isSelfReferralByIdentity({
          affiliateUserId: referrerUserId,
          affiliateEmail: affOwner?.email,
          affiliatePhone: affOwner?.phoneWhatsapp,
          buyerUserId: order.buyerUserId,
          buyerEmail,
          buyerPhone,
        });
        if (aff && String(aff.activationStatus ?? '').toUpperCase() === 'ACTIVE' && !selfCheck.isSelf) {
          resolvedAffiliate = aff;
          resolvedReferralRelId = rel?.id ?? null;
        }
      }
    }

    if (!resolvedAffiliate) {
      continue;
    }

    const affOwner = userById.get(resolvedAffiliate.userId) ?? null;
    const affPartner = partnerByUserId.get(resolvedAffiliate.userId) ?? null;
    const hubPartner = order.fulfillmentPartnerId
      ? partnerById.get(order.fulfillmentPartnerId) ?? null
      : null;

    const fulfillmentHub = hubPartner
      ? `${hubPartner.businessName} (${hubPartner.partnerCode})`
      : order.fulfillmentLocationLabel
        ? order.fulfillmentLocationLabel
        : order.orderChannel === 'hub_pos'
          ? 'POS DGOINKS HUB'
          : 'Pusat PT AINK JAYA SEJAHTERA';

    const customerType: 'guest' | 'member' =
      order.customerType === 'guest' || !order.buyerUserId ? 'guest' : 'member';

    const orderComms = commissionsByOrderId.get(order.id) ?? [];
    const existingActiveRecorded = orderComms
      .filter(
        (c) =>
          c.partnerUserId === resolvedAffiliate!.userId &&
          !['cancelled', 'rejected', 'reversed'].includes(c.status)
      )
      .reduce((sum, c) => sum + Math.max(0, Number(c.commissionAmount || 0)), 0);

    const orderItemRows = itemsByOrderId.get(order.id) ?? [];

    const evaluation = evaluateHistoricalOrderForCommissionAudit({
      orderId: order.id,
      orderNumber: order.orderNumber,
      createdAt: order.createdAt,
      paidAt: paidPayment.paidAt ?? order.createdAt,
      orderStatus: order.orderStatus,
      orderChannel: order.orderChannel,
      paymentStatus: paidPayment.paymentStatus,
      customerType,
      fulfillmentHub,
      orderDiscountAmount: Number(order.discountAmount || 0),
      orderShippingAmount: Number(order.shippingCostAmount || 0),
      orderTaxAmount: Number(order.taxAmount || 0),
      orderServiceFeeAmount: Number(order.serviceFeeAmount || 0),
      orderTransactionFeeAmount: Number(order.transactionFeeAmount || 0),
      orderTotalAmount: Number(order.totalAmount || 0),
      promoAffiliateCalculationRule: centralPricingPolicy.promoAffiliateCalculationRule,
      affiliate: {
        userId: resolvedAffiliate.userId,
        partnerId: affPartner?.id ?? null,
        profileId: resolvedAffiliate.id,
        affiliateCode: order.affiliateCode || resolvedAffiliate.affiliateCode,
        affiliateName: affOwner?.fullName || resolvedAffiliate.affiliateCode,
        activationStatus: resolvedAffiliate.activationStatus,
        referralRelationshipId: resolvedReferralRelId,
      },
      items: orderItemRows.map((it) => ({
        productId: it.productId,
        productName: it.productName,
        quantity: Number(it.quantity || 0),
        lineTotalAmount: Number(it.lineTotalAmount || 0),
        affiliateEligible:
          it.affiliateEligibleSnapshot != null
            ? Boolean(it.affiliateEligibleSnapshot)
            : Boolean(it.prodAffiliateEligible),
        commissionEligibilityStatus:
          it.affiliateEligibleSnapshot != null
            ? it.affiliateEligibleSnapshot
              ? 'eligible'
              : 'ineligible'
            : String(it.prodCommissionEligibilityStatus ?? 'not_configured'),
        productCommissionRateBps:
          it.commissionRateBpsSnapshot ?? it.prodCommissionRateBps ?? null,
      })),
      existingActiveRecordedCommissionAmount: existingActiveRecorded,
      defaultRateBps: defaultAffiliateRateBps,
      autoApproveOnDelivery: attrPolicy.autoApproveOnDelivery,
    });

    if (evaluation.kind === 'missing_commission') {
      rows.push(evaluation.row);
    } else if (evaluation.kind === 'ineligible_products') {
      skippedAttributedOrders.push(evaluation.skipped);
    }
  }

  return {
    items: rows,
    skippedAttributedOrders,
    summary: {
      totalPaidOrdersScanned: allOrders.length,
      eligibleMissingOrdersCount: rows.length,
      skippedAttributedCount: skippedAttributedOrders.length,
      totalNetEligibleBaseAmount: rows.reduce((s, r) => s + r.netEligibleBaseAmount, 0),
      totalExpectedCommissionAmount: rows.reduce((s, r) => s + r.expectedCommissionAmount, 0),
      totalAlreadyRecordedAmount: rows.reduce((s, r) => s + r.alreadyRecordedAmount, 0),
      totalDeltaCommissionAmount: rows.reduce((s, r) => s + r.deltaCommissionAmount, 0),
      byTargetStatus: {
        credited: rows.filter((r) => r.targetCommissionStatus === 'credited').length,
        pending_review: rows.filter((r) => r.targetCommissionStatus === 'pending_review').length,
      },
    },
  };
}

export async function approveHistoricalCommissionReconciliation(
  db: DbInstance,
  params: {
    actorUserId: string;
    actorRole?: string | null;
    orderIds: string[];
    approveAllEligible: boolean;
    auditReason: string;
  }
): Promise<{
  ok: true;
  postedCount: number;
  skippedCount: number;
  totalPostedAmount: number;
  postedOrderIds: string[];
  message: string;
}> {
  const preview = await buildHistoricalCommissionAuditPreview(db);

  const selectedIdsSet = new Set(params.orderIds);
  const targetRows = params.approveAllEligible
    ? preview.items
    : preview.items.filter((row) => selectedIdsSet.has(row.orderId));

  if (targetRows.length === 0) {
    return {
      ok: true,
      postedCount: 0,
      skippedCount: 0,
      totalPostedAmount: 0,
      postedOrderIds: [],
      message: 'Tidak ada komisi historis yang perlu diposting (sudah terekonsiliasi atau tidak memenuhi syarat).',
    };
  }

  const activePolicies = await db
    .select()
    .from(commissionPolicies)
    .where(and(eq(commissionPolicies.policyStatus, 'active'), eq(commissionPolicies.mlmProhibited, true)));

  const officialPolicy =
    activePolicies.find((p) => p.code === 'OFFICIAL_AFFILIATE_5PCT') ??
    activePolicies.find(
      (p) =>
        (p.applicablePartnerTier === 'all' || p.applicablePartnerTier === 'reseller') &&
        p.calculationBasis === 'net_eligible_product_sales'
    );

  if (!officialPolicy) {
    throw new Error('Kebijakan komisi affiliate resmi belum aktif.');
  }

  const policyVersions = await db
    .select({ id: commissionPolicyVersions.id })
    .from(commissionPolicyVersions)
    .where(
      and(
        eq(commissionPolicyVersions.policyId, officialPolicy.id),
        eq(commissionPolicyVersions.versionNumber, officialPolicy.activeVersion)
      )
    )
    .limit(1);
  const policyVersionId = policyVersions[0]?.id ?? null;

  const targetOrderIds = targetRows.map((r) => r.orderId);
  const [orderRows, paidPaymentRows, affOwnerRows] = await Promise.all([
    db.select().from(orders).where(inArray(orders.id, targetOrderIds)),
    db
      .select()
      .from(payments)
      .where(and(inArray(payments.orderId, targetOrderIds), eq(payments.paymentStatus, 'paid'))),
    db
      .select({ id: users.id, fullName: users.fullName, phoneWhatsapp: users.phoneWhatsapp })
      .from(users)
      .where(
        inArray(
          users.id,
          Array.from(new Set(targetRows.map((r) => r.affiliateUserId)))
        )
      ),
  ]);

  const orderById = new Map(orderRows.map((o) => [o.id, o]));
  const paidPaymentByOrderId = new Map<string, typeof payments.$inferSelect>();
  for (const p of paidPaymentRows) {
    if (!paidPaymentByOrderId.has(p.orderId)) paidPaymentByOrderId.set(p.orderId, p);
  }
  const ownerById = new Map(affOwnerRows.map((u) => [u.id, u]));

  let postedCount = 0;
  let skippedCount = 0;
  let totalPostedAmount = 0;
  const postedOrderIds: string[] = [];

  for (const row of targetRows) {
    const order = orderById.get(row.orderId);
    const paidPayment = paidPaymentByOrderId.get(row.orderId);
    if (!order || !paidPayment || row.deltaCommissionAmount <= 0) {
      skippedCount += 1;
      continue;
    }

    const nowIso = new Date().toISOString();
    const commId = crypto.randomUUID();
    const commNumber = generateFinanceCode('COM');
    let insertedThisRow = false;
    let resolvedPartnerId = row.affiliatePartnerId;

    await db.transaction(async (tx) => {
      if (!resolvedPartnerId) {
        const existingPartner = await tx
          .select()
          .from(partnerProfiles)
          .where(eq(partnerProfiles.userId, row.affiliateUserId))
          .limit(1);
        if (existingPartner[0]) {
          resolvedPartnerId = existingPartner[0].id;
        } else {
          const createdPartnerId = crypto.randomUUID();
          const owner = ownerById.get(row.affiliateUserId);
          await tx.insert(partnerProfiles).values({
            id: createdPartnerId,
            userId: row.affiliateUserId,
            partnerCode: generatePartnerCode('reseller'),
            partnerTier: 'reseller',
            businessName: owner?.fullName || `Affiliate ${row.affiliateCode}`,
            contactPerson: owner?.fullName || row.affiliateName,
            phoneWhatsapp: owner?.phoneWhatsapp || '-',
            cityProvince: 'Indonesia',
            verificationStatus: 'approved',
            approvedAt: nowIso,
          });
          resolvedPartnerId = createdPartnerId;
        }
      }

      const idempotencyKey =
        row.alreadyRecordedAmount === 0
          ? `${row.orderId}:${resolvedPartnerId}:${officialPolicy.id}`
          : `HIST_DELTA:${row.orderId}:${resolvedPartnerId}:${officialPolicy.id}`;

      const dupCheck = await tx
        .select({ id: commissionRecords.id })
        .from(commissionRecords)
        .where(eq(commissionRecords.idempotencyKey, idempotencyKey))
        .limit(1);

      if (dupCheck.length > 0) {
        return;
      }

      const wallet = await ensureWalletExistsInTx(
        tx,
        resolvedPartnerId,
        row.affiliateUserId,
        order.currency
      );

      let creditedLedgerId: string | null = null;
      await tx.insert(commissionRecords).values({
        id: commId,
        commissionNumber: commNumber,
        partnerId: resolvedPartnerId,
        partnerUserId: row.affiliateUserId,
        partnerTier: 'reseller',
        sourceOrderId: order.id,
        sourceOrderNumber: order.orderNumber,
        sourcePaymentId: paidPayment.id,
        policyId: officialPolicy.id,
        policyVersionId,
        referralRelationshipId: row.referralRelationshipId,
        commissionType: 'percentage',
        calculationBasis: 'net_eligible_product_sales',
        eligibleBaseAmount: row.netEligibleBaseAmount,
        excludedAmount: row.excludedAmount,
        rateBpsApplied: row.commissionRateBps,
        fixedAmountApplied: null,
        commissionAmount: row.deltaCommissionAmount,
        currency: order.currency,
        breakdownJson: JSON.stringify(row.lineBreakdowns),
        idempotencyKey,
        status: row.targetCommissionStatus,
        calculatedAt: nowIso,
        reviewedByUserId: row.targetCommissionStatus === 'credited' ? params.actorUserId : null,
        reviewedAt: row.targetCommissionStatus === 'credited' ? nowIso : null,
        approvedByUserId: row.targetCommissionStatus === 'credited' ? params.actorUserId : null,
        approvedAt: row.targetCommissionStatus === 'credited' ? nowIso : null,
        creditedLedgerId: null,
        decisionNotes: `Rekonsiliasi Komisi Historis (Super Admin): ${params.auditReason}`,
        affiliateCode: row.affiliateCode,
        affiliateLinkId: order.affiliateLinkId ?? null,
        affiliateClickId: order.affiliateClickId ?? null,
        affiliateAttributionSource:
          order.affiliateAttributionSource ??
          (row.referralRelationshipId ? 'member_referral' : 'historical_reconciliation'),
        customerType: row.customerType,
        refundedAmount: 0,
      });

      await tx.insert(commissionStatusHistory).values({
        id: crypto.randomUUID(),
        commissionId: commId,
        fromStatus: null,
        toStatus: row.targetCommissionStatus,
        actorUserId: params.actorUserId,
        reason: `Rekonsiliasi komisi historis disetujui Super Admin: ${params.auditReason}`,
      });

      if (row.targetCommissionStatus === 'credited') {
        const ledgerId = crypto.randomUUID();
        const ledgerKey = `COMM_CR:${commId}`;
        await tx.insert(walletLedger).values({
          id: ledgerId,
          walletId: wallet.id,
          partnerId: resolvedPartnerId,
          entryNumber: generateFinanceCode('LDG'),
          transactionType: 'COMMISSION_CREDIT',
          direction: 'credit',
          amount: row.deltaCommissionAmount,
          balanceBeforeAvailable: wallet.availableBalance,
          balanceAfterAvailable: wallet.availableBalance + row.deltaCommissionAmount,
          balanceBeforeReserved: wallet.reservedBalance,
          balanceAfterReserved: wallet.reservedBalance,
          referenceType: 'commission',
          referenceId: commId,
          idempotencyKey: ledgerKey,
          description: `Rekonsiliasi komisi historis ${commNumber} (${order.orderNumber})`,
          createdByUserId: params.actorUserId,
          approvedByUserId: params.actorUserId,
        });
        creditedLedgerId = ledgerId;
        await tx
          .update(commissionRecords)
          .set({ creditedLedgerId })
          .where(eq(commissionRecords.id, commId));
      }

      await recalculateAndSyncWalletInTx(tx, wallet.id, resolvedPartnerId, nowIso);

      await tx
        .update(affiliateProfiles)
        .set({
          totalCommissionEarned: sql`${affiliateProfiles.totalCommissionEarned} + ${row.deltaCommissionAmount}`,
          updatedAt: nowIso,
        })
        .where(eq(affiliateProfiles.userId, row.affiliateUserId));

      insertedThisRow = true;
    });

    if (!insertedThisRow) {
      skippedCount += 1;
      continue;
    }

    postedCount += 1;
    totalPostedAmount += row.deltaCommissionAmount;
    postedOrderIds.push(row.orderId);

    await writeFinancialAuditLog(db, {
      actorUserId: params.actorUserId,
      actorRole: params.actorRole ?? null,
      eventType: 'commission',
      action: 'historical_commission_reconciled',
      targetTable: 'commission_records',
      targetId: commId,
      amount: row.deltaCommissionAmount,
      currency: order.currency,
      details: {
        commissionNumber: commNumber,
        orderId: order.id,
        orderNumber: order.orderNumber,
        affiliateCode: row.affiliateCode,
        targetStatus: row.targetCommissionStatus,
        auditReason: params.auditReason,
      },
    });

    await createAndQueueBusinessNotification(db, {
      recipientUserId: row.affiliateUserId,
      category: 'commission',
      messageGroup: 'transactional',
      notificationType: 'commission_reconciled',
      title: `Rekonsiliasi Komisi Historis ${commNumber}`,
      message: `Komisi historis sebesar Rp ${row.deltaCommissionAmount.toLocaleString('id-ID')} dari pesanan ${order.orderNumber} telah dipulihkan${row.targetCommissionStatus === 'credited' ? ' dan dikreditkan ke saldo Approved dompet Anda' : ' ke antrean peninjauan'}.`,
      relatedEntityType: 'commission_records',
      relatedRecordId: commId,
      priority: 'normal',
      idempotencyKey: `hist_comm:${commId}`,
    }).catch(() => undefined);
  }

  await writeAuditLog(
    db,
    params.actorUserId,
    'historical_affiliate_commission_reconciliation',
    'commission_records',
    postedOrderIds[0] ?? 'batch',
    {
      postedCount,
      skippedCount,
      totalPostedAmount,
      postedOrderIds,
      auditReason: params.auditReason,
    }
  );

  return {
    ok: true,
    postedCount,
    skippedCount,
    totalPostedAmount,
    postedOrderIds,
    message:
      postedCount > 0
        ? `Berhasil memposting ${postedCount} komisi historis senilai total Rp ${totalPostedAmount.toLocaleString('id-ID')}.`
        : 'Tidak ada komisi baru yang diposting (seluruh item telah tercatat sebelumnya).',
  };
}

export async function processAffiliatePayoutDecision(
  db: DbInstance,
  params: {
    payoutId: string;
    actorUserId: string;
    actorRole?: string | null;
    decision: string;
    paymentReference: string | null;
    notes: string | null;
  }
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const { payoutId, actorUserId, actorRole, decision, paymentReference, notes } = params;
  if (!['approved', 'paid', 'rejected'].includes(decision)) {
    return {
      statusCode: 400,
      body: { ok: false, message: 'Status proses payout tidak valid.' },
    };
  }

  try {
    const rows = await db
      .select()
      .from(affiliatePayoutRequests)
      .where(eq(affiliatePayoutRequests.id, payoutId))
      .limit(1);
    if (rows.length === 0) {
      return {
        statusCode: 404,
        body: { ok: false, message: 'Permintaan pencairan tidak ditemukan.' },
      };
    }
    const payout = rows[0];
    if (payout.userId === actorUserId) {
      return {
        statusCode: 403,
        body: {
          ok: false,
          message: 'Pemisahan tugas: tidak boleh memproses permintaan pencairan milik sendiri.',
        },
      };
    }
    if (payout.status === 'paid' || payout.status === 'rejected') {
      return {
        statusCode: 400,
        body: {
          ok: false,
          message: `Permintaan pencairan berstatus "${payout.status}" sudah final dan tidak dapat diubah lagi.`,
        },
      };
    }
    if (decision === 'paid' && !paymentReference) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          message: 'Referensi bukti transfer pembayaran wajib diisi sebelum menandai Paid.',
        },
      };
    }

    const nowIso = new Date().toISOString();
    await db.transaction(async (tx) => {
      await tx
        .update(affiliatePayoutRequests)
        .set({
          status: decision,
          paymentReference: paymentReference ?? payout.paymentReference,
          notes: notes ?? payout.notes,
          processedByUserId: actorUserId,
          processedAt: nowIso,
        })
        .where(eq(affiliatePayoutRequests.id, payoutId));

      if (decision === 'paid') {
        await tx
          .update(affiliateProfiles)
          .set({
            totalCommissionPaid: sql`${affiliateProfiles.totalCommissionPaid} + ${payout.requestedAmount}`,
            updatedAt: nowIso,
          })
          .where(eq(affiliateProfiles.id, payout.affiliateProfileId));

        // Debit wallet ledger cleanly via paired reservation + debit so derived balances stay consistent
        const wRows = await tx
          .select()
          .from(partnerWallets)
          .where(eq(partnerWallets.userId, payout.userId))
          .limit(1);
        if (wRows[0] && wRows[0].availableBalance >= payout.requestedAmount) {
          const wallet = wRows[0];
          const resAvailAfter = wallet.availableBalance - payout.requestedAmount;
          const resBalAfter = wallet.reservedBalance + payout.requestedAmount;

          await tx.insert(walletLedger).values({
            id: crypto.randomUUID(),
            walletId: wallet.id,
            partnerId: wallet.partnerId,
            entryNumber: generateFinanceCode('LDG'),
            transactionType: 'SETTLEMENT_RESERVATION',
            direction: 'debit',
            amount: payout.requestedAmount,
            balanceBeforeAvailable: wallet.availableBalance,
            balanceAfterAvailable: resAvailAfter,
            balanceBeforeReserved: wallet.reservedBalance,
            balanceAfterReserved: resBalAfter,
            referenceType: 'affiliate_payout',
            referenceId: payout.id,
            idempotencyKey: `AFF_PAY_RES:${payout.id}`,
            description: `Cadangan pencairan affiliate ${payout.payoutNumber}`,
            createdByUserId: actorUserId,
            approvedByUserId: actorUserId,
          });

          await tx.insert(walletLedger).values({
            id: crypto.randomUUID(),
            walletId: wallet.id,
            partnerId: wallet.partnerId,
            entryNumber: generateFinanceCode('LDG'),
            transactionType: 'SETTLEMENT_DEBIT',
            direction: 'debit',
            amount: payout.requestedAmount,
            balanceBeforeAvailable: resAvailAfter,
            balanceAfterAvailable: resAvailAfter,
            balanceBeforeReserved: resBalAfter,
            balanceAfterReserved: wallet.reservedBalance,
            referenceType: 'affiliate_payout',
            referenceId: payout.id,
            idempotencyKey: `AFF_PAY_DEB:${payout.id}`,
            description: `Pembayaran pencairan affiliate ${payout.payoutNumber} (Ref: ${paymentReference})`,
            createdByUserId: actorUserId,
            approvedByUserId: actorUserId,
          });

          await recalculateAndSyncWalletInTx(tx, wallet.id, wallet.partnerId, nowIso);
        }

        // Mark oldest unpaid approved/credited commission_records covered by this payout as Paid
        const unpaidApproved = await tx
          .select()
          .from(commissionRecords)
          .where(
            and(
              eq(commissionRecords.partnerUserId, payout.userId),
              inArray(commissionRecords.status, ['approved', 'credited'])
            )
          )
          .orderBy(asc(commissionRecords.calculatedAt));

        let remainingToMark = payout.requestedAmount;
        for (const rec of unpaidApproved) {
          if (rec.paidAt) continue;
          if (remainingToMark <= 0) break;
          if (rec.commissionAmount <= remainingToMark) {
            await tx
              .update(commissionRecords)
              .set({
                paidAt: nowIso,
                payoutRequestId: payout.id,
                updatedAt: nowIso,
              })
              .where(eq(commissionRecords.id, rec.id));
            remainingToMark -= rec.commissionAmount;
          }
        }
      }
    });

    await writeFinancialAuditLog(db, {
      actorUserId,
      actorRole: actorRole ?? null,
      eventType: 'payout',
      action: `affiliate_payout_${decision}`,
      targetTable: 'affiliate_payout_requests',
      targetId: payoutId,
      amount: payout.requestedAmount,
      currency: payout.currency,
      details: {
        payoutNumber: payout.payoutNumber,
        paymentReference,
        notes,
      },
    });

    await createAndQueueBusinessNotification(db, {
      recipientUserId: payout.userId,
      category: 'finance',
      messageGroup: 'transactional',
      notificationType: `affiliate_payout_${decision}`,
      title: `Pencairan ${payout.payoutNumber}: ${decision.toUpperCase()}`,
      message:
        decision === 'paid'
          ? `Pencairan komisi sebesar Rp ${payout.requestedAmount.toLocaleString('id-ID')} telah dibayarkan (Ref: ${paymentReference}).`
          : decision === 'approved'
            ? `Pengajuan pencairan ${payout.payoutNumber} sebesar Rp ${payout.requestedAmount.toLocaleString('id-ID')} telah disetujui dan siap ditransfer.`
            : `Pengajuan pencairan ${payout.payoutNumber} ditolak${notes ? `: ${notes}` : '.'}`,
      relatedEntityType: 'affiliate_payout_requests',
      relatedRecordId: payoutId,
      priority: 'high',
      idempotencyKey: `aff_payout:${payoutId}:${decision}`,
    });

    return {
      statusCode: 200,
      body: {
        ok: true,
        status: decision,
        message: `Pencairan ${payout.payoutNumber} diperbarui ke status ${decision}.`,
      },
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: {
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memproses pencairan komisi.',
      },
    };
  }
}
