import { ArrowLeft, ArrowRight, FileText, HelpCircle, ShieldCheck, ShoppingBag } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { AppRoute, PublicPageRecord } from '../shared/ecosystem';
import { DEFAULT_PUBLIC_PAGES, type PublicPageSlug } from '../shared/publicWebsite';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { LoadingState } from '../components/ui/StateViews';
import { useLocalizedCopy } from '../utils/languageContext';

interface PublicCmsPageProps {
  slug: PublicPageSlug;
  onNavigate: (route: AppRoute) => void;
  onPageLoaded?: (page: PublicPageRecord) => void;
}

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#171A18]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function SafeCmsContent({ body }: { body: string }) {
  const blocks = useMemo(() => {
    return body
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
  }, [body]);

  return (
    <div className="space-y-5">
      {blocks.map((block, idx) => {
        if (block.startsWith('## ')) {
          const lines = block.split('\n');
          const heading = lines[0].replace(/^##\s+/, '').trim();
          const rest = lines.slice(1).join(' ').trim();
          return (
            <section key={idx} className="space-y-2 pt-2 first:pt-0">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#174B3D]">
                {heading}
              </h2>
              {rest ? (
                <p className="text-sm sm:text-base leading-relaxed text-[#68716B]">
                  {renderInlineBold(rest)}
                </p>
              ) : null}
            </section>
          );
        }

        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        const isBulletList = lines.every((l) => l.startsWith('- ') || l.startsWith('· '));
        if (isBulletList) {
          return (
            <ul key={idx} className="space-y-2 pl-1">
              {lines.map((line, lIdx) => (
                <li key={lIdx} className="flex items-start gap-2.5 text-sm sm:text-base text-[#68716B]">
                  <span
                    aria-hidden="true"
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#174B3D]"
                  />
                  <span className="leading-relaxed">
                    {renderInlineBold(line.replace(/^[-·]\s*/, ''))}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={idx} className="text-sm sm:text-base leading-relaxed text-[#68716B]">
            {renderInlineBold(block)}
          </p>
        );
      })}
    </div>
  );
}

const POLICY_LINKS: Array<{ route: PublicPageSlug; labelId: string; labelEn: string }> = [
  { route: 'commitment', labelId: 'Keunggulan & Komitmen', labelEn: 'Excellence & Commitments' },
  { route: 'privacy', labelId: 'Kebijakan Privasi', labelEn: 'Privacy Policy' },
  { route: 'terms', labelId: 'Syarat & Ketentuan', labelEn: 'Terms & Conditions' },
  { route: 'shipping-policy', labelId: 'Kebijakan Pengiriman', labelEn: 'Shipping Policy' },
  { route: 'return-policy', labelId: 'Kebijakan Pengembalian', labelEn: 'Return Policy' },
];

export function PublicCmsPage({ slug, onNavigate, onPageLoaded }: PublicCmsPageProps) {
  const { language, bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [pageRecord, setPageRecord] = useState<PublicPageRecord>(() => {
    const tpl = DEFAULT_PUBLIC_PAGES[slug];
    return {
      id: `page_${slug}`,
      slug,
      title: language === 'en' ? tpl.titleEn : tpl.titleId,
      subtitle: language === 'en' ? tpl.subtitleEn : tpl.subtitleId,
      metaTitle: tpl.metaTitle,
      metaDescription: tpl.metaDescription,
      summary: language === 'en' ? tpl.summaryEn : tpl.summaryId,
      contentBody: tpl.contentBodyId,
      heroImageUrl: null,
      isPublished: true,
    };
  });

  useEffect(() => {
    let active = true;
    const tpl = DEFAULT_PUBLIC_PAGES[slug];
    setLoading(true);

    fetch(`/api/public/pages/${encodeURIComponent(slug)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.page) {
          setPageRecord(data.page as PublicPageRecord);
          onPageLoaded?.(data.page as PublicPageRecord);
        } else {
          const fallback: PublicPageRecord = {
            id: `page_${slug}`,
            slug,
            title: language === 'en' ? tpl.titleEn : tpl.titleId,
            subtitle: language === 'en' ? tpl.subtitleEn : tpl.subtitleId,
            metaTitle: tpl.metaTitle,
            metaDescription: tpl.metaDescription,
            summary: language === 'en' ? tpl.summaryEn : tpl.summaryId,
            contentBody: tpl.contentBodyId,
            heroImageUrl: null,
            isPublished: true,
          };
          setPageRecord(fallback);
          onPageLoaded?.(fallback);
        }
      })
      .catch(() => {
        if (!active) return;
        const fallback: PublicPageRecord = {
          id: `page_${slug}`,
          slug,
          title: language === 'en' ? tpl.titleEn : tpl.titleId,
          subtitle: language === 'en' ? tpl.subtitleEn : tpl.subtitleId,
          metaTitle: tpl.metaTitle,
          metaDescription: tpl.metaDescription,
          summary: language === 'en' ? tpl.summaryEn : tpl.summaryId,
          contentBody: tpl.contentBodyId,
          heroImageUrl: null,
          isPublished: true,
        };
        setPageRecord(fallback);
        onPageLoaded?.(fallback);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, language, onPageLoaded]);

  return (
    <div className="bg-[#F8FAF8] min-h-[75vh] py-8 sm:py-12">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#174B3D] hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{bi('Kembali ke Beranda', 'Back to Home')}</span>
        </button>

        {/* Page Hero Card */}
        <Card className="mt-5" padding="lg" surface="white">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#174B3D]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>DGOINKS · PT AINK JAYA SEJAHTERA</span>
          </div>

          <h1 className="mt-3 font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#171A18]">
            {pageRecord.title}
          </h1>

          {pageRecord.subtitle ? (
            <p className="mt-2.5 text-sm sm:text-base font-medium text-[#174B3D]">
              {pageRecord.subtitle}
            </p>
          ) : null}

          {pageRecord.summary ? (
            <div className="mt-4 rounded-[14px] border border-[#8FD85B]/45 bg-[#EAF6E5] px-4 py-3 text-xs sm:text-sm leading-relaxed text-[#174B3D]">
              {pageRecord.summary}
            </div>
          ) : null}

          <div className="mt-6 border-t border-[#E7EBE8] pt-6">
            {loading ? <LoadingState rows={4} /> : <SafeCmsContent body={pageRecord.contentBody} />}
          </div>
        </Card>

        {/* Related Policy Navigation + Storefront Actions */}
        <div className="mt-6 grid gap-5 lg:grid-cols-12">
          <Card className="lg:col-span-7" padding="md" surface="white">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#174B3D]">
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Informasi & Kebijakan Resmi Lainnya', 'Other Official Information & Policies')}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {POLICY_LINKS.map((item) => {
                const isActive = item.route === slug;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => onNavigate(item.route)}
                    className={`min-h-[38px] rounded-[12px] border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                        : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:border-[#8FD85B] hover:bg-[#EAF6E5]'
                    }`}
                  >
                    {language === 'en' ? item.labelEn : item.labelId}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="lg:col-span-5" padding="md" surface="soft-green">
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Butuh Bantuan atau Ingin Berbelanja?', 'Need Assistance or Ready to Shop?')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#174B3D]">
              {bi(
                'Jelajahi produk resmi DGOINKS atau hubungi tim kami apabila memerlukan penjelasan lebih lanjut.',
                'Browse official DGOINKS products or reach out to our team for clarification.'
              )}
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <Button variant="deep" size="sm" onClick={() => onNavigate('products')}>
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Semua Produk', 'All Products')}</span>
              </Button>
              <Button variant="outline" size="sm" onClick={() => onNavigate('faq')}>
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Bantuan & FAQ', 'Help & FAQ')}</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('contact')}>
                <span>{bi('Hubungi Kami', 'Contact Us')}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
