import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  canTransitionDigitalOrderStatus,
  computeDigitalOrderPricing,
  DEFAULT_DIGITAL_MARKUP_IDR,
  detectIndonesianOperatorFromPhone,
  isDigitalProductPubliclyEligible,
  isProductInCutOff,
  mapDigiflazzCategoryToStoreSlug,
  maskDigitalCustomerNo,
  validateDigitalCustomerInput,
} from './digitalStore';

describe('DGOINKS Digital Store — Shared Domain Logic', () => {
  test('maps Digiflazz prepaid categories cleanly and excludes postpaid/unsupported categories', () => {
    assert.equal(mapDigiflazzCategoryToStoreSlug('Pulsa', 'Telkomsel 10.000'), 'pulsa');
    assert.equal(mapDigiflazzCategoryToStoreSlug('Data', 'Indosat Freedom 10GB'), 'data');
    assert.equal(mapDigiflazzCategoryToStoreSlug('PLN', 'Token Listrik 20.000'), 'pln');
    assert.equal(mapDigiflazzCategoryToStoreSlug('PLN', 'PLN Pascabayar'), null);
    assert.equal(mapDigiflazzCategoryToStoreSlug('Games', 'Mobile Legends 86 Diamonds'), 'game');
    assert.equal(mapDigiflazzCategoryToStoreSlug('Pascabayar', 'BPJS Kesehatan'), null);
  });

  test('evaluates WIB cut-off windows accurately including overnight spans', () => {
    // 16:50 UTC = 23:50 WIB
    const wib2350 = new Date('2026-11-25T16:50:00.000Z');
    // 17:10 UTC = 00:10 WIB
    const wib0010 = new Date('2026-11-25T17:10:00.000Z');
    // 05:00 UTC = 12:00 WIB
    const wib1200 = new Date('2026-11-25T05:00:00.000Z');

    assert.equal(isProductInCutOff({ startCutOff: '23:45', endCutOff: '00:15' }, wib2350), true);
    assert.equal(isProductInCutOff({ startCutOff: '23:45', endCutOff: '00:15' }, wib0010), true);
    assert.equal(isProductInCutOff({ startCutOff: '23:45', endCutOff: '00:15' }, wib1200), false);
    assert.equal(isProductInCutOff({ startCutOff: '11:30', endCutOff: '12:30' }, wib1200), true);
  });

  test('enforces public product eligibility rules strictly', () => {
    const base = {
      buyerSkuCode: 'TSEL10',
      basePrice: 10000,
      sellingPrice: 10500,
      buyerProductStatus: true,
      sellerProductStatus: true,
      isAdminEnabled: true,
      unlimitedStock: true,
      stock: null,
      startCutOff: '23:50',
      endCutOff: '23:55',
    };
    const wib1000 = new Date('2026-11-25T03:00:00.000Z');
    assert.equal(isDigitalProductPubliclyEligible(base, wib1000), true);
    assert.equal(
      isDigitalProductPubliclyEligible({ ...base, buyerProductStatus: false }, wib1000),
      false
    );
    assert.equal(
      isDigitalProductPubliclyEligible({ ...base, sellerProductStatus: false }, wib1000),
      false
    );
    assert.equal(
      isDigitalProductPubliclyEligible({ ...base, isAdminEnabled: false }, wib1000),
      false
    );
    assert.equal(
      isDigitalProductPubliclyEligible({ ...base, unlimitedStock: false, stock: 0 }, wib1000),
      false
    );
  });

  test('computes Rp500/unit markup pricing transparently without passing gateway fee to buyer', () => {
    assert.equal(DEFAULT_DIGITAL_MARKUP_IDR, 500);
    const single = computeDigitalOrderPricing({
      unitBasePrice: 10000,
      unitMarkupAmount: 500,
      quantity: 1,
      paymentGatewayFee: 200,
    });
    assert.equal(single.unitSellingPrice, 10500);
    assert.equal(single.grossAmount, 10500);
    assert.equal(single.totalMarkupAmount, 500);
    assert.equal(single.netMarginAmount, 300);

    const multi = computeDigitalOrderPricing({
      unitBasePrice: 20000,
      unitMarkupAmount: 500,
      quantity: 3,
      paymentGatewayFee: 450,
    });
    assert.equal(multi.unitSellingPrice, 20500);
    assert.equal(multi.totalBaseCost, 60000);
    assert.equal(multi.totalMarkupAmount, 1500);
    assert.equal(multi.grossAmount, 61500);
    assert.equal(multi.netMarginAmount, 1050);
  });

  test('validates Pulsa, Data, PLN, and Game inputs strictly per category', () => {
    assert.equal(detectIndonesianOperatorFromPhone('+62 812-3456-7890'), 'TELKOMSEL');
    assert.equal(detectIndonesianOperatorFromPhone('085712345678'), 'INDOSAT');

    const okTelkomsel = validateDigitalCustomerInput({
      categorySlug: 'pulsa',
      brand: 'TELKOMSEL',
      input: { phone: '081234567890' },
    });
    assert.equal(okTelkomsel.valid, true);
    assert.equal(okTelkomsel.normalizedCustomerNo, '081234567890');

    const badMismatch = validateDigitalCustomerInput({
      categorySlug: 'data',
      brand: 'XL',
      input: { phone: '081234567890' },
    });
    assert.equal(badMismatch.valid, false);
    assert.ok(badMismatch.errors.phone?.includes('TELKOMSEL'));

    // PLN rejects 08xx phone numbers and short/invalid IDs
    const plnWithPhone = validateDigitalCustomerInput({
      categorySlug: 'pln',
      brand: 'PLN',
      input: { plnCustomerId: '08123456789' },
    });
    assert.equal(plnWithPhone.valid, false);
    assert.ok(plnWithPhone.errors.plnCustomerId);

    const plnOk = validateDigitalCustomerInput({
      categorySlug: 'pln',
      brand: 'PLN',
      input: { plnCustomerId: '141234567890' },
    });
    assert.equal(plnOk.valid, true);

    // Game conditional Zone ID
    const mlbbMissingZone = validateDigitalCustomerInput({
      categorySlug: 'game',
      brand: 'MOBILE LEGENDS',
      requiresZoneId: true,
      input: { gameUserId: '12345678' },
    });
    assert.equal(mlbbMissingZone.valid, false);
    assert.ok(mlbbMissingZone.errors.gameZoneId);

    const mlbbOk = validateDigitalCustomerInput({
      categorySlug: 'game',
      brand: 'MOBILE LEGENDS',
      requiresZoneId: true,
      input: { gameUserId: '12345678', gameZoneId: '2041' },
    });
    assert.equal(mlbbOk.valid, true);
    assert.equal(mlbbOk.normalizedCustomerNo, '123456782041');

    const ffNoZone = validateDigitalCustomerInput({
      categorySlug: 'game',
      brand: 'FREE FIRE',
      requiresZoneId: false,
      input: { gameUserId: '5566778899' },
    });
    assert.equal(ffNoZone.valid, true);
  });

  test('masks sensitive customer target IDs and checks order status transitions', () => {
    assert.equal(maskDigitalCustomerNo('081234567890'), '0812*****890');
    assert.equal(canTransitionDigitalOrderStatus('WAITING_PAYMENT', 'PAYMENT_VERIFIED'), true);
    assert.equal(canTransitionDigitalOrderStatus('SUCCESS', 'FAILED'), false);
    assert.equal(canTransitionDigitalOrderStatus('MANUAL_REVIEW', 'REFUNDED'), true);
  });
});
