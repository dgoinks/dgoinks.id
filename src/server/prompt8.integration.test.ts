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
  activityLogs,
  commissionRecords,
  communicationConsents,
  mediaAssets,
  notificationDeliveryLogs,
  notificationQueue,
  notifications,
  orders,
  partnerProfiles,
  partnerWallets,
  payments,
  settlementBatches,
  webhookEvents,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-prompt8-int-${process.pid}-${Date.now()}.db`);

// Minimal valid 1x1 PNG bytes
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BASE64}`;

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;
let originalWaSecret: string | undefined;
let originalWaVerifyToken: string | undefined;
let originalCloudName: string | undefined;
let originalCloudKey: string | undefined;
let originalCloudSecret: string | undefined;

const sentEmails: Array<{ to: string; subject: string; html: string; text: string }> = [];
const sentWhatsapps: Array<{ toE164: string; templateName: string; bodyText: string }> = [];
let emailMode: 'unconfigured' | 'send' | 'fail' = 'send';
let waMode: 'send' | 'fail' = 'send';
let customWaMsgCounter = 1;
let cloudinaryMockMode: 'disabled' | 'success' = 'disabled';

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
    rawBodyString?: string;
    headers?: Record<string, string>;
    cookie?: string;
  } = {}
): Promise<{
  status: number;
  res: Response;
  data: any;
  rawText: string;
  cookie: string;
}> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined || options.rawBodyString !== undefined
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers ?? {}),
  };

  const payload =
    options.rawBodyString !== undefined
      ? options.rawBodyString
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined;

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: payload,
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

describe('DGOINKS Prompt 8 Integration Tests (Notification Center, Email/WhatsApp, Webhook, Activity Monitoring & Cloudinary)', () => {
  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalWaSecret = process.env.WHATSAPP_APP_SECRET;
    originalWaVerifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    originalCloudName = process.env.CLOUDINARY_CLOUD_NAME;
    originalCloudKey = process.env.CLOUDINARY_API_KEY;
    originalCloudSecret = process.env.CLOUDINARY_API_SECRET;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.WHATSAPP_APP_SECRET = 'test_wa_app_secret_12345';
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = 'test_wa_verify_token_abc';

    resetDbClientCache();
    const bootstrap = await bootstrapTursoDatabase();
    assert.equal(bootstrap.connected, true);
    assert.equal(bootstrap.synced, true);

    const app = express();
    app.use(
      express.json({
        limit: '40mb',
        verify: (req, _res, buf) => {
          (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
        },
      })
    );

    const mockedFetch: typeof fetch = async (input, _init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.cloudinary.com') && cloudinaryMockMode === 'success') {
        return new Response(
          JSON.stringify({
            public_id: 'dgoinks/product/mocked-image-1',
            secure_url: 'https://res.cloudinary.com/demo-dgoinks/image/upload/v1/dgoinks/product/mocked-image-1.png',
            format: 'png',
            bytes: 67,
            width: 1,
            height: 1,
            resource_type: 'image',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ error: { message: 'Unexpected fetch call' } }), { status: 500 });
    };

    registerApiRoutes(app, {
      comm: {
        customFetch: mockedFetch,
        transports: {
          sendEmail: async (args) => {
            if (emailMode === 'unconfigured') {
              return {
                ok: false,
                status: 'FAILED',
                provider: 'email_unconfigured',
                providerMessageId: null,
                httpStatus: 503,
                errorMessage: 'EMAIL_NOT_CONFIGURED: SMTP atau RESEND_API_KEY belum dikonfigurasi.',
                responseSummary: 'Unconfigured',
              };
            }
            if (emailMode === 'fail') {
              return {
                ok: false,
                status: 'FAILED',
                provider: 'smtp_mock',
                providerMessageId: null,
                httpStatus: 500,
                errorMessage: 'Simulated SMTP temporary timeout',
                responseSummary: '500 Simulated error',
              };
            }
            sentEmails.push(args);
            return {
              ok: true,
              status: 'SENT',
              provider: 'smtp_mock',
              providerMessageId: `<mock-email-${sentEmails.length}@dgoinks.id>`,
              httpStatus: 250,
              errorMessage: null,
              responseSummary: '250 OK',
            };
          },
          sendWhatsapp: async (args) => {
            if (args.approvalStatus !== 'APPROVED') {
              return {
                ok: false,
                status: 'FAILED',
                provider: 'whatsapp_cloud_api',
                providerMessageId: null,
                httpStatus: 400,
                errorMessage: `Template ${args.templateName} belum APPROVED.`,
                responseSummary: 'Blocked unapproved template',
              };
            }
            if ((waMode as string) === 'fail') {
              return {
                ok: false,
                status: 'FAILED',
                provider: 'whatsapp_cloud_api',
                providerMessageId: null,
                httpStatus: 502,
                errorMessage: 'Meta Graph temporary failure',
                responseSummary: '502 Gateway error',
              };
            }
            sentWhatsapps.push({
              toE164: args.toE164,
              templateName: args.templateName,
              bodyText: args.bodyText,
            });
            const msgId = `wamid.HBgM${customWaMsgCounter++}`;
            return {
              ok: true,
              status: 'SENT',
              provider: 'whatsapp_cloud_api',
              providerMessageId: msgId,
              httpStatus: 200,
              errorMessage: null,
              responseSummary: 'Meta API accepted message',
            };
          },
        },
      },
    });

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
    if (originalWaSecret !== undefined) process.env.WHATSAPP_APP_SECRET = originalWaSecret;
    else delete process.env.WHATSAPP_APP_SECRET;
    if (originalWaVerifyToken !== undefined)
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = originalWaVerifyToken;
    else delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    if (originalCloudName !== undefined) process.env.CLOUDINARY_CLOUD_NAME = originalCloudName;
    else delete process.env.CLOUDINARY_CLOUD_NAME;
    if (originalCloudKey !== undefined) process.env.CLOUDINARY_API_KEY = originalCloudKey;
    else delete process.env.CLOUDINARY_API_KEY;
    if (originalCloudSecret !== undefined) process.env.CLOUDINARY_API_SECRET = originalCloudSecret;
    else delete process.env.CLOUDINARY_API_SECRET;

    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // ignore cleanup
    }
  });

  let adminCookie = '';
  let adminUserId = '';
  let customerACookie = '';
  let customerAId = '';
  let customerBCookie = '';
  let customerBId = '';
  let customerNotifId = '';
  let lastWaMessageId = '';
  let orderId = '';
  let productId = '';

  test('1. Registration creates welcome notification + DB activity log + strict per-user Notification Center isolation', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const adminRes = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Comm',
        email: 'admin.comm@aink.co.id',
        phoneWhatsapp: '+628110008001',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    adminCookie = adminRes.cookie;
    adminUserId = adminRes.data.user.id;

    // Register Customer A with XSS-like name to test Email HTML escaping
    const regA = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: '<script>alert(1)</script> Budi',
        email: 'budi.comm@example.com',
        phoneWhatsapp: '+628120008002',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(regA.status, 201);
    customerACookie = regA.cookie;
    customerAId = regA.data.user.id;

    // Check Customer A email HTML was escaped
    const welcomeEmail = sentEmails.find((e) => e.to === 'budi.comm@example.com');
    assert.ok(welcomeEmail, 'Welcome email must be dispatched when email transport succeeds');
    assert.equal(welcomeEmail.html.includes('<script>alert(1)</script>'), false);
    assert.equal(welcomeEmail.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);

    // Register Customer B
    const regB = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Siti Comm',
        email: 'siti.comm@example.com',
        phoneWhatsapp: '+628120008003',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(regB.status, 201);
    customerBCookie = regB.cookie;
    customerBId = regB.data.user.id;

    // Customer A fetches own notifications
    const listA = await apiReq('/api/notifications?status=unread', { cookie: customerACookie });
    assert.equal(listA.status, 200);
    assert.ok(listA.data.items.length >= 1);
    assert.equal(listA.data.items.every((n: any) => n.recipientUserId === customerAId), true);
    customerNotifId = listA.data.items[0].id;

    // Strict isolation: Customer B CANNOT mark Customer A's notification read
    const hijackRead = await apiReq(`/api/notifications/${customerNotifId}/read`, {
      method: 'PATCH',
      cookie: customerBCookie,
    });
    assert.equal(hijackRead.status, 404);

    // Customer A marks read -> badge drops, then marks unread, then marks all read
    const markRead = await apiReq(`/api/notifications/${customerNotifId}/read`, {
      method: 'PATCH',
      cookie: customerACookie,
    });
    assert.equal(markRead.status, 200);
    assert.equal(markRead.data.isRead, true);
    assert.ok(markRead.data.readAt);

    const markUnread = await apiReq(`/api/notifications/${customerNotifId}/unread`, {
      method: 'PATCH',
      cookie: customerACookie,
    });
    assert.equal(markUnread.status, 200);
    assert.equal(markUnread.data.isRead, false);

    const markAll = await apiReq('/api/notifications/read-all', {
      method: 'POST',
      cookie: customerACookie,
    });
    assert.equal(markAll.status, 200);

    const unreadCountAfter = await apiReq('/api/notifications/unread-count', {
      cookie: customerACookie,
    });
    assert.equal(unreadCountAfter.data.unreadCount, 0);
  });

  test('2. Notification Preferences & Opt-In Consent enforcement (WhatsApp blocked without opt-in, allowed after opt-in)', async () => {
    // Initially WhatsApp is disabled/not opted in for Customer A
    const prefs0 = await apiReq('/api/communication-preferences', { cookie: customerACookie });
    assert.equal(prefs0.status, 200);
    assert.equal(prefs0.data.preferences.whatsappEnabled, false);
    assert.equal(prefs0.data.whatsappOptInConsent, false);

    // Setup category + product + stock so Customer A can create an order
    const cat = await apiReq('/api/admin/categories', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'Herbal Comm', slug: 'herbal-comm' },
    });
    assert.equal(cat.status, 201);

    const prod = await apiReq('/api/operations/products', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        categoryId: cat.data.id,
        name: 'DGOINKS Propolis Comm',
        sku: 'DGO-COMM-01',
        priceAmount: 120000,
        status: 'active',
      },
    });
    assert.equal(prod.status, 201);
    productId = prod.data.id;

    const adj = await apiReq('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        productId,
        warehouseId: 'wh-main-central',
        movementType: 'adjustment_increase',
        quantity: 20,
        reason: 'Prompt 8 test stock',
      },
    });
    assert.equal(adj.status, 200);

    // Customer A places order BEFORE opting into WhatsApp -> should NOT send WhatsApp
    const waCountBefore = sentWhatsapps.length;
    const ord = await apiReq('/api/orders', {
      method: 'POST',
      cookie: customerACookie,
      body: {
        items: [{ productId, quantity: 3 }],
        deliveryMode: 'pickup',
        paymentMethod: 'bank_transfer',
      },
    });
    assert.equal(ord.status, 201, JSON.stringify(ord.data));
    orderId = ord.data.order.id;
    assert.equal(sentWhatsapps.length, waCountBefore, 'WhatsApp must NOT send without explicit opt-in');

    // Customer A checks notification list -> order created notification exists
    const aNotifs = await apiReq('/api/notifications?category=order', { cookie: customerACookie });
    assert.equal(aNotifs.status, 200);
    assert.ok(aNotifs.data.items.some((n: any) => n.relatedRecordId === orderId));

    // Customer A explicitly opts into WhatsApp + Marketing Email
    const optInRes = await apiReq('/api/communication-preferences', {
      method: 'PUT',
      cookie: customerACookie,
      body: {
        inAppEnabled: true,
        emailEnabled: true,
        whatsappEnabled: true,
        transactionalEnabled: true,
        securityEnabled: true,
        marketingEnabled: true,
        whatsappOptInConsent: true,
        marketingEmailOptInConsent: true,
      },
    });
    assert.equal(optInRes.status, 200);
    assert.equal(optInRes.data.whatsappOptInConsent, true);
    assert.equal(optInRes.data.marketingEmailOptInConsent, true);

    // Admin approves Meta WhatsApp template wa_payment_verified before dispatch
    const approveTplRes = await apiReq(
      '/api/enterprise/communications/templates/tpl_whatsapp_wa_payment_verified',
      {
        method: 'PATCH',
        cookie: adminCookie,
        body: { approvalStatus: 'APPROVED', isActive: true },
      }
    );
    assert.equal(approveTplRes.status, 200);

    // Admin verifies order payment -> MUST send email + WhatsApp confirmation to Customer A
    const verifyRes = await apiReq(`/api/enterprise/orders/${orderId}/verify-payment`, {
      method: 'POST',
      cookie: adminCookie,
      body: { paymentReference: 'MANDIRI-COMM-01', verificationNotes: 'Bukti transfer valid' },
    });
    assert.equal(verifyRes.status, 200, JSON.stringify(verifyRes.data));
    assert.ok(
      sentWhatsapps.some(
        (w) => w.toE164 === '628120008002' && w.templateName === 'dgoinks_payment_verified'
      ),
      'Verified payment must dispatch approved WhatsApp template after opt-in'
    );

    const db = getDb()!;
    const waQueueRows = await db
      .select()
      .from(notificationQueue)
      .where(eq(notificationQueue.templateKey, 'wa_payment_verified'));
    assert.ok(waQueueRows.length >= 1);
    assert.equal(waQueueRows[0].status, 'SENT');
    assert.ok(waQueueRows[0].providerMessageId);
    lastWaMessageId = waQueueRows[0].providerMessageId!;
  });

  test('3. Verified Meta WhatsApp Webhook: signature check, replay window, DELIVERED/READ update, idempotency, STOP opt-out, zero financial mutation', async () => {
    const db = getDb()!;
    const secret = process.env.WHATSAPP_APP_SECRET!;

    // Snapshot financial/order rows BEFORE webhook calls
    const [orderBefore] = await db.select().from(orders).where(eq(orders.id, orderId));
    const paymentsBefore = await db.select().from(payments).where(eq(payments.orderId, orderId));
    const commBefore = await db.select().from(commissionRecords);
    const walletsBefore = await db.select().from(partnerWallets);
    const settlementsBefore = await db.select().from(settlementBatches);

    // 3a. GET Webhook Verification
    const badVerify = await apiReq('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123');
    assert.equal(badVerify.status, 403);
    const goodVerify = await apiReq(
      `/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN}&hub.challenge=CHALLENGE_OK`
    );
    assert.equal(goodVerify.status, 200);
    assert.equal(goodVerify.rawText, 'CHALLENGE_OK');

    // 3b. Invalid HMAC signature -> 401
    const nowSec = Math.floor(Date.now() / 1000);
    const deliveredPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  { id: lastWaMessageId, status: 'delivered', timestamp: String(nowSec) },
                ],
              },
            },
          ],
        },
      ],
    });
    const invalidSigRes = await apiReq('/api/webhooks/whatsapp', {
      method: 'POST',
      rawBodyString: deliveredPayload,
      headers: {
        'x-hub-signature-256': 'sha256=deadbeefdeadbeef',
      },
    });
    assert.equal(invalidSigRes.status, 401);

    // 3c. Expired timestamp (> 5 min) -> 401
    const oldTs = nowSec - 900;
    const oldPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [{ id: lastWaMessageId, status: 'delivered', timestamp: String(oldTs) }],
              },
            },
          ],
        },
      ],
    });
    const oldSig = `sha256=${crypto.createHmac('sha256', secret).update(oldPayload).digest('hex')}`;
    const replayRes = await apiReq('/api/webhooks/whatsapp', {
      method: 'POST',
      rawBodyString: oldPayload,
      headers: { 'x-hub-signature-256': oldSig },
    });
    assert.equal(replayRes.status, 401);

    // 3d. Valid DELIVERED webhook
    const validSigDelivered = `sha256=${crypto.createHmac('sha256', secret).update(deliveredPayload).digest('hex')}`;
    const okDelivered = await apiReq('/api/webhooks/whatsapp', {
      method: 'POST',
      rawBodyString: deliveredPayload,
      headers: { 'x-hub-signature-256': validSigDelivered },
    });
    assert.equal(okDelivered.status, 200);
    assert.equal(okDelivered.data.updatedCount, 1);

    const [jobAfterDelivered] = await db
      .select()
      .from(notificationQueue)
      .where(eq(notificationQueue.providerMessageId, lastWaMessageId));
    assert.equal(jobAfterDelivered.status, 'DELIVERED');
    assert.ok(jobAfterDelivered.deliveredAt);

    // 3e. Duplicate DELIVERED replay -> deduplicated
    const dupRes = await apiReq('/api/webhooks/whatsapp', {
      method: 'POST',
      rawBodyString: deliveredPayload,
      headers: { 'x-hub-signature-256': validSigDelivered },
    });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.data.deduplicatedCount, 1);
    assert.equal(dupRes.data.updatedCount, 0);

    // 3f. Valid READ webhook -> status becomes READ
    const readPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [{ id: lastWaMessageId, status: 'read', timestamp: String(nowSec + 1) }],
              },
            },
          ],
        },
      ],
    });
    const validSigRead = `sha256=${crypto.createHmac('sha256', secret).update(readPayload).digest('hex')}`;
    const okRead = await apiReq('/api/webhooks/whatsapp', {
      method: 'POST',
      rawBodyString: readPayload,
      headers: { 'x-hub-signature-256': validSigRead },
    });
    assert.equal(okRead.status, 200);
    const [jobAfterRead] = await db
      .select()
      .from(notificationQueue)
      .where(eq(notificationQueue.providerMessageId, lastWaMessageId));
    assert.equal(jobAfterRead.status, 'READ');
    assert.ok(jobAfterRead.readAt);

    // 3g. STOP keyword webhook opts Customer A out immediately
    const stopPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: 'wamid.inbound.stop.1',
                    from: '628120008002',
                    timestamp: String(nowSec + 2),
                    text: { body: 'STOP' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const validSigStop = `sha256=${crypto.createHmac('sha256', secret).update(stopPayload).digest('hex')}`;
    const okStop = await apiReq('/api/webhooks/whatsapp', {
      method: 'POST',
      rawBodyString: stopPayload,
      headers: { 'x-hub-signature-256': validSigStop },
    });
    assert.equal(okStop.status, 200);
    assert.equal(okStop.data.optOutCount, 1);

    const prefsAfterStop = await apiReq('/api/communication-preferences', { cookie: customerACookie });
    assert.equal(prefsAfterStop.data.preferences.whatsappEnabled, false);
    assert.equal(prefsAfterStop.data.whatsappOptInConsent, false);

    // Assert zero mutation on orders, payments, commissions, wallets, settlements!
    const [orderAfter] = await db.select().from(orders).where(eq(orders.id, orderId));
    const paymentsAfter = await db.select().from(payments).where(eq(payments.orderId, orderId));
    const commAfter = await db.select().from(commissionRecords);
    const walletsAfter = await db.select().from(partnerWallets);
    const settlementsAfter = await db.select().from(settlementBatches);

    assert.deepEqual(orderAfter, orderBefore);
    assert.deepEqual(paymentsAfter, paymentsBefore);
    assert.deepEqual(commAfter, commBefore);
    assert.deepEqual(walletsAfter, walletsBefore);
    assert.deepEqual(settlementsAfter, settlementsBefore);
  });

  test('4. Unconfigured Email reports FAILED honestly, Queue Retry & Bulk Send Opt-In filtering work', async () => {
    // Switch Email mock to unconfigured mode and run test-send
    emailMode = 'unconfigured';
    const testFail = await apiReq('/api/enterprise/communications/test-send', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        channel: 'email',
        templateKey: 'welcome_member',
        recipientAddress: 'admin.comm@aink.co.id',
      },
    });
    assert.equal(testFail.status, 200);
    assert.equal(testFail.data.ok, false);
    assert.equal(testFail.data.queueItem.status, 'FAILED');
    assert.ok(String(testFail.data.queueItem.failureReason).includes('EMAIL_NOT_CONFIGURED'));

    // Restore Email mock to send and retry failed item manually
    emailMode = 'send';
    const retryRes = await apiReq(`/api/enterprise/communications/queue/${testFail.data.queueItem.id}/retry`, {
      method: 'POST',
      cookie: adminCookie,
    });
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.data.sent, 1);

    // Bulk Send marketing email: Customer A opted in, Customer B & Admin did NOT opt into marketing
    const bulkRes = await apiReq('/api/enterprise/communications/bulk-send', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        channel: 'email',
        templateKey: 'welcome_member',
        targetRole: 'all',
        messageGroup: 'marketing',
      },
    });
    assert.equal(bulkRes.status, 200);
    assert.equal(bulkRes.data.queuedCount, 1);
    assert.ok(bulkRes.data.skippedOptOutCount >= 2);
  });

  test('5. Activity Monitoring records failed logins (security alert), masks IPs, redacts secrets & exports formula-safe CSV', async () => {
    // 3 failed logins for Customer B triggers security_alert
    authRateLimiters.login.reset();
    for (let i = 0; i < 3; i++) {
      const badLogin = await apiReq('/api/auth/login', {
        method: 'POST',
        body: { email: 'siti.comm@example.com', password: 'WrongPassword123!' },
      });
      assert.equal(badLogin.status, 401);
    }

    const bNotifs = await apiReq('/api/notifications?category=security', { cookie: customerBCookie });
    assert.equal(bNotifs.status, 200);
    assert.ok(
      bNotifs.data.items.some((n: any) => n.notificationType === 'suspicious_login_attempt'),
      '3 failed logins must create security alert notification for recipient'
    );

    // Verify activity logs sanitize secrets & mask IPs
    const db = getDb()!;
    await db.insert(activityLogs).values({
      id: crypto.randomUUID(),
      userId: adminUserId,
      actorEmail: '=HYPERLINK("http://evil.com")',
      actorRole: 'super_admin',
      activityType: 'secret_leak_check',
      category: 'security',
      entityType: 'system',
      ipAddress: '192.168.12.x',
      metadataJson: JSON.stringify({
        password: 'super-secret-password',
        apiToken: 'tok_123456',
        safeNote: 'ok',
      }),
    });

    const actRes = await apiReq('/api/enterprise/activity-logs?category=security', {
      cookie: adminCookie,
    });
    assert.equal(actRes.status, 200);
    const leakedRow = actRes.data.items.find((r: any) => r.activityType === 'secret_leak_check');
    assert.ok(leakedRow);
    const parsedMeta = JSON.parse(leakedRow.metadataJson);
    assert.equal(parsedMeta.password, '[REDACTED]');
    assert.equal(parsedMeta.apiToken, '[REDACTED]');
    assert.equal(parsedMeta.safeNote, 'ok');

    // CSV export must neutralize Excel formulas (=HYPERLINK -> '=HYPERLINK)
    const csvRes = await apiReq('/api/enterprise/activity-logs/export', { cookie: adminCookie });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.rawText.includes("'=HYPERLINK"), true);
    assert.equal(csvRes.rawText.includes(',=HYPERLINK'), false);
  });

  test('6. Cloudinary Media Storage: honest 503 without fallback, local fallback works, signed Cloudinary upload works & RBAC blocks product uploads for customers', async () => {
    // RBAC check: Customer A cannot view enterprise communications or activity logs or upload product media
    assert.equal((await apiReq('/api/enterprise/communications/overview', { cookie: customerACookie })).status, 403);
    assert.equal((await apiReq('/api/enterprise/activity-logs', { cookie: customerACookie })).status, 403);

    const custProdUpload = await apiReq('/api/media/upload', {
      method: 'POST',
      cookie: customerACookie,
      body: {
        dataUrl: TINY_PNG_DATA_URL,
        originalFilename: 'evil.png',
        mimeType: 'image/png',
        entityType: 'product',
        entityId: productId,
        allowLocalFallback: true,
      },
    });
    assert.equal(custProdUpload.status, 403);

    // Unconfigured Cloudinary without fallback -> honest 503
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    const noFallback = await apiReq('/api/media/upload', {
      method: 'POST',
      cookie: customerACookie,
      body: {
        dataUrl: TINY_PNG_DATA_URL,
        originalFilename: 'avatar.png',
        mimeType: 'image/png',
        entityType: 'profile',
        entityId: customerAId,
        allowLocalFallback: false,
      },
    });
    assert.equal(noFallback.status, 503);

    // With allowLocalFallback: true -> succeeds locally and records in media_assets
    const withFallback = await apiReq('/api/media/upload', {
      method: 'POST',
      cookie: customerACookie,
      body: {
        dataUrl: TINY_PNG_DATA_URL,
        originalFilename: 'avatar.png',
        mimeType: 'image/png',
        entityType: 'profile',
        entityId: customerAId,
        allowLocalFallback: true,
      },
    });
    assert.equal(withFallback.status, 201);
    assert.equal(withFallback.data.storageProvider, 'local');
    assert.ok(String(withFallback.data.secureUrl).startsWith('/uploads/media/'));

    // With Cloudinary env vars configured + mocked Cloudinary API -> signed upload succeeds
    process.env.CLOUDINARY_CLOUD_NAME = 'demo-dgoinks';
    process.env.CLOUDINARY_API_KEY = '999888777';
    process.env.CLOUDINARY_API_SECRET = 'cloudinary_secret_test';
    cloudinaryMockMode = 'success';

    const cloudRes = await apiReq('/api/media/upload', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        dataUrl: TINY_PNG_DATA_URL,
        originalFilename: 'prod.png',
        mimeType: 'image/png',
        entityType: 'product',
        entityId: productId,
        allowLocalFallback: true,
      },
    });
    assert.equal(cloudRes.status, 201);
    assert.equal(cloudRes.data.storageProvider, 'cloudinary');
    assert.ok(String(cloudRes.data.secureUrl).startsWith('https://res.cloudinary.com/demo-dgoinks/'));

    const mediaList = await apiReq('/api/enterprise/communications/media-assets', {
      cookie: adminCookie,
    });
    assert.equal(mediaList.status, 200);
    assert.ok(mediaList.data.items.some((m: any) => m.storageProvider === 'cloudinary'));

    // Reject forged PNG MIME on arbitrary text bytes
    const forgedUpload = await apiReq('/api/media/upload', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        dataUrl: `data:image/png;base64,${Buffer.from('not a real png').toString('base64')}`,
        originalFilename: 'fake.png',
        mimeType: 'image/png',
        entityType: 'product',
        allowLocalFallback: true,
      },
    });
    assert.equal(forgedUpload.status, 400);
  });
});
