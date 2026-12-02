import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  inventoryBalances,
  partnerApprovalHistory,
  productCategories,
  products,
  resellerPackageOrders,
  webhookEvents,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-reseller-packages-${process.pid}-${Date.now()}.db`);
const TEST_WEBHOOK_SECRET = 'test_dgoinks_pkg_webhook_secret_2026';

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;
let originalWebhookSecret: string | undefined;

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

  return {
    status: res.status,
    data,
    cookie: extractCookieHeader(res),
  };
}

function signWebhookPayload(payload: unknown, secret = TEST_WEBHOOK_SECRET): string {
  return crypto
    .createHmac('sha256', secret)
    .update(JSON.stringify(payload ?? {}))
    .digest('hex');
}

describe('DGOINKS Reseller Registration, Package Management & Hybrid Lifecycle Integration Tests', () => {
  let superAdminCookie = '';
  let customerCookie = '';
  let customerMemberId = '';
  let customer2Cookie = '';
  let customer2MemberId = '';

  let sku1Id = 'prod-pkg-sku-1';
  let sku2Id = 'prod-pkg-sku-2';
  let starterPkgId = '';
  let starterOrderId = '';
  let starterPaymentId = '';
  let starterPaymentRef = '';
  let starterAppId = '';

  let growthPkgId = '';
  let growthOrderId = '';
  let growthPaymentId = '';

  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.PAYMENT_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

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

    // Bootstrap Super Admin
    const adminRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin DGOINKS',
        email: 'superadmin@dgoinks.id',
        phoneWhatsapp: '+628110000099',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    superAdminCookie = adminRes.cookie;
    assert.ok(superAdminCookie);

    // Seed 2 physical products and load stock into Central Warehouse (wh-main-central)
    const db = getDb()!;
    await db
      .insert(productCategories)
      .values({ id: 'cat-pkg-test', slug: 'paket-herbal-test', name: 'Produk Fisik DGOINKS', isActive: true })
      .onConflictDoNothing();

    await db.insert(products).values([
      {
        id: sku1Id,
        categoryId: 'cat-pkg-test',
        slug: 'sabun-herbal-daun',
        sku: 'DGO-HERB-01',
        name: 'Sabun Herbal Daun Alami',
        priceAmount: 45000,
        currency: 'IDR',
        status: 'active',
        isFeatured: true,
      },
      {
        id: sku2Id,
        categoryId: 'cat-pkg-test',
        slug: 'minyak-atsiri-sehat',
        sku: 'DGO-HERB-02',
        name: 'Minyak Atsiri Nusantara',
        priceAmount: 65000,
        currency: 'IDR',
        status: 'active',
        isFeatured: false,
      },
    ]);

    for (const [pid, base, rPrice, rec, minS, maxS] of [
      [sku1Id, 20000, 28000, 45000, 38000, 55000],
      [sku2Id, 30000, 40000, 65000, 55000, 75000],
    ] as const) {
      const pr = await apiJson('/api/operations/reseller-pricing', {
        method: 'PUT',
        cookie: superAdminCookie,
        body: {
          productId: pid,
          companyBasePrice: base,
          resellerSpecialPrice: rPrice,
          recommendedRetailPrice: rec,
          minSellingPrice: minS,
          maxSellingPrice: maxS,
          isActive: true,
        },
      });
      assert.equal(pr.status, 200);

      const adj = await apiJson('/api/operations/inventory/adjustments', {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          warehouseId: 'wh-main-central',
          productId: pid,
          movementType: 'adjustment_increase',
          quantity: 40,
          reason: 'Stok awal untuk pengujian modul paket reseller',
        },
      });
      assert.equal(adj.status, 200);
    }
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      if (server) server.close(() => resolve());
      else resolve();
    });
    resetDbClientCache();

    if (originalDbUrl !== undefined) process.env.TURSO_DATABASE_URL = originalDbUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (originalDbToken !== undefined) process.env.TURSO_AUTH_TOKEN = originalDbToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (originalWebhookSecret !== undefined) process.env.PAYMENT_WEBHOOK_SECRET = originalWebhookSecret;
    else delete process.env.PAYMENT_WEBHOOK_SECRET;

    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // ignore
    }
  });

  test('1. Seeded unpriced draft packages stay hidden from public catalog and cannot be purchased', async () => {
    const publicList = await apiJson('/api/reseller-packages');
    assert.equal(publicList.status, 200);
    assert.equal(publicList.data.items.length, 0);

    const adminList = await apiJson('/api/enterprise/reseller-packages', { cookie: superAdminCookie });
    assert.equal(adminList.status, 200);
    assert.ok(adminList.data.packages.length >= 3); // Reseller Starter, Growth, Premium templates
    const starterTemplate = adminList.data.packages.find((p: any) => p.name === 'Reseller Starter');
    assert.ok(starterTemplate);
    assert.equal(starterTemplate.purchasable, false);
    starterPkgId = starterTemplate.id;
    const growthTemplate = adminList.data.packages.find((p: any) => p.name === 'Reseller Growth');
    assert.ok(growthTemplate);
    growthPkgId = growthTemplate.id;

    // Register customer 1 (ID00002 sequentially after ID00001 admin)
    authRateLimiters.register.reset();
    const regCust = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Dewi Pelanggan Satu',
        email: 'dewi.cust@example.com',
        phoneWhatsapp: '081211112222',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        preferredCity: 'Yogyakarta',
        acceptTerms: true,
      },
    });
    assert.equal(regCust.status, 201);
    customerCookie = regCust.cookie;
    customerMemberId = regCust.data.user.memberId;
    assert.match(customerMemberId, /^ID\d{5}$/);

    // Customer cannot access /api/reseller/* yet
    const denied = await apiJson('/api/reseller/dashboard', { cookie: customerCookie });
    assert.equal(denied.status, 403);

    // Purchasing an unconfigured inactive package returns 400
    const buyDraft = await apiJson('/api/reseller/register-application', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        packageId: starterPkgId,
        applicantName: 'Dewi Pelanggan Satu',
        companyOrStoreName: 'Toko Dewi',
        phoneWhatsapp: '081211112222',
        cityProvince: 'DI Yogyakarta',
        streetAddress: 'Jl. Kaliurang KM 5',
        businessSummary: 'Menjual produk herbal fisik DGOINKS kepada pelanggan lokal.',
        acceptedTerms: true,
      },
    });
    assert.equal(buyDraft.status, 400);
  });

  test('2. Admin Package CRUD validates positive HPP, floor pricing, SKU stock, and rejects banned income claims', async () => {
    // 2a. Banned claim rejected
    const bannedRes = await apiJson('/api/enterprise/reseller-packages', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Paket Pasti Untung Kilat',
        description: 'Dijamin balik modal dijamin dalam sebulan.',
        sourceWarehouseId: 'wh-main-central',
        isActive: true,
        isPublished: true,
        hppTotalAmount: 100000,
        shippingCostAmount: 15000,
        packagePriceAmount: 150000,
        items: [{ productId: sku1Id, quantity: 2 }],
      },
    });
    assert.equal(bannedRes.status, 400);
    assert.match(bannedRes.data.message, /klaim penghasilan terlarang/i);

    // 2b. Missing HPP or price below HPP + non-HPP floor rejected
    const belowFloorRes = await apiJson(`/api/enterprise/reseller-packages/${starterPkgId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        isActive: true,
        isPublished: true,
        sourceWarehouseId: 'wh-main-central',
        hppTotalAmount: 190000,
        packagingCostAmount: 5000,
        preparationCostAmount: 5000,
        paymentFeeAmount: 4000,
        shippingCostAmount: 16000,
        reserveCostAmount: 5000,
        packagePriceAmount: 200000, // floor = 225,000!
        items: [
          { productId: sku1Id, quantity: 4, unitHppSnapshot: 20000 },
          { productId: sku2Id, quantity: 3, unitHppSnapshot: 30000 },
        ],
      },
    });
    assert.equal(belowFloorRes.status, 400);

    // 2c. Insufficient warehouse stock rejected when activating
    const overStockRes = await apiJson(`/api/enterprise/reseller-packages/${starterPkgId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        isActive: true,
        isPublished: true,
        sourceWarehouseId: 'wh-main-central',
        hppTotalAmount: 170000,
        shippingCostAmount: 15000,
        packagePriceAmount: 250000,
        items: [{ productId: sku1Id, quantity: 999 }], // warehouse has 40
      },
    });
    assert.equal(overStockRes.status, 400);

    // 2d. Valid configuration succeeds and publishes Reseller Starter & Reseller Growth
    const validStarter = await apiJson(`/api/enterprise/reseller-packages/${starterPkgId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        name: 'Reseller Starter',
        description: 'Paket awal kemitraan reseller dengan produk fisik DGOINKS siap jual.',
        sourceWarehouseId: 'wh-main-central',
        isActive: true,
        isPublished: true,
        isMandatory: true,
        maxPurchasesPerUser: 2,
        validityDays: 365,
        hppTotalAmount: 170000, // 4*20k + 3*30k
        packagingCostAmount: 5000,
        preparationCostAmount: 5000,
        paymentFeeAmount: 4000,
        shippingCostAmount: 16000,
        reserveCostAmount: 5000,
        packagePriceAmount: 250000, // base floor = 205000, margin = 45000
        benefitsText: 'Hak akses workspace reseller hybrid dan pelatihan produk.',
        termsText: 'Stok dikirim setelah pembayaran PAID dan persetujuan admin.',
        items: [
          { productId: sku1Id, quantity: 4, unitHppSnapshot: 20000 },
          { productId: sku2Id, quantity: 3, unitHppSnapshot: 30000 },
        ],
      },
    });
    assert.equal(validStarter.status, 200);

    const validGrowth = await apiJson(`/api/enterprise/reseller-packages/${growthPkgId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        name: 'Reseller Growth',
        description: 'Paket stok menengah untuk pengembangan outlet.',
        sourceWarehouseId: 'wh-main-central',
        isActive: true,
        isPublished: true,
        isMandatory: true,
        maxPurchasesPerUser: 1,
        hppTotalAmount: 100000,
        packagingCostAmount: 5000,
        preparationCostAmount: 0,
        paymentFeeAmount: 2500,
        shippingCostAmount: 12500,
        reserveCostAmount: 0,
        packagePriceAmount: 140000,
        items: [{ productId: sku1Id, quantity: 5, unitHppSnapshot: 20000 }],
      },
    });
    assert.equal(validGrowth.status, 200);

    const publicAfter = await apiJson('/api/reseller-packages');
    assert.equal(publicAfter.status, 200);
    assert.equal(publicAfter.data.items.length, 2);
    const starterPub = publicAfter.data.items.find((p: any) => p.id === starterPkgId);
    assert.equal(starterPub.breakdown.productValueAmount, 170000);
    assert.equal(starterPub.breakdown.shippingCostSeparatelyAmount, 16000);
    assert.equal(starterPub.breakdown.otherTransactionFeesAmount, 4000);
    assert.equal(starterPub.breakdown.packageFeeAmount, 60000); // 250000 - 170000 - 16000 - 4000
    assert.equal(starterPub.breakdown.totalCheckoutAmount, 250000);
  });

  test('3. Customer submits single-account reseller registration: reserves SKU stock, preserves memberId, isolates itemized breakdown', async () => {
    const db = getDb()!;
    const beforeBal = await db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.warehouseId, 'wh-main-central'));
    const sku1Before = beforeBal.find((b) => b.productId === sku1Id)!;
    assert.equal(sku1Before.quantityAvailable, 40);
    assert.equal(sku1Before.quantityReserved, 0);

    const regRes = await apiJson('/api/reseller/register-application', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        packageId: starterPkgId,
        applicantName: 'Dewi Pelanggan Satu',
        companyOrStoreName: 'Gerai Herbal Dewi',
        phoneWhatsapp: '081211112222',
        cityProvince: 'Sleman, DI Yogyakarta',
        district: 'Depok',
        streetAddress: 'Jl. Kaliurang KM 7 No. 18',
        postalCode: '55281',
        businessSummary: 'Penjualan produk herbal fisik DGOINKS secara langsung di outlet dan dropship.',
        paymentMethod: 'bank_transfer',
        acceptedTerms: true,
        idempotencyKey: 'idem-dewi-starter-01',
      },
    });
    assert.equal(regRes.status, 201);
    starterAppId = regRes.data.applicationId;
    starterOrderId = regRes.data.order.id;
    starterPaymentId = regRes.data.payment.id;
    starterPaymentRef = regRes.data.payment.paymentReference;
    assert.equal(regRes.data.order.memberIdSnapshot, customerMemberId);
    assert.equal(regRes.data.order.paymentStatus, 'UNPAID');
    assert.equal(regRes.data.order.packageFeeSnapshot, 60000);
    assert.equal(regRes.data.order.productValueSnapshot, 170000);
    assert.equal(regRes.data.order.shippingCostSnapshot, 16000);
    assert.equal(regRes.data.order.otherFeesSnapshot, 4000);
    assert.equal(regRes.data.order.totalAmountSnapshot, 250000);

    // Warehouse stock reserved cleanly (available 40->36 for sku1, reserved 4)
    const afterBal = await db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.warehouseId, 'wh-main-central'));
    const sku1After = afterBal.find((b) => b.productId === sku1Id)!;
    const sku2After = afterBal.find((b) => b.productId === sku2Id)!;
    assert.equal(sku1After.quantityAvailable, 36);
    assert.equal(sku1After.quantityReserved, 4);
    assert.equal(sku2After.quantityAvailable, 37);
    assert.equal(sku2After.quantityReserved, 3);

    // Duplicate registration attempt on same account returns 409 while pending
    const dupRes = await apiJson('/api/reseller/register-application', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        packageId: growthPkgId,
        applicantName: 'Dewi Pelanggan Satu',
        companyOrStoreName: 'Gerai Herbal Dewi',
        phoneWhatsapp: '081211112222',
        cityProvince: 'Sleman, DI Yogyakarta',
        streetAddress: 'Jl. Kaliurang KM 7 No. 18',
        businessSummary: 'Mencoba mendaftar ganda dari akun yang sama.',
        acceptedTerms: true,
      },
    });
    assert.equal(dupRes.status, 409);
  });

  test('4. Admin package price update preserves historical order snapshots; FAILED/EXPIRED releases stock reservations', async () => {
    // 4a. Customer 2 buys Growth package, then admin marks payment FAILED -> stock returns!
    authRateLimiters.register.reset();
    const regCust2 = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Rama Pelanggan Dua',
        email: 'rama.cust2@example.com',
        phoneWhatsapp: '081399998888',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regCust2.status, 201);
    customer2Cookie = regCust2.cookie;
    customer2MemberId = regCust2.data.user.memberId;

    const regGrowth = await apiJson('/api/reseller/register-application', {
      method: 'POST',
      cookie: customer2Cookie,
      body: {
        packageId: growthPkgId,
        applicantName: 'Rama Pelanggan Dua',
        companyOrStoreName: 'Kios Rama',
        phoneWhatsapp: '081399998888',
        cityProvince: 'Semarang',
        streetAddress: 'Jl. Pandanaran No. 5',
        businessSummary: 'Distribusi ritel produk fisik area Semarang Tengah.',
        acceptedTerms: true,
      },
    });
    assert.equal(regGrowth.status, 201);
    growthOrderId = regGrowth.data.order.id;
    growthPaymentId = regGrowth.data.payment.id;

    const db = getDb()!;
    const balDuringReserve = await db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.warehouseId, 'wh-main-central'));
    const sku1During = balDuringReserve.find((b) => b.productId === sku1Id)!;
    assert.equal(sku1During.quantityAvailable, 31); // 36 - 5 = 31
    assert.equal(sku1During.quantityReserved, 9); // 4 + 5 = 9

    // Mark payment FAILED -> releases 5 units back to available!
    const failRes = await apiJson(`/api/enterprise/reseller-package-payments/${growthPaymentId}/verify`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'FAILED', notes: 'Transfer dibatalkan.' },
    });
    assert.equal(failRes.status, 200);

    const balAfterRelease = await db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.warehouseId, 'wh-main-central'));
    const sku1Restored = balAfterRelease.find((b) => b.productId === sku1Id)!;
    assert.equal(sku1Restored.quantityAvailable, 36);
    assert.equal(sku1Restored.quantityReserved, 4);

    // 4b. Update Starter price from 250k to 290k -> Dewi's historical order snapshot stays 250k!
    const priceEditRes = await apiJson(`/api/enterprise/reseller-packages/${starterPkgId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { packagePriceAmount: 290000 },
    });
    assert.equal(priceEditRes.status, 200);

    const histRows = await db
      .select()
      .from(resellerPackageOrders)
      .where(eq(resellerPackageOrders.id, starterOrderId))
      .limit(1);
    assert.equal(histRows[0].totalAmountSnapshot, 250000);
    assert.equal(histRows[0].packageFeeSnapshot, 60000);
  });

  test('5. Admin approval blocked before PAID; webhook rejects unsigned requests (401), verifies valid HMAC PAID idempotently, and never auto-activates reseller role', async () => {
    // 5a. Customer initiates payment & submits proof (remains PENDING, never PAID)
    const initPay = await apiJson(`/api/reseller-packages/orders/${starterOrderId}/initiate-payment`, {
      method: 'POST',
      cookie: customerCookie,
      body: { paymentMethod: 'bank_transfer' },
    });
    assert.equal(initPay.status, 200);
    assert.equal(initPay.data.payment.status, 'PENDING');

    const proofRes = await apiJson(`/api/reseller-packages/orders/${starterOrderId}/payment-proof`, {
      method: 'POST',
      cookie: customerCookie,
      body: { proofReference: 'BCA-TRF-888111' },
    });
    assert.equal(proofRes.status, 200);

    // 5b. Admin approval MUST FAIL (400) while payment is still PENDING
    const prematureApprove = await apiJson(`/api/admin/applications/${starterAppId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved' },
    });
    assert.equal(prematureApprove.status, 400);
    assert.match(prematureApprove.data.message, /PAID/i);

    // 5c. Unsigned / invalid HMAC webhook -> 401 + rejected_signature audit row
    const badWebhookPayload = {
      eventId: 'evt-bad-01',
      paymentReference: starterPaymentRef,
      status: 'PAID',
      amountPaid: 250000,
    };
    const badWebhook = await apiJson('/api/payments/reseller-package/webhook', {
      method: 'POST',
      headers: { 'x-payment-signature': 'deadbeef0000' },
      body: badWebhookPayload,
    });
    assert.equal(badWebhook.status, 401);

    const db = getDb()!;
    const rejectedLog = await db
      .select()
      .from(webhookEvents)
      .where(eq(webhookEvents.externalEventId, 'evt-bad-01'));
    assert.equal(rejectedLog.length, 1);
    assert.equal(rejectedLog[0].processingStatus, 'rejected_signature');

    // 5d. Valid HMAC webhook marks PAID, commits reservation, moves application to under_review, DOES NOT auto-grant reseller role
    const goodPayload = {
      eventId: 'evt-paid-dewi-01',
      paymentReference: starterPaymentRef,
      status: 'PAID',
      amountPaid: 250000,
    };
    const sig = signWebhookPayload(goodPayload);
    const goodWebhook = await apiJson('/api/payments/reseller-package/webhook', {
      method: 'POST',
      headers: { 'x-payment-signature': sig },
      body: goodPayload,
    });
    assert.equal(goodWebhook.status, 200);
    assert.equal(goodWebhook.data.ok, true);

    // Idempotent replay of exact same webhook event
    const replayWebhook = await apiJson('/api/payments/reseller-package/webhook', {
      method: 'POST',
      headers: { 'x-payment-signature': sig },
      body: goodPayload,
    });
    assert.equal(replayWebhook.status, 200);
    assert.equal(replayWebhook.data.idempotentReplay, true);

    // Customer STILL does not have reseller access before Admin approval!
    const stillCust = await apiJson('/api/auth/me', { cookie: customerCookie });
    assert.equal(stillCust.data.user.roleCode, 'customer_member');
    const stillDenied = await apiJson('/api/reseller/dashboard', { cookie: customerCookie });
    assert.equal(stillDenied.status, 403);

    // Reserved stock is now committed (sku1 quantityReserved -> 0)
    const balCommitted = await db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.warehouseId, 'wh-main-central'));
    assert.equal(balCommitted.find((b) => b.productId === sku1Id)!.quantityReserved, 0);
  });

  test('6. Admin approves reseller -> SAME account & memberId becomes active Reseller; package Own Stock credits ONLY on dispatch + confirm-receipt', async () => {
    // 6a. Admin approves application
    const approveRes = await apiJson(`/api/admin/applications/${starterAppId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Pembayaran PAID dan data outlet valid.' },
    });
    assert.equal(approveRes.status, 200);

    // Verify SAME user account & memberId gained reseller role
    const meRes = await apiJson('/api/auth/me', { cookie: customerCookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.memberId, customerMemberId);
    assert.equal(meRes.data.user.roleCode, 'reseller');
    assert.equal(meRes.data.user.partnerProfile.verificationStatus, 'approved');
    assert.equal(meRes.data.user.partnerProfile.packageNameSnapshot, 'Reseller Starter');

    // 6b. Before Dispatch & Confirm Receipt, Own Stock MUST be 0!
    const invBefore = await apiJson('/api/reseller/inventory', { cookie: customerCookie });
    assert.equal(invBefore.status, 200);
    assert.equal(invBefore.data.items.length, 0);

    const earlyConfirm = await apiJson(`/api/reseller/my-package/${starterOrderId}/confirm-receipt`, {
      method: 'POST',
      cookie: customerCookie,
    });
    assert.equal(earlyConfirm.status, 400);

    // 6c. Admin dispatches package -> Reseller confirms receipt -> Own Stock credited atomically & idempotently
    const dispatchRes = await apiJson(`/api/enterprise/reseller-package-orders/${starterOrderId}/dispatch`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { courierName: 'JNE Reguler', trackingNumber: 'JNE-PKG-99001' },
    });
    assert.equal(dispatchRes.status, 200);

    const confirmRes = await apiJson(`/api/reseller/my-package/${starterOrderId}/confirm-receipt`, {
      method: 'POST',
      cookie: customerCookie,
    });
    assert.equal(confirmRes.status, 200);

    // Replay confirmation is idempotent (no double-credit!)
    const confirmReplay = await apiJson(`/api/reseller/my-package/${starterOrderId}/confirm-receipt`, {
      method: 'POST',
      cookie: customerCookie,
    });
    assert.equal(confirmReplay.status, 200);
    assert.equal(confirmReplay.data.idempotentReplay, true);

    const invAfter = await apiJson('/api/reseller/inventory', { cookie: customerCookie });
    assert.equal(invAfter.status, 200);
    assert.equal(invAfter.data.items.find((i: any) => i.productId === sku1Id).quantityAvailable, 4);
    assert.equal(invAfter.data.items.find((i: any) => i.productId === sku2Id).quantityAvailable, 3);
  });

  test('7. Multi-filter Reseller directory, Dashboard 8 KPIs + Sales Report, and Suspend/Terminate lifecycle revocation preserving memberId', async () => {
    // 7a. Reseller creates a sale from Own Stock so Sales Report & Dashboard aggregate real figures
    const custCreate = await apiJson('/api/reseller/customers', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        fullName: 'Pembeli Pertama Dewi',
        phoneWhatsapp: '085612345678',
        streetLine: 'Jl. Magelang No. 20',
        city: 'Sleman',
        province: 'DI Yogyakarta',
      },
    });
    assert.equal(custCreate.status, 201);

    const saleRes = await apiJson('/api/reseller/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        resellerCustomerId: custCreate.data.item.id,
        items: [
          {
            productId: sku1Id,
            quantity: 2,
            fulfillmentSourceType: 'reseller_own_stock',
            actualSellingPrice: 45000,
          },
        ],
      },
    });
    assert.equal(saleRes.status, 201);

    const dashRes = await apiJson('/api/reseller/dashboard', { cookie: customerCookie });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.data.metrics.totalSalesAmount, 90000);
    assert.equal(dashRes.data.metrics.ownStockSalesAmount, 90000);
    assert.equal(dashRes.data.metrics.ownStockUnitsAvailable, 5); // 2 + 3
    assert.equal(dashRes.data.packageOverview.packageName, 'Reseller Starter');
    assert.equal(dashRes.data.packageOverview.packagePaymentStatus, 'PAID');

    const reportOwn = await apiJson('/api/reseller/sales-report?mode=own_stock', {
      cookie: customerCookie,
    });
    assert.equal(reportOwn.status, 200);
    assert.equal(reportOwn.data.summary.ordersCount, 1);
    assert.equal(reportOwn.data.summary.ownStockRevenue, 90000);

    // 7b. Multi-filter Reseller directory
    const filteredDir = await apiJson(
      `/api/enterprise/resellers?memberId=${encodeURIComponent(customerMemberId)}&paymentStatus=PAID&packageName=Starter`,
      { cookie: superAdminCookie }
    );
    assert.equal(filteredDir.status, 200);
    assert.equal(filteredDir.data.items.length, 1);
    assert.equal(filteredDir.data.items[0].memberId, customerMemberId);
    const resellerPartnerId = filteredDir.data.items[0].id;

    // 7c. Suspend reseller -> reseller workspace blocked (403), memberId preserved, history logged
    const suspendRes = await apiJson(`/api/enterprise/partners/${resellerPartnerId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { verificationStatus: 'suspended', reason: 'Audit kepatuhan stok triwulan.' },
    });
    assert.equal(suspendRes.status, 200);

    const blockedWhileSuspended = await apiJson('/api/reseller/dashboard', { cookie: customerCookie });
    assert.equal(blockedWhileSuspended.status, 403);

    // Terminate reseller -> role returns to customer_member, memberId untouched, audit history recorded
    const terminateRes = await apiJson(`/api/enterprise/partners/${resellerPartnerId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { verificationStatus: 'terminated', reason: 'Pengakhiran kemitraan resmi.' },
    });
    assert.equal(terminateRes.status, 200);

    const meAfterTerminate = await apiJson('/api/auth/me', { cookie: customerCookie });
    assert.equal(meAfterTerminate.data.user.memberId, customerMemberId);
    assert.equal(meAfterTerminate.data.user.roleCode, 'customer_member');
    assert.equal(meAfterTerminate.data.user.partnerProfile.verificationStatus, 'terminated');

    const db = getDb()!;
    const histRows = await db
      .select()
      .from(partnerApprovalHistory)
      .where(eq(partnerApprovalHistory.applicationId, starterAppId));
    const statuses = histRows.map((h) => h.toStatus);
    assert.ok(statuses.includes('approved'));
    assert.ok(statuses.includes('suspended'));
    assert.ok(statuses.includes('terminated'));
  });
});
