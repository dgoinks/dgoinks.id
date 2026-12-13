import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { getDb } from '../db/client';
import { systemSettings } from '../db/schema';
import { parseCookies } from './auth';

type DbInstance = NonNullable<ReturnType<typeof getDb>>;

export const AFFILIATE_SIGNED_COOKIE_NAME = 'dgoinks_aff_sig';
export const AFFILIATE_LEGACY_COOKIE_NAME = 'dgoinks_aff';
export const AFFILIATE_ATTRIBUTION_SETTING_KEY = 'affiliate.attribution_policy';

export type AttributionModel = 'last_click' | 'first_click';
export type RepeatPurchaseRule = 'use_active_referral' | 'link_only';
export type ExpiredReferralHandling = 'ignore' | 'allow_direct';

export interface AffiliateAttributionSettings {
  model: AttributionModel;
  cookieTtlDays: number;
  repeatPurchaseRule: RepeatPurchaseRule;
  expiredReferralHandling: ExpiredReferralHandling;
  autoApproveOnDelivery: boolean;
}

export const DEFAULT_ATTRIBUTION_SETTINGS: AffiliateAttributionSettings = {
  model: 'last_click',
  cookieTtlDays: 30,
  repeatPurchaseRule: 'use_active_referral',
  expiredReferralHandling: 'ignore',
  autoApproveOnDelivery: true,
};

export interface AffiliateContextPayload {
  code: string;
  linkCode: string;
  linkId: string | null;
  clickId: string | null;
  resellerId: string;
  userId: string;
  attributedAt: string;
  expiresAt: string;
}

const EPHEMERAL_RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSecret =
    process.env.AFFILIATE_COOKIE_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.TURSO_AUTH_TOKEN?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'test' || process.env.npm_lifecycle_event?.includes('test')) {
    return 'dgoinks-test-only-ephemeral-affiliate-key';
  }
  return EPHEMERAL_RUNTIME_FALLBACK_SECRET;
}

export function sanitizeSafeRelativeRedirectPath(
  rawPath: string | null | undefined,
  fallback = '/#products'
): string {
  const safeFallback = fallback.startsWith('/') && !fallback.startsWith('//') ? fallback : '/#products';
  if (!rawPath || typeof rawPath !== 'string') return safeFallback;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return safeFallback;
  }
  if (/[\r\n\0]/.test(trimmed) || /^\/[^#?]*:/i.test(trimmed)) {
    return safeFallback;
  }
  return trimmed;
}

export function normalizePhoneForIdentity(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  let digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8')) {
    digits = `62${digits}`;
  }
  return digits.length >= 8 ? digits : '';
}

export function normalizeEmailForIdentity(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase();
  return cleaned.includes('@') ? cleaned : '';
}

export function isSelfReferralByIdentity(params: {
  affiliateUserId: string;
  affiliateEmail?: string | null;
  affiliatePhone?: string | null;
  buyerUserId?: string | null;
  buyerEmail?: string | null;
  buyerPhone?: string | null;
}): { isSelf: boolean; reason?: string } {
  if (params.buyerUserId && params.buyerUserId === params.affiliateUserId) {
    return {
      isSelf: true,
      reason: 'Pembelian sendiri (self-referral akun) tidak memenuhi syarat komisi Affiliate.',
    };
  }
  const affEmail = normalizeEmailForIdentity(params.affiliateEmail);
  const buyerEmail = normalizeEmailForIdentity(params.buyerEmail);
  if (affEmail && buyerEmail && affEmail === buyerEmail) {
    return {
      isSelf: true,
      reason: 'Pembelian sendiri (email pembeli sama dengan Affiliate) tidak memenuhi syarat komisi.',
    };
  }
  const affPhone = normalizePhoneForIdentity(params.affiliatePhone);
  const buyerPhone = normalizePhoneForIdentity(params.buyerPhone);
  if (affPhone && buyerPhone && affPhone === buyerPhone) {
    return {
      isSelf: true,
      reason: 'Pembelian sendiri (nomor WhatsApp/HP pembeli sama dengan Affiliate) tidak memenuhi syarat komisi.',
    };
  }
  return { isSelf: false };
}

export function signAffiliateContextPayload(payload: AffiliateContextPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySignedAffiliateToken(rawToken: string | null | undefined): {
  valid: boolean;
  expired: boolean;
  payload: AffiliateContextPayload | null;
} {
  if (!rawToken || typeof rawToken !== 'string') {
    return { valid: false, expired: false, payload: null };
  }
  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0) {
    return { valid: false, expired: false, payload: null };
  }
  const body = rawToken.slice(0, dotIdx);
  const sig = rawToken.slice(dotIdx + 1);
  if (!body || !sig) {
    return { valid: false, expired: false, payload: null };
  }

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(body)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false, expired: false, payload: null };
    }

    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<
      AffiliateContextPayload
    >;
    if (
      !decoded ||
      typeof decoded.code !== 'string' ||
      typeof decoded.resellerId !== 'string' ||
      typeof decoded.userId !== 'string' ||
      typeof decoded.expiresAt !== 'string'
    ) {
      return { valid: false, expired: false, payload: null };
    }

    const expiresMs = Date.parse(decoded.expiresAt);
    const expired = !Number.isFinite(expiresMs) || expiresMs <= Date.now();
    const payload: AffiliateContextPayload = {
      code: decoded.code,
      linkCode: typeof decoded.linkCode === 'string' ? decoded.linkCode : decoded.code,
      linkId: typeof decoded.linkId === 'string' ? decoded.linkId : null,
      clickId: typeof decoded.clickId === 'string' ? decoded.clickId : null,
      resellerId: decoded.resellerId,
      userId: decoded.userId,
      attributedAt:
        typeof decoded.attributedAt === 'string'
          ? decoded.attributedAt
          : new Date().toISOString(),
      expiresAt: decoded.expiresAt,
    };

    return { valid: true, expired, payload };
  } catch {
    return { valid: false, expired: false, payload: null };
  }
}

export function verifyAffiliateContextCookie(cookieHeader: string | undefined): {
  valid: boolean;
  expired: boolean;
  payload: AffiliateContextPayload | null;
  legacyCode: string | null;
} {
  const cookies = parseCookies(cookieHeader);
  const signedToken = cookies[AFFILIATE_SIGNED_COOKIE_NAME];
  const legacyCode = cookies[AFFILIATE_LEGACY_COOKIE_NAME]?.trim() || null;

  if (signedToken) {
    const res = verifySignedAffiliateToken(signedToken);
    return {
      valid: res.valid,
      expired: res.expired,
      payload: res.payload,
      legacyCode,
    };
  }

  return {
    valid: false,
    expired: false,
    payload: null,
    legacyCode,
  };
}

export function buildAffiliateCookieHeaders(
  payload: AffiliateContextPayload,
  ttlDays = DEFAULT_ATTRIBUTION_SETTINGS.cookieTtlDays,
  secure = false
): string[] {
  const clampedDays = Math.max(1, Math.min(365, Math.round(Number(ttlDays) || 30)));
  const maxAgeSeconds = clampedDays * 24 * 60 * 60;
  const signed = signAffiliateContextPayload(payload);
  const commonAttrs = [
    'Path=/',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ['Secure', 'Partitioned'] : []),
  ];

  const sigCookie = [
    `${AFFILIATE_SIGNED_COOKIE_NAME}=${encodeURIComponent(signed)}`,
    'HttpOnly',
    ...commonAttrs,
  ].join('; ');

  const legacyCookie = [
    `${AFFILIATE_LEGACY_COOKIE_NAME}=${encodeURIComponent(payload.linkCode || payload.code)}`,
    ...commonAttrs,
  ].join('; ');

  return [sigCookie, legacyCookie];
}

export function sanitizeAttributionSettings(
  raw: Partial<AffiliateAttributionSettings> | null | undefined
): AffiliateAttributionSettings {
  const model: AttributionModel = raw?.model === 'first_click' ? 'first_click' : 'last_click';
  const ttlRaw = Number(raw?.cookieTtlDays ?? DEFAULT_ATTRIBUTION_SETTINGS.cookieTtlDays);
  const cookieTtlDays = Number.isFinite(ttlRaw)
    ? Math.max(1, Math.min(365, Math.round(ttlRaw)))
    : DEFAULT_ATTRIBUTION_SETTINGS.cookieTtlDays;
  const repeatPurchaseRule: RepeatPurchaseRule =
    raw?.repeatPurchaseRule === 'link_only' ? 'link_only' : 'use_active_referral';
  const expiredReferralHandling: ExpiredReferralHandling =
    raw?.expiredReferralHandling === 'allow_direct' ? 'allow_direct' : 'ignore';
  const autoApproveOnDelivery =
    typeof raw?.autoApproveOnDelivery === 'boolean'
      ? raw.autoApproveOnDelivery
      : DEFAULT_ATTRIBUTION_SETTINGS.autoApproveOnDelivery;

  return {
    model,
    cookieTtlDays,
    repeatPurchaseRule,
    expiredReferralHandling,
    autoApproveOnDelivery,
  };
}

export async function getAffiliateAttributionSettings(
  db: DbInstance
): Promise<AffiliateAttributionSettings> {
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, AFFILIATE_ATTRIBUTION_SETTING_KEY))
      .limit(1);
    if (!row?.valueJson) {
      return { ...DEFAULT_ATTRIBUTION_SETTINGS };
    }
    const parsed = JSON.parse(row.valueJson) as Partial<AffiliateAttributionSettings>;
    return sanitizeAttributionSettings(parsed);
  } catch {
    return { ...DEFAULT_ATTRIBUTION_SETTINGS };
  }
}

export async function saveAffiliateAttributionSettings(
  db: DbInstance,
  input: Partial<AffiliateAttributionSettings>,
  actorUserId?: string | null
): Promise<AffiliateAttributionSettings> {
  const existing = await getAffiliateAttributionSettings(db);
  const merged = sanitizeAttributionSettings({
    ...existing,
    ...input,
  });

  const now = new Date().toISOString();
  await db
    .insert(systemSettings)
    .values({
      id: 'set_affiliate_attribution_policy',
      settingGroup: 'finance',
      settingKey: AFFILIATE_ATTRIBUTION_SETTING_KEY,
      valueJson: JSON.stringify(merged),
      isSensitive: false,
      updatedByUserId: actorUserId ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: systemSettings.settingKey,
      set: {
        valueJson: JSON.stringify(merged),
        updatedByUserId: actorUserId ?? null,
        updatedAt: now,
      },
    });

  return merged;
}
