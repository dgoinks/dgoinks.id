import {
  ArrowLeft,
  ArrowUpDown,
  Box,
  CheckCircle2,
  ClipboardList,
  Globe2,
  Heart,
  Leaf,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Thermometer,
  Truck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  filterCatalogProducts,
  formatCurrencyAmount,
  paginateItems,
  sortCatalogProducts,
  type AppRoute,
  type AuthenticatedUser,
  type ProductCategoryRecord,
  type ProductRecord,
  type ProductSortOption,
  type ProductVariantSummary,
} from '../shared/ecosystem';
import { formatPriceTierLabel, resolveEffectiveUnitPrice } from '../shared/operations';
import { ProductCard } from '../components/ProductCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';

interface HubAvailabilityItem {
  id: string;
  businessName: string;
  cityProvince: string;
  supportsPickup: boolean;
  supportsLocalDelivery: boolean;
  availableQuantity: number;
}

interface ProductsPageProps {
  products: ProductRecord[];
  categories: ProductCategoryRecord[];
  loading: boolean;
  error: string | null;
  dbConfigured: boolean;
  dbConnected: boolean;
  dbTableReady: boolean;
  dbMessage?: string;
  authUser?: AuthenticatedUser | null;
  selectedProduct: ProductRecord | null;
  initialCategorySlug?: string;
  initialSearchQuery?: string;
  onSelectProduct: (product: ProductRecord | null) => void;
  onAddToCart: (
    product: ProductRecord,
    qty?: number,
    variant?: ProductVariantSummary | null
  ) => void;
  isWishlisted?: (productId: string, variantId?: string | null) => boolean;
  onToggleWishlist?: (product: ProductRecord, variant?: ProductVariantSummary | null) => void;
  onRetry: () => void;
  onNavigate: (route: AppRoute) => void;
}

export function ProductsPage({
  products,
  categories,
  loading,
  error,
  dbConfigured,
  dbConnected,
  authUser,
  selectedProduct,
  initialCategorySlug = 'all',
  initialSearchQuery = '',
  onSelectProduct,
  onAddToCart,
  isWishlisted,
  onToggleWishlist,
  onRetry,
  onNavigate,
}: ProductsPageProps) {
  const { language, bi } = useLocalizedCopy();
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [activeCategory, setActiveCategory] = useState<string>(initialCategorySlug || 'all');
  const [sortBy, setSortBy] = useState<ProductSortOption>('featured');
  const [minPriceInput, setMinPriceInput] = useState('');
  const [maxPriceInput, setMaxPriceInput] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  // PDP State
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [failedImageUrls, setFailedImageUrls] = useState<Record<string, boolean>>({});
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [orderQty, setOrderQty] = useState(1);
  const [relatedProducts, setRelatedProducts] = useState<ProductRecord[]>([]);
  const [hubAvailability, setHubAvailability] = useState<HubAvailabilityItem[]>([]);

  useEffect(() => {
    setActiveCategory(initialCategorySlug || 'all');
    setCurrentPage(1);
  }, [initialCategorySlug]);

  useEffect(() => {
    setSearchQuery(initialSearchQuery || '');
    setCurrentPage(1);
  }, [initialSearchQuery]);

  // Load rich detail (related products + HUB availability) when a PDP product is active
  useEffect(() => {
    if (!selectedProduct?.slug) {
      setRelatedProducts([]);
      setHubAvailability([]);
      return;
    }
    let active = true;
    fetch(`/api/products/${encodeURIComponent(selectedProduct.slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (Array.isArray(data.relatedProducts)) setRelatedProducts(data.relatedProducts);
        if (Array.isArray(data.hubAvailability)) setHubAvailability(data.hubAvailability);
      })
      .catch(() => {
        // Non-fatal fallback
      });
    return () => {
      active = false;
    };
  }, [selectedProduct?.slug]);

  const parsedMinPrice = minPriceInput.trim() ? Number(minPriceInput) : null;
  const parsedMaxPrice = maxPriceInput.trim() ? Number(maxPriceInput) : null;

  const filteredProducts = useMemo(() => {
    const filtered = filterCatalogProducts(products, searchQuery, activeCategory, {
      minPrice: Number.isFinite(parsedMinPrice ?? NaN) ? parsedMinPrice : null,
      maxPrice: Number.isFinite(parsedMaxPrice ?? NaN) ? parsedMaxPrice : null,
      inStockOnly,
    });
    return sortCatalogProducts(filtered, sortBy);
  }, [products, searchQuery, activeCategory, parsedMinPrice, parsedMaxPrice, inStockOnly, sortBy]);

  const pagedCatalog = useMemo(
    () => paginateItems(filteredProducts, currentPage, 12),
    [filteredProducts, currentPage]
  );

  const resetAllFilters = () => {
    setSearchQuery('');
    setActiveCategory('all');
    setSortBy('featured');
    setMinPriceInput('');
    setMaxPriceInput('');
    setInStockOnly(false);
    setCurrentPage(1);
  };

  const activeFilterCount =
    (activeCategory !== 'all' ? 1 : 0) +
    (minPriceInput.trim() ? 1 : 0) +
    (maxPriceInput.trim() ? 1 : 0) +
    (inStockOnly ? 1 : 0);

  const activeVariants = useMemo(
    () => (selectedProduct?.variants ?? []).filter((v) => v.status === 'active'),
    [selectedProduct]
  );

  const selectedVariant = useMemo(() => {
    if (activeVariants.length === 0) return null;
    return activeVariants.find((v) => v.id === selectedVariantId) ?? activeVariants[0];
  }, [activeVariants, selectedVariantId]);

  // ---------------------------------------------------------------------------
  // Product Detail Page (PDP)
  // ---------------------------------------------------------------------------
  if (selectedProduct) {
    const pricing = resolveEffectiveUnitPrice({
      fallbackBasePrice: selectedProduct.priceAmount,
      fallbackCurrency: selectedProduct.currency,
      tierPrices: selectedProduct.tierPrices ?? [],
      variantId: selectedVariant?.id ?? null,
      buyerRoleCode: authUser?.roleCode ?? 'guest_customer',
      isApprovedPartner: authUser?.partnerProfile?.verificationStatus === 'approved',
      quantity: orderQty,
    });
    const effectivePriceAmount = pricing.priceAmount;
    const price = formatCurrencyAmount(effectivePriceAmount, pricing.currency);
    const displayedSku = selectedVariant?.sku ?? selectedProduct.sku;
    const displayedUnitLabel =
      selectedVariant?.weightVolumeLabel ?? selectedProduct.weightVolumeLabel ?? selectedProduct.unitLabel;
    const gallery = selectedProduct.galleryImages;
    const currentImage = gallery[activeImageIdx] ?? selectedProduct.imageUrl;
    const isMainImageVisible = Boolean(currentImage && !failedImageUrls[currentImage]);
    const canPurchase =
      effectivePriceAmount != null &&
      effectivePriceAmount > 0 &&
      (selectedProduct.availableStock == null || selectedProduct.availableStock > 0);
    const maxQtyCap = selectedProduct.availableStock ?? 999;

    const availabilityLabel =
      selectedProduct.availableStock == null
        ? bi('Stok Siap Konfirmasi', 'Stock Confirmation Available')
        : selectedProduct.availableStock > 0
          ? bi(
              `Tersedia (${selectedProduct.availableStock} unit)`,
              `Available (${selectedProduct.availableStock} units)`
            )
          : bi('Stok Sedang Habis', 'Currently Out of Stock');

    const availabilityTone =
      selectedProduct.availableStock == null
        ? 'neutral'
        : selectedProduct.availableStock > 0
          ? 'success'
          : 'error';

    return (
      <div className="bg-[#F8FAF8] min-h-[75vh] py-6 sm:py-10 pb-28 lg:pb-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveImageIdx(0);
                setSelectedVariantId(null);
                setOrderQty(1);
                onSelectProduct(null);
              }}
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#174B3D] hover:underline cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Kembali ke Semua Produk', 'Back to All Products')}</span>
            </button>

            <div className="flex items-center gap-2 text-xs text-[#68716B]">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="hover:text-[#174B3D] cursor-pointer"
              >
                {bi('Beranda', 'Home')}
              </button>
              <span aria-hidden="true">/</span>
              {selectedProduct.categorySlug && selectedProduct.categoryName ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProduct(null);
                      setActiveCategory(selectedProduct.categorySlug!);
                    }}
                    className="hover:text-[#174B3D] cursor-pointer"
                  >
                    {selectedProduct.categoryName}
                  </button>
                  <span aria-hidden="true">/</span>
                </>
              ) : null}
              <span className="font-medium text-[#171A18] truncate max-w-[180px]">
                {selectedProduct.name}
              </span>
            </div>
          </div>

          <Card className="mt-5" padding="lg" surface="white">
            <div className="grid gap-8 lg:grid-cols-12">
              {/* Product Image + Verified Attribute Highlights */}
              <div className="lg:col-span-5 space-y-3">
                <div className="relative aspect-[4/3] overflow-hidden rounded-[20px] bg-[#F8FAF8] border border-[#E7EBE8]">
                  {isMainImageVisible && currentImage ? (
                    <img
                      src={currentImage}
                      alt={selectedProduct.name}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImageUrls((prev) => ({ ...prev, [currentImage]: true }))
                      }
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center bg-[#EAF6E5]/55">
                      <div className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-[#FFFFFF] text-[#174B3D] border border-[#E7EBE8]">
                        <Package className="h-7 w-7" aria-hidden="true" />
                      </div>
                      <span className="mt-3 text-xs font-medium text-[#68716B]">
                        {bi('Foto Produk Belum Tersedia', 'Product Image Pending')}
                      </span>
                    </div>
                  )}

                  {selectedProduct.isFeatured ? (
                    <span className="absolute left-3 top-3 rounded-[10px] bg-[#174B3D] px-2.5 py-1 text-[11px] font-bold text-[#8FD85B]">
                      {bi('Produk Unggulan', 'Featured')}
                    </span>
                  ) : null}
                </div>

                {/* Verified Ingredient / Halal Notes (Only shown if explicitly stored in DB) */}
                {selectedProduct.naturalIngredients || selectedProduct.halalReference ? (
                  <div className="flex flex-wrap gap-2">
                    {selectedProduct.naturalIngredients ? (
                      <span className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#EAF6E5] px-2.5 py-1 text-xs font-medium text-[#174B3D]">
                        <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Bahan Alami Tercatat', 'Natural Ingredients Verified')}</span>
                      </span>
                    ) : null}
                    {selectedProduct.halalReference ? (
                      <span className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 py-1 text-xs font-medium text-[#174B3D]">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{selectedProduct.halalReference}</span>
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {gallery.length > 1 ? (
                  <div className="flex flex-wrap gap-2">
                    {gallery.map((url, idx) => (
                      <button
                        key={url + idx}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        aria-label={`View image ${idx + 1}`}
                        className={`h-16 w-20 overflow-hidden rounded-[12px] border bg-[#F8FAF8] cursor-pointer ${
                          activeImageIdx === idx
                            ? 'border-[#174B3D] ring-2 ring-[#8FD85B]'
                            : 'border-[#E7EBE8]'
                        }`}
                      >
                        {!failedImageUrls[url] ? (
                          <img
                            src={url}
                            alt={`${selectedProduct.name} view ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImageUrls((prev) => ({ ...prev, [url]: true }))
                            }
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-[#174B3D]">
                            <Package className="h-5 w-5" aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Right Column: Official Price, Variants & Purchase Action */}
              <div className="lg:col-span-7 flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#68716B]">
                      <span className="font-semibold text-[#174B3D]">
                        {selectedProduct.categoryName ?? bi('Umum', 'General')}
                      </span>
                      {displayedSku ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">SKU: {displayedSku}</span>
                        </>
                      ) : null}
                      {displayedUnitLabel ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{displayedUnitLabel}</span>
                        </>
                      ) : null}
                    </div>
                    <StatusBadge tone={availabilityTone} label={availabilityLabel} />
                  </div>

                  <h1 className="mt-3 font-display text-2xl font-bold text-[#171A18] sm:text-3xl">
                    {selectedProduct.name}
                  </h1>

                  <p className="mt-3.5 text-sm leading-relaxed text-[#68716B] sm:text-base">
                    {selectedProduct.description ??
                      selectedProduct.shortDescription ??
                      bi(
                        'Deskripsi resmi produk dikelola secara terpusat oleh PT AINK JAYA SEJAHTERA.',
                        'Official product details are managed centrally by PT AINK JAYA SEJAHTERA.'
                      )}
                  </p>

                  {activeVariants.length > 0 ? (
                    <div className="mt-5">
                      <p className="text-xs font-semibold text-[#171A18]">
                        {bi('Pilih Varian / Kemasan', 'Select Variant / Pack Option')}
                      </p>
                      <div
                        role="group"
                        aria-label={bi('Varian produk', 'Product variants')}
                        className="mt-2 flex flex-wrap gap-2"
                      >
                        {activeVariants.map((variant) => {
                          const isSelected = selectedVariant?.id === variant.id;
                          return (
                            <button
                              key={variant.id}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => setSelectedVariantId(variant.id)}
                              className={`min-h-[44px] rounded-[12px] border px-3.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-[#174B3D] bg-[#EAF6E5] text-[#174B3D] font-semibold'
                                  : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:border-[#8FD85B]'
                              }`}
                            >
                              <span className="block">{variant.variantName}</span>
                              <span className="block font-mono text-[10px] text-[#68716B]">
                                {variant.sku}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Official Price & Direct Add-to-Cart Controls */}
                <div className="mt-7 border-t border-[#E7EBE8] pt-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="block text-xs text-[#68716B]">
                          {formatPriceTierLabel(pricing.resolvedTier, language)}
                        </span>
                        {pricing.resolvedTier !== 'retail' ? (
                          <StatusBadge
                            tone="success"
                            label={bi('Harga Jenjang Aktif', 'Active Tier Pricing')}
                          />
                        ) : null}
                      </div>
                      <span className="font-display text-2xl sm:text-3xl font-bold text-[#171A18] tabular-nums">
                        {price ?? bi('Harga Belum Ditetapkan', 'Not Yet Configured')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {canPurchase ? (
                        <>
                          <div className="inline-flex items-center rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8]">
                            <button
                              type="button"
                              onClick={() => setOrderQty((q) => Math.max(1, q - 1))}
                              aria-label={bi('Kurangi jumlah', 'Decrease quantity')}
                              className="inline-flex h-11 w-11 items-center justify-center text-[#171A18] hover:bg-[#FFFFFF] rounded-l-[11px] cursor-pointer"
                            >
                              <Minus className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <span className="min-w-[2.5rem] px-2 text-center text-sm font-semibold tabular-nums text-[#171A18]">
                              {orderQty}
                            </span>
                            <button
                              type="button"
                              onClick={() => setOrderQty((q) => Math.min(maxQtyCap, q + 1))}
                              disabled={orderQty >= maxQtyCap}
                              aria-label={bi('Tambah jumlah', 'Increase quantity')}
                              className="inline-flex h-11 w-11 items-center justify-center text-[#171A18] hover:bg-[#FFFFFF] rounded-r-[11px] disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <Button
                            variant="deep"
                            onClick={() => {
                              onAddToCart(selectedProduct, orderQty, selectedVariant);
                              setOrderQty(1);
                            }}
                          >
                            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                            <span>{bi('Tambah ke Keranjang', 'Add to Cart')}</span>
                          </Button>
                        </>
                      ) : (
                        <Button variant="outline" disabled>
                          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {effectivePriceAmount == null || effectivePriceAmount <= 0
                              ? bi('Harga Belum Diatur', 'Price Not Configured')
                              : bi('Stok Sedang Habis', 'Currently Out of Stock')}
                          </span>
                        </Button>
                      )}

                      {onToggleWishlist ? (
                        <Button
                          variant="outline"
                          aria-pressed={Boolean(
                            isWishlisted?.(selectedProduct.id, selectedVariant?.id ?? null)
                          )}
                          onClick={() => onToggleWishlist(selectedProduct, selectedVariant)}
                        >
                          <Heart
                            className={`h-4 w-4 ${
                              isWishlisted?.(selectedProduct.id, selectedVariant?.id ?? null)
                                ? 'fill-[#C83750] text-[#C83750]'
                                : 'text-[#174B3D]'
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {isWishlisted?.(selectedProduct.id, selectedVariant?.id ?? null)
                              ? bi('Tersimpan', 'Saved')
                              : bi('Wishlist', 'Wishlist')}
                          </span>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[#68716B]">
                    {bi(
                      'Harga resmi PT AINK JAYA SEJAHTERA bersifat seragam dan tersinkronisasi langsung dengan stok gudang pusat & DGOINKS HUB.',
                      'Official PT AINK JAYA SEJAHTERA pricing syncs directly with central warehouse and DGOINKS HUB inventory.'
                    )}
                  </p>
                </div>
              </div>
            </div>

            {/* Structured Product Documentation Grid */}
            <div className="mt-10 grid gap-4 border-t border-[#E7EBE8] pt-8 md:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-[16px] bg-[#F8FAF8] border border-[#E7EBE8] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
                  <Leaf className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Komposisi Bahan Alami', 'Natural Ingredients')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#68716B]">
                  {selectedProduct.naturalIngredients ??
                    bi(
                      'Komposisi bahan terverifikasi belum dipublikasikan untuk produk ini.',
                      'Verified ingredient composition has not been published for this product yet.'
                    )}
                </p>
              </div>

              <div className="rounded-[16px] bg-[#F8FAF8] border border-[#E7EBE8] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
                  <ClipboardList className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Informasi Nilai Gizi', 'Nutritional Information')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#68716B]">
                  {selectedProduct.nutritionInfo ??
                    bi(
                      'Nilai gizi ditampilkan apabila berlaku dan telah terverifikasi.',
                      'Nutritional values are displayed only when applicable and verified.'
                    )}
                </p>
              </div>

              <div className="rounded-[16px] bg-[#F8FAF8] border border-[#E7EBE8] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Manfaat & Penggunaan', 'Verified Benefits & Use')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#68716B]">
                  {selectedProduct.verifiedBenefits || selectedProduct.intendedUse
                    ? [selectedProduct.verifiedBenefits, selectedProduct.intendedUse]
                        .filter(Boolean)
                        .join(' · ')
                    : bi(
                        'Catatan manfaat dan penggunaan resmi sedang menunggu publikasi.',
                        'Verified intended use notes are pending publication.'
                      )}
                </p>
              </div>

              <div className="rounded-[16px] bg-[#F8FAF8] border border-[#E7EBE8] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
                  <Box className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Informasi Kemasan', 'Packaging Information')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#68716B]">
                  {selectedProduct.packagingInfo ??
                    selectedProduct.unitLabel ??
                    bi(
                      'Spesifikasi kemasan sedang menunggu pembaruan katalog.',
                      'Packaging specifications pending publication.'
                    )}
                </p>
              </div>

              <div className="rounded-[16px] bg-[#F8FAF8] border border-[#E7EBE8] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
                  <Thermometer className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Petunjuk Penyimpanan', 'Storage Instructions')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#68716B]">
                  {selectedProduct.storageInstructions ??
                    bi(
                      'Panduan penyimpanan menunggu publikasi pada catatan katalog.',
                      'Storage guidance pending publication in catalog record.'
                    )}
                </p>
              </div>

              <div className="rounded-[16px] bg-[#F8FAF8] border border-[#E7EBE8] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
                  <Globe2 className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Asal Bahan & Referensi Halal', 'Origin & Halal Reference')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#68716B]">
                  {selectedProduct.originInfo || selectedProduct.halalReference
                    ? [selectedProduct.originInfo, selectedProduct.halalReference]
                        .filter(Boolean)
                        .join(' · ')
                    : bi(
                        'Keterangan asal bahan dan referensi halal tampil di sini setelah diverifikasi.',
                        'Origin and halal reference notes appear here when verified.'
                      )}
                </p>
              </div>
            </div>

            {/* Live DGOINKS HUB Availability */}
            <div className="mt-8 border-t border-[#E7EBE8] pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-[#171A18]">
                    {bi('Ketersediaan pada DGOINKS HUB', 'Availability Across DGOINKS HUBs')}
                  </h2>
                  <p className="text-xs text-[#68716B]">
                    {bi(
                      'Stok di bawah diperbarui dari gudang resmi HUB yang mendukung pengambilan di tempat atau pengiriman lokal.',
                      'Live quantities from approved HUB locations supporting local pickup or delivery.'
                    )}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => onNavigate('locations')}>
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Buka Direktori HUB', 'Open HUB Directory')}</span>
                </Button>
              </div>

              {hubAvailability.length > 0 ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {hubAvailability.map((hub) => (
                    <div
                      key={hub.id}
                      className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-display font-bold text-[#171A18]">
                          {hub.businessName}
                        </span>
                        <span className="rounded-[8px] bg-[#EAF6E5] px-2 py-0.5 font-semibold text-[#174B3D] tabular-nums">
                          {hub.availableQuantity > 0
                            ? `${hub.availableQuantity} unit`
                            : bi('Stok HUB 0', 'HUB Stock 0')}
                        </span>
                      </div>
                      <p className="mt-1 text-[#68716B]">{hub.cityProvince}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                        {hub.supportsPickup ? (
                          <span className="inline-flex items-center gap-1 text-[#174B3D]">
                            <Store className="h-3 w-3" /> Pickup
                          </span>
                        ) : null}
                        {hub.supportsLocalDelivery ? (
                          <span className="inline-flex items-center gap-1 text-[#68716B]">
                            <Truck className="h-3 w-3" /> Antar Lokal
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-xs text-[#68716B]">
                  {bi(
                    'Pesanan dapat dipenuhi langsung melalui Gudang Pusat PT AINK JAYA SEJAHTERA saat checkout.',
                    'Orders can be fulfilled directly via PT AINK JAYA SEJAHTERA Central Warehouse at checkout.'
                  )}
                </p>
              )}
            </div>
          </Card>

          {/* Related Products Section */}
          {relatedProducts.length > 0 ? (
            <section className="mt-10">
              <h2 className="font-display text-xl font-bold text-[#171A18]">
                {bi('Produk Terkait', 'Related Products')}
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {relatedProducts.map((rel) => (
                  <ProductCard
                    key={rel.id}
                    product={rel}
                    onSelect={(item) => {
                      setActiveImageIdx(0);
                      setSelectedVariantId(null);
                      setOrderQty(1);
                      onSelectProduct(item);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    onAddToCart={(item) => onAddToCart(item, 1, null)}
                    isWishlisted={Boolean(isWishlisted?.(rel.id, null))}
                    onToggleWishlist={
                      onToggleWishlist ? (item) => onToggleWishlist(item, null) : undefined
                    }
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>

        {/* Sticky Mobile Purchase Bar (compact above bottom nav) */}
        <div className="fixed inset-x-0 bottom-[58px] z-30 border-t border-[#E7EBE8] bg-[#FFFFFF]/95 px-4 py-2.5 backdrop-blur-md shadow-[0_-4px_16px_rgba(23,75,61,0.08)] lg:hidden">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] text-[#68716B] truncate">{selectedProduct.name}</p>
              <p className="font-display text-base font-bold text-[#171A18] tabular-nums">
                {price ?? bi('Belum Ditetapkan', 'Not Set')}
              </p>
            </div>
            <Button
              variant="deep"
              size="sm"
              disabled={!canPurchase}
              onClick={() => {
                onAddToCart(selectedProduct, orderQty, selectedVariant);
                setOrderQty(1);
              }}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Tambah ke Keranjang', 'Add to Cart')}</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Catalog Directory View (Search, Category Chips, Price Filter Sheet, Pagination)
  // ---------------------------------------------------------------------------
  return (
    <div className="bg-[#F8FAF8] min-h-[75vh] py-8 sm:py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header Row */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
              {bi('Katalog Resmi DGOINKS', 'Official DGOINKS Catalog')}
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#171A18]">
              {bi('Semua Produk Alami', 'All Natural Products')}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#68716B]">
              {bi(
                'Jelajahi produk resmi PT AINK JAYA SEJAHTERA dengan harga satu pintu dan ketersediaan stok aktual.',
                'Browse official PT AINK JAYA SEJAHTERA natural products with official unified pricing and live stock.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="outline" size="sm" onClick={() => onNavigate('categories')}>
              <span>{bi('Kategori Produk', 'Categories')}</span>
            </Button>
            {dbConfigured && dbConnected ? (
              <StatusBadge
                tone="success"
                label={bi(`${products.length} Produk Resmi`, `${products.length} Official Products`)}
              />
            ) : null}
          </div>
        </div>

        {/* Search, Mobile/Desktop Filter Button & Sort Bar */}
        <Card className="mt-6" padding="sm" surface="white">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2.5 flex-1">
              <div className="relative flex-1 max-w-lg">
                <label htmlFor="product-search-input" className="sr-only">
                  {bi('Cari produk', 'Search products')}
                </label>
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
                  aria-hidden="true"
                />
                <input
                  id="product-search-input"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder={bi(
                    'Cari nama produk, bahan alami, SKU, atau kategori...',
                    'Search by name, ingredient, SKU, or category...'
                  )}
                  className="h-11 w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-10 pr-9 text-sm text-[#171A18] placeholder:text-[#68716B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D]"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCurrentPage(1);
                    }}
                    aria-label={bi('Hapus pencarian', 'Clear search query')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#68716B] hover:text-[#171A18] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => setFilterSheetOpen(true)}
                data-testid="catalog-filter-trigger"
                className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#EAF6E5] px-3.5 text-xs font-semibold text-[#174B3D] hover:bg-[#DCF0D4] transition-colors cursor-pointer shrink-0"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Filter', 'Filter')}</span>
                {activeFilterCount > 0 ? (
                  <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#174B3D] px-1.5 text-[10px] font-bold text-[#8FD85B]">
                    {activeFilterCount}
                  </span>
                ) : null}
              </button>
            </div>

            {/* Sort Dropdown */}
            <div className="inline-flex items-center gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 h-11">
              <ArrowUpDown className="h-4 w-4 text-[#68716B]" aria-hidden="true" />
              <label htmlFor="product-sort-select" className="sr-only">
                {bi('Urutkan produk', 'Sort products')}
              </label>
              <select
                id="product-sort-select"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as ProductSortOption);
                  setCurrentPage(1);
                }}
                className="bg-transparent text-xs font-semibold text-[#171A18] focus:outline-none cursor-pointer w-full"
              >
                <option value="featured">{bi('Urutkan: Unggulan', 'Sort: Featured')}</option>
                <option value="newest">{bi('Urutkan: Terbaru', 'Sort: Newest')}</option>
                <option value="name_asc">{bi('Urutkan: Nama (A–Z)', 'Sort: Name (A–Z)')}</option>
                <option value="price_asc">{bi('Urutkan: Harga Terendah', 'Sort: Price (Low–High)')}</option>
                <option value="price_desc">{bi('Urutkan: Harga Tertinggi', 'Sort: Price (High–Low)')}</option>
              </select>
            </div>
          </div>

          {/* Horizontal Scrollable Category Pills */}
          <div
            role="group"
            aria-label={bi('Kategori produk', 'Product categories')}
            className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
          >
            <button
              type="button"
              onClick={() => {
                setActiveCategory('all');
                setCurrentPage(1);
              }}
              className={`min-h-[36px] rounded-[10px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                activeCategory === 'all'
                  ? 'bg-[#174B3D] text-[#FFFFFF]'
                  : 'bg-[#F8FAF8] text-[#68716B] border border-[#E7EBE8] hover:text-[#171A18]'
              }`}
            >
              {bi('Semua Kategori', 'All Categories')}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveCategory(cat.slug);
                  setCurrentPage(1);
                }}
                className={`min-h-[36px] rounded-[10px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  activeCategory === cat.slug
                    ? 'bg-[#174B3D] text-[#FFFFFF]'
                    : 'bg-[#F8FAF8] text-[#68716B] border border-[#E7EBE8] hover:text-[#171A18]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </Card>

        {/* Active Price / Stock Summary */}
        {activeFilterCount > 0 ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#68716B]">
            <span>
              {bi(
                `Menampilkan ${pagedCatalog.total} produk sesuai filter aktif.`,
                `Showing ${pagedCatalog.total} matching products.`
              )}
            </span>
            <button
              type="button"
              onClick={resetAllFilters}
              className="font-semibold text-[#174B3D] hover:underline cursor-pointer"
            >
              {bi('Atur Ulang Semua Filter', 'Reset All Filters')}
            </button>
          </div>
        ) : null}

        {/* Catalog Grid / States */}
        <div className="mt-6">
          {loading ? (
            <LoadingState rows={6} />
          ) : error ? (
            <ErrorState message={error} onRetry={onRetry} />
          ) : pagedCatalog.items.length > 0 ? (
            <>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {pagedCatalog.items.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onAddToCart={(item) => onAddToCart(item, 1, null)}
                    isWishlisted={Boolean(isWishlisted?.(product.id, null))}
                    onToggleWishlist={
                      onToggleWishlist ? (item) => onToggleWishlist(item, null) : undefined
                    }
                    onSelect={(item) => {
                      setActiveImageIdx(0);
                      setSelectedVariantId(null);
                      setOrderQty(1);
                      onSelectProduct(item);
                    }}
                  />
                ))}
              </div>

              {/* Pagination Controls */}
              {pagedCatalog.totalPages > 1 ? (
                <div className="mt-8 flex items-center justify-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pagedCatalog.page <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  >
                    {bi('Sebelumnya', 'Previous')}
                  </Button>
                  <span className="px-3 text-xs font-semibold text-[#68716B] tabular-nums">
                    {bi(
                      `Halaman ${pagedCatalog.page} dari ${pagedCatalog.totalPages}`,
                      `Page ${pagedCatalog.page} of ${pagedCatalog.totalPages}`
                    )}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pagedCatalog.page >= pagedCatalog.totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(pagedCatalog.totalPages, p + 1))}
                  >
                    {bi('Berikutnya', 'Next')}
                  </Button>
                </div>
              ) : null}
            </>
          ) : products.length > 0 ? (
            <EmptyState
              title={bi('Produk Tidak Ditemukan', 'No Matching Products')}
              description={bi(
                'Tidak ada produk yang sesuai dengan kata kunci, rentang harga, atau kategori pilihan Anda.',
                'No catalog records match your current search term, price range, or category filter.'
              )}
              action={
                <Button variant="outline" onClick={resetAllFilters}>
                  {bi('Atur Ulang Filter', 'Reset Filters')}
                </Button>
              }
            />
          ) : (
            <EmptyState
              title={bi('Belum Ada Produk Dipublikasikan', 'No Product Records Published Yet')}
              description={bi(
                'Belum ada produk resmi yang diterbitkan oleh PT AINK JAYA SEJAHTERA saat ini. Produk aktif akan tampil otomatis segera setelah diterbitkan.',
                'No official PT AINK JAYA SEJAHTERA products are published yet. Active products appear automatically once published.'
              )}
              action={
                <div className="flex flex-wrap justify-center gap-3">
                  <Button variant="primary" onClick={() => onNavigate('register')}>
                    <span>{bi('Buat Akun Member', 'Create Member Account')}</span>
                  </Button>
                  <Button variant="outline" onClick={() => onNavigate('contact')}>
                    <span>{bi('Hubungi Kami', 'Contact Us')}</span>
                  </Button>
                </div>
              }
            />
          )}
        </div>
      </div>

      {/* Filter Bottom Sheet (Mobile-First, Clean White Sheet Style) */}
      {filterSheetOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#171A18]/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={bi('Filter Katalog Produk', 'Filter Product Catalog')}
        >
          <div className="w-full max-w-lg rounded-t-[24px] sm:rounded-[24px] border border-[#E7EBE8] bg-[#FFFFFF] p-5 sm:p-6 shadow-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-3.5">
              <h2 className="font-display text-lg font-bold text-[#171A18]">
                {bi('Filter Produk', 'Filter Products')}
              </h2>
              <button
                type="button"
                onClick={() => setFilterSheetOpen(false)}
                aria-label={bi('Tutup filter', 'Close filter')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E7EBE8] text-[#68716B] hover:text-[#171A18] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-5">
              {/* Category Selection */}
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#68716B]">
                  {bi('Kategori', 'Category')}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveCategory('all')}
                    className={`rounded-[10px] border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      activeCategory === 'all'
                        ? 'border-[#174B3D] bg-[#EAF6E5] text-[#174B3D]'
                        : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]'
                    }`}
                  >
                    {bi('Semua', 'All')}
                  </button>
                  {categories.map((c) => (
                    <button
                      key={`sheet-${c.id}`}
                      type="button"
                      onClick={() => setActiveCategory(c.slug)}
                      className={`rounded-[10px] border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        activeCategory === c.slug
                          ? 'border-[#174B3D] bg-[#EAF6E5] text-[#174B3D]'
                          : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]'
                      }`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Price Range Inputs */}
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#68716B]">
                  {bi('Rentang Harga (Rp)', 'Price Range (IDR)')}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="filter-min-price" className="block text-[11px] text-[#68716B] mb-1">
                      {bi('Harga Minimum', 'Min Price')}
                    </label>
                    <input
                      id="filter-min-price"
                      type="number"
                      min="0"
                      value={minPriceInput}
                      onChange={(e) => setMinPriceInput(e.target.value)}
                      placeholder="0"
                      className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18]"
                    />
                  </div>
                  <div>
                    <label htmlFor="filter-max-price" className="block text-[11px] text-[#68716B] mb-1">
                      {bi('Harga Maksimum', 'Max Price')}
                    </label>
                    <input
                      id="filter-max-price"
                      type="number"
                      min="0"
                      value={maxPriceInput}
                      onChange={(e) => setMaxPriceInput(e.target.value)}
                      placeholder="500000"
                      className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18]"
                    />
                  </div>
                </div>
              </div>

              {/* Sort Order */}
              <div>
                <label
                  htmlFor="sheet-sort-select"
                  className="block text-xs font-bold uppercase tracking-wider text-[#68716B]"
                >
                  {bi('Urutan Tampilan', 'Sort By')}
                </label>
                <select
                  id="sheet-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ProductSortOption)}
                  className="mt-2 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18]"
                >
                  <option value="featured">{bi('Produk Unggulan', 'Featured')}</option>
                  <option value="newest">{bi('Terbaru', 'Newest')}</option>
                  <option value="name_asc">{bi('Nama (A–Z)', 'Name (A–Z)')}</option>
                  <option value="price_asc">{bi('Harga Terendah', 'Price: Low to High')}</option>
                  <option value="price_desc">{bi('Harga Tertinggi', 'Price: High to Low')}</option>
                </select>
              </div>

              {/* Stock Toggle */}
              <label className="flex items-center justify-between rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 py-2.5 cursor-pointer">
                <span className="text-sm font-medium text-[#171A18]">
                  {bi('Hanya tampilkan produk stok tersedia', 'Only show in-stock products')}
                </span>
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                  className="h-4 w-4 accent-[#174B3D]"
                />
              </label>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3 border-t border-[#E7EBE8] pt-4">
              <Button
                variant="outline"
                onClick={() => {
                  resetAllFilters();
                  setFilterSheetOpen(false);
                }}
              >
                {bi('Reset', 'Reset')}
              </Button>
              <Button
                variant="deep"
                onClick={() => {
                  setCurrentPage(1);
                  setFilterSheetOpen(false);
                }}
              >
                {bi('Terapkan', 'Apply')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
