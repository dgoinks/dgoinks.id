import {
  ArrowLeftRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  PackagePlus,
  RefreshCw,
  Search,
  Store,
  Warehouse,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatHppCompletenessLabel,
  formatProductSourceTypeLabel,
  type PricingSubmenuId,
} from '../../../shared/centralPricing';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import {
  formatRp,
  type PricingBrandRow,
  type PricingWorkspacePayload,
} from './AdminPricingTypes';
import { ProductWizardModal } from './ProductWizardModal';

interface InventoryBalanceItem {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  priceAmount: number | null;
  variantId: string | null;
  variantName: string | null;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  warehouseType: string;
  quantityAvailable: number;
  quantityReserved: number;
  quantityIncoming: number;
  quantityOutgoing: number;
  quantityDamaged: number;
  quantityExpired: number;
  reorderThreshold: number;
  updatedAt: string;
}

interface InventoryMovementItem {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  variantName: string | null;
  warehouseId: string;
  warehouseName: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  stockOwnerType: string | null;
  reason: string | null;
  actorName: string | null;
  createdAt: string;
}

interface StockOpnameItemRow {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  systemQty: number;
  physicalQty: number;
  varianceQty: number;
  damagedQty: number;
  expiredQty: number;
  reason: string | null;
}

interface StockOpnameRecord {
  id: string;
  opnameNumber: string;
  locationScope: string;
  warehouseId: string;
  warehouseName: string;
  status: string;
  notes: string | null;
  countedByName: string | null;
  reviewedByName: string | null;
  reviewNotes: string | null;
  totalItemsCounted: number;
  totalVarianceQty: number;
  createdAt: string;
  items: StockOpnameItemRow[];
}

interface AdminPricingInventoryOpsPanelsProps {
  mode:
    | 'pricing_overview'
    | 'pricing_wizard'
    | 'pricing_brands'
    | 'pricing_central_stock'
    | 'pricing_hub_stock'
    | 'pricing_stock_ledger'
    | 'pricing_stock_opname';
  data: PricingWorkspacePayload;
  isSuperAdmin: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  onRefresh: () => Promise<void>;
  onSelectSubmenu: (id: PricingSubmenuId) => void;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  adjustment_increase: 'Penambahan Stok',
  adjustment_decrease: 'Pengurangan Stok',
  damage_expiry: 'Rusak / Kedaluwarsa',
  transfer_in: 'Mutasi Masuk',
  transfer_out: 'Mutasi Keluar',
  purchase_receive: 'Penerimaan Pembelian',
  order_reserve: 'Reservasi Pesanan',
  order_release: 'Pelepasan Reservasi',
  order_commit: 'Penjualan Keluar',
  pos_sale: 'Penjualan POS Hub',
  return_restock: 'Retur Layak Jual',
};

export function AdminPricingInventoryOpsPanels({
  mode,
  data,
  isSuperAdmin,
  canCreate,
  canUpdate,
  onRefresh,
  onSelectSubmenu,
  onFeedback,
}: AdminPricingInventoryOpsPanelsProps) {
  const [wizardOpen, setWizardOpen] = useState(false);

  // Brands state
  const [brandName, setBrandName] = useState('');
  const [brandCode, setBrandCode] = useState('');
  const [brandSlug, setBrandSlug] = useState('');
  const [brandDesc, setBrandDesc] = useState('');
  const [brandOwn, setBrandOwn] = useState(false);
  const [editingBrand, setEditingBrand] = useState<PricingBrandRow | null>(null);
  const [savingBrand, setSavingBrand] = useState(false);

  // Live Inventory Balances, Movements & Opnames
  const [balances, setBalances] = useState<InventoryBalanceItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovementItem[]>([]);
  const [opnames, setOpnames] = useState<StockOpnameRecord[]>([]);
  const [opsLoading, setOpsLoading] = useState(false);
  const [stockSearch, setStockSearch] = useState('');
  const [whFilter, setWhFilter] = useState('all');
  const [movTypeFilter, setMovTypeFilter] = useState('all');

  // Stock adjustment / damage / expiry form
  const [adjProdId, setAdjProdId] = useState(data.products[0]?.id ?? '');
  const [adjWhId, setAdjWhId] = useState(
    data.warehouses.find((w) => w.warehouseType !== 'dgoinks_hub')?.id ??
      data.warehouses[0]?.id ??
      'wh-main-central'
  );
  const [adjType, setAdjType] = useState<'adjustment_increase' | 'adjustment_decrease' | 'damage_expiry'>(
    'adjustment_increase'
  );
  const [adjCondition, setAdjCondition] = useState<'damaged' | 'expired'>('damaged');
  const [adjQty, setAdjQty] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [submittingAdj, setSubmittingAdj] = useState(false);

  // Stock opname creation sheet state
  const [opWhId, setOpWhId] = useState(
    data.warehouses.find((w) => w.warehouseType !== 'dgoinks_hub')?.id ??
      data.warehouses[0]?.id ??
      'wh-main-central'
  );
  const [opNotes, setOpNotes] = useState('');
  const [opRows, setOpRows] = useState<
    Array<{
      productId: string;
      productName: string;
      productSku: string | null;
      systemQty: number;
      physicalQty: string;
      damagedQty: string;
      expiredQty: string;
      reason: string;
    }>
  >([]);
  const [savingOpname, setSavingOpname] = useState(false);

  const needsOpsData =
    mode === 'pricing_overview' ||
    mode === 'pricing_central_stock' ||
    mode === 'pricing_hub_stock' ||
    mode === 'pricing_stock_ledger' ||
    mode === 'pricing_stock_opname';

  const loadInventoryData = useCallback(async () => {
    if (!needsOpsData) return;
    setOpsLoading(true);
    try {
      const [balRes, movRes, opnRes] = await Promise.all([
        apiFetch('/api/operations/inventory/balances', { credentials: 'same-origin' }),
        mode === 'pricing_stock_ledger'
          ? apiFetch('/api/operations/inventory/movements', { credentials: 'same-origin' })
          : Promise.resolve(null),
        mode === 'pricing_stock_opname' || mode === 'pricing_overview'
          ? apiFetch('/api/operations/stock-opnames', { credentials: 'same-origin' })
          : Promise.resolve(null),
      ]);
      if (balRes.ok) {
        const bJson = await balRes.json();
        setBalances((bJson.items ?? []) as InventoryBalanceItem[]);
      }
      if (movRes && movRes.ok) {
        const mJson = await movRes.json();
        setMovements((mJson.items ?? []) as InventoryMovementItem[]);
      }
      if (opnRes && opnRes.ok) {
        const oJson = await opnRes.json();
        setOpnames((oJson.items ?? []) as StockOpnameRecord[]);
      }
    } catch {
      // handled cleanly in UI state
    } finally {
      setOpsLoading(false);
    }
  }, [needsOpsData, mode]);

  useEffect(() => {
    void loadInventoryData();
  }, [loadInventoryData]);

  useEffect(() => {
    if (!adjProdId && data.products.length > 0) {
      setAdjProdId(data.products[0].id);
    }
  }, [data.products, adjProdId]);

  useEffect(() => {
    if (mode !== 'pricing_stock_opname') return;
    const whBalances = balances.filter((b) => b.warehouseId === opWhId);
    if (whBalances.length > 0) {
      setOpRows(
        whBalances.map((b) => ({
          productId: b.productId,
          productName: b.productName,
          productSku: b.productSku,
          systemQty: b.quantityAvailable,
          physicalQty: String(b.quantityAvailable),
          damagedQty: '0',
          expiredQty: '0',
          reason: '',
        }))
      );
    } else {
      setOpRows(
        data.products.slice(0, 12).map((p) => ({
          productId: p.id,
          productName: p.name,
          productSku: p.sku,
          systemQty: 0,
          physicalQty: '0',
          damagedQty: '0',
          expiredQty: '0',
          reason: '',
        }))
      );
    }
  }, [mode, opWhId, balances, data.products]);

  const brands = useMemo(() => data.brands ?? [], [data.brands]);

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBrand(true);
    try {
      const url = editingBrand
        ? `/api/admin/pricing/brands/${encodeURIComponent(editingBrand.id)}`
        : '/api/admin/pricing/brands';
      const res = await apiFetch(url, {
        method: editingBrand ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          name: brandName.trim(),
          code: brandCode.trim() || undefined,
          slug: brandSlug.trim() || brandName.trim(),
          description: brandDesc.trim() || null,
          isOwnBrand: brandOwn,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal menyimpan merek produk.');
        return;
      }
      onFeedback('success', json.message ?? 'Data merek berhasil disimpan.');
      setEditingBrand(null);
      setBrandName('');
      setBrandCode('');
      setBrandSlug('');
      setBrandDesc('');
      setBrandOwn(false);
      await onRefresh();
    } finally {
      setSavingBrand(false);
    }
  };

  const handleToggleBrand = async (b: PricingBrandRow) => {
    const res = await apiFetch(`/api/admin/pricing/brands/${encodeURIComponent(b.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status: b.status === 'active' ? 'inactive' : 'active' }),
    });
    const json = await res.json();
    if (!res.ok) {
      onFeedback('error', json.message ?? 'Gagal mengubah status merek.');
      return;
    }
    onFeedback('success', json.message ?? 'Status merek diperbarui.');
    await onRefresh();
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjProdId || !adjWhId) return;
    setSubmittingAdj(true);
    try {
      const res = await apiFetch('/api/operations/inventory/adjustments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId: adjProdId,
          warehouseId: adjWhId,
          movementType: adjType,
          conditionType: adjType === 'damage_expiry' ? adjCondition : undefined,
          quantity: Math.max(1, Math.floor(Number(adjQty || 1))),
          reason: adjReason.trim() || 'Penyesuaian stok operasional terpusat',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Penyesuaian stok ditolak.');
        return;
      }
      onFeedback('success', json.message ?? 'Penyesuaian stok dan mutasi berhasil dicatat.');
      setAdjReason('');
      await Promise.all([loadInventoryData(), onRefresh()]);
    } finally {
      setSubmittingAdj(false);
    }
  };

  if (mode === 'pricing_overview') {
    const hppUnsetCount = data.products.filter((p) => p.hppStatus === 'BELUM DIISI').length;
    const hppNotDetailedCount = data.products.filter(
      (p) => p.hppDetailStatus === 'BELUM_TERPERINCI' || p.hppCompletenessStatus === 'PROVISIONAL'
    ).length;
    const lowCentralBalances = balances.filter(
      (b) => b.warehouseType !== 'dgoinks_hub' && b.quantityAvailable <= b.reorderThreshold
    );
    const totalDamaged = data.products.reduce((s, p) => s + Number(p.damagedStock ?? 0), 0);
    const totalExpired = data.products.reduce((s, p) => s + Number(p.expiredStock ?? 0), 0);

    return (
      <div className="space-y-5 text-xs">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
          <div className="rounded-[16px] border border-[#B9DBA0] bg-[#EAF6E5] p-4">
            <p className="font-semibold text-[#174B3D]">Total Produk Fisik</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">{data.products.length}</p>
            <p className="mt-1 text-[11px] text-[#174B3D]/80">
              {data.marginSummary.totalActiveProducts} aktif ·{' '}
              {data.marginSummary.consignmentProductsCount ?? 0} konsinyasi
            </p>
          </div>
          <div className="rounded-[16px] border border-[#F6D58E] bg-[#FEF7E0] p-4">
            <p className="font-semibold text-[#9A5B00]">HPP Belum Terperinci</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#9A5B00]">
              {hppNotDetailedCount + hppUnsetCount}
            </p>
            <p className="mt-1 text-[11px] text-[#9A5B00]/90">
              {hppUnsetCount} belum diisi · {hppNotDetailedCount} sementara
            </p>
          </div>
          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <p className="font-semibold text-[#68716B]">Stok Menipis Gudang Pusat</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#171A18]">
              {lowCentralBalances.length}
            </p>
            <p className="mt-1 text-[11px] text-[#68716B]">
              Dari {balances.filter((b) => b.warehouseType !== 'dgoinks_hub').length} SKU tersimpan
            </p>
          </div>
          <div className="rounded-[16px] border border-[#F4CCD1] bg-[#FCEEEF] p-4">
            <p className="font-semibold text-[#9F303F]">Rusak &amp; Kedaluwarsa</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#9F303F]">
              {totalDamaged + totalExpired} unit
            </p>
            <p className="mt-1 text-[11px] text-[#9F303F]/90">
              {totalDamaged} rusak · {totalExpired} kedaluwarsa
            </p>
          </div>
        </div>

        <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#171A18]">
                Aksi Cepat Manajemen Produk, Harga &amp; Persediaan
              </h3>
              <p className="text-[11px] text-[#68716B]">
                Satu sumber data resmi PT AINK JAYA SEJAHTERA untuk website, POS Hub, dan komisi Affiliate 5%.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canCreate ? (
                <Button type="button" variant="primary" size="sm" onClick={() => setWizardOpen(true)}>
                  <PackagePlus className="h-4 w-4" aria-hidden="true" />
                  <span>Tambah Produk 7 Langkah</span>
                </Button>
              ) : null}
              <Button type="button" variant="outline" size="sm" onClick={() => onSelectSubmenu('pricing_master')}>
                Daftar Produk
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => onSelectSubmenu('pricing_central_stock')}>
                Persediaan Pusat
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => onSelectSubmenu('pricing_stock_opname')}>
                Stok Opname
              </Button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 pt-1">
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2">
              <p className="font-display text-xs font-bold text-[#171A18]">
                Peringatan Harga &amp; Kelayakan Margin
              </p>
              {data.products.filter((p) => p.eligibility.status !== 'LAYAK').slice(0, 5).length === 0 ? (
                <p className="text-[#174B3D] font-medium">
                  Seluruh SKU saat ini memenuhi target margin Hub 20% dan kontribusi PT AINK.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {data.products
                    .filter((p) => p.eligibility.status !== 'LAYAK')
                    .slice(0, 5)
                    .map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#171A18]">{p.name}</p>
                          <p className="font-mono text-[11px] text-[#68716B]">
                            {p.sku || '-'} · {formatHppCompletenessLabel(p.hppCompletenessStatus)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            p.eligibility.status === 'PERLU_TINJAUAN'
                              ? 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                          }`}
                        >
                          {p.eligibility.status}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2">
              <p className="font-display text-xs font-bold text-[#171A18]">
                Peringatan Stok Minimum Gudang Pusat
              </p>
              {opsLoading ? (
                <p className="text-[#68716B]">Memeriksa saldo gudang...</p>
              ) : lowCentralBalances.length === 0 ? (
                <p className="text-[#174B3D] font-medium">
                  Tidak ada SKU Gudang Pusat di bawah ambang stok minimum.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {lowCentralBalances.slice(0, 5).map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-2 rounded-[10px] border border-[#F6D58E] bg-[#FFFFFF] px-3 py-2 tabular-nums"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#171A18]">{b.productName}</p>
                        <p className="text-[11px] text-[#68716B]">
                          {b.warehouseName} · Ambang {b.reorderThreshold} unit
                        </p>
                      </div>
                      <span className="font-mono font-bold text-[#9F303F]">
                        {b.quantityAvailable} unit
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <ProductWizardModal
          open={wizardOpen}
          editingProduct={null}
          data={data}
          isSuperAdmin={isSuperAdmin}
          onClose={() => setWizardOpen(false)}
          onSaved={async (msg) => {
            onFeedback('success', msg);
            await Promise.all([onRefresh(), loadInventoryData()]);
          }}
        />
      </div>
    );
  }

  if (mode === 'pricing_wizard') {
    return (
      <div className="space-y-4 text-xs">
        <div className="rounded-[18px] border border-[#B9DBA0] bg-[#EAF6E5] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-[#174B3D]">
              Formulir Tambah Produk Fisik 7 Langkah
            </h3>
            <p className="text-[#174B3D]/90 max-w-2xl">
              Lengkapi identitas produk fisik, foto &amp; deskripsi, sumber pengadaan (Produksi Sendiri, Pemasok, UMKM, atau Konsinyasi), HPP transparan, harga jual &amp; harga Hub (80%/20%), serta stok awal dalam satu alur.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {canCreate ? (
              <Button type="button" variant="primary" size="md" onClick={() => setWizardOpen(true)}>
                <PackagePlus className="h-4 w-4" aria-hidden="true" />
                <span>Buka Formulir 7 Langkah</span>
              </Button>
            ) : null}
            <Button type="button" variant="outline" size="md" onClick={() => onSelectSubmenu('pricing_master')}>
              Lihat Daftar Produk
            </Button>
          </div>
        </div>

        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5">
          <p className="font-display text-sm font-bold text-[#171A18]">
            Produk Terbaru dalam Satu Katalog Resmi ({data.products.length} Produk)
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {data.products.slice(0, 6).map((p) => (
              <div
                key={p.id}
                className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 space-y-1 tabular-nums"
              >
                <p className="truncate font-semibold text-[#171A18]">{p.name}</p>
                <p className="font-mono text-[11px] text-[#68716B]">
                  {p.sku || '-'} · {formatProductSourceTypeLabel(p.sourceType)}
                </p>
                <p className="font-mono text-xs font-bold text-[#174B3D]">
                  Jual {formatRp(p.retailPrice)} · Hub {formatRp(p.hubPrice)}
                </p>
              </div>
            ))}
          </div>
        </div>

        <ProductWizardModal
          open={wizardOpen}
          editingProduct={null}
          data={data}
          isSuperAdmin={isSuperAdmin}
          onClose={() => setWizardOpen(false)}
          onSaved={async (msg) => {
            onFeedback('success', msg);
            await onRefresh();
          }}
        />
      </div>
    );
  }

  if (mode === 'pricing_brands') {
    return (
      <div className="space-y-5 text-xs">
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7 space-y-3">
            <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2">
                  <Award className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                  <span>Registri Merek Resmi &amp; Merek Mitra ({brands.length})</span>
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onSelectSubmenu('pricing_suppliers')}
                >
                  Kelola Pemasok &amp; UMKM ({data.suppliers.length})
                </Button>
              </div>

              {brands.length === 0 ? (
                <p className="py-6 text-center text-[#68716B]">Belum ada data merek terdaftar.</p>
              ) : (
                <div className="space-y-2">
                  {brands.map((b) => {
                    const count = data.products.filter(
                      (p) => p.brandId === b.id || p.brandName === b.name
                    ).length;
                    return (
                      <div
                        key={b.id}
                        className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 flex flex-wrap items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                b.isOwnBrand
                                  ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                                  : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18]'
                              }`}
                            >
                              {b.isOwnBrand ? 'Merek Internal PT AINK' : 'Merek Mitra'}
                            </span>
                            <span className="font-mono text-[11px] text-[#68716B]">{b.code}</span>
                            <span className="text-[11px] text-[#68716B]">· {count} produk</span>
                          </div>
                          <p className="font-display text-sm font-bold text-[#171A18]">{b.name}</p>
                          {b.description ? (
                            <p className="text-[11px] text-[#68716B]">{b.description}</p>
                          ) : null}
                        </div>
                        {canUpdate ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBrand(b);
                                setBrandName(b.name);
                                setBrandCode(b.code);
                                setBrandSlug(b.slug);
                                setBrandDesc(b.description ?? '');
                                setBrandOwn(b.isOwnBrand);
                              }}
                              className="min-h-[34px] rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 font-semibold text-[#174B3D] cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleBrand(b)}
                              className="min-h-[34px] rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 font-semibold text-[#68716B] cursor-pointer"
                            >
                              {b.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <form
            onSubmit={handleSaveBrand}
            className="min-w-0 lg:col-span-5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3 self-start"
          >
            <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-2.5">
              <h3 className="font-display text-sm font-bold text-[#171A18]">
                {editingBrand ? `Edit Merek: ${editingBrand.name}` : 'Tambah Merek Produk Baru'}
              </h3>
              {editingBrand ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingBrand(null);
                    setBrandName('');
                    setBrandCode('');
                    setBrandSlug('');
                    setBrandDesc('');
                    setBrandOwn(false);
                  }}
                  className="text-[11px] font-semibold text-[#68716B] cursor-pointer"
                >
                  Batal
                </button>
              ) : null}
            </div>
            <div>
              <label htmlFor="brd-name" className="block font-semibold text-[#171A18]">
                Nama Merek *
              </label>
              <input
                id="brd-name"
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Contoh: DGOINKS Natural / Koperasi Tani"
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="brd-code" className="block font-semibold text-[#171A18]">
                  Kode Merek
                </label>
                <input
                  id="brd-code"
                  value={brandCode}
                  onChange={(e) => setBrandCode(e.target.value.toUpperCase())}
                  placeholder="Otomatis"
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
                />
              </div>
              <div>
                <label htmlFor="brd-slug" className="block font-semibold text-[#171A18]">
                  Slug URL
                </label>
                <input
                  id="brd-slug"
                  value={brandSlug}
                  onChange={(e) => setBrandSlug(e.target.value)}
                  placeholder="otomatis"
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
                />
              </div>
            </div>
            <div>
              <label htmlFor="brd-desc" className="block font-semibold text-[#171A18]">
                Keterangan Merek
              </label>
              <textarea
                id="brd-desc"
                rows={2}
                value={brandDesc}
                onChange={(e) => setBrandDesc(e.target.value)}
                className="mt-1 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5"
              />
            </div>
            <label className="flex items-center gap-2 font-semibold text-[#171A18] cursor-pointer">
              <input
                type="checkbox"
                checked={brandOwn}
                onChange={(e) => setBrandOwn(e.target.checked)}
                className="h-4 w-4 accent-[#174B3D]"
              />
              <span>Merek Internal Milik PT AINK JAYA SEJAHTERA</span>
            </label>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              fullWidth
              disabled={savingBrand || (!canCreate && !editingBrand)}
            >
              {savingBrand ? 'Menyimpan...' : editingBrand ? 'Simpan Perubahan Merek' : 'Simpan Merek'}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  if (mode === 'pricing_central_stock' || mode === 'pricing_hub_stock') {
    const isHub = mode === 'pricing_hub_stock';
    const scopedBalances = balances.filter((b) =>
      isHub ? b.warehouseType === 'dgoinks_hub' : b.warehouseType !== 'dgoinks_hub'
    );
    const scopedWarehouses = data.warehouses.filter((w) =>
      isHub ? w.warehouseType === 'dgoinks_hub' : w.warehouseType !== 'dgoinks_hub'
    );

    const filteredBalances = scopedBalances.filter((b) => {
      if (whFilter !== 'all' && b.warehouseId !== whFilter) return false;
      const q = stockSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        b.productName.toLowerCase().includes(q) ||
        String(b.productSku ?? '').toLowerCase().includes(q) ||
        b.warehouseName.toLowerCase().includes(q)
      );
    });

    return (
      <div className="space-y-4 text-xs">
        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
              {isHub ? <Store className="h-5 w-5" /> : <Warehouse className="h-5 w-5" />}
            </span>
            <div>
              <h3 className="font-display text-sm font-bold text-[#171A18]">
                {isHub ? 'Persediaan Fisik DGOINKS HUB' : 'Persediaan Gudang Pusat PT AINK'}
              </h3>
              <p className="text-[11px] text-[#68716B]">
                Menampilkan {filteredBalances.length} baris saldo persediaan fisik nyata secara real-time.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#68716B]" />
              <input
                type="search"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Cari SKU / produk..."
                className="min-h-[38px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] pl-8 pr-3"
              />
            </div>
            <select
              aria-label="Filter gudang"
              value={whFilter}
              onChange={(e) => setWhFilter(e.target.value)}
              className="min-h-[38px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            >
              <option value="all">{isHub ? 'Semua Titik HUB' : 'Semua Gudang Pusat'}</option>
              {scopedWarehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadInventoryData()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Muat Ulang</span>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-8 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">SKU &amp; Produk</th>
                  <th className="px-3.5 py-2.5 font-semibold">Lokasi Gudang</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Tersedia</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Direservasi</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Rusak / Exp</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
                {filteredBalances.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#68716B]">
                      {opsLoading ? 'Memuat saldo persediaan...' : 'Belum ada saldo stok tercatat pada lokasi ini.'}
                    </td>
                  </tr>
                ) : (
                  filteredBalances.map((b) => {
                    const isLow = b.quantityAvailable <= b.reorderThreshold;
                    return (
                      <tr key={b.id} className="hover:bg-[#F8FAF8]">
                        <td className="px-3.5 py-2.5">
                          <p className="font-semibold text-[#171A18]">{b.productName}</p>
                          <p className="font-mono text-[11px] text-[#68716B]">{b.productSku || '-'}</p>
                        </td>
                        <td className="px-3.5 py-2.5 text-[#171A18]">{b.warehouseName}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#174B3D]">
                          {b.quantityAvailable}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-[#68716B]">
                          {b.quantityReserved}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-[#9F303F]">
                          {b.quantityDamaged} / {b.quantityExpired}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              b.quantityAvailable <= 0
                                ? 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                                : isLow
                                  ? 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                                  : 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                            }`}
                          >
                            {b.quantityAvailable <= 0 ? 'Habis' : isLow ? 'Menipis' : 'Aman'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleSubmitAdjustment}
            className="min-w-0 lg:col-span-4 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3 self-start"
          >
            <h4 className="font-display text-sm font-bold text-[#171A18] border-b border-[#E7EBE8] pb-2">
              Koreksi Stok &amp; Catat Rusak / Kedaluwarsa
            </h4>
            <div>
              <label htmlFor="adj-prod" className="block font-semibold text-[#171A18]">
                Produk
              </label>
              <select
                id="adj-prod"
                value={adjProdId}
                onChange={(e) => setAdjProdId(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku || '-'} · {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="adj-wh" className="block font-semibold text-[#171A18]">
                Lokasi Gudang
              </label>
              <select
                id="adj-wh"
                value={adjWhId}
                onChange={(e) => setAdjWhId(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                {(scopedWarehouses.length > 0 ? scopedWarehouses : data.warehouses).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="adj-type" className="block font-semibold text-[#171A18]">
                  Jenis Mutasi
                </label>
                <select
                  id="adj-type"
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value as any)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2"
                >
                  <option value="adjustment_increase">Tambah Stok (+)</option>
                  <option value="adjustment_decrease">Kurangi Stok (-)</option>
                  <option value="damage_expiry">Rusak / Kedaluwarsa</option>
                </select>
              </div>
              <div>
                <label htmlFor="adj-qty" className="block font-semibold text-[#171A18]">
                  Jumlah Unit
                </label>
                <input
                  id="adj-qty"
                  type="number"
                  min={1}
                  required
                  value={adjQty}
                  onChange={(e) => setAdjQty(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
                />
              </div>
            </div>
            {adjType === 'damage_expiry' ? (
              <div>
                <label htmlFor="adj-cond" className="block font-semibold text-[#171A18]">
                  Kategori Kondisi
                </label>
                <select
                  id="adj-cond"
                  value={adjCondition}
                  onChange={(e) => setAdjCondition(e.target.value as 'damaged' | 'expired')}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                >
                  <option value="damaged">Barang Rusak (Damaged)</option>
                  <option value="expired">Barang Kedaluwarsa (Expired)</option>
                </select>
              </div>
            ) : null}
            <div>
              <label htmlFor="adj-reason" className="block font-semibold text-[#171A18]">
                Alasan Mutasi *
              </label>
              <input
                id="adj-reason"
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Contoh: Batch produksi masuk / barang rusak pengiriman"
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
            <Button type="submit" variant="primary" size="sm" fullWidth disabled={submittingAdj || !canUpdate}>
              {submittingAdj ? 'Menyimpan...' : 'Catat Penyesuaian Stok'}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  if (mode === 'pricing_stock_ledger') {
    const filteredMovements = movements.filter((m) => {
      if (whFilter !== 'all' && m.warehouseId !== whFilter) return false;
      if (movTypeFilter !== 'all' && m.movementType !== movTypeFilter) return false;
      const q = stockSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        m.productName.toLowerCase().includes(q) ||
        String(m.productSku ?? '').toLowerCase().includes(q) ||
        String(m.reason ?? '').toLowerCase().includes(q)
      );
    });

    return (
      <div className="space-y-4 text-xs">
        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <h3 className="font-display text-sm font-bold text-[#171A18]">
              Buku Besar Mutasi Stok Permanen ({filteredMovements.length})
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
              placeholder="Cari produk atau alasan..."
              className="min-h-[38px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
            <select
              aria-label="Filter gudang mutasi"
              value={whFilter}
              onChange={(e) => setWhFilter(e.target.value)}
              className="min-h-[38px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            >
              <option value="all">Semua Gudang</option>
              {data.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter jenis mutasi"
              value={movTypeFilter}
              onChange={(e) => setMovTypeFilter(e.target.value)}
              className="min-h-[38px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            >
              <option value="all">Semua Jenis Mutasi</option>
              {Object.entries(MOVEMENT_TYPE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left">
            <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Waktu</th>
                <th className="px-3.5 py-2.5 font-semibold">Produk</th>
                <th className="px-3.5 py-2.5 font-semibold">Gudang</th>
                <th className="px-3.5 py-2.5 font-semibold">Jenis Mutasi</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Delta</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Sebelum → Sesudah</th>
                <th className="px-3.5 py-2.5 font-semibold">Keterangan &amp; Pelaksana</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
              {filteredMovements.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#68716B]">
                    {opsLoading ? 'Memuat buku besar mutasi...' : 'Belum ada catatan mutasi stok.'}
                  </td>
                </tr>
              ) : (
                filteredMovements.map((m) => (
                  <tr key={m.id} className="hover:bg-[#F8FAF8]">
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#68716B] whitespace-nowrap">
                      {m.createdAt.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <p className="font-semibold text-[#171A18]">{m.productName}</p>
                      <p className="font-mono text-[11px] text-[#68716B]">{m.productSku || '-'}</p>
                    </td>
                    <td className="px-3.5 py-2.5 text-[#171A18]">{m.warehouseName}</td>
                    <td className="px-3.5 py-2.5">
                      {MOVEMENT_TYPE_LABELS[m.movementType] ?? m.movementType}
                    </td>
                    <td
                      className={`px-3.5 py-2.5 text-right font-mono font-bold ${
                        m.quantityDelta >= 0 ? 'text-[#174B3D]' : 'text-[#9F303F]'
                      }`}
                    >
                      {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-[#68716B]">
                      {m.quantityBefore} → <strong className="text-[#171A18]">{m.quantityAfter}</strong>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <p className="text-[#171A18]">{m.reason || '-'}</p>
                      {m.actorName ? (
                        <p className="text-[10px] text-[#68716B]">Oleh: {m.actorName}</p>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // pricing_stock_opname
  const handleCreateOpname = async (submitImmediately: boolean) => {
    if (!opWhId || opRows.length === 0) return;
    setSavingOpname(true);
    try {
      const res = await apiFetch('/api/operations/stock-opnames', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          warehouseId: opWhId,
          notes: opNotes.trim() || null,
          submitImmediately,
          items: opRows.map((r) => ({
            productId: r.productId,
            physicalQty: Math.max(0, Math.floor(Number(r.physicalQty || 0))),
            damagedQty: Math.max(0, Math.floor(Number(r.damagedQty || 0))),
            expiredQty: Math.max(0, Math.floor(Number(r.expiredQty || 0))),
            reason: r.reason.trim() || null,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal menyimpan stok opname.');
        return;
      }
      onFeedback('success', json.message ?? 'Lembar stok opname tersimpan.');
      setOpNotes('');
      await loadInventoryData();
    } finally {
      setSavingOpname(false);
    }
  };

  const handleSubmitOpname = async (id: string) => {
    const res = await apiFetch(`/api/operations/stock-opnames/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const json = await res.json();
    if (!res.ok) {
      onFeedback('error', json.message ?? 'Gagal mengajukan stok opname.');
      return;
    }
    onFeedback('success', json.message ?? 'Stok opname diajukan.');
    await loadInventoryData();
  };

  const handleReviewOpname = async (id: string, decision: 'approve' | 'reject') => {
    const res = await apiFetch(`/api/operations/stock-opnames/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ decision }),
    });
    const json = await res.json();
    if (!res.ok) {
      onFeedback('error', json.message ?? 'Gagal memproses keputusan stok opname.');
      return;
    }
    onFeedback('success', json.message ?? 'Stok opname diperbarui.');
    await Promise.all([loadInventoryData(), onRefresh()]);
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-6 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3.5">
          <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-2.5">
            <h3 className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span>Buat Lembar Stok Opname Fisik</span>
            </h3>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor="opn-wh" className="block font-semibold text-[#171A18]">
                Pilih Lokasi (Gudang Pusat / DGOINKS HUB)
              </label>
              <select
                id="opn-wh"
                value={opWhId}
                onChange={(e) => setOpWhId(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                {data.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.warehouseType === 'dgoinks_hub' ? 'HUB' : 'Pusat'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="opn-notes" className="block font-semibold text-[#171A18]">
                Catatan Pemeriksaan
              </label>
              <input
                id="opn-notes"
                value={opNotes}
                onChange={(e) => setOpNotes(e.target.value)}
                placeholder="Opname rutin bulanan..."
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto rounded-[12px] border border-[#E7EBE8] divide-y divide-[#E7EBE8] tabular-nums">
            {opRows.map((row, idx) => {
              const phys = Math.max(0, Math.floor(Number(row.physicalQty || 0)));
              const variance = phys - row.systemQty;
              return (
                <div key={row.productId} className="p-2.5 bg-[#FFFFFF] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#171A18]">{row.productName}</p>
                      <p className="font-mono text-[10px] text-[#68716B]">
                        {row.productSku || '-'} · Sistem: {row.systemQty}
                      </p>
                    </div>
                    <span
                      className={`font-mono font-bold text-[11px] ${
                        variance === 0
                          ? 'text-[#174B3D]'
                          : variance > 0
                            ? 'text-[#174B3D]'
                            : 'text-[#9F303F]'
                      }`}
                    >
                      Selisih: {variance >= 0 ? `+${variance}` : variance}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="text-[10px] text-[#68716B]">
                      Fisik Layak
                      <input
                        type="number"
                        min={0}
                        value={row.physicalQty}
                        onChange={(e) =>
                          setOpRows((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, physicalQty: e.target.value } : x))
                          )
                        }
                        className="mt-0.5 min-h-[32px] w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 font-mono text-[#171A18]"
                      />
                    </label>
                    <label className="text-[10px] text-[#68716B]">
                      Rusak
                      <input
                        type="number"
                        min={0}
                        value={row.damagedQty}
                        onChange={(e) =>
                          setOpRows((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, damagedQty: e.target.value } : x))
                          )
                        }
                        className="mt-0.5 min-h-[32px] w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 font-mono text-[#171A18]"
                      />
                    </label>
                    <label className="text-[10px] text-[#68716B]">
                      Kedaluwarsa
                      <input
                        type="number"
                        min={0}
                        value={row.expiredQty}
                        onChange={(e) =>
                          setOpRows((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, expiredQty: e.target.value } : x))
                          )
                        }
                        className="mt-0.5 min-h-[32px] w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 font-mono text-[#171A18]"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2 justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={savingOpname || !canUpdate || opRows.length === 0}
              onClick={() => void handleCreateOpname(false)}
            >
              Simpan Draf Opname
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={savingOpname || !canUpdate || opRows.length === 0}
              onClick={() => void handleCreateOpname(true)}
            >
              Simpan &amp; Ajukan Koreksi
            </Button>
          </div>
        </div>

        <div className="min-w-0 lg:col-span-6 space-y-3">
          {opnames.length === 0 ? (
            <div className="rounded-[16px] border border-dashed border-[#E7EBE8] bg-[#FFFFFF] p-6 text-center text-[#68716B]">
              Belum ada catatan stok opname.
            </div>
          ) : (
            opnames.map((op) => (
              <div
                key={op.id}
                className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5 tabular-nums"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono font-bold text-[#174B3D]">{op.opnameNumber}</p>
                    <p className="font-display text-sm font-bold text-[#171A18]">{op.warehouseName}</p>
                    <p className="text-[11px] text-[#68716B]">
                      {op.locationScope === 'hub' ? 'DGOINKS HUB' : 'Gudang Pusat'} · {op.totalItemsCounted}{' '}
                      SKU · Total Selisih: {op.totalVarianceQty >= 0 ? `+${op.totalVarianceQty}` : op.totalVarianceQty}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                      op.status === 'approved'
                        ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                        : op.status === 'submitted'
                          ? 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                          : op.status === 'rejected'
                            ? 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                            : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]'
                    }`}
                  >
                    {op.status.toUpperCase()}
                  </span>
                </div>

                {op.notes ? <p className="text-[11px] text-[#68716B]">{op.notes}</p> : null}

                {op.status === 'draft' && canUpdate ? (
                  <div className="flex justify-end">
                    <Button type="button" variant="outline" size="sm" onClick={() => void handleSubmitOpname(op.id)}>
                      Ajukan Persetujuan
                    </Button>
                  </div>
                ) : null}

                {op.status === 'submitted' && canUpdate ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleReviewOpname(op.id, 'reject')}
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tolak</span>
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => void handleReviewOpname(op.id, 'approve')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Setujui &amp; Sesuaikan Saldo</span>
                    </Button>
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
