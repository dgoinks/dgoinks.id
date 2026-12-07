export const HUB_OPERATIONAL_STATUSES = [
  'CUSTOMER',
  'APPLICATION_SUBMITTED',
  'UNDER_REVIEW',
  'REVISION_REQUIRED',
  'APPROVED',
  'ACTIVE',
  'SUSPENDED',
  'TERMINATED',
] as const;

export type HubOperationalStatus = (typeof HUB_OPERATIONAL_STATUSES)[number];

export const HUB_MENU_KEYS = [
  'dashboard',
  'hub_profile',
  'member_card',
  'catalog',
  'stock_procurement',
  'purchase_order_history',
  'goods_receiving',
  'inventory',
  'stock_movements',
  'stock_opname',
  'incoming_orders',
  'pickup_point',
  'delivery_orders',
  'pos',
  'transactions',
  'customers',
  'reports',
  'notifications',
  'help_center',
] as const;

export type HubMenuKey = (typeof HUB_MENU_KEYS)[number];

export type HubMenuPermissions = Record<HubMenuKey, boolean>;

export interface HubMenuDefinition {
  key: HubMenuKey;
  labelId: string;
  labelEn: string;
  group: 'overview' | 'warehouse' | 'fulfillment' | 'relations';
  descriptionId: string;
}

export const HUB_MENU_DEFINITIONS: HubMenuDefinition[] = [
  {
    key: 'dashboard',
    labelId: 'Dashboard',
    labelEn: 'Dashboard',
    group: 'overview',
    descriptionId: 'Ringkasan KPI operasional Hub, alert stok rendah, dan antrean prioritas.',
  },
  {
    key: 'hub_profile',
    labelId: 'Profil Hub',
    labelEn: 'Hub Profile',
    group: 'overview',
    descriptionId: 'Identitas resmi Hub, alamat, jam operasional, cakupan area, dan tarif kirim.',
  },
  {
    key: 'member_card',
    labelId: 'Kartu Identitas Hub',
    labelEn: 'Hub Identity Card',
    group: 'overview',
    descriptionId: 'Kartu identitas resmi DGOINKS Hub PT AINK JAYA SEJAHTERA dan verifikasi QR.',
  },
  {
    key: 'catalog',
    labelId: 'Katalog Produk',
    labelEn: 'Product Catalog',
    group: 'warehouse',
    descriptionId: 'Katalog resmi perusahaan dengan harga beli Hub, harga Member/Eceran, dan stok.',
  },
  {
    key: 'stock_procurement',
    labelId: 'Pengadaan Stok',
    labelEn: 'Stock Procurement',
    group: 'warehouse',
    descriptionId: 'Pemesanan stok langsung ke Perusahaan Pusat (PT AINK JAYA SEJAHTERA).',
  },
  {
    key: 'purchase_order_history',
    labelId: 'Riwayat Purchase Order',
    labelEn: 'Purchase Order History',
    group: 'warehouse',
    descriptionId: 'Pelacakan status 15 tahap PO pengadaan stok Pusat, edit draft/revisi, dan resi.',
  },
  {
    key: 'goods_receiving',
    labelId: 'Penerimaan Barang',
    labelEn: 'Goods Receiving',
    group: 'warehouse',
    descriptionId: 'Konfirmasi GRN dari pengiriman Pusat lengkap dengan batch, expiry, dan selisih.',
  },
  {
    key: 'inventory',
    labelId: 'Inventaris Hub',
    labelEn: 'Hub Inventory',
    group: 'warehouse',
    descriptionId: 'Stok tersedia, cadangan, rusak/karantina, batas minimum, dan koreksi admin.',
  },
  {
    key: 'stock_movements',
    labelId: 'Stock Movement',
    labelEn: 'Stock Movements',
    group: 'warehouse',
    descriptionId: 'Buku besar mutasi stok masuk, reservasi checkout, pengantaran, POS, dan retur.',
  },
  {
    key: 'stock_opname',
    labelId: 'Stock Opname',
    labelEn: 'Stock Opname',
    group: 'warehouse',
    descriptionId: 'Audit fisik stok Hub terhadap saldo sistem dan pengajuan koreksi ke Admin.',
  },
  {
    key: 'incoming_orders',
    labelId: 'Pesanan Pelanggan',
    labelEn: 'Customer Orders',
    group: 'fulfillment',
    descriptionId: 'Antrean pesanan pelanggan Member & Guest yang memilih pemenuhan dari Hub ini.',
  },
  {
    key: 'pickup_point',
    labelId: 'Pickup Management',
    labelEn: 'Pickup Management',
    group: 'fulfillment',
    descriptionId: 'Penyiapan pesanan ambil di Hub, Kode Pickup PKP unik, QR, dan serah terima.',
  },
  {
    key: 'delivery_orders',
    labelId: 'Delivery Management',
    labelEn: 'Delivery Management',
    group: 'fulfillment',
    descriptionId: 'Pengelolaan pengemasan, input kurir/resi, dan pengantaran pesanan dari Hub.',
  },
  {
    key: 'pos',
    labelId: 'POS / Penjualan Langsung',
    labelEn: 'Hub POS / Direct Sale',
    group: 'fulfillment',
    descriptionId: 'Kasir penjualan langsung Hub dengan lookup Member, barcode, dan struk resmi.',
  },
  {
    key: 'transactions',
    labelId: 'Riwayat Transaksi',
    labelEn: 'Transaction History',
    group: 'fulfillment',
    descriptionId: 'Arsip transaksi POS, Pickup, Pengiriman Hub, dan pembelian stok resmi.',
  },
  {
    key: 'customers',
    labelId: 'Pelanggan',
    labelEn: 'Customers',
    group: 'relations',
    descriptionId: 'Daftar pelanggan Member & Guest serta reseller yang dilayani oleh Hub ini.',
  },
  {
    key: 'reports',
    labelId: 'Laporan',
    labelEn: 'Reports',
    group: 'relations',
    descriptionId: 'Laporan penjualan, pembelian stok ke Pusat, biaya operasional, dan stok.',
  },
  {
    key: 'notifications',
    labelId: 'Notifikasi',
    labelEn: 'Notifications',
    group: 'relations',
    descriptionId: 'Pemberitahuan pesanan masuk, PO pengadaan, stok rendah, dan pengiriman.',
  },
  {
    key: 'help_center',
    labelId: 'Bantuan',
    labelEn: 'Help Center',
    group: 'relations',
    descriptionId: 'Panduan SOP operasional Hub, kontak pusat, dan pelatihan bila diaktifkan.',
  },
];

export function buildDefaultHubPermissions(overrides?: Partial<HubMenuPermissions>): HubMenuPermissions {
  const base: HubMenuPermissions = {
    dashboard: true,
    hub_profile: true,
    member_card: true,
    catalog: true,
    stock_procurement: true,
    purchase_order_history: true,
    goods_receiving: true,
    inventory: true,
    stock_movements: true,
    stock_opname: true,
    incoming_orders: true,
    pickup_point: true,
    delivery_orders: true,
    pos: true,
    transactions: true,
    customers: true,
    reports: true,
    notifications: true,
    help_center: true,
  };
  if (!overrides) return base;
  for (const key of HUB_MENU_KEYS) {
    if (typeof overrides[key] === 'boolean') {
      base[key] = overrides[key]!;
    }
  }
  return base;
}

export function parseHubPermissions(rawJson: string | null | undefined): HubMenuPermissions {
  if (!rawJson) return buildDefaultHubPermissions();
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const normalized: Partial<HubMenuPermissions> = {};
    for (const key of HUB_MENU_KEYS) {
      if (typeof parsed[key] === 'boolean') {
        normalized[key] = parsed[key] as boolean;
      }
    }
    if (normalized.delivery_orders === undefined) {
      if (typeof parsed.shipping === 'boolean') normalized.delivery_orders = parsed.shipping;
      else if (typeof parsed.dropship_orders === 'boolean') {
        normalized.delivery_orders = parsed.dropship_orders;
      }
    }
    return buildDefaultHubPermissions(normalized);
  } catch {
    return buildDefaultHubPermissions();
  }
}

export function isHubMenuAllowed(
  permissions: HubMenuPermissions | null | undefined,
  menuKey: HubMenuKey
): boolean {
  if (!permissions) return true;
  return permissions[menuKey] !== false;
}

export function canHubOperate(
  operationalStatus: string | null | undefined,
  verificationStatus: string | null | undefined
): boolean {
  return operationalStatus === 'ACTIVE' && verificationStatus === 'approved';
}

export function canHubSaveSetup(operationalStatus: string | null | undefined): boolean {
  return operationalStatus === 'APPROVED' || operationalStatus === 'ACTIVE';
}

export function resolveHubOperationalLifecycle(params: {
  partnerTier?: string | null;
  verificationStatus?: string | null;
  hubOperationalStatus?: string | null;
  applicationStatus?: string | null;
}): HubOperationalStatus {
  const op = String(params.hubOperationalStatus ?? '').toUpperCase();
  if (
    op === 'ACTIVE' ||
    op === 'APPROVED' ||
    op === 'SUSPENDED' ||
    op === 'TERMINATED'
  ) {
    return op as HubOperationalStatus;
  }

  if (params.partnerTier === 'dgoinks_hub') {
    if (params.verificationStatus === 'suspended') return 'SUSPENDED';
    if (params.verificationStatus === 'terminated') return 'TERMINATED';
    if (params.verificationStatus === 'approved') return 'APPROVED';
  }

  const app = String(params.applicationStatus ?? '').toLowerCase();
  if (app === 'under_review') return 'UNDER_REVIEW';
  if (app === 'revision_required') return 'REVISION_REQUIRED';
  if (app === 'application_submitted' || app === 'pending_review') return 'APPLICATION_SUBMITTED';
  if (app === 'approved') return 'APPROVED';
  if (app === 'suspended') return 'SUSPENDED';
  if (app === 'terminated') return 'TERMINATED';

  return 'CUSTOMER';
}

export function formatHubOperationalStatusLabel(
  status: HubOperationalStatus | string,
  lang: 'id' | 'en' = 'id'
): string {
  const normalized = String(status).toUpperCase();
  if (lang === 'en') {
    switch (normalized) {
      case 'CUSTOMER':
        return 'Customer';
      case 'APPLICATION_SUBMITTED':
        return 'Application Submitted';
      case 'UNDER_REVIEW':
        return 'Under Review';
      case 'REVISION_REQUIRED':
        return 'Revision Required';
      case 'APPROVED':
        return 'Approved (Setup Required)';
      case 'ACTIVE':
        return 'Active';
      case 'SUSPENDED':
        return 'Suspended';
      case 'TERMINATED':
        return 'Terminated';
      default:
        return normalized;
    }
  }
  switch (normalized) {
    case 'CUSTOMER':
      return 'Pelanggan';
    case 'APPLICATION_SUBMITTED':
      return 'Pengajuan Diterima';
    case 'UNDER_REVIEW':
      return 'Sedang Ditinjau';
    case 'REVISION_REQUIRED':
      return 'Perlu Revisi';
    case 'APPROVED':
      return 'Disetujui (Menunggu Aktivasi Admin)';
    case 'ACTIVE':
      return 'Aktif Beroperasi';
    case 'SUSPENDED':
      return 'Dinonaktifkan Sementara';
    case 'TERMINATED':
      return 'Dihentikan';
    default:
      return normalized;
  }
}

export interface HubApplicationValidationInput {
  ownerName: string;
  hubName: string;
  streetAddress: string;
  cityProvince: string;
  district: string;
  operationalPhone: string;
  email: string;
  storageCapacityNote: string;
  operatingHours: string;
  businessSummary: string;
  documentReferences: string[];
  acceptTerms: boolean;
}

export function validateHubApplicationInput(input: HubApplicationValidationInput): {
  valid: boolean;
  errors: Partial<Record<keyof HubApplicationValidationInput, string>>;
} {
  const errors: Partial<Record<keyof HubApplicationValidationInput, string>> = {};
  if (input.ownerName.trim().length < 2) {
    errors.ownerName = 'Nama pemilik atau penanggung jawab Hub wajib diisi (minimal 2 karakter).';
  }
  if (input.hubName.trim().length < 3) {
    errors.hubName = 'Nama DGOINKS Hub wajib diisi (minimal 3 karakter).';
  }
  if (input.streetAddress.trim().length < 8) {
    errors.streetAddress = 'Alamat lokasi lengkap DGOINKS Hub wajib diisi.';
  }
  if (input.cityProvince.trim().length < 3) {
    errors.cityProvince = 'Kota / Provinsi wajib diisi.';
  }
  if (input.district.trim().length < 2) {
    errors.district = 'Kecamatan / Area wajib diisi.';
  }
  const phoneDigits = input.operationalPhone.replace(/[^0-9]/g, '');
  if (phoneDigits.length < 9 || phoneDigits.length > 16) {
    errors.operationalPhone = 'Nomor telepon dan kontak operasional harus valid (9–16 digit).';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Alamat email kontak Hub tidak valid.';
  }
  if (input.storageCapacityNote.trim().length < 5) {
    errors.storageCapacityNote = 'Informasi kesiapan ruang penyimpanan mini warehouse wajib diisi.';
  }
  if (input.operatingHours.trim().length < 4) {
    errors.operatingHours = 'Jam operasional Hub wajib diisi.';
  }
  if (input.businessSummary.trim().length < 15) {
    errors.businessSummary = 'Ringkasan kesiapan operasional Hub minimal 15 karakter.';
  }
  if (!Array.isArray(input.documentReferences) || input.documentReferences.filter((d) => d.trim().length >= 3).length === 0) {
    errors.documentReferences = 'Unggah atau lampirkan minimal 1 dokumen pendukung resmi sesuai kebijakan perusahaan.';
  }
  if (input.acceptTerms !== true) {
    errors.acceptTerms = 'Anda harus menyetujui syarat dan ketentuan operasional DGOINKS Hub.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface HubOperationalSetupInput {
  streetAddress: string;
  district: string;
  cityProvince: string;
  postalCode?: string;
  operationalPhone: string;
  serviceArea: string;
  operatingHours: string;
  storageCapacityNote: string;
  isPublicListed: boolean;
}

export function validateHubOperationalSetup(input: HubOperationalSetupInput): {
  valid: boolean;
  message?: string;
} {
  if (input.streetAddress.trim().length < 6) {
    return { valid: false, message: 'Alamat operasional lengkap wajib diisi.' };
  }
  if (input.operationalPhone.replace(/[^0-9]/g, '').length < 9) {
    return { valid: false, message: 'Nomor telepon operasional wajib valid.' };
  }
  if (input.serviceArea.trim().length < 3) {
    return { valid: false, message: 'Wilayah cakupan layanan Hub wajib diisi.' };
  }
  if (input.operatingHours.trim().length < 4) {
    return { valid: false, message: 'Jam layanan Hub wajib diisi.' };
  }
  return { valid: true };
}

export const HUB_DROPSHIP_STATUSES = [
  'NEW_ORDER',
  'RESERVED',
  'PROCESSING',
  'PACKING',
  'READY_TO_SHIP',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'EXCEPTION',
] as const;

export type HubDropshipStatus = (typeof HUB_DROPSHIP_STATUSES)[number];

export function mapOrderStatusToHubDropshipStatus(
  orderStatus: string,
  fulfillmentStatus?: string | null
): HubDropshipStatus {
  const f = String(fulfillmentStatus ?? '').toUpperCase();
  if (
    f === 'NEW_ORDER' ||
    f === 'RESERVED' ||
    f === 'PROCESSING' ||
    f === 'PACKING' ||
    f === 'READY_TO_SHIP' ||
    f === 'SHIPPED' ||
    f === 'DELIVERED' ||
    f === 'CANCELLED' ||
    f === 'EXCEPTION'
  ) {
    return f as HubDropshipStatus;
  }
  switch (orderStatus) {
    case 'pending_payment':
      return 'NEW_ORDER';
    case 'confirmed':
      return 'RESERVED';
    case 'processing':
      return 'PROCESSING';
    case 'packed':
      return 'PACKING';
    case 'shipped':
      return 'SHIPPED';
    case 'completed':
      return 'DELIVERED';
    case 'cancelled':
      return 'CANCELLED';
    default:
      return 'NEW_ORDER';
  }
}

export function mapHubDropshipStatusToOrderStatus(status: HubDropshipStatus): string {
  switch (status) {
    case 'NEW_ORDER':
      return 'pending_payment';
    case 'RESERVED':
      return 'confirmed';
    case 'PROCESSING':
      return 'processing';
    case 'PACKING':
    case 'READY_TO_SHIP':
      return 'packed';
    case 'SHIPPED':
      return 'shipped';
    case 'DELIVERED':
      return 'completed';
    case 'CANCELLED':
      return 'cancelled';
    case 'EXCEPTION':
      return 'processing';
  }
}

export function getAllowedNextHubDropshipStatuses(current: HubDropshipStatus): HubDropshipStatus[] {
  switch (current) {
    case 'NEW_ORDER':
      return ['RESERVED', 'PROCESSING', 'CANCELLED', 'EXCEPTION'];
    case 'RESERVED':
      return ['PROCESSING', 'PACKING', 'CANCELLED', 'EXCEPTION'];
    case 'PROCESSING':
      return ['PACKING', 'READY_TO_SHIP', 'CANCELLED', 'EXCEPTION'];
    case 'PACKING':
      return ['READY_TO_SHIP', 'SHIPPED', 'CANCELLED', 'EXCEPTION'];
    case 'READY_TO_SHIP':
      return ['SHIPPED', 'CANCELLED', 'EXCEPTION'];
    case 'SHIPPED':
      return ['DELIVERED', 'EXCEPTION'];
    case 'EXCEPTION':
      return ['PROCESSING', 'PACKING', 'READY_TO_SHIP', 'CANCELLED'];
    case 'DELIVERED':
    case 'CANCELLED':
      return [];
  }
}

export function canTransitionHubDropshipStatus(
  fromStatus: HubDropshipStatus,
  toStatus: HubDropshipStatus
): boolean {
  if (fromStatus === toStatus) return true;
  return getAllowedNextHubDropshipStatuses(fromStatus).includes(toStatus);
}

export function canDispatchDropshipOrder(params: {
  nextStatus: HubDropshipStatus;
  paymentStatus: string | null | undefined;
}): { allowed: boolean; reason?: string } {
  const dispatchStatuses: HubDropshipStatus[] = ['READY_TO_SHIP', 'SHIPPED', 'DELIVERED'];
  if (!dispatchStatuses.includes(params.nextStatus)) {
    return { allowed: true };
  }
  const normalizedPayment = String(params.paymentStatus ?? '').toLowerCase();
  if (normalizedPayment !== 'paid') {
    return {
      allowed: false,
      reason:
        'Pembayaran pesanan Dropship harus terverifikasi PAID sebelum pesanan dapat disiapkan atau dikirim oleh Hub.',
    };
  }
  return { allowed: true };
}

export function redactResellerPrivateFinancials<
  T extends {
    estimatedGrossProfit?: number | null;
    resellerSellingMargin?: number | null;
    resellerWalletBalance?: number | null;
  },
>(record: T): Omit<T, 'estimatedGrossProfit' | 'resellerSellingMargin' | 'resellerWalletBalance'> {
  const clone = { ...record };
  delete clone.estimatedGrossProfit;
  delete clone.resellerSellingMargin;
  delete clone.resellerWalletBalance;
  return clone;
}

export const HUB_PICKUP_STATUSES = [
  'ALLOCATED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'PICKED_UP',
  'CANCELLED',
] as const;

export type HubPickupStatus = (typeof HUB_PICKUP_STATUSES)[number];

export function formatHubPickupCode(randomHex: string): string {
  const cleaned = randomHex.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
  return `PKP-${cleaned || '00000000'}`;
}

export function buildHubPickupQrPayload(params: {
  pickupCode: string;
  orderNumber: string;
  hubCode: string;
}): string {
  return JSON.stringify({
    type: 'DGOINKS_HUB_PICKUP',
    pickupCode: params.pickupCode,
    orderNumber: params.orderNumber,
    hubCode: params.hubCode,
  });
}

export function canTransitionHubPickupStatus(
  fromStatus: HubPickupStatus,
  toStatus: HubPickupStatus
): boolean {
  if (fromStatus === toStatus) return true;
  switch (fromStatus) {
    case 'ALLOCATED':
      return ['PREPARING', 'READY_FOR_PICKUP', 'CANCELLED'].includes(toStatus);
    case 'PREPARING':
      return ['READY_FOR_PICKUP', 'CANCELLED'].includes(toStatus);
    case 'READY_FOR_PICKUP':
      return ['PICKED_UP', 'CANCELLED'].includes(toStatus);
    case 'PICKED_UP':
    case 'CANCELLED':
      return false;
  }
}

export interface GoodsReceiptLineCalcResult {
  valid: boolean;
  error?: string;
  quantityExpected: number;
  quantityReceivedGood: number;
  quantityDamaged: number;
  quantityReceivedTotal: number;
  discrepancyQty: number;
  hasDiscrepancy: boolean;
  discrepancyKind: 'none' | 'shortage' | 'overage' | 'damaged' | 'mixed';
  sellableDelta: number;
  unsellableDelta: number;
}

export function computeGoodsReceiptLine(input: {
  quantityExpected: number;
  quantityReceivedGood: number;
  quantityDamaged: number;
}): GoodsReceiptLineCalcResult {
  const expected = Math.floor(Number(input.quantityExpected));
  const good = Math.floor(Number(input.quantityReceivedGood));
  const damaged = Math.floor(Number(input.quantityDamaged));

  if (!Number.isFinite(expected) || expected < 0 || !Number.isFinite(good) || good < 0 || !Number.isFinite(damaged) || damaged < 0) {
    return {
      valid: false,
      error: 'Jumlah penerimaan barang harus berupa bilangan bulat non-negatif.',
      quantityExpected: 0,
      quantityReceivedGood: 0,
      quantityDamaged: 0,
      quantityReceivedTotal: 0,
      discrepancyQty: 0,
      hasDiscrepancy: false,
      discrepancyKind: 'none',
      sellableDelta: 0,
      unsellableDelta: 0,
    };
  }

  const totalReceived = good + damaged;
  const discrepancyQty = totalReceived - expected;
  const hasDiscrepancy = discrepancyQty !== 0 || damaged > 0;

  let discrepancyKind: GoodsReceiptLineCalcResult['discrepancyKind'] = 'none';
  if (discrepancyQty < 0 && damaged > 0) discrepancyKind = 'mixed';
  else if (discrepancyQty > 0 && damaged > 0) discrepancyKind = 'mixed';
  else if (discrepancyQty < 0) discrepancyKind = 'shortage';
  else if (discrepancyQty > 0) discrepancyKind = 'overage';
  else if (damaged > 0) discrepancyKind = 'damaged';

  return {
    valid: true,
    quantityExpected: expected,
    quantityReceivedGood: good,
    quantityDamaged: damaged,
    quantityReceivedTotal: totalReceived,
    discrepancyQty,
    hasDiscrepancy,
    discrepancyKind,
    sellableDelta: good,
    unsellableDelta: damaged,
  };
}

export function computeStockOpnameVariance(params: {
  systemAvailableQty: number;
  physicalCountedQty: number;
}): {
  valid: boolean;
  varianceQty: number;
  needsCorrectionRequest: boolean;
} {
  const sys = Math.floor(Number(params.systemAvailableQty));
  const phys = Math.floor(Number(params.physicalCountedQty));
  if (!Number.isFinite(sys) || !Number.isFinite(phys) || phys < 0) {
    return { valid: false, varianceQty: 0, needsCorrectionRequest: false };
  }
  const varianceQty = phys - sys;
  return {
    valid: true,
    varianceQty,
    needsCorrectionRequest: varianceQty !== 0,
  };
}

export interface HubPriceValidationParams {
  companyRetailPrice: number;
  authorizedTierPrice: number;
  submittedUnitPrice?: number | null;
  minAllowedPrice?: number | null;
  maxAllowedPrice?: number | null;
}

export function validateHubUnitPriceAgainstCompanyBounds(params: HubPriceValidationParams): {
  valid: boolean;
  resolvedUnitPrice: number;
  reason?: string;
} {
  const officialPrice = params.authorizedTierPrice > 0 ? params.authorizedTierPrice : params.companyRetailPrice;
  if (!Number.isFinite(officialPrice) || officialPrice <= 0) {
    return {
      valid: false,
      resolvedUnitPrice: 0,
      reason: 'Harga resmi produk belum ditetapkan oleh perusahaan.',
    };
  }

  const submitted =
    params.submittedUnitPrice != null && Number.isFinite(params.submittedUnitPrice)
      ? Math.round(params.submittedUnitPrice)
      : officialPrice;

  if (submitted !== officialPrice) {
    return {
      valid: false,
      resolvedUnitPrice: officialPrice,
      reason: `Hub tidak diizinkan mengubah harga jual di luar ketentuan harga resmi perusahaan (Rp ${officialPrice.toLocaleString('id-ID')}).`,
    };
  }

  if (params.minAllowedPrice != null && submitted < params.minAllowedPrice) {
    return {
      valid: false,
      resolvedUnitPrice: officialPrice,
      reason: `Harga di bawah batas minimum resmi perusahaan (Rp ${params.minAllowedPrice.toLocaleString('id-ID')}).`,
    };
  }

  if (params.maxAllowedPrice != null && submitted > params.maxAllowedPrice) {
    return {
      valid: false,
      resolvedUnitPrice: officialPrice,
      reason: `Harga melebihi batas HET / maksimum perusahaan (Rp ${params.maxAllowedPrice.toLocaleString('id-ID')}).`,
    };
  }

  return {
    valid: true,
    resolvedUnitPrice: officialPrice,
  };
}

export type HubPosBuyerType =
  | 'guest_customer'
  | 'registered_customer'
  | 'reseller'
  | 'partner_hub';

export type HubPosFulfillmentKind =
  | 'direct_sale'
  | 'reseller_stock_purchase'
  | 'pickup_order'
  | 'shipping_order';

export interface HubPosValidationInput {
  buyerType: HubPosBuyerType;
  fulfillmentKind: HubPosFulfillmentKind;
  buyerName: string;
  paymentMethod: string;
  cashPaymentEnabled: boolean;
  cashAmountReceived?: number | null;
  totalAmount: number;
  itemsCount: number;
}

export function validateHubPosCheckoutInput(input: HubPosValidationInput): {
  valid: boolean;
  changeAmount: number;
  message?: string;
} {
  if (input.itemsCount <= 0) {
    return { valid: false, changeAmount: 0, message: 'Keranjang POS Hub masih kosong.' };
  }
  if (!['guest_customer', 'registered_customer', 'reseller', 'partner_hub'].includes(input.buyerType)) {
    return { valid: false, changeAmount: 0, message: 'Tipe pembeli POS tidak valid.' };
  }
  if (
    !['direct_sale', 'reseller_stock_purchase', 'pickup_order', 'shipping_order'].includes(
      input.fulfillmentKind
    )
  ) {
    return { valid: false, changeAmount: 0, message: 'Kategori transaksi POS tidak valid.' };
  }
  if (input.buyerType !== 'guest_customer' && input.buyerName.trim().length < 2) {
    return {
      valid: false,
      changeAmount: 0,
      message: 'Nama pembeli atau mitra wajib terisi untuk akun terdaftar.',
    };
  }
  if (input.paymentMethod === 'cash') {
    if (!input.cashPaymentEnabled) {
      return {
        valid: false,
        changeAmount: 0,
        message: 'Pembayaran tunai belum diaktifkan oleh Admin untuk Hub ini.',
      };
    }
    const received = Math.round(Number(input.cashAmountReceived ?? 0));
    if (!Number.isFinite(received) || received < input.totalAmount) {
      return {
        valid: false,
        changeAmount: 0,
        message: 'Jumlah uang tunai diterima kurang dari total tagihan POS.',
      };
    }
    return {
      valid: true,
      changeAmount: received - input.totalAmount,
    };
  }
  return { valid: true, changeAmount: 0 };
}

export interface HubFinancialSummaryResult {
  salesTotal: number;
  posSalesTotal: number;
  resellerStockSalesTotal: number;
  onlineAndPickupSalesTotal: number;
  stockPurchaseTotal: number;
  operationalCostTotal: number;
  shippingCostTotal: number;
  grossProfitAmount: number;
  approvedCommissionTotal: number;
  cogsBasisAvailable: boolean;
}

export function computeHubOperationalReport(params: {
  posSalesTotal: number;
  resellerStockSalesTotal: number;
  onlineAndPickupSalesTotal: number;
  stockPurchaseTotal: number;
  operationalCostTotal: number;
  shippingCostTotal: number;
  verifiedCogsTotal: number | null;
  approvedCommissionTotal: number;
}): HubFinancialSummaryResult {
  const salesTotal =
    Math.max(0, Math.round(params.posSalesTotal)) +
    Math.max(0, Math.round(params.resellerStockSalesTotal)) +
    Math.max(0, Math.round(params.onlineAndPickupSalesTotal));
  const stockPurchaseTotal = Math.max(0, Math.round(params.stockPurchaseTotal));
  const operationalCostTotal = Math.max(0, Math.round(params.operationalCostTotal));
  const shippingCostTotal = Math.max(0, Math.round(params.shippingCostTotal));
  const approvedCommissionTotal = Math.max(0, Math.round(params.approvedCommissionTotal));
  const cogsBasisAvailable =
    params.verifiedCogsTotal !== null && Number.isFinite(params.verifiedCogsTotal);
  const grossProfitAmount = cogsBasisAvailable
    ? salesTotal - Math.max(0, Math.round(params.verifiedCogsTotal!))
    : 0;

  return {
    salesTotal,
    posSalesTotal: Math.max(0, Math.round(params.posSalesTotal)),
    resellerStockSalesTotal: Math.max(0, Math.round(params.resellerStockSalesTotal)),
    onlineAndPickupSalesTotal: Math.max(0, Math.round(params.onlineAndPickupSalesTotal)),
    stockPurchaseTotal,
    operationalCostTotal,
    shippingCostTotal,
    grossProfitAmount,
    approvedCommissionTotal,
    cogsBasisAvailable,
  };
}

// ---------------------------------------------------------------------------
// Direct Central-to-Hub 15-Stage Procurement & Hub Delivery Governance
// ---------------------------------------------------------------------------

export const HUB_PROCUREMENT_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'REVISION_REQUIRED',
  'APPROVED',
  'PAYMENT_PENDING',
  'PAYMENT_VERIFIED',
  'PROCESSING',
  'READY_TO_SHIP',
  'SHIPPED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
] as const;

export type HubProcurementStatus = (typeof HUB_PROCUREMENT_STATUSES)[number];

export function normalizeHubProcurementStatus(raw: string | null | undefined): HubProcurementStatus {
  const s = String(raw ?? 'SUBMITTED').trim().toUpperCase();
  if (s === 'DISPATCHED') return 'SHIPPED';
  if ((HUB_PROCUREMENT_STATUSES as readonly string[]).includes(s)) {
    return s as HubProcurementStatus;
  }
  return 'SUBMITTED';
}

export function canTransitionHubProcurementStatus(
  fromRaw: string | null | undefined,
  toRaw: string | null | undefined
): boolean {
  const from = normalizeHubProcurementStatus(fromRaw);
  const to = normalizeHubProcurementStatus(toRaw);
  if (from === to) return true;
  switch (from) {
    case 'DRAFT':
      return ['SUBMITTED', 'CANCELLED'].includes(to);
    case 'SUBMITTED':
      return [
        'UNDER_REVIEW',
        'REVISION_REQUIRED',
        'APPROVED',
        'PAYMENT_PENDING',
        'PAYMENT_VERIFIED',
        'REJECTED',
        'CANCELLED',
      ].includes(to);
    case 'UNDER_REVIEW':
      return [
        'REVISION_REQUIRED',
        'APPROVED',
        'PAYMENT_PENDING',
        'PAYMENT_VERIFIED',
        'REJECTED',
        'CANCELLED',
      ].includes(to);
    case 'REVISION_REQUIRED':
      return ['SUBMITTED', 'CANCELLED', 'REJECTED'].includes(to);
    case 'APPROVED':
      return [
        'PAYMENT_PENDING',
        'PAYMENT_VERIFIED',
        'PROCESSING',
        'READY_TO_SHIP',
        'SHIPPED',
        'REJECTED',
        'CANCELLED',
      ].includes(to);
    case 'PAYMENT_PENDING':
      return ['PAYMENT_VERIFIED', 'REJECTED', 'CANCELLED'].includes(to);
    case 'PAYMENT_VERIFIED':
      return ['PROCESSING', 'READY_TO_SHIP', 'SHIPPED', 'REJECTED', 'CANCELLED'].includes(to);
    case 'PROCESSING':
      return ['READY_TO_SHIP', 'SHIPPED', 'CANCELLED'].includes(to);
    case 'READY_TO_SHIP':
      return ['SHIPPED', 'CANCELLED'].includes(to);
    case 'SHIPPED':
      return ['PARTIALLY_RECEIVED', 'RECEIVED', 'COMPLETED'].includes(to);
    case 'PARTIALLY_RECEIVED':
      return ['RECEIVED', 'COMPLETED'].includes(to);
    case 'RECEIVED':
      return ['COMPLETED'].includes(to);
    case 'COMPLETED':
    case 'REJECTED':
    case 'CANCELLED':
      return false;
  }
}

export function validateProcurementDispatchQuantities(
  items: Array<{ id: string; productNameSnapshot: string; quantityOrdered: number; quantityShipped?: number | null }>,
  requestedDispatchMap?: Record<string, number>
): {
  valid: boolean;
  message?: string;
  lines: Array<{ id: string; dispatchQty: number }>;
} {
  const lines: Array<{ id: string; dispatchQty: number }> = [];
  for (const it of items) {
    const raw =
      requestedDispatchMap && requestedDispatchMap[it.id] !== undefined
        ? requestedDispatchMap[it.id]
        : it.quantityOrdered;
    const qty = Math.floor(Number(raw));
    if (!Number.isFinite(qty) || qty <= 0) {
      return {
        valid: false,
        message: `Jumlah kirim untuk "${it.productNameSnapshot}" harus lebih dari 0.`,
        lines: [],
      };
    }
    if (qty > it.quantityOrdered) {
      return {
        valid: false,
        message: `Jumlah kirim (${qty}) untuk "${it.productNameSnapshot}" tidak boleh melebihi jumlah dipesan (${it.quantityOrdered}).`,
        lines: [],
      };
    }
    lines.push({ id: it.id, dispatchQty: qty });
  }
  return { valid: true, lines };
}

export type HubDeliveryTariffMode = 'unconfigured' | 'free' | 'flat';

export function parseHubDeliveryCoverageAreas(rawJson: string | null | undefined, fallbackArea?: string | null): string[] {
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.map((v) => String(v ?? '').trim()).filter(Boolean);
        if (cleaned.length > 0) return cleaned;
      }
    } catch {
      // ignore invalid JSON
    }
  }
  if (fallbackArea && fallbackArea.trim()) {
    return fallbackArea
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function resolveHubDeliveryTariff(params: {
  deliveryEnabled: boolean;
  tariffMode: string | null | undefined;
  flatFeeAmount: number | null | undefined;
  coverageAreas: string[];
  customerCity?: string | null;
  customerDistrict?: string | null;
  customerProvince?: string | null;
}): {
  allowed: boolean;
  mode: HubDeliveryTariffMode;
  shippingFeeAmount: number;
  coverageMatched: boolean;
  reason?: string;
} {
  const rawMode = String(params.tariffMode ?? 'unconfigured').toLowerCase();
  const mode: HubDeliveryTariffMode =
    rawMode === 'free' || rawMode === 'flat' ? rawMode : 'unconfigured';

  if (!params.deliveryEnabled) {
    return {
      allowed: false,
      mode,
      shippingFeeAmount: 0,
      coverageMatched: false,
      reason: 'Layanan pengiriman dari Hub ini sedang dinonaktifkan oleh Administrator.',
    };
  }

  let coverageMatched = true;
  if (params.coverageAreas.length > 0 && (params.customerCity || params.customerDistrict || params.customerProvince)) {
    const haystack = [params.customerDistrict, params.customerCity, params.customerProvince]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    coverageMatched = params.coverageAreas.some((area) => {
      const needle = area.trim().toLowerCase();
      if (!needle) return false;
      const tokens = needle.split(/[\s&-]+/).filter((t) => t.length >= 3);
      return haystack.includes(needle) || tokens.some((t) => haystack.includes(t));
    });
    if (!coverageMatched) {
      return {
        allowed: false,
        mode,
        shippingFeeAmount: 0,
        coverageMatched: false,
        reason: `Alamat tujuan belum masuk area jangkauan pengiriman Hub (${params.coverageAreas.join(', ')}). Silakan pilih Hub lain atau metode Ambil di Hub.`,
      };
    }
  }

  if (mode === 'unconfigured') {
    return {
      allowed: false,
      mode,
      shippingFeeAmount: 0,
      coverageMatched,
      reason: 'Tarif pengiriman untuk Hub ini belum ditetapkan Administrator. Silakan pilih Ambil di Hub (Pickup) atau Hub lain yang memiliki tarif pengiriman.',
    };
  }

  if (mode === 'free') {
    return {
      allowed: true,
      mode,
      shippingFeeAmount: 0,
      coverageMatched,
    };
  }

  const fee = Math.round(Number(params.flatFeeAmount ?? -1));
  if (!Number.isFinite(fee) || fee < 0) {
    return {
      allowed: false,
      mode: 'unconfigured',
      shippingFeeAmount: 0,
      coverageMatched,
      reason: 'Tarif flat pengiriman Hub tidak valid. Hubungi Administrator.',
    };
  }

  return {
    allowed: true,
    mode: 'flat',
    shippingFeeAmount: fee,
    coverageMatched,
  };
}

