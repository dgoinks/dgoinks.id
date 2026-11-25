import { Bell, Globe } from 'lucide-react';
import type { AppRoute, AuthenticatedUser } from '../../shared/ecosystem';
import { isEnterpriseConsoleRole } from '../../shared/enterpriseAdmin';
import { getSiteTranslations, type LanguageCode } from '../../shared/i18n';
import { Button } from '../ui/Button';

interface MobileMenuProps {
  activeRoute: AppRoute;
  authUser: AuthenticatedUser | null;
  cartCount: number;
  unreadNotifCount?: number;
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onSelect: (route: AppRoute) => void;
  onOpenNotifications?: () => void;
  onOpenCart: () => void;
  onLogout: () => void;
}

export function MobileMenu({
  activeRoute,
  authUser,
  cartCount,
  unreadNotifCount = 0,
  language,
  onChangeLanguage,
  onSelect,
  onOpenNotifications,
  onOpenCart,
  onLogout,
}: MobileMenuProps) {
  const t = getSiteTranslations(language);

  const allNavLinks: { route: AppRoute; label: string }[] = [
    { route: 'home', label: t.nav.home },
    { route: 'about', label: t.nav.about },
    { route: 'products', label: t.footer.catalogLink },
    { route: 'digital-store', label: t.nav.digitalStore },
    { route: 'digital-store-history', label: t.nav.digitalHistory },
    { route: 'track', label: t.nav.trackOrder },
    { route: 'ingredients', label: t.nav.ingredients },
    { route: 'locations', label: t.footer.locationsLink },
    { route: 'partnership', label: t.nav.partnership },
    { route: 'faq', label: t.nav.faq },
    { route: 'contact', label: t.footer.customerServiceLink },
  ];

  return (
    <div
      id="mobile-navigation-drawer"
      className="max-h-[calc(100dvh-132px)] overflow-y-auto border-t border-[#DCE8D0] bg-[#FAFFF4] px-4 py-3.5 pb-6 lg:hidden shadow-xl"
    >
      {/* Elementor-style Mobile Quick Grid Tiles */}
      <div className="mb-3 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onSelect('products')}
          className="flex min-h-[48px] items-center justify-between rounded-[14px] border border-[#75B843]/35 bg-[#DDF2C5] px-3.5 py-2.5 text-left text-xs font-bold text-[#28643B] cursor-pointer"
        >
          <span>{t.nav.products}</span>
          <span className="h-2.5 w-2.5 rounded-full bg-[#4F9D45]" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onSelect('digital-store')}
          className="flex min-h-[48px] items-center justify-between rounded-[14px] border border-[#174B3D]/25 bg-[#EAF6E5] px-3.5 py-2.5 text-left text-xs font-bold text-[#174B3D] cursor-pointer"
        >
          <span>{t.nav.digitalStore}</span>
          <span className="h-2.5 w-2.5 rounded-full bg-[#174B3D]" aria-hidden="true" />
        </button>
      </div>

      <nav
        aria-label={language === 'id' ? 'Navigasi seluler' : 'Mobile navigation'}
        className="flex flex-col gap-1 rounded-[18px] border border-[#DCE8D0] bg-[#FFFFFF] p-2"
      >
        {allNavLinks.map((item) => {
          const isActive = activeRoute === item.route;
          return (
            <button
              key={item.route}
              type="button"
              onClick={() => onSelect(item.route)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-[12px] px-3.5 py-2.5 text-left text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#DDF2C5] text-[#28643B] font-semibold'
                  : 'text-[#17211B] hover:bg-[#FAFFF4]'
              }`}
            >
              <span>{item.label}</span>
              {isActive ? (
                <span className="rounded-[8px] bg-[#A8D92F] px-2 py-0.5 text-[11px] font-bold text-[#17211B]">
                  {language === 'id' ? 'Aktif' : 'Active'}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="mt-3 flex items-center justify-between rounded-[16px] border border-[#D8C49A] bg-[#FFF5DD] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
          <Globe className="h-4 w-4 text-[#4F9D45]" aria-hidden="true" />
          <span>{language === 'id' ? 'Pilihan Bahasa' : 'Language'}</span>
        </div>
        <div role="group" aria-label={t.switchLanguageAria} className="inline-flex gap-1.5">
          <button
            type="button"
            onClick={() => onChangeLanguage('en')}
            aria-pressed={language === 'en'}
            className={`min-h-[36px] rounded-[10px] px-3 py-1 text-xs font-semibold cursor-pointer ${
              language === 'en'
                ? 'bg-[#28643B] text-[#FAFFF4]'
                : 'bg-[#FFFFFF] text-[#5A695E] border border-[#D8C49A]'
            }`}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => onChangeLanguage('id')}
            aria-pressed={language === 'id'}
            className={`min-h-[36px] rounded-[10px] px-3 py-1 text-xs font-semibold cursor-pointer ${
              language === 'id'
                ? 'bg-[#28643B] text-[#FAFFF4]'
                : 'bg-[#FFFFFF] text-[#5A695E] border border-[#D8C49A]'
            }`}
          >
            ID
          </button>
        </div>
      </div>

      <div className="mt-3 border-t border-[#DCE8D0] pt-3">
        <Button variant="sky" fullWidth onClick={onOpenCart}>
          {t.nav.bag} ({cartCount})
        </Button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {authUser ? (
          <>
            <div className="col-span-2">
              <Button variant="outline" fullWidth onClick={onOpenNotifications}>
                <Bell className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                <span>
                  {language === 'id' ? 'Pusat Notifikasi' : 'Notifications'}
                  {unreadNotifCount > 0 ? ` (${unreadNotifCount})` : ''}
                </span>
              </Button>
            </div>
            {isEnterpriseConsoleRole(authUser.roleCode, authUser.secondaryRoles) ? (
              <div className="col-span-2">
                <Button variant="secondary" fullWidth onClick={() => onSelect('admin')}>
                  {language === 'id' ? 'Buka Konsol Admin Enterprise' : 'Open Enterprise Admin Console'}
                </Button>
              </div>
            ) : null}
            <Button variant="outline" fullWidth onClick={onLogout}>
              {t.nav.signOut}
            </Button>
            <Button variant="primary" fullWidth onClick={() => onSelect('portal')}>
              {t.nav.portal}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" fullWidth onClick={() => onSelect('login')}>
              {t.nav.login}
            </Button>
            <Button variant="primary" fullWidth onClick={() => onSelect('register')}>
              {t.nav.register}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
