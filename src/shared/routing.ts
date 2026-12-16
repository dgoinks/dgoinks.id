import type { AppRoute, AuthenticatedUser } from './ecosystem';

export const VALID_APP_ROUTES = new Set<AppRoute>([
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
}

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
      resetToken,
    };
  }

  if (hashPath) {
    if (VALID_APP_ROUTES.has(hashPath as AppRoute)) {
      return {
        route: hashPath as AppRoute,
        verifyToken: '',
        productQuery,
        resetToken,
      };
    }
    return {
      route: 'not-found',
      verifyToken: '',
      productQuery: '',
      resetToken,
    };
  }

  if (pathname !== '/' && !pathname.startsWith('/product/')) {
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
