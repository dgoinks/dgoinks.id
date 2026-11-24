import { Download, Printer, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';

interface AdminReportsViewProps {
  canExport: boolean;
}

export function AdminReportsView({ canExport }: AdminReportsViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [reportType, setReportType] = useState('sales');
  const [query, setQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Array<unknown>>>([]);
  const [total, setTotal] = useState(0);

  const reportTypes = [
    { id: 'sales', label: bi('Laporan Performa Penjualan', 'Sales Performance Report') },
    { id: 'orders', label: bi('Laporan Pesanan', 'Orders Report') },
    { id: 'customers', label: bi('Laporan Pelanggan', 'Customers Report') },
    { id: 'partners', label: bi('Laporan Mitra', 'Partners Report') },
    { id: 'distributors', label: bi('Laporan Distributor', 'Distributors Report') },
    { id: 'hubs', label: bi('Laporan DGOINKS Hub', 'DGOINKS Hubs Report') },
    { id: 'resellers', label: bi('Laporan Reseller', 'Resellers Report') },
    { id: 'products', label: bi('Laporan Katalog Produk', 'Products Catalog Report') },
    { id: 'inventory', label: bi('Laporan Saldo Inventaris', 'Inventory Balances Report') },
    { id: 'movements', label: bi('Buku Besar Mutasi Stok', 'Stock Movement Ledger') },
    { id: 'activity', label: bi('Laporan Aktivitas Administratif', 'Administrative Activity Report') },
  ];

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        type: reportType,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (query.trim()) params.set('q', query.trim());
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);

      const res = await apiFetch(`/api/enterprise/reports?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat laporan.', 'Unable to load report.'));
        return;
      }
      setHeaders(Array.isArray(json.headers) ? json.headers : []);
      setRows(Array.isArray(json.rows) ? json.rows : []);
      setTotal(Number(json.total ?? 0));
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan laporan.', 'Unable to reach reports service.'));
    } finally {
      setLoading(false);
    }
  }, [reportType, page, query, dateFrom, dateTo, language]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExportCsv = async () => {
    const params = new URLSearchParams({ type: reportType, format: 'csv' });
    if (query.trim()) params.set('q', query.trim());
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);

    const res = await apiFetch(`/api/enterprise/reports?${params.toString()}`, {
      credentials: 'same-origin',
    });
    if (!res.ok) return;
    const csvText = await res.text();
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dgoinks-${reportType}-report.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between no-print">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
            {bi('Laporan & Analitik Perusahaan', 'Enterprise Reports & Analytics')}
          </h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">
            {bi(
              '11 dataset operasional nyata dengan penyaringan tanggal, tampilan siap cetak, dan ekspor CSV aman.',
              '11 real Turso datasets with date range filtering, print-friendly formatting, and formula-safe CSV export.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            <span>{bi('Tampilan Cetak', 'Print View')}</span>
          </Button>
          {canExport ? (
            <Button variant="primary" size="sm" onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              <span>{bi('Ekspor CSV', 'Export CSV')}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Report Selector & Filters */}
      <Card padding="sm" className="no-print">
        <div className="grid gap-3 md:grid-cols-4">
          <select
            value={reportType}
            onChange={(e) => {
              setReportType(e.target.value);
              setPage(1);
            }}
            aria-label={bi('Pilih jenis laporan', 'Report dataset')}
            className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm font-semibold text-[#28643B]"
          >
            {reportTypes.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.label}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder={bi('Saring baris laporan...', 'Filter report rows...')}
              className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-sm"
            />
          </div>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label={bi('Dari tanggal', 'From date')}
            className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label={bi('Sampai tanggal', 'To date')}
            className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
          />
        </div>
      </Card>

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingState rows={5} />
          </div>
        ) : error ? (
          <div className="p-6">
            <ErrorState message={error} onRetry={loadReport} />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={bi('Tidak ada data pada laporan ini', 'No rows in this report')}
              description={bi('Sesuaikan jenis laporan atau rentang tanggal.', 'Adjust report type or date filter.')}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-[#28643B] text-[#FFFFFF]">
                  <tr>
                    {headers.map((h) => (
                      <th key={h} className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                  {rows.map((r, idx) => (
                    <tr key={idx} className="hover:bg-[#FAFFF4]">
                      {r.map((cell, cIdx) => (
                        <td key={cIdx} className="px-4 py-2.5 text-xs text-[#17211B]">
                          {String(cell ?? '-')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE8D0] bg-[#FAFFF4] px-4 py-3 text-xs text-[#5A695E] no-print">
              <span>
                {bi(
                  `Halaman ${page} dari ${totalPages} (${total} baris)`,
                  `Page ${page} of ${totalPages} (${total} rows)`
                )}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {bi('Sebelumnya', 'Previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  {bi('Berikutnya', 'Next')}
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
