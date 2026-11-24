import { ArrowUpRight, Heart, Package, ShoppingBag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { WishlistItemRecord } from '../../shared/commerce';
import { formatCurrencyAmount, type AppRoute } from '../../shared/ecosystem';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { useLocalizedCopy } from '../../utils/languageContext';

interface MemberWishlistPanelProps {
  items: WishlistItemRecord[];
  loading: boolean;
  onMoveToCart: (item: WishlistItemRecord) => Promise<void>;
  onRemoveItem: (productId: string, variantId?: string | null) => Promise<void>;
  onOpenProduct: (productId: string) => void;
  onNavigate: (route: AppRoute) => void;
}

export function MemberWishlistPanel({
  items,
  loading,
  onMoveToCart,
  onRemoveItem,
  onOpenProduct,
  onNavigate,
}: MemberWishlistPanelProps) {
  const { bi } = useLocalizedCopy();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleMove = async (item: WishlistItemRecord) => {
    setBusyId(item.id);
    setFeedback(null);
    try {
      await onMoveToCart(item);
      setFeedback(
        bi(
          `"${item.name}" dipindahkan ke tas belanja Anda.`,
          `Moved "${item.name}" to your shopping bag.`
        )
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (item: WishlistItemRecord) => {
    setBusyId(item.id);
    setFeedback(null);
    try {
      await onRemoveItem(item.productId, item.variantId);
      setFeedback(
        bi(
          `"${item.name}" dihapus dari wishlist Anda.`,
          `Removed "${item.name}" from your wishlist.`
        )
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {feedback ? (
        <div
          role="status"
          className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5] px-4 py-3 text-xs font-medium text-[#28643B]"
        >
          {feedback}
        </div>
      ) : null}

      <Card padding="lg">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi(`Wishlist Tersimpan (${items.length})`, `Saved Wishlist (${items.length})`)}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Produk tersimpan pada akun DGOINKS Anda di Turso. Pindahkan item yang tersedia langsung ke keranjang kapan pun siap memesan.',
                'Products saved to your DGOINKS account in Turso. Move available items directly into your shopping bag whenever you are ready to order.'
              )}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigate('products')}
            className="shrink-0 self-start"
          >
            <span>{bi('Lihat Katalog', 'Browse Catalog')}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-5">
          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="h-40 animate-pulse rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4]"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={<Heart className="h-6 w-6" aria-hidden="true" />}
              title={bi('Wishlist Anda Masih Kosong', 'Your Wishlist is Empty')}
              description={bi(
                'Ketuk ikon hati pada produk di katalog DGOINKS untuk menyimpannya di sini agar mudah dipesan ulang.',
                'Tap the heart icon on any product in the DGOINKS catalog or detail view to save it here for quick reordering.'
              )}
              action={
                <Button variant="primary" size="sm" onClick={() => onNavigate('products')}>
                  {bi('Jelajahi Produk', 'Explore Products')}
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {items.map((item) => {
                const isActiveProduct = item.status === 'active';
                const hasPrice = item.priceAmount != null && item.priceAmount > 0;
                const inStock = item.availableStock > 0;
                const canMove = isActiveProduct && hasPrice && inStock;
                const formattedPrice = formatCurrencyAmount(item.priceAmount, item.currency);

                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4"
                  >
                    <div className="flex items-start gap-3.5">
                      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF]">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#28643B]">
                            <Package className="h-6 w-6" aria-hidden="true" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#5A695E]">
                            {item.categoryName ?? bi('Produk Alami', 'Natural Product')}
                            {item.variantName ? ` · ${item.variantName}` : ''}
                          </span>
                          <StatusBadge
                            tone={
                              !isActiveProduct
                                ? 'neutral'
                                : inStock
                                  ? 'success'
                                  : 'error'
                            }
                            label={
                              !isActiveProduct
                                ? bi('Tidak Tersedia', 'Unavailable')
                                : inStock
                                  ? bi(`Stok ${item.availableStock}`, `${item.availableStock} In Stock`)
                                  : bi('Stok Habis', 'Out of Stock')
                            }
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => onOpenProduct(item.productId)}
                          className="mt-1 block text-left font-display text-sm font-bold text-[#17211B] hover:text-[#28643B] hover:underline cursor-pointer"
                        >
                          {item.name}
                        </button>

                        <div className="mt-1.5 flex items-baseline justify-between gap-2">
                          <span className="font-display text-base font-bold tabular-nums text-[#28643B]">
                            {formattedPrice ?? bi('Harga Menyusul', 'Price Pending')}
                          </span>
                          {item.sku ? (
                            <span className="font-mono text-[11px] text-[#7F8D82]">{item.sku}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE8D0] pt-3">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => handleRemove(item)}
                        aria-label={bi(
                          `Hapus ${item.name} dari wishlist`,
                          `Remove ${item.name} from wishlist`
                        )}
                        className="text-[#9F303F] hover:bg-[#FCEEEF]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Hapus', 'Remove')}</span>
                      </Button>

                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!canMove || busyId === item.id}
                        onClick={() => handleMove(item)}
                      >
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {!isActiveProduct
                            ? bi('Tidak Tersedia', 'Unavailable')
                            : !inStock
                              ? bi('Stok Habis', 'Out of Stock')
                              : !hasPrice
                                ? bi('Harga Menyusul', 'Price Pending')
                                : bi('Pindah ke Tas', 'Move to Bag')}
                        </span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
