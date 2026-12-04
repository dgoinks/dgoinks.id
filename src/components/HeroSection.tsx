import { Leaf } from 'lucide-react';
import { useState } from 'react';
import type { AppRoute } from '../shared/ecosystem';
import { getSiteTranslations, type LanguageCode } from '../shared/i18n';

interface HeroSectionProps {
  language?: LanguageCode;
  onChangeLanguage?: (lang: LanguageCode) => void;
  onNavigate?: (route: AppRoute) => void;
}

const HERO_IMAGE_PATH = '/src/assets/images/hero_dgoinks_ecosystem_1794788167345.jpg';

export function HeroSection({
  language = 'id',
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
            <h1
              className="font-display font-bold tracking-tight text-[#17211B]"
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
