import { Calculator, FolderPlus, Layers, PackagePlus, Save, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { calculateProductHppFromBreakdown, simulateCentralPricing, type RoundingMode } from '../../../shared/centralPricing';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { formatPct, formatRp, type PricingCategoryRow, type PricingProductRow, type PricingWorkspacePayload } from './AdminPricingTypes';

interface CatalogHppProps {
  mode: 'pricing_master' | 'pricing_categories' | 'pricing_hpp' | 'pricing_calculator';
  data: PricingWorkspacePayload;
  isSuperAdmin: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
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
  const [editingProd, setEditingProd] = useState<PricingProductRow | null>(null);
  const [showNewProdForm, setShowNewProdForm] = useState(false);

  // Master Product Form State
  const [prodName, setProdName] = useState('');
  const [prodSlug, setProdSlug] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodBarcode, setProdBarcode] = useState('');
  const [prodCatId, setProdCatId] = useState('');
  const [prodUnit, setProdUnit] = useState('Botol');
  const [prodWeight, setProdWeight] = useState('250 ml');
  const [prodSalesStart, setProdSalesStart] = useState('');
  const [prodShelfLife, setProdShelfLife] = useState('');
  const [prodStorage, setProdStorage] = useState('');
  const [prodPackaging, setProdPackaging] = useState('');
  const [prodShortDesc, setProdShortDesc] = useState('');
  const [prodStatus, setProdStatus] = useState('active');
  const [prodAffEligible, setProdAffEligible] = useState(false);
  const [prodCommBps, setProdCommBps] = useState('');
  const [savingProd, setSavingProd] = useState(false);

  // Category Form State
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSort, setCatSort] = useState('0');
  const [editingCat, setEditingCat] = useState<PricingCategoryRow | null>(null);
  const [savingCat, setSavingCat] = useState(false);

  // HPP Form State
  const [hppProdId, setHppProdId] = useState<string>(data.products[0]?.id ?? '');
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
  const [calcBurden, setCalcBurden] = useState<'company' | 'hub'>('company');
  const [calcMarginTarget, setCalcMarginTarget] = useState(
    String((data.policy.defaultHubMarginTargetBps / 100).toFixed(1))
  );
  const [calcAffPct, setCalcAffPct] = useState(
    String((data.policy.defaultAffiliateCommissionBps / 100).toFixed(1))
  );
  const [calcRounding, setCalcRounding] = useState<RoundingMode>(data.policy.roundingMode);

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
    if (!p?.activeHppProfile) {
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
    setRawMain(String(h.rawMaterialMainCost));
    setRawAux(String(h.rawMaterialAuxCost));
    setPackPrim(String(h.packagingPrimaryCost));
    setPackSec(String(h.packagingSecondaryLabelCost));
    setLabor(String(h.directLaborCost));
    setUtilities(String(h.productionUtilitiesCost));
    setDepreciation(String(h.equipmentDepreciationCost));
    setQc(String(h.qualityControlCost));
    setWaste(String(h.productionWasteCost));
    setOtherProd(String(h.otherProductionCost));
    setBatchUnits(String(h.batchOutputUnits));
    setSellUnits(String(h.sellableUnits));
    setOpsCost(String(h.companyOpsCostPerUnit));
    setHubDistCost(String(h.hubDistributionCostPerUnit));
    setTaxCost(String(h.taxAndTransactionFeePerUnit));
  }, [selectedHppProd?.id, selectedHppProd?.activeHppProfile?.id]);

  const loadProductToEditor = (p: PricingProductRow) => {
    setEditingProd(p);
    setShowNewProdForm(true);
    setProdName(p.name);
    setProdSlug(p.slug);
    setProdSku(p.sku ?? '');
    setProdBarcode(p.barcode ?? '');
    setProdCatId(p.categoryId ?? '');
    setProdUnit(p.unitLabel ?? 'Botol');
    setProdWeight(p.weightVolumeLabel ?? '');
    setProdSalesStart(p.salesStartDate ?? '');
    setProdShelfLife(p.shelfLifeInfo ?? '');
    setProdStorage(p.storageInstructions ?? '');
    setProdPackaging(p.packagingInfo ?? '');
    setProdShortDesc(p.shortDescription ?? '');
    setProdStatus(p.status);
    setProdAffEligible(Boolean(p.affiliateEligible));
    setProdCommBps(p.commissionRateBps != null ? String(p.commissionRateBps) : '');
  };

  const resetProdForm = () => {
    setEditingProd(null);
    setProdName('');
    setProdSlug('');
    setProdSku('');
    setProdBarcode('');
    setProdCatId(data.categories[0]?.id ?? '');
    setProdUnit('Botol');
    setProdWeight('');
    setProdSalesStart('');
    setProdShelfLife('');
    setProdStorage('');
    setProdPackaging('');
    setProdShortDesc('');
    setProdStatus('draft');
    setProdAffEligible(false);
    setProdCommBps('');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProd(true);
    try {
      const url = editingProd
        ? `/api/admin/pricing/products/${encodeURIComponent(editingProd.id)}`
        : '/api/admin/pricing/products';
      const method = editingProd ? 'PATCH' : 'POST';
      const payload: Record<string, unknown> = {
        name: prodName.trim(),
        slug: prodSlug.trim() || prodName.trim(),
        sku: prodSku.trim() || null,
        barcode: prodBarcode.trim() || null,
        categoryId: prodCatId || null,
        unitLabel: prodUnit.trim() || null,
        weightVolumeLabel: prodWeight.trim() || null,
        salesStartDate: prodSalesStart || null,
        shelfLifeInfo: prodShelfLife.trim() || null,
        storageInstructions: prodStorage.trim() || null,
        packagingInfo: prodPackaging.trim() || null,
        shortDescription: prodShortDesc.trim() || null,
        status: prodStatus,
      };
      if (editingProd) {
        payload.affiliateEligible = prodAffEligible;
        payload.commissionRateBps = prodCommBps.trim() ? Number(prodCommBps) : null;
      }
      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal menyimpan master produk.');
        return;
      }
      onFeedback('success', json.message ?? 'Master produk tersimpan.');
      setShowNewProdForm(false);
      resetProdForm();
      await onRefresh();
    } finally {
      setSavingProd(false);
    }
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

  const liveHppPreview = calculateProductHppFromBreakdown({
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

  const handleSubmitHpp = async (applyImmediately: boolean) => {
    if (!hppProdId) return;
    setSavingHpp(true);
    try {
      const res = await apiFetch('/api/admin/pricing/hpp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId: hppProdId,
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
        }),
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

  if (mode === 'pricing_master') {
    const filtered = data.products.filter((p) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        String(p.sku ?? '').toLowerCase().includes(q) ||
        String(p.barcode ?? '').toLowerCase().includes(q) ||
        String(p.categoryName ?? '').toLowerCase().includes(q)
      );
    });

    return (
      <div className="space-y-4">
        <div className="flex flex-col gap-3 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="search"
            aria-label="Cari produk berdasarkan nama, SKU, atau barcode"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama produk, SKU, barcode, atau kategori..."
            className="min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs sm:max-w-sm"
          />
          {canCreate ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => {
                if (showNewProdForm && !editingProd) {
                  setShowNewProdForm(false);
                } else {
                  resetProdForm();
                  setShowNewProdForm(true);
                }
              }}
            >
              <PackagePlus className="h-4 w-4" aria-hidden="true" />
              <span>{showNewProdForm && !editingProd ? 'Tutup Form' : 'Tambah Produk Master'}</span>
            </Button>
          ) : null}
        </div>

        {showNewProdForm ? (
          <form
            onSubmit={handleSaveProduct}
            className="rounded-[16px] border border-[#B9DBA0] bg-[#F8FAF8] p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-3">
              <h3 className="font-display text-base font-bold text-[#171A18]">
                {editingProd ? `Edit Master Produk: ${editingProd.name}` : 'Tambah Master Produk Baru'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowNewProdForm(false);
                  resetProdForm();
                }}
                className="text-xs font-semibold text-[#68716B] hover:text-[#171A18] cursor-pointer"
              >
                Batal
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="mp-name" className="block font-semibold text-[#171A18]">
                  Nama Produk *
                </label>
                <input
                  id="mp-name"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                />
              </div>
              <div>
                <label htmlFor="mp-sku" className="block font-semibold text-[#171A18]">
                  Kode SKU
                </label>
                <input
                  id="mp-sku"
                  value={prodSku}
                  onChange={(e) => setProdSku(e.target.value.toUpperCase())}
                  placeholder="DGO-HERBAL-250"
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-mono"
                />
              </div>
              <div>
                <label htmlFor="mp-barcode" className="block font-semibold text-[#171A18]">
                  Barcode (EAN / QR)
                </label>
                <input
                  id="mp-barcode"
                  value={prodBarcode}
                  onChange={(e) => setProdBarcode(e.target.value)}
                  placeholder="8991234567890"
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-mono"
                />
              </div>
              <div>
                <label htmlFor="mp-cat" className="block font-semibold text-[#171A18]">
                  Kategori Produk
                </label>
                <select
                  id="mp-cat"
                  value={prodCatId}
                  onChange={(e) => setProdCatId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                >
                  <option value="">-- Pilih Kategori --</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mp-unit" className="block font-semibold text-[#171A18]">
                  Satuan & Isi Kemasan
                </label>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <input
                    id="mp-unit"
                    value={prodUnit}
                    onChange={(e) => setProdUnit(e.target.value)}
                    placeholder="Botol"
                    className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                  />
                  <input
                    aria-label="Isi atau ukuran kemasan"
                    value={prodWeight}
                    onChange={(e) => setProdWeight(e.target.value)}
                    placeholder="250 ml"
                    className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="mp-start" className="block font-semibold text-[#171A18]">
                  Tanggal Mulai Dijual
                </label>
                <input
                  id="mp-start"
                  type="date"
                  value={prodSalesStart}
                  onChange={(e) => setProdSalesStart(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                />
              </div>
              <div>
                <label htmlFor="mp-shelf" className="block font-semibold text-[#171A18]">
                  Umur Simpan / Shelf Life
                </label>
                <input
                  id="mp-shelf"
                  value={prodShelfLife}
                  onChange={(e) => setProdShelfLife(e.target.value)}
                  placeholder="12 bulan tersegel"
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                />
              </div>
              <div>
                <label htmlFor="mp-storage" className="block font-semibold text-[#171A18]">
                  Informasi Penyimpanan
                </label>
                <input
                  id="mp-storage"
                  value={prodStorage}
                  onChange={(e) => setProdStorage(e.target.value)}
                  placeholder="Simpan di tempat sejuk & kering"
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                />
              </div>
              <div>
                <label htmlFor="mp-status" className="block font-semibold text-[#171A18]">
                  Status Master
                </label>
                <select
                  id="mp-status"
                  value={prodStatus}
                  onChange={(e) => setProdStatus(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                >
                  <option value="draft">Draft</option>
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                  <option value="archived">Arsip</option>
                </select>
              </div>
              {editingProd ? (
                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-4 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
                  <label className="flex items-center gap-2 font-semibold text-[#171A18] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prodAffEligible}
                      onChange={(e) => setProdAffEligible(e.target.checked)}
                      className="h-4 w-4 accent-[#174B3D]"
                    />
                    <span>Aktifkan Komisi Affiliate (memerlukan HPP & Harga Jual terisi)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <label htmlFor="mp-comm" className="text-[#68716B]">
                      Override Rate (bps, kosongkan = default {data.policy.defaultAffiliateCommissionBps} bps):
                    </label>
                    <input
                      id="mp-comm"
                      type="number"
                      value={prodCommBps}
                      onChange={(e) => setProdCommBps(e.target.value)}
                      placeholder="500"
                      className="min-h-[36px] w-24 rounded-[8px] border border-[#E7EBE8] px-2 font-mono"
                    />
                  </div>
                </div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="submit" variant="primary" size="sm" disabled={savingProd}>
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>{savingProd ? 'Menyimpan...' : editingProd ? 'Simpan Perubahan' : 'Buat Master Produk'}</span>
              </Button>
            </div>
          </form>
        ) : null}

        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">SKU / Barcode</th>
                <th className="px-3.5 py-2.5 font-semibold">Produk & Kemasan</th>
                <th className="px-3.5 py-2.5 font-semibold">Status HPP</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Harga Hub</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Harga Jual Resmi</th>
                <th className="px-3.5 py-2.5 font-semibold">Status & Affiliate</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#68716B]">
                    Tidak ada produk master yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FAF8]">
                    <td className="px-3.5 py-2.5 font-mono">
                      <p className="font-bold text-[#171A18]">{p.sku || '-'}</p>
                      <p className="text-[11px] text-[#68716B]">{p.barcode || 'Tanpa barcode'}</p>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <p className="font-semibold text-[#171A18]">{p.name}</p>
                      <p className="text-[11px] text-[#68716B]">
                        {[p.categoryName || 'Umum', p.unitLabel, p.weightVolumeLabel].filter(Boolean).join(' · ')}
                      </p>
                    </td>
                    <td className="px-3.5 py-2.5">
                      {p.hppStatus === 'BELUM DIISI' ? (
                        <span className="font-bold text-[#9F303F]">BELUM DIISI</span>
                      ) : (
                        <span className="font-mono font-semibold text-[#174B3D]">
                          {formatRp(p.hppUnitAmount)}
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-[#171A18]">
                      {formatRp(p.hubPrice)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#174B3D]">
                      {formatRp(p.retailPrice)}
                    </td>
                    <td className="px-3.5 py-2.5 text-[11px] text-[#68716B]">
                      <span className="font-semibold text-[#171A18]">{p.status.toUpperCase()}</span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {p.affiliateEligible
                          ? `Affiliate ${(Number(p.commissionRateBps ?? data.policy.defaultAffiliateCommissionBps) / 100).toFixed(1)}%`
                          : 'Affiliate Nonaktif'}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      {canUpdate ? (
                        <button
                          type="button"
                          onClick={() => loadProductToEditor(p)}
                          className="rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 py-1.5 font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                        >
                          Edit
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'pricing_categories') {
    return (
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-x-auto">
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
          className="lg:col-span-5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3 text-xs self-start"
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
          <div className="lg:col-span-8 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-5 space-y-4 text-xs">
            <div className="flex flex-col gap-3 border-b border-[#E7EBE8] pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                  <span>Struktur 10 Komponen Biaya Produksi (HPP)</span>
                </h3>
                <p className="mt-0.5 text-[11px] text-[#68716B]">
                  Biaya produksi dihitung per batch lalu dibagi unit layak jual. Biaya non-produksi dicatat terpisah agar tidak terhitung ganda.
                </p>
              </div>
              <select
                aria-label="Pilih produk untuk input HPP"
                value={hppProdId}
                onChange={(e) => setHppProdId(e.target.value)}
                className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-semibold"
              >
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku || '-'} · {p.name} ({p.hppStatus})
                  </option>
                ))}
              </select>
            </div>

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

            <div className="border-t border-[#E7EBE8] pt-3 space-y-2">
              <p className="font-bold text-[#171A18]">
                Biaya Operasional & Distribusi Terpisah per Unit (Di Luar HPP Pabrik)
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
                    Pajak & Biaya Gateway (Rp/unit)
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

            <div className="grid gap-3 border-t border-[#E7EBE8] pt-3 sm:grid-cols-2">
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
                  Catatan / Alasan Perubahan HPP
                </label>
                <input
                  id="hpp-reason"
                  value={hppReason}
                  onChange={(e) => setHppReason(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingHpp || !liveHppPreview.valid || !canUpdate}
                onClick={() => void handleSubmitHpp(false)}
              >
                Ajukan ke Verifikasi Keuangan
              </Button>
              {isSuperAdmin ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={savingHpp || !liveHppPreview.valid}
                  onClick={() => void handleSubmitHpp(true)}
                >
                  Aktifkan HPP Langsung (Super Admin)
                </Button>
              ) : null}
            </div>
          </div>

          {/* Right: Live HPP Calculation Summary + History */}
          <div className="lg:col-span-4 space-y-4 text-xs">
            <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
              <p className="font-display text-sm font-bold text-[#171A18]">Ringkasan HPP Terkalkulasi</p>
              {!liveHppPreview.valid ? (
                <p className="rounded-[10px] border border-[#F4CCD1] bg-[#FCEEEF] p-3 text-[#9F303F]">
                  {liveHppPreview.error}
                </p>
              ) : (
                <div className="space-y-2 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-[#68716B]">Total Biaya Produksi Batch</span>
                    <span className="font-mono font-semibold text-[#171A18]">
                      {formatRp(liveHppPreview.totalProductionCost)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#68716B]">Yield Layak Jual</span>
                    <span className="font-mono font-semibold text-[#171A18]">
                      {liveHppPreview.sellableUnits}/{liveHppPreview.batchOutputUnits} ({liveHppPreview.wasteAdjustedYieldRatePct}%)
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#E7EBE8] pt-2">
                    <span className="font-bold text-[#171A18]">HPP Produksi per Unit</span>
                    <span className="font-mono text-base font-bold text-[#174B3D]">
                      {formatRp(liveHppPreview.unitHppAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#68716B]">Biaya Non-HPP Terpisah/Unit</span>
                    <span className="font-mono text-[#68716B]">
                      {formatRp(liveHppPreview.separatedNonHppCostPerUnit)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#E7EBE8] pt-2">
                    <span className="font-semibold text-[#171A18]">Total Beban Ekonomi/Unit</span>
                    <span className="font-mono font-bold text-[#171A18]">
                      {formatRp(liveHppPreview.totalEconomicCostPerUnit)}
                    </span>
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
                        <span className="text-[11px] font-semibold text-[#68716B]">{h.status.toUpperCase()}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#68716B]">
                        {h.effectiveFrom.slice(0, 10)} · {h.sellableUnits}/{h.batchOutputUnits} unit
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
      <div className="lg:col-span-6 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-3">
          <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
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
              onChange={(e) => setCalcBurden(e.target.value === 'hub' ? 'hub' : 'company')}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            >
              <option value="company">PT AINK JAYA SEJAHTERA</option>
              <option value="hub">DGOINKS HUB</option>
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
      <div className="lg:col-span-6 space-y-4">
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
      </div>
    </div>
  );
}
