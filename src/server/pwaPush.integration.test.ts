import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { eq } from 'drizzle-orm';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import { webPushSubscriptions } from '../db/schema';
import { dispatchWebPushToUser } from './pwaPushRoutes';
import { registerApiRoutes } from './registerApiRoutes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-pwa-push-${Date.now()}.sqlite`);

describe('PWA Web Push Subscription, Dispatch & Logout Revocation Integration Tests', () => {
  let server: Server;
  let baseUrl = '';
  let originalDbUrl: string | undefined;
  let originalDbToken: string | undefined;
  let originalVapidPub: string | undefined;
  let originalVapidPriv: string | undefined;
  let sessionCookie = '';
  let adminUserId = '';

  async function apiJson(
    urlPath: string,
    options: {
      method?: string;
      body?: unknown;
      cookie?: string;
    } = {}
  ) {
    const headers: Record<string, string> = {};
    if (options.cookie) headers.Cookie = options.cookie;
    let bodyStr: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      bodyStr = JSON.stringify(options.body);
    }

    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: options.method ?? 'GET',
      headers,
      body: bodyStr,
    });
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];
    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json, cookieHeader };
  }

  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalVapidPub = process.env.VAPID_PUBLIC_KEY;
    originalVapidPriv = process.env.VAPID_PRIVATE_KEY;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    process.env.TURSO_AUTH_TOKEN = 'local-test-token';
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    resetDbClientCache();
    await bootstrapTursoDatabase({ force: true });

    const app = express();
    app.use(express.json());
    registerApiRoutes(app);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const bootRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'PWA Admin Test',
        email: 'pwa.admin@dgoinks.id',
        phoneWhatsapp: '+628123456789',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
        preferredCity: 'Bandung',
      },
    });
    assert.equal(bootRes.status, 201);
    sessionCookie = bootRes.cookieHeader;
    adminUserId = bootRes.json.user.id;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetDbClientCache();
    if (originalDbUrl === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = originalDbUrl;
    if (originalDbToken === undefined) delete process.env.TURSO_AUTH_TOKEN;
    else process.env.TURSO_AUTH_TOKEN = originalDbToken;
    if (originalVapidPub === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = originalVapidPub;
    if (originalVapidPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = originalVapidPriv;

    if (fs.existsSync(TEMP_DB_PATH)) {
      fs.unlinkSync(TEMP_DB_PATH);
    }
  });

  test('reports VAPID unconfigured honestly and blocks unauthenticated push subscribe', async () => {
    const cfg = await apiJson('/api/pwa/push/config');
    assert.equal(cfg.status, 200);
    assert.equal(cfg.json.configured, false);
    assert.equal(cfg.json.publicKey, null);

    const unauth = await apiJson('/api/pwa/push/subscribe', {
      method: 'POST',
      body: {
        subscription: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/unauth-device',
          keys: { p256dh: 'key1', auth: 'auth1' },
        },
      },
    });
    assert.equal(unauth.status, 401);
  });

  test('subscribes device, masks keys on read, dispatches payload, auto-revokes 410, and revokes on logout', async () => {
    const endpointA = 'https://fcm.googleapis.com/fcm/send/device-alpha-001';
    const subRes = await apiJson('/api/pwa/push/subscribe', {
      method: 'POST',
      cookie: sessionCookie,
      body: {
        deviceLabel: 'Android Chrome Hub',
        subscription: {
          endpoint: endpointA,
          keys: {
            p256dh: 'BO6testp256dhKeyValueSecret001',
            auth: 'testAuthSecret001',
          },
        },
      },
    });
    assert.equal(subRes.status, 201);
    assert.equal(subRes.json.ok, true);

    const listRes = await apiJson('/api/pwa/push/subscriptions', { cookie: sessionCookie });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.items.length, 1);
    assert.equal(listRes.json.items[0].deviceLabel, 'Android Chrome Hub');
    assert.equal(listRes.json.items[0].p256dhKey, undefined, 'Never leak raw p256dh key');
    assert.equal(listRes.json.items[0].authKey, undefined, 'Never leak raw auth key');

    const db = getDb()!;
    let dispatchedPayload = '';
    const sendOk = await dispatchWebPushToUser(db, {
      userId: adminUserId,
      title: 'Pesanan Hub #INV-100',
      message: 'Pesanan siap diproses di Hub Bandung.',
      category: 'orders',
      notificationType: 'order_created',
      targetUrl: '/#portal',
      senderOverride: async (_sub, payload) => {
        dispatchedPayload = payload;
        return { statusCode: 201 };
      },
    });
    assert.equal(sendOk.sent, 1);
    assert.equal(sendOk.revokedExpired, 0);
    const parsedPayload = JSON.parse(dispatchedPayload);
    assert.equal(parsedPayload.title, 'Pesanan Hub #INV-100');
    assert.equal(parsedPayload.data.targetUrl, '/#portal');

    // Simulate HTTP 410 Gone from browser push service -> auto-revoked
    const sendGone = await dispatchWebPushToUser(db, {
      userId: adminUserId,
      title: 'Expired Device Test',
      message: 'Should auto revoke 410',
      senderOverride: async () => {
        const err = new Error('Subscription gone') as Error & { statusCode?: number };
        err.statusCode = 410;
        throw err;
      },
    });
    assert.equal(sendGone.failed, 1);
    assert.equal(sendGone.revokedExpired, 1);

    const rowsAfterGone = await db
      .select()
      .from(webPushSubscriptions)
      .where(eq(webPushSubscriptions.endpoint, endpointA));
    assert.equal(rowsAfterGone[0].isActive, false);

    // Re-subscribe then logout -> subscription must be revoked cleanly
    const endpointB = 'https://fcm.googleapis.com/fcm/send/device-beta-002';
    const resub = await apiJson('/api/pwa/push/subscribe', {
      method: 'POST',
      cookie: sessionCookie,
      body: {
        deviceLabel: 'Android Chrome Shared',
        subscription: {
          endpoint: endpointB,
          keys: { p256dh: 'BO6testp256dhKeyValueSecret002', auth: 'testAuthSecret002' },
        },
      },
    });
    assert.equal(resub.status, 201);

    const logoutRes = await apiJson('/api/auth/logout', {
      method: 'POST',
      cookie: sessionCookie,
      body: { pushEndpoint: endpointB },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.json.ok, true);

    const rowsAfterLogout = await db
      .select()
      .from(webPushSubscriptions)
      .where(eq(webPushSubscriptions.endpoint, endpointB));
    assert.equal(rowsAfterLogout[0].isActive, false);
    assert.ok(rowsAfterLogout[0].revokedAt);

    // Verify session was destroyed as well
    const meAfterLogout = await apiJson('/api/auth/me', { cookie: sessionCookie });
    assert.equal(meAfterLogout.json.authenticated, false);
  });
});
