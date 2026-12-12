import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ImagePlus,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  PRODUCT_WIZARD_STEPS,
  buildProductCompletenessChecklist,
  computeWizardHppPreview,
  computeWizardPricingRecommendation,
  createEmptyProductWizardState,
  detectProductDuplicates,
  generateUniqueSkuSuggestion,
  slugifyIndonesianProductName,
  validateProductWizardStep,
  type ProductWizardFormState,
  type WizardStepNumber,
} from '../../../shared/productWizard';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { formatPct, formatRp, type PricingProductRow, type PricingWorkspacePayload } from './AdminPricingTypes';

interface ProductWizardModalProps {
  open: boolean;
  editingProduct: PricingProductRow | null;
  data: PricingWorkspacePayload;
  isSuperAdmin: boolean;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

function buildInitialWizardState(
  editingProduct: PricingProductRow | null,
  data: PricingWorkspacePayload
): ProductWizardFormState {
  const defaultCatId = data.categories[0]?.id ?? '';
  const defaultWhId =
    data.warehouses.find((w) => w.id === 'wh-main-central')?.id ??
    data.warehouses[0]?.id ??
    'wh-main-central';

  if (!editingProduct) {
    return createEmptyProductWizardState(defaultCatId, defaultWhId);
  }

  const base = createEmptyProductWizardState(
    editingProduct.categoryId ?? defaultCatId,
    editingProduct.stockByWarehouse?.[0]?.warehouseId ?? defaultWhId
  );

  const extraGallery = (editingProduct.images ?? [])
    .map((im) => im.imageUrl)
    .filter((u) => u && u !== editingProduct.imageUrl);

  const hpp = editingProduct.activeHppProfile;
  return {
    ...base,
    editingProductId: editingProduct.id,
    name: editingProduct.name,
    sku: editingProduct.sku ?? '',
    slug: editingProduct.slug,
    barcode: editingProduct.barcode ?? '',
    categoryId: editingProduct.categoryId ?? defaultCatId,
    unitLabel: editingProduct.unitLabel ?? 'Botol',
    weightVolumeLabel: editingProduct.weightVolumeLabel ?? '',
    status: (editingProduct.status as ProductWizardFormState['status']) || 'draft',
    shortDescription: editingProduct.shortDescription ?? '',
    description: editingProduct.description ?? '',
    salesStartDate: editingProduct.salesStartDate ?? '',
    shelfLifeInfo: editingProduct.shelfLifeInfo ?? '',
    isFeatured: Boolean(editingProduct.isFeatured),

    imageUrl: editingProduct.imageUrl ?? '',
    galleryUrls: extraGallery,
    naturalIngredients: editingProduct.naturalIngredients ?? '',
    nutritionInfo: editingProduct.nutritionInfo ?? '',
    verifiedBenefits: editingProduct.verifiedBenefits ?? '',
    intendedUse: editingProduct.intendedUse ?? '',
    packagingInfo: editingProduct.packagingInfo ?? '',
    storageInstructions:
      editingProduct.storageInstructions ??
      'Simpan di tempat sejuk, kering, dan terhindar dari sinar matahari langsung.',
    originInfo: editingProduct.originInfo ?? 'Indonesia',
    halalReference: editingProduct.halalReference ?? '',

    hppMode: hpp ? 'breakdown' : 'skip',
    rawMaterialMainCost: hpp ? String(hpp.rawMaterialMainCost) : '',
    rawMaterialAuxCost: hpp ? String(hpp.rawMaterialAuxCost) : '0',
    packagingPrimaryCost: hpp ? String(hpp.packagingPrimaryCost) : '0',
    packagingSecondaryLabelCost: hpp ? String(hpp.packagingSecondaryLabelCost) : '0',
    directLaborCost: hpp ? String(hpp.directLaborCost) : '0',
    productionUtilitiesCost: hpp ? String(hpp.productionUtilitiesCost) : '0',
    equipmentDepreciationCost: hpp ? String(hpp.equipmentDepreciationCost) : '0',
    qualityControlCost: hpp ? String(hpp.qualityControlCost) : '0',
    productionWasteCost: hpp ? String(hpp.productionWasteCost) : '0',
    otherProductionCost: hpp ? String(hpp.otherProductionCost) : '0',
    batchOutputUnits: hpp ? String(hpp.batchOutputUnits) : '100',
    sellableUnits: hpp ? String(hpp.sellableUnits) : '98',
    companyOpsCostPerUnit: hpp ? String(hpp.companyOpsCostPerUnit) : '0',
    hubDistributionCostPerUnit: hpp ? String(hpp.hubDistributionCostPerUnit) : '0',
    taxAndTransactionFeePerUnit: hpp ? String(hpp.taxAndTransactionFeePerUnit) : '0',
    hppChangeReason: 'Pembaruan struktur HPP melalui Formulir Produk',

    retailPrice: editingProduct.retailPrice != null ? String(editingProduct.retailPrice) : '',
    memberPrice: editingProduct.memberPrice != null ? String(editingProduct.memberPrice) : '',
    resellerPrice: editingProduct.resellerPrice != null ? String(editingProduct.resellerPrice) : '',
    hubPrice: editingProduct.hubPrice != null ? String(editingProduct.hubPrice) : '',
    affiliateEligible: Boolean(editingProduct.affiliateEligible),
    commissionRateBps:
      editingProduct.commissionRateBps != null ? String(editingProduct.commissionRateBps) : '',

    initialStock: '0',
    reorderThreshold: String(editingProduct.stockByWarehouse?.[0]?.reorderThreshold ?? 10),
    stockNote: 'Penyesuaian stok tambahan dari edit produk',
  };
}

export function ProductWizardModal({
  open,
  editingProduct,
  data,
  isSuperAdmin,
  onClose,
  onSaved,
}: ProductWizardModalProps) {
  const [step, setStep] = useState<WizardStepNumber>(1);
  const [form, setForm] = useState<ProductWizardFormState>(() =>
    buildInitialWizardState(editingProduct, data)
  );
  const [slugTouched, setSlugTouched] = useState(Boolean(editingProduct));
  const [stepErrors, setStepErrors] = useState<string[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [galleryText, setGalleryText] = useState('');
  const [serverDup, setServerDup] = useState<{
    hasBlockingDuplicate: boolean;
    messages: string[];
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<'draft' | 'submit_approval' | 'publish' | null>(null);
  const stepBtnRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (!open) return;
    const btn = stepBtnRefs.current[step];
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    const nextState = buildInitialWizardState(editingProduct, data);
    setForm(nextState);
    setGalleryText(nextState.galleryUrls.join('\n'));
    setSlugTouched(Boolean(editingProduct));
    setStep(1);
    setStepErrors([]);
    setUploadError(null);
    setSubmitError(null);
    setConfirmMode(null);
    setServerDup(null);
  }, [open, editingProduct?.id]);

  // Instant client duplicate check + debounced server duplicate check
  const existingIdentities = useMemo(
    () =>
      data.products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        slug: p.slug,
        barcode: p.barcode,
      })),
    [data.products]
  );

  const clientDup = useMemo(
    () =>
      detectProductDuplicates({
        name: form.name,
        sku: form.sku,
        slug: form.slug,
        barcode: form.barcode,
        editingProductId: form.editingProductId,
        existingProducts: existingIdentities,
      }),
    [form.name, form.sku, form.slug, form.barcode, form.editingProductId, existingIdentities]
  );

  useEffect(() => {
    if (!open) return;
    if (!form.name.trim() && !form.sku.trim()) {
      setServerDup(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (form.name.trim()) params.set('name', form.name.trim());
        if (form.sku.trim()) params.set('sku', form.sku.trim());
        if (form.slug.trim()) params.set('slug', form.slug.trim());
        if (form.barcode.trim()) params.set('barcode', form.barcode.trim());
        if (form.editingProductId) params.set('excludeProductId', form.editingProductId);
        const res = await apiFetch(`/api/admin/pricing/check-duplicate?${params.toString()}`, {
          credentials: 'same-origin',
        });
        if (res.ok) {
          const json = await res.json();
          setServerDup({
            hasBlockingDuplicate: Boolean(json.hasBlockingDuplicate),
            messages: Array.isArray(json.messages) ? json.messages : [],
          });
        }
      } catch {
        // Fallback to instant client check
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [open, form.name, form.sku, form.slug, form.barcode, form.editingProductId]);

  const hppPreview = useMemo(() => computeWizardHppPreview(form), [form]);
  const effectiveHppUnit = hppPreview?.valid
    ? hppPreview.unitHppAmount
    : editingProduct?.hppUnitAmount ?? null;

  const pricingRecommendation = useMemo(
    () =>
      computeWizardPricingRecommendation({
        hppUnitAmount: effectiveHppUnit,
        retailPriceInput: form.retailPrice.trim() ? Number(form.retailPrice) : null,
        hubPriceInput: form.hubPrice.trim() ? Number(form.hubPrice) : null,
        targetHubMarginBps: data.policy.defaultHubMarginTargetBps,
        affiliateCommissionBps: form.commissionRateBps.trim()
          ? Number(form.commissionRateBps)
          : data.policy.defaultAffiliateCommissionBps,
        roundingMode: data.policy.roundingMode,
        companyOpsCostPerUnit: Number(form.companyOpsCostPerUnit || 0),
        hubDistributionCostPerUnit: Number(form.hubDistributionCostPerUnit || 0),
        taxAndTransactionFeePerUnit: Number(form.taxAndTransactionFeePerUnit || 0),
        minCentralContributionAmount: data.policy.minCentralContributionAmount,
      }),
    [
      effectiveHppUnit,
      form.retailPrice,
      form.hubPrice,
      form.commissionRateBps,
      form.companyOpsCostPerUnit,
      form.hubDistributionCostPerUnit,
      form.taxAndTransactionFeePerUnit,
      data.policy,
    ]
  );

  const stepValidation = useMemo(
    () =>
      validateProductWizardStep({
        step,
        state: form,
        existingProducts: existingIdentities,
        existingHppUnitAmount: editingProduct?.hppUnitAmount ?? null,
        policy: data.policy,
      }),
    [step, form, existingIdentities, editingProduct?.hppUnitAmount, data.policy]
  );

  const completenessItems = useMemo(
    () =>
      buildProductCompletenessChecklist({
        state: form,
        existingHppUnitAmount: editingProduct?.hppUnitAmount ?? null,
        existingRetailPrice: editingProduct?.retailPrice ?? null,
        existingHubPrice: editingProduct?.hubPrice ?? null,
      }),
    [form, editingProduct?.hppUnitAmount, editingProduct?.retailPrice, editingProduct?.hubPrice]
  );

  if (!open) return null;

  const updateForm = <K extends keyof ProductWizardFormState>(
    key: K,
    value: ProductWizardFormState[K]
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'name' && !slugTouched) {
        next.slug = slugifyIndonesianProductName(String(value));
      }
      return next;
    });
    setStepErrors([]);
    setSubmitError(null);
  };

  const handleGenerateSku = () => {
    const catName = data.categories.find((c) => c.id === form.categoryId)?.name ?? '';
    const sku = generateUniqueSkuSuggestion(
      form.name,
      catName,
      existingIdentities
        .filter((p) => p.id !== form.editingProductId)
        .map((p) => p.sku)
    );
    updateForm('sku', sku);
  };

  const handleUploadImageFile = async (file: File | null) => {
    if (!file) return;
    setUploadError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setUploadError('Format gambar harus PNG, JPG/JPEG, atau WEBP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Ukuran foto maksimal 5 MB.');
      return;
    }

    setUploadingImg(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
        reader.readAsDataURL(file);
      });

      const res = await apiFetch('/api/operations/uploads/product-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          dataUrl,
          originalFilename: file.name,
          entityId: form.editingProductId ?? form.sku ?? 'new-product',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setUploadError(json.message ?? 'Gagal mengunggah foto produk.');
        return;
      }
      const uploadedUrl = String(json.imageUrl ?? json.secureUrl ?? '').trim();
      if (uploadedUrl) {
        updateForm('imageUrl', uploadedUrl);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleApplyRecommendedPricing = () => {
    const { recommendedHubPrice, recommendedRetailPrice } = pricingRecommendation;
    if (!recommendedHubPrice || !recommendedRetailPrice) return;
    setForm((prev) => ({
      ...prev,
      hubPrice: prev.hubPrice.trim() ? prev.hubPrice : String(recommendedHubPrice),
      retailPrice: String(recommendedRetailPrice),
      memberPrice: prev.memberPrice.trim()
        ? prev.memberPrice
        : String(Math.round(recommendedRetailPrice * 0.95)),
      resellerPrice: prev.resellerPrice.trim()
        ? prev.resellerPrice
        : String(Math.round(recommendedRetailPrice * 0.9)),
    }));
  };

  const handleNextStep = () => {
    const res = validateProductWizardStep({
      step,
      state: form,
      existingProducts: existingIdentities,
      existingHppUnitAmount: editingProduct?.hppUnitAmount ?? null,
      policy: data.policy,
    });
    if (!res.valid) {
      setStepErrors(res.errors);
      return;
    }
    setStepErrors([]);
    setStep((prev) => (prev < 6 ? ((prev + 1) as WizardStepNumber) : 6));
  };

  const handlePrevStep = () => {
    setStepErrors([]);
    setConfirmMode(null);
    setStep((prev) => (prev > 1 ? ((prev - 1) as WizardStepNumber) : 1));
  };

  const executeWizardSubmit = async (mode: 'draft' | 'submit_approval' | 'publish') => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const parsedGallery = galleryText
        .split(/\r?\n|,/)
        .map((s) => s.trim())
        .filter(Boolean);

      const hppEnabled =
        form.hppMode === 'breakdown' && Boolean(hppPreview && hppPreview.valid);

      const res = await apiFetch('/api/admin/pricing/wizard-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          mode,
          editingProductId: form.editingProductId,
          name: form.name.trim(),
          sku: form.sku.trim() || null,
          slug: form.slug.trim() || slugifyIndonesianProductName(form.name),
          barcode: form.barcode.trim() || null,
          categoryId: form.categoryId || null,
          unitLabel: form.unitLabel.trim() || null,
          weightVolumeLabel: form.weightVolumeLabel.trim() || null,
          status: form.status,
          shortDescription: form.shortDescription.trim() || null,
          description: form.description.trim() || null,
          salesStartDate: form.salesStartDate || null,
          shelfLifeInfo: form.shelfLifeInfo.trim() || null,
          isFeatured: form.isFeatured,

          imageUrl: form.imageUrl.trim() || null,
          galleryUrls: parsedGallery,
          naturalIngredients: form.naturalIngredients.trim() || null,
          nutritionInfo: form.nutritionInfo.trim() || null,
          verifiedBenefits: form.verifiedBenefits.trim() || null,
          intendedUse: form.intendedUse.trim() || null,
          packagingInfo: form.packagingInfo.trim() || null,
          storageInstructions: form.storageInstructions.trim() || null,
          originInfo: form.originInfo.trim() || null,
          halalReference: form.halalReference.trim() || null,

          hpp: {
            enabled: hppEnabled,
            rawMaterialMainCost: Number(form.rawMaterialMainCost || 0),
            rawMaterialAuxCost: Number(form.rawMaterialAuxCost || 0),
            packagingPrimaryCost: Number(form.packagingPrimaryCost || 0),
            packagingSecondaryLabelCost: Number(form.packagingSecondaryLabelCost || 0),
            directLaborCost: Number(form.directLaborCost || 0),
            productionUtilitiesCost: Number(form.productionUtilitiesCost || 0),
            equipmentDepreciationCost: Number(form.equipmentDepreciationCost || 0),
            qualityControlCost: Number(form.qualityControlCost || 0),
            productionWasteCost: Number(form.productionWasteCost || 0),
            otherProductionCost: Number(form.otherProductionCost || 0),
            batchOutputUnits: Number(form.batchOutputUnits || 0),
            sellableUnits: Number(form.sellableUnits || 0),
            companyOpsCostPerUnit: Number(form.companyOpsCostPerUnit || 0),
            hubDistributionCostPerUnit: Number(form.hubDistributionCostPerUnit || 0),
            taxAndTransactionFeePerUnit: Number(form.taxAndTransactionFeePerUnit || 0),
            changeReason: form.hppChangeReason.trim() || 'Penetapan HPP produk',
          },

          pricing: {
            retailPrice: form.retailPrice.trim() ? Number(form.retailPrice) : null,
            memberPrice: form.memberPrice.trim() ? Number(form.memberPrice) : null,
            resellerPrice: form.resellerPrice.trim() ? Number(form.resellerPrice) : null,
            hubPrice: form.hubPrice.trim() ? Number(form.hubPrice) : null,
            priceChangeReason:
              form.priceChangeReason.trim() || 'Penetapan harga resmi dari formulir produk',
            affiliateEligible: form.affiliateEligible,
            commissionRateBps: form.commissionRateBps.trim()
              ? Number(form.commissionRateBps)
              : null,
          },

          inventory: {
            warehouseId: form.warehouseId || 'wh-main-central',
            initialStock: Math.max(0, Math.floor(Number(form.initialStock || 0))),
            reorderThreshold: Math.max(0, Math.floor(Number(form.reorderThreshold || 10))),
            stockNote: form.stockNote.trim() || 'Stok awal produk',
          },
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setSubmitError(json.message ?? 'Gagal menyimpan produk. Periksa kembali isian formulir.');
        setConfirmMode(null);
        return;
      }

      setConfirmMode(null);
      await onSaved(json.message ?? 'Produk berhasil disimpan.');
      onClose();
    } catch {
      setSubmitError('Gagal terhubung ke server saat menyimpan produk.');
      setConfirmMode(null);
    } finally {
      setSubmitting(false);
    }
  };

  const activeStepMeta = PRODUCT_WIZARD_STEPS[step - 1];
  const combinedWarnings = [
    ...stepValidation.warnings,
    ...(serverDup?.messages.filter((m) => !stepErrors.includes(m)) ?? []),
  ];
  const publishChecklistReady =
    Boolean(effectiveHppUnit && effectiveHppUnit > 0) &&
    Boolean(form.retailPrice.trim() && Number(form.retailPrice) > 0) &&
    Boolean(form.hubPrice.trim() && Number(form.hubPrice) > 0) &&
    stepValidation.valid;

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[1px] sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={editingProduct ? `Edit Produk ${editingProduct.name}` : 'Tambah Produk Baru'}
    >
      <div className="flex h-full sm:h-auto sm:max-h-[92vh] w-full sm:max-w-3xl flex-col bg-[#FFFFFF] sm:rounded-[22px] sm:border sm:border-[#E7EBE8] shadow-2xl overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3.5 sm:px-6">
          <div className="min-w-0 pr-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#174B3D]">
              Langkah {step} dari 6 · Satu Sumber Data Produk
            </p>
            <h2 className="truncate font-display text-base sm:text-lg font-bold text-[#171A18]">
              {editingProduct ? `Edit Produk: ${editingProduct.name}` : 'Tambah Produk Baru'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup formulir produk"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:bg-[#F1F3F2] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 6-Step Progress Strip */}
        <div className="border-b border-[#E7EBE8] bg-[#FFFFFF]">
          <div className="px-3 py-2.5 sm:px-6 overflow-x-auto scroll-smooth">
            <div className="flex min-w-max items-center gap-1.5 sm:gap-2">
              {PRODUCT_WIZARD_STEPS.map((item) => {
                const isCurrent = item.step === step;
                const isPast = item.step < step;
                return (
                  <button
                    key={item.step}
                    ref={(el) => {
                      stepBtnRefs.current[item.step] = el;
                    }}
                    type="button"
                    onClick={() => {
                      if (item.step <= step || form.name.trim().length >= 2) {
                        setStepErrors([]);
                        setConfirmMode(null);
                        setStep(item.step);
                      }
                    }}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                      isCurrent
                        ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                        : isPast
                          ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                          : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]'
                    }`}
                  >
                    <span
                      className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                        isCurrent
                          ? 'bg-[#FFFFFF]/20 text-[#FFFFFF]'
                          : isPast
                            ? 'bg-[#174B3D] text-[#FFFFFF]'
                            : 'bg-[#E7EBE8] text-[#68716B]'
                      }`}
                    >
                      {isPast ? <Check className="h-2.5 w-2.5" /> : item.step}
                    </span>
                    <span>{item.shortTitle}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="h-1 w-full bg-[#F1F3F2]">
            <div
              className={`h-full bg-[#8FD85B] transition-all duration-300 ${
                (['w-1/6', 'w-2/6', 'w-3/6', 'w-4/6', 'w-5/6', 'w-full'] as const)[step - 1]
              }`}
            />
          </div>
        </div>

        {/* Scrollable Step Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 text-xs">
          <div>
            <h3 className="font-display text-base font-bold text-[#171A18]">
              {activeStepMeta.step}. {activeStepMeta.title}
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">{activeStepMeta.description}</p>
          </div>

          {stepErrors.length > 0 ? (
            <div
              role="alert"
              className="rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] p-3 text-xs text-[#9F303F] space-y-1"
            >
              {stepErrors.map((err) => (
                <p key={err} className="font-semibold">
                  • {err}
                </p>
              ))}
            </div>
          ) : null}

          {submitError ? (
            <div
              role="alert"
              className="rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] p-3 text-xs font-semibold text-[#9F303F]"
            >
              {submitError}
            </div>
          ) : null}

          {/* STEP 1: IDENTITAS PRODUK */}
          {step === 1 ? (
            <div className="space-y-4">
              {(clientDup.messages.length > 0 || (serverDup && serverDup.messages.length > 0)) ? (
                <div
                  className={`rounded-[12px] border p-3 text-xs space-y-1 ${
                    clientDup.hasBlockingDuplicate || serverDup?.hasBlockingDuplicate
                      ? 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                      : 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                  }`}
                >
                  {[...new Set([...clientDup.messages, ...(serverDup?.messages ?? [])])].map((m) => (
                    <p key={m} className="font-semibold flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{m}</span>
                    </p>
                  ))}
                </div>
              ) : null}

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="wiz-name" className="block font-semibold text-[#171A18]">
                    Nama Produk *
                  </label>
                  <input
                    id="wiz-name"
                    required
                    value={form.name}
                    onChange={(e) => updateForm('name', e.target.value)}
                    placeholder="Contoh: DGOINKS Madu Herbal Habbatussauda 250 ml"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="wiz-sku" className="block font-semibold text-[#171A18]">
                      Kode SKU Unik
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateSku}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#174B3D] hover:underline cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      <span>Buat SKU Otomatis</span>
                    </button>
                  </div>
                  <input
                    id="wiz-sku"
                    value={form.sku}
                    onChange={(e) => updateForm('sku', e.target.value.toUpperCase())}
                    placeholder="DGO-MADU-001"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="wiz-barcode" className="block font-semibold text-[#171A18]">
                    Barcode (Opsional)
                  </label>
                  <input
                    id="wiz-barcode"
                    value={form.barcode}
                    onChange={(e) => updateForm('barcode', e.target.value)}
                    placeholder="8991234567890"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="wiz-category" className="block font-semibold text-[#171A18]">
                    Kategori Produk
                  </label>
                  <select
                    id="wiz-category"
                    value={form.categoryId}
                    onChange={(e) => updateForm('categoryId', e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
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
                  <label htmlFor="wiz-unit" className="block font-semibold text-[#171A18]">
                    Satuan &amp; Isi Kemasan
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input
                      id="wiz-unit"
                      value={form.unitLabel}
                      onChange={(e) => updateForm('unitLabel', e.target.value)}
                      placeholder="Botol"
                      className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18]"
                    />
                    <input
                      aria-label="Isi atau ukuran kemasan"
                      value={form.weightVolumeLabel}
                      onChange={(e) => updateForm('weightVolumeLabel', e.target.value)}
                      placeholder="250 ml"
                      className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="wiz-slug" className="block font-semibold text-[#171A18]">
                    Tautan Produk (Slug URL)
                  </label>
                  <input
                    id="wiz-slug"
                    value={form.slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      updateForm('slug', e.target.value);
                    }}
                    placeholder="dgoinks-madu-herbal-250ml"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-xs text-[#171A18]"
                  />
                </div>

                <div>
                  <label htmlFor="wiz-status" className="block font-semibold text-[#171A18]">
                    Status Dasar Produk
                  </label>
                  <select
                    id="wiz-status"
                    value={form.status}
                    onChange={(e) =>
                      updateForm('status', e.target.value as ProductWizardFormState['status'])
                    }
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18]"
                  >
                    <option value="draft">Draf (Belum Tampil Publik)</option>
                    <option value="active">Aktif (Siap Jual setelah Harga &amp; HPP Disetujui)</option>
                    <option value="inactive">Nonaktif</option>
                    <option value="archived">Arsip</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="wiz-start-date" className="block font-semibold text-[#171A18]">
                    Tanggal Mulai Dijual
                  </label>
                  <input
                    id="wiz-start-date"
                    type="date"
                    value={form.salesStartDate}
                    onChange={(e) => updateForm('salesStartDate', e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18]"
                  />
                </div>

                <div>
                  <label htmlFor="wiz-shelf" className="block font-semibold text-[#171A18]">
                    Umur Simpan (Shelf Life)
                  </label>
                  <input
                    id="wiz-shelf"
                    value={form.shelfLifeInfo}
                    onChange={(e) => updateForm('shelfLifeInfo', e.target.value)}
                    placeholder="Contoh: 12 bulan tersegel"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm text-[#171A18]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="wiz-short-desc" className="block font-semibold text-[#171A18]">
                    Deskripsi Singkat Produk
                  </label>
                  <textarea
                    id="wiz-short-desc"
                    rows={2}
                    value={form.shortDescription}
                    onChange={(e) => updateForm('shortDescription', e.target.value)}
                    placeholder="Ringkasan keunggulan produk yang tampil di katalog website & POS Hub..."
                    className="mt-1 w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 text-sm text-[#171A18]"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {/* STEP 2: FOTO DAN INFORMASI */}
          {step === 2 ? (
            <div className="space-y-4">
              <div className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3">
                <p className="font-semibold text-[#171A18]">Foto Utama Produk</p>
                <div className="flex flex-col sm:flex-row gap-3.5 items-start sm:items-center">
                  <div className="h-24 w-24 shrink-0 rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden flex items-center justify-center">
                    {form.imageUrl ? (
                      <img
                        src={form.imageUrl}
                        alt="Pratinjau foto produk"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="h-7 w-7 text-[#68716B]" aria-hidden="true" />
                    )}
                  </div>
                  <div className="flex-1 w-full space-y-2">
                    <label className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[12px] border border-[#174B3D] bg-[#EAF6E5] px-4 text-xs font-bold text-[#174B3D] hover:bg-[#DCF0D4] cursor-pointer">
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      <span>{uploadingImg ? 'Mengunggah foto...' : 'Unggah Foto dari Perangkat'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        disabled={uploadingImg}
                        onChange={(e) => {
                          const f = e.target.files?.[0] ?? null;
                          void handleUploadImageFile(f);
                        }}
                      />
                    </label>
                    <input
                      aria-label="Atau tempel URL foto utama produk"
                      value={form.imageUrl}
                      onChange={(e) => updateForm('imageUrl', e.target.value)}
                      placeholder="Atau tempel URL gambar (/uploads/... atau https://...)"
                      className="min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs text-[#171A18]"
                    />
                    {uploadError ? (
                      <p className="text-[11px] font-semibold text-[#9F303F]">{uploadError}</p>
                    ) : (
                      <p className="text-[11px] text-[#68716B]">Format PNG, JPG, atau WEBP (maks. 5 MB).</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="wiz-ingr" className="block font-semibold text-[#171A18]">
                    Komposisi Bahan Alami
                  </label>
                  <textarea
                    id="wiz-ingr"
                    rows={2}
                    value={form.naturalIngredients}
                    onChange={(e) => updateForm('naturalIngredients', e.target.value)}
                    placeholder="Contoh: Madu hutan murni, ekstrak jahe merah, habbatussauda..."
                    className="mt-1 w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-benefit" className="block font-semibold text-[#171A18]">
                    Manfaat Utama Produk
                  </label>
                  <textarea
                    id="wiz-benefit"
                    rows={2}
                    value={form.verifiedBenefits}
                    onChange={(e) => updateForm('verifiedBenefits', e.target.value)}
                    placeholder="Contoh: Menjaga daya tahan tubuh dan stamina harian secara alami."
                    className="mt-1 w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-use" className="block font-semibold text-[#171A18]">
                    Anjuran Konsumsi / Penggunaan
                  </label>
                  <input
                    id="wiz-use"
                    value={form.intendedUse}
                    onChange={(e) => updateForm('intendedUse', e.target.value)}
                    placeholder="1–2 sendok makan setiap pagi"
                    className="mt-1 min-h-[42px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-nutri" className="block font-semibold text-[#171A18]">
                    Informasi Nilai Gizi
                  </label>
                  <input
                    id="wiz-nutri"
                    value={form.nutritionInfo}
                    onChange={(e) => updateForm('nutritionInfo', e.target.value)}
                    placeholder="Energi 60 kkal per sajian"
                    className="mt-1 min-h-[42px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-pack" className="block font-semibold text-[#171A18]">
                    Informasi Kemasan
                  </label>
                  <input
                    id="wiz-pack"
                    value={form.packagingInfo}
                    onChange={(e) => updateForm('packagingInfo', e.target.value)}
                    placeholder="Botol kaca tersegel dus karton"
                    className="mt-1 min-h-[42px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-halal" className="block font-semibold text-[#171A18]">
                    Referensi Halal / Izin Edar
                  </label>
                  <input
                    id="wiz-halal"
                    value={form.halalReference}
                    onChange={(e) => updateForm('halalReference', e.target.value)}
                    placeholder="Halal MUI / BPOM MD"
                    className="mt-1 min-h-[42px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="wiz-storage" className="block font-semibold text-[#171A18]">
                    Petunjuk Penyimpanan
                  </label>
                  <input
                    id="wiz-storage"
                    value={form.storageInstructions}
                    onChange={(e) => updateForm('storageInstructions', e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="wiz-gallery" className="block font-semibold text-[#171A18]">
                    Foto Tambahan / Galeri (Opsional, pisahkan baris baru)
                  </label>
                  <textarea
                    id="wiz-gallery"
                    rows={2}
                    value={galleryText}
                    onChange={(e) => setGalleryText(e.target.value)}
                    placeholder="https://... atau /uploads/..."
                    className="mt-1 w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {/* STEP 3: BIAYA DAN HPP */}
          {step === 3 ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-[12px] bg-[#F8FAF8] p-1 border border-[#E7EBE8]">
                <button
                  type="button"
                  onClick={() => updateForm('hppMode', 'breakdown')}
                  className={`min-h-[40px] rounded-[10px] px-3 text-xs font-bold cursor-pointer ${
                    form.hppMode === 'breakdown'
                      ? 'bg-[#174B3D] text-[#FFFFFF]'
                      : 'text-[#68716B] hover:text-[#171A18]'
                  }`}
                >
                  Hitung HPP (10 Komponen)
                </button>
                <button
                  type="button"
                  onClick={() => updateForm('hppMode', 'skip')}
                  className={`min-h-[40px] rounded-[10px] px-3 text-xs font-bold cursor-pointer ${
                    form.hppMode === 'skip'
                      ? 'bg-[#174B3D] text-[#FFFFFF]'
                      : 'text-[#68716B] hover:text-[#171A18]'
                  }`}
                >
                  Lewati Sementara (Draf)
                </button>
              </div>

              {form.hppMode === 'breakdown' ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      ['1. Bahan Baku Utama (Rp/batch)', 'rawMaterialMainCost'],
                      ['2. Bahan Baku Pendukung (Rp/batch)', 'rawMaterialAuxCost'],
                      ['3. Kemasan Primer (Rp/batch)', 'packagingPrimaryCost'],
                      ['4. Kemasan Sekunder & Label (Rp/batch)', 'packagingSecondaryLabelCost'],
                      ['5. Tenaga Kerja Produksi (Rp/batch)', 'directLaborCost'],
                      ['6. Utilitas Produksi (Rp/batch)', 'productionUtilitiesCost'],
                      ['7. Penyusutan Alat (Rp/batch)', 'equipmentDepreciationCost'],
                      ['8. Quality Control (Rp/batch)', 'qualityControlCost'],
                      ['9. Susut & Reject (Rp/batch)', 'productionWasteCost'],
                      ['10. Biaya Produksi Lainnya (Rp/batch)', 'otherProductionCost'],
                    ].map(([label, key]) => (
                      <div key={key}>
                        <label htmlFor={`wiz-hpp-${key}`} className="block font-medium text-[#171A18]">
                          {label}
                        </label>
                        <input
                          id={`wiz-hpp-${key}`}
                          type="number"
                          min={0}
                          value={String(form[key as keyof ProductWizardFormState] ?? '')}
                          onChange={(e) =>
                            updateForm(key as keyof ProductWizardFormState, e.target.value as any)
                          }
                          placeholder="0"
                          className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm tabular-nums"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 border-t border-[#E7EBE8] pt-3">
                    <div>
                      <label htmlFor="wiz-batch" className="block font-semibold text-[#171A18]">
                        Total Output Batch (Unit)
                      </label>
                      <input
                        id="wiz-batch"
                        type="number"
                        min={1}
                        value={form.batchOutputUnits}
                        onChange={(e) => updateForm('batchOutputUnits', e.target.value)}
                        className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="wiz-sell" className="block font-semibold text-[#171A18]">
                        Unit Layak Jual (Yield Bersih)
                      </label>
                      <input
                        id="wiz-sell"
                        type="number"
                        min={1}
                        value={form.sellableUnits}
                        onChange={(e) => updateForm('sellableUnits', e.target.value)}
                        className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3 border-t border-[#E7EBE8] pt-3">
                    <div>
                      <label htmlFor="wiz-ops" className="block text-[#68716B]">
                        Operasional Pusat (Rp/unit)
                      </label>
                      <input
                        id="wiz-ops"
                        type="number"
                        min={0}
                        value={form.companyOpsCostPerUnit}
                        onChange={(e) => updateForm('companyOpsCostPerUnit', e.target.value)}
                        className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="wiz-dist" className="block text-[#68716B]">
                        Distribusi ke Hub (Rp/unit)
                      </label>
                      <input
                        id="wiz-dist"
                        type="number"
                        min={0}
                        value={form.hubDistributionCostPerUnit}
                        onChange={(e) => updateForm('hubDistributionCostPerUnit', e.target.value)}
                        className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="wiz-tax" className="block text-[#68716B]">
                        Pajak &amp; Gateway (Rp/unit)
                      </label>
                      <input
                        id="wiz-tax"
                        type="number"
                        min={0}
                        value={form.taxAndTransactionFeePerUnit}
                        onChange={(e) => updateForm('taxAndTransactionFeePerUnit', e.target.value)}
                        className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm"
                      />
                    </div>
                  </div>

                  {/* Live HPP Result */}
                  <div className="rounded-[16px] border border-[#B9DBA0] bg-[#EAF6E5] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 tabular-nums">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#174B3D]">
                        HPP Produksi per Unit
                      </p>
                      <p className="text-xs text-[#68716B]">
                        {hppPreview?.valid
                          ? `Total batch ${formatRp(hppPreview.totalProductionCost)} ÷ ${hppPreview.sellableUnits} unit layak jual`
                          : editingProduct?.hppUnitAmount
                            ? `Menggunakan HPP tersimpan saat ini (${formatRp(editingProduct.hppUnitAmount)})`
                            : 'Isi minimal satu komponen biaya produksi untuk menghitung HPP otomatis.'}
                      </p>
                    </div>
                    <p className="font-mono text-xl font-extrabold text-[#174B3D]">
                      {effectiveHppUnit ? formatRp(effectiveHppUnit) : 'BELUM DIISI'}
                    </p>
                  </div>
                </>
              ) : (
                <div className="rounded-[16px] border border-[#F6D58E] bg-[#FEF7E0] p-4 text-xs text-[#9A5B00]">
                  Input biaya produksi dilewati sementara. Anda tetap dapat menyimpan produk sebagai <strong>Draf</strong> dan melengkapi HPP sebelum produk diterbitkan ke Website &amp; POS DGOINKS HUB.
                </div>
              )}
            </div>
          ) : null}

          {/* STEP 4: HARGA JUAL & HARGA PENGADAAN HUB */}
          {step === 4 ? (
            <div className="space-y-4">
              <div className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <p className="font-semibold text-[#171A18]">
                    Acuan HPP Aktif: <span className="font-mono text-[#174B3D]">{formatRp(effectiveHppUnit)}</span>
                  </p>
                  <p className="text-[11px] text-[#68716B]">
                    Target margin resmi DGOINKS HUB: {(data.policy.defaultHubMarginTargetBps / 100).toFixed(0)}% · Komisi Affiliate standar: {(data.policy.defaultAffiliateCommissionBps / 100).toFixed(0)}%.
                  </p>
                </div>
                {pricingRecommendation.recommendedHubPrice && pricingRecommendation.recommendedRetailPrice ? (
                  <button
                    type="button"
                    onClick={handleApplyRecommendedPricing}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[10px] border border-[#174B3D] bg-[#FFFFFF] px-3 text-xs font-bold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Gunakan Rekomendasi Harga Sehat</span>
                  </button>
                ) : null}
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="wiz-retail" className="block font-semibold text-[#171A18]">
                    Harga Jual Resmi (Website &amp; POS) *
                  </label>
                  <input
                    id="wiz-retail"
                    type="number"
                    min={0}
                    value={form.retailPrice}
                    onChange={(e) => updateForm('retailPrice', e.target.value)}
                    placeholder="Contoh: 100000"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-hub-price" className="block font-semibold text-[#171A18]">
                    Harga Pengadaan DGOINKS HUB *
                  </label>
                  <input
                    id="wiz-hub-price"
                    type="number"
                    min={0}
                    value={form.hubPrice}
                    onChange={(e) => updateForm('hubPrice', e.target.value)}
                    placeholder="Contoh: 80000"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-member" className="block font-semibold text-[#171A18]">
                    Harga Khusus Member (Opsional)
                  </label>
                  <input
                    id="wiz-member"
                    type="number"
                    min={0}
                    value={form.memberPrice}
                    onChange={(e) => updateForm('memberPrice', e.target.value)}
                    placeholder="Opsional (otomatis jika kosong)"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-reseller" className="block font-semibold text-[#171A18]">
                    Harga Khusus Reseller (Opsional)
                  </label>
                  <input
                    id="wiz-reseller"
                    type="number"
                    min={0}
                    value={form.resellerPrice}
                    onChange={(e) => updateForm('resellerPrice', e.target.value)}
                    placeholder="Opsional"
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-sm"
                  />
                </div>
              </div>

              {/* Live Margin Health Card */}
              <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5 tabular-nums">
                <p className="font-display text-sm font-bold text-[#171A18]">Simulasi Kelayakan Margin Otomatis</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-[12px] bg-[#F8FAF8] p-2.5 border border-[#E7EBE8]">
                    <p className="text-[11px] text-[#68716B]">Margin DGOINKS HUB</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#174B3D]">
                      {formatPct(pricingRecommendation.simulation.hubGrossMarginPct)}
                    </p>
                  </div>
                  <div className="rounded-[12px] bg-[#F8FAF8] p-2.5 border border-[#E7EBE8]">
                    <p className="text-[11px] text-[#68716B]">Laba Kotor Pusat</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#171A18]">
                      {formatRp(pricingRecommendation.simulation.centralGrossProfitAmount)}
                    </p>
                  </div>
                  <div className="rounded-[12px] bg-[#F8FAF8] p-2.5 border border-[#E7EBE8]">
                    <p className="text-[11px] text-[#68716B]">Komisi Affiliate</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#171A18]">
                      {formatRp(pricingRecommendation.simulation.affiliateCommissionAmount)}
                    </p>
                  </div>
                  <div className="rounded-[12px] bg-[#F8FAF8] p-2.5 border border-[#E7EBE8]">
                    <p className="text-[11px] text-[#68716B]">Kontribusi Bersih Pusat</p>
                    <p
                      className={`mt-0.5 font-mono text-sm font-bold ${
                        (pricingRecommendation.simulation.centralNetContributionAfterAllCosts ?? 0) < 0
                          ? 'text-[#9F303F]'
                          : 'text-[#174B3D]'
                      }`}
                    >
                      {formatRp(pricingRecommendation.simulation.centralNetContributionAfterAllCosts)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 font-semibold text-[#171A18] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.affiliateEligible}
                    onChange={(e) => updateForm('affiliateEligible', e.target.checked)}
                    className="h-4 w-4 accent-[#174B3D]"
                  />
                  <span>Aktifkan Komisi Affiliate pada produk ini</span>
                </label>
                {form.affiliateEligible ? (
                  <div className="flex items-center gap-2">
                    <label htmlFor="wiz-comm-bps" className="text-[11px] text-[#68716B]">
                      Rate Khusus (bps):
                    </label>
                    <input
                      id="wiz-comm-bps"
                      type="number"
                      min={0}
                      value={form.commissionRateBps}
                      onChange={(e) => updateForm('commissionRateBps', e.target.value)}
                      placeholder={String(data.policy.defaultAffiliateCommissionBps)}
                      className="min-h-[38px] w-24 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 font-mono text-xs"
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* STEP 5: PERSEDIAAN AWAL */}
          {step === 5 ? (
            <div className="space-y-4">
              {editingProduct ? (
                <div className="rounded-[14px] border border-[#E7EBE8] bg-[#EAF6E5] p-3.5 text-xs text-[#174B3D]">
                  <p className="font-bold">
                    Total Persediaan Tersedia Saat Ini: {editingProduct.availableStock ?? 0} unit
                  </p>
                  <p className="mt-0.5 text-[11px]">
                    Isi jumlah di bawah jika Anda ingin menambahkan stok baru ke gudang. Biarkan 0 bila saldo gudang tidak berubah.
                  </p>
                </div>
              ) : null}

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="wiz-wh" className="block font-semibold text-[#171A18]">
                    Gudang Pusat Tujuan
                  </label>
                  <select
                    id="wiz-wh"
                    value={form.warehouseId}
                    onChange={(e) => updateForm('warehouseId', e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  >
                    {data.warehouses.length === 0 ? (
                      <option value="wh-main-central">Gudang Pusat PT AINK JAYA SEJAHTERA</option>
                    ) : (
                      data.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} {w.cityProvince ? `(${w.cityProvince})` : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label htmlFor="wiz-stock" className="block font-semibold text-[#171A18]">
                    {editingProduct ? 'Penambahan Stok Baru (+ Unit)' : 'Jumlah Persediaan Awal (Unit)'}
                  </label>
                  <input
                    id="wiz-stock"
                    type="number"
                    min={0}
                    value={form.initialStock}
                    onChange={(e) => updateForm('initialStock', e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="wiz-reorder" className="block font-semibold text-[#171A18]">
                    Batas Pengingat Stok Menipis (Unit)
                  </label>
                  <input
                    id="wiz-reorder"
                    type="number"
                    min={0}
                    value={form.reorderThreshold}
                    onChange={(e) => updateForm('reorderThreshold', e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 font-mono text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="wiz-stock-note" className="block font-semibold text-[#171A18]">
                    Catatan Mutasi Persediaan
                  </label>
                  <input
                    id="wiz-stock-note"
                    value={form.stockNote}
                    onChange={(e) => updateForm('stockNote', e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 text-sm"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {/* STEP 6: PEMERIKSAAN DAN PENERBITAN */}
          {step === 6 ? (
            <div className="space-y-4">
              <div className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-2.5">
                <p className="font-display text-sm font-bold text-[#171A18]">Daftar Kelengkapan Produk</p>
                <div className="space-y-2">
                  {completenessItems.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.ready ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#174B3D]" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 shrink-0 text-[#B76E00]" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-[#171A18]">{item.label}</p>
                          <p className="truncate text-[11px] text-[#68716B]">{item.detail}</p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          item.ready
                            ? 'bg-[#EAF6E5] text-[#174B3D]'
                            : 'bg-[#FEF7E0] text-[#9A5B00]'
                        }`}
                      >
                        {item.ready ? 'Siap' : 'Opsional / Draf'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Confirmation prompt before final mutation */}
              {confirmMode ? (
                <div className="rounded-[16px] border border-[#174B3D] bg-[#EAF6E5] p-4 space-y-3">
                  <p className="font-display text-sm font-bold text-[#174B3D]">
                    {confirmMode === 'publish'
                      ? 'Konfirmasi Terbitkan Produk & Harga Sekarang?'
                      : confirmMode === 'submit_approval'
                        ? 'Konfirmasi Ajukan Persetujuan Harga & HPP?'
                        : 'Konfirmasi Simpan sebagai Draf?'}
                  </p>
                  <p className="text-xs text-[#171A18] leading-relaxed">
                    {confirmMode === 'publish'
                      ? 'Produk ini akan langsung aktif di Website DGOINKS, POS DGOINKS HUB, dan Persediaan Pusat dengan struktur harga serta HPP yang sudah terverifikasi.'
                      : confirmMode === 'submit_approval'
                        ? 'Data produk disimpan dan usulan HPP/harga akan masuk antrean verifikasi Admin Keuangan & persetujuan Super Admin.'
                        : 'Data produk akan disimpan sebagai draf internal tanpa mengubah harga tayang publik.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={submitting}
                      onClick={() => void executeWizardSubmit(confirmMode)}
                    >
                      {submitting ? 'Memproses...' : 'Ya, Lanjutkan Simpan'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={submitting}
                      onClick={() => setConfirmMode(null)}
                    >
                      Periksa Ulang
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {combinedWarnings.length > 0 && step !== 6 ? (
            <div className="rounded-[12px] border border-[#F6D58E] bg-[#FEF7E0] p-3 text-[11px] text-[#9A5B00] space-y-1">
              {combinedWarnings.map((w) => (
                <p key={w}>• {w}</p>
              ))}
            </div>
          ) : null}
        </div>

        {/* Modal Footer Navigation */}
        <div className="border-t border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3.5 sm:px-6 flex flex-wrap items-center justify-between gap-2">
          {step > 1 ? (
            <button
              type="button"
              onClick={handlePrevStep}
              disabled={submitting}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#171A18] hover:bg-[#F1F3F2] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Kembali</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#68716B] hover:bg-[#F1F3F2] cursor-pointer"
            >
              Batal
            </button>
          )}

          {step < 6 ? (
            <button
              type="button"
              onClick={handleNextStep}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] bg-[#174B3D] px-5 text-xs font-bold text-[#FFFFFF] hover:bg-[#123B30] cursor-pointer"
            >
              <span>Lanjut ke Langkah {step + 1}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitting || !stepValidation.valid}
                onClick={() => setConfirmMode('draft')}
                className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#171A18] hover:bg-[#F1F3F2] disabled:opacity-50 cursor-pointer"
              >
                Simpan Draf
              </button>
              <button
                type="button"
                disabled={submitting || !stepValidation.valid}
                onClick={() => setConfirmMode('submit_approval')}
                className="min-h-[44px] rounded-[12px] border border-[#174B3D] bg-[#EAF6E5] px-3.5 text-xs font-bold text-[#174B3D] hover:bg-[#DCF0D4] disabled:opacity-50 cursor-pointer"
              >
                Ajukan Persetujuan
              </button>
              {isSuperAdmin ? (
                <button
                  type="button"
                  disabled={submitting || !publishChecklistReady}
                  onClick={() => setConfirmMode('publish')}
                  className="min-h-[44px] rounded-[12px] bg-[#174B3D] px-4 text-xs font-bold text-[#FFFFFF] hover:bg-[#123B30] disabled:opacity-50 cursor-pointer"
                >
                  Terbitkan Sekarang
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
