import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Info,
  Megaphone,
  MoreHorizontal,
  Package,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  ExecutiveDashboardMetrics,
  ExecutiveKpiDefinitionItem,
} from '../../shared/businessIntelligence';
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
    todayOrdersCount?: number;
    yesterdayOrdersCount?: number;
    pendingOrders: number;
    warehousesCount: number;
    openPartnerApplications: number;
    pendingPricingApprovalsCount?: number;
    totalPendingApprovalsCount?: number;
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
  userName?: string;
  onNavigateSection: (sectionId: string) => void;
  onOpenMoreMenu?: () => void;
  canAccessSection?: (sectionId: string) => boolean;
}

function formatRelativeTime(iso: string, language: 'id' | 'en'): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 10);
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return language === 'id' ? 'Baru saja' : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return language === 'id' ? `${diffMin} menit yang lalu` : `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return language === 'id' ? `${diffHour} jam yang lalu` : `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return language === 'id' ? 'Kemarin' : 'Yesterday';
  return language === 'id' ? `${diffDay} hari yang lalu` : `${diffDay}d ago`;
}

function isRecentWithin24h(iso: string): boolean {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && Date.now() - ms <= 24 * 60 * 60 * 1000;
}

export function AdminOverviewView({
  userName = 'Admin',
  onNavigateSection,
  onOpenMoreMenu,
  canAccessSection,
}: AdminOverviewViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [period, setPeriod] = useState<SalesPeriodPreset>('month');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [execBi, setExecBi] = useState<ExecutiveBiResponse | null>(null);
  const [activeDefKpi, setActiveDefKpi] = useState<number | null>(null);
  const [showFullBiOnMobile, setShowFullBiOnMobile] = useState(false);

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
        setError(json.message ?? bi('Gagal memuat dasbor pusat kendali.', 'Unable to load enterprise dashboard.'));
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
    todayOrdersCount: 0,
    yesterdayOrdersCount: 0,
    pendingOrders: 0,
    warehousesCount: 0,
    openPartnerApplications: 0,
    pendingPricingApprovalsCount: 0,
    totalPendingApprovalsCount: 0,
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

  const todayFormatted = new Intl.DateTimeFormat(language === 'id' ? 'id-ID' : 'en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const firstName = userName.trim().split(/\s+/)[0] || 'Admin';
  const todayOrders = Number(kpis.todayOrdersCount ?? 0);
  const yesterdayOrders = Number(kpis.yesterdayOrdersCount ?? 0);
  const orderGrowthTag =
    yesterdayOrders > 0
      ? `${todayOrders >= yesterdayOrders ? '+' : ''}${Math.round(((todayOrders - yesterdayOrders) / yesterdayOrders) * 100)}%`
      : bi(`${kpis.totalOrders} total`, `${kpis.totalOrders} total`);

  const pendingApprovalsTotal =
    Number(kpis.totalPendingApprovalsCount ?? kpis.openPartnerApplications + (kpis.pendingPricingApprovalsCount ?? 0));
  const pricingPendingCount = Number(kpis.pendingPricingApprovalsCount ?? 0);
  const actionCountBadge =
    (pendingApprovalsTotal > 0 ? 1 : 0) + (kpis.lowStockCount > 0 ? 1 : 0);

  const summaryKpis = [
    {
      id: 'orders-today',
      title: bi('Pesanan Hari Ini', "Today's Orders"),
      value: todayOrders.toLocaleString('id-ID'),
      tag: orderGrowthTag,
      positive: todayOrders >= yesterdayOrders,
      Icon: ShoppingBag,
      target: 'orders',
    },
    {
      id: 'active-products',
      title: bi('Produk Aktif', 'Active Products'),
      value: kpis.activeProducts.toLocaleString('id-ID'),
      tag: bi(`${kpis.totalProducts} SKU`, `${kpis.totalProducts} SKUs`),
      positive: true,
      Icon: Package,
      target: 'pricing_master',
    },
    {
      id: 'active-hubs',
      title: 'DGOINKS HUB',
      value: kpis.hubsCount.toLocaleString('id-ID'),
      tag: bi('Aktif', 'Active'),
      positive: true,
      Icon: Store,
      target: 'hubs',
    },
    {
      id: 'members',
      title: bi('Anggota', 'Members'),
      value: kpis.registeredMembers.toLocaleString('id-ID'),
      tag: bi(`${kpis.activeUsers} akun`, `${kpis.activeUsers} accts`),
      positive: true,
      Icon: Users,
      target: 'customers',
    },
  ];

  const mainMenuTiles = [
    { id: 'pricing_master', label: bi('Produk', 'Products'), Icon: Package },
    { id: 'inventory', label: bi('Persediaan', 'Inventory'), Icon: Warehouse },
    { id: 'orders', label: bi('Pesanan', 'Orders'), Icon: ShoppingCart },
    { id: 'hubs', label: 'DGOINKS HUB', Icon: Store },
    { id: 'customers', label: bi('Anggota', 'Members'), Icon: Users },
    { id: 'finance', label: bi('Keuangan', 'Finance'), Icon: Wallet },
    { id: 'reports', label: bi('Laporan', 'Reports'), Icon: BarChart3 },
    { id: 'settings', label: bi('Pengaturan', 'Settings'), Icon: Settings },
    { id: '__more__', label: bi('Lainnya', 'More'), Icon: MoreHorizontal },
  ].filter((tile) => {
    if (tile.id === '__more__') return true;
    return canAccessSection ? canAccessSection(tile.id) : true;
  });

  const separation = execBi?.executive.financialSeparation;
  const kpi17List: ExecutiveKpiDefinitionItem[] = execBi?.executive.kpis ?? [];

  return (
    <div className="space-y-5">
      {/* 1. Greeting Banner (Matches Reference Soft Mint Banner) */}
      <section
        aria-label={bi('Sambutan admin', 'Admin greeting')}
        className="relative overflow-hidden rounded-[20px] border border-[#D4EBC8] bg-gradient-to-br from-[#EAF6E5] via-[#F2F9EE] to-[#E3F3DB] px-5 py-4 shadow-[0_2px_12px_rgba(23,75,61,0.05)]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-4 -bottom-4 h-28 w-28 rounded-full bg-[#8FD85B]/20 blur-md"
        />
        <div className="relative flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#171A18]">
              {bi(`Selamat datang, ${firstName}`, `Welcome back, ${firstName}`)}
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-[#425247]">
              {bi('Berikut ringkasan kegiatan hari ini', "Here is today's operational summary")}
            </p>
          </div>
          <div className="mt-2 sm:mt-0 flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
            <span className="rounded-[10px] border border-[#C6E3B7] bg-[#FFFFFF]/80 px-2.5 py-1">
              {todayFormatted}
            </span>
          </div>
        </div>
      </section>

      {/* 2. 2x2 Mobile Summary KPI Grid (4 columns on desktop) */}
      <section aria-label={bi('Ringkasan angka utama', 'Key summary KPIs')}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {summaryKpis.map(({ id, title, value, tag, positive, Icon, target }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === 'active-products' && canAccessSection && !canAccessSection('pricing_master')) {
                  onNavigateSection('products');
                } else {
                  onNavigateSection(target);
                }
              }}
              className="group flex flex-col justify-between rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-3.5 sm:p-4 text-left shadow-[0_2px_10px_rgba(23,26,24,0.04)] transition-all hover:border-[#8FD85B] hover:shadow-sm cursor-pointer min-h-[100px]"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-full bg-[#174B3D] text-[#FFFFFF] shadow-xs">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-display text-xl sm:text-2xl font-bold tabular-nums leading-none text-[#171A18]">
                      {value}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        positive
                          ? 'bg-[#EAF6E5] text-[#174B3D]'
                          : 'bg-[#FEF7E0] text-[#8F5810]'
                      }`}
                    >
                      {tag}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-xs font-medium text-[#68716B]">{title}</p>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 3. "Perlu Tindakan" Cream Action Card + "Aktivitas Terbaru" Grid on Desktop */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Perlu Tindakan */}
        <section
          aria-label={bi('Perlu tindakan', 'Needs action')}
          className="lg:col-span-6 rounded-[20px] border border-[#F4DF9B] bg-[#FFFDF5] p-4 shadow-[0_2px_10px_rgba(143,88,16,0.05)]"
        >
          <div className="flex items-center justify-between gap-2 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#FEF3C7] text-[#B45309]">
                <Megaphone className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 className="font-display text-base font-bold text-[#171A18]">
                {bi('Perlu Tindakan', 'Action Required')}
              </h2>
            </div>
            <span className="rounded-full bg-[#D97706] px-2.5 py-0.5 text-[11px] font-bold text-[#FFFFFF] tabular-nums">
              {actionCountBadge > 0
                ? bi(`${actionCountBadge} Perlu Cek`, `${actionCountBadge} Active`)
                : bi('Aman', 'Clear')}
            </span>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() =>
                onNavigateSection(
                  pricingPendingCount > 0 ? 'pricing_approvals' : 'pm_pending'
                )
              }
              className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[14px] border border-[#F5E8BE] bg-[#FFFFFF] px-3.5 py-2.5 text-left transition-colors hover:border-[#D97706] cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FEF7E0] text-[#D97706]">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[#171A18]">
                    {bi('Persetujuan menunggu', 'Pending approvals')}
                  </p>
                  <p className="truncate text-[11px] sm:text-xs text-[#68716B]">
                    {pendingApprovalsTotal > 0
                      ? bi(
                          `${pricingPendingCount} pengajuan harga & ${kpis.openPartnerApplications} pengajuan mitra`,
                          `${pricingPendingCount} pricing & ${kpis.openPartnerApplications} partner requests`
                        )
                      : bi('Semua pengajuan produk, harga & mitra sudah ditinjau', 'All product, price & partner requests reviewed')}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#68716B]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('inventory')}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[14px] border border-[#F5E8BE] bg-[#FFFFFF] px-3.5 py-2.5 text-left transition-colors hover:border-[#D97706] cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FEF7E0] text-[#D97706]">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[#171A18]">
                    {bi('Stok perlu diperiksa', 'Stock needs inspection')}
                  </p>
                  <p className="truncate text-[11px] sm:text-xs text-[#68716B]">
                    {kpis.lowStockCount > 0
                      ? bi(
                          `${kpis.lowStockCount} produk stok menipis di gudang`,
                          `${kpis.lowStockCount} low-stock products across warehouses`
                        )
                      : bi('Seluruh stok produk masih di atas ambang batas', 'All warehouse stocks are above reorder threshold')}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#68716B]" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* 4. Menu Utama 3x3 Touch Tile Grid (shown clearly on mobile/tablet and quick access on desktop) */}
        <section
          aria-label={bi('Menu utama operasional', 'Main operations menu')}
          className="lg:col-span-6 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Menu Utama', 'Main Menu')}
            </h2>
            {onOpenMoreMenu ? (
              <button
                type="button"
                onClick={onOpenMoreMenu}
                className="text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
              >
                {bi('Semua Modul →', 'All Modules →')}
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            {mainMenuTiles.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === '__more__') {
                    onOpenMoreMenu?.();
                  } else {
                    onNavigateSection(id);
                  }
                }}
                className="flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] px-2 py-3 text-center shadow-[0_2px_8px_rgba(23,26,24,0.03)] transition-all hover:border-[#8FD85B] hover:bg-[#F8FAF8] active:scale-[0.98] cursor-pointer"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="line-clamp-1 text-xs font-semibold text-[#171A18]">{label}</span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* 5. Aktivitas Terbaru Card */}
      <section
        aria-label={bi('Aktivitas terbaru', 'Recent activity')}
        className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_2px_10px_rgba(23,26,24,0.03)]"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E7EBE8]">
          <h2 className="font-display text-base font-bold text-[#171A18]">
            {bi('Aktivitas Terbaru', 'Recent Activity')}
          </h2>
          <button
            type="button"
            onClick={() => onNavigateSection('orders')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
          >
            <span>{bi('Lihat Semua', 'View All')}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {recentOrders.length === 0 ? (
          <div className="py-4">
            <EmptyState
              title={bi('Belum ada aktivitas terbaru', 'No recent activity yet')}
              description={bi(
                'Pesanan pelanggan, pengajuan mitra, dan perubahan katalog terbaru akan tampil di sini.',
                'Latest customer orders, partner requests, and catalog updates will appear here.'
              )}
            />
          </div>
        ) : (
          <div className="divide-y divide-[#E7EBE8]">
            {recentOrders.slice(0, 5).map((ord) => {
              const isFresh = isRecentWithin24h(ord.createdAt);
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onNavigateSection('orders')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-[#F8FAF8] rounded-[10px] px-1 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAF6E5] text-[#174B3D]">
                      <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs sm:text-sm font-semibold text-[#171A18]">
                        {bi(`Pesanan baru #${ord.orderNumber}`, `Order #${ord.orderNumber}`)}
                      </p>
                      <p className="truncate text-[11px] text-[#68716B]">
                        {formatRelativeTime(ord.createdAt, language)} · {ord.buyerName} ·{' '}
                        {formatCurrencyAmount(ord.totalAmount, ord.currency)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {isFresh ? (
                      <span className="rounded-md bg-[#EAF6E5] px-2.5 py-0.5 text-[11px] font-bold text-[#174B3D]">
                        {bi('Baru', 'New')}
                      </span>
                    ) : (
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
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Mobile Toggle for Detailed 17 Executive KPIs & Charts */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setShowFullBiOnMobile((v) => !v)}
          className="flex min-h-[48px] w-full items-center justify-between rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] px-4 py-3 text-xs font-bold text-[#174B3D] shadow-xs cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
            <span>
              {showFullBiOnMobile
                ? bi('Sembunyikan Analitik & 17 KPI Eksekutif', 'Hide Executive BI & 17 KPIs')
                : bi('Lihat Analitik Penjualan & 17 KPI Eksekutif', 'View Sales Analytics & 17 KPIs')}
            </span>
          </span>
          {showFullBiOnMobile ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* 6. Full Executive BI Analytics & Charts (Always visible on Desktop, Expandable on Mobile) */}
      <div className={`space-y-6 ${showFullBiOnMobile ? 'block' : 'hidden lg:block'}`}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-t border-[#E7EBE8] pt-5">
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#171A18]">
              {bi(
                'Analitik Penjualan & 17 KPI Eksekutif Terverifikasi',
                'Verified Sales Analytics & 17 Executive KPIs'
              )}
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-[#68716B]">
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
                  className={`min-h-[34px] rounded-[8px] px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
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
                  className="min-h-[36px] rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#171A18]"
                />
                <span className="text-xs text-[#68716B]">{bi('s/d', 'to')}</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  aria-label={bi('Tanggal akhir', 'End date')}
                  className="min-h-[36px] rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#171A18]"
                />
              </div>
            ) : null}
          </div>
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

            <div className="mt-4 grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F1F3F2] p-3">
                <p className="text-[11px] font-medium text-[#68716B]">
                  {bi('Total Semua Status', 'All-Status Order Total')}
                </p>
                <p className="mt-1 font-display text-sm sm:text-base font-bold tabular-nums text-[#171A18]">
                  {formatCurrencyAmount(separation.totalOrderValueAllStatuses, 'IDR') ?? 'Rp 0'}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#F4DF9B] bg-[#FFFDF5] p-3">
                <p className="text-[11px] font-medium text-[#8F5810]">
                  {bi('Pesanan Belum Dibayar', 'Unpaid Orders')}
                </p>
                <p className="mt-1 font-display text-sm sm:text-base font-bold tabular-nums text-[#8F5810]">
                  {formatCurrencyAmount(separation.unpaidOrdersValue, 'IDR') ?? 'Rp 0'}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#C6E8B3] bg-[#EAF6E5] p-3">
                <p className="text-[11px] font-medium text-[#174B3D]">
                  {bi('Penjualan Terverifikasi', 'Verified Paid Sales')}
                </p>
                <p className="mt-1 font-display text-sm sm:text-base font-bold tabular-nums text-[#174B3D]">
                  {formatCurrencyAmount(separation.verifiedPaidSalesValue, 'IDR') ?? 'Rp 0'}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#F8CACA] bg-[#FFF5F6] p-3">
                <p className="text-[11px] font-medium text-[#9F1F1F]">
                  {bi('Pesanan Dibatalkan', 'Cancelled Orders')}
                </p>
                <p className="mt-1 font-display text-sm sm:text-base font-bold tabular-nums text-[#9F1F1F]">
                  {formatCurrencyAmount(separation.cancelledOrdersValue, 'IDR') ?? 'Rp 0'}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#F8CACA] bg-[#FFF5F6] p-3">
                <p className="text-[11px] font-medium text-[#9F1F1F]">
                  {bi('Pengembalian / Retur', 'Refunds / Returns')}
                </p>
                <p className="mt-1 font-display text-sm sm:text-base font-bold tabular-nums text-[#9F1F1F]">
                  {formatCurrencyAmount(separation.refundedOrReturnedValue, 'IDR') ?? 'Rp 0'}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#8FD85B] bg-[#EAF6E5] p-3">
                <p className="text-[11px] font-semibold text-[#174B3D]">
                  {bi('Pendapatan Bersih', 'Net Verified Revenue')}
                </p>
                <p className="mt-1 font-display text-sm sm:text-base font-bold tabular-nums text-[#174B3D]">
                  {formatCurrencyAmount(separation.netVerifiedRevenue, 'IDR') ?? 'Rp 0'}
                </p>
              </div>
            </div>
          </Card>
        ) : null}

        {/* Full 17 Executive KPIs Scorecard */}
        {kpi17List.length > 0 ? (
          <Card className="border-[#E7EBE8] bg-[#FFFFFF]">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-[#E7EBE8] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#171A18]">
                  {bi(
                    '17 Indikator Kinerja Utama (KPI) Eksekutif',
                    '17 Executive KPIs & Exact Calculation Definitions'
                  )}
                </h3>
                <p className="text-xs text-[#68716B]">
                  {bi(
                    'Ketuk ikon informasi pada tiap KPI untuk melihat rumus perhitungan.',
                    'Click info icon on any KPI to inspect formula.'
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
          </Card>
        ) : null}

        {/* Charts Row: Trend Bar Chart + Payment/Order Donut + Top Products */}
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-6 min-w-0 overflow-hidden border-[#E7EBE8]">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#171A18]">
                  {bi(`Tren Pendapatan (${localizedPeriodLabel})`, `Revenue Trend (${localizedPeriodLabel})`)}
                </h3>
                <p className="text-xs text-[#68716B]">
                  {bi('Nilai Pesanan Aktif vs Penjualan Terverifikasi Lunas.', 'Active Order Value vs Paid Revenue.')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#68716B]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#F0AD55]" />
                  {bi('Pesanan Aktif', 'Active Orders')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#174B3D]" />
                  {bi('Terverifikasi', 'Verified')}
                </span>
              </div>
            </div>

            {visibleSeries.length === 0 ? (
              <div className="mt-6">
                <EmptyState
                  title={bi('Belum ada aktivitas pesanan pada rentang ini', 'No order activity recorded in this window')}
                  description={bi(
                    'Grafik pendapatan harian akan muncul setelah ada pesanan di periode ini.',
                    'Daily revenue columns appear here when orders exist.'
                  )}
                />
              </div>
            ) : (
              <div className="mt-6 overflow-x-auto">
                <div className="flex h-48 min-w-[360px] items-end gap-3 border-b border-[#E7EBE8] pb-3 pt-4">
                  {visibleSeries.map((day) => {
                    const grossH = Math.max(6, Math.round((day.grossAmount / maxBarValue) * 150));
                    const verH = Math.max(
                      day.verifiedRevenue > 0 ? 6 : 2,
                      Math.round((day.verifiedRevenue / maxBarValue) * 150)
                    );
                    return (
                      <div key={day.date ?? Math.random()} className="flex flex-1 flex-col items-center gap-1.5">
                        <div className="flex items-end gap-1">
                          <div style={{ height: `${grossH}px` }} className="w-3 rounded-t-[4px] bg-[#F0AD55]" />
                          <div style={{ height: `${verH}px` }} className="w-3 rounded-t-[4px] bg-[#174B3D]" />
                        </div>
                        <span className="text-[10px] font-medium tabular-nums text-[#68716B]">
                          {String(day.date ?? '').slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          <Card className="lg:col-span-3 min-w-0 flex flex-col justify-between border-[#E7EBE8]">
            <div>
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Status Pembayaran', 'Payment Status')}
              </h3>
              <p className="text-xs text-[#68716B]">
                {bi(`${sales.ordersCount} pesanan pada ${localizedPeriodLabel}`, `${sales.ordersCount} orders`)}
              </p>
            </div>
            <div className="my-4 flex items-center justify-center">
              <div className="relative flex h-36 w-36 items-center justify-center">
                <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
                  <circle cx="18" cy="18" r="14" fill="none" stroke="#F1F3F2" strokeWidth="4.5" />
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
                  <p className="font-display text-xl font-bold tabular-nums text-[#171A18]">
                    {sales.ordersCount}
                  </p>
                  <p className="text-[11px] font-medium text-[#68716B]">{bi('Pesanan', 'Orders')}</p>
                </div>
              </div>
            </div>
            <div className="space-y-1.5 border-t border-[#E7EBE8] pt-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#174B3D]" />
                  {bi('Lunas', 'Paid')}
                </span>
                <span className="font-semibold tabular-nums">{sales.verifiedPaidOrdersCount} ({verifiedPct}%)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F0AD55]" />
                  {bi('Menunggu', 'Pending')}
                </span>
                <span className="font-semibold tabular-nums">{sales.pendingPaymentOrdersCount} ({pendingPct}%)</span>
              </div>
            </div>
          </Card>

          <Card className="lg:col-span-3 min-w-0 border-[#E7EBE8]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('SKU Terlaris', 'Top Selling SKUs')}
              </h3>
              <Package className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            </div>
            {topProducts.length === 0 ? (
              <p className="mt-4 text-xs text-[#68716B]">
                {bi('Belum ada penjualan produk tercatat pada periode ini.', 'No completed product sales in this period yet.')}
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {topProducts.map((tp) => (
                  <div
                    key={tp.productId}
                    className="flex items-center justify-between rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate text-xs font-semibold text-[#171A18]">{tp.name}</p>
                      <p className="text-[11px] text-[#68716B]">
                        {bi(`${tp.unitsSold} unit terjual`, `${tp.unitsSold} units sold`)}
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
        </div>

        {/* Low stock explicit list */}
        {lowStockAlerts.length > 0 ? (
          <Card className="border-[#E7EBE8] bg-[#FFFFFF]">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7EBE8]">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Daftar Produk Stok Menipis', 'Low Stock Inventory Watchlist')}
              </h3>
              <Button variant="outline" size="sm" onClick={() => onNavigateSection('inventory')}>
                {bi('Kelola Persediaan', 'Manage Inventory')}
              </Button>
            </div>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {lowStockAlerts.map((ls, idx) => (
                <button
                  key={`${ls.productId}-${idx}`}
                  type="button"
                  onClick={() => onNavigateSection('inventory')}
                  className="flex items-center justify-between rounded-[12px] border border-[#F8CACA] bg-[#FFF5F6] px-3 py-2.5 text-left hover:border-[#E56D7C] cursor-pointer"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-[#9F1F1F]">{ls.productName}</p>
                    <p className="truncate text-[11px] text-[#7D2E2E]">{ls.warehouseName}</p>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-bold text-[#9F1F1F]">
                    {bi(`${ls.quantityAvailable} unit`, `${ls.quantityAvailable} left`)}
                  </span>
                </button>
              ))}
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
