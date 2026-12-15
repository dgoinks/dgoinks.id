import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ClipboardCheck,
  Coins,
  FileClock,
  FileText,
  FolderTree,
  Globe,
  Handshake,
  Home,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Store,
  Tag,
  TrendingUp,
  Truck,
  User,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminActivityLogsView } from '../components/admin/AdminActivityLogsView';
import { AdminAffiliateCenterView } from '../components/admin/AdminAffiliateCenterView';
import { AdminBiAnalyticsView } from '../components/admin/AdminBiAnalyticsView';
import { AdminCommunicationCenterView } from '../components/admin/AdminCommunicationCenterView';
import { AdminGovernanceSystemView } from '../components/admin/AdminGovernanceSystemView';
import { AdminHubPackageSettingsView } from '../components/admin/AdminHubPackageSettingsView';
import { AdminOrdersView } from '../components/admin/AdminOrdersView';
import { AdminOverviewView } from '../components/admin/AdminOverviewView';
import { AdminPartnersNetworkView } from '../components/admin/AdminPartnersNetworkView';
import { AdminPartnershipManagementView } from '../components/admin/AdminPartnershipManagementView';
import { AdminPricingManagementView } from '../components/admin/AdminPricingManagementView';
import { AdminPrompt6FinanceConsole } from '../components/admin/AdminPrompt6FinanceConsole';
import { AdminReconciliationView } from '../components/admin/AdminReconciliationView';
import { AdminReportsView } from '../components/admin/AdminReportsView';
import { AdminResellerPackagesView } from '../components/admin/AdminResellerPackagesView';
import { AdminRolesMatrixView } from '../components/admin/AdminRolesMatrixView';
import { AdminUsersCustomersView } from '../components/admin/AdminUsersCustomersView';
import { BrandMark, DGOINKS_LOGO_SRC } from '../components/BrandMark';
import { DatabaseStatusIndicator } from '../components/DatabaseStatusIndicator';
import { CatalogOperationsPanel } from '../components/portal/CatalogOperationsPanel';
import { OrderOperationsPanel } from '../components/portal/OrderOperationsPanel';
import { SupplierProcurementPanel } from '../components/portal/SupplierProcurementPanel';
import { WarehouseInventoryPanel } from '../components/portal/WarehouseInventoryPanel';
import { PWAInstallButton } from '../components/pwa/PWAControls';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { LoadingState } from '../components/ui/StateViews';
import type { DatabaseConnectionSnapshot } from '../shared/dbDiagnostics';
import type { AppRoute, AuthenticatedUser } from '../shared/ecosystem';
import { formatRoleLabel } from '../shared/ecosystem';
import {
  ENTERPRISE_SIDEBAR_ITEMS,
  evaluatePermissionFromGrants,
  formatModuleLabel,
  formatSidebarGroupLabel,
  type EnterpriseActionKey,
  type EnterpriseModuleKey,
} from '../shared/enterpriseAdmin';
import type { AdminPartnershipSubmenuId } from '../shared/unifiedPartnership';
import type { PricingSubmenuId } from '../shared/centralPricing';
import { hasOperationalCapability } from '../shared/operations';
import { useLocalizedCopy } from '../utils/languageContext';
import { apiFetch } from '../utils/sessionClient';

interface EnterpriseAdminPageProps {
  user: AuthenticatedUser | null;
  dbDiagnostics?: DatabaseConnectionSnapshot;
  dbChecking?: boolean;
  onRefreshDatabaseStatus?: () => void;
  onNavigate: (route: AppRoute) => void;
  onPublicDataChanged: () => Promise<void>;
  onLogout: () => Promise<void>;
}

const SECTION_ICONS: Record<string, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  bi_analytics: BarChart3,
  users: Users,
  customers: UserCheck,
  partners: Handshake,
  pm_all: Handshake,
  pm_resellers: UserCheck,
  pm_hubs: Store,
  pm_distributors: Building2,
  pm_suppliers: Building2,
  pm_pending: ClipboardCheck,
  pm_revisions: RotateCcw,
  pm_approved: ClipboardCheck,
  pm_rejected: Shield,
  pm_payments: Wallet,
  pm_activation: Shield,
  pm_history: FileClock,
  pm_audit_logs: FileClock,
  affiliate_center: ShieldCheck,
  distributors: Building2,
  hubs: Store,
  resellers: ClipboardCheck,
  reseller_packages: Package,
  hub_package_settings: Store,
  pricing_master: Package,
  pricing_sources: Layers,
  pricing_suppliers: Building2,
  pricing_categories: FolderTree,
  pricing_hpp: Layers,
  pricing_calculator: Calculator,
  pricing_hub: Store,
  pricing_retail: Tag,
  pricing_promos: Percent,
  pricing_bundles: Package,
  pricing_feasibility: ShieldCheck,
  pricing_margins: TrendingUp,
  pricing_history: FileClock,
  pricing_approvals: ClipboardCheck,
  pricing_policy: Settings,
  suppliers: Building2,
  products: Package,
  categories: FolderTree,
  inventory: Warehouse,
  warehouses: Warehouse,
  transfers: ArrowLeftRight,
  purchase_orders: FileText,
  orders: ShoppingCart,
  fulfillment: Truck,
  returns: RotateCcw,
  commissions: Coins,
  partner_wallet: Wallet,
  finance: BarChart3,
  settlements: Wallet,
  reconciliation: ClipboardCheck,
  reports: BarChart3,
  roles: Shield,
  audit_logs: FileClock,
  activity_logs: FileClock,
  notifications: Bell,
  communications: MessageSquare,
  settings: Settings,
};

export function EnterpriseAdminPage({
  user,
  dbDiagnostics,
  dbChecking = false,
  onRefreshDatabaseStatus,
  onNavigate,
  onPublicDataChanged,
  onLogout,
}: EnterpriseAdminPageProps) {
  const { language, setLanguage, bi } = useLocalizedCopy();
  const [permLoading, setPermLoading] = useState(true);
  const [permError, setPermError] = useState<string | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [roleCodes, setRoleCodes] = useState<string[]>([]);
  const [grants, setGrants] = useState<
    Array<{ roleCode: string; moduleKey: string; actionKey: string }>
  >([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [activeSection, setActiveSection] = useState('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileAccountOpen, setMobileAccountOpen] = useState(false);
  const [mobileMenuSearch, setMobileMenuSearch] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  // Global search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    Array<{ type: string; id: string; title: string; subtitle: string; targetSection: string }>
  >([]);
  const [searchOpen, setSearchOpen] = useState(false);

  const loadPermissions = useCallback(async () => {
    if (!user) {
      setPermLoading(false);
      return;
    }
    setPermLoading(true);
    setPermError(null);
    try {
      const res = await apiFetch('/api/enterprise/me-permissions', {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setPermError(json.message ?? bi('Akses konsol perusahaan ditolak.', 'Enterprise console access denied.'));
        return;
      }
      setIsSuperAdmin(Boolean(json.isSuperAdmin));
      setRoleCodes(Array.isArray(json.roleCodes) ? json.roleCodes : [user.roleCode]);
      const rawGrants = Array.isArray(json.grants) ? json.grants : [];
      setGrants(
        rawGrants.map((g: any) => ({
          roleCode: g.roleCode ?? user.roleCode,
          moduleKey: g.moduleKey,
          actionKey: g.actionKey,
        }))
      );
      setUnreadCount(Number(json.unreadNotifications ?? 0));
    } catch {
      setPermError(bi('Gagal memverifikasi akses admin perusahaan.', 'Unable to verify enterprise access.'));
    } finally {
      setPermLoading(false);
    }
  }, [user?.id, user?.roleCode, language]);

  useEffect(() => {
    loadPermissions();
  }, [loadPermissions]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/enterprise/search?q=${encodeURIComponent(trimmed)}`,
          { credentials: 'same-origin' }
        );
        const json = await res.json();
        if (res.ok && Array.isArray(json.results)) {
          setSearchResults(json.results);
          setSearchOpen(true);
        }
      } catch {
        // Ignore transient search error
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const canDo = (moduleKey: EnterpriseModuleKey, actionKey: EnterpriseActionKey) => {
    if (isSuperAdmin) return true;
    return evaluatePermissionFromGrants(roleCodes, grants, moduleKey, actionKey);
  };

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFFF4] py-16 px-4">
        <div className="w-full max-w-lg">
          <Card padding="lg" className="text-center">
            <h1 className="font-display text-2xl font-bold text-[#17211B]">
              {bi('Masuk Admin Perusahaan Diperlukan', 'Enterprise Admin Sign In Required')}
            </h1>
            <p className="mt-2 text-sm text-[#5A695E]">
              {bi(
                'Masuk dengan akun staf atau administrator resmi PT AINK JAYA SEJAHTERA untuk membuka Pusat Kendali Perusahaan.',
                'Sign in with an authorized PT AINK JAYA SEJAHTERA staff or administrator account to open the Enterprise Control Center.'
              )}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button variant="primary" onClick={() => onNavigate('login')}>
                {bi('Masuk', 'Sign In')}
              </Button>
              <Button variant="outline" onClick={() => onNavigate('home')}>
                {bi('Kembali ke Beranda', 'Back to Public Site')}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  if (permLoading) {
    return (
      <div className="min-h-screen bg-[#FAFFF4] p-8">
        <LoadingState rows={6} />
      </div>
    );
  }

  if (permError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFFF4] py-16 px-4">
        <div className="w-full max-w-lg">
          <Card padding="lg" className="text-center">
            <h1 className="font-display text-2xl font-bold text-[#9F1F1F]">
              {bi('Akses Dibatasi', 'Access Restricted')}
            </h1>
            <p className="mt-2 text-sm text-[#5A695E]">{permError}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button variant="primary" onClick={() => onNavigate('portal')}>
                {bi('Buka Portal Member', 'Open Member Portal')}
              </Button>
              <Button variant="outline" onClick={() => onNavigate('home')}>
                {bi('Kembali ke Beranda', 'Return Home')}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  const hasPricingManagementView = canDo('pricing_management', 'view');
  const visibleNavItems = ENTERPRISE_SIDEBAR_ITEMS.filter((item) => {
    if (!canDo(item.moduleKey, 'view')) return false;
    // Pastikan tidak ada menu ganda untuk menambah/mengelola produk
    if (hasPricingManagementView && (item.id === 'products' || item.id === 'categories')) {
      return false;
    }
    return true;
  });
  const currentItem =
    visibleNavItems.find((i) => i.id === activeSection) ?? visibleNavItems[0];
  const currentId = currentItem?.id ?? 'overview';

  const groups = [
    'DASHBOARD',
    'PARTNERSHIP MANAGEMENT',
    'GENERAL MANAGEMENT',
    'PRODUCT & PRICING MANAGEMENT',
    'PRODUCT & OPERATIONS',
    'FINANCE & PERFORMANCE',
    'SYSTEM MANAGEMENT',
  ] as const;

  const groupLabels: Record<(typeof groups)[number], string> = {
    DASHBOARD: bi('DASBOR', 'DASHBOARD'),
    'PARTNERSHIP MANAGEMENT': bi('MANAJEMEN KEMITRAAN', 'PARTNERSHIP MANAGEMENT'),
    'GENERAL MANAGEMENT': bi('MANAJEMEN UMUM', 'GENERAL MANAGEMENT'),
    'PRODUCT & PRICING MANAGEMENT': bi('MANAJEMEN PRODUK & HARGA', 'PRODUCT & PRICING MANAGEMENT'),
    'PRODUCT & OPERATIONS': bi('PRODUK & OPERASIONAL', 'PRODUCT & OPERATIONS'),
    'FINANCE & PERFORMANCE': bi('KEUANGAN & PERFORMA', 'FINANCE & PERFORMANCE'),
    'SYSTEM MANAGEMENT': bi('MANAJEMEN SISTEM', 'SYSTEM MANAGEMENT'),
  };

  const sidebarLabelsId: Record<string, string> = {
    overview: 'Ringkasan',
    users: 'Pengguna',
    customers: 'Pelanggan',
    partners: 'Mitra',
    distributors: 'Arsip Distributor (Nonaktif)',
    hubs: 'DGOINKS Hub',
    resellers: 'Affiliate Reseller',
    suppliers: 'Pemasok',
    products: 'Produk',
    categories: 'Kategori',
    inventory: 'Inventori',
    warehouses: 'Gudang',
    transfers: 'Transfer Stok',
    purchase_orders: 'Purchase Order',
    orders: 'Pesanan Pelanggan',
    fulfillment: 'Pemenuhan',
    returns: 'Retur',
    commissions: 'Manajemen Komisi',
    partner_wallet: 'Dompet Mitra',
    settlements: 'Settlement & Rekonsiliasi',
    finance: 'Keuangan',
    reports: 'Laporan & Analitik',
    roles: 'Peran & Izin',
    audit_logs: 'Jejak Audit',
    notifications: 'Notifikasi',
    settings: 'Pengaturan Sistem',
  };
  const getItemLabel = (id: string, fallbackLabel: string) =>
    formatModuleLabel(id, fallbackLabel, language);

  const canPricing = hasOperationalCapability(user.roleCode, user.secondaryRoles, 'pricing.manage');
  const canInventory = hasOperationalCapability(
    user.roleCode,
    user.secondaryRoles,
    'inventory.adjust'
  );
  const canTransfers = hasOperationalCapability(
    user.roleCode,
    user.secondaryRoles,
    'transfers.manage'
  );
  const canWarehouses = hasOperationalCapability(
    user.roleCode,
    user.secondaryRoles,
    'warehouses.manage'
  );
  const canSuppliers = hasOperationalCapability(
    user.roleCode,
    user.secondaryRoles,
    'suppliers.manage'
  );
  const canPo = hasOperationalCapability(
    user.roleCode,
    user.secondaryRoles,
    'purchase_orders.manage'
  );
  const canOrders = hasOperationalCapability(user.roleCode, user.secondaryRoles, 'orders.manage');
  const canPayments = hasOperationalCapability(
    user.roleCode,
    user.secondaryRoles,
    'payments.verify'
  );
  const canFulfillment = hasOperationalCapability(
    user.roleCode,
    user.secondaryRoles,
    'fulfillments.manage'
  );
  const canReturns = hasOperationalCapability(user.roleCode, user.secondaryRoles, 'returns.manage');

  const selectSection = (id: string) => {
    const resolvedId =
      hasPricingManagementView && id === 'products'
        ? 'pricing_master'
        : hasPricingManagementView && id === 'categories'
          ? 'pricing_categories'
          : id;
    setActiveSection(resolvedId);
    setMobileDrawerOpen(false);
    setMobileMenuOpen(false);
    setMobileAccountOpen(false);
    setMobileSearchOpen(false);
    setSearchOpen(false);
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-[#174B3D] text-[#F8FAF8]">
      {/* Brand Bar */}
      <div className="flex h-16 items-center justify-between border-b border-white/15 px-4">
        {!sidebarCollapsed || isMobile ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark tone="dark" showWordmark={false} size="md" />
            <div className="min-w-0">
              <p className="flex items-center truncate font-display text-sm font-bold text-[#FFFFFF]">
                <span>DGOINKS</span>
                <span className="ml-1.5 rounded bg-[#8FD85B]/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#8FD85B]">
                  Pusat Kendali
                </span>
              </p>
              <p className="truncate text-[10px] text-[#EAF6E5]/80">PT AINK JAYA SEJAHTERA</p>
            </div>
          </div>
        ) : (
          <div className="mx-auto">
            <BrandMark tone="dark" showWordmark={false} size="md" />
          </div>
        )}
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label={bi('Tutup menu admin', 'Close enterprise menu')}
            className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? bi('Perluas sidebar', 'Expand sidebar') : bi('Ciutkan sidebar', 'Collapse sidebar')}
            className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 cursor-pointer"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Nav Links */}
      <nav aria-label={bi('Navigasi admin perusahaan', 'Enterprise administration navigation')} className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((group) => {
          const groupItems = visibleNavItems.filter((i) => i.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div key={group}>
              {!sidebarCollapsed || isMobile ? (
                <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#EAF6E5]/70">
                  {formatSidebarGroupLabel(group, language)}
                </p>
              ) : null}
              <div className="space-y-1">
                {groupItems.map((item) => {
                  const Icon = SECTION_ICONS[item.id] ?? LayoutDashboard;
                  const active = currentId === item.id;
                  const itemLabel = getItemLabel(item.id, item.label);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectSection(item.id)}
                      title={itemLabel}
                      className={`flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#8FD85B] text-[#171A18] font-bold shadow-xs'
                          : 'text-[#F8FAF8]/90 hover:bg-white/10 hover:text-[#FFFFFF]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {!sidebarCollapsed || isMobile ? (
                          <span className="truncate">{itemLabel}</span>
                        ) : null}
                      </span>
                      {(!sidebarCollapsed || isMobile) && item.comingSoon ? (
                        <span
                          className={`ml-1 shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                            active
                              ? 'bg-[#28643B]/15 text-[#28643B]'
                              : 'bg-[#F2E96B]/20 text-[#F2E96B]'
                          }`}
                        >
                          {bi('Segera', 'Soon')}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Sidebar Footer */}
      <div className="border-t border-white/15 p-3 space-y-2">
        {!sidebarCollapsed || isMobile ? (
          <PWAInstallButton fullWidth variant="secondary" />
        ) : null}
        <button
          type="button"
          onClick={() => onNavigate('portal')}
          className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-xs font-medium text-[#DDF2C5] hover:bg-white/10 cursor-pointer"
        >
          <UserCheck className="h-4 w-4 shrink-0" />
          {!sidebarCollapsed || isMobile ? <span>{bi('Lihat Portal Member', 'Member Portal View')}</span> : null}
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-xs font-medium text-[#FCD4D4] hover:bg-white/10 cursor-pointer"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!sidebarCollapsed || isMobile ? <span>{bi('Keluar', 'Sign Out')}</span> : null}
        </button>
      </div>
    </div>
  );

  const canAccessSection = (sectionId: string) =>
    visibleNavItems.some((item) => item.id === sectionId);

  const initials = user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('') || 'A';

  return (
    <div className="min-h-screen flex bg-[#F8FAF8] text-[#171A18] pb-[84px] lg:pb-0">
      {/* Fixed Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 bg-[#174B3D] transition-all duration-200 no-print ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Slide-Over Sidebar (Tablet / Quick Jump fallback) */}
      {mobileDrawerOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{renderSidebarContent(true)}</div>
          <div
            className="flex-1 bg-black/45 backdrop-blur-[1px]"
            onClick={() => setMobileDrawerOpen(false)}
          />
        </div>
      ) : null}

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile & Tablet Header (Matches DGOINKS Pusat Kendali Reference) */}
        <header className="sticky top-0 z-30 border-b border-[#E7EBE8] bg-[#FFFFFF] no-print overflow-hidden">
          {/* Soft green curved accent in mobile header top-right */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-12 h-36 w-56 rounded-bl-[90px] bg-gradient-to-br from-[#EAF6E5]/85 via-[#8FD85B]/30 to-[#174B3D]/25 lg:hidden"
          />

          <div className="relative flex h-16 items-center justify-between gap-2 sm:gap-4 px-3.5 sm:px-6">
            {/* Left: Official Logo + Pusat Kendali (Mobile) / Section Title (Desktop) */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1 md:flex-initial">
              <button
                type="button"
                onClick={() => selectSection('overview')}
                className="flex lg:hidden items-center gap-2.5 min-w-0 text-left cursor-pointer"
                aria-label={bi('Kembali ke Beranda Pusat Kendali', 'Back to Control Center Home')}
              >
                <img
                  src={DGOINKS_LOGO_SRC}
                  alt="DGOINKS"
                  className="h-9 w-9 shrink-0 rounded-[10px] object-contain bg-[#FFFFFF] p-0.5 shadow-xs border border-[#E7EBE8]"
                />
                <div className="min-w-0">
                  <p className="font-display text-[17px] leading-tight font-extrabold tracking-tight text-[#174B3D] truncate">
                    DGOINKS
                  </p>
                  <p className="text-[11px] font-semibold text-[#68716B] truncate">
                    {bi('Pusat Kendali', 'Control Center')}
                  </p>
                </div>
              </button>

              <div className="hidden lg:block min-w-0 flex-1">
                <p className="truncate text-[11px] font-bold uppercase tracking-wider text-[#174B3D]">
                  {currentItem
                    ? formatSidebarGroupLabel(currentItem.group, language)
                    : bi('PUSAT KENDALI PERUSAHAAN', 'ENTERPRISE CONTROL CENTER')}
                </p>
                <p className="truncate font-display text-base font-bold text-[#171A18]">
                  {currentItem ? getItemLabel(currentItem.id, currentItem.label) : bi('Beranda', 'Home')}
                </p>
              </div>
            </div>

            {/* Global Search Input (Desktop) */}
            <div className="relative flex-1 max-w-md hidden md:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => {
                  if (searchResults.length > 0) setSearchOpen(true);
                }}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={bi(
                  'Cari pengguna, ID Member, mitra, produk, atau pesanan...',
                  'Search users, Member IDs, partners, products, or orders...'
                )}
                className="w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] py-2 pl-9 pr-3 text-xs sm:text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
              />
              {searchOpen && searchResults.length > 0 ? (
                <div className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-80 overflow-y-auto rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-1.5 shadow-xl">
                  {searchResults.map((res, idx) => (
                    <button
                      key={`${res.id}-${idx}`}
                      type="button"
                      onClick={() => selectSection(res.targetSection)}
                      className="flex w-full items-center justify-between rounded-[10px] px-3 py-2 text-left hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-xs font-semibold text-[#171A18]">{res.title}</p>
                        <p className="truncate text-[11px] text-[#68716B]">{res.subtitle}</p>
                      </div>
                      <span className="shrink-0 rounded bg-[#F1F3F2] px-2 py-0.5 text-[10px] font-bold text-[#174B3D]">
                        {res.type}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Right Header Controls */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSearchOpen((v) => !v)}
                aria-label={bi('Cari data', 'Toggle search')}
                className="inline-flex md:hidden h-9 w-9 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#FFFFFF]/90 text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
              >
                {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
              </button>

              <div className="hidden sm:inline-flex h-9 items-center rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setLanguage('id')}
                  aria-pressed={language === 'id'}
                  className={`rounded-[7px] px-2 py-1 cursor-pointer ${
                    language === 'id' ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs' : 'text-[#68716B]'
                  }`}
                >
                  ID
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  aria-pressed={language === 'en'}
                  className={`rounded-[7px] px-2 py-1 cursor-pointer ${
                    language === 'en' ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs' : 'text-[#68716B]'
                  }`}
                >
                  EN
                </button>
              </div>

              {canDo('notifications', 'view') ? (
                <button
                  type="button"
                  onClick={() => selectSection('notifications')}
                  aria-label={bi('Buka notifikasi admin', 'Open administrative notifications')}
                  className="relative inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#FFFFFF]/90 text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                >
                  <Bell className="h-[18px] w-[18px]" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-0.5 -top-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-[#FFFFFF] shadow-xs">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  ) : null}
                </button>
              ) : null}

              {canDo('settings', 'view') ? (
                <button
                  type="button"
                  onClick={() => selectSection('settings')}
                  aria-label={bi('Pengaturan Sistem', 'System Settings')}
                  className="hidden lg:inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                >
                  <Settings className="h-4 w-4" />
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => setMobileAccountOpen(true)}
                aria-label={bi('Buka profil akun admin', 'Open admin account')}
                className="flex items-center gap-1.5 rounded-full border border-[#E7EBE8] bg-[#FFFFFF]/95 py-1 pl-1 pr-2 hover:bg-[#EAF6E5] cursor-pointer"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#174B3D] text-xs font-bold text-[#FFFFFF]">
                  {initials}
                </span>
                <div className="hidden lg:block text-left pr-1">
                  <p className="text-xs font-bold text-[#171A18] leading-tight">{user.fullName}</p>
                  <p className="text-[10px] font-semibold text-[#174B3D]">
                    {formatRoleLabel(user.roleCode, user.roleLabel, language)}
                  </p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-[#68716B]" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Mobile Subpage Back Bar (when not on Beranda) */}
          {currentId !== 'overview' ? (
            <div className="relative flex lg:hidden items-center justify-between gap-2 border-t border-[#E7EBE8] bg-[#F8FAF8] px-3.5 py-2">
              <button
                type="button"
                onClick={() => selectSection('overview')}
                className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#FFFFFF] border border-[#E7EBE8] px-2.5 py-1.5 text-xs font-semibold text-[#174B3D] cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bi('Beranda', 'Home')}</span>
              </button>
              <p className="truncate text-xs font-bold text-[#171A18]">
                {currentItem ? getItemLabel(currentItem.id, currentItem.label) : ''}
              </p>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="inline-flex items-center gap-1 rounded-[10px] bg-[#FFFFFF] border border-[#E7EBE8] px-2.5 py-1.5 text-xs font-semibold text-[#174B3D] cursor-pointer"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bi('Menu', 'Menu')}</span>
              </button>
            </div>
          ) : null}

          {/* Collapsible Mobile Search Bar */}
          {mobileSearchOpen ? (
            <div className="border-t border-[#E7EBE8] bg-[#FFFFFF] px-3.5 py-2.5 md:hidden">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
                <input
                  type="text"
                  value={searchQuery}
                  autoFocus
                  onFocus={() => {
                    if (searchResults.length > 0) setSearchOpen(true);
                  }}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={bi(
                    'Cari pengguna, ID Member, mitra, produk, atau pesanan...',
                    'Search users, Member IDs, partners, products, or orders...'
                  )}
                  className="w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] py-2 pl-9 pr-3 text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                />
                {searchOpen && searchResults.length > 0 ? (
                  <div className="mt-1.5 max-h-64 overflow-y-auto rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-1.5 shadow-lg">
                    {searchResults.map((res, idx) => (
                      <button
                        key={`mob-${res.id}-${idx}`}
                        type="button"
                        onClick={() => selectSection(res.targetSection)}
                        className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left hover:bg-[#EAF6E5] cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="truncate text-xs font-semibold text-[#171A18]">{res.title}</p>
                          <p className="truncate text-[11px] text-[#68716B]">{res.subtitle}</p>
                        </div>
                        <span className="shrink-0 rounded bg-[#F1F3F2] px-2 py-0.5 text-[10px] font-bold text-[#174B3D]">
                          {res.type}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </header>

        {/* Active Module Workspace */}
        <div className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {currentId === 'overview' ? (
            <AdminOverviewView
              userName={user.fullName}
              onNavigateSection={selectSection}
              onOpenMoreMenu={() => setMobileMenuOpen(true)}
              canAccessSection={canAccessSection}
            />
          ) : null}

          {currentId === 'bi_analytics' ? (
            <AdminBiAnalyticsView onNavigateSection={selectSection} />
          ) : null}

          {currentId === 'users' ? (
            <AdminUsersCustomersView
              mode="users"
              currentUser={user}
              canUpdateUsers={canDo('users', 'update')}
            />
          ) : null}

          {currentId === 'customers' ? (
            <AdminUsersCustomersView
              mode="customers"
              currentUser={user}
              canUpdateUsers={false}
            />
          ) : null}

          {currentId.startsWith('pm_') ? (
            <AdminPartnershipManagementView
              submenuId={currentId as AdminPartnershipSubmenuId}
              onSelectSubmenu={(id) => selectSection(id)}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'affiliate_center' ? (
            <AdminAffiliateCenterView
              canUpdate={canDo('affiliate_center', 'update')}
              canApprove={canDo('affiliate_center', 'approve')}
              isSuperAdmin={isSuperAdmin}
              onJumpSection={selectSection}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'partners' ||
          currentId === 'distributors' ||
          currentId === 'hubs' ||
          currentId === 'resellers' ? (
            <AdminPartnersNetworkView
              mode={currentId as 'partners' | 'distributors' | 'hubs' | 'resellers'}
              canApprovePartners={canDo('partners', 'approve')}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'reseller_packages' ? (
            <AdminResellerPackagesView
              canCreate={canDo('reseller_packages', 'create')}
              canUpdate={canDo('reseller_packages', 'update')}
              canApprove={canDo('reseller_packages', 'approve')}
              canDelete={canDo('reseller_packages', 'delete')}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'hub_package_settings' ? (
            <AdminHubPackageSettingsView
              canUpdate={canDo('reseller_packages', 'update')}
              isAuthorizedEditor={['super_admin', 'admin', 'ceo'].includes(user.roleCode)}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId.startsWith('pricing_') ? (
            <AdminPricingManagementView
              submenuId={currentId as PricingSubmenuId}
              onSelectSubmenu={(id) => selectSection(id)}
              isSuperAdmin={isSuperAdmin}
              roleCodes={roleCodes}
              canCreate={canDo('pricing_management', 'create')}
              canUpdate={canDo('pricing_management', 'update')}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'products' || currentId === 'categories' ? (
            <CatalogOperationsPanel
              canEditPricing={canPricing}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'inventory' ||
          currentId === 'warehouses' ||
          currentId === 'transfers' ? (
            <WarehouseInventoryPanel
              canAdjustInventory={canInventory}
              canManageTransfers={canTransfers}
              canManageWarehouses={canWarehouses}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'suppliers' || currentId === 'purchase_orders' ? (
            <SupplierProcurementPanel
              canManageSuppliers={canSuppliers}
              canManagePo={canPo}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'orders' ? (
            <AdminOrdersView
              canManageOrders={canOrders}
              canVerifyPayments={canPayments}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'fulfillment' || currentId === 'returns' ? (
            <OrderOperationsPanel
              canManageOrders={canOrders}
              canVerifyPayments={canPayments}
              canManageFulfillment={canFulfillment}
              canManageReturns={canReturns}
              onPublicDataChanged={onPublicDataChanged}
            />
          ) : null}

          {currentId === 'commissions' ||
          currentId === 'finance' ||
          currentId === 'partner_wallet' ||
          currentId === 'settlements' ? (
            <AdminPrompt6FinanceConsole
              mode={
                currentId as 'commissions' | 'finance' | 'partner_wallet' | 'settlements'
              }
              canCreate={
                currentId === 'commissions'
                  ? canDo('commissions', 'create')
                  : canDo('finance', 'create')
              }
              canUpdate={
                currentId === 'commissions'
                  ? canDo('commissions', 'update')
                  : canDo('finance', 'update')
              }
              canApprove={
                currentId === 'commissions'
                  ? canDo('commissions', 'approve')
                  : canDo('finance', 'approve')
              }
              canReject={
                currentId === 'commissions'
                  ? canDo('commissions', 'reject')
                  : canDo('finance', 'reject')
              }
              canExport={
                currentId === 'commissions'
                  ? canDo('commissions', 'export')
                  : canDo('finance', 'export')
              }
              isSuperAdmin={isSuperAdmin}
              onJumpSection={selectSection}
            />
          ) : null}

          {currentId === 'reconciliation' ? (
            <AdminReconciliationView
              canRunScan={canDo('reconciliation', 'create')}
              canInspectFindings={canDo('reconciliation', 'update')}
            />
          ) : null}

          {currentId === 'reports' ? (
            <AdminReportsView canExport={canDo('reports', 'export')} />
          ) : null}

          {currentId === 'roles' ? (
            <AdminRolesMatrixView isSuperAdmin={isSuperAdmin} />
          ) : null}

          {currentId === 'activity_logs' ? (
            <AdminActivityLogsView canExport={canDo('activity_logs', 'export')} />
          ) : null}

          {currentId === 'communications' ? (
            <AdminCommunicationCenterView canManage={canDo('communications', 'manage')} />
          ) : null}

          {currentId === 'audit_logs' ||
          currentId === 'notifications' ||
          currentId === 'settings' ? (
            <div className="space-y-6">
              {currentId === 'settings' && user?.roleCode === 'super_admin' && dbDiagnostics ? (
                <div data-testid="superadmin-database-status-card">
                  <Card padding="md">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-[#174B3D]">
                          {bi('Infrastruktur Internal · Super Admin', 'Internal Infrastructure · Super Admin')}
                        </p>
                        <h2 className="font-display text-sm font-bold text-[#171A18]">
                          {bi(
                            'Status Koneksi Database & Autentikasi Turso',
                            'Turso Database & Authentication Connection Status'
                          )}
                        </h2>
                      </div>
                      <span className="font-mono text-[11px] text-[#68716B]">
                        {bi('Tabel Tersinkron', 'Synced Tables')}: {dbDiagnostics.tableCount}
                        {dbDiagnostics.urlScheme ? ` · ${dbDiagnostics.urlScheme}` : ''}
                      </span>
                    </div>
                    <DatabaseStatusIndicator
                      snapshot={dbDiagnostics}
                      checking={dbChecking}
                      onRefresh={onRefreshDatabaseStatus}
                      variant="banner"
                    />
                  </Card>
                </div>
              ) : null}
              <AdminGovernanceSystemView
                mode={currentId as 'audit_logs' | 'notifications' | 'settings'}
                isSuperAdmin={isSuperAdmin}
                onNotificationsChanged={loadPermissions}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Grouped Mobile Menu Sheet ("Menu") */}
      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden no-print bg-black/45 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={bi('Menu Pusat Kendali', 'Control Center Menu')}
        >
          <div className="max-h-[86vh] flex flex-col rounded-t-[24px] bg-[#F8FAF8] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#E7EBE8] bg-[#FFFFFF] px-4 py-3.5">
              <div>
                <h2 className="font-display text-base font-bold text-[#171A18]">
                  {bi('Semua Menu Pusat Kendali', 'All Control Center Menus')}
                </h2>
                <p className="text-[11px] text-[#68716B]">
                  {bi('Menu dikelompokkan agar cepat ditemukan dari ponsel.', 'Menus are grouped cleanly for mobile navigation.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={bi('Tutup menu', 'Close menu')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="bg-[#FFFFFF] px-4 py-2.5 border-b border-[#E7EBE8]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
                <input
                  type="search"
                  value={mobileMenuSearch}
                  onChange={(e) => setMobileMenuSearch(e.target.value)}
                  placeholder={bi('Cari menu atau modul...', 'Filter menus...')}
                  className="min-h-[40px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {groups.map((group) => {
                const q = mobileMenuSearch.trim().toLowerCase();
                const groupItems = visibleNavItems.filter((item) => {
                  if (item.group !== group) return false;
                  if (!q) return true;
                  return getItemLabel(item.id, item.label).toLowerCase().includes(q);
                });
                if (groupItems.length === 0) return null;
                return (
                  <section
                    key={group}
                    className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-3.5 shadow-[0_2px_10px_rgba(23,75,61,0.04)]"
                  >
                    <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[#174B3D]">
                      {formatSidebarGroupLabel(group, language)}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {groupItems.map((item) => {
                        const Icon = SECTION_ICONS[item.id] ?? LayoutDashboard;
                        const active = currentId === item.id;
                        const itemLabel = getItemLabel(item.id, item.label);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => selectSection(item.id)}
                            className={`flex min-h-[48px] items-center gap-2.5 rounded-[12px] border px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                              active
                                ? 'border-[#174B3D] bg-[#EAF6E5] text-[#174B3D]'
                                : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:border-[#8FD85B]'
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0 text-[#174B3D]" aria-hidden="true" />
                            <span className="line-clamp-2 leading-snug">{itemLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Account Sheet ("Akun") */}
      {mobileAccountOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center no-print bg-black/45 backdrop-blur-[1px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={bi('Akun Admin', 'Admin Account')}
        >
          <div className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[22px] bg-[#FFFFFF] border border-[#E7EBE8] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#174B3D] text-base font-bold text-[#FFFFFF]">
                  {initials}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-display text-base font-bold text-[#171A18]">
                    {user.fullName}
                  </p>
                  <p className="truncate text-xs text-[#68716B]">{user.email}</p>
                  <span className="mt-1 inline-block rounded-full bg-[#EAF6E5] px-2.5 py-0.5 text-[11px] font-bold text-[#174B3D]">
                    {formatRoleLabel(user.roleCode, user.roleLabel, language)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileAccountOpen(false)}
                aria-label={bi('Tutup panel akun', 'Close account panel')}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#171A18]">
                <Globe className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                {bi('Bahasa Antarmuka', 'Display Language')}
              </span>
              <div className="inline-flex rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setLanguage('id')}
                  className={`rounded-[7px] px-2.5 py-1 cursor-pointer ${
                    language === 'id' ? 'bg-[#174B3D] text-[#FFFFFF]' : 'text-[#68716B]'
                  }`}
                >
                  Indonesia
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`rounded-[7px] px-2.5 py-1 cursor-pointer ${
                    language === 'en' ? 'bg-[#174B3D] text-[#FFFFFF]' : 'text-[#68716B]'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              <PWAInstallButton fullWidth variant="secondary" />
              <button
                type="button"
                onClick={() => {
                  setMobileAccountOpen(false);
                  onNavigate('portal');
                }}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-4 text-sm font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
              >
                <UserCheck className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Buka Portal Member', 'Open Member Portal')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileAccountOpen(false);
                  void onLogout();
                }}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] px-4 text-sm font-semibold text-[#9F303F] hover:bg-[#F9DDE1] cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Keluar Akun', 'Sign Out')}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Mobile 4-Item Bottom Navigation (Beranda, Menu, Notifikasi, Akun) */}
      <nav
        aria-label={bi('Navigasi seluler admin', 'Enterprise mobile navigation')}
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[#E7EBE8] bg-[#FFFFFF]/95 backdrop-blur-md shadow-[0_-4px_18px_rgba(23,75,61,0.08)] no-print"
      >
        <div className="mx-auto grid h-[64px] max-w-lg grid-cols-4 items-center px-2">
          {[
            {
              key: 'beranda',
              label: bi('Beranda', 'Home'),
              active: currentId === 'overview' && !mobileMenuOpen && !mobileAccountOpen,
              onClick: () => selectSection('overview'),
              Icon: Home,
              badge: 0,
            },
            {
              key: 'menu',
              label: bi('Menu', 'Menu'),
              active:
                mobileMenuOpen ||
                (!mobileAccountOpen && currentId !== 'overview' && currentId !== 'notifications'),
              onClick: () => {
                setMobileAccountOpen(false);
                setMobileMenuOpen((v) => !v);
              },
              Icon: LayoutGrid,
              badge: 0,
            },
            {
              key: 'notifikasi',
              label: bi('Notifikasi', 'Notifications'),
              active: currentId === 'notifications' && !mobileMenuOpen && !mobileAccountOpen,
              onClick: () => selectSection('notifications'),
              Icon: Bell,
              badge: unreadCount,
            },
            {
              key: 'akun',
              label: bi('Akun', 'Account'),
              active: mobileAccountOpen,
              onClick: () => {
                setMobileMenuOpen(false);
                setMobileAccountOpen((v) => !v);
              },
              Icon: User,
              badge: 0,
            },
          ].map(({ key, label, active, onClick, Icon, badge }) => (
            <button
              key={key}
              type="button"
              onClick={onClick}
              aria-current={active ? 'page' : undefined}
              className={`relative flex h-14 flex-col items-center justify-center gap-1 rounded-[12px] px-1 text-[11px] transition-colors cursor-pointer ${
                active
                  ? 'text-[#174B3D] font-bold'
                  : 'text-[#68716B] hover:bg-[#F8FAF8] font-medium'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon className="h-[20px] w-[20px]" aria-hidden="true" />
                {badge > 0 ? (
                  <span className="absolute -right-2.5 -top-1.5 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9px] font-bold text-[#FFFFFF]">
                    {badge > 99 ? '99+' : badge}
                  </span>
                ) : null}
              </span>
              <span className="truncate max-w-full leading-none">{label}</span>
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 h-[3px] w-10 rounded-full bg-[#174B3D]"
                />
              ) : null}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
