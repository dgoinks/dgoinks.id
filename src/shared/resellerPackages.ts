export const PACKAGE_PAYMENT_STATUSES = [
  'UNPAID',
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export type PackagePaymentStatus = (typeof PACKAGE_PAYMENT_STATUSES)[number];

export const PARTNERSHIP_LIFECYCLE_STATUSES = [
  'CUSTOMER',
  'APPLICATION_SUBMITTED',
  'PAYMENT_PENDING',
  'UNDER_REVIEW',
  'REVISION_REQUIRED',
  'APPROVED',
  'ACTIVE',
  'REJECTED',
  'SUSPENDED',
  'TERMINATED',
] as const;
export type PartnershipLifecycleStatus = (typeof PARTNERSHIP_LIFECYCLE_STATUSES)[number];

export const PACKAGE_FULFILLMENT_STATUSES = [
  'PENDING_PAYMENT',
  'READY_FOR_DISPATCH',
  'DISPATCHED',
  'RECEIVED',
  'CANCELLED',
  'REFUNDED',
] as const;
export type PackageFulfillmentStatus = (typeof PACKAGE_FULFILLMENT_STATUSES)[number];

export interface ResellerPackageItemInput {
  id?: string;
  productId: string;
  variantId?: string | null;
  variantKey?: string;
  quantity: number;
  productNameSnapshot?: string | null;
  variantNameSnapshot?: string | null;
  skuSnapshot?: string | null;
  unitHppSnapshot?: number | null;
  unitRetailPriceSnapshot?: number | null;
  availableStock?: number | null;
}

export interface ResellerPackageCostInput {
  hppTotalAmount: number | null;
  packagingCostAmount: number | null;
  preparationCostAmount: number | null;
  paymentFeeAmount: number | null;
  shippingCostAmount: number | null;
  reserveCostAmount: number | null;
  marginAmount: number | null;
  packagePriceAmount: number | null;
}

export interface ResellerPackagePricingBreakdown {
  hppTotalAmount: number;
  packagingCostAmount: number;
  preparationCostAmount: number;
  paymentFeeAmount: number;
  shippingCostAmount: number;
  reserveCostAmount: number;
  nonHppCostAmount: number;
  baseCostFloorAmount: number;
  marginAmount: number;
  computedPackagePriceAmount: number;
  configuredPackagePriceAmount: number | null;
  /** Policy breakdown separating partnership fee, product value, shipping, and other transaction costs */
  packageFeeAmount: number;
  productValueAmount: number;
  shippingCostSeparatelyAmount: number;
  otherTransactionFeesAmount: number;
  totalCheckoutAmount: number;
}

export interface ResellerPackageValidationInput {
  code?: string | null;
  name?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  isActive?: boolean;
  isPublished?: boolean;
  isMandatory?: boolean;
  maxPurchasesPerUser?: number;
  shippingRule?: string | null;
  isRenewable?: boolean;
  validityDays?: number | null;
  sourceWarehouseId?: string | null;
  benefitsText?: string | null;
  termsText?: string | null;
  hppTotalAmount: number | null;
  packagingCostAmount: number | null;
  preparationCostAmount: number | null;
  paymentFeeAmount: number | null;
  shippingCostAmount: number | null;
  reserveCostAmount: number | null;
  marginAmount: number | null;
  packagePriceAmount: number | null;
  items: ResellerPackageItemInput[];
}

export interface ResellerPackageValidationResult {
  valid: boolean;
  readyForPurchase: boolean;
  errors: string[];
  warnings: string[];
  breakdown: ResellerPackagePricingBreakdown | null;
}

export const BANNED_INCOME_PROMISE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Pasti untung', regex: /\bpasti\s+untung\b/i },
  { label: 'Penghasilan tetap', regex: /\bpenghasilan\s+tetap\b/i },
  { label: 'Balik modal dijamin', regex: /\bbalik\s+modal\s+dijamin\b/i },
  { label: 'Pendapatan pasif terjamin', regex: /\bpendapatan\s+pasif\s+terjamin\b/i },
  { label: 'Dijamin untung', regex: /\bdijamin\s+(untung|kaya|balik\s+modal)\b/i },
  { label: 'Guaranteed income/profit', regex: /\bguaranteed\s+(income|profit|return|passive)\b/i },
];

export function validateCopyHasNoBannedClaims(text: string | null | undefined): {
  valid: boolean;
  matchedClaims: string[];
} {
  const source = String(text ?? '');
  if (!source.trim()) {
    return { valid: true, matchedClaims: [] };
  }
  const matchedClaims: string[] = [];
  for (const rule of BANNED_INCOME_PROMISE_PATTERNS) {
    if (rule.regex.test(source)) {
      matchedClaims.push(rule.label);
    }
  }
  return {
    valid: matchedClaims.length === 0,
    matchedClaims,
  };
}

function toSafeNonNegInt(val: number | null | undefined): number | null {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return null;
  const n = Math.round(Number(val));
  return n >= 0 ? n : null;
}

/**
 * Computes itemized HPP-based package pricing breakdown without inventing defaults.
 * Returns null if required HPP or final price is missing/negative.
 */
export function computeResellerPackagePricingBreakdown(
  input: ResellerPackageCostInput
): ResellerPackagePricingBreakdown | null {
  const hppTotalAmount = toSafeNonNegInt(input.hppTotalAmount);
  if (hppTotalAmount === null || hppTotalAmount <= 0) {
    return null;
  }

  const packagingCostAmount = toSafeNonNegInt(input.packagingCostAmount) ?? 0;
  const preparationCostAmount = toSafeNonNegInt(input.preparationCostAmount) ?? 0;
  const paymentFeeAmount = toSafeNonNegInt(input.paymentFeeAmount) ?? 0;
  const shippingCostAmount = toSafeNonNegInt(input.shippingCostAmount) ?? 0;
  const reserveCostAmount = toSafeNonNegInt(input.reserveCostAmount) ?? 0;
  const configuredPrice = toSafeNonNegInt(input.packagePriceAmount);

  const nonHppCostAmount =
    packagingCostAmount +
    preparationCostAmount +
    paymentFeeAmount +
    shippingCostAmount +
    reserveCostAmount;

  const baseCostFloorAmount = hppTotalAmount + nonHppCostAmount;

  let marginAmount = toSafeNonNegInt(input.marginAmount) ?? 0;
  if (configuredPrice !== null) {
    marginAmount = Math.max(0, configuredPrice - baseCostFloorAmount);
  }

  const computedPackagePriceAmount = baseCostFloorAmount + marginAmount;
  const effectivePackagePrice = configuredPrice ?? computedPackagePriceAmount;

  // Separate components transparently:
  // - Product value in package: HPP product bundle value (hppTotalAmount)
  // - Other transaction fees: payment fee
  // - Shipping cost: shippingCostAmount
  // - Partnership / package operational fee: remaining amount (packaging + prep + reserve + margin)
  const packageFeeAmount = Math.max(
    0,
    effectivePackagePrice - hppTotalAmount - shippingCostAmount - paymentFeeAmount
  );

  return {
    hppTotalAmount,
    packagingCostAmount,
    preparationCostAmount,
    paymentFeeAmount,
    shippingCostAmount,
    reserveCostAmount,
    nonHppCostAmount,
    baseCostFloorAmount,
    marginAmount,
    computedPackagePriceAmount,
    configuredPackagePriceAmount: configuredPrice,
    packageFeeAmount,
    productValueAmount: hppTotalAmount,
    shippingCostSeparatelyAmount: shippingCostAmount,
    otherTransactionFeesAmount: paymentFeeAmount,
    totalCheckoutAmount: effectivePackagePrice,
  };
}

/**
 * Validates package configuration before publishing/activating or allowing customer purchase.
 * Enforces:
 * - Physical SKU composition is non-empty and quantities >= 1
 * - Valid HPP > 0 and final package price >= HPP + non-HPP costs (no silent below-cost loss)
 * - Sufficient available stock in sourceWarehouseId for every SKU item
 * - No misleading income-guarantee marketing copy
 */
export function validateResellerPackageDraft(
  input: ResellerPackageValidationInput
): ResellerPackageValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!String(input.name ?? '').trim()) {
    errors.push('Nama paket wajib diisi.');
  }

  const copyFields = [input.name, input.description, input.benefitsText, input.termsText];
  for (const field of copyFields) {
    const check = validateCopyHasNoBannedClaims(field);
    if (!check.valid) {
      errors.push(
        `Teks paket mengandung klaim penghasilan terlarang (${check.matchedClaims.join(', ')}). Gunakan bahasa bisnis yang transparan.`
      );
      break;
    }
  }

  if (!String(input.sourceWarehouseId ?? '').trim()) {
    errors.push('Gudang sumber stok paket wajib dipilih.');
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    errors.push('Paket reseller wajib memiliki minimal 1 produk fisik.');
  } else {
    const seenKeys = new Set<string>();
    for (const item of input.items) {
      if (!String(item.productId ?? '').trim()) {
        errors.push('Setiap item komposisi paket harus terhubung ke produk fisik yang valid.');
      }
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        errors.push('Jumlah setiap produk dalam paket minimal 1 unit.');
      }
      const dupKey = `${item.productId}::${item.variantId || '__BASE__'}`;
      if (seenKeys.has(dupKey)) {
        errors.push('Terdapat duplikasi produk/varian dalam komposisi paket.');
      }
      seenKeys.add(dupKey);

      if (item.availableStock !== undefined && item.availableStock !== null) {
        if (Number(item.availableStock) < qty) {
          errors.push(
            `Stok gudang untuk ${item.productNameSnapshot || item.productId} tidak mencukupi (tersedia ${item.availableStock}, butuh ${qty}).`
          );
        }
      }
    }
  }

  const breakdown = computeResellerPackagePricingBreakdown({
    hppTotalAmount: input.hppTotalAmount,
    packagingCostAmount: input.packagingCostAmount,
    preparationCostAmount: input.preparationCostAmount,
    paymentFeeAmount: input.paymentFeeAmount,
    shippingCostAmount: input.shippingCostAmount,
    reserveCostAmount: input.reserveCostAmount,
    marginAmount: input.marginAmount,
    packagePriceAmount: input.packagePriceAmount,
  });

  if (!breakdown) {
    errors.push('HPP total produk paket wajib diisi oleh admin dengan nilai positif sebelum paket dapat diaktifkan.');
  } else {
    const configuredPrice = toSafeNonNegInt(input.packagePriceAmount);
    if (configuredPrice === null || configuredPrice <= 0) {
      errors.push('Harga final paket wajib diisi oleh admin.');
    } else if (configuredPrice < breakdown.baseCostFloorAmount) {
      errors.push(
        `Harga paket (${configuredPrice}) tidak boleh lebih rendah dari total HPP + biaya operasional (${breakdown.baseCostFloorAmount}).`
      );
    }
  }

  if (input.maxPurchasesPerUser !== undefined && Number(input.maxPurchasesPerUser) < 1) {
    errors.push('Batas pembelian per pengguna minimal 1.');
  }

  if (input.validityDays !== undefined && input.validityDays !== null && Number(input.validityDays) < 1) {
    errors.push('Masa berlaku paket (hari) harus >= 1 hari atau dikosongkan.');
  }

  if (!String(input.description ?? '').trim()) {
    warnings.push('Deskripsi paket belum diisi.');
  }

  const readyForPurchase = errors.length === 0 && Boolean(input.isActive) && Boolean(input.isPublished);

  return {
    valid: errors.length === 0,
    readyForPurchase,
    errors,
    warnings,
    breakdown,
  };
}

export function isPackagePurchasable(pkg: {
  isActive: boolean;
  isPublished: boolean;
  hppTotalAmount: number | null;
  packagePriceAmount: number | null;
  packagingCostAmount?: number | null;
  preparationCostAmount?: number | null;
  paymentFeeAmount?: number | null;
  shippingCostAmount?: number | null;
  reserveCostAmount?: number | null;
  marginAmount?: number | null;
  sourceWarehouseId?: string | null;
  items: ResellerPackageItemInput[];
}): boolean {
  if (!pkg.isActive || !pkg.isPublished) return false;
  const check = validateResellerPackageDraft({
    name: 'Check',
    sourceWarehouseId: pkg.sourceWarehouseId ?? '',
    hppTotalAmount: pkg.hppTotalAmount,
    packagingCostAmount: pkg.packagingCostAmount ?? 0,
    preparationCostAmount: pkg.preparationCostAmount ?? 0,
    paymentFeeAmount: pkg.paymentFeeAmount ?? 0,
    shippingCostAmount: pkg.shippingCostAmount ?? 0,
    reserveCostAmount: pkg.reserveCostAmount ?? 0,
    marginAmount: pkg.marginAmount ?? 0,
    packagePriceAmount: pkg.packagePriceAmount,
    isActive: pkg.isActive,
    isPublished: pkg.isPublished,
    items: pkg.items,
  });
  return check.readyForPurchase;
}

export function formatPackagePaymentStatusLabel(status: string | null | undefined): string {
  switch (String(status ?? '').toUpperCase()) {
    case 'UNPAID':
      return 'Belum Dibayar';
    case 'PENDING':
      return 'Menunggu Verifikasi';
    case 'PAID':
      return 'Terverifikasi Lunas';
    case 'FAILED':
      return 'Pembayaran Gagal';
    case 'EXPIRED':
      return 'Kedaluwarsa';
    case 'REFUND_PENDING':
      return 'Menunggu Refund';
    case 'REFUNDED':
      return 'Dana Dikembalikan';
    default:
      return status || '-';
  }
}

export function derivePartnershipLifecycleStatus(params: {
  roleCode?: string | null;
  verificationStatus?: string | null;
  applicationStatus?: string | null;
  paymentStatus?: string | null;
  packageTotalAmount?: number | null;
}): PartnershipLifecycleStatus {
  const v = String(params.verificationStatus ?? '').toLowerCase();
  const app = String(params.applicationStatus ?? '').toLowerCase();
  const pay = String(params.paymentStatus ?? '').toUpperCase();
  const hasPaidAmount = Number(params.packageTotalAmount ?? 0) > 0;

  if (v === 'terminated' || app === 'terminated') return 'TERMINATED';
  if (v === 'suspended' || app === 'suspended') return 'SUSPENDED';
  if (v === 'approved' && params.roleCode === 'reseller') return 'ACTIVE';
  if (app === 'approved' && v === 'approved') return 'APPROVED';
  if (app === 'rejected' || v === 'rejected') return 'REJECTED';
  if (app === 'revision_required') return 'REVISION_REQUIRED';
  if (hasPaidAmount && (pay === 'UNPAID' || pay === 'FAILED' || pay === 'EXPIRED')) {
    return 'PAYMENT_PENDING';
  }
  if (app === 'under_review' || app === 'pending_review') return 'UNDER_REVIEW';
  if (app) return 'APPLICATION_SUBMITTED';
  return 'CUSTOMER';
}

export function formatPartnershipLifecycleLabel(status: PartnershipLifecycleStatus | string): string {
  switch (status) {
    case 'CUSTOMER':
      return 'Pelanggan Reguler';
    case 'APPLICATION_SUBMITTED':
      return 'Pengajuan Terkirim';
    case 'PAYMENT_PENDING':
      return 'Menunggu Pembayaran Paket';
    case 'UNDER_REVIEW':
      return 'Sedang Ditinjau Admin';
    case 'REVISION_REQUIRED':
      return 'Perlu Revisi Data';
    case 'APPROVED':
      return 'Disetujui';
    case 'ACTIVE':
      return 'Reseller Aktif';
    case 'REJECTED':
      return 'Pengajuan Ditolak';
    case 'SUSPENDED':
      return 'Reseller Ditangguhkan';
    case 'TERMINATED':
      return 'Kemitraan Dihentikan';
    default:
      return status;
  }
}
