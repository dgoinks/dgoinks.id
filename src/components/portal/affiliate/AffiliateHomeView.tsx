import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Box,
  Coins,
  Link2,
  Megaphone,
  MousePointerClick,
  QrCode,
  Receipt,
  Share2,
  Sparkles,
  TrendingUp,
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
    accentBg: string;
    accentColor: string;
  }> = [
    {
      menu: 'product_catalog',
      label: bi('Katalog Produk', 'Product Catalog'),
      Icon: Box,
      accentBg: 'bg-[#EAF6E5]',
      accentColor: 'text-[#174B3D]',
    },
    {
      menu: 'affiliate_links',
      label: bi('Link Affiliate', 'Affiliate Links'),
      Icon: Link2,
      accentBg: 'bg-[#EEF4FF]',
      accentColor: 'text-[#5B8DEF]',
    },
    {
      menu: 'qr_promotion',
      label: bi('Bagikan QR', 'Share QR'),
      Icon: QrCode,
      accentBg: 'bg-[#F3EEFF]',
      accentColor: 'text-[#9566D9]',
    },
    {
      menu: 'referral_orders',
      label: bi('Pesanan Referral', 'Referral Orders'),
      Icon: Receipt,
      accentBg: 'bg-[#E9F8F6]',
      accentColor: 'text-[#57B9B2]',
    },
    {
      menu: 'commission',
      label: bi('Komisi', 'Commissions'),
      Icon: Coins,
      accentBg: 'bg-[#FEF6EA]',
      accentColor: 'text-[#F0AD55]',
    },
    {
      menu: 'promotional_materials',
      label: bi('Materi Promosi', 'Promo Materials'),
      Icon: Megaphone,
      accentBg: 'bg-[#F1F3F2]',
      accentColor: 'text-[#174B3D]',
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

  return (
    <div className="space-y-5" data-testid="affiliate-vo-home">
      {/* 1. Welcome Card (Mobile Banking / Indonesian Superapp Clarity) */}
      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-6 shadow-[0_2px_10px_rgba(23,26,24,0.03)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#174B3D]">
                {bi('Affiliate Reseller DGOINKS', 'DGOINKS Affiliate Reseller')}
              </span>
              <span className="text-[#68716B]">·</span>
              <span className="font-mono font-semibold text-[#171A18] tabular-nums">
                {data.profile.affiliateCode}
              </span>
              <span className="inline-flex items-center gap-1 rounded-[8px] bg-[#EAF6E5] px-2 py-0.5 text-[11px] font-semibold text-[#174B3D]">
                {data.profile.activationStatus === 'active'
                  ? bi('Status Aktif', 'Active Status')
                  : data.profile.activationStatus}
              </span>
            </div>
            <h1 className="mt-1.5 font-display text-xl sm:text-2xl font-bold text-[#171A18] truncate">
              {bi(`Selamat datang, ${user.fullName}`, `Welcome, ${user.fullName}`)}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#68716B]">
              {bi(
                'Bagikan produk resmi PT AINK JAYA SEJAHTERA tanpa stok barang dan pantau hasil promosi Anda di sini.',
                'Share official PT AINK JAYA SEJAHTERA products with zero inventory and monitor performance here.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShareStore}
              className="inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-2 rounded-[12px] bg-[#8FD85B] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#171A18] hover:bg-[#82cc4e] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{bi('Bagikan Toko', 'Share Store')}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateMenu('digital_card')}
              className="inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#174B3D] hover:bg-[#EAF6E5] transition-colors cursor-pointer whitespace-nowrap"
            >
              <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{bi('Lihat Kartu Anggota', 'View Member Card')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. 5-Step Onboarding Guide */}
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

      {/* 3. Performance Summary (4 Compact Cards) */}
      <section aria-label={bi('Ringkasan Performa', 'Performance Summary')} className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="font-display text-sm sm:text-base font-bold text-[#171A18]">
            {bi('Ringkasan Performa', 'Performance Summary')}
          </h2>
          <span className="text-[11px] font-medium text-[#68716B]">
            {bi('Data real-time server', 'Real-time server data')}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#68716B]">
                {bi('Total Klik', 'Total Clicks')}
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#EEF4FF] text-[#5B8DEF]">
                <MousePointerClick className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#171A18]">
              {data.profile.totalClicks.toLocaleString('id-ID')}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">
              {bi('Klik tautan promosi', 'Promotional link clicks')}
            </p>
          </div>

          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#68716B]">
                {bi('Pesanan Referral', 'Referral Orders')}
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#E9F8F6] text-[#57B9B2]">
                <Receipt className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#171A18]">
              {data.profile.totalOrders.toLocaleString('id-ID')}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">
              {bi('Pesanan lewat link Anda', 'Orders via your link')}
            </p>
          </div>

          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#68716B]">
                {bi('Penjualan Teratribusi', 'Attributed Sales')}
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#F3EEFF] text-[#9566D9]">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 font-display text-lg sm:text-xl font-bold tabular-nums text-[#171A18]">
              {formatRp(data.profile.totalAttributedSales)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">
              {bi('Total nilai transaksi', 'Attributed gross order value')}
            </p>
          </div>

          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#68716B]">
                {bi('Komisi Tercatat', 'Recorded Commission')}
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#EAF6E5] text-[#174B3D]">
                <Coins className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 font-display text-lg sm:text-xl font-bold tabular-nums text-[#174B3D]">
              {formatRp(data.profile.totalCommissionEarned)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">
              {bi(
                `Siap cair: ${formatRp(data.profile.availableForPayout)}`,
                `Withdrawable: ${formatRp(data.profile.availableForPayout)}`
              )}
            </p>
          </div>
        </div>

        {totalAllZeros ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] px-4 py-3 text-xs">
            <div className="flex items-start gap-2.5 text-[#68716B]">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#174B3D]" aria-hidden="true" />
              <span>
                {bi(
                  'Belum ada klik atau pesanan tercatat. Mulai pilih produk dari Katalog Produk lalu bagikan tautan atau QR Anda ke calon pembeli.',
                  'No clicks or orders recorded yet. Pick a product in Product Catalog and share your link or QR code.'
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateMenu('product_catalog')}
              className="inline-flex items-center gap-1 font-semibold text-[#174B3D] hover:underline shrink-0 cursor-pointer"
            >
              <span>{bi('Pilih Produk Pertama', 'Pick First Product')}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </section>

      {/* 4. Quick Actions */}
      <section aria-label={bi('Aksi Cepat', 'Quick Actions')} className="space-y-2.5">
        <h2 className="px-0.5 font-display text-sm sm:text-base font-bold text-[#171A18]">
          {bi('Aksi Cepat', 'Quick Actions')}
        </h2>
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
          {quickActions.map(({ menu, label, Icon, accentBg, accentColor }) => (
            <button
              key={menu}
              type="button"
              onClick={() => onNavigateMenu(menu)}
              className="flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-3 text-center hover:border-[#8FD85B] hover:bg-[#EAF6E5]/45 transition-colors cursor-pointer"
            >
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-[12px] ${accentBg} ${accentColor}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-[11px] sm:text-xs font-semibold leading-tight text-[#171A18]">
                {label}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* 5. Affiliate Performance Section (Period Tabs + Real Chart + Top Links) */}
      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Performa Affiliate', 'Affiliate Performance')}
            </h2>
            <p className="text-xs text-[#68716B]">
              {bi(
                'Klik tautan, pesanan referral, dan nilai penjualan berdasarkan periode nyata.',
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
            <p className="mt-0.5 font-display text-base font-bold tabular-nums text-[#5B8DEF]">
              {perf.periodClicks}
            </p>
          </div>
          <div className="rounded-[12px] bg-[#F8FAF8] border border-[#E7EBE8] px-3 py-2.5">
            <p className="text-[11px] text-[#68716B]">{bi('Pesanan Periode', 'Period Orders')}</p>
            <p className="mt-0.5 font-display text-base font-bold tabular-nums text-[#57B9B2]">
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

        {/* Clean Responsive SVG / Bar Activity Chart */}
        {perf.periodClicks === 0 && perf.periodOrders === 0 ? (
          <div className="rounded-[14px] border border-dashed border-[#DCE8D0] bg-[#F8FAF8] px-4 py-7 text-center">
            <BarChart3 className="mx-auto h-7 w-7 text-[#174B3D]/55" aria-hidden="true" />
            <p className="mt-2 text-xs sm:text-sm font-semibold text-[#171A18]">
              {bi(
                'Belum ada grafik klik atau pesanan pada periode ini',
                'No clicks or referral orders recorded in this period yet'
              )}
            </p>
            <p className="mt-1 text-xs text-[#68716B]">
              {bi(
                'Bagikan link toko atau produk Anda untuk melihat tren kunjungan dan pesanan referral secara otomatis.',
                'Share your storefront or product links to see real visitor click & referral trends.'
              )}
            </p>
            <button
              type="button"
              onClick={handleShareStore}
              className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] bg-[#174B3D] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#123c31] cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('Bagikan Link Sekarang', 'Share Link Now')}</span>
            </button>
          </div>
        ) : (
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#68716B] mb-2">
              <span>{bi('Tren Klik vs Pesanan', 'Clicks vs Orders Trend')}</span>
              <span className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-[#5B8DEF]" />
                  {bi('Klik', 'Clicks')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-[#8FD85B]" />
                  {bi('Pesanan', 'Orders')}
                </span>
              </span>
            </div>
            <div className="grid gap-2 items-end h-32 pt-3" style={{ gridTemplateColumns: `repeat(${perf.chartSeries.length}, minmax(0, 1fr))` }}>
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
                        className="w-2.5 sm:w-3 rounded-t-[4px] bg-[#5B8DEF] transition-all"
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
                {bi(
                  'Belum ada klik pada tautan produk.',
                  'No product link clicks recorded yet.'
                )}
              </p>
            ) : (
              <ul className="mt-2.5 space-y-2">
                {perf.topClickedLinks.map((lnk) => (
                  <li
                    key={lnk.linkCode}
                    className="flex items-center justify-between gap-2 rounded-[10px] bg-[#FFFFFF] px-3 py-2 border border-[#E7EBE8] text-xs"
                  >
                    <span className="truncate font-medium text-[#171A18]">{lnk.title}</span>
                    <span className="shrink-0 font-bold tabular-nums text-[#5B8DEF]">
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
      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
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
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] px-4 py-6 text-center text-xs text-[#68716B]">
            {bi(
              'Aktivitas Anda masih kosong. Buat link affiliate dan bagikan produk DGOINKS untuk mulai mencatat aktivitas real-time.',
              'No recent activity yet. Create an affiliate link and share DGOINKS products to start tracking.'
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
    </div>
  );
}
