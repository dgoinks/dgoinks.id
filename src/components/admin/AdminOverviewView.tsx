import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Info,
  Package,
  ShieldCheck,
  ShoppingCart,
  Store,
  TrendingUp,
  Users,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatOrderStatusLabel, formatPaymentStatusLabel } from '../../shared/commerce';
import type {
  ExecutiveDashboardMetrics,
  ExecutiveKpiDefinitionItem,
} from '../../shared/businessIntelligence';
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

interface ExecutiveBiResponse {
  ok: boolean;
  window: { preset: string; startDay: string | null; endDay: string | null; label: string; timezone: string };
  executive: ExecutiveDashboardMetrics;
  metadata: {
    lastUpdatedWib: string;
    dataSource: string;
    periodLabel: string;
    processingStatus: string;
  };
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
  const [execBi, setExecBi] = useState<ExecutiveBiResponse | null>(null);
  const [activeDefKpi, setActiveDefKpi] = useState<number | null>(null);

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
      const [res, biRes] = await Promise.all([
        apiFetch(`/api/enterprise/overview?${params.toString()}`, { credentials: 'same-origin' }),
        apiFetch(`/api/enterprise/bi/executive?${params.toString()}`, { credentials: 'same-origin' }),
      ]);
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat dasbor eksekutif.', 'Unable to load enterprise dashboard.'));
        return;
      }
      setData(json);
      if (biRes.ok) {
        const biJson = await biRes.json();
        setExecBi(biJson);
      }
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

  const kpis = data.kpis ?? {
    totalUsers: 0,
    activeUsers: 0,
    registeredMembers: 0,
    activePartners: 0,
    distributorsCount: 0,
    hubsCount: 0,
    resellersCount: 0,
    totalProducts: 0,
    activeProducts: 0,
    totalOrders: 0,
    pendingOrders: 0,
    warehousesCount: 0,
    openPartnerApplications: 0,
    lowStockCount: 0,
    unreadNotifications: 0,
  };
  const sales = data.sales ?? {
    periodLabel: '',
    ordersCount: 0,
    verifiedPaidOrdersCount: 0,
    pendingPaymentOrdersCount: 0,
    cancelledOrReturnedCount: 0,
    grossOrderValue: 0,
    verifiedRevenue: 0,
    pendingPaymentValue: 0,
    cancelledOrderValue: 0,
    currency: 'IDR',
    dailySeries: [],
    statusBreakdown: [],
  };
  const topProducts = Array.isArray(data.topProducts) ? data.topProducts : [];
  const recentOrders = Array.isArray(data.recentOrders) ? data.recentOrders : [];
  const lowStockAlerts = Array.isArray(data.lowStockAlerts) ? data.lowStockAlerts : [];
  const dailySeries = Array.isArray(sales.dailySeries) ? sales.dailySeries : [];
  const localizedPeriodLabel = formatSalesPeriodLabel(period, sales.periodLabel ?? '', language);
  const maxBarValue = Math.max(
    1,
    ...dailySeries.map((d) => Math.max(d.grossAmount, d.verifiedRevenue))
  );
  const visibleSeries = dailySeries.slice(-10);

  const donutTotal = Math.max(1, sales.ordersCount);
  const verifiedPct = Math.round((sales.verifiedPaidOrdersCount / donutTotal) * 100);
  const pendingPct = Math.round((sales.pendingPaymentOrdersCount / donutTotal) * 100);
  const cancelledPct =
    sales.ordersCount === 0 ? 0 : Math.max(0, 100 - verifiedPct - pendingPct);

  const kpiCards = [
    {
      label: bi('Penjualan Terverifikasi', 'Verified Sales Revenue'),
      value: formatCurrencyAmount(sales.verifiedRevenue, sales.currency) ?? 'Rp 0',
      sub: bi(
        `${sales.verifiedPaidOrdersCount} pesanan lunas (${localizedPeriodLabel})`,
        `${sales.verifiedPaidOrdersCount} paid orders (${localizedPeriodLabel})`
      ),
      bg: 'bg-[#FFFFFF] border-[#E7EBE8]',
      accent: 'text-[#174B3D]',
      iconBg: 'bg-[#EAF6E5] text-[#174B3D]',
      Icon: CheckCircle2,
      target: 'orders',
    },
    {
      label: bi('Nilai Pesanan Aktif (Kotor)', 'Gross Active Order Value'),
      value: formatCurrencyAmount(sales.grossOrderValue, sales.currency) ?? 'Rp 0',
      sub: bi(
        `Menunggu pembayaran: ${formatCurrencyAmount(sales.pendingPaymentValue, sales.currency) ?? 'Rp 0'}`,
        `Pending payment: ${formatCurrencyAmount(sales.pendingPaymentValue, sales.currency) ?? 'Rp 0'}`
      ),
      bg: 'bg-[#FFFDF5] border-[#F4DF9B]',
      accent: 'text-[#8F5810]',
      iconBg: 'bg-[#FEF7E0] text-[#8F5810]',
      Icon: TrendingUp,
      target: 'finance',
    },
    {
      label: bi('Pelanggan Terdaftar', 'Registered Customers'),
      value: String(kpis.registeredMembers),
      sub: bi(
        `${kpis.totalUsers} total akun · ${kpis.activeUsers} aktif`,
        `${kpis.totalUsers} total accounts · ${kpis.activeUsers} active`
      ),
      bg: 'bg-[#FFFFFF] border-[#E7EBE8]',
      accent: 'text-[#174B3D]',
      iconBg: 'bg-[#EAF6E5] text-[#174B3D]',
      Icon: Users,
      target: 'customers',
    },
    {
      label: bi('Jaringan Mitra Aktif', 'Active Partners Network'),
      value: String(kpis.activePartners),
      sub: bi(
        `${kpis.distributorsCount} Dist · ${kpis.hubsCount} Hub · ${kpis.resellersCount} Reseller`,
        `${kpis.distributorsCount} Dist · ${kpis.hubsCount} Hubs · ${kpis.resellersCount} Reseller`
      ),
      bg: 'bg-[#F8FAFF] border-[#D0E0F7]',
      accent: 'text-[#1E448A]',
      iconBg: 'bg-[#EEF4FC] text-[#5B8DEF]',
      Icon: Building2,
      target: 'partners',
    },
    {
      label: bi('Total Pesanan', 'Total Orders'),
      value: String(kpis.totalOrders),
      sub: bi(
        `${kpis.pendingOrders} menunggu bayar / verifikasi`,
        `${kpis.pendingOrders} awaiting payment / review`
      ),
      bg: 'bg-[#FAF8FE] border-[#DFD4F7]',
      accent: 'text-[#4B2C85]',
      iconBg: 'bg-[#F3EFFB] text-[#9566D9]',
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
      bg: kpis.lowStockCount > 0 ? 'bg-[#FFF7F7] border-[#F8CACA]' : 'bg-[#FFFFFF] border-[#E7EBE8]',
      accent: kpis.lowStockCount > 0 ? 'text-[#9F1F1F]' : 'text-[#174B3D]',
      iconBg: kpis.lowStockCount > 0 ? 'bg-[#FDECEC] text-[#E56D7C]' : 'bg-[#EAF6E5] text-[#57B9B2]',
      Icon: Warehouse,
      target: 'inventory',
    },
  ];

  const separation = execBi?.executive.financialSeparation;
  const kpi17List: ExecutiveKpiDefinitionItem[] = execBi?.executive.kpis ?? [];

  return (
    <div className="space-y-6">
      {/* Header & Period Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#171A18]">
            {bi('Dasbor Eksekutif Perusahaan (17 KPI Terverifikasi)', 'Enterprise Executive Dashboard (17 Verified KPIs)')}
          </h2>
          <p className="mt-0.5 text-sm text-[#68716B]">
            {bi(
              'Seluruh indikator dihitung langsung dari database Turso PT AINK JAYA SEJAHTERA tanpa angka perkiraan.',
              'All indicators are computed directly from PT AINK JAYA SEJAHTERA Turso database without estimates.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={bi('Rentang waktu analitik penjualan', 'Sales analytics timeframe')}
            className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-1"
          >
            {periodOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  period === opt.id
                    ? 'bg-[#174B3D] text-[#FFFFFF]'
                    : 'text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#171A18]'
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
                className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#171A18]"
              />
              <span className="text-xs text-[#68716B]">{bi('s/d', 'to')}</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label={bi('Tanggal akhir', 'End date')}
                className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#171A18]"
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Mandatory Data Governance Metadata Strip */}
      {execBi?.metadata ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-4 py-2.5 text-xs text-[#68716B]">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span>
              <strong className="text-[#171A18]">{bi('Diperbarui:', 'Last updated:')}</strong>{' '}
              {execBi.metadata.lastUpdatedWib}
            </span>
            <span>
              <strong className="text-[#171A18]">{bi('Periode data:', 'Data period:')}</strong>{' '}
              {execBi.metadata.periodLabel}
            </span>
            <span>
              <strong className="text-[#171A18]">{bi('Status:', 'Processing:')}</strong>{' '}
              {execBi.metadata.processingStatus}
            </span>
          </div>
          <span className="truncate max-w-md" title={execBi.metadata.dataSource}>
            <strong className="text-[#171A18]">{bi('Sumber data:', 'Data source:')}</strong>{' '}
            Turso Cloud DB
          </span>
        </div>
      ) : null}

      {/* Primary Executive Cards */}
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
                <p className="text-xs font-semibold uppercase tracking-wide text-[#68716B]">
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
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[#68716B]">
              <span className="truncate">{sub}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60 group-hover:opacity-100" />
            </div>
          </button>
        ))}
      </div>

      {/* Strict Revenue & Order Status Separation Panel */}
      {separation ? (
        <Card className="border-[#E7EBE8] bg-[#FFFFFF]">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-[#E7EBE8] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi(
                  'Pemisahan Ketat Nilai Pesanan vs Penjualan Terverifikasi vs Pembatalan/Retur',
                  'Strict Order Value vs Verified Revenue vs Cancellation/Refund Separation'
                )}
              </h3>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Mencegah pencampuran nilai pesanan belum dibayar, batal, pengembalian dana, dan pendapatan bersih.',
                  'Prevents mixing unpaid orders, cancellations, refunds, and verified net revenue.'
                )}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigateSection('reconciliation')}>
              <ShieldCheck className="h-4 w-4" />
              <span>{bi('Buka Pusat Rekonsiliasi', 'Open Reconciliation')}</span>
            </Button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F1F3F2] p-3">
              <p className="text-[11px] font-medium text-[#68716B]">
                {bi('Total Semua Status', 'All-Status Order Total')}
              </p>
              <p className="mt-1 font-display text-base font-bold tabular-nums text-[#171A18]">
                {formatCurrencyAmount(separation.totalOrderValueAllStatuses, 'IDR') ?? 'Rp 0'}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#F4DF9B] bg-[#FFFDF5] p-3">
              <p className="text-[11px] font-medium text-[#8F5810]">
                {bi('Pesanan Belum Dibayar', 'Unpaid Orders')}
              </p>
              <p className="mt-1 font-display text-base font-bold tabular-nums text-[#8F5810]">
                {formatCurrencyAmount(separation.unpaidOrdersValue, 'IDR') ?? 'Rp 0'}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#C6E8B3] bg-[#EAF6E5] p-3">
              <p className="text-[11px] font-medium text-[#174B3D]">
                {bi('Penjualan Terverifikasi', 'Verified Paid Sales')}
              </p>
              <p className="mt-1 font-display text-base font-bold tabular-nums text-[#174B3D]">
                {formatCurrencyAmount(separation.verifiedPaidSalesValue, 'IDR') ?? 'Rp 0'}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#F8CACA] bg-[#FFF5F6] p-3">
              <p className="text-[11px] font-medium text-[#9F1F1F]">
                {bi('Pesanan Dibatalkan', 'Cancelled Orders')}
              </p>
              <p className="mt-1 font-display text-base font-bold tabular-nums text-[#9F1F1F]">
                {formatCurrencyAmount(separation.cancelledOrdersValue, 'IDR') ?? 'Rp 0'}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#F8CACA] bg-[#FFF5F6] p-3">
              <p className="text-[11px] font-medium text-[#9F1F1F]">
                {bi('Pengembalian / Retur', 'Refunds / Returns')}
              </p>
              <p className="mt-1 font-display text-base font-bold tabular-nums text-[#9F1F1F]">
                {formatCurrencyAmount(separation.refundedOrReturnedValue, 'IDR') ?? 'Rp 0'}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#8FD85B] bg-[#EAF6E5] p-3">
              <p className="text-[11px] font-semibold text-[#174B3D]">
                {bi('Pendapatan Bersih Terverifikasi', 'Net Verified Revenue')}
              </p>
              <p className="mt-1 font-display text-base font-bold tabular-nums text-[#174B3D]">
                {formatCurrencyAmount(separation.netVerifiedRevenue, 'IDR') ?? 'Rp 0'}
              </p>
            </div>
          </div>

          {separation.orderValueByStatus.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E7EBE8] pt-3">
              <span className="text-xs font-semibold text-[#68716B]">
                {bi('Nilai Pesanan per Status:', 'Order Value by Status:')}
              </span>
              {separation.orderValueByStatus.map((sb) => (
                <span
                  key={sb.status}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 py-1 text-xs"
                >
                  <span className="font-semibold text-[#171A18]">
                    {formatOrderStatusLabel(sb.status, language)}
                  </span>
                  <span className="text-[#68716B]">({sb.ordersCount}):</span>
                  <span className="font-bold tabular-nums text-[#174B3D]">
                    {formatCurrencyAmount(sb.totalAmount, 'IDR')}
                  </span>
                </span>
              ))}
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Full 17 Executive KPIs Scorecard with Definitions & Formulas */}
      {kpi17List.length > 0 ? (
        <Card className="border-[#E7EBE8] bg-[#FFFFFF]">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-[#E7EBE8] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi(
                  '17 Indikator Kinerja Utama (KPI) Eksekutif & Definisi Perhitungan',
                  '17 Executive KPIs & Exact Calculation Definitions'
                )}
              </h3>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Klik ikon informasi pada tiap KPI untuk melihat definisi perhitungan dan sumber tabel database.',
                  'Click info icon on any KPI to inspect exact calculation formula and source tables.'
                )}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigateSection('bi_analytics')}>
              <span>{bi('Buka Business Intelligence', 'Open Business Intelligence')}</span>
            </Button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {kpi17List.map((item) => {
              const showDef = activeDefKpi === item.number;
              return (
                <div
                  key={item.key}
                  className="flex flex-col justify-between rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 transition-colors hover:border-[#8FD85B]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#174B3D]">
                        <span className="rounded bg-[#EAF6E5] px-1.5 py-0.5 font-mono">
                          #{item.number}
                        </span>
                        <span className="text-[#68716B] font-medium truncate">{item.dataSource}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveDefKpi(showDef ? null : item.number)}
                        aria-label={bi(`Definisi KPI ${item.number}`, `KPI ${item.number} definition`)}
                        className="rounded p-1 text-[#68716B] hover:bg-[#EAF6E5] hover:text-[#174B3D] cursor-pointer"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-[#171A18]">
                      {language === 'id' ? item.labelId : item.labelEn}
                    </p>
                    <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#174B3D]">
                      {item.formattedValue}
                    </p>
                    {!item.dataAvailable ? (
                      <p className="mt-1 text-[11px] italic text-[#8F5810]">
                        {language === 'id' ? item.emptyNoteId : item.emptyNoteEn}
                      </p>
                    ) : (
                      <p className="mt-1 text-[11px] text-[#68716B]">{item.unit}</p>
                    )}
                  </div>

                  {showDef ? (
                    <div className="mt-2.5 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] p-2 text-[11px] text-[#171A18]">
                      <p>{language === 'id' ? item.definitionId : item.definitionEn}</p>
                      <p className="mt-1 font-mono text-[10px] text-[#174B3D] break-words">
                        {item.formula}
                      </p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {execBi?.executive.dataNotes && execBi.executive.dataNotes.length > 0 ? (
            <div className="mt-4 rounded-[10px] border border-[#F4DF9B] bg-[#FFFDF5] px-3.5 py-2.5 text-xs text-[#734A08]">
              <p className="font-semibold">{bi('Catatan Ketersediaan Data:', 'Data Availability Notes:')}</p>
              <ul className="mt-1 list-disc pl-4 space-y-0.5">
                {execBi.executive.dataNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Charts Row: Trend Bar Chart (Gross vs Verified) + Payment/Order Donut */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8 min-w-0 overflow-hidden border-[#E7EBE8]">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi(`Tren Pendapatan & Nilai Pesanan (${localizedPeriodLabel})`, `Revenue & Order Value Trend (${localizedPeriodLabel})`)}
              </h3>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Membandingkan Nilai Pesanan Aktif dengan Penjualan Terverifikasi Lunas.',
                  'Compares Active Order Value against Verified Paid Sales.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#68716B]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#F0AD55]" />
                {bi('Nilai Pesanan Aktif', 'Active Order Value')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#174B3D]" />
                {bi('Penjualan Terverifikasi', 'Verified Sales')}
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
              <div className="flex h-52 min-w-[420px] items-end gap-3 border-b border-[#E7EBE8] pb-3 pt-4">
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
                        `${day.date}: Aktif ${formatCurrencyAmount(day.grossAmount, sales.currency)} | Lunas ${formatCurrencyAmount(day.verifiedRevenue, sales.currency)}`,
                        `${day.date}: Active ${formatCurrencyAmount(day.grossAmount, sales.currency)} | Verified ${formatCurrencyAmount(day.verifiedRevenue, sales.currency)}`
                      )}
                    >
                      <div className="flex items-end gap-1">
                        <div
                          style={{ height: `${grossH}px` }}
                          className="w-3.5 rounded-t-[4px] bg-[#F0AD55] transition-all"
                        />
                        <div
                          style={{ height: `${verH}px` }}
                          className="w-3.5 rounded-t-[4px] bg-[#174B3D] transition-all"
                        />
                      </div>
                      <span className="text-[10px] font-medium tabular-nums text-[#68716B]">
                        {day.date.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-4 min-w-0 flex flex-col justify-between border-[#E7EBE8]">
          <div>
            <h3 className="font-display text-base font-bold text-[#171A18]">
              {bi('Status Pembayaran Pesanan', 'Order Payment Verification')}
            </h3>
            <p className="text-xs text-[#68716B]">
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
                      stroke="#174B3D"
                      strokeWidth="4.5"
                      strokeDasharray={`${verifiedPct} ${100 - verifiedPct}`}
                      strokeDashoffset="0"
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#F0AD55"
                      strokeWidth="4.5"
                      strokeDasharray={`${pendingPct} ${100 - pendingPct}`}
                      strokeDashoffset={`-${verifiedPct}`}
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#E56D7C"
                      strokeWidth="4.5"
                      strokeDasharray={`${cancelledPct} ${100 - cancelledPct}`}
                      strokeDashoffset={`-${verifiedPct + pendingPct}`}
                    />
                  </>
                ) : null}
              </svg>
              <div className="absolute text-center">
                <p className="font-display text-2xl font-bold tabular-nums text-[#171A18]">
                  {sales.ordersCount}
                </p>
                <p className="text-[11px] font-medium text-[#68716B]">{bi('Pesanan', 'Orders')}</p>
              </div>
            </div>
          </div>

          <div className="space-y-2 border-t border-[#E7EBE8] pt-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[#171A18]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#174B3D]" />
                {bi('Lunas Terverifikasi', 'Verified Paid')}
              </span>
              <span className="font-semibold tabular-nums">
                {sales.verifiedPaidOrdersCount} ({verifiedPct}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[#171A18]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F0AD55]" />
                {bi('Menunggu Pembayaran', 'Awaiting Payment')}
              </span>
              <span className="font-semibold tabular-nums">
                {sales.pendingPaymentOrdersCount} ({pendingPct}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[#171A18]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#E56D7C]" />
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
        <Card className="lg:col-span-6 min-w-0 border-[#E7EBE8]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#171A18]">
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
            <div className="mt-4 divide-y divide-[#E7EBE8]">
              {recentOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-bold text-[#174B3D]">{ord.orderNumber}</p>
                    <p className="truncate text-xs text-[#68716B]">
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
                    <span className="font-semibold tabular-nums text-[#171A18]">
                      {formatCurrencyAmount(ord.totalAmount, ord.currency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-3 min-w-0 border-[#E7EBE8]">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#171A18]">
              {bi('SKU Paling Laris', 'Top Selling SKUs')}
            </h3>
            <Package className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
          </div>
          {topProducts.length === 0 ? (
            <p className="mt-4 text-xs text-[#68716B]">
              {bi('Belum ada penjualan produk tercatat di periode ini.', 'No completed product sales in this period yet.')}
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {topProducts.map((tp) => (
                <div
                  key={tp.productId}
                  className="flex items-center justify-between rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-[#171A18]">{tp.name}</p>
                    <p className="text-[11px] text-[#68716B]">
                      {bi(`${tp.unitsSold} unit dipesan`, `${tp.unitsSold} units ordered`)}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-bold tabular-nums text-[#174B3D]">
                    {formatCurrencyAmount(tp.grossAmount, sales.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-3 min-w-0 border-[#E7EBE8]">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#171A18]">
              {bi('Peringatan Tindakan', 'Action Alerts')}
            </h3>
            <AlertTriangle className="h-4 w-4 text-[#8F5810]" aria-hidden="true" />
          </div>
          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => onNavigateSection('partners')}
              className="flex w-full items-center justify-between rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2.5 text-left hover:bg-[#EAF6E5] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#171A18]">
                <Store className="h-4 w-4 text-[#174B3D] shrink-0" />
                {bi('Pengajuan Mitra', 'Partner Applications')}
              </span>
              <span className="font-mono text-xs font-bold tabular-nums text-[#174B3D]">
                {kpis.openPartnerApplications}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('orders')}
              className="flex w-full items-center justify-between rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2.5 text-left hover:bg-[#EAF6E5] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#171A18]">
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
                className="flex w-full items-center justify-between rounded-[10px] border border-[#F8CACA] bg-[#FFF5F6] px-3 py-2 text-left cursor-pointer"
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
