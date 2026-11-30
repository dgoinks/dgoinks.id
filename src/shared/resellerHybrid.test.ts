import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  computeFulfillmentMode,
  computeItemGrossProfit,
  evaluateHybridCartSources,
  resolveStockOwnerFromWarehouse,
  validateResellerPricingRuleInput,
  validateResellerSellingPrice,
} from './resellerHybrid';

describe('Reseller Hybrid Domain Logic', () => {
  test('validateResellerPricingRuleInput rejects missing prices when active and invalid min/max bounds', () => {
    const emptyActive = validateResellerPricingRuleInput({
      companyBasePrice: null,
      resellerSpecialPrice: null,
      recommendedRetailPrice: null,
      minSellingPrice: null,
      maxSellingPrice: null,
      isActive: true,
    });
    assert.equal(emptyActive.valid, false);
    assert.ok(emptyActive.errors.resellerSpecialPrice);
    assert.ok(emptyActive.errors.minSellingPrice);
    assert.ok(emptyActive.errors.maxSellingPrice);

    const invertedBounds = validateResellerPricingRuleInput({
      companyBasePrice: 10000,
      resellerSpecialPrice: 12000,
      recommendedRetailPrice: 15000,
      minSellingPrice: 20000,
      maxSellingPrice: 18000,
      isActive: true,
    });
    assert.equal(invertedBounds.valid, false);
    assert.ok(invertedBounds.errors.minSellingPrice);

    const outOfRangeRec = validateResellerPricingRuleInput({
      companyBasePrice: 10000,
      resellerSpecialPrice: 12000,
      recommendedRetailPrice: 25000,
      minSellingPrice: 15000,
      maxSellingPrice: 20000,
      isActive: true,
    });
    assert.equal(outOfRangeRec.valid, false);
    assert.ok(outOfRangeRec.errors.recommendedRetailPrice);

    const valid = validateResellerPricingRuleInput({
      companyBasePrice: 10000,
      resellerSpecialPrice: 12000,
      recommendedRetailPrice: 18000,
      minSellingPrice: 15000,
      maxSellingPrice: 22000,
      isActive: true,
    });
    assert.equal(valid.valid, true);
  });

  test('validateResellerSellingPrice enforces [minSellingPrice, maxSellingPrice] strictly', () => {
    const rule = {
      companyBasePrice: 10000,
      resellerSpecialPrice: 12000,
      recommendedRetailPrice: 18000,
      minSellingPrice: 15000,
      maxSellingPrice: 22000,
      isActive: true,
    };

    const tooLow = validateResellerSellingPrice({
      rule,
      actualSellingPrice: 14999,
      productName: 'Madu Hutan',
    });
    assert.equal(tooLow.valid, false);
    assert.match(tooLow.reason ?? '', /minimum/i);

    const tooHigh = validateResellerSellingPrice({
      rule,
      actualSellingPrice: 22001,
      productName: 'Madu Hutan',
    });
    assert.equal(tooHigh.valid, false);
    assert.match(tooHigh.reason ?? '', /maksimum/i);

    const exactMin = validateResellerSellingPrice({
      rule,
      actualSellingPrice: 15000,
      productName: 'Madu Hutan',
    });
    assert.equal(exactMin.valid, true);
    assert.equal(exactMin.normalizedPrice, 15000);

    const inactive = validateResellerSellingPrice({
      rule: { ...rule, isActive: false },
      actualSellingPrice: 18000,
    });
    assert.equal(inactive.valid, false);
  });

  test('computeItemGrossProfit separates reseller spread from company commission', () => {
    assert.equal(
      computeItemGrossProfit({
        actualSellingPrice: 20000,
        resellerSpecialPrice: 12000,
        quantity: 3,
      }),
      24000
    );
  });

  test('computeFulfillmentMode distinguishes own_stock, dropship, and hybrid', () => {
    assert.equal(computeFulfillmentMode(['reseller_own_stock']), 'own_stock');
    assert.equal(computeFulfillmentMode(['dropship_hub']), 'dropship');
    assert.equal(computeFulfillmentMode(['dropship_hub', 'dropship_central']), 'dropship');
    assert.equal(computeFulfillmentMode(['reseller_own_stock', 'dropship_hub']), 'hybrid');
  });

  test('evaluateHybridCartSources validates per-warehouse stock, shipping sums, and source change confirmation', () => {
    const stockMap = new Map<string, number>([
      ['wh-reseller::p1::__BASE__', 2],
      ['wh-hub::p2::__BASE__', 5],
      ['wh-main::p3::__BASE__', 10],
    ]);

    const unconfirmed = evaluateHybridCartSources({
      items: [
        {
          lineKey: 'l1',
          productId: 'p1',
          productName: 'Produk A',
          quantity: 2,
          fulfillmentSourceType: 'reseller_own_stock',
          warehouseId: 'wh-reseller',
          warehouseLabel: 'Stok Reseller',
          unitSellingPrice: 20000,
          resellerSpecialPrice: 14000,
          shippingFeeForSource: 0,
          etaLabel: 'Langsung',
        },
        {
          lineKey: 'l2',
          productId: 'p2',
          productName: 'Produk B',
          quantity: 1,
          fulfillmentSourceType: 'dropship_hub',
          warehouseId: 'wh-hub',
          warehouseLabel: 'Hub Bandung',
          unitSellingPrice: 30000,
          resellerSpecialPrice: 22000,
          shippingFeeForSource: 12000,
          etaLabel: '1-2 Hari',
          previousSourceType: 'reseller_own_stock',
          previousWarehouseId: 'wh-reseller',
          previousUnitSellingPrice: 30000,
          previousShippingFee: 0,
          previousEtaLabel: 'Langsung',
        },
        {
          lineKey: 'l3',
          productId: 'p3',
          productName: 'Produk C',
          quantity: 3,
          fulfillmentSourceType: 'dropship_central',
          warehouseId: 'wh-main',
          warehouseLabel: 'Gudang Pusat',
          unitSellingPrice: 15000,
          resellerSpecialPrice: 10000,
          shippingFeeForSource: 18000,
          etaLabel: '2-4 Hari',
        },
      ],
      warehouseAvailableStockByKey: stockMap,
      confirmSourceChanges: false,
    });

    assert.equal(unconfirmed.fulfillmentMode, 'hybrid');
    assert.equal(unconfirmed.requiresSourceChangeConfirmation, true);
    assert.equal(unconfirmed.valid, false);
    assert.equal(unconfirmed.distinctWarehouseCount, 3);
    assert.equal(unconfirmed.totalSubtotalAmount, 2 * 20000 + 30000 + 3 * 15000);
    assert.equal(unconfirmed.totalShippingAmount, 30000);
    assert.equal(unconfirmed.totalEstimatedGrossProfit, 2 * 6000 + 8000 + 3 * 5000);

    const confirmed = evaluateHybridCartSources({
      items: [
        {
          lineKey: 'l2',
          productId: 'p2',
          productName: 'Produk B',
          quantity: 1,
          fulfillmentSourceType: 'dropship_hub',
          warehouseId: 'wh-hub',
          warehouseLabel: 'Hub Bandung',
          unitSellingPrice: 30000,
          resellerSpecialPrice: 22000,
          shippingFeeForSource: 12000,
          etaLabel: '1-2 Hari',
          previousSourceType: 'reseller_own_stock',
          previousWarehouseId: 'wh-reseller',
          previousUnitSellingPrice: 30000,
          previousShippingFee: 0,
          previousEtaLabel: 'Langsung',
        },
      ],
      warehouseAvailableStockByKey: stockMap,
      confirmSourceChanges: true,
    });
    assert.equal(confirmed.valid, true);
    assert.equal(confirmed.requiresSourceChangeConfirmation, false);
  });

  test('resolveStockOwnerFromWarehouse maps all 4 owner types', () => {
    assert.equal(
      resolveStockOwnerFromWarehouse({ warehouseType: 'main', partnerProfileId: null }).stockOwnerType,
      'company'
    );
    assert.equal(
      resolveStockOwnerFromWarehouse({ warehouseType: 'distributor', partnerProfileId: 'd1' }).stockOwnerType,
      'distributor'
    );
    assert.equal(
      resolveStockOwnerFromWarehouse({ warehouseType: 'dgoinks_hub', partnerProfileId: 'h1' }).stockOwnerType,
      'dgoinks_hub'
    );
    assert.equal(
      resolveStockOwnerFromWarehouse({ warehouseType: 'reseller', partnerProfileId: 'r1' }).stockOwnerType,
      'reseller'
    );
  });
});
