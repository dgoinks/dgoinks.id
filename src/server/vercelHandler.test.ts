import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getTursoClient, resetDbClientCache } from '../db/client';
import { hashPasswordWithWasm } from './auth';
import { normalizeVercelRequestUrl } from './vercelHandler';

test('normalizeVercelRequestUrl restores /api path from direct, stripped, and __vpath rewrite URLs', () => {
  assert.equal(
    normalizeVercelRequestUrl('/api/index.js?__vpath=auth/login'),
    '/api/auth/login'
  );
  assert.equal(
    normalizeVercelRequestUrl('/api/index.js?__vpath=products&category=herbal&q=jahe'),
    '/api/products?category=herbal&q=jahe'
  );
  assert.equal(
    normalizeVercelRequestUrl('/api?__vpath=diagnostics%2Fturso'),
    '/api/diagnostics/turso'
  );
  assert.equal(normalizeVercelRequestUrl('/api/index.js'), '/api');
  assert.equal(normalizeVercelRequestUrl('/auth/me?foo=1'), '/api/auth/me?foo=1');
  assert.equal(normalizeVercelRequestUrl('/api/health'), '/api/health');
});

test('Bundled Vercel ESM entrypoint (api/index.js -> api/_app.mjs) boots in native Node and serves /api/health, /api/diagnostics/turso, and /api/auth/login', async () => {
  const tempDb = path.join(os.tmpdir(), `dgoinks-vercel-handler-${Date.now()}.db`);
  const origUrl = process.env.TURSO_DATABASE_URL;
  const origToken = process.env.TURSO_AUTH_TOKEN;

  try {
    // Build the exact production ESM bundle used by Vercel
    execFileSync('npm', ['run', 'build:api'], {
      cwd: process.cwd(),
      stdio: 'pipe',
    });

    process.env.TURSO_DATABASE_URL = `file:${tempDb}`;
    delete process.env.TURSO_AUTH_TOKEN;
    resetDbClientCache();

    const boot1 = await bootstrapTursoDatabase();
    assert.equal(boot1.connected, true);
    assert.equal(boot1.synced, true);
    assert.ok(boot1.statementsExecuted > 0);

    // Seed a Super Admin user with pure-WASM Argon2id hash
    const client = getTursoClient();
    assert.ok(client);
    const passHash = await hashPasswordWithWasm('admin123');
    await client.execute({
      sql: `INSERT INTO users (id, member_id, email, full_name, phone_whatsapp, password_hash, role_id, email_verified, accepted_terms_at, account_status)
            VALUES (?, ?, ?, ?, ?, ?, 'role_super_admin', 1, datetime('now'), 'active')`,
      args: ['user-vercel-admin', 'ID00001', 'dgoinks@gmail.com', 'Super Admin', '08110000001', passHash],
    });
    await client.execute({
      sql: `INSERT OR IGNORE INTO user_roles (id, user_id, role_id) VALUES (?, ?, 'role_super_admin')`,
      args: ['ur-vercel-admin', 'user-vercel-admin'],
    });

    // Import the real built api/index.js entrypoint via file URL (ESM)
    const entryUrl = pathToFileURL(path.resolve(process.cwd(), 'api/index.js')).href;
    const { default: handler } = await import(`${entryUrl}?t=${Date.now()}`);

    const server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(healthRes.status, 200);
      const healthData = await healthRes.json();
      assert.equal(healthData.ok, true);
      assert.equal(healthData.turso.connected, true);

      // Rewritten Vercel SPA path via __vpath query param
      const diagRes = await fetch(
        `http://127.0.0.1:${port}/api/index.js?__vpath=diagnostics/turso`
      );
      assert.equal(diagRes.status, 200);
      const diagData = await diagRes.json();
      assert.equal(diagData.ok, true);
      assert.equal(diagData.connected, true);

      // Real POST /api/auth/login routed via __vpath rewrite
      const loginRes = await fetch(
        `http://127.0.0.1:${port}/api/index.js?__vpath=auth/login`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: 'dgoinks@gmail.com',
            password: 'admin123',
          }),
        }
      );
      assert.equal(loginRes.status, 200);
      const loginData = await loginRes.json();
      assert.equal(loginData.ok, true);
      assert.equal(loginData.user.email, 'dgoinks@gmail.com');
      assert.equal(loginData.user.roleCode, 'super_admin');
      assert.ok(typeof loginData.sessionToken === 'string' && loginData.sessionToken.length > 20);

      // Prefix-stripped fallback still works
      const authMeRes = await fetch(`http://127.0.0.1:${port}/auth/me`, {
        headers: { Authorization: `Bearer ${loginData.sessionToken}` },
      });
      assert.equal(authMeRes.status, 200);
      const authMeData = await authMeRes.json();
      assert.equal(authMeData.authenticated, true);
      assert.equal(authMeData.user.memberId, 'ID00001');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  } finally {
    resetDbClientCache();
    if (origUrl !== undefined) process.env.TURSO_DATABASE_URL = origUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (origToken !== undefined) process.env.TURSO_AUTH_TOKEN = origToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (fs.existsSync(tempDb)) fs.unlinkSync(tempDb);
  }
});
