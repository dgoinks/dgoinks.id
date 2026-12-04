import {
  Building2,
  ClipboardCheck,
  Package,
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
} from '../../shared/ecosystem';
import {
  formatReviewStatusLabel,
  resolveActivePartnerDashboardKind,
} from '../../shared/portal';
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
  applications: PartnerApplicationRecord[];
  partnerInventory: InventoryStockRecord[];
  onNavigate: (route: AppRoute) => void;
  onUserUpdated?: (user: AuthenticatedUser) => void;
  onPublicDataChanged?: () => Promise<void>;
  onSwitchPortalTab: (
    tab: 'overview' | 'orders' | 'partner_directory' | 'fulfillment' | 'kemitraan_saya' | 'notifications'
  ) => void;
}

export function RoleDashboardView({
  user,
  activeWorkspaceRole,
  applications,
  partnerInventory,
  onNavigate,
  onPublicDataChanged,
  onSwitchPortalTab,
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
        onOpenNotificationsTab={() => onSwitchPortalTab('notifications')}
      />
    );
  }

  if (
    resolvedKind === 'dgoinks_hub' ||
    (!activeWorkspaceRole &&
      user.partnerProfile?.partnerTier === 'dgoinks_hub' &&
      ['approved', 'suspended', 'terminated'].includes(user.partnerProfile?.verificationStatus ?? ''))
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
        <Card padding="lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#2D5AB8]">
                {bi('Ruang Kerja Distributor Regional', 'Regional Distributor Workspace')} · {user.memberId}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
                {distName}
              </h2>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Kode Distributor:', 'Distributor Code:')}{' '}
                <span className="font-mono font-semibold text-[#2D5AB8]">
                  {distCode}
                </span>
                {' · '}
                {bi('Cakupan:', 'Coverage:')} {distCity}
              </p>
            </div>
            <StatusBadge tone="info" label={bi('Distributor Disetujui', 'Approved Distributor')} />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-[14px] border border-[#D4E2FC] bg-[#F4F8FF] p-4">
              <p className="text-xs text-[#2D5AB8]">
                {bi('Status Pasokan Regional', 'Regional Supply Status')}
              </p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {bi('Beroperasi', 'Operational')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi(
                  'Pengisian ulang wilayah & koordinasi pasokan gudang.',
                  'Territory replenishment & warehouse supply coordination.'
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">
                {bi('Stok Gudang Regional', 'Regional Warehouse Stock')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#2D5AB8]">
                {totalPartnerStock} {bi('unit', 'units')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {partnerInventory.length} {bi('SKU terlacak', 'tracked SKUs')}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Status Direktori', 'Directory Status')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {user.partnerProfile?.isPublicListed
                  ? bi('Ditampilkan', 'Listed')
                  : bi('Privat', 'Private')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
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
        <Card padding="lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#5C3A92]">
                {bi('Ruang Kerja Institusional (Arsip)', 'Institutional Workspace (Legacy)')} · {user.memberId}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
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

  // Default: Registered Customer / Member Workspace
  return (
    <div className="space-y-6" data-testid="dashboard-customer">
      <Card padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#28643B]">
              {bi('Ruang Kerja Pelanggan & Member', 'Customer Member Workspace')} · {user.memberId}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
              {user.fullName}
            </h2>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi(
                'Akun dasar terdaftar · Peran kemitraan hanya aktif setelah persetujuan administratif di Kemitraan Saya.',
                'Registered baseline account · Partner roles activate only upon administrative approval in My Partnerships.'
              )}
            </p>
          </div>
          <StatusBadge
            tone="success"
            label={formatRoleLabel(user.roleCode, user.roleLabel, language)}
          />
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
            <p className="text-xs text-[#5A695E]">
              {bi('Status Pengajuan Kemitraan', 'Partner Application Status')}
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
              {latestApp
                ? formatReviewStatusLabel(latestApp.reviewStatus, language)
                : bi('Belum Mengajukan', 'Not Applied')}
            </p>
            <p className="mt-1 text-xs text-[#5A695E]">
              {latestApp
                ? `${bi('Kategori:', 'Tier:')} ${formatPartnerTierLabel(latestApp.partnershipTier, language)}`
                : bi(
                    'Ajukan Affiliate Reseller, Hub, Distributor, atau Supplier di Kemitraan Saya.',
                    'Apply for Affiliate Reseller, Hub, Distributor, or Supplier in My Partnerships.'
                  )}
            </p>
          </div>
          <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
            <p className="text-xs text-[#5A695E]">
              {bi('Referral Member Langsung', 'Direct Member Referrals')}
            </p>
            <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#28643B]">
              {user.directReferralCount}
            </p>
            <p className="mt-1 text-xs text-[#5A695E]">
              {user.referredByMemberId
                ? `${bi('Direferensikan oleh', 'Referred by')} ${user.referredByMemberId}`
                : bi('Bagikan Member ID Anda secara langsung', 'Share your Member ID directly')}
            </p>
          </div>
          <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
            <p className="text-xs text-[#5A695E]">{bi('Status Verifikasi', 'Verification Status')}</p>
            <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
              {user.emailVerified
                ? bi('Email Terverifikasi', 'Email Verified')
                : bi('Menunggu Verifikasi', 'Email Pending')}
            </p>
            <p className="mt-1 text-xs text-[#5A695E]">
              {user.emailVerified
                ? bi('Email akun telah dikonfirmasi', 'Account email confirmed')
                : bi('Menunggu konfigurasi penyedia email', 'Awaiting email-provider setup')}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Button variant="primary" size="sm" onClick={() => onSwitchPortalTab('kemitraan_saya')}>
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Buka Kemitraan Saya', 'Open My Partnerships')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onNavigate('products')}>
            <Store className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Belanja Produk Alami', 'Shop Natural Products')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onSwitchPortalTab('orders')}>
            <span>{bi('Lacak Pesanan Saya', 'Track My Orders')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onSwitchPortalTab('overview')}>
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Lihat Kartu Member Digital', 'View Digital Member Card')}</span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
