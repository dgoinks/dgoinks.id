import {
  BadgeCheck,
  BarChart2,
  Bell,
  Briefcase,
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Handshake,
  HelpCircle,
  History,
  KeyRound,
  LogOut,
  Megaphone,
  QrCode,
  Receipt,
  Share2,
  TrendingUp,
  UserCircle,
  Wallet,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import {
  formatRoleLabel,
  type AppRoute,
  type AuthenticatedUser,
} from '../../../shared/ecosystem';
import { validateChangePasswordInput } from '../../../shared/portal';
import {
  type AffiliateVoMenuKey,
  type WorkspaceMembershipOption,
} from '../../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../../utils/languageContext';
import { apiFetch, setClientSessionToken } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { TextField } from '../../ui/FormFields';
import { EmptyState } from '../../ui/StateViews';
import { StatusBadge } from '../../ui/StatusBadge';
import { DigitalMemberCard } from '../DigitalMemberCard';
import {
  formatRp,
  formatShortDate,
  shareAffiliateLink,
  type AffiliateOverviewData,
} from './types';

interface AffiliatePromoAccountViewProps {
  mode:
    | 'qr_promotion'
    | 'promotional_materials'
    | 'click_statistics'
    | 'profile'
    | 'digital_card'
    | 'help'
    | 'account_hub';
  user: AuthenticatedUser;
  data: AffiliateOverviewData;
  originUrl: string;
  unreadNotifCount: number;
  availableWorkspaces: WorkspaceMembershipOption[];
  activeWorkspaceRole: string;
  primaryWorkspaceRole: string;
  onSwitchWorkspace?: (roleCode: string) => void;
  onSetPrimaryWorkspace?: (roleCode: string) => void;
  onNavigateMenu: (menu: AffiliateVoMenuKey) => void;
  onOpenPortalTab?: (tab: 'kemitraan_saya' | 'orders' | 'wishlist' | 'overview') => void;
  onNavigate?: (route: AppRoute) => void;
  onUserUpdated?: (user: AuthenticatedUser) => void;
  onRefresh?: () => Promise<void>;
  onReopenOnboarding: () => void;
  onShowToast: (msg: string) => void;
  onLogout?: () => Promise<void>;
}

export function AffiliatePromoAccountView({
  mode,
  user,
  data,
  originUrl,
  unreadNotifCount,
  availableWorkspaces,
  activeWorkspaceRole,
  primaryWorkspaceRole,
  onSwitchWorkspace,
  onSetPrimaryWorkspace,
  onNavigateMenu,
  onOpenPortalTab,
  onNavigate,
  onUserUpdated,
  onRefresh,
  onReopenOnboarding,
  onShowToast,
  onLogout,
}: AffiliatePromoAccountViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [selectedQrLinkId, setSelectedQrLinkId] = useState<string>(data.links[0]?.id ?? '');
  const [fallbackQrUrl, setFallbackQrUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Profile form state
  const [fullName, setFullName] = useState(user.fullName);
  const [phoneWhatsapp, setPhoneWhatsapp] = useState(user.phoneWhatsapp ?? '');
  const [preferredCity, setPreferredCity] = useState(user.customerProfile?.preferredCity ?? '');
  const [bio, setBio] = useState(data.profile.bio ?? '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Bank payout & security settings inside Profil Saya
  const [bankName, setBankName] = useState(data.bankProfile?.bankName ?? '');
  const [bankAccountNumber, setBankAccountNumber] = useState(
    data.bankProfile?.bankAccountNumber ?? ''
  );
  const [bankAccountHolder, setBankAccountHolder] = useState(
    data.bankProfile?.bankAccountHolder || user.fullName
  );
  const [bankSaving, setBankSaving] = useState(false);
  const [bankMsg, setBankMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwMsg, setPwMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const primaryStoreLink = useMemo(
    () => data.links.find((l) => l.linkType === 'storefront') ?? data.links[0] ?? null,
    [data.links]
  );

  const primaryShareUrl = primaryStoreLink
    ? `${originUrl}${primaryStoreLink.sharePath}`
    : `${originUrl}/#products?ref=${encodeURIComponent(data.profile.affiliateCode)}`;

  const activeQrLink = data.links.find((l) => l.id === selectedQrLinkId) ?? primaryStoreLink;
  const activeQrShareUrl = activeQrLink ? `${originUrl}${activeQrLink.sharePath}` : primaryShareUrl;

  useEffect(() => {
    if (mode !== 'qr_promotion') return;
    if (activeQrLink?.qrDataUrl) {
      setFallbackQrUrl(activeQrLink.qrDataUrl);
      return;
    }
    QRCode.toDataURL(activeQrShareUrl, { width: 240, margin: 1 })
      .then(setFallbackQrUrl)
      .catch(() => setFallbackQrUrl(null));
  }, [mode, activeQrLink?.qrDataUrl, activeQrShareUrl]);

  useEffect(() => {
    if (data.bankProfile) {
      setBankName((prev) => prev || data.bankProfile?.bankName || '');
      setBankAccountNumber((prev) => prev || data.bankProfile?.bankAccountNumber || '');
      setBankAccountHolder(
        (prev) => prev || data.bankProfile?.bankAccountHolder || user.fullName
      );
    }
  }, [data.bankProfile, user.fullName]);

  const copyWithToast = (key: string, value: string, label: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value).catch(() => undefined);
    }
    setCopiedKey(key);
    onShowToast(bi(`${label} berhasil disalin.`, `${label} copied.`));
    setTimeout(() => setCopiedKey(null), 1800);
  };

  if (mode === 'account_hub') {
    const salesAndOrderMenus: Array<{
      key: AffiliateVoMenuKey;
      label: string;
      rightText?: string;
      Icon: typeof Receipt;
    }> = [
      {
        key: 'referral_orders',
        label: bi('Pesanan Referral', 'Referral Orders'),
        rightText: `${data.orders.length}`,
        Icon: Receipt,
      },
      {
        key: 'my_sales',
        label: bi('Penjualan Saya', 'My Sales'),
        rightText: formatRp(data.profile.totalAttributedSales),
        Icon: TrendingUp,
      },
      {
        key: 'affiliate_wallet',
        label: bi('Dompet Affiliate', 'Affiliate Wallet'),
        rightText: formatRp(data.profile.availableForPayout),
        Icon: Wallet,
      },
      {
        key: 'payout_history',
        label: bi('Riwayat Pencairan', 'Payout History'),
        rightText: `${data.payouts.length}`,
        Icon: History,
      },
    ];

    const promoMenus: Array<{ key: AffiliateVoMenuKey; label: string; Icon: typeof QrCode }> = [
      { key: 'qr_promotion', label: bi('QR Promosi', 'Promotional QR'), Icon: QrCode },
      { key: 'click_statistics', label: bi('Statistik Klik', 'Click Statistics'), Icon: BarChart2 },
      { key: 'promotional_materials', label: bi('Materi Promosi', 'Promotional Materials'), Icon: Megaphone },
    ];

    const accountMenus: Array<{
      key: AffiliateVoMenuKey;
      label: string;
      badge?: number;
      Icon: typeof UserCircle;
    }> = [
      { key: 'profile', label: bi('Profil & Rekening Bank', 'Profile & Bank Payout'), Icon: UserCircle },
      { key: 'digital_card', label: bi('Kartu Anggota Digital', 'Digital Member Card'), Icon: BadgeCheck },
      {
        key: 'notifications',
        label: bi('Notifikasi', 'Notifications'),
        badge: unreadNotifCount,
        Icon: Bell,
      },
      { key: 'help', label: bi('Pusat Bantuan', 'Help Center'), Icon: HelpCircle },
    ];

    return (
      <div className="space-y-4" data-testid="affiliate-vo-account-hub">
        <div className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-[#EAF6E5] font-display text-lg font-bold text-[#174B3D]">
            {user.fullName.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-bold text-[#171A18] truncate">
              {user.fullName}
            </h2>
            <p className="text-xs text-[#68716B] truncate">
              {user.memberId} · <span className="font-mono font-semibold text-[#174B3D]">{data.profile.affiliateCode}</span>
            </p>
          </div>
          <StatusBadge tone="success" label={bi('Aktif', 'Active')} />
        </div>

        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden">
          <p className="px-4 pt-3.5 pb-2 text-[11px] font-bold tracking-wide text-[#68716B]">
            {bi('PENJUALAN, DOMPET & PENCAIRAN', 'SALES, WALLET & PAYOUTS')}
          </p>
          <div className="divide-y divide-[#E7EBE8]">
            {salesAndOrderMenus.map(({ key, label, rightText, Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => onNavigateMenu(key)}
                className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                  <Icon className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                  <span>{label}</span>
                </span>
                <span className="flex items-center gap-2 text-xs font-bold tabular-nums text-[#174B3D]">
                  {rightText}
                  <ChevronRight className="h-4 w-4 text-[#68716B]" />
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden">
          <p className="px-4 pt-3.5 pb-2 text-[11px] font-bold tracking-wide text-[#68716B]">
            {bi('PROMOSI & TRAFIK', 'PROMOTION & TRAFFIC')}
          </p>
          <div className="divide-y divide-[#E7EBE8]">
            {promoMenus.map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => onNavigateMenu(key)}
                className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                  <Icon className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                  <span>{label}</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#68716B]" />
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden">
          <p className="px-4 pt-3.5 pb-2 text-[11px] font-bold tracking-wide text-[#68716B]">
            {bi('AKUN & BANTUAN', 'ACCOUNT & SUPPORT')}
          </p>
          <div className="divide-y divide-[#E7EBE8]">
            {accountMenus.map(({ key, label, badge, Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => onNavigateMenu(key)}
                className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                  <Icon className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                  <span>{label}</span>
                </span>
                <span className="flex items-center gap-2">
                  {badge && badge > 0 ? (
                    <span className="rounded-[8px] bg-[#174B3D] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#8FD85B]">
                      {badge}
                    </span>
                  ) : null}
                  <ChevronRight className="h-4 w-4 text-[#68716B]" />
                </span>
              </button>
            ))}
          </div>
        </section>

        {availableWorkspaces.length > 1 && onSwitchWorkspace ? (
          <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5">
            <p className="text-[11px] font-bold tracking-wide text-[#68716B]">
              {bi('PINDAH WORKSPACE PERAN (1 AKUN)', 'SWITCH WORKSPACE ROLE')}
            </p>
            <div className="flex flex-wrap gap-2">
              {availableWorkspaces.map((ws) => (
                <button
                  key={ws.roleCode}
                  type="button"
                  onClick={() => onSwitchWorkspace(ws.roleCode)}
                  className={`min-h-[38px] rounded-[10px] px-3 text-xs font-semibold cursor-pointer ${
                    activeWorkspaceRole === ws.roleCode
                      ? 'bg-[#174B3D] text-[#FFFFFF]'
                      : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                  }`}
                >
                  {language === 'id' ? ws.labelId : ws.labelEn}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5">
          {onOpenPortalTab ? (
            <button
              type="button"
              onClick={() => onOpenPortalTab('kemitraan_saya')}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#174B3D] cursor-pointer"
            >
              <Handshake className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Kemitraan Saya', 'My Partnerships')}</span>
            </button>
          ) : null}
          {onLogout ? (
            <button
              type="button"
              onClick={() => void onLogout()}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] border border-[#F4CCD1] bg-[#FCEEEF] px-3 text-xs font-semibold text-[#9F303F] cursor-pointer"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Keluar Akun', 'Sign Out')}</span>
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (mode === 'qr_promotion') {
    const qrSrc = activeQrLink?.qrDataUrl || fallbackQrUrl;
    return (
      <div className="space-y-4" data-testid="affiliate-vo-qr">
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-6 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-[#171A18]">
                {bi('QR Promosi Saya', 'My Promotional QR Code')}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Tempel di brosur, kartu nama, meja kasir, atau status WhatsApp untuk mengarahkan pembeli langsung ke tautan affiliate Anda.',
                  'Print on flyers, counter cards, or share in social statuses to drive attributed visits.'
                )}
              </p>
            </div>
            {data.links.length > 1 ? (
              <select
                value={activeQrLink?.id ?? ''}
                onChange={(e) => setSelectedQrLinkId(e.target.value)}
                aria-label={bi('Pilih link QR Code', 'Select QR Code link')}
                className="h-10 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-semibold text-[#171A18]"
              >
                {data.links.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          <div className="mx-auto max-w-sm rounded-[20px] border border-[#CBE7BA] bg-[#EAF6E5] p-6 text-center space-y-3">
            <p className="text-xs font-bold text-[#174B3D]">
              DGOINKS · {user.fullName} ({data.profile.affiliateCode})
            </p>
            {qrSrc ? (
              <img
                src={qrSrc}
                alt={`QR Code ${activeQrLink?.title || data.profile.affiliateCode}`}
                className="mx-auto h-48 w-48 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5"
              />
            ) : (
              <div className="mx-auto flex h-48 w-48 items-center justify-center rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] text-xs text-[#68716B]">
                {bi('Membuat QR...', 'Generating QR...')}
              </div>
            )}
            <p className="text-xs font-semibold text-[#171A18]">
              {activeQrLink?.title || bi('Toko Affiliate Utama', 'Main Storefront')}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {qrSrc ? (
                <a
                  href={qrSrc}
                  download={`dgoinks-qr-${activeQrLink?.linkCode || data.profile.affiliateCode}.png`}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-[#174B3D] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bi('Unduh QR', 'Download QR')}</span>
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => copyWithToast('qr-url', activeQrShareUrl, 'Link QR')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#CBE7BA] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#174B3D] cursor-pointer"
              >
                {copiedKey === 'qr-url' ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{bi('Salin Link', 'Copy Link')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void shareAffiliateLink({
                    title: activeQrLink?.title || 'DGOINKS Affiliate',
                    text: bi('Pindai atau buka tautan produk resmi DGOINKS:', 'Open official DGOINKS store:'),
                    url: activeQrShareUrl,
                    onFallbackCopy: () => onShowToast(bi('Link disalin.', 'Link copied.')),
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-[#8FD85B] px-3.5 py-2 text-xs font-bold text-[#171A18] cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bi('Bagikan', 'Share')}</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (mode === 'promotional_materials') {
    return (
      <div className="space-y-4" data-testid="affiliate-vo-materials">
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-1">
          <h2 className="font-display text-lg font-bold text-[#171A18]">
            {bi('Materi Promosi Resmi', 'Official Promotional Materials')}
          </h2>
          <p className="text-xs text-[#68716B]">
            {bi(
              'Naskah promosi resmi PT AINK JAYA SEJAHTERA siap salin dengan tautan pelacakan pribadi Anda.',
              'Ready-to-share PT AINK JAYA SEJAHTERA promotional copy automatically paired with your link.'
            )}
          </p>
        </section>

        <div className="grid gap-3.5 md:grid-cols-2">
          {data.promotionalMaterials.map((mat) => {
            const fullCopy = `${mat.caption}\n\nLihat katalog resmi DGOINKS di sini: ${primaryShareUrl}`;
            return (
              <article
                key={mat.id}
                className="flex flex-col justify-between rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3"
              >
                <div>
                  <span className="inline-block rounded-[8px] bg-[#EAF6E5] px-2.5 py-1 text-[11px] font-semibold text-[#174B3D]">
                    {mat.channel}
                  </span>
                  <h3 className="mt-2 font-display text-sm font-bold text-[#171A18]">
                    {mat.title}
                  </h3>
                  <p className="mt-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 text-xs leading-relaxed text-[#171A18]">
                    {mat.caption}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => copyWithToast(`mat-${mat.id}`, fullCopy, 'Teks promosi')}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[#174B3D] px-3 text-xs font-semibold text-[#FFFFFF] cursor-pointer"
                  >
                    {copiedKey === `mat-${mat.id}` ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{bi('Salin Teks + Link', 'Copy Copy + Link')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void shareAffiliateLink({
                        title: mat.title,
                        text: mat.caption,
                        url: primaryShareUrl,
                        onFallbackCopy: () => onShowToast(bi('Teks promosi disalin.', 'Promo copied.')),
                      })
                    }
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] bg-[#8FD85B] px-3.5 text-xs font-bold text-[#171A18] cursor-pointer"
                  >
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{bi('Bagikan', 'Share')}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  if (mode === 'click_statistics') {
    return (
      <div className="space-y-4" data-testid="affiliate-vo-stats">
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
          <h2 className="font-display text-lg font-bold text-[#171A18]">
            {bi('Statistik Klik & Konversi', 'Click & Conversion Analytics')}
          </h2>
          {data.links.length === 0 ? (
            <EmptyState
              title={bi('Belum ada tautan promosi', 'No promotion links yet')}
              description={bi(
                'Buat link produk terlebih dahulu untuk melacak rasio klik dan konversi.',
                'Create product links first to track click conversion.'
              )}
            />
          ) : (
            <div className="space-y-2.5">
              {data.links.map((lnk) => {
                const cr =
                  lnk.conversionRatePct ??
                  (lnk.clicksCount > 0 ? Math.round((lnk.ordersCount / lnk.clicksCount) * 1000) / 10 : 0);
                return (
                  <div
                    key={lnk.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#171A18] truncate">{lnk.title}</p>
                      <p className="font-mono text-[11px] text-[#68716B]">{lnk.linkCode}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 tabular-nums">
                      <span className="font-semibold text-[#5B8DEF]">
                        {lnk.clicksCount} {bi('klik', 'clicks')}
                      </span>
                      <span className="font-semibold text-[#57B9B2]">
                        {lnk.ordersCount} {bi('order', 'orders')}
                      </span>
                      <span className="font-semibold text-[#174B3D]">
                        {cr.toFixed(1)}% CR · {formatRp(lnk.attributedSalesAmount)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
          <h3 className="font-display text-base font-bold text-[#171A18]">
            {bi(`Log Klik Terbaru (${data.recentClicks.length})`, `Recent Click Log (${data.recentClicks.length})`)}
          </h3>
          {data.recentClicks.length === 0 ? (
            <p className="text-xs text-[#68716B]">
              {bi('Belum ada klik tautan affiliate yang terekam.', 'No affiliate clicks recorded yet.')}
            </p>
          ) : (
            <div className="divide-y divide-[#E7EBE8] rounded-[14px] border border-[#E7EBE8]">
              {data.recentClicks.slice(0, 20).map((clk) => (
                <div
                  key={clk.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-[#174B3D]">{clk.linkCode}</span>
                    <span className="ml-2 text-[#68716B]">{clk.targetPath}</span>
                  </div>
                  <span className="text-[11px] text-[#68716B] tabular-nums">
                    {formatShortDate(clk.createdAt, language)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  if (mode === 'digital_card') {
    return (
      <div className="space-y-4" data-testid="affiliate-vo-card">
        <div className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#174B3D] mb-3">
            {bi('Kartu Anggota & ID Affiliate Resmi', 'Official Member Card & Affiliate ID')} ·{' '}
            <span className="font-mono">{data.profile.affiliateCode}</span>
          </p>
          <DigitalMemberCard user={user} onNavigate={onNavigate} />
        </div>
      </div>
    );
  }

  if (mode === 'help') {
    return (
      <div className="space-y-4" data-testid="affiliate-vo-help">
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#171A18]">
            {bi('Pusat Bantuan Affiliate Reseller', 'Affiliate Virtual Office Help Center')}
          </h2>
          <p className="text-xs sm:text-sm text-[#68716B] leading-relaxed">
            {bi(
              'Affiliate Reseller DGOINKS mempromosikan produk alami resmi PT AINK JAYA SEJAHTERA tanpa stok, tanpa beli paket stok, dan tanpa sistem MLM. Komisi 5% dari penjualan bersih dibayarkan langsung oleh PT AINK JAYA SEJAHTERA.',
              'DGOINKS Affiliate Resellers promote official PT AINK JAYA SEJAHTERA products with zero inventory and zero MLM. A 5% net commission is paid directly by PT AINK JAYA SEJAHTERA.'
            )}
          </p>

          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-1">
              <p className="font-bold text-[#174B3D]">
                {bi('Bagaimana komisi dihitung?', 'How are commissions calculated?')}
              </p>
              <p className="text-[#68716B]">
                {bi(
                  'Komisi 5% × Nilai penjualan bersih produk memenuhi syarat (di luar ongkos kirim & biaya layanan), berlaku baik untuk pelanggan Member maupun Guest Checkout.',
                  '5% × Net Eligible Product Sales (excluding shipping and fees), valid for both Member and Guest Checkout.'
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-1">
              <p className="font-bold text-[#174B3D]">
                {bi('Kapan komisi bisa dicairkan?', 'When can commissions be withdrawn?')}
              </p>
              <p className="text-[#68716B]">
                {bi(
                  'Komisi berstatus Pending selama proses pemenuhan. Setelah selesai & terverifikasi (Approved), Anda dapat mengajukan pencairan dari Dompet Affiliate minimal Rp10.000.',
                  'Pending commissions transition to Approved upon fulfillment completion and can be withdrawn in Affiliate Wallet (min Rp10,000).'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                onReopenOnboarding();
                onNavigateMenu('overview');
              }}
            >
              {bi('Buka Kembali Panduan 5 Langkah', 'Reopen 5-Step Onboarding')}
            </Button>
            {onNavigate ? (
              <>
                <Button variant="outline" size="sm" onClick={() => onNavigate('faq')}>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bi('Lihat FAQ Lengkap', 'View Full FAQs')}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => onNavigate('contact')}>
                  <span>{bi('Hubungi Tim Bantuan', 'Contact Support')}</span>
                </Button>
              </>
            ) : null}
          </div>
        </section>
      </div>
    );
  }

  // Mode: Profil Saya (Identitas, Rekening Pencairan Bank, Workspace Utama, & Keamanan Kata Sandi)
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileMsg(null);
    try {
      const res = await apiFetch('/api/portal/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName,
          phoneWhatsapp,
          preferredCity,
          notes: bio,
        }),
      });
      const json = await res.json();
      if (res.ok && json.user) {
        onUserUpdated?.(json.user);
        const msg = bi('Profil berhasil disimpan.', 'Profile saved.');
        setProfileMsg({ type: 'success', text: msg });
        onShowToast(msg);
      } else {
        setProfileMsg({
          type: 'error',
          text: json.message ?? bi('Gagal menyimpan profil.', 'Unable to save profile.'),
        });
      }
    } catch {
      setProfileMsg({
        type: 'error',
        text: bi('Gangguan jaringan saat menyimpan profil.', 'Network error saving profile.'),
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSaveBankSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankSaving(true);
    setBankMsg(null);
    try {
      const res = await apiFetch('/api/affiliate/bank-profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          bankName,
          bankAccountNumber,
          bankAccountHolder,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBankMsg({
          type: 'error',
          text: json.message ?? bi('Gagal menyimpan rekening.', 'Failed to save bank info.'),
        });
        return;
      }
      const msg = bi('Rekening pencairan komisi berhasil disimpan.', 'Default payout bank saved.');
      setBankMsg({ type: 'success', text: msg });
      onShowToast(msg);
      await onRefresh?.();
    } catch {
      setBankMsg({
        type: 'error',
        text: bi('Gangguan jaringan saat menyimpan rekening.', 'Network error saving bank info.'),
      });
    } finally {
      setBankSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErrors({});
    setPwMsg(null);
    const check = validateChangePasswordInput({
      currentPassword,
      newPassword,
      confirmNewPassword,
    });
    if (!check.valid) {
      setPwErrors(check.errors as Record<string, string>);
      return;
    }
    setPwSaving(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.errors) setPwErrors(json.errors);
        setPwMsg({
          type: 'error',
          text: json.message ?? bi('Gagal memperbarui kata sandi.', 'Password update failed.'),
        });
        return;
      }
      if (typeof json.sessionToken === 'string') {
        setClientSessionToken(json.sessionToken);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      const msg = bi('Kata sandi akun berhasil diperbarui.', 'Account password updated.');
      setPwMsg({ type: 'success', text: msg });
      onShowToast(msg);
    } catch {
      setPwMsg({
        type: 'error',
        text: bi('Gangguan jaringan saat memperbarui kata sandi.', 'Network error updating password.'),
      });
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="affiliate-vo-profile">
      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7EBE8] pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#171A18]">
              {bi('Profil Saya & Rekening Pencairan', 'My Profile & Bank Payout Account')}
            </h2>
            <p className="text-xs text-[#68716B]">
              Member ID: <span className="font-mono font-bold text-[#174B3D]">{user.memberId}</span>{' '}
              · Affiliate ID:{' '}
              <span className="font-mono font-bold text-[#171A18]">
                {data.profile.affiliateCode}
              </span>
            </p>
          </div>
          <StatusBadge
            tone="success"
            label={formatRoleLabel(user.roleCode, user.roleLabel, language)}
          />
        </div>

        <form onSubmit={handleSaveProfile} className="grid gap-3.5 sm:grid-cols-2">
          <TextField
            id="vo-prof-name"
            label={bi('Nama Lengkap', 'Full Name')}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
          <TextField
            id="vo-prof-wa"
            label={bi('Nomor WhatsApp', 'WhatsApp Number')}
            value={phoneWhatsapp}
            onChange={(e) => setPhoneWhatsapp(e.target.value)}
          />
          <TextField
            id="vo-prof-city"
            label={bi('Kota / Domisili', 'City / Region')}
            value={preferredCity}
            onChange={(e) => setPreferredCity(e.target.value)}
          />
          <TextField
            id="vo-prof-bio"
            label={bi('Catatan Promosi / Bio', 'Promo Bio / Notes')}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />

          {profileMsg ? (
            <div
              className={`sm:col-span-2 rounded-[12px] border px-3.5 py-2.5 text-xs ${
                profileMsg.type === 'success'
                  ? 'border-[#CBE7BA] bg-[#EAF6E5] text-[#174B3D]'
                  : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
              }`}
            >
              {profileMsg.text}
            </div>
          ) : null}

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" disabled={profileSaving}>
              {profileSaving
                ? bi('Menyimpan...', 'Saving...')
                : bi('Simpan Perubahan Profil', 'Save Profile')}
            </Button>
          </div>
        </form>
      </section>

      {availableWorkspaces.length > 1 && onSetPrimaryWorkspace ? (
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <h3 className="font-display text-base font-bold text-[#171A18]">
              {bi('Workspace Utama Setelah Login', 'Default Workspace After Sign-In')}
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {availableWorkspaces.map((ws) => (
              <button
                key={ws.roleCode}
                type="button"
                onClick={() => {
                  onSetPrimaryWorkspace(ws.roleCode);
                  onShowToast(
                    bi(
                      `Workspace utama diatur ke ${ws.labelId}.`,
                      `Primary workspace set to ${ws.labelEn}.`
                    )
                  );
                }}
                className={`min-h-[38px] rounded-[10px] px-3 text-xs font-semibold cursor-pointer ${
                  primaryWorkspaceRole === ws.roleCode
                    ? 'bg-[#174B3D] text-[#FFFFFF]'
                    : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                }`}
              >
                {language === 'id' ? ws.labelId : ws.labelEn}
                {primaryWorkspaceRole === ws.roleCode ? ` (${bi('Utama', 'Default')})` : ''}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {bi('Rekening Pencairan Komisi', 'Default Payout Bank Account')}
              </h3>
            </div>
            <span
              className={`rounded-[8px] border px-2 py-0.5 text-[10px] font-bold ${
                data.bankProfile?.verificationStatus === 'VERIFIED'
                  ? 'border-[#CBE7BA] bg-[#EAF6E5] text-[#174B3D]'
                  : data.bankProfile?.verificationStatus === 'REJECTED'
                    ? 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                    : data.bankProfile?.verificationStatus === 'PENDING'
                      ? 'border-[#F0AD55]/40 bg-[#FEF7EC] text-[#8F5810]'
                      : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]'
              }`}
            >
              {data.bankProfile?.verificationStatus === 'VERIFIED'
                ? bi('TERVERIFIKASI', 'VERIFIED')
                : data.bankProfile?.verificationStatus === 'REJECTED'
                  ? bi('DITOLAK', 'REJECTED')
                  : data.bankProfile?.verificationStatus === 'PENDING'
                    ? bi('MENUNGGU VERIFIKASI', 'PENDING')
                    : bi('BELUM DIATUR', 'UNSET')}
            </span>
          </div>
          {data.bankProfile?.verificationNote ? (
            <p className="text-[11px] text-[#68716B]">{data.bankProfile.verificationNote}</p>
          ) : null}
          <form onSubmit={handleSaveBankSettings} className="space-y-3">
            <TextField
              id="set-bank-name"
              label={bi('Bank / E-Wallet', 'Bank / E-Wallet')}
              placeholder="BCA / Mandiri / BRI / BSI"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
            />
            <TextField
              id="set-bank-acc"
              label={bi('Nomor Rekening', 'Account Number')}
              value={bankAccountNumber}
              onChange={(e) => setBankAccountNumber(e.target.value)}
            />
            <TextField
              id="set-bank-holder"
              label={bi('Nama Pemilik Rekening', 'Account Holder Name')}
              value={bankAccountHolder}
              onChange={(e) => setBankAccountHolder(e.target.value)}
            />
            {bankMsg ? (
              <div
                className={`rounded-[12px] border px-3 py-2 text-xs ${
                  bankMsg.type === 'success'
                    ? 'border-[#CBE7BA] bg-[#EAF6E5] text-[#174B3D]'
                    : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                }`}
              >
                {bankMsg.text}
              </div>
            ) : null}
            <Button type="submit" variant="primary" size="sm" disabled={bankSaving}>
              {bankSaving ? bi('Menyimpan...', 'Saving...') : bi('Simpan Rekening', 'Save Bank Details')}
            </Button>
          </form>
        </section>

        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <h3 className="font-display text-base font-bold text-[#171A18]">
              {bi('Keamanan Kata Sandi', 'Account Password Security')}
            </h3>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <TextField
              id="set-cur-pw"
              type="password"
              label={bi('Kata Sandi Saat Ini', 'Current Password')}
              value={currentPassword}
              error={pwErrors.currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <TextField
              id="set-new-pw"
              type="password"
              label={bi('Kata Sandi Baru', 'New Password')}
              value={newPassword}
              error={pwErrors.newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <TextField
              id="set-conf-pw"
              type="password"
              label={bi('Konfirmasi Kata Sandi Baru', 'Confirm New Password')}
              value={confirmNewPassword}
              error={pwErrors.confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
            />
            {pwMsg ? (
              <div
                className={`rounded-[12px] border px-3 py-2 text-xs ${
                  pwMsg.type === 'success'
                    ? 'border-[#CBE7BA] bg-[#EAF6E5] text-[#174B3D]'
                    : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                }`}
              >
                {pwMsg.text}
              </div>
            ) : null}
            <Button type="submit" variant="outline" size="sm" disabled={pwSaving}>
              {pwSaving
                ? bi('Memperbarui...', 'Updating...')
                : bi('Perbarui Kata Sandi', 'Update Password')}
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
