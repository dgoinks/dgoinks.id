import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
  affiliateProfiles,
  commissionRecords,
  hubPosTransactions,
  orderItems,
  orders,
  partnerProfiles,
  payments,
  products,
  returns,
  returnItems,
  walletLedger,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { adjustOrderCommissionsOnReturn } from './prompt6FinanceRoutes';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-audit-20-${process.pid}-${Date.now()}.db`);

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

describe('DGOINKS Affiliate Referral & Commission Audit — 20 End-to-End Scenarios', () => {
  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.PAYMENT_WEBHOOK_SECRET = 'test-audit20-webhook-secret-key';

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

  let affBCookie = '';
  let affBCode = '';

  let wizardProductId = '';
  let wizardVariantId = '';
  const wizardSlug = 'kapsul-temulawak-audit-20';

  let hubGuestOrderId = '';
  let webhookOrderId = '';
  let cancelOrderId = '';
  let partialReturnOrderId = '';
  let partialReturnOrderItemId = '';
  let posOrderId = '';

  let histOrderWebsiteId = '';
  let histOrderPosId = '';

  async function onboardActiveReseller(opts: {
    name: string;
    email: string;
    phone: string;
    storeName: string;
  }) {
    authRateLimiters.register.reset();
    const reg = await apiReq('/api/auth/register', {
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
    assert.equal(reg.status, 201, reg.rawText);

    const appRes = await apiReq('/api/partnership/applications', {
      method: 'POST',
      cookie: reg.cookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: opts.name,
        companyOrStoreName: opts.storeName,
        phoneWhatsapp: opts.phone,
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        businessSummary: 'Gerai kemitraan herbal DGOINKS resmi.',
      },
    });
    assert.equal(appRes.status, 201, appRes.rawText);
    const appId = appRes.data.item.id;

    await apiReq(`/api/partnership/applications/${appId}/agreement`, {
      method: 'POST',
      cookie: reg.cookie,
      body: { accepted: true, signatureText: opts.name },
    });
    await apiReq(`/api/partnership/applications/${appId}/submit`, {
      method: 'POST',
      cookie: reg.cookie,
      body: {},
    });
    const initAppr = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'initial_approve', reason: 'Syarat lengkap, buka tagihan Rp50.000.' },
    });
    assert.equal(initAppr.status, 200, initAppr.rawText);
    const payInit = await apiReq(`/api/partnership/applications/${appId}/payment/initiate`, {
      method: 'POST',
      cookie: reg.cookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    assert.ok(payInit.status === 200 || payInit.status === 201, payInit.rawText);
    const payProof = await apiReq(`/api/partnership/applications/${appId}/payment/proof`, {
      method: 'POST',
      cookie: reg.cookie,
      body: { gatewayReference: `QR-${Date.now()}`, proofNotes: 'Lunas' },
    });
    assert.equal(payProof.status, 200, payProof.rawText);
    const verPay = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'verify_payment', reason: 'Mutasi masuk terverifikasi.' },
    });
    assert.equal(verPay.status, 200, verPay.rawText);
    const approve = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'activate', reason: 'Aktifkan reseller.' },
    });
    assert.equal(approve.status, 200, approve.rawText);

    const ov = await apiReq('/api/affiliate/overview', { cookie: reg.cookie });
    assert.equal(ov.status, 200, ov.rawText);
    return {
      cookie: reg.cookie,
      userId: reg.data.user.id as string,
      memberId: reg.data.user.memberId as string,
      affiliateCode: ov.data.profile.affiliateCode as string,
    };
  }

  test('Setup actors: Super Admin, Finance Officer, DGOINKS HUB, Affiliate A & B, and Product via Wizard', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const sa = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Audit',
        email: 'sa-audit20@dgoinks.test',
        phoneWhatsapp: '+628111000001',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(sa.status, 201, sa.rawText);
    superAdminCookie = sa.cookie;

    // Finance officer (NOT super_admin)
    const fin = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Finance Manager Audit',
        email: 'fin-audit20@dgoinks.test',
        phoneWhatsapp: '+628111000002',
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
        reason: 'Assign finance officer for Affiliate Audit20 E2E test',
      },
    });
    assert.equal(assignFin.status, 200, assignFin.rawText);

    await apiReq('/api/enterprise/finance/affiliate-policy-config', {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { defaultRateBps: 500 },
    });
    await apiReq('/api/enterprise/finance/attribution-settings', {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        model: 'last_click',
        cookieTtlDays: 30,
        repeatPurchaseRule: 'use_active_referral',
        expiredReferralHandling: 'ignore',
        autoApproveOnDelivery: true,
      },
    });

    // Active DGOINKS HUB onboarding via exact Hub endpoints
    const hubUser = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Pengelola HUB Bandung',
        email: 'hub-audit20@dgoinks.test',
        phoneWhatsapp: '+628111000003',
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
        ownerName: 'Pengelola HUB Bandung',
        hubName: 'DGOINKS Hub Dago Bandung',
        streetAddress: 'Jl. Ir. H. Juanda No. 100',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        operationalPhone: '+628111000003',
        email: 'hub-audit20@dgoinks.test',
        operatingHours: '08:00 - 17:00 WIB',
        storageCapacityNote: 'Mini warehouse higienis 30m2',
        documentReferences: ['KTP', 'Foto Lokasi Hub'],
        businessSummary: 'Gudang HUB regional Jawa Barat siap kirim, pickup, dan kasir POS.',
        acceptTerms: true,
      },
    });
    assert.equal(hubApply.status, 201, hubApply.rawText);
    const hubAppId = hubApply.data.id ?? hubApply.data.applicationId;

    const hubAppApprove = await apiReq(`/api/admin/applications/${hubAppId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Hub disetujui.' },
    });
    assert.equal(hubAppApprove.status, 200, hubAppApprove.rawText);

    const hubStatus = await apiReq('/api/hub/me/status', { cookie: hubCookie });
    assert.equal(hubStatus.status, 200, hubStatus.rawText);
    hubPartnerId = hubStatus.data.partnerProfile.id;
    hubWarehouseId = hubStatus.data.warehouse.id;

    const hubAct = await apiReq(`/api/enterprise/hubs/${hubPartnerId}/activate`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Aktifkan DGOINKS Hub untuk audit' },
    });
    assert.equal(hubAct.status, 200, hubAct.rawText);

    const hubCfg = await apiReq(`/api/enterprise/hubs/${hubPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        pickupEnabled: true,
        deliveryEnabled: true,
        deliveryTariffMode: 'flat',
        deliveryFlatFeeAmount: 10000,
        deliveryCoverageAreas: ['Bandung', 'Coblong'],
        posEnabled: true,
        cashPaymentEnabled: true,
        isPublicListed: true,
      },
    });
    assert.equal(hubCfg.status, 200, hubCfg.rawText);

    // Configure & verify Hub direct payment profile (bank & QRIS)
    const hubPayCfg = await apiReq('/api/hub/payment-profile', {
      method: 'PUT',
      cookie: hubCookie,
      body: {
        paymentBankName: 'BCA',
        paymentAccountNumber: '1234567890',
        paymentAccountHolder: 'DGOINKS Hub Dago',
        paymentQrisMerchantId: 'QRIS-HUB-BDG',
        paymentQrisPayload: '00020101021126QRISHUBBDG001',
        paymentQrisImageUrl: 'https://example.com/qris-bdg.png',
        paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
        paymentIsPersonalAccount: false,
      },
    });
    assert.equal(hubPayCfg.status, 200, hubPayCfg.rawText);

    const hubPayVerify = await apiReq(`/api/enterprise/hubs/${hubPartnerId}/payment-profile/verify`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'VERIFIED', reason: 'Rekening Hub diverifikasi untuk audit 20 skenario.' },
    });
    assert.equal(hubPayVerify.status, 200, hubPayVerify.rawText);

    // Onboard Affiliate A and Affiliate B
    const affA = await onboardActiveReseller({
      name: 'Rina Affiliate A',
      email: 'aff-a@dgoinks.test',
      phone: '+628123400001',
      storeName: 'Herbal Rina A',
    });
    affACookie = affA.cookie;
    affAUserId = affA.userId;
    affACode = affA.affiliateCode;
    affAMemberId = affA.memberId;

    const affB = await onboardActiveReseller({
      name: 'Budi Affiliate B',
      email: 'aff-b@dgoinks.test',
      phone: '+628123400002',
      storeName: 'Herbal Budi B',
    });
    affBCookie = affB.cookie;
    affBCode = affB.affiliateCode;

    // Create Central Warehouse + Publish Product via Wizard (Scenario 4 regression!)
    const whRes = await apiReq('/api/operations/warehouses', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        code: 'WH-PUSAT-AUDIT20',
        name: 'Gudang Pusat Audit',
        warehouseType: 'main',
        address: 'Jl. Industri No. 1',
        cityProvince: 'Jakarta',
        status: 'active',
      },
    });
    assert.equal(whRes.status, 201, whRes.rawText);
    centralWarehouseId = whRes.data.id;

    // Publish product via /api/admin/pricing/wizard-save WITH affiliateEligible=true default
    const wizRes = await apiReq('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        mode: 'publish',
        name: 'Kapsul Temulawak Audit 20',
        sku: 'DGO-TMW-020',
        slug: wizardSlug,
        sourceType: 'SELF_PRODUCED',
        hpp: {
          enabled: true,
          rawMaterialMainCost: 400000,
          packagingPrimaryCost: 100000,
          batchOutputUnits: 10,
          sellableUnits: 10,
          companyOpsCostPerUnit: 5000,
          hubDistributionCostPerUnit: 2000,
          taxAndTransactionFeePerUnit: 1000,
        },
        pricing: {
          retailPrice: 100000,
          hubPrice: 78000,
          affiliateEligible: true,
          commissionRateBps: 500,
        },
      },
    });
    assert.equal(wizRes.status, 201, wizRes.rawText);
    wizardProductId = wizRes.data.id ?? wizRes.data.productId;

    const db = getDb()!;
    const [wizProd] = await db.select().from(products).where(eq(products.id, wizardProductId)).limit(1);
    assert.equal(wizProd.affiliateEligible, true, 'Wizard-published new product must save affiliateEligible=true');
    assert.equal(wizProd.commissionEligibilityStatus, 'eligible');

    const varRes = await apiReq(`/api/operations/products/${wizardProductId}/variants`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { sku: 'DGO-TMW-020-60', variantName: 'Botol 60 Kapsul', status: 'active' },
    });
    assert.equal(varRes.status, 201, varRes.rawText);
    wizardVariantId = varRes.data.id;

    // Stock Central Warehouse & HUB Warehouse
    await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId: centralWarehouseId,
        productId: wizardProductId,
        variantId: wizardVariantId,
        movementType: 'adjustment_increase',
        quantity: 100,
        reason: 'Stok awal audit 20 skenario',
      },
    });
    await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId: hubWarehouseId,
        productId: wizardProductId,
        variantId: wizardVariantId,
        movementType: 'adjustment_increase',
        quantity: 100,
        reason: 'Stok HUB Bandung untuk audit 20 skenario',
      },
    });
  });

  test('Scenarios 1-3 & 13 & 20b: WhatsApp /api/r/:code, open-redirect defense, multi-page attribution, and A -> B -> A switching', async () => {
    const waRedir = await apiReq(`/api/r/${encodeURIComponent(affACode)}?to=https://evil.example/phish`, {
      redirect: 'manual',
    });
    assert.equal(waRedir.status, 302, waRedir.rawText);
    const location = waRedir.res.headers.get('location') ?? '';
    assert.equal(location.startsWith('/'), true, `Must sanitize external redirect, got: ${location}`);
    assert.equal(location.includes('evil.example'), false);

    let cookieJar = mergeCookies(waRedir.allCookies);
    let statusRes = await apiReq('/api/affiliate/attribution-status', { cookie: cookieJar });
    assert.equal(statusRes.data.attributed, true);
    assert.equal(statusRes.data.affiliateCode, affACode);

    // Scenario 13: Switch A -> B -> A (last_click must honor final click A!)
    const clickB = await apiReq('/api/affiliate/click', {
      method: 'POST',
      cookie: cookieJar,
      body: { code: affBCode, targetPath: `/#products?ref=${affBCode}` },
    });
    assert.equal(clickB.status, 200);
    assert.equal(clickB.data.affiliateCode, affBCode);
    cookieJar = mergeCookies(cookieJar, clickB.allCookies);

    statusRes = await apiReq('/api/affiliate/attribution-status', { cookie: cookieJar });
    assert.equal(statusRes.data.affiliateCode, affBCode);

    const clickBackA = await apiReq('/api/affiliate/click', {
      method: 'POST',
      cookie: cookieJar,
      body: { code: affACode, targetPath: `/product/${wizardSlug}` },
    });
    assert.equal(clickBackA.status, 200);
    assert.equal(clickBackA.data.affiliateCode, affACode);
    cookieJar = mergeCookies(cookieJar, clickBackA.allCookies);

    statusRes = await apiReq('/api/affiliate/attribution-status', { cookie: cookieJar });
    assert.equal(statusRes.data.attributed, true);
    assert.equal(statusRes.data.affiliateCode, affACode);
  });

  test('Scenarios 4-9 & 12: Guest Checkout -> HUB Delivery Fulfillment -> Payment Verify -> Auto-Approve -> Payout Paid + No Double Commission & Untouched Hub Margin', async () => {
    const clickA = await apiReq('/api/affiliate/click', {
      method: 'POST',
      body: { code: affACode, targetPath: '/products' },
    });
    assert.equal(clickA.status, 200);
    const guestCookies = mergeCookies(clickA.allCookies);

    // Guest checks out 2x Rp100.000 = Rp200.000 via DGOINKS HUB Delivery (+Rp10.000 shipping)
    const ordRes = await apiReq('/api/orders', {
      method: 'POST',
      cookie: guestCookies,
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'sari-guest@dgoinks.test',
        guestShipping: {
          recipientName: 'Ibu Sari Tamu',
          phoneWhatsapp: '+628199900011',
          streetLine: 'Jl. Merdeka No. 12',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        paymentMethod: 'bank_transfer',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 2 }],
      },
    });
    assert.equal(ordRes.status, 201, ordRes.rawText);
    hubGuestOrderId = ordRes.data.order.id;
    const hubGuestOrderNumber = ordRes.data.order.orderNumber;
    assert.equal(ordRes.data.order.affiliateCode, affACode);
    assert.equal(ordRes.data.order.fulfillmentPartnerId, hubPartnerId);

    // Guest submits payment reference & HUB verifies payment
    const proofRes = await apiReq('/api/orders/track/payment-reference', {
      method: 'PATCH',
      body: {
        orderNumber: hubGuestOrderNumber,
        contact: '+628199900011',
        paymentReference: 'TRX-HUB-01',
      },
    });
    assert.equal(proofRes.status, 200, proofRes.rawText);

    const verifyRes = await apiReq(`/api/hub/orders/${hubGuestOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Mutasi HUB valid' },
    });
    assert.equal(verifyRes.status, 200, verifyRes.rawText);

    // Scenario 12: Trigger evaluate endpoint again (duplicate check -> 0 extra commission)
    const dupEval = await apiReq(
      `/api/enterprise/finance/commissions/evaluate/${hubGuestOrderId}`,
      {
        method: 'POST',
        cookie: superAdminCookie,
      }
    );
    assert.equal(dupEval.status, 200, dupEval.rawText);
    assert.equal(dupEval.data.createdCount, 0);

    const db = getDb()!;
    let [comm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, hubGuestOrderId));
    assert.ok(comm, 'Commission record must be created upon payment verification');
    assert.equal(comm.status, 'pending_review');
    assert.equal(comm.eligibleBaseAmount, 200000);
    assert.equal(comm.commissionAmount, 10000); // 5% of 200,000 (shipping 10k excluded)

    // Mark delivered via fulfillment endpoint -> autoApproveOnDelivery turns Pending -> Approved (credited)
    const deliv = await apiReq(`/api/operations/orders/${hubGuestOrderId}/fulfillments`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId: hubWarehouseId,
        courierName: 'Kurir HUB',
        trackingNumber: 'HUB-DELIV-01',
        status: 'delivered',
      },
    });
    assert.equal(deliv.status, 201, deliv.rawText);

    [comm] = await db.select().from(commissionRecords).where(eq(commissionRecords.id, comm.id));
    assert.equal(comm.status, 'credited', 'Delivered order must auto-approve & credit wallet');

    // Verify HUB gross margin was NOT deducted for Affiliate commission!
    const itemsRows = await db.select().from(orderItems).where(eq(orderItems.orderId, hubGuestOrderId));
    assert.equal(itemsRows[0].hubPurchaseCostSnapshot, 78000 * 2);
    assert.equal(itemsRows[0].hubGrossMarginSnapshot, (100000 - 78000) * 2);

    // Scenario 9: Affiliate requests payout & Finance approves -> marks Paid!
    const payoutReq = await apiReq('/api/affiliate/payouts', {
      method: 'POST',
      cookie: affACookie,
      body: {
        requestedAmount: 10000,
        bankName: 'BCA',
        bankAccountNumber: '8880001112',
        bankAccountHolder: 'Rina Affiliate A',
        notes: 'Tarik komisi pertama',
      },
    });
    assert.equal(payoutReq.status, 201, payoutReq.rawText);

    const queue = await apiReq('/api/enterprise/finance/affiliate-payouts', { cookie: financeCookie });
    assert.equal(queue.status, 200, queue.rawText);
    const payoutRow = queue.data.items.find((p: any) => p.payoutNumber === payoutReq.data.payoutNumber);
    assert.ok(payoutRow, 'Submitted payout must appear in finance queue');

    const appPayout = await apiReq(`/api/enterprise/finance/affiliate-payouts/${payoutRow.id}/process`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'approved', notes: 'Disetujui untuk transfer' },
    });
    assert.equal(appPayout.status, 200, appPayout.rawText);

    const markPaid = await apiReq(`/api/enterprise/finance/affiliate-payouts/${payoutRow.id}/process`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'paid', paymentReference: 'BCA-TRF-9988', notes: 'Sudah ditransfer' },
    });
    assert.equal(markPaid.status, 200, markPaid.rawText);

    const affOvAfterPaid = await apiReq('/api/affiliate/overview', { cookie: affACookie });
    assert.equal(affOvAfterPaid.status, 200, affOvAfterPaid.rawText);
    assert.equal(affOvAfterPaid.data.profile.availableForPayout, 0);
    assert.equal(affOvAfterPaid.data.commissions[0].canonicalStatus, 'Paid');
  });

  test('Scenarios 6, 7b, 8b, 12b, 16: Member Checkout, HUB POS Order, HUB Payment Webhook + Duplicate Idempotency, & Cumulative 2nd Order', async () => {
    // Scenario 6: Member signs up via Affiliate A's Member ID and places an order fulfilled by HUB
    authRateLimiters.register.reset();
    const memReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Pelanggan Member Andi',
        email: 'andi-mem@dgoinks.test',
        phoneWhatsapp: '+628177700011',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
        referralMemberId: affAMemberId,
      },
    });
    assert.equal(memReg.status, 201, memReg.rawText);

    const memOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: memReg.cookie,
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        paymentMethod: 'qris_manual',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 1 }],
      },
    });
    assert.equal(memOrd.status, 201, memOrd.rawText);
    webhookOrderId = memOrd.data.order.id;

    // Scenario 8b & 12b: Pay via Hub Webhook & send duplicate webhook immediately
    const webhookPayload = {
      orderId: webhookOrderId,
      orderNumber: memOrd.data.order.orderNumber,
      hubPartnerId,
      status: 'PAID',
      amount: 100000,
      externalTransactionId: `EXT-WH-${Date.now()}`,
      idempotencyKey: `IDEMP-WH-${Date.now()}`,
      providerKey: 'qris_hub_gateway',
    };
    const rawWebhookJson = JSON.stringify(webhookPayload);
    const sig = crypto
      .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!)
      .update(rawWebhookJson, 'utf8')
      .digest('hex');

    const wh1 = await apiReq('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': `sha256=${sig}` },
      body: rawWebhookJson,
    });
    assert.equal(wh1.status, 200, wh1.rawText);

    const wh2 = await apiReq('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': `sha256=${sig}` },
      body: rawWebhookJson,
    });
    assert.equal(wh2.status, 200, wh2.rawText);

    const db = getDb()!;
    const memComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, webhookOrderId));
    assert.equal(memComms.length, 1, 'Duplicate webhook must never create duplicate commission');
    assert.equal(memComms[0].commissionAmount, 5000);

    // Scenario 7b & 16: POS DGOINKS HUB counter sale with Affiliate A code -> immediately completed & credited!
    const posRes = await apiReq('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        buyerType: 'guest_customer',
        buyerName: 'Walk-in POS Dewi',
        buyerPhone: '+628177788899',
        fulfillmentKind: 'direct_sale',
        paymentMethod: 'cash',
        cashReceivedAmount: 200000,
        affiliateCode: affACode,
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 2 }],
      },
    });
    assert.equal(posRes.status, 201, posRes.rawText);
    posOrderId = posRes.data.transaction?.orderId ?? posRes.data.order?.id;
    assert.ok(posOrderId, posRes.rawText);

    const [posComm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, posOrderId));
    assert.ok(posComm, 'POS transaction with Affiliate code must create commission');
    assert.equal(posComm.status, 'credited', 'Completed POS pickup must auto-credit immediately');
    assert.equal(posComm.commissionAmount, 10000);

    const [posTxRow] = await db
      .select()
      .from(hubPosTransactions)
      .where(eq(hubPosTransactions.orderId, posOrderId));
    assert.ok(posTxRow);
    assert.equal(posTxRow.totalAmount, 200000);
  });

  test('Scenarios 10 & 11: Order Cancellation reverses credited commission; Partial Return pro-rates commission & wallet ledger', async () => {
    const db = getDb()!;

    // Scenario 10: Create paid + delivered order -> credited Rp5.000 -> cancel -> reversed!
    const clickA = await apiReq('/api/affiliate/click', {
      method: 'POST',
      body: { code: affACode, targetPath: '/' },
    });
    const ordCancel = await apiReq('/api/orders', {
      method: 'POST',
      cookie: mergeCookies(clickA.allCookies),
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'batal-cust@dgoinks.test',
        guestShipping: {
          recipientName: 'Batal Order Customer',
          phoneWhatsapp: '+628155500011',
          streetLine: 'Jl. Diponegoro No. 5',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        paymentMethod: 'bank_transfer',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 1 }],
      },
    });
    assert.equal(ordCancel.status, 201, ordCancel.rawText);
    cancelOrderId = ordCancel.data.order.id;

    const verCancelRes = await apiReq(`/api/hub/orders/${cancelOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Paid before cancel' },
    });
    assert.equal(verCancelRes.status, 200, verCancelRes.rawText);

    let [cancelComm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, cancelOrderId));
    assert.ok(cancelComm);

    const approveBeforeCancel = await apiReq(`/api/enterprise/finance/commissions/${cancelComm.id}/decision`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', notes: 'Disetujui sebelum uji pembatalan pesanan' },
    });
    assert.equal(approveBeforeCancel.status, 200, approveBeforeCancel.rawText);

    [cancelComm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, cancelOrderId));
    assert.equal(cancelComm.status, 'credited');

    const doCancel = await apiReq(`/api/operations/orders/${cancelOrderId}/status`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { orderStatus: 'cancelled', reason: 'Pelanggan membatalkan pesanan' },
    });
    assert.equal(doCancel.status, 200, doCancel.rawText);

    [cancelComm] = await db.select().from(commissionRecords).where(eq(commissionRecords.id, cancelComm.id));
    assert.equal(cancelComm.status, 'reversed');

    const revLedger = await db
      .select()
      .from(walletLedger)
      .where(eq(walletLedger.referenceId, cancelComm.id));
    assert.equal(
      revLedger.some((l) => l.transactionType === 'COMMISSION_REVERSAL' && l.amount === 5000),
      true
    );

    // Scenario 11: Partial return on 2-qty order (Rp200.000 -> 1 unit returned -> commission Rp10.000 -> Rp5.000)
    const ordPart = await apiReq('/api/orders', {
      method: 'POST',
      cookie: mergeCookies(clickA.allCookies),
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'retur-sebagian@dgoinks.test',
        guestShipping: {
          recipientName: 'Retur Sebagian Customer',
          phoneWhatsapp: '+628155500022',
          streetLine: 'Jl. Sudirman No. 18',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        paymentMethod: 'bank_transfer',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 2 }],
      },
    });
    assert.equal(ordPart.status, 201, ordPart.rawText);
    partialReturnOrderId = ordPart.data.order.id;

    const partItems = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, partialReturnOrderId));
    partialReturnOrderItemId = partItems[0].id;

    const verPartRes = await apiReq(`/api/hub/orders/${partialReturnOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Paid for partial return' },
    });
    assert.equal(verPartRes.status, 200, verPartRes.rawText);

    const fulPartRes = await apiReq(`/api/operations/orders/${partialReturnOrderId}/fulfillments`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId: hubWarehouseId,
        courierName: 'JNE',
        trackingNumber: 'JNE-PART-01',
        status: 'delivered',
      },
    });
    assert.equal(fulPartRes.status, 201, fulPartRes.rawText);

    const retId = crypto.randomUUID();
    await db.insert(returns).values({
      id: retId,
      returnNumber: `RET-AUDIT-${Date.now()}`,
      orderId: partialReturnOrderId,
      warehouseId: hubWarehouseId,
      status: 'completed',
      reason: 'Kemasan 1 botol penyok',
    });
    await db.insert(returnItems).values({
      id: crypto.randomUUID(),
      returnId: retId,
      orderItemId: partialReturnOrderItemId,
      productId: wizardProductId,
      variantId: wizardVariantId,
      quantityRequested: 1,
      quantityApprovedRestock: 1,
      quantityDamaged: 0,
      conditionStatus: 'restocked',
    });

    const adjResult = await adjustOrderCommissionsOnReturn(
      db,
      partialReturnOrderId,
      retId,
      [{ orderItemId: partialReturnOrderItemId, quantityRequested: 1, quantityApprovedRestock: 1 }],
      null,
      'Retur 1 dari 2 unit'
    );
    assert.equal(adjResult.adjustedCount, 1);

    const [partComm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, partialReturnOrderId));
    assert.equal(partComm.eligibleBaseAmount, 100000);
    assert.equal(partComm.commissionAmount, 5000);
    assert.equal(partComm.refundedAmount, 100000);
  });

  test('Scenarios 14, 15, 19 & 20a: Direct purchase = Rp0, Inactive Affiliate = Rp0, Self-Referral Email/Phone blocked, & Active Affiliate without partnerProfiles succeeds', async () => {
    const db = getDb()!;

    // Scenario 14: Direct customer order without referral -> 0 commission
    const directOrd = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'direct-buyer@dgoinks.test',
        guestShipping: {
          recipientName: 'Pembeli Direct',
          phoneWhatsapp: '+628166600001',
          streetLine: 'Jl. Gatot Subroto No. 3',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        paymentMethod: 'bank_transfer',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 1 }],
      },
    });
    assert.equal(directOrd.status, 201, directOrd.rawText);
    await apiReq(`/api/hub/orders/${directOrd.data.order.id}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Direct paid' },
    });
    const directComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, directOrd.data.order.id));
    assert.equal(directComms.length, 0);

    // Scenario 20a: Self-referral via logged-in click, matching email, and normalized phone (08... vs +628...)
    const selfClick = await apiReq('/api/affiliate/click', {
      method: 'POST',
      cookie: affACookie,
      body: { code: affACode, targetPath: '/' },
    });
    assert.equal(selfClick.data.selfReferralBlocked, true);
    assert.equal(selfClick.data.attributed, false);

    const selfGuestEmailOrder = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'AFF-A@dgoinks.test',
        guestShipping: {
          recipientName: 'Fake Guest Same Email',
          phoneWhatsapp: '+628999888777',
          streetLine: 'Jl. Kebon Jeruk No. 9',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        affiliateCode: affACode,
        paymentMethod: 'bank_transfer',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 1 }],
      },
    });
    assert.equal(selfGuestEmailOrder.status, 201, selfGuestEmailOrder.rawText);
    assert.equal(
      selfGuestEmailOrder.data.order.affiliateCode,
      null,
      'Matching email guest self-referral must be stripped'
    );

    const selfGuestPhoneOrder = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'other@dgoinks.test',
        guestShipping: {
          recipientName: 'Fake Guest Same Phone',
          phoneWhatsapp: '08123400001',
          streetLine: 'Jl. Kebon Jeruk No. 10',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        affiliateCode: affACode,
        paymentMethod: 'bank_transfer',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 1 }],
      },
    });
    assert.equal(selfGuestPhoneOrder.status, 201, selfGuestPhoneOrder.rawText);
    assert.equal(
      selfGuestPhoneOrder.data.order.affiliateCode,
      null,
      'Matching phone guest self-referral must be stripped'
    );

    // Scenario 15: Inactive/Suspended Affiliate B earns Rp0
    await db
      .update(affiliateProfiles)
      .set({ activationStatus: 'SUSPENDED' })
      .where(eq(affiliateProfiles.affiliateCode, affBCode));

    const suspendedOrder = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'susp-cust@dgoinks.test',
        guestShipping: {
          recipientName: 'Pembeli Suspended Link',
          phoneWhatsapp: '+628144400011',
          streetLine: 'Jl. Asia Afrika No. 4',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        affiliateCode: affBCode,
        paymentMethod: 'bank_transfer',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 1 }],
      },
    });
    assert.equal(suspendedOrder.status, 201, suspendedOrder.rawText);
    assert.equal(suspendedOrder.data.order.affiliateCode, null);

    // Scenario 19: Active affiliate WITHOUT legacy partnerProfiles row still receives commission!
    const bareAff = await onboardActiveReseller({
      name: 'Aff Tanpa Partner Row',
      email: 'bare-aff@dgoinks.test',
      phone: '+628133300055',
      storeName: 'Bare Store',
    });
    await db.delete(partnerProfiles).where(eq(partnerProfiles.userId, bareAff.userId));

    const bareOrd = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubPartnerId,
        warehouseId: hubWarehouseId,
        guestEmail: 'bare-buyer@dgoinks.test',
        guestShipping: {
          recipientName: 'Pembeli Bare Aff',
          phoneWhatsapp: '+628133399900',
          streetLine: 'Jl. Dago No. 21',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        affiliateCode: bareAff.affiliateCode,
        paymentMethod: 'bank_transfer',
        items: [{ productId: wizardProductId, variantId: wizardVariantId, quantity: 1 }],
      },
    });
    assert.equal(bareOrd.status, 201, bareOrd.rawText);
    await apiReq(`/api/hub/orders/${bareOrd.data.order.id}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify', reason: 'Paid for bare affiliate' },
    });
    const bareComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, bareOrd.data.order.id));
    assert.equal(
      bareComms.length,
      1,
      'Commission Engine must lazily provision partner_profiles & record commission'
    );
    assert.equal(bareComms[0].commissionAmount, 5000);
  });

  test('Scenarios 17 & 18: Historical Dry-Run Preview (11 columns, zero writes), Non-Super-Admin 403 block, & Super Admin Idempotent Approval', async () => {
    const db = getDb()!;

    histOrderWebsiteId = crypto.randomUUID();
    histOrderPosId = crypto.randomUUID();

    await db.insert(orders).values([
      {
        id: histOrderWebsiteId,
        orderNumber: 'DGK-HIST-WEB-01',
        buyerUserId: null,
        guestName: 'Historical Guest Web',
        guestEmail: 'hist-web@dgoinks.test',
        guestPhone: '+628188800011',
        warehouseId: centralWarehouseId,
        fulfillmentPartnerId: null,
        fulfillmentLocationLabel: 'Gudang Pusat Audit',
        orderChannel: 'direct',
        orderStatus: 'completed',
        subtotalAmount: 100000,
        shippingCostAmount: 12000,
        discountAmount: 0,
        totalAmount: 112000,
        currency: 'IDR',
        affiliateCode: affACode,
        affiliateUserId: affAUserId,
        customerType: 'guest',
      },
      {
        id: histOrderPosId,
        orderNumber: 'DGK-HIST-POS-02',
        buyerUserId: null,
        guestName: 'Historical POS Hub Buyer',
        guestEmail: null,
        guestPhone: '+628188800022',
        warehouseId: hubWarehouseId || centralWarehouseId,
        fulfillmentPartnerId: hubPartnerId,
        fulfillmentLocationLabel: 'DGOINKS Hub Dago Bandung',
        orderChannel: 'hub_pos',
        orderStatus: 'completed',
        subtotalAmount: 200000,
        shippingCostAmount: 0,
        discountAmount: 20000,
        totalAmount: 180000,
        currency: 'IDR',
        affiliateCode: affACode,
        affiliateUserId: affAUserId,
        customerType: 'guest',
      },
    ]);

    await db.insert(orderItems).values([
      {
        id: crypto.randomUUID(),
        orderId: histOrderWebsiteId,
        productId: wizardProductId,
        variantId: wizardVariantId,
        productNameSnapshot: 'Kapsul Temulawak Audit 20',
        unitPriceAmount: 100000,
        quantity: 1,
        lineTotalAmount: 100000,
        affiliateEligibleSnapshot: true,
        commissionRateBpsSnapshot: 500,
      },
      {
        id: crypto.randomUUID(),
        orderId: histOrderPosId,
        productId: wizardProductId,
        variantId: wizardVariantId,
        productNameSnapshot: 'Kapsul Temulawak Audit 20',
        unitPriceAmount: 100000,
        quantity: 2,
        lineTotalAmount: 200000,
        affiliateEligibleSnapshot: true,
        commissionRateBpsSnapshot: 500,
      },
    ]);

    await db.insert(payments).values([
      {
        id: crypto.randomUUID(),
        orderId: histOrderWebsiteId,
        paymentMethod: 'bank_transfer',
        amountPaid: 112000,
        paymentStatus: 'paid',
        paidAt: '2026-12-05T08:00:00.000Z',
        recipientType: 'hq',
      },
      {
        id: crypto.randomUUID(),
        orderId: histOrderPosId,
        paymentMethod: 'cash',
        amountPaid: 180000,
        paymentStatus: 'paid',
        paidAt: '2026-12-06T09:00:00.000Z',
        recipientType: 'dgoinks_hub',
        recipientPartnerId: hubPartnerId,
      },
    ]);

    const commCountBeforeDryRun = (await db.select().from(commissionRecords)).length;

    const previewRes = await apiReq('/api/enterprise/finance/affiliate-reconciliation/preview', {
      cookie: superAdminCookie,
    });
    assert.equal(previewRes.status, 200, previewRes.rawText);
    assert.equal(previewRes.data.dryRun, true);
    assert.equal(previewRes.data.canApprovePosting, true);

    const webCandidate = previewRes.data.items.find((r: any) => r.orderId === histOrderWebsiteId);
    const posCandidate = previewRes.data.items.find((r: any) => r.orderId === histOrderPosId);
    assert.ok(webCandidate && posCandidate, 'Both historical orders must appear in dry-run preview');

    for (const key of [
      'orderId',
      'orderNumber',
      'transactionDate',
      'customerType',
      'fulfillmentHub',
      'affiliateCode',
      'affiliateName',
      'eligibleProductsSummary',
      'netEligibleBaseAmount',
      'commissionRateLabel',
      'expectedCommissionAmount',
    ]) {
      assert.ok(
        webCandidate[key] !== undefined && webCandidate[key] !== '',
        `Missing 11-column field: ${key}`
      );
    }
    assert.equal(webCandidate.netEligibleBaseAmount, 100000);
    assert.equal(webCandidate.expectedCommissionAmount, 5000);
    assert.equal(posCandidate.netEligibleBaseAmount, 180000);
    assert.equal(posCandidate.expectedCommissionAmount, 9000);

    const commCountAfterDryRun = (await db.select().from(commissionRecords)).length;
    assert.equal(commCountAfterDryRun, commCountBeforeDryRun, 'Dry-run MUST NOT mutate database');

    const nonSuperAdminApprove = await apiReq('/api/enterprise/finance/affiliate-reconciliation/approve', {
      method: 'POST',
      cookie: financeCookie,
      body: {
        confirmApproval: true,
        auditReason: 'Attempt without super admin',
        orderIds: [histOrderWebsiteId, histOrderPosId],
      },
    });
    assert.equal(nonSuperAdminApprove.status, 403);

    const approve1 = await apiReq('/api/enterprise/finance/affiliate-reconciliation/approve', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        confirmApproval: true,
        auditReason: 'Pemulihan komisi historis pasca audit menyeluruh',
        orderIds: [histOrderWebsiteId, histOrderPosId],
      },
    });
    assert.equal(approve1.status, 200, approve1.rawText);
    assert.equal(approve1.data.postedCount, 2);
    assert.equal(approve1.data.totalPostedAmount, 14000);

    const histComms = await db
      .select()
      .from(commissionRecords)
      .where(and(eq(commissionRecords.partnerUserId, affAUserId), eq(commissionRecords.status, 'credited')));
    assert.equal(
      histComms.some((c) => c.sourceOrderId === histOrderWebsiteId && c.commissionAmount === 5000),
      true
    );
    assert.equal(
      histComms.some((c) => c.sourceOrderId === histOrderPosId && c.commissionAmount === 9000),
      true
    );

    const approve2 = await apiReq('/api/enterprise/finance/affiliate-reconciliation/approve', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        confirmApproval: true,
        auditReason: 'Re-run idempotency test',
        orderIds: [histOrderWebsiteId, histOrderPosId],
      },
    });
    assert.equal(approve2.status, 200);
    assert.equal(approve2.data.postedCount, 0);
    assert.equal(approve2.data.totalPostedAmount, 0);
  });
});
