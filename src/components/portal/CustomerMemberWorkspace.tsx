import {
  BadgeCheck,
  Bell,
  Briefcase,
  Handshake,
  Heart,
  HelpCircle,
  Home,
  KeyRound,
  LogOut,
  MapPin,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Store,
  User,
  UserCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { OrderRecord, WishlistItemRecord } from '../../shared/commerce';
import type {
  AddressRecord,
  AppRoute,
  AuthenticatedUser,
  PartnerApplicationRecord,
  ProductCategoryRecord,
  ProductRecord,
  ProductVariantSummary,
} from '../../shared/ecosystem';
import type { WorkspaceMembershipOption } from '../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { DGOINKS_LOGO_SRC } from '../BrandMark';
import { MemberOrdersPanel } from './MemberOrdersPanel';
import { MemberWishlistPanel } from './MemberWishlistPanel';
import {
  CustomerAccountHubView,
  type CustomerAccountSection,
} from './member/CustomerAccountHubView';
import {
  CustomerHomeView,
  type CustomerMemberTabKey,
  type MemberNotificationSnippet,
} from './member/CustomerHomeView';
import { CustomerShopView } from './member/CustomerShopView';

interface CustomerMemberWorkspaceProps {
  user: AuthenticatedUser;
  products: ProductRecord[];
  categories: ProductCategoryRecord[];
  addresses: AddressRecord[];
  applications: PartnerApplicationRecord[];
  wishlistItems: WishlistItemRecord[];
  wishlistLoading: boolean;
  cartCount: number;
  unreadNotifCount: number;
  availableWorkspaces: WorkspaceMembershipOption[];
  initialTab?: CustomerMemberTabKey;
  initialAccountSection?: CustomerAccountSection;
  isWishlisted: (productId: string, variantId?: string | null) => boolean;
  onToggleWishlist: (product: ProductRecord, variant?: ProductVariantSummary | null) => void;
  onAddToCart: (product: ProductRecord, qty?: number, variant?: ProductVariantSummary | null) => void;
  onMoveWishlistToCart: (item: WishlistItemRecord) => Promise<void>;
  onRemoveWishlistItem: (productId: string, variantId?: string | null) => Promise<void>;
  onOpenProduct: (productId: string) => void;
  onOpenCart: () => void;
  onUnreadNotifCountChange?: (count: number) => void;
  onSwitchWorkspace?: (roleCode: string) => void;
  onUserUpdated: (user: AuthenticatedUser) => void;
  onVerifyNavigate?: (verificationToken: string) => void;
  onNavigate: (route: AppRoute) => void;
  onPublicDataChanged: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export function CustomerMemberWorkspace({
  user,
  products,
  categories,
  addresses,
  applications,
  wishlistItems,
  wishlistLoading,
  cartCount,
  unreadNotifCount,
  availableWorkspaces,
  initialTab = 'beranda',
  initialAccountSection = 'menu',
  isWishlisted,
  onToggleWishlist,
  onAddToCart,
  onMoveWishlistToCart,
  onRemoveWishlistItem,
  onOpenProduct,
  onOpenCart,
  onUnreadNotifCountChange,
  onSwitchWorkspace,
  onUserUpdated,
  onVerifyNavigate,
  onNavigate,
  onPublicDataChanged,
  onLogout,
}: CustomerMemberWorkspaceProps) {
  const { language, bi } = useLocalizedCopy();
  const [activeTab, setActiveTab] = useState<CustomerMemberTabKey>(initialTab);
  const [accountSection, setAccountSection] =
    useState<CustomerAccountSection>(initialAccountSection);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [notifications, setNotifications] = useState<MemberNotificationSnippet[]>([]);
  const [liveUnreadCount, setLiveUnreadCount] = useState(unreadNotifCount);

  useEffect(() => {
    setLiveUnreadCount(unreadNotifCount);
  }, [unreadNotifCount]);

  useEffect(() => {
    setActiveTab(initialTab);
    setAccountSection(initialAccountSection);
  }, [initialTab, initialAccountSection]);

  const loadMemberData = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const [ordRes, notifRes] = await Promise.all([
        apiFetch('/api/orders/mine', { credentials: 'same-origin' }),
        apiFetch('/api/notifications?limit=3', { credentials: 'same-origin' }),
      ]);
      if (ordRes.ok) {
        const ordJson = await ordRes.json();
        setOrders(Array.isArray(ordJson.items) ? ordJson.items : []);
      }
      if (notifRes.ok) {
        const notifJson = await notifRes.json();
        setNotifications(Array.isArray(notifJson.items) ? notifJson.items : []);
        if (typeof notifJson.unreadCount === 'number') {
          setLiveUnreadCount(notifJson.unreadCount);
          onUnreadNotifCountChange?.(notifJson.unreadCount);
        }
      }
    } catch {
      // Non-fatal network fetch error
    } finally {
      setOrdersLoading(false);
    }
  }, [onUnreadNotifCountChange]);

  useEffect(() => {
    void loadMemberData();
  }, [loadMemberData]);

  const navigateTab = (tab: CustomerMemberTabKey, sub?: CustomerAccountSection) => {
    setActiveTab(tab);
    if (tab === 'akun') {
      setAccountSection(sub ?? 'menu');
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openAccountSection = (section: CustomerAccountSection) => {
    setActiveTab('akun');
    setAccountSection(section);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const initials = user.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const partnerWorkspaces = availableWorkspaces.filter((w) => w.roleCode !== 'customer_member');

  const bottomTabs: Array<{
    key: CustomerMemberTabKey;
    label: string;
    Icon: typeof Home;
    badge?: number;
  }> = [
    { key: 'beranda', label: bi('Beranda', 'Home'), Icon: Home },
    { key: 'belanja', label: bi('Belanja', 'Shop'), Icon: Store },
    { key: 'pesanan', label: bi('Pesanan', 'Orders'), Icon: ShoppingBag },
    {
      key: 'favorit',
      label: bi('Favorit', 'Favorites'),
      Icon: Heart,
      badge: wishlistItems.length,
    },
    { key: 'akun', label: bi('Akun', 'Account'), Icon: User },
  ];

  const desktopMainItems: Array<{
    tab: CustomerMemberTabKey;
    label: string;
    Icon: typeof Home;
    badge?: number;
  }> = [
    { tab: 'beranda', label: bi('Beranda', 'Home'), Icon: Home },
    { tab: 'belanja', label: bi('Belanja Produk', 'Shop Products'), Icon: Store },
    { tab: 'pesanan', label: bi('Riwayat Pesanan', 'Order History'), Icon: Receipt },
    {
      tab: 'favorit',
      label: bi('Favorit / Wishlist', 'Wishlist'),
      Icon: Heart,
      badge: wishlistItems.length,
    },
  ];

  const desktopAccountItems: Array<{
    section: CustomerAccountSection;
    label: string;
    Icon: typeof UserCircle;
    badge?: number;
  }> = [
    { section: 'profile', label: bi('Profil Saya', 'My Profile'), Icon: UserCircle },
    { section: 'digital_card', label: bi('Kartu Digital Member', 'Digital Member Card'), Icon: BadgeCheck },
    { section: 'addresses', label: bi('Alamat Saya', 'My Addresses'), Icon: MapPin },
    { section: 'affiliate_door', label: bi('Affiliate Reseller', 'Affiliate Reseller'), Icon: Handshake },
    { section: 'hub_door', label: bi('Kemitraan DGOINKS HUB', 'DGOINKS HUB Partnership'), Icon: Briefcase },
    { section: 'kemitraan_saya', label: bi('Semua Kemitraan Saya', 'All My Partnerships'), Icon: Handshake },
    {
      section: 'notifications',
      label: bi('Notifikasi', 'Notifications'),
      Icon: Bell,
      badge: liveUnreadCount,
    },
    { section: 'help', label: bi('Pusat Bantuan', 'Help Center'), Icon: HelpCircle },
    { section: 'security', label: bi('Pengaturan Akun', 'Account Settings'), Icon: KeyRound },
  ];

  return (
    <div
      className="min-h-screen bg-[#F8FAF8] text-[#171A18] pb-[78px] lg:pb-10"
      data-testid="customer-member-workspace"
    >
      {/* Mobile-First Sticky App Bar matching Affiliate Virtual Office (desktop uses single global Header) */}
      <div className="sticky top-0 z-30 border-b border-[#E7EBE8] bg-[#F8FAF8]/95 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigateTab('beranda')}
              className="inline-flex items-center gap-2 shrink-0 rounded-lg cursor-pointer"
              aria-label={bi('Beranda Member DGOINKS', 'DGOINKS Member Home')}
            >
              <span className="inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-0.5">
                <img
                  src={DGOINKS_LOGO_SRC}
                  alt="DGOINKS"
                  className="h-full w-full object-contain"
                />
              </span>
              <span className="font-display text-base font-bold tracking-tight text-[#174B3D]">
                DGOINKS
              </span>
            </button>
            <span className="inline-flex md:hidden rounded-[6px] bg-[#EAF6E5] px-2 py-0.5 font-mono text-[11px] font-bold text-[#174B3D] shrink-0">
              {user.memberId}
            </span>
            <span className="hidden md:inline-block text-xs font-medium text-[#68716B] truncate">
              · {bi('Halo,', 'Hello,')} <strong className="text-[#171A18]">{user.fullName}</strong> (
              <span className="font-mono font-semibold text-[#174B3D]">{user.memberId}</span>)
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {partnerWorkspaces.length > 0 && onSwitchWorkspace ? (
              <div className="hidden xl:flex items-center gap-1 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-1">
                {availableWorkspaces.map((ws) => (
                  <button
                    key={ws.roleCode}
                    type="button"
                    onClick={() => onSwitchWorkspace(ws.roleCode)}
                    className={`rounded-[7px] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                      ws.roleCode === 'customer_member'
                        ? 'bg-[#174B3D] text-[#FFFFFF]'
                        : 'text-[#68716B] hover:text-[#171A18]'
                    }`}
                  >
                    {language === 'id' ? ws.labelId : ws.labelEn}
                  </button>
                ))}
              </div>
            ) : null}

            <button
              type="button"
              onClick={onOpenCart}
              aria-label={bi('Keranjang Belanja', 'Shopping Cart')}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <ShoppingCart className="h-[20px] w-[20px]" strokeWidth={1.9} aria-hidden="true" />
              {cartCount > 0 ? (
                <span className="absolute right-1 top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                  {cartCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => openAccountSection('notifications')}
              aria-label={bi('Notifikasi', 'Notifications')}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <Bell className="h-[20px] w-[20px]" strokeWidth={1.9} aria-hidden="true" />
              {liveUnreadCount > 0 ? (
                <span className="absolute right-1.5 top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                  {liveUnreadCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => navigateTab('akun', 'menu')}
              aria-label={bi('Akun & Profil', 'Account & Profile')}
              className="inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-[#174B3D] font-display text-xs font-bold text-[#FFFFFF] cursor-pointer"
            >
              {user.profilePhotoUrl ? (
                <img
                  src={user.profilePhotoUrl}
                  alt={user.fullName}
                  className="h-full w-full object-cover"
                />
              ) : (
                initials || 'DG'
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Layout */}
      <div className="mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block lg:col-span-3 no-print">
            <div className="sticky top-[76px] space-y-4 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-3.5">
              <div className="space-y-1">
                <p className="px-2.5 pt-1 text-[11px] font-bold tracking-wider text-[#68716B]">
                  {bi('BELANJA & PESANAN', 'SHOP & ORDERS')}
                </p>
                <nav aria-label={bi('Menu utama member', 'Member primary navigation')} className="space-y-0.5">
                  {desktopMainItems.map(({ tab, label, Icon, badge }) => {
                    const active = activeTab === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => navigateTab(tab)}
                        aria-current={active ? 'page' : undefined}
                        className={`flex w-full min-h-[40px] items-center justify-between gap-2.5 rounded-[11px] px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EAF6E5] text-[#174B3D]'
                            : 'text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#171A18]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">{label}</span>
                        </span>
                        {badge && badge > 0 ? (
                          <span className="rounded-[6px] bg-[#174B3D] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                            {badge}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="space-y-1 border-t border-[#E7EBE8] pt-3">
                <p className="px-2.5 pt-1 text-[11px] font-bold tracking-wider text-[#68716B]">
                  {bi('AKUN & LAYANAN', 'ACCOUNT & SERVICES')}
                </p>
                <nav aria-label={bi('Menu akun member', 'Member account navigation')} className="space-y-0.5">
                  {desktopAccountItems.map(({ section, label, Icon, badge }) => {
                    const active = activeTab === 'akun' && accountSection === section;
                    return (
                      <button
                        key={section}
                        type="button"
                        onClick={() => openAccountSection(section)}
                        aria-current={active ? 'page' : undefined}
                        className={`flex w-full min-h-[40px] items-center justify-between gap-2.5 rounded-[11px] px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EAF6E5] text-[#174B3D]'
                            : 'text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#171A18]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">{label}</span>
                        </span>
                        {badge && badge > 0 ? (
                          <span className="rounded-[6px] bg-[#174B3D] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                            {badge}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </nav>
              </div>

              {partnerWorkspaces.length > 0 && onSwitchWorkspace ? (
                <div className="space-y-1 border-t border-[#E7EBE8] pt-3">
                  {partnerWorkspaces.map((ws) => (
                    <button
                      key={ws.roleCode}
                      type="button"
                      onClick={() => onSwitchWorkspace(ws.roleCode)}
                      className="flex w-full min-h-[40px] items-center gap-2.5 rounded-[11px] bg-[#EAF6E5] px-3 py-2 text-left text-xs font-bold text-[#174B3D] hover:bg-[#DDF2C5] cursor-pointer"
                    >
                      <Briefcase className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {ws.roleCode === 'reseller'
                          ? bi('Virtual Office Reseller', 'Reseller Virtual Office')
                          : language === 'id'
                            ? ws.labelId
                            : ws.labelEn}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="border-t border-[#E7EBE8] pt-3">
                <button
                  type="button"
                  onClick={() => void onLogout()}
                  className="flex w-full min-h-[38px] items-center gap-2.5 rounded-[11px] px-3 py-2 text-xs font-semibold text-[#9F303F] hover:bg-[#FCEEEF] cursor-pointer"
                >
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{bi('Keluar', 'Sign Out')}</span>
                </button>
              </div>
            </div>
          </aside>

          {/* Main Workspace Area */}
          <div className="min-w-0 lg:col-span-9">
            {activeTab === 'beranda' ? (
              <CustomerHomeView
                user={user}
                products={products}
                categories={categories}
                orders={orders}
                ordersLoading={ordersLoading}
                notifications={notifications}
                unreadNotifCount={liveUnreadCount}
                cartCount={cartCount}
                applications={applications}
                availableWorkspaces={availableWorkspaces}
                isWishlisted={isWishlisted}
                onToggleWishlist={onToggleWishlist}
                onAddToCart={onAddToCart}
                onOpenProductDetail={(product) => onOpenProduct(product.id)}
                onSwitchTab={(tab) => navigateTab(tab)}
                onOpenAccountSection={openAccountSection}
                onOpenCart={onOpenCart}
                onSwitchWorkspace={onSwitchWorkspace}
              />
            ) : null}

            {activeTab === 'belanja' ? (
              <CustomerShopView
                products={products}
                categories={categories}
                isWishlisted={isWishlisted}
                onToggleWishlist={onToggleWishlist}
                onAddToCart={onAddToCart}
              />
            ) : null}

            {activeTab === 'pesanan' ? (
              <MemberOrdersPanel
                onNavigate={onNavigate}
                onPublicDataChanged={async () => {
                  await loadMemberData();
                  await onPublicDataChanged();
                }}
              />
            ) : null}

            {activeTab === 'favorit' ? (
              <MemberWishlistPanel
                items={wishlistItems}
                loading={wishlistLoading}
                onMoveToCart={onMoveWishlistToCart}
                onRemoveItem={onRemoveWishlistItem}
                onOpenProduct={onOpenProduct}
                onNavigate={onNavigate}
              />
            ) : null}

            {activeTab === 'akun' ? (
              <CustomerAccountHubView
                user={user}
                section={accountSection}
                addresses={addresses}
                unreadNotifCount={liveUnreadCount}
                wishlistCount={wishlistItems.length}
                availableWorkspaces={availableWorkspaces}
                onChangeSection={setAccountSection}
                onSwitchMainTab={(tab) => navigateTab(tab)}
                onSwitchWorkspace={onSwitchWorkspace}
                onUserUpdated={onUserUpdated}
                onRefreshAll={async () => {
                  await loadMemberData();
                  await onPublicDataChanged();
                }}
                onUnreadNotifCountChange={(cnt) => {
                  setLiveUnreadCount(cnt);
                  onUnreadNotifCountChange?.(cnt);
                }}
                onVerifyNavigate={onVerifyNavigate}
                onNavigate={onNavigate}
                onLogout={onLogout}
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* Mobile Fixed 5-Tab Bottom Navigation Bar */}
      <nav
        aria-label={bi('Navigasi Member Seluler', 'Mobile Member Navigation')}
        data-testid="customer-member-bottom-nav"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-[#E7EBE8] bg-[#FFFFFF] pb-[env(safe-area-inset-bottom)] lg:hidden no-print"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1.5">
          {bottomTabs.map(({ key, label, Icon, badge }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => navigateTab(key, key === 'akun' ? 'menu' : undefined)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex h-12 flex-col items-center justify-center gap-1 px-1 text-[11px] transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#174B3D] font-bold'
                    : 'text-[#68716B] hover:text-[#171A18] font-medium'
                }`}
              >
                <div className="relative">
                  <Icon
                    className="h-5 w-5"
                    strokeWidth={isActive ? 2.25 : 1.75}
                    aria-hidden="true"
                  />
                  {badge && badge > 0 ? (
                    <span className="absolute -right-2.5 -top-1 inline-flex h-4 min-w-[14px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[9px] font-bold tabular-nums text-[#8FD85B]">
                      {badge}
                    </span>
                  ) : null}
                </div>
                <span className="truncate max-w-full leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
