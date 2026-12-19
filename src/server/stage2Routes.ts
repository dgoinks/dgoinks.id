import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  accountVerifications,
  addresses,
  affiliateProfiles,
  auditLogs,
  contactInquiries,
  customerProfiles,
  faqs,
  hubProfiles,
  inventoryStocks,
  memberVerificationTokens,
  orders,
  organizations,
  partnerApplications,
  partnerApprovalHistory,
  partnerPayments,
  partnerProfiles,
  partnerTierMemberships,
  passwordResetTokens,
  productCategories,
  products,
  resellerPackageOrders,
  resellerPackages,
  roles,
  suppliers,
  userProfiles,
  userRoles,
  userSessions,
  users,
} from '../db/schema';
import {
  ensureAffiliateProfileAndDefaultLink,
  ensurePartnerTierMembership,
  ensureSupplierRecordFromApplication,
  syncUserRoleGrant,
} from './unifiedPartnershipRoutes';
import { isActivePartnershipTier, normalizeLegacyReviewToUnified } from '../shared/unifiedPartnership';
import {
  PARTNERSHIP_TIERS,
  ROLE_ARCHITECTURE,
  isValidEmail,
  parseGalleryImages,
  validateAddressInput,
  type AuthenticatedUser,
  type PartnershipTierCode,
  type RoleCode,
} from '../shared/ecosystem';
import {
  canApproveOwnApplication,
  normalizeLoginIdentifier,
  normalizePhoneDigits,
  validateChangePasswordInput,
  validatePrompt3LoginInput,
  validatePrompt3RegistrationInput,
  validateResetPasswordInput,
} from '../shared/portal';
import {
  PASSWORD_RESET_TTL_MINUTES,
  SESSION_COOKIE_NAME,
  SESSION_SHORT_TTL_SECONDS,
  SESSION_TTL_SECONDS,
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
  hashSessionToken,
  hashTokenDigest,
  isAdminRole,
  isEmailDeliveryConfigured,
  isLegacyScryptHash,
  isSameOriginRequest,
  isSuperAdminRole,
  isWhatsAppDeliveryConfigured,
  normalizeSlug,
  parseCookies,
  verifyPassword,
} from './auth';
import { createAuthRateLimiters } from './rateLimit';
import { emitAdminNotification } from './enterpriseNotifications';
import {
  createAndQueueBusinessNotification,
  notifyAdminsDirectInAppOnly,
  recordActivityEvent,
} from './notificationEngine';
import { recordDirectReferralRelationshipInTx } from './prompt6FinanceRoutes';
import { sanitizeActivityMetadata } from '../shared/communications';
import { recordTursoConnectionDiagnostic } from './dbDiagnosticsService';
import { ensureHubWarehouse, ensureResellerWarehouse } from './inventoryHelpers';
import { buildDefaultHubPermissions } from '../shared/dgoinksHub';

export type DbInstance = NonNullable<ReturnType<typeof getDb>>;

export interface AuthedRequest extends Request {
  authUser?: AuthenticatedUser;
}

export const authRateLimiters = createAuthRateLimiters();

// In-process serialization lock for atomic Member ID sequence allocation under concurrent Promise.all requests
let memberIdAllocationQueue: Promise<unknown> = Promise.resolve();

export function runSerializedAllocation<T>(fn: () => Promise<T>): Promise<T> {
  const next = memberIdAllocationQueue.then(fn, fn);
  memberIdAllocationQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export async function allocateNextMemberId(tx: {
  run: (query: ReturnType<typeof sql>) => Promise<unknown>;
  all: <R = Record<string, unknown>>(query: ReturnType<typeof sql>) => Promise<R[]>;
}): Promise<string> {
  await tx.run(sql`INSERT OR IGNORE INTO member_sequences (name, last_value) VALUES ('member_id', 0)`);
  const rows = await tx.all<{ last_value: number }>(
    sql`UPDATE member_sequences SET last_value = last_value + 1, updated_at = datetime('now') WHERE name = 'member_id' RETURNING last_value`
  );
  const seq = Number(rows[0]?.last_value ?? 0);
  if (!Number.isSafeInteger(seq) || seq < 1) {
    throw new Error('Failed to allocate sequential Member ID.');
  }
  return formatMemberId(seq);
}

export function getRequestClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  if (typeof req.headers.origin === 'string' && req.headers.origin.startsWith('https://')) {
    return true;
  }
  return Boolean(req.secure);
}

export function requireSameOriginForCookieMutation(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const originHeader =
    typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host : undefined;
  const forwardedHostHeader =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host']
      : undefined;
  if (!isSameOriginRequest(originHeader, hostHeader, forwardedHostHeader)) {
    return res.status(403).json({
      ok: false,
      message: 'Cross-origin state-changing request rejected by security policy.',
    });
  }
  return next();
}

export async function writeAuditLog(
  db: DbInstance,
  actorUserId: string | null,
  action: string,
  targetTable: string,
  targetId: string | null,
  details?: Record<string, unknown>,
  meta?: { actorRole?: string | null; eventType?: string | null; orgScopeId?: string | null }
) {
  try {
    let resolvedActorRole = meta?.actorRole ?? null;
    if (!resolvedActorRole && actorUserId) {
      const actorRows = await db
        .select({ code: roles.code })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.id, actorUserId))
        .limit(1);
      resolvedActorRole = actorRows[0]?.code ?? null;
    }

    const derivedEventType =
      meta?.eventType ??
      (action.includes('login') || action.includes('password')
        ? 'security'
        : action.includes('role') || action.includes('rbac') || action.includes('setting')
          ? 'governance'
          : action.includes('partner')
            ? 'partnership'
            : action.includes('order') || action.includes('payment')
              ? 'commerce'
              : 'operations');

    const safeDetails = details ? sanitizeActivityMetadata(details) : null;
    await db.insert(auditLogs).values({
      id: crypto.randomUUID(),
      actorUserId,
      actorRole: resolvedActorRole,
      eventType: derivedEventType,
      action,
      targetTable,
      targetId,
      orgScopeId: meta?.orgScopeId ?? null,
      detailsJson: safeDetails ? JSON.stringify(safeDetails) : null,
    });

    await recordActivityEvent(db, {
      userId: actorUserId,
      actorRole: resolvedActorRole,
      activityType: action,
      category:
        derivedEventType === 'security'
          ? 'security'
          : derivedEventType === 'governance'
            ? 'rbac'
            : derivedEventType === 'partnership'
              ? 'partner'
              : derivedEventType === 'commerce'
                ? 'commerce'
                : 'operations',
      entityType: targetTable,
      entityId: targetId,
      metadata: safeDetails,
    });
  } catch {
    // Non-fatal audit insert failure should not crash primary transaction
  }
}

export async function loadAuthenticatedUserById(
  db: DbInstance,
  userId: string
): Promise<AuthenticatedUser | null> {
  const userRows = await db
    .select({
      id: users.id,
      memberId: users.memberId,
      email: users.email,
      fullName: users.fullName,
      phoneWhatsapp: users.phoneWhatsapp,
      referredByMemberId: users.referredByMemberId,
      emailVerified: users.emailVerified,
      phoneVerified: users.phoneVerified,
      profilePhotoUrl: users.profilePhotoUrl,
      acceptedTermsAt: users.acceptedTermsAt,
      acceptedPrivacyAt: users.acceptedPrivacyAt,
      accountStatus: users.accountStatus,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
      roleCode: roles.code,
      roleLabel: roles.displayName,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  if (userRows.length === 0) return null;
  const u = userRows[0];
  if (u.accountStatus === 'suspended') return null;

  const [
    custRows,
    partnerRows,
    secondaryRoleRows,
    tokenRows,
    referrerRows,
    refCountRows,
    memRows,
    affRows,
    supRows,
    orgRows,
    userProfRows,
    verifRows,
  ] = await Promise.all([
    db.select().from(customerProfiles).where(eq(customerProfiles.userId, u.id)).limit(1),
    db.select().from(partnerProfiles).where(eq(partnerProfiles.userId, u.id)).limit(1),
    db
      .select({ code: roles.code })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(eq(userRoles.userId, u.id)),
    db
      .select({
        verificationToken: memberVerificationTokens.verificationToken,
        isActive: memberVerificationTokens.isActive,
      })
      .from(memberVerificationTokens)
      .where(eq(memberVerificationTokens.userId, u.id))
      .limit(1),
    u.referredByMemberId
      ? db
          .select({ fullName: users.fullName })
          .from(users)
          .where(eq(users.memberId, u.referredByMemberId))
          .limit(1)
      : Promise.resolve([]),
    u.memberId
      ? db
          .select({ total: sql<number>`COUNT(*)` })
          .from(users)
          .where(eq(users.referredByMemberId, u.memberId))
      : Promise.resolve([{ total: 0 }]),
    db.select().from(partnerTierMemberships).where(eq(partnerTierMemberships.userId, u.id)),
    db.select().from(affiliateProfiles).where(eq(affiliateProfiles.userId, u.id)).limit(1),
    db.select().from(suppliers).where(eq(suppliers.userId, u.id)).limit(1),
    db.select().from(organizations).where(eq(organizations.ownerUserId, u.id)),
    db.select().from(userProfiles).where(eq(userProfiles.userId, u.id)).limit(1),
    db
      .select()
      .from(accountVerifications)
      .where(eq(accountVerifications.userId, u.id))
      .orderBy(desc(accountVerifications.createdAt))
      .limit(6),
  ]);

  const cp = custRows[0];
  const up = userProfRows[0];
  const pp = partnerRows[0];
  const tokenRow = tokenRows[0];
  const secCodes = secondaryRoleRows.map((r) => r.code as RoleCode);
  const activePartnerSet = new Set<RoleCode>();
  for (const m of memRows) {
    if (m.activationStatus === 'ACTIVE' && isActivePartnershipTier(m.partnerTier)) {
      activePartnerSet.add(m.partnerTier as RoleCode);
    }
  }
  if (pp && pp.verificationStatus === 'approved') {
    activePartnerSet.add(pp.partnerTier as RoleCode);
  }
  for (const sc of secCodes) {
    if (isActivePartnershipTier(sc)) {
      activePartnerSet.add(sc);
    }
  }

  const latestEmailVerif = verifRows.find((v) => v.channel === 'email');
  const latestWaVerif = verifRows.find((v) => v.channel === 'whatsapp');
  const emailConfigured = isEmailDeliveryConfigured();
  const whatsappConfigured = isWhatsAppDeliveryConfigured();

  return {
    id: u.id,
    memberId: u.memberId ?? 'PENDING',
    email: u.email,
    fullName: u.fullName,
    phoneWhatsapp: u.phoneWhatsapp,
    roleCode: u.roleCode as RoleCode,
    roleLabel: u.roleLabel,
    secondaryRoles: secCodes,
    activePartnerRoles: Array.from(activePartnerSet),
    referredByMemberId: u.referredByMemberId ?? null,
    referredByName: referrerRows[0]?.fullName ?? null,
    directReferralCount: Number(refCountRows[0]?.total ?? 0),
    emailVerified: Boolean(u.emailVerified),
    phoneVerified: Boolean(u.phoneVerified),
    verificationToken: tokenRow && tokenRow.isActive ? tokenRow.verificationToken : null,
    profilePhotoUrl: u.profilePhotoUrl ?? null,
    acceptedTermsAt: u.acceptedTermsAt ?? null,
    acceptedPrivacyAt: u.acceptedPrivacyAt ?? null,
    accountStatus: u.accountStatus,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    customerProfile: cp
      ? {
          id: cp.id,
          preferredCity: cp.preferredCity,
          preferredHubId: cp.preferredHubId,
          notes: cp.notes,
        }
      : null,
    userProfile: up
      ? {
          streetAddress: up.streetAddress ?? null,
          district: up.district ?? null,
          city: up.city ?? cp?.preferredCity ?? null,
          province: up.province ?? null,
          postalCode: up.postalCode ?? null,
          bio: up.bio ?? cp?.notes ?? null,
        }
      : cp
        ? {
            streetAddress: null,
            district: null,
            city: cp.preferredCity,
            province: null,
            postalCode: null,
            bio: cp.notes,
          }
        : null,
    verificationChannels: {
      emailStatus: u.emailVerified
        ? 'verified'
        : latestEmailVerif?.status ??
          (emailConfigured ? 'queued' : 'pending_provider_configuration'),
      whatsappStatus: u.phoneVerified
        ? 'verified'
        : latestWaVerif?.status ??
          (whatsappConfigured ? 'queued' : 'pending_provider_configuration'),
      emailConfigured,
      whatsappConfigured,
    },
    partnerProfile: pp
      ? {
          id: pp.id,
          partnerCode: pp.partnerCode,
          partnerTier: pp.partnerTier as PartnershipTierCode,
          businessName: pp.businessName,
          contactPerson: pp.contactPerson,
          phoneWhatsapp: pp.phoneWhatsapp,
          cityProvince: pp.cityProvince,
          verificationStatus: pp.verificationStatus,
          isPublicListed: Boolean(pp.isPublicListed),
          publicAddress: pp.publicAddress,
          publicContact: pp.publicContact,
          operatingHours: pp.operatingHours,
          latitude: pp.latitude,
          longitude: pp.longitude,
          bankName: pp.bankName,
          bankAccountNumber: pp.bankAccountNumber,
          bankAccountHolder: pp.bankAccountHolder,
          activePackageId: pp.activePackageId ?? null,
          activePackageOrderId: pp.activePackageOrderId ?? null,
          packageNameSnapshot: pp.packageNameSnapshot ?? null,
          packageExpiresAt: pp.packageExpiresAt ?? null,
          approvedAt: pp.approvedAt,
        }
      : null,
    partnerTierMemberships: memRows.map((m) => ({
      id: m.id,
      partnerTier: m.partnerTier as PartnershipTierCode,
      partnerCode: m.partnerCode,
      businessName: m.businessName,
      cityProvince: m.cityProvince,
      activationStatus: m.activationStatus,
      approvedAt: m.approvedAt,
      activatedAt: m.activatedAt,
    })),
    affiliateProfile: affRows[0]
      ? {
          id: affRows[0].id,
          affiliateCode: affRows[0].affiliateCode,
          activationStatus: affRows[0].activationStatus,
          totalClicks: affRows[0].totalClicks,
          totalOrders: affRows[0].totalOrders,
          totalAttributedSales: affRows[0].totalAttributedSales,
          totalCommissionEarned: affRows[0].totalCommissionEarned,
          totalCommissionPaid: affRows[0].totalCommissionPaid,
        }
      : null,
    supplierProfile: supRows[0]
      ? {
          id: supRows[0].id,
          code: supRows[0].code,
          name: supRows[0].name,
          verificationStatus: supRows[0].verificationStatus,
          status: supRows[0].status,
        }
      : null,
    organizations: orgRows.map((o) => ({
      id: o.id,
      name: o.name,
      entityType: o.entityType,
      nibNumber: o.nibNumber,
      npwpNumber: o.npwpNumber,
      cityProvince: o.cityProvince,
    })),
  };
}

export async function resolveSessionUser(req: Request): Promise<AuthenticatedUser | null> {
  const db = getDb();
  if (!db) return null;

  const cookies = parseCookies(req.headers.cookie);
  const rawToken =
    cookies[SESSION_COOKIE_NAME] || extractBearerToken(req.headers.authorization);
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();

  const sessionRows = await db
    .select({
      id: userSessions.id,
      userId: userSessions.userId,
      expiresAt: userSessions.expiresAt,
    })
    .from(userSessions)
    .where(eq(userSessions.tokenHash, tokenHash))
    .limit(1);

  if (sessionRows.length === 0) return null;
  const session = sessionRows[0];
  if (session.expiresAt <= nowIso) {
    await db.delete(userSessions).where(eq(userSessions.id, session.id));
    return null;
  }

  return loadAuthenticatedUserById(db, session.userId);
}

async function createSessionForUser(
  db: DbInstance,
  req: Request,
  res: Response,
  userId: string,
  rememberMe = true
): Promise<string> {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const ttlSeconds = rememberMe ? SESSION_TTL_SECONDS : SESSION_SHORT_TTL_SECONDS;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const ua =
    typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 200) : null;

  await db.insert(userSessions).values({
    id: crypto.randomUUID(),
    userId,
    tokenHash,
    expiresAt,
    userAgent: ua,
  });

  await db
    .update(users)
    .set({ lastLoginAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    .where(eq(users.id, userId));

  res.setHeader(
    'Set-Cookie',
    buildSessionCookie(rawToken, rememberMe ? SESSION_TTL_SECONDS : null, isSecureRequest(req))
  );
  return rawToken;
}

async function countAdminAccounts(db: DbInstance): Promise<number> {
  const rows = await db.all<{ total: number }>(sql`
    SELECT COUNT(DISTINCT u.id) AS total
    FROM users u
    LEFT JOIN roles r ON r.id = u.role_id
    WHERE r.code IN ('admin', 'super_admin')
       OR EXISTS (
         SELECT 1
         FROM user_roles ur
         INNER JOIN roles sr ON sr.id = ur.role_id
         WHERE ur.user_id = u.id
           AND sr.code IN ('admin', 'super_admin')
       )
  `);
  return Number(rows[0]?.total ?? 0);
}

export async function findDuplicatePhoneUserId(
  db: DbInstance,
  rawPhone: string,
  excludeUserId?: string
): Promise<string | null> {
  const targetDigits = normalizePhoneDigits(rawPhone);
  if (!targetDigits) return null;

  const existingPhones = await db
    .select({ id: users.id, phoneWhatsapp: users.phoneWhatsapp })
    .from(users);

  for (const row of existingPhones) {
    if (excludeUserId && row.id === excludeUserId) continue;
    if (!row.phoneWhatsapp) continue;
    if (normalizePhoneDigits(row.phoneWhatsapp) === targetDigits) {
      return row.id;
    }
  }
  return null;
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const config = getTursoConfigStatus();
  const db = getDb();
  if (!config.configured || !db) {
    const diag = await recordTursoConnectionDiagnostic({
      source: 'auth_session_check',
      error: config.message,
      statusOverride: 'not_configured',
      clientIp: getRequestClientKey(req),
    });
    return res.status(503).json({
      ok: false,
      message: config.message,
      diagnosticCategory: diag.category,
      errorCode: diag.errorCode,
      guidanceId: diag.guidanceId,
      guidanceEn: diag.guidanceEn,
    });
  }

  try {
    const user = await resolveSessionUser(req);
    if (!user) {
      return res.status(401).json({
        ok: false,
        message: 'Authentication required. Please sign in to continue.',
      });
    }
    req.authUser = user;
    return next();
  } catch (err) {
    const diag = await recordTursoConnectionDiagnostic({
      source: 'auth_session_check',
      error: err,
      statusOverride: 'error',
      clientIp: getRequestClientKey(req),
    });
    return res.status(500).json({
      ok: false,
      message: diag.safeMessage,
      diagnosticCategory: diag.category,
      errorCode: diag.errorCode,
      guidanceId: diag.guidanceId,
      guidanceEn: diag.guidanceEn,
    });
  }
}

export async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  return requireAuth(req, res, () => {
    if (!req.authUser || !isAdminRole(req.authUser.roleCode)) {
      return res.status(403).json({
        ok: false,
        message: 'Administrator privileges are required for this action.',
      });
    }
    return next();
  });
}

export function registerStage2Routes(app: Express) {
  // ---------------------------------------------------------------------------
  // 1. Self-Managed Auth, Member ID Issuance, Password Management & Bootstrap
  // ---------------------------------------------------------------------------
  app.get('/api/auth/me', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_me',
        error: config.message,
        statusOverride: 'not_configured',
        clientIp: getRequestClientKey(req),
      });
      return res.json({
        configured: false,
        connected: false,
        authenticated: false,
        hasAdminAccount: null,
        emailDeliveryConfigured: isEmailDeliveryConfigured(),
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        user: null,
      });
    }

    try {
      const [user, adminCount] = await Promise.all([
        resolveSessionUser(req),
        countAdminAccounts(db),
      ]);
      return res.json({
        configured: true,
        connected: true,
        authenticated: Boolean(user),
        hasAdminAccount: adminCount > 0,
        emailDeliveryConfigured: isEmailDeliveryConfigured(),
        user,
      });
    } catch (err) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_me',
        error: err,
        statusOverride: 'error',
        clientIp: getRequestClientKey(req),
      });
      return res.json({
        configured: true,
        connected: false,
        authenticated: false,
        hasAdminAccount: null,
        emailDeliveryConfigured: isEmailDeliveryConfigured(),
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        user: null,
      });
    }
  });

  app.post('/api/auth/bootstrap-admin', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_bootstrap_admin',
        error: config.message,
        statusOverride: 'not_configured',
        clientIp: getRequestClientKey(req),
      });
      return res.status(503).json({
        ok: false,
        message: config.message,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }

    try {
      const adminCount = await countAdminAccounts(db);
      if (adminCount > 0) {
        return res.status(403).json({
          ok: false,
          message:
            'Akun Administrator / Super Admin sudah terdaftar. Pendaftaran Super Admin dikunci permanen, silakan masuk melalui tab Masuk.',
        });
      }

      const payload = {
        fullName: String(req.body?.fullName ?? ''),
        email: String(req.body?.email ?? '').trim().toLowerCase(),
        phoneWhatsapp: String(req.body?.phoneWhatsapp ?? ''),
        password: String(req.body?.password ?? ''),
        confirmPassword: String(req.body?.confirmPassword ?? req.body?.password ?? ''),
        acceptTerms: req.body?.acceptTerms !== undefined ? Boolean(req.body.acceptTerms) : true,
      };

      const validation = validatePrompt3RegistrationInput(payload);
      if (!validation.valid) {
        return res.status(400).json({
          ok: false,
          message: 'Please review the highlighted fields.',
          errors: validation.errors,
        });
      }

      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, payload.email))
        .limit(1);
      if (existing.length > 0) {
        return res.status(409).json({
          ok: false,
          message: 'An account with this email already exists.',
        });
      }

      const duplicatePhoneId = await findDuplicatePhoneUserId(db, payload.phoneWhatsapp);
      if (duplicatePhoneId) {
        return res.status(409).json({
          ok: false,
          message: 'An account with this mobile phone number already exists.',
        });
      }

      const passwordHash = await hashPassword(payload.password);
      const nowIso = new Date().toISOString();

      const { userId, memberId } = await runSerializedAllocation(async () => {
        return db.transaction(async (tx) => {
          const allocatedMemberId = await allocateNextMemberId(tx as any);
          const newUserId = crypto.randomUUID();
          await tx.insert(users).values({
            id: newUserId,
            memberId: allocatedMemberId,
            email: payload.email,
            fullName: payload.fullName.trim(),
            phoneWhatsapp: payload.phoneWhatsapp.trim(),
            passwordHash,
            roleId: 'role_super_admin',
            emailVerified: false,
            acceptedTermsAt: nowIso,
            accountStatus: 'active',
          });
          await tx.insert(userRoles).values({
            id: crypto.randomUUID(),
            userId: newUserId,
            roleId: 'role_super_admin',
          });
          await tx.insert(memberVerificationTokens).values({
            id: crypto.randomUUID(),
            userId: newUserId,
            verificationToken: generateMemberVerificationToken(),
            isActive: true,
          });
          return { userId: newUserId, memberId: allocatedMemberId };
        });
      });

      const sessionToken = await createSessionForUser(db, req, res, userId);
      await writeAuditLog(db, userId, 'super_admin_bootstrapped', 'users', userId, {
        email: payload.email,
        memberId,
      });

      const user = await loadAuthenticatedUserById(db, userId);
      return res.status(201).json({
        ok: true,
        user,
        sessionToken,
        message: `Initial Super Admin account (${memberId}) created in Turso and signed in.`,
      });
    } catch (err) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_bootstrap_admin',
        error: err,
        statusOverride: 'error',
        clientIp: getRequestClientKey(req),
      });
      return res.status(500).json({
        ok: false,
        message: diag.safeMessage,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }
  });

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_register',
        error: config.message,
        statusOverride: 'not_configured',
        clientIp: getRequestClientKey(req),
      });
      return res.status(503).json({
        ok: false,
        message: config.message,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }

    const clientKey = getRequestClientKey(req);
    const rate = authRateLimiters.register.consume(clientKey);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({
        ok: false,
        message: `Too many registration attempts. Please try again in ${rate.retryAfterSeconds} seconds.`,
      });
    }

    const requestedRoleCode = String(req.body?.roleCode ?? '').trim().toLowerCase();
    if (requestedRoleCode === 'distributor' || requestedRoleCode === 'strategic_partner') {
      return res.status(400).json({
        ok: false,
        message: 'Role Distributor dan Strategic Partner tidak lagi tersedia dalam struktur operasional resmi DGOINKS.',
      });
    }

    const payload = {
      fullName: String(req.body?.fullName ?? ''),
      email: String(req.body?.email ?? '').trim().toLowerCase(),
      phoneWhatsapp: String(req.body?.phoneWhatsapp ?? '').trim(),
      password: String(req.body?.password ?? ''),
      confirmPassword: String(req.body?.confirmPassword ?? ''),
      acceptTerms: Boolean(req.body?.acceptTerms),
      acceptPrivacy:
        req.body?.acceptPrivacy !== undefined ? Boolean(req.body.acceptPrivacy) : undefined,
      referralMemberId: String(req.body?.referralMemberId ?? '').trim().toUpperCase(),
      preferredCity: String(req.body?.preferredCity ?? '').trim(),
    };

    const validation = validatePrompt3RegistrationInput(payload);
    if (!validation.valid) {
      return res.status(400).json({
        ok: false,
        message: 'Please correct the highlighted fields.',
        errors: validation.errors,
      });
    }

    try {
      const existingEmail = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, payload.email))
        .limit(1);

      if (existingEmail.length > 0) {
        return res.status(409).json({
          ok: false,
          message: 'An account with this email address is already registered.',
          errors: { email: 'Email address is already registered.' },
        });
      }

      const duplicatePhoneId = await findDuplicatePhoneUserId(db, payload.phoneWhatsapp);
      if (duplicatePhoneId) {
        return res.status(409).json({
          ok: false,
          message: 'An account with this mobile phone number is already registered.',
          errors: { phoneWhatsapp: 'Mobile phone number is already registered.' },
        });
      }

      let resolvedReferrerUserId: string | null = null;
      let resolvedReferrerMemberId: string | null = null;
      if (payload.referralMemberId) {
        const referrerRows = await db
          .select({
            id: users.id,
            memberId: users.memberId,
            accountStatus: users.accountStatus,
          })
          .from(users)
          .where(eq(users.memberId, payload.referralMemberId))
          .limit(1);

        if (referrerRows.length === 0 || referrerRows[0].accountStatus === 'suspended') {
          return res.status(400).json({
            ok: false,
            message: 'The entered Referral Member ID does not correspond to an active DGOINKS member.',
            errors: {
              referralMemberId: 'Referral Member ID was not found or is inactive.',
            },
          });
        }
        resolvedReferrerUserId = referrerRows[0].id;
        resolvedReferrerMemberId = referrerRows[0].memberId;
      }

      const passwordHash = await hashPassword(payload.password);
      const nowIso = new Date().toISOString();

      // Governance: public registration strictly assigns customer_member baseline only
      const { userId, memberId } = await runSerializedAllocation(async () => {
        return db.transaction(async (tx) => {
          const allocatedMemberId = await allocateNextMemberId(tx as any);
          if (resolvedReferrerMemberId && resolvedReferrerMemberId === allocatedMemberId) {
            throw new Error('Self-referral is not allowed.');
          }
          const newUserId = crypto.randomUUID();
          await tx.insert(users).values({
            id: newUserId,
            memberId: allocatedMemberId,
            email: payload.email,
            fullName: payload.fullName.trim(),
            phoneWhatsapp: payload.phoneWhatsapp,
            passwordHash,
            roleId: 'role_customer_member',
            referredByMemberId: resolvedReferrerMemberId,
            emailVerified: false,
            phoneVerified: false,
            acceptedTermsAt: nowIso,
            acceptedPrivacyAt: nowIso,
            accountStatus: 'active',
          });

          await tx.insert(customerProfiles).values({
            id: crypto.randomUUID(),
            userId: newUserId,
            preferredCity: payload.preferredCity || null,
          });

          await tx.insert(userProfiles).values({
            id: crypto.randomUUID(),
            userId: newUserId,
            city: payload.preferredCity || null,
          });

          await tx.insert(userRoles).values({
            id: crypto.randomUUID(),
            userId: newUserId,
            roleId: 'role_customer_member',
          });

          await tx.insert(memberVerificationTokens).values({
            id: crypto.randomUUID(),
            userId: newUserId,
            verificationToken: generateMemberVerificationToken(),
            isActive: true,
          });

          const emailCfg = isEmailDeliveryConfigured();
          const waCfg = isWhatsAppDeliveryConfigured();
          await tx.insert(accountVerifications).values([
            {
              id: crypto.randomUUID(),
              userId: newUserId,
              channel: 'email',
              targetValue: payload.email,
              status: emailCfg ? 'queued' : 'pending_provider_configuration',
              providerConfigured: emailCfg,
            },
            {
              id: crypto.randomUUID(),
              userId: newUserId,
              channel: 'whatsapp',
              targetValue: payload.phoneWhatsapp,
              status: waCfg ? 'queued' : 'pending_provider_configuration',
              providerConfigured: waCfg,
            },
          ]);

          if (resolvedReferrerUserId && resolvedReferrerMemberId) {
            await recordDirectReferralRelationshipInTx(tx, {
              referrerUserId: resolvedReferrerUserId,
              referrerMemberId: resolvedReferrerMemberId,
              referredUserId: newUserId,
              referredMemberId: allocatedMemberId,
              attributionSource: 'registration',
            });
          }

          return { userId: newUserId, memberId: allocatedMemberId };
        });
      });

      const sessionToken = await createSessionForUser(db, req, res, userId);
      await writeAuditLog(db, userId, 'user_registered', 'users', userId, {
        roleCode: 'customer_member',
        memberId,
        referredByMemberId: resolvedReferrerMemberId,
      });
      await emitAdminNotification(db, {
        category: 'registration',
        title: `New Member Registered (${memberId})`,
        message: `${payload.fullName.trim()} joined PT AINK JAYA SEJAHTERA as Registered Customer / Member (${memberId}).`,
        severity: 'info',
        targetEntity: 'users',
        targetId: userId,
        createdByUserId: userId,
      });

      await createAndQueueBusinessNotification(db, {
        recipientUserId: userId,
        category: 'transactional',
        messageGroup: 'transactional',
        notificationType: 'welcome_member',
        title: `Selamat Datang di DGOINKS (${memberId})`,
        message: `Akun member ${memberId} atas nama ${payload.fullName.trim()} telah aktif di ekosistem PT AINK JAYA SEJAHTERA.`,
        relatedEntityType: 'users',
        relatedRecordId: userId,
        emailTemplateKey: 'welcome_member',
        templateVariables: {
          memberId,
          fullName: payload.fullName.trim(),
        },
        dispatchImmediately: true,
      });

      const user = await loadAuthenticatedUserById(db, userId);
      const emailDeliveryConfigured = isEmailDeliveryConfigured();
      const whatsappDeliveryConfigured = isWhatsAppDeliveryConfigured();
      return res.status(201).json({
        ok: true,
        user,
        sessionToken,
        emailDeliveryConfigured,
        whatsappDeliveryConfigured,
        emailVerificationStatus: emailDeliveryConfigured
          ? 'verification_email_queued'
          : 'pending_provider_configuration',
        whatsappVerificationStatus: whatsappDeliveryConfigured
          ? 'verification_whatsapp_queued'
          : 'pending_provider_configuration',
        message: emailDeliveryConfigured
          ? `Akun Member ${memberId} berhasil dibuat. Email verifikasi masuk antrean pengiriman; verifikasi WhatsApp menunggu integrasi OTP.`
          : `Akun Member ${memberId} berhasil dibuat. Verifikasi email & WhatsApp belum aktif dan menunggu konfigurasi penyedia layanan.`,
      });
    } catch (err) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_register',
        error: err,
        statusOverride: 'error',
        clientIp: getRequestClientKey(req),
      });
      return res.status(500).json({
        ok: false,
        message: diag.safeMessage,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_login',
        error: config.message,
        statusOverride: 'not_configured',
        clientIp: getRequestClientKey(req),
      });
      return res.status(503).json({
        ok: false,
        message: config.message,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }

    const clientKey = getRequestClientKey(req);
    const rate = authRateLimiters.login.consume(clientKey);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({
        ok: false,
        message: `Terlalu banyak percobaan masuk. Silakan tunggu ${rate.retryAfterSeconds} detik lalu coba lagi.`,
      });
    }

    const rawIdentifier = String(req.body?.identifier ?? req.body?.email ?? '').trim();
    const rememberMe = req.body?.rememberMe !== false;
    const payload = {
      identifier: rawIdentifier,
      password: String(req.body?.password ?? ''),
    };

    const validation = validatePrompt3LoginInput(payload);
    if (!validation.valid) {
      return res.status(400).json({
        ok: false,
        message:
          'Masukkan Email, nomor WhatsApp terverifikasi, atau ID Member (mis. ID00001) beserta kata sandi.',
        errors: validation.errors,
      });
    }

    const parsedId = normalizeLoginIdentifier(payload.identifier);

    try {
      let matched:
        | {
            id: string;
            memberId: string | null;
            passwordHash: string | null;
            accountStatus: string;
            phoneVerified?: boolean;
          }
        | undefined;

      if (parsedId.type === 'phone') {
        const candidates = await db
          .select({
            id: users.id,
            memberId: users.memberId,
            phoneWhatsapp: users.phoneWhatsapp,
            phoneVerified: users.phoneVerified,
            passwordHash: users.passwordHash,
            accountStatus: users.accountStatus,
          })
          .from(users)
          .where(sql`${users.phoneWhatsapp} IS NOT NULL`);
        const phoneMatch = candidates.find(
          (row) => row.phoneWhatsapp && normalizePhoneDigits(row.phoneWhatsapp) === parsedId.value
        );
        if (phoneMatch) {
          if (!phoneMatch.phoneVerified) {
            await writeAuditLog(db, phoneMatch.id, 'login_blocked_unverified_phone', 'users', phoneMatch.id, {
              identifierType: 'phone',
            });
            return res.status(403).json({
              ok: false,
              message:
                'Nomor WhatsApp ini belum terverifikasi. Masuk menggunakan Email atau ID Member Anda.',
            });
          }
          matched = phoneMatch;
        }
      } else {
        const rows = await db
          .select({
            id: users.id,
            memberId: users.memberId,
            passwordHash: users.passwordHash,
            accountStatus: users.accountStatus,
          })
          .from(users)
          .where(
            parsedId.type === 'member_id'
              ? sql`upper(${users.memberId}) = ${parsedId.value}`
              : sql`lower(${users.email}) = ${parsedId.value}`
          )
          .limit(1);
        matched = rows[0];
      }

      const passwordValid = matched ? await verifyPassword(payload.password, matched.passwordHash) : false;

      if (!matched || !passwordValid) {
        await writeAuditLog(db, matched?.id ?? null, 'login_failed', 'users', matched?.id ?? null, {
          identifierType: parsedId.type,
        });
        await recordActivityEvent(db, {
          userId: matched?.id ?? null,
          activityType: 'login_failed',
          category: 'security',
          entityType: 'users',
          entityId: matched?.id ?? null,
          result: 'failure',
          ipAddress: clientKey,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
          metadata: { identifierType: parsedId.type },
        });
        // Check consecutive recent failures for suspicious security alert
        if (matched?.id) {
          const sinceSql = new Date(Date.now() - 15 * 60 * 1000)
            .toISOString()
            .replace('T', ' ')
            .slice(0, 19);
          const failRows = await db
            .select({ id: auditLogs.id })
            .from(auditLogs)
            .where(
              and(
                eq(auditLogs.actorUserId, matched.id),
                eq(auditLogs.action, 'login_failed'),
                sql`${auditLogs.createdAt} >= ${sinceSql}`
              )
            )
            .limit(6);
          if (failRows.length >= 3) {
            await createAndQueueBusinessNotification(db, {
              recipientUserId: matched.id,
              category: 'security',
              messageGroup: 'security',
              notificationType: 'suspicious_login_attempt',
              title: 'Peringatan Keamanan: Percobaan Masuk Gagal Berulang',
              message: `Terdeteksi ${failRows.length} percobaan masuk gagal dalam 15 menit terakhir pada akun ${matched.memberId}.`,
              relatedEntityType: 'users',
              relatedRecordId: matched.id,
              priority: 'critical',
              emailTemplateKey: 'security_alert',
              whatsappTemplateKey: 'wa_security_alert',
              templateVariables: {
                eventTitle: 'Percobaan Masuk Gagal Berulang',
                eventTime: new Date().toISOString(),
              },
              dispatchImmediately: true,
            });
            await notifyAdminsDirectInAppOnly(db, {
              category: 'security',
              notificationType: 'suspicious_login_activity',
              title: `Aktivitas Masuk Mencurigakan (${matched.memberId})`,
              message: `Terdeteksi ${failRows.length} kegagalan login berturut-turut untuk ${matched.memberId}.`,
              relatedEntityType: 'users',
              relatedRecordId: matched.id,
              priority: 'critical',
            });
          }
        }
        return res.status(401).json({
          ok: false,
          message:
            'Email, ID Member, atau kata sandi tidak sesuai. Pastikan huruf besar/kecil kata sandi benar atau gunakan menu Lupa Kata Sandi.',
        });
      }

      if (matched.accountStatus === 'suspended') {
        await writeAuditLog(db, matched.id, 'login_blocked_suspended', 'users', matched.id);
        await recordActivityEvent(db, {
          userId: matched.id,
          activityType: 'login_blocked_suspended',
          category: 'security',
          entityType: 'users',
          entityId: matched.id,
          result: 'blocked',
          ipAddress: clientKey,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        });
        return res.status(403).json({
          ok: false,
          message:
            'This account is currently suspended. Contact PT AINK JAYA SEJAHTERA administration.',
        });
      }

      // Transparently upgrade legacy scrypt password hash to Argon2id on successful login
      if (isLegacyScryptHash(matched.passwordHash)) {
        try {
          const upgradedHash = await hashPassword(payload.password);
          await db
            .update(users)
            .set({ passwordHash: upgradedHash, updatedAt: new Date().toISOString() })
            .where(eq(users.id, matched.id));
        } catch {
          // Non-fatal upgrade error
        }
      }

      const sessionToken = await createSessionForUser(db, req, res, matched.id, rememberMe);
      await writeAuditLog(db, matched.id, 'user_login', 'users', matched.id, {
        identifierType: parsedId.type,
        rememberMe,
      });

      const user = await loadAuthenticatedUserById(db, matched.id);
      return res.json({
        ok: true,
        user,
        sessionToken,
        message: 'Signed in successfully.',
      });
    } catch (err) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_login',
        error: err,
        statusOverride: 'error',
        clientIp: getRequestClientKey(req),
      });
      return res.status(500).json({
        ok: false,
        message: diag.safeMessage,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }
  });

  app.post(
    '/api/auth/logout',
    requireSameOriginForCookieMutation,
    async (req: Request, res: Response) => {
    const db = getDb();
    const cookies = parseCookies(req.headers.cookie);
    const tokensToRevoke = Array.from(
      new Set(
        [cookies[SESSION_COOKIE_NAME], extractBearerToken(req.headers.authorization)].filter(
          (v): v is string => Boolean(v)
        )
      )
    );
    const activeUser = db ? await resolveSessionUser(req).catch(() => null) : null;
    if (db && tokensToRevoke.length > 0) {
      try {
        await db.delete(userSessions).where(
          inArray(
            userSessions.tokenHash,
            tokensToRevoke.map((t) => hashSessionToken(t))
          )
        );
        if (activeUser) {
          const pushEndpoint =
            typeof req.body?.pushEndpoint === 'string' ? req.body.pushEndpoint.trim() : '';
          if (pushEndpoint) {
            const { revokeUserPushSubscriptions } = await import('./pwaPushRoutes');
            await revokeUserPushSubscriptions(db, {
              userId: activeUser.id,
              endpoint: pushEndpoint,
            });
          }
          await recordActivityEvent(db, {
            userId: activeUser.id,
            actorEmail: activeUser.email,
            actorRole: activeUser.roleCode,
            activityType: 'user_logout',
            category: 'auth',
            entityType: 'users',
            entityId: activeUser.id,
            ipAddress: getRequestClientKey(req),
            userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
          });
        }
      } catch {
        // Ignore cleanup failure
      }
    }
    res.setHeader('Set-Cookie', buildExpiredSessionCookie(isSecureRequest(req)));
    return res.json({ ok: true });
  });

  app.post(
    '/api/auth/change-password',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;

      const payload = {
        currentPassword: String(req.body?.currentPassword ?? ''),
        newPassword: String(req.body?.newPassword ?? ''),
        confirmNewPassword: String(req.body?.confirmNewPassword ?? ''),
      };

      const validation = validateChangePasswordInput(payload);
      if (!validation.valid) {
        return res.status(400).json({
          ok: false,
          message: 'Please review the password fields.',
          errors: validation.errors,
        });
      }

      try {
        const rows = await db
          .select({ passwordHash: users.passwordHash })
          .from(users)
          .where(eq(users.id, user.id))
          .limit(1);

        if (
          rows.length === 0 ||
          !(await verifyPassword(payload.currentPassword, rows[0].passwordHash))
        ) {
          return res.status(401).json({
            ok: false,
            message: 'Current password is incorrect.',
            errors: { currentPassword: 'Current password is incorrect.' },
          });
        }

        const newHash = await hashPassword(payload.newPassword);
        await db.transaction(async (tx) => {
          await tx
            .update(users)
            .set({ passwordHash: newHash, updatedAt: new Date().toISOString() })
            .where(eq(users.id, user.id));
          // Invalidate all existing sessions on password change
          await tx.delete(userSessions).where(eq(userSessions.userId, user.id));
        });

        // Issue a fresh rotated session for the active user
        const sessionToken = await createSessionForUser(db, req, res, user.id);
        await writeAuditLog(db, user.id, 'password_changed', 'users', user.id);
        await createAndQueueBusinessNotification(db, {
          recipientUserId: user.id,
          category: 'security',
          messageGroup: 'security',
          notificationType: 'password_changed',
          title: 'Kata Sandi Akun Diperbarui',
          message: 'Kata sandi akun DGOINKS Anda baru saja diubah dan seluruh sesi perangkat lain telah dihentikan.',
          relatedEntityType: 'users',
          relatedRecordId: user.id,
          priority: 'high',
          emailTemplateKey: 'security_alert',
          whatsappTemplateKey: 'wa_security_alert',
          templateVariables: {
            eventTitle: 'Perubahan Kata Sandi Akun',
            eventTime: new Date().toISOString(),
          },
          dispatchImmediately: true,
        });

        return res.json({
          ok: true,
          sessionToken,
          message: 'Password updated successfully. Previous sessions have been invalidated.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to change password.',
        });
      }
    }
  );

  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_forgot_password',
        error: config.message,
        statusOverride: 'not_configured',
        clientIp: getRequestClientKey(req),
      });
      return res.status(503).json({
        ok: false,
        message: config.message,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }

    const clientKey = getRequestClientKey(req);
    const rate = authRateLimiters.passwordReset.consume(clientKey);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({
        ok: false,
        message: `Too many password reset requests. Please try again in ${rate.retryAfterSeconds} seconds.`,
      });
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return res.status(400).json({
        ok: false,
        message: 'Please enter a valid email address.',
      });
    }

    const emailDeliveryConfigured = isEmailDeliveryConfigured();

    try {
      const userRows = await db
        .select({ id: users.id, accountStatus: users.accountStatus })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (userRows.length > 0 && userRows[0].accountStatus !== 'suspended' && emailDeliveryConfigured) {
        const rawResetToken = generatePasswordResetToken();
        const tokenHash = hashTokenDigest(rawResetToken);
        const expiresAt = new Date(
          Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000
        ).toISOString();

        await db.insert(passwordResetTokens).values({
          id: crypto.randomUUID(),
          userId: userRows[0].id,
          tokenHash,
          expiresAt,
        });

        await writeAuditLog(db, userRows[0].id, 'password_reset_requested', 'users', userRows[0].id);
        await createAndQueueBusinessNotification(db, {
          recipientUserId: userRows[0].id,
          category: 'security',
          messageGroup: 'security',
          notificationType: 'password_reset_requested',
          title: 'Permintaan Reset Kata Sandi',
          message: `Permintaan reset kata sandi telah diajukan. Gunakan token satu kali pakai sebelum ${PASSWORD_RESET_TTL_MINUTES} menit.`,
          relatedEntityType: 'users',
          relatedRecordId: userRows[0].id,
          priority: 'high',
          emailTemplateKey: 'password_reset',
          templateVariables: {
            resetUrl: `${process.env.APP_URL || ''}/#login?resetToken=${encodeURIComponent(rawResetToken)}`,
            expiresMinutes: PASSWORD_RESET_TTL_MINUTES,
          },
          dispatchImmediately: true,
        });
      }

      return res.json({
        ok: true,
        emailDeliveryConfigured,
        message: emailDeliveryConfigured
          ? 'If an active account matches that email, a single-use password reset link has been queued.'
          : 'Outbound email transport (SMTP / Resend) is not configured in this environment, so no reset email was sent. Contact PT AINK JAYA SEJAHTERA administration or configure email delivery.',
      });
    } catch (err) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_forgot_password',
        error: err,
        statusOverride: 'error',
        clientIp: getRequestClientKey(req),
      });
      return res.status(500).json({
        ok: false,
        message: diag.safeMessage,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }
  });

  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_reset_password',
        error: config.message,
        statusOverride: 'not_configured',
        clientIp: getRequestClientKey(req),
      });
      return res.status(503).json({
        ok: false,
        message: config.message,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }

    const payload = {
      token: String(req.body?.token ?? '').trim(),
      newPassword: String(req.body?.newPassword ?? ''),
      confirmNewPassword: String(req.body?.confirmNewPassword ?? ''),
    };

    const validation = validateResetPasswordInput(payload);
    if (!validation.valid) {
      return res.status(400).json({
        ok: false,
        message: 'Please provide a valid reset token and strong password.',
        errors: validation.errors,
      });
    }

    try {
      const tokenHash = hashTokenDigest(payload.token);
      const tokenRows = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, tokenHash))
        .limit(1);

      if (tokenRows.length === 0) {
        return res.status(400).json({ ok: false, message: 'Invalid or unknown reset token.' });
      }

      const tokenRecord = tokenRows[0];
      const nowIso = new Date().toISOString();
      if (tokenRecord.usedAt) {
        return res.status(400).json({ ok: false, message: 'Reset token has already been used.' });
      }
      if (tokenRecord.expiresAt <= nowIso) {
        return res.status(400).json({ ok: false, message: 'Reset token has expired.' });
      }

      const newHash = await hashPassword(payload.newPassword);
      const consumed = await db.transaction(async (tx) => {
        const updatedTokenRows = await tx
          .update(passwordResetTokens)
          .set({ usedAt: nowIso })
          .where(
            and(
              eq(passwordResetTokens.id, tokenRecord.id),
              sql`${passwordResetTokens.usedAt} IS NULL`
            )
          )
          .returning({ id: passwordResetTokens.id });

        if (updatedTokenRows.length === 0) {
          return false;
        }

        await tx
          .update(users)
          .set({ passwordHash: newHash, updatedAt: nowIso })
          .where(eq(users.id, tokenRecord.userId));
        await tx.delete(userSessions).where(eq(userSessions.userId, tokenRecord.userId));
        return true;
      });

      if (!consumed) {
        return res.status(400).json({ ok: false, message: 'Reset token has already been used.' });
      }

      await writeAuditLog(db, tokenRecord.userId, 'password_reset_completed', 'users', tokenRecord.userId);
      await createAndQueueBusinessNotification(db, {
        recipientUserId: tokenRecord.userId,
        category: 'security',
        messageGroup: 'security',
        notificationType: 'password_reset_completed',
        title: 'Reset Kata Sandi Selesai',
        message: 'Kata sandi akun DGOINKS Anda berhasil direset dan seluruh sesi lama telah dicabut.',
        relatedEntityType: 'users',
        relatedRecordId: tokenRecord.userId,
        priority: 'high',
        emailTemplateKey: 'security_alert',
        whatsappTemplateKey: 'wa_security_alert',
        templateVariables: {
          eventTitle: 'Reset Kata Sandi Selesai',
          eventTime: nowIso,
        },
        dispatchImmediately: true,
      });
      return res.json({
        ok: true,
        message: 'Your password has been reset and previous sessions invalidated. Please sign in.',
      });
    } catch (err) {
      const diag = await recordTursoConnectionDiagnostic({
        source: 'auth_reset_password',
        error: err,
        statusOverride: 'error',
        clientIp: getRequestClientKey(req),
      });
      return res.status(500).json({
        ok: false,
        message: diag.safeMessage,
        diagnosticCategory: diag.category,
        errorCode: diag.errorCode,
        guidanceId: diag.guidanceId,
        guidanceEn: diag.guidanceEn,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Authenticated Member & Partner Portal Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/portal/overview', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    try {
      const [userAddresses, myApplications] = await Promise.all([
        db
          .select()
          .from(addresses)
          .where(eq(addresses.userId, user.id))
          .orderBy(desc(addresses.isDefault), desc(addresses.createdAt)),
        db
          .select()
          .from(partnerApplications)
          .where(
            or(
              eq(partnerApplications.userId, user.id),
              eq(partnerApplications.email, user.email.toLowerCase())
            )
          )
          .orderBy(desc(partnerApplications.createdAt)),
      ]);

      let enrichedApps: unknown[] = myApplications;
      if (myApplications.length > 0) {
        const appIds = myApplications.map((a) => a.id);
        const historyRows = await db
          .select()
          .from(partnerApprovalHistory)
          .where(inArray(partnerApprovalHistory.applicationId, appIds))
          .orderBy(asc(partnerApprovalHistory.createdAt));

        const historyByApp = new Map<string, typeof historyRows>();
        for (const h of historyRows) {
          const list = historyByApp.get(h.applicationId) ?? [];
          list.push(h);
          historyByApp.set(h.applicationId, list);
        }
        enrichedApps = myApplications.map((appItem) => ({
          ...appItem,
          history: historyByApp.get(appItem.id) ?? [],
        }));
      }

      let partnerInventory: unknown[] = [];
      if (user.partnerProfile) {
        partnerInventory = await db
          .select({
            id: inventoryStocks.id,
            productId: inventoryStocks.productId,
            productName: products.name,
            partnerProfileId: inventoryStocks.partnerProfileId,
            locationLabel: inventoryStocks.locationLabel,
            quantityAvailable: inventoryStocks.quantityAvailable,
            quantityReserved: inventoryStocks.quantityReserved,
            updatedAt: inventoryStocks.updatedAt,
          })
          .from(inventoryStocks)
          .innerJoin(products, eq(inventoryStocks.productId, products.id))
          .where(eq(inventoryStocks.partnerProfileId, user.partnerProfile.id))
          .orderBy(asc(products.name));
      }

      let adminSummary = null;
      if (isAdminRole(user.roleCode)) {
        const [
          prodCount,
          catCount,
          pendingAppCount,
          approvedPartnerCount,
          faqCount,
          inquiryCount,
          activeOrderCount,
        ] = await Promise.all([
          db.select({ total: sql<number>`COUNT(*)` }).from(products),
          db.select({ total: sql<number>`COUNT(*)` }).from(productCategories),
          db
            .select({ total: sql<number>`COUNT(*)` })
            .from(partnerApplications)
            .where(inArray(partnerApplications.reviewStatus, ['pending_review', 'under_review'])),
          db
            .select({ total: sql<number>`COUNT(*)` })
            .from(partnerProfiles)
            .where(eq(partnerProfiles.verificationStatus, 'approved')),
          db.select({ total: sql<number>`COUNT(*)` }).from(faqs),
          db
            .select({ total: sql<number>`COUNT(*)` })
            .from(contactInquiries)
            .where(eq(contactInquiries.status, 'new')),
          db
            .select({ total: sql<number>`COUNT(*)` })
            .from(orders)
            .where(
              inArray(orders.orderStatus, [
                'pending',
                'awaiting_payment',
                'confirmed',
                'processing',
                'shipped',
              ])
            ),
        ]);

        adminSummary = {
          totalProducts: Number(prodCount[0]?.total ?? 0),
          totalCategories: Number(catCount[0]?.total ?? 0),
          pendingApplications: Number(pendingAppCount[0]?.total ?? 0),
          approvedPartners: Number(approvedPartnerCount[0]?.total ?? 0),
          totalFaqs: Number(faqCount[0]?.total ?? 0),
          openInquiries: Number(inquiryCount[0]?.total ?? 0),
          activeOrders: Number(activeOrderCount[0]?.total ?? 0),
        };
      }

      return res.json({
        user,
        addresses: userAddresses,
        myApplications: enrichedApps,
        partnerInventory,
        adminSummary,
      });
    } catch (err) {
      return res.status(500).json({
        message: err instanceof Error ? err.message : 'Unable to load portal overview.',
      });
    }
  });

  app.patch(
    '/api/portal/profile',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;

      if (
        req.body?.memberId !== undefined ||
        req.body?.roleCode !== undefined ||
        req.body?.roleId !== undefined ||
        req.body?.accountStatus !== undefined ||
        req.body?.referredByMemberId !== undefined ||
        req.body?.emailVerified !== undefined ||
        req.body?.phoneVerified !== undefined
      ) {
        return res.status(403).json({
          ok: false,
          message: 'Protected identity, verification, referral, or role fields cannot be modified directly.',
        });
      }

      const fullName =
        req.body?.fullName === undefined ? user.fullName : String(req.body.fullName ?? '').trim();
      const emailProvided = req.body?.email !== undefined;
      const nextEmail = emailProvided
        ? String(req.body.email ?? '').trim().toLowerCase()
        : user.email.toLowerCase();
      const phoneWhatsapp =
        req.body?.phoneWhatsapp === undefined
          ? user.phoneWhatsapp ?? ''
          : String(req.body.phoneWhatsapp ?? '').trim();
      const streetAddress =
        req.body?.streetAddress !== undefined
          ? String(req.body.streetAddress ?? '').trim()
          : undefined;
      const district =
        req.body?.district !== undefined ? String(req.body.district ?? '').trim() : undefined;
      const cityInput =
        req.body?.city !== undefined
          ? String(req.body.city ?? '').trim()
          : String(req.body?.preferredCity ?? '').trim();
      const province =
        req.body?.province !== undefined ? String(req.body.province ?? '').trim() : undefined;
      const postalCode =
        req.body?.postalCode !== undefined ? String(req.body.postalCode ?? '').trim() : undefined;
      const preferredCity = cityInput;
      const notes = String(req.body?.notes ?? '').trim();
      const profilePhotoUrl =
        req.body?.profilePhotoUrl !== undefined
          ? String(req.body.profilePhotoUrl ?? '').trim() || null
          : undefined;

      if (fullName.length < 2) {
        return res
          .status(400)
          .json({ ok: false, message: 'Full name must be at least 2 characters.' });
      }

      if (emailProvided && !isValidEmail(nextEmail)) {
        return res.status(400).json({
          ok: false,
          message: 'Format alamat email tidak valid.',
        });
      }

      if (profilePhotoUrl && !/^(https?:\/\/|\/)/i.test(profilePhotoUrl)) {
        return res.status(400).json({
          ok: false,
          message: 'Profile photo URL must start with https://, http://, or /.',
        });
      }

      const emailChanged = emailProvided && nextEmail !== user.email.toLowerCase();
      if (emailChanged) {
        const dupEmail = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, nextEmail))
          .limit(1);
        if (dupEmail.length > 0 && dupEmail[0].id !== user.id) {
          return res.status(409).json({
            ok: false,
            message: 'Alamat email ini sudah digunakan oleh akun Member lain.',
          });
        }
      }

      if (phoneWhatsapp) {
        const digits = normalizePhoneDigits(phoneWhatsapp);
        if (digits.length < 9 || digits.length > 16) {
          return res.status(400).json({
            ok: false,
            message: 'Please provide a valid mobile / WhatsApp number (9–15 digits).',
          });
        }
        const conflictUserId = await findDuplicatePhoneUserId(db, phoneWhatsapp, user.id);
        if (conflictUserId) {
          return res.status(409).json({
            ok: false,
            message: 'Another member account is already using this mobile phone number.',
          });
        }
      }

      const phoneChanged =
        normalizePhoneDigits(phoneWhatsapp) !== normalizePhoneDigits(user.phoneWhatsapp ?? '');

      try {
        const nowIso = new Date().toISOString();
        const userUpdates: Record<string, unknown> = {
          fullName,
          phoneWhatsapp: phoneWhatsapp || null,
          updatedAt: nowIso,
        };
        if (emailChanged) {
          userUpdates.email = nextEmail;
          userUpdates.emailVerified = false;
        }
        if (phoneChanged) {
          userUpdates.phoneVerified = false;
        }
        if (profilePhotoUrl !== undefined) {
          userUpdates.profilePhotoUrl = profilePhotoUrl;
        }

        await db.transaction(async (tx) => {
          await tx.update(users).set(userUpdates).where(eq(users.id, user.id));

          if (emailChanged) {
            const emailCfg = isEmailDeliveryConfigured();
            await tx.insert(accountVerifications).values({
              id: crypto.randomUUID(),
              userId: user.id,
              channel: 'email',
              targetValue: nextEmail,
              status: emailCfg ? 'queued' : 'pending_provider_configuration',
              providerConfigured: emailCfg,
            });
          }

          if (phoneChanged && phoneWhatsapp) {
            const waCfg = isWhatsAppDeliveryConfigured();
            await tx.insert(accountVerifications).values({
              id: crypto.randomUUID(),
              userId: user.id,
              channel: 'whatsapp',
              targetValue: phoneWhatsapp,
              status: waCfg ? 'queued' : 'pending_provider_configuration',
              providerConfigured: waCfg,
            });
          }

          const existingCust = await tx
            .select({ id: customerProfiles.id })
            .from(customerProfiles)
            .where(eq(customerProfiles.userId, user.id))
            .limit(1);

          if (existingCust.length > 0) {
            await tx
              .update(customerProfiles)
              .set({
                preferredCity: preferredCity || null,
                notes: notes || null,
                updatedAt: nowIso,
              })
              .where(eq(customerProfiles.userId, user.id));
          } else {
            await tx.insert(customerProfiles).values({
              id: crypto.randomUUID(),
              userId: user.id,
              preferredCity: preferredCity || null,
              notes: notes || null,
            });
          }

          const existingProf = await tx
            .select()
            .from(userProfiles)
            .where(eq(userProfiles.userId, user.id))
            .limit(1);

          if (existingProf.length > 0) {
            await tx
              .update(userProfiles)
              .set({
                streetAddress:
                  streetAddress !== undefined
                    ? streetAddress || null
                    : existingProf[0].streetAddress,
                district:
                  district !== undefined ? district || null : existingProf[0].district,
                city: cityInput || null,
                province:
                  province !== undefined ? province || null : existingProf[0].province,
                postalCode:
                  postalCode !== undefined ? postalCode || null : existingProf[0].postalCode,
                bio: notes || null,
                avatarUrl:
                  profilePhotoUrl !== undefined ? profilePhotoUrl : existingProf[0].avatarUrl,
                updatedAt: nowIso,
              })
              .where(eq(userProfiles.userId, user.id));
          } else {
            await tx.insert(userProfiles).values({
              id: crypto.randomUUID(),
              userId: user.id,
              streetAddress: streetAddress || null,
              district: district || null,
              city: cityInput || null,
              province: province || null,
              postalCode: postalCode || null,
              bio: notes || null,
              avatarUrl: profilePhotoUrl ?? null,
            });
          }
        });

        await writeAuditLog(
          db,
          user.id,
          emailChanged || phoneChanged
            ? 'member_profile_reverification_triggered'
            : 'member_profile_updated',
          'users',
          user.id,
          {
            emailChanged,
            phoneChanged,
          }
        );

        const updatedUser = await loadAuthenticatedUserById(db, user.id);
        return res.json({
          ok: true,
          user: updatedUser,
          reverificationRequired: {
            email: emailChanged,
            whatsapp: phoneChanged,
          },
          message: emailChanged || phoneChanged
            ? 'Profil disimpan. Perubahan email/WhatsApp memerlukan verifikasi ulang.'
            : 'Profil Member berhasil disimpan ke database.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Failed to update profile.',
        });
      }
    }
  );

  app.post('/api/portal/addresses', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    const payload = {
      label: String(req.body?.label ?? ''),
      recipientName: String(req.body?.recipientName ?? ''),
      phoneWhatsapp: String(req.body?.phoneWhatsapp ?? ''),
      streetLine: String(req.body?.streetLine ?? ''),
      district: String(req.body?.district ?? ''),
      city: String(req.body?.city ?? ''),
      province: String(req.body?.province ?? ''),
      postalCode: String(req.body?.postalCode ?? ''),
    };

    const validation = validateAddressInput(payload);
    if (!validation.valid) {
      return res.status(400).json({
        ok: false,
        message: 'Please complete all required address fields.',
        errors: validation.errors,
      });
    }

    try {
      const existing = await db
        .select({ id: addresses.id })
        .from(addresses)
        .where(eq(addresses.userId, user.id));

      const id = crypto.randomUUID();
      await db.insert(addresses).values({
        id,
        userId: user.id,
        label: payload.label.trim(),
        recipientName: payload.recipientName.trim(),
        phoneWhatsapp: payload.phoneWhatsapp.trim(),
        streetLine: payload.streetLine.trim(),
        district: payload.district.trim() || null,
        city: payload.city.trim(),
        province: payload.province.trim(),
        postalCode: payload.postalCode.trim() || null,
        isDefault: existing.length === 0,
      });

      return res.status(201).json({ ok: true, id, message: 'Address saved.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to save address.',
      });
    }
  });

  app.patch(
    '/api/portal/addresses/:id/default',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const addressId = String(req.params.id ?? '');

      try {
        await db.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id));
        await db
          .update(addresses)
          .set({ isDefault: true })
          .where(and(eq(addresses.id, addressId), eq(addresses.userId, user.id)));

        return res.json({ ok: true });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update default address.',
        });
      }
    }
  );

  app.delete('/api/portal/addresses/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const addressId = String(req.params.id ?? '');

    try {
      await db
        .update(orders)
        .set({ shippingAddressId: null })
        .where(and(eq(orders.shippingAddressId, addressId), eq(orders.buyerUserId, user.id)));

      await db
        .delete(addresses)
        .where(and(eq(addresses.id, addressId), eq(addresses.userId, user.id)));
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to delete address.',
      });
    }
  });

  app.patch(
    '/api/portal/partner-directory',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;

      if (!user.partnerProfile || user.partnerProfile.verificationStatus !== 'approved') {
        return res.status(403).json({
          ok: false,
          message: 'Only verified & approved partners can manage their public directory listing.',
        });
      }

      const isPublicListed = Boolean(req.body?.isPublicListed);
      const publicAddress = String(req.body?.publicAddress ?? '').trim() || null;
      const publicContact = String(req.body?.publicContact ?? '').trim() || null;
      const operatingHours = String(req.body?.operatingHours ?? '').trim() || null;
      const latRaw = String(req.body?.latitude ?? '').trim();
      const lngRaw = String(req.body?.longitude ?? '').trim();

      if (latRaw && !Number.isFinite(Number(latRaw))) {
        return res
          .status(400)
          .json({ ok: false, message: 'Latitude must be a valid decimal coordinate.' });
      }
      if (lngRaw && !Number.isFinite(Number(lngRaw))) {
        return res
          .status(400)
          .json({ ok: false, message: 'Longitude must be a valid decimal coordinate.' });
      }

      try {
        await db
          .update(partnerProfiles)
          .set({
            isPublicListed,
            publicAddress,
            publicContact,
            operatingHours,
            latitude: latRaw || null,
            longitude: lngRaw || null,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(partnerProfiles.id, user.partnerProfile.id));

        await writeAuditLog(
          db,
          user.id,
          'partner_directory_updated',
          'partner_profiles',
          user.partnerProfile.id,
          { isPublicListed }
        );

        const updatedUser = await loadAuthenticatedUserById(db, user.id);
        return res.json({
          ok: true,
          user: updatedUser,
          message: isPublicListed
            ? 'Public Hub & Partner directory listing updated.'
            : 'Partner listing set to private (hidden from public locator).',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update directory settings.',
        });
      }
    }
  );

  app.put('/api/portal/inventory', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    if (!user.partnerProfile || user.partnerProfile.verificationStatus !== 'approved') {
      return res.status(403).json({
        ok: false,
        message: 'Only verified partners may record partner location stock.',
      });
    }

    const productId = String(req.body?.productId ?? '').trim();
    const quantityAvailable = Math.max(0, Math.floor(Number(req.body?.quantityAvailable ?? 0)));
    if (!productId || !Number.isFinite(quantityAvailable)) {
      return res
        .status(400)
        .json({ ok: false, message: 'Valid productId and non-negative quantity required.' });
    }

    const locationLabel = `${user.partnerProfile.businessName} (${user.partnerProfile.partnerCode})`;

    try {
      const existing = await db
        .select({ id: inventoryStocks.id })
        .from(inventoryStocks)
        .where(
          and(
            eq(inventoryStocks.productId, productId),
            eq(inventoryStocks.locationLabel, locationLabel)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        await db
          .update(inventoryStocks)
          .set({
            quantityAvailable,
            partnerProfileId: user.partnerProfile.id,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(inventoryStocks.id, existing[0].id));
      } else {
        await db.insert(inventoryStocks).values({
          id: crypto.randomUUID(),
          productId,
          partnerProfileId: user.partnerProfile.id,
          locationLabel,
          quantityAvailable,
          quantityReserved: 0,
        });
      }

      return res.json({ ok: true, message: 'Partner inventory updated in Turso.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to update partner stock.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Admin & Super Admin Governance Routes
  // ---------------------------------------------------------------------------
  app.get('/api/admin/applications', requireAdmin, async (_req: Request, res: Response) => {
    const db = getDb()!;
    try {
      const items = await db
        .select()
        .from(partnerApplications)
        .orderBy(desc(partnerApplications.createdAt));

      if (items.length === 0) {
        return res.json({ items: [] });
      }

      const appIds = items.map((a) => a.id);
      const historyRows = await db
        .select()
        .from(partnerApprovalHistory)
        .where(inArray(partnerApprovalHistory.applicationId, appIds))
        .orderBy(asc(partnerApprovalHistory.createdAt));

      const historyByApp = new Map<string, typeof historyRows>();
      for (const h of historyRows) {
        const list = historyByApp.get(h.applicationId) ?? [];
        list.push(h);
        historyByApp.set(h.applicationId, list);
      }

      return res.json({
        items: items.map((item) => ({
          ...item,
          history: historyByApp.get(item.id) ?? [],
        })),
      });
    } catch (err) {
      return res.status(500).json({ message: err instanceof Error ? err.message : 'Load failed.' });
    }
  });

  app.patch(
    '/api/admin/applications/:id',
    requireSameOriginForCookieMutation,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const appId = String(req.params.id ?? '');
      const reviewStatus = String(req.body?.reviewStatus ?? '');
      const reviewNotes = String(req.body?.reviewNotes ?? '').trim() || null;

      if (
        ![
          'application_submitted',
          'pending_review',
          'under_review',
          'revision_required',
          'approved',
          'rejected',
          'suspended',
          'terminated',
        ].includes(reviewStatus)
      ) {
        return res.status(400).json({ ok: false, message: 'Invalid reviewStatus value.' });
      }

      if (
        (reviewStatus === 'rejected' ||
          reviewStatus === 'revision_required' ||
          reviewStatus === 'suspended' ||
          reviewStatus === 'terminated') &&
        !reviewNotes
      ) {
        return res.status(400).json({
          ok: false,
          message:
            reviewStatus === 'revision_required'
              ? 'Please include clear revision notes when requesting application revisions.'
              : 'Please include a clear decision reason when rejecting, suspending, or terminating a partner.',
        });
      }

      try {
        const appRows = await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.id, appId))
          .limit(1);
        if (appRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Application not found.' });
        }
        const application = appRows[0];

        // Non-self approval/rejection governance rule
        if (
          (reviewStatus === 'approved' || reviewStatus === 'rejected') &&
          !canApproveOwnApplication(
            actor.id,
            actor.email,
            application.userId,
            application.email
          )
        ) {
          return res.status(403).json({
            ok: false,
            message: 'Administrators cannot approve or reject their own partner application.',
          });
        }

        // Strict Payment Verification Gate for Paid Reseller Packages
        let linkedPkgOrder: typeof resellerPackageOrders.$inferSelect | null = null;
        let linkedValidityDays: number | null = null;
        if (application.packageOrderId) {
          const ordRows = await db
            .select()
            .from(resellerPackageOrders)
            .where(eq(resellerPackageOrders.id, application.packageOrderId))
            .limit(1);
          linkedPkgOrder = ordRows[0] ?? null;

          if (linkedPkgOrder && reviewStatus === 'approved') {
            if (linkedPkgOrder.totalAmountSnapshot > 0 && linkedPkgOrder.paymentStatus !== 'PAID') {
              return res.status(400).json({
                ok: false,
                message: `Pembayaran paket "${linkedPkgOrder.packageNameSnapshot}" (${linkedPkgOrder.orderNumber}) masih berstatus ${linkedPkgOrder.paymentStatus}. Verifikasi pembayaran ke PAID terlebih dahulu sebelum menyetujui pengajuan reseller.`,
              });
            }
            const pkgRows = await db
              .select({ validityDays: resellerPackages.validityDays })
              .from(resellerPackages)
              .where(eq(resellerPackages.id, linkedPkgOrder.packageId))
              .limit(1);
            linkedValidityDays = pkgRows[0]?.validityDays ?? null;
          }
        }

        // Strict Payment Verification Gate when partner_payments row is attached
        const regPayRows = await db
          .select()
          .from(partnerPayments)
          .where(eq(partnerPayments.applicationId, appId))
          .orderBy(desc(partnerPayments.createdAt))
          .limit(1);
        if (
          reviewStatus === 'approved' &&
          regPayRows.length > 0 &&
          regPayRows[0].paymentStatus !== 'PAID'
        ) {
          return res.status(400).json({
            ok: false,
            message: `Pembayaran biaya pendaftaran Affiliate Reseller (${regPayRows[0].paymentNumber}) masih berstatus ${regPayRows[0].paymentStatus}. Verifikasi ke PAID terlebih dahulu.`,
          });
        }

        const nowIso = new Date().toISOString();
        let provisionedUserAccount = false;

        await db.transaction(async (tx) => {
          const unifiedAppStatus =
            reviewStatus === 'suspended' || reviewStatus === 'terminated'
              ? application.applicationStatus
              : normalizeLegacyReviewToUnified(reviewStatus);
          const unifiedActStatus =
            reviewStatus === 'approved'
              ? 'ACTIVE'
              : reviewStatus === 'suspended'
                ? 'SUSPENDED'
                : reviewStatus === 'terminated'
                  ? 'REVOKED'
                  : application.activationStatus;

          const appUpdates: Record<string, unknown> = {
            reviewStatus,
            applicationStatus: unifiedAppStatus,
            activationStatus: unifiedActStatus,
            reviewNotes,
            reviewedByUserId: actor.id,
            reviewedAt: nowIso,
            statusReason: reviewNotes,
          };
          if (reviewStatus === 'approved') {
            appUpdates.approvedAt = application.approvedAt ?? nowIso;
            appUpdates.activatedAt = application.activatedAt ?? nowIso;
          }
          if (reviewStatus === 'suspended') appUpdates.suspendedAt = nowIso;
          if (reviewStatus === 'terminated') appUpdates.terminatedAt = nowIso;

          await tx.update(partnerApplications).set(appUpdates).where(eq(partnerApplications.id, appId));

          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: appId,
            fromStatus: application.reviewStatus,
            toStatus: reviewStatus,
            decisionReason: reviewNotes,
            actorUserId: actor.id,
            actorEmail: actor.email,
          });

          if (reviewStatus === 'suspended' || reviewStatus === 'terminated') {
            const targetUid = application.userId;
            if (targetUid) {
              await tx
                .update(partnerProfiles)
                .set({ verificationStatus: reviewStatus, updatedAt: nowIso })
                .where(eq(partnerProfiles.userId, targetUid));

              if (reviewStatus === 'terminated') {
                const uRows = await tx
                  .select({ id: users.id, roleCode: roles.code })
                  .from(users)
                  .innerJoin(roles, eq(users.roleId, roles.id))
                  .where(eq(users.id, targetUid))
                  .limit(1);
                if (uRows.length > 0 && !isAdminRole(uRows[0].roleCode)) {
                  await tx
                    .update(users)
                    .set({ roleId: 'role_customer_member', updatedAt: nowIso })
                    .where(eq(users.id, targetUid));
                }
              }
            }
          }

          if (reviewStatus === 'approved') {
            const tierCode = application.partnershipTier as PartnershipTierCode;
            const matchedUsers = application.userId
              ? await tx
                  .select({ id: users.id, roleCode: roles.code })
                  .from(users)
                  .innerJoin(roles, eq(users.roleId, roles.id))
                  .where(eq(users.id, application.userId))
                  .limit(1)
              : await tx
                  .select({ id: users.id, roleCode: roles.code })
                  .from(users)
                  .innerJoin(roles, eq(users.roleId, roles.id))
                  .where(eq(users.email, application.email.toLowerCase()))
                  .limit(1);

            if (matchedUsers.length > 0) {
              const targetUser = matchedUsers[0];
              provisionedUserAccount = true;

              const targetUserDetail = await tx
                .select({ memberId: users.memberId })
                .from(users)
                .where(eq(users.id, targetUser.id))
                .limit(1);

              const tierMembership = await ensurePartnerTierMembership(tx, {
                userId: targetUser.id,
                organizationId: application.organizationId ?? null,
                applicationId: appId,
                tier: tierCode,
                businessName: application.companyOrStoreName,
                cityProvince: application.cityProvince,
                activationStatus: 'ACTIVE',
                actorUserId: actor.id,
                nowIso,
              });

              await tx
                .update(partnerApplications)
                .set({ partnerTierMembershipId: tierMembership.id })
                .where(eq(partnerApplications.id, appId));

              if (PARTNERSHIP_TIERS.some((t) => t.code === tierCode)) {
                await syncUserRoleGrant(tx, {
                  userId: targetUser.id,
                  roleCode: tierCode,
                  actorUserId: actor.id,
                  nowIso,
                });
              }

              if (tierCode === 'reseller') {
                await ensureAffiliateProfileAndDefaultLink(tx, {
                  userId: targetUser.id,
                  memberId: targetUserDetail[0]?.memberId || 'MEMBER',
                  partnerTierMembershipId: tierMembership.id,
                  businessName: application.companyOrStoreName,
                  activationStatus: 'ACTIVE',
                  nowIso,
                });
              }

              if (tierCode === 'supplier') {
                await ensureSupplierRecordFromApplication(tx, {
                  application,
                  userId: targetUser.id,
                  organizationId: application.organizationId ?? null,
                  actorUserId: actor.id,
                  nowIso,
                  verificationStatus: 'approved',
                  status: 'active',
                });
              }

              const existingPartner = await tx
                .select({
                  id: partnerProfiles.id,
                  partnerCode: partnerProfiles.partnerCode,
                  publicAddress: partnerProfiles.publicAddress,
                })
                .from(partnerProfiles)
                .where(eq(partnerProfiles.userId, targetUser.id))
                .limit(1);

              const computedExpiresAt =
                linkedValidityDays && linkedValidityDays > 0
                  ? new Date(Date.now() + linkedValidityDays * 24 * 60 * 60 * 1000).toISOString()
                  : null;

              let provisionedPartnerId: string;
              let provisionedPartnerCode: string;
              let provisionedPublicAddress: string | null = null;

              if (existingPartner.length > 0) {
                provisionedPartnerId = existingPartner[0].id;
                provisionedPartnerCode = existingPartner[0].partnerCode;
                provisionedPublicAddress = existingPartner[0].publicAddress;
                await tx
                  .update(partnerProfiles)
                  .set({
                    partnerTier: tierCode,
                    businessName: application.companyOrStoreName,
                    contactPerson: application.applicantName,
                    phoneWhatsapp: application.phoneWhatsapp,
                    cityProvince: application.cityProvince,
                    verificationStatus: 'approved',
                    approvedByUserId: actor.id,
                    approvedAt: nowIso,
                    ...(linkedPkgOrder
                      ? {
                          activePackageId: linkedPkgOrder.packageId,
                          activePackageOrderId: linkedPkgOrder.id,
                          packageNameSnapshot: linkedPkgOrder.packageNameSnapshot,
                          packageExpiresAt: computedExpiresAt,
                        }
                      : {}),
                    updatedAt: nowIso,
                  })
                  .where(eq(partnerProfiles.id, existingPartner[0].id));
              } else {
                provisionedPartnerId = crypto.randomUUID();
                provisionedPartnerCode = generatePartnerCode(tierCode);
                await tx.insert(partnerProfiles).values({
                  id: provisionedPartnerId,
                  userId: targetUser.id,
                  partnerCode: provisionedPartnerCode,
                  partnerTier: tierCode,
                  businessName: application.companyOrStoreName,
                  contactPerson: application.applicantName,
                  phoneWhatsapp: application.phoneWhatsapp,
                  cityProvince: application.cityProvince,
                  verificationStatus: 'approved',
                  isPublicListed: false,
                  approvedByUserId: actor.id,
                  approvedAt: nowIso,
                  activePackageId: linkedPkgOrder?.packageId ?? null,
                  activePackageOrderId: linkedPkgOrder?.id ?? null,
                  packageNameSnapshot: linkedPkgOrder?.packageNameSnapshot ?? null,
                  packageExpiresAt: computedExpiresAt,
                });
              }

              // Zero-stock Affiliate Reseller model: do NOT create any physical reseller warehouse.

              if (tierCode === 'dgoinks_hub') {
                let detailsObj: Record<string, unknown> = {};
                try {
                  detailsObj = application.businessDetailsJson
                    ? (JSON.parse(application.businessDetailsJson) as Record<string, unknown>)
                    : {};
                } catch {
                  detailsObj = {};
                }
                const streetAddress =
                  typeof detailsObj.streetAddress === 'string' && detailsObj.streetAddress.trim()
                    ? detailsObj.streetAddress.trim()
                    : provisionedPublicAddress || application.cityProvince;
                const operationalPhone =
                  typeof detailsObj.operationalPhone === 'string' && detailsObj.operationalPhone.trim()
                    ? detailsObj.operationalPhone.trim()
                    : application.phoneWhatsapp;
                const serviceArea =
                  typeof detailsObj.serviceArea === 'string' && detailsObj.serviceArea.trim()
                    ? detailsObj.serviceArea.trim()
                    : `${application.district || ''}, ${application.cityProvince}`.replace(/^,\s*/, '');
                const operatingSchedule =
                  typeof detailsObj.operatingSchedule === 'string'
                    ? detailsObj.operatingSchedule.trim()
                    : null;
                const storageCap =
                  typeof detailsObj.storageCapacityDesc === 'string'
                    ? detailsObj.storageCapacityDesc.trim()
                    : null;

                await tx
                  .update(partnerProfiles)
                  .set({
                    publicAddress: streetAddress,
                    publicContact: operationalPhone,
                    operatingHours: operatingSchedule,
                    updatedAt: nowIso,
                  })
                  .where(eq(partnerProfiles.id, provisionedPartnerId));

                await ensureHubWarehouse(tx, {
                  id: provisionedPartnerId,
                  partnerCode: provisionedPartnerCode,
                  businessName: application.companyOrStoreName,
                  contactPerson: application.applicantName,
                  phoneWhatsapp: operationalPhone,
                  cityProvince: application.cityProvince,
                  publicAddress: streetAddress,
                });

                const existingHubProfile = await tx
                  .select({ id: hubProfiles.id })
                  .from(hubProfiles)
                  .where(eq(hubProfiles.partnerProfileId, provisionedPartnerId))
                  .limit(1);

                if (existingHubProfile.length === 0) {
                  await tx.insert(hubProfiles).values({
                    id: crypto.randomUUID(),
                    partnerProfileId: provisionedPartnerId,
                    userId: targetUser.id,
                    operationalStatus: 'APPROVED',
                    serviceArea,
                    streetAddress,
                    district: application.district ?? null,
                    postalCode:
                      typeof detailsObj.postalCode === 'string' ? detailsObj.postalCode : null,
                    operationalPhone,
                    storageCapacityNote: storageCap,
                    documentsJson: Array.isArray(detailsObj.documentReferences)
                      ? JSON.stringify(detailsObj.documentReferences)
                      : null,
                    operatingHoursJson: operatingSchedule
                      ? JSON.stringify({ schedule: operatingSchedule })
                      : null,
                    pickupEnabled: true,
                    dropshipEnabled: true,
                    posEnabled: true,
                    resellerStockSaleEnabled: true,
                    cashPaymentEnabled: false,
                    trainingCenterEnabled: false,
                    permissionsJson: JSON.stringify(buildDefaultHubPermissions()),
                  });
                } else {
                  await tx
                    .update(hubProfiles)
                    .set({
                      operationalStatus: 'APPROVED',
                      updatedAt: nowIso,
                    })
                    .where(eq(hubProfiles.id, existingHubProfile[0].id));
                }
              }
            }
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          `partner_application_${reviewStatus}`,
          'partner_applications',
          appId,
          {
            email: application.email,
            tier: application.partnershipTier,
            decisionReason: reviewNotes,
            provisionedUserAccount,
          }
        );

        if (reviewStatus === 'approved' && provisionedUserAccount) {
          await writeAuditLog(db, actor.id, 'role_assigned', 'users', application.userId ?? null, {
            assignedRole: application.partnershipTier,
            viaApplicationId: appId,
          });
        }

        await emitAdminNotification(db, {
          category: 'partner_application',
          title: `Partner Application ${reviewStatus.replace(/_/g, ' ').toUpperCase()}`,
          message: `${application.companyOrStoreName} (${application.partnershipTier}) reviewed as "${reviewStatus}" by ${actor.email}.`,
          severity: reviewStatus === 'rejected' ? 'warning' : 'info',
          targetEntity: 'partner_applications',
          targetId: appId,
          createdByUserId: actor.id,
        });

        const applicantUserId =
          application.userId ??
          (
            await db
              .select({ id: users.id })
              .from(users)
              .where(eq(users.email, application.email.toLowerCase()))
              .limit(1)
          )[0]?.id ??
          null;

        if (applicantUserId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: applicantUserId,
            category: 'partner',
            messageGroup: 'transactional',
            notificationType: `partner_application_${reviewStatus}`,
            title: `Status Pengajuan Mitra: ${reviewStatus.replace(/_/g, ' ').toUpperCase()}`,
            message: reviewNotes
              ? `Pengajuan kemitraan ${application.companyOrStoreName} (${application.partnershipTier}) berstatus ${reviewStatus}. Catatan: ${reviewNotes}`
              : `Pengajuan kemitraan ${application.companyOrStoreName} (${application.partnershipTier}) diperbarui ke status ${reviewStatus}.`,
            relatedEntityType: 'partner_applications',
            relatedRecordId: appId,
            priority: reviewStatus === 'approved' || reviewStatus === 'rejected' ? 'high' : 'normal',
            emailTemplateKey: 'partner_application_status',
            whatsappTemplateKey: 'wa_partner_app_status',
            templateVariables: {
              businessName: application.companyOrStoreName,
              partnerTier: application.partnershipTier,
              reviewStatus,
              reviewNotes: reviewNotes ?? '-',
            },
          });
        }

        return res.json({
          ok: true,
          reviewStatus,
          provisionedUserAccount,
          message:
            reviewStatus === 'approved'
              ? provisionedUserAccount
                ? 'Application approved and partner role & profile activated.'
                : 'Application approved. Partner profile will provision once the applicant registers with their submitted email.'
              : `Application status updated to "${reviewStatus}".`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update application.',
        });
      }
    }
  );

  app.get('/api/admin/partners', requireAdmin, async (_req: Request, res: Response) => {
    const db = getDb()!;
    try {
      const items = await db
        .select({
          id: partnerProfiles.id,
          userId: partnerProfiles.userId,
          email: users.email,
          partnerCode: partnerProfiles.partnerCode,
          partnerTier: partnerProfiles.partnerTier,
          businessName: partnerProfiles.businessName,
          contactPerson: partnerProfiles.contactPerson,
          phoneWhatsapp: partnerProfiles.phoneWhatsapp,
          cityProvince: partnerProfiles.cityProvince,
          verificationStatus: partnerProfiles.verificationStatus,
          isPublicListed: partnerProfiles.isPublicListed,
          publicAddress: partnerProfiles.publicAddress,
          publicContact: partnerProfiles.publicContact,
          operatingHours: partnerProfiles.operatingHours,
          latitude: partnerProfiles.latitude,
          longitude: partnerProfiles.longitude,
          approvedAt: partnerProfiles.approvedAt,
          createdAt: partnerProfiles.createdAt,
        })
        .from(partnerProfiles)
        .innerJoin(users, eq(partnerProfiles.userId, users.id))
        .orderBy(desc(partnerProfiles.createdAt));

      return res.json({ items });
    } catch (err) {
      return res.status(500).json({ message: err instanceof Error ? err.message : 'Load failed.' });
    }
  });

  app.patch('/api/admin/partners/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const partnerId = String(req.params.id ?? '');

    const verificationStatus = String(req.body?.verificationStatus ?? 'approved');
    const isPublicListed = Boolean(req.body?.isPublicListed);
    const publicAddress = String(req.body?.publicAddress ?? '').trim() || null;
    const publicContact = String(req.body?.publicContact ?? '').trim() || null;
    const operatingHours = String(req.body?.operatingHours ?? '').trim() || null;
    const latRaw = String(req.body?.latitude ?? '').trim();
    const lngRaw = String(req.body?.longitude ?? '').trim();

    if (latRaw && !Number.isFinite(Number(latRaw))) {
      return res.status(400).json({ ok: false, message: 'Latitude must be numeric.' });
    }
    if (lngRaw && !Number.isFinite(Number(lngRaw))) {
      return res.status(400).json({ ok: false, message: 'Longitude must be numeric.' });
    }

    try {
      await db
        .update(partnerProfiles)
        .set({
          verificationStatus,
          isPublicListed,
          publicAddress,
          publicContact,
          operatingHours,
          latitude: latRaw || null,
          longitude: lngRaw || null,
          approvedByUserId: verificationStatus === 'approved' ? actor.id : null,
          approvedAt: verificationStatus === 'approved' ? new Date().toISOString() : null,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(partnerProfiles.id, partnerId));

      await writeAuditLog(db, actor.id, 'partner_profile_updated', 'partner_profiles', partnerId, {
        verificationStatus,
        isPublicListed,
      });

      return res.json({ ok: true, message: 'Partner directory profile updated in Turso.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to update partner profile.',
      });
    }
  });

  // Categories
  app.get('/api/admin/categories', requireAdmin, async (_req: Request, res: Response) => {
    const db = getDb()!;
    try {
      const items = await db
        .select()
        .from(productCategories)
        .orderBy(asc(productCategories.sortOrder), asc(productCategories.name));
      return res.json({ items });
    } catch (err) {
      return res.status(500).json({ message: err instanceof Error ? err.message : 'Load failed.' });
    }
  });

  app.post('/api/admin/categories', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const name = String(req.body?.name ?? '').trim();
    const slug = normalizeSlug(String(req.body?.slug ?? name));
    const description = String(req.body?.description ?? '').trim() || null;
    const rawImageUrl = String(req.body?.imageUrl ?? '').trim() || null;
    const imageUrl = rawImageUrl && /^(https?:\/\/|\/)/i.test(rawImageUrl) ? rawImageUrl : null;
    const sortOrder = Number(req.body?.sortOrder ?? 0) || 0;

    if (name.length < 2 || !slug) {
      return res.status(400).json({ ok: false, message: 'Category name and slug are required.' });
    }

    try {
      const id = crypto.randomUUID();
      await db.insert(productCategories).values({
        id,
        slug,
        name,
        description,
        imageUrl,
        sortOrder,
        isActive: true,
      });
      await writeAuditLog(db, actor.id, 'category_created', 'product_categories', id, {
        name,
        slug,
      });
      return res.status(201).json({ ok: true, id, message: 'Category published to Turso.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to create category.',
      });
    }
  });

  app.delete(
    '/api/admin/categories/:id',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '');
      try {
        await db.delete(productCategories).where(eq(productCategories.id, id));
        await writeAuditLog(db, actor.id, 'category_deleted', 'product_categories', id);
        return res.json({ ok: true });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Unable to delete category (it may be linked to products).',
        });
      }
    }
  );

  // Products & Central Inventory
  app.get('/api/admin/products', requireAdmin, async (_req: Request, res: Response) => {
    const db = getDb()!;
    try {
      const rows = await db
        .select({
          id: products.id,
          categoryId: products.categoryId,
          categoryName: productCategories.name,
          categorySlug: productCategories.slug,
          slug: products.slug,
          sku: products.sku,
          name: products.name,
          shortDescription: products.shortDescription,
          description: products.description,
          naturalIngredients: products.naturalIngredients,
          nutritionInfo: products.nutritionInfo,
          verifiedBenefits: products.verifiedBenefits,
          intendedUse: products.intendedUse,
          packagingInfo: products.packagingInfo,
          storageInstructions: products.storageInstructions,
          originInfo: products.originInfo,
          halalReference: products.halalReference,
          unitLabel: products.unitLabel,
          priceAmount: products.priceAmount,
          currency: products.currency,
          imageUrl: products.imageUrl,
          galleryImagesJson: products.galleryImagesJson,
          status: products.status,
          isFeatured: products.isFeatured,
        })
        .from(products)
        .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
        .orderBy(desc(products.createdAt), asc(products.name));

      const stockRows = await db
        .select({
          productId: inventoryStocks.productId,
          totalAvailable: sql<number>`COALESCE(SUM(${inventoryStocks.quantityAvailable}), 0)`,
        })
        .from(inventoryStocks)
        .groupBy(inventoryStocks.productId);

      const stockMap = new Map<string, number>();
      for (const s of stockRows) {
        stockMap.set(s.productId, Number(s.totalAvailable ?? 0));
      }

      const items = rows.map((row) => ({
        ...row,
        galleryImages: parseGalleryImages(row.galleryImagesJson, row.imageUrl),
        availableStock: stockMap.has(row.id) ? stockMap.get(row.id)! : null,
        isFeatured: Boolean(row.isFeatured),
      }));

      return res.json({ items });
    } catch (err) {
      return res.status(500).json({ message: err instanceof Error ? err.message : 'Load failed.' });
    }
  });

  app.post('/api/admin/products', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;

    const name = String(req.body?.name ?? '').trim();
    const slug = normalizeSlug(String(req.body?.slug ?? name));
    if (name.length < 2 || !slug) {
      return res
        .status(400)
        .json({ ok: false, message: 'Product name and valid slug are required.' });
    }

    const priceRaw = req.body?.priceAmount;
    const priceAmount =
      priceRaw !== null && priceRaw !== undefined && String(priceRaw).trim() !== ''
        ? Math.max(0, Math.round(Number(priceRaw)))
        : null;
    if (priceAmount !== null && !Number.isFinite(priceAmount)) {
      return res
        .status(400)
        .json({ ok: false, message: 'Price must be a valid integer amount.' });
    }

    const galleryUrls = Array.isArray(req.body?.galleryImages)
      ? req.body.galleryImages.filter((u: unknown) => typeof u === 'string' && u.trim().length > 0)
      : [];

    try {
      const id = crypto.randomUUID();
      await db.insert(products).values({
        id,
        categoryId: String(req.body?.categoryId ?? '').trim() || null,
        slug,
        sku: String(req.body?.sku ?? '').trim() || null,
        name,
        shortDescription: String(req.body?.shortDescription ?? '').trim() || null,
        description: String(req.body?.description ?? '').trim() || null,
        naturalIngredients: String(req.body?.naturalIngredients ?? '').trim() || null,
        nutritionInfo: String(req.body?.nutritionInfo ?? '').trim() || null,
        verifiedBenefits: String(req.body?.verifiedBenefits ?? '').trim() || null,
        intendedUse: String(req.body?.intendedUse ?? '').trim() || null,
        packagingInfo: String(req.body?.packagingInfo ?? '').trim() || null,
        storageInstructions: String(req.body?.storageInstructions ?? '').trim() || null,
        originInfo: String(req.body?.originInfo ?? '').trim() || null,
        halalReference: String(req.body?.halalReference ?? '').trim() || null,
        unitLabel: String(req.body?.unitLabel ?? '').trim() || null,
        priceAmount,
        currency: String(req.body?.currency ?? 'IDR').trim() || 'IDR',
        imageUrl: String(req.body?.imageUrl ?? '').trim() || null,
        galleryImagesJson: galleryUrls.length > 0 ? JSON.stringify(galleryUrls) : null,
        status: String(req.body?.status ?? 'active') === 'draft' ? 'draft' : 'active',
        isFeatured: Boolean(req.body?.isFeatured),
      });

      const initialStockRaw = req.body?.initialStock;
      if (
        initialStockRaw !== undefined &&
        initialStockRaw !== null &&
        String(initialStockRaw).trim() !== ''
      ) {
        const qty = Math.max(0, Math.floor(Number(initialStockRaw)));
        if (Number.isFinite(qty)) {
          await db.insert(inventoryStocks).values({
            id: crypto.randomUUID(),
            productId: id,
            partnerProfileId: null,
            locationLabel: 'Central Warehouse',
            quantityAvailable: qty,
            quantityReserved: 0,
          });
        }
      }

      await writeAuditLog(db, actor.id, 'product_created', 'products', id, { name, slug });
      return res.status(201).json({ ok: true, id, message: 'Product saved to Turso.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to save product.',
      });
    }
  });

  app.patch('/api/admin/products/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const productId = String(req.params.id ?? '');

    try {
      const updates: Record<string, unknown> = {
        updatedAt: new Date().toISOString(),
      };
      if (typeof req.body?.status === 'string') {
        updates.status = req.body.status === 'draft' ? 'draft' : 'active';
      }
      if (typeof req.body?.isFeatured === 'boolean') {
        updates.isFeatured = req.body.isFeatured;
      }
      if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
        updates.name = req.body.name.trim();
      }
      if (req.body?.priceAmount !== undefined) {
        const raw = String(req.body.priceAmount).trim();
        updates.priceAmount = raw === '' ? null : Math.max(0, Math.round(Number(raw)));
      }
      await db.update(products).set(updates).where(eq(products.id, productId));
      await writeAuditLog(db, actor.id, 'product_updated', 'products', productId, updates);
      return res.json({ ok: true, message: 'Product updated.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to update product.',
      });
    }
  });

  app.delete('/api/admin/products/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const productId = String(req.params.id ?? '');
    try {
      await db.delete(products).where(eq(products.id, productId));
      await writeAuditLog(db, actor.id, 'product_deleted', 'products', productId);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to delete product.',
      });
    }
  });

  app.put('/api/admin/inventory', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const productId = String(req.body?.productId ?? '').trim();
    const locationLabel =
      String(req.body?.locationLabel ?? 'Central Warehouse').trim() || 'Central Warehouse';
    const quantityAvailable = Math.max(0, Math.floor(Number(req.body?.quantityAvailable ?? 0)));

    if (!productId || !Number.isFinite(quantityAvailable)) {
      return res
        .status(400)
        .json({ ok: false, message: 'Product ID and valid stock quantity required.' });
    }

    try {
      const existing = await db
        .select({ id: inventoryStocks.id })
        .from(inventoryStocks)
        .where(
          and(
            eq(inventoryStocks.productId, productId),
            eq(inventoryStocks.locationLabel, locationLabel)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        await db
          .update(inventoryStocks)
          .set({ quantityAvailable, updatedAt: new Date().toISOString() })
          .where(eq(inventoryStocks.id, existing[0].id));
      } else {
        await db.insert(inventoryStocks).values({
          id: crypto.randomUUID(),
          productId,
          partnerProfileId: null,
          locationLabel,
          quantityAvailable,
          quantityReserved: 0,
        });
      }

      await writeAuditLog(db, actor.id, 'inventory_adjusted', 'inventory_stocks', productId, {
        locationLabel,
        quantityAvailable,
      });

      return res.json({ ok: true, message: 'Central warehouse stock updated in Turso.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to update stock.',
      });
    }
  });

  // FAQs Management
  app.get('/api/admin/faqs', requireAdmin, async (_req: Request, res: Response) => {
    const db = getDb()!;
    try {
      const items = await db.select().from(faqs).orderBy(asc(faqs.sortOrder), asc(faqs.question));
      return res.json({ items });
    } catch (err) {
      return res.status(500).json({ message: err instanceof Error ? err.message : 'Load failed.' });
    }
  });

  app.post('/api/admin/faqs', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const category = String(req.body?.category ?? 'General').trim() || 'General';
    const question = String(req.body?.question ?? '').trim();
    const answer = String(req.body?.answer ?? '').trim();
    const sortOrder = Number(req.body?.sortOrder ?? 0) || 0;

    if (question.length < 5 || answer.length < 10) {
      return res.status(400).json({
        ok: false,
        message: 'FAQ question and detailed answer are required.',
      });
    }

    try {
      const id = crypto.randomUUID();
      await db.insert(faqs).values({
        id,
        category,
        question,
        answer,
        sortOrder,
        isPublished: true,
      });
      await writeAuditLog(db, actor.id, 'faq_created', 'faqs', id, { category });
      return res.status(201).json({ ok: true, id, message: 'FAQ published to Turso.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to save FAQ.',
      });
    }
  });

  app.patch('/api/admin/faqs/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const faqId = String(req.params.id ?? '');
    try {
      const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      if (typeof req.body?.isPublished === 'boolean') updates.isPublished = req.body.isPublished;
      if (typeof req.body?.question === 'string' && req.body.question.trim()) {
        updates.question = req.body.question.trim();
      }
      if (typeof req.body?.answer === 'string' && req.body.answer.trim()) {
        updates.answer = req.body.answer.trim();
      }
      await db.update(faqs).set(updates).where(eq(faqs.id, faqId));
      await writeAuditLog(db, actor.id, 'faq_updated', 'faqs', faqId);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to update FAQ.',
      });
    }
  });

  app.delete('/api/admin/faqs/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const faqId = String(req.params.id ?? '');
    try {
      await db.delete(faqs).where(eq(faqs.id, faqId));
      await writeAuditLog(db, actor.id, 'faq_deleted', 'faqs', faqId);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to delete FAQ.',
      });
    }
  });

  // Customer Service Inquiries
  app.get('/api/admin/inquiries', requireAdmin, async (_req: Request, res: Response) => {
    const db = getDb()!;
    try {
      const items = await db
        .select()
        .from(contactInquiries)
        .orderBy(desc(contactInquiries.createdAt));
      return res.json({ items });
    } catch (err) {
      return res.status(500).json({ message: err instanceof Error ? err.message : 'Load failed.' });
    }
  });

  app.patch(
    '/api/admin/inquiries/:id',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const inquiryId = String(req.params.id ?? '');
      const status = String(req.body?.status ?? '');

      if (!['new', 'in_progress', 'resolved'].includes(status)) {
        return res.status(400).json({ ok: false, message: 'Invalid inquiry status.' });
      }

      try {
        await db.update(contactInquiries).set({ status }).where(eq(contactInquiries.id, inquiryId));
        await writeAuditLog(db, actor.id, 'inquiry_status_updated', 'contact_inquiries', inquiryId, {
          status,
        });
        return res.json({ ok: true });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update inquiry status.',
        });
      }
    }
  );

  // Audit Logs
  app.get('/api/admin/audit-logs', requireAdmin, async (_req: Request, res: Response) => {
    const db = getDb()!;
    try {
      const items = await db
        .select({
          id: auditLogs.id,
          actorUserId: auditLogs.actorUserId,
          actorEmail: users.email,
          action: auditLogs.action,
          targetTable: auditLogs.targetTable,
          targetId: auditLogs.targetId,
          detailsJson: auditLogs.detailsJson,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorUserId, users.id))
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);
      return res.json({ items });
    } catch (err) {
      return res.status(500).json({ message: err instanceof Error ? err.message : 'Load failed.' });
    }
  });

  // Users & RBAC Management
  app.get('/api/admin/users', requireAdmin, async (_req: Request, res: Response) => {
    const db = getDb()!;
    try {
      const items = await db
        .select({
          id: users.id,
          memberId: users.memberId,
          email: users.email,
          fullName: users.fullName,
          phoneWhatsapp: users.phoneWhatsapp,
          roleCode: roles.code,
          roleLabel: roles.displayName,
          emailVerified: users.emailVerified,
          referredByMemberId: users.referredByMemberId,
          accountStatus: users.accountStatus,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .orderBy(desc(users.createdAt));

      return res.json({ items });
    } catch (err) {
      return res.status(500).json({ message: err instanceof Error ? err.message : 'Load failed.' });
    }
  });

  app.patch(
    '/api/admin/users/:id',
    requireSameOriginForCookieMutation,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const targetUserId = String(req.params.id ?? '');

      const nextRoleCode =
        typeof req.body?.roleCode === 'string' ? (req.body.roleCode as RoleCode) : null;
      const nextStatus = typeof req.body?.accountStatus === 'string' ? req.body.accountStatus : null;

      if (targetUserId === actor.id && nextStatus === 'suspended') {
        return res
          .status(400)
          .json({ ok: false, message: 'You cannot suspend your own active session.' });
      }

      try {
        const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };

        if (nextRoleCode) {
          if (!ROLE_ARCHITECTURE.some((r) => r.code === nextRoleCode)) {
            return res.status(400).json({ ok: false, message: 'Unknown role code.' });
          }
          if (!canAssignRole(actor.roleCode, nextRoleCode)) {
            return res.status(403).json({
              ok: false,
              message: 'Only Super Admin may assign Admin or Super Admin roles.',
            });
          }
          updates.roleId = `role_${nextRoleCode}`;
        }

        if (nextStatus) {
          if (!isSuperAdminRole(actor.roleCode) && nextStatus === 'suspended') {
            return res.status(403).json({
              ok: false,
              message: 'Only Super Admin may suspend accounts.',
            });
          }
          if (!['active', 'pending_verification', 'suspended'].includes(nextStatus)) {
            return res.status(400).json({ ok: false, message: 'Invalid accountStatus.' });
          }
          updates.accountStatus = nextStatus;
        }

        await db.update(users).set(updates).where(eq(users.id, targetUserId));

        if (nextRoleCode) {
          await db
            .insert(userRoles)
            .values({
              id: crypto.randomUUID(),
              userId: targetUserId,
              roleId: `role_${nextRoleCode}`,
              assignedByUserId: actor.id,
            })
            .onConflictDoNothing();
          await writeAuditLog(db, actor.id, 'role_assigned', 'users', targetUserId, {
            roleCode: nextRoleCode,
          });
        }

        if (nextStatus === 'suspended') {
          await db.delete(userSessions).where(eq(userSessions.userId, targetUserId));
          await writeAuditLog(db, actor.id, 'account_suspended', 'users', targetUserId, {
            accountStatus: nextStatus,
          });
        }

        await writeAuditLog(db, actor.id, 'user_rbac_updated', 'users', targetUserId, updates);

        return res.json({ ok: true, message: 'User access updated in Turso.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update user.',
        });
      }
    }
  );
}
