import { useCallback, useEffect, useMemo, useState } from 'react';
import { CartDrawer } from './components/commerce/CartDrawer';
import type { LiveSystemOverview } from './components/EcosystemDashboardPreview';
import { Footer } from './components/layout/Footer';
import { Header } from './components/layout/Header';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { PWAStatusAndUpdateBanners } from './components/pwa/PWAControls';
import { SeoHeadManager } from './components/seo/SeoHeadManager';
import { AboutPage } from './pages/AboutPage';
import { AccessDeniedPage } from './pages/AccessDeniedPage';
import { AuthPage } from './pages/AuthPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { ContactPage } from './pages/ContactPage';
import { EnterpriseAdminPage } from './pages/EnterpriseAdminPage';
import { FaqPage } from './pages/FaqPage';
import { HomePage } from './pages/HomePage';
import { IngredientsPage } from './pages/IngredientsPage';
import { LocationsPage } from './pages/LocationsPage';
import { MemberVerifyPage } from './pages/MemberVerifyPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PortalPage } from './pages/PortalPage';
import { ProductsPage } from './pages/ProductsPage';
import { PublicCmsPage } from './pages/PublicCmsPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import type { CartItem, WishlistItemRecord } from './shared/commerce';
import type {
  AppRoute,
  AuthenticatedUser,
  FaqRecord,
  HomepageBannerRecord,
  ProductCategoryRecord,
  ProductRecord,
  ProductVariantSummary,
  PublicHubLocationRecord,
  PublicPageRecord,
  PublicPartnerLocation,
  PublicSeoConfig,
  ServerCartSummary,
  WebsiteSectionContent,
} from './shared/ecosystem';
import {
  LANGUAGE_STORAGE_KEY,
  normalizeLanguageCode,
  type LanguageCode,
} from './shared/i18n';
import type { DatabaseConnectionSnapshot } from './shared/dbDiagnostics';
import { resolvePostAuthAppRoute } from './shared/pwa';
import {
  parseAppRouteLocation,
  shouldRedirectAuthenticatedFromAuthRoute,
  type ParsedAppRouteState,
} from './shared/routing';
import { LanguageContext } from './utils/languageContext';
import {
  ensurePwaServiceWorkerRegistered,
  loadSafePublicCatalogSnapshot,
  prepareAndClearDeviceOnLogout,
  saveSafePublicCatalogSnapshot,
} from './utils/pwaClient';
import { apiFetch, clearClientSessionToken } from './utils/sessionClient';

const INITIAL_DB_SNAPSHOT: DatabaseConnectionSnapshot = {
  status: 'checking',
  configured: false,
  connected: false,
  authServerReachable: true,
  category: 'ok',
  errorCode: null,
  latencyMs: null,
  tableCount: 0,
  missingTableCount: 0,
  urlScheme: null,
  runtime: 'node',
  checkedAt: new Date().toISOString(),
  message: 'Checking database connectivity...',
  userGuidanceId: 'Sedang memeriksa status koneksi server autentikasi dan database Turso...',
  userGuidanceEn: 'Checking authentication server and Turso database connectivity...',
  recentErrorCount: 0,
};

const GUEST_CART_TOKEN_KEY = 'dgoinks_guest_cart_token';

interface PublicHomeHydration {
  banners: HomepageBannerRecord[];
  sections: Record<string, WebsiteSectionContent>;
  featuredProducts: ProductRecord[];
  newestProducts: ProductRecord[];
  hubs: PublicHubLocationRecord[];
  seo: PublicSeoConfig;
}

function getGuestCartHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const token = window.sessionStorage.getItem(GUEST_CART_TOKEN_KEY);
    return token ? { 'x-dgoinks-cart-token': token } : {};
  } catch {
    return {};
  }
}

function saveGuestCartToken(token: unknown) {
  if (typeof window === 'undefined' || typeof token !== 'string' || !token.trim()) return;
  try {
    window.sessionStorage.setItem(GUEST_CART_TOKEN_KEY, token.trim());
  } catch {
    // Ignore storage quota issues
  }
}

function mapServerCartItemsToCartItems(
  summary: ServerCartSummary | null | undefined,
  catalogProducts: ProductRecord[]
): CartItem[] {
  if (!summary || !Array.isArray(summary.items)) return [];
  const prodMap = new Map(catalogProducts.map((p) => [p.id, p]));
  return summary.items
    .filter((item) => item.inStock)
    .map((item) => {
      const prod = prodMap.get(item.productId);
      const matchedVariant = item.variantId
        ? prod?.variants?.find((v) => v.id === item.variantId)
        : null;
      return {
        productId: item.productId,
        variantId: item.variantId ?? null,
        variantName: matchedVariant?.variantName ?? null,
        sku: matchedVariant?.sku ?? item.sku ?? null,
        slug: item.slug,
        name: item.name,
        unitLabel: matchedVariant?.weightVolumeLabel ?? item.unitLabel,
        priceAmount: item.unitPriceAmount,
        currency: item.currency || 'IDR',
        imageUrl: item.imageUrl,
        quantity: item.quantity,
        maxAvailable: item.availableStock ?? 999,
      };
    });
}

function loadStoredLanguage(): LanguageCode {
  if (typeof window === 'undefined') return 'id';
  try {
    return normalizeLanguageCode(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return 'id';
  }
}

function readRouteState(): ParsedAppRouteState {
  if (typeof window === 'undefined') {
    return {
      route: 'home',
      verifyToken: '',
      productQuery: '',
      resetToken: '',
      categoryQuery: '',
      searchQuery: '',
    };
  }
  return parseAppRouteLocation({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
  });
}

export default function App() {
  const initialRouteState = readRouteState();
  const [activeRoute, setActiveRoute] = useState<AppRoute>(initialRouteState.route);
  const [verifyToken, setVerifyToken] = useState<string>(initialRouteState.verifyToken);
  const [pendingProductQuery, setPendingProductQuery] = useState<string>(
    initialRouteState.productQuery
  );
  const [pendingResetToken, setPendingResetToken] = useState<string>(
    initialRouteState.resetToken
  );
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<string>(
    initialRouteState.categoryQuery || 'all'
  );
  const [catalogSearchFilter, setCatalogSearchFilter] = useState<string>(
    initialRouteState.searchQuery || ''
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<ProductCategoryRecord[]>([]);
  const [locations, setLocations] = useState<PublicPartnerLocation[]>([]);
  const [dbFaqs, setDbFaqs] = useState<FaqRecord[]>([]);
  const [homeData, setHomeData] = useState<PublicHomeHydration | null>(null);
  const [activePublicPage, setActivePublicPage] = useState<PublicPageRecord | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [dbConfigured, setDbConfigured] = useState(false);
  const [dbTableReady, setDbTableReady] = useState(false);
  const [dbMessage, setDbMessage] = useState<string | undefined>(undefined);

  const [systemStatus, setSystemStatus] = useState<LiveSystemOverview | null>(null);
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [hasAdminAccount, setHasAdminAccount] = useState(true);

  const [selectedProduct, setSelectedProduct] = useState<ProductRecord | null>(null);
  const [serverCart, setServerCart] = useState<ServerCartSummary | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [postAuthRedirect, setPostAuthRedirect] = useState<AppRoute>('portal');
  const [language, setLanguage] = useState<LanguageCode>(loadStoredLanguage);
  const [wishlistItems, setWishlistItems] = useState<WishlistItemRecord[]>([]);
  const [wishlistLoading, setWishlistLoading] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [portalInitialTab, setPortalInitialTab] = useState<string | undefined>(undefined);
  const [dbDiagnostics, setDbDiagnostics] =
    useState<DatabaseConnectionSnapshot>(INITIAL_DB_SNAPSHOT);
  const [dbChecking, setDbChecking] = useState(true);
  const [catalogSyncedAt, setCatalogSyncedAt] = useState<string | null>(
    () => loadSafePublicCatalogSnapshot()?.lastSyncedAt ?? null
  );

  const handleChangeLanguage = useCallback((nextLang: LanguageCode) => {
    setLanguage(nextLang);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const cartItems = useMemo(
    () => mapServerCartItemsToCartItems(serverCart, products),
    [serverCart, products]
  );

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const loadServerCart = useCallback(async () => {
    try {
      const res = await apiFetch('/api/cart', {
        credentials: 'same-origin',
        headers: getGuestCartHeaders(),
      });
      const data = await res.json();
      if (data?.cartToken) {
        saveGuestCartToken(data.cartToken);
      }
      if (res.ok && data?.cart) {
        setServerCart(data.cart as ServerCartSummary);
      }
    } catch {
      // Non-fatal cart hydration fallback
    }
  }, []);

  useEffect(() => {
    void loadServerCart();
  }, [loadServerCart, authUser?.id]);

  const handleAddToCart = useCallback(
    async (product: ProductRecord, qty = 1, variant?: ProductVariantSummary | null) => {
      setCartError(null);
      setCartBusy(true);
      try {
        let affiliateCode: string | null = null;
        try {
          affiliateCode = window.localStorage.getItem('dgoinks_affiliate_ref');
        } catch {
          affiliateCode = null;
        }
        const res = await apiFetch('/api/cart/items', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...getGuestCartHeaders(),
          },
          body: JSON.stringify({
            productId: product.id,
            variantId: variant?.id ?? null,
            quantity: qty,
            affiliateCode,
          }),
        });
        const data = await res.json();
        if (data?.cartToken) {
          saveGuestCartToken(data.cartToken);
        }
        if (!res.ok) {
          setCartError(data?.message ?? 'Tidak dapat menambahkan produk ke keranjang.');
          setCartDrawerOpen(true);
          return;
        }
        if (data?.cart) {
          setServerCart(data.cart as ServerCartSummary);
        }
        setCartDrawerOpen(true);
      } catch {
        setCartError('Gangguan jaringan saat menyimpan keranjang belanja.');
        setCartDrawerOpen(true);
      } finally {
        setCartBusy(false);
      }
    },
    []
  );

  const handleUpdateCartQty = useCallback(
    async (productId: string, nextQty: number, variantId?: string | null) => {
      setCartError(null);
      setCartBusy(true);
      try {
        const res = await apiFetch(`/api/cart/items/${encodeURIComponent(productId)}`, {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...getGuestCartHeaders(),
          },
          body: JSON.stringify({
            variantId: variantId ?? null,
            quantity: nextQty,
          }),
        });
        const data = await res.json();
        if (data?.cartToken) {
          saveGuestCartToken(data.cartToken);
        }
        if (!res.ok) {
          setCartError(data?.message ?? 'Gagal memperbarui jumlah produk di keranjang.');
          return;
        }
        if (data?.cart) {
          setServerCart(data.cart as ServerCartSummary);
        }
      } catch {
        setCartError('Gangguan jaringan saat memperbarui keranjang.');
      } finally {
        setCartBusy(false);
      }
    },
    []
  );

  const handleRemoveCartItem = useCallback(
    async (productId: string, variantId?: string | null) => {
      setCartError(null);
      setCartBusy(true);
      try {
        const qs = variantId ? `?variantId=${encodeURIComponent(variantId)}` : '';
        const res = await apiFetch(`/api/cart/items/${encodeURIComponent(productId)}${qs}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: getGuestCartHeaders(),
        });
        const data = await res.json();
        if (data?.cartToken) {
          saveGuestCartToken(data.cartToken);
        }
        if (res.ok && data?.cart) {
          setServerCart(data.cart as ServerCartSummary);
        }
      } catch {
        setCartError('Gagal menghapus item dari keranjang.');
      } finally {
        setCartBusy(false);
      }
    },
    []
  );

  const handleClearCart = useCallback(async () => {
    setCartError(null);
    setCartBusy(true);
    try {
      const res = await apiFetch('/api/cart', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: getGuestCartHeaders(),
      });
      const data = await res.json();
      if (res.ok && data?.cart) {
        setServerCart(data.cart as ServerCartSummary);
      } else {
        setServerCart(null);
      }
    } catch {
      setServerCart(null);
    } finally {
      setCartBusy(false);
    }
  }, []);

  const navigateTo = useCallback((route: AppRoute) => {
    setActiveRoute(route);
    setMobileMenuOpen(false);
    setActivePublicPage(null);
    if (route !== 'products') {
      setSelectedProduct(null);
    }
    if (route !== 'verify') {
      setVerifyToken('');
    }
    if (route !== 'login' && route !== 'forgot-password') {
      setPendingResetToken('');
    }
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== '/') {
        window.history.replaceState(null, '', `/${window.location.search}`);
      }
      const hashTarget = route === 'home' ? '' : route;
      window.location.hash = hashTarget;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleSearchFromHome = useCallback(
    (query: string) => {
      setCatalogSearchFilter(query);
      setCatalogCategoryFilter('all');
      setSelectedProduct(null);
      navigateTo('products');
    },
    [navigateTo]
  );

  const handleSelectCategory = useCallback(
    (categorySlug: string) => {
      setCatalogCategoryFilter(categorySlug || 'all');
      setCatalogSearchFilter('');
      setSelectedProduct(null);
      navigateTo('products');
    },
    [navigateTo]
  );

  const navigateToVerify = useCallback((token: string) => {
    setVerifyToken(token);
    setActiveRoute('verify');
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      window.location.hash = `verify/${encodeURIComponent(token)}`;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const captureAffiliateRef = () => {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const hashRaw = window.location.hash || '';
        const qIndex = hashRaw.indexOf('?');
        const hashParams = qIndex >= 0 ? new URLSearchParams(hashRaw.slice(qIndex + 1)) : null;
        const refCode = (searchParams.get('ref') || hashParams?.get('ref') || '').trim();
        if (refCode) {
          let skipDuplicateStrictMode = false;
          try {
            const rawLast = window.sessionStorage.getItem('dgoinks_aff_last_ping');
            if (rawLast) {
              const parsed = JSON.parse(rawLast) as { code?: string; at?: number };
              if (
                parsed.code === refCode &&
                typeof parsed.at === 'number' &&
                Date.now() - parsed.at < 2500
              ) {
                skipDuplicateStrictMode = true;
              }
            }
            if (!skipDuplicateStrictMode) {
              window.sessionStorage.setItem(
                'dgoinks_aff_last_ping',
                JSON.stringify({ code: refCode, at: Date.now() })
              );
            }
          } catch {
            skipDuplicateStrictMode = false;
          }

          if (!skipDuplicateStrictMode) {
            apiFetch('/api/affiliate/click', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({
                code: refCode,
                targetPath: `${window.location.pathname}${window.location.search}${window.location.hash}`,
              }),
            })
              .then(async (res) => {
                if (!res.ok) {
                  return { ok: false, status: res.status };
                }
                return res.json();
              })
              .then((data) => {
                if (!data || !data.ok) {
                  if (window.localStorage.getItem('dgoinks_affiliate_ref') === refCode) {
                    window.localStorage.removeItem('dgoinks_affiliate_ref');
                    window.localStorage.removeItem('dgoinks_affiliate_click_id');
                  }
                  return;
                }
                if (data.selfReferralBlocked || data.attributed === false) {
                  window.localStorage.removeItem('dgoinks_affiliate_ref');
                  window.localStorage.removeItem('dgoinks_affiliate_click_id');
                  return;
                }
                const canonicalCode = String(data.linkCode || data.affiliateCode || refCode).trim();
                if (canonicalCode) {
                  window.localStorage.setItem('dgoinks_affiliate_ref', canonicalCode);
                }
                if (typeof data.clickId === 'string' && data.clickId) {
                  window.localStorage.setItem('dgoinks_affiliate_click_id', data.clickId);
                }
              })
              .catch(() => {
                if (!window.localStorage.getItem('dgoinks_affiliate_ref')) {
                  window.localStorage.setItem('dgoinks_affiliate_ref', refCode);
                }
              });
          } else if (!window.localStorage.getItem('dgoinks_affiliate_ref')) {
            window.localStorage.setItem('dgoinks_affiliate_ref', refCode);
          }
        }
      } catch {
        // Ignore URL parsing errors
      }
    };

    captureAffiliateRef();
    const onHashChange = () => {
      const parsed = readRouteState();
      setActiveRoute(parsed.route);
      setVerifyToken(parsed.verifyToken);
      setPendingProductQuery(parsed.productQuery);
      setPendingResetToken(parsed.resetToken);
      if (parsed.categoryQuery) setCatalogCategoryFilter(parsed.categoryQuery);
      if (parsed.searchQuery) setCatalogSearchFilter(parsed.searchQuery);
      setMobileMenuOpen(false);
      captureAffiliateRef();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (activeRoute === 'products' && pendingProductQuery && products.length > 0) {
      const matched = products.find(
        (p) => p.id === pendingProductQuery || p.slug === pendingProductQuery
      );
      if (matched) {
        setSelectedProduct(matched);
      }
      setPendingProductQuery('');
    }
  }, [activeRoute, pendingProductQuery, products]);

  useEffect(() => {
    if (activeRoute === 'partnership' && authUser) {
      setPortalInitialTab('kemitraan_saya');
      navigateTo('portal');
      return;
    }
    if (shouldRedirectAuthenticatedFromAuthRoute(activeRoute, authUser) && authUser) {
      const target = resolvePostAuthAppRoute({
        user: authUser,
        postAuthRedirect,
      });
      if (target === 'partnership') {
        setPortalInitialTab('kemitraan_saya');
        navigateTo('portal');
      } else {
        navigateTo(target);
      }
    }
  }, [activeRoute, authUser, postAuthRedirect, navigateTo]);

  const loadPlatformData = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);

    try {
      const authPromise = apiFetch('/api/auth/me', { credentials: 'same-origin' })
        .then((r) => r.json())
        .then((authData) => {
          setAuthUser(authData.authenticated && authData.user ? authData.user : null);
          if (
            authData.configured === true &&
            authData.connected === true &&
            typeof authData.hasAdminAccount === 'boolean'
          ) {
            setHasAdminAccount(authData.hasAdminAccount);
          } else {
            setHasAdminAccount(true);
          }
          if (typeof authData.configured === 'boolean') {
            setDbConfigured(authData.configured);
          }
        })
        .catch(() => {
          // Non-fatal auth hydration error handled below
        });

      const [healthRes, catRes, prodRes, locRes, faqRes, homeRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/categories'),
        fetch('/api/products'),
        fetch('/api/locations'),
        fetch('/api/faqs'),
        apiFetch('/api/public/home', { credentials: 'same-origin' }),
        authPromise,
      ]);

      const healthData = await healthRes.json();
      const tursoStatus = healthData?.turso ?? {};
      const catData = await catRes.json();
      const prodData = await prodRes.json();
      const locData = await locRes.json();
      const faqData = await faqRes.json();
      const publicHomeJson = await homeRes.json().catch(() => null);

      setSystemStatus({
        tursoConfigured: Boolean(tursoStatus.configured),
        tursoConnected: Boolean(tursoStatus.connected),
        existingTableCount: Number(tursoStatus.tableCount ?? 0),
        missingStage1Count: Array.isArray(tursoStatus.missingStage1Tables)
          ? tursoStatus.missingStage1Tables.length
          : 0,
        message: tursoStatus.message ?? 'Connected to Turso Cloud Database.',
        tables: [],
      });

      setDbConfigured(Boolean(prodData.configured));
      setDbTableReady(Boolean(prodData.tableReady));
      setDbMessage(prodData.message ?? tursoStatus.message);
      const nextCategories = Array.isArray(catData.items) ? catData.items : [];
      const nextProducts = Array.isArray(prodData.items) ? prodData.items : [];
      const nextLocations = Array.isArray(locData.items) ? locData.items : [];
      const nextFaqs = Array.isArray(faqData.items) ? faqData.items : [];

      setCategories(nextCategories);
      setProducts(nextProducts);
      setLocations(nextLocations);
      setDbFaqs(nextFaqs);

      if (publicHomeJson) {
        setHomeData({
          banners: Array.isArray(publicHomeJson.banners) ? publicHomeJson.banners : [],
          sections:
            publicHomeJson.sections && typeof publicHomeJson.sections === 'object'
              ? publicHomeJson.sections
              : {},
          featuredProducts: Array.isArray(publicHomeJson.featuredProducts)
            ? publicHomeJson.featuredProducts
            : [],
          newestProducts: Array.isArray(publicHomeJson.newestProducts)
            ? publicHomeJson.newestProducts
            : [],
          hubs: Array.isArray(publicHomeJson.hubs) ? publicHomeJson.hubs : [],
          seo: publicHomeJson.seo ?? {
            googleSiteVerification: null,
            ga4MeasurementId: null,
            defaultMetaTitle: null,
            defaultMetaDescription: null,
          },
        });
      }

      if (nextProducts.length > 0 || nextCategories.length > 0) {
        const syncedIso = saveSafePublicCatalogSnapshot({
          products: nextProducts,
          categories: nextCategories,
          locations: nextLocations,
          faqs: nextFaqs,
        });
        if (syncedIso) {
          setCatalogSyncedAt(syncedIso);
        }
      }
    } catch {
      const cached = loadSafePublicCatalogSnapshot();
      if (cached && cached.products.length > 0) {
        setCategories(cached.categories);
        setProducts(cached.products);
        setLocations(cached.locations);
        setDbFaqs(cached.faqs);
        setCatalogSyncedAt(cached.lastSyncedAt);
        setCatalogError(null);
      } else {
        setCatalogError('Unable to communicate with the DGOINKS server API.');
      }
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const refreshDatabaseStatus = useCallback(
    async (mode: 'poll' | 'probe' = 'poll'): Promise<DatabaseConnectionSnapshot> => {
      setDbChecking(true);
      const checkedAt = new Date().toISOString();

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const offlineSnap: DatabaseConnectionSnapshot = {
          status: 'disconnected',
          configured: dbConfigured,
          connected: false,
          authServerReachable: false,
          category: 'network_unreachable',
          errorCode: 'BROWSER_OFFLINE',
          latencyMs: null,
          tableCount: 0,
          missingTableCount: 0,
          urlScheme: null,
          runtime: 'node',
          checkedAt,
          message: 'Browser is offline.',
          userGuidanceId:
            'Koneksi internet perangkat Anda sedang terputus (offline). Masalah login bukan berasal dari kata sandi.',
          userGuidanceEn:
            'Your device internet connection is offline. Sign-in failures are due to network connectivity, not credentials.',
          recentErrorCount: 0,
        };
        setDbDiagnostics(offlineSnap);
        setDbChecking(false);
        return offlineSnap;
      }

      try {
        const endpoint =
          mode === 'probe' ? '/api/diagnostics/turso/probe' : '/api/diagnostics/turso';
        const res = await fetch(endpoint, {
          method: mode === 'probe' ? 'POST' : 'GET',
          cache: 'no-store',
        });
        const rawText = await res.text();
        let data: any = null;
        try {
          data = rawText ? JSON.parse(rawText) : null;
        } catch {
          data = null;
        }

        if (!res.ok || !data || typeof data.status !== 'string') {
          const fallbackSnap: DatabaseConnectionSnapshot = {
            status: 'disconnected',
            configured: dbConfigured,
            connected: false,
            authServerReachable: res.status < 500,
            category: 'server_error',
            errorCode: `HTTP_${res.status}`,
            latencyMs: null,
            tableCount: 0,
            missingTableCount: 0,
            urlScheme: null,
            runtime: 'node',
            checkedAt,
            message: `Diagnostic endpoint returned HTTP ${res.status}.`,
            userGuidanceId: `Endpoint API /api/diagnostics/turso merespons HTTP ${res.status}.`,
            userGuidanceEn: `Diagnostic API returned HTTP ${res.status}.`,
            recentErrorCount: 1,
          };
          setDbDiagnostics(fallbackSnap);
          setDbChecking(false);
          return fallbackSnap;
        }

        const liveSnap: DatabaseConnectionSnapshot = {
          status: data.status,
          configured: Boolean(data.configured),
          connected: Boolean(data.connected),
          authServerReachable: Boolean(data.authServerReachable ?? true),
          category: data.category ?? 'ok',
          errorCode: data.errorCode ?? null,
          latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : null,
          tableCount: Number(data.tableCount ?? 0),
          missingTableCount: Number(data.missingTableCount ?? 0),
          urlScheme: data.urlScheme ?? null,
          runtime: data.runtime === 'vercel' ? 'vercel' : 'node',
          checkedAt: data.checkedAt ?? checkedAt,
          message: data.message ?? 'Connected to Turso Cloud Database.',
          userGuidanceId:
            data.userGuidanceId ?? 'Server autentikasi dan database Turso terhubung normal.',
          userGuidanceEn:
            data.userGuidanceEn ?? 'Authentication server and Turso database are connected normally.',
          recentErrorCount: Number(data.recentErrorCount ?? 0),
        };
        setDbDiagnostics(liveSnap);
        setDbChecking(false);
        return liveSnap;
      } catch {
        const netFailSnap: DatabaseConnectionSnapshot = {
          status: 'disconnected',
          configured: dbConfigured,
          connected: false,
          authServerReachable: false,
          category: 'network_unreachable',
          errorCode: 'API_UNREACHABLE',
          latencyMs: null,
          tableCount: 0,
          missingTableCount: 0,
          urlScheme: null,
          runtime: 'node',
          checkedAt,
          message: 'Unable to reach DGOINKS backend diagnostic endpoint.',
          userGuidanceId:
            'Browser gagal menjangkau API server DGOINKS. Periksa koneksi jaringan Anda.',
          userGuidanceEn: 'Browser could not reach the DGOINKS backend API.',
          recentErrorCount: 1,
        };
        setDbDiagnostics(netFailSnap);
        setDbChecking(false);
        return netFailSnap;
      }
    },
    [dbConfigured]
  );

  useEffect(() => {
    ensurePwaServiceWorkerRegistered();
    loadPlatformData();
    void refreshDatabaseStatus('poll');
  }, [loadPlatformData, refreshDatabaseStatus]);

  useEffect(() => {
    const onOnline = () => {
      void refreshDatabaseStatus('poll');
    };
    const onOffline = () => {
      void refreshDatabaseStatus('poll');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const intervalId = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshDatabaseStatus('poll');
      }
    }, 45000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(intervalId);
    };
  }, [refreshDatabaseStatus]);

  const loadWishlist = useCallback(async () => {
    if (!authUser) {
      setWishlistItems([]);
      return;
    }
    setWishlistLoading(true);
    try {
      const res = await apiFetch('/api/wishlist', { credentials: 'same-origin' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.items)) {
        setWishlistItems(data.items);
      } else if (res.status === 401) {
        setWishlistItems([]);
      }
    } catch {
      // Non-fatal wishlist fetch error
    } finally {
      setWishlistLoading(false);
    }
  }, [authUser?.id]);

  useEffect(() => {
    loadWishlist();
  }, [loadWishlist]);

  const loadUnreadNotifications = useCallback(async () => {
    if (!authUser) {
      setUnreadNotifCount(0);
      return;
    }
    try {
      const res = await apiFetch('/api/notifications/unread-count', { credentials: 'same-origin' });
      const data = await res.json();
      if (res.ok && typeof data.unreadCount === 'number') {
        setUnreadNotifCount(data.unreadCount);
      }
    } catch {
      // Non-fatal unread count refresh
    }
  }, [authUser?.id]);

  useEffect(() => {
    loadUnreadNotifications();
  }, [loadUnreadNotifications]);

  const isWishlisted = useCallback(
    (productId: string, variantId?: string | null) =>
      wishlistItems.some(
        (item) => item.productId === productId && (item.variantId ?? null) === (variantId ?? null)
      ),
    [wishlistItems]
  );

  const handleRemoveWishlistItem = useCallback(
    async (productId: string, variantId?: string | null) => {
      const params = variantId ? `?variantId=${encodeURIComponent(variantId)}` : '';
      const res = await apiFetch(`/api/wishlist/${encodeURIComponent(productId)}${params}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (res.ok) {
        setWishlistItems((prev) =>
          prev.filter(
            (item) =>
              !(item.productId === productId && (item.variantId ?? null) === (variantId ?? null))
          )
        );
      }
    },
    []
  );

  const handleToggleWishlist = useCallback(
    async (product: ProductRecord, variant?: ProductVariantSummary | null) => {
      if (!authUser) {
        setPostAuthRedirect(activeRoute);
        navigateTo('login');
        return;
      }
      const targetVariantId = variant?.id ?? null;
      if (isWishlisted(product.id, targetVariantId)) {
        await handleRemoveWishlistItem(product.id, targetVariantId);
        return;
      }
      const res = await apiFetch('/api/wishlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ productId: product.id, variantId: targetVariantId }),
      });
      if (res.ok) {
        await loadWishlist();
      }
    },
    [authUser, activeRoute, navigateTo, isWishlisted, handleRemoveWishlistItem, loadWishlist]
  );

  const handleMoveWishlistToCart = useCallback(
    async (item: WishlistItemRecord) => {
      const liveProduct = products.find((p) => p.id === item.productId);
      const fallbackProduct: ProductRecord = liveProduct ?? {
        id: item.productId,
        sku: item.sku,
        slug: item.slug,
        name: item.name,
        categoryId: null,
        categoryName: item.categoryName,
        categorySlug: null,
        shortDescription: item.shortDescription,
        description: null,
        unitLabel: item.unitLabel,
        priceAmount: item.priceAmount,
        currency: item.currency,
        imageUrl: item.imageUrl,
        galleryImages: [],
        availableStock: item.availableStock,
        naturalIngredients: null,
        nutritionInfo: null,
        verifiedBenefits: null,
        intendedUse: null,
        packagingInfo: null,
        storageInstructions: null,
        originInfo: null,
        halalReference: null,
        status: item.status === 'active' ? 'active' : 'draft',
        isFeatured: false,
      };
      const matchedVariant: ProductVariantSummary | null = item.variantId
        ? liveProduct?.variants?.find((v) => v.id === item.variantId) ?? {
            id: item.variantId,
            productId: item.productId,
            sku: item.sku ?? item.slug,
            barcode: null,
            variantName: item.variantName ?? 'Variant',
            optionType: null,
            optionValue: null,
            weightVolumeLabel: item.unitLabel,
            status: 'active',
            sortOrder: 0,
          }
        : null;

      await handleAddToCart(fallbackProduct, 1, matchedVariant);
      await handleRemoveWishlistItem(item.productId, item.variantId);
    },
    [products, handleAddToCart, handleRemoveWishlistItem]
  );

  const handleOpenProductDetail = (product: ProductRecord) => {
    setSelectedProduct(product);
    navigateTo('products');
  };

  const handleOpenProductById = useCallback(
    (productId: string) => {
      const matched = products.find((p) => p.id === productId);
      if (matched) {
        setSelectedProduct(matched);
      }
      navigateTo('products');
    },
    [products, navigateTo]
  );

  const handleLogout = useCallback(async () => {
    const pushEndpoint = await prepareAndClearDeviceOnLogout(authUser?.id);
    try {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ pushEndpoint }),
      });
    } finally {
      clearClientSessionToken();
      setAuthUser(null);
      setWishlistItems([]);
      setUnreadNotifCount(0);
      setPortalInitialTab(undefined);
      if (activeRoute === 'portal' || activeRoute === 'admin') {
        navigateTo('home');
      }
    }
  }, [activeRoute, authUser?.id, navigateTo]);

  const handleOpenNotifications = useCallback(() => {
    setPortalInitialTab('notifications');
    navigateTo('portal');
  }, [navigateTo]);

  const selectedCategoryObj = useMemo(() => {
    if (!catalogCategoryFilter || catalogCategoryFilter === 'all') return null;
    return (
      categories.find((c) => c.slug.toLowerCase() === catalogCategoryFilter.toLowerCase()) ?? null
    );
  }, [categories, catalogCategoryFilter]);

  if (activeRoute === 'admin') {
    return (
      <LanguageContext.Provider value={{ language, setLanguage: handleChangeLanguage }}>
        <SeoHeadManager route="admin" seoConfig={homeData?.seo} language={language} />
        <div className="min-h-screen flex flex-col">
          <PWAStatusAndUpdateBanners
            lastSyncedAt={catalogSyncedAt}
            onRetryConnection={loadPlatformData}
          />
          <EnterpriseAdminPage
            user={authUser}
            dbDiagnostics={dbDiagnostics}
            dbChecking={dbChecking}
            onRefreshDatabaseStatus={() => {
              void refreshDatabaseStatus('probe');
            }}
            onNavigate={navigateTo}
            onPublicDataChanged={loadPlatformData}
            onLogout={handleLogout}
          />
        </div>
      </LanguageContext.Provider>
    );
  }

  const isPortalVirtualOffice = activeRoute === 'portal' && Boolean(authUser);

  return (
    <LanguageContext.Provider value={{ language, setLanguage: handleChangeLanguage }}>
      <SeoHeadManager
        route={activeRoute}
        product={selectedProduct}
        category={selectedCategoryObj}
        publicPage={activePublicPage}
        seoConfig={homeData?.seo}
        language={language}
      />
      <div
        className={`min-h-screen flex flex-col bg-[#F8FAF8] text-[#171A18] ${
          isPortalVirtualOffice ? '' : 'pb-[58px] lg:pb-0'
        }`}
      >
        <PWAStatusAndUpdateBanners
          lastSyncedAt={catalogSyncedAt}
          onRetryConnection={loadPlatformData}
          transactionBusy={activeRoute === 'checkout'}
        />
        <Header
          activeRoute={activeRoute}
          authUser={authUser}
          cartCount={cartCount}
          unreadNotifCount={unreadNotifCount}
          language={language}
          onChangeLanguage={handleChangeLanguage}
          onNavigate={(nextRoute) => {
            if (nextRoute === 'portal') {
              setPortalInitialTab(undefined);
            }
            if (nextRoute === 'products') {
              setCatalogCategoryFilter('all');
              setCatalogSearchFilter('');
            }
            navigateTo(nextRoute);
          }}
          onOpenNotifications={handleOpenNotifications}
          onOpenCart={() => setCartDrawerOpen(true)}
          onLogout={handleLogout}
          mobileMenuOpen={mobileMenuOpen}
          onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
          hideOnMobile={isPortalVirtualOffice}
        />

        <main className="flex-1">
          {activeRoute === 'home' ? (
            <HomePage
              onNavigate={navigateTo}
              onSearchProducts={handleSearchFromHome}
              onSelectCategory={handleSelectCategory}
              onSelectProduct={handleOpenProductDetail}
              onAddToCart={(product) => handleAddToCart(product, 1, null)}
              isWishlisted={isWishlisted}
              onToggleWishlist={(product) => handleToggleWishlist(product, null)}
              banners={homeData?.banners}
              sections={homeData?.sections}
              categories={categories}
              featuredProducts={homeData?.featuredProducts}
              newestProducts={homeData?.newestProducts}
              products={products}
              productsLoading={catalogLoading}
              publicHubs={homeData?.hubs}
              locations={locations}
              dbFaqs={dbFaqs}
              dbConfigured={dbConfigured}
              tursoConnected={catalogLoading ? true : Boolean(systemStatus?.tursoConnected)}
            />
          ) : null}

          {activeRoute === 'about' ? (
            <AboutPage onNavigate={navigateTo} onPageLoaded={setActivePublicPage} />
          ) : null}

          {activeRoute === 'commitment' ? (
            <PublicCmsPage
              slug="commitment"
              onNavigate={navigateTo}
              onPageLoaded={setActivePublicPage}
            />
          ) : null}

          {activeRoute === 'privacy' ? (
            <PublicCmsPage
              slug="privacy"
              onNavigate={navigateTo}
              onPageLoaded={setActivePublicPage}
            />
          ) : null}

          {activeRoute === 'terms' ? (
            <PublicCmsPage
              slug="terms"
              onNavigate={navigateTo}
              onPageLoaded={setActivePublicPage}
            />
          ) : null}

          {activeRoute === 'shipping-policy' ? (
            <PublicCmsPage
              slug="shipping-policy"
              onNavigate={navigateTo}
              onPageLoaded={setActivePublicPage}
            />
          ) : null}

          {activeRoute === 'return-policy' ? (
            <PublicCmsPage
              slug="return-policy"
              onNavigate={navigateTo}
              onPageLoaded={setActivePublicPage}
            />
          ) : null}

          {activeRoute === 'categories' ? (
            <CategoriesPage
              categories={categories}
              products={products}
              loading={catalogLoading}
              onSelectCategory={handleSelectCategory}
              onNavigate={navigateTo}
            />
          ) : null}

          {activeRoute === 'products' ? (
            <ProductsPage
              products={products}
              categories={categories}
              loading={catalogLoading}
              error={catalogError}
              dbConfigured={catalogLoading ? true : dbConfigured}
              dbConnected={catalogLoading ? true : Boolean(systemStatus?.tursoConnected)}
              dbTableReady={dbTableReady}
              dbMessage={dbMessage}
              authUser={authUser}
              selectedProduct={selectedProduct}
              initialCategorySlug={catalogCategoryFilter}
              initialSearchQuery={catalogSearchFilter}
              onSelectProduct={setSelectedProduct}
              onAddToCart={handleAddToCart}
              isWishlisted={isWishlisted}
              onToggleWishlist={handleToggleWishlist}
              onRetry={loadPlatformData}
              onNavigate={navigateTo}
            />
          ) : null}

          {activeRoute === 'ingredients' ? (
            <IngredientsPage
              products={products}
              onSelectProduct={handleOpenProductDetail}
              onNavigate={navigateTo}
            />
          ) : null}

          {activeRoute === 'locations' ? (
            <LocationsPage
              locations={locations}
              publicHubs={homeData?.hubs}
              loading={catalogLoading}
              error={catalogError}
              dbConfigured={dbConfigured}
              onRetry={loadPlatformData}
              onNavigate={navigateTo}
            />
          ) : null}

          {activeRoute === 'partnership' && !authUser ? (
            <AuthPage
              mode="login"
              hasAdminAccount={hasAdminAccount}
              dbConfigured={catalogLoading ? true : dbConfigured}
              dbDiagnostics={dbDiagnostics}
              dbChecking={dbChecking}
              onRefreshDatabaseStatus={() => refreshDatabaseStatus('probe')}
              onNavigate={(nextRoute) => {
                if (nextRoute === 'admin') {
                  setPostAuthRedirect('portal');
                  navigateTo('admin');
                } else if (nextRoute === 'portal') {
                  setPostAuthRedirect('portal');
                  setPortalInitialTab('kemitraan_saya');
                  navigateTo('portal');
                } else {
                  if (nextRoute === 'login' || nextRoute === 'register') {
                    setPostAuthRedirect('partnership');
                  }
                  navigateTo(nextRoute);
                }
              }}
              onAuthenticated={(user) => {
                setAuthUser(user);
                setPortalInitialTab('kemitraan_saya');
                if (user.roleCode === 'super_admin' || user.roleCode === 'admin') {
                  setHasAdminAccount(true);
                }
              }}
            />
          ) : null}

          {activeRoute === 'contact' ? (
            <ContactPage
              dbConfigured={catalogLoading ? true : dbConfigured}
              dbConnected={catalogLoading ? true : Boolean(systemStatus?.tursoConnected)}
              dbMessage={dbMessage}
              contactInfo={homeData?.sections?.contact_info}
              onNavigate={navigateTo}
            />
          ) : null}

          {activeRoute === 'faq' ? <FaqPage dbFaqs={dbFaqs} onNavigate={navigateTo} /> : null}

          {activeRoute === 'login' ||
          activeRoute === 'register' ||
          activeRoute === 'forgot-password' ? (
            <AuthPage
              mode={activeRoute}
              initialResetToken={pendingResetToken}
              hasAdminAccount={hasAdminAccount}
              dbConfigured={catalogLoading ? true : dbConfigured}
              dbDiagnostics={dbDiagnostics}
              dbChecking={dbChecking}
              onRefreshDatabaseStatus={() => refreshDatabaseStatus('probe')}
              onNavigate={(nextRoute) => {
                if (
                  (nextRoute === 'portal' || nextRoute === 'admin') &&
                  postAuthRedirect === 'partnership'
                ) {
                  setPortalInitialTab('kemitraan_saya');
                  setPostAuthRedirect('portal');
                  navigateTo('portal');
                } else if (nextRoute === 'portal' || nextRoute === 'admin') {
                  const target: AppRoute = postAuthRedirect === 'checkout' ? 'checkout' : nextRoute;
                  setPortalInitialTab(undefined);
                  setPostAuthRedirect('portal');
                  navigateTo(target);
                } else {
                  navigateTo(nextRoute);
                }
              }}
              onAuthenticated={(user) => {
                setAuthUser(user);
                if (postAuthRedirect === 'partnership') {
                  setPortalInitialTab('kemitraan_saya');
                } else {
                  setPortalInitialTab(undefined);
                }
                if (user.roleCode === 'super_admin' || user.roleCode === 'admin') {
                  setHasAdminAccount(true);
                }
              }}
            />
          ) : null}

          {activeRoute === 'portal' ? (
            <PortalPage
              user={authUser}
              initialTab={portalInitialTab}
              unreadNotifCount={unreadNotifCount}
              onUnreadNotifCountChange={setUnreadNotifCount}
              products={products}
              categories={categories}
              wishlistItems={wishlistItems}
              wishlistLoading={wishlistLoading}
              cartCount={cartCount}
              isWishlisted={isWishlisted}
              onToggleWishlist={handleToggleWishlist}
              onAddToCart={handleAddToCart}
              onOpenCart={() => setCartDrawerOpen(true)}
              onMoveWishlistToCart={handleMoveWishlistToCart}
              onRemoveWishlistItem={handleRemoveWishlistItem}
              onOpenProduct={handleOpenProductById}
              onNavigate={navigateTo}
              onVerifyNavigate={navigateToVerify}
              onUserUpdated={setAuthUser}
              onPublicDataChanged={loadPlatformData}
              onLogout={handleLogout}
            />
          ) : null}

          {activeRoute === 'verify' ? (
            <MemberVerifyPage verificationToken={verifyToken} onNavigate={navigateTo} />
          ) : null}

          {activeRoute === 'checkout' ? (
            <CheckoutPage
              items={cartItems}
              authUser={authUser}
              onNavigate={navigateTo}
              onRequireAuth={(route) => {
                setPostAuthRedirect('checkout');
                navigateTo(route);
              }}
              onClearCart={() => {
                void handleClearCart();
              }}
              onOrderCompleted={loadPlatformData}
            />
          ) : null}

          {activeRoute === 'track' ? (
            <TrackOrderPage authUser={authUser} onNavigate={navigateTo} />
          ) : null}

          {activeRoute === 'forbidden' ? (
            <AccessDeniedPage authUser={authUser} onNavigate={navigateTo} />
          ) : null}

          {activeRoute === 'not-found' ? (
            <NotFoundPage authUser={authUser} onNavigate={navigateTo} />
          ) : null}
        </main>

        {activeRoute !== 'home' && activeRoute !== 'portal' ? (
          <Footer
            language={language}
            contactInfo={homeData?.sections?.contact_info}
            onNavigate={navigateTo}
          />
        ) : null}

        {!isPortalVirtualOffice ? (
          <MobileBottomNav
            activeRoute={activeRoute}
            authUser={authUser}
            cartCount={cartCount}
            language={language}
            onNavigate={(nextRoute) => {
              if (nextRoute === 'products') {
                setCatalogCategoryFilter('all');
                setCatalogSearchFilter('');
              }
              navigateTo(nextRoute);
            }}
            onOpenCart={() => setCartDrawerOpen(true)}
          />
        ) : null}

        <CartDrawer
          open={cartDrawerOpen}
          items={cartItems}
          warnings={serverCart?.warnings ?? []}
          busy={cartBusy}
          errorMessage={cartError}
          onClose={() => {
            setCartDrawerOpen(false);
            setCartError(null);
          }}
          onUpdateQty={(pid, qty, vid) => {
            void handleUpdateCartQty(pid, qty, vid);
          }}
          onRemoveItem={(pid, vid) => {
            void handleRemoveCartItem(pid, vid);
          }}
          onClearCart={() => {
            void handleClearCart();
          }}
          onCheckout={() => {
            setCartDrawerOpen(false);
            navigateTo('checkout');
          }}
          onNavigate={navigateTo}
        />
      </div>
    </LanguageContext.Provider>
  );
}
