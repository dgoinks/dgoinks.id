import type {
  CentralPricingPolicy,
  HppCompletenessStatus,
  PricingEligibilityResult,
  PricingEligibilityStatus,
  PricingSimulationResult,
  PricingSubmenuId,
  ProductSourceType,
} from '../../../shared/centralPricing';

export interface PricingSupplierRow {
  id: string;
  code: string;
  name: string;
  partnerKind: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  city?: string | null;
  cityProvince?: string | null;
  address: string | null;
  bankAccountInfo: string | null;
  notes: string | null;
  status: string;
  createdAt?: string;
}

export interface PricingCategoryRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sortOrder: number;
  status: string;
  isActive: boolean;
}

export interface PricingHppProfileRow {
  id: string;
  productId: string;
  variantId: string | null;
  variantKey: string;
  sourceType: ProductSourceType;
  hppCompletenessStatus: HppCompletenessStatus;
  supplierId: string | null;
  supplierOrUmkmName: string | null;
  purchaseUnitLabel: string | null;
  unitsPerPurchasePack: number;
  purchasePricePerUnit: number | null;
  purchaseQty: number;
  purchaseDiscountAmount: number;
  freightCost: number | null;
  repackagingCost: number | null;
  handlingCost: number | null;
  otherDirectCost: number | null;
  purchaseDate: string | null;
  proofUrl: string | null;
  agreementNotes: string | null;
  unknownCostFieldsJson: string | null;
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
  totalProductionCost: number;
  unitHppAmount: number;
  companyOpsCostPerUnit: number;
  hubDistributionCostPerUnit: number;
  taxAndTransactionFeePerUnit: number;
  effectiveFrom: string;
  status: string;
  changeReason: string | null;
  createdAt: string;
}

export interface PricingScheduleRow {
  id: string;
  productId: string;
  variantId: string | null;
  priceType: string;
  amount: number;
  regionCode: string | null;
  validFrom: string;
  validUntil: string | null;
  isActive: boolean;
  status: string;
  createdAt: string;
}

export interface PricingProductRow {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  sourceType: ProductSourceType;
  supplierId: string | null;
  supplierOrUmkmName: string | null;
  hppCompletenessStatus: HppCompletenessStatus;
  pricingEligibilityStatus: PricingEligibilityStatus;
  unknownCostFields: string[];
  slug: string;
  sku: string | null;
  barcode: string | null;
  name: string;
  shortDescription: string | null;
  description: string | null;
  unitLabel: string | null;
  weightVolumeLabel: string | null;
  salesStartDate: string | null;
  shelfLifeInfo: string | null;
  storageInstructions: string | null;
  packagingInfo: string | null;
  naturalIngredients?: string | null;
  nutritionInfo?: string | null;
  verifiedBenefits?: string | null;
  intendedUse?: string | null;
  originInfo?: string | null;
  halalReference?: string | null;
  isFeatured?: boolean;
  imageUrl: string | null;
  images?: Array<{
    id: string;
    imageUrl: string;
    isPrimary: boolean;
    sortOrder: number;
  }>;
  status: string;
  priceAmount: number | null;
  verifiedHppAmount: number | null;
  affiliateEligible: boolean;
  commissionRateBps: number | null;
  commissionEligibilityStatus: string;
  hppStatus: 'SET' | 'BELUM DIISI';
  hppUnitAmount: number | null;
  activeHppProfile: PricingHppProfileRow | null;
  hppHistory: PricingHppProfileRow[];
  retailPrice: number | null;
  memberPrice: number | null;
  resellerPrice: number | null;
  hubPrice: number | null;
  availableStock?: number;
  reservedStock?: number;
  incomingStock?: number;
  stockByWarehouse?: Array<{
    warehouseId: string;
    warehouseName: string;
    warehouseType: string;
    quantityAvailable: number;
    quantityReserved: number;
    reorderThreshold: number;
  }>;
  schedules: PricingScheduleRow[];
  simulation: PricingSimulationResult;
  eligibility: PricingEligibilityResult;
}

export interface PricingPromotionRow {
  id: string;
  code: string | null;
  name: string;
  description: string | null;
  promoType: string;
  discountValue: number;
  maxDiscountAmount: number | null;
  minPurchaseAmount: number;
  scopeType: string;
  targetCategoryId: string | null;
  targetProductId: string | null;
  channelScope: string;
  startsAt: string | null;
  endsAt: string | null;
  maxQuota: number | null;
  usedQuota: number;
  perUserLimit: number | null;
  burdenBearer: 'company' | 'hub';
  status: string;
  allowBelowMinMarginOverride: boolean;
  overrideReason: string | null;
  simulatedWorstContribution: number | null;
  createdAt: string;
}

export interface PricingBundleRow {
  id: string;
  bundleCode: string;
  name: string;
  description: string | null;
  channelScope: string;
  normalTotalRetailPrice: number;
  bundleRetailPrice: number;
  bundleHubPrice: number;
  bundleHppTotal: number;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    sku: string | null;
    quantity: number;
    unitRetailSnapshot: number;
    unitHppSnapshot: number;
  }>;
}

export interface PricingProposalRow {
  id: string;
  proposalNumber: string;
  proposalType: string;
  productId: string | null;
  productName: string | null;
  productSku: string | null;
  targetPriceType: string | null;
  regionCode: string | null;
  oldAmount: number | null;
  proposedAmount: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
  changeReason: string;
  status: string;
  proposerName: string;
  proposedByRole: string;
  financeReviewerName: string | null;
  financeNotes: string | null;
  approverName: string | null;
  rejectedReason: string | null;
  simulationSnapshotJson: string | null;
  createdAt: string;
}

export interface PricingLogRow {
  id: string;
  changeCategory: string;
  productId: string | null;
  productName: string | null;
  productSku: string | null;
  targetPriceType: string | null;
  previousAmount: number | null;
  newAmount: number | null;
  changeReason: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  createdAt: string;
}

export interface PricingWarehouseRow {
  id: string;
  code: string;
  name: string;
  warehouseType: string;
  cityProvince: string | null;
  status: string;
}

export interface PricingWorkspacePayload {
  ok: boolean;
  policy: CentralPricingPolicy;
  categories: PricingCategoryRow[];
  suppliers: PricingSupplierRow[];
  warehouses: PricingWarehouseRow[];
  products: PricingProductRow[];
  marginSummary: {
    totalActiveProducts: number;
    missingHppCount: number;
    provisionalHppCount: number;
    selfProducedCount: number;
    supplierProductsCount: number;
    umkmProductsCount: number;
    layakCount: number;
    perluTinjauanCount: number;
    tidakLayakCount: number;
    missingHubPriceCount: number;
    missingRetailPriceCount: number;
    hubMarginBelowTargetCount: number;
    insufficientCentralContributionCount: number;
    activePromosCount: number;
    pendingProposalsCount: number;
  };
  promotions: PricingPromotionRow[];
  bundles: PricingBundleRow[];
  proposals: PricingProposalRow[];
  historyLogs: PricingLogRow[];
}

export const PRICING_SUBMENU_META: Array<{
  id: PricingSubmenuId;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'pricing_master',
    label: 'Produk dan Harga',
    shortLabel: 'Daftar Produk',
    description: 'Satu sumber data katalog DGOINKS untuk website, POS DGOINKS HUB, dan persediaan pusat.',
  },
  {
    id: 'pricing_sources',
    label: 'Sumber Produk',
    shortLabel: 'Sumber Produk',
    description: 'Klasifikasi produk produksi sendiri, pembelian dari pemasok, dan mitra UMKM lokal.',
  },
  {
    id: 'pricing_suppliers',
    label: 'Data Pemasok dan UMKM',
    shortLabel: 'Pemasok & UMKM',
    description: 'Registri resmi pemasok bahan/produk jadi dan mitra UMKM PT AINK JAYA SEJAHTERA.',
  },
  {
    id: 'pricing_categories',
    label: 'Kategori Produk',
    shortLabel: 'Kategori',
    description: 'Pengelompokan katalog terpadu untuk website, POS Hub, dan target promosi.',
  },
  {
    id: 'pricing_hpp',
    label: 'Perhitungan HPP dan Biaya',
    shortLabel: 'HPP & Biaya',
    description: 'Perhitungan HPP produksi sendiri, pembelian pemasok, maupun modal sederhana UMKM.',
  },
  {
    id: 'pricing_calculator',
    label: 'Kalkulator Harga',
    shortLabel: 'Kalkulator',
    description: 'Simulasi interaktif margin Hub 20%, laba kotor pusat, komisi affiliate 5%, dan kontribusi bersih.',
  },
  {
    id: 'pricing_hub',
    label: 'Harga Pengadaan DGOINKS HUB',
    shortLabel: 'Harga Hub',
    description: 'Penetapan harga pengadaan stok Hub kepada PT AINK JAYA SEJAHTERA beserta jadwal berlaku.',
  },
  {
    id: 'pricing_retail',
    label: 'Harga Jual Resmi',
    shortLabel: 'Harga Resmi',
    description: 'Sinkronisasi harga resmi pelanggan (Retail, Member, Reseller) ke Website dan POS Hub.',
  },
  {
    id: 'pricing_promos',
    label: 'Diskon dan Promosi',
    shortLabel: 'Promosi',
    description: 'Kampanye diskon terpusat dengan pemisahan penanggung biaya Pusat vs Hub dan kontrol kuota.',
  },
  {
    id: 'pricing_bundles',
    label: 'Paket dan Bundling Produk',
    shortLabel: 'Bundling',
    description: 'Penyusunan paket bundling resmi lintas kanal dengan validasi akumulasi HPP.',
  },
  {
    id: 'pricing_feasibility',
    label: 'Pemeriksaan Kelayakan Harga',
    shortLabel: 'Kelayakan Harga',
    description: 'Evaluasi 7 poin kelayakan harga jual, target margin Hub 20%, komisi Affiliate 5%, dan promo.',
  },
  {
    id: 'pricing_margins',
    label: 'Analisis Margin',
    shortLabel: 'Margin',
    description: 'Pemantauan kesehatan margin seluruh SKU, HPP sementara, dan pengamanan profit.',
  },
  {
    id: 'pricing_history',
    label: 'Riwayat Perubahan Harga',
    shortLabel: 'Riwayat',
    description: 'Jejak audit permanen setiap perubahan HPP, harga pengadaan, harga jual, dan kebijakan.',
  },
  {
    id: 'pricing_approvals',
    label: 'Persetujuan Harga',
    shortLabel: 'Persetujuan',
    description: 'Alur verifikasi Admin Keuangan dan persetujuan final Super Admin.',
  },
  {
    id: 'pricing_policy',
    label: 'Pengaturan Kebijakan Harga',
    shortLabel: 'Kebijakan',
    description: 'Target margin Hub, komisi affiliate, pembulatan harga, dan sakelar harga regional.',
  },
];

export function formatRp(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return 'Belum Ditetapkan';
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}

export function formatPct(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(val)) return '-';
  return `${val.toFixed(2)}%`;
}
