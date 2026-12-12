import { CheckCircle2, Edit3, Package, ShieldAlert, Warehouse, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { formatPct, formatRp, type PricingProductRow } from './AdminPricingTypes';

interface ProductDetailSheetProps {
  product: PricingProductRow | null;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (product: PricingProductRow) => void;
}

const STATUS_LABELS: Record<string, { text: string; cls: string }> = {
  active: { text: 'Aktif', cls: 'bg-[#EAF6E5] text-[#174B3D] border-[#B9DBA0]' },
  draft: { text: 'Draf', cls: 'bg-[#FEF7E0] text-[#9A5B00] border-[#F6D58E]' },
  inactive: { text: 'Nonaktif', cls: 'bg-[#F1F3F2] text-[#68716B] border-[#E7EBE8]' },
  archived: { text: 'Arsip', cls: 'bg-[#FCEEEF] text-[#9F303F] border-[#F4CCD1]' },
};

export function ProductDetailSheet({
  product,
  canEdit,
  onClose,
  onEdit,
}: ProductDetailSheetProps) {
  if (!product) return null;

  const badge = STATUS_LABELS[product.status] ?? {
    text: product.status,
    cls: 'bg-[#F1F3F2] text-[#68716B] border-[#E7EBE8]',
  };

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[1px] p-0 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail produk ${product.name}`}
    >
      <div className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-[24px] sm:rounded-[22px] bg-[#FFFFFF] border border-[#E7EBE8] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3.5 sm:px-6">
          <div className="min-w-0 pr-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#174B3D]">
              Detail Produk Terpadu
            </p>
            <h3 className="truncate font-display text-base sm:text-lg font-bold text-[#171A18]">
              {product.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail produk"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:bg-[#F1F3F2] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {/* Top Identity Card */}
          <div className="flex gap-3.5 items-start">
            <div className="h-20 w-20 shrink-0 rounded-[14px] border border-[#E7EBE8] bg-[#EAF6E5] overflow-hidden flex items-center justify-center">
              {product.imageUrl ? (
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Package className="h-8 w-8 text-[#174B3D]/60" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.cls}`}>
                  {badge.text}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    product.hppStatus === 'SET'
                      ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                      : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                  }`}
                >
                  {product.hppStatus === 'SET' ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>HPP {product.hppStatus}</span>
                </span>
              </div>
              <p className="font-mono text-xs font-bold text-[#171A18]">
                SKU: {product.sku || 'Belum diisi'}
                {product.barcode ? ` · Barcode: ${product.barcode}` : ''}
              </p>
              <p className="text-[#68716B]">
                {[product.categoryName || 'Tanpa Kategori', product.unitLabel, product.weightVolumeLabel]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {product.shortDescription ? (
                <p className="text-[#171A18] leading-relaxed">{product.shortDescription}</p>
              ) : null}
            </div>
          </div>

          {/* Pricing & Margin Breakdown */}
          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3">
            <p className="font-display text-sm font-bold text-[#171A18]">Struktur Harga &amp; Margin</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                <p className="text-[11px] text-[#68716B]">Harga Jual Resmi</p>
                <p className="mt-1 font-mono text-sm font-bold text-[#174B3D]">
                  {formatRp(product.retailPrice)}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                <p className="text-[11px] text-[#68716B]">Harga Pengadaan Hub</p>
                <p className="mt-1 font-mono text-sm font-bold text-[#171A18]">
                  {formatRp(product.hubPrice)}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                <p className="text-[11px] text-[#68716B]">HPP per Unit</p>
                <p className="mt-1 font-mono text-sm font-bold text-[#171A18]">
                  {formatRp(product.hppUnitAmount)}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                <p className="text-[11px] text-[#68716B]">Margin DGOINKS HUB</p>
                <p className="mt-1 font-mono text-sm font-bold text-[#174B3D]">
                  {formatPct(product.simulation.hubGrossMarginPct)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-[#68716B] pt-1">
              <span>Harga Member: <strong className="text-[#171A18]">{formatRp(product.memberPrice)}</strong></span>
              <span>Harga Reseller: <strong className="text-[#171A18]">{formatRp(product.resellerPrice)}</strong></span>
              <span>
                Affiliate:{' '}
                <strong className="text-[#171A18]">
                  {product.affiliateEligible
                    ? `Aktif (${(Number(product.commissionRateBps ?? 500) / 100).toFixed(1)}%)`
                    : 'Nonaktif'}
                </strong>
              </span>
            </div>
          </div>

          {/* Inventory per Warehouse */}
          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2">
                <Warehouse className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>Persediaan Gudang</span>
              </p>
              <span className="rounded-full bg-[#EAF6E5] px-2.5 py-0.5 text-[11px] font-bold text-[#174B3D] tabular-nums">
                Tersedia: {product.availableStock ?? 0} unit
              </span>
            </div>
            {product.stockByWarehouse && product.stockByWarehouse.length > 0 ? (
              <div className="space-y-2">
                {product.stockByWarehouse.map((b) => (
                  <div
                    key={b.warehouseId}
                    className="flex items-center justify-between rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 tabular-nums"
                  >
                    <div>
                      <p className="font-semibold text-[#171A18]">{b.warehouseName}</p>
                      <p className="text-[11px] text-[#68716B]">
                        Ambang pengingat: {b.reorderThreshold} unit · Direservasi: {b.quantityReserved}
                      </p>
                    </div>
                    <p className="font-mono text-sm font-bold text-[#174B3D]">
                      {b.quantityAvailable} unit
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[#68716B]">Belum ada saldo persediaan tercatat per gudang.</p>
            )}
          </div>

          {/* Metadata & Natural Info */}
          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5">
            <p className="font-display text-sm font-bold text-[#171A18]">Informasi &amp; Spesifikasi Produk</p>
            <dl className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <dt className="text-[#68716B]">Komposisi Bahan Alami</dt>
                <dd className="mt-0.5 font-medium text-[#171A18]">
                  {product.naturalIngredients || 'Belum dilengkapi'}
                </dd>
              </div>
              <div>
                <dt className="text-[#68716B]">Manfaat Produk</dt>
                <dd className="mt-0.5 font-medium text-[#171A18]">
                  {product.verifiedBenefits || 'Belum dilengkapi'}
                </dd>
              </div>
              <div>
                <dt className="text-[#68716B]">Instruksi Penyimpanan</dt>
                <dd className="mt-0.5 font-medium text-[#171A18]">
                  {product.storageInstructions || 'Belum dilengkapi'}
                </dd>
              </div>
              <div>
                <dt className="text-[#68716B]">Umur Simpan &amp; Tanggal Mulai Jual</dt>
                <dd className="mt-0.5 font-medium text-[#171A18]">
                  {[product.shelfLifeInfo, product.salesStartDate].filter(Boolean).join(' · ') || 'Belum diatur'}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2.5 border-t border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#171A18] hover:bg-[#F1F3F2] cursor-pointer"
          >
            Tutup
          </button>
          {canEdit ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(product);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] bg-[#174B3D] px-5 text-xs font-bold text-[#FFFFFF] hover:bg-[#123B30] cursor-pointer"
            >
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              <span>Edit Produk &amp; Harga</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
