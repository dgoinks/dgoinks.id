import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  Factory,
  Handshake,
  Package,
  PackagePlus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  evaluatePricingEligibility,
  formatHppCompletenessLabel,
  formatPricingEligibilityLabel,
  formatProductSourceTypeLabel,
  type HppCompletenessStatus,
  type ProductSourceType,
} from '../../../shared/centralPricing';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import {
  formatPct,
  formatRp,
  type PricingProductRow,
  type PricingSupplierRow,
  type PricingWorkspacePayload,
} from './AdminPricingTypes';
import { ProductDetailSheet } from './ProductDetailSheet';
import { ProductWizardModal } from './ProductWizardModal';

interface SourceFeasibilityProps {
  mode: 'pricing_sources' | 'pricing_suppliers' | 'pricing_feasibility';
  data: PricingWorkspacePayload;
  isSuperAdmin: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export function AdminPricingSourceFeasibilityPanels({
  mode,
  data,
  isSuperAdmin,
  canCreate,
  canUpdate,
  onRefresh,
  onFeedback,
}: SourceFeasibilityProps) {
  // Shared modals for pricing_sources
  const [sourceFilter, setSourceFilter] = useState<'ALL' | ProductSourceType>('ALL');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardEditingProd, setWizardEditingProd] = useState<PricingProductRow | null>(null);
  const [wizardInitialSource, setWizardInitialSource] = useState<ProductSourceType>('SELF_PRODUCED');
  const [detailProd, setDetailProd] = useState<PricingProductRow | null>(null);

  // Suppliers & UMKM CRM state
  const [partnerFilter, setPartnerFilter] = useState<'all' | 'umkm' | 'pemasok'>('all');
  const [partnerSearch, setPartnerSearch] = useState('');
  const [editingSupplier, setEditingSupplier] = useState<PricingSupplierRow | null>(null);
  const [supName, setSupName] = useState('');
  const [supKind, setSupKind] = useState<'umkm' | 'pemasok' | 'produsen'>('umkm');
  const [supCode, setSupCode] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCity, setSupCity] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  // Feasibility simulator state
  const [feasProdId, setFeasProdId] = useState<string>(data.products[0]?.id ?? '');
  const [feasHpp, setFeasHpp] = useState('63000');
  const [feasHub, setFeasHub] = useState('80000');
  const [feasRetail, setFeasRetail] = useState('100000');
  const [feasCompleteness, setFeasCompleteness] = useState<HppCompletenessStatus>('VERIFIED');
  const [feasSourceType, setFeasSourceType] = useState<ProductSourceType>('SELF_PRODUCED');
  const [feasPromo, setFeasPromo] = useState('0');
  const [feasBurden, setFeasBurden] = useState<'company' | 'hub'>('company');

  const loadProdToFeas = (pid: string) => {
    setFeasProdId(pid);
    const p = data.products.find((x) => x.id === pid);
    if (!p) return;
    setFeasHpp(p.hppUnitAmount != null ? String(p.hppUnitAmount) : '');
    setFeasHub(p.hubPrice != null ? String(p.hubPrice) : '');
    setFeasRetail(p.retailPrice != null ? String(p.retailPrice) : '');
    setFeasCompleteness(p.hppCompletenessStatus);
    setFeasSourceType(p.sourceType);
  };

  useEffect(() => {
    if (mode === 'pricing_feasibility' && data.products.length > 0 && !feasProdId) {
      loadProdToFeas(data.products[0].id);
    }
  }, [mode, data.products]);

  const feasProductObj = data.products.find((p) => p.id === feasProdId) ?? null;

  const feasResult = useMemo(() => {
    const hppNum = feasHpp.trim() ? Number(feasHpp) : null;
    const retailNum = feasRetail.trim() ? Number(feasRetail) : null;
    const hubNum = feasHub.trim() ? Number(feasHub) : null;
    return evaluatePricingEligibility({
      hppUnitAmount: hppNum,
      hppCompletenessStatus: hppNum && hppNum > 0 ? feasCompleteness : 'BELUM_DIISI',
      sourceType: feasSourceType,
      unknownCostFields: feasProductObj?.unknownCostFields ?? [],
      retailPriceAmount: retailNum,
      hubPriceAmount: hubNum,
      companyOpsCostPerUnit: feasProductObj?.activeHppProfile?.companyOpsCostPerUnit ?? 0,
      hubDistributionCostPerUnit: feasProductObj?.activeHppProfile?.hubDistributionCostPerUnit ?? 0,
      taxAndTransactionFeePerUnit: feasProductObj?.activeHppProfile?.taxAndTransactionFeePerUnit ?? 0,
      promoDiscountPerUnit: Number(feasPromo || 0),
      promoBorneBy: feasBurden,
      hubMarginTargetBps: data.policy.defaultHubMarginTargetBps,
      affiliateCommissionBps:
        feasProductObj?.commissionRateBps ?? data.policy.defaultAffiliateCommissionBps,
      roundingMode: data.policy.roundingMode,
      minCentralContributionAmount: data.policy.minCentralContributionAmount,
      affiliateCalculationRule: data.policy.promoAffiliateCalculationRule,
    });
  }, [
    feasHpp,
    feasHub,
    feasRetail,
    feasCompleteness,
    feasSourceType,
    feasPromo,
    feasBurden,
    feasProductObj,
    data.policy,
  ]);

  const openWizardForSource = (src: ProductSourceType) => {
    setWizardEditingProd(null);
    setWizardInitialSource(src);
    setWizardOpen(true);
  };

  if (mode === 'pricing_sources') {
    const filteredProducts =
      sourceFilter === 'ALL'
        ? data.products
        : data.products.filter((p) => p.sourceType === sourceFilter);

    const sourceCards: Array<{
      id: ProductSourceType;
      title: string;
      subtitle: string;
      count: number;
      icon: typeof Factory;
      ctaLabel: string;
    }> = [
      {
        id: 'SELF_PRODUCED',
        title: 'Produksi Sendiri',
        subtitle: 'HPP 10 komponen produksi per batch dibagi unit layak jual.',
        count: data.marginSummary.selfProducedCount,
        icon: Factory,
        ctaLabel: '+ Produk Produksi',
      },
      {
        id: 'SUPPLIER_PURCHASED',
        title: 'Pembelian Pemasok',
        subtitle: 'Harga beli pemasok, konversi kemasan, ongkos angkut, dan bukti pembelian.',
        count: data.marginSummary.supplierProductsCount,
        icon: Building2,
        ctaLabel: '+ Produk Pemasok',
      },
      {
        id: 'UMKM_LOCAL',
        title: 'Produk UMKM / Mitra Lokal',
        subtitle: 'Form ringkas cukup harga modal UMKM; biaya tambahan opsional.',
        count: data.marginSummary.umkmProductsCount,
        icon: Handshake,
        ctaLabel: '+ Produk UMKM',
      },
      {
        id: 'CONSIGNMENT',
        title: 'Produk Konsinyasi / Titip Jual',
        subtitle: 'Pembagian hasil mitra pemilik barang dan pelunasan saat produk terjual.',
        count: data.marginSummary.consignmentProductsCount ?? 0,
        icon: Package,
        ctaLabel: '+ Produk Konsinyasi',
      },
    ];

    return (
      <div className="space-y-4 text-xs">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {sourceCards.map((sc) => {
            const Icon = sc.icon;
            const active = sourceFilter === sc.id;
            return (
              <div
                key={sc.id}
                className={`rounded-[18px] border p-4 space-y-3 transition-colors ${
                  active
                    ? 'border-[#174B3D] bg-[#EAF6E5]'
                    : 'border-[#E7EBE8] bg-[#FFFFFF]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#174B3D] text-[#FFFFFF]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="font-display text-sm font-bold text-[#171A18]">{sc.title}</p>
                      <p className="font-mono text-xs font-bold text-[#174B3D] tabular-nums">
                        {sc.count} produk
                      </p>
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-[#68716B] leading-relaxed">{sc.subtitle}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSourceFilter(active ? 'ALL' : sc.id)}
                    className="min-h-[38px] flex-1 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-semibold text-[#171A18] hover:bg-[#F8FAF8] cursor-pointer"
                  >
                    {active ? 'Tampilkan Semua' : 'Filter Sumber'}
                  </button>
                  {canCreate ? (
                    <button
                      type="button"
                      onClick={() => openWizardForSource(sc.id)}
                      className="min-h-[38px] rounded-[10px] bg-[#174B3D] px-3 font-bold text-[#FFFFFF] hover:bg-[#123B30] cursor-pointer"
                    >
                      {sc.ctaLabel}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-sm font-bold text-[#171A18]">
              Daftar Produk Menurut Sumber ({filteredProducts.length} produk)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'SELF_PRODUCED', 'SUPPLIER_PURCHASED', 'UMKM_LOCAL', 'CONSIGNMENT'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSourceFilter(key)}
                  className={`min-h-[36px] rounded-full border px-3 text-[11px] font-semibold cursor-pointer ${
                    sourceFilter === key
                      ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                      : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                  }`}
                >
                  {key === 'ALL' ? 'Semua' : formatProductSourceTypeLabel(key)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredProducts.map((p) => (
              <div
                key={p.id}
                className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-[#171A18] truncate">{p.name}</p>
                    <p className="font-mono text-[11px] text-[#68716B]">
                      {p.sku || 'Tanpa SKU'} · {formatProductSourceTypeLabel(p.sourceType)}
                      {p.supplierOrUmkmName ? ` · ${p.supplierOrUmkmName}` : ''}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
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

                <div className="grid grid-cols-3 gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5 tabular-nums">
                  <div>
                    <p className="text-[10px] text-[#68716B]">HPP ({formatHppCompletenessLabel(p.hppCompletenessStatus)})</p>
                    <p className="font-mono font-bold text-[#171A18]">{formatRp(p.hppUnitAmount)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#68716B]">Harga HUB</p>
                    <p className="font-mono font-semibold text-[#171A18]">{formatRp(p.hubPrice)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#68716B]">Harga Resmi</p>
                    <p className="font-mono font-bold text-[#174B3D]">{formatRp(p.retailPrice)}</p>
                  </div>
                </div>

                {p.unknownCostFields.length > 0 ? (
                  <p className="text-[11px] text-[#9A5B00] flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>Biaya belum tersedia: {p.unknownCostFields.join(', ')}</span>
                  </p>
                ) : null}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailProd(p)}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] font-semibold text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                    <span>Detail</span>
                  </button>
                  {canUpdate ? (
                    <button
                      type="button"
                      onClick={() => {
                        setWizardEditingProd(p);
                        setWizardInitialSource(p.sourceType);
                        setWizardOpen(true);
                      }}
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-[#174B3D] bg-[#EAF6E5] font-bold text-[#174B3D] hover:bg-[#DCF0D4] cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>

        <ProductDetailSheet
          product={detailProd}
          canEdit={canUpdate}
          onClose={() => setDetailProd(null)}
          onEdit={(prod) => {
            setWizardEditingProd(prod);
            setWizardInitialSource(prod.sourceType);
            setWizardOpen(true);
          }}
        />

        <ProductWizardModal
          open={wizardOpen}
          editingProduct={wizardEditingProd}
          initialSourceType={wizardInitialSource}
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

  if (mode === 'pricing_suppliers') {
    const resetSupplierForm = () => {
      setEditingSupplier(null);
      setSupName('');
      setSupKind('umkm');
      setSupCode('');
      setSupContact('');
      setSupPhone('');
      setSupCity('');
      setSupAddress('');
      setSupNotes('');
    };

    const handleSaveSupplier = async (e: React.FormEvent) => {
      e.preventDefault();
      setSavingSupplier(true);
      try {
        const url = editingSupplier
          ? `/api/admin/pricing/suppliers/${encodeURIComponent(editingSupplier.id)}`
          : '/api/admin/pricing/suppliers';
        const res = await apiFetch(url, {
          method: editingSupplier ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            name: supName.trim(),
            partnerKind: supKind,
            code: supCode.trim() || undefined,
            contactPerson: supContact.trim() || null,
            phone: supPhone.trim() || null,
            city: supCity.trim() || null,
            address: supAddress.trim() || null,
            notes: supNotes.trim() || null,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          onFeedback('error', json.message ?? 'Gagal menyimpan data pemasok / UMKM.');
          return;
        }
        onFeedback('success', json.message ?? 'Data pemasok / UMKM berhasil disimpan.');
        resetSupplierForm();
        await onRefresh();
      } finally {
        setSavingSupplier(false);
      }
    };

    const filteredSuppliers = data.suppliers.filter((s) => {
      if (partnerFilter !== 'all' && s.partnerKind !== partnerFilter) return false;
      const q = partnerSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        String(s.city ?? '').toLowerCase().includes(q)
      );
    });

    return (
      <div className="grid gap-5 lg:grid-cols-12 text-xs">
        <div className="min-w-0 lg:col-span-7 space-y-3">
          <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {(['all', 'umkm', 'pemasok'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPartnerFilter(k)}
                    className={`min-h-[36px] rounded-full border px-3 font-semibold cursor-pointer ${
                      partnerFilter === k
                        ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                        : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                    }`}
                  >
                    {k === 'all' ? 'Semua Mitra' : k === 'umkm' ? 'Mitra UMKM' : 'Pemasok'}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={partnerSearch}
                onChange={(e) => setPartnerSearch(e.target.value)}
                placeholder="Cari nama, kode, kota..."
                className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 sm:w-56"
              />
            </div>

            {filteredSuppliers.length === 0 ? (
              <p className="py-6 text-center text-[#68716B]">
                Belum ada data pemasok atau mitra UMKM tercatat.
              </p>
            ) : (
              <div className="space-y-2.5">
                {filteredSuppliers.map((s) => {
                  const linkedCount = data.products.filter(
                    (p) => p.supplierId === s.id || p.supplierOrUmkmName === s.name
                  ).length;
                  return (
                    <div
                      key={s.id}
                      className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full border border-[#B9DBA0] bg-[#EAF6E5] px-2 py-0.5 text-[10px] font-bold text-[#174B3D]">
                            {s.partnerKind === 'umkm' ? 'Mitra UMKM' : s.partnerKind === 'produsen' ? 'Produsen' : 'Pemasok'}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-[#68716B]">{s.code}</span>
                          <span className="text-[11px] text-[#68716B]">· {linkedCount} SKU</span>
                        </div>
                        <p className="font-display text-sm font-bold text-[#171A18]">{s.name}</p>
                        <p className="text-[11px] text-[#68716B]">
                          {[s.contactPerson, s.phone, s.city].filter(Boolean).join(' · ') || 'Kontak belum dilengkapi'}
                        </p>
                      </div>
                      {canUpdate ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSupplier(s);
                            setSupName(s.name);
                            setSupKind(
                              s.partnerKind === 'umkm' || s.partnerKind === 'produsen'
                                ? s.partnerKind
                                : 'pemasok'
                            );
                            setSupCode(s.code);
                            setSupContact(s.contactPerson ?? '');
                            setSupPhone(s.phone ?? '');
                            setSupCity(s.city ?? '');
                            setSupAddress(s.address ?? '');
                            setSupNotes(s.notes ?? '');
                          }}
                          className="min-h-[38px] shrink-0 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                        >
                          Edit Mitra
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <form
          onSubmit={handleSaveSupplier}
          className="min-w-0 lg:col-span-5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3 self-start"
        >
          <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-2.5">
            <h3 className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2">
              <Store className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span>{editingSupplier ? `Edit: ${editingSupplier.name}` : 'Tambah Pemasok / Mitra UMKM'}</span>
            </h3>
            {editingSupplier ? (
              <button
                type="button"
                onClick={resetSupplierForm}
                className="text-[11px] font-semibold text-[#68716B] cursor-pointer"
              >
                Batal Edit
              </button>
            ) : null}
          </div>

          <div>
            <label htmlFor="sup-kind" className="block font-semibold text-[#171A18]">
              Jenis Mitra *
            </label>
            <select
              id="sup-kind"
              value={supKind}
              onChange={(e) => setSupKind(e.target.value as 'umkm' | 'pemasok' | 'produsen')}
              className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            >
              <option value="umkm">Mitra UMKM / Produsen Lokal</option>
              <option value="pemasok">Pemasok Produk / Bahan</option>
              <option value="produsen">Mitra Maklon / Produsen</option>
            </select>
          </div>

          <div>
            <label htmlFor="sup-name" className="block font-semibold text-[#171A18]">
              Nama Pemasok / UMKM *
            </label>
            <input
              id="sup-name"
              required
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              placeholder="Contoh: UMKM Sari Rosella Nusantara"
              className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sup-contact" className="block font-semibold text-[#171A18]">
                Nama Penanggung Jawab
              </label>
              <input
                id="sup-contact"
                value={supContact}
                onChange={(e) => setSupContact(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
            <div>
              <label htmlFor="sup-phone" className="block font-semibold text-[#171A18]">
                No. Telepon / WhatsApp
              </label>
              <input
                id="sup-phone"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sup-city" className="block font-semibold text-[#171A18]">
                Kota / Kabupaten
              </label>
              <input
                id="sup-city"
                value={supCity}
                onChange={(e) => setSupCity(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
            <div>
              <label htmlFor="sup-code" className="block font-semibold text-[#171A18]">
                Kode Mitra (Opsional)
              </label>
              <input
                id="sup-code"
                value={supCode}
                onChange={(e) => setSupCode(e.target.value)}
                placeholder="Otomatis"
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sup-notes" className="block font-semibold text-[#171A18]">
              Catatan Kesepakatan Harga / Pengiriman
            </label>
            <textarea
              id="sup-notes"
              rows={2}
              value={supNotes}
              onChange={(e) => setSupNotes(e.target.value)}
              placeholder="Contoh: Harga franco gudang pusat, minimal order 50 botol..."
              className="mt-1 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5"
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            size="sm"
            fullWidth
            disabled={savingSupplier || (!canCreate && !editingSupplier)}
          >
            {savingSupplier ? 'Menyimpan...' : editingSupplier ? 'Simpan Perubahan Mitra' : 'Simpan Data Mitra'}
          </Button>
        </form>
      </div>
    );
  }

  // mode === 'pricing_feasibility'
  return (
    <div className="space-y-4 text-xs">
      <div className="grid gap-3 grid-cols-3 tabular-nums">
        <div className="rounded-[16px] border border-[#B9DBA0] bg-[#EAF6E5] p-3.5">
          <p className="text-[11px] font-semibold text-[#174B3D]">Harga Layak</p>
          <p className="mt-1 font-display text-xl sm:text-2xl font-bold text-[#174B3D]">
            {data.marginSummary.layakCount}
          </p>
        </div>
        <div className="rounded-[16px] border border-[#F6D58E] bg-[#FEF7E0] p-3.5">
          <p className="text-[11px] font-semibold text-[#9A5B00]">Perlu Tinjauan</p>
          <p className="mt-1 font-display text-xl sm:text-2xl font-bold text-[#9A5B00]">
            {data.marginSummary.perluTinjauanCount}
          </p>
        </div>
        <div className="rounded-[16px] border border-[#F4CCD1] bg-[#FCEEEF] p-3.5">
          <p className="text-[11px] font-semibold text-[#9F303F]">Tidak Layak</p>
          <p className="mt-1 font-display text-xl sm:text-2xl font-bold text-[#9F303F]">
            {data.marginSummary.tidakLayakCount}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-5 rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
          <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <span>Parameter Uji Kelayakan 7 Poin</span>
          </h3>

          <div>
            <label htmlFor="feas-sku" className="block font-semibold text-[#171A18]">
              Pilih Produk untuk Diuji
            </label>
            <select
              id="feas-sku"
              value={feasProdId}
              onChange={(e) => loadProdToFeas(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-semibold"
            >
              <option value="">-- Uji Angka Manual --</option>
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku || '-'} · {p.name} ({formatPricingEligibilityLabel(p.eligibility.status)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="feas-src" className="block font-semibold text-[#171A18]">
                Sumber Produk
              </label>
              <select
                id="feas-src"
                value={feasSourceType}
                onChange={(e) => setFeasSourceType(e.target.value as ProductSourceType)}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                <option value="SELF_PRODUCED">Produksi Sendiri</option>
                <option value="SUPPLIER_PURCHASED">Pembelian Pemasok</option>
                <option value="UMKM_LOCAL">Produk UMKM</option>
                <option value="CONSIGNMENT">Konsinyasi / Titip Jual</option>
              </select>
            </div>
            <div>
              <label htmlFor="feas-comp" className="block font-semibold text-[#171A18]">
                Status Kelengkapan HPP
              </label>
              <select
                id="feas-comp"
                value={feasCompleteness}
                onChange={(e) => setFeasCompleteness(e.target.value as HppCompletenessStatus)}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                <option value="VERIFIED">HPP Terverifikasi</option>
                <option value="PROVISIONAL">HPP Sementara</option>
                <option value="NEEDS_UPDATE">Perlu Pembaruan</option>
                <option value="BELUM_DIISI">Belum Diisi</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="feas-hpp" className="block font-semibold text-[#171A18]">
                HPP (Rp)
              </label>
              <input
                id="feas-hpp"
                type="number"
                value={feasHpp}
                onChange={(e) => setFeasHpp(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="feas-hub" className="block font-semibold text-[#171A18]">
                Harga HUB (Rp)
              </label>
              <input
                id="feas-hub"
                type="number"
                value={feasHub}
                onChange={(e) => setFeasHub(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="feas-retail" className="block font-semibold text-[#171A18]">
                Harga Jual (Rp)
              </label>
              <input
                id="feas-retail"
                type="number"
                value={feasRetail}
                onChange={(e) => setFeasRetail(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="feas-promo" className="block font-semibold text-[#171A18]">
                Simulasi Diskon Promo (Rp)
              </label>
              <input
                id="feas-promo"
                type="number"
                min={0}
                value={feasPromo}
                onChange={(e) => setFeasPromo(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="feas-burden" className="block font-semibold text-[#171A18]">
                Penanggung Biaya Diskon
              </label>
              <select
                id="feas-burden"
                value={feasBurden}
                onChange={(e) => setFeasBurden(e.target.value === 'hub' ? 'hub' : 'company')}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                <option value="company">Perusahaan Pusat</option>
                <option value="hub">DGOINKS HUB</option>
              </select>
            </div>
          </div>

          {feasResult.simulation.recommendedHubPriceFromRetail != null ? (
            <button
              type="button"
              onClick={() => setFeasHub(String(feasResult.simulation.recommendedHubPriceFromRetail))}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#174B3D] bg-[#EAF6E5] px-3 font-bold text-[#174B3D] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Set Harga HUB Target 20% ({formatRp(feasResult.simulation.recommendedHubPriceFromRetail)})</span>
            </button>
          ) : null}
        </div>

        <div className="min-w-0 lg:col-span-7 space-y-4">
          {/* Screen 5 Style Ringkasan Harga & Kelayakan Card */}
          <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5 tabular-nums">
            <div
              className={`rounded-[14px] border p-3.5 flex items-center gap-3 ${
                feasResult.status === 'LAYAK'
                  ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                  : feasResult.status === 'PERLU_TINJAUAN'
                    ? 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                    : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
              }`}
            >
              {feasResult.status === 'LAYAK' ? (
                <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
              ) : feasResult.status === 'PERLU_TINJAUAN' ? (
                <AlertTriangle className="h-6 w-6 shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="h-6 w-6 shrink-0" aria-hidden="true" />
              )}
              <div>
                <p className="font-display text-sm sm:text-base font-bold">{feasResult.summaryLabel}</p>
                <p className="text-[11px] opacity-90">
                  Margin HUB: {formatPct(feasResult.hubMarginPct)} ({formatRp(feasResult.hubMarginAmount)})
                </p>
              </div>
            </div>

            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2">
              <p className="font-display text-sm font-bold text-[#171A18]">Kontribusi Perusahaan</p>
              <div className="flex justify-between">
                <span className="text-[#68716B]">Sebelum Komisi (Harga HUB - HPP)</span>
                <span className="font-mono font-bold text-[#171A18]">
                  {formatRp(feasResult.contributionBeforeCommission)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#68716B]">
                  Komisi Affiliate ({(data.policy.defaultAffiliateCommissionBps / 100).toFixed(0)}% Anggaran Pusat)
                </span>
                <span className="font-mono font-semibold text-[#9F303F]">
                  -{formatRp(feasResult.affiliateCommissionAmount)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[#E7EBE8] pt-2 text-sm">
                <span className="font-bold text-[#171A18]">Setelah Komisi</span>
                <span
                  className={`font-mono font-extrabold ${
                    (feasResult.contributionAfterCommission ?? 0) > 0
                      ? 'text-[#174B3D]'
                      : 'text-[#9F303F]'
                  }`}
                >
                  {formatRp(feasResult.contributionAfterCommission)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <p className="font-display text-sm font-bold text-[#171A18]">Hasil 7 Pemeriksaan Kelayakan</p>
              {feasResult.checks.map((chk) => (
                <div
                  key={chk.key}
                  className="rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2.5 flex items-start gap-2.5"
                >
                  {chk.severity === 'ok' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#174B3D]" aria-hidden="true" />
                  ) : chk.severity === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#9A5B00]" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-[#9F303F]" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-[#171A18]">{chk.question}</p>
                    <p className="text-[11px] text-[#68716B] mt-0.5">{chk.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
