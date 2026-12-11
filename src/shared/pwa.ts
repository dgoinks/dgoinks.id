import type {
  AppRoute,
  AuthenticatedUser,
  FaqRecord,
  ProductCategoryRecord,
  ProductRecord,
  PublicPartnerLocation,
} from './ecosystem';
import { isEnterpriseConsoleRole } from './enterpriseAdmin';

export const PUBLIC_CATALOG_SNAPSHOT_KEY = 'dgoinks_public_catalog_snapshot_v1';

export const SAFE_PUBLIC_CATALOG_API_PATHS = [
  '/api/categories',
  '/api/products',
  '/api/locations',
  '/api/faqs',
] as const;

export const SENSITIVE_API_PREFIXES = [
  '/api/auth',
  '/api/admin',
  '/api/enterprise',
  '/api/hub',
  '/api/portal',
  '/api/orders',
  '/api/pos',
  '/api/finance',
  '/api/commissions',
  '/api/wallet',
  '/api/settlements',
  '/api/reseller',
  '/api/partner',
  '/api/wishlist',
  '/api/notifications',
  '/api/communication',
  '/api/pwa',
  '/api/diagnostics',
  '/api/db',
  '/api/pricing',
  '/api/contact',
  '/api/affiliate',
  '/api/health',
] as const;

export interface PublicCatalogOfflineSnapshot {
  lastSyncedAt: string;
  products: ProductRecord[];
  categories: ProductCategoryRecord[];
  locations: PublicPartnerLocation[];
  faqs: FaqRecord[];
}

function normalizePathname(urlOrPath: string): string {
  const raw = String(urlOrPath || '').trim();
  if (!raw) return '';
  try {
    if (/^https?:\/\//i.test(raw)) {
      return new URL(raw).pathname;
    }
    const qIdx = raw.indexOf('?');
    const hashIdx = raw.indexOf('#');
    let end = raw.length;
    if (qIdx >= 0) end = Math.min(end, qIdx);
    if (hashIdx >= 0) end = Math.min(end, hashIdx);
    const slice = raw.slice(0, end);
    return slice.startsWith('/') ? slice : `/${slice}`;
  } catch {
    return '';
  }
}

export function isSensitiveApiPath(urlOrPath: string): boolean {
  const pathname = normalizePathname(urlOrPath).toLowerCase();
  if (!pathname.startsWith('/api/')) return false;
  return SENSITIVE_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function isSafePublicApiPath(urlOrPath: string): boolean {
  const pathname = normalizePathname(urlOrPath).toLowerCase();
  if (!pathname || isSensitiveApiPath(pathname)) return false;
  return (SAFE_PUBLIC_CATALOG_API_PATHS as readonly string[]).includes(pathname);
}

export function shouldCacheApiResponse(params: {
  urlOrPath: string;
  method?: string;
  hasAuthorizationHeader?: boolean;
  statusCode?: number;
  hasSetCookieHeader?: boolean;
  cacheControlHeader?: string | null;
}): boolean {
  const method = String(params.method || 'GET').toUpperCase();
  if (method !== 'GET') return false;
  if (params.hasAuthorizationHeader) return false;
  if (params.statusCode !== 200) return false;
  if (params.hasSetCookieHeader) return false;
  if (params.cacheControlHeader && /(no-store|private)/i.test(params.cacheControlHeader)) {
    return false;
  }
  return !isSensitiveApiPath(params.urlOrPath) && isSafePublicApiPath(params.urlOrPath);
}

export function sanitizePublicProductForOfflineCache(product: ProductRecord): ProductRecord {
  const retailOnlyTiers = Array.isArray(product.tierPrices)
    ? product.tierPrices.filter((pr) => pr && pr.priceType === 'retail' && pr.isActive !== false)
    : [];

  return {
    id: product.id,
    categoryId: product.categoryId ?? null,
    categoryName: product.categoryName ?? null,
    categorySlug: product.categorySlug ?? null,
    slug: product.slug,
    sku: product.sku ?? null,
    name: product.name,
    shortDescription: product.shortDescription ?? null,
    description: product.description ?? null,
    naturalIngredients: product.naturalIngredients ?? null,
    nutritionInfo: product.nutritionInfo ?? null,
    verifiedBenefits: product.verifiedBenefits ?? null,
    intendedUse: product.intendedUse ?? null,
    packagingInfo: product.packagingInfo ?? null,
    storageInstructions: product.storageInstructions ?? null,
    originInfo: product.originInfo ?? null,
    halalReference: product.halalReference ?? null,
    unitLabel: product.unitLabel ?? null,
    priceAmount: product.priceAmount ?? null,
    currency: product.currency || 'IDR',
    imageUrl: product.imageUrl ?? null,
    galleryImages: Array.isArray(product.galleryImages) ? [...product.galleryImages] : [],
    availableStock: typeof product.availableStock === 'number' ? product.availableStock : null,
    variants: Array.isArray(product.variants) ? [...product.variants] : [],
    tierPrices: retailOnlyTiers,
    status: product.status,
    isFeatured: Boolean(product.isFeatured),
  };
}

export function evaluateOfflineTransactionGuard(params: {
  isOnline: boolean;
  mode: 'checkout' | 'pos';
}): {
  allowed: boolean;
  reasonId: string | null;
  reasonEn: string | null;
} {
  if (params.isOnline) {
    return { allowed: true, reasonId: null, reasonEn: null };
  }
  if (params.mode === 'pos') {
    return {
      allowed: false,
      reasonId:
        'Transaksi POS DGOINKS Hub diblokir saat offline karena pemotongan stok dan verifikasi pembayaran memerlukan koneksi server aktif.',
      reasonEn:
        'DGOINKS Hub POS transactions are blocked offline because stock deduction and payment recording require an active server connection.',
    };
  }
  return {
    allowed: false,
    reasonId:
      'Checkout pesanan diblokir saat offline karena konfirmasi stok Hub, tarif pengiriman, dan pembuatan tagihan memerlukan koneksi internet.',
    reasonEn:
      'Order checkout is blocked offline because Hub stock confirmation, delivery calculation, and billing require an internet connection.',
  };
}

export function resolvePostAuthAppRoute(params: {
  user: Pick<AuthenticatedUser, 'roleCode' | 'secondaryRoles'> | null | undefined;
  postAuthRedirect?: AppRoute | null;
}): AppRoute {
  if (params.postAuthRedirect === 'checkout') {
    return 'checkout';
  }
  if (params.postAuthRedirect === 'partnership') {
    return 'partnership';
  }
  if (params.user && isEnterpriseConsoleRole(params.user.roleCode, params.user.secondaryRoles)) {
    return 'admin';
  }
  return 'portal';
}

export function formatWebPushNotificationPayload(params: {
  title: string;
  message: string;
  category?: string;
  notificationType?: string;
  targetUrl?: string | null;
  tag?: string | null;
}) {
  const safeTitle = String(params.title || 'DGOINKS').trim().slice(0, 100) || 'DGOINKS';
  const safeBody =
    String(params.message || 'Ada pembaruan penting pada akun DGOINKS Anda.')
      .trim()
      .slice(0, 220) || 'Ada pembaruan penting pada akun DGOINKS Anda.';
  const rawTarget = String(params.targetUrl || '/#portal').trim();
  const safeTargetUrl =
    rawTarget.startsWith('/') && !rawTarget.startsWith('//') ? rawTarget : '/#portal';
  const safeTag =
    String(params.tag || params.notificationType || 'dgoinks-notification')
      .trim()
      .slice(0, 64) || 'dgoinks-notification';

  return {
    title: safeTitle,
    body: safeBody,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: safeTag,
    data: {
      targetUrl: safeTargetUrl,
      category: params.category || 'system',
      notificationType: params.notificationType || 'general',
    },
  };
}

export function isValidWebPushEndpoint(endpoint: string): boolean {
  const trimmed = String(endpoint || '').trim();
  if (!trimmed || trimmed.length > 2048 || /\s/.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}
