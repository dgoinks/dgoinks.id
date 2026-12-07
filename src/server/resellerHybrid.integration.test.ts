import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import { partnerProfiles, productCategories, products, warehouses } from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-reseller-hybrid-${process.pid}-${Date.now()}.db`);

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
  } = {}
): Promise<{ status: number; data: any; cookie: string }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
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

describe('DGOINKS Reseller Hybrid & Digital Removal Integration Tests', () => {
  let superAdminCookie = '';
  let reseller1Cookie = '';
  let reseller2Cookie = '';
  let reseller1MemberId = '';
  let hubPartnerCookie = '';
  let hubWarehouseId = '';

  let prodAId = '';
  let prodBId = '';
  let prodCId = '';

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

    // Bootstrap Super Admin on fresh test DB
    const loginRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin AINK',
        email: 'admin@dgoinks.id',
        phoneWhatsapp: '+628110000010',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(loginRes.status, 201);
    superAdminCookie = loginRes.cookie;
    assert.ok(superAdminCookie);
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

    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // ignore
    }
  });

  test('1. Digital product routes are completely removed while physical catalog & products remain active', async () => {
    const digiCatalog = await apiJson('/api/digital-store/catalog');
    assert.equal(digiCatalog.status, 404);

    const digiOrders = await apiJson('/api/digital-store/orders', {
      method: 'POST',
      body: {},
    });
    assert.equal(digiOrders.status, 404);

    const prodCatalog = await apiJson('/api/products');
    assert.equal(prodCatalog.status, 200);
    assert.ok(Array.isArray(prodCatalog.data.items));
  });

  test('2. Single-account partner lifecycle: CUSTOMER -> revision_required -> resubmit -> approved -> ACTIVE preserves memberId & rejected preserves customer', async () => {
    // Register Customer 1 (referred by ADMIN / ID00001 for Level-1 referral check)
    authRateLimiters.register.reset();
    const reg1 = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Siti Reseller Satu',
        email: 'siti.reseller1@example.com',
        phoneWhatsapp: '081234567890',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        preferredCity: 'Bandung',
        referralCode: 'ID00001',
        acceptTerms: true,
      },
    });
    assert.equal(reg1.status, 201);
    reseller1Cookie = reg1.cookie;
    reseller1MemberId = reg1.data.user.memberId;
    assert.ok(reseller1MemberId);

    // Unapproved customer gets 403 on reseller workspace
    const deniedDash = await apiJson('/api/reseller/dashboard', { cookie: reseller1Cookie });
    assert.equal(deniedDash.status, 403);

    // Submit partnership application
    const appRes = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: reseller1Cookie,
      body: {
        applicantName: 'Siti Reseller Satu',
        applicantMemberId: reseller1MemberId,
        companyOrStoreName: 'Toko Herbal Siti',
        email: 'siti.reseller1@example.com',
        phoneWhatsapp: '081234567890',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Antapani',
        partnershipTier: 'reseller',
        businessSummary: 'Menjual produk fisik DGOINKS secara online dan offline di Bandung.',
        acceptTerms: true,
        businessDetails: { salesChannel: 'Toko Offline & Marketplace' },
      },
    });
    assert.equal(appRes.status, 201);
    const appId = appRes.data.id;

    // Non-admin cannot approve
    const nonAdminApprove = await apiJson(`/api/admin/applications/${appId}`, {
      method: 'PATCH',
      cookie: reseller1Cookie,
      body: { reviewStatus: 'approved' },
    });
    assert.equal(nonAdminApprove.status, 403);

    // Admin requests revision
    const reqRev = await apiJson(`/api/admin/applications/${appId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        reviewStatus: 'revision_required',
        reviewNotes: 'Lengkapi rincian lokasi penyimpanan barang.',
      },
    });
    assert.equal(reqRev.status, 200);
    assert.equal(reqRev.data.reviewStatus, 'revision_required');

    // Customer revises and resubmits
    const resubmit = await apiJson(`/api/partners/applications/${appId}/resubmit`, {
      method: 'PATCH',
      cookie: reseller1Cookie,
      body: {
        companyOrStoreName: 'Toko Herbal Siti Sejahtera',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Antapani',
        phoneWhatsapp: '081234567890',
        businessSummary: 'Sudah memiliki rak stok khusus produk DGOINKS di ruko Antapani Bandung.',
      },
    });
    assert.equal(resubmit.status, 200);
    assert.equal(resubmit.data.reviewStatus, 'under_review');

    // Admin approves -> same account becomes active Reseller & keeps identical memberId!
    const approve = await apiJson(`/api/admin/applications/${appId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Disetujui aktif.' },
    });
    assert.equal(approve.status, 200);

    const meRes = await apiJson('/api/auth/me', { cookie: reseller1Cookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.memberId, reseller1MemberId);
    assert.equal(meRes.data.user.partnerProfile.partnerTier, 'reseller');
    assert.equal(meRes.data.user.partnerProfile.verificationStatus, 'approved');

    // Register Customer 3 and reject application -> customer account remains active!
    authRateLimiters.register.reset();
    const regRejected = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Budi Ditolak',
        email: 'budi.rejected@example.com',
        phoneWhatsapp: '081299988877',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regRejected.status, 201);
    const rejApp = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: regRejected.cookie,
      body: {
        applicantName: 'Budi Ditolak',
        companyOrStoreName: 'Toko Sementara',
        email: 'budi.rejected@example.com',
        phoneWhatsapp: '081299988877',
        cityProvince: 'Jakarta',
        district: 'Tebet',
        partnershipTier: 'reseller',
        businessSummary: 'Pengajuan kemitraan yang akan ditolak untuk verifikasi akun tetap aktif.',
        acceptTerms: true,
        businessDetails: { salesChannel: 'Online' },
      },
    });
    const rejDecision = await apiJson(`/api/admin/applications/${rejApp.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'rejected', reviewNotes: 'Kuota area penuh' },
    });
    assert.equal(rejDecision.status, 200);
    const rejMe = await apiJson('/api/auth/me', { cookie: regRejected.cookie });
    assert.equal(rejMe.status, 200);
    assert.equal(rejMe.data.user.accountStatus, 'active');
    assert.equal(rejMe.data.user.roleCode, 'customer_member');
  });

  test('3. 3-tier pricing, Hub + Central stock setup, Own-Stock PO (credit ONLY on confirm-receipt), Hybrid single-cart, oversell protection, cancel release, immutable snapshots & cross-reseller isolation', async () => {
    const db = getDb()!;

    // Create 3 physical products and stock them across Central Warehouse and a verified DGOINKS Hub
    const catId = 'cat-test-physical';
    await db
      .insert(productCategories)
      .values({ id: catId, slug: 'herbal-test', name: 'Herbal Alami', isActive: true })
      .onConflictDoNothing();

    prodAId = 'prod-hybrid-a';
    prodBId = 'prod-hybrid-b';
    prodCId = 'prod-hybrid-c';

    await db.insert(products).values([
      {
        id: prodAId,
        categoryId: catId,
        slug: 'madu-hutan-a',
        sku: 'SKU-A',
        name: 'Madu Hutan A',
        priceAmount: 50000,
        currency: 'IDR',
        status: 'active',
        isFeatured: true,
      },
      {
        id: prodBId,
        categoryId: catId,
        slug: 'jahe-merah-b',
        sku: 'SKU-B',
        name: 'Jahe Merah B',
        priceAmount: 40000,
        currency: 'IDR',
        status: 'active',
        isFeatured: false,
      },
      {
        id: prodCId,
        categoryId: catId,
        slug: 'kunyit-putih-c',
        sku: 'SKU-C',
        name: 'Kunyit Putih C',
        priceAmount: 35000,
        currency: 'IDR',
        status: 'active',
        isFeatured: false,
      },
    ]);

    // Configure admin 3-tier reseller pricing for all 3 products
    for (const [pid, base, rPrice, rec, minS, maxS] of [
      [prodAId, 25000, 32000, 48000, 42000, 58000],
      [prodBId, 20000, 26000, 38000, 34000, 45000],
      [prodCId, 18000, 23000, 34000, 30000, 40000],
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
    }

    // Create & approve a DGOINKS Hub + second Reseller
    authRateLimiters.register.reset();
    const regHub = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Pengelola Hub Bandung',
        email: 'hub.bandung@example.com',
        phoneWhatsapp: '081300000001',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    hubPartnerCookie = regHub.cookie;
    const hubApp = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: hubPartnerCookie,
      body: {
        applicantName: 'Pengelola Hub Bandung',
        companyOrStoreName: 'DGOINKS Hub Bandung',
        email: 'hub.bandung@example.com',
        phoneWhatsapp: '081300000001',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        partnershipTier: 'dgoinks_hub',
        businessSummary: 'Gudang hub resmi area Bandung Raya dengan fasilitas penyimpanan.',
        acceptTerms: true,
        businessDetails: {
          storageCapacityDesc: 'Rak palet 40m2',
          operatingSchedule: 'Senin-Sabtu 09:00-17:00',
        },
      },
    });
    assert.equal(hubApp.status, 201);
    const hubApprove = await apiJson(`/api/admin/applications/${hubApp.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved' },
    });
    assert.equal(hubApprove.status, 200);

    const hubPartnerRow = await db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.businessName, 'DGOINKS Hub Bandung'))
      .limit(1);
    const hubActivate = await apiJson(
      `/api/enterprise/hubs/${hubPartnerRow[0].id}/activate`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { reason: 'Aktivasi Hub Bandung untuk operasional resmi' },
      }
    );
    assert.equal(hubActivate.status, 200);
    hubWarehouseId = 'wh-hub-bandung-test';
    await db.insert(warehouses).values({
      id: hubWarehouseId,
      code: 'WH-HUB-BDG',
      name: 'Gudang DGOINKS Hub Bandung',
      warehouseType: 'dgoinks_hub',
      partnerProfileId: hubPartnerRow[0].id,
      address: 'Jl. Dago No. 12, Coblong',
      cityProvince: 'Bandung, Jawa Barat',
      status: 'active',
    }).onConflictDoNothing();

    // Stock Central Warehouse & Hub Warehouse via Operations adjustment
    for (const [whId, pid, qty] of [
      ['wh-main-central', prodAId, 20],
      ['wh-main-central', prodCId, 15],
      [hubWarehouseId, prodBId, 12],
    ] as const) {
      const adj = await apiJson('/api/operations/inventory/adjustments', {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          warehouseId: whId,
          productId: pid,
          movementType: 'adjustment_increase',
          quantity: qty,
          reason: 'Initial stock load for hybrid reseller tests',
        },
      });
      assert.equal(adj.status, 200);
    }

    // Create Own-Stock PO by Reseller 1 for 5 units of Product A from wh-main-central
    const createPo = await apiJson('/api/reseller/stock-orders', {
      method: 'POST',
      cookie: reseller1Cookie,
      body: {
        sourceWarehouseId: 'wh-main-central',
        items: [{ productId: prodAId, quantity: 5 }],
      },
    });
    assert.equal(createPo.status, 201);
    const poId = createPo.data.id;

    // Reseller Own Stock MUST STILL BE 0 available before receipt confirmation!
    const invBeforeReceipt = await apiJson('/api/reseller/inventory', { cookie: reseller1Cookie });
    assert.equal(invBeforeReceipt.status, 200);
    const prodAInvBefore = invBeforeReceipt.data.items.find((i: any) => i.productId === prodAId);
    assert.equal(prodAInvBefore.quantityAvailable, 0);
    assert.equal(prodAInvBefore.quantityIncoming, 5);

    // Submit payment reference -> Admin verifies -> Admin dispatches -> Confirm receipt blocked BEFORE dispatch
    const premConfirm = await apiJson(`/api/reseller/stock-orders/${poId}/confirm-receipt`, {
      method: 'POST',
      cookie: reseller1Cookie,
    });
    assert.equal(premConfirm.status, 400);

    const payRefRes = await apiJson(`/api/reseller/stock-orders/${poId}/payment-reference`, {
      method: 'PATCH',
      cookie: reseller1Cookie,
      body: { paymentReference: 'TRF-BCA-001' },
    });
    assert.equal(payRefRes.status, 200);

    const verifyPo = await apiJson(`/api/operations/reseller-stock-orders/${poId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'paid_verified' },
    });
    assert.equal(verifyPo.status, 200);

    const dispatchPo = await apiJson(`/api/operations/reseller-stock-orders/${poId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'dispatched', courierName: 'JNE', trackingNumber: 'JNE-RESI-777' },
    });
    assert.equal(dispatchPo.status, 200);

    // Confirm receipt -> NOW Own Stock becomes 5 available!
    const confirmReceipt = await apiJson(`/api/reseller/stock-orders/${poId}/confirm-receipt`, {
      method: 'POST',
      cookie: reseller1Cookie,
    });
    assert.equal(confirmReceipt.status, 200);

    const invAfterReceipt = await apiJson('/api/reseller/inventory', { cookie: reseller1Cookie });
    const prodAInvAfter = invAfterReceipt.data.items.find((i: any) => i.productId === prodAId);
    assert.equal(prodAInvAfter.quantityAvailable, 5);
    assert.equal(prodAInvAfter.quantityIncoming, 0);

    // Add a reseller customer
    const custRes = await apiJson('/api/reseller/customers', {
      method: 'POST',
      cookie: reseller1Cookie,
      body: {
        fullName: 'Pelanggan Andalan',
        phoneWhatsapp: '081111222333',
        streetLine: 'Jl. Merdeka No. 10',
        city: 'Bandung',
        province: 'Jawa Barat',
      },
    });
    assert.equal(custRes.status, 201);
    const customerId = custRes.data.item.id;

    // Server rejects selling price outside [minSellingPrice, maxSellingPrice]
    const lowPriceOrder = await apiJson('/api/reseller/orders', {
      method: 'POST',
      cookie: reseller1Cookie,
      body: {
        resellerCustomerId: customerId,
        items: [
          {
            productId: prodAId,
            quantity: 1,
            fulfillmentSourceType: 'reseller_own_stock',
            actualSellingPrice: 30000, // below 42000 min
          },
        ],
      },
    });
    assert.equal(lowPriceOrder.status, 400);

    const highPriceOrder = await apiJson('/api/reseller/orders', {
      method: 'POST',
      cookie: reseller1Cookie,
      body: {
        resellerCustomerId: customerId,
        items: [
          {
            productId: prodAId,
            quantity: 1,
            fulfillmentSourceType: 'reseller_own_stock',
            actualSellingPrice: 99000, // above 58000 max
          },
        ],
      },
    });
    assert.equal(highPriceOrder.status, 400);

    // Hybrid Single Cart Order:
    // Item A -> reseller_own_stock (qty 2 @ 50000)
    // Item B -> dropship_hub (qty 3 @ 40000) WITH source change requiring confirmation!
    // Item C -> dropship_central (qty 2 @ 35000)
    const hybridPayload = {
      resellerCustomerId: customerId,
      items: [
        {
          productId: prodAId,
          quantity: 2,
          fulfillmentSourceType: 'reseller_own_stock',
          actualSellingPrice: 50000,
          shippingFeeForSource: 0,
        },
        {
          productId: prodBId,
          quantity: 3,
          fulfillmentSourceType: 'dropship_hub',
          warehouseId: hubWarehouseId,
          actualSellingPrice: 40000,
          shippingFeeForSource: 12000,
          etaLabel: '1–2 Hari Kerja (Hub)',
          previousSourceType: 'reseller_own_stock',
          previousWarehouseId: invAfterReceipt.data.warehouse.id,
          previousUnitSellingPrice: 40000,
          previousShippingFee: 0,
          previousEtaLabel: 'Langsung',
        },
        {
          productId: prodCId,
          quantity: 2,
          fulfillmentSourceType: 'dropship_central',
          warehouseId: 'wh-main-central',
          actualSellingPrice: 35000,
          shippingFeeForSource: 18000,
        },
      ],
    };

    // Without confirmSourceChanges -> returns 409 asking confirmation
    const unconfirmedOrder = await apiJson('/api/reseller/orders', {
      method: 'POST',
      cookie: reseller1Cookie,
      body: hybridPayload,
    });
    assert.equal(unconfirmedOrder.status, 409);
    assert.equal(unconfirmedOrder.data.evaluation.requiresSourceChangeConfirmation, true);

    // With confirmSourceChanges: true -> succeeds with 201!
    const confirmedOrder = await apiJson('/api/reseller/orders', {
      method: 'POST',
      cookie: reseller1Cookie,
      body: { ...hybridPayload, confirmSourceChanges: true },
    });
    assert.equal(confirmedOrder.status, 201);
    assert.equal(confirmedOrder.data.fulfillmentMode, 'hybrid');
    const hybridOrderId = confirmedOrder.data.id;

    // Verify each warehouse deducted ONLY its own item & Dropship did NOT touch reseller stock!
    const invPostHybrid = await apiJson('/api/reseller/inventory', { cookie: reseller1Cookie });
    const aAfter = invPostHybrid.data.items.find((i: any) => i.productId === prodAId);
    const bAtReseller = invPostHybrid.data.items.find((i: any) => i.productId === prodBId);
    assert.equal(aAfter.quantityAvailable, 3); // 5 - 2 = 3
    assert.equal(aAfter.quantityReserved, 2);
    assert.equal(bAtReseller, undefined); // Dropship B never entered reseller warehouse!

    // Oversell prevention: requesting 4 of Item A from Own Stock when only 3 remain -> rejected
    const oversell = await apiJson('/api/reseller/orders', {
      method: 'POST',
      cookie: reseller1Cookie,
      body: {
        resellerCustomerId: customerId,
        items: [
          {
            productId: prodAId,
            quantity: 4,
            fulfillmentSourceType: 'reseller_own_stock',
            actualSellingPrice: 50000,
          },
        ],
      },
    });
    assert.equal(oversell.status, 400);

    // Admin updates pricing rules -> historical order snapshots remain untouched!
    await apiJson('/api/operations/reseller-pricing', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: {
        productId: prodAId,
        companyBasePrice: 30000,
        resellerSpecialPrice: 39000,
        recommendedRetailPrice: 55000,
        minSellingPrice: 52000,
        maxSellingPrice: 70000,
        isActive: true,
      },
    });

    const detailRes = await apiJson(`/api/reseller/orders/${hybridOrderId}`, {
      cookie: reseller1Cookie,
    });
    assert.equal(detailRes.status, 200);
    const itemA = detailRes.data.order.items.find((i: any) => i.productId === prodAId);
    assert.equal(itemA.resellerPriceSnapshot, 32000);
    assert.equal(itemA.actualSellingPriceSnapshot, 50000);
    assert.equal(itemA.estimatedGrossProfit, (50000 - 32000) * 2);

    // Cross-reseller isolation: create Reseller 2 & verify 403 on Reseller 1 order & customer
    authRateLimiters.register.reset();
    const reg2 = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Reseller Dua',
        email: 'reseller2@example.com',
        phoneWhatsapp: '081444555666',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    reseller2Cookie = reg2.cookie;
    const app2 = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: reseller2Cookie,
      body: {
        applicantName: 'Reseller Dua',
        companyOrStoreName: 'Toko Dua',
        email: 'reseller2@example.com',
        phoneWhatsapp: '081444555666',
        cityProvince: 'Surabaya',
        district: 'Gubeng',
        partnershipTier: 'reseller',
        businessSummary: 'Menjual produk DGOINKS di area Surabaya Timur.',
        acceptTerms: true,
        businessDetails: { salesChannel: 'Offline' },
      },
    });
    await apiJson(`/api/admin/applications/${app2.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved' },
    });

    const crossOrder = await apiJson(`/api/reseller/orders/${hybridOrderId}`, {
      cookie: reseller2Cookie,
    });
    assert.equal(crossOrder.status, 403);

    const crossCust = await apiJson(`/api/reseller/customers/${customerId}`, {
      method: 'PATCH',
      cookie: reseller2Cookie,
      body: { fullName: 'Hacked' },
    });
    assert.equal(crossCust.status, 403);

    // Dashboard & Finance return real SQL aggregates and reflect official 5% commission policy
    const dashRes = await apiJson('/api/reseller/dashboard', { cookie: reseller1Cookie });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.data.commissionPolicyActive, true);
    assert.equal(dashRes.data.metrics.ownStockSalesAmount, 100000);
    assert.equal(dashRes.data.metrics.dropshipSalesAmount, 190000);

    const finRes = await apiJson('/api/reseller/finance', { cookie: reseller1Cookie });
    assert.equal(finRes.status, 200);
    assert.equal(finRes.data.commissionPolicy.enabled, true);
    assert.ok(
      finRes.data.commissionPolicy.activePolicies.some(
        (p: any) => p.code === 'OFFICIAL_AFFILIATE_5PCT'
      )
    );

    // Services Level-1 referral check
    const srvRes = await apiJson('/api/reseller/services', { cookie: reseller1Cookie });
    assert.equal(srvRes.status, 200);
    assert.equal(srvRes.data.referral.levelLimit, 1);
    assert.equal(srvRes.data.referral.mlmProhibited, true);

    // Cancel hybrid order -> releases reservations across ALL 3 warehouses back to available!
    const cancelRes = await apiJson(`/api/reseller/orders/${hybridOrderId}/cancel`, {
      method: 'POST',
      cookie: reseller1Cookie,
    });
    assert.equal(cancelRes.status, 200);

    const invAfterCancel = await apiJson('/api/reseller/inventory', { cookie: reseller1Cookie });
    const aRestored = invAfterCancel.data.items.find((i: any) => i.productId === prodAId);
    assert.equal(aRestored.quantityAvailable, 5);
    assert.equal(aRestored.quantityReserved, 0);
  });
});
