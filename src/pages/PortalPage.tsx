import {
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  ClipboardCheck,
  Coins,
  Handshake,
  Heart,
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  Receipt,
  ShieldCheck,
  Truck,
  UserCircle,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { WishlistItemRecord } from '../shared/commerce';
import {
  formatRoleLabel,
  type AddressRecord,
  type AppRoute,
  type AuthenticatedUser,
  type InventoryStockRecord,
  type PartnerApplicationRecord,
  type ProductCategoryRecord,
  type ProductRecord,
  type ProductVariantSummary,
} from '../shared/ecosystem';
import { hasOperationalCapability } from '../shared/operations';
import { isEnterpriseConsoleRole } from '../shared/enterpriseAdmin';
import {
  resolvePostLoginDestination,
  type WorkspaceMembershipOption,
} from '../shared/unifiedPartnership';
import { NotificationCenterView } from '../components/notifications/NotificationCenterView';
import { AdminApplicationsPanel } from '../components/portal/AdminApplicationsPanel';
import { AdminGovernancePanel } from '../components/portal/AdminGovernancePanel';
import { CatalogOperationsPanel } from '../components/portal/CatalogOperationsPanel';
import { FulfillmentOrdersPanel } from '../components/portal/FulfillmentOrdersPanel';
import { KemitraanSayaPanel } from '../components/portal/KemitraanSayaPanel';
import { MemberOrdersPanel } from '../components/portal/MemberOrdersPanel';
import { MemberOverviewPanel } from '../components/portal/MemberOverviewPanel';
import { MemberWishlistPanel } from '../components/portal/MemberWishlistPanel';
import { OperationsDashboardPanel } from '../components/portal/OperationsDashboardPanel';
import { OrderOperationsPanel } from '../components/portal/OrderOperationsPanel';
import { PartnerDirectoryPanel } from '../components/portal/PartnerDirectoryPanel';
import { PartnerWalletPanel } from '../components/portal/PartnerWalletPanel';
import { PortalBiReportsPanel } from '../components/portal/PortalBiReportsPanel';
import { RoleDashboardView } from '../components/portal/RoleDashboards';
import { SupplierProcurementPanel } from '../components/portal/SupplierProcurementPanel';
import { WarehouseInventoryPanel } from '../components/portal/WarehouseInventoryPanel';
import { PWAInstallButton } from '../components/pwa/PWAControls';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState, LoadingState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';
import { apiFetch, clearClientSessionToken } from '../utils/sessionClient';

type PortalTab =
  | 'overview'
  | 'kemitraan_saya'
  | 'notifications'
  | 'operations_dashboard'
  | 'role_workspace'
  | 'bi_reports'
  | 'wallet'
  | 'orders'
  | 'wishlist'
  | 'partner_directory'
  | 'fulfillment'
  | 'operations_orders'
  | 'operations_inventory'
  | 'operations_procurement'
  | 'admin_applications'
  | 'admin_catalog'
  | 'admin_governance';

interface AdminSummary {
  totalProducts: number;
  totalCategories: number;
  pendingApplications: number;
  approvedPartners: number;
  totalFaqs: number;
  openInquiries: number;
  activeOrders?: number;
}

interface PortalPageProps {
  user: AuthenticatedUser | null;
  initialTab?: string;
  unreadNotifCount?: number;
  onUnreadNotifCountChange?: (count: number) => void;
  products: ProductRecord[];
  categories?: ProductCategoryRecord[];
  wishlistItems: WishlistItemRecord[];
  wishlistLoading: boolean;
  cartCount?: number;
  isWishlisted?: (productId: string, variantId?: string | null) => boolean;
  onToggleWishlist?: (product: ProductRecord, variant?: ProductVariantSummary | null) => void;
  onAddToCart?: (product: ProductRecord, qty?: number, variant?: ProductVariantSummary | null) => void;
  onOpenCart?: () => void;
  onMoveWishlistToCart: (item: WishlistItemRecord) => Promise<void>;
  onRemoveWishlistItem: (productId: string, variantId?: string | null) => Promise<void>;
  onOpenProduct: (productId: string) => void;
  onNavigate: (route: AppRoute) => void;
  onVerifyNavigate: (verificationToken: string) => void;
  onUserUpdated: (user: AuthenticatedUser | null) => void;
  onPublicDataChanged: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export function PortalPage({
  user,
  initialTab,
  unreadNotifCount = 0,
  onUnreadNotifCountChange,
  products,
  categories = [],
  wishlistItems,
  wishlistLoading,
  cartCount = 0,
  isWishlisted = () => false,
  onToggleWishlist = () => {},
  onAddToCart = () => {},
  onOpenCart = () => {},
  onMoveWishlistToCart,
  onRemoveWishlistItem,
  onOpenProduct,
  onNavigate,
  onVerifyNavigate,
  onUserUpdated,
  onPublicDataChanged,
  onLogout,
}: PortalPageProps) {
  const { language, bi } = useLocalizedCopy();
  const isAdmin = user?.roleCode === 'admin' || user?.roleCode === 'super_admin';
  const roleCode = user?.roleCode;
  const secondaryRoles = user?.secondaryRoles;

  const canDashboard = hasOperationalCapability(roleCode, secondaryRoles, 'operations.dashboard.read');
  const canCatalog = hasOperationalCapability(roleCode, secondaryRoles, 'catalog.manage');
  const canPricing = hasOperationalCapability(roleCode, secondaryRoles, 'pricing.manage');
  const canSuppliers = hasOperationalCapability(roleCode, secondaryRoles, 'suppliers.manage');
  const canWarehouses = hasOperationalCapability(roleCode, secondaryRoles, 'warehouses.manage');
  const canInventory = hasOperationalCapability(roleCode, secondaryRoles, 'inventory.adjust');
  const canTransfers = hasOperationalCapability(roleCode, secondaryRoles, 'transfers.manage');
  const canPo = hasOperationalCapability(roleCode, secondaryRoles, 'purchase_orders.manage');
  const canOrders = hasOperationalCapability(roleCode, secondaryRoles, 'orders.manage');
  const canPayments = hasOperationalCapability(roleCode, secondaryRoles, 'payments.verify');
  const canFulfillment = hasOperationalCapability(roleCode, secondaryRoles, 'fulfillments.manage');
  const canReturns = hasOperationalCapability(roleCode, secondaryRoles, 'returns.manage');

  const isStaffOps =
    isAdmin ||
    roleCode === 'inventory_manager' ||
    roleCode === 'warehouse_manager' ||
    roleCode === 'procurement_officer' ||
    roleCode === 'order_manager';

  const isApprovedReseller =
    user?.partnerProfile?.partnerTier === 'reseller' &&
    user?.partnerProfile?.verificationStatus === 'approved';

  const isHubPartnerAccount =
    user?.partnerProfile?.partnerTier === 'dgoinks_hub' &&
    ['approved', 'suspended', 'terminated'].includes(user?.partnerProfile?.verificationStatus ?? '');

  const readStoredWorkspacePref = useCallback((uid?: string): string | null => {
    if (!uid || typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem(`dgoinks_primary_workspace:${uid}`);
    } catch {
      return null;
    }
  }, []);

  const persistWorkspacePref = useCallback((uid: string, workspaceRoleCode: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(`dgoinks_primary_workspace:${uid}`, workspaceRoleCode);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const postLoginDestination = user
    ? resolvePostLoginDestination({
        roleCode: user.roleCode,
        secondaryRoles: user.secondaryRoles,
        partnerTierMemberships: user.partnerTierMemberships,
        legacyPartnerProfile: user.partnerProfile,
        preferredWorkspaceRole: readStoredWorkspacePref(user.id),
        requestedPortalTab: initialTab ?? null,
      })
    : null;

  const availableWorkspaces: WorkspaceMembershipOption[] =
    postLoginDestination?.availableWorkspaces ?? [];
  const defaultWorkspaceRole = postLoginDestination?.workspaceRole ?? 'customer_member';

  const [primaryWorkspaceRole, setPrimaryWorkspaceRole] = useState<string | null>(() =>
    readStoredWorkspacePref(user?.id)
  );
  const [activeWorkspaceRole, setActiveWorkspaceRole] = useState<string>(defaultWorkspaceRole);

  useEffect(() => {
    if (!user) return;
    setPrimaryWorkspaceRole(readStoredWorkspacePref(user.id));
  }, [user?.id, readStoredWorkspacePref]);

  useEffect(() => {
    if (availableWorkspaces.length > 0 && !availableWorkspaces.some((w) => w.roleCode === activeWorkspaceRole)) {
      setActiveWorkspaceRole(defaultWorkspaceRole);
    }
  }, [availableWorkspaces.length, defaultWorkspaceRole, activeWorkspaceRole]);

  const [activeTab, setActiveTab] = useState<PortalTab>(() => {
    if (
      !isStaffOps &&
      (defaultWorkspaceRole === 'customer_member' || defaultWorkspaceRole === 'dgoinks_hub') &&
      (initialTab === 'kemitraan_saya' || initialTab === 'notifications')
    ) {
      if (defaultWorkspaceRole === 'customer_member' || initialTab === 'notifications') {
        return 'role_workspace';
      }
    }
    return postLoginDestination?.portalTab ?? (isStaffOps ? 'operations_dashboard' : 'role_workspace');
  });
  const [memberInitialTab, setMemberInitialTab] = useState<'beranda' | 'belanja' | 'pesanan' | 'favorit' | 'akun'>(() =>
    initialTab === 'kemitraan_saya' || initialTab === 'notifications' ? 'akun' : 'beranda'
  );
  const [memberInitialAccountSection, setMemberInitialAccountSection] = useState<
    'menu' | 'profile' | 'digital_card' | 'addresses' | 'notifications' | 'kemitraan_saya' | 'help' | 'security'
  >(() => (initialTab === 'kemitraan_saya' ? 'kemitraan_saya' : initialTab === 'notifications' ? 'notifications' : 'menu'));
  const [hubInitialMenu, setHubInitialMenu] = useState<string | undefined>(() =>
    defaultWorkspaceRole === 'dgoinks_hub' && initialTab === 'notifications' ? 'notifications' : undefined
  );

  useEffect(() => {
    if (!isStaffOps && defaultWorkspaceRole === 'customer_member') {
      if (initialTab === 'kemitraan_saya') {
        setActiveWorkspaceRole('customer_member');
        setActiveTab('role_workspace');
        setMemberInitialTab('akun');
        setMemberInitialAccountSection('kemitraan_saya');
        return;
      }
      if (initialTab === 'notifications') {
        setActiveWorkspaceRole('customer_member');
        setActiveTab('role_workspace');
        setMemberInitialTab('akun');
        setMemberInitialAccountSection('notifications');
        return;
      }
    }
    if (!isStaffOps && defaultWorkspaceRole === 'dgoinks_hub' && initialTab === 'notifications') {
      setActiveWorkspaceRole('dgoinks_hub');
      setActiveTab('role_workspace');
      setHubInitialMenu('notifications');
      return;
    }
    if (initialTab === 'kemitraan_saya') {
      setActiveTab('kemitraan_saya');
    } else if (initialTab === 'notifications') {
      setActiveTab('notifications');
    } else if (postLoginDestination) {
      setActiveWorkspaceRole(postLoginDestination.workspaceRole);
      setActiveTab(postLoginDestination.portalTab);
      setMemberInitialTab('beranda');
      setMemberInitialAccountSection('menu');
      setHubInitialMenu(undefined);
    }
  }, [initialTab, user?.id, defaultWorkspaceRole, isStaffOps]);

  const [loading, setLoading] = useState(true);
  const [hasLoadedOverview, setHasLoadedOverview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addresses, setAddresses] = useState<AddressRecord[]>([]);
  const [myApplications, setMyApplications] = useState<PartnerApplicationRecord[]>([]);
  const [partnerInventory, setPartnerInventory] = useState<InventoryStockRecord[]>([]);
  const [adminSummary, setAdminSummary] = useState<AdminSummary | null>(null);

  const isPartner = Boolean(user?.partnerProfile);

  const loadOverview = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/portal/overview', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          clearClientSessionToken();
          onUserUpdated(null);
          return;
        }
        setError(data.message ?? bi('Gagal memuat data portal.', 'Unable to load portal data.'));
        return;
      }
      if (data.user) {
        onUserUpdated(data.user);
      }
      setAddresses(Array.isArray(data.addresses) ? data.addresses : []);
      setMyApplications(Array.isArray(data.myApplications) ? data.myApplications : []);
      setPartnerInventory(Array.isArray(data.partnerInventory) ? data.partnerInventory : []);
      setAdminSummary(data.adminSummary ?? null);
    } catch {
      setError(bi('Tidak dapat terhubung ke server portal.', 'Unable to connect to portal API.'));
    } finally {
      setLoading(false);
      setHasLoadedOverview(true);
    }
  }, [user?.id]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  if (!user) {
    return (
      <div className="bg-[#FAFFF4] min-h-[70vh] py-14">
        <div className="mx-auto max-w-xl px-4">
          <Card padding="lg" className="text-center">
            <h1 className="font-display text-2xl font-bold text-[#17211B]">
              {bi('Masuk ke Akun Diperlukan', 'Sign In Required')}
            </h1>
            <p className="mt-2 text-sm text-[#5A695E]">
              {bi(
                'Silakan masuk atau daftar akun untuk mengakses Portal Member, Mitra, maupun Administrasi DGOINKS.',
                'Please sign in or register an account to access the DGOINKS Member, Partner, or Administration Portal.'
              )}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Button variant="primary" onClick={() => onNavigate('login')}>
                {bi('Masuk ke Akun', 'Go to Login')}
              </Button>
              <Button variant="outline" onClick={() => onNavigate('register')}>
                {bi('Daftar Akun Baru', 'Register Account')}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  const isVerifiedPartner = user.partnerProfile?.verificationStatus === 'approved';

  const navItems: { id: PortalTab; label: string; Icon: typeof LayoutDashboard; visible: boolean }[] =
    [
      {
        id: 'overview',
        label: bi('Kartu Member & Profil', 'Member Card & Profile'),
        Icon: UserCircle,
        visible: true,
      },
      {
        id: 'kemitraan_saya',
        label: bi('Kemitraan Saya', 'My Partnerships'),
        Icon: Handshake,
        visible: !isStaffOps,
      },
      {
        id: 'notifications',
        label:
          unreadNotifCount > 0
            ? bi(`Pusat Notifikasi (${unreadNotifCount})`, `Notifications (${unreadNotifCount})`)
            : bi('Pusat Notifikasi', 'Notifications'),
        Icon: Bell,
        visible: true,
      },
      {
        id: 'operations_dashboard',
        label: bi('Analitik Operasional', 'Operations Analytics'),
        Icon: LayoutDashboard,
        visible: canDashboard && isStaffOps,
      },
      {
        id: 'admin_catalog',
        label: bi('Produk & Harga', 'Products & Pricing'),
        Icon: Package,
        visible: canCatalog || canPricing,
      },
      {
        id: 'operations_inventory',
        label: bi('Inventori & Gudang', 'Inventory & Warehouses'),
        Icon: Warehouse,
        visible: canInventory || canWarehouses || (canTransfers && isStaffOps),
      },
      {
        id: 'operations_procurement',
        label: bi('Pemasok & Purchase Order', 'Suppliers & Purchase Orders'),
        Icon: Building2,
        visible: canSuppliers || canPo,
      },
      {
        id: 'operations_orders',
        label: bi('Pesanan, Pengiriman & Retur', 'Orders, Dispatch & Returns'),
        Icon: Truck,
        visible: isStaffOps && (canOrders || canFulfillment || canReturns || canPayments),
      },
      {
        id: 'role_workspace',
        label: isHubPartnerAccount
          ? bi('Workspace DGOINKS Hub', 'DGOINKS Hub Workspace')
          : isVerifiedPartner
            ? bi('Ruang Kerja Mitra', 'Partner Workspace')
            : bi('Ruang Kerja Member', 'Member Workspace'),
        Icon: Briefcase,
        visible: !isStaffOps,
      },
      {
        id: 'bi_reports',
        label: bi('Analitik & Laporan', 'Analytics & Reports'),
        Icon: BarChart3,
        visible: true,
      },
      {
        id: 'wallet',
        label: bi('Dompet & Komisi', 'Wallet & Commissions'),
        Icon: Coins,
        visible: !isStaffOps || isVerifiedPartner,
      },
      {
        id: 'orders',
        label: bi('Lacak Pesanan', 'Order Tracking'),
        Icon: Receipt,
        visible: true,
      },
      {
        id: 'wishlist',
        label:
          wishlistItems.length > 0
            ? bi(`Wishlist Tersimpan (${wishlistItems.length})`, `Saved Wishlist (${wishlistItems.length})`)
            : bi('Wishlist Tersimpan', 'Saved Wishlist'),
        Icon: Heart,
        visible: true,
      },
      {
        id: 'partner_directory',
        label: bi('Lokasi Mitra & Stok', 'Partner Locator & Stock'),
        Icon: MapPin,
        visible: isPartner || !isStaffOps,
      },
      {
        id: 'fulfillment',
        label: bi('Antrean Pemenuhan Hub', 'Hub Fulfillment Queue'),
        Icon: Truck,
        visible:
          !isStaffOps &&
          isVerifiedPartner &&
          user.partnerProfile?.partnerTier !== 'reseller' &&
          user.partnerProfile?.partnerTier !== 'dgoinks_hub',
      },
      {
        id: 'admin_applications',
        label: bi('Persetujuan Mitra', 'Partner Approvals'),
        Icon: ClipboardCheck,
        visible: isAdmin,
      },
      {
        id: 'admin_governance',
        label: bi('FAQ, Pertanyaan & RBAC', 'FAQs, Inquiries & RBAC'),
        Icon: ShieldCheck,
        visible: isAdmin,
      },
    ];

  const visibleNav = navItems.filter((n) => n.visible);
  const currentTab = visibleNav.some((n) => n.id === activeTab)
    ? activeTab
    : visibleNav[0]?.id ?? 'overview';

  const handlePublicRefresh = async () => {
    await loadOverview();
    await onPublicDataChanged();
  };

  const handleSelectWorkspace = (workspaceRole: string) => {
    setActiveWorkspaceRole(workspaceRole);
    setActiveTab('role_workspace');
  };

  const handleSetPrimaryWorkspace = (workspaceRole: string) => {
    persistWorkspacePref(user.id, workspaceRole);
    setPrimaryWorkspaceRole(workspaceRole);
    setActiveWorkspaceRole(workspaceRole);
    setActiveTab('role_workspace');
  };

  // Dedicated full-bleed mobile-first Virtual Office shell for Affiliate Reseller, Customer Member & DGOINKS Hub
  if (
    !isStaffOps &&
    currentTab === 'role_workspace' &&
    (activeWorkspaceRole === 'reseller' ||
      activeWorkspaceRole === 'customer_member' ||
      activeWorkspaceRole === 'dgoinks_hub')
  ) {
    return (
      <div className="min-h-screen bg-[#F8FAF8] text-[#171A18]">
        {loading && !hasLoadedOverview ? (
          <div className="mx-auto max-w-6xl px-4 py-10">
            <LoadingState rows={3} />
          </div>
        ) : (
          <RoleDashboardView
            user={user}
            activeWorkspaceRole={activeWorkspaceRole}
            primaryWorkspaceRole={primaryWorkspaceRole ?? defaultWorkspaceRole}
            availableWorkspaces={availableWorkspaces}
            products={products}
            categories={categories}
            addresses={addresses}
            wishlistItems={wishlistItems}
            wishlistLoading={wishlistLoading}
            cartCount={cartCount}
            unreadNotifCount={unreadNotifCount}
            applications={myApplications}
            partnerInventory={partnerInventory}
            initialMemberTab={memberInitialTab}
            initialMemberAccountSection={memberInitialAccountSection}
            initialHubMenu={hubInitialMenu}
            isWishlisted={isWishlisted}
            onToggleWishlist={onToggleWishlist}
            onAddToCart={onAddToCart}
            onMoveWishlistToCart={onMoveWishlistToCart}
            onRemoveWishlistItem={onRemoveWishlistItem}
            onOpenProduct={onOpenProduct}
            onOpenCart={onOpenCart}
            onUnreadNotifCountChange={onUnreadNotifCountChange}
            onVerifyNavigate={onVerifyNavigate}
            onNavigate={onNavigate}
            onUserUpdated={(updated) => onUserUpdated(updated)}
            onPublicDataChanged={handlePublicRefresh}
            onSwitchWorkspace={handleSelectWorkspace}
            onSetPrimaryWorkspace={handleSetPrimaryWorkspace}
            onSwitchPortalTab={(tab) => setActiveTab(tab)}
            onLogout={onLogout}
          />
        )}
      </div>
    );
  }

  return (
    <div className="bg-[#F8FAF8] min-h-[78vh] overflow-x-hidden py-6 sm:py-8">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Top Workspace Header */}
        <div className="flex flex-col gap-4 border-b border-[#DCE8D0] pb-6 sm:flex-row sm:items-center sm:justify-between no-print">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#28643B]">
              Portal DGOINKS · <span className="font-mono tabular-nums">{user.memberId}</span> ·{' '}
              {formatRoleLabel(user.roleCode, user.roleLabel, language)}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold text-[#17211B] sm:text-3xl">
              {bi(`Selamat Datang, ${user.fullName}`, `Welcome, ${user.fullName}`)}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isEnterpriseConsoleRole(user.roleCode, user.secondaryRoles) ? (
              <Button variant="primary" size="sm" onClick={() => onNavigate('admin')}>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Buka Konsol Admin Enterprise', 'Open Enterprise Admin Console')}</span>
              </Button>
            ) : null}
            <StatusBadge
              tone="success"
              label={formatRoleLabel(user.roleCode, user.roleLabel, language)}
            />
            <PWAInstallButton compact />
            <Button variant="outline" size="sm" onClick={onLogout}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Keluar', 'Sign Out')}</span>
            </Button>
          </div>
        </div>

        {/* Admin Live Metrics Strip (shown on governance tabs) */}
        {isAdmin &&
        adminSummary &&
        ['admin_applications', 'admin_governance'].includes(currentTab) ? (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7 no-print">
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('Produk', 'Products')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {adminSummary.totalProducts}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('Kategori', 'Categories')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {adminSummary.totalCategories}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('Pesanan Aktif', 'Active Orders')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                {adminSummary.activeOrders ?? 0}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('Ajuan Baru', 'Pending Apps')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#8F5810]">
                {adminSummary.pendingApplications}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('Mitra Aktif', 'Approved Partners')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                {adminSummary.approvedPartners}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('FAQ Khusus', 'Custom FAQs')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {adminSummary.totalFaqs}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('Pesan Baru', 'New Inquiries')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#2D5AB8]">
                {adminSummary.openInquiries}
              </p>
            </Card>
          </div>
        ) : null}

        {/* Multi-Role Workspace Switcher when user holds multiple active roles on one account */}
        {!isStaffOps && availableWorkspaces.length > 1 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF] px-4 py-2.5 no-print">
            <span className="text-xs font-semibold text-[#28643B]">
              {bi('Ganti Ruang Kerja Peran (1 Akun):', 'Switch Active Role Workspace (Single Account):')}
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bi('Pilihan peran aktif', 'Active role workspaces')}>
              {availableWorkspaces.map((ws) => {
                const isSelected = activeWorkspaceRole === ws.roleCode && currentTab === 'role_workspace';
                return (
                  <button
                    key={ws.roleCode}
                    type="button"
                    onClick={() => handleSelectWorkspace(ws.roleCode)}
                    className={`rounded-[9px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#28643B] text-[#FAFFF4]'
                        : 'border border-[#DCE8D0] bg-[#FAFFF4] text-[#17211B] hover:bg-[#DDF2C5]'
                    }`}
                  >
                    {language === 'id' ? ws.labelId : ws.labelEn}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Workspace Sidebar + Content Area */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <aside className="min-w-0 lg:col-span-3 no-print">
            <nav
              aria-label={bi('Menu ruang kerja portal', 'Portal workspace sections')}
              className="flex gap-1.5 overflow-x-auto rounded-[16px] border border-[#DCE8D0] bg-[#FFFFFF] p-2 lg:flex-col"
            >
              {visibleNav.map(({ id, label, Icon }) => {
                const active = currentTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[42px] shrink-0 items-center gap-2.5 rounded-[11px] border px-3 py-2 text-left text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer ${
                      active
                        ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B] font-semibold'
                        : 'border-transparent text-[#5A695E] hover:bg-[#FAFFF4] hover:text-[#17211B]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          <div className="min-w-0 lg:col-span-9">
            {loading ? (
              <LoadingState rows={3} />
            ) : error ? (
              <ErrorState message={error} onRetry={loadOverview} />
            ) : (
              <>
                {currentTab === 'overview' ? (
                  <MemberOverviewPanel
                    user={user}
                    addresses={addresses}
                    applications={myApplications}
                    onRefresh={loadOverview}
                    onUserUpdated={onUserUpdated}
                    onNavigate={onNavigate}
                    onVerifyNavigate={onVerifyNavigate}
                    onSwitchToPartnership={() => setActiveTab('kemitraan_saya')}
                  />
                ) : null}

                {currentTab === 'kemitraan_saya' ? (
                  <KemitraanSayaPanel
                    user={user}
                    onRefreshAccount={handlePublicRefresh}
                    onSwitchWorkspace={(rc) => {
                      setActiveWorkspaceRole(rc);
                      setActiveTab('role_workspace');
                    }}
                  />
                ) : null}

                {currentTab === 'notifications' ? (
                  <NotificationCenterView onUnreadCountChange={onUnreadNotifCountChange} />
                ) : null}

                {currentTab === 'operations_dashboard' && canDashboard && isStaffOps ? (
                  <OperationsDashboardPanel
                    onJumpTab={(nextTab) => setActiveTab(nextTab as PortalTab)}
                  />
                ) : null}

                {currentTab === 'admin_catalog' && (canCatalog || canPricing) ? (
                  <CatalogOperationsPanel
                    canEditPricing={canPricing}
                    onPublicDataChanged={handlePublicRefresh}
                  />
                ) : null}

                {currentTab === 'operations_inventory' &&
                (canInventory || canWarehouses || (canTransfers && isStaffOps)) ? (
                  <WarehouseInventoryPanel
                    canAdjustInventory={canInventory}
                    canManageTransfers={canTransfers}
                    canManageWarehouses={canWarehouses}
                    onPublicDataChanged={handlePublicRefresh}
                  />
                ) : null}

                {currentTab === 'operations_procurement' && (canSuppliers || canPo) ? (
                  <SupplierProcurementPanel
                    canManageSuppliers={canSuppliers}
                    canManagePo={canPo}
                    onPublicDataChanged={handlePublicRefresh}
                  />
                ) : null}

                {currentTab === 'operations_orders' &&
                isStaffOps &&
                (canOrders || canFulfillment || canReturns || canPayments) ? (
                  <OrderOperationsPanel
                    canManageOrders={canOrders}
                    canVerifyPayments={canPayments}
                    canManageFulfillment={canFulfillment}
                    canManageReturns={canReturns}
                    onPublicDataChanged={handlePublicRefresh}
                  />
                ) : null}

                {currentTab === 'role_workspace' ? (
                  <RoleDashboardView
                    user={user}
                    activeWorkspaceRole={activeWorkspaceRole}
                    primaryWorkspaceRole={primaryWorkspaceRole ?? defaultWorkspaceRole}
                    availableWorkspaces={availableWorkspaces}
                    products={products}
                    categories={categories}
                    addresses={addresses}
                    wishlistItems={wishlistItems}
                    wishlistLoading={wishlistLoading}
                    cartCount={cartCount}
                    unreadNotifCount={unreadNotifCount}
                    applications={myApplications}
                    partnerInventory={partnerInventory}
                    initialMemberTab={memberInitialTab}
                    initialMemberAccountSection={memberInitialAccountSection}
                    isWishlisted={isWishlisted}
                    onToggleWishlist={onToggleWishlist}
                    onAddToCart={onAddToCart}
                    onMoveWishlistToCart={onMoveWishlistToCart}
                    onRemoveWishlistItem={onRemoveWishlistItem}
                    onOpenProduct={onOpenProduct}
                    onOpenCart={onOpenCart}
                    onUnreadNotifCountChange={onUnreadNotifCountChange}
                    onVerifyNavigate={onVerifyNavigate}
                    onNavigate={onNavigate}
                    onUserUpdated={(updated) => onUserUpdated(updated)}
                    onPublicDataChanged={handlePublicRefresh}
                    onSwitchWorkspace={handleSelectWorkspace}
                    onSetPrimaryWorkspace={handleSetPrimaryWorkspace}
                    onSwitchPortalTab={(tab) => setActiveTab(tab)}
                    onLogout={onLogout}
                  />
                ) : null}

                {currentTab === 'bi_reports' ? (
                  <PortalBiReportsPanel user={user} />
                ) : null}

                {currentTab === 'wallet' ? (
                  <PartnerWalletPanel user={user} />
                ) : null}

                {currentTab === 'orders' ? (
                  <MemberOrdersPanel
                    onNavigate={onNavigate}
                    onPublicDataChanged={handlePublicRefresh}
                  />
                ) : null}

                {currentTab === 'wishlist' ? (
                  <MemberWishlistPanel
                    items={wishlistItems}
                    loading={wishlistLoading}
                    onMoveToCart={onMoveWishlistToCart}
                    onRemoveItem={onRemoveWishlistItem}
                    onOpenProduct={onOpenProduct}
                    onNavigate={onNavigate}
                  />
                ) : null}

                {currentTab === 'partner_directory' ? (
                  <PartnerDirectoryPanel
                    user={user}
                    products={products}
                    partnerInventory={partnerInventory}
                    onUserUpdated={onUserUpdated}
                    onRefresh={handlePublicRefresh}
                  />
                ) : null}

                {currentTab === 'fulfillment' && !isStaffOps && isVerifiedPartner ? (
                  <FulfillmentOrdersPanel
                    isAdmin={false}
                    onPublicDataChanged={handlePublicRefresh}
                  />
                ) : null}

                {currentTab === 'admin_applications' && isAdmin ? (
                  <AdminApplicationsPanel onPublicDataChanged={handlePublicRefresh} />
                ) : null}

                {currentTab === 'admin_governance' && isAdmin ? (
                  <AdminGovernancePanel
                    currentUser={user}
                    onPublicDataChanged={handlePublicRefresh}
                  />
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
