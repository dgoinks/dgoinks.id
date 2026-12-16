import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Briefcase,
  Check,
  Clock3,
  Copy,
  CreditCard,
  Heart,
  MapPin,
  Package,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Truck,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import memberEmptyOrdersBagImg from '../../../assets/images/member_empty_orders_bag_1796409469469.jpg';
import memberWelcomeAccentImg from '../../../assets/images/member_welcome_accent_1796409466972.jpg';
import type { OrderRecord } from '../../../shared/commerce';
import {
  formatPartnerTierLabel,
  type AuthenticatedUser,
  type PartnerApplicationRecord,
  type ProductCategoryRecord,
  type ProductRecord,
  type ProductVariantSummary,
} from '../../../shared/ecosystem';
import { formatReviewStatusLabel } from '../../../shared/portal';
import {
  resolveMemberRoleStatuses,
  type MemberRoleStatusCode,
  type WorkspaceMembershipOption,
} from '../../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../../utils/languageContext';
import { StatusBadge } from '../../ui/StatusBadge';
import { formatRp, formatShortDate } from '../affiliate/types';

export type CustomerMemberTabKey = 'beranda' | 'belanja' | 'pesanan' | 'favorit' | 'akun';

export interface MemberNotificationSnippet {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

interface CustomerHomeViewProps {
  user: AuthenticatedUser;
  products: ProductRecord[];
  categories: ProductCategoryRecord[];
  orders: OrderRecord[];
  ordersLoading: boolean;
  notifications: MemberNotificationSnippet[];
  unreadNotifCount: number;
  cartCount: number;
  applications: PartnerApplicationRecord[];
  availableWorkspaces: WorkspaceMembershipOption[];
  isWishlisted: (productId: string, variantId?: string | null) => boolean;
  onToggleWishlist: (product: ProductRecord, variant?: ProductVariantSummary | null) => void;
  onAddToCart: (product: ProductRecord, qty?: number, variant?: ProductVariantSummary | null) => void;
  onOpenProductDetail: (product: ProductRecord) => void;
  onSwitchTab: (tab: CustomerMemberTabKey) => void;
  onOpenAccountSection: (
    section:
      | 'menu'
      | 'profile'
      | 'digital_card'
      | 'addresses'
      | 'notifications'
      | 'kemitraan_saya'
      | 'affiliate_door'
      | 'hub_door'
      | 'help'
      | 'security'
  ) => void;
  onOpenCart: () => void;
  onSwitchWorkspace?: (roleCode: string) => void;
}

type RecFilter = 'featured' | 'newest' | 'popular' | 'category';

export function CustomerHomeView({
  user,
  products,
  categories,
  orders,
  ordersLoading,
  notifications,
  unreadNotifCount,
  cartCount,
  applications,
  availableWorkspaces,
  isWishlisted,
  onToggleWishlist,
  onAddToCart,
  onOpenProductDetail,
  onSwitchTab,
  onOpenAccountSection,
  onOpenCart,
  onSwitchWorkspace,
}: CustomerHomeViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [copiedId, setCopiedId] = useState(false);
  const [recFilter, setRecFilter] = useState<RecFilter>('featured');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [failedImgIds, setFailedImgIds] = useState<Record<string, boolean>>({});

  const partnerWorkspaces = useMemo(
    () => availableWorkspaces.filter((w) => w.roleCode !== 'customer_member'),
    [availableWorkspaces]
  );

  const latestApp = applications[0] ?? null;
  const hasPendingApplication = Boolean(
    latestApp && !['approved', 'rejected', 'cancelled'].includes(latestApp.reviewStatus)
  );

  const memberRoleStatuses = useMemo(
    () =>
      resolveMemberRoleStatuses({
        accountStatus: user.accountStatus,
        roleCode: user.roleCode,
        secondaryRoles: user.secondaryRoles,
        activePartnerRoles: user.activePartnerRoles,
        partnerTierMemberships: user.partnerTierMemberships,
        applications,
      }),
    [
      user.accountStatus,
      user.roleCode,
      user.secondaryRoles,
      user.activePartnerRoles,
      user.partnerTierMemberships,
      applications,
    ]
  );

  const toneForRoleStatus = (
    code: MemberRoleStatusCode
  ): 'success' | 'warning' | 'error' | 'info' | 'neutral' => {
    if (code === 'aktif' || code === 'disetujui') return 'success';
    if (code === 'perlu_perbaikan' || code === 'menunggu_pembayaran') return 'warning';
    if (code === 'pengajuan_diproses') return 'info';
    if (code === 'ditolak' || code === 'dinonaktifkan') return 'error';
    return 'neutral';
  };

  const orderSummary = useMemo(() => {
    let awaitingPayment = 0;
    let processing = 0;
    let shipped = 0;
    let completed = 0;
    for (const o of orders) {
      const st = (o.orderStatus || '').toLowerCase();
      const paySt = (o.payment?.paymentStatus || '').toLowerCase();
      if (st === 'cancelled' || st === 'returned') continue;
      if (st === 'completed') {
        completed += 1;
      } else if (st === 'shipped') {
        shipped += 1;
      } else if (
        st === 'confirmed' ||
        st === 'processing' ||
        st === 'ready_for_fulfillment' ||
        st === 'paid' ||
        paySt === 'paid'
      ) {
        processing += 1;
      } else {
        awaitingPayment += 1;
      }
    }
    return { awaitingPayment, processing, shipped, completed };
  }, [orders]);

  const productThumbMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const p of products) {
      map.set(p.id, p.imageUrl ?? null);
    }
    return map;
  }, [products]);

  const recommendedProducts = useMemo(() => {
    const active = products.filter((p) => p.status === 'active');
    if (recFilter === 'category' && selectedCategoryId !== 'all') {
      return active.filter((p) => p.categoryId === selectedCategoryId).slice(0, 6);
    }
    if (recFilter === 'featured') {
      const feat = active.filter((p) => p.isFeatured);
      return (feat.length > 0 ? feat : active).slice(0, 6);
    }
    if (recFilter === 'newest') {
      return [...active].reverse().slice(0, 6);
    }
    // popular: in stock first, sorted by stock availability or featured
    return [...active]
      .sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured) || (b.availableStock ?? 0) - (a.availableStock ?? 0))
      .slice(0, 6);
  }, [products, recFilter, selectedCategoryId]);

  const handleCopyMemberId = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(user.memberId).catch(() => undefined);
    }
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  const getMemberOrderStatusMeta = (order: OrderRecord) => {
    const st = (order.orderStatus || '').toLowerCase();
    if (st === 'completed') {
      return { label: bi('Selesai', 'Completed'), tone: 'success' as const };
    }
    if (st === 'shipped') {
      return { label: bi('Dikirim', 'Shipped'), tone: 'info' as const };
    }
    if (st === 'confirmed' || st === 'processing' || st === 'ready_for_fulfillment' || st === 'paid') {
      return { label: bi('Diproses', 'Processing'), tone: 'info' as const };
    }
    if (st === 'cancelled' || st === 'returned') {
      return { label: bi('Dibatalkan', 'Cancelled'), tone: 'error' as const };
    }
    return { label: bi('Menunggu Bayar', 'Awaiting Pay'), tone: 'warning' as const };
  };

  return (
    <div className="space-y-5" data-testid="dashboard-customer">
      {/* 1. Warm Forest Green Welcome Banner */}
      <section className="relative overflow-hidden rounded-[22px] bg-[#174B3D] p-5 sm:p-6 text-[#FFFFFF] shadow-[0_6px_20px_rgba(23,75,61,0.14)]">
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#245E4F] px-2.5 py-1 text-[11px] font-semibold text-[#A8EB9E]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#8FD85B]" aria-hidden="true" />
                <span>{bi('Member Aktif', 'Active Member')}</span>
              </span>
              <span className="rounded-[8px] bg-[#FFFFFF]/10 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-[#FFF9EF]">
                {user.memberId}
              </span>
            </div>

            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#FFFFFF]">
              {bi(`Halo, ${user.fullName}`, `Hello, ${user.fullName}`)}
            </h1>
            <p className="text-xs sm:text-sm text-[#D7E8DF]">
              {bi('Selamat datang di DGOINKS — Natural Goodness untuk kebutuhan harian keluarga Anda.', 'Welcome to DGOINKS — Natural Goodness for your daily family needs.')}
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => onSwitchTab('belanja')}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[11px] bg-[#8FD85B] px-4 py-2 text-xs font-bold text-[#171A18] hover:bg-[#82cc4e] transition-colors cursor-pointer"
              >
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Belanja Sekarang', 'Shop Now')}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAccountSection('digital_card')}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[11px] bg-[#245E4F] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#2E7261] transition-colors cursor-pointer"
              >
                <BadgeCheck className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Kartu Anggota', 'Member Card')}</span>
              </button>
            </div>
          </div>

          <div className="hidden sm:block h-28 w-28 shrink-0 overflow-hidden rounded-[16px] border border-[#2C6C5B] bg-[#FFF9EF]/10">
            <img
              src={memberWelcomeAccentImg}
              alt={bi('Aksen produk alami DGOINKS', 'DGOINKS natural botanicals')}
              className="h-full w-full object-cover opacity-90"
            />
          </div>
        </div>
      </section>

      {/* 2. Kartu Ringkasan Ruang Anggota (Status Keanggotaan, Status Akun, Peran, Informasi Profil) */}
      <section
        data-testid="member-summary-card"
        className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EBE8] pb-3">
          <div>
            <h2 className="font-display text-sm sm:text-base font-bold text-[#174B3D]">
              {bi('Ringkasan Akun & Ruang Anggota DGOINKS', 'DGOINKS Member Account Summary')}
            </h2>
            <p className="text-xs text-[#68716B]">
              {bi(
                'Satu akun dan ID Member untuk belanja, keanggotaan, dan peran kemitraan resmi.',
                'One unified account and Member ID for shopping, membership, and approved partner roles.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenAccountSection('profile')}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-[9px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
          >
            <span>{bi('Kelola Profil', 'Edit Profile')}</span>
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-1">
            <p className="text-[11px] font-semibold text-[#68716B]">
              {bi('Status Keanggotaan', 'Membership Status')}
            </p>
            <p className="font-display text-sm font-bold text-[#174B3D]">
              {bi('Member Resmi DGOINKS', 'Official DGOINKS Member')}
            </p>
            <p className="text-xs text-[#68716B]">
              ID: <span className="font-mono font-bold text-[#171A18]">{user.memberId}</span> ·{' '}
              {bi('Sejak', 'Since')} {user.createdAt.slice(0, 10)}
            </p>
          </div>

          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-1.5">
            <p className="text-[11px] font-semibold text-[#68716B]">
              {bi('Status Akun & Verifikasi', 'Account & Verification')}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge
                tone={user.accountStatus === 'active' ? 'success' : 'error'}
                label={user.accountStatus === 'active' ? bi('Aktif', 'Active') : user.accountStatus}
              />
              <StatusBadge
                tone={user.emailVerified ? 'success' : 'warning'}
                label={
                  user.emailVerified
                    ? bi('Email Terverifikasi', 'Email Verified')
                    : bi('Email Belum Terverifikasi', 'Email Unverified')
                }
              />
              <StatusBadge
                tone={user.phoneVerified ? 'success' : 'warning'}
                label={
                  user.phoneVerified
                    ? bi('WA Terverifikasi', 'WA Verified')
                    : bi('WA Belum Terverifikasi', 'WA Unverified')
                }
              />
            </div>
          </div>

          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-1 sm:col-span-2">
            <p className="text-[11px] font-semibold text-[#68716B]">
              {bi('Informasi Profil Utama', 'Primary Profile Information')}
            </p>
            <div className="grid gap-1 sm:grid-cols-2 text-xs text-[#171A18]">
              <p className="truncate">
                <span className="text-[#68716B]">Email:</span> {user.email}
              </p>
              <p className="truncate">
                <span className="text-[#68716B]">WhatsApp:</span>{' '}
                {user.phoneWhatsapp || bi('Belum diisi', 'Not set')}
              </p>
              <p className="truncate sm:col-span-2">
                <span className="text-[#68716B]">{bi('Domisili:', 'Location:')}</span>{' '}
                {user.userProfile?.city || user.customerProfile?.preferredCity || bi('Belum dilengkapi', 'Incomplete')}
                {user.userProfile?.province ? `, ${user.userProfile.province}` : ''}
              </p>
            </div>
          </div>
        </div>

        {/* Status Peran & Pintu Masuk Kemitraan */}
        <div className="space-y-2 pt-1">
          <p className="text-xs font-bold text-[#171A18]">
            {bi('Peran yang Dimiliki & Pintu Pengajuan Resmi', 'Assigned Roles & Official Doors')}
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {memberRoleStatuses.map((item) => (
              <div
                key={item.roleCode}
                className="flex flex-col justify-between rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 gap-2"
              >
                <div>
                  <p className="text-xs font-bold text-[#171A18]">
                    {language === 'id' ? item.titleId : item.titleEn}
                  </p>
                  <div className="mt-1.5">
                    <StatusBadge
                      tone={toneForRoleStatus(item.statusCode)}
                      label={language === 'id' ? item.statusLabelId : item.statusLabelEn}
                    />
                  </div>
                </div>
                {item.roleCode === 'reseller' || item.roleCode === 'dgoinks_hub' ? (
                  item.canAccessWorkspace && onSwitchWorkspace ? (
                    <button
                      type="button"
                      onClick={() => onSwitchWorkspace(item.roleCode)}
                      className="inline-flex min-h-[32px] items-center justify-center rounded-[8px] bg-[#174B3D] px-2.5 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#123c31] cursor-pointer"
                    >
                      {bi('Buka Ruang Kerja', 'Open Workspace')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenAccountSection(
                          item.roleCode === 'reseller' ? 'affiliate_door' : 'hub_door'
                        )
                      }
                      className="inline-flex min-h-[32px] items-center justify-center rounded-[8px] border border-[#CBE7BA] bg-[#EAF6E5] px-2.5 text-[11px] font-semibold text-[#174B3D] hover:bg-[#DDF2C5] cursor-pointer"
                    >
                      {item.statusCode === 'belum_mengajukan'
                        ? bi('Ajukan Sekarang', 'Apply Now')
                        : bi('Lihat Status', 'View Status')}
                    </button>
                  )
                ) : item.roleCode === 'supplier' ? (
                  <button
                    type="button"
                    onClick={() =>
                      item.canAccessWorkspace && onSwitchWorkspace
                        ? onSwitchWorkspace('supplier')
                        : onOpenAccountSection('kemitraan_saya')
                    }
                    className="inline-flex min-h-[32px] items-center justify-center rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 text-[11px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                  >
                    {item.canAccessWorkspace
                      ? bi('Buka Ruang Kerja', 'Open Workspace')
                      : bi('Lihat Kemitraan', 'View Partnership')}
                  </button>
                ) : (
                  <span className="text-[11px] font-medium text-[#174B3D]">
                    {bi('Ruang Kerja Aktif Saat Ini', 'Current Active Space')}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Conditional Partner Virtual Office Switcher (ONLY if user holds active partner role) */}
      {partnerWorkspaces.length > 0 && onSwitchWorkspace ? (
        <section
          data-testid="member-partner-switcher"
          className="rounded-[18px] border border-[#CBE7BA] bg-[#EAF6E5] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#174B3D] text-[#8FD85B]">
              <Briefcase className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#174B3D]">
                {bi('Pilih Ruang Kerja Kemitraan', 'Switch Active Workspace')}
              </p>
              <p className="mt-0.5 text-xs text-[#335A4E]">
                {bi(
                  'Akun Anda terhubung dengan lebih dari satu peran aktif. Pilih ruang kerja sesuai peran resmi yang disetujui.',
                  'Your account holds multiple approved active roles. Switch workspaces seamlessly.'
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {partnerWorkspaces.map((ws) => (
              <button
                key={ws.roleCode}
                type="button"
                onClick={() => onSwitchWorkspace(ws.roleCode)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-[#174B3D] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#123c31] cursor-pointer"
              >
                <span>
                  {ws.roleCode === 'reseller'
                    ? bi('Masuk ke Virtual Office Reseller', 'Enter Reseller Virtual Office')
                    : language === 'id'
                      ? `Masuk ke ${ws.labelId}`
                      : `Enter ${ws.labelEn}`}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Pending Partnership Banner (when customer submitted application) */}
      {hasPendingApplication && latestApp ? (
        <section
          data-testid="customer-pending-application-banner"
          className="rounded-[16px] border border-[#F0AD55]/45 bg-[#FFF9EF] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#FEF7EC] text-[#F0AD55] border border-[#F0AD55]/30">
              <Clock3 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-bold text-[#171A18]">
                {bi(
                  `Pengajuan ${formatPartnerTierLabel(latestApp.partnershipTier, language)} Diproses`,
                  `${formatPartnerTierLabel(latestApp.partnershipTier, language)} Application In Progress`
                )}
              </p>
              <p className="mt-0.5 text-xs text-[#68716B]">
                {bi('Status:', 'Status:')}{' '}
                <span className="font-semibold text-[#8F5810]">
                  {formatReviewStatusLabel(latestApp.reviewStatus, language)}
                </span>
                {latestApp.companyOrStoreName ? ` · ${latestApp.companyOrStoreName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenAccountSection('kemitraan_saya')}
            className="inline-flex min-h-[38px] items-center gap-1.5 self-start sm:self-auto rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
          >
            <span>{bi('Lihat Detail', 'View Details')}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </section>
      ) : null}

      {/* 3. Digital Member Card Compact Preview + 4 Quick Actions */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Compact Digital Member Card */}
        <section className="lg:col-span-5 rounded-[18px] border border-[#E7EBE8] bg-[#FFF9EF] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold tracking-wider text-[#174B3D] uppercase">
                {bi('Kartu Member Digital', 'Digital Member Card')}
              </p>
              <p className="mt-1 font-display text-base font-bold text-[#171A18] truncate">
                {user.fullName}
              </p>
              <p className="mt-0.5 text-xs text-[#68716B]">
                {bi('Member Resmi PT AINK JAYA SEJAHTERA', 'Official PT AINK JAYA SEJAHTERA Member')}
              </p>
            </div>
            <BadgeCheck className="h-6 w-6 shrink-0 text-[#174B3D]" aria-hidden="true" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2.5">
            <div>
              <p className="text-[10px] font-medium text-[#68716B] uppercase">Member ID</p>
              <p className="font-mono text-sm font-bold tabular-nums text-[#174B3D]">
                {user.memberId}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyMemberId}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 text-[11px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
              >
                {copiedId ? (
                  <>
                    <Check className="h-3 w-3" aria-hidden="true" />
                    <span>{bi('Tersalin', 'Copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>{bi('Salin', 'Copy')}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onOpenAccountSection('digital_card')}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-[8px] bg-[#174B3D] px-2.5 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#123c31] cursor-pointer"
              >
                <span>{bi('QR & Cetak', 'QR & Card')}</span>
              </button>
            </div>
          </div>
        </section>

        {/* 4 Quick Actions */}
        <section
          aria-label={bi('Aksi Cepat Member', 'Member Quick Actions')}
          className="lg:col-span-7 rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex flex-col justify-between"
        >
          <h2 className="font-display text-sm font-bold text-[#174B3D]">
            {bi('Akses Cepat', 'Quick Access')}
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => onSwitchTab('belanja')}
              className="flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 py-3 text-center hover:border-[#174B3D]/35 hover:bg-[#EAF6E5]/50 transition-colors cursor-pointer"
            >
              <ShoppingBag className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#171A18]">
                {bi('Belanja Produk', 'Shop Products')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSwitchTab('pesanan')}
              className="flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 py-3 text-center hover:border-[#174B3D]/35 hover:bg-[#EAF6E5]/50 transition-colors cursor-pointer"
            >
              <Package className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#171A18]">
                {bi('Pesanan Saya', 'My Orders')}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenCart}
              className="relative flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 py-3 text-center hover:border-[#174B3D]/35 hover:bg-[#EAF6E5]/50 transition-colors cursor-pointer"
            >
              <div className="relative">
                <ShoppingCart className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
                {cartCount > 0 ? (
                  <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-[6px] bg-[#174B3D] px-1 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                    {cartCount}
                  </span>
                ) : null}
              </div>
              <span className="text-xs font-semibold text-[#171A18]">
                {bi('Keranjang', 'Cart')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenAccountSection('addresses')}
              className="flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 py-3 text-center hover:border-[#174B3D]/35 hover:bg-[#EAF6E5]/50 transition-colors cursor-pointer"
            >
              <MapPin className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#171A18]">
                {bi('Alamat Saya', 'My Addresses')}
              </span>
            </button>
          </div>
        </section>
      </div>

      {/* 4. Ringkasan Pesanan Saya (4 Tiles from real /api/orders/mine) */}
      <section aria-label={bi('Ringkasan Pesanan Saya', 'My Order Summary')} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base sm:text-lg font-bold text-[#174B3D]">
            {bi('Ringkasan Pesanan Saya', 'My Order Summary')}
          </h2>
          <button
            type="button"
            onClick={() => onSwitchTab('pesanan')}
            className="text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
          >
            {bi('Lihat Semua', 'View All')}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onSwitchTab('pesanan')}
            className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 text-left hover:border-[#174B3D]/35 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <CreditCard className="h-4 w-4 text-[#8F5810]" aria-hidden="true" />
              <span className="rounded-[6px] bg-[#FEF7EC] px-2 py-0.5 text-[10px] font-semibold text-[#8F5810]">
                {bi('Bayar', 'Pay')}
              </span>
            </div>
            <p className="mt-2.5 font-display text-2xl font-bold tabular-nums text-[#171A18]">
              {ordersLoading ? '—' : orderSummary.awaitingPayment}
            </p>
            <p className="mt-1 text-xs text-[#68716B]">
              {bi('Menunggu Pembayaran', 'Awaiting Payment')}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('pesanan')}
            className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 text-left hover:border-[#174B3D]/35 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <Package className="h-4 w-4 text-[#2D5AB8]" aria-hidden="true" />
              <span className="rounded-[6px] bg-[#EEF4FF] px-2 py-0.5 text-[10px] font-semibold text-[#2D5AB8]">
                {bi('Proses', 'Active')}
              </span>
            </div>
            <p className="mt-2.5 font-display text-2xl font-bold tabular-nums text-[#171A18]">
              {ordersLoading ? '—' : orderSummary.processing}
            </p>
            <p className="mt-1 text-xs text-[#68716B]">{bi('Diproses', 'Processing')}</p>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('pesanan')}
            className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 text-left hover:border-[#174B3D]/35 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <Truck className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span className="rounded-[6px] bg-[#EAF6E5] px-2 py-0.5 text-[10px] font-semibold text-[#174B3D]">
                {bi('Kurir', 'Transit')}
              </span>
            </div>
            <p className="mt-2.5 font-display text-2xl font-bold tabular-nums text-[#171A18]">
              {ordersLoading ? '—' : orderSummary.shipped}
            </p>
            <p className="mt-1 text-xs text-[#68716B]">{bi('Dikirim', 'Shipped')}</p>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('pesanan')}
            className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 text-left hover:border-[#174B3D]/35 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <BadgeCheck className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span className="rounded-[6px] bg-[#EAF6E5] px-2 py-0.5 text-[10px] font-semibold text-[#174B3D]">
                {bi('Selesai', 'Done')}
              </span>
            </div>
            <p className="mt-2.5 font-display text-2xl font-bold tabular-nums text-[#171A18]">
              {ordersLoading ? '—' : orderSummary.completed}
            </p>
            <p className="mt-1 text-xs text-[#68716B]">{bi('Selesai', 'Completed')}</p>
          </button>
        </div>
      </section>

      {/* 5. Rekomendasi Produk DGOINKS */}
      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#171A18]">
              {bi('Rekomendasi Produk Alami', 'Recommended Natural Products')}
            </h2>
            <p className="text-xs text-[#68716B]">
              {bi(
                'Produk fisik resmi PT AINK JAYA SEJAHTERA langsung dari gudang & Hub terdaftar.',
                'Official PT AINK JAYA SEJAHTERA physical products directly from hubs & central warehouse.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSwitchTab('belanja')}
            className="inline-flex min-h-[36px] items-center gap-1 self-start text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
          >
            <span>{bi('Lihat Semua Produk', 'Browse All Products')}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'featured', label: bi('Unggulan', 'Featured') },
              { id: 'newest', label: bi('Terbaru', 'Newest') },
              { id: 'popular', label: bi('Populer', 'Popular') },
              { id: 'category', label: bi('Kategori', 'Category') },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setRecFilter(f.id)}
              className={`min-h-[36px] rounded-[9px] px-3 text-xs font-semibold transition-colors cursor-pointer ${
                recFilter === f.id
                  ? 'bg-[#174B3D] text-[#FFFFFF]'
                  : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B] hover:text-[#171A18]'
              }`}
            >
              {f.label}
            </button>
          ))}

          {recFilter === 'category' && categories.length > 0 ? (
            <select
              aria-label={bi('Pilih kategori produk', 'Select product category')}
              value={selectedCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="h-9 rounded-[9px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 text-xs font-medium text-[#171A18]"
            >
              <option value="all">{bi('Semua Kategori', 'All Categories')}</option>
              {categories
                .filter((c) => c.isActive)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          ) : null}
        </div>

        {recommendedProducts.length === 0 ? (
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-5 text-center text-xs text-[#68716B]">
            {bi('Belum ada produk aktif pada filter ini.', 'No active products match this filter yet.')}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {recommendedProducts.map((product) => {
              const wished = isWishlisted(product.id, null);
              const outOfStock = (product.availableStock ?? 0) <= 0;
              return (
                <article
                  key={product.id}
                  className="flex flex-col justify-between rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] overflow-hidden"
                >
                  <div className="p-3.5 flex gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenProductDetail(product)}
                      className="h-20 w-20 shrink-0 overflow-hidden rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] flex items-center justify-center cursor-pointer"
                    >
                      {product.imageUrl && !failedImgIds[product.id] ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImgIds((prev) => ({ ...prev, [product.id]: true }))
                          }
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Package className="h-6 w-6 text-[#174B3D]/45" aria-hidden="true" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="text-[11px] font-medium text-[#68716B] truncate">
                          {product.categoryName || product.unitLabel || 'DGOINKS'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onToggleWishlist(product, null)}
                          aria-label={bi(
                            wished ? `Hapus ${product.name} dari favorit` : `Simpan ${product.name} ke favorit`,
                            wished ? `Remove ${product.name} from favorites` : `Save ${product.name} to favorites`
                          )}
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] cursor-pointer ${
                            wished
                              ? 'bg-[#FCEEEF] text-[#9F303F]'
                              : 'bg-[#FFFFFF] border border-[#E7EBE8] text-[#68716B] hover:text-[#9F303F]'
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${wished ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenProductDetail(product)}
                        className="mt-0.5 block text-left text-sm font-bold text-[#171A18] hover:text-[#174B3D] line-clamp-2 cursor-pointer"
                      >
                        {product.name}
                      </button>
                      <p className="mt-1 font-display text-sm font-bold tabular-nums text-[#174B3D]">
                        {formatRp(product.priceAmount)}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-[#E7EBE8] bg-[#FFFFFF] px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        outOfStock ? 'text-[#9F303F]' : 'text-[#174B3D]'
                      }`}
                    >
                      {outOfStock
                        ? bi('Stok Habis', 'Out of Stock')
                        : bi(`Stok ${product.availableStock}`, `${product.availableStock} In Stock`)}
                    </span>
                    <button
                      type="button"
                      disabled={outOfStock || !product.priceAmount}
                      onClick={() => onAddToCart(product, 1, null)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] bg-[#8FD85B] px-3 text-xs font-bold text-[#171A18] hover:bg-[#82cc4e] disabled:opacity-50 cursor-pointer"
                    >
                      <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bi('Tambah', 'Add')}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 6. Pesanan Terbaru + Notifikasi Summary Grid */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Recent Orders */}
        <section className="lg:col-span-7 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Pesanan Terbaru', 'Recent Orders')}
            </h2>
            <button
              type="button"
              onClick={() => onSwitchTab('pesanan')}
              className="text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
            >
              {bi('Semua Pesanan', 'All Orders')}
            </button>
          </div>

          {ordersLoading ? (
            <div className="space-y-2.5">
              {[0, 1].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-[12px] bg-[#F8FAF8]" />
              ))}
            </div>
          ) : orders.length === 0 ? (
            <div className="flex flex-col sm:flex-row items-center gap-4 rounded-[16px] border border-[#E7EBE8] bg-[#FFF9EF] p-4">
              <img
                src={memberEmptyOrdersBagImg}
                alt={bi('Belum ada pesanan', 'No orders yet')}
                className="h-20 w-20 shrink-0 rounded-[12px] object-cover border border-[#E7EBE8]"
              />
              <div className="text-center sm:text-left">
                <p className="text-sm font-bold text-[#171A18]">
                  {bi('Belum ada pesanan tercatat', 'No orders placed yet')}
                </p>
                <p className="mt-1 text-xs text-[#68716B]">
                  {bi(
                    'Jelajahi produk herbal, madu, dan kebutuhan alami keluarga untuk transaksi pertama Anda.',
                    'Explore natural herbal and wellness products to place your first order.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => onSwitchTab('belanja')}
                  className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] bg-[#174B3D] px-3.5 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#123c31] cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bi('Mulai Belanja', 'Start Shopping')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {orders.slice(0, 3).map((ord) => {
                const firstItem = ord.items[0];
                const thumb = firstItem ? productThumbMap.get(firstItem.productId) : null;
                const statusMeta = getMemberOrderStatusMeta(ord);
                return (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between gap-3 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] flex items-center justify-center">
                        {thumb && firstItem && !failedImgIds[firstItem.productId] ? (
                          <img
                            src={thumb}
                            alt={firstItem.productNameSnapshot ?? ord.orderNumber}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImgIds((prev) => ({ ...prev, [firstItem.productId]: true }))
                            }
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Package className="h-5 w-5 text-[#174B3D]/55" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#171A18]">
                            {ord.orderNumber}
                          </span>
                          <StatusBadge tone={statusMeta.tone} label={statusMeta.label} />
                        </div>
                        <p className="mt-0.5 text-xs text-[#68716B] truncate">
                          {firstItem
                            ? ord.items.length > 1
                              ? `${firstItem.productNameSnapshot} (+${ord.items.length - 1})`
                              : firstItem.productNameSnapshot
                            : bi('Pesanan DGOINKS', 'DGOINKS Order')}{' '}
                          · {formatShortDate(ord.createdAt, language)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="font-display text-xs sm:text-sm font-bold tabular-nums text-[#174B3D]">
                        {formatRp(ord.totalAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSwitchTab('pesanan')}
                        className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                      >
                        {bi('Detail', 'Details')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Notifications Summary */}
        <section className="lg:col-span-5 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-[#171A18]">
                {bi('Notifikasi Terbaru', 'Notifications')}
              </h2>
              {unreadNotifCount > 0 ? (
                <span className="rounded-[6px] bg-[#174B3D] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                  {unreadNotifCount}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onOpenAccountSection('notifications')}
              className="text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
            >
              {bi('Lihat Semua', 'View All')}
            </button>
          </div>

          {notifications.length === 0 ? (
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 text-xs text-[#68716B]">
              {bi(
                'Pembaruan pesanan, pengiriman, dan status pengajuan kemitraan Anda akan tampil di sini.',
                'Order updates, shipment milestones, and partnership notifications will appear here.'
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {notifications.slice(0, 3).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onOpenAccountSection('notifications')}
                  className={`w-full rounded-[12px] border p-3 text-left transition-colors cursor-pointer ${
                    n.isRead
                      ? 'border-[#E7EBE8] bg-[#F8FAF8]'
                      : 'border-[#CBE7BA] bg-[#EAF6E5]/55'
                  }`}
                >
                  <p className="text-xs font-bold text-[#171A18] line-clamp-1">{n.title}</p>
                  <p className="mt-0.5 text-[11px] text-[#68716B] line-clamp-2">{n.message}</p>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
