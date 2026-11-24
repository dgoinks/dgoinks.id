import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatCurrencyAmount,
  type ProductCategoryRecord,
  type ProductRecord,
} from '../../shared/ecosystem';
import { formatProductStatusLabel } from '../../shared/operations';
import { useLocalizedCopy } from '../../utils/languageContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SelectField, TextAreaField, TextField } from '../ui/FormFields';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { apiFetch } from '../../utils/sessionClient';

interface AdminCatalogPanelProps {
  onPublicDataChanged: () => Promise<void>;
}

export function AdminCatalogPanel({ onPublicDataChanged }: AdminCatalogPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [categories, setCategories] = useState<ProductCategoryRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Category form
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // Product form
  const [showProductForm, setShowProductForm] = useState(false);
  const [prodName, setProdName] = useState('');
  const [prodSlug, setProdSlug] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodCategoryId, setProdCategoryId] = useState('');
  const [prodUnitLabel, setProdUnitLabel] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodStock, setProdStock] = useState('');
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [prodShortDesc, setProdShortDesc] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodIngredients, setProdIngredients] = useState('');
  const [prodNutrition, setProdNutrition] = useState('');
  const [prodBenefits, setProdBenefits] = useState('');
  const [prodIntendedUse, setProdIntendedUse] = useState('');
  const [prodPackaging, setProdPackaging] = useState('');
  const [prodStorage, setProdStorage] = useState('');
  const [prodOrigin, setProdOrigin] = useState('');
  const [prodHalal, setProdHalal] = useState('');
  const [prodFeatured, setProdFeatured] = useState(true);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const [catRes, prodRes] = await Promise.all([
        apiFetch('/api/admin/categories', { credentials: 'same-origin' }),
        apiFetch('/api/admin/products', { credentials: 'same-origin' }),
      ]);
      const catData = await catRes.json();
      const prodData = await prodRes.json();
      setCategories(Array.isArray(catData.items) ? catData.items : []);
      setProducts(Array.isArray(prodData.items) ? prodData.items : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/admin/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        name: catName,
        slug: catSlug || undefined,
        description: catDesc,
      }),
    });
    const data = await res.json();
    setFeedback(data.message ?? bi('Tersimpan.', 'Saved.'));
    if (res.ok) {
      setCatName('');
      setCatSlug('');
      setCatDesc('');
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

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        name: prodName,
        slug: prodSlug || undefined,
        sku: prodSku,
        categoryId: prodCategoryId || null,
        unitLabel: prodUnitLabel,
        priceAmount: prodPrice !== '' ? Number(prodPrice) : null,
        initialStock: prodStock !== '' ? Number(prodStock) : undefined,
        imageUrl: prodImageUrl,
        shortDescription: prodShortDesc,
        description: prodDesc,
        naturalIngredients: prodIngredients,
        nutritionInfo: prodNutrition,
        verifiedBenefits: prodBenefits,
        intendedUse: prodIntendedUse,
        packagingInfo: prodPackaging,
        storageInstructions: prodStorage,
        originInfo: prodOrigin,
        halalReference: prodHalal,
        isFeatured: prodFeatured,
        status: 'active',
      }),
    });
    const data = await res.json();
    setFeedback(data.message ?? bi('Tersimpan.', 'Saved.'));
    if (res.ok) {
      setProdName('');
      setProdSlug('');
      setProdSku('');
      setProdUnitLabel('');
      setProdPrice('');
      setProdStock('');
      setProdImageUrl('');
      setProdShortDesc('');
      setProdDesc('');
      setProdIngredients('');
      setProdNutrition('');
      setProdBenefits('');
      setProdIntendedUse('');
      setProdPackaging('');
      setProdStorage('');
      setProdOrigin('');
      setProdHalal('');
      setShowProductForm(false);
      await loadCatalog();
      await onPublicDataChanged();
    }
  };

  const handleAdjustCentralStock = async (productId: string, nextQty: number) => {
    const res = await apiFetch('/api/admin/inventory', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        productId,
        locationLabel: 'Central Warehouse',
        quantityAvailable: Math.max(0, nextQty),
      }),
    });
    if (res.ok) {
      await loadCatalog();
      await onPublicDataChanged();
    }
  };

  const handleDeleteProduct = async (id: string) => {
    await apiFetch(`/api/admin/products/${id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await loadCatalog();
    await onPublicDataChanged();
  };

  if (loading) {
    return <LoadingState rows={3} />;
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role="status"
          className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5] px-4 py-3 text-xs font-medium text-[#28643B]"
        >
          {feedback}
        </div>
      ) : null}

      {/* Categories Section */}
      <Card padding="lg">
        <h2 className="font-display text-lg font-bold text-[#17211B]">
          {bi('Kategori Produk', 'Product Categories')}
        </h2>
        <p className="mt-0.5 text-xs text-[#5A695E]">
          {bi(
            'Buat kategori produk resmi yang tampil pada filter katalog publik.',
            'Create official product categories published on the catalog filter bar.'
          )}
        </p>

        <form onSubmit={handleCreateCategory} className="mt-4 grid gap-3 sm:grid-cols-3 sm:items-end">
          <TextField
            id="admin-cat-name"
            label={bi('Nama Kategori', 'Category Name')}
            placeholder={bi('mis. Minyak Herbal Alami', 'e.g. Botanical Oils')}
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
          />
          <TextField
            id="admin-cat-slug"
            label={bi('Slug URL (Opsional)', 'Slug (Optional)')}
            placeholder="minyak-herbal-alami"
            value={catSlug}
            onChange={(e) => setCatSlug(e.target.value)}
          />
          <Button type="submit" variant="outline" size="md">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Tambah Kategori', 'Add Category')}</span>
          </Button>
          <div className="sm:col-span-3">
            <TextField
              id="admin-cat-desc"
              label={bi('Deskripsi Kategori (Opsional)', 'Category Description (Optional)')}
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
            />
          </div>
        </form>

        <div className="mt-4">
          {categories.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Kategori Dibuat', 'No Categories Created')}
              description={bi(
                'Tambahkan kategori di atas untuk mengelompokkan produk yang diterbitkan.',
                'Add a category above to organize published products.'
              )}
            />
          ) : (
            <div className="divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
              {categories.map((cat) => (
                <div key={cat.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <div>
                    <span className="font-semibold text-[#17211B]">{cat.name}</span>
                    <span className="ml-2 text-[#5A695E]">/{cat.slug}</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={bi(`Hapus kategori ${cat.name}`, `Delete category ${cat.name}`)}
                    onClick={() => handleDeleteCategory(cat.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Products Section */}
      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Produk Resmi & Inventaris', 'Official Products & Inventory')}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Terbitkan produk resmi DGOINKS lengkap dengan komposisi bahan alami, informasi nutrisi, kemasan, dan dokumentasi stok.',
                'Publish verified DGOINKS products with honest ingredient, nutrition, packaging, and stock documentation.'
              )}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setShowProductForm((prev) => !prev)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>
              {showProductForm
                ? bi('Tutup Formulir Produk', 'Close Product Form')
                : bi('Terbitkan Produk', 'Publish Product')}
            </span>
          </Button>
        </div>

        {showProductForm ? (
          <form
            onSubmit={handleCreateProduct}
            className="mt-5 grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2"
          >
            <TextField
              id="admin-prod-name"
              label={bi('Nama Produk *', 'Product Name *')}
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
            />
            <TextField
              id="admin-prod-slug"
              label={bi('Slug URL (Opsional)', 'URL Slug (Optional)')}
              value={prodSlug}
              onChange={(e) => setProdSlug(e.target.value)}
            />
            <SelectField
              id="admin-prod-cat"
              label={bi('Kategori', 'Category')}
              value={prodCategoryId}
              onChange={(e) => setProdCategoryId(e.target.value)}
              options={[
                { value: '', label: bi('Tanpa Kategori', 'Uncategorized') },
                ...categories.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
            <TextField
              id="admin-prod-sku"
              label={bi('Kode SKU (Opsional)', 'SKU (Optional)')}
              value={prodSku}
              onChange={(e) => setProdSku(e.target.value)}
            />
            <TextField
              id="admin-prod-unit"
              label={bi('Label Satuan / Kemasan', 'Unit / Size Label')}
              placeholder={bi('mis. 250 ml', 'e.g. 250 ml')}
              value={prodUnitLabel}
              onChange={(e) => setProdUnitLabel(e.target.value)}
            />
            <TextField
              id="admin-prod-price"
              type="number"
              min="0"
              label={bi('Harga Ritel (IDR, Opsional)', 'Price Amount (IDR, Optional)')}
              value={prodPrice}
              onChange={(e) => setProdPrice(e.target.value)}
            />
            <TextField
              id="admin-prod-stock"
              type="number"
              min="0"
              label={bi('Stok Awal Gudang Pusat (Opsional)', 'Initial Central Stock (Optional)')}
              value={prodStock}
              onChange={(e) => setProdStock(e.target.value)}
            />
            <TextField
              id="admin-prod-image"
              label={bi('URL Gambar (Opsional)', 'Image URL (Optional)')}
              placeholder="/assets/..."
              value={prodImageUrl}
              onChange={(e) => setProdImageUrl(e.target.value)}
            />
            <div className="sm:col-span-2">
              <TextField
                id="admin-prod-short"
                label={bi('Ringkasan Singkat', 'Short Summary')}
                value={prodShortDesc}
                onChange={(e) => setProdShortDesc(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <TextAreaField
                id="admin-prod-desc"
                label={bi('Deskripsi Lengkap Produk', 'Full Product Description')}
                rows={2}
                value={prodDesc}
                onChange={(e) => setProdDesc(e.target.value)}
              />
            </div>
            <TextAreaField
              id="admin-prod-ingredients"
              label={bi('Bahan Alami & Komposisi', 'Natural Ingredients')}
              rows={2}
              value={prodIngredients}
              onChange={(e) => setProdIngredients(e.target.value)}
            />
            <TextAreaField
              id="admin-prod-nutrition"
              label={bi('Informasi Nilai Gizi (Jika Berlaku)', 'Nutritional Information (When Applicable)')}
              rows={2}
              value={prodNutrition}
              onChange={(e) => setProdNutrition(e.target.value)}
            />
            <TextAreaField
              id="admin-prod-benefits"
              label={bi('Manfaat Terverifikasi', 'Verified Benefits')}
              rows={2}
              value={prodBenefits}
              onChange={(e) => setProdBenefits(e.target.value)}
            />
            <TextAreaField
              id="admin-prod-use"
              label={bi('Saran Penggunaan Harian', 'Intended Daily Use')}
              rows={2}
              value={prodIntendedUse}
              onChange={(e) => setProdIntendedUse(e.target.value)}
            />
            <TextField
              id="admin-prod-packaging"
              label={bi('Informasi Kemasan', 'Packaging Info')}
              value={prodPackaging}
              onChange={(e) => setProdPackaging(e.target.value)}
            />
            <TextField
              id="admin-prod-storage"
              label={bi('Petunjuk Penyimpanan', 'Storage Instructions')}
              value={prodStorage}
              onChange={(e) => setProdStorage(e.target.value)}
            />
            <TextField
              id="admin-prod-origin"
              label={bi('Asal Bahan / Sumber', 'Origin / Provenance')}
              value={prodOrigin}
              onChange={(e) => setProdOrigin(e.target.value)}
            />
            <TextField
              id="admin-prod-halal"
              label={bi('Referensi Halal & Thoyyib (Opsional)', 'Halal & Thoyyib Reference (Optional)')}
              value={prodHalal}
              onChange={(e) => setProdHalal(e.target.value)}
            />
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="flex items-center gap-2 text-xs font-medium text-[#17211B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={prodFeatured}
                  onChange={(e) => setProdFeatured(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[#28643B]"
                />
                <span>{bi('Tampilkan di Produk Unggulan Beranda', 'Highlight on Homepage Featured Products')}</span>
              </label>
              <Button type="submit" variant="primary" size="sm">
                {bi('Simpan & Terbitkan Produk', 'Save & Publish Product')}
              </Button>
            </div>
          </form>
        ) : null}

        <div className="mt-5">
          {products.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Produk Terbit', 'No Published Products Yet')}
              description={bi(
                'Klik Terbitkan Produk di atas untuk menambahkan dokumentasi produk nyata ke basis data.',
                'Click Publish Product above to add real product documentation to the database.'
              )}
            />
          ) : (
            <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFFF4] text-[#5A695E]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">{bi('Produk', 'Product')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Harga', 'Price')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{bi('Total Stok', 'Total Stock')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Status', 'Status')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{bi('Tindakan', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0]">
                  {products.map((prod) => (
                    <tr key={prod.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#17211B]">{prod.name}</p>
                        <p className="text-[#5A695E]">
                          {prod.categoryName ?? bi('Tanpa Kategori', 'Uncategorized')}
                          {prod.unitLabel ? ` · ${prod.unitLabel}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[#17211B]">
                        {formatCurrencyAmount(prod.priceAmount, prod.currency) ?? bi('Belum diatur', 'Not set')}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="font-semibold text-[#28643B]">
                            {prod.availableStock ?? 0}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleAdjustCentralStock(prod.id, (prod.availableStock ?? 0) + 10)
                            }
                            className="rounded border border-[#DCE8D0] bg-[#FFFFFF] px-1.5 py-0.5 text-[11px] font-medium hover:bg-[#FAFFF4] cursor-pointer"
                          >
                            +10
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={prod.status === 'active' ? 'success' : 'neutral'}
                          label={formatProductStatusLabel(prod.status, language)}
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={bi(`Hapus produk ${prod.name}`, `Delete product ${prod.name}`)}
                          onClick={() => handleDeleteProduct(prod.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
