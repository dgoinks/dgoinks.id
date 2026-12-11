/// <reference lib="webworker" />
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly } from 'workbox-strategies';
import {
  isSafePublicApiPath,
  sanitizePublicProductForOfflineCache,
  shouldCacheApiResponse,
} from './shared/pwa';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

const PUBLIC_CATALOG_CACHE = 'dgoinks-public-catalog-v1';
const STATIC_ASSETS_CACHE = 'dgoinks-static-assets-v1';
const PAGES_CACHE = 'dgoinks-pages-v1';

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST ?? []);

// 1. STRICT SECURITY BOUNDARY (Default-Deny):
// Never cache mutations, authenticated headers, auth routes, orders, POS, Hub, finance, HPP, or admin APIs.
registerRoute(
  ({ url, request }) => {
    if (request.method !== 'GET') return true;
    if (url.origin !== self.location.origin) return false;
    if (!url.pathname.startsWith('/api/')) return false;
    if (request.headers.has('authorization')) return true;
    return !isSafePublicApiPath(url.pathname);
  },
  new NetworkOnly()
);

// 2. SAFE PUBLIC CATALOG READS ONLY:
// Whitelisted storefront public endpoints with sanitization so partner/Hub/reseller prices never enter CacheStorage.
registerRoute(
  ({ url, request }) =>
    url.origin === self.location.origin &&
    request.method === 'GET' &&
    !request.headers.has('authorization') &&
    isSafePublicApiPath(url.pathname),
  new NetworkFirst({
    cacheName: PUBLIC_CATALOG_CACHE,
    networkTimeoutSeconds: 4,
    plugins: [
      {
        cacheWillUpdate: async ({ request, response }) => {
          if (!response) return null;
          const okToCache = shouldCacheApiResponse({
            urlOrPath: new URL(request.url).pathname,
            method: request.method,
            hasAuthorizationHeader: request.headers.has('authorization'),
            statusCode: response.status,
            hasSetCookieHeader: response.headers.has('set-cookie'),
            cacheControlHeader: response.headers.get('cache-control'),
          });
          if (!okToCache) return null;

          // Strip any non-retail pricing on /api/products if response was requested while authenticated via cookie
          const pathname = new URL(request.url).pathname;
          if (pathname === '/api/products') {
            try {
              const payload = (await response.clone().json()) as {
                configured?: boolean;
                tableReady?: boolean;
                items?: Array<Record<string, unknown>>;
              };
              if (payload && Array.isArray(payload.items)) {
                const sanitized = {
                  configured: Boolean(payload.configured),
                  tableReady: Boolean(payload.tableReady),
                  items: payload.items.map((item) =>
                    sanitizePublicProductForOfflineCache(item as never)
                  ),
                };
                return new Response(JSON.stringify(sanitized), {
                  status: 200,
                  headers: { 'Content-Type': 'application/json; charset=utf-8' },
                });
              }
            } catch {
              return null;
            }
          }
          return response;
        },
      },
      new ExpirationPlugin({
        maxEntries: 30,
        maxAgeSeconds: 12 * 60 * 60, // 12 hours max
      }),
    ],
  })
);

// 3. STATIC ASSETS (Icons, App Fonts, Product Media, CSS/JS chunks)
registerRoute(
  ({ url, request }) => {
    if (request.method !== 'GET') return false;
    if (url.pathname.startsWith('/api/')) return false;
    if (
      url.origin === self.location.origin &&
      (url.pathname.startsWith('/assets/') ||
        url.pathname.startsWith('/pwa-') ||
        url.pathname === '/apple-touch-icon.png' ||
        request.destination === 'style' ||
        request.destination === 'script' ||
        request.destination === 'font' ||
        request.destination === 'image')
    ) {
      return true;
    }
    return (
      url.hostname === 'fonts.googleapis.com' ||
      url.hostname === 'fonts.gstatic.com' ||
      url.hostname === 'res.cloudinary.com'
    );
  },
  new CacheFirst({
    cacheName: STATIC_ASSETS_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 120,
        maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
      }),
    ],
  })
);

// 4. SAFE NAVIGATION HANDLER (App Shell Offline Support)
const pageNetworkFirst = new NetworkFirst({
  cacheName: PAGES_CACHE,
  networkTimeoutSeconds: 4,
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    new ExpirationPlugin({
      maxEntries: 16,
      maxAgeSeconds: 24 * 60 * 60,
    }),
  ],
});

registerRoute(
  ({ request }) => request.mode === 'navigate',
  async (context) => {
    try {
      const response = await pageNetworkFirst.handle(context);
      if (response) return response;
    } catch {
      // Fallback below
    }
    const precachedIndex = await matchPrecache('/index.html');
    if (precachedIndex) return precachedIndex;
    const cachedRoot = await caches.match('/');
    if (cachedRoot) return cachedRoot;
    return Response.error();
  }
);

// 5. CONTROLLED UPDATE & LOGOUT CLEANUP MESSAGES
self.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | null;
  if (!data || typeof data.type !== 'string') return;

  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }

  if (data.type === 'CLEAR_USER_CACHES') {
    event.waitUntil(
      Promise.all([
        caches.delete(PUBLIC_CATALOG_CACHE),
        caches.delete(PAGES_CACHE),
      ])
    );
  }
});

// 6. WEB PUSH NOTIFICATIONS
self.addEventListener('push', (event) => {
  let payload: {
    title?: string;
    body?: string;
    icon?: string;
    badge?: string;
    tag?: string;
    data?: { targetUrl?: string };
  } = {};

  try {
    payload = event.data ? (event.data.json() as typeof payload) : {};
  } catch {
    payload = {
      title: 'DGOINKS',
      body: event.data ? event.data.text() : 'Ada pembaruan baru di aplikasi DGOINKS.',
    };
  }

  const title = payload.title || 'DGOINKS';
  const options: NotificationOptions = {
    body: payload.body || 'Ada pembaruan baru di aplikasi DGOINKS.',
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-192x192.png',
    tag: payload.tag || 'dgoinks-notification',
    data: {
      targetUrl: payload.data?.targetUrl || '/#portal',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = (event.notification.data ?? {}) as { targetUrl?: string };
  const targetUrl =
    typeof notifData.targetUrl === 'string' && notifData.targetUrl.startsWith('/')
      ? notifData.targetUrl
      : '/#portal';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          void client.focus();
          if ('navigate' in client && typeof client.navigate === 'function') {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
