import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  digitalOrders,
  digitalOrderStatusHistory,
  digitalPaymentRecords,
  digitalTransactionAuditLogs,
  users,
} from '../db/schema';
import {
  canTransitionDigitalOrderStatus,
  type DigitalOrderStatus,
} from '../shared/digitalStore';
import { sanitizeActivityMetadata } from '../shared/communications';
import { recordActivityEvent } from './notificationEngine';
import type { DbInstance } from './stage2Routes';

export interface MidtransConfigStatus {
  configured: boolean;
  environment: 'SANDBOX' | 'PRODUCTION';
  status: 'NOT_CONFIGURED' | 'SANDBOX' | 'PRODUCTION';
  isProduction: boolean;
  clientKey: string | null;
  merchantId: string | null;
  signatureSecretConfigured: boolean;
  snapJsUrl: string;
  snapApiBase: string;
  coreApiBase: string;
  requiredEnvVars: string[];
  message: string;
}

export function getMidtransConfigStatus(): MidtransConfigStatus {
  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim() || '';
  const clientKey = process.env.MIDTRANS_CLIENT_KEY?.trim() || '';
  const signatureSecret = process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim() || '';
  const merchantId = process.env.MIDTRANS_MERCHANT_ID?.trim() || null;
  const isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true';

  const configured = Boolean(serverKey && clientKey);
  const environment = isProduction ? 'PRODUCTION' : 'SANDBOX';
  const status: MidtransConfigStatus['status'] = !configured
    ? 'NOT_CONFIGURED'
    : isProduction
      ? 'PRODUCTION'
      : 'SANDBOX';

  return {
    configured,
    environment,
    status,
    isProduction,
    clientKey: configured ? clientKey : null,
    merchantId,
    signatureSecretConfigured: Boolean(signatureSecret || serverKey),
    snapJsUrl: isProduction
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js',
    snapApiBase: isProduction
      ? 'https://app.midtrans.com/snap/v1'
      : 'https://app.sandbox.midtrans.com/snap/v1',
    coreApiBase: isProduction
      ? 'https://api.midtrans.com/v2'
      : 'https://api.sandbox.midtrans.com/v2',
    requiredEnvVars: [
      'MIDTRANS_SERVER_KEY',
      'MIDTRANS_CLIENT_KEY',
      'MIDTRANS_IS_PRODUCTION',
      'MIDTRANS_MERCHANT_ID',
      'MIDTRANS_SIGNATURE_SECRET_KEY',
    ],
    message: !configured
      ? 'Payment gateway Midtrans belum dikonfigurasi (MIDTRANS_SERVER_KEY & MIDTRANS_CLIENT_KEY belum disetel).'
      : isProduction
        ? 'Midtrans Production Gateway aktif.'
        : 'Midtrans Sandbox Gateway aktif untuk pengujian.',
  };
}

export function buildMidtransBasicAuthHeader(): string | null {
  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim() || '';
  if (!serverKey) return null;
  return `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`;
}

export function computeMidtransWebhookSignature(params: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  secretKey: string;
}): string {
  return crypto
    .createHash('sha512')
    .update(`${params.orderId}${params.statusCode}${params.grossAmount}${params.secretKey}`)
    .digest('hex');
}

export function verifyMidtransWebhookSignature(payload: {
  order_id?: unknown;
  status_code?: unknown;
  gross_amount?: unknown;
  signature_key?: unknown;
  merchant_id?: unknown;
}): {
  valid: boolean;
  reason?: string;
} {
  const orderId = String(payload.order_id ?? '').trim();
  const statusCode = String(payload.status_code ?? '').trim();
  const grossAmount = String(payload.gross_amount ?? '').trim();
  const signatureKey = String(payload.signature_key ?? '').trim().toLowerCase();

  const secretKey =
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim() ||
    process.env.MIDTRANS_SERVER_KEY?.trim() ||
    '';

  if (!secretKey) {
    return { valid: false, reason: 'midtrans_signature_secret_missing' };
  }
  if (!orderId || !statusCode || !grossAmount || !signatureKey) {
    return { valid: false, reason: 'missing_required_signature_fields' };
  }

  const configuredMerchantId = process.env.MIDTRANS_MERCHANT_ID?.trim();
  if (configuredMerchantId && payload.merchant_id !== undefined && payload.merchant_id !== null) {
    if (String(payload.merchant_id).trim() !== configuredMerchantId) {
      return { valid: false, reason: 'merchant_id_mismatch' };
    }
  }

  const expected = computeMidtransWebhookSignature({
    orderId,
    statusCode,
    grossAmount,
    secretKey,
  }).toLowerCase();

  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(signatureKey, 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return { valid: false, reason: 'signature_length_mismatch' };
  }
  const matches = crypto.timingSafeEqual(expectedBuf, receivedBuf);
  return matches ? { valid: true } : { valid: false, reason: 'invalid_signature' };
}

export type ClassifiedMidtransStatus =
  | 'VERIFIED'
  | 'PENDING'
  | 'EXPIRED'
  | 'FAILED'
  | 'REFUNDED';

export function classifyMidtransTransactionStatus(params: {
  transactionStatus?: string | null;
  fraudStatus?: string | null;
}): ClassifiedMidtransStatus {
  const tx = String(params.transactionStatus ?? '').trim().toLowerCase();
  const fraud = String(params.fraudStatus ?? '').trim().toLowerCase();

  if (tx === 'settlement') return 'VERIFIED';
  if (tx === 'capture') {
    if (fraud === 'deny') return 'FAILED';
    if (fraud === 'challenge') return 'PENDING';
    return 'VERIFIED';
  }
  if (tx === 'pending' || tx === 'authorize') return 'PENDING';
  if (tx === 'expire') return 'EXPIRED';
  if (tx === 'refund' || tx === 'partial_refund') return 'REFUNDED';
  if (tx === 'cancel' || tx === 'deny' || tx === 'failure') return 'FAILED';
  return 'PENDING';
}

export async function createMidtransTransaction(
  db: DbInstance,
  digitalOrderId: string,
  options?: {
    fetchFn?: typeof fetch;
    appBaseUrl?: string;
  }
): Promise<{
  ok: boolean;
  notConfigured?: boolean;
  snapToken: string | null;
  redirectUrl: string | null;
  midtransOrderId: string;
  clientKey: string | null;
  snapJsUrl: string;
  isProduction: boolean;
  message: string;
}> {
  const config = getMidtransConfigStatus();
  const orderRows = await db
    .select()
    .from(digitalOrders)
    .where(eq(digitalOrders.id, digitalOrderId))
    .limit(1);

  if (orderRows.length === 0) {
    throw new Error('Pesanan digital tidak ditemukan.');
  }
  const order = orderRows[0];

  const existingPayRows = await db
    .select()
    .from(digitalPaymentRecords)
    .where(eq(digitalPaymentRecords.digitalOrderId, order.id))
    .limit(1);

  const existingPay = existingPayRows[0];
  if (
    existingPay?.snapToken &&
    existingPay?.snapRedirectUrl &&
    existingPay.grossAmount === order.grossAmount &&
    order.paymentStatus !== 'EXPIRED' &&
    order.paymentStatus !== 'FAILED'
  ) {
    return {
      ok: true,
      snapToken: existingPay.snapToken,
      redirectUrl: existingPay.snapRedirectUrl,
      midtransOrderId: order.midtransOrderId,
      clientKey: config.clientKey,
      snapJsUrl: config.snapJsUrl,
      isProduction: config.isProduction,
      message: 'Token pembayaran Midtrans sudah tersedia.',
    };
  }

  if (!config.configured) {
    return {
      ok: false,
      notConfigured: true,
      snapToken: null,
      redirectUrl: null,
      midtransOrderId: order.midtransOrderId,
      clientKey: null,
      snapJsUrl: config.snapJsUrl,
      isProduction: config.isProduction,
      message: config.message,
    };
  }

  let customerDetails: Record<string, string> = {
    first_name: order.isGuest ? 'Pelanggan Digital DGOINKS' : 'Member DGOINKS',
  };
  if (order.userId) {
    const userRows = await db
      .select({
        fullName: users.fullName,
        email: users.email,
        phoneWhatsapp: users.phoneWhatsapp,
      })
      .from(users)
      .where(eq(users.id, order.userId))
      .limit(1);
    if (userRows[0]) {
      customerDetails = {
        first_name: userRows[0].fullName.slice(0, 60),
        email: userRows[0].email,
        ...(userRows[0].phoneWhatsapp ? { phone: userRows[0].phoneWhatsapp } : {}),
      };
    }
  } else {
    if (order.guestEmail) customerDetails.email = order.guestEmail;
    if (order.guestPhone) customerDetails.phone = order.guestPhone;
  }

  const baseUrl = (options?.appBaseUrl || process.env.APP_URL || '').replace(/\/$/, '');
  const callbacks = baseUrl
    ? {
        finish: `${baseUrl}/digital-store/payment-pending?order_id=${encodeURIComponent(order.midtransOrderId)}`,
        error: `${baseUrl}/digital-store/payment-failed?order_id=${encodeURIComponent(order.midtransOrderId)}`,
        pending: `${baseUrl}/digital-store/payment-pending?order_id=${encodeURIComponent(order.midtransOrderId)}`,
      }
    : undefined;

  const snapRequestBody = {
    transaction_details: {
      order_id: order.midtransOrderId,
      gross_amount: order.grossAmount,
    },
    item_details: [
      {
        id: order.buyerSkuCode.slice(0, 50),
        price: order.unitSellingPrice,
        quantity: order.quantity,
        name: order.productName.slice(0, 50),
        category: order.categorySlug,
      },
    ],
    customer_details: customerDetails,
    ...(callbacks ? { callbacks } : {}),
    expiry: {
      unit: 'minutes',
      duration: 30,
    },
  };

  const authHeader = buildMidtransBasicAuthHeader()!;
  const fetchImpl = options?.fetchFn ?? fetch;
  const resp = await fetchImpl(`${config.snapApiBase}/transactions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify(snapRequestBody),
  });

  const respData = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || typeof respData.token !== 'string') {
    const errMessages = Array.isArray(respData.error_messages)
      ? respData.error_messages.join('; ')
      : String(respData.status_message || `Midtrans Snap HTTP ${resp.status}`);

    await db.insert(digitalTransactionAuditLogs).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      entityType: 'digital_payment',
      entityId: order.midtransOrderId,
      action: 'midtrans_snap_create_failed',
      actorUserId: order.userId,
      actorRole: order.buyerRoleCode,
      afterJson: JSON.stringify(sanitizeActivityMetadata({ httpStatus: resp.status, error: errMessages })),
      notes: errMessages,
    });

    return {
      ok: false,
      snapToken: null,
      redirectUrl: null,
      midtransOrderId: order.midtransOrderId,
      clientKey: config.clientKey,
      snapJsUrl: config.snapJsUrl,
      isProduction: config.isProduction,
      message: `Gagal membuat sesi pembayaran Midtrans: ${errMessages}`,
    };
  }

  const snapToken = respData.token;
  const redirectUrl =
    typeof respData.redirect_url === 'string'
      ? respData.redirect_url
      : `${config.isProduction ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com'}/snap/v4/redirection/${snapToken}`;

  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  if (existingPay) {
    await db
      .update(digitalPaymentRecords)
      .set({
        snapToken,
        snapRedirectUrl: redirectUrl,
        isProduction: config.isProduction,
        grossAmount: order.grossAmount,
        expiryTime: expiresAt,
        rawResponseJson: JSON.stringify(
          sanitizeActivityMetadata({
            hasToken: true,
            redirectUrl,
            environment: config.environment,
          })
        ),
        updatedAt: nowIso,
      })
      .where(eq(digitalPaymentRecords.id, existingPay.id));
  } else {
    await db.insert(digitalPaymentRecords).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      midtransOrderId: order.midtransOrderId,
      snapToken,
      snapRedirectUrl: redirectUrl,
      isProduction: config.isProduction,
      grossAmount: order.grossAmount,
      gatewayFeeAmount: 0,
      transactionStatus: 'pending',
      expiryTime: expiresAt,
      verifiedByWebhook: false,
      verifiedByStatusApi: false,
      rawResponseJson: JSON.stringify(
        sanitizeActivityMetadata({
          hasToken: true,
          redirectUrl,
          environment: config.environment,
        })
      ),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  if (
    order.status === 'CREATED' &&
    canTransitionDigitalOrderStatus('CREATED', 'WAITING_PAYMENT')
  ) {
    await db
      .update(digitalOrders)
      .set({
        status: 'WAITING_PAYMENT',
        expiresAt,
        updatedAt: nowIso,
      })
      .where(eq(digitalOrders.id, order.id));

    await db.insert(digitalOrderStatusHistory).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      fromStatus: 'CREATED',
      toStatus: 'WAITING_PAYMENT',
      actorType: 'system',
      actorId: order.userId,
      notes: `Sesi Midtrans Snap (${config.environment}) berhasil dibuat.`,
      createdAt: nowIso,
    });
  }

  await db.insert(digitalTransactionAuditLogs).values({
    id: crypto.randomUUID(),
    digitalOrderId: order.id,
    entityType: 'digital_payment',
    entityId: order.midtransOrderId,
    action: 'midtrans_snap_created',
    actorUserId: order.userId,
    actorRole: order.buyerRoleCode,
    afterJson: JSON.stringify({
      environment: config.environment,
      grossAmount: order.grossAmount,
    }),
    createdAt: nowIso,
  });

  await recordActivityEvent(db, {
    userId: order.userId,
    actorRole: order.buyerRoleCode,
    activityType: 'digital_payment_snap_created',
    category: 'commerce',
    entityType: 'digital_order',
    entityId: order.id,
    metadata: {
      orderNumber: order.orderNumber,
      grossAmount: order.grossAmount,
      environment: config.environment,
    },
  });

  return {
    ok: true,
    snapToken,
    redirectUrl,
    midtransOrderId: order.midtransOrderId,
    clientKey: config.clientKey,
    snapJsUrl: config.snapJsUrl,
    isProduction: config.isProduction,
    message: 'Sesi pembayaran Midtrans Snap siap digunakan.',
  };
}

export async function fetchMidtransTransactionStatus(
  midtransOrderId: string,
  fetchFn: typeof fetch = fetch
): Promise<{
  ok: boolean;
  configured: boolean;
  httpStatus: number;
  data: Record<string, unknown> | null;
  error?: string;
}> {
  const config = getMidtransConfigStatus();
  const authHeader = buildMidtransBasicAuthHeader();
  if (!config.configured || !authHeader) {
    return {
      ok: false,
      configured: false,
      httpStatus: 503,
      data: null,
      error: config.message,
    };
  }

  try {
    const resp = await fetchFn(
      `${config.coreApiBase}/${encodeURIComponent(midtransOrderId)}/status`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: authHeader,
        },
      }
    );
    const data = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    if (!resp.ok || !data) {
      return {
        ok: false,
        configured: true,
        httpStatus: resp.status,
        data,
        error: String(data?.status_message || `Midtrans Status API HTTP ${resp.status}`),
      };
    }
    return {
      ok: true,
      configured: true,
      httpStatus: resp.status,
      data,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      httpStatus: 502,
      data: null,
      error: err instanceof Error ? err.message : 'Midtrans Status API network error.',
    };
  }
}

export function extractMidtransGatewayFee(payload: Record<string, unknown>): number {
  const raw =
    payload.fee_amount ??
    payload.mdr_amount ??
    payload.gateway_fee ??
    0;
  const num = Math.round(Number(raw));
  return Number.isFinite(num) && num > 0 ? num : 0;
}
