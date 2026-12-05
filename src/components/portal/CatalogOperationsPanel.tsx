import {
  Archive,
  Check,
  CheckCircle2,
  Edit3,
  FileText,
  Film,
  ImagePlus,
  Layers,
  Package,
  Plus,
  Search,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { validateProductAffiliateEligibility } from '../../shared/commissionWallet';
import {
  formatCurrencyAmount,
  type ProductCategoryRecord,
  type ProductTierPriceSummary,
  type ProductVariantSummary,
} from '../../shared/ecosystem';
import {
  PRICE_TIER_TYPES,
  formatPriceTierLabel,
  formatProductStatusLabel,
  type PriceTierType,
  type ProductStatus,
} from '../../shared/operations';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SelectField, TextAreaField, TextField } from '../ui/FormFields';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { ResellerPricingRulesPanel } from './ResellerPricingRulesPanel';

interface ProductImageItem {
  id: string;
  productId: string;
  variantId: string | null;
  imageUrl: string;
  altText: string | null;
  isPrimary: boolean;
  sortOrder: number;
}

interface OperationalProductRow {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  slug: string;
  sku: string | null;
  name: string;
  shortDescription: string | null;
  description: string | null;
  naturalIngredients: string | null;
  nutritionInfo: string | null;
  verifiedBenefits: string | null;
  intendedUse: string | null;
  packagingInfo: string | null;
  storageInstructions: string | null;
  originInfo: string | null;
  halalReference: string | null;
  unitLabel: string | null;
  weightVolumeLabel: string | null;
  priceAmount: number | null;
  currency: string;
  imageUrl: string | null;
  status: ProductStatus;
  isFeatured: boolean;
  affiliateEligible?: boolean;
  commissionRateBps?: number | null;
  commissionCalculationBasis?: string | null;
  commissionEligibilityStatus?: string | null;
  verifiedHppAmount?: number | null;
  effectiveCommissionRateBps?: number;
  expectedCommissionAmount?: number;
  grossMarginAmount?: number | null;
  netMarginAfterCommission?: number | null;
  availableStock: number;
  reservedStock: number;
  incomingStock: number;
  variants: ProductVariantSummary[];
  tierPrices: ProductTierPriceSummary[];
  images: ProductImageItem[];
  createdAt: string;
}

interface ProductCounts {
  all: number;
  active: number;
  draft: number;
  inactive: number;
  archived: number;
  lowStock: number;
}

interface CatalogOperationsPanelProps {
  canEditPricing?: boolean;
  onPublicDataChanged: () => Promise<void>;
}

const STATUS_TONE: Record<ProductStatus, 'success' | 'warning' | 'error' | 'neutral'> = {
  active: 'success',
  draft: 'warning',
  inactive: 'error',
  archived: 'neutral',
};

export function CatalogOperationsPanel({
  canEditPricing = true,
  onPublicDataChanged,
}: CatalogOperationsPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<OperationalProductRow[]>([]);
  const [categories, setCategories] = useState<ProductCategoryRecord[]>([]);
  const [counts, setCounts] = useState<ProductCounts>({
    all: 0,
    active: 0,
    draft: 0,
    inactive: 0,
    archived: 0,
    lowStock: 0,
  });

  const [statusFilter, setStatusFilter] = useState<'all' | ProductStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [catalogView, setCatalogView] = useState<'catalog' | 'reseller_pricing'>('catalog');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Category state
  const [catFormOpen, setCatFormOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catImageUrl, setCatImageUrl] = useState('');
  const [catStatus, setCatStatus] = useState<'active' | 'inactive'>('active');

  // Product Editor Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [editorTab, setEditorTab] = useState<'details' | 'variants' | 'images' | 'pricing'>('details');
  const [savingProduct, setSavingProduct] = useState(false);
  const [mediaStorageStatus, setMediaStorageStatus] = useState<{
    configured: boolean;
    message: string;
  } | null>(null);
  const [uploadedExtraAssets, setUploadedExtraAssets] = useState<
    Array<{ id: string; resourceType: string; storageProvider: string; secureUrl: string; mimeType: string }>
  >([]);

  // Details form
  const [pName, setPName] = useState('');
  const [pSlug, setPSlug] = useState('');
  const [pSku, setPSku] = useState('');
  const [pCategoryId, setPCategoryId] = useState('');
  const [pUnitLabel, setPUnitLabel] = useState('');
  const [pWeightLabel, setPWeightLabel] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pInitialStock, setPInitialStock] = useState('');
  const [pImageUrl, setPImageUrl] = useState('');
  const [pStatus, setPStatus] = useState<ProductStatus>('active');
  const [pFeatured, setPFeatured] = useState(false);
  const [pShortDesc, setPShortDesc] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pIngredients, setPIngredients] = useState('');
  const [pNutrition, setPNutrition] = useState('');
  const [pBenefits, setPBenefits] = useState('');
  const [pIntendedUse, setPIntendedUse] = useState('');
  const [pPackaging, setPPackaging] = useState('');
  const [pStorage, setPStorage] = useState('');
  const [pOrigin, setPOrigin] = useState('');
  const [pHalal, setPHalal] = useState('');
  const [defaultAffiliateRateBps, setDefaultAffiliateRateBps] = useState(500);
  const [pAffiliateEligible, setPAffiliateEligible] = useState(false);
  const [pVerifiedHpp, setPVerifiedHpp] = useState('');
  const [pCustomRatePct, setPCustomRatePct] = useState('');

  // Variant sub-form
  const [vName, setVName] = useState('');
  const [vSku, setVSku] = useState('');
  const [vOptionType, setVOptionType] = useState('');
  const [vOptionValue, setVOptionValue] = useState('');
  const [vWeight, setVWeight] = useState('');

  // Image upload sub-form
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imgAltText, setImgAltText] = useState('');
  const [imgPrimary, setImgPrimary] = useState(true);
  const [manualImgUrl, setManualImgUrl] = useState('');

  // Pricing tier sub-form
  const [prTierType, setPrTierType] = useState<PriceTierType>('retail');
  const [prVariantId, setPrVariantId] = useState('');
  const [prAmount, setPrAmount] = useState('');
  const [prMinQty, setPrMinQty] = useState('1');

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (categoryFilter) qs.set('categoryId', categoryFilter);
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());

      const [prodRes, catRes] = await Promise.all([
        apiFetch(`/api/operations/products?${qs.toString()}`, { credentials: 'same-origin' }),
        apiFetch('/api/admin/categories', { credentials: 'same-origin' }),
      ]);
      const prodData = await prodRes.json();
      const catData = await catRes.json();
      setProducts(Array.isArray(prodData.items) ? prodData.items : []);
      if (prodData.counts) setCounts(prodData.counts);
      if (typeof prodData.defaultAffiliateRateBps === 'number') {
        setDefaultAffiliateRateBps(prodData.defaultAffiliateRateBps);
      }
      setCategories(Array.isArray(catData.items) ? catData.items : []);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, searchQuery]);

  useEffect(() => {
    loadCatalog();
    apiFetch('/api/media/status', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j) setMediaStorageStatus({ configured: Boolean(j.configured), message: String(j.message ?? '') });
      })
      .catch(() => {});
  }, [loadCatalog]);

  const activeEditingProduct = products.find((p) => p.id === editingProductId) ?? null;

  const openNewProductModal = () => {
    setEditingProductId(null);
    setEditorTab('details');
    setPName('');
    setPSlug('');
    setPSku('');
    setPCategoryId(categories[0]?.id ?? '');
    setPUnitLabel('');
    setPWeightLabel('');
    setPPrice('');
    setPInitialStock('');
    setPImageUrl('');
    setPStatus('active');
    setPFeatured(false);
    setPShortDesc('');
    setPDesc('');
    setPIngredients('');
    setPNutrition('');
    setPBenefits('');
    setPIntendedUse('');
    setPPackaging('');
    setPStorage('');
    setPOrigin('');
    setPHalal('');
    setPAffiliateEligible(false);
    setPVerifiedHpp('');
    setPCustomRatePct('');
    setEditorOpen(true);
  };

  const openEditProductModal = (
    prod: OperationalProductRow,
    tab: 'details' | 'variants' | 'images' | 'pricing' = 'details'
  ) => {
    setEditingProductId(prod.id);
    setEditorTab(tab);
    setPName(prod.name);
    setPSlug(prod.slug);
    setPSku(prod.sku ?? '');
    setPCategoryId(prod.categoryId ?? '');
    setPUnitLabel(prod.unitLabel ?? '');
    setPWeightLabel(prod.weightVolumeLabel ?? '');
    setPPrice(prod.priceAmount != null ? String(prod.priceAmount) : '');
    setPInitialStock('');
    setPImageUrl(prod.imageUrl ?? '');
    setPStatus(prod.status);
    setPFeatured(Boolean(prod.isFeatured));
    setPShortDesc(prod.shortDescription ?? '');
    setPDesc(prod.description ?? '');
    setPIngredients(prod.naturalIngredients ?? '');
    setPNutrition(prod.nutritionInfo ?? '');
    setPBenefits(prod.verifiedBenefits ?? '');
    setPIntendedUse(prod.intendedUse ?? '');
    setPPackaging(prod.packagingInfo ?? '');
    setPStorage(prod.storageInstructions ?? '');
    setPOrigin(prod.originInfo ?? '');
    setPHalal(prod.halalReference ?? '');
    setPAffiliateEligible(Boolean(prod.affiliateEligible));
    setPVerifiedHpp(prod.verifiedHppAmount != null ? String(prod.verifiedHppAmount) : '');
    setPCustomRatePct(
      prod.commissionRateBps != null
        ? String(Number((prod.commissionRateBps / 100).toFixed(2)))
        : ''
    );
    setEditorOpen(true);
  };

  const handleSaveProductDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProduct(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        name: pName,
        slug: pSlug || undefined,
        sku: pSku || undefined,
        categoryId: pCategoryId || null,
        unitLabel: pUnitLabel,
        weightVolumeLabel: pWeightLabel,
        priceAmount: pPrice.trim() !== '' ? Number(pPrice) : null,
        imageUrl: pImageUrl,
        status: pStatus,
        isFeatured: pFeatured,
        shortDescription: pShortDesc,
        description: pDesc,
        naturalIngredients: pIngredients,
        nutritionInfo: pNutrition,
        verifiedBenefits: pBenefits,
        intendedUse: pIntendedUse,
        packagingInfo: pPackaging,
        storageInstructions: pStorage,
        originInfo: pOrigin,
        halalReference: pHalal,
        affiliateEligible: pAffiliateEligible,
        verifiedHppAmount: pVerifiedHpp.trim() !== '' ? Number(pVerifiedHpp) : null,
        commissionRateBps:
          pCustomRatePct.trim() !== '' ? Math.round(Number(pCustomRatePct) * 100) : null,
      };
      if (!editingProductId && pInitialStock.trim() !== '') {
        payload.initialStock = Number(pInitialStock);
      }

      const url = editingProductId
        ? `/api/operations/products/${editingProductId}`
        : '/api/operations/products';
      const method = editingProductId ? 'PATCH' : 'POST';

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ tone: 'err', text: data.message ?? bi('Gagal menyimpan produk.', 'Unable to save product.') });
        return;
      }

      setFeedback({ tone: 'ok', text: data.message ?? bi('Produk berhasil disimpan.', 'Product saved cleanly.') });
      await loadCatalog();
      await onPublicDataChanged();

      if (!editingProductId && data.id) {
        setEditingProductId(data.id);
      }
    } finally {
      setSavingProduct(false);
    }
  };

  const handleBatchAction = async (action: 'activate' | 'deactivate' | 'archive' | 'draft') => {
    if (selectedIds.length === 0) return;
    setFeedback(null);
    const res = await apiFetch('/api/operations/products/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ productIds: selectedIds, action }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Pembaruan massal selesai.', 'Batch update finished.') });
    if (res.ok) {
      setSelectedIds([]);
      await loadCatalog();
      await onPublicDataChanged();
    }
  };

  const handleCreateVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProductId) return;
    setFeedback(null);
    const res = await apiFetch(`/api/operations/products/${editingProductId}/variants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        variantName: vName,
        sku: vSku,
        optionType: vOptionType,
        optionValue: vOptionValue,
        weightVolumeLabel: vWeight,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback({ tone: 'err', text: data.message ?? bi('Gagal menambahkan varian.', 'Unable to add variant.') });
      return;
    }
    setVName('');
    setVSku('');
    setVOptionType('');
    setVOptionValue('');
    setVWeight('');
    setFeedback({ tone: 'ok', text: bi(`Varian SKU ${data.sku} berhasil ditambahkan.`, `Variant SKU ${data.sku} added.`) });
    await loadCatalog();
    await onPublicDataChanged();
  };

  const handleToggleVariantStatus = async (variant: ProductVariantSummary) => {
    const nextStatus = variant.status === 'active' ? 'inactive' : 'active';
    await apiFetch(`/api/operations/variants/${variant.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status: nextStatus }),
    });
    await loadCatalog();
    await onPublicDataChanged();
  };

  const handleDeleteVariant = async (variantId: string) => {
    await apiFetch(`/api/operations/variants/${variantId}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await loadCatalog();
    await onPublicDataChanged();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingProductId) return;
    setUploadingImage(true);
    setFeedback(null);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error(bi('Gagal membaca berkas media.', 'Unable to read media file.')));
        reader.readAsDataURL(file);
      });

      const uploadRes = await apiFetch('/api/media/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          dataUrl,
          originalFilename: file.name,
          mimeType: file.type,
          entityType: 'product',
          entityId: editingProductId,
          allowLocalFallback: true,
        }),
      });
      const uploadData = await uploadRes.json();
      if (!uploadRes.ok || !uploadData.secureUrl) {
        setFeedback({ tone: 'err', text: uploadData.message ?? bi('Unggahan media ditolak.', 'Media upload rejected.') });
        return;
      }

      if (uploadData.resourceType === 'image') {
        const attachRes = await apiFetch(`/api/operations/products/${editingProductId}/images`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            imageUrl: uploadData.secureUrl,
            storagePath: uploadData.publicId || uploadData.secureUrl,
            mimeType: uploadData.mimeType,
            fileSizeBytes: uploadData.fileSizeBytes,
            altText: imgAltText || pName,
            isPrimary: imgPrimary,
          }),
        });
        const attachData = await attachRes.json();
        if (!attachRes.ok) {
          setFeedback({ tone: 'err', text: attachData.message ?? bi('Gagal menautkan foto produk.', 'Unable to attach image.') });
          return;
        }
        setImgAltText('');
        setFeedback({
          tone: 'ok',
          text:
            uploadData.storageProvider === 'cloudinary'
              ? bi('Foto produk berhasil diunggah ke Cloudinary & ditautkan.', 'Product image uploaded to Cloudinary & linked.')
              : bi('Foto produk berhasil disimpan (fallback lokal /uploads/products/) & ditautkan.', 'Product image saved (local /uploads/products/ fallback) & linked.'),
        });
        await loadCatalog();
        await onPublicDataChanged();
      } else {
        setUploadedExtraAssets((prev) => [
          {
            id: uploadData.assetId ?? `${Date.now()}`,
            resourceType: uploadData.resourceType ?? 'raw',
            storageProvider: uploadData.storageProvider ?? 'local',
            secureUrl: uploadData.secureUrl,
            mimeType: uploadData.mimeType ?? file.type,
          },
          ...prev,
        ]);
        setFeedback({
          tone: 'ok',
          text:
            uploadData.storageProvider === 'cloudinary'
              ? bi('Berkas video/dokumen produk diunggah ke Cloudinary.', 'Product video/document uploaded to Cloudinary.')
              : bi('Berkas video/dokumen produk disimpan di fallback lokal.', 'Product video/document saved in local fallback storage.'),
        });
      }
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAttachManualImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProductId || !manualImgUrl.trim()) return;
    const res = await apiFetch(`/api/operations/products/${editingProductId}/images`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        imageUrl: manualImgUrl.trim(),
        altText: imgAltText || pName,
        isPrimary: imgPrimary,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setManualImgUrl('');
      setImgAltText('');
      setFeedback({ tone: 'ok', text: bi('Foto galeri berhasil disimpan.', 'Gallery image saved.') });
      await loadCatalog();
      await onPublicDataChanged();
    } else {
      setFeedback({ tone: 'err', text: data.message ?? bi('Gagal menambahkan URL gambar.', 'Unable to add image URL.') });
    }
  };

  const handleSetPrimaryImage = async (imageId: string) => {
    await apiFetch(`/api/operations/product-images/${imageId}/primary`, {
      method: 'PATCH',
      credentials: 'same-origin',
    });
    await loadCatalog();
    await onPublicDataChanged();
  };

  const handleDeleteImage = async (imageId: string) => {
    await apiFetch(`/api/operations/product-images/${imageId}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await loadCatalog();
    await onPublicDataChanged();
  };

  const handleSaveTierPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProductId) return;
    setFeedback(null);
    const res = await apiFetch(`/api/operations/products/${editingProductId}/prices`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        priceType: prTierType,
        variantId: prVariantId || null,
        amount: Number(prAmount),
        minQty: Math.max(1, Number(prMinQty) || 1),
        currency: 'IDR',
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Aturan harga disimpan.', 'Saved price.') });
    if (res.ok) {
      setPrAmount('');
      await loadCatalog();
      await onPublicDataChanged();
    }
  };

  const handleDeleteTierPrice = async (priceId: string) => {
    await apiFetch(`/api/operations/product-prices/${priceId}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await loadCatalog();
    await onPublicDataChanged();
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const url = editingCatId ? `/api/admin/categories/${editingCatId}` : '/api/admin/categories';
    const method = editingCatId ? 'PATCH' : 'POST';
    const res = await apiFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        name: catName,
        slug: catSlug || undefined,
        description: catDesc,
        imageUrl: catImageUrl || null,
        status: catStatus,
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Kategori disimpan.', 'Category saved.') });
    if (res.ok) {
      setEditingCatId(null);
      setCatFormOpen(false);
      setCatName('');
      setCatSlug('');
      setCatDesc('');
      setCatImageUrl('');
      setCatStatus('active');
      await loadCatalog();
      await onPublicDataChanged();
    }
  };

  const handleDeleteCategory = async (id: string) => {
    await apiFetch(`/api/admin/categories/${id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await loadCatalog();
    await onPublicDataChanged();
  };

  const allSelected = products.length > 0 && products.every((p) => selectedIds.includes(p.id));

  return (
    <div className="space-y-6 pb-20 sm:pb-16">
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

      {/* Header KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card padding="sm">
          <p className="text-[11px] font-medium text-[#5A695E]">{bi('TOTAL PRODUK', 'TOTAL PRODUCTS')}</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {counts.all}
          </p>
          <p className="mt-0.5 text-[11px] text-[#28643B]">
            {counts.active} {bi('produk aktif tayang', 'published active')}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-medium text-[#5A695E]">{bi('DRAF & NONAKTIF', 'DRAFTS & INACTIVE')}</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#8F5810]">
            {counts.draft + counts.inactive}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5A695E]">
            {counts.archived} {bi('diarsipkan', 'archived')}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-medium text-[#5A695E]">{bi('STOK MENIPIS', 'LOW STOCK ALERTS')}</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#9F303F]">
            {counts.lowStock}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5A695E]">
            {bi('SKU aktif ≤ 10 unit', 'Active SKUs ≤ 10 units')}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-medium text-[#5A695E]">{bi('KATEGORI', 'CATEGORIES')}</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {categories.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5A695E]">
            {categories.filter((c) => c.isActive).length} {bi('tampil ke publik', 'visible publicly')}
          </p>
        </Card>
      </div>

      {/* View Mode Switcher: Catalog vs 3-Tier Reseller Pricing */}
      <div className="inline-flex max-w-full overflow-x-auto rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-1 text-xs">
        <button
          type="button"
          onClick={() => setCatalogView('catalog')}
          className={`whitespace-nowrap rounded-[8px] px-3.5 py-2 font-semibold cursor-pointer ${
            catalogView === 'catalog'
              ? 'bg-[#DDF2C5] text-[#28643B]'
              : 'text-[#5A695E] hover:text-[#17211B]'
          }`}
        >
          {bi('Katalog Produk & Varian', 'Product Catalog & Variants')}
        </button>
        <button
          type="button"
          onClick={() => setCatalogView('reseller_pricing')}
          className={`whitespace-nowrap rounded-[8px] px-3.5 py-2 font-semibold cursor-pointer ${
            catalogView === 'reseller_pricing'
              ? 'bg-[#DDF2C5] text-[#28643B]'
              : 'text-[#5A695E] hover:text-[#17211B]'
          }`}
        >
          {bi('Harga Reseller 3-Lapis', '3-Tier Reseller Pricing')}
        </button>
      </div>

      {catalogView === 'reseller_pricing' ? (
        <ResellerPricingRulesPanel
          canEditPricing={canEditPricing}
          onSaved={async () => {
            await loadCatalog();
            await onPublicDataChanged();
          }}
        />
      ) : null}

      {/* Main Products Table Card */}
      {catalogView === 'catalog' ? (
        <>
      <Card padding="lg">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Produk, Varian, Foto & Harga Bertingkat', 'Products, Variants, Photos & Tier Pricing')}
            </h2>
            <p className="text-xs text-[#5A695E]">
              {bi(
                'Kelola SKU, foto produk di database, dan aturan harga sesuai tingkatan peran.',
                'Manage SKUs, product photos in database, and explicit role pricing rules.'
              )}
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={openNewProductModal}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Tambah Produk', 'Add Product')}</span>
          </Button>
        </div>

        {/* Search + Filter Tabs Bar */}
        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7F8D82]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={bi('Cari nama produk atau SKU...', 'Search by product name or SKU...')}
                aria-label={bi('Cari produk katalog', 'Search catalog products')}
                className="h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] pl-9 pr-3 text-xs text-[#17211B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B]"
              />
            </div>

            <select
              aria-label={bi('Filter berdasarkan kategori', 'Filter by category')}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B]"
            >
              <option value="">{bi('Semua Kategori', 'All Categories')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] bg-[#F1F3F2] p-1 text-xs">
            {(
              [
                ['all', bi(`Semua (${counts.all})`, `All (${counts.all})`)],
                ['active', bi(`Aktif (${counts.active})`, `Active (${counts.active})`)],
                ['draft', bi(`Draf (${counts.draft})`, `Drafts (${counts.draft})`)],
                ['inactive', bi(`Nonaktif (${counts.inactive})`, `Inactive (${counts.inactive})`)],
                ['archived', bi(`Arsip (${counts.archived})`, `Archived (${counts.archived})`)],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`whitespace-nowrap rounded-[8px] px-2.5 py-1.5 font-semibold cursor-pointer ${
                  statusFilter === key
                    ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                    : 'text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="mt-4">
          {loading ? (
            <LoadingState rows={4} />
          ) : products.length === 0 ? (
            <EmptyState
              title={bi('Produk Tidak Ditemukan', 'No Products Found')}
              description={bi(
                'Ubah filter pencarian/status atau klik Tambah Produk di atas untuk membuat SKU baru.',
                'Adjust your search/status filters or click Add Product above to create a new SKU.'
              )}
              action={
                <Button variant="primary" size="sm" onClick={openNewProductModal}>
                  {bi('Tambah Produk', 'Add Product')}
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFFF4] text-[#5A695E]">
                  <tr>
                    <th className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={bi('Pilih semua produk tampil', 'Select all visible products')}
                        checked={allSelected}
                        onChange={(e) =>
                          setSelectedIds(
                            e.target.checked ? products.map((p) => p.id) : []
                          )
                        }
                        className="h-4 w-4 accent-[#28643B] cursor-pointer"
                      />
                    </th>
                    <th className="px-3 py-2.5 font-semibold">{bi('Produk', 'Product')}</th>
                    <th className="px-3 py-2.5 font-semibold">{bi('SKU & Tanggal', 'SKU & Created')}</th>
                    <th className="px-3 py-2.5 font-semibold">{bi('Harga Eceran & Tingkatan', 'Retail & Tiers')}</th>
                    <th className="px-3 py-2.5 font-semibold text-right">{bi('Stok', 'Stock')}</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold text-right">{bi('Aksi', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0]">
                  {products.map((prod) => {
                    const checked = selectedIds.includes(prod.id);
                    return (
                      <tr key={prod.id} className={checked ? 'bg-[#DDF2C5]/35' : 'hover:bg-[#FAFFF4]/60'}>
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            aria-label={bi(`Pilih ${prod.name}`, `Select ${prod.name}`)}
                            checked={checked}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, prod.id]
                                  : prev.filter((id) => id !== prod.id)
                              )
                            }
                            className="h-4 w-4 accent-[#28643B] cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-[8px] border border-[#DCE8D0] bg-[#F1F3F2]">
                              {prod.imageUrl ? (
                                <img
                                  src={prod.imageUrl}
                                  alt={prod.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-[#28643B]">
                                  <Package className="h-4 w-4" aria-hidden="true" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-[#17211B] truncate max-w-[210px]">
                                {prod.name}
                              </p>
                              <p className="text-[11px] text-[#5A695E]">
                                {prod.categoryName ?? bi('Tanpa Kategori', 'Uncategorized')}
                                {prod.variants.length > 0
                                  ? ` · ${prod.variants.length} ${bi('varian', 'variants')}`
                                  : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-mono font-medium text-[#17211B]">
                            {prod.sku ?? 'TANPA-SKU'}
                          </p>
                          <p className="text-[11px] text-[#5A695E] tabular-nums">
                            {prod.createdAt?.slice(0, 10) ?? '-'}
                          </p>
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          <p className="font-semibold text-[#17211B]">
                            {formatCurrencyAmount(prod.priceAmount, prod.currency) ?? bi('Belum diatur', 'Not set')}
                          </p>
                          <p className="text-[11px] text-[#5A695E]">
                            {prod.tierPrices.length} {bi('aturan harga', 'tier rule(s)')}
                            {' · '}
                            {prod.affiliateEligible && prod.commissionEligibilityStatus === 'eligible' ? (
                              <span className="font-semibold text-[#174B3D]">
                                {`Affiliate ${((prod.effectiveCommissionRateBps ?? prod.commissionRateBps ?? defaultAffiliateRateBps) / 100).toFixed(2).replace(/\.00$/, '')}%`}
                              </span>
                            ) : (
                              <span>{bi('Non-Affiliate', 'Non-Affiliate')}</span>
                            )}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <p className="font-semibold text-[#28643B]">
                            {prod.availableStock.toLocaleString(language === 'id' ? 'id-ID' : 'en-US')}
                          </p>
                          {prod.reservedStock > 0 || prod.incomingStock > 0 ? (
                            <p className="text-[11px] text-[#5A695E]">
                              {prod.reservedStock} {bi('dipesan', 'resv')} · {prod.incomingStock} {bi('masuk', 'in')}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge
                            tone={STATUS_TONE[prod.status] ?? 'neutral'}
                            label={formatProductStatusLabel(prod.status, language)}
                          />
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEditProductModal(prod, 'details')}
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{bi('Kelola', 'Manage')}</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {/* Categories Directory Card */}
      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Kategori Produk', 'Product Categories')}
            </h3>
            <p className="text-xs text-[#5A695E]">
              {bi(
                'Ubah nama, slug URL, deskripsi, dan status tampil kategori.',
                'Edit names, slugs, descriptions, and active visibility.'
              )}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingCatId(null);
              setCatName('');
              setCatSlug('');
              setCatDesc('');
              setCatImageUrl('');
              setCatStatus('active');
              setCatFormOpen((prev) => !prev);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{catFormOpen ? bi('Tutup Formulir', 'Close Form') : bi('Tambah Kategori', 'Add Category')}</span>
          </Button>
        </div>

        {catFormOpen ? (
          <form
            onSubmit={handleSaveCategory}
            className="mt-4 grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2"
          >
            <TextField
              id="ops-cat-name"
              label={bi('Nama Kategori *', 'Category Name *')}
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
            />
            <TextField
              id="ops-cat-slug"
              label={bi('Slug URL', 'URL Slug')}
              placeholder={bi('otomatis-jika-kosong', 'auto-generated-if-blank')}
              value={catSlug}
              onChange={(e) => setCatSlug(e.target.value)}
            />
            <TextField
              id="ops-cat-img"
              label={bi('URL Gambar Kategori (Opsional)', 'Category Image URL (Optional)')}
              value={catImageUrl}
              onChange={(e) => setCatImageUrl(e.target.value)}
            />
            <SelectField
              id="ops-cat-status"
              label={bi('Status Tampilan', 'Visibility Status')}
              value={catStatus}
              onChange={(e) => setCatStatus(e.target.value as 'active' | 'inactive')}
              options={[
                { value: 'active', label: bi('Aktif (Ditampilkan)', 'Active (Visible)') },
                { value: 'inactive', label: bi('Nonaktif (Disembunyikan)', 'Inactive (Hidden)') },
              ]}
            />
            <div className="sm:col-span-2">
              <TextField
                id="ops-cat-desc"
                label={bi('Deskripsi', 'Description')}
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setCatFormOpen(false)}>
                {bi('Batal', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" size="sm">
                {editingCatId ? bi('Perbarui Kategori', 'Update Category') : bi('Buat Kategori', 'Create Category')}
              </Button>
            </div>
          </form>
        ) : null}

        <div className="mt-4">
          {categories.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Kategori', 'No Categories Created')}
              description={bi('Tambahkan kategori di atas untuk mengelompokkan produk katalog.', 'Add a category above to organize catalog products.')}
            />
          ) : (
            <div className="divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#17211B]">{cat.name}</span>
                    <span className="ml-2 font-mono text-[#5A695E]">/{cat.slug}</span>
                    {!cat.isActive ? (
                      <span className="ml-2 text-[#9F303F]">({bi('Nonaktif', 'Inactive')})</span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingCatId(cat.id);
                        setCatName(cat.name);
                        setCatSlug(cat.slug);
                        setCatDesc(cat.description ?? '');
                        setCatImageUrl(cat.imageUrl ?? '');
                        setCatStatus(cat.isActive ? 'active' : 'inactive');
                        setCatFormOpen(true);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bi('Ubah', 'Edit')}</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={bi(`Hapus kategori ${cat.name}`, `Delete category ${cat.name}`)}
                      onClick={() => handleDeleteCategory(cat.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
        </>
      ) : null}

      {/* Floating Batch Action Bar */}
      {selectedIds.length > 0 ? (
        <div
          role="region"
          aria-label={bi('Aksi produk massal', 'Batch product actions')}
          className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:bottom-5 sm:left-1/2 sm:-translate-x-1/2 z-40 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 rounded-[14px] border border-[#2A332E] bg-[#17211B] px-3 sm:px-4 py-2.5 text-xs text-[#FFFFFF] shadow-xl max-w-full overflow-x-auto"
        >
          <span className="font-semibold tabular-nums pr-2 border-r border-white/15">
            {selectedIds.length} {bi('Dipilih', 'Selected')}
          </span>
          <button
            type="button"
            onClick={() => handleBatchAction('activate')}
            className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 font-medium hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-[#A8D92F]" aria-hidden="true" />
            <span>{bi('Aktifkan', 'Activate')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleBatchAction('draft')}
            className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 font-medium hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            <span>{bi('Jadikan Draf', 'Set Draft')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleBatchAction('deactivate')}
            className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 font-medium hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            <span>{bi('Nonaktifkan', 'Deactivate')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleBatchAction('archive')}
            className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 font-medium text-[#F4CCD1] hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{bi('Arsipkan', 'Archive')}</span>
          </button>
          <button
            type="button"
            aria-label={bi('Kosongkan pilihan', 'Clear selection')}
            onClick={() => setSelectedIds([])}
            className="ml-1 rounded p-1 text-white/70 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Full Product Operations Modal (Details, Variants, Images, Tier Pricing) */}
      {editorOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17211B]/45 p-3 sm:p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingProductId ? bi('Kelola Produk', 'Manage Product') : bi('Buat Produk Baru', 'Create New Product')}
            className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[18px] border border-[#DCE8D0] bg-[#FFFFFF] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#DCE8D0] px-4 sm:px-6 py-3.5 sm:py-4">
              <div className="min-w-0 pr-2">
                <h2 className="truncate font-display text-base sm:text-lg font-bold text-[#17211B]">
                  {editingProductId
                    ? `${bi('Kelola:', 'Manage:')} ${pName}`
                    : bi('Buat Produk Resmi DGOINKS', 'Create Official DGOINKS Product')}
                </h2>
                <p className="text-xs text-[#5A695E]">
                  {bi(
                    'Semua perubahan langsung tersimpan ke database dengan jejak audit.',
                    'All changes write directly to database with audit tracking.'
                  )}
                </p>
              </div>
              <button
                type="button"
                aria-label={bi('Tutup editor produk', 'Close product editor')}
                onClick={() => setEditorOpen(false)}
                className="rounded-[10px] border border-[#DCE8D0] p-2 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Inner Editor Tabs */}
            <div className="flex gap-1 border-b border-[#DCE8D0] bg-[#FAFFF4] px-4 sm:px-6 py-2 text-xs overflow-x-auto">
              {(
                [
                  { id: 'details', label: bi('Detail & Info', 'Details & Docs'), Icon: Package, disabled: false },
                  { id: 'variants', label: `${bi('Varian', 'Variants')} (${activeEditingProduct?.variants.length ?? 0})`, Icon: Layers, disabled: !editingProductId },
                  { id: 'images', label: `${bi('Foto', 'Photos')} (${activeEditingProduct?.images.length ?? 0})`, Icon: ImagePlus, disabled: !editingProductId },
                  { id: 'pricing', label: `${bi('Harga Bertingkat', 'Tier Pricing')} (${activeEditingProduct?.tierPrices.length ?? 0})`, Icon: Tag, disabled: !editingProductId || !canEditPricing },
                ] as const
              ).map(({ id, label, Icon, disabled }) => (
                <button
                  key={id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setEditorTab(id)}
                  className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 font-semibold whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    editorTab === id
                      ? 'bg-[#FFFFFF] text-[#28643B] border border-[#DCE8D0] shadow-xs'
                      : 'text-[#5A695E] hover:text-[#17211B]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {editorTab === 'details' ? (
                <form onSubmit={handleSaveProductDetails} className="grid gap-3.5 sm:grid-cols-2">
                  <TextField
                    id="ed-prod-name"
                    label={bi('Nama Produk *', 'Product Name *')}
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                  />
                  <TextField
                    id="ed-prod-sku"
                    label={bi('Kode SKU Unik', 'Unique SKU')}
                    placeholder="DGO-HERB-250"
                    value={pSku}
                    onChange={(e) => setPSku(e.target.value)}
                  />
                  <TextField
                    id="ed-prod-slug"
                    label={bi('Slug URL', 'URL Slug')}
                    placeholder={bi('otomatis-dari-nama', 'auto-from-name')}
                    value={pSlug}
                    onChange={(e) => setPSlug(e.target.value)}
                  />
                  <SelectField
                    id="ed-prod-cat"
                    label={bi('Kategori', 'Category')}
                    value={pCategoryId}
                    onChange={(e) => setPCategoryId(e.target.value)}
                    options={[
                      { value: '', label: bi('Tanpa Kategori', 'Uncategorized') },
                      ...categories.map((c) => ({ value: c.id, label: c.name })),
                    ]}
                  />
                  <TextField
                    id="ed-prod-unit"
                    label={bi('Label Satuan / Kemasan', 'Unit / Size Label')}
                    placeholder={bi('botol 250 ml', '250 ml bottle')}
                    value={pUnitLabel}
                    onChange={(e) => setPUnitLabel(e.target.value)}
                  />
                  <TextField
                    id="ed-prod-weight"
                    label={bi('Label Berat / Volume', 'Weight / Volume Label')}
                    placeholder="250 g / 250 ml"
                    value={pWeightLabel}
                    onChange={(e) => setPWeightLabel(e.target.value)}
                  />
                  <TextField
                    id="ed-prod-price"
                    type="number"
                    min="0"
                    label={bi('Harga Dasar Eceran (IDR)', 'Retail Base Price (IDR)')}
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                  />
                  <SelectField
                    id="ed-prod-status"
                    label={bi('Status Katalog', 'Catalog Status')}
                    value={pStatus}
                    onChange={(e) => setPStatus(e.target.value as ProductStatus)}
                    options={[
                      { value: 'active', label: bi('Aktif (Ditampilkan)', 'Active (Published)') },
                      { value: 'draft', label: bi('Draf (Disembunyikan)', 'Draft (Hidden)') },
                      { value: 'inactive', label: bi('Nonaktif', 'Inactive') },
                      { value: 'archived', label: bi('Diarsipkan', 'Archived') },
                    ]}
                  />
                  {!editingProductId ? (
                    <TextField
                      id="ed-prod-init-stock"
                      type="number"
                      min="0"
                      label={bi('Stok Awal Gudang Pusat', 'Initial Central Warehouse Stock')}
                      value={pInitialStock}
                      onChange={(e) => setPInitialStock(e.target.value)}
                    />
                  ) : null}
                  <TextField
                    id="ed-prod-imgurl"
                    label={bi('Path atau URL Foto Utama', 'Primary Image Path or URL')}
                    placeholder="/uploads/products/..."
                    value={pImageUrl}
                    onChange={(e) => setPImageUrl(e.target.value)}
                  />
                  <div className="sm:col-span-2">
                    <TextField
                      id="ed-prod-short"
                      label={bi('Ringkasan Singkat', 'Short Summary')}
                      value={pShortDesc}
                      onChange={(e) => setPShortDesc(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <TextAreaField
                      id="ed-prod-desc"
                      label={bi('Deskripsi Lengkap', 'Full Description')}
                      rows={2}
                      value={pDesc}
                      onChange={(e) => setPDesc(e.target.value)}
                    />
                  </div>
                  <TextAreaField
                    id="ed-prod-ing"
                    label={bi('Komposisi Bahan Alami', 'Natural Ingredients')}
                    rows={2}
                    value={pIngredients}
                    onChange={(e) => setPIngredients(e.target.value)}
                  />
                  <TextAreaField
                    id="ed-prod-nut"
                    label={bi('Informasi Nilai Gizi', 'Nutritional Information')}
                    rows={2}
                    value={pNutrition}
                    onChange={(e) => setPNutrition(e.target.value)}
                  />
                  <TextAreaField
                    id="ed-prod-ben"
                    label={bi('Manfaat Terverifikasi', 'Verified Benefits')}
                    rows={2}
                    value={pBenefits}
                    onChange={(e) => setPBenefits(e.target.value)}
                  />
                  <TextAreaField
                    id="ed-prod-use"
                    label={bi('Anjuran Konsumsi Harian', 'Intended Daily Use')}
                    rows={2}
                    value={pIntendedUse}
                    onChange={(e) => setPIntendedUse(e.target.value)}
                  />
                  <TextField
                    id="ed-prod-pack"
                    label={bi('Informasi Kemasan', 'Packaging Info')}
                    value={pPackaging}
                    onChange={(e) => setPPackaging(e.target.value)}
                  />
                  <TextField
                    id="ed-prod-storage"
                    label={bi('Petunjuk Penyimpanan', 'Storage Instructions')}
                    value={pStorage}
                    onChange={(e) => setPStorage(e.target.value)}
                  />
                  <TextField
                    id="ed-prod-origin"
                    label={bi('Asal Bahan / Produksi', 'Origin Info')}
                    value={pOrigin}
                    onChange={(e) => setPOrigin(e.target.value)}
                  />
                  <TextField
                    id="ed-prod-halal"
                    label={bi('Referensi Halal & Thoyyib', 'Halal & Thoyyib Reference')}
                    value={pHalal}
                    onChange={(e) => setPHalal(e.target.value)}
                  />

                  {/* Official Affiliate Commission Eligibility & Margin Verification */}
                  <div className="sm:col-span-2 rounded-[14px] border border-[#CBE7BA] bg-[#F8FAF8] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#174B3D]">
                          {bi('Program Affiliate & Verifikasi Margin Produk', 'Affiliate Program & Product Margin Check')}
                        </p>
                        <p className="text-[11px] text-[#5A695E]">
                          {bi(
                            `Tarif standar perusahaan ${(defaultAffiliateRateBps / 100).toFixed(2).replace(/\.00$/, '')}% dari Net Eligible Product Sales. Produk wajib memiliki HPP terverifikasi dan margin positif sebelum diaktifkan.`,
                            `Corporate default ${(defaultAffiliateRateBps / 100).toFixed(2).replace(/\.00$/, '')}% on Net Eligible Product Sales. Verified HPP and positive net margin are required before enabling.`
                          )}
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 rounded-[9px] border border-[#CBE7BA] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#174B3D] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pAffiliateEligible}
                          onChange={(e) => setPAffiliateEligible(e.target.checked)}
                          className="h-4 w-4 accent-[#174B3D]"
                        />
                        <span>{bi('Affiliate Eligible', 'Affiliate Eligible')}</span>
                      </label>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <TextField
                        id="ed-prod-hpp"
                        type="number"
                        min="0"
                        label={bi('HPP / Biaya Produk Terverifikasi (IDR)', 'Verified HPP / Product Cost (IDR)')}
                        placeholder={bi('Masukkan HPP resmi (wajib jika Affiliate aktif)', 'Enter verified cost (required if enabled)')}
                        value={pVerifiedHpp}
                        onChange={(e) => setPVerifiedHpp(e.target.value)}
                      />
                      <TextField
                        id="ed-prod-comm-rate"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max="50"
                        label={bi('Tarif Komisi Khusus % (Opsional)', 'Custom Rate % (Optional)')}
                        placeholder={bi(
                          `Kosongkan untuk standar ${(defaultAffiliateRateBps / 100).toFixed(2).replace(/\.00$/, '')}%`,
                          `Blank for default ${(defaultAffiliateRateBps / 100).toFixed(2).replace(/\.00$/, '')}%`
                        )}
                        value={pCustomRatePct}
                        onChange={(e) => setPCustomRatePct(e.target.value)}
                      />
                    </div>

                    {(() => {
                      const priceNum = pPrice.trim() !== '' ? Number(pPrice) : null;
                      const hppNum = pVerifiedHpp.trim() !== '' ? Number(pVerifiedHpp) : null;
                      const customBps =
                        pCustomRatePct.trim() !== '' ? Math.round(Number(pCustomRatePct) * 100) : null;
                      const check = validateProductAffiliateEligibility({
                        priceAmount: priceNum,
                        verifiedHppAmount: hppNum,
                        affiliateEligible: pAffiliateEligible,
                        commissionRateBps: customBps,
                        defaultRateBps: defaultAffiliateRateBps,
                      });
                      return (
                        <div
                          className={`rounded-[10px] border px-3 py-2 text-xs ${
                            !check.valid
                              ? 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                              : check.eligibilityStatus === 'eligible'
                                ? 'border-[#CBE7BA] bg-[#EAF6E5] text-[#174B3D]'
                                : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#5A695E]'
                          }`}
                        >
                          {!check.valid ? (
                            <p className="font-semibold">{check.error}</p>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                              <span>
                                {bi('Status Kelayakan:', 'Eligibility:')}{' '}
                                <strong>{check.eligibilityStatus}</strong>
                                {check.grossMarginAmount != null
                                  ? ` · Gross Margin: ${formatCurrencyAmount(check.grossMarginAmount, 'IDR')}`
                                  : ''}
                              </span>
                              <span>
                                {bi('Est. Komisi:', 'Est. Comm:')}{' '}
                                <strong>
                                  {formatCurrencyAmount(check.expectedCommissionAmount, 'IDR')}
                                </strong>
                                {check.netMarginAfterCommission != null
                                  ? ` · ${bi('Margin Bersih:', 'Net Margin:')} ${formatCurrencyAmount(check.netMarginAfterCommission, 'IDR')}`
                                  : ''}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE8D0] pt-4">
                    <label className="flex items-center gap-2 text-xs font-medium text-[#17211B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pFeatured}
                        onChange={(e) => setPFeatured(e.target.checked)}
                        className="h-4 w-4 accent-[#28643B]"
                      />
                      <span>{bi('Tampilkan di Beranda Publik', 'Feature on Public Homepage')}</span>
                    </label>
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => setEditorOpen(false)}>
                        {bi('Tutup', 'Close')}
                      </Button>
                      <Button type="submit" variant="primary" size="sm" disabled={savingProduct}>
                        {savingProduct
                          ? bi('Menyimpan...', 'Saving...')
                          : editingProductId
                            ? bi('Simpan Perubahan', 'Save Changes')
                            : bi('Buat Produk', 'Create Product')}
                      </Button>
                    </div>
                  </div>
                </form>
              ) : null}

              {editorTab === 'variants' && activeEditingProduct ? (
                <div className="space-y-5">
                  <form
                    onSubmit={handleCreateVariant}
                    className="grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2"
                  >
                    <TextField
                      id="var-name"
                      label={bi('Nama Varian *', 'Variant Name *')}
                      placeholder={bi('mis. Botol Keluarga 500 ml', 'e.g. 500 ml Family Bottle')}
                      value={vName}
                      onChange={(e) => setVName(e.target.value)}
                    />
                    <TextField
                      id="var-sku"
                      label={bi('SKU Varian Unik *', 'Unique Variant SKU *')}
                      placeholder={bi('mis. DGO-HONEY-500', 'e.g. DGO-HONEY-500')}
                      value={vSku}
                      onChange={(e) => setVSku(e.target.value)}
                    />
                    <TextField
                      id="var-opt-type"
                      label={bi('Tipe Opsi', 'Option Type')}
                      placeholder={bi('Ukuran / Rasa', 'Size / Flavor')}
                      value={vOptionType}
                      onChange={(e) => setVOptionType(e.target.value)}
                    />
                    <TextField
                      id="var-opt-val"
                      label={bi('Nilai Opsi', 'Option Value')}
                      placeholder="500 ml"
                      value={vOptionValue}
                      onChange={(e) => setVOptionValue(e.target.value)}
                    />
                    <TextField
                      id="var-weight"
                      label={bi('Berat / Volume Bersih', 'Net Weight / Volume')}
                      placeholder="500 ml"
                      value={vWeight}
                      onChange={(e) => setVWeight(e.target.value)}
                    />
                    <div className="flex items-end justify-end">
                      <Button type="submit" variant="primary" size="sm">
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>{bi('Tambah Varian', 'Add Variant')}</span>
                      </Button>
                    </div>
                  </form>

                  {activeEditingProduct.variants.length === 0 ? (
                    <EmptyState
                      title={bi('Belum Ada Varian Produk', 'No Product Variants Defined')}
                      description={bi(
                        'Gunakan formulir di atas untuk menambahkan ukuran kemasan, isi botol, atau paket varian dengan SKU unik.',
                        'Use the form above to add pack sizes, bottle volumes, or bundle variants with unique SKUs.'
                      )}
                    />
                  ) : (
                    <div className="divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
                      {activeEditingProduct.variants.map((v) => (
                        <div
                          key={v.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[#17211B]">{v.variantName}</p>
                            <p className="font-mono text-[#5A695E]">
                              {v.sku}
                              {v.weightVolumeLabel ? ` · ${v.weightVolumeLabel}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge
                              tone={v.status === 'active' ? 'success' : 'neutral'}
                              label={formatProductStatusLabel(v.status, language)}
                            />
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleVariantStatus(v)}
                            >
                              {v.status === 'active' ? bi('Nonaktifkan', 'Deactivate') : bi('Aktifkan', 'Activate')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={bi(`Hapus varian ${v.variantName}`, `Remove variant ${v.variantName}`)}
                              onClick={() => handleDeleteVariant(v.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {editorTab === 'images' && activeEditingProduct ? (
                <div className="space-y-5">
                  <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#17211B]">
                      {bi('Penyimpanan Media Produk', 'Product Media Storage')}:{' '}
                      <span className={mediaStorageStatus?.configured ? 'text-[#28643B]' : 'text-[#8F5810]'}>
                        {mediaStorageStatus?.configured
                          ? bi('Cloudinary Aktif (Signed Upload)', 'Cloudinary Active (Signed Upload)')
                          : bi('Cloudinary Belum Terkonfigurasi · Fallback Lokal (/uploads/products/)', 'Cloudinary Not Configured · Local Fallback (/uploads/products/)')}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const r = await apiFetch('/api/media/status', { credentials: 'same-origin' });
                          if (r.ok) {
                            const j = await r.json();
                            setMediaStorageStatus({ configured: Boolean(j.configured), message: String(j.message ?? '') });
                          }
                        } catch {
                          // ignore
                        }
                      }}
                      className="text-[11px] font-semibold text-[#28643B] underline cursor-pointer"
                    >
                      {bi('Periksa Status Storage', 'Check Storage Status')}
                    </button>
                  </div>

                  <div className="grid gap-4 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label htmlFor="prod-img-file" className="block text-sm font-medium text-[#17211B]">
                        {bi('Unggah Foto / Video / PDF Produk', 'Upload Product Photo / Video / PDF')}
                      </label>
                      <input
                        id="prod-img-file"
                        type="file"
                        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime,application/pdf"
                        disabled={uploadingImage}
                        onChange={handleFileUpload}
                        className="block w-full text-xs text-[#5A695E] file:mr-3 file:rounded-[10px] file:border file:border-[#DCE8D0] file:bg-[#FFFFFF] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#28643B] cursor-pointer"
                      />
                      <p className="text-[11px] text-[#5A695E]">
                        {bi(
                          'Foto (PNG/JPEG/WEBP), Video (MP4/WEBM/MOV), atau Sertifikat PDF diverifikasi di server via /api/media/upload.',
                          'Photos (PNG/JPEG/WEBP), Videos (MP4/WEBM/MOV), or PDF certificates verified on server via /api/media/upload.'
                        )}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <TextField
                        id="img-alt"
                        label={bi('Teks Alternatif / Keterangan', 'Alt Text / Caption')}
                        placeholder={bi('Tampak depan botol', 'Front bottle view')}
                        value={imgAltText}
                        onChange={(e) => setImgAltText(e.target.value)}
                      />
                      <label className="flex items-center gap-2 text-xs text-[#17211B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={imgPrimary}
                          onChange={(e) => setImgPrimary(e.target.checked)}
                          className="h-4 w-4 accent-[#28643B]"
                        />
                        <span>{bi('Jadikan foto unggahan sebagai thumbnail utama', 'Set uploaded photo as Primary product thumbnail')}</span>
                      </label>
                    </div>

                    <form onSubmit={handleAttachManualImage} className="sm:col-span-2 flex flex-wrap gap-2 pt-2 border-t border-[#DCE8D0]">
                      <input
                        type="text"
                        value={manualImgUrl}
                        onChange={(e) => setManualImgUrl(e.target.value)}
                        placeholder={bi('Atau tautkan URL Cloudinary / path lokal (/uploads/products/...)', 'Or link Cloudinary URL / local path (/uploads/products/...)')}
                        aria-label={bi('URL Gambar', 'Image URL')}
                        className="h-9 flex-1 min-w-[200px] rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs text-[#17211B]"
                      />
                      <Button type="submit" variant="outline" size="sm">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Tautkan URL/Path', 'Attach URL/Path')}</span>
                      </Button>
                    </form>
                  </div>

                  {uploadedExtraAssets.length > 0 ? (
                    <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 space-y-2">
                      <p className="text-xs font-semibold text-[#17211B]">
                        {bi('Video & Dokumen Produk Baru Diunggah', 'Recently Uploaded Videos & Documents')}
                      </p>
                      <div className="space-y-1.5">
                        {uploadedExtraAssets.map((a) => (
                          <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#17211B]">
                              {a.resourceType === 'video' ? (
                                <Film className="h-3.5 w-3.5 text-[#28643B]" aria-hidden="true" />
                              ) : (
                                <FileText className="h-3.5 w-3.5 text-[#28643B]" aria-hidden="true" />
                              )}
                              <span>{a.mimeType}</span>
                              <span className="rounded bg-[#F1F3F2] px-1.5 py-0.5 text-[10px] font-mono text-[#5A695E]">
                                {a.storageProvider}
                              </span>
                            </span>
                            <a
                              href={a.secureUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono text-[11px] text-[#28643B] underline truncate max-w-[320px]"
                            >
                              {a.secureUrl}
                            </a>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {activeEditingProduct.images.length === 0 ? (
                    <EmptyState
                      title={bi('Belum Ada Foto Galeri', 'No Gallery Photos Uploaded')}
                      description={bi(
                        'Unggah foto PNG, JPEG, atau WEBP di atas agar tampil di halaman katalog dan detail produk.',
                        'Upload a PNG, JPEG, or WEBP photo above to display on the catalog and product detail page.'
                      )}
                    />
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-3">
                      {activeEditingProduct.images.map((img) => (
                        <div
                          key={img.id}
                          className={`overflow-hidden rounded-[12px] border bg-[#FFFFFF] ${
                            img.isPrimary ? 'border-[#28643B] ring-1 ring-[#A8D92F]' : 'border-[#DCE8D0]'
                          }`}
                        >
                          <div className="aspect-[4/3] bg-[#F1F3F2]">
                            <img
                              src={img.imageUrl}
                              alt={img.altText ?? activeEditingProduct.name}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 p-2.5 text-xs">
                            <span className="truncate font-medium text-[#17211B]">
                              {img.isPrimary ? bi('Utama', 'Primary') : bi('Galeri', 'Gallery')}
                            </span>
                            <div className="flex items-center gap-1">
                              {!img.isPrimary ? (
                                <button
                                  type="button"
                                  onClick={() => handleSetPrimaryImage(img.id)}
                                  className="inline-flex items-center gap-1 rounded border border-[#DCE8D0] px-2 py-1 text-[11px] font-medium hover:bg-[#FAFFF4] cursor-pointer"
                                >
                                  <Star className="h-3 w-3 text-[#28643B]" aria-hidden="true" />
                                  <span>{bi('Utama', 'Primary')}</span>
                                </button>
                              ) : (
                                <Check className="h-3.5 w-3.5 text-[#28643B]" aria-hidden="true" />
                              )}
                              <button
                                type="button"
                                aria-label={bi('Hapus foto produk', 'Remove product image')}
                                onClick={() => handleDeleteImage(img.id)}
                                className="rounded p-1 text-[#9F303F] hover:bg-[#FCEEEF] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {editorTab === 'pricing' && activeEditingProduct ? (
                <div className="space-y-5">
                  <form
                    onSubmit={handleSaveTierPrice}
                    className="grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2"
                  >
                    <SelectField
                      id="pr-tier"
                      label={bi('Tingkatan Harga Pelanggan / Mitra *', 'Customer / Partner Pricing Tier *')}
                      value={prTierType}
                      onChange={(e) => setPrTierType(e.target.value as PriceTierType)}
                      options={PRICE_TIER_TYPES.map((t) => ({
                        value: t,
                        label: formatPriceTierLabel(t, language),
                      }))}
                    />
                    <SelectField
                      id="pr-variant"
                      label={bi('Berlaku Untuk', 'Applies To')}
                      value={prVariantId}
                      onChange={(e) => setPrVariantId(e.target.value)}
                      options={[
                        { value: '', label: bi('Produk Dasar (Default)', 'Base Product (Default)') },
                        ...activeEditingProduct.variants.map((v) => ({
                          value: v.id,
                          label: `${v.variantName} (${v.sku})`,
                        })),
                      ]}
                    />
                    <TextField
                      id="pr-amount"
                      type="number"
                      min="1"
                      label={bi('Harga Satuan Resmi (IDR) *', 'Explicit Unit Price (IDR) *')}
                      value={prAmount}
                      onChange={(e) => setPrAmount(e.target.value)}
                    />
                    <TextField
                      id="pr-minqty"
                      type="number"
                      min="1"
                      label={bi('Minimum Jumlah Pembelian', 'Minimum Quantity')}
                      value={prMinQty}
                      onChange={(e) => setPrMinQty(e.target.value)}
                    />
                    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-[11px] text-[#5A695E]">
                        {bi(
                          'Hanya menggunakan harga yang ditetapkan secara eksplisit — tanpa diskon otomatis atau margin fiktif.',
                          'Explicitly configured rates only — zero automatic discounts or invented margins.'
                        )}
                      </p>
                      <Button type="submit" variant="primary" size="sm">
                        {bi('Simpan Harga Tingkatan', 'Save Tier Price')}
                      </Button>
                    </div>
                  </form>

                  {activeEditingProduct.tierPrices.length === 0 ? (
                    <EmptyState
                      title={bi('Belum Ada Harga Tingkatan Khusus', 'No Explicit Tier Prices Configured')}
                      description={bi(
                        'Simpan harga Eceran, Member, Reseller, Hub, Distributor, atau Mitra Strategis di atas.',
                        'Save a Retail, Member, Reseller, Hub, Distributor, or Institutional price above.'
                      )}
                    />
                  ) : (
                    <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#FAFFF4] text-[#5A695E]">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">{bi('Tingkatan', 'Tier')}</th>
                            <th className="px-4 py-2.5 font-semibold">{bi('Target Produk', 'Target')}</th>
                            <th className="px-4 py-2.5 font-semibold text-right">{bi('Min. Jumlah', 'Min Qty')}</th>
                            <th className="px-4 py-2.5 font-semibold text-right">{bi('Harga Satuan', 'Unit Price')}</th>
                            <th className="px-4 py-2.5 font-semibold text-right">{bi('Hapus', 'Remove')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#DCE8D0]">
                          {activeEditingProduct.tierPrices.map((tp) => {
                            const matchedVar = activeEditingProduct.variants.find(
                              (v) => v.id === tp.variantId
                            );
                            return (
                              <tr key={tp.id}>
                                <td className="px-4 py-2.5 font-semibold text-[#17211B]">
                                  {formatPriceTierLabel(tp.priceType, language)}
                                </td>
                                <td className="px-4 py-2.5 text-[#5A695E]">
                                  {matchedVar
                                    ? `${matchedVar.variantName} (${matchedVar.sku})`
                                    : bi('Produk Dasar', 'Base Product')}
                                </td>
                                <td className="px-4 py-2.5 text-right tabular-nums">{tp.minQty}+</td>
                                <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#28643B]">
                                  {formatCurrencyAmount(tp.amount, tp.currency)}
                                </td>
                                <td className="px-4 py-2.5 text-right">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={bi('Hapus harga tingkatan', 'Delete tier price')}
                                    onClick={() => handleDeleteTierPrice(tp.id)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                                  </Button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
