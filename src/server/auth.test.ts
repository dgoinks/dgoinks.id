import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildExpiredSessionCookie,
  buildSessionCookie,
  canAssignRole,
  extractBearerToken,
  formatMemberId,
  generateMemberVerificationToken,
  generatePartnerCode,
  generatePasswordResetToken,
  generateSessionToken,
  hashPassword,
  hashPasswordWithWasm,
  hashSessionToken,
  hashTokenDigest,
  isAdminRole,
  isLegacyScryptHash,
  isPartnerRole,
  isSameOriginRequest,
  isSuperAdminRole,
  isValidMemberIdFormat,
  normalizeSlug,
  parseCookies,
  parseMemberIdSequence,
  verifyArgon2WithWasm,
  verifyPassword,
} from './auth';

test('hashPassword uses Argon2id and verifyPassword validates Argon2id, WASM Argon2id fallback & legacy scrypt digests safely', async () => {
  const argonHash = await hashPassword('NaturalGoodness2026!');
  assert.ok(argonHash.startsWith('$argon2id$'));
  assert.equal(isLegacyScryptHash(argonHash), false);
  assert.equal(await verifyPassword('NaturalGoodness2026!', argonHash), true);
  assert.equal(await verifyPassword('WrongPassword!', argonHash), false);
  assert.equal(await verifyPassword('NaturalGoodness2026!', null), false);
  assert.equal(await verifyPassword('NaturalGoodness2026!', 'malformed'), false);

  // Pure-WASM fallback must verify hashes originally created by @node-rs/argon2
  assert.equal(await verifyArgon2WithWasm('NaturalGoodness2026!', argonHash), true);
  assert.equal(await verifyArgon2WithWasm('WrongPassword!', argonHash), false);

  // Hashes created by pure-WASM fallback must verify cleanly through verifyPassword
  const wasmHash = await hashPasswordWithWasm('ServerlessPass2026!');
  assert.ok(wasmHash.startsWith('$argon2id$'));
  assert.equal(await verifyPassword('ServerlessPass2026!', wasmHash), true);
  assert.equal(await verifyPassword('WrongPass!', wasmHash), false);

  // Legacy scrypt fallback compatibility
  const salt = crypto.randomBytes(16).toString('hex');
  const legacyDigest = crypto
    .scryptSync('LegacyPass2026!', salt, 64, { N: 16384, r: 8, p: 1 })
    .toString('hex');
  const legacyStored = `${salt}:${legacyDigest}`;
  assert.equal(isLegacyScryptHash(legacyStored), true);
  assert.equal(await verifyPassword('LegacyPass2026!', legacyStored), true);
  assert.equal(await verifyPassword('WrongPass', legacyStored), false);
});

test('Member ID formatting, parsing, and token helpers work deterministically', () => {
  assert.equal(formatMemberId(1), 'ID00001');
  assert.equal(formatMemberId(42), 'ID00042');
  assert.equal(formatMemberId(123456), 'ID123456');

  assert.equal(parseMemberIdSequence('ID00001'), 1);
  assert.equal(parseMemberIdSequence(' id00105 '), 105);
  assert.equal(parseMemberIdSequence('invalid'), 0);

  assert.equal(isValidMemberIdFormat('ID00001'), true);
  assert.equal(isValidMemberIdFormat('id12345'), true);
  assert.equal(isValidMemberIdFormat('ID001'), false);

  const vTok = generateMemberVerificationToken();
  assert.ok(vTok.startsWith('dgv_'));
  const rTok = generatePasswordResetToken();
  assert.ok(rTok.startsWith('dgr_'));
  assert.notEqual(hashTokenDigest(rTok), rTok);
});

test('session token generation, cookie parsing, and same-origin check work reliably', () => {
  const token = generateSessionToken();
  assert.ok(token.length >= 32);
  const digest1 = hashSessionToken(token);
  const digest2 = hashSessionToken(token);
  assert.equal(digest1, digest2);
  assert.notEqual(digest1, token);

  const secureCookieStr = buildSessionCookie(token, 3600, true);
  assert.ok(secureCookieStr.includes('HttpOnly'));
  assert.ok(secureCookieStr.includes('SameSite=None'));
  assert.ok(secureCookieStr.includes('Secure'));
  assert.ok(secureCookieStr.includes('Partitioned'));

  const localCookieStr = buildSessionCookie(token, 3600, false);
  assert.ok(localCookieStr.includes('HttpOnly'));
  assert.ok(localCookieStr.includes('SameSite=Lax'));
  assert.ok(!localCookieStr.includes('Secure'));

  assert.equal(extractBearerToken(`Bearer ${token}`), token);
  assert.equal(extractBearerToken('Bearer   '), null);
  assert.equal(extractBearerToken(undefined), null);

  const parsed = parseCookies(`other=1; dgoinks_session=${encodeURIComponent(token)}; theme=light`);
  assert.equal(parsed.dgoinks_session, token);
  assert.equal(parsed.theme, 'light');

  const cleared = buildExpiredSessionCookie(false);
  assert.ok(cleared.includes('Max-Age=0'));

  assert.equal(isSameOriginRequest('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(
    isSameOriginRequest('https://preview.example.com', 'localhost:8080', 'preview.example.com'),
    true
  );
  assert.equal(isSameOriginRequest('https://evil.example', 'localhost:3000'), false);
  assert.equal(isSameOriginRequest(undefined, 'localhost:3000'), true);
});

test('RBAC role helpers enforce strict role boundaries', () => {
  assert.equal(isAdminRole('admin'), true);
  assert.equal(isAdminRole('super_admin'), true);
  assert.equal(isAdminRole('customer_member'), false);
  assert.equal(isSuperAdminRole('super_admin'), true);
  assert.equal(isSuperAdminRole('admin'), false);

  assert.equal(isPartnerRole('dgoinks_hub'), true);
  assert.equal(isPartnerRole('distributor'), true);
  assert.equal(isPartnerRole('customer_member'), false);

  assert.equal(canAssignRole('super_admin', 'admin'), true);
  assert.equal(canAssignRole('admin', 'dgoinks_hub'), true);
  assert.equal(canAssignRole('admin', 'super_admin'), false);
  assert.equal(canAssignRole('customer_member', 'reseller'), false);
});

test('generatePartnerCode and normalizeSlug format clean identifiers', () => {
  const code = generatePartnerCode('dgoinks_hub');
  assert.match(code, /^DG-HUB-[A-F0-9]{6}$/);
  assert.equal(normalizeSlug('  Natural Ginger Honey 250ml! '), 'natural-ginger-honey-250ml');
});
