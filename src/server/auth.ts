import crypto from 'node:crypto';
import { argon2id as wasmArgon2id, argon2Verify as wasmArgon2Verify } from 'hash-wasm';
import type { PartnershipTierCode, RoleCode } from '../shared/ecosystem';

export const SESSION_COOKIE_NAME = 'dgoinks_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days (rememberMe enabled)
export const SESSION_SHORT_TTL_SECONDS = 60 * 60 * 12; // 12 hours (non-persistent session)
export const PASSWORD_RESET_TTL_MINUTES = 30;

const ARGON2_OPTIONS = {
  algorithm: 2 as const, // Algorithm.Argon2id
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
};

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = { N: 16384, r: 8, p: 1 };

interface NativeArgon2Module {
  hash: (password: string, options?: Record<string, unknown>) => Promise<string>;
  verify: (hashed: string, password: string) => Promise<boolean>;
}

let nativeArgon2LoadAttempted = false;
let nativeArgon2Module: NativeArgon2Module | null = null;

async function getNativeArgon2(): Promise<NativeArgon2Module | null> {
  if (nativeArgon2LoadAttempted) {
    return nativeArgon2Module;
  }
  nativeArgon2LoadAttempted = true;
  try {
    const mod = (await import('@node-rs/argon2')) as unknown as NativeArgon2Module;
    if (typeof mod?.hash === 'function' && typeof mod?.verify === 'function') {
      nativeArgon2Module = mod;
    }
  } catch {
    nativeArgon2Module = null;
  }
  return nativeArgon2Module;
}

export async function hashPasswordWithWasm(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  return wasmArgon2id({
    password,
    salt,
    iterations: ARGON2_OPTIONS.timeCost,
    memorySize: ARGON2_OPTIONS.memoryCost,
    parallelism: ARGON2_OPTIONS.parallelism,
    hashLength: 32,
    outputType: 'encoded',
  });
}

export async function verifyArgon2WithWasm(password: string, storedHash: string): Promise<boolean> {
  try {
    return await wasmArgon2Verify({
      password,
      hash: storedHash,
    });
  } catch {
    return false;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const native = await getNativeArgon2();
  if (native) {
    try {
      return await native.hash(password, ARGON2_OPTIONS);
    } catch {
      // Fallback cleanly to WASM Argon2id if native binary execution fails
    }
  }
  return hashPasswordWithWasm(password);
}

export function isLegacyScryptHash(storedHash: string | null | undefined): boolean {
  return Boolean(storedHash && !storedHash.startsWith('$argon2') && storedHash.includes(':'));
}

export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!storedHash) return false;

  if (storedHash.startsWith('$argon2')) {
    const native = await getNativeArgon2();
    if (native) {
      try {
        return await native.verify(storedHash, password);
      } catch {
        // Fall through to pure-WASM Argon2 verification if native binding fails on runtime
      }
    }
    return verifyArgon2WithWasm(password, storedHash);
  }

  // Backward compatibility for legacy scrypt digests from earlier stages
  if (!storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, SCRYPT_COST);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

export function formatMemberId(sequenceNumber: number): string {
  const safeNum = Math.max(1, Math.floor(sequenceNumber));
  return `ID${String(safeNum).padStart(5, '0')}`;
}

export function parseMemberIdSequence(memberId: string | null | undefined): number {
  if (!memberId) return 0;
  const match = memberId.trim().toUpperCase().match(/^ID(\d+)$/);
  if (!match) return 0;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

export function isValidMemberIdFormat(input: string): boolean {
  return /^ID\d{5,}$/i.test(input.trim());
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateMemberVerificationToken(): string {
  return `dgv_${crypto.randomBytes(18).toString('base64url')}`;
}

export function generatePasswordResetToken(): string {
  return `dgr_${crypto.randomBytes(32).toString('base64url')}`;
}

export function hashTokenDigest(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashSessionToken(rawToken: string): string {
  return hashTokenDigest(rawToken);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export function buildSessionCookie(
  token: string,
  maxAgeSeconds: number | null = SESSION_TTL_SECONDS,
  secure = false
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (maxAgeSeconds !== null) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`);
  }
  if (secure) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  return parts.join('; ');
}

export function buildExpiredSessionCookie(secure = false): string {
  return buildSessionCookie('', 0, secure);
}

export function isSameOriginRequest(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  forwardedHostHeader?: string | undefined
): boolean {
  if (!originHeader || !hostHeader) return true; // Non-browser clients / same-host requests without Origin
  try {
    const parsedOrigin = new URL(originHeader);
    if (parsedOrigin.host === hostHeader) return true;
    if (forwardedHostHeader) {
      const firstForwarded = forwardedHostHeader.split(',')[0].trim();
      if (firstForwarded && parsedOrigin.host === firstForwarded) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isAdminRole(roleCode: string | null | undefined): boolean {
  return roleCode === 'admin' || roleCode === 'super_admin';
}

export function isSuperAdminRole(roleCode: string | null | undefined): boolean {
  return roleCode === 'super_admin';
}

export function isPartnerRole(roleCode: string | null | undefined): boolean {
  return (
    roleCode === 'reseller' ||
    roleCode === 'dgoinks_hub' ||
    roleCode === 'distributor' ||
    roleCode === 'supplier' ||
    roleCode === 'strategic_partner'
  );
}

export function generatePartnerCode(tier: PartnershipTierCode): string {
  const prefixMap: Record<PartnershipTierCode, string> = {
    reseller: 'RSL',
    dgoinks_hub: 'HUB',
    distributor: 'DST',
    supplier: 'SUP',
    strategic_partner: 'STR',
  };
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DG-${prefixMap[tier]}-${suffix}`;
}

export function normalizeSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function canAssignRole(actorRole: RoleCode, targetRole: RoleCode): boolean {
  if (actorRole === 'super_admin') return true;
  if (actorRole === 'admin') {
    return targetRole !== 'admin' && targetRole !== 'super_admin';
  }
  return false;
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(
    (process.env.SMTP_HOST?.trim() && process.env.SMTP_FROM?.trim()) ||
      process.env.RESEND_API_KEY?.trim()
  );
}

export function isWhatsAppDeliveryConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_API_URL?.trim() && process.env.WHATSAPP_API_TOKEN?.trim()
  );
}
