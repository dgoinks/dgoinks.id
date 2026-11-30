export const FULFILLMENT_SOURCE_TYPES = [
  'reseller_own_stock',
  'dropship_hub',
  'dropship_central',
] as const;
export type FulfillmentSourceType = (typeof FULFILLMENT_SOURCE_TYPES)[number];

export const RESELLER_STOCK_PO_STATUSES = [
  'pending_payment',
  'payment_pending_verification',
  'paid_verified',
  'dispatched',
  'received',
  'cancelled',
] as const;
export type ResellerStockPoStatus = (typeof RESELLER_STOCK_PO_STATUSES)[number];

export const STOCK_OWNER_TYPES = [
  'company',
  'distributor',
  'dgoinks_hub',
  'reseller',
] as const;
export type StockOwnerType = (typeof STOCK_OWNER_TYPES)[number];

export interface ResellerPricingRuleInput {
  companyBasePrice: number | null;
  resellerSpecialPrice: number | null;
  recommendedRetailPrice: number | null;
  minSellingPrice: number | null;
  maxSellingPrice: number | null;
  isActive?: boolean;
}

export interface ResellerPricingRuleRecord extends ResellerPricingRuleInput {
  id: string;
  productId: string;
  variantId: string | null;
  variantKey: string;
  currency: string;
  isActive: boolean;
  updatedAt: string;
}

function isNonNegativeIntOrNull(val: number | null | undefined): boolean {
  if (val === null || val === undefined) return true;
  return Number.isInteger(val) && val >= 0;
}

/**
 * Validates admin-configured 3-tier reseller pricing policy without fabricating prices.
 */
export function validateResellerPricingRuleInput(input: ResellerPricingRuleInput): {
  valid: boolean;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};

  if (!isNonNegativeIntOrNull(input.companyBasePrice)) {
    errors.companyBasePrice = 'Harga dasar perusahaan harus bilangan bulat >= 0.';
  }
  if (!isNonNegativeIntOrNull(input.resellerSpecialPrice)) {
    errors.resellerSpecialPrice = 'Harga khusus reseller harus bilangan bulat >= 0.';
  }
  if (!isNonNegativeIntOrNull(input.recommendedRetailPrice)) {
    errors.recommendedRetailPrice = 'Harga jual rekomendasi harus bilangan bulat >= 0.';
  }
  if (!isNonNegativeIntOrNull(input.minSellingPrice)) {
    errors.minSellingPrice = 'Batas minimum harga jual harus bilangan bulat >= 0.';
  }
  if (!isNonNegativeIntOrNull(input.maxSellingPrice)) {
    errors.maxSellingPrice = 'Batas maksimum harga jual harus bilangan bulat >= 0.';
  }

  if (
    input.minSellingPrice != null &&
    input.maxSellingPrice != null &&
    input.minSellingPrice > input.maxSellingPrice
  ) {
    errors.minSellingPrice =
      'Batas minimum harga jual tidak boleh lebih besar dari batas maksimum.';
  }

  if (input.recommendedRetailPrice != null) {
    if (
      input.minSellingPrice != null &&
      input.recommendedRetailPrice < input.minSellingPrice
    ) {
      errors.recommendedRetailPrice =
        'Harga jual rekomendasi tidak boleh di bawah batas minimum.';
    }
    if (
      input.maxSellingPrice != null &&
      input.recommendedRetailPrice > input.maxSellingPrice
    ) {
      errors.recommendedRetailPrice =
        'Harga jual rekomendasi tidak boleh melebihi batas maksimum.';
    }
  }

  if (input.isActive !== false) {
    if (input.resellerSpecialPrice == null || input.resellerSpecialPrice <= 0) {
      errors.resellerSpecialPrice =
        'Harga khusus reseller wajib diisi (> 0) saat kebijakan aktif.';
    }
    if (input.minSellingPrice == null || input.minSellingPrice <= 0) {
      errors.minSellingPrice =
        'Batas minimum harga jual wajib diisi (> 0) saat kebijakan aktif.';
    }
    if (input.maxSellingPrice == null || input.maxSellingPrice <= 0) {
      errors.maxSellingPrice =
        'Batas maksimum harga jual wajib diisi (> 0) saat kebijakan aktif.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Server-side enforcement of Controlled Retail Price bounds.
 * Resellers may NEVER sell outside [minSellingPrice, maxSellingPrice].
 */
export function validateResellerSellingPrice(params: {
  rule: ResellerPricingRuleInput | null;
  actualSellingPrice: number | null | undefined;
  productName?: string;
}): {
  valid: boolean;
  reason?: string;
  normalizedPrice: number;
  resellerSpecialPrice: number;
  companyBasePrice: number | null;
} {
  const { rule, actualSellingPrice, productName } = params;
  const label = productName ? `"${productName}"` : 'produk ini';

  if (!rule || rule.isActive === false) {
    return {
      valid: false,
      reason: `Kebijakan harga reseller untuk ${label} belum diaktifkan oleh administrator.`,
      normalizedPrice: 0,
      resellerSpecialPrice: 0,
      companyBasePrice: null,
    };
  }

  if (
    rule.resellerSpecialPrice == null ||
    rule.resellerSpecialPrice <= 0 ||
    rule.minSellingPrice == null ||
    rule.maxSellingPrice == null
  ) {
    return {
      valid: false,
      reason: `Harga khusus reseller atau batas harga jual ${label} belum lengkap dikonfigurasi oleh administrator.`,
      normalizedPrice: 0,
      resellerSpecialPrice: 0,
      companyBasePrice: rule.companyBasePrice ?? null,
    };
  }

  const candidate =
    actualSellingPrice == null
      ? rule.recommendedRetailPrice ?? rule.minSellingPrice
      : Number(actualSellingPrice);

  if (!Number.isInteger(candidate) || candidate <= 0) {
    return {
      valid: false,
      reason: `Harga jual aktual untuk ${label} harus bilangan bulat positif.`,
      normalizedPrice: 0,
      resellerSpecialPrice: rule.resellerSpecialPrice,
      companyBasePrice: rule.companyBasePrice ?? null,
    };
  }

  if (candidate < rule.minSellingPrice) {
    return {
      valid: false,
      reason: `Harga jual ${label} (Rp${candidate.toLocaleString('id-ID')}) di bawah batas minimum perusahaan (Rp${rule.minSellingPrice.toLocaleString('id-ID')}).`,
      normalizedPrice: candidate,
      resellerSpecialPrice: rule.resellerSpecialPrice,
      companyBasePrice: rule.companyBasePrice ?? null,
    };
  }

  if (candidate > rule.maxSellingPrice) {
    return {
      valid: false,
      reason: `Harga jual ${label} (Rp${candidate.toLocaleString('id-ID')}) melebihi batas maksimum perusahaan (Rp${rule.maxSellingPrice.toLocaleString('id-ID')}).`,
      normalizedPrice: candidate,
      resellerSpecialPrice: rule.resellerSpecialPrice,
      companyBasePrice: rule.companyBasePrice ?? null,
    };
  }

  return {
    valid: true,
    normalizedPrice: candidate,
    resellerSpecialPrice: rule.resellerSpecialPrice,
    companyBasePrice: rule.companyBasePrice ?? null,
  };
}

/**
 * Reseller gross profit (Keuntungan Kotor Reseller) is strictly separated from Company Commission.
 */
export function computeItemGrossProfit(params: {
  actualSellingPrice: number;
  resellerSpecialPrice: number;
  quantity: number;
}): number {
  const unitMargin = Math.round(params.actualSellingPrice) - Math.round(params.resellerSpecialPrice);
  return unitMargin * Math.max(0, Math.round(params.quantity));
}

export interface HybridSourceSelectionItem {
  lineKey: string;
  productId: string;
  variantId?: string | null;
  productName: string;
  quantity: number;
  fulfillmentSourceType: FulfillmentSourceType;
  warehouseId: string;
  warehouseLabel: string;
  unitSellingPrice: number;
  resellerSpecialPrice: number;
  shippingFeeForSource: number;
  etaLabel: string;
  // Optional baseline when user switched from a previous stock source
  previousSourceType?: FulfillmentSourceType | null;
  previousWarehouseId?: string | null;
  previousUnitSellingPrice?: number | null;
  previousShippingFee?: number | null;
  previousEtaLabel?: string | null;
}

export interface SourceChangeWarning {
  lineKey: string;
  productName: string;
  reasons: string[];
}

export interface HybridCartEvaluationResult {
  valid: boolean;
  errors: string[];
  fulfillmentMode: 'own_stock' | 'dropship' | 'hybrid';
  requiresSourceChangeConfirmation: boolean;
  sourceChangeWarnings: SourceChangeWarning[];
  distinctWarehouseCount: number;
  totalSubtotalAmount: number;
  totalShippingAmount: number;
  totalEstimatedGrossProfit: number;
  grandTotalAmount: number;
}

export function computeFulfillmentMode(
  sourceTypes: FulfillmentSourceType[]
): 'own_stock' | 'dropship' | 'hybrid' {
  const hasOwn = sourceTypes.some((s) => s === 'reseller_own_stock');
  const hasDropship = sourceTypes.some((s) => s === 'dropship_hub' || s === 'dropship_central');
  if (hasOwn && hasDropship) return 'hybrid';
  if (hasOwn) return 'own_stock';
  return 'dropship';
}

/**
 * Evaluates hybrid cart line items:
 * 1. Every item has strictly ONE fulfillment source and warehouse.
 * 2. Aggregates stock requirements per (warehouseId, productId, variantKey) against available stock.
 * 3. Detects whether switching stock source changed price, shipping cost, or ETA and requires confirmation.
 */
export function evaluateHybridCartSources(params: {
  items: HybridSourceSelectionItem[];
  warehouseAvailableStockByKey: Map<string, number>;
  confirmSourceChanges?: boolean;
}): HybridCartEvaluationResult {
  const errors: string[] = [];
  const sourceChangeWarnings: SourceChangeWarning[] = [];

  if (!params.items.length) {
    return {
      valid: false,
      errors: ['Keranjang pesanan reseller masih kosong.'],
      fulfillmentMode: 'own_stock',
      requiresSourceChangeConfirmation: false,
      sourceChangeWarnings: [],
      distinctWarehouseCount: 0,
      totalSubtotalAmount: 0,
      totalShippingAmount: 0,
      totalEstimatedGrossProfit: 0,
      grandTotalAmount: 0,
    };
  }

  const demandByStockKey = new Map<string, { needed: number; label: string }>();
  const shippingByWarehouse = new Map<string, number>();

  let totalSubtotalAmount = 0;
  let totalEstimatedGrossProfit = 0;

  for (const item of params.items) {
    if (!FULFILLMENT_SOURCE_TYPES.includes(item.fulfillmentSourceType)) {
      errors.push(`Sumber pemenuhan untuk "${item.productName}" tidak valid.`);
      continue;
    }
    if (!item.warehouseId || !item.warehouseId.trim()) {
      errors.push(`Gudang sumber pemenuhan untuk "${item.productName}" belum dipilih.`);
      continue;
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      errors.push(`Kuantitas untuk "${item.productName}" harus bilangan bulat positif.`);
      continue;
    }

    const variantKey = item.variantId ? item.variantId : '__BASE__';
    const stockKey = `${item.warehouseId}::${item.productId}::${variantKey}`;
    const prevDemand = demandByStockKey.get(stockKey)?.needed ?? 0;
    demandByStockKey.set(stockKey, {
      needed: prevDemand + item.quantity,
      label: `${item.productName} (${item.warehouseLabel})`,
    });

    const lineSubtotal = Math.round(item.unitSellingPrice) * item.quantity;
    totalSubtotalAmount += lineSubtotal;
    totalEstimatedGrossProfit += computeItemGrossProfit({
      actualSellingPrice: item.unitSellingPrice,
      resellerSpecialPrice: item.resellerSpecialPrice,
      quantity: item.quantity,
    });

    // Charge per distinct fulfillment warehouse (max fee configured for that warehouse)
    const existingWhShip = shippingByWarehouse.get(item.warehouseId) ?? 0;
    shippingByWarehouse.set(
      item.warehouseId,
      Math.max(existingWhShip, Math.max(0, Math.round(item.shippingFeeForSource || 0)))
    );

    if (
      item.previousSourceType &&
      (item.previousSourceType !== item.fulfillmentSourceType ||
        (item.previousWarehouseId && item.previousWarehouseId !== item.warehouseId))
    ) {
      const reasons: string[] = [];
      if (
        item.previousUnitSellingPrice != null &&
        item.previousUnitSellingPrice !== item.unitSellingPrice
      ) {
        reasons.push(
          `harga berubah dari Rp${item.previousUnitSellingPrice.toLocaleString('id-ID')} menjadi Rp${item.unitSellingPrice.toLocaleString('id-ID')}`
        );
      }
      if (
        item.previousShippingFee != null &&
        item.previousShippingFee !== item.shippingFeeForSource
      ) {
        reasons.push(
          `ongkos kirim sumber berubah dari Rp${item.previousShippingFee.toLocaleString('id-ID')} menjadi Rp${item.shippingFeeForSource.toLocaleString('id-ID')}`
        );
      }
      if (item.previousEtaLabel && item.previousEtaLabel !== item.etaLabel) {
        reasons.push(`estimasi pengiriman berubah (${item.previousEtaLabel} → ${item.etaLabel})`);
      }
      if (reasons.length > 0) {
        sourceChangeWarnings.push({
          lineKey: item.lineKey,
          productName: item.productName,
          reasons,
        });
      }
    }
  }

  for (const [stockKey, demand] of demandByStockKey.entries()) {
    const avail = params.warehouseAvailableStockByKey.get(stockKey) ?? 0;
    if (demand.needed > avail) {
      errors.push(
        `Stok tidak mencukupi untuk ${demand.label}: diminta ${demand.needed}, tersedia ${avail}.`
      );
    }
  }

  let totalShippingAmount = 0;
  for (const fee of shippingByWarehouse.values()) {
    totalShippingAmount += fee;
  }

  const requiresSourceChangeConfirmation =
    sourceChangeWarnings.length > 0 && params.confirmSourceChanges !== true;

  if (requiresSourceChangeConfirmation) {
    errors.push(
      'Perubahan sumber stok memengaruhi harga, ongkos kirim, atau estimasi pengiriman. Konfirmasi diperlukan sebelum melanjutkan pesanan.'
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    fulfillmentMode: computeFulfillmentMode(params.items.map((i) => i.fulfillmentSourceType)),
    requiresSourceChangeConfirmation,
    sourceChangeWarnings,
    distinctWarehouseCount: shippingByWarehouse.size,
    totalSubtotalAmount,
    totalShippingAmount,
    totalEstimatedGrossProfit,
    grandTotalAmount: totalSubtotalAmount + totalShippingAmount,
  };
}

export function resolveStockOwnerFromWarehouse(warehouse: {
  warehouseType: string;
  partnerProfileId?: string | null;
}): { stockOwnerType: StockOwnerType; stockOwnerPartnerId: string | null } {
  switch (warehouse.warehouseType) {
    case 'reseller':
      return {
        stockOwnerType: 'reseller',
        stockOwnerPartnerId: warehouse.partnerProfileId ?? null,
      };
    case 'dgoinks_hub':
      return {
        stockOwnerType: 'dgoinks_hub',
        stockOwnerPartnerId: warehouse.partnerProfileId ?? null,
      };
    case 'distributor':
      return {
        stockOwnerType: 'distributor',
        stockOwnerPartnerId: warehouse.partnerProfileId ?? null,
      };
    default:
      return {
        stockOwnerType: 'company',
        stockOwnerPartnerId: null,
      };
  }
}

export function formatFulfillmentSourceLabel(
  sourceType: string | null | undefined,
  lang: 'id' | 'en' = 'id'
): string {
  if (lang === 'en') {
    switch (sourceType) {
      case 'reseller_own_stock':
        return 'Reseller Own Stock';
      case 'dropship_hub':
        return 'Dropship — DGOINKS Hub';
      case 'dropship_central':
        return 'Dropship — Central Warehouse';
      default:
        return sourceType ?? '-';
    }
  }
  switch (sourceType) {
    case 'reseller_own_stock':
      return 'Stok Milik Reseller (Own Stock)';
    case 'dropship_hub':
      return 'Dropship — DGOINKS Hub';
    case 'dropship_central':
      return 'Dropship — Gudang Pusat';
    default:
      return sourceType ?? '-';
  }
}

export function formatResellerStockPoStatusLabel(
  status: string,
  lang: 'id' | 'en' = 'id'
): string {
  if (lang === 'en') {
    switch (status) {
      case 'pending_payment':
        return 'Pending Payment';
      case 'payment_pending_verification':
        return 'Verifying Payment';
      case 'paid_verified':
        return 'Payment Verified';
      case 'dispatched':
        return 'Dispatched / Ready';
      case 'received':
        return 'Received in Reseller Stock';
      case 'cancelled':
        return 'Cancelled';
      default:
        return status.replace(/_/g, ' ');
    }
  }
  switch (status) {
    case 'pending_payment':
      return 'Menunggu Pembayaran';
    case 'payment_pending_verification':
      return 'Menunggu Verifikasi Bayar';
    case 'paid_verified':
      return 'Pembayaran Terverifikasi';
    case 'dispatched':
      return 'Dikirim / Siap Diambil';
    case 'received':
      return 'Diterima di Stok Saya';
    case 'cancelled':
      return 'Dibatalkan';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function formatStockOwnerTypeLabel(
  ownerType: string | null | undefined,
  lang: 'id' | 'en' = 'id'
): string {
  if (lang === 'en') {
    switch (ownerType) {
      case 'company':
        return 'Company (HQ)';
      case 'distributor':
        return 'Distributor';
      case 'dgoinks_hub':
        return 'DGOINKS Hub';
      case 'reseller':
        return 'Reseller Owned';
      default:
        return ownerType ?? 'Company';
    }
  }
  switch (ownerType) {
    case 'company':
      return 'Stok Perusahaan (Pusat)';
    case 'distributor':
      return 'Stok Distributor';
    case 'dgoinks_hub':
      return 'Stok DGOINKS Hub';
    case 'reseller':
      return 'Stok Milik Reseller';
    default:
      return ownerType ?? 'Perusahaan';
  }
}
