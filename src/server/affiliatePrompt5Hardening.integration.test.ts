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
  affiliateProfiles,
  partnerProfiles,
  partnerWallets,
  walletLedger,
} from '../db/schema';
import { mapCommissionStatusLabelId } from '../shared/commissionWallet';
import { registerAffiliateCenterRoutes } from './affiliateCenterRoutes';
import { registerEnterpriseAdminRoutes } from './enterpriseAdminRoutes';
import { registerPrompt6FinanceRoutes } from './prompt6FinanceRoutes';
import { authRateLimiters, registerStage2Routes } from './stage2Routes';
import { registerStage3Routes } from './stage3Routes';
import { registerUnifiedPartnershipRoutes } from './unifiedPartnershipRoutes';

const TEMP_DB_PATH = path.join(
  os.tmpdir(),
  `dgoinks-aff-prompt5-hardening-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
);

describe('Prompt 05 Hardening: Min Payout Setting, Bank Verification, Ledger Authority & 7 Status Labels', () => {
  let server: http.Server;
  let baseUrl = '';
  const originalDbUrl = process.env.TURSO_DATABASE_URL;
  const originalDbToken = process.env.TURSO_AUTH_TOKEN;
  const originalAppUrl = process.env.APP_URL;

  async function apiReq(
    urlPath: string,
    opts?: {
      method?: string;
      cookie?: string;
      body?: Record<string, unknown>;
    }
  ) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: opts?.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        ...(opts?.cookie ? { Cookie: opts.cookie } : {}),
      },
      body: opts?.body ? JSON.stringify(opts.body) : undefined,
    });
    const rawText = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      data = rawText;
    }
    const setCookieHeader = res.headers.getSetCookie?.() ?? [];
    const cookie = setCookieHeader.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, data, rawText, cookie };
  }

  before(async () => {
    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.APP_URL = 'MY_APP_URL'; // placeholder MUST be ignored (no fake domain!)
    resetDbClientCache();
    await bootstrapTursoDatabase();

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    registerStage2Routes(app);
    registerStage3Routes(app);
    registerEnterpriseAdminRoutes(app);
    registerUnifiedPartnershipRoutes(app);
    registerAffiliateCenterRoutes(app);
    registerPrompt6FinanceRoutes(app);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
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
    if (originalAppUrl !== undefined) process.env.APP_URL = originalAppUrl;
    else delete process.env.APP_URL;
    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // ignore cleanup error
    }
  });

  test('maps all 7 canonical Prompt 05 Indonesian commission labels accurately', () => {
    assert.equal(mapCommissionStatusLabelId('pending_review'), 'MENUNGGU');
    assert.equal(mapCommissionStatusLabelId('eligible'), 'MEMENUHI SYARAT');
    assert.equal(mapCommissionStatusLabelId('approved'), 'DISETUJUI');
    assert.equal(mapCommissionStatusLabelId('credited'), 'DAPAT DICAIRKAN');
    assert.equal(mapCommissionStatusLabelId('paid'), 'DIBAYAR');
    assert.equal(mapCommissionStatusLabelId('credited', { isPaidOut: true }), 'DIBAYAR');
    assert.equal(mapCommissionStatusLabelId('cancelled'), 'DIBATALKAN');
    assert.equal(mapCommissionStatusLabelId('rejected'), 'DIBATALKAN');
    assert.equal(mapCommissionStatusLabelId('reversed'), 'DIKEMBALIKAN');
  });

  test('bank profile persistence without partner_profiles, Admin verify/reject bank, min payout config, APP_URL & atomic payout guard', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const db = getDb()!;

    // 1. Bootstrap Super Admin
    const sa = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Prompt5',
        email: 'sa-p5@dgoinks.test',
        phoneWhatsapp: '+628119900001',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      },
    });
    assert.equal(sa.status, 201, sa.rawText);
    const saCookie = sa.cookie;

    // 2. Register & activate Affiliate Reseller through strict 4-gate onboarding
    const aff = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Rina Affiliate Prompt5',
        email: 'rina-p5@dgoinks.test',
        phoneWhatsapp: '+628119900002',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(aff.status, 201, aff.rawText);
    const affCookie = aff.cookie;
    const affUserId = aff.data.user.id;

    const appRes = await apiReq('/api/partnership/applications', {
      method: 'POST',
      cookie: affCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Rina Affiliate Prompt5',
        companyOrStoreName: 'Gerai Alami Rina',
        phoneWhatsapp: '+628119900002',
        cityProvince: 'Jakarta Selatan, DKI Jakarta',
        district: 'Kebayoran Baru',
        businessSummary: 'Promosi produk alami resmi DGOINKS.',
      },
    });
    assert.equal(appRes.status, 201, appRes.rawText);
    const appId = appRes.data.item.id;

    await apiReq(`/api/partnership/applications/${appId}/agreement`, {
      method: 'POST',
      cookie: affCookie,
      body: { accepted: true, signatureText: 'Rina Affiliate Prompt5' },
    });
    assert.equal(
      (await apiReq(`/api/partnership/applications/${appId}/submit`, { method: 'POST', cookie: affCookie, body: {} })).status,
      200
    );
    assert.equal(
      (
        await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
          method: 'POST',
          cookie: saCookie,
          body: { action: 'initial_approve', reason: 'Data pengajuan lengkap' },
        })
      ).status,
      200
    );
    const initPay = await apiReq(`/api/partnership/applications/${appId}/payment/initiate`, {
      method: 'POST',
      cookie: affCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    assert.ok(initPay.status === 200 || initPay.status === 201, initPay.rawText);
    assert.equal(
      (
        await apiReq(`/api/partnership/applications/${appId}/payment/proof`, {
          method: 'POST',
          cookie: affCookie,
          body: { gatewayReference: 'QR-P5-001', proofNotes: 'Lunas Rp50.000' },
        })
      ).status,
      200
    );
    // Uploading proof must NOT activate Affiliate
    const ovBeforeVerify = await apiReq('/api/affiliate/overview', { cookie: affCookie });
    assert.equal(ovBeforeVerify.status, 403);

    assert.equal(
      (
        await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
          method: 'POST',
          cookie: saCookie,
          body: { action: 'verify_payment', reason: 'Mutasi QRIS Rp50.000 sesuai' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiReq(`/api/enterprise/partnership/applications/${appId}/action`, {
          method: 'POST',
          cookie: saCookie,
          body: { action: 'activate', reason: 'Aktivasi resmi Affiliate Prompt 05' },
        })
      ).status,
      200
    );

    // 3. Overview ignores placeholder APP_URL='MY_APP_URL' and exposes live origin + unset minimum payout (NOT hardcoded 10000)
    const ov = await apiReq('/api/affiliate/overview', { cookie: affCookie });
    assert.equal(ov.status, 200, ov.rawText);
    assert.equal(ov.data.baseUrl, baseUrl);
    assert.equal(ov.data.settings.minimumPayoutIdr, null);
    assert.equal(ov.data.settings.minimumPayoutConfigured, false);
    assert.equal(ov.data.bankProfile.verificationStatus, 'UNSET');

    // Ensure standalone affiliate_profiles persistence even when NO partner_profiles row exists
    await db.delete(partnerProfiles).where(eq(partnerProfiles.userId, affUserId));
    const ppRows = await db.select().from(partnerProfiles).where(eq(partnerProfiles.userId, affUserId));
    assert.equal(ppRows.length, 0);

    // 4. Save bank details -> MUST persist to affiliate_profiles even without partner_profiles row
    const saveBank = await apiReq('/api/affiliate/bank-profile', {
      method: 'PUT',
      cookie: affCookie,
      body: {
        bankName: 'BCA',
        bankAccountNumber: '1122334455',
        bankAccountHolder: 'Rina Affiliate Prompt5',
      },
    });
    assert.equal(saveBank.status, 200, saveBank.rawText);
    assert.equal(saveBank.data.bankProfile.verificationStatus, 'PENDING');

    const [affRow] = await db.select().from(affiliateProfiles).where(eq(affiliateProfiles.userId, affUserId));
    assert.equal(affRow.bankName, 'BCA');
    assert.equal(affRow.bankAccountNumber, '1122334455');
    assert.equal(affRow.bankVerificationStatus, 'PENDING');

    // Restore partner_profiles row to test wallet_ledger authority & concurrent payout guard
    const restoredPartnerId = 'pp-p5-test';
    await db.insert(partnerProfiles).values({
      id: restoredPartnerId,
      userId: affUserId,
      partnerCode: 'PRT-P5-001',
      partnerTier: 'reseller',
      businessName: 'Gerai Alami Rina',
      contactPerson: 'Rina Affiliate Prompt5',
      phoneWhatsapp: '+628119900002',
      cityProvince: 'Jakarta Selatan, DKI Jakarta',
      verificationStatus: 'approved',
    });
    const walletId = 'wal-p5-test';
    await db.insert(partnerWallets).values({
      id: walletId,
      partnerId: restoredPartnerId,
      userId: affUserId,
      currency: 'IDR',
      availableBalance: 25000,
      pendingBalance: 0,
      reservedBalance: 0,
      totalCredited: 25000,
      totalDebited: 0,
    });
    await db.insert(walletLedger).values({
      id: 'wled-p5-01',
      entryNumber: 'LED-P5-001',
      walletId,
      partnerId: restoredPartnerId,
      direction: 'credit',
      transactionType: 'COMMISSION_CREDIT',
      amount: 25000,
      balanceBeforeAvailable: 0,
      balanceAfterAvailable: 25000,
      referenceType: 'commission_records',
      referenceId: 'comm-p5-01',
      idempotencyKey: 'idem-wled-p5-01',
      description: 'Kredit uji komisi Rp25.000',
      createdByUserId: affUserId,
    });

    // 5. Admin rejects bank -> payout using that account MUST be blocked
    const rejBank = await apiReq(`/api/enterprise/affiliate-center/affiliates/${affUserId}/verify-bank`, {
      method: 'PATCH',
      cookie: saCookie,
      body: { bankVerificationStatus: 'REJECTED', note: 'Nomor rekening tidak cocok.' },
    });
    assert.equal(rejBank.status, 200, rejBank.rawText);
    const blockedPayout = await apiReq('/api/affiliate/payouts', {
      method: 'POST',
      cookie: affCookie,
      body: {
        requestedAmount: 5000,
        bankName: 'BCA',
        bankAccountNumber: '1122334455',
        bankAccountHolder: 'Rina Affiliate Prompt5',
      },
    });
    assert.equal(blockedPayout.status, 400, blockedPayout.rawText);

    // 6. Updating bank details resets verification to PENDING; Admin verifies it -> VERIFIED
    await apiReq('/api/affiliate/bank-profile', {
      method: 'PUT',
      cookie: affCookie,
      body: {
        bankName: 'BCA',
        bankAccountNumber: '1122334499',
        bankAccountHolder: 'Rina Affiliate Prompt5',
      },
    });
    const verBank = await apiReq(`/api/enterprise/affiliate-center/affiliates/${affUserId}/verify-bank`, {
      method: 'PATCH',
      cookie: saCookie,
      body: { bankVerificationStatus: 'VERIFIED', note: 'Buku tabungan sesuai.' },
    });
    assert.equal(verBank.status, 200, verBank.rawText);

    // 7. Admin sets minimum payout to Rp20.000 -> Rp5.000 rejected, Rp20.000 succeeds
    const saveMin = await apiReq('/api/enterprise/affiliate-center/settings', {
      method: 'PUT',
      cookie: saCookie,
      body: {
        defaultCommissionRateBps: 500,
        attributionWindowDays: 30,
        attributionModel: 'last_click',
        minimumPayoutIdr: 20000,
      },
    });
    assert.equal(saveMin.status, 200, saveMin.rawText);
    assert.equal(saveMin.data.settings.minimumPayoutIdr, 20000);

    const belowMin = await apiReq('/api/affiliate/payouts', {
      method: 'POST',
      cookie: affCookie,
      body: {
        requestedAmount: 5000,
        bankName: 'BCA',
        bankAccountNumber: '1122334499',
        bankAccountHolder: 'Rina Affiliate Prompt5',
      },
    });
    assert.equal(belowMin.status, 400, belowMin.rawText);
    assert.match(belowMin.data.message, /20\.000/);

    // 8. Concurrent double-payout attempt of Rp20.000 each against Rp25.000 balance -> strictly 1 succeeds!
    const [p1, p2] = await Promise.all([
      apiReq('/api/affiliate/payouts', {
        method: 'POST',
        cookie: affCookie,
        body: {
          requestedAmount: 20000,
          bankName: 'BCA',
          bankAccountNumber: '1122334499',
          bankAccountHolder: 'Rina Affiliate Prompt5',
        },
      }),
      apiReq('/api/affiliate/payouts', {
        method: 'POST',
        cookie: affCookie,
        body: {
          requestedAmount: 20000,
          bankName: 'BCA',
          bankAccountNumber: '1122334499',
          bankAccountHolder: 'Rina Affiliate Prompt5',
        },
      }),
    ]);
    const statuses = [p1.status, p2.status].sort();
    assert.deepEqual(statuses, [201, 400], `Expected [201, 400], got ${JSON.stringify(statuses)}`);
  });
});
