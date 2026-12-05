import {
  Eye,
  Heart,
  Package,
  Search,
  ShieldCheck,
  ShoppingCart,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  ProductCategoryRecord,
  ProductRecord,
  ProductVariantSummary,
} from '../../../shared/ecosystem';
import { useLocalizedCopy } from '../../../utils/languageContext';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/StateViews';
import { formatRp } from '../affiliate/types';

interface CustomerShopViewProps {
  products: ProductRecord[];
  categories: ProductCategoryRecord[];
  isWishlisted: (productId: string, variantId?: string | null) => boolean;
  onToggleWishlist: (product: ProductRecord, variant?: ProductVariantSummary | null) => void;
  onAddToCart: (product: ProductRecord, qty?: number, variant?: ProductVariantSummary | null) => void;
}

export function CustomerShopView({
  products,
  categories,
  isWishlisted,
  onToggleWishlist,
  onAddToCart,
}: CustomerShopViewProps) {
  const { bi } = useLocalizedCopy();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [detailProduct, setDetailProduct] = useState<ProductRecord | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [failedImgIds, setFailedImgIds] = useState<Record<string, boolean>>({});

  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'active'),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.categoryName ?? '').toLowerCase().includes(q) ||
        (p.shortDescription ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeProducts, searchQuery, selectedCategoryId]);

  const openDetail = (product: ProductRecord) => {
    setDetailProduct(product);
    const firstActiveVar = product.variants?.find((v) => v.status === 'active') ?? null;
    setSelectedVariantId(firstActiveVar?.id ?? null);
  };

  const activeDetailVariant = detailProduct
    ? detailProduct.variants?.find((v) => v.id === selectedVariantId) ?? null
    : null;

  return (
    <div className="space-y-4" data-testid="customer-shop-view">
      {/* Search & Categories Header */}
      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#171A18]">
            {bi('Belanja Produk Alami DGOINKS', 'Shop DGOINKS Natural Products')}
          </h2>
          <p className="text-xs text-[#68716B]">
            {bi(
              'Produk fisik halal & thoyyib resmi PT AINK JAYA SEJAHTERA siap dikirim atau diambil di Hub terdekat.',
              'Official PT AINK JAYA SEJAHTERA physical products ready for delivery or Hub pickup.'
            )}
          </p>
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
              placeholder={bi('Cari madu, herbal, minuman alami...', 'Search honey, herbal, natural drinks...')}
              aria-label={bi('Cari produk belanja', 'Search shop products')}
              className="h-11 w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs sm:text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`min-h-[38px] shrink-0 rounded-[10px] px-3 text-xs font-semibold transition-colors cursor-pointer ${
                selectedCategoryId === 'all'
                  ? 'bg-[#174B3D] text-[#FFFFFF]'
                  : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B] hover:text-[#171A18]'
              }`}
            >
              {bi('Semua', 'All')}
            </button>
            {categories
              .filter((c) => c.isActive)
              .map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`min-h-[38px] shrink-0 rounded-[10px] px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    selectedCategoryId === cat.id
                      ? 'bg-[#174B3D] text-[#FFFFFF]'
                      : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B] hover:text-[#171A18]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
          </div>
        </div>
      </section>

      {/* Product Grid */}
      {filteredProducts.length === 0 ? (
        <EmptyState
          title={bi('Produk tidak ditemukan', 'No matching products')}
          description={bi(
            'Ubah kata kunci pencarian atau pilih kategori Semua untuk melihat katalog lengkap.',
            'Adjust your search keyword or select All categories to browse the catalog.'
          )}
        />
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {filteredProducts.map((product) => {
            const wished = isWishlisted(product.id, null);
            const outOfStock = (product.availableStock ?? 0) <= 0;
            return (
              <article
                key={product.id}
                className="flex flex-col justify-between rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden"
              >
                <div className="p-3.5 flex gap-3.5">
                  <button
                    type="button"
                    onClick={() => openDetail(product)}
                    className="h-24 w-24 shrink-0 overflow-hidden rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] flex items-center justify-center cursor-pointer"
                  >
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
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-medium text-[#68716B] truncate">
                        {product.categoryName || product.unitLabel || 'Produk Resmi DGOINKS'}
                      </p>
                      <button
                        type="button"
                        onClick={() => onToggleWishlist(product, null)}
                        aria-label={bi(
                          wished ? `Hapus ${product.name} dari favorit` : `Simpan ${product.name} ke favorit`,
                          wished ? `Remove ${product.name} from favorites` : `Save ${product.name} to favorites`
                        )}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] cursor-pointer ${
                          wished
                            ? 'bg-[#FCEEEF] text-[#9F303F]'
                            : 'bg-[#F8FAF8] border border-[#E7EBE8] text-[#68716B] hover:text-[#9F303F]'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${wished ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                    <h3 className="mt-0.5 text-sm font-bold text-[#171A18] line-clamp-2">
                      {product.name}
                    </h3>
                    <p className="mt-1 font-display text-base font-bold tabular-nums text-[#174B3D]">
                      {formatRp(product.priceAmount)}
                    </p>
                    <p
                      className={`mt-0.5 text-[11px] font-semibold tabular-nums ${
                        outOfStock ? 'text-[#9F303F]' : 'text-[#174B3D]'
                      }`}
                    >
                      {outOfStock
                        ? bi('Stok Habis', 'Out of Stock')
                        : bi(`Tersedia (${product.availableStock})`, `In Stock (${product.availableStock})`)}
                    </p>
                  </div>
                </div>

                <div className="border-t border-[#E7EBE8] bg-[#F8FAF8] px-3.5 py-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openDetail(product)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#171A18] hover:bg-[#F1F3F2] cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{bi('Detail', 'Details')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={outOfStock || !product.priceAmount}
                    onClick={() => onAddToCart(product, 1, null)}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[#8FD85B] px-3 text-xs font-bold text-[#171A18] hover:bg-[#82cc4e] disabled:opacity-50 cursor-pointer"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{bi('Tambah ke Keranjang', 'Add to Cart')}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Product Detail Modal */}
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
                  {detailProduct.categoryName || bi('Produk Resmi DGOINKS', 'Official DGOINKS Product')}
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

            <div className="flex items-center justify-between gap-3 rounded-[14px] bg-[#F8FAF8] border border-[#E7EBE8] px-4 py-3">
              <div>
                <p className="text-[11px] text-[#68716B]">{bi('Harga Member / Eceran', 'Price')}</p>
                <p className="font-display text-xl font-bold tabular-nums text-[#174B3D]">
                  {formatRp(detailProduct.priceAmount)}
                </p>
              </div>
              <div className="text-right text-xs font-semibold text-[#174B3D] tabular-nums">
                {(detailProduct.availableStock ?? 0) > 0
                  ? bi(`Stok ${detailProduct.availableStock} tersedia`, `${detailProduct.availableStock} in stock`)
                  : bi('Stok Habis', 'Out of Stock')}
              </div>
            </div>

            {detailProduct.variants && detailProduct.variants.filter((v) => v.status === 'active').length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#171A18]">{bi('Pilih Varian', 'Select Variant')}</p>
                <div className="flex flex-wrap gap-2">
                  {detailProduct.variants
                    .filter((v) => v.status === 'active')
                    .map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVariantId(v.id)}
                        className={`min-h-[36px] rounded-[9px] px-3 text-xs font-semibold cursor-pointer ${
                          selectedVariantId === v.id
                            ? 'bg-[#174B3D] text-[#FFFFFF]'
                            : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                        }`}
                      >
                        {v.variantName}
                      </button>
                    ))}
                </div>
              </div>
            ) : null}

            {detailProduct.description || detailProduct.shortDescription ? (
              <p className="text-xs sm:text-sm leading-relaxed text-[#171A18]">
                {detailProduct.description || detailProduct.shortDescription}
              </p>
            ) : null}

            {detailProduct.naturalIngredients ? (
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 text-xs">
                <p className="font-semibold text-[#174B3D]">
                  {bi('Komposisi Bahan Alami', 'Natural Ingredients')}
                </p>
                <p className="mt-0.5 text-[#68716B]">{detailProduct.naturalIngredients}</p>
              </div>
            ) : null}

            {detailProduct.halalReference ? (
              <div className="flex items-center gap-2 rounded-[12px] border border-[#CBE7BA] bg-[#EAF6E5] px-3 py-2 text-xs font-medium text-[#174B3D]">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {bi('Referensi Halal:', 'Halal Reference:')} {detailProduct.halalReference}
                </span>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2 border-t border-[#E7EBE8] pt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onToggleWishlist(detailProduct, activeDetailVariant)}
              >
                <Heart
                  className={`h-4 w-4 ${isWishlisted(detailProduct.id, activeDetailVariant?.id ?? null) ? 'fill-current text-[#9F303F]' : ''}`}
                />
                <span>{bi('Favorit', 'Favorite')}</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="flex-1"
                disabled={(detailProduct.availableStock ?? 0) <= 0 || !detailProduct.priceAmount}
                onClick={() => {
                  onAddToCart(detailProduct, 1, activeDetailVariant);
                  setDetailProduct(null);
                }}
              >
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Masukkan ke Keranjang', 'Add to Cart')}</span>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
