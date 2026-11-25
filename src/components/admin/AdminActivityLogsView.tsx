import { Download, FileClock, Search, Shield } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface ActivityLogRow {
  id: string;
  userId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  activityType: string;
  category: string;
  entityType: string;
  entityId: string | null;
  result: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadataJson: string | null;
  createdAt: string;
}

interface AdminActivityLogsViewProps {
  canExport?: boolean;
}

const CATEGORIES = [
  'all',
  'auth',
  'profile',
  'rbac',
  'partner',
  'catalog',
  'inventory',
  'commerce',
  'finance',
  'communication',
  'media',
  'reporting',
  'security',
  'operations',
];

const RESULT_TONE: Record<string, 'success' | 'warning' | 'error' | 'neutral'> = {
  success: 'success',
  failure: 'error',
  blocked: 'warning',
};

export function AdminActivityLogsView({ canExport = false }: AdminActivityLogsViewProps) {
  const { bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ActivityLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [category, setCategory] = useState('all');
  const [resultFilter, setResultFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [exporting, setExporting] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        category,
        result: resultFilter,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const res = await apiFetch(`/api/enterprise/activity-logs?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat log aktivitas.', 'Unable to load activity logs.'));
        return;
      }
      setItems(Array.isArray(json.items) ? json.items : []);
      setTotal(Number(json.total ?? 0));
    } catch {
      setError(bi('Terjadi kesalahan jaringan saat memuat monitoring aktivitas.', 'Network error loading activity logs.'));
    } finally {
      setLoading(false);
    }
  }, [category, resultFilter, searchQuery, dateFrom, dateTo, page, bi]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const qs = new URLSearchParams({ category, result: resultFilter });
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const res = await apiFetch(`/api/enterprise/activity-logs/export?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dgoinks-activity-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <Card padding="lg">
        <div className="flex flex-col gap-3 border-b border-[#DCE8D0] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <FileClock className="h-5 w-5 text-[#28643B]" aria-hidden="true" />
              <h2 className="font-display text-xl font-bold text-[#17211B]">
                {bi('Monitoring Aktivitas & Keamanan Sistem', 'System Activity & Security Monitoring')}
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi(
                'Catatan aktivitas autentikasi, perubahan RBAC, persetujuan mitra, transaksi operasional, keuangan, media, dan ekspor laporan (IP disamarkan & kredensial sensitif disensor).',
                'Immutable security & operational monitoring across auth, RBAC, partners, commerce, finance, media, and exports (IP-masked and secret-redacted).'
              )}
            </p>
          </div>
          {canExport ? (
            <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={exporting}>
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{exporting ? bi('Mengekspor...', 'Exporting...') : bi('Ekspor CSV', 'Export CSV')}</span>
            </Button>
          ) : null}
        </div>

        {/* Filters */}
        <div className="mt-4 grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder={bi('Cari aktivitas, email aktor, entitas, ID...', 'Search activity, actor email, entity...')}
              className="h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] pl-9 pr-3 text-xs text-[#17211B]"
            />
          </div>

          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            aria-label={bi('Kategori Aktivitas', 'Activity Category')}
            className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'all' ? bi('Semua Kategori', 'All Categories') : c.toUpperCase()}
              </option>
            ))}
          </select>

          <select
            value={resultFilter}
            onChange={(e) => {
              setResultFilter(e.target.value);
              setPage(1);
            }}
            aria-label={bi('Hasil Aktivitas', 'Activity Result')}
            className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
          >
            <option value="all">{bi('Semua Hasil', 'All Results')}</option>
            <option value="success">Success</option>
            <option value="failure">Failure</option>
            <option value="blocked">Blocked</option>
          </select>

          <div className="flex gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              aria-label={bi('Dari tanggal', 'Date from')}
              className="h-9 w-1/2 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              aria-label={bi('Sampai tanggal', 'Date to')}
              className="h-9 w-1/2 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs"
            />
          </div>
        </div>

        {/* Table */}
        <div className="mt-5">
          {loading ? (
            <LoadingState rows={5} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadLogs} />
          ) : items.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Catatan Aktivitas', 'No Activity Logs Recorded')}
              description={bi(
                'Semua login, kegagalan otentikasi, perubahan profil/RBAC, unggahan media, dan ekspor laporan akan tercatat di sini secara permanen.',
                'Authentication, RBAC, commerce, finance, media, and export events appear here.'
              )}
            />
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="min-w-full divide-y divide-[#DCE8D0] text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">{bi('Waktu', 'Timestamp')}</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('Aktor', 'Actor')}</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('Aktivitas & Entitas', 'Activity & Entity')}</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('Hasil', 'Result')}</th>
                      <th className="px-3 py-2.5 font-semibold">{bi('IP / Metadata Aman', 'IP / Redacted Metadata')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                    {items.map((log) => (
                      <tr key={log.id} className="align-top">
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-[#5A695E]">
                          {log.createdAt.slice(0, 19).replace('T', ' ')}
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-[#17211B]">{log.actorEmail || 'system/guest'}</p>
                          <p className="text-[11px] text-[#5A695E]">{log.actorRole || '-'}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <Shield className="h-3.5 w-3.5 text-[#28643B] shrink-0" aria-hidden="true" />
                            <span className="font-mono font-semibold text-[#17211B]">{log.activityType}</span>
                          </div>
                          <p className="text-[11px] text-[#5A695E]">
                            {log.category} · {log.entityType}
                            {log.entityId ? ` (${log.entityId.slice(0, 12)})` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge tone={RESULT_TONE[log.result] ?? 'neutral'} label={log.result} />
                        </td>
                        <td className="px-3 py-2.5 max-w-xs">
                          <p className="font-mono text-[11px] text-[#5A695E]">{log.ipAddress || '-'}</p>
                          {log.metadataJson ? (
                            <p className="mt-0.5 truncate font-mono text-[10px] text-[#5A695E]">
                              {log.metadataJson}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 ? (
                <div className="flex items-center justify-between pt-1 text-xs text-[#5A695E]">
                  <span>
                    {bi(`Halaman ${page} dari ${totalPages} (${total} catatan)`, `Page ${page} of ${totalPages} (${total} records)`)}
                  </span>
                  <div className="flex gap-2">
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
              ) : null}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
