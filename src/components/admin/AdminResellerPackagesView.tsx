import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  CreditCard,
  Edit3,
  Package,
  Plus,
  Search,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import {
  computeResellerPackagePricingBreakdown,
  formatPackagePaymentStatusLabel,
  validateCopyHasNoBannedClaims,
} from '../../shared/resellerPackages';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface AdminResellerPackagesViewProps {
  canCreate: boolean;
  canUpdate: boolean;
  canApprove: boolean;
  canDelete: boolean;
  onPublicDataChanged: () => Promise<void>;
}

interface PackageSkuDraftLine {
  productId: string;
  variantId: string | null;
  quantity: number;
  unitHppSnapshot: string;
}

interface PackageEditorDraft {
  id: string | null;
  code: string;
  name: string;
  description: string;
  imageUrl: string;
  sourceWarehouseId: string;
  isActive: boolean;
  isPublished: boolean;
  isMandatory: boolean;
  maxPurchasesPerUser: number;
  shippingRule: string;
  isRenewable: boolean;
  validityDays: string;
  hppTotalAmount: string;
  packagingCostAmount: string;
  preparationCostAmount: string;
  paymentFeeAmount: string;
  shippingCostAmount: string;
  reserveCostAmount: string;
  marginAmount: string;
  packagePriceAmount: string;
  benefitsText: string;
  termsText: string;
  sortOrder: number;
  items: PackageSkuDraftLine[];
}

const EMPTY_DRAFT: PackageEditorDraft = {
  id: null,
  code: '',
  name: '',
  description: '',
  imageUrl: '',
  sourceWarehouseId: 'wh-main-central',
  isActive: false,
  isPublished: false,
  isMandatory: true,
  maxPurchasesPerUser: 1,
  shippingRule: 'flat_configured',
  isRenewable: false,
  validityDays: '',
  hppTotalAmount: '',
  packagingCostAmount: '0',
  preparationCostAmount: '0',
  paymentFeeAmount: '0',
  shippingCostAmount: '0',
  reserveCostAmount: '0',
  marginAmount: '0',
  packagePriceAmount: '',
  benefitsText: '',
  termsText: '',
  sortOrder: 0,
  items: [],
};

export function AdminResellerPackagesView({
  canCreate,
  canUpdate,
  canApprove,
  canDelete,
  onPublicDataChanged,
}: AdminResellerPackagesViewProps) {
  const { bi } = useLocalizedCopy();
  const [subTab, setSubTab] = useState<'packages' | 'payments' | 'dispatch' | 'report'>('packages');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const [packages, setPackages] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [variants, setVariants] = useState<any[]>([]);
  const [stockIndex, setStockIndex] = useState<Record<string, number>>({});

  const [orders, setOrders] = useState<any[]>([]);
  const [salesReport, setSalesReport] = useState<any[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');

  // Editor state
  const [editing, setEditing] = useState<PackageEditorDraft | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  // Dispatch inline form drafts
  const [courierDrafts, setCourierDrafts] = useState<Record<string, string>>({});
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ordParams = new URLSearchParams();
      if (orderSearch.trim()) ordParams.set('q', orderSearch.trim());
      if (paymentStatusFilter !== 'all') ordParams.set('paymentStatus', paymentStatusFilter);

      const [pkgRes, ordRes] = await Promise.all([
        apiFetch('/api/enterprise/reseller-packages', { credentials: 'same-origin' }),
        apiFetch(`/api/enterprise/reseller-package-orders?${ordParams.toString()}`, {
          credentials: 'same-origin',
        }),
      ]);

      const [pkgJson, ordJson] = await Promise.all([pkgRes.json(), ordRes.json()]);
      if (!pkgRes.ok) {
        setError(
          pkgJson.message ??
            bi('Gagal memuat modul Manajemen Paket Reseller.', 'Failed to load Reseller Package Management.')
        );
        return;
      }

      setPackages(Array.isArray(pkgJson.packages) ? pkgJson.packages : []);
      setWarehouses(Array.isArray(pkgJson.warehouses) ? pkgJson.warehouses : []);
      setProducts(Array.isArray(pkgJson.products) ? pkgJson.products : []);
      setVariants(Array.isArray(pkgJson.variants) ? pkgJson.variants : []);
      setStockIndex(pkgJson.stockIndex ?? {});

      if (ordRes.ok) {
        setOrders(Array.isArray(ordJson.orders) ? ordJson.orders : []);
        setSalesReport(Array.isArray(ordJson.salesReport) ? ordJson.salesReport : []);
      }
    } catch {
      setError(
        bi(
          'Tidak dapat terhubung ke layanan Manajemen Paket Reseller.',
          'Unable to connect to Reseller Package Management endpoint.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [orderSearch, paymentStatusFilter, bi]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openCreateEditor = () => {
    setFeedback(null);
    setEditing({
      ...EMPTY_DRAFT,
      sourceWarehouseId: warehouses[0]?.id ?? 'wh-main-central',
      sortOrder: packages.length + 1,
    });
  };

  const openEditEditor = (pkg: any) => {
    setFeedback(null);
    setEditing({
      id: pkg.id,
      code: pkg.code ?? '',
      name: pkg.name ?? '',
      description: pkg.description ?? '',
      imageUrl: pkg.imageUrl ?? '',
      sourceWarehouseId: pkg.sourceWarehouseId ?? warehouses[0]?.id ?? 'wh-main-central',
      isActive: Boolean(pkg.isActive),
      isPublished: Boolean(pkg.isPublished),
      isMandatory: pkg.isMandatory !== undefined ? Boolean(pkg.isMandatory) : true,
      maxPurchasesPerUser: Number(pkg.maxPurchasesPerUser ?? 1),
      shippingRule: pkg.shippingRule ?? 'flat_configured',
      isRenewable: Boolean(pkg.isRenewable),
      validityDays: pkg.validityDays != null ? String(pkg.validityDays) : '',
      hppTotalAmount: pkg.hppTotalAmount != null ? String(pkg.hppTotalAmount) : '',
      packagingCostAmount: String(pkg.packagingCostAmount ?? 0),
      preparationCostAmount: String(pkg.preparationCostAmount ?? 0),
      paymentFeeAmount: String(pkg.paymentFeeAmount ?? 0),
      shippingCostAmount: String(pkg.shippingCostAmount ?? 0),
      reserveCostAmount: String(pkg.reserveCostAmount ?? 0),
      marginAmount: String(pkg.marginAmount ?? 0),
      packagePriceAmount: pkg.packagePriceAmount != null ? String(pkg.packagePriceAmount) : '',
      benefitsText: pkg.benefitsText ?? '',
      termsText: pkg.termsText ?? '',
      sortOrder: Number(pkg.sortOrder ?? 0),
      items: Array.isArray(pkg.items)
        ? pkg.items.map((it: any) => ({
            productId: it.productId,
            variantId: it.variantId ?? null,
            quantity: Number(it.quantity ?? 1),
            unitHppSnapshot: it.unitHppSnapshot != null ? String(it.unitHppSnapshot) : '',
          }))
        : [],
    });
  };

  // Live HPP + Cost breakdown preview in editor
  const draftEvaluation = useMemo(() => {
    if (!editing) return null;
    const hpp = editing.hppTotalAmount.trim() === '' ? null : Number(editing.hppTotalAmount);
    const price = editing.packagePriceAmount.trim() === '' ? null : Number(editing.packagePriceAmount);
    const pkgCost = Number(editing.packagingCostAmount || 0);
    const prepCost = Number(editing.preparationCostAmount || 0);
    const payFee = Number(editing.paymentFeeAmount || 0);
    const shipCost = Number(editing.shippingCostAmount || 0);
    const resCost = Number(editing.reserveCostAmount || 0);
    const marginVal = Number(editing.marginAmount || 0);

    const breakdown = computeResellerPackagePricingBreakdown({
      hppTotalAmount: Number.isFinite(hpp) ? hpp : null,
      packagingCostAmount: pkgCost,
      preparationCostAmount: prepCost,
      paymentFeeAmount: payFee,
      shippingCostAmount: shipCost,
      reserveCostAmount: resCost,
      marginAmount: marginVal,
      packagePriceAmount: Number.isFinite(price) ? price : null,
    });

    const issues: string[] = [];
    if (!editing.name.trim()) issues.push(bi('Nama paket wajib diisi.', 'Package name is required.'));
    for (const field of [editing.name, editing.description, editing.benefitsText, editing.termsText]) {
      const check = validateCopyHasNoBannedClaims(field);
      if (!check.valid) {
        issues.push(
          bi(
            `Teks mengandung klaim terlarang (${check.matchedClaims.join(', ')}).`,
            `Copy contains banned income guarantee claim (${check.matchedClaims.join(', ')}).`
          )
        );
        break;
      }
    }
    if (!editing.sourceWarehouseId) {
      issues.push(bi('Gudang sumber stok wajib dipilih.', 'Source warehouse is required.'));
    }
    if (editing.items.length === 0) {
      issues.push(
        bi('Tambahkan minimal 1 SKU produk fisik ke dalam paket.', 'Add at least 1 physical product SKU.')
      );
    } else {
      const seen = new Set<string>();
      for (const item of editing.items) {
        if (!item.productId) {
          issues.push(bi('Semua baris komposisi wajib memilih produk.', 'Select product on every row.'));
          continue;
        }
        const vKey = item.variantId || '__BASE__';
        const dup = `${item.productId}::${vKey}`;
        if (seen.has(dup)) {
          issues.push(bi('Duplikasi produk/varian dalam komposisi paket.', 'Duplicate SKU in items.'));
        }
        seen.add(dup);
        const avail = stockIndex[`${editing.sourceWarehouseId}::${item.productId}::${vKey}`] ?? 0;
        if (avail < item.quantity) {
          const pName = products.find((p) => p.id === item.productId)?.name ?? item.productId;
          issues.push(
            bi(
              `Stok gudang untuk "${pName}" tidak cukup (tersedia ${avail}, butuh ${item.quantity}).`,
              `Insufficient stock for "${pName}" (available ${avail}, need ${item.quantity}).`
            )
          );
        }
      }
    }
    if (!breakdown) {
      issues.push(
        bi(
          'HPP total produk wajib diisi positif sebelum paket diaktifkan.',
          'Positive total HPP is required before activating package.'
        )
      );
    } else if (price === null || !Number.isFinite(price) || price <= 0) {
      issues.push(bi('Harga jual final paket wajib diisi.', 'Final package selling price is required.'));
    } else if (price < breakdown.baseCostFloorAmount) {
      issues.push(
        bi(
          `Harga paket (${formatCurrencyAmount(price, 'IDR')}) lebih kecil dari batas modal HPP + biaya (${formatCurrencyAmount(breakdown.baseCostFloorAmount, 'IDR')}).`,
          `Package price (${price}) is below HPP + operational cost floor (${breakdown.baseCostFloorAmount}).`
        )
      );
    }

    return {
      breakdown,
      issues,
      valid: issues.length === 0,
    };
  }, [editing, stockIndex, products, bi]);

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;

    const creating = !editing.id;
    if ((creating || editing.isActive || editing.isPublished) && draftEvaluation && !draftEvaluation.valid) {
      setFeedback({
        tone: 'err',
        text: draftEvaluation.issues[0],
      });
      return;
    }

    setSavingDraft(true);
    setFeedback(null);
    try {
      const payload = {
        code: editing.code.trim() || undefined,
        name: editing.name.trim(),
        description: editing.description.trim() || null,
        imageUrl: editing.imageUrl.trim() || null,
        sourceWarehouseId: editing.sourceWarehouseId,
        isActive: editing.isActive,
        isPublished: editing.isPublished,
        isMandatory: editing.isMandatory,
        maxPurchasesPerUser: Math.max(1, Number(editing.maxPurchasesPerUser) || 1),
        shippingRule: editing.shippingRule,
        isRenewable: editing.isRenewable,
        validityDays: editing.validityDays.trim() === '' ? null : Number(editing.validityDays),
        hppTotalAmount: editing.hppTotalAmount.trim() === '' ? null : Number(editing.hppTotalAmount),
        packagingCostAmount: Number(editing.packagingCostAmount || 0),
        preparationCostAmount: Number(editing.preparationCostAmount || 0),
        paymentFeeAmount: Number(editing.paymentFeeAmount || 0),
        shippingCostAmount: Number(editing.shippingCostAmount || 0),
        reserveCostAmount: Number(editing.reserveCostAmount || 0),
        marginAmount: Number(editing.marginAmount || 0),
        packagePriceAmount:
          editing.packagePriceAmount.trim() === '' ? null : Number(editing.packagePriceAmount),
        benefitsText: editing.benefitsText.trim() || null,
        termsText: editing.termsText.trim() || null,
        sortOrder: editing.sortOrder,
        items: editing.items.map((it) => ({
          productId: it.productId,
          variantId: it.variantId || null,
          quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
          unitHppSnapshot: it.unitHppSnapshot.trim() === '' ? null : Number(it.unitHppSnapshot),
        })),
      };

      const url = editing.id
        ? `/api/enterprise/reseller-packages/${encodeURIComponent(editing.id)}`
        : '/api/enterprise/reseller-packages';
      const method = editing.id ? 'PATCH' : 'POST';

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text: json.message ?? bi('Operasi paket selesai.', 'Package operation completed.'),
      });
      if (res.ok) {
        setEditing(null);
        await loadAll();
        await onPublicDataChanged();
      }
    } catch {
      setFeedback({
        tone: 'err',
        text: bi('Gagal menyimpan paket reseller.', 'Failed to save reseller package.'),
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleDeleteDraft = async (pkgId: string, pkgName: string) => {
    setFeedback(null);
    setBusyActionId(pkgId);
    try {
      const res = await apiFetch(`/api/enterprise/reseller-packages/${encodeURIComponent(pkgId)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const json = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text:
          json.message ??
          (res.ok
            ? bi(`Draf paket "${pkgName}" dihapus.`, `Draft "${pkgName}" deleted.`)
            : bi('Gagal menghapus paket.', 'Failed to delete package.')),
      });
      if (res.ok) {
        await loadAll();
        await onPublicDataChanged();
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const handleVerifyPayment = async (
    paymentId: string,
    nextStatus: 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED'
  ) => {
    setFeedback(null);
    setBusyActionId(paymentId);
    try {
      const res = await apiFetch(
        `/api/enterprise/reseller-package-payments/${encodeURIComponent(paymentId)}/verify`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      const json = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text: json.message ?? bi('Status pembayaran diperbarui.', 'Payment status updated.'),
      });
      if (res.ok) {
        await loadAll();
        await onPublicDataChanged();
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDispatchOrder = async (orderId: string) => {
    const courierName = (courierDrafts[orderId] ?? '').trim();
    const trackingNumber = (trackingDrafts[orderId] ?? '').trim();
    if (courierName.length < 2 || trackingNumber.length < 3) {
      setFeedback({
        tone: 'err',
        text: bi(
          'Masukkan nama kurir (min 2 karakter) dan nomor resi (min 3 karakter).',
          'Enter courier name and tracking number.'
        ),
      });
      return;
    }

    setFeedback(null);
    setBusyActionId(orderId);
    try {
      const res = await apiFetch(
        `/api/enterprise/reseller-package-orders/${encodeURIComponent(orderId)}/dispatch`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ courierName, trackingNumber }),
        }
      );
      const json = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text: json.message ?? bi('Status pengiriman paket diperbarui.', 'Package order dispatched.'),
      });
      if (res.ok) {
        await loadAll();
        await onPublicDataChanged();
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const dispatchQueueOrders = useMemo(
    () => orders.filter((o) => o.paymentStatus === 'PAID'),
    [orders]
  );

  return (
    <div className="space-y-6" data-testid="admin-package-management">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
            {bi('Manajemen Paket Reseller (Package Management)', 'Reseller Package Management')}
          </h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">
            {bi(
              'Kelola paket kemitraan berbasis HPP nyata, komposisi produk fisik, validasi stok gudang, verifikasi pembayaran, dan pengiriman paket.',
              'Manage reseller packages backed by real HPP, physical SKU composition, live warehouse stock validation, payment verification, and fulfillment.'
            )}
          </p>
        </div>
        {canCreate ? (
          <Button variant="primary" size="sm" onClick={openCreateEditor}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Buat Paket Reseller', 'Create Reseller Package')}</span>
          </Button>
        ) : null}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="inline-flex max-w-full overflow-x-auto rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-1 text-xs">
        {(
          [
            ['packages', Package, bi(`Paket & HPP (${packages.length})`, `Packages & HPP (${packages.length})`)],
            ['payments', CreditCard, bi(`Pembayaran Paket (${orders.length})`, `Package Payments (${orders.length})`)],
            [
              'dispatch',
              Truck,
              bi(
                `Pengiriman Paket (${dispatchQueueOrders.filter((o) => o.fulfillmentStatus === 'READY_FOR_DISPATCH').length})`,
                `Dispatch (${dispatchQueueOrders.filter((o) => o.fulfillmentStatus === 'READY_FOR_DISPATCH').length})`
              ),
            ],
            ['report', BarChart3, bi('Laporan Penjualan Paket', 'Package Sales Report')],
          ] as const
        ).map(([key, Icon, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[9px] px-3 py-2 font-semibold cursor-pointer ${
              subTab === key ? 'bg-[#DDF2C5] text-[#28643B]' : 'text-[#5A695E] hover:text-[#17211B]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {feedback ? (
        <div
          role="status"
          className={`rounded-[12px] border px-4 py-3 text-xs font-medium ${
            feedback.tone === 'ok'
              ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {loading ? (
        <LoadingState rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : null}

      {/* =================================================================== */}
      {/* TAB 1: PACKAGES & HPP                                               */}
      {/* =================================================================== */}
      {!loading && !error && subTab === 'packages' ? (
        <div className="space-y-4">
          {packages.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Paket Reseller', 'No Reseller Packages Yet')}
              description={bi(
                'Buat paket reseller dan lengkapi HPP serta komposisi produk fisik dari gudang aktif.',
                'Create a reseller package with verified HPP and warehouse SKU items.'
              )}
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-3">
              {packages.map((pkg) => (
                <Card key={pkg.id} padding="md" className="flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[11px] font-semibold text-[#28643B]">{pkg.code}</p>
                        <h3 className="font-display text-lg font-bold text-[#17211B]">{pkg.name}</h3>
                      </div>
                      <StatusBadge
                        tone={pkg.purchasable ? 'success' : pkg.isActive ? 'warning' : 'neutral'}
                        label={
                          pkg.purchasable
                            ? bi('Siap Dibeli', 'Purchasable')
                            : pkg.isActive
                              ? bi('Perlu Dilengkapi', 'Incomplete Setup')
                              : bi('Draf Nonaktif', 'Inactive Draft')
                        }
                      />
                    </div>

                    <p className="text-xs leading-relaxed text-[#5A695E]">
                      {pkg.description ||
                        bi('Belum ada deskripsi paket.', 'No package description configured yet.')}
                    </p>

                    <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs space-y-1 tabular-nums">
                      <div className="flex justify-between">
                        <span className="text-[#5A695E]">{bi('Harga Paket:', 'Package Price:')}</span>
                        <span className="font-bold text-[#17211B]">
                          {pkg.packagePriceAmount != null
                            ? formatCurrencyAmount(pkg.packagePriceAmount, pkg.currency || 'IDR')
                            : bi('Belum ditetapkan Admin', 'Not priced yet')}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#5A695E]">{bi('HPP Produk:', 'Product HPP:')}</span>
                        <span className="font-semibold text-[#17211B]">
                          {pkg.hppTotalAmount != null
                            ? formatCurrencyAmount(pkg.hppTotalAmount, pkg.currency || 'IDR')
                            : bi('Belum diisi', 'Not set')}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#5A695E]">{bi('Ongkir Paket:', 'Package Shipping:')}</span>
                        <span>{formatCurrencyAmount(pkg.shippingCostAmount ?? 0, pkg.currency || 'IDR')}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#5A695E]">{bi('Gudang Sumber:', 'Source WH:')}</span>
                        <span className="truncate max-w-[160px] font-medium text-[#28643B]">
                          {pkg.sourceWarehouseName || '-'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5A695E]">
                        {bi('Komposisi SKU Fisik', 'Physical SKU Items')} ({pkg.items?.length ?? 0})
                      </p>
                      {Array.isArray(pkg.items) && pkg.items.length > 0 ? (
                        <ul className="mt-1.5 space-y-1 text-xs text-[#17211B]">
                          {pkg.items.map((it: any, idx: number) => (
                            <li
                              key={`${it.productId}-${idx}`}
                              className="flex items-center justify-between gap-2 rounded-[8px] bg-[#FAFFF4] px-2.5 py-1.5 border border-[#DCE8D0]"
                            >
                              <span className="truncate">
                                {it.quantity}× {it.productNameSnapshot || it.productId}
                                {it.variantNameSnapshot ? ` (${it.variantNameSnapshot})` : ''}
                              </span>
                              <span className="font-mono text-[11px] text-[#5A695E] shrink-0">
                                {bi('Stok:', 'Stock:')} {it.availableStock ?? 0}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-xs text-[#8F5810]">
                          {bi('Belum ada item SKU fisik.', 'No physical SKU items assigned yet.')}
                        </p>
                      )}
                    </div>

                    {Array.isArray(pkg.validation?.errors) && pkg.validation.errors.length > 0 ? (
                      <div className="rounded-[10px] border border-[#E7CB97] bg-[#FFF8EB] p-2.5 text-[11px] text-[#8F5810] space-y-1">
                        <p className="font-semibold flex items-center gap-1">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{bi('Belum Siap Dibeli Publik:', 'Blocked from Public Checkout:')}</span>
                        </p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {pkg.validation.errors.slice(0, 3).map((errMsg: string, idx: number) => (
                            <li key={idx}>{errMsg}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#5A695E] tabular-nums border-t border-[#DCE8D0]">
                      <span>
                        {bi('Pembeli:', 'Buyers:')} <strong>{pkg.stats?.buyersCount ?? 0}</strong> (
                        {pkg.stats?.paidOrdersCount ?? 0} PAID)
                      </span>
                      <span>
                        {bi('Omzet:', 'Revenue:')}{' '}
                        <strong className="text-[#28643B]">
                          {formatCurrencyAmount(pkg.stats?.totalRevenue ?? 0, 'IDR')}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {canUpdate ? (
                      <Button
                        variant="primary"
                        size="sm"
                        className="flex-1"
                        onClick={() => openEditEditor(pkg)}
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Konfigurasi HPP & SKU', 'Edit HPP & SKUs')}</span>
                      </Button>
                    ) : null}
                    {canDelete && (pkg.stats?.buyersCount ?? 0) === 0 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyActionId === pkg.id}
                        aria-label={bi(`Hapus draf ${pkg.name}`, `Delete draft ${pkg.name}`)}
                        onClick={() => handleDeleteDraft(pkg.id, pkg.name)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* =================================================================== */}
      {/* TAB 2: PACKAGE PAYMENTS VERIFICATION                                */}
      {/* =================================================================== */}
      {!loading && !error && subTab === 'payments' ? (
        <div className="space-y-4">
          <Card padding="sm">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder={bi(
                    'Cari No. Pesanan PKG, Member ID, nama, HP, atau paket...',
                    'Search PKG order, Member ID, buyer, phone, or package...'
                  )}
                  className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-sm"
                />
              </div>
              <select
                value={paymentStatusFilter}
                onChange={(e) => setPaymentStatusFilter(e.target.value)}
                aria-label={bi('Filter status pembayaran paket', 'Filter package payment status')}
                className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm"
              >
                <option value="all">{bi('Semua Status Pembayaran', 'All Payment Statuses')}</option>
                <option value="UNPAID">UNPAID</option>
                <option value="PENDING">PENDING</option>
                <option value="PAID">PAID</option>
                <option value="FAILED">FAILED</option>
                <option value="EXPIRED">EXPIRED</option>
                <option value="REFUNDED">REFUNDED</option>
              </select>
            </div>
          </Card>

          {orders.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Transaksi Paket Reseller', 'No Package Orders Yet')}
              description={bi(
                'Transaksi pendaftaran reseller berpaket akan tercatat di sini beserta rincian snapshot dan status pembayaran.',
                'Customer reseller package registrations and payments will appear here.'
              )}
            />
          ) : (
            <div className="space-y-3">
              {orders.map((ord) => (
                <Card key={ord.id} padding="md">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#17211B]">{ord.orderNumber}</span>
                        <span className="font-mono font-semibold text-[#28643B]">{ord.memberIdSnapshot}</span>
                        <StatusBadge
                          tone={
                            ord.paymentStatus === 'PAID'
                              ? 'success'
                              : ['FAILED', 'EXPIRED', 'REFUNDED'].includes(ord.paymentStatus)
                                ? 'error'
                                : 'warning'
                          }
                          label={formatPackagePaymentStatusLabel(ord.paymentStatus)}
                        />
                        <span className="rounded bg-[#FAFFF4] border border-[#DCE8D0] px-2 py-0.5 text-[11px] font-medium">
                          {ord.fulfillmentStatus}
                        </span>
                      </div>
                      <p className="font-semibold text-[#17211B]">
                        {ord.buyerName ?? '-'} ({ord.companyOrStoreName ?? '-'}) · {ord.buyerPhone ?? '-'}
                      </p>
                      <p className="text-[#5A695E] tabular-nums">
                        {bi('Paket:', 'Package:')} <strong>{ord.packageNameSnapshot}</strong> ·{' '}
                        {bi('Total Tagihan:', 'Total:')} <strong>{formatCurrencyAmount(ord.totalAmountSnapshot, ord.currency)}</strong>{' '}
                        ({bi('Biaya Paket', 'Pkg Fee')} {formatCurrencyAmount(ord.packageFeeSnapshot, ord.currency)} +{' '}
                        {bi('Produk', 'Products')} {formatCurrencyAmount(ord.productValueSnapshot, ord.currency)} +{' '}
                        {bi('Ongkir', 'Shipping')} {formatCurrencyAmount(ord.shippingCostSnapshot, ord.currency)} +{' '}
                        {bi('Lainnya', 'Other')} {formatCurrencyAmount(ord.otherFeesSnapshot, ord.currency)})
                      </p>
                      {ord.payment ? (
                        <p className="text-[11px] text-[#5A695E]">
                          Ref: <span className="font-mono">{ord.payment.paymentReference}</span>
                          {ord.payment.proofReference ? ` · Bukti Transfer: ${ord.payment.proofReference}` : ''}
                        </p>
                      ) : null}
                    </div>

                    {canApprove && ord.payment && !['PAID', 'REFUNDED'].includes(ord.paymentStatus) ? (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyActionId === ord.payment.id}
                          onClick={() => handleVerifyPayment(ord.payment.id, 'PAID')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{bi('Tandai PAID', 'Mark PAID')}</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyActionId === ord.payment.id}
                          onClick={() => handleVerifyPayment(ord.payment.id, 'FAILED')}
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{bi('Tandai FAILED', 'Mark FAILED')}</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyActionId === ord.payment.id}
                          onClick={() => handleVerifyPayment(ord.payment.id, 'EXPIRED')}
                        >
                          <span>{bi('EXPIRED', 'EXPIRED')}</span>
                        </Button>
                      </div>
                    ) : null}

                    {canApprove && ord.payment && ord.paymentStatus === 'PAID' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[#9F303F]"
                        disabled={busyActionId === ord.payment.id}
                        onClick={() => handleVerifyPayment(ord.payment.id, 'REFUNDED')}
                      >
                        <span>{bi('Proses Refund', 'Process Refund')}</span>
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* =================================================================== */}
      {/* TAB 3: PHYSICAL PACKAGE DISPATCH                                    */}
      {/* =================================================================== */}
      {!loading && !error && subTab === 'dispatch' ? (
        <div className="space-y-4">
          {dispatchQueueOrders.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Paket Berstatus PAID untuk Dikirim', 'No Paid Packages Awaiting Dispatch')}
              description={bi(
                'Paket hanya dapat dikirim setelah pembayaran berstatus PAID dan pengajuan reseller disetujui admin.',
                'Packages appear here once payment is PAID; dispatch activates after admin partnership approval.'
              )}
            />
          ) : (
            <div className="space-y-3">
              {dispatchQueueOrders.map((ord) => {
                const canDispatchRow =
                  ord.applicationReviewStatus === 'approved' &&
                  ord.fulfillmentStatus === 'READY_FOR_DISPATCH';
                return (
                  <Card key={ord.id} padding="md">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="text-xs space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-[#17211B]">{ord.orderNumber}</span>
                          <span className="font-mono font-semibold text-[#28643B]">{ord.memberIdSnapshot}</span>
                          <StatusBadge
                            tone={
                              ord.fulfillmentStatus === 'RECEIVED'
                                ? 'success'
                                : ord.fulfillmentStatus === 'DISPATCHED'
                                  ? 'info'
                                  : 'warning'
                            }
                            label={ord.fulfillmentStatus}
                          />
                        </div>
                        <p className="font-semibold text-[#17211B]">
                          {ord.packageNameSnapshot} · {ord.buyerName} ({ord.buyerPhone ?? '-'})
                        </p>
                        {ord.shippingAddress ? (
                          <p className="text-[#5A695E]">
                            {ord.shippingAddress.streetLine}, {ord.shippingAddress.cityProvince}
                          </p>
                        ) : null}
                        {ord.applicationReviewStatus !== 'approved' ? (
                          <p className="text-[#8F5810] font-medium">
                            {bi(
                              'Menunggu persetujuan pengajuan reseller di menu Mitra / Reseller sebelum barang dikirim.',
                              'Awaiting admin reseller approval in Partners/Resellers before shipping.'
                            )}
                          </p>
                        ) : null}
                        {ord.courierName ? (
                          <p className="text-[#28643B] font-medium">
                            {bi('Kurir:', 'Courier:')} {ord.courierName} · {bi('Resi:', 'Tracking:')}{' '}
                            <span className="font-mono">{ord.trackingNumber}</span>
                          </p>
                        ) : null}
                      </div>

                      {canUpdate && canDispatchRow ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder={bi('Nama Kurir (JNE / J&T / Kurir Hub)', 'Courier name')}
                            value={courierDrafts[ord.id] ?? ''}
                            onChange={(e) =>
                              setCourierDrafts((p) => ({ ...p, [ord.id]: e.target.value }))
                            }
                            className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                          />
                          <input
                            type="text"
                            placeholder={bi('Nomor Resi / Ref', 'Tracking number')}
                            value={trackingDrafts[ord.id] ?? ''}
                            onChange={(e) =>
                              setTrackingDrafts((p) => ({ ...p, [ord.id]: e.target.value }))
                            }
                            className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs font-mono"
                          />
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyActionId === ord.id}
                            onClick={() => handleDispatchOrder(ord.id)}
                          >
                            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Kirim Paket', 'Dispatch Package')}</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* =================================================================== */}
      {/* TAB 4: PACKAGE SALES REPORT                                         */}
      {/* =================================================================== */}
      {!loading && !error && subTab === 'report' ? (
        <Card padding="none" className="overflow-hidden">
          {salesReport.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title={bi('Belum Ada Data Laporan Penjualan Paket', 'No Package Sales Data Yet')}
                description={bi(
                  'Laporan penjualan agregat muncul secara nyata setelah terdapat pembelian paket reseller.',
                  'Aggregated real package revenue and HPP reports appear once orders are recorded.'
                )}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#28643B] text-[#FFFFFF]">
                  <tr>
                    <th className="px-4 py-3 font-semibold uppercase">{bi('Paket', 'Package')}</th>
                    <th className="px-4 py-3 text-right font-semibold uppercase">{bi('Total Order', 'Orders')}</th>
                    <th className="px-4 py-3 text-right font-semibold uppercase">PAID</th>
                    <th className="px-4 py-3 text-right font-semibold uppercase">{bi('Pending', 'Pending')}</th>
                    <th className="px-4 py-3 text-right font-semibold uppercase">{bi('Diterima', 'Received')}</th>
                    <th className="px-4 py-3 text-right font-semibold uppercase">{bi('Omzet Terverifikasi', 'Verified Revenue')}</th>
                    <th className="px-4 py-3 text-right font-semibold uppercase">{bi('Total HPP Snapshot', 'Total HPP')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF] tabular-nums">
                  {salesReport.map((row) => (
                    <tr key={row.packageId} className="hover:bg-[#FAFFF4]">
                      <td className="px-4 py-3 font-semibold text-[#17211B]">{row.packageName}</td>
                      <td className="px-4 py-3 text-right">{row.totalOrders}</td>
                      <td className="px-4 py-3 text-right font-bold text-[#28643B]">{row.paidOrders}</td>
                      <td className="px-4 py-3 text-right">{row.pendingOrders}</td>
                      <td className="px-4 py-3 text-right">{row.receivedOrders}</td>
                      <td className="px-4 py-3 text-right font-bold text-[#28643B]">
                        {formatCurrencyAmount(row.verifiedRevenue, 'IDR')}
                      </td>
                      <td className="px-4 py-3 text-right text-[#5A695E]">
                        {formatCurrencyAmount(row.hppTotal, 'IDR')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {/* =================================================================== */}
      {/* CREATE / EDIT MODAL DRAWER                                          */}
      {/* =================================================================== */}
      {editing ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={bi('Editor Paket Reseller', 'Reseller Package Editor')}
        >
          <form
            onSubmit={handleSavePackage}
            className="h-full w-full max-w-2xl overflow-y-auto bg-[#FFFFFF] p-5 sm:p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-[#DCE8D0] pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#17211B]">
                  {editing.id
                    ? bi(`Edit Paket: ${editing.name}`, `Edit Package: ${editing.name}`)
                    : bi('Buat Paket Reseller Baru', 'Create New Reseller Package')}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi(
                    'Perubahan harga hanya berlaku untuk transaksi baru; snapshot transaksi lama tetap utuh.',
                    'Price edits apply only to future orders; past order snapshots stay immutable.'
                  )}
                </p>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)}>
                {bi('Tutup', 'Close')}
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div>
                <label className="block font-semibold text-[#17211B]">
                  {bi('Nama Paket *', 'Package Name *')}
                </label>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-3"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#17211B]">
                  {bi('Kode Paket', 'Package Code')}
                </label>
                <input
                  type="text"
                  value={editing.code}
                  onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                  placeholder="RESELLER_STARTER"
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#17211B]">
                  {bi('Deskripsi Paket', 'Package Description')}
                </label>
                <textarea
                  rows={2}
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="mt-1 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] p-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#17211B]">
                  {bi('URL Gambar Paket (Opsional)', 'Image URL (Optional)')}
                </label>
                <input
                  type="text"
                  value={editing.imageUrl}
                  onChange={(e) => setEditing({ ...editing, imageUrl: e.target.value })}
                  placeholder="https://... atau /images/..."
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-3"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#17211B]">
                  {bi('Gudang Sumber Stok *', 'Source Warehouse *')}
                </label>
                <select
                  value={editing.sourceWarehouseId}
                  onChange={(e) => setEditing({ ...editing, sourceWarehouseId: e.target.value })}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.warehouseType})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Physical SKU Composition Builder */}
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <p className="font-display text-sm font-bold text-[#17211B]">
                  {bi('Komposisi Produk Fisik dalam Paket *', 'Physical Product Composition *')}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setEditing({
                      ...editing,
                      items: [
                        ...editing.items,
                        {
                          productId: products[0]?.id ?? '',
                          variantId: null,
                          quantity: 1,
                          unitHppSnapshot: '',
                        },
                      ],
                    })
                  }
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bi('Tambah Produk', 'Add SKU')}</span>
                </Button>
              </div>

              {editing.items.length === 0 ? (
                <p className="text-[#8F5810]">
                  {bi(
                    'Belum ada SKU produk fisik. Paket tanpa komposisi produk fisik & stok gudang tidak boleh diaktifkan.',
                    'No SKU items added yet. Packages without SKU items and stock cannot be activated.'
                  )}
                </p>
              ) : (
                <div className="space-y-2">
                  {editing.items.map((item, idx) => {
                    const productVariantsForItem = variants.filter(
                      (v) => v.productId === item.productId
                    );
                    const vKey = item.variantId || '__BASE__';
                    const liveAvail =
                      stockIndex[`${editing.sourceWarehouseId}::${item.productId}::${vKey}`] ?? 0;
                    return (
                      <div
                        key={idx}
                        className="grid gap-2 sm:grid-cols-12 items-end rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-2.5"
                      >
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-medium text-[#5A695E]">
                            {bi('Produk Fisik', 'Product')}
                          </label>
                          <select
                            value={item.productId}
                            onChange={(e) => {
                              const nextItems = [...editing.items];
                              nextItems[idx] = {
                                ...nextItems[idx],
                                productId: e.target.value,
                                variantId: null,
                              };
                              setEditing({ ...editing, items: nextItems });
                            }}
                            className="mt-0.5 h-8 w-full rounded-[8px] border border-[#DCE8D0] px-2"
                          >
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.sku ?? p.id})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-medium text-[#5A695E]">
                            {bi('Varian', 'Variant')}
                          </label>
                          <select
                            value={item.variantId ?? ''}
                            onChange={(e) => {
                              const nextItems = [...editing.items];
                              nextItems[idx] = {
                                ...nextItems[idx],
                                variantId: e.target.value || null,
                              };
                              setEditing({ ...editing, items: nextItems });
                            }}
                            className="mt-0.5 h-8 w-full rounded-[8px] border border-[#DCE8D0] px-2"
                          >
                            <option value="">{bi('Default / Base', 'Base SKU')}</option>
                            {productVariantsForItem.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.variantName}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-[#5A695E]">
                            Qty ({bi('Stok', 'Avail')}: {liveAvail})
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) => {
                              const q = Math.max(1, Math.floor(Number(e.target.value || 1)));
                              const nextItems = [...editing.items];
                              nextItems[idx] = { ...nextItems[idx], quantity: q };
                              setEditing({ ...editing, items: nextItems });
                            }}
                            className="mt-0.5 h-8 w-full rounded-[8px] border border-[#DCE8D0] px-2 tabular-nums"
                          />
                        </div>

                        <div className="sm:col-span-2 flex justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={bi('Hapus baris SKU', 'Remove SKU row')}
                            onClick={() =>
                              setEditing({
                                ...editing,
                                items: editing.items.filter((_, i) => i !== idx),
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* HPP & Pricing Breakdown */}
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3 text-xs">
              <p className="font-display text-sm font-bold text-[#17211B]">
                {bi('Struktur HPP & Rincian Biaya Paket (IDR)', 'HPP & Itemized Cost Structure (IDR)')}
              </p>
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="block font-semibold text-[#17211B]">
                    {bi('HPP Total Produk *', 'Total HPP *')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editing.hppTotalAmount}
                    onChange={(e) => setEditing({ ...editing, hppTotalAmount: e.target.value })}
                    placeholder="Contoh: 250000"
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[#5A695E]">{bi('Biaya Kemasan', 'Packaging Cost')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.packagingCostAmount}
                    onChange={(e) => setEditing({ ...editing, packagingCostAmount: e.target.value })}
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[#5A695E]">{bi('Biaya Penyiapan', 'Preparation')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.preparationCostAmount}
                    onChange={(e) => setEditing({ ...editing, preparationCostAmount: e.target.value })}
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[#5A695E]">{bi('Biaya Admin Payment', 'Payment Fee')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.paymentFeeAmount}
                    onChange={(e) => setEditing({ ...editing, paymentFeeAmount: e.target.value })}
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[#5A695E]">{bi('Biaya Pengiriman', 'Shipping Cost')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.shippingCostAmount}
                    onChange={(e) => setEditing({ ...editing, shippingCostAmount: e.target.value })}
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[#5A695E]">{bi('Dana Cadangan', 'Reserve Cost')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.reserveCostAmount}
                    onChange={(e) => setEditing({ ...editing, reserveCostAmount: e.target.value })}
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[#5A695E]">{bi('Margin Perusahaan', 'Margin')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.marginAmount}
                    onChange={(e) => setEditing({ ...editing, marginAmount: e.target.value })}
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#28643B]">
                    {bi('Harga Final Paket *', 'Final Package Price *')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editing.packagePriceAmount}
                    onChange={(e) => setEditing({ ...editing, packagePriceAmount: e.target.value })}
                    placeholder=">= Total Modal"
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#28643B] bg-[#FFFFFF] px-2.5 font-bold tabular-nums"
                  />
                </div>
              </div>

              {draftEvaluation?.breakdown ? (
                <div className="rounded-[10px] border border-[#B9DBA0] bg-[#DDF2C5]/60 p-3 grid gap-2 sm:grid-cols-4 text-[11px] tabular-nums">
                  <div>
                    <span className="text-[#5A695E]">{bi('Batas Modal Min:', 'Min Floor:')}</span>
                    <p className="font-bold text-[#17211B]">
                      {formatCurrencyAmount(draftEvaluation.breakdown.baseCostFloorAmount, 'IDR')}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#5A695E]">{bi('Biaya Paket Kemitraan:', 'Pkg Fee:')}</span>
                    <p className="font-bold text-[#28643B]">
                      {formatCurrencyAmount(draftEvaluation.breakdown.packageFeeAmount, 'IDR')}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#5A695E]">{bi('Nilai Produk Fisik:', 'Product Value:')}</span>
                    <p className="font-bold text-[#17211B]">
                      {formatCurrencyAmount(draftEvaluation.breakdown.productValueAmount, 'IDR')}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#5A695E]">{bi('Ongkir + Fee Transaksi:', 'Ship + Pay Fee:')}</span>
                    <p className="font-bold text-[#17211B]">
                      {formatCurrencyAmount(
                        draftEvaluation.breakdown.shippingCostSeparatelyAmount +
                          draftEvaluation.breakdown.otherTransactionFeesAmount,
                        'IDR'
                      )}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Policy & Publish Controls */}
            <div className="grid gap-3 sm:grid-cols-3 text-xs">
              <div>
                <label className="block font-semibold text-[#17211B]">
                  {bi('Maks Pembelian / User', 'Max Purchases / User')}
                </label>
                <input
                  type="number"
                  min={1}
                  value={editing.maxPurchasesPerUser}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      maxPurchasesPerUser: Math.max(1, Number(e.target.value || 1)),
                    })
                  }
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#17211B]">
                  {bi('Ketentuan Pengiriman', 'Shipping Policy')}
                </label>
                <select
                  value={editing.shippingRule}
                  onChange={(e) => setEditing({ ...editing, shippingRule: e.target.value })}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5"
                >
                  <option value="flat_configured">{bi('Ongkir Sesuai Konfigurasi Paket', 'Configured Shipping Cost')}</option>
                  <option value="free_shipping">{bi('Bebas Ongkir Paket', 'Included / Free')}</option>
                  <option value="pickup_hub">{bi('Ambil di DGOINKS Hub', 'Hub Pickup')}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#17211B]">
                  {bi('Masa Berlaku (Hari, Opsional)', 'Validity Days (Optional)')}
                </label>
                <input
                  type="number"
                  min={1}
                  value={editing.validityDays}
                  onChange={(e) => setEditing({ ...editing, validityDays: e.target.value })}
                  placeholder={bi('Kosong = tanpa batas hari', 'Blank = no expiry')}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 tabular-nums"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-semibold text-[#17211B]">
                  {bi('Manfaat & Fasilitas Bisnis (Tanpa Klaim Untung Pasti)', 'Business Facilities & Benefits')}
                </label>
                <textarea
                  rows={2}
                  value={editing.benefitsText}
                  onChange={(e) => setEditing({ ...editing, benefitsText: e.target.value })}
                  className="mt-1 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] p-2.5"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-semibold text-[#17211B]">
                  {bi('Syarat & Ketentuan Pembelian Paket', 'Package Terms & Conditions')}
                </label>
                <textarea
                  rows={2}
                  value={editing.termsText}
                  onChange={(e) => setEditing({ ...editing, termsText: e.target.value })}
                  className="mt-1 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] p-2.5"
                />
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 text-xs">
              <label className="flex items-center gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.isActive}
                  onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })}
                  className="accent-[#28643B]"
                />
                <span className="font-semibold text-[#17211B]">
                  {bi('Paket Aktif', 'Package Active')}
                </span>
              </label>
              <label className="flex items-center gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.isPublished}
                  onChange={(e) => setEditing({ ...editing, isPublished: e.target.checked })}
                  className="accent-[#28643B]"
                />
                <span className="font-semibold text-[#17211B]">
                  {bi('Tampilkan ke Calon Reseller (Publish)', 'Publish to Prospective Resellers')}
                </span>
              </label>
              <label className="flex items-center gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.isMandatory}
                  onChange={(e) => setEditing({ ...editing, isMandatory: e.target.checked })}
                  className="accent-[#28643B]"
                />
                <span>{bi('Paket Wajib Saat Daftar Reseller', 'Mandatory Onboarding Package')}</span>
              </label>
              <label className="flex items-center gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.isRenewable}
                  onChange={(e) => setEditing({ ...editing, isRenewable: e.target.checked })}
                  className="accent-[#28643B]"
                />
                <span>{bi('Dapat Diperbarui / Diperpanjang', 'Renewable Package')}</span>
              </label>
            </div>

            {draftEvaluation && !draftEvaluation.valid ? (
              <div className="rounded-[12px] border border-[#E7CB97] bg-[#FFF8EB] p-3 text-xs text-[#8F5810] space-y-1">
                <p className="font-semibold">{bi('Validasi Paket:', 'Package Validation:')}</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {draftEvaluation.issues.map((iss, i) => (
                    <li key={i}>{iss}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DCE8D0]">
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                {bi('Batal', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" disabled={savingDraft}>
                {savingDraft
                  ? bi('Menyimpan...', 'Saving...')
                  : editing.id
                    ? bi('Simpan Perubahan Paket', 'Save Package Changes')
                    : bi('Simpan Paket Baru', 'Create Package')}
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
