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
  const canOrder =
    Boolean(onAddToCart) &&
    product.status === 'active' &&
    product.priceAmount != null &&
    product.priceAmount > 0 &&
    (product.availableStock ?? 0) > 0;

  return (
    <article className="flex flex-col overflow-hidden rounded-[20px] border border-[#DCE8D0] bg-[#FFFFFF] shadow-[0_3px_14px_rgba(40,100,59,0.05)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#75B843]">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#FAFFF4]">
        {product.imageUrl && !imgFailed ? (
          <img
            src={product.imageUrl}
            alt={product.name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[#DDF2C5]/45 p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#FFFFFF] text-[#28643B] border border-[#DCE8D0]">
              <Package className="h-6 w-6" aria-hidden="true" />
            </div>
            <span className="mt-2.5 text-xs font-medium text-[#5A695E]">
              {bi('Visual Produk Belum Tersedia', 'Product Visual Pending')}
            </span>
          </div>
        )}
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
            className={`absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full border shadow-xs transition-colors cursor-pointer ${
              isWishlisted
                ? 'border-[#F0C8CE] bg-[#FFFFFF] text-[#C83750]'
                : 'border-[#DCE8D0] bg-[#FAFFF4]/95 text-[#5A695E] hover:border-[#75B843] hover:text-[#28643B]'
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
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A695E]">
          <span className="font-semibold text-[#0E5A75]">
            {product.categoryName ?? bi('Umum', 'Uncategorized')}
          </span>
          {product.unitLabel ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{product.unitLabel}</span>
            </>
          ) : null}
          {product.availableStock != null ? (
            <>
              <span aria-hidden="true">·</span>
              <span className={product.availableStock > 0 ? 'text-[#28643B] font-semibold' : 'text-[#9F303F]'}>
                {product.availableStock > 0 ? bi('Tersedia', 'Available') : bi('Stok Habis', 'Out of Stock')}
              </span>
            </>
          ) : null}
        </div>

        <h3 className="mt-2 font-display text-base sm:text-lg font-bold text-[#17211B] line-clamp-2">
          {product.name}
        </h3>

        {product.shortDescription ? (
          <p className="mt-2 pb-4 sm:pb-5 text-sm leading-relaxed text-[#5A695E] line-clamp-2">
            {product.shortDescription}
          </p>
        ) : (
          <div className="pb-4 sm:pb-5" />
        )}

        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#DCE8D0] pt-4">
          <div>
            <span className="block text-xs text-[#7F8D82]">{bi('Harga', 'Price')}</span>
            <span className="font-display text-base font-bold text-[#17211B] tabular-nums">
              {formattedPrice ?? bi('Belum Ditetapkan', 'Not Configured')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {canOrder ? (
              <Button
                variant="primary"
                size="sm"
                aria-label={bi(`Tambah ${product.name} ke tas belanja`, `Add ${product.name} to bag`)}
                onClick={() => onAddToCart!(product)}
              >
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bi('Tambah', 'Add')}</span>
              </Button>
            ) : null}
            <Button variant="secondary" size="sm" onClick={() => onSelect(product)}>
              <span>{bi('Detail', 'Details')}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
