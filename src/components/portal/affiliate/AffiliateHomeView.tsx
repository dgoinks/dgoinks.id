import {
  BadgeCheck,
  BarChart3,
  Box,
  Image,
  Link2,
  QrCode,
  Send,
  Share2,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AuthenticatedUser } from '../../../shared/ecosystem';
import {
  computeAffiliatePerformanceSnapshot,
  type AffiliatePerformancePeriod,
  type AffiliateVoMenuKey,
} from '../../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../../utils/languageContext';
import { AffiliateOnboardingBanner } from './AffiliateOnboardingBanner';
import {
  formatRp,
  formatShortDate,
  shareAffiliateLink,
  type AffiliateOverviewData,
} from './types';

interface AffiliateHomeViewProps {
  user: AuthenticatedUser;
  data: AffiliateOverviewData;
  originUrl: string;
  onboardingStepIndex: number;
  completedOnboardingSteps: number[];
  onboardingDismissed: boolean;
  onSelectOnboardingStep: (idx: number) => void;
  onMarkOnboardingStepDone: (step: number) => void;
  onDismissOnboarding: () => void;
  onFinishOnboarding: () => void;
  onReopenOnboarding: () => void;
  onNavigateMenu: (menu: AffiliateVoMenuKey) => void;
  onShowToast: (msg: string) => void;
}

export function AffiliateHomeView({
  user,
  data,
  originUrl,
  onboardingStepIndex,
  completedOnboardingSteps,
  onboardingDismissed,
  onSelectOnboardingStep,
  onMarkOnboardingStepDone,
  onDismissOnboarding,
  onFinishOnboarding,
  onReopenOnboarding,
  onNavigateMenu,
  onShowToast,
}: AffiliateHomeViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [period, setPeriod] = useState<AffiliatePerformancePeriod>('7d');

  const primaryStoreLink = useMemo(
    () => data.links.find((l) => l.linkType === 'storefront') ?? data.links[0] ?? null,
    [data.links]
  );

  const primaryShareUrl = primaryStoreLink
    ? `${originUrl}${primaryStoreLink.sharePath}`
    : `${originUrl}/#products?ref=${encodeURIComponent(data.profile.affiliateCode)}`;

  const perf = useMemo(
    () =>
      computeAffiliatePerformanceSnapshot({
        period,
        links: data.links,
        recentClicks: data.recentClicks,
        orders: data.orders,
        commissions: data.commissions,
      }),
    [period, data.links, data.recentClicks, data.orders, data.commissions]
  );

  const maxBucketActivity = useMemo(
    () =>
      Math.max(
        1,
        ...perf.chartSeries.map((b) => Math.max(b.clicks, b.orders > 0 ? b.orders * 3 : 0))
      ),
    [perf.chartSeries]
  );

  const totalAllZeros =
    data.profile.totalClicks === 0 &&
    data.profile.totalOrders === 0 &&
    data.profile.totalAttributedSales === 0 &&
    data.profile.totalCommissionEarned === 0;

  const quickActions: Array<{
    menu: AffiliateVoMenuKey;
    label: string;
    Icon: typeof Box;
  }> = [
    {
      menu: 'product_catalog',
      label: bi('Produk', 'Products'),
      Icon: Box,
    },
    {
      menu: 'affiliate_links',
      label: bi('Link Saya', 'My Links'),
      Icon: Link2,
    },
    {
      menu: 'qr_promotion',
      label: bi('QR Code', 'QR Code'),
      Icon: QrCode,
    },
    {
      menu: 'referral_orders',
      label: bi('Pesanan', 'Orders'),
      Icon: ShoppingCart,
    },
    {
      menu: 'commission',
      label: bi('Komisi', 'Commissions'),
      Icon: Wallet,
    },
    {
      menu: 'promotional_materials',
      label: bi('Promosi', 'Promo'),
      Icon: Image,
    },
  ];

  const handleShareStore = async () => {
    const mode = await shareAffiliateLink({
      title: `Toko Affiliate DGOINKS · ${user.fullName}`,
      text: bi(
        `Belanja produk alami DGOINKS resmi melalui tautan saya (${data.profile.affiliateCode}):`,
        `Shop official DGOINKS natural products via my link (${data.profile.affiliateCode}):`
      ),
      url: primaryShareUrl,
      onFallbackCopy: () => {},
    });
    onShowToast(
      mode === 'shared'
        ? bi('Tautan toko affiliate siap dibagikan.', 'Affiliate storefront link shared.')
        : bi('Link toko affiliate berhasil disalin.', 'Affiliate storefront link copied.')
    );
  };

  const isActiveAccount = String(data.profile.activationStatus ?? '').toUpperCase() === 'ACTIVE';

  return (
    <div className="space-y-6" data-testid="affiliate-vo-home">
      {/* 1. Deep Forest Green Hero Welcome Card (Matching Reference Hierarchy) */}
      <section className="rounded-[24px] bg-[#174B3D] p-5 sm:p-6 text-[#FFFFFF] shadow-[0_6px_20px_rgba(23,75,61,0.14)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-[#B6D4C6] uppercase">
              DGOINKS VIRTUAL OFFICE
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#FFFFFF]">
              {bi('Selamat datang!', 'Welcome!')}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#D7E8DF]">
              Affiliate Reseller <span aria-hidden="true">·</span>{' '}
              <span className="font-mono font-medium">{user.memberId}</span>
              <span className="hidden sm:inline">
                {' '}
                <span aria-hidden="true">·</span> {data.profile.affiliateCode}
              </span>
            </p>
            <div className="mt-3.5">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#245E4F] px-3 py-1 text-xs font-semibold text-[#A8EB9E]">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    isActiveAccount ? 'bg-[#5FE28A]' : 'bg-[#F0AD55]'
                  }`}
                />
                <span>
                  {isActiveAccount
                    ? bi('Akun Aktif', 'Active Account')
                    : data.profile.activationStatus}
                </span>
              </span>
            </div>
          </div>

          <div className="hidden sm:flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShareStore}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[12px] bg-[#8FD85B] px-4 py-2 text-xs font-bold text-[#171A18] hover:bg-[#82cc4e] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{bi('Bagikan Toko', 'Share Store')}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateMenu('digital_card')}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[12px] bg-[#245E4F] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#2C6C5B] transition-colors cursor-pointer whitespace-nowrap"
            >
              <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{bi('Kartu Anggota', 'Member Card')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Ringkasan Aktivitas (2x2 Mobile / 4-col Desktop Clean White Cards) */}
      <section aria-label={bi('Ringkasan Aktivitas', 'Activity Summary')} className="space-y-3">
        <h2 className="font-display text-base sm:text-lg font-bold text-[#174B3D]">
          {bi('Ringkasan Aktivitas', 'Activity Summary')}
        </h2>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_2px_8px_rgba(23,75,61,0.03)]">
            <Send className="h-5 w-5 text-[#174B3D]" strokeWidth={1.9} aria-hidden="true" />
            <p className="mt-3 font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums text-[#171A18]">
              {data.profile.totalClicks.toLocaleString('id-ID')}
            </p>
            <p className="mt-1.5 text-xs text-[#68716B]">{bi('Total Klik', 'Total Clicks')}</p>
          </div>

          <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_2px_8px_rgba(23,75,61,0.03)]">
            <ShoppingBag
              className="h-5 w-5 text-[#174B3D]"
              strokeWidth={1.9}
              aria-hidden="true"
            />
            <p className="mt-3 font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums text-[#171A18]">
              {data.profile.totalOrders.toLocaleString('id-ID')}
            </p>
            <p className="mt-1.5 text-xs text-[#68716B]">
              {bi('Pesanan Referral', 'Referral Orders')}
              {(data.profile.guestOrdersCount ?? 0) > 0 || (data.profile.memberOrdersCount ?? 0) > 0 ? (
                <span className="block text-[11px] text-[#5A695E] tabular-nums mt-0.5">
                  {data.profile.guestOrdersCount ?? 0} {bi('Tamu', 'Guest')} ·{' '}
                  {data.profile.memberOrdersCount ?? 0} {bi('Member', 'Member')}
                </span>
              ) : null}
            </p>
          </div>

          <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_2px_8px_rgba(23,75,61,0.03)]">
            <TrendingUp
              className="h-5 w-5 text-[#174B3D]"
              strokeWidth={1.9}
              aria-hidden="true"
            />
            <p className="mt-3 font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums text-[#171A18] truncate">
              {formatRp(data.profile.totalAttributedSales)}
            </p>
            <p className="mt-1.5 text-xs text-[#68716B]">{bi('Penjualan', 'Sales')}</p>
          </div>

          <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_2px_8px_rgba(23,75,61,0.03)]">
            <Wallet className="h-5 w-5 text-[#174B3D]" strokeWidth={1.9} aria-hidden="true" />
            <p className="mt-3 font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums text-[#171A18] truncate">
              {formatRp(data.profile.totalCommissionEarned)}
            </p>
            <p className="mt-1.5 text-xs text-[#68716B]">
              {bi('Komisi', 'Commission')}
              {(data.profile.pendingCommissionBalance ?? 0) > 0 ||
              (data.profile.availableForPayout ?? 0) > 0 ? (
                <span className="block text-[11px] text-[#174B3D] tabular-nums mt-0.5 truncate">
                  {bi('Siap Cair:', 'Ready:')} {formatRp(data.profile.availableForPayout)}
                </span>
              ) : null}
            </p>
          </div>
        </div>
      </section>

      {/* 3. Akses Cepat (3x2 Mobile / 6-col Desktop Monochrome #174B3D Icons) */}
      <section aria-label={bi('Akses Cepat', 'Quick Access')} className="space-y-3">
        <h2 className="font-display text-base sm:text-lg font-bold text-[#174B3D]">
          {bi('Akses Cepat', 'Quick Access')}
        </h2>
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
          {quickActions.map(({ menu, label, Icon }) => (
            <button
              key={menu}
              type="button"
              onClick={() => onNavigateMenu(menu)}
              className="flex min-h-[86px] flex-col items-center justify-center gap-2 rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] px-2 py-3.5 text-center shadow-[0_2px_8px_rgba(23,75,61,0.03)] hover:border-[#174B3D]/35 hover:bg-[#EAF6E5]/35 transition-colors cursor-pointer"
            >
              <Icon className="h-5 w-5 text-[#174B3D]" strokeWidth={1.85} aria-hidden="true" />
              <span className="text-xs font-medium leading-tight text-[#171A18]">{label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* 4. Starter / Next Action Callout Card (Matches "Mulai dapat komisi pertamamu") */}
      {totalAllZeros ? (
        <section
          aria-label={bi('Mulai dapat komisi pertamamu', 'Start earning your first commission')}
          className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-5 sm:p-6 shadow-[0_2px_10px_rgba(23,75,61,0.03)]"
        >
          <h3 className="font-display text-base sm:text-lg font-bold text-[#171A18]">
            {bi('Mulai dapat komisi pertamamu', 'Start earning your first commission')}
          </h3>
          <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-[#68716B]">
            {bi(
              'Pilih produk DGOINKS, buat link affiliate, lalu bagikan kepada calon pelanggan.',
              'Choose official DGOINKS products, generate an affiliate link, and share with potential buyers.'
            )}
          </p>
          <button
            type="button"
            onClick={() => onNavigateMenu('product_catalog')}
            className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#DCF3DE] px-6 py-2.5 text-xs sm:text-sm font-semibold text-[#174B3D] hover:bg-[#CBEAD0] transition-colors cursor-pointer"
          >
            {bi('Mulai dari Katalog Produk', 'Start from Product Catalog')}
          </button>
        </section>
      ) : null}

      {/* 5. Affiliate Performance Section (Real Period Chart + Top Products) */}
      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4 shadow-[0_2px_8px_rgba(23,75,61,0.03)]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Performa Affiliate', 'Affiliate Performance')}
            </h2>
            <p className="text-xs text-[#68716B]">
              {bi(
                'Klik tautan, pesanan referral, dan penjualan berdasarkan periode nyata.',
                'Link clicks, referral orders, and attributed sales from real server logs.'
              )}
            </p>
          </div>

          <div
            role="tablist"
            aria-label={bi('Periode performa', 'Performance period')}
            className="inline-flex rounded-[11px] bg-[#F1F3F2] p-1 self-start"
          >
            {(
              [
                { id: 'today', label: bi('Hari ini', 'Today') },
                { id: '7d', label: bi('7 hari', '7 days') },
                { id: '30d', label: bi('30 hari', '30 days') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={period === opt.id}
                onClick={() => setPeriod(opt.id)}
                className={`min-h-[34px] rounded-[8px] px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  period === opt.id
                    ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs'
                    : 'text-[#68716B] hover:text-[#171A18]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Period Sub-Metrics */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-[12px] bg-[#F8FAF8] border border-[#E7EBE8] px-3 py-2.5">
            <p className="text-[11px] text-[#68716B]">{bi('Klik Periode', 'Period Clicks')}</p>
            <p className="mt-0.5 font-display text-base font-bold tabular-nums text-[#174B3D]">
              {perf.periodClicks}
            </p>
          </div>
          <div className="rounded-[12px] bg-[#F8FAF8] border border-[#E7EBE8] px-3 py-2.5">
            <p className="text-[11px] text-[#68716B]">{bi('Pesanan Periode', 'Period Orders')}</p>
            <p className="mt-0.5 font-display text-base font-bold tabular-nums text-[#174B3D]">
              {perf.periodOrders}
            </p>
          </div>
          <div className="rounded-[12px] bg-[#F8FAF8] border border-[#E7EBE8] px-3 py-2.5">
            <p className="text-[11px] text-[#68716B]">{bi('Penjualan', 'Sales')}</p>
            <p className="mt-0.5 font-display text-sm sm:text-base font-bold tabular-nums text-[#174B3D] truncate">
              {formatRp(perf.periodSalesAmount)}
            </p>
          </div>
        </div>

        {/* Chart */}
        {perf.periodClicks === 0 && perf.periodOrders === 0 ? (
          <div className="rounded-[14px] border border-dashed border-[#DCE8D0] bg-[#F8FAF8] px-4 py-6 text-center">
            <BarChart3 className="mx-auto h-6 w-6 text-[#174B3D]/55" aria-hidden="true" />
            <p className="mt-2 text-xs sm:text-sm font-semibold text-[#171A18]">
              {bi(
                'Belum ada grafik klik atau pesanan pada periode ini',
                'No clicks or referral orders recorded in this period yet'
              )}
            </p>
            <button
              type="button"
              onClick={handleShareStore}
              className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-[11px] bg-[#DCF3DE] px-4 py-2 text-xs font-semibold text-[#174B3D] hover:bg-[#CBEAD0] cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('Bagikan Link Toko Sekarang', 'Share Store Link Now')}</span>
            </button>
          </div>
        ) : (
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#68716B] mb-2">
              <span>{bi('Tren Klik vs Pesanan', 'Clicks vs Orders Trend')}</span>
              <span className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-[#174B3D]" />
                  {bi('Klik', 'Clicks')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-[#8FD85B]" />
                  {bi('Pesanan', 'Orders')}
                </span>
              </span>
            </div>
            <div
              className="grid gap-2 items-end h-32 pt-3"
              style={{
                gridTemplateColumns: `repeat(${perf.chartSeries.length}, minmax(0, 1fr))`,
              }}
            >
              {perf.chartSeries.map((bucket) => {
                const clickH = Math.max(
                  bucket.clicks > 0 ? 12 : 4,
                  Math.round((bucket.clicks / maxBucketActivity) * 86)
                );
                const orderH = Math.max(
                  bucket.orders > 0 ? 12 : 0,
                  Math.round(((bucket.orders * 3) / maxBucketActivity) * 86)
                );
                return (
                  <div
                    key={bucket.dateKey}
                    className="flex flex-col items-center justify-end gap-1 h-full min-w-0"
                    title={`${bucket.label}: ${bucket.clicks} klik, ${bucket.orders} pesanan`}
                  >
                    <div className="flex items-end justify-center gap-1 w-full h-[88px]">
                      <div
                        className="w-2.5 sm:w-3 rounded-t-[4px] bg-[#174B3D] transition-all"
                        style={{ height: `${clickH}%` }}
                      />
                      {bucket.orders > 0 ? (
                        <div
                          className="w-2.5 sm:w-3 rounded-t-[4px] bg-[#8FD85B] transition-all"
                          style={{ height: `${orderH}%` }}
                        />
                      ) : null}
                    </div>
                    <span className="text-[10px] text-[#68716B] truncate max-w-full tabular-nums">
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Top Clicked & Top Selling Products */}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#171A18]">
                {bi('Produk Paling Banyak Diklik', 'Top Clicked Products')}
              </h3>
              <button
                type="button"
                onClick={() => onNavigateMenu('click_statistics')}
                className="text-[11px] font-semibold text-[#174B3D] hover:underline cursor-pointer"
              >
                {bi('Detail', 'Details')}
              </button>
            </div>
            {perf.topClickedLinks.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#68716B]">
                {bi('Belum ada klik pada tautan produk.', 'No product link clicks recorded yet.')}
              </p>
            ) : (
              <ul className="mt-2.5 space-y-2">
                {perf.topClickedLinks.map((lnk) => (
                  <li
                    key={lnk.linkCode}
                    className="flex items-center justify-between gap-2 rounded-[10px] bg-[#FFFFFF] px-3 py-2 border border-[#E7EBE8] text-xs"
                  >
                    <span className="truncate font-medium text-[#171A18]">{lnk.title}</span>
                    <span className="shrink-0 font-bold tabular-nums text-[#174B3D]">
                      {lnk.clicks} {bi('klik', 'clicks')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#171A18]">
                {bi('Produk Terlaris via Referral', 'Top Selling Referral Links')}
              </h3>
              <button
                type="button"
                onClick={() => onNavigateMenu('referral_orders')}
                className="text-[11px] font-semibold text-[#174B3D] hover:underline cursor-pointer"
              >
                {bi('Pesanan', 'Orders')}
              </button>
            </div>
            {perf.topSellingLinks.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#68716B]">
                {bi(
                  'Belum ada konversi pesanan pada tautan produk.',
                  'No product link sales recorded yet.'
                )}
              </p>
            ) : (
              <ul className="mt-2.5 space-y-2">
                {perf.topSellingLinks.map((lnk) => (
                  <li
                    key={lnk.linkCode}
                    className="flex items-center justify-between gap-2 rounded-[10px] bg-[#FFFFFF] px-3 py-2 border border-[#E7EBE8] text-xs"
                  >
                    <span className="truncate font-medium text-[#171A18]">{lnk.title}</span>
                    <span className="shrink-0 font-bold tabular-nums text-[#174B3D]">
                      {lnk.orders}x · {formatRp(lnk.salesAmount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* 6. Recent Activity */}
      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3 shadow-[0_2px_8px_rgba(23,75,61,0.03)]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Aktivitas Terbaru', 'Recent Activity')}
            </h2>
            <p className="text-xs text-[#68716B]">
              {bi(
                'Klik affiliate, pesanan masuk/selesai, dan catatan komisi resmi.',
                'Affiliate clicks, incoming/completed orders, and official commission updates.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateMenu('referral_orders')}
            className="text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
          >
            {bi('Lihat Semua', 'View All')}
          </button>
        </div>

        {perf.recentActivities.length === 0 ? (
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-4 py-5 text-center text-xs text-[#68716B]">
            {bi(
              'Aktivitas Anda masih kosong. Bagikan produk DGOINKS untuk mulai mencatat klik dan komisi secara real-time.',
              'No recent activity yet. Share DGOINKS products to start tracking clicks and commissions.'
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#E7EBE8] rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF]">
            {perf.recentActivities.map((act) => (
              <div key={act.id} className="flex items-start justify-between gap-3 px-3.5 py-3">
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-[#171A18]">
                    {bi(act.titleId, act.titleEn)}
                  </p>
                  <p className="mt-0.5 text-[11px] sm:text-xs text-[#68716B]">
                    {bi(act.detailId, act.detailEn)} · {formatShortDate(act.createdAt, language)}
                  </p>
                </div>
                {typeof act.amount === 'number' ? (
                  <span className="shrink-0 font-display text-xs sm:text-sm font-bold tabular-nums text-[#174B3D]">
                    {formatRp(act.amount)}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 7. 5-Step Onboarding Guide (Compact/Non-intrusive below fold so Beranda stays serene) */}
      <AffiliateOnboardingBanner
        currentStepIndex={onboardingStepIndex}
        completedSteps={completedOnboardingSteps}
        dismissed={onboardingDismissed}
        onSelectStep={onSelectOnboardingStep}
        onMarkStepDone={onMarkOnboardingStepDone}
        onNavigateMenu={onNavigateMenu}
        onDismiss={onDismissOnboarding}
        onFinishAll={onFinishOnboarding}
        onReopen={onReopenOnboarding}
      />
    </div>
  );
}
