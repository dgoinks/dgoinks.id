import { ArrowRight, Box, ClipboardList, Globe2, Leaf, ShieldCheck, Thermometer } from 'lucide-react';
import type { AppRoute, ProductRecord } from '../shared/ecosystem';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/StateViews';
import { useLocalizedCopy } from '../utils/languageContext';

interface IngredientsPageProps {
  products: ProductRecord[];
  onSelectProduct: (product: ProductRecord) => void;
  onNavigate: (route: AppRoute) => void;
}

export function IngredientsPage({
  products,
  onSelectProduct,
  onNavigate,
}: IngredientsPageProps) {
  const { bi } = useLocalizedCopy();

  const documentationStandards = [
    {
      title: bi('Komposisi Bahan Produk', 'Product Ingredients'),
      detail: bi(
        'Daftar lengkap bahan alami dan herbal pada setiap formulasi—diterbitkan langsung dari data katalog terverifikasi.',
        'Clear listing of natural and botanical ingredients included in each formulation—published strictly from verified catalog records.'
      ),
      Icon: Leaf,
    },
    {
      title: bi('Informasi Nilai Gizi', 'Nutritional Information'),
      detail: bi(
        'Ditampilkan apabila berlaku dan telah terverifikasi pada produk konsumsi, tanpa data rekaan atau perkiraan.',
        'Displayed whenever applicable and verified for consumable products, with zero guessed or synthetic nutrition tables.'
      ),
      Icon: ClipboardList,
    },
    {
      title: bi('Manfaat & Penggunaan Terverifikasi', 'Verified Benefits & Intended Use'),
      detail: bi(
        'Penjelasan jujur dan mudah dipahami mengenai manfaat harian produk tanpa klaim medis yang berlebihan.',
        'Plain, honest explanation of everyday wellness or household use without unsupported medical or therapeutic claims.'
      ),
      Icon: ShieldCheck,
    },
    {
      title: bi('Petunjuk Penyimpanan', 'Storage Instructions'),
      detail: bi(
        'Panduan praktis suhu ruang, cahaya, dan penutupan kemasan untuk menjaga mutu alami dari Hub hingga rumah pelanggan.',
        'Practical temperature, light, and sealing guidance to preserve natural quality from DGOINKS Hub to customer homes.'
      ),
      Icon: Thermometer,
    },
    {
      title: bi('Spesifikasi Kemasan', 'Product Packaging'),
      detail: bi(
        'Ukuran satuan, keterangan bahan wadah, serta segel pelindung yang dirancang untuk distribusi aman dan minim limbah.',
        'Unit sizing, container material notes, and protective sealing details designed for safe distribution and minimal waste.'
      ),
      Icon: Box,
    },
    {
      title: bi('Asal Produk & Bahan Baku', 'Product Origin'),
      detail: bi(
        'Catatan asal daerah dan sumber bahan baku sesuai dokumentasi pasokan resmi PT AINK JAYA SEJAHTERA.',
        'Origin and sourcing region notes recorded when verified by PT AINK JAYA SEJAHTERA supply documentation.'
      ),
      Icon: Globe2,
    },
  ];

  const documentedProducts = products.filter(
    (p) => p.naturalIngredients || p.verifiedBenefits || p.storageInstructions
  );

  return (
    <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <p className="text-sm font-semibold text-[#28643B]">
            {bi('Kandungan & Transparansi Mutu', 'Ingredients & Quality Transparency')}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#17211B] sm:text-4xl">
            {bi(
              'Kandungan Alami yang Jujur & Standar Mutu Produk',
              'Honest Natural Ingredients & Product Standards'
            )}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#5A695E]">
            {bi(
              'PT AINK JAYA SEJAHTERA menyusun informasi produk berdasarkan kejelasan bahan, prinsip halal dan thoyyib, serta dokumentasi terverifikasi—tanpa klaim medis berlebihan maupun angka gizi rekaan.',
              'PT AINK JAYA SEJAHTERA structures product information around clarity, halal and thoyyib principles, and verified documentation—never making unsupported medical claims or inventing nutritional figures.'
            )}
          </p>
        </div>

        {/* 6 Documentation Pillars */}
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {documentationStandards.map(({ title, detail, Icon }) => (
            <Card key={title} padding="md">
              <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-4 font-display text-base font-bold text-[#17211B]">{title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5A695E]">{detail}</p>
            </Card>
          ))}
        </div>

        {/* Published Product Ingredient Records */}
        <div className="mt-12">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#17211B]">
                {bi('Catatan Kandungan Produk Resmi', 'Published Product Ingredient Records')}
              </h2>
              <p className="mt-1 text-sm text-[#5A695E]">
                {bi(
                  'Dimuat langsung dari catatan produk resmi DGOINKS yang terverifikasi.',
                  'Loaded directly from verified official DGOINKS product records.'
                )}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate('products')}>
              <span>{bi('Buka Katalog Lengkap', 'Open Full Catalog')}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="mt-6">
            {documentedProducts.length > 0 ? (
              <div className="grid gap-5 md:grid-cols-2">
                {documentedProducts.map((product) => (
                  <Card key={product.id} padding="md">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#28643B]">
                          {product.categoryName ?? bi('Produk', 'Product')}
                          {product.originInfo
                            ? ` · ${bi('Asal', 'Origin')}: ${product.originInfo}`
                            : ''}
                        </p>
                        <h3 className="mt-1 font-display text-lg font-bold text-[#17211B]">
                          {product.name}
                        </h3>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => onSelectProduct(product)}>
                        {bi('Lihat Detail', 'View Details')}
                      </Button>
                    </div>
                    <dl className="mt-4 space-y-2.5 border-t border-[#DCE8D0] pt-4 text-xs">
                      {product.naturalIngredients ? (
                        <div>
                          <dt className="font-semibold text-[#17211B]">
                            {bi('Komposisi Alami', 'Ingredients')}
                          </dt>
                          <dd className="mt-0.5 text-[#5A695E]">{product.naturalIngredients}</dd>
                        </div>
                      ) : null}
                      {product.verifiedBenefits ? (
                        <div>
                          <dt className="font-semibold text-[#17211B]">
                            {bi('Manfaat Terverifikasi', 'Verified Benefits')}
                          </dt>
                          <dd className="mt-0.5 text-[#5A695E]">{product.verifiedBenefits}</dd>
                        </div>
                      ) : null}
                      {product.storageInstructions ? (
                        <div>
                          <dt className="font-semibold text-[#17211B]">
                            {bi('Penyimpanan', 'Storage')}
                          </dt>
                          <dd className="mt-0.5 text-[#5A695E]">{product.storageInstructions}</dd>
                        </div>
                      ) : null}
                    </dl>
                  </Card>
                ))}
              </div>
            ) : (
              <EmptyState
                title={bi('Belum Ada Lembar Kandungan Produk', 'No Published Ingredient Sheets Yet')}
                description={bi(
                  'Saat PT AINK JAYA SEJAHTERA menerbitkan produk dengan komposisi alami, catatan gizi, dan panduan penyimpanan, ringkasannya akan tampil otomatis di sini.',
                  'When PT AINK JAYA SEJAHTERA publishes products with verified ingredients, nutrition notes, and storage guidance, their summaries appear here automatically.'
                )}
                action={
                  <Button variant="primary" onClick={() => onNavigate('products')}>
                    {bi('Jelajahi Katalog Produk', 'Browse Product Catalog')}
                  </Button>
                }
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
