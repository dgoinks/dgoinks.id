import {
  ArrowRightLeft,
  BadgeCheck,
  BarChart2,
  Bell,
  Box,
  Coins,
  Handshake,
  HelpCircle,
  Home,
  LayoutDashboard,
  Link2,
  LogOut,
  Megaphone,
  QrCode,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingBag,
  User,
  UserCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AppRoute, AuthenticatedUser, ProductRecord } from '../../shared/ecosystem';
import {
  AFFILIATE_VO_MENU_GROUPS,
  AFFILIATE_VO_MOBILE_BOTTOM_TABS,
  type AffiliateMobileTabKey,
  type AffiliateVoMenuKey,
  type WorkspaceMembershipOption,
} from '../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { NotificationCenterView } from '../notifications/NotificationCenterView';
import { ErrorState, LoadingState } from '../ui/StateViews';
import { AffiliateCatalogLinksView } from './affiliate/AffiliateCatalogLinksView';
import { AffiliateHomeView } from './affiliate/AffiliateHomeView';
import { AffiliateOrdersCommissionView } from './affiliate/AffiliateOrdersCommissionView';
import { AffiliatePromoAccountView } from './affiliate/AffiliatePromoAccountView';
import type { AffiliateOverviewData } from './affiliate/types';

interface AffiliateResellerWorkspaceProps {
  user: AuthenticatedUser;
  products?: ProductRecord[];
  unreadNotifCount?: number;
  availableWorkspaces?: WorkspaceMembershipOption[];
  activeWorkspaceRole?: string;
  primaryWorkspaceRole?: string;
  onSwitchWorkspace?: (roleCode: string) => void;
  onSetPrimaryWorkspace?: (roleCode: string) => void;
  onOpenNotificationsTab?: () => void;
  onOpenPortalTab?: (tab: 'kemitraan_saya' | 'orders' | 'wishlist' | 'overview') => void;
  onNavigate?: (route: AppRoute) => void;
  onUserUpdated?: (user: AuthenticatedUser) => void;
  onPublicDataChanged?: () => Promise<void>;
  onLogout?: () => Promise<void>;
}

const VO_MENU_ICONS: Record<AffiliateVoMenuKey, typeof Home> = {
  overview: LayoutDashboard,
  product_catalog: Box,
  affiliate_links: Link2,
  referral_orders: Receipt,
  commission: Coins,
  qr_promotion: QrCode,
  promotional_materials: Megaphone,
  click_statistics: BarChart2,
  profile: UserCircle,
  digital_card: BadgeCheck,
  notifications: Bell,
  help: HelpCircle,
  settings: Settings,
};

const MOBILE_TAB_ICONS: Record<AffiliateMobileTabKey, typeof Home> = {
  overview: Home,
  product_catalog: Box,
  affiliate_links: Link2,
  referral_orders: ShoppingBag,
  account_hub: User,
};

interface OnboardingStorageState {
  stepIndex: number;
  completedSteps: number[];
  dismissed: boolean;
}

export function AffiliateResellerWorkspace({
  user,
  products = [],
  unreadNotifCount = 0,
  availableWorkspaces = [],
  activeWorkspaceRole = 'reseller',
  primaryWorkspaceRole = 'reseller',
  onSwitchWorkspace,
  onSetPrimaryWorkspace,
  onOpenPortalTab,
  onNavigate,
  onUserUpdated,
  onLogout,
}: AffiliateResellerWorkspaceProps) {
  const { language, bi } = useLocalizedCopy();
  const [activeView, setActiveView] = useState<AffiliateVoMenuKey | 'account_hub'>('overview');
  const [data, setData] = useState<AffiliateOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creatingLinkFor, setCreatingLinkFor] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [liveUnreadCount, setLiveUnreadCount] = useState(unreadNotifCount);

  useEffect(() => {
    setLiveUnreadCount(unreadNotifCount);
  }, [unreadNotifCount]);

  const storageKey = `dgoinks_aff_onboarding:${user.id}`;
  const [onboarding, setOnboarding] = useState<OnboardingStorageState>(() => {
    if (typeof window === 'undefined') {
      return { stepIndex: 0, completedSteps: [], dismissed: false };
    }
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<OnboardingStorageState>;
        return {
          stepIndex: typeof parsed.stepIndex === 'number' ? parsed.stepIndex : 0,
          completedSteps: Array.isArray(parsed.completedSteps) ? parsed.completedSteps : [],
          dismissed: Boolean(parsed.dismissed),
        };
      }
    } catch {
      // Ignore storage errors
    }
    return { stepIndex: 0, completedSteps: [], dismissed: false };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(onboarding));
    } catch {
      // Ignore storage failures
    }
  }, [storageKey, onboarding]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/affiliate/overview', { credentials: 'same-origin' });
      const json = await res.json();
      if (!res.ok) {
        setError(
          json.message ??
            bi(
              'Gagal memuat Virtual Office Affiliate Reseller.',
              'Unable to load Affiliate Reseller Virtual Office.'
            )
        );
        return;
      }
      setData(json as AffiliateOverviewData);
    } catch {
      setError(
        bi(
          'Gangguan jaringan saat memuat data Affiliate Reseller.',
          'Network error loading affiliate overview.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [bi]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://dgoinks.id';

  const handleCreateLink = async (productId: string | null, title?: string) => {
    setCreatingLinkFor(productId ?? 'campaign');
    try {
      const res = await apiFetch('/api/affiliate/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId,
          title: title || undefined,
        }),
      });
      if (res.ok) {
        await loadOverview();
        showToast(
          productId
            ? bi('Link produk affiliate berhasil dibuat.', 'Product affiliate link created.')
            : bi('Link kampanye affiliate berhasil dibuat.', 'Campaign affiliate link created.')
        );
      }
    } finally {
      setCreatingLinkFor(null);
    }
  };

  const navigateVoMenu = (menu: AffiliateVoMenuKey | 'account_hub') => {
    setActiveView(menu);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <LoadingState rows={4} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <ErrorState
          message={error ?? bi('Data tidak tersedia.', 'Unavailable.')}
          onRetry={loadOverview}
        />
      </div>
    );
  }

  const initials = user.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const isBottomAccountGroupActive =
    activeView === 'account_hub' ||
    [
      'commission',
      'qr_promotion',
      'promotional_materials',
      'click_statistics',
      'profile',
      'digital_card',
      'notifications',
      'help',
      'settings',
    ].includes(activeView);

  return (
    <div
      className="min-h-screen bg-[#F8FAF8] text-[#171A18] pb-[78px] lg:pb-10"
      data-testid="dashboard-reseller"
    >
      {/* Mobile-First Sticky Top App Bar (desktop uses single global Header) */}
      <div className="sticky top-0 z-30 bg-[#F8FAF8]/95 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigateVoMenu('overview')}
              className="inline-flex items-center gap-2.5 shrink-0 rounded-lg cursor-pointer"
              aria-label={bi('Beranda Virtual Office', 'Virtual Office Home')}
            >
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-[11px] bg-[#174B3D] font-display text-base font-bold text-[#FFFFFF]">
                D
              </span>
              <span className="font-display text-lg font-bold tracking-tight text-[#174B3D]">
                DGOINKS
              </span>
            </button>
            <span className="hidden lg:inline-block text-xs font-medium text-[#68716B] truncate">
              · {bi('Virtual Office Affiliate Reseller', 'Affiliate Reseller Virtual Office')} (
              <span className="font-mono font-semibold text-[#174B3D]">
                {data.profile.affiliateCode}
              </span>
              )
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {availableWorkspaces.length > 1 && onSwitchWorkspace ? (
              <div className="hidden xl:flex items-center gap-1 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-1">
                {availableWorkspaces.map((ws) => (
                  <button
                    key={ws.roleCode}
                    type="button"
                    onClick={() => onSwitchWorkspace(ws.roleCode)}
                    className={`rounded-[7px] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                      activeWorkspaceRole === ws.roleCode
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
              onClick={() => void loadOverview()}
              aria-label={bi('Muat ulang data', 'Refresh data')}
              className="hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-full text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => navigateVoMenu('notifications')}
              aria-label={bi('Notifikasi', 'Notifications')}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <Bell className="h-[21px] w-[21px]" strokeWidth={1.9} aria-hidden="true" />
              {liveUnreadCount > 0 ? (
                <span className="absolute right-1.5 top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                  {liveUnreadCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => navigateVoMenu('account_hub')}
              aria-label={bi('Akun & Profil', 'Account & Profile')}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer lg:hidden"
            >
              <UserCircle className="h-[22px] w-[22px]" strokeWidth={1.9} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => navigateVoMenu('profile')}
              aria-label={bi('Profil Saya', 'My Profile')}
              className="hidden lg:inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#174B3D] font-display text-xs font-bold text-[#FFFFFF] cursor-pointer"
            >
              {initials || 'DG'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Layout */}
      <div className="mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Desktop/Tablet Grouped 13-Menu Sidebar */}
          <aside className="hidden lg:block lg:col-span-3 no-print">
            <div className="sticky top-[76px] space-y-4 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-3.5">
              {AFFILIATE_VO_MENU_GROUPS.map((group) => (
                <div key={group.groupId} className="space-y-1">
                  <p className="px-2.5 pt-1 text-[11px] font-bold tracking-wider text-[#68716B]">
                    {language === 'id' ? group.titleId : group.titleEn}
                  </p>
                  <nav aria-label={language === 'id' ? group.titleId : group.titleEn} className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = VO_MENU_ICONS[item.key];
                      const active = activeView === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => navigateVoMenu(item.key)}
                          aria-current={active ? 'page' : undefined}
                          className={`flex w-full min-h-[40px] items-center justify-between gap-2.5 rounded-[11px] px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#EAF6E5] text-[#174B3D]'
                              : 'text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#171A18]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {language === 'id' ? item.labelId : item.labelEn}
                            </span>
                          </span>
                          {item.key === 'notifications' && liveUnreadCount > 0 ? (
                            <span className="rounded-[6px] bg-[#174B3D] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#8FD85B]">
                              {liveUnreadCount}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </nav>
                </div>
              ))}

              <div className="border-t border-[#E7EBE8] pt-3 space-y-1.5">
                {availableWorkspaces.length > 1 && onSwitchWorkspace ? (
                  <div className="space-y-1 pb-1.5">
                    {availableWorkspaces
                      .filter((w) => w.roleCode !== activeWorkspaceRole)
                      .map((ws) => (
                        <button
                          key={ws.roleCode}
                          type="button"
                          onClick={() => onSwitchWorkspace(ws.roleCode)}
                          className="flex w-full min-h-[38px] items-center gap-2.5 rounded-[11px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {language === 'id' ? ws.labelId : ws.labelEn}
                          </span>
                        </button>
                      ))}
                  </div>
                ) : null}
                {onOpenPortalTab ? (
                  <button
                    type="button"
                    onClick={() => onOpenPortalTab('kemitraan_saya')}
                    className="flex w-full min-h-[38px] items-center gap-2.5 rounded-[11px] px-3 py-2 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5]/55 cursor-pointer"
                  >
                    <Handshake className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{bi('Kemitraan Saya', 'My Partnerships')}</span>
                  </button>
                ) : null}
                {onLogout ? (
                  <button
                    type="button"
                    onClick={() => void onLogout()}
                    className="flex w-full min-h-[38px] items-center gap-2.5 rounded-[11px] px-3 py-2 text-xs font-semibold text-[#9F303F] hover:bg-[#FCEEEF] cursor-pointer"
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{bi('Keluar Akun', 'Sign Out')}</span>
                  </button>
                ) : null}
              </div>
            </div>
          </aside>

          {/* Active Workspace Content */}
          <div className="min-w-0 lg:col-span-9">
            {activeView === 'overview' ? (
              <AffiliateHomeView
                user={user}
                data={data}
                originUrl={originUrl}
                onboardingStepIndex={onboarding.stepIndex}
                completedOnboardingSteps={onboarding.completedSteps}
                onboardingDismissed={onboarding.dismissed}
                onSelectOnboardingStep={(idx) =>
                  setOnboarding((prev) => ({ ...prev, stepIndex: idx }))
                }
                onMarkOnboardingStepDone={(stepNum) =>
                  setOnboarding((prev) => ({
                    ...prev,
                    completedSteps: prev.completedSteps.includes(stepNum)
                      ? prev.completedSteps
                      : [...prev.completedSteps, stepNum],
                  }))
                }
                onDismissOnboarding={() =>
                  setOnboarding((prev) => ({ ...prev, dismissed: true }))
                }
                onFinishOnboarding={() =>
                  setOnboarding({
                    stepIndex: 4,
                    completedSteps: [1, 2, 3, 4, 5],
                    dismissed: true,
                  })
                }
                onReopenOnboarding={() =>
                  setOnboarding({
                    stepIndex: 0,
                    completedSteps: [],
                    dismissed: false,
                  })
                }
                onNavigateMenu={navigateVoMenu}
                onShowToast={showToast}
              />
            ) : null}

            {activeView === 'product_catalog' || activeView === 'affiliate_links' ? (
              <AffiliateCatalogLinksView
                mode={activeView}
                data={data}
                publicProducts={products}
                originUrl={originUrl}
                creatingLinkFor={creatingLinkFor}
                onCreateLink={handleCreateLink}
                onNavigateMenu={navigateVoMenu}
                onShowToast={showToast}
              />
            ) : null}

            {activeView === 'referral_orders' || activeView === 'commission' ? (
              <AffiliateOrdersCommissionView
                mode={activeView}
                user={user}
                data={data}
                onRefresh={loadOverview}
                onShowToast={showToast}
              />
            ) : null}

            {activeView === 'notifications' ? (
              <div data-testid="affiliate-vo-notifications">
                <NotificationCenterView onUnreadCountChange={setLiveUnreadCount} />
              </div>
            ) : null}

            {activeView === 'qr_promotion' ||
            activeView === 'promotional_materials' ||
            activeView === 'click_statistics' ||
            activeView === 'profile' ||
            activeView === 'digital_card' ||
            activeView === 'help' ||
            activeView === 'settings' ||
            activeView === 'account_hub' ? (
              <AffiliatePromoAccountView
                mode={activeView}
                user={user}
                data={data}
                originUrl={originUrl}
                unreadNotifCount={liveUnreadCount}
                availableWorkspaces={availableWorkspaces}
                activeWorkspaceRole={activeWorkspaceRole}
                primaryWorkspaceRole={primaryWorkspaceRole}
                onSwitchWorkspace={onSwitchWorkspace}
                onSetPrimaryWorkspace={onSetPrimaryWorkspace}
                onNavigateMenu={navigateVoMenu}
                onOpenPortalTab={onOpenPortalTab}
                onNavigate={onNavigate}
                onUserUpdated={onUserUpdated}
                onReopenOnboarding={() =>
                  setOnboarding({
                    stepIndex: 0,
                    completedSteps: [],
                    dismissed: false,
                  })
                }
                onShowToast={showToast}
                onLogout={onLogout}
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* Mobile Fixed 5-Tab Bottom Navigation Bar (Clean white bar, Deep Green active state) */}
      <nav
        aria-label={bi('Navigasi Virtual Office Seluler', 'Mobile Virtual Office Navigation')}
        data-testid="affiliate-vo-bottom-nav"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-[#E7EBE8] bg-[#FFFFFF] pb-[env(safe-area-inset-bottom)] lg:hidden no-print"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1.5">
          {AFFILIATE_VO_MOBILE_BOTTOM_TABS.map((tab) => {
            const Icon = MOBILE_TAB_ICONS[tab.key];
            const isActive =
              tab.key === 'account_hub'
                ? isBottomAccountGroupActive
                : activeView === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => navigateVoMenu(tab.key)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex h-12 flex-col items-center justify-center gap-1 px-1 text-[11px] transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#174B3D] font-bold'
                    : 'text-[#68716B] hover:text-[#171A18] font-medium'
                }`}
              >
                <Icon
                  className="h-5 w-5"
                  strokeWidth={isActive ? 2.25 : 1.75}
                  aria-hidden="true"
                />
                <span className="truncate max-w-full leading-none">
                  {language === 'id' ? tab.labelId : tab.labelEn}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Lightweight Toast Feedback */}
      {toastMsg ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 right-4 left-4 sm:left-auto sm:max-w-sm z-50 rounded-[12px] bg-[#174B3D] px-4 py-3 text-xs font-semibold text-[#FFFFFF] shadow-lg"
        >
          {toastMsg}
        </div>
      ) : null}
    </div>
  );
}
