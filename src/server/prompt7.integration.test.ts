import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { eq } from 'drizzle-orm';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  financialAuditLogs,
  orders,
  partnerProfiles,
  partnerWallets,
  payments,
  reconciliationFindingHistory,
  reconciliationFindings,
  roles,
  settlementBatches,
  settlementItems,
  users,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-prompt7-int-${process.pid}-${Date.now()}.db`);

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
): Promise<{
  status: number;
  res: Response;
  data: any;
  rawBuffer: Buffer;
  rawText: string;
  cookie: string;
}> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
  };

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const arrayBuf = await res.arrayBuffer();
  const rawBuffer = Buffer.from(arrayBuf);
  const rawText = rawBuffer.toString('utf8');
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
    rawBuffer,
    rawText,
    cookie: extractCookieHeader(res),
  };
}

describe('DGOINKS Prompt 7 Integration Tests (Executive 17 KPIs, BI, Reports CSV/PDF, Financial Reconciliation & Scoped RBAC)', () => {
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
      // ignore cleanup
    }
  });

  let superAdminCookie = '';
  let ceoCookie = '';
  let directorCookie = '';
  let financeCookie = '';
  let inventoryCookie = '';
  let customer1Cookie = '';
  let customer1Id = '';
  let customer2Cookie = '';
  let resellerCookie = '';
  let resellerUserId = '';
  let resellerPartnerId = '';
  let categoryId = '';
  let productId = '';
  let paidOrderId = '';
  let unpaidOrderId = '';
  let cancelledOrderId = '';

  const registerUser = async (name: string, email: string, phone: string) => {
    authRateLimiters.register.reset();
    const r = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: name,
        email,
        phoneWhatsapp: phone,
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return { id: r.data.user.id as string, cookie: r.cookie };
  };

  test('1. Seed multi-role accounts, catalog, inventory, paid/unpaid/cancelled orders & approved reseller', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const sa = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin BI',
        email: 'super.bi@aink.co.id',
        phoneWhatsapp: '+628110009001',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(sa.status, 201);
    superAdminCookie = sa.cookie;

    const ceo = await registerUser('CEO AINK', 'ceo@aink.co.id', '+628110009002');
    const dir = await registerUser('Director AINK', 'director@aink.co.id', '+628110009003');
    const fin = await registerUser('Finance Lead', 'fin.bi@aink.co.id', '+628110009004');
    const inv = await registerUser('Inventory Lead', 'inv.bi@aink.co.id', '+628110009005');
    const c1 = await registerUser('=HYPERLINK("http://bad") Customer', 'c1@example.com', '+628120009006');
    const c2 = await registerUser('Second Customer', 'c2@example.com', '+628120009007');
    const resUser = await registerUser('Mitra Reseller Satu', 'reseller1@example.com', '+628120009008');

    ceoCookie = ceo.cookie;
    directorCookie = dir.cookie;
    financeCookie = fin.cookie;
    inventoryCookie = inv.cookie;
    customer1Cookie = c1.cookie;
    customer1Id = c1.id;
    customer2Cookie = c2.cookie;
    resellerCookie = resUser.cookie;
    resellerUserId = resUser.id;

    for (const [uid, rc] of [
      [ceo.id, 'ceo'],
      [dir.id, 'director'],
      [fin.id, 'finance_officer'],
      [inv.id, 'inventory_manager'],
      [resUser.id, 'reseller'],
    ] as const) {
      const p = await apiReq(`/api/enterprise/users/${uid}`, {
        method: 'PATCH',
        cookie: superAdminCookie,
        body: { roleCode: rc },
      });
      assert.equal(p.status, 200, JSON.stringify(p.data));
    }

    // Seed approved reseller partner profile directly for scoped portal testing
    const db = getDb()!;
    resellerPartnerId = crypto.randomUUID();
    await db.insert(partnerProfiles).values({
      id: resellerPartnerId,
      userId: resellerUserId,
      partnerCode: 'PRT-RES-001',
      partnerTier: 'reseller',
      businessName: 'Toko Herbal Nusantara',
      contactPerson: 'Mitra Reseller Satu',
      phoneWhatsapp: '+628120009008',
      cityProvince: 'Bandung, Jawa Barat',
      verificationStatus: 'approved',
      isPublicListed: true,
    });

    // Category + Product + Stock
    const catRes = await apiReq('/api/admin/categories', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'Herbal Trigona', slug: 'herbal-trigona' },
    });
    assert.equal(catRes.status, 201);
    categoryId = catRes.data.id;

    const prodRes = await apiReq('/api/operations/products', {
      method: 'POST',
      cookie: inventoryCookie,
      body: {
        categoryId,
        name: 'DGOINKS Trigona Pro 300ml',
        sku: 'DGO-TRI-300',
        priceAmount: 200000,
        status: 'active',
      },
    });
    assert.equal(prodRes.status, 201);
    productId = prodRes.data.id;

    const adjRes = await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: inventoryCookie,
      body: {
        productId,
        warehouseId: 'wh-main-central',
        movementType: 'adjustment_increase',
        quantity: 20,
        reason: 'Opening stock Prompt 7 test',
      },
    });
    assert.equal(adjRes.status, 200);

    // Order 1 (Customer 1, 2 units = 400,000 -> PAID)
    const o1 = await apiReq('/api/orders', {
      method: 'POST',
      cookie: customer1Cookie,
      body: {
        items: [{ productId, quantity: 2 }],
        deliveryMode: 'pickup',
        paymentMethod: 'bank_transfer',
      },
    });
    assert.equal(o1.status, 201);
    paidOrderId = o1.data.order.id;

    const verify1 = await apiReq(`/api/enterprise/orders/${paidOrderId}/verify-payment`, {
      method: 'POST',
      cookie: financeCookie,
      body: { paymentReference: 'MANDIRI-77001' },
    });
    assert.equal(verify1.status, 200);

    // Order 2 (Customer 2, 1 unit = 200,000 -> UNPAID)
    const o2 = await apiReq('/api/orders', {
      method: 'POST',
      cookie: customer2Cookie,
      body: {
        items: [{ productId, quantity: 1 }],
        deliveryMode: 'pickup',
        paymentMethod: 'bank_transfer',
      },
    });
    assert.equal(o2.status, 201);
    unpaidOrderId = o2.data.order.id;

    // Order 3 (Reseller places order, 1 unit = 200,000 -> then cancelled)
    const o3 = await apiReq('/api/orders', {
      method: 'POST',
      cookie: resellerCookie,
      body: {
        items: [{ productId, quantity: 1 }],
        deliveryMode: 'pickup',
        paymentMethod: 'bank_transfer',
      },
    });
    assert.equal(o3.status, 201);
    cancelledOrderId = o3.data.order.id;
    await db
      .update(orders)
      .set({ orderStatus: 'cancelled' })
      .where(eq(orders.id, cancelledOrderId));
  });

  test('2. Executive Dashboard computes all 17 KPIs accurately & separates revenue strictly', async () => {
    const res = await apiReq('/api/enterprise/bi/executive?period=all', { cookie: ceoCookie });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.executive.kpis.length, 17);

    const byKey = new Map<string, any>(res.data.executive.kpis.map((k: any) => [k.key, k]));
    assert.equal(byKey.get('registered_customers').value, 2); // c1 & c2
    assert.equal(byKey.get('active_partners').value, 1);
    assert.equal(byKey.get('active_resellers').value, 1);
    assert.equal(byKey.get('total_products').value, 1);
    assert.equal(byKey.get('total_orders').value, 3);
    assert.equal(byKey.get('verified_paid_orders').value, 1);
    assert.equal(byKey.get('verified_sales_value').value, 400000);

    const sep = res.data.executive.financialSeparation;
    assert.equal(sep.verifiedPaidSalesValue, 400000);
    assert.equal(sep.unpaidOrdersValue, 200000);
    assert.equal(sep.cancelledOrdersValue, 200000);
    assert.equal(sep.grossActiveOrderValue, 600000);
    assert.equal(sep.netVerifiedRevenue, 400000);
  });

  test('3. All 6 BI Pillars return grounded DB insights & ledger stock reconciliation', async () => {
    const res = await apiReq('/api/enterprise/bi/analytics?period=all', { cookie: directorCookie });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.customerAnalytics.totalRegisteredCustomers, 2);
    assert.equal(res.data.partnerAnalytics.tierCounts.reseller, 1);
    assert.equal(res.data.salesAnalytics.verifiedPaidRevenue, 400000);
    assert.equal(res.data.productAnalytics.topOrderedProducts[0].unitsOrdered, 3); // 2 + 1 non-cancelled
    assert.equal(
      res.data.inventoryAnalytics.ledgerReconciliation.filter((r: any) => !r.matched).length,
      0
    );
    assert.equal(res.data.commissionWalletAnalytics.directReferralOnlyEnforced, true);
  });

  test('4. Advanced Reporting Center serves all 17 reports, 13 filters, safe CSV & valid binary PDF', async () => {
    // Check several of the 17 report types including payments & system_audit
    for (const rType of [
      'customers',
      'partners',
      'resellers',
      'products',
      'orders',
      'sales',
      'payments',
      'inventory',
      'movements',
      'system_audit',
    ]) {
      const r = await apiReq(`/api/enterprise/bi/reports?type=${rType}`, {
        cookie: financeCookie,
      });
      assert.equal(r.status, 200, `Report ${rType} failed: ${JSON.stringify(r.data)}`);
      assert.ok(r.data.title);
      assert.ok(r.data.generatedAtWib.endsWith('WIB'));
      assert.ok(Array.isArray(r.data.headers));
    }

    // Filtered PDF export by productId & categoryId
    const pdfRes = await apiReq(
      `/api/enterprise/bi/reports?type=orders&categoryId=${categoryId}&productId=${productId}&format=pdf`,
      { cookie: financeCookie }
    );
    assert.equal(pdfRes.status, 200);
    assert.ok(pdfRes.res.headers.get('content-type')?.includes('application/pdf'));
    assert.ok(pdfRes.rawBuffer.subarray(0, 8).toString('ascii').startsWith('%PDF-1.4'));
    assert.ok(pdfRes.rawText.includes('%%EOF'));

    // Formula-safe CSV export on customers
    const csvRes = await apiReq('/api/enterprise/bi/reports?type=customers&format=csv', {
      cookie: financeCookie,
    });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.rawText.includes(`"'=HYPERLINK`));

    // Inventory Manager lacks reports.export -> 403 on PDF/CSV
    const invPdf = await apiReq('/api/enterprise/bi/reports?type=inventory&format=pdf', {
      cookie: inventoryCookie,
    });
    assert.equal(invPdf.status, 403);
  });

  test('5. Financial Reconciliation detects anomalies, persists review notes, and never mutates transactions', async () => {
    // Introduce a settlement_amount_mismatch & wallet mismatch scenario via DB seed to test full detection
    const db = getDb()!;
    const wId = crypto.randomUUID();
    await db.insert(partnerWallets).values({
      id: wId,
      partnerId: resellerPartnerId,
      userId: resellerUserId,
      currency: 'IDR',
      availableBalance: 25000, // Reported 25,000 while ledger is 0 -> triggers commission_wallet_mismatch!
      reservedBalance: 0,
      status: 'active',
    });

    const bId = crypto.randomUUID();
    await db.insert(settlementBatches).values({
      id: bId,
      batchNumber: 'SET-TEST-MISMATCH',
      partnerId: resellerPartnerId,
      walletId: wId,
      currency: 'IDR',
      totalAmount: 50000,
      status: 'PAID',
      createdByUserId: resellerUserId,
    });
    await db.insert(settlementItems).values({
      id: crypto.randomUUID(),
      batchId: bId,
      description: 'Partial item',
      amount: 30000, // 30k vs batch 50k -> settlement_amount_mismatch + unreconciled_settlement
    });

    // Inventory manager denied scan -> 403
    const deniedScan = await apiReq('/api/enterprise/reconciliation/scan', {
      method: 'POST',
      cookie: inventoryCookie,
      body: {},
    });
    assert.equal(deniedScan.status, 403);

    // Finance officer runs reconciliation scan
    const scanRes = await apiReq('/api/enterprise/reconciliation/scan', {
      method: 'POST',
      cookie: financeCookie,
      body: { periodLabel: 'Audit Prompt 7 Integration' },
    });
    assert.equal(scanRes.status, 201, JSON.stringify(scanRes.data));
    assert.ok(scanRes.data.discrepancyCount >= 2);
    assert.ok(scanRes.data.unmatchedCount >= 1);

    const listRes = await apiReq('/api/enterprise/reconciliation/findings', {
      cookie: financeCookie,
    });
    assert.equal(listRes.status, 200);
    const mismatchFinding = listRes.data.items.find(
      (f: any) => f.discrepancyType === 'settlement_amount_mismatch'
    );
    assert.ok(mismatchFinding, 'Expected settlement_amount_mismatch finding');

    // Officer marks finding UNDER_REVIEW then RESOLVED
    const reviewRes = await apiReq(`/api/enterprise/reconciliation/findings/${mismatchFinding.id}`, {
      method: 'PATCH',
      cookie: financeCookie,
      body: {
        inspectionStatus: 'UNDER_REVIEW',
        followUpNotes: 'Sedang memverifikasi rincian item settlement SET-TEST-MISMATCH.',
      },
    });
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.data.inspectionStatus, 'UNDER_REVIEW');

    const resolveRes = await apiReq(`/api/enterprise/reconciliation/findings/${mismatchFinding.id}`, {
      method: 'PATCH',
      cookie: financeCookie,
      body: {
        inspectionStatus: 'RESOLVED',
        followUpNotes: 'Telah dikonfirmasi dengan bagian keuangan bahwa item tambahan dicatat manual.',
      },
    });
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.data.inspectionStatus, 'RESOLVED');

    // Verify finding history & non-mutation of original order/payment/wallet!
    const hist = await db
      .select()
      .from(reconciliationFindingHistory)
      .where(eq(reconciliationFindingHistory.findingId, mismatchFinding.id));
    assert.equal(hist.length, 3); // initial + UNDER_REVIEW + RESOLVED

    const unpaidOrderAfter = await db.select().from(orders).where(eq(orders.id, unpaidOrderId));
    assert.equal(unpaidOrderAfter[0].orderStatus, 'pending_payment'); // Never marked paid!

    const walletAfter = await db.select().from(partnerWallets).where(eq(partnerWallets.id, wId));
    assert.equal(walletAfter[0].availableBalance, 25000); // Never auto-altered!

    const finLogs = await db
      .select()
      .from(financialAuditLogs)
      .where(eq(financialAuditLogs.targetId, mismatchFinding.id));
    assert.ok(finLogs.length >= 2);
  });

  test('6. Portal Role-Scoped BI enforces strict data isolation for Customers & Partners', async () => {
    // Plain customer CANNOT access enterprise BI endpoints
    const custEnt = await apiReq('/api/enterprise/bi/executive', { cookie: customer1Cookie });
    assert.equal(custEnt.status, 403);

    // Customer portal BI overview shows ONLY Customer 1's 1 order (400,000), NOT Customer 2's order
    const custPortal = await apiReq('/api/portal/bi/overview', { cookie: customer1Cookie });
    assert.equal(custPortal.status, 200, JSON.stringify(custPortal.data));
    assert.equal(custPortal.data.scope.level, 'customer_own');
    assert.equal(custPortal.data.summary.ordersCount, 1);
    assert.equal(custPortal.data.summary.verifiedPaidValue, 400000);

    // Customer cannot view partner wallets or admin logs via portal reports
    const custDenied = await apiReq('/api/portal/bi/reports?type=wallets', {
      cookie: customer1Cookie,
    });
    assert.equal(custDenied.status, 403);

    // Customer CAN download their own orders PDF
    const custPdf = await apiReq('/api/portal/bi/reports?type=orders&format=pdf', {
      cookie: customer1Cookie,
    });
    assert.equal(custPdf.status, 200);
    assert.ok(custPdf.rawBuffer.subarray(0, 8).toString('ascii').startsWith('%PDF-1.4'));

    // Reseller portal BI overview sees ONLY reseller scope (not all enterprise customers)
    const resPortal = await apiReq('/api/portal/bi/overview', { cookie: resellerCookie });
    assert.equal(resPortal.status, 200);
    assert.equal(resPortal.data.scope.level, 'partner_scoped');
    assert.equal(resPortal.data.scope.partnerId, resellerPartnerId);

    const resDeniedAudit = await apiReq('/api/portal/bi/reports?type=system_audit', {
      cookie: resellerCookie,
    });
    assert.equal(resDeniedAudit.status, 403);
  });
});
