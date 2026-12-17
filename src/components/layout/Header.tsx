import { Bell, Menu, ShieldCheck, ShoppingBag, X } from 'lucide-react';
import type { AppRoute, AuthenticatedUser } from '../../shared/ecosystem';
import { isEnterpriseConsoleRole } from '../../shared/enterpriseAdmin';
import { getSiteTranslations, type LanguageCode } from '../../shared/i18n';
import { BrandMark } from '../BrandMark';
import { PWAInstallButton } from '../pwa/PWAControls';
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
  hideOnMobile?: boolean;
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
  hideOnMobile = false,
}: HeaderProps) {
  const t = getSiteTranslations(language);

  const primaryNav: { route: AppRoute; label: string }[] = [
    { route: 'home', label: t.nav.home },
    { route: 'products', label: language === 'id' ? 'Semua Produk' : 'All Products' },
    { route: 'categories', label: language === 'id' ? 'Kategori' : 'Categories' },
    { route: 'locations', label: 'DGOINKS HUB' },
    { route: 'about', label: language === 'id' ? 'Tentang Kami' : 'About' },
  ];

  const handleSelect = (route: AppRoute) => {
    onNavigate(route);
    if (mobileMenuOpen) {
      onToggleMobileMenu();
    }
  };

  return (
    <header
      className={`${
        hideOnMobile ? 'hidden lg:block ' : ''
      }sticky top-0 z-40 border-b border-[#E7EBE8] bg-[#FFFFFF]/95 backdrop-blur-md`}
    >
      <div
        aria-hidden="true"
        className="h-[3px] w-full bg-gradient-to-r from-[#174B3D] via-[#8FD85B] to-[#EAF6E5]"
      />
      <div className="mx-auto flex h-[56px] lg:h-[64px] max-w-7xl items-center justify-between gap-3 sm:gap-6 px-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            handleSelect('home');
          }}
          className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D] shrink-0"
          aria-label={language === 'id' ? 'Beranda DGOINKS' : 'DGOINKS Home'}
        >
          <BrandMark />
        </a>

        {/* Zone 2: Concise 5-Link Single-Line Navigation */}
        <nav
          aria-label={language === 'id' ? 'Navigasi utama' : 'Primary navigation'}
          className="hidden lg:flex items-center gap-5 xl:gap-6"
        >
          {primaryNav.map((item) => {
            const isActive =
              activeRoute === item.route ||
              (item.route === 'products' && activeRoute === 'ingredients') ||
              (item.route === 'about' && (activeRoute === 'commitment' || activeRoute === 'faq' || activeRoute === 'contact'));
            return (
              <a
                key={item.route}
                href={`#${item.route}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleSelect(item.route);
                }}
                aria-current={activeRoute === item.route ? 'page' : undefined}
                className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D] rounded ${
                  isActive
                    ? 'text-[#174B3D] font-semibold'
                    : 'text-[#68716B] hover:text-[#171A18]'
                }`}
              >
                {item.label}
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[17px] h-[3px] rounded-full bg-[#174B3D]"
                  />
                ) : null}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Bag + Primary Account Action */}
        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onOpenCart}
            data-testid="header-cart-button"
            aria-label={
              language === 'id'
                ? `Buka keranjang belanja (${cartCount} item)`
                : `Open shopping bag (${cartCount} items)`
            }
            className="inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-[#E7EBE8] bg-[#EAF6E5] px-3.5 text-xs font-semibold whitespace-nowrap shrink-0 text-[#174B3D] hover:bg-[#DCF0D4] transition-colors cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {language === 'id' ? 'Keranjang' : t.nav.bag}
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
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] text-[#174B3D] hover:bg-[#EAF6E5] transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadNotifCount > 0 ? (
                  <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                    {unreadNotifCount}
                  </span>
                ) : null}
              </button>
              {isEnterpriseConsoleRole(authUser.roleCode, authUser.secondaryRoles) ? (
                <button
                  type="button"
                  onClick={() => handleSelect('admin')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-[#8FD85B]/60 bg-[#EAF6E5] px-3 text-xs font-semibold whitespace-nowrap shrink-0 text-[#174B3D] hover:bg-[#DCF0D4] transition-colors cursor-pointer"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                  <span>{language === 'id' ? 'Admin' : 'Admin'}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={onLogout}
                className="px-2.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 rounded-[10px] text-[#68716B] hover:text-[#171A18] hover:bg-[#F8FAF8] transition-colors cursor-pointer"
              >
                {t.nav.signOut}
              </button>
              <Button
                variant="deep"
                size="sm"
                onClick={() => handleSelect('portal')}
                aria-current={activeRoute === 'portal' ? 'page' : undefined}
              >
                {t.nav.portal}
              </Button>
            </>
          ) : (
            <Button
              variant="deep"
              size="sm"
              onClick={() => handleSelect('login')}
              aria-current={activeRoute === 'login' ? 'page' : undefined}
            >
              {t.nav.login}
            </Button>
          )}
        </div>

        {/* Mobile Actions: Bag + Notifications + Menu Toggle */}
        <div className="flex items-center gap-1.5 lg:hidden">
          <button
            type="button"
            onClick={onOpenCart}
            aria-label={
              language === 'id'
                ? `Buka keranjang belanja (${cartCount} item)`
                : `Open shopping bag (${cartCount} items)`
            }
            className="inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-[#E7EBE8] bg-[#EAF6E5] px-3 text-xs font-semibold text-[#174B3D] hover:bg-[#DCF0D4] cursor-pointer"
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
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadNotifCount > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[10px] font-bold text-[#8FD85B]">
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
            className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:bg-[#EAF6E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D] cursor-pointer"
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
