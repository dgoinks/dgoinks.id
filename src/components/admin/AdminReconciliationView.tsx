import { AlertTriangle, CheckCircle2, ClipboardCheck, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DISCREPANCY_TYPES, type DiscrepancyType, type InspectionStatus } from '../../shared/businessIntelligence';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { DGOINKS_LOGO_SRC } from '../BrandMark';

interface FindingHistoryItem {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  actorName: string;
  notes: string | null;
  createdAtWib: string;
}

interface ReconciliationFindingItem {
  id: string;
  findingNumber: string;
  referenceType: string;
  referenceId: string | null;
  referenceNumber: string;
  discrepancyType: DiscrepancyType;
  discrepancyLabel: string;
  severity: string;
  nominalAmount: number | null;
  currency: string;
  transactionDateWib: string;
  inspectionStatus: InspectionStatus;
  dataSource: string;
  inspectedByName: string | null;
  inspectedAtWib: string | null;
  followUpNotes: string | null;
  history: FindingHistoryItem[];
}

interface FindingsResponse {
  ok: boolean;
  summary: {
    totalFindings: number;
    matchedCount: number;
    unmatchedCount: number;
    discrepancyCount: number;
    underReviewCount: number;
    resolvedCount: number;
  };
  linkedEntities: {
    orders: number;
    payments: number;
    commissionRecords: number;
    walletLedger: number;
    settlementBatches: number;
    settlementItems: number;
    reconciliationRuns: number;
  };
  items: ReconciliationFindingItem[];
  recentRuns: Array<{
    id: string;
    reconciliationNumber: string;
    periodLabel: string;
    totalVerifiedSales: number;
    varianceAmount: number;
    mismatchCount: number;
    status: string;
    reconciledByName: string;
    createdAtWib: string;
  }>;
  metadata: {
    lastUpdatedWib: string;
    dataSource: string;
    periodLabel: string;
    processingStatus: string;
  };
}

interface AdminReconciliationViewProps {
  canRunScan: boolean;
  canInspectFindings: boolean;
}

const DISCREPANCY_LABELS: Record<DiscrepancyType, string> = {
  order_without_payment: 'Pesanan tanpa pembayaran',
  orphan_payment: 'Pembayaran tanpa pesanan',
  payment_amount_mismatch: 'Selisih nominal pembayaran',
  unverified_payment: 'Pembayaran belum terverifikasi',
  commission_policy_mismatch: 'Komisi tidak sesuai kebijakan',
  commission_missing_source: 'Komisi tanpa sumber valid',
  commission_wallet_mismatch: 'Selisih komisi vs wallet ledger',
  unreconciled_settlement: 'Settlement belum direkonsiliasi',
  duplicate_transaction: 'Potensi transaksi ganda',
  settlement_amount_mismatch: 'Selisih nilai settlement',
  matched_verification: 'Cocok (0 selisih)',
};

export function AdminReconciliationView({
  canRunScan,
  canInspectFindings,
}: AdminReconciliationViewProps) {
  const { bi } = useLocalizedCopy();
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [data, setData] = useState<FindingsResponse | null>(null);

  // Inspection drawer state
  const [selectedFinding, setSelectedFinding] = useState<ReconciliationFindingItem | null>(null);
  const [nextStatus, setNextStatus] = useState<'UNDER_REVIEW' | 'RESOLVED'>('UNDER_REVIEW');
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [savingReview, setSavingReview] = useState(false);

  const loadFindings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('discrepancyType', typeFilter);
      if (query.trim()) params.set('q', query.trim());

      const res = await apiFetch(`/api/enterprise/reconciliation/findings?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat pusat rekonsiliasi.', 'Unable to load reconciliation center.'));
        return;
      }
      setData(json);
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan rekonsiliasi.', 'Unable to reach reconciliation service.'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter, query]);

  useEffect(() => {
    loadFindings();
  }, [loadFindings]);

  const handleRunScan = async () => {
    setScanning(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/reconciliation/scan', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal menjalankan pemindaian.', 'Failed to run scan.'));
        return;
      }
      setFeedback(
        bi(
          `Pemeriksaan selesai (${json.reconciliationNumber}): ${json.matchedCount} pesanan cocok, ${json.discrepancyCount} selisih, ${json.unmatchedCount} belum cocok.`,
          `Scan complete (${json.reconciliationNumber}): ${json.matchedCount} matched, ${json.discrepancyCount} discrepancy, ${json.unmatchedCount} unmatched.`
        )
      );
      await loadFindings();
    } catch {
      setError(bi('Gagal menghubungi server rekonsiliasi.', 'Failed to contact reconciliation endpoint.'));
    } finally {
      setScanning(false);
    }
  };

  const handleSaveInspection = async () => {
    if (!selectedFinding) return;
    if (followUpNotes.trim().length < 5) {
      setError(bi('Catatan tindak lanjut wajib diisi minimal 5 karakter.', 'Follow-up notes require at least 5 characters.'));
      return;
    }
    setSavingReview(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/enterprise/reconciliation/findings/${selectedFinding.id}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inspectionStatus: nextStatus,
          followUpNotes: followUpNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memperbarui status temuan.', 'Failed to update finding.'));
        return;
      }
      setFeedback(
        bi(
          `Status temuan ${selectedFinding.findingNumber} diperbarui menjadi ${nextStatus} dan dicatat ke log audit.`,
          `Finding ${selectedFinding.findingNumber} updated to ${nextStatus} and logged.`
        )
      );
      setSelectedFinding(null);
      setFollowUpNotes('');
      await loadFindings();
    } finally {
      setSavingReview(false);
    }
  };

  const badgeToneForStatus = (st: InspectionStatus) => {
    if (st === 'MATCHED' || st === 'RESOLVED') return 'success';
    if (st === 'DISCREPANCY') return 'error';
    if (st === 'UNMATCHED' || st === 'UNDER_REVIEW') return 'warning';
    return 'neutral';
  };

  if (loading && !data) return <LoadingState rows={6} />;
  if (error && !data) return <ErrorState message={error} onRetry={loadFindings} />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] border border-[#C6E8B3] bg-[#EAF6E5] p-2">
            <img
              src={DGOINKS_LOGO_SRC}
              alt="Ikon Pusat Rekonsiliasi Keuangan DGOINKS"
              className="h-7 w-7 object-contain"
            />
          </div>
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#171A18]">
              {bi('Pusat Rekonsiliasi Keuangan (Audit Otomatis & Review Manual)', 'Financial Reconciliation Center')}
            </h2>
            <p className="mt-0.5 text-sm text-[#68716B]">
              {bi(
                'Menghubungkan 7 entitas keuangan & mendeteksi 10 jenis selisih tanpa pernah mengubah data transaksi secara otomatis.',
                'Links 7 financial entities and checks 10 discrepancy rules without ever auto-mutating transactions.'
              )}
            </p>
          </div>
        </div>
        {canRunScan ? (
          <Button variant="primary" size="sm" disabled={scanning} onClick={handleRunScan}>
            <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
            <span>
              {scanning
                ? bi('Memeriksa Ledger...', 'Scanning Ledger...')
                : bi('Jalankan Pemeriksaan Rekonsiliasi', 'Run Reconciliation Scan')}
            </span>
          </Button>
        ) : null}
      </div>

      {/* Non-Destructive Safeguard Notice */}
      <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3 text-xs text-[#68716B]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="text-[#174B3D]">{bi('Prinsip Audit Aman:', 'Safe Audit Principle:')}</strong>{' '}
            {bi(
              'Sistem tidak mengubah transaksi historis, tidak melakukan transfer bank otomatis, dan tidak menandai pesanan lunas tanpa verifikasi pembayaran.',
              'The engine never alters historical transactions, never triggers bank payouts, and never marks orders paid.'
            )}
          </span>
          <span>
            <strong className="text-[#171A18]">{bi('Diperbarui:', 'Updated:')}</strong>{' '}
            {data.metadata.lastUpdatedWib}
          </span>
        </div>
      </div>

      {error ? (
        <div className="rounded-[12px] border border-[#F8CACA] bg-[#FFF5F6] px-4 py-2.5 text-xs font-medium text-[#9F1F1F]">
          {error}
        </div>
      ) : null}
      {feedback ? (
        <div className="rounded-[12px] border border-[#C6E8B3] bg-[#EAF6E5] px-4 py-2.5 text-xs font-medium text-[#174B3D]">
          {feedback}
        </div>
      ) : null}

      {/* 7-Entity Linkage Bar */}
      <Card padding="sm" className="border-[#E7EBE8]">
        <p className="text-xs font-semibold text-[#171A18]">
          {bi('7 Entitas Keuangan Terhubung pada Audit Rekonsiliasi:', '7 Linked Financial Entities:')}
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {[
            { label: 'Orders', count: data.linkedEntities.orders },
            { label: 'Payments', count: data.linkedEntities.payments },
            { label: 'Commissions', count: data.linkedEntities.commissionRecords },
            { label: 'Wallet Ledger', count: data.linkedEntities.walletLedger },
            { label: 'Settlement Batches', count: data.linkedEntities.settlementBatches },
            { label: 'Settlement Items', count: data.linkedEntities.settlementItems },
            { label: 'Reconciliation Runs', count: data.linkedEntities.reconciliationRuns },
          ].map((ent) => (
            <div key={ent.label} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2">
              <p className="text-[11px] text-[#68716B] truncate">{ent.label}</p>
              <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#174B3D]">
                {ent.count}
              </p>
            </div>
          ))}
        </div>
      </Card>

      {/* Summary KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card padding="sm" className="border-[#E7EBE8]">
          <p className="text-xs text-[#68716B]">MATCHED</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">{data.summary.matchedCount}</p>
        </Card>
        <Card padding="sm" className="border-[#F4DF9B] bg-[#FFFDF5]">
          <p className="text-xs text-[#8F5810]">UNMATCHED</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#8F5810]">{data.summary.unmatchedCount}</p>
        </Card>
        <Card padding="sm" className="border-[#F8CACA] bg-[#FFF5F6]">
          <p className="text-xs text-[#9F1F1F]">DISCREPANCY</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#9F1F1F]">{data.summary.discrepancyCount}</p>
        </Card>
        <Card padding="sm" className="border-[#D0E0F7] bg-[#F8FAFF]">
          <p className="text-xs text-[#1E448A]">UNDER_REVIEW</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#5B8DEF]">{data.summary.underReviewCount}</p>
        </Card>
        <Card padding="sm" className="border-[#C6E8B3] bg-[#EAF6E5]">
          <p className="text-xs text-[#174B3D]">RESOLVED</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#174B3D]">{data.summary.resolvedCount}</p>
        </Card>
      </div>

      {/* Filters */}
      <Card padding="sm" className="border-[#E7EBE8]">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={bi('Cari no. temuan, referensi, atau catatan...', 'Search findings...')}
              className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] py-2 pl-9 pr-3 text-sm"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter Status Pemeriksaan"
            className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold"
          >
            <option value="">{bi('Semua Status Pemeriksaan', 'All Inspection Statuses')}</option>
            <option value="MATCHED">MATCHED</option>
            <option value="UNMATCHED">UNMATCHED</option>
            <option value="DISCREPANCY">DISCREPANCY</option>
            <option value="UNDER_REVIEW">UNDER_REVIEW</option>
            <option value="RESOLVED">RESOLVED</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter Jenis Ketidaksesuaian"
            className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold"
          >
            <option value="">{bi('Semua Jenis Ketidaksesuaian (10 Aturan)', 'All Discrepancy Types')}</option>
            {DISCREPANCY_TYPES.map((dt) => (
              <option key={dt} value={dt}>
                {DISCREPANCY_LABELS[dt]}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {/* Findings Table */}
      <Card padding="none" className="overflow-hidden border-[#E7EBE8]">
        {data.items.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={bi('Belum ada temuan rekonsiliasi tercatat', 'No reconciliation findings yet')}
              description={bi(
                'Klik "Jalankan Pemeriksaan Rekonsiliasi" untuk mengaudit keterkaitan pesanan, pembayaran, komisi, wallet ledger, dan settlement.',
                'Click "Run Reconciliation Scan" to audit linkages across orders, payments, commissions, wallet ledger, and settlements.'
              )}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#174B3D] text-[#FFFFFF]">
                <tr>
                  <th className="px-4 py-3 font-semibold">No. Temuan & Ref</th>
                  <th className="px-4 py-3 font-semibold">Jenis Ketidaksesuaian</th>
                  <th className="px-4 py-3 font-semibold">Nominal</th>
                  <th className="px-4 py-3 font-semibold">Tanggal (WIB)</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Sumber Data</th>
                  <th className="px-4 py-3 font-semibold">Petugas & Catatan</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8] bg-[#FFFFFF]">
                {data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FAF8]">
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-[#174B3D]">{item.findingNumber}</p>
                      <p className="text-[11px] text-[#68716B]">
                        {item.referenceType}: {item.referenceNumber}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#171A18]">{item.discrepancyLabel}</p>
                      <p className="text-[11px] text-[#68716B] font-mono">{item.discrepancyType}</p>
                    </td>
                    <td className="px-4 py-3 font-bold tabular-nums">
                      {item.nominalAmount != null
                        ? formatCurrencyAmount(item.nominalAmount, item.currency)
                        : '-'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{item.transactionDateWib}</td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        tone={badgeToneForStatus(item.inspectionStatus)}
                        label={item.inspectionStatus}
                      />
                    </td>
                    <td className="px-4 py-3 text-[11px] text-[#68716B]">{item.dataSource}</td>
                    <td className="px-4 py-3 max-w-xs">
                      <p className="font-semibold text-[#171A18]">
                        {item.inspectedByName ?? bi('Belum ditinjau', 'Unassigned')}
                      </p>
                      <p className="truncate text-[11px] text-[#68716B]">
                        {item.followUpNotes ?? '-'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canInspectFindings ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSelectedFinding(item);
                            setNextStatus(
                              item.inspectionStatus === 'UNDER_REVIEW' ? 'RESOLVED' : 'UNDER_REVIEW'
                            );
                            setFollowUpNotes(item.followUpNotes ?? '');
                          }}
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          <span>{bi('Tinjau', 'Inspect')}</span>
                        </Button>
                      ) : (
                        <span className="text-[11px] text-[#68716B]">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Inspection Review Modal/Drawer */}
      {selectedFinding ? (
        <Card className="border-2 border-[#8FD85B] bg-[#FFFFFF]">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E7EBE8] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Tinjauan Petugas:', 'Officer Review:')} {selectedFinding.findingNumber} (
                {selectedFinding.referenceNumber})
              </h3>
              <p className="text-xs text-[#68716B]">{selectedFinding.discrepancyLabel}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setSelectedFinding(null)}>
              {bi('Tutup', 'Close')}
            </Button>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-12">
            <div className="md:col-span-6 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#171A18]">
                  {bi('Status Tindak Lanjut Baru', 'New Inspection Status')}
                </label>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as 'UNDER_REVIEW' | 'RESOLVED')}
                  className="mt-1 w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold"
                >
                  <option value="UNDER_REVIEW">UNDER_REVIEW (Dalam Pemeriksaan)</option>
                  <option value="RESOLVED">RESOLVED (Selesai Ditindaklanjuti)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18]">
                  {bi('Catatan Tindak Lanjut Petugas (Wajib)', 'Officer Follow-up Notes (Required)')}
                </label>
                <textarea
                  rows={3}
                  value={followUpNotes}
                  onChange={(e) => setFollowUpNotes(e.target.value)}
                  placeholder={bi(
                    'Jelaskan hasil pemeriksaan bukti pembayaran / mutasi bank / verifikasi ledger...',
                    'Document verification evidence or manual follow-up resolution...'
                  )}
                  className="mt-1 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-xs"
                />
              </div>
              <Button variant="primary" size="sm" disabled={savingReview} onClick={handleSaveInspection}>
                {savingReview ? bi('Menyimpan...', 'Saving...') : bi('Simpan Status & Catat Audit', 'Save Review & Log Audit')}
              </Button>
            </div>

            <div className="md:col-span-6">
              <p className="text-xs font-semibold text-[#171A18]">
                {bi('Riwayat Status Temuan (Immutable)', 'Finding Audit History')}
              </p>
              <div className="mt-2 max-h-48 overflow-y-auto space-y-2">
                {selectedFinding.history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-xs"
                  >
                    <div className="flex justify-between font-semibold text-[#171A18]">
                      <span>
                        {h.fromStatus ?? 'BARU'} → {h.toStatus}
                      </span>
                      <span className="text-[11px] text-[#68716B]">{h.createdAtWib}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#68716B]">
                      {h.actorName}: {h.notes ?? '-'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Recent Reconciliation Scan Batches */}
      {data.recentRuns.length > 0 ? (
        <Card className="border-[#E7EBE8]">
          <h3 className="font-display text-base font-bold text-[#171A18]">
            {bi('Riwayat Pemindaian Rekonsiliasi', 'Recent Reconciliation Scans')}
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F1F3F2]">
                <tr>
                  <th className="px-3 py-2">No. Rekonsiliasi</th>
                  <th className="px-3 py-2">Periode</th>
                  <th className="px-3 py-2">Penjualan Lunas</th>
                  <th className="px-3 py-2">Selisih Wallet</th>
                  <th className="px-3 py-2">Jml Temuan</th>
                  <th className="px-3 py-2">Petugas</th>
                  <th className="px-3 py-2">Waktu (WIB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8]">
                {data.recentRuns.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono font-semibold">{r.reconciliationNumber}</td>
                    <td className="px-3 py-2">{r.periodLabel}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {formatCurrencyAmount(r.totalVerifiedSales, 'IDR')}
                    </td>
                    <td className="px-3 py-2 tabular-nums font-bold">
                      {formatCurrencyAmount(r.varianceAmount, 'IDR')}
                    </td>
                    <td className="px-3 py-2">{r.mismatchCount}</td>
                    <td className="px-3 py-2">{r.reconciledByName}</td>
                    <td className="px-3 py-2">{r.createdAtWib}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
