import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  CreditCard,
  Package,
  PackageCheck,
  PackagePlus,
  QrCode,
  Receipt,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  TrendingUp,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatHubOperationalStatusLabel,
  parseHubDeliveryCoverageAreas,
} from '../../../shared/dgoinksHub';
import {
  formatCurrencyAmount,
  type AppRoute,
  type AuthenticatedUser,
} from '../../../shared/ecosystem';
import {
  classifyHubOrderUnifiedStatus,
  getHubOrderUnifiedLabel,
  type HubActivityItem,
  type HubDailySalesPoint,
} from '../../../shared/hubMobileDashboard';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';
import { DigitalMemberCard } from '../DigitalMemberCard';
import { HubProductThumb } from './HubUiPrimitives';

export function HubDashboardPanel({
  dashboard,
  user,
  onSelectMenu,
}: {
  dashboard: any;
  user?: AuthenticatedUser;
  onSelectMenu: (menu: string) => void;
}) {
  const [showFinanceKpis, setShowFinanceKpis] = useState(false);

  const kpis = dashboard?.kpis ?? {};
  const identity = dashboard?.identity ?? {};
  const initialPackage = dashboard?.initialPackage ?? null;
  const alerts: any[] = Array.isArray(dashboard?.lowStockAlerts) ? dashboard.lowStockAlerts : [];
  const recentOrders: any[] = Array.isArray(dashboard?.recentOrders) ? dashboard.recentOrders : [];
  const dailySeries: HubDailySalesPoint[] = Array.isArray(dashboard?.dailySalesSeries)
    ? dashboard.dailySalesSeries
    : [];
  const recentActivities: HubActivityItem[] = Array.isArray(dashboard?.recentActivities)
    ? dashboard.recentActivities
    : [];
  const payProfile = dashboard?.paymentProfile ?? null;

  const ownerGreetingName =
    identity.ownerName || user?.fullName || identity.hubName || 'Mitra DGOINKS Hub';
  const salesTodayAmount = Number(kpis.salesTodayAmount ?? 0);
  const total7DaySales = dailySeries.reduce((s, d) => s + Number(d.salesAmount ?? 0), 0);
  const max7DaySales = Math.max(...dailySeries.map((d) => Number(d.salesAmount ?? 0)), 1);
  const posCountInSeries = dailySeries.reduce((s, d) => s + Number(d.ordersCount ?? 0), 0);

  // 6 Primary Operational KPI Cards required by prompt
  const primaryKpis = [
    {
      label: 'Penjualan Hari Ini',
      val: formatCurrencyAmount(salesTodayAmount, 'IDR'),
      sub: `${kpis.ordersToday ?? 0} transaksi hari ini`,
      accent: 'text-[#174B3D]',
      bgIcon: 'bg-[#EAF6E5] text-[#174B3D]',
      Icon: TrendingUp,
      tab: 'reports',
    },
    {
      label: 'Pesanan Baru',
      val: String(kpis.ordersAwaitingProcessing ?? 0),
      sub: `${kpis.paymentsPendingVerificationCount ?? 0} perlu cek bayar`,
      accent: (kpis.ordersAwaitingProcessing ?? 0) > 0 ? 'text-[#8F5810]' : 'text-[#171A18]',
      bgIcon: 'bg-[#FFF5DD] text-[#8F5810]',
      Icon: ShoppingBag,
      tab: 'incoming_orders',
    },
    {
      label: 'Sedang Diproses',
      val: String(kpis.dropshipOrdersToProcess ?? 0),
      sub: 'Kemas & kirim Hub',
      accent: 'text-[#2D5AB8]',
      bgIcon: 'bg-[#EEF4FF] text-[#2D5AB8]',
      Icon: Truck,
      tab: 'delivery_orders',
    },
    {
      label: 'Siap Diambil',
      val: String(kpis.ordersReadyForPickup ?? 0),
      sub: 'Antrean Pickup PKP',
      accent: 'text-[#174B3D]',
      bgIcon: 'bg-[#EAF6E5] text-[#174B3D]',
      Icon: QrCode,
      tab: 'pickup_point',
    },
    {
      label: 'Stok Menipis',
      val: String(kpis.lowStockProductsCount ?? 0),
      sub: `${kpis.totalHubStock ?? 0} total unit tersedia`,
      accent: (kpis.lowStockProductsCount ?? 0) > 0 ? 'text-[#9F303F]' : 'text-[#171A18]',
      bgIcon:
        (kpis.lowStockProductsCount ?? 0) > 0
          ? 'bg-[#FCEEEF] text-[#9F303F]'
          : 'bg-[#F1F3F2] text-[#174B3D]',
      Icon: AlertTriangle,
      tab: 'inventory',
    },
    {
      label: 'Pengadaan Berjalan',
      val: String(kpis.activeProcurementOrdersCount ?? 0),
      sub: 'PO ke PT AINK JAYA',
      accent: 'text-[#174B3D]',
      bgIcon: 'bg-[#EAF6E5] text-[#174B3D]',
      Icon: PackagePlus,
      tab: 'stock_procurement',
    },
  ];

  // 6 Quick Actions required by prompt
  const quickActions = [
    { label: 'Buka POS', tab: 'pos', Icon: ShoppingCart, highlight: true },
    { label: 'Pesanan Masuk', tab: 'incoming_orders', Icon: Receipt, highlight: false },
    { label: 'Cek Inventori', tab: 'inventory', Icon: Warehouse, highlight: false },
    { label: 'Buat Pengadaan', tab: 'stock_procurement', Icon: PackagePlus, highlight: false },
    { label: 'Penerimaan Barang', tab: 'goods_receiving', Icon: PackageCheck, highlight: false },
    { label: 'Laporan Penjualan', tab: 'reports', Icon: BarChart3, highlight: false },
  ];

  const financeCards = [
    {
      label: 'Total Penjualan Hub',
      val: formatCurrencyAmount(kpis.totalHubSales ?? 0, 'IDR'),
      sub: `Web: ${formatCurrencyAmount(kpis.websiteSalesTotal ?? 0, 'IDR')} · POS: ${formatCurrencyAmount(kpis.posSalesTotal ?? 0, 'IDR')}`,
      accent: 'text-[#174B3D]',
      tab: 'reports',
    },
    {
      label: 'Bayar Masuk Terverifikasi',
      val: formatCurrencyAmount(kpis.verifiedCustomerPaymentsAmount ?? 0, 'IDR'),
      sub: 'Masuk langsung ke rekening/QRIS Hub',
      accent: 'text-[#174B3D]',
      tab: 'incoming_orders',
    },
    {
      label: 'Menunggu Verifikasi Bayar',
      val: `${kpis.paymentsPendingVerificationCount ?? 0} order`,
      sub: formatCurrencyAmount(kpis.paymentsPendingVerificationAmount ?? 0, 'IDR'),
      accent: (kpis.paymentsPendingVerificationCount ?? 0) > 0 ? 'text-[#8F5810]' : 'text-[#171A18]',
      tab: 'incoming_orders',
    },
    {
      label: 'Pembelian Stok ke Pusat',
      val: formatCurrencyAmount(kpis.hqProcurementPaymentsTotal ?? 0, 'IDR'),
      sub: 'Pembayaran pengadaan Hub → Pusat',
      accent: 'text-[#171A18]',
      tab: 'purchase_order_history',
    },
    {
      label: 'HPP (COGS) & Margin Kotor',
      val: kpis.cogsBasisAvailable
        ? formatCurrencyAmount(kpis.verifiedGrossMarginTotal ?? 0, 'IDR')
        : 'Belum Ada COGS',
      sub: kpis.cogsBasisAvailable
        ? `HPP: ${formatCurrencyAmount(kpis.verifiedCogsTotal ?? 0, 'IDR')}`
        : 'Menunggu transaksi lunas ber-HPP',
      accent: 'text-[#174B3D]',
      tab: 'reports',
    },
    {
      label: 'Biaya Operasional Hub',
      val: formatCurrencyAmount(kpis.operationalExpensesTotal ?? 0, 'IDR'),
      sub: 'Tercatat pada laporan Hub',
      accent: 'text-[#9F303F]',
      tab: 'reports',
    },
    {
      label: 'Total Refund Pelanggan',
      val: formatCurrencyAmount(kpis.refundsTotalAmount ?? 0, 'IDR'),
      sub: `${kpis.refundsCount ?? 0} transaksi refund Hub`,
      accent: (kpis.refundsCount ?? 0) > 0 ? 'text-[#9F303F]' : 'text-[#68716B]',
      tab: 'incoming_orders',
    },
    {
      label: 'Penjualan Ber-Affiliate',
      val: formatCurrencyAmount(kpis.affiliateAttributedSalesTotal ?? 0, 'IDR'),
      sub: `Komisi Pusat: ${formatCurrencyAmount(kpis.affiliateCommissionsCoveredByHqTotal ?? 0, 'IDR')} (Potong Hub: Rp 0)`,
      accent: 'text-[#28643B]',
      tab: 'reports',
    },
  ];

  return (
    <div className="space-y-5" data-testid="hub-dashboard-kpis">
      {/* Greeting + Deep Green Focal Summary Card */}
      <div className="rounded-[22px] bg-[#174B3D] p-5 text-[#FFFFFF] shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#EAF6E5]/85">
              Halo, {ownerGreetingName}
            </p>
            <h2 className="mt-0.5 font-display text-xl font-bold text-[#FFFFFF] sm:text-2xl truncate">
              Ringkasan Hari Ini
            </h2>
          </div>
          {payProfile ? (
            <button
              type="button"
              onClick={() => onSelectMenu('hub_profile')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                payProfile.verificationStatus === 'VERIFIED'
                  ? 'bg-[#8FD85B] text-[#174B3D]'
                  : 'bg-[#FFF5DD] text-[#6B4A08]'
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {payProfile.verificationStatus === 'VERIFIED'
                  ? `${payProfile.bankName || 'Rekening Hub'} Terverifikasi`
                  : 'Atur Rekening & QRIS'}
              </span>
            </button>
          ) : null}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-[16px] bg-[#FFFFFF]/10 px-4 py-3.5">
            <p className="text-[11px] font-medium text-[#EAF6E5]/80">Penjualan Hari Ini</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#FFFFFF]">
              {formatCurrencyAmount(salesTodayAmount, 'IDR')}
            </p>
            <p className="mt-1 text-[11px] text-[#8FD85B] tabular-nums">
              {kpis.ordersToday ?? 0} pesanan · {kpis.posTransactionsCount ?? 0} transaksi POS total
            </p>
          </div>
          <div className="rounded-[16px] bg-[#FFFFFF]/10 px-4 py-3.5">
            <p className="text-[11px] font-medium text-[#EAF6E5]/80">
              Penerimaan Terverifikasi Hub
            </p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#8FD85B]">
              {formatCurrencyAmount(kpis.verifiedCustomerPaymentsAmount ?? 0, 'IDR')}
            </p>
            <p className="mt-1 text-[11px] text-[#EAF6E5]/85 tabular-nums">
              Total Penjualan: {formatCurrencyAmount(kpis.totalHubSales ?? 0, 'IDR')}
            </p>
          </div>
        </div>
      </div>

      {/* Alert Banner when Hub Bank/QRIS Not Yet Verified */}
      {payProfile && payProfile.verificationStatus !== 'VERIFIED' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#E7CFA2] bg-[#FFF8EB] p-4 text-xs text-[#6B4A08]">
          <div className="min-w-0">
            <p className="font-bold">Rekening / QRIS Hub Perlu Dilengkapi ({payProfile.verificationStatus})</p>
            <p className="mt-0.5 text-[11px]">
              Pembayaran transfer bank dan QRIS pelanggan masuk langsung ke rekening Hub setelah diverifikasi Admin.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => onSelectMenu('hub_profile')}>
            Kelola Rekening & QRIS
          </Button>
        </div>
      ) : null}

      {/* 6 Quick Action Shortcuts */}
      <section aria-label="Aksi Cepat DGOINKS Hub" className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="font-display text-sm font-bold text-[#171A18]">Aksi Cepat</h3>
          <span className="text-[11px] text-[#68716B]">Ketuk untuk langsung bekerja</span>
        </div>
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
          {quickActions.map(({ label, tab, Icon, highlight }) => (
            <button
              key={tab}
              type="button"
              onClick={() => onSelectMenu(tab)}
              className={`flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-[16px] border p-2.5 text-center transition-colors cursor-pointer ${
                highlight
                  ? 'border-[#8FD85B] bg-[#EAF6E5] text-[#174B3D]'
                  : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:border-[#8FD85B]'
              }`}
            >
              <span
                className={`inline-flex h-10 w-10 items-center justify-center rounded-[12px] ${
                  highlight ? 'bg-[#174B3D] text-[#8FD85B]' : 'bg-[#F8FAF8] text-[#174B3D]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-[11px] font-bold leading-tight">{label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* 6 Primary Operational KPI Cards */}
      <section aria-label="Indikator Utama Operasional Hub" className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="font-display text-sm font-bold text-[#171A18]">Status Operasional Hub</h3>
          <span className="text-[11px] text-[#68716B]">Data langsung server</span>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {primaryKpis.map(({ label, val, sub, accent, bgIcon, Icon, tab }) => (
            <button
              key={label}
              type="button"
              onClick={() => onSelectMenu(tab)}
              className="flex min-w-0 flex-col justify-between rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-3.5 text-left transition-colors hover:border-[#8FD85B] cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-semibold text-[#68716B] leading-snug">{label}</p>
                <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${bgIcon}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className={`mt-2 font-display text-lg font-bold tabular-nums sm:text-xl truncate ${accent}`}>
                {val}
              </p>
              <p className="mt-0.5 text-[11px] text-[#68716B] truncate">{sub}</p>
            </button>
          ))}
        </div>
      </section>

      {/* 7-Day Sales Performance Chart + Low Stock Alerts */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-12">
        {/* 7-Day Sales Performance Bar Chart */}
        <Card padding="lg" className="min-w-0 w-full border-[#E7EBE8] bg-[#FFFFFF] lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#68716B]">Performa Penjualan (7 Hari Terakhir)</p>
              <p className="mt-0.5 font-display text-xl font-bold tabular-nums text-[#171A18]">
                {formatCurrencyAmount(total7DaySales, 'IDR')}
              </p>
            </div>
            <span className="rounded-[10px] border border-[#DCE8D0] bg-[#EAF6E5] px-2.5 py-1 text-[11px] font-bold tabular-nums text-[#174B3D]">
              {posCountInSeries} transaksi
            </span>
          </div>

          {dailySeries.length === 0 || total7DaySales === 0 ? (
            <div className="mt-5 flex h-40 flex-col items-center justify-center rounded-[14px] border border-dashed border-[#E7EBE8] bg-[#F8FAF8] px-4 text-center">
              <BarChart3 className="h-7 w-7 text-[#68716B]" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-[#171A18]">
                Belum ada penjualan dalam 7 hari terakhir
              </p>
              <p className="mt-0.5 text-[11px] text-[#68716B]">
                Grafik batang harian akan otomatis tampil dari transaksi POS dan pesanan Hub.
              </p>
            </div>
          ) : (
            <div className="mt-5">
              <div className="flex h-40 items-end justify-between gap-2 rounded-[14px] bg-[#F8FAF8] px-3 pt-4 pb-2">
                {dailySeries.map((pt, idx) => {
                  const pct = pt.salesAmount > 0 ? Math.max(12, Math.round((pt.salesAmount / max7DaySales) * 100)) : 4;
                  const isToday = idx === dailySeries.length - 1;
                  return (
                    <div
                      key={pt.dateKey}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 min-w-0"
                      title={`${pt.label}: ${formatCurrencyAmount(pt.salesAmount, 'IDR')} (${pt.ordersCount} transaksi)`}
                    >
                      <div className="flex w-full flex-1 items-end justify-center">
                        <div
                          className={`w-full max-w-[34px] rounded-t-[8px] transition-all ${
                            pt.salesAmount === 0
                              ? 'bg-[#E7EBE8]'
                              : isToday
                                ? 'bg-[#174B3D]'
                                : 'bg-[#8FD85B]'
                          }`}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className="max-w-full truncate text-[10px] font-semibold text-[#68716B]">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        {/* Peringatan Stok Minimum */}
        <Card padding="lg" className="min-w-0 w-full border-[#E7EBE8] bg-[#FFFFFF] lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#8F5810]" aria-hidden="true" />
              <span>Peringatan Stok Minimum</span>
            </h3>
            <button
              type="button"
              onClick={() => onSelectMenu('stock_procurement')}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-[10px] border border-[#DCE8D0] bg-[#EAF6E5] px-3 text-xs font-bold text-[#174B3D] cursor-pointer"
            >
              <span>Pengadaan</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {alerts.length === 0 ? (
            <div className="mt-4 rounded-[14px] border border-[#DCE8D0] bg-[#EAF6E5]/50 p-4 text-xs text-[#174B3D]">
              <p className="font-semibold">Semua SKU tersedia aman</p>
              <p className="mt-0.5 text-[11px] text-[#5A695E]">
                Tidak ada produk di bawah batas minimum gudang Hub.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5 text-xs">
              {alerts.slice(0, 5).map((a) => {
                const pct =
                  a.reorderThreshold > 0
                    ? Math.min(100, Math.round((a.quantityAvailable / a.reorderThreshold) * 100))
                    : 100;
                return (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-3 rounded-[14px] border border-[#E7CB97] bg-[#FFF8EB] p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <HubProductThumb src={a.imageUrl} name={a.productName} size="xs" />
                      <div className="min-w-0">
                        <p className="font-bold text-[#171A18] truncate">{a.productName}</p>
                        <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-[#F1E0C0]">
                          <div
                            className="h-full rounded-full bg-[#9F303F]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-mono font-bold text-[#9F303F]">{a.quantityAvailable} unit</p>
                      <p className="text-[10px] text-[#6B4A08]">Min {a.reorderThreshold}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {/* Pesanan Terbaru + Aktivitas Terbaru */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-12">
        {/* Pesanan Hub Terbaru */}
        <Card padding="lg" className="min-w-0 w-full border-[#E7EBE8] bg-[#FFFFFF] lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span>Pesanan Terbaru</span>
            </h3>
            <button
              type="button"
              onClick={() => onSelectMenu('incoming_orders')}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-semibold text-[#174B3D] hover:border-[#8FD85B] cursor-pointer"
            >
              <span>Lihat Semua</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {recentOrders.length === 0 ? (
            <p className="mt-4 text-xs text-[#68716B]">
              Belum ada pesanan masuk pada DGOINKS Hub ini.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#E7EBE8]">
              {recentOrders.slice(0, 6).map((o) => {
                const cat = classifyHubOrderUnifiedStatus({
                  orderStatus: o.orderStatus,
                  fulfillmentStatus: o.fulfillmentStatus,
                  orderChannel: o.orderChannel,
                  payment: { paymentStatus: o.paymentStatus },
                });
                const badge = getHubOrderUnifiedLabel(cat);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => onSelectMenu('incoming_orders')}
                    className="flex w-full min-h-[56px] items-center justify-between gap-3 py-2.5 text-left text-xs hover:bg-[#F8FAF8] rounded-[10px] px-1 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-[#171A18] truncate">{o.orderNumber}</p>
                      <p className="text-[#68716B] truncate">
                        {o.guestName || 'Member DGOINKS'} · {o.orderChannel}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-bold text-[#174B3D]">
                        {formatCurrencyAmount(o.totalAmount ?? 0, o.currency ?? 'IDR')}
                      </p>
                      <span className="mt-0.5 inline-block">
                        <StatusBadge tone={badge.tone} label={badge.labelId} />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        {/* Aktivitas Terbaru */}
        <Card padding="lg" className="min-w-0 w-full border-[#E7EBE8] bg-[#FFFFFF] lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span>Aktivitas Terbaru</span>
            </h3>
          </div>
          {recentActivities.length === 0 ? (
            <p className="mt-4 text-xs text-[#68716B]">
              Aktivitas POS, pesanan, dan penerimaan barang akan muncul di sini.
            </p>
          ) : (
            <ul className="mt-3 space-y-2.5 text-xs">
              {recentActivities.slice(0, 6).map((act) => (
                <li key={act.id}>
                  <button
                    type="button"
                    onClick={() => onSelectMenu(act.targetMenu)}
                    className="flex w-full min-h-[52px] items-start justify-between gap-2.5 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 text-left hover:border-[#8FD85B] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#171A18] truncate">{act.title}</p>
                      <p className="mt-0.5 text-[11px] text-[#68716B] truncate">{act.subtitle}</p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      {act.amount != null ? (
                        <p className="font-bold text-[#174B3D]">
                          {formatCurrencyAmount(act.amount, 'IDR')}
                        </p>
                      ) : null}
                      <p className="text-[10px] text-[#68716B]">
                        {String(act.createdAt).slice(5, 16).replace('T', ' ')}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Expandable Full Financial Breakdown (8 KPIs) */}
      <Card padding="lg" className="border-[#DCE8D0] bg-[#FAFFF4]">
        <button
          type="button"
          onClick={() => setShowFinanceKpis((v) => !v)}
          className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-[#174B3D]">
              Ringkasan Keuangan, HPP & Komisi Pusat (8 KPI Detail)
            </p>
            <p className="text-[11px] text-[#5A695E]">
              Pemisahan transaksi Hub, pembayaran Pusat, COGS, dan komisi Affiliate ditanggung Perusahaan Pusat
            </p>
          </div>
          {showFinanceKpis ? (
            <ChevronUp className="h-5 w-5 shrink-0 text-[#174B3D]" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-5 w-5 shrink-0 text-[#174B3D]" aria-hidden="true" />
          )}
        </button>

        {showFinanceKpis ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {financeCards.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => onSelectMenu(c.tab)}
                className="rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF] p-3.5 text-left transition-colors hover:border-[#8FD85B] cursor-pointer"
              >
                <p className="text-[11px] font-medium text-[#5A695E]">{c.label}</p>
                <p className={`mt-1.5 font-display text-base font-bold tabular-nums ${c.accent}`}>
                  {c.val}
                </p>
                <p className="mt-1 text-[11px] text-[#68716B]">{c.sub}</p>
              </button>
            ))}
          </div>
        ) : null}
      </Card>

      {initialPackage ? (
        <Card padding="lg" className="border-[#DCE8D0] bg-[#FFFFFF] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#28643B] flex items-center gap-1.5">
                <Package className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {initialPackage.packageName || 'DGOINKS HUB PARTNER'} · {initialPackage.orderNumber}
                </span>
              </p>
              <p className="text-xs text-[#5A695E] mt-0.5">
                Wilayah Operasional:{' '}
                <strong className="text-[#171A18]">
                  {identity.serviceArea || identity.cityProvince || '-'}
                </strong>{' '}
                · Member ID:{' '}
                <span className="font-mono font-bold text-[#174B3D]">{identity.memberId || '-'}</span>
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p className="font-display text-sm font-bold text-[#174B3D]">
                {formatCurrencyAmount(initialPackage.productValueAmount ?? 500000, 'IDR')}
              </p>
              <p className="text-[11px] text-[#5A695E]">
                {initialPackage.fulfillmentStatus} · {initialPackage.paymentStatus}
              </p>
            </div>
          </div>

          {Array.isArray(initialPackage.items) && initialPackage.items.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {initialPackage.items.map((it: any, idx: number) => (
                <div
                  key={`${it.productId || idx}`}
                  className="flex items-center justify-between rounded-[10px] border border-[#DCE8D0] bg-[#F8FAF8] px-3 py-2"
                >
                  <span className="truncate pr-2 text-[#171A18]">
                    {it.productNameSnapshot || it.productId} ({it.quantity}x)
                  </span>
                  <span className="font-mono font-semibold text-[#174B3D] tabular-nums shrink-0">
                    {formatCurrencyAmount(it.lineTotalValue ?? 0, 'IDR')}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {initialPackage.deliveredAt ? (
            <p className="text-[11px] text-[#28643B]">
              Bukti Serah Terima: {initialPackage.courierName || '-'}
              {initialPackage.trackingNumber ? ` · Resi ${initialPackage.trackingNumber}` : ''}
              {initialPackage.deliveryProofNotes ? ` — ${initialPackage.deliveryProofNotes}` : ''}
            </p>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

export function HubProfilePanel({
  statusData,
  onSaved,
}: {
  statusData: any;
  onSaved: () => Promise<void>;
}) {
  const hp = statusData?.hubProfile ?? {};
  const pp = statusData?.partnerProfile ?? {};
  const parsedHours = (() => {
    try {
      const obj = hp.operatingHoursJson ? JSON.parse(hp.operatingHoursJson) : null;
      return obj?.schedule || pp.operatingHours || 'Senin - Sabtu 08:30 - 17:00 WIB';
    } catch {
      return pp.operatingHours || 'Senin - Sabtu 08:30 - 17:00 WIB';
    }
  })();

  const coverageAreas = parseHubDeliveryCoverageAreas(
    hp.deliveryCoverageAreasJson,
    hp.serviceArea
  );
  const tariffMode = String(hp.deliveryTariffMode ?? 'unconfigured').toLowerCase();

  const [streetAddress, setStreetAddress] = useState(hp.streetAddress || pp.publicAddress || '');
  const [district, setDistrict] = useState(hp.district || '');
  const [cityProvince, setCityProvince] = useState(pp.cityProvince || '');
  const [postalCode, setPostalCode] = useState(hp.postalCode || '');
  const [operationalPhone, setOperationalPhone] = useState(
    hp.operationalPhone || pp.phoneWhatsapp || ''
  );
  const [serviceArea, setServiceArea] = useState(hp.serviceArea || pp.cityProvince || '');
  const [operatingHours, setOperatingHours] = useState(parsedHours);
  const [storageCapacityNote, setStorageCapacityNote] = useState(hp.storageCapacityNote || '');
  const [isPublicListed, setIsPublicListed] = useState(Boolean(pp.isPublicListed));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [payLoading, setPayLoading] = useState(true);
  const [payProfile, setPayProfile] = useState<any | null>(null);
  const [payHistory, setPayHistory] = useState<any[]>([]);
  const [paymentBankName, setPaymentBankName] = useState('');
  const [paymentAccountNumber, setPaymentAccountNumber] = useState('');
  const [paymentAccountHolder, setPaymentAccountHolder] = useState('');
  const [paymentQrisMerchantId, setPaymentQrisMerchantId] = useState('');
  const [paymentQrisImageUrl, setPaymentQrisImageUrl] = useState('');
  const [paymentQrisPayload, setPaymentQrisPayload] = useState('');
  const [paymentIsPersonalAccount, setPaymentIsPersonalAccount] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<string[]>([
    'bank_transfer',
    'qris_manual',
    'cod',
    'cash',
  ]);
  const [paySaving, setPaySaving] = useState(false);
  const [payFeedback, setPayFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadPaymentProfile = async () => {
    setPayLoading(true);
    try {
      const res = await apiFetch('/api/hub/payment-profile', { credentials: 'same-origin' });
      const json = await res.json();
      if (res.ok && json.profile) {
        const p = json.profile;
        setPayProfile(p);
        setPayHistory(Array.isArray(json.history) ? json.history : []);
        setPaymentBankName(p.bankName || '');
        setPaymentAccountNumber(p.accountNumber || '');
        setPaymentAccountHolder(p.accountHolder || '');
        setPaymentQrisMerchantId(p.qrisMerchantId || '');
        setPaymentQrisImageUrl(p.qrisImageUrl || '');
        setPaymentQrisPayload(p.qrisPayload || '');
        setPaymentIsPersonalAccount(Boolean(p.isPersonalAccount));
        setPaymentMethods(
          Array.isArray(p.activeMethods)
            ? p.activeMethods
            : ['bank_transfer', 'qris_manual', 'cod', 'cash']
        );
      }
    } finally {
      setPayLoading(false);
    }
  };

  useEffect(() => {
    void loadPaymentProfile();
  }, []);

  const toggleMethod = (code: string) => {
    setPaymentMethods((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSavePaymentProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaySaving(true);
    setPayFeedback(null);
    try {
      const res = await apiFetch('/api/hub/payment-profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          paymentBankName,
          paymentAccountNumber,
          paymentAccountHolder,
          paymentQrisMerchantId,
          paymentQrisImageUrl,
          paymentQrisPayload,
          paymentIsPersonalAccount,
          paymentMethods,
        }),
      });
      const json = await res.json();
      setPayFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? 'Profil pembayaran Hub diperbarui.',
      });
      if (res.ok) {
        await loadPaymentProfile();
        await onSaved();
      }
    } finally {
      setPaySaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/hub/setup', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          streetAddress,
          district,
          cityProvince,
          postalCode,
          operationalPhone,
          serviceArea,
          operatingHours,
          storageCapacityNote,
          isPublicListed,
        }),
      });
      const json = await res.json();
      setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Tersimpan.' });
      if (res.ok) await onSaved();
    } finally {
      setSaving(false);
    }
  };

  const payStatus = payProfile?.verificationStatus ?? 'UNCONFIGURED';

  return (
    <div className="space-y-5">
      <Card padding="lg" className="border-[#E7EBE8]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7EBE8] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18]">
              Profil & Konfigurasi DGOINKS Hub
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Alamat lokasi fisik, jam layanan pickup, kapasitas mini warehouse, dan kontak operasional resmi.
            </p>
          </div>
          <StatusBadge
            tone={statusData?.operationalStatus === 'ACTIVE' ? 'success' : 'warning'}
            label={formatHubOperationalStatusLabel(statusData?.operationalStatus)}
          />
        </div>

        <form onSubmit={handleSave} className="mt-5 grid gap-4 sm:grid-cols-2 text-xs">
          <div className="sm:col-span-2">
            <label htmlFor="hub-prof-street" className="block font-semibold text-[#171A18]">
              Alamat Lengkap Lokasi Hub *
            </label>
            <input
              id="hub-prof-street"
              type="text"
              required
              value={streetAddress}
              onChange={(e) => setStreetAddress(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-city" className="block font-semibold text-[#171A18]">
              Kota & Provinsi *
            </label>
            <input
              id="hub-prof-city"
              type="text"
              required
              value={cityProvince}
              onChange={(e) => setCityProvince(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-district" className="block font-semibold text-[#171A18]">
              Kecamatan / Wilayah
            </label>
            <input
              id="hub-prof-district"
              type="text"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-phone" className="block font-semibold text-[#171A18]">
              Kontak Operasional (HP/WA) *
            </label>
            <input
              id="hub-prof-phone"
              type="text"
              required
              value={operationalPhone}
              onChange={(e) => setOperationalPhone(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-postal" className="block font-semibold text-[#171A18]">
              Kode Pos
            </label>
            <input
              id="hub-prof-postal"
              type="text"
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-hours" className="block font-semibold text-[#171A18]">
              Jam Operasional & Pickup *
            </label>
            <input
              id="hub-prof-hours"
              type="text"
              required
              value={operatingHours}
              onChange={(e) => setOperatingHours(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-area" className="block font-semibold text-[#171A18]">
              Area Layanan Pengiriman & Pickup *
            </label>
            <input
              id="hub-prof-area"
              type="text"
              required
              value={serviceArea}
              onChange={(e) => setServiceArea(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="hub-prof-cap" className="block font-semibold text-[#171A18]">
              Kapasitas Mini Warehouse & Fasilitas Penyimpanan
            </label>
            <input
              id="hub-prof-cap"
              type="text"
              value={storageCapacityNote}
              onChange={(e) => setStorageCapacityNote(e.target.value)}
              placeholder="Contoh: Gudang berpendingin 24m², rak palet kering, meja pickup"
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <label className="sm:col-span-2 flex min-h-[48px] items-center gap-3 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 font-medium text-[#171A18] cursor-pointer">
            <input
              type="checkbox"
              checked={isPublicListed}
              onChange={(e) => setIsPublicListed(e.target.checked)}
              className="h-4 w-4 accent-[#174B3D]"
            />
            <span>Tampilkan alamat DGOINKS Hub pada Direktori Lokasi & Pickup Point Publik</span>
          </label>

          {feedback ? (
            <div
              className={`sm:col-span-2 rounded-[12px] border px-3.5 py-2.5 text-xs ${
                feedback.type === 'success'
                  ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                  : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
              }`}
            >
              {feedback.message}
            </div>
          ) : null}

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" className="w-full sm:w-auto min-h-[44px]" disabled={saving}>
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Konfigurasi Operasional Hub'}</span>
            </Button>
          </div>
        </form>
      </Card>

      {/* Official Hub Payment Profile (Bank & QRIS) */}
      <Card padding="lg" className="border-[#B9DBA0]" data-testid="hub-payment-profile-card">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE8D0] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18]">
              Profil Rekening & QRIS Resmi DGOINKS Hub
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Seluruh pembayaran pelanggan (Website & POS) masuk langsung ke rekening atau QRIS Hub ini setelah diverifikasi Admin.
            </p>
          </div>
          <StatusBadge
            tone={
              payStatus === 'VERIFIED'
                ? 'success'
                : payStatus === 'REJECTED'
                  ? 'error'
                  : 'warning'
            }
            label={payStatus}
          />
        </div>

        {payStatus === 'VERIFIED' ? (
          <div className="mt-4 rounded-[12px] border border-[#E7CFA2] bg-[#FDF4D9]/70 px-3.5 py-2.5 text-xs text-[#6B4A08]">
            <strong>Catatan Keamanan:</strong> Mengubah nama bank, nomor rekening, nama pemilik rekening, QRIS, atau status rekening pribadi akan otomatis mereset status verifikasi ke <strong>PENDING_VERIFICATION</strong> hingga disetujui ulang oleh Admin.
          </div>
        ) : null}

        {payStatus === 'REJECTED' && payProfile?.rejectedReason ? (
          <div className="mt-4 rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] px-3.5 py-2.5 text-xs text-[#9F303F]">
            <strong>Profil Pembayaran Ditolak Admin:</strong> {payProfile.rejectedReason}
          </div>
        ) : null}

        {payLoading ? (
          <p className="mt-4 text-xs text-[#68716B]">Memuat profil rekening & QRIS Hub...</p>
        ) : (
          <form onSubmit={handleSavePaymentProfile} className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
            <div>
              <label htmlFor="hub-pay-bank" className="block font-semibold text-[#171A18]">
                Nama Bank *
              </label>
              <input
                id="hub-pay-bank"
                type="text"
                value={paymentBankName}
                onChange={(e) => setPaymentBankName(e.target.value)}
                placeholder="BCA / Mandiri / BRI / BSI"
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-accno" className="block font-semibold text-[#171A18]">
                Nomor Rekening Hub *
              </label>
              <input
                id="hub-pay-accno"
                type="text"
                value={paymentAccountNumber}
                onChange={(e) => setPaymentAccountNumber(e.target.value)}
                placeholder="1234567890"
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-holder" className="block font-semibold text-[#171A18]">
                Nama Pemilik Rekening *
              </label>
              <input
                id="hub-pay-holder"
                type="text"
                value={paymentAccountHolder}
                onChange={(e) => setPaymentAccountHolder(e.target.value)}
                placeholder="Nama Badan Usaha Hub atau Pemilik"
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-qris-id" className="block font-semibold text-[#171A18]">
                QRIS Merchant ID / NMID (Opsional)
              </label>
              <input
                id="hub-pay-qris-id"
                type="text"
                value={paymentQrisMerchantId}
                onChange={(e) => setPaymentQrisMerchantId(e.target.value)}
                placeholder="ID1020304050"
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-qris-url" className="block font-semibold text-[#171A18]">
                URL Gambar QRIS Resmi (Opsional)
              </label>
              <input
                id="hub-pay-qris-url"
                type="url"
                value={paymentQrisImageUrl}
                onChange={(e) => setPaymentQrisImageUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-qris-payload" className="block font-semibold text-[#171A18]">
                Payload QRIS String (Opsional)
              </label>
              <input
                id="hub-pay-qris-payload"
                type="text"
                value={paymentQrisPayload}
                onChange={(e) => setPaymentQrisPayload(e.target.value)}
                placeholder="00020101..."
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 font-mono text-sm"
              />
            </div>

            <div className="sm:col-span-2 space-y-2 pt-1">
              <p className="font-semibold text-[#171A18]">Metode Pembayaran Aktif di Hub:</p>
              <div className="grid gap-2 sm:grid-cols-4">
                {[
                  ['bank_transfer', 'Transfer Bank'],
                  ['qris_manual', 'QRIS Resmi Hub'],
                  ['cod', 'COD / Bayar di Tempat'],
                  ['cash', 'Tunai Kasir POS'],
                ].map(([code, label]) => (
                  <label
                    key={code}
                    className="flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={paymentMethods.includes(code)}
                      onChange={() => toggleMethod(code)}
                      className="h-4 w-4 accent-[#174B3D]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <label className="sm:col-span-2 flex min-h-[48px] items-start gap-2.5 rounded-[12px] border border-[#DCE8D0] bg-[#F8FAF8] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={paymentIsPersonalAccount}
                onChange={(e) => setPaymentIsPersonalAccount(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#174B3D]"
              />
              <span>
                <strong>Rekening atas nama pribadi penanggung jawab Hub</strong> — Memerlukan persetujuan kebijakan Admin Pusat saat verifikasi profil pembayaran.
              </span>
            </label>

            {payFeedback ? (
              <div
                className={`sm:col-span-2 rounded-[12px] border px-3.5 py-2.5 text-xs ${
                  payFeedback.type === 'success'
                    ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                    : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                }`}
              >
                {payFeedback.message}
              </div>
            ) : null}

            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" className="w-full sm:w-auto min-h-[44px]" disabled={paySaving}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{paySaving ? 'Menyimpan...' : 'Simpan & Ajukan Verifikasi Rekening / QRIS Hub'}</span>
              </Button>
            </div>
          </form>
        )}

        {payHistory.length > 0 ? (
          <div className="mt-5 border-t border-[#DCE8D0] pt-4">
            <p className="text-xs font-bold text-[#171A18]">Riwayat Perubahan Profil Pembayaran</p>
            <div className="mt-2 space-y-1.5 text-[11px] text-[#5A695E]">
              {payHistory.slice(0, 6).map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap justify-between gap-2 rounded-[8px] border border-[#E7EBE8] bg-[#FAFFF4] px-2.5 py-1.5"
                >
                  <span>
                    <strong className="text-[#171A18]">{h.actionType}</strong> ({h.previousVerificationStatus || '-'} →{' '}
                    <strong className="text-[#174B3D]">{h.nextVerificationStatus}</strong>)
                    {h.reason ? ` — ${h.reason}` : ''}
                  </span>
                  <span className="font-mono tabular-nums">
                    {String(h.createdAt).slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Card>

      <Card padding="lg" className="border-[#E7EBE8] bg-[#F8FAF8]">
        <h4 className="font-display text-sm font-bold text-[#171A18]">
          Ketentuan Pengiriman & Kapasitas (Ditetapkan Perusahaan Pusat)
        </h4>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Tarif pengiriman dan jangkauan area Hub dikendalikan secara terpusat oleh Administrator PT AINK JAYA SEJAHTERA.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs tabular-nums">
          <div className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
            <span className="text-[#68716B]">Layanan Pickup / Delivery</span>
            <p className="mt-1 font-semibold text-[#171A18]">
              Pickup: {hp.pickupEnabled ? 'Aktif' : 'Nonaktif'} · Kirim: {hp.deliveryEnabled ? 'Aktif' : 'Nonaktif'}
            </p>
          </div>
          <div className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
            <span className="text-[#68716B]">Tarif Pengiriman Resmi</span>
            <p className="mt-1 font-semibold text-[#174B3D]">
              {tariffMode === 'free'
                ? 'Gratis Ongkir Hub'
                : tariffMode === 'flat' && hp.deliveryFlatFeeAmount != null
                  ? `Flat ${formatCurrencyAmount(hp.deliveryFlatFeeAmount, 'IDR')}`
                  : 'Belum Ditetapkan Admin'}
            </p>
          </div>
          <div className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
            <span className="text-[#68716B]">Batas Order / Kapasitas</span>
            <p className="mt-1 font-semibold text-[#171A18]">
              {hp.maxDailyOrders ? `${hp.maxDailyOrders} order/hari` : 'Tanpa batas harian'} ·{' '}
              {hp.maxStockCapacityUnits ? `${hp.maxStockCapacityUnits} unit` : 'Kapasitas fleksibel'}
            </p>
          </div>
          <div className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
            <span className="text-[#68716B]">Area Cakupan Terdaftar</span>
            <p className="mt-1 font-medium text-[#171A18]">
              {coverageAreas.length > 0 ? coverageAreas.join(', ') : hp.serviceArea || '-'}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function HubMemberCardPanel({
  user,
  statusData,
  onNavigate,
}: {
  user: AuthenticatedUser;
  statusData: any;
  onNavigate: (route: AppRoute) => void;
}) {
  return (
    <div className="space-y-5">
      <Card padding="lg" className="border-[#B9DBA0] bg-[#EAF6E5]/55">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#174B3D]">
              IDENTITAS OPERASIONAL RESMI PT AINK JAYA SEJAHTERA
            </p>
            <h3 className="font-display text-xl font-bold text-[#171A18]">
              {statusData?.partnerProfile?.businessName || user.partnerProfile?.businessName}
            </h3>
            <p className="text-xs text-[#68716B]">
              Member ID Tunggal: <strong className="font-mono text-[#171A18]">{user.memberId}</strong> ·
              Kode Hub: <strong className="font-mono text-[#174B3D]">{statusData?.partnerProfile?.partnerCode}</strong> ·
              Gudang: <strong className="font-mono">{statusData?.warehouse?.code || '-'}</strong>
            </p>
          </div>
          <StatusBadge
            tone={statusData?.operationalStatus === 'ACTIVE' ? 'success' : 'warning'}
            label={formatHubOperationalStatusLabel(statusData?.operationalStatus)}
          />
        </div>
      </Card>
      <DigitalMemberCard user={user} onNavigate={onNavigate} />
    </div>
  );
}

export function HubCatalogPanel() {
  const [items, setItems] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch('/api/hub/catalog', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((d) => {
        if (active) setItems(Array.isArray(d.items) ? d.items : []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = items.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(p.name ?? '').toLowerCase().includes(q) ||
      String(p.sku ?? '').toLowerCase().includes(q) ||
      String(p.categoryName ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <Card padding="lg" className="border-[#E7EBE8]">
      <div className="flex flex-col gap-3 border-b border-[#E7EBE8] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-lg font-bold text-[#171A18]">
            Katalog Produk & Harga Resmi
          </h3>
          <p className="mt-0.5 text-xs text-[#68716B]">
            Referensi harga Retail, Member, Affiliate Reseller, dan Harga Beli Hub langsung ke PT AINK JAYA SEJAHTERA.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari produk / SKU..."
            className="min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs"
          />
        </div>
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-[#68716B]">Memuat katalog produk resmi...</p>
      ) : filtered.length === 0 ? (
        <p className="mt-4 text-xs text-[#68716B]">Tidak ada produk fisik yang cocok.</p>
      ) : (
        <div className="mt-4 grid gap-3.5 md:grid-cols-2">
          {filtered.map((p) => {
            const hubConfigured = Boolean(p.pricing?.hubPriceConfigured && p.pricing?.hubPrice != null);
            return (
              <div
                key={p.id}
                className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs space-y-3"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <HubProductThumb src={p.imageUrl} name={p.name} size="md" />
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] text-[#174B3D]">{p.sku}</p>
                      <p className="font-display text-sm font-bold text-[#171A18] leading-snug">
                        {p.name}
                      </p>
                      <p className="text-[11px] text-[#68716B]">
                        {p.categoryName || 'Produk Alami'} · {p.unitLabel || 'Unit'}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <span className="inline-block rounded-[8px] border border-[#B9DBA0] bg-[#EAF6E5] px-2 py-1 font-bold text-[#174B3D]">
                      Stok: {p.hubStock?.available ?? 0}
                    </span>
                    <p className="mt-1 text-[10px] text-[#68716B]">
                      Res: {p.hubStock?.reserved ?? 0} · Rsk: {p.hubStock?.unsellable ?? 0}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5 tabular-nums">
                  <div>
                    <span className="text-[11px] text-[#68716B]">Harga Retail:</span>
                    <p className="font-semibold text-[#171A18]">
                      {p.pricing?.retailPrice != null
                        ? formatCurrencyAmount(p.pricing.retailPrice, 'IDR')
                        : '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#68716B]">Harga Member:</span>
                    <p className="font-semibold text-[#171A18]">
                      {p.pricing?.memberPrice != null
                        ? formatCurrencyAmount(p.pricing.memberPrice, 'IDR')
                        : '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#68716B]">Harga Reseller:</span>
                    <p className="font-semibold text-[#174B3D]">
                      {p.pricing?.resellerPrice != null
                        ? formatCurrencyAmount(p.pricing.resellerPrice, 'IDR')
                        : '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#68716B]">Harga Beli Hub (Pusat):</span>
                    <p className={`font-semibold ${hubConfigured ? 'text-[#174B3D]' : 'text-[#9F303F]'}`}>
                      {hubConfigured
                        ? formatCurrencyAmount(p.pricing.hubPrice, 'IDR')
                        : 'Belum Ditetapkan'}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export { Boxes, Package, QrCode, ShoppingBag, Store, Truck, Users };
