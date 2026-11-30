import type { DatabaseConnectionSnapshot } from '../../shared/dbDiagnostics';
import type { AppRoute } from '../../shared/ecosystem';
import { getSiteTranslations, type LanguageCode } from '../../shared/i18n';
import { BrandMark } from '../BrandMark';
import { DatabaseStatusIndicator } from '../DatabaseStatusIndicator';

interface FooterProps {
  language?: LanguageCode;
  onNavigate: (route: AppRoute) => void;
  dbDiagnostics?: DatabaseConnectionSnapshot;
  dbChecking?: boolean;
  onRefreshDatabaseStatus?: () => void;
}

export function Footer({
  language = 'id',
  onNavigate,
  dbDiagnostics,
  dbChecking = false,
  onRefreshDatabaseStatus,
}: FooterProps) {
  const f = getSiteTranslations(language).footer;
  const nav = getSiteTranslations(language).nav;

  const go = (route: AppRoute) => (e: React.MouseEvent) => {
    e.preventDefault();
    onNavigate(route);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="border-t border-[#D8C49A]/70 bg-[#FAFFF4]">
      <div className="mx-auto max-w-7xl px-4 pt-12 pb-20 lg:pb-12 sm:px-6 lg:px-8">
        <div className="grid gap-8 sm:gap-10 md:grid-cols-12">
          <div className="md:col-span-4 space-y-3 rounded-[20px] border border-[#DCE8D0] bg-[#FFFFFF] p-5">
            <BrandMark />
            <p className="text-sm font-semibold text-[#28643B]">{f.tagline}</p>
            <p className="max-w-sm text-sm leading-relaxed text-[#5A695E]">{f.summary}</p>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#28643B]">
              {f.companyHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#5A695E]">
              <li>
                <a href="#home" onClick={go('home')} className="hover:text-[#4F9D45]">
                  {nav.home}
                </a>
              </li>
              <li>
                <a href="#about" onClick={go('about')} className="hover:text-[#4F9D45]">
                  {f.aboutLink}
                </a>
              </li>
              <li>
                <a href="#faq" onClick={go('faq')} className="hover:text-[#4F9D45]">
                  {f.faqLink}
                </a>
              </li>
              <li>
                <a href="#contact" onClick={go('contact')} className="hover:text-[#4F9D45]">
                  {f.customerServiceLink}
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#28643B]">
              {f.networkHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#5A695E]">
              <li>
                <a href="#products" onClick={go('products')} className="hover:text-[#4F9D45]">
                  {f.catalogLink}
                </a>
              </li>
              <li>
                <a href="#digital-store" onClick={go('digital-store')} className="hover:text-[#4F9D45]">
                  {nav.digitalStore}
                </a>
              </li>
              <li>
                <a
                  href="#digital-store/history"
                  onClick={go('digital-store-history')}
                  className="hover:text-[#4F9D45]"
                >
                  {nav.digitalHistory}
                </a>
              </li>
              <li>
                <a href="#ingredients" onClick={go('ingredients')} className="hover:text-[#4F9D45]">
                  {f.ingredientsLink}
                </a>
              </li>
              <li>
                <a href="#locations" onClick={go('locations')} className="hover:text-[#4F9D45]">
                  {f.locationsLink}
                </a>
              </li>
              <li>
                <a href="#partnership" onClick={go('partnership')} className="hover:text-[#4F9D45]">
                  {f.partnershipLink}
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#28643B]">
              {f.accessHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#5A695E]">
              <li>
                <a href="#login" onClick={go('login')} className="hover:text-[#4F9D45]">
                  {f.loginLink}
                </a>
              </li>
              <li>
                <a href="#register" onClick={go('register')} className="hover:text-[#4F9D45]">
                  {f.registerLink}
                </a>
              </li>
              <li>
                <a href="#portal" onClick={go('portal')} className="hover:text-[#4F9D45]">
                  {f.portalLink}
                </a>
              </li>
              <li>
                <a href="#track" onClick={go('track')} className="hover:text-[#4F9D45]">
                  {f.trackOrderLink}
                </a>
              </li>
              <li className="rounded-[12px] border border-[#D8C49A]/70 bg-[#FFF5DD] px-3 py-2 text-xs text-[#664A12]">
                {f.channelsPendingNote}
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-[#DCE8D0] pt-6 text-xs text-[#5A695E] md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <p>
              © {new Date().getFullYear()} {f.rightsReserved}
            </p>
            <p>{f.bottomValues}</p>
          </div>

          {dbDiagnostics ? (
            <DatabaseStatusIndicator
              snapshot={dbDiagnostics}
              checking={dbChecking}
              onRefresh={onRefreshDatabaseStatus}
              variant="footer"
            />
          ) : null}
        </div>
      </div>
    </footer>
  );
}
