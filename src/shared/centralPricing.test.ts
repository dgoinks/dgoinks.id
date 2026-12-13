import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPriceRounding,
  calculateProcurementOrUmkmHpp,
  calculateProductHppFromBreakdown,
  canTransitionPriceProposal,
  DEFAULT_CENTRAL_PRICING_POLICY,
  evaluatePricingEligibility,
  evaluatePromotionForOrderLines,
  resolveScheduledEffectiveTierPrice,
  simulateCentralPricing,
  validatePromotionMarginGuard,
} from './centralPricing';

test('10-line production HPP breakdown computes unit HPP based on sellable units and separates non-HPP costs', () => {
  const res = calculateProductHppFromBreakdown({
    rawMaterialMainCost: 1_200_000,
    rawMaterialAuxCost: 300_000,
    packagingPrimaryCost: 250_000,
    packagingSecondaryLabelCost: 150_000,
    directLaborCost: 400_000,
    productionUtilitiesCost: 150_000,
    equipmentDepreciationCost: 100_000,
    qualityControlCost: 100_000,
    productionWasteCost: 100_000,
    otherProductionCost: 50_000,
    batchOutputUnits: 105,
    sellableUnits: 100,
    companyOpsCostPerUnit: 2000,
    hubDistributionCostPerUnit: 1500,
    taxAndTransactionFeePerUnit: 500,
  });

  assert.equal(res.valid, true);
  assert.equal(res.totalProductionCost, 2_800_000);
  assert.equal(res.unitHppAmount, 28_000); // 2,800,000 / 100 sellable units
  assert.equal(res.separatedNonHppCostPerUnit, 4_000);
  assert.equal(res.totalEconomicCostPerUnit, 32_000);
  assert.equal(res.wasteAdjustedYieldRatePct, 95.24);
});

test('Rejects invalid batch yield or negative cost in HPP calculation', () => {
  const invalidYield = calculateProductHppFromBreakdown({
    rawMaterialMainCost: 100_000,
    rawMaterialAuxCost: 0,
    packagingPrimaryCost: 0,
    packagingSecondaryLabelCost: 0,
    directLaborCost: 0,
    productionUtilitiesCost: 0,
    equipmentDepreciationCost: 0,
    qualityControlCost: 0,
    productionWasteCost: 0,
    otherProductionCost: 0,
    batchOutputUnits: 10,
    sellableUnits: 12,
  });
  assert.equal(invalidYield.valid, false);
});

test('Strict Hub Gross Margin formula = (Retail - HubPrice) / Retail * 100 and 20% recommendations', () => {
  const sim = simulateCentralPricing({
    hppUnitAmount: 45_000,
    retailPriceAmount: 100_000,
    hubPriceAmount: 80_000,
    companyOpsCostPerUnit: 3_000,
    hubDistributionCostPerUnit: 2_000,
    taxAndTransactionFeePerUnit: 1_000,
  });

  assert.equal(sim.hppStatus, 'SET');
  assert.equal(sim.hubGrossMarginAmount, 20_000);
  assert.equal(sim.hubGrossMarginPct, 20);
  assert.equal(sim.hubMarginMeetsTarget, true);
  assert.equal(sim.recommendedHubPriceFromRetail, 80_000);
  assert.equal(sim.recommendedRetailPriceFromHub, 100_000);
  assert.equal(sim.centralGrossProfitAmount, 35_000); // 80,000 - 45,000
  assert.equal(sim.affiliateCommissionAmount, 5_000); // 5% of 100,000 borne by PT AINK
  assert.equal(sim.centralContributionBeforeNonHppCosts, 30_000); // 35,000 - 5,000
  assert.equal(sim.centralNetContributionAfterAllCosts, 24_000); // 30,000 - 6,000
  assert.equal(sim.financiallyViable, true);
  assert.equal(sim.warnings.length, 0);
});

test('Emits HUB_MARGIN_NOT_PROOF_OF_VIABILITY and financial warnings when Hub margin is 20% but HQ is underwater', () => {
  const sim = simulateCentralPricing({
    hppUnitAmount: 78_000,
    retailPriceAmount: 100_000,
    hubPriceAmount: 80_000,
    companyOpsCostPerUnit: 2_000,
  });

  assert.equal(sim.hubGrossMarginPct, 20);
  assert.equal(sim.hubMarginMeetsTarget, true);
  assert.equal(sim.centralGrossProfitAmount, 2_000);
  assert.equal(sim.affiliateCommissionAmount, 5_000);
  assert.equal(sim.centralContributionBeforeNonHppCosts, -3_000);
  assert.equal(sim.financiallyViable, false);

  const codes = new Set(sim.warnings.map((w) => w.code));
  assert.equal(codes.has('COMMISSION_EXCEEDS_CENTRAL_PROFIT'), true);
  assert.equal(codes.has('HUB_MARGIN_NOT_PROOF_OF_VIABILITY'), true);
});

test('Missing HPP returns BELUM DIISI status and blocks financial viability', () => {
  const sim = simulateCentralPricing({
    hppUnitAmount: null,
    retailPriceAmount: 100_000,
    hubPriceAmount: 80_000,
  });

  assert.equal(sim.hppStatus, 'BELUM DIISI');
  assert.equal(sim.financiallyViable, false);
  assert.equal(sim.warnings.some((w) => w.code === 'HPP_NOT_SET'), true);
});

test('Rounding modes round cleanly', () => {
  assert.equal(applyPriceRounding(79_940, 'nearest_100'), 79_900);
  assert.equal(applyPriceRounding(79_800, 'nearest_500'), 80_000);
  assert.equal(applyPriceRounding(79_400, 'nearest_1000'), 79_000);
});

test('Scheduled effective date resolution picks active window price automatically and obeys regional toggle', () => {
  const prices = [
    {
      productId: 'p1',
      variantId: null,
      priceType: 'retail',
      amount: 100_000,
      currency: 'IDR',
      minQty: 1,
      isActive: true,
      validFrom: '2026-01-01T00:00:00.000Z',
      validUntil: '2026-12-31T23:59:59.000Z',
    },
    {
      productId: 'p1',
      variantId: null,
      priceType: 'retail',
      amount: 115_000,
      currency: 'IDR',
      minQty: 1,
      isActive: true,
      validFrom: '2026-12-15T00:00:00.000Z',
      validUntil: null,
    },
    {
      productId: 'p1',
      variantId: null,
      priceType: 'retail',
      amount: 125_000,
      currency: 'IDR',
      minQty: 1,
      isActive: true,
      regionCode: 'BALI',
    },
  ];

  const beforeSchedule = resolveScheduledEffectiveTierPrice({
    priceRows: prices,
    fallbackBasePrice: 90_000,
    productId: 'p1',
    priceType: 'retail',
    atIso: '2026-12-10T10:00:00.000Z',
    regionCode: 'BALI',
    regionalPricingEnabled: false,
  });
  assert.equal(beforeSchedule.amount, 100_000);

  const afterSchedule = resolveScheduledEffectiveTierPrice({
    priceRows: prices,
    fallbackBasePrice: 90_000,
    productId: 'p1',
    priceType: 'retail',
    atIso: '2026-12-16T10:00:00.000Z',
    regionCode: 'BALI',
    regionalPricingEnabled: false,
  });
  assert.equal(afterSchedule.amount, 115_000);

  const withRegionalOn = resolveScheduledEffectiveTierPrice({
    priceRows: prices,
    fallbackBasePrice: 90_000,
    productId: 'p1',
    priceType: 'retail',
    atIso: '2026-12-16T10:00:00.000Z',
    regionCode: 'BALI',
    regionalPricingEnabled: true,
  });
  assert.equal(withRegionalOn.amount, 125_000);
});

test('Promotion margin guard blocks unsafe discount unless authorized Super Admin override with reason', () => {
  const guardBlocked = validatePromotionMarginGuard({
    promoType: 'percentage',
    discountValue: 35,
    burdenBearer: 'company',
    policy: DEFAULT_CENTRAL_PRICING_POLICY,
    sampleItems: [
      {
        productId: 'p1',
        productName: 'DGOINKS Honey 250g',
        hppUnitAmount: 45_000,
        retailPriceAmount: 100_000,
        hubPriceAmount: 80_000,
      },
    ],
  });
  assert.equal(guardBlocked.valid, false);
  assert.ok((guardBlocked.simulatedWorstContribution ?? 0) < 0);

  const superAdminOverride = validatePromotionMarginGuard({
    promoType: 'percentage',
    discountValue: 35,
    burdenBearer: 'company',
    policy: DEFAULT_CENTRAL_PRICING_POLICY,
    allowOverride: true,
    overrideReason: 'Flash campaign launching strategic product',
    isSuperAdmin: true,
    sampleItems: [
      {
        productId: 'p1',
        productName: 'DGOINKS Honey 250g',
        hppUnitAmount: 45_000,
        retailPriceAmount: 100_000,
        hubPriceAmount: 80_000,
      },
    ],
  });
  assert.equal(superAdminOverride.valid, true);
});

test('Evaluate promotion applies valid promo code cleanly across channels and scopes', () => {
  const promoResult = evaluatePromotionForOrderLines({
    promotions: [
      {
        id: 'promo1',
        code: 'SEHAT10',
        name: 'Diskon Sehat 10%',
        promoType: 'percentage',
        discountValue: 10,
        maxDiscountAmount: 25_000,
        minPurchaseAmount: 50_000,
        scopeType: 'all',
        channelScope: 'all',
        burdenBearer: 'company',
        status: 'active',
      },
    ],
    promoCode: 'sehat10',
    channel: 'website',
    subtotalAmount: 200_000,
    lines: [{ productId: 'p1', categoryId: 'c1', lineTotalAmount: 200_000 }],
    atIso: '2026-12-10T10:00:00.000Z',
  });

  assert.equal(promoResult.valid, true);
  assert.equal(promoResult.discountAmount, 20_000);
  assert.equal(promoResult.companyBorneDiscount, 20_000);
  assert.equal(promoResult.hubBorneDiscount, 0);
});

test('Multi-step approval transitions enforce Draft -> Finance -> Super Admin flow', () => {
  assert.equal(canTransitionPriceProposal('DRAFT', 'PENDING_FINANCE_REVIEW'), true);
  assert.equal(canTransitionPriceProposal('PENDING_FINANCE_REVIEW', 'PENDING_SUPER_ADMIN_APPROVAL'), true);
  assert.equal(canTransitionPriceProposal('PENDING_SUPER_ADMIN_APPROVAL', 'APPROVED'), true);
  assert.equal(canTransitionPriceProposal('REJECTED', 'APPROVED'), false);
});

test('Procurement HPP supports unit pack conversion, purchase discount, and known extra costs', () => {
  const res = calculateProcurementOrUmkmHpp({
    sourceType: 'SUPPLIER_PURCHASED',
    purchasePricePerUnit: 120_000, // per karton
    purchaseUnitLabel: 'Karton',
    unitsPerPurchasePack: 10, // 10 pcs per karton
    purchaseQty: 5, // 5 karton = 50 pcs
    purchaseDiscountAmount: 25_000, // net purchase = 575_000 -> 11_500/pc
    freightCost: 50_000,
    repackagingCost: 0,
    handlingCost: 0,
    otherDirectCost: 0, // allocated direct = 50_000 / 50 = 1_000/pc
  });

  assert.equal(res.valid, true);
  assert.equal(res.totalSellableUnits, 50);
  assert.equal(res.netModalPerUnit, 11_500);
  assert.equal(res.allocatedDirectCostPerUnit, 1_000);
  assert.equal(res.unitHppAmount, 12_500);
  assert.equal(res.unknownCostFields.length, 0);
  assert.equal(res.hppCompletenessStatus, 'VERIFIED');
});

test('UMKM modal-only HPP preserves unknown extra costs as null (never fabricated) and sets PROVISIONAL', () => {
  const res = calculateProcurementOrUmkmHpp({
    sourceType: 'UMKM_LOCAL',
    purchasePricePerUnit: 63_000,
    purchaseUnitLabel: 'Botol',
    unitsPerPurchasePack: 1,
    purchaseQty: 1,
    freightCost: null,
    repackagingCost: null,
    handlingCost: null,
    otherDirectCost: null,
  });

  assert.equal(res.valid, true);
  assert.equal(res.unitHppAmount, 63_000);
  assert.equal(res.freightCost, null);
  assert.equal(res.unknownCostFields.length, 4);
  assert.equal(res.hppCompletenessStatus, 'PROVISIONAL');
});

test('evaluatePricingEligibility runs all 7 checks and distinguishes LAYAK, PERLU_TINJAUAN, and TIDAK_LAYAK', () => {
  const layak = evaluatePricingEligibility({
    hppUnitAmount: 63_000,
    hppCompletenessStatus: 'VERIFIED',
    retailPriceAmount: 100_000,
    hubPriceAmount: 80_000,
  });
  assert.equal(layak.status, 'LAYAK');
  assert.equal(layak.canPublishDirectly, true);
  assert.equal(layak.hubMarginPct, 20);
  assert.equal(layak.contributionBeforeCommission, 17_000);
  assert.equal(layak.affiliateCommissionAmount, 5_000);
  assert.equal(layak.contributionAfterCommission, 12_000);
  assert.equal(layak.checks.length, 7);
  assert.equal(layak.checks.every((c) => c.passed), true);

  const provisionalUmkm = evaluatePricingEligibility({
    hppUnitAmount: 63_000,
    hppCompletenessStatus: 'PROVISIONAL',
    unknownCostFields: ['Biaya kirim dari pemasok/UMKM'],
    retailPriceAmount: 100_000,
    hubPriceAmount: 80_000,
  });
  assert.equal(provisionalUmkm.status, 'PERLU_TINJAUAN');
  assert.equal(provisionalUmkm.canPublishDirectly, true);

  const komisibesar = evaluatePricingEligibility({
    hppUnitAmount: 78_000,
    hppCompletenessStatus: 'VERIFIED',
    retailPriceAmount: 100_000,
    hubPriceAmount: 80_000,
  });
  assert.equal(komisibesar.status, 'TIDAK_LAYAK');
  assert.equal(komisibesar.canPublishDirectly, false);
});
