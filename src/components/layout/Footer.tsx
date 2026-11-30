import { MapPin, Sprout } from 'lucide-react';
import type { AppRoute } from '../../shared/ecosystem';
import { getSiteTranslations, type LanguageCode } from '../../shared/i18n';
import { BrandMark } from '../BrandMark';

interface FooterProps {
  language?: LanguageCode;
  onNavigate: (route: AppRoute) => void;
}

export function Footer({ language = 'id', onNavigate }: FooterProps) {
  const f = getSiteTranslations(language).footer;
  const nav = getSiteTranslations(language).nav;

  const go = (route: AppRoute) => (e: React.MouseEvent) => {
    e.preventDefault();
    onNavigate(route);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="relative overflow-hidden border-t border-[#B8DC96]/80 bg-gradient-to-br from-[#F1FAE4] via-[#E1F3CB] to-[#D4ECC0]">
      {/* Young Garden-Leaf Glow & Animated Nusantara Archipelago Map Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      >
        {/* Soft Garden Sunlight Orbs */}
        <div className="animate-garden-drift absolute -left-24 -top-24 h-80 w-80 rounded-full bg-[#BCE58E]/45 blur-3xl" />
        <div
          className="animate-garden-drift absolute right-[-60px] bottom-[-80px] h-96 w-96 rounded-full bg-[#9FD96B]/35 blur-3xl"
          style={{ animationDelay: '-5s' }}
        />

        {/* Stylized Vector Map of Indonesia (Nusantara Archipelago) */}
        <svg
          viewBox="0 0 1200 420"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 h-full w-full opacity-55"
        >
          <defs>
            <linearGradient id="dgoinks-indo-fill" x1="0" y1="0" x2="1200" y2="420" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#7CC252" stopOpacity="0.24" />
              <stop offset="55%" stopColor="#58A846" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#3B873E" stopOpacity="0.24" />
            </linearGradient>
          </defs>

          {/* Sumatra */}
          <path
            d="M112 104 L142 94 L182 126 L218 164 L252 198 L286 232 L274 252 L238 232 L198 196 L154 156 L118 124 Z"
            fill="url(#dgoinks-indo-fill)"
            stroke="#4F9D45"
            strokeOpacity="0.34"
            strokeWidth="1.5"
          />
          {/* Bangka Belitung */}
          <circle cx="298" cy="215" r="7" fill="url(#dgoinks-indo-fill)" stroke="#4F9D45" strokeOpacity="0.3" />
          <circle cx="322" cy="224" r="5" fill="url(#dgoinks-indo-fill)" stroke="#4F9D45" strokeOpacity="0.3" />

          {/* Java */}
          <path
            d="M294 268 L352 266 L418 272 L476 280 L516 286 L510 298 L448 296 L382 292 L322 286 L288 278 Z"
            fill="url(#dgoinks-indo-fill)"
            stroke="#4F9D45"
            strokeOpacity="0.38"
            strokeWidth="1.5"
          />
          {/* Bali & Nusa Tenggara */}
          <path
            d="M528 288 L552 287 L556 297 L530 297 Z M568 289 L608 289 L614 300 L570 300 Z M626 292 L674 294 L670 306 L624 304 Z M688 296 L732 292 L724 308 L684 308 Z"
            fill="url(#dgoinks-indo-fill)"
            stroke="#4F9D45"
            strokeOpacity="0.32"
            strokeWidth="1.3"
          />

          {/* Kalimantan */}
          <path
            d="M424 128 L478 112 L526 118 L558 148 L562 192 L538 224 L494 234 L450 226 L422 198 L412 162 Z"
            fill="url(#dgoinks-indo-fill)"
            stroke="#4F9D45"
            strokeOpacity="0.34"
            strokeWidth="1.5"
          />

          {/* Sulawesi */}
          <path
            d="M614 148 L668 142 L696 154 L662 174 L682 204 L676 238 L652 246 L638 214 L622 238 L598 226 L614 188 L602 166 Z"
            fill="url(#dgoinks-indo-fill)"
            stroke="#4F9D45"
            strokeOpacity="0.34"
            strokeWidth="1.5"
          />

          {/* Maluku */}
          <path
            d="M736 156 L760 152 L764 186 L740 190 Z M778 198 L814 196 L810 214 L774 214 Z"
            fill="url(#dgoinks-indo-fill)"
            stroke="#4F9D45"
            strokeOpacity="0.3"
            strokeWidth="1.3"
          />

          {/* Papua */}
          <path
            d="M846 184 L894 176 L944 192 L1008 206 L1056 226 L1060 264 L1018 268 L972 252 L926 244 L886 226 L852 212 Z"
            fill="url(#dgoinks-indo-fill)"
            stroke="#4F9D45"
            strokeOpacity="0.35"
            strokeWidth="1.5"
          />

          {/* Animated Nusantara Distribution Arcs */}
          <path
            d="M190 165 Q265 200 328 274"
            stroke="#3C8D3E"
            strokeOpacity="0.4"
            strokeWidth="1.5"
            className="animate-arch-flow"
          />
          <path
            d="M328 274 Q410 190 488 184"
            stroke="#3C8D3E"
            strokeOpacity="0.4"
            strokeWidth="1.5"
            className="animate-arch-flow"
          />
          <path
            d="M328 274 Q485 235 642 202"
            stroke="#3C8D3E"
            strokeOpacity="0.4"
            strokeWidth="1.5"
            className="animate-arch-flow"
          />
          <path
            d="M642 202 Q790 175 942 218"
            stroke="#3C8D3E"
            strokeOpacity="0.4"
            strokeWidth="1.5"
            className="animate-arch-flow"
          />

          {/* Pulsing Nusantara Hub Nodes */}
          {[
            { cx: 190, cy: 165 },
            { cx: 328, cy: 274 },
            { cx: 488, cy: 184 },
            { cx: 642, cy: 202 },
            { cx: 942, cy: 218 },
          ].map((node, idx) => (
            <g key={idx}>
              <circle
                cx={node.cx}
                cy={node.cy}
                r="10"
                fill="#75B843"
                fillOpacity="0.22"
                className="animate-pulse"
              />
              <circle cx={node.cx} cy={node.cy} r="4" fill="#28643B" fillOpacity="0.6" />
            </g>
          ))}
        </svg>

        {/* Subtle Floating Botanical Leaf Accent */}
        <svg
          viewBox="0 0 120 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="animate-leaf-float absolute right-8 top-6 hidden h-24 w-24 text-[#4F9D45]/20 md:block"
        >
          <path
            d="M96 20C54 22 26 48 22 92C66 88 94 60 96 20Z"
            fill="currentColor"
          />
          <path
            d="M22 92C44 68 68 46 96 20"
            stroke="#28643B"
            strokeOpacity="0.28"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/* Direct child div targeted by focus-mode CSS selector 1 */}
      <div className="relative z-10 mx-auto max-w-7xl px-4 pt-12 pb-20 lg:pb-12 sm:px-6 lg:px-8">
        <div className="grid gap-8 sm:gap-10 md:grid-cols-12">
          <div className="md:col-span-4 space-y-3 rounded-[20px] border border-[#C3DFAA] bg-[#FFFFFF]/88 backdrop-blur-sm p-5 shadow-xs transition-transform duration-300 hover:-translate-y-0.5">
            <BrandMark />
            <p className="text-sm font-semibold text-[#28643B]">{f.tagline}</p>
            <p className="max-w-sm text-sm leading-relaxed text-[#3E5643]">{f.summary}</p>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#1F5330]">
              {f.companyHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#354E3B]">
              <li>
                <a
                  href="#home"
                  onClick={go('home')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {nav.home}
                </a>
              </li>
              <li>
                <a
                  href="#about"
                  onClick={go('about')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.aboutLink}
                </a>
              </li>
              <li>
                <a
                  href="#faq"
                  onClick={go('faq')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.faqLink}
                </a>
              </li>
              <li>
                <a
                  href="#contact"
                  onClick={go('contact')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.customerServiceLink}
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#1F5330]">
              {f.networkHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#354E3B]">
              <li>
                <a
                  href="#products"
                  onClick={go('products')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.catalogLink}
                </a>
              </li>
              <li>
                <a
                  href="#ingredients"
                  onClick={go('ingredients')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.ingredientsLink}
                </a>
              </li>
              <li>
                <a
                  href="#locations"
                  onClick={go('locations')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.locationsLink}
                </a>
              </li>
              <li>
                <a
                  href="#partnership"
                  onClick={go('partnership')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.partnershipLink}
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#1F5330]">
              {f.accessHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#354E3B]">
              <li>
                <a
                  href="#login"
                  onClick={go('login')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.loginLink}
                </a>
              </li>
              <li>
                <a
                  href="#register"
                  onClick={go('register')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.registerLink}
                </a>
              </li>
              <li>
                <a
                  href="#portal"
                  onClick={go('portal')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.portalLink}
                </a>
              </li>
              <li>
                <a
                  href="#track"
                  onClick={go('track')}
                  className="inline-block transition-all duration-200 hover:translate-x-1 hover:text-[#28643B]"
                >
                  {f.trackOrderLink}
                </a>
              </li>
              <li className="rounded-[12px] border border-[#D8C49A]/80 bg-[#FFF8E6]/90 px-3 py-2 text-xs text-[#664A12]">
                {f.channelsPendingNote}
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-[#B8DC96]/70 pt-6 text-xs text-[#354E3B] md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <p className="font-medium text-[#1F5330]">
              © {new Date().getFullYear()} {f.rightsReserved}
            </p>
            <p>{f.bottomValues}</p>
          </div>

          <div className="inline-flex items-center gap-2 self-start md:self-auto rounded-[10px] border border-[#BEE09D] bg-[#FFFFFF]/80 backdrop-blur-xs px-3 py-1.5 text-xs text-[#28643B]">
            <Sprout className="h-3.5 w-3.5 shrink-0 text-[#4F9D45]" aria-hidden="true" />
            <span className="font-semibold">
              {language === 'en' ? 'Indonesian Natural Ecosystem' : 'Ekosistem Alami Nusantara'}
            </span>
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#4F9D45]" aria-hidden="true" />
          </div>
        </div>
      </div>
    </footer>
  );
}
