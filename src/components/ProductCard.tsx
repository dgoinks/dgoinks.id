import { ArrowUpRight, Heart, Package, ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { formatCurrencyAmount, type ProductRecord } from '../shared/ecosystem';
import { useLocalizedCopy } from '../utils/languageContext';
import { Button } from './ui/Button';

interface ProductCardProps {
  product: ProductRecord;
  onSelect: (product: ProductRecord) => void;
  onAddToCart?: (product: ProductRecord) => void;
  isWishlisted?: boolean;
  onToggleWishlist?: (product: ProductRecord) => void;
}

export function ProductCard({
  product,
  onSelect,
  onAddToCart,
  isWishlisted = false,
  onToggleWishlist,
}: ProductCardProps) {
  const { bi } = useLocalizedCopy();
  const [imgFailed, setImgFailed] = useState(false);
  const formattedPrice = formatCurrencyAmount(product.priceAmount, product.currency);
  const weightText = product.weightVolumeLabel || product.unitLabel;
  const canOrder =
    Boolean(onAddToCart) &&
    product.status === 'active' &&
    product.priceAmount != null &&
    product.priceAmount > 0 &&
    (product.availableStock == null || product.availableStock > 0);

  return (
    <article className="flex flex-col overflow-hidden rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] shadow-[0_3px_14px_rgba(23,75,61,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8FD85B]">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F8FAF8]">
        <button
          type="button"
          onClick={() => onSelect(product)}
          aria-label={bi(`Lihat detail ${product.name}`, `View details for ${product.name}`)}
          className="block h-full w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#174B3D]"
        >
          {product.imageUrl && !imgFailed ? (
            <img
              src={product.imageUrl}
              alt={product.name}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-[#EAF6E5] p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#FFFFFF] text-[#174B3D] border border-[#E7EBE8]">
                <Package className="h-6 w-6" aria-hidden="true" />
              </div>
              <span className="mt-2.5 text-xs font-medium text-[#68716B]">
                {bi('Foto Produk Segera Hadir', 'Product Photo Pending')}
              </span>
            </div>
          )}
        </button>

        {onToggleWishlist ? (
          <button
            type="button"
            onClick={() => onToggleWishlist(product)}
            aria-pressed={isWishlisted}
            aria-label={
              isWishlisted
                ? bi(`Hapus ${product.name} dari wishlist`, `Remove ${product.name} from wishlist`)
                : bi(`Simpan ${product.name} ke wishlist`, `Save ${product.name} to wishlist`)
            }
            className={`absolute right-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-full border shadow-xs transition-colors cursor-pointer ${
              isWishlisted
                ? 'border-[#F0C8CE] bg-[#FFFFFF] text-[#C83750]'
                : 'border-[#E7EBE8] bg-[#FFFFFF]/95 text-[#68716B] hover:border-[#8FD85B] hover:text-[#174B3D]'
            }`}
          >
            <Heart
              className={`h-4 w-4 ${isWishlisted ? 'fill-[#C83750]' : ''}`}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#68716B]">
          <span className="font-semibold text-[#174B3D]">
            {product.categoryName ?? bi('Produk Alami', 'Natural Product')}
          </span>
          {weightText ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{weightText}</span>
            </>
          ) : null}
          {product.availableStock != null ? (
            <>
              <span aria-hidden="true">·</span>
              <span className={product.availableStock > 0 ? 'text-[#174B3D] font-semibold' : 'text-[#9F303F]'}>
                {product.availableStock > 0 ? bi('Tersedia', 'In Stock') : bi('Stok Habis', 'Out of Stock')}
              </span>
            </>
          ) : null}
        </div>

        <h3 className="mt-2 font-display text-base sm:text-lg font-bold text-[#171A18] line-clamp-2">
          <button
            type="button"
            onClick={() => onSelect(product)}
            className="text-left hover:text-[#174B3D] transition-colors cursor-pointer"
          >
            {product.name}
          </button>
        </h3>

        {product.shortDescription ? (
          <p className="mt-2 pb-4 sm:pb-5 text-sm leading-relaxed text-[#68716B] line-clamp-2">
            {product.shortDescription}
          </p>
        ) : (
          <div className="pb-4 sm:pb-5" />
        )}

        <div className="mt-auto space-y-3 border-t border-[#E7EBE8] pt-3.5">
          <div>
            <span className="block text-[11px] font-medium text-[#68716B]">
              {bi('Harga Resmi', 'Official Price')}
            </span>
            <span className="block font-display text-lg font-bold text-[#171A18] tabular-nums">
              {formattedPrice ?? bi('Belum Ditetapkan', 'Not Configured')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {canOrder ? (
              <Button
                variant="primary"
                size="sm"
                className="flex-1 whitespace-nowrap"
                aria-label={bi(`Tambah ${product.name} ke keranjang`, `Add ${product.name} to cart`)}
                onClick={() => onAddToCart!(product)}
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{bi('Tambah', 'Add')}</span>
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              className={canOrder ? 'shrink-0 whitespace-nowrap' : 'flex-1 whitespace-nowrap'}
              onClick={() => onSelect(product)}
            >
              <span>{bi('Detail', 'Details')}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
