export const COMMISSION_POLICY_STATUSES = [
  'draft',
  'pending_approval',
  'active',
  'disabled_pending_approval',
  'inactive',
  'archived',
] as const;
export type CommissionPolicyStatus = (typeof COMMISSION_POLICY_STATUSES)[number];

export const COMMISSION_TYPES = ['percentage', 'fixed_amount'] as const;
export type CommissionType = (typeof COMMISSION_TYPES)[number];

export const CALCULATION_BASES = [
  'net_eligible_product_sales',
  'subtotal_excluding_shipping',
  'order_total',
] as const;
export type CalculationBasis = (typeof CALCULATION_BASES)[number];

export const OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS = 500; // 5.00%

export type CanonicalCommissionStatus =
  | 'Pending'
  | 'Approved'
  | 'Paid'
  | 'Reversed'
  | 'Cancelled';

export function mapCommissionLifecycleStatus(
  rawStatus: string | null | undefined,
  options?: { isPaidOut?: boolean }
): CanonicalCommissionStatus {
  if (options?.isPaidOut) return 'Paid';
  const s = String(rawStatus ?? '').toLowerCase();
  if (s === 'paid') return 'Paid';
  if (s === 'approved' || s === 'credited') return 'Approved';
  if (s === 'reversed') return 'Reversed';
  if (s === 'cancelled' || s === 'rejected') return 'Cancelled';
  return 'Pending';
}

export type CanonicalPrompt05CommissionLabel =
  | 'MENUNGGU'
  | 'MEMENUHI SYARAT'
  | 'DISETUJUI'
  | 'DAPAT DICAIRKAN'
  | 'DIBAYAR'
  | 'DIBATALKAN'
  | 'DIKEMBALIKAN';

export function mapCommissionStatusLabelId(
  rawStatus: string | null | undefined,
  options?: { isPaidOut?: boolean }
): CanonicalPrompt05CommissionLabel {
  if (options?.isPaidOut) return 'DIBAYAR';
  const s = String(rawStatus ?? '').toLowerCase();
  if (s === 'paid') return 'DIBAYAR';
  if (s === 'reversed') return 'DIKEMBALIKAN';
  if (s === 'cancelled' || s === 'rejected') return 'DIBATALKAN';
  if (s === 'credited' || s === 'withdrawable') return 'DAPAT DICAIRKAN';
  if (s === 'approved') return 'DISETUJUI';
  if (s === 'eligible' || s === 'qualified') return 'MEMENUHI SYARAT';
  return 'MENUNGGU';
}

export const APPLICABLE_PARTNER_TIERS = [
  'all',
  'reseller',
  'dgoinks_hub',
  'distributor',
  'strategic_partner',
] as const;
export type ApplicablePartnerTier = (typeof APPLICABLE_PARTNER_TIERS)[number];

export const APPLICABLE_TRANSACTION_TYPES = [
  'all_verified_sales',
  'direct_referral_sale',
  'partner_fulfillment',
  'partner_order',
] as const;
export type ApplicableTransactionType = (typeof APPLICABLE_TRANSACTION_TYPES)[number];

export const COMMISSION_RECORD_STATUSES = [
  'pending_review',
  'approved',
  'credited',
  'rejected',
  'cancelled',
  'reversed',
] as const;
export type CommissionRecordStatus = (typeof COMMISSION_RECORD_STATUSES)[number];

export const WALLET_LEDGER_TYPES = [
  'COMMISSION_CREDIT',
  'COMMISSION_REVERSAL',
  'MANUAL_ADJUSTMENT_CREDIT',
  'MANUAL_ADJUSTMENT_DEBIT',
  'SETTLEMENT_RESERVATION',
  'SETTLEMENT_RELEASE',
  'SETTLEMENT_DEBIT',
] as const;
export type WalletLedgerTransactionType = (typeof WALLET_LEDGER_TYPES)[number];

export const SETTLEMENT_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'PROCESSING',
  'PAID',
  'FAILED',
  'RECONCILED',
  'CANCELLED',
] as const;
export type SettlementBatchStatus = (typeof SETTLEMENT_STATUSES)[number];

export const SETTLEMENT_TRANSITIONS: Record<SettlementBatchStatus, SettlementBatchStatus[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'CANCELLED'],
  APPROVED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['PAID', 'FAILED'],
  PAID: ['RECONCILED'],
  FAILED: [],
  RECONCILED: [],
  CANCELLED: [],
};

export interface CommissionPolicyInput {
  code: string;
  name: string;
  description: string;
  applicablePartnerTier: ApplicablePartnerTier;
  applicableTransactionType: ApplicableTransactionType;
  calculationBasis: CalculationBasis;
  commissionType: CommissionType;
  commissionRateBps?: number | null;
  fixedAmount?: number | null;
  minOrderAmount?: number | null;
  maxLimitAmount?: number | null;
  effectiveStartAt?: string | null;
  effectiveEndAt?: string | null;
  mlmProhibited?: boolean;
}

export function validateCommissionPolicyInput(input: CommissionPolicyInput): {
  valid: boolean;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};

  if (input.mlmProhibited === false) {
    errors.mlmProhibited =
      'Skema MLM, komisi rekrutmen, dan downline berlapis dilarang keras di DGOINKS.';
  }
  const code = String(input.code ?? '').trim();
  if (!/^[A-Z0-9_]{3,50}$/.test(code)) {
    errors.code = 'Kode kebijakan harus 3–50 karakter huruf kapital, angka, atau garis bawah.';
  }
  if (!input.name || input.name.trim().length < 3) {
    errors.name = 'Nama kebijakan minimal 3 karakter.';
  }
  if (!input.description || input.description.trim().length < 5) {
    errors.description = 'Deskripsi kebijakan minimal 5 karakter.';
  }
  if (!APPLICABLE_PARTNER_TIERS.includes(input.applicablePartnerTier)) {
    errors.applicablePartnerTier = 'Kategori mitra tidak valid.';
  }
  if (!APPLICABLE_TRANSACTION_TYPES.includes(input.applicableTransactionType)) {
    errors.applicableTransactionType = 'Jenis transaksi tidak valid.';
  }
  if (!CALCULATION_BASES.includes(input.calculationBasis)) {
    errors.calculationBasis = 'Dasar perhitungan komisi tidak valid.';
  }
  if (!COMMISSION_TYPES.includes(input.commissionType)) {
    errors.commissionType = 'Tipe komisi harus persentase atau nominal tetap.';
  }

  if (input.commissionType === 'percentage') {
    const bps = Number(input.commissionRateBps ?? 0);
    if (!Number.isInteger(bps) || bps <= 0 || bps > 5000) {
      errors.commissionRateBps =
        'Tarif persentase (bps) harus bilangan bulat antara 1 (0,01%) hingga 5000 (50,00%).';
    }
  } else if (input.commissionType === 'fixed_amount') {
    const fixed = Number(input.fixedAmount ?? 0);
    if (!Number.isInteger(fixed) || fixed <= 0) {
      errors.fixedAmount = 'Nominal tetap komisi harus bilangan bulat positif (> 0).';
    }
  }

  const minOrd = Number(input.minOrderAmount ?? 0);
  if (!Number.isFinite(minOrd) || minOrd < 0) {
    errors.minOrderAmount = 'Minimum nilai pesanan tidak boleh negatif.';
  }
  if (input.maxLimitAmount != null) {
    const cap = Number(input.maxLimitAmount);
    if (!Number.isInteger(cap) || cap <= 0) {
      errors.maxLimitAmount = 'Batas maksimum komisi harus positif jika diisi.';
    }
  }
  if (input.effectiveStartAt && input.effectiveEndAt) {
    if (input.effectiveStartAt > input.effectiveEndAt) {
      errors.effectiveEndAt = 'Tanggal akhir masa berlaku tidak boleh lebih awal dari tanggal mulai.';
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateDirectReferralPair(params: {
  referrerUserId: string;
  referredUserId: string;
  referrerMemberId: string;
  referredMemberId: string;
  existingReferrerForReferred?: string | null;
}): { valid: boolean; reason?: string } {
  if (!params.referrerUserId || !params.referredUserId) {
    return { valid: false, reason: 'ID pemberi referral dan member baru wajib tersedia.' };
  }
  if (
    params.referrerUserId === params.referredUserId ||
    params.referrerMemberId === params.referredMemberId
  ) {
    return { valid: false, reason: 'Referral diri sendiri (self-referral) tidak diizinkan.' };
  }
  if (params.existingReferrerForReferred) {
    return {
      valid: false,
      reason: 'Member ini sudah memiliki pencatatan referral langsung dan tidak dapat ditimpa.',
    };
  }
  return { valid: true };
}

export function canApproveWithSeparation(params: {
  actorUserId: string;
  creatorOrRequesterUserId?: string | null;
  beneficiaryUserId?: string | null;
}): { allowed: boolean; reason?: string } {
  if (params.creatorOrRequesterUserId && params.actorUserId === params.creatorOrRequesterUserId) {
    return {
      allowed: false,
      reason:
        'Pemisahan tugas (Separation of Duties): pembuat atau pemohon tidak boleh menyetujui permintaannya sendiri.',
    };
  }
  if (params.beneficiaryUserId && params.actorUserId === params.beneficiaryUserId) {
    return {
      allowed: false,
      reason:
        'Pemisahan tugas (Separation of Duties): penerima manfaat tidak boleh menyetujui komisi atau penarikannya sendiri.',
    };
  }
  return { allowed: true };
}

export interface CommissionPolicyRule {
  id: string;
  code: string;
  policyStatus: string;
  mlmProhibited: boolean;
  applicablePartnerTier: string;
  applicableTransactionType: string;
  calculationBasis: string;
  commissionType: string;
  commissionRateBps: number | null;
  fixedAmount: number | null;
  minOrderAmount: number;
  maxLimitAmount: number | null;
  effectiveStartAt: string | null;
  effectiveEndAt: string | null;
  approvedByUserId: string | null;
}

export interface TransactionCommissionInput {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  orderSubtotalAmount: number;
  orderShippingAmount: number;
  orderDiscountAmount: number;
  orderTotalAmount: number;
  orderCreatedAt: string;
  buyerUserId: string | null;
  partnerId: string;
  partnerUserId: string;
  partnerTier: string;
  partnerVerificationStatus: string;
  hasDirectReferralLink: boolean;
  isPartnerFulfillment: boolean;
  isPartnerOwnOrder: boolean;
  policy: CommissionPolicyRule | null;
  existingIdempotencyKeys?: Set<string>;
}

export interface TransactionCommissionDecision {
  eligible: boolean;
  duplicate: boolean;
  idempotencyKey: string;
  eligibleBaseAmount: number;
  commissionAmount: number;
  reason: string;
}

export function computeCommissionForTransaction(
  input: TransactionCommissionInput
): TransactionCommissionDecision {
  const policyId = input.policy?.id ?? 'no-policy';
  const idempotencyKey = `${input.orderId}:${input.partnerId}:${policyId}`;

  if (!input.policy) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Tidak ada kebijakan komisi aktif yang disetujui.',
    };
  }

  const p = input.policy;
  if (p.policyStatus !== 'active' || !p.approvedByUserId) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Kebijakan komisi belum disetujui atau berstatus tidak aktif.',
    };
  }

  if (!p.mlmProhibited) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Kebijakan ditolak karena tidak mematuhi larangan MLM.',
    };
  }

  if (input.orderStatus === 'cancelled' || input.orderStatus === 'returned') {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Pesanan dibatalkan atau diretur tidak memenuhi syarat komisi.',
    };
  }

  if (input.paymentStatus !== 'paid') {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Pembayaran pesanan belum terverifikasi lunas (paid).',
    };
  }

  if (input.partnerVerificationStatus !== 'approved') {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Akun mitra belum aktif/disetujui.',
    };
  }

  if (input.existingIdempotencyKeys?.has(idempotencyKey)) {
    return {
      eligible: false,
      duplicate: true,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Komisi untuk transaksi, mitra, dan kebijakan ini sudah tercatat (idempotent).',
    };
  }

  if (p.applicablePartnerTier !== 'all' && p.applicablePartnerTier !== input.partnerTier) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Kategori mitra tidak sesuai cakupan kebijakan.',
    };
  }

  const txDay = input.orderCreatedAt.slice(0, 10);
  if (p.effectiveStartAt && txDay < p.effectiveStartAt.slice(0, 10)) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Transaksi terjadi sebelum masa berlaku kebijakan.',
    };
  }
  if (p.effectiveEndAt && txDay > p.effectiveEndAt.slice(0, 10)) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Transaksi terjadi setelah masa berlaku kebijakan berakhir.',
    };
  }

  if (p.applicableTransactionType === 'direct_referral_sale') {
    if (!input.hasDirectReferralLink || (input.buyerUserId && input.buyerUserId === input.partnerUserId)) {
      return {
        eligible: false,
        duplicate: false,
        idempotencyKey,
        eligibleBaseAmount: 0,
        commissionAmount: 0,
        reason: 'Bukan transaksi dari pelanggan referral langsung yang sah.',
      };
    }
  } else if (p.applicableTransactionType === 'partner_fulfillment') {
    if (!input.isPartnerFulfillment) {
      return {
        eligible: false,
        duplicate: false,
        idempotencyKey,
        eligibleBaseAmount: 0,
        commissionAmount: 0,
        reason: 'Pesanan tidak dipenuhi oleh mitra ini.',
      };
    }
  } else if (p.applicableTransactionType === 'partner_order') {
    if (!input.isPartnerOwnOrder) {
      return {
        eligible: false,
        duplicate: false,
        idempotencyKey,
        eligibleBaseAmount: 0,
        commissionAmount: 0,
        reason: 'Pesanan bukan transaksi atas nama mitra ini.',
      };
    }
  } else if (!input.hasDirectReferralLink && !input.isPartnerFulfillment && !input.isPartnerOwnOrder) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: 0,
      commissionAmount: 0,
      reason: 'Mitra tidak memiliki keterkaitan langsung dengan transaksi ini.',
    };
  }

  const baseAmount =
    p.calculationBasis === 'order_total'
      ? Math.max(0, Math.round(input.orderTotalAmount))
      : Math.max(0, Math.round(input.orderSubtotalAmount - input.orderDiscountAmount));

  if (baseAmount <= 0 || baseAmount < (p.minOrderAmount ?? 0)) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: baseAmount,
      commissionAmount: 0,
      reason: 'Nilai dasar transaksi belum memenuhi ambang batas minimum kebijakan.',
    };
  }

  let computed = 0;
  if (p.commissionType === 'percentage') {
    const rateBps = Number(p.commissionRateBps ?? 0);
    if (rateBps <= 0) {
      return {
        eligible: false,
        duplicate: false,
        idempotencyKey,
        eligibleBaseAmount: baseAmount,
        commissionAmount: 0,
        reason: 'Tarif persentase komisi belum ditetapkan.',
      };
    }
    computed = Math.round((baseAmount * rateBps) / 10000);
  } else if (p.commissionType === 'fixed_amount') {
    const fixed = Number(p.fixedAmount ?? 0);
    if (fixed <= 0) {
      return {
        eligible: false,
        duplicate: false,
        idempotencyKey,
        eligibleBaseAmount: baseAmount,
        commissionAmount: 0,
        reason: 'Nominal komisi tetap belum ditetapkan.',
      };
    }
    computed = Math.round(fixed);
  }

  if (p.maxLimitAmount != null && p.maxLimitAmount > 0) {
    computed = Math.min(computed, p.maxLimitAmount);
  }

  if (computed <= 0) {
    return {
      eligible: false,
      duplicate: false,
      idempotencyKey,
      eligibleBaseAmount: baseAmount,
      commissionAmount: 0,
      reason: 'Hasil perhitungan komisi bernilai nol.',
    };
  }

  return {
    eligible: true,
    duplicate: false,
    idempotencyKey,
    eligibleBaseAmount: baseAmount,
    commissionAmount: computed,
    reason: 'Memenuhi seluruh syarat kebijakan aktif yang telah disetujui.',
  };
}

export interface ProductMarginValidationInput {
  priceAmount: number | null | undefined;
  verifiedHppAmount: number | null | undefined;
  affiliateEligible: boolean;
  commissionRateBps?: number | null;
  defaultRateBps?: number;
}

export interface ProductMarginValidationResult {
  valid: boolean;
  error?: string;
  eligibilityStatus: 'not_configured' | 'eligible' | 'ineligible';
  effectiveRateBps: number;
  expectedCommissionAmount: number;
  grossMarginAmount: number | null;
  netMarginAfterCommission: number | null;
}

export function validateProductAffiliateEligibility(
  input: ProductMarginValidationInput
): ProductMarginValidationResult {
  const defaultRate = Math.max(
    1,
    Math.min(5000, Math.round(Number(input.defaultRateBps ?? OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS)))
  );
  const customRate =
    input.commissionRateBps != null && Number.isFinite(Number(input.commissionRateBps))
      ? Math.round(Number(input.commissionRateBps))
      : null;

  if (customRate !== null && (customRate <= 0 || customRate > 5000)) {
    return {
      valid: false,
      error: 'Tarif komisi khusus produk harus antara 0,01% (1 bps) hingga 50,00% (5000 bps).',
      eligibilityStatus: 'ineligible',
      effectiveRateBps: defaultRate,
      expectedCommissionAmount: 0,
      grossMarginAmount: null,
      netMarginAfterCommission: null,
    };
  }

  const effectiveRateBps = customRate ?? defaultRate;
  const price =
    input.priceAmount != null && Number.isFinite(Number(input.priceAmount))
      ? Math.round(Number(input.priceAmount))
      : 0;
  const hpp =
    input.verifiedHppAmount != null && Number.isFinite(Number(input.verifiedHppAmount))
      ? Math.round(Number(input.verifiedHppAmount))
      : null;

  const expectedCommissionAmount =
    price > 0 ? Math.round((price * effectiveRateBps) / 10000) : 0;
  const grossMarginAmount = hpp != null && price > 0 ? price - hpp : null;
  const netMarginAfterCommission =
    grossMarginAmount != null ? grossMarginAmount - expectedCommissionAmount : null;

  if (!input.affiliateEligible) {
    return {
      valid: true,
      eligibilityStatus: hpp != null ? 'ineligible' : 'not_configured',
      effectiveRateBps,
      expectedCommissionAmount,
      grossMarginAmount,
      netMarginAfterCommission,
    };
  }

  if (price <= 0) {
    return {
      valid: false,
      error:
        'Harga jual produk harus lebih dari Rp0 sebelum produk dapat diaktifkan dalam program affiliate.',
      eligibilityStatus: 'not_configured',
      effectiveRateBps,
      expectedCommissionAmount,
      grossMarginAmount,
      netMarginAfterCommission,
    };
  }

  if (hpp == null || hpp <= 0) {
    return {
      valid: false,
      error:
        'HPP/biaya produk yang terverifikasi wajib diisi dan lebih dari Rp0 sebelum produk dapat diaktifkan untuk komisi affiliate.',
      eligibilityStatus: 'not_configured',
      effectiveRateBps,
      expectedCommissionAmount,
      grossMarginAmount,
      netMarginAfterCommission,
    };
  }

  if (netMarginAfterCommission == null || netMarginAfterCommission <= 0) {
    return {
      valid: false,
      error: `Margin produk tidak mencukupi setelah dipotong komisi ${(effectiveRateBps / 100).toFixed(2).replace(/\.00$/, '')}% (Harga Rp${price.toLocaleString('id-ID')} - HPP Rp${hpp.toLocaleString('id-ID')} - Komisi Rp${expectedCommissionAmount.toLocaleString('id-ID')} <= 0).`,
      eligibilityStatus: 'ineligible',
      effectiveRateBps,
      expectedCommissionAmount,
      grossMarginAmount,
      netMarginAfterCommission,
    };
  }

  return {
    valid: true,
    eligibilityStatus: 'eligible',
    effectiveRateBps,
    expectedCommissionAmount,
    grossMarginAmount,
    netMarginAfterCommission,
  };
}

export interface NetEligibleOrderLineInput {
  productId: string;
  productName: string;
  quantity: number;
  lineTotalAmount: number;
  affiliateEligible: boolean;
  commissionEligibilityStatus: string;
  productCommissionRateBps?: number | null;
}

export interface NetEligibleLineBreakdown {
  productId: string;
  productName: string;
  quantity: number;
  grossLineAmount: number;
  discountAllocated: number;
  netEligibleLineAmount: number;
  eligible: boolean;
  rateBpsApplied: number;
  commissionAmount: number;
  exclusionReason?: string;
}

export interface NetEligibleCommissionComputation {
  eligible: boolean;
  eligibleBaseAmount: number;
  commissionAmount: number;
  excludedAmount: number;
  effectiveRateBps: number;
  eligibleItemsCount: number;
  ineligibleItemsCount: number;
  lineBreakdowns: NetEligibleLineBreakdown[];
}

export function computeNetEligibleAffiliateCommission(params: {
  items: NetEligibleOrderLineInput[];
  orderDiscountAmount?: number;
  orderShippingAmount?: number;
  orderTaxAmount?: number;
  orderServiceFeeAmount?: number;
  orderTransactionFeeAmount?: number;
  defaultRateBps?: number;
}): NetEligibleCommissionComputation {
  const defaultRate = Math.max(
    1,
    Math.min(5000, Math.round(Number(params.defaultRateBps ?? OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS)))
  );
  const discount = Math.max(0, Math.round(Number(params.orderDiscountAmount ?? 0)));
  const shipping = Math.max(0, Math.round(Number(params.orderShippingAmount ?? 0)));
  const tax = Math.max(0, Math.round(Number(params.orderTaxAmount ?? 0)));
  const serviceFee = Math.max(0, Math.round(Number(params.orderServiceFeeAmount ?? 0)));
  const transactionFee = Math.max(0, Math.round(Number(params.orderTransactionFeeAmount ?? 0)));

  const totalGrossProducts = params.items.reduce(
    (s, it) => s + Math.max(0, Math.round(Number(it.lineTotalAmount || 0))),
    0
  );

  const eligibleFlags = params.items.map(
    (it) => Boolean(it.affiliateEligible) && it.commissionEligibilityStatus === 'eligible'
  );

  let eligibleGrossTotal = 0;
  let ineligibleGrossTotal = 0;
  params.items.forEach((it, idx) => {
    const gross = Math.max(0, Math.round(Number(it.lineTotalAmount || 0)));
    if (eligibleFlags[idx]) eligibleGrossTotal += gross;
    else ineligibleGrossTotal += gross;
  });

  // Prorate company-borne discount strictly across gross product lines
  const eligibleDiscountTotal =
    totalGrossProducts > 0 && eligibleGrossTotal > 0 && discount > 0
      ? Math.min(eligibleGrossTotal, Math.round((discount * eligibleGrossTotal) / totalGrossProducts))
      : 0;

  let remainingDiscountForEligible = eligibleDiscountTotal;
  const eligibleIndices = eligibleFlags
    .map((ok, idx) => (ok ? idx : -1))
    .filter((idx) => idx >= 0);
  const lastEligibleIdx =
    eligibleIndices.length > 0 ? eligibleIndices[eligibleIndices.length - 1] : -1;

  let totalEligibleNetBase = 0;
  let totalCommission = 0;
  let eligibleItemsCount = 0;
  let ineligibleItemsCount = 0;

  const lineBreakdowns: NetEligibleLineBreakdown[] = params.items.map((it, idx) => {
    const gross = Math.max(0, Math.round(Number(it.lineTotalAmount || 0)));
    const isOk = eligibleFlags[idx] && gross > 0;
    if (!isOk) {
      ineligibleItemsCount += 1;
      return {
        productId: it.productId,
        productName: it.productName,
        quantity: it.quantity,
        grossLineAmount: gross,
        discountAllocated: 0,
        netEligibleLineAmount: 0,
        eligible: false,
        rateBpsApplied: 0,
        commissionAmount: 0,
        exclusionReason:
          it.commissionEligibilityStatus === 'ineligible'
            ? 'Produk ditandai tidak memenuhi syarat komisi (margin tidak mencukupi / dinonaktifkan).'
            : 'Produk belum diperiksa margin & HPP untuk program affiliate.',
      };
    }

    let lineDisc = 0;
    if (eligibleDiscountTotal > 0 && eligibleGrossTotal > 0) {
      if (idx === lastEligibleIdx) {
        lineDisc = remainingDiscountForEligible;
      } else {
        lineDisc = Math.min(
          gross,
          Math.round((eligibleDiscountTotal * gross) / eligibleGrossTotal)
        );
        remainingDiscountForEligible = Math.max(0, remainingDiscountForEligible - lineDisc);
      }
    }

    const netLine = Math.max(0, gross - lineDisc);
    const rateBps =
      it.productCommissionRateBps != null &&
      Number.isInteger(it.productCommissionRateBps) &&
      it.productCommissionRateBps > 0 &&
      it.productCommissionRateBps <= 5000
        ? it.productCommissionRateBps
        : defaultRate;
    const lineComm = Math.round((netLine * rateBps) / 10000);

    eligibleItemsCount += 1;
    totalEligibleNetBase += netLine;
    totalCommission += lineComm;

    return {
      productId: it.productId,
      productName: it.productName,
      quantity: it.quantity,
      grossLineAmount: gross,
      discountAllocated: lineDisc,
      netEligibleLineAmount: netLine,
      eligible: true,
      rateBpsApplied: rateBps,
      commissionAmount: lineComm,
    };
  });

  const effectiveRateBps =
    totalEligibleNetBase > 0
      ? Math.round((totalCommission * 10000) / totalEligibleNetBase)
      : defaultRate;

  const excludedAmount =
    ineligibleGrossTotal +
    eligibleDiscountTotal +
    shipping +
    tax +
    serviceFee +
    transactionFee;

  return {
    eligible: totalEligibleNetBase > 0 && totalCommission > 0,
    eligibleBaseAmount: totalEligibleNetBase,
    commissionAmount: totalCommission,
    excludedAmount,
    effectiveRateBps,
    eligibleItemsCount,
    ineligibleItemsCount,
    lineBreakdowns,
  };
}

export interface WalletLedgerSummaryInput {
  transactionType: string;
  amount: number;
}

export interface DerivedWalletSummary {
  availableBalance: number;
  pendingBalance: number;
  reservedBalance: number;
  totalCredited: number;
  totalDebited: number;
  negativeBalanceAnomaly: boolean;
}

export function deriveWalletBalancesFromLedger(
  entries: WalletLedgerSummaryInput[],
  pendingCommissionSum = 0
): DerivedWalletSummary {
  let available = 0;
  let reserved = 0;
  let totalCredited = 0;
  let totalDebited = 0;
  let negativeBalanceAnomaly = false;

  for (const e of entries) {
    const amt = Math.max(0, Math.round(Number(e.amount || 0)));
    if (
      e.transactionType === 'COMMISSION_CREDIT' ||
      e.transactionType === 'MANUAL_ADJUSTMENT_CREDIT'
    ) {
      available += amt;
      totalCredited += amt;
    } else if (
      e.transactionType === 'MANUAL_ADJUSTMENT_DEBIT' ||
      e.transactionType === 'COMMISSION_REVERSAL'
    ) {
      available -= amt;
      totalDebited += amt;
    } else if (e.transactionType === 'SETTLEMENT_RESERVATION') {
      available -= amt;
      reserved += amt;
    } else if (e.transactionType === 'SETTLEMENT_RELEASE') {
      reserved -= amt;
      available += amt;
    } else if (e.transactionType === 'SETTLEMENT_DEBIT') {
      reserved -= amt;
      totalDebited += amt;
    }

    if (available < 0 || reserved < 0) {
      negativeBalanceAnomaly = true;
    }
  }

  return {
    availableBalance: available,
    pendingBalance: Math.max(0, Math.round(pendingCommissionSum)),
    reservedBalance: reserved,
    totalCredited,
    totalDebited,
    negativeBalanceAnomaly,
  };
}

export function canApplyWalletOutflow(params: {
  walletStatus: string;
  availableBalance: number;
  amount: number;
}): { allowed: boolean; reason?: string } {
  if (params.walletStatus === 'frozen') {
    return { allowed: false, reason: 'Dompet mitra sedang dibekukan (frozen).' };
  }
  if (!Number.isInteger(params.amount) || params.amount <= 0) {
    return { allowed: false, reason: 'Nominal transaksi harus bilangan bulat positif (> 0).' };
  }
  if (params.amount > params.availableBalance) {
    return {
      allowed: false,
      reason: `Saldo tersedia tidak mencukupi (tersedia ${params.availableBalance}, diminta ${params.amount}). Saldo negatif dilarang.`,
    };
  }
  return { allowed: true };
}

export function canTransitionSettlementStatus(
  fromStatus: SettlementBatchStatus,
  toStatus: SettlementBatchStatus
): boolean {
  const allowed = SETTLEMENT_TRANSITIONS[fromStatus] ?? [];
  return allowed.includes(toStatus);
}

export interface ReconciliationEvaluation {
  varianceAmount: number;
  mismatchCount: number;
  status: 'matched' | 'mismatch_detected';
  mismatches: string[];
}

export function evaluateReconciliationSummary(params: {
  walletReportedAvailable: number;
  walletReportedReserved: number;
  ledgerSumAvailable: number;
  ledgerSumReserved: number;
  totalCreditedCommissionLedger: number;
  totalCreditedCommissionRecords: number;
  negativeAnomalyCount: number;
}): ReconciliationEvaluation {
  const mismatches: string[] = [];

  const availDiff = params.walletReportedAvailable - params.ledgerSumAvailable;
  if (availDiff !== 0) {
    mismatches.push(`Selisih saldo tersedia dompet vs ledger: ${availDiff}`);
  }
  const resDiff = params.walletReportedReserved - params.ledgerSumReserved;
  if (resDiff !== 0) {
    mismatches.push(`Selisih saldo dicadangkan dompet vs ledger: ${resDiff}`);
  }
  const commDiff = params.totalCreditedCommissionLedger - params.totalCreditedCommissionRecords;
  if (commDiff !== 0) {
    mismatches.push(`Selisih ledger kredit komisi vs catatan komisi terbayar: ${commDiff}`);
  }
  if (params.negativeAnomalyCount > 0) {
    mismatches.push(`Terdeteksi ${params.negativeAnomalyCount} anomali saldo negatif pada ledger.`);
  }

  const varianceAmount = Math.abs(availDiff) + Math.abs(resDiff) + Math.abs(commDiff);
  return {
    varianceAmount,
    mismatchCount: mismatches.length,
    status: mismatches.length === 0 ? 'matched' : 'mismatch_detected',
    mismatches,
  };
}

export function formatFinanceStatusLabel(status: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') {
    return status.replace(/_/g, ' ');
  }
  switch (status) {
    case 'draft':
    case 'DRAFT':
      return 'Draf';
    case 'pending_approval':
    case 'PENDING_APPROVAL':
      return 'Menunggu Persetujuan';
    case 'pending_review':
      return 'Menunggu Pemeriksaan';
    case 'active':
      return 'Aktif';
    case 'disabled_pending_approval':
      return 'Menunggu Penonaktifan';
    case 'inactive':
      return 'Nonaktif';
    case 'archived':
      return 'Diarsipkan';
    case 'approved':
    case 'APPROVED':
      return 'Disetujui';
    case 'credited':
      return 'Dikreditkan';
    case 'rejected':
      return 'Ditolak';
    case 'cancelled':
    case 'CANCELLED':
      return 'Dibatalkan';
    case 'reversed':
      return 'Dibatalkan (Reversal)';
    case 'frozen':
      return 'Dibekukan';
    case 'PROCESSING':
      return 'Sedang Diproses';
    case 'PAID':
      return 'Sudah Dibayar';
    case 'FAILED':
      return 'Gagal';
    case 'RECONCILED':
      return 'Terekonsiliasi';
    case 'matched':
      return 'Cocok (Sesuai)';
    case 'mismatch_detected':
      return 'Selisih Terdeteksi';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function formatWalletLedgerTypeLabel(type: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return type.replace(/_/g, ' ');
  switch (type) {
    case 'COMMISSION_CREDIT':
      return 'Kredit Komisi';
    case 'COMMISSION_REVERSAL':
      return 'Pembatalan Komisi';
    case 'MANUAL_ADJUSTMENT_CREDIT':
      return 'Penyesuaian Tambah';
    case 'MANUAL_ADJUSTMENT_DEBIT':
      return 'Penyesuaian Kurang';
    case 'SETTLEMENT_RESERVATION':
      return 'Cadangan Pencairan';
    case 'SETTLEMENT_RELEASE':
      return 'Pelepasan Cadangan';
    case 'SETTLEMENT_DEBIT':
      return 'Pembayaran Pencairan';
    default:
      return type.replace(/_/g, ' ');
  }
}

export function formatTransactionTypeLabel(type: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return type.replace(/_/g, ' ');
  switch (type) {
    case 'all_verified_sales':
      return 'Semua Penjualan Terverifikasi';
    case 'direct_referral_sale':
      return 'Penjualan Referral Langsung';
    case 'partner_fulfillment':
      return 'Pemenuhan Pesanan Mitra';
    case 'partner_order':
      return 'Pesanan Atas Nama Mitra';
    default:
      return type.replace(/_/g, ' ');
  }
}

export function formatCalculationBasisLabel(basis: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') {
    if (basis === 'net_eligible_product_sales') return 'Net Eligible Product Sales';
    return basis.replace(/_/g, ' ');
  }
  switch (basis) {
    case 'net_eligible_product_sales':
      return 'Penjualan Bersih Produk Eligible (Tanpa Ongkir/Pajak/Biaya)';
    case 'subtotal_excluding_shipping':
      return 'Subtotal (Tanpa Ongkir)';
    case 'order_total':
      return 'Total Pesanan';
    default:
      return basis.replace(/_/g, ' ');
  }
}

export function formatCommissionTypeLabel(type: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return type.replace(/_/g, ' ');
  switch (type) {
    case 'percentage':
      return 'Persentase (%)';
    case 'fixed_amount':
      return 'Nominal Tetap (IDR)';
    default:
      return type.replace(/_/g, ' ');
  }
}
