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
import {
  inventoryBalances,
  inventoryMovements,
  partnerApplications,
  partnerPayments,
  productCategories,
  productPrices,
  products,
  resellerPackageOrders,
  users,
} from '../db/schema';
import {
  DGOINKS_HUB_PACKAGE_CODE,
  DGOINKS_HUB_PACKAGE_NAME,
  DGOINKS_HUB_PACKAGE_PRICE_IDR,
  DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR,
} from '../shared/dgoinksHubPackage';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-hubpkg-int-${process.pid}-${Date.now()}.db`);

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

describe('DGOINKS HUB PARTNER Rp500.000 Single Package & 10-Status Lifecycle Integration Tests', () => {
  let adminCookie = '';
  let applicantACookie = '';
  let applicantAUserId = '';
  let applicantAMemberId = '';
  let applicantBCookie = '';
  let applicantBUserId = '';
  let prod50kId = '';
  let prod100kId = '';
  let prod25kId = '';
  let prodInactiveId = '';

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
        fullName: 'Admin Paket Pusat',
        email: 'admin.hubpkg@dgoinks.id',
        phoneWhatsapp: '+628110000101',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    adminCookie = adminRes.cookie;

    const db = getDb()!;
    await db
      .insert(productCategories)
      .values({
        id: 'cat-hubpkg-test',
        slug: 'herbal-paket-hub',
        name: 'Produk Herbal Paket Hub',
        description: 'Kategori produk paket kemitraan DGOINKS HUB.',
        sortOrder: 1,
      })
      .onConflictDoNothing();

    prod50kId = 'prod-pkg-50k';
    prod100kId = 'prod-pkg-100k';
    prod25kId = 'prod-pkg-25k';
    prodInactiveId = 'prod-pkg-inactive';

    await db
      .insert(products)
      .values([
        {
          id: prod50kId,
          slug: 'dgoinks-sari-kurma-50k',
          sku: 'DGO-SK-50',
          name: 'DGOINKS Sari Kurma Murni',
          categoryId: 'cat-hubpkg-test',
          packagingInfo: 'Botol 250ml',
          priceAmount: 50000,
          currency: 'IDR',
          unitLabel: 'botol',
          shortDescription: 'Sari kurma alami.',
          description: 'Sari kurma alami pilihan PT AINK JAYA SEJAHTERA.',
          intendedUse: 'Konsumsi langsung 2 sendok.',
          imageUrl: 'https://example.com/kurma.jpg',
          status: 'active',
        },
        {
          id: prod100kId,
          slug: 'dgoinks-habbatussauda-100k',
          sku: 'DGO-HB-100',
          name: 'DGOINKS Ekstrak Habbatussauda',
          categoryId: 'cat-hubpkg-test',
          packagingInfo: 'Botol 60 kapsul',
          priceAmount: 100000,
          currency: 'IDR',
          unitLabel: 'botol',
          shortDescription: 'Ekstrak habbatussauda alami.',
          description: 'Ekstrak habbatussauda murni PT AINK JAYA SEJAHTERA.',
          intendedUse: '2 kapsul setiap pagi.',
          imageUrl: 'https://example.com/habba.jpg',
          status: 'active',
        },
        {
          id: prod25kId,
          slug: 'dgoinks-wedang-uwuh-25k',
          sku: 'DGO-WU-25',
          name: 'DGOINKS Wedang Uwuh Herbal',
          categoryId: 'cat-hubpkg-test',
          packagingInfo: 'Box 5 sachet',
          priceAmount: 25000,
          currency: 'IDR',
          unitLabel: 'box',
          shortDescription: 'Minuman rempah tradisional.',
          description: 'Wedang uwuh rempah asli.',
          intendedUse: 'Seduh air panas.',
          imageUrl: 'https://example.com/wedang.jpg',
          status: 'active',
        },
        {
          id: prodInactiveId,
          slug: 'dgoinks-produk-nonaktif',
          sku: 'DGO-OFF-50',
          name: 'DGOINKS Produk Arsip',
          categoryId: 'cat-hubpkg-test',
          packagingInfo: 'Pouch',
          priceAmount: 50000,
          currency: 'IDR',
          unitLabel: 'pouch',
          shortDescription: 'Produk nonaktif.',
          description: 'Tidak aktif.',
          intendedUse: 'N/A',
          imageUrl: 'https://example.com/off.jpg',
          status: 'inactive',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(productPrices)
      .values([
        { id: 'pp-pkg-50', productId: prod50kId, priceType: 'retail', amount: 50000, currency: 'IDR', isActive: true },
        { id: 'pp-pkg-100', productId: prod100kId, priceType: 'retail', amount: 100000, currency: 'IDR', isActive: true },
        { id: 'pp-pkg-25', productId: prod25kId, priceType: 'retail', amount: 25000, currency: 'IDR', isActive: true },
        { id: 'pp-pkg-off', productId: prodInactiveId, priceType: 'retail', amount: 50000, currency: 'IDR', isActive: true },
      ])
      .onConflictDoNothing();

    authRateLimiters.register.reset();
    const regA = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Dewi Calon Hub',
        email: 'dewi.calonhub@example.com',
        phoneWhatsapp: '+6281311119999',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regA.status, 201);
    applicantACookie = regA.cookie;
    applicantAUserId = regA.data.user.id;
    applicantAMemberId = regA.data.user.memberId;

    const regB = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Riko Calon Hub B',
        email: 'riko.calonhub@example.com',
        phoneWhatsapp: '+6281322228888',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regB.status, 201);
    applicantBCookie = regB.cookie;
    applicantBUserId = regB.data.user.id;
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

  test('1. Single package governance: rejects variants, invalid sums, inactive SKUs & partner edits; saves exact Rp500.000 mix', async () => {
    // Non-admin blocked from editing Hub package
    const partnerPut = await apiJson('/api/enterprise/hub-package', {
      method: 'PUT',
      cookie: applicantACookie,
      body: {
        items: [
          { productId: prod50kId, quantity: 4 },
          { productId: prod100kId, quantity: 3 },
        ],
      },
    });
    assert.equal(partnerPut.status, 403);

    const partnerDirectGuard = await apiJson('/api/hub/package-config', {
      method: 'POST',
      cookie: applicantACookie,
      body: { items: [{ productId: prod50kId, quantity: 10 }] },
    });
    assert.equal(partnerDirectGuard.status, 403);

    // Reject Starter/Standard/Premium variants
    const variantReject = await apiJson('/api/enterprise/hub-package', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        code: 'HUB_STARTER',
        name: 'Starter Hub Package',
        items: [{ productId: prod50kId, quantity: 10 }],
      },
    });
    assert.equal(variantReject.status, 400);

    // Reject wrong package price
    const wrongPriceReject = await apiJson('/api/enterprise/hub-package', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        packagePriceAmount: 750000,
        items: [{ productId: prod50kId, quantity: 10 }],
      },
    });
    assert.equal(wrongPriceReject.status, 400);

    // Reject sum != 500000
    const underSumReject = await apiJson('/api/enterprise/hub-package', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        items: [
          { productId: prod50kId, quantity: 2 },
          { productId: prod100kId, quantity: 2 },
        ],
      },
    });
    assert.equal(underSumReject.status, 400);

    // Reject inactive product SKU
    const inactiveReject = await apiJson('/api/enterprise/hub-package', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        items: [
          { productId: prodInactiveId, quantity: 4 },
          { productId: prod100kId, quantity: 3 },
        ],
      },
    });
    assert.equal(inactiveReject.status, 400);

    // Save valid exact Rp500.000 composition: 50k * 4 (200k) + 100k * 3 (300k) = 500k
    const validSave = await apiJson('/api/enterprise/hub-package', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        isActive: true,
        effectiveStartAt: '2026-01-01T00:00:00.000Z',
        items: [
          { productId: prod50kId, quantity: 4 },
          { productId: prod100kId, quantity: 3 },
        ],
      },
    });
    assert.equal(validSave.status, 200);
    assert.equal(validSave.data.package.code, DGOINKS_HUB_PACKAGE_CODE);
    assert.equal(validSave.data.package.name, DGOINKS_HUB_PACKAGE_NAME);
    assert.equal(validSave.data.package.packagePriceAmount, DGOINKS_HUB_PACKAGE_PRICE_IDR);
    assert.equal(validSave.data.package.productValueAmount, DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR);
    assert.equal(validSave.data.package.isRenewable, false);
    assert.equal(validSave.data.validation.valid, true);
    assert.equal(validSave.data.validation.totalValueIdr, 500000);

    // Public read-only endpoint exposes single fixed package without admin write flags
    const pubCfg = await apiJson('/api/hub/package-config');
    assert.equal(pubCfg.status, 200);
    assert.equal(pubCfg.data.package.packagePriceAmount, 500000);
    assert.equal(pubCfg.data.package.partnerCanCustomize, false);
    assert.equal(pubCfg.data.items.length, 2);
  });

  test('2. Full 10-status Hub lifecycle: Submit -> Review -> Approved Pending 500k Payment -> Server Verify -> Prepare -> Deliver -> Activate (preserving Member ID & historical snapshot)', async () => {
    const db = getDb()!;

    // Applicant A creates draft in Kemitraan Saya -> DGOINKS HUB
    const createDraft = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: applicantACookie,
      body: {
        partnershipTier: 'dgoinks_hub',
        applicantName: 'Dewi Calon Hub',
        companyOrStoreName: 'DGOINKS Hub Surabaya Barat',
        phoneWhatsapp: '+6281311119999',
        cityProvince: 'Surabaya, Jawa Timur',
        district: 'Sambikerep',
        businessSummary: 'Ruko strategis siap melayani pickup dan pengiriman pelanggan area Surabaya Barat.',
        businessDetails: {
          streetAddress: 'Jl. Raya Lontar No. 45',
          serviceArea: 'Surabaya Barat & Gresik Selatan',
          storageReadiness: 'Ruang ber-AC 25m2 dengan rak display dan penyimpanan kering',
          operatingHours: 'Senin - Sabtu 08:00 - 17:00 WIB',
          operationalCommitment: true,
        },
        currentStep: 3,
      },
    });
    assert.equal(createDraft.status, 201);
    const appId = createDraft.data.item.id as string;
    assert.equal(createDraft.data.item.applicationStatus, 'DRAFT');

    // Submit blocked before signing agreement
    const submitBeforeAgree = await apiJson(`/api/partnership/applications/${appId}/submit`, {
      method: 'POST',
      cookie: applicantACookie,
      body: {},
    });
    assert.equal(submitBeforeAgree.status, 400);

    // Sign agreement
    const agreeRes = await apiJson(`/api/partnership/applications/${appId}/agreement`, {
      method: 'POST',
      cookie: applicantACookie,
      body: { accepted: true, signatureText: 'Dewi Calon Hub' },
    });
    assert.equal(agreeRes.status, 200);

    // Submit application -> SUBMITTED
    const submitRes = await apiJson(`/api/partnership/applications/${appId}/submit`, {
      method: 'POST',
      cookie: applicantACookie,
      body: {},
    });
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.data.item.applicationStatus, 'SUBMITTED');

    // Admin marks UNDER_REVIEW
    const reviewRes = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'mark_under_review', reason: 'Pemeriksaan lokasi dan kesiapan ruang penyimpanan.' },
    });
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.data.item.applicationStatus, 'UNDER_REVIEW');

    // Guard: cannot activate before payment and delivery
    const earlyActivate = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'activate', reason: 'Coba aktivasi dini' },
    });
    assert.equal(earlyActivate.status, 400);

    // Admin Initial Approval -> APPROVED_PENDING_PAYMENT + Rp500.000 invoice & 30-day window
    const initApprove = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        action: 'approve',
        activateImmediately: false,
        reason: 'Lokasi disetujui. Tagihan paket tunggal DGOINKS HUB PARTNER Rp500.000 diterbitkan.',
      },
    });
    assert.equal(initApprove.status, 200);
    assert.equal(initApprove.data.item.applicationStatus, 'APPROVED_PENDING_PAYMENT');
    assert.equal(initApprove.data.item.paymentStatus, 'UNPAID');
    assert.ok(initApprove.data.item.paymentDueAt);
    assert.equal(initApprove.data.item.payment?.amount, 500000);
    assert.ok(String(initApprove.data.item.payment?.paymentNumber ?? '').startsWith('HUBPAY-'));

    // Reject wrong payment initiation amount (e.g. 50.000 instead of 500.000)
    const wrongInitPay = await apiJson(`/api/partnership/applications/${appId}/payment/initiate`, {
      method: 'POST',
      cookie: applicantACookie,
      body: { paymentMethod: 'bank_transfer', amount: 50000 },
    });
    assert.equal(wrongInitPay.status, 400);

    // Member initiates payment 500.000 and uploads unverified payment proof -> still cannot activate!
    const okInitPay = await apiJson(`/api/partnership/applications/${appId}/payment/initiate`, {
      method: 'POST',
      cookie: applicantACookie,
      body: { paymentMethod: 'qris', amount: 500000 },
    });
    assert.equal(okInitPay.status, 201);

    const proofRes = await apiJson(`/api/partnership/applications/${appId}/payment/proof`, {
      method: 'POST',
      cookie: applicantACookie,
      body: {
        gatewayReference: 'BCA-HUB-500K-001',
        proofNotes: 'Transfer Rp500.000 via BCA Mobile a.n. Dewi',
      },
    });
    assert.equal(proofRes.status, 200);
    assert.equal(proofRes.data.item.paymentStatus, 'PENDING');
    assert.equal(proofRes.data.item.applicationStatus, 'APPROVED_PENDING_PAYMENT');

    // Guard: uploading unverified transfer proof must NOT allow Hub activation
    const unverifiedActivate = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'activate', reason: 'Aktivasi dari bukti transfer saja' },
    });
    assert.equal(unverifiedActivate.status, 400);

    // Admin server-side payment verification -> PAYMENT_VERIFIED + idempotent HUBPKG order created
    const verifyRes = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        action: 'verify_payment',
        gatewayReference: 'BCA-MUTASI-VERIFIED-001',
        reason: 'Dana Rp500.000 masuk rekening resmi PT AINK JAYA SEJAHTERA.',
      },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.item.applicationStatus, 'PAYMENT_VERIFIED');
    assert.equal(verifyRes.data.item.paymentStatus, 'PAID');
    const pkgOrderId = verifyRes.data.packageOrderId as string;
    const pkgOrderNo = verifyRes.data.orderNumber as string;
    assert.ok(pkgOrderNo.startsWith('HUBPKG-'));

    // Idempotent duplicate verify_payment does NOT create a second package order
    const verifyReplay = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'verify_payment', gatewayReference: 'BCA-MUTASI-VERIFIED-001' },
    });
    assert.equal(verifyReplay.status, 200);
    assert.equal(verifyReplay.data.idempotentReplay, true);
    assert.equal(verifyReplay.data.packageOrderId, pkgOrderId);

    const ordRowsAfterVerify = await db
      .select()
      .from(resellerPackageOrders)
      .where(eq(resellerPackageOrders.applicationId, appId));
    assert.equal(ordRowsAfterVerify.length, 1);
    assert.equal(ordRowsAfterVerify[0].totalAmountSnapshot, 500000);
    assert.equal(ordRowsAfterVerify[0].productValueSnapshot, 500000);
    const frozenBeforeEdit = JSON.parse(ordRowsAfterVerify[0].itemsSnapshotJson) as Array<{
      productId: string;
      quantity: number;
      lineTotalValue: number;
    }>;
    assert.equal(frozenBeforeEdit.length, 2);

    // Admin updates global package composition later (20 x 25k = 500k)
    const updateGlobalPkg = await apiJson('/api/enterprise/hub-package', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        isActive: true,
        items: [{ productId: prod25kId, quantity: 20 }],
      },
    });
    assert.equal(updateGlobalPkg.status, 200);

    // Verify existing paid HUBPKG order keeps original frozen composition snapshot
    const ordRowAfterUpdate = await db
      .select()
      .from(resellerPackageOrders)
      .where(eq(resellerPackageOrders.id, pkgOrderId));
    const frozenAfterEdit = JSON.parse(ordRowAfterUpdate[0].itemsSnapshotJson) as Array<{
      productId: string;
      quantity: number;
    }>;
    assert.equal(frozenAfterEdit.length, 2);
    assert.equal(frozenAfterEdit[0].productId, prod50kId);

    // Admin transitions PAYMENT_VERIFIED -> PRODUCT_PREPARATION
    const prepRes = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'prepare_hub_package', reason: 'Paket produk sedang dikemas di gudang pusat.' },
    });
    assert.equal(prepRes.status, 200);
    assert.equal(prepRes.data.item.applicationStatus, 'PRODUCT_PREPARATION');

    // Guard: deliver_hub_package requires courier/tracking/proof
    const deliverMissingProof = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'deliver_hub_package', courierName: 'Kurir Internal' },
    });
    assert.equal(deliverMissingProof.status, 400);

    // Guard: cannot activate before PRODUCT_DELIVERED
    const activateBeforeDelivery = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'activate' },
    });
    assert.equal(activateBeforeDelivery.status, 400);

    // Record delivery / handover proof -> PRODUCT_DELIVERED
    const deliverRes = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        action: 'deliver_hub_package',
        courierName: 'Armada PT AINK JAYA SEJAHTERA',
        trackingNumber: 'AINK-SBY-2026001',
        deliveryProofNotes: 'Serah terima paket awal Rp500.000 ditandatangani Dewi Calon Hub.',
      },
    });
    assert.equal(deliverRes.status, 200);
    assert.equal(deliverRes.data.item.applicationStatus, 'PRODUCT_DELIVERED');
    assert.equal(deliverRes.data.item.packageOrder?.trackingNumber, 'AINK-SBY-2026001');

    // Final activation -> ACTIVE
    const activateRes = await apiJson(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'activate', reason: 'Seluruh persyaratan dan serah terima paket terpenuhi.' },
    });
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.data.item.applicationStatus, 'ACTIVE');
    assert.equal(activateRes.data.item.activationStatus, 'ACTIVE');

    // Check user preserved original Member ID & role updated to role_dgoinks_hub
    const userRow = (await db.select().from(users).where(eq(users.id, applicantAUserId)))[0];
    assert.equal(userRow.memberId, applicantAMemberId);
    assert.equal(userRow.roleId, 'role_dgoinks_hub');

    // Check Hub dashboard returns initialPackage & preserved memberId
    const hubDash = await apiJson('/api/hub/dashboard', { cookie: applicantACookie });
    assert.equal(hubDash.status, 200);
    assert.equal(hubDash.data.identity.memberId, applicantAMemberId);
    assert.equal(hubDash.data.identity.serviceArea, 'Surabaya Barat & Gresik Selatan');
    assert.equal(hubDash.data.initialPackage.orderNumber, pkgOrderNo);
    assert.equal(hubDash.data.initialPackage.packagePriceAmount, 500000);
    assert.equal(hubDash.data.initialPackage.productValueAmount, 500000);
    assert.equal(hubDash.data.initialPackage.items.length, 2);

    // Verify Hub warehouse received initial stock credit (4x prod50k + 3x prod100k)
    const hubBalances = await db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.warehouseId, hubDash.data.identity.warehouseId));
    const qtyByProd = new Map(hubBalances.map((b) => [b.productId, b.quantityAvailable]));
    assert.equal(qtyByProd.get(prod50kId), 4);
    assert.equal(qtyByProd.get(prod100kId), 3);

    const initMovements = await db
      .select()
      .from(inventoryMovements)
      .where(eq(inventoryMovements.referenceId, pkgOrderId));
    assert.equal(initMovements.length, 2);
  });

  test('3. 30-day payment window reminders (Day-7, Day-14) and Day-30 EXPIRED sweep preserve customer account active status', async () => {
    const db = getDb()!;

    // Applicant B submits Hub application and receives initial approval
    const createB = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: applicantBCookie,
      body: {
        partnershipTier: 'dgoinks_hub',
        applicantName: 'Riko Calon Hub B',
        companyOrStoreName: 'DGOINKS Hub Malang Kota',
        phoneWhatsapp: '+6281322228888',
        cityProvince: 'Malang, Jawa Timur',
        district: 'Lowokwaru',
        businessSummary: 'Lokasi ruko siap menampung stok dan pickup pelanggan Malang.',
        businessDetails: {
          streetAddress: 'Jl. Soekarno Hatta No. 12',
          serviceArea: 'Malang Kota & Batu',
          storageReadiness: 'Ruang bersih 20m2 dengan rak palet',
          operatingHours: 'Senin - Sabtu 09:00 - 17:00 WIB',
          operationalCommitment: true,
        },
        currentStep: 3,
      },
    });
    assert.equal(createB.status, 201);
    const appBId = createB.data.item.id as string;

    await apiJson(`/api/partnership/applications/${appBId}/agreement`, {
      method: 'POST',
      cookie: applicantBCookie,
      body: { accepted: true, signatureText: 'Riko Calon Hub B' },
    });
    await apiJson(`/api/partnership/applications/${appBId}/submit`, {
      method: 'POST',
      cookie: applicantBCookie,
      body: {},
    });

    const approveB = await apiJson(`/api/enterprise/partnership/applications/${appBId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'approve', activateImmediately: false },
    });
    assert.equal(approveB.status, 200);
    assert.equal(approveB.data.item.applicationStatus, 'APPROVED_PENDING_PAYMENT');

    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    // Day 8 elapsed -> should trigger Day-7 reminder once
    await db
      .update(partnerApplications)
      .set({
        approvedAt: new Date(nowMs - 8 * dayMs).toISOString(),
        paymentDueAt: new Date(nowMs + 22 * dayMs).toISOString(),
      })
      .where(eq(partnerApplications.id, appBId));

    const sweepDay7 = await apiJson('/api/enterprise/partnership/hub-reminders/sweep', {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    assert.equal(sweepDay7.status, 200);
    assert.equal(sweepDay7.data.day7Sent, 1);
    assert.equal(sweepDay7.data.day14Sent, 0);
    assert.equal(sweepDay7.data.expiredCount, 0);

    // Repeat Day 8 sweep -> idempotent, no duplicate Day-7 reminder
    const sweepDay7Again = await apiJson('/api/enterprise/partnership/hub-reminders/sweep', {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    assert.equal(sweepDay7Again.status, 200);
    assert.equal(sweepDay7Again.data.day7Sent, 0);

    // Day 15 elapsed -> should trigger Day-14 reminder
    await db
      .update(partnerApplications)
      .set({
        approvedAt: new Date(nowMs - 15 * dayMs).toISOString(),
        paymentDueAt: new Date(nowMs + 15 * dayMs).toISOString(),
      })
      .where(eq(partnerApplications.id, appBId));

    const sweepDay14 = await apiJson('/api/enterprise/partnership/hub-reminders/sweep', {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    assert.equal(sweepDay14.status, 200);
    assert.equal(sweepDay14.data.day14Sent, 1);
    assert.equal(sweepDay14.data.expiredCount, 0);

    // Day 31 elapsed (past paymentDueAt) -> expires application to EXPIRED, customer remains active
    await db
      .update(partnerApplications)
      .set({
        approvedAt: new Date(nowMs - 31 * dayMs).toISOString(),
        paymentDueAt: new Date(nowMs - 1 * dayMs).toISOString(),
      })
      .where(eq(partnerApplications.id, appBId));

    const sweepExpired = await apiJson('/api/enterprise/partnership/hub-reminders/sweep', {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    assert.equal(sweepExpired.status, 200);
    assert.equal(sweepExpired.data.expiredCount, 1);

    const appB = (await db.select().from(partnerApplications).where(eq(partnerApplications.id, appBId)))[0];
    assert.equal(appB.applicationStatus, 'EXPIRED');
    assert.ok(appB.expiredAt);

    const payB = (await db.select().from(partnerPayments).where(eq(partnerPayments.applicationId, appBId)))[0];
    assert.equal(payB.paymentStatus, 'FAILED');

    const userB = (await db.select().from(users).where(eq(users.id, applicantBUserId)))[0];
    assert.equal(userB.accountStatus, 'active');

    // Verify expired app cannot verify_payment or initiate payment
    const verifyExpired = await apiJson(`/api/enterprise/partnership/applications/${appBId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'verify_payment' },
    });
    assert.equal(verifyExpired.status, 400);

    const payExpired = await apiJson(`/api/partnership/applications/${appBId}/payment/initiate`, {
      method: 'POST',
      cookie: applicantBCookie,
      body: { amount: 500000 },
    });
    assert.equal(payExpired.status, 400);
  });
});
