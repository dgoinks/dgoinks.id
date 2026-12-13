import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  evaluateHistoricalOrderForCommissionAudit,
  type EvaluateHistoricalOrderInput,
} from './historicalCommissionReconciliation';

function makeBaseInput(overrides: Partial<EvaluateHistoricalOrderInput> = {}): EvaluateHistoricalOrderInput {
  return {
    orderId: 'ord-100',
    orderNumber: 'DGK-HIST-100',
    createdAt: '2026-12-01T10:00:00.000Z',
    paidAt: '2026-12-01T10:05:00.000Z',
    orderStatus: 'completed',
    orderChannel: 'direct',
    paymentStatus: 'paid',
    customerType: 'guest',
    fulfillmentHub: 'DGOINKS Hub Bandung (HUB-BDG-01)',
    orderDiscountAmount: 10000,
    orderShippingAmount: 15000,
    orderTaxAmount: 0,
    orderServiceFeeAmount: 2000,
    orderTransactionFeeAmount: 0,
    orderTotalAmount: 107000,
    promoAffiliateCalculationRule: 'after_promo_net',
    affiliate: {
      userId: 'aff-user-1',
      partnerId: 'part-1',
      profileId: 'aff-prof-1',
      affiliateCode: 'AFF-SITI01',
      affiliateName: 'Siti Affiliate',
      activationStatus: 'ACTIVE',
      referralRelationshipId: null,
    },
    items: [
      {
        productId: 'prod-1',
        productName: 'CERAHKU',
        quantity: 5,
        lineTotalAmount: 100000,
        affiliateEligible: true,
        commissionEligibilityStatus: 'eligible',
        productCommissionRateBps: 500,
      },
    ],
    existingActiveRecordedCommissionAmount: 0,
    defaultRateBps: 500,
    autoApproveOnDelivery: true,
    ...overrides,
  };
}

describe('Historical Affiliate Commission Audit Dry-Run Helper', () => {
  test('computes all 11 mandatory columns accurately on net eligible sales (after_promo_net)', () => {
    const res = evaluateHistoricalOrderForCommissionAudit(makeBaseInput());
    assert.equal(res.kind, 'missing_commission');
    if (res.kind !== 'missing_commission') return;

    assert.equal(res.row.orderId, 'ord-100');
    assert.equal(res.row.orderNumber, 'DGK-HIST-100');
    assert.equal(res.row.transactionDate, '2026-12-01T10:05:00.000Z');
    assert.equal(res.row.customerType, 'guest');
    assert.equal(res.row.fulfillmentHub, 'DGOINKS Hub Bandung (HUB-BDG-01)');
    assert.equal(res.row.affiliateCode, 'AFF-SITI01');
    assert.equal(res.row.affiliateName, 'Siti Affiliate');
    assert.equal(res.row.eligibleProductsSummary, 'CERAHKU x5');
    // 100,000 gross eligible - 10,000 discount = 90,000 net eligible (shipping & fees excluded)
    assert.equal(res.row.netEligibleBaseAmount, 90000);
    assert.equal(res.row.commissionRateLabel, '5%');
    assert.equal(res.row.expectedCommissionAmount, 4500);
    assert.equal(res.row.deltaCommissionAmount, 4500);
    assert.equal(res.row.targetCommissionStatus, 'credited');
  });

  test('honors before_promo_retail promo calculation rule and pending_review for non-delivered orders', () => {
    const res = evaluateHistoricalOrderForCommissionAudit(
      makeBaseInput({
        orderStatus: 'processing',
        promoAffiliateCalculationRule: 'before_promo_retail',
      })
    );
    assert.equal(res.kind, 'missing_commission');
    if (res.kind !== 'missing_commission') return;

    assert.equal(res.row.netEligibleBaseAmount, 100000);
    assert.equal(res.row.expectedCommissionAmount, 5000);
    assert.equal(res.row.targetCommissionStatus, 'pending_review');
  });

  test('returns ineligible_products skipped record when order only contains not_configured items', () => {
    const res = evaluateHistoricalOrderForCommissionAudit(
      makeBaseInput({
        items: [
          {
            productId: 'prod-unconf',
            productName: 'Sabun CERAHKU',
            quantity: 1,
            lineTotalAmount: 42300,
            affiliateEligible: false,
            commissionEligibilityStatus: 'not_configured',
            productCommissionRateBps: null,
          },
        ],
      })
    );
    assert.equal(res.kind, 'ineligible_products');
    if (res.kind !== 'ineligible_products') return;
    assert.equal(res.skipped.orderNumber, 'DGK-HIST-100');
    assert.match(res.skipped.reason, /not_configured/i);
  });

  test('returns already_recorded when existing commission matches expected amount and not_applicable for registration_fee/cancelled/inactive', () => {
    const already = evaluateHistoricalOrderForCommissionAudit(
      makeBaseInput({ existingActiveRecordedCommissionAmount: 4500 })
    );
    assert.equal(already.kind, 'already_recorded');

    assert.equal(
      evaluateHistoricalOrderForCommissionAudit(makeBaseInput({ orderChannel: 'registration_fee' })).kind,
      'not_applicable'
    );
    assert.equal(
      evaluateHistoricalOrderForCommissionAudit(makeBaseInput({ orderStatus: 'cancelled' })).kind,
      'not_applicable'
    );
    assert.equal(
      evaluateHistoricalOrderForCommissionAudit(
        makeBaseInput({
          affiliate: {
            userId: 'aff-1',
            partnerId: null,
            profileId: 'p1',
            affiliateCode: 'AFF-1',
            affiliateName: 'Suspended',
            activationStatus: 'SUSPENDED',
            referralRelationshipId: null,
          },
        })
      ).kind,
      'not_applicable'
    );
  });
});
