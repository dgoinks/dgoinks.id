import { Bell, Globe } from 'lucide-react';
import type { AppRoute, AuthenticatedUser } from '../../shared/ecosystem';
import { isEnterpriseConsoleRole } from '../../shared/enterpriseAdmin';
import { getSiteTranslations, type LanguageCode } from '../../shared/i18n';
import { PWAInstallButton } from '../pwa/PWAControls';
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
  const isId = language === 'id';

  const allNavLinks: { route: AppRoute; label: string }[] = [
    { route: 'home', label: t.nav.home },
    { route: 'products', label: isId ? 'Semua Produk' : 'All Products' },
    { route: 'categories', label: isId ? 'Kategori Produk' : 'Product Categories' },
    { route: 'locations', label: 'DGOINKS HUB' },
    { route: 'commitment', label: isId ? 'Keunggulan & Komitmen' : 'Excellence & Commitments' },
    { route: 'about', label: t.nav.about },
    { route: 'ingredients', label: t.nav.ingredients },
    { route: 'track', label: t.nav.trackOrder },
    { route: 'faq', label: isId ? 'Bantuan & FAQ' : 'Help & FAQ' },
    { route: 'contact', label: isId ? 'Hubungi Kami' : 'Contact Us' },
  ];

  return (
    <div
      id="mobile-navigation-drawer"
      className="max-h-[calc(100dvh-132px)] overflow-y-auto border-t border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3.5 pb-6 lg:hidden shadow-xl"
    >
      {/* Mobile Quick Grid Tiles */}
      <div className="mb-3 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onSelect('products')}
          className="flex min-h-[46px] items-center justify-between rounded-[14px] border border-[#8FD85B]/45 bg-[#EAF6E5] px-3.5 py-2.5 text-left text-xs font-bold text-[#174B3D] cursor-pointer"
        >
          <span>{isId ? 'Semua Produk' : 'All Products'}</span>
        </button>
        <button
          type="button"
          onClick={() => onSelect(authUser ? 'portal' : 'track')}
          className="flex min-h-[46px] items-center justify-between rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] px-3.5 py-2.5 text-left text-xs font-bold text-[#174B3D] cursor-pointer"
        >
          <span>{authUser ? t.nav.portal : t.nav.trackOrder}</span>
        </button>
      </div>

      <nav
        aria-label={isId ? 'Navigasi seluler' : 'Mobile navigation'}
        className="flex flex-col gap-1 rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-2"
      >
        {allNavLinks.map((item) => {
          const isActive = activeRoute === item.route;
          return (
            <button
              key={item.route}
              type="button"
              onClick={() => onSelect(item.route)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-[12px] px-3.5 py-2 text-left text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#EAF6E5] text-[#174B3D] font-semibold'
                  : 'text-[#171A18] hover:bg-[#F8FAF8]'
              }`}
            >
              <span>{item.label}</span>
              {isActive ? (
                <span className="text-[11px] font-bold text-[#174B3D]">
                  {isId ? 'Aktif' : 'Active'}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="mt-3 border-t border-[#E7EBE8] pt-3">
        <Button variant="secondary" fullWidth onClick={onOpenCart}>
          {isId ? 'Keranjang Belanja' : t.nav.bag} ({cartCount})
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5">
        {authUser ? (
          <>
            <Button variant="outline" fullWidth onClick={onOpenNotifications}>
              <Bell className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span>
                {isId ? 'Pusat Notifikasi' : 'Notifications'}
                {unreadNotifCount > 0 ? ` (${unreadNotifCount})` : ''}
              </span>
            </Button>
            {isEnterpriseConsoleRole(authUser.roleCode, authUser.secondaryRoles) ? (
              <Button variant="deep" fullWidth onClick={() => onSelect('admin')}>
                {isId ? 'Buka Konsol Admin' : 'Open Admin Console'}
              </Button>
            ) : null}
            <Button variant="outline" fullWidth onClick={onLogout}>
              {t.nav.signOut}
            </Button>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="outline" fullWidth onClick={() => onSelect('login')}>
              {t.nav.login}
            </Button>
            <Button variant="deep" fullWidth onClick={() => onSelect('register')}>
              {t.nav.register}
            </Button>
          </div>
        )}
        <PWAInstallButton fullWidth variant="secondary" />
      </div>

      <div className="mt-3 flex items-center justify-between rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
          <Globe className="h-4 w-4" aria-hidden="true" />
          <span>{isId ? 'Pilihan Bahasa' : 'Language'}</span>
        </div>
        <div role="group" aria-label={t.switchLanguageAria} className="inline-flex gap-1.5">
          <button
            type="button"
            onClick={() => onChangeLanguage('en')}
            aria-pressed={language === 'en'}
            className={`min-h-[36px] rounded-[10px] px-3 py-1 text-xs font-semibold cursor-pointer ${
              language === 'en'
                ? 'bg-[#174B3D] text-[#FFFFFF]'
                : 'bg-[#F8FAF8] text-[#68716B] border border-[#E7EBE8]'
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
                ? 'bg-[#174B3D] text-[#FFFFFF]'
                : 'bg-[#F8FAF8] text-[#68716B] border border-[#E7EBE8]'
            }`}
          >
            ID
          </button>
        </div>
      </div>
    </div>
  );
}
