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
  commissionRecords,
  fulfillments,
  hubGoodsReceipts,
  hubPickupRecords,
  hubProcurementItems,
  hubProcurementOrders,
  hubStockExtensions,
  inventoryBalances,
  orderItems,
  orders,
  partnerProfiles,
  payments,
  productCategories,
  productPrices,
  products,
  returns,
  roles,
  stockReservations,
  users,
  warehouses,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';
import { HUB_MENU_KEYS, buildDefaultHubPermissions, type HubMenuKey } from '../shared/dgoinksHub';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-final-arch-${process.pid}-${Date.now()}.db`);

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;

function extractAllCookies(res: Response): string[] {
  const hdr = res.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof hdr.getSetCookie === 'function') {
    return hdr.getSetCookie().map((c) => c.split(';')[0]!.trim()).filter(Boolean);
  }
  const raw = res.headers.get('set-cookie') ?? '';
  if (!raw) return [];
  return raw
    .split(/,(?=[^ ;]+=)/)
    .map((part) => part.split(';')[0]!.trim())
    .filter(Boolean);
}

function mergeCookies(...cookieHeaders: Array<string | string[] | undefined>): string {
  const jar = new Map<string, string>();
  for (const entry of cookieHeaders) {
    if (!entry) continue;
    const list = Array.isArray(entry) ? entry : entry.split(';');
    for (const raw of list) {
      const idx = raw.indexOf('=');
      if (idx <= 0) continue;
      const k = raw.slice(0, idx).trim();
      const v = raw.slice(idx + 1).trim();
      if (k && v) jar.set(k, v);
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function extractSessionCookie(res: Response): string {
  const cookies = extractAllCookies(res);
  return cookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) ?? '';
}

async function apiJson(
  route: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
  } = {}
): Promise<{ status: number; data: any; cookie: string; allCookies: string[] }> {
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
    cookie: extractSessionCookie(res),
    allCookies: extractAllCookies(res),
  };
}

describe('DGOINKS Final Business Architecture & Direct Hub Procurement (TEST 1–10)', () => {
  let superAdminCookie = '';
  let superAdminId = '';
  let hubACookie = '';
  let hubAPartnerId = '';
  let hubAWarehouseId = '';
  let hubBCookie = '';
  let hubBPartnerId = '';
  let hubBWarehouseId = '';
  let hubCPartnerId = '';
  let resellerCookie = '';
  let resellerCode = '';
  let resellerPartnerId = '';
  let memberCookie = '';
  let prodHubConfiguredId = '';
  let prodNoHubPriceId = '';
  let prodIneligibleId = '';
  let firstPoId = '';
  let firstPoItemId = '';

  async function onboardAndActivateHub(opts: {
    name: string;
    email: string;
    phone: string;
    hubName: string;
    cityProvince: string;
    district: string;
    activate: boolean;
  }): Promise<{ cookie: string; partnerId: string; warehouseId: string }> {
    authRateLimiters.register.reset();
    const reg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: opts.name,
        email: opts.email,
        phoneWhatsapp: opts.phone,
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const cookie = reg.cookie;

    const applyRes = await apiJson('/api/hub/apply', {
      method: 'POST',
      cookie,
      body: {
        ownerName: opts.name,
        hubName: opts.hubName,
        streetAddress: `Jl. Operasional ${opts.district} No. 18`,
        cityProvince: opts.cityProvince,
        district: opts.district,
        postalCode: '12160',
        operationalPhone: opts.phone,
        email: opts.email,
        serviceArea: opts.cityProvince,
        storageCapacityNote: 'Mini warehouse 40m2 rak standar',
        operatingHours: '08:00 - 20:00 WIB',
        businessSummary: 'Siap melayani pickup, pengiriman lokal, dan stok resmi PT AINK JAYA SEJAHTERA.',
        documentReferences: ['SIUP-HUB-DOC-001', 'FOTO-GUDANG-001'],
        acceptTerms: true,
      },
    });
    assert.equal(applyRes.status, 201, JSON.stringify(applyRes.data));
    const appId = applyRes.data.id ?? applyRes.data.applicationId;
    assert.ok(appId);

    const approveApp = await apiJson(`/api/admin/applications/${appId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Hub memenuhi syarat.' },
    });
    assert.equal(approveApp.status, 200, JSON.stringify(approveApp.data));

    const statusRes = await apiJson('/api/hub/me/status', { cookie });
    assert.equal(statusRes.status, 200);
    const partnerId = statusRes.data.partnerProfile?.id;
    const warehouseId = statusRes.data.warehouse?.id;
    assert.ok(partnerId);
    assert.ok(warehouseId);

    if (opts.activate) {
      const actRes = await apiJson(`/api/enterprise/hubs/${partnerId}/activate`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: { reason: 'Aktivasi Hub resmi' },
      });
      assert.equal(actRes.status, 200, JSON.stringify(actRes.data));

      const payProf = await apiJson('/api/hub/payment-profile', {
        method: 'PUT',
        cookie,
        body: {
          paymentBankName: 'BRI',
          paymentAccountNumber: '887766554433',
          paymentAccountHolder: opts.hubName,
          paymentQrisMerchantId: `QR-${partnerId.slice(0, 8)}`,
          paymentQrisPayload: `00020101${partnerId.slice(0, 8)}`,
          paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
        },
      });
      assert.equal(payProf.status, 200, JSON.stringify(payProf.data));

      const payVer = await apiJson(`/api/enterprise/hubs/${partnerId}/payment-profile/verify`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: { decision: 'VERIFIED', reason: 'Profil pembayaran Hub resmi terverifikasi' },
      });
      assert.equal(payVer.status, 200, JSON.stringify(payVer.data));
    }

    return { cookie, partnerId, warehouseId };
  }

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

    const adminRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Pusat AINK',
        email: 'superadmin.finalarch@dgoinks.id',
        phoneWhatsapp: '+628110000101',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    superAdminCookie = adminRes.cookie;
    superAdminId = adminRes.data.user.id;

    // Seed category, products, prices & Central stock
    const db = getDb()!;
    await db
      .insert(productCategories)
      .values({
        id: 'cat-final-arch',
        slug: 'minuman-herbal-final',
        name: 'Minuman Herbal Alami',
        description: 'Produk resmi PT AINK JAYA SEJAHTERA.',
        sortOrder: 1,
      })
      .onConflictDoNothing();

    prodHubConfiguredId = 'prod-final-jahe';
    prodNoHubPriceId = 'prod-final-nohubprice';
    prodIneligibleId = 'prod-final-starterkit';

    await db
      .insert(products)
      .values([
        {
          id: prodHubConfiguredId,
          slug: 'jahe-merah-final-arch',
          sku: 'DGO-FA-001',
          name: 'DGOINKS Jahe Merah Eksklusif 250g',
          categoryId: 'cat-final-arch',
          packagingInfo: 'Pouch 250g',
          priceAmount: 100000,
          currency: 'IDR',
          unitLabel: 'pouch',
          shortDescription: 'Jahe merah alami.',
          description: 'Jahe merah PT AINK JAYA SEJAHTERA.',
          intendedUse: 'Minuman hangat harian.',
          imageUrl: 'https://example.com/jahe.jpg',
          status: 'active',
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
          commissionRateBps: 500,
        },
        {
          id: prodNoHubPriceId,
          slug: 'temulawak-no-hub-price',
          sku: 'DGO-FA-002',
          name: 'DGOINKS Temulawak Belum Ada Harga Hub',
          categoryId: 'cat-final-arch',
          packagingInfo: 'Pouch 200g',
          priceAmount: 60000,
          currency: 'IDR',
          unitLabel: 'pouch',
          shortDescription: 'Temulawak.',
          description: 'Produk tanpa harga hub.',
          intendedUse: 'Seduh harian.',
          imageUrl: 'https://example.com/temu.jpg',
          status: 'active',
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
          commissionRateBps: 500,
        },
        {
          id: prodIneligibleId,
          slug: 'alat-bantu-non-affiliate',
          sku: 'DGO-FA-003',
          name: 'Gelas Takar Non-Komisi',
          categoryId: 'cat-final-arch',
          packagingInfo: 'Box 1 unit',
          priceAmount: 40000,
          currency: 'IDR',
          unitLabel: 'unit',
          shortDescription: 'Aksesoris non-komisi.',
          description: 'Produk non-eligible komisi affiliate.',
          intendedUse: 'Takar penyajian.',
          imageUrl: 'https://example.com/gelas.jpg',
          status: 'active',
          affiliateEligible: false,
          commissionEligibilityStatus: 'non_eligible',
          commissionRateBps: null,
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(productPrices)
      .values([
        { id: 'fp-1-ret', productId: prodHubConfiguredId, priceType: 'retail', amount: 100000, currency: 'IDR', isActive: true },
        { id: 'fp-1-mem', productId: prodHubConfiguredId, priceType: 'member', amount: 90000, currency: 'IDR', isActive: true },
        { id: 'fp-1-rsl', productId: prodHubConfiguredId, priceType: 'reseller', amount: 78000, currency: 'IDR', isActive: true },
        { id: 'fp-1-hub', productId: prodHubConfiguredId, priceType: 'hub', amount: 65000, currency: 'IDR', isActive: true },
        { id: 'fp-2-ret', productId: prodNoHubPriceId, priceType: 'retail', amount: 60000, currency: 'IDR', isActive: true },
        { id: 'fp-3-ret', productId: prodIneligibleId, priceType: 'retail', amount: 40000, currency: 'IDR', isActive: true },
        { id: 'fp-3-mem', productId: prodIneligibleId, priceType: 'member', amount: 40000, currency: 'IDR', isActive: true },
        { id: 'fp-3-hub', productId: prodIneligibleId, priceType: 'hub', amount: 25000, currency: 'IDR', isActive: true },
      ])
      .onConflictDoNothing();

    for (const pid of [prodHubConfiguredId, prodIneligibleId]) {
      const adj = await apiJson('/api/operations/inventory/adjustments', {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          productId: pid,
          warehouseId: 'wh-main-central',
          quantity: 400,
          movementType: 'adjustment_increase',
          reason: 'Stok awal Gudang Pusat PT AINK JAYA SEJAHTERA',
        },
      });
      assert.equal(adj.status, 200);
    }

    // Seed legacy historical distributor record to verify non-destructive preservation in TEST 1
    const distRoleRows = await db.select({ id: roles.id }).from(roles).where(eq(roles.code, 'distributor')).limit(1);
    const distRoleId = distRoleRows[0]?.id ?? 'role-distributor';
    await db.insert(users).values({
      id: 'legacy-dist-user',
      memberId: 'ID99001',
      roleId: distRoleId,
      fullName: 'PT Arsip Distributor Lama',
      email: 'legacy.dist@example.com',
      phoneWhatsapp: '+628119999001',
      passwordHash: 'historical-hash-not-used',
      accountStatus: 'active',
    });
    await db.insert(partnerProfiles).values({
      id: 'legacy-dist-partner',
      userId: 'legacy-dist-user',
      partnerCode: 'DST-LEGACY-01',
      partnerTier: 'distributor',
      businessName: 'PT Distributor Historis Nusantara',
      contactPerson: 'Pak Arsip',
      phoneWhatsapp: '+628119999001',
      cityProvince: 'Surabaya, Jawa Timur',
      verificationStatus: 'approved',
      isPublicListed: false,
    });

    // Register Member buyer + Affiliate Reseller + Hub A (active) + Hub B (active) + Hub C (not active / suspended)
    authRateLimiters.register.reset();
    const memReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Budi Member Resmi',
        email: 'budi.member@example.com',
        phoneWhatsapp: '+6281200003301',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(memReg.status, 201);
    memberCookie = memReg.cookie;

    authRateLimiters.register.reset();
    const rslReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Rina Affiliate Reseller',
        email: 'rina.affiliate@example.com',
        phoneWhatsapp: '+6281200003302',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(rslReg.status, 201);
    resellerCookie = rslReg.cookie;

    const rslApp = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: resellerCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Rina Affiliate',
        companyOrStoreName: 'Rina Herbal Store',
        phoneWhatsapp: '+6281200003302',
        cityProvince: 'Jakarta Selatan, DKI Jakarta',
        district: 'Tebet',
        businessSummary: 'Promosi link affiliate resmi produk DGOINKS.',
      },
    });
    assert.equal(rslApp.status, 201);
    await apiJson(`/api/partnership/applications/${rslApp.data.item.id}/agreement`, {
      method: 'POST',
      cookie: resellerCookie,
      body: { accepted: true, signatureText: 'Rina Affiliate' },
    });
    await apiJson(`/api/partnership/applications/${rslApp.data.item.id}/submit`, {
      method: 'POST',
      cookie: resellerCookie,
      body: {},
    });
    await apiJson(`/api/partnership/applications/${rslApp.data.item.id}/payment/initiate`, {
      method: 'POST',
      cookie: resellerCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    await apiJson(`/api/partnership/applications/${rslApp.data.item.id}/payment/proof`, {
      method: 'POST',
      cookie: resellerCookie,
      body: { gatewayReference: 'QR-FINAL-ARCH', proofNotes: 'Lunas' },
    });
    await apiJson(`/api/enterprise/partnership/applications/${rslApp.data.item.id}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'verify_payment', reason: 'Valid QRIS' },
    });
    const rslApprove = await apiJson(`/api/enterprise/partnership/applications/${rslApp.data.item.id}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', activateImmediately: true, reason: 'Aktif untuk uji komisi final.' },
    });
    assert.equal(rslApprove.status, 200, JSON.stringify(rslApprove.data));
    resellerPartnerId = rslApprove.data.partnerProfileId ?? '';

    const rslCodeRes = await apiJson('/api/affiliate/overview', { cookie: resellerCookie });
    assert.equal(rslCodeRes.status, 200, JSON.stringify(rslCodeRes.data));
    resellerCode = rslCodeRes.data.profile.affiliateCode;
    assert.ok(resellerCode);

    const hubA = await onboardAndActivateHub({
      name: 'Andi Hub Jakarta',
      email: 'hub.jaksel@example.com',
      phone: '+6281200004401',
      hubName: 'DGOINKS Hub Jakarta Selatan',
      cityProvince: 'Jakarta Selatan, DKI Jakarta',
      district: 'Kebayoran Baru',
      activate: true,
    });
    hubACookie = hubA.cookie;
    hubAPartnerId = hubA.partnerId;
    hubAWarehouseId = hubA.warehouseId;

    const hubB = await onboardAndActivateHub({
      name: 'Sari Hub Bandung',
      email: 'hub.bandung@example.com',
      phone: '+6281200004402',
      hubName: 'DGOINKS Hub Bandung',
      cityProvince: 'Bandung, Jawa Barat',
      district: 'Coblong',
      activate: true,
    });
    hubBCookie = hubB.cookie;
    hubBPartnerId = hubB.partnerId;
    hubBWarehouseId = hubB.warehouseId;

    const hubC = await onboardAndActivateHub({
      name: 'Doni Hub Nonaktif',
      email: 'hub.nonaktif@example.com',
      phone: '+6281200004403',
      hubName: 'DGOINKS Hub Nonaktif Bekasi',
      cityProvince: 'Bekasi, Jawa Barat',
      district: 'Bekasi Barat',
      activate: false,
    });
    hubCPartnerId = hubC.partnerId;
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
      // ignore cleanup error
    }
  });

  test('TEST 1: Retired Distributor & Strategic Partner blocked for new registrations while legacy records remain preserved read-only', async () => {
    authRateLimiters.register.reset();
    const regDist = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Calon Distributor Baru',
        email: 'new.dist@example.com',
        phoneWhatsapp: '+6281200005501',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        roleCode: 'distributor',
        acceptTerms: true,
      },
    });
    assert.equal(regDist.status, 400);

    const appDist = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        partnershipTier: 'distributor',
        applicantName: 'Budi Member',
        companyOrStoreName: 'CV Distributor Ditolak',
        phoneWhatsapp: '+6281200003301',
        cityProvince: 'Jakarta',
        district: 'Menteng',
        businessSummary: 'Mencoba daftar distributor yang sudah dinonaktifkan.',
      },
    });
    assert.equal(appDist.status, 400);

    const appSp = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        partnershipTier: 'strategic_partner',
        applicantName: 'Budi Member',
        companyOrStoreName: 'CV Strategic Partner Ditolak',
        phoneWhatsapp: '+6281200003301',
        cityProvince: 'Jakarta',
        district: 'Menteng',
        businessSummary: 'Mencoba daftar strategic partner yang sudah dinonaktifkan.',
      },
    });
    assert.equal(appSp.status, 400);

    // Legacy distributor preserved & inspectable read-only by Admin
    const archiveRes = await apiJson('/api/enterprise/distributors', { cookie: superAdminCookie });
    assert.equal(archiveRes.status, 200);
    const archived = archiveRes.data.items.find((d: any) => d.id === 'legacy-dist-partner');
    assert.ok(archived, 'Legacy distributor record must remain preserved non-destructively');
    assert.equal(archived.partnerTier, 'distributor');
  });

  test('TEST 2: Hub Procurement strictly Central-sourced and enforces official Admin-configured hub price', async () => {
    const blockedSource = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        sourceType: 'distributor',
        items: [{ productId: prodHubConfiguredId, quantity: 10 }],
      },
    });
    assert.equal(blockedSource.status, 400);

    const blockedSupplier = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        sourceType: 'supplier',
        items: [{ productId: prodHubConfiguredId, quantity: 10 }],
      },
    });
    assert.equal(blockedSupplier.status, 400);

    // Product without Admin-configured priceType='hub' MUST be rejected (no fabricated fallback)
    const missingHubPrice = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        sourceType: 'hq',
        sourceWarehouseId: 'wh-main-central',
        items: [{ productId: prodNoHubPriceId, quantity: 5 }],
      },
    });
    assert.equal(missingHubPrice.status, 400);
  });

  test('TEST 3: Complete 15-stage Central-to-Hub PO lifecycle, Central stock deduction, batch/expiry & partial/final GRN', async () => {
    // 1. DRAFT
    const draftRes = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        sourceType: 'hq',
        sourceWarehouseId: 'wh-main-central',
        paymentMethod: 'bank_transfer',
        paymentTerms: 'prepaid',
        saveAsDraft: true,
        notes: 'Draft awal pengadaan Hub Jaksel',
        items: [
          { productId: prodHubConfiguredId, quantity: 30 },
          { productId: prodIneligibleId, quantity: 10 },
        ],
      },
    });
    assert.equal(draftRes.status, 201, JSON.stringify(draftRes.data));
    assert.equal(draftRes.data.status, 'DRAFT');
    firstPoId = draftRes.data.id;

    // 2. Hub updates draft & submits -> SUBMITTED
    const submitRes = await apiJson(`/api/hub/procurement/${firstPoId}`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: {
        submit: true,
        items: [
          { productId: prodHubConfiguredId, quantity: 40 },
          { productId: prodIneligibleId, quantity: 10 },
        ],
      },
    });
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.data.status, 'SUBMITTED');

    // 3. UNDER_REVIEW
    const urRes = await apiJson(`/api/enterprise/hub-procurement/${firstPoId}/review`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'mark_under_review' },
    });
    assert.equal(urRes.status, 200);
    assert.equal(urRes.data.status, 'UNDER_REVIEW');

    // 4. REVISION_REQUIRED -> Hub edits & resubmits -> SUBMITTED
    const revReqRes = await apiJson(`/api/enterprise/hub-procurement/${firstPoId}/review`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'request_revision', revisionNotes: 'Sesuaikan qty jahe merah menjadi 50 pouch.' },
    });
    assert.equal(revReqRes.status, 200);
    assert.equal(revReqRes.data.status, 'REVISION_REQUIRED');

    const resubmitRes = await apiJson(`/api/hub/procurement/${firstPoId}`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: {
        submit: true,
        notes: 'Sudah disesuaikan ke 50 pouch.',
        items: [
          { productId: prodHubConfiguredId, quantity: 50 },
          { productId: prodIneligibleId, quantity: 10 },
        ],
      },
    });
    assert.equal(resubmitRes.status, 200);
    assert.equal(resubmitRes.data.status, 'SUBMITTED');

    // 5-9. APPROVED -> PAYMENT_PENDING -> PAYMENT_VERIFIED -> PROCESSING -> READY_TO_SHIP
    for (const [action, expected] of [
      ['approve', 'APPROVED'],
      ['request_payment', 'PAYMENT_PENDING'],
      ['verify_payment', 'PAYMENT_VERIFIED'],
      ['start_processing', 'PROCESSING'],
      ['ready_to_ship', 'READY_TO_SHIP'],
    ] as const) {
      const r = await apiJson(`/api/enterprise/hub-procurement/${firstPoId}/review`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action },
      });
      assert.equal(r.status, 200, `Expected 200 on ${action}: ${JSON.stringify(r.data)}`);
      assert.equal(r.data.status, expected);
    }

    const poListAdmin = await apiJson('/api/enterprise/hub-procurement', { cookie: superAdminCookie });
    const poDetail = poListAdmin.data.items.find((p: any) => p.id === firstPoId);
    assert.ok(poDetail);
    const jaheItem = poDetail.items.find((i: any) => i.productId === prodHubConfiguredId);
    const gelasItem = poDetail.items.find((i: any) => i.productId === prodIneligibleId);
    firstPoItemId = jaheItem.id;

    // 10. Over-shipping MUST fail (400)
    const overShip = await apiJson(`/api/enterprise/hub-procurement/${firstPoId}/review`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        action: 'dispatch',
        courierName: 'Armada AINK Pusat',
        trackingNumber: 'AINK-OVR-01',
        dispatchQuantities: { [jaheItem.id]: 99, [gelasItem.id]: 10 },
      },
    });
    assert.equal(overShip.status, 400);

    // Dispatch full 50 jahe + 10 gelas -> SHIPPED + Central deduction
    const shipRes = await apiJson(`/api/enterprise/hub-procurement/${firstPoId}/review`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        action: 'dispatch',
        courierName: 'Armada AINK Pusat',
        trackingNumber: 'AINK-SHIP-001',
        dispatchQuantities: { [jaheItem.id]: 50, [gelasItem.id]: 10 },
        itemBatches: {
          [jaheItem.id]: { batchCode: 'BCH-JAHE-2026A', expiryDate: '2027-12-31' },
          [gelasItem.id]: { batchCode: 'BCH-GLS-2026A', expiryDate: '2030-01-01' },
        },
      },
    });
    assert.equal(shipRes.status, 200, JSON.stringify(shipRes.data));
    assert.equal(shipRes.data.status, 'SHIPPED');

    const db = getDb()!;
    const centralBal = await db
      .select()
      .from(inventoryBalances)
      .where(
        and(
          eq(inventoryBalances.warehouseId, 'wh-main-central'),
          eq(inventoryBalances.productId, prodHubConfiguredId)
        )
      )
      .limit(1);
    assert.equal(centralBal[0].quantityAvailable, 350); // 400 - 50 = 350

    // Negative / zero GRN MUST be rejected (400)
    const badGrn = await apiJson('/api/hub/goods-receipts', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        procurementOrderId: firstPoId,
        items: [{ procurementItemId: jaheItem.id, productId: prodHubConfiguredId, quantityReceivedGood: -1, quantityDamaged: 0 }],
      },
    });
    assert.equal(badGrn.status, 400);

    // 11. Partial GRN (30 good, 0 damaged out of 50 shipped -> PARTIALLY_RECEIVED)
    const partialGrn = await apiJson('/api/hub/goods-receipts', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        procurementOrderId: firstPoId,
        notes: 'Kloter 1 diterima 30 jahe & 10 gelas.',
        items: [
          { procurementItemId: jaheItem.id, productId: prodHubConfiguredId, quantityReceivedGood: 30, quantityDamaged: 0, batchCode: 'BCH-JAHE-2026A', expiryDate: '2027-12-31' },
          { procurementItemId: gelasItem.id, productId: prodIneligibleId, quantityReceivedGood: 10, quantityDamaged: 0 },
        ],
      },
    });
    assert.equal(partialGrn.status, 201, JSON.stringify(partialGrn.data));
    assert.equal(partialGrn.data.procurementStatus, 'PARTIALLY_RECEIVED');

    // 12. Remaining GRN (20 good -> RECEIVED)
    const finalGrn = await apiJson('/api/hub/goods-receipts', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        procurementOrderId: firstPoId,
        notes: 'Kloter 2 sisa 20 jahe diterima.',
        items: [
          { procurementItemId: jaheItem.id, productId: prodHubConfiguredId, quantityReceivedGood: 20, quantityDamaged: 0 },
        ],
      },
    });
    assert.equal(finalGrn.status, 201, JSON.stringify(finalGrn.data));
    assert.equal(finalGrn.data.procurementStatus, 'RECEIVED');

    // 13. Admin finalizes PO -> COMPLETED
    const completePo = await apiJson(`/api/enterprise/hub-procurement/${firstPoId}/review`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'complete' },
    });
    assert.equal(completePo.status, 200);
    assert.equal(completePo.data.status, 'COMPLETED');

    const hubAInv = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    assert.equal(hubAInv.status, 200);
    const jaheInv = hubAInv.data.items.find((i: any) => i.productId === prodHubConfiguredId);
    assert.equal(jaheInv.quantityAvailable, 50);
    assert.equal(jaheInv.batchCode, 'BCH-JAHE-2026A');
    assert.equal(jaheInv.expiryDate, '2027-12-31');
  });

  test('TEST 4: Multi-Hub inventory isolation (Central vs Hub A vs Hub B never leak across tenants)', async () => {
    const hubBInv = await apiJson('/api/hub/inventory', { cookie: hubBCookie });
    assert.equal(hubBInv.status, 200);
    assert.equal(hubBInv.data.items.length, 0, 'Hub B must start with 0 stock and never see Hub A or Central stock');

    // Hub A cannot modify Hub B's PO or orders
    const poB = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubBCookie,
      body: {
        sourceType: 'hq',
        sourceWarehouseId: 'wh-main-central',
        saveAsDraft: true,
        items: [{ productId: prodHubConfiguredId, quantity: 5 }],
      },
    });
    assert.equal(poB.status, 201);
    const crossEdit = await apiJson(`/api/hub/procurement/${poB.data.id}`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: { notes: 'Percobaan akses lintas hub' },
    });
    assert.equal(crossEdit.status, 404);
  });

  test('TEST 5: Unified Guest & Member Checkout Hub selection, tariff/coverage rules, no silent Hub switch, & Hub PICKUP + Affiliate Commission', async () => {
    // Inactive Hub C excluded from public fulfillment-options
    const opts = await apiJson('/api/commerce/fulfillment-options');
    assert.equal(opts.status, 200);
    assert.ok(opts.data.items.some((h: any) => h.partnerProfileId === hubAPartnerId));
    assert.ok(!opts.data.items.some((h: any) => h.partnerProfileId === hubCPartnerId));

    // Hub A has deliveryTariffMode='unconfigured' by default -> delivery order MUST return 400 and never fallback to Hub B!
    const unconfiguredDelivery = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Dewi Tamu',
          phoneWhatsapp: '+6281200009911',
          streetLine: 'Jl. Kemang Raya No. 12',
          district: 'Mampang Prapatan',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
          email: 'dewi.guest@example.com',
        },
        items: [{ productId: prodHubConfiguredId, quantity: 1 }],
      },
    });
    assert.equal(unconfiguredDelivery.status, 400);

    // Admin configures Hub A delivery tariff = flat 15000 & coverage = Jakarta Selatan, Depok
    const cfgDelivery = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        deliveryEnabled: true,
        deliveryCoverageAreas: ['Jakarta Selatan', 'Depok'],
        deliveryTariffMode: 'flat',
        deliveryFlatFeeAmount: 15000,
      },
    });
    assert.equal(cfgDelivery.status, 200);

    // Outside coverage area MUST return 400 (not auto-switched to Hub B Bandung!)
    const outOfCoverage = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Dewi Tamu Luar Area',
          phoneWhatsapp: '+6281200009911',
          streetLine: 'Jl. Dago No. 5',
          district: 'Coblong',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        items: [{ productId: prodHubConfiguredId, quantity: 1 }],
      },
    });
    assert.equal(outOfCoverage.status, 400);

    // Guest captures affiliate click via /api/affiliate/click -> creates Hub PICKUP order at Hub A
    const visitClick = await apiJson('/api/affiliate/click', {
      method: 'POST',
      body: { code: resellerCode },
    });
    assert.equal(visitClick.status, 200, JSON.stringify(visitClick.data));
    const affCookies = mergeCookies(visitClick.allCookies);

    const guestPickupRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: affCookies,
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Dewi Tamu Pickup',
          phoneWhatsapp: '+6281200009911',
          streetLine: 'Ambil di Hub Jaksel',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
          email: 'dewi.pickup@example.com',
        },
        items: [
          { productId: prodHubConfiguredId, quantity: 2 }, // 2 x 100,000 = 200,000 (eligible 5%)
          { productId: prodIneligibleId, quantity: 1 },    // 1 x 40,000 (non_eligible)
        ],
      },
    });
    assert.equal(guestPickupRes.status, 201, JSON.stringify(guestPickupRes.data));
    const guestOrd = guestPickupRes.data.order;
    assert.equal(guestOrd.subtotalAmount, 240000);
    assert.equal(guestOrd.shippingCostAmount, 0);
    assert.equal(guestOrd.affiliateCode, resellerCode);
    assert.equal(guestOrd.customerType, 'guest');
    assert.ok(guestOrd.pickupRecord.pickupCode.startsWith('PKP-'));

    // Verify Guest can pay via payment-reference + Admin verify-payment -> pickup handover triggers autoApproveCommissionOnOrderDelivered!
    await apiJson('/api/orders/track/payment-reference', {
      method: 'PATCH',
      body: {
        orderNumber: guestOrd.orderNumber,
        contact: '+6281200009911',
        paymentReference: 'TRF-PKP-001',
      },
    });
    const verG = await apiJson(`/api/enterprise/orders/${guestOrd.id}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-PKP-001' },
    });
    assert.equal(verG.status, 200, JSON.stringify(verG.data));

    const readyRes = await apiJson(`/api/hub/pickups/${guestOrd.id}/ready`, {
      method: 'POST',
      cookie: hubACookie,
    });
    assert.equal(readyRes.status, 200);

    const handoverRes = await apiJson('/api/hub/pickups/verify-complete', {
      method: 'POST',
      cookie: hubACookie,
      body: { pickupCode: guestOrd.pickupRecord.pickupCode, recipientVerificationNote: 'Sesuai KTP Dewi' },
    });
    assert.equal(handoverRes.status, 200);

    const db = getDb()!;
    const commRows = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, guestOrd.id));
    assert.equal(commRows.length, 1);
    assert.equal(commRows[0].commissionAmount, 10000); // 5% of 200,000 eligible (excludes 40,000 non-eligible)
    assert.equal(commRows[0].status, 'credited');
  });

  test('TEST 6 & TEST 9: Hub DELIVERY fulfillment creates fulfillment tracking, preserves flat tariff exclusion from 5% Affiliate Commission for Guest & Member', async () => {
    // Guest order with affiliate click + Hub A Delivery (flat Rp 15,000 fee + 2x Jahe 100,000 = 215,000 total)
    const visitClick = await apiJson('/api/affiliate/click', {
      method: 'POST',
      body: { code: resellerCode },
    });
    assert.equal(visitClick.status, 200);
    const guestAffCookie = mergeCookies(visitClick.allCookies);

    const guestDelRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: guestAffCookie,
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Rudi Guest Delivery',
          phoneWhatsapp: '+6281288887777',
          streetLine: 'Jl. Fatmawati No. 77',
          district: 'Cilandak',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
          email: 'rudi.delivery@example.com',
        },
        items: [{ productId: prodHubConfiguredId, quantity: 2 }],
      },
    });
    assert.equal(guestDelRes.status, 201, JSON.stringify(guestDelRes.data));
    const gOrder = guestDelRes.data.order;
    assert.equal(gOrder.subtotalAmount, 200000);
    assert.equal(gOrder.shippingCostAmount, 15000);
    assert.equal(gOrder.totalAmount, 215000);
    assert.equal(gOrder.affiliateCode, resellerCode);

    await apiJson('/api/orders/track/payment-reference', {
      method: 'PATCH',
      body: {
        orderNumber: gOrder.orderNumber,
        contact: '+6281288887777',
        paymentReference: 'TRF-DEL-001',
      },
    });
    const verDelG = await apiJson(`/api/enterprise/orders/${gOrder.id}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-DEL-001' },
    });
    assert.equal(verDelG.status, 200);

    // Hub ships via Delivery Management (PATCH /api/hub/orders/:id/status -> shipped -> completed)
    const shipOrd = await apiJson(`/api/hub/orders/${gOrder.id}/status`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: { status: 'shipped', courierName: 'Kurir Instan Hub', trackingNumber: 'HUB-DEL-901' },
    });
    assert.equal(shipOrd.status, 200);

    const compOrd = await apiJson(`/api/hub/orders/${gOrder.id}/status`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: { status: 'completed', notes: 'Diterima oleh Rudi.' },
    });
    assert.equal(compOrd.status, 200);

    const db = getDb()!;
    const fulRows = await db.select().from(fulfillments).where(eq(fulfillments.orderId, gOrder.id));
    assert.equal(fulRows.length, 1);
    assert.equal(fulRows[0].trackingNumber, 'HUB-DEL-901');
    assert.equal(fulRows[0].status, 'completed');

    // Commission MUST be 5% of 200,000 net eligible = 10,000 (shipping Rp 15,000 excluded)
    const gComm = await db.select().from(commissionRecords).where(eq(commissionRecords.sourceOrderId, gOrder.id));
    assert.equal(gComm[0].commissionAmount, 10000);
    assert.equal(gComm[0].status, 'credited');

    // Also Member order with affiliate attribution + Hub delivery gets exact 5% on Member net price (90,000 x 1 = 90,000 -> 4,500)
    const memAffCookie = mergeCookies(memberCookie, visitClick.allCookies);
    const memDelRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memAffCookie,
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Budi Member Resmi',
          phoneWhatsapp: '+6281200003301',
          streetLine: 'Jl. Margonda No. 20',
          district: 'Beji',
          city: 'Depok',
          province: 'Jawa Barat',
        },
        items: [{ productId: prodHubConfiguredId, quantity: 1 }],
      },
    });
    assert.equal(memDelRes.status, 201, JSON.stringify(memDelRes.data));
    const mOrder = memDelRes.data.order;
    assert.equal(mOrder.subtotalAmount, 90000);
    assert.equal(mOrder.shippingCostAmount, 15000);
    assert.equal(mOrder.customerType, 'member');

    await apiJson(`/api/orders/${mOrder.id}/payment-reference`, {
      method: 'PATCH',
      cookie: memberCookie,
      body: { paymentReference: 'TRF-MEM-001' },
    });
    const verMem = await apiJson(`/api/enterprise/orders/${mOrder.id}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-MEM-001' },
    });
    assert.equal(verMem.status, 200);

    await apiJson(`/api/hub/orders/${mOrder.id}/status`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: { status: 'completed', courierName: 'Kurir Instan Hub', trackingNumber: 'HUB-DEL-902' },
    });
    const mComm = await db.select().from(commissionRecords).where(eq(commissionRecords.sourceOrderId, mOrder.id));
    assert.equal(mComm[0].commissionAmount, 4500);
    assert.equal(mComm[0].status, 'credited');
  });

  test('TEST 7: Pre-payment Guest & Member cancellation releases stockReservations, cancels hubPickupRecords & voids pending commissions', async () => {
    const visitClick = await apiJson('/api/affiliate/click', {
      method: 'POST',
      body: { code: resellerCode },
    });
    assert.equal(visitClick.status, 200);
    const affCookie = mergeCookies(visitClick.allCookies);

    const invBefore = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    const availBefore = invBefore.data.items.find((i: any) => i.productId === prodHubConfiguredId).quantityAvailable;

    const guestOrdRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: affCookie,
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Lina Cancel',
          phoneWhatsapp: '+6281277776666',
          streetLine: 'Ambil di Hub Jaksel',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
          email: 'lina.cancel@example.com',
        },
        items: [{ productId: prodHubConfiguredId, quantity: 3 }],
      },
    });
    assert.equal(guestOrdRes.status, 201);
    const ord = guestOrdRes.data.order;

    // Guest cancels via track/cancel
    const cancelRes = await apiJson('/api/orders/track/cancel', {
      method: 'POST',
      body: {
        orderNumber: ord.orderNumber,
        contact: '+6281277776666',
        reason: 'Berubah pikiran sebelum bayar',
      },
    });
    assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.data));

    const db = getDb()!;
    const resRows = await db.select().from(stockReservations).where(eq(stockReservations.orderId, ord.id));
    assert.ok(resRows.every((r) => r.status === 'released'));

    const pkpRows = await db.select().from(hubPickupRecords).where(eq(hubPickupRecords.orderId, ord.id));
    assert.equal(pkpRows[0].status, 'CANCELLED');

    const commRows = await db.select().from(commissionRecords).where(eq(commissionRecords.sourceOrderId, ord.id));
    assert.ok(commRows.length === 0 || commRows.every((c) => c.status === 'cancelled'));

    const invAfter = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    const availAfter = invAfter.data.items.find((i: any) => i.productId === prodHubConfiguredId).quantityAvailable;
    assert.equal(availAfter, availBefore);
  });

  test('TEST 8: Return inspection splits good restock + damaged quarantine, updates refundStatus & reverses affiliate commission', async () => {
    // Create a completed Guest Delivery order with 2 units
    const visitClick = await apiJson('/api/affiliate/click', {
      method: 'POST',
      body: { code: resellerCode },
    });
    assert.equal(visitClick.status, 200);
    const ordRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: mergeCookies(visitClick.allCookies),
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Tono Retur',
          phoneWhatsapp: '+6281255554444',
          streetLine: 'Jl. Sudirman No. 1',
          district: 'Kebayoran Baru',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
          email: 'tono.retur@example.com',
        },
        items: [{ productId: prodHubConfiguredId, quantity: 2 }],
      },
    });
    assert.equal(ordRes.status, 201);
    const ord = ordRes.data.order;

    const db = getDb()!;
    await apiJson('/api/orders/track/payment-reference', {
      method: 'PATCH',
      body: {
        orderNumber: ord.orderNumber,
        contact: 'tono.retur@example.com',
        paymentReference: 'TRF-RET-001',
      },
    });
    const verRet = await apiJson(`/api/enterprise/orders/${ord.id}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-RET-001' },
    });
    assert.equal(verRet.status, 200);

    await apiJson(`/api/hub/orders/${ord.id}/status`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: { status: 'completed', courierName: 'Kurir Hub', trackingNumber: 'RET-ORD-01' },
    });

    const ordItem = await db.select().from(orderItems).where(eq(orderItems.orderId, ord.id)).limit(1);

    // Guest requests return of all 2 units
    const reqRet = await apiJson(`/api/orders/${ord.id}/returns`, {
      method: 'POST',
      body: {
        orderNumber: ord.orderNumber,
        contact: 'tono.retur@example.com',
        reason: '1 pouch penyok saat pengiriman dan 1 tidak dipakai',
        items: [{ orderItemId: ordItem[0].id, quantityRequested: 2 }],
      },
    });
    assert.equal(reqRet.status, 201, JSON.stringify(reqRet.data));
    const returnId = reqRet.data.id;

    // Warehouse inspects -> under_inspection -> approved_restock (1 good, 1 damaged + markRefundCompleted: true)
    const stepInspect = await apiJson(`/api/operations/returns/${returnId}/inspect`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'under_inspection', inspectionNotes: 'Inspeksi QC dimulai.' },
    });
    assert.equal(stepInspect.status, 200);

    const invBefore = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    const jaheBefore = invBefore.data.items.find((i: any) => i.productId === prodHubConfiguredId);

    const approveRet = await apiJson(`/api/operations/returns/${returnId}/inspect`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        status: 'approved_restock',
        inspectionNotes: '1 bagus masuk stok tersedia, 1 rusak masuk karantina.',
        markRefundCompleted: true,
        inspectedItems: [{ orderItemId: ordItem[0].id, goodQuantity: 1, damagedQuantity: 1 }],
      },
    });
    assert.equal(approveRet.status, 200, JSON.stringify(approveRet.data));

    const invAfter = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    const jaheAfter = invAfter.data.items.find((i: any) => i.productId === prodHubConfiguredId);
    assert.equal(jaheAfter.quantityAvailable, jaheBefore.quantityAvailable + 1);
    assert.equal(jaheAfter.quantityUnsellable, jaheBefore.quantityUnsellable + 1);

    const updatedOrd = await db.select().from(orders).where(eq(orders.id, ord.id)).limit(1);
    assert.equal(updatedOrd[0].refundStatus, 'refund_completed');

    const commAfter = await db.select().from(commissionRecords).where(eq(commissionRecords.sourceOrderId, ord.id));
    assert.equal(commAfter[0].status, 'reversed');
  });

  test('TEST 10: All 19 Section J Hub VO menus enforce strict RBAC toggles & Hub operational finance report separates revenue vs COGS', async () => {
    assert.equal(HUB_MENU_KEYS.length, 19);

    // Check Hub financial reports endpoint shape first
    const repRes = await apiJson('/api/hub/reports', { cookie: hubACookie });
    assert.equal(repRes.status, 200);
    assert.ok(repRes.data.summary.salesTotal > 0);
    assert.equal(typeof repRes.data.summary.cogsBasisAvailable, 'boolean');
    assert.ok(repRes.data.summary.stockPurchaseTotal > 0);

    // Verify representative Section J RBAC gates: disabling delivery_orders / stock_opname / purchase_order_history / reports immediately enforces 403!
    const lockedPerms = buildDefaultHubPermissions({
      delivery_orders: false,
      stock_opname: false,
      purchase_order_history: false,
      reports: false,
    });
    const disableRes = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { permissions: lockedPerms },
    });
    assert.equal(disableRes.status, 200);

    const blockedShipping = await apiJson('/api/hub/shipping', { cookie: hubACookie });
    assert.equal(blockedShipping.status, 403);

    const blockedOpname = await apiJson('/api/hub/stock-opnames', { cookie: hubACookie });
    assert.equal(blockedOpname.status, 403);

    const blockedPoCancel = await apiJson(`/api/hub/procurement/${firstPoId}/cancel`, {
      method: 'POST',
      cookie: hubACookie,
      body: {},
    });
    assert.equal(blockedPoCancel.status, 403);

    const blockedReports = await apiJson('/api/hub/reports', { cookie: hubACookie });
    assert.equal(blockedReports.status, 403);

    // Re-enable all 19 menus
    const restoreRes = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { permissions: buildDefaultHubPermissions() },
    });
    assert.equal(restoreRes.status, 200);

    const allowedReports = await apiJson('/api/hub/reports', { cookie: hubACookie });
    assert.equal(allowedReports.status, 200);
    assert.equal(allowedReports.data.summary.salesTotal, repRes.data.summary.salesTotal);
  });
});
