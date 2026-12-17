import { HelpCircle, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  filterFaqs,
  getBaselinePlatformFaqs,
  type AppRoute,
  type FaqRecord,
} from '../shared/ecosystem';
import { FaqAccordion } from '../components/FaqAccordion';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';

interface FaqPageProps {
  dbFaqs: FaqRecord[];
  onNavigate: (route: AppRoute) => void;
}

export function FaqPage({ dbFaqs, onNavigate }: FaqPageProps) {
  const { language, bi } = useLocalizedCopy();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');

  const usingDatabaseFaqs = dbFaqs.length > 0;
  const sourceFaqs = usingDatabaseFaqs ? dbFaqs : getBaselinePlatformFaqs(language);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(sourceFaqs.map((f) => f.category)));
    return ['all', ...unique];
  }, [sourceFaqs]);

  const filteredFaqs = useMemo(
    () => filterFaqs(sourceFaqs, query, activeCategory),
    [sourceFaqs, query, activeCategory]
  );

  return (
    <div className="bg-[#F8FAF8] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-[#174B3D]">
              {bi('Bantuan & Dukungan Pelanggan', 'Customer Help & Support')}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#171A18]">
              {bi('Bantuan dan Pertanyaan Umum (FAQ)', 'Help & Frequently Asked Questions')}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#68716B]">
              {bi(
                'Jawaban resmi seputar produk alami DGOINKS, pemesanan, DGOINKS HUB, serta tata kelola kemitraan PT AINK JAYA SEJAHTERA.',
                'Official answers regarding DGOINKS natural products, ordering, DGOINKS HUB, and partnership governance.'
              )}
            </p>
          </div>
          <StatusBadge
            tone={usingDatabaseFaqs ? 'success' : 'info'}
            label={
              usingDatabaseFaqs
                ? bi('Pembaruan Resmi DGOINKS', 'Official DGOINKS Updates')
                : bi('Standar Kebijakan Platform', 'Platform Policy Baseline')
            }
          />
        </div>

        {/* Search & Category Controls */}
        <Card className="mt-6" padding="sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <label htmlFor="faq-search-input" className="sr-only">
                {bi('Cari pertanyaan yang sering diajukan', 'Search frequently asked questions')}
              </label>
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
                aria-hidden="true"
              />
              <input
                id="faq-search-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={bi('Cari pertanyaan...', 'Search questions...')}
                className="h-11 w-full rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] pl-10 pr-9 text-sm text-[#171A18] placeholder:text-[#68716B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D]"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={bi('Hapus pencarian FAQ', 'Clear FAQ search')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#68716B] hover:text-[#171A18] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            <div
              role="group"
              aria-label={bi('Kategori FAQ', 'FAQ categories')}
              className="flex flex-wrap gap-1.5 rounded-[12px] bg-[#F8FAF8] p-1 border border-[#E7EBE8]"
            >
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`min-h-[36px] rounded-[8px] px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    activeCategory === cat
                      ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs border border-[#E7EBE8]'
                      : 'text-[#68716B] hover:text-[#171A18]'
                  }`}
                >
                  {cat === 'all' ? bi('Semua Topik', 'All Topics') : cat}
                </button>
              ))}
            </div>
          </div>
        </Card>

        <div className="mt-6">
          {filteredFaqs.length > 0 ? (
            <FaqAccordion items={filteredFaqs} />
          ) : (
            <EmptyState
              icon={<HelpCircle className="h-6 w-6" aria-hidden="true" />}
              title={bi('Tidak Ada Pertanyaan yang Cocok', 'No Matching Questions')}
              description={bi(
                'Coba hapus kata kunci pencarian atau kirim pertanyaan Anda langsung ke tim Layanan Pelanggan kami.',
                'Try clearing your search filter or send your question directly to our Customer Service desk.'
              )}
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setQuery('');
                    setActiveCategory('all');
                  }}
                >
                  {bi('Atur Ulang Filter FAQ', 'Reset FAQ Filters')}
                </Button>
              }
            />
          )}
        </div>

        <Card className="mt-8" padding="md" surface="soft-green">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#171A18]">
                {bi('Masih Ada Pertanyaan?', 'Still Have Questions?')}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#174B3D]">
                {bi(
                  'Hubungi Layanan Pelanggan PT AINK JAYA SEJAHTERA untuk bantuan produk, pengiriman, maupun informasi kemitraan.',
                  'Reach out to PT AINK JAYA SEJAHTERA Customer Service for product, shipping, or partnership assistance.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="deep" size="sm" onClick={() => onNavigate('contact')}>
                <span>{bi('Hubungi Kami', 'Contact Us')}</span>
              </Button>
              <Button variant="outline" size="sm" onClick={() => onNavigate('shipping-policy')}>
                <span>{bi('Kebijakan Pengiriman', 'Shipping Policy')}</span>
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
