import { Download, FileText, Filter, Printer, RotateCcw, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';

interface FilterOptions {
  categories: Array<{ id: string; name: string }>;
  products: Array<{ id: string; sku: string | null; name: string }>;
  warehouses: Array<{ id: string; code: string; name: string }>;
  suppliers: Array<{ id: string; code: string; name: string }>;
  distributors: Array<{ id: string; partnerCode: string; businessName: string }>;
  hubs: Array<{ id: string; partnerCode: string; businessName: string }>;
  resellers: Array<{ id: string; partnerCode: string; businessName: string }>;
}

interface AdminReportsViewProps {
  canExport: boolean;
}

export function AdminReportsView({ canExport }: AdminReportsViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [reportType, setReportType] = useState('sales');
  const [query, setQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [productId, setProductId] = useState('');
  const [customerType, setCustomerType] = useState('');
  const [partnerTier, setPartnerTier] = useState('');
  const [distributorId, setDistributorId] = useState('');
  const [hubId, setHubId] = useState('');
  const [resellerId, setResellerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [loading, setLoading] = useState(true);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [periodLabel, setPeriodLabel] = useState('');
  const [generatedAtWib, setGeneratedAtWib] = useState('');
  const [appliedFiltersSummary, setAppliedFiltersSummary] = useState('');
  const [dataSource, setDataSource] = useState('');
  const [creatorIdentity, setCreatorIdentity] = useState('');
  const [summaryItems, setSummaryItems] = useState<Array<{ label: string; value: string }>>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Array<unknown>>>([]);
  const [totalsRow, setTotalsRow] = useState<Array<unknown>>([]);
  const [dataNote, setDataNote] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({
    categories: [],
    products: [],
    warehouses: [],
    suppliers: [],
    distributors: [],
    hubs: [],
    resellers: [],
  });

  const reportTypes = [
    { id: 'sales', label: bi('1. Laporan Penjualan Terverifikasi', '1. Verified Sales Report') },
    { id: 'orders', label: bi('2. Laporan Pesanan', '2. Orders Report') },
    { id: 'payments', label: bi('3. Laporan Pembayaran', '3. Payments Report') },
    { id: 'customers', label: bi('4. Laporan Pelanggan', '4. Customers Report') },
    { id: 'partners', label: bi('5. Laporan Mitra', '5. Partners Report') },
    { id: 'distributors', label: bi('6. Laporan Distributor', '6. Distributors Report') },
    { id: 'hubs', label: bi('7. Laporan DGOINKS Hub', '7. DGOINKS Hubs Report') },
    { id: 'resellers', label: bi('8. Laporan Reseller', '8. Resellers Report') },
    { id: 'products', label: bi('9. Laporan Produk', '9. Products Report') },
    { id: 'inventory', label: bi('10. Laporan Persediaan', '10. Inventory Report') },
    { id: 'supplier_purchases', label: bi('11. Laporan Pembelian Supplier', '11. Supplier Purchases Report') },
    { id: 'movements', label: bi('12. Laporan Pergerakan Stok', '12. Stock Movements Report') },
    { id: 'commissions', label: bi('13. Laporan Komisi', '13. Commissions Report') },
    { id: 'wallets', label: bi('14. Laporan Wallet Mitra', '14. Partner Wallets Report') },
    { id: 'settlements', label: bi('15. Laporan Settlement', '15. Settlements Report') },
    { id: 'admin_activity', label: bi('16. Laporan Aktivitas Admin', '16. Admin Activity Report') },
    { id: 'system_audit', label: bi('17. Laporan Audit Sistem', '17. System Audit Report') },
  ];

  const buildFilterParams = useCallback(
    (extra?: Record<string, string>) => {
      const params = new URLSearchParams({ type: reportType });
      if (query.trim()) params.set('q', query.trim());
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (month.trim()) params.set('month', month.trim());
      if (year.trim()) params.set('year', year.trim());
      if (status.trim()) params.set('status', status.trim());
      if (categoryId) params.set('categoryId', categoryId);
      if (productId) params.set('productId', productId);
      if (customerType) params.set('customerType', customerType);
      if (partnerTier) params.set('partnerTier', partnerTier);
      if (distributorId) params.set('distributorId', distributorId);
      if (hubId) params.set('hubId', hubId);
      if (resellerId) params.set('resellerId', resellerId);
      if (warehouseId) params.set('warehouseId', warehouseId);
      if (supplierId) params.set('supplierId', supplierId);
      if (extra) {
        for (const [k, v] of Object.entries(extra)) params.set(k, v);
      }
      return params;
    },
    [
      reportType,
      query,
      dateFrom,
      dateTo,
      month,
      year,
      status,
      categoryId,
      productId,
      customerType,
      partnerTier,
      distributorId,
      hubId,
      resellerId,
      warehouseId,
      supplierId,
    ]
  );

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = buildFilterParams({ page: String(page), pageSize: String(pageSize) });
      const res = await apiFetch(`/api/enterprise/bi/reports?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat laporan.', 'Unable to load report.'));
        return;
      }
      setTitle(json.title ?? '');
      setPeriodLabel(json.periodLabel ?? '');
      setGeneratedAtWib(json.generatedAtWib ?? '');
      setAppliedFiltersSummary(json.appliedFiltersSummary ?? '');
      setDataSource(json.dataSource ?? '');
      setCreatorIdentity(json.creatorIdentity ?? '');
      setSummaryItems(Array.isArray(json.summaryItems) ? json.summaryItems : []);
      setHeaders(Array.isArray(json.headers) ? json.headers : []);
      setRows(Array.isArray(json.rows) ? json.rows : []);
      setTotalsRow(Array.isArray(json.totalsRow) ? json.totalsRow : []);
      setDataNote(json.dataNote ?? null);
      setTotal(Number(json.total ?? 0));
      if (json.filterOptions) setFilterOptions(json.filterOptions);
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan laporan.', 'Unable to reach reports service.'));
    } finally {
      setLoading(false);
    }
  }, [buildFilterParams, page, language]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleResetFilters = () => {
    setQuery('');
    setDateFrom('');
    setDateTo('');
    setMonth('');
    setYear('');
    setStatus('');
    setCategoryId('');
    setProductId('');
    setCustomerType('');
    setPartnerTier('');
    setDistributorId('');
    setHubId('');
    setResellerId('');
    setWarehouseId('');
    setSupplierId('');
    setPage(1);
  };

  const handleExport = async (fmt: 'csv' | 'pdf') => {
    setExportingFormat(fmt);
    try {
      const params = buildFilterParams({ format: fmt });
      const res = await apiFetch(`/api/enterprise/bi/reports?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        setError(errJson?.message ?? bi(`Gagal mengekspor ${fmt.toUpperCase()}.`, `Failed to export ${fmt.toUpperCase()}.`));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `dgoinks-${reportType}-report.${fmt}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExportingFormat(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between no-print">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#171A18]">
            {bi('Pusat Pelaporan Lanjutan (17 Laporan & Ekspor CSV/PDF)', 'Advanced Reporting Center (17 Reports & CSV/PDF Export)')}
          </h2>
          <p className="mt-0.5 text-sm text-[#68716B]">
            {bi(
              '17 laporan terverifikasi dari Turso dengan 13 dimensi filter, metadata lengkap WIB, dan ekspor CSV/PDF akurat.',
              '17 verified Turso datasets with 13 filter dimensions, WIB metadata, and matching CSV/PDF exports.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            <span>{bi('Cetak', 'Print')}</span>
          </Button>
          {canExport ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={exportingFormat !== null}
                onClick={() => handleExport('csv')}
              >
                <Download className="h-4 w-4" />
                <span>{exportingFormat === 'csv' ? '...' : 'Ekspor CSV'}</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={exportingFormat !== null}
                onClick={() => handleExport('pdf')}
              >
                <FileText className="h-4 w-4" />
                <span>{exportingFormat === 'pdf' ? '...' : 'Ekspor PDF'}</span>
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Primary + 13 Advanced Filters */}
      <Card padding="sm" className="border-[#E7EBE8] no-print">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-4">
            <select
              value={reportType}
              onChange={(e) => {
                setReportType(e.target.value);
                setPage(1);
              }}
              aria-label={bi('Pilih jenis laporan', 'Report dataset')}
              className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-sm font-semibold text-[#174B3D]"
            >
              {reportTypes.map((rt) => (
                <option key={rt.id} value={rt.id}>
                  {rt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="relative md:col-span-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder={bi('Cari kata kunci...', 'Search rows...')}
              className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] py-2 pl-9 pr-3 text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              aria-label={bi('Dari tanggal', 'From date')}
              className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs"
            />
          </div>

          <div className="md:col-span-2">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              aria-label={bi('Sampai tanggal', 'To date')}
              className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs"
            />
          </div>

          <div className="md:col-span-1 flex justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowAdvancedFilters((s) => !s)}
              className="w-full"
            >
              <Filter className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{bi('Filter', 'Filters')}</span>
            </Button>
          </div>
        </div>

        {showAdvancedFilters ? (
          <div className="mt-3 grid gap-2.5 border-t border-[#E7EBE8] pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPage(1);
              }}
              aria-label="Bulan (YYYY-MM)"
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              placeholder="Tahun (mis. 2026)"
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              placeholder="Status (mis. paid, active, approved)"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            />
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">{bi('Semua Kategori Produk', 'All Product Categories')}</option>
              {filterOptions.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">{bi('Semua Produk', 'All Products')}</option>
              {filterOptions.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={customerType}
              onChange={(e) => {
                setCustomerType(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">{bi('Semua Jenis Pelanggan', 'All Customer Types')}</option>
              <option value="customer_member">Customer Member</option>
              <option value="guest_customer">Guest Customer</option>
              <option value="reseller">Reseller</option>
              <option value="dgoinks_hub">DGOINKS Hub</option>
              <option value="distributor">Distributor</option>
            </select>

            <select
              value={partnerTier}
              onChange={(e) => {
                setPartnerTier(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">{bi('Semua Kategori Mitra', 'All Partner Tiers')}</option>
              <option value="distributor">Distributor</option>
              <option value="dgoinks_hub">DGOINKS Hub</option>
              <option value="reseller">Reseller</option>
              <option value="strategic_partner">Mitra Institusional</option>
            </select>

            <select
              value={distributorId}
              onChange={(e) => {
                setDistributorId(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">{bi('Semua Distributor', 'All Distributors')}</option>
              {filterOptions.distributors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.businessName} ({d.partnerCode})
                </option>
              ))}
            </select>

            <select
              value={hubId}
              onChange={(e) => {
                setHubId(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">{bi('Semua DGOINKS Hub', 'All Hubs')}</option>
              {filterOptions.hubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.businessName} ({h.partnerCode})
                </option>
              ))}
            </select>

            <select
              value={resellerId}
              onChange={(e) => {
                setResellerId(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">{bi('Semua Reseller', 'All Resellers')}</option>
              {filterOptions.resellers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.businessName} ({r.partnerCode})
                </option>
              ))}
            </select>

            <select
              value={warehouseId}
              onChange={(e) => {
                setWarehouseId(e.target.value);
                setPage(1);
              }}
              className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">{bi('Semua Gudang', 'All Warehouses')}</option>
              {filterOptions.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.code})
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              <select
                value={supplierId}
                onChange={(e) => {
                  setSupplierId(e.target.value);
                  setPage(1);
                }}
                className="flex-1 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
              >
                <option value="">{bi('Semua Pemasok', 'All Suppliers')}</option>
                {filterOptions.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
              <Button variant="outline" size="sm" onClick={handleResetFilters} title="Reset Filter">
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      {/* Mandatory Report Metadata Banner */}
      {title ? (
        <Card padding="sm" className="border-[#E7EBE8] bg-[#F8FAF8]">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[#171A18]">{title}</h3>
              <p className="text-xs text-[#68716B]">
                <strong>Periode:</strong> {periodLabel} · <strong>Filter:</strong> {appliedFiltersSummary}
              </p>
              <p className="text-[11px] text-[#68716B]">
                <strong>Dibuat:</strong> {generatedAtWib} · <strong>Sumber:</strong> {dataSource} ·{' '}
                <strong>Pembuat:</strong> {creatorIdentity}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {summaryItems.map((si) => (
                <div
                  key={si.label}
                  className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                >
                  <span className="text-[#68716B]">{si.label}: </span>
                  <span className="font-bold text-[#174B3D] tabular-nums">{si.value}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      ) : null}

      {/* Data Table */}
      <Card padding="none" className="overflow-hidden border-[#E7EBE8]">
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
              description={dataNote ?? bi('Sesuaikan jenis laporan atau filter tanggal.', 'Adjust report type or date filter.')}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-[#174B3D] text-[#FFFFFF]">
                  <tr>
                    {headers.map((h) => (
                      <th
                        key={h}
                        className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EBE8] bg-[#FFFFFF]">
                  {rows.map((r, idx) => (
                    <tr key={idx} className="hover:bg-[#F8FAF8]">
                      {r.map((cell, cIdx) => (
                        <td key={cIdx} className="px-4 py-2.5 text-xs text-[#171A18]">
                          {String(cell ?? '-')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {totalsRow.length > 0 ? (
                  <tfoot className="border-t-2 border-[#174B3D] bg-[#EAF6E5]">
                    <tr>
                      {totalsRow.map((cell, idx) => (
                        <td key={idx} className="px-4 py-2.5 text-xs font-bold text-[#174B3D]">
                          {cell == null ? '' : String(cell)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3 text-xs text-[#68716B] no-print">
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
