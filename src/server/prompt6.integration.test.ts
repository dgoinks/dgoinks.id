import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { resetDbClientCache } from '../db/client';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-prompt6-int-${process.pid}-${Date.now()}.db`);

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

describe('DGOINKS Prompt 6: Commission Engine, Direct Referral & Partner Wallet Integration Tests', () => {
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
  let superAdminId = '';
  let financeCookie = '';
  let financeUserId = '';
  let adminPartnerCookie = '';
  let adminPartnerUserId = '';
  let partnerACookie = '';
  let partnerAUserId = '';
  let partnerAMemberId = '';
  let partnerAProfileId = '';
  let partnerBCookie = '';
  let partnerBMemberId = '';
  let referredBuyerCookie = '';
  let referredBuyerMemberId = '';

  let warehouseId = '';
  let productId = '';
  let variantId = '';
  let policyId = '';
  let unpaidOrderId = '';
  let paidOrderId = '';
  let reversalOrderId = '';
  let commissionId = '';
  let walletAId = '';
  let adjustmentId = '';
  let batchId = '';

  test('1. Bootstrap Super Admin, Finance Officer, Admin+Partner, Partner A, Partner B, and Referred Buyer', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    // Bootstrap Super Admin
    const sa = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Keuangan',
        email: 'sa-p6@dgoinks.test',
        phoneWhatsapp: '+628111000100',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(sa.status, 201);
    superAdminCookie = sa.cookie;
    superAdminId = sa.data.user.id;

    // Register Finance Officer
    const finReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Petugas Keuangan Satu',
        email: 'finance-p6@dgoinks.test',
        phoneWhatsapp: '+628111000200',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(finReg.status, 201);
    financeCookie = finReg.cookie;
    financeUserId = finReg.data.user.id;

    // Assign finance_officer role
    const assignFin = await apiReq(`/api/enterprise/users/${financeUserId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { roleCode: 'finance_officer', secondaryRoles: [] },
    });
    assert.equal(assignFin.status, 200);

    // Register Admin who will also be Partner (for beneficiary SoD check)
    const apReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Admin Sekaligus Mitra',
        email: 'adminpartner-p6@dgoinks.test',
        phoneWhatsapp: '+628111000300',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(apReg.status, 201);
    adminPartnerCookie = apReg.cookie;
    adminPartnerUserId = apReg.data.user.id;

    const assignAdmin = await apiReq(`/api/enterprise/users/${adminPartnerUserId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { roleCode: 'admin', secondaryRoles: ['finance_officer'] },
    });
    assert.equal(assignAdmin.status, 200);

    // Register Partner A
    const regA = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Mitra Reseller A',
        email: 'partnera-p6@dgoinks.test',
        phoneWhatsapp: '+628111000400',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regA.status, 201);
    partnerACookie = regA.cookie;
    partnerAUserId = regA.data.user.id;
    partnerAMemberId = regA.data.user.memberId;

    // Register Partner B
    const regB = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Mitra Reseller B',
        email: 'partnerb-p6@dgoinks.test',
        phoneWhatsapp: '+628111000500',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regB.status, 201);
    partnerBCookie = regB.cookie;
    partnerBMemberId = regB.data.user.memberId;

    // Apply & approve Partner A
    const appA = await apiReq('/api/partners/applications', {
      method: 'POST',
      cookie: partnerACookie,
      body: {
        applicantName: 'Mitra Reseller A',
        applicantMemberId: partnerAMemberId,
        companyOrStoreName: 'Toko Herbal Nusantara A',
        email: 'partnera-p6@dgoinks.test',
        phoneWhatsapp: '+628111000400',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        partnershipTier: 'reseller',
        businessSummary: 'Penjualan produk alami harian untuk komunitas Bandung Utara.',
        acceptTerms: true,
        businessDetails: { salesChannel: 'Toko & WhatsApp', storageReadiness: 'Ruang kering bersih' },
      },
    });
    assert.equal(appA.status, 201, appA.rawText);

    const approveA = await apiReq(`/api/admin/applications/${appA.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Disetujui dalam uji integrasi Prompt 6' },
    });
    assert.equal(approveA.status, 200, approveA.rawText);

    // Fetch Partner A's profile ID from enterprise partners
    const partnersList = await apiReq('/api/enterprise/partners', { cookie: superAdminCookie });
    assert.equal(partnersList.status, 200, partnersList.rawText);
    const partnerARow = (partnersList.data.partners ?? []).find(
      (p: any) => p.userId === partnerAUserId
    );
    assert.ok(partnerARow);
    partnerAProfileId = partnerARow.id;

    // Apply & approve Partner B
    const appB = await apiReq('/api/partners/applications', {
      method: 'POST',
      cookie: partnerBCookie,
      body: {
        applicantName: 'Mitra Reseller B',
        applicantMemberId: partnerBMemberId,
        companyOrStoreName: 'Toko Herbal B',
        email: 'partnerb-p6@dgoinks.test',
        phoneWhatsapp: '+628111000500',
        cityProvince: 'Surabaya, Jawa Timur',
        district: 'Gubeng',
        partnershipTier: 'reseller',
        businessSummary: 'Gerai distribusi produk alami Surabaya.',
        acceptTerms: true,
        businessDetails: { salesChannel: 'Gerai Offline', storageReadiness: 'Rak standar gudang' },
      },
    });
    assert.equal(appB.status, 201, appB.rawText);
    const approveB = await apiReq(`/api/admin/applications/${appB.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Disetujui dalam uji integrasi Prompt 6' },
    });
    assert.equal(approveB.status, 200, approveB.rawText);

    // Register Referred Buyer referencing Partner A (Single-level Direct Referral!)
    authRateLimiters.register.reset();
    const buyerReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Pembeli Referral A',
        email: 'buyer-p6@dgoinks.test',
        phoneWhatsapp: '+628111000600',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        referralMemberId: partnerAMemberId,
        acceptTerms: true,
      },
    });
    assert.equal(buyerReg.status, 201);
    referredBuyerCookie = buyerReg.cookie;
    referredBuyerMemberId = buyerReg.data.user.memberId;

    // Verify Direct Referral appeared in Partner A portal & enterprise audit
    const pAReferrals = await apiReq('/api/portal/referrals', { cookie: partnerACookie });
    assert.equal(pAReferrals.status, 200);
    assert.equal(pAReferrals.data.items.length, 1);
    assert.equal(pAReferrals.data.items[0].referredMemberId, referredBuyerMemberId);

    const buyerRefCheck = await apiReq('/api/portal/referrals', { cookie: referredBuyerCookie });
    assert.equal(buyerRefCheck.status, 200);
    assert.equal(buyerRefCheck.data.referredBy.memberId, partnerAMemberId);
    assert.equal(buyerRefCheck.data.items.length, 0);
  });

  test('2. Setup Warehouse, Product, Variant & Price; Zero Active Policy -> Zero Commissions on Verified Paid Order', async () => {
    const wh = await apiReq('/api/operations/warehouses', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        code: 'WHP6JKT',
        name: 'Gudang Utama Prompt 6',
        warehouseType: 'main',
        address: 'Jl. Gudang Utama No. 6, Kemang',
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
        name: 'Madu Hutan Murni DGOINKS',
        slug: 'madu-hutan-murni-p6',
        shortDescription: 'Madu hutan alami terverifikasi laboratorium',
        unitLabel: '500 ml',
        priceAmount: 200000,
        currency: 'IDR',
        status: 'active',
        isFeatured: true,
      },
    });
    assert.equal(prod.status, 201, prod.rawText);
    productId = prod.data.id;

    const varRes = await apiReq(`/api/operations/products/${productId}/variants`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        sku: 'DGOP6500',
        variantName: 'Botol Kaca 500ml',
        weightVolumeLabel: '500 ml',
        status: 'active',
      },
    });
    assert.equal(varRes.status, 201, varRes.rawText);
    variantId = varRes.data.id;

    // Seed warehouse stock (both custom warehouse & central checkout fallback)
    const stockRes = await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        warehouseId,
        productId,
        variantId,
        movementType: 'adjustment_increase',
        quantity: 100,
        reason: 'Stok awal pengujian Prompt 6',
      },
    });
    assert.equal(stockRes.status, 200, stockRes.rawText);

    // Buyer places order #1 (verified paid while NO active commission policy exists)
    const ord1 = await apiReq('/api/orders', {
      method: 'POST',
      cookie: referredBuyerCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        guestShipping: {
          recipientName: 'Pembeli Referral A',
          phoneWhatsapp: '+628111000600',
          streetLine: 'Jl. Dago No. 10',
          city: 'Bandung',
          province: 'Jawa Barat',
          postalCode: '40135',
        },
        items: [{ productId, variantId, quantity: 1 }],
      },
    });
    assert.equal(ord1.status, 201, ord1.rawText);
    const noPolicyOrderId = ord1.data.order.id;

    // Verify payment with NO active policy -> zero commissions recorded
    const payNoPol = await apiReq(`/api/enterprise/orders/${noPolicyOrderId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-NOPOL-01' },
    });
    assert.equal(payNoPol.status, 200, payNoPol.rawText);

    const commsAfterNoPol = await apiReq('/api/enterprise/finance/commissions', {
      cookie: superAdminCookie,
    });
    assert.equal(commsAfterNoPol.status, 200, commsAfterNoPol.rawText);
    assert.equal(commsAfterNoPol.data.items.length, 0);
  });

  test('3. Policy Validation (No MLM) & Separation of Duties on Policy Approval', async () => {
    // Reject MLM policy
    const mlmRes = await apiReq('/api/enterprise/finance/policies', {
      method: 'POST',
      cookie: financeCookie,
      body: {
        code: 'POL_MLM_BAD',
        name: 'Kebijakan Multi Level Ilegal',
        description: 'Harus ditolak sistem',
        applicablePartnerTier: 'reseller',
        applicableTransactionType: 'direct_referral_sale',
        calculationBasis: 'subtotal_excluding_shipping',
        commissionType: 'percentage',
        commissionRateBps: 500,
        mlmProhibited: false,
      },
    });
    assert.equal(mlmRes.status, 400, mlmRes.rawText);

    // Finance Officer creates legitimate 10% Direct Referral Reseller policy (cap Rp 100.000)
    const createPol = await apiReq('/api/enterprise/finance/policies', {
      method: 'POST',
      cookie: financeCookie,
      body: {
        code: 'POL_RESELLER_REF10',
        name: 'Komisi Referral Langsung Reseller 10%',
        description: 'Kebijakan referral satu tingkat resmi tanpa MLM.',
        applicablePartnerTier: 'reseller',
        applicableTransactionType: 'direct_referral_sale',
        calculationBasis: 'subtotal_excluding_shipping',
        commissionType: 'percentage',
        commissionRateBps: 1000,
        minOrderAmount: 100000,
        maxLimitAmount: 100000,
        submitForApproval: true,
        mlmProhibited: true,
      },
    });
    assert.equal(createPol.status, 201, createPol.rawText);
    assert.equal(createPol.data.status, 'pending_approval');
    policyId = createPol.data.id;

    // SoD: Finance Officer (creator) CANNOT approve their own policy
    const selfApprove = await apiReq(`/api/enterprise/finance/policies/${policyId}/approve`, {
      method: 'POST',
      cookie: financeCookie,
      body: {},
    });
    assert.equal(selfApprove.status, 403, selfApprove.rawText);

    // Another authorized administrator (Super Admin) approves policy -> active
    const approvePol = await apiReq(`/api/enterprise/finance/policies/${policyId}/approve`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: {},
    });
    assert.equal(approvePol.status, 200, approvePol.rawText);
  });

  test('4. Paid Order Calculates Commission Idempotently; Unpaid Order Gets Zero Commission', async () => {
    // Unpaid order
    const ordUnpaid = await apiReq('/api/orders', {
      method: 'POST',
      cookie: referredBuyerCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        guestShipping: {
          recipientName: 'Pembeli Referral A',
          phoneWhatsapp: '+628111000600',
          streetLine: 'Jl. Dago No. 11',
          city: 'Bandung',
          province: 'Jawa Barat',
          postalCode: '40135',
        },
        items: [{ productId, variantId, quantity: 1 }],
      },
    });
    assert.equal(ordUnpaid.status, 201, ordUnpaid.rawText);
    unpaidOrderId = ordUnpaid.data.order.id;

    const evalUnpaid = await apiReq(
      `/api/enterprise/finance/commissions/evaluate/${unpaidOrderId}`,
      { method: 'POST', cookie: financeCookie, body: {} }
    );
    assert.equal(evalUnpaid.status, 200, evalUnpaid.rawText);
    assert.equal(evalUnpaid.data.createdCount, 0);

    // Paid order (2 units x 200,000 = 400,000 -> 10% = 40,000 commission for Partner A)
    const ordPaid = await apiReq('/api/orders', {
      method: 'POST',
      cookie: referredBuyerCookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        guestShipping: {
          recipientName: 'Pembeli Referral A',
          phoneWhatsapp: '+628111000600',
          streetLine: 'Jl. Dago No. 12',
          city: 'Bandung',
          province: 'Jawa Barat',
          postalCode: '40135',
        },
        items: [{ productId, variantId, quantity: 2 }],
      },
    });
    assert.equal(ordPaid.status, 201, ordPaid.rawText);
    paidOrderId = ordPaid.data.order.id;

    const verifyPaid = await apiReq(`/api/enterprise/orders/${paidOrderId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-PAID-002' },
    });
    assert.equal(verifyPaid.status, 200, verifyPaid.rawText);

    // Re-evaluating the same paid order must be strictly idempotent (0 new duplicates)
    const reEval = await apiReq(
      `/api/enterprise/finance/commissions/evaluate/${paidOrderId}`,
      { method: 'POST', cookie: financeCookie, body: {} }
    );
    assert.equal(reEval.status, 200, reEval.rawText);
    assert.equal(reEval.data.createdCount, 0);

    const commsRes = await apiReq('/api/enterprise/finance/commissions', {
      cookie: financeCookie,
    });
    assert.equal(commsRes.status, 200, commsRes.rawText);
    assert.equal(commsRes.data.items.length, 1);
    const comm = commsRes.data.items[0];
    commissionId = comm.id;
    assert.equal(comm.partnerId, partnerAProfileId);
    assert.equal(comm.eligibleBaseAmount, 400000);
    assert.equal(comm.commissionAmount, 40000);
    assert.equal(comm.status, 'pending_review');
  });

  test('5. Commission Approval Credits Partner A Wallet Ledger; Beneficiary Self-Approval Blocked; Partner B Isolated', async () => {
    // Finance Officer approves Partner A's commission -> credits wallet ledger (+40,000)
    const approveComm = await apiReq(
      `/api/enterprise/finance/commissions/${commissionId}/decision`,
      {
        method: 'POST',
        cookie: financeCookie,
        body: { action: 'approve', notes: 'Terverifikasi sesuai kebijakan' },
      }
    );
    assert.equal(approveComm.status, 200, approveComm.rawText);

    // Verify Partner A sees Rp 40.000 available balance & ledger entry
    const walletARes = await apiReq('/api/portal/wallet', { cookie: partnerACookie });
    assert.equal(walletARes.status, 200, walletARes.rawText);
    assert.equal(walletARes.data.summary.availableBalance, 40000);
    assert.equal(walletARes.data.summary.totalCredited, 40000);
    assert.equal(walletARes.data.ledger.length, 1);
    assert.equal(walletARes.data.ledger[0].transactionType, 'COMMISSION_CREDIT');
    walletAId = walletARes.data.wallet.id;

    // Verify Partner B isolation (Partner B sees 0 balance, 0 commissions, 0 ledger rows)
    const walletBRes = await apiReq('/api/portal/wallet', { cookie: partnerBCookie });
    assert.equal(walletBRes.status, 200, walletBRes.rawText);
    assert.equal(walletBRes.data.summary.availableBalance, 0);
    assert.equal(walletBRes.data.ledger.length, 0);
    assert.equal(walletBRes.data.commissions.length, 0);

    // Beneficiary SoD check: apply & approve Admin+Partner, create a direct order commission for them, verify 403 on self-approve
    const apMePre = await apiReq('/api/auth/me', { cookie: adminPartnerCookie });
    const apMemberIdPre = apMePre.data.user.memberId;
    const apApp = await apiReq('/api/partners/applications', {
      method: 'POST',
      cookie: adminPartnerCookie,
      body: {
        applicantName: 'Admin Sekaligus Mitra',
        applicantMemberId: apMemberIdPre,
        companyOrStoreName: 'Hub Admin Mitra',
        email: 'adminpartner-p6@dgoinks.test',
        phoneWhatsapp: '+628111000300',
        cityProvince: 'Jakarta',
        district: 'Tebet',
        partnershipTier: 'reseller',
        businessSummary: 'Pengujian pemisahan tugas penerima manfaat.',
        acceptTerms: true,
        businessDetails: { salesChannel: 'Internal', storageReadiness: 'Gudang internal' },
      },
    });
    assert.equal(apApp.status, 201, apApp.rawText);
    const apApprove = await apiReq(`/api/admin/applications/${apApp.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Disetujui untuk uji pemisahan tugas' },
    });
    assert.equal(apApprove.status, 200, apApprove.rawText);

    const apPartnerInfo = await apiReq('/api/portal/wallet', { cookie: adminPartnerCookie });
    assert.equal(apPartnerInfo.status, 200, apPartnerInfo.rawText);
    const apMe = await apiReq('/api/auth/me', { cookie: adminPartnerCookie });
    const apMemberId = apMe.data.user.memberId;

    // Register buyer under adminPartner
    authRateLimiters.register.reset();
    const buyer2 = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Pembeli Referral AdminPartner',
        email: 'buyer2-p6@dgoinks.test',
        phoneWhatsapp: '+628111000700',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        referralMemberId: apMemberId,
        acceptTerms: true,
      },
    });
    assert.equal(buyer2.status, 201, buyer2.rawText);

    const ordAP = await apiReq('/api/orders', {
      method: 'POST',
      cookie: buyer2.cookie,
      body: {
        deliveryMode: 'delivery',
        paymentMethod: 'bank_transfer',
        warehouseId,
        guestShipping: {
          recipientName: 'Pembeli Referral AdminPartner',
          phoneWhatsapp: '+628111000700',
          streetLine: 'Jl. Tebet No. 1',
          city: 'Jakarta',
          province: 'DKI Jakarta',
          postalCode: '12810',
        },
        items: [{ productId, variantId, quantity: 1 }],
      },
    });
    assert.equal(ordAP.status, 201, ordAP.rawText);
    reversalOrderId = ordAP.data.order.id;

    const verifyAP = await apiReq(`/api/enterprise/orders/${reversalOrderId}/verify-payment`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { paymentReference: 'TRF-AP-001' },
    });
    assert.equal(verifyAP.status, 200, verifyAP.rawText);

    const commsAPList = await apiReq('/api/enterprise/finance/commissions', {
      cookie: financeCookie,
    });
    const apComm = commsAPList.data.items.find((c: any) => c.sourceOrderId === reversalOrderId);
    assert.ok(apComm);

    // Beneficiary adminPartner tries to approve their own commission -> MUST BE 403!
    const selfCommApprove = await apiReq(
      `/api/enterprise/finance/commissions/${apComm.id}/decision`,
      {
        method: 'POST',
        cookie: adminPartnerCookie,
        body: { action: 'approve', notes: 'Mencoba approve komisi sendiri' },
      }
    );
    assert.equal(selfCommApprove.status, 403);

    // Finance Officer approves it cleanly (20,000), then cancelling the order automatically reverses it
    const validAPApprove = await apiReq(
      `/api/enterprise/finance/commissions/${apComm.id}/decision`,
      {
        method: 'POST',
        cookie: financeCookie,
        body: { action: 'approve', notes: 'Disetujui oleh petugas berwenang berbeda' },
      }
    );
    assert.equal(validAPApprove.status, 200);

    // Order Cancellation triggers automatic COMMISSION_REVERSAL on credited commission
    const cancelOrd = await apiReq(`/api/operations/orders/${reversalOrderId}/status`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { orderStatus: 'cancelled', reason: 'Dibatalkan untuk uji pembalikan komisi' },
    });
    assert.equal(cancelOrd.status, 200);

    const apWalletAfterCancel = await apiReq('/api/portal/wallet', { cookie: adminPartnerCookie });
    assert.equal(apWalletAfterCancel.status, 200);
    assert.equal(apWalletAfterCancel.data.summary.availableBalance, 0);
    assert.ok(
      apWalletAfterCancel.data.ledger.some((l: any) => l.transactionType === 'COMMISSION_REVERSAL')
    );
  });

  test('6. Controlled Wallet Adjustments (Overdraft Blocked & SoD Enforced)', async () => {
    // Overdraft debit > available (40,000) must fail
    const overdraftReq = await apiReq('/api/enterprise/finance/adjustments', {
      method: 'POST',
      cookie: financeCookie,
      body: {
        walletId: walletAId,
        adjustmentType: 'debit',
        amount: 999999,
        reason: 'Penyesuaian debit melebihi saldo',
      },
    });
    assert.equal(overdraftReq.status, 400);

    // Legitimate credit adjustment +15,000 requested by Finance Officer
    const adjReq = await apiReq('/api/enterprise/finance/adjustments', {
      method: 'POST',
      cookie: financeCookie,
      body: {
        walletId: walletAId,
        adjustmentType: 'credit',
        amount: 15000,
        reason: 'Koreksi pembulatan rekonsiliasi manual',
        supportingReference: 'MEMO-FIN-001',
      },
    });
    assert.equal(adjReq.status, 201);
    adjustmentId = adjReq.data.id;

    // Requester self-approval blocked (403)
    const adjSelfApprove = await apiReq(
      `/api/enterprise/finance/adjustments/${adjustmentId}/decision`,
      {
        method: 'POST',
        cookie: financeCookie,
        body: { action: 'approve', decisionNotes: 'Self check' },
      }
    );
    assert.equal(adjSelfApprove.status, 403);

    // Super Admin approves -> Partner A balance becomes 40,000 + 15,000 = 55,000
    const adjApprove = await apiReq(
      `/api/enterprise/finance/adjustments/${adjustmentId}/decision`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action: 'approve', decisionNotes: 'Disetujui sesuai memo' },
      }
    );
    assert.equal(adjApprove.status, 200);

    const wCheck = await apiReq('/api/portal/wallet', { cookie: partnerACookie });
    assert.equal(wCheck.data.summary.availableBalance, 55000);
  });

  test('7. Settlement Batch Lifecycle, Fund Release on Cancellation & Reconciliation Clean Match', async () => {
    // Create & submit settlement #1 for 20,000 -> reserves funds (avail 35,000, reserved 20,000), then cancel -> releases back to 55,000
    const stlCancelCreate = await apiReq('/api/enterprise/finance/settlements', {
      method: 'POST',
      cookie: financeCookie,
      body: {
        walletId: walletAId,
        totalAmount: 20000,
        payoutChannelLabel: 'Manual Bank Transfer (Persiapan)',
        notes: 'Batch uji pembatalan',
        submitImmediately: true,
      },
    });
    assert.equal(stlCancelCreate.status, 201);
    const cancelBatchId = stlCancelCreate.data.id;

    const wReservedCheck = await apiReq('/api/portal/wallet', { cookie: partnerACookie });
    assert.equal(wReservedCheck.data.summary.availableBalance, 35000);
    assert.equal(wReservedCheck.data.summary.reservedBalance, 20000);

    const cancelBatch = await apiReq(
      `/api/enterprise/finance/settlements/${cancelBatchId}/transition`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { toStatus: 'CANCELLED', reason: 'Dibatalkan untuk pengujian rilis dana' },
      }
    );
    assert.equal(cancelBatch.status, 200);

    const wReleasedCheck = await apiReq('/api/portal/wallet', { cookie: partnerACookie });
    assert.equal(wReleasedCheck.data.summary.availableBalance, 55000);
    assert.equal(wReleasedCheck.data.summary.reservedBalance, 0);

    // Create & complete real settlement batch #2 for 30,000
    const stlCreate = await apiReq('/api/enterprise/finance/settlements', {
      method: 'POST',
      cookie: financeCookie,
      body: {
        walletId: walletAId,
        totalAmount: 30000,
        payoutChannelLabel: 'Transfer Bank BCA Manual',
        notes: 'Persiapan pencairan Partner A',
        submitImmediately: true,
      },
    });
    assert.equal(stlCreate.status, 201);
    batchId = stlCreate.data.id;

    // Creator Finance Officer cannot approve own settlement batch (403)
    const selfApproveBatch = await apiReq(
      `/api/enterprise/finance/settlements/${batchId}/transition`,
      {
        method: 'POST',
        cookie: financeCookie,
        body: { toStatus: 'APPROVED' },
      }
    );
    assert.equal(selfApproveBatch.status, 403);

    // Super Admin approves -> APPROVED
    const approveBatch = await apiReq(
      `/api/enterprise/finance/settlements/${batchId}/transition`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { toStatus: 'APPROVED', reason: 'Batch terverifikasi' },
      }
    );
    assert.equal(approveBatch.status, 200);

    // PROCESSING
    const processBatch = await apiReq(
      `/api/enterprise/finance/settlements/${batchId}/transition`,
      {
        method: 'POST',
        cookie: financeCookie,
        body: { toStatus: 'PROCESSING', reason: 'Proses transfer manual' },
      }
    );
    assert.equal(processBatch.status, 200);

    // PAID without externalReference must fail (400)
    const paidWithoutRef = await apiReq(
      `/api/enterprise/finance/settlements/${batchId}/transition`,
      {
        method: 'POST',
        cookie: financeCookie,
        body: { toStatus: 'PAID' },
      }
    );
    assert.equal(paidWithoutRef.status, 400);

    // PAID with externalReference succeeds and posts SETTLEMENT_DEBIT
    const paidBatch = await apiReq(
      `/api/enterprise/finance/settlements/${batchId}/transition`,
      {
        method: 'POST',
        cookie: financeCookie,
        body: { toStatus: 'PAID', externalReference: 'BCA-TRF-20261119-01' },
      }
    );
    assert.equal(paidBatch.status, 200);

    // RECONCILED
    const reconcileBatch = await apiReq(
      `/api/enterprise/finance/settlements/${batchId}/transition`,
      {
        method: 'POST',
        cookie: superAdminCookie,
        body: { toStatus: 'RECONCILED', reason: 'Bukti transfer cocok dengan mutasi bank' },
      }
    );
    assert.equal(reconcileBatch.status, 200);

    // Partner A final available balance = 55,000 - 30,000 = 25,000; reserved = 0
    const finalWalletA = await apiReq('/api/portal/wallet', { cookie: partnerACookie });
    assert.equal(finalWalletA.data.summary.availableBalance, 25000);
    assert.equal(finalWalletA.data.summary.reservedBalance, 0);

    // Run ledger reconciliation -> matched with 0 variance
    const reconRun = await apiReq('/api/enterprise/finance/reconciliations', {
      method: 'POST',
      cookie: financeCookie,
      body: { notes: 'Rekonsiliasi integrasi Prompt 6' },
    });
    assert.equal(reconRun.status, 201, reconRun.rawText);
    assert.equal(reconRun.data.evaluation.status, 'matched');
    assert.equal(reconRun.data.evaluation.varianceAmount, 0);

    // Verify CSV report export & Financial Audit Logs
    const csvRes = await apiReq('/api/enterprise/finance/reports?format=csv', {
      cookie: financeCookie,
    });
    assert.equal(csvRes.status, 200, csvRes.rawText);
    assert.ok(csvRes.rawText.includes('No. Komisi'));
    assert.ok(csvRes.rawText.includes('Toko Herbal Nusantara A'));
    assert.ok(csvRes.rawText.includes('40000'));

    const walletCsvRes = await apiReq(
      '/api/enterprise/finance/reports?type=wallet_balances&format=csv',
      { cookie: financeCookie }
    );
    assert.equal(walletCsvRes.status, 200, walletCsvRes.rawText);
    assert.ok(walletCsvRes.rawText.includes('Tersedia'));
    assert.ok(walletCsvRes.rawText.includes('25000'));

    const auditRes = await apiReq('/api/enterprise/finance/audit-logs', {
      cookie: financeCookie,
    });
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.data.items.length >= 6);
  });
});
