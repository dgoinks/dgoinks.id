import {
  computeNetEligibleAffiliateCommission,
  OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
  type NetEligibleLineBreakdown,
  type NetEligibleOrderLineInput,
} from './commissionWallet';

export interface HistoricalCommissionCandidateRow {
  orderId: string;
  orderNumber: string;
  transactionDate: string;
  customerType: 'guest' | 'member';
  fulfillmentHub: string;
  affiliateCode: string;
  affiliateName: string;
  eligibleProductsSummary: string;
  netEligibleBaseAmount: number;
  commissionRateBps: number;
  commissionRateLabel: string;
  expectedCommissionAmount: number;
  alreadyRecordedAmount: number;
  deltaCommissionAmount: number;
  targetCommissionStatus: 'credited' | 'pending_review';
  orderStatus: string;
  orderChannel: string;
  affiliateUserId: string;
  affiliatePartnerId: string | null;
  affiliateProfileId: string | null;
  referralRelationshipId: string | null;
  excludedAmount: number;
  lineBreakdowns: NetEligibleLineBreakdown[];
}

export interface HistoricalAttributedSkippedRow {
  orderId: string;
  orderNumber: string;
  transactionDate: string;
  customerType: 'guest' | 'member';
  fulfillmentHub: string;
  affiliateCode: string;
  affiliateName: string;
  reason: string;
  productNames: string;
  orderTotalAmount: number;
}

export interface EvaluateHistoricalOrderInput {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  paidAt: string | null;
  orderStatus: string;
  orderChannel: string;
  paymentStatus: string;
  customerType: 'guest' | 'member';
  fulfillmentHub: string;
  orderDiscountAmount: number;
  orderShippingAmount: number;
  orderTaxAmount: number;
  orderServiceFeeAmount: number;
  orderTransactionFeeAmount: number;
  orderTotalAmount: number;
  promoAffiliateCalculationRule: 'after_promo_net' | 'before_promo_retail';
  affiliate: {
    userId: string;
    partnerId: string | null;
    profileId: string | null;
    affiliateCode: string;
    affiliateName: string;
    activationStatus: string;
    referralRelationshipId: string | null;
  } | null;
  items: NetEligibleOrderLineInput[];
  existingActiveRecordedCommissionAmount: number;
  defaultRateBps?: number;
  autoApproveOnDelivery?: boolean;
}

export type HistoricalOrderAuditEvaluation =
  | {
      kind: 'missing_commission';
      row: HistoricalCommissionCandidateRow;
    }
  | {
      kind: 'already_recorded';
    }
  | {
      kind: 'ineligible_products';
      skipped: HistoricalAttributedSkippedRow;
    }
  | {
      kind: 'not_applicable';
    };

export function evaluateHistoricalOrderForCommissionAudit(
  input: EvaluateHistoricalOrderInput
): HistoricalOrderAuditEvaluation {
  if (input.orderChannel === 'registration_fee') {
    return { kind: 'not_applicable' };
  }
  if (input.paymentStatus !== 'paid') {
    return { kind: 'not_applicable' };
  }
  if (input.orderStatus === 'cancelled' || input.orderStatus === 'returned') {
    return { kind: 'not_applicable' };
  }
  if (!input.affiliate || String(input.affiliate.activationStatus ?? '').toUpperCase() !== 'ACTIVE') {
    return { kind: 'not_applicable' };
  }

  const transactionDate = input.paidAt || input.createdAt;
  const productNames =
    input.items.map((it) => `${it.productName} x${it.quantity}`).join(', ') || '-';

  const effectiveDiscount =
    input.promoAffiliateCalculationRule === 'before_promo_retail'
      ? 0
      : Math.max(0, Number(input.orderDiscountAmount || 0));

  const calc = computeNetEligibleAffiliateCommission({
    items: input.items,
    orderDiscountAmount: effectiveDiscount,
    orderShippingAmount: input.orderShippingAmount,
    orderTaxAmount: input.orderTaxAmount,
    orderServiceFeeAmount: input.orderServiceFeeAmount,
    orderTransactionFeeAmount: input.orderTransactionFeeAmount,
    defaultRateBps: input.defaultRateBps ?? OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
  });

  if (!calc.eligible || calc.commissionAmount <= 0) {
    const hasNotConfigured = input.items.some(
      (it) => it.commissionEligibilityStatus === 'not_configured' && !it.affiliateEligible
    );
    return {
      kind: 'ineligible_products',
      skipped: {
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        transactionDate,
        customerType: input.customerType,
        fulfillmentHub: input.fulfillmentHub,
        affiliateCode: input.affiliate.affiliateCode,
        affiliateName: input.affiliate.affiliateName,
        reason: hasNotConfigured
          ? 'Produk pada pesanan berstatus "not_configured" (kelayakan komisi produk belum diaktifkan).'
          : 'Tidak ada produk eligible atau nilai penjualan bersih produk eligible Rp 0.',
        productNames,
        orderTotalAmount: Math.max(0, Number(input.orderTotalAmount || 0)),
      },
    };
  }

  const alreadyRecorded = Math.max(0, Math.round(Number(input.existingActiveRecordedCommissionAmount || 0)));
  const delta = Math.max(0, calc.commissionAmount - alreadyRecorded);
  if (delta <= 0) {
    return { kind: 'already_recorded' };
  }

  const eligibleProductsSummary =
    calc.lineBreakdowns
      .filter((b) => b.eligible)
      .map((b) => `${b.productName} x${b.quantity}`)
      .join(', ') || productNames;

  const ratePct = (calc.effectiveRateBps / 100).toFixed(2).replace(/\.00$/, '');
  const isCompletedOrDelivered =
    input.orderStatus === 'completed' || input.orderStatus === 'delivered';
  const targetCommissionStatus: 'credited' | 'pending_review' =
    isCompletedOrDelivered && (input.autoApproveOnDelivery ?? true)
      ? 'credited'
      : 'pending_review';

  return {
    kind: 'missing_commission',
    row: {
      orderId: input.orderId,
      orderNumber: input.orderNumber,
      transactionDate,
      customerType: input.customerType,
      fulfillmentHub: input.fulfillmentHub,
      affiliateCode: input.affiliate.affiliateCode,
      affiliateName: input.affiliate.affiliateName,
      eligibleProductsSummary,
      netEligibleBaseAmount: calc.eligibleBaseAmount,
      commissionRateBps: calc.effectiveRateBps,
      commissionRateLabel: `${ratePct}%`,
      expectedCommissionAmount: calc.commissionAmount,
      alreadyRecordedAmount: alreadyRecorded,
      deltaCommissionAmount: delta,
      targetCommissionStatus,
      orderStatus: input.orderStatus,
      orderChannel: input.orderChannel,
      affiliateUserId: input.affiliate.userId,
      affiliatePartnerId: input.affiliate.partnerId,
      affiliateProfileId: input.affiliate.profileId,
      referralRelationshipId: input.affiliate.referralRelationshipId,
      excludedAmount: calc.excludedAmount,
      lineBreakdowns: calc.lineBreakdowns,
    },
  };
}
