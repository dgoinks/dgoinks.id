import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Package,
  ShoppingCart,
  Store,
  TrendingUp,
  Users,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatOrderStatusLabel, formatPaymentStatusLabel } from '../../shared/commerce';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import {
  formatSalesPeriodLabel,
  type SalesPeriodPreset,
} from '../../shared/enterpriseAdmin';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface OverviewResponse {
  ok: boolean;
  window: { preset: SalesPeriodPreset; startIso: string; endIso: string; label: string };
  kpis: {
    totalUsers: number;
    activeUsers: number;
    registeredMembers: number;
    activePartners: number;
    distributorsCount: number;
    hubsCount: number;
    resellersCount: number;
    totalProducts: number;
    activeProducts: number;
    totalOrders: number;
    pendingOrders: number;
    warehousesCount: number;
    openPartnerApplications: number;
    lowStockCount: number;
    unreadNotifications: number;
  };
  sales: {
    periodLabel: string;
    ordersCount: number;
    verifiedPaidOrdersCount: number;
    pendingPaymentOrdersCount: number;
    cancelledOrReturnedCount: number;
    grossOrderValue: number;
    verifiedRevenue: number;
    pendingPaymentValue: number;
    cancelledOrderValue: number;
    currency: string;
    dailySeries: Array<{
      date: string;
      ordersCount: number;
      grossAmount: number;
      verifiedRevenue: number;
    }>;
    statusBreakdown: Array<{ status: string; count: number; amount: number }>;
  };
  allTimeSales: {
    grossOrderValue: number;
    verifiedRevenue: number;
    ordersCount: number;
  };
  topProducts: Array<{
    productId: string;
    name: string;
    unitsSold: number;
    grossAmount: number;
  }>;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    buyerName: string;
    orderChannel: string;
    orderStatus: string;
    paymentStatus: string;
    totalAmount: number;
    currency: string;
    createdAt: string;
  }>;
  lowStockAlerts: Array<{
    productId: string;
    productName: string;
    productSku: string | null;
    warehouseName: string;
    quantityAvailable: number;
    reorderThreshold: number;
  }>;
}

interface AdminOverviewViewProps {
  onNavigateSection: (sectionId: string) => void;
}

export function AdminOverviewView({ onNavigateSection }: AdminOverviewViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [period, setPeriod] = useState<SalesPeriodPreset>('month');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<OverviewResponse | null>(null);

  const periodOptions: Array<{ id: SalesPeriodPreset; label: string }> = [
    { id: 'today', label: bi('Hari Ini', 'Today') },
    { id: 'week', label: bi('7 Hari Terakhir', 'Last 7 Days') },
    { id: 'month', label: bi('Bulan Ini', 'This Month') },
    { id: 'year', label: bi('Tahun Ini', 'This Year') },
    { id: 'custom', label: bi('Kustom', 'Custom') },
  ];

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period });
      if (period === 'custom' && dateFrom && dateTo) {
        params.set('dateFrom', dateFrom);
        params.set('dateTo', dateTo);
      }
      const res = await apiFetch(`/api/enterprise/overview?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat dasbor eksekutif.', 'Unable to load enterprise dashboard.'));
        return;
      }
      setData(json);
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan analitik.', 'Unable to reach enterprise analytics endpoint.'));
    } finally {
      setLoading(false);
    }
  }, [period, dateFrom, dateTo, language]);

  useEffect(() => {
    if (period === 'custom' && (!dateFrom || !dateTo)) return;
    loadOverview();
  }, [loadOverview, period, dateFrom, dateTo]);

  if (loading && !data) return <LoadingState rows={5} />;
  if (error) return <ErrorState message={error} onRetry={loadOverview} />;
  if (!data) return null;

  const { kpis, sales, topProducts, recentOrders, lowStockAlerts } = data;
  const localizedPeriodLabel = formatSalesPeriodLabel(
    period,
    sales.periodLabel,
    language
  );
  const maxBarValue = Math.max(
    1,
    ...sales.dailySeries.map((d) => Math.max(d.grossAmount, d.verifiedRevenue))
  );
  const visibleSeries = sales.dailySeries.slice(-10);

  const donutTotal = Math.max(1, sales.ordersCount);
  const verifiedPct = Math.round((sales.verifiedPaidOrdersCount / donutTotal) * 100);
  const pendingPct = Math.round((sales.pendingPaymentOrdersCount / donutTotal) * 100);
  const cancelledPct =
    sales.ordersCount === 0 ? 0 : Math.max(0, 100 - verifiedPct - pendingPct);

  const kpiCards = [
    {
      label: bi('Pendapatan Terverifikasi', 'Verified Revenue'),
      value: formatCurrencyAmount(sales.verifiedRevenue, sales.currency) ?? 'Rp 0',
      sub: bi(
        `${sales.verifiedPaidOrdersCount} pesanan lunas (${localizedPeriodLabel})`,
        `${sales.verifiedPaidOrdersCount} paid orders (${localizedPeriodLabel})`
      ),
      bg: 'bg-[#FFFFFF] border-[#DCE8D0]',
      accent: 'text-[#28643B]',
      iconBg: 'bg-[#DDF2C5] text-[#28643B]',
      Icon: CheckCircle2,
      target: 'orders',
    },
    {
      label: bi('Nilai Pesanan Kotor', 'Gross Order Value'),
      value: formatCurrencyAmount(sales.grossOrderValue, sales.currency) ?? 'Rp 0',
      sub: bi(
        `Menunggu pembayaran: ${formatCurrencyAmount(sales.pendingPaymentValue, sales.currency) ?? 'Rp 0'}`,
        `Pending payment: ${formatCurrencyAmount(sales.pendingPaymentValue, sales.currency) ?? 'Rp 0'}`
      ),
      bg: 'bg-[#FEF7E0] border-[#F4DF9B]',
      accent: 'text-[#734A08]',
      iconBg: 'bg-[#FFFFFF]/80 text-[#8F5810]',
      Icon: TrendingUp,
      target: 'finance',
    },
    {
      label: bi('Total Pengguna & Member', 'Total Users & Members'),
      value: String(kpis.totalUsers),
      sub: bi(
        `${kpis.registeredMembers} member · ${kpis.activeUsers} aktif`,
        `${kpis.registeredMembers} members · ${kpis.activeUsers} active`
      ),
      bg: 'bg-[#EAF6F4] border-[#C9E5DF]',
      accent: 'text-[#28643B]',
      iconBg: 'bg-[#FFFFFF]/80 text-[#28643B]',
      Icon: Users,
      target: 'users',
    },
    {
      label: bi('Jaringan Mitra Aktif', 'Active Partners Network'),
      value: String(kpis.activePartners),
      sub: bi(
        `${kpis.distributorsCount} Dist · ${kpis.hubsCount} Hub · ${kpis.resellersCount} Reseller`,
        `${kpis.distributorsCount} Dist · ${kpis.hubsCount} Hubs · ${kpis.resellersCount} Reseller`
      ),
      bg: 'bg-[#EEF4FC] border-[#D0E0F7]',
      accent: 'text-[#1E448A]',
      iconBg: 'bg-[#FFFFFF]/80 text-[#2D5AB8]',
      Icon: Building2,
      target: 'partners',
    },
    {
      label: bi('Total Pesanan Pelanggan', 'Total Customer Orders'),
      value: String(kpis.totalOrders),
      sub: bi(
        `${kpis.pendingOrders} menunggu bayar / tinjauan`,
        `${kpis.pendingOrders} awaiting payment / review`
      ),
      bg: 'bg-[#F3EFFB] border-[#DFD4F7]',
      accent: 'text-[#4B2C85]',
      iconBg: 'bg-[#FFFFFF]/80 text-[#5D38A6]',
      Icon: ShoppingCart,
      target: 'orders',
    },
    {
      label: bi('Katalog & Gudang', 'Catalog & Warehouses'),
      value: `${kpis.activeProducts} SKU`,
      sub: bi(
        `${kpis.warehousesCount} gudang aktif · ${kpis.lowStockCount} stok menipis`,
        `${kpis.warehousesCount} active warehouses · ${kpis.lowStockCount} low stock`
      ),
      bg: kpis.lowStockCount > 0 ? 'bg-[#FDECEC] border-[#F8CACA]' : 'bg-[#FFFFFF] border-[#DCE8D0]',
      accent: kpis.lowStockCount > 0 ? 'text-[#9F1F1F]' : 'text-[#28643B]',
      iconBg: 'bg-[#FFFFFF]/80 text-[#28643B]',
      Icon: Warehouse,
      target: 'inventory',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Period Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
            {bi('Ringkasan Eksekutif Perusahaan', 'Enterprise Executive Overview')}
          </h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">
            {bi(
              'Pantauan operasional real-time jaringan PT AINK JAYA SEJAHTERA, pesanan, dan inventaris.',
              'Real-time operational telemetry across PT AINK JAYA SEJAHTERA network, orders, and inventory.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={bi('Rentang waktu analitik penjualan', 'Sales analytics timeframe')}
            className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-1"
          >
            {periodOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  period === opt.id
                    ? 'bg-[#28643B] text-[#FFFFFF]'
                    : 'text-[#5A695E] hover:bg-[#FAFFF4] hover:text-[#17211B]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {period === 'custom' ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label={bi('Tanggal mulai', 'Start date')}
                className="rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#17211B]"
              />
              <span className="text-xs text-[#5A695E]">{bi('s/d', 'to')}</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label={bi('Tanggal akhir', 'End date')}
                className="rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#17211B]"
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {kpiCards.map(({ label, value, sub, bg, accent, iconBg, Icon, target }) => (
          <button
            key={label}
            type="button"
            onClick={() => onNavigateSection(target)}
            className={`group text-left rounded-[16px] border p-5 transition-all hover:shadow-sm cursor-pointer min-w-0 ${bg}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#5A695E]">
                  {label}
                </p>
                <p className={`mt-2 font-display text-2xl font-bold tabular-nums break-words ${accent}`}>
                  {value}
                </p>
              </div>
              <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${iconBg}`}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[#5A695E]">
              <span className="truncate">{sub}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60 group-hover:opacity-100" />
            </div>
          </button>
        ))}
      </div>

      {/* Charts Row: Trend Bar Chart (Gross vs Verified) + Payment/Order Donut */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8 min-w-0 overflow-hidden">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi(`Tren Pendapatan & Nilai Pesanan (${localizedPeriodLabel})`, `Revenue & Order Value Trend (${localizedPeriodLabel})`)}
              </h3>
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Membandingkan Nilai Pesanan Kotor (tanpa dibatalkan/retur) dengan Pendapatan Terverifikasi Lunas.',
                  'Compares Gross Order Value (excluding cancelled/returned) against Verified Paid Revenue.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#5A695E]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#F4C430]" />
                {bi('Nilai Pesanan Kotor', 'Gross Order Value')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#28643B]" />
                {bi('Pendapatan Terverifikasi', 'Verified Revenue')}
              </span>
            </div>
          </div>

          {visibleSeries.length === 0 ? (
            <div className="mt-6">
              <EmptyState
                title={bi('Belum ada aktivitas pesanan pada rentang ini', 'No order activity recorded in this window')}
                description={bi(
                  'Ketika ada pesanan baru atau terverifikasi pada periode ini, grafik pendapatan harian akan muncul di sini.',
                  'When orders are placed or verified within this timeframe, daily revenue columns will appear here.'
                )}
              />
            </div>
          ) : (
            <div className="mt-6 overflow-x-auto">
              <div className="flex h-52 min-w-[420px] items-end gap-3 border-b border-[#DCE8D0] pb-3 pt-4">
                {visibleSeries.map((day) => {
                  const grossH = Math.max(6, Math.round((day.grossAmount / maxBarValue) * 165));
                  const verH = Math.max(
                    day.verifiedRevenue > 0 ? 6 : 2,
                    Math.round((day.verifiedRevenue / maxBarValue) * 165)
                  );
                  return (
                    <div
                      key={day.date}
                      className="flex flex-1 flex-col items-center gap-1.5"
                      title={bi(
                        `${day.date}: Kotor ${formatCurrencyAmount(day.grossAmount, sales.currency)} | Lunas ${formatCurrencyAmount(day.verifiedRevenue, sales.currency)}`,
                        `${day.date}: Gross ${formatCurrencyAmount(day.grossAmount, sales.currency)} | Verified ${formatCurrencyAmount(day.verifiedRevenue, sales.currency)}`
                      )}
                    >
                      <div className="flex items-end gap-1">
                        <div
                          style={{ height: `${grossH}px` }}
                          className="w-3.5 rounded-t-[4px] bg-[#F4C430] transition-all"
                        />
                        <div
                          style={{ height: `${verH}px` }}
                          className="w-3.5 rounded-t-[4px] bg-[#28643B] transition-all"
                        />
                      </div>
                      <span className="text-[10px] font-medium tabular-nums text-[#5A695E]">
                        {day.date.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-4 min-w-0 flex flex-col justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Status Pembayaran Pesanan', 'Order Payment Verification')}
            </h3>
            <p className="text-xs text-[#5A695E]">
              {bi(
                `Rincian dari ${sales.ordersCount} pesanan pada ${localizedPeriodLabel}.`,
                `Breakdown across ${sales.ordersCount} order(s) in ${localizedPeriodLabel}.`
              )}
            </p>
          </div>

          <div className="my-5 flex items-center justify-center">
            <div className="relative flex h-40 w-40 items-center justify-center">
              <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="#F1F3F2"
                  strokeWidth="4.5"
                />
                {sales.ordersCount > 0 ? (
                  <>
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#28643B"
                      strokeWidth="4.5"
                      strokeDasharray={`${verifiedPct} ${100 - verifiedPct}`}
                      strokeDashoffset="0"
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#F4C430"
                      strokeWidth="4.5"
                      strokeDasharray={`${pendingPct} ${100 - pendingPct}`}
                      strokeDashoffset={`-${verifiedPct}`}
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#E06C6C"
                      strokeWidth="4.5"
                      strokeDasharray={`${cancelledPct} ${100 - cancelledPct}`}
                      strokeDashoffset={`-${verifiedPct + pendingPct}`}
                    />
                  </>
                ) : null}
              </svg>
              <div className="absolute text-center">
                <p className="font-display text-2xl font-bold tabular-nums text-[#17211B]">
                  {sales.ordersCount}
                </p>
                <p className="text-[11px] font-medium text-[#5A695E]">{bi('Pesanan', 'Orders')}</p>
              </div>
            </div>
          </div>

          <div className="space-y-2 border-t border-[#DCE8D0] pt-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[#17211B]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#28643B]" />
                {bi('Lunas Terverifikasi', 'Verified Paid')}
              </span>
              <span className="font-semibold tabular-nums">
                {sales.verifiedPaidOrdersCount} ({verifiedPct}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[#17211B]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F4C430]" />
                {bi('Menunggu Pembayaran', 'Awaiting Payment')}
              </span>
              <span className="font-semibold tabular-nums">
                {sales.pendingPaymentOrdersCount} ({pendingPct}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[#17211B]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#E06C6C]" />
                {bi('Dibatalkan / Retur', 'Cancelled / Returned')}
              </span>
              <span className="font-semibold tabular-nums">
                {sales.cancelledOrReturnedCount} ({cancelledPct}%)
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Bottom Operational Row */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Pesanan Pelanggan Terbaru', 'Recent Customer Orders')}
            </h3>
            <Button variant="outline" size="sm" onClick={() => onNavigateSection('orders')}>
              {bi('Lihat Semua Pesanan', 'View All Orders')}
            </Button>
          </div>
          {recentOrders.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title={bi('Belum ada pesanan', 'No orders yet')}
                description={bi(
                  'Pesanan dari jalur langsung maupun mitra akan tampil di sini.',
                  'Orders placed across direct and partner channels will appear here.'
                )}
              />
            </div>
          ) : (
            <div className="mt-4 divide-y divide-[#DCE8D0]">
              {recentOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-bold text-[#28643B]">{ord.orderNumber}</p>
                    <p className="truncate text-xs text-[#5A695E]">
                      {ord.buyerName} · {ord.orderChannel}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge
                      tone={
                        ord.paymentStatus === 'paid'
                          ? 'success'
                          : ord.orderStatus === 'cancelled'
                            ? 'error'
                            : 'warning'
                      }
                      label={
                        ord.paymentStatus === 'paid'
                          ? formatPaymentStatusLabel('paid', language)
                          : formatOrderStatusLabel(ord.orderStatus, language)
                      }
                    />
                    <span className="font-semibold tabular-nums text-[#17211B]">
                      {formatCurrencyAmount(ord.totalAmount, ord.currency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-3 min-w-0">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('SKU Paling Laris', 'Top Selling SKUs')}
            </h3>
            <Package className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
          </div>
          {topProducts.length === 0 ? (
            <p className="mt-4 text-xs text-[#5A695E]">
              {bi('Belum ada penjualan produk tercatat di periode ini.', 'No completed product sales in this period yet.')}
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {topProducts.map((tp) => (
                <div
                  key={tp.productId}
                  className="flex items-center justify-between rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-[#17211B]">{tp.name}</p>
                    <p className="text-[11px] text-[#5A695E]">
                      {bi(`${tp.unitsSold} unit dipesan`, `${tp.unitsSold} units ordered`)}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-bold tabular-nums text-[#28643B]">
                    {formatCurrencyAmount(tp.grossAmount, sales.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-3 min-w-0">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Peringatan Tindakan', 'Action Alerts')}
            </h3>
            <AlertTriangle className="h-4 w-4 text-[#8F5810]" aria-hidden="true" />
          </div>
          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => onNavigateSection('partners')}
              className="flex w-full items-center justify-between rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2.5 text-left hover:bg-[#DDF2C5] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#17211B]">
                <Store className="h-4 w-4 text-[#28643B] shrink-0" />
                {bi('Pengajuan Mitra', 'Partner Applications')}
              </span>
              <span className="font-mono text-xs font-bold tabular-nums text-[#28643B]">
                {kpis.openPartnerApplications}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('orders')}
              className="flex w-full items-center justify-between rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2.5 text-left hover:bg-[#DDF2C5] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#17211B]">
                <Clock className="h-4 w-4 text-[#8F5810] shrink-0" />
                {bi('Pesanan Menunggu Bayar', 'Pending Payment Orders')}
              </span>
              <span className="font-mono text-xs font-bold tabular-nums text-[#8F5810]">
                {kpis.pendingOrders}
              </span>
            </button>

            {lowStockAlerts.slice(0, 4).map((ls, idx) => (
              <button
                key={`${ls.productId}-${idx}`}
                type="button"
                onClick={() => onNavigateSection('inventory')}
                className="flex w-full items-center justify-between rounded-[10px] border border-[#F8CACA] bg-[#FDECEC] px-3 py-2 text-left cursor-pointer"
              >
                <div className="min-w-0 pr-2">
                  <p className="truncate text-xs font-semibold text-[#9F1F1F]">{ls.productName}</p>
                  <p className="truncate text-[11px] text-[#7D2E2E]">{ls.warehouseName}</p>
                </div>
                <span className="shrink-0 font-mono text-xs font-bold text-[#9F1F1F]">
                  {bi(`${ls.quantityAvailable} tersisa`, `${ls.quantityAvailable} left`)}
                </span>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
