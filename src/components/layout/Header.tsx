import { Bell, Globe, Menu, ShieldCheck, ShoppingBag, X } from 'lucide-react';
import type { AppRoute, AuthenticatedUser } from '../../shared/ecosystem';
import { isEnterpriseConsoleRole } from '../../shared/enterpriseAdmin';
import { getSiteTranslations, type LanguageCode } from '../../shared/i18n';
import { BrandMark } from '../BrandMark';
import { Button } from '../ui/Button';
import { MobileMenu } from './MobileMenu';

interface HeaderProps {
  activeRoute: AppRoute;
  authUser: AuthenticatedUser | null;
  cartCount: number;
  unreadNotifCount?: number;
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onNavigate: (route: AppRoute) => void;
  onOpenNotifications?: () => void;
  onOpenCart: () => void;
  onLogout: () => void;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
}

export function Header({
  activeRoute,
  authUser,
  cartCount,
  unreadNotifCount = 0,
  language,
  onChangeLanguage,
  onNavigate,
  onOpenNotifications,
  onOpenCart,
  onLogout,
  mobileMenuOpen,
  onToggleMobileMenu,
}: HeaderProps) {
  const t = getSiteTranslations(language);

  const primaryNav: { route: AppRoute; label: string }[] = [
    { route: 'home', label: t.nav.home },
    { route: 'products', label: t.nav.products },
    { route: 'digital-store', label: t.nav.digitalStore },
    { route: 'track', label: t.nav.trackOrder },
    { route: 'locations', label: t.nav.locations },
    { route: 'partnership', label: t.nav.partnership },
    { route: 'contact', label: t.nav.contact },
  ];

  const handleSelect = (route: AppRoute) => {
    onNavigate(route);
    if (mobileMenuOpen) {
      onToggleMobileMenu();
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#DCE8D0] bg-[#FAFFF4]/95 backdrop-blur-md">
      <div
        aria-hidden="true"
        className="h-[3px] w-full bg-gradient-to-r from-[#28643B] via-[#A8D92F] to-[#63C6E8]"
      />
      <div className="mx-auto flex h-[53px] lg:h-[61px] max-w-7xl items-center justify-between gap-3 sm:gap-5 px-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            handleSelect('home');
          }}
          className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B]"
          aria-label={language === 'id' ? 'Beranda DGOINKS' : 'DGOINKS Home'}
        >
          <BrandMark />
        </a>

        {/* Zone 2: Concise Single-Line Navigation */}
        <nav
          aria-label={language === 'id' ? 'Navigasi utama' : 'Primary navigation'}
          className="hidden lg:flex items-center gap-4 xl:gap-5"
        >
          {primaryNav.map((item) => {
            const isActive =
              activeRoute === item.route ||
              (item.route === 'products' && activeRoute === 'ingredients') ||
              (item.route === 'digital-store' &&
                (activeRoute === 'digital-store-history' ||
                  activeRoute.startsWith('digital-payment-'))) ||
              (item.route === 'contact' && activeRoute === 'faq');
            return (
              <a
                key={item.route}
                href={`#${item.route}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleSelect(item.route);
                }}
                aria-current={activeRoute === item.route ? 'page' : undefined}
                className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] rounded ${
                  isActive
                    ? 'text-[#28643B] font-semibold'
                    : 'text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                {item.label}
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[15px] h-[3px] rounded-full bg-gradient-to-r from-[#75B843] via-[#A8D92F] to-[#63C6E8]"
                  />
                ) : null}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Language Switcher + Bag + Auth / Portal Action */}
        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          <div
            role="group"
            aria-label={t.switchLanguageAria}
            className="inline-flex h-9 items-center gap-0.5 rounded-[11px] border border-[#DCE8D0] bg-[#FFFFFF] p-0.5"
          >
            <Globe className="ml-2 mr-1 h-3.5 w-3.5 text-[#4F9D45]" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onChangeLanguage('en')}
              aria-pressed={language === 'en'}
              aria-label="Switch language to English"
              className={`h-7 rounded-[8px] px-2 text-xs font-semibold transition-colors cursor-pointer ${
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
              aria-label="Ganti bahasa ke Indonesia"
              className={`h-7 rounded-[8px] px-2 text-xs font-semibold transition-colors cursor-pointer ${
                language === 'id'
                  ? 'bg-[#DDF2C5] text-[#28643B] shadow-xs'
                  : 'text-[#5A695E] hover:text-[#17211B]'
              }`}
            >
              ID
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenCart}
            aria-label={
              language === 'id'
                ? `Buka tas belanja (${cartCount} item)`
                : `Open shopping bag (${cartCount} items)`
            }
            className="inline-flex h-9 items-center gap-1.5 rounded-[11px] border border-[#63C6E8]/55 bg-[#ECF9FE] px-3 text-xs font-semibold whitespace-nowrap shrink-0 text-[#0E5A75] hover:bg-[#DCF3FC] transition-colors cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {t.nav.bag}
              {cartCount > 0 ? ` (${cartCount})` : ''}
            </span>
          </button>

          {authUser ? (
            <>
              <button
                type="button"
                onClick={onOpenNotifications}
                data-testid="header-notif-bell"
                aria-label={
                  language === 'id'
                    ? `Pusat Notifikasi (${unreadNotifCount} belum dibaca)`
                    : `Notification Center (${unreadNotifCount} unread)`
                }
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-[11px] border border-[#DCE8D0] bg-[#FFFFFF] text-[#28643B] hover:bg-[#DDF2C5] transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadNotifCount > 0 ? (
                  <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#28643B] px-1 text-[10px] font-bold tabular-nums text-[#A8D92F]">
                    {unreadNotifCount}
                  </span>
                ) : null}
              </button>
              {isEnterpriseConsoleRole(authUser.roleCode, authUser.secondaryRoles) ? (
                <button
                  type="button"
                  onClick={() => handleSelect('admin')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[11px] border border-[#D8C49A] bg-[#FFF5DD] px-3 text-xs font-semibold whitespace-nowrap shrink-0 text-[#28643B] hover:bg-[#FCEEBE] transition-colors cursor-pointer"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#4F9D45]" aria-hidden="true" />
                  <span>{language === 'id' ? 'Konsol Admin' : 'Admin Console'}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={onLogout}
                className="px-3 py-2 text-sm font-medium whitespace-nowrap shrink-0 rounded-[10px] text-[#5A695E] hover:text-[#17211B] hover:bg-[#DDF2C5]/40 transition-colors cursor-pointer"
              >
                {t.nav.signOut}
              </button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleSelect('portal')}
                aria-current={activeRoute === 'portal' ? 'page' : undefined}
              >
                {t.nav.portal}
              </Button>
            </>
          ) : (
            <>
              <a
                href="#login"
                onClick={(e) => {
                  e.preventDefault();
                  handleSelect('login');
                }}
                aria-current={activeRoute === 'login' ? 'page' : undefined}
                className={`px-3 py-2 text-sm font-medium whitespace-nowrap shrink-0 rounded-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] ${
                  activeRoute === 'login'
                    ? 'bg-[#DDF2C5] text-[#28643B]'
                    : 'text-[#5A695E] hover:text-[#17211B] hover:bg-[#DDF2C5]/35'
                }`}
              >
                {t.nav.login}
              </a>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleSelect('register')}
                aria-current={activeRoute === 'register' ? 'page' : undefined}
              >
                {t.nav.register}
              </Button>
            </>
          )}
        </div>

        {/* Mobile Actions: Compact Language Switch + Bag + Menu Toggle */}
        <div className="flex items-center gap-1.5 lg:hidden">
          <button
            type="button"
            onClick={() => onChangeLanguage(language === 'en' ? 'id' : 'en')}
            aria-label={t.switchLanguageAria}
            className="inline-flex h-10 items-center gap-1 rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#28643B] hover:bg-[#DDF2C5]/50 cursor-pointer"
          >
            <Globe className="h-3.5 w-3.5 text-[#4F9D45]" aria-hidden="true" />
            <span>{language.toUpperCase()}</span>
          </button>
          <button
            type="button"
            onClick={onOpenCart}
            aria-label={
              language === 'id'
                ? `Buka tas belanja (${cartCount} item)`
                : `Open shopping bag (${cartCount} items)`
            }
            className="inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-[#63C6E8]/60 bg-[#ECF9FE] px-2.5 text-xs font-semibold text-[#0E5A75] hover:bg-[#DCF3FC] cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            <span className="tabular-nums">{cartCount}</span>
          </button>
          {authUser ? (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={
                language === 'id'
                  ? `Pusat Notifikasi (${unreadNotifCount} belum dibaca)`
                  : `Notification Center (${unreadNotifCount} unread)`
              }
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] text-[#28643B] hover:bg-[#DDF2C5] cursor-pointer"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadNotifCount > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#28643B] px-1 text-[10px] font-bold text-[#A8D92F]">
                  {unreadNotifCount}
                </span>
              ) : null}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onToggleMobileMenu}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
            aria-label={
              mobileMenuOpen
                ? language === 'id'
                  ? 'Tutup menu navigasi'
                  : 'Close navigation menu'
                : language === 'id'
                  ? 'Buka menu navigasi'
                  : 'Open navigation menu'
            }
            className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] text-[#17211B] hover:bg-[#DDF2C5]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] cursor-pointer"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen ? (
        <MobileMenu
          activeRoute={activeRoute}
          authUser={authUser}
          cartCount={cartCount}
          unreadNotifCount={unreadNotifCount}
          language={language}
          onChangeLanguage={onChangeLanguage}
          onSelect={handleSelect}
          onOpenNotifications={() => {
            onOpenNotifications?.();
            onToggleMobileMenu();
          }}
          onOpenCart={onOpenCart}
          onLogout={onLogout}
        />
      ) : null}
    </header>
  );
}
