import type { PartnershipTierCode, RoleCode } from './ecosystem';

export const AFFILIATE_RESELLER_REGISTRATION_FEE_IDR = 50000;
export const AFFILIATE_RESELLER_AGREEMENT_VERSION = '2026.1';

export const ACTIVE_PARTNERSHIP_TIERS = [
  'reseller',
  'dgoinks_hub',
  'distributor',
  'supplier',
] as const;

export type ActivePartnershipTierCode = (typeof ACTIVE_PARTNERSHIP_TIERS)[number];

export const APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'REVISION_REQUIRED',
  'APPROVED',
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
  { id: 'pm_distributors', labelEn: 'Distributor Applications', labelId: 'Pengajuan Distributor' },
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
  distributor: {
    code: 'distributor',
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
    status === 'REVISION_REQUIRED'
  );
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
  if (params.applicationStatus !== 'SUBMITTED' && params.applicationStatus !== 'UNDER_REVIEW') {
    return {
      allowed: false,
      reason: `Pengajuan harus berada pada status SUBMITTED atau UNDER_REVIEW (saat ini: ${params.applicationStatus}).`,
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
  if (params.applicationStatus !== 'APPROVED') {
    return { allowed: false, reason: 'Mitra hanya dapat diaktifkan setelah pengajuan berstatus APPROVED.' };
  }
  if (requiresRegistrationFee(params.tier) && params.paymentStatus !== 'PAID') {
    return {
      allowed: false,
      reason: 'Affiliate Reseller hanya dapat diaktifkan setelah pembayaran Rp50.000 berstatus PAID.',
    };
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
    distributor: { id: 'Dashboard Distributor', en: 'Distributor Dashboard' },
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
  lang: 'id' | 'en' = 'id'
): string {
  const s = (status ?? 'SUBMITTED').toUpperCase();
  if (lang === 'en') {
    const map: Record<string, string> = {
      DRAFT: 'Draft',
      SUBMITTED: 'Submitted',
      UNDER_REVIEW: 'Under Review',
      REVISION_REQUIRED: 'Revision Required',
      APPROVED: 'Approved',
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
    APPROVED: 'Disetujui',
    REJECTED: 'Ditolak',
    CANCELLED: 'Dibatalkan',
  };
  return map[s] ?? s;
}

export function formatUnifiedPaymentStatus(
  status: string | null | undefined,
  lang: 'id' | 'en' = 'id'
): string {
  const s = (status ?? 'NOT_REQUIRED').toUpperCase();
  if (lang === 'en') {
    const map: Record<string, string> = {
      NOT_REQUIRED: 'No Fee Required',
      UNPAID: 'Unpaid (Rp50.000)',
      PENDING: 'Pending Verification',
      PAID: 'Paid & Verified',
      FAILED: 'Failed',
      REFUNDED: 'Refunded',
    };
    return map[s] ?? s;
  }
  const map: Record<string, string> = {
    NOT_REQUIRED: 'Tanpa Biaya',
    UNPAID: 'Belum Dibayar (Rp50.000)',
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
        return st === 'SUBMITTED' || st === 'UNDER_REVIEW' || (!r.applicationStatus && r.reviewStatus === 'pending_review');
      });
    case 'pm_revisions':
      return rows.filter((r) => getAppStatus(r) === 'REVISION_REQUIRED' || r.reviewStatus === 'revision_required');
    case 'pm_approved':
      return rows.filter((r) => getAppStatus(r) === 'APPROVED' || r.reviewStatus === 'approved');
    case 'pm_rejected':
      return rows.filter((r) => getAppStatus(r) === 'REJECTED' || r.reviewStatus === 'rejected');
    case 'pm_payments':
      return rows.filter((r) => r.partnershipTier === 'reseller' && getPayStatus(r) !== 'NOT_REQUIRED');
    case 'pm_activation':
      return rows.filter((r) => {
        const appSt = getAppStatus(r);
        const actSt = getActStatus(r);
        return appSt === 'APPROVED' || actSt === 'ACTIVE' || actSt === 'PENDING_ACTIVATION' || actSt === 'SUSPENDED' || actSt === 'REVOKED';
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
