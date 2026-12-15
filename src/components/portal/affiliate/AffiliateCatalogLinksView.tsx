import {
  Check,
  Copy,
  Download,
  Eye,
  Link2,
  MessageCircle,
  Package,
  Power,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useMemo, useState } from 'react';
import type { ProductRecord } from '../../../shared/ecosystem';
import type { AffiliateVoMenuKey } from '../../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../../utils/languageContext';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/StateViews';
import { StatusBadge } from '../../ui/StatusBadge';
import {
  formatRp,
  mergeCatalogProducts,
  shareAffiliateLink,
  type AffiliateCatalogProductItem,
  type AffiliateLinkItem,
  type AffiliateOverviewData,
} from './types';

interface AffiliateCatalogLinksViewProps {
  mode: 'product_catalog' | 'affiliate_links';
  data: AffiliateOverviewData;
  publicProducts: ProductRecord[];
  originUrl: string;
  creatingLinkFor: string | null;
  togglingLinkId?: string | null;
  onCreateLink: (productId: string | null, title?: string) => Promise<void>;
  onToggleLink?: (linkId: string) => Promise<void>;
  onNavigateMenu: (menu: AffiliateVoMenuKey) => void;
  onShowToast: (msg: string) => void;
}

export function AffiliateCatalogLinksView({
  mode,
  data,
  publicProducts,
  originUrl,
  creatingLinkFor,
  togglingLinkId = null,
  onCreateLink,
  onToggleLink,
  onNavigateMenu,
  onShowToast,
}: AffiliateCatalogLinksViewProps) {
  const { bi } = useLocalizedCopy();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [campaignTitle, setCampaignTitle] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [detailProduct, setDetailProduct] = useState<AffiliateCatalogProductItem | null>(null);
  const [qrModal, setQrModal] = useState<{
    title: string;
    url: string;
    qrDataUrl: string | null;
  } | null>(null);
  const [failedImgIds, setFailedImgIds] = useState<Record<string, boolean>>({});

  const mergedProducts = useMemo(
    () => mergeCatalogProducts(data.catalogProducts, publicProducts),
    [data.catalogProducts, publicProducts]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of mergedProducts) {
      if (p.categoryName) set.add(p.categoryName);
    }
    return Array.from(set);
  }, [mergedProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedProducts.filter((p) => {
      if (selectedCategory !== 'all' && (p.categoryName || '') !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.shortDescription ?? '').toLowerCase().includes(q) ||
        (p.categoryName ?? '').toLowerCase().includes(q)
      );
    });
  }, [mergedProducts, searchQuery, selectedCategory]);

  const linkByProductId = useMemo(() => {
    const map = new Map<string, AffiliateLinkItem>();
    for (const l of data.links) {
      if (l.productId && !map.has(l.productId)) {
        map.set(l.productId, l);
      }
    }
    return map;
  }, [data.links]);

  const primaryStoreLink = useMemo(
    () => data.links.find((l) => l.linkType === 'storefront') ?? data.links[0] ?? null,
    [data.links]
  );

  const copyWithFeedback = (key: string, url: string, label?: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(url).catch(() => undefined);
    }
    setCopiedId(key);
    onShowToast(
      label
        ? bi(`Link ${label} berhasil disalin.`, `${label} link copied.`)
        : bi('Link affiliate berhasil disalin.', 'Affiliate link copied.')
    );
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleShareUrl = async (title: string, url: string) => {
    const result = await shareAffiliateLink({
      title,
      text: bi(`Lihat produk alami resmi DGOINKS (${title}):`, `Check out DGOINKS (${title}):`),
      url,
      onFallbackCopy: () => {},
    });
    onShowToast(
      result === 'shared'
        ? bi('Membuka menu bagikan perangkat.', 'Opened device share sheet.')
        : bi('Link siap dibagikan — telah disalin ke clipboard.', 'Link copied to clipboard.')
    );
  };

  const openWhatsAppShare = (productName: string, priceAmount: number | null, url: string) => {
    const priceText = priceAmount ? ` (${formatRp(priceAmount)})` : '';
    const msg = encodeURIComponent(
      bi(
        `Halo, saya merekomendasikan *${productName}*${priceText} resmi dari DGOINKS (PT AINK JAYA SEJAHTERA). Pesan langsung melalui tautan resmi ini ya: ${url}`,
        `Hi! Check out official *${productName}*${priceText} from DGOINKS via my referral link: ${url}`
      )
    );
    const waUrl = `https://wa.me/?text=${msg}`;
    if (typeof window !== 'undefined') {
      window.location.assign(waUrl);
    }
  };

  const openQrForProductOrLink = async (title: string, shareUrl: string, existingQr?: string | null) => {
    let qrDataUrl = existingQr ?? null;
    if (!qrDataUrl) {
      try {
        qrDataUrl = await QRCode.toDataURL(shareUrl, { width: 260, margin: 1 });
      } catch {
        qrDataUrl = null;
      }
    }
    setQrModal({ title, url: shareUrl, qrDataUrl });
  };

  const renderStockInfo = (avail: number | null | undefined) => {
    if (avail === null || avail === undefined) {
      return (
        <span className="text-[11px] font-medium text-[#174B3D]">
          {bi('Produk Resmi Aktif', 'Active Official Product')}
        </span>
      );
    }
    if (avail <= 0) {
      return (
        <span className="text-[11px] font-semibold text-[#E56D7C]">
          {bi('Stok Pusat Habis', 'Currently Out of Stock')}
        </span>
      );
    }
    if (avail <= 10) {
      return (
        <span className="text-[11px] font-semibold text-[#F0AD55] tabular-nums">
          {bi(`Stok Menipis (${avail})`, `Low Stock (${avail})`)}
        </span>
      );
    }
    return (
      <span className="text-[11px] font-semibold text-[#174B3D] tabular-nums">
        {bi(`Tersedia (${avail})`, `In Stock (${avail})`)}
      </span>
    );
  };

  if (mode === 'product_catalog') {
    return (
      <div className="space-y-4" data-testid="affiliate-vo-catalog">
        <div className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#171A18]">
                {bi('Katalog Produk Resmi Affiliate', 'Official Affiliate Product Catalog')}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi(
                  `Tanpa beli stok & harga resmi perusahaan. Komisi ${((data.defaultCommissionRateBps ?? 500) / 100).toFixed(2).replace(/\.00$/, '')}% dibayar PT AINK JAYA SEJAHTERA dari Net Eligible Product Sales.`,
                  `Zero inventory & official pricing. ${((data.defaultCommissionRateBps ?? 500) / 100).toFixed(2).replace(/\.00$/, '')}% paid by PT AINK JAYA SEJAHTERA on Net Eligible Product Sales.`
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateMenu('affiliate_links')}
              className="inline-flex min-h-[40px] items-center gap-1.5 self-start rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-1.5 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer shrink-0"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {bi(`Kelola Link Saya (${data.links.length})`, `My Links (${data.links.length})`)}
              </span>
            </button>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={bi('Cari produk, kategori, atau SKU...', 'Search product, category, or SKU...')}
                className="h-11 w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs sm:text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            {categories.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`min-h-[38px] shrink-0 rounded-[10px] px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    selectedCategory === 'all'
                      ? 'bg-[#174B3D] text-[#FFFFFF]'
                      : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B] hover:text-[#171A18]'
                  }`}
                >
                  {bi('Semua', 'All')}
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[38px] shrink-0 rounded-[10px] px-3 text-xs font-semibold transition-colors cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-[#174B3D] text-[#FFFFFF]'
                        : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B] hover:text-[#171A18]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {filteredProducts.length === 0 ? (
          <EmptyState
            title={bi('Produk tidak ditemukan', 'No matching products')}
            description={bi(
              'Coba kata kunci lain atau pilih kategori Semua untuk melihat seluruh produk resmi DGOINKS.',
              'Try another search term or select All categories.'
            )}
          />
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {filteredProducts.map((product) => {
              const existingLink = linkByProductId.get(product.id);
              const linkUrl = existingLink
                ? `${originUrl}${existingLink.sharePath}`
                : `${originUrl}/product/${encodeURIComponent(product.slug)}?ref=${encodeURIComponent(data.profile.affiliateCode)}`;
              const isCopied = copiedId === `prod-${product.id}`;
              const isCreating = creatingLinkFor === product.id;

              return (
                <article
                  key={product.id}
                  className="flex flex-col justify-between rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden"
                >
                  <div className="p-3.5 space-y-3">
                    <div className="flex gap-3.5">
                      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] flex items-center justify-center">
                        {product.imageUrl && !failedImgIds[product.id] ? (
                          <img
                            src={product.imageUrl}
                            alt={product.name}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImgIds((prev) => ({ ...prev, [product.id]: true }))
                            }
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Package className="h-7 w-7 text-[#174B3D]/45" aria-hidden="true" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium text-[#68716B] truncate">
                          {product.categoryName || product.unitLabel || 'Produk Resmi DGOINKS'}
                        </p>
                        <h3 className="mt-0.5 text-sm font-bold text-[#171A18] line-clamp-2">
                          {product.name}
                        </h3>
                        <p className="mt-1 font-display text-base font-bold tabular-nums text-[#174B3D]">
                          {formatRp(product.priceAmount)}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {renderStockInfo(product.availableStock)}
                          <span className="text-[#CBD2CD]">·</span>
                          {product.affiliateEligible && product.commissionEligibilityStatus === 'eligible' ? (
                            <span className="text-[11px] font-bold text-[#174B3D] tabular-nums">
                              {bi(
                                `Komisi ${((product.effectiveCommissionRateBps ?? product.commissionRateBps ?? data.defaultCommissionRateBps ?? 500) / 100).toFixed(2).replace(/\.00$/, '')}% (${formatRp(product.estimatedCommissionAmount ?? Math.round(((product.priceAmount ?? 0) * (product.effectiveCommissionRateBps ?? product.commissionRateBps ?? data.defaultCommissionRateBps ?? 500)) / 10000))})`,
                                `${((product.effectiveCommissionRateBps ?? product.commissionRateBps ?? data.defaultCommissionRateBps ?? 500) / 100).toFixed(2).replace(/\.00$/, '')}% Comm (${formatRp(product.estimatedCommissionAmount ?? Math.round(((product.priceAmount ?? 0) * (product.effectiveCommissionRateBps ?? product.commissionRateBps ?? data.defaultCommissionRateBps ?? 500)) / 10000))})`
                              )}
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-[#68716B]">
                              {bi('Belum Eligible Komisi', 'Commission Not Eligible')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Per-Product Performance Strip */}
                    <div className="grid grid-cols-3 gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 py-2 text-center text-[11px] tabular-nums">
                      <div>
                        <span className="block text-[#68716B]">{bi('Klik', 'Clicks')}</span>
                        <strong className="text-[#171A18]">{product.clicksCount ?? 0}</strong>
                      </div>
                      <div>
                        <span className="block text-[#68716B]">{bi('Pesanan', 'Orders')}</span>
                        <strong className="text-[#174B3D]">{product.ordersCount ?? 0}</strong>
                      </div>
                      <div>
                        <span className="block text-[#68716B]">{bi('Konversi', 'Conv.')}</span>
                        <strong className="text-[#171A18]">
                          {(product.conversionRatePct ?? 0).toFixed(1)}%
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Mobile-First Touch Actions (Salin, WhatsApp, QR Code, Detail) */}
                  <div className="border-t border-[#E7EBE8] bg-[#F8FAF8] p-3 grid grid-cols-2 gap-2">
                    {existingLink ? (
                      <button
                        type="button"
                        onClick={() =>
                          copyWithFeedback(`prod-${product.id}`, linkUrl, product.name)
                        }
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[10px] bg-[#174B3D] px-3 text-xs font-semibold text-[#FFFFFF] hover:bg-[#123c31] cursor-pointer"
                      >
                        {isCopied ? (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isCopied ? bi('Tersalin', 'Copied') : bi('Salin Link', 'Copy Link')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isCreating}
                        onClick={() => void onCreateLink(product.id, product.name)}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[10px] bg-[#8FD85B] px-3 text-xs font-bold text-[#171A18] hover:bg-[#82cc4e] disabled:opacity-60 cursor-pointer"
                      >
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isCreating ? bi('Membuat...', 'Creating...') : bi('Buat Link', 'Create Link')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openWhatsAppShare(product.name, product.priceAmount, linkUrl)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[10px] bg-[#8FD85B] px-3 text-xs font-bold text-[#171A18] hover:bg-[#82cc4e] cursor-pointer"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bi('Bagikan WhatsApp', 'WhatsApp')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void openQrForProductOrLink(
                          product.name,
                          linkUrl,
                          existingLink?.qrDataUrl
                        )
                      }
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bi('Buat QR Code', 'QR Code')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDetailProduct(product)}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#171A18] hover:bg-[#F1F3F2] cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bi('Detail Produk', 'Detail')}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Instant QR Code Modal */}
        {qrModal ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`QR ${qrModal.title}`}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#171A18]/55 p-4"
            onClick={() => setQrModal(null)}
          >
            <div
              className="w-full max-w-sm rounded-[22px] border border-[#E7EBE8] bg-[#FFFFFF] p-5 text-center space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[#171A18] truncate">
                  QR Code · {qrModal.title}
                </h3>
                <button
                  type="button"
                  onClick={() => setQrModal(null)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#F1F3F2] text-[#171A18] cursor-pointer"
                  aria-label={bi('Tutup QR', 'Close QR')}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {qrModal.qrDataUrl ? (
                <img
                  src={qrModal.qrDataUrl}
                  alt={`QR Code ${qrModal.title}`}
                  className="mx-auto h-52 w-52 rounded-[16px] border border-[#CBE7BA] bg-[#FFFFFF] p-2"
                />
              ) : null}
              <p className="font-mono text-[11px] text-[#68716B] break-all">{qrModal.url}</p>
              <div className="flex flex-wrap justify-center gap-2">
                {qrModal.qrDataUrl ? (
                  <a
                    href={qrModal.qrDataUrl}
                    download={`qr-${qrModal.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-[#174B3D] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{bi('Unduh QR', 'Download QR')}</span>
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => copyWithFeedback('qr-modal-link', qrModal.url, qrModal.title)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-[#8FD85B] px-3.5 py-2 text-xs font-bold text-[#171A18] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bi('Salin Link', 'Copy Link')}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Read-Only Product Detail Modal */}
        {detailProduct ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={detailProduct.name}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#171A18]/50 p-0 sm:p-4"
            onClick={() => setDetailProduct(null)}
          >
            <div
              className="w-full max-w-lg rounded-t-[24px] sm:rounded-[20px] bg-[#FFFFFF] border border-[#E7EBE8] max-h-[88vh] overflow-y-auto p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#174B3D]">
                    {detailProduct.categoryName || bi('Detail Produk Resmi', 'Official Product Info')}
                    {detailProduct.sku ? ` · SKU ${detailProduct.sku}` : ''}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold text-[#171A18]">
                    {detailProduct.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailProduct(null)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#F1F3F2] text-[#171A18] cursor-pointer"
                  aria-label={bi('Tutup detail produk', 'Close product detail')}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {detailProduct.imageUrl && !failedImgIds[detailProduct.id] ? (
                <div className="aspect-[16/9] w-full overflow-hidden rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8]">
                  <img
                    src={detailProduct.imageUrl}
                    alt={detailProduct.name}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImgIds((prev) => ({ ...prev, [detailProduct.id]: true }))
                    }
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-[#F8FAF8] border border-[#E7EBE8] px-4 py-3">
                <div>
                  <p className="text-[11px] text-[#68716B]">{bi('Harga Resmi', 'Official Price')}</p>
                  <p className="font-display text-xl font-bold tabular-nums text-[#174B3D]">
                    {formatRp(detailProduct.priceAmount)}
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-[11px] text-[#68716B]">{bi('Komisi Affiliate', 'Affiliate Commission')}</p>
                  {detailProduct.affiliateEligible && detailProduct.commissionEligibilityStatus === 'eligible' ? (
                    <p className="text-xs font-bold tabular-nums text-[#174B3D]">
                      {`${((detailProduct.effectiveCommissionRateBps ?? detailProduct.commissionRateBps ?? data.defaultCommissionRateBps ?? 500) / 100).toFixed(2).replace(/\.00$/, '')}% · Est. ${formatRp(detailProduct.estimatedCommissionAmount ?? Math.round(((detailProduct.priceAmount ?? 0) * (detailProduct.effectiveCommissionRateBps ?? detailProduct.commissionRateBps ?? data.defaultCommissionRateBps ?? 500)) / 10000))}`}
                    </p>
                  ) : (
                    <p className="text-xs font-semibold text-[#68716B]">
                      {bi('Produk Non-Eligible', 'Not Commission Eligible')}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-[#68716B]">{bi('Ketersediaan', 'Availability')}</p>
                  <div>{renderStockInfo(detailProduct.availableStock)}</div>
                </div>
              </div>

              {detailProduct.shortDescription || detailProduct.description ? (
                <p className="text-xs sm:text-sm leading-relaxed text-[#171A18]">
                  {detailProduct.description || detailProduct.shortDescription}
                </p>
              ) : null}

              <div className="grid gap-2.5 text-xs">
                {detailProduct.naturalIngredients ? (
                  <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                    <p className="font-semibold text-[#174B3D]">
                      {bi('Komposisi Bahan Alami', 'Natural Ingredients')}
                    </p>
                    <p className="mt-0.5 text-[#68716B]">{detailProduct.naturalIngredients}</p>
                  </div>
                ) : null}
                {detailProduct.halalReference ? (
                  <div className="flex items-center gap-2 rounded-[12px] border border-[#CBE7BA] bg-[#EAF6E5] px-3 py-2 text-[#174B3D] font-medium">
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {bi('Sertifikasi / Referensi Halal:', 'Halal Reference:')}{' '}
                      {detailProduct.halalReference}
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E7EBE8]">
                {linkByProductId.get(detailProduct.id) ? (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        const lnk = linkByProductId.get(detailProduct.id)!;
                        copyWithFeedback(
                          `modal-${detailProduct.id}`,
                          `${originUrl}${lnk.sharePath}`,
                          detailProduct.name
                        );
                      }}
                    >
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>{bi('Salin Link Produk', 'Copy Product Link')}</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const lnk = linkByProductId.get(detailProduct.id)!;
                        void handleShareUrl(detailProduct.name, `${originUrl}${lnk.sharePath}`);
                      }}
                    >
                      <Share2 className="h-4 w-4" aria-hidden="true" />
                      <span>{bi('Bagikan', 'Share')}</span>
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={creatingLinkFor === detailProduct.id}
                    onClick={async () => {
                      await onCreateLink(detailProduct.id, detailProduct.name);
                      setDetailProduct(null);
                    }}
                  >
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    <span>{bi('Buat Link Affiliate Produk Ini', 'Create Affiliate Link')}</span>
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // Mode: Link Affiliate Saya
  return (
    <div className="space-y-4" data-testid="affiliate-vo-links">
      <section className="rounded-[20px] border border-[#CBE7BA] bg-[#EAF6E5] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Link Toko Utama Affiliate Anda', 'Primary Affiliate Storefront Link')}</span>
            </div>
            <p className="mt-1 font-mono text-xs sm:text-sm font-semibold text-[#171A18] break-all">
              {primaryStoreLink
                ? `${originUrl}${primaryStoreLink.sharePath}`
                : `${originUrl}/#products?ref=${data.profile.affiliateCode}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                copyWithFeedback(
                  'primary-store',
                  primaryStoreLink
                    ? `${originUrl}${primaryStoreLink.sharePath}`
                    : `${originUrl}/#products?ref=${data.profile.affiliateCode}`,
                  'Toko Utama'
                )
              }
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[11px] bg-[#174B3D] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#123c31] cursor-pointer"
            >
              {copiedId === 'primary-store' ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedId === 'primary-store' ? bi('Disalin', 'Copied') : bi('Salin Link', 'Copy')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void handleShareUrl(
                  'Toko Resmi DGOINKS',
                  primaryStoreLink
                    ? `${originUrl}${primaryStoreLink.sharePath}`
                    : `${originUrl}/#products?ref=${data.profile.affiliateCode}`
                )
              }
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[11px] bg-[#8FD85B] px-3.5 py-2 text-xs font-bold text-[#171A18] hover:bg-[#82cc4e] cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('Bagikan', 'Share')}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateMenu('qr_promotion')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[11px] border border-[#CBE7BA] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#174B3D] cursor-pointer"
            >
              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('QR', 'QR')}</span>
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="font-display text-base font-bold text-[#171A18]">
            {bi('Buat Link Kampanye Baru', 'Create Custom Campaign Link')}
          </h2>
          <p className="text-xs text-[#68716B]">
            {bi(
              'Pisahkan tautan promosi WhatsApp, Instagram, atau komunitas untuk melihat sumber klik & konversi terbaik.',
              'Create separate tracking links for WhatsApp, Instagram, or community channels.'
            )}
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onCreateLink(null, campaignTitle.trim() || undefined);
            setCampaignTitle('');
          }}
          className="flex flex-col gap-2.5 sm:flex-row"
        >
          <input
            type="text"
            value={campaignTitle}
            onChange={(e) => setCampaignTitle(e.target.value)}
            placeholder={bi('Contoh: Promo IG Story Mei', 'e.g. May IG Story Campaign')}
            className="h-11 flex-1 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 text-xs sm:text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
          />
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={creatingLinkFor === 'campaign'}
          >
            <Link2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {creatingLinkFor === 'campaign'
                ? bi('Membuat...', 'Creating...')
                : bi('Buat Link Kampanye', 'Create Link')}
            </span>
          </Button>
        </form>
      </section>

      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#171A18]">
            {bi(`Daftar Link Affiliate Saya (${data.links.length})`, `My Affiliate Links (${data.links.length})`)}
          </h2>
          <button
            type="button"
            onClick={() => onNavigateMenu('product_catalog')}
            className="text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
          >
            {bi('+ Dari Katalog Produk', '+ From Product Catalog')}
          </button>
        </div>

        {data.links.length === 0 ? (
          <EmptyState
            title={bi('Belum ada link affiliate', 'No affiliate links yet')}
            description={bi(
              'Buat link kampanye di atas atau pilih produk dari Katalog Produk.',
              'Create a campaign link above or pick a product from the catalog.'
            )}
          />
        ) : (
          <div className="space-y-2.5">
            {data.links.map((lnk) => {
              const fullUrl = `${originUrl}${lnk.sharePath}`;
              const isCopied = copiedId === lnk.id;
              const isToggling = togglingLinkId === lnk.id;
              const crPct =
                lnk.conversionRatePct ??
                (lnk.clicksCount > 0 ? Math.round((lnk.ordersCount / lnk.clicksCount) * 1000) / 10 : 0);

              return (
                <div
                  key={lnk.id}
                  className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-[#171A18] truncate">
                        {lnk.title}
                      </span>
                      <StatusBadge
                        tone={lnk.isActive ? 'success' : 'neutral'}
                        label={lnk.isActive ? bi('Aktif', 'Active') : bi('Nonaktif', 'Inactive')}
                      />
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-[#68716B] truncate">{fullUrl}</p>
                    <p className="mt-1.5 text-xs text-[#68716B] tabular-nums">
                      <span className="font-semibold text-[#174B3D]">{lnk.clicksCount}</span>{' '}
                      {bi('klik', 'clicks')} ·{' '}
                      <span className="font-semibold text-[#171A18]">{lnk.ordersCount}</span>{' '}
                      {bi('pesanan', 'orders')} ·{' '}
                      <span className="font-semibold text-[#171A18]">{crPct.toFixed(1)}% CR</span> ·{' '}
                      <span className="font-semibold text-[#174B3D]">
                        {formatRp(lnk.attributedSalesAmount)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyWithFeedback(lnk.id, fullUrl, lnk.title)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{isCopied ? bi('Disalin', 'Copied') : bi('Salin', 'Copy')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareUrl(lnk.title, fullUrl)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-[#8FD85B] px-3 text-xs font-bold text-[#171A18] hover:bg-[#82cc4e] cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bi('Bagikan', 'Share')}</span>
                    </button>
                    {onToggleLink ? (
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => void onToggleLink(lnk.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#68716B] hover:text-[#171A18] cursor-pointer disabled:opacity-60"
                      >
                        <Power className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {isToggling
                            ? '...'
                            : lnk.isActive
                              ? bi('Nonaktifkan', 'Deactivate')
                              : bi('Aktifkan', 'Activate')}
                        </span>
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
