import type { PartnershipTierCode, RoleCode } from './ecosystem';

export const AFFILIATE_RESELLER_REGISTRATION_FEE_IDR = 50000;
export const AFFILIATE_RESELLER_AGREEMENT_VERSION = '2026.1';

export const ACTIVE_PARTNERSHIP_TIERS = [
  'reseller',
  'dgoinks_hub',
  'supplier',
] as const;

export type ActivePartnershipTierCode = (typeof ACTIVE_PARTNERSHIP_TIERS)[number];

export const APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'REVISION_REQUIRED',
  'APPROVED_PENDING_PAYMENT',
  'PAYMENT_VERIFIED',
  'PRODUCT_PREPARATION',
  'PRODUCT_DELIVERED',
  'ACTIVE',
  'APPROVED',
  'EXPIRED',
  'REJECTED',
  'CANCELLED',
] as const;
export type UnifiedApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'NOT_REQUIRED',
  'UNPAID',
  'PENDING',
  'PAID',
  'FAILED',
  'REFUNDED',
] as const;
export type UnifiedPaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ACTIVATION_STATUSES = [
  'INACTIVE',
  'PENDING_ACTIVATION',
  'ACTIVE',
  'SUSPENDED',
  'REVOKED',
] as const;
export type UnifiedActivationStatus = (typeof ACTIVATION_STATUSES)[number];

export type AffiliateResellerMenuKey =
  | 'overview'
  | 'profile'
  | 'digital_card'
  | 'affiliate_links'
  | 'product_catalog'
  | 'product_links'
  | 'qr_promotion'
  | 'click_statistics'
  | 'referral_orders'
  | 'attributed_sales'
  | 'commission'
  | 'payout_history'
  | 'promotional_materials'
  | 'notifications'
  | 'help';

export interface AffiliateResellerMenuDef {
  key: AffiliateResellerMenuKey;
  labelEn: string;
  labelId: string;
}

export const AFFILIATE_RESELLER_SIDEBAR_MENUS: AffiliateResellerMenuDef[] = [
  { key: 'overview', labelEn: 'Overview', labelId: 'Ringkasan' },
  { key: 'profile', labelEn: 'Profile', labelId: 'Profil' },
  { key: 'digital_card', labelEn: 'Digital Member Card', labelId: 'Kartu Member Digital' },
  { key: 'affiliate_links', labelEn: 'Affiliate Links', labelId: 'Link Afiliasi' },
  { key: 'product_catalog', labelEn: 'Product Catalog', labelId: 'Katalog Produk' },
  { key: 'product_links', labelEn: 'Product Links', labelId: 'Link Produk' },
  { key: 'qr_promotion', labelEn: 'QR Promotion', labelId: 'Promosi QR' },
  { key: 'click_statistics', labelEn: 'Click Statistics', labelId: 'Statistik Klik' },
  { key: 'referral_orders', labelEn: 'Referral Orders', labelId: 'Pesanan Referral' },
  { key: 'attributed_sales', labelEn: 'Attributed Sales', labelId: 'Penjualan Teratribusi' },
  { key: 'commission', labelEn: 'Commission', labelId: 'Komisi' },
  { key: 'payout_history', labelEn: 'Payout History', labelId: 'Riwayat Pencairan' },
  { key: 'promotional_materials', labelEn: 'Promotional Materials', labelId: 'Materi Promosi' },
  { key: 'notifications', labelEn: 'Notifications', labelId: 'Notifikasi' },
  { key: 'help', labelEn: 'Help', labelId: 'Bantuan' },
];

export type AdminPartnershipSubmenuId =
  | 'pm_all'
  | 'pm_resellers'
  | 'pm_hubs'
  | 'pm_distributors'
  | 'pm_suppliers'
  | 'pm_pending'
  | 'pm_revisions'
  | 'pm_approved'
  | 'pm_rejected'
  | 'pm_payments'
  | 'pm_activation'
  | 'pm_history'
  | 'pm_audit_logs';

export interface AdminPartnershipSubmenuDef {
  id: AdminPartnershipSubmenuId;
  labelEn: string;
  labelId: string;
}

export const ADMIN_PARTNERSHIP_SUBMENUS: AdminPartnershipSubmenuDef[] = [
  { id: 'pm_all', labelEn: 'All Applications', labelId: 'Semua Pengajuan' },
  { id: 'pm_resellers', labelEn: 'Affiliate Reseller Applications', labelId: 'Pengajuan Affiliate Reseller' },
  { id: 'pm_hubs', labelEn: 'Hub Applications', labelId: 'Pengajuan DGOINKS Hub' },
  { id: 'pm_distributors', labelEn: 'Legacy Distributors (Archive)', labelId: 'Arsip Distributor (Nonaktif)' },
  { id: 'pm_suppliers', labelEn: 'Supplier Applications', labelId: 'Pengajuan Supplier' },
  { id: 'pm_pending', labelEn: 'Pending Review', labelId: 'Menunggu Tinjauan' },
  { id: 'pm_revisions', labelEn: 'Revision Requests', labelId: 'Permintaan Revisi' },
  { id: 'pm_approved', labelEn: 'Approved Applications', labelId: 'Pengajuan Disetujui' },
  { id: 'pm_rejected', labelEn: 'Rejected Applications', labelId: 'Pengajuan Ditolak' },
  { id: 'pm_payments', labelEn: 'Payment Verification', labelId: 'Verifikasi Pembayaran' },
  { id: 'pm_activation', labelEn: 'Partner Activation', labelId: 'Aktivasi Mitra' },
  { id: 'pm_history', labelEn: 'Partner History', labelId: 'Riwayat Mitra' },
  { id: 'pm_audit_logs', labelEn: 'Audit Logs', labelId: 'Log Audit' },
];

export interface UnifiedPartnerTierRule {
  code: ActivePartnershipTierCode;
  registrationFeeIdr: number;
  requiresFee: boolean;
  requiresAgreement: boolean;
  isAffiliateModel: boolean;
  requiresStockPurchase: boolean;
  monthlyFeeIdr: number;
}

export const UNIFIED_TIER_RULES: Record<ActivePartnershipTierCode, UnifiedPartnerTierRule> = {
  reseller: {
    code: 'reseller',
    registrationFeeIdr: AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
    requiresFee: true,
    requiresAgreement: true,
    isAffiliateModel: true,
    requiresStockPurchase: false,
    monthlyFeeIdr: 0,
  },
  dgoinks_hub: {
    code: 'dgoinks_hub',
    registrationFeeIdr: 0,
    requiresFee: false,
    requiresAgreement: true,
    isAffiliateModel: false,
    requiresStockPurchase: false,
    monthlyFeeIdr: 0,
  },
  supplier: {
    code: 'supplier',
    registrationFeeIdr: 0,
    requiresFee: false,
    requiresAgreement: true,
    isAffiliateModel: false,
    requiresStockPurchase: false,
    monthlyFeeIdr: 0,
  },
};

export function isActivePartnershipTier(tier: string): tier is ActivePartnershipTierCode {
  return (ACTIVE_PARTNERSHIP_TIERS as readonly string[]).includes(tier);
}

export function requiresRegistrationFee(tier: string): boolean {
  return tier === 'reseller';
}

export function getRequiredRegistrationFeeAmount(tier: string): number {
  return tier === 'reseller' ? AFFILIATE_RESELLER_REGISTRATION_FEE_IDR : 0;
}

export function getInitialPaymentStatusForTier(tier: string): UnifiedPaymentStatus {
  return requiresRegistrationFee(tier) ? 'UNPAID' : 'NOT_REQUIRED';
}

export function validateRegistrationPaymentAmount(
  tier: string,
  amount: number
): { valid: boolean; reason?: string } {
  if (!requiresRegistrationFee(tier)) {
    return {
      valid: false,
      reason: 'Tier kemitraan ini tidak memerlukan biaya pendaftaran.',
    };
  }
  if (!Number.isInteger(amount) || amount !== AFFILIATE_RESELLER_REGISTRATION_FEE_IDR) {
    return {
      valid: false,
      reason: `Biaya pendaftaran Affiliate Reseller bersifat tetap sebesar Rp${AFFILIATE_RESELLER_REGISTRATION_FEE_IDR.toLocaleString('id-ID')}.`,
    };
  }
  return { valid: true };
}

export function canSubmitPartnerApplication(params: {
  currentStatus: UnifiedApplicationStatus;
  tier: string;
  hasAcceptedAgreement: boolean;
  applicantName: string;
  companyOrStoreName: string;
  cityProvince: string;
  businessSummary: string;
}): { allowed: boolean; reason?: string } {
  if (!isActivePartnershipTier(params.tier)) {
    return { allowed: false, reason: 'Kategori kemitraan tidak valid atau sudah tidak aktif.' };
  }
  if (params.currentStatus !== 'DRAFT' && params.currentStatus !== 'REVISION_REQUIRED') {
    return {
      allowed: false,
      reason: `Pengajuan dengan status ${params.currentStatus} tidak dapat dikirim ulang.`,
    };
  }
  if (params.applicantName.trim().length < 2 || params.companyOrStoreName.trim().length < 2) {
    return { allowed: false, reason: 'Lengkapi nama pemohon dan nama usaha/toko.' };
  }
  if (params.cityProvince.trim().length < 2 || params.businessSummary.trim().length < 10) {
    return { allowed: false, reason: 'Lengkapi kota/provinsi dan ringkasan profil kemitraan.' };
  }
  if (!params.hasAcceptedAgreement) {
    return { allowed: false, reason: 'Persetujuan syarat & ketentuan kemitraan wajib disetujui.' };
  }
  return { allowed: true };
}

export function canCancelPartnerApplication(status: UnifiedApplicationStatus): boolean {
  return (
    status === 'DRAFT' ||
    status === 'SUBMITTED' ||
    status === 'UNDER_REVIEW' ||
    status === 'REVISION_REQUIRED' ||
    status === 'APPROVED_PENDING_PAYMENT'
  );
}

export function canAdminInitialApproveAffiliate(params: {
  actorUserId: string;
  actorEmail: string;
  applicantUserId: string | null | undefined;
  applicantEmail: string;
  tier: string;
  applicationStatus: UnifiedApplicationStatus;
  hasAcceptedAgreement: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.applicantUserId && params.applicantUserId === params.actorUserId) {
    return { allowed: false, reason: 'Admin tidak diperbolehkan menyetujui pengajuan miliknya sendiri.' };
  }
  if (params.applicantEmail.trim().toLowerCase() === params.actorEmail.trim().toLowerCase()) {
    return { allowed: false, reason: 'Admin tidak diperbolehkan menyetujui pengajuan dengan email yang sama.' };
  }
  if (
    params.applicationStatus !== 'SUBMITTED' &&
    params.applicationStatus !== 'UNDER_REVIEW'
  ) {
    return {
      allowed: false,
      reason: `Persetujuan awal hanya dapat diberikan saat status SUBMITTED atau UNDER_REVIEW (saat ini: ${params.applicationStatus}).`,
    };
  }
  if (!params.hasAcceptedAgreement) {
    return { allowed: false, reason: 'Perjanjian kemitraan belum ditandatangani pemohon.' };
  }
  return { allowed: true };
}

export function canAdminApproveApplication(params: {
  actorUserId: string;
  actorEmail: string;
  applicantUserId: string | null | undefined;
  applicantEmail: string;
  tier: string;
  applicationStatus: UnifiedApplicationStatus;
  paymentStatus: UnifiedPaymentStatus;
  hasAcceptedAgreement: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.applicantUserId && params.applicantUserId === params.actorUserId) {
    return { allowed: false, reason: 'Admin tidak diperbolehkan menyetujui pengajuan miliknya sendiri.' };
  }
  if (params.applicantEmail.trim().toLowerCase() === params.actorEmail.trim().toLowerCase()) {
    return { allowed: false, reason: 'Admin tidak diperbolehkan menyetujui pengajuan dengan email yang sama.' };
  }
  const allowedAppStatuses: UnifiedApplicationStatus[] = requiresRegistrationFee(params.tier)
    ? ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED_PENDING_PAYMENT', 'PAYMENT_VERIFIED']
    : ['SUBMITTED', 'UNDER_REVIEW'];
  if (!allowedAppStatuses.includes(params.applicationStatus)) {
    return {
      allowed: false,
      reason: `Pengajuan harus berada pada status peninjauan/pembayaran terverifikasi (saat ini: ${params.applicationStatus}).`,
    };
  }
  if (!params.hasAcceptedAgreement) {
    return { allowed: false, reason: 'Perjanjian kemitraan belum ditandatangani pemohon.' };
  }
  if (requiresRegistrationFee(params.tier) && params.paymentStatus !== 'PAID') {
    return {
      allowed: false,
      reason: 'Pembayaran biaya pendaftaran Rp50.000 Affiliate Reseller harus terverifikasi PAID sebelum persetujuan final.',
    };
  }
  return { allowed: true };
}

export function canActivatePartnerMembership(params: {
  tier: string;
  applicationStatus: UnifiedApplicationStatus;
  paymentStatus: UnifiedPaymentStatus;
}): { allowed: boolean; reason?: string } {
  if (requiresRegistrationFee(params.tier)) {
    if (params.paymentStatus !== 'PAID') {
      return {
        allowed: false,
        reason: 'Affiliate Reseller hanya dapat diaktifkan setelah pembayaran Rp50.000 terverifikasi PAID.',
      };
    }
    if (
      params.applicationStatus !== 'APPROVED' &&
      params.applicationStatus !== 'PAYMENT_VERIFIED' &&
      params.applicationStatus !== 'APPROVED_PENDING_PAYMENT'
    ) {
      return {
        allowed: false,
        reason: 'Affiliate hanya dapat diaktifkan setelah persetujuan awal dan verifikasi pembayaran.',
      };
    }
    return { allowed: true };
  }
  if (params.applicationStatus !== 'APPROVED') {
    return { allowed: false, reason: 'Mitra hanya dapat diaktifkan setelah pengajuan berstatus APPROVED.' };
  }
  return { allowed: true };
}

export function validateAffiliateAttribution(params: {
  affiliateUserId: string | null | undefined;
  affiliateActivationStatus: UnifiedActivationStatus | string | null | undefined;
  buyerUserId: string | null | undefined;
}): { eligible: boolean; reason?: string } {
  if (!params.affiliateUserId) {
    return { eligible: false, reason: 'Kode afiliasi tidak ditemukan.' };
  }
  if (params.affiliateActivationStatus !== 'ACTIVE') {
    return { eligible: false, reason: 'Akun Affiliate Reseller belum aktif atau sedang ditangguhkan.' };
  }
  if (params.buyerUserId && params.buyerUserId === params.affiliateUserId) {
    return { eligible: false, reason: 'Pembelian sendiri menggunakan tautan afiliasi pribadi tidak mendapat komisi.' };
  }
  return { eligible: true };
}

export function isCommissionEligiblePaymentCategory(
  category: 'product_order' | 'partner_registration' | 'reseller_package' | string
): boolean {
  // Strictly NEVER pay affiliate commissions on Rp50.000 Affiliate Reseller registration fees
  if (category === 'partner_registration') return false;
  return category === 'product_order';
}

export interface WorkspaceMembershipOption {
  roleCode: 'customer_member' | ActivePartnershipTierCode;
  labelId: string;
  labelEn: string;
  partnerCode?: string;
  activationStatus: UnifiedActivationStatus;
}

export function resolveUserAvailableWorkspaces(params: {
  roleCode: RoleCode | string;
  secondaryRoles?: string[];
  partnerTierMemberships?: Array<{
    partnerTier: string;
    partnerCode: string;
    activationStatus: string;
  }>;
  legacyPartnerProfile?: {
    partnerTier: string;
    partnerCode: string;
    verificationStatus: string;
  } | null;
}): WorkspaceMembershipOption[] {
  const map = new Map<WorkspaceMembershipOption['roleCode'], WorkspaceMembershipOption>();
  map.set('customer_member', {
    roleCode: 'customer_member',
    labelId: 'Akun Member / Pelanggan',
    labelEn: 'Member / Customer Account',
    activationStatus: 'ACTIVE',
  });

  const labelMap: Record<ActivePartnershipTierCode, { id: string; en: string }> = {
    reseller: { id: 'Dashboard Affiliate Reseller', en: 'Affiliate Reseller Dashboard' },
    dgoinks_hub: { id: 'Dashboard DGOINKS Hub', en: 'DGOINKS Hub Dashboard' },
    supplier: { id: 'Dashboard Supplier', en: 'Supplier Dashboard' },
  };

  for (const m of params.partnerTierMemberships ?? []) {
    if (isActivePartnershipTier(m.partnerTier) && m.activationStatus === 'ACTIVE') {
      map.set(m.partnerTier, {
        roleCode: m.partnerTier,
        labelId: labelMap[m.partnerTier].id,
        labelEn: labelMap[m.partnerTier].en,
        partnerCode: m.partnerCode,
        activationStatus: 'ACTIVE',
      });
    }
  }

  if (
    params.legacyPartnerProfile &&
    params.legacyPartnerProfile.verificationStatus === 'approved' &&
    isActivePartnershipTier(params.legacyPartnerProfile.partnerTier) &&
    !map.has(params.legacyPartnerProfile.partnerTier)
  ) {
    const tier = params.legacyPartnerProfile.partnerTier;
    map.set(tier, {
      roleCode: tier,
      labelId: labelMap[tier].id,
      labelEn: labelMap[tier].en,
      partnerCode: params.legacyPartnerProfile.partnerCode,
      activationStatus: 'ACTIVE',
    });
  }

  const allRoleCodes = [params.roleCode, ...(params.secondaryRoles ?? [])];
  for (const rc of allRoleCodes) {
    if (isActivePartnershipTier(rc) && !map.has(rc)) {
      map.set(rc, {
        roleCode: rc,
        labelId: labelMap[rc].id,
        labelEn: labelMap[rc].en,
        activationStatus: 'ACTIVE',
      });
    }
  }

  return Array.from(map.values());
}

export interface SupplierProposalInput {
  productName: string;
  unitLabel: string;
  naturalIngredients: string;
  proposedHppAmount: number;
  proposedRetailPriceAmount: number;
  description: string;
}

export function evaluateSupplierProductProposalInput(input: SupplierProposalInput): {
  valid: boolean;
  errors: Partial<Record<keyof SupplierProposalInput, string>>;
} {
  const errors: Partial<Record<keyof SupplierProposalInput, string>> = {};
  if (input.productName.trim().length < 3) {
    errors.productName = 'Nama produk minimal 3 karakter.';
  }
  if (input.unitLabel.trim().length < 1) {
    errors.unitLabel = 'Satuan kemasan wajib diisi.';
  }
  if (input.naturalIngredients.trim().length < 5) {
    errors.naturalIngredients = 'Komposisi bahan alami wajib dijelaskan.';
  }
  if (!Number.isFinite(input.proposedHppAmount) || input.proposedHppAmount <= 0) {
    errors.proposedHppAmount = 'Harga pokok (HPP) usulan harus lebih dari 0.';
  }
  if (
    !Number.isFinite(input.proposedRetailPriceAmount) ||
    input.proposedRetailPriceAmount < input.proposedHppAmount
  ) {
    errors.proposedRetailPriceAmount = 'Harga jual rekomendasi tidak boleh di bawah HPP.';
  }
  if (input.description.trim().length < 10) {
    errors.description = 'Deskripsi produk minimal 10 karakter.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function formatUnifiedApplicationStatus(
  status: string | null | undefined,
  lang: 'id' | 'en' = 'id',
  tier?: string | null
): string {
  const s = (status ?? 'SUBMITTED').toUpperCase();
  const pendingFeeLabelId =
    tier === 'reseller'
      ? 'Disetujui Awal — Tagihan Rp50.000'
      : tier === 'dgoinks_hub'
        ? 'Disetujui Awal — Tagihan Rp500.000'
        : 'Disetujui Awal — Menunggu Pembayaran';
  const pendingFeeLabelEn =
    tier === 'reseller'
      ? 'Initial Approval — Pending Payment (Rp50,000)'
      : tier === 'dgoinks_hub'
        ? 'Initial Approval — Pending Payment (Rp500,000)'
        : 'Initial Approval — Pending Payment';

  if (lang === 'en') {
    const map: Record<string, string> = {
      DRAFT: 'Draft',
      SUBMITTED: 'Submitted',
      UNDER_REVIEW: 'Under Review',
      REVISION_REQUIRED: 'Revision Required',
      APPROVED_PENDING_PAYMENT: pendingFeeLabelEn,
      PAYMENT_VERIFIED: 'Payment Verified',
      PRODUCT_PREPARATION: 'Product Preparation',
      PRODUCT_DELIVERED: 'Product Delivered',
      ACTIVE: 'Active',
      APPROVED: 'Approved',
      EXPIRED: 'Expired (30 Days)',
      REJECTED: 'Rejected',
      CANCELLED: 'Cancelled',
    };
    return map[s] ?? s;
  }
  const map: Record<string, string> = {
    DRAFT: 'Draf',
    SUBMITTED: 'Diajukan',
    UNDER_REVIEW: 'Sedang Ditinjau',
    REVISION_REQUIRED: 'Perlu Revisi',
    APPROVED_PENDING_PAYMENT: pendingFeeLabelId,
    PAYMENT_VERIFIED: 'Pembayaran Terverifikasi',
    PRODUCT_PREPARATION: 'Paket Produk Diproses',
    PRODUCT_DELIVERED: 'Paket Produk Diterima / Dikirim',
    ACTIVE: 'Aktif',
    APPROVED: 'Disetujui',
    EXPIRED: 'Kedaluwarsa (30 Hari)',
    REJECTED: 'Ditolak',
    CANCELLED: 'Dibatalkan',
  };
  return map[s] ?? s;
}

export function formatUnifiedPaymentStatus(
  status: string | null | undefined,
  lang: 'id' | 'en' = 'id',
  expectedAmountIdr?: number | null
): string {
  const s = (status ?? 'NOT_REQUIRED').toUpperCase();
  const formattedAmt =
    typeof expectedAmountIdr === 'number' && expectedAmountIdr > 0
      ? `Rp${expectedAmountIdr.toLocaleString('id-ID')}`
      : 'Rp50.000';
  if (lang === 'en') {
    const map: Record<string, string> = {
      NOT_REQUIRED: 'No Fee Required',
      UNPAID: `Unpaid (${formattedAmt})`,
      PENDING: 'Pending Verification',
      PAID: 'Paid & Verified',
      FAILED: 'Failed',
      REFUNDED: 'Refunded',
    };
    return map[s] ?? s;
  }
  const map: Record<string, string> = {
    NOT_REQUIRED: 'Tanpa Biaya',
    UNPAID: `Belum Dibayar (${formattedAmt})`,
    PENDING: 'Menunggu Verifikasi',
    PAID: 'Lunas & Terverifikasi',
    FAILED: 'Gagal',
    REFUNDED: 'Dikembalikan',
  };
  return map[s] ?? s;
}

export function formatUnifiedActivationStatus(
  status: string | null | undefined,
  lang: 'id' | 'en' = 'id'
): string {
  const s = (status ?? 'INACTIVE').toUpperCase();
  if (lang === 'en') {
    const map: Record<string, string> = {
      INACTIVE: 'Inactive',
      PENDING_ACTIVATION: 'Pending Activation',
      ACTIVE: 'Active',
      SUSPENDED: 'Suspended',
      REVOKED: 'Revoked',
    };
    return map[s] ?? s;
  }
  const map: Record<string, string> = {
    INACTIVE: 'Belum Aktif',
    PENDING_ACTIVATION: 'Menunggu Aktivasi',
    ACTIVE: 'Aktif',
    SUSPENDED: 'Ditangguhkan',
    REVOKED: 'Dicabut',
  };
  return map[s] ?? s;
}

export function filterAdminApplicationsBySubmenu<
  T extends {
    partnershipTier: string;
    applicationStatus?: string | null;
    reviewStatus?: string | null;
    paymentStatus?: string | null;
    activationStatus?: string | null;
  },
>(rows: T[], submenu: AdminPartnershipSubmenuId): T[] {
  const getAppStatus = (r: T) => (r.applicationStatus || '').toUpperCase();
  const getPayStatus = (r: T) => (r.paymentStatus || 'NOT_REQUIRED').toUpperCase();
  const getActStatus = (r: T) => (r.activationStatus || 'INACTIVE').toUpperCase();

  switch (submenu) {
    case 'pm_all':
      return rows;
    case 'pm_resellers':
      return rows.filter((r) => r.partnershipTier === 'reseller');
    case 'pm_hubs':
      return rows.filter((r) => r.partnershipTier === 'dgoinks_hub');
    case 'pm_distributors':
      return rows.filter((r) => r.partnershipTier === 'distributor');
    case 'pm_suppliers':
      return rows.filter((r) => r.partnershipTier === 'supplier');
    case 'pm_pending':
      return rows.filter((r) => {
        const st = getAppStatus(r);
        return (
          st === 'SUBMITTED' ||
          st === 'UNDER_REVIEW' ||
          st === 'APPROVED_PENDING_PAYMENT' ||
          st === 'PAYMENT_VERIFIED' ||
          st === 'PRODUCT_PREPARATION' ||
          st === 'PRODUCT_DELIVERED' ||
          (!r.applicationStatus && r.reviewStatus === 'pending_review')
        );
      });
    case 'pm_revisions':
      return rows.filter((r) => getAppStatus(r) === 'REVISION_REQUIRED' || r.reviewStatus === 'revision_required');
    case 'pm_approved':
      return rows.filter((r) => {
        const st = getAppStatus(r);
        return (
          st === 'APPROVED' ||
          st === 'APPROVED_PENDING_PAYMENT' ||
          st === 'PAYMENT_VERIFIED' ||
          st === 'PRODUCT_PREPARATION' ||
          st === 'PRODUCT_DELIVERED' ||
          st === 'ACTIVE' ||
          r.reviewStatus === 'approved'
        );
      });
    case 'pm_rejected':
      return rows.filter((r) => {
        const st = getAppStatus(r);
        return st === 'REJECTED' || st === 'EXPIRED' || r.reviewStatus === 'rejected';
      });
    case 'pm_payments':
      return rows.filter(
        (r) =>
          (r.partnershipTier === 'reseller' || r.partnershipTier === 'dgoinks_hub') &&
          getPayStatus(r) !== 'NOT_REQUIRED'
      );
    case 'pm_activation':
      return rows.filter((r) => {
        const appSt = getAppStatus(r);
        const actSt = getActStatus(r);
        return (
          appSt === 'PAYMENT_VERIFIED' ||
          appSt === 'APPROVED' ||
          appSt === 'PRODUCT_DELIVERED' ||
          appSt === 'ACTIVE' ||
          actSt === 'ACTIVE' ||
          actSt === 'PENDING_ACTIVATION' ||
          actSt === 'SUSPENDED' ||
          actSt === 'REVOKED'
        );
      });
    default:
      return rows;
  }
}

export function normalizeLegacyReviewToUnified(reviewStatus: string): UnifiedApplicationStatus {
  switch (reviewStatus) {
    case 'under_review':
      return 'UNDER_REVIEW';
    case 'revision_required':
      return 'REVISION_REQUIRED';
    case 'approved':
    case 'active':
      return 'APPROVED';
    case 'rejected':
      return 'REJECTED';
    default:
      return 'SUBMITTED';
  }
}

export function normalizeUnifiedToLegacyReview(status: UnifiedApplicationStatus): string {
  switch (status) {
    case 'UNDER_REVIEW':
      return 'under_review';
    case 'REVISION_REQUIRED':
      return 'revision_required';
    case 'APPROVED':
      return 'approved';
    case 'REJECTED':
    case 'CANCELLED':
      return 'rejected';
    default:
      return 'pending_review';
  }
}

export type UnifiedPortalTabKey =
  | 'overview'
  | 'profile'
  | 'orders'
  | 'addresses'
  | 'notifications'
  | 'card'
  | 'kemitraan_saya'
  | 'security'
  | 'help';

// ============================================================================
// MOBILE-FIRST VIRTUAL OFFICE & AFFILIATE RESELLER DASHBOARD PURE HELPERS
// ============================================================================

export type AffiliateVoMenuKey =
  | 'overview'
  | 'product_catalog'
  | 'affiliate_links'
  | 'qr_promotion'
  | 'click_statistics'
  | 'referral_orders'
  | 'my_sales'
  | 'commission'
  | 'affiliate_wallet'
  | 'payout_history'
  | 'promotional_materials'
  | 'profile'
  | 'digital_card'
  | 'notifications'
  | 'help'
  | 'settings';

export type AffiliateMobileTabKey =
  | 'overview'
  | 'product_catalog'
  | 'affiliate_links'
  | 'commission'
  | 'account_hub';

export interface AffiliateVoMenuItemDef {
  key: AffiliateVoMenuKey;
  labelId: string;
  labelEn: string;
  descId: string;
  descEn: string;
}

export interface AffiliateVoMenuGroupDef {
  groupId: 'main' | 'promo' | 'sales' | 'account';
  titleId: string;
  titleEn: string;
  items: AffiliateVoMenuItemDef[];
}

export const AFFILIATE_VO_MENU_GROUPS: AffiliateVoMenuGroupDef[] = [
  {
    groupId: 'main',
    titleId: 'MENU UTAMA',
    titleEn: 'MAIN MENU',
    items: [
      {
        key: 'overview',
        labelId: 'Beranda',
        labelEn: 'Home',
        descId: 'Ringkasan performa, komisi, dan shortcut promosi.',
        descEn: 'Performance summary, commissions, and promotion shortcuts.',
      },
      {
        key: 'product_catalog',
        labelId: 'Katalog Produk',
        labelEn: 'Product Catalog',
        descId: 'Produk resmi DGOINKS siap promosi via Link, WhatsApp, & QR.',
        descEn: 'Official DGOINKS products ready to promote via Link, WhatsApp & QR.',
      },
      {
        key: 'affiliate_links',
        labelId: 'Link Affiliate Saya',
        labelEn: 'My Affiliate Links',
        descId: 'Buat, kelola status aktif, dan salin tautan referral.',
        descEn: 'Create, toggle active status, and copy referral links.',
      },
    ],
  },
  {
    groupId: 'promo',
    titleId: 'PROMOSI & TRAFIK',
    titleEn: 'PROMOTION & TRAFFIC',
    items: [
      {
        key: 'qr_promotion',
        labelId: 'QR Promosi',
        labelEn: 'Promotional QR',
        descId: 'Buat, unduh, dan bagikan QR Code link affiliate.',
        descEn: 'Generate, download, and share affiliate link QR codes.',
      },
      {
        key: 'click_statistics',
        labelId: 'Statistik Klik',
        labelEn: 'Click Statistics',
        descId: 'Pantau tren klik harian, tautan terpopuler, dan konversi.',
        descEn: 'Monitor daily click trends, top links, and conversion rate.',
      },
      {
        key: 'promotional_materials',
        labelId: 'Materi Promosi',
        labelEn: 'Promotional Materials',
        descId: 'Template edukasi WhatsApp, IG, dan materi resmi perusahaan.',
        descEn: 'Official WhatsApp/social copy templates and promo assets.',
      },
    ],
  },
  {
    groupId: 'sales',
    titleId: 'PENJUALAN & KOMISI',
    titleEn: 'SALES & COMMISSIONS',
    items: [
      {
        key: 'referral_orders',
        labelId: 'Pesanan Referral',
        labelEn: 'Referral Orders',
        descId: 'Semua pesanan tamu & member dari tautan Anda.',
        descEn: 'All guest & member orders attributed to your links.',
      },
      {
        key: 'my_sales',
        labelId: 'Penjualan Saya',
        labelEn: 'My Sales',
        descId: 'Transaksi sukses berbayar dan dasar nilai bersih komisi.',
        descEn: 'Paid eligible sales and net commission calculation basis.',
      },
      {
        key: 'commission',
        labelId: 'Komisi Saya',
        labelEn: 'My Commissions',
        descId: 'Rincian komisi 5% PT AINK JAYA SEJAHTERA dan statusnya.',
        descEn: 'Detailed 5% PT AINK JAYA SEJAHTERA commissions & statuses.',
      },
      {
        key: 'affiliate_wallet',
        labelId: 'Dompet Affiliate',
        labelEn: 'Affiliate Wallet',
        descId: 'Saldo siap cair, buku besar ledger, dan formulir pencairan.',
        descEn: 'Withdrawable balance, wallet ledger, and payout request form.',
      },
      {
        key: 'payout_history',
        labelId: 'Riwayat Pencairan',
        labelEn: 'Payout History',
        descId: 'Status permintaan pencairan dan bukti referensi transfer.',
        descEn: 'Withdrawal request statuses and bank transfer references.',
      },
    ],
  },
  {
    groupId: 'account',
    titleId: 'AKUN & BANTUAN',
    titleEn: 'ACCOUNT & SUPPORT',
    items: [
      {
        key: 'profile',
        labelId: 'Profil Saya',
        labelEn: 'My Profile',
        descId: 'Identitas affiliate, rekening bank pencairan, & keamanan akun.',
        descEn: 'Affiliate identity, payout bank account, & account security.',
      },
      {
        key: 'digital_card',
        labelId: 'Kartu Anggota Digital',
        labelEn: 'Digital Member Card',
        descId: 'Kartu resmi Affiliate ID dan QR identitas Mitra.',
        descEn: 'Official Digital Card with Affiliate ID & verification QR.',
      },
      {
        key: 'notifications',
        labelId: 'Notifikasi',
        labelEn: 'Notifications',
        descId: 'Pemberitahuan pesanan, verifikasi komisi, dan pencairan.',
        descEn: 'Order attribution, commission approval, and payout alerts.',
      },
      {
        key: 'help',
        labelId: 'Pusat Bantuan',
        labelEn: 'Help Center',
        descId: 'Kebijakan komisi, panduan tanpa stok, dan bantuan admin.',
        descEn: 'Commission policy FAQ, zero-stock guide, and admin support.',
      },
    ],
  },
];

export interface AffiliateBottomTabDef {
  key: AffiliateMobileTabKey;
  labelId: string;
  labelEn: string;
}

export const AFFILIATE_VO_MOBILE_BOTTOM_TABS: AffiliateBottomTabDef[] = [
  { key: 'overview', labelId: 'Beranda', labelEn: 'Home' },
  { key: 'product_catalog', labelId: 'Produk', labelEn: 'Products' },
  { key: 'affiliate_links', labelId: 'Link Saya', labelEn: 'My Links' },
  { key: 'commission', labelId: 'Komisi', labelEn: 'Commission' },
  { key: 'account_hub', labelId: 'Akun', labelEn: 'Account' },
];

export function computeAffiliateConversionRate(clicks: number, orders: number): number {
  if (!Number.isFinite(clicks) || clicks <= 0 || !Number.isFinite(orders) || orders <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((orders / clicks) * 1000) / 10);
}

export const AFFILIATE_ONBOARDING_STEPS = [
  {
    step: 1,
    targetMenu: 'overview' as AffiliateVoMenuKey,
    titleId: 'LANGKAH 1 — Kenali Virtual Office',
    titleEn: 'STEP 1 — Explore Virtual Office',
    bodyId:
      'Gunakan Menu Utama untuk memantau klik, pesanan referral, dan komisi resmi Anda secara real-time dalam satu layar.',
    bodyEn:
      'Use Main Menu to monitor your clicks, referral orders, and official commissions in one place.',
    ctaId: 'Lanjut ke Langkah 2',
    ctaEn: 'Next Step',
  },
  {
    step: 2,
    targetMenu: 'product_catalog' as AffiliateVoMenuKey,
    titleId: 'LANGKAH 2 — Pilih Produk',
    titleEn: 'STEP 2 — Choose Products',
    bodyId:
      'Buka Katalog Produk untuk melihat produk resmi PT AINK JAYA SEJAHTERA beserta harga resmi dan ketersediaannya.',
    bodyEn:
      'Open Product Catalog to browse official PT AINK JAYA SEJAHTERA products and stock availability.',
    ctaId: 'Buka Katalog Produk',
    ctaEn: 'Open Catalog',
  },
  {
    step: 3,
    targetMenu: 'affiliate_links' as AffiliateVoMenuKey,
    titleId: 'LANGKAH 3 — Buat Link Affiliate',
    titleEn: 'STEP 3 — Create Affiliate Link',
    bodyId:
      'Tekan tombol Buat Link pada produk pilihan Anda. Sistem mencatat identitas affiliate Anda secara otomatis di server.',
    bodyEn:
      'Tap Create Link on any official product. The server automatically attaches your affiliate attribution.',
    ctaId: 'Buka Link Affiliate',
    ctaEn: 'Open Affiliate Links',
  },
  {
    step: 4,
    targetMenu: 'qr_promotion' as AffiliateVoMenuKey,
    titleId: 'LANGKAH 4 — Bagikan Link',
    titleEn: 'STEP 4 — Share Link & QR',
    bodyId:
      'Salin tautan atau gunakan tombol Bagikan & QR Code Saya ke WhatsApp, media sosial, maupun kontak pelanggan.',
    bodyEn:
      'Copy or share your link and QR Code via WhatsApp, social channels, or your device share sheet.',
    ctaId: 'Lihat QR & Bagikan',
    ctaEn: 'View QR & Share',
  },
  {
    step: 5,
    targetMenu: 'commission' as AffiliateVoMenuKey,
    titleId: 'LANGKAH 5 — Pantau Hasil',
    titleEn: 'STEP 5 — Track Results',
    bodyId:
      'Pantau klik masuk, pesanan referral, dan komisi Level-1 dari pesanan produk fisik lunas di menu Pesanan & Komisi.',
    bodyEn:
      'Monitor incoming clicks, referral orders, and verified Level-1 product commissions in Orders & Commissions.',
    ctaId: 'Selesai & Mulai',
    ctaEn: 'Finish & Start',
  },
] as const;

const STAFF_OPERATIONAL_ROLES = new Set([
  'super_admin',
  'admin',
  'inventory_manager',
  'warehouse_manager',
  'procurement_officer',
  'order_manager',
]);

export function resolvePostLoginDestination(params: {
  roleCode: RoleCode | string;
  secondaryRoles?: string[];
  partnerTierMemberships?: Array<{
    partnerTier: string;
    partnerCode: string;
    activationStatus: string;
  }>;
  legacyPartnerProfile?: {
    partnerTier: string;
    partnerCode: string;
    verificationStatus: string;
  } | null;
  preferredWorkspaceRole?: string | null;
  requestedPortalTab?: string | null;
}): {
  route: 'portal';
  portalTab: 'operations_dashboard' | 'role_workspace' | 'kemitraan_saya' | 'notifications';
  workspaceRole: WorkspaceMembershipOption['roleCode'];
  availableWorkspaces: WorkspaceMembershipOption[];
} {
  const isStaffOps =
    STAFF_OPERATIONAL_ROLES.has(params.roleCode) ||
    (params.secondaryRoles ?? []).some((rc) => STAFF_OPERATIONAL_ROLES.has(rc));

  const availableWorkspaces = resolveUserAvailableWorkspaces({
    roleCode: params.roleCode,
    secondaryRoles: params.secondaryRoles,
    partnerTierMemberships: params.partnerTierMemberships,
    legacyPartnerProfile: params.legacyPartnerProfile,
  });

  if (params.requestedPortalTab === 'kemitraan_saya' && !isStaffOps) {
    return {
      route: 'portal',
      portalTab: 'kemitraan_saya',
      workspaceRole:
        availableWorkspaces.find((w) => w.roleCode !== 'customer_member')?.roleCode ??
        'customer_member',
      availableWorkspaces,
    };
  }

  if (params.requestedPortalTab === 'notifications') {
    return {
      route: 'portal',
      portalTab: 'notifications',
      workspaceRole:
        availableWorkspaces.find((w) => w.roleCode !== 'customer_member')?.roleCode ??
        'customer_member',
      availableWorkspaces,
    };
  }

  if (isStaffOps) {
    return {
      route: 'portal',
      portalTab: 'operations_dashboard',
      workspaceRole:
        availableWorkspaces.find((w) => w.roleCode !== 'customer_member')?.roleCode ??
        'customer_member',
      availableWorkspaces,
    };
  }

  // Strictly validate saved workspace preference against server-approved active workspaces
  const preferredValid =
    params.preferredWorkspaceRole &&
    availableWorkspaces.find((w) => w.roleCode === params.preferredWorkspaceRole);

  if (preferredValid) {
    return {
      route: 'portal',
      portalTab: 'role_workspace',
      workspaceRole: preferredValid.roleCode,
      availableWorkspaces,
    };
  }

  const priorityOrder: WorkspaceMembershipOption['roleCode'][] = [
    'reseller',
    'dgoinks_hub',
    'supplier',
    'customer_member',
  ];

  const picked =
    priorityOrder
      .map((code) => availableWorkspaces.find((w) => w.roleCode === code))
      .find((w): w is WorkspaceMembershipOption => Boolean(w)) ?? availableWorkspaces[0];

  return {
    route: 'portal',
    portalTab: 'role_workspace',
    workspaceRole: picked?.roleCode ?? 'customer_member',
    availableWorkspaces,
  };
}

export type AffiliatePerformancePeriod = 'today' | '7d' | '30d';

export type ReferralOrderFilter =
  | 'all'
  | 'awaiting_payment'
  | 'processing'
  | 'shipped'
  | 'completed'
  | 'cancelled';

export function filterReferralOrders<
  T extends { orderStatus: string; paymentStatus: string },
>(orders: T[], filter: ReferralOrderFilter): T[] {
  if (filter === 'all') return orders;
  return orders.filter((ord) => {
    const os = (ord.orderStatus || '').toLowerCase();
    const ps = (ord.paymentStatus || '').toLowerCase();
    switch (filter) {
      case 'awaiting_payment':
        return (
          os !== 'cancelled' &&
          os !== 'refunded' &&
          (ps === 'unpaid' || ps === 'pending' || ps === 'awaiting_payment')
        );
      case 'processing':
        return (
          ps === 'paid' &&
          (os === 'pending' || os === 'confirmed' || os === 'processing' || os === 'packed')
        );
      case 'shipped':
        return os === 'shipped' || os === 'in_transit' || os === 'ready_for_pickup';
      case 'completed':
        return os === 'completed' || os === 'delivered';
      case 'cancelled':
        return os === 'cancelled' || os === 'refunded' || ps === 'failed' || ps === 'refunded';
      default:
        return true;
    }
  });
}

export function summarizeAffiliateCommissions(
  commissions: Array<{ status: string; commissionAmount: number; payoutRequestId?: string | null }>,
  payouts: Array<{ status: string; requestedAmount: number }>,
  serverAvailableForPayout: number
): {
  totalRecorded: number;
  pendingAmount: number;
  approvedAmount: number;
  paidAmount: number;
  reversedOrCancelledAmount: number;
  availableForPayout: number;
} {
  let pendingAmount = 0;
  let approvedAmount = 0;
  let paidCommissionRows = 0;
  let reversedOrCancelledAmount = 0;
  let totalRecorded = 0;

  for (const c of commissions) {
    const amt = Number(c.commissionAmount || 0);
    const st = (c.status || '').toLowerCase();
    if (st === 'pending' || st === 'pending_review') {
      pendingAmount += amt;
      totalRecorded += amt;
    } else if (st === 'approved' || st === 'credited') {
      approvedAmount += amt;
      totalRecorded += amt;
    } else if (st === 'paid') {
      paidCommissionRows += amt;
      totalRecorded += amt;
    } else if (st === 'reversed' || st === 'cancelled' || st === 'rejected') {
      reversedOrCancelledAmount += amt;
    }
  }

  const paidFromPayouts = payouts
    .filter((p) => (p.status || '').toLowerCase() === 'paid')
    .reduce((sum, p) => sum + Number(p.requestedAmount || 0), 0);

  return {
    totalRecorded,
    pendingAmount,
    approvedAmount,
    paidAmount: Math.max(paidCommissionRows, paidFromPayouts),
    reversedOrCancelledAmount,
    availableForPayout: Math.max(0, Number(serverAvailableForPayout || 0)),
  };
}

export interface AffiliateChartBucket {
  dateKey: string;
  label: string;
  clicks: number;
  orders: number;
  salesAmount: number;
}

export interface AffiliateActivityItem {
  id: string;
  kind: 'click' | 'order_in' | 'order_paid' | 'order_done' | 'commission_recorded' | 'commission_adjusted';
  titleId: string;
  titleEn: string;
  detailId: string;
  detailEn: string;
  amount?: number;
  createdAt: string;
}

export function computeAffiliatePerformanceSnapshot(params: {
  period: AffiliatePerformancePeriod;
  links: Array<{
    id: string;
    productId: string | null;
    linkCode: string;
    title: string;
    clicksCount: number;
    ordersCount: number;
    attributedSalesAmount: number;
  }>;
  recentClicks: Array<{
    id: string;
    linkCode: string;
    targetPath: string;
    createdAt: string;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    orderStatus: string;
    paymentStatus: string;
    totalAmount: number;
    affiliateCode: string | null;
    productsSummary?: string;
    createdAt: string;
  }>;
  commissions: Array<{
    id: string;
    commissionNumber: string;
    sourceOrderNumber: string;
    commissionAmount: number;
    status: string;
    calculatedAt: string;
  }>;
  nowMs?: number;
}): {
  periodClicks: number;
  periodOrders: number;
  periodSalesAmount: number;
  periodCommissionAmount: number;
  chartSeries: AffiliateChartBucket[];
  topClickedLinks: Array<{ linkCode: string; title: string; clicks: number }>;
  topSellingLinks: Array<{ linkCode: string; title: string; orders: number; salesAmount: number }>;
  recentActivities: AffiliateActivityItem[];
} {
  const now = new Date(params.nowMs ?? Date.now());
  const startMs = (() => {
    if (params.period === 'today') {
      const startOfDay = new Date(now);
      startOfDay.setHours(0, 0, 0, 0);
      return startOfDay.getTime();
    }
    const days = params.period === '7d' ? 6 : 29;
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - days);
    return d.getTime();
  })();

  const parseTime = (iso: string) => {
    const t = Date.parse(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
    return Number.isNaN(t) ? 0 : t;
  };

  const clicksInRange = params.recentClicks.filter((c) => parseTime(c.createdAt) >= startMs);
  const ordersInRange = params.orders.filter((o) => parseTime(o.createdAt) >= startMs);
  const commsInRange = params.commissions.filter(
    (c) => parseTime(c.calculatedAt) >= startMs && !['reversed', 'cancelled'].includes(c.status)
  );

  // Build bucket chart
  const bucketCount = params.period === 'today' ? 1 : params.period === '7d' ? 7 : 10;
  const buckets: AffiliateChartBucket[] = [];
  if (params.period === 'today') {
    const key = now.toISOString().slice(0, 10);
    buckets.push({
      dateKey: key,
      label: 'Hari ini',
      clicks: clicksInRange.length,
      orders: ordersInRange.length,
      salesAmount: ordersInRange.reduce((s, o) => s + Number(o.totalAmount || 0), 0),
    });
  } else if (params.period === '7d') {
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      buckets.push({
        dateKey: key,
        label: `${d.getDate()}/${d.getMonth() + 1}`,
        clicks: 0,
        orders: 0,
        salesAmount: 0,
      });
    }
    const bucketMap = new Map(buckets.map((b) => [b.dateKey, b]));
    for (const c of clicksInRange) {
      const k = new Date(parseTime(c.createdAt)).toISOString().slice(0, 10);
      const b = bucketMap.get(k);
      if (b) b.clicks += 1;
    }
    for (const o of ordersInRange) {
      const k = new Date(parseTime(o.createdAt)).toISOString().slice(0, 10);
      const b = bucketMap.get(k);
      if (b) {
        b.orders += 1;
        b.salesAmount += Number(o.totalAmount || 0);
      }
    }
  } else {
    // 30d grouped into 10x 3-day buckets so chart labels stay readable on 390px smartphone
    for (let idx = 0; idx < bucketCount; idx++) {
      const startDayOffset = 29 - idx * 3;
      const dStart = new Date(now);
      dStart.setHours(0, 0, 0, 0);
      dStart.setDate(dStart.getDate() - startDayOffset);
      const key = dStart.toISOString().slice(0, 10);
      buckets.push({
        dateKey: key,
        label: `${dStart.getDate()}/${dStart.getMonth() + 1}`,
        clicks: 0,
        orders: 0,
        salesAmount: 0,
      });
    }
    const assignBucket = (ms: number) => {
      const diffDays = Math.max(0, Math.floor((now.getTime() - ms) / 86400000));
      const idx = Math.max(0, Math.min(bucketCount - 1, bucketCount - 1 - Math.floor(diffDays / 3)));
      return buckets[idx];
    };
    for (const c of clicksInRange) {
      assignBucket(parseTime(c.createdAt)).clicks += 1;
    }
    for (const o of ordersInRange) {
      const b = assignBucket(parseTime(o.createdAt));
      b.orders += 1;
      b.salesAmount += Number(o.totalAmount || 0);
    }
  }

  const topClickedLinks = [...params.links]
    .filter((l) => l.clicksCount > 0)
    .sort((a, b) => b.clicksCount - a.clicksCount)
    .slice(0, 4)
    .map((l) => ({ linkCode: l.linkCode, title: l.title, clicks: l.clicksCount }));

  const topSellingLinks = [...params.links]
    .filter((l) => l.ordersCount > 0 || l.attributedSalesAmount > 0)
    .sort((a, b) => b.attributedSalesAmount - a.attributedSalesAmount)
    .slice(0, 4)
    .map((l) => ({
      linkCode: l.linkCode,
      title: l.title,
      orders: l.ordersCount,
      salesAmount: l.attributedSalesAmount,
    }));

  const activities: AffiliateActivityItem[] = [];
  for (const c of params.recentClicks.slice(0, 6)) {
    activities.push({
      id: `clk-${c.id}`,
      kind: 'click',
      titleId: `Klik affiliate pada ${c.linkCode}`,
      titleEn: `Affiliate click on ${c.linkCode}`,
      detailId: `Pengunjung membuka tautan promosi Anda.`,
      detailEn: `Visitor opened your promotional link.`,
      createdAt: c.createdAt,
    });
  }
  for (const o of params.orders.slice(0, 6)) {
    const isDone = o.orderStatus === 'completed' || o.orderStatus === 'delivered';
    const isPaid = o.paymentStatus === 'paid';
    activities.push({
      id: `ord-${o.id}`,
      kind: isDone ? 'order_done' : isPaid ? 'order_paid' : 'order_in',
      titleId: isDone
        ? `Pesanan selesai ${o.orderNumber}`
        : isPaid
          ? `Pesanan dibayar ${o.orderNumber}`
          : `Pesanan referral masuk ${o.orderNumber}`,
      titleEn: isDone
        ? `Order completed ${o.orderNumber}`
        : isPaid
          ? `Order paid ${o.orderNumber}`
          : `Referral order ${o.orderNumber}`,
      detailId: o.productsSummary
        ? `${o.productsSummary} · Total transaksi tercatat`
        : 'Pesanan produk fisik melalui tautan Anda',
      detailEn: o.productsSummary
        ? `${o.productsSummary} · Attributed order`
        : 'Physical product order via your link',
      amount: o.totalAmount,
      createdAt: o.createdAt,
    });
  }
  for (const cm of params.commissions.slice(0, 6)) {
    const isAdj = cm.status === 'reversed' || cm.status === 'cancelled';
    activities.push({
      id: `com-${cm.id}`,
      kind: isAdj ? 'commission_adjusted' : 'commission_recorded',
      titleId: isAdj
        ? `Komisi disesuaikan / dibatalkan (${cm.commissionNumber})`
        : `Komisi tercatat (${cm.commissionNumber})`,
      titleEn: isAdj
        ? `Commission adjusted / cancelled (${cm.commissionNumber})`
        : `Commission recorded (${cm.commissionNumber})`,
      detailId: `Sumber order ${cm.sourceOrderNumber} · Status: ${cm.status.toUpperCase()}`,
      detailEn: `Source order ${cm.sourceOrderNumber} · Status: ${cm.status.toUpperCase()}`,
      amount: cm.commissionAmount,
      createdAt: cm.calculatedAt,
    });
  }

  activities.sort((a, b) => parseTime(b.createdAt) - parseTime(a.createdAt));

  return {
    periodClicks: clicksInRange.length,
    periodOrders: ordersInRange.length,
    periodSalesAmount: ordersInRange.reduce((s, o) => s + Number(o.totalAmount || 0), 0),
    periodCommissionAmount: commsInRange.reduce((s, c) => s + Number(c.commissionAmount || 0), 0),
    chartSeries: buckets,
    topClickedLinks,
    topSellingLinks,
    recentActivities: activities.slice(0, 8),
  };
}

export type MemberRoleStatusCode =
  | 'belum_mengajukan'
  | 'pengajuan_diproses'
  | 'perlu_perbaikan'
  | 'disetujui'
  | 'menunggu_pembayaran'
  | 'aktif'
  | 'ditolak'
  | 'dinonaktifkan';

export interface MemberRoleStatusItem {
  roleCode: 'customer_member' | 'reseller' | 'dgoinks_hub' | 'supplier';
  titleId: string;
  titleEn: string;
  statusCode: MemberRoleStatusCode;
  statusLabelId: string;
  statusLabelEn: string;
  canAccessWorkspace: boolean;
  canApplyOrEdit: boolean;
  reason?: string | null;
}

const MEMBER_ROLE_STATUS_LABELS: Record<
  MemberRoleStatusCode,
  { id: string; en: string }
> = {
  belum_mengajukan: { id: 'Belum mengajukan', en: 'Not applied yet' },
  pengajuan_diproses: { id: 'Pengajuan diproses', en: 'Application in progress' },
  perlu_perbaikan: { id: 'Perlu perbaikan', en: 'Revision required' },
  disetujui: { id: 'Disetujui', en: 'Approved' },
  menunggu_pembayaran: { id: 'Menunggu pembayaran', en: 'Awaiting payment' },
  aktif: { id: 'Aktif', en: 'Active' },
  ditolak: { id: 'Ditolak', en: 'Rejected' },
  dinonaktifkan: { id: 'Dinonaktifkan', en: 'Deactivated' },
};

function mapUnifiedToMemberRoleStatus(
  unifiedStatus: string | null | undefined,
  activationStatus?: string | null
): MemberRoleStatusCode {
  if (activationStatus === 'SUSPENDED' || activationStatus === 'REVOKED') {
    return 'dinonaktifkan';
  }
  if (activationStatus === 'ACTIVE' || unifiedStatus === 'ACTIVE') {
    return 'aktif';
  }
  switch (unifiedStatus) {
    case 'DRAFT':
    case 'SUBMITTED':
    case 'UNDER_REVIEW':
    case 'PAYMENT_VERIFIED':
      return 'pengajuan_diproses';
    case 'REVISION_REQUIRED':
      return 'perlu_perbaikan';
    case 'APPROVED':
      return 'disetujui';
    case 'APPROVED_PENDING_PAYMENT':
    case 'PAYMENT_PENDING':
      return 'menunggu_pembayaran';
    case 'REJECTED':
      return 'ditolak';
    case 'SUSPENDED':
    case 'REVOKED':
      return 'dinonaktifkan';
    default:
      return 'belum_mengajukan';
  }
}

export function resolveMemberRoleStatuses(params: {
  accountStatus: string;
  roleCode: string;
  secondaryRoles?: string[];
  activePartnerRoles?: string[];
  partnerTierMemberships?: Array<{
    partnerTier: string;
    activationStatus: string;
  }>;
  applications?: Array<{
    partnershipTier: string;
    reviewStatus?: string | null;
    applicationStatus?: string | null;
    activationStatus?: string | null;
    reviewNotes?: string | null;
    statusReason?: string | null;
    createdAt?: string | null;
  }>;
}): MemberRoleStatusItem[] {
  const activeSet = new Set(params.activePartnerRoles ?? []);
  const secondarySet = new Set(params.secondaryRoles ?? []);
  const membershipByTier = new Map<string, { partnerTier: string; activationStatus: string }>();
  for (const m of params.partnerTierMemberships ?? []) {
    membershipByTier.set(m.partnerTier, m);
  }

  const latestAppByTier = new Map<
    string,
    NonNullable<typeof params.applications>[number]
  >();
  for (const app of params.applications ?? []) {
    const existing = latestAppByTier.get(app.partnershipTier);
    if (!existing) {
      latestAppByTier.set(app.partnershipTier, app);
    }
  }

  const customerStatus: MemberRoleStatusCode =
    params.accountStatus === 'suspended'
      ? 'dinonaktifkan'
      : params.accountStatus === 'pending_verification'
        ? 'pengajuan_diproses'
        : 'aktif';

  const tiers: Array<{
    roleCode: 'reseller' | 'dgoinks_hub' | 'supplier';
    titleId: string;
    titleEn: string;
  }> = [
    { roleCode: 'reseller', titleId: 'Affiliate Reseller', titleEn: 'Affiliate Reseller' },
    { roleCode: 'dgoinks_hub', titleId: 'Kemitraan DGOINKS HUB', titleEn: 'DGOINKS HUB Partner' },
    { roleCode: 'supplier', titleId: 'Supplier / Mitra UMKM', titleEn: 'Supplier / MSME Partner' },
  ];

  const items: MemberRoleStatusItem[] = [
    {
      roleCode: 'customer_member',
      titleId: 'Customer Member',
      titleEn: 'Customer Member',
      statusCode: customerStatus,
      statusLabelId: MEMBER_ROLE_STATUS_LABELS[customerStatus].id,
      statusLabelEn: MEMBER_ROLE_STATUS_LABELS[customerStatus].en,
      canAccessWorkspace: customerStatus === 'aktif',
      canApplyOrEdit: false,
      reason: null,
    },
  ];

  for (const t of tiers) {
    const mem = membershipByTier.get(t.roleCode);
    const app = latestAppByTier.get(t.roleCode);
    let statusCode: MemberRoleStatusCode = 'belum_mengajukan';

    if (mem) {
      if (mem.activationStatus === 'SUSPENDED' || mem.activationStatus === 'REVOKED') {
        statusCode = 'dinonaktifkan';
      } else if (mem.activationStatus === 'ACTIVE') {
        statusCode = 'aktif';
      }
    }

    if (statusCode === 'belum_mengajukan' && app) {
      const unifiedAppStatus =
        app.applicationStatus || normalizeLegacyReviewToUnified(app.reviewStatus ?? '');
      statusCode = mapUnifiedToMemberRoleStatus(
        unifiedAppStatus,
        app.activationStatus
      );
    }

    if (
      statusCode === 'belum_mengajukan' &&
      (activeSet.has(t.roleCode) ||
        params.roleCode === t.roleCode ||
        secondarySet.has(t.roleCode))
    ) {
      statusCode = 'aktif';
    }

    items.push({
      roleCode: t.roleCode,
      titleId: t.titleId,
      titleEn: t.titleEn,
      statusCode,
      statusLabelId: MEMBER_ROLE_STATUS_LABELS[statusCode].id,
      statusLabelEn: MEMBER_ROLE_STATUS_LABELS[statusCode].en,
      canAccessWorkspace: statusCode === 'aktif',
      canApplyOrEdit:
        statusCode === 'belum_mengajukan' ||
        statusCode === 'perlu_perbaikan' ||
        statusCode === 'ditolak' ||
        statusCode === 'pengajuan_diproses' ||
        statusCode === 'menunggu_pembayaran',
      reason: app?.statusReason ?? app?.reviewNotes ?? null,
    });
  }

  return items;
}


