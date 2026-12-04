import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_PARTNERSHIP_SUBMENUS,
  AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
  AFFILIATE_RESELLER_SIDEBAR_MENUS,
  canActivatePartnerMembership,
  canAdminApproveApplication,
  canCancelPartnerApplication,
  canSubmitPartnerApplication,
  evaluateSupplierProductProposalInput,
  filterAdminApplicationsBySubmenu,
  getInitialPaymentStatusForTier,
  getRequiredRegistrationFeeAmount,
  isCommissionEligiblePaymentCategory,
  requiresRegistrationFee,
  resolveUserAvailableWorkspaces,
  validateAffiliateAttribution,
  validateRegistrationPaymentAmount,
} from './unifiedPartnership';

test('Affiliate Reseller requires exact Rp50.000 fee while Hub, Distributor, and Supplier do not', () => {
  assert.equal(requiresRegistrationFee('reseller'), true);
  assert.equal(getRequiredRegistrationFeeAmount('reseller'), AFFILIATE_RESELLER_REGISTRATION_FEE_IDR);
  assert.equal(getInitialPaymentStatusForTier('reseller'), 'UNPAID');

  for (const freeTier of ['dgoinks_hub', 'distributor', 'supplier']) {
    assert.equal(requiresRegistrationFee(freeTier), false);
    assert.equal(getRequiredRegistrationFeeAmount(freeTier), 0);
    assert.equal(getInitialPaymentStatusForTier(freeTier), 'NOT_REQUIRED');
    assert.equal(validateRegistrationPaymentAmount(freeTier, 50000).valid, false);
  }

  assert.equal(validateRegistrationPaymentAmount('reseller', 50000).valid, true);
  assert.equal(validateRegistrationPaymentAmount('reseller', 45000).valid, false);
  assert.equal(validateRegistrationPaymentAmount('reseller', 0).valid, false);
});

test('Partner application submission & cancellation rules enforce agreement and active tiers', () => {
  assert.equal(
    canSubmitPartnerApplication({
      currentStatus: 'DRAFT',
      tier: 'strategic_partner',
      hasAcceptedAgreement: true,
      applicantName: 'Budi',
      companyOrStoreName: 'Toko Budi',
      cityProvince: 'Bandung',
      businessSummary: 'Valid partnership description here.',
    }).allowed,
    false
  );

  assert.equal(
    canSubmitPartnerApplication({
      currentStatus: 'DRAFT',
      tier: 'reseller',
      hasAcceptedAgreement: false,
      applicantName: 'Budi',
      companyOrStoreName: 'Toko Budi',
      cityProvince: 'Bandung',
      businessSummary: 'Valid affiliate reseller description.',
    }).allowed,
    false
  );

  assert.equal(
    canSubmitPartnerApplication({
      currentStatus: 'REVISION_REQUIRED',
      tier: 'supplier',
      hasAcceptedAgreement: true,
      applicantName: 'Sari',
      companyOrStoreName: 'CV Herbal Nusantara',
      cityProvince: 'Yogyakarta',
      businessSummary: 'Producing cold-pressed botanical oils with halal traceability.',
    }).allowed,
    true
  );

  assert.equal(canCancelPartnerApplication('DRAFT'), true);
  assert.equal(canCancelPartnerApplication('SUBMITTED'), true);
  assert.equal(canCancelPartnerApplication('APPROVED'), false);
});

test('Admin approval & activation enforce non-self-approval and Rp50.000 PAID gate for Affiliate Reseller', () => {
  const selfApproval = canAdminApproveApplication({
    actorUserId: 'user-1',
    actorEmail: 'admin@dgoinks.com',
    applicantUserId: 'user-1',
    applicantEmail: 'admin@dgoinks.com',
    tier: 'reseller',
    applicationStatus: 'UNDER_REVIEW',
    paymentStatus: 'PAID',
    hasAcceptedAgreement: true,
  });
  assert.equal(selfApproval.allowed, false);

  const unpaidReseller = canAdminApproveApplication({
    actorUserId: 'admin-1',
    actorEmail: 'admin@dgoinks.com',
    applicantUserId: 'member-1',
    applicantEmail: 'member@example.com',
    tier: 'reseller',
    applicationStatus: 'SUBMITTED',
    paymentStatus: 'PENDING',
    hasAcceptedAgreement: true,
  });
  assert.equal(unpaidReseller.allowed, false);

  const paidReseller = canAdminApproveApplication({
    actorUserId: 'admin-1',
    actorEmail: 'admin@dgoinks.com',
    applicantUserId: 'member-1',
    applicantEmail: 'member@example.com',
    tier: 'reseller',
    applicationStatus: 'SUBMITTED',
    paymentStatus: 'PAID',
    hasAcceptedAgreement: true,
  });
  assert.equal(paidReseller.allowed, true);

  assert.equal(
    canActivatePartnerMembership({
      tier: 'reseller',
      applicationStatus: 'APPROVED',
      paymentStatus: 'UNPAID',
    }).allowed,
    false
  );
  assert.equal(
    canActivatePartnerMembership({
      tier: 'reseller',
      applicationStatus: 'APPROVED',
      paymentStatus: 'PAID',
    }).allowed,
    true
  );
  assert.equal(
    canActivatePartnerMembership({
      tier: 'supplier',
      applicationStatus: 'APPROVED',
      paymentStatus: 'NOT_REQUIRED',
    }).allowed,
    true
  );
});

test('Affiliate attribution blocks self-referral and never pays commission on Rp50.000 registration fee', () => {
  assert.equal(
    validateAffiliateAttribution({
      affiliateUserId: 'aff-1',
      affiliateActivationStatus: 'ACTIVE',
      buyerUserId: 'aff-1',
    }).eligible,
    false
  );
  assert.equal(
    validateAffiliateAttribution({
      affiliateUserId: 'aff-1',
      affiliateActivationStatus: 'SUSPENDED',
      buyerUserId: 'buyer-2',
    }).eligible,
    false
  );
  assert.equal(
    validateAffiliateAttribution({
      affiliateUserId: 'aff-1',
      affiliateActivationStatus: 'ACTIVE',
      buyerUserId: 'buyer-2',
    }).eligible,
    true
  );

  assert.equal(isCommissionEligiblePaymentCategory('partner_registration'), false);
  assert.equal(isCommissionEligiblePaymentCategory('product_order'), true);
});

test('One Account Multiple Roles workspace resolution & Admin 13 submenu / Affiliate 15 menu specs', () => {
  const workspaces = resolveUserAvailableWorkspaces({
    roleCode: 'customer_member',
    secondaryRoles: ['reseller', 'dgoinks_hub'],
    partnerTierMemberships: [
      { partnerTier: 'reseller', partnerCode: 'DG-RSL-001', activationStatus: 'ACTIVE' },
      { partnerTier: 'dgoinks_hub', partnerCode: 'DG-HUB-001', activationStatus: 'ACTIVE' },
      { partnerTier: 'supplier', partnerCode: 'DG-SUP-001', activationStatus: 'PENDING_ACTIVATION' },
    ],
  });
  const codes = workspaces.map((w) => w.roleCode);
  assert.deepEqual(codes, ['customer_member', 'reseller', 'dgoinks_hub']);

  assert.equal(AFFILIATE_RESELLER_SIDEBAR_MENUS.length, 15);
  assert.equal(ADMIN_PARTNERSHIP_SUBMENUS.length, 13);

  const sampleApps = [
    { partnershipTier: 'reseller', applicationStatus: 'SUBMITTED', paymentStatus: 'PENDING', activationStatus: 'INACTIVE' },
    { partnershipTier: 'dgoinks_hub', applicationStatus: 'APPROVED', paymentStatus: 'NOT_REQUIRED', activationStatus: 'ACTIVE' },
    { partnershipTier: 'supplier', applicationStatus: 'REVISION_REQUIRED', paymentStatus: 'NOT_REQUIRED', activationStatus: 'INACTIVE' },
    { partnershipTier: 'distributor', applicationStatus: 'REJECTED', paymentStatus: 'NOT_REQUIRED', activationStatus: 'INACTIVE' },
  ];
  assert.equal(filterAdminApplicationsBySubmenu(sampleApps, 'pm_resellers').length, 1);
  assert.equal(filterAdminApplicationsBySubmenu(sampleApps, 'pm_payments').length, 1);
  assert.equal(filterAdminApplicationsBySubmenu(sampleApps, 'pm_revisions').length, 1);
  assert.equal(filterAdminApplicationsBySubmenu(sampleApps, 'pm_rejected').length, 1);
  assert.equal(filterAdminApplicationsBySubmenu(sampleApps, 'pm_activation').length, 1);
});

test('Supplier product proposal validation rejects below-HPP retail pricing', () => {
  const bad = evaluateSupplierProductProposalInput({
    productName: 'A',
    unitLabel: '',
    naturalIngredients: 'Jahe',
    proposedHppAmount: 50000,
    proposedRetailPriceAmount: 40000,
    description: 'Pendek',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.proposedRetailPriceAmount);

  const good = evaluateSupplierProductProposalInput({
    productName: 'Minyak Sereh Alami DGOINKS',
    unitLabel: '100 ml',
    naturalIngredients: 'Cymbopogon citratus oil, cold-pressed olive carrier',
    proposedHppAmount: 42000,
    proposedRetailPriceAmount: 69000,
    description: 'Minyak esensial sereh alami untuk aromaterapi dan perawatan harian keluarga.',
  });
  assert.equal(good.valid, true);
});
