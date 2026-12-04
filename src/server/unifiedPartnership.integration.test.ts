import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  commissionRecords,
  inventoryBalances,
  inventoryStocks,
  products,
  productVariants,
  users,
  warehouses,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-unified-int-${process.pid}-${Date.now()}.db`);

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;
let originalSmtpHost: string | undefined;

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
): Promise<{ status: number; res: Response; data: any; rawText: string; cookie: string }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers ?? {}),
  };

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    redirect: 'manual',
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

describe('DGOINKS Unified Account Registration & Partnership Application Integration Tests', () => {
  let superAdminCookie = '';
  let superAdminId = '';
  let memberACookie = '';
  let memberAId = '';
  let memberAMemberId = '';
  let memberBCookie = '';
  let memberBId = '';

  let resellerAppId = '';
  let resellerDocId = '';
  let affiliateCode = '';
  let productLinkCode = '';
  let seededProductId = '';
  let seededVariantId = '';
  let warehouseId = '';
  let attributedOrderId = '';
  let supplierProposalId = '';

  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalSmtpHost = process.env.SMTP_HOST;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    delete process.env.SMTP_HOST;

    resetDbClientCache();
    const bootstrap = await bootstrapTursoDatabase();
    assert.equal(bootstrap.connected, true);
    assert.equal(bootstrap.synced, true);

    const app = express();
    app.use(express.json({ limit: '10mb' }));
    registerApiRoutes(app);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Seed active warehouse + product + stock for checkout attribution test
    const db = getDb()!;
    warehouseId = 'wh-main-central';
    const existingWh = await db.select().from(warehouses).limit(1);
    if (existingWh.length === 0) {
      await db.insert(warehouses).values({
        id: warehouseId,
        code: 'WH-CENTRAL',
        name: 'Central Warehouse PT AINK JAYA SEJAHTERA',
        warehouseType: 'central',
        address: 'Jl. Industri Alami No. 1',
        cityProvince: 'Bandung, Jawa Barat',
        status: 'active',
      });
    } else {
      warehouseId = existingWh[0].id;
    }

    const existingProd = await db.select().from(products).limit(1);
    if (existingProd.length === 0) {
      seededProductId = crypto.randomUUID();
      seededVariantId = crypto.randomUUID();
      await db.insert(products).values({
        id: seededProductId,
        slug: 'teh-daun-kelor-dgoinks',
        sku: 'DG-KELOR-01',
        name: 'Teh Daun Kelor Organik DGOINKS',
        shortDescription: 'Teh herbal alami dari kebun organik Indonesia.',
        description: 'Minuman herbal halal thoyyib berbahan daun kelor pilihan.',
        naturalIngredients: '100% Daun Kelor Organik',
        unitLabel: 'Box 20 Kantong',
        priceAmount: 150000,
        currency: 'IDR',
        status: 'active',
      });
      await db.insert(productVariants).values({
        id: seededVariantId,
        productId: seededProductId,
        sku: 'DG-KELOR-01-V1',
        variantName: 'Box 20 Kantong',
        weightVolumeLabel: '60g',
        status: 'active',
      });
    } else {
      seededProductId = existingProd[0].id;
      const vRows = await db.select().from(productVariants).limit(1);
      seededVariantId = vRows[0]?.id ?? '';
    }

    await db.insert(inventoryStocks).values({
      id: crypto.randomUUID(),
      productId: seededProductId,
      partnerProfileId: null,
      locationLabel: 'Central Warehouse',
      quantityAvailable: 50,
      quantityReserved: 0,
    });
    await db.insert(inventoryBalances).values({
      id: crypto.randomUUID(),
      productId: seededProductId,
      variantId: seededVariantId || null,
      variantKey: seededVariantId || '__BASE__',
      warehouseId,
      quantityAvailable: 50,
      quantityReserved: 0,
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
    if (originalSmtpHost !== undefined) process.env.SMTP_HOST = originalSmtpHost;
    else delete process.env.SMTP_HOST;

    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // Ignore cleanup errors
    }
  });

  test('1. Unauthenticated partnership endpoints reject with 401; Super Admin & Customers get sequential ID00001+', async () => {
    const unauthLegacy1 = await apiJson('/api/partners/applications', {
      method: 'POST',
      body: { partnershipTier: 'reseller' },
    });
    assert.equal(unauthLegacy1.status, 401);

    const unauthLegacy2 = await apiJson('/api/partners/apply', {
      method: 'POST',
      body: { partnershipTier: 'reseller' },
    });
    assert.equal(unauthLegacy2.status, 401);

    const unauthUnified = await apiJson('/api/partnership/applications', {
      method: 'POST',
      body: { partnershipTier: 'reseller' },
    });
    assert.equal(unauthUnified.status, 401);

    const unauthAdmin = await apiJson('/api/enterprise/partnership/applications');
    assert.equal(unauthAdmin.status, 401);

    // Bootstrap Super Admin (ID00001)
    authRateLimiters.register.reset();
    const sa = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Unified',
        email: 'sa-unified@dgoinks.test',
        phoneWhatsapp: '+62811000001',
        password: 'SuperPassword123!',
        confirmPassword: 'SuperPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(sa.status, 201, sa.rawText);
    superAdminCookie = sa.cookie;
    superAdminId = sa.data.user.id;
    assert.equal(sa.data.user.memberId, 'ID00001');

    // Register Customer A (ID00002)
    authRateLimiters.register.reset();
    const regA = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Siti Aminah Unified',
        email: 'sitiaminah@dgoinks.test',
        phoneWhatsapp: '+62811000002',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regA.status, 201, regA.rawText);
    memberACookie = regA.cookie;
    memberAId = regA.data.user.id;
    memberAMemberId = regA.data.user.memberId;
    assert.equal(memberAMemberId, 'ID00002');
    assert.equal(regA.data.user.roleCode, 'customer_member');

    // Register Customer B (ID00003)
    authRateLimiters.register.reset();
    const regB = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Budi Santoso Unified',
        email: 'budisantoso@dgoinks.test',
        phoneWhatsapp: '+62811000003',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regB.status, 201, regB.rawText);
    memberBCookie = regB.cookie;
    memberBId = regB.data.user.id;
    assert.equal(regB.data.user.memberId, 'ID00003');
  });

  test('2. Affiliate Reseller Rp50.000 fee gating, IDOR protection, zero commission on registration fee, & activation', async () => {
    // strategic_partner must be rejected on new unified partnership applications
    const invalidTier = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: memberACookie,
      body: {
        partnershipTier: 'strategic_partner',
        companyOrStoreName: 'Invalid Tier',
        cityProvince: 'Jakarta',
        businessSummary: 'Should be rejected.',
      },
    });
    assert.equal(invalidTier.status, 400, invalidTier.rawText);

    // Create Affiliate Reseller draft on Customer A (ID00002)
    const draftRes = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: memberACookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Siti Aminah Unified',
        companyOrStoreName: 'Siti Natural Affiliate',
        phoneWhatsapp: '+62811000002',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        businessSummary: 'Promosi produk herbal alami DGOINKS melalui WhatsApp dan Instagram.',
        businessDetails: { salesChannel: 'WhatsApp & Instagram', socialHandle: '@siti.natural' },
      },
    });
    assert.equal(draftRes.status, 201, draftRes.rawText);
    resellerAppId = draftRes.data.item.id;
    assert.equal(draftRes.data.item.applicationStatus, 'DRAFT');
    assert.equal(draftRes.data.item.paymentStatus, 'UNPAID');
    assert.equal(draftRes.data.item.activationStatus, 'INACTIVE');
    assert.equal(draftRes.data.item.registrationFeeAmount, 50000);

    // Upload document
    const uploadRes = await apiJson(`/api/partnership/applications/${resellerAppId}/documents`, {
      method: 'POST',
      cookie: memberACookie,
      body: {
        docType: 'ktp',
        fileName: 'ktp_siti.png',
        mimeType: 'image/png',
        base64Data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      },
    });
    assert.equal(uploadRes.status, 201, uploadRes.rawText);
    resellerDocId = uploadRes.data.docId;

    // IDOR Check: Customer B cannot view Customer A's application or document
    const idorApp = await apiJson(`/api/partnership/my-applications/${resellerAppId}`, {
      cookie: memberBCookie,
    });
    assert.equal(idorApp.status, 403);

    const idorDoc = await apiJson(`/api/partnership/documents/${resellerDocId}`, {
      cookie: memberBCookie,
    });
    assert.equal(idorDoc.status, 403);

    // Sign agreement & Submit
    const agreeRes = await apiJson(`/api/partnership/applications/${resellerAppId}/agreement`, {
      method: 'POST',
      cookie: memberACookie,
      body: { accepted: true, signatureText: 'Siti Aminah Unified' },
    });
    assert.equal(agreeRes.status, 200, agreeRes.rawText);

    const submitRes = await apiJson(`/api/partnership/applications/${resellerAppId}/submit`, {
      method: 'POST',
      cookie: memberACookie,
      body: {},
    });
    assert.equal(submitRes.status, 200, submitRes.rawText);
    assert.equal(submitRes.data.item.applicationStatus, 'SUBMITTED');

    // Admin CANNOT approve Affiliate Reseller before Rp50.000 payment is PAID
    const blockedApprove = await apiJson(
      `/api/enterprise/partnership/applications/${resellerAppId}/action`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'approve' },
      }
    );
    assert.equal(blockedApprove.status, 400, blockedApprove.rawText);

    // Customer A initiates Rp50.000 payment (wrong amount must fail, exact 50000 succeeds)
    const badAmountPay = await apiJson(
      `/api/partnership/applications/${resellerAppId}/payment/initiate`,
      {
        method: 'POST',
        cookie: memberACookie,
        body: { paymentMethod: 'bank_transfer', amount: 25000 },
      }
    );
    assert.equal(badAmountPay.status, 400);

    const initPay = await apiJson(
      `/api/partnership/applications/${resellerAppId}/payment/initiate`,
      {
        method: 'POST',
        cookie: memberACookie,
        body: { paymentMethod: 'qris', amount: 50000 },
      }
    );
    assert.equal(initPay.status, 201, initPay.rawText);
    assert.equal(initPay.data.payment.amount, 50000);

    // Submit payment proof -> paymentStatus PENDING
    const proofRes = await apiJson(`/api/partnership/applications/${resellerAppId}/payment/proof`, {
      method: 'POST',
      cookie: memberACookie,
      body: { gatewayReference: 'QRIS-50K-001', proofNotes: 'Transfer QRIS Rp50.000 berhasil' },
    });
    assert.equal(proofRes.status, 200, proofRes.rawText);
    assert.equal(proofRes.data.item.paymentStatus, 'PENDING');

    // Super Admin verifies Rp50.000 payment -> paymentStatus PAID
    const verifyPay = await apiJson(
      `/api/enterprise/partnership/applications/${resellerAppId}/action`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'verify_payment', reason: 'Mutasi QRIS Rp50.000 valid.' },
      }
    );
    assert.equal(verifyPay.status, 200, verifyPay.rawText);
    assert.equal(verifyPay.data.item.paymentStatus, 'PAID');

    // Verify ZERO commission created for Rp50.000 registration fee
    const db = getDb()!;
    const commsAfterFee = await db.select().from(commissionRecords);
    assert.equal(commsAfterFee.length, 0);

    // Non-self-approval rule check: create a draft as Super Admin, submit, verify Super Admin cannot approve own
    const saSelfDraft = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        partnershipTier: 'supplier',
        applicantName: 'Super Admin Unified',
        companyOrStoreName: 'SA Self Test',
        phoneWhatsapp: '+62811000001',
        cityProvince: 'Jakarta',
        businessSummary: 'Self-approval test application.',
      },
    });
    assert.equal(saSelfDraft.status, 201, saSelfDraft.rawText);
    const saSelfId = saSelfDraft.data.item.id;
    await apiJson(`/api/partnership/applications/${saSelfId}/agreement`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { accepted: true, signatureText: 'Super Admin Unified' },
    });
    await apiJson(`/api/partnership/applications/${saSelfId}/submit`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {},
    });
    const saSelfApprove = await apiJson(
      `/api/enterprise/partnership/applications/${saSelfId}/action`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'approve' },
      }
    );
    assert.equal(saSelfApprove.status, 403, saSelfApprove.rawText);

    // Super Admin approves & activates Customer A's Affiliate Reseller application
    const approveRes = await apiJson(
      `/api/enterprise/partnership/applications/${resellerAppId}/action`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'approve', activateImmediately: true, reason: 'Lengkap dan lunas Rp50.000' },
      }
    );
    assert.equal(approveRes.status, 200, approveRes.rawText);
    assert.equal(approveRes.data.item.applicationStatus, 'APPROVED');
    assert.equal(approveRes.data.item.paymentStatus, 'PAID');
    assert.equal(approveRes.data.item.activationStatus, 'ACTIVE');

    // Same User ID & Member ID preserved
    const meAfter = await apiJson('/api/auth/me', { cookie: memberACookie });
    assert.equal(meAfter.status, 200);
    assert.equal(meAfter.data.user.id, memberAId);
    assert.equal(meAfter.data.user.memberId, memberAMemberId);
  });

  test('3. Affiliate Click Tracking, Product Links, Order Attribution, Self-Referral Block, & Level-1 Product Commission', async () => {
    // Ensure a reseller referral commission policy exists and is active
    const createPol = await apiJson('/api/enterprise/finance/policies', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        code: 'POL_AFF_UNIFIED_10',
        name: 'Komisi Affiliate Reseller 10% Penjualan Produk',
        description: 'Komisi Level-1 resmi dari penjualan produk fisik.',
        applicablePartnerTier: 'reseller',
        applicableTransactionType: 'direct_referral_sale',
        calculationBasis: 'subtotal_excluding_shipping',
        commissionType: 'percentage',
        commissionRateBps: 1000,
        submitForApproval: true,
        mlmProhibited: true,
      },
    });
    assert.equal(createPol.status, 201, createPol.rawText);
    // Approve policy by another admin or via DB active update?Wait: SoD blocks creator from approving own policy; let's check or seed policy directly via DB if creator cannot self-approve
    const db = getDb()!;
    const { commissionPolicies } = await import('../db/schema');
    const { eq } = await import('drizzle-orm');
    await db
      .update(commissionPolicies)
      .set({ policyStatus: 'active', approvedByUserId: superAdminId, approvedAt: new Date().toISOString() })
      .where(eq(commissionPolicies.id, createPol.data.id));

    // Load Affiliate Reseller Overview
    const affOverview = await apiJson('/api/affiliate/overview', { cookie: memberACookie });
    assert.equal(affOverview.status, 200, affOverview.rawText);
    affiliateCode = affOverview.data.profile.affiliateCode;
    assert.ok(affiliateCode.startsWith('DGA-'));
    assert.ok(affOverview.data.links.length >= 1);
    assert.ok(affOverview.data.links[0].qrDataUrl?.startsWith('data:image/png;base64,'));

    // Generate Product-Specific Affiliate Link
    const prodLinkRes = await apiJson('/api/affiliate/links', {
      method: 'POST',
      cookie: memberACookie,
      body: { productId: seededProductId, title: 'Link Teh Daun Kelor' },
    });
    assert.equal(prodLinkRes.status, 201, prodLinkRes.rawText);
    productLinkCode = prodLinkRes.data.link.linkCode;

    // Visitor clicks /api/r/:code -> redirects with dgoinks_aff cookie & increments click count
    const clickRedirect = await apiJson(`/api/r/${encodeURIComponent(productLinkCode)}`);
    assert.equal(clickRedirect.status, 302);
    const clickPost = await apiJson('/api/affiliate/click', {
      method: 'POST',
      body: { code: productLinkCode },
    });
    assert.equal(clickPost.status, 200, clickPost.rawText);

    // Self-referral check: Customer A orders using own affiliateCode -> affiliateUserId MUST remain null
    const selfOrder = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberACookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode: productLinkCode,
        guestShipping: {
          recipientName: 'Siti Self',
          phoneWhatsapp: '+62811000002',
          streetLine: 'Jl. Dago 1',
          city: 'Bandung',
          province: 'Jawa Barat',
        },
        items: [{ productId: seededProductId, variantId: seededVariantId, quantity: 1 }],
      },
    });
    assert.equal(selfOrder.status, 201, selfOrder.rawText);
    assert.equal(selfOrder.data.order.affiliateUserId ?? null, null);

    // Customer B orders physical product with Customer A's productLinkCode
    const refOrder = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberBCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        affiliateCode: productLinkCode,
        guestShipping: {
          recipientName: 'Budi Buyer',
          phoneWhatsapp: '+62811000003',
          streetLine: 'Jl. Merdeka 10',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
        },
        items: [{ productId: seededProductId, variantId: seededVariantId, quantity: 2 }],
      },
    });
    assert.equal(refOrder.status, 201, refOrder.rawText);
    attributedOrderId = refOrder.data.order.id;

    // Verify payment of Customer B's order -> triggers Level-1 affiliate commission (10% of 300,000 = 30,000)
    const payOrder = await apiJson(`/api/enterprise/orders/${attributedOrderId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-AFF-ORDER-01' },
    });
    assert.equal(payOrder.status, 200, payOrder.rawText);

    // Confirm commission created for Customer A & check affiliate overview stats
    const affOverviewAfter = await apiJson('/api/affiliate/overview', { cookie: memberACookie });
    assert.equal(affOverviewAfter.status, 200, affOverviewAfter.rawText);
    assert.ok(affOverviewAfter.data.profile.totalClicks >= 2);
    assert.equal(affOverviewAfter.data.profile.totalOrders, 1);
    assert.equal(affOverviewAfter.data.orders.length, 1);
    assert.equal(affOverviewAfter.data.commissions.length, 1);
    assert.equal(affOverviewAfter.data.commissions[0].commissionAmount, 30000);

    // Approve commission & request payout
    const commId = affOverviewAfter.data.commissions[0].id;
    const approveComm = await apiJson(`/api/enterprise/finance/commissions/${commId}/decision`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', notes: 'Approved for affiliate payout test' },
    });
    assert.equal(approveComm.status, 200, approveComm.rawText);

    const reqPayout = await apiJson('/api/affiliate/payouts', {
      method: 'POST',
      cookie: memberACookie,
      body: {
        requestedAmount: 25000,
        bankName: 'BCA',
        bankAccountNumber: '1234567890',
        bankAccountHolder: 'Siti Aminah Unified',
      },
    });
    assert.equal(reqPayout.status, 201, reqPayout.rawText);
  });

  test('4. ONE ACCOUNT MULTIPLE ROLES (Hub + Supplier on same ID00002) & Supplier pending_review curation', async () => {
    // Customer A (already active reseller) applies for DGOINKS Hub on SAME account
    const hubDraft = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: memberACookie,
      body: {
        partnershipTier: 'dgoinks_hub',
        applicantName: 'Siti Aminah Unified',
        companyOrStoreName: 'DGOINKS Hub Bandung Utara',
        phoneWhatsapp: '+62811000002',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Cidadap',
        businessSummary: 'Titik distribusi lokal, stok mini warehouse, dan pickup point Bandung Utara.',
      },
    });
    assert.equal(hubDraft.status, 201, hubDraft.rawText);
    const hubAppId = hubDraft.data.item.id;
    assert.equal(hubDraft.data.item.paymentStatus, 'NOT_REQUIRED');

    await apiJson(`/api/partnership/applications/${hubAppId}/agreement`, {
      method: 'POST',
      cookie: memberACookie,
      body: { accepted: true, signatureText: 'Siti Aminah Unified' },
    });
    await apiJson(`/api/partnership/applications/${hubAppId}/submit`, {
      method: 'POST',
      cookie: memberACookie,
      body: {},
    });
    const hubApprove = await apiJson(
      `/api/enterprise/partnership/applications/${hubAppId}/action`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'approve', activateImmediately: true },
      }
    );
    assert.equal(hubApprove.status, 200, hubApprove.rawText);
    assert.equal(hubApprove.data.item.activationStatus, 'ACTIVE');

    // Same Customer A also applies for Supplier
    const supDraft = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: memberACookie,
      body: {
        partnershipTier: 'supplier',
        applicantName: 'Siti Aminah Unified',
        companyOrStoreName: 'Kebun Herbal Nusantara CV',
        phoneWhatsapp: '+62811000002',
        cityProvince: 'Garut, Jawa Barat',
        businessSummary: 'Pemasok simplisia daun herbal alami bersertifikat halal dan higienis.',
      },
    });
    assert.equal(supDraft.status, 201, supDraft.rawText);
    const supAppId = supDraft.data.item.id;
    await apiJson(`/api/partnership/applications/${supAppId}/agreement`, {
      method: 'POST',
      cookie: memberACookie,
      body: { accepted: true, signatureText: 'Siti Aminah Unified' },
    });
    await apiJson(`/api/partnership/applications/${supAppId}/submit`, {
      method: 'POST',
      cookie: memberACookie,
      body: {},
    });
    const supApprove = await apiJson(
      `/api/enterprise/partnership/applications/${supAppId}/action`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'approve', activateImmediately: true },
      }
    );
    assert.equal(supApprove.status, 200, supApprove.rawText);

    // Check unified-profile confirms ALL 4 workspaces on single account ID00002
    const profileRes = await apiJson('/api/portal/unified-profile', { cookie: memberACookie });
    assert.equal(profileRes.status, 200, profileRes.rawText);
    const roles = (profileRes.data.workspaces as Array<{ roleCode: string }>).map((w) => w.roleCode);
    assert.ok(roles.includes('customer_member'));
    assert.ok(roles.includes('reseller'));
    assert.ok(roles.includes('dgoinks_hub'));
    assert.ok(roles.includes('supplier'));

    // Supplier submits new natural product -> MUST save as pending_review, NOT visible in public catalog
    const propRes = await apiJson('/api/supplier/products', {
      method: 'POST',
      cookie: memberACookie,
      body: {
        productName: 'Madu Hutan Garut Asli',
        unitLabel: 'Botol Kaca 350g',
        naturalIngredients: '100% Madu Hutan Liar Jawa Barat',
        halalReference: 'ID00110000999',
        proposedHppAmount: 85000,
        proposedRetailPriceAmount: 135000,
        description: 'Madu hutan alami dipanen berkelanjutan tanpa pemanis tambahan.',
      },
    });
    assert.equal(propRes.status, 201, propRes.rawText);
    assert.equal(propRes.data.item.status, 'pending_review');
    supplierProposalId = propRes.data.item.id;

    const pubBefore = await apiJson('/api/products');
    assert.equal(pubBefore.status, 200);
    assert.equal(
      (pubBefore.data.items as Array<{ name: string }>).some(
        (p) => p.name === 'Madu Hutan Garut Asli'
      ),
      false
    );

    // Admin curates & approves Supplier product proposal -> published to public catalog
    const reviewProp = await apiJson(
      `/api/enterprise/partnership/supplier-proposals/${supplierProposalId}/review`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { decision: 'approve', reviewNotes: 'Layak tayang di katalog resmi' },
      }
    );
    assert.equal(reviewProp.status, 200, reviewProp.rawText);
    assert.equal(reviewProp.data.item.status, 'approved');
    assert.ok(reviewProp.data.item.publishedProductId);

    const pubAfter = await apiJson('/api/products');
    assert.equal(
      (pubAfter.data.items as Array<{ name: string }>).some(
        (p) => p.name === 'Madu Hutan Garut Asli'
      ),
      true
    );
  });

  test('5. Admin 13-Submenu PARTNERSHIP MANAGEMENT & Audit Logs Verification', async () => {
    const allRes = await apiJson('/api/enterprise/partnership/applications?submenu=pm_all', {
      cookie: superAdminCookie,
    });
    assert.equal(allRes.status, 200, allRes.rawText);
    assert.ok(allRes.data.counts.pm_resellers >= 1);
    assert.ok(allRes.data.counts.pm_hubs >= 1);
    assert.ok(allRes.data.counts.pm_suppliers >= 1);
    assert.ok(allRes.data.counts.pm_approved >= 3);
    assert.ok(allRes.data.payoutRequests.length >= 1);

    const auditRes = await apiJson('/api/enterprise/partnership/audit-logs', {
      cookie: superAdminCookie,
    });
    assert.equal(auditRes.status, 200, auditRes.rawText);
    assert.ok(auditRes.data.approvalHistory.length >= 4);
    assert.ok(auditRes.data.auditLogs.length >= 5);
  });
});
