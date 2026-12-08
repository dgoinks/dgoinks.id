import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileClock,
  Lock,
  Minus,
  Package,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Store,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DGOINKS_HUB_PACKAGE_CODE,
  DGOINKS_HUB_PACKAGE_NAME,
  DGOINKS_HUB_PACKAGE_PRICE_IDR,
  DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR,
} from '../../shared/dgoinksHubPackage';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

const formatCurrencyIdr = (amount: number) => formatCurrencyAmount(amount, 'IDR');

interface AdminHubPackageSettingsViewProps {
  canUpdate: boolean;
  isAuthorizedEditor: boolean;
  onPublicDataChanged?: () => Promise<void>;
}

interface CatalogProductOption {
  id: string;
  sku: string | null;
  name: string;
  unitLabel: string | null;
  officialRetailPrice: number;
  status: string;
  centralStockAvailable: number;
}

interface HubPackageDraftItem {
  productId: string;
  variantId?: string | null;
  variantKey?: string | null;
  sku: string;
  productName: string;
  unitLabel: string;
  unitRetailPrice: number;
  quantity: number;
  centralStockAvailable: number;
}

interface HubPackageAuditLog {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  detailsJson: string | null;
  createdAt: string;
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminHubPackageSettingsView({
  canUpdate,
  isAuthorizedEditor,
  onPublicDataChanged,
}: AdminHubPackageSettingsViewProps) {
  const { bi } = useLocalizedCopy();
  const canEdit = canUpdate && isAuthorizedEditor;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const [catalogProducts, setCatalogProducts] = useState<CatalogProductOption[]>([]);
  const [items, setItems] = useState<HubPackageDraftItem[]>([]);
  const [isActive, setIsActive] = useState(false);
  const [effectiveStartAt, setEffectiveStartAt] = useState('');
  const [description, setDescription] = useState('');
  const [termsText, setTermsText] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<HubPackageAuditLog[]>([]);
  const [selectedAddProductId, setSelectedAddProductId] = useState('');

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/enterprise/hub-package', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) {
        setError(
          data.message ??
            bi(
              'Gagal memuat Pengaturan Paket DGOINKS HUB.',
              'Unable to load DGOINKS HUB package settings.'
            )
        );
        return;
      }

      const catalogList: CatalogProductOption[] = Array.isArray(data.catalogProducts)
        ? data.catalogProducts
        : [];
      setCatalogProducts(catalogList);

      const loadedItems: HubPackageDraftItem[] = Array.isArray(data.items)
        ? data.items.map((it: any) => ({
            productId: it.productId,
            variantId: it.variantId ?? null,
            variantKey: it.variantKey ?? '__BASE__',
            sku: it.sku || String(it.productId).slice(0, 8).toUpperCase(),
            productName: it.productName || it.productId,
            unitLabel: it.unitLabel || 'Unit',
            unitRetailPrice: Number(it.unitRetailPrice ?? 0),
            quantity: Math.max(1, Number(it.quantity ?? 1)),
            centralStockAvailable: Number(it.centralStockAvailable ?? 0),
          }))
        : [];
      setItems(loadedItems);

      setIsActive(Boolean(data.package?.isActive));
      setEffectiveStartAt(toDatetimeLocalValue(data.package?.effectiveStartAt));
      setDescription(data.package?.description ?? '');
      setTermsText(data.package?.termsText ?? '');
      setUpdatedAt(data.package?.updatedAt ?? null);
      setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);

      const firstAvailable = catalogList.find(
        (p) => !loadedItems.some((it) => it.productId === p.id)
      );
      setSelectedAddProductId(firstAvailable?.id ?? catalogList[0]?.id ?? '');
    } catch {
      setError(
        bi(
          'Tidak dapat terhubung ke server untuk memuat Pengaturan Paket DGOINKS HUB.',
          'Network error loading DGOINKS HUB package settings.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [bi]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const availableToAdd = useMemo(
    () => catalogProducts.filter((p) => !items.some((it) => it.productId === p.id)),
    [catalogProducts, items]
  );

  const compositionTotals = useMemo(() => {
    const totalValueIdr = items.reduce(
      (sum, it) => sum + Number(it.unitRetailPrice || 0) * Number(it.quantity || 0),
      0
    );
    const totalUnits = items.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
    const differenceIdr = totalValueIdr - DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR;
    const isExactMatch =
      items.length > 0 &&
      totalValueIdr === DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR &&
      items.every((it) => Number.isInteger(it.quantity) && it.quantity > 0 && it.unitRetailPrice > 0);
    return { totalValueIdr, totalUnits, differenceIdr, isExactMatch };
  }, [items]);

  const handleAddProduct = () => {
    if (!canEdit || !selectedAddProductId) return;
    const prod = catalogProducts.find((p) => p.id === selectedAddProductId);
    if (!prod || items.some((it) => it.productId === prod.id)) return;
    const nextItems: HubPackageDraftItem[] = [
      ...items,
      {
        productId: prod.id,
        variantId: null,
        variantKey: '__BASE__',
        sku: prod.sku || prod.id.slice(0, 8).toUpperCase(),
        productName: prod.name,
        unitLabel: prod.unitLabel || 'Unit',
        unitRetailPrice: Number(prod.officialRetailPrice ?? 0),
        quantity: 1,
        centralStockAvailable: Number(prod.centralStockAvailable ?? 0),
      },
    ];
    setItems(nextItems);
    const nextAvail = catalogProducts.find((p) => !nextItems.some((it) => it.productId === p.id));
    setSelectedAddProductId(nextAvail?.id ?? '');
    setFeedback(null);
  };

  const handleQtyChange = (productId: string, nextQty: number) => {
    if (!canEdit) return;
    const cleanQty = Number.isFinite(nextQty) ? Math.max(1, Math.floor(nextQty)) : 1;
    setItems((prev) =>
      prev.map((it) => (it.productId === productId ? { ...it, quantity: cleanQty } : it))
    );
    setFeedback(null);
  };

  const handleRemoveItem = (productId: string) => {
    if (!canEdit) return;
    setItems((prev) => prev.filter((it) => it.productId !== productId));
    if (!selectedAddProductId) setSelectedAddProductId(productId);
    setFeedback(null);
  };

  const handleSave = async () => {
    if (!canEdit || !compositionTotals.isExactMatch) return;
    setSaving(true);
    setFeedback(null);
    try {
      const effectiveIso = effectiveStartAt ? new Date(effectiveStartAt).toISOString() : null;
      const res = await apiFetch('/api/enterprise/hub-package', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          code: DGOINKS_HUB_PACKAGE_CODE,
          name: DGOINKS_HUB_PACKAGE_NAME,
          packagePriceAmount: DGOINKS_HUB_PACKAGE_PRICE_IDR,
          items: items.map((it) => ({
            productId: it.productId,
            variantId: it.variantId ?? null,
            variantKey: it.variantKey ?? '__BASE__',
            quantity: it.quantity,
          })),
          effectiveStartAt: effectiveIso,
          isActive,
          description: description.trim() || undefined,
          termsText: termsText.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message:
            data.message ??
            bi(
              'Gagal menyimpan komposisi paket DGOINKS HUB PARTNER.',
              'Failed to save DGOINKS HUB PARTNER package composition.'
            ),
        });
        return;
      }

      setFeedback({
        type: 'success',
        message:
          data.message ??
          bi(
            'Pengaturan paket tunggal DGOINKS HUB PARTNER (Rp500.000) berhasil disimpan.',
            'DGOINKS HUB PARTNER (Rp500,000) single package settings saved.'
          ),
      });
      await loadConfig();
      if (onPublicDataChanged) await onPublicDataChanged();
    } catch {
      setFeedback({
        type: 'error',
        message: bi(
          'Gangguan jaringan saat menyimpan komposisi paket.',
          'Network error saving package composition.'
        ),
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState rows={5} />;
  if (error) return <ErrorState message={error} onRetry={loadConfig} />;

  return (
    <div className="space-y-6" data-testid="admin-hub-package-settings">
      {/* Header Banner — Immutable Single Package Rules */}
      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#28643B] flex items-center gap-1.5">
              <Store className="h-3.5 w-3.5" />
              <span>
                {bi(
                  'PENGATURAN PAKET TUNGGAL KEMITRAAN · PT AINK JAYA SEJAHTERA',
                  'SINGLE HUB PARTNERSHIP PACKAGE SETTINGS · PT AINK JAYA SEJAHTERA'
                )}
              </span>
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
              {bi('Pengaturan Paket DGOINKS HUB', 'DGOINKS HUB Package Settings')}
            </h1>
            <p className="text-xs sm:text-sm text-[#5A695E] max-w-3xl">
              {bi(
                'Mengatur komposisi SKU fisik dalam satu paket tunggal resmi DGOINKS HUB PARTNER senilai Rp500.000 berdasarkan harga jual resmi perusahaan. Tidak ada varian Starter/Standard/Premium, dan mitra tidak dapat mengubah isi paket.',
                'Configure the official SKU composition for the single DGOINKS HUB PARTNER Rp500,000 package using official retail prices. Starter/Standard/Premium variants and partner customization are disabled.'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge
              tone={isActive && compositionTotals.isExactMatch ? 'success' : 'warning'}
              label={
                isActive && compositionTotals.isExactMatch
                  ? bi('Paket Aktif & Valid', 'Active & Valid')
                  : bi('Belum Aktif / Belum Tepat Rp500.000', 'Inactive / Composition Incomplete')
              }
            />
            <Button
              variant="outline"
              size="sm"
              onClick={loadConfig}
              disabled={loading || saving}
              className="whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>{bi('Muat Ulang', 'Refresh')}</span>
            </Button>
          </div>
        </div>

        {/* Locked Financial & Governance Constants */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-2 border-t border-[#DCE8D0]">
          <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5">
            <p className="text-[11px] font-medium text-[#5A695E] flex items-center gap-1">
              <Lock className="h-3 w-3 text-[#28643B]" />
              <span>{bi('Nama & Kode Paket Tunggal', 'Single Package Name & Code')}</span>
            </p>
            <p className="mt-1 font-display text-sm font-bold text-[#17211B]">
              {DGOINKS_HUB_PACKAGE_NAME}
            </p>
            <p className="font-mono text-[11px] text-[#28643B]">{DGOINKS_HUB_PACKAGE_CODE}</p>
          </div>
          <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5">
            <p className="text-[11px] font-medium text-[#5A695E]">
              {bi('Harga Paket Tetap', 'Fixed Package Price')}
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#174B3D] tabular-nums">
              {formatCurrencyIdr(DGOINKS_HUB_PACKAGE_PRICE_IDR)}
            </p>
            <p className="text-[11px] text-[#5A695E]">
              {bi('Dibayar 1x pasca persetujuan awal', 'One-time post-approval payment')}
            </p>
          </div>
          <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5">
            <p className="text-[11px] font-medium text-[#5A695E]">
              {bi('Nilai Produk Resmi Diterima', 'Official Retail Product Value')}
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#174B3D] tabular-nums">
              {formatCurrencyIdr(DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR)}
            </p>
            <p className="text-[11px] text-[#5A695E]">
              {bi('100% produk sesuai harga jual resmi', '100% retail product value')}
            </p>
          </div>
          <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5">
            <p className="text-[11px] font-medium text-[#5A695E]">
              {bi('Biaya Tambahan & Perpanjangan', 'Extra Fees & Renewal')}
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#17211B] tabular-nums">
              Rp0
            </p>
            <p className="text-[11px] text-[#5A695E]">
              {bi('Non-renewable · Tanpa biaya bulanan', 'Non-renewable · Zero recurring fees')}
            </p>
          </div>
        </div>
      </Card>

      {feedback ? (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-[14px] border px-4 py-3 text-xs sm:text-sm ${
            feedback.type === 'success'
              ? 'border-[#75B843]/50 bg-[#DDF2C5] text-[#1F5330]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      {!canEdit ? (
        <div className="rounded-[14px] border border-[#D8C49A] bg-[#FFF8E6] px-4 py-3 text-xs text-[#664A12]">
          {bi(
            'Mode baca saja: hanya Administrator, Super Admin, atau CEO dengan izin pembaruan paket yang dapat mengubah komposisi produk paket DGOINKS HUB.',
            'Read-only view: only authorized Administrators or CEO with package update permissions can modify the composition.'
          )}
        </div>
      ) : null}

      {/* Composition Editor & Live Exact-Rp500.000 Validator */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card padding="lg" className="lg:col-span-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE8D0] pb-3.5">
            <div>
              <h2 className="font-display text-base font-bold text-[#17211B] flex items-center gap-2">
                <Package className="h-4 w-4 text-[#28643B]" />
                <span>{bi('Komposisi Produk Paket (SKU Katalog Resmi)', 'Package SKU Composition')}</span>
              </h2>
              <p className="text-xs text-[#5A695E] mt-0.5">
                {bi(
                  'Perubahan komposisi hanya berlaku untuk pesanan paket baru; pesanan lama tetap menyimpan snapshot produk saat pembayaran terverifikasi.',
                  'Composition changes apply only to future package orders; past orders retain their verified payment snapshot.'
                )}
              </p>
            </div>
            <span className="text-xs font-semibold text-[#28643B] tabular-nums">
              {items.length} SKU · {compositionTotals.totalUnits} {bi('unit', 'units')}
            </span>
          </div>

          {/* Add SKU Bar */}
          {canEdit ? (
            <div className="flex flex-wrap items-end gap-3 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5">
              <div className="min-w-[240px] flex-1">
                <label
                  htmlFor="hub-pkg-add-sku"
                  className="block text-xs font-semibold text-[#17211B]"
                >
                  {bi('Tambah Produk Aktif dari Katalog Resmi', 'Add Active Official Catalog Product')}
                </label>
                <select
                  id="hub-pkg-add-sku"
                  value={selectedAddProductId}
                  onChange={(e) => setSelectedAddProductId(e.target.value)}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs sm:text-sm text-[#17211B]"
                >
                  {availableToAdd.length === 0 ? (
                    <option value="">
                      {bi('Semua produk aktif sudah ada di daftar', 'All active products added')}
                    </option>
                  ) : (
                    availableToAdd.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.sku || p.id.slice(0, 6)}] {p.name} —{' '}
                        {formatCurrencyIdr(p.officialRetailPrice)} / {p.unitLabel || 'Unit'} (Stok
                        Pusat: {p.centralStockAvailable})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleAddProduct}
                disabled={!selectedAddProductId || availableToAdd.length === 0}
                className="whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>{bi('Tambah Produk', 'Add SKU')}</span>
              </Button>
            </div>
          ) : null}

          {/* Selected SKUs Table */}
          {items.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[#DCE8D0] p-6 text-center text-xs text-[#5A695E]">
              {bi(
                'Belum ada produk dalam komposisi paket DGOINKS HUB PARTNER. Pilih produk dari katalog resmi di atas hingga total nilai tepat Rp500.000.',
                'No products in the DGOINKS HUB PARTNER composition yet. Add official products until the exact retail value equals Rp500,000.'
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE8D0] text-[11px] uppercase tracking-wider text-[#5A695E]">
                    <th className="py-2 pr-3">{bi('Produk & SKU', 'Product & SKU')}</th>
                    <th className="py-2 pr-3 text-right">{bi('Harga Resmi', 'Official Retail')}</th>
                    <th className="py-2 pr-3 text-center">{bi('Qty', 'Qty')}</th>
                    <th className="py-2 pr-3 text-right">{bi('Subtotal Nilai', 'Line Total')}</th>
                    {canEdit ? <th className="py-2 text-right">{bi('Hapus', 'Remove')}</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0]/70">
                  {items.map((it) => (
                    <tr key={it.productId} className="hover:bg-[#FAFFF4]/60">
                      <td className="py-3 pr-3 align-middle">
                        <p className="font-semibold text-[#17211B]">{it.productName}</p>
                        <p className="font-mono text-[11px] text-[#5A695E] tabular-nums">
                          {it.sku} · {it.unitLabel} · {bi('Stok Pusat', 'Central Stock')}:{' '}
                          {it.centralStockAvailable}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono text-xs text-[#17211B] tabular-nums whitespace-nowrap">
                        {formatCurrencyIdr(it.unitRetailPrice)}
                      </td>
                      <td className="py-3 pr-3 align-middle">
                        <div className="mx-auto flex w-fit items-center gap-1 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-1 py-0.5">
                          <button
                            type="button"
                            disabled={!canEdit || it.quantity <= 1}
                            onClick={() => handleQtyChange(it.productId, it.quantity - 1)}
                            aria-label={`Kurangi ${it.productName}`}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-[#17211B] hover:bg-[#FAFFF4] disabled:opacity-40 cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            aria-label={`Kuantitas ${it.productName}`}
                            disabled={!canEdit}
                            value={it.quantity}
                            onChange={(e) => handleQtyChange(it.productId, Number(e.target.value))}
                            className="w-12 bg-transparent text-center font-mono text-xs font-bold text-[#17211B] tabular-nums focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleQtyChange(it.productId, it.quantity + 1)}
                            aria-label={`Tambah ${it.productName}`}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-[#17211B] hover:bg-[#FAFFF4] disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono text-xs font-bold text-[#174B3D] tabular-nums whitespace-nowrap">
                        {formatCurrencyIdr(it.unitRetailPrice * it.quantity)}
                      </td>
                      {canEdit ? (
                        <td className="py-3 text-right align-middle">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(it.productId)}
                            aria-label={`Hapus ${it.productName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9F303F] hover:bg-[#FCEEEF] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Description, Terms & Metadata */}
          <div className="grid gap-4 sm:grid-cols-2 border-t border-[#DCE8D0] pt-4 text-xs">
            <div>
              <label
                htmlFor="hub-pkg-effective"
                className="flex items-center gap-1.5 font-semibold text-[#17211B]"
              >
                <Calendar className="h-3.5 w-3.5 text-[#28643B]" />
                <span>{bi('Tanggal Efektif Berlaku', 'Effective Start Date')}</span>
              </label>
              <input
                id="hub-pkg-effective"
                type="datetime-local"
                disabled={!canEdit}
                value={effectiveStartAt}
                onChange={(e) => setEffectiveStartAt(e.target.value)}
                className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#17211B]"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2.5 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3.5 py-2.5 text-xs font-semibold text-[#17211B] cursor-pointer w-full">
                <input
                  id="hub-pkg-active-toggle"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 accent-[#174B3D]"
                />
                <span>
                  {bi(
                    'Aktifkan Paket DGOINKS HUB PARTNER untuk pengajuan baru',
                    'Activate DGOINKS HUB PARTNER package for new applications'
                  )}
                </span>
              </label>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="hub-pkg-desc" className="block font-semibold text-[#17211B]">
                {bi('Deskripsi Paket Resmi', 'Official Package Description')}
              </label>
              <textarea
                id="hub-pkg-desc"
                rows={2}
                disabled={!canEdit}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#17211B]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="hub-pkg-terms" className="block font-semibold text-[#17211B]">
                {bi('Ketentuan Paket & Tata Kelola Hub', 'Package Terms & Governance')}
              </label>
              <textarea
                id="hub-pkg-terms"
                rows={2}
                disabled={!canEdit}
                value={termsText}
                onChange={(e) => setTermsText(e.target.value)}
                className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#17211B]"
              />
            </div>
          </div>
        </Card>

        {/* Right Rail: Live Validation & Save Control */}
        <div className="lg:col-span-4 space-y-6">
          <Card padding="lg" className="space-y-4">
            <h2 className="font-display text-base font-bold text-[#17211B] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#28643B]" />
              <span>{bi('Validasi Tepat Rp500.000', 'Exact Rp500,000 Validation')}</span>
            </h2>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2">
                <span className="text-[#5A695E]">{bi('Target Nilai Produk', 'Target Product Value')}</span>
                <span className="font-mono font-bold text-[#17211B] tabular-nums">
                  {formatCurrencyIdr(DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2">
                <span className="text-[#5A695E]">{bi('Total Nilai Saat Ini', 'Current Total Value')}</span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    compositionTotals.isExactMatch ? 'text-[#28643B]' : 'text-[#9F303F]'
                  }`}
                >
                  {formatCurrencyIdr(compositionTotals.totalValueIdr)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2">
                <span className="text-[#5A695E]">{bi('Selisih Terhadap Rp500.000', 'Variance')}</span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    compositionTotals.differenceIdr === 0 ? 'text-[#28643B]' : 'text-[#9F303F]'
                  }`}
                >
                  {compositionTotals.differenceIdr > 0 ? '+' : ''}
                  {formatCurrencyIdr(compositionTotals.differenceIdr)}
                </span>
              </div>
            </div>

            {compositionTotals.isExactMatch ? (
              <div className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5]/70 p-3 text-xs text-[#1F5330]">
                {bi(
                  'Komposisi valid: total nilai produk resmi tepat Rp500.000 dan siap disimpan/diaktifkan.',
                  'Composition valid: official retail product value equals exactly Rp500,000.'
                )}
              </div>
            ) : (
              <div className="rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] p-3 text-xs text-[#9F303F]">
                {items.length === 0
                  ? bi(
                      'Tambahkan minimal 1 produk aktif sehingga total tepat Rp500.000.',
                      'Add at least 1 active product so total equals Rp500,000.'
                    )
                  : compositionTotals.differenceIdr < 0
                    ? bi(
                        `Nilai komposisi masih kurang ${formatCurrencyIdr(Math.abs(compositionTotals.differenceIdr))} dari target wajib Rp500.000.`,
                        `Composition is ${formatCurrencyIdr(Math.abs(compositionTotals.differenceIdr))} below the mandatory Rp500,000 target.`
                      )
                    : bi(
                        `Nilai komposisi melebihi target Rp500.000 sebesar ${formatCurrencyIdr(compositionTotals.differenceIdr)}.`,
                        `Composition exceeds Rp500,000 by ${formatCurrencyIdr(compositionTotals.differenceIdr)}.`
                      )}
              </div>
            )}

            <Button
              variant="deep"
              size="md"
              className="w-full whitespace-nowrap"
              disabled={!canEdit || saving || !compositionTotals.isExactMatch}
              onClick={handleSave}
            >
              <Save className="h-4 w-4" />
              <span>
                {saving
                  ? bi('Menyimpan Konfigurasi...', 'Saving Configuration...')
                  : bi('Simpan Paket DGOINKS HUB', 'Save DGOINKS HUB Package')}
              </span>
            </Button>

            {updatedAt ? (
              <p className="text-[11px] text-[#5A695E] text-center tabular-nums">
                {bi('Pembaruan terakhir:', 'Last updated:')}{' '}
                {new Date(updatedAt).toLocaleString('id-ID')}
              </p>
            ) : null}
          </Card>

          {/* Audit Logs */}
          <Card padding="lg" className="space-y-3">
            <h2 className="font-display text-sm font-bold text-[#17211B] flex items-center gap-2">
              <FileClock className="h-4 w-4 text-[#28643B]" />
              <span>{bi('Riwayat Perubahan Komposisi', 'Composition Audit History')}</span>
            </h2>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-[#5A695E]">
                {bi('Belum ada catatan perubahan konfigurasi paket.', 'No configuration audit logs yet.')}
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1 text-xs">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#17211B]">{log.action}</span>
                      <span className="font-mono text-[10px] text-[#5A695E] tabular-nums">
                        {new Date(log.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5A695E]">
                      {log.actorEmail || 'System'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
