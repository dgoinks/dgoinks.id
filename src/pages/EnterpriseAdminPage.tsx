import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  Calculator,
  ClipboardCheck,
  Coins,
  FileClock,
  FileText,
  FolderTree,
  Handshake,
  Layers,
  LayoutDashboard,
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
  ShoppingCart,
  Store,
  Tag,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminActivityLogsView } from '../components/admin/AdminActivityLogsView';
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
import { BrandMark } from '../components/BrandMark';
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
  distributors: Building2,
  hubs: Store,
  resellers: ClipboardCheck,
  reseller_packages: Package,
  hub_package_settings: Store,
  pricing_master: Package,
  pricing_categories: FolderTree,
  pricing_hpp: Layers,
  pricing_calculator: Calculator,
  pricing_hub: Store,
  pricing_retail: Tag,
  pricing_promos: Percent,
  pricing_bundles: Package,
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

  const visibleNavItems = ENTERPRISE_SIDEBAR_ITEMS.filter((item) =>
    canDo(item.moduleKey, 'view')
  );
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
    resellers: 'Reseller',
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
    setActiveSection(id);
    setMobileDrawerOpen(false);
    setMobileSearchOpen(false);
    setSearchOpen(false);
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-[#28643B] text-[#FAFFF4]">
      {/* Brand Bar */}
      <div className="flex h-16 items-center justify-between border-b border-white/15 px-4">
        {!sidebarCollapsed || isMobile ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark tone="dark" showWordmark={false} size="md" />
            <div className="min-w-0">
              <p className="flex items-center truncate font-display text-sm font-bold text-[#FAFFF4]">
                <span>DGOINKS</span>
                <span className="ml-1.5 rounded bg-[#63C6E8]/25 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#63C6E8]">
                  ERP
                </span>
              </p>
              <p className="truncate text-[10px] text-[#DDF2C5]">PT AINK JAYA SEJAHTERA</p>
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
                <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#DDF2C5]/75">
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
                          ? 'bg-[#A8D92F] text-[#17211B] font-bold shadow-xs'
                          : 'text-[#FAFFF4]/90 hover:bg-white/10 hover:text-[#FFFFFF]'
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

  return (
    <div className="min-h-screen flex bg-[#FAFFF4] text-[#17211B] pb-[68px] lg:pb-0">
      {/* Fixed Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 bg-[#28643B] transition-all duration-200 no-print ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Slide-Over Sidebar */}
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
        {/* Top Enterprise Header */}
        <header className="sticky top-0 z-30 border-b border-[#DCE8D0] bg-[#FFFFFF] no-print">
          <div className="flex h-16 items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 md:flex-initial">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label={bi('Buka menu admin', 'Open enterprise menu')}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#DCE8D0] text-[#28643B] lg:hidden cursor-pointer"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="hidden sm:block lg:hidden shrink-0">
                <BrandMark />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#28643B]">
                  {currentItem ? formatSidebarGroupLabel(currentItem.group, language) : bi('PUSAT KENDALI ENTERPRISE', 'ENTERPRISE CONTROL CENTER')}
                </p>
                <p className="truncate font-display text-sm sm:text-base font-bold text-[#17211B]">
                  {currentItem ? getItemLabel(currentItem.id, currentItem.label) : bi('Ringkasan Eksekutif', 'Overview')}
                </p>
              </div>
            </div>

            {/* Global Search Input (Desktop) */}
            <div className="relative flex-1 max-w-md hidden md:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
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
                className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-xs sm:text-sm text-[#17211B] focus:border-[#28643B] focus:bg-[#FFFFFF] focus:outline-none"
              />
              {searchOpen && searchResults.length > 0 ? (
                <div className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-80 overflow-y-auto rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-1.5 shadow-xl">
                  {searchResults.map((res, idx) => (
                    <button
                      key={`${res.id}-${idx}`}
                      type="button"
                      onClick={() => selectSection(res.targetSection)}
                      className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left hover:bg-[#DDF2C5] cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-xs font-semibold text-[#17211B]">{res.title}</p>
                        <p className="truncate text-[11px] text-[#5A695E]">{res.subtitle}</p>
                      </div>
                      <span className="shrink-0 rounded bg-[#F1F3F2] px-2 py-0.5 text-[10px] font-bold text-[#28643B]">
                        {res.type}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Right Header Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSearchOpen((v) => !v)}
                aria-label={bi('Cari data', 'Toggle search')}
                className="inline-flex md:hidden h-9 w-9 items-center justify-center rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] text-[#28643B] hover:bg-[#DDF2C5] cursor-pointer"
              >
                {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
              </button>

              <div className="inline-flex h-9 items-center rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setLanguage('id')}
                  aria-pressed={language === 'id'}
                  className={`rounded-[7px] px-2 py-1 cursor-pointer ${
                    language === 'id' ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs' : 'text-[#5A695E]'
                  }`}
                >
                  ID
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  aria-pressed={language === 'en'}
                  className={`rounded-[7px] px-2 py-1 cursor-pointer ${
                    language === 'en' ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs' : 'text-[#5A695E]'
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
                  className="relative inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] text-[#28643B] hover:bg-[#DDF2C5] cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#28643B] px-1 text-[10px] font-bold text-[#A8D92F]">
                      {unreadCount}
                    </span>
                  ) : null}
                </button>
              ) : null}

              {canDo('settings', 'view') ? (
                <button
                  type="button"
                  onClick={() => selectSection('settings')}
                  aria-label={bi('Pengaturan Sistem', 'System Settings')}
                  className="hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] text-[#28643B] hover:bg-[#DDF2C5] cursor-pointer"
                >
                  <Settings className="h-4 w-4" />
                </button>
              ) : null}

              <div className="flex items-center gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-2 sm:px-3 py-1.5">
                <div className="text-right hidden sm:block">
                  <p className="text-xs font-bold text-[#17211B]">{user.fullName}</p>
                  <p className="text-[10px] font-semibold text-[#28643B]">
                    {formatRoleLabel(user.roleCode, user.roleLabel, language)}
                  </p>
                </div>
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#28643B] text-xs font-bold text-[#FFFFFF]">
                  {user.fullName.charAt(0).toUpperCase()}
                </span>
              </div>
            </div>
          </div>

          {/* Collapsible Mobile Search Bar */}
          {mobileSearchOpen ? (
            <div className="border-t border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2.5 md:hidden">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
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
                  className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-sm text-[#17211B] focus:border-[#28643B] focus:bg-[#FFFFFF] focus:outline-none"
                />
                {searchOpen && searchResults.length > 0 ? (
                  <div className="mt-1.5 max-h-64 overflow-y-auto rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-1.5 shadow-lg">
                    {searchResults.map((res, idx) => (
                      <button
                        key={`mob-${res.id}-${idx}`}
                        type="button"
                        onClick={() => selectSection(res.targetSection)}
                        className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left hover:bg-[#DDF2C5] cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="truncate text-xs font-semibold text-[#17211B]">{res.title}</p>
                          <p className="truncate text-[11px] text-[#5A695E]">{res.subtitle}</p>
                        </div>
                        <span className="shrink-0 rounded bg-[#F1F3F2] px-2 py-0.5 text-[10px] font-bold text-[#28643B]">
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
        <div className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {currentId === 'overview' ? (
            <div className="space-y-6">
              {user?.roleCode === 'super_admin' && dbDiagnostics ? (
                <div data-testid="superadmin-database-status-card">
                  <Card padding="md">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-[#28643B]">
                          {bi('Infrastruktur Internal · Super Admin', 'Internal Infrastructure · Super Admin')}
                        </p>
                        <h2 className="font-display text-sm font-bold text-[#17211B]">
                          {bi(
                            'Status Koneksi Database & Autentikasi Turso',
                            'Turso Database & Authentication Connection Status'
                          )}
                        </h2>
                      </div>
                      <span className="font-mono text-[11px] text-[#5A695E]">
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
              <AdminOverviewView onNavigateSection={selectSection} />
            </div>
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
            <AdminGovernanceSystemView
              mode={currentId as 'audit_logs' | 'notifications' | 'settings'}
              isSuperAdmin={isSuperAdmin}
              onNotificationsChanged={loadPermissions}
            />
          ) : null}
        </div>
      </div>

      {/* Mobile 5-Item Bottom Navigation for Enterprise Admin */}
      <nav
        aria-label={bi('Navigasi seluler admin', 'Enterprise mobile navigation')}
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[#DCE8D0] bg-[#FFFFFF]/95 backdrop-blur-md shadow-[0_-4px_18px_rgba(23,75,61,0.08)] no-print"
      >
        <div className="mx-auto grid h-[60px] max-w-lg grid-cols-5 items-center px-1.5">
          {[
            {
              key: 'overview',
              label: bi('Ringkasan', 'Summary'),
              active: currentId === 'overview',
              onClick: () => selectSection('overview'),
              Icon: LayoutDashboard,
            },
            {
              key: 'orders',
              label: bi('Pesanan', 'Orders'),
              active: currentId === 'orders' || currentId === 'fulfillment',
              onClick: () => selectSection('orders'),
              Icon: ShoppingCart,
            },
            {
              key: 'pricing',
              label: bi('Harga', 'Pricing'),
              active: currentId.startsWith('pricing_') || currentId === 'products',
              onClick: () =>
                selectSection(canDo('pricing_management', 'view') ? 'pricing_master' : 'products'),
              Icon: Tag,
            },
            {
              key: 'finance',
              label: bi('Keuangan', 'Finance'),
              active:
                currentId === 'finance' ||
                currentId === 'commissions' ||
                currentId === 'settlements',
              onClick: () =>
                selectSection(canDo('finance', 'view') ? 'finance' : 'reports'),
              Icon: Wallet,
            },
            {
              key: 'menu',
              label: bi('Menu', 'Menu'),
              active: mobileDrawerOpen,
              onClick: () => setMobileDrawerOpen(true),
              Icon: Menu,
            },
          ].map(({ key, label, active, onClick, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={onClick}
              aria-current={active ? 'page' : undefined}
              className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-[12px] px-1 text-[11px] transition-colors cursor-pointer ${
                active
                  ? 'bg-[#EAF6E5] text-[#174B3D] font-bold'
                  : 'text-[#5A695E] hover:bg-[#FAFFF4] font-medium'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              <span className="truncate max-w-full leading-none">{label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
