import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BASELINE_PLATFORM_FAQS,
  filterCatalogProducts,
  filterFaqs,
  filterPublicLocations,
  formatCurrencyAmount,
  getPublicRegistrableRoles,
  PARTNERSHIP_TIERS,
  ROLE_ARCHITECTURE,
  sortCatalogProducts,
  toPublicLocationRecord,
  validateAddressInput,
  validateContactInquiry,
  validateLoginInput,
  validatePartnerApplication,
  validateRegistrationInput,
  type ProductRecord,
} from './ecosystem';

test('role architecture enforces admin isolation and partner approval rules', () => {
  const publicRoles = getPublicRegistrableRoles();
  assert.equal(publicRoles.length, 1);
  assert.equal(publicRoles[0].code, 'customer_member');

  const adminRole = ROLE_ARCHITECTURE.find((r) => r.code === 'admin');
  const superAdminRole = ROLE_ARCHITECTURE.find((r) => r.code === 'super_admin');
  assert.equal(adminRole?.publiclyRegistrable, false);
  assert.equal(superAdminRole?.publiclyRegistrable, false);

  const partnerRoles = ROLE_ARCHITECTURE.filter((r) => r.tierGroup === 'Partner Network');
  assert.equal(partnerRoles.length, 3);
  for (const role of partnerRoles) {
    assert.equal(role.requiresAdminApproval, true);
    assert.equal(role.publiclyRegistrable, false);
  }

  const legacyRoles = ROLE_ARCHITECTURE.filter((r) => r.tierGroup === 'Legacy Records');
  assert.deepEqual(
    legacyRoles.map((r) => r.code).sort(),
    ['distributor', 'strategic_partner']
  );
  for (const role of legacyRoles) {
    assert.equal(role.publiclyRegistrable, false);
  }
});

test('partnership tiers contain the 3 active operational categories with requirements', () => {
  const codes = PARTNERSHIP_TIERS.map((t) => t.code);
  assert.deepEqual(codes, ['reseller', 'dgoinks_hub', 'supplier']);
  for (const tier of PARTNERSHIP_TIERS) {
    assert.ok(tier.requirements.length >= 3);
    assert.ok(tier.operationalRole.length > 0);
  }
});

test('validatePartnerApplication rejects invalid inputs and accepts complete inputs', () => {
  const invalid = validatePartnerApplication({
    applicantName: 'A',
    companyOrStoreName: '',
    email: 'not-an-email',
    phoneWhatsapp: '123',
    cityProvince: '',
    partnershipTier: '',
    businessSummary: 'Too short',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.applicantName);
  assert.ok(invalid.errors.companyOrStoreName);
  assert.ok(invalid.errors.email);
  assert.ok(invalid.errors.phoneWhatsapp);
  assert.ok(invalid.errors.cityProvince);
  assert.ok(invalid.errors.partnershipTier);
  assert.ok(invalid.errors.businessSummary);

  const valid = validatePartnerApplication({
    applicantName: 'Budi Santoso',
    companyOrStoreName: 'Toko Sehat Nusantara',
    email: 'budi@example.com',
    phoneWhatsapp: '+62 812 3456 7890',
    cityProvince: 'Bandung, Jawa Barat',
    partnershipTier: 'dgoinks_hub',
    businessSummary:
      'Operating a neighborhood wellness distribution point with dedicated clean storage for natural products.',
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.errors, {});
});

test('validateContactInquiry validates sender email and message length', () => {
  const invalid = validateContactInquiry({
    senderName: '',
    senderEmail: 'bad',
    organization: '',
    subject: 'Hi',
    message: 'Short',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.senderName);
  assert.ok(invalid.errors.senderEmail);
  assert.ok(invalid.errors.subject);
  assert.ok(invalid.errors.message);

  const valid = validateContactInquiry({
    senderName: 'Siti Rahma',
    senderEmail: 'siti@example.com',
    organization: 'Koperasi Sejahtera',
    subject: 'Institutional Supply Inquiry',
    message: 'We would like to request information regarding onboarding as an institutional partner.',
  });
  assert.equal(valid.valid, true);
});

test('filterCatalogProducts and sortCatalogProducts work accurately', () => {
  const sampleRecords: ProductRecord[] = [
    {
      id: '1',
      categoryId: 'c1',
      categoryName: 'Botanical Oils',
      categorySlug: 'botanical-oils',
      slug: 'sample-oil',
      sku: 'DG-001',
      name: 'Zaitun Herbal Oil',
      shortDescription: 'Cold-pressed botanical oil',
      description: 'Natural soothing blend',
      naturalIngredients: 'Olive oil, eucalyptus leaf extract',
      nutritionInfo: null,
      verifiedBenefits: 'Supports daily topical comfort',
      intendedUse: 'External care',
      packagingInfo: 'Amber glass bottle',
      storageInstructions: 'Store in cool dry place',
      originInfo: 'Indonesia',
      halalReference: null,
      unitLabel: '100 ml',
      priceAmount: 120000,
      currency: 'IDR',
      imageUrl: null,
      galleryImages: [],
      availableStock: 10,
      status: 'active',
      isFeatured: false,
    },
    {
      id: '2',
      categoryId: 'c2',
      categoryName: 'Natural Beverages',
      categorySlug: 'natural-beverages',
      slug: 'sample-tea',
      sku: 'DG-002',
      name: 'Ginger Leaf Infusion',
      shortDescription: 'Dried botanical infusion',
      description: 'Warming natural beverage',
      naturalIngredients: 'Dried ginger root, lemongrass',
      nutritionInfo: null,
      verifiedBenefits: null,
      intendedUse: 'Daily herbal drink',
      packagingInfo: 'Kraft box',
      storageInstructions: 'Keep sealed away from moisture',
      originInfo: 'West Java',
      halalReference: null,
      unitLabel: '20 sachets',
      priceAmount: 55000,
      currency: 'IDR',
      imageUrl: null,
      galleryImages: [],
      availableStock: null,
      status: 'active',
      isFeatured: true,
    },
  ];

  assert.equal(filterCatalogProducts(sampleRecords, '', 'all').length, 2);
  assert.equal(filterCatalogProducts(sampleRecords, 'lemongrass', 'all').length, 1);
  assert.equal(filterCatalogProducts(sampleRecords, '', 'botanical-oils').length, 1);
  assert.equal(sortCatalogProducts(sampleRecords, 'featured')[0].id, '2');
  assert.equal(sortCatalogProducts(sampleRecords, 'name_asc')[0].id, '2');
  assert.equal(sortCatalogProducts(sampleRecords, 'price_asc')[0].id, '2');
  assert.equal(sortCatalogProducts(sampleRecords, 'price_desc')[0].id, '1');
  assert.equal(formatCurrencyAmount(null), null);
});

test('toPublicLocationRecord enforces approval, public opt-in, and strips sensitive fields', () => {
  const unapproved = toPublicLocationRecord({
    id: 'p1',
    partnerCode: 'HUB-01',
    partnerTier: 'dgoinks_hub',
    businessName: 'Hidden Hub',
    cityProvince: 'Bandung',
    verificationStatus: 'pending_review',
    isPublicListed: true,
    publicAddress: 'Jl. Merdeka',
    publicContact: null,
    operatingHours: null,
    latitude: '-6.9175',
    longitude: '107.6191',
    userId: 'secret-user',
    phoneWhatsapp: '+62811111111',
  });
  assert.equal(unapproved, null);

  const privateApproved = toPublicLocationRecord({
    id: 'p2',
    partnerCode: 'HUB-02',
    partnerTier: 'dgoinks_hub',
    businessName: 'Opt-Out Hub',
    cityProvince: 'Surabaya',
    verificationStatus: 'approved',
    isPublicListed: false,
    publicAddress: 'Private address',
    publicContact: null,
    operatingHours: null,
    latitude: null,
    longitude: null,
  });
  assert.equal(privateApproved, null);

  const publicApproved = toPublicLocationRecord({
    id: 'p3',
    partnerCode: 'HUB-BDG-01',
    partnerTier: 'dgoinks_hub',
    businessName: 'DGOINKS Hub Bandung',
    cityProvince: 'Bandung, Jawa Barat',
    verificationStatus: 'approved',
    isPublicListed: true,
    publicAddress: 'Jl. Contoh Publik No. 1',
    publicContact: 'hub-bdg@example.com',
    operatingHours: 'Mon–Sat 09:00–17:00',
    latitude: '-6.9175',
    longitude: '107.6191',
    userId: 'private-user-id',
    contactPerson: 'Private Person',
    phoneWhatsapp: '+62899999999',
  });
  assert.ok(publicApproved);
  assert.equal((publicApproved as any).userId, undefined);
  assert.equal((publicApproved as any).phoneWhatsapp, undefined);
  assert.equal(publicApproved.latitude, -6.9175);

  const filtered = filterPublicLocations([publicApproved], 'bandung', 'dgoinks_hub');
  assert.equal(filtered.length, 1);
  assert.equal(filterPublicLocations([publicApproved], 'jakarta', 'all').length, 0);
});

test('filterFaqs filters baseline FAQs by query and category', () => {
  assert.ok(BASELINE_PLATFORM_FAQS.length >= 4);
  const partnerFaqs = filterFaqs(BASELINE_PLATFORM_FAQS, '', 'Partnership');
  assert.ok(partnerFaqs.length >= 2);
  const mlmFaqs = filterFaqs(BASELINE_PLATFORM_FAQS, 'MLM', 'all');
  assert.equal(mlmFaqs.length, 1);
});

test('validateRegistrationInput, validateLoginInput, and validateAddressInput enforce data integrity', () => {
  const badReg = validateRegistrationInput({
    fullName: 'A',
    email: 'invalid',
    phoneWhatsapp: '123',
    password: 'short',
  });
  assert.equal(badReg.valid, false);
  assert.ok(badReg.errors.fullName);
  assert.ok(badReg.errors.email);
  assert.ok(badReg.errors.phoneWhatsapp);
  assert.ok(badReg.errors.password);

  const okReg = validateRegistrationInput({
    fullName: 'Ayu Lestari',
    email: 'ayu@example.com',
    phoneWhatsapp: '+62 812 9988 7766',
    password: 'StrongPassword123',
  });
  assert.equal(okReg.valid, true);

  const badLogin = validateLoginInput({ email: 'nope', password: '' });
  assert.equal(badLogin.valid, false);

  const okAddr = validateAddressInput({
    label: 'Home',
    recipientName: 'Ayu Lestari',
    phoneWhatsapp: '081299887766',
    streetLine: 'Jl. Diponegoro No. 14',
    district: 'Cibeunying',
    city: 'Bandung',
    province: 'Jawa Barat',
    postalCode: '40115',
  });
  assert.equal(okAddr.valid, true);
});
