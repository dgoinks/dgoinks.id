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
  affiliateClickEvents,
  commissionRecords,
  orderItems,
  orders,
  walletLedger,
} from '../db/schema';
import {
  AFFILIATE_LEGACY_COOKIE_NAME,
  AFFILIATE_SIGNED_COOKIE_NAME,
  signAffiliateContextPayload,
  verifyAffiliateContextCookie,
} from './affiliateAttributionHelpers';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-guest-aff-${process.pid}-${Date.now()}.db`);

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

async function apiReq(
  route: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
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
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
  };

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    redirect: options.redirect ?? 'follow',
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
    cookie: extractSessionCookie(res),
    allCookies: extractAllCookies(res),
  };
}

describe('DGOINKS Guest & Member Affiliate Attribution + Commission Lifecycle E2E Tests', () => {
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
  let resellerACookie = '';
  let resellerAMemberId = '';
  let resellerACode = '';
  let resellerBCookie = '';
  let resellerBCode = '';
  let warehouseId = '';
  let eligibleProductId = '';
  let eligibleVariantId = '';
  let eligibleProductSlug = 'madu-hutan-guest-test';

  async function onboardActiveReseller(opts: {
    name: string;
    email: string;
    phone: string;
    storeName: string;
  }): Promise<{ cookie: string; memberId: string; affiliateCode: string }> {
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
    const cookie = reg.cookie;
    const memberId = reg.data.user.memberId;

    const appRes = await apiReq('/api/partnership/applications', {
      method: 'POST',
      cookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: opts.name,
        companyOrStoreName: opts.storeName,
        phoneWhatsapp: opts.phone,
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        businessSummary: 'Gerai resmi penjualan produk herbal DGOINKS.',
      },
    });
    assert.equal(appRes.status, 201, appRes.rawText);
    const appId = appRes.data.item.id;

    await apiReq(`/api/partnership/applications/${appId}/agreement`, {
      method: 'POST',
      cookie,
      body: { accepted: true, signatureText: opts.name },
    });
    const submitRes = await apiReq(`/api/partnership/applications/${appId}/submit`, {
      method: 'POST',
      cookie,
      body: {},
    });
    assert.equal(submitRes.status, 200, submitRes.rawText);

    const initApprove = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'initial_approve', reason: 'Persetujuan awal valid untuk uji komisi.' },
    });
    assert.equal(initApprove.status, 200, initApprove.rawText);

    const initPay = await apiReq(`/api/partnership/applications/${appId}/payment/initiate`, {
      method: 'POST',
      cookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    assert.ok(initPay.status === 200 || initPay.status === 201, initPay.rawText);

    const proofRes = await apiReq(`/api/partnership/applications/${appId}/payment/proof`, {
      method: 'POST',
      cookie,
      body: { gatewayReference: `QR-${Date.now()}`, proofNotes: 'Lunas' },
    });
    assert.equal(proofRes.status, 200, proofRes.rawText);

    const verifyPay = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'verify_payment', reason: 'Mutasi QRIS valid.' },
    });
    assert.equal(verifyPay.status, 200, verifyPay.rawText);

    const activate = await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'activate', reason: 'Aktif untuk uji komisi.' },
    });
    assert.equal(activate.status, 200, activate.rawText);

    const ov = await apiReq('/api/affiliate/overview', { cookie });
    assert.equal(ov.status, 200, ov.rawText);
    return {
      cookie,
      memberId,
      affiliateCode: ov.data.profile.affiliateCode,
    };
  }

  test('Setup: Super Admin, Finance Officer, Reseller A, Reseller B, Warehouse & Eligible Product (Rp100.000)', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const sa = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Guest Aff',
        email: 'sa-guestaff@dgoinks.test',
        phoneWhatsapp: '+628115500100',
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
        fullName: 'Finance Guest Aff',
        email: 'fin-guestaff@dgoinks.test',
        phoneWhatsapp: '+628115500200',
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
        reason: 'Assign finance officer for guest affiliate tracking E2E test',
      },
    });
    assert.equal(assignFin.status, 200, assignFin.rawText);

    const resA = await onboardActiveReseller({
      name: 'Siti Reseller A',
      email: 'reseller-a@dgoinks.test',
      phone: '+628115500301',
      storeName: 'Toko Herbal Siti A',
    });
    resellerACookie = resA.cookie;
    resellerAMemberId = resA.memberId;
    resellerACode = resA.affiliateCode;

    const resB = await onboardActiveReseller({
      name: 'Andi Reseller B',
      email: 'reseller-b@dgoinks.test',
      phone: '+628115500302',
      storeName: 'Toko Herbal Andi B',
    });
    resellerBCookie = resB.cookie;
    resellerBCode = resB.affiliateCode;

    const wh = await apiReq('/api/operations/warehouses', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        code: 'WHGAFF01',
        name: 'Gudang Uji Guest Affiliate',
        warehouseType: 'main',
        address: 'Jl. Antasari No. 9',
        cityProvince: 'Jakarta Selatan, DKI Jakarta',
        status: 'active',
      },
    });
    assert.equal(wh.status, 201, wh.rawText);
    warehouseId = wh.data.id;

    const prod = await apiReq('/api/operations/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Madu Hutan Murni 500ml',
        slug: eligibleProductSlug,
        priceAmount: 100000,
        verifiedHppAmount: 60000,
        affiliateEligible: true,
        currency: 'IDR',
        status: 'active',
        initialStock: 100,
        warehouseId,
      },
    });
    assert.equal(prod.status, 201, prod.rawText);
    eligibleProductId = prod.data.id;

    const vRes = await apiReq(`/api/operations/products/${eligibleProductId}/variants`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { sku: 'MADUGFT100', variantName: 'Botol 500ml', status: 'active' },
    });
    assert.equal(vRes.status, 201, vRes.rawText);
    eligibleVariantId = vRes.data.id;

    await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId,
        productId: eligibleProductId,
        variantId: eligibleVariantId,
        movementType: 'adjustment_increase',
        quantity: 100,
        reason: 'Stok awal test guest affiliate',
      },
    });
  });

  test('TEST 1: Unauthenticated Guest via /api/r/:code -> Guest Order -> Pending -> Delivered Auto-Approved -> Paid (Zero Buyer PII)', async () => {
    const db = getDb()!;

    // 1. Generate clean product link for Reseller A
    const linkRes = await apiReq('/api/affiliate/links', {
      method: 'POST',
      cookie: resellerACookie,
      body: { productId: eligibleProductId, title: 'Link Produk Madu' },
    });
    assert.equal(linkRes.status, 201, linkRes.rawText);
    assert.ok(linkRes.data.link);
    assert.ok(
      linkRes.data.link.targetPath.includes(`/product/${eligibleProductSlug}?ref=`)
    );
    const linkCode = linkRes.data.link.linkCode;

    // 2. Unauthenticated Guest opens /api/r/:linkCode -> receives signed cookie & click record
    const clickRes = await apiReq(`/api/r/${encodeURIComponent(linkCode)}`, {
      redirect: 'manual',
    });
    assert.equal(clickRes.status, 302);
    const guestAffiliateCookieHeader = mergeCookies(clickRes.allCookies);
    assert.ok(guestAffiliateCookieHeader.includes(`${AFFILIATE_SIGNED_COOKIE_NAME}=`));
    assert.ok(guestAffiliateCookieHeader.includes(`${AFFILIATE_LEGACY_COOKIE_NAME}=`));

    // Verify Guest can read active attribution banner via /api/affiliate/attribution-status
    const attrStatus = await apiReq('/api/affiliate/attribution-status', {
      cookie: guestAffiliateCookieHeader,
    });
    assert.equal(attrStatus.status, 200);
    assert.equal(attrStatus.data.attributed, true);
    assert.equal(attrStatus.data.affiliateCode, resellerACode);

    // 3. Guest checks out WITHOUT login and WITHOUT even resending affiliateCode in body (cookie carries it)
    const guestEmail = 'tamu-rahasia@contoh.id';
    const guestPhone = '+6281299988877';
    const guestOrder = await apiReq('/api/orders', {
      method: 'POST',
      cookie: guestAffiliateCookieHeader,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        guestEmail,
        guestShipping: {
          recipientName: 'Sari Tamu Pembeli',
          phoneWhatsapp: guestPhone,
          streetLine: 'Jl. Melati No. 88',
          city: 'Surabaya',
          province: 'Jawa Timur',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(guestOrder.status, 201, guestOrder.rawText);
    const orderId = guestOrder.data.order.id;
    const orderNumber = guestOrder.data.order.orderNumber;
    assert.equal(guestOrder.data.order.customerType, 'guest');
    assert.equal(guestOrder.data.order.affiliateCode, resellerACode);
    assert.ok(guestOrder.data.order.affiliateClickId);

    // Exclude shipping (Rp15.000) and serviceFee (Rp2.000) -> only Rp100.000 eligible product
    await db
      .update(orders)
      .set({ shippingCostAmount: 15000, serviceFeeAmount: 2000, totalAmount: 117000 })
      .where(eq(orders.id, orderId));

    // 4. Guest submits transfer reference without logging in
    const payRef = await apiReq('/api/orders/track/payment-reference', {
      method: 'PATCH',
      body: {
        orderNumber,
        contact: guestPhone,
        paymentReference: 'BCA-GUEST-001',
      },
    });
    assert.equal(payRef.status, 200, payRef.rawText);

    // 5. Super Admin verifies payment -> commission created as Pending (pending_review) = Rp5.000
    const verifyRes = await apiReq(`/api/enterprise/orders/${orderId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'BCA-GUEST-001' },
    });
    assert.equal(verifyRes.status, 200, verifyRes.rawText);

    let comms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, orderId));
    assert.equal(comms.length, 1);
    assert.equal(comms[0].customerType, 'guest');
    assert.equal(comms[0].eligibleBaseAmount, 100000);
    assert.equal(comms[0].excludedAmount, 17000);
    assert.equal(comms[0].commissionAmount, 5000);
    assert.equal(comms[0].status, 'pending_review');

    // Reseller VO sees Pending balance Rp5.000 & Guest badge, zero buyer PII
    const voPending = await apiReq('/api/affiliate/overview', { cookie: resellerACookie });
    assert.equal(voPending.status, 200);
    assert.equal(voPending.data.profile.pendingCommissionBalance, 5000);
    assert.equal(voPending.data.profile.availableForPayout, 0);
    assert.equal(voPending.data.orders[0].customerType, 'guest');
    const serializedVo = JSON.stringify(voPending.data);
    assert.equal(serializedVo.includes(guestEmail), false);
    assert.equal(serializedVo.includes(guestPhone), false);
    assert.equal(serializedVo.includes('Sari Tamu Pembeli'), false);

    // 6. Fulfillment transitions to delivered -> autoApproveOnDelivery turns Pending -> Approved (credited)
    const fulRes = await apiReq(`/api/operations/orders/${orderId}/fulfillments`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId,
        courierName: 'JNE',
        trackingNumber: 'JNE-GUEST-01',
        status: 'delivered',
      },
    });
    assert.equal(fulRes.status, 201, fulRes.rawText);

    comms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, orderId));
    assert.equal(comms[0].status, 'credited');
    assert.ok(comms[0].approvedAt);

    // Reseller A now has Rp5.000 available -> wait, min payout is 10.000 so check overview approvedCommissionBalance = 5000
    const voApproved = await apiReq('/api/affiliate/overview', { cookie: resellerACookie });
    assert.equal(voApproved.data.profile.approvedCommissionBalance, 5000);
    assert.equal(voApproved.data.profile.availableForPayout, 5000);
    assert.equal(voApproved.data.commissions[0].canonicalStatus, 'Approved');
    assert.equal(voApproved.data.orders[0].fulfillmentStatus, 'delivered');
  });

  test('TEST 2: Member Previously Referred by Reseller A Buys via Reseller B Link -> Strictly 1 Commission to Reseller B (No Double Commission)', async () => {
    const db = getDb()!;
    authRateLimiters.register.reset();

    // Member signs up with Reseller A's referralMemberId
    const memReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Dewi Member Loyal',
        email: 'dewi-member@dgoinks.test',
        phoneWhatsapp: '+628115500501',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        referralMemberId: resellerAMemberId,
        acceptTerms: true,
      },
    });
    assert.equal(memReg.status, 201, memReg.rawText);
    const memberCookie = memReg.cookie;

    // Member clicks Reseller B's link /api/r/:codeB
    const clickB = await apiReq(`/api/r/${encodeURIComponent(resellerBCode)}`, {
      redirect: 'manual',
    });
    assert.equal(clickB.status, 302);
    const combinedCookie = mergeCookies(memberCookie, clickB.allCookies);

    // Member checks out -> must attribute to Reseller B (exclusive rule), NOT Reseller A
    const memOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: combinedCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        guestShipping: {
          recipientName: 'Dewi Member Loyal',
          phoneWhatsapp: '+628115500501',
          streetLine: 'Jl. Merdeka 10',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(memOrd.status, 201, memOrd.rawText);
    const ordId = memOrd.data.order.id;
    assert.equal(memOrd.data.order.customerType, 'member');
    assert.equal(memOrd.data.order.affiliateCode, resellerBCode);

    await apiReq(`/api/enterprise/orders/${ordId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-MEM-B-01' },
    });

    const comms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, ordId));
    assert.equal(comms.length, 1);
    assert.equal(comms[0].affiliateCode, resellerBCode);
    assert.equal(comms[0].customerType, 'member');
    assert.equal(comms[0].commissionAmount, 5000);
  });

  test('TEST 3: Direct Checkout Without Referral (Guest & Member) Generates Zero Commissions', async () => {
    const db = getDb()!;
    authRateLimiters.register.reset();

    // Direct Guest
    const directGuest = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        guestEmail: 'direct-guest@dgoinks.test',
        guestShipping: {
          recipientName: 'Direct Guest Buyer',
          phoneWhatsapp: '+628115500601',
          streetLine: 'Jl. Kemerdekaan 2',
          city: 'Semarang',
          province: 'Jawa Tengah',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(directGuest.status, 201);
    assert.equal(directGuest.data.order.affiliateCode ?? null, null);
    await apiReq(`/api/enterprise/orders/${directGuest.data.order.id}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-DIR-G' },
    });

    const c1 = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, directGuest.data.order.id));
    assert.equal(c1.length, 0);

    // Direct Member (no referralMemberId, no affiliate cookie)
    const dirMemReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Direct Member',
        email: 'direct-member@dgoinks.test',
        phoneWhatsapp: '+628115500602',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(dirMemReg.status, 201);
    const directMemberOrd = await apiReq('/api/orders', {
      method: 'POST',
      cookie: dirMemReg.cookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        guestShipping: {
          recipientName: 'Direct Member',
          phoneWhatsapp: '+628115500602',
          streetLine: 'Jl. Kemerdekaan 3',
          city: 'Semarang',
          province: 'Jawa Tengah',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(directMemberOrd.status, 201);
    await apiReq(`/api/enterprise/orders/${directMemberOrd.data.order.id}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-DIR-M' },
    });
    const c2 = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, directMemberOrd.data.order.id));
    assert.equal(c2.length, 0);
  });

  test('TEST 4: Cancelled Guest Referral Order Generates Zero Commission', async () => {
    const db = getDb()!;
    const cancelOrd = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode: resellerACode,
        guestShipping: {
          recipientName: 'Pembeli Batal',
          phoneWhatsapp: '+628115500701',
          streetLine: 'Jl. Anggrek 5',
          city: 'Yogyakarta',
          province: 'DI Yogyakarta',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(cancelOrd.status, 201);
    const ordId = cancelOrd.data.order.id;

    const cancelRes = await apiReq(`/api/operations/orders/${ordId}/status`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { orderStatus: 'cancelled', reason: 'Pembeli batal sebelum bayar' },
    });
    assert.equal(cancelRes.status, 200, cancelRes.rawText);

    const comms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, ordId));
    assert.equal(comms.length, 0);
  });

  test('TEST 5: Partial Refund Pro-Rates Commission & Wallet Debit; Full Refund Reverses Commission to Rp0', async () => {
    const db = getDb()!;

    // 5a. Partial Refund (2x Rp100k = Rp200k -> Rp10.000 commission; return 1 unit -> Rp5.000)
    const partOrd = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode: resellerACode,
        guestShipping: {
          recipientName: 'Retur Sebagian Guest',
          phoneWhatsapp: '+628115500801',
          streetLine: 'Jl. Kenanga 11',
          city: 'Malang',
          province: 'Jawa Timur',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 2 }],
      },
    });
    assert.equal(partOrd.status, 201, partOrd.rawText);
    const partOrdId = partOrd.data.order.id;
    const partOrdItems = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, partOrdId));
    const partItemId = partOrdItems[0].id;

    await apiReq(`/api/enterprise/orders/${partOrdId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-PART-200K' },
    });
    await apiReq(`/api/operations/orders/${partOrdId}/fulfillments`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { warehouseId, status: 'delivered' },
    });

    const [partCommBefore] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, partOrdId));
    assert.equal(partCommBefore.commissionAmount, 10000);
    assert.equal(partCommBefore.status, 'credited');

    // Staff submits partial return for 1 of 2 qty
    const retReq = await apiReq(`/api/orders/${partOrdId}/returns`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        reason: '1 botol tidak jadi dipakai pembeli',
        items: [{ orderItemId: partItemId, quantityRequested: 1 }],
      },
    });
    assert.equal(retReq.status, 201, retReq.rawText);

    const startInspectPartial = await apiReq(`/api/operations/returns/${retReq.data.id}/inspect`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'under_inspection', inspectionNotes: 'Sedang diperiksa tim gudang' },
    });
    assert.equal(startInspectPartial.status, 200, startInspectPartial.rawText);

    const inspectPartial = await apiReq(`/api/operations/returns/${retReq.data.id}/inspect`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'approved_restock', inspectionNotes: '1 botol tersegel baik' },
    });
    assert.equal(inspectPartial.status, 200, inspectPartial.rawText);

    const [partCommAfter] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.id, partCommBefore.id));
    assert.equal(partCommAfter.eligibleBaseAmount, 100000);
    assert.equal(partCommAfter.refundedAmount, 100000);
    assert.equal(partCommAfter.commissionAmount, 5000);
    assert.equal(partCommAfter.status, 'credited');

    // Reseller A now has Rp5k (from TEST 1) + Rp5k (from TEST 5a partial) = Rp10.000 available -> Payout succeeds!
    const reqPayout = await apiReq('/api/affiliate/payouts', {
      method: 'POST',
      cookie: resellerACookie,
      body: {
        requestedAmount: 10000,
        bankName: 'BCA',
        bankAccountNumber: '9988776655',
        bankAccountHolder: 'Siti Reseller A',
      },
    });
    assert.equal(reqPayout.status, 201, reqPayout.rawText);
    const payQueue = await apiReq('/api/enterprise/finance/affiliate-payouts', {
      cookie: financeCookie,
    });
    const payoutRow = payQueue.data.items.find(
      (p: any) => p.payoutNumber === reqPayout.data.payoutNumber
    );
    assert.ok(payoutRow);
    const paidRes = await apiReq(`/api/enterprise/finance/affiliate-payouts/${payoutRow.id}/process`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'paid', paymentReference: 'BCA-GUEST-PAY-01' },
    });
    assert.equal(paidRes.status, 200, paidRes.rawText);

    // 5b. Full Refund on fresh Guest order for Reseller B -> commission reversed to Rp0
    const fullOrd = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode: resellerBCode,
        guestShipping: {
          recipientName: 'Retur Penuh Guest',
          phoneWhatsapp: '+628115500802',
          streetLine: 'Jl. Kenanga 12',
          city: 'Malang',
          province: 'Jawa Timur',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    assert.equal(fullOrd.status, 201);
    const fullOrdId = fullOrd.data.order.id;
    await apiReq(`/api/enterprise/orders/${fullOrdId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-FULL-100K' },
    });
    await apiReq(`/api/operations/orders/${fullOrdId}/fulfillments`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { warehouseId, status: 'delivered' },
    });
    const fullRet = await apiReq(`/api/orders/${fullOrdId}/returns`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Retur penuh 100% produk belum dibuka' },
    });
    assert.equal(fullRet.status, 201, fullRet.rawText);
    const startInspectFull = await apiReq(`/api/operations/returns/${fullRet.data.id}/inspect`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'inspecting', inspectionNotes: 'Inspeksi retur penuh' },
    });
    assert.equal(startInspectFull.status, 200, startInspectFull.rawText);

    const inspectFull = await apiReq(`/api/operations/returns/${fullRet.data.id}/inspect`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'approved_restock', inspectionNotes: 'Lengkap utuh' },
    });
    assert.equal(inspectFull.status, 200, inspectFull.rawText);

    const [fullCommAfter] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, fullOrdId));
    assert.equal(fullCommAfter.status, 'reversed');

    const fullReversalLedger = await db
      .select()
      .from(walletLedger)
      .where(eq(walletLedger.referenceId, fullCommAfter.id));
    assert.ok(fullReversalLedger.some((l) => l.transactionType === 'COMMISSION_REVERSAL'));

    const voResB = await apiReq('/api/affiliate/overview', { cookie: resellerBCookie });
    assert.equal(voResB.data.profile.availableForPayout, 0);
    assert.equal(voResB.data.profile.pendingCommissionBalance, 5000); // TEST 2 order was paid, not yet delivered
    const fullCommInVo = voResB.data.commissions.find((c: any) => c.id === fullCommAfter.id);
    assert.equal(fullCommInVo.canonicalStatus, 'Reversed');
  });

  test('TEST 6: Duplicate Events Idempotency, First-Click vs Last-Click Policy, Expired Cookie, Admin Filters & Manual Adjust, Reseller Isolation', async () => {
    const db = getDb()!;

    // 6a. Duplicate verify-payment & delivered must NOT create duplicate commission or ledger credits
    const dupOrd = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode: resellerBCode,
        guestShipping: {
          recipientName: 'Idempoten Guest',
          phoneWhatsapp: '+628115500901',
          streetLine: 'Jl. Diponegoro 4',
          city: 'Solo',
          province: 'Jawa Tengah',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    const dupOrdId = dupOrd.data.order.id;

    await apiReq(`/api/enterprise/orders/${dupOrdId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-DUP-1' },
    });
    await apiReq(`/api/enterprise/orders/${dupOrdId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-DUP-1' },
    });
    const f1 = await apiReq(`/api/operations/orders/${dupOrdId}/fulfillments`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { warehouseId, status: 'delivered' },
    });
    await apiReq(`/api/operations/fulfillments/${f1.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { notes: 'Pengulangan event delivered' },
    });

    const dupComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, dupOrdId));
    assert.equal(dupComms.length, 1);

    const creditEntries = await db
      .select()
      .from(walletLedger)
      .where(eq(walletLedger.referenceId, dupComms[0].id));
    const commissionCreditCount = creditEntries.filter(
      (l) => l.transactionType === 'COMMISSION_CREDIT'
    ).length;
    assert.equal(commissionCreditCount, 1);

    // 6b. Signed cookie expiry verification & attribution policy switching (first_click vs last_click)
    const expiredSigned = signAffiliateContextPayload({
      code: resellerACode,
      linkCode: resellerACode,
      linkId: null,
      clickId: null,
      resellerId: 'res-id',
      userId: 'usr-id',
      attributedAt: '2020-01-01T00:00:00.000Z',
      expiresAt: '2020-02-01T00:00:00.000Z',
    });
    const verifiedExpired = verifyAffiliateContextCookie(
      `${AFFILIATE_SIGNED_COOKIE_NAME}=${encodeURIComponent(expiredSigned)}`
    );
    assert.equal(verifiedExpired.valid, true);
    assert.equal(verifiedExpired.expired, true);

    // Switch attribution policy to first_click -> click A first, then click B -> cookie keeps A
    const setFirst = await apiReq('/api/enterprise/finance/attribution-settings', {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        model: 'first_click',
        cookieTtlDays: 30,
        repeatPurchaseRule: 'use_active_referral',
        expiredReferralHandling: 'ignore',
        autoApproveOnDelivery: true,
      },
    });
    assert.equal(setFirst.status, 200, setFirst.rawText);

    const clickFirstA = await apiReq('/api/affiliate/click', {
      method: 'POST',
      body: { code: resellerACode, targetPath: `/product/${eligibleProductSlug}` },
    });
    const cookieAfterA = mergeCookies(clickFirstA.allCookies);

    const clickSecondB = await apiReq('/api/affiliate/click', {
      method: 'POST',
      cookie: cookieAfterA,
      body: { code: resellerBCode, targetPath: `/product/${eligibleProductSlug}` },
    });
    assert.equal(clickSecondB.status, 200);
    assert.equal(clickSecondB.data.affiliateCode, resellerACode);

    // Switch back to last_click -> clicking B now replaces A with B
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
    const clickLastB = await apiReq('/api/affiliate/click', {
      method: 'POST',
      cookie: cookieAfterA,
      body: { code: resellerBCode, targetPath: `/product/${eligibleProductSlug}` },
    });
    assert.equal(clickLastB.data.affiliateCode, resellerBCode);

    // 6c. Admin Filter Guest vs Member + Manual Adjustment on Pending Commission
    const guestFiltered = await apiReq('/api/enterprise/finance/commissions?customerType=guest', {
      cookie: financeCookie,
    });
    assert.equal(guestFiltered.status, 200);
    assert.ok(guestFiltered.data.items.length >= 2);
    assert.ok(guestFiltered.data.items.every((c: any) => c.customerType === 'guest'));

    // Create a pending commission (paid but not yet delivered) & manually adjust it
    const pendOrd = await apiReq('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode: resellerBCode,
        guestShipping: {
          recipientName: 'Guest Adjust Test',
          phoneWhatsapp: '+628115500902',
          streetLine: 'Jl. Thamrin 1',
          city: 'Jakarta',
          province: 'DKI Jakarta',
        },
        items: [{ productId: eligibleProductId, variantId: eligibleVariantId, quantity: 1 }],
      },
    });
    await apiReq(`/api/enterprise/orders/${pendOrd.data.order.id}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-ADJ-01' },
    });
    const [pendComm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, pendOrd.data.order.id));
    assert.equal(pendComm.status, 'pending_review');

    const adjRes = await apiReq(`/api/enterprise/finance/commissions/${pendComm.id}/adjust`, {
      method: 'POST',
      cookie: financeCookie,
      body: {
        newCommissionAmount: 4500,
        newEligibleBaseAmount: 90000,
        reason: 'Penyesuaian diskon promo tambahan yang ditanggung perusahaan',
      },
    });
    assert.equal(adjRes.status, 200, adjRes.rawText);

    const [adjAfter] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.id, pendComm.id));
    assert.equal(adjAfter.commissionAmount, 4500);
    assert.equal(adjAfter.eligibleBaseAmount, 90000);

    // 6d. Reseller A isolation: Reseller A VO never contains Reseller B's orders or commissions
    const ovA = await apiReq('/api/affiliate/overview', { cookie: resellerACookie });
    assert.equal(ovA.status, 200);
    assert.ok(ovA.data.orders.every((o: any) => o.affiliateCode === resellerACode));

    // Confirm real affiliate click events exist in DB
    const clicks = await db.select().from(affiliateClickEvents);
    assert.ok(clicks.length >= 2);
  });
});
