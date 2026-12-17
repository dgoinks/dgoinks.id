import type { AppRoute, AuthenticatedUser } from './ecosystem';

export const VALID_APP_ROUTES = new Set<AppRoute>([
  'home',
  'about',
  'commitment',
  'products',
  'categories',
  'ingredients',
  'locations',
  'partnership',
  'contact',
  'faq',
  'privacy',
  'terms',
  'shipping-policy',
  'return-policy',
  'login',
  'register',
  'forgot-password',
  'portal',
  'admin',
  'checkout',
  'track',
  'verify',
  'forbidden',
  'not-found',
]);

export interface ParsedAppRouteState {
  route: AppRoute;
  verifyToken: string;
  productQuery: string;
  resetToken: string;
  categoryQuery?: string;
  searchQuery?: string;
}

const CLEAN_PATHNAME_ROUTE_MAP: Record<string, AppRoute> = {
  '/tentang': 'about',
  '/about': 'about',
  '/keunggulan': 'commitment',
  '/komitmen': 'commitment',
  '/commitment': 'commitment',
  '/semua-produk': 'products',
  '/produk': 'products',
  '/products': 'products',
  '/kategori': 'categories',
  '/categories': 'categories',
  '/kandungan': 'ingredients',
  '/ingredients': 'ingredients',
  '/hub': 'locations',
  '/dgoinks-hub': 'locations',
  '/locations': 'locations',
  '/kemitraan': 'partnership',
  '/partnership': 'partnership',
  '/bantuan': 'faq',
  '/faq': 'faq',
  '/hubungi-kami': 'contact',
  '/contact': 'contact',
  '/kebijakan-privasi': 'privacy',
  '/privacy': 'privacy',
  '/syarat-ketentuan': 'terms',
  '/terms': 'terms',
  '/kebijakan-pengiriman': 'shipping-policy',
  '/shipping-policy': 'shipping-policy',
  '/kebijakan-pengembalian': 'return-policy',
  '/return-policy': 'return-policy',
};

export function parseAppRouteLocation(input: {
  pathname?: string;
  search?: string;
  hash?: string;
}): ParsedAppRouteState {
  const pathname = (input.pathname || '/').replace(/\/+$/, '') || '/';
  const rawHash = (input.hash || '').replace(/^#/, '');
  const qIdx = rawHash.indexOf('?');
  const hashPathRaw = qIdx >= 0 ? rawHash.slice(0, qIdx) : rawHash;
  const hashSearch = qIdx >= 0 ? rawHash.slice(qIdx + 1) : '';
  const hashParams = hashSearch ? new URLSearchParams(hashSearch) : null;
  const searchRaw = (input.search || '').replace(/^\?/, '');
  const searchParams = searchRaw ? new URLSearchParams(searchRaw) : null;

  let productQuery = (hashParams?.get('product') || searchParams?.get('product') || '').trim();
  let categoryQuery = (hashParams?.get('category') || searchParams?.get('category') || '').trim();
  const searchQuery = (hashParams?.get('q') || searchParams?.get('q') || '').trim();
  const resetToken = (hashParams?.get('resetToken') || searchParams?.get('resetToken') || '').trim();
  const hashPath = hashPathRaw.replace(/^\/+/, '');

  if (pathname.startsWith('/product/') && pathname.length > '/product/'.length) {
    const slugFromPath = decodeURIComponent(pathname.slice('/product/'.length)).trim();
    if (slugFromPath && (!hashPath || hashPath === 'products')) {
      return {
        route: 'products',
        verifyToken: '',
        productQuery: slugFromPath,
        resetToken,
        categoryQuery,
        searchQuery,
      };
    }
    if (slugFromPath && !productQuery) {
      productQuery = slugFromPath;
    }
  }

  if (pathname.startsWith('/kategori/') && pathname.length > '/kategori/'.length) {
    const catFromPath = decodeURIComponent(pathname.slice('/kategori/'.length)).trim();
    if (catFromPath && (!hashPath || hashPath === 'categories' || hashPath === 'products')) {
      return {
        route: hashPath === 'categories' ? 'categories' : 'products',
        verifyToken: '',
        productQuery,
        resetToken,
        categoryQuery: catFromPath,
        searchQuery,
      };
    }
    if (catFromPath && !categoryQuery) {
      categoryQuery = catFromPath;
    }
  }

  if (hashPath.startsWith('verify/')) {
    return {
      route: 'verify',
      verifyToken: decodeURIComponent(hashPath.slice('verify/'.length)),
      productQuery: '',
      resetToken,
      categoryQuery,
      searchQuery,
    };
  }

  if (hashPath.startsWith('product/')) {
    return {
      route: 'products',
      verifyToken: '',
      productQuery: decodeURIComponent(hashPath.slice('product/'.length)).trim(),
      resetToken,
      categoryQuery,
      searchQuery,
    };
  }

  if (hashPath.startsWith('kategori/')) {
    return {
      route: 'products',
      verifyToken: '',
      productQuery,
      resetToken,
      categoryQuery: decodeURIComponent(hashPath.slice('kategori/'.length)).trim(),
      searchQuery,
    };
  }

  if (hashPath) {
    if (VALID_APP_ROUTES.has(hashPath as AppRoute)) {
      return {
        route: hashPath as AppRoute,
        verifyToken: '',
        productQuery,
        resetToken,
        categoryQuery,
        searchQuery,
      };
    }
    return {
      route: 'not-found',
      verifyToken: '',
      productQuery: '',
      resetToken,
    };
  }

  const mappedPathRoute = CLEAN_PATHNAME_ROUTE_MAP[pathname.toLowerCase()];
  if (mappedPathRoute) {
    return {
      route: mappedPathRoute,
      verifyToken: '',
      productQuery,
      resetToken,
      categoryQuery,
      searchQuery,
    };
  }

  if (pathname !== '/' && !pathname.startsWith('/product/') && !pathname.startsWith('/kategori/')) {
    return {
      route: 'not-found',
      verifyToken: '',
      productQuery: '',
      resetToken,
    };
  }

  return {
    route: 'home',
    verifyToken: '',
    productQuery,
    resetToken,
    categoryQuery,
    searchQuery,
  };
}

export function isAuthEntryRoute(route: AppRoute): boolean {
  return route === 'login' || route === 'register' || route === 'forgot-password';
}

export function shouldRedirectAuthenticatedFromAuthRoute(
  route: AppRoute,
  authUser: Pick<AuthenticatedUser, 'id'> | null | undefined
): boolean {
  return Boolean(authUser) && isAuthEntryRoute(route);
}
