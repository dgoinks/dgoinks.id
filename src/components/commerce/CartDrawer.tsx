import { useState } from 'react';
import { AlertTriangle, Minus, Package, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import type { CartItem } from '../../shared/commerce';
import { formatCurrencyAmount, type AppRoute } from '../../shared/ecosystem';
import { Button } from '../ui/Button';
import { useLocalizedCopy } from '../../utils/languageContext';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  warnings?: string[];
  busy?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onUpdateQty: (productId: string, nextQty: number, variantId?: string | null) => void;
  onRemoveItem: (productId: string, variantId?: string | null) => void;
  onClearCart: () => void;
  onCheckout: () => void;
  onNavigate: (route: AppRoute) => void;
}

export function CartDrawer({
  open,
  items,
  warnings = [],
  busy = false,
  errorMessage = null,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onCheckout,
  onNavigate,
}: CartDrawerProps) {
  const { bi } = useLocalizedCopy();
  const [failedImgKeys, setFailedImgKeys] = useState<Record<string, boolean>>({});
  if (!open) return null;

  const totalUnits = items.reduce((acc, item) => acc + item.quantity, 0);
  const subtotal = items.reduce((acc, item) => acc + item.priceAmount * item.quantity, 0);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#171A18]/45 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={bi('Keranjang Belanja', 'Shopping Bag')}
        className="flex h-full w-full max-w-md flex-col bg-[#F8FAF8] shadow-2xl border-l border-[#E7EBE8]"
      >
        <div
          aria-hidden="true"
          className="h-[3px] w-full bg-gradient-to-r from-[#174B3D] via-[#8FD85B] to-[#EAF6E5]"
        />
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E7EBE8] bg-[#FFFFFF] px-4 py-4 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[#EAF6E5] text-[#174B3D] border border-[#8FD85B]/45">
              <ShoppingBag className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-[#171A18]">
                {bi('Keranjang Belanja', 'Shopping Bag')}
              </h2>
              <p className="text-xs text-[#68716B] tabular-nums">
                {totalUnits} {bi('item', totalUnits === 1 ? 'item' : 'items')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('Tutup keranjang belanja', 'Close shopping bag')}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] border border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B] hover:bg-[#EAF6E5] hover:text-[#174B3D] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-3">
          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] px-3.5 py-2.5 text-xs text-[#9F303F]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {warnings.length > 0 ? (
            <div className="rounded-[12px] border border-[#D8C49A] bg-[#FFF8E6] px-3.5 py-2.5 text-xs text-[#664A12] space-y-1">
              {warnings.map((w, idx) => (
                <p key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{w}</span>
                </p>
              ))}
            </div>
          ) : null}

          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#EAF6E5] text-[#174B3D]">
                <ShoppingBag className="h-6 w-6" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-base font-bold text-[#171A18]">
                {bi('Keranjang Belanja Masih Kosong', 'Your Shopping Bag is Empty')}
              </h3>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#68716B]">
                {bi(
                  'Jelajahi produk alami DGOINKS dan tambahkan item tersedia untuk memesan dari Gudang Pusat PT AINK JAYA SEJAHTERA atau DGOINKS HUB terdekat.',
                  'Explore DGOINKS natural products and add available items to order from PT AINK JAYA SEJAHTERA or a nearby DGOINKS HUB.'
                )}
              </p>
              <Button
                variant="primary"
                size="sm"
                className="mt-5"
                onClick={() => {
                  onClose();
                  onNavigate('products');
                }}
              >
                {bi('Jelajahi Produk', 'Browse Products')}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const lineTotal = item.priceAmount * item.quantity;
                const key = `${item.productId}::${item.variantId ?? 'base'}`;
                return (
                  <div
                    key={key}
                    className="flex gap-3.5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-3.5"
                  >
                    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8]">
                      {item.imageUrl && !failedImgKeys[key] ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                          onError={() =>
                            setFailedImgKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }))
                          }
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#174B3D]">
                          <Package className="h-5 w-5" aria-hidden="true" />
                        </div>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#171A18] leading-snug break-words">
                            {item.name}
                          </p>
                          {item.variantName ? (
                            <p className="text-[11px] font-medium text-[#174B3D]">
                              {bi('Varian', 'Variant')}: {item.variantName} {item.sku ? `(${item.sku})` : ''}
                            </p>
                          ) : null}
                          <p className="mt-0.5 text-xs text-[#68716B] tabular-nums">
                            {formatCurrencyAmount(item.priceAmount, item.currency)}
                            {item.unitLabel ? ` · ${item.unitLabel}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRemoveItem(item.productId, item.variantId)}
                          aria-label={bi(`Hapus ${item.name} dari keranjang`, `Remove ${item.name} from bag`)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#68716B] hover:bg-[#FCEEEF] hover:text-[#9F303F] cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8]">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onUpdateQty(item.productId, item.quantity - 1, item.variantId)}
                            aria-label={bi(`Kurangi jumlah ${item.name}`, `Decrease quantity of ${item.name}`)}
                            className="inline-flex h-9 w-9 items-center justify-center text-[#171A18] hover:bg-[#EAF6E5] rounded-l-[9px] cursor-pointer disabled:opacity-50"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <span className="min-w-[2rem] px-2 text-center text-xs font-semibold tabular-nums text-[#171A18]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={busy || (item.maxAvailable > 0 && item.quantity >= item.maxAvailable)}
                            onClick={() => onUpdateQty(item.productId, item.quantity + 1, item.variantId)}
                            aria-label={bi(`Tambah jumlah ${item.name}`, `Increase quantity of ${item.name}`)}
                            className="inline-flex h-9 w-9 items-center justify-center text-[#171A18] hover:bg-[#EAF6E5] rounded-r-[9px] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <span className="text-sm font-bold tabular-nums text-[#174B3D]">
                          {formatCurrencyAmount(lineTotal, item.currency)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        {items.length > 0 ? (
          <div className="border-t border-[#E7EBE8] bg-[#FFFFFF] px-4 py-4 sm:px-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#68716B]">{bi('Subtotal', 'Subtotal')}</span>
              <span className="font-display text-lg font-bold tabular-nums text-[#171A18]">
                {formatCurrencyAmount(subtotal, 'IDR')}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[#68716B]">
              {bi(
                'Sumber pemenuhan (Gudang Pusat atau DGOINKS HUB) serta pilihan pengiriman dikonfirmasi pada tahap Checkout.',
                'Fulfillment source (Central Warehouse or DGOINKS HUB) and delivery method are confirmed at Checkout.'
              )}
            </p>
            <div className="grid gap-2">
              <Button variant="deep" fullWidth disabled={busy} onClick={onCheckout}>
                {bi('Lanjut ke Checkout', 'Proceed to Checkout')}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onNavigate('products');
                  }}
                >
                  {bi('Lanjut Belanja', 'Continue Shopping')}
                </Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={onClearCart}>
                  {bi('Kosongkan', 'Clear Bag')}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
