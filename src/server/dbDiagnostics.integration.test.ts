import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { resetDbClientCache } from '../db/client';
import {
  clearDiagnosticBufferForTests,
  listRecentTursoDiagnostics,
} from './dbDiagnosticsService';
import { registerApiRoutes } from './registerApiRoutes';

test('Turso diagnostics SQL migration, live probe, auth failure logging, and admin log guard work end-to-end', async () => {
  const tempDb = path.join(os.tmpdir(), `dgoinks-diag-int-${Date.now()}.db`);
  const origUrl = process.env.TURSO_DATABASE_URL;
  const origToken = process.env.TURSO_AUTH_TOKEN;

  try {
    clearDiagnosticBufferForTests();
    process.env.TURSO_DATABASE_URL = `file:${tempDb}`;
    delete process.env.TURSO_AUTH_TOKEN;
    resetDbClientCache();

    const boot = await bootstrapTursoDatabase();
    assert.equal(boot.connected, true);
    assert.equal(boot.synced, true);
    assert.ok(boot.existingTables.includes('auth_connection_diagnostics'));

    const app = express();
    app.use(express.json());
    registerApiRoutes(app);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Live diagnostic probe reports connected state + latency
      const probeRes = await fetch(`${baseUrl}/api/diagnostics/turso`);
      assert.equal(probeRes.status, 200);
      const probeData = await probeRes.json();
      assert.equal(probeData.ok, true);
      assert.equal(probeData.status, 'connected');
      assert.equal(probeData.connected, true);
      assert.equal(probeData.authServerReachable, true);
      assert.equal(probeData.category, 'ok');
      assert.ok(typeof probeData.latencyMs === 'number' && probeData.latencyMs >= 1);

      // 2. Manual probe writes a record into auth_connection_diagnostics
      const manualRes = await fetch(`${baseUrl}/api/diagnostics/turso/probe`, {
        method: 'POST',
      });
      assert.equal(manualRes.status, 200);
      const logsFromDb = await listRecentTursoDiagnostics(10);
      assert.ok(logsFromDb.some((entry) => entry.source === 'manual_diagnostic_probe'));

      // 3. Unauthenticated caller cannot inspect /api/diagnostics/turso/logs
      const unauthLogsRes = await fetch(`${baseUrl}/api/diagnostics/turso/logs`);
      assert.equal(unauthLogsRes.status, 401);

      // 4. Simulate missing Turso env during login -> returns 503 with structured guidance & logs diagnostic
      delete process.env.TURSO_DATABASE_URL;
      resetDbClientCache();

      const login503Res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'admin@dgoinks.id', password: 'Password123' }),
      });
      assert.equal(login503Res.status, 503);
      const login503Data = await login503Res.json();
      assert.equal(login503Data.ok, false);
      assert.equal(login503Data.diagnosticCategory, 'env_missing');
      assert.equal(login503Data.errorCode, 'TURSO_URL_MISSING');
      assert.ok(login503Data.guidanceId.includes('TURSO_DATABASE_URL'));

      const missingProbeRes = await fetch(`${baseUrl}/api/diagnostics/turso`);
      assert.equal(missingProbeRes.status, 200);
      const missingProbeData = await missingProbeRes.json();
      assert.equal(missingProbeData.status, 'not_configured');
      assert.equal(missingProbeData.connected, false);
      assert.equal(missingProbeData.category, 'env_missing');
      assert.ok(missingProbeData.recentErrorCount >= 1);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  } finally {
    clearDiagnosticBufferForTests();
    resetDbClientCache();
    if (origUrl !== undefined) process.env.TURSO_DATABASE_URL = origUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (origToken !== undefined) process.env.TURSO_AUTH_TOKEN = origToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (fs.existsSync(tempDb)) fs.unlinkSync(tempDb);
  }
});
