import { FolderTree, Home, LayoutGrid, ShoppingBag, User } from 'lucide-react';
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
      key: 'categories',
      label: isId ? 'Kategori' : 'Category',
      active: activeRoute === 'categories',
      onClick: () => onNavigate('categories'),
      Icon: FolderTree,
    },
    {
      key: 'bag',
      label: isId ? 'Keranjang' : 'Bag',
      active: activeRoute === 'checkout',
      badge: cartCount,
      onClick: onOpenCart,
      Icon: ShoppingBag,
    },
    {
      key: 'account',
      label: authUser ? (isId ? 'Portal' : 'Portal') : isId ? 'Akun' : 'Account',
      active: isAccountActive,
      onClick: () => onNavigate(accountRoute),
      Icon: User,
    },
  ];

  return (
    <nav
      aria-label={isId ? 'Navigasi cepat seluler' : 'Mobile quick navigation'}
      className="fixed bottom-0 inset-x-0 z-40 border-t border-[#E7EBE8] bg-[#FFFFFF]/95 backdrop-blur-md shadow-[0_-4px_18px_rgba(23,75,61,0.06)] lg:hidden no-print"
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
                ? 'bg-[#EAF6E5] text-[#174B3D] font-bold'
                : 'text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#174B3D] font-medium'
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              {typeof badge === 'number' && badge > 0 ? (
                <span className="absolute -right-2.5 -top-1.5 inline-flex min-w-[16px] h-4 items-center justify-center rounded-full bg-[#8FD85B] px-1 text-[10px] font-bold text-[#171A18] border border-[#174B3D]/20 tabular-nums">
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
