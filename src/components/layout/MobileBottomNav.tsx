import { Home, LayoutGrid, PackageSearch, ShoppingBag, User } from 'lucide-react';
import type { AppRoute, AuthenticatedUser } from '../../shared/ecosystem';
import type { LanguageCode } from '../../shared/i18n';

interface MobileBottomNavProps {
  activeRoute: AppRoute;
  authUser: AuthenticatedUser | null;
  cartCount: number;
  language: LanguageCode;
  onNavigate: (route: AppRoute) => void;
  onOpenCart: () => void;
}

export function MobileBottomNav({
  activeRoute,
  authUser,
  cartCount,
  language,
  onNavigate,
  onOpenCart,
}: MobileBottomNavProps) {
  const isId = language === 'id';

  const accountRoute: AppRoute = authUser ? 'portal' : 'login';
  const isAccountActive =
    activeRoute === 'portal' || activeRoute === 'login' || activeRoute === 'register';

  const navItems: Array<{
    key: string;
    label: string;
    active: boolean;
    badge?: number;
    onClick: () => void;
    Icon: typeof Home;
  }> = [
    {
      key: 'home',
      label: isId ? 'Beranda' : 'Home',
      active: activeRoute === 'home',
      onClick: () => onNavigate('home'),
      Icon: Home,
    },
    {
      key: 'products',
      label: isId ? 'Produk' : 'Catalog',
      active: activeRoute === 'products' || activeRoute === 'ingredients',
      onClick: () => onNavigate('products'),
      Icon: LayoutGrid,
    },
    {
      key: 'track',
      label: isId ? 'Cek Resi' : 'Track',
      active: activeRoute === 'track',
      onClick: () => onNavigate('track'),
      Icon: PackageSearch,
    },
    {
      key: 'bag',
      label: isId ? 'Tas' : 'Bag',
      active: activeRoute === 'checkout',
      badge: cartCount,
      onClick: onOpenCart,
      Icon: ShoppingBag,
    },
    {
      key: 'account',
      label: authUser ? (isId ? 'Portal' : 'Portal') : isId ? 'Masuk' : 'Login',
      active: isAccountActive,
      onClick: () => onNavigate(accountRoute),
      Icon: User,
    },
  ];

  return (
    <nav
      aria-label={isId ? 'Navigasi cepat seluler' : 'Mobile quick navigation'}
      className="fixed bottom-0 inset-x-0 z-40 border-t border-[#DCE8D0] bg-[#FAFFF4]/95 backdrop-blur-md shadow-[0_-4px_18px_rgba(40,100,59,0.08)] lg:hidden no-print"
    >
      <div className="mx-auto grid h-[58px] max-w-lg grid-cols-5 items-center px-1.5">
        {navItems.map(({ key, label, active, badge, onClick, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={onClick}
            aria-current={active ? 'page' : undefined}
            className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-[14px] px-1 text-[11px] transition-colors cursor-pointer ${
              active
                ? 'bg-[#DDF2C5] text-[#28643B] font-bold'
                : 'text-[#5A695E] hover:bg-[#DDF2C5]/40 hover:text-[#28643B] font-medium'
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              {typeof badge === 'number' && badge > 0 ? (
                <span className="absolute -right-2.5 -top-1.5 inline-flex min-w-[16px] h-4 items-center justify-center rounded-full bg-[#A8D92F] px-1 text-[10px] font-bold text-[#17211B] border border-[#28643B]/20 tabular-nums">
                  {badge > 99 ? '99+' : badge}
                </span>
              ) : null}
            </span>
            <span className="truncate max-w-full leading-none">{label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
