import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAuthErrorDisplayModel,
  classifyTursoError,
  sanitizeDatabaseErrorMessage,
} from './dbDiagnostics';

test('sanitizeDatabaseErrorMessage redacts URLs, query tokens, Bearer headers, and JWTs', () => {
  const raw =
    'Failed connecting libsql://secret-db.turso.io?authToken=abc123 Bearer eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiIxMjMifQ.sig';
  const safe = sanitizeDatabaseErrorMessage(raw);
  assert.equal(safe.includes('secret-db.turso.io'), false);
  assert.equal(safe.includes('abc123'), false);
  assert.equal(safe.includes('eyJhbGci'), false);
  assert.ok(safe.includes('[endpoint-redacted]'));
  assert.ok(safe.includes('[redacted]'));
});

test('classifyTursoError identifies missing env, missing token, auth rejection, network failure, and missing schema', () => {
  const missingUrl = classifyTursoError(new Error('any'), {
    configured: false,
    hasUrl: false,
    hasAuthToken: false,
    urlScheme: null,
  });
  assert.equal(missingUrl.category, 'env_missing');
  assert.equal(missingUrl.errorCode, 'TURSO_URL_MISSING');

  const missingToken = classifyTursoError(new Error('any'), {
    configured: false,
    hasUrl: true,
    hasAuthToken: false,
    urlScheme: 'libsql',
  });
  assert.equal(missingToken.category, 'token_missing');
  assert.equal(missingToken.errorCode, 'TURSO_TOKEN_MISSING');

  const authRejected = classifyTursoError(
    Object.assign(new Error('SERVER_ERROR: 401 Unauthorized'), { code: 'SERVER_ERROR' })
  );
  assert.equal(authRejected.category, 'auth_rejected');

  const netErr = classifyTursoError(
    Object.assign(new Error('getaddrinfo ENOTFOUND db.turso.io'), { code: 'ENOTFOUND' })
  );
  assert.equal(netErr.category, 'network_unreachable');
  assert.equal(netErr.errorCode, 'ENOTFOUND');

  const schemaErr = classifyTursoError(new Error('SQLITE_ERROR: no such table: users'));
  assert.equal(schemaErr.category, 'schema_incomplete');
});

test('buildAuthErrorDisplayModel distinguishes network failure, Turso 503 failure, and credential 401 rejection', () => {
  const offline = buildAuthErrorDisplayModel({
    networkException: true,
    navigatorOnline: false,
  });
  assert.equal(offline.kind, 'network_error');
  assert.equal(offline.diagnosticCode, 'BROWSER_OFFLINE');

  const server503 = buildAuthErrorDisplayModel({
    httpStatus: 503,
    diagnosticCategory: 'token_missing',
    errorCode: 'TURSO_TOKEN_MISSING',
    guidanceId: 'TURSO_AUTH_TOKEN belum diatur di server.',
    guidanceEn: 'TURSO_AUTH_TOKEN is missing on the server.',
  });
  assert.equal(server503.kind, 'database_connection_error');
  assert.equal(server503.diagnosticCode, 'TURSO_TOKEN_MISSING');

  const auth401 = buildAuthErrorDisplayModel({
    httpStatus: 401,
    serverMessage: 'Invalid Email / Member ID or password.',
  });
  assert.equal(auth401.kind, 'authentication_error');
  assert.ok(auth401.titleId.includes('Terhubung'));

  const html404 = buildAuthErrorDisplayModel({
    httpStatus: 404,
    nonJsonResponse: true,
    serverMessage: null,
  });
  assert.equal(html404.kind, 'network_error');
  assert.equal(html404.diagnosticCode, 'API_ROUTE_HTTP_404');
});
