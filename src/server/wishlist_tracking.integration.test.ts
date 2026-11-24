import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import { warehouses } from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-wish-track-${process.pid}-${Date.now()}.db`);

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;

function extractCookieHeader(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=[^;]+`));
  return match ? match[0] : '';
}

async function apiJson(
  route: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; data: any; cookie: string }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers ?? {}),
  };

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return { status: res.status, data, cookie: extractCookieHeader(res) };
}

describe('DGOINKS Wishlist & Order Tracking Integration Tests', () => {
  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;

    resetDbClientCache();
    const bootstrap = await bootstrapTursoDatabase();
    assert.equal(bootstrap.connected, true);
    assert.equal(bootstrap.synced, true);

    const app = express();
    app.use(express.json());
    registerApiRoutes(app);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    authRateLimiters.register.reset();
    authRateLimiters.login.reset();
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetDbClientCache();
    if (originalDbUrl) process.env.TURSO_DATABASE_URL = originalDbUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (originalDbToken) process.env.TURSO_AUTH_TOKEN = originalDbToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (fs.existsSync(TEMP_DB_PATH)) {
      fs.unlinkSync(TEMP_DB_PATH);
    }
  });

  test('Wishlist & Order Tracking endpoints reject unauthenticated callers', async () => {
    const wishGet = await apiJson('/api/wishlist');
    assert.equal(wishGet.status, 401);

    const wishPost = await apiJson('/api/wishlist', {
      method: 'POST',
      body: { productId: 'prod-x' },
    });
    assert.equal(wishPost.status, 401);

    const ordersGet = await apiJson('/api/orders/mine');
    assert.equal(ordersGet.status, 401);

    const orderOneGet = await apiJson('/api/orders/mine/nonexistent');
    assert.equal(orderOneGet.status, 401);
  });

  test('Full wishlist CRUD (variants, idempotency, user isolation) and user-scoped order tracking with fulfillments', async () => {
    // 1. Seed Super Admin & two customers
    const adminReg = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Ops Admin',
        email: 'ops.admin@dgoinks.test',
        phoneWhatsapp: '+628111222333',
        password: 'StrongOpsPassword!1',
        confirmPassword: 'StrongOpsPassword!1',
        acceptTerms: true,
      },
    });
    assert.equal(adminReg.status, 201, JSON.stringify(adminReg.data));
    const adminCookie = adminReg.cookie;

    authRateLimiters.register.reset();
    const buyerReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Buyer One',
        email: 'buyer.one@dgoinks.test',
        phoneWhatsapp: '+628122334455',
        password: 'BuyerPassword!1',
        confirmPassword: 'BuyerPassword!1',
        acceptTerms: true,
      },
    });
    assert.equal(buyerReg.status, 201, JSON.stringify(buyerReg.data));
    const buyerCookie = buyerReg.cookie;

    authRateLimiters.register.reset();
    const otherReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Buyer Two',
        email: 'buyer.two@dgoinks.test',
        phoneWhatsapp: '+628133445566',
        password: 'BuyerPassword!2',
        confirmPassword: 'BuyerPassword!2',
        acceptTerms: true,
      },
    });
    assert.equal(otherReg.status, 201, JSON.stringify(otherReg.data));
    const otherCookie = otherReg.cookie;

    // 2. Create category, product, variant, price & warehouse stock
    const catRes = await apiJson('/api/admin/categories', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'Botanical Oils', slug: 'botanical-oils', status: 'active' },
    });
    assert.equal(catRes.status, 201, JSON.stringify(catRes.data));
    const categoryId = catRes.data.id;

    const prodRes = await apiJson('/api/operations/products', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        sku: 'DGO-HERB-01',
        name: 'DGOINKS Pure Botanical Elixir',
        slug: 'dgoinks-pure-botanical-elixir',
        categoryId,
        shortDescription: 'Cold-pressed botanical formulation.',
        priceAmount: 120000,
        status: 'active',
      },
    });
    assert.equal(prodRes.status, 201, JSON.stringify(prodRes.data));
    const productId = prodRes.data.id;

    const varRes = await apiJson(`/api/operations/products/${productId}/variants`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        sku: 'DGO-HERB-01-500',
        variantName: '500 ml Family Pack',
        weightVolumeLabel: '500 ml',
        status: 'active',
      },
    });
    assert.equal(varRes.status, 201, JSON.stringify(varRes.data));
    const variantId = varRes.data.id;

    const priceRes = await apiJson(`/api/operations/products/${productId}/prices`, {
      method: 'PUT',
      cookie: adminCookie,
      body: { priceType: 'retail', variantId, amount: 120000, minQty: 1 },
    });
    assert.equal(priceRes.status, 200);

    const db = getDb()!;
    const warehouseId = 'wh-central-test';
    await db.insert(warehouses).values({
      id: warehouseId,
      code: 'WH-JKT-01',
      name: 'Central Hub Jakarta',
      warehouseType: 'main',
      address: 'Jl. Industri Alami No. 1',
      cityProvince: 'Jakarta, DKI Jakarta',
      status: 'active',
    });

    const adjBase = await apiJson('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        warehouseId,
        productId,
        movementType: 'adjustment_increase',
        quantity: 25,
        reason: 'Initial opening base stock',
      },
    });
    assert.equal(adjBase.status, 200, JSON.stringify(adjBase.data));

    const adjVar = await apiJson('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        warehouseId,
        productId,
        variantId,
        movementType: 'adjustment_increase',
        quantity: 15,
        reason: 'Initial opening variant stock',
      },
    });
    assert.equal(adjVar.status, 200, JSON.stringify(adjVar.data));

    // 3. Test Wishlist: add base product + variant, verify idempotency & user isolation
    const addBase1 = await apiJson('/api/wishlist', {
      method: 'POST',
      cookie: buyerCookie,
      body: { productId },
    });
    assert.equal(addBase1.status, 201);
    assert.equal(addBase1.data.ok, true);

    // Duplicate add stays idempotent
    const addBaseDup = await apiJson('/api/wishlist', {
      method: 'POST',
      cookie: buyerCookie,
      body: { productId },
    });
    assert.equal(addBaseDup.status, 200);
    assert.equal(addBaseDup.data.alreadySaved, true);

    // Add variant separately
    const addVar = await apiJson('/api/wishlist', {
      method: 'POST',
      cookie: buyerCookie,
      body: { productId, variantId },
    });
    assert.equal(addVar.status, 201);
    assert.equal(addVar.data.ok, true);

    const listBuyer = await apiJson('/api/wishlist', { cookie: buyerCookie });
    assert.equal(listBuyer.status, 200);
    assert.equal(listBuyer.data.items.length, 2);
    const varItem = listBuyer.data.items.find((i: any) => i.variantId === variantId);
    assert.ok(varItem);
    assert.equal(varItem.priceAmount, 120000);
    assert.ok(varItem.availableStock >= 15);

    // Other user has empty wishlist
    const listOther = await apiJson('/api/wishlist', { cookie: otherCookie });
    assert.equal(listOther.status, 200);
    assert.equal(listOther.data.items.length, 0);

    // Delete only the variant entry; base remains
    const delVar = await apiJson(`/api/wishlist/${productId}?variantId=${variantId}`, {
      method: 'DELETE',
      cookie: buyerCookie,
    });
    assert.equal(delVar.status, 200);
    assert.equal(delVar.data.removed, true);

    const listAfterDel = await apiJson('/api/wishlist', { cookie: buyerCookie });
    assert.equal(listAfterDel.data.items.length, 1);
    assert.equal(listAfterDel.data.items[0].variantId, null);

    // Move-to-bag removes remaining wishlist item
    const delBase = await apiJson(`/api/wishlist/${productId}`, {
      method: 'DELETE',
      cookie: buyerCookie,
    });
    assert.equal(delBase.status, 200);
    const emptyAgain = await apiJson('/api/wishlist', { cookie: buyerCookie });
    assert.equal(emptyAgain.data.items.length, 0);

    // 4. Test Order Tracking for Buyer One
    const orderCreate = await apiJson('/api/orders', {
      method: 'POST',
      cookie: buyerCookie,
      body: {
        items: [{ productId, variantId, quantity: 2 }],
        warehouseId,
        deliveryMode: 'delivery',
        guestShipping: {
          recipientName: 'Buyer One',
          phoneWhatsapp: '+628122334455',
          streetLine: 'Jl. Botanical 88',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        paymentMethod: 'bank_transfer',
      },
    });
    assert.equal(orderCreate.status, 201, JSON.stringify(orderCreate.data));
    const orderId = orderCreate.data.order.id;

    // Admin verifies payment & creates + ships fulfillment
    const payVerify = await apiJson(`/api/operations/orders/${orderId}/status`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        orderStatus: 'paid',
        paymentStatus: 'paid',
        reason: 'Transfer confirmed',
      },
    });
    assert.equal(payVerify.status, 200, JSON.stringify(payVerify.data));

    const fulCreate = await apiJson(`/api/operations/orders/${orderId}/fulfillments`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        warehouseId,
        status: 'picking',
        courierName: 'SiCepat Express',
        notes: 'Preparing shipment',
      },
    });
    assert.equal(fulCreate.status, 201, JSON.stringify(fulCreate.data));
    const fulfillmentId = fulCreate.data.id;

    const fulPack = await apiJson(`/api/operations/fulfillments/${fulfillmentId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        status: 'packing',
      },
    });
    assert.equal(fulPack.status, 200, JSON.stringify(fulPack.data));

    const fulShip = await apiJson(`/api/operations/fulfillments/${fulfillmentId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        status: 'shipped',
        trackingNumber: 'SCP-99887766',
      },
    });
    assert.equal(fulShip.status, 200, JSON.stringify(fulShip.data));

    // Buyer reads /api/orders/mine and /api/orders/mine/:id
    const myOrders = await apiJson('/api/orders/mine', { cookie: buyerCookie });
    assert.equal(myOrders.status, 200);
    assert.equal(myOrders.data.items.length, 1);
    const tracked = myOrders.data.items[0];
    assert.equal(tracked.id, orderId);
    assert.equal(tracked.orderStatus, 'shipped');
    assert.equal(tracked.fulfillments.length, 1);
    assert.equal(tracked.fulfillments[0].trackingNumber, 'SCP-99887766');
    assert.equal(tracked.fulfillments[0].courierName, 'SiCepat Express');
    assert.equal(tracked.fulfillments[0].warehouseName, 'Central Hub Jakarta');
    assert.ok(tracked.statusHistory.length >= 2);

    const myOrderSingle = await apiJson(`/api/orders/mine/${orderId}`, { cookie: buyerCookie });
    assert.equal(myOrderSingle.status, 200);
    assert.equal(myOrderSingle.data.order.id, orderId);
    assert.equal(myOrderSingle.data.order.fulfillments[0].trackingNumber, 'SCP-99887766');

    // Buyer Two must NOT see Buyer One's order
    const otherOrders = await apiJson('/api/orders/mine', { cookie: otherCookie });
    assert.equal(otherOrders.status, 200);
    assert.equal(otherOrders.data.items.length, 0);

    const otherSingle = await apiJson(`/api/orders/mine/${orderId}`, { cookie: otherCookie });
    assert.equal(otherSingle.status, 404);

    // 5. Public & verified POST /api/orders/track tests
    const guestOrderCreate = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        items: [{ productId, variantId: null, quantity: 1 }],
        warehouseId,
        deliveryMode: 'delivery',
        guestShipping: {
          recipientName: 'Sari Tamu',
          phoneWhatsapp: '+62 815-9988-7766',
          email: 'sari.tamu@dgoinks.test',
          streetLine: 'Jl. Melati No. 5',
          city: 'Surabaya',
          province: 'Jawa Timur',
        },
        paymentMethod: 'qris_manual',
      },
    });
    assert.equal(guestOrderCreate.status, 201, JSON.stringify(guestOrderCreate.data));
    const guestOrderNo = guestOrderCreate.data.order.orderNumber;

    // Wrong contact must fail with 404
    const wrongTrack = await apiJson('/api/orders/track', {
      method: 'POST',
      body: { orderNumber: guestOrderNo, contact: '089999999999' },
    });
    assert.equal(wrongTrack.status, 404);

    // Unknown order must fail with 404
    const unknownTrack = await apiJson('/api/orders/track', {
      method: 'POST',
      body: { orderNumber: 'DGO-99999999-XXXXXX', contact: '081599887766' },
    });
    assert.equal(unknownTrack.status, 404);

    // Normalized phone lookup succeeds (0815... matches +62815...)
    const guestByPhone = await apiJson('/api/orders/track', {
      method: 'POST',
      body: { orderNumber: guestOrderNo.toLowerCase(), contact: '081599887766' },
    });
    assert.equal(guestByPhone.status, 200, JSON.stringify(guestByPhone.data));
    assert.equal(guestByPhone.data.order.orderNumber, guestOrderNo);
    assert.equal(guestByPhone.data.order.items.length, 1);

    // Email lookup also succeeds
    const guestByEmail = await apiJson('/api/orders/track', {
      method: 'POST',
      body: { orderNumber: guestOrderNo, contact: 'SARI.TAMU@dgoinks.test' },
    });
    assert.equal(guestByEmail.status, 200);
    assert.equal(guestByEmail.data.order.orderNumber, guestOrderNo);

    // Authenticated Buyer One can look up their own order by orderNumber cleanly
    const memberSelfTrack = await apiJson('/api/orders/track', {
      method: 'POST',
      cookie: buyerCookie,
      body: { orderNumber: tracked.orderNumber, contact: '' },
    });
    assert.equal(memberSelfTrack.status, 200);
    assert.equal(memberSelfTrack.data.order.id, orderId);
    assert.equal(memberSelfTrack.data.order.fulfillments[0].trackingNumber, 'SCP-99887766');

    // Buyer Two cannot look up Buyer One's order without valid contact even when authenticated
    const otherBlockedTrack = await apiJson('/api/orders/track', {
      method: 'POST',
      cookie: otherCookie,
      body: { orderNumber: tracked.orderNumber, contact: 'wrong@dgoinks.test' },
    });
    assert.equal(otherBlockedTrack.status, 404);
  });
});

