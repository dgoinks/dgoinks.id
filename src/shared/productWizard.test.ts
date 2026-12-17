import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildProductCompletenessChecklist,
  computeWizardHppPreview,
  computeWizardPricingRecommendation,
  computeWizardSourceHppPreview,
  createEmptyProductWizardState,
  detectProductDuplicates,
  evaluateWizardPricingEligibility,
  generateUniqueSkuSuggestion,
  validateProductWizardStep,
} from './productWizard';
import { DEFAULT_CENTRAL_PRICING_POLICY } from './centralPricing';

test('generateUniqueSkuSuggestion generates clean non-colliding DGOINKS SKUs', () => {
  const existing = ['DGO-MADU-001', 'DGO-MADU-002', 'dgo-teh-001'];
  const suggested = generateUniqueSkuSuggestion('Madu Hutan Asli', 'Madu', existing);
  assert.equal(suggested, 'DGO-MADU-003');
});

test('detectProductDuplicates catches duplicate SKU, slug, and warns on matching name', () => {
  const catalog = [
    { id: 'p1', name: 'Madu Hutan 250ml', sku: 'DGO-MADU-001', slug: 'madu-hutan-250ml', barcode: '899000111' },
  ];

  const dup = detectProductDuplicates({
    name: 'Madu Hutan 250ml',
    sku: 'dgo-madu-001',
    slug: 'madu-hutan-250ml',
    barcode: '899000111',
    editingProductId: null,
    existingProducts: catalog,
  });

  assert.equal(dup.hasBlockingDuplicate, true);
  assert.equal(dup.skuDuplicate, true);
  assert.equal(dup.slugDuplicate, true);
  assert.equal(dup.nameDuplicateWarning, true);
  assert.equal(dup.barcodeDuplicateWarning, true);

  // Editing same product ignores its own ID
  const selfEdit = detectProductDuplicates({
    name: 'Madu Hutan 250ml',
    sku: 'DGO-MADU-001',
    slug: 'madu-hutan-250ml',
    editingProductId: 'p1',
    existingProducts: catalog,
  });
  assert.equal(selfEdit.hasBlockingDuplicate, false);
});

test('computeWizardHppPreview and computeWizardPricingRecommendation compute HPP & 20% Hub margin prices accurately', () => {
  const state = createEmptyProductWizardState('cat-1');
  state.rawMaterialMainCost = '3000000';
  state.packagingPrimaryCost = '500000';
  state.directLaborCost = '500000';
  state.batchOutputUnits = '100';
  state.sellableUnits = '100';

  const hpp = computeWizardHppPreview(state);
  assert.ok(hpp && hpp.valid);
  assert.equal(hpp.unitHppAmount, 40_000);

  const rec = computeWizardPricingRecommendation({
    hppUnitAmount: hpp.unitHppAmount,
    retailPriceInput: 100_000,
    hubPriceInput: 80_000,
    targetHubMarginBps: DEFAULT_CENTRAL_PRICING_POLICY.defaultHubMarginTargetBps,
    affiliateCommissionBps: DEFAULT_CENTRAL_PRICING_POLICY.defaultAffiliateCommissionBps,
  });

  assert.equal(rec.recommendedHubPrice, 80_000);
  assert.equal(rec.recommendedRetailPrice, 100_000);
  assert.equal(rec.simulation.hubGrossMarginPct, 20);
  assert.equal(rec.simulation.financiallyViable, true);
});

test('validateProductWizardStep blocks underwater pricing and missing Step 1 fields in Indonesian', () => {
  const state = createEmptyProductWizardState('cat-1');
  const s1Invalid = validateProductWizardStep({
    step: 1,
    state,
    existingProducts: [],
  });
  assert.equal(s1Invalid.valid, false);
  assert.ok(s1Invalid.errors[0].includes('Nama produk'));

  state.name = 'Jahe Merah Herbal';
  state.sku = 'DGO-JAHE-001';
  state.rawMaterialMainCost = '4000000';
  state.batchOutputUnits = '100';
  state.sellableUnits = '100';
  // HPP = 40.000, set Hub price = 35.000 (below HPP!)
  state.hubPrice = '35000';
  state.retailPrice = '90000';

  const s5 = validateProductWizardStep({
    step: 5,
    state,
    existingProducts: [],
    policy: DEFAULT_CENTRAL_PRICING_POLICY,
  });
  assert.equal(s5.valid, false);
  assert.ok(s5.errors.some((e) => e.includes('HPP')));
});

test('buildProductCompletenessChecklist summarizes readiness across 5 domains', () => {
  const state = createEmptyProductWizardState('cat-1');
  state.name = 'Minyak Telon Alami';
  state.sku = 'DGO-TELON-001';
  state.imageUrl = '/uploads/products/sample.png';
  state.rawMaterialMainCost = '2500000';
  state.batchOutputUnits = '100';
  state.sellableUnits = '100';
  state.hubPrice = '48000';
  state.retailPrice = '60000';
  state.initialStock = '50';

  const checklist = buildProductCompletenessChecklist({ state });
  assert.equal(checklist.length, 6);
  assert.equal(checklist.every((c) => c.ready), true);
});

test('UMKM_LOCAL wizard mode validates simple modal entry without 10 production lines and evaluates feasibility', () => {
  const state = createEmptyProductWizardState('cat-umkm');
  state.sourceType = 'UMKM_LOCAL';
  state.name = 'Rosella Drink UMKM';
  state.sku = 'DGO-RSL-001';

  // Step 3 requires UMKM partner name
  const s3MissingPartner = validateProductWizardStep({ step: 3, state, existingProducts: [] });
  assert.equal(s3MissingPartner.valid, false);
  assert.ok(s3MissingPartner.errors.some((e) => e.includes('UMKM')));

  state.supplierOrUmkmName = 'UMKM Tani Sejahtera';
  const s3Ok = validateProductWizardStep({ step: 3, state, existingProducts: [] });
  assert.equal(s3Ok.valid, true);

  // Step 4 requires only modal price (no 10 production lines needed) and leaves unknown extra costs empty -> PROVISIONAL
  state.purchasePricePerUnit = '63000';
  state.purchaseQty = '1';
  state.unitsPerPurchasePack = '1';
  const hppSrc = computeWizardSourceHppPreview(state);
  assert.ok(hppSrc && hppSrc.valid);
  assert.equal(hppSrc.unitHppAmount, 63_000);
  assert.equal(hppSrc.hppCompletenessStatus, 'PROVISIONAL');
  assert.equal(hppSrc.unknownCostFields.length, 4);

  const s4Ok = validateProductWizardStep({ step: 4, state, existingProducts: [] });
  assert.equal(s4Ok.valid, true);
  assert.ok(s4Ok.warnings.some((w) => w.includes('BELUM TERPERINCI')));

  // Step 5 + 7 feasibility check matches Rosella Drink scenario: HUB 80rb, Retail 100rb -> 20% margin, 17rb gross, 5rb affiliate, 12rb net
  state.hubPrice = '80000';
  state.retailPrice = '100000';
  const eligibility = evaluateWizardPricingEligibility({
    state,
    policy: DEFAULT_CENTRAL_PRICING_POLICY,
  });
  assert.equal(eligibility.status, 'PERLU_TINJAUAN');
  assert.equal(eligibility.hubMarginPct, 20);
  assert.equal(eligibility.contributionBeforeCommission, 17_000);
  assert.equal(eligibility.affiliateCommissionAmount, 5_000);
  assert.equal(eligibility.contributionAfterCommission, 12_000);
});
