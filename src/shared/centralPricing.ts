export const DEFAULT_HUB_MARGIN_TARGET_BPS = 2000; // 20.00%
export const DEFAULT_AFFILIATE_COMMISSION_BPS = 500; // 5.00%

export const ROUNDING_MODES = ['none', 'nearest_100', 'nearest_500', 'nearest_1000'] as const;
export type RoundingMode = (typeof ROUNDING_MODES)[number];

export const PRICING_SUBMENUS = [
  'pricing_overview',
  'pricing_master',
  'pricing_wizard',
  'pricing_sources',
  'pricing_brands',
  'pricing_suppliers',
  'pricing_categories',
  'pricing_hpp',
  'pricing_calculator',
  'pricing_hub',
  'pricing_retail',
  'pricing_central_stock',
  'pricing_hub_stock',
  'pricing_stock_ledger',
  'pricing_stock_opname',
  'pricing_promos',
  'pricing_bundles',
  'pricing_feasibility',
  'pricing_margins',
  'pricing_history',
  'pricing_approvals',
  'pricing_policy',
] as const;
export type PricingSubmenuId = (typeof PRICING_SUBMENUS)[number];

export const PRODUCT_SOURCE_TYPES = [
  'SELF_PRODUCED',
  'SUPPLIER_PURCHASED',
  'UMKM_LOCAL',
  'CONSIGNMENT',
] as const;
export type ProductSourceType = (typeof PRODUCT_SOURCE_TYPES)[number];

export const HPP_COMPLETENESS_STATUSES = [
  'BELUM_DIISI',
  'PROVISIONAL',
  'VERIFIED',
  'NEEDS_UPDATE',
] as const;
export type HppCompletenessStatus = (typeof HPP_COMPLETENESS_STATUSES)[number];

export const HPP_DETAIL_STATUSES = ['BELUM_TERPERINCI', 'SUDAH_DIHITUNG'] as const;
export type HppDetailStatus = (typeof HPP_DETAIL_STATUSES)[number];

export const COST_ALLOCATION_METHODS = ['equal_unit', 'weighted_value', 'manual_unit'] as const;
export type CostAllocationMethod = (typeof COST_ALLOCATION_METHODS)[number];

export const PROMO_BURDEN_BEARERS = ['company', 'hub', 'shared'] as const;
export type PromoBurdenBearer = (typeof PROMO_BURDEN_BEARERS)[number];

export const PRICING_ELIGIBILITY_STATUSES = [
  'LAYAK',
  'PERLU_TINJAUAN',
  'TIDAK_LAYAK',
] as const;
export type PricingEligibilityStatus = (typeof PRICING_ELIGIBILITY_STATUSES)[number];

const DISALLOWED_PRODUCT_KINDS = new Set([
  'digital',
  'virtual',
  'ebook',
  'e-book',
  'software',
  'subscription',
  'service',
  'voucher_digital',
  'downloadable',
]);

export function validatePhysicalProductKind(
  productKind: string | null | undefined
): { valid: boolean; normalized: 'physical'; error?: string } {
  const cleaned = String(productKind ?? 'physical').trim().toLowerCase();
  if (!cleaned || cleaned === 'physical' || cleaned === 'fisik') {
    return { valid: true, normalized: 'physical' };
  }
  if (DISALLOWED_PRODUCT_KINDS.has(cleaned)) {
    return {
      valid: false,
      normalized: 'physical',
      error: 'DGOINKS hanya menjual produk fisik nyata. Produk digital/virtual ditolak.',
    };
  }
  return {
    valid: false,
    normalized: 'physical',
    error: `Jenis produk "${productKind}" tidak valid. Hanya produk fisik ("physical") yang diperbolehkan.`,
  };
}

export function formatProductSourceTypeLabel(sourceType: string | null | undefined): string {
  switch (sourceType) {
    case 'SUPPLIER_PURCHASED':
      return 'Pembelian dari Pemasok';
    case 'UMKM_LOCAL':
      return 'Produk UMKM / Mitra Lokal';
    case 'CONSIGNMENT':
      return 'Produk Konsinyasi / Titip Jual';
    case 'SELF_PRODUCED':
    default:
      return 'Produksi Sendiri';
  }
}

export function formatHppDetailStatusLabel(status: string | null | undefined): string {
  return status === 'BELUM_TERPERINCI' ? 'BELUM TERPERINCI' : 'SUDAH DIHITUNG';
}

export function formatPromoBurdenBearerLabel(
  bearer: string | null | undefined,
  companySharePct = 100,
  hubSharePct = 0
): string {
  if (bearer === 'hub') return 'DGOINKS HUB (100%)';
  if (bearer === 'shared') {
    return `Skema bersama (PT AINK ${companySharePct}% · HUB ${hubSharePct}%)`;
  }
  return 'PT AINK JAYA SEJAHTERA (100%)';
}

export function formatHppCompletenessLabel(status: string | null | undefined): string {
  switch (status) {
    case 'VERIFIED':
      return 'HPP Terverifikasi';
    case 'PROVISIONAL':
      return 'HPP Sementara';
    case 'NEEDS_UPDATE':
      return 'Perlu Pembaruan';
    case 'BELUM_DIISI':
    default:
      return 'Belum Diisi';
  }
}

export function formatPricingEligibilityLabel(status: string | null | undefined): string {
  switch (status) {
    case 'LAYAK':
      return 'Harga Layak';
    case 'PERLU_TINJAUAN':
      return 'Perlu Tinjauan';
    case 'TIDAK_LAYAK':
    default:
      return 'Tidak Layak';
  }
}

export const APPROVAL_WORKFLOW_STATUSES = [
  'DRAFT',
  'PENDING_FINANCE_REVIEW',
  'PENDING_SUPER_ADMIN_APPROVAL',
  'REVISION_REQUIRED',
  'APPROVED',
  'REJECTED',
  'SCHEDULED',
  'APPLIED',
] as const;
export type PriceProposalStatus = (typeof APPROVAL_WORKFLOW_STATUSES)[number];

export interface CentralPricingPolicy {
  defaultHubMarginTargetBps: number;
  defaultAffiliateCommissionBps: number;
  roundingMode: RoundingMode;
  minCentralContributionAmount: number;
  minCentralGrossMarginBps: number;
  allowNegativePromoOverride: boolean;
  regionalPricingEnabled: boolean;
  requireFinanceReviewBeforeSuperAdmin: boolean;
  promoAffiliateCalculationRule: 'after_promo_net' | 'before_promo_retail';
}

export const DEFAULT_CENTRAL_PRICING_POLICY: CentralPricingPolicy = {
  defaultHubMarginTargetBps: DEFAULT_HUB_MARGIN_TARGET_BPS,
  defaultAffiliateCommissionBps: DEFAULT_AFFILIATE_COMMISSION_BPS,
  roundingMode: 'nearest_100',
  minCentralContributionAmount: 0,
  minCentralGrossMarginBps: 500, // 5% buffer above HPP by default for guidance warning
  allowNegativePromoOverride: false,
  regionalPricingEnabled: false, // STRICTLY OFF by default; Super Admin only
  requireFinanceReviewBeforeSuperAdmin: true,
  promoAffiliateCalculationRule: 'after_promo_net',
};

export interface HppCostComponentsInput {
  rawMaterialMainCost: number;
  rawMaterialAuxCost: number;
  packagingPrimaryCost: number;
  packagingSecondaryLabelCost: number;
  directLaborCost: number;
  productionUtilitiesCost: number;
  equipmentDepreciationCost: number;
  qualityControlCost: number;
  productionWasteCost: number;
  otherProductionCost: number;
  batchOutputUnits: number;
  sellableUnits: number;
  // Separated non-HPP costs per unit (to prevent double counting)
  companyOpsCostPerUnit?: number;
  hubDistributionCostPerUnit?: number;
  taxAndTransactionFeePerUnit?: number;
}

export interface HppCalculationResult {
  valid: boolean;
  error?: string;
  totalProductionCost: number;
  batchOutputUnits: number;
  sellableUnits: number;
  unitHppAmount: number;
  wasteAdjustedYieldRatePct: number;
  separatedNonHppCostPerUnit: number;
  totalEconomicCostPerUnit: number;
  breakdown: {
    rawMaterialMainCost: number;
    rawMaterialAuxCost: number;
    packagingPrimaryCost: number;
    packagingSecondaryLabelCost: number;
    directLaborCost: number;
    productionUtilitiesCost: number;
    equipmentDepreciationCost: number;
    qualityControlCost: number;
    productionWasteCost: number;
    otherProductionCost: number;
  };
}

function cleanNonNegativeInt(raw: unknown): number {
  const n = Math.round(Number(raw ?? 0));
  if (!Number.isFinite(n) || n < 0) return -1;
  return n;
}

export function calculateProductHppFromBreakdown(
  input: HppCostComponentsInput
): HppCalculationResult {
  const fields = {
    rawMaterialMainCost: cleanNonNegativeInt(input.rawMaterialMainCost),
    rawMaterialAuxCost: cleanNonNegativeInt(input.rawMaterialAuxCost),
    packagingPrimaryCost: cleanNonNegativeInt(input.packagingPrimaryCost),
    packagingSecondaryLabelCost: cleanNonNegativeInt(input.packagingSecondaryLabelCost),
    directLaborCost: cleanNonNegativeInt(input.directLaborCost),
    productionUtilitiesCost: cleanNonNegativeInt(input.productionUtilitiesCost),
    equipmentDepreciationCost: cleanNonNegativeInt(input.equipmentDepreciationCost),
    qualityControlCost: cleanNonNegativeInt(input.qualityControlCost),
    productionWasteCost: cleanNonNegativeInt(input.productionWasteCost),
    otherProductionCost: cleanNonNegativeInt(input.otherProductionCost),
  };

  for (const [k, val] of Object.entries(fields)) {
    if (val < 0) {
      return {
        valid: false,
        error: `Komponen biaya "${k}" harus bernilai angka >= 0.`,
        totalProductionCost: 0,
        batchOutputUnits: 0,
        sellableUnits: 0,
        unitHppAmount: 0,
        wasteAdjustedYieldRatePct: 0,
        separatedNonHppCostPerUnit: 0,
        totalEconomicCostPerUnit: 0,
        breakdown: {
          rawMaterialMainCost: 0,
          rawMaterialAuxCost: 0,
          packagingPrimaryCost: 0,
          packagingSecondaryLabelCost: 0,
          directLaborCost: 0,
          productionUtilitiesCost: 0,
          equipmentDepreciationCost: 0,
          qualityControlCost: 0,
          productionWasteCost: 0,
          otherProductionCost: 0,
        },
      };
    }
  }

  const batchOutputUnits = Math.floor(Number(input.batchOutputUnits ?? 0));
  const sellableUnits = Math.floor(Number(input.sellableUnits ?? 0));
  if (!Number.isFinite(batchOutputUnits) || batchOutputUnits <= 0) {
    return {
      valid: false,
      error: 'Jumlah produk dihasilkan per batch harus lebih dari 0.',
      totalProductionCost: 0,
      batchOutputUnits: 0,
      sellableUnits: 0,
      unitHppAmount: 0,
      wasteAdjustedYieldRatePct: 0,
      separatedNonHppCostPerUnit: 0,
      totalEconomicCostPerUnit: 0,
      breakdown: fields,
    };
  }
  if (!Number.isFinite(sellableUnits) || sellableUnits <= 0 || sellableUnits > batchOutputUnits) {
    return {
      valid: false,
      error:
        'Jumlah unit layak jual harus lebih dari 0 dan tidak boleh melebihi total unit batch.',
      totalProductionCost: 0,
      batchOutputUnits,
      sellableUnits: 0,
      unitHppAmount: 0,
      wasteAdjustedYieldRatePct: 0,
      separatedNonHppCostPerUnit: 0,
      totalEconomicCostPerUnit: 0,
      breakdown: fields,
    };
  }

  const companyOps = Math.max(0, Math.round(Number(input.companyOpsCostPerUnit ?? 0)));
  const hubDist = Math.max(0, Math.round(Number(input.hubDistributionCostPerUnit ?? 0)));
  const taxFee = Math.max(0, Math.round(Number(input.taxAndTransactionFeePerUnit ?? 0)));
  const separatedNonHppCostPerUnit = companyOps + hubDist + taxFee;

  const totalProductionCost =
    fields.rawMaterialMainCost +
    fields.rawMaterialAuxCost +
    fields.packagingPrimaryCost +
    fields.packagingSecondaryLabelCost +
    fields.directLaborCost +
    fields.productionUtilitiesCost +
    fields.equipmentDepreciationCost +
    fields.qualityControlCost +
    fields.productionWasteCost +
    fields.otherProductionCost;

  if (totalProductionCost <= 0) {
    return {
      valid: false,
      error: 'Total biaya produksi harus lebih dari 0 (HPP tidak boleh nol atau direkayasa).',
      totalProductionCost: 0,
      batchOutputUnits,
      sellableUnits,
      unitHppAmount: 0,
      wasteAdjustedYieldRatePct: 0,
      separatedNonHppCostPerUnit,
      totalEconomicCostPerUnit: separatedNonHppCostPerUnit,
      breakdown: fields,
    };
  }

  const unitHppAmount = Math.round(totalProductionCost / sellableUnits);
  const wasteAdjustedYieldRatePct = Number(((sellableUnits / batchOutputUnits) * 100).toFixed(2));

  return {
    valid: true,
    totalProductionCost,
    batchOutputUnits,
    sellableUnits,
    unitHppAmount,
    wasteAdjustedYieldRatePct,
    separatedNonHppCostPerUnit,
    totalEconomicCostPerUnit: unitHppAmount + separatedNonHppCostPerUnit,
    breakdown: fields,
  };
}

export interface ProcurementOrUmkmHppInput {
  sourceType: 'SUPPLIER_PURCHASED' | 'UMKM_LOCAL' | 'CONSIGNMENT';
  purchasePricePerUnit: number;
  purchaseUnitLabel?: string | null;
  unitsPerPurchasePack?: number;
  purchaseQty?: number;
  purchaseDiscountAmount?: number;
  // Nullable optional costs — null/undefined means unknown/not yet provided (NEVER fabricated as 0)
  freightCost?: number | null;
  repackagingCost?: number | null;
  handlingCost?: number | null;
  otherDirectCost?: number | null;
  companyOpsCostPerUnit?: number;
  hubDistributionCostPerUnit?: number;
  taxAndTransactionFeePerUnit?: number;
  costAllocationMethod?: CostAllocationMethod;
  consignmentShareBps?: number | null;
  consignmentPayoutAmount?: number | null;
  markVerified?: boolean;
  requestedCompletenessStatus?: HppCompletenessStatus | null;
}

export interface ProcurementOrUmkmHppResult {
  valid: boolean;
  error?: string;
  sourceType: 'SUPPLIER_PURCHASED' | 'UMKM_LOCAL' | 'CONSIGNMENT';
  purchaseUnitLabel: string;
  unitsPerPurchasePack: number;
  purchaseQty: number;
  totalSellableUnits: number;
  grossPurchaseTotal: number;
  purchaseDiscountAmount: number;
  netPurchaseTotal: number;
  netModalPerUnit: number;
  freightCost: number | null;
  repackagingCost: number | null;
  handlingCost: number | null;
  otherDirectCost: number | null;
  knownDirectCostsTotal: number;
  allocatedDirectCostPerUnit: number;
  costAllocationMethod: CostAllocationMethod;
  unitHppAmount: number;
  separatedNonHppCostPerUnit: number;
  totalEconomicCostPerUnit: number;
  unknownCostFields: string[];
  hppCompletenessStatus: HppCompletenessStatus;
  hppDetailStatus: HppDetailStatus;
}

function cleanOptionalNullableInt(raw: number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 0) return -1;
  return n;
}

export function calculateProcurementOrUmkmHpp(
  input: ProcurementOrUmkmHppInput
): ProcurementOrUmkmHppResult {
  const purchaseUnitLabel = (input.purchaseUnitLabel ?? 'Unit').trim() || 'Unit';
  const unitsPerPurchasePack = Math.floor(Number(input.unitsPerPurchasePack ?? 1));
  const purchaseQty = Math.floor(Number(input.purchaseQty ?? 1));
  const effectivePurchasePrice =
    input.sourceType === 'CONSIGNMENT' && input.consignmentPayoutAmount != null && input.consignmentPayoutAmount > 0
      ? Math.round(Number(input.consignmentPayoutAmount))
      : Math.round(Number(input.purchasePricePerUnit ?? 0));
  const purchaseDiscountAmount = Math.max(0, Math.round(Number(input.purchaseDiscountAmount ?? 0)));
  const costAllocationMethod: CostAllocationMethod = input.costAllocationMethod ?? 'equal_unit';

  const freightCost = cleanOptionalNullableInt(input.freightCost);
  const repackagingCost = cleanOptionalNullableInt(input.repackagingCost);
  const handlingCost = cleanOptionalNullableInt(input.handlingCost);
  const otherDirectCost = cleanOptionalNullableInt(input.otherDirectCost);

  const companyOps = Math.max(0, Math.round(Number(input.companyOpsCostPerUnit ?? 0)));
  const hubDist = Math.max(0, Math.round(Number(input.hubDistributionCostPerUnit ?? 0)));
  const taxFee = Math.max(0, Math.round(Number(input.taxAndTransactionFeePerUnit ?? 0)));
  const separatedNonHppCostPerUnit = companyOps + hubDist + taxFee;

  const invalidResult = (error: string): ProcurementOrUmkmHppResult => ({
    valid: false,
    error,
    sourceType: input.sourceType,
    purchaseUnitLabel,
    unitsPerPurchasePack: Math.max(1, unitsPerPurchasePack || 1),
    purchaseQty: Math.max(1, purchaseQty || 1),
    totalSellableUnits: 0,
    grossPurchaseTotal: 0,
    purchaseDiscountAmount,
    netPurchaseTotal: 0,
    netModalPerUnit: 0,
    freightCost: freightCost === -1 ? null : freightCost,
    repackagingCost: repackagingCost === -1 ? null : repackagingCost,
    handlingCost: handlingCost === -1 ? null : handlingCost,
    otherDirectCost: otherDirectCost === -1 ? null : otherDirectCost,
    knownDirectCostsTotal: 0,
    allocatedDirectCostPerUnit: 0,
    costAllocationMethod,
    unitHppAmount: 0,
    separatedNonHppCostPerUnit,
    totalEconomicCostPerUnit: separatedNonHppCostPerUnit,
    unknownCostFields: [],
    hppCompletenessStatus: 'BELUM_DIISI',
    hppDetailStatus: 'BELUM_TERPERINCI',
  });

  if (!Number.isFinite(effectivePurchasePrice) || effectivePurchasePrice <= 0) {
    return invalidResult(
      input.sourceType === 'CONSIGNMENT'
        ? 'Nilai setoran / hak pemilik barang konsinyasi per unit harus lebih besar dari Rp 0.'
        : 'Harga beli modal per satuan harus lebih besar dari Rp 0.'
    );
  }
  if (!Number.isFinite(unitsPerPurchasePack) || unitsPerPurchasePack <= 0) {
    return invalidResult('Konversi jumlah unit jual per satuan beli minimal 1.');
  }
  if (!Number.isFinite(purchaseQty) || purchaseQty <= 0) {
    return invalidResult('Jumlah pembelian / titipan minimal 1.');
  }
  if (
    freightCost === -1 ||
    repackagingCost === -1 ||
    handlingCost === -1 ||
    otherDirectCost === -1
  ) {
    return invalidResult('Komponen biaya tambahan tidak boleh bernilai negatif.');
  }

  const grossPurchaseTotal = effectivePurchasePrice * purchaseQty;
  if (purchaseDiscountAmount >= grossPurchaseTotal) {
    return invalidResult('Potongan/diskon pembelian tidak boleh mencapai atau melebihi total harga beli.');
  }

  const netPurchaseTotal = grossPurchaseTotal - purchaseDiscountAmount;
  const totalSellableUnits = purchaseQty * unitsPerPurchasePack;

  const unknownCostFields: string[] = [];
  if (freightCost === null) unknownCostFields.push('Biaya kirim dari pemasok/UMKM');
  if (repackagingCost === null) unknownCostFields.push('Biaya pengemasan ulang');
  if (handlingCost === null) unknownCostFields.push('Biaya penanganan / QC penerimaan');
  if (otherDirectCost === null) unknownCostFields.push('Biaya langsung lainnya');

  const knownDirectCostsTotal =
    (freightCost ?? 0) +
    (repackagingCost ?? 0) +
    (handlingCost ?? 0) +
    (otherDirectCost ?? 0);

  const netModalPerUnit = Math.round(netPurchaseTotal / totalSellableUnits);
  const allocatedDirectCostPerUnit = Math.round(knownDirectCostsTotal / totalSellableUnits);
  const unitHppAmount = Math.max(1, Math.round((netPurchaseTotal + knownDirectCostsTotal) / totalSellableUnits));

  let hppCompletenessStatus: HppCompletenessStatus = 'PROVISIONAL';
  if (input.requestedCompletenessStatus === 'NEEDS_UPDATE') {
    hppCompletenessStatus = 'NEEDS_UPDATE';
  } else if (input.requestedCompletenessStatus === 'VERIFIED' || input.markVerified) {
    hppCompletenessStatus = unknownCostFields.length === 0 ? 'VERIFIED' : 'PROVISIONAL';
  } else if (input.sourceType === 'SUPPLIER_PURCHASED' && unknownCostFields.length === 0) {
    hppCompletenessStatus = 'VERIFIED';
  }

  const hppDetailStatus: HppDetailStatus =
    unknownCostFields.length > 0 || hppCompletenessStatus === 'PROVISIONAL'
      ? 'BELUM_TERPERINCI'
      : 'SUDAH_DIHITUNG';

  return {
    valid: true,
    sourceType: input.sourceType,
    purchaseUnitLabel,
    unitsPerPurchasePack,
    purchaseQty,
    totalSellableUnits,
    grossPurchaseTotal,
    purchaseDiscountAmount,
    netPurchaseTotal,
    netModalPerUnit,
    freightCost,
    repackagingCost,
    handlingCost,
    otherDirectCost,
    knownDirectCostsTotal,
    allocatedDirectCostPerUnit,
    costAllocationMethod,
    unitHppAmount,
    separatedNonHppCostPerUnit,
    totalEconomicCostPerUnit: unitHppAmount + separatedNonHppCostPerUnit,
    unknownCostFields,
    hppCompletenessStatus,
    hppDetailStatus,
  };
}

export function applyPriceRounding(amount: number, mode: RoundingMode): number {
  const safe = Math.max(0, Math.round(Number(amount || 0)));
  if (mode === 'nearest_100') return Math.round(safe / 100) * 100;
  if (mode === 'nearest_500') return Math.round(safe / 500) * 500;
  if (mode === 'nearest_1000') return Math.round(safe / 1000) * 1000;
  return safe;
}

export type PricingWarningCode =
  | 'HPP_NOT_SET'
  | 'RETAIL_PRICE_NOT_SET'
  | 'HUB_PRICE_NOT_SET'
  | 'CENTRAL_GROSS_PROFIT_NEGATIVE'
  | 'COMMISSION_EXCEEDS_CENTRAL_PROFIT'
  | 'HUB_PRICE_TOO_LOW'
  | 'RETAIL_DOES_NOT_COVER_COSTS'
  | 'HUB_MARGIN_BELOW_TARGET'
  | 'PROMO_CREATES_NEGATIVE_CONTRIBUTION'
  | 'HUB_MARGIN_NOT_PROOF_OF_VIABILITY';

export interface PricingWarning {
  code: PricingWarningCode;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface PricingSimulationInput {
  hppUnitAmount: number | null;
  retailPriceAmount: number | null;
  hubPriceAmount: number | null;
  companyOpsCostPerUnit?: number;
  hubDistributionCostPerUnit?: number;
  taxAndTransactionFeePerUnit?: number;
  promoDiscountPerUnit?: number;
  promoBorneBy?: PromoBurdenBearer;
  companyPromoSharePct?: number;
  hubPromoSharePct?: number;
  hubMarginTargetBps?: number;
  affiliateCommissionBps?: number;
  roundingMode?: RoundingMode;
  minCentralContributionAmount?: number;
  affiliateCalculationRule?: 'after_promo_net' | 'before_promo_retail';
}

export interface PricingSimulationResult {
  hppStatus: 'SET' | 'BELUM DIISI';
  hppUnitAmount: number | null;
  retailPriceAmount: number | null;
  effectiveCustomerPriceAfterPromo: number | null;
  hubPriceAmount: number | null;
  hubGrossMarginAmount: number | null;
  hubGrossMarginPct: number | null; // (Retail - HubPrice - HubPromoShare) / EffectiveSellingBase * 100
  hubMarginMeetsTarget: boolean;
  recommendedHubPriceFromRetail: number | null; // Retail * 0.80 (at 20%)
  recommendedRetailPriceFromHub: number | null; // HubPrice / 0.80 (at 20%)
  recommendedMinimumHubPriceForHppAndCommission: number | null;
  centralGrossProfitAmount: number | null; // HubPrice - HPP
  affiliateCommissionAmount: number | null; // 5% of Net Eligible Product Sales (company budget)
  companyPromoCostPerUnit: number;
  hubPromoCostPerUnit: number;
  centralContributionBeforeNonHppCosts: number | null; // Laba Kotor Pusat - Komisi Affiliate - companyPromoCost
  separatedNonHppCostPerUnit: number;
  centralNetContributionAfterAllCosts: number | null;
  financiallyViable: boolean;
  warnings: PricingWarning[];
}

export function resolvePromoCostSplit(
  discountAmount: number,
  burdenBearer: PromoBurdenBearer | string | null | undefined,
  companySharePctRaw?: number | null,
  hubSharePctRaw?: number | null
): { companyBorneDiscount: number; hubBorneDiscount: number; companySharePct: number; hubSharePct: number } {
  const safeDiscount = Math.max(0, Math.round(Number(discountAmount || 0)));
  if (burdenBearer === 'hub') {
    return { companyBorneDiscount: 0, hubBorneDiscount: safeDiscount, companySharePct: 0, hubSharePct: 100 };
  }
  if (burdenBearer === 'shared') {
    const rawComp = companySharePctRaw != null ? Math.round(Number(companySharePctRaw)) : hubSharePctRaw != null ? 100 - Math.round(Number(hubSharePctRaw)) : 50;
    const clampedComp = Math.max(0, Math.min(100, Number.isFinite(rawComp) ? rawComp : 50));
    const clampedHub = 100 - clampedComp;
    const companyBorneDiscount = Math.round((safeDiscount * clampedComp) / 100);
    const hubBorneDiscount = Math.max(0, safeDiscount - companyBorneDiscount);
    return {
      companyBorneDiscount,
      hubBorneDiscount,
      companySharePct: clampedComp,
      hubSharePct: clampedHub,
    };
  }
  return { companyBorneDiscount: safeDiscount, hubBorneDiscount: 0, companySharePct: 100, hubSharePct: 0 };
}

export function simulateCentralPricing(input: PricingSimulationInput): PricingSimulationResult {
  const targetBps = Math.max(
    100,
    Math.min(8000, Math.round(Number(input.hubMarginTargetBps ?? DEFAULT_HUB_MARGIN_TARGET_BPS)))
  );
  const affiliateBps = Math.max(
    0,
    Math.min(5000, Math.round(Number(input.affiliateCommissionBps ?? DEFAULT_AFFILIATE_COMMISSION_BPS)))
  );
  const roundingMode = input.roundingMode ?? 'nearest_100';
  const minCentralContribution = Math.round(Number(input.minCentralContributionAmount ?? 0));

  const hpp =
    input.hppUnitAmount != null && Number.isFinite(input.hppUnitAmount) && input.hppUnitAmount > 0
      ? Math.round(input.hppUnitAmount)
      : null;
  const retail =
    input.retailPriceAmount != null &&
    Number.isFinite(input.retailPriceAmount) &&
    input.retailPriceAmount > 0
      ? Math.round(input.retailPriceAmount)
      : null;
  const hubPrice =
    input.hubPriceAmount != null &&
    Number.isFinite(input.hubPriceAmount) &&
    input.hubPriceAmount > 0
      ? Math.round(input.hubPriceAmount)
      : null;

  const companyOps = Math.max(0, Math.round(Number(input.companyOpsCostPerUnit ?? 0)));
  const hubDist = Math.max(0, Math.round(Number(input.hubDistributionCostPerUnit ?? 0)));
  const taxFee = Math.max(0, Math.round(Number(input.taxAndTransactionFeePerUnit ?? 0)));
  const separatedNonHppCostPerUnit = companyOps + hubDist + taxFee;

  const promoDiscount = Math.max(0, Math.round(Number(input.promoDiscountPerUnit ?? 0)));
  const promoBorneBy: PromoBurdenBearer = input.promoBorneBy ?? 'company';
  const promoSplit = resolvePromoCostSplit(
    promoDiscount,
    promoBorneBy,
    input.companyPromoSharePct,
    input.hubPromoSharePct
  );
  const warnings: PricingWarning[] = [];

  if (hpp == null) {
    warnings.push({
      code: 'HPP_NOT_SET',
      severity: 'critical',
      message: 'HPP BELUM DIISI. Sistem dilarang menerbitkan atau mensimulasikan harga resmi tanpa HPP.',
    });
  }
  if (retail == null) {
    warnings.push({
      code: 'RETAIL_PRICE_NOT_SET',
      severity: 'warning',
      message: 'Harga Jual Resmi pelanggan belum ditetapkan.',
    });
  }
  if (hubPrice == null) {
    warnings.push({
      code: 'HUB_PRICE_NOT_SET',
      severity: 'warning',
      message: 'Harga Pengadaan DGOINKS HUB belum ditetapkan.',
    });
  }

  const targetMarginRatio = targetBps / 10000; // 0.20 for 20%
  const hubMultiplier = Math.max(0.01, 1 - targetMarginRatio); // 0.80 for 20%

  const recommendedHubPriceFromRetail =
    retail != null ? applyPriceRounding(retail * hubMultiplier, roundingMode) : null;
  const recommendedRetailPriceFromHub =
    hubPrice != null ? applyPriceRounding(hubPrice / hubMultiplier, roundingMode) : null;

  let recommendedMinimumHubPriceForHppAndCommission: number | null = null;
  if (hpp != null) {
    const affiliateFactorOnHub =
      affiliateBps > 0 ? affiliateBps / 10000 / hubMultiplier : 0;
    const denom = 1 - affiliateFactorOnHub;
    const rawMinHub = denom > 0.05 ? (hpp + separatedNonHppCostPerUnit + minCentralContribution) / denom : hpp;
    recommendedMinimumHubPriceForHppAndCommission = applyPriceRounding(rawMinHub, roundingMode);
  }

  const effectiveCustomerPriceAfterPromo =
    retail != null ? Math.max(0, retail - promoDiscount) : null;

  let hubGrossMarginAmount: number | null = null;
  let hubGrossMarginPct: number | null = null;
  let hubMarginMeetsTarget = false;

  if (retail != null && hubPrice != null) {
    const hubEffectiveSellingBase = Math.max(0, retail - promoSplit.hubBorneDiscount);
    hubGrossMarginAmount = hubEffectiveSellingBase - hubPrice;
    hubGrossMarginPct =
      hubEffectiveSellingBase > 0
        ? Number(((hubGrossMarginAmount / hubEffectiveSellingBase) * 100).toFixed(2))
        : 0;
    hubMarginMeetsTarget = hubGrossMarginPct >= targetBps / 100;

    if (!hubMarginMeetsTarget) {
      warnings.push({
        code: 'HUB_MARGIN_BELOW_TARGET',
        severity: 'warning',
        message: `Margin Hub saat ini ${hubGrossMarginPct.toFixed(2)}% di bawah target ${(targetBps / 100).toFixed(2)}%.`,
      });
    }
  }

  // Affiliate commission = 5% of net eligible product sales, ALWAYS paid by PT AINK JAYA SEJAHTERA (never deducted from Hub)
  const affiliateBase =
    effectiveCustomerPriceAfterPromo != null
      ? input.affiliateCalculationRule === 'before_promo_retail' && retail != null
        ? retail
        : effectiveCustomerPriceAfterPromo
      : null;

  const affiliateCommissionAmount =
    affiliateBase != null ? Math.round((affiliateBase * affiliateBps) / 10000) : null;

  // Central Gross Profit = Harga Pengadaan Hub - HPP Pusat
  const centralGrossProfitAmount =
    hpp != null && hubPrice != null ? hubPrice - hpp : null;

  const companyPromoCost = promoSplit.companyBorneDiscount;

  // Contribution before & after separated company ops / distribution / tax costs
  const centralContributionBeforeNonHppCosts =
    centralGrossProfitAmount != null && affiliateCommissionAmount != null
      ? centralGrossProfitAmount - affiliateCommissionAmount - companyPromoCost
      : centralGrossProfitAmount != null
        ? centralGrossProfitAmount - companyPromoCost
        : null;

  const centralNetContributionAfterAllCosts =
    centralContributionBeforeNonHppCosts != null
      ? centralContributionBeforeNonHppCosts - separatedNonHppCostPerUnit
      : null;

  if (centralGrossProfitAmount != null && centralGrossProfitAmount < 0) {
    warnings.push({
      code: 'CENTRAL_GROSS_PROFIT_NEGATIVE',
      severity: 'critical',
      message: `Laba Kotor Pusat negatif (Rp${centralGrossProfitAmount.toLocaleString('id-ID')}). Harga Pengadaan Hub lebih rendah dari HPP Pusat.`,
    });
  }

  if (hubPrice != null && hpp != null && hubPrice < hpp) {
    warnings.push({
      code: 'HUB_PRICE_TOO_LOW',
      severity: 'critical',
      message: 'Harga Pengadaan DGOINKS HUB terlalu rendah dan tidak menutup HPP produksi pusat.',
    });
  }

  if (
    centralGrossProfitAmount != null &&
    affiliateCommissionAmount != null &&
    affiliateCommissionAmount > centralGrossProfitAmount
  ) {
    warnings.push({
      code: 'COMMISSION_EXCEEDS_CENTRAL_PROFIT',
      severity: 'critical',
      message: `Komisi Affiliate (Rp${affiliateCommissionAmount.toLocaleString('id-ID')}) melebihi Laba Kotor Pusat (Rp${centralGrossProfitAmount.toLocaleString('id-ID')}).`,
    });
  }

  if (
    centralNetContributionAfterAllCosts != null &&
    centralNetContributionAfterAllCosts < minCentralContribution
  ) {
    warnings.push({
      code: promoDiscount > 0 ? 'PROMO_CREATES_NEGATIVE_CONTRIBUTION' : 'RETAIL_DOES_NOT_COVER_COSTS',
      severity: 'critical',
      message:
        promoDiscount > 0
          ? `Promosi menyebabkan Sisa Kontribusi Pusat menjadi Rp${centralNetContributionAfterAllCosts.toLocaleString('id-ID')} (di bawah batas minimum Rp${minCentralContribution.toLocaleString('id-ID')}).`
          : `Kombinasi harga tidak menutup HPP + biaya operasional/distribusi/pajak + komisi (sisa kontribusi pusat: Rp${centralNetContributionAfterAllCosts.toLocaleString('id-ID')}).`,
    });
  }

  // Always remind if Hub margin looks healthy while Central is negative or unknown
  if (
    hubMarginMeetsTarget &&
    (hpp == null ||
      (centralNetContributionAfterAllCosts != null && centralNetContributionAfterAllCosts <= 0))
  ) {
    warnings.push({
      code: 'HUB_MARGIN_NOT_PROOF_OF_VIABILITY',
      severity: 'warning',
      message:
        'Margin Hub >= 20% TIDAK otomatis menandakan produk layak dijual. Pastikan Laba Kotor Pusat dan Sisa Kontribusi Pusat setelah komisi tetap sehat.',
    });
  }

  const financiallyViable =
    hpp != null &&
    retail != null &&
    hubPrice != null &&
    centralGrossProfitAmount != null &&
    centralGrossProfitAmount > 0 &&
    centralContributionBeforeNonHppCosts != null &&
    centralContributionBeforeNonHppCosts > 0 &&
    centralNetContributionAfterAllCosts != null &&
    centralNetContributionAfterAllCosts >= minCentralContribution &&
    hubMarginMeetsTarget;

  return {
    hppStatus: hpp == null ? 'BELUM DIISI' : 'SET',
    hppUnitAmount: hpp,
    retailPriceAmount: retail,
    effectiveCustomerPriceAfterPromo,
    hubPriceAmount: hubPrice,
    hubGrossMarginAmount,
    hubGrossMarginPct,
    hubMarginMeetsTarget,
    recommendedHubPriceFromRetail,
    recommendedRetailPriceFromHub,
    recommendedMinimumHubPriceForHppAndCommission,
    centralGrossProfitAmount,
    affiliateCommissionAmount,
    companyPromoCostPerUnit: promoSplit.companyBorneDiscount,
    hubPromoCostPerUnit: promoSplit.hubBorneDiscount,
    centralContributionBeforeNonHppCosts,
    separatedNonHppCostPerUnit,
    centralNetContributionAfterAllCosts,
    financiallyViable,
    warnings,
  };
}

export interface PricingEligibilityInput extends PricingSimulationInput {
  hppCompletenessStatus?: HppCompletenessStatus | null;
  sourceType?: ProductSourceType | null;
  unknownCostFields?: string[];
  minCentralContributionAmount?: number;
}

export interface PricingEligibilityCheckItem {
  key: string;
  question: string;
  passed: boolean;
  severity: 'ok' | 'warning' | 'critical';
  detail: string;
}

export interface PricingEligibilityResult {
  status: PricingEligibilityStatus;
  summaryLabel: string;
  canPublishDirectly: boolean;
  hppCompletenessStatus: HppCompletenessStatus;
  hubMarginAmount: number | null;
  hubMarginPct: number | null;
  contributionBeforeCommission: number | null;
  affiliateCommissionAmount: number | null;
  contributionAfterCommission: number | null;
  netContributionAfterAllCosts: number | null;
  checks: PricingEligibilityCheckItem[];
  simulation: PricingSimulationResult;
}

export function evaluatePricingEligibility(
  input: PricingEligibilityInput
): PricingEligibilityResult {
  const sim = simulateCentralPricing(input);
  const targetMarginPct = Number(
    ((input.hubMarginTargetBps ?? DEFAULT_HUB_MARGIN_TARGET_BPS) / 100).toFixed(2)
  );
  const minContribution = Math.round(Number(input.minCentralContributionAmount ?? 0));
  const completeness: HppCompletenessStatus =
    input.hppCompletenessStatus ??
    (sim.hppUnitAmount != null && sim.hppUnitAmount > 0 ? 'VERIFIED' : 'BELUM_DIISI');
  const unknownCount = input.unknownCostFields?.length ?? 0;

  const hasHpp = sim.hppUnitAmount != null && sim.hppUnitAmount > 0 && completeness !== 'BELUM_DIISI';
  const hasBothPrices =
    sim.retailPriceAmount != null &&
    sim.retailPriceAmount > 0 &&
    sim.hubPriceAmount != null &&
    sim.hubPriceAmount > 0;
  const hubPositiveMargin = (sim.hubGrossMarginPct ?? 0) > 0;
  const centralGrossPositive = (sim.centralGrossProfitAmount ?? -1) > 0;
  const coversAffiliate = (sim.centralContributionBeforeNonHppCosts ?? -1) > 0;
  const netContrib = sim.centralNetContributionAfterAllCosts ?? null;
  const netContribOk = netContrib != null && netContrib >= minContribution && netContrib > 0;

  const promoDiscount = Math.max(0, Math.round(Number(input.promoDiscountPerUnit ?? 0)));
  const promoBurden = input.promoBorneBy ?? 'company';
  const promoHealthy =
    promoDiscount === 0 ||
    (netContribOk && (promoBurden === 'company' ? coversAffiliate : hubPositiveMargin));

  const checks: PricingEligibilityCheckItem[] = [
    {
      key: 'hpp_filled',
      question: '1. Apakah HPP atau modal beli sudah diisi?',
      passed: hasHpp,
      severity: hasHpp ? 'ok' : 'critical',
      detail: hasHpp
        ? `HPP tercatat Rp ${sim.hppUnitAmount!.toLocaleString('id-ID')}/unit.`
        : 'HPP belum diisi. Produk tidak layak diterbitkan sebelum modal/HPP dicatat.',
    },
    {
      key: 'hpp_freshness',
      question: '2. Apakah HPP terverifikasi atau masih sementara/perlu pembaruan?',
      passed: completeness === 'VERIFIED' && unknownCount === 0,
      severity:
        !hasHpp
          ? 'critical'
          : completeness === 'VERIFIED' && unknownCount === 0
            ? 'ok'
            : 'warning',
      detail:
        completeness === 'VERIFIED' && unknownCount === 0
          ? 'HPP Terverifikasi dan komponen biaya lengkap.'
          : completeness === 'NEEDS_UPDATE'
            ? 'HPP ditandai perlu pembaruan agar tetap akurat.'
            : unknownCount > 0
              ? `HPP Sementara: ${unknownCount} komponen biaya tambahan belum tersedia.`
              : 'Berstatus HPP Sementara.',
    },
    {
      key: 'hub_margin_target',
      question: `3. Apakah Harga Pengadaan HUB memberi margin minimal ${targetMarginPct}%?`,
      passed: hasBothPrices && sim.hubMarginMeetsTarget,
      severity:
        !hasBothPrices || !hubPositiveMargin
          ? 'critical'
          : sim.hubMarginMeetsTarget
            ? 'ok'
            : 'warning',
      detail:
        sim.hubGrossMarginPct != null
          ? sim.hubMarginMeetsTarget
            ? `Margin HUB ${sim.hubGrossMarginPct}% (Rp ${(sim.hubGrossMarginAmount ?? 0).toLocaleString('id-ID')}) memenuhi target.`
            : `Margin HUB ${sim.hubGrossMarginPct}% di bawah target ${targetMarginPct}%.`
          : 'Harga Jual Resmi atau Harga HUB belum lengkap.',
    },
    {
      key: 'commission_coverage',
      question: '4. Apakah laba perusahaan menutup Komisi Affiliate 5% (anggaran pusat)?',
      passed: hasHpp && hasBothPrices && centralGrossPositive && coversAffiliate,
      severity:
        hasHpp && hasBothPrices && centralGrossPositive && coversAffiliate ? 'ok' : 'critical',
      detail:
        sim.centralGrossProfitAmount != null && sim.affiliateCommissionAmount != null
          ? coversAffiliate
            ? `Laba Kotor Pusat Rp ${sim.centralGrossProfitAmount.toLocaleString('id-ID')} menutup komisi Rp ${sim.affiliateCommissionAmount.toLocaleString('id-ID')}.`
            : `Laba Kotor Pusat Rp ${sim.centralGrossProfitAmount.toLocaleString('id-ID')} tidak cukup menutup komisi Rp ${sim.affiliateCommissionAmount.toLocaleString('id-ID')}.`
          : 'Memerlukan HPP, Harga HUB, dan Harga Jual Resmi.',
    },
    {
      key: 'promo_sustainability',
      question: '5. Apakah harga tetap layak saat promo atau diskon diterapkan?',
      passed: promoHealthy,
      severity: promoHealthy ? 'ok' : 'critical',
      detail:
        promoDiscount === 0
          ? 'Simulasi tanpa diskon tambahan — margin reguler aman.'
          : promoHealthy
            ? `Diskon Rp ${promoDiscount.toLocaleString('id-ID')} tetap menghasilkan kontribusi positif.`
            : `Diskon Rp ${promoDiscount.toLocaleString('id-ID')} membuat margin/kontribusi turun di bawah batas layak.`,
    },
    {
      key: 'promo_burden',
      question: '6. Siapa penanggung biaya diskon (PT AINK, DGOINKS HUB, atau Skema bersama)?',
      passed: promoDiscount === 0 || promoHealthy,
      severity: promoDiscount === 0 ? 'ok' : promoHealthy ? 'ok' : 'warning',
      detail:
        promoDiscount === 0
          ? 'Tidak ada beban promo aktif pada simulasi ini.'
          : promoBurden === 'company'
            ? `Ditanggung PT AINK JAYA SEJAHTERA (mengurangi kontribusi pusat Rp ${promoDiscount.toLocaleString('id-ID')}).`
            : promoBurden === 'shared'
              ? `Skema bersama (PT AINK Rp ${sim.companyPromoCostPerUnit.toLocaleString('id-ID')} · DGOINKS HUB Rp ${sim.hubPromoCostPerUnit.toLocaleString('id-ID')}).`
              : `Ditanggung DGOINKS HUB (margin bersih HUB tersisa ${sim.hubGrossMarginPct ?? 0}%).`,
    },
    {
      key: 'net_central_contribution',
      question: '7. Apakah Kontribusi Bersih Perusahaan tetap positif?',
      passed: netContribOk,
      severity: netContribOk ? 'ok' : 'critical',
      detail:
        netContrib != null
          ? netContribOk
            ? `Kontribusi bersih Rp ${netContrib.toLocaleString('id-ID')}/unit positif dan sehat.`
            : `Kontribusi bersih Rp ${netContrib.toLocaleString('id-ID')}/unit belum positif (di bawah batas minimum Rp ${minContribution.toLocaleString('id-ID')}).`
          : 'Belum dapat dihitung karena data HPP/harga belum lengkap.',
    },
  ];

  let status: PricingEligibilityStatus = 'LAYAK';
  if (
    !hasHpp ||
    !hasBothPrices ||
    !hubPositiveMargin ||
    !centralGrossPositive ||
    !coversAffiliate ||
    !netContribOk
  ) {
    status = 'TIDAK_LAYAK';
  } else if (
    completeness === 'PROVISIONAL' ||
    completeness === 'NEEDS_UPDATE' ||
    unknownCount > 0 ||
    !sim.hubMarginMeetsTarget
  ) {
    status = 'PERLU_TINJAUAN';
  }

  const summaryLabel =
    status === 'LAYAK'
      ? `Harga Layak! Margin HUB: ${sim.hubGrossMarginPct ?? 0}%`
      : status === 'PERLU_TINJAUAN'
        ? completeness === 'PROVISIONAL'
          ? 'Perlu Tinjauan (HPP Sementara)'
          : `Perlu Tinjauan (Margin HUB ${sim.hubGrossMarginPct ?? 0}%)`
        : 'Tidak Layak Diterbitkan';

  return {
    status,
    summaryLabel,
    canPublishDirectly: status !== 'TIDAK_LAYAK',
    hppCompletenessStatus: completeness,
    hubMarginAmount: sim.hubGrossMarginAmount,
    hubMarginPct: sim.hubGrossMarginPct,
    contributionBeforeCommission: sim.centralGrossProfitAmount,
    affiliateCommissionAmount: sim.affiliateCommissionAmount,
    contributionAfterCommission: sim.centralContributionBeforeNonHppCosts,
    netContributionAfterAllCosts: sim.centralNetContributionAfterAllCosts,
    checks,
    simulation: sim,
  };
}

export interface PriceRecordCandidate {
  id?: string;
  productId: string;
  variantId: string | null;
  priceType: string;
  amount: number;
  currency: string;
  minQty: number;
  isActive: boolean;
  validFrom?: string | null;
  validUntil?: string | null;
  regionCode?: string | null;
}

export function isPriceRowCurrentlyEffective(
  row: { isActive: boolean; validFrom?: string | null; validUntil?: string | null },
  atIso: string
): boolean {
  if (!row.isActive) return false;
  const nowMs = Date.parse(atIso);
  if (row.validFrom) {
    const startMs = Date.parse(row.validFrom);
    if (Number.isFinite(startMs) && Number.isFinite(nowMs) && nowMs < startMs) {
      return false;
    }
  }
  if (row.validUntil) {
    const endMs = Date.parse(row.validUntil);
    if (Number.isFinite(endMs) && Number.isFinite(nowMs) && nowMs > endMs) {
      return false;
    }
  }
  return true;
}

export function resolveScheduledEffectiveTierPrice(params: {
  priceRows: PriceRecordCandidate[];
  fallbackBasePrice: number | null;
  productId: string;
  variantId?: string | null;
  priceType: string;
  quantity?: number;
  atIso?: string;
  regionCode?: string | null;
  regionalPricingEnabled?: boolean;
}): { amount: number | null; source: 'scheduled_tier' | 'regional_override' | 'base_fallback' } {
  const atIso = params.atIso ?? new Date().toISOString();
  const qty = Math.max(1, Math.floor(Number(params.quantity ?? 1)));
  const activeRows = params.priceRows.filter(
    (r) =>
      r.productId === params.productId &&
      r.priceType === params.priceType &&
      r.amount > 0 &&
      r.minQty <= qty &&
      isPriceRowCurrentlyEffective(r, atIso)
  );

  // Sort most recent validFrom first, then highest minQty, then exact variant match
  const sortCandidates = (rows: PriceRecordCandidate[]) =>
    [...rows].sort((a, b) => {
      if (b.minQty !== a.minQty) return b.minQty - a.minQty;
      const aFrom = a.validFrom ? Date.parse(a.validFrom) : 0;
      const bFrom = b.validFrom ? Date.parse(b.validFrom) : 0;
      return (Number.isFinite(bFrom) ? bFrom : 0) - (Number.isFinite(aFrom) ? aFrom : 0);
    });

  if (params.regionalPricingEnabled && params.regionCode) {
    const regionalExact = sortCandidates(
      activeRows.filter(
        (r) =>
          r.regionCode?.toLowerCase() === params.regionCode?.toLowerCase() &&
          (params.variantId ? r.variantId === params.variantId : r.variantId === null)
      )
    );
    if (regionalExact.length > 0) {
      return { amount: regionalExact[0].amount, source: 'regional_override' };
    }
  }

  const standardRows = activeRows.filter((r) => !r.regionCode);
  if (params.variantId) {
    const exactVar = sortCandidates(standardRows.filter((r) => r.variantId === params.variantId));
    if (exactVar.length > 0) {
      return { amount: exactVar[0].amount, source: 'scheduled_tier' };
    }
  }

  const baseMatches = sortCandidates(standardRows.filter((r) => r.variantId === null));
  if (baseMatches.length > 0) {
    return { amount: baseMatches[0].amount, source: 'scheduled_tier' };
  }

  if (params.priceType === 'retail' && params.fallbackBasePrice != null && params.fallbackBasePrice > 0) {
    return { amount: params.fallbackBasePrice, source: 'base_fallback' };
  }
  return { amount: null, source: 'base_fallback' };
}

export interface PromotionRuleSpec {
  id: string;
  code: string | null;
  name: string;
  promoType: 'percentage' | 'fixed' | 'period_special' | 'bundle';
  discountValue: number;
  maxDiscountAmount?: number | null;
  minPurchaseAmount?: number;
  scopeType: 'all' | 'category' | 'product';
  targetCategoryId?: string | null;
  targetProductId?: string | null;
  channelScope: 'all' | 'website' | 'hub_pos';
  startsAt?: string | null;
  endsAt?: string | null;
  maxQuota?: number | null;
  usedQuota?: number;
  perUserLimit?: number | null;
  burdenBearer: PromoBurdenBearer;
  companySharePct?: number | null;
  hubSharePct?: number | null;
  status: string;
  allowBelowMinMarginOverride?: boolean;
  overrideReason?: string | null;
}

export function validatePromotionMarginGuard(params: {
  promoType: 'percentage' | 'fixed' | 'period_special' | 'bundle';
  discountValue: number;
  maxDiscountAmount?: number | null;
  sampleItems: Array<{
    productId: string;
    productName: string;
    hppUnitAmount: number | null;
    retailPriceAmount: number | null;
    hubPriceAmount: number | null;
    companyOpsCostPerUnit?: number;
    hubDistributionCostPerUnit?: number;
    taxAndTransactionFeePerUnit?: number;
  }>;
  burdenBearer: PromoBurdenBearer;
  companySharePct?: number | null;
  hubSharePct?: number | null;
  policy: CentralPricingPolicy;
  allowOverride?: boolean;
  overrideReason?: string | null;
  isSuperAdmin?: boolean;
}): { valid: boolean; reason?: string; simulatedWorstContribution: number | null; simulatedItemsCount: number } {
  if (params.sampleItems.length === 0) {
    return {
      valid: false,
      reason: 'Minimal satu produk target dengan harga & HPP terverifikasi diperlukan untuk simulasi promo.',
      simulatedWorstContribution: null,
      simulatedItemsCount: 0,
    };
  }

  let worstContribution: number | null = null;
  for (const item of params.sampleItems) {
    if (item.hppUnitAmount == null || item.hppUnitAmount <= 0) {
      return {
        valid: false,
        reason: `Produk "${item.productName}" belum memiliki HPP (BELUM DIISI). Promo tidak boleh diterbitkan tanpa HPP.`,
        simulatedWorstContribution: null,
        simulatedItemsCount: 0,
      };
    }
    if (item.retailPriceAmount == null || item.retailPriceAmount <= 0 || item.hubPriceAmount == null || item.hubPriceAmount <= 0) {
      return {
        valid: false,
        reason: `Produk "${item.productName}" belum memiliki Harga Jual Resmi dan Harga Pengadaan Hub yang lengkap.`,
        simulatedWorstContribution: null,
        simulatedItemsCount: 0,
      };
    }

    let disc =
      params.promoType === 'percentage'
        ? Math.round((item.retailPriceAmount * Math.max(0, params.discountValue)) / 100)
        : Math.max(0, Math.round(params.discountValue));
    if (params.maxDiscountAmount != null && params.maxDiscountAmount > 0) {
      disc = Math.min(disc, params.maxDiscountAmount);
    }
    disc = Math.min(item.retailPriceAmount, disc);

    const sim = simulateCentralPricing({
      hppUnitAmount: item.hppUnitAmount,
      retailPriceAmount: item.retailPriceAmount,
      hubPriceAmount: item.hubPriceAmount,
      companyOpsCostPerUnit: item.companyOpsCostPerUnit,
      hubDistributionCostPerUnit: item.hubDistributionCostPerUnit,
      taxAndTransactionFeePerUnit: item.taxAndTransactionFeePerUnit,
      promoDiscountPerUnit: disc,
      promoBorneBy: params.burdenBearer,
      companyPromoSharePct: params.companySharePct ?? undefined,
      hubPromoSharePct: params.hubSharePct ?? undefined,
      hubMarginTargetBps: params.policy.defaultHubMarginTargetBps,
      affiliateCommissionBps: params.policy.defaultAffiliateCommissionBps,
      roundingMode: params.policy.roundingMode,
      minCentralContributionAmount: params.policy.minCentralContributionAmount,
      affiliateCalculationRule: params.policy.promoAffiliateCalculationRule,
    });

    const contrib = sim.centralNetContributionAfterAllCosts ?? -999999999;
    if (worstContribution == null || contrib < worstContribution) {
      worstContribution = contrib;
    }

    if (contrib < params.policy.minCentralContributionAmount || (sim.hubGrossMarginPct ?? 0) <= 0) {
      const canOverride =
        Boolean(params.isSuperAdmin) &&
        Boolean(params.allowOverride) &&
        Boolean(params.overrideReason && params.overrideReason.trim().length >= 5);
      if (!canOverride) {
        return {
          valid: false,
          reason: `Promo ditolak oleh batas margin minimum: pada produk "${item.productName}", sisa kontribusi pusat menjadi Rp${contrib.toLocaleString('id-ID')} (batas minimum Rp${params.policy.minCentralContributionAmount.toLocaleString('id-ID')}) atau margin Hub <= 0%. Hanya Super Admin dengan alasan tertulis yang dapat melakukan override.`,
          simulatedWorstContribution: worstContribution,
          simulatedItemsCount: params.sampleItems.length,
        };
      }
    }
  }

  return {
    valid: true,
    simulatedWorstContribution: worstContribution,
    simulatedItemsCount: params.sampleItems.length,
  };
}

export function evaluatePromotionForOrderLines(params: {
  promotions: PromotionRuleSpec[];
  promoCode?: string | null;
  channel: 'website' | 'hub_pos';
  subtotalAmount: number;
  lines: Array<{
    productId: string;
    categoryId: string | null;
    lineTotalAmount: number;
  }>;
  atIso?: string;
}): {
  valid: boolean;
  appliedPromo: PromotionRuleSpec | null;
  discountAmount: number;
  companyBorneDiscount: number;
  hubBorneDiscount: number;
  reason?: string;
} {
  const atIso = params.atIso ?? new Date().toISOString();
  const code = params.promoCode ? params.promoCode.trim().toUpperCase() : null;

  const isPromoActiveAtTime = (p: PromotionRuleSpec) => {
    if (p.status !== 'active') return false;
    if (p.channelScope !== 'all' && p.channelScope !== params.channel) return false;
    if (p.maxQuota != null && p.maxQuota > 0 && (p.usedQuota ?? 0) >= p.maxQuota) return false;
    if (p.startsAt) {
      const s = Date.parse(p.startsAt);
      if (Number.isFinite(s) && Date.parse(atIso) < s) return false;
    }
    if (p.endsAt) {
      const e = Date.parse(p.endsAt);
      if (Number.isFinite(e) && Date.parse(atIso) > e) return false;
    }
    return true;
  };

  let candidate: PromotionRuleSpec | null = null;
  if (code) {
    const matched = params.promotions.find((p) => (p.code ?? '').toUpperCase() === code);
    if (!matched) {
      return {
        valid: false,
        appliedPromo: null,
        discountAmount: 0,
        companyBorneDiscount: 0,
        hubBorneDiscount: 0,
        reason: `Kode promo "${code}" tidak ditemukan.`,
      };
    }
    if (!isPromoActiveAtTime(matched)) {
      return {
        valid: false,
        appliedPromo: null,
        discountAmount: 0,
        companyBorneDiscount: 0,
        hubBorneDiscount: 0,
        reason: `Kode promo "${code}" tidak aktif, kuota habis, atau di luar periode berlaku.`,
      };
    }
    candidate = matched;
  } else {
    // Auto-apply campaign (code is null/empty)
    const autoPromos = params.promotions.filter((p) => !p.code && isPromoActiveAtTime(p));
    candidate = autoPromos[0] ?? null;
  }

  if (!candidate) {
    return {
      valid: true,
      appliedPromo: null,
      discountAmount: 0,
      companyBorneDiscount: 0,
      hubBorneDiscount: 0,
    };
  }

  const minPurchase = Math.max(0, Number(candidate.minPurchaseAmount ?? 0));
  if (params.subtotalAmount < minPurchase) {
    if (code) {
      return {
        valid: false,
        appliedPromo: null,
        discountAmount: 0,
        companyBorneDiscount: 0,
        hubBorneDiscount: 0,
        reason: `Minimal belanja Rp${minPurchase.toLocaleString('id-ID')} diperlukan untuk promo "${code}".`,
      };
    }
    return {
      valid: true,
      appliedPromo: null,
      discountAmount: 0,
      companyBorneDiscount: 0,
      hubBorneDiscount: 0,
    };
  }

  const eligibleScopeTotal = params.lines.reduce((sum, l) => {
    if (candidate!.scopeType === 'all') return sum + l.lineTotalAmount;
    if (candidate!.scopeType === 'category' && l.categoryId === candidate!.targetCategoryId) {
      return sum + l.lineTotalAmount;
    }
    if (candidate!.scopeType === 'product' && l.productId === candidate!.targetProductId) {
      return sum + l.lineTotalAmount;
    }
    return sum;
  }, 0);

  if (eligibleScopeTotal <= 0) {
    if (code) {
      return {
        valid: false,
        appliedPromo: null,
        discountAmount: 0,
        companyBorneDiscount: 0,
        hubBorneDiscount: 0,
        reason: `Promo "${code}" tidak berlaku untuk produk di keranjang.`,
      };
    }
    return {
      valid: true,
      appliedPromo: null,
      discountAmount: 0,
      companyBorneDiscount: 0,
      hubBorneDiscount: 0,
    };
  }

  let discountAmount = 0;
  if (candidate.promoType === 'percentage') {
    discountAmount = Math.round((eligibleScopeTotal * Math.max(0, candidate.discountValue)) / 100);
  } else {
    discountAmount = Math.max(0, Math.round(candidate.discountValue));
  }
  if (candidate.maxDiscountAmount != null && candidate.maxDiscountAmount > 0) {
    discountAmount = Math.min(discountAmount, candidate.maxDiscountAmount);
  }
  discountAmount = Math.min(eligibleScopeTotal, discountAmount);

  const split = resolvePromoCostSplit(
    discountAmount,
    candidate.burdenBearer,
    candidate.companySharePct,
    candidate.hubSharePct
  );

  return {
    valid: true,
    appliedPromo: candidate,
    discountAmount,
    companyBorneDiscount: split.companyBorneDiscount,
    hubBorneDiscount: split.hubBorneDiscount,
  };
}

export interface MultiScenarioPricingRow {
  scenarioKey: 'normal' | 'affiliate' | 'promo_company' | 'promo_hub' | 'promo_shared';
  scenarioLabel: string;
  customerPaidPrice: number | null;
  hubMarginAmount: number | null;
  hubMarginPct: number | null;
  affiliateCommissionAmount: number;
  companyPromoCost: number;
  hubPromoCost: number;
  centralNetContribution: number | null;
  viable: boolean;
}

export function simulateMultiScenarioPricing(params: {
  hppUnitAmount: number | null;
  retailPriceAmount: number | null;
  hubPriceAmount: number | null;
  promoDiscountPerUnit?: number;
  companyOpsCostPerUnit?: number;
  hubDistributionCostPerUnit?: number;
  taxAndTransactionFeePerUnit?: number;
  affiliateCommissionBps?: number;
  hubMarginTargetBps?: number;
  minCentralContributionAmount?: number;
}): MultiScenarioPricingRow[] {
  const promo = Math.max(0, Math.round(Number(params.promoDiscountPerUnit ?? 0)));
  const scenarios: Array<{
    key: MultiScenarioPricingRow['scenarioKey'];
    label: string;
    affBps: number;
    disc: number;
    bearer: PromoBurdenBearer;
    compPct?: number;
    hubPct?: number;
  }> = [
    { key: 'normal', label: 'Normal (Tanpa Affiliate & Promo)', affBps: 0, disc: 0, bearer: 'company' },
    {
      key: 'affiliate',
      label: 'Penjualan via Affiliate (5% Beban PT AINK)',
      affBps: params.affiliateCommissionBps ?? DEFAULT_AFFILIATE_COMMISSION_BPS,
      disc: 0,
      bearer: 'company',
    },
    {
      key: 'promo_company',
      label: 'Promo Ditanggung PT AINK + Affiliate',
      affBps: params.affiliateCommissionBps ?? DEFAULT_AFFILIATE_COMMISSION_BPS,
      disc: promo,
      bearer: 'company',
    },
    {
      key: 'promo_hub',
      label: 'Promo Ditanggung DGOINKS HUB + Affiliate',
      affBps: params.affiliateCommissionBps ?? DEFAULT_AFFILIATE_COMMISSION_BPS,
      disc: promo,
      bearer: 'hub',
    },
    {
      key: 'promo_shared',
      label: 'Promo Skema Bersama (50/50) + Affiliate',
      affBps: params.affiliateCommissionBps ?? DEFAULT_AFFILIATE_COMMISSION_BPS,
      disc: promo,
      bearer: 'shared',
      compPct: 50,
      hubPct: 50,
    },
  ];

  return scenarios.map((sc) => {
    const sim = simulateCentralPricing({
      hppUnitAmount: params.hppUnitAmount,
      retailPriceAmount: params.retailPriceAmount,
      hubPriceAmount: params.hubPriceAmount,
      companyOpsCostPerUnit: params.companyOpsCostPerUnit,
      hubDistributionCostPerUnit: params.hubDistributionCostPerUnit,
      taxAndTransactionFeePerUnit: params.taxAndTransactionFeePerUnit,
      promoDiscountPerUnit: sc.disc,
      promoBorneBy: sc.bearer,
      companyPromoSharePct: sc.compPct,
      hubPromoSharePct: sc.hubPct,
      hubMarginTargetBps: params.hubMarginTargetBps,
      affiliateCommissionBps: sc.affBps,
      minCentralContributionAmount: params.minCentralContributionAmount,
    });
    return {
      scenarioKey: sc.key,
      scenarioLabel: sc.label,
      customerPaidPrice: sim.effectiveCustomerPriceAfterPromo,
      hubMarginAmount: sim.hubGrossMarginAmount,
      hubMarginPct: sim.hubGrossMarginPct,
      affiliateCommissionAmount: sc.affBps > 0 ? sim.affiliateCommissionAmount ?? 0 : 0,
      companyPromoCost: sim.companyPromoCostPerUnit,
      hubPromoCost: sim.hubPromoCostPerUnit,
      centralNetContribution: sim.centralNetContributionAfterAllCosts,
      viable: sim.financiallyViable,
    };
  });
}

export const PROPOSAL_TRANSITIONS: Record<PriceProposalStatus, PriceProposalStatus[]> = {
  DRAFT: ['PENDING_FINANCE_REVIEW', 'PENDING_SUPER_ADMIN_APPROVAL'],
  PENDING_FINANCE_REVIEW: ['PENDING_SUPER_ADMIN_APPROVAL', 'REVISION_REQUIRED', 'REJECTED'],
  PENDING_SUPER_ADMIN_APPROVAL: ['APPROVED', 'REVISION_REQUIRED', 'REJECTED'],
  REVISION_REQUIRED: ['PENDING_FINANCE_REVIEW', 'PENDING_SUPER_ADMIN_APPROVAL'],
  APPROVED: ['SCHEDULED', 'APPLIED'],
  SCHEDULED: ['APPLIED'],
  REJECTED: [],
  APPLIED: [],
};

export function canTransitionPriceProposal(
  from: PriceProposalStatus,
  to: PriceProposalStatus
): boolean {
  return (PROPOSAL_TRANSITIONS[from] ?? []).includes(to);
}
