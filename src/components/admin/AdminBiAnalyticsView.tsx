import {
  ArrowRightLeft,
  BarChart3,
  Building2,
  Coins,
  Package,
  ShoppingCart,
  Users,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  CommissionWalletAnalyticsResult,
  CustomerAnalyticsResult,
  ExecutiveDashboardMetrics,
  InventoryAnalyticsResult,
  PartnerAnalyticsResult,
  ProductAnalyticsResult,
  SalesAnalyticsResult,
} from '../../shared/businessIntelligence';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

type BiTab = 'customers' | 'partners' | 'sales' | 'products' | 'inventory' | 'commissions';

interface BiAnalyticsPayload {
  ok: boolean;
  window: { preset: string; startDay: string | null; endDay: string | null; label: string; timezone: string };
  executive: ExecutiveDashboardMetrics;
  customerAnalytics: CustomerAnalyticsResult;
  partnerAnalytics: PartnerAnalyticsResult;
  salesAnalytics: SalesAnalyticsResult;
  productAnalytics: ProductAnalyticsResult;
  inventoryAnalytics: InventoryAnalyticsResult;
  commissionWalletAnalytics: CommissionWalletAnalyticsResult;
  metadata: {
    lastUpdatedWib: string;
    dataSource: string;
    periodLabel: string;
    processingStatus: string;
  };
}

interface AdminBiAnalyticsViewProps {
  onNavigateSection: (sectionId: string) => void;
}

export function AdminBiAnalyticsView({ onNavigateSection }: AdminBiAnalyticsViewProps) {
  const { bi } = useLocalizedCopy();
  const [activeTab, setActiveTab] = useState<BiTab>('customers');
  const [period, setPeriod] = useState<'all' | 'today' | 'week' | 'month' | 'year' | 'custom'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<BiAnalyticsPayload | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period });
      if (period === 'custom' && dateFrom && dateTo) {
        params.set('dateFrom', dateFrom);
        params.set('dateTo', dateTo);
      }
      const res = await apiFetch(`/api/enterprise/bi/analytics?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat Business Intelligence.', 'Failed to load BI analytics.'));
        return;
      }
      setData(json);
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan analitik BI.', 'Unable to reach BI analytics service.'));
    } finally {
      setLoading(false);
    }
  }, [period, dateFrom, dateTo]);

  useEffect(() => {
    if (period === 'custom' && (!dateFrom || !dateTo)) return;
    loadAnalytics();
  }, [loadAnalytics, period, dateFrom, dateTo]);

  const fmtIdr = (val: number | null | undefined) =>
    val == null ? '-' : formatCurrencyAmount(val, 'IDR') ?? 'Rp 0';

  if (loading && !data) return <LoadingState rows={6} />;
  if (error) return <ErrorState message={error} onRetry={loadAnalytics} />;
  if (!data) return null;

  const {
    customerAnalytics,
    partnerAnalytics,
    salesAnalytics,
    productAnalytics,
    inventoryAnalytics,
    commissionWalletAnalytics,
    metadata,
  } = data;

  const tabs: Array<{ id: BiTab; label: string; Icon: typeof Users }> = [
    { id: 'customers', label: bi('1. Pelanggan', '1. Customers'), Icon: Users },
    { id: 'partners', label: bi('2. Mitra', '2. Partners'), Icon: Building2 },
    { id: 'sales', label: bi('3. Penjualan', '3. Sales'), Icon: ShoppingCart },
    { id: 'products', label: bi('4. Produk', '4. Products'), Icon: Package },
    { id: 'inventory', label: bi('5. Persediaan', '5. Inventory'), Icon: Warehouse },
    { id: 'commissions', label: bi('6. Komisi & Wallet', '6. Commissions & Wallet'), Icon: Coins },
  ];

  const periodOptions = [
    { id: 'all' as const, label: bi('Semua Periode', 'All Time') },
    { id: 'today' as const, label: bi('Hari Ini', 'Today') },
    { id: 'week' as const, label: bi('7 Hari', '7 Days') },
    { id: 'month' as const, label: bi('Bulan Ini', 'This Month') },
    { id: 'year' as const, label: bi('Tahun Ini', 'This Year') },
    { id: 'custom' as const, label: bi('Kustom', 'Custom') },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Period Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#171A18]">
            {bi('Modul Business Intelligence (6 Pilar)', 'Business Intelligence Module (6 Pillars)')}
          </h2>
          <p className="mt-0.5 text-sm text-[#68716B]">
            {bi(
              'Analisis mendalam berbasis fakta database Turso tanpa asumsi atau proyeksi fiktif.',
              'Deep operational analytics grounded strictly in Turso records with zero fabricated projections.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-1">
            {periodOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded-[8px] px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  period === opt.id
                    ? 'bg-[#174B3D] text-[#FFFFFF]'
                    : 'text-[#68716B] hover:bg-[#F8FAF8]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {period === 'custom' ? (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2 py-1 text-xs"
              />
              <span className="text-xs text-[#68716B]">s/d</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2 py-1 text-xs"
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Metadata Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-4 py-2.5 text-xs text-[#68716B]">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span>
            <strong className="text-[#171A18]">{bi('Diperbarui:', 'Last updated:')}</strong>{' '}
            {metadata.lastUpdatedWib}
          </span>
          <span>
            <strong className="text-[#171A18]">{bi('Periode data:', 'Data period:')}</strong>{' '}
            {metadata.periodLabel}
          </span>
          <span>
            <strong className="text-[#171A18]">{bi('Status:', 'Status:')}</strong>{' '}
            {metadata.processingStatus}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => onNavigateSection('reports')}>
            <BarChart3 className="h-3.5 w-3.5" />
            <span>{bi('Pusat Laporan', 'Reporting Center')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onNavigateSection('reconciliation')}>
            <ArrowRightLeft className="h-3.5 w-3.5" />
            <span>{bi('Rekonsiliasi', 'Reconciliation')}</span>
          </Button>
        </div>
      </div>

      {/* 6 Pillar Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-2">
        {tabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-[10px] px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#EAF6E5] text-[#174B3D] border border-[#8FD85B]'
                  : 'text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#171A18]'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. CUSTOMER ANALYTICS */}
      {activeTab === 'customers' ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Pelanggan Terdaftar', 'Registered Customers')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#171A18]">
                {customerAnalytics.totalRegisteredCustomers}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Pelanggan Baru (Periode)', 'New in Period')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">
                {customerAnalytics.newCustomersInPeriod}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Pelanggan Aktif Beli', 'Active Buyers')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#5B8DEF]">
                {customerAnalytics.activePurchasingCustomers}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Pembeli Berulang (>=2x)', 'Repeat Buyers')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#9566D9]">
                {customerAnalytics.repeatCustomersCount}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Rata-Rata Nilai Pesanan', 'Average Order Value')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
                {customerAnalytics.averageOrderValue != null
                  ? fmtIdr(customerAnalytics.averageOrderValue)
                  : bi('Data belum cukup', 'Insufficient data')}
              </p>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-6 border-[#E7EBE8]">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Pertumbuhan Pelanggan Bulanan (WIB)', 'Monthly Customer Growth (WIB)')}
              </h3>
              {customerAnalytics.growthByMonth.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title={bi('Belum ada data pertumbuhan', 'No customer growth records')}
                    description={customerAnalytics.dataNote ?? bi('Belum ada akun pelanggan.', 'No customer accounts yet.')}
                  />
                </div>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {customerAnalytics.growthByMonth.map((g) => {
                    const maxCum = Math.max(
                      1,
                      ...customerAnalytics.growthByMonth.map((m) => m.cumulativeCustomers)
                    );
                    const pct = Math.max(8, Math.round((g.cumulativeCustomers / maxCum) * 100));
                    return (
                      <div key={g.month} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-mono font-semibold text-[#171A18]">{g.month}</span>
                          <span className="text-[#68716B]">
                            +{g.newCustomers} baru · Total {g.cumulativeCustomers}
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-[#F1F3F2] overflow-hidden">
                          <div className="h-full rounded-full bg-[#8FD85B]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card className="lg:col-span-6 border-[#E7EBE8]">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Segmentasi & Frekuensi Transaksi', 'Segmentation & Transaction Frequency')}
              </h3>
              <div className="mt-4 space-y-2.5">
                {customerAnalytics.segmentation.map((s) => (
                  <div
                    key={s.segment}
                    className="flex items-center justify-between rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#171A18]">{s.segment}</p>
                      <p className="text-[#68716B]">
                        {bi('Belanja terverifikasi:', 'Verified spend:')} {fmtIdr(s.totalSpend)}
                      </p>
                    </div>
                    <span className="rounded bg-[#EAF6E5] px-2.5 py-1 font-mono font-bold text-[#174B3D]">
                      {s.count} {bi('akun', 'accounts')}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-[#E7EBE8]">
                {customerAnalytics.frequencyDistribution.map((f) => (
                  <div key={f.bucket} className="rounded-[8px] bg-[#F1F3F2] p-2 text-center">
                    <p className="text-[11px] text-[#68716B]">{f.bucket}</p>
                    <p className="font-display text-base font-bold text-[#171A18]">{f.customerCount}</p>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card className="border-[#E7EBE8]">
            <h3 className="font-display text-base font-bold text-[#171A18]">
              {bi('Riwayat & Nilai Pembelian Pelanggan Teratas', 'Top Customers Purchase History & Value')}
            </h3>
            {customerAnalytics.topCustomers.length === 0 ? (
              <p className="mt-3 text-xs text-[#68716B]">
                {bi('Belum ada riwayat pembelian pelanggan pada periode ini.', 'No customer purchase history in this window.')}
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F1F3F2] text-[#171A18]">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Member ID</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('Nama Pelanggan', 'Customer Name')}</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('Jml Pesanan', 'Orders')}</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('Pesanan Lunas', 'Verified Paid')}</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('Nilai Aktif', 'Gross Active')}</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('Belanja Terverifikasi', 'Verified Spend')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7EBE8]">
                    {customerAnalytics.topCustomers.map((c) => (
                      <tr key={c.userId}>
                        <td className="px-3 py-2 font-mono">{c.memberId}</td>
                        <td className="px-3 py-2 font-semibold">{c.fullName}</td>
                        <td className="px-3 py-2">{c.ordersCount}</td>
                        <td className="px-3 py-2">{c.verifiedOrdersCount}</td>
                        <td className="px-3 py-2 tabular-nums">{fmtIdr(c.grossSpend)}</td>
                        <td className="px-3 py-2 font-bold tabular-nums text-[#174B3D]">
                          {fmtIdr(c.verifiedSpend)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* 2. PARTNER ANALYTICS */}
      {activeTab === 'partners' ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">Reseller</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">
                {partnerAnalytics.tierCounts.reseller}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">DGOINKS Hub</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#57B9B2]">
                {partnerAnalytics.tierCounts.dgoinks_hub}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Arsip Distributor (Nonaktif)', 'Legacy Distributors')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#5B8DEF]">
                {partnerAnalytics.tierCounts.distributor}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Arsip Institusional (Nonaktif)', 'Legacy Institutional')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#9566D9]">
                {partnerAnalytics.tierCounts.strategic_partner}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Mitra Aktif', 'Active Partners')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">
                {partnerAnalytics.activePartnersCount}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Mitra Non-Aktif', 'Inactive / Pending')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#8F5810]">
                {partnerAnalytics.inactiveOrUnapprovedCount}
              </p>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-5 border-[#E7EBE8]">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Status Pengajuan Kemitraan', 'Partner Application Pipeline')}
              </h3>
              {partnerAnalytics.applicationStatusBreakdown.length === 0 ? (
                <p className="mt-4 text-xs text-[#68716B]">
                  {bi('Belum ada pengajuan kemitraan tercatat.', 'No partner applications recorded.')}
                </p>
              ) : (
                <div className="mt-4 space-y-2">
                  {partnerAnalytics.applicationStatusBreakdown.map((st) => (
                    <div
                      key={st.status}
                      className="flex items-center justify-between rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[#171A18]">{st.status}</span>
                      <span className="font-mono font-bold text-[#174B3D]">{st.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="lg:col-span-7 border-[#E7EBE8]">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Performa Mitra Berdasarkan Transaksi Valid', 'Partner Performance (Valid Transactions Only)')}
              </h3>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Hanya menghitung pesanan sah & pembayaran terverifikasi tanpa penilaian asumsi.',
                  'Counts only valid orders & verified paid transactions without assumption scoring.'
                )}
              </p>
              {partnerAnalytics.partnerPerformance.length === 0 ? (
                <p className="mt-4 text-xs text-[#68716B]">
                  {bi('Belum ada profil mitra atau transaksi mitra yang terhubung.', 'No partner profiles or linked transactions yet.')}
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F1F3F2]">
                      <tr>
                        <th className="px-3 py-2">Kode</th>
                        <th className="px-3 py-2">Usaha</th>
                        <th className="px-3 py-2">Tier</th>
                        <th className="px-3 py-2">Pesanan Sah</th>
                        <th className="px-3 py-2">Terverifikasi Lunas</th>
                        <th className="px-3 py-2">Komisi Valid</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7EBE8]">
                      {partnerAnalytics.partnerPerformance.map((p) => (
                        <tr key={p.partnerId}>
                          <td className="px-3 py-2 font-mono">{p.partnerCode}</td>
                          <td className="px-3 py-2 font-semibold">{p.businessName}</td>
                          <td className="px-3 py-2">{p.partnerTier}</td>
                          <td className="px-3 py-2">{p.validOrdersCount}</td>
                          <td className="px-3 py-2 font-bold text-[#174B3D] tabular-nums">
                            {fmtIdr(p.verifiedTransactionValue)}
                          </td>
                          <td className="px-3 py-2 tabular-nums">{fmtIdr(p.recordedCommissions)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : null}

      {/* 3. SALES ANALYTICS */}
      {activeTab === 'sales' ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Total Pesanan', 'Total Orders')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#171A18]">
                {salesAnalytics.totalOrdersCount}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Pesanan Lunas', 'Verified Paid')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">
                {salesAnalytics.verifiedPaidOrdersCount}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Nilai Pesanan Aktif', 'Active Order Value')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#8F5810]">
                {fmtIdr(salesAnalytics.grossActiveOrderValue)}
              </p>
            </Card>
            <Card padding="sm" className="border-[#C6E8B3] bg-[#EAF6E5]">
              <p className="text-xs text-[#174B3D]">{bi('Pendapatan Terverifikasi', 'Verified Revenue')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
                {fmtIdr(salesAnalytics.verifiedPaidRevenue)}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Rata-Rata Order Lunas', 'Avg Verified Order')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#171A18]">
                {salesAnalytics.averageOrderValue != null
                  ? fmtIdr(salesAnalytics.averageOrderValue)
                  : bi('Belum cukup', 'N/A')}
              </p>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="border-[#E7EBE8]">
              <h3 className="font-display text-sm font-bold text-[#171A18]">
                {bi('Berdasarkan Kanal Penjualan', 'By Sales Channel')}
              </h3>
              <div className="mt-3 space-y-2">
                {salesAnalytics.byChannel.length === 0 ? (
                  <p className="text-xs text-[#68716B]">{bi('Belum ada data kanal.', 'No channel data.')}</p>
                ) : (
                  salesAnalytics.byChannel.map((c) => (
                    <div key={c.channel} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span>{c.channel}</span>
                        <span>{c.ordersCount} pesanan</span>
                      </div>
                      <div className="mt-1 flex justify-between text-[#68716B]">
                        <span>Aktif: {fmtIdr(c.grossValue)}</span>
                        <span className="font-bold text-[#174B3D]">Lunas: {fmtIdr(c.verifiedRevenue)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card className="border-[#E7EBE8]">
              <h3 className="font-display text-sm font-bold text-[#171A18]">
                {bi('Berdasarkan Kategori Produk', 'By Product Category')}
              </h3>
              <div className="mt-3 space-y-2">
                {salesAnalytics.byCategory.length === 0 ? (
                  <p className="text-xs text-[#68716B]">{bi('Belum ada data kategori.', 'No category data.')}</p>
                ) : (
                  salesAnalytics.byCategory.map((c) => (
                    <div key={c.categoryName} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span>{c.categoryName}</span>
                        <span>{c.units} unit</span>
                      </div>
                      <div className="mt-1 flex justify-between text-[#68716B]">
                        <span>Nilai Order:</span>
                        <span className="font-bold text-[#174B3D]">{fmtIdr(c.orderValue)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card className="border-[#E7EBE8]">
              <h3 className="font-display text-sm font-bold text-[#171A18]">
                {bi('Berdasarkan Jenis Pelanggan & Pembatalan', 'By Customer Type & Cancellations')}
              </h3>
              <div className="mt-3 space-y-2">
                {salesAnalytics.byCustomerType.map((c) => (
                  <div key={c.customerType} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>{c.customerType}</span>
                      <span>{c.ordersCount} pesanan</span>
                    </div>
                    <div className="mt-1 flex justify-between text-[#68716B]">
                      <span>Aktif: {fmtIdr(c.grossValue)}</span>
                      <span className="font-bold text-[#174B3D]">Lunas: {fmtIdr(c.verifiedRevenue)}</span>
                    </div>
                  </div>
                ))}
                <div className="rounded-[10px] border border-[#F8CACA] bg-[#FFF5F6] p-2.5 text-xs text-[#9F1F1F]">
                  <p className="font-semibold">
                    {bi('Dibatalkan:', 'Cancelled:')} {salesAnalytics.cancelledOrdersCount} (
                    {fmtIdr(salesAnalytics.cancelledValue)})
                  </p>
                  <p className="mt-0.5">
                    {bi('Retur / Pengembalian:', 'Returned / Refund:')} {salesAnalytics.returnedOrdersCount} (
                    {fmtIdr(salesAnalytics.refundedValue)})
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {/* 4. PRODUCT ANALYTICS */}
      {activeTab === 'products' ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-[#E7EBE8]">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Produk Paling Banyak Dipesan & Nilai Tertinggi', 'Most Ordered & Highest Value Products')}
              </h3>
              {productAnalytics.topOrderedProducts.length === 0 ? (
                <p className="mt-4 text-xs text-[#68716B]">
                  {bi('Belum ada item pesanan tercatat.', 'No product order lines recorded yet.')}
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F1F3F2]">
                      <tr>
                        <th className="px-3 py-2">SKU</th>
                        <th className="px-3 py-2">Produk</th>
                        <th className="px-3 py-2">Unit</th>
                        <th className="px-3 py-2">Frekuensi</th>
                        <th className="px-3 py-2">Nilai Transaksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7EBE8]">
                      {productAnalytics.topOrderedProducts.map((p) => (
                        <tr key={p.productId}>
                          <td className="px-3 py-2 font-mono">{p.sku ?? '-'}</td>
                          <td className="px-3 py-2 font-semibold">{p.name}</td>
                          <td className="px-3 py-2 font-bold">{p.unitsOrdered}</td>
                          <td className="px-3 py-2">{p.orderFrequency}x</td>
                          <td className="px-3 py-2 font-bold text-[#174B3D] tabular-nums">
                            {fmtIdr(p.transactionValue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="border-[#E7EBE8]">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Produk Tidak Bergerak & Stok Rendah', 'Slow / Non-Moving & Low Stock Products')}
              </h3>
              <div className="mt-4 space-y-4">
                <div>
                  <p className="text-xs font-semibold text-[#68716B]">
                    {bi('Produk Tanpa Pesanan pada Periode (Non-Moving)', 'Products with Zero Orders in Window')}
                  </p>
                  {productAnalytics.slowMovingProducts.length === 0 ? (
                    <p className="mt-1 text-xs text-[#174B3D]">{bi('Semua produk memiliki pergerakan pesanan.', 'All products moved.')}</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {productAnalytics.slowMovingProducts.slice(0, 12).map((p) => (
                        <span
                          key={p.productId}
                          className="rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 py-1 text-xs text-[#171A18]"
                        >
                          {p.name} ({p.availableStock} stok)
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-[#E7EBE8] pt-3">
                  <p className="text-xs font-semibold text-[#9F1F1F]">
                    {bi('Kebutuhan Pengadaan Berbasis Data Historis', 'Historical Data Procurement Signals')}
                  </p>
                  {productAnalytics.procurementNeeds.length === 0 ? (
                    <p className="mt-1 text-xs text-[#68716B]">
                      {bi(
                        'Belum ada produk yang berada di bawah ambang stok minimum atau memerlukan pengadaan berbasis riwayat penjualan.',
                        'No products below minimum stock threshold requiring historical-based procurement.'
                      )}
                    </p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {productAnalytics.procurementNeeds.map((need) => (
                        <div
                          key={need.productId}
                          className="rounded-[10px] border border-[#F4DF9B] bg-[#FFFDF5] p-2.5 text-xs"
                        >
                          <div className="flex justify-between font-semibold">
                            <span>{need.name}</span>
                            <span className="text-[#9F1F1F]">
                              {need.availableStock} stok | {need.historicalUnitsSold} terjual
                            </span>
                          </div>
                          <p className="mt-1 text-[#734A08]">{need.basisNote}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {/* 5. INVENTORY ANALYTICS */}
      {activeTab === 'inventory' ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Stok Tersedia', 'Available Stock')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">
                {inventoryAnalytics.totalAvailable}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Stok Direservasi', 'Reserved Stock')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#8F5810]">
                {inventoryAnalytics.totalReserved}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Stok Masuk (Ledger)', 'Inbound Movements')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#57B9B2]">
                +{inventoryAnalytics.stockInUnits}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Stok Keluar (Ledger)', 'Outbound Movements')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#5B8DEF]">
                -{inventoryAnalytics.stockOutUnits}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Rusak / Kedaluwarsa', 'Damaged / Expired')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#E56D7C]">
                {inventoryAnalytics.damagedOrLostUnits}
              </p>
            </Card>
          </div>

          <Card className="border-[#E7EBE8]">
            {(() => {
              const reconRows = inventoryAnalytics.ledgerReconciliation;
              const mismatchCount = reconRows.filter((r) => !r.matched).length;
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-bold text-[#171A18]">
                        {bi(
                          'Rekonsiliasi Saldo Stok vs Buku Besar Mutasi (inventory_balances vs inventory_movements)',
                          'Inventory Balance vs Movement Ledger Reconciliation'
                        )}
                      </h3>
                      <p className="text-xs text-[#68716B]">
                        {bi(
                          'Memeriksa kesesuaian stok fisik (tersedia + reservasi) terhadap akumulasi ledger inventory_movements.',
                          'Verifies warehouse on-hand stock (available + reserved) against cumulative inventory_movements.'
                        )}
                      </p>
                    </div>
                    <StatusBadge
                      tone={mismatchCount === 0 ? 'success' : 'error'}
                      label={
                        mismatchCount === 0
                          ? bi('Semua Saldo Cocok', 'All Balances Reconciled')
                          : bi(
                              `${mismatchCount} Selisih Terdeteksi`,
                              `${mismatchCount} Mismatches`
                            )
                      }
                    />
                  </div>

                  {reconRows.length === 0 ? (
                    <p className="mt-4 text-xs text-[#68716B]">
                      {bi('Belum ada catatan saldo persediaan untuk direkonsiliasi.', 'No stock balances recorded yet.')}
                    </p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F1F3F2]">
                          <tr>
                            <th className="px-3 py-2">Produk</th>
                            <th className="px-3 py-2">Gudang</th>
                            <th className="px-3 py-2">Tersedia / Reservasi</th>
                            <th className="px-3 py-2">Net Ledger Mutasi</th>
                            <th className="px-3 py-2">Selisih</th>
                            <th className="px-3 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E7EBE8]">
                          {reconRows.map((r) => (
                            <tr key={`${r.productId}-${r.warehouseId}`}>
                              <td className="px-3 py-2 font-semibold">{r.productName}</td>
                              <td className="px-3 py-2">{r.warehouseName}</td>
                              <td className="px-3 py-2 tabular-nums">
                                {r.recordedAvailable} + {r.recordedReserved} = {r.recordedOnHand}
                              </td>
                              <td className="px-3 py-2 tabular-nums">{r.ledgerCalculatedNet}</td>
                              <td className="px-3 py-2 tabular-nums font-bold">{r.variance}</td>
                              <td className="px-3 py-2">
                                <StatusBadge
                                  tone={r.matched ? 'success' : 'error'}
                                  label={r.matched ? 'COCOK' : 'SELISIH'}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              );
            })()}
          </Card>
        </div>
      ) : null}

      {/* 6. COMMISSION & WALLET ANALYTICS */}
      {activeTab === 'commissions' ? (
        <div className="space-y-6">
          <div className="rounded-[12px] border border-[#C6E8B3] bg-[#EAF6E5] px-4 py-3 text-xs text-[#174B3D]">
            <strong>{bi('Kebijakan Komisi Direct Referral Level 1:', 'Direct Referral Level 1 Policy:')}</strong>{' '}
            {bi(
              `Atribusi langsung 1 tingkat aktif (${commissionWalletAnalytics.directReferralCount} tautan referral langsung, ${commissionWalletAnalytics.activePoliciesCount} kebijakan aktif). Sistem melarang keras struktur MLM atau downline berjenjang.`,
              `Single-level direct referral only (${commissionWalletAnalytics.directReferralCount} direct links, ${commissionWalletAnalytics.activePoliciesCount} active policies). MLM & multi-tier structures are strictly prohibited.`
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Komisi Menunggu Tinjauan', 'Pending Review')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#8F5810]">
                {fmtIdr(commissionWalletAnalytics.pendingApprovalAmount)}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Disetujui / Dikreditkan', 'Approved / Credited')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
                {fmtIdr(
                  commissionWalletAnalytics.approvedNotCreditedAmount +
                    commissionWalletAnalytics.creditedAmount
                )}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Saldo Wallet (Ledger)', 'Ledger Wallet Available')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
                {fmtIdr(commissionWalletAnalytics.ledgerDerivedAvailableTotal)}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Settlement Tertunda / Selesai', 'Settlements Prep / Done')}</p>
              <p className="mt-1 font-display text-sm font-bold text-[#171A18]">
                {commissionWalletAnalytics.preparedSettlementsCount} ({fmtIdr(commissionWalletAnalytics.preparedSettlementsAmount)}) /{' '}
                {commissionWalletAnalytics.reconciledSettlementsCount}
              </p>
            </Card>
          </div>

          <Card className="border-[#E7EBE8]">
            <h3 className="font-display text-base font-bold text-[#171A18]">
              {bi('Verifikasi Saldo Dompet Mitra Berbasis Ledger', 'Ledger-Derived Partner Wallet Verification')}
            </h3>
            {commissionWalletAnalytics.walletSummaries.length === 0 ? (
              <p className="mt-3 text-xs text-[#68716B]">
                {bi('Belum ada dompet mitra aktif.', 'No partner wallets initialized yet.')}
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F1F3F2]">
                    <tr>
                      <th className="px-3 py-2">Kode Mitra</th>
                      <th className="px-3 py-2">Nama Mitra</th>
                      <th className="px-3 py-2">Tier</th>
                      <th className="px-3 py-2">Tersedia (Ledger)</th>
                      <th className="px-3 py-2">Dicadangkan</th>
                      <th className="px-3 py-2">Status Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7EBE8]">
                    {commissionWalletAnalytics.walletSummaries.map((w) => (
                      <tr key={w.walletId}>
                        <td className="px-3 py-2 font-mono">{w.partnerCode}</td>
                        <td className="px-3 py-2 font-semibold">{w.partnerName}</td>
                        <td className="px-3 py-2">{w.partnerTier}</td>
                        <td className="px-3 py-2 font-bold text-[#174B3D] tabular-nums">
                          {fmtIdr(w.ledgerAvailable)}
                        </td>
                        <td className="px-3 py-2 tabular-nums">{fmtIdr(w.ledgerReserved)}</td>
                        <td className="px-3 py-2">
                          <StatusBadge
                            tone={w.balanceMatched ? 'success' : 'error'}
                            label={w.balanceMatched ? 'COCOK' : 'SELISIH'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
