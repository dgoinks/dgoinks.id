import {
  AlertOctagon,
  ArrowRightLeft,
  BarChart3,
  Bell,
  Boxes,
  ChevronRight,
  ClipboardCheck,
  Clock,
  CreditCard,
  FileText,
  Handshake,
  HelpCircle,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Receipt,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Truck,
  User,
  Users,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatHubOperationalStatusLabel,
  type HubMenuPermissions,
} from '../../shared/dgoinksHub';
import type { AppRoute, AuthenticatedUser } from '../../shared/ecosystem';
import {
  getAuthorizedHubFullMenus,
  resolveHubMobileNavTabForView,
  type HubExtendedViewKey,
  type HubMobileNavTabKey,
} from '../../shared/hubMobileDashboard';
import type { WorkspaceMembershipOption } from '../../shared/unifiedPartnership';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';
import {
  HubCatalogPanel,
  HubDashboardPanel,
  HubMemberCardPanel,
  HubProfilePanel,
} from './hub/HubOverviewProfilePanels';
import {
  HubGoodsReceivingPanel,
  HubInventoryPanel,
  HubProcurementPanel,
  HubStockMovementsPanel,
  HubStockOpnamePanel,
} from './hub/HubWarehousePanels';
import {
  HubDeliveryOrdersPanel,
  HubIncomingOrdersPanel,
  HubPickupPointPanel,
} from './hub/HubFulfillmentPosPanels';
import { HubPosCashierView } from './hub/HubPosCashierView';
import { HubTransactionsHistoryPanel } from './hub/HubTransactionsHistoryPanel';
import {
  HubCustomersPanel,
  HubHelpCenterPanel,
  HubNotificationsPanel,
  HubReportsPanel,
  HubResellersServedPanel,
} from './hub/HubRelationsReportsPanels';

const HUB_VIEW_ICONS: Record<HubExtendedViewKey, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  hub_profile: Store,
  member_card: CreditCard,
  catalog: Package,
  stock_procurement: ShoppingBag,
  purchase_order_history: History,
  goods_receiving: PackageCheck,
  inventory: Warehouse,
  stock_movements: RefreshCw,
  stock_opname: ClipboardCheck,
  incoming_orders: FileText,
  fulfillment: Boxes,
  pickup_point: QrCode,
  delivery_orders: Truck,
  pos: ShoppingCart,
  transactions: Receipt,
  customers: Users,
  resellers_served: Users,
  reports: BarChart3,
  notifications: Bell,
  help_center: HelpCircle,
};

interface DgoinksHubWorkspaceProps {
  user: AuthenticatedUser;
  unreadNotifCount?: number;
  availableWorkspaces?: WorkspaceMembershipOption[];
  activeWorkspaceRole?: string;
  primaryWorkspaceRole?: string;
  initialMenu?: string;
  onUnreadNotifCountChange?: (count: number) => void;
  onSwitchWorkspace?: (roleCode: string) => void;
  onSetPrimaryWorkspace?: (roleCode: string) => void;
  onOpenPortalTab?: (
    tab: 'kemitraan_saya' | 'orders' | 'wishlist' | 'overview' | 'notifications'
  ) => void;
  onNavigate: (route: AppRoute) => void;
  onPublicDataChanged?: () => Promise<void>;
  onLogout?: () => Promise<void>;
}

export function DgoinksHubWorkspace({
  user,
  unreadNotifCount = 0,
  availableWorkspaces = [],
  activeWorkspaceRole = 'dgoinks_hub',
  primaryWorkspaceRole = 'dgoinks_hub',
  initialMenu,
  onUnreadNotifCountChange,
  onSwitchWorkspace,
  onSetPrimaryWorkspace,
  onOpenPortalTab,
  onNavigate,
  onPublicDataChanged,
  onLogout,
}: DgoinksHubWorkspaceProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusData, setStatusData] = useState<any | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardData, setDashboardData] = useState<any | null>(null);
  const [activeView, setActiveView] = useState<HubExtendedViewKey | 'account_hub'>(() =>
    initialMenu ? (initialMenu as HubExtendedViewKey) : 'dashboard'
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [liveUnreadCount, setLiveUnreadCount] = useState(unreadNotifCount);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLiveUnreadCount(unreadNotifCount);
  }, [unreadNotifCount]);

  useEffect(() => {
    if (initialMenu) {
      setActiveView(initialMenu as HubExtendedViewKey);
    }
  }, [initialMenu]);

  const loadWorkspace = useCallback(async () => {
    setStatusLoading(true);
    setError(null);
    try {
      const stRes = await apiFetch('/api/hub/me/status', { credentials: 'same-origin' });
      const stJson = await stRes.json();
      if (!stRes.ok) {
        setError(stJson.message ?? 'Gagal memuat status DGOINKS Hub.');
        return;
      }
      setStatusData(stJson);

      const perms: HubMenuPermissions = stJson.permissions ?? {};
      const hp = stJson.hubProfile ?? {};
      const authorized = getAuthorizedHubFullMenus({
        permissions: perms,
        serviceFlags: {
          pickupEnabled: Boolean(hp.pickupEnabled),
          deliveryEnabled: Boolean(hp.deliveryEnabled),
          dropshipEnabled: Boolean(hp.dropshipEnabled),
          posEnabled: Boolean(hp.posEnabled),
        },
      });
      setActiveView((prev) => {
        if (prev === 'account_hub') return 'account_hub';
        if (authorized.some((m) => m.viewKey === prev)) return prev;
        return authorized[0]?.viewKey ?? 'hub_profile';
      });

      if (stJson.canOperate && perms.dashboard !== false) {
        setDashboardLoading(true);
        try {
          const dashRes = await apiFetch('/api/hub/dashboard', { credentials: 'same-origin' });
          const dashJson = await dashRes.json();
          if (dashRes.ok) {
            setDashboardData(dashJson);
            if (typeof dashJson.unreadNotificationsCount === 'number') {
              setLiveUnreadCount(dashJson.unreadNotificationsCount);
              onUnreadNotifCountChange?.(dashJson.unreadNotificationsCount);
            }
          }
        } finally {
          setDashboardLoading(false);
        }
      } else {
        setDashboardData(null);
      }
    } catch {
      setError('Tidak dapat terhubung ke layanan DGOINKS Hub.');
    } finally {
      setStatusLoading(false);
    }
  }, [onUnreadNotifCountChange]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const refreshDashboardOnly = useCallback(async () => {
    if (!statusData?.canOperate) return;
    if (statusData?.permissions?.dashboard === false) return;
    const res = await apiFetch('/api/hub/dashboard', { credentials: 'same-origin' });
    const json = await res.json();
    if (res.ok) {
      setDashboardData(json);
      if (typeof json.unreadNotificationsCount === 'number') {
        setLiveUnreadCount(json.unreadNotificationsCount);
        onUnreadNotifCountChange?.(json.unreadNotificationsCount);
      }
    }
  }, [statusData, onUnreadNotifCountChange]);

  const handleProfileSaved = async () => {
    await loadWorkspace();
    if (onPublicDataChanged) await onPublicDataChanged();
  };

  const navigateView = (view: HubExtendedViewKey | 'account_hub') => {
    setActiveView(view);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  if (statusLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAF8] px-4 py-8">
        <div className="mx-auto max-w-4xl">
          <Card padding="lg" className="border-[#E7EBE8]">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
                <Store className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="font-display text-sm font-bold text-[#171A18]">
                  Memuat Dashboard DGOINKS Hub
                </p>
                <p className="text-xs text-[#68716B]">
                  Menyiapkan ringkasan pesanan, inventori, dan kasir POS...
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#F8FAF8] px-4 py-8">
        <div className="mx-auto max-w-xl">
          <Card padding="lg" className="border-[#F4CCD1] bg-[#FCEEEF]">
            <p className="text-sm font-semibold text-[#9F303F]">{error}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void loadWorkspace()}>
                Coba Muat Ulang
              </Button>
              {onLogout ? (
                <Button variant="ghost" size="sm" onClick={() => void onLogout()}>
                  Keluar Akun
                </Button>
              ) : null}
            </div>
          </Card>
        </div>
      </div>
    );
  }

  const opStatus = statusData?.operationalStatus ?? 'CUSTOMER';
  const hp = statusData?.hubProfile ?? {};
  const pp = statusData?.partnerProfile ?? user.partnerProfile ?? {};
  const permissions: HubMenuPermissions = statusData?.permissions ?? {};

  if (opStatus === 'SUSPENDED' || opStatus === 'TERMINATED') {
    return (
      <div className="min-h-screen bg-[#F8FAF8] px-4 py-8">
        <div className="mx-auto max-w-2xl space-y-4">
          <Card padding="lg" className="border-[#F4CCD1] bg-[#FCEEEF]" data-testid="hub-blocked-state">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertOctagon className="h-6 w-6 shrink-0 text-[#9F303F]" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-xl font-bold text-[#9F303F]">
                    {opStatus === 'SUSPENDED'
                      ? 'Operasional DGOINKS Hub Dinonaktifkan Sementara'
                      : 'Kemitraan DGOINKS Hub Telah Dihentikan'}
                  </h2>
                  <p className="mt-1 text-sm text-[#171A18]">
                    {pp.businessName || 'DGOINKS Hub'} ({pp.partnerCode || '-'}) · Member ID{' '}
                    <span className="font-mono font-semibold">{user.memberId}</span>
                  </p>
                  {hp.statusReason ? (
                    <p className="mt-2 rounded-[10px] border border-[#F4CCD1] bg-[#FFFFFF] p-3 text-xs text-[#9F303F]">
                      Alasan Resmi Admin: {hp.statusReason}
                    </p>
                  ) : null}
                </div>
              </div>
              <StatusBadge tone="error" label={formatHubOperationalStatusLabel(opStatus)} />
            </div>
            {onLogout ? (
              <div className="mt-5 border-t border-[#F4CCD1] pt-3">
                <Button variant="outline" size="sm" onClick={() => void onLogout()}>
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Keluar Akun</span>
                </Button>
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    );
  }

  if (opStatus === 'APPROVED' && !statusData?.canOperate) {
    return (
      <div className="min-h-screen bg-[#F8FAF8] px-3.5 py-6 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-5" data-testid="hub-preactivation-setup">
          <Card padding="lg" className="border-[#D8C49A] bg-[#FFF5DD]/70">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <Clock className="mt-0.5 h-6 w-6 shrink-0 text-[#664A12]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#664A12]">
                    Tahap Persiapan Operasional Hub · {user.memberId}
                  </p>
                  <h2 className="mt-1 font-display text-xl font-bold text-[#171A18]">
                    Menunggu Aktivasi Resmi Administrator (ACTIVE)
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#664A12]">
                    Pengajuan DGOINKS Hub Anda telah disetujui dengan kode{' '}
                    <strong className="font-mono">{pp.partnerCode}</strong>. Lengkapi alamat operasional,
                    jam layanan pickup, area cakupan, dan rekening/QRIS di bawah ini agar
                    Administrator dapat mengaktifkan status Hub ke ACTIVE.
                  </p>
                </div>
              </div>
              <StatusBadge tone="warning" label={formatHubOperationalStatusLabel(opStatus)} />
            </div>
            {onLogout ? (
              <div className="mt-4 flex justify-end">
                <Button variant="outline" size="sm" onClick={() => void onLogout()}>
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Keluar Akun</span>
                </Button>
              </div>
            ) : null}
          </Card>

          <HubProfilePanel statusData={statusData} onSaved={handleProfileSaved} />
        </div>
      </div>
    );
  }

  const serviceFlags = {
    pickupEnabled: Boolean(hp.pickupEnabled),
    deliveryEnabled: Boolean(hp.deliveryEnabled),
    dropshipEnabled: Boolean(hp.dropshipEnabled),
    posEnabled: Boolean(hp.posEnabled),
    resellerStockSaleEnabled: Boolean(hp.resellerStockSaleEnabled),
    cashPaymentEnabled: Boolean(hp.cashPaymentEnabled),
    trainingCenterEnabled: Boolean(hp.trainingCenterEnabled),
  };

  const authorizedMenus = getAuthorizedHubFullMenus({
    permissions,
    serviceFlags,
  });

  const currentView: HubExtendedViewKey | 'account_hub' =
    activeView === 'account_hub'
      ? 'account_hub'
      : authorizedMenus.some((m) => m.viewKey === activeView)
        ? activeView
        : authorizedMenus[0]?.viewKey ?? 'hub_profile';

  const activeMobileTab: HubMobileNavTabKey =
    currentView === 'account_hub' ? 'akun' : resolveHubMobileNavTabForView(currentView);

  const identity = dashboardData?.identity ?? {
    hubCode: pp.partnerCode,
    hubName: pp.businessName || 'DGOINKS Hub',
    memberId: user.memberId,
    ownerName: pp.contactPerson || user.fullName,
    address: hp.streetAddress || pp.publicAddress || pp.cityProvince || '-',
    serviceArea: hp.serviceArea || pp.cityProvince || 'Wilayah Operasional Hub',
    operationalStatus: opStatus,
    verificationStatus: pp.verificationStatus || 'approved',
  };

  const kpis = dashboardData?.kpis ?? {};
  const pendingOrdersBadge = Number(kpis.ordersAwaitingProcessing ?? 0);
  const lowStockBadge = Number(kpis.lowStockProductsCount ?? 0);

  const initials = (identity.ownerName || user.fullName || 'HUB')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p: string) => p[0]?.toUpperCase() ?? '')
    .join('');

  const menuGroups: Array<{
    key: 'main' | 'orders_pos' | 'stock_procurement' | 'relations_support';
    title: string;
  }> = [
    { key: 'main', title: 'UTAMA' },
    { key: 'orders_pos', title: 'PESANAN & KASIR POS' },
    { key: 'stock_procurement', title: 'STOK & PENGADAAN PUSAT' },
    { key: 'relations_support', title: 'RELASI, LAPORAN & BANTUAN' },
  ];

  const mobileOrderSubTabs: Array<{ viewKey: HubExtendedViewKey; label: string }> = (
    [
      { viewKey: 'incoming_orders', label: 'Semua Pesanan' },
      { viewKey: 'fulfillment', label: 'Fulfillment' },
      ...(serviceFlags.pickupEnabled
        ? [{ viewKey: 'pickup_point' as HubExtendedViewKey, label: 'Pickup (PKP)' }]
        : []),
      ...(serviceFlags.deliveryEnabled || serviceFlags.dropshipEnabled
        ? [{ viewKey: 'delivery_orders' as HubExtendedViewKey, label: 'Pengiriman' }]
        : []),
      { viewKey: 'transactions', label: 'Riwayat Transaksi' },
    ] as Array<{ viewKey: HubExtendedViewKey; label: string }>
  ).filter((t) => authorizedMenus.some((m) => m.viewKey === t.viewKey));

  const mobileStockSubTabs: Array<{ viewKey: HubExtendedViewKey; label: string }> = (
    [
      { viewKey: 'inventory', label: 'Inventori Hub' },
      { viewKey: 'stock_procurement', label: 'Pengadaan Pusat' },
      { viewKey: 'goods_receiving', label: 'Penerimaan (GRN)' },
      { viewKey: 'purchase_order_history', label: 'Riwayat PO' },
      { viewKey: 'stock_opname', label: 'Stock Opname' },
      { viewKey: 'stock_movements', label: 'Mutasi Stok' },
      { viewKey: 'catalog', label: 'Katalog Produk' },
    ] as Array<{ viewKey: HubExtendedViewKey; label: string }>
  ).filter((t) => authorizedMenus.some((m) => m.viewKey === t.viewKey));

  const mobileBottomNavItems: Array<{
    tab: HubMobileNavTabKey;
    label: string;
    targetView: HubExtendedViewKey | 'account_hub';
    Icon: typeof Home;
    badge?: number;
  }> = [
    {
      tab: 'beranda',
      label: 'Beranda',
      targetView: authorizedMenus.some((m) => m.viewKey === 'dashboard')
        ? 'dashboard'
        : authorizedMenus[0]?.viewKey ?? 'account_hub',
      Icon: Home,
    },
    {
      tab: 'pesanan',
      label: 'Pesanan',
      targetView: 'incoming_orders',
      Icon: ShoppingBag,
      badge: pendingOrdersBadge > 0 ? pendingOrdersBadge : undefined,
    },
    {
      tab: 'pos',
      label: 'POS',
      targetView: serviceFlags.posEnabled ? 'pos' : 'transactions',
      Icon: ShoppingCart,
    },
    {
      tab: 'stok',
      label: 'Stok',
      targetView: 'inventory',
      Icon: Warehouse,
      badge: lowStockBadge > 0 ? lowStockBadge : undefined,
    },
    {
      tab: 'akun',
      label: 'Akun',
      targetView: 'account_hub',
      Icon: User,
      badge: liveUnreadCount > 0 ? liveUnreadCount : undefined,
    },
  ];

  const renderServiceDisabledNotice = (serviceLabel: string) => (
    <Card padding="lg" className="border-[#D8C49A] bg-[#FFF5DD]/70">
      <h3 className="font-display text-base font-bold text-[#664A12]">
        Layanan {serviceLabel} Tidak Aktif
      </h3>
      <p className="mt-1 text-xs text-[#664A12]">
        Fitur layanan {serviceLabel} untuk DGOINKS Hub ini saat ini dinonaktifkan oleh Administrator
        pusat PT AINK JAYA SEJAHTERA. Hubungi administrator apabila perlu pengaktifan layanan.
      </p>
    </Card>
  );

  const getBadgeForMenu = (viewKey: HubExtendedViewKey): number | undefined => {
    if (viewKey === 'notifications' && liveUnreadCount > 0) return liveUnreadCount;
    if (viewKey === 'incoming_orders' && pendingOrdersBadge > 0) return pendingOrdersBadge;
    if (viewKey === 'inventory' && lowStockBadge > 0) return lowStockBadge;
    return undefined;
  };

  return (
    <div
      className="min-h-screen bg-[#F8FAF8] text-[#171A18] pb-[88px] lg:pb-10"
      data-testid="dgoinks-hub-workspace"
    >
      {/* Mobile-First Compact Sticky App Bar (< lg; desktop uses global Header) */}
      <header className="sticky top-0 z-30 border-b border-[#E7EBE8] bg-[#F8FAF8]/95 backdrop-blur-md lg:hidden no-print">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3.5 sm:px-6">
          <button
            type="button"
            onClick={() => navigateView('dashboard')}
            className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
            aria-label="Beranda DGOINKS Hub"
          >
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#174B3D] font-display text-base font-bold text-[#8FD85B]">
              D
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-sm font-bold text-[#171A18] truncate">
                  {identity.hubName}
                </span>
                <span className="inline-flex shrink-0 items-center rounded-[6px] border border-[#B9DBA0] bg-[#EAF6E5] px-1.5 py-0.5 text-[10px] font-bold text-[#174B3D]">
                  {identity.operationalStatus === 'ACTIVE' ? 'AKTIF' : identity.operationalStatus}
                </span>
              </div>
              <p className="text-[11px] text-[#68716B] truncate">
                {identity.serviceArea || identity.hubCode}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => navigateView('notifications')}
              aria-label="Notifikasi Hub"
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <Bell className="h-[20px] w-[20px]" strokeWidth={1.9} aria-hidden="true" />
              {liveUnreadCount > 0 ? (
                <span className="absolute right-1.5 top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                  {liveUnreadCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => navigateView('account_hub')}
              aria-label="Menu Lengkap & Akun Hub"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#174B3D] font-display text-[11px] font-bold text-[#FFFFFF]">
                {initials || 'HB'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <div className="mx-auto max-w-7xl px-3.5 pt-3.5 sm:px-6 sm:pt-5 lg:px-8">
        {/* Mobile Contextual Sub-Tabs when inside Pesanan or Stok group */}
        {activeMobileTab === 'pesanan' && mobileOrderSubTabs.length > 1 ? (
          <div className="mb-3.5 flex gap-1.5 overflow-x-auto pb-1 lg:hidden no-print">
            {mobileOrderSubTabs.map((t) => {
              const active = currentView === t.viewKey;
              return (
                <button
                  key={t.viewKey}
                  type="button"
                  onClick={() => navigateView(t.viewKey)}
                  className={`inline-flex min-h-[40px] shrink-0 items-center rounded-[12px] border px-3.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                      : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:border-[#8FD85B]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        ) : null}

        {activeMobileTab === 'stok' && mobileStockSubTabs.length > 1 ? (
          <div className="mb-3.5 flex gap-1.5 overflow-x-auto pb-1 lg:hidden no-print">
            {mobileStockSubTabs.map((t) => {
              const active = currentView === t.viewKey;
              return (
                <button
                  key={t.viewKey}
                  type="button"
                  onClick={() => navigateView(t.viewKey)}
                  className={`inline-flex min-h-[40px] shrink-0 items-center rounded-[12px] border px-3.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                      : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:border-[#8FD85B]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          {/* Desktop Collapsible Sidebar (hidden on mobile; mobile uses 5-tab bottom bar + Menu Lengkap) */}
          <aside
            className={`hidden shrink-0 lg:block no-print transition-all duration-200 ${
              sidebarCollapsed ? 'w-[76px]' : 'w-[264px]'
            }`}
          >
            <div className="sticky top-[76px] space-y-3 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
              {/* Compact Hub Header inside Desktop Sidebar */}
              <div className="flex items-center justify-between gap-2 border-b border-[#E7EBE8] pb-3">
                {!sidebarCollapsed ? (
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-[6px] bg-[#EAF6E5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#174B3D]">
                        {identity.hubCode}
                      </span>
                      <span className="rounded-[6px] bg-[#F8FAF8] px-1.5 py-0.5 font-mono text-[10px] text-[#68716B]">
                        {identity.memberId}
                      </span>
                    </div>
                    <p className="mt-1 font-display text-sm font-bold text-[#171A18] truncate">
                      {identity.hubName}
                    </p>
                    <p className="text-[11px] text-[#68716B] truncate">
                      {identity.serviceArea || identity.address}
                    </p>
                  </div>
                ) : (
                  <span
                    className="mx-auto inline-flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#174B3D] font-display text-xs font-bold text-[#8FD85B]"
                    title={identity.hubName}
                  >
                    {initials || 'HB'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed((c) => !c)}
                  aria-label={sidebarCollapsed ? 'Perluas sidebar Hub' : 'Perkecil sidebar Hub'}
                  title={sidebarCollapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[#E7EBE8] bg-[#F8FAF8] text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                >
                  {sidebarCollapsed ? (
                    <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {/* Grouped Authorized Navigation */}
              <nav aria-label="Menu Workspace DGOINKS Hub" className="space-y-3">
                {menuGroups.map((group) => {
                  const groupItems = authorizedMenus.filter((m) => m.group === group.key);
                  if (groupItems.length === 0) return null;
                  return (
                    <div key={group.key} className="space-y-1">
                      {!sidebarCollapsed ? (
                        <p className="px-2.5 pt-1 text-[10px] font-bold tracking-wider text-[#68716B]">
                          {group.title}
                        </p>
                      ) : null}
                      <div className="space-y-0.5">
                        {groupItems.map((m) => {
                          const Icon = HUB_VIEW_ICONS[m.viewKey] ?? LayoutDashboard;
                          const isActive = currentView === m.viewKey;
                          const badge = getBadgeForMenu(m.viewKey);
                          return (
                            <button
                              key={m.viewKey}
                              type="button"
                              data-testid={`hub-menu-${m.viewKey}`}
                              onClick={() => navigateView(m.viewKey)}
                              title={m.labelId}
                              aria-current={isActive ? 'page' : undefined}
                              className={`flex min-h-[38px] w-full items-center rounded-[11px] px-2.5 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                                sidebarCollapsed ? 'justify-center' : 'justify-between gap-2'
                              } ${
                                isActive
                                  ? 'bg-[#EAF6E5] text-[#174B3D]'
                                  : 'text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#171A18]'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2.5">
                                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                {!sidebarCollapsed ? (
                                  <span className="truncate">{m.labelId}</span>
                                ) : null}
                              </span>
                              {!sidebarCollapsed && badge ? (
                                <span className="rounded-[6px] bg-[#174B3D] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                                  {badge}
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

              {/* Workspace Switcher & Account Controls */}
              <div className="space-y-1 border-t border-[#E7EBE8] pt-3">
                {!sidebarCollapsed && availableWorkspaces.length > 1 && onSwitchWorkspace ? (
                  <div className="space-y-1 pb-1">
                    {availableWorkspaces
                      .filter((w) => w.roleCode !== activeWorkspaceRole)
                      .map((ws) => (
                        <button
                          key={ws.roleCode}
                          type="button"
                          onClick={() => onSwitchWorkspace(ws.roleCode)}
                          className="flex min-h-[38px] w-full items-center gap-2.5 rounded-[11px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 py-2 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{ws.labelId}</span>
                        </button>
                      ))}
                  </div>
                ) : null}
                {onOpenPortalTab ? (
                  <button
                    type="button"
                    onClick={() => onOpenPortalTab('kemitraan_saya')}
                    title="Kemitraan Saya"
                    className={`flex min-h-[38px] w-full items-center rounded-[11px] px-2.5 py-2 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5]/60 cursor-pointer ${
                      sidebarCollapsed ? 'justify-center' : 'gap-2.5'
                    }`}
                  >
                    <Handshake className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed ? <span>Kemitraan Saya</span> : null}
                  </button>
                ) : null}
                {onLogout ? (
                  <button
                    type="button"
                    onClick={() => void onLogout()}
                    title="Keluar Akun"
                    className={`flex min-h-[38px] w-full items-center rounded-[11px] px-2.5 py-2 text-xs font-semibold text-[#9F303F] hover:bg-[#FCEEEF] cursor-pointer ${
                      sidebarCollapsed ? 'justify-center' : 'gap-2.5'
                    }`}
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed ? <span>Keluar Akun</span> : null}
                  </button>
                ) : null}
              </div>
            </div>
          </aside>

          {/* Main Active View Content */}
          <main className="w-full min-w-0 flex-1 space-y-5">
            {/* Desktop Operational Strip */}
            <div className="hidden lg:flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] px-5 py-3.5">
              <div className="min-w-0 flex items-center gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#174B3D] font-display text-lg font-bold text-[#8FD85B]">
                  D
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-lg font-bold text-[#171A18] truncate">
                      {identity.hubName}
                    </h1>
                    <StatusBadge
                      tone={identity.operationalStatus === 'ACTIVE' ? 'success' : 'warning'}
                      label={formatHubOperationalStatusLabel(identity.operationalStatus)}
                    />
                    {statusData?.warehouse?.code ? (
                      <span className="rounded-[6px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 py-0.5 font-mono text-[11px] text-[#68716B]">
                        {statusData.warehouse.code}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs text-[#68716B]">
                    <span>
                      PJ: <strong className="text-[#171A18]">{identity.ownerName}</strong> ({identity.memberId})
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                      <span>{identity.serviceArea || identity.address}</span>
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigateView('pos')}
                >
                  <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kasir POS</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refreshDashboardOnly()}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Segarkan</span>
                </Button>
              </div>
            </div>

            {currentView === 'dashboard' ? (
              dashboardLoading && !dashboardData ? (
                <Card padding="lg" className="border-[#E7EBE8]">
                  <p className="text-xs text-[#68716B]">Memuat ringkasan KPI operasional Hub...</p>
                </Card>
              ) : (
                <HubDashboardPanel
                  dashboard={dashboardData}
                  user={user}
                  onSelectMenu={(m) => navigateView(m as HubExtendedViewKey)}
                />
              )
            ) : null}

            {currentView === 'hub_profile' ? (
              <HubProfilePanel statusData={statusData} onSaved={handleProfileSaved} />
            ) : null}

            {currentView === 'member_card' ? (
              <HubMemberCardPanel user={user} statusData={statusData} onNavigate={onNavigate} />
            ) : null}

            {currentView === 'catalog' ? <HubCatalogPanel /> : null}

            {currentView === 'stock_procurement' ? (
              <HubProcurementPanel mode="procure" onRefreshDashboard={refreshDashboardOnly} />
            ) : null}

            {currentView === 'purchase_order_history' ? (
              <HubProcurementPanel mode="history" onRefreshDashboard={refreshDashboardOnly} />
            ) : null}

            {currentView === 'goods_receiving' ? (
              <HubGoodsReceivingPanel onRefreshDashboard={refreshDashboardOnly} />
            ) : null}

            {currentView === 'inventory' ? (
              <HubInventoryPanel
                onRefreshDashboard={refreshDashboardOnly}
                onSelectMenu={(m) => navigateView(m as HubExtendedViewKey)}
              />
            ) : null}

            {currentView === 'stock_movements' ? <HubStockMovementsPanel /> : null}

            {currentView === 'stock_opname' ? (
              <HubStockOpnamePanel onRefreshDashboard={refreshDashboardOnly} />
            ) : null}

            {currentView === 'incoming_orders' || currentView === 'fulfillment' ? (
              <HubIncomingOrdersPanel
                onRefreshDashboard={refreshDashboardOnly}
                fulfillmentOnly={currentView === 'fulfillment'}
              />
            ) : null}

            {currentView === 'pickup_point' ? (
              serviceFlags.pickupEnabled ? (
                <HubPickupPointPanel onRefreshDashboard={refreshDashboardOnly} />
              ) : (
                renderServiceDisabledNotice('Pickup Point')
              )
            ) : null}

            {currentView === 'delivery_orders' ? (
              serviceFlags.deliveryEnabled || serviceFlags.dropshipEnabled ? (
                <HubDeliveryOrdersPanel
                  deliveryEnabled={serviceFlags.deliveryEnabled}
                  dropshipEnabled={serviceFlags.dropshipEnabled}
                  onRefreshDashboard={refreshDashboardOnly}
                />
              ) : (
                renderServiceDisabledNotice('Pengiriman & Dropship Hub')
              )
            ) : null}

            {currentView === 'pos' ? (
              serviceFlags.posEnabled ? (
                <HubPosCashierView
                  cashPaymentEnabled={serviceFlags.cashPaymentEnabled}
                  hubName={identity.hubName}
                  hubCode={identity.hubCode}
                  cashierName={user.fullName || identity.ownerName}
                  unreadNotificationsCount={liveUnreadCount}
                  onOpenNotifications={() => navigateView('notifications')}
                  onRefreshDashboard={refreshDashboardOnly}
                  onSelectMenu={(m) => navigateView(m as HubExtendedViewKey)}
                />
              ) : (
                renderServiceDisabledNotice('POS / Penjualan Langsung Hub')
              )
            ) : null}

            {currentView === 'transactions' ? (
              <HubTransactionsHistoryPanel onRefreshDashboard={refreshDashboardOnly} />
            ) : null}

            {currentView === 'customers' ? <HubCustomersPanel /> : null}

            {currentView === 'resellers_served' ? <HubResellersServedPanel /> : null}

            {currentView === 'reports' ? <HubReportsPanel /> : null}

            {currentView === 'notifications' ? (
              <HubNotificationsPanel
                onUnreadChange={(cnt) => {
                  setLiveUnreadCount(cnt);
                  onUnreadNotifCountChange?.(cnt);
                }}
              />
            ) : null}

            {currentView === 'help_center' ? <HubHelpCenterPanel /> : null}

            {/* Akun & Menu Lengkap View (Mobile + Desktop Menu Launcher) */}
            {currentView === 'account_hub' ? (
              <div className="space-y-4" data-testid="hub-account-menu-lengkap">
                {/* Identity Summary Card */}
                <Card padding="lg" className="border-[#E7EBE8] bg-[#FFFFFF]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#174B3D] font-display text-sm font-bold text-[#8FD85B]">
                        {initials || 'HB'}
                      </span>
                      <div className="min-w-0">
                        <h2 className="font-display text-base font-bold text-[#171A18] truncate">
                          {identity.hubName}
                        </h2>
                        <p className="text-xs text-[#68716B] truncate">
                          {identity.ownerName} ·{' '}
                          <span className="font-mono font-semibold text-[#174B3D]">
                            {identity.hubCode}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#68716B] truncate">
                          Member ID <span className="font-mono">{identity.memberId}</span> ·{' '}
                          {identity.serviceArea || identity.address}
                        </p>
                      </div>
                    </div>
                    <StatusBadge
                      tone={identity.operationalStatus === 'ACTIVE' ? 'success' : 'warning'}
                      label={formatHubOperationalStatusLabel(identity.operationalStatus)}
                    />
                  </div>
                </Card>

                {/* Multi-Workspace Switcher when member holds multiple roles */}
                {availableWorkspaces.length > 1 && onSwitchWorkspace ? (
                  <Card padding="lg" className="border-[#DCE8D0] bg-[#FAFFF4] space-y-2.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-[#174B3D]">
                      Ganti Workspace Akun Anda
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {availableWorkspaces.map((ws) => {
                        const isCur = ws.roleCode === activeWorkspaceRole;
                        const isPrimary = ws.roleCode === primaryWorkspaceRole;
                        return (
                          <div
                            key={ws.roleCode}
                            className={`flex items-center justify-between gap-2 rounded-[14px] border p-3 ${
                              isCur
                                ? 'border-[#174B3D] bg-[#FFFFFF]'
                                : 'border-[#E7EBE8] bg-[#FFFFFF]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => onSwitchWorkspace(ws.roleCode)}
                              className="flex min-h-[40px] flex-1 items-center gap-2 text-left cursor-pointer min-w-0"
                            >
                              <ArrowRightLeft
                                className="h-4 w-4 shrink-0 text-[#174B3D]"
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#171A18] truncate">
                                  {ws.labelId}
                                </p>
                                <p className="text-[11px] text-[#68716B]">
                                  {isCur ? 'Sedang Aktif' : 'Ketuk untuk buka'}
                                </p>
                              </div>
                            </button>
                            {onSetPrimaryWorkspace ? (
                              <button
                                type="button"
                                onClick={() => onSetPrimaryWorkspace(ws.roleCode)}
                                aria-label={`Jadikan ${ws.labelId} utama`}
                                title="Jadikan workspace default saat masuk"
                                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border cursor-pointer ${
                                  isPrimary
                                    ? 'border-[#8FD85B] bg-[#EAF6E5] text-[#174B3D]'
                                    : 'border-[#E7EBE8] text-[#68716B] hover:text-[#174B3D]'
                                }`}
                              >
                                <Star
                                  className="h-4 w-4"
                                  fill={isPrimary ? 'currentColor' : 'none'}
                                  aria-hidden="true"
                                />
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                ) : null}

                {/* Menu Lengkap Grouped Grid */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2">
                      <Menu className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                      <span>Menu Lengkap Operasional DGOINKS Hub</span>
                    </h3>
                    <span className="text-[11px] font-semibold text-[#68716B] tabular-nums">
                      {authorizedMenus.length} menu aktif
                    </span>
                  </div>

                  {menuGroups.map((group) => {
                    const groupItems = authorizedMenus.filter((m) => m.group === group.key);
                    if (groupItems.length === 0) return null;
                    return (
                      <Card key={group.key} padding="lg" className="border-[#E7EBE8] space-y-2.5">
                        <p className="text-[11px] font-bold tracking-wider text-[#68716B]">
                          {group.title}
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {groupItems.map((m) => {
                            const Icon = HUB_VIEW_ICONS[m.viewKey] ?? LayoutDashboard;
                            const badge = getBadgeForMenu(m.viewKey);
                            return (
                              <button
                                key={m.viewKey}
                                type="button"
                                data-testid={`hub-fullmenu-${m.viewKey}`}
                                onClick={() => navigateView(m.viewKey)}
                                className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 py-2.5 text-left transition-colors hover:border-[#8FD85B] hover:bg-[#EAF6E5]/55 cursor-pointer"
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#FFFFFF] border border-[#E7EBE8] text-[#174B3D]">
                                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-[#171A18] truncate">
                                      {m.labelId}
                                    </p>
                                    <p className="text-[11px] text-[#68716B] line-clamp-1">
                                      {m.descId}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {badge ? (
                                    <span className="rounded-full bg-[#174B3D] px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                                      {badge}
                                    </span>
                                  ) : null}
                                  <ChevronRight className="h-4 w-4 text-[#68716B]" aria-hidden="true" />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </Card>
                    );
                  })}
                </div>

                {/* Portal Links & Sign Out */}
                <Card padding="lg" className="border-[#E7EBE8] space-y-2.5">
                  {onOpenPortalTab ? (
                    <button
                      type="button"
                      onClick={() => onOpenPortalTab('kemitraan_saya')}
                      className="flex min-h-[48px] w-full items-center justify-between rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-4 py-2.5 text-xs font-bold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <Handshake className="h-4 w-4" aria-hidden="true" />
                        <span>Kemitraan Saya (Status & Riwayat Pengajuan)</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#68716B]" aria-hidden="true" />
                    </button>
                  ) : null}
                  {onLogout ? (
                    <button
                      type="button"
                      onClick={() => void onLogout()}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] border border-[#F4CCD1] bg-[#FCEEEF] px-4 py-2.5 text-xs font-bold text-[#9F303F] hover:bg-[#FCEEEF]/80 cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>Keluar dari Akun DGOINKS</span>
                    </button>
                  ) : null}
                </Card>
              </div>
            ) : null}
          </main>
        </div>
      </div>

      {/* Fixed 5-Tab Mobile Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Navigasi Bawah DGOINKS Hub"
        data-testid="hub-mobile-bottom-nav"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E7EBE8] bg-[#FFFFFF]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden no-print"
      >
        <div className="mx-auto grid h-[64px] max-w-lg grid-cols-5 items-center px-1.5">
          {mobileBottomNavItems.map(({ tab, label, targetView, Icon, badge }) => {
            const isActive = activeMobileTab === tab;
            const isPosCenter = tab === 'pos';
            return (
              <button
                key={tab}
                type="button"
                data-testid={`hub-bottom-tab-${tab}`}
                onClick={() => navigateView(targetView)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-[12px] px-1 transition-colors cursor-pointer ${
                  isPosCenter
                    ? isActive
                      ? 'bg-[#174B3D] text-[#8FD85B]'
                      : 'bg-[#EAF6E5] text-[#174B3D]'
                    : isActive
                      ? 'text-[#174B3D] font-bold'
                      : 'text-[#68716B] hover:text-[#171A18] font-medium'
                }`}
              >
                <div className="relative">
                  <Icon
                    className="h-5 w-5"
                    strokeWidth={isActive || isPosCenter ? 2.2 : 1.75}
                    aria-hidden="true"
                  />
                  {badge ? (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[9px] font-bold tabular-nums text-[#8FD85B]">
                      {badge > 99 ? '99+' : badge}
                    </span>
                  ) : null}
                </div>
                <span className="max-w-full truncate text-[11px] leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
