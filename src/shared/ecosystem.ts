export type AppRoute =
  | 'home'
  | 'about'
  | 'products'
  | 'ingredients'
  | 'locations'
  | 'partnership'
  | 'contact'
  | 'faq'
  | 'login'
  | 'register'
  | 'portal'
  | 'admin'
  | 'checkout'
  | 'track'
  | 'verify';

export type PartnershipTierCode =
  | 'reseller'
  | 'dgoinks_hub'
  | 'distributor'
  | 'strategic_partner';

export type RoleCode =
  | 'guest_customer'
  | 'customer_member'
  | 'reseller'
  | 'dgoinks_hub'
  | 'distributor'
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

export type ProductSortOption = 'featured' | 'name_asc' | 'price_asc' | 'price_desc';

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
  verificationToken: string | null;
  profilePhotoUrl: string | null;
  acceptedTermsAt: string | null;
  accountStatus: string;
  lastLoginAt: string | null;
  createdAt: string;
  customerProfile: CustomerProfileRecord | null;
  partnerProfile: PartnerProfileSummary | null;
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
    label: 'Reseller',
    tierGroup: 'Partner Network',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Direct retail partner connecting natural products to end consumers after admin approval.',
  },
  {
    code: 'dgoinks_hub',
    label: 'DGOINKS Hub',
    tierGroup: 'Partner Network',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Local coordination & fulfillment point supporting resellers and community distribution.',
  },
  {
    code: 'distributor',
    label: 'Distributor',
    tierGroup: 'Partner Network',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Regional distribution partner managing larger regional supply and hub replenishment.',
  },
  {
    code: 'strategic_partner',
    label: 'Strategic / Institutional Partner',
    tierGroup: 'Partner Network',
    publiclyRegistrable: false,
    requiresAdminApproval: true,
    summary: 'Institutional, supplier, or enterprise collaborators working directly with PT AINK JAYA SEJAHTERA.',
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
    title: 'Reseller',
    subtitle: 'Retail & Community Distribution',
    operationalRole: 'Frontline retail & household service',
    accentColor: 'green',
    description:
      'Individual or retail store partners introducing DGOINKS natural products directly to local households and communities with verified quality standards.',
    responsibilities: [
      'Represent DGOINKS brand values of natural goodness, halal integrity, and product care.',
      'Serve end customers with accurate product information sourced from the official catalog.',
      'Coordinate replenishment through designated DGOINKS Hub or regional distribution channels.',
    ],
    requirements: [
      'Active retail storefront or verified community customer service channel.',
      'Commitment to follow official product storage, handling, and communication guidelines.',
      'Completion of the administrative partner application form.',
    ],
    approvalRule: 'Requires administrative verification and approval prior to partner activation.',
  },
  {
    code: 'dgoinks_hub',
    title: 'DGOINKS Hub',
    subtitle: 'Local Distribution & Pickup Point',
    operationalRole: 'City/district coordination & local fulfillment',
    accentColor: 'teal',
    description:
      'Regional service hubs acting as local stock coordination points, supporting nearby resellers and streamlining community fulfillment.',
    responsibilities: [
      'Maintain clean, organized storage aligned with natural product handling guidelines.',
      'Support local resellers and customer pickup coordination within the designated area.',
      'Participate in structured operational reporting once partner portal modules launch.',
    ],
    requirements: [
      'Dedicated, clean, dry storage space suitable for natural products.',
      'Accessible local pickup or coordination point within a target city or district.',
      'Operational readiness for inventory tracking and administrative coordination.',
    ],
    approvalRule: 'Subject to administrative review, capacity assessment, and approval.',
  },
  {
    code: 'distributor',
    title: 'Distributor',
    subtitle: 'Regional Supply Network',
    operationalRole: 'Provincial/regional supply & hub replenishment',
    accentColor: 'blue',
    description:
      'Established regional distribution partners responsible for broader territory supply, logistics coordination, and supporting multiple DGOINKS Hubs.',
    responsibilities: [
      'Coordinate regional warehousing and reliable distribution to Hubs and retail partners.',
      'Uphold consistent supply continuity and quality preservation across transit.',
      'Collaborate with PT AINK JAYA SEJAHTERA on sustainable regional market development.',
    ],
    requirements: [
      'Registered commercial entity or established regional distribution operation.',
      'Structured warehousing and regional logistics capability.',
      'Compliance with PT AINK JAYA SEJAHTERA quality and administrative standards.',
    ],
    approvalRule: 'Requires formal business review and administrative approval.',
  },
  {
    code: 'strategic_partner',
    title: 'Strategic / Institutional Partner',
    subtitle: 'Suppliers, Institutions & Co-Ecosystem',
    operationalRole: 'Upstream supply, institutional procurement & co-development',
    accentColor: 'purple',
    description:
      'Raw material suppliers, manufacturing collaborators, institutional buyers, and sustainability partners building long-term value across the ecosystem.',
    responsibilities: [
      'Align with halal, thoyyib, natural ingredient sourcing, and environmental standards.',
      'Establish transparent operational and quality documentation with PT AINK JAYA SEJAHTERA.',
      'Co-develop sustainable supply chains and community wellness initiatives.',
    ],
    requirements: [
      'Verifiable institutional, supplier, or manufacturing profile.',
      'Traceable quality documentation for raw ingredients or institutional collaboration scope.',
      'Direct alignment review with PT AINK JAYA SEJAHTERA management.',
    ],
    approvalRule: 'Evaluated directly by PT AINK JAYA SEJAHTERA management and administration.',
  },
];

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
    question: 'Does registering an account automatically make me a Reseller or DGOINKS Hub?',
    answer:
      'No. Public account registration only establishes a Registered Customer / Member baseline. Reseller, DGOINKS Hub, Distributor, and Strategic Partner roles require a submitted application and formal administrative review by PT AINK JAYA SEJAHTERA.',
    sortOrder: 2,
  },
  {
    id: 'faq-ecosystem-structure',
    category: 'Partnership',
    question: 'Is DGOINKS a multi-level marketing (MLM) recruitment program?',
    answer:
      'No. DGOINKS operates a structured product distribution ecosystem (Supplier → Distributor → DGOINKS Hub → Reseller → Customer) where each tier carries distinct operational supply and fulfillment responsibilities.',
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
    question: 'Apakah saya perlu akun untuk melihat produk dan lokasi mitra DGOINKS?',
    answer:
      'Tidak. Halaman publik—termasuk Profil Perusahaan, Katalog Produk, Kandungan & Manfaat, Lokasi Hub & Mitra, serta Informasi Kemitraan—dapat diakses langsung oleh Pengunjung Tamu tanpa masuk akun.',
    sortOrder: 1,
  },
  {
    id: 'faq-partner-approval',
    category: 'Kemitraan',
    question: 'Apakah mendaftar akun otomatis menjadikan saya Reseller atau DGOINKS Hub?',
    answer:
      'Tidak. Pendaftaran akun publik hanya membuat akun Pelanggan Terdaftar / Member. Peran Reseller, DGOINKS Hub, Distributor, maupun Mitra Strategis wajib melalui pengajuan dan tinjauan persetujuan administratif resmi PT AINK JAYA SEJAHTERA.',
    sortOrder: 2,
  },
  {
    id: 'faq-ecosystem-structure',
    category: 'Kemitraan',
    question: 'Apakah DGOINKS merupakan program perekrutan multi-level marketing (MLM)?',
    answer:
      'Bukan. DGOINKS menjalankan ekosistem distribusi produk terstruktur (Pemasok → Distributor → DGOINKS Hub → Reseller → Pelanggan) di mana setiap jenjang memiliki peran pasokan dan pemenuhan operasional nyata, bukan skema komisi berjenjang.',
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

export function filterCatalogProducts(
  products: ProductRecord[],
  query: string,
  categorySlug: string
): ProductRecord[] {
  const normalizedQuery = query.trim().toLowerCase();
  const normalizedCategory = categorySlug.trim().toLowerCase();

  return products.filter((product) => {
    const matchesCategory =
      !normalizedCategory ||
      normalizedCategory === 'all' ||
      (product.categorySlug ?? '').toLowerCase() === normalizedCategory;

    if (!matchesCategory) return false;
    if (!normalizedQuery) return true;

    const searchable = [
      product.name,
      product.shortDescription ?? '',
      product.description ?? '',
      product.naturalIngredients ?? '',
      product.categoryName ?? '',
      product.sku ?? '',
    ]
      .join(' ')
      .toLowerCase();

    return searchable.includes(normalizedQuery);
  });
}

export function sortCatalogProducts(
  products: ProductRecord[],
  sortBy: ProductSortOption
): ProductRecord[] {
  const copy = [...products];
  switch (sortBy) {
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
  const validTiers = new Set<string>(['reseller', 'dgoinks_hub', 'distributor', 'strategic_partner']);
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
        return 'Reseller';
      case 'dgoinks_hub':
        return 'DGOINKS Hub';
      case 'distributor':
        return 'Distributor';
      case 'strategic_partner':
        return 'Strategic Partner';
      case 'all':
        return 'All Partner Tiers';
      default:
        return tier.replace(/_/g, ' ');
    }
  }
  switch (tier) {
    case 'reseller':
      return 'Reseller';
    case 'dgoinks_hub':
      return 'DGOINKS Hub';
    case 'distributor':
      return 'Distributor';
    case 'strategic_partner':
      return 'Mitra Strategis';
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
      return 'Reseller';
    case 'dgoinks_hub':
      return 'DGOINKS Hub';
    case 'distributor':
      return 'Distributor';
    case 'strategic_partner':
      return 'Mitra Strategis / Institusi';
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
    guest_customer: 'Melihat halaman profil perusahaan, informasi kemitraan, dan katalog produk publik.',
    customer_member: 'Akun dasar saat mendaftar; tidak otomatis memberi hak istimewa mitra.',
    reseller: 'Mitra ritel langsung yang menghubungkan produk alami ke konsumen akhir setelah disetujui admin.',
    dgoinks_hub: 'Titik koordinasi lokal dan pengambilan pesanan yang mendukung reseller serta distribusi komunitas.',
    distributor: 'Mitra distribusi regional untuk pasokan wilayah luas dan pengisian stok DGOINKS Hub.',
    strategic_partner: 'Pemasok, institusi, atau kolaborator usaha yang bekerja langsung bersama PT AINK JAYA SEJAHTERA.',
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
  const idOverrides: Record<
    PartnershipTierCode,
    Pick<
      PartnershipTierDefinition,
      'title' | 'subtitle' | 'operationalRole' | 'description' | 'responsibilities' | 'requirements' | 'approvalRule'
    >
  > = {
    reseller: {
      title: 'Reseller',
      subtitle: 'Distribusi Ritel & Komunitas',
      operationalRole: 'Layanan ritel langsung & rumah tangga',
      description:
        'Mitra perorangan atau toko ritel yang mengenalkan produk alami DGOINKS langsung kepada rumah tangga dan komunitas lokal dengan standar mutu terverifikasi.',
      responsibilities: [
        'Menjaga nilai merek DGOINKS atas kebaikan alami, integritas halal, dan pelayanan ramah.',
        'Melayani pelanggan akhir dengan informasi produk yang akurat sesuai katalog resmi.',
        'Berkoordinasi pengisian stok melalui DGOINKS Hub atau jalur distribusi wilayah resmi.',
      ],
      requirements: [
        'Memiliki toko ritel aktif atau saluran layanan pelanggan komunitas yang terverifikasi.',
        'Berkomitmen mengikuti panduan resmi penyimpanan, penanganan, dan komunikasi produk.',
        'Mengisi formulir pengajuan kemitraan resmi untuk ditinjau admin.',
      ],
      approvalRule: 'Wajib melalui verifikasi dan persetujuan administratif sebelum aktivasi mitra.',
    },
    dgoinks_hub: {
      title: 'DGOINKS Hub',
      subtitle: 'Titik Distribusi & Pengambilan Lokal',
      operationalRole: 'Koordinasi kota/kecamatan & pemenuhan lokal',
      description:
        'Pusat layanan wilayah yang menjadi titik koordinasi stok lokal, mendukung reseller sekitar, dan mempermudah pengambilan pesanan pelanggan.',
      responsibilities: [
        'Menjaga area penyimpanan yang bersih dan rapi sesuai pedoman penanganan produk alami.',
        'Mendukung koordinasi reseller lokal serta titik ambil pesanan pelanggan di wilayah tugas.',
        'Mengikuti pelaporan operasional terstruktur melalui portal mitra resmi.',
      ],
      requirements: [
        'Memiliki ruang penyimpanan khusus yang bersih, kering, dan layak untuk produk alami.',
        'Lokasi titik koordinasi/pengambilan yang mudah dijangkau di kota atau kecamatan sasaran.',
        'Kesiapan operasional untuk pencatatan inventaris dan koordinasi administratif.',
      ],
      approvalRule: 'Melalui peninjauan administratif, pemeriksaan kapasitas, dan persetujuan manajemen.',
    },
    distributor: {
      title: 'Distributor',
      subtitle: 'Jaringan Pasokan Regional',
      operationalRole: 'Pasokan provinsi/wilayah & pengisian stok Hub',
      description:
        'Mitra distribusi wilayah mapan yang bertanggung jawab atas pasokan cakupan luas, koordinasi logistik, dan dukungan ke beberapa DGOINKS Hub.',
      responsibilities: [
        'Mengelola pergudangan wilayah serta distribusi andal ke DGOINKS Hub dan mitra ritel.',
        'Menjaga kesinambungan pasokan dan kualitas produk selama pengiriman.',
        'Berkolaborasi dengan PT AINK JAYA SEJAHTERA dalam pengembangan pasar wilayah berkelanjutan.',
      ],
      requirements: [
        'Badan usaha terdaftar atau operasional distribusi regional yang telah berjalan.',
        'Memiliki gudang terstruktur serta armada atau kapabilitas logistik wilayah.',
        'Mematuhi standar mutu dan administrasi resmi PT AINK JAYA SEJAHTERA.',
      ],
      approvalRule: 'Wajib melalui tinjauan kelayakan bisnis formal dan persetujuan administratif.',
    },
    strategic_partner: {
      title: 'Mitra Strategis / Institusi',
      subtitle: 'Pemasok, Institusi & Ko-Ekosistem',
      operationalRole: 'Pasokan hulu, pengadaan institusional & pengembangan bersama',
      description:
        'Pemasok bahan baku alami, mitra produksi, pembeli institusional, dan kolaborator keberlanjutan yang membangun nilai jangka panjang bersama.',
      responsibilities: [
        'Selaras dengan standar halal, thoyyib, bahan baku alami terukur, dan kelestarian lingkungan.',
        'Membangun dokumentasi mutu dan operasional yang transparan bersama PT AINK JAYA SEJAHTERA.',
        'Mengembangkan rantai pasok berkelanjutan serta program kesehatan komunitas.',
      ],
      requirements: [
        'Profil institusi, pemasok, atau manufaktur yang dapat diverifikasi.',
        'Dokumen mutu bahan baku yang terlacak atau ruang lingkup kerja sama institusional.',
        'Peninjauan langsung oleh manajemen PT AINK JAYA SEJAHTERA.',
      ],
      approvalRule: 'Dievaluasi langsung oleh manajemen dan administrasi PT AINK JAYA SEJAHTERA.',
    },
  };
  return PARTNERSHIP_TIERS.map((tier) => ({
    ...tier,
    ...idOverrides[tier.code],
  }));
}
