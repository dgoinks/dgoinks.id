import {
  ArrowRight,
  Box,
  CheckCircle2,
  ClipboardList,
  Globe2,
  HeartHandshake,
  HelpCircle,
  Leaf,
  MapPin,
  MessageCircle,
  Search,
  ShieldCheck,
  Thermometer,
} from 'lucide-react';
import {
  formatPartnerTierLabel,
  getBaselinePlatformFaqs,
  type AppRoute,
  type FaqRecord,
  type ProductRecord,
  type PublicPartnerLocation,
} from '../shared/ecosystem';
import { getSiteTranslations, type LanguageCode } from '../shared/i18n';
import { EcosystemDiagram } from '../components/EcosystemDiagram';
import { FaqAccordion } from '../components/FaqAccordion';
import { HeroSection } from '../components/HeroSection';
import { ProductCard } from '../components/ProductCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, LoadingState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';

interface HomePageProps {
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onNavigate: (route: AppRoute) => void;
  onSelectProduct: (product: ProductRecord) => void;
  onAddToCart?: (product: ProductRecord) => void;
  isWishlisted?: (productId: string, variantId?: string | null) => boolean;
  onToggleWishlist?: (product: ProductRecord) => void;
  products: ProductRecord[];
  productsLoading: boolean;
  locations: PublicPartnerLocation[];
  dbFaqs: FaqRecord[];
  dbConfigured: boolean;
  tursoConnected: boolean;
}

const PHILOSOPHY_ICONS = [Leaf, ShieldCheck, CheckCircle2, HeartHandshake, Globe2];
const STANDARD_ICONS = [Leaf, ClipboardList, ShieldCheck, Thermometer, Box, Globe2];

export function HomePage({
  language,
  onChangeLanguage,
  onNavigate,
  onSelectProduct,
  onAddToCart,
  isWishlisted,
  onToggleWishlist,
  products,
  productsLoading,
  locations,
  dbFaqs,
  dbConfigured,
  tursoConnected,
}: HomePageProps) {
  const featuredProducts = products.slice(0, 3);
  const previewFaqs = (dbFaqs.length > 0 ? dbFaqs : getBaselinePlatformFaqs(language)).slice(0, 3);
  const t = getSiteTranslations(language).home;

  const quickContainers: Array<{
    route: AppRoute;
    title: string;
    subtitle: string;
    bg: string;
    border: string;
    iconBg: string;
    iconColor: string;
    Icon: typeof Leaf;
  }> = [
    {
      route: 'products',
      title: language === 'id' ? 'Katalog Produk' : 'Product Catalog',
      subtitle: language === 'id' ? 'Formula & harga resmi' : 'Formulations & prices',
      bg: 'bg-[#FFFFFF]',
      border: 'border-[#DCE8D0] hover:border-[#75B843]',
      iconBg: 'bg-[#DDF2C5]',
      iconColor: 'text-[#28643B]',
      Icon: Box,
    },
    {
      route: 'track',
      title: language === 'id' ? 'Cek Pesanan' : 'Track Order',
      subtitle: language === 'id' ? 'Resi & cetak struk' : 'Status & invoice print',
      bg: 'bg-[#ECF9FE]',
      border: 'border-[#63C6E8]/60 hover:border-[#63C6E8]',
      iconBg: 'bg-[#63C6E8]/35',
      iconColor: 'text-[#0E5A75]',
      Icon: Search,
    },
    {
      route: 'ingredients',
      title: language === 'id' ? 'Bahan & Mutu' : 'Ingredients',
      subtitle: language === 'id' ? 'Standar QC alami' : 'Natural QC standards',
      bg: 'bg-[#FFF5DD]/85',
      border: 'border-[#D8C49A] hover:border-[#75B843]',
      iconBg: 'bg-[#F2E96B]/65',
      iconColor: 'text-[#28643B]',
      Icon: Leaf,
    },
    {
      route: 'locations',
      title: language === 'id' ? 'Lokasi Hub' : 'Hub Locations',
      subtitle: language === 'id' ? 'Mitra & jaringan resmi' : 'Official hubs & outlets',
      bg: 'bg-[#FFFFFF]',
      border: 'border-[#DCE8D0] hover:border-[#4F9D45]',
      iconBg: 'bg-[#DDF2C5]',
      iconColor: 'text-[#4F9D45]',
      Icon: MapPin,
    },
  ];

  return (
    <div className="bg-[#FAFFF4]">
      {/* Section 2: Hero Container */}
      <HeroSection
        language={language}
        onChangeLanguage={onChangeLanguage}
        onNavigate={onNavigate}
      />

      {/* Elementor Quick Feature Container Bar */}
      <section className="border-b border-[#DCE8D0] bg-[#FAFFF4] py-5 sm:py-7">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            {quickContainers.map((tile) => {
              const Icon = tile.Icon;
              return (
                <button
                  key={tile.route}
                  type="button"
                  onClick={() => onNavigate(tile.route)}
                  className={`flex items-center gap-3 rounded-[18px] border p-3.5 sm:p-4 text-left transition-all duration-150 hover:-translate-y-0.5 cursor-pointer ${tile.bg} ${tile.border}`}
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${tile.iconBg} ${tile.iconColor}`}
                    aria-hidden="true"
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-display text-xs sm:text-sm font-bold text-[#17211B] truncate">
                      {tile.title}
                    </span>
                    <span className="block text-[11px] sm:text-xs text-[#5A695E] truncate">
                      {tile.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 3: Company Introduction Container (Soft Mint Band) */}
      <section className="border-b border-[#DCE8D0] bg-[#DDF2C5]/35 py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-[24px] border border-[#DCE8D0] bg-[#FFFFFF]/90 p-5 sm:p-8 shadow-[0_6px_24px_rgba(40,100,59,0.05)]">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="text-sm font-bold text-[#4F9D45]">{t.introEyebrow}</p>
                <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#17211B] sm:text-3xl">
                  {t.introTitle}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#5A695E] sm:text-base">
                  {t.introDescriptionPrefix}{' '}
                  <strong className="font-semibold text-[#28643B]">PT AINK JAYA SEJAHTERA</strong>{' '}
                  {t.introDescriptionSuffix}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('about')}>
                <span>{t.aboutButton}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="mt-7 flex gap-3.5 overflow-x-auto pb-1 snap-x snap-mandatory no-scrollbar sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-5">
              {t.philosophy.map(({ title, detail }, idx) => {
                const Icon = PHILOSOPHY_ICONS[idx] ?? Leaf;
                const isSky = idx === 2;
                const isWarm = idx === 4;
                return (
                  <Card
                    key={title}
                    padding="md"
                    surface={isWarm ? 'warm-cream' : isSky ? 'sky' : 'offwhite'}
                    className="min-w-[228px] shrink-0 snap-start sm:min-w-0"
                  >
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-[12px] ${
                        isSky
                          ? 'bg-[#63C6E8]/30 text-[#0E5A75]'
                          : isWarm
                            ? 'bg-[#F2E96B]/65 text-[#28643B]'
                            : 'bg-[#DDF2C5] text-[#28643B]'
                      }`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="mt-3.5 font-display text-sm font-bold text-[#17211B]">{title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#5A695E]">{detail}</p>
                  </Card>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Featured Products Container (Milk White Band + Lemon Accent) */}
      <section className="border-b border-[#DCE8D0] bg-[#FAFFF4] py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-[8px] bg-[#F2E96B]/65 px-2.5 py-1 text-xs font-bold text-[#28643B]">
                <span>{t.catalogEyebrow}</span>
              </div>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#17211B] sm:text-3xl">
                {t.catalogTitle}
              </h2>
            </div>
            <Button variant="primary" size="sm" onClick={() => onNavigate('products')}>
              <span>{t.exploreCatalog}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="mt-7 sm:mt-8">
            {productsLoading ? (
              <LoadingState rows={3} />
            ) : featuredProducts.length > 0 ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {featuredProducts.map((product) => (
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
                title={t.emptyProductsTitle}
                description={
                  tursoConnected ? t.emptyProductsDescConnected : t.emptyProductsDescPending
                }
                action={
                  <Button variant="secondary" onClick={() => onNavigate('products')}>
                    {t.openCatalogButton}
                  </Button>
                }
              />
            )}
          </div>
        </div>
      </section>

      {/* Section 5: Product Quality and Ingredients Container (Warm Cream + Champagne Gold Band) */}
      <section className="border-b border-[#D8C49A]/60 bg-[#FFF5DD]/65 py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              <p className="text-sm font-bold text-[#28643B]">{t.qualityEyebrow}</p>
              <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#17211B] sm:text-3xl">
                {t.qualityTitle}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#5A695E]">{t.qualityDescription}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate('ingredients')}>
              <span>{t.ingredientsButton}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="mt-7 sm:mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {t.standards.map(({ title, detail }, idx) => {
              const Icon = STANDARD_ICONS[idx] ?? Leaf;
              return (
                <Card
                  key={title}
                  padding="md"
                  className="border-[#D8C49A]/75 bg-[#FFFFFF]/95 hover:border-[#75B843]"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold text-[#17211B]">{title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#5A695E]">{detail}</p>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 6: Partnership Ecosystem Container (Sky Blue / Biru Langit Tint Band) */}
      <section className="border-b border-[#63C6E8]/35 bg-[#63C6E8]/12 py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <p className="text-sm font-bold text-[#0E5A75]">{t.ecosystemEyebrow}</p>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#17211B] sm:text-3xl">
              {t.ecosystemTitle}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5A695E] sm:text-base">
              {t.ecosystemDescription}
            </p>
          </div>

          <div className="mt-7 sm:mt-8">
            <EcosystemDiagram language={language} onNavigate={onNavigate} />
          </div>
        </div>
      </section>

      {/* Section 7: Partnership Call to Action Container (Deep Tea Green + Lime + Lemon Yellow) */}
      <section className="border-b border-[#DCE8D0] bg-[#FAFFF4] py-10 sm:py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-[26px] border border-[#28643B] bg-gradient-to-br from-[#28643B] via-[#28643B] to-[#1F4E2E] px-5 py-8 sm:px-10 sm:py-11 shadow-[0_14px_34px_rgba(40,100,59,0.18)]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#63C6E8]/20 blur-2xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-10 bottom-0 h-44 w-44 rounded-full bg-[#A8D92F]/18 blur-2xl"
            />
            <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl">
                <p className="inline-block rounded-[8px] bg-[#F2E96B] px-2.5 py-1 text-xs font-bold text-[#17211B]">
                  {t.ctaEyebrow}
                </p>
                <h2 className="mt-3 font-display text-2xl font-bold tracking-tight text-[#FAFFF4] sm:text-3xl">
                  {t.ctaTitle}
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-[#DDF2C5] sm:text-base">
                  {t.ctaDescription}
                </p>
              </div>
              <div className="shrink-0">
                <Button
                  variant="primary"
                  size="lg"
                  className="w-full sm:w-auto"
                  onClick={() => onNavigate('partnership')}
                >
                  <span>{t.ctaButton}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 8: Hub and Partner Locations Container */}
      <section className="border-b border-[#DCE8D0] bg-[#FFFFFF] py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-bold text-[#4F9D45]">{t.locationsEyebrow}</p>
              <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#17211B] sm:text-3xl">
                {t.locationsTitle}
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5A695E]">
                {t.locationsDescription}
              </p>
            </div>
            <Button variant="sky" size="sm" onClick={() => onNavigate('locations')}>
              <MapPin className="h-4 w-4" aria-hidden="true" />
              <span>{t.openLocationsButton}</span>
            </Button>
          </div>

          <div className="mt-7 sm:mt-8">
            {locations.length > 0 ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {locations.slice(0, 3).map((loc) => (
                  <Card key={loc.id} padding="md" surface="offwhite">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-[#17211B]">
                        {loc.businessName}
                      </h3>
                      <StatusBadge tone="success" label={formatPartnerTierLabel(loc.partnerTier, language)} />
                    </div>
                    <p className="mt-2 text-xs text-[#5A695E]">
                      {loc.publicAddress ? `${loc.publicAddress} · ` : ''}
                      {loc.cityProvince}
                    </p>
                    {loc.operatingHours ? (
                      <p className="mt-2 text-xs text-[#7F8D82]">{loc.operatingHours}</p>
                    ) : null}
                  </Card>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<MapPin className="h-6 w-6" aria-hidden="true" />}
                title={t.emptyLocationsTitle}
                description={
                  dbConfigured ? t.emptyLocationsDescConnected : t.emptyLocationsDescPending
                }
                action={
                  <Button variant="outline" onClick={() => onNavigate('locations')}>
                    {t.viewLocatorButton}
                  </Button>
                }
              />
            )}
          </div>
        </div>
      </section>

      {/* Section 9: Customer Service, Cek Pesanan & FAQ Container (Soft Mint Tint Band) */}
      <section className="bg-[#DDF2C5]/28 py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-5 flex flex-col justify-between">
              <div>
                <p className="text-sm font-bold text-[#28643B]">{t.supportEyebrow}</p>
                <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#17211B] sm:text-3xl">
                  {t.supportTitle}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#5A695E]">
                  {t.supportDescription}
                </p>

                <div className="mt-6 space-y-3 rounded-[18px] border border-[#D8C49A] bg-[#FFF5DD] p-5 text-xs text-[#5A695E]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#17211B]">{t.whatsappTitle}</span>
                    <StatusBadge tone="warning" label={t.whatsappBadge} />
                  </div>
                  <p>{t.whatsappDescription}</p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-2.5">
                <Button variant="primary" onClick={() => onNavigate('contact')}>
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{t.contactButton}</span>
                </Button>
                <Button variant="sky" onClick={() => onNavigate('track')}>
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>{language === 'id' ? 'Cara Cek Pesanan' : 'Track Order'}</span>
                </Button>
                <Button variant="outline" onClick={() => onNavigate('faq')}>
                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{t.allFaqsButton}</span>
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
