import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Download,
  RefreshCw,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalizedCopy } from '../../utils/languageContext';
import {
  getActiveBrowserPushSubscription,
  subscribeCurrentDeviceToWebPush,
  unsubscribeCurrentDeviceFromWebPush,
  useOnlineStatus,
  usePWAInstall,
  useSWUpdate,
} from '../../utils/pwaClient';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';

export function PWAInstallButton({
  variant = 'outline',
  fullWidth = false,
  compact = false,
}: {
  variant?: 'outline' | 'primary' | 'secondary';
  fullWidth?: boolean;
  compact?: boolean;
}) {
  const { bi } = useLocalizedCopy();
  const { isInstalled, guideOpen, setGuideOpen, promptInstall, platform } = usePWAInstall();

  if (isInstalled) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void promptInstall()}
        data-testid="pwa-install-btn"
        aria-label={bi('Pasang Aplikasi DGOINKS', 'Install DGOINKS App')}
        className={`inline-flex items-center justify-center gap-1.5 rounded-[11px] font-semibold transition-colors cursor-pointer ${
          fullWidth ? 'w-full min-h-[42px] px-3.5 text-xs' : compact ? 'h-9 px-2.5 text-xs' : 'h-9 px-3 text-xs'
        } ${
          variant === 'primary'
            ? 'bg-[#174B3D] text-[#FFFFFF] hover:bg-[#10382D]'
            : variant === 'secondary'
              ? 'border border-[#8FD85B] bg-[#EAF6E5] text-[#174B3D] hover:bg-[#DDF2C5]'
              : 'border border-[#DCE8D0] bg-[#FFFFFF] text-[#174B3D] hover:bg-[#EAF6E5]'
        }`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">
          {compact ? bi('Pasang App', 'Install') : bi('Install Aplikasi', 'Install DGOINKS App')}
        </span>
      </button>

      {guideOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-[1px]"
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-install-guide-title"
            >
          <div className="w-full max-w-md rounded-[22px] border border-[#DCE8D0] bg-[#FFFFFF] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="DGOINKS"
                  className="h-11 w-11 rounded-[12px] border border-[#DCE8D0]"
                />
                <div>
                  <h2
                    id="pwa-install-guide-title"
                    className="font-display text-base font-bold text-[#171A18]"
                  >
                    {bi('Pasang Aplikasi DGOINKS', 'Install DGOINKS App')}
                  </h2>
                  <p className="text-xs text-[#68716B]">DGOINKS Natural Goodness · PWA</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label={bi('Tutup panduan instalasi', 'Close installation guide')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7EBE8] text-[#68716B] hover:bg-[#F8FAF8] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs text-[#171A18]">
              {platform.isIos ? (
                <>
                  <p className="font-bold text-[#174B3D]">
                    {bi('Panduan Pemasangan iOS / Safari:', 'iOS / Safari Installation Steps:')}
                  </p>
                  <ol className="list-decimal space-y-1.5 pl-4 text-[#5A695E]">
                    <li>
                      {bi('Ketuk tombol ', 'Tap the ')}
                      <span className="inline-flex items-center gap-1 font-semibold text-[#171A18]">
                        <Share className="h-3.5 w-3.5" aria-hidden="true" />
                        {bi('Bagikan (Share)', 'Share')}
                      </span>{' '}
                      {bi('di bilah bawah Safari.', 'button in Safari.')}
                    </li>
                    <li>
                      {bi(
                        'Gulir lalu pilih "Tambahkan ke Layar Utama" (Add to Home Screen).',
                        'Scroll down and choose "Add to Home Screen".'
                      )}
                    </li>
                    <li>
                      {bi('Ketuk "Tambah" untuk membuka DGOINKS seperti aplikasi native.', 'Tap "Add" to launch DGOINKS like a native app.')}
                    </li>
                  </ol>
                </>
              ) : (
                <>
                  <p className="font-bold text-[#174B3D]">
                    {bi(
                      'Panduan Pemasangan Android Chrome / Browser Desktop:',
                      'Android Chrome / Desktop Browser Steps:'
                    )}
                  </p>
                  <ol className="list-decimal space-y-1.5 pl-4 text-[#5A695E]">
                    <li>
                      {bi(
                        'Buka menu browser (ikon ⋮ atau ⋯ di pojok kanan atas) atau ikon pasang di address bar.',
                        'Open the browser menu (⋮ or ⋯ icon) or install icon in the address bar.'
                      )}
                    </li>
                    <li>
                      {bi(
                        'Pilih "Tambahkan ke layar utama" atau "Install Aplikasi DGOINKS".',
                        'Select "Add to Home screen" or "Install DGOINKS".'
                      )}
                    </li>
                    <li>
                      {bi(
                        'Gunakan satu akun yang sama untuk seluruh peran (Member, Affiliate Reseller, Hub, atau Admin).',
                        'Use your single DGOINKS account across all roles (Member, Affiliate Reseller, Hub, or Admin).'
                      )}
                    </li>
                  </ol>
                </>
              )}
            </div>

            <div className="mt-4 flex justify-end">
              <Button variant="primary" size="sm" onClick={() => setGuideOpen(false)}>
                {bi('Mengerti', 'Got It')}
              </Button>
            </div>
          </div>
        </div>,
            document.body
          )
        : null}
    </>
  );
}

export function PWAStatusAndUpdateBanners({
  lastSyncedAt,
  onRetryConnection,
  transactionBusy = false,
}: {
  lastSyncedAt?: string | null;
  onRetryConnection?: () => void;
  transactionBusy?: boolean;
}) {
  const { bi } = useLocalizedCopy();
  const isOnline = useOnlineStatus();
  const { needRefresh, updating, applyUpdate, dismissUpdate } = useSWUpdate();

  const formattedSync = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="no-print">
      {!isOnline ? (
        <div
          role="status"
          data-testid="pwa-offline-banner"
          className="border-b border-[#E7CFA2] bg-[#FDF4D9] px-3.5 py-2 text-xs text-[#6B4A08]"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="h-4 w-4 shrink-0 text-[#8F5810]" aria-hidden="true" />
              <span className="leading-snug">
                <strong>{bi('Anda sedang offline.', 'You are offline.')}</strong>{' '}
                {bi(
                  'Katalog produk publik tetap dapat dilihat, namun transaksi POS, checkout, dan verifikasi bayar memerlukan internet.',
                  'Public catalog remains viewable, while POS, checkout, and payment verification require internet.'
                )}
                {formattedSync ? (
                  <span className="ml-1 font-mono text-[11px]">
                    ({bi('Sinkronisasi terakhir', 'Last synced')}: {formattedSync})
                  </span>
                ) : null}
              </span>
            </div>
            {onRetryConnection ? (
              <button
                type="button"
                onClick={onRetryConnection}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-[8px] border border-[#C69C4D] bg-[#FFFFFF] px-2.5 text-[11px] font-bold text-[#6B4A08] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>{bi('Coba Lagi', 'Retry')}</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {needRefresh && !transactionBusy ? (
        <div
          role="status"
          data-testid="pwa-update-banner"
          className="border-b border-[#B9DBA0] bg-[#174B3D] px-3.5 py-2 text-xs text-[#FFFFFF]"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 shrink-0 text-[#8FD85B]" aria-hidden="true" />
              <span>
                {bi(
                  'Pembaruan aplikasi DGOINKS tersedia. Perbarui kapan saja setelah transaksi Anda selesai.',
                  'A DGOINKS app update is ready. Refresh safely after completing active actions.'
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={updating}
                onClick={() => void applyUpdate()}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[8px] bg-[#8FD85B] px-3 text-[11px] font-bold text-[#174B3D] hover:bg-[#A8D92F] disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${updating ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{updating ? bi('Memperbarui...', 'Updating...') : bi('Perbarui Aplikasi', 'Update App')}</span>
              </button>
              <button
                type="button"
                onClick={dismissUpdate}
                aria-label={bi('Tunda pembaruan', 'Dismiss update')}
                className="rounded p-1 text-white/75 hover:bg-white/10 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function WebPushConsentCard() {
  const { bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [vapidConfigured, setVapidConfigured] = useState(false);
  const [vapidMessage, setVapidMessage] = useState('');
  const [browserSupported, setBrowserSupported] = useState(false);
  const [permissionState, setPermissionState] = useState<string>('default');
  const [hasSubscription, setHasSubscription] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadPushStatus = useCallback(async () => {
    setLoading(true);
    try {
      const supported =
        typeof window !== 'undefined' &&
        'Notification' in window &&
        'serviceWorker' in navigator &&
        'PushManager' in window;
      setBrowserSupported(supported);
      if (supported) {
        setPermissionState(Notification.permission);
      }

      const [cfgRes, subObj] = await Promise.all([
        fetch('/api/pwa/push/config', { cache: 'no-store' }).then((r) => r.json().catch(() => ({}))),
        getActiveBrowserPushSubscription(),
      ]);

      setVapidConfigured(Boolean(cfgRes?.configured));
      setVapidMessage(String(cfgRes?.message || ''));
      setHasSubscription(Boolean(subObj));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPushStatus();
  }, [loadPushStatus]);

  const handleConfirmEnablePush = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const result = await subscribeCurrentDeviceToWebPush();
      setFeedback({
        type: result.ok ? 'success' : 'error',
        message: result.message,
      });
      setConsentModalOpen(false);
      await loadPushStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const result = await unsubscribeCurrentDeviceFromWebPush();
      setFeedback({
        type: result.ok ? 'success' : 'error',
        message: result.message,
      });
      await loadPushStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleTestPush = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/pwa/push/test', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      setFeedback({
        type: res.ok && json.ok ? 'success' : 'error',
        message: json.message || 'Gagal menjalankan uji notifikasi.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="web-push-consent-card"
      className="rounded-[14px] border border-[#DCE8D0] bg-[#F8FAF8] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#EAF6E5] text-[#174B3D]">
            <BellRing className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-[#171A18]">
              {bi('Notifikasi Push Perangkat (PWA Web Push)', 'Device Push Notifications (PWA Web Push)')}
            </h3>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Terima pembaruan pesanan, verifikasi pembayaran Hub, komisi affiliate, dan peringatan keamanan akun saat aplikasi ditutup. Langganan otomatis dicabut saat Anda logout.',
                'Receive order, Hub payment verification, affiliate commission, and account security updates even when minimized. Automatically revoked on sign out.'
              )}
            </p>
          </div>
        </div>

        <span
          className={`shrink-0 rounded-[8px] px-2.5 py-1 text-[11px] font-bold ${
            !vapidConfigured
              ? 'bg-[#FDF4D9] text-[#6B4A08]'
              : hasSubscription
                ? 'bg-[#EAF6E5] text-[#174B3D]'
                : 'bg-[#F1F3F2] text-[#68716B]'
          }`}
        >
          {loading
            ? bi('Memeriksa...', 'Checking...')
            : !vapidConfigured
              ? bi('Server VAPID Belum Dikonfigurasi', 'Server VAPID Not Configured')
              : hasSubscription
                ? bi('Aktif di Perangkat Ini', 'Active on This Device')
                : bi('Belum Diaktifkan', 'Not Enabled')}
        </span>
      </div>

      {!loading && !vapidConfigured ? (
        <div className="rounded-[10px] border border-[#E7CFA2] bg-[#FDF4D9] px-3 py-2 text-xs text-[#6B4A08]">
          {vapidMessage}
        </div>
      ) : null}

      {!loading && vapidConfigured && !browserSupported ? (
        <p className="text-xs text-[#68716B]">
          {bi(
            'Browser Anda saat ini tidak mendukung Service Worker PushManager.',
            'This browser does not support Service Worker PushManager.'
          )}
        </p>
      ) : null}

      {!loading && vapidConfigured && permissionState === 'denied' ? (
        <p className="text-xs text-[#9F303F]">
          {bi(
            'Izin notifikasi pada browser diblokir. Ubah pengaturan situs di browser Anda untuk mengizinkan notifikasi DGOINKS.',
            'Browser notification permission is blocked. Allow notifications in site settings to enable Web Push.'
          )}
        </p>
      ) : null}

      {feedback ? (
        <div
          role="status"
          className={`rounded-[10px] border px-3 py-2 text-xs ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {vapidConfigured && browserSupported && !hasSubscription ? (
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={busy || permissionState === 'denied'}
            onClick={() => setConsentModalOpen(true)}
          >
            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{bi('Aktifkan Notifikasi Perangkat', 'Enable Device Notifications')}</span>
          </Button>
        ) : null}

        {hasSubscription ? (
          <>
            {vapidConfigured ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void handleTestPush()}
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Kirim Uji Notifikasi', 'Send Test Push')}</span>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void handleDisablePush()}
            >
              <BellOff className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
              <span>{bi('Nonaktifkan di Perangkat Ini', 'Disable on This Device')}</span>
            </Button>
          </>
        ) : null}
      </div>

      {/* Clear Explanation Dialog BEFORE triggering Browser Notification.requestPermission() */}
      {consentModalOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="fixed inset-0 z-[120] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
              role="dialog"
              aria-modal="true"
              aria-labelledby="push-consent-dialog-title"
            >
          <div className="w-full max-w-md rounded-[20px] border border-[#DCE8D0] bg-[#FFFFFF] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h4
                id="push-consent-dialog-title"
                className="font-display text-base font-bold text-[#171A18]"
              >
                {bi('Izinkan Notifikasi Penting DGOINKS?', 'Allow Important DGOINKS Notifications?')}
              </h4>
              <button
                type="button"
                onClick={() => setConsentModalOpen(false)}
                className="rounded-full p-1 text-[#68716B] hover:bg-[#F8FAF8] cursor-pointer"
                aria-label={bi('Tutup dialog izin notifikasi', 'Close notification dialog')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs text-[#5A695E]">
              <p className="font-semibold text-[#171A18]">
                {bi('Notifikasi yang akan Anda terima:', 'You will receive alerts for:')}
              </p>
              <ul className="list-disc space-y-1 pl-4">
                <li>{bi('Status pesanan masuk, verifikasi bayar, dan pengiriman Hub', 'Incoming orders, payment verification, and Hub delivery status')}</li>
                <li>{bi('Pembaruan persetujuan komisi, dompet mitra, dan kemitraan', 'Commission approvals, partner wallet payouts, and partnership status')}</li>
                <li>{bi('Peringatan keamanan akun (perubahan kata sandi & login)', 'Account security alerts (password changes & logins)')}</li>
              </ul>
              <p className="pt-1 text-[11px] text-[#68716B]">
                {bi(
                  'Anda dapat mencabut izin kapan saja dari menu Pengaturan Notifikasi, atau otomatis nonaktif saat Logout.',
                  'You can opt out anytime here, and subscriptions are revoked automatically on logout.'
                )}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConsentModalOpen(false)}
              >
                {bi('Nanti Saja', 'Not Now')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() => void handleConfirmEnablePush()}
              >
                {busy ? bi('Mengaktifkan...', 'Enabling...') : bi('Lanjutkan & Izinkan', 'Continue & Allow')}
              </Button>
            </div>
          </div>
        </div>,
            document.body
          )
        : null}
    </div>
  );
}
