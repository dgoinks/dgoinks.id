import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeResellerPackagePricingBreakdown,
  derivePartnershipLifecycleStatus,
  isPackagePurchasable,
  validateCopyHasNoBannedClaims,
  validateResellerPackageDraft,
} from './resellerPackages';

test('computeResellerPackagePricingBreakdown separates HPP, packaging, prep, shipping, payment fee, and margin cleanly', () => {
  const breakdown = computeResellerPackagePricingBreakdown({
    hppTotalAmount: 250_000,
    packagingCostAmount: 15_000,
    preparationCostAmount: 10_000,
    paymentFeeAmount: 5_000,
    shippingCostAmount: 25_000,
    reserveCostAmount: 5_000,
    marginAmount: 40_000,
    packagePriceAmount: 350_000,
  });

  assert.ok(breakdown);
  assert.equal(breakdown.hppTotalAmount, 250_000);
  assert.equal(breakdown.nonHppCostAmount, 60_000);
  assert.equal(breakdown.baseCostFloorAmount, 310_000);
  assert.equal(breakdown.marginAmount, 40_000);
  assert.equal(breakdown.productValueAmount, 250_000);
  assert.equal(breakdown.shippingCostSeparatelyAmount, 25_000);
  assert.equal(breakdown.otherTransactionFeesAmount, 5_000);
  assert.equal(breakdown.packageFeeAmount, 70_000);
  assert.equal(breakdown.totalCheckoutAmount, 350_000);
});

test('validateResellerPackageDraft blocks unpriced packages, empty SKU compositions, below-cost pricing, and low stock', () => {
  const missingPrice = validateResellerPackageDraft({
    name: 'Reseller Starter',
    sourceWarehouseId: 'wh-main-central',
    hppTotalAmount: null,
    packagingCostAmount: 0,
    preparationCostAmount: 0,
    paymentFeeAmount: 0,
    shippingCostAmount: 0,
    reserveCostAmount: 0,
    marginAmount: 0,
    packagePriceAmount: null,
    isActive: true,
    isPublished: true,
    items: [],
  });
  assert.equal(missingPrice.valid, false);
  assert.equal(missingPrice.readyForPurchase, false);
  assert.ok(missingPrice.errors.some((e) => e.includes('minimal 1 produk fisik')));
  assert.ok(missingPrice.errors.some((e) => e.includes('HPP total')));

  const belowCost = validateResellerPackageDraft({
    name: 'Reseller Starter',
    sourceWarehouseId: 'wh-main-central',
    hppTotalAmount: 200_000,
    packagingCostAmount: 20_000,
    preparationCostAmount: 10_000,
    paymentFeeAmount: 5_000,
    shippingCostAmount: 15_000,
    reserveCostAmount: 0,
    marginAmount: 0,
    packagePriceAmount: 220_000,
    isActive: true,
    isPublished: true,
    items: [
      {
        productId: 'prod-1',
        productNameSnapshot: 'Minuman Herbal A',
        quantity: 10,
        availableStock: 4,
      },
    ],
  });
  assert.equal(belowCost.valid, false);
  assert.ok(belowCost.errors.some((e) => e.includes('tidak boleh lebih rendah dari total HPP')));
  assert.ok(belowCost.errors.some((e) => e.includes('tidak mencukupi')));
});

test('validateCopyHasNoBannedClaims rejects misleading income guarantee promises', () => {
  const bad = validateCopyHasNoBannedClaims('Paket ini pasti untung dan balik modal dijamin dalam sebulan!');
  assert.equal(bad.valid, false);
  assert.ok(bad.matchedClaims.includes('Pasti untung'));
  assert.ok(bad.matchedClaims.includes('Balik modal dijamin'));

  const good = validateCopyHasNoBannedClaims(
    'Paket awal berisi 12 botol produk fisik untuk memulai distribusi sesuai ketentuan mitra.'
  );
  assert.equal(good.valid, true);
});

test('isPackagePurchasable returns true only when active, published, priced above HPP+costs, with available stock', () => {
  assert.equal(
    isPackagePurchasable({
      isActive: false,
      isPublished: false,
      hppTotalAmount: null,
      packagePriceAmount: null,
      sourceWarehouseId: 'wh-main-central',
      items: [],
    }),
    false
  );

  assert.equal(
    isPackagePurchasable({
      isActive: true,
      isPublished: true,
      hppTotalAmount: 150_000,
      packagingCostAmount: 10_000,
      preparationCostAmount: 5_000,
      paymentFeeAmount: 5_000,
      shippingCostAmount: 20_000,
      reserveCostAmount: 0,
      packagePriceAmount: 210_000,
      sourceWarehouseId: 'wh-main-central',
      items: [{ productId: 'prod-1', quantity: 5, availableStock: 20 }],
    }),
    true
  );
});

test('derivePartnershipLifecycleStatus enforces payment + admin review + suspension/termination transitions', () => {
  assert.equal(
    derivePartnershipLifecycleStatus({
      roleCode: 'customer_member',
      applicationStatus: 'pending_review',
      paymentStatus: 'UNPAID',
      packageTotalAmount: 350_000,
    }),
    'PAYMENT_PENDING'
  );
  assert.equal(
    derivePartnershipLifecycleStatus({
      roleCode: 'customer_member',
      applicationStatus: 'pending_review',
      paymentStatus: 'PAID',
      packageTotalAmount: 350_000,
    }),
    'UNDER_REVIEW'
  );
  assert.equal(
    derivePartnershipLifecycleStatus({
      roleCode: 'reseller',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      paymentStatus: 'PAID',
      packageTotalAmount: 350_000,
    }),
    'ACTIVE'
  );
  assert.equal(
    derivePartnershipLifecycleStatus({
      roleCode: 'reseller',
      verificationStatus: 'suspended',
    }),
    'SUSPENDED'
  );
  assert.equal(
    derivePartnershipLifecycleStatus({
      roleCode: 'customer_member',
      verificationStatus: 'terminated',
    }),
    'TERMINATED'
  );
});
