export const DGOINKS_HUB_PACKAGE_CODE = 'DGOINKS_HUB_PARTNER';
export const DGOINKS_HUB_PACKAGE_NAME = 'DGOINKS HUB PARTNER';
export const DGOINKS_HUB_PACKAGE_PRICE_IDR = 500000;
export const DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR = 500000;
export const DGOINKS_HUB_PAYMENT_DEADLINE_DAYS = 30;
export const DGOINKS_HUB_REMINDER_DAYS = [7, 14] as const;

export const HUB_APPLICATION_LIFECYCLE_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'REVISION_REQUIRED',
  'APPROVED_PENDING_PAYMENT',
  'PAYMENT_VERIFIED',
  'PRODUCT_PREPARATION',
  'PRODUCT_DELIVERED',
  'ACTIVE',
  'EXPIRED',
  'REJECTED',
  'CANCELLED',
] as const;

export type HubApplicationLifecycleStatus =
  (typeof HUB_APPLICATION_LIFECYCLE_STATUSES)[number];

export const HUB_FINAL_10_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED_PENDING_PAYMENT',
  'PAYMENT_VERIFIED',
  'PRODUCT_PREPARATION',
  'PRODUCT_DELIVERED',
  'ACTIVE',
  'EXPIRED',
  'REJECTED',
  'CANCELLED',
] as const;

export interface HubPackageItemInput {
  productId: string;
  variantId?: string | null;
  variantKey?: string | null;
  quantity: number;
}

export interface HubCatalogProductSnapshot {
  id: string;
  sku: string | null;
  name: string;
  unitLabel: string | null;
  officialRetailPrice: number | null;
  status: string;
}

export interface ValidatedHubPackageItem {
  productId: string;
  variantId: string | null;
  variantKey: string;
  skuSnapshot: string;
  productNameSnapshot: string;
  unitLabelSnapshot: string;
  unitRetailPriceSnapshot: number;
  quantity: number;
  lineTotalValue: number;
}

export interface HubPackageValidationResult {
  valid: boolean;
  totalValueIdr: number;
  targetValueIdr: number;
  differenceIdr: number;
  canPublishOrActivate: boolean;
  items: ValidatedHubPackageItem[];
  errors: string[];
}

export function validateHubPackageComposition(params: {
  items: HubPackageItemInput[];
  productsById: Map<string, HubCatalogProductSnapshot>;
  effectiveStartAt?: string | null;
  requireActivePublishable?: boolean;
}): HubPackageValidationResult {
  const errors: string[] = [];
  const seenKeys = new Set<string>();
  const validated: ValidatedHubPackageItem[] = [];
  let totalValueIdr = 0;

  if (!Array.isArray(params.items) || params.items.length === 0) {
    errors.push('Komposisi paket DGOINKS HUB PARTNER wajib berisi minimal 1 produk resmi aktif.');
  } else {
    for (const rawItem of params.items) {
      const productId = String(rawItem?.productId ?? '').trim();
      const variantId = rawItem?.variantId ? String(rawItem.variantId).trim() : null;
      const variantKey = rawItem?.variantKey ? String(rawItem.variantKey).trim() : '__BASE__';
      const quantity = Number(rawItem?.quantity ?? 0);

      if (!productId) {
        errors.push('Produk pada komposisi paket wajib dipilih.');
        continue;
      }

      const dedupeKey = `${productId}:${variantKey}`;
      if (seenKeys.has(dedupeKey)) {
        errors.push('Produk / SKU duplikat tidak diperbolehkan dalam satu konfigurasi paket.');
        continue;
      }
      seenKeys.add(dedupeKey);

      if (!Number.isInteger(quantity) || quantity <= 0) {
        errors.push(`Kuantitas produk (${productId}) harus bilangan bulat positif (>= 1).`);
        continue;
      }

      const prod = params.productsById.get(productId);
      if (!prod) {
        errors.push(`Produk dengan ID "${productId}" tidak ditemukan di katalog resmi.`);
        continue;
      }

      if (prod.status !== 'active') {
        errors.push(
          `Produk "${prod.name}" berstatus "${prod.status}" (nonaktif) sehingga tidak dapat dimasukkan ke paket DGOINKS HUB.`
        );
        continue;
      }

      const unitPrice = Number(prod.officialRetailPrice ?? 0);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        errors.push(`Produk "${prod.name}" belum memiliki harga jual resmi yang valid.`);
        continue;
      }

      const lineTotalValue = unitPrice * quantity;
      totalValueIdr += lineTotalValue;

      validated.push({
        productId: prod.id,
        variantId,
        variantKey,
        skuSnapshot: prod.sku || prod.id.slice(0, 8).toUpperCase(),
        productNameSnapshot: prod.name,
        unitLabelSnapshot: prod.unitLabel || 'Unit',
        unitRetailPriceSnapshot: unitPrice,
        quantity,
        lineTotalValue,
      });
    }
  }

  if (params.effectiveStartAt !== undefined && params.effectiveStartAt !== null && params.effectiveStartAt.trim() !== '') {
    const parsedDate = Date.parse(params.effectiveStartAt);
    if (Number.isNaN(parsedDate)) {
      errors.push('Tanggal efektif mulai berlaku paket tidak valid.');
    }
  }

  const differenceIdr = totalValueIdr - DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR;
  if (totalValueIdr !== DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR) {
    errors.push(
      `Total nilai produk paket harus tepat Rp${DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR.toLocaleString('id-ID')} berdasarkan harga jual resmi DGOINKS (saat ini: Rp${totalValueIdr.toLocaleString('id-ID')}, selisih Rp${differenceIdr.toLocaleString('id-ID')}).`
    );
  }

  const valid = errors.length === 0;
  return {
    valid,
    totalValueIdr,
    targetValueIdr: DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR,
    differenceIdr,
    canPublishOrActivate: valid && validated.length > 0,
    items: validated,
    errors,
  };
}

export function isDisallowedHubPackageVariantCode(codeOrName: string): boolean {
  const normalized = codeOrName.trim().toUpperCase();
  if (!normalized) return false;
  if (normalized === DGOINKS_HUB_PACKAGE_CODE || normalized === DGOINKS_HUB_PACKAGE_NAME) {
    return false;
  }
  return /(STARTER|STANDARD|STANDAR|PREMIUM|BRONZE|SILVER|GOLD|GROWTH|PRO)/i.test(normalized);
}

export function computeHubPaymentDueAt(approvedAtIso: string): string {
  const baseMs = Date.parse(approvedAtIso);
  const startMs = Number.isNaN(baseMs) ? Date.now() : baseMs;
  return new Date(startMs + DGOINKS_HUB_PAYMENT_DEADLINE_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export interface HubPaymentTimelineEvaluation {
  approvedAt: string | null;
  paymentDueAt: string | null;
  elapsedDays: number;
  daysRemaining: number;
  shouldSendDay7Reminder: boolean;
  shouldSendDay14Reminder: boolean;
  isExpired: boolean;
}

export function evaluateHubPaymentTimeline(params: {
  applicationStatus: string;
  paymentStatus: string;
  approvedAt: string | null | undefined;
  paymentDueAt?: string | null | undefined;
  reminderDay7SentAt?: string | null | undefined;
  reminderDay14SentAt?: string | null | undefined;
  now?: Date;
}): HubPaymentTimelineEvaluation {
  const nowMs = (params.now ?? new Date()).getTime();
  const approvedAt = params.approvedAt ?? null;
  const statusUpper = String(params.applicationStatus || '').toUpperCase();
  const payUpper = String(params.paymentStatus || '').toUpperCase();

  if (statusUpper !== 'APPROVED_PENDING_PAYMENT' || payUpper === 'PAID' || !approvedAt) {
    return {
      approvedAt,
      paymentDueAt: params.paymentDueAt ?? (approvedAt ? computeHubPaymentDueAt(approvedAt) : null),
      elapsedDays: 0,
      daysRemaining: 0,
      shouldSendDay7Reminder: false,
      shouldSendDay14Reminder: false,
      isExpired: statusUpper === 'EXPIRED',
    };
  }

  const approvedMs = Date.parse(approvedAt);
  const dueIso = params.paymentDueAt ?? computeHubPaymentDueAt(approvedAt);
  const dueMs = Date.parse(dueIso);

  const msPerDay = 24 * 60 * 60 * 1000;
  const elapsedDays = Number.isNaN(approvedMs) ? 0 : Math.max(0, Math.floor((nowMs - approvedMs) / msPerDay));
  const daysRemaining = Number.isNaN(dueMs)
    ? 0
    : Math.max(0, Math.ceil((dueMs - nowMs) / msPerDay));

  const isExpired = !Number.isNaN(dueMs) && nowMs >= dueMs;
  const shouldSendDay7Reminder = !isExpired && elapsedDays >= 7 && !params.reminderDay7SentAt;
  const shouldSendDay14Reminder = !isExpired && elapsedDays >= 14 && !params.reminderDay14SentAt;

  return {
    approvedAt,
    paymentDueAt: dueIso,
    elapsedDays,
    daysRemaining,
    shouldSendDay7Reminder,
    shouldSendDay14Reminder,
    isExpired,
  };
}

export function canActivateHubFromLifecycle(params: {
  applicationStatus: string;
  paymentStatus: string;
  packageOrderId: string | null | undefined;
  packageOrderPaymentStatus?: string | null;
  packageOrderFulfillmentStatus?: string | null;
  hasDeliveryProof: boolean;
}): { allowed: boolean; reason?: string } {
  const appStatus = String(params.applicationStatus || '').toUpperCase();
  const payStatus = String(params.paymentStatus || '').toUpperCase();

  if (appStatus === 'EXPIRED') {
    return {
      allowed: false,
      reason: 'Pengajuan DGOINKS HUB sudah melewati batas pembayaran 30 hari (EXPIRED) dan tidak dapat diaktifkan.',
    };
  }
  if (appStatus === 'REJECTED' || appStatus === 'CANCELLED') {
    return {
      allowed: false,
      reason: `Pengajuan berstatus ${appStatus} tidak dapat diaktifkan.`,
    };
  }
  if (payStatus !== 'PAID') {
    return {
      allowed: false,
      reason: 'Pembayaran paket DGOINKS HUB PARTNER Rp500.000 wajib terverifikasi lunas di server sebelum aktivasi.',
    };
  }
  if (!params.packageOrderId) {
    return {
      allowed: false,
      reason: 'Pesanan paket awal DGOINKS HUB PARTNER (Rp500.000) belum dibuat.',
    };
  }
  if (appStatus !== 'PRODUCT_DELIVERED') {
    return {
      allowed: false,
      reason: `Mitra DGOINKS HUB hanya dapat diaktifkan setelah produk paket awal berstatus PRODUCT_DELIVERED (saat ini: ${appStatus}).`,
    };
  }
  if (!params.hasDeliveryProof) {
    return {
      allowed: false,
      reason: 'Bukti serah terima atau pengiriman paket DGOINKS HUB Rp500.000 wajib dicatat sebelum aktivasi.',
    };
  }
  return { allowed: true };
}

export function validateHubApplicationSubmissionInput(input: {
  applicantName: string;
  companyOrStoreName: string;
  phoneWhatsapp: string;
  cityProvince: string;
  streetAddress: string;
  serviceArea: string;
  storageReadiness: string;
  operatingHours: string;
  operationalCommitment: boolean;
  businessSummary: string;
}): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (input.applicantName.trim().length < 2) {
    errors.applicantName = 'Nama calon mitra wajib diisi.';
  }
  if (input.companyOrStoreName.trim().length < 2) {
    errors.companyOrStoreName = 'Nama lokasi / calon DGOINKS Hub wajib diisi.';
  }
  if (input.phoneWhatsapp.trim().length < 8) {
    errors.phoneWhatsapp = 'Nomor telepon / WhatsApp operasional wajib diisi valid.';
  }
  if (input.cityProvince.trim().length < 2) {
    errors.cityProvince = 'Kota / Provinsi wilayah operasional wajib diisi.';
  }
  if (input.streetAddress.trim().length < 6) {
    errors.streetAddress = 'Alamat lokasi Hub wajib diisi lengkap.';
  }
  if (input.serviceArea.trim().length < 3) {
    errors.serviceArea = 'Wilayah operasional / area layanan wajib diisi.';
  }
  if (input.storageReadiness.trim().length < 5) {
    errors.storageReadiness = 'Kesiapan tempat dan penyimpanan stok wajib dijelaskan.';
  }
  if (input.operatingHours.trim().length < 4) {
    errors.operatingHours = 'Jam pelayanan operasional Hub wajib diisi.';
  }
  if (!input.operationalCommitment) {
    errors.operationalCommitment =
      'Pernyataan kesanggupan menjalankan operasional DGOINKS Hub wajib disetujui.';
  }
  if (input.businessSummary.trim().length < 10) {
    errors.businessSummary = 'Ringkasan kesiapan operasional Hub minimal 10 karakter.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function formatHubApplicationLifecycleStatus(
  status: string | null | undefined,
  lang: 'id' | 'en' = 'id'
): string {
  const s = String(status ?? 'SUBMITTED').toUpperCase();
  if (lang === 'en') {
    const enMap: Record<string, string> = {
      DRAFT: 'Draft',
      SUBMITTED: 'Submitted',
      UNDER_REVIEW: 'Under Review',
      REVISION_REQUIRED: 'Revision Required',
      APPROVED_PENDING_PAYMENT: 'Approved — Pending Rp500.000 Payment',
      PAYMENT_VERIFIED: 'Payment Verified (Rp500.000)',
      PRODUCT_PREPARATION: 'Initial Package in Preparation',
      PRODUCT_DELIVERED: 'Initial Package Delivered',
      ACTIVE: 'Active DGOINKS Hub',
      APPROVED: 'Approved',
      EXPIRED: 'Payment Window Expired (30 Days)',
      REJECTED: 'Rejected',
      CANCELLED: 'Cancelled',
    };
    return enMap[s] ?? s;
  }
  const idMap: Record<string, string> = {
    DRAFT: 'Draf',
    SUBMITTED: 'Diajukan (Menunggu Verifikasi Awal)',
    UNDER_REVIEW: 'Sedang Ditinjau Admin',
    REVISION_REQUIRED: 'Perlu Revisi',
    APPROVED_PENDING_PAYMENT: 'Disetujui — Menunggu Pembayaran Rp500.000',
    PAYMENT_VERIFIED: 'Pembayaran Rp500.000 Terverifikasi',
    PRODUCT_PREPARATION: 'Paket Produk Awal Diproses',
    PRODUCT_DELIVERED: 'Paket Produk Awal Diterima / Dikirim',
    ACTIVE: 'Mitra DGOINKS HUB Aktif',
    APPROVED: 'Disetujui',
    EXPIRED: 'Kedaluwarsa (Batas 30 Hari Terlewati)',
    REJECTED: 'Ditolak',
    CANCELLED: 'Dibatalkan',
  };
  return idMap[s] ?? s;
}
