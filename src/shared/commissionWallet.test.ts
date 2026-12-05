import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  canApplyWalletOutflow,
  canApproveWithSeparation,
  canTransitionSettlementStatus,
  computeCommissionForTransaction,
  computeNetEligibleAffiliateCommission,
  deriveWalletBalancesFromLedger,
  evaluateReconciliationSummary,
  mapCommissionLifecycleStatus,
  validateCommissionPolicyInput,
  validateDirectReferralPair,
  validateProductAffiliateEligibility,
  type CommissionPolicyRule,
} from './commissionWallet';

const ACTIVE_PCT_POLICY: CommissionPolicyRule = {
  id: 'pol-1',
  code: 'RESELLER_DIRECT_5PCT',
  policyStatus: 'active',
  mlmProhibited: true,
  applicablePartnerTier: 'reseller',
  applicableTransactionType: 'direct_referral_sale',
  calculationBasis: 'subtotal_excluding_shipping',
  commissionType: 'percentage',
  commissionRateBps: 500, // 5.00%
  fixedAmount: null,
  minOrderAmount: 100000,
  maxLimitAmount: 250000,
  effectiveStartAt: '2026-01-01',
  effectiveEndAt: '2026-12-31',
  approvedByUserId: 'admin-2',
};

describe('Prompt 6 Commission Engine & Partner Wallet Domain Logic', () => {
  test('rejects MLM policies and validates rates/thresholds cleanly', () => {
    const mlmRes = validateCommissionPolicyInput({
      code: 'BAD_MLM',
      name: 'Invalid Recruitment Bonus',
      description: 'Multi-level test',
      applicablePartnerTier: 'reseller',
      applicableTransactionType: 'direct_referral_sale',
      calculationBasis: 'subtotal_excluding_shipping',
      commissionType: 'percentage',
      commissionRateBps: 500,
      mlmProhibited: false,
    });
    assert.equal(mlmRes.valid, false);
    assert.ok(mlmRes.errors.mlmProhibited);

    const validRes = validateCommissionPolicyInput({
      code: 'HUB_FULFILL_FIXED',
      name: 'Hub Handling Fee',
      description: 'Fixed fee per verified hub fulfillment order.',
      applicablePartnerTier: 'dgoinks_hub',
      applicableTransactionType: 'partner_fulfillment',
      calculationBasis: 'subtotal_excluding_shipping',
      commissionType: 'fixed_amount',
      fixedAmount: 15000,
      minOrderAmount: 50000,
      mlmProhibited: true,
    });
    assert.equal(validRes.valid, true);
  });

  test('enforces direct referral single-parent relationship and blocks self-referral', () => {
    const selfCheck = validateDirectReferralPair({
      referrerUserId: 'u1',
      referredUserId: 'u1',
      referrerMemberId: 'ID00001',
      referredMemberId: 'ID00002',
    });
    assert.equal(selfCheck.valid, false);

    const overwriteCheck = validateDirectReferralPair({
      referrerUserId: 'u2',
      referredUserId: 'u3',
      referrerMemberId: 'ID00002',
      referredMemberId: 'ID00003',
      existingReferrerForReferred: 'ID00001',
    });
    assert.equal(overwriteCheck.valid, false);

    const cleanCheck = validateDirectReferralPair({
      referrerUserId: 'u1',
      referredUserId: 'u3',
      referrerMemberId: 'ID00001',
      referredMemberId: 'ID00003',
    });
    assert.equal(cleanCheck.valid, true);
  });

  test('enforces separation of duties for creators and beneficiaries', () => {
    assert.equal(
      canApproveWithSeparation({
        actorUserId: 'admin-1',
        creatorOrRequesterUserId: 'admin-1',
      }).allowed,
      false
    );
    assert.equal(
      canApproveWithSeparation({
        actorUserId: 'partner-u1',
        creatorOrRequesterUserId: 'admin-1',
        beneficiaryUserId: 'partner-u1',
      }).allowed,
      false
    );
    assert.equal(
      canApproveWithSeparation({
        actorUserId: 'admin-2',
        creatorOrRequesterUserId: 'admin-1',
        beneficiaryUserId: 'partner-u1',
      }).allowed,
      true
    );
  });

  test('does NOT calculate commissions when no approved active policy exists or payment unpaid', () => {
    const noPolicy = computeCommissionForTransaction({
      orderId: 'ord-1',
      orderNumber: 'DG-001',
      orderStatus: 'confirmed',
      paymentStatus: 'paid',
      orderSubtotalAmount: 500000,
      orderShippingAmount: 20000,
      orderDiscountAmount: 0,
      orderTotalAmount: 520000,
      orderCreatedAt: '2026-06-01T10:00:00Z',
      buyerUserId: 'buyer-1',
      partnerId: 'part-1',
      partnerUserId: 'u-part-1',
      partnerTier: 'reseller',
      partnerVerificationStatus: 'approved',
      hasDirectReferralLink: true,
      isPartnerFulfillment: false,
      isPartnerOwnOrder: false,
      policy: null,
    });
    assert.equal(noPolicy.eligible, false);
    assert.equal(noPolicy.commissionAmount, 0);

    const unpaid = computeCommissionForTransaction({
      orderId: 'ord-1',
      orderNumber: 'DG-001',
      orderStatus: 'pending',
      paymentStatus: 'unpaid',
      orderSubtotalAmount: 500000,
      orderShippingAmount: 20000,
      orderDiscountAmount: 0,
      orderTotalAmount: 520000,
      orderCreatedAt: '2026-06-01T10:00:00Z',
      buyerUserId: 'buyer-1',
      partnerId: 'part-1',
      partnerUserId: 'u-part-1',
      partnerTier: 'reseller',
      partnerVerificationStatus: 'approved',
      hasDirectReferralLink: true,
      isPartnerFulfillment: false,
      isPartnerOwnOrder: false,
      policy: ACTIVE_PCT_POLICY,
    });
    assert.equal(unpaid.eligible, false);
  });

  test('calculates percentage commission accurately with cap and prevents duplicates', () => {
    const res = computeCommissionForTransaction({
      orderId: 'ord-2',
      orderNumber: 'DG-002',
      orderStatus: 'completed',
      paymentStatus: 'paid',
      orderSubtotalAmount: 400000,
      orderShippingAmount: 25000,
      orderDiscountAmount: 0,
      orderTotalAmount: 425000,
      orderCreatedAt: '2026-06-10T10:00:00Z',
      buyerUserId: 'buyer-1',
      partnerId: 'part-1',
      partnerUserId: 'u-part-1',
      partnerTier: 'reseller',
      partnerVerificationStatus: 'approved',
      hasDirectReferralLink: true,
      isPartnerFulfillment: false,
      isPartnerOwnOrder: false,
      policy: ACTIVE_PCT_POLICY,
    });
    assert.equal(res.eligible, true);
    assert.equal(res.eligibleBaseAmount, 400000);
    assert.equal(res.commissionAmount, 20000); // 5% of 400,000 excluding shipping

    // Capped at 250,000
    const capped = computeCommissionForTransaction({
      orderId: 'ord-3',
      orderNumber: 'DG-003',
      orderStatus: 'completed',
      paymentStatus: 'paid',
      orderSubtotalAmount: 10000000,
      orderShippingAmount: 0,
      orderDiscountAmount: 0,
      orderTotalAmount: 10000000,
      orderCreatedAt: '2026-06-10T10:00:00Z',
      buyerUserId: 'buyer-1',
      partnerId: 'part-1',
      partnerUserId: 'u-part-1',
      partnerTier: 'reseller',
      partnerVerificationStatus: 'approved',
      hasDirectReferralLink: true,
      isPartnerFulfillment: false,
      isPartnerOwnOrder: false,
      policy: ACTIVE_PCT_POLICY,
    });
    assert.equal(capped.commissionAmount, 250000);

    // Duplicate idempotency key rejected
    const dup = computeCommissionForTransaction({
      orderId: 'ord-2',
      orderNumber: 'DG-002',
      orderStatus: 'completed',
      paymentStatus: 'paid',
      orderSubtotalAmount: 400000,
      orderShippingAmount: 25000,
      orderDiscountAmount: 0,
      orderTotalAmount: 425000,
      orderCreatedAt: '2026-06-10T10:00:00Z',
      buyerUserId: 'buyer-1',
      partnerId: 'part-1',
      partnerUserId: 'u-part-1',
      partnerTier: 'reseller',
      partnerVerificationStatus: 'approved',
      hasDirectReferralLink: true,
      isPartnerFulfillment: false,
      isPartnerOwnOrder: false,
      policy: ACTIVE_PCT_POLICY,
      existingIdempotencyKeys: new Set([res.idempotencyKey]),
    });
    assert.equal(dup.eligible, false);
    assert.equal(dup.duplicate, true);
  });

  test('derives wallet balances strictly from ledger entries & prevents negative balances', () => {
    const derived = deriveWalletBalancesFromLedger(
      [
        { transactionType: 'COMMISSION_CREDIT', amount: 100000 },
        { transactionType: 'MANUAL_ADJUSTMENT_CREDIT', amount: 25000 },
        { transactionType: 'MANUAL_ADJUSTMENT_DEBIT', amount: 10000 },
        { transactionType: 'SETTLEMENT_RESERVATION', amount: 50000 },
        { transactionType: 'SETTLEMENT_DEBIT', amount: 50000 },
      ],
      15000
    );
    assert.equal(derived.availableBalance, 65000);
    assert.equal(derived.reservedBalance, 0);
    assert.equal(derived.pendingBalance, 15000);
    assert.equal(derived.totalCredited, 125000);
    assert.equal(derived.totalDebited, 60000);
    assert.equal(derived.negativeBalanceAnomaly, false);

    assert.equal(
      canApplyWalletOutflow({ walletStatus: 'active', availableBalance: 65000, amount: 70000 })
        .allowed,
      false
    );
    assert.equal(
      canApplyWalletOutflow({ walletStatus: 'frozen', availableBalance: 65000, amount: 10000 })
        .allowed,
      false
    );
  });

  test('enforces settlement state machine and detects reconciliation variance', () => {
    assert.equal(canTransitionSettlementStatus('DRAFT', 'PENDING_APPROVAL'), true);
    assert.equal(canTransitionSettlementStatus('DRAFT', 'PAID'), false);
    assert.equal(canTransitionSettlementStatus('PAID', 'RECONCILED'), true);

    const matched = evaluateReconciliationSummary({
      walletReportedAvailable: 65000,
      walletReportedReserved: 0,
      ledgerSumAvailable: 65000,
      ledgerSumReserved: 0,
      totalCreditedCommissionLedger: 100000,
      totalCreditedCommissionRecords: 100000,
      negativeAnomalyCount: 0,
    });
    assert.equal(matched.status, 'matched');
    assert.equal(matched.varianceAmount, 0);

    const mismatch = evaluateReconciliationSummary({
      walletReportedAvailable: 70000,
      walletReportedReserved: 0,
      ledgerSumAvailable: 65000,
      ledgerSumReserved: 0,
      totalCreditedCommissionLedger: 100000,
      totalCreditedCommissionRecords: 90000,
      negativeAnomalyCount: 0,
    });
    assert.equal(mismatch.status, 'mismatch_detected');
    assert.equal(mismatch.mismatchCount, 2);
  });

  test('validates product affiliate eligibility & HPP margin safeguards strictly', () => {
    // Disabled without HPP -> not_configured
    const disabledNoHpp = validateProductAffiliateEligibility({
      priceAmount: 100000,
      verifiedHppAmount: null,
      affiliateEligible: false,
    });
    assert.equal(disabledNoHpp.valid, true);
    assert.equal(disabledNoHpp.eligibilityStatus, 'not_configured');
    assert.equal(disabledNoHpp.expectedCommissionAmount, 5000);

    // Disabled with HPP -> ineligible
    const disabledWithHpp = validateProductAffiliateEligibility({
      priceAmount: 100000,
      verifiedHppAmount: 80000,
      affiliateEligible: false,
    });
    assert.equal(disabledWithHpp.valid, true);
    assert.equal(disabledWithHpp.eligibilityStatus, 'ineligible');

    // Enabling without verified HPP (> 0) fails
    const missingHpp = validateProductAffiliateEligibility({
      priceAmount: 100000,
      verifiedHppAmount: null,
      affiliateEligible: true,
    });
    assert.equal(missingHpp.valid, false);
    assert.equal(missingHpp.eligibilityStatus, 'not_configured');

    const zeroHpp = validateProductAffiliateEligibility({
      priceAmount: 100000,
      verifiedHppAmount: 0,
      affiliateEligible: true,
    });
    assert.equal(zeroHpp.valid, false);

    // Enabling when margin after commission is zero or negative fails
    const insufficientMargin = validateProductAffiliateEligibility({
      priceAmount: 100000,
      verifiedHppAmount: 95000, // 100k - 95k - 5k = 0 <= 0
      affiliateEligible: true,
    });
    assert.equal(insufficientMargin.valid, false);
    assert.equal(insufficientMargin.eligibilityStatus, 'ineligible');
    assert.equal(insufficientMargin.netMarginAfterCommission, 0);

    // Custom rate exceeding positive net margin fails
    const customRateLoss = validateProductAffiliateEligibility({
      priceAmount: 100000,
      verifiedHppAmount: 90000,
      affiliateEligible: true,
      commissionRateBps: 1200, // 12% = 12,000 -> net = -2,000
    });
    assert.equal(customRateLoss.valid, false);
    assert.equal(customRateLoss.netMarginAfterCommission, -2000);

    // Valid configuration passes with exact figures
    const okDefault = validateProductAffiliateEligibility({
      priceAmount: 100000,
      verifiedHppAmount: 65000,
      affiliateEligible: true,
    });
    assert.equal(okDefault.valid, true);
    assert.equal(okDefault.eligibilityStatus, 'eligible');
    assert.equal(okDefault.effectiveRateBps, 500);
    assert.equal(okDefault.expectedCommissionAmount, 5000);
    assert.equal(okDefault.grossMarginAmount, 35000);
    assert.equal(okDefault.netMarginAfterCommission, 30000);

    // Valid custom rate override (8% = 800 bps)
    const okCustom = validateProductAffiliateEligibility({
      priceAmount: 200000,
      verifiedHppAmount: 120000,
      affiliateEligible: true,
      commissionRateBps: 800,
      defaultRateBps: 500,
    });
    assert.equal(okCustom.valid, true);
    assert.equal(okCustom.effectiveRateBps, 800);
    assert.equal(okCustom.expectedCommissionAmount, 16000);
  });

  test('computes Net Eligible Product Sales commissions (Rp100k->5k, Rp200k->10k, Rp500k->25k) excluding fees/discounts/ineligible items', () => {
    const c100 = computeNetEligibleAffiliateCommission({
      items: [
        {
          productId: 'p1',
          productName: 'Madu Murni',
          quantity: 1,
          lineTotalAmount: 100000,
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
        },
      ],
    });
    assert.equal(c100.eligible, true);
    assert.equal(c100.eligibleBaseAmount, 100000);
    assert.equal(c100.commissionAmount, 5000);

    const c200 = computeNetEligibleAffiliateCommission({
      items: [
        {
          productId: 'p1',
          productName: 'Madu Murni',
          quantity: 2,
          lineTotalAmount: 200000,
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
        },
      ],
      orderShippingAmount: 22000,
      orderTaxAmount: 11000,
      orderServiceFeeAmount: 2500,
      orderTransactionFeeAmount: 4500,
    });
    assert.equal(c200.eligibleBaseAmount, 200000);
    assert.equal(c200.commissionAmount, 10000);
    assert.equal(c200.excludedAmount, 40000); // shipping + tax + serviceFee + txFee

    const c500 = computeNetEligibleAffiliateCommission({
      items: [
        {
          productId: 'p1',
          productName: 'Paket Herbal',
          quantity: 5,
          lineTotalAmount: 500000,
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
        },
      ],
    });
    assert.equal(c500.eligibleBaseAmount, 500000);
    assert.equal(c500.commissionAmount, 25000);

    // Mixed eligible + ineligible + prorated discount
    const mixed = computeNetEligibleAffiliateCommission({
      items: [
        {
          productId: 'p-elig',
          productName: 'Produk Eligible',
          quantity: 1,
          lineTotalAmount: 200000,
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
        },
        {
          productId: 'p-inelig',
          productName: 'Produk Margin Tipis',
          quantity: 1,
          lineTotalAmount: 100000,
          affiliateEligible: false,
          commissionEligibilityStatus: 'ineligible',
        },
      ],
      orderDiscountAmount: 30000, // Prorated: 200k/300k * 30k = 20k on eligible item -> net 180k -> 5% = 9k
      orderShippingAmount: 15000,
      orderServiceFeeAmount: 5000,
    });
    assert.equal(mixed.eligible, true);
    assert.equal(mixed.eligibleItemsCount, 1);
    assert.equal(mixed.ineligibleItemsCount, 1);
    assert.equal(mixed.eligibleBaseAmount, 180000);
    assert.equal(mixed.commissionAmount, 9000);
    assert.equal(mixed.excludedAmount, 100000 + 20000 + 15000 + 5000); // 140000
    assert.equal(mixed.lineBreakdowns[1].eligible, false);
    assert.ok(mixed.lineBreakdowns[1].exclusionReason);
  });

  test('maps raw commission & payout statuses to canonical 5-state lifecycle', () => {
    assert.equal(mapCommissionLifecycleStatus('pending_review'), 'Pending');
    assert.equal(mapCommissionLifecycleStatus('approved'), 'Approved');
    assert.equal(mapCommissionLifecycleStatus('credited'), 'Approved');
    assert.equal(mapCommissionLifecycleStatus('credited', { isPaidOut: true }), 'Paid');
    assert.equal(mapCommissionLifecycleStatus('paid'), 'Paid');
    assert.equal(mapCommissionLifecycleStatus('reversed'), 'Reversed');
    assert.equal(mapCommissionLifecycleStatus('cancelled'), 'Cancelled');
    assert.equal(mapCommissionLifecycleStatus('rejected'), 'Cancelled');
  });
});
