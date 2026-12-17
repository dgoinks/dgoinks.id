import {
  AlertTriangle,
  Calculator,
  Edit3,
  Eye,
  FolderPlus,
  Layers,
  Package,
  PackagePlus,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  calculateProcurementOrUmkmHpp,
  calculateProductHppFromBreakdown,
  formatHppCompletenessLabel,
  formatPricingEligibilityLabel,
  formatProductSourceTypeLabel,
  simulateCentralPricing,
  type HppCompletenessStatus,
  type MultiScenarioPricingRow,
  type ProductSourceType,
  type PromoBurdenBearer,
  type RoundingMode,
} from '../../../shared/centralPricing';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { formatPct, formatRp, type PricingCategoryRow, type PricingProductRow, type PricingWorkspacePayload } from './AdminPricingTypes';
import { ProductDetailSheet } from './ProductDetailSheet';
import { ProductWizardModal } from './ProductWizardModal';

interface CatalogHppProps {
  mode: 'pricing_master' | 'pricing_categories' | 'pricing_hpp' | 'pricing_calculator';
  data: PricingWorkspacePayload;
  isSuperAdmin: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

function ProductCardThumb({ imageUrl, name }: { imageUrl: string | null | undefined; name: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [imageUrl]);
  return (
    <div className="h-16 w-16 shrink-0 rounded-[14px] border border-[#E7EBE8] bg-[#EAF6E5] overflow-hidden flex items-center justify-center">
      {imageUrl && !failed ? (
        <img
          src={imageUrl}
          alt={name}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <Package className="h-7 w-7 text-[#174B3D]/65" aria-hidden="true" />
      )}
    </div>
  );
}

export function AdminPricingCatalogHppPanels({
  mode,
  data,
  isSuperAdmin,
  canCreate,
  canUpdate,
  onRefresh,
  onFeedback,
}: CatalogHppProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | ProductSourceType>('all');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardEditingProd, setWizardEditingProd] = useState<PricingProductRow | null>(null);
  const [detailProd, setDetailProd] = useState<PricingProductRow | null>(null);

  // Category Form State
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSort, setCatSort] = useState('0');
  const [editingCat, setEditingCat] = useState<PricingCategoryRow | null>(null);
  const [savingCat, setSavingCat] = useState(false);

  // HPP Form State (Source-Aware: SELF_PRODUCED | SUPPLIER_PURCHASED | UMKM_LOCAL)
  const [hppProdId, setHppProdId] = useState<string>(data.products[0]?.id ?? '');
  const [hppSourceType, setHppSourceType] = useState<ProductSourceType>('SELF_PRODUCED');
  const [hppSupplierId, setHppSupplierId] = useState('');
  const [hppSupplierName, setHppSupplierName] = useState('');
  const [hppPurchasePrice, setHppPurchasePrice] = useState('');
  const [hppPurchaseUnit, setHppPurchaseUnit] = useState('Botol');
  const [hppUnitsPerPack, setHppUnitsPerPack] = useState('1');
  const [hppPurchaseQty, setHppPurchaseQty] = useState('1');
  const [hppPurchaseDiscount, setHppPurchaseDiscount] = useState('0');
  const [hppFreightCost, setHppFreightCost] = useState('');
  const [hppRepackCost, setHppRepackCost] = useState('');
  const [hppHandlingCost, setHppHandlingCost] = useState('');
  const [hppOtherDirectCost, setHppOtherDirectCost] = useState('');
  const [hppPurchaseDate, setHppPurchaseDate] = useState('');
  const [hppProofUrl, setHppProofUrl] = useState('');
  const [hppAgreementNotes, setHppAgreementNotes] = useState('');
  const [hppCompleteness, setHppCompleteness] = useState<HppCompletenessStatus>('VERIFIED');

  const [rawMain, setRawMain] = useState('0');
  const [rawAux, setRawAux] = useState('0');
  const [packPrim, setPackPrim] = useState('0');
  const [packSec, setPackSec] = useState('0');
  const [labor, setLabor] = useState('0');
  const [utilities, setUtilities] = useState('0');
  const [depreciation, setDepreciation] = useState('0');
  const [qc, setQc] = useState('0');
  const [waste, setWaste] = useState('0');
  const [otherProd, setOtherProd] = useState('0');
  const [batchUnits, setBatchUnits] = useState('100');
  const [sellUnits, setSellUnits] = useState('98');
  const [opsCost, setOpsCost] = useState('0');
  const [hubDistCost, setHubDistCost] = useState('0');
  const [taxCost, setTaxCost] = useState('0');
  const [hppReason, setHppReason] = useState('Pembaruan struktur HPP & biaya produk resmi');
  const [hppEffective, setHppEffective] = useState(() => new Date().toISOString().slice(0, 16));
  const [savingHpp, setSavingHpp] = useState(false);

  // Calculator State
  const [calcProdId, setCalcProdId] = useState<string>(data.products[0]?.id ?? '');
  const [calcHpp, setCalcHpp] = useState('45000');
  const [calcRetail, setCalcRetail] = useState('100000');
  const [calcHub, setCalcHub] = useState('80000');
  const [calcOps, setCalcOps] = useState('2000');
  const [calcHubDist, setCalcHubDist] = useState('1500');
  const [calcTax, setCalcTax] = useState('1000');
  const [calcPromo, setCalcPromo] = useState('0');
  const [calcBurden, setCalcBurden] = useState<PromoBurdenBearer>('company');
  const [calcMarginTarget, setCalcMarginTarget] = useState(
    String((data.policy.defaultHubMarginTargetBps / 100).toFixed(1))
  );
  const [calcAffPct, setCalcAffPct] = useState(
    String((data.policy.defaultAffiliateCommissionBps / 100).toFixed(1))
  );
  const [calcRounding, setCalcRounding] = useState<RoundingMode>(data.policy.roundingMode);
  const [multiScenarioRows, setMultiScenarioRows] = useState<MultiScenarioPricingRow[]>([]);
  const [runningMultiScenario, setRunningMultiScenario] = useState(false);

  useEffect(() => {
    if (!hppProdId && data.products.length > 0) {
      setHppProdId(data.products[0].id);
    }
    if (!calcProdId && data.products.length > 0) {
      setCalcProdId(data.products[0].id);
    }
  }, [data.products, hppProdId, calcProdId]);

  const selectedHppProd = data.products.find((p) => p.id === hppProdId) ?? null;

  useEffect(() => {
    const p = selectedHppProd;
    if (!p) return;
    setHppSourceType(p.sourceType ?? 'SELF_PRODUCED');
    setHppSupplierId(p.supplierId ?? '');
    setHppSupplierName(p.supplierOrUmkmName ?? '');
    setHppCompleteness(
      p.hppCompletenessStatus === 'BELUM_DIISI'
        ? p.sourceType === 'UMKM_LOCAL'
          ? 'PROVISIONAL'
          : 'VERIFIED'
        : p.hppCompletenessStatus
    );

    if (!p.activeHppProfile) {
      setHppPurchasePrice('');
      setHppPurchaseUnit(p.unitLabel || 'Unit');
      setHppUnitsPerPack('1');
      setHppPurchaseQty('1');
      setHppPurchaseDiscount('0');
      setHppFreightCost('');
      setHppRepackCost('');
      setHppHandlingCost('');
      setHppOtherDirectCost('');
      setHppPurchaseDate('');
      setHppProofUrl('');
      setHppAgreementNotes('');
      setRawMain('0');
      setRawAux('0');
      setPackPrim('0');
      setPackSec('0');
      setLabor('0');
      setUtilities('0');
      setDepreciation('0');
      setQc('0');
      setWaste('0');
      setOtherProd('0');
      setBatchUnits('100');
      setSellUnits('98');
      setOpsCost('0');
      setHubDistCost('0');
      setTaxCost('0');
      return;
    }
    const h = p.activeHppProfile;
    setHppSourceType(h.sourceType ?? p.sourceType ?? 'SELF_PRODUCED');
    setHppSupplierId(h.supplierId ?? p.supplierId ?? '');
    setHppSupplierName(h.supplierOrUmkmName ?? p.supplierOrUmkmName ?? '');
    setHppPurchasePrice(h.purchasePricePerUnit != null ? String(h.purchasePricePerUnit) : '');
    setHppPurchaseUnit(h.purchaseUnitLabel ?? p.unitLabel ?? 'Unit');
    setHppUnitsPerPack(String(h.unitsPerPurchasePack ?? 1));
    setHppPurchaseQty(String(h.purchaseQty ?? 1));
    setHppPurchaseDiscount(String(h.purchaseDiscountAmount ?? 0));
    setHppFreightCost(h.freightCost != null ? String(h.freightCost) : '');
    setHppRepackCost(h.repackagingCost != null ? String(h.repackagingCost) : '');
    setHppHandlingCost(h.handlingCost != null ? String(h.handlingCost) : '');
    setHppOtherDirectCost(h.otherDirectCost != null ? String(h.otherDirectCost) : '');
    setHppPurchaseDate(h.purchaseDate ?? '');
    setHppProofUrl(h.proofUrl ?? '');
    setHppAgreementNotes(h.agreementNotes ?? '');

    setRawMain(String(h.rawMaterialMainCost ?? 0));
    setRawAux(String(h.rawMaterialAuxCost ?? 0));
    setPackPrim(String(h.packagingPrimaryCost ?? 0));
    setPackSec(String(h.packagingSecondaryLabelCost ?? 0));
    setLabor(String(h.directLaborCost ?? 0));
    setUtilities(String(h.productionUtilitiesCost ?? 0));
    setDepreciation(String(h.equipmentDepreciationCost ?? 0));
    setQc(String(h.qualityControlCost ?? 0));
    setWaste(String(h.productionWasteCost ?? 0));
    setOtherProd(String(h.otherProductionCost ?? 0));
    setBatchUnits(String(h.batchOutputUnits ?? 1));
    setSellUnits(String(h.sellableUnits ?? 1));
    setOpsCost(String(h.companyOpsCostPerUnit ?? 0));
    setHubDistCost(String(h.hubDistributionCostPerUnit ?? 0));
    setTaxCost(String(h.taxAndTransactionFeePerUnit ?? 0));
  }, [selectedHppProd?.id, selectedHppProd?.activeHppProfile?.id]);

  const openCreateWizard = () => {
    setWizardEditingProd(null);
    setWizardOpen(true);
  };

  const openEditWizard = (p: PricingProductRow) => {
    setWizardEditingProd(p);
    setWizardOpen(true);
  };

  const handleArchiveProduct = async (p: PricingProductRow) => {
    const res = await apiFetch(`/api/admin/pricing/products/${encodeURIComponent(p.id)}/archive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ reason: 'Diarsipkan dari Daftar Produk' }),
    });
    const json = await res.json();
    if (!res.ok) {
      onFeedback('error', json.message ?? 'Gagal mengarsipkan produk.');
      return;
    }
    onFeedback('success', json.message ?? `Produk "${p.name}" dipindahkan ke arsip.`);
    await onRefresh();
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCat(true);
    try {
      const url = editingCat
        ? `/api/admin/pricing/categories/${encodeURIComponent(editingCat.id)}`
        : '/api/admin/pricing/categories';
      const res = await apiFetch(url, {
        method: editingCat ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          name: catName.trim(),
          slug: catSlug.trim() || catName.trim(),
          description: catDesc.trim() || null,
          sortOrder: Number(catSort || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal menyimpan kategori.');
        return;
      }
      onFeedback('success', json.message ?? 'Kategori tersimpan.');
      setEditingCat(null);
      setCatName('');
      setCatSlug('');
      setCatDesc('');
      setCatSort('0');
      await onRefresh();
    } finally {
      setSavingCat(false);
    }
  };

  const handleToggleCategory = async (c: PricingCategoryRow) => {
    const res = await apiFetch(`/api/admin/pricing/categories/${encodeURIComponent(c.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ isActive: !c.isActive }),
    });
    const json = await res.json();
    if (!res.ok) {
      onFeedback('error', json.message ?? 'Gagal mengubah status kategori.');
      return;
    }
    onFeedback('success', json.message ?? 'Status kategori diperbarui.');
    await onRefresh();
  };

  const parseOptNum = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  };

  const liveSelfHppPreview = calculateProductHppFromBreakdown({
    rawMaterialMainCost: Number(rawMain || 0),
    rawMaterialAuxCost: Number(rawAux || 0),
    packagingPrimaryCost: Number(packPrim || 0),
    packagingSecondaryLabelCost: Number(packSec || 0),
    directLaborCost: Number(labor || 0),
    productionUtilitiesCost: Number(utilities || 0),
    equipmentDepreciationCost: Number(depreciation || 0),
    qualityControlCost: Number(qc || 0),
    productionWasteCost: Number(waste || 0),
    otherProductionCost: Number(otherProd || 0),
    batchOutputUnits: Number(batchUnits || 0),
    sellableUnits: Number(sellUnits || 0),
    companyOpsCostPerUnit: Number(opsCost || 0),
    hubDistributionCostPerUnit: Number(hubDistCost || 0),
    taxAndTransactionFeePerUnit: Number(taxCost || 0),
  });

  const liveProcHppPreview = calculateProcurementOrUmkmHpp({
    sourceType:
      hppSourceType === 'UMKM_LOCAL'
        ? 'UMKM_LOCAL'
        : hppSourceType === 'CONSIGNMENT'
          ? 'CONSIGNMENT'
          : 'SUPPLIER_PURCHASED',
    purchasePricePerUnit: Number(hppPurchasePrice || 0),
    purchaseUnitLabel: hppPurchaseUnit || 'Unit',
    unitsPerPurchasePack: Number(hppUnitsPerPack || 1),
    purchaseQty: Number(hppPurchaseQty || 1),
    purchaseDiscountAmount: Number(hppPurchaseDiscount || 0),
    freightCost: parseOptNum(hppFreightCost),
    repackagingCost: parseOptNum(hppRepackCost),
    handlingCost: parseOptNum(hppHandlingCost),
    otherDirectCost: parseOptNum(hppOtherDirectCost),
    companyOpsCostPerUnit: Number(opsCost || 0),
    hubDistributionCostPerUnit: Number(hubDistCost || 0),
    taxAndTransactionFeePerUnit: Number(taxCost || 0),
    requestedCompletenessStatus:
      hppCompleteness === 'VERIFIED' || hppCompleteness === 'NEEDS_UPDATE'
        ? hppCompleteness
        : undefined,
  });

  const liveHppValid =
    hppSourceType === 'SELF_PRODUCED' ? liveSelfHppPreview.valid : liveProcHppPreview.valid;

  const handleSubmitHpp = async (applyImmediately: boolean) => {
    if (!hppProdId) return;
    setSavingHpp(true);
    try {
      const payload =
        hppSourceType === 'SELF_PRODUCED'
          ? {
              productId: hppProdId,
              sourceType: 'SELF_PRODUCED',
              requestedCompletenessStatus: hppCompleteness,
              rawMaterialMainCost: Number(rawMain || 0),
              rawMaterialAuxCost: Number(rawAux || 0),
              packagingPrimaryCost: Number(packPrim || 0),
              packagingSecondaryLabelCost: Number(packSec || 0),
              directLaborCost: Number(labor || 0),
              productionUtilitiesCost: Number(utilities || 0),
              equipmentDepreciationCost: Number(depreciation || 0),
              qualityControlCost: Number(qc || 0),
              productionWasteCost: Number(waste || 0),
              otherProductionCost: Number(otherProd || 0),
              batchOutputUnits: Number(batchUnits || 0),
              sellableUnits: Number(sellUnits || 0),
              companyOpsCostPerUnit: Number(opsCost || 0),
              hubDistributionCostPerUnit: Number(hubDistCost || 0),
              taxAndTransactionFeePerUnit: Number(taxCost || 0),
              effectiveFrom: hppEffective ? new Date(hppEffective).toISOString() : new Date().toISOString(),
              changeReason: hppReason.trim() || 'Pembaruan struktur komponen HPP resmi',
              applyImmediately: applyImmediately && isSuperAdmin,
            }
          : {
              productId: hppProdId,
              sourceType: hppSourceType,
              supplierId: hppSupplierId || null,
              supplierOrUmkmName: hppSupplierName.trim() || null,
              purchasePricePerUnit: Number(hppPurchasePrice || 0),
              purchaseUnitLabel: hppPurchaseUnit.trim() || 'Unit',
              unitsPerPurchasePack: Number(hppUnitsPerPack || 1),
              purchaseQty: Number(hppPurchaseQty || 1),
              purchaseDiscountAmount: Number(hppPurchaseDiscount || 0),
              freightCost: parseOptNum(hppFreightCost),
              repackagingCost: parseOptNum(hppRepackCost),
              handlingCost: parseOptNum(hppHandlingCost),
              otherDirectCost: parseOptNum(hppOtherDirectCost),
              purchaseDate: hppPurchaseDate.trim() || null,
              proofUrl: hppProofUrl.trim() || null,
              agreementNotes: hppAgreementNotes.trim() || null,
              requestedCompletenessStatus: hppCompleteness,
              companyOpsCostPerUnit: Number(opsCost || 0),
              hubDistributionCostPerUnit: Number(hubDistCost || 0),
              taxAndTransactionFeePerUnit: Number(taxCost || 0),
              effectiveFrom: hppEffective ? new Date(hppEffective).toISOString() : new Date().toISOString(),
              changeReason: hppReason.trim() || 'Pembaruan harga modal / HPP produk mitra',
              applyImmediately: applyImmediately && isSuperAdmin,
            };

      const res = await apiFetch('/api/admin/pricing/hpp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal menyimpan HPP.');
        return;
      }
      onFeedback('success', json.message ?? 'HPP berhasil diproses.');
      await onRefresh();
    } finally {
      setSavingHpp(false);
    }
  };

  // Live calculator simulation
  const calcSim = simulateCentralPricing({
    hppUnitAmount: calcHpp.trim() ? Number(calcHpp) : null,
    retailPriceAmount: calcRetail.trim() ? Number(calcRetail) : null,
    hubPriceAmount: calcHub.trim() ? Number(calcHub) : null,
    companyOpsCostPerUnit: Number(calcOps || 0),
    hubDistributionCostPerUnit: Number(calcHubDist || 0),
    taxAndTransactionFeePerUnit: Number(calcTax || 0),
    promoDiscountPerUnit: Number(calcPromo || 0),
    promoBorneBy: calcBurden,
    hubMarginTargetBps: Math.round(Number(calcMarginTarget || 20) * 100),
    affiliateCommissionBps: Math.round(Number(calcAffPct || 5) * 100),
    roundingMode: calcRounding,
    minCentralContributionAmount: data.policy.minCentralContributionAmount,
    affiliateCalculationRule: data.policy.promoAffiliateCalculationRule,
  });

  const handleLoadSkuToCalc = (pid: string) => {
    setCalcProdId(pid);
    const p = data.products.find((x) => x.id === pid);
    if (!p) return;
    setCalcHpp(p.hppUnitAmount != null ? String(p.hppUnitAmount) : '');
    setCalcRetail(p.retailPrice != null ? String(p.retailPrice) : '');
    setCalcHub(p.hubPrice != null ? String(p.hubPrice) : '');
    setCalcOps(String(p.activeHppProfile?.companyOpsCostPerUnit ?? 0));
    setCalcHubDist(String(p.activeHppProfile?.hubDistributionCostPerUnit ?? 0));
    setCalcTax(String(p.activeHppProfile?.taxAndTransactionFeePerUnit ?? 0));
  };

  const handleRunMultiScenario = async () => {
    setRunningMultiScenario(true);
    try {
      const res = await apiFetch('/api/admin/pricing/calculator/multi-scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          hppUnitAmount: calcHpp.trim() ? Number(calcHpp) : 0,
          retailPriceAmount: calcRetail.trim() ? Number(calcRetail) : 0,
          hubPriceAmount: calcHub.trim() ? Number(calcHub) : null,
          companyOpsCostPerUnit: Number(calcOps || 0),
          hubDistributionCostPerUnit: Number(calcHubDist || 0),
          taxAndTransactionFeePerUnit: Number(calcTax || 0),
          promoDiscountPerUnit: Number(calcPromo || 0) > 0 ? Number(calcPromo) : Math.round(Number(calcRetail || 0) * 0.1),
          hubMarginTargetBps: Math.round(Number(calcMarginTarget || 20) * 100),
          affiliateCommissionBps: Math.round(Number(calcAffPct || 5) * 100),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal menjalankan simulasi multi-skenario.');
        return;
      }
      setMultiScenarioRows((json.scenarios ?? []) as MultiScenarioPricingRow[]);
    } finally {
      setRunningMultiScenario(false);
    }
  };

  if (mode === 'pricing_master') {
    const filtered = data.products.filter((p) => {
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) {
        return false;
      }
      if (statusFilter !== 'all' && p.status !== statusFilter) {
        return false;
      }
      if (sourceFilter !== 'all' && p.sourceType !== sourceFilter) {
        return false;
      }
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        String(p.sku ?? '').toLowerCase().includes(q) ||
        String(p.barcode ?? '').toLowerCase().includes(q) ||
        String(p.categoryName ?? '').toLowerCase().includes(q) ||
        String(p.supplierOrUmkmName ?? '').toLowerCase().includes(q)
      );
    });

    const statusBadge = (status: string) => {
      if (status === 'active') {
        return { text: 'Aktif', cls: 'bg-[#EAF6E5] text-[#174B3D] border-[#B9DBA0]' };
      }
      if (status === 'draft') {
        return { text: 'Draf', cls: 'bg-[#FEF7E0] text-[#9A5B00] border-[#F6D58E]' };
      }
      if (status === 'archived') {
        return { text: 'Arsip', cls: 'bg-[#FCEEEF] text-[#9F303F] border-[#F4CCD1]' };
      }
      return { text: 'Nonaktif', cls: 'bg-[#F1F3F2] text-[#68716B] border-[#E7EBE8]' };
    };

    return (
      <div className="space-y-4">
        {/* Toolbar: Search, Filters & Single Add Product CTA (Matches Screen 3) */}
        <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3 shadow-[0_2px_10px_rgba(23,75,61,0.04)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
              <input
                type="search"
                aria-label="Cari produk berdasarkan nama, SKU, atau mitra"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama produk, SKU, barcode, atau UMKM..."
                className="min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            {canCreate ? (
              <Button
                type="button"
                variant="primary"
                size="md"
                className="min-h-[44px] whitespace-nowrap shrink-0"
                onClick={openCreateWizard}
              >
                <PackagePlus className="h-4 w-4" aria-hidden="true" />
                <span>+ Tambah Produk Baru</span>
              </Button>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <select
                aria-label="Filter kategori produk"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-medium text-[#171A18]"
              >
                <option value="all">Semua Kategori</option>
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter sumber produk"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as 'all' | ProductSourceType)}
                className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-medium text-[#171A18]"
              >
                <option value="all">Semua Sumber</option>
                <option value="SELF_PRODUCED">Produksi Sendiri</option>
                <option value="SUPPLIER_PURCHASED">Pemasok</option>
                <option value="UMKM_LOCAL">Mitra UMKM</option>
                <option value="CONSIGNMENT">Konsinyasi</option>
              </select>

              <select
                aria-label="Filter status produk"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="col-span-2 sm:col-span-1 min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-medium text-[#171A18]"
              >
                <option value="all">Semua Status</option>
                <option value="active">Aktif</option>
                <option value="draft">Draf</option>
                <option value="inactive">Nonaktif</option>
                <option value="archived">Arsip</option>
              </select>
            </div>

            <p className="text-xs font-medium text-[#68716B] tabular-nums">
              Total: <strong className="text-[#171A18]">{filtered.length} Produk</strong> (dari{' '}
              {data.products.length})
            </p>
          </div>
        </div>

        {/* Mobile-First Product Cards Grid */}
        {filtered.length === 0 ? (
          <div className="rounded-[18px] border border-dashed border-[#DCE8D0] bg-[#FFFFFF] p-8 text-center space-y-3">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#EAF6E5] text-[#174B3D]">
              <Package className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="font-display text-base font-bold text-[#171A18]">
                Tidak ada produk yang sesuai filter
              </p>
              <p className="mt-1 text-xs text-[#68716B]">
                Coba ubah kata kunci pencarian atau tambahkan produk baru ke satu katalog resmi DGOINKS.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {(search || categoryFilter !== 'all' || statusFilter !== 'all' || sourceFilter !== 'all') ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch('');
                    setCategoryFilter('all');
                    setStatusFilter('all');
                    setSourceFilter('all');
                  }}
                >
                  Atur Ulang Filter
                </Button>
              ) : null}
              {canCreate ? (
                <Button type="button" variant="primary" size="sm" onClick={openCreateWizard}>
                  Tambah Produk Baru
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {filtered.map((p) => {
              const badge = statusBadge(p.status);
              return (
                <article
                  key={p.id}
                  data-testid={`product-card-${p.id}`}
                  className="flex flex-col justify-between rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 shadow-[0_2px_10px_rgba(23,75,61,0.04)] space-y-3.5"
                >
                  <div className="flex items-start gap-3">
                    <ProductCardThumb imageUrl={p.imageUrl} name={p.name} />

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                        >
                          {badge.text}
                        </span>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            p.hppCompletenessStatus === 'VERIFIED'
                              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                              : p.hppCompletenessStatus === 'PROVISIONAL' ||
                                  p.hppCompletenessStatus === 'NEEDS_UPDATE'
                                ? 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                                : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                          }`}
                        >
                          {formatHppCompletenessLabel(p.hppCompletenessStatus)}
                        </span>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            p.eligibility.status === 'LAYAK'
                              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                              : p.eligibility.status === 'PERLU_TINJAUAN'
                                ? 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                                : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                          }`}
                        >
                          {formatPricingEligibilityLabel(p.eligibility.status)}
                        </span>
                      </div>

                      <h3 className="font-display text-sm font-bold text-[#171A18] line-clamp-2 leading-snug">
                        {p.name}
                      </h3>

                      <p className="text-[11px] text-[#68716B] truncate">
                        <span className="font-mono font-semibold text-[#171A18]">
                          {p.sku || 'Tanpa SKU'}
                        </span>
                        {' · '}
                        {formatProductSourceTypeLabel(p.sourceType)}
                        {p.supplierOrUmkmName ? ` (${p.supplierOrUmkmName})` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Key Metrics Grid */}
                  <div className="grid grid-cols-3 gap-2 rounded-[12px] bg-[#F8FAF8] border border-[#E7EBE8] p-2.5 text-[11px] tabular-nums">
                    <div>
                      <p className="text-[#68716B]">Harga Jual</p>
                      <p className="mt-0.5 font-mono font-bold text-[#174B3D] truncate">
                        {p.retailPrice != null ? formatRp(p.retailPrice) : 'Belum diisi'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#68716B]">Harga Hub</p>
                      <p className="mt-0.5 font-mono font-semibold text-[#171A18] truncate">
                        {p.hubPrice != null ? formatRp(p.hubPrice) : 'Belum diisi'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#68716B]">Stok Pusat</p>
                      <p className="mt-0.5 font-mono font-bold text-[#171A18] truncate">
                        {p.availableStock ?? 0} {p.unitLabel || 'unit'}
                      </p>
                    </div>
                  </div>

                  {/* Touch Actions (Screen 3: Detail & Edit) */}
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setDetailProd(p)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-semibold text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                      <span>Detail</span>
                    </button>

                    {canUpdate ? (
                      <button
                        type="button"
                        onClick={() => openEditWizard(p)}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[12px] border border-[#174B3D] bg-[#EAF6E5] px-3 text-xs font-bold text-[#174B3D] hover:bg-[#DCF0D4] cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                    ) : (
                      <span className="inline-flex min-h-[42px] items-center justify-center rounded-[12px] border border-[#E7EBE8] bg-[#F1F3F2] px-3 text-[11px] font-medium text-[#68716B]">
                        Hanya Baca
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <ProductDetailSheet
          product={detailProd}
          canEdit={canUpdate}
          onClose={() => setDetailProd(null)}
          onEdit={(prod) => openEditWizard(prod)}
          onArchive={(prod) => void handleArchiveProduct(prod)}
        />

        <ProductWizardModal
          open={wizardOpen}
          editingProduct={wizardEditingProd}
          data={data}
          isSuperAdmin={isSuperAdmin}
          onClose={() => {
            setWizardOpen(false);
            setWizardEditingProd(null);
          }}
          onSaved={async (msg) => {
            onFeedback('success', msg);
            await onRefresh();
          }}
        />
      </div>
    );
  }

  if (mode === 'pricing_categories') {
    return (
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Urutan</th>
                <th className="px-3.5 py-2.5 font-semibold">Nama & Slug Kategori</th>
                <th className="px-3.5 py-2.5 font-semibold">Status</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EBE8]">
              {data.categories.map((c) => (
                <tr key={c.id} className="hover:bg-[#F8FAF8]">
                  <td className="px-3.5 py-2.5 font-mono tabular-nums">{c.sortOrder}</td>
                  <td className="px-3.5 py-2.5">
                    <p className="font-semibold text-[#171A18]">{c.name}</p>
                    <p className="font-mono text-[11px] text-[#68716B]">
                      {c.slug}
                      {c.description ? ` · ${c.description}` : ''}
                    </p>
                  </td>
                  <td className="px-3.5 py-2.5 font-semibold">
                    <span className={c.isActive ? 'text-[#174B3D]' : 'text-[#9F303F]'}>
                      {c.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 text-right space-x-1.5">
                    {canUpdate ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCat(c);
                            setCatName(c.name);
                            setCatSlug(c.slug);
                            setCatDesc(c.description ?? '');
                            setCatSort(String(c.sortOrder));
                          }}
                          className="rounded-[8px] border border-[#E7EBE8] px-2.5 py-1 font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleCategory(c)}
                          className="rounded-[8px] border border-[#E7EBE8] px-2.5 py-1 font-semibold text-[#68716B] hover:bg-[#F1F3F2] cursor-pointer"
                        >
                          {c.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={handleSaveCategory}
          className="min-w-0 lg:col-span-5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3 text-xs self-start"
        >
          <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-2.5">
            <h3 className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2">
              <FolderPlus className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span>{editingCat ? `Ubah Kategori: ${editingCat.name}` : 'Tambah Kategori Baru'}</span>
            </h3>
            {editingCat ? (
              <button
                type="button"
                onClick={() => {
                  setEditingCat(null);
                  setCatName('');
                  setCatSlug('');
                  setCatDesc('');
                  setCatSort('0');
                }}
                className="text-[11px] font-semibold text-[#68716B] cursor-pointer"
              >
                Reset
              </button>
            ) : null}
          </div>
          <div>
            <label htmlFor="cat-name" className="block font-semibold text-[#171A18]">
              Nama Kategori *
            </label>
            <input
              id="cat-name"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="cat-slug" className="block font-semibold text-[#171A18]">
                Slug URL
              </label>
              <input
                id="cat-slug"
                value={catSlug}
                onChange={(e) => setCatSlug(e.target.value)}
                placeholder="otomatis dari nama"
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
              />
            </div>
            <div>
              <label htmlFor="cat-sort" className="block font-semibold text-[#171A18]">
                Urutan Tampil
              </label>
              <input
                id="cat-sort"
                type="number"
                value={catSort}
                onChange={(e) => setCatSort(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
              />
            </div>
          </div>
          <div>
            <label htmlFor="cat-desc" className="block font-semibold text-[#171A18]">
              Deskripsi Kategori
            </label>
            <textarea
              id="cat-desc"
              rows={2}
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5"
            />
          </div>
          <Button type="submit" variant="primary" size="sm" fullWidth disabled={savingCat || (!canCreate && !editingCat)}>
            {savingCat ? 'Menyimpan...' : editingCat ? 'Simpan Kategori' : 'Tambah Kategori'}
          </Button>
        </form>
      </div>
    );
  }

  if (mode === 'pricing_hpp') {
    const costFields: Array<[string, string, (v: string) => void]> = [
      ['1. Bahan Baku Utama (Rp/batch)', rawMain, setRawMain],
      ['2. Bahan Baku Pendukung (Rp/batch)', rawAux, setRawAux],
      ['3. Kemasan Primer (Rp/batch)', packPrim, setPackPrim],
      ['4. Kemasan Sekunder & Label (Rp/batch)', packSec, setPackSec],
      ['5. Tenaga Kerja Produksi Langsung (Rp/batch)', labor, setLabor],
      ['6. Listrik / Air / Utilitas Produksi (Rp/batch)', utilities, setUtilities],
      ['7. Penyusutan Alat Produksi (Rp/batch)', depreciation, setDepreciation],
      ['8. Pengujian & Quality Control (Rp/batch)', qc, setQc],
      ['9. Susut & Reject Produksi (Rp/batch)', waste, setWaste],
      ['10. Biaya Produksi Langsung Lainnya (Rp/batch)', otherProd, setOtherProd],
    ];

    return (
      <div className="space-y-5">
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-8 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex flex-col gap-3 border-b border-[#E7EBE8] pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
                  <Layers className="h-4 w-4 shrink-0 text-[#174B3D]" aria-hidden="true" />
                  <span className="min-w-0">Kalkulator &amp; Input HPP Menurut Sumber Produk</span>
                </h3>
                <p className="mt-0.5 text-[11px] text-[#68716B]">
                  {hppSourceType === 'UMKM_LOCAL'
                    ? 'Untuk produk UMKM, cukup isi harga modal beli & satuan. Biaya tambahan yang belum diketahui boleh dikosongkan.'
                    : hppSourceType === 'SUPPLIER_PURCHASED'
                      ? 'Catat harga beli pemasok, konversi satuan kemasan ke unit jual, diskon beli, dan ongkos langsung.'
                      : 'Biaya produksi dihitung per batch lalu dibagi unit layak jual.'}
                </p>
              </div>
              <select
                aria-label="Pilih produk untuk input HPP"
                value={hppProdId}
                onChange={(e) => setHppProdId(e.target.value)}
                className="min-h-[42px] w-full max-w-full min-w-0 sm:w-auto sm:max-w-[260px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-semibold"
              >
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku || '-'} · {p.name} ({formatHppCompletenessLabel(p.hppCompletenessStatus)})
                  </option>
                ))}
              </select>
            </div>

            {/* Source Type Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(
                [
                  ['SELF_PRODUCED', 'Produksi Sendiri (10 Komponen)'],
                  ['SUPPLIER_PURCHASED', 'Pembelian Pemasok'],
                  ['UMKM_LOCAL', 'Produk UMKM (Form Ringkas)'],
                  ['CONSIGNMENT', 'Produk Konsinyasi / Titip Jual'],
                ] as const
              ).map(([srcKey, srcLabel]) => (
                <button
                  key={srcKey}
                  type="button"
                  onClick={() => {
                    setHppSourceType(srcKey);
                    if (srcKey === 'UMKM_LOCAL' || srcKey === 'CONSIGNMENT') {
                      setHppCompleteness('PROVISIONAL');
                    }
                  }}
                  className={`min-h-[40px] rounded-[10px] border px-3 text-left font-bold cursor-pointer transition-colors ${
                    hppSourceType === srcKey
                      ? 'border-[#174B3D] bg-[#EAF6E5] text-[#174B3D]'
                      : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]'
                  }`}
                >
                  {srcLabel}
                </button>
              ))}
            </div>

            {hppSourceType === 'SELF_PRODUCED' ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  {costFields.map(([label, value, setter], idx) => (
                    <div key={label}>
                      <label htmlFor={`hpp-c-${idx}`} className="block font-medium text-[#171A18]">
                        {label}
                      </label>
                      <input
                        id={`hpp-c-${idx}`}
                        type="number"
                        min={0}
                        value={value}
                        onChange={(e) => setter(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
                      />
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 border-t border-[#E7EBE8] pt-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="hpp-batch-units" className="block font-semibold text-[#171A18]">
                      Total Output Batch (Unit)
                    </label>
                    <input
                      id="hpp-batch-units"
                      type="number"
                      min={1}
                      value={batchUnits}
                      onChange={(e) => setBatchUnits(e.target.value)}
                      className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="hpp-sell-units" className="block font-semibold text-[#171A18]">
                      Unit Layak Jual (Yield Bersih)
                    </label>
                    <input
                      id="hpp-sell-units"
                      type="number"
                      min={1}
                      value={sellUnits}
                      onChange={(e) => setSellUnits(e.target.value)}
                      className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="hpp-sup-select" className="block font-semibold text-[#171A18]">
                      Pilih dari Data Pemasok / UMKM
                    </label>
                    <select
                      id="hpp-sup-select"
                      value={hppSupplierId}
                      onChange={(e) => {
                        const sid = e.target.value;
                        setHppSupplierId(sid);
                        const found = data.suppliers.find((s) => s.id === sid);
                        if (found) setHppSupplierName(found.name);
                      }}
                      className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                    >
                      <option value="">-- Isi Nama Mitra Manual --</option>
                      {data.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          [{s.partnerKind.toUpperCase()}] {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="hpp-sup-name" className="block font-semibold text-[#171A18]">
                      {hppSourceType === 'UMKM_LOCAL' ? 'Nama Mitra UMKM *' : 'Nama Pemasok *'}
                    </label>
                    <input
                      id="hpp-sup-name"
                      value={hppSupplierName}
                      onChange={(e) => setHppSupplierName(e.target.value)}
                      placeholder={hppSourceType === 'UMKM_LOCAL' ? 'Contoh: UMKM Ibu Sari' : 'Contoh: PT Sumber Herbal'}
                      className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="hpp-modal-price" className="block font-semibold text-[#171A18]">
                      Harga Modal / Beli (Rp) *
                    </label>
                    <input
                      id="hpp-modal-price"
                      type="number"
                      min={0}
                      value={hppPurchasePrice}
                      onChange={(e) => setHppPurchasePrice(e.target.value)}
                      placeholder="Contoh: 50000"
                      className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="hpp-pack-label" className="block font-semibold text-[#171A18]">
                      Satuan Beli
                    </label>
                    <input
                      id="hpp-pack-label"
                      value={hppPurchaseUnit}
                      onChange={(e) => setHppPurchaseUnit(e.target.value)}
                      placeholder="Botol / Karton / Kg"
                      className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                    />
                  </div>
                  <div>
                    <label htmlFor="hpp-pack-conv" className="block font-semibold text-[#171A18]">
                      Isi Unit Jual per Satuan Beli
                    </label>
                    <input
                      id="hpp-pack-conv"
                      type="number"
                      min={1}
                      value={hppUnitsPerPack}
                      onChange={(e) => setHppUnitsPerPack(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="hpp-qty" className="block font-semibold text-[#171A18]">
                      Jumlah Pembelian (Qty)
                    </label>
                    <input
                      id="hpp-qty"
                      type="number"
                      min={1}
                      value={hppPurchaseQty}
                      onChange={(e) => setHppPurchaseQty(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="hpp-disc" className="block font-semibold text-[#171A18]">
                      Diskon Pembelian (Rp Total)
                    </label>
                    <input
                      id="hpp-disc"
                      type="number"
                      min={0}
                      value={hppPurchaseDiscount}
                      onChange={(e) => setHppPurchaseDiscount(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="hpp-pdate" className="block font-semibold text-[#171A18]">
                      Tanggal Beli / Berlaku Modal
                    </label>
                    <input
                      id="hpp-pdate"
                      type="date"
                      value={hppPurchaseDate}
                      onChange={(e) => setHppPurchaseDate(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                    />
                  </div>
                </div>

                <div className="rounded-[14px] border border-[#DCE8D0] bg-[#F8FAF8] p-3.5 space-y-2.5">
                  <p className="font-bold text-[#174B3D]">
                    Biaya Langsung Tambahan (Opsional — Biarkan Kosong jika Belum Tersedia)
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="hpp-freight" className="block text-[#68716B]">
                        Ongkos Angkut / Kirim (Rp Total)
                      </label>
                      <input
                        id="hpp-freight"
                        type="number"
                        min={0}
                        value={hppFreightCost}
                        onChange={(e) => setHppFreightCost(e.target.value)}
                        placeholder="Kosong = Belum tersedia"
                        className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="hpp-repack" className="block text-[#68716B]">
                        Biaya Pengemasan Ulang / Label (Rp Total)
                      </label>
                      <input
                        id="hpp-repack"
                        type="number"
                        min={0}
                        value={hppRepackCost}
                        onChange={(e) => setHppRepackCost(e.target.value)}
                        placeholder="Kosong = Belum tersedia"
                        className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="hpp-handle" className="block text-[#68716B]">
                        Biaya Penanganan / QC Terima (Rp Total)
                      </label>
                      <input
                        id="hpp-handle"
                        type="number"
                        min={0}
                        value={hppHandlingCost}
                        onChange={(e) => setHppHandlingCost(e.target.value)}
                        placeholder="Kosong = Belum tersedia"
                        className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="hpp-otherdir" className="block text-[#68716B]">
                        Biaya Langsung Lainnya (Rp Total)
                      </label>
                      <input
                        id="hpp-otherdir"
                        type="number"
                        min={0}
                        value={hppOtherDirectCost}
                        onChange={(e) => setHppOtherDirectCost(e.target.value)}
                        placeholder="Kosong = Belum tersedia"
                        className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="border-t border-[#E7EBE8] pt-3 space-y-2">
              <p className="font-bold text-[#171A18]">
                Biaya Operasional &amp; Distribusi Terpisah per Unit (Di Luar HPP)
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="hpp-ops" className="block text-[#68716B]">
                    Operasional Pusat (Rp/unit)
                  </label>
                  <input
                    id="hpp-ops"
                    type="number"
                    min={0}
                    value={opsCost}
                    onChange={(e) => setOpsCost(e.target.value)}
                    className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="hpp-dist" className="block text-[#68716B]">
                    Distribusi ke Hub (Rp/unit)
                  </label>
                  <input
                    id="hpp-dist"
                    type="number"
                    min={0}
                    value={hubDistCost}
                    onChange={(e) => setHubDistCost(e.target.value)}
                    className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="hpp-tax" className="block text-[#68716B]">
                    Pajak &amp; Biaya Gateway (Rp/unit)
                  </label>
                  <input
                    id="hpp-tax"
                    type="number"
                    min={0}
                    value={taxCost}
                    onChange={(e) => setTaxCost(e.target.value)}
                    className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-3 border-t border-[#E7EBE8] pt-3 sm:grid-cols-3">
              <div>
                <label htmlFor="hpp-comp-status" className="block font-semibold text-[#171A18]">
                  Status Data HPP
                </label>
                <select
                  id="hpp-comp-status"
                  value={hppCompleteness}
                  onChange={(e) => setHppCompleteness(e.target.value as HppCompletenessStatus)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                >
                  <option value="PROVISIONAL">HPP Sementara</option>
                  <option value="VERIFIED">HPP Terverifikasi</option>
                  <option value="NEEDS_UPDATE">Perlu Pembaruan</option>
                </select>
              </div>
              <div>
                <label htmlFor="hpp-eff" className="block font-semibold text-[#171A18]">
                  Tanggal Berlaku HPP
                </label>
                <input
                  id="hpp-eff"
                  type="datetime-local"
                  value={hppEffective}
                  onChange={(e) => setHppEffective(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                />
              </div>
              <div>
                <label htmlFor="hpp-reason" className="block font-semibold text-[#171A18]">
                  Alasan Perubahan HPP
                </label>
                <input
                  id="hpp-reason"
                  value={hppReason}
                  onChange={(e) => setHppReason(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full sm:w-auto"
                disabled={savingHpp || !liveHppValid || !canUpdate}
                onClick={() => void handleSubmitHpp(false)}
              >
                Ajukan ke Verifikasi Keuangan
              </Button>
              {isSuperAdmin ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="w-full sm:w-auto"
                  disabled={savingHpp || !liveHppValid}
                  onClick={() => void handleSubmitHpp(true)}
                >
                  Aktifkan HPP Langsung (Super Admin)
                </Button>
              ) : null}
            </div>
          </div>

          {/* Right: Live HPP Calculation Summary + History */}
          <div className="min-w-0 lg:col-span-4 space-y-4 text-xs">
            <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
              <p className="font-display text-sm font-bold text-[#171A18]">Ringkasan HPP Terkalkulasi</p>
              {!liveHppValid ? (
                <p className="rounded-[10px] border border-[#F4CCD1] bg-[#FCEEEF] p-3 text-[#9F303F]">
                  {hppSourceType === 'SELF_PRODUCED' ? liveSelfHppPreview.error : liveProcHppPreview.error}
                </p>
              ) : hppSourceType === 'SELF_PRODUCED' ? (
                <div className="space-y-2 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-[#68716B]">Total Biaya Produksi Batch</span>
                    <span className="font-mono font-semibold text-[#171A18]">
                      {formatRp(liveSelfHppPreview.totalProductionCost)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#68716B]">Yield Layak Jual</span>
                    <span className="font-mono font-semibold text-[#171A18]">
                      {liveSelfHppPreview.sellableUnits}/{liveSelfHppPreview.batchOutputUnits} ({liveSelfHppPreview.wasteAdjustedYieldRatePct}%)
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#E7EBE8] pt-2">
                    <span className="font-bold text-[#171A18]">HPP Produksi per Unit</span>
                    <span className="font-mono text-base font-bold text-[#174B3D]">
                      {formatRp(liveSelfHppPreview.unitHppAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#68716B]">Biaya Non-HPP Terpisah/Unit</span>
                    <span className="font-mono text-[#68716B]">
                      {formatRp(liveSelfHppPreview.separatedNonHppCostPerUnit)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#E7EBE8] pt-2">
                    <span className="font-semibold text-[#171A18]">Total Beban Ekonomi/Unit</span>
                    <span className="font-mono font-bold text-[#171A18]">
                      {formatRp(liveSelfHppPreview.totalEconomicCostPerUnit)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-[#68716B]">Harga Modal Bersih/Unit Jual</span>
                    <span className="font-mono font-semibold text-[#171A18]">
                      {formatRp(liveProcHppPreview.netModalPerUnit)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#68716B]">Biaya Langsung Terisi/Unit</span>
                    <span className="font-mono font-semibold text-[#171A18]">
                      {formatRp(liveProcHppPreview.allocatedDirectCostPerUnit)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#E7EBE8] pt-2">
                    <span className="font-bold text-[#171A18]">HPP Dasar per Unit</span>
                    <span className="font-mono text-base font-bold text-[#174B3D]">
                      {formatRp(liveProcHppPreview.unitHppAmount)}
                    </span>
                  </div>
                  <div className="rounded-[10px] border border-[#F6D58E] bg-[#FEF7E0] p-2.5 text-[11px] text-[#9A5B00]">
                    <p className="font-bold">
                      Status: {formatHppCompletenessLabel(liveProcHppPreview.hppCompletenessStatus)}
                    </p>
                    {liveProcHppPreview.unknownCostFields.length > 0 ? (
                      <p className="mt-1">
                        Belum tersedia (belum diisi): {liveProcHppPreview.unknownCostFields.join(', ')}.
                      </p>
                    ) : (
                      <p className="mt-1">Seluruh komponen biaya langsung terisi lengkap.</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5">
              <p className="font-display text-sm font-bold text-[#171A18]">Riwayat HPP SKU Ini</p>
              {!selectedHppProd || selectedHppProd.hppHistory.length === 0 ? (
                <p className="text-[#68716B]">Status saat ini: BELUM DIISI.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {selectedHppProd.hppHistory.map((h) => (
                    <div key={h.id} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[#174B3D]">{formatRp(h.unitHppAmount)}</span>
                        <span className="text-[11px] font-semibold text-[#68716B]">
                          {formatHppCompletenessLabel(h.hppCompletenessStatus)} · {h.status.toUpperCase()}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#68716B]">
                        {h.effectiveFrom.slice(0, 10)} · {formatProductSourceTypeLabel(h.sourceType)}
                      </p>
                      {h.changeReason ? <p className="mt-0.5 text-[11px] text-[#171A18]">{h.changeReason}</p> : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // pricing_calculator
  return (
    <div className="grid gap-5 lg:grid-cols-12 text-xs">
      <div className="min-w-0 lg:col-span-6 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-3">
          <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
            <Calculator className="h-4 w-4 shrink-0 text-[#174B3D]" aria-hidden="true" />
            <span>Simulator Kalkulator Harga & Margin Pusat</span>
          </h3>
        </div>

        <div>
          <label htmlFor="calc-sku" className="block font-semibold text-[#171A18]">
            Muat Parameter dari SKU Aktif (Opsional)
          </label>
          <select
            id="calc-sku"
            value={calcProdId}
            onChange={(e) => handleLoadSkuToCalc(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
          >
            <option value="">-- Simulasi Manual / Pilih Produk --</option>
            {data.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku || '-'} · {p.name} (HPP: {p.hppStatus === 'SET' ? formatRp(p.hppUnitAmount) : 'BELUM DIISI'})
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="calc-hpp" className="block font-semibold text-[#171A18]">
              HPP Pusat (Rp)
            </label>
            <input
              id="calc-hpp"
              type="number"
              value={calcHpp}
              onChange={(e) => setCalcHpp(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="calc-hub" className="block font-semibold text-[#171A18]">
              Harga Hub (Rp)
            </label>
            <input
              id="calc-hub"
              type="number"
              value={calcHub}
              onChange={(e) => setCalcHub(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="calc-retail" className="block font-semibold text-[#171A18]">
              Harga Jual Resmi (Rp)
            </label>
            <input
              id="calc-retail"
              type="number"
              value={calcRetail}
              onChange={(e) => setCalcRetail(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (calcSim.recommendedHubPriceFromRetail != null) {
                setCalcHub(String(calcSim.recommendedHubPriceFromRetail));
              }
            }}
          >
            Hitung Harga Hub 20% dari Retail
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (calcSim.recommendedRetailPriceFromHub != null) {
                setCalcRetail(String(calcSim.recommendedRetailPriceFromHub));
              }
            }}
          >
            Hitung Harga Retail dari Hub 20%
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 border-t border-[#E7EBE8] pt-3">
          <div>
            <label htmlFor="calc-ops" className="block text-[#68716B]">
              Ops Pusat/Unit
            </label>
            <input
              id="calc-ops"
              type="number"
              value={calcOps}
              onChange={(e) => setCalcOps(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
            />
          </div>
          <div>
            <label htmlFor="calc-dist" className="block text-[#68716B]">
              Distribusi Hub/Unit
            </label>
            <input
              id="calc-dist"
              type="number"
              value={calcHubDist}
              onChange={(e) => setCalcHubDist(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
            />
          </div>
          <div>
            <label htmlFor="calc-tax" className="block text-[#68716B]">
              Pajak & Gateway/Unit
            </label>
            <input
              id="calc-tax"
              type="number"
              value={calcTax}
              onChange={(e) => setCalcTax(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 border-t border-[#E7EBE8] pt-3">
          <div>
            <label htmlFor="calc-promo" className="block text-[#68716B]">
              Simulasi Promo (Rp/unit)
            </label>
            <input
              id="calc-promo"
              type="number"
              value={calcPromo}
              onChange={(e) => setCalcPromo(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
            />
          </div>
          <div>
            <label htmlFor="calc-burden" className="block text-[#68716B]">
              Penanggung Promo
            </label>
            <select
              id="calc-burden"
              value={calcBurden}
              onChange={(e) => setCalcBurden(e.target.value as PromoBurdenBearer)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            >
              <option value="company">PT AINK JAYA SEJAHTERA</option>
              <option value="hub">DGOINKS HUB</option>
              <option value="shared">Skema bersama (50/50)</option>
            </select>
          </div>
          <div>
            <label htmlFor="calc-round" className="block text-[#68716B]">
              Pembulatan
            </label>
            <select
              id="calc-round"
              value={calcRounding}
              onChange={(e) => setCalcRounding(e.target.value as RoundingMode)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            >
              <option value="none">Tanpa Pembulatan</option>
              <option value="nearest_100">Rp 100 Terdekat</option>
              <option value="nearest_500">Rp 500 Terdekat</option>
              <option value="nearest_1000">Rp 1.000 Terdekat</option>
            </select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="calc-mtarget" className="block text-[#68716B]">
              Target Margin Hub (%)
            </label>
            <input
              id="calc-mtarget"
              type="number"
              step="0.5"
              value={calcMarginTarget}
              onChange={(e) => setCalcMarginTarget(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
            />
          </div>
          <div>
            <label htmlFor="calc-aff" className="block text-[#68716B]">
              Komisi Affiliate Pusat (%)
            </label>
            <input
              id="calc-aff"
              type="number"
              step="0.5"
              value={calcAffPct}
              onChange={(e) => setCalcAffPct(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
            />
          </div>
        </div>
      </div>

      {/* Right Result Breakdown */}
      <div className="min-w-0 lg:col-span-6 space-y-4">
        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-5 space-y-3 tabular-nums">
          <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-3">
            <h3 className="font-display text-base font-bold text-[#171A18]">Hasil Analisis Ekonomi</h3>
            <span
              className={`font-bold ${
                calcSim.financiallyViable ? 'text-[#174B3D]' : 'text-[#9F303F]'
              }`}
            >
              {calcSim.financiallyViable ? 'LAYAK SECARA FINANSIAL' : 'PERLU PENYESUAIAN'}
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between">
              <span className="text-[#68716B]">Harga Jual Net Pelanggan (Setelah Promo)</span>
              <span className="font-mono font-semibold text-[#171A18]">
                {formatRp(calcSim.effectiveCustomerPriceAfterPromo)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#68716B]">Margin Kotor DGOINKS HUB</span>
              <span
                className={`font-mono font-bold ${
                  calcSim.hubMarginMeetsTarget ? 'text-[#174B3D]' : 'text-[#9F303F]'
                }`}
              >
                {formatRp(calcSim.hubGrossMarginAmount)} ({formatPct(calcSim.hubGrossMarginPct)})
              </span>
            </div>
            <div className="flex justify-between border-t border-[#E7EBE8] pt-2">
              <span className="text-[#68716B]">Laba Kotor Pusat (Harga Hub - HPP)</span>
              <span className="font-mono font-bold text-[#171A18]">
                {formatRp(calcSim.centralGrossProfitAmount)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#68716B]">Komisi Affiliate (Ditanggung Pusat)</span>
              <span className="font-mono text-[#9F303F]">
                -{formatRp(calcSim.affiliateCommissionAmount)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#68716B]">Biaya Ops, Distribusi & Pajak/Unit</span>
              <span className="font-mono text-[#68716B]">
                -{formatRp(calcSim.separatedNonHppCostPerUnit)}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#E7EBE8] pt-2.5 text-sm">
              <span className="font-bold text-[#171A18]">Sisa Kontribusi Bersih Pusat</span>
              <span
                className={`font-mono font-bold ${
                  (calcSim.centralNetContributionAfterAllCosts ?? -1) >=
                  data.policy.minCentralContributionAmount
                    ? 'text-[#174B3D]'
                    : 'text-[#9F303F]'
                }`}
              >
                {formatRp(calcSim.centralNetContributionAfterAllCosts)}
              </span>
            </div>
            {calcSim.recommendedMinimumHubPriceForHppAndCommission != null ? (
              <div className="flex justify-between text-[11px] text-[#68716B] pt-1">
                <span>Batas Minimum Harga Hub (Tutup HPP + Komisi + Ops)</span>
                <span className="font-mono font-semibold text-[#171A18]">
                  {formatRp(calcSim.recommendedMinimumHubPriceForHppAndCommission)}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {calcSim.warnings.length > 0 ? (
          <div className="rounded-[16px] border border-[#E7CFA2] bg-[#FDF4D9] p-4 space-y-2">
            <p className="font-bold text-[#6B4A08] flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Peringatan Kelayakan Finansial</span>
            </p>
            <ul className="space-y-1.5 text-[11px] text-[#6B4A08]">
              {calcSim.warnings.map((w, i) => (
                <li key={`${w.code}-${i}`}>• {w.message}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-display text-sm font-bold text-[#171A18]">
                Simulasi Multi-Skenario (Normal, Affiliate 5%, Promo Pusat/Hub/Bersama)
              </p>
              <p className="text-[11px] text-[#68716B]">
                Memastikan margin DGOINKS HUB 20% dan kontribusi PT AINK tetap positif di semua kondisi.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={runningMultiScenario}
              onClick={() => void handleRunMultiScenario()}
            >
              {runningMultiScenario ? 'Menghitung...' : 'Hitung 5 Skenario'}
            </Button>
          </div>
          {multiScenarioRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] tabular-nums">
                <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">Skenario</th>
                    <th className="px-2.5 py-2 text-right font-semibold">Harga Net</th>
                    <th className="px-2.5 py-2 text-right font-semibold">Margin HUB</th>
                    <th className="px-2.5 py-2 text-right font-semibold">Komisi Aff</th>
                    <th className="px-2.5 py-2 text-right font-semibold">Kontribusi Pusat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EBE8]">
                  {multiScenarioRows.map((row) => (
                    <tr key={row.scenarioKey}>
                      <td className="px-2.5 py-2 font-semibold text-[#171A18]">{row.scenarioLabel}</td>
                      <td className="px-2.5 py-2 text-right font-mono">{formatRp(row.customerPaidPrice)}</td>
                      <td className="px-2.5 py-2 text-right font-mono">
                        {formatRp(row.hubMarginAmount)} ({formatPct(row.hubMarginPct)})
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono">{formatRp(row.affiliateCommissionAmount)}</td>
                      <td
                        className={`px-2.5 py-2 text-right font-mono font-bold ${
                          row.viable ? 'text-[#174B3D]' : 'text-[#9F303F]'
                        }`}
                      >
                        {formatRp(row.centralNetContribution)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
