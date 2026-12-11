import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { and, desc, eq, inArray, lte, or } from 'drizzle-orm';
import {
  activityLogs,
  communicationConsents,
  communicationIntegrations,
  notificationDeliveryLogs,
  notificationPreferences,
  notificationQueue,
  notificationTemplates,
  notifications,
  roles,
  users,
} from '../db/schema';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  computeNextRetryTimestamp,
  evaluateChannelEligibility,
  normalizeE164IndonesianPhone,
  normalizePrivacySafeIp,
  renderTemplatePlaceholders,
  sanitizeActivityMetadata,
  shouldRetryDelivery,
  type DeliveryStatus,
  type IntegrationStatus,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationPreferenceState,
  type NotificationPriority,
} from '../shared/communications';
import { getCloudinaryConfigStatus } from './cloudinaryService';
import { dispatchWebPushToUser } from './pwaPushRoutes';
import type { DbInstance } from './stage2Routes';

export interface EmailTransportStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | 'none';
  status: IntegrationStatus;
  fromAddress: string | null;
  smtpHost: string | null;
  smtpPort: number;
  requiredEnvVars: string[];
  message: string;
}

export interface WhatsappIntegrationStatus {
  configured: boolean;
  status: IntegrationStatus;
  apiEndpoint: string;
  businessAccountId: string | null;
  phoneNumberId: string | null;
  webhookUrl: string | null;
  webhookSecretConfigured: boolean;
  webhookVerifyTokenConfigured: boolean;
  requiredEnvVars: string[];
  message: string;
}

export function getEmailIntegrationStatus(): EmailTransportStatus {
  const smtpHost = process.env.SMTP_HOST?.trim() || '';
  const smtpPort = Number(process.env.SMTP_PORT || 587) || 587;
  const smtpFrom = process.env.SMTP_FROM?.trim() || process.env.EMAIL_FROM?.trim() || '';
  const resendKey = process.env.RESEND_API_KEY?.trim() || '';

  if (smtpHost && smtpFrom) {
    return {
      configured: true,
      provider: 'smtp',
      status: 'CONFIGURED',
      fromAddress: smtpFrom,
      smtpHost,
      smtpPort,
      requiredEnvVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'],
      message: `Transport SMTP aktif melalui host ${smtpHost}:${smtpPort}.`,
    };
  }
  if (resendKey && smtpFrom) {
    return {
      configured: true,
      provider: 'resend',
      status: 'CONFIGURED',
      fromAddress: smtpFrom,
      smtpHost: null,
      smtpPort: 443,
      requiredEnvVars: ['RESEND_API_KEY', 'EMAIL_FROM'],
      message: 'Transport Resend Email API aktif.',
    };
  }
  if (resendKey) {
    return {
      configured: true,
      provider: 'resend',
      status: 'CONFIGURED',
      fromAddress: 'noreply@dgoinks.id',
      smtpHost: null,
      smtpPort: 443,
      requiredEnvVars: ['RESEND_API_KEY', 'EMAIL_FROM'],
      message: 'Transport Resend API aktif (disarankan menyetel EMAIL_FROM/SMTP_FROM resmi).',
    };
  }

  return {
    configured: false,
    provider: 'none',
    status: 'NOT_CONFIGURED',
    fromAddress: null,
    smtpHost: null,
    smtpPort: 587,
    requiredEnvVars: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'RESEND_API_KEY'],
    message:
      'Penyedia pengiriman email resmi (SMTP atau Resend API) belum dikonfigurasi pada environment server.',
  };
}

export function getWhatsappIntegrationStatus(): WhatsappIntegrationStatus {
  const businessAccountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
  const apiEndpoint =
    process.env.WHATSAPP_API_ENDPOINT?.trim() || 'https://graph.facebook.com/v21.0';
  const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim() || null;
  const webhookVerifyTokenConfigured = Boolean(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim());
  const webhookSecretConfigured = Boolean(process.env.WHATSAPP_APP_SECRET?.trim());

  const configured = Boolean(phoneNumberId && accessToken);
  return {
    configured,
    status: configured ? 'CONFIGURED' : 'NOT_CONFIGURED',
    apiEndpoint,
    businessAccountId: businessAccountId || null,
    phoneNumberId: phoneNumberId || null,
    webhookUrl,
    webhookSecretConfigured,
    webhookVerifyTokenConfigured,
    requiredEnvVars: [
      'WHATSAPP_BUSINESS_ACCOUNT_ID',
      'WHATSAPP_PHONE_NUMBER_ID',
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
      'WHATSAPP_APP_SECRET',
    ],
    message: configured
      ? `Meta WhatsApp Business Cloud API aktif untuk Phone Number ID ${phoneNumberId}.`
      : 'WhatsApp Business Platform belum dikonfigurasi (WHATSAPP_PHONE_NUMBER_ID dan WHATSAPP_ACCESS_TOKEN belum disetel).',
  };
}

export async function recordActivityEvent(
  db: DbInstance | null,
  params: {
    userId?: string | null;
    actorEmail?: string | null;
    actorRole?: string | null;
    activityType: string;
    category?:
      | 'auth'
      | 'profile'
      | 'rbac'
      | 'partner'
      | 'catalog'
      | 'inventory'
      | 'commerce'
      | 'finance'
      | 'communication'
      | 'media'
      | 'reporting'
      | 'security'
      | 'operations';
    entityType: string;
    entityId?: string | null;
    result?: 'success' | 'failure' | 'blocked';
    ipAddress?: string | null;
    userAgent?: string | null;
    metadata?: Record<string, unknown> | null;
  }
): Promise<void> {
  if (!db) return;
  try {
    let resolvedEmail = params.actorEmail ?? null;
    let resolvedRole = params.actorRole ?? null;
    if ((!resolvedEmail || !resolvedRole) && params.userId) {
      const rows = await db
        .select({ email: users.email, roleCode: roles.code })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.id, params.userId))
        .limit(1);
      if (rows.length > 0) {
        resolvedEmail = resolvedEmail ?? rows[0].email;
        resolvedRole = resolvedRole ?? rows[0].roleCode;
      }
    }

    const safeMeta = params.metadata ? sanitizeActivityMetadata(params.metadata) : null;
    await db.insert(activityLogs).values({
      id: crypto.randomUUID(),
      userId: params.userId ?? null,
      actorEmail: resolvedEmail,
      actorRole: resolvedRole,
      activityType: params.activityType,
      category: params.category ?? 'operations',
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      result: params.result ?? 'success',
      ipAddress: normalizePrivacySafeIp(params.ipAddress),
      userAgent: params.userAgent ? params.userAgent.slice(0, 200) : null,
      metadataJson: safeMeta ? JSON.stringify(safeMeta) : null,
    });
  } catch {
    // Non-fatal so audit/activity write never breaks business transactions
  }
}

export async function getUserNotificationPreferencesAndConsents(
  db: DbInstance,
  userId: string
): Promise<{
  preferences: NotificationPreferenceState;
  whatsappOptInConsent: boolean;
  marketingEmailOptInConsent: boolean;
}> {
  const [prefRows, consentRows] = await Promise.all([
    db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId))
      .limit(1),
    db
      .select()
      .from(communicationConsents)
      .where(eq(communicationConsents.userId, userId))
      .orderBy(desc(communicationConsents.recordedAt)),
  ]);

  const pref = prefRows[0];
  const preferences: NotificationPreferenceState = pref
    ? {
        inAppEnabled: Boolean(pref.inAppEnabled),
        emailEnabled: Boolean(pref.emailEnabled),
        whatsappEnabled: Boolean(pref.whatsappEnabled),
        transactionalEnabled: Boolean(pref.transactionalEnabled),
        securityEnabled: Boolean(pref.securityEnabled),
        marketingEnabled: Boolean(pref.marketingEnabled),
      }
    : { ...DEFAULT_NOTIFICATION_PREFERENCES };

  const latestWaConsent = consentRows.find((c) => c.channel === 'whatsapp');
  const latestMktEmailConsent = consentRows.find(
    (c) => c.channel === 'email' && c.consentType === 'marketing'
  );

  return {
    preferences,
    whatsappOptInConsent: latestWaConsent?.status === 'opted_in',
    marketingEmailOptInConsent: latestMktEmailConsent?.status === 'opted_in',
  };
}

export interface DispatchTransportResult {
  ok: boolean;
  status: 'SENT' | 'FAILED';
  provider: string;
  providerMessageId: string | null;
  httpStatus: number | null;
  errorMessage: string | null;
  responseSummary: string | null;
}

export interface CommunicationTransports {
  sendEmail?: (args: {
    to: string;
    subject: string;
    text: string;
    html: string;
  }) => Promise<DispatchTransportResult>;
  sendWhatsapp?: (args: {
    toE164: string;
    templateName: string;
    languageCode: string;
    bodyText: string;
    variables: Record<string, string | number | null | undefined>;
    approvalStatus: string;
  }) => Promise<DispatchTransportResult>;
}

let registeredTransports: CommunicationTransports | undefined;

export function setRegisteredCommunicationTransports(transports?: CommunicationTransports) {
  registeredTransports = transports;
}

async function defaultSendEmail(args: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<DispatchTransportResult> {
  const status = getEmailIntegrationStatus();
  if (!status.configured) {
    return {
      ok: false,
      status: 'FAILED',
      provider: 'email_unconfigured',
      providerMessageId: null,
      httpStatus: 503,
      errorMessage: 'EMAIL_NOT_CONFIGURED: SMTP atau RESEND_API_KEY belum dikonfigurasi.',
      responseSummary: status.message,
    };
  }

  const fromName = process.env.SMTP_FROM_NAME?.trim() || 'DGOINKS — PT AINK JAYA SEJAHTERA';
  const fromEmail = status.fromAddress || 'noreply@dgoinks.id';

  if (status.provider === 'smtp') {
    try {
      const transporter = nodemailer.createTransport({
        host: status.smtpHost!,
        port: status.smtpPort,
        secure: process.env.SMTP_SECURE === 'true' || status.smtpPort === 465,
        auth:
          process.env.SMTP_USER && process.env.SMTP_PASS
            ? {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
              }
            : undefined,
      });

      const info = await transporter.sendMail({
        from: `"${fromName.replace(/"/g, '')}" <${fromEmail}>`,
        to: args.to,
        subject: args.subject,
        text: args.text,
        html: args.html,
      });
      return {
        ok: true,
        status: 'SENT',
        provider: 'smtp',
        providerMessageId: info.messageId || null,
        httpStatus: 250,
        errorMessage: null,
        responseSummary: `SMTP accepted: ${info.response || 'OK'}`.slice(0, 240),
      };
    } catch (err) {
      return {
        ok: false,
        status: 'FAILED',
        provider: 'smtp',
        providerMessageId: null,
        httpStatus: 500,
        errorMessage: err instanceof Error ? err.message : 'SMTP delivery failed.',
        responseSummary: null,
      };
    }
  }

  // Resend API
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${fromName} <${fromEmail}>`,
        to: [args.to],
        subject: args.subject,
        text: args.text,
        html: args.html,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      return {
        ok: false,
        status: 'FAILED',
        provider: 'resend',
        providerMessageId: null,
        httpStatus: resp.status,
        errorMessage: String(data.message || `Resend API error HTTP ${resp.status}`),
        responseSummary: JSON.stringify(data).slice(0, 240),
      };
    }
    return {
      ok: true,
      status: 'SENT',
      provider: 'resend',
      providerMessageId: typeof data.id === 'string' ? data.id : null,
      httpStatus: resp.status,
      errorMessage: null,
      responseSummary: 'Accepted by Resend API',
    };
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      provider: 'resend',
      providerMessageId: null,
      httpStatus: 502,
      errorMessage: err instanceof Error ? err.message : 'Resend network error.',
      responseSummary: null,
    };
  }
}

async function defaultSendWhatsapp(args: {
  toE164: string;
  templateName: string;
  languageCode: string;
  bodyText: string;
  variables: Record<string, string | number | null | undefined>;
  approvalStatus: string;
}): Promise<DispatchTransportResult> {
  const status = getWhatsappIntegrationStatus();
  if (!status.configured) {
    return {
      ok: false,
      status: 'FAILED',
      provider: 'whatsapp_unconfigured',
      providerMessageId: null,
      httpStatus: 503,
      errorMessage:
        'WHATSAPP_NOT_CONFIGURED: WHATSAPP_PHONE_NUMBER_ID dan WHATSAPP_ACCESS_TOKEN belum disetel.',
      responseSummary: status.message,
    };
  }

  if (args.approvalStatus !== 'APPROVED') {
    return {
      ok: false,
      status: 'FAILED',
      provider: 'whatsapp_cloud_api',
      providerMessageId: null,
      httpStatus: 412,
      errorMessage: `TEMPLATE_NOT_APPROVED: Template WhatsApp "${args.templateName}" berstatus ${args.approvalStatus}.`,
      responseSummary: null,
    };
  }

  const endpoint = `${status.apiEndpoint.replace(/\/$/, '')}/${encodeURIComponent(
    status.phoneNumberId!
  )}/messages`;

  const bodyParams = Object.values(args.variables)
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .slice(0, 6)
    .map((v) => ({ type: 'text', text: String(v).slice(0, 200) }));

  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: args.toE164,
    type: 'template',
    template: {
      name: args.templateName,
      language: { code: args.languageCode || 'id' },
      ...(bodyParams.length > 0
        ? {
            components: [
              {
                type: 'body',
                parameters: bodyParams,
              },
            ],
          }
        : {}),
    },
  };

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      const errObj = data.error as Record<string, unknown> | undefined;
      return {
        ok: false,
        status: 'FAILED',
        provider: 'whatsapp_cloud_api',
        providerMessageId: null,
        httpStatus: resp.status,
        errorMessage: String(errObj?.message || `WhatsApp Cloud API HTTP ${resp.status}`),
        responseSummary: JSON.stringify(data).slice(0, 240),
      };
    }

    const msgArr = Array.isArray(data.messages) ? data.messages : [];
    const firstMsg = (msgArr[0] ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      status: 'SENT', // Never mark DELIVERED until confirmed by provider webhook
      provider: 'whatsapp_cloud_api',
      providerMessageId: typeof firstMsg.id === 'string' ? firstMsg.id : null,
      httpStatus: resp.status,
      errorMessage: null,
      responseSummary: 'Accepted by Meta WhatsApp Cloud API (awaiting webhook delivery confirmation).',
    };
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      provider: 'whatsapp_cloud_api',
      providerMessageId: null,
      httpStatus: 502,
      errorMessage: err instanceof Error ? err.message : 'WhatsApp Cloud API network error.',
      responseSummary: null,
    };
  }
}

export interface BusinessNotificationInput {
  recipientUserId: string;
  category: NotificationCategory;
  messageGroup?: 'transactional' | 'security' | 'operational' | 'marketing';
  notificationType: string;
  title: string;
  message: string;
  relatedEntityType?: string | null;
  relatedRecordId?: string | null;
  priority?: NotificationPriority;
  idempotencyKey?: string | null;
  metadata?: Record<string, unknown>;
  emailTemplateKey?: string | null;
  whatsappTemplateKey?: string | null;
  templateVariables?: Record<string, string | number | null | undefined>;
  dispatchImmediately?: boolean;
  transports?: CommunicationTransports;
}

/**
 * Decoupled notification creator + channel router + queue enqueuer.
 * Never throws so primary business flows remain atomic and resilient.
 */
export async function createAndQueueBusinessNotification(
  db: DbInstance,
  input: BusinessNotificationInput
): Promise<{
  inAppNotificationId: string | null;
  queuedIds: string[];
}> {
  const queuedIds: string[] = [];
  let inAppNotificationId: string | null = null;

  try {
    const userRows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        phoneWhatsapp: users.phoneWhatsapp,
        memberId: users.memberId,
      })
      .from(users)
      .where(eq(users.id, input.recipientUserId))
      .limit(1);

    if (userRows.length === 0) {
      return { inAppNotificationId: null, queuedIds };
    }
    const recipient = userRows[0];

    const messageGroup =
      input.messageGroup ??
      (input.category === 'security'
        ? 'security'
        : input.category === 'marketing'
          ? 'marketing'
          : input.category === 'order' || input.category === 'payment' || input.category === 'transactional'
            ? 'transactional'
            : 'operational');

    const { preferences, whatsappOptInConsent, marketingEmailOptInConsent } =
      await getUserNotificationPreferencesAndConsents(db, recipient.id);

    const baseKey =
      input.idempotencyKey ??
      `${input.recipientUserId}:${input.notificationType}:${input.relatedRecordId ?? crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    // 1. In-App Notification Creation
    const inAppEligibility = evaluateChannelEligibility({
      channel: 'in_app',
      messageGroup,
      preferences,
    });

    if (inAppEligibility.allowed) {
      const inAppIdemKey = `in_app:${baseKey}`;
      const existingInApp = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(eq(notifications.idempotencyKey, inAppIdemKey))
        .limit(1);

      if (existingInApp.length > 0) {
        inAppNotificationId = existingInApp[0].id;
      } else {
        inAppNotificationId = crypto.randomUUID();
        await db.insert(notifications).values({
          id: inAppNotificationId,
          recipientUserId: recipient.id,
          category: input.category,
          notificationType: input.notificationType,
          title: input.title,
          message: input.message,
          relatedEntityType: input.relatedEntityType ?? null,
          relatedRecordId: input.relatedRecordId ?? null,
          channel: 'in_app',
          priority: input.priority ?? 'normal',
          deliveryStatus: 'DELIVERED',
          isRead: false,
          idempotencyKey: inAppIdemKey,
          metadataJson: input.metadata ? JSON.stringify(sanitizeActivityMetadata(input.metadata)) : null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    const vars: Record<string, string | number | null | undefined> = {
      fullName: recipient.fullName,
      memberId: recipient.memberId ?? '',
      portalUrl: `${process.env.APP_URL || ''}/#portal`,
      trackUrl: `${process.env.APP_URL || ''}/#track`,
      ...(input.templateVariables ?? {}),
    };

    // 2. Email Queue Enqueue (only when template requested and recipient opted in/eligible)
    if (input.emailTemplateKey) {
      const emailCheck = evaluateChannelEligibility({
        channel: 'email',
        messageGroup,
        preferences,
        marketingEmailOptInConsent,
        recipientAddress: recipient.email,
      });

      if (emailCheck.allowed) {
        const emailIdemKey = `email:${baseKey}:${input.emailTemplateKey}`;
        const existingQueue = await db
          .select({ id: notificationQueue.id })
          .from(notificationQueue)
          .where(eq(notificationQueue.idempotencyKey, emailIdemKey))
          .limit(1);

        if (existingQueue.length === 0) {
          const queueId = crypto.randomUUID();
          await db.insert(notificationQueue).values({
            id: queueId,
            notificationId: inAppNotificationId,
            recipientUserId: recipient.id,
            channel: 'email',
            category: input.category,
            templateKey: input.emailTemplateKey,
            recipientAddress: recipient.email,
            idempotencyKey: emailIdemKey,
            payloadJson: JSON.stringify(vars),
            status: 'QUEUED',
            attemptCount: 0,
            maxRetries: 3,
            nextAttemptAt: nowIso,
          });
          queuedIds.push(queueId);
        }
      }
    }

    // 3. WhatsApp Queue Enqueue (strict opt-in consent required)
    const e164Phone = normalizeE164IndonesianPhone(recipient.phoneWhatsapp);
    if (input.whatsappTemplateKey && e164Phone) {
      const waCheck = evaluateChannelEligibility({
        channel: 'whatsapp',
        messageGroup,
        preferences,
        whatsappOptInConsent,
        recipientAddress: e164Phone,
      });

      if (waCheck.allowed) {
        const waIdemKey = `whatsapp:${baseKey}:${input.whatsappTemplateKey}`;
        const existingWa = await db
          .select({ id: notificationQueue.id })
          .from(notificationQueue)
          .where(eq(notificationQueue.idempotencyKey, waIdemKey))
          .limit(1);

        if (existingWa.length === 0) {
          const queueId = crypto.randomUUID();
          await db.insert(notificationQueue).values({
            id: queueId,
            notificationId: inAppNotificationId,
            recipientUserId: recipient.id,
            channel: 'whatsapp',
            category: input.category,
            templateKey: input.whatsappTemplateKey,
            recipientAddress: e164Phone,
            idempotencyKey: waIdemKey,
            payloadJson: JSON.stringify(vars),
            status: 'QUEUED',
            attemptCount: 0,
            maxRetries: 3,
            nextAttemptAt: nowIso,
          });
          queuedIds.push(queueId);
        }
      }
    }

    if (inAppEligibility.allowed) {
      await dispatchWebPushToUser(db, {
        userId: recipient.id,
        title: input.title,
        message: input.message,
        category: input.category,
        notificationType: input.notificationType,
        targetUrl:
          input.relatedEntityType === 'order' || input.notificationType.includes('order')
            ? '/#portal'
            : '/#portal',
      }).catch(() => undefined);
    }

    if ((input.dispatchImmediately ?? true) && queuedIds.length > 0) {
      await processNotificationQueueBatch(db, {
        queueIds: queuedIds,
        transports: input.transports,
      });
    }

    return { inAppNotificationId, queuedIds };
  } catch {
    return { inAppNotificationId, queuedIds };
  }
}

/**
 * Processes due `QUEUED` or retryable `FAILED` messages in `notification_queue`,
 * records attempt details in `notification_delivery_logs`, enforces bounded retry limits,
 * and alerts admins when a message exhausts retries (without infinite recursion).
 */
export async function processNotificationQueueBatch(
  db: DbInstance,
  options?: {
    queueIds?: string[];
    limit?: number;
    transports?: CommunicationTransports;
  }
): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  const nowIso = new Date().toISOString();
  const limit = Math.max(1, Math.min(50, options?.limit ?? 20));

  const dueRows = options?.queueIds?.length
    ? await db
        .select()
        .from(notificationQueue)
        .where(
          and(
            inArray(notificationQueue.id, options.queueIds),
            or(eq(notificationQueue.status, 'QUEUED'), eq(notificationQueue.status, 'FAILED'))
          )
        )
        .limit(limit)
    : await db
        .select()
        .from(notificationQueue)
        .where(
          and(
            or(eq(notificationQueue.status, 'QUEUED'), eq(notificationQueue.status, 'FAILED')),
            or(lte(notificationQueue.nextAttemptAt, nowIso), eq(notificationQueue.attemptCount, 0))
          )
        )
        .limit(limit);

  let processed = 0;
  let sent = 0;
  let failed = 0;

  for (const job of dueRows) {
    if (job.status === 'FAILED' && !shouldRetryDelivery(job.attemptCount, job.maxRetries)) {
      continue;
    }

    processed += 1;
    const nextAttemptNumber = job.attemptCount + 1;
    const attemptIso = new Date().toISOString();

    await db
      .update(notificationQueue)
      .set({ status: 'PROCESSING', updatedAt: attemptIso })
      .where(eq(notificationQueue.id, job.id));

    let vars: Record<string, string | number | null | undefined> = {};
    try {
      vars = JSON.parse(job.payloadJson || '{}');
    } catch {
      vars = {};
    }

    const tplRows = await db
      .select()
      .from(notificationTemplates)
      .where(
        and(
          eq(notificationTemplates.templateKey, job.templateKey),
          eq(notificationTemplates.channel, job.channel)
        )
      )
      .limit(1);

    const tpl = tplRows[0];
    let result: DispatchTransportResult;

    if (!tpl || !tpl.isActive) {
      result = {
        ok: false,
        status: 'FAILED',
        provider: job.channel,
        providerMessageId: null,
        httpStatus: 404,
        errorMessage: `Template "${job.templateKey}" (${job.channel}) tidak ditemukan atau nonaktif.`,
        responseSummary: null,
      };
    } else if (job.channel === 'email') {
      const subject = renderTemplatePlaceholders(tpl.subject || tpl.name, vars, false);
      const text = renderTemplatePlaceholders(tpl.bodyText, vars, false);
      const html = renderTemplatePlaceholders(tpl.bodyHtml || `<p>${tpl.bodyText}</p>`, vars, true);
      const sender =
        options?.transports?.sendEmail ?? registeredTransports?.sendEmail ?? defaultSendEmail;
      result = await sender({
        to: job.recipientAddress,
        subject,
        text,
        html,
      });
    } else {
      const bodyText = renderTemplatePlaceholders(tpl.bodyText, vars, false);
      const sender =
        options?.transports?.sendWhatsapp ??
        registeredTransports?.sendWhatsapp ??
        defaultSendWhatsapp;
      result = await sender({
        toE164: job.recipientAddress,
        templateName: tpl.providerTemplateName || tpl.templateKey,
        languageCode: tpl.languageCode || 'id',
        bodyText,
        variables: vars,
        approvalStatus: tpl.approvalStatus,
      });
    }

    await db.insert(notificationDeliveryLogs).values({
      id: crypto.randomUUID(),
      queueId: job.id,
      notificationId: job.notificationId,
      recipientUserId: job.recipientUserId,
      channel: job.channel,
      provider: result.provider,
      attemptNumber: nextAttemptNumber,
      status: result.status,
      providerMessageId: result.providerMessageId,
      httpStatus: result.httpStatus,
      errorMessage: result.errorMessage,
      responseSummary: result.responseSummary,
    });

    if (result.ok) {
      sent += 1;
      await db
        .update(notificationQueue)
        .set({
          status: 'SENT',
          attemptCount: nextAttemptNumber,
          lastAttemptAt: attemptIso,
          nextAttemptAt: null,
          failureReason: null,
          providerName: result.provider,
          providerMessageId: result.providerMessageId,
          updatedAt: attemptIso,
        })
        .where(eq(notificationQueue.id, job.id));
    } else {
      failed += 1;
      const canRetry = shouldRetryDelivery(nextAttemptNumber, job.maxRetries);
      await db
        .update(notificationQueue)
        .set({
          status: 'FAILED',
          attemptCount: nextAttemptNumber,
          lastAttemptAt: attemptIso,
          nextAttemptAt: canRetry ? computeNextRetryTimestamp(nextAttemptNumber) : null,
          failureReason: result.errorMessage,
          providerName: result.provider,
          updatedAt: attemptIso,
        })
        .where(eq(notificationQueue.id, job.id));

      if (!canRetry && job.category !== 'system') {
        await notifyAdminsDirectInAppOnly(db, {
          category: 'system',
          notificationType: 'notification_delivery_failure',
          title: `Kegagalan Pengiriman ${job.channel.toUpperCase()} (${job.templateKey})`,
          message: `Pesan antrean ${job.id} gagal setelah ${nextAttemptNumber} percobaan: ${result.errorMessage}`,
          relatedEntityType: 'notification_queue',
          relatedRecordId: job.id,
          priority: 'high',
        });
      }
    }
  }

  return { processed, sent, failed };
}

/**
 * Direct in-app admin alert helper (never recurses into external email/WA failure loop).
 */
export async function notifyAdminsDirectInAppOnly(
  db: DbInstance,
  params: {
    category: NotificationCategory;
    notificationType: string;
    title: string;
    message: string;
    relatedEntityType?: string | null;
    relatedRecordId?: string | null;
    priority?: NotificationPriority;
    roleCodes?: string[];
  }
): Promise<void> {
  try {
    const targetRoles = params.roleCodes ?? ['super_admin', 'admin'];
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(inArray(roles.code, targetRoles));

    const nowIso = new Date().toISOString();
    for (const adm of admins) {
      const idemKey = `in_app:admin:${params.notificationType}:${params.relatedRecordId ?? 'none'}:${adm.id}:${nowIso.slice(0, 16)}`;
      await db
        .insert(notifications)
        .values({
          id: crypto.randomUUID(),
          recipientUserId: adm.id,
          category: params.category,
          notificationType: params.notificationType,
          title: params.title,
          message: params.message,
          relatedEntityType: params.relatedEntityType ?? null,
          relatedRecordId: params.relatedRecordId ?? null,
          channel: 'in_app',
          priority: params.priority ?? 'normal',
          deliveryStatus: 'DELIVERED',
          isRead: false,
          idempotencyKey: idemKey,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .onConflictDoNothing();
    }
  } catch {
    // Non-fatal
  }
}

export async function syncIntegrationHealthSnapshots(db: DbInstance): Promise<
  Array<{
    providerKey: string;
    providerName: string;
    verificationStatus: IntegrationStatus;
    configured: boolean;
    details: Record<string, unknown>;
    lastHealthCheckAt: string;
    lastError: string | null;
  }>
> {
  const email = getEmailIntegrationStatus();
  const wa = getWhatsappIntegrationStatus();
  const cloud = getCloudinaryConfigStatus();
  const nowIso = new Date().toISOString();

  const updates: Array<{
    key: 'email' | 'whatsapp' | 'cloudinary';
    name: string;
    status: IntegrationStatus;
    configured: boolean;
    details: Record<string, unknown>;
    error: string | null;
  }> = [
    {
      key: 'email',
      name: 'Official Email Transport (SMTP / Resend)',
      status: email.status,
      configured: email.configured,
      details: {
        provider: email.provider,
        fromAddress: email.fromAddress,
        smtpHost: email.smtpHost,
        smtpPort: email.smtpPort,
        requiredEnvVars: email.requiredEnvVars,
      },
      error: email.configured ? null : email.message,
    },
    {
      key: 'whatsapp',
      name: 'Meta WhatsApp Business Cloud API',
      status: wa.status,
      configured: wa.configured,
      details: {
        apiEndpoint: wa.apiEndpoint,
        businessAccountId: wa.businessAccountId,
        phoneNumberId: wa.phoneNumberId,
        webhookUrl: wa.webhookUrl,
        webhookSecretConfigured: wa.webhookSecretConfigured,
        webhookVerifyTokenConfigured: wa.webhookVerifyTokenConfigured,
        requiredEnvVars: wa.requiredEnvVars,
      },
      error: wa.configured ? null : wa.message,
    },
    {
      key: 'cloudinary',
      name: 'Cloudinary Media Storage (Images, Videos, Files)',
      status: cloud.status,
      configured: cloud.configured,
      details: {
        cloudName: cloud.cloudName,
        uploadFolder: cloud.uploadFolder,
        requiredEnvVars: cloud.requiredEnvVars,
      },
      error: cloud.configured ? null : cloud.message,
    },
  ];

  for (const u of updates) {
    await db
      .update(communicationIntegrations)
      .set({
        isEnabled: u.configured,
        configJson: JSON.stringify(u.details),
        verificationStatus: u.status,
        lastHealthCheckAt: nowIso,
        lastError: u.error,
        updatedAt: nowIso,
      })
      .where(eq(communicationIntegrations.providerKey, u.key));
  }

  return updates.map((u) => ({
    providerKey: u.key,
    providerName: u.name,
    verificationStatus: u.status,
    configured: u.configured,
    details: u.details,
    lastHealthCheckAt: nowIso,
    lastError: u.error,
  }));
}

export async function checkEmailTemplateApprovalAndDeliver(
  db: DbInstance,
  queueId: string,
  transports?: CommunicationTransports
) {
  return processNotificationQueueBatch(db, {
    queueIds: [queueId],
    limit: 1,
    transports,
  });
}

export function buildDeliveryStatusFromWhatsappWebhook(
  rawStatus: string
): DeliveryStatus | null {
  switch (rawStatus.toLowerCase()) {
    case 'sent':
      return 'SENT';
    case 'delivered':
      return 'DELIVERED';
    case 'read':
      return 'READ';
    case 'failed':
      return 'FAILED';
    default:
      return null;
  }
}
