import {
  PARTNERSHIP_TIERS,
  isValidEmail,
  type PartnershipTierCode,
  type RoleCode,
  type ValidationResult,
} from './ecosystem';

export interface Prompt3RegistrationInput {
  fullName: string;
  email: string;
  phoneWhatsapp: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
  acceptPrivacy?: boolean;
  referralMemberId?: string;
  preferredCity?: string;
}

export interface Prompt3LoginInput {
  identifier: string; // Email, verified WhatsApp number, or Member ID (e.g. ID00001)
  password: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
  confirmNewPassword: string;
}

export interface ResetPasswordInput {
  token: string;
  newPassword: string;
  confirmNewPassword: string;
}

export interface PartnerCategoryFieldSpec {
  key: string;
  label: string;
  placeholder: string;
  required: boolean;
}

export const PARTNER_CATEGORY_SPECIFIC_FIELDS: Record<
  PartnershipTierCode,
  PartnerCategoryFieldSpec[]
> = {
  reseller: [
    {
      key: 'promotionChannel',
      label: 'Primary Promotion & Affiliate Channel',
      placeholder: 'e.g. WhatsApp community, Instagram, TikTok, or wellness blog',
      required: true,
    },
    {
      key: 'audienceRegion',
      label: 'Primary Audience Region',
      placeholder: 'e.g. Greater Jakarta, Bandung, or nationwide',
      required: false,
    },
  ],
  dgoinks_hub: [
    {
      key: 'storageCapacityDesc',
      label: 'Dedicated Storage Space & Capacity',
      placeholder: 'e.g. 25 sqm temperature-controlled dry storage room',
      required: true,
    },
    {
      key: 'operatingSchedule',
      label: 'Target Pickup & Hub Coordination Hours',
      placeholder: 'e.g. Mon–Sat, 09:00–17:00 WIB',
      required: true,
    },
  ],
  distributor: [
    {
      key: 'warehouseCoverage',
      label: 'Regional Warehouse & Logistics Capability',
      placeholder: 'e.g. Commercial warehouse in Surabaya with regional delivery vans',
      required: true,
    },
    {
      key: 'serviceProvinces',
      label: 'Target Service Cities / Provinces',
      placeholder: 'e.g. East Java & Bali distribution corridor',
      required: true,
    },
  ],
  supplier: [
    {
      key: 'supplyCategory',
      label: 'Supplied Material or Product Category',
      placeholder: 'e.g. Cold-pressed herbal oils, raw ginger extract, or finished halal skincare',
      required: true,
    },
    {
      key: 'productionCapacity',
      label: 'Monthly Production & Quality Certification Scope',
      placeholder: 'e.g. 2,000 units/month with Halal MUI & BPOM readiness',
      required: true,
    },
  ],
  strategic_partner: [],
};

export interface Prompt3PartnerApplicationInput {
  applicantName: string;
  companyOrStoreName: string;
  email: string;
  phoneWhatsapp: string;
  cityProvince: string;
  district: string;
  partnershipTier: PartnershipTierCode | '';
  businessSummary: string;
  applicantMemberId?: string;
  acceptTerms: boolean;
  businessDetails?: Record<string, string>;
}

const MEMBER_ID_PATTERN = /^ID\d{5,}$/i;

export function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length >= 9) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

export function isStrongPassword(password: string): { valid: boolean; reason?: string } {
  if (password.length < 8) {
    return { valid: false, reason: 'Password must be at least 8 characters long.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: 'Password must contain at least one lowercase letter.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: 'Password must contain at least one uppercase letter.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: 'Password must contain at least one number.' };
  }
  return { valid: true };
}

export function normalizeLoginIdentifier(raw: string): {
  type: 'member_id' | 'email' | 'phone' | 'invalid';
  value: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { type: 'invalid', value: '' };
  if (MEMBER_ID_PATTERN.test(trimmed)) {
    return { type: 'member_id', value: trimmed.toUpperCase() };
  }
  if (isValidEmail(trimmed)) {
    return { type: 'email', value: trimmed.toLowerCase() };
  }
  if (/^[+0-9\s().-]{9,22}$/.test(trimmed)) {
    const digits = normalizePhoneDigits(trimmed);
    if (digits.length >= 9 && digits.length <= 16) {
      return { type: 'phone', value: digits };
    }
  }
  return { type: 'invalid', value: trimmed };
}

export function validatePrompt3RegistrationInput(
  input: Prompt3RegistrationInput
): ValidationResult<Prompt3RegistrationInput> {
  const errors: Partial<Record<keyof Prompt3RegistrationInput, string>> = {};

  if (input.fullName.trim().length < 2) {
    errors.fullName = 'Please enter your full name (at least 2 characters).';
  }
  if (!isValidEmail(input.email)) {
    errors.email = 'Please enter a valid email address.';
  }

  const digits = normalizePhoneDigits(input.phoneWhatsapp);
  if (digits.length < 9 || digits.length > 16) {
    errors.phoneWhatsapp = 'Please enter a valid mobile / WhatsApp number (9–15 digits).';
  }

  const pwCheck = isStrongPassword(input.password);
  if (!pwCheck.valid) {
    errors.password = pwCheck.reason;
  }

  if (input.confirmPassword !== input.password) {
    errors.confirmPassword = 'Password confirmation does not match.';
  }

  if (input.acceptTerms !== true) {
    errors.acceptTerms = 'Anda wajib menyetujui Syarat & Ketentuan DGOINKS.';
  }

  if (input.acceptPrivacy === false) {
    errors.acceptPrivacy = 'Anda wajib menyetujui Kebijakan Privasi DGOINKS.';
  }

  const ref = (input.referralMemberId ?? '').trim();
  if (ref.length > 0 && !MEMBER_ID_PATTERN.test(ref)) {
    errors.referralMemberId = 'Referral Member ID must follow the official format (e.g. ID00001).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validatePrompt3LoginInput(
  input: Prompt3LoginInput
): ValidationResult<Prompt3LoginInput> {
  const errors: Partial<Record<keyof Prompt3LoginInput, string>> = {};
  const parsed = normalizeLoginIdentifier(input.identifier);
  if (parsed.type === 'invalid') {
    errors.identifier =
      'Masukkan email, nomor WhatsApp aktif yang terverifikasi, atau ID Member (mis. ID00001).';
  }
  if (!input.password) {
    errors.password = 'Please enter your password.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateChangePasswordInput(
  input: ChangePasswordInput
): ValidationResult<ChangePasswordInput> {
  const errors: Partial<Record<keyof ChangePasswordInput, string>> = {};
  if (!input.currentPassword) {
    errors.currentPassword = 'Enter your current password.';
  }
  const pwCheck = isStrongPassword(input.newPassword);
  if (!pwCheck.valid) {
    errors.newPassword = pwCheck.reason;
  } else if (input.newPassword === input.currentPassword) {
    errors.newPassword = 'New password must differ from your current password.';
  }
  if (input.confirmNewPassword !== input.newPassword) {
    errors.confirmNewPassword = 'New password confirmation does not match.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateResetPasswordInput(
  input: ResetPasswordInput
): ValidationResult<ResetPasswordInput> {
  const errors: Partial<Record<keyof ResetPasswordInput, string>> = {};
  if (input.token.trim().length < 10) {
    errors.token = 'Enter a valid password reset token.';
  }
  const pwCheck = isStrongPassword(input.newPassword);
  if (!pwCheck.valid) {
    errors.newPassword = pwCheck.reason;
  }
  if (input.confirmNewPassword !== input.newPassword) {
    errors.confirmNewPassword = 'New password confirmation does not match.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validatePrompt3PartnerApplication(
  input: Prompt3PartnerApplicationInput
): ValidationResult<Prompt3PartnerApplicationInput> {
  const errors: Partial<Record<keyof Prompt3PartnerApplicationInput, string>> = {};

  if (input.applicantName.trim().length < 2) {
    errors.applicantName = 'Please enter the applicant full name (at least 2 characters).';
  }
  if (input.companyOrStoreName.trim().length < 2) {
    errors.companyOrStoreName = 'Please enter your business, store, or hub name.';
  }
  if (!isValidEmail(input.email)) {
    errors.email = 'Please provide a valid email address.';
  }
  const phoneDigits = normalizePhoneDigits(input.phoneWhatsapp);
  if (phoneDigits.length < 9) {
    errors.phoneWhatsapp = 'Please provide a valid WhatsApp or mobile number.';
  }
  if (input.cityProvince.trim().length < 2) {
    errors.cityProvince = 'Please specify your city / province.';
  }
  if (input.district.trim().length < 2) {
    errors.district = 'Please specify your district or sub-district area.';
  }

  const allowedTiers = new Set<string>(PARTNERSHIP_TIERS.map((t) => t.code));
  if (!input.partnershipTier || !allowedTiers.has(input.partnershipTier)) {
    errors.partnershipTier = 'Please select a valid partnership category.';
  } else {
    const specs = PARTNER_CATEGORY_SPECIFIC_FIELDS[input.partnershipTier as PartnershipTierCode];
    const details = input.businessDetails ?? {};
    for (const spec of specs) {
      const val =
        input.partnershipTier === 'reseller' && spec.key === 'promotionChannel'
          ? (details.promotionChannel ?? details.salesChannel ?? '').trim()
          : (details[spec.key] ?? '').trim();
      if (spec.required && !val) {
        errors.businessDetails = `Please complete "${spec.label}" for the selected partnership category.`;
        break;
      }
    }
  }

  if (input.businessSummary.trim().length < 15) {
    errors.businessSummary = 'Please provide at least 15 characters describing your operational capability.';
  }

  if (input.applicantMemberId && input.applicantMemberId.trim().length > 0 && !MEMBER_ID_PATTERN.test(input.applicantMemberId.trim())) {
    errors.applicantMemberId = 'Member ID must match official format (e.g. ID00001).';
  }

  if (input.acceptTerms !== true) {
    errors.acceptTerms = 'Please confirm agreement to DGOINKS partnership application terms.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export type PortalDashboardKind =
  | 'customer_member'
  | 'reseller'
  | 'dgoinks_hub'
  | 'distributor'
  | 'supplier'
  | 'strategic_partner';

export function resolveActivePartnerDashboardKind(
  roleCode: RoleCode,
  partnerVerificationStatus?: string | null
): PortalDashboardKind {
  if (
    (roleCode === 'reseller' ||
      roleCode === 'dgoinks_hub' ||
      roleCode === 'distributor' ||
      roleCode === 'supplier' ||
      roleCode === 'strategic_partner') &&
    partnerVerificationStatus === 'approved'
  ) {
    return roleCode;
  }
  return 'customer_member';
}

export function canReviewPartnerApplications(roleCode: RoleCode): boolean {
  return roleCode === 'admin' || roleCode === 'super_admin';
}

export function canApproveOwnApplication(
  actorUserId: string,
  actorEmail: string,
  applicationUserId: string | null | undefined,
  applicationEmail: string
): boolean {
  if (applicationUserId && applicationUserId === actorUserId) return false;
  if (applicationEmail.trim().toLowerCase() === actorEmail.trim().toLowerCase()) return false;
  return true;
}

export function maskEmailForVerificationDisplay(email: string): string {
  const trimmed = email.trim();
  const [local, domain] = trimmed.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export function formatReviewStatusLabel(status: string, lang: 'id' | 'en' = 'en'): string {
  if (lang === 'id') {
    switch (status) {
      case 'application_submitted':
      case 'pending_review':
        return 'Pengajuan Diterima';
      case 'under_review':
        return 'Sedang Ditinjau';
      case 'revision_required':
        return 'Perlu Revisi';
      case 'approved':
        return 'Disetujui';
      case 'active':
        return 'Aktif';
      case 'rejected':
        return 'Ditolak';
      default:
        return status.replace(/_/g, ' ');
    }
  }
  switch (status) {
    case 'application_submitted':
    case 'pending_review':
      return 'Application Submitted';
    case 'under_review':
      return 'Under Review';
    case 'revision_required':
      return 'Revision Required';
    case 'approved':
      return 'Approved';
    case 'active':
      return 'Active';
    case 'rejected':
      return 'Rejected';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function getLocalizedPartnerCategoryFields(
  tier: PartnershipTierCode,
  lang: 'id' | 'en' = 'id'
): PartnerCategoryFieldSpec[] {
  if (lang === 'en') {
    return PARTNER_CATEGORY_SPECIFIC_FIELDS[tier];
  }
  const mapId: Record<PartnershipTierCode, PartnerCategoryFieldSpec[]> = {
    reseller: [
      {
        key: 'promotionChannel',
        label: 'Saluran Promosi & Afiliasi Utama',
        placeholder: 'Contoh: Grup WhatsApp komunitas, Instagram, TikTok, atau edukasi produk keluarga',
        required: true,
      },
      {
        key: 'audienceRegion',
        label: 'Jangkauan Wilayah Audiens',
        placeholder: 'Contoh: Jabodetabek, Bandung, atau seluruh Indonesia',
        required: false,
      },
    ],
    dgoinks_hub: [
      {
        key: 'storageCapacityDesc',
        label: 'Ruang & Kapasitas Penyimpanan Khusus',
        placeholder: 'Contoh: Ruang penyimpanan kering suhu terjaga luas 25 m2',
        required: true,
      },
      {
        key: 'operatingSchedule',
        label: 'Jam Layanan Pengambilan & Koordinasi Hub',
        placeholder: 'Contoh: Senin–Sabtu, 09.00–17.00 WIB',
        required: true,
      },
    ],
    distributor: [
      {
        key: 'warehouseCoverage',
        label: 'Kapasitas Gudang & Logistik Wilayah',
        placeholder: 'Contoh: Gudang komersial di Surabaya lengkap dengan armada pengiriman',
        required: true,
      },
      {
        key: 'serviceProvinces',
        label: 'Wilayah Kota / Provinsi Layanan',
        placeholder: 'Contoh: Koridor distribusi Jawa Timur & Bali',
        required: true,
      },
    ],
    supplier: [
      {
        key: 'supplyCategory',
        label: 'Kategori Bahan Baku atau Produk Jadi',
        placeholder: 'Contoh: Minyak herbal alami, ekstrak rimpang organik, atau produk jadi halal',
        required: true,
      },
      {
        key: 'productionCapacity',
        label: 'Kapasitas Produksi Bulanan & Sertifikasi Mutu',
        placeholder: 'Contoh: 2.000 unit/bulan dengan sertifikasi Halal MUI & BPOM',
        required: true,
      },
    ],
    strategic_partner: [],
  };
  return mapId[tier];
}

