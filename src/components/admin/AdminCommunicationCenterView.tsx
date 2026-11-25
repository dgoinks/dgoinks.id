import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  FileCode2,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatDeliveryStatusLabel,
  type IntegrationStatus,
} from '../../shared/communications';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

type CommTab =
  | 'overview'
  | 'email'
  | 'whatsapp'
  | 'cloudinary'
  | 'templates'
  | 'logs'
  | 'failed'
  | 'queue'
  | 'consents'
  | 'health';

interface AdminCommunicationCenterViewProps {
  canManage?: boolean;
}

const INTEGRATION_TONE: Record<IntegrationStatus, 'success' | 'warning' | 'error' | 'neutral'> = {
  CONFIGURED: 'success',
  NOT_CONFIGURED: 'warning',
  FAILED: 'error',
  DISABLED: 'neutral',
};

const DELIVERY_TONE: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  SENT: 'info',
  DELIVERED: 'success',
  READ: 'success',
  QUEUED: 'warning',
  PROCESSING: 'info',
  FAILED: 'error',
  CANCELLED: 'neutral',
};

export function AdminCommunicationCenterView({
  canManage = false,
}: AdminCommunicationCenterViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [tab, setTab] = useState<CommTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const [overview, setOverview] = useState<any>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [queueItems, setQueueItems] = useState<any[]>([]);
  const [deliveryLogs, setDeliveryLogs] = useState<any[]>([]);
  const [consents, setConsents] = useState<any[]>([]);
  const [mediaAssets, setMediaAssets] = useState<any[]>([]);

  // Test send state
  const [testChannel, setTestChannel] = useState<'email' | 'whatsapp'>('email');
  const [testTemplateKey, setTestTemplateKey] = useState('welcome_member');
  const [testRecipient, setTestRecipient] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  // Template create form
  const [tplKey, setTplKey] = useState('');
  const [tplChannel, setTplChannel] = useState<'email' | 'whatsapp'>('email');
  const [tplName, setTplName] = useState('');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplProviderName, setTplProviderName] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);

  // Bulk send state
  const [bulkChannel, setBulkChannel] = useState<'email' | 'whatsapp'>('email');
  const [bulkTemplateKey, setBulkTemplateKey] = useState('welcome_member');
  const [bulkRole, setBulkRole] = useState('all');
  const [bulkGroup, setBulkGroup] = useState<'operational' | 'marketing'>('operational');
  const [sendingBulk, setSendingBulk] = useState(false);

  const [busyAction, setBusyAction] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, tplRes] = await Promise.all([
        apiFetch('/api/enterprise/communications/overview', { credentials: 'same-origin' }),
        apiFetch('/api/enterprise/communications/templates', { credentials: 'same-origin' }),
      ]);
      const ovJson = await ovRes.json();
      const tplJson = await tplRes.json();

      if (!ovRes.ok) {
        setError(
          ovJson.message ??
            bi('Gagal memuat pusat komunikasi.', 'Unable to load Communication Center.')
        );
        return;
      }
      setOverview(ovJson);
      setTemplates(Array.isArray(tplJson.items) ? tplJson.items : []);

      if (tab === 'queue' || tab === 'failed') {
        const statusParam = tab === 'failed' ? 'FAILED' : 'all';
        const qRes = await apiFetch(
          `/api/enterprise/communications/queue?status=${statusParam}&pageSize=50`,
          { credentials: 'same-origin' }
        );
        const qJson = await qRes.json();
        if (qRes.ok) setQueueItems(Array.isArray(qJson.items) ? qJson.items : []);
      } else if (tab === 'logs') {
        const lRes = await apiFetch('/api/enterprise/communications/delivery-logs?pageSize=50', {
          credentials: 'same-origin',
        });
        const lJson = await lRes.json();
        if (lRes.ok) setDeliveryLogs(Array.isArray(lJson.items) ? lJson.items : []);
      } else if (tab === 'consents') {
        const cRes = await apiFetch('/api/enterprise/communications/consents', {
          credentials: 'same-origin',
        });
        const cJson = await cRes.json();
        if (cRes.ok) setConsents(Array.isArray(cJson.items) ? cJson.items : []);
      } else if (tab === 'cloudinary') {
        const mRes = await apiFetch('/api/enterprise/communications/media-assets', {
          credentials: 'same-origin',
        });
        const mJson = await mRes.json();
        if (mRes.ok) setMediaAssets(Array.isArray(mJson.items) ? mJson.items : []);
      }
    } catch {
      setError(bi('Terjadi kesalahan jaringan saat memuat data.', 'Network error loading data.'));
    } finally {
      setLoading(false);
    }
  }, [tab, bi]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRecheckHealth = async (providerKey: 'email' | 'whatsapp' | 'cloudinary') => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/enterprise/communications/integrations/${providerKey}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      });
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? bi('Status integrasi diperiksa.', 'Integration status verified.'),
      });
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  const handleProcessQueue = async () => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/communications/queue/process', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? bi('Antrean diproses.', 'Queue processed.'),
      });
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  const handleRetryQueueItem = async (queueId: string) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/communications/queue/${encodeURIComponent(queueId)}/retry`,
        {
          method: 'POST',
          credentials: 'same-origin',
        }
      );
      const json = await res.json();
      setFeedback({
        type: json.ok ? 'success' : 'error',
        message: json.message ?? bi('Percobaan ulang dijalankan.', 'Retry attempted.'),
      });
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTest(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/communications/test-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          channel: testChannel,
          templateKey: testTemplateKey,
          recipientAddress: testRecipient,
        }),
      });
      const json = await res.json();
      setFeedback({
        type: json.ok ? 'success' : 'error',
        message: json.message ?? bi('Pengujian selesai.', 'Test dispatch completed.'),
      });
      await loadData();
    } finally {
      setSendingTest(false);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTpl(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/communications/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          templateKey: tplKey,
          channel: tplChannel,
          name: tplName,
          subject: tplSubject || undefined,
          bodyText: tplBody,
          providerTemplateName: tplProviderName || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: json.message ?? bi('Gagal menambah template.', 'Failed to create template.') });
        return;
      }
      setTplKey('');
      setTplName('');
      setTplSubject('');
      setTplBody('');
      setTplProviderName('');
      setFeedback({ type: 'success', message: bi('Template komunikasi tersimpan.', 'Communication template saved.') });
      await loadData();
    } finally {
      setSavingTpl(false);
    }
  };

  const handleToggleTemplate = async (tpl: any) => {
    await apiFetch(`/api/enterprise/communications/templates/${encodeURIComponent(tpl.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ isActive: !tpl.isActive }),
    });
    await loadData();
  };

  const handleBulkSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingBulk(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/communications/bulk-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          channel: bulkChannel,
          templateKey: bulkTemplateKey,
          targetRole: bulkRole,
          messageGroup: bulkGroup,
        }),
      });
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? bi('Siaran massal dijadwalkan.', 'Bulk dispatch queued.'),
      });
      await loadData();
    } finally {
      setSendingBulk(false);
    }
  };

  const tabs: { id: CommTab; label: string }[] = [
    { id: 'overview', label: bi('Ringkasan', 'Overview') },
    { id: 'email', label: bi('Pengaturan Email', 'Email Settings') },
    { id: 'whatsapp', label: bi('Pengaturan WhatsApp', 'WhatsApp Settings') },
    { id: 'cloudinary', label: bi('Media Cloudinary', 'Cloudinary Media') },
    { id: 'templates', label: bi('Template Pesan', 'Templates') },
    { id: 'logs', label: bi('Log Pengiriman', 'Delivery Logs') },
    { id: 'failed', label: bi('Pesan Gagal', 'Failed Messages') },
    { id: 'queue', label: bi('Antrean & Retry', 'Retry Queue') },
    { id: 'consents', label: bi('Opt-In & Siaran', 'Consents & Bulk') },
    { id: 'health', label: bi('Kesehatan Integrasi', 'Integration Health') },
  ];

  return (
    <div className="space-y-6">
      <Card padding="lg">
        <div className="flex flex-col gap-3 border-b border-[#DCE8D0] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-[#17211B]">
              {bi('Pusat Komunikasi & Integrasi Resmi', 'Communication & Official Integration Center')}
            </h2>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi(
                'Pantau status Email SMTP/Resend, Meta WhatsApp Business Cloud API, penyimpanan media Cloudinary, antrean retry, dan persetujuan opt-in pengguna.',
                'Manage official Email transport, Meta WhatsApp Business Cloud API, Cloudinary media storage, bounded retry queues, and opt-in consents.'
              )}
            </p>
          </div>
          {canManage ? (
            <Button variant="outline" size="sm" onClick={handleProcessQueue} disabled={busyAction}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Proses Antrean Sekarang', 'Process Queue Now')}</span>
            </Button>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-[10px] border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                tab === t.id
                  ? 'border-[#28643B] bg-[#DDF2C5] text-[#28643B]'
                  : 'border-[#DCE8D0] bg-[#FAFFF4] text-[#5A695E] hover:text-[#17211B]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {feedback ? (
          <div
            role="status"
            className={`mt-4 rounded-[12px] border px-4 py-3 text-xs font-medium ${
              feedback.type === 'success'
                ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
                : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
            }`}
          >
            {feedback.message}
          </div>
        ) : null}

        <div className="mt-5">
          {loading ? (
            <LoadingState rows={4} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadData} />
          ) : (
            <>
              {tab === 'overview' && overview ? (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <Card padding="sm">
                      <p className="text-[11px] font-medium text-[#5A695E]">
                        {bi('STATUS EMAIL RESMI', 'OFFICIAL EMAIL')}
                      </p>
                      <div className="mt-2">
                        <StatusBadge
                          tone={INTEGRATION_TONE[overview.emailStatus?.status as IntegrationStatus] ?? 'warning'}
                          label={overview.emailStatus?.status ?? 'NOT_CONFIGURED'}
                        />
                      </div>
                      <p className="mt-1.5 text-[11px] text-[#5A695E]">
                        {overview.emailStatus?.provider?.toUpperCase() || 'NONE'}
                      </p>
                    </Card>

                    <Card padding="sm">
                      <p className="text-[11px] font-medium text-[#5A695E]">
                        {bi('WHATSAPP BUSINESS API', 'WHATSAPP BUSINESS API')}
                      </p>
                      <div className="mt-2">
                        <StatusBadge
                          tone={INTEGRATION_TONE[overview.whatsappStatus?.status as IntegrationStatus] ?? 'warning'}
                          label={overview.whatsappStatus?.status ?? 'NOT_CONFIGURED'}
                        />
                      </div>
                      <p className="mt-1.5 text-[11px] text-[#5A695E]">
                        {overview.consentsSummary?.whatsappOptInUsers ?? 0} {bi('akun opt-in', 'opted-in users')}
                      </p>
                    </Card>

                    <Card padding="sm">
                      <p className="text-[11px] font-medium text-[#5A695E]">
                        {bi('MEDIA CLOUDINARY', 'CLOUDINARY MEDIA')}
                      </p>
                      <div className="mt-2">
                        <StatusBadge
                          tone={INTEGRATION_TONE[overview.cloudinaryStatus?.status as IntegrationStatus] ?? 'warning'}
                          label={overview.cloudinaryStatus?.status ?? 'NOT_CONFIGURED'}
                        />
                      </div>
                      <p className="mt-1.5 text-[11px] text-[#5A695E]">
                        {overview.mediaSummary?.totalAssets ?? 0} {bi('aset tercatat', 'tracked assets')}
                      </p>
                    </Card>

                    <Card padding="sm">
                      <p className="text-[11px] font-medium text-[#5A695E]">
                        {bi('ANTREAN & GAGAL', 'QUEUE & FAILURES')}
                      </p>
                      <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                        {overview.queueSummary?.total ?? 0}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#9F303F]">
                        {overview.queueSummary?.byStatus?.FAILED ?? 0} {bi('gagal kirim', 'failed')} ·{' '}
                        {overview.queueSummary?.byStatus?.QUEUED ?? 0} {bi('menunggu', 'queued')}
                      </p>
                    </Card>
                  </div>

                  {canManage ? (
                    <form
                      onSubmit={handleTestSend}
                      className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
                    >
                      <h3 className="font-display text-sm font-bold text-[#17211B]">
                        {bi('Uji Pengiriman Terkontrol (Menggunakan Provider Asli / Jujur Saat Belum Dikonfigurasi)', 'Controlled Test Dispatch')}
                      </h3>
                      <div className="grid gap-3 sm:grid-cols-4">
                        <select
                          value={testChannel}
                          onChange={(e) => {
                            const ch = e.target.value as 'email' | 'whatsapp';
                            setTestChannel(ch);
                            setTestTemplateKey(ch === 'email' ? 'welcome_member' : 'wa_order_created');
                          }}
                          aria-label={bi('Saluran Uji', 'Test Channel')}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                        >
                          <option value="email">Email (SMTP / Resend)</option>
                          <option value="whatsapp">WhatsApp Business Cloud</option>
                        </select>

                        <select
                          value={testTemplateKey}
                          onChange={(e) => setTestTemplateKey(e.target.value)}
                          aria-label={bi('Template Uji', 'Test Template')}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                        >
                          {templates
                            .filter((t) => t.channel === testChannel)
                            .map((t) => (
                              <option key={t.id} value={t.templateKey}>
                                {t.templateKey} ({t.approvalStatus})
                              </option>
                            ))}
                        </select>

                        <input
                          type="text"
                          value={testRecipient}
                          onChange={(e) => setTestRecipient(e.target.value)}
                          placeholder={
                            testChannel === 'email'
                              ? 'tujuan@domain.com'
                              : '+6281234567890'
                          }
                          aria-label={bi('Tujuan Pengujian', 'Test Recipient')}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                        />

                        <Button type="submit" variant="primary" size="sm" disabled={sendingTest}>
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{sendingTest ? bi('Mengirim...', 'Sending...') : bi('Kirim Uji Coba', 'Send Test')}</span>
                        </Button>
                      </div>
                    </form>
                  ) : null}
                </div>
              ) : null}

              {tab === 'email' && overview ? (
                <div className="space-y-4">
                  <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Mail className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                        <h3 className="font-display text-base font-bold text-[#17211B]">
                          {bi('Konfigurasi Transport Email Server', 'Server Email Transport Status')}
                        </h3>
                      </div>
                      <StatusBadge
                        tone={INTEGRATION_TONE[overview.emailStatus?.status as IntegrationStatus] ?? 'warning'}
                        label={overview.emailStatus?.status ?? 'NOT_CONFIGURED'}
                      />
                    </div>
                    <p className="text-xs text-[#5A695E]">{overview.emailStatus?.message}</p>
                    <p className="text-xs text-[#17211B]">
                      <strong>{bi('Pengirim Aktif:', 'From Address:')}</strong>{' '}
                      {overview.emailStatus?.fromAddress || bi('Belum disetel', 'Not configured')}
                    </p>
                    <p className="text-xs text-[#5A695E]">
                      <strong>{bi('Environment Variables Wajib:', 'Required Server Env Vars:')}</strong>{' '}
                      <span className="font-mono">
                        {(overview.emailStatus?.requiredEnvVars ?? []).join(', ')}
                      </span>
                    </p>
                    <p className="text-[11px] text-[#5A695E]">
                      {bi(
                        'Keamanan: Password SMTP dan kunci API Resend hanya dibaca dari process.env server dan tidak pernah disimpan di database atau dikirim lewat antarmuka admin.',
                        'Security: SMTP passwords and API keys are read strictly from server process.env and never stored in database tables or browser state.'
                      )}
                    </p>
                    {canManage ? (
                      <Button variant="outline" size="sm" onClick={() => handleRecheckHealth('email')} disabled={busyAction}>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Verifikasi Environment Email', 'Re-verify Email Env')}</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {tab === 'whatsapp' && overview ? (
                <div className="space-y-4">
                  <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <MessageSquare className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                        <h3 className="font-display text-base font-bold text-[#17211B]">
                          {bi('Meta WhatsApp Business Cloud API', 'Meta WhatsApp Business Cloud API')}
                        </h3>
                      </div>
                      <StatusBadge
                        tone={INTEGRATION_TONE[overview.whatsappStatus?.status as IntegrationStatus] ?? 'warning'}
                        label={overview.whatsappStatus?.status ?? 'NOT_CONFIGURED'}
                      />
                    </div>
                    <p className="text-xs text-[#5A695E]">{overview.whatsappStatus?.message}</p>
                    <div className="grid gap-2 text-xs sm:grid-cols-2">
                      <p>
                        <strong>Endpoint:</strong>{' '}
                        <span className="font-mono">{overview.whatsappStatus?.apiEndpoint}</span>
                      </p>
                      <p>
                        <strong>Webhook Signature Secret:</strong>{' '}
                        {overview.whatsappStatus?.webhookSecretConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED'}
                      </p>
                      <p>
                        <strong>Webhook Verify Token:</strong>{' '}
                        {overview.whatsappStatus?.webhookVerifyTokenConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED'}
                      </p>
                      <p>
                        <strong>Phone Number ID:</strong>{' '}
                        <span className="font-mono">{overview.whatsappStatus?.phoneNumberId || '-'}</span>
                      </p>
                    </div>
                    <p className="text-[11px] text-[#5A695E]">
                      {bi(
                        'Endpoint Webhook: GET/POST /api/webhooks/whatsapp (verifikasi HMAC-SHA256 x-hub-signature-256 wajib; tidak pernah mengubah pesanan, pembayaran, komisi, atau dompet).',
                        'Webhook Endpoint: GET/POST /api/webhooks/whatsapp (HMAC-SHA256 signature verification required; strictly isolated from financial/order mutations).'
                      )}
                    </p>
                    {canManage ? (
                      <Button variant="outline" size="sm" onClick={() => handleRecheckHealth('whatsapp')} disabled={busyAction}>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Verifikasi Environment WhatsApp', 'Re-verify WhatsApp Env')}</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {tab === 'cloudinary' && overview ? (
                <div className="space-y-4">
                  <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Cloud className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                        <h3 className="font-display text-base font-bold text-[#17211B]">
                          {bi('Cloudinary Media Storage (Gambar, Video & Dokumen)', 'Cloudinary Media Storage (Images, Videos & Files)')}
                        </h3>
                      </div>
                      <StatusBadge
                        tone={INTEGRATION_TONE[overview.cloudinaryStatus?.status as IntegrationStatus] ?? 'warning'}
                        label={overview.cloudinaryStatus?.status ?? 'NOT_CONFIGURED'}
                      />
                    </div>
                    <p className="text-xs text-[#5A695E]">{overview.cloudinaryStatus?.message}</p>
                    <p className="text-xs text-[#17211B]">
                      <strong>Cloud Name:</strong>{' '}
                      <span className="font-mono">{overview.cloudinaryStatus?.cloudName || '-'}</span> ·{' '}
                      <strong>Folder:</strong>{' '}
                      <span className="font-mono">{overview.cloudinaryStatus?.uploadFolder}</span>
                    </p>
                    <p className="text-xs text-[#5A695E]">
                      <strong>{bi('Environment Variables Wajib:', 'Required Env Vars:')}</strong>{' '}
                      <span className="font-mono">
                        {(overview.cloudinaryStatus?.requiredEnvVars ?? []).join(', ')}
                      </span>
                    </p>
                  </div>

                  {mediaAssets.length === 0 ? (
                    <EmptyState
                      title={bi('Belum Ada Aset Media Tercatat', 'No Media Assets Recorded')}
                      description={bi(
                        'Unggah foto profil di Portal Member atau foto/video/dokumen produk di Manajemen Katalog untuk mencatat aset media.',
                        'Upload a profile avatar or product media in Catalog Operations to track assets here.'
                      )}
                    />
                  ) : (
                    <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                      <table className="min-w-full divide-y divide-[#DCE8D0] text-left text-xs">
                        <thead className="bg-[#FAFFF4] text-[#5A695E]">
                          <tr>
                            <th className="px-3 py-2.5 font-semibold">{bi('File / Aset', 'Asset')}</th>
                            <th className="px-3 py-2.5 font-semibold">{bi('Entitas', 'Entity')}</th>
                            <th className="px-3 py-2.5 font-semibold">{bi('Provider', 'Provider')}</th>
                            <th className="px-3 py-2.5 font-semibold">{bi('Ukuran', 'Size')}</th>
                            <th className="px-3 py-2.5 font-semibold">{bi('Waktu', 'Created')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                          {mediaAssets.map((m) => (
                            <tr key={m.id}>
                              <td className="px-3 py-2.5">
                                <a
                                  href={m.secureUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-medium text-[#28643B] hover:underline"
                                >
                                  {m.originalFilename || m.publicId}
                                </a>
                                <p className="font-mono text-[11px] text-[#5A695E]">{m.mimeType}</p>
                              </td>
                              <td className="px-3 py-2.5 uppercase text-[#5A695E]">{m.entityType}</td>
                              <td className="px-3 py-2.5">
                                <StatusBadge
                                  tone={m.storageProvider === 'cloudinary' ? 'success' : 'info'}
                                  label={m.storageProvider}
                                />
                              </td>
                              <td className="px-3 py-2.5 font-mono tabular-nums">
                                {Math.round(Number(m.bytes ?? 0) / 1024)} KB
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] text-[#5A695E]">
                                {String(m.createdAt).slice(0, 16).replace('T', ' ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : null}

              {tab === 'templates' ? (
                <div className="space-y-5">
                  {canManage ? (
                    <form
                      onSubmit={handleCreateTemplate}
                      className="grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2"
                    >
                      <input
                        type="text"
                        value={tplKey}
                        onChange={(e) => setTplKey(e.target.value)}
                        placeholder={bi('Template Key (mis. order_ready)', 'Template Key (e.g. order_ready)')}
                        className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                      />
                      <select
                        value={tplChannel}
                        onChange={(e) => setTplChannel(e.target.value as 'email' | 'whatsapp')}
                        className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                      >
                        <option value="email">Email Template</option>
                        <option value="whatsapp">WhatsApp Meta Template</option>
                      </select>
                      <input
                        type="text"
                        value={tplName}
                        onChange={(e) => setTplName(e.target.value)}
                        placeholder={bi('Nama Template Resmi', 'Official Template Name')}
                        className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                      />
                      {tplChannel === 'email' ? (
                        <input
                          type="text"
                          value={tplSubject}
                          onChange={(e) => setTplSubject(e.target.value)}
                          placeholder={bi('Subjek Email ({{orderNumber}})', 'Email Subject ({{orderNumber}})')}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                        />
                      ) : (
                        <input
                          type="text"
                          value={tplProviderName}
                          onChange={(e) => setTplProviderName(e.target.value)}
                          placeholder={bi('Nama Template Meta Approved', 'Meta Approved Template Name')}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                        />
                      )}
                      <textarea
                        rows={2}
                        value={tplBody}
                        onChange={(e) => setTplBody(e.target.value)}
                        placeholder={bi('Isi pesan dengan placeholder {{fullName}}, {{orderNumber}}...', 'Message body with {{fullName}}, {{orderNumber}}...')}
                        className="sm:col-span-2 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-2.5 text-xs"
                      />
                      <div className="sm:col-span-2 flex justify-end">
                        <Button type="submit" variant="primary" size="sm" disabled={savingTpl}>
                          <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{savingTpl ? bi('Menyimpan...', 'Saving...') : bi('Tambah Template', 'Create Template')}</span>
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  <div className="divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF]">
                    {templates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#28643B]">{tpl.templateKey}</span>
                            <StatusBadge
                              tone={tpl.channel === 'email' ? 'info' : 'success'}
                              label={tpl.channel.toUpperCase()}
                            />
                            <StatusBadge
                              tone={tpl.approvalStatus === 'APPROVED' ? 'success' : 'warning'}
                              label={tpl.approvalStatus}
                            />
                          </div>
                          <p className="text-xs font-semibold text-[#17211B]">{tpl.name}</p>
                          <p className="truncate text-[11px] text-[#5A695E]">{tpl.bodyText}</p>
                        </div>
                        {canManage ? (
                          <Button variant="outline" size="sm" onClick={() => handleToggleTemplate(tpl)}>
                            {tpl.isActive ? bi('Nonaktifkan', 'Disable') : bi('Aktifkan', 'Enable')}
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {(tab === 'queue' || tab === 'failed') ? (
                queueItems.length === 0 ? (
                  <EmptyState
                    title={tab === 'failed' ? bi('Tidak Ada Pesan Gagal', 'No Failed Messages') : bi('Antrean Pengiriman Kosong', 'Delivery Queue Empty')}
                    description={bi(
                      'Pesan Email dan WhatsApp yang dipicu aktivitas bisnis akan tercatat pada antrean ini dengan mekanisme retry.',
                      'Email and WhatsApp messages triggered by business events appear here with retry tracking.'
                    )}
                  />
                ) : (
                  <div className="divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF]">
                    {queueItems.map((job) => (
                      <div key={job.id} className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#17211B]">{job.templateKey}</span>
                            <StatusBadge
                              tone={DELIVERY_TONE[job.status] ?? 'neutral'}
                              label={formatDeliveryStatusLabel(job.status, language)}
                            />
                            <span className="text-[11px] uppercase text-[#5A695E]">{job.channel}</span>
                          </div>
                          <p className="text-xs text-[#5A695E]">
                            {job.recipientName || '-'} · <span className="font-mono">{job.recipientAddress}</span> ·{' '}
                            {bi('Percobaan', 'Attempts')}: {job.attemptCount}/{job.maxRetries}
                          </p>
                          {job.failureReason ? (
                            <p className="text-[11px] font-medium text-[#9F303F]">{job.failureReason}</p>
                          ) : null}
                        </div>
                        {canManage && ['QUEUED', 'FAILED'].includes(job.status) ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busyAction}
                            onClick={() => handleRetryQueueItem(job.id)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Kirim Ulang', 'Retry')}</span>
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )
              ) : null}

              {tab === 'logs' ? (
                deliveryLogs.length === 0 ? (
                  <EmptyState
                    title={bi('Belum Ada Log Pengiriman', 'No Delivery Logs Yet')}
                    description={bi('Log percobaan pengiriman provider SMTP, Resend, dan WhatsApp akan muncul di sini.', 'Provider delivery attempts appear here.')}
                  />
                ) : (
                  <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                    <table className="min-w-full divide-y divide-[#DCE8D0] text-left text-xs">
                      <thead className="bg-[#FAFFF4] text-[#5A695E]">
                        <tr>
                          <th className="px-3 py-2.5 font-semibold">{bi('Saluran / Provider', 'Channel / Provider')}</th>
                          <th className="px-3 py-2.5 font-semibold">{bi('Penerima', 'Recipient')}</th>
                          <th className="px-3 py-2.5 font-semibold">{bi('Status', 'Status')}</th>
                          <th className="px-3 py-2.5 font-semibold">{bi('Keterangan', 'Summary / Error')}</th>
                          <th className="px-3 py-2.5 font-semibold">{bi('Waktu', 'Timestamp')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                        {deliveryLogs.map((log) => (
                          <tr key={log.id}>
                            <td className="px-3 py-2.5">
                              <span className="font-semibold uppercase text-[#17211B]">{log.channel}</span>
                              <p className="font-mono text-[11px] text-[#5A695E]">{log.provider} (#{log.attemptNumber})</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="text-[#17211B]">{log.recipientName || '-'}</p>
                              <p className="font-mono text-[11px] text-[#5A695E]">{log.recipientAddress || '-'}</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <StatusBadge
                                tone={DELIVERY_TONE[log.status] ?? 'neutral'}
                                label={formatDeliveryStatusLabel(log.status, language)}
                              />
                            </td>
                            <td className="px-3 py-2.5 max-w-xs truncate text-[#5A695E]">
                              {log.errorMessage || log.responseSummary || '-'}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-[#5A695E]">
                              {String(log.createdAt).slice(0, 19).replace('T', ' ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : null}

              {tab === 'consents' ? (
                <div className="space-y-5">
                  {canManage ? (
                    <form
                      onSubmit={handleBulkSend}
                      className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
                    >
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                        <h3 className="font-display text-sm font-bold text-[#17211B]">
                          {bi('Siaran Terfilter Persetujuan Opt-In (Anti-Spam)', 'Opt-In Enforced Targeted Dispatch')}
                        </h3>
                      </div>
                      <p className="text-[11px] text-[#5A695E]">
                        {bi(
                          'Sistem otomatis melewati pengguna yang tidak melakukan opt-in atau menonaktifkan saluran terkait.',
                          'Users without explicit opt-in consent or with disabled preferences are automatically skipped.'
                        )}
                      </p>
                      <div className="grid gap-2.5 sm:grid-cols-5">
                        <select
                          value={bulkChannel}
                          onChange={(e) => {
                            const ch = e.target.value as 'email' | 'whatsapp';
                            setBulkChannel(ch);
                            setBulkTemplateKey(ch === 'email' ? 'welcome_member' : 'wa_order_created');
                          }}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                        >
                          <option value="email">Email</option>
                          <option value="whatsapp">WhatsApp</option>
                        </select>
                        <select
                          value={bulkTemplateKey}
                          onChange={(e) => setBulkTemplateKey(e.target.value)}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                        >
                          {templates
                            .filter((t) => t.channel === bulkChannel)
                            .map((t) => (
                              <option key={t.id} value={t.templateKey}>
                                {t.templateKey}
                              </option>
                            ))}
                        </select>
                        <select
                          value={bulkRole}
                          onChange={(e) => setBulkRole(e.target.value)}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                        >
                          <option value="all">{bi('Semua Peran Aktif', 'All Active Roles')}</option>
                          <option value="customer">Customer</option>
                          <option value="reseller">Reseller</option>
                          <option value="dgoinks_hub">DGOINKS Hub</option>
                          <option value="distributor">Distributor</option>
                        </select>
                        <select
                          value={bulkGroup}
                          onChange={(e) => setBulkGroup(e.target.value as 'operational' | 'marketing')}
                          className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                        >
                          <option value="operational">{bi('Pemberitahuan Operasional', 'Operational Notice')}</option>
                          <option value="marketing">{bi('Promosi / Marketing (Wajib Opt-In)', 'Marketing (Strict Opt-In)')}</option>
                        </select>
                        <Button type="submit" variant="primary" size="sm" disabled={sendingBulk}>
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{sendingBulk ? bi('Memproses...', 'Queueing...') : bi('Antrekan Siaran', 'Queue Broadcast')}</span>
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                    <table className="min-w-full divide-y divide-[#DCE8D0] text-left text-xs">
                      <thead className="bg-[#FAFFF4] text-[#5A695E]">
                        <tr>
                          <th className="px-3 py-2.5 font-semibold">{bi('Anggota', 'Member')}</th>
                          <th className="px-3 py-2.5 font-semibold">{bi('Kontak (Masked)', 'Contact (Masked)')}</th>
                          <th className="px-3 py-2.5 font-semibold">WhatsApp Opt-In</th>
                          <th className="px-3 py-2.5 font-semibold">Marketing Opt-In</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                        {consents.map((c) => (
                          <tr key={c.userId}>
                            <td className="px-3 py-2.5">
                              <p className="font-semibold text-[#17211B]">{c.fullName}</p>
                              <p className="font-mono text-[11px] text-[#5A695E]">{c.memberId} · {c.roleCode}</p>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-[#5A695E]">
                              <p>{c.emailMasked}</p>
                              <p>{c.phoneMasked}</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <StatusBadge
                                tone={c.whatsappOptInStatus === 'opted_in' ? 'success' : 'neutral'}
                                label={c.whatsappOptInStatus}
                              />
                            </td>
                            <td className="px-3 py-2.5">
                              <StatusBadge
                                tone={c.marketingEmailOptInStatus === 'opted_in' ? 'success' : 'neutral'}
                                label={c.marketingEmailOptInStatus}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {tab === 'health' && overview ? (
                <div className="grid gap-4 md:grid-cols-3">
                  {(overview.integrations ?? []).map((integ: any) => (
                    <Card key={integ.providerKey} padding="md">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {integ.configured ? (
                            <CheckCircle2 className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 text-[#8F5810]" aria-hidden="true" />
                          )}
                          <p className="font-display text-sm font-bold text-[#17211B]">{integ.providerName}</p>
                        </div>
                        <StatusBadge
                          tone={INTEGRATION_TONE[integ.verificationStatus as IntegrationStatus] ?? 'warning'}
                          label={integ.verificationStatus}
                        />
                      </div>
                      <p className="mt-2 text-xs text-[#5A695E]">
                        {integ.lastError || bi('Integrasi resmi siap digunakan melalui environment server.', 'Official integration ready.')}
                      </p>
                      <div className="mt-3 flex items-center justify-between border-t border-[#DCE8D0] pt-2.5 text-[11px] text-[#5A695E]">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Activity className="h-3 w-3" aria-hidden="true" />
                          {String(integ.lastHealthCheckAt ?? '').slice(0, 16).replace('T', ' ')}
                        </span>
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => handleRecheckHealth(integ.providerKey)}
                            className="inline-flex items-center gap-1 font-semibold text-[#28643B] hover:underline cursor-pointer"
                          >
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            <span>{bi('Cek Ulang', 'Recheck')}</span>
                          </button>
                        ) : null}
                      </div>
                    </Card>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
