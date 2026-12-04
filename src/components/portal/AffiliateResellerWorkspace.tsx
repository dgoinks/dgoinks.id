import {
  BadgeCheck,
  BarChart2,
  Bell,
  Box,
  Check,
  Coins,
  Copy,
  CreditCard,
  Download,
  HelpCircle,
  LayoutDashboard,
  Link2,
  Megaphone,
  QrCode,
  Receipt,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  UserCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AuthenticatedUser } from '../../shared/ecosystem';
import {
  AFFILIATE_RESELLER_SIDEBAR_MENUS,
  type AffiliateResellerMenuKey,
} from '../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface AffiliateOverviewData {
  profile: {
    id: string;
    affiliateCode: string;
    activationStatus: string;
    totalClicks: number;
    totalOrders: number;
    totalAttributedSales: number;
    totalCommissionEarned: number;
    availableForPayout: number;
    totalPaidOut: number;
    committedPayouts: number;
    defaultChannel: string | null;
    bio: string | null;
    activatedAt: string | null;
  };
  links: Array<{
    id: string;
    productId: string | null;
    linkCode: string;
    linkType: string;
    title: string;
    targetPath: string;
    sharePath: string;
    qrDataUrl: string | null;
    clicksCount: number;
    ordersCount: number;
    attributedSalesAmount: number;
    isActive: boolean;
    createdAt: string;
  }>;
  recentClicks: Array<{
    id: string;
    linkCode: string;
    ipHash: string | null;
    referer: string | null;
    targetPath: string;
    createdAt: string;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    orderStatus: string;
    paymentStatus: string;
    subtotalAmount: number;
    totalAmount: number;
    affiliateCode: string | null;
    cityLabel: string;
    createdAt: string;
  }>;
  commissions: Array<{
    id: string;
    commissionNumber: string;
    sourceOrderNumber: string;
    eligibleBaseAmount: number;
    commissionAmount: number;
    status: string;
    calculatedAt: string;
  }>;
  payouts: Array<{
    id: string;
    payoutNumber: string;
    requestedAmount: number;
    bankName: string;
    bankAccountNumber: string;
    bankAccountHolder: string;
    status: string;
    notes: string | null;
    createdAt: string;
    paidAt: string | null;
  }>;
  catalogProducts: Array<{
    id: string;
    name: string;
    slug: string;
    sku: string | null;
    priceAmount: number;
    unitLabel: string;
    imageUrl: string | null;
    shortDescription: string;
    halalReference: string | null;
  }>;
  promotionalMaterials: Array<{
    id: string;
    title: string;
    channel: string;
    caption: string;
  }>;
}

interface AffiliateResellerWorkspaceProps {
  user: AuthenticatedUser;
  onOpenNotificationsTab?: () => void;
}

const MENU_ICON_MAP: Record<AffiliateResellerMenuKey, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  profile: UserCircle,
  digital_card: BadgeCheck,
  affiliate_links: Link2,
  product_catalog: Box,
  product_links: ShoppingBag,
  qr_promotion: QrCode,
  click_statistics: BarChart2,
  referral_orders: Receipt,
  attributed_sales: TrendingUp,
  commission: Coins,
  payout_history: CreditCard,
  promotional_materials: Megaphone,
  notifications: Bell,
  help: HelpCircle,
};

function formatRp(amount: number): string {
  return `Rp ${Math.round(amount || 0).toLocaleString('id-ID')}`;
}

export function AffiliateResellerWorkspace({
  user,
  onOpenNotificationsTab,
}: AffiliateResellerWorkspaceProps) {
  const { language, bi } = useLocalizedCopy();
  const [activeMenu, setActiveMenu] = useState<AffiliateResellerMenuKey>('overview');
  const [data, setData] = useState<AffiliateOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [creatingLinkFor, setCreatingLinkFor] = useState<string | null>(null);
  const [customCampaignTitle, setCustomCampaignTitle] = useState('');

  // Payout form state
  const [payoutAmount, setPayoutAmount] = useState('50000');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState(user.fullName);
  const [payoutNotes, setPayoutNotes] = useState('');
  const [payoutMsg, setPayoutMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submittingPayout, setSubmittingPayout] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/affiliate/overview', { credentials: 'same-origin' });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat dashboard Affiliate Reseller.', 'Unable to load Affiliate Reseller dashboard.'));
        return;
      }
      setData(json as AffiliateOverviewData);
    } catch {
      setError(bi('Gangguan jaringan saat memuat data Affiliate Reseller.', 'Network error loading affiliate data.'));
    } finally {
      setLoading(false);
    }
  }, [bi]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://dgoinks.id';

  const copyText = (key: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => undefined);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleCreateProductLink = async (productId: string | null, title?: string) => {
    setCreatingLinkFor(productId ?? 'campaign');
    try {
      const res = await apiFetch('/api/affiliate/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId,
          title: title || undefined,
        }),
      });
      if (res.ok) {
        setCustomCampaignTitle('');
        await loadOverview();
        setActiveMenu(productId ? 'product_links' : 'affiliate_links');
      }
    } finally {
      setCreatingLinkFor(null);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayoutMsg(null);
    setSubmittingPayout(true);
    try {
      const res = await apiFetch('/api/affiliate/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          requestedAmount: Number(payoutAmount),
          bankName,
          bankAccountNumber,
          bankAccountHolder,
          notes: payoutNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPayoutMsg({
          type: 'error',
          text: json.message ?? bi('Gagal mengirim permintaan pencairan.', 'Failed to submit payout request.'),
        });
        return;
      }
      setPayoutMsg({
        type: 'success',
        text: json.message ?? bi('Pengajuan pencairan komisi tercatat.', 'Payout request recorded.'),
      });
      setBankAccountNumber('');
      setPayoutNotes('');
      await loadOverview();
    } finally {
      setSubmittingPayout(false);
    }
  };

  const primaryStorefrontLink = useMemo(() => {
    if (!data) return null;
    return data.links.find((l) => l.linkType === 'storefront') ?? data.links[0] ?? null;
  }, [data]);

  const productLinksOnly = useMemo(
    () => (data?.links ?? []).filter((l) => l.linkType === 'product'),
    [data]
  );

  if (loading) return <LoadingState rows={4} />;
  if (error || !data) return <ErrorState message={error ?? 'Data unavailable'} onRetry={loadOverview} />;

  const { profile, links, recentClicks, orders, commissions, payouts, catalogProducts, promotionalMaterials } = data;
  const fullStoreUrl = primaryStorefrontLink
    ? `${originUrl}${primaryStorefrontLink.sharePath}`
    : `${originUrl}/#products?ref=${encodeURIComponent(profile.affiliateCode)}`;

  return (
    <div className="space-y-6" data-testid="dashboard-affiliate-reseller">
      {/* Top Banner */}
      <Card padding="md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#28643B]">
              {bi('Dashboard Resmi Affiliate Reseller', 'Official Affiliate Reseller Dashboard')} ·{' '}
              <span className="font-mono tabular-nums">{user.memberId}</span> ·{' '}
              <span className="font-mono tabular-nums">{profile.affiliateCode}</span>
            </p>
            <h2 className="mt-0.5 font-display text-xl font-bold text-[#17211B]">
              {user.fullName}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              tone={profile.activationStatus === 'ACTIVE' ? 'success' : 'warning'}
              label={profile.activationStatus}
            />
            <Button variant="outline" size="sm" onClick={loadOverview}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('Segarkan', 'Refresh')}</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* 15-Menu Sidebar + Workspace Viewport */}
      <div className="grid gap-5 lg:grid-cols-12">
        <nav
          aria-label={bi('Menu Affiliate Reseller (15 menu)', 'Affiliate Reseller 15 Menus')}
          data-testid="affiliate-15-menu-nav"
          className="lg:col-span-3 flex gap-1.5 overflow-x-auto rounded-[16px] border border-[#DCE8D0] bg-[#FFFFFF] p-2 lg:flex-col"
        >
          {AFFILIATE_RESELLER_SIDEBAR_MENUS.map((item) => {
            const Icon = MENU_ICON_MAP[item.key];
            const active = activeMenu === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveMenu(item.key)}
                data-testid={`aff-menu-${item.key}`}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[40px] shrink-0 items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#DDF2C5] text-[#28643B] font-semibold'
                    : 'text-[#5A695E] hover:bg-[#FAFFF4] hover:text-[#17211B]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{language === 'id' ? item.labelId : item.labelEn}</span>
              </button>
            );
          })}
        </nav>

        <div className="lg:col-span-9 space-y-5">
          {/* 1. OVERVIEW */}
          {activeMenu === 'overview' ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card padding="md">
                  <p className="text-xs text-[#5A695E]">{bi('Total Klik Link', 'Total Clicks')}</p>
                  <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                    {profile.totalClicks}
                  </p>
                </Card>
                <Card padding="md">
                  <p className="text-xs text-[#5A695E]">{bi('Order Rujukan', 'Referral Orders')}</p>
                  <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#28643B]">
                    {profile.totalOrders}
                  </p>
                </Card>
                <Card padding="md">
                  <p className="text-xs text-[#5A695E]">{bi('Penjualan Teratribusi', 'Attributed Sales')}</p>
                  <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                    {formatRp(profile.totalAttributedSales)}
                  </p>
                </Card>
                <Card padding="md">
                  <p className="text-xs text-[#5A695E]">{bi('Komisi Produk', 'Product Commission')}</p>
                  <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                    {formatRp(profile.totalCommissionEarned)}
                  </p>
                </Card>
              </div>

              <Card padding="lg">
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Tautan Toko Utama Affiliate Anda', 'Your Primary Affiliate Storefront Link')}
                </h3>
                <p className="mt-1 text-xs text-[#5A695E]">
                  {bi(
                    'Bagikan tautan berikut. Pelanggan berbelanja langsung dari jaringan resmi DGOINKS tanpa perlu Anda menyimpan atau mengirim stok.',
                    'Share this link. Customers buy directly from official DGOINKS inventory without any stock handling required from you.'
                  )}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={fullStoreUrl}
                    aria-label={bi('URL Tautan Affiliate Utama', 'Primary Affiliate URL')}
                    className="min-w-[240px] flex-1 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 font-mono text-xs text-[#17211B]"
                  />
                  <Button variant="primary" size="sm" onClick={() => copyText('main', fullStoreUrl)}>
                    {copiedKey === 'main' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    <span>{copiedKey === 'main' ? bi('Disalin', 'Copied') : bi('Salin Tautan', 'Copy Link')}</span>
                  </Button>
                </div>
              </Card>
            </div>
          ) : null}

          {/* 2. PROFILE */}
          {activeMenu === 'profile' ? (
            <Card padding="lg" className="space-y-4">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Profil Affiliate Reseller', 'Affiliate Reseller Profile')}
              </h3>
              <dl className="grid gap-4 sm:grid-cols-2 text-sm">
                <div className="rounded-[12px] border border-[#DCE8D0] p-3">
                  <dt className="text-xs text-[#5A695E]">{bi('Nama Anggota', 'Member Name')}</dt>
                  <dd className="mt-0.5 font-semibold text-[#17211B]">{user.fullName}</dd>
                </div>
                <div className="rounded-[12px] border border-[#DCE8D0] p-3">
                  <dt className="text-xs text-[#5A695E]">{bi('ID Anggota', 'Member ID')}</dt>
                  <dd className="mt-0.5 font-mono font-semibold tabular-nums text-[#28643B]">{user.memberId}</dd>
                </div>
                <div className="rounded-[12px] border border-[#DCE8D0] p-3">
                  <dt className="text-xs text-[#5A695E]">{bi('Kode Affiliate', 'Affiliate Code')}</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#28643B]">{profile.affiliateCode}</dd>
                </div>
                <div className="rounded-[12px] border border-[#DCE8D0] p-3">
                  <dt className="text-xs text-[#5A695E]">{bi('Model Operasional', 'Operational Model')}</dt>
                  <dd className="mt-0.5 font-medium text-[#17211B]">
                    {bi('Affiliate Marketing (Tanpa Stok & Tanpa Biaya Bulanan)', 'Affiliate Marketing (Zero Stock & Zero Monthly Fee)')}
                  </dd>
                </div>
              </dl>
            </Card>
          ) : null}

          {/* 3. DIGITAL MEMBER CARD */}
          {activeMenu === 'digital_card' ? (
            <Card padding="lg">
              <div className="rounded-[20px] border border-[#28643B] bg-gradient-to-br from-[#28643B] to-[#174B3D] p-6 text-[#FAFFF4] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
                <div className="space-y-2">
                  <p className="text-xs font-semibold tracking-wide text-[#A8D92F]">
                    PT AINK JAYA SEJAHTERA · DGOINKS NATURAL GOODNESS
                  </p>
                  <h3 className="font-display text-2xl font-bold">{user.fullName}</h3>
                  <p className="font-mono text-sm tabular-nums text-[#DDF2C5]">
                    {bi('ID Anggota', 'Member ID')}: {user.memberId} · {bi('Kode Affiliate', 'Affiliate')}: {profile.affiliateCode}
                  </p>
                  <p className="text-xs text-[#DDF2C5]">
                    {bi('Mitra Resmi Affiliate Reseller Terverifikasi', 'Verified Official Affiliate Reseller')}
                  </p>
                </div>
                {primaryStorefrontLink?.qrDataUrl ? (
                  <div className="rounded-[14px] bg-[#FFFFFF] p-2.5 self-start sm:self-center">
                    <img
                      src={primaryStorefrontLink.qrDataUrl}
                      alt={`QR ${profile.affiliateCode}`}
                      className="h-28 w-28"
                    />
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          {/* 4. AFFILIATE LINKS */}
          {activeMenu === 'affiliate_links' ? (
            <Card padding="lg" className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#17211B]">
                    {bi('Daftar Tautan Affiliate', 'Affiliate Links')}
                  </h3>
                  <p className="text-xs text-[#5A695E]">
                    {bi('Buat tautan kampanye atau salin tautan storefront Anda.', 'Create campaign links or copy your storefront links.')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customCampaignTitle}
                    onChange={(e) => setCustomCampaignTitle(e.target.value)}
                    placeholder={bi('Nama kampanye baru...', 'New campaign title...')}
                    aria-label={bi('Nama kampanye link affiliate', 'Campaign link title')}
                    className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#17211B]"
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={creatingLinkFor === 'campaign'}
                    onClick={() => handleCreateProductLink(null, customCampaignTitle || 'Kampanye Komunitas')}
                  >
                    <span>{bi('Buat Link Baru', 'Create Link')}</span>
                  </Button>
                </div>
              </div>

              <div className="divide-y divide-[#DCE8D0] rounded-[14px] border border-[#DCE8D0]">
                {links.map((lnk) => {
                  const full = `${originUrl}${lnk.sharePath}`;
                  return (
                    <div key={lnk.id} className="p-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#17211B]">{lnk.title}</p>
                        <p className="font-mono text-xs text-[#5A695E] truncate">{full}</p>
                        <p className="mt-1 text-xs text-[#5A695E] tabular-nums">
                          {lnk.clicksCount} {bi('klik', 'clicks')} · {lnk.ordersCount} {bi('order', 'orders')} ·{' '}
                          {formatRp(lnk.attributedSalesAmount)}
                        </p>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => copyText(lnk.id, full)}>
                        {copiedKey === lnk.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedKey === lnk.id ? bi('Disalin', 'Copied') : bi('Salin', 'Copy')}</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </Card>
          ) : null}

          {/* 5. PRODUCT CATALOG */}
          {activeMenu === 'product_catalog' ? (
            <Card padding="lg" className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#17211B]">
                  {bi('Katalog Produk Resmi untuk Promosi Affiliate', 'Official Catalog for Affiliate Promotion')}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi(
                    'Buat tautan produk khusus hanya dengan satu klik. Pengiriman ditangani pusat & DGOINKS Hub.',
                    'Generate product-specific affiliate links in one click. Fulfillment is handled by HQ & DGOINKS Hubs.'
                  )}
                </p>
              </div>
              {catalogProducts.length === 0 ? (
                <EmptyState
                  title={bi('Belum Ada Produk Aktif', 'No Active Products')}
                  description={bi('Produk aktif dari katalog resmi akan muncul di sini.', 'Active catalog products appear here.')}
                />
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {catalogProducts.map((prod) => (
                    <div key={prod.id} className="rounded-[14px] border border-[#DCE8D0] p-4 flex flex-col justify-between">
                      <div>
                        <p className="font-mono text-[11px] text-[#5A695E]">{prod.sku || prod.slug}</p>
                        <h4 className="mt-0.5 font-display text-base font-bold text-[#17211B]">{prod.name}</h4>
                        <p className="mt-1 text-sm font-bold tabular-nums text-[#28643B]">
                          {formatRp(prod.priceAmount)} <span className="text-xs font-normal text-[#5A695E]">/ {prod.unitLabel}</span>
                        </p>
                        <p className="mt-1.5 text-xs text-[#5A695E] line-clamp-2">{prod.shortDescription}</p>
                      </div>
                      <div className="mt-4">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={creatingLinkFor === prod.id}
                          onClick={() => handleCreateProductLink(prod.id, prod.name)}
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{bi('Buat Link Produk', 'Create Product Link')}</span>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {/* 6. PRODUCT LINKS */}
          {activeMenu === 'product_links' ? (
            <Card padding="lg" className="space-y-4">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Tautan Produk Khusus', 'Product-Specific Links')}
              </h3>
              {productLinksOnly.length === 0 ? (
                <EmptyState
                  title={bi('Belum Ada Link Produk Khusus', 'No Product Links Created')}
                  description={bi('Buka menu Katalog Produk untuk membuat link per produk.', 'Open Product Catalog to generate a product link.')}
                  action={
                    <Button variant="primary" size="sm" onClick={() => setActiveMenu('product_catalog')}>
                      {bi('Buka Katalog Produk', 'Open Product Catalog')}
                    </Button>
                  }
                />
              ) : (
                <div className="divide-y divide-[#DCE8D0] rounded-[14px] border border-[#DCE8D0]">
                  {productLinksOnly.map((lnk) => {
                    const full = `${originUrl}${lnk.sharePath}`;
                    return (
                      <div key={lnk.id} className="p-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm font-semibold text-[#17211B]">{lnk.title}</p>
                          <p className="font-mono text-xs text-[#5A695E]">{full}</p>
                          <p className="mt-1 text-xs text-[#5A695E] tabular-nums">
                            {lnk.clicksCount} {bi('klik', 'clicks')} · {lnk.ordersCount} {bi('order', 'orders')} ·{' '}
                            {formatRp(lnk.attributedSalesAmount)}
                          </p>
                        </div>
                        <Button variant="outline" size="sm" onClick={() => copyText(lnk.id, full)}>
                          {copiedKey === lnk.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedKey === lnk.id ? bi('Disalin', 'Copied') : bi('Salin Link', 'Copy Link')}</span>
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          ) : null}

          {/* 7. QR PROMOTION */}
          {activeMenu === 'qr_promotion' ? (
            <Card padding="lg" className="space-y-4">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Promosi QR Code Resmi', 'Official QR Code Promotion')}
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {links.map((lnk) => (
                  <div key={lnk.id} className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 flex items-center gap-4">
                    {lnk.qrDataUrl ? (
                      <img
                        src={lnk.qrDataUrl}
                        alt={`QR ${lnk.title}`}
                        className="h-24 w-24 shrink-0 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-1"
                      />
                    ) : null}
                    <div className="min-w-0 space-y-2">
                      <p className="text-sm font-bold text-[#17211B] truncate">{lnk.title}</p>
                      <p className="font-mono text-[11px] text-[#5A695E] truncate">{lnk.linkCode}</p>
                      {lnk.qrDataUrl ? (
                        <a
                          href={lnk.qrDataUrl}
                          download={`QR-${lnk.linkCode}.png`}
                          className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#28643B] bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#28643B] hover:bg-[#DDF2C5]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{bi('Unduh QR PNG', 'Download QR PNG')}</span>
                        </a>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {/* 8. CLICK STATISTICS */}
          {activeMenu === 'click_statistics' ? (
            <Card padding="lg" className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#17211B]">
                  {bi('Statistik Klik & Kunjungan', 'Click & Traffic Statistics')}
                </h3>
                <span className="font-mono text-sm font-bold tabular-nums text-[#28643B]">
                  {profile.totalClicks} {bi('Total Klik', 'Total Clicks')}
                </span>
              </div>
              {recentClicks.length === 0 ? (
                <EmptyState
                  title={bi('Belum Ada Klik Tercatat', 'No Click Events Yet')}
                  description={bi('Klik dari tautan / QR affiliate Anda akan tercatat otomatis di sini.', 'Clicks from your affiliate links or QR codes appear here.')}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                        <th className="py-2 pr-3">{bi('Waktu', 'Timestamp')}</th>
                        <th className="py-2 pr-3">{bi('Kode Link', 'Link Code')}</th>
                        <th className="py-2 pr-3">{bi('Tujuan', 'Target Path')}</th>
                        <th className="py-2">{bi('Hash Pengunjung', 'Visitor Hash')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE8D0]">
                      {recentClicks.map((c) => (
                        <tr key={c.id}>
                          <td className="py-2 pr-3 font-mono tabular-nums">{c.createdAt.slice(0, 16).replace('T', ' ')}</td>
                          <td className="py-2 pr-3 font-mono font-semibold text-[#28643B]">{c.linkCode}</td>
                          <td className="py-2 pr-3 text-[#5A695E]">{c.targetPath}</td>
                          <td className="py-2 font-mono text-[#7F8D82]">{c.ipHash || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}

          {/* 9. REFERRAL ORDERS */}
          {activeMenu === 'referral_orders' ? (
            <Card padding="lg" className="space-y-4">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Pesanan Rujukan (Privasi Pembeli Terlindungi)', 'Referral Orders (Privacy-Protected)')}
              </h3>
              {orders.length === 0 ? (
                <EmptyState
                  title={bi('Belum Ada Pesanan Rujukan', 'No Referral Orders Yet')}
                  description={bi('Pesanan produk melalui tautan affiliate Anda akan muncul di sini.', 'Product orders placed via your affiliate links appear here.')}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                        <th className="py-2 pr-3">{bi('No. Pesanan', 'Order No.')}</th>
                        <th className="py-2 pr-3">{bi('Wilayah', 'Region')}</th>
                        <th className="py-2 pr-3">{bi('Status Order', 'Order Status')}</th>
                        <th className="py-2 pr-3">{bi('Pembayaran', 'Payment')}</th>
                        <th className="py-2 text-right">{bi('Total Produk', 'Order Total')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE8D0]">
                      {orders.map((ord) => (
                        <tr key={ord.id}>
                          <td className="py-2 pr-3 font-mono font-semibold text-[#17211B]">{ord.orderNumber}</td>
                          <td className="py-2 pr-3 text-[#5A695E]">{ord.cityLabel}</td>
                          <td className="py-2 pr-3">{ord.orderStatus}</td>
                          <td className="py-2 pr-3 font-semibold">{ord.paymentStatus}</td>
                          <td className="py-2 text-right font-mono font-semibold tabular-nums">{formatRp(ord.totalAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}

          {/* 10. ATTRIBUTED SALES */}
          {activeMenu === 'attributed_sales' ? (
            <Card padding="lg" className="space-y-4">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Ringkasan Penjualan Teratribusi', 'Attributed Sales Breakdown')}
              </h3>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
                  <p className="text-xs text-[#5A695E]">{bi('Total Penjualan Teratribusi', 'Total Attributed Sales')}</p>
                  <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                    {formatRp(profile.totalAttributedSales)}
                  </p>
                </div>
                <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
                  <p className="text-xs text-[#5A695E]">{bi('Order Lunas (Paid)', 'Paid Orders')}</p>
                  <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                    {orders.filter((o) => o.paymentStatus === 'paid').length}
                  </p>
                </div>
                <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
                  <p className="text-xs text-[#5A695E]">{bi('Rasio Konversi', 'Conversion Rate')}</p>
                  <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                    {profile.totalClicks > 0
                      ? `${((profile.totalOrders / profile.totalClicks) * 100).toFixed(1)}%`
                      : '0.0%'}
                  </p>
                </div>
              </div>
            </Card>
          ) : null}

          {/* 11. COMMISSION */}
          {activeMenu === 'commission' ? (
            <Card padding="lg" className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#17211B]">
                  {bi('Komisi Transaksi Produk Level-1', 'Level-1 Product Order Commissions')}
                </h3>
                <p className="mt-1 text-xs text-[#5A695E]">
                  {bi(
                    'Komisi dihitung murni dari pesanan produk fisik lunas sesuai kebijakan aktif (tidak pernah ada komisi dari biaya pendaftaran Rp50.000).',
                    'Commissions are calculated strictly from verified paid physical product orders (never from Rp50,000 registration fees).'
                  )}
                </p>
              </div>
              {commissions.length === 0 ? (
                <EmptyState
                  title={bi('Belum Ada Komisi Tercatat', 'No Commission Records Yet')}
                  description={bi('Komisi muncul otomatis saat order rujukan terverifikasi lunas.', 'Commissions appear once attributed orders are verified paid.')}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                        <th className="py-2 pr-3">{bi('No. Komisi', 'Commission No.')}</th>
                        <th className="py-2 pr-3">{bi('Sumber Order', 'Source Order')}</th>
                        <th className="py-2 pr-3">{bi('Status', 'Status')}</th>
                        <th className="py-2 text-right">{bi('Nominal Komisi', 'Commission')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE8D0]">
                      {commissions.map((c) => (
                        <tr key={c.id}>
                          <td className="py-2 pr-3 font-mono font-semibold">{c.commissionNumber}</td>
                          <td className="py-2 pr-3 font-mono">{c.sourceOrderNumber}</td>
                          <td className="py-2 pr-3">{c.status}</td>
                          <td className="py-2 text-right font-mono font-bold tabular-nums text-[#28643B]">
                            {formatRp(c.commissionAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}

          {/* 12. PAYOUT HISTORY */}
          {activeMenu === 'payout_history' ? (
            <div className="space-y-5">
              <Card padding="lg">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#17211B]">
                      {bi('Ajukan Pencairan Komisi', 'Request Commission Payout')}
                    </h3>
                    <p className="text-xs text-[#5A695E]">
                      {bi('Saldo tersedia untuk dicairkan:', 'Available for payout:')}{' '}
                      <strong className="font-mono text-[#28643B] tabular-nums">
                        {formatRp(profile.availableForPayout)}
                      </strong>
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[#5A695E] tabular-nums">
                    {bi('Sudah dibayarkan:', 'Paid out:')} {formatRp(profile.totalPaidOut)}
                  </span>
                </div>

                {payoutMsg ? (
                  <p
                    className={`mt-3 text-xs font-medium ${
                      payoutMsg.type === 'success' ? 'text-[#28643B]' : 'text-[#9F303F]'
                    }`}
                  >
                    {payoutMsg.text}
                  </p>
                ) : null}

                <form onSubmit={handleRequestPayout} className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#17211B]" htmlFor="po-amount">
                      {bi('Nominal Pencairan (min Rp10.000)', 'Payout Amount (min Rp10,000)')}
                    </label>
                    <input
                      id="po-amount"
                      type="number"
                      min={10000}
                      value={payoutAmount}
                      onChange={(e) => setPayoutAmount(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#17211B]" htmlFor="po-bank">
                      {bi('Nama Bank / E-Wallet', 'Bank / E-Wallet Name')}
                    </label>
                    <input
                      id="po-bank"
                      type="text"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="BCA / BRI / Mandiri"
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#17211B]" htmlFor="po-acc">
                      {bi('Nomor Rekening', 'Account Number')}
                    </label>
                    <input
                      id="po-acc"
                      type="text"
                      value={bankAccountNumber}
                      onChange={(e) => setBankAccountNumber(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#17211B]" htmlFor="po-holder">
                      {bi('Nama Pemilik Rekening', 'Account Holder Name')}
                    </label>
                    <input
                      id="po-holder"
                      type="text"
                      value={bankAccountHolder}
                      onChange={(e) => setBankAccountHolder(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Button type="submit" variant="primary" size="sm" disabled={submittingPayout}>
                      <span>{bi('Kirim Permintaan Pencairan', 'Submit Payout Request')}</span>
                    </Button>
                  </div>
                </form>
              </Card>

              <Card padding="lg">
                <h4 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Riwayat Pencairan Komisi', 'Payout History')}
                </h4>
                {payouts.length === 0 ? (
                  <p className="mt-2 text-xs text-[#5A695E]">
                    {bi('Belum ada riwayat pencairan komisi.', 'No payout requests submitted yet.')}
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-[#DCE8D0]">
                    {payouts.map((p) => (
                      <div key={p.id} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-mono font-semibold text-[#17211B]">{p.payoutNumber}</p>
                          <p className="text-[#5A695E]">
                            {p.bankName} · {p.bankAccountNumber} ({p.bankAccountHolder})
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono font-bold tabular-nums text-[#28643B]">
                            {formatRp(p.requestedAmount)}
                          </p>
                          <p className="text-[11px] uppercase text-[#5A695E]">{p.status}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          ) : null}

          {/* 13. PROMOTIONAL MATERIALS */}
          {activeMenu === 'promotional_materials' ? (
            <Card padding="lg" className="space-y-4">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Materi Promosi Resmi Affiliate', 'Official Promotional Materials')}
              </h3>
              <div className="space-y-3">
                {promotionalMaterials.map((mat) => {
                  const fullCopy = `${mat.caption}\n\n${fullStoreUrl}`;
                  return (
                    <div key={mat.id} className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-display text-sm font-bold text-[#17211B]">{mat.title}</h4>
                        <span className="text-xs text-[#4F9D45]">{mat.channel}</span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#5A695E] whitespace-pre-line">{fullCopy}</p>
                      <Button variant="outline" size="sm" onClick={() => copyText(mat.id, fullCopy)}>
                        {copiedKey === mat.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedKey === mat.id ? bi('Tersalin', 'Copied') : bi('Salin Teks & Link', 'Copy Copy + Link')}</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </Card>
          ) : null}

          {/* 14. NOTIFICATIONS */}
          {activeMenu === 'notifications' ? (
            <Card padding="lg" className="space-y-3">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Notifikasi Affiliate Reseller', 'Affiliate Reseller Notifications')}
              </h3>
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Lihat pemberitahuan order rujukan, persetujuan komisi, dan pencairan dana melalui Pusat Notifikasi terpadu.',
                  'View referral order updates, commission approvals, and payout statuses in the unified Notification Center.'
                )}
              </p>
              {onOpenNotificationsTab ? (
                <Button variant="primary" size="sm" onClick={onOpenNotificationsTab}>
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Buka Pusat Notifikasi', 'Open Notification Center')}</span>
                </Button>
              ) : null}
            </Card>
          ) : null}

          {/* 15. HELP */}
          {activeMenu === 'help' ? (
            <Card padding="lg" className="space-y-3">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Pusat Bantuan Affiliate Reseller', 'Affiliate Reseller Help & Policy')}
              </h3>
              <ul className="space-y-2 text-xs leading-relaxed text-[#5A695E]">
                <li>
                  •{' '}
                  {bi(
                    'Affiliate Reseller berfokus penuh pada berbagi tautan & QR promo produk resmi DGOINKS.',
                    'Affiliate Resellers focus on sharing official DGOINKS product links & QR promos.'
                  )}
                </li>
                <li>
                  •{' '}
                  {bi(
                    'Tidak ada pembelian stok wajib, tidak ada pengelolaan gudang pribadi, dan tidak ada iuran bulanan.',
                    'Zero mandatory stock purchases, zero personal inventory handling, and zero monthly fees.'
                  )}
                </li>
                <li>
                  •{' '}
                  {bi(
                    'Pembelian menggunakan tautan pribadi Anda tidak menghasilkan komisi (anti self-referral).',
                    'Self-purchases via your own affiliate link are excluded from commissions.'
                  )}
                </li>
                <li>
                  •{' '}
                  {bi(
                    'Komisi Level-1 hanya dihitung dari pesanan produk fisik lunas, dan tidak pernah dari biaya pendaftaran Rp50.000.',
                    'Level-1 commissions are paid strictly on verified paid product orders, never on Rp50,000 registration fees.'
                  )}
                </li>
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
