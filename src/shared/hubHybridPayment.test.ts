import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  canBuyerProofMarkPaid,
  computeOrderLineMargin,
  computeThreeGroupFinancialLedger,
  detectCriticalPaymentProfileChange,
  evaluateWebhookSignature,
  isOrderReservationExpired,
  maskBankAccountNumber,
  redactHubPaymentProfileForPublic,
  validateCustomerPaymentRouting,
  validateHubPaymentProfileInput,
} from './hubHybridPayment';

test('maskBankAccountNumber hides sensitive digits while keeping last 4', () => {
  assert.equal(maskBankAccountNumber('1234567890'), '******7890');
  assert.equal(maskBankAccountNumber('881122'), '**1122');
  assert.equal(maskBankAccountNumber(null), null);
});

test('validateHubPaymentProfileInput rejects invalid bank account digits and accepts complete Hub config', () => {
  const invalid = validateHubPaymentProfileInput({
    paymentBankName: 'BCA',
    paymentAccountNumber: '123',
    paymentAccountHolder: 'DGOINKS Hub Jaksel',
    paymentMethods: { bank_transfer: true, qris_manual: false, cod: true, cash: true },
  });
  assert.equal(invalid.valid, false);

  const valid = validateHubPaymentProfileInput({
    paymentBankName: 'BCA',
    paymentAccountNumber: '8820192834',
    paymentAccountHolder: 'DGOINKS Hub Jakarta Selatan',
    paymentQrisMerchantId: 'ID-QRIS-HUB-01',
    paymentQrisImageUrl: 'https://example.com/qris-hub.png',
    paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized.paymentAccountNumber, '8820192834');
});

test('detectCriticalPaymentProfileChange catches bank or QRIS changes requiring re-verification', () => {
  const prev = {
    paymentBankName: 'BCA',
    paymentAccountNumber: '8820192834',
    paymentAccountHolder: 'Hub A',
    paymentQrisMerchantId: 'QRIS-A',
    paymentQrisPayload: null,
    paymentQrisImageUrl: 'https://example.com/q1.png',
    paymentIsPersonalAccount: false,
  };
  assert.equal(detectCriticalPaymentProfileChange(prev, { ...prev }), false);
  assert.equal(
    detectCriticalPaymentProfileChange(prev, { ...prev, paymentAccountNumber: '9998887776' }),
    true
  );
  assert.equal(
    detectCriticalPaymentProfileChange(prev, { ...prev, paymentQrisMerchantId: 'QRIS-B' }),
    true
  );
});

test('validateCustomerPaymentRouting blocks HQ bank routing and unverified Hub profiles', () => {
  const hqAttempt = validateCustomerPaymentRouting({
    requestedRecipientType: 'hq',
    fulfillmentPartnerId: 'hub-1',
    activeHubCountInSystem: 1,
    paymentMethod: 'bank_transfer',
    hubOperationalStatus: 'ACTIVE',
  });
  assert.equal(hqAttempt.allowed, false);
  assert.equal(hqAttempt.code, 'HQ_PAYMENT_FORBIDDEN_FOR_HUB_SALES');

  const noHubAttempt = validateCustomerPaymentRouting({
    fulfillmentPartnerId: null,
    activeHubCountInSystem: 2,
    paymentMethod: 'bank_transfer',
  });
  assert.equal(noHubAttempt.allowed, false);
  assert.equal(noHubAttempt.code, 'HUB_REQUIRED_FOR_CUSTOMER_ORDER');

  const unverifiedHub = validateCustomerPaymentRouting({
    fulfillmentPartnerId: 'hub-1',
    activeHubCountInSystem: 1,
    paymentMethod: 'qris_manual',
    hubOperationalStatus: 'ACTIVE',
    hubPaymentProfile: {
      paymentVerificationStatus: 'PENDING_VERIFICATION',
      paymentQrisMerchantId: 'QRIS-1',
    },
  });
  assert.equal(unverifiedHub.allowed, false);
  assert.equal(unverifiedHub.code, 'HUB_PAYMENT_PROFILE_UNVERIFIED');

  const verifiedHub = validateCustomerPaymentRouting({
    fulfillmentPartnerId: 'hub-1',
    activeHubCountInSystem: 1,
    paymentMethod: 'bank_transfer',
    hubOperationalStatus: 'ACTIVE',
    hubPaymentProfile: {
      paymentVerificationStatus: 'VERIFIED',
      paymentBankName: 'Mandiri',
      paymentAccountNumber: '1330099887766',
      paymentAccountHolder: 'PT Hub Mandiri',
      paymentMethodsJson: JSON.stringify({ bank_transfer: true, qris_manual: true, cod: true }),
    },
  });
  assert.equal(verifiedHub.allowed, true);
  assert.equal(verifiedHub.recipientType, 'dgoinks_hub');
});

test('redactHubPaymentProfileForPublic hides raw account numbers and disables unverified online methods', () => {
  const pub = redactHubPaymentProfileForPublic({
    paymentBankName: 'BCA',
    paymentAccountNumber: '1234567890',
    paymentAccountHolder: 'Hub Jaksel',
    paymentVerificationStatus: 'VERIFIED',
    paymentMethodsJson: JSON.stringify({ bank_transfer: true, qris_manual: false, cod: true }),
  });
  assert.equal(pub.maskedAccountNumber, '******7890');
  assert.equal(pub.activeMethods.bank_transfer, true);
  assert.equal(pub.activeMethods.qris_manual, false);
});

test('evaluateWebhookSignature enforces HMAC-SHA256 timing-safe comparison', () => {
  const secret = 'test-webhook-secret-key';
  const payload = JSON.stringify({ orderNumber: 'DGO-20261208-001', amount: 100000 });
  const goodSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(
    evaluateWebhookSignature({ rawBody: payload, signatureHeader: `sha256=${goodSig}`, secret }).valid,
    true
  );
  assert.equal(
    evaluateWebhookSignature({ rawBody: payload, signatureHeader: 'sha256=deadbeef', secret }).valid,
    false
  );
  assert.equal(
    evaluateWebhookSignature({ rawBody: `${payload} `, signatureHeader: goodSig, secret }).valid,
    false
  );
});

test('canBuyerProofMarkPaid always returns false and expiry checks unpaid timestamps accurately', () => {
  assert.equal(canBuyerProofMarkPaid(), false);
  const now = new Date('2026-12-08T12:00:00Z');
  assert.equal(
    isOrderReservationExpired(
      {
        orderStatus: 'pending_payment',
        paymentStatus: 'unpaid',
        stockReservationExpiresAt: '2026-12-08T11:59:59Z',
      },
      now
    ),
    true
  );
  assert.equal(
    isOrderReservationExpired(
      {
        orderStatus: 'paid',
        paymentStatus: 'paid',
        stockReservationExpiresAt: '2026-12-08T11:59:59Z',
      },
      now
    ),
    false
  );
});

test('computeOrderLineMargin and computeThreeGroupFinancialLedger strictly isolate 3 groups without deducting affiliate commission from Hub margin', () => {
  const line = computeOrderLineMargin({ unitSellingPrice: 100000, hubUnitCost: 80000, quantity: 3 });
  assert.equal(line.sellingTotal, 300000);
  assert.equal(line.costTotal, 240000);
  assert.equal(line.grossMargin, 60000);

  const ledger = computeThreeGroupFinancialLedger({
    hqProcurementPaidRevenue: 800000,
    hqProcurementPendingValue: 200000,
    hqPackagePaidRevenue: 500000,
    hubPaidCustomerGrossSales: 300000,
    hubPosPaidSales: 100000,
    hubOnlinePaidSales: 200000,
    hubRecordedCogs: 240000,
    hubTotalRefunds: 0,
    affiliatePendingAmount: 5000,
    affiliateApprovedAmount: 10000,
    affiliatePaidOutAmount: 5000,
    affiliateBudgetCapIdr: 50000,
  });

  // Group 1: HQ = 800k + 500k = 1.3M (does NOT include 300k Hub customer sales!)
  assert.equal(ledger.group1CompanyHqFinance.hqTotalVerifiedRevenue, 1300000);
  // Group 2: Hub gross margin = 300k - 240k = 60k (NOT 60k - 15k affiliate commission!)
  assert.equal(ledger.group2HubDirectSales.hubGrossMargin, 60000);
  // Group 3: Affiliate liability = 5k + 10k = 15k, total exposure = 20k, remaining budget = 30k
  assert.equal(ledger.group3AffiliateLiability.affiliateOutstandingLiability, 15000);
  assert.equal(ledger.group3AffiliateLiability.remainingAffiliateBudgetIdr, 30000);
  assert.equal(ledger.group3AffiliateLiability.budgetWithinCap, true);
});
