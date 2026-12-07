import {
  AlertOctagon,
  BarChart3,
  Bell,
  ClipboardCheck,
  Clock,
  CreditCard,
  FileText,
  HelpCircle,
  History,
  LayoutDashboard,
  MapPin,
  Package,
  PackageCheck,
  QrCode,
  Receipt,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  HUB_MENU_DEFINITIONS,
  formatHubOperationalStatusLabel,
  type HubMenuKey,
  type HubMenuPermissions,
} from '../../shared/dgoinksHub';
import type { AppRoute, AuthenticatedUser } from '../../shared/ecosystem';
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
  HubPosPanel,
  HubTransactionsPanel,
} from './hub/HubFulfillmentPosPanels';
import {
  HubCustomersPanel,
  HubHelpCenterPanel,
  HubNotificationsPanel,
  HubReportsPanel,
} from './hub/HubRelationsReportsPanels';

const HUB_MENU_ICONS: Record<HubMenuKey, typeof LayoutDashboard> = {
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
  pickup_point: QrCode,
  delivery_orders: Truck,
  pos: ShoppingCart,
  transactions: Receipt,
  customers: Users,
  reports: BarChart3,
  notifications: Bell,
  help_center: HelpCircle,
};

interface DgoinksHubWorkspaceProps {
  user: AuthenticatedUser;
  onNavigate: (route: AppRoute) => void;
  onPublicDataChanged?: () => Promise<void>;
}

export function DgoinksHubWorkspace({
  user,
  onNavigate,
  onPublicDataChanged,
}: DgoinksHubWorkspaceProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusData, setStatusData] = useState<any | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardData, setDashboardData] = useState<any | null>(null);
  const [activeMenu, setActiveMenu] = useState<HubMenuKey>('dashboard');
  const [error, setError] = useState<string | null>(null);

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
      const allowedMenus = HUB_MENU_DEFINITIONS.filter((m) => perms[m.key] !== false);
      setActiveMenu((prev) =>
        allowedMenus.some((m) => m.key === prev)
          ? prev
          : allowedMenus[0]?.key ?? 'hub_profile'
      );

      if (stJson.canOperate && perms.dashboard !== false) {
        setDashboardLoading(true);
        try {
          const dashRes = await apiFetch('/api/hub/dashboard', { credentials: 'same-origin' });
          const dashJson = await dashRes.json();
          if (dashRes.ok) {
            setDashboardData(dashJson);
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
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const refreshDashboardOnly = useCallback(async () => {
    if (!statusData?.canOperate) return;
    if (statusData?.permissions?.dashboard === false) return;
    const res = await apiFetch('/api/hub/dashboard', { credentials: 'same-origin' });
    const json = await res.json();
    if (res.ok) setDashboardData(json);
  }, [statusData]);

  const handleProfileSaved = async () => {
    await loadWorkspace();
    if (onPublicDataChanged) await onPublicDataChanged();
  };

  if (statusLoading) {
    return (
      <Card padding="lg">
        <p className="text-sm text-[#68716B]">Memuat workspace operasional DGOINKS Hub...</p>
      </Card>
    );
  }

  if (error) {
    return (
      <Card padding="lg" className="border-[#F4CCD1] bg-[#FCEEEF]">
        <p className="text-sm font-medium text-[#9F303F]">{error}</p>
        <div className="mt-3">
          <Button variant="outline" size="sm" onClick={loadWorkspace}>
            Coba Muat Ulang
          </Button>
        </div>
      </Card>
    );
  }

  const opStatus = statusData?.operationalStatus ?? 'CUSTOMER';
  const hp = statusData?.hubProfile ?? {};
  const pp = statusData?.partnerProfile ?? user.partnerProfile ?? {};
  const permissions: HubMenuPermissions = statusData?.permissions ?? {};

  // Suspended or Terminated Guard
  if (opStatus === 'SUSPENDED' || opStatus === 'TERMINATED') {
    return (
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
      </Card>
    );
  }

  // Approved but Waiting for Admin Activation -> Pre-Activation Setup Mode
  if (opStatus === 'APPROVED' && !statusData?.canOperate) {
    return (
      <div className="space-y-6" data-testid="hub-preactivation-setup">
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
                  jam layanan pickup, area cakupan, dan kapasitas mini warehouse di bawah ini agar
                  Administrator dapat mengaktifkan status Hub ke ACTIVE.
                </p>
              </div>
            </div>
            <StatusBadge tone="warning" label={formatHubOperationalStatusLabel(opStatus)} />
          </div>
        </Card>

        <HubProfilePanel statusData={statusData} onSaved={handleProfileSaved} />
      </div>
    );
  }

  const visibleMenus = HUB_MENU_DEFINITIONS.filter((m) => permissions[m.key] !== false);
  const currentMenu = visibleMenus.some((m) => m.key === activeMenu)
    ? activeMenu
    : visibleMenus[0]?.key ?? 'hub_profile';

  const serviceFlags = {
    pickupEnabled: Boolean(hp.pickupEnabled),
    deliveryEnabled: Boolean(hp.deliveryEnabled),
    dropshipEnabled: Boolean(hp.dropshipEnabled),
    posEnabled: Boolean(hp.posEnabled),
    resellerStockSaleEnabled: Boolean(hp.resellerStockSaleEnabled),
    cashPaymentEnabled: Boolean(hp.cashPaymentEnabled),
    trainingCenterEnabled: Boolean(hp.trainingCenterEnabled),
  };

  const identity = dashboardData?.identity ?? {
    hubCode: pp.partnerCode,
    hubName: pp.businessName,
    memberId: user.memberId,
    ownerName: pp.contactPerson || user.fullName,
    address: hp.streetAddress || pp.publicAddress || pp.cityProvince || '-',
    operationalStatus: opStatus,
    verificationStatus: pp.verificationStatus || 'approved',
  };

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

  return (
    <div className="space-y-6" data-testid="dgoinks-hub-workspace">
      {/* Top DGOINKS Hub Operational Identity Header */}
      <Card padding="lg" className="border-[#E7EBE8] bg-[#FFFFFF]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#174B3D]">
              <span className="rounded-[6px] border border-[#B9DBA0] bg-[#EAF6E5] px-2 py-0.5 font-mono">
                {identity.memberId}
              </span>
              <span className="rounded-[6px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 py-0.5 font-mono text-[#171A18]">
                {identity.hubCode}
              </span>
              {statusData?.warehouse?.code ? (
                <span className="rounded-[6px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 py-0.5 font-mono text-[#68716B]">
                  Gudang {statusData.warehouse.code}
                </span>
              ) : null}
            </div>
            <h2 className="font-display text-2xl font-bold text-[#171A18] truncate">
              {identity.hubName}
            </h2>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#68716B]">
              <span>
                Penanggung Jawab: <strong className="text-[#171A18]">{identity.ownerName}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                <span>{identity.address}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              tone={identity.operationalStatus === 'ACTIVE' ? 'success' : 'warning'}
              label={`Operasional: ${formatHubOperationalStatusLabel(identity.operationalStatus)}`}
            />
            <StatusBadge
              tone={identity.verificationStatus === 'approved' ? 'success' : 'warning'}
              label={
                identity.verificationStatus === 'approved'
                  ? 'Kemitraan Terverifikasi'
                  : `Kemitraan: ${identity.verificationStatus}`
              }
            />
          </div>
        </div>

        {/* Service Flags Summary Strip */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-[#E7EBE8] pt-3 text-[11px]">
          {[
            ['Pickup Point', serviceFlags.pickupEnabled],
            ['Pengiriman Hub', serviceFlags.deliveryEnabled],
            ['Dropship', serviceFlags.dropshipEnabled],
            ['POS Kasir', serviceFlags.posEnabled],
            ['Penjualan Stok Reseller', serviceFlags.resellerStockSaleEnabled],
            ['Tunai POS', serviceFlags.cashPaymentEnabled],
            ['Training Center', serviceFlags.trainingCenterEnabled],
          ].map(([label, enabled]) => (
            <span
              key={String(label)}
              className={`rounded-[8px] border px-2.5 py-1 font-medium ${
                enabled
                  ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                  : 'border-[#E7EBE8] bg-[#F1F3F2] text-[#68716B]'
              }`}
            >
              {label}: {enabled ? 'Aktif' : 'Nonaktif'}
            </span>
          ))}
        </div>
      </Card>

      {/* Hub Sidebar Menus + Content */}
      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="min-w-0 lg:col-span-3">
          <nav
            aria-label="Menu Workspace DGOINKS Hub"
            className="flex gap-1.5 overflow-x-auto rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-2 lg:flex-col"
          >
            {visibleMenus.map((m) => {
              const Icon = HUB_MENU_ICONS[m.key];
              const isActive = currentMenu === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  data-testid={`hub-menu-${m.key}`}
                  onClick={() => setActiveMenu(m.key)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-[40px] shrink-0 items-center gap-2.5 rounded-[10px] border px-3 py-2 text-left text-xs font-medium whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-[#8FD85B] bg-[#EAF6E5] text-[#174B3D] font-semibold'
                      : 'border-transparent text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#171A18]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{m.labelId}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0 lg:col-span-9">
          {currentMenu === 'dashboard' ? (
            dashboardLoading && !dashboardData ? (
              <Card padding="lg">
                <p className="text-xs text-[#68716B]">Memuat ringkasan KPI operasional Hub...</p>
              </Card>
            ) : (
              <HubDashboardPanel
                dashboard={dashboardData}
                onSelectMenu={(m) => setActiveMenu(m as HubMenuKey)}
              />
            )
          ) : null}

          {currentMenu === 'hub_profile' ? (
            <HubProfilePanel statusData={statusData} onSaved={handleProfileSaved} />
          ) : null}

          {currentMenu === 'member_card' ? (
            <HubMemberCardPanel user={user} statusData={statusData} onNavigate={onNavigate} />
          ) : null}

          {currentMenu === 'catalog' ? <HubCatalogPanel /> : null}

          {currentMenu === 'stock_procurement' ? (
            <HubProcurementPanel mode="procure" onRefreshDashboard={refreshDashboardOnly} />
          ) : null}

          {currentMenu === 'purchase_order_history' ? (
            <HubProcurementPanel mode="history" onRefreshDashboard={refreshDashboardOnly} />
          ) : null}

          {currentMenu === 'goods_receiving' ? (
            <HubGoodsReceivingPanel onRefreshDashboard={refreshDashboardOnly} />
          ) : null}

          {currentMenu === 'inventory' ? (
            <HubInventoryPanel onRefreshDashboard={refreshDashboardOnly} />
          ) : null}

          {currentMenu === 'stock_movements' ? <HubStockMovementsPanel /> : null}

          {currentMenu === 'stock_opname' ? (
            <HubStockOpnamePanel onRefreshDashboard={refreshDashboardOnly} />
          ) : null}

          {currentMenu === 'incoming_orders' ? (
            <HubIncomingOrdersPanel onRefreshDashboard={refreshDashboardOnly} />
          ) : null}

          {currentMenu === 'pickup_point' ? (
            serviceFlags.pickupEnabled ? (
              <HubPickupPointPanel onRefreshDashboard={refreshDashboardOnly} />
            ) : (
              renderServiceDisabledNotice('Pickup Point')
            )
          ) : null}

          {currentMenu === 'delivery_orders' ? (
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

          {currentMenu === 'pos' ? (
            serviceFlags.posEnabled ? (
              <HubPosPanel
                cashPaymentEnabled={serviceFlags.cashPaymentEnabled}
                onRefreshDashboard={refreshDashboardOnly}
              />
            ) : (
              renderServiceDisabledNotice('POS / Penjualan Langsung Hub')
            )
          ) : null}

          {currentMenu === 'transactions' ? <HubTransactionsPanel /> : null}

          {currentMenu === 'customers' ? <HubCustomersPanel /> : null}

          {currentMenu === 'reports' ? <HubReportsPanel /> : null}

          {currentMenu === 'notifications' ? <HubNotificationsPanel /> : null}

          {currentMenu === 'help_center' ? <HubHelpCenterPanel /> : null}
        </div>
      </div>
    </div>
  );
}
