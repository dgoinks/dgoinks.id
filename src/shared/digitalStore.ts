export const DIGITAL_CATEGORY_SLUGS = ['pulsa', 'data', 'pln', 'game'] as const;
export type DigitalCategorySlug = (typeof DIGITAL_CATEGORY_SLUGS)[number];

export interface DigitalCategoryDefinition {
  slug: DigitalCategorySlug;
  name: string;
  shortLabel: string;
  description: string;
  iconKey: 'smartphone' | 'wifi' | 'zap' | 'gamepad';
  sortOrder: number;
}

export const DIGITAL_STORE_CATEGORIES: DigitalCategoryDefinition[] = [
  {
    slug: 'pulsa',
    name: 'Pulsa Semua Operator',
    shortLabel: 'Pulsa',
    description: 'Isi ulang pulsa reguler semua operator seluler Indonesia langsung dari daftar harga aktif.',
    iconKey: 'smartphone',
    sortOrder: 1,
  },
  {
    slug: 'data',
    name: 'Paket Data Semua Operator',
    shortLabel: 'Paket Data',
    description: 'Kuota internet harian, mingguan, dan bulanan resmi sesuai ketersediaan SKU.',
    iconKey: 'wifi',
    sortOrder: 2,
  },
  {
    slug: 'pln',
    name: 'Token Listrik PLN',
    shortLabel: 'Token Listrik',
    description: 'Token listrik prabayar PLN menggunakan ID Pelanggan atau Nomor Meter resmi.',
    iconKey: 'zap',
    sortOrder: 3,
  },
  {
    slug: 'game',
    name: 'Voucher Game',
    shortLabel: 'Voucher Game',
    description: 'Top up diamond, voucher, dan kredit game dengan format ID sesuai masing-masing game.',
    iconKey: 'gamepad',
    sortOrder: 4,
  },
];

export const DEFAULT_DIGITAL_MARKUP_IDR = 500;
export const MAX_DIGITAL_ORDER_QUANTITY = 20;

export const DIGITAL_ORDER_STATUSES = [
  'CREATED',
  'WAITING_PAYMENT',
  'PAYMENT_PENDING',
  'PAYMENT_VERIFIED',
  'PROCESSING',
  'SUCCESS',
  'FAILED',
  'EXPIRED',
  'MANUAL_REVIEW',
  'REFUND_PENDING',
  'REFUNDED',
] as const;

export type DigitalOrderStatus = (typeof DIGITAL_ORDER_STATUSES)[number];

export type DigitalPaymentStatus =
  | 'UNPAID'
  | 'PENDING'
  | 'VERIFIED'
  | 'FAILED'
  | 'EXPIRED'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export type DigitalFulfillmentStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'DELIVERED'
  | 'FAILED'
  | 'MANUAL_REVIEW';

export interface DigitalProductRecord {
  id: string;
  categorySlug: DigitalCategorySlug;
  buyerSkuCode: string;
  productName: string;
  brand: string;
  typeName: string | null;
  sellerName: string | null;
  basePrice: number;
  markupAmount: number;
  sellingPrice: number;
  buyerProductStatus: boolean;
  sellerProductStatus: boolean;
  isAdminEnabled: boolean;
  unlimitedStock: boolean;
  stock: number | null;
  multi: boolean;
  startCutOff: string | null;
  endCutOff: string | null;
  description: string | null;
  requiresZoneId: boolean;
  inputSchemaJson: string | null;
  lastSyncedAt: string | null;
}

export interface DigitalCustomerInputPayload {
  phone?: string;
  plnCustomerId?: string;
  gameUserId?: string;
  gameZoneId?: string;
}

export interface DigitalInputValidationResult {
  valid: boolean;
  normalizedCustomerNo: string;
  maskedCustomerNo: string;
  detectedOperator: string | null;
  errors: Record<string, string>;
}

const ALLOWED_ORDER_TRANSITIONS: Record<DigitalOrderStatus, DigitalOrderStatus[]> = {
  CREATED: ['WAITING_PAYMENT', 'PAYMENT_PENDING', 'PAYMENT_VERIFIED', 'EXPIRED', 'FAILED'],
  WAITING_PAYMENT: ['PAYMENT_PENDING', 'PAYMENT_VERIFIED', 'EXPIRED', 'FAILED'],
  PAYMENT_PENDING: ['PAYMENT_VERIFIED', 'EXPIRED', 'FAILED'],
  PAYMENT_VERIFIED: ['PROCESSING', 'MANUAL_REVIEW', 'FAILED', 'REFUND_PENDING'],
  PROCESSING: ['SUCCESS', 'FAILED', 'MANUAL_REVIEW'],
  SUCCESS: [],
  FAILED: ['MANUAL_REVIEW', 'REFUND_PENDING'],
  EXPIRED: [],
  MANUAL_REVIEW: ['PROCESSING', 'SUCCESS', 'FAILED', 'REFUND_PENDING', 'REFUNDED'],
  REFUND_PENDING: ['REFUNDED', 'MANUAL_REVIEW'],
  REFUNDED: [],
};

export function canTransitionDigitalOrderStatus(
  fromStatus: DigitalOrderStatus,
  toStatus: DigitalOrderStatus
): boolean {
  if (fromStatus === toStatus) return true;
  return (ALLOWED_ORDER_TRANSITIONS[fromStatus] ?? []).includes(toStatus);
}

/**
 * Maps Digiflazz prepaid category names into one of DGOINKS Digital Store's 4 categories.
 * Returns null for unsupported categories so unrequested products are never leaked.
 */
export function mapDigiflazzCategoryToStoreSlug(
  rawCategory: string | null | undefined,
  rawProductName?: string | null
): DigitalCategorySlug | null {
  const cat = String(rawCategory ?? '').trim().toLowerCase();
  const prod = String(rawProductName ?? '').trim().toLowerCase();

  if (cat === 'pulsa' || cat.includes('pulsa')) {
    return 'pulsa';
  }
  if (cat === 'data' || cat.includes('paket data') || cat.includes('kuota') || cat === 'internet') {
    return 'data';
  }
  if (cat === 'pln' || cat.includes('listrik') || cat.includes('token pln')) {
    // Only prepaid PLN token belongs to Digital Store PLN prepaid category
    if (prod.includes('pascabayar') || cat.includes('pascabayar')) return null;
    return 'pln';
  }
  if (cat === 'games' || cat === 'game' || cat.includes('voucher game') || cat.includes('game')) {
    return 'game';
  }
  return null;
}

/**
 * Parses HH:mm string to minutes since midnight. Returns null if malformed.
 */
export function parseCutOffMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = String(raw).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

/**
 * Evaluates whether a Digiflazz product is currently inside its scheduled cut-off window (WIB UTC+7).
 */
export function isProductInCutOff(
  product: { startCutOff: string | null | undefined; endCutOff: string | null | undefined },
  nowDate: Date = new Date()
): boolean {
  const startMin = parseCutOffMinutes(product.startCutOff);
  const endMin = parseCutOffMinutes(product.endCutOff);
  if (startMin === null || endMin === null) return false;
  if (startMin === endMin) return false;

  // Convert to WIB (UTC+7)
  const wibMs = nowDate.getTime() + 7 * 60 * 60 * 1000;
  const wibDate = new Date(wibMs);
  const currentMin = wibDate.getUTCHours() * 60 + wibDate.getUTCMinutes();

  if (startMin < endMin) {
    return currentMin >= startMin && currentMin <= endMin;
  }
  // Overnight wrap (e.g., 23:45 to 00:15)
  return currentMin >= startMin || currentMin <= endMin;
}

/**
 * Checks strict eligibility rules from Section B before exposing a digital SKU in the store.
 */
export function isDigitalProductPubliclyEligible(
  product: Pick<
    DigitalProductRecord,
    | 'buyerSkuCode'
    | 'basePrice'
    | 'sellingPrice'
    | 'buyerProductStatus'
    | 'sellerProductStatus'
    | 'isAdminEnabled'
    | 'unlimitedStock'
    | 'stock'
    | 'startCutOff'
    | 'endCutOff'
  >,
  nowDate: Date = new Date()
): boolean {
  if (!product.isAdminEnabled) return false;
  if (!product.buyerProductStatus || !product.sellerProductStatus) return false;
  if (!product.buyerSkuCode || !product.buyerSkuCode.trim()) return false;
  if (!Number.isFinite(product.basePrice) || product.basePrice <= 0) return false;
  if (!Number.isFinite(product.sellingPrice) || product.sellingPrice < product.basePrice) return false;
  if (!product.unlimitedStock && product.stock !== null && product.stock <= 0) return false;
  if (isProductInCutOff(product, nowDate)) return false;
  return true;
}

/**
 * Computes fixed DGOINKS digital markup & order totals without double-markup or partner commissions.
 */
export function computeDigitalOrderPricing(params: {
  unitBasePrice: number;
  unitMarkupAmount?: number;
  quantity?: number;
  paymentGatewayFee?: number;
}): {
  unitBasePrice: number;
  unitMarkupAmount: number;
  unitSellingPrice: number;
  quantity: number;
  totalBaseCost: number;
  totalMarkupAmount: number;
  grossAmount: number;
  paymentGatewayFee: number;
  netMarginAmount: number;
} {
  const unitBasePrice = Math.round(Number(params.unitBasePrice));
  const unitMarkupAmount = Math.round(
    Number(params.unitMarkupAmount ?? DEFAULT_DIGITAL_MARKUP_IDR)
  );
  const quantity = Math.floor(Number(params.quantity ?? 1));
  const paymentGatewayFee = Math.max(0, Math.round(Number(params.paymentGatewayFee ?? 0)));

  if (!Number.isFinite(unitBasePrice) || unitBasePrice <= 0) {
    throw new Error('Harga modal produk digital harus lebih besar dari 0.');
  }
  if (!Number.isFinite(unitMarkupAmount) || unitMarkupAmount < 0) {
    throw new Error('Kebijakan markup tidak boleh negatif.');
  }
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > MAX_DIGITAL_ORDER_QUANTITY) {
    throw new Error(`Jumlah unit pembelian harus antara 1 hingga ${MAX_DIGITAL_ORDER_QUANTITY}.`);
  }

  const unitSellingPrice = unitBasePrice + unitMarkupAmount;
  const totalBaseCost = unitBasePrice * quantity;
  const totalMarkupAmount = unitMarkupAmount * quantity;
  const grossAmount = unitSellingPrice * quantity;
  const netMarginAmount = totalMarkupAmount - paymentGatewayFee;

  return {
    unitBasePrice,
    unitMarkupAmount,
    unitSellingPrice,
    quantity,
    totalBaseCost,
    totalMarkupAmount,
    grossAmount,
    paymentGatewayFee,
    netMarginAmount,
  };
}

const INDONESIAN_PREFIX_OPERATORS: Array<{ prefixes: string[]; brand: string }> = [
  {
    brand: 'TELKOMSEL',
    prefixes: ['0811', '0812', '0813', '0821', '0822', '0823', '0851', '0852', '0853'],
  },
  {
    brand: 'INDOSAT',
    prefixes: ['0814', '0815', '0816', '0855', '0856', '0857', '0858'],
  },
  {
    brand: 'XL',
    prefixes: ['0817', '0818', '0819', '0859', '0877', '0878'],
  },
  {
    brand: 'AXIS',
    prefixes: ['0831', '0832', '0833', '0838'],
  },
  {
    brand: 'TRI',
    prefixes: ['0895', '0896', '0897', '0898', '0899'],
  },
  {
    brand: 'SMARTFREN',
    prefixes: [
      '0881',
      '0882',
      '0883',
      '0884',
      '0885',
      '0886',
      '0887',
      '0888',
      '0889',
    ],
  },
];

export function normalizeIndonesianMobileLocal(raw: string): string {
  const digits = String(raw ?? '').replace(/\D+/g, '');
  if (digits.startsWith('628')) {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith('8') && digits.length >= 9 && digits.length <= 13) {
    return `0${digits}`;
  }
  return digits;
}

export function detectIndonesianOperatorFromPhone(localPhone: string): string | null {
  const normalized = normalizeIndonesianMobileLocal(localPhone);
  if (normalized.length < 4) return null;
  const p4 = normalized.slice(0, 4);
  for (const entry of INDONESIAN_PREFIX_OPERATORS) {
    if (entry.prefixes.includes(p4)) {
      return entry.brand;
    }
  }
  return null;
}

export function doesBrandMatchDetectedOperator(
  skuBrand: string | null | undefined,
  detectedOperator: string | null
): boolean {
  if (!skuBrand || !detectedOperator) return true;
  const b = skuBrand.trim().toUpperCase();
  if (detectedOperator === 'TELKOMSEL') {
    return b.includes('TELKOMSEL') || b.includes('BY.U') || b.includes('BYU');
  }
  if (detectedOperator === 'INDOSAT') {
    return b.includes('INDOSAT') || b.includes('IM3');
  }
  if (detectedOperator === 'TRI') {
    return b === 'TRI' || b.includes('THREE') || b.includes('3');
  }
  return b.includes(detectedOperator);
}

/**
 * Determines if a Game SKU/brand requires a Zone/Server ID in addition to User ID.
 */
export function inferGameRequiresZoneId(brand: string | null | undefined, desc?: string | null): boolean {
  const text = `${brand ?? ''} ${desc ?? ''}`.toUpperCase();
  return (
    text.includes('MOBILE LEGENDS') ||
    text.includes('MLBB') ||
    text.includes('GENSHIN') ||
    text.includes('HONKAI') ||
    text.includes('TOWER OF FANTASY') ||
    text.includes('RAGNAROK') ||
    text.includes('ZONE ID') ||
    text.includes('SERVER ID')
  );
}

export interface DigitalInputSchemaConfig {
  categorySlug: DigitalCategorySlug;
  primaryFieldKey: 'phone' | 'plnCustomerId' | 'gameUserId';
  primaryLabel: string;
  primaryPlaceholder: string;
  primaryHelper: string;
  requiresZoneId: boolean;
  zoneLabel?: string;
  zonePlaceholder?: string;
  zoneHelper?: string;
}

export function resolveDigitalInputSchema(
  categorySlug: DigitalCategorySlug,
  brand?: string | null,
  explicitRequiresZoneId?: boolean,
  desc?: string | null
): DigitalInputSchemaConfig {
  if (categorySlug === 'pulsa' || categorySlug === 'data') {
    return {
      categorySlug,
      primaryFieldKey: 'phone',
      primaryLabel: 'Nomor HP Tujuan',
      primaryPlaceholder: 'Contoh: 081234567890',
      primaryHelper: 'Masukkan nomor HP aktif Indonesia (awalan 08 atau +628, 10–14 digit).',
      requiresZoneId: false,
    };
  }
  if (categorySlug === 'pln') {
    return {
      categorySlug,
      primaryFieldKey: 'plnCustomerId',
      primaryLabel: 'ID Pelanggan / Nomor Meter PLN',
      primaryPlaceholder: 'Contoh: 14123456789 (11–12 digit)',
      primaryHelper: 'Masukkan 11 digit Nomor Meter atau 12 digit ID Pelanggan PLN prabayar (bukan nomor HP).',
      requiresZoneId: false,
    };
  }
  const needsZone = Boolean(explicitRequiresZoneId || inferGameRequiresZoneId(brand, desc));
  return {
    categorySlug: 'game',
    primaryFieldKey: 'gameUserId',
    primaryLabel: 'User ID / Player ID',
    primaryPlaceholder: needsZone ? 'Contoh: 123456789' : 'Masukkan User ID akun game',
    primaryHelper: needsZone
      ? 'Masukkan User ID sesuai profil di dalam game.'
      : 'Masukkan User ID / Tag ID yang tertera pada akun game Anda.',
    requiresZoneId: needsZone,
    zoneLabel: needsZone ? 'Zone ID / Server ID' : undefined,
    zonePlaceholder: needsZone ? 'Contoh: 1234' : undefined,
    zoneHelper: needsZone ? 'Diperlukan oleh produk game ini (tanpa tanda kurung).' : undefined,
  };
}

/**
 * Validates customer target input strictly per product category & SKU rules (Section F).
 */
export function validateDigitalCustomerInput(params: {
  categorySlug: DigitalCategorySlug;
  brand?: string | null;
  requiresZoneId?: boolean;
  description?: string | null;
  input: DigitalCustomerInputPayload;
}): DigitalInputValidationResult {
  const errors: Record<string, string> = {};
  const { categorySlug, brand, requiresZoneId, description, input } = params;

  if (categorySlug === 'pulsa' || categorySlug === 'data') {
    const rawPhone = String(input.phone ?? '').trim();
    const normalized = normalizeIndonesianMobileLocal(rawPhone);
    if (!normalized) {
      errors.phone = 'Nomor HP tujuan wajib diisi.';
    } else if (!/^08\d{8,12}$/.test(normalized)) {
      errors.phone = 'Format nomor HP Indonesia tidak valid (harus 08xx, 10–14 digit).';
    }

    const detectedOperator = /^08\d{8,12}$/.test(normalized)
      ? detectIndonesianOperatorFromPhone(normalized)
      : null;

    if (!errors.phone && detectedOperator && brand && !doesBrandMatchDetectedOperator(brand, detectedOperator)) {
      errors.phone = `Awalan nomor ${normalized.slice(0, 4)} terdeteksi sebagai ${detectedOperator}, tidak cocok dengan produk ${brand}.`;
    }

    return {
      valid: Object.keys(errors).length === 0,
      normalizedCustomerNo: normalized,
      maskedCustomerNo: maskDigitalCustomerNo(normalized, categorySlug),
      detectedOperator,
      errors,
    };
  }

  if (categorySlug === 'pln') {
    const rawPln = String(input.plnCustomerId ?? '').trim().replace(/\s+/g, '');
    if (!rawPln) {
      errors.plnCustomerId = 'ID Pelanggan / Nomor Meter PLN wajib diisi.';
    } else if (!/^\d{11,12}$/.test(rawPln)) {
      errors.plnCustomerId = 'ID Pelanggan / Nomor Meter PLN harus tepat 11 atau 12 digit angka.';
    } else if (rawPln.startsWith('08')) {
      errors.plnCustomerId = 'Gunakan ID Pelanggan / Nomor Meter PLN, bukan nomor HP (08xx).';
    }

    return {
      valid: Object.keys(errors).length === 0,
      normalizedCustomerNo: rawPln,
      maskedCustomerNo: maskDigitalCustomerNo(rawPln, 'pln'),
      detectedOperator: 'PLN',
      errors,
    };
  }

  // Voucher Game
  const needsZone = Boolean(requiresZoneId || inferGameRequiresZoneId(brand, description));
  const rawUserId = String(input.gameUserId ?? '').trim();
  const rawZoneId = String(input.gameZoneId ?? '').trim();

  if (!rawUserId) {
    errors.gameUserId = 'User ID akun game wajib diisi.';
  } else if (!/^[a-zA-Z0-9_#-]{3,32}$/.test(rawUserId)) {
    errors.gameUserId = 'User ID hanya boleh berisi huruf, angka, #, _, atau - (3–32 karakter).';
  }

  if (needsZone) {
    if (!rawZoneId) {
      errors.gameZoneId = 'Zone ID / Server ID wajib diisi untuk produk game ini.';
    } else if (!/^[a-zA-Z0-9_-]{1,16}$/.test(rawZoneId)) {
      errors.gameZoneId = 'Zone ID / Server ID tidak valid (1–16 karakter alfanumerik).';
    }
  }

  const combined = needsZone && rawZoneId ? `${rawUserId}${rawZoneId}` : rawUserId;

  return {
    valid: Object.keys(errors).length === 0,
    normalizedCustomerNo: combined,
    maskedCustomerNo: maskDigitalCustomerNo(combined, 'game'),
    detectedOperator: brand ?? 'GAME',
    errors,
  };
}

export function maskDigitalCustomerNo(
  customerNo: string | null | undefined,
  _categorySlug?: DigitalCategorySlug | string
): string {
  const s = String(customerNo ?? '').trim();
  if (!s) return '—';
  if (s.length <= 4) return '****';
  if (s.length <= 7) {
    return `${s.slice(0, 2)}${'*'.repeat(s.length - 4)}${s.slice(-2)}`;
  }
  return `${s.slice(0, 4)}${'*'.repeat(Math.max(3, s.length - 7))}${s.slice(-3)}`;
}

export function formatDigitalStatusLabel(status: string, lang: 'id' | 'en' = 'id'): string {
  const idMap: Record<string, string> = {
    CREATED: 'Dibuat',
    WAITING_PAYMENT: 'Menunggu Pembayaran',
    PAYMENT_PENDING: 'Pembayaran Diproses',
    PAYMENT_VERIFIED: 'Pembayaran Terverifikasi',
    PROCESSING: 'Sedang Diproses Provider',
    SUCCESS: 'Berhasil',
    FAILED: 'Gagal',
    EXPIRED: 'Kedaluwarsa',
    MANUAL_REVIEW: 'Tinjauan Manual Admin',
    REFUND_PENDING: 'Pengajuan Refund',
    REFUNDED: 'Dana Dikembalikan',
  };
  const enMap: Record<string, string> = {
    CREATED: 'Created',
    WAITING_PAYMENT: 'Waiting Payment',
    PAYMENT_PENDING: 'Payment Pending',
    PAYMENT_VERIFIED: 'Payment Verified',
    PROCESSING: 'Processing Topup',
    SUCCESS: 'Success',
    FAILED: 'Failed',
    EXPIRED: 'Expired',
    MANUAL_REVIEW: 'Manual Review',
    REFUND_PENDING: 'Refund Pending',
    REFUNDED: 'Refunded',
  };
  return (lang === 'en' ? enMap : idMap)[status] ?? status;
}

export function formatDigitalCategoryName(slug: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') {
    const enNames: Record<string, string> = {
      pulsa: 'Mobile Airtime (Pulsa)',
      data: 'Mobile Data Packages',
      pln: 'PLN Electricity Token',
      game: 'Game Vouchers',
    };
    return enNames[slug] ?? slug;
  }
  const found = DIGITAL_STORE_CATEGORIES.find((c) => c.slug === slug);
  return found?.name ?? slug;
}
