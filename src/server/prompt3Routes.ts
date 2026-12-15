import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { asc, desc, eq, inArray, or } from 'drizzle-orm';
import QRCode from 'qrcode';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  memberVerificationTokens,
  partnerAgreements,
  partnerApplications,
  partnerApprovalHistory,
  partnerProfiles,
  roles,
  users,
} from '../db/schema';
import {
  AFFILIATE_RESELLER_AGREEMENT_VERSION,
  getInitialPaymentStatusForTier,
  isActivePartnershipTier,
} from '../shared/unifiedPartnership';
import {
  validatePrompt3PartnerApplication,
  normalizePhoneDigits,
  type Prompt3PartnerApplicationInput,
} from '../shared/portal';
import {
  findDuplicatePhoneUserId,
  loadAuthenticatedUserById,
  requireAdmin,
  requireAuth,
  requireSameOriginForCookieMutation,
  resolveSessionUser,
  writeAuditLog,
  type AuthedRequest,
} from './stage2Routes';
import { emitAdminNotification } from './enterpriseNotifications';
import { createAndQueueBusinessNotification } from './notificationEngine';

function buildRequestOrigin(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.trim()
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'http';
  const host = req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

export function registerPrompt3Routes(app: Express) {
  // ---------------------------------------------------------------------------
  // 1. Member Self-Service Identity & Profile (/api/members/me)
  // ---------------------------------------------------------------------------
  app.get('/api/members/me', requireAuth, async (req: AuthedRequest, res: Response) => {
    return res.json({
      ok: true,
      member: req.authUser!,
    });
  });

  app.patch(
    '/api/members/me',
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
        req.body?.email !== undefined
      ) {
        return res.status(403).json({
          ok: false,
          message: 'Protected identity, email, referral, or role fields cannot be modified directly.',
        });
      }

      const fullName =
        typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : user.fullName;
      const phoneWhatsapp =
        req.body?.phoneWhatsapp !== undefined
          ? String(req.body.phoneWhatsapp ?? '').trim()
          : user.phoneWhatsapp ?? '';
      const profilePhotoUrl =
        req.body?.profilePhotoUrl !== undefined
          ? String(req.body.profilePhotoUrl ?? '').trim() || null
          : user.profilePhotoUrl;

      if (fullName.length < 2) {
        return res
          .status(400)
          .json({ ok: false, message: 'Full name must be at least 2 characters.' });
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

      if (
        profilePhotoUrl &&
        !/^(https?:\/\/|\/)/i.test(profilePhotoUrl)
      ) {
        return res.status(400).json({
          ok: false,
          message: 'Profile photo URL must start with https://, http://, or /.',
        });
      }

      try {
        await db
          .update(users)
          .set({
            fullName,
            phoneWhatsapp: phoneWhatsapp || null,
            profilePhotoUrl,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(users.id, user.id));

        await writeAuditLog(db, user.id, 'member_profile_updated', 'users', user.id);

        const updated = await loadAuthenticatedUserById(db, user.id);
        return res.json({
          ok: true,
          member: updated,
          message: 'Member profile updated.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update member profile.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 2. Digital Member Card & Public QR Verification
  // ---------------------------------------------------------------------------
  app.get('/api/members/me/card', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    if (user.accountStatus !== 'active' || !user.verificationToken) {
      return res.status(403).json({
        ok: false,
        message: 'Digital member card is only issued for active member accounts.',
      });
    }

    try {
      const origin = buildRequestOrigin(req);
      const verifyPath = `/#verify/${encodeURIComponent(user.verificationToken)}`;
      const verifyUrl = `${origin}${verifyPath}`;
      const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
        width: 320,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#15422E',
          light: '#FFFFFF',
        },
      });

      const approvedPartnerCode =
        user.partnerProfile && user.partnerProfile.verificationStatus === 'approved'
          ? user.partnerProfile.partnerCode
          : null;

      await writeAuditLog(db, user.id, 'digital_card_rendered', 'member_verification_tokens', user.id, {
        memberId: user.memberId,
      });

      return res.json({
        ok: true,
        card: {
          memberId: user.memberId,
          fullName: user.fullName,
          memberCategory: user.roleLabel,
          roleCode: user.roleCode,
          memberSince: user.createdAt,
          accountStatus: user.accountStatus,
          emailVerified: user.emailVerified,
          partnerCode: approvedPartnerCode,
          verificationToken: user.verificationToken,
          verifyPath,
          verifyUrl,
          qrDataUrl,
        },
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to generate Digital Member Card QR.',
      });
    }
  });

  app.get('/api/members/verify/:verificationId', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({
        valid: false,
        isActive: false,
        status: 'unavailable',
        message: config.message,
      });
    }

    const tokenParam = String(req.params.verificationId ?? '').trim();
    if (!tokenParam) {
      return res.status(400).json({
        valid: false,
        isActive: false,
        status: 'invalid',
        message: 'Verification token is required.',
      });
    }

    try {
      const rows = await db
        .select({
          tokenActive: memberVerificationTokens.isActive,
          userId: users.id,
          memberId: users.memberId,
          fullName: users.fullName,
          accountStatus: users.accountStatus,
          createdAt: users.createdAt,
          roleCode: roles.code,
          roleLabel: roles.displayName,
        })
        .from(memberVerificationTokens)
        .innerJoin(users, eq(memberVerificationTokens.userId, users.id))
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(memberVerificationTokens.verificationToken, tokenParam))
        .limit(1);

      if (rows.length === 0 || !rows[0].tokenActive) {
        return res.status(404).json({
          valid: false,
          isActive: false,
          status: 'invalid',
          message: 'Verification code is invalid or has been revoked.',
        });
      }

      const record = rows[0];
      if (record.accountStatus !== 'active') {
        return res.json({
          valid: true,
          isActive: false,
          status: record.accountStatus,
          message:
            'This DGOINKS member account is currently suspended or inactive and is not authorized for active transactions.',
          member: {
            memberId: record.memberId,
            accountStatus: record.accountStatus,
          },
        });
      }

      const partnerRows = await db
        .select({
          partnerCode: partnerProfiles.partnerCode,
          partnerTier: partnerProfiles.partnerTier,
          businessName: partnerProfiles.businessName,
          cityProvince: partnerProfiles.cityProvince,
          verificationStatus: partnerProfiles.verificationStatus,
          isPublicListed: partnerProfiles.isPublicListed,
        })
        .from(partnerProfiles)
        .where(eq(partnerProfiles.userId, record.userId))
        .limit(1);

      const pp = partnerRows[0];
      const hasApprovedPartner = Boolean(pp && pp.verificationStatus === 'approved');

      // Strictly return approved public membership identity only (never email, phone, address, or tokens)
      return res.json({
        valid: true,
        isActive: true,
        status: 'verified_active',
        message: 'Verified active member in the DGOINKS business ecosystem (PT AINK JAYA SEJAHTERA).',
        member: {
          memberId: record.memberId,
          fullName: record.fullName,
          memberCategory: record.roleLabel,
          roleCode: record.roleCode,
          memberSince: record.createdAt,
          accountStatus: record.accountStatus,
          partnerCode: hasApprovedPartner ? pp!.partnerCode : null,
          partnerTier: hasApprovedPartner ? pp!.partnerTier : null,
          businessName: hasApprovedPartner && pp!.isPublicListed ? pp!.businessName : null,
          cityProvince: hasApprovedPartner && pp!.isPublicListed ? pp!.cityProvince : null,
        },
      });
    } catch (err) {
      return res.status(500).json({
        valid: false,
        isActive: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Unable to verify membership.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Partner Application Submission, Tracking & History
  // ---------------------------------------------------------------------------
  async function handlePartnerApplicationSubmit(req: AuthedRequest, res: Response) {
    const config = getTursoConfigStatus();
    const db = getDb();
    const sessionUser = req.authUser!;

    const requestedTier = String(req.body?.partnershipTier ?? '').trim();
    if (requestedTier === 'strategic_partner' || (requestedTier && !isActivePartnershipTier(requestedTier))) {
      return res.status(400).json({
        ok: false,
        message: 'Kategori kemitraan ini tidak tersedia. Pilih Affiliate Reseller, DGOINKS Hub, atau Supplier.',
      });
    }

    const businessDetailsInput =
      req.body?.businessDetails && typeof req.body.businessDetails === 'object'
        ? Object.fromEntries(
            Object.entries(req.body.businessDetails as Record<string, unknown>).map(([k, v]) => [
              k,
              String(v ?? '').trim(),
            ])
          )
        : {};

    const payload: Prompt3PartnerApplicationInput = {
      applicantName: String(req.body?.applicantName ?? sessionUser.fullName),
      companyOrStoreName: String(req.body?.companyOrStoreName ?? ''),
      email: String(req.body?.email ?? sessionUser.email).trim().toLowerCase(),
      phoneWhatsapp: String(req.body?.phoneWhatsapp ?? sessionUser.phoneWhatsapp ?? ''),
      cityProvince: String(req.body?.cityProvince ?? ''),
      district: String(req.body?.district ?? ''),
      partnershipTier: requestedTier as any,
      businessSummary: String(req.body?.businessSummary ?? ''),
      applicantMemberId: String(
        req.body?.applicantMemberId ?? sessionUser.memberId ?? ''
      ).trim().toUpperCase(),
      acceptTerms: Boolean(req.body?.acceptTerms),
      businessDetails: businessDetailsInput,
    };

    const validation = validatePrompt3PartnerApplication(payload);
    if (!validation.valid) {
      return res.status(400).json({
        ok: false,
        message: 'Please correct the highlighted fields before submitting.',
        errors: validation.errors,
      });
    }

    if (!config.configured || !db) {
      return res.status(503).json({
        ok: false,
        configured: false,
        message:
          'Application validated, but Turso database credentials (TURSO_DATABASE_URL and TURSO_AUTH_TOKEN) are not configured on the server yet.',
      });
    }

    try {
      // Prevent duplicate pending application for the same applicant email & tier
      const existingPending = await db
        .select({ id: partnerApplications.id })
        .from(partnerApplications)
        .where(
          or(
            sessionUser ? eq(partnerApplications.userId, sessionUser.id) : eq(partnerApplications.email, payload.email),
            eq(partnerApplications.email, payload.email)
          )
        );

      const sameTierOpen = existingPending.length > 0
        ? await db
            .select({ id: partnerApplications.id })
            .from(partnerApplications)
            .where(
              or(
                sessionUser
                  ? eq(partnerApplications.userId, sessionUser.id)
                  : eq(partnerApplications.email, payload.email),
                eq(partnerApplications.email, payload.email)
              )
            )
        : [];

      if (sameTierOpen.length > 0) {
        const openCheck = await db
          .select({ id: partnerApplications.id, partnershipTier: partnerApplications.partnershipTier, reviewStatus: partnerApplications.reviewStatus })
          .from(partnerApplications)
          .where(
            or(
              sessionUser
                ? eq(partnerApplications.userId, sessionUser.id)
                : eq(partnerApplications.email, payload.email),
              eq(partnerApplications.email, payload.email)
            )
          );
        const duplicateOpen = openCheck.find(
          (row) =>
            row.partnershipTier === payload.partnershipTier &&
            ['application_submitted', 'pending_review', 'under_review'].includes(row.reviewStatus)
        );
        if (duplicateOpen) {
          return res.status(409).json({
            ok: false,
            message:
              'You already have an open partner application for this category awaiting administrative review.',
          });
        }
      }

      const id = crypto.randomUUID();
      const applicationNumber = `APP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const nowIso = new Date().toISOString();
      const initialPaymentStatus = getInitialPaymentStatusForTier(payload.partnershipTier);
      const regFeeAmount =
        payload.partnershipTier === 'reseller' ? 50000 : 0;

      await db.transaction(async (tx) => {
        await tx.insert(partnerApplications).values({
          id,
          applicationNumber,
          userId: sessionUser.id,
          applicantMemberId: sessionUser.memberId,
          applicantName: payload.applicantName.trim(),
          companyOrStoreName: payload.companyOrStoreName.trim(),
          email: sessionUser.email.toLowerCase(),
          phoneWhatsapp: payload.phoneWhatsapp.trim(),
          cityProvince: payload.cityProvince.trim(),
          district: payload.district.trim(),
          partnershipTier: payload.partnershipTier,
          businessSummary: payload.businessSummary.trim(),
          businessDetailsJson:
            Object.keys(businessDetailsInput).length > 0
              ? JSON.stringify(businessDetailsInput)
              : null,
          acceptedTermsAt: nowIso,
          reviewStatus: 'pending_review',
          applicationStatus: 'SUBMITTED',
          paymentStatus: initialPaymentStatus,
          activationStatus: 'INACTIVE',
          submittedAt: nowIso,
        });

        await tx.insert(partnerAgreements).values({
          id: crypto.randomUUID(),
          applicationId: id,
          userId: sessionUser.id,
          partnershipTier: payload.partnershipTier,
          agreementVersion: AFFILIATE_RESELLER_AGREEMENT_VERSION,
          signatureText: payload.applicantName.trim() || sessionUser.fullName,
          acceptedAt: nowIso,
        });

        await tx.insert(partnerApprovalHistory).values({
          id: crypto.randomUUID(),
          applicationId: id,
          fromStatus: null,
          toStatus: 'pending_review',
          decisionReason: 'Application submitted for administrative review.',
          actorUserId: sessionUser.id,
          actorEmail: sessionUser.email,
        });
      });

      await writeAuditLog(
        db,
        sessionUser?.id ?? null,
        'partner_application_submitted',
        'partner_applications',
        id,
        {
          tier: payload.partnershipTier,
          applicantMemberId: payload.applicantMemberId || null,
        }
      );

      await emitAdminNotification(db, {
        category: 'partner_application',
        title: `New Partner Application (${payload.partnershipTier})`,
        message: `${payload.companyOrStoreName.trim()} (${payload.cityProvince.trim()}) applied for ${payload.partnershipTier} partnership.`,
        severity: 'info',
        targetEntity: 'partner_applications',
        targetId: id,
        createdByUserId: sessionUser?.id ?? null,
      });

      const targetApplicantId =
        sessionUser?.id ??
        (
          await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, payload.email))
            .limit(1)
        )[0]?.id ??
        null;

      if (targetApplicantId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: targetApplicantId,
          category: 'partner',
          messageGroup: 'transactional',
          notificationType: 'partner_application_received',
          title: `Pengajuan Kemitraan Diterima (${payload.partnershipTier})`,
          message: `Pengajuan ${payload.companyOrStoreName.trim()} telah tercatat dan menunggu tinjauan administratif PT AINK JAYA SEJAHTERA.`,
          relatedEntityType: 'partner_applications',
          relatedRecordId: id,
          emailTemplateKey: 'partner_application_status',
          whatsappTemplateKey: 'wa_partner_app_status',
          templateVariables: {
            businessName: payload.companyOrStoreName.trim(),
            partnerTier: payload.partnershipTier,
            reviewStatus: 'pending_review',
            reviewNotes: 'Pengajuan diterima dan antre untuk ditinjau.',
          },
        });
      }

      return res.status(201).json({
        ok: true,
        id,
        reviewStatus: 'pending_review',
        message:
          'Your partnership application has been recorded in Turso with status "Pending Administrative Review". PT AINK JAYA SEJAHTERA will review your submission before any partner privileges are granted.',
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to save partner application.',
      });
    }
  }

  app.post(
    '/api/partners/applications',
    requireSameOriginForCookieMutation,
    requireAuth,
    handlePartnerApplicationSubmit
  );
  app.post(
    '/api/partners/apply',
    requireSameOriginForCookieMutation,
    requireAuth,
    handlePartnerApplicationSubmit
  );

  app.patch(
    '/api/partners/applications/:id/resubmit',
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
          return res.status(404).json({ ok: false, message: 'Partner application not found.' });
        }

        const existing = rows[0];
        const isOwner =
          existing.userId === user.id ||
          existing.email.toLowerCase() === user.email.toLowerCase();
        if (!isOwner) {
          return res.status(403).json({
            ok: false,
            message: 'You are not authorized to revise this partnership application.',
          });
        }

        if (existing.reviewStatus !== 'revision_required') {
          return res.status(400).json({
            ok: false,
            message: 'Only applications in "Revision Required" status can be resubmitted.',
          });
        }

        const companyOrStoreName =
          String(req.body?.companyOrStoreName ?? existing.companyOrStoreName).trim();
        const cityProvince = String(req.body?.cityProvince ?? existing.cityProvince).trim();
        const district = String(req.body?.district ?? existing.district ?? '').trim();
        const phoneWhatsapp = String(req.body?.phoneWhatsapp ?? existing.phoneWhatsapp).trim();
        const businessSummary = String(
          req.body?.businessSummary ?? existing.businessSummary
        ).trim();
        const businessDetailsRaw =
          req.body?.businessDetails && typeof req.body.businessDetails === 'object'
            ? JSON.stringify(req.body.businessDetails)
            : existing.businessDetailsJson;

        if (companyOrStoreName.length < 2 || businessSummary.length < 10 || cityProvince.length < 2) {
          return res.status(400).json({
            ok: false,
            message:
              'Nama usaha/toko, kota/provinsi, dan ringkasan bisnis minimal 10 karakter wajib dilengkapi.',
          });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx
            .update(partnerApplications)
            .set({
              userId: existing.userId ?? user.id,
              companyOrStoreName,
              cityProvince,
              district,
              phoneWhatsapp,
              businessSummary,
              businessDetailsJson: businessDetailsRaw,
              reviewStatus: 'under_review',
              applicationStatus: 'UNDER_REVIEW',
              reviewNotes: null,
            })
            .where(eq(partnerApplications.id, appId));

          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: appId,
            fromStatus: 'revision_required',
            toStatus: 'under_review',
            decisionReason: 'Applicant revised and resubmitted the partnership application.',
            actorUserId: user.id,
            actorEmail: user.email,
          });
        });

        await writeAuditLog(
          db,
          user.id,
          'partner_application_resubmitted',
          'partner_applications',
          appId,
          {
            tier: existing.partnershipTier,
            memberId: user.memberId,
            updatedAt: nowIso,
          }
        );

        await emitAdminNotification(db, {
          category: 'partner_application',
          title: `Revised Partner Application (${existing.partnershipTier})`,
          message: `${companyOrStoreName} revised and resubmitted their ${existing.partnershipTier} partnership application.`,
          severity: 'info',
          targetEntity: 'partner_applications',
          targetId: appId,
          createdByUserId: user.id,
        });

        return res.json({
          ok: true,
          reviewStatus: 'under_review',
          message:
            'Revisi pengajuan kemitraan berhasil dikirim kembali untuk ditinjau administrator.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to resubmit partner application.',
        });
      }
    }
  );

  app.get('/api/partners/applications/me', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    try {
      const apps = await db
        .select()
        .from(partnerApplications)
        .where(
          or(
            eq(partnerApplications.userId, user.id),
            eq(partnerApplications.email, user.email.toLowerCase())
          )
        )
        .orderBy(desc(partnerApplications.createdAt));

      if (apps.length === 0) {
        return res.json({ ok: true, items: [] });
      }

      const appIds = apps.map((a) => a.id);
      const historyRows = await db
        .select()
        .from(partnerApprovalHistory)
        .where(inArray(partnerApprovalHistory.applicationId, appIds))
        .orderBy(asc(partnerApprovalHistory.createdAt));

      const historyMap = new Map<string, typeof historyRows>();
      for (const h of historyRows) {
        const list = historyMap.get(h.applicationId) ?? [];
        list.push(h);
        historyMap.set(h.applicationId, list);
      }

      return res.json({
        ok: true,
        items: apps.map((item) => ({
          ...item,
          history: historyMap.get(item.id) ?? [],
        })),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to load your partner applications.',
      });
    }
  });

  app.get(
    '/api/partners/applications/me/status',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;

      try {
        const latestRows = await db
          .select()
          .from(partnerApplications)
          .where(
            or(
              eq(partnerApplications.userId, user.id),
              eq(partnerApplications.email, user.email.toLowerCase())
            )
          )
          .orderBy(desc(partnerApplications.createdAt))
          .limit(1);

        if (latestRows.length === 0) {
          return res.json({
            ok: true,
            hasApplication: false,
            latestApplication: null,
            history: [],
          });
        }

        const latest = latestRows[0];
        const history = await db
          .select()
          .from(partnerApprovalHistory)
          .where(eq(partnerApprovalHistory.applicationId, latest.id))
          .orderBy(asc(partnerApprovalHistory.createdAt));

        return res.json({
          ok: true,
          hasApplication: true,
          latestApplication: latest,
          history,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load application status.',
        });
      }
    }
  );

  app.get(
    '/api/admin/applications/:id/history',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const appId = String(req.params.id ?? '');
      try {
        const history = await db
          .select()
          .from(partnerApprovalHistory)
          .where(eq(partnerApprovalHistory.applicationId, appId))
          .orderBy(asc(partnerApprovalHistory.createdAt));
        return res.json({ ok: true, items: history });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load approval history.',
        });
      }
    }
  );
}
