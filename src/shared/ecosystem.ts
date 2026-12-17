export type AppRoute =
  | 'home'
  | 'about'
  | 'commitment'
  | 'products'
  | 'categories'
  | 'ingredients'
  | 'locations'
  | 'partnership'
  | 'contact'
  | 'faq'
  | 'privacy'
  | 'terms'
  | 'shipping-policy'
  | 'return-policy'
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'portal'
  | 'admin'
  | 'checkout'
  | 'track'
  | 'verify'
  | 'forbidden'
  | 'not-found';

export type PartnershipTierCode =
  | 'reseller'
  | 'dgoinks_hub'
  | 'distributor'
  | 'supplier'
  | 'strategic_partner';

export type RoleCode =
  | 'guest_customer'
  | 'customer_member'
  | 'reseller'
  | 'dgoinks_hub'
  | 'distributor'
  | 'supplier'
  | 'strategic_partner'
  | 'inventory_manager'
  | 'warehouse_manager'
  | 'procurement_officer'
  | 'order_manager'
  | 'finance_officer'
  | 'reporting_officer'
  | 'director'
  | 'ceo'
  | 'admin'
  | 'super_admin';

export type ProductSortOption = 'featured' | 'newest' | 'name_asc' | 'price_asc' | 'price_desc';

export interface HomepageBannerRecord {
  id: string;
  title: string;
  subtitle: string | null;
  eyebrow: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  imageUrl: string | null;
  placement: string;
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  updatedAt?: string;
}

export interface PublicPageRecord {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  summary: string | null;
  contentBody: string;
  heroImageUrl: string | null;
  isPublished: boolean;
  updatedAt?: string;
}

export interface WebsiteSectionContent {
  sectionKey: string;
  title: string | null;
  subtitle: string | null;
  body: Record<string, unknown>;
  isPublished: boolean;
  updatedAt?: string;
}

export interface PublicHubLocationRecord {
  id: string;
  partnerCode: string;
  partnerTier: 'dgoinks_hub';
  businessName: string;
  cityProvince: string;
  publicAddress: string | null;
  publicContact: string | null;
  operatingHours: string | null;
  latitude: number | null;
  longitude: number | null;
  supportsPickup: boolean;
  supportsLocalDelivery: boolean;
  warehouseName: string | null;
  availableSkuCount: number;
}

export interface ServerCartItemRecord {
  id: string;
  productId: string;
  variantId: string | null;
  variantKey: string;
  slug: string;
  sku: string | null;
  name: string;
  imageUrl: string | null;
  unitLabel: string | null;
  quantity: number;
  unitPriceAmount: number;
  lineTotalAmount: number;
  priceTier: string;
  currency: string;
  availableStock: number | null;
  inStock: boolean;
  stockAdjusted: boolean;
  note: string | null;
}

export interface ServerCartSummary {
  cartId: string | null;
  currency: string;
  items: ServerCartItemRecord[];
  itemCount: number;
  subtotalAmount: number;
  hasStockWarnings: boolean;
  warnings: string[];
  affiliateCode: string | null;
}

export interface PublicSeoConfig {
  googleSiteVerification: string | null;
  ga4MeasurementId: string | null;
  defaultMetaTitle: string | null;
  defaultMetaDescription: string | null;
}

export interface RoleArchitectureItem {
  code: RoleCode;
  label: string;
  tierGroup: string;
  publiclyRegistrable: boolean;
  requiresAdminApproval: boolean;
  summary: string;
}

export interface PartnershipTierDefinition {
  code: PartnershipTierCode;
  title: string;
  subtitle: string;
  operationalRole: string;
  accentColor: 'green' | 'blue' | 'purple' | 'teal';
  description: string;
  responsibilities: string[];
  requirements: string[];
  approvalRule: string;
}

export interface ProductCategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl?: string | null;
  status?: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProductVariantSummary {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  variantName: string;
  optionType: string | null;
  optionValue: string | null;
  weightVolumeLabel: string | null;
  status: string;
  sortOrder: number;
}

export interface ProductTierPriceSummary {
  id: string;
  productId: string;
  variantId: string | null;
  priceType: string;
  amount: number;
  currency: string;
  minQty: number;
  isActive: boolean;
}

export interface ProductRecord {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  slug: string;
  sku: string | null;
  name: string;
  shortDescription: string | null;
  description: string | null;
  naturalIngredients: string | null;
  nutritionInfo: string | null;
  verifiedBenefits: string | null;
  intendedUse: string | null;
  packagingInfo: string | null;
  storageInstructions: string | null;
  originInfo: string | null;
  halalReference: string | null;
  unitLabel: string | null;
  weightVolumeLabel?: string | null;
  priceAmount: number | null;
  currency: string;
  imageUrl: string | null;
  galleryImages: string[];
  availableStock: number | null;
  variants?: ProductVariantSummary[];
  tierPrices?: ProductTierPriceSummary[];
  status: string;
  isFeatured: boolean;
  affiliateEligible?: boolean;
  commissionRateBps?: number | null;
  commissionCalculationBasis?: string;
  commissionEligibilityStatus?: string;
  verifiedHppAmount?: number | null;
  archivedAt?: string | null;
  createdAt?: string;
}

export interface PublicPartnerLocation {
  id: string;
  partnerCode: string;
  partnerTier: PartnershipTierCode;
  businessName: string;
  cityProvince: string;
  publicAddress: string | null;
  publicContact: string | null;
  operatingHours: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface RawPartnerDirectoryRow {
  id: string;
  partnerCode: string;
  partnerTier: string;
  businessName: string;
  cityProvince: string;
  verificationStatus: string;
  isPublicListed: boolean;
  publicAddress: string | null;
  publicContact: string | null;
  operatingHours: string | null;
  latitude: string | null;
  longitude: string | null;
  // Sensitive fields that must never be leaked by public serializer
  userId?: string;
  contactPerson?: string;
  phoneWhatsapp?: string;
}

export interface FaqRecord {
  id: string;
  category: string;
  question: string;
  answer: string;
  sortOrder: number;
}

export interface PartnerApplicationInput {
  applicantName: string;
  companyOrStoreName: string;
  email: string;
  phoneWhatsapp: string;
  cityProvince: string;
  partnershipTier: PartnershipTierCode | '';
  businessSummary: string;
}

export interface ContactInquiryInput {
  senderName: string;
  senderEmail: string;
  organization: string;
  subject: string;
  message: string;
}

export interface ValidationResult<T> {
  valid: boolean;
  errors: Partial<Record<keyof T, string>>;
}

export interface AuthRegisterInput {
  fullName: string;
  email: string;
  phoneWhatsapp: string;
  password: string;
}

export interface AuthLoginInput {
  email: string;
  password: string;
}

export interface AddressInput {
  label: string;
  recipientName: string;
  phoneWhatsapp: string;
  streetLine: string;
  district: string;
  city: string;
  province: string;
  postalCode: string;
}

export interface AddressRecord extends AddressInput {
  id: string;
  isDefault: boolean;
  createdAt: string;
}

export interface CustomerProfileRecord {
  id: string;
  preferredCity: string | null;
  preferredHubId: string | null;
  notes: string | null;
}

export interface PartnerProfileSummary {
  id: string;
  partnerCode: string;
  partnerTier: PartnershipTierCode;
  businessName: string;
  contactPerson: string;
  phoneWhatsapp: string;
  cityProvince: string;
  verificationStatus: string;
  isPublicListed: boolean;
  publicAddress: string | null;
  publicContact: string | null;
  operatingHours: string | null;
  latitude: string | null;
  longitude: string | null;
  approvedAt: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountHolder?: string | null;
  activePackageId?: string | null;
  activePackageOrderId?: string | null;
  packageNameSnapshot?: string | null;
  packageExpiresAt?: string | null;
}

export interface AuthenticatedUser {
  id: string;
  memberId: string;
  email: string;
  fullName: string;
  phoneWhatsapp: string | null;
  roleCode: RoleCode;
  roleLabel: string;
  secondaryRoles: RoleCode[];
  referredByMemberId: string | null;
  referredByName: string | null;
  directReferralCount: number;
  emailVerified: boolean;
  phoneVerified?: boolean;
  verificationToken: string | null;
  profilePhotoUrl: string | null;
  acceptedTermsAt: string | null;
  acceptedPrivacyAt?: string | null;
  accountStatus: string;
  lastLoginAt: string | null;
  createdAt: string;
  customerProfile: CustomerProfileRecord | null;
  userProfile?: {
    streetAddress: string | null;
    district: string | null;
    city: string | null;
    province: string | null;
    postalCode: string | null;
    bio: string | null;
  } | null;
  verificationChannels?: {
    emailStatus: string;
    whatsappStatus: string;
    emailConfigured: boolean;
    whatsappConfigured: boolean;
  };
  partnerProfile: PartnerProfileSummary | null;
  activePartnerRoles?: RoleCode[];
  partnerTierMemberships?: Array<{
    id: string;
    partnerTier: PartnershipTierCode;
    partnerCode: string;
    businessName: string;
    cityProvince: string;
    activationStatus: string;
    approvedAt: string | null;
    activatedAt: string | null;
  }>;
  affiliateProfile?: {
    id: string;
    affiliateCode: string;
    activationStatus: string;
    totalClicks: number;
    totalOrders: number;
    totalAttributedSales: number;
    totalCommissionEarned: number;
    totalCommissionPaid: number;
  } | null;
  supplierProfile?: {
    id: string;
    code: string;
    name: string;
    verificationStatus: string;
    status: string;
  } | null;
  organizations?: Array<{
    id: string;
    name: string;
    entityType: string;
    nibNumber: string | null;
    npwpNumber: string | null;
    cityProvince: string | null;
  }>;
}

export interface PartnerApprovalHistoryRecord {
  id: string;
  applicationId: string;
  fromStatus: string | null;
  toStatus: string;
  decisionReason: string | null;
  actorUserId: string | null;
  actorEmail: string | null;
  createdAt: string;
}

export interface PartnerApplicationRecord {
  id: string;
  userId?: string | null;
  applicantMemberId?: string | null;
  applicantName: string;
  companyOrStoreName: string;
  email: string;
  phoneWhatsapp: string;
  cityProvince: string;
  district?: string | null;
  partnershipTier: PartnershipTierCode;
  businessSummary: string;
  businessDetailsJson?: string | null;
  acceptedTermsAt?: string | null;
  reviewStatus: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  history?: PartnerApprovalHistoryRecord[];
}

export interface ContactInquiryRecord {
  id: string;
  senderName: string;
  senderEmail: string;
  organization: string | null;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  targetTable: string;
  targetId: string | null;
  detailsJson: string | null;
  createdAt: string;
}

export interface AdminUserRecord {
  id: string;
  memberId: string | null;
  email: string;
  fullName: string;
  phoneWhatsapp: string | null;
  roleCode: RoleCode;
  roleLabel: string;
  emailVerified: boolean;
  referredByMemberId: string | null;
  accountStatus: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface InventoryStockRecord {
  id: string;
  productId: string;
  productName: string;
  partnerProfileId: string | null;
  locationLabel: string;
  quantityAvailable: number;
  quantityReserved: number;
  updatedAt: string;
}

export const ROLE_ARCHITECTURE: RoleArchitectureItem[] = [
  {
    code: 'guest_customer',
    label: 'Guest Customer',
    tierGroup: 'Public & Member',
    publiclyRegistrable: false,
    requiresAdminApproval: false,
    summary: 'Browse public company pages, partnership information, and published product catalog.',
  },
  {
    code: 'customer_member',
    label: 'Registered Customer / Member',
    tierGroup: 'Public & Member',
    publiclyRegistrable: true,
    requiresAdminApproval: false,
    summary: 'Default account baseline created on registration; does not grant partner privileges.',
  },
  {
    code: 'reseller',
    label: 'Affiliate Reseller',
    tierGroup: 'Partner Network',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Digital affiliate marketing partner promoting DGOINKS products via referral links & QR codes with zero stock purchase requirement.',
  },
  {
    code: 'dgoinks_hub',
    label: 'DGOINKS Hub',
    tierGroup: 'Partner Network',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Local operational point supporting storage, pickup coordination, dropship fulfillment, and community service.',
  },
  {
    code: 'distributor',
    label: 'Legacy Distributor (Inactive)',
    tierGroup: 'Legacy Records',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Historical regional distributor record preserved read-only for audit continuity. Not an active operational role.',
  },
  {
    code: 'supplier',
    label: 'Supplier',
    tierGroup: 'Partner Network',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Verified producer or ingredient/finished-goods supplier submitting natural products for PT AINK JAYA SEJAHTERA central procurement.',
  },
  {
    code: 'strategic_partner',
    label: 'Legacy Strategic Partner',
    tierGroup: 'Legacy Records',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Historical institutional collaborator record preserved for audit continuity.',
  },
  {
    code: 'inventory_manager',
    label: 'Inventory Manager',
    tierGroup: 'Operations Staff',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Manages stock balances, adjustments, transfers, and inventory reporting across warehouses.',
  },
  {
    code: 'warehouse_manager',
    label: 'Warehouse Manager',
    tierGroup: 'Operations Staff',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Operates assigned warehouse stock receipts, picking, packing, and transfer confirmations.',
  },
  {
    code: 'procurement_officer',
    label: 'Procurement Officer',
    tierGroup: 'Operations Staff',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Manages verified suppliers, purchase orders, and inbound goods receipts.',
  },
  {
    code: 'order_manager',
    label: 'Order Manager',
    tierGroup: 'Operations Staff',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Manages order processing, fulfillment tracking, and return inspections.',
  },
  {
    code: 'finance_officer',
    label: 'Finance Officer',
    tierGroup: 'Operations Staff',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Verifies customer payments, reviews financial performance summaries, and prepares reconciliation reports.',
  },
  {
    code: 'reporting_officer',
    label: 'Reporting Officer',
    tierGroup: 'Operations Staff',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Accesses enterprise reports, CSV exports, and read-only operational performance analytics.',
  },
  {
    code: 'director',
    label: 'Director / Management',
    tierGroup: 'Internal Governance',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Executive management role with enterprise-wide Business Intelligence, reporting, and financial oversight.',
  },
  {
    code: 'ceo',
    label: 'CEO / Direktur Utama',
    tierGroup: 'Internal Governance',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Chief Executive Officer / Direktur Utama with full executive dashboard, BI analytics, reporting, and reconciliation visibility.',
  },
  {
    code: 'admin',
    label: 'Admin',
    tierGroup: 'Internal Governance',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Internal operational team managing catalog records and reviewing partner applications. Never publicly selectable.',
  },
  {
    code: 'super_admin',
    label: 'Super Admin',
    tierGroup: 'Internal Governance',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Highest governance role enforcing server-side RBAC, audit policies, and system configuration. Never publicly selectable.',
  },
];

export const PARTNERSHIP_TIERS: PartnershipTierDefinition[] = [
  {
    code: 'reseller',
    title: 'Affiliate Reseller',
    subtitle: 'Digital Product Promotion & Level-1 Referral',
    operationalRole: 'Share product links & QR promotions (No Stock Purchase)',
    accentColor: 'green',
    description:
      'Affiliate marketing partner sharing DGOINKS product links and QR promos to earn verified Level-1 commissions on paid product orders—with a one-time Rp50.000 registration fee and zero stock purchase requirement.',
    responsibilities: [
      'Promote official DGOINKS products accurately through verified affiliate links and QR codes.',
      'Follow DGOINKS ethical communication guidelines—no spam, misleading health claims, or MLM recruitment.',
      'Receive commissions strictly on verified paid product orders (zero commission on registration fees).',
    ],
    requirements: [
      'Registered DGOINKS Member account (ID00001+) with complete profile.',
      'Agreement to Affiliate Reseller partnership terms & conditions.',
      'One-time verified registration fee of Rp50.000.',
    ],
    approvalRule: 'Requires agreement acceptance, Rp50.000 payment verification, and admin approval.',
  },
  {
    code: 'dgoinks_hub',
    title: 'DGOINKS Hub',
    subtitle: 'Local Distribution & Pickup Point',
    operationalRole: 'City/district service point, mini warehouse, pickup & POS',
    accentColor: 'teal',
    description:
      'Official local operational hub acting as mini-warehouse, pickup point, dropship fulfillment center, and customer consultation point.',
    responsibilities: [
      'Maintain clean, organized storage aligned with natural product handling guidelines.',
      'Handle pickup orders, dropship dispatches, and local POS sales accurately.',
      'Maintain accurate Hub stock opname and fulfillment reporting.',
    ],
    requirements: [
      'Dedicated, clean, dry storage space suitable for natural products.',
      'Accessible local pickup or service location in target city or district.',
      'Valid identity and operational readiness documentation.',
    ],
    approvalRule: 'Subject to administrative review, verification, and Hub activation.',
  },
  {
    code: 'supplier',
    title: 'Supplier',
    subtitle: 'Natural Ingredients & Finished Goods Producer',
    operationalRole: 'Upstream supply to Central Company & curated product proposals',
    accentColor: 'purple',
    description:
      'Verified producers and suppliers providing natural raw ingredients or halal-compliant finished products for curation and central procurement by PT AINK JAYA SEJAHTERA.',
    responsibilities: [
      'Supply natural, halal, and thoyyib ingredients or finished products meeting DGOINKS quality specs.',
      'Submit complete product proposals, HPP structures, and certificates for administrative review.',
      'Fulfill approved central purchase orders with consistent batch traceability.',
    ],
    requirements: [
      'Verifiable producer, UMKM, cooperative, or corporate supplier profile.',
      'Traceable quality, halal, or production documentation.',
      'All proposed products undergo admin curation before publication.',
    ],
    approvalRule: 'Evaluated and approved by PT AINK JAYA SEJAHTERA administration prior to activation.',
  },
];

export const HISTORICAL_PARTNER_TIERS = ['distributor', 'strategic_partner'] as const;

export function isHistoricalPartnerTier(tier: string | null | undefined): boolean {
  return tier === 'distributor' || tier === 'strategic_partner';
}

export const BASELINE_PLATFORM_FAQS: FaqRecord[] = [
  {
    id: 'faq-browse-guest',
    category: 'General',
    question: 'Do I need an account to browse DGOINKS products and partner locations?',
    answer:
      'No. Public pages—including Company Profile, Product Catalog, Ingredients & Benefits, Hub & Partner Locations, and Partnership Information—are accessible to Guest visitors without logging in.',
    sortOrder: 1,
  },
  {
    id: 'faq-partner-approval',
    category: 'Partnership',
    question: 'Does registering an account automatically make me an Affiliate Reseller or DGOINKS Hub?',
    answer:
      'No. Public account registration only establishes a Registered Customer / Member baseline. Affiliate Reseller, DGOINKS Hub, and Supplier roles require a submitted application and formal administrative review by PT AINK JAYA SEJAHTERA.',
    sortOrder: 2,
  },
  {
    id: 'faq-ecosystem-structure',
    category: 'Partnership',
    question: 'Is DGOINKS a multi-level marketing (MLM) recruitment program?',
    answer:
      'No. DGOINKS operates a centralized direct product distribution ecosystem (Supplier → Central Company Warehouse → DGOINKS Hub → Customer, supported by Level-1 Affiliate Resellers) where each tier carries distinct operational responsibilities.',
    sortOrder: 3,
  },
  {
    id: 'faq-product-transparency',
    category: 'Products',
    question: 'How does DGOINKS present product ingredients, nutrition, and benefits?',
    answer:
      'Product detail records display verified ingredients, packaging, storage instructions, and available nutritional or benefit documentation stored directly in the official database—without unverified medical claims.',
    sortOrder: 4,
  },
  {
    id: 'faq-location-privacy',
    category: 'Directory',
    question: 'Why are some partners not shown in the public Hub & Partner Directory?',
    answer:
      'To protect partner privacy, only verified partners explicitly approved for public listing appear in the directory, and only approved public business details are displayed.',
    sortOrder: 5,
  },
];

export const BASELINE_PLATFORM_FAQS_ID: FaqRecord[] = [
  {
    id: 'faq-browse-guest',
    category: 'Umum',
    question: 'Apakah saya perlu akun untuk melihat produk dan lokasi DGOINKS Hub?',
    answer:
      'Tidak. Halaman publik—termasuk Profil Perusahaan, Katalog Produk, Kandungan & Manfaat, Lokasi DGOINKS Hub, serta Informasi Kemitraan—dapat diakses langsung oleh Pengunjung Tamu tanpa masuk akun.',
    sortOrder: 1,
  },
  {
    id: 'faq-partner-approval',
    category: 'Kemitraan',
    question: 'Apakah mendaftar akun otomatis menjadikan saya Affiliate Reseller atau DGOINKS Hub?',
    answer:
      'Tidak. Pendaftaran akun publik hanya membuat akun Pelanggan Terdaftar / Member. Peran Affiliate Reseller, DGOINKS Hub, maupun Supplier wajib melalui pengajuan dan tinjauan persetujuan administratif resmi PT AINK JAYA SEJAHTERA.',
    sortOrder: 2,
  },
  {
    id: 'faq-ecosystem-structure',
    category: 'Kemitraan',
    question: 'Apakah DGOINKS merupakan program perekrutan multi-level marketing (MLM)?',
    answer:
      'Bukan. DGOINKS menjalankan ekosistem pasokan terpusat (Supplier → Gudang Pusat PT AINK JAYA SEJAHTERA → DGOINKS Hub → Pelanggan, didukung promosi Affiliate Reseller Level-1) dengan peran operasional yang jelas, bukan skema komisi berjenjang.',
    sortOrder: 3,
  },
  {
    id: 'faq-product-transparency',
    category: 'Produk',
    question: 'Bagaimana DGOINKS menyajikan informasi bahan, gizi, dan manfaat produk?',
    answer:
      'Halaman detail produk menampilkan komposisi alami terverifikasi, spesifikasi kemasan, petunjuk penyimpanan, serta catatan gizi atau manfaat resmi dari basis data perusahaan—tanpa klaim medis yang tidak berdasar.',
    sortOrder: 4,
  },
  {
    id: 'faq-location-privacy',
    category: 'Direktori',
    question: 'Mengapa sebagian mitra tidak tampil di Direktori Hub & Mitra publik?',
    answer:
      'Untuk menjaga privasi mitra, hanya mitra terverifikasi yang disetujui secara eksplisit untuk publikasi direktori yang ditampilkan beserta rincian kontak bisnis publik yang sah.',
    sortOrder: 5,
  },
];

export function getBaselinePlatformFaqs(lang: 'id' | 'en'): FaqRecord[] {
  return lang === 'en' ? BASELINE_PLATFORM_FAQS : BASELINE_PLATFORM_FAQS_ID;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

export function validatePartnerApplication(
  input: PartnerApplicationInput
): ValidationResult<PartnerApplicationInput> {
  const errors: Partial<Record<keyof PartnerApplicationInput, string>> = {};

  if (input.applicantName.trim().length < 2) {
    errors.applicantName = 'Please enter the applicant full name (at least 2 characters).';
  }
  if (input.companyOrStoreName.trim().length < 2) {
    errors.companyOrStoreName = 'Please enter a company, store, or personal business name.';
  }
  if (!isValidEmail(input.email)) {
    errors.email = 'Please provide a valid email address.';
  }
  const phoneDigits = input.phoneWhatsapp.replace(/[^0-9]/g, '');
  if (phoneDigits.length < 8) {
    errors.phoneWhatsapp = 'Please provide a valid WhatsApp or phone number (at least 8 digits).';
  }
  if (input.cityProvince.trim().length < 2) {
    errors.cityProvince = 'Please specify your city and province.';
  }
  const allowedTiers = new Set<string>(PARTNERSHIP_TIERS.map((t) => t.code));
  if (!input.partnershipTier || !allowedTiers.has(input.partnershipTier)) {
    errors.partnershipTier = 'Please select one of the available partnership categories.';
  }
  if (input.businessSummary.trim().length < 15) {
    errors.businessSummary =
      'Please provide a brief overview of your business background or distribution capacity (at least 15 characters).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateContactInquiry(
  input: ContactInquiryInput
): ValidationResult<ContactInquiryInput> {
  const errors: Partial<Record<keyof ContactInquiryInput, string>> = {};

  if (input.senderName.trim().length < 2) {
    errors.senderName = 'Please enter your name.';
  }
  if (!isValidEmail(input.senderEmail)) {
    errors.senderEmail = 'Please enter a valid email address.';
  }
  if (input.subject.trim().length < 3) {
    errors.subject = 'Please provide a brief subject for your inquiry.';
  }
  if (input.message.trim().length < 10) {
    errors.message = 'Please enter a message of at least 10 characters.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface CatalogFilterOptions {
  minPrice?: number | null;
  maxPrice?: number | null;
  featuredOnly?: boolean;
  inStockOnly?: boolean;
}

export function filterCatalogProducts(
  products: ProductRecord[],
  query: string,
  categorySlug: string,
  options?: CatalogFilterOptions
): ProductRecord[] {
  const normalizedQuery = query.trim().toLowerCase();
  const normalizedCategory = categorySlug.trim().toLowerCase();
  const minPrice =
    options?.minPrice != null && Number.isFinite(options.minPrice) && options.minPrice > 0
      ? options.minPrice
      : null;
  const maxPrice =
    options?.maxPrice != null && Number.isFinite(options.maxPrice) && options.maxPrice > 0
      ? options.maxPrice
      : null;

  return products.filter((product) => {
    const matchesCategory =
      !normalizedCategory ||
      normalizedCategory === 'all' ||
      (product.categorySlug ?? '').toLowerCase() === normalizedCategory;

    if (!matchesCategory) return false;

    if (options?.featuredOnly && !product.isFeatured) return false;
    if (options?.inStockOnly && product.availableStock != null && product.availableStock <= 0) {
      return false;
    }

    if (minPrice != null) {
      if (product.priceAmount == null || product.priceAmount < minPrice) return false;
    }
    if (maxPrice != null) {
      if (product.priceAmount == null || product.priceAmount > maxPrice) return false;
    }

    if (!normalizedQuery) return true;

    const searchable = [
      product.name,
      product.shortDescription ?? '',
      product.description ?? '',
      product.naturalIngredients ?? '',
      product.categoryName ?? '',
      product.sku ?? '',
      product.weightVolumeLabel ?? '',
    ]
      .join(' ')
      .toLowerCase();

    return searchable.includes(normalizedQuery);
  });
}

export function paginateItems<T>(
  items: T[],
  pageInput: number,
  limitInput: number
): { items: T[]; total: number; page: number; limit: number; totalPages: number } {
  const total = items.length;
  const limit = Math.max(1, Math.min(100, Math.floor(limitInput || 12)));
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(totalPages, Math.floor(pageInput || 1)));
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    total,
    page,
    limit,
    totalPages,
  };
}

export function sortCatalogProducts(
  products: ProductRecord[],
  sortBy: ProductSortOption
): ProductRecord[] {
  const copy = [...products];
  switch (sortBy) {
    case 'newest':
      return copy.sort((a, b) => {
        const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
        const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
        if (bTime !== aTime) return bTime - aTime;
        return a.name.localeCompare(b.name);
      });
    case 'name_asc':
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    case 'price_asc':
      return copy.sort((a, b) => {
        if (a.priceAmount == null && b.priceAmount == null) return a.name.localeCompare(b.name);
        if (a.priceAmount == null) return 1;
        if (b.priceAmount == null) return -1;
        return a.priceAmount - b.priceAmount;
      });
    case 'price_desc':
      return copy.sort((a, b) => {
        if (a.priceAmount == null && b.priceAmount == null) return a.name.localeCompare(b.name);
        if (a.priceAmount == null) return 1;
        if (b.priceAmount == null) return -1;
        return b.priceAmount - a.priceAmount;
      });
    case 'featured':
    default:
      return copy.sort((a, b) => {
        if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }
}

export function parseGalleryImages(galleryImagesJson: string | null | undefined, primaryImage: string | null): string[] {
  const urls: string[] = [];
  if (primaryImage) urls.push(primaryImage);
  if (galleryImagesJson) {
    try {
      const parsed = JSON.parse(galleryImagesJson);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim() && !urls.includes(item.trim())) {
            urls.push(item.trim());
          }
        }
      }
    } catch {
      // Ignore malformed JSON gracefully
    }
  }
  return urls;
}

export function toPublicLocationRecord(row: RawPartnerDirectoryRow): PublicPartnerLocation | null {
  if (row.verificationStatus !== 'approved' || !row.isPublicListed) {
    return null;
  }
  const validTiers = new Set<string>(['reseller', 'dgoinks_hub', 'distributor', 'supplier', 'strategic_partner']);
  if (!validTiers.has(row.partnerTier)) {
    return null;
  }

  const parsedLat = row.latitude != null ? Number(row.latitude) : NaN;
  const parsedLng = row.longitude != null ? Number(row.longitude) : NaN;

  return {
    id: row.id,
    partnerCode: row.partnerCode,
    partnerTier: row.partnerTier as PartnershipTierCode,
    businessName: row.businessName,
    cityProvince: row.cityProvince,
    publicAddress: row.publicAddress,
    publicContact: row.publicContact,
    operatingHours: row.operatingHours,
    latitude: Number.isFinite(parsedLat) ? parsedLat : null,
    longitude: Number.isFinite(parsedLng) ? parsedLng : null,
  };
}

export function filterPublicLocations(
  locations: PublicPartnerLocation[],
  query: string,
  tierFilter: PartnershipTierCode | 'all'
): PublicPartnerLocation[] {
  const q = query.trim().toLowerCase();
  return locations.filter((loc) => {
    const matchesTier = tierFilter === 'all' || loc.partnerTier === tierFilter;
    if (!matchesTier) return false;
    if (!q) return true;
    const haystack = [loc.businessName, loc.cityProvince, loc.publicAddress ?? '', loc.partnerCode]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function filterFaqs(items: FaqRecord[], query: string, category: string): FaqRecord[] {
  const q = query.trim().toLowerCase();
  const cat = category.trim().toLowerCase();
  return items.filter((item) => {
    const matchesCat = !cat || cat === 'all' || item.category.toLowerCase() === cat;
    if (!matchesCat) return false;
    if (!q) return true;
    return `${item.question} ${item.answer} ${item.category}`.toLowerCase().includes(q);
  });
}

export function formatCurrencyAmount(amount: number | null, currency = 'IDR'): string | null {
  if (amount == null || Number.isNaN(amount)) return null;
  try {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString('en-US')}`;
  }
}

export function getPublicRegistrableRoles(): RoleArchitectureItem[] {
  return ROLE_ARCHITECTURE.filter((role) => role.publiclyRegistrable);
}

export function validateRegistrationInput(
  input: AuthRegisterInput
): ValidationResult<AuthRegisterInput> {
  const errors: Partial<Record<keyof AuthRegisterInput, string>> = {};
  if (input.fullName.trim().length < 2) {
    errors.fullName = 'Please enter your full name (at least 2 characters).';
  }
  if (!isValidEmail(input.email)) {
    errors.email = 'Please enter a valid email address.';
  }
  if (input.phoneWhatsapp.trim().length > 0) {
    const digits = input.phoneWhatsapp.replace(/[^0-9]/g, '');
    if (digits.length < 8) {
      errors.phoneWhatsapp = 'Please enter a valid WhatsApp number (at least 8 digits).';
    }
  }
  if (input.password.length < 8) {
    errors.password = 'Password must be at least 8 characters long.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateLoginInput(input: AuthLoginInput): ValidationResult<AuthLoginInput> {
  const errors: Partial<Record<keyof AuthLoginInput, string>> = {};
  if (!isValidEmail(input.email)) {
    errors.email = 'Please enter a valid email address.';
  }
  if (input.password.length < 1) {
    errors.password = 'Please enter your password.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateAddressInput(input: AddressInput): ValidationResult<AddressInput> {
  const errors: Partial<Record<keyof AddressInput, string>> = {};
  if (input.label.trim().length < 2) {
    errors.label = 'Enter a label such as Home or Warehouse.';
  }
  if (input.recipientName.trim().length < 2) {
    errors.recipientName = 'Enter the recipient name.';
  }
  const digits = input.phoneWhatsapp.replace(/[^0-9]/g, '');
  if (digits.length < 8) {
    errors.phoneWhatsapp = 'Enter a valid phone or WhatsApp number.';
  }
  if (input.streetLine.trim().length < 5) {
    errors.streetLine = 'Enter a complete street address.';
  }
  if (input.city.trim().length < 2) {
    errors.city = 'Enter a city name.';
  }
  if (input.province.trim().length < 2) {
    errors.province = 'Enter a province name.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function formatAccountStatusLabel(status: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') {
    switch (status) {
      case 'active':
        return 'Active';
      case 'pending_verification':
        return 'Pending Verification';
      case 'suspended':
        return 'Suspended';
      case 'inactive':
        return 'Inactive';
      default:
        return status.replace(/_/g, ' ');
    }
  }
  switch (status) {
    case 'active':
      return 'Aktif';
    case 'pending_verification':
      return 'Menunggu Verifikasi';
    case 'suspended':
      return 'Dinonaktifkan';
    case 'inactive':
      return 'Tidak Aktif';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function formatPartnerTierLabel(tier: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') {
    switch (tier) {
      case 'reseller':
        return 'Affiliate Reseller';
      case 'dgoinks_hub':
        return 'DGOINKS Hub';
      case 'distributor':
        return 'Legacy Distributor (Inactive)';
      case 'supplier':
        return 'Supplier';
      case 'strategic_partner':
        return 'Legacy Strategic Partner';
      case 'all':
        return 'All Partner Tiers';
      default:
        return tier.replace(/_/g, ' ');
    }
  }
  switch (tier) {
    case 'reseller':
      return 'Affiliate Reseller';
    case 'dgoinks_hub':
      return 'DGOINKS Hub';
    case 'distributor':
      return 'Distributor (Historis / Nonaktif)';
    case 'supplier':
      return 'Supplier';
    case 'strategic_partner':
      return 'Mitra Strategis (Arsip)';
    case 'all':
      return 'Semua Kategori Mitra';
    default:
      return tier.replace(/_/g, ' ');
  }
}

export function formatRoleLabel(
  roleCode: string,
  fallbackLabel?: string | null,
  lang: 'id' | 'en' = 'id'
): string {
  if (lang === 'en') {
    const match = ROLE_ARCHITECTURE.find((r) => r.code === roleCode);
    return match?.label ?? fallbackLabel ?? roleCode.replace(/_/g, ' ');
  }
  switch (roleCode) {
    case 'guest_customer':
      return 'Pengunjung Tamu';
    case 'customer_member':
      return 'Pelanggan Terdaftar / Member';
    case 'reseller':
      return 'Affiliate Reseller';
    case 'dgoinks_hub':
      return 'DGOINKS Hub';
    case 'distributor':
      return 'Distributor (Historis / Nonaktif)';
    case 'supplier':
      return 'Supplier';
    case 'strategic_partner':
      return 'Mitra Strategis (Arsip)';
    case 'inventory_manager':
      return 'Manajer Inventaris';
    case 'warehouse_manager':
      return 'Manajer Gudang';
    case 'procurement_officer':
      return 'Petugas Pengadaan';
    case 'order_manager':
      return 'Manajer Pesanan';
    case 'finance_officer':
      return 'Petugas Keuangan';
    case 'reporting_officer':
      return 'Petugas Pelaporan';
    case 'director':
      return 'Direktur / Manajemen';
    case 'ceo':
      return 'CEO / Direktur Utama';
    case 'admin':
      return 'Admin Operasional';
    case 'super_admin':
      return 'Super Admin';
    default:
      return fallbackLabel ?? roleCode.replace(/_/g, ' ');
  }
}

export function getLocalizedRoleArchitecture(lang: 'id' | 'en' = 'id'): RoleArchitectureItem[] {
  if (lang === 'en') return ROLE_ARCHITECTURE;
  const summariesId: Record<string, string> = {
    guest_customer: 'Melihat halaman profil perusahaan, informasi produk, dan katalog produk publik.',
    customer_member: 'Akun dasar saat mendaftar; dapat mengajukan kemitraan resmi dari dalam dashboard akun.',
    reseller: 'Mitra pemasaran afiliasi digital yang mempromosikan produk melalui tautan & QR tanpa wajib stok barang.',
    dgoinks_hub: 'Titik layanan lokal, mini warehouse, pickup point, pemenuhan dropship, dan layanan pelanggan.',
    distributor: 'Catatan historis peran distributor yang dinonaktifkan dan dipertahankan baca-saja untuk audit.',
    supplier: 'Pemasok bahan baku alami maupun produk jadi kepada perusahaan pusat PT AINK JAYA SEJAHTERA.',
    strategic_partner: 'Catatan mitra institusional historis yang dipertahankan untuk audit.',
    inventory_manager: 'Mengelola saldo stok, penyesuaian, transfer antargudang, dan laporan inventaris.',
    warehouse_manager: 'Mengoperasikan penerimaan barang gudang, pengemasan, dan konfirmasi transfer.',
    procurement_officer: 'Mengelola pemasok terverifikasi, purchase order, dan penerimaan barang masuk.',
    order_manager: 'Mengelola pemrosesan pesanan, pelacakan pengiriman, dan pemeriksaan retur.',
    finance_officer: 'Memverifikasi pembayaran pelanggan, ringkasan keuangan, serta laporan rekonsiliasi.',
    reporting_officer: 'Mengakses laporan perusahaan, ekspor CSV, dan analitik performa baca-saja.',
    director: 'Pimpinan manajemen dengan visibilitas penuh Business Intelligence, pelaporan lanjutan, dan rekonsiliasi.',
    ceo: 'CEO / Direktur Utama dengan akses dasbor eksekutif, analitik BI, laporan terpadu, dan pengawasan keuangan.',
    admin: 'Tim operasional internal yang mengelola katalog dan meninjau pengajuan mitra.',
    super_admin: 'Peran tata kelola tertinggi untuk kebijakan RBAC server, audit, dan pengaturan sistem.',
  };
  const tierGroupId: Record<string, string> = {
    'Public & Member': 'Publik & Member',
    'Partner Network': 'Jaringan Mitra',
    'Operations Staff': 'Staf Operasional',
    'Internal Governance': 'Tata Kelola Internal',
  };
  return ROLE_ARCHITECTURE.map((item) => ({
    ...item,
    label: formatRoleLabel(item.code, item.label, 'id'),
    tierGroup: tierGroupId[item.tierGroup] ?? item.tierGroup,
    summary: summariesId[item.code] ?? item.summary,
  }));
}

export function getLocalizedPartnershipTiers(
  lang: 'id' | 'en' = 'id'
): PartnershipTierDefinition[] {
  if (lang === 'en') return PARTNERSHIP_TIERS;
  const idOverrides: Partial<
    Record<
      PartnershipTierCode,
      Pick<
        PartnershipTierDefinition,
        'title' | 'subtitle' | 'operationalRole' | 'description' | 'responsibilities' | 'requirements' | 'approvalRule'
      >
    >
  > = {
    reseller: {
      title: 'Affiliate Reseller',
      subtitle: 'Promosi Produk Digital & Referral Level-1',
      operationalRole: 'Bagikan link produk & promosi QR (Tanpa Wajib Stok)',
      description:
        'Mitra pemasaran afiliasi yang mempromosikan produk DGOINKS melalui link afiliasi dan QR promo untuk mendapatkan komisi dari pesanan produk lunas—dengan biaya pendaftaran satu kali Rp50.000 tanpa pembelian stok wajib.',
      responsibilities: [
        'Mempromosikan produk resmi DGOINKS secara jujur melalui link afiliasi dan kode QR resmi.',
        'Mematuhi panduan komunikasi produk DGOINKS tanpa klaim berlebihan maupun skema MLM.',
        'Memperoleh komisi hanya dari pesanan produk yang terbayar lunas (bukan dari biaya pendaftaran mitra).',
      ],
      requirements: [
        'Memiliki akun Member DGOINKS terdaftar (ID00001+) dengan profil lengkap.',
        'Menyetujui perjanjian dan syarat ketentuan Affiliate Reseller.',
        'Menyelesaikan pembayaran biaya pendaftaran satu kali sebesar Rp50.000.',
      ],
      approvalRule: 'Wajib menyetujui ketentuan, verifikasi pembayaran Rp50.000, dan persetujuan admin.',
    },
    dgoinks_hub: {
      title: 'DGOINKS Hub',
      subtitle: 'Titik Distribusi & Pengambilan Lokal',
      operationalRole: 'Mini warehouse, pickup point, dropship & layanan POS lokal',
      description:
        'Pusat layanan operasional resmi yang berperan sebagai mini warehouse, titik ambil pesanan, pemenuhan dropship, dan layanan konsultasi produk setempat.',
      responsibilities: [
        'Menjaga area penyimpanan yang bersih dan rapi sesuai pedoman penanganan produk alami.',
        'Menangani pengambilan pesanan (pickup), pengiriman dropship, dan penjualan POS lokal.',
        'Menjaga akurasi stok opname dan pelaporan operasional Hub.',
      ],
      requirements: [
        'Memiliki ruang penyimpanan khusus yang bersih, kering, dan layak untuk produk alami.',
        'Lokasi titik layanan/pengambilan yang mudah dijangkau di kota atau kecamatan sasaran.',
        'Dokumen identitas dan kesiapan operasional Hub.',
      ],
      approvalRule: 'Melalui peninjauan administratif, verifikasi lokasi, dan aktivasi Hub oleh admin.',
    },
    supplier: {
      title: 'Supplier',
      subtitle: 'Pemasok Bahan Alami & Produk Jadi',
      operationalRole: 'Pasokan hulu & pengajuan produk untuk kurasi admin',
      description:
        'Produsen dan pemasok terverifikasi yang menyediakan bahan baku alami maupun produk jadi berstandar halal untuk dikurasi PT AINK JAYA SEJAHTERA.',
      responsibilities: [
        'Menyediakan bahan alami atau produk jadi sesuai standar halal, thoyyib, dan mutu DGOINKS.',
        'Mengajukan usulan produk beserta HPP dan dokumen mutu untuk ditinjau admin.',
        'Memenuhi purchase order yang disetujui dengan konsistensi kualitas dan ketertelusuran batch.',
      ],
      requirements: [
        'Profil produsen, UMKM, koperasi, atau perusahaan pemasok yang dapat diverifikasi.',
        'Dokumen mutu, legalitas usaha, atau sertifikasi halal yang relevan.',
        'Setiap usulan produk baru wajib lulus peninjauan admin sebelum tayang di katalog.',
      ],
      approvalRule: 'Dievaluasi dan disetujui administrasi PT AINK JAYA SEJAHTERA sebelum aktivasi.',
    },
    strategic_partner: {
      title: 'Mitra Strategis (Arsip)',
      subtitle: 'Kategori Historis',
      operationalRole: 'Arsip catatan kemitraan sebelumnya',
      description: 'Kategori historis yang dipertahankan hanya untuk catatan audit.',
      responsibilities: ['Rekam jejak audit historis.'],
      requirements: ['Tidak lagi dibuka untuk pengajuan baru.'],
      approvalRule: 'Kategori arsip.',
    },
  };
  return PARTNERSHIP_TIERS.map((tier) => ({
    ...tier,
    ...idOverrides[tier.code],
  }));
}
