import {
  applyPriceRounding,
  calculateProcurementOrUmkmHpp,
  calculateProductHppFromBreakdown,
  evaluatePricingEligibility,
  simulateCentralPricing,
  type CentralPricingPolicy,
  type HppCalculationResult,
  type HppCompletenessStatus,
  type PricingEligibilityResult,
  type PricingSimulationResult,
  type ProcurementOrUmkmHppResult,
  type ProductSourceType,
  type RoundingMode,
} from './centralPricing';
import { PRODUCT_STATUSES, validateSkuCode, type ProductStatus } from './operations';

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5 | 6;

export const PRODUCT_WIZARD_STEPS: Array<{
  step: WizardStepNumber;
  shortTitle: string;
  title: string;
  description: string;
}> = [
  {
    step: 1,
    shortTitle: 'Identitas',
    title: 'Identitas Produk',
    description: 'Nama produk, SKU unik, kategori, kemasan, dan status dasar.',
  },
  {
    step: 2,
    shortTitle: 'Foto & Info',
    title: 'Foto dan Informasi',
    description: 'Foto produk, komposisi alami, manfaat, dan instruksi penyimpanan.',
  },
  {
    step: 3,
    shortTitle: 'Biaya & HPP',
    title: 'Biaya dan HPP',
    description: 'Input biaya produksi per batch untuk menghitung HPP per unit secara otomatis.',
  },
  {
    step: 4,
    shortTitle: 'Harga',
    title: 'Harga Jual dan Harga Pengadaan Hub',
    description: 'Tetapkan harga retail, member, reseller, dan harga beli DGOINKS HUB.',
  },
  {
    step: 5,
    shortTitle: 'Persediaan',
    title: 'Persediaan Awal',
    description: 'Atur jumlah stok awal di gudang pusat dan ambang batas pengingat stok.',
  },
  {
    step: 6,
    shortTitle: 'Terbitkan',
    title: 'Pemeriksaan dan Penerbitan',
    description: 'Tinjau seluruh kelengkapan produk sebelum disimpan atau diterbitkan.',
  },
];

export interface ExistingProductIdentity {
  id: string;
  name: string;
  sku: string | null;
  slug: string;
  barcode?: string | null;
}

export interface ProductWizardFormState {
  editingProductId: string | null;
  // Sumber Produk & Mitra Pemasok / UMKM
  sourceType: ProductSourceType;
  supplierId: string;
  supplierOrUmkmName: string;
  purchaseUnitLabel: string;
  unitsPerPurchasePack: string;
  purchasePricePerUnit: string;
  purchaseQty: string;
  purchaseDiscountAmount: string;
  // Nullable optional costs: empty string '' means unknown / belum tersedia
  freightCost: string;
  repackagingCost: string;
  handlingCost: string;
  otherDirectCost: string;
  purchaseDate: string;
  proofUrl: string;
  agreementNotes: string;
  hppCompletenessStatus: HppCompletenessStatus;

  // Step 1: Identitas
  name: string;
  sku: string;
  slug: string;
  barcode: string;
  categoryId: string;
  unitLabel: string;
  weightVolumeLabel: string;
  status: ProductStatus;
  shortDescription: string;
  description: string;
  salesStartDate: string;
  shelfLifeInfo: string;
  isFeatured: boolean;

  // Step 2: Foto dan Informasi
  imageUrl: string;
  galleryUrls: string[];
  naturalIngredients: string;
  nutritionInfo: string;
  verifiedBenefits: string;
  intendedUse: string;
  packagingInfo: string;
  storageInstructions: string;
  originInfo: string;
  halalReference: string;

  // Step 3: Biaya dan HPP (10-komponen produksi + non-HPP)
  hppMode: 'skip' | 'breakdown';
  rawMaterialMainCost: string;
  rawMaterialAuxCost: string;
  packagingPrimaryCost: string;
  packagingSecondaryLabelCost: string;
  directLaborCost: string;
  productionUtilitiesCost: string;
  equipmentDepreciationCost: string;
  qualityControlCost: string;
  productionWasteCost: string;
  otherProductionCost: string;
  batchOutputUnits: string;
  sellableUnits: string;
  companyOpsCostPerUnit: string;
  hubDistributionCostPerUnit: string;
  taxAndTransactionFeePerUnit: string;
  hppChangeReason: string;

  // Step 4: Harga Jual & Harga Pengadaan Hub
  retailPrice: string;
  memberPrice: string;
  resellerPrice: string;
  hubPrice: string;
  priceChangeReason: string;
  affiliateEligible: boolean;
  commissionRateBps: string;

  // Step 5: Persediaan Awal
  warehouseId: string;
  initialStock: string;
  reorderThreshold: string;
  stockNote: string;
}

export function createEmptyProductWizardState(defaultCategoryId = '', defaultWarehouseId = 'wh-main-central'): ProductWizardFormState {
  return {
    editingProductId: null,
    sourceType: 'SELF_PRODUCED',
    supplierId: '',
    supplierOrUmkmName: '',
    purchaseUnitLabel: 'Botol',
    unitsPerPurchasePack: '1',
    purchasePricePerUnit: '',
    purchaseQty: '1',
    purchaseDiscountAmount: '0',
    freightCost: '',
    repackagingCost: '',
    handlingCost: '',
    otherDirectCost: '',
    purchaseDate: '',
    proofUrl: '',
    agreementNotes: '',
    hppCompletenessStatus: 'VERIFIED',

    name: '',
    sku: '',
    slug: '',
    barcode: '',
    categoryId: defaultCategoryId,
    unitLabel: 'Botol',
    weightVolumeLabel: '250 ml',
    status: 'draft',
    shortDescription: '',
    description: '',
    salesStartDate: '',
    shelfLifeInfo: '',
    isFeatured: false,

    imageUrl: '',
    galleryUrls: [],
    naturalIngredients: '',
    nutritionInfo: '',
    verifiedBenefits: '',
    intendedUse: '',
    packagingInfo: '',
    storageInstructions: 'Simpan di tempat sejuk, kering, dan terhindar dari sinar matahari langsung.',
    originInfo: 'Indonesia',
    halalReference: '',

    hppMode: 'breakdown',
    rawMaterialMainCost: '',
    rawMaterialAuxCost: '0',
    packagingPrimaryCost: '0',
    packagingSecondaryLabelCost: '0',
    directLaborCost: '0',
    productionUtilitiesCost: '0',
    equipmentDepreciationCost: '0',
    qualityControlCost: '0',
    productionWasteCost: '0',
    otherProductionCost: '0',
    batchOutputUnits: '100',
    sellableUnits: '98',
    companyOpsCostPerUnit: '0',
    hubDistributionCostPerUnit: '0',
    taxAndTransactionFeePerUnit: '0',
    hppChangeReason: 'Penetapan struktur HPP awal produk',

    retailPrice: '',
    memberPrice: '',
    resellerPrice: '',
    hubPrice: '',
    priceChangeReason: 'Penetapan harga resmi & harga pengadaan Hub awal',
    affiliateEligible: false,
    commissionRateBps: '',

    warehouseId: defaultWarehouseId,
    initialStock: '0',
    reorderThreshold: '10',
    stockNote: 'Stok awal produk dari formulir master produk',
  };
}

export function slugifyIndonesianProductName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

/**
 * Menghasilkan saran kode SKU unik berpola DGO-<PREFIX>-<NOMOR>.
 */
export function generateUniqueSkuSuggestion(
  productName: string,
  categoryName: string | null | undefined,
  existingSkus: Array<string | null | undefined>
): string {
  const used = new Set(
    existingSkus
      .map((s) => String(s ?? '').trim().toUpperCase())
      .filter(Boolean)
  );

  const source = `${categoryName ?? ''} ${productName}`.toUpperCase().replace(/[^A-Z0-9\s]/g, ' ');
  const tokens = source
    .split(/\s+/)
    .filter((t) => t && t !== 'DGOINKS' && t.length >= 2);
  const rawPrefix = (tokens[0] ?? 'PRD').slice(0, 4).padEnd(3, 'X');
  const prefix = `DGO-${rawPrefix}`;

  for (let num = 1; num <= 9999; num += 1) {
    const candidate = `${prefix}-${String(num).padStart(3, '0')}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return `${prefix}-${Date.now().toString().slice(-4)}`;
}

export interface DuplicateDetectionResult {
  hasBlockingDuplicate: boolean;
  skuDuplicate: boolean;
  slugDuplicate: boolean;
  nameDuplicateWarning: boolean;
  barcodeDuplicateWarning: boolean;
  messages: string[];
}

/**
 * Memeriksa potensi duplikasi SKU, slug, barcode, dan kemiripan nama produk.
 */
export function detectProductDuplicates(params: {
  name: string;
  sku: string;
  slug?: string;
  barcode?: string;
  editingProductId: string | null;
  existingProducts: ExistingProductIdentity[];
}): DuplicateDetectionResult {
  const cleanName = params.name.trim().toLowerCase().replace(/\s+/g, ' ');
  const cleanSku = params.sku.trim().toUpperCase();
  const cleanSlug = slugifyIndonesianProductName(params.slug?.trim() || params.name);
  const cleanBarcode = (params.barcode ?? '').trim();

  const others = params.existingProducts.filter((p) => p.id !== params.editingProductId);
  const messages: string[] = [];

  const skuMatch = cleanSku
    ? others.find((p) => String(p.sku ?? '').trim().toUpperCase() === cleanSku)
    : undefined;
  const slugMatch = cleanSlug
    ? others.find((p) => String(p.slug ?? '').trim().toLowerCase() === cleanSlug)
    : undefined;
  const nameMatch = cleanName.length >= 3
    ? others.find((p) => p.name.trim().toLowerCase().replace(/\s+/g, ' ') === cleanName)
    : undefined;
  const barcodeMatch = cleanBarcode.length >= 4
    ? others.find((p) => String(p.barcode ?? '').trim() === cleanBarcode)
    : undefined;

  if (skuMatch) {
    messages.push(`Kode SKU "${cleanSku}" sudah dipakai oleh produk "${skuMatch.name}".`);
  }
  if (slugMatch) {
    messages.push(`Alamat tautan (slug) "${cleanSlug}" sudah dipakai oleh "${slugMatch.name}".`);
  }
  if (nameMatch) {
    messages.push(`Nama produk "${nameMatch.name}" sudah terdaftar di katalog. Pastikan bukan data ganda.`);
  }
  if (barcodeMatch) {
    messages.push(`Barcode "${cleanBarcode}" juga tercatat pada "${barcodeMatch.name}".`);
  }

  return {
    hasBlockingDuplicate: Boolean(skuMatch || slugMatch),
    skuDuplicate: Boolean(skuMatch),
    slugDuplicate: Boolean(slugMatch),
    nameDuplicateWarning: Boolean(nameMatch),
    barcodeDuplicateWarning: Boolean(barcodeMatch),
    messages,
  };
}

function parseNullableCostInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export interface WizardSourceHppPreview {
  sourceType: ProductSourceType;
  valid: boolean;
  error?: string;
  unitHppAmount: number | null;
  totalEconomicCostPerUnit: number | null;
  hppCompletenessStatus: HppCompletenessStatus;
  unknownCostFields: string[];
  selfProducedResult?: HppCalculationResult | null;
  procurementResult?: ProcurementOrUmkmHppResult | null;
}

export function computeWizardSourceHppPreview(
  state: ProductWizardFormState
): WizardSourceHppPreview | null {
  if (state.hppMode === 'skip') return null;

  if (state.sourceType === 'SUPPLIER_PURCHASED' || state.sourceType === 'UMKM_LOCAL') {
    const purchasePrice = Number(state.purchasePricePerUnit || 0);
    if (!Number.isFinite(purchasePrice) || purchasePrice <= 0) {
      return null;
    }
    const res = calculateProcurementOrUmkmHpp({
      sourceType: state.sourceType,
      purchasePricePerUnit: purchasePrice,
      purchaseUnitLabel: state.purchaseUnitLabel || state.unitLabel,
      unitsPerPurchasePack: Number(state.unitsPerPurchasePack || 1),
      purchaseQty: Number(state.purchaseQty || 1),
      purchaseDiscountAmount: Number(state.purchaseDiscountAmount || 0),
      freightCost: parseNullableCostInput(state.freightCost),
      repackagingCost: parseNullableCostInput(state.repackagingCost),
      handlingCost: parseNullableCostInput(state.handlingCost),
      otherDirectCost: parseNullableCostInput(state.otherDirectCost),
      companyOpsCostPerUnit: Number(state.companyOpsCostPerUnit || 0),
      hubDistributionCostPerUnit: Number(state.hubDistributionCostPerUnit || 0),
      taxAndTransactionFeePerUnit: Number(state.taxAndTransactionFeePerUnit || 0),
      requestedCompletenessStatus:
        state.hppCompletenessStatus === 'VERIFIED' ||
        state.hppCompletenessStatus === 'NEEDS_UPDATE'
          ? state.hppCompletenessStatus
          : undefined,
    });
    return {
      sourceType: state.sourceType,
      valid: res.valid,
      error: res.error,
      unitHppAmount: res.valid ? res.unitHppAmount : null,
      totalEconomicCostPerUnit: res.valid ? res.totalEconomicCostPerUnit : null,
      hppCompletenessStatus: res.valid ? res.hppCompletenessStatus : 'BELUM_DIISI',
      unknownCostFields: res.unknownCostFields,
      procurementResult: res,
    };
  }

  const costValues = [
    state.rawMaterialMainCost,
    state.rawMaterialAuxCost,
    state.packagingPrimaryCost,
    state.packagingSecondaryLabelCost,
    state.directLaborCost,
    state.productionUtilitiesCost,
    state.equipmentDepreciationCost,
    state.qualityControlCost,
    state.productionWasteCost,
    state.otherProductionCost,
  ].map((v) => Math.max(0, Number(v || 0)));

  const hasAnyCostInput = costValues.some((n) => Number.isFinite(n) && n > 0);
  if (!hasAnyCostInput) return null;

  const selfRes = calculateProductHppFromBreakdown({
    rawMaterialMainCost: costValues[0],
    rawMaterialAuxCost: costValues[1],
    packagingPrimaryCost: costValues[2],
    packagingSecondaryLabelCost: costValues[3],
    directLaborCost: costValues[4],
    productionUtilitiesCost: costValues[5],
    equipmentDepreciationCost: costValues[6],
    qualityControlCost: costValues[7],
    productionWasteCost: costValues[8],
    otherProductionCost: costValues[9],
    batchOutputUnits: Number(state.batchOutputUnits || 0),
    sellableUnits: Number(state.sellableUnits || 0),
    companyOpsCostPerUnit: Number(state.companyOpsCostPerUnit || 0),
    hubDistributionCostPerUnit: Number(state.hubDistributionCostPerUnit || 0),
    taxAndTransactionFeePerUnit: Number(state.taxAndTransactionFeePerUnit || 0),
  });

  return {
    sourceType: 'SELF_PRODUCED',
    valid: selfRes.valid,
    error: selfRes.error,
    unitHppAmount: selfRes.valid ? selfRes.unitHppAmount : null,
    totalEconomicCostPerUnit: selfRes.valid ? selfRes.totalEconomicCostPerUnit : null,
    hppCompletenessStatus: selfRes.valid
      ? state.hppCompletenessStatus === 'PROVISIONAL' || state.hppCompletenessStatus === 'NEEDS_UPDATE'
        ? state.hppCompletenessStatus
        : 'VERIFIED'
      : 'BELUM_DIISI',
    unknownCostFields: [],
    selfProducedResult: selfRes,
  };
}

export function computeWizardHppPreview(state: ProductWizardFormState): HppCalculationResult | null {
  const src = computeWizardSourceHppPreview(state);
  if (!src) return null;
  if (src.selfProducedResult) return src.selfProducedResult;
  if (src.procurementResult) {
    const p = src.procurementResult;
    return {
      valid: p.valid,
      error: p.error,
      totalProductionCost: p.netPurchaseTotal + p.knownDirectCostsTotal,
      batchOutputUnits: p.totalSellableUnits,
      sellableUnits: p.totalSellableUnits,
      unitHppAmount: p.unitHppAmount,
      wasteAdjustedYieldRatePct: 100,
      separatedNonHppCostPerUnit: p.separatedNonHppCostPerUnit,
      totalEconomicCostPerUnit: p.totalEconomicCostPerUnit,
      breakdown: {
        rawMaterialMainCost: p.netPurchaseTotal,
        rawMaterialAuxCost: 0,
        packagingPrimaryCost: p.repackagingCost ?? 0,
        packagingSecondaryLabelCost: 0,
        directLaborCost: 0,
        productionUtilitiesCost: 0,
        equipmentDepreciationCost: 0,
        qualityControlCost: p.handlingCost ?? 0,
        productionWasteCost: 0,
        otherProductionCost: (p.freightCost ?? 0) + (p.otherDirectCost ?? 0),
      },
    };
  }
  return null;
}

export function evaluateWizardPricingEligibility(params: {
  state: ProductWizardFormState;
  existingHppUnitAmount?: number | null;
  existingHppCompletenessStatus?: HppCompletenessStatus | null;
  policy?: CentralPricingPolicy;
  promoDiscountPerUnit?: number;
  promoBorneBy?: 'company' | 'hub';
}): PricingEligibilityResult {
  const sourcePreview = computeWizardSourceHppPreview(params.state);
  const effectiveHpp =
    sourcePreview?.valid && sourcePreview.unitHppAmount != null
      ? sourcePreview.unitHppAmount
      : params.existingHppUnitAmount ?? null;
  const completeness: HppCompletenessStatus =
    sourcePreview?.valid
      ? sourcePreview.hppCompletenessStatus
      : effectiveHpp != null && effectiveHpp > 0
        ? params.existingHppCompletenessStatus ?? 'VERIFIED'
        : 'BELUM_DIISI';

  const retailVal = params.state.retailPrice.trim()
    ? Math.round(Number(params.state.retailPrice))
    : null;
  const hubVal = params.state.hubPrice.trim()
    ? Math.round(Number(params.state.hubPrice))
    : null;

  return evaluatePricingEligibility({
    hppUnitAmount: effectiveHpp,
    hppCompletenessStatus: completeness,
    sourceType: params.state.sourceType,
    unknownCostFields: sourcePreview?.unknownCostFields ?? [],
    retailPriceAmount: retailVal,
    hubPriceAmount: hubVal,
    companyOpsCostPerUnit: Number(params.state.companyOpsCostPerUnit || 0),
    hubDistributionCostPerUnit: Number(params.state.hubDistributionCostPerUnit || 0),
    taxAndTransactionFeePerUnit: Number(params.state.taxAndTransactionFeePerUnit || 0),
    promoDiscountPerUnit: params.promoDiscountPerUnit ?? 0,
    promoBorneBy: params.promoBorneBy ?? 'company',
    hubMarginTargetBps: params.policy?.defaultHubMarginTargetBps ?? 2000,
    affiliateCommissionBps: params.state.commissionRateBps.trim()
      ? Number(params.state.commissionRateBps)
      : params.policy?.defaultAffiliateCommissionBps ?? 500,
    roundingMode: params.policy?.roundingMode ?? 'nearest_100',
    minCentralContributionAmount: params.policy?.minCentralContributionAmount ?? 0,
    affiliateCalculationRule: params.policy?.promoAffiliateCalculationRule ?? 'after_promo_net',
  });
}

export function computeWizardPricingRecommendation(params: {
  hppUnitAmount: number | null;
  retailPriceInput?: number | null;
  hubPriceInput?: number | null;
  targetHubMarginBps?: number;
  affiliateCommissionBps?: number;
  roundingMode?: RoundingMode;
  companyOpsCostPerUnit?: number;
  hubDistributionCostPerUnit?: number;
  taxAndTransactionFeePerUnit?: number;
  minCentralContributionAmount?: number;
}): {
  recommendedHubPrice: number | null;
  recommendedRetailPrice: number | null;
  simulation: PricingSimulationResult;
} {
  const targetBps = params.targetHubMarginBps ?? 2000;
  const affBps = params.affiliateCommissionBps ?? 500;
  const rounding = params.roundingMode ?? 'nearest_100';
  const targetMarginRatio = targetBps / 10000;
  const hubMultiplier = Math.max(0.05, 1 - targetMarginRatio);

  const retail =
    params.retailPriceInput != null && Number.isFinite(params.retailPriceInput) && params.retailPriceInput > 0
      ? Math.round(params.retailPriceInput)
      : null;
  const hub =
    params.hubPriceInput != null && Number.isFinite(params.hubPriceInput) && params.hubPriceInput > 0
      ? Math.round(params.hubPriceInput)
      : null;

  const simulation = simulateCentralPricing({
    hppUnitAmount: params.hppUnitAmount,
    retailPriceAmount: retail,
    hubPriceAmount: hub,
    companyOpsCostPerUnit: params.companyOpsCostPerUnit ?? 0,
    hubDistributionCostPerUnit: params.hubDistributionCostPerUnit ?? 0,
    taxAndTransactionFeePerUnit: params.taxAndTransactionFeePerUnit ?? 0,
    hubMarginTargetBps: targetBps,
    affiliateCommissionBps: affBps,
    roundingMode: rounding,
    minCentralContributionAmount: params.minCentralContributionAmount ?? 0,
  });

  // Jika HPP sudah diisi dan harga belum diisi, beri saran harga sehat minimal menutup HPP + 25% markup pusat + komisi
  let recommendedHubPrice: number | null = simulation.recommendedHubPriceFromRetail;
  let recommendedRetailPrice: number | null = simulation.recommendedRetailPriceFromHub;

  if (params.hppUnitAmount != null && params.hppUnitAmount > 0) {
    const minHub = simulation.recommendedMinimumHubPriceForHppAndCommission ?? params.hppUnitAmount;
    if (recommendedHubPrice == null) {
      // Target sehat: tutup biaya minimum + 25% buffer laba kotor pusat
      recommendedHubPrice = applyPriceRounding(Math.max(minHub * 1.25, params.hppUnitAmount * 1.35), rounding);
    }
    if (recommendedRetailPrice == null) {
      const baseHub = hub ?? recommendedHubPrice;
      recommendedRetailPrice = applyPriceRounding(baseHub / hubMultiplier, rounding);
    }
  }

  return {
    recommendedHubPrice,
    recommendedRetailPrice,
    simulation,
  };
}

export interface StepValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateProductWizardStep(params: {
  step: WizardStepNumber;
  state: ProductWizardFormState;
  existingProducts: ExistingProductIdentity[];
  existingHppUnitAmount?: number | null;
  policy?: CentralPricingPolicy;
}): StepValidationResult {
  const { step, state, existingProducts, existingHppUnitAmount = null, policy } = params;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (step === 1) {
    if (state.name.trim().length < 2) {
      errors.push('Nama produk wajib diisi minimal 2 huruf.');
    }
    const cleanSlug = slugifyIndonesianProductName(state.slug.trim() || state.name);
    if (!cleanSlug) {
      errors.push('Nama produk harus dapat membentuk slug URL yang valid.');
    }
    if (state.sku.trim()) {
      const skuCheck = validateSkuCode(state.sku.trim());
      if (!skuCheck.valid) {
        errors.push('Format kode SKU tidak valid. Gunakan huruf besar, angka, atau tanda hubung (contoh: DGO-MADU-001).');
      }
    } else {
      warnings.push('Kode SKU belum diisi. Gunakan tombol "Buat SKU Otomatis" agar pelacakan stok rapi.');
    }
    if (!PRODUCT_STATUSES.includes(state.status)) {
      errors.push('Status produk tidak valid.');
    }
    const dup = detectProductDuplicates({
      name: state.name,
      sku: state.sku,
      slug: state.slug,
      barcode: state.barcode,
      editingProductId: state.editingProductId,
      existingProducts,
    });
    if (dup.skuDuplicate) {
      errors.push(dup.messages.find((m) => m.includes('Kode SKU')) ?? 'Kode SKU sudah digunakan.');
    }
    if (dup.slugDuplicate) {
      errors.push(dup.messages.find((m) => m.includes('slug')) ?? 'Slug produk sudah digunakan.');
    }
    if (dup.nameDuplicateWarning) {
      warnings.push(dup.messages.find((m) => m.includes('Nama produk')) ?? 'Nama produk mirip produk yang ada.');
    }
    if (!state.categoryId) {
      warnings.push('Kategori produk belum dipilih.');
    }
    if (
      (state.sourceType === 'SUPPLIER_PURCHASED' || state.sourceType === 'UMKM_LOCAL') &&
      !state.supplierOrUmkmName.trim() &&
      !state.supplierId.trim()
    ) {
      errors.push(
        state.sourceType === 'UMKM_LOCAL'
          ? 'Nama mitra UMKM / produsen lokal wajib diisi.'
          : 'Nama pemasok produk wajib dipilih atau diisi.'
      );
    }
  }

  if (step === 2) {
    if (!state.imageUrl.trim()) {
      warnings.push('Foto utama produk belum diunggah. Produk tetap bisa disimpan sebagai draf, tetapi foto disarankan sebelum terbit.');
    }
    if (!state.naturalIngredients.trim()) {
      warnings.push('Komposisi bahan alami belum diisi.');
    }
    if (!state.verifiedBenefits.trim()) {
      warnings.push('Manfaat produk belum diisi.');
    }
  }

  if (step === 3) {
    if (state.hppMode === 'breakdown') {
      if (state.sourceType === 'SUPPLIER_PURCHASED' || state.sourceType === 'UMKM_LOCAL') {
        const hasModal = Number(state.purchasePricePerUnit || 0) > 0;
        if (hasModal) {
          const preview = computeWizardSourceHppPreview(state);
          if (preview && !preview.valid) {
            errors.push(preview.error ?? 'Perhitungan HPP pembelian / UMKM belum valid.');
          } else if (preview && preview.unknownCostFields.length > 0) {
            warnings.push(
              `Status tercatat "HPP Sementara": komponen biaya tambahan (${preview.unknownCostFields.join(', ')}) belum diisi sehingga ditandai Belum tersedia.`
            );
          }
        } else if (!existingHppUnitAmount || existingHppUnitAmount <= 0) {
          warnings.push(
            state.sourceType === 'UMKM_LOCAL'
              ? 'Harga modal beli UMKM belum diisi. Harga jual resmi baru bisa diterbitkan setelah modal beli diisi.'
              : 'Harga pembelian dari pemasok belum diisi.'
          );
        }
      } else {
        const costValues = [
          state.rawMaterialMainCost,
          state.rawMaterialAuxCost,
          state.packagingPrimaryCost,
          state.packagingSecondaryLabelCost,
          state.directLaborCost,
          state.productionUtilitiesCost,
          state.equipmentDepreciationCost,
          state.qualityControlCost,
          state.productionWasteCost,
          state.otherProductionCost,
        ].map((v) => Number(v || 0));
        const hasAnyInput = costValues.some((n) => n > 0);
        if (hasAnyInput) {
          const calc = computeWizardHppPreview(state);
          if (calc && !calc.valid) {
            errors.push(calc.error ?? 'Perhitungan HPP belum valid.');
          }
        } else if (!existingHppUnitAmount || existingHppUnitAmount <= 0) {
          warnings.push('HPP produksi belum diisi. Harga jual resmi baru bisa diterbitkan setelah HPP terisi.');
        }
      }
    } else if (!existingHppUnitAmount || existingHppUnitAmount <= 0) {
      warnings.push('Input HPP dilewati. Status HPP akan tercatat "BELUM DIISI" dan tidak bisa menerbitkan harga jual.');
    }
  }

  if (step === 4) {
    const hppPreview = computeWizardSourceHppPreview(state);
    const effectiveHpp =
      hppPreview?.valid && hppPreview.unitHppAmount != null
        ? hppPreview.unitHppAmount
        : existingHppUnitAmount;
    const retailVal = state.retailPrice.trim() ? Math.round(Number(state.retailPrice)) : null;
    const hubVal = state.hubPrice.trim() ? Math.round(Number(state.hubPrice)) : null;
    const memberVal = state.memberPrice.trim() ? Math.round(Number(state.memberPrice)) : null;
    const resellerVal = state.resellerPrice.trim() ? Math.round(Number(state.resellerPrice)) : null;

    if (retailVal != null && (!Number.isFinite(retailVal) || retailVal <= 0)) {
      errors.push('Harga Jual Resmi harus lebih besar dari Rp 0.');
    }
    if (hubVal != null && (!Number.isFinite(hubVal) || hubVal <= 0)) {
      errors.push('Harga Pengadaan DGOINKS HUB harus lebih besar dari Rp 0.');
    }
    if (memberVal != null && (!Number.isFinite(memberVal) || memberVal <= 0)) {
      errors.push('Harga Member harus lebih besar dari Rp 0.');
    }
    if (resellerVal != null && (!Number.isFinite(resellerVal) || resellerVal <= 0)) {
      errors.push('Harga Reseller harus lebih besar dari Rp 0.');
    }

    if ((retailVal != null || hubVal != null) && (!effectiveHpp || effectiveHpp <= 0)) {
      warnings.push('HPP masih "BELUM DIISI". Anda hanya bisa menyimpan sebagai draf atau melengkapi Langkah 3 terlebih dahulu.');
    }

    if (effectiveHpp && effectiveHpp > 0 && (retailVal || hubVal)) {
      const sim = simulateCentralPricing({
        hppUnitAmount: effectiveHpp,
        retailPriceAmount: retailVal,
        hubPriceAmount: hubVal,
        companyOpsCostPerUnit: Number(state.companyOpsCostPerUnit || 0),
        hubDistributionCostPerUnit: Number(params.state.hubDistributionCostPerUnit || 0),
        taxAndTransactionFeePerUnit: Number(params.state.taxAndTransactionFeePerUnit || 0),
        hubMarginTargetBps: policy?.defaultHubMarginTargetBps ?? 2000,
        affiliateCommissionBps: state.commissionRateBps.trim()
          ? Number(state.commissionRateBps)
          : policy?.defaultAffiliateCommissionBps ?? 500,
        roundingMode: policy?.roundingMode ?? 'nearest_100',
        minCentralContributionAmount: policy?.minCentralContributionAmount ?? 0,
      });

      for (const w of sim.warnings) {
        if (w.severity === 'critical') {
          errors.push(w.message);
        } else {
          warnings.push(w.message);
        }
      }
    }

    if (state.affiliateEligible && (!effectiveHpp || !retailVal)) {
      warnings.push('Komisi Affiliate hanya dapat diaktifkan jika HPP dan Harga Jual Resmi sudah terisi.');
    }
  }

  if (step === 5) {
    const qty = Number(state.initialStock || 0);
    const reorder = Number(state.reorderThreshold || 10);
    if (!Number.isFinite(qty) || qty < 0) {
      errors.push('Jumlah persediaan awal tidak boleh kurang dari 0.');
    }
    if (!Number.isFinite(reorder) || reorder < 0) {
      errors.push('Ambang batas pengingat stok tidak boleh negatif.');
    }
    if (qty > 0 && !state.warehouseId) {
      errors.push('Pilih gudang tujuan untuk menyimpan stok awal.');
    }
  }

  if (step === 6) {
    const s1 = validateProductWizardStep({ step: 1, state, existingProducts, existingHppUnitAmount, policy });
    const s3 = validateProductWizardStep({ step: 3, state, existingProducts, existingHppUnitAmount, policy });
    const s4 = validateProductWizardStep({ step: 4, state, existingProducts, existingHppUnitAmount, policy });
    const s5 = validateProductWizardStep({ step: 5, state, existingProducts, existingHppUnitAmount, policy });
    errors.push(...s1.errors, ...s3.errors, ...s4.errors, ...s5.errors);
    warnings.push(...s1.warnings, ...s3.warnings, ...s4.warnings, ...s5.warnings);
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
  };
}

export interface ProductCompletenessItem {
  key: string;
  label: string;
  ready: boolean;
  detail: string;
}

export function buildProductCompletenessChecklist(params: {
  state: ProductWizardFormState;
  existingHppUnitAmount?: number | null;
  existingRetailPrice?: number | null;
  existingHubPrice?: number | null;
}): ProductCompletenessItem[] {
  const { state, existingHppUnitAmount = null, existingRetailPrice = null, existingHubPrice = null } = params;
  const hppPreview = computeWizardSourceHppPreview(state);
  const effectiveHpp =
    hppPreview?.valid && hppPreview.unitHppAmount != null
      ? hppPreview.unitHppAmount
      : existingHppUnitAmount;
  const retailVal = state.retailPrice.trim() ? Number(state.retailPrice) : existingRetailPrice;
  const hubVal = state.hubPrice.trim() ? Number(state.hubPrice) : existingHubPrice;
  const stockQty = Math.max(0, Math.floor(Number(state.initialStock || 0)));

  return [
    {
      key: 'identity',
      label: 'Identitas, Sumber & SKU',
      ready:
        state.name.trim().length >= 2 &&
        Boolean(state.sku.trim()) &&
        (state.sourceType === 'SELF_PRODUCED' ||
          Boolean(state.supplierOrUmkmName.trim() || state.supplierId.trim())),
      detail: state.sku.trim() ? `${state.name.trim()} (${state.sku.trim()})` : 'SKU belum diisi',
    },
    {
      key: 'media',
      label: 'Foto & Informasi Produk',
      ready: Boolean(state.imageUrl.trim()),
      detail: state.imageUrl.trim() ? 'Foto utama terpasang' : 'Foto utama belum diunggah',
    },
    {
      key: 'hpp',
      label: 'Biaya / Modal & HPP',
      ready: Boolean(effectiveHpp && effectiveHpp > 0),
      detail:
        effectiveHpp && effectiveHpp > 0
          ? `Rp ${Math.round(effectiveHpp).toLocaleString('id-ID')}/unit${hppPreview?.hppCompletenessStatus === 'PROVISIONAL' ? ' (Sementara)' : ''}`
          : 'HPP BELUM DIISI',
    },
    {
      key: 'pricing',
      label: 'Harga Jual Resmi & Hub',
      ready: Boolean(retailVal && retailVal > 0 && hubVal && hubVal > 0),
      detail:
        retailVal && hubVal
          ? `Jual Rp ${Math.round(retailVal).toLocaleString('id-ID')} · Hub Rp ${Math.round(hubVal).toLocaleString('id-ID')}`
          : 'Harga belum lengkap',
    },
    {
      key: 'inventory',
      label: 'Persediaan Awal',
      ready: state.editingProductId != null || stockQty > 0,
      detail:
        state.editingProductId != null
          ? stockQty > 0
            ? `Penyesuaian +${stockQty} unit`
            : 'Mengikuti saldo gudang saat ini'
          : `${stockQty} unit di gudang dipilih`,
    },
  ];
}
