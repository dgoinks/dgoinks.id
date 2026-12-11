export const DEFAULT_HUB_MARGIN_TARGET_BPS = 2000; // 20.00%
export const DEFAULT_AFFILIATE_COMMISSION_BPS = 500; // 5.00%

export const ROUNDING_MODES = ['none', 'nearest_100', 'nearest_500', 'nearest_1000'] as const;
export type RoundingMode = (typeof ROUNDING_MODES)[number];

export const PRICING_SUBMENUS = [
  'pricing_master',
  'pricing_categories',
  'pricing_hpp',
  'pricing_calculator',
  'pricing_hub',
  'pricing_retail',
  'pricing_promos',
  'pricing_bundles',
  'pricing_margins',
  'pricing_history',
  'pricing_approvals',
  'pricing_policy',
] as const;
export type PricingSubmenuId = (typeof PRICING_SUBMENUS)[number];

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
  promoBorneBy?: 'company' | 'hub';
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
  hubGrossMarginPct: number | null; // (Retail - HubPrice) / Retail * 100
  hubMarginMeetsTarget: boolean;
  recommendedHubPriceFromRetail: number | null; // Retail * 0.80 (at 20%)
  recommendedRetailPriceFromHub: number | null; // HubPrice / 0.80 (at 20%)
  recommendedMinimumHubPriceForHppAndCommission: number | null;
  centralGrossProfitAmount: number | null; // HubPrice - HPP
  affiliateCommissionAmount: number | null; // 5% of Net Eligible Product Sales (company budget)
  centralContributionBeforeNonHppCosts: number | null; // Laba Kotor Pusat - Komisi Affiliate - companyPromo
  separatedNonHppCostPerUnit: number;
  centralNetContributionAfterAllCosts: number | null;
  financiallyViable: boolean;
  warnings: PricingWarning[];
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
  const promoBorneBy = input.promoBorneBy ?? 'company';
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

  // Minimum Hub price needed to cover HPP + non-HPP company costs + 5% Affiliate commission on implied retail
  // Where Retail = Hub / (1 - targetMargin), Commission = Retail * commRate = Hub * (commRate / (1 - targetMargin))
  // To avoid Hub - HPP - nonHpp - comm < 0: Hub * (1 - commRate/(1-targetMargin)) >= HPP + nonHpp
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

  // Hub Gross Margin calculation:
  // If promo is borne by Company, Hub still receives retail - hubPrice (subsidized by company).
  // If promo is borne by Hub, Hub effective selling revenue reduces by promoDiscount.
  let hubGrossMarginAmount: number | null = null;
  let hubGrossMarginPct: number | null = null;
  let hubMarginMeetsTarget = false;

  if (retail != null && hubPrice != null) {
    const hubEffectiveSellingBase =
      promoBorneBy === 'hub' && effectiveCustomerPriceAfterPromo != null
        ? effectiveCustomerPriceAfterPromo
        : retail;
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

  const companyPromoCost = promoBorneBy === 'company' ? promoDiscount : 0;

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
    centralContributionBeforeNonHppCosts,
    separatedNonHppCostPerUnit,
    centralNetContributionAfterAllCosts,
    financiallyViable,
    warnings,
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
  burdenBearer: 'company' | 'hub';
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
  burdenBearer: 'company' | 'hub';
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

  return {
    valid: true,
    appliedPromo: candidate,
    discountAmount,
    companyBorneDiscount: candidate.burdenBearer === 'company' ? discountAmount : 0,
    hubBorneDiscount: candidate.burdenBearer === 'hub' ? discountAmount : 0,
  };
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
