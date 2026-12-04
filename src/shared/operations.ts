import { isValidEmail, type RoleCode, type ValidationResult } from './ecosystem';

export const PRODUCT_STATUSES = ['active', 'draft', 'inactive', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const PRICE_TIER_TYPES = [
  'retail',
  'member',
  'reseller',
  'hub',
  'distributor',
  'institutional',
] as const;
export type PriceTierType = (typeof PRICE_TIER_TYPES)[number];

export const PRICE_TIER_LABELS: Record<PriceTierType, string> = {
  retail: 'Retail (Public / Guest)',
  member: 'Registered Member',
  reseller: 'Reseller Tier',
  hub: 'DGOINKS Hub Tier',
  distributor: 'Distributor Tier',
  institutional: 'Strategic / Institutional Tier',
};

export const WAREHOUSE_TYPES = ['main', 'distributor', 'dgoinks_hub', 'reseller', 'other'] as const;
export type WarehouseType = (typeof WAREHOUSE_TYPES)[number];

export const WAREHOUSE_TYPE_LABELS: Record<WarehouseType, string> = {
  main: 'Main Warehouse (HQ)',
  distributor: 'Distributor Warehouse',
  dgoinks_hub: 'DGOINKS Hub Stock Point',
  reseller: 'Reseller Own-Stock Inventory',
  other: 'Partner / Auxiliary Storage',
};

export const INVENTORY_MOVEMENT_TYPES = [
  'purchase_receipt',
  'sales_deduction',
  'transfer_out',
  'transfer_in',
  'adjustment_increase',
  'adjustment_decrease',
  'customer_return',
  'supplier_return',
  'damage_expiry',
] as const;
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];

export const TRANSFER_STATUSES = [
  'requested',
  'under_review',
  'approved',
  'dispatched',
  'completed',
  'rejected',
  'cancelled',
] as const;
export type StockTransferStatus = (typeof TRANSFER_STATUSES)[number];

export const PURCHASE_ORDER_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'ordered',
  'partially_received',
  'received',
  'closed',
  'cancelled',
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

export const FULFILLMENT_STATUSES = [
  'pending',
  'picking',
  'packing',
  'ready_to_ship',
  'shipped',
  'delivered',
  'cancelled',
] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

export const RETURN_STATUSES = [
  'requested',
  'under_inspection',
  'approved_restock',
  'approved_damaged',
  'rejected',
  'completed',
] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export type OperationalCapability =
  | 'operations.dashboard.read'
  | 'catalog.manage'
  | 'pricing.manage'
  | 'suppliers.manage'
  | 'warehouses.manage'
  | 'inventory.adjust'
  | 'transfers.manage'
  | 'purchase_orders.manage'
  | 'orders.manage'
  | 'payments.verify'
  | 'fulfillments.manage'
  | 'returns.manage';

const ROLE_CAPABILITIES: Record<RoleCode, Set<OperationalCapability>> = {
  ceo: new Set<OperationalCapability>(['operations.dashboard.read']),
  director: new Set<OperationalCapability>(['operations.dashboard.read']),
  super_admin: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'catalog.manage',
    'pricing.manage',
    'suppliers.manage',
    'warehouses.manage',
    'inventory.adjust',
    'transfers.manage',
    'purchase_orders.manage',
    'orders.manage',
    'payments.verify',
    'fulfillments.manage',
    'returns.manage',
  ]),
  admin: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'catalog.manage',
    'pricing.manage',
    'suppliers.manage',
    'warehouses.manage',
    'inventory.adjust',
    'transfers.manage',
    'purchase_orders.manage',
    'orders.manage',
    'payments.verify',
    'fulfillments.manage',
    'returns.manage',
  ]),
  inventory_manager: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'catalog.manage',
    'warehouses.manage',
    'inventory.adjust',
    'transfers.manage',
  ]),
  warehouse_manager: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'inventory.adjust',
    'transfers.manage',
    'fulfillments.manage',
    'returns.manage',
  ]),
  procurement_officer: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'suppliers.manage',
    'purchase_orders.manage',
  ]),
  order_manager: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'orders.manage',
    'payments.verify',
    'fulfillments.manage',
    'returns.manage',
  ]),
  finance_officer: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'payments.verify',
  ]),
  reporting_officer: new Set<OperationalCapability>([
    'operations.dashboard.read',
  ]),
  distributor: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'transfers.manage',
    'fulfillments.manage',
  ]),
  dgoinks_hub: new Set<OperationalCapability>([
    'operations.dashboard.read',
    'fulfillments.manage',
  ]),
  reseller: new Set<OperationalCapability>([]),
  supplier: new Set<OperationalCapability>([]),
  strategic_partner: new Set<OperationalCapability>([]),
  customer_member: new Set<OperationalCapability>([]),
  guest_customer: new Set<OperationalCapability>([]),
};

export function hasOperationalCapability(
  roleCode: RoleCode | null | undefined,
  secondaryRoles: RoleCode[] | undefined,
  capability: OperationalCapability
): boolean {
  if (roleCode && ROLE_CAPABILITIES[roleCode]?.has(capability)) {
    return true;
  }
  if (Array.isArray(secondaryRoles)) {
    for (const sec of secondaryRoles) {
      if (ROLE_CAPABILITIES[sec]?.has(capability)) {
        return true;
      }
    }
  }
  return false;
}

export function isStaffOperationsRole(
  roleCode: RoleCode | null | undefined,
  secondaryRoles?: RoleCode[]
): boolean {
  return hasOperationalCapability(roleCode, secondaryRoles, 'operations.dashboard.read');
}

export function normalizeSkuCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9._-]/g, '');
}

export function validateSkuCode(raw: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = normalizeSkuCode(raw);
  if (normalized.length < 3 || normalized.length > 48) {
    return {
      valid: false,
      normalized,
      error: 'SKU must be 3–48 alphanumeric/dash characters (e.g. DGO-HONEY-250).',
    };
  }
  return { valid: true, normalized };
}

export interface SupplierInput {
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  cityProvince: string;
}

export function validateSupplierInput(input: SupplierInput): ValidationResult<SupplierInput> {
  const errors: Partial<Record<keyof SupplierInput, string>> = {};
  if (normalizeSkuCode(input.code).length < 2) {
    errors.code = 'Supplier code must be at least 2 alphanumeric characters.';
  }
  if (input.name.trim().length < 2) {
    errors.name = 'Supplier name is required.';
  }
  if (input.contactPerson.trim().length < 2) {
    errors.contactPerson = 'Contact person name is required.';
  }
  if (input.phone.replace(/[^0-9]/g, '').length < 8) {
    errors.phone = 'Enter a valid supplier phone number.';
  }
  if (input.email.trim() && !isValidEmail(input.email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (input.cityProvince.trim().length < 2) {
    errors.cityProvince = 'Specify supplier city / province.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface WarehouseInput {
  code: string;
  name: string;
  warehouseType: string;
  address: string;
  cityProvince: string;
}

export function validateWarehouseInput(input: WarehouseInput): ValidationResult<WarehouseInput> {
  const errors: Partial<Record<keyof WarehouseInput, string>> = {};
  if (normalizeSkuCode(input.code).length < 2) {
    errors.code = 'Warehouse code must be at least 2 characters.';
  }
  if (input.name.trim().length < 2) {
    errors.name = 'Warehouse name is required.';
  }
  if (!WAREHOUSE_TYPES.includes(input.warehouseType as WarehouseType)) {
    errors.warehouseType = 'Select a valid warehouse type.';
  }
  if (input.cityProvince.trim().length < 2) {
    errors.cityProvince = 'City / province is required.';
  }
  if (input.address.trim().length < 5) {
    errors.address = 'Warehouse address must be at least 5 characters.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface InventoryBalanceSnapshot {
  quantityAvailable: number;
  quantityReserved: number;
  quantityIncoming: number;
  quantityOutgoing: number;
}

export function applyInventoryAdjustment(
  current: InventoryBalanceSnapshot,
  movementType: InventoryMovementType,
  quantity: number
): { valid: boolean; next?: InventoryBalanceSnapshot; delta: number; error?: string } {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return {
      valid: false,
      delta: 0,
      error: 'Adjustment quantity must be a positive whole number.',
    };
  }

  const isInbound =
    movementType === 'purchase_receipt' ||
    movementType === 'transfer_in' ||
    movementType === 'adjustment_increase' ||
    movementType === 'customer_return';

  const delta = isInbound ? quantity : -quantity;
  const nextAvailable = current.quantityAvailable + delta;

  if (nextAvailable < 0) {
    return {
      valid: false,
      delta,
      error: `Insufficient available stock (${current.quantityAvailable} available, requested deduction ${quantity}). Negative stock is prohibited.`,
    };
  }

  return {
    valid: true,
    delta,
    next: {
      ...current,
      quantityAvailable: nextAvailable,
    },
  };
}

const TRANSFER_TRANSITIONS: Record<StockTransferStatus, StockTransferStatus[]> = {
  requested: ['under_review', 'approved', 'rejected', 'cancelled'],
  under_review: ['approved', 'rejected', 'cancelled'],
  approved: ['dispatched', 'cancelled'],
  dispatched: ['completed'],
  completed: [],
  rejected: [],
  cancelled: [],
};

export function canTransitionTransferStatus(
  from: StockTransferStatus,
  to: StockTransferStatus
): boolean {
  return (TRANSFER_TRANSITIONS[from] ?? []).includes(to);
}

const PO_TRANSITIONS: Record<PurchaseOrderStatus, PurchaseOrderStatus[]> = {
  draft: ['pending_approval', 'approved', 'cancelled'],
  pending_approval: ['approved', 'cancelled'],
  approved: ['ordered', 'cancelled'],
  ordered: ['partially_received', 'received', 'cancelled'],
  partially_received: ['received', 'closed'],
  received: ['closed'],
  closed: [],
  cancelled: [],
};

export function canTransitionPurchaseOrderStatus(
  from: PurchaseOrderStatus,
  to: PurchaseOrderStatus
): boolean {
  return (PO_TRANSITIONS[from] ?? []).includes(to);
}

export function computePoStatusAfterReceipt(
  items: { quantityOrdered: number; quantityReceivedAfter: number }[]
): PurchaseOrderStatus {
  const anyReceived = items.some((i) => i.quantityReceivedAfter > 0);
  if (!anyReceived) return 'ordered';
  const allComplete = items.every((i) => i.quantityReceivedAfter >= i.quantityOrdered);
  return allComplete ? 'received' : 'partially_received';
}

const FULFILLMENT_TRANSITIONS: Record<FulfillmentStatus, FulfillmentStatus[]> = {
  pending: ['picking', 'packing', 'cancelled'],
  picking: ['packing', 'ready_to_ship', 'cancelled'],
  packing: ['ready_to_ship', 'shipped', 'cancelled'],
  ready_to_ship: ['shipped', 'delivered', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export function canTransitionFulfillmentStatus(
  from: FulfillmentStatus,
  to: FulfillmentStatus
): boolean {
  return (FULFILLMENT_TRANSITIONS[from] ?? []).includes(to);
}

const RETURN_TRANSITIONS: Record<ReturnStatus, ReturnStatus[]> = {
  requested: ['under_inspection', 'rejected'],
  under_inspection: ['approved_restock', 'approved_damaged', 'rejected'],
  approved_restock: ['completed'],
  approved_damaged: ['completed'],
  rejected: [],
  completed: [],
};

export function canTransitionReturnStatus(from: ReturnStatus, to: ReturnStatus): boolean {
  return (RETURN_TRANSITIONS[from] ?? []).includes(to);
}

export function mapBuyerRoleToPriceTiers(
  roleCode: RoleCode | null | undefined,
  isApprovedPartner: boolean
): PriceTierType[] {
  if (!roleCode || roleCode === 'guest_customer') {
    return ['retail'];
  }
  if (isApprovedPartner) {
    if (roleCode === 'strategic_partner') return ['institutional', 'member', 'retail'];
    if (roleCode === 'distributor') return ['distributor', 'member', 'retail'];
    if (roleCode === 'dgoinks_hub') return ['hub', 'member', 'retail'];
    if (roleCode === 'reseller') return ['reseller', 'member', 'retail'];
  }
  return ['member', 'retail'];
}

export interface TierPriceCandidate {
  variantId: string | null;
  priceType: string;
  amount: number;
  currency: string;
  minQty: number;
  isActive: boolean;
}

export function resolveEffectiveUnitPrice(params: {
  fallbackBasePrice: number | null;
  fallbackCurrency: string;
  tierPrices: TierPriceCandidate[];
  variantId?: string | null;
  buyerRoleCode?: RoleCode | null;
  isApprovedPartner?: boolean;
  quantity?: number;
}): { priceAmount: number | null; currency: string; resolvedTier: PriceTierType } {
  const qty = Math.max(1, Math.floor(params.quantity ?? 1));
  const preferredTiers = mapBuyerRoleToPriceTiers(
    params.buyerRoleCode,
    Boolean(params.isApprovedPartner)
  );
  const activePrices = params.tierPrices.filter(
    (p) => p.isActive && p.amount > 0 && p.minQty <= qty
  );

  for (const tier of preferredTiers) {
    if (params.variantId) {
      const exactVariantMatches = activePrices
        .filter((p) => p.priceType === tier && p.variantId === params.variantId)
        .sort((a, b) => b.minQty - a.minQty);
      if (exactVariantMatches.length > 0) {
        return {
          priceAmount: exactVariantMatches[0].amount,
          currency: exactVariantMatches[0].currency,
          resolvedTier: tier,
        };
      }
    }

    const baseMatches = activePrices
      .filter((p) => p.priceType === tier && p.variantId === null)
      .sort((a, b) => b.minQty - a.minQty);
    if (baseMatches.length > 0) {
      return {
        priceAmount: baseMatches[0].amount,
        currency: baseMatches[0].currency,
        resolvedTier: tier,
      };
    }
  }

  return {
    priceAmount: params.fallbackBasePrice,
    currency: params.fallbackCurrency || 'IDR',
    resolvedTier: 'retail',
  };
}

export function generateOperationalCode(prefix: string, randomHex?: string): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const suffix = (randomHex ?? Math.random().toString(16).slice(2, 7))
    .toUpperCase()
    .slice(0, 5)
    .padEnd(5, '0');
  return `${prefix}-${y}${m}${d}-${suffix}`;
}

export function formatPriceTierLabel(tier: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') {
    return PRICE_TIER_LABELS[tier as PriceTierType] ?? tier.replace(/_/g, ' ');
  }
  switch (tier) {
    case 'retail':
      return 'Eceran (Publik / Tamu)';
    case 'member':
      return 'Member Terdaftar';
    case 'reseller':
      return 'Harga Reseller';
    case 'hub':
      return 'Harga DGOINKS Hub';
    case 'distributor':
      return 'Harga Distributor';
    case 'institutional':
      return 'Harga Mitra Strategis / Institusi';
    default:
      return tier.replace(/_/g, ' ');
  }
}

export function formatWarehouseTypeLabel(type: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') {
    return WAREHOUSE_TYPE_LABELS[type as WarehouseType] ?? type.replace(/_/g, ' ');
  }
  switch (type) {
    case 'main':
      return 'Gudang Utama (Pusat)';
    case 'distributor':
      return 'Gudang Distributor';
    case 'dgoinks_hub':
      return 'Titik Stok DGOINKS Hub';
    case 'other':
      return 'Penyimpanan Mitra / Tambahan';
    default:
      return type.replace(/_/g, ' ');
  }
}

export function formatProductStatusLabel(status: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') {
    switch (status) {
      case 'active':
        return 'Active';
      case 'draft':
        return 'Draft';
      case 'inactive':
        return 'Inactive';
      case 'archived':
        return 'Archived';
      default:
        return status.replace(/_/g, ' ');
    }
  }
  switch (status) {
    case 'active':
      return 'Aktif';
    case 'draft':
      return 'Draf';
    case 'inactive':
      return 'Nonaktif';
    case 'archived':
      return 'Diarsipkan';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function formatMovementTypeLabel(type: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return type.replace(/_/g, ' ');
  switch (type) {
    case 'purchase_receipt':
      return 'Penerimaan Pembelian (PO)';
    case 'sales_deduction':
      return 'Pengurangan Penjualan';
    case 'transfer_out':
      return 'Transfer Keluar';
    case 'transfer_in':
      return 'Transfer Masuk';
    case 'adjustment_increase':
      return 'Penyesuaian Tambah';
    case 'adjustment_decrease':
      return 'Penyesuaian Kurang';
    case 'customer_return':
      return 'Retur Pelanggan';
    case 'supplier_return':
      return 'Retur ke Pemasok';
    case 'damage_expiry':
      return 'Rusak / Kedaluwarsa';
    default:
      return type.replace(/_/g, ' ');
  }
}

export function formatTransferStatusLabel(status: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return status.replace(/_/g, ' ');
  switch (status) {
    case 'requested':
      return 'Diajukan';
    case 'under_review':
      return 'Sedang Ditinjau';
    case 'approved':
      return 'Disetujui';
    case 'dispatched':
      return 'Sedang Dikirim';
    case 'completed':
      return 'Selesai';
    case 'rejected':
      return 'Ditolak';
    case 'cancelled':
      return 'Dibatalkan';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function formatPoStatusLabel(status: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return status.replace(/_/g, ' ');
  switch (status) {
    case 'draft':
      return 'Draf';
    case 'pending_approval':
      return 'Menunggu Persetujuan';
    case 'approved':
      return 'Disetujui';
    case 'ordered':
      return 'Dipesan ke Pemasok';
    case 'partially_received':
      return 'Diterima Sebagian';
    case 'received':
      return 'Diterima Lengkap';
    case 'closed':
      return 'Ditutup';
    case 'cancelled':
      return 'Dibatalkan';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function formatFulfillmentStatusLabel(status: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return status.replace(/_/g, ' ');
  switch (status) {
    case 'pending':
      return 'Menunggu';
    case 'picking':
      return 'Pengambilan Barang';
    case 'packing':
      return 'Pengemasan';
    case 'ready_to_ship':
      return 'Siap Kirim';
    case 'shipped':
      return 'Dikirim';
    case 'delivered':
      return 'Terkirim';
    case 'cancelled':
      return 'Dibatalkan';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function formatReturnStatusLabel(status: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return status.replace(/_/g, ' ');
  switch (status) {
    case 'requested':
      return 'Diajukan';
    case 'under_inspection':
      return 'Sedang Diperiksa';
    case 'approved_restock':
      return 'Disetujui (Masuk Stok)';
    case 'approved_damaged':
      return 'Disetujui (Barang Rusak)';
    case 'rejected':
      return 'Ditolak';
    case 'completed':
      return 'Selesai';
    default:
      return status.replace(/_/g, ' ');
  }
}
