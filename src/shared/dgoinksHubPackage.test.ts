import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DGOINKS_HUB_PACKAGE_CODE,
  DGOINKS_HUB_PACKAGE_NAME,
  DGOINKS_HUB_PACKAGE_PRICE_IDR,
  DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR,
  DGOINKS_HUB_PAYMENT_DEADLINE_DAYS,
  canActivateHubFromLifecycle,
  computeHubPaymentDueAt,
  evaluateHubPaymentTimeline,
  isDisallowedHubPackageVariantCode,
  validateHubApplicationSubmissionInput,
  validateHubPackageComposition,
  type HubCatalogProductSnapshot,
} from './dgoinksHubPackage';

const SAMPLE_CATALOG = new Map<string, HubCatalogProductSnapshot>([
  [
    'prod-1',
    {
      id: 'prod-1',
      sku: 'DG-MADU-250',
      name: 'Madu Hutan Natural 250g',
      unitLabel: 'Botol',
      officialRetailPrice: 100000,
      status: 'active',
    },
  ],
  [
    'prod-2',
    {
      id: 'prod-2',
      sku: 'DG-JAHE-150',
      name: 'Jahe Merah Herbal 150g',
      unitLabel: 'Pouch',
      officialRetailPrice: 50000,
      status: 'active',
    },
  ],
  [
    'prod-inactive',
    {
      id: 'prod-inactive',
      sku: 'DG-OLD-999',
      name: 'Produk Arsip Nonaktif',
      unitLabel: 'Box',
      officialRetailPrice: 100000,
      status: 'inactive',
    },
  ],
]);

test('1. DGOINKS HUB single package constants enforce Rp500.000 single package with no Starter/Standard/Premium variants', () => {
  assert.equal(DGOINKS_HUB_PACKAGE_CODE, 'DGOINKS_HUB_PARTNER');
  assert.equal(DGOINKS_HUB_PACKAGE_NAME, 'DGOINKS HUB PARTNER');
  assert.equal(DGOINKS_HUB_PACKAGE_PRICE_IDR, 500000);
  assert.equal(DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR, 500000);
  assert.equal(DGOINKS_HUB_PAYMENT_DEADLINE_DAYS, 30);

  assert.equal(isDisallowedHubPackageVariantCode('DGOINKS_HUB_PARTNER'), false);
  assert.equal(isDisallowedHubPackageVariantCode('HUB_STARTER'), true);
  assert.equal(isDisallowedHubPackageVariantCode('Hub Standard'), true);
  assert.equal(isDisallowedHubPackageVariantCode('Hub Premium'), true);
});

test('2 & 3. Admin package composition rejects totals other than Rp500.000 or inactive products', () => {
  const tooLow = validateHubPackageComposition({
    items: [
      { productId: 'prod-1', quantity: 2 },
      { productId: 'prod-2', quantity: 2 },
    ],
    productsById: SAMPLE_CATALOG,
    effectiveStartAt: '2026-12-01T00:00:00.000Z',
  });
  assert.equal(tooLow.valid, false);
  assert.equal(tooLow.canPublishOrActivate, false);
  assert.equal(tooLow.totalValueIdr, 300000);

  const tooHigh = validateHubPackageComposition({
    items: [
      { productId: 'prod-1', quantity: 5 },
      { productId: 'prod-2', quantity: 1 },
    ],
    productsById: SAMPLE_CATALOG,
  });
  assert.equal(tooHigh.valid, false);
  assert.equal(tooHigh.totalValueIdr, 550000);

  const inactiveSku = validateHubPackageComposition({
    items: [
      { productId: 'prod-1', quantity: 4 },
      { productId: 'prod-inactive', quantity: 1 },
    ],
    productsById: SAMPLE_CATALOG,
  });
  assert.equal(inactiveSku.valid, false);
  assert.ok(inactiveSku.errors.some((e) => /nonaktif/i.test(e)));
});

test('4. Admin package composition succeeds when exact Rp500.000 official retail total with active products', () => {
  const exact = validateHubPackageComposition({
    items: [
      { productId: 'prod-1', quantity: 3 }, // 300,000
      { productId: 'prod-2', quantity: 4 }, // 200,000
    ],
    productsById: SAMPLE_CATALOG,
    effectiveStartAt: '2026-12-01T00:00:00.000Z',
  });
  assert.equal(exact.valid, true);
  assert.equal(exact.canPublishOrActivate, true);
  assert.equal(exact.totalValueIdr, 500000);
  assert.equal(exact.differenceIdr, 0);
  assert.equal(exact.items.length, 2);
});

test('5. Hub application form validates required location, storage readiness, operating hours, and commitment', () => {
  const bad = validateHubApplicationSubmissionInput({
    applicantName: 'Budi',
    companyOrStoreName: 'Hub Malang',
    phoneWhatsapp: '08123456789',
    cityProvince: 'Malang, Jawa Timur',
    streetAddress: 'Jl',
    serviceArea: '',
    storageReadiness: '',
    operatingHours: '',
    operationalCommitment: false,
    businessSummary: 'ok',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.streetAddress);
  assert.ok(bad.errors.operationalCommitment);

  const good = validateHubApplicationSubmissionInput({
    applicantName: 'Budi Santoso',
    companyOrStoreName: 'DGOINKS Hub Malang Raya',
    phoneWhatsapp: '081234567890',
    cityProvince: 'Kota Malang, Jawa Timur',
    streetAddress: 'Jl. Soekarno Hatta No. 88',
    serviceArea: 'Malang Kota & Batu',
    storageReadiness: 'Ruang simpan berAC 20m2 dengan rak palet bersih',
    operatingHours: 'Senin - Sabtu 08:00 - 17:00 WIB',
    operationalCommitment: true,
    businessSummary: 'Siap menjalankan layanan pickup, pengiriman, dan penyimpanan stok Hub resmi.',
  });
  assert.equal(good.valid, true);
});

test('8 & 9. 30-day payment window triggers Day-7 and Day-14 reminders and expires at Day 30+ unpaid', () => {
  const approvedAt = '2026-01-01T00:00:00.000Z';
  const dueAt = computeHubPaymentDueAt(approvedAt);
  assert.equal(dueAt, '2026-01-31T00:00:00.000Z');

  // Day 6 -> no reminder, not expired
  const day6 = evaluateHubPaymentTimeline({
    applicationStatus: 'APPROVED_PENDING_PAYMENT',
    paymentStatus: 'UNPAID',
    approvedAt,
    paymentDueAt: dueAt,
    now: new Date('2026-01-07T12:00:00.000Z'),
  });
  assert.equal(day6.elapsedDays, 6);
  assert.equal(day6.shouldSendDay7Reminder, false);
  assert.equal(day6.shouldSendDay14Reminder, false);
  assert.equal(day6.isExpired, false);

  // Day 7 -> Day 7 reminder due
  const day7 = evaluateHubPaymentTimeline({
    applicationStatus: 'APPROVED_PENDING_PAYMENT',
    paymentStatus: 'UNPAID',
    approvedAt,
    paymentDueAt: dueAt,
    now: new Date('2026-01-08T01:00:00.000Z'),
  });
  assert.equal(day7.shouldSendDay7Reminder, true);
  assert.equal(day7.shouldSendDay14Reminder, false);
  assert.equal(day7.isExpired, false);

  // Day 14 (with Day 7 already sent) -> Day 14 reminder due
  const day14 = evaluateHubPaymentTimeline({
    applicationStatus: 'APPROVED_PENDING_PAYMENT',
    paymentStatus: 'UNPAID',
    approvedAt,
    paymentDueAt: dueAt,
    reminderDay7SentAt: '2026-01-08T01:00:00.000Z',
    now: new Date('2026-01-15T01:00:00.000Z'),
  });
  assert.equal(day14.shouldSendDay7Reminder, false);
  assert.equal(day14.shouldSendDay14Reminder, true);
  assert.equal(day14.isExpired, false);

  // Day 30 -> expired, no reminders
  const day30 = evaluateHubPaymentTimeline({
    applicationStatus: 'APPROVED_PENDING_PAYMENT',
    paymentStatus: 'UNPAID',
    approvedAt,
    paymentDueAt: dueAt,
    now: new Date('2026-01-31T00:00:00.000Z'),
  });
  assert.equal(day30.isExpired, true);
  assert.equal(day30.shouldSendDay7Reminder, false);
  assert.equal(day30.shouldSendDay14Reminder, false);
});

test('10. Hub cannot activate before payment verified AND package delivery + handover proof fulfilled', () => {
  const unpaid = canActivateHubFromLifecycle({
    applicationStatus: 'APPROVED_PENDING_PAYMENT',
    paymentStatus: 'PENDING',
    packageOrderId: null,
    hasDeliveryProof: false,
  });
  assert.equal(unpaid.allowed, false);

  const notDelivered = canActivateHubFromLifecycle({
    applicationStatus: 'PRODUCT_PREPARATION',
    paymentStatus: 'PAID',
    packageOrderId: 'ord-1',
    hasDeliveryProof: false,
  });
  assert.equal(notDelivered.allowed, false);

  const noProof = canActivateHubFromLifecycle({
    applicationStatus: 'PRODUCT_DELIVERED',
    paymentStatus: 'PAID',
    packageOrderId: 'ord-1',
    hasDeliveryProof: false,
  });
  assert.equal(noProof.allowed, false);

  const ready = canActivateHubFromLifecycle({
    applicationStatus: 'PRODUCT_DELIVERED',
    paymentStatus: 'PAID',
    packageOrderId: 'ord-1',
    hasDeliveryProof: true,
  });
  assert.equal(ready.allowed, true);
});
