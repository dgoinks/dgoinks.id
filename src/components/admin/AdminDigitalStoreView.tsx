import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatDigitalStatusLabel } from '../../shared/digitalStore';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { DigiflazzSyncStatusPanel } from './DigiflazzSyncStatusPanel';

async function parseJsonSafe(res: Response): Promise<Record<string, any>> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, any>;
  } catch {
    return {
      ok: false,
      message: `Respons server tidak valid (HTTP ${res.status}): ${text.slice(0, 140)}`,
    };
  }
}

interface AdminDigitalStoreViewProps {
  canManage: boolean;
  canUpdate: boolean;
  canExport: boolean;
}

type AdminTab = 'overview' | 'catalog' | 'orders' | 'sync_logs' | 'reconciliation';

function idr(n: number): string {
  return `Rp${Math.round(n || 0).toLocaleString('id-ID')}`;
}

export function AdminDigitalStoreView({
  canManage,
  canUpdate,
  canExport,
}: AdminDigitalStoreViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [syncLogs, setSyncLogs] = useState<any[]>([]);
  const [recon, setRecon] = useState<any>(null);

  const [catalogFilter, setCatalogFilter] = useState('all');
  const [catalogStatusFilter, setCatalogStatusFilter] = useState('all');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [orderQuery, setOrderQuery] = useState('');

  const [markupInput, setMarkupInput] = useState('500');
  const [markupNotes, setMarkupNotes] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [savingMarkup, setSavingMarkup] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState<'digiflazz' | 'midtrans' | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, catRes, ordRes, logRes, recRes] = await Promise.all([
        apiFetch('/api/enterprise/digital-store/overview'),
        apiFetch(
          `/api/enterprise/digital-store/catalog?category=${encodeURIComponent(catalogFilter)}&status=${encodeURIComponent(catalogStatusFilter)}&q=${encodeURIComponent(catalogQuery)}&pageSize=100`
        ),
        apiFetch(
          `/api/enterprise/digital-store/orders?status=${encodeURIComponent(orderStatusFilter)}&q=${encodeURIComponent(orderQuery)}&pageSize=100`
        ),
        apiFetch('/api/enterprise/digital-store/sync-logs'),
        apiFetch('/api/enterprise/digital-store/reconciliation'),
      ]);

      const [ov, cat, ord, logs, rec] = await Promise.all([
        parseJsonSafe(ovRes),
        parseJsonSafe(catRes),
        parseJsonSafe(ordRes),
        parseJsonSafe(logRes),
        parseJsonSafe(recRes),
      ]);

      if (ovRes.ok) {
        setOverview(ov);
        if (ov.markupPolicy?.defaultUnitMarkup !== undefined) {
          setMarkupInput(String(ov.markupPolicy.defaultUnitMarkup));
        }
      }
      if (catRes.ok) setCatalog(cat.items ?? []);
      if (ordRes.ok) setOrders(ord.items ?? []);
      if (logRes.ok) setSyncLogs(logs.items ?? []);
      if (recRes.ok) setRecon(rec);
    } finally {
      setLoading(false);
    }
  }, [catalogFilter, catalogStatusFilter, catalogQuery, orderStatusFilter, orderQuery]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleManualSync = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/digital-store/catalog/sync', {
        method: 'POST',
      });
      const json = await parseJsonSafe(res);
      setFeedback({
        type: res.ok && json.ok !== false ? 'ok' : 'err',
        text:
          json.message ||
          (res.ok
            ? 'Sinkronisasi Digiflazz selesai.'
            : `Sinkronisasi Digiflazz gagal (HTTP ${res.status}).`),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error && err.message
            ? `Gagal menjalankan sinkronisasi Digiflazz: ${err.message}`
            : 'Gagal menjalankan sinkronisasi Digiflazz: koneksi ke server terputus atau timeout.',
      });
    } finally {
      setSyncing(false);
    }

    try {
      await loadAll();
    } catch {
      // Keep sync feedback intact if background reload fails
    }
  };

  const handleCopyWebhookUrl = async (kind: 'digiflazz' | 'midtrans', url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedWebhook(kind);
      setTimeout(() => setCopiedWebhook(null), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSaveMarkup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMarkup(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/digital-store/markup', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          markupAmount: Number(markupInput),
          notes: markupNotes.trim() || undefined,
        }),
      });
      const json = await parseJsonSafe(res);
      setFeedback({
        type: res.ok && json.ok !== false ? 'ok' : 'err',
        text: json.message || (res.ok ? 'Kebijakan markup diperbarui.' : `Gagal menyimpan markup (HTTP ${res.status}).`),
      });
      if (res.ok) {
        setMarkupNotes('');
        await loadAll();
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan kebijakan markup.',
      });
    } finally {
      setSavingMarkup(false);
    }
  };

  const handleToggleProduct = async (id: string, nextVal: boolean) => {
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/enterprise/digital-store/catalog/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isAdminEnabled: nextVal }),
      });
      const json = await parseJsonSafe(res);
      setFeedback({
        type: res.ok && json.ok !== false ? 'ok' : 'err',
        text: json.message || `Gagal memperbarui status SKU (HTTP ${res.status}).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status SKU.',
      });
    }
  };

  const handleCheckDigiflazzStatus = async (orderId: string) => {
    setBusyOrderId(orderId);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/digital-store/orders/${encodeURIComponent(orderId)}/check-digiflazz`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bypassCooldown: false }),
        }
      );
      const json = await parseJsonSafe(res);
      setFeedback({
        type: res.ok && json.ok !== false ? 'ok' : 'err',
        text: json.message || `Gagal mengecek status Digiflazz (HTTP ${res.status}).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengecek status Digiflazz.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRetryTopup = async (orderId: string) => {
    setBusyOrderId(orderId);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/digital-store/orders/${encodeURIComponent(orderId)}/retry-topup`,
        { method: 'POST' }
      );
      const json = await parseJsonSafe(res);
      setFeedback({
        type: res.ok && json.ok !== false ? 'ok' : 'err',
        text: json.message || `Gagal memproses topup Digiflazz (HTTP ${res.status}).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses topup Digiflazz.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRefundAction = async (orderId: string, action: 'initiate' | 'complete') => {
    setBusyOrderId(orderId);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/digital-store/orders/${encodeURIComponent(orderId)}/refund`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            reason: 'Tindak lanjut admin atas transaksi digital gagal pasca verifikasi Midtrans.',
            refundChannel: 'manual_transfer',
          }),
        }
      );
      const json = await parseJsonSafe(res);
      setFeedback({
        type: res.ok && json.ok !== false ? 'ok' : 'err',
        text: json.message || `Gagal memproses refund (HTTP ${res.status}).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses refund.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleExportCsv = async () => {
    const res = await apiFetch('/api/enterprise/digital-store/reports/export');
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dgoinks-digital-store-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#28643B]">
            {bi('Unit Bisnis Independen · Non-Komisi', 'Standalone Business Unit · Zero Commission')}
          </p>
          <h2 className="mt-0.5 font-display text-xl font-bold text-[#17211B]">
            {bi('Manajemen DGOINKS Digital Store', 'DGOINKS Digital Store Management')}
          </h2>
          <p className="mt-1 text-xs text-[#5A695E]">
            {bi(
              'Katalog Digiflazz Buyer API, markup publik seragam Rp500, monitoring webhook Midtrans, dan rekonsiliasi terpisah dari produk fisik.',
              'Digiflazz catalog sync, flat Rp500 markup policy, Midtrans verification, and isolated reconciliation.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canManage ? (
            <button
              type="button"
              disabled={syncing}
              onClick={handleManualSync}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#A8D92F] px-3.5 py-2 text-xs font-bold text-[#17211B] hover:bg-[#97C822] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? bi('Sinkronisasi...', 'Syncing...') : bi('Sinkronkan Digiflazz', 'Sync Digiflazz')}</span>
            </button>
          ) : null}
          {canExport ? (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] px-3.5 py-2 text-xs font-semibold text-[#28643B] hover:bg-[#DDF2C5] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{bi('Ekspor CSV', 'Export CSV')}</span>
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'border-[#75B843]/40 bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F2B8B5] bg-[#FCEAEA] text-[#B42318]'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#DCE8D0] pb-3">
        {(
          [
            ['overview', bi('Ringkasan & Konfigurasi', 'Overview & Config')],
            ['catalog', bi('Katalog & Cut-off', 'Catalog & Cut-off')],
            ['orders', bi('Transaksi & Tindak Lanjut', 'Orders & Operations')],
            ['sync_logs', bi('Log Sinkronisasi', 'Sync Logs')],
            ['reconciliation', bi('Rekonsiliasi Digital', 'Reconciliation')],
          ] as Array<[AdminTab, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === k
                ? 'bg-[#28643B] text-[#FFFFFF]'
                : 'border border-[#DCE8D0] bg-[#FFFFFF] text-[#5A695E] hover:bg-[#F8FAF8]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB: OVERVIEW & CONFIG */}
      {tab === 'overview' ? (
        <div className="space-y-6">
          <DigiflazzSyncStatusPanel
            canManage={canManage}
            defaultGuideOpen={true}
            onAfterSync={loadAll}
          />

          {!overview ? (
            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 text-xs text-[#5A695E]">
              {loading
                ? bi('Memuat ringkasan transaksi dan konfigurasi gateway...', 'Loading Digital Store overview...')
                : bi('Ringkasan Digital Store belum tersedia. Klik Segarkan pada panel di atas untuk memuat ulang.', 'Digital Store overview unavailable.')}
            </div>
          ) : (
            <>
              {/* Honest Gateway Status Cards */}
              <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wide text-[#5A695E]">
                  Midtrans Payment Gateway
                </p>
                <span
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-bold ${
                    overview.integrations.midtrans.configured
                      ? 'bg-[#EAF6E5] text-[#174B3D]'
                      : 'bg-[#FCEAEA] text-[#B42318]'
                  }`}
                >
                  {overview.integrations.midtrans.status}
                </span>
              </div>
              <p className="text-xs text-[#5A695E]">{overview.integrations.midtrans.message}</p>
              <p className="text-[11px] text-[#68716B]">
                Environment: <strong>{overview.integrations.midtrans.environment}</strong> · Endpoint:{' '}
                <code className="font-mono">{overview.integrations.midtrans.snapApiBase}</code>
              </p>
              {(() => {
                const midUrl =
                  overview.integrations.webhooks?.midtransNotificationUrl ||
                  (typeof window !== 'undefined'
                    ? `${window.location.origin}/api/webhooks/midtrans`
                    : '/api/webhooks/midtrans');
                return (
                  <div className="rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#17211B]">
                        {bi('Notification URL (Midtrans Dashboard)', 'Notification URL (Midtrans Dashboard)')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyWebhookUrl('midtrans', midUrl)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE8D0] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                      >
                        {copiedWebhook === 'midtrans' ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedWebhook === 'midtrans' ? bi('Disalin', 'Copied') : bi('Salin', 'Copy')}</span>
                      </button>
                    </div>
                    <p className="mt-1 break-all font-mono text-[11px] text-[#5A695E]">{midUrl}</p>
                  </div>
                );
              })()}
            </div>

            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wide text-[#5A695E]">
                  Digiflazz Buyer API
                </p>
                <span
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-bold ${
                    overview.integrations.digiflazz.configured
                      ? 'bg-[#EAF6E5] text-[#174B3D]'
                      : 'bg-[#FCEAEA] text-[#B42318]'
                  }`}
                >
                  {overview.integrations.digiflazz.status}
                </span>
              </div>
              <p className="text-xs text-[#5A695E]">{overview.integrations.digiflazz.message}</p>
              <p className="text-[11px] text-[#68716B]">
                SKU Tersinkron: <strong>{overview.catalogStats.totalSkus}</strong> · Aktif Publik:{' '}
                <strong>{overview.catalogStats.eligibleSkus}</strong> · Cut-off:{' '}
                <strong>{overview.catalogStats.cutoffSkus}</strong>
              </p>
              {(() => {
                const dgUrl =
                  overview.integrations.webhooks?.digiflazzPayloadUrl ||
                  (typeof window !== 'undefined'
                    ? `${window.location.origin}/api/webhooks/digiflazz`
                    : '/api/webhooks/digiflazz');
                return (
                  <div className="rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#17211B]">
                        {bi('Payload URL / Webhook (Digiflazz)', 'Payload URL / Webhook (Digiflazz)')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyWebhookUrl('digiflazz', dgUrl)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE8D0] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                      >
                        {copiedWebhook === 'digiflazz' ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedWebhook === 'digiflazz' ? bi('Disalin', 'Copied') : bi('Salin', 'Copy')}</span>
                      </button>
                    </div>
                    <p className="mt-1 break-all font-mono text-[11px] text-[#5A695E]">{dgUrl}</p>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* KPI Grid */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Total Transaksi Digital', 'Total Digital Orders')}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                {overview.kpis.totalOrders}
              </p>
              <p className="mt-1 text-[11px] text-[#5A695E]">
                {bi('Sukses', 'Success')}: {overview.kpis.successCount} · {bi('Pending/Proses', 'Processing')}:{' '}
                {overview.kpis.processingCount} · Manual: {overview.kpis.manualReviewCount}
              </p>
            </div>

            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Total Penjualan Sukses', 'Verified Gross Sales')}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                {idr(overview.kpis.totalGrossRevenue)}
              </p>
              <p className="mt-1 text-[11px] text-[#5A695E]">
                {bi('Modal Digiflazz', 'Provider Base')}: {idr(overview.kpis.totalBaseCost)}
              </p>
            </div>

            <div className="rounded-2xl border border-[#DCE8D0] bg-[#EAF6E5]/70 p-4">
              <p className="text-xs text-[#174B3D] font-semibold">
                {bi('Pendapatan Kotor Markup', 'Gross DGOINKS Markup')}
              </p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#174B3D]">
                {idr(overview.kpis.totalGrossMarkup)}
              </p>
              <p className="mt-1 text-[11px] text-[#174B3D]">
                {bi('Kebijakan', 'Policy')}: {idr(overview.markupPolicy.defaultUnitMarkup)}/unit · 0% {bi('Komisi Mitra', 'Partner Comm')}
              </p>
            </div>

            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-4">
              <p className="text-xs text-[#5A695E]">
                {bi('Margin Bersih Pasca Biaya Midtrans', 'Net Profit After Midtrans Fees')}
              </p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                {idr(overview.kpis.totalNetDigitalProfit)}
              </p>
              <p className="mt-1 text-[11px] text-[#5A695E]">
                {bi('Beban Gateway Midtrans', 'Midtrans Fee Expense')}: {idr(overview.kpis.totalPaymentGatewayFees)}
              </p>
            </div>
          </div>

          {/* Markup Policy Editor */}
          <form
            onSubmit={handleSaveMarkup}
            className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#28643B]" />
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Pengaturan Kebijakan Markup Digital (Default Rp500)', 'Digital Markup Policy Settings (Default Rp500)')}
              </h3>
            </div>
            <div className="grid gap-3 sm:grid-cols-12 items-end">
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-[#17211B]">
                  {bi('Markup per Unit (IDR)', 'Markup per Unit (IDR)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  disabled={!canManage}
                  value={markupInput}
                  onChange={(e) => setMarkupInput(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] px-3 text-sm font-bold tabular-nums"
                />
              </div>
              <div className="sm:col-span-6">
                <label className="block text-xs font-semibold text-[#17211B]">
                  {bi('Catatan Audit Perubahan', 'Audit Reason / Notes')}
                </label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={markupNotes}
                  onChange={(e) => setMarkupNotes(e.target.value)}
                  placeholder={bi('Mis. Penyesuaian biaya operasional digital', 'Reason for adjustment')}
                  className="mt-1 w-full min-h-[40px] rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] px-3 text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={!canManage || savingMarkup}
                  className="inline-flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#28643B] px-4 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#1E502E] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{savingMarkup ? bi('Menyimpan...', 'Saving...') : bi('Simpan Kebijakan', 'Save Markup')}</span>
                </button>
              </div>
            </div>
          </form>
            </>
          )}
        </div>
      ) : null}

      {/* TAB: CATALOG & CUT-OFF */}
      {tab === 'catalog' ? (
        <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 space-y-4">
          <div className="flex flex-wrap gap-2 justify-between items-center">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Daftar Produk Digiflazz Tersinkron', 'Synced Digiflazz Catalog')} ({catalog.length})
            </h3>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#68716B]" />
                <input
                  type="text"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder={bi('Cari SKU / nama...', 'Search SKU...')}
                  className="min-h-[36px] rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={catalogFilter}
                onChange={(e) => setCatalogFilter(e.target.value)}
                className="min-h-[36px] rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-xs"
              >
                <option value="all">{bi('Semua Kategori', 'All Categories')}</option>
                <option value="pulsa">Pulsa</option>
                <option value="data">Paket Data</option>
                <option value="pln">Token PLN</option>
                <option value="game">Voucher Game</option>
              </select>
              <select
                value={catalogStatusFilter}
                onChange={(e) => setCatalogStatusFilter(e.target.value)}
                className="min-h-[36px] rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-xs"
              >
                <option value="all">{bi('Semua Kondisi', 'All Conditions')}</option>
                <option value="eligible">{bi('Tampil Publik', 'Publicly Eligible')}</option>
                <option value="cutoff">{bi('Dalam Cut-off', 'In Cut-off')}</option>
                <option value="disabled">{bi('Nonaktif', 'Disabled')}</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                  <th className="py-2.5 pr-3">SKU</th>
                  <th className="py-2.5 pr-3">{bi('Produk & Brand', 'Product & Brand')}</th>
                  <th className="py-2.5 pr-3">{bi('Modal', 'Base')}</th>
                  <th className="py-2.5 pr-3">{bi('Harga Jual', 'Selling')}</th>
                  <th className="py-2.5 pr-3">Cut-off</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5">{bi('Kontrol Admin', 'Admin Toggle')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE8D0]">
                {catalog.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#5A695E]">
                      {bi(
                        'Belum ada produk digital tersinkron. Klik "Sinkronkan Digiflazz" setelah kredensial dikonfigurasi.',
                        'No synced digital products yet.'
                      )}
                    </td>
                  </tr>
                ) : (
                  catalog.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold">{p.buyerSkuCode}</td>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-[#17211B]">{p.productName}</p>
                        <p className="text-[11px] text-[#5A695E]">
                          {p.categorySlug.toUpperCase()} · {p.brand}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums">{idr(p.basePrice)}</td>
                      <td className="py-2.5 pr-3 font-bold tabular-nums text-[#28643B]">
                        {idr(p.sellingPrice)}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums">
                        {p.startCutOff && p.endCutOff ? `${p.startCutOff}–${p.endCutOff}` : '—'}
                        {p.inCutOff ? (
                          <span className="ml-1 rounded bg-[#FFF5DD] px-1.5 py-0.5 text-[10px] font-bold text-[#8B5A00]">
                            CUTOFF
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            p.publiclyEligible
                              ? 'bg-[#EAF6E5] text-[#174B3D]'
                              : 'bg-[#FCEAEA] text-[#B42318]'
                          }`}
                        >
                          {p.publiclyEligible ? bi('AKTIF', 'ACTIVE') : bi('TERSEMBUNYI', 'HIDDEN')}
                        </span>
                      </td>
                      <td className="py-2.5">
                        {canUpdate ? (
                          <button
                            type="button"
                            onClick={() => handleToggleProduct(p.id, !p.isAdminEnabled)}
                            className="rounded-lg border border-[#DCE8D0] px-2.5 py-1 text-[11px] font-semibold hover:bg-[#F8FAF8] cursor-pointer"
                          >
                            {p.isAdminEnabled ? bi('Nonaktifkan', 'Disable') : bi('Aktifkan', 'Enable')}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* TAB: ORDERS & OPERATIONS */}
      {tab === 'orders' ? (
        <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Pemantauan Transaksi & Pengisian', 'Transactions & Fulfillment Monitor')} ({orders.length})
            </h3>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={orderQuery}
                onChange={(e) => setOrderQuery(e.target.value)}
                placeholder={bi('Cari order / ref_id / SKU...', 'Search order / ref_id...')}
                className="min-h-[36px] rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] px-3 text-xs"
              />
              <select
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
                className="min-h-[36px] rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-xs"
              >
                <option value="all">{bi('Semua Status', 'All Statuses')}</option>
                <option value="WAITING_PAYMENT">Waiting Payment</option>
                <option value="PROCESSING">Processing</option>
                <option value="MANUAL_REVIEW">Manual Review</option>
                <option value="SUCCESS">Success</option>
                <option value="FAILED">Failed</option>
                <option value="REFUND_PENDING">Refund Pending</option>
                <option value="REFUNDED">Refunded</option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            {orders.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#5A695E]">
                {bi('Belum ada transaksi digital.', 'No digital orders found.')}
              </p>
            ) : (
              orders.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-xl border border-[#DCE8D0] bg-[#FAFFF4]/60 p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#17211B]">{ord.orderNumber}</span>
                      <span className="rounded bg-[#EAF6E5] px-2 py-0.5 text-[10px] font-bold text-[#174B3D]">
                        {formatDigitalStatusLabel(ord.status, language)}
                      </span>
                      <span className="text-[#5A695E]">
                        Payment: <strong>{ord.paymentStatus}</strong>
                      </span>
                      <span className="text-[#5A695E]">
                        Digiflazz: <strong>{ord.digiflazz?.providerStatus ?? 'NONE'}</strong>
                      </span>
                    </div>
                    <p className="font-semibold text-sm text-[#17211B]">
                      {ord.productName} ({ord.buyerSkuCode}) · {ord.customerNoMasked}
                    </p>
                    <p className="text-[#5A695E] tabular-nums">
                      Midtrans ID: <span className="font-mono">{ord.midtransOrderId}</span> · Ref ID:{' '}
                      <span className="font-mono">{ord.digiflazzRefId}</span>
                    </p>
                    <p className="tabular-nums text-[#5A695E]">
                      Tagihan: <strong>{idr(ord.grossAmount)}</strong> (Modal {idr(ord.totalBaseCost)} + Markup{' '}
                      {idr(ord.totalMarkupAmount)} - Fee Midtrans {idr(ord.paymentGatewayFee)})
                    </p>
                    {ord.serialNumber ? (
                      <p className="font-mono font-semibold text-[#174B3D]">
                        SN/Token: {ord.serialNumber}
                      </p>
                    ) : null}
                    {ord.failureReason ? (
                      <p className="text-[#B42318]">{ord.failureReason}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    {canUpdate && ord.digiflazz && ord.status !== 'SUCCESS' ? (
                      <button
                        type="button"
                        disabled={busyOrderId === ord.id}
                        onClick={() => handleCheckDigiflazzStatus(ord.id)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{bi('Cek Status (ref_id sama)', 'Check Status (same ref_id)')}</span>
                      </button>
                    ) : null}

                    {canManage &&
                    ord.paymentStatus === 'VERIFIED' &&
                    (!ord.digiflazz || ord.digiflazz.providerStatus === 'NOT_CONFIGURED') ? (
                      <button
                        type="button"
                        disabled={busyOrderId === ord.id}
                        onClick={() => handleRetryTopup(ord.id)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#28643B] px-3 py-1.5 text-xs font-bold text-[#FFFFFF] cursor-pointer"
                      >
                        <span>{bi('Jalankan Topup Digiflazz', 'Execute Digiflazz Topup')}</span>
                      </button>
                    ) : null}

                    {canManage &&
                    (ord.status === 'FAILED' || ord.status === 'MANUAL_REVIEW') &&
                    ord.paymentStatus === 'VERIFIED' ? (
                      <button
                        type="button"
                        disabled={busyOrderId === ord.id}
                        onClick={() => handleRefundAction(ord.id, 'initiate')}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#F2B8B5] bg-[#FCEAEA] px-3 py-1.5 text-xs font-semibold text-[#B42318] cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{bi('Ajukan Refund', 'Initiate Refund')}</span>
                      </button>
                    ) : null}

                    {canManage && ord.status === 'REFUND_PENDING' ? (
                      <button
                        type="button"
                        disabled={busyOrderId === ord.id}
                        onClick={() => handleRefundAction(ord.id, 'complete')}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#28643B] px-3 py-1.5 text-xs font-bold text-[#FFFFFF] cursor-pointer"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>{bi('Selesaikan Refund', 'Mark Refunded')}</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}

      {/* TAB: SYNC LOGS */}
      {tab === 'sync_logs' ? (
        <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 space-y-4">
          <h3 className="font-display text-base font-bold text-[#17211B]">
            {bi('Riwayat Sinkronisasi Katalog Digiflazz', 'Digiflazz Catalog Sync Logs')}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                  <th className="py-2 pr-3">{bi('Waktu', 'Started At')}</th>
                  <th className="py-2 pr-3">{bi('Pemicu', 'Trigger')}</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Fetched</th>
                  <th className="py-2 pr-3">Upserted</th>
                  <th className="py-2 pr-3">Cut-off</th>
                  <th className="py-2">{bi('Catatan', 'Notes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE8D0]">
                {syncLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 tabular-nums">
                      {new Date(log.startedAt).toLocaleString(language === 'id' ? 'id-ID' : 'en-US')}
                    </td>
                    <td className="py-2 pr-3 uppercase">{log.triggerType}</td>
                    <td className="py-2 pr-3 font-bold">{log.status}</td>
                    <td className="py-2 pr-3 tabular-nums">{log.totalFetched}</td>
                    <td className="py-2 pr-3 tabular-nums">{log.upsertedCount}</td>
                    <td className="py-2 pr-3 tabular-nums">{log.cutoffCount}</td>
                    <td className="py-2 text-[#5A695E]">{log.errorMessage || `${log.durationMs ?? 0}ms`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* TAB: RECONCILIATION */}
      {tab === 'reconciliation' && recon ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Pesanan Sukses Cocok', 'Matched Success')}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#174B3D]">
                {recon.summary.matchedSuccessCount}
              </p>
            </div>
            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Temuan Anomali', 'Anomalies')}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#B42318]">
                {recon.summary.anomalyCount}
              </p>
            </div>
            <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Total Refund Selesai', 'Total Refunded')}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                {idr(recon.summary.totalRefundedAmount)}
              </p>
            </div>
            <div className="rounded-2xl border border-[#DCE8D0] bg-[#EAF6E5] p-4">
              <p className="text-xs font-semibold text-[#174B3D]">
                {bi('Isolasi Kemitraan Fisik', 'Physical Commission Isolation')}
              </p>
              <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
                {recon.summary.zeroPartnerCommissionVerified ? '0% VERIFIED' : 'CHECK'}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Daftar Anomali Rekonsiliasi Digital', 'Digital Reconciliation Anomalies')}
            </h3>
            {recon.anomalies.length === 0 ? (
              <p className="text-xs text-[#174B3D] font-semibold">
                {bi(
                  'Tidak ada ketidaksesuaian antara transaksi digital, pembayaran Midtrans, dan Digiflazz.',
                  'All verified digital orders, Midtrans records, and Digiflazz transactions match.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-[#DCE8D0]">
                {recon.anomalies.map((a: any) => (
                  <div key={`${a.orderId}-${a.issueType}`} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-mono font-bold text-[#17211B]">
                        {a.orderNumber} · {a.issueType}
                      </p>
                      <p className="text-[#5A695E]">{a.description}</p>
                    </div>
                    <span className="font-bold tabular-nums text-[#17211B]">{idr(a.grossAmount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {loading && !overview ? (
        <p className="text-xs text-[#5A695E]">{bi('Memuat konsol Digital Store...', 'Loading Digital Store console...')}</p>
      ) : null}
    </div>
  );
}
