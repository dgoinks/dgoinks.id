import { ArrowRight, FolderTree, Leaf, Package } from 'lucide-react';
import { useState } from 'react';
import type { AppRoute, ProductCategoryRecord, ProductRecord } from '../shared/ecosystem';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, LoadingState } from '../components/ui/StateViews';
import { useLocalizedCopy } from '../utils/languageContext';

interface CategoriesPageProps {
  categories: ProductCategoryRecord[];
  products: ProductRecord[];
  loading: boolean;
  onSelectCategory: (categorySlug: string) => void;
  onNavigate: (route: AppRoute) => void;
}

export function CategoriesPage({
  categories,
  products,
  loading,
  onSelectCategory,
  onNavigate,
}: CategoriesPageProps) {
  const { bi } = useLocalizedCopy();
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const activeCategories = categories.filter((c) => c.isActive !== false);

  const countProductsInCategory = (cat: ProductCategoryRecord) =>
    products.filter(
      (p) =>
        p.categoryId === cat.id ||
        (p.categorySlug && p.categorySlug.toLowerCase() === cat.slug.toLowerCase())
    ).length;

  return (
    <div className="bg-[#F8FAF8] min-h-[75vh] py-8 sm:py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
              {bi('Direktori Kategori Produk', 'Product Category Directory')}
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#171A18]">
              {bi('Kategori Produk DGOINKS', 'DGOINKS Product Categories')}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#68716B]">
              {bi(
                'Pilih kategori untuk menjelajahi produk alami PT AINK JAYA SEJAHTERA sesuai kebutuhan harian Anda.',
                'Choose a category to explore official PT AINK JAYA SEJAHTERA natural products.'
              )}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => onNavigate('products')}>
            <span>{bi('Lihat Semua Produk', 'View All Products')}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-7">
          {loading ? (
            <LoadingState rows={4} />
          ) : activeCategories.length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {activeCategories.map((cat) => {
                const count = countProductsInCategory(cat);
                const imgOk = Boolean(cat.imageUrl && !failedImages[cat.imageUrl]);
                return (
                  <Card
                    key={cat.id}
                    padding="md"
                    className="flex flex-col justify-between transition-all hover:border-[#8FD85B] hover:shadow-[0_10px_28px_rgba(23,75,61,0.08)]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[14px] border border-[#E7EBE8] bg-[#EAF6E5] flex items-center justify-center text-[#174B3D]">
                          {imgOk && cat.imageUrl ? (
                            <img
                              src={cat.imageUrl}
                              alt={cat.name}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImages((prev) => ({ ...prev, [cat.imageUrl!]: true }))
                              }
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Leaf className="h-6 w-6" aria-hidden="true" />
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-[10px] bg-[#EAF6E5] px-2.5 py-1 text-xs font-semibold text-[#174B3D] tabular-nums">
                          <Package className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {count} {bi('Produk', count === 1 ? 'Product' : 'Products')}
                          </span>
                        </span>
                      </div>

                      <h2 className="mt-4 font-display text-lg font-bold text-[#171A18]">
                        {cat.name}
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-[#68716B]">
                        {cat.description ||
                          bi(
                            'Koleksi produk resmi PT AINK JAYA SEJAHTERA pada kategori ini.',
                            'Official PT AINK JAYA SEJAHTERA product assortment in this category.'
                          )}
                      </p>
                    </div>

                    <div className="mt-5 pt-4 border-t border-[#E7EBE8]">
                      <Button
                        variant="secondary"
                        size="sm"
                        fullWidth
                        onClick={() => onSelectCategory(cat.slug)}
                      >
                        <span>{bi('Lihat Produk di Kategori Ini', 'Browse Category Products')}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={<FolderTree className="h-6 w-6" aria-hidden="true" />}
              title={bi('Belum Ada Kategori Aktif', 'No Active Categories')}
              description={bi(
                'Kategori produk resmi belum dipublikasikan oleh admin PT AINK JAYA SEJAHTERA.',
                'Official product categories have not been published by PT AINK JAYA SEJAHTERA yet.'
              )}
              action={
                <Button variant="primary" onClick={() => onNavigate('products')}>
                  {bi('Buka Semua Produk', 'Open All Products')}
                </Button>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
