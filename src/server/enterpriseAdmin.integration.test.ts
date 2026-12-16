import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { eq } from 'drizzle-orm';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import { userSessions } from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-enterprise-int-${process.pid}-${Date.now()}.db`);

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

describe('DGOINKS Enterprise Administration & Management Control Center Integration Tests', () => {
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
  let adminCookie = '';
  let financeCookie = '';
  let reportingCookie = '';
  let inventoryCookie = '';
  let memberCookie = '';
  let memberId = '';
  let customUserId = '';
  let customUserCookie = '';
  let orderIdForPayment = '';

  const registerUser = async (name: string, email: string, phone: string) => {
    authRateLimiters.register.reset();
    const r = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: name,
        email,
        phoneWhatsapp: phone,
        password: 'ValidPassword123!',
        confirmPassword: 'ValidPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return { id: r.data.user.id as string, cookie: r.cookie };
  };

  test('1. RBAC entry gates block plain customers & enforce staff permissions', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const sa = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Enterprise',
        email: 'super@aink.co.id',
        phoneWhatsapp: '+628110000100',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(sa.status, 201);
    superAdminCookie = sa.cookie;
    superAdminId = sa.data.user.id;

    const mem = await registerUser('=SUM(1,2) Customer', 'member.ent@example.com', '+628120000201');
    memberCookie = mem.cookie;
    memberId = mem.id;

    // Customer cannot enter /api/enterprise/me-permissions or /overview
    const memPerm = await apiReq('/api/enterprise/me-permissions', { cookie: memberCookie });
    assert.equal(memPerm.status, 403);
    const memOver = await apiReq('/api/enterprise/overview', { cookie: memberCookie });
    assert.equal(memOver.status, 403);

    const adm = await registerUser('Operations Admin', 'admin.ent@aink.co.id', '+628120000202');
    const fin = await registerUser('Finance Officer', 'finance@aink.co.id', '+628120000203');
    const rep = await registerUser('Reporting Officer', 'reporting@aink.co.id', '+628120000204');
    const inv = await registerUser('Inventory Manager', 'inventory@aink.co.id', '+628120000205');
    const custStaff = await registerUser('Custom Staff', 'custom@aink.co.id', '+628120000206');

    adminCookie = adm.cookie;
    financeCookie = fin.cookie;
    reportingCookie = rep.cookie;
    inventoryCookie = inv.cookie;
    customUserId = custStaff.id;
    customUserCookie = custStaff.cookie;

    // Assign roles via Super Admin
    for (const [uid, rc] of [
      [adm.id, 'admin'],
      [fin.id, 'finance_officer'],
      [rep.id, 'reporting_officer'],
      [inv.id, 'inventory_manager'],
    ] as const) {
      const patchRes = await apiReq(`/api/enterprise/users/${uid}`, {
        method: 'PATCH',
        cookie: superAdminCookie,
        body: { roleCode: rc },
      });
      assert.equal(patchRes.status, 200, JSON.stringify(patchRes.data));
    }

    // Admin CANNOT assign admin or super_admin role (anti-escalation)
    const escalRes = await apiReq(`/api/enterprise/users/${memberId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { roleCode: 'super_admin' },
    });
    assert.equal(escalRes.status, 403);

    // Inventory Manager allowed overview (dashboard.view) but denied /api/enterprise/users (403)
    const invOver = await apiReq('/api/enterprise/overview', { cookie: inventoryCookie });
    assert.equal(invOver.status, 200);
    const invUsers = await apiReq('/api/enterprise/users', { cookie: inventoryCookie });
    assert.equal(invUsers.status, 403);
  });

  test('2. Custom roles start with 0 permissions & suspension revokes active sessions', async () => {
    // Non-super-admin cannot create custom role
    const adminCreateRole = await apiReq('/api/enterprise/roles', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        code: 'auditor_readonly',
        displayName: 'Read-only Auditor',
        description: 'Audits logs without modifying system state',
      },
    });
    assert.equal(adminCreateRole.status, 403);

    // Super Admin creates custom role -> starts with 0 grants
    const saCreateRole = await apiReq('/api/enterprise/roles', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        code: 'auditor_readonly',
        displayName: 'Read-only Auditor',
        description: 'Audits logs without modifying system state',
      },
    });
    assert.equal(saCreateRole.status, 201);
    assert.equal(saCreateRole.data.role.grants.length, 0);

    // Assign custom role to customUserId -> has 0 grants, so cannot view users or overview yet
    const assignCustom = await apiReq(`/api/enterprise/users/${customUserId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { roleCode: 'auditor_readonly' },
    });
    assert.equal(assignCustom.status, 200);

    const noPermUsers = await apiReq('/api/enterprise/users', { cookie: customUserCookie });
    assert.equal(noPermUsers.status, 403);

    // Super Admin cannot remove its own roles/settings authority
    const lockoutAttempt = await apiReq('/api/enterprise/roles/super_admin/permissions', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: { grants: [{ moduleKey: 'dashboard', actionKey: 'view', dataScope: 'all' }] },
    });
    assert.equal(lockoutAttempt.status, 400);

    // Grant audit_logs.view & dashboard.view explicitly to auditor_readonly
    const grantAudit = await apiReq('/api/enterprise/roles/auditor_readonly/permissions', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: {
        grants: [
          { moduleKey: 'dashboard', actionKey: 'view', dataScope: 'all' },
          { moduleKey: 'audit_logs', actionKey: 'view', dataScope: 'all' },
        ],
      },
    });
    assert.equal(grantAudit.status, 200);

    const nowAllowedAudit = await apiReq('/api/enterprise/audit-logs', { cookie: customUserCookie });
    assert.equal(nowAllowedAudit.status, 200);
    const stillDeniedUsers = await apiReq('/api/enterprise/users', { cookie: customUserCookie });
    assert.equal(stillDeniedUsers.status, 403);

    // Super Admin cannot suspend self
    const selfSuspend = await apiReq(`/api/enterprise/users/${superAdminId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { accountStatus: 'suspended' },
    });
    assert.equal(selfSuspend.status, 403);

    // Suspending without reason is rejected (400)
    const suspendMissingReason = await apiReq(`/api/enterprise/users/${customUserId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { accountStatus: 'suspended' },
    });
    assert.equal(suspendMissingReason.status, 400);

    // Suspending customUserId with audit reason deletes their sessions in Turso
    const suspendCustom = await apiReq(`/api/enterprise/users/${customUserId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        accountStatus: 'suspended',
        reason: 'Penonaktifan akun uji coba sesuai SOP keamanan.',
      },
    });
    assert.equal(suspendCustom.status, 200);

    const db = getDb()!;
    const remainingSessions = await db
      .select()
      .from(userSessions)
      .where(eq(userSessions.userId, customUserId));
    assert.equal(remainingSessions.length, 0);

    // Suspended user cookie no longer authenticates
    const afterSuspendCall = await apiReq('/api/enterprise/audit-logs', { cookie: customUserCookie });
    assert.equal(afterSuspendCall.status, 401);

    // Inspect user detail securitySummary & revoke active sessions for memberId
    const detailBefore = await apiReq(`/api/enterprise/users/${memberId}`, {
      cookie: superAdminCookie,
    });
    assert.equal(detailBefore.status, 200);
    assert.ok(detailBefore.data.securitySummary);
    assert.ok(detailBefore.data.securitySummary.activeSessionsCount >= 1);
    assert.equal(detailBefore.data.securitySummary.phoneVerified, false);

    const revokeRes = await apiReq(`/api/enterprise/users/${memberId}/revoke-sessions`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Verifikasi putus sesi aktif oleh Super Admin.' },
    });
    assert.equal(revokeRes.status, 200);

    const revokedMemberCheck = await apiReq('/api/portal/overview', { cookie: memberCookie });
    assert.equal(revokedMemberCheck.status, 401);

    // Re-login member so Test 3 can place orders cleanly
    authRateLimiters.login.reset();
    const memberRelogin = await apiReq('/api/auth/login', {
      method: 'POST',
      body: {
        identifier: 'member.ent@example.com',
        password: 'ValidPassword123!',
      },
    });
    assert.equal(memberRelogin.status, 200);
    memberCookie = memberRelogin.cookie;

    // User listing omits passwordHash
    const usersList = await apiReq('/api/enterprise/users', { cookie: superAdminCookie });
    assert.equal(usersList.status, 200);
    assert.ok(usersList.data.items.length >= 6);
    for (const u of usersList.data.items) {
      assert.equal('passwordHash' in u, false);
    }
  });

  test('3. Orders, Gross vs Verified Revenue accuracy, Payment Verification & Audit Trail', async () => {
    // Create category, product, and stock via Super Admin so we can place a real order
    const catRes = await apiReq('/api/admin/categories', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'Honey Blends', slug: 'honey-blends' },
    });
    assert.equal(catRes.status, 201);

    const prodRes = await apiReq('/api/operations/products', {
      method: 'POST',
      cookie: inventoryCookie,
      body: {
        categoryId: catRes.data.id,
        name: 'DGOINKS Pure Trigona 250g',
        sku: 'DGO-TRIG-250',
        priceAmount: 150000,
        status: 'active',
      },
    });
    assert.equal(prodRes.status, 201);

    const adjRes = await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: inventoryCookie,
      body: {
        productId: prodRes.data.id,
        warehouseId: 'wh-main-central',
        movementType: 'adjustment_increase',
        quantity: 12,
        reason: 'Opening inventory stock',
      },
    });
    assert.equal(adjRes.status, 200);

    // Member places order (2 units * 150,000 = 300,000, unpaid initially)
    const ordRes = await apiReq('/api/orders', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        items: [{ productId: prodRes.data.id, quantity: 2 }],
        deliveryMode: 'pickup',
        paymentMethod: 'bank_transfer',
      },
    });
    assert.equal(ordRes.status, 201, JSON.stringify(ordRes.data));
    orderIdForPayment = ordRes.data.order.id;

    // Before payment verification: grossOrderValue = 300,000, verifiedRevenue = 0
    const overBefore = await apiReq('/api/enterprise/overview?period=month', {
      cookie: superAdminCookie,
    });
    assert.equal(overBefore.status, 200);
    assert.equal(overBefore.data.sales.grossOrderValue, 300000);
    assert.equal(overBefore.data.sales.verifiedRevenue, 0);

    // Inventory Manager cannot verify payment -> 403
    const deniedVerify = await apiReq(`/api/enterprise/orders/${orderIdForPayment}/verify-payment`, {
      method: 'POST',
      cookie: inventoryCookie,
      body: { paymentReference: 'INV-UNAUTH' },
    });
    assert.equal(deniedVerify.status, 403);

    // Finance Officer verifies payment -> orderStatus becomes 'paid', paymentStatus becomes 'paid'
    const finVerify = await apiReq(`/api/enterprise/orders/${orderIdForPayment}/verify-payment`, {
      method: 'POST',
      cookie: financeCookie,
      body: { paymentReference: 'BCA-889911' },
    });
    assert.equal(finVerify.status, 200, JSON.stringify(finVerify.data));
    assert.equal(finVerify.data.paymentStatus, 'paid');

    // After payment verification: verifiedRevenue = 300,000
    const overAfter = await apiReq('/api/enterprise/overview?period=month', {
      cookie: financeCookie,
    });
    assert.equal(overAfter.status, 200);
    assert.equal(overAfter.data.sales.grossOrderValue, 300000);
    assert.equal(overAfter.data.sales.verifiedRevenue, 300000);

    // Order detail endpoint works
    const ordDetail = await apiReq(`/api/enterprise/orders/${orderIdForPayment}`, {
      cookie: financeCookie,
    });
    assert.equal(ordDetail.status, 200);
    assert.equal(ordDetail.data.order.payment.paymentStatus, 'paid');
  });

  test('4. Reports CSV formula-injection neutralization, Notifications read state, Settings RBAC & Honest Prep Modules', async () => {
    // Inventory manager lacks reports.export -> 403 on CSV format
    const invCsvDenied = await apiReq('/api/enterprise/reports?type=customers&format=csv', {
      cookie: inventoryCookie,
    });
    assert.equal(invCsvDenied.status, 403);

    // Reporting Officer exports customers CSV -> formula '=SUM(1,2) Customer' is neutralized with leading quote
    const repCsv = await apiReq('/api/enterprise/reports?type=customers&format=csv', {
      cookie: reportingCookie,
    });
    assert.equal(repCsv.status, 200);
    assert.ok(repCsv.rawText.includes("'=SUM(1,2) Customer"), `Expected escaped formula in CSV:\n${repCsv.rawText}`);

    // Notifications were generated from registration & orders; Super Admin can read & mark read
    const notifList = await apiReq('/api/enterprise/notifications', { cookie: superAdminCookie });
    assert.equal(notifList.status, 200);
    assert.ok(notifList.data.items.length >= 2);
    assert.ok(notifList.data.unreadCount >= 1);

    const firstId = notifList.data.items[0].notificationId;
    const markOne = await apiReq(`/api/enterprise/notifications/${firstId}/read`, {
      method: 'PATCH',
      cookie: superAdminCookie,
    });
    assert.equal(markOne.status, 200);

    const markAll = await apiReq('/api/enterprise/notifications/read-all', {
      method: 'POST',
      cookie: superAdminCookie,
    });
    assert.equal(markAll.status, 200);

    const notifAfter = await apiReq('/api/enterprise/notifications', { cookie: superAdminCookie });
    assert.equal(notifAfter.data.unreadCount, 0);

    // System Settings: plain Admin sees redacted security settings and receives 403 when updating security
    const adminSettings = await apiReq('/api/enterprise/settings', { cookie: adminCookie });
    assert.equal(adminSettings.status, 200);
    const secItemForAdmin = adminSettings.data.items.find(
      (i: any) => i.settingGroup === 'security'
    );
    assert.equal(secItemForAdmin.restricted, true);
    assert.equal(secItemForAdmin.value, '[RESTRICTED TO SUPER ADMIN]');

    const adminSecWrite = await apiReq('/api/enterprise/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        settings: [{ settingKey: 'security.session_ttl_days', settingGroup: 'security', value: 30 }],
      },
    });
    assert.equal(adminSecWrite.status, 403);

    // Super Admin can view and update security setting
    const saSettings = await apiReq('/api/enterprise/settings', { cookie: superAdminCookie });
    assert.equal(saSettings.status, 200);
    const secItemForSa = saSettings.data.items.find((i: any) => i.settingGroup === 'security');
    assert.equal(secItemForSa.restricted, false);

    // Audit Logs: read-only check (no mutation routes exist)
    const auditMut = await apiReq('/api/enterprise/audit-logs/any', {
      method: 'DELETE',
      cookie: superAdminCookie,
    });
    assert.equal(auditMut.status, 404);

    // Commission & Financial Module Preparation: honest disabled/pending status, zero MLM, zero fake payout balances
    const commPrep = await apiReq('/api/enterprise/preparation/commissions', {
      cookie: financeCookie,
    });
    assert.equal(commPrep.status, 200);
    assert.equal(commPrep.data.moduleStatus, 'pending_policy_approval');
    assert.equal(commPrep.data.mlmProhibited, true);
    assert.equal(commPrep.data.executionEnabled, false);

    const finPrep = await apiReq('/api/enterprise/preparation/finance', {
      cookie: financeCookie,
    });
    assert.equal(finPrep.status, 200);
    assert.equal(finPrep.data.moduleStatus, 'under_development');
    assert.equal(finPrep.data.walletExecutionEnabled, false);
    assert.equal(finPrep.data.settlementsExecutionEnabled, false);
  });
});
