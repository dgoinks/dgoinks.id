import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, NextFunction, Request, Response } from 'express';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  affiliateClickEvents,
  affiliateLinks,
  affiliatePayoutRequests,
  affiliateProfiles,
  auditLogs,
  commissionRecords,
  customerProfiles,
  inventoryStocks,
  orderItems,
  orders,
  organizationMembers,
  organizations,
  partnerAgreements,
  partnerApplicationDocuments,
  partnerApplications,
  partnerApprovalHistory,
  partnerPayments,
  partnerProfiles,
  partnerTierMemberships,
  partnerWallets,
  payments,
  productCategories,
  products,
  resellerPackageOrders,
  roles,
  supplierProductProposals,
  suppliers,
  systemSettings,
  userProfiles,
  userRoles,
  users,
  walletLedger,
} from '../db/schema';
import {
  mapCommissionLifecycleStatus,
  OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
} from '../shared/commissionWallet';
import {
  DGOINKS_HUB_PACKAGE_PRICE_IDR,
  evaluateHubPaymentTimeline,
  validateHubApplicationSubmissionInput,
} from '../shared/dgoinksHubPackage';
import { loadActivePricingContext, resolveProductTierWithContext } from './centralPricingHelpers';
import type { AuthenticatedUser, PartnershipTierCode, RoleCode } from '../shared/ecosystem';
import {
  AFFILIATE_RESELLER_AGREEMENT_VERSION,
  AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
  canActivatePartnerMembership,
  canAdminApproveApplication,
  canAdminInitialApproveAffiliate,
  canCancelPartnerApplication,
  canSubmitPartnerApplication,
  computeAffiliateConversionRate,
  evaluateSupplierProductProposalInput,
  filterAdminApplicationsBySubmenu,
  getInitialPaymentStatusForTier,
  getRequiredRegistrationFeeAmount,
  isActivePartnershipTier,
  normalizeLegacyReviewToUnified,
  normalizeUnifiedToLegacyReview,
  requiresRegistrationFee,
  resolveUserAvailableWorkspaces,
  validateRegistrationPaymentAmount,
  type AdminPartnershipSubmenuId,
  type UnifiedActivationStatus,
  type UnifiedApplicationStatus,
  type UnifiedPaymentStatus,
} from '../shared/unifiedPartnership';
import { generatePartnerCode, isAdminRole, normalizeSlug } from './auth';
import {
  requireAuth,
  requireSameOriginForCookieMutation,
  resolveSessionUser,
  writeAuditLog,
} from './stage2Routes';
import { emitAdminNotification } from './enterpriseNotifications';
import { createAndQueueBusinessNotification } from './notificationEngine';
import { processAffiliatePayoutDecision } from './prompt6FinanceRoutes';
import {
  buildAffiliateCookieHeaders,
  getAffiliateAttributionSettings,
  isSelfReferralByIdentity,
  sanitizeSafeRelativeRedirectPath,
  verifyAffiliateContextCookie,
} from './affiliateAttributionHelpers';
import {
  activateHubAfterDelivery,
  approveHubInitialAndEmitInvoice,
  deliverHubPackageOrder,
  prepareHubPackageOrder,
  sweepHubApplicationDeadlines,
  verifyHubPaymentAndCreatePackageOrder,
} from './hubPackageRoutes';

type DbInstance = NonNullable<ReturnType<typeof getDb>>;
type AuthedRequest = Request & { authUser?: AuthenticatedUser };

const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads', 'partner-docs');
const ALLOWED_DOC_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_DOC_BYTES = 5 * 1024 * 1024;

function ensureUploadRootExists() {
  if (!fs.existsSync(UPLOAD_ROOT)) {
    fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
  }
}

function hashValue(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function generateDocCode(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export async function syncUserRoleGrant(
  tx: Parameters<Parameters<DbInstance['transaction']>[0]>[0],
  params: { userId: string; roleCode: string; actorUserId: string; nowIso: string }
) {
  await tx
    .insert(userRoles)
    .values({
      id: crypto.randomUUID(),
      userId: params.userId,
      roleId: `role_${params.roleCode}`,
      assignedByUserId: params.actorUserId,
    })
    .onConflictDoNothing();

  const uRows = await tx
    .select({ roleCode: roles.code })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, params.userId))
    .limit(1);

  const currentRole = uRows[0]?.roleCode;
  if (currentRole === 'customer_member') {
    await tx
      .update(users)
      .set({ roleId: `role_${params.roleCode}`, updatedAt: params.nowIso })
      .where(eq(users.id, params.userId));
  }
}

export async function ensurePartnerTierMembership(
  tx: Parameters<Parameters<DbInstance['transaction']>[0]>[0],
  params: {
    userId: string;
    organizationId: string | null;
    applicationId: string;
    tier: PartnershipTierCode;
    businessName: string;
    cityProvince: string;
    activationStatus: UnifiedActivationStatus;
    actorUserId: string;
    nowIso: string;
  }
): Promise<{ id: string; partnerCode: string }> {
  const existing = await tx
    .select()
    .from(partnerTierMemberships)
    .where(
      and(
        eq(partnerTierMemberships.userId, params.userId),
        eq(partnerTierMemberships.partnerTier, params.tier)
      )
    )
    .limit(1);

  if (existing.length > 0) {
    await tx
      .update(partnerTierMemberships)
      .set({
        organizationId: params.organizationId ?? existing[0].organizationId,
        applicationId: params.applicationId,
        businessName: params.businessName,
        cityProvince: params.cityProvince,
        activationStatus: params.activationStatus,
        approvedByUserId: existing[0].approvedByUserId ?? params.actorUserId,
        approvedAt: existing[0].approvedAt ?? params.nowIso,
        activatedByUserId:
          params.activationStatus === 'ACTIVE'
            ? existing[0].activatedByUserId ?? params.actorUserId
            : existing[0].activatedByUserId,
        activatedAt:
          params.activationStatus === 'ACTIVE'
            ? existing[0].activatedAt ?? params.nowIso
            : existing[0].activatedAt,
        updatedAt: params.nowIso,
      })
      .where(eq(partnerTierMemberships.id, existing[0].id));
    return { id: existing[0].id, partnerCode: existing[0].partnerCode };
  }

  const membershipId = crypto.randomUUID();
  const partnerCode = generatePartnerCode(params.tier);
  await tx.insert(partnerTierMemberships).values({
    id: membershipId,
    userId: params.userId,
    organizationId: params.organizationId,
    applicationId: params.applicationId,
    partnerTier: params.tier,
    partnerCode,
    businessName: params.businessName,
    cityProvince: params.cityProvince,
    activationStatus: params.activationStatus,
    approvedByUserId: params.actorUserId,
    approvedAt: params.nowIso,
    activatedByUserId: params.activationStatus === 'ACTIVE' ? params.actorUserId : null,
    activatedAt: params.activationStatus === 'ACTIVE' ? params.nowIso : null,
  });
  return { id: membershipId, partnerCode };
}

export async function ensureAffiliateProfileAndDefaultLink(
  tx: Parameters<Parameters<DbInstance['transaction']>[0]>[0],
  params: {
    userId: string;
    memberId: string;
    partnerTierMembershipId: string | null;
    businessName: string;
    activationStatus: UnifiedActivationStatus;
    nowIso: string;
  }
): Promise<{ id: string; affiliateCode: string }> {
  const existing = await tx
    .select()
    .from(affiliateProfiles)
    .where(eq(affiliateProfiles.userId, params.userId))
    .limit(1);

  let affId: string;
  let affCode: string;

  if (existing.length > 0) {
    affId = existing[0].id;
    affCode = existing[0].affiliateCode;
    await tx
      .update(affiliateProfiles)
      .set({
        partnerTierMembershipId:
          params.partnerTierMembershipId ?? existing[0].partnerTierMembershipId,
        activationStatus: params.activationStatus,
        activatedAt:
          params.activationStatus === 'ACTIVE'
            ? existing[0].activatedAt ?? params.nowIso
            : existing[0].activatedAt,
        updatedAt: params.nowIso,
      })
      .where(eq(affiliateProfiles.id, affId));
  } else {
    affId = crypto.randomUUID();
    const safeMember = (params.memberId || crypto.randomBytes(3).toString('hex')).replace(
      /[^A-Z0-9]/gi,
      ''
    );
    affCode = `DGA-${safeMember}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    await tx.insert(affiliateProfiles).values({
      id: affId,
      userId: params.userId,
      partnerTierMembershipId: params.partnerTierMembershipId,
      affiliateCode: affCode,
      activationStatus: params.activationStatus,
      activatedAt: params.activationStatus === 'ACTIVE' ? params.nowIso : null,
    });
  }

  const existingLink = await tx
    .select({ id: affiliateLinks.id })
    .from(affiliateLinks)
    .where(
      and(eq(affiliateLinks.affiliateProfileId, affId), eq(affiliateLinks.linkType, 'storefront'))
    )
    .limit(1);

  if (existingLink.length === 0) {
    await tx.insert(affiliateLinks).values({
      id: crypto.randomUUID(),
      affiliateProfileId: affId,
      userId: params.userId,
      productId: null,
      linkCode: affCode,
      linkType: 'storefront',
      title: `${params.businessName} — Katalog Utama DGOINKS`,
      targetPath: `/#products?ref=${encodeURIComponent(affCode)}`,
      isActive: true,
    });
  }

  return { id: affId, affiliateCode: affCode };
}

export async function ensureSupplierRecordFromApplication(
  tx: Parameters<Parameters<DbInstance['transaction']>[0]>[0],
  params: {
    application: typeof partnerApplications.$inferSelect;
    userId: string;
    organizationId: string | null;
    actorUserId: string;
    nowIso: string;
    verificationStatus: string;
    status: string;
  }
) {
  const existing = await tx
    .select()
    .from(suppliers)
    .where(eq(suppliers.userId, params.userId))
    .limit(1);

  if (existing.length > 0) {
    await tx
      .update(suppliers)
      .set({
        name: params.application.companyOrStoreName,
        contactPerson: params.application.applicantName,
        phone: params.application.phoneWhatsapp,
        email: params.application.email,
        cityProvince: params.application.cityProvince,
        organizationId: params.organizationId ?? existing[0].organizationId,
        verificationStatus: params.verificationStatus,
        approvedByUserId: params.actorUserId,
        approvedAt: params.nowIso,
        status: params.status,
        updatedAt: params.nowIso,
      })
      .where(eq(suppliers.id, existing[0].id));
    return existing[0].id;
  }

  const supplierId = crypto.randomUUID();
  await tx.insert(suppliers).values({
    id: supplierId,
    code: generateDocCode('SUP'),
    name: params.application.companyOrStoreName,
    contactPerson: params.application.applicantName,
    phone: params.application.phoneWhatsapp,
    email: params.application.email,
    address: params.application.district || null,
    cityProvince: params.application.cityProvince,
    userId: params.userId,
    organizationId: params.organizationId,
    verificationStatus: params.verificationStatus,
    approvedByUserId: params.actorUserId,
    approvedAt: params.nowIso,
    status: params.status,
  });
  return supplierId;
}

async function requireActiveAffiliateReseller(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
) {
  await requireAuth(req, res, async () => {
    const db = getDb();
    const user = req.authUser;
    if (!db || !user) {
      return res.status(401).json({ ok: false, message: 'Authentication required.' });
    }

    const [affRows, membershipRows] = await Promise.all([
      db
        .select()
        .from(affiliateProfiles)
        .where(eq(affiliateProfiles.userId, user.id))
        .limit(1),
      db
        .select()
        .from(partnerTierMemberships)
        .where(
          and(
            eq(partnerTierMemberships.userId, user.id),
            eq(partnerTierMemberships.partnerTier, 'reseller')
          )
        )
        .limit(1),
    ]);

    const membershipActive = String(membershipRows[0]?.activationStatus ?? '').toUpperCase() === 'ACTIVE';
    const affActive = String(affRows[0]?.activationStatus ?? '').toUpperCase() === 'ACTIVE';
    const legacyActive =
      (user.roleCode === 'reseller' || user.secondaryRoles?.includes('reseller')) &&
      user.partnerProfile?.partnerTier === 'reseller' &&
      user.partnerProfile?.verificationStatus === 'approved';

    if (!membershipActive && !affActive && !legacyActive) {
      return res.status(403).json({
        ok: false,
        message: 'Akses Dashboard Affiliate Reseller hanya tersedia setelah pendaftaran disetujui dan aktif.',
      });
    }

    if (
      affRows[0] &&
      (affRows[0].activationStatus === 'SUSPENDED' || affRows[0].activationStatus === 'REVOKED')
    ) {
      return res.status(403).json({
        ok: false,
        message: 'Akun Affiliate Reseller Anda sedang ditangguhkan atau dicabut.',
      });
    }

    return next();
  });
}

async function requireActiveSupplier(req: AuthedRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, async () => {
    const db = getDb();
    const user = req.authUser;
    if (!db || !user) {
      return res.status(401).json({ ok: false, message: 'Authentication required.' });
    }
    const [supRows, memRows] = await Promise.all([
      db.select().from(suppliers).where(eq(suppliers.userId, user.id)).limit(1),
      db
        .select()
        .from(partnerTierMemberships)
        .where(
          and(
            eq(partnerTierMemberships.userId, user.id),
            eq(partnerTierMemberships.partnerTier, 'supplier')
          )
        )
        .limit(1),
    ]);

    const isSupActive =
      (supRows[0]?.verificationStatus === 'approved' && supRows[0]?.status === 'active') ||
      memRows[0]?.activationStatus === 'ACTIVE';

    if (!isSupActive) {
      return res.status(403).json({
        ok: false,
        message: 'Dashboard Supplier hanya tersedia untuk akun Supplier yang telah disetujui dan diaktifkan.',
      });
    }
    return next();
  });
}

function canManagePartnershipApplications(user: AuthenticatedUser): boolean {
  const allowed = new Set(['super_admin', 'admin', 'finance_officer', 'director', 'ceo']);
  if (allowed.has(user.roleCode)) return true;
  return Boolean(user.secondaryRoles?.some((r) => allowed.has(r)));
}

async function requirePartnershipStaff(req: AuthedRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, () => {
    const user = req.authUser;
    if (!user || !canManagePartnershipApplications(user)) {
      return res.status(403).json({
        ok: false,
        message: 'Administrative or Finance authorization required for Partnership Management.',
      });
    }
    return next();
  });
}

export function registerUnifiedPartnershipRoutes(app: Express) {
  // ---------------------------------------------------------------------------
  // 1. UNIFIED ACCOUNT PROFILE & ORGANIZATIONS
  // ---------------------------------------------------------------------------
  app.get(
    '/api/portal/unified-profile',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      try {
        const [upRows, orgRows, memRows, affRows, supRows] = await Promise.all([
          db.select().from(userProfiles).where(eq(userProfiles.userId, user.id)).limit(1),
          db
            .select()
            .from(organizations)
            .where(eq(organizations.ownerUserId, user.id))
            .orderBy(desc(organizations.createdAt)),
          db
            .select()
            .from(partnerTierMemberships)
            .where(eq(partnerTierMemberships.userId, user.id)),
          db
            .select()
            .from(affiliateProfiles)
            .where(eq(affiliateProfiles.userId, user.id))
            .limit(1),
          db.select().from(suppliers).where(eq(suppliers.userId, user.id)).limit(1),
        ]);

        const workspaces = resolveUserAvailableWorkspaces({
          roleCode: user.roleCode,
          secondaryRoles: user.secondaryRoles,
          partnerTierMemberships: memRows,
          legacyPartnerProfile: user.partnerProfile,
        });

        return res.json({
          ok: true,
          user,
          userProfile: upRows[0] ?? null,
          organizations: orgRows,
          partnerTierMemberships: memRows,
          affiliateProfile: affRows[0] ?? null,
          supplierProfile: supRows[0] ?? null,
          workspaces,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load unified profile.',
        });
      }
    }
  );

  app.patch(
    '/api/portal/unified-profile',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      if (
        req.body?.memberId !== undefined ||
        req.body?.roleCode !== undefined ||
        req.body?.roleId !== undefined ||
        req.body?.accountStatus !== undefined
      ) {
        return res.status(403).json({
          ok: false,
          message: 'Identity, role, or account status fields cannot be modified directly.',
        });
      }

      const fullName =
        typeof req.body?.fullName === 'string' && req.body.fullName.trim().length >= 2
          ? req.body.fullName.trim()
          : user.fullName;
      const phoneWhatsapp =
        typeof req.body?.phoneWhatsapp === 'string'
          ? req.body.phoneWhatsapp.trim() || null
          : user.phoneWhatsapp;
      const city = typeof req.body?.city === 'string' ? req.body.city.trim() || null : null;
      const province =
        typeof req.body?.province === 'string' ? req.body.province.trim() || null : null;
      const bio = typeof req.body?.bio === 'string' ? req.body.bio.trim() || null : null;
      const bankName =
        typeof req.body?.bankName === 'string' ? req.body.bankName.trim() || null : null;
      const bankAccountNumber =
        typeof req.body?.bankAccountNumber === 'string'
          ? req.body.bankAccountNumber.trim() || null
          : null;
      const bankAccountHolder =
        typeof req.body?.bankAccountHolder === 'string'
          ? req.body.bankAccountHolder.trim() || null
          : null;
      const preferredLanguage = req.body?.preferredLanguage === 'en' ? 'en' : 'id';
      const nowIso = new Date().toISOString();

      try {
        await db.transaction(async (tx) => {
          await tx
            .update(users)
            .set({ fullName, phoneWhatsapp, updatedAt: nowIso })
            .where(eq(users.id, user.id));

          const existingProfile = await tx
            .select({ id: userProfiles.id })
            .from(userProfiles)
            .where(eq(userProfiles.userId, user.id))
            .limit(1);

          if (existingProfile.length > 0) {
            await tx
              .update(userProfiles)
              .set({
                city,
                province,
                bio,
                preferredLanguage,
                bankName,
                bankAccountNumber,
                bankAccountHolder,
                updatedAt: nowIso,
              })
              .where(eq(userProfiles.userId, user.id));
          } else {
            await tx.insert(userProfiles).values({
              id: crypto.randomUUID(),
              userId: user.id,
              city,
              province,
              bio,
              preferredLanguage,
              bankName,
              bankAccountNumber,
              bankAccountHolder,
            });
          }

          if (bankName || bankAccountNumber || bankAccountHolder) {
            await tx
              .update(affiliateProfiles)
              .set({
                bankName,
                bankAccountNumber,
                bankAccountHolder,
                updatedAt: nowIso,
              })
              .where(eq(affiliateProfiles.userId, user.id));
          }
        });

        await writeAuditLog(db, user.id, 'unified_profile_updated', 'user_profiles', user.id);
        return res.json({ ok: true, message: 'Profil akun terpadu berhasil diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to save unified profile.',
        });
      }
    }
  );

  app.post(
    '/api/portal/organizations',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const name = String(req.body?.name ?? '').trim();
      const entityType = String(req.body?.entityType ?? 'umkm').trim();
      const nibNumber = String(req.body?.nibNumber ?? '').trim() || null;
      const npwpNumber = String(req.body?.npwpNumber ?? '').trim() || null;
      const address = String(req.body?.address ?? '').trim() || null;
      const district = String(req.body?.district ?? '').trim() || null;
      const cityProvince = String(req.body?.cityProvince ?? '').trim() || null;
      const postalCode = String(req.body?.postalCode ?? '').trim() || null;
      const phone = String(req.body?.phone ?? user.phoneWhatsapp ?? '').trim() || null;
      const email = String(req.body?.email ?? user.email).trim().toLowerCase();

      if (name.length < 2) {
        return res
          .status(400)
          .json({ ok: false, message: 'Nama usaha atau organisasi minimal 2 karakter.' });
      }
      if (!['individual', 'cv', 'pt', 'koperasi', 'umkm'].includes(entityType)) {
        return res.status(400).json({ ok: false, message: 'Jenis badan usaha tidak valid.' });
      }

      try {
        const orgId = crypto.randomUUID();
        await db.transaction(async (tx) => {
          await tx.insert(organizations).values({
            id: orgId,
            ownerUserId: user.id,
            name,
            entityType,
            nibNumber,
            npwpNumber,
            address,
            district,
            cityProvince,
            postalCode,
            phone,
            email,
            status: 'active',
          });
          await tx.insert(organizationMembers).values({
            id: crypto.randomUUID(),
            organizationId: orgId,
            userId: user.id,
            memberRole: 'owner',
            isPrimary: true,
            status: 'active',
          });
        });

        await writeAuditLog(db, user.id, 'organization_created', 'organizations', orgId, {
          name,
          entityType,
        });
        const created = await db
          .select()
          .from(organizations)
          .where(eq(organizations.id, orgId))
          .limit(1);
        return res.status(201).json({ ok: true, item: created[0] });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to create organization.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 2. KEMITRAAN SAYA (USER-PORTAL UNIFIED PARTNERSHIP APPLICATIONS)
  // ---------------------------------------------------------------------------
  async function loadEnrichedApplications(
    db: DbInstance,
    whereClause?: ReturnType<typeof eq>
  ) {
    const apps = whereClause
      ? await db
          .select()
          .from(partnerApplications)
          .where(whereClause)
          .orderBy(desc(partnerApplications.createdAt))
      : await db
          .select()
          .from(partnerApplications)
          .orderBy(desc(partnerApplications.createdAt));

    if (apps.length === 0) return [];

    const appIds = apps.map((a) => a.id);
    const userIds = Array.from(
      new Set(apps.map((a) => a.userId).filter((id): id is string => Boolean(id)))
    );
    const orgIds = Array.from(
      new Set(apps.map((a) => a.organizationId).filter((id): id is string => Boolean(id)))
    );

    const pkgOrderIds = Array.from(
      new Set(apps.map((a) => a.packageOrderId).filter((id): id is string => Boolean(id)))
    );

    const [docs, agreements, payRows, histories, applicantUsers, orgRows, memRows, pkgOrderRows] =
      await Promise.all([
        db
          .select()
          .from(partnerApplicationDocuments)
          .where(inArray(partnerApplicationDocuments.applicationId, appIds))
          .orderBy(desc(partnerApplicationDocuments.uploadedAt)),
        db
          .select()
          .from(partnerAgreements)
          .where(inArray(partnerAgreements.applicationId, appIds))
          .orderBy(desc(partnerAgreements.acceptedAt)),
        db
          .select()
          .from(partnerPayments)
          .where(inArray(partnerPayments.applicationId, appIds))
          .orderBy(desc(partnerPayments.createdAt)),
        db
          .select()
          .from(partnerApprovalHistory)
          .where(inArray(partnerApprovalHistory.applicationId, appIds))
          .orderBy(asc(partnerApprovalHistory.createdAt)),
        userIds.length > 0
          ? db
              .select({
                id: users.id,
                memberId: users.memberId,
                fullName: users.fullName,
                email: users.email,
                phoneWhatsapp: users.phoneWhatsapp,
                accountStatus: users.accountStatus,
              })
              .from(users)
              .where(inArray(users.id, userIds))
          : Promise.resolve([]),
        orgIds.length > 0
          ? db.select().from(organizations).where(inArray(organizations.id, orgIds))
          : Promise.resolve([]),
        userIds.length > 0
          ? db
              .select()
              .from(partnerTierMemberships)
              .where(inArray(partnerTierMemberships.userId, userIds))
          : Promise.resolve([]),
        pkgOrderIds.length > 0
          ? db
              .select()
              .from(resellerPackageOrders)
              .where(inArray(resellerPackageOrders.id, pkgOrderIds))
          : Promise.resolve([]),
      ]);

    const docMap = new Map<string, typeof docs>();
    for (const d of docs) {
      const arr = docMap.get(d.applicationId) ?? [];
      arr.push(d);
      docMap.set(d.applicationId, arr);
    }

    const agreeMap = new Map<string, (typeof agreements)[number]>();
    for (const a of agreements) {
      if (!agreeMap.has(a.applicationId)) agreeMap.set(a.applicationId, a);
    }

    const payMap = new Map<string, (typeof payRows)[number]>();
    for (const p of payRows) {
      if (!payMap.has(p.applicationId)) payMap.set(p.applicationId, p);
    }

    const histMap = new Map<string, typeof histories>();
    for (const h of histories) {
      const arr = histMap.get(h.applicationId) ?? [];
      arr.push(h);
      histMap.set(h.applicationId, arr);
    }

    const userMap = new Map(applicantUsers.map((u) => [u.id, u]));
    const orgMap = new Map(orgRows.map((o) => [o.id, o]));
    const memMap = new Map(memRows.map((m) => [`${m.userId}:${m.partnerTier}`, m]));
    const pkgOrderMap = new Map(pkgOrderRows.map((o) => [o.id, o]));

    return apps.map((appItem) => {
      const unifiedStatus =
        (appItem.applicationStatus as UnifiedApplicationStatus) ||
        normalizeLegacyReviewToUnified(appItem.reviewStatus);
      const paymentStatus =
        (appItem.paymentStatus as UnifiedPaymentStatus) ||
        getInitialPaymentStatusForTier(appItem.partnershipTier);
      const activationStatus =
        (appItem.activationStatus as UnifiedActivationStatus) ||
        (unifiedStatus === 'APPROVED' || unifiedStatus === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE');
      const rawPkgOrder = appItem.packageOrderId
        ? pkgOrderMap.get(appItem.packageOrderId) ?? null
        : null;
      let parsedPkgItems: unknown[] = [];
      if (rawPkgOrder?.itemsSnapshotJson) {
        try {
          parsedPkgItems = JSON.parse(rawPkgOrder.itemsSnapshotJson);
        } catch {
          parsedPkgItems = [];
        }
      }

      return {
        ...appItem,
        applicationStatus: unifiedStatus,
        paymentStatus,
        activationStatus,
        registrationFeeAmount: getRequiredRegistrationFeeAmount(appItem.partnershipTier),
        hubPackageAmount:
          appItem.partnershipTier === 'dgoinks_hub' ? DGOINKS_HUB_PACKAGE_PRICE_IDR : 0,
        hubTimeline:
          appItem.partnershipTier === 'dgoinks_hub'
            ? evaluateHubPaymentTimeline({
                applicationStatus: unifiedStatus,
                paymentStatus,
                approvedAt: appItem.approvedAt,
                paymentDueAt: appItem.paymentDueAt,
                reminderDay7SentAt: appItem.reminderDay7SentAt,
                reminderDay14SentAt: appItem.reminderDay14SentAt,
              })
            : null,
        packageOrder: rawPkgOrder
          ? {
              ...rawPkgOrder,
              items: parsedPkgItems,
            }
          : null,
        documents: docMap.get(appItem.id) ?? [],
        agreement: agreeMap.get(appItem.id) ?? null,
        payment: payMap.get(appItem.id) ?? null,
        history: histMap.get(appItem.id) ?? [],
        applicantAccount: appItem.userId ? userMap.get(appItem.userId) ?? null : null,
        organization: appItem.organizationId ? orgMap.get(appItem.organizationId) ?? null : null,
        membership: appItem.userId
          ? memMap.get(`${appItem.userId}:${appItem.partnershipTier}`) ?? null
          : null,
      };
    });
  }

  app.get(
    '/api/partnership/my-applications',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      try {
        await sweepHubApplicationDeadlines(db).catch(() => null);
        const items = await loadEnrichedApplications(
          db,
          eq(partnerApplications.userId, user.id)
        );
        const [memRows, orgRows] = await Promise.all([
          db
            .select()
            .from(partnerTierMemberships)
            .where(eq(partnerTierMemberships.userId, user.id)),
          db.select().from(organizations).where(eq(organizations.ownerUserId, user.id)),
        ]);
        return res.json({
          ok: true,
          items,
          memberships: memRows,
          organizations: orgRows,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load partnership applications.',
        });
      }
    }
  );

  app.get(
    '/api/partnership/my-applications/:id',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const appId = String(req.params.id ?? '').trim();
      try {
        const items = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        if (items.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan kemitraan tidak ditemukan.' });
        }
        const item = items[0];
        if (item.userId !== user.id && !canManagePartnershipApplications(user)) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak memiliki akses ke pengajuan kemitraan ini.',
          });
        }
        return res.json({ ok: true, item });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load application detail.',
        });
      }
    }
  );

  app.post(
    '/api/partnership/applications',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const tier = String(req.body?.partnershipTier ?? '').trim();
      if (!isActivePartnershipTier(tier)) {
        return res.status(400).json({
          ok: false,
          message:
            'Kategori kemitraan harus salah satu dari: Affiliate Reseller, DGOINKS Hub, atau Supplier.',
        });
      }

      const applicantName = String(req.body?.applicantName ?? user.fullName).trim();
      const companyOrStoreName = String(req.body?.companyOrStoreName ?? '').trim();
      const phoneWhatsapp = String(req.body?.phoneWhatsapp ?? user.phoneWhatsapp ?? '').trim();
      const cityProvince = String(req.body?.cityProvince ?? '').trim();
      const district = String(req.body?.district ?? '').trim();
      const businessSummary = String(req.body?.businessSummary ?? '').trim();
      const businessDetails =
        req.body?.businessDetails && typeof req.body.businessDetails === 'object'
          ? JSON.stringify(req.body.businessDetails)
          : null;
      const requestedOrgId =
        typeof req.body?.organizationId === 'string' && req.body.organizationId.trim()
          ? req.body.organizationId.trim()
          : null;
      const currentStep = Math.max(1, Math.min(5, Number(req.body?.currentStep ?? 1) || 1));

      if (companyOrStoreName.length < 2) {
        return res.status(400).json({
          ok: false,
          message: 'Nama usaha / toko / profil kemitraan minimal 2 karakter.',
        });
      }

      try {
        // Prevent duplicate open/active applications for the same tier on this account
        const existingApps = await db
          .select()
          .from(partnerApplications)
          .where(
            and(
              eq(partnerApplications.userId, user.id),
              eq(partnerApplications.partnershipTier, tier)
            )
          );

        const openApp = existingApps.find((a) =>
          [
            'DRAFT',
            'SUBMITTED',
            'UNDER_REVIEW',
            'REVISION_REQUIRED',
            'APPROVED_PENDING_PAYMENT',
            'PAYMENT_VERIFIED',
            'PRODUCT_PREPARATION',
            'PRODUCT_DELIVERED',
            'ACTIVE',
          ].includes(a.applicationStatus)
        );
        if (openApp) {
          return res.status(409).json({
            ok: false,
            existingApplicationId: openApp.id,
            message: `Anda sudah memiliki pengajuan ${tier} yang sedang berjalan (${openApp.applicationNumber || openApp.id}). Silakan lanjutkan pengajuan tersebut.`,
          });
        }

        const existingMembership = await db
          .select()
          .from(partnerTierMemberships)
          .where(
            and(
              eq(partnerTierMemberships.userId, user.id),
              eq(partnerTierMemberships.partnerTier, tier),
              eq(partnerTierMemberships.activationStatus, 'ACTIVE')
            )
          )
          .limit(1);
        if (existingMembership.length > 0) {
          return res.status(409).json({
            ok: false,
            message: `Peran kemitraan ${tier} sudah aktif pada akun Anda (${existingMembership[0].partnerCode}).`,
          });
        }

        // Verify requested organization ownership or create one if orgPayload provided
        let resolvedOrgId: string | null = null;
        if (requestedOrgId) {
          const orgCheck = await db
            .select({ id: organizations.id })
            .from(organizations)
            .where(
              and(eq(organizations.id, requestedOrgId), eq(organizations.ownerUserId, user.id))
            )
            .limit(1);
          if (orgCheck.length === 0) {
            return res.status(403).json({
              ok: false,
              message: 'Organisasi yang dipilih tidak dimiliki oleh akun ini.',
            });
          }
          resolvedOrgId = orgCheck[0].id;
        } else if (req.body?.organization && typeof req.body.organization === 'object') {
          const orgIn = req.body.organization as Record<string, unknown>;
          const orgName = String(orgIn.name ?? companyOrStoreName).trim();
          const entityType = String(orgIn.entityType ?? (tier === 'reseller' ? 'individual' : 'umkm')).trim();
          resolvedOrgId = crypto.randomUUID();
          await db.insert(organizations).values({
            id: resolvedOrgId,
            ownerUserId: user.id,
            name: orgName || companyOrStoreName,
            entityType: ['individual', 'cv', 'pt', 'koperasi', 'umkm'].includes(entityType)
              ? entityType
              : 'umkm',
            nibNumber: typeof orgIn.nibNumber === 'string' ? orgIn.nibNumber.trim() || null : null,
            npwpNumber:
              typeof orgIn.npwpNumber === 'string' ? orgIn.npwpNumber.trim() || null : null,
            address: typeof orgIn.address === 'string' ? orgIn.address.trim() || null : null,
            district: district || null,
            cityProvince: cityProvince || null,
            phone: phoneWhatsapp || null,
            email: user.email,
            status: 'active',
          });
        }

        const appId = crypto.randomUUID();
        const applicationNumber = generateDocCode('APP');
        const initialPayStatus = getInitialPaymentStatusForTier(tier);

        await db.transaction(async (tx) => {
          await tx.insert(partnerApplications).values({
            id: appId,
            applicationNumber,
            userId: user.id,
            organizationId: resolvedOrgId,
            applicantMemberId: user.memberId,
            applicantName,
            companyOrStoreName,
            email: user.email.toLowerCase(),
            phoneWhatsapp: phoneWhatsapp || user.phoneWhatsapp || '-',
            cityProvince: cityProvince || '-',
            district: district || null,
            partnershipTier: tier,
            businessSummary: businessSummary || `${companyOrStoreName} (${tier})`,
            businessDetailsJson: businessDetails,
            reviewStatus: 'pending_review',
            applicationStatus: 'DRAFT',
            paymentStatus: initialPayStatus,
            activationStatus: 'INACTIVE',
            currentStep,
          });

          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: appId,
            fromStatus: null,
            toStatus: 'DRAFT',
            decisionReason: 'Draft pengajuan kemitraan dibuat di portal Kemitraan Saya.',
            actorUserId: user.id,
            actorEmail: user.email,
          });
        });

        await writeAuditLog(db, user.id, 'partnership_draft_created', 'partner_applications', appId, {
          applicationNumber,
          tier,
        });

        const items = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        return res.status(201).json({ ok: true, item: items[0] });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat draf pengajuan.',
        });
      }
    }
  );

  app.patch(
    '/api/partnership/applications/:id',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const appId = String(req.params.id ?? '').trim();

      try {
        const rows = await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.id, appId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan tidak ditemukan.' });
        }
        const existing = rows[0];
        if (existing.userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }
        if (
          existing.applicationStatus !== 'DRAFT' &&
          existing.applicationStatus !== 'REVISION_REQUIRED'
        ) {
          return res.status(400).json({
            ok: false,
            message: 'Hanya pengajuan berstatus DRAFT atau REVISION_REQUIRED yang dapat diubah.',
          });
        }

        const updates: Record<string, unknown> = {};
        if (typeof req.body?.applicantName === 'string' && req.body.applicantName.trim().length >= 2) {
          updates.applicantName = req.body.applicantName.trim();
        }
        if (
          typeof req.body?.companyOrStoreName === 'string' &&
          req.body.companyOrStoreName.trim().length >= 2
        ) {
          updates.companyOrStoreName = req.body.companyOrStoreName.trim();
        }
        if (typeof req.body?.phoneWhatsapp === 'string' && req.body.phoneWhatsapp.trim()) {
          updates.phoneWhatsapp = req.body.phoneWhatsapp.trim();
        }
        if (typeof req.body?.cityProvince === 'string' && req.body.cityProvince.trim()) {
          updates.cityProvince = req.body.cityProvince.trim();
        }
        if (typeof req.body?.district === 'string') {
          updates.district = req.body.district.trim() || null;
        }
        if (typeof req.body?.businessSummary === 'string' && req.body.businessSummary.trim()) {
          updates.businessSummary = req.body.businessSummary.trim();
        }
        if (req.body?.businessDetails && typeof req.body.businessDetails === 'object') {
          updates.businessDetailsJson = JSON.stringify(req.body.businessDetails);
        }
        if (Number.isFinite(Number(req.body?.currentStep))) {
          updates.currentStep = Math.max(1, Math.min(5, Number(req.body.currentStep)));
        }

        if (Object.keys(updates).length > 0) {
          await db
            .update(partnerApplications)
            .set(updates)
            .where(eq(partnerApplications.id, appId));
        }

        const items = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        return res.json({ ok: true, item: items[0] });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui pengajuan.',
        });
      }
    }
  );

  app.post(
    '/api/partnership/applications/:id/agreement',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const appId = String(req.params.id ?? '').trim();
      const accepted = req.body?.accepted === true;
      const signatureText = String(req.body?.signatureText ?? user.fullName).trim();

      if (!accepted || signatureText.length < 2) {
        return res.status(400).json({
          ok: false,
          message: 'Anda wajib mencentang persetujuan perjanjian dan mengisi nama penanda tangan.',
        });
      }

      try {
        const rows = await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.id, appId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan tidak ditemukan.' });
        }
        const existing = rows[0];
        if (existing.userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }

        const nowIso = new Date().toISOString();
        const ipRaw =
          (typeof req.headers['x-forwarded-for'] === 'string'
            ? req.headers['x-forwarded-for'].split(',')[0]
            : req.socket.remoteAddress) || 'unknown';
        const ua = String(req.headers['user-agent'] ?? '').slice(0, 240);

        await db.transaction(async (tx) => {
          await tx.insert(partnerAgreements).values({
            id: crypto.randomUUID(),
            applicationId: appId,
            userId: user.id,
            partnershipTier: existing.partnershipTier,
            agreementVersion: AFFILIATE_RESELLER_AGREEMENT_VERSION,
            acceptedIpHash: hashValue(ipRaw),
            acceptedUserAgent: ua,
            signatureText,
            acceptedAt: nowIso,
          });
          await tx
            .update(partnerApplications)
            .set({ acceptedTermsAt: nowIso })
            .where(eq(partnerApplications.id, appId));
        });

        await writeAuditLog(db, user.id, 'partnership_agreement_signed', 'partner_agreements', appId, {
          tier: existing.partnershipTier,
          version: AFFILIATE_RESELLER_AGREEMENT_VERSION,
        });

        const items = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        return res.json({ ok: true, item: items[0], message: 'Perjanjian kemitraan tercatat.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan persetujuan perjanjian.',
        });
      }
    }
  );

  app.post(
    '/api/partnership/applications/:id/submit',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const appId = String(req.params.id ?? '').trim();

      try {
        const rows = await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.id, appId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan tidak ditemukan.' });
        }
        const appRow = rows[0];
        if (appRow.userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }

        const agreementRows = await db
          .select({ id: partnerAgreements.id })
          .from(partnerAgreements)
          .where(eq(partnerAgreements.applicationId, appId))
          .limit(1);
        const hasAgreement = Boolean(appRow.acceptedTermsAt || agreementRows.length > 0);

        const check = canSubmitPartnerApplication({
          currentStatus: appRow.applicationStatus as UnifiedApplicationStatus,
          tier: appRow.partnershipTier,
          hasAcceptedAgreement: hasAgreement,
          applicantName: appRow.applicantName,
          companyOrStoreName: appRow.companyOrStoreName,
          cityProvince: appRow.cityProvince,
          businessSummary: appRow.businessSummary,
        });
        if (!check.allowed) {
          return res.status(400).json({ ok: false, message: check.reason });
        }

        if (appRow.partnershipTier === 'dgoinks_hub') {
          let detailsObj: Record<string, unknown> = {};
          try {
            detailsObj = appRow.businessDetailsJson ? JSON.parse(appRow.businessDetailsJson) : {};
          } catch {
            detailsObj = {};
          }
          const hubCheck = validateHubApplicationSubmissionInput({
            applicantName: appRow.applicantName,
            companyOrStoreName: appRow.companyOrStoreName,
            phoneWhatsapp: appRow.phoneWhatsapp,
            cityProvince: appRow.cityProvince,
            streetAddress: String(detailsObj.streetAddress ?? ''),
            serviceArea: String(detailsObj.serviceArea ?? appRow.cityProvince),
            storageReadiness: String(
              detailsObj.storageReadiness ?? detailsObj.storageCapacityDesc ?? ''
            ),
            operatingHours: String(
              detailsObj.operatingHours ?? detailsObj.operatingSchedule ?? ''
            ),
            operationalCommitment: detailsObj.operationalCommitment === true,
            businessSummary: appRow.businessSummary,
          });
          if (!hubCheck.valid) {
            return res.status(400).json({
              ok: false,
              message: Object.values(hubCheck.errors)[0] || 'Lengkapi formulir pengajuan DGOINKS HUB.',
              errors: hubCheck.errors,
            });
          }
        }

        const nowIso = new Date().toISOString();
        const isResubmit = appRow.applicationStatus === 'REVISION_REQUIRED';
        const nextAppStatus: UnifiedApplicationStatus = isResubmit ? 'UNDER_REVIEW' : 'SUBMITTED';
        const nextReviewStatus = normalizeUnifiedToLegacyReview(nextAppStatus);

        await db.transaction(async (tx) => {
          await tx
            .update(partnerApplications)
            .set({
              applicationStatus: nextAppStatus,
              reviewStatus: nextReviewStatus,
              reviewNotes: null,
              submittedAt: appRow.submittedAt ?? nowIso,
            })
            .where(eq(partnerApplications.id, appId));

          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: appId,
            fromStatus: appRow.applicationStatus,
            toStatus: nextAppStatus,
            decisionReason: isResubmit
              ? 'Pemohon mengirim ulang revisi pengajuan kemitraan.'
              : 'Pemohon resmi mengirim pengajuan kemitraan untuk ditinjau admin.',
            actorUserId: user.id,
            actorEmail: user.email,
          });
        });

        await emitAdminNotification(db, {
          category: 'partner_application',
          title: `${isResubmit ? 'Revisi' : 'Pengajuan Baru'} Kemitraan (${appRow.partnershipTier})`,
          message: `${appRow.companyOrStoreName} (${user.memberId}) telah mengirim pengajuan kemitraan ${appRow.partnershipTier}.`,
          severity: 'info',
          targetEntity: 'partner_applications',
          targetId: appId,
          createdByUserId: user.id,
        });

        await writeAuditLog(db, user.id, 'partnership_submitted', 'partner_applications', appId, {
          tier: appRow.partnershipTier,
          applicationStatus: nextAppStatus,
        });

        const items = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        return res.json({
          ok: true,
          item: items[0],
          message: 'Pengajuan kemitraan resmi dikirim untuk peninjauan administrator.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengirim pengajuan kemitraan.',
        });
      }
    }
  );

  app.post(
    '/api/partnership/applications/:id/cancel',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const appId = String(req.params.id ?? '').trim();
      const reason = String(req.body?.reason ?? 'Dibatalkan oleh pemohon.').trim();

      try {
        const rows = await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.id, appId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan tidak ditemukan.' });
        }
        const appRow = rows[0];
        if (appRow.userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }
        if (!canCancelPartnerApplication(appRow.applicationStatus as UnifiedApplicationStatus)) {
          return res.status(400).json({
            ok: false,
            message: 'Pengajuan yang sudah disetujui atau ditutup tidak dapat dibatalkan.',
          });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx
            .update(partnerApplications)
            .set({
              applicationStatus: 'CANCELLED',
              reviewStatus: 'rejected',
              cancelledAt: nowIso,
              statusReason: reason,
            })
            .where(eq(partnerApplications.id, appId));
          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: appId,
            fromStatus: appRow.applicationStatus,
            toStatus: 'CANCELLED',
            decisionReason: reason,
            actorUserId: user.id,
            actorEmail: user.email,
          });
        });

        await writeAuditLog(db, user.id, 'partnership_cancelled', 'partner_applications', appId, {
          reason,
        });

        const items = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        return res.json({ ok: true, item: items[0] });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membatalkan pengajuan.',
        });
      }
    }
  );

  // Secure document upload + download (IDOR + traversal protected)
  app.post(
    '/api/partnership/applications/:id/documents',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const appId = String(req.params.id ?? '').trim();
      const docType = String(req.body?.docType ?? 'other').trim();
      const rawFileName = String(req.body?.fileName ?? 'document.pdf').trim();
      const mimeType = String(req.body?.mimeType ?? 'application/pdf').trim().toLowerCase();
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

      if (!ALLOWED_DOC_MIMES.has(mimeType)) {
        return res.status(400).json({
          ok: false,
          message: 'Format dokumen tidak diizinkan. Gunakan JPG, PNG, WEBP, atau PDF.',
        });
      }

      const safeFileName = rawFileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'doc';
      const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const buffer = cleanBase64 ? Buffer.from(cleanBase64, 'base64') : Buffer.from('');
      if (buffer.length > MAX_DOC_BYTES) {
        return res.status(400).json({
          ok: false,
          message: 'Ukuran dokumen maksimal 5 MB.',
        });
      }

      try {
        const appRows = await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.id, appId))
          .limit(1);
        if (appRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan tidak ditemukan.' });
        }
        if (appRows[0].userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }

        ensureUploadRootExists();
        const safeAppDirName = appId.replace(/[^a-zA-Z0-9_-]/g, '');
        const appDir = path.resolve(UPLOAD_ROOT, safeAppDirName);
        if (!appDir.startsWith(UPLOAD_ROOT)) {
          return res.status(400).json({ ok: false, message: 'Path dokumen tidak valid.' });
        }
        if (!fs.existsSync(appDir)) {
          fs.mkdirSync(appDir, { recursive: true });
        }

        const docId = crypto.randomUUID();
        const storedName = `${docId}_${safeFileName}`;
        const fullPath = path.resolve(appDir, storedName);
        if (!fullPath.startsWith(appDir)) {
          return res.status(400).json({ ok: false, message: 'Nama file dokumen tidak aman.' });
        }

        if (buffer.length > 0) {
          fs.writeFileSync(fullPath, buffer);
        } else {
          fs.writeFileSync(fullPath, Buffer.from(`DGOINKS Partner Document Reference: ${safeFileName}`));
        }

        await db.insert(partnerApplicationDocuments).values({
          id: docId,
          applicationId: appId,
          userId: user.id,
          docType,
          fileName: safeFileName,
          mimeType,
          fileSizeBytes: buffer.length,
          storagePath: path.relative(UPLOAD_ROOT, fullPath),
          verificationStatus: 'pending',
        });

        await writeAuditLog(db, user.id, 'partnership_document_uploaded', 'partner_application_documents', docId, {
          applicationId: appId,
          docType,
          fileName: safeFileName,
        });

        const items = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        return res.status(201).json({ ok: true, docId, item: items[0] });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengunggah dokumen kemitraan.',
        });
      }
    }
  );

  app.get(
    '/api/partnership/documents/:docId',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const docId = String(req.params.docId ?? '').trim();
      try {
        const docs = await db
          .select()
          .from(partnerApplicationDocuments)
          .where(eq(partnerApplicationDocuments.id, docId))
          .limit(1);
        if (docs.length === 0) {
          return res.status(404).json({ ok: false, message: 'Dokumen tidak ditemukan.' });
        }
        const doc = docs[0];
        if (doc.userId !== user.id && !canManagePartnershipApplications(user)) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak berwenang mengakses dokumen verifikasi ini.',
          });
        }

        const resolved = path.resolve(UPLOAD_ROOT, doc.storagePath);
        if (!resolved.startsWith(UPLOAD_ROOT) || !fs.existsSync(resolved)) {
          return res.status(404).json({ ok: false, message: 'Berkas dokumen tidak tersedia di penyimpanan.' });
        }

        res.setHeader('Content-Type', doc.mimeType);
        res.setHeader('Content-Disposition', `inline; filename="${doc.fileName}"`);
        return res.sendFile(resolved);
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to retrieve document.',
        });
      }
    }
  );

  // Affiliate Reseller Rp50.000 Registration Payment Flow
  app.post(
    '/api/partnership/applications/:id/payment/initiate',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const appId = String(req.params.id ?? '').trim();
      const paymentMethod = String(req.body?.paymentMethod ?? 'bank_transfer').trim();
      const requestedAmount =
        req.body?.amount !== undefined
          ? Number(req.body.amount)
          : AFFILIATE_RESELLER_REGISTRATION_FEE_IDR;

      try {
        const rows = await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.id, appId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan tidak ditemukan.' });
        }
        const appRow = rows[0];
        if (appRow.userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }

        const isHubTier = appRow.partnershipTier === 'dgoinks_hub';
        if (isHubTier) {
          if (appRow.applicationStatus !== 'APPROVED_PENDING_PAYMENT') {
            return res.status(400).json({
              ok: false,
              message:
                appRow.applicationStatus === 'EXPIRED'
                  ? 'Pengajuan DGOINKS HUB ini sudah kedaluwarsa (melewati batas pembayaran 30 hari).'
                  : 'Tagihan paket DGOINKS HUB PARTNER Rp500.000 baru tersedia setelah Admin menyetujui verifikasi awal pengajuan.',
            });
          }
          if (req.body?.amount !== undefined && Number(req.body.amount) !== DGOINKS_HUB_PACKAGE_PRICE_IDR) {
            return res.status(400).json({
              ok: false,
              message: 'Nominal tagihan paket tunggal DGOINKS HUB PARTNER wajib tepat Rp500.000.',
            });
          }
        } else {
          if (
            requiresRegistrationFee(appRow.partnershipTier) &&
            appRow.applicationStatus !== 'APPROVED_PENDING_PAYMENT'
          ) {
            return res.status(400).json({
              ok: false,
              message:
                'Tagihan pendaftaran Rp50.000 Affiliate Reseller baru dibuka setelah Admin menyetujui pengajuan awal Anda (APPROVED_PENDING_PAYMENT).',
            });
          }
          const amountCheck = validateRegistrationPaymentAmount(appRow.partnershipTier, requestedAmount);
          if (!amountCheck.valid) {
            return res.status(400).json({ ok: false, message: amountCheck.reason });
          }
        }

        const expectedAmount = isHubTier
          ? DGOINKS_HUB_PACKAGE_PRICE_IDR
          : AFFILIATE_RESELLER_REGISTRATION_FEE_IDR;

        const existingPay = await db
          .select()
          .from(partnerPayments)
          .where(eq(partnerPayments.applicationId, appId))
          .orderBy(desc(partnerPayments.createdAt))
          .limit(1);

        if (existingPay.length > 0 && existingPay[0].paymentStatus === 'PAID') {
          return res.json({
            ok: true,
            payment: existingPay[0],
            message: isHubTier
              ? 'Pembayaran paket DGOINKS HUB PARTNER Rp500.000 sudah terverifikasi PAID.'
              : 'Biaya pendaftaran Rp50.000 sudah terverifikasi PAID.',
          });
        }

        const paymentId = existingPay[0]?.id ?? crypto.randomUUID();
        const paymentNumber =
          existingPay[0]?.paymentNumber ?? generateDocCode(isHubTier ? 'HUBPAY' : 'REGPAY');
        const expiresAt = isHubTier
          ? appRow.paymentDueAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
          : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        if (existingPay.length === 0) {
          await db.insert(partnerPayments).values({
            id: paymentId,
            paymentNumber,
            applicationId: appId,
            userId: user.id,
            partnershipTier: appRow.partnershipTier,
            amount: expectedAmount,
            currency: 'IDR',
            paymentMethod,
            paymentChannel: paymentMethod === 'qris' ? 'qris_official' : 'manual_transfer',
            paymentStatus: 'UNPAID',
            expiresAt,
          });
        }

        await writeAuditLog(db, user.id, 'partnership_payment_initiated', 'partner_payments', paymentId, {
          paymentNumber,
          amount: expectedAmount,
          paymentMethod,
        });

        const payRows = await db
          .select()
          .from(partnerPayments)
          .where(eq(partnerPayments.id, paymentId))
          .limit(1);

        return res.status(201).json({
          ok: true,
          payment: payRows[0],
          instructions: {
            beneficiaryName: 'PT AINK JAYA SEJAHTERA',
            bankName: 'BCA / BRI / QRIS Resmi DGOINKS',
            amountIdr: expectedAmount,
            note: `Cantumkan nomor tagihan ${paymentNumber} atau Member ID ${user.memberId}`,
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat tagihan pendaftaran.',
        });
      }
    }
  );

  app.post(
    '/api/partnership/applications/:id/payment/proof',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const appId = String(req.params.id ?? '').trim();
      const gatewayReference = String(req.body?.gatewayReference ?? '').trim();
      const proofNotes = String(req.body?.proofNotes ?? '').trim();
      const proofImageUrl =
        typeof req.body?.proofImageUrl === 'string' && req.body.proofImageUrl.trim()
          ? req.body.proofImageUrl.trim()
          : null;

      if (gatewayReference.length < 4 && proofNotes.length < 4 && !proofImageUrl) {
        return res.status(400).json({
          ok: false,
          message: 'Mohon masukkan nomor referensi transfer atau catatan bukti pembayaran.',
        });
      }

      try {
        const rows = await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.id, appId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan tidak ditemukan.' });
        }
        const appRow = rows[0];
        if (appRow.userId !== user.id) {
          return res.status(403).json({ ok: false, message: 'Akses ditolak.' });
        }

        const isHubTier = appRow.partnershipTier === 'dgoinks_hub';
        if (isHubTier) {
          if (appRow.applicationStatus !== 'APPROVED_PENDING_PAYMENT') {
            return res.status(400).json({
              ok: false,
              message:
                appRow.applicationStatus === 'EXPIRED'
                  ? 'Tagihan sudah kedaluwarsa (EXPIRED) karena melewati batas 30 hari.'
                  : 'Bukti pembayaran DGOINKS HUB PARTNER Rp500.000 hanya dapat dikirim setelah tagihan resmi diterbitkan oleh Admin.',
            });
          }
        } else if (!requiresRegistrationFee(appRow.partnershipTier)) {
          return res.status(400).json({
            ok: false,
            message: 'Kategori kemitraan ini tidak memerlukan biaya pendaftaran.',
          });
        } else if (
          appRow.applicationStatus !== 'APPROVED_PENDING_PAYMENT' &&
          appRow.paymentStatus !== 'FAILED'
        ) {
          return res.status(400).json({
            ok: false,
            message:
              'Bukti pembayaran Rp50.000 Affiliate Reseller hanya dapat dikirim setelah pengajuan memperoleh Persetujuan Awal Admin.',
          });
        }

        const expectedAmount = isHubTier
          ? DGOINKS_HUB_PACKAGE_PRICE_IDR
          : AFFILIATE_RESELLER_REGISTRATION_FEE_IDR;
        const nowIso = new Date().toISOString();
        let paymentId: string;
        const payRows = await db
          .select()
          .from(partnerPayments)
          .where(eq(partnerPayments.applicationId, appId))
          .orderBy(desc(partnerPayments.createdAt))
          .limit(1);

        if (payRows.length === 0) {
          paymentId = crypto.randomUUID();
          await db.insert(partnerPayments).values({
            id: paymentId,
            paymentNumber: generateDocCode(isHubTier ? 'HUBPAY' : 'REGPAY'),
            applicationId: appId,
            userId: user.id,
            partnershipTier: appRow.partnershipTier,
            amount: expectedAmount,
            currency: 'IDR',
            paymentMethod: 'bank_transfer',
            paymentChannel: 'manual_transfer',
            paymentStatus: 'PENDING',
            gatewayReference: gatewayReference || null,
            proofNotes: proofNotes || null,
            proofImageUrl,
          });
        } else {
          if (payRows[0].paymentStatus === 'PAID') {
            return res.json({ ok: true, message: 'Pembayaran sudah terverifikasi PAID.' });
          }
          paymentId = payRows[0].id;
          await db
            .update(partnerPayments)
            .set({
              paymentStatus: 'PENDING',
              gatewayReference: gatewayReference || payRows[0].gatewayReference,
              proofNotes: proofNotes || payRows[0].proofNotes,
              proofImageUrl: proofImageUrl || payRows[0].proofImageUrl,
              rejectionReason: null,
              updatedAt: nowIso,
            })
            .where(eq(partnerPayments.id, paymentId));
        }

        await db
          .update(partnerApplications)
          .set({ paymentStatus: 'PENDING' })
          .where(eq(partnerApplications.id, appId));

        await emitAdminNotification(db, {
          category: 'partner_application',
          title: isHubTier
            ? 'Verifikasi Pembayaran DGOINKS HUB PARTNER (Rp500.000)'
            : 'Verifikasi Pembayaran Pendaftaran Affiliate Reseller (Rp50.000)',
          message: `${appRow.companyOrStoreName} (${user.memberId}) mengunggah bukti pembayaran Rp${expectedAmount.toLocaleString('id-ID')} (${gatewayReference || 'Manual Proof'}). Verifikasi server diperlukan sebelum pesanan paket atau aktivasi diproses.`,
          severity: 'info',
          targetEntity: 'partner_payments',
          targetId: paymentId,
          createdByUserId: user.id,
        });

        await writeAuditLog(db, user.id, 'partnership_payment_proof_submitted', 'partner_payments', paymentId, {
          applicationId: appId,
          amount: expectedAmount,
          gatewayReference,
        });

        const items = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        return res.json({
          ok: true,
          item: items[0],
          message: isHubTier
            ? 'Bukti pembayaran Rp500.000 tercatat (PENDING). Menunggu verifikasi pembayaran di server sebelum pesanan paket diproses.'
            : 'Bukti pembayaran Rp50.000 dikirim untuk verifikasi Admin/Keuangan.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengirim bukti pembayaran.',
        });
      }
    }
  );

  // Signed webhook endpoint (never trusts unsigned calls)
  app.post('/api/payments/partnership/webhook', async (req: Request, res: Response) => {
    const secret = process.env.PARTNERSHIP_WEBHOOK_SECRET?.trim();
    if (!secret) {
      return res.status(503).json({
        ok: false,
        message: 'Payment gateway webhook secret is not configured on server.',
      });
    }
    const sig = String(req.headers['x-dgoinks-webhook-signature'] ?? '');
    const rawBody = JSON.stringify(req.body ?? {});
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    if (
      !sig ||
      sig.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    ) {
      return res.status(401).json({ ok: false, message: 'Invalid webhook signature.' });
    }

    const db = getDb();
    if (!db) return res.status(503).json({ ok: false, message: 'Database unavailable.' });

    const paymentNumber = String(req.body?.paymentNumber ?? '').trim();
    const status = String(req.body?.status ?? '').toUpperCase();
    const gatewayReference = String(req.body?.gatewayReference ?? '').trim() || null;

    if (!paymentNumber || !['PAID', 'FAILED'].includes(status)) {
      return res.status(400).json({ ok: false, message: 'Invalid webhook payload.' });
    }

    const payRows = await db
      .select()
      .from(partnerPayments)
      .where(eq(partnerPayments.paymentNumber, paymentNumber))
      .limit(1);
    if (payRows.length === 0) {
      return res.status(404).json({ ok: false, message: 'Payment record not found.' });
    }

    const pay = payRows[0];
    if (pay.partnershipTier === 'dgoinks_hub' && status === 'PAID') {
      const appRows = await db
        .select()
        .from(partnerApplications)
        .where(eq(partnerApplications.id, pay.applicationId))
        .limit(1);
      if (appRows.length > 0) {
        const result = await verifyHubPaymentAndCreatePackageOrder(db, {
          application: appRows[0],
          actorUserId: null,
          actorEmail: 'payment-gateway-webhook',
          gatewayReference,
          notes: 'Pembayaran Rp500.000 terverifikasi otomatis via payment gateway webhook.',
        });
        if (!result.ok) {
          return res.status(result.statusCode).json(result);
        }
        await writeAuditLog(db, null, 'partnership_payment_webhook', 'partner_payments', pay.id, {
          paymentNumber,
          status,
          packageOrderId: result.packageOrderId,
        });
        return res.json({
          ok: true,
          paymentNumber,
          status,
          packageOrderId: result.packageOrderId,
          orderNumber: result.orderNumber,
        });
      }
    }

    const nowIso = new Date().toISOString();
    await db.transaction(async (tx) => {
      await tx
        .update(partnerPayments)
        .set({
          paymentStatus: status,
          gatewayReference: gatewayReference ?? pay.gatewayReference,
          paidAt: status === 'PAID' ? nowIso : null,
          verifiedAt: nowIso,
          updatedAt: nowIso,
        })
        .where(eq(partnerPayments.id, pay.id));

      await tx
        .update(partnerApplications)
        .set({ paymentStatus: status })
        .where(eq(partnerApplications.id, pay.applicationId));
    });

    await writeAuditLog(db, null, 'partnership_payment_webhook', 'partner_payments', pay.id, {
      paymentNumber,
      status,
    });

    return res.json({ ok: true, paymentNumber, status });
  });

  // ---------------------------------------------------------------------------
  // 3. AFFILIATE RESELLER CLICK TRACKING & 15-MENU DASHBOARD APIs
  // ---------------------------------------------------------------------------
  async function recordAffiliateClick(
    db: DbInstance,
    code: string,
    req: Request,
    res: Response
  ) {
    const trimmedCode = code.trim();
    if (!trimmedCode) return null;

    const policy = await getAffiliateAttributionSettings(db);
    const existingCookie = verifyAffiliateContextCookie(req.headers.cookie);

    const linkRows = await db
      .select()
      .from(affiliateLinks)
      .where(eq(affiliateLinks.linkCode, trimmedCode))
      .limit(1);

    let link = linkRows[0] ?? null;
    let profile: typeof affiliateProfiles.$inferSelect | null = null;

    if (link) {
      const pRows = await db
        .select()
        .from(affiliateProfiles)
        .where(eq(affiliateProfiles.id, link.affiliateProfileId))
        .limit(1);
      profile = pRows[0] ?? null;
    } else {
      const pRows = await db
        .select()
        .from(affiliateProfiles)
        .where(eq(affiliateProfiles.affiliateCode, trimmedCode))
        .limit(1);
      profile = pRows[0] ?? null;
      if (profile) {
        const defaultLinks = await db
          .select()
          .from(affiliateLinks)
          .where(eq(affiliateLinks.affiliateProfileId, profile.id))
          .limit(1);
        link = defaultLinks[0] ?? null;
      }
    }

    if (
      !profile ||
      String(profile.activationStatus ?? '').toUpperCase() !== 'ACTIVE' ||
      !link ||
      !link.isActive
    ) {
      return null;
    }

    const sessionUser = await resolveSessionUser(req).catch(() => null);
    if (sessionUser) {
      const [affOwner] = await db
        .select({ email: users.email, phoneWhatsapp: users.phoneWhatsapp })
        .from(users)
        .where(eq(users.id, profile.userId))
        .limit(1);
      const selfCheck = isSelfReferralByIdentity({
        affiliateUserId: profile.userId,
        affiliateEmail: affOwner?.email,
        affiliatePhone: affOwner?.phoneWhatsapp,
        buyerUserId: sessionUser.id,
        buyerEmail: sessionUser.email,
        buyerPhone: sessionUser.phoneWhatsapp,
      });
      if (selfCheck.isSelf) {
        return {
          affiliateCode: profile.affiliateCode,
          linkCode: link.linkCode,
          linkId: link.id,
          clickId: null,
          productId: link.productId,
          targetPath: sanitizeSafeRelativeRedirectPath(link.targetPath, '/#products'),
          attributed: false,
          selfReferralBlocked: true,
          reason: selfCheck.reason,
        };
      }
    }

    const ipRaw =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]
        : req.socket.remoteAddress) || 'unknown';
    const ua = String(req.headers['user-agent'] ?? '').slice(0, 180);
    const referer = String(req.headers.referer ?? '').slice(0, 240) || null;
    const ipHash = hashValue(ipRaw);

    if (
      policy.model === 'first_click' &&
      existingCookie.valid &&
      !existingCookie.expired &&
      existingCookie.payload
    ) {
      const existingProfiles = await db
        .select()
        .from(affiliateProfiles)
        .where(eq(affiliateProfiles.id, existingCookie.payload.resellerId))
        .limit(1);
      if (
        existingProfiles[0] &&
        String(existingProfiles[0].activationStatus ?? '').toUpperCase() === 'ACTIVE'
      ) {
        return {
          affiliateCode: existingCookie.payload.code,
          linkCode: existingCookie.payload.linkCode,
          linkId: existingCookie.payload.linkId,
          clickId: existingCookie.payload.clickId,
          productId: link.productId,
          targetPath: link.targetPath,
          preservedFirstClick: true,
        };
      }
    }

    const clickId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + policy.cookieTtlDays * 24 * 60 * 60 * 1000).toISOString();
    const sessionId = hashValue(`${ipRaw}|${ua}|${trimmedCode}`);
    const cookiePayload = {
      code: profile.affiliateCode,
      linkCode: link.linkCode,
      linkId: link.id,
      clickId,
      resellerId: profile.id,
      userId: profile.userId,
      attributedAt: nowIso,
      expiresAt,
    };
    const cookieTokenHash = hashValue(`${clickId}:${profile.affiliateCode}:${nowIso}`);

    await db.transaction(async (tx) => {
      await tx.insert(affiliateClickEvents).values({
        id: clickId,
        affiliateLinkId: link!.id,
        affiliateProfileId: profile!.id,
        linkCode: link!.linkCode,
        ipHash,
        userAgent: ua,
        refererUrl: referer,
        sessionId,
        cookieTokenHash,
        expiresAt,
        attributedUserId: sessionUser?.id ?? null,
      });

      await tx
        .update(affiliateLinks)
        .set({
          clicksCount: sql`${affiliateLinks.clicksCount} + 1`,
          updatedAt: nowIso,
        })
        .where(eq(affiliateLinks.id, link!.id));

      await tx
        .update(affiliateProfiles)
        .set({
          totalClicks: sql`${affiliateProfiles.totalClicks} + 1`,
          updatedAt: nowIso,
        })
        .where(eq(affiliateProfiles.id, profile!.id));
    });

    const isHttps =
      Boolean(req.secure) ||
      String(req.headers['x-forwarded-proto'] ?? '').toLowerCase().includes('https');
    res.setHeader(
      'Set-Cookie',
      buildAffiliateCookieHeaders(cookiePayload, policy.cookieTtlDays, isHttps)
    );

    return {
      affiliateCode: profile.affiliateCode,
      linkCode: link.linkCode,
      linkId: link.id,
      clickId,
      productId: link.productId,
      targetPath: link.targetPath,
    };
  }

  app.get('/api/r/:code', async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) return res.redirect('/#products');
    const code = String(req.params.code ?? '').trim();
    try {
      const tracked = await recordAffiliateClick(db, code, req, res);
      if (!tracked) return res.redirect('/#products');
      const fallbackPath = `/#products?ref=${encodeURIComponent(tracked.linkCode || tracked.affiliateCode)}`;
      return res.redirect(sanitizeSafeRelativeRedirectPath(tracked.targetPath, fallbackPath));
    } catch {
      return res.redirect('/#products');
    }
  });

  app.post('/api/affiliate/click', async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) return res.status(503).json({ ok: false });
    const code = String(req.body?.code ?? '').trim();
    if (!code) return res.status(400).json({ ok: false, message: 'Affiliate code required.' });
    try {
      const tracked = await recordAffiliateClick(db, code, req, res);
      if (!tracked) {
        return res.status(404).json({ ok: false, message: 'Active affiliate link not found.' });
      }
      return res.json({
        ok: true,
        attributed: (tracked as { selfReferralBlocked?: boolean }).selfReferralBlocked ? false : true,
        ...tracked,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to track click.',
      });
    }
  });

  app.get('/api/affiliate/attribution-status', async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) return res.json({ ok: true, attributed: false });
    try {
      const policy = await getAffiliateAttributionSettings(db);
      const verified = verifyAffiliateContextCookie(req.headers.cookie);
      const queryRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';

      if (verified.valid && verified.expired && policy.expiredReferralHandling === 'ignore') {
        if (!queryRef) {
          return res.json({ ok: true, attributed: false, reason: 'expired' });
        }
      }

      let lookupCode = '';
      let clickId: string | null = null;
      let linkId: string | null = null;

      if (
        verified.valid &&
        verified.payload &&
        (!verified.expired || policy.expiredReferralHandling !== 'ignore')
      ) {
        lookupCode = verified.payload.linkCode || verified.payload.code;
        clickId = verified.payload.clickId;
        linkId = verified.payload.linkId;
      } else if (verified.legacyCode && !(verified.valid && verified.expired)) {
        lookupCode = verified.legacyCode.split('|')[0]?.trim() || '';
      } else if (queryRef) {
        lookupCode = queryRef;
      }

      if (!lookupCode) {
        return res.json({ ok: true, attributed: false });
      }

      let link =
        (
          await db
            .select()
            .from(affiliateLinks)
            .where(eq(affiliateLinks.linkCode, lookupCode))
            .limit(1)
        )[0] ?? null;

      let profile: typeof affiliateProfiles.$inferSelect | null = null;
      if (link) {
        profile =
          (
            await db
              .select()
              .from(affiliateProfiles)
              .where(eq(affiliateProfiles.id, link.affiliateProfileId))
              .limit(1)
          )[0] ?? null;
      } else {
        profile =
          (
            await db
              .select()
              .from(affiliateProfiles)
              .where(eq(affiliateProfiles.affiliateCode, lookupCode))
              .limit(1)
          )[0] ?? null;
        if (profile) {
          link =
            (
              await db
                .select()
                .from(affiliateLinks)
                .where(eq(affiliateLinks.affiliateProfileId, profile.id))
                .limit(1)
            )[0] ?? null;
        }
      }

      if (!profile || String(profile.activationStatus ?? '').toUpperCase() !== 'ACTIVE') {
        return res.json({ ok: true, attributed: false, reason: 'inactive' });
      }

      const sessionUser = await resolveSessionUser(req).catch(() => null);
      if (sessionUser && sessionUser.id === profile.userId) {
        return res.json({ ok: true, attributed: false, reason: 'self_referral' });
      }

      const partnerRows = await db
        .select({ businessName: partnerProfiles.businessName })
        .from(partnerProfiles)
        .where(eq(partnerProfiles.userId, profile.userId))
        .limit(1);

      return res.json({
        ok: true,
        attributed: true,
        affiliateCode: profile.affiliateCode,
        linkCode: link?.linkCode ?? profile.affiliateCode,
        linkId: linkId ?? link?.id ?? null,
        clickId,
        resellerBusinessName: partnerRows[0]?.businessName || 'Reseller Resmi DGOINKS',
      });
    } catch {
      return res.json({ ok: true, attributed: false });
    }
  });

  app.get(
    '/api/affiliate/overview',
    requireActiveAffiliateReseller,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      try {
        let affRows = await db
          .select()
          .from(affiliateProfiles)
          .where(eq(affiliateProfiles.userId, user.id))
          .limit(1);

        if (affRows.length === 0) {
          // Ensure legacy approved reseller gets an affiliate profile lazily
          const nowIso = new Date().toISOString();
          await db.transaction(async (tx) => {
            await ensureAffiliateProfileAndDefaultLink(tx, {
              userId: user.id,
              memberId: user.memberId,
              partnerTierMembershipId: null,
              businessName: user.partnerProfile?.businessName || user.fullName,
              activationStatus: 'ACTIVE',
              nowIso,
            });
          });
          affRows = await db
            .select()
            .from(affiliateProfiles)
            .where(eq(affiliateProfiles.userId, user.id))
            .limit(1);
        }

        const profile = affRows[0];
        const [
          links,
          recentClicksRaw,
          payoutRows,
          commRows,
          walletRows,
          attrOrders,
          activeProductsRaw,
          stockRows,
          defaultRateRows,
        ] = await Promise.all([
          db
            .select()
            .from(affiliateLinks)
            .where(eq(affiliateLinks.affiliateProfileId, profile.id))
            .orderBy(desc(affiliateLinks.createdAt)),
          db
            .select()
            .from(affiliateClickEvents)
            .where(eq(affiliateClickEvents.affiliateProfileId, profile.id))
            .orderBy(desc(affiliateClickEvents.createdAt))
            .limit(100),
          db
            .select()
            .from(affiliatePayoutRequests)
            .where(eq(affiliatePayoutRequests.affiliateProfileId, profile.id))
            .orderBy(desc(affiliatePayoutRequests.createdAt)),
          db
            .select()
            .from(commissionRecords)
            .where(eq(commissionRecords.partnerUserId, user.id))
            .orderBy(desc(commissionRecords.createdAt)),
          db
            .select()
            .from(partnerWallets)
            .where(eq(partnerWallets.userId, user.id))
            .limit(1),
          db
            .select()
            .from(orders)
            .where(
              or(
                eq(orders.affiliateUserId, user.id),
                eq(orders.affiliateCode, profile.affiliateCode)
              )
            )
            .orderBy(desc(orders.createdAt)),
          db
            .select({
              id: products.id,
              name: products.name,
              slug: products.slug,
              sku: products.sku,
              priceAmount: products.priceAmount,
              unitLabel: products.unitLabel,
              imageUrl: products.imageUrl,
              shortDescription: products.shortDescription,
              description: products.description,
              naturalIngredients: products.naturalIngredients,
              verifiedBenefits: products.verifiedBenefits,
              intendedUse: products.intendedUse,
              originInfo: products.originInfo,
              halalReference: products.halalReference,
              categoryName: productCategories.name,
              affiliateEligible: products.affiliateEligible,
              commissionRateBps: products.commissionRateBps,
              commissionCalculationBasis: products.commissionCalculationBasis,
              commissionEligibilityStatus: products.commissionEligibilityStatus,
            })
            .from(products)
            .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
            .where(eq(products.status, 'active'))
            .orderBy(asc(products.name)),
          db
            .select({
              productId: inventoryStocks.productId,
              totalAvailable: sql<number>`COALESCE(SUM(${inventoryStocks.quantityAvailable}), 0)`,
            })
            .from(inventoryStocks)
            .groupBy(inventoryStocks.productId),
          db
            .select({ settingKey: systemSettings.settingKey, valueJson: systemSettings.valueJson })
            .from(systemSettings)
            .where(
              inArray(systemSettings.settingKey, [
                'affiliate.default_commission_rate_bps',
                'affiliate.minimum_payout_idr',
              ])
            ),
        ]);

        let rawRate: unknown = OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS;
        let minimumPayoutIdr: number | null = null;
        for (const sRow of defaultRateRows) {
          let parsedSetting: unknown = sRow.valueJson;
          try {
            parsedSetting = JSON.parse(sRow.valueJson);
          } catch {
            parsedSetting = sRow.valueJson;
          }
          if (sRow.settingKey === 'affiliate.default_commission_rate_bps') {
            rawRate = parsedSetting;
          } else if (sRow.settingKey === 'affiliate.minimum_payout_idr') {
            const minCandidate = Number(parsedSetting);
            minimumPayoutIdr =
              Number.isInteger(minCandidate) && minCandidate > 0 ? minCandidate : null;
          }
        }
        const parsedRate = Number(rawRate);
        const defaultCommissionRateBps =
          Number.isInteger(parsedRate) && parsedRate > 0 && parsedRate <= 5000
            ? parsedRate
            : OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS;
        const minimumPayoutConfigured = minimumPayoutIdr !== null && minimumPayoutIdr > 0;

        const stockByProductId = new Map<string, number>();
        for (const row of stockRows) {
          stockByProductId.set(row.productId, Number(row.totalAvailable ?? 0));
        }

        const nowIso = new Date().toISOString();
        const pricingCtx = await loadActivePricingContext(
          db,
          activeProductsRaw.map((p) => p.id),
          nowIso
        );

        const walletRow = walletRows[0] ?? null;
        const [ledgerRows, partnerProfileRows] = await Promise.all([
          walletRow
            ? db
                .select()
                .from(walletLedger)
                .where(eq(walletLedger.walletId, walletRow.id))
                .orderBy(desc(walletLedger.createdAt))
                .limit(100)
            : Promise.resolve([]),
          db
            .select({
              bankName: partnerProfiles.bankName,
              bankAccountNumber: partnerProfiles.bankAccountNumber,
              bankAccountHolder: partnerProfiles.bankAccountHolder,
              businessName: partnerProfiles.businessName,
              partnerCode: partnerProfiles.partnerCode,
            })
            .from(partnerProfiles)
            .where(eq(partnerProfiles.userId, user.id))
            .limit(1),
        ]);

        const perProductStatsMap = new Map<
          string,
          { clicksCount: number; ordersCount: number; attributedSalesAmount: number }
        >();
        for (const lnk of links) {
          if (!lnk.productId) continue;
          const prev = perProductStatsMap.get(lnk.productId) ?? {
            clicksCount: 0,
            ordersCount: 0,
            attributedSalesAmount: 0,
          };
          prev.clicksCount += Number(lnk.clicksCount || 0);
          prev.ordersCount += Number(lnk.ordersCount || 0);
          prev.attributedSalesAmount += Number(lnk.attributedSalesAmount || 0);
          perProductStatsMap.set(lnk.productId, prev);
        }

        const activeProducts = activeProductsRaw.map((p) => {
          const effectiveRetailPrice = resolveProductTierWithContext({
            candidates: pricingCtx.candidates,
            policy: pricingCtx.policy,
            productId: p.id,
            priceType: 'retail',
            fallbackBasePrice: p.priceAmount,
            atIso: nowIso,
          });
          const isEligible =
            Boolean(p.affiliateEligible) && p.commissionEligibilityStatus === 'eligible';
          const effectiveRateBps = isEligible
            ? p.commissionRateBps ?? defaultCommissionRateBps
            : 0;
          const estimatedCommissionAmount =
            isEligible && effectiveRetailPrice != null && effectiveRetailPrice > 0
              ? Math.round((effectiveRetailPrice * effectiveRateBps) / 10000)
              : 0;
          const prodStats = perProductStatsMap.get(p.id) ?? {
            clicksCount: 0,
            ordersCount: 0,
            attributedSalesAmount: 0,
          };
          return {
            ...p,
            priceAmount: effectiveRetailPrice,
            affiliateEligible: Boolean(p.affiliateEligible),
            effectiveCommissionRateBps: effectiveRateBps,
            estimatedCommissionAmount,
            availableStock: stockByProductId.has(p.id) ? stockByProductId.get(p.id)! : null,
            clicksCount: prodStats.clicksCount,
            ordersCount: prodStats.ordersCount,
            attributedSalesAmount: prodStats.attributedSalesAmount,
            conversionRatePct: computeAffiliateConversionRate(
              prodStats.clicksCount,
              prodStats.ordersCount
            ),
          };
        });

        const linkByCode = new Map(links.map((lnk) => [lnk.linkCode, lnk]));
        const recentClicks = recentClicksRaw.map((c) => {
          const matchedLink = linkByCode.get(c.linkCode);
          return {
            id: c.id,
            linkCode: c.linkCode,
            productId: matchedLink?.productId ?? null,
            linkTitle: matchedLink?.title ?? c.linkCode,
            ipHash: c.ipHash,
            referer: c.refererUrl ?? null,
            targetPath: matchedLink?.targetPath ?? '/#products',
            createdAt: c.createdAt,
          };
        });

        const envAppUrl = String(process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
        const reqHost = req.get('host')?.trim() ?? '';
        const officialBaseUrl =
          envAppUrl && envAppUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envAppUrl)
            ? envAppUrl
            : reqHost
              ? `${req.protocol}://${reqHost}`
              : '';

        // Attach QR Data URL for primary storefront link using configured origin only (never invent domain)
        const linksWithQr = await Promise.all(
          links.map(async (lnk) => {
            const sharePath = lnk.targetPath || `/#products?ref=${encodeURIComponent(lnk.linkCode)}`;
            const trackingPath = `/api/r/${encodeURIComponent(lnk.linkCode)}`;
            const absoluteTrackingUrl = officialBaseUrl
              ? `${officialBaseUrl}${trackingPath}`
              : trackingPath;
            let qrDataUrl: string | null = null;
            try {
              qrDataUrl = await QRCode.toDataURL(absoluteTrackingUrl, { width: 220, margin: 1 });
            } catch {
              qrDataUrl = null;
            }
            return {
              ...lnk,
              sharePath,
              qrDataUrl,
              conversionRatePct: computeAffiliateConversionRate(
                Number(lnk.clicksCount || 0),
                Number(lnk.ordersCount || 0)
              ),
            };
          })
        );

        // Attach payment status, order item summaries, and commission status on attributed orders
        const ordIds = attrOrders.map((o) => o.id);
        const [ordPayRows, ordItemRows] =
          ordIds.length > 0
            ? await Promise.all([
                db
                  .select({ orderId: payments.orderId, paymentStatus: payments.paymentStatus })
                  .from(payments)
                  .where(inArray(payments.orderId, ordIds)),
                db
                  .select({
                    orderId: orderItems.orderId,
                    productId: orderItems.productId,
                    productNameSnapshot: orderItems.productNameSnapshot,
                    quantity: orderItems.quantity,
                    lineTotal: orderItems.lineTotalAmount,
                  })
                  .from(orderItems)
                  .where(inArray(orderItems.orderId, ordIds)),
              ])
            : [[], []];
        const payStatusMap = new Map(ordPayRows.map((p) => [p.orderId, p.paymentStatus]));
        const commByOrderId = new Map<
          string,
          { status: string; amount: number; baseSalesAmount: number; commissionRateBps: number }
        >();
        for (const c of commRows) {
          if (!commByOrderId.has(c.sourceOrderId)) {
            commByOrderId.set(c.sourceOrderId, {
              status: c.status,
              amount: Number(c.commissionAmount || 0),
              baseSalesAmount: Number(c.eligibleBaseAmount || 0),
              commissionRateBps: Number(c.rateBpsApplied || 0),
            });
          }
        }
        const itemsByOrderId = new Map<
          string,
          Array<{ productId: string; name: string; quantity: number; lineTotal: number }>
        >();
        for (const it of ordItemRows) {
          const list = itemsByOrderId.get(it.orderId) ?? [];
          list.push({
            productId: it.productId,
            name: it.productNameSnapshot,
            quantity: Number(it.quantity || 0),
            lineTotal: Number(it.lineTotal || 0),
          });
          itemsByOrderId.set(it.orderId, list);
        }

        const enrichedOrders = attrOrders.map((o) => {
          let cityLabel = '-';
          try {
            if (o.shippingSnapshotJson) {
              const snap = JSON.parse(o.shippingSnapshotJson) as Record<string, unknown>;
              cityLabel = String(snap.city || snap.province || '-');
            }
          } catch {
            cityLabel = '-';
          }
          const oItems = itemsByOrderId.get(o.id) ?? [];
          const totalQuantity = oItems.reduce((sum, item) => sum + item.quantity, 0);
          const productsSummary =
            oItems.length === 0
              ? '-'
              : oItems.length === 1
                ? oItems[0].name
                : `${oItems[0].name} (+${oItems.length - 1} lainnya)`;
          const commMeta = commByOrderId.get(o.id);
          return {
            id: o.id,
            orderNumber: o.orderNumber,
            orderStatus: o.orderStatus,
            fulfillmentStatus: o.fulfillmentStatus || 'pending',
            paymentStatus: payStatusMap.get(o.id) ?? 'unpaid',
            customerType: (o.customerType === 'guest' || o.customerType === 'member'
              ? o.customerType
              : o.buyerUserId
                ? 'member'
                : 'guest') as 'guest' | 'member',
            subtotalAmount: o.subtotalAmount,
            discountAmount: o.discountAmount,
            shippingCostAmount: o.shippingCostAmount,
            totalAmount: o.totalAmount,
            affiliateCode: o.affiliateCode,
            cityLabel,
            itemsCount: oItems.length,
            totalQuantity,
            productsSummary,
            primaryProductId: oItems[0]?.productId ?? null,
            commissionStatus: commMeta?.status ?? null,
            commissionAmount: commMeta?.amount ?? null,
            commissionBaseAmount: commMeta?.baseSalesAmount ?? null,
            commissionRateBps: commMeta?.commissionRateBps ?? null,
            createdAt: o.createdAt,
          };
        });

        const totalCommissionEarned = commRows
          .filter((c) => c.status !== 'cancelled' && c.status !== 'rejected' && c.status !== 'reversed')
          .reduce((sum, c) => sum + Number(c.commissionAmount || 0), 0);
        const pendingCommissionBalance = commRows
          .filter((c) => c.status === 'pending_review')
          .reduce((sum, c) => sum + Number(c.commissionAmount || 0), 0);
        const approvedCommissionBalance = commRows
          .filter((c) => (c.status === 'approved' || c.status === 'credited') && !c.paidAt)
          .reduce((sum, c) => sum + Number(c.commissionAmount || 0), 0);
        const totalPaidOut = payoutRows
          .filter((p) => p.status === 'paid')
          .reduce((sum, p) => sum + Number(p.requestedAmount || 0), 0);
        const activeReservedPayouts = payoutRows
          .filter((p) => p.status === 'requested' || p.status === 'approved')
          .reduce((sum, p) => sum + Number(p.requestedAmount || 0), 0);
        const walletAvailable = Number(walletRow?.availableBalance ?? 0);
        const authoritativeBalance =
          ledgerRows.length > 0 ? walletAvailable : approvedCommissionBalance;
        const availableForPayout = Math.max(0, authoritativeBalance - activeReservedPayouts);
        const guestOrdersCount = enrichedOrders.filter((o) => o.customerType === 'guest').length;
        const memberOrdersCount = enrichedOrders.filter((o) => o.customerType === 'member').length;

        const eligibleSalesOrders = enrichedOrders.filter(
          (o) =>
            o.paymentStatus === 'paid' &&
            !['cancelled', 'refunded'].includes(String(o.orderStatus).toLowerCase())
        );
        const actualAttributedSalesTotal = eligibleSalesOrders.reduce(
          (sum, o) => sum + Number(o.subtotalAmount || o.totalAmount || 0),
          0
        );
        const totalClicksActual = Math.max(
          Number(profile.totalClicks || 0),
          links.reduce((s, l) => s + Number(l.clicksCount || 0), 0)
        );
        const conversionRatePct = computeAffiliateConversionRate(
          totalClicksActual,
          enrichedOrders.length
        );

        const enrichedCommissions = commRows.map((c) => ({
          ...c,
          canonicalStatus: mapCommissionLifecycleStatus(c.status, {
            isPaidOut: Boolean(c.paidAt),
          }),
        }));

        const ppBank = partnerProfileRows[0] ?? null;
        const resolvedBankName = profile.bankName || ppBank?.bankName || '';
        const resolvedBankAccountNumber = profile.bankAccountNumber || ppBank?.bankAccountNumber || '';
        const resolvedBankAccountHolder = profile.bankAccountHolder || ppBank?.bankAccountHolder || '';
        const hasBankDetails = Boolean(
          resolvedBankName && resolvedBankAccountNumber && resolvedBankAccountHolder
        );
        const resolvedBankVerificationStatus =
          profile.bankVerificationStatus && profile.bankVerificationStatus !== 'UNSET'
            ? profile.bankVerificationStatus
            : hasBankDetails
              ? 'PENDING'
              : 'UNSET';

        return res.json({
          ok: true,
          baseUrl: officialBaseUrl || null,
          defaultCommissionRateBps,
          settings: {
            defaultCommissionRateBps,
            minimumPayoutIdr,
            minimumPayoutConfigured,
          },
          profile: {
            ...profile,
            totalClicks: totalClicksActual,
            totalOrders: Math.max(Number(profile.totalOrders || 0), enrichedOrders.length),
            totalAttributedSales: Math.max(
              Number(profile.totalAttributedSales || 0),
              actualAttributedSalesTotal
            ),
            conversionRatePct,
            availableForPayout,
            pendingCommissionBalance,
            approvedCommissionBalance,
            paidCommissionBalance: totalPaidOut,
            guestOrdersCount,
            memberOrdersCount,
            totalCommissionEarned,
            totalPaidOut,
            committedPayouts: activeReservedPayouts + totalPaidOut,
            activeReservedPayouts,
          },
          wallet: {
            walletNumber: walletRow?.id ?? null,
            availableBalance: availableForPayout,
            pendingBalance: pendingCommissionBalance,
            reservedBalance: activeReservedPayouts,
            totalCredited: Number(walletRow?.totalCredited ?? totalCommissionEarned),
            totalPaidOut,
            ledgerEntries: ledgerRows.map((entry) => {
              const rawAmount = Number(entry.amount || 0);
              const isDebit = String(entry.direction || '').toLowerCase() === 'debit';
              return {
                ...entry,
                entryType: entry.transactionType || 'MUTASI',
                amount: isDebit ? -Math.abs(rawAmount) : Math.abs(rawAmount),
                balanceAfter: Number(entry.balanceAfterAvailable ?? 0),
              };
            }),
          },
          bankProfile: {
            bankName: resolvedBankName,
            bankAccountNumber: resolvedBankAccountNumber,
            bankAccountHolder: resolvedBankAccountHolder,
            verificationStatus: resolvedBankVerificationStatus,
            verifiedAt: profile.bankVerifiedAt ?? null,
            verificationNote: profile.bankVerificationNote ?? null,
          },
          links: linksWithQr,
          recentClicks,
          orders: enrichedOrders,
          sales: eligibleSalesOrders,
          commissions: enrichedCommissions,
          payouts: payoutRows,
          catalogProducts: activeProducts,
          promotionalMaterials: [
            {
              id: 'mat-natural-goodness',
              title: 'Template Edukasi Kebiasaan Alami Keluarga (WhatsApp / IG Story)',
              channel: 'WhatsApp & Instagram',
              caption: `Mulai kebiasaan hidup lebih alami & halal thoyyib bersama produk pilihan DGOINKS (PT AINK JAYA SEJAHTERA). Cek katalog resmi melalui tautan berikut dan rasakan kebaikan bahan alaminya.`,
            },
            {
              id: 'mat-catalog-share',
              title: 'Template Rekomendasi Produk Harian (Direct Message / Komunitas)',
              channel: 'Komunitas & Telegram',
              caption: `Sedang mencari produk perawatan dan minuman alami dengan bahan baku pilihan terverifikasi? Lihat daftar produk DGOINKS terbaru langsung lewat link resmi saya — bebas khawatir, dikirim langsung dari jaringan Hub/Pusat resmi DGOINKS.`,
            },
            {
              id: 'mat-qr-poster',
              title: 'Panduan Promosi QR Code Offline & Kartu Nama',
              channel: 'Cetak / Toko / Acara Komunitas',
              caption: `Gunakan QR Code pada menu QR Promosi untuk dipasang di meja kasir, brosur acara, atau status media sosial agar pelanggan dapat langsung melihat produk resmi melalui atribusi link Anda.`,
            },
          ],
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load affiliate overview.',
        });
      }
    }
  );

  app.post(
    '/api/affiliate/links',
    requireSameOriginForCookieMutation,
    requireActiveAffiliateReseller,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const productId =
        typeof req.body?.productId === 'string' && req.body.productId.trim()
          ? req.body.productId.trim()
          : null;
      const customTitle = String(req.body?.title ?? '').trim();

      try {
        const pRows = await db
          .select()
          .from(affiliateProfiles)
          .where(eq(affiliateProfiles.userId, user.id))
          .limit(1);
        if (pRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Affiliate profile not found.' });
        }
        const profile = pRows[0];

        let title = customTitle || 'Link Kampanye DGOINKS';
        let productSlug: string | null = null;
        let linkType: 'storefront' | 'product' | 'campaign' = 'campaign';

        if (productId) {
          const prodRows = await db
            .select()
            .from(products)
            .where(and(eq(products.id, productId), eq(products.status, 'active')))
            .limit(1);
          if (prodRows.length === 0) {
            return res.status(404).json({ ok: false, message: 'Produk aktif tidak ditemukan.' });
          }
          const prod = prodRows[0];
          productSlug = prod.slug;
          const existingProdLink = await db
            .select()
            .from(affiliateLinks)
            .where(
              and(
                eq(affiliateLinks.affiliateProfileId, profile.id),
                eq(affiliateLinks.productId, prod.id)
              )
            )
            .limit(1);
          if (existingProdLink.length > 0) {
            const ex = existingProdLink[0];
            const cleanExistingPath = `/product/${encodeURIComponent(prod.slug)}?ref=${encodeURIComponent(ex.linkCode)}`;
            if (ex.targetPath !== cleanExistingPath) {
              await db
                .update(affiliateLinks)
                .set({ targetPath: cleanExistingPath, updatedAt: new Date().toISOString() })
                .where(eq(affiliateLinks.id, ex.id));
              return res.json({
                ok: true,
                link: { ...ex, targetPath: cleanExistingPath },
                existing: true,
              });
            }
            return res.json({ ok: true, link: ex, existing: true });
          }

          linkType = 'product';
          title = customTitle || prod.name;
        }

        const linkCode = `${profile.affiliateCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const linkId = crypto.randomUUID();
        const finalTargetPath = productSlug
          ? `/product/${encodeURIComponent(productSlug)}?ref=${encodeURIComponent(linkCode)}`
          : `/#products?ref=${encodeURIComponent(linkCode)}`;

        await db.insert(affiliateLinks).values({
          id: linkId,
          affiliateProfileId: profile.id,
          userId: user.id,
          productId,
          linkCode,
          linkType,
          title,
          targetPath: finalTargetPath,
          isActive: true,
        });

        const created = await db
          .select()
          .from(affiliateLinks)
          .where(eq(affiliateLinks.id, linkId))
          .limit(1);
        return res.status(201).json({ ok: true, link: created[0] });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat link afiliasi produk.',
        });
      }
    }
  );

  app.patch(
    '/api/affiliate/links/:id/toggle',
    requireSameOriginForCookieMutation,
    requireActiveAffiliateReseller,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const linkId = String(req.params.id ?? '').trim();
      try {
        const rows = await db
          .select()
          .from(affiliateLinks)
          .where(and(eq(affiliateLinks.id, linkId), eq(affiliateLinks.userId, user.id)))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Link affiliate tidak ditemukan.' });
        }
        const nextActive =
          typeof req.body?.isActive === 'boolean' ? req.body.isActive : !rows[0].isActive;
        const nowIso = new Date().toISOString();
        await db
          .update(affiliateLinks)
          .set({ isActive: nextActive, updatedAt: nowIso })
          .where(eq(affiliateLinks.id, linkId));
        return res.json({
          ok: true,
          link: { ...rows[0], isActive: nextActive, updatedAt: nowIso },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui status link.',
        });
      }
    }
  );

  app.get(
    '/api/affiliate/links/:id/qr',
    requireActiveAffiliateReseller,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const linkId = String(req.params.id ?? '').trim();
      try {
        const rows = await db
          .select()
          .from(affiliateLinks)
          .where(and(eq(affiliateLinks.id, linkId), eq(affiliateLinks.userId, user.id)))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Link affiliate tidak ditemukan.' });
        }
        const lnk = rows[0];
        const shareUrl = `${req.protocol}://${req.get('host') || 'dgoinks.id'}/api/r/${encodeURIComponent(lnk.linkCode)}`;
        const qrDataUrl = await QRCode.toDataURL(shareUrl, { width: 280, margin: 1 });
        return res.json({
          ok: true,
          linkId: lnk.id,
          linkCode: lnk.linkCode,
          shareUrl,
          targetPath: lnk.targetPath,
          qrDataUrl,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat QR Code link affiliate.',
        });
      }
    }
  );

  app.put(
    '/api/affiliate/bank-profile',
    requireSameOriginForCookieMutation,
    requireActiveAffiliateReseller,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const bankName = String(req.body?.bankName ?? '').trim();
      const bankAccountNumber = String(req.body?.bankAccountNumber ?? '').trim();
      const bankAccountHolder = String(req.body?.bankAccountHolder ?? '').trim();

      if (!bankName || !bankAccountNumber || !bankAccountHolder) {
        return res.status(400).json({
          ok: false,
          message: 'Nama bank, nomor rekening, dan pemilik rekening wajib diisi.',
        });
      }

      try {
        const nowIso = new Date().toISOString();
        const affRows = await db
          .select()
          .from(affiliateProfiles)
          .where(eq(affiliateProfiles.userId, user.id))
          .limit(1);
        const currentAff = affRows[0] ?? null;
        const bankChanged =
          !currentAff ||
          currentAff.bankName !== bankName ||
          currentAff.bankAccountNumber !== bankAccountNumber ||
          currentAff.bankAccountHolder !== bankAccountHolder;
        const nextVerificationStatus = bankChanged
          ? 'PENDING'
          : currentAff.bankVerificationStatus || 'PENDING';

        if (currentAff) {
          await db
            .update(affiliateProfiles)
            .set({
              bankName,
              bankAccountNumber,
              bankAccountHolder,
              bankVerificationStatus: nextVerificationStatus,
              bankVerifiedAt: bankChanged ? null : currentAff.bankVerifiedAt,
              bankVerifiedByUserId: bankChanged ? null : currentAff.bankVerifiedByUserId,
              bankVerificationNote: bankChanged ? null : currentAff.bankVerificationNote,
              updatedAt: nowIso,
            })
            .where(eq(affiliateProfiles.id, currentAff.id));
        }

        const existing = await db
          .select()
          .from(partnerProfiles)
          .where(eq(partnerProfiles.userId, user.id))
          .limit(1);
        if (existing.length > 0) {
          await db
            .update(partnerProfiles)
            .set({
              bankName,
              bankAccountNumber,
              bankAccountHolder,
              updatedAt: nowIso,
            })
            .where(eq(partnerProfiles.id, existing[0].id));
        }
        await writeAuditLog(
          db,
          user.id,
          'affiliate_bank_profile_updated',
          'affiliate_profiles',
          currentAff?.id ?? existing[0]?.id ?? user.id,
          {
            bankName,
            bankAccountNumberMasked: bankAccountNumber.slice(-4),
            bankVerificationStatus: nextVerificationStatus,
          }
        );
        return res.json({
          ok: true,
          bankProfile: {
            bankName,
            bankAccountNumber,
            bankAccountHolder,
            verificationStatus: nextVerificationStatus,
            verifiedAt: bankChanged ? null : currentAff?.bankVerifiedAt ?? null,
            verificationNote: bankChanged ? null : currentAff?.bankVerificationNote ?? null,
          },
          message: bankChanged
            ? 'Data rekening pencairan Affiliate berhasil disimpan dan menunggu verifikasi Admin.'
            : 'Data rekening pencairan Affiliate berhasil diperbarui.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan rekening bank.',
        });
      }
    }
  );

  app.post(
    '/api/affiliate/payouts',
    requireSameOriginForCookieMutation,
    requireActiveAffiliateReseller,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const requestedAmount = Math.floor(Number(req.body?.requestedAmount ?? 0));
      const bankName = String(req.body?.bankName ?? '').trim();
      const bankAccountNumber = String(req.body?.bankAccountNumber ?? '').trim();
      const bankAccountHolder = String(req.body?.bankAccountHolder ?? '').trim();
      const notes = String(req.body?.notes ?? '').trim() || null;

      if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
        return res.status(400).json({
          ok: false,
          message: 'Nominal pencairan harus lebih besar dari Rp0.',
        });
      }
      if (!bankName || !bankAccountNumber || !bankAccountHolder) {
        return res.status(400).json({
          ok: false,
          message: 'Nama bank, nomor rekening, dan nama pemilik rekening wajib diisi.',
        });
      }

      try {
        const minSettingRows = await db
          .select({ valueJson: systemSettings.valueJson })
          .from(systemSettings)
          .where(eq(systemSettings.settingKey, 'affiliate.minimum_payout_idr'))
          .limit(1);
        let configuredMinimumPayout = 0;
        if (minSettingRows[0]?.valueJson != null) {
          try {
            const parsedMin = Number(JSON.parse(minSettingRows[0].valueJson));
            if (Number.isInteger(parsedMin) && parsedMin > 0) {
              configuredMinimumPayout = parsedMin;
            }
          } catch {
            configuredMinimumPayout = 0;
          }
        }
        if (configuredMinimumPayout > 0 && requestedAmount < configuredMinimumPayout) {
          return res.status(400).json({
            ok: false,
            message: `Minimal pengajuan pencairan komisi yang ditetapkan perusahaan adalah Rp${configuredMinimumPayout.toLocaleString('id-ID')}.`,
          });
        }

        const payoutResult = await db.transaction(async (tx) => {
          const [affRows, commRows, walletRows, userPayouts] = await Promise.all([
            tx
              .select()
              .from(affiliateProfiles)
              .where(eq(affiliateProfiles.userId, user.id))
              .limit(1),
            tx
              .select()
              .from(commissionRecords)
              .where(eq(commissionRecords.partnerUserId, user.id)),
            tx
              .select()
              .from(partnerWallets)
              .where(eq(partnerWallets.userId, user.id))
              .limit(1),
            tx
              .select()
              .from(affiliatePayoutRequests)
              .where(eq(affiliatePayoutRequests.userId, user.id)),
          ]);

          if (affRows.length === 0) {
            return {
              ok: false as const,
              status: 404,
              message: 'Profil Affiliate tidak ditemukan.',
            };
          }
          const profile = affRows[0];

          if (
            profile.bankVerificationStatus === 'REJECTED' &&
            profile.bankAccountNumber === bankAccountNumber
          ) {
            return {
              ok: false as const,
              status: 400,
              message:
                'Rekening bank ini ditolak saat verifikasi Admin. Silakan perbarui data rekening Anda terlebih dahulu.',
            };
          }

          const walletRow = walletRows[0] ?? null;
          const existingLedger = walletRow
            ? await tx
                .select({ id: walletLedger.id })
                .from(walletLedger)
                .where(eq(walletLedger.walletId, walletRow.id))
                .limit(1)
            : [];

          const approvedCommSum = commRows
            .filter((c) => (c.status === 'approved' || c.status === 'credited') && !c.paidAt)
            .reduce((sum, c) => sum + Number(c.commissionAmount || 0), 0);
          const committed = userPayouts
            .filter((p) => p.status === 'requested' || p.status === 'approved')
            .reduce((sum, p) => sum + Number(p.requestedAmount || 0), 0);
          const authoritativeBalance =
            existingLedger.length > 0
              ? Number(walletRow?.availableBalance ?? 0)
              : approvedCommSum;
          const available = Math.max(0, authoritativeBalance - committed);

          if (requestedAmount > available) {
            return {
              ok: false as const,
              status: 400,
              message: `Saldo komisi tersedia (${available.toLocaleString('id-ID')} IDR) tidak mencukupi untuk pencairan ini. Komisi Pending tidak dapat dicairkan.`,
            };
          }

          const payoutId = crypto.randomUUID();
          const payoutNumber = generateDocCode('POUT');
          await tx.insert(affiliatePayoutRequests).values({
            id: payoutId,
            payoutNumber,
            affiliateProfileId: profile.id,
            userId: user.id,
            requestedAmount,
            currency: 'IDR',
            bankName,
            bankAccountNumber,
            bankAccountHolder,
            status: 'requested',
            notes,
          });

          return {
            ok: true as const,
            payoutId,
            payoutNumber,
            bankVerificationStatus: profile.bankVerificationStatus,
          };
        });

        if (!payoutResult.ok) {
          return res.status(payoutResult.status).json({
            ok: false,
            message: payoutResult.message,
          });
        }

        await writeAuditLog(
          db,
          user.id,
          'affiliate_payout_requested',
          'affiliate_payout_requests',
          payoutResult.payoutId,
          {
            payoutNumber: payoutResult.payoutNumber,
            requestedAmount,
            bankVerificationStatus: payoutResult.bankVerificationStatus,
          }
        );

        return res.status(201).json({
          ok: true,
          payoutNumber: payoutResult.payoutNumber,
          message:
            payoutResult.bankVerificationStatus === 'VERIFIED'
              ? 'Pengajuan pencairan komisi dikirim ke tim Keuangan PT AINK JAYA SEJAHTERA.'
              : 'Pengajuan pencairan dikirim. Tim Keuangan akan memverifikasi data rekening bank Anda sebelum melakukan transfer.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengajukan pencairan komisi.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 4. SUPPLIER WORKSPACE & PRODUCT PROPOSAL APIs
  // ---------------------------------------------------------------------------
  app.get('/api/supplier/overview', requireActiveSupplier, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    try {
      const [supRows, proposals, categories] = await Promise.all([
        db.select().from(suppliers).where(eq(suppliers.userId, user.id)).limit(1),
        db
          .select()
          .from(supplierProductProposals)
          .where(eq(supplierProductProposals.userId, user.id))
          .orderBy(desc(supplierProductProposals.createdAt)),
        db
          .select({ id: productCategories.id, name: productCategories.name })
          .from(productCategories)
          .where(eq(productCategories.isActive, true))
          .orderBy(asc(productCategories.sortOrder)),
      ]);
      return res.json({
        ok: true,
        supplier: supRows[0] ?? null,
        proposals,
        categories,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to load supplier overview.',
      });
    }
  });

  app.post(
    '/api/supplier/products',
    requireSameOriginForCookieMutation,
    requireActiveSupplier,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;

      const input = {
        productName: String(req.body?.productName ?? '').trim(),
        unitLabel: String(req.body?.unitLabel ?? '').trim(),
        naturalIngredients: String(req.body?.naturalIngredients ?? '').trim(),
        proposedHppAmount: Number(req.body?.proposedHppAmount ?? 0),
        proposedRetailPriceAmount: Number(req.body?.proposedRetailPriceAmount ?? 0),
        description: String(req.body?.description ?? '').trim(),
      };

      const check = evaluateSupplierProductProposalInput(input);
      if (!check.valid) {
        return res.status(400).json({
          ok: false,
          message: 'Periksa kembali kelengkapan usulan produk supplier.',
          errors: check.errors,
        });
      }

      try {
        const supRows = await db
          .select()
          .from(suppliers)
          .where(eq(suppliers.userId, user.id))
          .limit(1);
        if (supRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Supplier record not found.' });
        }
        const supplier = supRows[0];
        const proposalId = crypto.randomUUID();
        const proposalNumber = generateDocCode('SUPPROD');

        await db.insert(supplierProductProposals).values({
          id: proposalId,
          proposalNumber,
          supplierId: supplier.id,
          userId: user.id,
          organizationId: supplier.organizationId ?? null,
          categoryId:
            typeof req.body?.categoryId === 'string' && req.body.categoryId.trim()
              ? req.body.categoryId.trim()
              : null,
          productName: input.productName,
          proposedSku:
            typeof req.body?.proposedSku === 'string' && req.body.proposedSku.trim()
              ? req.body.proposedSku.trim().toUpperCase()
              : null,
          unitLabel: input.unitLabel,
          naturalIngredients: input.naturalIngredients,
          halalReference:
            typeof req.body?.halalReference === 'string'
              ? req.body.halalReference.trim() || null
              : null,
          originInfo:
            typeof req.body?.originInfo === 'string' ? req.body.originInfo.trim() || null : null,
          proposedHppAmount: Math.round(input.proposedHppAmount),
          proposedRetailPriceAmount: Math.round(input.proposedRetailPriceAmount),
          description: input.description,
          imageUrl:
            typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() || null : null,
          status: 'pending_review', // STRICT: never auto-publish to catalog
        });

        await emitAdminNotification(db, {
          category: 'governance',
          title: `Usulan Produk Supplier Baru (${proposalNumber})`,
          message: `${supplier.name} mengusulkan produk "${input.productName}" (status: pending_review).`,
          severity: 'info',
          targetEntity: 'supplier_product_proposals',
          targetId: proposalId,
          createdByUserId: user.id,
        });

        await writeAuditLog(db, user.id, 'supplier_product_proposed', 'supplier_product_proposals', proposalId, {
          proposalNumber,
          productName: input.productName,
        });

        const created = await db
          .select()
          .from(supplierProductProposals)
          .where(eq(supplierProductProposals.id, proposalId))
          .limit(1);

        return res.status(201).json({
          ok: true,
          item: created[0],
          message:
            'Usulan produk supplier berhasil disimpan dengan status "pending_review". Produk tidak dipublikasikan sebelum disetujui admin.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengirim usulan produk supplier.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. ADMIN CONSOLE: PARTNERSHIP MANAGEMENT (13 SUBMENUS)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/partnership/applications',
    requirePartnershipStaff,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const submenu = String(req.query.submenu ?? 'pm_all') as AdminPartnershipSubmenuId;
      const search = String(req.query.search ?? '').trim().toLowerCase();

      try {
        await sweepHubApplicationDeadlines(db).catch(() => null);
        const allItems = await loadEnrichedApplications(db);
        const filteredByMenu = filterAdminApplicationsBySubmenu(allItems, submenu);
        const items = search
          ? filteredByMenu.filter((item) =>
              [
                item.applicationNumber,
                item.applicantName,
                item.companyOrStoreName,
                item.email,
                item.cityProvince,
                item.applicantMemberId,
                item.partnershipTier,
              ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase()
                .includes(search)
            )
          : filteredByMenu;

        const counts = {
          pm_all: allItems.length,
          pm_resellers: filterAdminApplicationsBySubmenu(allItems, 'pm_resellers').length,
          pm_hubs: filterAdminApplicationsBySubmenu(allItems, 'pm_hubs').length,
          pm_distributors: filterAdminApplicationsBySubmenu(allItems, 'pm_distributors').length,
          pm_suppliers: filterAdminApplicationsBySubmenu(allItems, 'pm_suppliers').length,
          pm_pending: filterAdminApplicationsBySubmenu(allItems, 'pm_pending').length,
          pm_revisions: filterAdminApplicationsBySubmenu(allItems, 'pm_revisions').length,
          pm_approved: filterAdminApplicationsBySubmenu(allItems, 'pm_approved').length,
          pm_rejected: filterAdminApplicationsBySubmenu(allItems, 'pm_rejected').length,
          pm_payments: filterAdminApplicationsBySubmenu(allItems, 'pm_payments').length,
          pm_activation: filterAdminApplicationsBySubmenu(allItems, 'pm_activation').length,
        };

        const [supplierProposals, payoutRequests] = await Promise.all([
          db
            .select()
            .from(supplierProductProposals)
            .orderBy(desc(supplierProductProposals.createdAt)),
          db
            .select()
            .from(affiliatePayoutRequests)
            .orderBy(desc(affiliatePayoutRequests.createdAt)),
        ]);

        return res.json({
          ok: true,
          items,
          counts,
          supplierProposals,
          payoutRequests,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat manajemen kemitraan.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/partnership/audit-logs',
    requirePartnershipStaff,
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [logs, histories] = await Promise.all([
          db
            .select({
              id: auditLogs.id,
              actorUserId: auditLogs.actorUserId,
              actorEmail: users.email,
              actorRole: auditLogs.actorRole,
              action: auditLogs.action,
              targetTable: auditLogs.targetTable,
              targetId: auditLogs.targetId,
              detailsJson: auditLogs.detailsJson,
              createdAt: auditLogs.createdAt,
            })
            .from(auditLogs)
            .leftJoin(users, eq(auditLogs.actorUserId, users.id))
            .where(
              or(
                eq(auditLogs.eventType, 'partnership'),
                inArray(auditLogs.targetTable, [
                  'partner_applications',
                  'partner_payments',
                  'partner_tier_memberships',
                  'partner_agreements',
                  'affiliate_profiles',
                  'affiliate_payout_requests',
                  'supplier_product_proposals',
                ])
              )
            )
            .orderBy(desc(auditLogs.createdAt))
            .limit(150),
          db
            .select()
            .from(partnerApprovalHistory)
            .orderBy(desc(partnerApprovalHistory.createdAt))
            .limit(150),
        ]);

        return res.json({ ok: true, auditLogs: logs, approvalHistory: histories });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat log audit kemitraan.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/partnership/applications/:id/action',
    requireSameOriginForCookieMutation,
    requirePartnershipStaff,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const appId = String(req.params.id ?? '').trim();
      const action = String(req.body?.action ?? '').trim();
      const reason = String(req.body?.reason ?? '').trim() || null;
      const activateImmediately = req.body?.activateImmediately !== false;

      if (
        ![
          'mark_under_review',
          'request_revision',
          'initial_approve',
          'verify_payment',
          'reject_payment',
          'prepare_hub_package',
          'deliver_hub_package',
          'approve',
          'activate',
          'reject',
          'suspend',
          'revoke',
        ].includes(action)
      ) {
        return res.status(400).json({ ok: false, message: 'Aksi manajemen kemitraan tidak valid.' });
      }

      // Only admin/super_admin/ceo may approve/activate/reject/suspend/revoke/fulfill; finance_officer may verify/reject payment
      const isFinanceAction = action === 'verify_payment' || action === 'reject_payment';
      if (!isFinanceAction && !isAdminRole(actor.roleCode) && actor.roleCode !== 'ceo') {
        return res.status(403).json({
          ok: false,
          message: 'Hanya Admin, Super Admin, atau CEO yang dapat menyetujui, mengaktifkan, atau menolak pengajuan kemitraan.',
        });
      }

      if (
        ['request_revision', 'reject', 'reject_payment', 'suspend', 'revoke'].includes(action) &&
        !reason
      ) {
        return res.status(400).json({
          ok: false,
          message: 'Alasan keputusan wajib diisi untuk aksi revisi, penolakan, penangguhan, atau pencabutan.',
        });
      }

      try {
        const enriched = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        if (enriched.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pengajuan kemitraan tidak ditemukan.' });
        }
        const application = enriched[0];
        const tier = application.partnershipTier as PartnershipTierCode;
        const nowIso = new Date().toISOString();

        // Non-self-approval rule on all approval/payment verification/rejection actions
        if (
          [
            'initial_approve',
            'verify_payment',
            'approve',
            'activate',
            'reject',
            'prepare_hub_package',
            'deliver_hub_package',
          ].includes(action) &&
          ((application.userId && application.userId === actor.id) ||
            application.email.toLowerCase() === actor.email.toLowerCase())
        ) {
          return res.status(403).json({
            ok: false,
            message: 'Pengguna tidak diperbolehkan memverifikasi atau menyetujui pengajuan miliknya sendiri.',
          });
        }

        if (action === 'mark_under_review') {
          await db.transaction(async (tx) => {
            await tx
              .update(partnerApplications)
              .set({
                applicationStatus: 'UNDER_REVIEW',
                reviewStatus: 'under_review',
                reviewedByUserId: actor.id,
                reviewedAt: nowIso,
              })
              .where(eq(partnerApplications.id, appId));
            await tx.insert(partnerApprovalHistory).values({
              id: crypto.randomUUID(),
              applicationId: appId,
              fromStatus: application.applicationStatus,
              toStatus: 'UNDER_REVIEW',
              decisionReason: reason || 'Pengajuan masuk tahap peninjauan admin.',
              actorUserId: actor.id,
              actorEmail: actor.email,
            });
          });
        } else if (action === 'request_revision') {
          await db.transaction(async (tx) => {
            await tx
              .update(partnerApplications)
              .set({
                applicationStatus: 'REVISION_REQUIRED',
                reviewStatus: 'revision_required',
                reviewNotes: reason,
                reviewedByUserId: actor.id,
                reviewedAt: nowIso,
                statusReason: reason,
              })
              .where(eq(partnerApplications.id, appId));
            await tx.insert(partnerApprovalHistory).values({
              id: crypto.randomUUID(),
              applicationId: appId,
              fromStatus: application.applicationStatus,
              toStatus: 'REVISION_REQUIRED',
              decisionReason: reason,
              actorUserId: actor.id,
              actorEmail: actor.email,
            });
          });
        } else if (action === 'verify_payment') {
          if (tier === 'dgoinks_hub') {
            const rawAppRows = await db
              .select()
              .from(partnerApplications)
              .where(eq(partnerApplications.id, appId))
              .limit(1);
            const hubPayRes = await verifyHubPaymentAndCreatePackageOrder(db, {
              application: rawAppRows[0],
              actorUserId: actor.id,
              actorEmail: actor.email,
              gatewayReference:
                typeof req.body?.gatewayReference === 'string'
                  ? req.body.gatewayReference.trim() || null
                  : null,
              notes: reason,
            });
            if (!hubPayRes.ok) {
              return res.status(hubPayRes.statusCode).json(hubPayRes);
            }
            await writeAuditLog(
              db,
              actor.id,
              'partnership_admin_verify_hub_payment',
              'partner_applications',
              appId,
              {
                tier,
                packageOrderId: hubPayRes.packageOrderId,
                orderNumber: hubPayRes.orderNumber,
                idempotentReplay: Boolean(hubPayRes.idempotentReplay),
              }
            );
            const updatedItems = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
            return res.json({
              ok: true,
              item: updatedItems[0],
              packageOrderId: hubPayRes.packageOrderId,
              orderNumber: hubPayRes.orderNumber,
              idempotentReplay: Boolean(hubPayRes.idempotentReplay),
              message: hubPayRes.message,
            });
          }

          if (!requiresRegistrationFee(tier)) {
            return res.status(400).json({
              ok: false,
              message: 'Tier kemitraan ini tidak memiliki biaya pendaftaran.',
            });
          }
          const pay = application.payment;
          if (!pay) {
            return res.status(400).json({
              ok: false,
              message: 'Belum ada tagihan atau bukti pembayaran Rp50.000 pada pengajuan ini.',
            });
          }
          if (application.applicationStatus !== 'APPROVED_PENDING_PAYMENT') {
            return res.status(400).json({
              ok: false,
              message:
                'Pembayaran Rp50.000 hanya dapat diverifikasi setelah Admin memberikan Persetujuan Awal (APPROVED_PENDING_PAYMENT).',
            });
          }
          if (pay.amount !== AFFILIATE_RESELLER_REGISTRATION_FEE_IDR) {
            return res.status(400).json({
              ok: false,
              message: 'Nominal pembayaran tidak sesuai ketentuan tetap Rp50.000.',
            });
          }

          await db.transaction(async (tx) => {
            await tx
              .update(partnerPayments)
              .set({
                paymentStatus: 'PAID',
                verifiedByUserId: actor.id,
                verifiedAt: nowIso,
                paidAt: pay.paidAt ?? nowIso,
                updatedAt: nowIso,
              })
              .where(eq(partnerPayments.id, pay.id));
            await tx
              .update(partnerApplications)
              .set({
                paymentStatus: 'PAID',
                applicationStatus: 'PAYMENT_VERIFIED',
                activationStatus: 'INACTIVE',
              })
              .where(eq(partnerApplications.id, appId));
            await tx.insert(partnerApprovalHistory).values({
              id: crypto.randomUUID(),
              applicationId: appId,
              fromStatus: pay.paymentStatus,
              toStatus: 'PAYMENT_VERIFIED',
              decisionReason:
                reason ||
                'Pembayaran pendaftaran Rp50.000 terverifikasi lunas (PAID). Menunggu aktivasi Admin.',
              actorUserId: actor.id,
              actorEmail: actor.email,
            });
          });
        } else if (action === 'prepare_hub_package') {
          if (tier !== 'dgoinks_hub') {
            return res.status(400).json({
              ok: false,
              message: 'Aksi ini khusus untuk pengajuan DGOINKS HUB.',
            });
          }
          const rawAppRows = await db
            .select()
            .from(partnerApplications)
            .where(eq(partnerApplications.id, appId))
            .limit(1);
          const prepRes = await prepareHubPackageOrder(db, {
            application: rawAppRows[0],
            actorUserId: actor.id,
            actorEmail: actor.email,
            notes: reason,
          });
          if (!prepRes.ok) return res.status(prepRes.statusCode).json(prepRes);
          await writeAuditLog(db, actor.id, 'hub_package_preparation_started', 'partner_applications', appId, { reason });
          const updatedItems = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
          return res.json({ ok: true, item: updatedItems[0], message: prepRes.message });
        } else if (action === 'deliver_hub_package') {
          if (tier !== 'dgoinks_hub') {
            return res.status(400).json({
              ok: false,
              message: 'Aksi ini khusus untuk pengajuan DGOINKS HUB.',
            });
          }
          const rawAppRows = await db
            .select()
            .from(partnerApplications)
            .where(eq(partnerApplications.id, appId))
            .limit(1);
          const delivRes = await deliverHubPackageOrder(db, {
            application: rawAppRows[0],
            actorUserId: actor.id,
            actorEmail: actor.email,
            courierName: typeof req.body?.courierName === 'string' ? req.body.courierName : null,
            trackingNumber: typeof req.body?.trackingNumber === 'string' ? req.body.trackingNumber : null,
            deliveryProofUrl: typeof req.body?.deliveryProofUrl === 'string' ? req.body.deliveryProofUrl : null,
            deliveryProofNotes:
              typeof req.body?.deliveryProofNotes === 'string'
                ? req.body.deliveryProofNotes
                : reason,
          });
          if (!delivRes.ok) return res.status(delivRes.statusCode).json(delivRes);
          await writeAuditLog(db, actor.id, 'hub_package_delivered_proof_recorded', 'partner_applications', appId, {
            courierName: req.body?.courierName ?? null,
            trackingNumber: req.body?.trackingNumber ?? null,
            deliveryProofUrl: req.body?.deliveryProofUrl ?? null,
          });
          const updatedItems = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
          return res.json({ ok: true, item: updatedItems[0], message: delivRes.message });
        } else if (action === 'reject_payment') {
          const pay = application.payment;
          if (!pay) {
            return res.status(404).json({ ok: false, message: 'Data pembayaran tidak ditemukan.' });
          }
          await db.transaction(async (tx) => {
            await tx
              .update(partnerPayments)
              .set({
                paymentStatus: 'FAILED',
                verifiedByUserId: actor.id,
                verifiedAt: nowIso,
                rejectionReason: reason,
                updatedAt: nowIso,
              })
              .where(eq(partnerPayments.id, pay.id));
            await tx
              .update(partnerApplications)
              .set({ paymentStatus: 'FAILED' })
              .where(eq(partnerApplications.id, appId));
            await tx.insert(partnerApprovalHistory).values({
              id: crypto.randomUUID(),
              applicationId: appId,
              fromStatus: pay.paymentStatus,
              toStatus: 'PAYMENT_FAILED',
              decisionReason: reason,
              actorUserId: actor.id,
              actorEmail: actor.email,
            });
          });
        } else if (
          action === 'initial_approve' ||
          (action === 'approve' &&
            tier === 'reseller' &&
            ['SUBMITTED', 'UNDER_REVIEW'].includes(application.applicationStatus) &&
            application.paymentStatus !== 'PAID')
        ) {
          const initCheck = canAdminInitialApproveAffiliate({
            actorUserId: actor.id,
            actorEmail: actor.email,
            applicantUserId: application.userId,
            applicantEmail: application.email,
            tier,
            applicationStatus: application.applicationStatus,
            hasAcceptedAgreement: Boolean(application.acceptedTermsAt || application.agreement),
          });
          if (!initCheck.allowed) {
            return res.status(400).json({ ok: false, message: initCheck.reason });
          }
          await db.transaction(async (tx) => {
            await tx
              .update(partnerApplications)
              .set({
                applicationStatus: 'APPROVED_PENDING_PAYMENT',
                paymentStatus: application.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
                activationStatus: 'INACTIVE',
                reviewStatus: 'under_review',
                reviewNotes: reason,
                reviewedByUserId: actor.id,
                reviewedAt: nowIso,
                approvedAt: nowIso,
                statusReason:
                  reason || 'Persetujuan awal diberikan. Tagihan pendaftaran Affiliate Rp50.000 dibuka.',
              })
              .where(eq(partnerApplications.id, appId));

            const existingPay = await tx
              .select({ id: partnerPayments.id })
              .from(partnerPayments)
              .where(eq(partnerPayments.applicationId, appId))
              .limit(1);
            if (existingPay.length === 0 && application.userId) {
              await tx.insert(partnerPayments).values({
                id: crypto.randomUUID(),
                paymentNumber: generateDocCode('REGPAY'),
                applicationId: appId,
                userId: application.userId,
                partnershipTier: 'reseller',
                amount: AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
                currency: 'IDR',
                paymentMethod: 'bank_transfer',
                paymentChannel: 'manual_transfer',
                paymentStatus: 'UNPAID',
                expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
              });
            }

            await tx.insert(partnerApprovalHistory).values({
              id: crypto.randomUUID(),
              applicationId: appId,
              fromStatus: application.applicationStatus,
              toStatus: 'APPROVED_PENDING_PAYMENT',
              decisionReason:
                reason ||
                'Persetujuan awal disetujui Admin; pemohon dipersilakan melunasi biaya pendaftaran Rp50.000.',
              actorUserId: actor.id,
              actorEmail: actor.email,
            });
          });
        } else if (action === 'approve' || action === 'activate') {
          if (tier === 'dgoinks_hub') {
            const rawAppRows = await db
              .select()
              .from(partnerApplications)
              .where(eq(partnerApplications.id, appId))
              .limit(1);
            if (action === 'approve') {
              const initRes = await approveHubInitialAndEmitInvoice(db, {
                application: rawAppRows[0],
                actorUserId: actor.id,
                actorEmail: actor.email,
                reason,
              });
              if (!initRes.ok) return res.status(initRes.statusCode).json(initRes);
              await writeAuditLog(db, actor.id, 'hub_initial_approved_invoice_500k', 'partner_applications', appId, {
                paymentDueAt: initRes.paymentDueAt,
                amount: DGOINKS_HUB_PACKAGE_PRICE_IDR,
              });
              const updatedItems = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
              return res.json({ ok: true, item: updatedItems[0], message: initRes.message });
            } else {
              const actRes = await activateHubAfterDelivery(db, {
                application: rawAppRows[0],
                actorUserId: actor.id,
                actorEmail: actor.email,
                reason,
              });
              if (!actRes.ok) return res.status(actRes.statusCode).json(actRes);
              await writeAuditLog(db, actor.id, 'hub_partner_activated_post_delivery', 'partner_applications', appId, {
                memberId: application.applicantMemberId,
                packageOrderId: application.packageOrderId,
              });
              const updatedItems = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
              return res.json({ ok: true, item: updatedItems[0], message: actRes.message });
            }
          }

          if (action === 'approve') {
            const approveCheck = canAdminApproveApplication({
              actorUserId: actor.id,
              actorEmail: actor.email,
              applicantUserId: application.userId,
              applicantEmail: application.email,
              tier,
              applicationStatus: application.applicationStatus,
              paymentStatus: application.paymentStatus,
              hasAcceptedAgreement: Boolean(application.acceptedTermsAt || application.agreement),
            });
            if (!approveCheck.allowed) {
              return res.status(400).json({ ok: false, message: approveCheck.reason });
            }
          } else {
            const actCheck = canActivatePartnerMembership({
              tier,
              applicationStatus: application.applicationStatus,
              paymentStatus: application.paymentStatus,
            });
            if (!actCheck.allowed) {
              return res.status(400).json({ ok: false, message: actCheck.reason });
            }
          }

          if (!application.userId) {
            return res.status(400).json({
              ok: false,
              message: 'Pengajuan harus terhubung ke akun Member terdaftar sebelum dapat disetujui.',
            });
          }

          const targetUserRows = await db
            .select({ id: users.id, memberId: users.memberId, fullName: users.fullName })
            .from(users)
            .where(eq(users.id, application.userId))
            .limit(1);
          if (targetUserRows.length === 0) {
            return res.status(404).json({ ok: false, message: 'Akun pengguna pemohon tidak ditemukan.' });
          }
          const targetUser = targetUserRows[0];

          const finalActivationStatus: UnifiedActivationStatus =
            action === 'activate' || activateImmediately ? 'ACTIVE' : 'PENDING_ACTIVATION';

          await db.transaction(async (tx) => {
            const membership = await ensurePartnerTierMembership(tx, {
              userId: targetUser.id,
              organizationId: application.organizationId ?? null,
              applicationId: appId,
              tier,
              businessName: application.companyOrStoreName,
              cityProvince: application.cityProvince,
              activationStatus: finalActivationStatus,
              actorUserId: actor.id,
              nowIso,
            });

            await tx
              .update(partnerApplications)
              .set({
                applicationStatus: action === 'activate' ? 'ACTIVE' : 'APPROVED',
                activationStatus: finalActivationStatus,
                reviewStatus: 'approved',
                reviewNotes: reason,
                reviewedByUserId: actor.id,
                reviewedAt: application.reviewedAt ?? nowIso,
                approvedAt: application.approvedAt ?? nowIso,
                activatedAt:
                  finalActivationStatus === 'ACTIVE'
                    ? application.activatedAt ?? nowIso
                    : application.activatedAt,
                partnerTierMembershipId: membership.id,
                statusReason: reason,
              })
              .where(eq(partnerApplications.id, appId));

            await tx.insert(partnerApprovalHistory).values({
              id: crypto.randomUUID(),
              applicationId: appId,
              fromStatus: application.applicationStatus,
              toStatus: finalActivationStatus === 'ACTIVE' ? 'ACTIVE' : 'APPROVED',
              decisionReason:
                reason ||
                (finalActivationStatus === 'ACTIVE'
                  ? `Kemitraan ${tier} disetujui dan diaktifkan pada akun ${targetUser.memberId}.`
                  : `Kemitraan ${tier} disetujui, menunggu aktivasi operasional.`),
              actorUserId: actor.id,
              actorEmail: actor.email,
            });

            if (finalActivationStatus === 'ACTIVE') {
              await syncUserRoleGrant(tx, {
                userId: targetUser.id,
                roleCode: tier,
                actorUserId: actor.id,
                nowIso,
              });

              if (tier === 'reseller') {
                await ensureAffiliateProfileAndDefaultLink(tx, {
                  userId: targetUser.id,
                  memberId: targetUser.memberId || 'MEMBER',
                  partnerTierMembershipId: membership.id,
                  businessName: application.companyOrStoreName,
                  activationStatus: 'ACTIVE',
                  nowIso,
                });
              }

              if (tier === 'supplier') {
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

              // Keep legacy partnerProfiles in sync ONLY if user has no incompatible primary partner_profile,
              // so Hub / Operational tools continue working seamlessly (ZERO physical warehouse created for Affiliate Resellers)
              const existingLegacy = await tx
                .select()
                .from(partnerProfiles)
                .where(eq(partnerProfiles.userId, targetUser.id))
                .limit(1);

              let legacyPartnerId: string;
              if (existingLegacy.length === 0) {
                legacyPartnerId = crypto.randomUUID();
                await tx.insert(partnerProfiles).values({
                  id: legacyPartnerId,
                  userId: targetUser.id,
                  partnerCode: membership.partnerCode,
                  partnerTier: tier,
                  businessName: application.companyOrStoreName,
                  contactPerson: application.applicantName,
                  phoneWhatsapp: application.phoneWhatsapp,
                  cityProvince: application.cityProvince,
                  verificationStatus: 'approved',
                  isPublicListed: false,
                  approvedByUserId: actor.id,
                  approvedAt: nowIso,
                });
              } else {
                legacyPartnerId = existingLegacy[0].id;
                if (existingLegacy[0].partnerTier === tier) {
                  await tx
                    .update(partnerProfiles)
                    .set({
                      partnerTier: tier,
                      businessName: application.companyOrStoreName,
                      verificationStatus: 'approved',
                      approvedByUserId: actor.id,
                      approvedAt: nowIso,
                      updatedAt: nowIso,
                    })
                    .where(eq(partnerProfiles.id, legacyPartnerId));
                }
              }
            }
          });
        } else if (action === 'reject') {
          await db.transaction(async (tx) => {
            await tx
              .update(partnerApplications)
              .set({
                applicationStatus: 'REJECTED',
                activationStatus: 'INACTIVE',
                reviewStatus: 'rejected',
                reviewNotes: reason,
                reviewedByUserId: actor.id,
                reviewedAt: nowIso,
                statusReason: reason,
              })
              .where(eq(partnerApplications.id, appId));
            await tx.insert(partnerApprovalHistory).values({
              id: crypto.randomUUID(),
              applicationId: appId,
              fromStatus: application.applicationStatus,
              toStatus: 'REJECTED',
              decisionReason: reason,
              actorUserId: actor.id,
              actorEmail: actor.email,
            });
          });
        } else if (action === 'suspend' || action === 'revoke') {
          const nextAct: UnifiedActivationStatus = action === 'suspend' ? 'SUSPENDED' : 'REVOKED';
          await db.transaction(async (tx) => {
            await tx
              .update(partnerApplications)
              .set({
                activationStatus: nextAct,
                reviewStatus: action === 'suspend' ? 'suspended' : 'terminated',
                suspendedAt: action === 'suspend' ? nowIso : application.suspendedAt,
                terminatedAt: action === 'revoke' ? nowIso : application.terminatedAt,
                statusReason: reason,
              })
              .where(eq(partnerApplications.id, appId));

            if (application.userId) {
              await tx
                .update(partnerTierMemberships)
                .set({
                  activationStatus: nextAct,
                  suspendedAt: action === 'suspend' ? nowIso : null,
                  revokedAt: action === 'revoke' ? nowIso : null,
                  statusReason: reason,
                  updatedAt: nowIso,
                })
                .where(
                  and(
                    eq(partnerTierMemberships.userId, application.userId),
                    eq(partnerTierMemberships.partnerTier, tier)
                  )
                );

              if (tier === 'reseller') {
                await tx
                  .update(affiliateProfiles)
                  .set({ activationStatus: nextAct, updatedAt: nowIso })
                  .where(eq(affiliateProfiles.userId, application.userId));
              }
              if (tier === 'supplier') {
                await tx
                  .update(suppliers)
                  .set({
                    verificationStatus: 'suspended',
                    status: 'inactive',
                    updatedAt: nowIso,
                  })
                  .where(eq(suppliers.userId, application.userId));
              }
            }

            await tx.insert(partnerApprovalHistory).values({
              id: crypto.randomUUID(),
              applicationId: appId,
              fromStatus: application.activationStatus,
              toStatus: nextAct,
              decisionReason: reason,
              actorUserId: actor.id,
              actorEmail: actor.email,
            });
          });
        }

        await writeAuditLog(
          db,
          actor.id,
          `partnership_admin_${action}`,
          'partner_applications',
          appId,
          {
            tier,
            action,
            reason,
          }
        );

        if (application.userId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: application.userId,
            category: 'partner',
            messageGroup: 'transactional',
            notificationType: `partnership_${action}`,
            title: `Pembaruan Status Kemitraan (${tier})`,
            message: `Pengajuan ${application.companyOrStoreName}: aksi "${action}" telah diproses.${reason ? ` Catatan: ${reason}` : ''}`,
            relatedEntityType: 'partner_applications',
            relatedRecordId: appId,
          });
        }

        const updatedItems = await loadEnrichedApplications(db, eq(partnerApplications.id, appId));
        return res.json({
          ok: true,
          item: updatedItems[0],
          message: `Aksi ${action} berhasil diterapkan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses aksi manajemen kemitraan.',
        });
      }
    }
  );

  // Admin review of Supplier Product Proposals
  app.post(
    '/api/enterprise/partnership/supplier-proposals/:id/review',
    requireSameOriginForCookieMutation,
    requirePartnershipStaff,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const proposalId = String(req.params.id ?? '').trim();
      const decision = String(req.body?.decision ?? '').trim();
      const reviewNotes = String(req.body?.reviewNotes ?? '').trim() || null;

      if (!['approve', 'request_revision', 'reject'].includes(decision)) {
        return res.status(400).json({ ok: false, message: 'Keputusan kurasi tidak valid.' });
      }
      if (!isAdminRole(actor.roleCode) && actor.roleCode !== 'ceo') {
        return res.status(403).json({
          ok: false,
          message: 'Hanya Admin atau CEO yang dapat menyetujui usulan produk supplier.',
        });
      }
      if ((decision === 'request_revision' || decision === 'reject') && !reviewNotes) {
        return res.status(400).json({
          ok: false,
          message: 'Catatan peninjauan wajib diisi untuk revisi atau penolakan.',
        });
      }

      try {
        const rows = await db
          .select()
          .from(supplierProductProposals)
          .where(eq(supplierProductProposals.id, proposalId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Usulan produk tidak ditemukan.' });
        }
        const proposal = rows[0];
        if (proposal.userId === actor.id) {
          return res.status(403).json({
            ok: false,
            message: 'Tidak boleh menyetujui usulan produk milik akun sendiri.',
          });
        }

        const nowIso = new Date().toISOString();
        let publishedProductId: string | null = proposal.publishedProductId;

        await db.transaction(async (tx) => {
          if (decision === 'approve' && !publishedProductId) {
            publishedProductId = crypto.randomUUID();
            const slugBase = normalizeSlug(proposal.productName) || 'supplier-product';
            await tx.insert(products).values({
              id: publishedProductId,
              categoryId: proposal.categoryId ?? null,
              slug: `${slugBase}-${crypto.randomBytes(2).toString('hex')}`,
              sku: proposal.proposedSku || generateDocCode('DG'),
              name: proposal.productName,
              shortDescription: proposal.description.slice(0, 140),
              description: proposal.description,
              naturalIngredients: proposal.naturalIngredients,
              originInfo: proposal.originInfo,
              halalReference: proposal.halalReference,
              unitLabel: proposal.unitLabel,
              priceAmount: proposal.proposedRetailPriceAmount,
              currency: 'IDR',
              imageUrl: proposal.imageUrl,
              status: 'active',
              isFeatured: false,
            });
          }

          await tx
            .update(supplierProductProposals)
            .set({
              status:
                decision === 'approve'
                  ? 'approved'
                  : decision === 'request_revision'
                    ? 'revision_required'
                    : 'rejected',
              publishedProductId,
              reviewNotes,
              reviewedByUserId: actor.id,
              reviewedAt: nowIso,
              updatedAt: nowIso,
            })
            .where(eq(supplierProductProposals.id, proposalId));
        });

        await writeAuditLog(
          db,
          actor.id,
          `supplier_product_${decision}`,
          'supplier_product_proposals',
          proposalId,
          { publishedProductId, reviewNotes }
        );

        const updated = await db
          .select()
          .from(supplierProductProposals)
          .where(eq(supplierProductProposals.id, proposalId))
          .limit(1);
        return res.json({ ok: true, item: updated[0] });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal meninjau usulan produk supplier.',
        });
      }
    }
  );

  // Admin/Finance process Affiliate Payout Request
  app.post(
    '/api/enterprise/partnership/payouts/:id/process',
    requireSameOriginForCookieMutation,
    requirePartnershipStaff,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const result = await processAffiliatePayoutDecision(db, {
        payoutId: String(req.params.id ?? '').trim(),
        actorUserId: actor.id,
        actorRole: actor.roleCode,
        decision: String(req.body?.decision ?? '').trim(),
        paymentReference: String(req.body?.paymentReference ?? '').trim() || null,
        notes: String(req.body?.notes ?? '').trim() || null,
      });
      return res.status(result.statusCode).json(result.body);
    }
  );
}
