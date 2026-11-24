import {
  ArrowLeft,
  ArrowUpDown,
  Box,
  CheckCircle2,
  ClipboardList,
  Globe2,
  Heart,
  Leaf,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Thermometer,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  filterCatalogProducts,
  formatCurrencyAmount,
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
import {
  DatabaseStatusBanner,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';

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
  dbTableReady,
  dbMessage,
  authUser,
  selectedProduct,
  onSelectProduct,
  onAddToCart,
  isWishlisted,
  onToggleWishlist,
  onRetry,
  onNavigate,
}: ProductsPageProps) {
  const { language, bi } = useLocalizedCopy();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [sortBy, setSortBy] = useState<ProductSortOption>('featured');
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [orderQty, setOrderQty] = useState(1);

  const filteredProducts = useMemo(() => {
    const filtered = filterCatalogProducts(products, searchQuery, activeCategory);
    return sortCatalogProducts(filtered, sortBy);
  }, [products, searchQuery, activeCategory, sortBy]);

  const activeVariants = useMemo(
    () => (selectedProduct?.variants ?? []).filter((v) => v.status === 'active'),
    [selectedProduct]
  );

  const selectedVariant = useMemo(() => {
    if (activeVariants.length === 0) return null;
    return activeVariants.find((v) => v.id === selectedVariantId) ?? activeVariants[0];
  }, [activeVariants, selectedVariantId]);

  // 10-Point Product Detail Experience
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
    const displayedUnitLabel = selectedVariant?.weightVolumeLabel ?? selectedProduct.unitLabel;
    const gallery = selectedProduct.galleryImages;
    const currentImage = gallery[activeImageIdx] ?? selectedProduct.imageUrl;

    const availabilityLabel =
      selectedProduct.availableStock == null
        ? bi('Stok Belum Diatur', 'Stock Not Configured')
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
      <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => {
              setActiveImageIdx(0);
              setSelectedVariantId(null);
              onSelectProduct(null);
            }}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#28643B] hover:underline cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Kembali ke Katalog Produk', 'Back to Product Catalog')}</span>
          </button>

          <Card className="mt-6" padding="lg">
            <div className="grid gap-8 lg:grid-cols-12">
              {/* Product Image & Gallery Thumbnails */}
              <div className="lg:col-span-5 space-y-3">
                <div className="aspect-[4/3] overflow-hidden rounded-[16px] bg-[#F1F3F2] border border-[#DCE8D0]">
                  {currentImage ? (
                    <img
                      src={currentImage}
                      alt={selectedProduct.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
                      <Package className="h-10 w-10 text-[#28643B]" aria-hidden="true" />
                      <span className="mt-2 text-xs text-[#5A695E]">
                        {bi('Area Foto Produk', 'Product Image Area')}
                      </span>
                    </div>
                  )}
                </div>

                {gallery.length > 1 ? (
                  <div className="flex flex-wrap gap-2">
                    {gallery.map((url, idx) => (
                      <button
                        key={url + idx}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        aria-label={`View image ${idx + 1}`}
                        className={`h-16 w-20 overflow-hidden rounded-[10px] border cursor-pointer ${
                          activeImageIdx === idx
                            ? 'border-[#28643B] ring-2 ring-[#A8D92F]'
                            : 'border-[#DCE8D0]'
                        }`}
                      >
                        <img
                          src={url}
                          alt={`${selectedProduct.name} view ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Contiguous Product Information & Purchase Readiness Module */}
              <div className="lg:col-span-7 flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A695E]">
                      <span>{selectedProduct.categoryName ?? bi('Umum', 'Uncategorized')}</span>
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

                  <h1 className="mt-3 font-display text-2xl font-bold text-[#17211B] sm:text-3xl">
                    {selectedProduct.name}
                  </h1>

                  <p className="mt-4 text-sm leading-relaxed text-[#5A695E] sm:text-base">
                    {selectedProduct.description ??
                      selectedProduct.shortDescription ??
                      bi(
                        'Deskripsi lengkap produk dikelola langsung melalui basis data resmi PT AINK JAYA SEJAHTERA.',
                        'Detailed product description is maintained directly in Turso by PT AINK JAYA SEJAHTERA.'
                      )}
                  </p>

                  {activeVariants.length > 0 ? (
                    <div className="mt-5">
                      <p className="text-xs font-semibold text-[#17211B]">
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
                              className={`min-h-[44px] rounded-[10px] border px-3.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-[#28643B] bg-[#DDF2C5] text-[#28643B] font-semibold'
                                  : 'border-[#DCE8D0] bg-[#FFFFFF] text-[#17211B] hover:border-[#C5D8BE]'
                              }`}
                            >
                              <span className="block">{variant.variantName}</span>
                              <span className="block font-mono text-[10px] text-[#5A695E]">
                                {variant.sku}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Price & Direct Order Purchase Module */}
                <div className="mt-8 border-t border-[#DCE8D0] pt-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="block text-xs text-[#7F8D82]">
                          {formatPriceTierLabel(pricing.resolvedTier, language)}
                        </span>
                        {pricing.resolvedTier !== 'retail' ? (
                          <StatusBadge
                            tone="success"
                            label={bi('Harga Jenjang Aktif', 'Active Tier Pricing')}
                          />
                        ) : null}
                      </div>
                      <span className="font-display text-2xl font-bold text-[#17211B] tabular-nums">
                        {price ?? bi('Belum Ditetapkan', 'Not Yet Configured')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {effectivePriceAmount != null &&
                      effectivePriceAmount > 0 &&
                      (selectedProduct.availableStock ?? 0) > 0 ? (
                        <>
                          <div className="inline-flex items-center rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4]">
                            <button
                              type="button"
                              onClick={() => setOrderQty((q) => Math.max(1, q - 1))}
                              aria-label={bi('Kurangi jumlah', 'Decrease quantity')}
                              className="inline-flex h-11 w-11 items-center justify-center text-[#17211B] hover:bg-[#FFFFFF] rounded-l-[11px] cursor-pointer"
                            >
                              <Minus className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <span className="min-w-[2.5rem] px-2 text-center text-sm font-semibold tabular-nums text-[#17211B]">
                              {orderQty}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setOrderQty((q) =>
                                  Math.min(selectedProduct.availableStock ?? 1, q + 1)
                                )
                              }
                              disabled={orderQty >= (selectedProduct.availableStock ?? 1)}
                              aria-label={bi('Tambah jumlah', 'Increase quantity')}
                              className="inline-flex h-11 w-11 items-center justify-center text-[#17211B] hover:bg-[#FFFFFF] rounded-r-[11px] disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <Button
                            variant="primary"
                            onClick={() => {
                              onAddToCart(selectedProduct, orderQty, selectedVariant);
                              setOrderQty(1);
                            }}
                          >
                            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                            <span>{bi('Tambah ke Tas', 'Add to Bag')}</span>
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
                                : 'text-[#28643B]'
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {isWishlisted?.(selectedProduct.id, selectedVariant?.id ?? null)
                              ? bi('Tersimpan di Wishlist', 'Saved in Wishlist')
                              : bi('Simpan ke Wishlist', 'Save to Wishlist')}
                          </span>
                        </Button>
                      ) : null}
                      <Button variant="outline" onClick={() => onNavigate('locations')}>
                        <span>{bi('Cari Hub Terdekat', 'Find Nearest Hub')}</span>
                      </Button>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[#5A695E]">
                    {bi(
                      'Ketersediaan stok tersinkronisasi langsung dengan Gudang Pusat PT AINK JAYA SEJAHTERA dan DGOINKS Hub resmi.',
                      'Available stock syncs directly with PT AINK JAYA SEJAHTERA Central Warehouse and approved DGOINKS Partner Hubs in Turso.'
                    )}
                  </p>
                </div>
              </div>
            </div>

            {/* Structured 10-Point Product Specification Grid */}
            <div className="mt-10 grid gap-5 border-t border-[#DCE8D0] pt-8 md:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-[14px] bg-[#FAFFF4] border border-[#DCE8D0] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
                  <Leaf className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Komposisi Bahan Alami', 'Ingredients')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">
                  {selectedProduct.naturalIngredients ??
                    bi(
                      'Komposisi bahan terverifikasi belum dipublikasikan untuk produk ini.',
                      'Verified ingredient composition has not been published for this record yet.'
                    )}
                </p>
              </div>

              <div className="rounded-[14px] bg-[#FAFFF4] border border-[#DCE8D0] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
                  <ClipboardList className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Informasi Nilai Gizi', 'Nutritional Information')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">
                  {selectedProduct.nutritionInfo ??
                    bi(
                      'Nilai gizi ditampilkan apabila tersedia dan telah terverifikasi.',
                      'Nutritional values are displayed only when applicable and verified.'
                    )}
                </p>
              </div>

              <div className="rounded-[14px] bg-[#FAFFF4] border border-[#DCE8D0] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Manfaat & Penggunaan', 'Verified Benefits & Intended Use')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">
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

              <div className="rounded-[14px] bg-[#FAFFF4] border border-[#DCE8D0] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
                  <Box className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Informasi Kemasan', 'Packaging Information')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">
                  {selectedProduct.packagingInfo ??
                    selectedProduct.unitLabel ??
                    bi(
                      'Spesifikasi kemasan sedang menunggu pembaruan katalog.',
                      'Packaging specifications pending publication.'
                    )}
                </p>
              </div>

              <div className="rounded-[14px] bg-[#FAFFF4] border border-[#DCE8D0] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
                  <Thermometer className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Petunjuk Penyimpanan', 'Storage Instructions')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">
                  {selectedProduct.storageInstructions ??
                    bi(
                      'Panduan penyimpanan menunggu publikasi pada catatan katalog.',
                      'Storage guidance pending publication in catalog record.'
                    )}
                </p>
              </div>

              <div className="rounded-[14px] bg-[#FAFFF4] border border-[#DCE8D0] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
                  <Globe2 className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Asal Bahan & Referensi Halal', 'Origin & Reference')}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">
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
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header Row */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-[#28643B]">
              {bi('Katalog DGOINKS', 'DGOINKS Catalog')}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#17211B]">
              {bi('Direktori Produk Alami', 'Natural Product Directory')}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5A695E]">
              {bi(
                'Jelajahi produk resmi, rincian bahan alami, dan ketersediaan stok aktual langsung dari database Turso.',
                'Browse official products, ingredient details, and real stock availability loaded directly from Turso.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => onNavigate('ingredients')}>
              <span>{bi('Panduan Bahan', 'Ingredients Guide')}</span>
            </Button>
            <StatusBadge
              tone={dbConfigured && dbConnected ? 'success' : 'warning'}
              label={
                dbConfigured && dbConnected
                  ? bi(`${products.length} Produk Terbit`, `${products.length} Published Records`)
                  : bi('Sinkronisasi Turso Tertunda', 'Turso Sync Pending')
              }
            />
          </div>
        </div>

        {/* Search, Category Filter & Sort Toolbar */}
        <Card className="mt-6" padding="sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 max-w-md">
              <label htmlFor="product-search-input" className="sr-only">
                {bi('Cari produk', 'Search products')}
              </label>
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7F8D82]"
                aria-hidden="true"
              />
              <input
                id="product-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={bi(
                  'Cari nama produk, bahan, SKU, atau kategori...',
                  'Search by name, ingredient, SKU, or category...'
                )}
                className="h-11 w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] pl-10 pr-9 text-sm text-[#17211B] placeholder:text-[#7F8D82] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B]"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={bi('Hapus pencarian', 'Clear search query')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#5A695E] hover:text-[#17211B] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Category Filter Bar */}
              <div
                role="group"
                aria-label={bi('Kategori produk', 'Product categories')}
                className="flex flex-wrap items-center gap-1.5 rounded-[12px] bg-[#F1F3F2] p-1"
              >
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className={`min-h-[36px] rounded-[9px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    activeCategory === 'all'
                      ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                      : 'text-[#5A695E] hover:text-[#17211B]'
                  }`}
                >
                  {bi('Semua Kategori', 'All Categories')}
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.slug)}
                    className={`min-h-[36px] rounded-[9px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      activeCategory === cat.slug
                        ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                        : 'text-[#5A695E] hover:text-[#17211B]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {/* Sort Dropdown */}
              <div className="inline-flex items-center gap-2 rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 h-11">
                <ArrowUpDown className="h-4 w-4 text-[#5A695E]" aria-hidden="true" />
                <label htmlFor="product-sort-select" className="sr-only">
                  {bi('Urutkan produk', 'Sort products')}
                </label>
                <select
                  id="product-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ProductSortOption)}
                  className="bg-transparent text-xs font-semibold text-[#17211B] focus:outline-none cursor-pointer"
                >
                  <option value="featured">{bi('Urutkan: Unggulan', 'Sort: Featured')}</option>
                  <option value="name_asc">{bi('Urutkan: Nama (A–Z)', 'Sort: Name (A–Z)')}</option>
                  <option value="price_asc">{bi('Urutkan: Harga Terendah', 'Sort: Price (Low–High)')}</option>
                  <option value="price_desc">{bi('Urutkan: Harga Tertinggi', 'Sort: Price (High–Low)')}</option>
                </select>
              </div>
            </div>
          </div>
        </Card>

        <div className="mt-5">
          <DatabaseStatusBanner
            configured={dbConfigured}
            connected={dbConnected}
            tableReady={dbTableReady}
            message={dbMessage}
          />
        </div>

        {/* Catalog Grid / States */}
        <div className="mt-6">
          {loading ? (
            <LoadingState rows={6} />
          ) : error ? (
            <ErrorState message={error} onRetry={onRetry} />
          ) : filteredProducts.length > 0 ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProducts.map((product) => (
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
          ) : products.length > 0 ? (
            <EmptyState
              title={bi('Produk Tidak Ditemukan', 'No Matching Products')}
              description={bi(
                'Tidak ada produk yang sesuai dengan kata kunci atau kategori pilihan Anda.',
                'No catalog records match your current search term or category filter.'
              )}
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory('all');
                    setSortBy('featured');
                  }}
                >
                  {bi('Atur Ulang Filter', 'Reset Filters')}
                </Button>
              }
            />
          ) : (
            <EmptyState
              title={bi('Belum Ada Produk Dipublikasikan', 'No Product Records Published Yet')}
              description={
                !dbConfigured
                  ? bi(
                      'Produk katalog akan dimuat langsung dari Turso setelah TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN dikonfigurasi.',
                      'Product catalog items will load directly from Turso once TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are configured. No sample or invented products are displayed.'
                    )
                  : !dbTableReady
                    ? bi(
                        'Turso terhubung dan tabel produk siap untuk migrasi skema. Setelah diisi oleh admin, produk akan tampil otomatis di sini.',
                        'Turso is connected, and Stage-1 product tables are ready for Drizzle migration. Once migrated and populated, products will appear here.'
                      )
                    : bi(
                        'Tabel produk di Turso sudah terhubung dan saat ini belum memiliki produk terbit.',
                        'Your Turso products table is connected and currently contains 0 published product records. Verified products will appear here automatically once added.'
                      )
              }
              action={
                <div className="flex flex-wrap justify-center gap-3">
                  <Button variant="primary" onClick={() => onNavigate('partnership')}>
                    <span>{bi('Info Kemitraan', 'Partnership Inquiries')}</span>
                  </Button>
                  <Button variant="outline" onClick={() => onNavigate('contact')}>
                    <span>{bi('Hubungi PT AINK JAYA SEJAHTERA', 'Contact PT AINK JAYA SEJAHTERA')}</span>
                  </Button>
                </div>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
