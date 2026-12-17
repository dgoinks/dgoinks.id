import type { AppRoute, WebsiteSectionContent } from '../../shared/ecosystem';
import { getSiteTranslations, type LanguageCode } from '../../shared/i18n';
import { BrandMark } from '../BrandMark';

interface FooterProps {
  language?: LanguageCode;
  contactInfo?: WebsiteSectionContent | null;
  onNavigate: (route: AppRoute) => void;
}

export function Footer({ language = 'id', contactInfo, onNavigate }: FooterProps) {
  const f = getSiteTranslations(language).footer;
  const isId = language === 'id';

  const contactBody = (contactInfo?.body ?? {}) as Record<string, unknown>;
  const supportEmail = typeof contactBody.supportEmail === 'string' ? contactBody.supportEmail.trim() : '';
  const supportWhatsapp =
    typeof contactBody.supportWhatsapp === 'string' ? contactBody.supportWhatsapp.trim() : '';
  const officeAddress =
    typeof contactBody.headOfficeAddress === 'string' ? contactBody.headOfficeAddress.trim() : '';

  const go = (route: AppRoute) => (e: React.MouseEvent) => {
    e.preventDefault();
    onNavigate(route);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="border-t border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18]">
      <div className="mx-auto max-w-7xl px-4 pt-12 pb-20 lg:pb-12 sm:px-6 lg:px-8">
        <div className="grid gap-8 sm:gap-10 md:grid-cols-12">
          {/* Brand Summary Card */}
          <div className="md:col-span-4 space-y-3 rounded-[20px] border border-[#E7EBE8] bg-[#F8FAF8] p-5">
            <BrandMark />
            <p className="text-sm font-semibold text-[#174B3D]">{f.tagline}</p>
            <p className="text-sm leading-relaxed text-[#68716B]">{f.summary}</p>
            {officeAddress || supportEmail || supportWhatsapp ? (
              <div className="pt-2 border-t border-[#E7EBE8] space-y-1 text-xs text-[#68716B]">
                {officeAddress ? <p>{officeAddress}</p> : null}
                {supportEmail ? <p>Email: {supportEmail}</p> : null}
                {supportWhatsapp ? <p>WhatsApp: {supportWhatsapp}</p> : null}
              </div>
            ) : null}
          </div>

          {/* Column 1: Brand & Policies */}
          <div className="md:col-span-3 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#174B3D]">
              {isId ? 'Perusahaan & Kebijakan' : f.companyHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#68716B]">
              <li>
                <a href="#about" onClick={go('about')} className="hover:text-[#174B3D] transition-colors">
                  {f.aboutLink}
                </a>
              </li>
              <li>
                <a href="#commitment" onClick={go('commitment')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Keunggulan & Komitmen' : 'Excellence & Commitments'}
                </a>
              </li>
              <li>
                <a href="#privacy" onClick={go('privacy')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Kebijakan Privasi' : 'Privacy Policy'}
                </a>
              </li>
              <li>
                <a href="#terms" onClick={go('terms')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Syarat & Ketentuan' : 'Terms & Conditions'}
                </a>
              </li>
              <li>
                <a href="#shipping-policy" onClick={go('shipping-policy')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Kebijakan Pengiriman' : 'Shipping Policy'}
                </a>
              </li>
              <li>
                <a href="#return-policy" onClick={go('return-policy')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Kebijakan Pengembalian' : 'Return Policy'}
                </a>
              </li>
            </ul>
          </div>

          {/* Column 2: Catalog & Network */}
          <div className="md:col-span-2 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#174B3D]">
              {f.networkHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#68716B]">
              <li>
                <a href="#home" onClick={go('home')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Beranda' : 'Home'}
                </a>
              </li>
              <li>
                <a href="#products" onClick={go('products')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Semua Produk' : 'All Products'}
                </a>
              </li>
              <li>
                <a href="#categories" onClick={go('categories')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Kategori Produk' : 'Product Categories'}
                </a>
              </li>
              <li>
                <a href="#ingredients" onClick={go('ingredients')} className="hover:text-[#174B3D] transition-colors">
                  {f.ingredientsLink}
                </a>
              </li>
              <li>
                <a href="#locations" onClick={go('locations')} className="hover:text-[#174B3D] transition-colors">
                  DGOINKS HUB
                </a>
              </li>
            </ul>
          </div>

          {/* Column 3: Support & Account */}
          <div className="md:col-span-3 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#174B3D]">
              {isId ? 'Layanan & Akun' : f.accessHeading}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#68716B]">
              <li>
                <a href="#faq" onClick={go('faq')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Bantuan & FAQ' : f.faqLink}
                </a>
              </li>
              <li>
                <a href="#contact" onClick={go('contact')} className="hover:text-[#174B3D] transition-colors">
                  {isId ? 'Hubungi Kami' : f.customerServiceLink}
                </a>
              </li>
              <li>
                <a href="#track" onClick={go('track')} className="hover:text-[#174B3D] transition-colors">
                  {f.trackOrderLink}
                </a>
              </li>
              <li>
                <a href="#register" onClick={go('register')} className="hover:text-[#174B3D] transition-colors">
                  {f.registerLink}
                </a>
              </li>
              <li>
                <a href="#login" onClick={go('login')} className="hover:text-[#174B3D] transition-colors">
                  {f.loginLink}
                </a>
              </li>
              <li>
                <a href="#portal" onClick={go('portal')} className="hover:text-[#174B3D] transition-colors">
                  {f.portalLink}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-[#E7EBE8] pt-6 text-xs text-[#68716B] md:flex-row md:items-center md:justify-between">
          <p className="font-medium text-[#174B3D]">
            © {new Date().getFullYear()} {f.rightsReserved}
          </p>
          <p>{f.bottomValues}</p>
        </div>
      </div>
    </footer>
  );
}
