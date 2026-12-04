import {
  Building2,
  ClipboardCheck,
  Clock3,
  Package,
  ShoppingBag,
  Store,
  Users,
} from 'lucide-react';
import {
  formatPartnerTierLabel,
  formatRoleLabel,
  type AppRoute,
  type AuthenticatedUser,
  type InventoryStockRecord,
  type PartnerApplicationRecord,
  type ProductRecord,
} from '../../shared/ecosystem';
import {
  formatReviewStatusLabel,
  resolveActivePartnerDashboardKind,
} from '../../shared/portal';
import type { WorkspaceMembershipOption } from '../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../utils/languageContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';
import { AffiliateResellerWorkspace } from './AffiliateResellerWorkspace';
import { DgoinksHubWorkspace } from './DgoinksHubWorkspace';
import { SupplierWorkspace } from './SupplierWorkspace';

interface RoleDashboardsProps {
  user: AuthenticatedUser;
  activeWorkspaceRole?: string;
  primaryWorkspaceRole?: string;
  availableWorkspaces?: WorkspaceMembershipOption[];
  products?: ProductRecord[];
  unreadNotifCount?: number;
  applications: PartnerApplicationRecord[];
  partnerInventory: InventoryStockRecord[];
  onNavigate: (route: AppRoute) => void;
  onUserUpdated?: (user: AuthenticatedUser) => void;
  onPublicDataChanged?: () => Promise<void>;
  onSwitchWorkspace?: (workspaceRole: string) => void;
  onSetPrimaryWorkspace?: (workspaceRole: string) => void;
  onSwitchPortalTab: (
    tab:
      | 'overview'
      | 'orders'
      | 'wishlist'
      | 'partner_directory'
      | 'fulfillment'
      | 'kemitraan_saya'
      | 'notifications'
  ) => void;
  onLogout?: () => Promise<void>;
}

export function RoleDashboardView({
  user,
  activeWorkspaceRole,
  primaryWorkspaceRole,
  availableWorkspaces = [],
  products = [],
  unreadNotifCount = 0,
  applications,
  partnerInventory,
  onNavigate,
  onUserUpdated,
  onPublicDataChanged,
  onSwitchWorkspace,
  onSetPrimaryWorkspace,
  onSwitchPortalTab,
  onLogout,
}: RoleDashboardsProps) {
  const { language, bi } = useLocalizedCopy();

  const resolvedKind = activeWorkspaceRole
    ? activeWorkspaceRole
    : resolveActivePartnerDashboardKind(user.roleCode, user.partnerProfile?.verificationStatus);

  const latestApp = applications[0] ?? null;

  if (resolvedKind === 'reseller') {
    return (
      <AffiliateResellerWorkspace
        user={user}
        products={products}
        unreadNotifCount={unreadNotifCount}
        availableWorkspaces={availableWorkspaces}
        activeWorkspaceRole={resolvedKind}
        primaryWorkspaceRole={primaryWorkspaceRole ?? resolvedKind}
        onSwitchWorkspace={onSwitchWorkspace}
        onSetPrimaryWorkspace={onSetPrimaryWorkspace}
        onOpenNotificationsTab={() => onSwitchPortalTab('notifications')}
        onOpenPortalTab={(tab) => onSwitchPortalTab(tab)}
        onNavigate={onNavigate}
        onUserUpdated={onUserUpdated}
        onPublicDataChanged={onPublicDataChanged}
        onLogout={onLogout}
      />
    );
  }

  if (
    resolvedKind === 'dgoinks_hub' ||
    (!activeWorkspaceRole &&
      user.partnerProfile?.partnerTier === 'dgoinks_hub' &&
      ['approved', 'suspended', 'terminated'].includes(
        user.partnerProfile?.verificationStatus ?? ''
      ))
  ) {
    return (
      <DgoinksHubWorkspace
        user={user}
        onNavigate={onNavigate}
        onPublicDataChanged={onPublicDataChanged}
      />
    );
  }

  if (resolvedKind === 'supplier') {
    return <SupplierWorkspace user={user} />;
  }

  const totalPartnerStock = partnerInventory.reduce(
    (sum, item) => sum + item.quantityAvailable,
    0
  );

  if (resolvedKind === 'distributor') {
    const distCode =
      user.partnerTierMemberships?.find((m) => m.partnerTier === 'distributor')?.partnerCode ??
      user.partnerProfile?.partnerCode ??
      '-';
    const distName =
      user.partnerTierMemberships?.find((m) => m.partnerTier === 'distributor')?.businessName ??
      user.partnerProfile?.businessName ??
      user.fullName;
    const distCity =
      user.partnerTierMemberships?.find((m) => m.partnerTier === 'distributor')?.cityProvince ??
      user.partnerProfile?.cityProvince ??
      '-';

    return (
      <div className="space-y-6" data-testid="dashboard-distributor">
        <Card padding="lg" className="border-[#E7EBE8] bg-[#FFFFFF]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#174B3D]">
                {bi('Virtual Office Distributor Regional', 'Regional Distributor Virtual Office')} ·{' '}
                {user.memberId}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#171A18]">{distName}</h2>
              <p className="mt-1 text-xs text-[#68716B]">
                {bi('Kode Distributor:', 'Distributor Code:')}{' '}
                <span className="font-mono font-semibold text-[#5B8DEF]">{distCode}</span>
                {' · '}
                {bi('Cakupan:', 'Coverage:')} {distCity}
              </p>
            </div>
            <StatusBadge tone="info" label={bi('Distributor Aktif', 'Active Distributor')} />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4">
              <p className="text-xs text-[#68716B]">
                {bi('Status Pasokan Regional', 'Regional Supply Status')}
              </p>
              <p className="mt-1 font-display text-lg font-bold text-[#174B3D]">
                {bi('Beroperasi', 'Operational')}
              </p>
              <p className="mt-1 text-xs text-[#68716B]">
                {bi(
                  'Pengisian ulang wilayah & koordinasi pasokan gudang.',
                  'Territory replenishment & warehouse supply coordination.'
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4">
              <p className="text-xs text-[#68716B]">
                {bi('Stok Gudang Regional', 'Regional Warehouse Stock')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#5B8DEF]">
                {totalPartnerStock} {bi('unit', 'units')}
              </p>
              <p className="mt-1 text-xs text-[#68716B]">
                {partnerInventory.length} {bi('SKU terlacak', 'tracked SKUs')}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4">
              <p className="text-xs text-[#68716B]">{bi('Status Direktori', 'Directory Status')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#171A18]">
                {user.partnerProfile?.isPublicListed
                  ? bi('Ditampilkan', 'Listed')
                  : bi('Privat', 'Private')}
              </p>
              <p className="mt-1 text-xs text-[#68716B]">
                {bi('Diatur oleh aturan visibilitas resmi', 'Controlled by approved visibility rules')}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" size="sm" onClick={() => onSwitchPortalTab('fulfillment')}>
              <Package className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Antrean Pemenuhan Regional', 'Regional Fulfillment Queue')}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSwitchPortalTab('partner_directory')}
            >
              <span>{bi('Perbarui Stok Gudang', 'Update Warehouse Stock')}</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (resolvedKind === 'strategic_partner') {
    return (
      <div className="space-y-6" data-testid="dashboard-strategic">
        <Card padding="lg" className="border-[#E7EBE8] bg-[#FFFFFF]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#9566D9]">
                {bi('Ruang Kerja Institusional (Arsip)', 'Institutional Workspace (Legacy)')} ·{' '}
                {user.memberId}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#171A18]">
                {user.partnerProfile?.businessName}
              </h2>
            </div>
            <StatusBadge
              tone="neutral"
              label={bi('Mitra Historis Disetujui', 'Approved Legacy Partner')}
            />
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" size="sm" onClick={() => onSwitchPortalTab('orders')}>
              <Building2 className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Pesanan Institusional', 'Institutional Orders')}</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // Default: Registered Customer Dashboard (with live pending partnership status card when applicable)
  const hasPendingPartnership = Boolean(
    latestApp && !['approved', 'rejected', 'cancelled'].includes(latestApp.reviewStatus)
  );

  return (
    <div className="space-y-5" data-testid="dashboard-customer">
      <Card padding="lg" className="border-[#E7EBE8] bg-[#FFFFFF]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#174B3D]">
              {bi('Dashboard Pelanggan DGOINKS', 'DGOINKS Customer Dashboard')} ·{' '}
              <span className="font-mono tabular-nums">{user.memberId}</span>
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#171A18]">{user.fullName}</h2>
            <p className="mt-1 text-xs text-[#68716B]">
              {bi(
                'Akun pelanggan resmi PT AINK JAYA SEJAHTERA. Anda dapat berbelanja langsung atau mengajukan kemitraan melalui menu Kemitraan Saya.',
                'Official PT AINK JAYA SEJAHTERA customer account. Shop directly or apply for partnerships in My Partnerships.'
              )}
            </p>
          </div>
          <StatusBadge
            tone="success"
            label={formatRoleLabel(user.roleCode, user.roleLabel, language)}
          />
        </div>

        {hasPendingPartnership && latestApp ? (
          <div
            data-testid="customer-pending-application-banner"
            className="mt-5 flex flex-col gap-3 rounded-[14px] border border-[#F0AD55]/45 bg-[#FEF7EC] p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#FFFFFF] text-[#F0AD55] border border-[#F0AD55]/30">
                <Clock3 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-bold text-[#171A18]">
                  {bi(
                    `Pengajuan ${formatPartnerTierLabel(latestApp.partnershipTier, language)} Sedang Diproses`,
                    `${formatPartnerTierLabel(latestApp.partnershipTier, language)} Application In Progress`
                  )}
                </p>
                <p className="mt-0.5 text-xs text-[#68716B]">
                  {bi('Status saat ini:', 'Current status:')}{' '}
                  <span className="font-semibold text-[#8F5810]">
                    {formatReviewStatusLabel(latestApp.reviewStatus, language)}
                  </span>
                  {latestApp.companyOrStoreName ? ` · ${latestApp.companyOrStoreName}` : ''}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSwitchPortalTab('kemitraan_saya')}
            >
              {bi('Lihat Detail Pengajuan', 'View Application Status')}
            </Button>
          </div>
        ) : null}

        <div className="mt-6 grid gap-3.5 sm:grid-cols-3">
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4">
            <p className="text-xs text-[#68716B]">
              {bi('Status Pengajuan Kemitraan', 'Partner Application Status')}
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#171A18]">
              {latestApp
                ? formatReviewStatusLabel(latestApp.reviewStatus, language)
                : bi('Belum Mengajukan', 'Not Applied')}
            </p>
            <p className="mt-1 text-xs text-[#68716B]">
              {latestApp
                ? `${bi('Kategori:', 'Tier:')} ${formatPartnerTierLabel(latestApp.partnershipTier, language)}`
                : bi(
                    'Ajukan Affiliate Reseller, Hub, Distributor, atau Supplier di Kemitraan Saya.',
                    'Apply for Affiliate Reseller, Hub, Distributor, or Supplier in My Partnerships.'
                  )}
            </p>
          </div>
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4">
            <p className="text-xs text-[#68716B]">
              {bi('Referral Member Langsung', 'Direct Member Referrals')}
            </p>
            <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#174B3D]">
              {user.directReferralCount}
            </p>
            <p className="mt-1 text-xs text-[#68716B]">
              {user.referredByMemberId
                ? `${bi('Direferensikan oleh', 'Referred by')} ${user.referredByMemberId}`
                : bi('ID Member resmi Anda aktif', 'Your official Member ID is active')}
            </p>
          </div>
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4">
            <p className="text-xs text-[#68716B]">{bi('Status Akun', 'Account Status')}</p>
            <p className="mt-1 font-display text-lg font-bold text-[#171A18]">
              {user.emailVerified
                ? bi('Email Terverifikasi', 'Email Verified')
                : bi('Akun Member Aktif', 'Active Member Account')}
            </p>
            <p className="mt-1 text-xs text-[#68716B]">
              {user.emailVerified
                ? bi('Email akun telah dikonfirmasi', 'Account email confirmed')
                : bi('Siap belanja & mengajukan kemitraan', 'Ready for shopping & partnership applications')}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-2.5">
          <Button variant="primary" size="sm" onClick={() => onSwitchPortalTab('kemitraan_saya')}>
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Kemitraan Saya', 'My Partnerships')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onNavigate('products')}>
            <Store className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Belanja Produk Alami', 'Shop Natural Products')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onSwitchPortalTab('orders')}>
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Pesanan Saya', 'My Orders')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onSwitchPortalTab('overview')}>
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Kartu Anggota Digital', 'Digital Member Card')}</span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
