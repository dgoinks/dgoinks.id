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
import { commissionRecords, orders, products } from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-aff-pol-${process.pid}-${Date.now()}.db`);

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;

function extractCookieHeader(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=[^;]+`));
  return match ? match[0] : '';
}

async function apiReq(
  route: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
  } = {}
): Promise<{ status: number; res: Response; data: any; rawText: string; cookie: string }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
  };

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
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
    cookie: extractCookieHeader(res),
  };
}

describe('DGOINKS Official Affiliate Commission Policy & Customer Isolation E2E Tests', () => {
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

  let superAdminCookie = '';
  let financeCookie = '';
  let affiliateCookie = '';
  let affiliateCode = '';
  let customerCookie = '';
  let customerUserId = '';
  let warehouseId = '';
  let eligibleProductId = '';
  let eligibleVariantId = '';
  let ineligibleProductId = '';
  let ineligibleVariantId = '';
  let firstOrderId = '';
  let firstCommissionId = '';
  let reversibleOrderId = '';

  test('1. Setup Super Admin, Finance Officer, Active Affiliate Reseller, Pure Customer, & Default 5% Policy Config', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const sa = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Kebijakan Komisi',
        email: 'sa-policy@dgoinks.test',
        phoneWhatsapp: '+628112200100',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(sa.status, 201, sa.rawText);
    superAdminCookie = sa.cookie;

    // Finance officer
    const fin = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Finance Officer Kebijakan',
        email: 'fin-policy@dgoinks.test',
        phoneWhatsapp: '+628112200200',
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
        reason: 'Assign finance officer for Affiliate commission policy E2E test',
      },
    });
    assert.equal(assignFin.status, 200, assignFin.rawText);

    // Affiliate Reseller user
    const affReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Siti Affiliate Resmi',
        email: 'aff-policy@dgoinks.test',
        phoneWhatsapp: '+628112200300',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(affReg.status, 201, affReg.rawText);
    affiliateCookie = affReg.cookie;

    // Apply as Reseller (with Rp50.000 registration fee, which must NEVER earn affiliate commission)
    const applyRes = await apiReq('/api/partnership/applications', {
      method: 'POST',
      cookie: affiliateCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Siti Affiliate Resmi',
        companyOrStoreName: 'Gerai Alami Siti',
        phoneWhatsapp: '+628112200300',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        businessSummary: 'Penjualan produk alami DGOINKS resmi ke pelanggan sekitar.',
      },
    });
    assert.equal(applyRes.status, 201, applyRes.rawText);
    const appId = applyRes.data.item.id;
    assert.equal(applyRes.data.item.registrationFeeAmount, 50000);

    const agreeRes = await apiReq(`/api/partnership/applications/${appId}/agreement`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { accepted: true, signatureText: 'Siti Affiliate Resmi' },
    });
    assert.equal(agreeRes.status, 200, agreeRes.rawText);

    const submitApp = await apiReq(`/api/partnership/applications/${appId}/submit`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: {},
    });
    assert.equal(submitApp.status, 200, submitApp.rawText);

    const initApprove = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'initial_approve', reason: 'Persetujuan awal valid untuk uji kebijakan komisi.' },
    });
    assert.equal(initApprove.status, 200, initApprove.rawText);

    const initPay = await apiReq(`/api/partnership/applications/${appId}/payment/initiate`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    assert.ok(initPay.status === 200 || initPay.status === 201, initPay.rawText);

    const proofRes = await apiReq(`/api/partnership/applications/${appId}/payment/proof`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { gatewayReference: 'QRIS-50K-POL', proofNotes: 'Lunas Rp50.000' },
    });
    assert.equal(proofRes.status, 200, proofRes.rawText);

    const verifyPay = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'verify_payment', reason: 'Mutasi QRIS Rp50.000 valid.' },
    });
    assert.equal(verifyPay.status, 200, verifyPay.rawText);

    const approveApp = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'activate', reason: 'Disetujui dan diaktifkan dalam uji kebijakan komisi resmi.' },
    });
    assert.equal(approveApp.status, 200, approveApp.rawText);

    // Pure customer user
    authRateLimiters.register.reset();
    const custReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Budi Pelanggan Murni',
        email: 'cust-policy@dgoinks.test',
        phoneWhatsapp: '+628112200400',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(custReg.status, 201, custReg.rawText);
    customerCookie = custReg.cookie;
    customerUserId = custReg.data.user.id;

    // Verify seeded corporate default policy is active at 5% (500 bps)
    const cfg = await apiReq('/api/enterprise/finance/affiliate-policy-config', {
      cookie: superAdminCookie,
    });
    assert.equal(cfg.status, 200, cfg.rawText);
    assert.equal(cfg.data.defaultRateBps, 500);
    assert.equal(cfg.data.defaultRatePercent, 5);
    assert.equal(cfg.data.calculationBasis, 'net_eligible_product_sales');
    assert.equal(cfg.data.officialPolicy?.policyStatus, 'active');

    // Confirm affiliate overview & code + zero commissions on Rp50k fee
    const affOverview = await apiReq('/api/affiliate/overview', { cookie: affiliateCookie });
    assert.equal(affOverview.status, 200, affOverview.rawText);
    affiliateCode = affOverview.data.profile.affiliateCode;
    assert.ok(affiliateCode.startsWith('DGA-'));
    assert.equal(affOverview.data.commissions.length, 0);
  });

  test('2. Pure Customer Isolation: Allowed Customer Portal Overview, Denied Affiliate Virtual Office API (403)', async () => {
    const portalRes = await apiReq('/api/portal/overview', { cookie: customerCookie });
    assert.equal(portalRes.status, 200, portalRes.rawText);
    assert.equal(portalRes.data.user.id, customerUserId);

    const affDenied = await apiReq('/api/affiliate/overview', { cookie: customerCookie });
    assert.equal(affDenied.status, 403);
  });

  test('3. Product Eligibility & Margin Safeguard: Default Not-Configured, Rejects Missing HPP / Negative Margin, Accepts Verified Margin', async () => {
    const db = getDb()!;

    const wh = await apiReq('/api/operations/warehouses', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        code: 'WHPOLJKT',
        name: 'Gudang Policy Test',
        warehouseType: 'main',
        address: 'Jl. Kemang Raya No. 12',
        cityProvince: 'Jakarta Selatan, DKI Jakarta',
        status: 'active',
      },
    });
    assert.equal(wh.status, 201, wh.rawText);
    warehouseId = wh.data.id;

    // Creating product without affiliate fields defaults to affiliateEligible: false & not_configured
    const prodDefault = await apiReq('/api/operations/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Sabun Herbal Margin Tipis',
        slug: 'sabun-margin-tipis-pol',
        priceAmount: 50000,
        currency: 'IDR',
        status: 'active',
        initialStock: 50,
        warehouseId,
      },
    });
    assert.equal(prodDefault.status, 201, prodDefault.rawText);
    ineligibleProductId = prodDefault.data.id;

    const [ineligDbRow] = await db
      .select()
      .from(products)
      .where(eq(products.id, ineligibleProductId))
      .limit(1);
    assert.equal(Boolean(ineligDbRow.affiliateEligible), false);
    assert.equal(ineligDbRow.commissionEligibilityStatus, 'not_configured');

    // Attempt enabling affiliateEligible without HPP -> rejected (400)
    const failNoHpp = await apiReq(`/api/operations/products/${ineligibleProductId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { affiliateEligible: true },
    });
    assert.equal(failNoHpp.status, 400);

    // Attempt enabling affiliateEligible with HPP >= price - 5% commission -> rejected (400)
    const failLowMargin = await apiReq(`/api/operations/products/${ineligibleProductId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        affiliateEligible: true,
        verifiedHppAmount: 48000, // 50k - 48k - 2.5k = -500 <= 0
      },
    });
    assert.equal(failLowMargin.status, 400);

    // Create eligible product with valid verified HPP (100k price, 60k HPP -> net margin 35k > 0)
    const prodOk = await apiReq('/api/operations/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Madu Hutan Premium 500ml',
        slug: 'madu-hutan-premium-pol',
        priceAmount: 100000,
        verifiedHppAmount: 60000,
        affiliateEligible: true,
        currency: 'IDR',
        status: 'active',
        initialStock: 50,
        warehouseId,
      },
    });
    assert.equal(prodOk.status, 201, prodOk.rawText);
    eligibleProductId = prodOk.data.id;

    const [eligDbRow] = await db
      .select()
      .from(products)
      .where(eq(products.id, eligibleProductId))
      .limit(1);
    assert.equal(Boolean(eligDbRow.affiliateEligible), true);
    assert.equal(eligDbRow.commissionEligibilityStatus, 'eligible');

    // Variants & stock adjustments for variant keys
    const varElig = await apiReq(`/api/operations/products/${eligibleProductId}/variants`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { sku: 'MADUPOL100', variantName: 'Botol 500ml', status: 'active' },
    });
    assert.equal(varElig.status, 201, varElig.rawText);
    eligibleVariantId = varElig.data.id;

    const varInelig = await apiReq(`/api/operations/products/${ineligibleProductId}/variants`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { sku: 'SBNPOL50', variantName: 'Batang 100g', status: 'active' },
    });
    assert.equal(varInelig.status, 201, varInelig.rawText);
    ineligibleVariantId = varInelig.data.id;

    await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId,
        productId: eligibleProductId,
        variantId: eligibleVariantId,
        movementType: 'adjustment_increase',
        quantity: 50,
        reason: 'Stok uji eligible',
      },
    });
    await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId,
        productId: ineligibleProductId,
        variantId: ineligibleVariantId,
        movementType: 'adjustment_increase',
        quantity: 50,
        reason: 'Stok uji ineligible',
      },
    });
  });

  test('4. Net Eligible Calculation (Rp100k -> Rp5k), Excluded Shipping/Service Fees, No Self-Referral, No Double Commission', async () => {
    const db = getDb()!;

    // Self-referral check: Affiliate orders using own code -> ignored (0 attribution)
    const selfOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: affiliateCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode,
        guestShipping: {
          recipientName: 'Siti Affiliate Resmi',
          phoneWhatsapp: '+628112200300',
          streetLine: 'Jl. Dago 50',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(selfOrd.status, 201, selfOrd.rawText);
    assert.equal(selfOrd.data.order.affiliateUserId ?? null, null);

    // Pure customer orders Rp100.000 eligible product with Affiliate code
    const custOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode,
        guestShipping: {
          recipientName: 'Budi Pelanggan Murni',
          phoneWhatsapp: '+628112200400',
          streetLine: 'Jl. Sudirman 1',
          city: 'Jakarta',
          province: 'DKI Jakarta',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(custOrd.status, 201, custOrd.rawText);
    firstOrderId = custOrd.data.order.id;

    // Set shipping = Rp20.000 & serviceFee = Rp5.000 on order before verifying payment
    await db
      .update(orders)
      .set({
        shippingCostAmount: 20000,
        serviceFeeAmount: 5000,
        totalAmount: 125000,
      })
      .where(eq(orders.id, firstOrderId));

    // Verify payment -> must create exact 5% commission on Rp100.000 = Rp5.000, excluding Rp25.000
    const verify1 = await apiReq(`/api/enterprise/orders/${firstOrderId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-NET-01' },
    });
    assert.equal(verify1.status, 200, verify1.rawText);

    // Re-trigger verify-payment idempotently -> must NOT double-create commission
    const verify1Dup = await apiReq(`/api/enterprise/orders/${firstOrderId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-NET-01' },
    });
    assert.equal(verify1Dup.status, 200);

    const comms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, firstOrderId));
    assert.equal(comms.length, 1);
    firstCommissionId = comms[0].id;
    assert.equal(comms[0].eligibleBaseAmount, 100000);
    assert.equal(comms[0].excludedAmount, 25000);
    assert.equal(comms[0].rateBpsApplied, 500);
    assert.equal(comms[0].commissionAmount, 5000);
    assert.equal(comms[0].status, 'pending_review');
  });

  test('5. Ineligible Product Generates Rp0, Mixed Order with Discount Prorates Only Eligible Portion', async () => {
    const db = getDb()!;

    // Ineligible product only -> Rp0 commission
    const ineligOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode,
        guestShipping: {
          recipientName: 'Budi Pelanggan Murni',
          phoneWhatsapp: '+628112200400',
          streetLine: 'Jl. Sudirman 1',
          city: 'Jakarta',
          province: 'DKI Jakarta',
        },
        items: [{ productId: ineligibleProductId, variantId: ineligibleVariantId, quantity: 2 }],
      },
    });
    assert.equal(ineligOrd.status, 201, ineligOrd.rawText);
    const ineligOrdId = ineligOrd.data.order.id;

    await apiReq(`/api/enterprise/orders/${ineligOrdId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-INELIG-01' },
    });

    const ineligComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, ineligOrdId));
    assert.equal(ineligComms.length, 0);

    // Mixed order: 2x eligible (200k) + 2x ineligible (100k) = 300k subtotal; discount 30k -> prorated eligible net = 180k -> 5% = 9k
    const mixedOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode,
        guestShipping: {
          recipientName: 'Budi Pelanggan Murni',
          phoneWhatsapp: '+628112200400',
          streetLine: 'Jl. Sudirman 1',
          city: 'Jakarta',
          province: 'DKI Jakarta',
        },
        items: [
          { productId: eligibleProductId, variantId: eligibleVariantId, quantity: 2 },
          { productId: ineligibleProductId, variantId: ineligibleVariantId, quantity: 2 },
        ],
      },
    });
    assert.equal(mixedOrd.status, 201, mixedOrd.rawText);
    reversibleOrderId = mixedOrd.data.order.id;

    await db
      .update(orders)
      .set({ discountAmount: 30000, shippingCostAmount: 15000, totalAmount: 285000 })
      .where(eq(orders.id, reversibleOrderId));

    await apiReq(`/api/enterprise/orders/${reversibleOrderId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-MIXED-01' },
    });

    const mixedComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, reversibleOrderId));
    assert.equal(mixedComms.length, 1);
    assert.equal(mixedComms[0].eligibleBaseAmount, 180000);
    assert.equal(mixedComms[0].commissionAmount, 9000);
    assert.equal(mixedComms[0].excludedAmount, 100000 + 20000 + 15000);

    // Verify canonical breakdown stored cleanly
    const breakdown = JSON.parse(mixedComms[0].breakdownJson ?? '[]');
    assert.equal(breakdown.length, 2);
    assert.equal(breakdown[0].eligible, true);
    assert.equal(breakdown[1].eligible, false);
  });

  test('6. Order Cancellation/Refund Reverses Credited Commission', async () => {
    const db = getDb()!;
    const revCommsBefore = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, reversibleOrderId));
    const mixedCommId = revCommsBefore[0].id;

    const approveMixed = await apiReq(`/api/enterprise/finance/commissions/${mixedCommId}/decision`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', notes: 'Disetujui sebelum uji pembatalan pesanan.' },
    });
    assert.equal(approveMixed.status, 200, approveMixed.rawText);

    const cancelOrd = await apiReq(`/api/operations/orders/${reversibleOrderId}/status`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { orderStatus: 'cancelled', reason: 'Pelanggan membatalkan pesanan untuk uji reversal komisi' },
    });
    assert.equal(cancelOrd.status, 200, cancelOrd.rawText);

    const revCommsAfter = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.id, mixedCommId));
    assert.equal(revCommsAfter[0].status, 'reversed');
  });

  test('7. Pending Commission Blocked from Payout; Approved -> Payout Request -> Mark Paid with Transfer Ref; Rate Change Preserves History', async () => {
    const db = getDb()!;

    // Seed another paid order of Rp200.000 eligible product -> Rp10.000 commission
    const ord200 = await apiReq('/api/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode,
        guestShipping: {
          recipientName: 'Budi Pelanggan Murni',
          phoneWhatsapp: '+628112200400',
          streetLine: 'Jl. Sudirman 1',
          city: 'Jakarta',
          province: 'DKI Jakarta',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 2 }],
      },
    });
    assert.equal(ord200.status, 201, ord200.rawText);
    const ord200Id = ord200.data.order.id;

    await apiReq(`/api/enterprise/orders/${ord200Id}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-200K-01' },
    });

    const ord200Comms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, ord200Id));
    const comm200Id = ord200Comms[0].id;
    assert.equal(ord200Comms[0].commissionAmount, 10000);

    // Currently Rp5k + Rp10k are Pending -> payout attempt MUST be blocked (0 available)
    const blockedPayout = await apiReq('/api/affiliate/payouts', {
      method: 'POST',
      cookie: affiliateCookie,
      body: {
        requestedAmount: 10000,
        bankName: 'BCA',
        bankAccountNumber: '1122334455',
        bankAccountHolder: 'Siti Affiliate Resmi',
      },
    });
    assert.equal(blockedPayout.status, 400);

    // Approve both Rp5k and Rp10k commissions
    await apiReq(`/api/enterprise/finance/commissions/${firstCommissionId}/decision`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', notes: 'Approve 5k' },
    });
    await apiReq(`/api/enterprise/finance/commissions/${comm200Id}/decision`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', notes: 'Approve 10k' },
    });

    // Now Rp15.000 available -> Affiliate submits payout request for Rp15.000
    const reqPayout = await apiReq('/api/affiliate/payouts', {
      method: 'POST',
      cookie: affiliateCookie,
      body: {
        requestedAmount: 15000,
        bankName: 'BCA',
        bankAccountNumber: '1122334455',
        bankAccountHolder: 'Siti Affiliate Resmi',
      },
    });
    assert.equal(reqPayout.status, 201, reqPayout.rawText);

    // Admin fetches payout queue & approves, then marks Paid without ref (400), then marks Paid with ref (200)
    const queue = await apiReq('/api/enterprise/finance/affiliate-payouts', {
      cookie: financeCookie,
    });
    assert.equal(queue.status, 200, queue.rawText);
    const payoutRow = queue.data.items.find((p: any) => p.payoutNumber === reqPayout.data.payoutNumber);
    assert.ok(payoutRow);

    const appPayout = await apiReq(`/api/enterprise/finance/affiliate-payouts/${payoutRow.id}/process`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'approved', notes: 'Antrean transfer batch sore' },
    });
    assert.equal(appPayout.status, 200, appPayout.rawText);

    const paidNoRef = await apiReq(`/api/enterprise/finance/affiliate-payouts/${payoutRow.id}/process`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'paid', notes: 'Missing ref check' },
    });
    assert.equal(paidNoRef.status, 400);

    const paidOk = await apiReq(`/api/enterprise/finance/affiliate-payouts/${payoutRow.id}/process`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'paid', paymentReference: 'BCA-TRF-888999', notes: 'Transfer selesai' },
    });
    assert.equal(paidOk.status, 200, paidOk.rawText);

    // Confirm Affiliate overview reflects Paid canonicalStatus
    const affAfterPaid = await apiReq('/api/affiliate/overview', { cookie: affiliateCookie });
    assert.equal(affAfterPaid.status, 200);
    const paidComm = affAfterPaid.data.commissions.find((c: any) => c.id === firstCommissionId);
    assert.equal(paidComm.canonicalStatus, 'Paid');
    assert.equal(affAfterPaid.data.profile.availableForPayout, 0);

    // Update corporate default rate from 5% (500 bps) -> 7% (700 bps)
    const updateRate = await apiReq('/api/enterprise/finance/affiliate-policy-config', {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { defaultRateBps: 700 },
    });
    assert.equal(updateRate.status, 200, updateRate.rawText);
    assert.equal(updateRate.data.defaultRateBps, 700);

    // Historical record firstCommissionId MUST remain untouched (500 bps, Rp5.000)
    const histRows = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.id, firstCommissionId));
    assert.equal(histRows[0].rateBpsApplied, 500);
    assert.equal(histRows[0].commissionAmount, 5000);

    // New order placed after rate update uses new default rate 7% -> Rp100.000 -> Rp7.000
    const newRateOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode,
        guestShipping: {
          recipientName: 'Budi Pelanggan Murni',
          phoneWhatsapp: '+628112200400',
          streetLine: 'Jl. Sudirman 1',
          city: 'Jakarta',
          province: 'DKI Jakarta',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(newRateOrd.status, 201, newRateOrd.rawText);
    const newRateOrdId = newRateOrd.data.order.id;

    await apiReq(`/api/enterprise/orders/${newRateOrdId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-7PCT-01' },
    });

    const newRateComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, newRateOrdId));
    assert.equal(newRateComms.length, 1);
    assert.equal(newRateComms[0].rateBpsApplied, 700);
    assert.equal(newRateComms[0].commissionAmount, 7000);
  });
});
