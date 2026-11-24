import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  ClipboardList,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatCurrencyAmount,
  type ProductCategoryRecord,
} from '../../shared/ecosystem';
import {
  formatMovementTypeLabel,
  formatWarehouseTypeLabel,
  type WarehouseType,
} from '../../shared/operations';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface DashboardKpis {
  totalProducts: number;
  activeProducts: number;
  totalWarehouses: number;
  totalUnitsAvailable: number;
  totalUnitsReserved: number;
  totalUnitsIncoming: number;
  lowStockCount: number;
  outOfStockCount: number;
  inventoryValuationAmount: number;
  totalOrders: number;
  pendingOrders: number;
  processingOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  totalSalesAmount: number;
  openPurchaseOrders: number;
  pendingTransfers: number;
  openReturns: number;
}

interface WarehouseBreakdownRow {
  warehouseId: string;
  code: string;
  name: string;
  warehouseType: WarehouseType;
  available: number;
  reserved: number;
  incoming: number;
}

interface DailySeriesRow {
  date: string;
  inbound: number;
  outbound: number;
  ordersCount: number;
  salesAmount: number;
}

interface RecentMovementRow {
  id: string;
  productName: string;
  sku: string | null;
  warehouseName: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  reason: string;
  createdAt: string;
}

interface LowStockRow {
  id: string;
  productId: string;
  productName: string;
  sku: string | null;
  warehouseName: string;
  quantityAvailable: number;
  reorderThreshold: number;
}

interface OperationsDashboardPanelProps {
  onJumpTab?: (tab: string) => void;
}

export function OperationsDashboardPanel({ onJumpTab }: OperationsDashboardPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const locale = language === 'id' ? 'id-ID' : 'en-US';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [warehouseBreakdown, setWarehouseBreakdown] = useState<WarehouseBreakdownRow[]>([]);
  const [dailySeries, setDailySeries] = useState<DailySeriesRow[]>([]);
  const [recentActivities, setRecentActivities] = useState<RecentMovementRow[]>([]);
  const [lowStockItems, setLowStockItems] = useState<LowStockRow[]>([]);
  const [categories, setCategories] = useState<ProductCategoryRecord[]>([]);

  // Filters
  const [warehouseId, setWarehouseId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [activityFilter, setActivityFilter] = useState<'all' | 'inbound' | 'outbound'>('all');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (warehouseId) qs.set('warehouseId', warehouseId);
      if (categoryId) qs.set('categoryId', categoryId);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const [dashRes, catRes] = await Promise.all([
        apiFetch(`/api/operations/dashboard?${qs.toString()}`, { credentials: 'same-origin' }),
        apiFetch('/api/admin/categories', { credentials: 'same-origin' }),
      ]);
      const dashData = await dashRes.json();
      const catData = await catRes.json().catch(() => ({ items: [] }));

      if (!dashRes.ok) {
        setError(
          dashData.message ??
            bi('Gagal memuat analitik operasional.', 'Unable to load operations analytics.')
        );
        return;
      }

      setKpis(dashData.kpis ?? null);
      setWarehouseBreakdown(
        Array.isArray(dashData.warehouseBreakdown) ? dashData.warehouseBreakdown : []
      );
      setDailySeries(Array.isArray(dashData.dailySeries) ? dashData.dailySeries : []);
      setRecentActivities(Array.isArray(dashData.recentActivities) ? dashData.recentActivities : []);
      setLowStockItems(Array.isArray(dashData.lowStockItems) ? dashData.lowStockItems : []);
      setCategories(Array.isArray(catData.items) ? catData.items : []);
    } catch {
      setError(
        bi(
          'Tidak dapat terhubung ke layanan analitik operasional.',
          'Unable to connect to operations analytics endpoint.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [warehouseId, categoryId, dateFrom, dateTo]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const filteredActivities = useMemo(() => {
    return recentActivities.filter((a) => {
      if (activityFilter === 'inbound') return a.quantityDelta > 0;
      if (activityFilter === 'outbound') return a.quantityDelta < 0;
      return true;
    });
  }, [recentActivities, activityFilter]);

  const maxWarehouseUnits = useMemo(() => {
    return Math.max(1, ...warehouseBreakdown.map((w) => w.available + w.reserved));
  }, [warehouseBreakdown]);

  const maxDailyVolume = useMemo(() => {
    return Math.max(1, ...dailySeries.map((d) => Math.max(d.inbound, d.outbound)));
  }, [dailySeries]);

  if (loading && !kpis) {
    return <LoadingState rows={4} />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={loadDashboard} />;
  }

  if (!kpis) {
    return null;
  }

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <Card padding="sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#28643B]">
              {bi('Analitik Operasional Real-Time', 'Real-Time Operations Analytics')}
            </p>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi(
                'Ringkasan Inventaris, Gudang & Pesanan',
                'Inventory, Warehouse & Order Overview'
              )}
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-end">
            <div>
              <label htmlFor="dash-wh-filter" className="block text-[11px] font-medium text-[#5A695E]">
                {bi('Gudang', 'Warehouse')}
              </label>
              <select
                id="dash-wh-filter"
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B]"
              >
                <option value="">{bi('Semua Gudang', 'All Warehouses')}</option>
                {warehouseBreakdown.map((w) => (
                  <option key={w.warehouseId} value={w.warehouseId}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="dash-cat-filter" className="block text-[11px] font-medium text-[#5A695E]">
                {bi('Kategori', 'Category')}
              </label>
              <select
                id="dash-cat-filter"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B]"
              >
                <option value="">{bi('Semua Kategori', 'All Categories')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="dash-from" className="block text-[11px] font-medium text-[#5A695E]">
                {bi('Dari', 'From')}
              </label>
              <input
                id="dash-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B]"
              />
            </div>

            <div>
              <label htmlFor="dash-to" className="block text-[11px] font-medium text-[#5A695E]">
                {bi('Sampai', 'To')}
              </label>
              <input
                id="dash-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B]"
              />
            </div>

            <div className="col-span-2 sm:col-span-1">
              <Button variant="outline" size="sm" onClick={loadDashboard} disabled={loading}>
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{bi('Muat Ulang', 'Refresh')}</span>
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Low Stock Operational Alert Banner */}
      {kpis.lowStockCount > 0 || kpis.outOfStockCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#D8C49A] bg-[#FFF5DD] px-4 py-3 text-xs text-[#8F5810]">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong className="font-semibold">{bi('Perhatian Stok Menipis:', 'Restock Attention:')}</strong>{' '}
              {bi(
                `${kpis.lowStockCount} baris SKU berada di atau bawah ambang batas isi ulang dan ${kpis.outOfStockCount} baris stok habis.`,
                `${kpis.lowStockCount} SKU balance line(s) at or below reorder threshold and ${kpis.outOfStockCount} out-of-stock balance line(s).`
              )}
            </span>
          </div>
          {onJumpTab ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onJumpTab('operations_inventory')}
            >
              {bi('Periksa Level Stok', 'Inspect Stock Levels')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Top 4 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card padding="md">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#5A695E]">
              {bi('Unit Stok Tersedia', 'Available Stock Units')}
            </p>
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#DDF2C5] text-[#28643B]">
              <Boxes className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {kpis.totalUnitsAvailable.toLocaleString(locale)}
          </p>
          <p className="mt-1 text-[11px] text-[#5A695E] tabular-nums">
            {kpis.totalUnitsReserved.toLocaleString(locale)} {bi('dicadangkan', 'reserved')} ·{' '}
            {kpis.totalUnitsIncoming.toLocaleString(locale)} {bi('masuk', 'incoming')}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#5A695E]">
              {bi('Valuasi Inventaris', 'Inventory Valuation')}
            </p>
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#ECF9FE] text-[#2D5AB8]">
              <TrendingUp className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {formatCurrencyAmount(kpis.inventoryValuationAmount, 'IDR') ?? 'Rp 0'}
          </p>
          <p className="mt-1 text-[11px] text-[#5A695E] tabular-nums">
            {kpis.activeProducts} {bi('aktif dari', 'active of')} {kpis.totalProducts}{' '}
            {bi('SKU katalog', 'catalog SKUs')}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#5A695E]">
              {bi('Pesanan & Penjualan Kotor', 'Orders & Gross Sales')}
            </p>
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#DDF2C5] text-[#28643B]">
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {formatCurrencyAmount(kpis.totalSalesAmount, 'IDR') ?? 'Rp 0'}
          </p>
          <p className="mt-1 text-[11px] text-[#5A695E] tabular-nums">
            {kpis.totalOrders} {bi('pesanan', 'orders')} ({kpis.pendingOrders}{' '}
            {bi('menunggu', 'pending')} · {kpis.completedOrders} {bi('selesai', 'completed')})
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#5A695E]">
              {bi('Alur Operasional Terbuka', 'Open Ops Pipeline')}
            </p>
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#F8F5FD] text-[#5C3A92]">
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {kpis.openPurchaseOrders + kpis.pendingTransfers + kpis.openReturns}
          </p>
          <p className="mt-1 text-[11px] text-[#5A695E] tabular-nums">
            {kpis.openPurchaseOrders} {bi('PO', 'POs')} · {kpis.pendingTransfers}{' '}
            {bi('transfer', 'transfers')} · {kpis.openReturns} {bi('retur', 'returns')}
          </p>
        </Card>
      </div>

      {/* Analytic Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-6">
          <Card padding="lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Aktivitas Stok Masuk vs Keluar', 'Inbound vs Outbound Stock Activity')}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi(
                    'Perubahan kuantitas harian yang tercatat di buku besar pergerakan inventaris.',
                    'Daily quantity deltas recorded in the inventory movements ledger.'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[#5A695E]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#5FB83C]" /> {bi('Masuk', 'Inbound')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#28643B]" /> {bi('Keluar', 'Outbound')}
                </span>
              </div>
            </div>

            {dailySeries.length === 0 ? (
              <div className="mt-5">
                <EmptyState
                  title={bi('Belum Ada Pergerakan Stok Tercatat', 'No Recorded Stock Movements Yet')}
                  description={bi(
                    'Setelah penerimaan pembelian, penyesuaian, transfer, atau pengiriman terjadi, grafik harian akan tampil di sini secara otomatis.',
                    'Once purchase receipts, adjustments, transfers, or dispatches occur, daily activity bars will render here automatically.'
                  )}
                />
              </div>
            ) : (
              <div className="mt-5">
                <svg
                  viewBox="0 0 560 190"
                  className="w-full h-48 overflow-visible"
                  role="img"
                  aria-label={bi(
                    'Grafik aktivitas harian stok masuk dan keluar',
                    'Daily inbound and outbound inventory activity chart'
                  )}
                >
                  {[0, 0.5, 1].map((ratio) => {
                    const y = 148 - ratio * 120;
                    const labelVal = Math.round(maxDailyVolume * ratio);
                    return (
                      <g key={ratio}>
                        <line
                          x1="36"
                          y1={y}
                          x2="550"
                          y2={y}
                          stroke="#DCE8D0"
                          strokeDasharray="3 3"
                        />
                        <text
                          x="28"
                          y={y + 4}
                          textAnchor="end"
                          fill="#7F8D82"
                          fontSize="10"
                        >
                          {labelVal}
                        </text>
                      </g>
                    );
                  })}

                  {dailySeries.map((day, idx) => {
                    const slotW = 500 / Math.max(dailySeries.length, 1);
                    const xCenter = 44 + idx * slotW + slotW / 2;
                    const barW = Math.min(18, Math.max(8, slotW * 0.28));
                    const inH = (day.inbound / maxDailyVolume) * 120;
                    const outH = (day.outbound / maxDailyVolume) * 120;
                    return (
                      <g key={day.date}>
                        <rect
                          x={xCenter - barW - 2}
                          y={148 - inH}
                          width={barW}
                          height={Math.max(2, inH)}
                          rx="3"
                          fill="#5FB83C"
                        >
                          <title>{`${day.date}: +${day.inbound} ${bi('masuk', 'inbound')}`}</title>
                        </rect>
                        <rect
                          x={xCenter + 2}
                          y={148 - outH}
                          width={barW}
                          height={Math.max(2, outH)}
                          rx="3"
                          fill="#28643B"
                        >
                          <title>{`${day.date}: -${day.outbound} ${bi('keluar', 'outbound')}`}</title>
                        </rect>
                        <text
                          x={xCenter}
                          y="170"
                          textAnchor="middle"
                          fill="#5A695E"
                          fontSize="10"
                        >
                          {day.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </Card>

          <Card padding="lg">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Rincian Stok per Gudang', 'Warehouse Stock Breakdown')}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi(
                    `Saldo tersedia dan dicadangkan secara langsung di ${kpis.totalWarehouses} lokasi.`,
                    `Live available and reserved balances across ${kpis.totalWarehouses} locations.`
                  )}
                </p>
              </div>
              <Warehouse className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
            </div>

            {warehouseBreakdown.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={bi('Belum Ada Gudang Dikonfigurasi', 'No Warehouses Configured')}
                  description={bi(
                    'Buat gudang atau hub pada ruang kerja Inventaris & Gudang.',
                    'Create warehouses or hubs in the Inventory & Warehouses workspace.'
                  )}
                />
              </div>
            ) : (
              <div className="mt-4 space-y-3.5">
                {warehouseBreakdown.map((wh) => {
                  const availPct = Math.round((wh.available / maxWarehouseUnits) * 100);
                  const resPct = Math.round((wh.reserved / maxWarehouseUnits) * 100);
                  return (
                    <div key={wh.warehouseId} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-semibold text-[#17211B]">{wh.name}</span>
                          <span className="ml-2 text-[#5A695E]">
                            ({formatWarehouseTypeLabel(wh.warehouseType, language)})
                          </span>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#28643B]">
                          {wh.available.toLocaleString(locale)} {bi('tersedia', 'avail')} ·{' '}
                          {wh.reserved} {bi('dicadangkan', 'resv')}
                        </span>
                      </div>
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#F1F3F2]">
                        <div
                          className="bg-[#5FB83C] transition-all"
                          style={{ width: `${Math.min(100, availPct)}%` }}
                        />
                        <div
                          className="bg-[#D8C49A] transition-all"
                          style={{ width: `${Math.min(100 - availPct, resPct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Right: Restock Watchlist + Quick Summary */}
        <div className="lg:col-span-5 space-y-6">
          <Card padding="lg">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Daftar Pantau Stok Menipis', 'Low Stock Watchlist')}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi(
                    'Item pada atau di bawah ambang batas pemesanan ulang.',
                    'Items at or below their configured reorder threshold.'
                  )}
                </p>
              </div>
              <StatusBadge
                tone={lowStockItems.length > 0 ? 'warning' : 'success'}
                label={
                  lowStockItems.length > 0
                    ? `${lowStockItems.length} ${bi('Ditandai', 'Flagged')}`
                    : bi('Sehat', 'Healthy')
                }
              />
            </div>

            <div className="mt-4">
              {lowStockItems.length === 0 ? (
                <div className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5] p-4 text-xs text-[#28643B]">
                  {bi(
                    'Seluruh saldo inventaris terlacak saat ini berada di atas titik pemesanan ulang.',
                    'All tracked inventory balances are currently above their reorder points.'
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
                  {lowStockItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#17211B]">{item.productName}</p>
                        <p className="text-[#5A695E]">
                          {item.warehouseName}
                          {item.sku ? ` · ${item.sku}` : ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p className="font-bold text-[#8F5810]">
                          {item.quantityAvailable} {bi('tersisa', 'left')}
                        </p>
                        <p className="text-[11px] text-[#5A695E]">
                          {bi('Min', 'Min')} {item.reorderThreshold}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card padding="lg">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Rincian Status Pesanan', 'Order Status Breakdown')}
            </h3>
            <p className="text-xs text-[#5A695E]">
              {bi('Volume aktif berdasarkan tahap siklus pesanan.', 'Active volume by lifecycle stage.')}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                <p className="text-[#5A695E]">{bi('Menunggu / Bayar', 'Pending / Payment')}</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#8F5810]">
                  {kpis.pendingOrders}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                <p className="text-[#5A695E]">{bi('Diproses & Dikirim', 'Processing & Shipped')}</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#2D5AB8]">
                  {kpis.processingOrders}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                <p className="text-[#5A695E]">{bi('Selesai', 'Completed')}</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#28643B]">
                  {kpis.completedOrders}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                <p className="text-[#5A695E]">{bi('Dibatalkan', 'Cancelled')}</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#9F303F]">
                  {kpis.cancelledOrders}
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Recent Activities Table */}
      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Pergerakan Inventaris Terbaru', 'Recent Inventory Movements')}
            </h3>
            <p className="text-xs text-[#5A695E]">
              {bi(
                'Jejak audit immutabel lintas gudang, penerimaan pembelian, transfer, dan penjualan.',
                'Immutable audit trail across warehouses, purchase receipts, transfers, and sales.'
              )}
            </p>
          </div>
          <div className="inline-flex rounded-[10px] bg-[#F1F3F2] p-1 text-xs">
            {(
              [
                ['all', bi('Semua', 'All')],
                ['inbound', bi('Masuk (+)', 'Inbound (+)')],
                ['outbound', bi('Keluar (-)', 'Outbound (-)')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActivityFilter(key)}
                className={`rounded-[8px] px-3 py-1 font-semibold cursor-pointer ${
                  activityFilter === key
                    ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                    : 'text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          {filteredActivities.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Pergerakan Tercatat', 'No Movements Recorded')}
              description={bi(
                'Entri buku besar inventaris akan muncul di sini setiap kali stok berubah.',
                'Inventory ledger entries will appear here whenever stock changes.'
              )}
            />
          ) : (
            <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFFF4] text-[#5A695E]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">{bi('Produk', 'Product')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Gudang', 'Warehouse')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Pergerakan', 'Movement')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{bi('Selisih', 'Delta')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{bi('Saldo', 'Balance')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Alasan', 'Reason')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Tanggal', 'Date')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0]">
                  {filteredActivities.map((act) => {
                    const isPlus = act.quantityDelta > 0;
                    return (
                      <tr key={act.id} className="hover:bg-[#FAFFF4]/60">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#17211B]">{act.productName}</p>
                          {act.sku ? (
                            <p className="font-mono text-[11px] text-[#5A695E]">{act.sku}</p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-[#5A695E]">{act.warehouseName}</td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1 rounded-[7px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-medium text-[#17211B]">
                            {isPlus ? (
                              <ArrowDownLeft className="h-3 w-3 text-[#28643B]" aria-hidden="true" />
                            ) : (
                              <ArrowUpRight className="h-3 w-3 text-[#9F303F]" aria-hidden="true" />
                            )}
                            {formatMovementTypeLabel(act.movementType, language)}
                          </span>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono font-bold tabular-nums ${
                            isPlus ? 'text-[#28643B]' : 'text-[#9F303F]'
                          }`}
                        >
                          {isPlus ? `+${act.quantityDelta}` : act.quantityDelta}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#5A695E]">
                          {act.quantityBefore} →{' '}
                          <span className="font-semibold text-[#17211B]">{act.quantityAfter}</span>
                        </td>
                        <td className="px-4 py-3 max-w-[220px] truncate text-[#5A695E]" title={act.reason}>
                          {act.reason}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-[#5A695E] whitespace-nowrap">
                          {act.createdAt.slice(0, 16).replace('T', ' ')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
