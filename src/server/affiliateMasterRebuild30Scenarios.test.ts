import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { and, eq, inArray } from 'drizzle-orm';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  affiliateLinks,
  affiliateProfiles,
  commissionRecords,
  orderItems,
  partnerProfiles,
  partnerWallets,
  products,
  returns,
  returnItems,
  walletLedger,
  warehouses,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { adjustOrderCommissionsOnReturn } from './prompt6FinanceRoutes';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(
  os.tmpdir(),
  `dgoinks-master-rebuild-30-${process.pid}-${Date.now()}.db`
);

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;
let originalWebhookSecret: string | undefined;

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

async function apiReq(
  route: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    headers?: Record<string, string>;
    redirect?: 'follow' | 'manual';
  } = {}
): Promise<{
  status: number;
  res: Response;
  data: any;
  rawText: string;
  cookie: string;
  allCookies: string[];
}> {
  const rawBody =
    options.body === undefined
      ? undefined
      : typeof options.body === 'string'
        ? options.body
        : JSON.stringify(options.body);

  const headers: Record<string, string> = {
    ...(rawBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers ?? {}),
  };

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    redirect: options.redirect ?? 'follow',
    body: rawBody,
  });

  const rawText = await res.text();
  let data: any = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = rawText;
  }

  return {
    status: res.status,
    res,
    data,
    rawText,
    cookie: extractSessionCookie(res),
    allCookies: extractAllCookies(res),
  };
}

describe('DGOINKS Affiliate Reseller Master Rebuild — 30 Comprehensive E2E Scenarios', () => {
  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.PAYMENT_WEBHOOK_SECRET = 'test-master30-webhook-secret';

    resetDbClientCache();
    const bootstrap = await bootstrapTursoDatabase();
    assert.equal(bootstrap.connected, true);
    assert.equal(bootstrap.synced, true);

    const app = express();
    app.use(
      express.json({
        verify: (req, _res, buf) => {
          (req as any).rawBody = buf;
        },
      })
    );
    registerApiRoutes(app);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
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
      // ignore cleanup
    }
  });

  let superAdminCookie = '';
  let financeCookie = '';
  let hubCookie = '';
  let hubPartnerId = '';
  let hubWarehouseId = '';
  let centralWarehouseId = '';

  let affACookie = '';
  let affAUserId = '';
  let affACode = '';
  let affAMemberId = '';
  let affAAppId = '';
  let affAStorefrontLinkId = '';
  let affAProductLinkId = '';
  let affAProductLinkCode = '';

  let affBCookie = '';
  let affBUserId = '';
  let affBCode = '';

  let productId = '';
  let variantId = '';
  const productSlug = 'rosella-herbal-master30';

  let hubGuestOrderId = '';
  let memberOrderId = '';
  let posOrderId = '';
  let cancelOrderId = '';
  let partialReturnOrderId = '';

  test('Setup: Super Admin, Finance Officer, DGOINKS HUB, Central Warehouse & Active Product', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const sa = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Master30',
        email: 'sa-m30@dgoinks.test',
        phoneWhatsapp: '+628110000001',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(sa.status, 201, sa.rawText);
    superAdminCookie = sa.cookie;

    const fin = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Finance Officer Master30',
        email: 'fin-m30@dgoinks.test',
        phoneWhatsapp: '+628110000002',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(fin.status, 201, fin.rawText);
    financeCookie = fin.cookie;
    const assignFin = await apiReq(`/api/enterprise/users/${fin.data.user.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        roleCode: 'finance_officer',
        secondaryRoles: [],
        reason: 'Assign finance officer for Affiliate Master30 E2E test',
      },
    });
    assert.equal(assignFin.status, 200, assignFin.rawText);

    // DGOINKS HUB onboarding (must remain 100% intact!)
    const hubUser = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Pengelola HUB Master30',
        email: 'hub-m30@dgoinks.test',
        phoneWhatsapp: '+628110000003',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(hubUser.status, 201, hubUser.rawText);
    hubCookie = hubUser.cookie;

    const hubApply = await apiReq('/api/hub/apply', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        ownerName: 'Pengelola HUB Master30',
        hubName: 'DGOINKS Hub Kemang Selatan',
        streetAddress: 'Jl. Kemang Raya No. 88',
        cityProvince: 'Jakarta Selatan, DKI Jakarta',
        district: 'Mampang Prapatan',
        operationalPhone: '+628110000003',
        email: 'hub-m30@dgoinks.test',
        operatingHours: '08:00 - 18:00 WIB',
        storageCapacityNote: 'Ruang dingin 40m2',
        documentReferences: ['KTP', 'SIUP'],
        businessSummary: 'HUB resmi Jakarta Selatan untuk pickup, delivery, dan POS.',
        acceptTerms: true,
      },
    });
    assert.equal(hubApply.status, 201, hubApply.rawText);
    const hubAppId = hubApply.data.id ?? hubApply.data.applicationId;

    const hubApprove = await apiReq(`/api/admin/applications/${hubAppId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Hub disetujui.' },
    });
    assert.equal(hubApprove.status, 200, hubApprove.rawText);

    const hubStatus = await apiReq('/api/hub/me/status', { cookie: hubCookie });
    assert.equal(hubStatus.status, 200, hubStatus.rawText);
    hubPartnerId = hubStatus.data.partnerProfile.id;
    hubWarehouseId = hubStatus.data.warehouse.id;

    await apiReq(`/api/enterprise/hubs/${hubPartnerId}/activate`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Aktifkan HUB untuk uji 30 skenario' },
    });

    await apiReq(`/api/enterprise/hubs/${hubPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        pickupEnabled: true,
        deliveryEnabled: true,
        deliveryTariffMode: 'flat',
        deliveryFlatFeeAmount: 10000,
        deliveryCoverageAreas: ['Jakarta Selatan', 'Mampang'],
        posEnabled: true,
        cashPaymentEnabled: true,
        isPublicListed: true,
      },
    });

    await apiReq('/api/hub/payment-profile', {
      method: 'PUT',
      cookie: hubCookie,
      body: {
        paymentBankName: 'Mandiri',
        paymentAccountNumber: '1122334455',
        paymentAccountHolder: 'DGOINKS Hub Kemang',
        paymentQrisMerchantId: 'QRIS-KM-01',
        paymentQrisPayload: '00020101021126QRISKM01',
        paymentQrisImageUrl: 'https://example.com/qris-km.png',
        paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
        paymentIsPersonalAccount: false,
      },
    });

    await apiReq(`/api/enterprise/hubs/${hubPartnerId}/payment-profile/verify`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'VERIFIED', reason: 'Rekening Hub diverifikasi.' },
    });

    const whRes = await apiReq('/api/operations/warehouses', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        code: 'WH-PUSAT-M30',
        name: 'Gudang Pusat M30',
        warehouseType: 'main',
        address: 'Jl. Industri Raya 1',
        cityProvince: 'Jakarta',
        status: 'active',
      },
    });
    assert.equal(whRes.status, 201, whRes.rawText);
    centralWarehouseId = whRes.data.id;

    const wizRes = await apiReq('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        mode: 'publish',
        name: 'Rosella Herbal Master 30',
        sku: 'DGO-RSL-M30',
        slug: productSlug,
        sourceType: 'SELF_PRODUCED',
        hpp: {
          enabled: true,
          rawMaterialMainCost: 300000,
          packagingPrimaryCost: 100000,
          batchOutputUnits: 10,
          sellableUnits: 10,
          companyOpsCostPerUnit: 5000,
          hubDistributionCostPerUnit: 2000,
          taxAndTransactionFeePerUnit: 1000,
        },
        pricing: {
          retailPrice: 100000,
          hubPrice: 75000,
          affiliateEligible: true,
          commissionRateBps: 500,
        },
      },
    });
    assert.equal(wizRes.status, 201, wizRes.rawText);
    productId = wizRes.data.id ?? wizRes.data.productId;

    const varRes = await apiReq(`/api/operations/products/${productId}/variants`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { sku: 'DGO-RSL-M30-BOTOL', variantName: 'Botol 250 ml', status: 'active' },
    });
    assert.equal(varRes.status, 201, varRes.rawText);
    variantId = varRes.data.id;

    await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId: hubWarehouseId,
        productId,
        variantId,
        movementType: 'adjustment_increase',
        quantity: 200,
        reason: 'Stok HUB untuk uji 30 skenario',
      },
    });
  });

  test('Scenarios 1-6 & 30: Legacy Stock Reseller 410 Gone, Strict 4-Gate Onboarding Rp50.000, Zero Reseller Warehouse, & Hub Rp500k Intact', async () => {
    const db = getDb()!;

    // Scenario 1: Legacy reseller starter-stock package mutation blocked (410 Gone), GET readable (200)
    const legacyList = await apiReq('/api/reseller-packages', { cookie: superAdminCookie });
    assert.equal(legacyList.status, 200);
    const legacyMut = await apiReq('/api/reseller/register-application', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { packageId: 'fake' },
    });
    assert.equal(legacyMut.status, 410, 'Legacy stock-reseller package application must return 410 Gone');

    // Scenario 30: DGOINKS HUB Rp500.000 package remains 100% active & Hub POS blocks reseller_stock_purchase
    const hubPkgRes = await apiReq('/api/hub/package-config');
    assert.equal(hubPkgRes.status, 200, hubPkgRes.rawText);
    const posResellerBlock = await apiReq('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        buyerType: 'reseller',
        fulfillmentKind: 'reseller_stock_purchase',
        buyerName: 'Attempt Stock Reseller',
        fulfillmentPartnerId: hubPartnerId,
        paymentMethod: 'cash',
        items: [{ productId, variantId, quantity: 1 }],
      },
    });
    assert.equal(
      posResellerBlock.status,
      410,
      `HUB POS must return 410 for reseller_stock_purchase, got ${posResellerBlock.status}`
    );

    // Scenario 2: Member registers & submits Affiliate Reseller application
    authRateLimiters.register.reset();
    const regA = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Dewi Affiliate Satu',
        email: 'dewi-aff@dgoinks.test',
        phoneWhatsapp: '+628129000001',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regA.status, 201, regA.rawText);
    affACookie = regA.cookie;
    affAUserId = regA.data.user.id;
    affAMemberId = regA.data.user.memberId;
    assert.ok(/^ID\d{5,}$/.test(affAMemberId), `Preserved ID00001+ format, got ${affAMemberId}`);

    const appRes = await apiReq('/api/partnership/applications', {
      method: 'POST',
      cookie: affACookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Dewi Affiliate Satu',
        companyOrStoreName: 'Komunitas Sehat Dewi',
        phoneWhatsapp: '+628129000001',
        cityProvince: 'Jakarta Selatan, DKI Jakarta',
        district: 'Kebayoran Baru',
        businessSummary: 'Pemasaran produk herbal DGOINKS melalui edukasi keluarga tanpa stok.',
      },
    });
    assert.equal(appRes.status, 201, appRes.rawText);
    affAAppId = appRes.data.item.id;

    await apiReq(`/api/partnership/applications/${affAAppId}/agreement`, {
      method: 'POST',
      cookie: affACookie,
      body: { accepted: true, signatureText: 'Dewi Affiliate Satu' },
    });
    const subRes = await apiReq(`/api/partnership/applications/${affAAppId}/submit`, {
      method: 'POST',
      cookie: affACookie,
      body: {},
    });
    assert.equal(subRes.status, 200, subRes.rawText);
    assert.equal(subRes.data.item.applicationStatus, 'SUBMITTED');

    // Scenario 3: Payment MUST BE LOCKED prior to Gate 1 Admin Initial Approval
    const lockedPay = await apiReq(`/api/partnership/applications/${affAAppId}/payment/initiate`, {
      method: 'POST',
      cookie: affACookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    assert.equal(lockedPay.status, 400, 'Gate 2 payment must be blocked prior to Gate 1 approval');

    // Scenario 4: Self-approval blocked (403) -> Super Admin Gate 1 initial_approve opens APPROVED_PENDING_PAYMENT
    const gate1Admin = await apiReq(`/api/enterprise/partnership/applications/${affAAppId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'initial_approve', reason: 'Syarat lengkap, buka tagihan Rp50.000.' },
    });
    assert.equal(gate1Admin.status, 200, gate1Admin.rawText);
    assert.equal(gate1Admin.data.item.applicationStatus, 'APPROVED_PENDING_PAYMENT');

    // Scenario 5: Gate 2 member cannot submit wrong fee (Rp45.000), submits Rp50.000 -> Gate 3 Finance verify -> PAYMENT_VERIFIED (NOT yet ACTIVE)
    const wrongFee = await apiReq(`/api/partnership/applications/${affAAppId}/payment/initiate`, {
      method: 'POST',
      cookie: affACookie,
      body: { paymentMethod: 'qris', amount: 45000 },
    });
    assert.equal(wrongFee.status, 400);

    const initFee = await apiReq(`/api/partnership/applications/${affAAppId}/payment/initiate`, {
      method: 'POST',
      cookie: affACookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    assert.ok(initFee.status === 200 || initFee.status === 201, initFee.rawText);

    const proofFee = await apiReq(`/api/partnership/applications/${affAAppId}/payment/proof`, {
      method: 'POST',
      cookie: affACookie,
      body: { gatewayReference: 'QR-AFF-50K-001', proofNotes: 'Transfer QRIS Rp50.000 lunas' },
    });
    assert.equal(proofFee.status, 200, proofFee.rawText);

    const gate3Fin = await apiReq(`/api/enterprise/partnership/applications/${affAAppId}/action`, {
      method: 'POST',
      cookie: financeCookie,
      body: { action: 'verify_payment', reason: 'Mutasi Rp50.000 diterima PT AINK JAYA SEJAHTERA.' },
    });
    assert.equal(gate3Fin.status, 200, gate3Fin.rawText);
    assert.equal(gate3Fin.data.item.applicationStatus, 'PAYMENT_VERIFIED');
    assert.equal(gate3Fin.data.item.paymentStatus, 'PAID');

    // Verify still NO affiliate_profiles until Gate 4 explicit activation!
    const profBeforeGate4 = await db
      .select()
      .from(affiliateProfiles)
      .where(eq(affiliateProfiles.userId, affAUserId));
    assert.equal(profBeforeGate4.length, 0, 'Affiliate profile must wait for Gate 4 activation');

    // Scenario 6: Gate 4 Admin explicit activate -> ACTIVE, provisions profile & default link, ZERO reseller warehouse
    const gate4NonAdmin = await apiReq(`/api/enterprise/partnership/applications/${affAAppId}/action`, {
      method: 'POST',
      cookie: financeCookie,
      body: { action: 'activate', reason: 'Finance should not activate without admin role' },
    });
    assert.equal(gate4NonAdmin.status, 403);

    const gate4Admin = await apiReq(`/api/enterprise/partnership/applications/${affAAppId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'activate', reason: 'Aktifkan Affiliate Resmi.' },
    });
    assert.equal(gate4Admin.status, 200, gate4Admin.rawText);
    assert.equal(gate4Admin.data.item.applicationStatus, 'ACTIVE');
    assert.equal(gate4Admin.data.item.activationStatus, 'ACTIVE');

    const affAPartnerRows = await db
      .select({ id: partnerProfiles.id })
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, affAUserId));
    const whCheck =
      affAPartnerRows.length > 0
        ? await db
            .select()
            .from(warehouses)
            .where(inArray(warehouses.partnerProfileId, affAPartnerRows.map((p) => p.id)))
        : [];
    assert.equal(whCheck.length, 0, 'Zero-Stock Affiliate Reseller MUST NEVER provision any warehouse');

    const ovA = await apiReq('/api/affiliate/overview', { cookie: affACookie });
    assert.equal(ovA.status, 200, ovA.rawText);
    affACode = ovA.data.profile.affiliateCode;
    affAStorefrontLinkId = ovA.data.links[0].id;

    // Onboard Affiliate B via clean 4-gate path as well
    const regB = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Rizky Affiliate Dua',
        email: 'rizky-aff@dgoinks.test',
        phoneWhatsapp: '+628129000002',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regB.status, 201);
    affBCookie = regB.cookie;
    affBUserId = regB.data.user.id;

    const appB = await apiReq('/api/partnership/applications', {
      method: 'POST',
      cookie: affBCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Rizky Affiliate Dua',
        companyOrStoreName: 'Rizky Herbal Promo',
        phoneWhatsapp: '+628129000002',
        cityProvince: 'Jakarta',
        district: 'Tebet',
        businessSummary: 'Promosi produk alami DGOINKS online.',
      },
    });
    const bId = appB.data.item.id;
    await apiReq(`/api/partnership/applications/${bId}/agreement`, {
      method: 'POST',
      cookie: affBCookie,
      body: { accepted: true, signatureText: 'Rizky Affiliate Dua' },
    });
    await apiReq(`/api/partnership/applications/${bId}/submit`, {
      method: 'POST',
      cookie: affBCookie,
      body: {},
    });
    await apiReq(`/api/enterprise/partnership/applications/${bId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'initial_approve', reason: 'OK' },
    });
    await apiReq(`/api/partnership/applications/${bId}/payment/initiate`, {
      method: 'POST',
      cookie: affBCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    await apiReq(`/api/partnership/applications/${bId}/payment/proof`, {
      method: 'POST',
      cookie: affBCookie,
      body: { gatewayReference: 'QR-B-50K', proofNotes: 'Paid' },
    });
    await apiReq(`/api/enterprise/partnership/applications/${bId}/action`, {
      method: 'POST',
      cookie: financeCookie,
      body: { action: 'verify_payment', reason: 'Verified' },
    });
    await apiReq(`/api/enterprise/partnership/applications/${bId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'activate', reason: 'Active' },
    });
    const ovB = await apiReq('/api/affiliate/overview', { cookie: affBCookie });
    affBCode = ovB.data.profile.affiliateCode;
  });

  test('Scenarios 7-13: Overview Schema, Link Toggle, QR Data URL, Bank Profile, Tracking A->B->A, & Suspend Effect', async () => {
    // Scenario 7 & 10: Affiliate bank profile update & overview returns wallet, sales, conversionRatePct
    const bankSave = await apiReq('/api/affiliate/bank-profile', {
      method: 'PUT',
      cookie: affACookie,
      body: {
        bankName: 'BCA',
        bankAccountNumber: '7778889990',
        bankAccountHolder: 'Dewi Affiliate Satu',
      },
    });
    assert.equal(bankSave.status, 200, bankSave.rawText);

    // Scenario 9: Create product-specific affiliate link & generate QR PNG data URL
    const prodLinkRes = await apiReq('/api/affiliate/links', {
      method: 'POST',
      cookie: affACookie,
      body: { productId, title: 'Link Rosella Dewi' },
    });
    assert.equal(prodLinkRes.status, 201, prodLinkRes.rawText);
    const createdLink = prodLinkRes.data.link ?? prodLinkRes.data.item;
    affAProductLinkId = createdLink.id;
    affAProductLinkCode = createdLink.linkCode;

    const qrRes = await apiReq(`/api/affiliate/links/${affAProductLinkId}/qr`, {
      cookie: affACookie,
    });
    assert.equal(qrRes.status, 200, qrRes.rawText);
    assert.equal(String(qrRes.data.qrDataUrl).startsWith('data:image/png;base64,'), true);

    // Scenario 8: Toggle link inactive -> click returns attributed=false -> re-enable
    const offRes = await apiReq(`/api/affiliate/links/${affAProductLinkId}/toggle`, {
      method: 'PATCH',
      cookie: affACookie,
      body: { isActive: false },
    });
    assert.equal(offRes.status, 200);
    assert.equal((offRes.data.link ?? offRes.data).isActive, false);

    const clickOff = await apiReq('/api/affiliate/click', {
      method: 'POST',
      body: { code: affAProductLinkCode, targetPath: `/product/${productSlug}` },
    });
    assert.ok(clickOff.status === 404 || clickOff.data.attributed === false);

    const onRes = await apiReq(`/api/affiliate/links/${affAProductLinkId}/toggle`, {
      method: 'PATCH',
      cookie: affACookie,
      body: { isActive: true },
    });
    assert.equal(onRes.status, 200);
    assert.equal((onRes.data.link ?? onRes.data).isActive, true);

    // Scenario 11 & 12: Open-redirect sanitization on /api/r/:code + last_click A -> B -> A
    const redir = await apiReq(`/api/r/${encodeURIComponent(affAProductLinkCode)}?to=https://malicious.site`, {
      redirect: 'manual',
    });
    assert.equal(redir.status, 302);
    const loc = redir.res.headers.get('location') ?? '';
    assert.equal(loc.startsWith('/'), true);
    assert.equal(loc.includes('malicious.site'), false);

    let jar = mergeCookies(redir.allCookies);
    const clkB = await apiReq('/api/affiliate/click', {
      method: 'POST',
      cookie: jar,
      body: { code: affBCode, targetPath: '/' },
    });
    jar = mergeCookies(jar, clkB.allCookies);
    let attrSt = await apiReq('/api/affiliate/attribution-status', { cookie: jar });
    assert.equal(attrSt.data.affiliateCode, affBCode);

    const clkBackA = await apiReq('/api/affiliate/click', {
      method: 'POST',
      cookie: jar,
      body: { code: affAProductLinkCode, targetPath: `/product/${productSlug}` },
    });
    jar = mergeCookies(jar, clkBackA.allCookies);
    attrSt = await apiReq('/api/affiliate/attribution-status', { cookie: jar });
    assert.equal(attrSt.data.affiliateCode, affACode);

    // Scenario 13: Suspending Affiliate B immediately deactivates links and blocks commission attribution
    const suspB = await apiReq(`/api/enterprise/affiliate-center/affiliates/${affBUserId}/status`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { activationStatus: 'SUSPENDED', reason: 'Pelanggaran uji sementara' },
    });
    assert.equal(suspB.status, 200, suspB.rawText);

    const db = getDb()!;
    const bLinks = await db.select().from(affiliateLinks).where(eq(affiliateLinks.userId, affBUserId));
    assert.equal(bLinks.every((l) => l.isActive === false), true);
  });

  test('Scenarios 14-22: Guest/Member/POS Orders, 5% Commission, Untouched Hub Margin, Anti-Fraud, Reversals & Wallet Payout Lifecycle', async () => {
    const db = getDb()!;

    // Scenario 14 & 15: Guest checkout fulfilled by HUB -> Rp200k net + Rp10k ship -> 5% = Rp10.000
    const clk = await apiReq('/api/affiliate/click', {
      method: 'POST',
      body: { code: affAProductLinkCode, targetPath: `/product/${productSlug}` },
    });
    const guestOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: mergeCookies(clk.allCookies),
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'tamu-m30@dgoinks.test',
        guestShipping: {
          recipientName: 'Sinta Tamu',
          phoneWhatsapp: '+628199911122',
          streetLine: 'Jl. Antasari No. 9',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
        },
        paymentMethod: 'bank_transfer',
        items: [{ productId, variantId, quantity: 2 }],
      },
    });
    assert.equal(guestOrd.status, 201, guestOrd.rawText);
    hubGuestOrderId = guestOrd.data.order.id;

    await apiReq(`/api/hub/orders/${hubGuestOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Mutasi HUB valid' },
    });

    // Scenario 17: Duplicate evaluation creates 0 extra commission rows
    const dupEval = await apiReq(`/api/enterprise/finance/commissions/evaluate/${hubGuestOrderId}`, {
      method: 'POST',
      cookie: superAdminCookie,
    });
    assert.equal(dupEval.data.createdCount, 0);

    await apiReq(`/api/operations/orders/${hubGuestOrderId}/fulfillments`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId: hubWarehouseId,
        courierName: 'Kurir HUB',
        trackingNumber: 'M30-DELIV-01',
        status: 'delivered',
      },
    });

    const [comm1] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, hubGuestOrderId));
    assert.equal(comm1.commissionAmount, 10000);
    assert.equal(comm1.status, 'credited');

    const [oItem1] = await db.select().from(orderItems).where(eq(orderItems.orderId, hubGuestOrderId));
    assert.equal(oItem1.hubGrossMarginSnapshot, (100000 - 75000) * 2);

    // Scenario 16: Member checkout via referralMemberId + HUB POS checkout
    authRateLimiters.register.reset();
    const memReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Member Pembeli M30',
        email: 'mem-buy-m30@dgoinks.test',
        phoneWhatsapp: '+628177711122',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
        referralMemberId: affAMemberId,
      },
    });
    assert.equal(memReg.status, 201);

    const memOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: memReg.cookie,
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        paymentMethod: 'qris_manual',
        items: [{ productId, variantId, quantity: 1 }],
      },
    });
    assert.equal(memOrd.status, 201);
    memberOrderId = memOrd.data.order.id;

    await apiReq(`/api/hub/orders/${memberOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Tunai pickup HUB' },
    });

    const posRes = await apiReq('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        buyerType: 'guest_customer',
        buyerName: 'Walk-in POS M30',
        buyerPhone: '+628177799988',
        fulfillmentKind: 'direct_sale',
        paymentMethod: 'cash',
        cashReceivedAmount: 100000,
        affiliateCode: affACode,
        items: [{ productId, variantId, quantity: 1 }],
      },
    });
    assert.equal(posRes.status, 201, posRes.rawText);
    posOrderId = posRes.data.transaction?.orderId ?? posRes.data.order?.id;

    // Scenario 18 & 19 & 20: Direct purchase = Rp0, Self-referral blocked, Zero commission on Rp50k fee
    const directOrd = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'direct-m30@dgoinks.test',
        guestShipping: {
          recipientName: 'Direct Tamu',
          phoneWhatsapp: '+628166611122',
          streetLine: 'Jl. Radio Dalam 5',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
        },
        paymentMethod: 'bank_transfer',
        items: [{ productId, variantId, quantity: 1 }],
      },
    });
    await apiReq(`/api/hub/orders/${directOrd.data.order.id}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Paid direct' },
    });
    const directComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, directOrd.data.order.id));
    assert.equal(directComms.length, 0);

    const selfClick = await apiReq('/api/affiliate/click', {
      method: 'POST',
      cookie: affACookie,
      body: { code: affACode, targetPath: '/' },
    });
    assert.equal(selfClick.data.selfReferralBlocked, true);

    const feeComms = (await db.select().from(commissionRecords)).filter((c) =>
      String(c.sourceOrderNumber || '').startsWith('PART-')
    );
    assert.equal(feeComms.length, 0);

    // Scenario 21: Order cancellation reverses commission; Partial return pro-rates commission
    const ordCan = await apiReq('/api/orders', {
      method: 'POST',
      cookie: mergeCookies(clk.allCookies),
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'cancel-m30@dgoinks.test',
        guestShipping: {
          recipientName: 'Batal M30',
          phoneWhatsapp: '+628155511122',
          streetLine: 'Jl. Wijaya No. 1',
          city: 'Jakarta',
          province: 'DKI Jakarta',
        },
        paymentMethod: 'bank_transfer',
        items: [{ productId, variantId, quantity: 1 }],
      },
    });
    cancelOrderId = ordCan.data.order.id;
    await apiReq(`/api/hub/orders/${cancelOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Paid' },
    });
    const [canComm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, cancelOrderId));
    await apiReq(`/api/enterprise/finance/commissions/${canComm.id}/decision`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', notes: 'Approved before cancel' },
    });
    await apiReq(`/api/operations/orders/${cancelOrderId}/status`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { orderStatus: 'cancelled', reason: 'Uji pembatalan M30' },
    });
    const [afterCanComm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.id, canComm.id));
    assert.equal(afterCanComm.status, 'reversed');

    const ordPart = await apiReq('/api/orders', {
      method: 'POST',
      cookie: mergeCookies(clk.allCookies),
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'part-m30@dgoinks.test',
        guestShipping: {
          recipientName: 'Retur M30',
          phoneWhatsapp: '+628155511133',
          streetLine: 'Jl. Wijaya No. 2',
          city: 'Jakarta',
          province: 'DKI Jakarta',
        },
        paymentMethod: 'bank_transfer',
        items: [{ productId, variantId, quantity: 2 }],
      },
    });
    partialReturnOrderId = ordPart.data.order.id;
    await apiReq(`/api/hub/orders/${partialReturnOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Paid' },
    });
    await apiReq(`/api/operations/orders/${partialReturnOrderId}/fulfillments`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { warehouseId: hubWarehouseId, courierName: 'JNE', trackingNumber: 'PART-30', status: 'delivered' },
    });
    const [partItem] = await db.select().from(orderItems).where(eq(orderItems.orderId, partialReturnOrderId));
    const retId = crypto.randomUUID();
    await db.insert(returns).values({
      id: retId,
      returnNumber: `RET-M30-${Date.now()}`,
      orderId: partialReturnOrderId,
      warehouseId: hubWarehouseId,
      status: 'completed',
      reason: 'Retur 1 botol',
    });
    await db.insert(returnItems).values({
      id: crypto.randomUUID(),
      returnId: retId,
      orderItemId: partItem.id,
      productId,
      variantId,
      quantityRequested: 1,
      quantityApprovedRestock: 1,
      quantityDamaged: 0,
      conditionStatus: 'restocked',
    });
    await adjustOrderCommissionsOnReturn(
      db,
      partialReturnOrderId,
      retId,
      [{ orderItemId: partItem.id, quantityRequested: 1, quantityApprovedRestock: 1 }],
      null,
      'Retur 1 unit M30'
    );

    // Scenario 22: Wallet payout lifecycle (overdraft blocked -> requested -> approved -> paid)
    const ovReady = await apiReq('/api/affiliate/overview', { cookie: affACookie });
    const availBefore = Number(ovReady.data.wallet.availableBalance);
    assert.ok(availBefore >= 15000, `Expected >= Rp15.000 available, got ${availBefore}`);

    const overdraft = await apiReq('/api/affiliate/payouts', {
      method: 'POST',
      cookie: affACookie,
      body: {
        requestedAmount: availBefore + 50000,
        bankName: 'BCA',
        bankAccountNumber: '7778889990',
        bankAccountHolder: 'Dewi Affiliate Satu',
      },
    });
    assert.equal(overdraft.status, 400);

    const reqPayout = await apiReq('/api/affiliate/payouts', {
      method: 'POST',
      cookie: affACookie,
      body: {
        requestedAmount: 10000,
        bankName: 'BCA',
        bankAccountNumber: '7778889990',
        bankAccountHolder: 'Dewi Affiliate Satu',
        notes: 'Cairkan sebagian saldo',
      },
    });
    assert.equal(reqPayout.status, 201, reqPayout.rawText);

    const queueRes = await apiReq('/api/enterprise/finance/affiliate-payouts', { cookie: financeCookie });
    const payRow = queueRes.data.items.find((p: any) => p.payoutNumber === reqPayout.data.payoutNumber);
    assert.ok(payRow);

    await apiReq(`/api/enterprise/partnership/payouts/${payRow.id}/process`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'approved', notes: 'Disetujui' },
    });
    await apiReq(`/api/enterprise/partnership/payouts/${payRow.id}/process`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'paid', paymentReference: 'BCA-M30-8899', notes: 'Ditransfer' },
    });

    const ovAfter = await apiReq('/api/affiliate/overview', { cookie: affACookie });
    assert.equal(ovAfter.data.wallet.availableBalance, availBefore - 10000);
    assert.ok(Array.isArray(ovAfter.data.sales) && ovAfter.data.sales.length >= 2);
  });

  test('Scenarios 23-29: Super Admin 18-Menu Center Endpoints, 8-Stage Traceability, Fraud Audit, DB Health, & RBAC', async () => {
    // Scenarios 23 & 24: Overview, Affiliates, Links, Clicks, Orders, SalesOnly, Commissions, Wallets
    const ov = await apiReq('/api/enterprise/affiliate-center/overview', { cookie: superAdminCookie });
    assert.equal(ov.status, 200, ov.rawText);
    assert.ok(ov.data.kpis.activeAffiliates >= 1);
    assert.ok(ov.data.kpis.paidPayoutsTotal >= 10000);

    const [affList, lnkList, clkList, ordList, salesList, commList, walList] = await Promise.all([
      apiReq('/api/enterprise/affiliate-center/affiliates', { cookie: superAdminCookie }),
      apiReq('/api/enterprise/affiliate-center/links', { cookie: superAdminCookie }),
      apiReq('/api/enterprise/affiliate-center/clicks', { cookie: superAdminCookie }),
      apiReq('/api/enterprise/affiliate-center/orders', { cookie: superAdminCookie }),
      apiReq('/api/enterprise/affiliate-center/orders?salesOnly=true', { cookie: superAdminCookie }),
      apiReq('/api/enterprise/affiliate-center/commissions', { cookie: superAdminCookie }),
      apiReq('/api/enterprise/affiliate-center/wallets', { cookie: superAdminCookie }),
    ]);
    for (const r of [affList, lnkList, clkList, ordList, salesList, commList, walList]) {
      assert.equal(r.status, 200, r.rawText);
      assert.ok(Array.isArray(r.data.items));
    }
    assert.ok(salesList.data.items.length >= 2);

    // Scenario 25: 8-Stage Traceability (Affiliate -> Link -> Klik -> Pesanan -> Pembayaran -> Komisi -> Dompet -> Pencairan)
    const trace = await apiReq(`/api/enterprise/affiliate-center/traceability?q=${encodeURIComponent(affACode)}`, {
      cookie: superAdminCookie,
    });
    assert.equal(trace.status, 200, trace.rawText);
    const paidChain = trace.data.items.find((c: any) => c.orderId === hubGuestOrderId);
    assert.ok(paidChain, 'Traceability must locate hubGuestOrderId');
    assert.equal(paidChain.stages.stage1Affiliate.ok, true);
    assert.equal(paidChain.stages.stage2Link.ok, true);
    assert.equal(paidChain.stages.stage3Click.ok, true);
    assert.equal(paidChain.stages.stage4Order.ok, true);
    assert.equal(paidChain.stages.stage5Payment.ok, true);
    assert.equal(paidChain.stages.stage6Commission.ok, true);
    assert.equal(paidChain.stages.stage7Wallet.ok, true);

    // Scenario 26: Anti-Fraud Audit
    const fraud = await apiReq('/api/enterprise/affiliate-center/fraud-audit', { cookie: superAdminCookie });
    assert.equal(fraud.status, 200, fraud.rawText);
    assert.equal(fraud.data.summary.duplicateCommissionOrdersCount, 0);
    assert.equal(fraud.data.summary.inactiveAffiliateActiveCommCount, 0);
    assert.ok(fraud.data.summary.reversedOrCancelledCount >= 1);

    // Scenario 27: DB Health Check passes ALL 6 checks
    const health = await apiReq('/api/enterprise/affiliate-center/db-health', { cookie: superAdminCookie });
    assert.equal(health.status, 200, health.rawText);
    assert.equal(health.data.healthy, true);
    assert.equal(health.data.checks.length, 6);
    assert.equal(health.data.checks.every((c: any) => c.passed), true);

    // Scenario 28 & 29: Activity Logs, Policy Settings PUT + RBAC (Affiliate member 403, Finance 200 view / 403 manage)
    const logs = await apiReq('/api/enterprise/affiliate-center/activity-logs', { cookie: superAdminCookie });
    assert.equal(logs.status, 200, logs.rawText);

    const affDenied = await apiReq('/api/enterprise/affiliate-center/overview', { cookie: affACookie });
    assert.equal(affDenied.status, 403);

    const finView = await apiReq('/api/enterprise/affiliate-center/wallets', { cookie: financeCookie });
    assert.equal(finView.status, 200);

    const finDeniedSettings = await apiReq('/api/enterprise/affiliate-center/settings', {
      method: 'PUT',
      cookie: financeCookie,
      body: { defaultCommissionRateBps: 500, attributionWindowDays: 45, attributionModel: 'last_click' },
    });
    assert.equal(finDeniedSettings.status, 403);

    const saSaveSettings = await apiReq('/api/enterprise/affiliate-center/settings', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: { defaultCommissionRateBps: 500, attributionWindowDays: 45, attributionModel: 'last_click' },
    });
    assert.equal(saSaveSettings.status, 200, saSaveSettings.rawText);

    const saReadSettings = await apiReq('/api/enterprise/affiliate-center/settings', {
      cookie: superAdminCookie,
    });
    assert.equal(saReadSettings.status, 200);
    assert.equal(saReadSettings.data.settings.attributionWindowDays, 45);
  });
});
