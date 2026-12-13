import { useCallback, useEffect, useMemo, useState } from 'react';
import { CartDrawer } from './components/commerce/CartDrawer';
import type { LiveSystemOverview } from './components/EcosystemDashboardPreview';
import { Footer } from './components/layout/Footer';
import { Header } from './components/layout/Header';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { PWAStatusAndUpdateBanners } from './components/pwa/PWAControls';
import { AboutPage } from './pages/AboutPage';
import { AuthPage } from './pages/AuthPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { ContactPage } from './pages/ContactPage';
import { FaqPage } from './pages/FaqPage';
import { HomePage } from './pages/HomePage';
import { IngredientsPage } from './pages/IngredientsPage';
import { LocationsPage } from './pages/LocationsPage';
import { MemberVerifyPage } from './pages/MemberVerifyPage';
import { PortalPage } from './pages/PortalPage';
import { ProductsPage } from './pages/ProductsPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { EnterpriseAdminPage } from './pages/EnterpriseAdminPage';
import type { CartItem, WishlistItemRecord } from './shared/commerce';
import type {
  AppRoute,
  AuthenticatedUser,
  FaqRecord,
  ProductCategoryRecord,
  ProductRecord,
  ProductVariantSummary,
  PublicPartnerLocation,
} from './shared/ecosystem';
import {
  LANGUAGE_STORAGE_KEY,
  normalizeLanguageCode,
  type LanguageCode,
} from './shared/i18n';
import type { DatabaseConnectionSnapshot } from './shared/dbDiagnostics';
import { resolveEffectiveUnitPrice } from './shared/operations';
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

const VALID_ROUTES = new Set<AppRoute>([
  'home',
  'about',
  'products',
  'ingredients',
  'locations',
  'partnership',
  'contact',
  'faq',
  'login',
  'register',
  'portal',
  'admin',
  'checkout',
  'track',
  'verify',
]);

const CART_STORAGE_KEY = 'dgoinks_cart_v1';

function loadStoredCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadStoredLanguage(): LanguageCode {
  if (typeof window === 'undefined') return 'id';
  try {
    return normalizeLanguageCode(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return 'id';
  }
}

function readRouteState(): {
  route: AppRoute;
  verifyToken: string;
  productQuery: string;
} {
  if (typeof window === 'undefined') {
    return { route: 'home', verifyToken: '', productQuery: '' };
  }
  const pathname = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  const rawHash = window.location.hash.replace(/^#/, '');
  const qIdx = rawHash.indexOf('?');
  const hashPathRaw = qIdx >= 0 ? rawHash.slice(0, qIdx) : rawHash;
  const hashSearch = qIdx >= 0 ? rawHash.slice(qIdx + 1) : '';
  const hashParams = hashSearch ? new URLSearchParams(hashSearch) : null;
  const searchParams = window.location.search ? new URLSearchParams(window.location.search) : null;
  let productQuery = (hashParams?.get('product') || searchParams?.get('product') || '').trim();
  const hashPath = hashPathRaw.replace(/^\/+/, '');

  if (pathname.startsWith('/product/') && pathname.length > '/product/'.length) {
    const slugFromPath = decodeURIComponent(pathname.slice('/product/'.length)).trim();
    if (slugFromPath && (!hashPath || hashPath === 'products')) {
      return {
        route: 'products',
        verifyToken: '',
        productQuery: slugFromPath,
      };
    }
    if (slugFromPath && !productQuery) {
      productQuery = slugFromPath;
    }
  }

  if (hashPath.startsWith('verify/')) {
    return {
      route: 'verify',
      verifyToken: decodeURIComponent(hashPath.slice('verify/'.length)),
      productQuery: '',
    };
  }

  if (hashPath && VALID_ROUTES.has(hashPath as AppRoute)) {
    return {
      route: hashPath as AppRoute,
      verifyToken: '',
      productQuery,
    };
  }

  return { route: 'home', verifyToken: '', productQuery };
}

export default function App() {
  const initialRouteState = readRouteState();
  const [activeRoute, setActiveRoute] = useState<AppRoute>(initialRouteState.route);
  const [verifyToken, setVerifyToken] = useState<string>(initialRouteState.verifyToken);
  const [pendingProductQuery, setPendingProductQuery] = useState<string>(initialRouteState.productQuery);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<ProductCategoryRecord[]>([]);
  const [locations, setLocations] = useState<PublicPartnerLocation[]>([]);
  const [dbFaqs, setDbFaqs] = useState<FaqRecord[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [dbConfigured, setDbConfigured] = useState(false);
  const [dbTableReady, setDbTableReady] = useState(false);
  const [dbMessage, setDbMessage] = useState<string | undefined>(undefined);

  const [systemStatus, setSystemStatus] = useState<LiveSystemOverview | null>(null);
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [hasAdminAccount, setHasAdminAccount] = useState(true);

  const [selectedProduct, setSelectedProduct] = useState<ProductRecord | null>(null);
  const [cartItems, setCartItems] = useState<CartItem[]>(loadStoredCart);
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

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // Ignore storage quota issues
    }
  }, [cartItems]);

  // Keep cart synced with real Turso prices, variant info & stock whenever catalog or user tier reloads
  useEffect(() => {
    if (products.length === 0) return;
    const byId = new Map(products.map((p) => [p.id, p]));
    setCartItems((prev) =>
      prev
        .map((item): CartItem | null => {
          const live = byId.get(item.productId);
          if (!live || (live.availableStock ?? 0) <= 0) return null;
          const liveVariant = item.variantId
            ? live.variants?.find((v) => v.id === item.variantId && v.status === 'active') ?? null
            : null;
          const pricing = resolveEffectiveUnitPrice({
            fallbackBasePrice: live.priceAmount,
            fallbackCurrency: live.currency,
            tierPrices: live.tierPrices ?? [],
            variantId: liveVariant?.id ?? item.variantId ?? null,
            buyerRoleCode: authUser?.roleCode ?? 'guest_customer',
            isApprovedPartner: authUser?.partnerProfile?.verificationStatus === 'approved',
            quantity: item.quantity,
          });
          if (pricing.priceAmount == null || pricing.priceAmount <= 0) return null;
          return {
            ...item,
            name: live.name,
            variantName: liveVariant?.variantName ?? item.variantName ?? null,
            sku: liveVariant?.sku ?? live.sku ?? item.sku ?? null,
            unitLabel: liveVariant?.weightVolumeLabel ?? live.unitLabel,
            priceAmount: pricing.priceAmount,
            currency: pricing.currency,
            imageUrl: live.imageUrl,
            maxAvailable: live.availableStock ?? item.maxAvailable,
            quantity: Math.min(item.quantity, live.availableStock ?? item.quantity),
          };
        })
        .filter((x): x is CartItem => x !== null)
    );
  }, [products, authUser]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const handleAddToCart = useCallback(
    (product: ProductRecord, qty = 1, variant?: ProductVariantSummary | null) => {
      const targetVariantId = variant?.id ?? null;
      const maxAvail = product.availableStock ?? 1;
      const pricing = resolveEffectiveUnitPrice({
        fallbackBasePrice: product.priceAmount,
        fallbackCurrency: product.currency,
        tierPrices: product.tierPrices ?? [],
        variantId: targetVariantId,
        buyerRoleCode: authUser?.roleCode ?? 'guest_customer',
        isApprovedPartner: authUser?.partnerProfile?.verificationStatus === 'approved',
        quantity: qty,
      });
      if (pricing.priceAmount == null || pricing.priceAmount <= 0 || (product.availableStock ?? 0) <= 0) {
        return;
      }
      setCartItems((prev) => {
        const existing = prev.find(
          (i) => i.productId === product.id && (i.variantId ?? null) === targetVariantId
        );
        if (existing) {
          const nextQty = Math.min(maxAvail, existing.quantity + qty);
          const nextPricing = resolveEffectiveUnitPrice({
            fallbackBasePrice: product.priceAmount,
            fallbackCurrency: product.currency,
            tierPrices: product.tierPrices ?? [],
            variantId: targetVariantId,
            buyerRoleCode: authUser?.roleCode ?? 'guest_customer',
            isApprovedPartner: authUser?.partnerProfile?.verificationStatus === 'approved',
            quantity: nextQty,
          });
          return prev.map((i) =>
            i.productId === product.id && (i.variantId ?? null) === targetVariantId
              ? {
                  ...i,
                  variantName: variant?.variantName ?? i.variantName ?? null,
                  sku: variant?.sku ?? product.sku ?? i.sku ?? null,
                  priceAmount: nextPricing.priceAmount ?? pricing.priceAmount!,
                  maxAvailable: maxAvail,
                  quantity: nextQty,
                }
              : i
          );
        }
        return [
          ...prev,
          {
            productId: product.id,
            variantId: targetVariantId,
            variantName: variant?.variantName ?? null,
            sku: variant?.sku ?? product.sku ?? null,
            slug: product.slug,
            name: product.name,
            unitLabel: variant?.weightVolumeLabel ?? product.unitLabel,
            priceAmount: pricing.priceAmount!,
            currency: pricing.currency,
            imageUrl: product.imageUrl,
            quantity: Math.min(maxAvail, Math.max(1, qty)),
            maxAvailable: maxAvail,
          },
        ];
      });
      setCartDrawerOpen(true);
    },
    [authUser]
  );

  const handleUpdateCartQty = useCallback(
    (productId: string, nextQty: number, variantId?: string | null) => {
      const targetVar = variantId ?? null;
      setCartItems((prev) =>
        nextQty <= 0
          ? prev.filter((i) => !(i.productId === productId && (i.variantId ?? null) === targetVar))
          : prev.map((i) =>
              i.productId === productId && (i.variantId ?? null) === targetVar
                ? { ...i, quantity: Math.min(i.maxAvailable, nextQty) }
                : i
            )
      );
    },
    []
  );

  const handleRemoveCartItem = useCallback((productId: string, variantId?: string | null) => {
    const targetVar = variantId ?? null;
    setCartItems((prev) =>
      prev.filter((i) => !(i.productId === productId && (i.variantId ?? null) === targetVar))
    );
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const navigateTo = useCallback((route: AppRoute) => {
    setActiveRoute(route);
    setMobileMenuOpen(false);
    if (route !== 'products') {
      setSelectedProduct(null);
    }
    if (route !== 'verify') {
      setVerifyToken('');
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
                  // Invalid or inactive affiliate code: never store stale/inactive code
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
                // Only preserve offline/transient fallback if no existing valid ref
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
    }
  }, [activeRoute, authUser, navigateTo]);

  const loadPlatformData = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);

    try {
      const authPromise = apiFetch('/api/auth/me', { credentials: 'same-origin' })
        .then((r) => r.json())
        .then((authData) => {
          setAuthUser(authData.authenticated && authData.user ? authData.user : null);
          setHasAdminAccount(Boolean(authData.hasAdminAccount));
          if (typeof authData.configured === 'boolean') {
            setDbConfigured(authData.configured);
          }
        })
        .catch(() => {
          // Non-fatal auth hydration error handled below
        });

      const [healthRes, catRes, prodRes, locRes, faqRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/categories'),
        fetch('/api/products'),
        fetch('/api/locations'),
        fetch('/api/faqs'),
        authPromise,
      ]);

      const healthData = await healthRes.json();
      const tursoStatus = healthData?.turso ?? {};
      const catData = await catRes.json();
      const prodData = await prodRes.json();
      const locData = await locRes.json();
      const faqData = await faqRes.json();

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
            userGuidanceId: `Endpoint API /api/diagnostics/turso merespons HTTP ${res.status}. Pastikan rute serverless API aktif dan konfigurasi server lengkap.`,
            userGuidanceEn: `Diagnostic API returned HTTP ${res.status}. Verify serverless API routes and server configuration.`,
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
            'Browser gagal menjangkau API server DGOINKS. Periksa koneksi jaringan Anda atau status deployment backend.',
          userGuidanceEn:
            'Browser could not reach the DGOINKS backend API. Check your network connection or backend deployment status.',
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

      handleAddToCart(fallbackProduct, 1, matchedVariant);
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

  if (activeRoute === 'admin') {
    return (
      <LanguageContext.Provider value={{ language, setLanguage: handleChangeLanguage }}>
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
      <div
        className={`min-h-screen flex flex-col bg-[#FAFFF4] text-[#17211B] ${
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
            language={language}
            onChangeLanguage={handleChangeLanguage}
            onNavigate={navigateTo}
            onSelectProduct={handleOpenProductDetail}
            onAddToCart={(product) => handleAddToCart(product, 1, null)}
            isWishlisted={isWishlisted}
            onToggleWishlist={(product) => handleToggleWishlist(product, null)}
            products={products}
            productsLoading={catalogLoading}
            locations={locations}
            dbFaqs={dbFaqs}
            dbConfigured={dbConfigured}
            tursoConnected={catalogLoading ? true : Boolean(systemStatus?.tursoConnected)}
          />
        ) : null}

        {activeRoute === 'about' ? <AboutPage onNavigate={navigateTo} /> : null}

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
            onNavigate={navigateTo}
          />
        ) : null}

        {activeRoute === 'faq' ? <FaqPage dbFaqs={dbFaqs} onNavigate={navigateTo} /> : null}

        {activeRoute === 'login' || activeRoute === 'register' ? (
          <AuthPage
            mode={activeRoute}
            hasAdminAccount={hasAdminAccount}
            dbConfigured={catalogLoading ? true : dbConfigured}
            dbDiagnostics={dbDiagnostics}
            dbChecking={dbChecking}
            onRefreshDatabaseStatus={() => refreshDatabaseStatus('probe')}
            onNavigate={(nextRoute) => {
              if ((nextRoute === 'portal' || nextRoute === 'admin') && postAuthRedirect === 'partnership') {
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
          <MemberVerifyPage
            verificationToken={verifyToken}
            onNavigate={navigateTo}
          />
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
            onClearCart={handleClearCart}
            onOrderCompleted={loadPlatformData}
          />
        ) : null}

        {activeRoute === 'track' ? (
          <TrackOrderPage authUser={authUser} onNavigate={navigateTo} />
        ) : null}
      </main>

      {activeRoute !== 'home' && activeRoute !== 'portal' ? (
        <Footer language={language} onNavigate={navigateTo} />
      ) : null}

      {!isPortalVirtualOffice ? (
        <MobileBottomNav
          activeRoute={activeRoute}
          authUser={authUser}
          cartCount={cartCount}
          language={language}
          onNavigate={navigateTo}
          onOpenCart={() => setCartDrawerOpen(true)}
        />
      ) : null}

      <CartDrawer
        open={cartDrawerOpen}
        items={cartItems}
        onClose={() => setCartDrawerOpen(false)}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={handleClearCart}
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
