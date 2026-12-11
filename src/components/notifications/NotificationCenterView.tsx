import {
  Bell,
  Check,
  CheckCheck,
  Clock,
  Mail,
  MessageSquare,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NOTIFICATION_CATEGORIES,
  formatDeliveryStatusLabel,
  formatNotificationCategoryLabel,
  type NotificationCategory,
  type NotificationPreferenceState,
} from '../../shared/communications';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { WebPushConsentCard } from '../pwa/PWAControls';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

type NotifViewTab = 'all' | 'unread' | 'read' | 'settings';

interface NotificationRow {
  id: string;
  recipientUserId: string;
  category: NotificationCategory;
  notificationType: string;
  title: string;
  message: string;
  relatedEntityType: string | null;
  relatedRecordId: string | null;
  channel: string;
  priority: string;
  deliveryStatus: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

interface ConsentHistoryRow {
  id: string;
  channel: string;
  consentType: string;
  status: string;
  source: string;
  recordedAt: string;
}

interface NotificationCenterViewProps {
  onUnreadCountChange?: (count: number) => void;
}

const PRIORITY_TONE: Record<string, 'neutral' | 'info' | 'warning' | 'error'> = {
  low: 'neutral',
  normal: 'info',
  high: 'warning',
  urgent: 'error',
};

export function NotificationCenterView({ onUnreadCountChange }: NotificationCenterViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [subTab, setSubTab] = useState<NotifViewTab>('all');
  const onUnreadCountChangeRef = useRef(onUnreadCountChange);
  onUnreadCountChangeRef.current = onUnreadCountChange;

  // List state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Settings state
  const [prefLoading, setPrefLoading] = useState(false);
  const [prefSaving, setPrefSaving] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPreferenceState>({
    inAppEnabled: true,
    emailEnabled: true,
    whatsappEnabled: false,
    transactionalEnabled: true,
    securityEnabled: true,
    marketingEnabled: false,
  });
  const [whatsappOptInConsent, setWhatsappOptInConsent] = useState(false);
  const [marketingEmailOptInConsent, setMarketingEmailOptInConsent] = useState(false);
  const [contactSummary, setContactSummary] = useState<{
    emailMasked: string;
    phoneMasked: string;
    hasPhone: boolean;
  } | null>(null);
  const [consentsHistory, setConsentsHistory] = useState<ConsentHistoryRow[]>([]);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadNotifications = useCallback(async () => {
    if (subTab === 'settings') return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        status: subTab,
        category: categoryFilter,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const res = await apiFetch(`/api/notifications?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat daftar notifikasi.', 'Unable to load notifications.'));
        return;
      }
      const nextUnread = Number(json.unreadCount ?? 0);
      setItems(Array.isArray(json.items) ? json.items : []);
      setUnreadCount(nextUnread);
      setTotal(Number(json.total ?? 0));
      onUnreadCountChangeRef.current?.(nextUnread);
    } catch {
      setError(bi('Tidak dapat terhubung ke server notifikasi.', 'Unable to connect to notification service.'));
    } finally {
      setLoading(false);
    }
  }, [subTab, categoryFilter, searchQuery, dateFrom, dateTo, page, bi]);

  const loadSettings = useCallback(async () => {
    if (subTab !== 'settings') return;
    setPrefLoading(true);
    try {
      const res = await apiFetch('/api/communication-preferences', {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (res.ok && json.preferences) {
        setPrefs(json.preferences);
        setWhatsappOptInConsent(Boolean(json.whatsappOptInConsent));
        setMarketingEmailOptInConsent(Boolean(json.marketingEmailOptInConsent));
        setContactSummary(json.contactSummary ?? null);
        setConsentsHistory(Array.isArray(json.consentsHistory) ? json.consentsHistory : []);
      }
    } finally {
      setPrefLoading(false);
    }
  }, [subTab]);

  useEffect(() => {
    if (subTab === 'settings') {
      setSettingsFeedback(null);
      loadSettings();
    } else {
      loadNotifications();
    }
  }, [subTab, loadNotifications, loadSettings]);

  const handleMarkReadToggle = async (item: NotificationRow) => {
    setActionBusyId(item.id);
    try {
      const endpoint = item.isRead
        ? `/api/notifications/${encodeURIComponent(item.id)}/unread`
        : `/api/notifications/${encodeURIComponent(item.id)}/read`;
      const res = await apiFetch(endpoint, {
        method: 'PATCH',
        credentials: 'same-origin',
      });
      if (res.ok) {
        await loadNotifications();
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setBulkBusy(true);
    try {
      const res = await apiFetch('/api/notifications/read-all', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        await loadNotifications();
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrefSaving(true);
    setSettingsFeedback(null);
    try {
      const res = await apiFetch('/api/communication-preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          ...prefs,
          whatsappOptInConsent,
          marketingEmailOptInConsent,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSettingsFeedback({
          type: 'error',
          message: json.message ?? bi('Gagal menyimpan preferensi.', 'Unable to save preferences.'),
        });
        return;
      }
      setSettingsFeedback({
        type: 'success',
        message:
          json.message ??
          bi('Preferensi notifikasi & persetujuan komunikasi tersimpan.', 'Notification preferences and consents saved.'),
      });
      await loadSettings();
    } catch {
      setSettingsFeedback({
        type: 'error',
        message: bi('Terjadi gangguan jaringan saat menyimpan preferensi.', 'Network error saving preferences.'),
      });
    } finally {
      setPrefSaving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <Card padding="lg">
        <div className="flex flex-col gap-4 border-b border-[#DCE8D0] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-[#28643B]" aria-hidden="true" />
              <h2 className="font-display text-xl font-bold text-[#17211B]">
                {bi('Pusat Notifikasi Resmi', 'Notification Center')}
              </h2>
              {unreadCount > 0 ? (
                <span
                  data-testid="notif-center-unread-badge"
                  className="inline-flex items-center rounded-full bg-[#28643B] px-2.5 py-0.5 text-xs font-bold tabular-nums text-[#A8D92F]"
                >
                  {unreadCount} {bi('Belum Dibaca', 'Unread')}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi(
                'Pemberitahuan transaksi, kemitraan, inventori, komisi, dompet, dan keamanan akun yang tercatat langsung pada akun Anda.',
                'Account-scoped transactional, partnership, inventory, commission, wallet, and security notifications.'
              )}
            </p>
          </div>
          {subTab !== 'settings' && unreadCount > 0 ? (
            <Button variant="outline" size="sm" onClick={handleMarkAllRead} disabled={bulkBusy}>
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                {bulkBusy
                  ? bi('Memproses...', 'Processing...')
                  : bi('Tandai Semua Sudah Dibaca', 'Mark All as Read')}
              </span>
            </Button>
          ) : null}
        </div>

        {/* Sub-Tabs */}
        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: bi('Semua Notifikasi', 'All Notifications') },
              {
                id: 'unread',
                label:
                  unreadCount > 0
                    ? `${bi('Belum Dibaca', 'Unread')} (${unreadCount})`
                    : bi('Belum Dibaca', 'Unread'),
              },
              { id: 'read', label: bi('Sudah Dibaca', 'Read Notifications') },
              { id: 'settings', label: bi('Pengaturan Notifikasi', 'Notification Settings') },
            ] as { id: NotifViewTab; label: string }[]
          ).map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-[10px] border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-[#28643B] bg-[#DDF2C5] text-[#28643B]'
                    : 'border-[#DCE8D0] bg-[#FAFFF4] text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                {t.id === 'settings' ? <Settings className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Filters (for notification list tabs) */}
        {subTab !== 'settings' ? (
          <div className="mt-4 grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={bi('Cari judul, isi, atau ID catatan...', 'Search title, message, record ID...')}
                aria-label={bi('Cari notifikasi', 'Search notifications')}
                className="h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] pl-9 pr-3 text-xs text-[#17211B] focus:border-[#28643B] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#5A695E]" aria-hidden="true" />
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                aria-label={bi('Filter kategori', 'Category filter')}
                className="h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B] focus:border-[#28643B] focus:outline-none"
              >
                <option value="all">{bi('Semua Kategori', 'All Categories')}</option>
                {NOTIFICATION_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {formatNotificationCategoryLabel(cat, language)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                aria-label={bi('Dari tanggal', 'Date from')}
                className="h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B] focus:border-[#28643B] focus:outline-none"
              />
            </div>

            <div>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                aria-label={bi('Sampai tanggal', 'Date to')}
                className="h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B] focus:border-[#28643B] focus:outline-none"
              />
            </div>
          </div>
        ) : null}

        {/* Content Body */}
        <div className="mt-5">
          {subTab === 'settings' ? (
            prefLoading ? (
              <LoadingState rows={4} />
            ) : (
              <div className="space-y-5">
                <WebPushConsentCard />
                <form onSubmit={handleSaveSettings} className="space-y-5">
                {contactSummary ? (
                  <div className="grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2">
                    <div className="flex items-center gap-2.5 text-xs">
                      <Mail className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                      <div>
                        <p className="font-semibold text-[#17211B]">{bi('Alamat Email Akun', 'Account Email')}</p>
                        <p className="font-mono text-[#5A695E]">{contactSummary.emailMasked}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs">
                      <MessageSquare className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                      <div>
                        <p className="font-semibold text-[#17211B]">{bi('Nomor WhatsApp Terdaftar', 'Registered WhatsApp')}</p>
                        <p className="font-mono text-[#5A695E]">
                          {contactSummary.hasPhone
                            ? contactSummary.phoneMasked
                            : bi('Belum diisi pada profil', 'Not configured in profile')}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-3 rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF] p-4">
                    <h3 className="font-display text-sm font-bold text-[#17211B]">
                      {bi('Saluran Pengiriman Notifikasi', 'Delivery Channels')}
                    </h3>
                    <label className="flex items-start gap-2.5 text-xs text-[#17211B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={prefs.inAppEnabled}
                        onChange={(e) => setPrefs((p) => ({ ...p, inAppEnabled: e.target.checked }))}
                        className="mt-0.5 h-4 w-4 accent-[#28643B]"
                      />
                      <span>
                        <strong className="block">{bi('Notifikasi Dalam Aplikasi (In-App)', 'In-App Notification Center')}</strong>
                        <span className="text-[#5A695E]">
                          {bi('Menampilkan riwayat pembaruan di Pusat Notifikasi Portal.', 'Shows updates inside your Portal Notification Center.')}
                        </span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 text-xs text-[#17211B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={prefs.emailEnabled}
                        onChange={(e) => setPrefs((p) => ({ ...p, emailEnabled: e.target.checked }))}
                        className="mt-0.5 h-4 w-4 accent-[#28643B]"
                      />
                      <span>
                        <strong className="block">{bi('Email Transaksional Resmi', 'Official Transactional Email')}</strong>
                        <span className="text-[#5A695E]">
                          {bi('Konfirmasi pesanan, verifikasi pembayaran, status mitra, komisi, dan settlement.', 'Order confirmations, verified payments, partner status, commissions, and settlements.')}
                        </span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 text-xs text-[#17211B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={prefs.whatsappEnabled}
                        onChange={(e) => setPrefs((p) => ({ ...p, whatsappEnabled: e.target.checked }))}
                        className="mt-0.5 h-4 w-4 accent-[#28643B]"
                      />
                      <span>
                        <strong className="block">{bi('Aktifkan Notifikasi WhatsApp Business', 'Enable WhatsApp Business Alerts')}</strong>
                        <span className="text-[#5A695E]">
                          {bi('Hanya dikirim melalui template resmi Meta jika persetujuan opt-in di bawah aktif.', 'Sent via approved Meta templates only when explicit opt-in consent below is active.')}
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="space-y-3 rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF] p-4">
                    <h3 className="font-display text-sm font-bold text-[#17211B]">
                      {bi('Kategori & Persetujuan Opt-In', 'Categories & Opt-In Consents')}
                    </h3>

                    <label className="flex items-start gap-2.5 text-xs text-[#17211B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={prefs.transactionalEnabled}
                        onChange={(e) =>
                          setPrefs((p) => ({ ...p, transactionalEnabled: e.target.checked }))
                        }
                        className="mt-0.5 h-4 w-4 accent-[#28643B]"
                      />
                      <span>
                        <strong className="block">{bi('Pembaruan Pesanan, Komisi & Dompet', 'Orders, Commissions & Wallet Updates')}</strong>
                        <span className="text-[#5A695E]">
                          {bi('Mencakup pembaruan status pengiriman, retur, komisi, dan pencairan.', 'Covers shipping status, returns, commission decisions, and settlements.')}
                        </span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 text-xs text-[#17211B]">
                      <input
                        type="checkbox"
                        checked={prefs.securityEnabled}
                        onChange={(e) =>
                          setPrefs((p) => ({ ...p, securityEnabled: e.target.checked }))
                        }
                        className="mt-0.5 h-4 w-4 accent-[#28643B]"
                      />
                      <span>
                        <strong className="flex items-center gap-1">
                          <ShieldAlert className="h-3.5 w-3.5 text-[#28643B]" aria-hidden="true" />
                          <span>{bi('Peringatan Keamanan Akun', 'Account Security Alerts')}</span>
                        </strong>
                        <span className="text-[#5A695E]">
                          {bi('Perubahan kata sandi dan percobaan login mencurigakan.', 'Password changes and suspicious login attempts.')}
                        </span>
                      </span>
                    </label>

                    <div className="border-t border-[#DCE8D0] pt-3 space-y-2.5">
                      <label className="flex items-start gap-2.5 text-xs text-[#17211B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={whatsappOptInConsent}
                          onChange={(e) => setWhatsappOptInConsent(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[#28643B]"
                        />
                        <span>
                          <strong className="block text-[#28643B]">
                            {bi('Persetujuan Opt-In WhatsApp Resmi', 'Explicit WhatsApp Opt-In Consent')}
                          </strong>
                          <span className="text-[#5A695E]">
                            {bi(
                              'Saya menyetujui menerima pembaruan resmi DGOINKS lewat WhatsApp Business Platform. Balas STOP kapan saja untuk berhenti.',
                              'I consent to receive official DGOINKS updates via WhatsApp Business Platform. Reply STOP anytime to opt out.'
                            )}
                          </span>
                        </span>
                      </label>

                      <label className="flex items-start gap-2.5 text-xs text-[#17211B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={marketingEmailOptInConsent && prefs.marketingEnabled}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setMarketingEmailOptInConsent(next);
                            setPrefs((p) => ({ ...p, marketingEnabled: next }));
                          }}
                          className="mt-0.5 h-4 w-4 accent-[#28643B]"
                        />
                        <span>
                          <strong className="block">{bi('Informasi Produk & Promosi (Opt-In)', 'Product Updates & Promotions (Opt-In)')}</strong>
                          <span className="text-[#5A695E]">
                            {bi('Opsional. Pengumuman rilis produk atau program resmi mitra.', 'Optional official product announcements and partner bulletins.')}
                          </span>
                        </span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  {settingsFeedback ? (
                    <p
                      role={settingsFeedback.type === 'error' ? 'alert' : 'status'}
                      className={`text-xs font-medium ${
                        settingsFeedback.type === 'success' ? 'text-[#28643B]' : 'text-[#9F303F]'
                      }`}
                    >
                      {settingsFeedback.message}
                    </p>
                  ) : (
                    <span />
                  )}
                  <Button type="submit" variant="primary" size="sm" disabled={prefSaving}>
                    {prefSaving
                      ? bi('Menyimpan...', 'Saving...')
                      : bi('Simpan Pengaturan Notifikasi', 'Save Notification Settings')}
                  </Button>
                </div>

                {consentsHistory.length > 0 ? (
                  <div className="border-t border-[#DCE8D0] pt-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#5A695E]">
                      {bi('Riwayat Persetujuan (Consent Audit)', 'Consent Audit Log')}
                    </h4>
                    <div className="mt-2 divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4]">
                      {consentsHistory.slice(0, 6).map((c) => (
                        <div
                          key={c.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <span className="font-medium text-[#17211B]">
                            {c.channel.toUpperCase()} ({c.consentType}) —{' '}
                            <span className={c.status === 'opted_in' ? 'text-[#28643B]' : 'text-[#9F303F]'}>
                              {c.status === 'opted_in' ? 'OPT-IN' : 'OPT-OUT'}
                            </span>
                          </span>
                          <span className="font-mono text-[11px] text-[#5A695E]">
                            {c.source} · {c.recordedAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </form>
              </div>
            )
          ) : loading ? (
            <LoadingState rows={4} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadNotifications} />
          ) : items.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Notifikasi', 'No Notifications Found')}
              description={bi(
                'Notifikasi baru akan muncul di sini saat ada aktivitas akun, pesanan, pembayaran, kemitraan, atau dompet yang tercatat di database.',
                'New notifications will appear here when real account, order, payment, partner, or wallet activity is recorded.'
              )}
            />
          ) : (
            <div className="space-y-3">
              <div className="divide-y divide-[#DCE8D0] rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF]">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between ${
                      item.isRead ? 'bg-[#FFFFFF]' : 'bg-[#FAFFF4]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {!item.isRead ? (
                          <span
                            className="h-2 w-2 rounded-full bg-[#28643B]"
                            aria-label={bi('Belum dibaca', 'Unread')}
                          />
                        ) : null}
                        <p className="text-sm font-bold text-[#17211B]">{item.title}</p>
                        <StatusBadge
                          tone={PRIORITY_TONE[item.priority] ?? 'info'}
                          label={formatNotificationCategoryLabel(item.category, language)}
                        />
                        <span className="rounded bg-[#F1F3F2] px-2 py-0.5 text-[10px] font-semibold text-[#5A695E]">
                          {formatDeliveryStatusLabel(item.deliveryStatus, language)}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#5A695E]">{item.message}</p>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5A695E]">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {item.createdAt.slice(0, 19).replace('T', ' ')}
                        </span>
                        <span className="font-mono">
                          ID: {item.id.slice(0, 8)}
                          {item.relatedRecordId ? ` · Ref: ${item.relatedRecordId.slice(0, 12)}` : ''}
                        </span>
                        <span className="uppercase">{item.channel}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={actionBusyId === item.id}
                        onClick={() => handleMarkReadToggle(item)}
                      >
                        {item.isRead ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Tandai Belum Dibaca', 'Mark Unread')}</span>
                          </>
                        ) : (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Tandai Dibaca', 'Mark Read')}</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              {totalPages > 1 ? (
                <div className="flex items-center justify-between pt-2 text-xs text-[#5A695E]">
                  <span>
                    {bi(`Halaman ${page} dari ${totalPages} (${total} notifikasi)`, `Page ${page} of ${totalPages} (${total} items)`)}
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
