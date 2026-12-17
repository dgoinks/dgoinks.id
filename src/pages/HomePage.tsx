import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Compass,
  FolderTree,
  Globe2,
  HeartHandshake,
  Leaf,
  MapPin,
  Package,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
  Truck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  AppRoute,
  FaqRecord,
  HomepageBannerRecord,
  ProductCategoryRecord,
  ProductRecord,
  PublicHubLocationRecord,
  PublicPartnerLocation,
  WebsiteSectionContent,
} from '../shared/ecosystem';
import { DEFAULT_HOMEPAGE_CMS_SECTIONS } from '../shared/publicWebsite';
import { FaqAccordion } from '../components/FaqAccordion';
import { ProductCard } from '../components/ProductCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, LoadingState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { getBaselinePlatformFaqs } from '../shared/ecosystem';
import { useLocalizedCopy } from '../utils/languageContext';

interface HomePageProps {
  onNavigate: (route: AppRoute) => void;
  onSearchProducts: (query: string) => void;
  onSelectCategory: (categorySlug: string) => void;
  onSelectProduct: (product: ProductRecord) => void;
  onAddToCart?: (product: ProductRecord) => void;
  isWishlisted?: (productId: string, variantId?: string | null) => boolean;
  onToggleWishlist?: (product: ProductRecord) => void;
  banners?: HomepageBannerRecord[];
  sections?: Record<string, WebsiteSectionContent>;
  categories?: ProductCategoryRecord[];
  featuredProducts?: ProductRecord[];
  newestProducts?: ProductRecord[];
  products: ProductRecord[];
  productsLoading: boolean;
  publicHubs?: PublicHubLocationRecord[];
  locations: PublicPartnerLocation[];
  dbFaqs: FaqRecord[];
  dbConfigured: boolean;
  tursoConnected: boolean;
}

const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_dgoinks_ecosystem_1794788167345.jpg';

const COMMITMENT_ICONS: Record<string, typeof Leaf> = {
  natural: Leaf,
  halal: ShieldCheck,
  quality: Sparkles,
  sustainable: HeartHandshake,
};

export function HomePage({
  onNavigate,
  onSearchProducts,
  onSelectCategory,
  onSelectProduct,
  onAddToCart,
  isWishlisted,
  onToggleWishlist,
  banners = [],
  sections,
  categories = [],
  featuredProducts: featuredFromApi,
  newestProducts: newestFromApi,
  products,
  productsLoading,
  publicHubs = [],
  locations,
  dbFaqs,
}: HomePageProps) {
  const { language, bi } = useLocalizedCopy();
  const [quickSearch, setQuickSearch] = useState('');
  const [bannerIndex, setBannerIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const activeBanners = useMemo(
    () => banners.filter((b) => b.isActive !== false && b.placement !== 'promo_strip'),
    [banners]
  );

  useEffect(() => {
    if (bannerIndex >= activeBanners.length && activeBanners.length > 0) {
      setBannerIndex(0);
    }
  }, [activeBanners.length, bannerIndex]);

  useEffect(() => {
    if (activeBanners.length <= 1) return;
    const timer = window.setInterval(() => {
      setBannerIndex((prev) => (prev + 1) % activeBanners.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [activeBanners.length]);

  const heroSection = sections?.homepage_hero ?? {
    sectionKey: 'homepage_hero',
    title: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_hero.title,
    subtitle: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_hero.subtitle,
    body: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_hero.body,
    isPublished: true,
  };
  const commitmentsSection = sections?.homepage_commitments ?? {
    sectionKey: 'homepage_commitments',
    title: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_commitments.title,
    subtitle: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_commitments.subtitle,
    body: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_commitments.body,
    isPublished: true,
  };
  const hubInfoSection = sections?.homepage_hub_info ?? {
    sectionKey: 'homepage_hub_info',
    title: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_hub_info.title,
    subtitle: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_hub_info.subtitle,
    body: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_hub_info.body,
    isPublished: true,
  };
  const storySection = sections?.homepage_story ?? {
    sectionKey: 'homepage_story',
    title: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_story.title,
    subtitle: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_story.subtitle,
    body: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_story.body,
    isPublished: true,
  };
  const memberCtaSection = sections?.homepage_member_cta ?? {
    sectionKey: 'homepage_member_cta',
    title: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_member_cta.title,
    subtitle: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_member_cta.subtitle,
    body: DEFAULT_HOMEPAGE_CMS_SECTIONS.homepage_member_cta.body,
    isPublished: true,
  };

  const currentBanner = activeBanners.length > 0 ? activeBanners[bannerIndex % activeBanners.length] : null;
  const heroImageUrl = currentBanner?.imageUrl || DEFAULT_HERO_IMAGE;
  const heroEyebrow =
    currentBanner?.eyebrow ||
    String((heroSection.body as Record<string, unknown>)?.eyebrow ?? 'DGOINKS — Natural Goodness');
  const heroTitle = currentBanner?.title || heroSection.title || 'Kebaikan Alami DGOINKS';
  const heroSubtitle = currentBanner?.subtitle || heroSection.subtitle || '';
  const heroCtaLabel =
    currentBanner?.ctaLabel ||
    String((heroSection.body as Record<string, unknown>)?.ctaLabel ?? bi('Belanja Sekarang', 'Shop Now'));

  const handleHeroCta = () => {
    const href = currentBanner?.ctaHref?.trim() || '#products';
    if (href.includes('categories')) return onNavigate('categories');
    if (href.includes('locations') || href.includes('hub')) return onNavigate('locations');
    if (href.includes('commitment')) return onNavigate('commitment');
    if (href.includes('about')) return onNavigate('about');
    if (href.includes('register')) return onNavigate('register');
    return onNavigate('products');
  };

  const activeCategories = categories.filter((c) => c.isActive !== false);
  const featuredList = useMemo(() => {
    if (featuredFromApi && featuredFromApi.length > 0) return featuredFromApi.slice(0, 4);
    return products.filter((p) => p.isFeatured).slice(0, 4);
  }, [featuredFromApi, products]);

  const newestList = useMemo(() => {
    if (newestFromApi && newestFromApi.length > 0) return newestFromApi.slice(0, 4);
    return [...products]
      .sort((a, b) => {
        const at = a.createdAt ? Date.parse(a.createdAt) : 0;
        const bt = b.createdAt ? Date.parse(b.createdAt) : 0;
        return bt !== at ? bt - at : a.name.localeCompare(b.name);
      })
      .slice(0, 4);
  }, [newestFromApi, products]);

  const commitmentItems = Array.isArray((commitmentsSection.body as Record<string, unknown>)?.items)
    ? ((commitmentsSection.body as Record<string, unknown>).items as Array<{
        code?: string;
        title?: string;
        description?: string;
      }>)
    : [];

  const hubHighlights = Array.isArray((hubInfoSection.body as Record<string, unknown>)?.highlights)
    ? ((hubInfoSection.body as Record<string, unknown>).highlights as string[])
    : [];

  const storyParagraphs = Array.isArray((storySection.body as Record<string, unknown>)?.paragraphs)
    ? ((storySection.body as Record<string, unknown>).paragraphs as string[])
    : [];

  const displayHubs =
    publicHubs.length > 0
      ? publicHubs.slice(0, 3)
      : locations
          .filter((l) => l.partnerTier === 'dgoinks_hub')
          .slice(0, 3)
          .map((l) => ({
            ...l,
            partnerTier: 'dgoinks_hub' as const,
            supportsPickup: true,
            supportsLocalDelivery: true,
            warehouseName: null,
            availableSkuCount: 0,
          }));

  const previewFaqs = (dbFaqs.length > 0 ? dbFaqs : getBaselinePlatformFaqs(language)).slice(0, 3);

  const handleQuickSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchProducts(quickSearch.trim());
  };

  return (
    <div className="bg-[#F8FAF8]">
      {/* Mobile-First Top Quick Search & Filter Trigger Bar */}
      <section className="border-b border-[#E7EBE8] bg-[#FFFFFF] py-3.5 sm:py-4">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <form onSubmit={handleQuickSearchSubmit} className="flex items-center gap-2.5">
            <div className="relative flex-1">
              <label htmlFor="home-quick-search" className="sr-only">
                {bi('Cari produk alami DGOINKS', 'Search DGOINKS natural products')}
              </label>
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
                aria-hidden="true"
              />
              <input
                id="home-quick-search"
                type="search"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder={bi(
                  'Cari produk alami, bahan herbal, atau kategori...',
                  'Search natural products, ingredients, or categories...'
                )}
                className="h-11 w-full rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] pl-10 pr-4 text-sm text-[#171A18] placeholder:text-[#68716B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D]"
              />
            </div>
            <button
              type="button"
              onClick={() => onSearchProducts(quickSearch.trim())}
              aria-label={bi('Buka filter katalog produk', 'Open product catalog filter')}
              className="inline-flex h-11 w-11 sm:w-auto sm:px-4 items-center justify-center gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#EAF6E5] text-sm font-semibold text-[#174B3D] hover:bg-[#DCF0D4] transition-colors cursor-pointer shrink-0"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{bi('Filter', 'Filter')}</span>
            </button>
          </form>
        </div>
      </section>

      {/* Section 1: Hero & Interactive Banner Carousel */}
      <section className="border-b border-[#E7EBE8] bg-[#FFFFFF] py-5 sm:py-9">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-[24px] border border-[#E7EBE8] bg-gradient-to-br from-[#EAF6E5] via-[#F8FAF8] to-[#FFFFFF] shadow-[0_8px_28px_rgba(23,75,61,0.06)]">
            <div className="grid items-stretch lg:grid-cols-12">
              <div className="flex flex-col justify-center p-5 sm:p-8 lg:col-span-7 lg:p-11">
                <p className="inline-flex w-fit items-center gap-1.5 rounded-[10px] bg-[#FFFFFF] border border-[#8FD85B]/55 px-3 py-1 text-xs font-bold text-[#174B3D]">
                  <Leaf className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                  <span>{heroEyebrow}</span>
                </p>

                <h1
                  className="mt-3.5 font-display font-bold tracking-tight text-[#171A18]"
                  style={{ fontSize: 'clamp(1.7rem, 3.3vw, 2.85rem)', lineHeight: 1.12 }}
                >
                  {heroTitle}
                </h1>

                <p className="mt-3 max-w-xl text-sm sm:text-base leading-relaxed text-[#68716B]">
                  {heroSubtitle}
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Button variant="deep" size="lg" onClick={handleHeroCta}>
                    <span>{heroCtaLabel}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button variant="outline" size="md" onClick={() => onNavigate('commitment')}>
                    <span>{bi('Keunggulan & Komitmen', 'Our Commitments')}</span>
                  </Button>
                </div>

                {activeBanners.length > 1 ? (
                  <div className="mt-6 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setBannerIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length)
                      }
                      aria-label={bi('Banner sebelumnya', 'Previous banner')}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#FFFFFF] text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <div className="flex items-center gap-1.5">
                      {activeBanners.map((b, idx) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setBannerIndex(idx)}
                          aria-label={`Banner ${idx + 1}`}
                          className={`h-2 rounded-full transition-all cursor-pointer ${
                            idx === bannerIndex ? 'w-6 bg-[#174B3D]' : 'w-2 bg-[#E7EBE8]'
                          }`}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setBannerIndex((prev) => (prev + 1) % activeBanners.length)}
                      aria-label={bi('Banner berikutnya', 'Next banner')}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#FFFFFF] text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="relative min-h-[220px] sm:min-h-[290px] lg:col-span-5 bg-[#EAF6E5]">
                {!failedImages[heroImageUrl] ? (
                  <img
                    src={heroImageUrl}
                    alt={heroTitle}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [heroImageUrl]: true }))
                    }
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full min-h-[220px] flex-col items-center justify-center p-8 text-center">
                    <Leaf className="h-12 w-12 text-[#174B3D]" aria-hidden="true" />
                    <p className="mt-2 font-display text-sm font-bold text-[#174B3D]">
                      DGOINKS · Natural Goodness
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Kategori Produk */}
      <section className="border-b border-[#E7EBE8] bg-[#F8FAF8] py-7 sm:py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg sm:text-2xl font-bold text-[#171A18]">
                {bi('Kategori Produk', 'Product Categories')}
              </h2>
              <p className="text-xs sm:text-sm text-[#68716B]">
                {bi('Pilih kategori produk resmi DGOINKS.', 'Select an official DGOINKS category.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('categories')}
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#174B3D] hover:underline cursor-pointer shrink-0"
            >
              <span>{bi('Lihat Semua', 'View All')}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {activeCategories.length > 0 ? (
            <div className="mt-4 flex gap-3 overflow-x-auto pb-1 no-scrollbar sm:grid sm:grid-cols-3 lg:grid-cols-6 sm:overflow-visible">
              {activeCategories.slice(0, 6).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onSelectCategory(cat.slug)}
                  className="flex min-w-[146px] sm:min-w-0 items-center gap-2.5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] px-3.5 py-3 text-left transition-all hover:border-[#8FD85B] hover:bg-[#EAF6E5]/50 cursor-pointer shrink-0"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#EAF6E5] text-[#174B3D] overflow-hidden">
                    {cat.imageUrl && !failedImages[cat.imageUrl] ? (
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
                      <FolderTree className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-display text-xs sm:text-sm font-bold text-[#171A18]">
                      {cat.name}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] px-4 py-3 text-xs text-[#68716B]">
              {bi(
                'Kategori produk resmi sedang disiapkan oleh Admin PT AINK JAYA SEJAHTERA.',
                'Official product categories are being prepared by PT AINK JAYA SEJAHTERA.'
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Produk Unggulan */}
      <section className="border-b border-[#E7EBE8] bg-[#FFFFFF] py-9 sm:py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                {bi('Kurasi Resmi Perusahaan', 'Company Curated Selection')}
              </p>
              <h2 className="mt-1 font-display text-xl sm:text-2xl font-bold text-[#171A18]">
                {bi('Produk Unggulan', 'Featured Products')}
              </h2>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate('products')}>
              <span>{bi('Lihat Semua Produk', 'Browse All Products')}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="mt-6">
            {productsLoading ? (
              <LoadingState rows={3} />
            ) : featuredList.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {featuredList.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onSelect={onSelectProduct}
                    onAddToCart={onAddToCart}
                    isWishlisted={Boolean(isWishlisted?.(product.id, null))}
                    onToggleWishlist={onToggleWishlist}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                title={bi('Belum Ada Produk Unggulan Ditandai', 'No Featured Products Highlighted Yet')}
                description={bi(
                  'Produk yang ditandai sebagai Produk Unggulan oleh admin di katalog resmi akan tampil otomatis di sini.',
                  'Products marked as Featured by Admin in the official catalog will automatically appear here.'
                )}
                action={
                  <Button variant="secondary" size="sm" onClick={() => onNavigate('products')}>
                    {bi('Buka Semua Produk', 'Open All Products')}
                  </Button>
                }
              />
            )}
          </div>
        </div>
      </section>

      {/* Section 4: Produk Terbaru */}
      {newestList.length > 0 ? (
        <section className="border-b border-[#E7EBE8] bg-[#F8FAF8] py-9 sm:py-12">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                  {bi('Rilis Katalog Terkini', 'Latest Catalog Releases')}
                </p>
                <h2 className="mt-1 font-display text-xl sm:text-2xl font-bold text-[#171A18]">
                  {bi('Produk Terbaru', 'Newest Products')}
                </h2>
              </div>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('products')}>
                <span>{bi('Jelajahi Katalog', 'Explore Catalog')}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {newestList.map((product) => (
                <ProductCard
                  key={`newest-${product.id}`}
                  product={product}
                  onSelect={onSelectProduct}
                  onAddToCart={onAddToCart}
                  isWishlisted={Boolean(isWishlisted?.(product.id, null))}
                  onToggleWishlist={onToggleWishlist}
                />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* Section 5: Keunggulan & Komitmen DGOINKS */}
      <section className="border-b border-[#E7EBE8] bg-[#FFFFFF] py-10 sm:py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                {bi('Standar Merek DGOINKS', 'DGOINKS Brand Standards')}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#171A18]">
                {commitmentsSection.title || bi('Keunggulan & Komitmen DGOINKS', 'DGOINKS Commitments')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#68716B]">
                {commitmentsSection.subtitle}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate('commitment')}>
              <span>{bi('Pelajari Selengkapnya', 'Read Full Commitment')}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {commitmentItems.map((item, idx) => {
              const Icon = COMMITMENT_ICONS[item.code ?? 'natural'] ?? Leaf;
              return (
                <Card key={item.title ?? idx} padding="md" surface="offwhite">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-3.5 font-display text-base font-bold text-[#171A18]">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-[#68716B]">
                    {item.description}
                  </p>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 6: Jaringan Resmi DGOINKS HUB */}
      <section className="border-b border-[#E7EBE8] bg-[#EAF6E5]/55 py-10 sm:py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                {bi('Pemenuhan Lokal Terpercaya', 'Trusted Local Fulfillment')}
              </p>
              <h2 className="font-display text-2xl font-bold text-[#171A18]">
                {hubInfoSection.title}
              </h2>
              <p className="text-sm leading-relaxed text-[#68716B]">
                {hubInfoSection.subtitle}
              </p>
              {hubHighlights.length > 0 ? (
                <ul className="space-y-2 text-xs sm:text-sm text-[#171A18]">
                  {hubHighlights.map((line, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#174B3D]" aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="pt-2">
                <Button variant="deep" size="sm" onClick={() => onNavigate('locations')}>
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Lihat Direktori DGOINKS HUB', 'View DGOINKS HUB Directory')}</span>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-7">
              {displayHubs.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {displayHubs.map((hub) => (
                    <Card key={hub.id} padding="md" surface="white">
                      <StatusBadge tone="success" label="DGOINKS HUB" />
                      <h3 className="mt-3 font-display text-sm font-bold text-[#171A18]">
                        {hub.businessName}
                      </h3>
                      <p className="mt-1 text-xs text-[#68716B]">{hub.cityProvince}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                        {hub.supportsPickup ? (
                          <span className="inline-flex items-center gap-1 rounded-[8px] bg-[#EAF6E5] px-2 py-0.5 font-medium text-[#174B3D]">
                            <Store className="h-3 w-3" aria-hidden="true" />
                            Pickup
                          </span>
                        ) : null}
                        {hub.supportsLocalDelivery ? (
                          <span className="inline-flex items-center gap-1 rounded-[8px] border border-[#E7EBE8] px-2 py-0.5 text-[#171A18]">
                            <Truck className="h-3 w-3 text-[#174B3D]" aria-hidden="true" />
                            Antar Lokal
                          </span>
                        ) : null}
                        {hub.availableSkuCount > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-[8px] bg-[#F8FAF8] border border-[#E7EBE8] px-2 py-0.5 font-semibold text-[#174B3D]">
                            <Package className="h-3 w-3" aria-hidden="true" />
                            {hub.availableSkuCount} SKU
                          </span>
                        ) : null}
                      </div>
                    </Card>
                  ))}
                </div>
              ) : (
                <Card padding="lg" surface="white">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
                      <Compass className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold text-[#171A18]">
                        {bi('Jaringan DGOINKS HUB Siap Tumbuh', 'DGOINKS HUB Network Ready')}
                      </h3>
                      <p className="mt-1 text-xs sm:text-sm leading-relaxed text-[#68716B]">
                        {bi(
                          'Titik layanan DGOINKS HUB terverifikasi yang menyetujui penayangan publik akan muncul otomatis di sini beserta ketersediaan stok lokalnya.',
                          'Approved public DGOINKS HUB locations and live stock counts appear here automatically once verified.'
                        )}
                      </p>
                    </div>
                  </div>
                </Card>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Cerita Brand + Member/Kemitraan CTA */}
      <section className="border-b border-[#E7EBE8] bg-[#FFFFFF] py-10 sm:py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="grid gap-6 lg:grid-cols-12 items-center">
            <Card className="lg:col-span-6" padding="lg" surface="offwhite">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                <Globe2 className="h-4 w-4" aria-hidden="true" />
                <span>PT AINK JAYA SEJAHTERA</span>
              </div>
              <h2 className="mt-2 font-display text-2xl font-bold text-[#171A18]">
                {storySection.title}
              </h2>
              <p className="mt-1.5 text-sm font-medium text-[#174B3D]">{storySection.subtitle}</p>
              <div className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#68716B]">
                {storyParagraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
              <div className="mt-5">
                <Button variant="outline" size="sm" onClick={() => onNavigate('about')}>
                  <span>{bi('Tentang DGOINKS', 'About DGOINKS')}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </Card>

            <div className="lg:col-span-6 rounded-[24px] bg-[#174B3D] p-6 sm:p-9 text-[#FFFFFF] shadow-[0_14px_34px_rgba(23,75,61,0.16)]">
              <p className="inline-block rounded-[8px] bg-[#8FD85B] px-2.5 py-1 text-xs font-bold text-[#171A18]">
                {bi('Ekosistem Member & Mitra', 'Member & Partner Ecosystem')}
              </p>
              <h2 className="mt-3 font-display text-2xl sm:text-3xl font-bold text-[#FFFFFF]">
                {memberCtaSection.title}
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#EAF6E5]">
                {memberCtaSection.subtitle}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button variant="primary" size="md" onClick={() => onNavigate('register')}>
                  <span>{bi('Daftar Akun Member', 'Register Member Account')}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  className="border-[#EAF6E5]/35 bg-transparent text-[#FFFFFF] hover:bg-[#FFFFFF]/10"
                  onClick={() => onNavigate('partnership')}
                >
                  <span>{bi('Pelajari Kemitraan', 'Partnership Info')}</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Preview FAQ & Quick Policy Links */}
          <div className="grid gap-6 lg:grid-cols-12 pt-4">
            <div className="lg:col-span-5 flex flex-col justify-between space-y-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                  {bi('Bantuan & Kebijakan Resmi', 'Help & Official Policies')}
                </p>
                <h2 className="mt-1 font-display text-xl font-bold text-[#171A18]">
                  {bi('Pertanyaan Umum & Informasi Layanan', 'FAQ & Service Policies')}
                </h2>
                <p className="mt-2 text-sm text-[#68716B]">
                  {bi(
                    'Akses panduan pemesanan, kebijakan privasi, pengiriman, serta pengembalian produk secara transparan.',
                    'Access clear ordering guidance, privacy, shipping, and return policies.'
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => onNavigate('faq')}>
                  {bi('Bantuan & FAQ', 'Help & FAQ')}
                </Button>
                <Button variant="outline" size="sm" onClick={() => onNavigate('contact')}>
                  {bi('Hubungi Kami', 'Contact Us')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onNavigate('privacy')}>
                  {bi('Kebijakan Privasi', 'Privacy Policy')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onNavigate('terms')}>
                  {bi('Syarat & Ketentuan', 'Terms & Conditions')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onNavigate('shipping-policy')}>
                  {bi('Pengiriman', 'Shipping')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onNavigate('return-policy')}>
                  {bi('Pengembalian', 'Returns')}
                </Button>
              </div>
            </div>
            <div className="lg:col-span-7">
              <FaqAccordion items={previewFaqs} />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
