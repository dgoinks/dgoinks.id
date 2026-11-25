import { Download, FileText, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount, type AuthenticatedUser } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';

interface PortalBiOverviewResponse {
  ok: boolean;
  scope: { level: string; roleCode: string; partnerId?: string | null; partnerTier?: string | null };
  allowedReportTypes: string[];
  summary: {
    ordersCount: number;
    verifiedPaidOrdersCount: number;
    grossOrderValue: number;
    verifiedPaidValue: number;
    stockUnits: number;
    lowStockCount: number;
    commissionCredited: number;
    commissionPending: number;
    walletAvailableBalance: number;
    walletReservedBalance: number;
    settlementBatchesCount: number;
    directReferralsCount: number;
  };
  metadata: {
    lastUpdatedWib: string;
    dataSource: string;
    periodLabel: string;
    processingStatus: string;
  };
}

interface PortalReportResponse {
  ok: boolean;
  reportType: string;
  title: string;
  periodLabel: string;
  generatedAtWib: string;
  appliedFiltersSummary: string;
  dataSource: string;
  creatorIdentity: string;
  summaryItems: Array<{ label: string; value: string }>;
  headers: string[];
  rows: Array<Array<unknown>>;
  totalsRow: Array<unknown>;
  dataNote: string | null;
}

const REPORT_LABELS: Record<string, string> = {
  orders: 'Laporan Pesanan Saya',
  sales: 'Ringkasan Penjualan Terverifikasi',
  payments: 'Laporan Pembayaran',
  inventory: 'Laporan Stok Gudang Mitra',
  movements: 'Mutasi Stok Mitra',
  commissions: 'Laporan Komisi Direct Level 1',
  wallets: 'Saldo Wallet Berbasis Ledger',
  settlements: 'Riwayat Settlement Mitra',
};

export function PortalBiReportsPanel({ user }: { user: AuthenticatedUser }) {
  const { bi } = useLocalizedCopy();
  const [overview, setOverview] = useState<PortalBiOverviewResponse | null>(null);
  const [reportType, setReportType] = useState('orders');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [query, setQuery] = useState('');
  const [reportData, setReportData] = useState<PortalReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ovRes = await apiFetch('/api/portal/bi/overview', { credentials: 'same-origin' });
      const ovJson = await ovRes.json();
      if (!ovRes.ok) {
        setError(ovJson.message ?? bi('Gagal memuat ringkasan BI portal.', 'Failed to load portal analytics.'));
        return;
      }
      setOverview(ovJson);

      const allowed = Array.isArray(ovJson.allowedReportTypes) ? ovJson.allowedReportTypes : ['orders'];
      const activeType = allowed.includes(reportType) ? reportType : allowed[0];
      if (activeType !== reportType) setReportType(activeType);

      const params = new URLSearchParams({ type: activeType });
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (query.trim()) params.set('q', query.trim());

      const repRes = await apiFetch(`/api/portal/bi/reports?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const repJson = await repRes.json();
      if (repRes.ok) setReportData(repJson);
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan analitik portal.', 'Unable to reach portal BI service.'));
    } finally {
      setLoading(false);
    }
  }, [reportType, dateFrom, dateTo, query]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleExport = async (fmt: 'csv' | 'pdf') => {
    setExporting(fmt);
    try {
      const params = new URLSearchParams({ type: reportType, format: fmt });
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (query.trim()) params.set('q', query.trim());

      const res = await apiFetch(`/api/portal/bi/reports?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `dgoinks-portal-${reportType}.${fmt}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(null);
    }
  };

  if (loading && !overview) return <LoadingState rows={4} />;
  if (error) return <ErrorState message={error} onRetry={loadAll} />;
  if (!overview) return null;

  const isPartner = overview.scope.level === 'partner_scoped';
  const fmtIdr = (v: number) => formatCurrencyAmount(v, 'IDR') ?? 'Rp 0';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#171A18]">
            {isPartner
              ? bi('Analitik & Laporan Mitra (Data Terbatas Akun Anda)', 'Partner BI & Self-Service Reports')
              : bi('Ringkasan Transaksi & Laporan Pelanggan', 'Customer Transaction Analytics & Reports')}
          </h2>
          <p className="mt-0.5 text-xs text-[#68716B]">
            {overview.metadata.processingStatus} · {overview.metadata.lastUpdatedWib}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={exporting !== null}
            onClick={() => handleExport('csv')}
          >
            <Download className="h-4 w-4" />
            <span>{exporting === 'csv' ? '...' : 'Ekspor CSV'}</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={exporting !== null}
            onClick={() => handleExport('pdf')}
          >
            <FileText className="h-4 w-4" />
            <span>{exporting === 'pdf' ? '...' : 'Ekspor PDF'}</span>
          </Button>
        </div>
      </div>

      {/* Scoped KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card padding="sm" className="border-[#E7EBE8]">
          <p className="text-xs text-[#68716B]">{bi('Total Pesanan Anda', 'Your Orders')}</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#171A18]">
            {overview.summary.ordersCount}
          </p>
          <p className="text-[11px] text-[#174B3D]">
            {overview.summary.verifiedPaidOrdersCount} {bi('lunas terverifikasi', 'verified paid')}
          </p>
        </Card>

        <Card padding="sm" className="border-[#C6E8B3] bg-[#EAF6E5]">
          <p className="text-xs text-[#174B3D]">{bi('Nilai Transaksi Lunas', 'Verified Paid Value')}</p>
          <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
            {fmtIdr(overview.summary.verifiedPaidValue)}
          </p>
          <p className="text-[11px] text-[#68716B]">
            {bi('Nilai order aktif:', 'Active orders:')} {fmtIdr(overview.summary.grossOrderValue)}
          </p>
        </Card>

        {isPartner ? (
          <>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Stok Gudang Mitra', 'Partner Warehouse Stock')}</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">
                {overview.summary.stockUnits}
              </p>
              <p className="text-[11px] text-[#8F5810]">
                {overview.summary.lowStockCount} {bi('item stok rendah', 'low stock')}
              </p>
            </Card>
            <Card padding="sm" className="border-[#E7EBE8]">
              <p className="text-xs text-[#68716B]">{bi('Saldo Wallet (Ledger)', 'Ledger Wallet Balance')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
                {fmtIdr(overview.summary.walletAvailableBalance)}
              </p>
              <p className="text-[11px] text-[#68716B]">
                {bi('Komisi dikreditkan:', 'Credited:')} {fmtIdr(overview.summary.commissionCredited)}
              </p>
            </Card>
          </>
        ) : (
          <Card padding="sm" className="border-[#E7EBE8] sm:col-span-2">
            <p className="text-xs text-[#68716B]">{bi('Atribusi Referral Langsung & Member ID', 'Direct Referrals & Member ID')}</p>
            <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
              {overview.summary.directReferralsCount} {bi('referral langsung', 'direct referrals')}
            </p>
            <p className="text-[11px] text-[#68716B]">Member ID: {user.memberId}</p>
          </Card>
        )}
      </div>

      {/* Filters */}
      <Card padding="sm" className="border-[#E7EBE8]">
        <div className="grid gap-3 md:grid-cols-4">
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#174B3D]"
          >
            {overview.allowedReportTypes.map((rt) => (
              <option key={rt} value={rt}>
                {REPORT_LABELS[rt] ?? rt}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={bi('Cari data laporan...', 'Search report...')}
              className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] py-2 pl-9 pr-3 text-xs"
            />
          </div>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs"
          />
        </div>
      </Card>

      {/* Report Table */}
      <Card padding="none" className="overflow-hidden border-[#E7EBE8]">
        {!reportData || reportData.rows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={bi('Belum ada data pada laporan ini', 'No rows available')}
              description={
                reportData?.dataNote ??
                bi('Belum ada transaksi yang sesuai filter pada akun Anda.', 'No matching transactions for your account.')
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#174B3D] text-[#FFFFFF]">
                <tr>
                  {reportData.headers.map((h) => (
                    <th key={h} className="px-4 py-3 font-semibold whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8] bg-[#FFFFFF]">
                {reportData.rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-[#F8FAF8]">
                    {r.map((c, ci) => (
                      <td key={ci} className="px-4 py-2.5 text-[#171A18]">
                        {String(c ?? '-')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {reportData.totalsRow.length > 0 ? (
                <tfoot className="border-t-2 border-[#174B3D] bg-[#EAF6E5]">
                  <tr>
                    {reportData.totalsRow.map((cell, idx) => (
                      <td key={idx} className="px-4 py-2.5 font-bold text-[#174B3D]">
                        {cell == null ? '' : String(cell)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
