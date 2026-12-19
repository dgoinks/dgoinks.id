import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { and, eq } from 'drizzle-orm';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  inventoryBalances,
  inventoryMovements,
  orderItems,
  orders,
  partnerProfiles,
  payments,
  productCategories,
  productPrices,
  products,
  warehouses,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-hub-int-${process.pid}-${Date.now()}.db`);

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

describe('DGOINKS Hub Full Lifecycle, Warehouse, Dropship, Pickup, POS & Security Integration Tests', () => {
  let superAdminCookie = '';
  let hubACookie = '';
  let hubAMemberId = '';
  let hubAPartnerId = '';
  let hubAWarehouseId = '';
  let hubBPartnerId = '';
  let hubBCookie = '';
  let resellerCookie = '';
  let resellerMemberId = '';
  let customerCookie = '';
  let customerMemberId = '';
  let prodAId = '';
  let prodBId = '';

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

    // 1. Bootstrap Super Admin
    const adminRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Pusat',
        email: 'superadmin.hubtest@dgoinks.id',
        phoneWhatsapp: '+628110000099',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    superAdminCookie = adminRes.cookie;

    // 2. Seed physical products, 3-tier pricing & Central Warehouse stock
    const db = getDb()!;
    await db
      .insert(productCategories)
      .values({
        id: 'cat-hub-herbal',
        slug: 'herbal-hub-test',
        name: 'Ekstrak Herbal Alami',
        description: 'Produk fisik DGOINKS.',
        sortOrder: 1,
      })
      .onConflictDoNothing();

    prodAId = 'prod-hub-alpha';
    prodBId = 'prod-hub-beta';
    await db
      .insert(products)
      .values([
        {
          id: prodAId,
          slug: 'dgoinks-jahe-merah-hub',
          sku: 'DGO-JM-HUB',
          name: 'DGOINKS Jahe Merah Murni 250g',
          categoryId: 'cat-hub-herbal',
          packagingInfo: 'Pouch 250g',
          priceAmount: 55000,
          currency: 'IDR',
          unitLabel: 'pouch',
          shortDescription: 'Jahe merah alami.',
          description: 'Jahe merah alami pilihan PT AINK JAYA SEJAHTERA.',
          intendedUse: 'Seduh 1 sendok.',
          imageUrl: 'https://example.com/jahe.jpg',
          status: 'active',
        },
        {
          id: prodBId,
          slug: 'dgoinks-madu-hutan-hub',
          sku: 'DGO-MH-HUB',
          name: 'DGOINKS Madu Hutan 300ml',
          categoryId: 'cat-hub-herbal',
          packagingInfo: 'Botol Kaca 300ml',
          priceAmount: 85000,
          currency: 'IDR',
          unitLabel: 'botol',
          shortDescription: 'Madu hutan alami.',
          description: 'Madu hutan murni Nusantara.',
          intendedUse: '1 sendok pagi hari.',
          imageUrl: 'https://example.com/madu.jpg',
          status: 'active',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(productPrices)
      .values([
        { id: 'pp-a-ret', productId: prodAId, priceType: 'retail', amount: 55000, currency: 'IDR', isActive: true },
        { id: 'pp-a-mem', productId: prodAId, priceType: 'member', amount: 50000, currency: 'IDR', isActive: true },
        { id: 'pp-a-rsl', productId: prodAId, priceType: 'reseller', amount: 42000, currency: 'IDR', isActive: true },
        { id: 'pp-a-hub', productId: prodAId, priceType: 'hub', amount: 36000, currency: 'IDR', isActive: true },
        { id: 'pp-b-ret', productId: prodBId, priceType: 'retail', amount: 85000, currency: 'IDR', isActive: true },
        { id: 'pp-b-mem', productId: prodBId, priceType: 'member', amount: 78000, currency: 'IDR', isActive: true },
        { id: 'pp-b-rsl', productId: prodBId, priceType: 'reseller', amount: 65000, currency: 'IDR', isActive: true },
        { id: 'pp-b-hub', productId: prodBId, priceType: 'hub', amount: 55000, currency: 'IDR', isActive: true },
      ])
      .onConflictDoNothing();

    // Legacy 3-tier stock-reseller pricing mutation is deprecated (410 Gone under Zero-Stock Affiliate model)
    const legacyPricing = await apiJson('/api/operations/reseller-pricing', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: {
        productId: prodAId,
        companyBasePrice: 30000,
        resellerSpecialPrice: 42000,
        recommendedRetailPrice: 55000,
        minSellingPrice: 48000,
        maxSellingPrice: 62000,
        isActive: true,
      },
    });
    assert.equal(legacyPricing.status, 410);

    // Seed Central Warehouse stock
    for (const pid of [prodAId, prodBId]) {
      const adj = await apiJson('/api/operations/inventory/adjustments', {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          productId: pid,
          warehouseId: 'wh-main-central',
          quantity: 300,
          movementType: 'adjustment_increase',
          reason: 'Stok awal gudang pusat untuk distribusi Hub',
        },
      });
      assert.equal(adj.status, 200);
    }

    // 3. Register Customer, Reseller, Hub A, and Hub B accounts
    authRateLimiters.register.reset();
    const custReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Siti Pelanggan',
        email: 'siti.customer@example.com',
        phoneWhatsapp: '+6281211112222',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(custReg.status, 201);
    customerCookie = custReg.cookie;
    customerMemberId = custReg.data.user.memberId;

    const rslReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Budi Reseller',
        email: 'budi.reseller@example.com',
        phoneWhatsapp: '+6281233334444',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(rslReg.status, 201);
    resellerCookie = rslReg.cookie;
    resellerMemberId = rslReg.data.user.memberId;

    const rslApp = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: resellerCookie,
      body: {
        applicantName: 'Budi Reseller',
        companyOrStoreName: 'Toko Herbal Budi',
        email: 'budi.reseller@example.com',
        phoneWhatsapp: '+6281233334444',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Cicendo',
        partnershipTier: 'reseller',
        businessSummary: 'Penjualan retail dan online produk kesehatan DGOINKS.',
        acceptTerms: true,
        businessDetails: { salesChannel: 'Toko & Marketplace', targetArea: 'Bandung' },
      },
    });
    assert.equal(rslApp.status, 201);
    const rslApprove = await apiJson(`/api/admin/applications/${rslApp.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Reseller disetujui' },
    });
    assert.equal(rslApprove.status, 200);

    const hubAReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Hendra Pengelola Hub A',
        email: 'hendra.huba@example.com',
        phoneWhatsapp: '+6281355556666',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(hubAReg.status, 201);
    hubACookie = hubAReg.cookie;
    hubAMemberId = hubAReg.data.user.memberId;

    authRateLimiters.register.reset();
    const hubBReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Rina Pengelola Hub B',
        email: 'rina.hubb@example.com',
        phoneWhatsapp: '+6281377778888',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(hubBReg.status, 201);
    hubBCookie = hubBReg.cookie;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    resetDbClientCache();
    if (originalDbUrl === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = originalDbUrl;
    if (originalDbToken === undefined) delete process.env.TURSO_AUTH_TOKEN;
    else process.env.TURSO_AUTH_TOKEN = originalDbToken;

    for (const suffix of ['', '-wal', '-shm']) {
      try {
        fs.unlinkSync(`${TEMP_DB_PATH}${suffix}`);
      } catch {
        // ignore cleanup misses
      }
    }
  });

  test('1. Single-Account Hub Registration -> Revision -> Resubmit -> Approved (blocked before Active) -> Setup -> Active', async () => {
    // Non-hub user blocked from active Hub endpoints
    const nonHubDash = await apiJson('/api/hub/dashboard', { cookie: customerCookie });
    assert.equal(nonHubDash.status, 403);

    // Apply via /api/hub/apply
    const applyRes = await apiJson('/api/hub/apply', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        ownerName: 'Hendra Pengelola Hub A',
        hubName: 'DGOINKS Hub Bandung Selatan',
        streetAddress: 'Jl. Buah Batu No. 88',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Lengkong',
        postalCode: '40265',
        operationalPhone: '+6281355556666',
        email: 'hendra.huba@example.com',
        operatingHours: 'Senin - Sabtu 08:30 - 17:00 WIB',
        serviceArea: 'Bandung Selatan & Bojongsoang',
        storageCapacityNote: 'Mini warehouse 35m2 dengan rak palet bersih',
        documentReferences: ['KTP Hendra', 'Foto Ruko Buah Batu'],
        businessSummary: 'Siap menjadi Hub distribusi resmi, Pickup Point, dan pemenuhan Dropship Bandung Selatan.',
        acceptTerms: true,
      },
    });
    assert.equal(applyRes.status, 201);
    assert.equal(applyRes.data.operationalStatus, 'APPLICATION_SUBMITTED');

    // Admin requests revision -> Hub resubmits with same single Member ID
    const revRes = await apiJson(`/api/admin/applications/${applyRes.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'revision_required', reviewNotes: 'Mohon tambahkan detail NIB.' },
    });
    assert.equal(revRes.status, 200);

    const statusDuringRev = await apiJson('/api/hub/me/status', { cookie: hubACookie });
    assert.equal(statusDuringRev.data.operationalStatus, 'REVISION_REQUIRED');

    const resubmitRes = await apiJson('/api/hub/apply', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        ownerName: 'Hendra Pengelola Hub A',
        hubName: 'DGOINKS Hub Bandung Selatan',
        streetAddress: 'Jl. Buah Batu No. 88',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Lengkong',
        postalCode: '40265',
        operationalPhone: '+6281355556666',
        email: 'hendra.huba@example.com',
        operatingHours: 'Senin - Sabtu 08:30 - 17:00 WIB',
        serviceArea: 'Bandung Selatan & Bojongsoang',
        storageCapacityNote: 'Mini warehouse 35m2 ber-AC',
        documentReferences: ['KTP Hendra', 'NIB 123456789', 'Foto Ruko'],
        businessSummary: 'Revisi dokumen NIB selesai dan lokasi siap inspeksi operasional.',
        acceptTerms: true,
      },
    });
    assert.equal(resubmitRes.status, 200);
    assert.equal(resubmitRes.data.operationalStatus, 'APPLICATION_SUBMITTED');

    // Admin approves application -> lifecycle is APPROVED (NOT ACTIVE yet!)
    const approveRes = await apiJson(`/api/admin/applications/${applyRes.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Disetujui untuk setup operasional Hub' },
    });
    assert.equal(approveRes.status, 200);

    const statusAfterApprove = await apiJson('/api/hub/me/status', { cookie: hubACookie });
    assert.equal(statusAfterApprove.data.operationalStatus, 'APPROVED');
    assert.equal(statusAfterApprove.data.canOperate, false);
    assert.equal(statusAfterApprove.data.user.memberId, hubAMemberId); // Single Member ID preserved!
    hubAPartnerId = statusAfterApprove.data.partnerProfile.id;

    // Dashboard & POS MUST be blocked while only APPROVED (waiting admin activation)
    const blockedBeforeActive = await apiJson('/api/hub/dashboard', { cookie: hubACookie });
    assert.equal(blockedBeforeActive.status, 403);
    assert.equal(blockedBeforeActive.data.code, 'HUB_NOT_ACTIVE');

    // Public pickup options MUST NOT show un-activated Hub A yet
    const pubBefore = await apiJson('/api/commerce/fulfillment-options');
    assert.equal(
      pubBefore.data.items.some((l: any) => l.partnerProfileId === hubAPartnerId),
      false
    );

    // Hub A saves operational setup (allowed during APPROVED)
    const setupRes = await apiJson('/api/hub/setup', {
      method: 'PUT',
      cookie: hubACookie,
      body: {
        streetAddress: 'Jl. Buah Batu No. 88A, Bandung',
        district: 'Lengkong',
        cityProvince: 'Bandung, Jawa Barat',
        postalCode: '40265',
        operationalPhone: '+6281355556666',
        serviceArea: 'Bandung Selatan, Dayeuhkolot, Bojongsoang',
        operatingHours: 'Senin - Sabtu 08:30 - 17:00 WIB',
        storageCapacityNote: 'Mini warehouse 35m2 + Meja Pickup Point',
        isPublicListed: true,
      },
    });
    assert.equal(setupRes.status, 200);

    // Admin officially activates Hub A -> ACTIVE
    const activateRes = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/activate`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Verifikasi lokasi dan kesiapan gudang lengkap' },
    });
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.data.operationalStatus, 'ACTIVE');

    const statusActive = await apiJson('/api/hub/me/status', { cookie: hubACookie });
    assert.equal(statusActive.data.operationalStatus, 'ACTIVE');
    assert.equal(statusActive.data.canOperate, true);
    hubAWarehouseId = statusActive.data.warehouse.id;
    assert.ok(hubAWarehouseId);

    const payProfileA = await apiJson('/api/hub/payment-profile', {
      method: 'PUT',
      cookie: hubACookie,
      body: {
        paymentBankName: 'BCA',
        paymentAccountNumber: '1122334455',
        paymentAccountHolder: 'DGOINKS Hub Bandung Selatan',
        paymentQrisMerchantId: 'ID-HUB-BDG-01',
        paymentQrisPayload: '00020101021126HUBBDG01',
        paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: false },
      },
    });
    assert.equal(payProfileA.status, 200, JSON.stringify(payProfileA.data));
    const verifyPayA = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/payment-profile/verify`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'VERIFIED', reason: 'Rekening Hub A terverifikasi sah' },
    });
    assert.equal(verifyPayA.status, 200, JSON.stringify(verifyPayA.data));

    // Register & activate Hub B for cross-Hub isolation tests
    const applyB = await apiJson('/api/hub/apply', {
      method: 'POST',
      cookie: hubBCookie,
      body: {
        ownerName: 'Rina Pengelola Hub B',
        hubName: 'DGOINKS Hub Surabaya Barat',
        streetAddress: 'Jl. HR Muhammad No. 45',
        cityProvince: 'Surabaya, Jawa Timur',
        district: 'Dukuh Pakis',
        operationalPhone: '+6281377778888',
        email: 'rina.hubb@example.com',
        operatingHours: 'Senin - Sabtu 09:00 - 17:00 WIB',
        storageCapacityNote: 'Gudang 25m2 bersih',
        documentReferences: ['KTP Rina', 'Foto Hub Surabaya'],
        businessSummary: 'Hub resmi wilayah Surabaya Barat dengan layanan Pickup & Dropship.',
        acceptTerms: true,
      },
    });
    assert.equal(applyB.status, 201);
    const appBApprove = await apiJson(`/api/admin/applications/${applyB.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved' },
    });
    assert.equal(appBApprove.status, 200);
    const stB = await apiJson('/api/hub/me/status', { cookie: hubBCookie });
    hubBPartnerId = stB.data.partnerProfile.id;
    const actB = await apiJson(`/api/enterprise/hubs/${hubBPartnerId}/activate`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Aktivasi Hub B Surabaya' },
    });
    assert.equal(actB.status, 200);
  });

  test('2. Hub Procurement -> Admin Dispatch -> Idempotent GRN (Good + Damaged Separation + Discrepancy Resolution)', async () => {
    // Hub A requests stock procurement from HQ Central Warehouse
    const poCreate = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        sourceType: 'hq',
        sourceWarehouseId: 'wh-main-central',
        paymentMethod: 'bank_transfer',
        paymentTerms: 'prepaid',
        items: [
          { productId: prodAId, quantity: 30 },
          { productId: prodBId, quantity: 20 },
        ],
      },
    });
    assert.equal(poCreate.status, 201);
    assert.equal(poCreate.data.totalAmount, 30 * 36000 + 20 * 55000);
    const poId = poCreate.data.id;

    // Cross-Hub check: Hub B cannot attach payment reference to Hub A PO
    const crossPay = await apiJson(`/api/hub/procurement/${poId}/payment-reference`, {
      method: 'PATCH',
      cookie: hubBCookie,
      body: { paymentReference: 'TRF-INVALID-CROSS' },
    });
    assert.equal(crossPay.status, 404);

    // Admin approves, verifies payment, and dispatches PO
    assert.equal(
      (await apiJson(`/api/enterprise/hub-procurement/${poId}/review`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'approve' },
      })).status,
      200
    );
    assert.equal(
      (await apiJson(`/api/enterprise/hub-procurement/${poId}/review`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'verify_payment' },
      })).status,
      200
    );
    const dispatchRes = await apiJson(`/api/enterprise/hub-procurement/${poId}/review`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'dispatch', courierName: 'Armada Internal', trackingNumber: 'INT-BDG-001' },
    });
    assert.equal(dispatchRes.status, 200);

    // Fetch PO details to get item IDs
    const poList = await apiJson('/api/hub/procurement', { cookie: hubACookie });
    const poObj = poList.data.items.find((p: any) => p.id === poId);
    assert.equal(poObj.status, 'SHIPPED');
    const itemA = poObj.items.find((i: any) => i.productId === prodAId);
    const itemB = poObj.items.find((i: any) => i.productId === prodBId);

    // Hub A records GRN with discrepancy: Item A (28 good + 1 damaged = 29 received of 30 expected), Item B (20 good + 0 damaged)
    const idempotencyKey = `grn-${poId}-1`;
    const grnPayload = {
      procurementOrderId: poId,
      idempotencyKey,
      notes: '1 pouch Jahe Merah kemasan robek saat pengiriman, 1 unit kurang.',
      items: [
        {
          procurementItemId: itemA.id,
          productId: prodAId,
          quantityReceivedGood: 28,
          quantityDamaged: 1,
        },
        {
          procurementItemId: itemB.id,
          productId: prodBId,
          quantityReceivedGood: 20,
          quantityDamaged: 0,
        },
      ],
    };

    const grnRes1 = await apiJson('/api/hub/goods-receipts', {
      method: 'POST',
      cookie: hubACookie,
      body: grnPayload,
    });
    assert.equal(grnRes1.status, 201);
    assert.equal(grnRes1.data.hasDiscrepancy, true);
    const grnId = grnRes1.data.id;

    // Idempotency replay MUST NOT double-credit Hub stock!
    const grnReplay = await apiJson('/api/hub/goods-receipts', {
      method: 'POST',
      cookie: hubACookie,
      body: grnPayload,
    });
    assert.equal(grnReplay.status, 200);
    assert.equal(grnReplay.data.idempotentReplay, true);

    // Verify Hub A inventory reflects EXACT good (28 / 20) & unsellable (1 / 0) quantities
    const invRes = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    assert.equal(invRes.status, 200);
    const balA = invRes.data.items.find((i: any) => i.productId === prodAId);
    const balB = invRes.data.items.find((i: any) => i.productId === prodBId);
    assert.equal(balA.quantityAvailable, 28);
    assert.equal(balA.quantityUnsellable, 1);
    assert.equal(balB.quantityAvailable, 20);

    // Admin resolves GRN discrepancy
    const adminGrns = await apiJson('/api/enterprise/hub-goods-receipts', { cookie: superAdminCookie });
    assert.ok(adminGrns.data.items.some((g: any) => g.id === grnId && g.hasDiscrepancy));
    const resGrn = await apiJson(`/api/enterprise/hub-goods-receipts/${grnId}/resolve-discrepancy`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { resolutionNotes: 'Klaim ekspedisi disetujui dan stok rusak dikarantina.' },
    });
    assert.equal(resGrn.status, 200);
  });

  test('3. Hub Delivery Fulfillment Lifecycle & Deprecation of Stock-Reseller Dropship', async () => {
    // Legacy stock-reseller endpoints MUST return 410 Gone under Zero-Stock Affiliate Reseller Policy
    const legacyCustRes = await apiJson('/api/reseller/customers', {
      method: 'POST',
      cookie: resellerCookie,
      body: { fullName: 'Legacy Cust', phoneWhatsapp: '+6281900001111' },
    });
    assert.equal(legacyCustRes.status, 410);

    const legacyOrdRes = await apiJson('/api/reseller/orders', {
      method: 'POST',
      cookie: resellerCookie,
      body: { items: [{ productId: prodAId, quantity: 1 }] },
    });
    assert.equal(legacyOrdRes.status, 410);

    // Enable delivery & verify Hub A payment profile so Hub Delivery checkout runs end-to-end
    await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { deliveryEnabled: true, deliveryTariffMode: 'flat', deliveryFlatFeeAmount: 12000 },
    });

    const delivOrd1 = await apiJson('/api/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Siti Pelanggan',
          phoneWhatsapp: '+6281211112222',
          streetLine: 'Jl. Pelajar Pejuang 45 No. 12',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        items: [{ productId: prodAId, quantity: 3 }],
      },
    });
    assert.equal(delivOrd1.status, 201, JSON.stringify(delivOrd1.data));
    const delivOrder1Id = delivOrd1.data.order.id;

    const delivOrd2 = await apiJson('/api/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Siti Pelanggan',
          phoneWhatsapp: '+6281211112222',
          streetLine: 'Jl. Pelajar Pejuang 45 No. 12',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        items: [{ productId: prodAId, quantity: 2 }],
      },
    });
    assert.equal(delivOrd2.status, 201, JSON.stringify(delivOrd2.data));
    const delivOrder2Id = delivOrd2.data.order.id;

    // Cross-Hub Isolation: Hub B cannot see or mutate Hub A orders
    const hubBList = await apiJson('/api/hub/orders', { cookie: hubBCookie });
    assert.equal(hubBList.data.items.some((o: any) => o.id === delivOrder1Id), false);
    const hubBMutate = await apiJson(`/api/hub/orders/${delivOrder1Id}/status`, {
      method: 'PATCH',
      cookie: hubBCookie,
      body: { status: 'processing' },
    });
    assert.equal(hubBMutate.status, 403);

    // Unpaid delivery order cannot ship yet -> verify payment then ship
    const db = getDb()!;
    await db
      .update(payments)
      .set({ paymentStatus: 'paid', paidAt: new Date().toISOString() })
      .where(eq(payments.orderId, delivOrder1Id));

    const shipRes = await apiJson(`/api/hub/orders/${delivOrder1Id}/status`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: { status: 'shipped', courierName: 'JNE', trackingNumber: 'JNE-HUB-9988' },
    });
    assert.equal(shipRes.status, 200, JSON.stringify(shipRes.data));

    // Cancel delivery order 2 -> reserved 2 units return to Hub A stock (28 - 3 = 25)
    const cancelOrd2 = await apiJson(`/api/hub/orders/${delivOrder2Id}/status`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: { status: 'cancelled', notes: 'Dibatalkan sebelum pembayaran selesai.' },
    });
    assert.equal(cancelOrd2.status, 200, JSON.stringify(cancelOrd2.data));

    const invAfterDeliv = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    const balAAfterDeliv = invAfterDeliv.data.items.find((i: any) => i.productId === prodAId);
    assert.equal(balAAfterDeliv.quantityAvailable, 25);
    assert.equal(balAAfterDeliv.quantityReserved, 0);
  });

  test('4. Public Pickup Point Checkout -> PKP Code & QR Generation -> Verify & Handover Complete', async () => {
    const pubOpts = await apiJson('/api/commerce/fulfillment-options');
    assert.equal(pubOpts.status, 200);
    const hubAOpt = pubOpts.data.items.find((l: any) => l.partnerProfileId === hubAPartnerId);
    assert.ok(hubAOpt);

    // Customer places Pickup order at Hub A
    const pickupOrderRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        recipientName: 'Siti Pelanggan',
        phoneWhatsapp: '+6281211112222',
        paymentMethod: 'bank_transfer',
        items: [{ productId: prodBId, quantity: 2 }],
      },
    });
    assert.equal(pickupOrderRes.status, 201);
    const pickupOrderId = pickupOrderRes.data.order.id;
    assert.ok(pickupOrderRes.data.order.pickupRecord.pickupCode.startsWith('PKP-'));
    const generatedCode = pickupOrderRes.data.order.pickupRecord.pickupCode;

    // Paid before Ready for Pickup
    const readyUnpaid = await apiJson(`/api/hub/pickups/${pickupOrderId}/ready`, {
      method: 'POST',
      cookie: hubACookie,
    });
    assert.equal(readyUnpaid.status, 400);

    const db = getDb()!;
    await db
      .update(payments)
      .set({ paymentStatus: 'paid', paidAt: new Date().toISOString() })
      .where(eq(payments.orderId, pickupOrderId));

    const readyPaid = await apiJson(`/api/hub/pickups/${pickupOrderId}/ready`, {
      method: 'POST',
      cookie: hubACookie,
    });
    assert.equal(readyPaid.status, 200);
    assert.ok(readyPaid.data.pickup.qrSvg.includes('<svg'));

    // Hub B cannot verify Hub A's pickup code
    const wrongHubVerify = await apiJson('/api/hub/pickups/verify-complete', {
      method: 'POST',
      cookie: hubBCookie,
      body: { pickupCode: generatedCode },
    });
    assert.equal(wrongHubVerify.status, 404);

    // Hub A completes handover with valid pickup code
    const completePickup = await apiJson('/api/hub/pickups/verify-complete', {
      method: 'POST',
      cookie: hubACookie,
      body: { pickupCode: generatedCode, recipientVerificationNote: 'KTP sesuai Siti Pelanggan' },
    });
    assert.equal(completePickup.status, 200);
    assert.equal(completePickup.data.orderId, pickupOrderId);
    assert.ok(completePickup.data.handedOverByUserId);

    const invAfterPickup = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    const balBAfterPickup = invAfterPickup.data.items.find((i: any) => i.productId === prodBId);
    assert.equal(balBAfterPickup.quantityAvailable, 18); // 20 - 2 = 18
    assert.equal(balBAfterPickup.quantityReserved, 0);
  });

  test('5. Hub POS: Member Lookup, Price Bounds Enforcement, Cash Policy Gate, Walk-in & Reseller POS Sale', async () => {
    // Member lookup works
    const lookupRes = await apiJson('/api/hub/pos/lookup-buyer', {
      method: 'POST',
      cookie: hubACookie,
      body: { memberId: resellerMemberId },
    });
    assert.equal(lookupRes.status, 200);
    assert.equal(lookupRes.data.buyer.suggestedBuyerType, 'reseller');

    // Unauthorized unitPrice override MUST be rejected
    const badPricePos = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Tamu Walk-in',
        paymentMethod: 'qris_manual',
        items: [{ productId: prodAId, quantity: 1, unitPrice: 15000 }],
      },
    });
    assert.equal(badPricePos.status, 400);

    // Cash payment rejected when cashPaymentEnabled is false (default)
    const cashBlocked = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Tamu Walk-in',
        paymentMethod: 'cash',
        cashAmountReceived: 100000,
        items: [{ productId: prodAId, quantity: 1 }],
      },
    });
    assert.equal(cashBlocked.status, 400);

    // Admin enables cashPaymentEnabled -> Cash POS succeeds and computes exact change
    const enableCash = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { cashPaymentEnabled: true },
    });
    assert.equal(enableCash.status, 200);

    const walkinPos = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Pak Ahmad Walk-In',
        paymentMethod: 'cash',
        cashAmountReceived: 100000,
        items: [{ productId: prodAId, quantity: 1 }],
      },
    });
    assert.equal(walkinPos.status, 201);
    assert.equal(walkinPos.data.transaction.totalAmount, 55000);
    assert.equal(walkinPos.data.transaction.changeAmount, 45000);

    // Registered Member POS sale (uses memberPrice 50000, QRIS starts pending verification and reserves 1 unit)
    const memberPos = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'registered_customer',
        fulfillmentKind: 'direct_sale',
        buyerMemberId: customerMemberId,
        buyerName: 'Siti Pelanggan',
        paymentMethod: 'qris_manual',
        items: [{ productId: prodAId, quantity: 1 }],
      },
    });
    assert.equal(memberPos.status, 201);
    assert.equal(memberPos.data.transaction.totalAmount, 50000);
    assert.equal(memberPos.data.requiresPaymentVerification, true);
    assert.equal(memberPos.data.transaction.canonicalPaymentStatus, 'MENUNGGU_PEMBAYARAN');

    const verifyMemberPos = await apiJson(
      `/api/hub/pos/transactions/${memberPos.data.transaction.id}/verify-payment`,
      {
        method: 'POST',
        cookie: hubACookie,
        body: { decision: 'verify', paymentReference: 'QRIS-TEST-001' },
      }
    );
    assert.equal(verifyMemberPos.status, 200);
    assert.equal(verifyMemberPos.data.canonicalPaymentStatus, 'BERHASIL');

    // Legacy reseller_stock_purchase MUST be blocked (410 Gone) under Zero-Stock Affiliate policy
    const blockedResellerStockPos = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'reseller',
        fulfillmentKind: 'reseller_stock_purchase',
        buyerMemberId: resellerMemberId,
        buyerName: 'Budi Reseller',
        paymentMethod: 'bank_transfer',
        items: [{ productId: prodAId, quantity: 2 }],
      },
    });
    assert.equal(blockedResellerStockPos.status, 410);

    // Direct 2-unit Guest POS sale at retail price 55000 = 110000 (bank_transfer -> verify)
    const walkinBulkPos = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Pelanggan Walk-In Grosir',
        paymentMethod: 'bank_transfer',
        items: [{ productId: prodAId, quantity: 2 }],
      },
    });
    assert.equal(walkinBulkPos.status, 201);
    assert.equal(walkinBulkPos.data.transaction.totalAmount, 110000);
    assert.equal(walkinBulkPos.data.requiresPaymentVerification, true);

    const verifyBulkPos = await apiJson(
      `/api/hub/pos/transactions/${walkinBulkPos.data.transaction.id}/verify-payment`,
      {
        method: 'POST',
        cookie: hubACookie,
        body: { decision: 'verify', paymentReference: 'TRF-TEST-002' },
      }
    );
    assert.equal(verifyBulkPos.status, 200);
    assert.equal(verifyBulkPos.data.canonicalPaymentStatus, 'BERHASIL');

    // Hub A stock A: 25 - 1 - 1 - 2 = 21
    const invAfterPos = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    assert.equal(invAfterPos.data.items.find((i: any) => i.productId === prodAId).quantityAvailable, 21);
  });

  test('6. Opname + Admin Correction Approval, Financial Reports, Permission/Flag/Suspend Gating & KPIs', async () => {
    // Stock Opname detects -1 missing unit (20 counted vs 21 system) -> pending_admin correction
    const opnameRes = await apiJson('/api/hub/stock-opnames', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        productId: prodAId,
        physicalCountedQty: 20,
        notes: 'Selisih 1 pouch saat opname mingguan',
        requestCorrection: true,
      },
    });
    assert.equal(opnameRes.status, 201);
    assert.equal(opnameRes.data.varianceQty, -1);
    assert.ok(opnameRes.data.correctionId);

    const approveCorr = await apiJson(
      `/api/enterprise/hub-corrections/${opnameRes.data.correctionId}/review`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { decision: 'approve', reviewNotes: 'Koreksi opname disetujui admin.' },
      }
    );
    assert.equal(approveCorr.status, 200);

    const invAfterCorr = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    assert.equal(invAfterCorr.data.items.find((i: any) => i.productId === prodAId).quantityAvailable, 20);

    // Record Operational Cost and verify strictly separated financial report
    const costRes = await apiJson('/api/hub/operational-costs', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        costCategory: 'packaging',
        description: 'Kardus & bubble wrap packing Hub',
        amount: 75000,
        incurredDate: new Date().toISOString().slice(0, 10),
      },
    });
    assert.equal(costRes.status, 201);

    const reportRes = await apiJson('/api/hub/reports', { cookie: hubACookie });
    assert.equal(reportRes.status, 200);
    assert.equal(reportRes.data.summary.operationalCostTotal, 75000);
    assert.equal(reportRes.data.summary.approvedCommissionTotal, 0);
    assert.equal(reportRes.data.summary.posSalesTotal, 215000); // 55000 + 50000 + 110000
    assert.equal(reportRes.data.summary.resellerStockSalesTotal, 0);
    assert.ok(reportRes.data.summary.salesTotal >= 215000);

    // Verify Dashboard 10 KPIs match real database values
    const dashRes = await apiJson('/api/hub/dashboard', { cookie: hubACookie });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.data.kpis.totalHubStock, 38); // 20 (prodA) + 18 (prodB)
    assert.equal(dashRes.data.kpis.posTransactionsCount, 3);
    assert.equal(dashRes.data.kpis.resellersServedCount, 0);

    // Admin disables POS menu permission & dropship service flag -> Hub A receives 403
    const cfgDisable = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        dropshipEnabled: false,
        permissions: { pos: false },
      },
    });
    assert.equal(cfgDisable.status, 200);

    const blockedPosMenu = await apiJson('/api/hub/pos/lookup-buyer', {
      method: 'POST',
      cookie: hubACookie,
      body: { memberId: customerMemberId },
    });
    assert.equal(blockedPosMenu.status, 403);
    assert.equal(blockedPosMenu.data.code, 'HUB_MENU_DISABLED');

    const blockedDropshipFlag = await apiJson('/api/hub/dropship-orders', { cookie: hubACookie });
    assert.equal(blockedDropshipFlag.status, 403);

    // Training Center disabled by default -> 403 on /api/hub/training
    const blockedTraining = await apiJson('/api/hub/training', { cookie: hubACookie });
    assert.equal(blockedTraining.status, 403);

    // Admin enables Training Center -> Hub A can list & create training event
    const enableTraining = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { trainingCenterEnabled: true },
    });
    assert.equal(enableTraining.status, 200);
    const trCreate = await apiJson('/api/hub/training/events', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        title: 'Pelatihan Produk Herbal Nusantara',
        topic: 'Edukasi bahan alami & standar serah terima pickup',
        scheduledStartAt: '2026-12-20T09:00:00',
      },
    });
    assert.equal(trCreate.status, 201);

    // Admin suspends Hub A -> all active Hub routes blocked (403)
    const suspendRes = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/suspend`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Audit stok berkala kuartalan' },
    });
    assert.equal(suspendRes.status, 200);

    const suspendedDash = await apiJson('/api/hub/dashboard', { cookie: hubACookie });
    assert.equal(suspendedDash.status, 403);

    // Public pickup locations hide suspended Hub A immediately
    const pubAfterSuspend = await apiJson('/api/commerce/fulfillment-options');
    assert.equal(
      pubAfterSuspend.data.items.some((l: any) => l.partnerProfileId === hubAPartnerId),
      false
    );
  });
});
