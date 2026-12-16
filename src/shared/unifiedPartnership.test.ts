import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_PARTNERSHIP_SUBMENUS,
  AFFILIATE_ONBOARDING_STEPS,
  AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
  AFFILIATE_RESELLER_SIDEBAR_MENUS,
  AFFILIATE_VO_MENU_GROUPS,
  AFFILIATE_VO_MOBILE_BOTTOM_TABS,
  canActivatePartnerMembership,
  canAdminApproveApplication,
  canAdminInitialApproveAffiliate,
  canCancelPartnerApplication,
  canSubmitPartnerApplication,
  computeAffiliateConversionRate,
  computeAffiliatePerformanceSnapshot,
  evaluateSupplierProductProposalInput,
  filterAdminApplicationsBySubmenu,
  filterReferralOrders,
  getInitialPaymentStatusForTier,
  getRequiredRegistrationFeeAmount,
  isCommissionEligiblePaymentCategory,
  requiresRegistrationFee,
  resolveMemberRoleStatuses,
  resolvePostLoginDestination,
  resolveUserAvailableWorkspaces,
  summarizeAffiliateCommissions,
  validateAffiliateAttribution,
  validateRegistrationPaymentAmount,
} from './unifiedPartnership';

test('Affiliate Reseller requires exact Rp50.000 fee while Hub and Supplier do not', () => {
  assert.equal(requiresRegistrationFee('reseller'), true);
  assert.equal(getRequiredRegistrationFeeAmount('reseller'), AFFILIATE_RESELLER_REGISTRATION_FEE_IDR);
  assert.equal(getInitialPaymentStatusForTier('reseller'), 'UNPAID');

  for (const freeTier of ['dgoinks_hub', 'supplier']) {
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
      tier: 'distributor',
      hasAcceptedAgreement: true,
      applicantName: 'Budi',
      companyOrStoreName: 'PT Distributor Lama',
      cityProvince: 'Bandung',
      businessSummary: 'Retired distributor tier must be rejected.',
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
    canAdminInitialApproveAffiliate({
      actorUserId: 'user-1',
      actorEmail: 'admin@dgoinks.com',
      applicantUserId: 'user-1',
      applicantEmail: 'admin@dgoinks.com',
      tier: 'reseller',
      applicationStatus: 'SUBMITTED',
      hasAcceptedAgreement: true,
    }).allowed,
    false
  );

  assert.equal(
    canAdminInitialApproveAffiliate({
      actorUserId: 'admin-1',
      actorEmail: 'admin@dgoinks.com',
      applicantUserId: 'member-1',
      applicantEmail: 'member@example.com',
      tier: 'reseller',
      applicationStatus: 'SUBMITTED',
      hasAcceptedAgreement: true,
    }).allowed,
    true
  );

  assert.equal(
    canActivatePartnerMembership({
      tier: 'reseller',
      applicationStatus: 'PAYMENT_VERIFIED',
      paymentStatus: 'UNPAID',
    }).allowed,
    false
  );
  assert.equal(
    canActivatePartnerMembership({
      tier: 'reseller',
      applicationStatus: 'PAYMENT_VERIFIED',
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

test('Virtual Office post-login routing enforces server-verified roles & blocks unapproved role access', () => {
  const resellerLogin = resolvePostLoginDestination({
    roleCode: 'reseller',
    partnerTierMemberships: [{ partnerTier: 'reseller', partnerCode: 'DG-RSL-1', activationStatus: 'ACTIVE' }],
  });
  assert.equal(resellerLogin.route, 'portal');
  assert.equal(resellerLogin.portalTab, 'role_workspace');
  assert.equal(resellerLogin.workspaceRole, 'reseller');

  const pendingCustomer = resolvePostLoginDestination({
    roleCode: 'customer_member',
    partnerTierMemberships: [
      { partnerTier: 'reseller', partnerCode: 'DG-RSL-2', activationStatus: 'PENDING_ACTIVATION' },
    ],
    preferredWorkspaceRole: 'reseller', // Attempted spoof or stale preference must be ignored
  });
  assert.equal(pendingCustomer.portalTab, 'role_workspace');
  assert.equal(pendingCustomer.workspaceRole, 'customer_member');

  const multiRoleSaved = resolvePostLoginDestination({
    roleCode: 'customer_member',
    secondaryRoles: ['reseller', 'dgoinks_hub'],
    partnerTierMemberships: [
      { partnerTier: 'reseller', partnerCode: 'DG-RSL-3', activationStatus: 'ACTIVE' },
      { partnerTier: 'dgoinks_hub', partnerCode: 'DG-HUB-3', activationStatus: 'ACTIVE' },
    ],
    preferredWorkspaceRole: 'dgoinks_hub',
  });
  assert.equal(multiRoleSaved.workspaceRole, 'dgoinks_hub');
});

test('Virtual Office grouped 15 menus, 5 mobile tabs, 5 onboarding steps, commission summary & order filters', () => {
  const allGroupedItems = AFFILIATE_VO_MENU_GROUPS.flatMap((g) => g.items);
  assert.equal(allGroupedItems.length, 15);
  assert.equal(AFFILIATE_VO_MOBILE_BOTTOM_TABS.length, 5);
  assert.equal(AFFILIATE_VO_MOBILE_BOTTOM_TABS[3].key, 'commission');
  assert.equal(AFFILIATE_ONBOARDING_STEPS.length, 5);

  const bannedLabels = ['My Stock', 'Buy Stock', 'Own Stock', 'Dropship', 'Stock Opname', 'Stock Movement'];
  for (const item of allGroupedItems) {
    for (const banned of bannedLabels) {
      assert.equal(item.labelEn.toLowerCase().includes(banned.toLowerCase()), false);
      assert.equal(item.labelId.toLowerCase().includes(banned.toLowerCase()), false);
    }
  }

  assert.equal(computeAffiliateConversionRate(0, 0), 0);
  assert.equal(computeAffiliateConversionRate(100, 5), 5);
  assert.equal(computeAffiliateConversionRate(20, 30), 100);

  const commSummary = summarizeAffiliateCommissions(
    [
      { status: 'pending', commissionAmount: 15000 },
      { status: 'approved', commissionAmount: 30000 },
      { status: 'paid', commissionAmount: 20000 },
      { status: 'reversed', commissionAmount: 5000 },
    ],
    [{ status: 'paid', requestedAmount: 20000 }],
    30000
  );
  assert.equal(commSummary.totalRecorded, 65000);
  assert.equal(commSummary.pendingAmount, 15000);
  assert.equal(commSummary.approvedAmount, 30000);
  assert.equal(commSummary.paidAmount, 20000);
  assert.equal(commSummary.reversedOrCancelledAmount, 5000);
  assert.equal(commSummary.availableForPayout, 30000);

  const orders = [
    { id: '1', orderNumber: 'ORD-1', orderStatus: 'pending', paymentStatus: 'unpaid', totalAmount: 50000, affiliateCode: 'A', createdAt: '2026-12-04T06:00:00Z' },
    { id: '2', orderNumber: 'ORD-2', orderStatus: 'confirmed', paymentStatus: 'paid', totalAmount: 75000, affiliateCode: 'A', createdAt: '2026-12-03T06:00:00Z' },
    { id: '3', orderNumber: 'ORD-3', orderStatus: 'completed', paymentStatus: 'paid', totalAmount: 100000, affiliateCode: 'A', createdAt: '2026-12-01T06:00:00Z' },
  ];
  assert.equal(filterReferralOrders(orders, 'awaiting_payment').length, 1);
  assert.equal(filterReferralOrders(orders, 'processing').length, 1);
  assert.equal(filterReferralOrders(orders, 'completed').length, 1);

  const perf7d = computeAffiliatePerformanceSnapshot({
    period: '7d',
    links: [{ id: 'l1', productId: 'p1', linkCode: 'DGA-1', title: 'CERAHKU', clicksCount: 4, ordersCount: 2, attributedSalesAmount: 175000 }],
    recentClicks: [{ id: 'c1', linkCode: 'DGA-1', targetPath: '/#products', createdAt: '2026-12-04T05:00:00Z' }],
    orders,
    commissions: [{ id: 'cm1', commissionNumber: 'CM-1', sourceOrderNumber: 'ORD-2', commissionAmount: 7500, status: 'approved', calculatedAt: '2026-12-03T07:00:00Z' }],
    nowMs: Date.parse('2026-12-04T08:00:00Z'),
  });
  assert.equal(perf7d.chartSeries.length, 7);
  assert.equal(perf7d.periodClicks, 1);
  assert.equal(perf7d.periodOrders, 3);
  assert.equal(perf7d.topClickedLinks[0].linkCode, 'DGA-1');
  assert.ok(perf7d.recentActivities.length >= 4);
});

test('resolveMemberRoleStatuses maps all Prompt 02 per-role statuses accurately', () => {
  const defaultStatuses = resolveMemberRoleStatuses({
    accountStatus: 'active',
    roleCode: 'customer_member',
  });
  const byRole = Object.fromEntries(defaultStatuses.map((item) => [item.roleCode, item.statusLabelId]));
  assert.equal(byRole.customer_member, 'Aktif');
  assert.equal(byRole.reseller, 'Belum mengajukan');
  assert.equal(byRole.dgoinks_hub, 'Belum mengajukan');
  assert.equal(byRole.supplier, 'Belum mengajukan');

  const multiStatuses = resolveMemberRoleStatuses({
    accountStatus: 'active',
    roleCode: 'customer_member',
    partnerTierMemberships: [
      { partnerTier: 'reseller', activationStatus: 'ACTIVE' },
      { partnerTier: 'dgoinks_hub', activationStatus: 'SUSPENDED' },
    ],
    applications: [
      { partnershipTier: 'reseller', applicationStatus: 'APPROVED', activationStatus: 'ACTIVE' },
      { partnershipTier: 'dgoinks_hub', applicationStatus: 'PAYMENT_PENDING', activationStatus: 'INACTIVE' },
      { partnershipTier: 'supplier', applicationStatus: 'REJECTED', activationStatus: 'INACTIVE' },
    ],
  });
  const multiMap = Object.fromEntries(multiStatuses.map((item) => [item.roleCode, item.statusLabelId]));
  assert.equal(multiMap.customer_member, 'Aktif');
  assert.equal(multiMap.reseller, 'Aktif');
  assert.equal(multiMap.dgoinks_hub, 'Dinonaktifkan');
  assert.equal(multiMap.supplier, 'Ditolak');

  const pendingStatuses = resolveMemberRoleStatuses({
    accountStatus: 'active',
    roleCode: 'customer_member',
    applications: [
      { partnershipTier: 'reseller', applicationStatus: 'SUBMITTED', activationStatus: 'INACTIVE' },
      { partnershipTier: 'dgoinks_hub', applicationStatus: 'REVISION_REQUIRED', activationStatus: 'INACTIVE' },
      { partnershipTier: 'supplier', applicationStatus: 'APPROVED', activationStatus: 'INACTIVE' },
    ],
  });
  const pendingMap = Object.fromEntries(pendingStatuses.map((item) => [item.roleCode, item.statusLabelId]));
  assert.equal(pendingMap.reseller, 'Pengajuan diproses');
  assert.equal(pendingMap.dgoinks_hub, 'Perlu perbaikan');
  assert.equal(pendingMap.supplier, 'Disetujui');

  const waitingPayment = resolveMemberRoleStatuses({
    accountStatus: 'active',
    roleCode: 'customer_member',
    applications: [
      { partnershipTier: 'dgoinks_hub', applicationStatus: 'APPROVED_PENDING_PAYMENT', activationStatus: 'INACTIVE' },
    ],
  });
  assert.equal(waitingPayment.find((i) => i.roleCode === 'dgoinks_hub')?.statusLabelId, 'Menunggu pembayaran');
});

