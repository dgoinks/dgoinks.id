import { Building2, Package } from 'lucide-react';
import type { WishlistItemRecord } from '../../shared/commerce';
import {
  formatPartnerTierLabel,
  type AddressRecord,
  type AppRoute,
  type AuthenticatedUser,
  type InventoryStockRecord,
  type PartnerApplicationRecord,
  type ProductCategoryRecord,
  type ProductRecord,
  type ProductVariantSummary,
} from '../../shared/ecosystem';
import { resolveActivePartnerDashboardKind } from '../../shared/portal';
import type { WorkspaceMembershipOption } from '../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../utils/languageContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';
import { AffiliateResellerWorkspace } from './AffiliateResellerWorkspace';
import { CustomerMemberWorkspace } from './CustomerMemberWorkspace';
import { DgoinksHubWorkspace } from './DgoinksHubWorkspace';
import { SupplierWorkspace } from './SupplierWorkspace';
import type { CustomerAccountSection } from './member/CustomerAccountHubView';
import type { CustomerMemberTabKey } from './member/CustomerHomeView';

interface RoleDashboardsProps {
  user: AuthenticatedUser;
  activeWorkspaceRole?: string;
  primaryWorkspaceRole?: string;
  availableWorkspaces?: WorkspaceMembershipOption[];
  products?: ProductRecord[];
  categories?: ProductCategoryRecord[];
  addresses?: AddressRecord[];
  wishlistItems?: WishlistItemRecord[];
  wishlistLoading?: boolean;
  cartCount?: number;
  unreadNotifCount?: number;
  applications: PartnerApplicationRecord[];
  partnerInventory: InventoryStockRecord[];
  initialMemberTab?: CustomerMemberTabKey;
  initialMemberAccountSection?: CustomerAccountSection;
  isWishlisted?: (productId: string, variantId?: string | null) => boolean;
  onToggleWishlist?: (product: ProductRecord, variant?: ProductVariantSummary | null) => void;
  onAddToCart?: (product: ProductRecord, qty?: number, variant?: ProductVariantSummary | null) => void;
  onMoveWishlistToCart?: (item: WishlistItemRecord) => Promise<void>;
  onRemoveWishlistItem?: (productId: string, variantId?: string | null) => Promise<void>;
  onOpenProduct?: (productId: string) => void;
  onOpenCart?: () => void;
  onUnreadNotifCountChange?: (count: number) => void;
  onVerifyNavigate?: (verificationToken: string) => void;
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
  categories = [],
  addresses = [],
  wishlistItems = [],
  wishlistLoading = false,
  cartCount = 0,
  unreadNotifCount = 0,
  applications,
  partnerInventory,
  initialMemberTab = 'beranda',
  initialMemberAccountSection = 'menu',
  isWishlisted = () => false,
  onToggleWishlist = () => {},
  onAddToCart = () => {},
  onMoveWishlistToCart = async () => {},
  onRemoveWishlistItem = async () => {},
  onOpenProduct = () => {},
  onOpenCart = () => {},
  onUnreadNotifCountChange,
  onVerifyNavigate,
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

  // Default: Redesigned Mobile-First Customer Member Dashboard
  return (
    <CustomerMemberWorkspace
      user={user}
      products={products}
      categories={categories}
      addresses={addresses}
      applications={applications}
      wishlistItems={wishlistItems}
      wishlistLoading={wishlistLoading}
      cartCount={cartCount}
      unreadNotifCount={unreadNotifCount}
      availableWorkspaces={availableWorkspaces}
      initialTab={initialMemberTab}
      initialAccountSection={initialMemberAccountSection}
      isWishlisted={isWishlisted}
      onToggleWishlist={onToggleWishlist}
      onAddToCart={onAddToCart}
      onMoveWishlistToCart={onMoveWishlistToCart}
      onRemoveWishlistItem={onRemoveWishlistItem}
      onOpenProduct={onOpenProduct}
      onOpenCart={onOpenCart}
      onUnreadNotifCountChange={onUnreadNotifCountChange}
      onSwitchWorkspace={onSwitchWorkspace}
      onUserUpdated={(updated) => onUserUpdated?.(updated)}
      onVerifyNavigate={onVerifyNavigate}
      onNavigate={onNavigate}
      onPublicDataChanged={onPublicDataChanged ?? (async () => {})}
      onLogout={onLogout ?? (async () => {})}
    />
  );
}
