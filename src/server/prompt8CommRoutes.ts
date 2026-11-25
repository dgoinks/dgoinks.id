import crypto from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  activityLogs,
  communicationConsents,
  communicationIntegrations,
  mediaAssets,
  notificationDeliveryLogs,
  notificationPreferences,
  notificationQueue,
  notificationRecipients,
  notificationTemplates,
  notifications,
  roles,
  users,
  webhookEvents,
} from '../db/schema';
import {
  NOTIFICATION_CATEGORIES,
  evaluateChannelEligibility,
  isWithinReplayWindow,
  maskEmailForDisplay,
  maskPhoneForDisplay,
  normalizeE164IndonesianPhone,
  sanitizeActivityMetadata,
  verifyMetaWebhookSignature,
  type NotificationCategory,
} from '../shared/communications';
import { buildSafeCsvContent } from '../shared/enterpriseAdmin';
import { hasOperationalCapability } from '../shared/operations';
import { isAdminRole } from './auth';
import { getCloudinaryConfigStatus, uploadMediaAsset } from './cloudinaryService';
import { requireEnterprisePermission } from './enterpriseAdminRoutes';
import {
  buildDeliveryStatusFromWhatsappWebhook,
  getEmailIntegrationStatus,
  getUserNotificationPreferencesAndConsents,
  getWhatsappIntegrationStatus,
  processNotificationQueueBatch,
  recordActivityEvent,
  setRegisteredCommunicationTransports,
  syncIntegrationHealthSnapshots,
  type CommunicationTransports,
} from './notificationEngine';
import { SlidingWindowRateLimiter } from './rateLimit';
import {
  getRequestClientKey,
  requireAuth,
  requireSameOriginForCookieMutation,
  type AuthedRequest,
} from './stage2Routes';

export interface Prompt8CommRouteOptions {
  transports?: CommunicationTransports;
  customFetch?: typeof fetch;
}

const webhookRateLimiter = new SlidingWindowRateLimiter(120, 60 * 1000);
const bulkSendRateLimiter = new SlidingWindowRateLimiter(10, 5 * 60 * 1000);
const mediaUploadRateLimiter = new SlidingWindowRateLimiter(30, 5 * 60 * 1000);

function parsePagination(query: Record<string, unknown>): {
  page: number;
  pageSize: number;
  offset: number;
} {
  const pageRaw = Number(query.page ?? 1);
  const sizeRaw = Number(query.pageSize ?? 20);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  const pageSize =
    Number.isFinite(sizeRaw) && sizeRaw >= 1 ? Math.min(100, Math.floor(sizeRaw)) : 20;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function captureWebhookBodyMiddleware(req: Request, res: Response, next: NextFunction) {
  const withRaw = req as Request & { rawBody?: Buffer };
  if (Buffer.isBuffer(withRaw.rawBody)) {
    return next();
  }
  return express.json({
    limit: '2mb',
    verify: (r, _res, buf) => {
      (r as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })(req, res, next);
}

export function registerPrompt8CommRoutes(
  app: Express,
  options?: Prompt8CommRouteOptions
) {
  setRegisteredCommunicationTransports(options?.transports);

  // ---------------------------------------------------------------------------
  // 1. User Notification Center (Strictly Per-User Recipient Isolated)
  // ---------------------------------------------------------------------------
  app.get('/api/notifications/unread-count', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    try {
      const rows = await db
        .select({ cnt: sql<number>`COUNT(*)` })
        .from(notifications)
        .where(
          and(
            eq(notifications.recipientUserId, user.id),
            eq(notifications.isRead, false)
          )
        );
      return res.json({
        ok: true,
        unreadCount: Number(rows[0]?.cnt ?? 0),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        unreadCount: 0,
        message: err instanceof Error ? err.message : 'Gagal menghitung notifikasi belum dibaca.',
      });
    }
  });

  app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const statusFilter = String(req.query.status ?? 'all').trim().toLowerCase();
    const category = String(req.query.category ?? 'all').trim();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const dateFrom = String(req.query.dateFrom ?? '').trim();
    const dateTo = String(req.query.dateTo ?? '').trim();
    const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);

    try {
      const allUserRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.recipientUserId, user.id))
        .orderBy(desc(notifications.createdAt));

      const unreadCount = allUserRows.filter((r) => !r.isRead).length;

      const filtered = allUserRows.filter((r) => {
        if (statusFilter === 'unread' && r.isRead) return false;
        if (statusFilter === 'read' && !r.isRead) return false;
        if (category !== 'all' && r.category !== category) return false;
        if (dateFrom && r.createdAt.slice(0, 10) < dateFrom) return false;
        if (dateTo && r.createdAt.slice(0, 10) > dateTo) return false;
        if (!q) return true;
        return `${r.id} ${r.title} ${r.message} ${r.notificationType} ${r.relatedRecordId ?? ''}`
          .toLowerCase()
          .includes(q);
      });

      return res.json({
        ok: true,
        unreadCount,
        total: filtered.length,
        page,
        pageSize,
        items: filtered.slice(offset, offset + pageSize),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        unreadCount: 0,
        total: 0,
        items: [],
        message: err instanceof Error ? err.message : 'Gagal memuat notifikasi.',
      });
    }
  });

  app.patch(
    '/api/notifications/:id/read',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const id = String(req.params.id ?? '').trim();
      const nowIso = new Date().toISOString();

      try {
        const updated = await db
          .update(notifications)
          .set({ isRead: true, readAt: nowIso, updatedAt: nowIso })
          .where(and(eq(notifications.id, id), eq(notifications.recipientUserId, user.id)))
          .returning({ id: notifications.id, relatedRecordId: notifications.relatedRecordId });

        if (updated.length === 0) {
          return res.status(404).json({
            ok: false,
            message: 'Notifikasi tidak ditemukan atau bukan milik akun Anda.',
          });
        }

        // Sync optional mirror in admin notification_recipients if exists
        await db
          .update(notificationRecipients)
          .set({ isRead: true, readAt: nowIso })
          .where(
            and(
              eq(notificationRecipients.notificationId, id),
              eq(notificationRecipients.recipientUserId, user.id)
            )
          )
          .catch(() => undefined);

        return res.json({ ok: true, id, isRead: true, readAt: nowIso });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menandai notifikasi sudah dibaca.',
        });
      }
    }
  );

  app.patch(
    '/api/notifications/:id/unread',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const id = String(req.params.id ?? '').trim();
      const nowIso = new Date().toISOString();

      try {
        const updated = await db
          .update(notifications)
          .set({ isRead: false, readAt: null, updatedAt: nowIso })
          .where(and(eq(notifications.id, id), eq(notifications.recipientUserId, user.id)))
          .returning({ id: notifications.id });

        if (updated.length === 0) {
          return res.status(404).json({
            ok: false,
            message: 'Notifikasi tidak ditemukan atau bukan milik akun Anda.',
          });
        }

        await db
          .update(notificationRecipients)
          .set({ isRead: false, readAt: null })
          .where(
            and(
              eq(notificationRecipients.notificationId, id),
              eq(notificationRecipients.recipientUserId, user.id)
            )
          )
          .catch(() => undefined);

        return res.json({ ok: true, id, isRead: false, readAt: null });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menandai notifikasi belum dibaca.',
        });
      }
    }
  );

  app.post(
    '/api/notifications/read-all',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const nowIso = new Date().toISOString();

      try {
        const updated = await db
          .update(notifications)
          .set({ isRead: true, readAt: nowIso, updatedAt: nowIso })
          .where(and(eq(notifications.recipientUserId, user.id), eq(notifications.isRead, false)))
          .returning({ id: notifications.id });

        await db
          .update(notificationRecipients)
          .set({ isRead: true, readAt: nowIso })
          .where(
            and(
              eq(notificationRecipients.recipientUserId, user.id),
              eq(notificationRecipients.isRead, false)
            )
          )
          .catch(() => undefined);

        return res.json({ ok: true, updatedCount: updated.length });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menandai semua notifikasi sudah dibaca.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 2. User Notification Preferences & Opt-In Consents
  // ---------------------------------------------------------------------------
  app.get('/api/communication-preferences', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    try {
      const [state, history] = await Promise.all([
        getUserNotificationPreferencesAndConsents(db, user.id),
        db
          .select({
            id: communicationConsents.id,
            channel: communicationConsents.channel,
            consentType: communicationConsents.consentType,
            status: communicationConsents.status,
            source: communicationConsents.source,
            recordedAt: communicationConsents.recordedAt,
          })
          .from(communicationConsents)
          .where(eq(communicationConsents.userId, user.id))
          .orderBy(desc(communicationConsents.recordedAt))
          .limit(15),
      ]);

      return res.json({
        ok: true,
        preferences: state.preferences,
        whatsappOptInConsent: state.whatsappOptInConsent,
        marketingEmailOptInConsent: state.marketingEmailOptInConsent,
        contactSummary: {
          emailMasked: maskEmailForDisplay(user.email),
          phoneMasked: maskPhoneForDisplay(user.phoneWhatsapp),
          hasPhone: Boolean(normalizeE164IndonesianPhone(user.phoneWhatsapp)),
        },
        consentsHistory: history,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat preferensi notifikasi.',
      });
    }
  });

  app.put(
    '/api/communication-preferences',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const nowIso = new Date().toISOString();

      try {
        const current = await getUserNotificationPreferencesAndConsents(db, user.id);

        const nextPrefs = {
          inAppEnabled:
            req.body?.inAppEnabled !== undefined
              ? Boolean(req.body.inAppEnabled)
              : current.preferences.inAppEnabled,
          emailEnabled:
            req.body?.emailEnabled !== undefined
              ? Boolean(req.body.emailEnabled)
              : current.preferences.emailEnabled,
          whatsappEnabled:
            req.body?.whatsappEnabled !== undefined
              ? Boolean(req.body.whatsappEnabled)
              : current.preferences.whatsappEnabled,
          transactionalEnabled:
            req.body?.transactionalEnabled !== undefined
              ? Boolean(req.body.transactionalEnabled)
              : current.preferences.transactionalEnabled,
          // Mandatory security alert visibility remains protected
          securityEnabled:
            req.body?.securityEnabled !== undefined
              ? Boolean(req.body.securityEnabled)
              : current.preferences.securityEnabled,
          marketingEnabled:
            req.body?.marketingEnabled !== undefined
              ? Boolean(req.body.marketingEnabled)
              : current.preferences.marketingEnabled,
        };

        const existingPrefRows = await db
          .select({ id: notificationPreferences.id })
          .from(notificationPreferences)
          .where(eq(notificationPreferences.userId, user.id))
          .limit(1);

        if (existingPrefRows.length > 0) {
          await db
            .update(notificationPreferences)
            .set({ ...nextPrefs, updatedAt: nowIso })
            .where(eq(notificationPreferences.userId, user.id));
        } else {
          await db.insert(notificationPreferences).values({
            id: crypto.randomUUID(),
            userId: user.id,
            ...nextPrefs,
            updatedAt: nowIso,
          });
        }

        const clientIp = getRequestClientKey(req);
        const userAgent =
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;

        if (
          typeof req.body?.whatsappOptInConsent === 'boolean' &&
          req.body.whatsappOptInConsent !== current.whatsappOptInConsent
        ) {
          await db.insert(communicationConsents).values({
            id: crypto.randomUUID(),
            userId: user.id,
            channel: 'whatsapp',
            consentType: 'transactional',
            status: req.body.whatsappOptInConsent ? 'opted_in' : 'opted_out',
            source: 'user_portal_settings',
            ipAddress: clientIp,
            notes: userAgent ? userAgent.slice(0, 150) : null,
            recordedAt: nowIso,
          });
        }

        if (
          typeof req.body?.marketingEmailOptInConsent === 'boolean' &&
          req.body.marketingEmailOptInConsent !== current.marketingEmailOptInConsent
        ) {
          await db.insert(communicationConsents).values({
            id: crypto.randomUUID(),
            userId: user.id,
            channel: 'email',
            consentType: 'marketing',
            status: req.body.marketingEmailOptInConsent ? 'opted_in' : 'opted_out',
            source: 'user_portal_settings',
            ipAddress: clientIp,
            notes: userAgent ? userAgent.slice(0, 150) : null,
            recordedAt: nowIso,
          });
        }

        await recordActivityEvent(db, {
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleCode,
          activityType: 'communication_preferences_updated',
          category: 'profile',
          entityType: 'notification_preferences',
          entityId: user.id,
          ipAddress: clientIp,
          userAgent,
          metadata: {
            inAppEnabled: nextPrefs.inAppEnabled,
            emailEnabled: nextPrefs.emailEnabled,
            whatsappEnabled: nextPrefs.whatsappEnabled,
            marketingEnabled: nextPrefs.marketingEnabled,
          },
        });

        const updatedState = await getUserNotificationPreferencesAndConsents(db, user.id);
        return res.json({
          ok: true,
          preferences: updatedState.preferences,
          whatsappOptInConsent: updatedState.whatsappOptInConsent,
          marketingEmailOptInConsent: updatedState.marketingEmailOptInConsent,
          message: 'Preferensi komunikasi & persetujuan berhasil disimpan.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan preferensi komunikasi.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3. Cloudinary Media Upload & User Asset Registry
  // ---------------------------------------------------------------------------
  app.get('/api/media/status', requireAuth, async (_req: AuthedRequest, res: Response) => {
    return res.json({
      ok: true,
      ...getCloudinaryConfigStatus(),
    });
  });

  app.get('/api/media/my-assets', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    try {
      const items = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.ownerUserId, user.id))
        .orderBy(desc(mediaAssets.createdAt))
        .limit(50);
      return res.json({ ok: true, items });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        items: [],
        message: err instanceof Error ? err.message : 'Gagal memuat riwayat media.',
      });
    }
  });

  app.post(
    '/api/media/upload',
    express.json({ limit: '36mb' }),
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const clientKey = getRequestClientKey(req);
      const rate = mediaUploadRateLimiter.consume(`${user.id}:${clientKey}`);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({
          ok: false,
          message: `Terlalu banyak unggahan media. Coba lagi dalam ${rate.retryAfterSeconds} detik.`,
        });
      }

      const rawEntityType = String(req.body?.entityType ?? 'general').trim();
      const allowedTypes = ['profile', 'product', 'category', 'partner', 'general'] as const;
      const entityType = (allowedTypes as readonly string[]).includes(rawEntityType)
        ? (rawEntityType as (typeof allowedTypes)[number])
        : 'general';

      if (entityType === 'product' || entityType === 'category') {
        const canCatalog =
          isAdminRole(user.roleCode) ||
          hasOperationalCapability(user.roleCode, user.secondaryRoles, 'catalog.manage');
        if (!canCatalog) {
          return res.status(403).json({
            ok: false,
            message: 'Izin pengelolaan katalog diperlukan untuk mengunggah media produk atau kategori.',
          });
        }
      }

      const dataUrlOrBase64 = String(req.body?.dataUrl ?? req.body?.base64 ?? '').trim();
      const originalFilename =
        typeof req.body?.originalFilename === 'string' ? req.body.originalFilename.trim() : null;
      const declaredMime =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : null;
      const entityId = typeof req.body?.entityId === 'string' ? req.body.entityId.trim() || null : null;
      const allowLocalFallback = Boolean(req.body?.allowLocalFallback);

      const result = await uploadMediaAsset({
        db,
        ownerUserId: user.id,
        dataUrlOrBase64,
        originalFilename,
        declaredMime,
        entityType,
        entityId,
        allowLocalFallback,
        localSubdir: entityType === 'product' ? 'products' : 'media',
        customFetch: options?.customFetch,
      });

      await recordActivityEvent(db, {
        userId: user.id,
        actorEmail: user.email,
        actorRole: user.roleCode,
        activityType: result.ok ? 'media_uploaded' : 'media_upload_failed',
        category: 'media',
        entityType: 'media_assets',
        entityId: result.assetId ?? entityId ?? null,
        result: result.ok ? 'success' : 'failure',
        ipAddress: clientKey,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        metadata: {
          entityType,
          storageProvider: result.storageProvider,
          resourceType: result.resourceType ?? null,
          mimeType: result.mimeType ?? declaredMime,
          bytes: result.fileSizeBytes ?? null,
        },
      });

      return res.status(result.statusCode).json(result);
    }
  );

  // ---------------------------------------------------------------------------
  // 4. Meta WhatsApp Business Cloud API Verified Webhook
  // ---------------------------------------------------------------------------
  app.get('/api/webhooks/whatsapp', (req: Request, res: Response) => {
    const mode = String(req.query['hub.mode'] ?? '');
    const token = String(req.query['hub.verify_token'] ?? '');
    const challenge = String(req.query['hub.challenge'] ?? '');
    const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() || '';

    if (!expectedToken || mode !== 'subscribe' || !token) {
      return res.status(403).send('Webhook verification failed.');
    }

    const tokenBuf = Buffer.from(token, 'utf8');
    const expectedBuf = Buffer.from(expectedToken, 'utf8');
    if (tokenBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(tokenBuf, expectedBuf)) {
      return res.status(403).send('Invalid verify token.');
    }

    return res.status(200).type('text/plain').send(challenge);
  });

  app.post(
    '/api/webhooks/whatsapp',
    captureWebhookBodyMiddleware,
    async (req: Request, res: Response) => {
      const clientKey = getRequestClientKey(req);
      const rate = webhookRateLimiter.consume(clientKey);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({ ok: false, message: 'Webhook rate limit exceeded.' });
      }

      const config = getTursoConfigStatus();
      const db = getDb();
      if (!config.configured || !db) {
        return res.status(503).json({ ok: false, message: config.message });
      }

      const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
      if (!appSecret) {
        return res.status(503).json({
          ok: false,
          message: 'WHATSAPP_APP_SECRET belum dikonfigurasi pada server.',
        });
      }

      const sigHeader =
        typeof req.headers['x-hub-signature-256'] === 'string'
          ? req.headers['x-hub-signature-256']
          : undefined;
      const rawBody = Buffer.isBuffer((req as Request & { rawBody?: Buffer }).rawBody)
        ? (req as Request & { rawBody?: Buffer }).rawBody!
        : JSON.stringify(req.body ?? {});

      if (!verifyMetaWebhookSignature(rawBody, sigHeader, appSecret)) {
        await recordActivityEvent(db, {
          activityType: 'whatsapp_webhook_rejected_signature',
          category: 'security',
          entityType: 'webhook_events',
          result: 'failure',
          ipAddress: clientKey,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        });
        return res.status(401).json({ ok: false, message: 'Invalid webhook signature.' });
      }

      const body = (req.body ?? {}) as Record<string, any>;
      const entries = Array.isArray(body.entry) ? body.entry : [];

      // Validate replay window from header or Meta payload timestamp
      const headerTsRaw = Number(req.headers['x-webhook-timestamp'] ?? 0);
      let firstPayloadTs = 0;
      for (const entry of entries) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const ch of changes) {
          const val = ch?.value ?? {};
          const statuses = Array.isArray(val.statuses) ? val.statuses : [];
          const messages = Array.isArray(val.messages) ? val.messages : [];
          if (statuses[0]?.timestamp) firstPayloadTs = Number(statuses[0].timestamp);
          else if (messages[0]?.timestamp) firstPayloadTs = Number(messages[0].timestamp);
        }
      }
      const effectiveTs = headerTsRaw || firstPayloadTs;
      if (!effectiveTs || !isWithinReplayWindow(effectiveTs, Date.now(), 300)) {
        await recordActivityEvent(db, {
          activityType: 'whatsapp_webhook_rejected_replay',
          category: 'security',
          entityType: 'webhook_events',
          result: 'failure',
          ipAddress: clientKey,
          metadata: { effectiveTs },
        });
        return res.status(401).json({ ok: false, message: 'Webhook timestamp outside replay window.' });
      }

      let updatedCount = 0;
      let deduplicatedCount = 0;
      let optOutCount = 0;
      const nowIso = new Date().toISOString();

      try {
        for (const entry of entries) {
          const changes = Array.isArray(entry?.changes) ? entry.changes : [];
          for (const ch of changes) {
            const val = ch?.value ?? {};

            // 4a. Delivery Status Updates ONLY (NEVER touches orders/payments/commissions/wallets/settlements)
            const statuses = Array.isArray(val.statuses) ? val.statuses : [];
            for (const st of statuses) {
              const providerMsgId = String(st?.id ?? '').trim();
              const rawStatus = String(st?.status ?? '').trim();
              const mappedStatus = buildDeliveryStatusFromWhatsappWebhook(rawStatus);
              if (!providerMsgId || !mappedStatus) continue;

              const idemKey = `wa_status:${providerMsgId}:${mappedStatus}`;
              const existingEv = await db
                .select({ id: webhookEvents.id })
                .from(webhookEvents)
                .where(
                  and(
                    eq(webhookEvents.provider, 'whatsapp_cloud_api'),
                    eq(webhookEvents.externalEventId, idemKey)
                  )
                )
                .limit(1);

              if (existingEv.length > 0) {
                deduplicatedCount += 1;
                continue;
              }

              const summaryJson = JSON.stringify({
                id: providerMsgId,
                status: rawStatus,
                timestamp: st?.timestamp ?? null,
              });
              await db.insert(webhookEvents).values({
                id: crypto.randomUUID(),
                provider: 'whatsapp_cloud_api',
                externalEventId: idemKey,
                signatureVerified: true,
                payloadHash: crypto.createHash('sha256').update(summaryJson).digest('hex'),
                eventTimestamp: st?.timestamp ? String(st.timestamp) : null,
                processingStatus: 'processed',
                relatedMessageId: providerMsgId,
                rawSummaryJson: summaryJson,
                receivedAt: nowIso,
              });

              const queueRows = await db
                .select()
                .from(notificationQueue)
                .where(eq(notificationQueue.providerMessageId, providerMsgId))
                .limit(1);

              if (queueRows.length > 0) {
                const job = queueRows[0];
                const queueUpdates: Record<string, unknown> = {
                  status: mappedStatus,
                  updatedAt: nowIso,
                };
                if (mappedStatus === 'DELIVERED') queueUpdates.deliveredAt = nowIso;
                if (mappedStatus === 'READ') {
                  queueUpdates.deliveredAt = job.deliveredAt ?? nowIso;
                  queueUpdates.readAt = nowIso;
                }
                if (mappedStatus === 'FAILED') {
                  const errorsArr = Array.isArray(st?.errors) ? st.errors : [];
                  queueUpdates.failureReason =
                    errorsArr[0]?.message || errorsArr[0]?.title || 'Reported failed by Meta webhook';
                }

                await db
                  .update(notificationQueue)
                  .set(queueUpdates)
                  .where(eq(notificationQueue.id, job.id));

                if (job.notificationId) {
                  await db
                    .update(notifications)
                    .set({ deliveryStatus: mappedStatus, updatedAt: nowIso })
                    .where(eq(notifications.id, job.notificationId));
                }

                await db.insert(notificationDeliveryLogs).values({
                  id: crypto.randomUUID(),
                  queueId: job.id,
                  notificationId: job.notificationId,
                  recipientUserId: job.recipientUserId,
                  channel: 'whatsapp',
                  provider: 'whatsapp_cloud_api_webhook',
                  attemptNumber: Math.max(1, job.attemptCount),
                  status: mappedStatus,
                  providerMessageId: providerMsgId,
                  httpStatus: 200,
                  errorMessage:
                    typeof queueUpdates.failureReason === 'string'
                      ? queueUpdates.failureReason
                      : null,
                  responseSummary: `Webhook confirmed status ${mappedStatus}`,
                });

                updatedCount += 1;
              }
            }

            // 4b. Incoming STOP / UNSUBSCRIBE Opt-Out Handler
            const messages = Array.isArray(val.messages) ? val.messages : [];
            for (const msg of messages) {
              const msgId = String(msg?.id ?? '').trim();
              const fromPhone = normalizeE164IndonesianPhone(String(msg?.from ?? ''));
              const textBody = String(msg?.text?.body ?? '').trim().toUpperCase();
              if (!msgId || !fromPhone) continue;

              const isOptOutKeyword = ['STOP', 'UNSUBSCRIBE', 'BERHENTI', 'BATAL'].includes(textBody);
              if (!isOptOutKeyword) continue;

              const idemKey = `wa_optout:${msgId}`;
              const dup = await db
                .select({ id: webhookEvents.id })
                .from(webhookEvents)
                .where(
                  and(
                    eq(webhookEvents.provider, 'whatsapp_cloud_api'),
                    eq(webhookEvents.externalEventId, idemKey)
                  )
                )
                .limit(1);
              if (dup.length > 0) {
                deduplicatedCount += 1;
                continue;
              }

              const optOutSummary = JSON.stringify({ id: msgId, from: maskPhoneForDisplay(fromPhone) });
              await db.insert(webhookEvents).values({
                id: crypto.randomUUID(),
                provider: 'whatsapp_cloud_api',
                externalEventId: idemKey,
                signatureVerified: true,
                payloadHash: crypto.createHash('sha256').update(optOutSummary).digest('hex'),
                eventTimestamp: msg?.timestamp ? String(msg.timestamp) : null,
                processingStatus: 'processed',
                relatedMessageId: msgId,
                rawSummaryJson: optOutSummary,
                receivedAt: nowIso,
              });

              const allUsers = await db
                .select({ id: users.id, phoneWhatsapp: users.phoneWhatsapp })
                .from(users);

              for (const u of allUsers) {
                if (normalizeE164IndonesianPhone(u.phoneWhatsapp) === fromPhone) {
                  await db.insert(communicationConsents).values({
                    id: crypto.randomUUID(),
                    userId: u.id,
                    channel: 'whatsapp',
                    consentType: 'transactional',
                    status: 'opted_out',
                    source: 'whatsapp_webhook_stop',
                    ipAddress: clientKey,
                    recordedAt: nowIso,
                  });
                  await db
                    .update(notificationPreferences)
                    .set({ whatsappEnabled: false, updatedAt: nowIso })
                    .where(eq(notificationPreferences.userId, u.id));
                  optOutCount += 1;
                }
              }
            }
          }
        }

        return res.json({
          ok: true,
          updatedCount,
          deduplicatedCount,
          optOutCount,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses webhook WhatsApp.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. Enterprise Admin Communication Center
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/communications/overview',
    requireEnterprisePermission('communications', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [integrations, templates, queueRows, logRows, consentRows, mediaRows] = await Promise.all([
          syncIntegrationHealthSnapshots(db),
          db.select().from(notificationTemplates),
          db.select().from(notificationQueue).orderBy(desc(notificationQueue.createdAt)),
          db.select().from(notificationDeliveryLogs).orderBy(desc(notificationDeliveryLogs.createdAt)).limit(50),
          db.select().from(communicationConsents).orderBy(desc(communicationConsents.recordedAt)),
          db.select({ id: mediaAssets.id, storageProvider: mediaAssets.storageProvider }).from(mediaAssets),
        ]);

        const queueByStatus: Record<string, number> = {
          QUEUED: 0,
          PROCESSING: 0,
          SENT: 0,
          DELIVERED: 0,
          READ: 0,
          FAILED: 0,
          CANCELLED: 0,
        };
        for (const q of queueRows) {
          queueByStatus[q.status] = (queueByStatus[q.status] ?? 0) + 1;
        }

        // Compute latest consent per user+channel
        const latestWaByUser = new Map<string, string>();
        const latestEmailMktByUser = new Map<string, string>();
        for (const c of consentRows) {
          if (c.channel === 'whatsapp' && !latestWaByUser.has(c.userId)) {
            latestWaByUser.set(c.userId, c.status);
          }
          if (c.channel === 'email' && c.consentType === 'marketing' && !latestEmailMktByUser.has(c.userId)) {
            latestEmailMktByUser.set(c.userId, c.status);
          }
        }

        const whatsappOptInUsers = Array.from(latestWaByUser.values()).filter((v) => v === 'opted_in').length;
        const marketingEmailOptInUsers = Array.from(latestEmailMktByUser.values()).filter((v) => v === 'opted_in').length;

        return res.json({
          ok: true,
          integrations,
          emailStatus: getEmailIntegrationStatus(),
          whatsappStatus: getWhatsappIntegrationStatus(),
          cloudinaryStatus: getCloudinaryConfigStatus(),
          templatesSummary: {
            total: templates.length,
            emailTemplates: templates.filter((t) => t.channel === 'email').length,
            whatsappTemplates: templates.filter((t) => t.channel === 'whatsapp').length,
            whatsappApproved: templates.filter((t) => t.channel === 'whatsapp' && t.approvalStatus === 'APPROVED').length,
          },
          queueSummary: {
            total: queueRows.length,
            byStatus: queueByStatus,
          },
          consentsSummary: {
            whatsappOptInUsers,
            marketingEmailOptInUsers,
          },
          mediaSummary: {
            totalAssets: mediaRows.length,
            cloudinaryAssets: mediaRows.filter((m) => m.storageProvider === 'cloudinary').length,
            localFallbackAssets: mediaRows.filter((m) => m.storageProvider === 'local').length,
          },
          recentFailed: queueRows.filter((q) => q.status === 'FAILED').slice(0, 10),
          recentLogs: logRows.slice(0, 15),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat pusat komunikasi.',
        });
      }
    }
  );

  app.put(
    '/api/enterprise/communications/integrations/:providerKey',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('communications', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const providerKey = String(req.params.providerKey ?? '').trim();

      if (!['email', 'whatsapp', 'cloudinary'].includes(providerKey)) {
        return res.status(400).json({ ok: false, message: 'Provider tidak dikenal.' });
      }

      // Guard against accepting raw secrets in config requests
      const bodyKeys = Object.keys((req.body ?? {}) as Record<string, unknown>);
      if (bodyKeys.some((k) => /password|secret|token|apikey|api_key|pass/i.test(k))) {
        return res.status(400).json({
          ok: false,
          message:
            'Kredensial rahasia (token, password, API secret) tidak boleh dikirim lewat API atau disimpan di database. Gunakan environment variable server.',
        });
      }

      try {
        await syncIntegrationHealthSnapshots(db);
        const nowIso = new Date().toISOString();
        const rows = await db
          .select()
          .from(communicationIntegrations)
          .where(eq(communicationIntegrations.providerKey, providerKey))
          .limit(1);

        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Data integrasi tidak ditemukan.' });
        }

        let currentConfig: Record<string, unknown> = {};
        try {
          currentConfig = rows[0].configJson ? JSON.parse(rows[0].configJson) : {};
        } catch {
          currentConfig = {};
        }

        if (typeof req.body?.displayNote === 'string') {
          currentConfig.displayNote = req.body.displayNote.trim().slice(0, 200);
        }

        await db
          .update(communicationIntegrations)
          .set({
            configJson: JSON.stringify(currentConfig),
            updatedByUserId: actor.id,
            updatedAt: nowIso,
          })
          .where(eq(communicationIntegrations.providerKey, providerKey));

        await recordActivityEvent(db, {
          userId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
          activityType: 'integration_config_checked',
          category: 'communication',
          entityType: 'communication_integrations',
          entityId: providerKey,
          ipAddress: getRequestClientKey(req),
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
          metadata: { providerKey },
        });

        const updated = await db
          .select()
          .from(communicationIntegrations)
          .where(eq(communicationIntegrations.providerKey, providerKey))
          .limit(1);

        return res.json({
          ok: true,
          integration: updated[0],
          message: `Status integrasi ${providerKey.toUpperCase()} diverifikasi dari environment server.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui integrasi.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/communications/templates',
    requireEnterprisePermission('communications', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const channel = String(req.query.channel ?? 'all').trim();
      try {
        const rows = await db
          .select()
          .from(notificationTemplates)
          .orderBy(notificationTemplates.channel, notificationTemplates.templateKey);
        const filtered = channel === 'all' ? rows : rows.filter((r) => r.channel === channel);
        return res.json({ ok: true, items: filtered });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat template komunikasi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/communications/templates',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('communications', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const templateKey = String(req.body?.templateKey ?? '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
      const channel = req.body?.channel === 'whatsapp' ? 'whatsapp' : 'email';
      const category = NOTIFICATION_CATEGORIES.includes(req.body?.category)
        ? (req.body.category as NotificationCategory)
        : 'transactional';
      const name = String(req.body?.name ?? '').trim();
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : null;
      const bodyText = String(req.body?.bodyText ?? '').trim();
      const bodyHtml = typeof req.body?.bodyHtml === 'string' ? req.body.bodyHtml.trim() : null;
      const providerTemplateName =
        typeof req.body?.providerTemplateName === 'string' ? req.body.providerTemplateName.trim() : null;

      if (!templateKey || !name || !bodyText) {
        return res.status(400).json({
          ok: false,
          message: 'templateKey, nama template, dan isi pesan wajib diisi.',
        });
      }

      try {
        const dup = await db
          .select({ id: notificationTemplates.id })
          .from(notificationTemplates)
          .where(eq(notificationTemplates.templateKey, templateKey))
          .limit(1);
        if (dup.length > 0) {
          return res.status(409).json({
            ok: false,
            message: `Template dengan key "${templateKey}" sudah ada.`,
          });
        }

        const id = crypto.randomUUID();
        const approvalStatus = channel === 'email' ? 'APPROVED' : 'PENDING_APPROVAL';
        await db.insert(notificationTemplates).values({
          id,
          templateKey,
          channel,
          category,
          name,
          subject,
          bodyText,
          bodyHtml,
          providerTemplateName,
          approvalStatus,
          languageCode: 'id',
          isActive: true,
          updatedByUserId: actor.id,
        });

        await recordActivityEvent(db, {
          userId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
          activityType: 'communication_template_created',
          category: 'communication',
          entityType: 'notification_templates',
          entityId: id,
          ipAddress: getRequestClientKey(req),
          metadata: { templateKey, channel, approvalStatus },
        });

        return res.status(201).json({ ok: true, id, templateKey, approvalStatus });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat template.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/communications/templates/:id',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('communications', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '').trim();

      try {
        const rows = await db
          .select()
          .from(notificationTemplates)
          .where(eq(notificationTemplates.id, id))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Template tidak ditemukan.' });
        }

        const updates: Record<string, unknown> = {
          updatedByUserId: actor.id,
          updatedAt: new Date().toISOString(),
        };
        if (typeof req.body?.name === 'string' && req.body.name.trim()) updates.name = req.body.name.trim();
        if (typeof req.body?.subject === 'string') updates.subject = req.body.subject.trim() || null;
        if (typeof req.body?.bodyText === 'string' && req.body.bodyText.trim()) updates.bodyText = req.body.bodyText.trim();
        if (typeof req.body?.bodyHtml === 'string') updates.bodyHtml = req.body.bodyHtml.trim() || null;
        if (typeof req.body?.isActive === 'boolean') updates.isActive = req.body.isActive;
        if (
          typeof req.body?.approvalStatus === 'string' &&
          ['APPROVED', 'PENDING_APPROVAL', 'NOT_CONFIGURED', 'DRAFT'].includes(req.body.approvalStatus)
        ) {
          updates.approvalStatus = req.body.approvalStatus;
        }
        if (typeof req.body?.providerTemplateName === 'string') {
          updates.providerTemplateName = req.body.providerTemplateName.trim() || null;
        }

        await db.update(notificationTemplates).set(updates).where(eq(notificationTemplates.id, id));

        await recordActivityEvent(db, {
          userId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
          activityType: 'communication_template_updated',
          category: 'communication',
          entityType: 'notification_templates',
          entityId: id,
          ipAddress: getRequestClientKey(req),
          metadata: { templateKey: rows[0].templateKey, approvalStatus: updates.approvalStatus },
        });

        return res.json({ ok: true, message: 'Template komunikasi berhasil diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui template.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/communications/queue',
    requireEnterprisePermission('communications', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const statusFilter = String(req.query.status ?? 'all').trim().toUpperCase();
      const channelFilter = String(req.query.channel ?? 'all').trim().toLowerCase();
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);

      try {
        const rows = await db
          .select({
            id: notificationQueue.id,
            notificationId: notificationQueue.notificationId,
            recipientUserId: notificationQueue.recipientUserId,
            recipientName: users.fullName,
            recipientEmail: users.email,
            channel: notificationQueue.channel,
            category: notificationQueue.category,
            templateKey: notificationQueue.templateKey,
            recipientAddress: notificationQueue.recipientAddress,
            status: notificationQueue.status,
            attemptCount: notificationQueue.attemptCount,
            maxRetries: notificationQueue.maxRetries,
            nextAttemptAt: notificationQueue.nextAttemptAt,
            lastAttemptAt: notificationQueue.lastAttemptAt,
            deliveredAt: notificationQueue.deliveredAt,
            readAt: notificationQueue.readAt,
            failureReason: notificationQueue.failureReason,
            providerName: notificationQueue.providerName,
            providerMessageId: notificationQueue.providerMessageId,
            createdAt: notificationQueue.createdAt,
          })
          .from(notificationQueue)
          .leftJoin(users, eq(notificationQueue.recipientUserId, users.id))
          .orderBy(desc(notificationQueue.createdAt));

        const filtered = rows.filter((r) => {
          if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
          if (channelFilter !== 'all' && r.channel !== channelFilter) return false;
          if (!q) return true;
          return `${r.templateKey} ${r.recipientName ?? ''} ${r.recipientAddress} ${r.failureReason ?? ''}`
            .toLowerCase()
            .includes(q);
        });

        return res.json({
          ok: true,
          total: filtered.length,
          page,
          pageSize,
          items: filtered.slice(offset, offset + pageSize),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          total: 0,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat antrean pengiriman.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/communications/delivery-logs',
    requireEnterprisePermission('communications', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const channelFilter = String(req.query.channel ?? 'all').trim().toLowerCase();
      const statusFilter = String(req.query.status ?? 'all').trim().toUpperCase();
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);

      try {
        const rows = await db
          .select({
            id: notificationDeliveryLogs.id,
            queueId: notificationDeliveryLogs.queueId,
            notificationId: notificationDeliveryLogs.notificationId,
            recipientUserId: notificationDeliveryLogs.recipientUserId,
            recipientName: users.fullName,
            channel: notificationDeliveryLogs.channel,
            provider: notificationDeliveryLogs.provider,
            attemptNumber: notificationDeliveryLogs.attemptNumber,
            status: notificationDeliveryLogs.status,
            providerMessageId: notificationDeliveryLogs.providerMessageId,
            httpStatus: notificationDeliveryLogs.httpStatus,
            errorMessage: notificationDeliveryLogs.errorMessage,
            responseSummary: notificationDeliveryLogs.responseSummary,
            createdAt: notificationDeliveryLogs.createdAt,
            templateKey: notificationQueue.templateKey,
            recipientAddress: notificationQueue.recipientAddress,
          })
          .from(notificationDeliveryLogs)
          .leftJoin(users, eq(notificationDeliveryLogs.recipientUserId, users.id))
          .leftJoin(notificationQueue, eq(notificationDeliveryLogs.queueId, notificationQueue.id))
          .orderBy(desc(notificationDeliveryLogs.createdAt));

        const filtered = rows.filter((r) => {
          if (channelFilter !== 'all' && r.channel !== channelFilter) return false;
          if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
          if (!q) return true;
          return `${r.templateKey ?? ''} ${r.recipientName ?? ''} ${r.recipientAddress ?? ''} ${r.errorMessage ?? ''} ${r.provider}`
            .toLowerCase()
            .includes(q);
        });

        return res.json({
          ok: true,
          total: filtered.length,
          page,
          pageSize,
          items: filtered.slice(offset, offset + pageSize),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          total: 0,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat log pengiriman.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/communications/queue/process',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('communications', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      try {
        const summary = await processNotificationQueueBatch(db, {
          limit: 25,
          transports: options?.transports,
        });

        await recordActivityEvent(db, {
          userId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
          activityType: 'notification_queue_processed',
          category: 'communication',
          entityType: 'notification_queue',
          ipAddress: getRequestClientKey(req),
          metadata: summary,
        });

        return res.json({
          ok: true,
          ...summary,
          message: `Antrean diproses: ${summary.processed} pesan (${summary.sent} terkirim, ${summary.failed} gagal).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses antrean notifikasi.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/communications/queue/:id/retry',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('communications', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const queueId = String(req.params.id ?? '').trim();

      try {
        const rows = await db
          .select()
          .from(notificationQueue)
          .where(eq(notificationQueue.id, queueId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Item antrean tidak ditemukan.' });
        }
        const job = rows[0];
        if (!['QUEUED', 'FAILED'].includes(job.status)) {
          return res.status(400).json({
            ok: false,
            message: `Item antrean berstatus ${job.status} tidak memerlukan pengiriman ulang.`,
          });
        }

        const nowIso = new Date().toISOString();
        const bumpedMaxRetries =
          job.attemptCount >= job.maxRetries ? job.attemptCount + 1 : job.maxRetries;

        await db
          .update(notificationQueue)
          .set({
            status: 'QUEUED',
            nextAttemptAt: nowIso,
            maxRetries: Math.min(5, bumpedMaxRetries),
            updatedAt: nowIso,
          })
          .where(eq(notificationQueue.id, queueId));

        const summary = await processNotificationQueueBatch(db, {
          queueIds: [queueId],
          limit: 1,
          transports: options?.transports,
        });

        await recordActivityEvent(db, {
          userId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
          activityType: 'notification_manual_retry',
          category: 'communication',
          entityType: 'notification_queue',
          entityId: queueId,
          ipAddress: getRequestClientKey(req),
          metadata: { ...summary, templateKey: job.templateKey },
        });

        return res.json({
          ok: true,
          ...summary,
          message:
            summary.sent > 0
              ? 'Pengiriman ulang berhasil diteruskan ke provider.'
              : 'Pengiriman ulang gagal dan tercatat di log.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menjalankan pengiriman ulang.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/communications/test-send',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('communications', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const channel = req.body?.channel === 'whatsapp' ? 'whatsapp' : 'email';
      const templateKey = String(req.body?.templateKey ?? '').trim();
      const recipientAddress = String(req.body?.recipientAddress ?? '').trim();

      if (!templateKey || !recipientAddress) {
        return res.status(400).json({
          ok: false,
          message: 'Channel, templateKey, dan alamat tujuan pengujian wajib diisi.',
        });
      }

      const normalizedAddress =
        channel === 'whatsapp'
          ? normalizeE164IndonesianPhone(recipientAddress)
          : recipientAddress.toLowerCase();

      if (!normalizedAddress) {
        return res.status(400).json({ ok: false, message: 'Format tujuan pengujian tidak valid.' });
      }

      try {
        const queueId = crypto.randomUUID();
        const nowIso = new Date().toISOString();

        await db.insert(notificationQueue).values({
          id: queueId,
          notificationId: null,
          recipientUserId: actor.id,
          channel,
          category: 'system',
          templateKey,
          recipientAddress: normalizedAddress,
          idempotencyKey: `test:${queueId}`,
          payloadJson: JSON.stringify({
            fullName: actor.fullName,
            memberId: actor.memberId,
            orderNumber: 'ORD-TEST-001',
            totalAmount: 'Rp 150.000',
            partnerName: 'DGOINKS Hub Testing',
            trackUrl: `${process.env.APP_URL || ''}/#track`,
            portalUrl: `${process.env.APP_URL || ''}/#portal`,
          }),
          status: 'QUEUED',
          attemptCount: 0,
          maxRetries: 1,
          nextAttemptAt: nowIso,
        });

        const summary = await processNotificationQueueBatch(db, {
          queueIds: [queueId],
          limit: 1,
          transports: options?.transports,
        });

        await recordActivityEvent(db, {
          userId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
          activityType: 'communication_test_send',
          category: 'communication',
          entityType: 'notification_queue',
          entityId: queueId,
          result: summary.sent > 0 ? 'success' : 'failure',
          ipAddress: getRequestClientKey(req),
          metadata: { channel, templateKey, sent: summary.sent, failed: summary.failed },
        });

        const jobRows = await db
          .select()
          .from(notificationQueue)
          .where(eq(notificationQueue.id, queueId))
          .limit(1);

        return res.json({
          ok: summary.sent > 0,
          queueItem: jobRows[0] ?? null,
          ...summary,
          message:
            summary.sent > 0
              ? 'Pesan pengujian berhasil diteruskan ke provider.'
              : jobRows[0]?.failureReason ?? 'Pengiriman uji gagal (periksa konfigurasi provider).',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menjalankan pengujian kirim.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/communications/consents',
    requireEnterprisePermission('communications', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [userRows, prefRows, consentRows] = await Promise.all([
          db
            .select({
              id: users.id,
              memberId: users.memberId,
              fullName: users.fullName,
              email: users.email,
              phoneWhatsapp: users.phoneWhatsapp,
              roleCode: roles.code,
            })
            .from(users)
            .innerJoin(roles, eq(users.roleId, roles.id)),
          db.select().from(notificationPreferences),
          db.select().from(communicationConsents).orderBy(desc(communicationConsents.recordedAt)),
        ]);

        const prefMap = new Map(prefRows.map((p) => [p.userId, p]));
        const latestWa = new Map<string, string>();
        const latestMkt = new Map<string, string>();
        for (const c of consentRows) {
          if (c.channel === 'whatsapp' && !latestWa.has(c.userId)) latestWa.set(c.userId, c.status);
          if (c.channel === 'email' && c.consentType === 'marketing' && !latestMkt.has(c.userId)) {
            latestMkt.set(c.userId, c.status);
          }
        }

        const items = userRows.slice(0, 100).map((u) => {
          const pref = prefMap.get(u.id);
          return {
            userId: u.id,
            memberId: u.memberId,
            fullName: u.fullName,
            roleCode: u.roleCode,
            emailMasked: maskEmailForDisplay(u.email),
            phoneMasked: maskPhoneForDisplay(u.phoneWhatsapp),
            emailEnabled: pref ? Boolean(pref.emailEnabled) : true,
            whatsappEnabled: pref ? Boolean(pref.whatsappEnabled) : false,
            marketingEnabled: pref ? Boolean(pref.marketingEnabled) : false,
            whatsappOptInStatus: latestWa.get(u.id) ?? 'not_opted_in',
            marketingEmailOptInStatus: latestMkt.get(u.id) ?? 'not_opted_in',
          };
        });

        return res.json({ ok: true, items });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat status persetujuan pengguna.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/communications/bulk-send',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('communications', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rate = bulkSendRateLimiter.consume(actor.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({
          ok: false,
          message: `Batas pengiriman massal tercapai. Tunggu ${rate.retryAfterSeconds} detik.`,
        });
      }

      const channel = req.body?.channel === 'whatsapp' ? 'whatsapp' : 'email';
      const templateKey = String(req.body?.templateKey ?? '').trim();
      const targetRole = String(req.body?.targetRole ?? 'all').trim();
      const messageGroup = req.body?.messageGroup === 'marketing' ? 'marketing' : 'operational';

      if (!templateKey) {
        return res.status(400).json({ ok: false, message: 'Pilih template untuk dikirim.' });
      }

      try {
        const userRows = await db
          .select({
            id: users.id,
            fullName: users.fullName,
            email: users.email,
            phoneWhatsapp: users.phoneWhatsapp,
            memberId: users.memberId,
            roleCode: roles.code,
            accountStatus: users.accountStatus,
          })
          .from(users)
          .innerJoin(roles, eq(users.roleId, roles.id));

        const targetUsers = userRows.filter(
          (u) => u.accountStatus === 'active' && (targetRole === 'all' || u.roleCode === targetRole)
        );

        let queuedCount = 0;
        let skippedOptOutCount = 0;
        const nowIso = new Date().toISOString();
        const campaignBatchId = crypto.randomUUID().slice(0, 8);

        for (const u of targetUsers) {
          const state = await getUserNotificationPreferencesAndConsents(db, u.id);
          const recipientAddr =
            channel === 'whatsapp'
              ? normalizeE164IndonesianPhone(u.phoneWhatsapp)
              : u.email;

          const eligibility = evaluateChannelEligibility({
            channel,
            messageGroup,
            preferences: state.preferences,
            whatsappOptInConsent: state.whatsappOptInConsent,
            marketingEmailOptInConsent: state.marketingEmailOptInConsent,
            recipientAddress: recipientAddr,
          });

          if (!eligibility.allowed || !recipientAddr) {
            skippedOptOutCount += 1;
            continue;
          }

          await db.insert(notificationQueue).values({
            id: crypto.randomUUID(),
            notificationId: null,
            recipientUserId: u.id,
            channel,
            category: messageGroup === 'marketing' ? 'marketing' : 'system',
            templateKey,
            recipientAddress: recipientAddr,
            idempotencyKey: `bulk:${campaignBatchId}:${u.id}:${channel}`,
            payloadJson: JSON.stringify({
              fullName: u.fullName,
              memberId: u.memberId,
              portalUrl: `${process.env.APP_URL || ''}/#portal`,
            }),
            status: 'QUEUED',
            attemptCount: 0,
            maxRetries: 3,
            nextAttemptAt: nowIso,
          });
          queuedCount += 1;
        }

        await recordActivityEvent(db, {
          userId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
          activityType: 'communication_bulk_queued',
          category: 'communication',
          entityType: 'notification_queue',
          entityId: campaignBatchId,
          ipAddress: getRequestClientKey(req),
          metadata: {
            channel,
            templateKey,
            messageGroup,
            targetedUsers: targetUsers.length,
            queuedCount,
            skippedOptOutCount,
          },
        });

        return res.json({
          ok: true,
          targetedUsers: targetUsers.length,
          queuedCount,
          skippedOptOutCount,
          message: `Siaran diproses ke antrean: ${queuedCount} penerima eligible (opt-in terverifikasi), ${skippedOptOutCount} dilewati karena preferensi/opt-out.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat antrean siaran terbatas.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/communications/media-assets',
    requireEnterprisePermission('communications', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const items = await db
          .select({
            id: mediaAssets.id,
            ownerUserId: mediaAssets.ownerUserId,
            ownerName: users.fullName,
            entityType: mediaAssets.entityType,
            entityId: mediaAssets.entityId,
            resourceType: mediaAssets.resourceType,
            storageProvider: mediaAssets.storageProvider,
            publicId: mediaAssets.publicId,
            secureUrl: mediaAssets.secureUrl,
            originalFilename: mediaAssets.originalFilename,
            mimeType: mediaAssets.mimeType,
            bytes: mediaAssets.bytes,
            createdAt: mediaAssets.createdAt,
          })
          .from(mediaAssets)
          .leftJoin(users, eq(mediaAssets.ownerUserId, users.id))
          .orderBy(desc(mediaAssets.createdAt))
          .limit(100);

        return res.json({
          ok: true,
          cloudinaryStatus: getCloudinaryConfigStatus(),
          items,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat daftar aset media.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 6. Enterprise Activity Monitoring (Immutable Log Viewer & CSV Export)
  // ---------------------------------------------------------------------------
  async function queryFilteredActivityLogs(query: Record<string, unknown>) {
    const db = getDb()!;
    const category = String(query.category ?? 'all').trim();
    const resultFilter = String(query.result ?? 'all').trim();
    const q = String(query.q ?? '').trim().toLowerCase();
    const dateFrom = String(query.dateFrom ?? '').trim();
    const dateTo = String(query.dateTo ?? '').trim();

    const rows = await db
      .select()
      .from(activityLogs)
      .orderBy(desc(activityLogs.createdAt))
      .limit(1000);

    return rows
      .filter((r) => {
        if (category !== 'all' && r.category !== category) return false;
        if (resultFilter !== 'all' && r.result !== resultFilter) return false;
        if (dateFrom && r.createdAt.slice(0, 10) < dateFrom) return false;
        if (dateTo && r.createdAt.slice(0, 10) > dateTo) return false;
        if (!q) return true;
        return `${r.activityType} ${r.actorEmail ?? ''} ${r.actorRole ?? ''} ${r.entityType} ${r.entityId ?? ''} ${r.category}`
          .toLowerCase()
          .includes(q);
      })
      .map((r) => {
        let safeMeta: Record<string, unknown> | null = null;
        if (r.metadataJson) {
          try {
            safeMeta = sanitizeActivityMetadata(JSON.parse(r.metadataJson));
          } catch {
            safeMeta = null;
          }
        }
        return {
          ...r,
          metadataJson: safeMeta ? JSON.stringify(safeMeta) : null,
        };
      });
  }

  app.get(
    '/api/enterprise/activity-logs',
    requireEnterprisePermission('activity_logs', 'view'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);
        const filtered = await queryFilteredActivityLogs(req.query as Record<string, unknown>);
        return res.json({
          ok: true,
          total: filtered.length,
          page,
          pageSize,
          items: filtered.slice(offset, offset + pageSize),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          total: 0,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat log aktivitas.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/activity-logs/export',
    requireEnterprisePermission('activity_logs', 'export'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      try {
        const filtered = await queryFilteredActivityLogs(req.query as Record<string, unknown>);
        const headers = [
          'Log ID',
          'Waktu (UTC)',
          'Email Aktor',
          'Peran',
          'Kategori',
          'Aktivitas',
          'Hasil',
          'Entitas',
          'ID Entitas',
          'IP (Masked)',
        ];
        const rows = filtered.map((r) => [
          r.id,
          r.createdAt,
          r.actorEmail ?? '-',
          r.actorRole ?? '-',
          r.category,
          r.activityType,
          r.result,
          r.entityType,
          r.entityId ?? '-',
          r.ipAddress ?? '-',
        ]);
        const csvBody = buildSafeCsvContent(headers, rows);

        await recordActivityEvent(db, {
          userId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.roleCode,
          activityType: 'activity_logs_exported_csv',
          category: 'reporting',
          entityType: 'activity_logs',
          ipAddress: getRequestClientKey(req),
          metadata: { exportedRows: rows.length },
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="dgoinks-activity-monitoring.csv"'
        );
        return res.status(200).send(csvBody);
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengekspor log aktivitas.',
        });
      }
    }
  );
}
