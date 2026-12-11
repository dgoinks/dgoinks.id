import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import * as webpush from 'web-push';
import { getDb, getTursoConfigStatus } from '../db/client';
import { webPushSubscriptions } from '../db/schema';
import {
  formatWebPushNotificationPayload,
  isValidWebPushEndpoint,
} from '../shared/pwa';
import { recordActivityEvent } from './notificationEngine';
import {
  getRequestClientKey,
  requireAuth,
  requireSameOriginForCookieMutation,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';

export interface WebPushConfigStatus {
  configured: boolean;
  publicKey: string | null;
  subject: string;
  message: string;
}

export function getWebPushConfigStatus(): WebPushConfigStatus {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@dgoinks.id';

  if (publicKey && privateKey) {
    return {
      configured: true,
      publicKey,
      subject,
      message: 'Web Push VAPID dikonfigurasi dan siap mengirim notifikasi perangkat.',
    };
  }

  return {
    configured: false,
    publicKey: null,
    subject,
    message:
      'Web Push belum aktif di server karena VAPID_PUBLIC_KEY dan VAPID_PRIVATE_KEY belum dikonfigurasi.',
  };
}

let vapidConfiguredSignature: string | null = null;

function ensureWebPushVapidConfigured(): WebPushConfigStatus {
  const cfg = getWebPushConfigStatus();
  if (!cfg.configured || !cfg.publicKey) return cfg;
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const sig = `${cfg.subject}:${cfg.publicKey}:${privateKey}`;
  if (vapidConfiguredSignature !== sig) {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, privateKey);
    vapidConfiguredSignature = sig;
  }
  return cfg;
}

export async function revokeUserPushSubscriptions(
  db: DbInstance,
  params: { userId: string; endpoint?: string | null; allForUser?: boolean }
): Promise<number> {
  const nowIso = new Date().toISOString();
  try {
    if (params.allForUser) {
      const updated = await db
        .update(webPushSubscriptions)
        .set({
          isActive: false,
          revokedAt: nowIso,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(webPushSubscriptions.userId, params.userId),
            eq(webPushSubscriptions.isActive, true)
          )
        )
        .returning({ id: webPushSubscriptions.id });
      return updated.length;
    }

    const endpoint = String(params.endpoint || '').trim();
    if (!endpoint) return 0;

    const updated = await db
      .update(webPushSubscriptions)
      .set({
        isActive: false,
        revokedAt: nowIso,
        updatedAt: nowIso,
      })
      .where(
        and(
          eq(webPushSubscriptions.userId, params.userId),
          eq(webPushSubscriptions.endpoint, endpoint),
          eq(webPushSubscriptions.isActive, true)
        )
      )
      .returning({ id: webPushSubscriptions.id });
    return updated.length;
  } catch {
    return 0;
  }
}

export async function dispatchWebPushToUser(
  db: DbInstance,
  params: {
    userId: string;
    title: string;
    message: string;
    category?: string;
    notificationType?: string;
    targetUrl?: string | null;
    tag?: string | null;
    senderOverride?: (
      subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
      payload: string
    ) => Promise<{ statusCode?: number }>;
  }
): Promise<{
  configured: boolean;
  attempted: number;
  sent: number;
  failed: number;
  revokedExpired: number;
}> {
  const cfg = params.senderOverride
    ? { configured: true, publicKey: 'override', subject: 'mailto:admin@dgoinks.id', message: '' }
    : ensureWebPushVapidConfigured();

  if (!cfg.configured) {
    return { configured: false, attempted: 0, sent: 0, failed: 0, revokedExpired: 0 };
  }

  let subs: Array<{
    id: string;
    endpoint: string;
    p256dhKey: string;
    authKey: string;
  }> = [];

  try {
    subs = await db
      .select({
        id: webPushSubscriptions.id,
        endpoint: webPushSubscriptions.endpoint,
        p256dhKey: webPushSubscriptions.p256dhKey,
        authKey: webPushSubscriptions.authKey,
      })
      .from(webPushSubscriptions)
      .where(
        and(
          eq(webPushSubscriptions.userId, params.userId),
          eq(webPushSubscriptions.isActive, true)
        )
      );
  } catch {
    return { configured: cfg.configured, attempted: 0, sent: 0, failed: 0, revokedExpired: 0 };
  }

  if (subs.length === 0) {
    return { configured: true, attempted: 0, sent: 0, failed: 0, revokedExpired: 0 };
  }

  const payload = JSON.stringify(
    formatWebPushNotificationPayload({
      title: params.title,
      message: params.message,
      category: params.category,
      notificationType: params.notificationType,
      targetUrl: params.targetUrl,
      tag: params.tag,
    })
  );

  let sent = 0;
  let failed = 0;
  let revokedExpired = 0;
  const nowIso = new Date().toISOString();

  for (const sub of subs) {
    try {
      const pushSub = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dhKey,
          auth: sub.authKey,
        },
      };
      if (params.senderOverride) {
        await params.senderOverride(pushSub, payload);
      } else {
        await webpush.sendNotification(pushSub, payload);
      }
      sent += 1;
      await db
        .update(webPushSubscriptions)
        .set({
          lastDispatchedAt: nowIso,
          lastFailureReason: null,
          updatedAt: nowIso,
        })
        .where(eq(webPushSubscriptions.id, sub.id));
    } catch (err: any) {
      failed += 1;
      const statusCode = Number(err?.statusCode ?? 0);
      const isGone = statusCode === 404 || statusCode === 410;
      if (isGone) {
        revokedExpired += 1;
      }
      await db
        .update(webPushSubscriptions)
        .set({
          isActive: isGone ? false : true,
          revokedAt: isGone ? nowIso : null,
          lastFailureReason: String(err?.message || `HTTP ${statusCode || 500}`).slice(0, 200),
          updatedAt: nowIso,
        })
        .where(eq(webPushSubscriptions.id, sub.id));
    }
  }

  return {
    configured: true,
    attempted: subs.length,
    sent,
    failed,
    revokedExpired,
  };
}

export function registerPwaPushRoutes(app: Express) {
  app.get('/api/pwa/push/config', (_req: Request, res: Response) => {
    const status = getWebPushConfigStatus();
    return res.json({
      ok: true,
      configured: status.configured,
      publicKey: status.publicKey,
      message: status.message,
    });
  });

  app.get('/api/pwa/push/subscriptions', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    try {
      const rows = await db
        .select({
          id: webPushSubscriptions.id,
          deviceLabel: webPushSubscriptions.deviceLabel,
          userAgent: webPushSubscriptions.userAgent,
          isActive: webPushSubscriptions.isActive,
          lastDispatchedAt: webPushSubscriptions.lastDispatchedAt,
          createdAt: webPushSubscriptions.createdAt,
        })
        .from(webPushSubscriptions)
        .where(
          and(
            eq(webPushSubscriptions.userId, user.id),
            eq(webPushSubscriptions.isActive, true)
          )
        )
        .orderBy(desc(webPushSubscriptions.updatedAt));

      return res.json({
        ok: true,
        configured: getWebPushConfigStatus().configured,
        items: rows,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat daftar perangkat Web Push.',
      });
    }
  });

  app.post(
    '/api/pwa/push/subscribe',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const config = getTursoConfigStatus();
      const db = getDb();
      if (!config.configured || !db) {
        return res.status(503).json({
          ok: false,
          message: config.message,
        });
      }

      const user = req.authUser!;
      const rawSub = req.body?.subscription ?? req.body;
      const endpoint = String(rawSub?.endpoint ?? '').trim();
      const p256dh = String(rawSub?.keys?.p256dh ?? rawSub?.p256dh ?? '').trim();
      const auth = String(rawSub?.keys?.auth ?? rawSub?.auth ?? '').trim();
      const deviceLabel = String(req.body?.deviceLabel ?? '').trim().slice(0, 120) || null;
      const ua =
        typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent'].slice(0, 200)
          : null;

      if (!isValidWebPushEndpoint(endpoint) || !p256dh || !auth) {
        return res.status(400).json({
          ok: false,
          message: 'Data subscription Web Push tidak valid atau tidak lengkap.',
        });
      }

      const nowIso = new Date().toISOString();
      try {
        const existing = await db
          .select({ id: webPushSubscriptions.id })
          .from(webPushSubscriptions)
          .where(eq(webPushSubscriptions.endpoint, endpoint))
          .limit(1);

        let subId: string;
        if (existing.length > 0) {
          subId = existing[0].id;
          // Re-bind endpoint strictly to current authenticated user & reactivate
          await db
            .update(webPushSubscriptions)
            .set({
              userId: user.id,
              p256dhKey: p256dh,
              authKey: auth,
              userAgent: ua,
              deviceLabel: deviceLabel ?? 'Perangkat Aktif',
              isActive: true,
              revokedAt: null,
              lastFailureReason: null,
              updatedAt: nowIso,
            })
            .where(eq(webPushSubscriptions.id, subId));
        } else {
          subId = crypto.randomUUID();
          await db.insert(webPushSubscriptions).values({
            id: subId,
            userId: user.id,
            endpoint,
            p256dhKey: p256dh,
            authKey: auth,
            userAgent: ua,
            deviceLabel: deviceLabel ?? 'Perangkat Aktif',
            isActive: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        await recordActivityEvent(db, {
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleCode,
          activityType: 'pwa_push_subscribed',
          category: 'communication',
          entityType: 'web_push_subscriptions',
          entityId: subId,
          ipAddress: getRequestClientKey(req),
          userAgent: ua,
        });

        return res.status(201).json({
          ok: true,
          subscriptionId: subId,
          vapidConfigured: getWebPushConfigStatus().configured,
          message: 'Perangkat berhasil didaftarkan untuk notifikasi Web Push akun Anda.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan langganan Web Push.',
        });
      }
    }
  );

  app.post(
    '/api/pwa/push/unsubscribe',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb();
      if (!db) {
        return res.status(503).json({ ok: false, message: 'Database tidak tersedia.' });
      }
      const user = req.authUser!;
      const endpoint = String(req.body?.endpoint ?? '').trim();
      const allForUser = Boolean(req.body?.all);

      const revokedCount = await revokeUserPushSubscriptions(db, {
        userId: user.id,
        endpoint: endpoint || null,
        allForUser: allForUser || !endpoint,
      });

      await recordActivityEvent(db, {
        userId: user.id,
        actorEmail: user.email,
        actorRole: user.roleCode,
        activityType: 'pwa_push_unsubscribed',
        category: 'communication',
        entityType: 'web_push_subscriptions',
        entityId: user.id,
        ipAddress: getRequestClientKey(req),
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        metadata: { revokedCount, scope: allForUser || !endpoint ? 'all_user_devices' : 'device' },
      });

      return res.json({
        ok: true,
        revokedCount,
        message: 'Langganan notifikasi Web Push telah dinonaktifkan.',
      });
    }
  );

  app.post(
    '/api/pwa/push/test',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb();
      if (!db) {
        return res.status(503).json({ ok: false, message: 'Database tidak tersedia.' });
      }
      const user = req.authUser!;
      const cfg = getWebPushConfigStatus();
      if (!cfg.configured) {
        return res.status(503).json({
          ok: false,
          configured: false,
          reason: 'VAPID_NOT_CONFIGURED',
          message: cfg.message,
        });
      }

      const result = await dispatchWebPushToUser(db, {
        userId: user.id,
        title: 'Uji Notifikasi DGOINKS',
        message: `Notifikasi Web Push aktif untuk akun ${user.fullName} (${user.memberId}).`,
        category: 'system',
        notificationType: 'pwa_push_test',
        targetUrl: '/#portal',
      });

      return res.json({
        ok: result.sent > 0 || result.attempted === 0,
        ...result,
        message:
          result.attempted === 0
            ? 'Belum ada perangkat aktif yang berlangganan notifikasi pada akun ini.'
            : result.sent > 0
              ? `Uji Web Push terkirim ke ${result.sent} perangkat.`
              : 'Pengiriman uji Web Push gagal. Periksa izin browser atau endpoint perangkat.',
      });
    }
  );
}
