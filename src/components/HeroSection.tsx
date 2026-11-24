import { ArrowRight, Globe, Leaf } from 'lucide-react';
import { useState } from 'react';
import type { AppRoute } from '../shared/ecosystem';
import { getSiteTranslations, type LanguageCode } from '../shared/i18n';
import { Button } from './ui/Button';

interface HeroSectionProps {
  language?: LanguageCode;
  onChangeLanguage?: (lang: LanguageCode) => void;
  onNavigate: (route: AppRoute) => void;
}

const HERO_IMAGE_PATH = '/src/assets/images/hero_dgoinks_ecosystem_1794788167345.jpg';

export function HeroSection({
  language = 'id',
  onChangeLanguage,
  onNavigate,
}: HeroSectionProps) {
  const [imageError, setImageError] = useState(false);
  const t = getSiteTranslations(language);

  return (
    <section className="relative overflow-hidden border-b border-[#DCE8D0] bg-gradient-to-br from-[#FAFFF4] via-[#FFFFFF] to-[#DDF2C5]/40">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#63C6E8]/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-20 bottom-0 h-64 w-64 rounded-full bg-[#A8D92F]/15 blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-14 lg:px-8 lg:py-20">
        <div className="grid items-stretch gap-6 lg:grid-cols-12 lg:gap-12">
          {/* Left Narrative Column */}
          <div className="flex flex-col justify-center lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#D8C49A] bg-[#FFF5DD] px-2.5 py-1">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#4F9D45]" aria-hidden="true" />
                <p className="text-[11px] sm:text-sm font-bold text-[#28643B]">{t.hero.eyebrow}</p>
              </div>

              {onChangeLanguage ? (
                <div
                  role="group"
                  aria-label={language === 'id' ? 'Pemilih bahasa beranda' : 'Home language selector'}
                  className="hidden sm:inline-flex items-center gap-1 rounded-[11px] border border-[#DCE8D0] bg-[#FFFFFF] p-0.5 shadow-2xs"
                >
                  <Globe className="ml-2 mr-1 h-3.5 w-3.5 text-[#4F9D45]" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => onChangeLanguage('en')}
                    aria-pressed={language === 'en'}
                    className={`rounded-[8px] px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      language === 'en'
                        ? 'bg-[#DDF2C5] text-[#28643B] shadow-xs'
                        : 'text-[#5A695E] hover:text-[#17211B]'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLanguage('id')}
                    aria-pressed={language === 'id'}
                    className={`rounded-[8px] px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      language === 'id'
                        ? 'bg-[#DDF2C5] text-[#28643B] shadow-xs'
                        : 'text-[#5A695E] hover:text-[#17211B]'
                    }`}
                  >
                    ID
                  </button>
                </div>
              ) : null}
            </div>

            <h1
              className="mt-3 sm:mt-4 font-display font-bold tracking-tight text-[#17211B]"
              style={{
                fontSize: 'clamp(1.85rem, 4vw, 3.45rem)',
                lineHeight: 1.09,
                textWrap: 'balance',
              }}
            >
              {t.hero.headline}
            </h1>

            <p className="mt-3 sm:mt-4 max-w-xl text-sm sm:text-base leading-relaxed text-[#5A695E] lg:text-lg">
              {t.hero.subtitle}
            </p>

            <div className="mt-5 sm:mt-8 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3.5">
              <Button
                variant="primary"
                size="lg"
                className="w-full sm:w-auto"
                onClick={() => onNavigate('products')}
              >
                <span>{t.hero.primaryCta}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="deep"
                size="lg"
                className="w-full sm:w-auto"
                onClick={() => onNavigate('partnership')}
              >
                <span>{t.hero.secondaryCta}</span>
              </Button>
            </div>

            <div className="mt-5 sm:mt-8 rounded-[16px] border border-[#D8C49A]/80 bg-[#FFF5DD]/80 px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs font-semibold text-[#28643B]">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
                {t.hero.trustItems.map((item, idx) => (
                  <span key={item} className="inline-flex items-center gap-3.5">
                    {idx > 0 ? (
                      <span aria-hidden="true" className="hidden sm:inline text-[#D8C49A]">
                        ●
                      </span>
                    ) : null}
                    <span>{item}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Right Media Container Column */}
          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[240px] sm:min-h-[300px] overflow-hidden rounded-[24px] border-2 border-[#D8C49A]/70 bg-[#DDF2C5]/40 p-1.5 shadow-[0_14px_34px_rgba(40,100,59,0.1)]">
              <div className="relative h-full w-full overflow-hidden rounded-[18px] bg-[#FAFFF4]">
                {!imageError ? (
                  <img
                    src={HERO_IMAGE_PATH}
                    alt={
                      language === 'id'
                        ? 'Ekstrak bahan alami DGOINKS, botol kaca apotek, dan dedaunan hijau segar'
                        : 'DGOINKS natural botanical extracts, glass apothecary bottles, and fresh green leaves in daylight'
                    }
                    referrerPolicy="no-referrer"
                    onError={() => setImageError(true)}
                    className="h-full w-full object-cover lg:aspect-[16/10]"
                  />
                ) : (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center bg-[#DDF2C5] p-8 text-center">
                    <Leaf className="h-10 w-10 text-[#28643B]" aria-hidden="true" />
                    <p className="mt-3 font-display text-base font-semibold text-[#28643B]">
                      {t.hero.fallbackTitle}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
