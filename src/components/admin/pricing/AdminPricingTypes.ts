import type {
  CentralPricingPolicy,
  CostAllocationMethod,
  HppCompletenessStatus,
  HppDetailStatus,
  PricingEligibilityResult,
  PricingEligibilityStatus,
  PricingSimulationResult,
  PricingSubmenuId,
  ProductSourceType,
} from '../../../shared/centralPricing';

export interface PricingBrandRow {
  id: string;
  code: string;
  name: string;
  slug: string;
  isOwnBrand: boolean;
  description: string | null;
  status: string;
  createdAt?: string;
}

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
  hppDetailStatus?: HppDetailStatus;
  costAllocationMethod?: CostAllocationMethod;
  consignmentShareBps?: number | null;
  consignmentPayoutAmount?: number | null;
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
  brandId?: string | null;
  brandName?: string | null;
  productKind?: string;
  sourceType: ProductSourceType;
  supplierId: string | null;
  supplierOrUmkmName: string | null;
  consignmentPartnerName?: string | null;
  consignmentCommissionBps?: number | null;
  consignmentSettlementDays?: number | null;
  hppCompletenessStatus: HppCompletenessStatus;
  hppDetailStatus?: HppDetailStatus;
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
  affiliateIneligibleReason?: string | null;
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
  damagedStock?: number;
  expiredStock?: number;
  stockByWarehouse?: Array<{
    warehouseId: string;
    warehouseName: string;
    warehouseType: string;
    quantityAvailable: number;
    quantityReserved: number;
    quantityIncoming?: number;
    quantityDamaged?: number;
    quantityExpired?: number;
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
  burdenBearer: 'company' | 'hub' | 'shared';
  companySharePct?: number;
  hubSharePct?: number;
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
  brands?: PricingBrandRow[];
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
    consignmentProductsCount?: number;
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
    id: 'pricing_overview',
    label: 'Ringkasan Produk',
    shortLabel: 'Ringkasan',
    description: 'Ringkasan terpadu master produk fisik, kesiapan HPP/margin, dan peringatan stok pusat maupun Hub.',
  },
  {
    id: 'pricing_master',
    label: 'Daftar Produk',
    shortLabel: 'Daftar Produk',
    description: 'Satu sumber data katalog DGOINKS untuk website, POS DGOINKS HUB, Affiliate, dan persediaan pusat.',
  },
  {
    id: 'pricing_wizard',
    label: 'Tambah Produk Baru',
    shortLabel: 'Tambah Produk',
    description: 'Formulir 7 langkah terpandu untuk membuat atau memperbarui produk fisik resmi PT AINK JAYA SEJAHTERA.',
  },
  {
    id: 'pricing_categories',
    label: 'Kategori Produk',
    shortLabel: 'Kategori',
    description: 'Pengelompokan katalog terpadu untuk website, POS Hub, dan target promosi.',
  },
  {
    id: 'pricing_brands',
    label: 'Merek dan Pemasok',
    shortLabel: 'Merek & Pemasok',
    description: 'Kelola merek resmi DGOINKS, merek mitra, pemasok bahan/barang, UMKM lokal, dan mitra konsinyasi.',
  },
  {
    id: 'pricing_sources',
    label: 'Sumber Produk',
    shortLabel: 'Sumber Produk',
    description: 'Klasifikasi produksi sendiri, pembelian pemasok, mitra UMKM lokal, dan titip jual konsinyasi.',
  },
  {
    id: 'pricing_suppliers',
    label: 'Data Pemasok & UMKM',
    shortLabel: 'Pemasok & UMKM',
    description: 'Registri resmi pemasok bahan/produk jadi, mitra UMKM, dan mitra konsinyasi.',
  },
  {
    id: 'pricing_hpp',
    label: 'HPP dan Biaya Modal',
    shortLabel: 'HPP & Biaya',
    description: 'Perhitungan HPP produksi sendiri (10 komponen), pembelian pemasok, UMKM ringkas, dan konsinyasi.',
  },
  {
    id: 'pricing_retail',
    label: 'Pengaturan Harga Jual',
    shortLabel: 'Pengaturan Harga',
    description: 'Sinkronisasi harga resmi pelanggan (Retail, Member, Reseller) ke Website dan POS Hub.',
  },
  {
    id: 'pricing_hub',
    label: 'Harga Pengadaan Hub',
    shortLabel: 'Harga Hub',
    description: 'Penetapan harga pengadaan stok Hub (standar 80% / margin Hub 20%) beserta jadwal berlaku.',
  },
  {
    id: 'pricing_calculator',
    label: 'Kalkulator Harga',
    shortLabel: 'Kalkulator',
    description: 'Simulasi interaktif margin Hub 20%, laba kotor pusat, komisi affiliate 5%, dan kontribusi bersih.',
  },
  {
    id: 'pricing_central_stock',
    label: 'Persediaan Gudang Pusat',
    shortLabel: 'Stok Pusat',
    description: 'Pemantauan stok tersedia, direservasi, rusak, kedaluwarsa, dan peringatan stok minimum Gudang Pusat.',
  },
  {
    id: 'pricing_hub_stock',
    label: 'Persediaan DGOINKS HUB',
    shortLabel: 'Stok Hub',
    description: 'Pemantauan saldo stok fisik per titik layanan DGOINKS HUB untuk mendukung POS dan pemenuhan pesanan.',
  },
  {
    id: 'pricing_stock_ledger',
    label: 'Mutasi Stok',
    shortLabel: 'Mutasi Stok',
    description: 'Buku besar permanen setiap pergerakan stok masuk, keluar, pengadaan Hub, rusak, dan kedaluwarsa.',
  },
  {
    id: 'pricing_stock_opname',
    label: 'Stok Opname',
    shortLabel: 'Stok Opname',
    description: 'Penghitungan fisik berkala Gudang Pusat & Hub, perhitungan selisih otomatis, dan persetujuan koreksi.',
  },
  {
    id: 'pricing_promos',
    label: 'Promosi dan Diskon',
    shortLabel: 'Promosi',
    description: 'Kampanye diskon terpusat dengan opsi beban PT AINK, DGOINKS HUB, atau skema bersama.',
  },
  {
    id: 'pricing_bundles',
    label: 'Paket dan Bundling Produk',
    shortLabel: 'Bundling',
    description: 'Penyusunan paket bundling resmi lintas kanal dengan validasi akumulasi HPP.',
  },
  {
    id: 'pricing_feasibility',
    label: 'Kelayakan Harga',
    shortLabel: 'Kelayakan Harga',
    description: 'Evaluasi 7 poin kelayakan harga jual, target margin Hub 20%, komisi Affiliate 5%, dan promo.',
  },
  {
    id: 'pricing_margins',
    label: 'Analisis Margin',
    shortLabel: 'Analisis Margin',
    description: 'Pemantauan kesehatan margin seluruh SKU, HPP belum terperinci, dan pengamanan profit PT AINK.',
  },
  {
    id: 'pricing_history',
    label: 'Riwayat Perubahan',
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
    description: 'Target margin Hub, komisi affiliate 5%, pembulatan harga, dan sakelar harga regional.',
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
