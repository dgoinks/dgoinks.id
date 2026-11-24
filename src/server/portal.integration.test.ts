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
import { passwordResetTokens, roles, users } from '../db/schema';
import { SESSION_COOKIE_NAME, generatePasswordResetToken, hashTokenDigest } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-portal-int-${process.pid}-${Date.now()}.db`);

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;
let originalSmtpHost: string | undefined;
let originalSmtpFrom: string | undefined;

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
): Promise<{ status: number; res: Response; data: any; cookie: string }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers ?? {}),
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
    res,
    data,
    cookie: extractCookieHeader(res),
  };
}

describe('DGOINKS Prompt 3 Portal Integration Tests', () => {
  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalSmtpHost = process.env.SMTP_HOST;
    originalSmtpFrom = process.env.SMTP_FROM;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_FROM;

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
    if (originalSmtpHost !== undefined) process.env.SMTP_HOST = originalSmtpHost;
    else delete process.env.SMTP_HOST;
    if (originalSmtpFrom !== undefined) process.env.SMTP_FROM = originalSmtpFrom;
    else delete process.env.SMTP_FROM;

    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // Ignore cleanup issues
    }
  });

  let adminCookie = '';
  let adminMemberId = '';
  let member1Cookie = '';
  let member1Id = '';
  let member1MemberId = '';
  let member1VerificationToken = '';

  test('1. Super Admin bootstrap & concurrent registrations issue strictly sequential unique Member IDs', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    // Bootstrap first Super Admin -> ID00001
    const adminRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Chief Admin AINK',
        email: 'chief.admin@aink.co.id',
        phoneWhatsapp: '+628111000001',
        password: 'StrongAdminPassword123!',
        confirmPassword: 'StrongAdminPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    assert.equal(adminRes.data.user.memberId, 'ID00001');
    assert.equal(adminRes.data.user.roleCode, 'super_admin');
    adminCookie = adminRes.cookie;
    adminMemberId = adminRes.data.user.memberId;

    // Concurrent Promise.all registrations -> ID00002..ID00007 without collisions or gaps
    const concurrentPayloads = Array.from({ length: 6 }, (_, idx) => ({
      fullName: `Concurrent Member ${idx + 1}`,
      email: `concurrent${idx + 1}@example.com`,
      phoneWhatsapp: `+62812000010${idx}`,
      password: 'ValidPassword123!',
      confirmPassword: 'ValidPassword123!',
      acceptTerms: true,
    }));

    const responses = await Promise.all(
      concurrentPayloads.map((body) =>
        apiJson('/api/auth/register', { method: 'POST', body })
      )
    );

    const assignedIds: string[] = [];
    for (const r of responses) {
      assert.equal(r.status, 201, `Expected 201, got ${r.status}: ${JSON.stringify(r.data)}`);
      assert.equal(r.data.user.roleCode, 'customer_member');
      assert.equal(r.data.emailDeliveryConfigured, false);
      assert.equal(r.data.emailVerificationStatus, 'pending_provider_configuration');
      assignedIds.push(r.data.user.memberId);
    }

    const sorted = [...assignedIds].sort();
    assert.deepEqual(sorted, ['ID00002', 'ID00003', 'ID00004', 'ID00005', 'ID00006', 'ID00007']);

    member1Cookie = responses[0].cookie;
    member1Id = responses[0].data.user.id;
    member1MemberId = responses[0].data.user.memberId;
    member1VerificationToken = responses[0].data.user.verificationToken;
    assert.ok(member1VerificationToken.startsWith('dgv_'));
  });

  test('2. Duplicate email/phone, weak password, missing terms & invalid referral are rejected cleanly', async () => {
    authRateLimiters.register.reset();

    // Duplicate email -> 409
    const dupEmail = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Duplicate Email User',
        email: 'CONCURRENT1@example.com',
        phoneWhatsapp: '+628199999901',
        password: 'ValidPassword123!',
        confirmPassword: 'ValidPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(dupEmail.status, 409);

    // Duplicate normalized phone (08... matches +628...) -> 409
    const dupPhone = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Duplicate Phone User',
        email: 'unique.phone@example.com',
        phoneWhatsapp: '0812-0000-100',
        password: 'ValidPassword123!',
        confirmPassword: 'ValidPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(dupPhone.status, 409);

    // Weak password & missing terms -> 400
    const weakRes = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Weak User',
        email: 'weak.user@example.com',
        phoneWhatsapp: '+628199999902',
        password: 'short',
        confirmPassword: 'mismatch',
        acceptTerms: false,
      },
    });
    assert.equal(weakRes.status, 400);
    assert.ok(weakRes.data.errors.password);
    assert.ok(weakRes.data.errors.confirmPassword);
    assert.ok(weakRes.data.errors.acceptTerms);

    // Invalid Referral Member ID -> 400
    const badRef = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Bad Ref User',
        email: 'badref@example.com',
        phoneWhatsapp: '+628199999903',
        password: 'ValidPassword123!',
        confirmPassword: 'ValidPassword123!',
        acceptTerms: true,
        referralMemberId: 'ID99999',
      },
    });
    assert.equal(badRef.status, 400);
    assert.ok(badRef.data.errors.referralMemberId);

    // Valid Direct Referral -> 201 & attributes referrer
    const goodRef = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Referred Member',
        email: 'referred@example.com',
        phoneWhatsapp: '+628199999904',
        password: 'ValidPassword123!',
        confirmPassword: 'ValidPassword123!',
        acceptTerms: true,
        referralMemberId: member1MemberId,
      },
    });
    assert.equal(goodRef.status, 201);
    assert.equal(goodRef.data.user.referredByMemberId, member1MemberId);

    // Check referrer's directReferralCount updated to 1
    const meCheck = await apiJson('/api/members/me', { cookie: member1Cookie });
    assert.equal(meCheck.status, 200);
    assert.equal(meCheck.data.member.directReferralCount, 1);
  });

  test('3. Login supports Email and Member ID, verifies CSRF origin policy & rate limiting', async () => {
    authRateLimiters.login.reset();

    // Login via Member ID (lowercase or uppercase)
    const loginById = await apiJson('/api/auth/login', {
      method: 'POST',
      body: {
        identifier: member1MemberId.toLowerCase(),
        password: 'ValidPassword123!',
      },
    });
    assert.equal(loginById.status, 200);
    assert.equal(loginById.data.user.memberId, member1MemberId);
    assert.ok(loginById.cookie);

    // Cross-origin CSRF rejected on cookie-authenticated mutation
    const csrfBlocked = await apiJson('/api/members/me', {
      method: 'PATCH',
      cookie: member1Cookie,
      headers: {
        Origin: 'https://malicious.attacker.example',
        Host: new URL(baseUrl).host,
      },
      body: { fullName: 'Hacked Name' },
    });
    assert.equal(csrfBlocked.status, 403);

    // Protected member fields rejected on self-service PATCH
    const roleTamper = await apiJson('/api/members/me', {
      method: 'PATCH',
      cookie: member1Cookie,
      body: { roleCode: 'distributor' },
    });
    assert.equal(roleTamper.status, 403);

    // Valid self-service profile update succeeds
    const validUpdate = await apiJson('/api/members/me', {
      method: 'PATCH',
      cookie: member1Cookie,
      body: {
        fullName: 'Updated Member One',
        phoneWhatsapp: '+628120000199',
      },
    });
    assert.equal(validUpdate.status, 200);
    assert.equal(validUpdate.data.member.fullName, 'Updated Member One');

    // Rate limiting kicks in after LOGIN_MAX attempts (default 12)
    authRateLimiters.login.reset();
    let got429 = false;
    for (let i = 0; i < 15; i += 1) {
      const attempt = await apiJson('/api/auth/login', {
        method: 'POST',
        body: { identifier: member1MemberId, password: 'WrongPassword123!' },
      });
      if (attempt.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true);
    authRateLimiters.login.reset();
  });

  test('4. Digital Member Card QR generation & Public Verification (/api/members/verify/:id)', async () => {
    const cardRes = await apiJson('/api/members/me/card', { cookie: member1Cookie });
    assert.equal(cardRes.status, 200);
    assert.equal(cardRes.data.card.memberId, member1MemberId);
    assert.ok(cardRes.data.card.qrDataUrl.startsWith('data:image/png;base64,'));
    assert.ok(cardRes.data.card.verifyPath.includes(member1VerificationToken));

    // Public verification for active member: exposes membership fields only, NEVER email/phone
    const verifyRes = await apiJson(`/api/members/verify/${member1VerificationToken}`);
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.valid, true);
    assert.equal(verifyRes.data.isActive, true);
    assert.equal(verifyRes.data.member.memberId, member1MemberId);
    assert.equal(verifyRes.data.member.fullName, 'Updated Member One');
    assert.equal(verifyRes.data.member.email, undefined);
    assert.equal(verifyRes.data.member.phoneWhatsapp, undefined);

    // Invalid token -> 404
    const invalidVerify = await apiJson('/api/members/verify/dgv_nonexistent_token');
    assert.equal(invalidVerify.status, 404);
    assert.equal(invalidVerify.data.valid, false);
  });

  test('5. Password change, forgot password honesty, single-use reset token & suspension', async () => {
    authRateLimiters.passwordReset.reset();

    // Forgot password when email transport unconfigured reports honestly without leaking reset token
    const forgotRes = await apiJson('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'concurrent1@example.com' },
    });
    assert.equal(forgotRes.status, 200);
    assert.equal(forgotRes.data.emailDeliveryConfigured, false);
    assert.equal(forgotRes.data.token, undefined);

    // Change password rotates session & invalidates old session cookie
    const changeRes = await apiJson('/api/auth/change-password', {
      method: 'POST',
      cookie: member1Cookie,
      body: {
        currentPassword: 'ValidPassword123!',
        newPassword: 'EvenStrongerPassword123!',
        confirmNewPassword: 'EvenStrongerPassword123!',
      },
    });
    assert.equal(changeRes.status, 200);
    const rotatedCookie = changeRes.cookie;
    assert.ok(rotatedCookie && rotatedCookie !== member1Cookie);

    const oldCookieMe = await apiJson('/api/members/me', { cookie: member1Cookie });
    assert.equal(oldCookieMe.status, 401);

    const newCookieMe = await apiJson('/api/members/me', { cookie: rotatedCookie });
    assert.equal(newCookieMe.status, 200);

    // Direct DB single-use password reset token test (expired vs valid + reuse blocked)
    const db = getDb()!;
    const expiredRaw = generatePasswordResetToken();
    await db.insert(passwordResetTokens).values({
      id: crypto.randomUUID(),
      userId: member1Id,
      tokenHash: hashTokenDigest(expiredRaw),
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const expiredReset = await apiJson('/api/auth/reset-password', {
      method: 'POST',
      body: {
        token: expiredRaw,
        newPassword: 'ResetPassword999!',
        confirmNewPassword: 'ResetPassword999!',
      },
    });
    assert.equal(expiredReset.status, 400);

    const validRaw = generatePasswordResetToken();
    await db.insert(passwordResetTokens).values({
      id: crypto.randomUUID(),
      userId: member1Id,
      tokenHash: hashTokenDigest(validRaw),
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    const validReset = await apiJson('/api/auth/reset-password', {
      method: 'POST',
      body: {
        token: validRaw,
        newPassword: 'ResetPassword999!',
        confirmNewPassword: 'ResetPassword999!',
      },
    });
    assert.equal(validReset.status, 200);

    // Token reuse blocked
    const reuseReset = await apiJson('/api/auth/reset-password', {
      method: 'POST',
      body: {
        token: validRaw,
        newPassword: 'AnotherPassword999!',
        confirmNewPassword: 'AnotherPassword999!',
      },
    });
    assert.equal(reuseReset.status, 400);

    // Previous session invalidated by password reset
    const afterResetMe = await apiJson('/api/members/me', { cookie: rotatedCookie });
    assert.equal(afterResetMe.status, 401);

    // Re-login with reset password
    const relogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { identifier: member1MemberId, password: 'ResetPassword999!' },
    });
    assert.equal(relogin.status, 200);
    member1Cookie = relogin.cookie;
  });

  test('6. Partner application submission, non-self approval governance & chronological history', async () => {
    // Member 1 submits DGOINKS Hub application via /api/partners/applications
    const applyRes = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: member1Cookie,
      body: {
        applicantName: 'Updated Member One',
        companyOrStoreName: 'Hub Herbal Bandung',
        email: 'concurrent1@example.com',
        phoneWhatsapp: '+628120000199',
        cityProvince: 'Bandung, West Java',
        district: 'Coblong',
        partnershipTier: 'dgoinks_hub',
        businessSummary:
          'Dedicated ground-floor hub location in North Bandung serving surrounding resellers and community customers.',
        acceptTerms: true,
        businessDetails: {
          storageCapacityDesc: '18 sqm ambient dry room',
          operatingSchedule: 'Mon-Sat 09:00-17:00 WIB',
        },
      },
    });
    assert.equal(applyRes.status, 201);
    const applicationId = applyRes.data.id;
    assert.equal(applyRes.data.reviewStatus, 'pending_review');

    // Status tracking shows pending_review & role remains customer_member
    const statusRes = await apiJson('/api/partners/applications/me/status', {
      cookie: member1Cookie,
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.latestApplication.reviewStatus, 'pending_review');
    assert.equal(statusRes.data.history.length, 1);

    const stillMember = await apiJson('/api/members/me', { cookie: member1Cookie });
    assert.equal(stillMember.data.member.roleCode, 'customer_member');

    // Admin tries submitting own application and self-approving -> 403 blocked!
    const adminApply = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        applicantName: 'Chief Admin AINK',
        companyOrStoreName: 'Admin Conflict Store',
        email: 'chief.admin@aink.co.id',
        phoneWhatsapp: '+628111000001',
        cityProvince: 'Jakarta',
        district: 'Setiabudi',
        partnershipTier: 'reseller',
        businessSummary: 'Self-approval conflict check summary exceeding thirty characters.',
        acceptTerms: true,
        businessDetails: {
          salesChannel: 'Direct retail showroom',
        },
      },
    });
    assert.equal(adminApply.status, 201);

    const selfApprove = await apiJson(`/api/admin/applications/${adminApply.data.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Self try' },
    });
    assert.equal(selfApprove.status, 403);

    // Rejection without decision reason -> 400
    const rejectNoReason = await apiJson(`/api/admin/applications/${applicationId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { reviewStatus: 'rejected', reviewNotes: '' },
    });
    assert.equal(rejectNoReason.status, 400);

    // Super Admin advances Member 1 application: under_review -> approved
    const underReview = await apiJson(`/api/admin/applications/${applicationId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { reviewStatus: 'under_review', reviewNotes: 'Verifying Bandung hub facility.' },
    });
    assert.equal(underReview.status, 200);

    const approve = await apiJson(`/api/admin/applications/${applicationId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Facility verified and approved.' },
    });
    assert.equal(approve.status, 200);
    assert.equal(approve.data.provisionedUserAccount, true);

    // Member 1 now has active dgoinks_hub role & partnerProfile & 3 chronological history entries
    const updatedMember = await apiJson('/api/members/me', { cookie: member1Cookie });
    assert.equal(updatedMember.status, 200);
    assert.equal(updatedMember.data.member.roleCode, 'dgoinks_hub');
    assert.ok(updatedMember.data.member.partnerProfile);
    assert.equal(updatedMember.data.member.partnerProfile.partnerTier, 'dgoinks_hub');

    const historyRes = await apiJson(`/api/admin/applications/${applicationId}/history`, {
      cookie: adminCookie,
    });
    assert.equal(historyRes.status, 200);
    assert.deepEqual(
      historyRes.data.items.map((h: any) => h.toStatus),
      ['pending_review', 'under_review', 'approved']
    );

    // Suspend Member 1 -> login blocked (403) and public verification masks active state
    const suspendRes = await apiJson(`/api/admin/users/${member1Id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { accountStatus: 'suspended' },
    });
    assert.equal(suspendRes.status, 200);

    const suspendedMe = await apiJson('/api/members/me', { cookie: member1Cookie });
    assert.equal(suspendedMe.status, 401);

    const suspendedLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { identifier: member1MemberId, password: 'ResetPassword999!' },
    });
    assert.equal(suspendedLogin.status, 403);

    const suspendedVerify = await apiJson(`/api/members/verify/${member1VerificationToken}`);
    assert.equal(suspendedVerify.status, 200);
    assert.equal(suspendedVerify.data.isActive, false);
    assert.equal(suspendedVerify.data.status, 'suspended');
  });

  test('7. Cross-site iframe Bearer fallback works without cookies and rotates/revokes cleanly', async () => {
    const loginRes = await apiJson('/api/auth/login', {
      method: 'POST',
      headers: {
        Origin: 'https://preview-app.run.app',
        Host: '127.0.0.1:8080',
        'X-Forwarded-Host': 'preview-app.run.app',
        'X-Forwarded-Proto': 'https',
      },
      body: {
        identifier: 'chief.admin@aink.co.id',
        password: 'StrongAdminPassword123!',
      },
    });
    assert.equal(loginRes.status, 200);
    assert.ok(typeof loginRes.data.sessionToken === 'string' && loginRes.data.sessionToken.length > 20);

    const setCookieHeader = loginRes.res.headers.get('set-cookie') ?? '';
    assert.ok(setCookieHeader.includes('SameSite=None'));
    assert.ok(setCookieHeader.includes('Secure'));
    assert.ok(setCookieHeader.includes('Partitioned'));

    const bearerHeader = { Authorization: `Bearer ${loginRes.data.sessionToken}` };

    // Authenticated portal & member card fetches succeed with Bearer token and no Cookie header
    const overviewRes = await apiJson('/api/portal/overview', { headers: bearerHeader });
    assert.equal(overviewRes.status, 200);
    assert.equal(overviewRes.data.user.email, 'chief.admin@aink.co.id');

    const cardRes = await apiJson('/api/members/me/card', { headers: bearerHeader });
    assert.equal(cardRes.status, 200);
    assert.equal(cardRes.data.card.memberId, 'ID00001');

    // Logout revokes the Bearer token in Turso
    const logoutRes = await apiJson('/api/auth/logout', {
      method: 'POST',
      headers: bearerHeader,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await apiJson('/api/portal/overview', { headers: bearerHeader });
    assert.equal(afterLogout.status, 401);
  });
});
