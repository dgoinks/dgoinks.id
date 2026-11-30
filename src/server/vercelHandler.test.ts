import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { resetDbClientCache } from '../db/client';

test('Vercel serverless handler serves /api/health and /api/auth/me without Vite middleware', async () => {
  const tempDb = path.join(os.tmpdir(), `dgoinks-vercel-handler-${Date.now()}.db`);
  const origUrl = process.env.TURSO_DATABASE_URL;
  const origToken = process.env.TURSO_AUTH_TOKEN;

  try {
    process.env.TURSO_DATABASE_URL = `file:${tempDb}`;
    delete process.env.TURSO_AUTH_TOKEN;
    resetDbClientCache();

    const boot1 = await bootstrapTursoDatabase();
    assert.equal(boot1.connected, true);
    assert.equal(boot1.synced, true);
    assert.ok(boot1.statementsExecuted > 0);

    // Second run uses fast schema-version path (0 DDL statements executed)
    const boot2 = await bootstrapTursoDatabase();
    assert.equal(boot2.connected, true);
    assert.equal(boot2.synced, true);
    assert.equal(boot2.statementsExecuted, 0);

    const { default: handler } = await import('../../api/[...route]');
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

      // Even if a rewrite strips the /api prefix before invoking the handler
      const authMeRes = await fetch(`http://127.0.0.1:${port}/auth/me`);
      assert.equal(authMeRes.status, 200);
      const authMeData = await authMeRes.json();
      assert.equal(authMeData.configured, true);
      assert.equal(authMeData.authenticated, false);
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
