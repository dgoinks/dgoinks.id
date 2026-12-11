import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ProductRecord } from './ecosystem';
import {
  evaluateOfflineTransactionGuard,
  formatWebPushNotificationPayload,
  isSafePublicApiPath,
  isSensitiveApiPath,
  isValidWebPushEndpoint,
  resolvePostAuthAppRoute,
  sanitizePublicProductForOfflineCache,
  shouldCacheApiResponse,
} from './pwa';

describe('PWA Security, Offline Guard, Role Redirect & Sanitization Rules', () => {
  test('strictly isolates sensitive APIs and allows only safe public catalog GET caching', () => {
    const blockedPaths = [
      '/api/auth/me',
      '/api/auth/login',
      '/api/admin/orders',
      '/api/enterprise/finance',
      '/api/hub/pos/transactions',
      '/api/hub/catalog',
      '/api/portal/overview',
      '/api/orders',
      '/api/orders/ORD-001',
      '/api/pricing/master',
      '/api/commissions',
      '/api/wallet',
      '/api/pwa/push/subscribe',
    ];

    for (const p of blockedPaths) {
      assert.equal(isSensitiveApiPath(p), true, `Expected sensitive: ${p}`);
      assert.equal(isSafePublicApiPath(p), false, `Must not be public-safe: ${p}`);
      assert.equal(
        shouldCacheApiResponse({ urlOrPath: p, method: 'GET', statusCode: 200 }),
        false,
        `Must NEVER cache: ${p}`
      );
    }

    const allowedPaths = ['/api/products', '/api/categories', '/api/locations', '/api/faqs'];
    for (const p of allowedPaths) {
      assert.equal(isSensitiveApiPath(p), false, `Should not be marked sensitive: ${p}`);
      assert.equal(isSafePublicApiPath(p), true, `Expected safe public catalog path: ${p}`);
      assert.equal(
        shouldCacheApiResponse({ urlOrPath: p, method: 'GET', statusCode: 200 }),
        true,
        `Should cache public GET 200: ${p}`
      );
    }

    assert.equal(
      shouldCacheApiResponse({
        urlOrPath: '/api/products',
        method: 'POST',
        statusCode: 200,
      }),
      false
    );
    assert.equal(
      shouldCacheApiResponse({
        urlOrPath: '/api/products',
        method: 'GET',
        hasAuthorizationHeader: true,
        statusCode: 200,
      }),
      false
    );
    assert.equal(
      shouldCacheApiResponse({
        urlOrPath: '/api/products',
        method: 'GET',
        hasSetCookieHeader: true,
        statusCode: 200,
      }),
      false
    );
    assert.equal(
      shouldCacheApiResponse({
        urlOrPath: '/api/products',
        method: 'GET',
        cacheControlHeader: 'private, no-store',
        statusCode: 200,
      }),
      false
    );
  });

  test('sanitizePublicProductForOfflineCache strips Hub, Reseller, Member tiers and HPP secrets', () => {
    const rawProduct: ProductRecord & Record<string, unknown> = {
      id: 'prod-1',
      categoryId: 'cat-1',
      categoryName: 'Minuman Herbal',
      categorySlug: 'minuman-herbal',
      slug: 'dgoinks-jahe-merah',
      sku: 'DG-JM-250',
      name: 'DGOINKS Jahe Merah 250ml',
      shortDescription: 'Segar alami',
      description: 'Deskripsi lengkap',
      naturalIngredients: 'Jahe merah, gula aren',
      nutritionInfo: 'Energi 80kkal',
      verifiedBenefits: 'Menghangatkan tubuh',
      intendedUse: 'Konsumsi harian',
      packagingInfo: 'Botol kaca 250ml',
      storageInstructions: 'Simpan sejuk',
      originInfo: 'Jawa Barat',
      halalReference: 'ID000123',
      unitLabel: 'Botol 250ml',
      priceAmount: 35000,
      currency: 'IDR',
      imageUrl: '/assets/aistudio/jahe.png',
      galleryImages: ['/assets/aistudio/jahe.png'],
      availableStock: 24,
      variants: [],
      tierPrices: [
        { id: 't1', productId: 'prod-1', variantId: null, priceType: 'retail', amount: 35000, currency: 'IDR', minQty: 1, isActive: true },
        { id: 't2', productId: 'prod-1', variantId: null, priceType: 'member', amount: 32000, currency: 'IDR', minQty: 1, isActive: true },
        { id: 't3', productId: 'prod-1', variantId: null, priceType: 'reseller', amount: 28000, currency: 'IDR', minQty: 1, isActive: true },
        { id: 't4', productId: 'prod-1', variantId: null, priceType: 'hub', amount: 22000, currency: 'IDR', minQty: 1, isActive: true },
      ],
      status: 'active',
      isFeatured: true,
      hppAmount: 14500,
      hubPriceAmount: 22000,
    };

    const sanitized = sanitizePublicProductForOfflineCache(rawProduct);
    assert.equal(sanitized.tierPrices?.length, 1);
    assert.equal(sanitized.tierPrices?.[0].priceType, 'retail');
    assert.equal((sanitized as unknown as Record<string, unknown>).hppAmount, undefined);
    assert.equal((sanitized as unknown as Record<string, unknown>).hubPriceAmount, undefined);
  });

  test('evaluateOfflineTransactionGuard blocks checkout and POS when offline', () => {
    const onlineCheckout = evaluateOfflineTransactionGuard({ isOnline: true, mode: 'checkout' });
    assert.equal(onlineCheckout.allowed, true);
    assert.equal(onlineCheckout.reasonId, null);

    const offlineCheckout = evaluateOfflineTransactionGuard({ isOnline: false, mode: 'checkout' });
    assert.equal(offlineCheckout.allowed, false);
    assert.match(offlineCheckout.reasonId || '', /offline/i);

    const offlinePos = evaluateOfflineTransactionGuard({ isOnline: false, mode: 'pos' });
    assert.equal(offlinePos.allowed, false);
    assert.match(offlinePos.reasonId || '', /POS/i);
  });

  test('resolvePostAuthAppRoute directs enterprise roles to admin and others to portal', () => {
    assert.equal(resolvePostAuthAppRoute({ user: { roleCode: 'super_admin', secondaryRoles: [] } }), 'admin');
    assert.equal(resolvePostAuthAppRoute({ user: { roleCode: 'admin', secondaryRoles: [] } }), 'admin');
    assert.equal(resolvePostAuthAppRoute({ user: { roleCode: 'finance_officer', secondaryRoles: [] } }), 'admin');
    assert.equal(resolvePostAuthAppRoute({ user: { roleCode: 'dgoinks_hub', secondaryRoles: [] } }), 'portal');
    assert.equal(resolvePostAuthAppRoute({ user: { roleCode: 'reseller', secondaryRoles: [] } }), 'portal');
    assert.equal(resolvePostAuthAppRoute({ user: { roleCode: 'customer_member', secondaryRoles: [] } }), 'portal');
    assert.equal(
      resolvePostAuthAppRoute({
        user: { roleCode: 'super_admin', secondaryRoles: [] },
        postAuthRedirect: 'checkout',
      }),
      'checkout'
    );
  });

  test('Web Push endpoint and payload formatting prevent open redirects and unsafe URLs', () => {
    assert.equal(isValidWebPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123'), true);
    assert.equal(isValidWebPushEndpoint('http://insecure.example.com/push'), false);
    assert.equal(isValidWebPushEndpoint('javascript:alert(1)'), false);

    const safePayload = formatWebPushNotificationPayload({
      title: 'Pesanan Baru',
      message: 'Pesanan telah masuk ke DGOINKS Hub.',
      targetUrl: 'https://evil.phishing.test/steal',
    });
    assert.equal(safePayload.data.targetUrl, '/#portal');

    const localTarget = formatWebPushNotificationPayload({
      title: 'Order Terverifikasi',
      message: 'Pembayaran diterima Hub.',
      targetUrl: '/#track',
    });
    assert.equal(localTarget.data.targetUrl, '/#track');
  });
});
