import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';

interface SyncLogItem {
  id: string;
  triggerType: string;
  status: string;
  totalFetched: number;
  upsertedCount: number;
  disabledCount: number;
  cutoffCount: number;
  errorMessage: string | null;
  durationMs: number | null;
  startedAt: string;
  completedAt: string | null;
}

interface WebhookEventItem {
  id: string;
  refId: string;
  signatureVerified: boolean;
  providerStatus: string | null;
  rc: string | null;
  processingStatus: string;
  receivedAt: string;
}

interface SyncStatusResponse {
  ok: boolean;
  checkedAt: string;
  digiflazz: {
    configured: boolean;
    usernameMasked: string | null;
    testingMode: boolean;
    webhookSecretConfigured: boolean;
    status: 'NOT_CONFIGURED' | 'SANDBOX' | 'CONFIGURED';
    message: string;
  };
  network?: {
    outboundIp: string | null;
  };
  turso: {
    configured: boolean;
    urlScheme: string | null;
    message: string;
  };
  catalog: {
    totalSkus: number;
    eligibleSkus: number;
    cutoffSkus: number;
    disabledSkus: number;
    lastSyncedAt: string | null;
  };
  latestSync: SyncLogItem | null;
  recentSyncLogs: SyncLogItem[];
  webhook: {
    payloadPath: string;
    payloadUrl: string | null;
    signatureHeader: string;
    supportedAlgorithms: string[];
    secretEnvVar: string;
    secretConfigured: boolean;
    recentEvents: WebhookEventItem[];
  };
}

interface DigiflazzSyncStatusPanelProps {
  canManage: boolean;
  onOpenDigitalStore?: () => void;
  onAfterSync?: () => void | Promise<void>;
  defaultGuideOpen?: boolean;
}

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

export function DigiflazzSyncStatusPanel({
  canManage,
  onOpenDigitalStore,
  onAfterSync,
  defaultGuideOpen = false,
}: DigiflazzSyncStatusPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [data, setData] = useState<SyncStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [livePolling, setLivePolling] = useState(true);
  const [showGuide, setShowGuide] = useState(defaultGuideOpen);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'url' | 'header' | 'ip' | null>(null);

  const fetchStatus = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await apiFetch('/api/enterprise/digital-store/sync-status', {
        credentials: 'same-origin',
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        setLoadError(
          json.message ||
            bi(
              'Gagal memuat status sinkronisasi Digiflazz.',
              'Unable to load Digiflazz sync status.'
            )
        );
        return;
      }
      setLoadError(null);
      setData(json as SyncStatusResponse);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : bi(
              'Koneksi ke endpoint pemantauan sinkronisasi terputus.',
              'Unable to reach sync status endpoint.'
            )
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [language]);

  useEffect(() => {
    fetchStatus(true);
  }, [fetchStatus]);

  useEffect(() => {
    if (!livePolling) return;
    const intervalMs = data?.latestSync?.status === 'STARTED' ? 2000 : 5000;
    const timer = setInterval(() => {
      fetchStatus(false);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [livePolling, data?.latestSync?.status, fetchStatus]);

  const handleManualSync = async () => {
    setSyncing(true);
    setActionFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/digital-store/catalog/sync', {
        method: 'POST',
      });
      const json = await parseJsonSafe(res);
      setActionFeedback({
        type: res.ok && json.ok !== false ? 'ok' : 'err',
        text:
          json.message ||
          (res.ok
            ? 'Sinkronisasi Digiflazz ke Turso selesai.'
            : `Sinkronisasi Digiflazz gagal (HTTP ${res.status}).`),
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text:
          err instanceof Error && err.message
            ? `Gagal menjalankan sinkronisasi Digiflazz: ${err.message}`
            : 'Gagal menjalankan sinkronisasi Digiflazz: koneksi terputus atau timeout.',
      });
    } finally {
      setSyncing(false);
    }

    await fetchStatus(false);
    if (onAfterSync) {
      try {
        await onAfterSync();
      } catch {
        // Keep sync feedback intact
      }
    }
  };

  const copyText = async (field: 'url' | 'header' | 'ip', val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2200);
    } catch {
      // Ignore clipboard error
    }
  };

  const formatTime = (iso: string | null | undefined) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString(language === 'id' ? 'id-ID' : 'en-US', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const latest = data?.latestSync ?? null;
  const resolvedPayloadUrl =
    data?.webhook.payloadUrl ||
    (typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/digiflazz`
      : '/api/webhooks/digiflazz');

  const statusTone =
    latest?.status === 'SUCCESS'
      ? 'bg-[#EAF6E5] text-[#174B3D] border-[#75B843]/40'
      : latest?.status === 'FAILED' || latest?.status === 'NOT_CONFIGURED'
        ? 'bg-[#FCEAEA] text-[#B42318] border-[#F2B8B5]'
        : latest?.status === 'STARTED'
          ? 'bg-[#FFF5DD] text-[#8B5A00] border-[#E7C973]'
          : 'bg-[#F1F3F2] text-[#5A695E] border-[#DCE8D0]';

  const statusLabel =
    latest?.status === 'SUCCESS'
      ? bi('SINKRONISASI SUKSES', 'SYNC SUCCEEDED')
      : latest?.status === 'FAILED'
        ? bi('SINKRONISASI GAGAL', 'SYNC FAILED')
        : latest?.status === 'NOT_CONFIGURED'
          ? bi('BELUM DIKONFIGURASI', 'NOT CONFIGURED')
          : latest?.status === 'STARTED'
            ? bi('SEDANG BERJALAN', 'IN PROGRESS')
            : bi('BELUM PERNAH SINKRON', 'NO SYNC RECORDED');

  return (
    <section
      aria-label={bi(
        'Pemantauan Real-Time Sinkronisasi Digiflazz ke Turso',
        'Real-Time Digiflazz to Turso Sync Monitor'
      )}
      className="rounded-2xl border border-[#DCE8D0] bg-[#FFFFFF] p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#28643B]">
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              {bi('Monitor Sinkronisasi Digiflazz → Turso', 'Digiflazz → Turso Sync Monitor')}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${statusTone}`}
            >
              {latest?.status === 'SUCCESS' ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : latest?.status === 'FAILED' || latest?.status === 'NOT_CONFIGURED' ? (
                <XCircle className="h-3 w-3" />
              ) : (
                <Clock className="h-3 w-3" />
              )}
              <span>{statusLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-[#DCE8D0] bg-[#FAFFF4] px-2 py-0.5 text-[10px] font-semibold text-[#5A695E]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  livePolling ? 'bg-[#28643B]' : 'bg-[#94A39A]'
                }`}
              />
              {livePolling ? bi('Live Polling 5d', 'Live Polling 5s') : bi('Polling Dijeda', 'Polling Paused')}
            </span>
          </div>
          <p className="text-xs text-[#5A695E]">
            {bi(
              'Memantau keberhasilan/kegagalan sinkronisasi katalog Digiflazz ke database Turso dan kesiapan webhook keamanan secara real-time.',
              'Real-time monitoring of Digiflazz product sync into Turso database and webhook signature readiness.'
            )}
            {data?.checkedAt ? ` · ${bi('Terakhir dicek', 'Checked')}: ${formatTime(data.checkedAt)}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLivePolling((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#5A695E] hover:bg-[#F8FAF8] cursor-pointer"
          >
            {livePolling ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{livePolling ? bi('Jeda Live', 'Pause Live') : bi('Aktifkan Live', 'Resume Live')}</span>
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => fetchStatus(false)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-1.5 text-xs font-semibold text-[#28643B] hover:bg-[#EAF6E5] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{bi('Segarkan', 'Refresh')}</span>
          </button>

          {canManage ? (
            <button
              type="button"
              disabled={syncing}
              onClick={handleManualSync}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#A8D92F] px-3.5 py-1.5 text-xs font-bold text-[#17211B] hover:bg-[#97C822] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? bi('Sinkronisasi...', 'Syncing...') : bi('Sinkronkan Sekarang', 'Sync Now')}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              showGuide
                ? 'border-[#28643B] bg-[#28643B] text-[#FFFFFF]'
                : 'border-[#DCE8D0] bg-[#FFFFFF] text-[#17211B] hover:bg-[#F8FAF8]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>{bi('Panduan Payload URL', 'Payload URL Guide')}</span>
          </button>

          {onOpenDigitalStore ? (
            <button
              type="button"
              onClick={onOpenDigitalStore}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#28643B] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <span>{bi('Konsol Digital', 'Digital Console')}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Feedback Banner */}
      {actionFeedback ? (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
            actionFeedback.type === 'ok'
              ? 'border-[#75B843]/40 bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F2B8B5] bg-[#FCEAEA] text-[#B42318]'
          }`}
        >
          {actionFeedback.type === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{actionFeedback.text}</span>
        </div>
      ) : null}

      {loadError ? (
        <div className="flex items-start gap-2 rounded-xl border border-[#F2B8B5] bg-[#FCEAEA] px-4 py-3 text-xs font-semibold text-[#B42318]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : null}

      {/* Latest Failure / Config Warning Banner */}
      {data && (!data.digiflazz.configured || latest?.status === 'FAILED' || latest?.status === 'NOT_CONFIGURED') ? (
        <div className="rounded-xl border border-[#F2B8B5] bg-[#FCEAEA]/70 px-4 py-3 text-xs text-[#B42318]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <p className="font-bold">
                {!data.digiflazz.configured
                  ? bi('Kredensial Digiflazz Belum Dikonfigurasi', 'Digiflazz Credentials Not Configured')
                  : bi('Detail Kegagalan Sinkronisasi Terakhir', 'Latest Sync Failure Detail')}
              </p>
              <p className="leading-relaxed">
                {latest?.errorMessage || data.digiflazz.message}
              </p>
              {latest?.startedAt ? (
                <p className="text-[11px] opacity-85">
                  {bi('Waktu percobaan', 'Attempt time')}: {formatTime(latest.startedAt)}
                  {latest.triggerType ? ` (${latest.triggerType.toUpperCase()})` : ''}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Real-Time Metrics Grid */}
      {loading && !data ? (
        <p className="text-xs text-[#5A695E]">{bi('Memuat status sinkronisasi...', 'Loading sync status...')}</p>
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] p-3.5">
              <p className="text-[11px] font-semibold text-[#5A695E]">
                {bi('Koneksi Digiflazz & Turso', 'Digiflazz & Turso Connection')}
              </p>
              <p className="mt-1 font-display text-sm font-bold text-[#17211B]">
                Digiflazz: {data.digiflazz.status} · Turso: {data.turso.configured ? 'CONNECTED' : 'OFFLINE'}
              </p>
              <p className="mt-1 text-[11px] text-[#5A695E]">
                {data.digiflazz.usernameMasked
                  ? `Akun: ${data.digiflazz.usernameMasked}`
                  : bi('Username belum disetel', 'Username not set')}
                {latest?.durationMs !== null && latest?.durationMs !== undefined
                  ? ` · ${latest.durationMs} ms`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] p-3.5">
              <p className="text-[11px] font-semibold text-[#5A695E]">
                {bi('Produk Digital di Turso', 'Digital Products in Turso')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {data.catalog.totalSkus} <span className="text-xs font-medium text-[#5A695E]">SKU</span>
              </p>
              <p className="mt-1 text-[11px] text-[#174B3D]">
                {bi('Aktif publik', 'Public active')}: <strong>{data.catalog.eligibleSkus}</strong>
              </p>
            </div>

            <div className="rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] p-3.5">
              <p className="text-[11px] font-semibold text-[#5A695E]">
                {bi('Cut-off & Nonaktif', 'Cut-off & Disabled')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {data.catalog.cutoffSkus}{' '}
                <span className="text-xs font-medium text-[#5A695E]">
                  {bi('Cut-off', 'Cut-off')} · {data.catalog.disabledSkus} {bi('Nonaktif', 'Disabled')}
                </span>
              </p>
              <p className="mt-1 text-[11px] text-[#5A695E]">
                {bi('Sukses terakhir', 'Last success')}: {formatTime(data.catalog.lastSyncedAt)}
              </p>
            </div>

            <div className="rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] p-3.5">
              <p className="text-[11px] font-semibold text-[#5A695E]">
                {bi('Verifikasi Webhook Digiflazz', 'Digiflazz Webhook Security')}
              </p>
              <p className="mt-1 font-display text-sm font-bold text-[#17211B]">
                {data.webhook.secretConfigured
                  ? bi('Secret Terkonfigurasi', 'Secret Configured')
                  : bi('Secret Belum Disetel', 'Secret Missing')}
              </p>
              <p className="mt-1 text-[11px] text-[#5A695E]">
                Header: <code className="font-mono font-semibold">{data.webhook.signatureHeader}</code>
              </p>
            </div>
          </div>

          {/* Step-by-step Payload URL & Secret Guide */}
          {showGuide ? (
            <div className="rounded-xl border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-4">
              <div className="flex items-start gap-2.5">
                <Webhook className="mt-0.5 h-4 w-4 shrink-0 text-[#28643B]" />
                <div>
                  <h3 className="font-display text-sm font-bold text-[#17211B]">
                    {bi(
                      'Panduan Pengisian Payload URL & Header Secret Digiflazz',
                      'Step-by-Step Digiflazz Payload URL & Secret Header Guide'
                    )}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#5A695E]">
                    {bi(
                      'Gunakan endpoint webhook resmi aplikasi ini agar Digiflazz dapat mengirim pembaruan status transaksi topup secara otomatis dan terverifikasi.',
                      'Configure this official backend webhook URL in Digiflazz so top-up status updates are verified via HMAC signature.'
                    )}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#17211B]">
                      1. Payload URL (Webhook Endpoint)
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('url', resolvedPayloadUrl)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#DCE8D0] bg-[#FAFFF4] px-2 py-0.5 text-[10px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      {copiedField === 'url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedField === 'url' ? bi('Disalin', 'Copied') : bi('Salin URL', 'Copy URL')}</span>
                    </button>
                  </div>
                  <p className="break-all font-mono text-[11px] text-[#28643B]">{resolvedPayloadUrl}</p>
                </div>

                <div className="rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#17211B]">
                      2. Header Secret & Algoritma Verifikasi
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('header', data.webhook.signatureHeader)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#DCE8D0] bg-[#FAFFF4] px-2 py-0.5 text-[10px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      {copiedField === 'header' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedField === 'header' ? bi('Disalin', 'Copied') : bi('Salin Header', 'Copy Header')}</span>
                    </button>
                  </div>
                  <p className="font-mono text-[11px] text-[#17211B]">
                    Header: <strong>{data.webhook.signatureHeader}</strong> (format{' '}
                    <code>sha1=&lt;hex&gt;</code> atau <code>sha256=&lt;hex&gt;</code>)
                  </p>
                  <p className="text-[11px] text-[#5A695E]">
                    Env server: <code className="font-mono">{data.webhook.secretEnvVar}</code> (
                    {data.webhook.secretConfigured ? 'Tersetel' : 'Belum disetel'})
                  </p>
                </div>
              </div>

              <ol className="list-decimal pl-5 space-y-1.5 text-xs text-[#17211B] leading-relaxed">
                <li>
                  Masuk ke <strong>Member Area Digiflazz</strong>, lalu buka menu{' '}
                  <strong>Atur Koneksi → Buyer API → Webhook</strong>.
                </li>
                <li>
                  Pada kolom <strong>Payload URL</strong>, tempelkan URL webhook backend:{' '}
                  <code className="rounded bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[11px] border border-[#DCE8D0]">
                    {resolvedPayloadUrl}
                  </code>
                </li>
                <li>
                  Pada kolom <strong>Secret</strong> di Digiflazz, isi secret acak yang kuat dan pastikan nilainya{' '}
                  <strong>sama persis</strong> dengan environment variable{' '}
                  <code className="font-mono font-semibold">DIGIFLAZZ_WEBHOOK_SECRET</code> di server ini.
                </li>
                <li>
                  Digiflazz otomatis mengirim header HTTP{' '}
                  <code className="font-mono font-semibold">X-Hub-Signature: sha1=&lt;hmac_hex&gt;</code> (juga mendukung{' '}
                  <code className="font-mono">sha256=&lt;hmac_hex&gt;</code>) yang dihitung dari{' '}
                  <em>raw JSON body</em> + secret Anda. Backend memverifikasi signature secara{' '}
                  <em>constant-time</em> (<code className="font-mono">timingSafeEqual</code>) dan mencatat seluruh event
                  di tabel <code className="font-mono">digiflazz_webhook_events</code>.
                </li>
                <li>
                  Pastikan tipe konten disetel ke <code className="font-mono">application/json</code>, simpan pengaturan,
                  lalu klik <strong>Test / Ping Webhook</strong> di Digiflazz. Jika <strong>Payload URL</strong> dan{' '}
                  <strong>Secret</strong> cocok, endpoint akan membalas HTTP <code>200 OK</code> dengan status{' '}
                  <code>signatureVerified: true</code>.
                </li>
                <li>
                  Untuk sinkronisasi daftar harga produk (<strong>API Price List</strong>), pastikan juga IP keluar
                  server sudah didaftarkan pada menu <strong>Atur Koneksi → Buyer API → IP Whitelist</strong> di Digiflazz.
                  {data.network?.outboundIp ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2">
                      <span className="text-[11px] font-semibold text-[#5A695E]">
                        IP Keluar Server Saat Ini:
                      </span>
                      <code className="font-mono text-xs font-bold text-[#28643B]">
                        {data.network.outboundIp}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText('ip', data.network!.outboundIp!)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE8D0] bg-[#FAFFF4] px-2 py-0.5 text-[10px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                      >
                        {copiedField === 'ip' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedField === 'ip' ? bi('Disalin', 'Copied') : bi('Salin IP', 'Copy IP')}</span>
                      </button>
                      <span className="text-[10px] text-[#5A695E]">
                        (Pada Cloud Run tanpa Static Egress NAT, IP dapat berubah saat container restart.)
                      </span>
                    </div>
                  ) : null}
                </li>
              </ol>

              {data.webhook.recentEvents.length > 0 ? (
                <div className="rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-[#17211B]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#28643B]" />
                    {bi('5 Event Webhook Digiflazz Terakhir', 'Last 5 Digiflazz Webhook Events')}
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                          <th className="py-1.5 pr-3">Waktu</th>
                          <th className="py-1.5 pr-3">Ref ID</th>
                          <th className="py-1.5 pr-3">Signature</th>
                          <th className="py-1.5 pr-3">Status</th>
                          <th className="py-1.5">Hasil</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE8D0]">
                        {data.webhook.recentEvents.map((ev) => (
                          <tr key={ev.id}>
                            <td className="py-1.5 pr-3 tabular-nums">{formatTime(ev.receivedAt)}</td>
                            <td className="py-1.5 pr-3 font-mono">{ev.refId}</td>
                            <td className="py-1.5 pr-3 font-semibold">
                              {ev.signatureVerified ? (
                                <span className="text-[#174B3D]">VALID</span>
                              ) : (
                                <span className="text-[#B42318]">DITOLAK</span>
                              )}
                            </td>
                            <td className="py-1.5 pr-3">{ev.providerStatus ?? '—'}</td>
                            <td className="py-1.5 text-[#5A695E]">{ev.processingStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Recent Sync History */}
          {data.recentSyncLogs.length > 0 ? (
            <div className="rounded-xl border border-[#DCE8D0] bg-[#FFFFFF] p-3.5">
              <p className="mb-2 text-xs font-bold text-[#17211B]">
                {bi('Log Sinkronisasi Terbaru (Digiflazz → Turso)', 'Recent Sync History (Digiflazz → Turso)')}
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                      <th className="py-1.5 pr-3">{bi('Waktu Mulai', 'Started At')}</th>
                      <th className="py-1.5 pr-3">{bi('Pemicu', 'Trigger')}</th>
                      <th className="py-1.5 pr-3">Status</th>
                      <th className="py-1.5 pr-3">Fetched</th>
                      <th className="py-1.5 pr-3">Upserted</th>
                      <th className="py-1.5 pr-3">Cut-off</th>
                      <th className="py-1.5">{bi('Detail / Error', 'Detail / Error')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {data.recentSyncLogs.slice(0, 5).map((log) => (
                      <tr key={log.id}>
                        <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap">
                          {formatTime(log.startedAt)}
                        </td>
                        <td className="py-1.5 pr-3 uppercase font-semibold">{log.triggerType}</td>
                        <td className="py-1.5 pr-3">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              log.status === 'SUCCESS'
                                ? 'bg-[#EAF6E5] text-[#174B3D]'
                                : log.status === 'FAILED' || log.status === 'NOT_CONFIGURED'
                                  ? 'bg-[#FCEAEA] text-[#B42318]'
                                  : 'bg-[#FFF5DD] text-[#8B5A00]'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="py-1.5 pr-3 tabular-nums">{log.totalFetched}</td>
                        <td className="py-1.5 pr-3 tabular-nums">{log.upsertedCount}</td>
                        <td className="py-1.5 pr-3 tabular-nums">{log.cutoffCount}</td>
                        <td className="py-1.5 text-[#5A695E]">
                          {log.errorMessage ? (
                            <span className="text-[#B42318]">{log.errorMessage}</span>
                          ) : (
                            `${log.durationMs ?? 0} ms`
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
