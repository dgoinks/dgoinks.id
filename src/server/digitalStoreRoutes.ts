import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  digitalCatalogSyncLogs,
  digitalMarkupSettings,
  digitalOrders,
  digitalOrderStatusHistory,
  digitalPaymentRecords,
  digitalProductCategories,
  digitalProducts,
  digitalRefundRecords,
  digitalTransactionAuditLogs,
  digiflazzTransactions,
  digiflazzWebhookEvents,
  guestTransactionAccess,
  midtransWebhookEvents,
  users,
} from '../db/schema';
import {
  computeDigitalOrderPricing,
  DEFAULT_DIGITAL_MARKUP_IDR,
  DIGITAL_CATEGORY_SLUGS,
  DIGITAL_STORE_CATEGORIES,
  isDigitalProductPubliclyEligible,
  isProductInCutOff,
  resolveDigitalInputSchema,
  validateDigitalCustomerInput,
  type DigitalCategorySlug,
  type DigitalOrderStatus,
  type DigitalProductRecord,
} from '../shared/digitalStore';
import { sanitizeActivityMetadata } from '../shared/communications';
import { buildSafeCsvContent } from '../shared/enterpriseAdmin';
import {
  applyDigiflazzOutcomeToOrder,
  checkDigiflazzTransactionStatus,
  getActiveDefaultDigitalMarkup,
  getDigiflazzConfigStatus,
  getServerOutboundIp,
  normalizeDigiflazzStatus,
  recalculateDigitalCatalogSellingPrices,
  sendDigiflazzTopup,
  syncDigiflazzPriceList,
  verifyDigiflazzWebhookSignature,
} from './digiflazzService';
import { requireEnterprisePermission, resolveUserGrants } from './enterpriseAdminRoutes';
import {
  classifyMidtransTransactionStatus,
  createMidtransTransaction,
  extractMidtransGatewayFee,
  fetchMidtransTransactionStatus,
  getMidtransConfigStatus,
  verifyMidtransWebhookSignature,
} from './midtransService';
import {
  createAndQueueBusinessNotification,
  recordActivityEvent,
  type CommunicationTransports,
} from './notificationEngine';
import {
  getRequestClientKey,
  requireAuth,
  requireSameOriginForCookieMutation,
  resolveSessionUser,
  writeAuditLog,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';

export interface DigitalStoreRouteOptions {
  fetchFn?: typeof fetch;
  notifyTransports?: CommunicationTransports;
  verifyMidtransStatusOnWebhook?: boolean;
}

function hashGuestAccessToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

function generateDigitalOrderIdentifiers(): {
  orderNumber: string;
  midtransOrderId: string;
  digiflazzRefId: string;
} {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const shortUuid = crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
  return {
    orderNumber: `DGD-${datePart}-${rand}`,
    midtransOrderId: `DGOINKS-DIG-${datePart}-${shortUuid}`,
    digiflazzRefId: `DGF-${datePart}-${shortUuid}`,
  };
}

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

function resolveAppBaseUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl) return envUrl.replace(/\/$/, '');
  const host = typeof req.headers.host === 'string' ? req.headers.host : '';
  if (!host) return '';
  const proto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol || 'http';
  return `${proto}://${host}`;
}

function formatPublicOrderResponse(
  order: typeof digitalOrders.$inferSelect,
  payment?: typeof digitalPaymentRecords.$inferSelect | null,
  digiflazzTx?: typeof digiflazzTransactions.$inferSelect | null
) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    midtransOrderId: order.midtransOrderId,
    digiflazzRefId: order.digiflazzRefId,
    isGuest: Boolean(order.isGuest),
    buyerRoleCode: order.buyerRoleCode,
    categorySlug: order.categorySlug,
    buyerSkuCode: order.buyerSkuCode,
    productName: order.productName,
    brand: order.brand,
    customerNoMasked: order.customerNoMasked,
    quantity: order.quantity,
    unitBasePrice: order.unitBasePrice,
    unitMarkupAmount: order.unitMarkupAmount,
    unitSellingPrice: order.unitSellingPrice,
    totalMarkupAmount: order.totalMarkupAmount,
    grossAmount: order.grossAmount,
    currency: order.currency,
    status: order.status,
    paymentStatus: order.paymentStatus,
    fulfillmentStatus: order.fulfillmentStatus,
    serialNumber: order.status === 'SUCCESS' ? order.serialNumber : null,
    failureReason: order.failureReason,
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    payment: payment
      ? {
          paymentType: payment.paymentType,
          transactionStatus: payment.transactionStatus,
          settlementTime: payment.settlementTime,
          expiryTime: payment.expiryTime,
          snapToken: order.paymentStatus === 'UNPAID' || order.paymentStatus === 'PENDING' ? payment.snapToken : null,
          snapRedirectUrl:
            order.paymentStatus === 'UNPAID' || order.paymentStatus === 'PENDING'
              ? payment.snapRedirectUrl
              : null,
          isProduction: Boolean(payment.isProduction),
          verifiedByWebhook: Boolean(payment.verifiedByWebhook),
        }
      : null,
    provider: digiflazzTx
      ? {
          providerStatus: digiflazzTx.providerStatus,
          rc: digiflazzTx.rc,
          message: digiflazzTx.message,
          serialNumber: order.status === 'SUCCESS' ? digiflazzTx.serialNumber : null,
          lastStatusCheckAt: digiflazzTx.lastStatusCheckAt,
        }
      : null,
  };
}

async function applyVerifiedOrUpdatedMidtransState(
  db: DbInstance,
  params: {
    order: typeof digitalOrders.$inferSelect;
    transactionStatus: string;
    fraudStatus: string | null;
    statusCode: string | null;
    transactionId: string | null;
    paymentType: string | null;
    settlementTime: string | null;
    gatewayFee: number;
    verifiedByWebhook: boolean;
    verifiedByStatusApi: boolean;
    rawSummary: Record<string, unknown>;
    options?: DigitalStoreRouteOptions;
  }
) {
  const { order, options } = params;
  const classified = classifyMidtransTransactionStatus({
    transactionStatus: params.transactionStatus,
    fraudStatus: params.fraudStatus,
  });
  const nowIso = new Date().toISOString();

  // Never downgrade already verified / delivered orders
  if (
    (order.paymentStatus === 'VERIFIED' || order.status === 'SUCCESS') &&
    classified !== 'REFUNDED' &&
    classified !== 'VERIFIED'
  ) {
    return { classified, skippedDowngrade: true };
  }

  const existingPayRows = await db
    .select()
    .from(digitalPaymentRecords)
    .where(eq(digitalPaymentRecords.digitalOrderId, order.id))
    .limit(1);

  if (existingPayRows[0]) {
    await db
      .update(digitalPaymentRecords)
      .set({
        midtransTransactionId: params.transactionId ?? existingPayRows[0].midtransTransactionId,
        paymentType: params.paymentType ?? existingPayRows[0].paymentType,
        transactionStatus: params.transactionStatus,
        fraudStatus: params.fraudStatus,
        statusCode: params.statusCode,
        settlementTime: params.settlementTime ?? existingPayRows[0].settlementTime,
        gatewayFeeAmount: params.gatewayFee || existingPayRows[0].gatewayFeeAmount,
        verifiedByWebhook: params.verifiedByWebhook || existingPayRows[0].verifiedByWebhook,
        verifiedByStatusApi: params.verifiedByStatusApi || existingPayRows[0].verifiedByStatusApi,
        rawResponseJson: JSON.stringify(sanitizeActivityMetadata(params.rawSummary)),
        updatedAt: nowIso,
      })
      .where(eq(digitalPaymentRecords.id, existingPayRows[0].id));
  } else {
    await db.insert(digitalPaymentRecords).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      midtransOrderId: order.midtransOrderId,
      midtransTransactionId: params.transactionId,
      isProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
      grossAmount: order.grossAmount,
      gatewayFeeAmount: params.gatewayFee,
      paymentType: params.paymentType,
      transactionStatus: params.transactionStatus,
      fraudStatus: params.fraudStatus,
      statusCode: params.statusCode,
      settlementTime: params.settlementTime,
      verifiedByWebhook: params.verifiedByWebhook,
      verifiedByStatusApi: params.verifiedByStatusApi,
      rawResponseJson: JSON.stringify(sanitizeActivityMetadata(params.rawSummary)),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const effectiveGatewayFee = params.gatewayFee || order.paymentGatewayFee || 0;
  const netMarginAmount = order.totalMarkupAmount - effectiveGatewayFee;

  if (classified === 'VERIFIED') {
    const wasAlreadyVerified = order.paymentStatus === 'VERIFIED';
    if (!wasAlreadyVerified) {
      await db
        .update(digitalOrders)
        .set({
          status: 'PAYMENT_VERIFIED',
          paymentStatus: 'VERIFIED',
          paymentGatewayFee: effectiveGatewayFee,
          netMarginAmount,
          updatedAt: nowIso,
        })
        .where(eq(digitalOrders.id, order.id));

      await db.insert(digitalOrderStatusHistory).values({
        id: crypto.randomUUID(),
        digitalOrderId: order.id,
        fromStatus: order.status,
        toStatus: 'PAYMENT_VERIFIED',
        actorType: params.verifiedByWebhook ? 'midtrans_webhook' : 'midtrans_status_api',
        notes: `Pembayaran Midtrans terverifikasi (${params.transactionStatus}${params.paymentType ? ` via ${params.paymentType}` : ''}).`,
        createdAt: nowIso,
      });

      await db.insert(digitalTransactionAuditLogs).values({
        id: crypto.randomUUID(),
        digitalOrderId: order.id,
        entityType: 'digital_payment',
        entityId: order.midtransOrderId,
        action: 'midtrans_payment_verified',
        afterJson: JSON.stringify({
          transactionStatus: params.transactionStatus,
          paymentType: params.paymentType,
          gatewayFee: effectiveGatewayFee,
          netMarginAmount,
        }),
        createdAt: nowIso,
      });

      if (order.userId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: order.userId,
          category: 'payment',
          notificationType: 'digital_payment_verified',
          title: `Pembayaran Digital ${order.orderNumber} Terverifikasi`,
          message: `Pembayaran sebesar Rp${order.grossAmount.toLocaleString('id-ID')} untuk ${order.productName} telah terverifikasi. Pesanan sedang diteruskan ke provider.`,
          relatedEntityType: 'digital_order',
          relatedRecordId: order.id,
          priority: 'normal',
          idempotencyKey: `digital_payment_verified:${order.id}`,
          transports: options?.notifyTransports,
        });
      }
    }

    const topupResult = await sendDigiflazzTopup(db, order.id, {
      fetchFn: options?.fetchFn,
      notifyTransports: options?.notifyTransports,
    });

    return { classified, topupResult };
  }

  if (classified === 'PENDING') {
    if (order.paymentStatus !== 'PENDING') {
      await db
        .update(digitalOrders)
        .set({
          status: order.status === 'CREATED' || order.status === 'WAITING_PAYMENT' ? 'PAYMENT_PENDING' : order.status,
          paymentStatus: 'PENDING',
          updatedAt: nowIso,
        })
        .where(eq(digitalOrders.id, order.id));
    }
    return { classified };
  }

  if (classified === 'EXPIRED' && order.paymentStatus !== 'VERIFIED') {
    await db
      .update(digitalOrders)
      .set({
        status: 'EXPIRED',
        paymentStatus: 'EXPIRED',
        updatedAt: nowIso,
      })
      .where(eq(digitalOrders.id, order.id));

    await db.insert(digitalOrderStatusHistory).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      fromStatus: order.status,
      toStatus: 'EXPIRED',
      actorType: 'midtrans_webhook',
      notes: 'Sesi pembayaran Midtrans kedaluwarsa.',
      createdAt: nowIso,
    });
    return { classified };
  }

  if (classified === 'FAILED' && order.paymentStatus !== 'VERIFIED') {
    await db
      .update(digitalOrders)
      .set({
        status: 'FAILED',
        paymentStatus: 'FAILED',
        failureReason: `Pembayaran Midtrans ${params.transactionStatus}.`,
        updatedAt: nowIso,
      })
      .where(eq(digitalOrders.id, order.id));

    await db.insert(digitalOrderStatusHistory).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      fromStatus: order.status,
      toStatus: 'FAILED',
      actorType: 'midtrans_webhook',
      notes: `Pembayaran Midtrans gagal/dibatalkan (${params.transactionStatus}).`,
      createdAt: nowIso,
    });
    return { classified };
  }

  return { classified };
}

export function registerDigitalStoreRoutes(
  app: Express,
  options?: DigitalStoreRouteOptions
) {
  // 1. Public Store Configuration & Honest Gateway Status
  app.get('/api/digital-store/config', async (_req: Request, res: Response) => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    const midtrans = getMidtransConfigStatus();
    const digiflazz = getDigiflazzConfigStatus();

    if (!turso.configured || !db) {
      return res.json({
        ok: true,
        configured: false,
        categories: DIGITAL_STORE_CATEGORIES,
        defaultMarkupAmount: DEFAULT_DIGITAL_MARKUP_IDR,
        midtrans: {
          configured: midtrans.configured,
          environment: midtrans.environment,
          status: midtrans.status,
          isProduction: midtrans.isProduction,
          clientKey: midtrans.clientKey,
          snapJsUrl: midtrans.snapJsUrl,
          message: midtrans.message,
        },
        digiflazz: {
          configured: digiflazz.configured,
          status: digiflazz.status,
          testingMode: digiflazz.testingMode,
          message: digiflazz.message,
        },
        lastSyncedAt: null,
      });
    }

    try {
      const [catRows, defaultMarkup, latestSyncRows] = await Promise.all([
        db
          .select()
          .from(digitalProductCategories)
          .where(eq(digitalProductCategories.isActive, true)),
        getActiveDefaultDigitalMarkup(db),
        db
          .select({ completedAt: digitalCatalogSyncLogs.completedAt })
          .from(digitalCatalogSyncLogs)
          .where(eq(digitalCatalogSyncLogs.status, 'SUCCESS'))
          .orderBy(desc(digitalCatalogSyncLogs.completedAt))
          .limit(1),
      ]);

      const mergedCategories =
        catRows.length > 0
          ? DIGITAL_STORE_CATEGORIES.map((def) => {
              const dbCat = catRows.find((c) => c.slug === def.slug);
              return dbCat
                ? {
                    ...def,
                    name: dbCat.name,
                    description: dbCat.description ?? def.description,
                    sortOrder: dbCat.sortOrder,
                  }
                : def;
            }).sort((a, b) => a.sortOrder - b.sortOrder)
          : DIGITAL_STORE_CATEGORIES;

      return res.json({
        ok: true,
        configured: true,
        categories: mergedCategories,
        defaultMarkupAmount: defaultMarkup,
        midtrans: {
          configured: midtrans.configured,
          environment: midtrans.environment,
          status: midtrans.status,
          isProduction: midtrans.isProduction,
          clientKey: midtrans.clientKey,
          snapJsUrl: midtrans.snapJsUrl,
          message: midtrans.message,
        },
        digiflazz: {
          configured: digiflazz.configured,
          status: digiflazz.status,
          testingMode: digiflazz.testingMode,
          message: digiflazz.message,
        },
        lastSyncedAt: latestSyncRows[0]?.completedAt ?? null,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat konfigurasi Digital Store.',
      });
    }
  });

  // 2. Public Digital Catalog (Reads Turso ONLY; filters disabled, out-of-stock & cut-off SKUs)
  app.get('/api/digital-store/catalog', async (req: Request, res: Response) => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    if (!turso.configured || !db) {
      return res.json({
        ok: true,
        configured: false,
        items: [],
        brands: [],
        defaultMarkupAmount: DEFAULT_DIGITAL_MARKUP_IDR,
      });
    }

    const category =
      typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'all';
    const brandFilter =
      typeof req.query.brand === 'string' ? req.query.brand.trim().toUpperCase() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    try {
      const [rows, defaultMarkup] = await Promise.all([
        db
          .select()
          .from(digitalProducts)
          .where(
            and(
              eq(digitalProducts.isAdminEnabled, true),
              eq(digitalProducts.buyerProductStatus, true),
              eq(digitalProducts.sellerProductStatus, true)
            )
          ),
        getActiveDefaultDigitalMarkup(db),
      ]);

      const now = new Date();
      const eligibleRows: DigitalProductRecord[] = rows
        .map((r) => ({
          id: r.id,
          categorySlug: r.categorySlug as DigitalCategorySlug,
          buyerSkuCode: r.buyerSkuCode,
          productName: r.productName,
          brand: r.brand,
          typeName: r.typeName,
          sellerName: r.sellerName,
          basePrice: r.basePrice,
          markupAmount: defaultMarkup,
          sellingPrice: r.basePrice + defaultMarkup,
          buyerProductStatus: Boolean(r.buyerProductStatus),
          sellerProductStatus: Boolean(r.sellerProductStatus),
          isAdminEnabled: Boolean(r.isAdminEnabled),
          unlimitedStock: Boolean(r.unlimitedStock),
          stock: r.stock,
          multi: Boolean(r.multi),
          startCutOff: r.startCutOff,
          endCutOff: r.endCutOff,
          description: r.description,
          requiresZoneId: Boolean(r.requiresZoneId),
          inputSchemaJson: r.inputSchemaJson,
          lastSyncedAt: r.lastSyncedAt,
        }))
        .filter((p) => isDigitalProductPubliclyEligible(p, now));

      const filtered = eligibleRows
        .filter((p) => {
          if (category !== 'all' && p.categorySlug !== category) return false;
          if (brandFilter && p.brand.toUpperCase() !== brandFilter) return false;
          if (search) {
            const haystack =
              `${p.productName} ${p.brand} ${p.buyerSkuCode} ${p.description ?? ''}`.toLowerCase();
            if (!haystack.includes(search)) return false;
          }
          return true;
        })
        .sort((a, b) => a.sellingPrice - b.sellingPrice || a.productName.localeCompare(b.productName));

      const brandSet = new Set<string>();
      for (const item of eligibleRows) {
        if (category === 'all' || item.categorySlug === category) {
          brandSet.add(item.brand);
        }
      }

      return res.json({
        ok: true,
        configured: true,
        defaultMarkupAmount: defaultMarkup,
        brands: Array.from(brandSet).sort(),
        items: filtered.map((p) => ({
          id: p.id,
          categorySlug: p.categorySlug,
          buyerSkuCode: p.buyerSkuCode,
          productName: p.productName,
          brand: p.brand,
          typeName: p.typeName,
          basePrice: p.basePrice,
          markupAmount: p.markupAmount,
          sellingPrice: p.sellingPrice,
          unlimitedStock: p.unlimitedStock,
          stock: p.stock,
          multi: p.multi,
          description: p.description,
          requiresZoneId: p.requiresZoneId,
          inputSchema: resolveDigitalInputSchema(
            p.categorySlug,
            p.brand,
            p.requiresZoneId,
            p.description
          ),
          lastSyncedAt: p.lastSyncedAt,
        })),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat katalog produk digital.',
      });
    }
  });

  // 3. Create Digital Store Order + Initiate Midtrans Snap Transaction
  app.post('/api/digital-store/orders', async (req: Request, res: Response) => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    if (!turso.configured || !db) {
      return res.status(503).json({ ok: false, message: turso.message });
    }

    try {
      const sessionUser = await resolveSessionUser(req).catch(() => null);
      const buyerSkuCode = String(req.body?.buyerSkuCode ?? '').trim();
      const quantity = req.body?.quantity !== undefined ? Number(req.body.quantity) : 1;
      const expectedUnitPrice =
        req.body?.expectedUnitPrice !== undefined ? Number(req.body.expectedUnitPrice) : null;
      const guestEmail =
        typeof req.body?.guestEmail === 'string' && req.body.guestEmail.trim()
          ? req.body.guestEmail.trim().toLowerCase()
          : null;
      const guestPhone =
        typeof req.body?.guestPhone === 'string' && req.body.guestPhone.trim()
          ? req.body.guestPhone.trim()
          : null;
      const rawIdempotencyKey =
        (typeof req.headers['x-idempotency-key'] === 'string' && req.headers['x-idempotency-key'].trim()) ||
        (typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()) ||
        null;

      if (!buyerSkuCode) {
        return res.status(400).json({
          ok: false,
          message: 'Kode produk digital (buyerSkuCode) wajib dipilih.',
        });
      }

      // Idempotency return for concurrent/double-click checkout submission
      if (rawIdempotencyKey) {
        const existingRows = await db
          .select()
          .from(digitalOrders)
          .where(eq(digitalOrders.idempotencyKey, rawIdempotencyKey))
          .limit(1);

        if (existingRows[0]) {
          const existing = existingRows[0];
          const [payRows, snapRes] = await Promise.all([
            db
              .select()
              .from(digitalPaymentRecords)
              .where(eq(digitalPaymentRecords.digitalOrderId, existing.id))
              .limit(1),
            createMidtransTransaction(db, existing.id, {
              fetchFn: options?.fetchFn,
              appBaseUrl: resolveAppBaseUrl(req),
            }),
          ]);
          return res.status(200).json({
            ok: true,
            idempotent: true,
            order: formatPublicOrderResponse(existing, payRows[0] ?? null),
            payment: snapRes,
          });
        }
      }

      const prodRows = await db
        .select()
        .from(digitalProducts)
        .where(eq(digitalProducts.buyerSkuCode, buyerSkuCode))
        .limit(1);

      if (prodRows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: 'Produk digital tidak ditemukan dalam katalog aktif.',
        });
      }
      const prod = prodRows[0];
      const activeMarkup = await getActiveDefaultDigitalMarkup(db);
      const currentSellingPrice = prod.basePrice + activeMarkup;

      const productView: DigitalProductRecord = {
        id: prod.id,
        categorySlug: prod.categorySlug as DigitalCategorySlug,
        buyerSkuCode: prod.buyerSkuCode,
        productName: prod.productName,
        brand: prod.brand,
        typeName: prod.typeName,
        sellerName: prod.sellerName,
        basePrice: prod.basePrice,
        markupAmount: activeMarkup,
        sellingPrice: currentSellingPrice,
        buyerProductStatus: Boolean(prod.buyerProductStatus),
        sellerProductStatus: Boolean(prod.sellerProductStatus),
        isAdminEnabled: Boolean(prod.isAdminEnabled),
        unlimitedStock: Boolean(prod.unlimitedStock),
        stock: prod.stock,
        multi: Boolean(prod.multi),
        startCutOff: prod.startCutOff,
        endCutOff: prod.endCutOff,
        description: prod.description,
        requiresZoneId: Boolean(prod.requiresZoneId),
        inputSchemaJson: prod.inputSchemaJson,
        lastSyncedAt: prod.lastSyncedAt,
      };

      if (!isDigitalProductPubliclyEligible(productView)) {
        const inCutoff = isProductInCutOff(productView);
        return res.status(409).json({
          ok: false,
          message: inCutoff
            ? `Produk ${prod.productName} sedang berada dalam jam cut-off provider (${prod.startCutOff}–${prod.endCutOff} WIB).`
            : `Produk ${prod.productName} sedang tidak tersedia atau dinonaktifkan.`,
        });
      }

      if (expectedUnitPrice !== null && Number.isFinite(expectedUnitPrice)) {
        if (Math.round(expectedUnitPrice) !== currentSellingPrice) {
          return res.status(409).json({
            ok: false,
            priceChanged: true,
            latestUnitPrice: currentSellingPrice,
            message: `Harga produk telah diperbarui menjadi Rp${currentSellingPrice.toLocaleString('id-ID')}. Silakan konfirmasi harga terbaru.`,
          });
        }
      }

      // Server-side identical pricing for ALL buyer types (no partner discount/commission)
      let pricing;
      try {
        pricing = computeDigitalOrderPricing({
          unitBasePrice: prod.basePrice,
          unitMarkupAmount: activeMarkup,
          quantity,
        });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Jumlah pembelian tidak valid.',
        });
      }

      const inputPayload = {
        phone: req.body?.input?.phone ?? req.body?.phone,
        plnCustomerId: req.body?.input?.plnCustomerId ?? req.body?.plnCustomerId,
        gameUserId: req.body?.input?.gameUserId ?? req.body?.gameUserId,
        gameZoneId: req.body?.input?.gameZoneId ?? req.body?.gameZoneId,
      };
      const validation = validateDigitalCustomerInput({
        categorySlug: productView.categorySlug,
        brand: prod.brand,
        requiresZoneId: Boolean(prod.requiresZoneId),
        description: prod.description,
        input: inputPayload,
      });

      if (!validation.valid) {
        return res.status(400).json({
          ok: false,
          message: Object.values(validation.errors)[0] || 'Data tujuan transaksi tidak valid.',
          errors: validation.errors,
        });
      }

      const nowIso = new Date().toISOString();
      const orderId = crypto.randomUUID();
      const { orderNumber, midtransOrderId, digiflazzRefId } = generateDigitalOrderIdentifiers();
      const isGuest = !sessionUser;
      const rawGuestAccessToken = isGuest ? crypto.randomBytes(24).toString('hex') : null;
      const guestTokenExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const orderExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      await db.insert(digitalOrders).values({
        id: orderId,
        orderNumber,
        idempotencyKey: rawIdempotencyKey,
        userId: sessionUser?.id ?? null,
        buyerRoleCode: sessionUser?.roleCode ?? 'guest_customer',
        isGuest,
        guestEmail,
        guestPhone,
        categorySlug: productView.categorySlug,
        digitalProductId: prod.id,
        buyerSkuCode: prod.buyerSkuCode,
        productName: prod.productName,
        brand: prod.brand,
        customerNo: validation.normalizedCustomerNo,
        customerNoMasked: validation.maskedCustomerNo,
        customerInputJson: JSON.stringify(
          sanitizeActivityMetadata({
            categorySlug: productView.categorySlug,
            detectedOperator: validation.detectedOperator,
          })
        ),
        quantity: pricing.quantity,
        unitBasePrice: pricing.unitBasePrice,
        unitMarkupAmount: pricing.unitMarkupAmount,
        unitSellingPrice: pricing.unitSellingPrice,
        totalBaseCost: pricing.totalBaseCost,
        totalMarkupAmount: pricing.totalMarkupAmount,
        grossAmount: pricing.grossAmount,
        paymentGatewayFee: 0,
        netMarginAmount: pricing.totalMarkupAmount,
        currency: 'IDR',
        status: 'CREATED',
        paymentStatus: 'UNPAID',
        fulfillmentStatus: 'PENDING',
        midtransOrderId,
        digiflazzRefId,
        expiresAt: orderExpiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      await db.insert(digitalOrderStatusHistory).values({
        id: crypto.randomUUID(),
        digitalOrderId: orderId,
        fromStatus: null,
        toStatus: 'CREATED',
        actorType: isGuest ? 'guest' : 'user',
        actorId: sessionUser?.id ?? null,
        notes: `Pesanan digital dibuat untuk ${prod.productName} (${validation.maskedCustomerNo}).`,
        createdAt: nowIso,
      });

      if (rawGuestAccessToken) {
        await db.insert(guestTransactionAccess).values({
          id: crypto.randomUUID(),
          digitalOrderId: orderId,
          orderNumber,
          tokenHash: hashGuestAccessToken(rawGuestAccessToken),
          expiresAt: guestTokenExpiresAt,
          createdAt: nowIso,
        });
      }

      await db.insert(digitalTransactionAuditLogs).values({
        id: crypto.randomUUID(),
        digitalOrderId: orderId,
        entityType: 'digital_order',
        entityId: orderNumber,
        action: 'digital_order_created',
        actorUserId: sessionUser?.id ?? null,
        actorRole: sessionUser?.roleCode ?? 'guest_customer',
        afterJson: JSON.stringify({
          buyerSkuCode: prod.buyerSkuCode,
          quantity: pricing.quantity,
          grossAmount: pricing.grossAmount,
          unitMarkupAmount: pricing.unitMarkupAmount,
        }),
        ipAddress: getRequestClientKey(req),
        createdAt: nowIso,
      });

      const snapRes = await createMidtransTransaction(db, orderId, {
        fetchFn: options?.fetchFn,
        appBaseUrl: resolveAppBaseUrl(req),
      });

      const [freshOrderRows, payRows] = await Promise.all([
        db.select().from(digitalOrders).where(eq(digitalOrders.id, orderId)).limit(1),
        db
          .select()
          .from(digitalPaymentRecords)
          .where(eq(digitalPaymentRecords.digitalOrderId, orderId))
          .limit(1),
      ]);

      return res.status(201).json({
        ok: true,
        order: formatPublicOrderResponse(freshOrderRows[0], payRows[0] ?? null),
        payment: snapRes,
        ...(rawGuestAccessToken
          ? {
              guestAccessToken: rawGuestAccessToken,
              guestTokenNotice:
                'Simpan kode akses ini bersama Nomor Pesanan untuk melacak atau mengklaim transaksi tamu Anda.',
            }
          : {}),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal membuat pesanan digital.',
      });
    }
  });

  // 4. Guest Transaction Lookup (strictly requires BOTH orderNumber AND secret accessToken)
  app.get('/api/digital-store/orders/guest-lookup', async (req: Request, res: Response) => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    if (!turso.configured || !db) {
      return res.status(503).json({ ok: false, message: turso.message });
    }

    const orderNumber =
      typeof req.query.orderNumber === 'string' ? req.query.orderNumber.trim() : '';
    const accessToken =
      (typeof req.query.accessToken === 'string' && req.query.accessToken.trim()) ||
      (typeof req.headers['x-guest-token'] === 'string' && req.headers['x-guest-token'].trim()) ||
      '';

    if (!orderNumber || !accessToken) {
      return res.status(400).json({
        ok: false,
        message:
          'Pencarian transaksi tamu memerlukan Nomor Pesanan dan Kode Akses Rahasia secara bersamaan.',
      });
    }

    try {
      const tokenHash = hashGuestAccessToken(accessToken);
      const accessRows = await db
        .select()
        .from(guestTransactionAccess)
        .where(
          and(
            eq(guestTransactionAccess.orderNumber, orderNumber),
            eq(guestTransactionAccess.tokenHash, tokenHash)
          )
        )
        .limit(1);

      if (accessRows.length === 0) {
        return res.status(403).json({
          ok: false,
          message: 'Nomor Pesanan atau Kode Akses Transaksi tidak cocok.',
        });
      }

      const access = accessRows[0];
      if (access.expiresAt <= new Date().toISOString()) {
        return res.status(403).json({
          ok: false,
          message: 'Masa berlaku kode akses tamu telah berakhir.',
        });
      }

      const [orderRows, payRows, digiRows, histRows] = await Promise.all([
        db.select().from(digitalOrders).where(eq(digitalOrders.id, access.digitalOrderId)).limit(1),
        db
          .select()
          .from(digitalPaymentRecords)
          .where(eq(digitalPaymentRecords.digitalOrderId, access.digitalOrderId))
          .limit(1),
        db
          .select()
          .from(digiflazzTransactions)
          .where(eq(digiflazzTransactions.digitalOrderId, access.digitalOrderId))
          .limit(1),
        db
          .select({
            id: digitalOrderStatusHistory.id,
            fromStatus: digitalOrderStatusHistory.fromStatus,
            toStatus: digitalOrderStatusHistory.toStatus,
            notes: digitalOrderStatusHistory.notes,
            createdAt: digitalOrderStatusHistory.createdAt,
          })
          .from(digitalOrderStatusHistory)
          .where(eq(digitalOrderStatusHistory.digitalOrderId, access.digitalOrderId))
          .orderBy(desc(digitalOrderStatusHistory.createdAt)),
      ]);

      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Pesanan digital tidak ditemukan.' });
      }

      return res.json({
        ok: true,
        order: formatPublicOrderResponse(orderRows[0], payRows[0] ?? null, digiRows[0] ?? null),
        history: histRows,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal melacak transaksi tamu.',
      });
    }
  });

  // 5. Claim Guest Transaction into Logged-In Account
  app.post(
    '/api/digital-store/orders/claim',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb();
      if (!db || !req.authUser) {
        return res.status(503).json({ ok: false, message: 'Database tidak tersedia.' });
      }

      const orderNumber = String(req.body?.orderNumber ?? '').trim();
      const accessToken = String(req.body?.accessToken ?? '').trim();
      if (!orderNumber || !accessToken) {
        return res.status(400).json({
          ok: false,
          message: 'Nomor Pesanan dan Kode Akses Transaksi wajib diisi untuk klaim pesanan.',
        });
      }

      try {
        const tokenHash = hashGuestAccessToken(accessToken);
        const accessRows = await db
          .select()
          .from(guestTransactionAccess)
          .where(
            and(
              eq(guestTransactionAccess.orderNumber, orderNumber),
              eq(guestTransactionAccess.tokenHash, tokenHash)
            )
          )
          .limit(1);

        if (accessRows.length === 0) {
          return res.status(403).json({
            ok: false,
            message: 'Nomor Pesanan atau Kode Akses Transaksi tamu tidak valid.',
          });
        }

        const access = accessRows[0];
        if (access.claimedUserId && access.claimedUserId !== req.authUser.id) {
          return res.status(409).json({
            ok: false,
            message: 'Pesanan digital ini sudah diklaim oleh akun lain.',
          });
        }

        const nowIso = new Date().toISOString();
        await db
          .update(digitalOrders)
          .set({
            userId: req.authUser.id,
            isGuest: false,
            claimedByUserId: req.authUser.id,
            claimedAt: nowIso,
            updatedAt: nowIso,
          })
          .where(eq(digitalOrders.id, access.digitalOrderId));

        await db
          .update(guestTransactionAccess)
          .set({
            claimedUserId: req.authUser.id,
            claimedAt: nowIso,
          })
          .where(eq(guestTransactionAccess.id, access.id));

        await db.insert(digitalTransactionAuditLogs).values({
          id: crypto.randomUUID(),
          digitalOrderId: access.digitalOrderId,
          entityType: 'digital_order',
          entityId: orderNumber,
          action: 'guest_order_claimed',
          actorUserId: req.authUser.id,
          actorRole: req.authUser.roleCode,
          notes: `Pesanan tamu ${orderNumber} diklaim ke akun ${req.authUser.memberId}.`,
          createdAt: nowIso,
        });

        return res.json({
          ok: true,
          message: `Transaksi ${orderNumber} berhasil dihubungkan ke akun Anda.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengklaim transaksi digital.',
        });
      }
    }
  );

  // 6. Authenticated User Digital Transaction History (strictly scoped to own userId)
  app.get('/api/digital-store/history', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    if (!db || !req.authUser) {
      return res.status(503).json({ ok: false, message: 'Database tidak tersedia.' });
    }

    const category =
      typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'all';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : 'all';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate.trim() : '';
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate.trim() : '';
    const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);

    try {
      const conditions = [eq(digitalOrders.userId, req.authUser.id)];
      if (category !== 'all' && DIGITAL_CATEGORY_SLUGS.includes(category as DigitalCategorySlug)) {
        conditions.push(eq(digitalOrders.categorySlug, category));
      }
      if (status !== 'all') {
        conditions.push(eq(digitalOrders.status, status));
      }
      if (fromDate) {
        conditions.push(gte(digitalOrders.createdAt, fromDate));
      }
      if (toDate) {
        conditions.push(lte(digitalOrders.createdAt, `${toDate}T23:59:59.999Z`));
      }

      const rows = await db
        .select()
        .from(digitalOrders)
        .where(and(...conditions))
        .orderBy(desc(digitalOrders.createdAt));

      const filtered = search
        ? rows.filter((r) =>
            `${r.orderNumber} ${r.productName} ${r.brand} ${r.customerNoMasked}`
              .toLowerCase()
              .includes(search)
          )
        : rows;

      const paged = filtered.slice(offset, offset + pageSize);
      const orderIds = paged.map((o) => o.id);

      const [payRows, digiRows] =
        orderIds.length > 0
          ? await Promise.all([
              db
                .select()
                .from(digitalPaymentRecords)
                .where(inArray(digitalPaymentRecords.digitalOrderId, orderIds)),
              db
                .select()
                .from(digiflazzTransactions)
                .where(inArray(digiflazzTransactions.digitalOrderId, orderIds)),
            ])
          : [[], []];

      const payMap = new Map(payRows.map((p) => [p.digitalOrderId, p]));
      const digiMap = new Map(digiRows.map((d) => [d.digitalOrderId, d]));

      return res.json({
        ok: true,
        total: filtered.length,
        page,
        pageSize,
        items: paged.map((o) =>
          formatPublicOrderResponse(o, payMap.get(o.id) ?? null, digiMap.get(o.id) ?? null)
        ),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi digital.',
      });
    }
  });

  // 7. Single Digital Order Detail (Authorized Owner, Enterprise Staff, or Valid Guest Token)
  app.get('/api/digital-store/orders/:orderIdentifier', async (req: Request, res: Response) => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    if (!turso.configured || !db) {
      return res.status(503).json({ ok: false, message: turso.message });
    }

    const identifier = String(req.params.orderIdentifier ?? '').trim();
    if (!identifier) {
      return res.status(400).json({ ok: false, message: 'ID pesanan tidak valid.' });
    }

    try {
      const orderRows = await db
        .select()
        .from(digitalOrders)
        .where(
          or(
            eq(digitalOrders.orderNumber, identifier),
            eq(digitalOrders.midtransOrderId, identifier),
            eq(digitalOrders.id, identifier)
          )
        )
        .limit(1);

      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Pesanan digital tidak ditemukan.' });
      }
      let order = orderRows[0];

      const sessionUser = await resolveSessionUser(req).catch(() => null);
      const guestToken =
        (typeof req.headers['x-guest-token'] === 'string' && req.headers['x-guest-token'].trim()) ||
        (typeof req.query.accessToken === 'string' && req.query.accessToken.trim()) ||
        '';

      let authorized = false;
      if (sessionUser) {
        if (order.userId && order.userId === sessionUser.id) {
          authorized = true;
        } else {
          const { isSuperAdmin, grants } = await resolveUserGrants(db, sessionUser);
          if (
            isSuperAdmin ||
            grants.some((g) => g.moduleKey === 'digital_store' && g.actionKey === 'view')
          ) {
            authorized = true;
          }
        }
      }

      if (!authorized && guestToken) {
        const accessRows = await db
          .select()
          .from(guestTransactionAccess)
          .where(
            and(
              eq(guestTransactionAccess.digitalOrderId, order.id),
              eq(guestTransactionAccess.tokenHash, hashGuestAccessToken(guestToken))
            )
          )
          .limit(1);
        if (accessRows[0] && accessRows[0].expiresAt > new Date().toISOString()) {
          authorized = true;
        }
      }

      if (!authorized) {
        return res.status(403).json({
          ok: false,
          message:
            'Akses ditolak. Masuk ke akun pemilik transaksi atau masukkan Kode Akses Tamu untuk melihat detail pesanan.',
        });
      }

      // Optional server-to-server Midtrans Status verification (never trusts redirect query params)
      if (
        req.query.refreshMidtrans === '1' &&
        (order.paymentStatus === 'UNPAID' || order.paymentStatus === 'PENDING')
      ) {
        const statusRes = await fetchMidtransTransactionStatus(
          order.midtransOrderId,
          options?.fetchFn
        );
        if (statusRes.ok && statusRes.data) {
          const grossMatched =
            Math.round(Number(statusRes.data.gross_amount ?? 0)) === order.grossAmount;
          if (grossMatched) {
            await applyVerifiedOrUpdatedMidtransState(db, {
              order,
              transactionStatus: String(statusRes.data.transaction_status ?? 'pending'),
              fraudStatus:
                statusRes.data.fraud_status !== undefined
                  ? String(statusRes.data.fraud_status)
                  : null,
              statusCode:
                statusRes.data.status_code !== undefined
                  ? String(statusRes.data.status_code)
                  : null,
              transactionId:
                statusRes.data.transaction_id !== undefined
                  ? String(statusRes.data.transaction_id)
                  : null,
              paymentType:
                statusRes.data.payment_type !== undefined
                  ? String(statusRes.data.payment_type)
                  : null,
              settlementTime:
                statusRes.data.settlement_time !== undefined
                  ? String(statusRes.data.settlement_time)
                  : null,
              gatewayFee: extractMidtransGatewayFee(statusRes.data),
              verifiedByWebhook: false,
              verifiedByStatusApi: true,
              rawSummary: statusRes.data,
              options,
            });
            const reloaded = await db
              .select()
              .from(digitalOrders)
              .where(eq(digitalOrders.id, order.id))
              .limit(1);
            if (reloaded[0]) order = reloaded[0];
          }
        }
      }

      const [payRows, digiRows, histRows] = await Promise.all([
        db
          .select()
          .from(digitalPaymentRecords)
          .where(eq(digitalPaymentRecords.digitalOrderId, order.id))
          .limit(1),
        db
          .select()
          .from(digiflazzTransactions)
          .where(eq(digiflazzTransactions.digitalOrderId, order.id))
          .limit(1),
        db
          .select({
            id: digitalOrderStatusHistory.id,
            fromStatus: digitalOrderStatusHistory.fromStatus,
            toStatus: digitalOrderStatusHistory.toStatus,
            notes: digitalOrderStatusHistory.notes,
            createdAt: digitalOrderStatusHistory.createdAt,
          })
          .from(digitalOrderStatusHistory)
          .where(eq(digitalOrderStatusHistory.digitalOrderId, order.id))
          .orderBy(desc(digitalOrderStatusHistory.createdAt)),
      ]);

      return res.json({
        ok: true,
        order: formatPublicOrderResponse(order, payRows[0] ?? null, digiRows[0] ?? null),
        history: histRows,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat status pesanan digital.',
      });
    }
  });

  // 8. Midtrans Verified Payment Webhook (Server-to-Server, SHA-512, Idempotent)
  app.post('/api/webhooks/midtrans', async (req: Request, res: Response) => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    if (!turso.configured || !db) {
      return res.status(503).json({ ok: false, message: turso.message });
    }

    const payload = (req.body ?? {}) as Record<string, unknown>;
    const midtransOrderId = String(payload.order_id ?? '').trim();
    const transactionStatus = String(payload.transaction_status ?? '').trim();
    const fraudStatus =
      payload.fraud_status !== undefined && payload.fraud_status !== null
        ? String(payload.fraud_status)
        : null;
    const statusCode =
      payload.status_code !== undefined && payload.status_code !== null
        ? String(payload.status_code)
        : null;
    const transactionId =
      payload.transaction_id !== undefined && payload.transaction_id !== null
        ? String(payload.transaction_id)
        : null;
    const grossAmountRaw =
      payload.gross_amount !== undefined && payload.gross_amount !== null
        ? String(payload.gross_amount)
        : '';

    const sigCheck = verifyMidtransWebhookSignature(payload);
    const payloadHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');

    if (!sigCheck.valid) {
      await db
        .insert(midtransWebhookEvents)
        .values({
          id: crypto.randomUUID(),
          idempotencyKey: `rejected_sig:${payloadHash}:${crypto.randomUUID()}`,
          midtransOrderId: midtransOrderId || 'UNKNOWN',
          transactionId,
          transactionStatus,
          fraudStatus,
          grossAmount: grossAmountRaw,
          signatureVerified: false,
          payloadHash,
          processingStatus: 'rejected_signature',
          rawSummaryJson: JSON.stringify({ reason: sigCheck.reason }),
        })
        .onConflictDoNothing();

      return res.status(401).json({
        ok: false,
        message: `Signature Midtrans tidak valid (${sigCheck.reason}).`,
      });
    }

    const orderRows = await db
      .select()
      .from(digitalOrders)
      .where(eq(digitalOrders.midtransOrderId, midtransOrderId))
      .limit(1);

    if (orderRows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: `Pesanan Midtrans ${midtransOrderId} tidak ditemukan.`,
      });
    }
    const order = orderRows[0];

    const webhookAmount = Math.round(Number(grossAmountRaw));
    if (!Number.isFinite(webhookAmount) || webhookAmount !== order.grossAmount) {
      await db
        .insert(midtransWebhookEvents)
        .values({
          id: crypto.randomUUID(),
          idempotencyKey: `rejected_amt:${midtransOrderId}:${payloadHash}`,
          midtransOrderId,
          transactionId,
          transactionStatus,
          fraudStatus,
          grossAmount: grossAmountRaw,
          signatureVerified: true,
          payloadHash,
          processingStatus: 'rejected_amount_mismatch',
          rawSummaryJson: JSON.stringify({
            expected: order.grossAmount,
            received: webhookAmount,
          }),
        })
        .onConflictDoNothing();

      return res.status(400).json({
        ok: false,
        message: 'Nominal gross_amount webhook Midtrans tidak cocok dengan tagihan server.',
      });
    }

    const webhookIdemKey = `midtrans:${midtransOrderId}:${statusCode ?? ''}:${transactionStatus}:${fraudStatus ?? ''}:${transactionId ?? ''}`;
    const existingEvent = await db
      .select()
      .from(midtransWebhookEvents)
      .where(eq(midtransWebhookEvents.idempotencyKey, webhookIdemKey))
      .limit(1);

    if (existingEvent.length > 0) {
      return res.json({
        ok: true,
        idempotent: true,
        message: 'Notifikasi webhook Midtrans duplikat diabaikan secara aman.',
      });
    }

    // Optional strict server-to-server Status API cross-verification
    let verifiedByStatusApi = false;
    let effectiveTxStatus = transactionStatus;
    let effectiveFraudStatus = fraudStatus;
    if (
      options?.verifyMidtransStatusOnWebhook ||
      process.env.MIDTRANS_VERIFY_STATUS_ON_WEBHOOK === 'true'
    ) {
      const statusApi = await fetchMidtransTransactionStatus(midtransOrderId, options?.fetchFn);
      if (statusApi.ok && statusApi.data) {
        if (Math.round(Number(statusApi.data.gross_amount ?? 0)) !== order.grossAmount) {
          return res.status(400).json({
            ok: false,
            message: 'Verifikasi silang Status API Midtrans mendeteksi ketidakcocokan nominal.',
          });
        }
        verifiedByStatusApi = true;
        effectiveTxStatus = String(statusApi.data.transaction_status ?? effectiveTxStatus);
        effectiveFraudStatus =
          statusApi.data.fraud_status !== undefined
            ? String(statusApi.data.fraud_status)
            : effectiveFraudStatus;
      }
    }

    try {
      await db.insert(midtransWebhookEvents).values({
        id: crypto.randomUUID(),
        idempotencyKey: webhookIdemKey,
        midtransOrderId,
        transactionId,
        transactionStatus: effectiveTxStatus,
        fraudStatus: effectiveFraudStatus,
        grossAmount: grossAmountRaw,
        signatureVerified: true,
        payloadHash,
        processingStatus: 'processed',
        rawSummaryJson: JSON.stringify(sanitizeActivityMetadata(payload)),
      });
    } catch {
      return res.json({
        ok: true,
        idempotent: true,
        message: 'Notifikasi webhook Midtrans sudah diproses sebelumnya.',
      });
    }

    const outcome = await applyVerifiedOrUpdatedMidtransState(db, {
      order,
      transactionStatus: effectiveTxStatus,
      fraudStatus: effectiveFraudStatus,
      statusCode,
      transactionId,
      paymentType:
        payload.payment_type !== undefined ? String(payload.payment_type) : null,
      settlementTime:
        payload.settlement_time !== undefined ? String(payload.settlement_time) : null,
      gatewayFee: extractMidtransGatewayFee(payload),
      verifiedByWebhook: true,
      verifiedByStatusApi,
      rawSummary: payload,
      options,
    });

    return res.json({
      ok: true,
      classifiedStatus: outcome.classified,
      topupResult: 'topupResult' in outcome ? outcome.topupResult : null,
    });
  });

  // 9. Digiflazz Transaction Update Webhook (Signature Verified & Idempotent)
  app.post('/api/webhooks/digiflazz', async (req: Request, res: Response) => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    if (!turso.configured || !db) {
      return res.status(503).json({ ok: false, message: turso.message });
    }

    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody ?? JSON.stringify(req.body ?? {});
    const signatureHeader =
      typeof req.headers['x-hub-signature'] === 'string'
        ? req.headers['x-hub-signature']
        : undefined;

    const sigCheck = verifyDigiflazzWebhookSignature(rawBody, signatureHeader);
    const bodyObj = (req.body ?? {}) as Record<string, unknown>;
    const dataObj =
      bodyObj.data && typeof bodyObj.data === 'object'
        ? (bodyObj.data as Record<string, unknown>)
        : bodyObj;
    const refId = String(dataObj.ref_id ?? '').trim();
    const payloadHash = crypto
      .createHash('sha256')
      .update(typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8'))
      .digest('hex');

    if (!sigCheck.valid) {
      await db
        .insert(digiflazzWebhookEvents)
        .values({
          id: crypto.randomUUID(),
          externalEventId: `rejected:${payloadHash}:${crypto.randomUUID()}`,
          refId: refId || 'UNKNOWN',
          signatureVerified: false,
          payloadHash,
          processingStatus: 'rejected_signature',
          rawSummaryJson: JSON.stringify({ reason: sigCheck.reason }),
        })
        .onConflictDoNothing();

      return res.status(401).json({
        ok: false,
        message: `Signature webhook Digiflazz tidak valid (${sigCheck.reason}).`,
      });
    }

    const digiflazzEvent =
      typeof req.headers['x-digiflazz-event'] === 'string'
        ? req.headers['x-digiflazz-event'].trim().toLowerCase()
        : '';
    if (!refId && (digiflazzEvent === 'ping' || bodyObj.hook_id !== undefined)) {
      await db
        .insert(digiflazzWebhookEvents)
        .values({
          id: crypto.randomUUID(),
          externalEventId: `ping:${payloadHash}:${crypto.randomUUID()}`,
          refId: 'PING',
          signatureVerified: true,
          payloadHash,
          providerStatus: 'PING',
          processingStatus: 'ping_verified',
          rawSummaryJson: JSON.stringify({ event: digiflazzEvent || 'ping' }),
        })
        .onConflictDoNothing();

      return res.json({
        ok: true,
        event: 'ping',
        signatureVerified: true,
        message: 'Webhook Digiflazz terverifikasi (X-Hub-Signature valid) dan siap menerima update.',
      });
    }

    if (!refId) {
      return res.status(400).json({ ok: false, message: 'ref_id Digiflazz wajib ada.' });
    }

    const normalized = normalizeDigiflazzStatus(dataObj.status);
    const rc = dataObj.rc !== undefined ? String(dataObj.rc) : null;
    const msg = dataObj.message !== undefined ? String(dataObj.message) : null;
    const sn =
      dataObj.sn !== undefined && dataObj.sn !== null ? String(dataObj.sn).trim() || null : null;
    const providerPrice =
      dataObj.price !== undefined && Number.isFinite(Number(dataObj.price))
        ? Math.round(Number(dataObj.price))
        : null;

    const externalEventId = crypto
      .createHash('sha256')
      .update(`${refId}:${normalized}:${rc ?? ''}:${sn ?? ''}`)
      .digest('hex');

    const existingEv = await db
      .select()
      .from(digiflazzWebhookEvents)
      .where(eq(digiflazzWebhookEvents.externalEventId, externalEventId))
      .limit(1);

    if (existingEv.length > 0) {
      return res.json({
        ok: true,
        idempotent: true,
        message: 'Webhook Digiflazz duplikat diabaikan secara aman.',
      });
    }

    const txRows = await db
      .select()
      .from(digiflazzTransactions)
      .where(eq(digiflazzTransactions.refId, refId))
      .limit(1);

    if (txRows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: `Transaksi Digiflazz dengan ref_id ${refId} tidak ditemukan.`,
      });
    }
    const tx = txRows[0];

    const orderRows = await db
      .select()
      .from(digitalOrders)
      .where(eq(digitalOrders.id, tx.digitalOrderId))
      .limit(1);

    if (orderRows.length === 0) {
      return res.status(404).json({ ok: false, message: 'Pesanan digital terkait tidak ditemukan.' });
    }

    await db.insert(digiflazzWebhookEvents).values({
      id: crypto.randomUUID(),
      externalEventId,
      refId,
      signatureVerified: true,
      payloadHash,
      providerStatus: normalized,
      rc,
      processingStatus: 'processed',
      rawSummaryJson: JSON.stringify(sanitizeActivityMetadata(dataObj)),
    });

    const nowIso = new Date().toISOString();
    await db
      .update(digiflazzTransactions)
      .set({
        providerStatus: normalized,
        rc,
        message: msg,
        serialNumber: sn ?? tx.serialNumber,
        providerPrice: providerPrice ?? tx.providerPrice,
        lastError: normalized === 'FAILED' ? msg : null,
        rawResponseJson: JSON.stringify(sanitizeActivityMetadata(dataObj)),
        updatedAt: nowIso,
      })
      .where(eq(digiflazzTransactions.id, tx.id));

    const orderStatus = await applyDigiflazzOutcomeToOrder(
      db,
      orderRows[0],
      {
        providerStatus: normalized,
        rc,
        message: msg,
        serialNumber: sn,
        providerPrice,
        source: 'webhook',
      },
      options?.notifyTransports
    );

    return res.json({
      ok: true,
      refId,
      providerStatus: normalized,
      orderStatus,
    });
  });

  // =========================================================================
  // ENTERPRISE ADMIN — DIGITAL STORE MANAGEMENT (RBAC: digital_store)
  // =========================================================================

  // 10. Overview KPIs, Integration Status & Profit Summary
  app.get(
    '/api/enterprise/digital-store/overview',
    requireEnterprisePermission('digital_store', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const baseUrl = resolveAppBaseUrl(req);
        const [allOrders, allProducts, syncLogs, markupAmount] = await Promise.all([
          db.select().from(digitalOrders),
          db.select().from(digitalProducts),
          db
            .select()
            .from(digitalCatalogSyncLogs)
            .orderBy(desc(digitalCatalogSyncLogs.startedAt))
            .limit(5),
          getActiveDefaultDigitalMarkup(db),
        ]);

        const now = new Date();
        let eligibleSkus = 0;
        let cutoffSkus = 0;
        let disabledSkus = 0;

        for (const p of allProducts) {
          const rec: DigitalProductRecord = {
            id: p.id,
            categorySlug: p.categorySlug as DigitalCategorySlug,
            buyerSkuCode: p.buyerSkuCode,
            productName: p.productName,
            brand: p.brand,
            typeName: p.typeName,
            sellerName: p.sellerName,
            basePrice: p.basePrice,
            markupAmount,
            sellingPrice: p.basePrice + markupAmount,
            buyerProductStatus: Boolean(p.buyerProductStatus),
            sellerProductStatus: Boolean(p.sellerProductStatus),
            isAdminEnabled: Boolean(p.isAdminEnabled),
            unlimitedStock: Boolean(p.unlimitedStock),
            stock: p.stock,
            multi: Boolean(p.multi),
            startCutOff: p.startCutOff,
            endCutOff: p.endCutOff,
            description: p.description,
            requiresZoneId: Boolean(p.requiresZoneId),
            inputSchemaJson: p.inputSchemaJson,
            lastSyncedAt: p.lastSyncedAt,
          };
          if (!p.isAdminEnabled || !p.buyerProductStatus || !p.sellerProductStatus) {
            disabledSkus += 1;
          } else if (isProductInCutOff(rec, now)) {
            cutoffSkus += 1;
          } else if (isDigitalProductPubliclyEligible(rec, now)) {
            eligibleSkus += 1;
          }
        }

        const verifiedPaidOrders = allOrders.filter((o) => o.paymentStatus === 'VERIFIED');
        const successOrders = allOrders.filter((o) => o.status === 'SUCCESS');
        const processingOrders = allOrders.filter((o) => o.status === 'PROCESSING');
        const failedOrders = allOrders.filter((o) => o.status === 'FAILED');
        const expiredOrders = allOrders.filter((o) => o.status === 'EXPIRED');
        const manualReviewOrders = allOrders.filter((o) => o.status === 'MANUAL_REVIEW');
        const refundPendingOrders = allOrders.filter((o) => o.status === 'REFUND_PENDING');
        const refundedOrders = allOrders.filter((o) => o.status === 'REFUNDED');

        const totalGrossRevenue = successOrders.reduce((s, o) => s + o.grossAmount, 0);
        const totalBaseCost = successOrders.reduce((s, o) => s + o.totalBaseCost, 0);
        const totalGrossMarkup = successOrders.reduce((s, o) => s + o.totalMarkupAmount, 0);
        const totalPaymentGatewayFees = verifiedPaidOrders.reduce(
          (s, o) => s + (o.paymentGatewayFee ?? 0),
          0
        );
        const totalNetDigitalProfit = totalGrossMarkup - totalPaymentGatewayFees;

        const categoryBreakdown = DIGITAL_STORE_CATEGORIES.map((cat) => {
          const catOrders = allOrders.filter((o) => o.categorySlug === cat.slug);
          const catSuccess = catOrders.filter((o) => o.status === 'SUCCESS');
          return {
            slug: cat.slug,
            name: cat.name,
            totalOrders: catOrders.length,
            successOrders: catSuccess.length,
            grossRevenue: catSuccess.reduce((s, o) => s + o.grossAmount, 0),
            grossMarkup: catSuccess.reduce((s, o) => s + o.totalMarkupAmount, 0),
          };
        });

        return res.json({
          ok: true,
          integrations: {
            midtrans: getMidtransConfigStatus(),
            digiflazz: getDigiflazzConfigStatus(),
            webhooks: {
              digiflazzPayloadPath: '/api/webhooks/digiflazz',
              midtransNotificationPath: '/api/webhooks/midtrans',
              digiflazzPayloadUrl: baseUrl ? `${baseUrl}/api/webhooks/digiflazz` : null,
              midtransNotificationUrl: baseUrl ? `${baseUrl}/api/webhooks/midtrans` : null,
            },
          },
          markupPolicy: {
            defaultUnitMarkup: markupAmount,
            currency: 'IDR',
            zeroPartnerCommissionPolicy: true,
          },
          kpis: {
            totalOrders: allOrders.length,
            verifiedPaidCount: verifiedPaidOrders.length,
            successCount: successOrders.length,
            processingCount: processingOrders.length,
            failedCount: failedOrders.length,
            expiredCount: expiredOrders.length,
            manualReviewCount: manualReviewOrders.length,
            refundPendingCount: refundPendingOrders.length,
            refundedCount: refundedOrders.length,
            totalGrossRevenue,
            totalBaseCost,
            totalGrossMarkup,
            totalPaymentGatewayFees,
            totalNetDigitalProfit,
          },
          catalogStats: {
            totalSkus: allProducts.length,
            eligibleSkus,
            cutoffSkus,
            disabledSkus,
            lastSyncedAt:
              syncLogs.find((s) => s.status === 'SUCCESS')?.completedAt ?? null,
          },
          categoryBreakdown,
          recentSyncLogs: syncLogs,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat ringkasan Digital Store.',
        });
      }
    }
  );

  // 10b. Real-Time Digiflazz -> Turso Sync Status Monitor
  app.get(
    '/api/enterprise/digital-store/sync-status',
    requireEnterprisePermission('digital_store', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const turso = getTursoConfigStatus();
      try {
        const baseUrl = resolveAppBaseUrl(req);
        const [allProducts, syncLogs, webhookEvents, defaultMarkup] = await Promise.all([
          db.select().from(digitalProducts),
          db
            .select()
            .from(digitalCatalogSyncLogs)
            .orderBy(desc(digitalCatalogSyncLogs.startedAt))
            .limit(8),
          db
            .select({
              id: digiflazzWebhookEvents.id,
              refId: digiflazzWebhookEvents.refId,
              signatureVerified: digiflazzWebhookEvents.signatureVerified,
              providerStatus: digiflazzWebhookEvents.providerStatus,
              rc: digiflazzWebhookEvents.rc,
              processingStatus: digiflazzWebhookEvents.processingStatus,
              receivedAt: digiflazzWebhookEvents.receivedAt,
            })
            .from(digiflazzWebhookEvents)
            .orderBy(desc(digiflazzWebhookEvents.receivedAt))
            .limit(5),
          getActiveDefaultDigitalMarkup(db),
        ]);

        const now = new Date();
        let eligibleSkus = 0;
        let cutoffSkus = 0;
        let disabledSkus = 0;

        for (const p of allProducts) {
          const rec: DigitalProductRecord = {
            id: p.id,
            categorySlug: p.categorySlug as DigitalCategorySlug,
            buyerSkuCode: p.buyerSkuCode,
            productName: p.productName,
            brand: p.brand,
            typeName: p.typeName,
            sellerName: p.sellerName,
            basePrice: p.basePrice,
            markupAmount: defaultMarkup,
            sellingPrice: p.basePrice + defaultMarkup,
            buyerProductStatus: Boolean(p.buyerProductStatus),
            sellerProductStatus: Boolean(p.sellerProductStatus),
            isAdminEnabled: Boolean(p.isAdminEnabled),
            unlimitedStock: Boolean(p.unlimitedStock),
            stock: p.stock,
            multi: Boolean(p.multi),
            startCutOff: p.startCutOff,
            endCutOff: p.endCutOff,
            description: p.description,
            requiresZoneId: Boolean(p.requiresZoneId),
            inputSchemaJson: p.inputSchemaJson,
            lastSyncedAt: p.lastSyncedAt,
          };
          if (!p.isAdminEnabled || !p.buyerProductStatus || !p.sellerProductStatus) {
            disabledSkus += 1;
          } else if (isProductInCutOff(rec, now)) {
            cutoffSkus += 1;
          } else if (isDigitalProductPubliclyEligible(rec, now)) {
            eligibleSkus += 1;
          }
        }

        const digiflazz = getDigiflazzConfigStatus();
        const outboundIp = await getServerOutboundIp();
        const latestSync = syncLogs[0] ?? null;
        const lastSuccessSync = syncLogs.find((l) => l.status === 'SUCCESS') ?? null;

        return res.json({
          ok: true,
          checkedAt: now.toISOString(),
          digiflazz,
          network: {
            outboundIp,
          },
          turso: {
            configured: turso.configured,
            urlScheme: turso.urlScheme,
            message: turso.message,
          },
          catalog: {
            totalSkus: allProducts.length,
            eligibleSkus,
            cutoffSkus,
            disabledSkus,
            lastSyncedAt: lastSuccessSync?.completedAt ?? null,
          },
          latestSync,
          recentSyncLogs: syncLogs,
          webhook: {
            payloadPath: '/api/webhooks/digiflazz',
            payloadUrl: baseUrl ? `${baseUrl}/api/webhooks/digiflazz` : null,
            signatureHeader: 'X-Hub-Signature',
            supportedAlgorithms: ['sha1=<hmac_sha1_hex>', 'sha256=<hmac_sha256_hex>'],
            secretEnvVar: 'DIGIFLAZZ_WEBHOOK_SECRET',
            secretConfigured: digiflazz.webhookSecretConfigured,
            recentEvents: webhookEvents,
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Gagal memuat status sinkronisasi Digiflazz.',
        });
      }
    }
  );

  // 11. Admin Catalog List (includes disabled, out-of-stock, cut-off for management)
  app.get(
    '/api/enterprise/digital-store/catalog',
    requireEnterprisePermission('digital_store', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const category =
        typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'all';
      const statusFilter =
        typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
      const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);

      try {
        const [rows, defaultMarkup] = await Promise.all([
          db.select().from(digitalProducts).orderBy(desc(digitalProducts.updatedAt)),
          getActiveDefaultDigitalMarkup(db),
        ]);
        const now = new Date();

        const enriched = rows.map((p) => {
          const rec: DigitalProductRecord = {
            id: p.id,
            categorySlug: p.categorySlug as DigitalCategorySlug,
            buyerSkuCode: p.buyerSkuCode,
            productName: p.productName,
            brand: p.brand,
            typeName: p.typeName,
            sellerName: p.sellerName,
            basePrice: p.basePrice,
            markupAmount: defaultMarkup,
            sellingPrice: p.basePrice + defaultMarkup,
            buyerProductStatus: Boolean(p.buyerProductStatus),
            sellerProductStatus: Boolean(p.sellerProductStatus),
            isAdminEnabled: Boolean(p.isAdminEnabled),
            unlimitedStock: Boolean(p.unlimitedStock),
            stock: p.stock,
            multi: Boolean(p.multi),
            startCutOff: p.startCutOff,
            endCutOff: p.endCutOff,
            description: p.description,
            requiresZoneId: Boolean(p.requiresZoneId),
            inputSchemaJson: p.inputSchemaJson,
            lastSyncedAt: p.lastSyncedAt,
          };
          const inCutOff = isProductInCutOff(rec, now);
          const publiclyEligible = isDigitalProductPubliclyEligible(rec, now);
          return {
            ...rec,
            inCutOff,
            publiclyEligible,
          };
        });

        const filtered = enriched.filter((p) => {
          if (category !== 'all' && p.categorySlug !== category) return false;
          if (statusFilter === 'eligible' && !p.publiclyEligible) return false;
          if (statusFilter === 'cutoff' && !p.inCutOff) return false;
          if (
            statusFilter === 'disabled' &&
            p.isAdminEnabled &&
            p.buyerProductStatus &&
            p.sellerProductStatus
          ) {
            return false;
          }
          if (search) {
            const hay = `${p.productName} ${p.buyerSkuCode} ${p.brand}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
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
          message: err instanceof Error ? err.message : 'Gagal memuat katalog admin Digital Store.',
        });
      }
    }
  );

  // 12. Manual Digiflazz Price List Sync
  app.post(
    '/api/enterprise/digital-store/catalog/sync',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('digital_store', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const result = await syncDigiflazzPriceList(db, {
          triggerType: 'manual',
          triggeredByUserId: req.authUser?.id ?? null,
          fetchFn: options?.fetchFn,
        });

        try {
          await writeAuditLog(
            db,
            req.authUser?.id ?? null,
            'digital_catalog_manual_sync',
            'digital_catalog_sync_logs',
            result.syncLogId,
            {
              ok: result.ok,
              totalFetched: result.totalFetched,
              upsertedCount: result.upsertedCount,
              disabledCount: result.disabledCount,
              message: result.message,
            },
            { actorRole: req.authUser?.roleCode, eventType: 'catalog' }
          );
        } catch {
          // Audit log failure must not mask sync result JSON
        }

        if (result.notConfigured) {
          return res.status(503).json(result);
        }
        return res.status(result.ok ? 200 : 502).json(result);
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error
              ? `Sinkronisasi Digiflazz gagal: ${err.message}`
              : 'Sinkronisasi Digiflazz gagal karena kesalahan internal server.',
        });
      }
    }
  );

  // 13. Sync Logs
  app.get(
    '/api/enterprise/digital-store/sync-logs',
    requireEnterprisePermission('digital_store', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const rows = await db
        .select()
        .from(digitalCatalogSyncLogs)
        .orderBy(desc(digitalCatalogSyncLogs.startedAt))
        .limit(50);
      return res.json({ ok: true, items: rows });
    }
  );

  // 14. Toggle SKU Admin Visibility
  app.patch(
    '/api/enterprise/digital-store/catalog/:id',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('digital_store', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const id = String(req.params.id ?? '');
      const isAdminEnabled = Boolean(req.body?.isAdminEnabled);

      const existing = await db
        .select()
        .from(digitalProducts)
        .where(eq(digitalProducts.id, id))
        .limit(1);
      if (existing.length === 0) {
        return res.status(404).json({ ok: false, message: 'Produk digital tidak ditemukan.' });
      }

      const nowIso = new Date().toISOString();
      await db
        .update(digitalProducts)
        .set({ isAdminEnabled, updatedAt: nowIso })
        .where(eq(digitalProducts.id, id));

      await db.insert(digitalTransactionAuditLogs).values({
        id: crypto.randomUUID(),
        entityType: 'digital_product',
        entityId: existing[0].buyerSkuCode,
        action: isAdminEnabled ? 'digital_sku_enabled' : 'digital_sku_disabled',
        actorUserId: req.authUser?.id ?? null,
        actorRole: req.authUser?.roleCode ?? null,
        beforeJson: JSON.stringify({ isAdminEnabled: Boolean(existing[0].isAdminEnabled) }),
        afterJson: JSON.stringify({ isAdminEnabled }),
        createdAt: nowIso,
      });

      return res.json({
        ok: true,
        message: `Produk ${existing[0].buyerSkuCode} ${isAdminEnabled ? 'diaktifkan' : 'dinonaktifkan'}.`,
      });
    }
  );

  // 15. Markup Configuration (Default Rp500) + Audit Log
  app.get(
    '/api/enterprise/digital-store/markup',
    requireEnterprisePermission('digital_store', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const rows = await db
        .select()
        .from(digitalMarkupSettings)
        .where(eq(digitalMarkupSettings.settingKey, 'default_unit_markup'))
        .limit(1);
      return res.json({
        ok: true,
        setting: rows[0] ?? {
          settingKey: 'default_unit_markup',
          markupAmount: DEFAULT_DIGITAL_MARKUP_IDR,
          currency: 'IDR',
          isActive: true,
        },
      });
    }
  );

  app.put(
    '/api/enterprise/digital-store/markup',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('digital_store', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const rawAmount = Number(req.body?.markupAmount);
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : null;

      if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 1000000) {
        return res.status(400).json({
          ok: false,
          message: 'Nilai markup harus berupa angka IDR antara 0 hingga 1.000.000.',
        });
      }
      const markupAmount = Math.round(rawAmount);
      const prevMarkup = await getActiveDefaultDigitalMarkup(db);
      const nowIso = new Date().toISOString();

      const existing = await db
        .select()
        .from(digitalMarkupSettings)
        .where(eq(digitalMarkupSettings.settingKey, 'default_unit_markup'))
        .limit(1);

      if (existing[0]) {
        await db
          .update(digitalMarkupSettings)
          .set({
            markupAmount,
            notes: notes ?? existing[0].notes,
            updatedByUserId: req.authUser?.id ?? null,
            updatedAt: nowIso,
          })
          .where(eq(digitalMarkupSettings.id, existing[0].id));
      } else {
        await db.insert(digitalMarkupSettings).values({
          id: crypto.randomUUID(),
          settingKey: 'default_unit_markup',
          markupAmount,
          currency: 'IDR',
          isActive: true,
          notes,
          updatedByUserId: req.authUser?.id ?? null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      const updatedCatalogCount = await recalculateDigitalCatalogSellingPrices(db, markupAmount);

      await db.insert(digitalTransactionAuditLogs).values({
        id: crypto.randomUUID(),
        entityType: 'digital_markup_settings',
        entityId: 'default_unit_markup',
        action: 'digital_markup_updated',
        actorUserId: req.authUser?.id ?? null,
        actorRole: req.authUser?.roleCode ?? null,
        beforeJson: JSON.stringify({ markupAmount: prevMarkup }),
        afterJson: JSON.stringify({ markupAmount, updatedCatalogCount }),
        notes: notes ?? 'Perubahan kebijakan markup Digital Store.',
        ipAddress: getRequestClientKey(req),
        createdAt: nowIso,
      });

      await writeAuditLog(
        db,
        req.authUser?.id ?? null,
        'digital_markup_updated',
        'digital_markup_settings',
        'default_unit_markup',
        { prevMarkup, newMarkup: markupAmount, updatedCatalogCount, notes },
        { actorRole: req.authUser?.roleCode, eventType: 'finance' }
      );

      await recordActivityEvent(db, {
        userId: req.authUser?.id ?? null,
        actorRole: req.authUser?.roleCode ?? null,
        activityType: 'digital_markup_updated',
        category: 'finance',
        entityType: 'digital_markup_settings',
        entityId: 'default_unit_markup',
        metadata: { prevMarkup, newMarkup: markupAmount, updatedCatalogCount },
      });

      return res.json({
        ok: true,
        markupAmount,
        updatedCatalogCount,
        message: `Markup Digital Store diperbarui menjadi Rp${markupAmount.toLocaleString('id-ID')} per unit (${updatedCatalogCount} SKU diperbarui).`,
      });
    }
  );

  // 16. Admin Orders Monitoring List
  app.get(
    '/api/enterprise/digital-store/orders',
    requireEnterprisePermission('digital_store', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : 'all';
      const category =
        typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'all';
      const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);

      try {
        const conditions = [];
        if (status !== 'all') {
          conditions.push(eq(digitalOrders.status, status));
        }
        if (category !== 'all' && DIGITAL_CATEGORY_SLUGS.includes(category as DigitalCategorySlug)) {
          conditions.push(eq(digitalOrders.categorySlug, category));
        }

        const rows =
          conditions.length > 0
            ? await db
                .select()
                .from(digitalOrders)
                .where(and(...conditions))
                .orderBy(desc(digitalOrders.createdAt))
            : await db.select().from(digitalOrders).orderBy(desc(digitalOrders.createdAt));

        const filtered = search
          ? rows.filter((o) =>
              `${o.orderNumber} ${o.midtransOrderId} ${o.digiflazzRefId} ${o.productName} ${o.buyerSkuCode} ${o.customerNoMasked}`
                .toLowerCase()
                .includes(search)
            )
          : rows;

        const paged = filtered.slice(offset, offset + pageSize);
        const ids = paged.map((o) => o.id);

        const [payRows, digiRows, refundRows] =
          ids.length > 0
            ? await Promise.all([
                db
                  .select()
                  .from(digitalPaymentRecords)
                  .where(inArray(digitalPaymentRecords.digitalOrderId, ids)),
                db
                  .select()
                  .from(digiflazzTransactions)
                  .where(inArray(digiflazzTransactions.digitalOrderId, ids)),
                db
                  .select()
                  .from(digitalRefundRecords)
                  .where(inArray(digitalRefundRecords.digitalOrderId, ids)),
              ])
            : [[], [], []];

        const payMap = new Map(payRows.map((p) => [p.digitalOrderId, p]));
        const digiMap = new Map(digiRows.map((d) => [d.digitalOrderId, d]));
        const refundMap = new Map(refundRows.map((r) => [r.digitalOrderId, r]));

        return res.json({
          ok: true,
          total: filtered.length,
          page,
          pageSize,
          items: paged.map((o) => {
            const pay = payMap.get(o.id);
            const digi = digiMap.get(o.id);
            const refund = refundMap.get(o.id);
            return {
              id: o.id,
              orderNumber: o.orderNumber,
              midtransOrderId: o.midtransOrderId,
              digiflazzRefId: o.digiflazzRefId,
              buyerRoleCode: o.buyerRoleCode,
              isGuest: Boolean(o.isGuest),
              categorySlug: o.categorySlug,
              buyerSkuCode: o.buyerSkuCode,
              productName: o.productName,
              brand: o.brand,
              customerNoMasked: o.customerNoMasked,
              quantity: o.quantity,
              unitBasePrice: o.unitBasePrice,
              unitMarkupAmount: o.unitMarkupAmount,
              unitSellingPrice: o.unitSellingPrice,
              totalBaseCost: o.totalBaseCost,
              totalMarkupAmount: o.totalMarkupAmount,
              grossAmount: o.grossAmount,
              paymentGatewayFee: o.paymentGatewayFee,
              netMarginAmount: o.netMarginAmount,
              status: o.status,
              paymentStatus: o.paymentStatus,
              fulfillmentStatus: o.fulfillmentStatus,
              serialNumber: o.serialNumber,
              failureReason: o.failureReason,
              createdAt: o.createdAt,
              updatedAt: o.updatedAt,
              payment: pay
                ? {
                    paymentType: pay.paymentType,
                    transactionStatus: pay.transactionStatus,
                    settlementTime: pay.settlementTime,
                    verifiedByWebhook: Boolean(pay.verifiedByWebhook),
                    verifiedByStatusApi: Boolean(pay.verifiedByStatusApi),
                  }
                : null,
              digiflazz: digi
                ? {
                    refId: digi.refId,
                    providerStatus: digi.providerStatus,
                    rc: digi.rc,
                    message: digi.message,
                    serialNumber: digi.serialNumber,
                    providerPrice: digi.providerPrice,
                    requestCount: digi.requestCount,
                    lastStatusCheckAt: digi.lastStatusCheckAt,
                  }
                : null,
              refund: refund ?? null,
            };
          }),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat daftar pesanan digital.',
        });
      }
    }
  );

  // 17. Admin Check Digiflazz Status Using Exact Same ref_id
  app.post(
    '/api/enterprise/digital-store/orders/:id/check-digiflazz',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('digital_store', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const id = String(req.params.id ?? '');
      try {
        const result = await checkDigiflazzTransactionStatus(db, id, {
          fetchFn: options?.fetchFn,
          notifyTransports: options?.notifyTransports,
          bypassCooldown: Boolean(req.body?.bypassCooldown),
          actorUserId: req.authUser?.id ?? null,
        });
        if (result.throttled) {
          return res.status(429).json(result);
        }
        return res.json(result);
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengecek status Digiflazz.',
        });
      }
    }
  );

  // 18. Admin Retry Digiflazz Topup (STRICTLY blocked if prior PENDING/TIMEOUT/SUCCESS exists)
  app.post(
    '/api/enterprise/digital-store/orders/:id/retry-topup',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('digital_store', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const id = String(req.params.id ?? '');

      const [orderRows, txRows] = await Promise.all([
        db.select().from(digitalOrders).where(eq(digitalOrders.id, id)).limit(1),
        db
          .select()
          .from(digiflazzTransactions)
          .where(eq(digiflazzTransactions.digitalOrderId, id))
          .limit(1),
      ]);

      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Pesanan digital tidak ditemukan.' });
      }
      const order = orderRows[0];
      if (order.paymentStatus !== 'VERIFIED') {
        return res.status(400).json({
          ok: false,
          message: 'Topup tidak dapat dijalankan karena pembayaran Midtrans belum terverifikasi.',
        });
      }

      if (txRows[0]) {
        if (txRows[0].providerStatus === 'NOT_CONFIGURED') {
          // Safe cleanup ONLY when Digiflazz was never actually called because env was missing
          await db.delete(digiflazzTransactions).where(eq(digiflazzTransactions.id, txRows[0].id));
        } else {
          return res.status(409).json({
            ok: false,
            message: `Ditolak: transaksi dengan ref_id ${txRows[0].refId} sudah berstatus ${txRows[0].providerStatus}. Gunakan Cek Status dengan ref_id yang sama atau proses Refund manual.`,
          });
        }
      }

      const result = await sendDigiflazzTopup(db, id, {
        fetchFn: options?.fetchFn,
        notifyTransports: options?.notifyTransports,
      });

      await writeAuditLog(
        db,
        req.authUser?.id ?? null,
        'digital_topup_manual_retry',
        'digital_orders',
        id,
        { orderNumber: order.orderNumber, refId: order.digiflazzRefId, ok: result.ok },
        { actorRole: req.authUser?.roleCode, eventType: 'commerce' }
      );

      return res.status(result.notConfigured ? 503 : 200).json(result);
    }
  );

  // 19. Admin Manual Refund Workflow (REFUND_PENDING -> REFUNDED)
  app.post(
    '/api/enterprise/digital-store/orders/:id/refund',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('digital_store', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const id = String(req.params.id ?? '');
      const action = req.body?.action === 'complete' ? 'complete' : 'initiate';
      const refundReason = String(req.body?.reason ?? 'Transaksi gagal setelah pembayaran terverifikasi.').trim();
      const refundChannel = String(req.body?.refundChannel ?? 'manual_transfer').trim();
      const providerRefundRef =
        typeof req.body?.providerRefundRef === 'string' && req.body.providerRefundRef.trim()
          ? req.body.providerRefundRef.trim()
          : null;
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : null;

      const orderRows = await db
        .select()
        .from(digitalOrders)
        .where(eq(digitalOrders.id, id))
        .limit(1);
      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Pesanan digital tidak ditemukan.' });
      }
      const order = orderRows[0];

      if (order.paymentStatus !== 'VERIFIED' && order.paymentStatus !== 'REFUND_PENDING') {
        return res.status(400).json({
          ok: false,
          message: 'Refund hanya berlaku untuk pesanan yang pembayarannya sudah terverifikasi.',
        });
      }
      if (order.status === 'SUCCESS') {
        return res.status(409).json({
          ok: false,
          message: 'Pesanan yang sudah berhasil dipenuhi Digiflazz tidak dapat di-refund langsung.',
        });
      }

      const nowIso = new Date().toISOString();
      const existingRefundRows = await db
        .select()
        .from(digitalRefundRecords)
        .where(eq(digitalRefundRecords.digitalOrderId, id))
        .limit(1);

      if (action === 'initiate') {
        if (existingRefundRows[0]) {
          return res.status(409).json({
            ok: false,
            message: 'Pengajuan refund untuk pesanan ini sudah ada.',
          });
        }
        const refundId = crypto.randomUUID();
        await db.insert(digitalRefundRecords).values({
          id: refundId,
          digitalOrderId: id,
          refundReason,
          refundAmount: order.grossAmount,
          status: 'REFUND_PENDING',
          refundChannel,
          requestedByUserId: req.authUser?.id ?? null,
          notes,
          requestedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        await db
          .update(digitalOrders)
          .set({
            status: 'REFUND_PENDING',
            paymentStatus: 'REFUND_PENDING',
            updatedAt: nowIso,
          })
          .where(eq(digitalOrders.id, id));

        await db.insert(digitalOrderStatusHistory).values({
          id: crypto.randomUUID(),
          digitalOrderId: id,
          fromStatus: order.status,
          toStatus: 'REFUND_PENDING',
          actorType: 'admin',
          actorId: req.authUser?.id ?? null,
          notes: `Pengajuan refund dibuka: ${refundReason}`,
          createdAt: nowIso,
        });
      } else {
        if (existingRefundRows[0]) {
          await db
            .update(digitalRefundRecords)
            .set({
              status: 'REFUNDED',
              refundChannel,
              providerRefundRef,
              processedByUserId: req.authUser?.id ?? null,
              notes: notes ?? existingRefundRows[0].notes,
              processedAt: nowIso,
              updatedAt: nowIso,
            })
            .where(eq(digitalRefundRecords.id, existingRefundRows[0].id));
        } else {
          await db.insert(digitalRefundRecords).values({
            id: crypto.randomUUID(),
            digitalOrderId: id,
            refundReason,
            refundAmount: order.grossAmount,
            status: 'REFUNDED',
            refundChannel,
            providerRefundRef,
            requestedByUserId: req.authUser?.id ?? null,
            processedByUserId: req.authUser?.id ?? null,
            notes,
            requestedAt: nowIso,
            processedAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        await db
          .update(digitalOrders)
          .set({
            status: 'REFUNDED',
            paymentStatus: 'REFUNDED',
            updatedAt: nowIso,
          })
          .where(eq(digitalOrders.id, id));

        await db.insert(digitalOrderStatusHistory).values({
          id: crypto.randomUUID(),
          digitalOrderId: id,
          fromStatus: order.status,
          toStatus: 'REFUNDED',
          actorType: 'admin',
          actorId: req.authUser?.id ?? null,
          notes: `Dana dikembalikan (${refundChannel}${providerRefundRef ? ` — Ref: ${providerRefundRef}` : ''}).`,
          createdAt: nowIso,
        });

        if (order.userId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.userId,
            category: 'payment',
            notificationType: 'digital_order_refunded',
            title: `Refund Pesanan Digital ${order.orderNumber} Selesai`,
            message: `Dana sebesar Rp${order.grossAmount.toLocaleString('id-ID')} telah dikembalikan melalui ${refundChannel}.`,
            relatedEntityType: 'digital_order',
            relatedRecordId: order.id,
            priority: 'normal',
            idempotencyKey: `digital_order_refunded:${order.id}`,
            transports: options?.notifyTransports,
          });
        }
      }

      await writeAuditLog(
        db,
        req.authUser?.id ?? null,
        `digital_order_refund_${action}`,
        'digital_refund_records',
        id,
        { orderNumber: order.orderNumber, refundAmount: order.grossAmount, refundChannel },
        { actorRole: req.authUser?.roleCode, eventType: 'finance' }
      );

      return res.json({
        ok: true,
        message:
          action === 'initiate'
            ? `Pengajuan refund untuk ${order.orderNumber} dibuat.`
            : `Refund untuk ${order.orderNumber} diselesaikan.`,
      });
    }
  );

  // 20. Digital Store Reconciliation Summary & Findings
  app.get(
    '/api/enterprise/digital-store/reconciliation',
    requireEnterprisePermission('digital_store', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const [allOrders, allPayments, allDigiTx, allRefunds] = await Promise.all([
        db.select().from(digitalOrders).orderBy(desc(digitalOrders.createdAt)),
        db.select().from(digitalPaymentRecords),
        db.select().from(digiflazzTransactions),
        db.select().from(digitalRefundRecords),
      ]);

      const payByOrder = new Map(allPayments.map((p) => [p.digitalOrderId, p]));
      const digiByOrder = new Map(allDigiTx.map((d) => [d.digitalOrderId, d]));
      const refundByOrder = new Map(allRefunds.map((r) => [r.digitalOrderId, r]));

      const anomalies: Array<{
        orderId: string;
        orderNumber: string;
        issueType: string;
        severity: 'warning' | 'critical';
        grossAmount: number;
        description: string;
      }> = [];

      let matchedCount = 0;

      for (const ord of allOrders) {
        const pay = payByOrder.get(ord.id);
        const digi = digiByOrder.get(ord.id);
        const ref = refundByOrder.get(ord.id);

        if (ord.paymentStatus === 'VERIFIED' && !digi) {
          anomalies.push({
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            issueType: 'PAID_WITHOUT_DIGIFLAZZ',
            severity: 'critical',
            grossAmount: ord.grossAmount,
            description: 'Pembayaran Midtrans terverifikasi, tetapi belum ada catatan eksekusi Digiflazz.',
          });
        } else if (ord.status === 'MANUAL_REVIEW' || digi?.providerStatus === 'TIMEOUT') {
          anomalies.push({
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            issueType: 'MANUAL_REVIEW_TIMEOUT',
            severity: 'warning',
            grossAmount: ord.grossAmount,
            description: `Butuh cek status Digiflazz dengan ref_id ${ord.digiflazzRefId}.`,
          });
        } else if (
          ord.paymentStatus === 'VERIFIED' &&
          ord.status === 'FAILED' &&
          (!ref || ref.status === 'REFUND_PENDING')
        ) {
          anomalies.push({
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            issueType: 'FAILED_NEEDS_REFUND',
            severity: 'critical',
            grossAmount: ord.grossAmount,
            description: 'Pembayaran terverifikasi namun Digiflazz gagal; perlu penyelesaian refund.',
          });
        } else if (
          pay &&
          pay.grossAmount !== ord.grossAmount
        ) {
          anomalies.push({
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            issueType: 'AMOUNT_MISMATCH',
            severity: 'critical',
            grossAmount: ord.grossAmount,
            description: `Tagihan pesanan Rp${ord.grossAmount} berbeda dengan catatan Midtrans Rp${pay.grossAmount}.`,
          });
        } else if (ord.status === 'SUCCESS' && ord.paymentStatus === 'VERIFIED') {
          matchedCount += 1;
        }
      }

      const verifiedPaid = allOrders.filter((o) => o.paymentStatus === 'VERIFIED');
      const totalSuccessSales = allOrders
        .filter((o) => o.status === 'SUCCESS')
        .reduce((s, o) => s + o.grossAmount, 0);
      const totalSuccessBaseCost = allOrders
        .filter((o) => o.status === 'SUCCESS')
        .reduce((s, o) => s + o.totalBaseCost, 0);
      const totalGrossMarkup = allOrders
        .filter((o) => o.status === 'SUCCESS')
        .reduce((s, o) => s + o.totalMarkupAmount, 0);
      const totalGatewayFee = verifiedPaid.reduce((s, o) => s + (o.paymentGatewayFee ?? 0), 0);

      return res.json({
        ok: true,
        summary: {
          totalOrders: allOrders.length,
          matchedSuccessCount: matchedCount,
          anomalyCount: anomalies.length,
          totalSuccessSales,
          totalSuccessBaseCost,
          totalGrossMarkup,
          totalGatewayFee,
          totalNetDigitalProfit: totalGrossMarkup - totalGatewayFee,
          totalRefundedAmount: allRefunds
            .filter((r) => r.status === 'REFUNDED')
            .reduce((s, r) => s + r.refundAmount, 0),
          zeroPartnerCommissionVerified: true,
        },
        anomalies,
      });
    }
  );

  // 21. Safe CSV Export for Digital Store Transactions
  app.get(
    '/api/enterprise/digital-store/reports/export',
    requireEnterprisePermission('digital_store', 'export'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const rows = await db
        .select()
        .from(digitalOrders)
        .orderBy(desc(digitalOrders.createdAt));

      const headers = [
        'Order Number',
        'Created At',
        'Buyer Role',
        'Category',
        'Brand',
        'SKU',
        'Product Name',
        'Customer Masked',
        'Qty',
        'Base Cost (IDR)',
        'Markup DGOINKS (IDR)',
        'Gross Amount (IDR)',
        'Gateway Fee (IDR)',
        'Net Profit (IDR)',
        'Payment Status',
        'Order Status',
        'Midtrans Order ID',
        'Digiflazz Ref ID',
        'Serial Number',
      ];

      const csvRows = rows.map((r) => [
        r.orderNumber,
        r.createdAt,
        r.buyerRoleCode,
        r.categorySlug,
        r.brand,
        r.buyerSkuCode,
        r.productName,
        r.customerNoMasked,
        r.quantity,
        r.totalBaseCost,
        r.totalMarkupAmount,
        r.grossAmount,
        r.paymentGatewayFee,
        r.netMarginAmount,
        r.paymentStatus,
        r.status,
        r.midtransOrderId,
        r.digiflazzRefId,
        r.serialNumber ?? '',
      ]);

      const csv = buildSafeCsvContent(headers, csvRows);

      await recordActivityEvent(db, {
        userId: req.authUser?.id ?? null,
        actorRole: req.authUser?.roleCode ?? null,
        activityType: 'digital_store_report_exported',
        category: 'reporting',
        entityType: 'digital_orders',
        metadata: { rowCount: rows.length },
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="dgoinks-digital-store-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      return res.send(csv);
    }
  );
}
