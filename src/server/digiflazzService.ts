import crypto from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  digitalCatalogSyncLogs,
  digitalMarkupSettings,
  digitalOrders,
  digitalOrderStatusHistory,
  digitalProductCategories,
  digitalProductPriceSnapshots,
  digitalProducts,
  digitalTransactionAuditLogs,
  digiflazzTransactions,
} from '../db/schema';
import {
  canTransitionDigitalOrderStatus,
  DEFAULT_DIGITAL_MARKUP_IDR,
  DIGITAL_STORE_CATEGORIES,
  inferGameRequiresZoneId,
  isProductInCutOff,
  mapDigiflazzCategoryToStoreSlug,
  type DigitalCategorySlug,
  type DigitalOrderStatus,
} from '../shared/digitalStore';
import { sanitizeActivityMetadata } from '../shared/communications';
import {
  createAndQueueBusinessNotification,
  notifyAdminsDirectInAppOnly,
  recordActivityEvent,
  type CommunicationTransports,
} from './notificationEngine';
import type { DbInstance } from './stage2Routes';
import { getDb, getTursoConfigStatus } from '../db/client';

export interface DigiflazzConfigStatus {
  configured: boolean;
  usernameMasked: string | null;
  testingMode: boolean;
  webhookSecretConfigured: boolean;
  status: 'NOT_CONFIGURED' | 'SANDBOX' | 'CONFIGURED';
  apiBaseUrl: string;
  requiredEnvVars: string[];
  message: string;
}

function maskUsername(username: string): string {
  const clean = username.trim();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 3)}***${clean.slice(-2)}`;
}

let cachedOutboundIp: { value: string | null; checkedAt: number } | null = null;
const OUTBOUND_IP_CACHE_TTL_MS = 5 * 60 * 1000;

export async function getServerOutboundIp(options?: {
  forceRefresh?: boolean;
}): Promise<string | null> {
  if (
    process.env.NODE_ENV === 'test' ||
    process.execArgv.includes('--test') ||
    process.argv.includes('--test')
  ) {
    return null;
  }

  const now = Date.now();
  if (
    !options?.forceRefresh &&
    cachedOutboundIp &&
    now - cachedOutboundIp.checkedAt < OUTBOUND_IP_CACHE_TTL_MS
  ) {
    return cachedOutboundIp.value;
  }

  try {
    const reqInit: RequestInit = {
      method: 'GET',
      headers: { Accept: 'application/json' },
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      reqInit.signal = AbortSignal.timeout(2500);
    }
    const resp = await fetch('https://api.ipify.org?format=json', reqInit);
    if (!resp.ok) {
      cachedOutboundIp = { value: null, checkedAt: now };
      return null;
    }
    const json = (await resp.json().catch(() => null)) as { ip?: unknown } | null;
    const ip = typeof json?.ip === 'string' ? json.ip.trim() : '';
    const validIp = /^[0-9a-fA-F:.]{7,45}$/.test(ip) ? ip : null;
    cachedOutboundIp = { value: validIp, checkedAt: now };
    return validIp;
  } catch {
    cachedOutboundIp = { value: null, checkedAt: now };
    return null;
  }
}

export function getDigiflazzConfigStatus(): DigiflazzConfigStatus {
  const username = process.env.DIGIFLAZZ_USERNAME?.trim() || '';
  const apiKey = process.env.DIGIFLAZZ_API_KEY?.trim() || '';
  const testingMode = process.env.DIGIFLAZZ_TESTING === 'true';
  const webhookSecretConfigured = Boolean(process.env.DIGIFLAZZ_WEBHOOK_SECRET?.trim());
  const configured = Boolean(username && apiKey);

  return {
    configured,
    usernameMasked: username ? maskUsername(username) : null,
    testingMode,
    webhookSecretConfigured,
    status: !configured ? 'NOT_CONFIGURED' : testingMode ? 'SANDBOX' : 'CONFIGURED',
    apiBaseUrl: 'https://api.digiflazz.com/v1',
    requiredEnvVars: [
      'DIGIFLAZZ_USERNAME',
      'DIGIFLAZZ_API_KEY',
      'DIGIFLAZZ_WEBHOOK_SECRET',
      'DIGIFLAZZ_TESTING',
    ],
    message: !configured
      ? 'Integrasi Digiflazz belum dikonfigurasi (DIGIFLAZZ_USERNAME dan DIGIFLAZZ_API_KEY belum disetel).'
      : testingMode
        ? 'Digiflazz aktif dalam mode TESTING (DIGIFLAZZ_TESTING=true).'
        : 'Digiflazz Buyer API aktif.',
  };
}

export function generateDigiflazzSign(
  username: string,
  apiKey: string,
  suffix: string
): string {
  return crypto
    .createHash('md5')
    .update(`${username}${apiKey}${suffix}`)
    .digest('hex');
}

export function verifyDigiflazzWebhookSignature(
  rawBody: Buffer | string | undefined,
  signatureHeader: string | undefined
): {
  valid: boolean;
  reason?: string;
} {
  const secret = process.env.DIGIFLAZZ_WEBHOOK_SECRET?.trim() || '';
  if (!secret) {
    return { valid: false, reason: 'digiflazz_webhook_secret_not_configured' };
  }
  if (!rawBody || !signatureHeader) {
    return { valid: false, reason: 'missing_body_or_signature' };
  }

  const trimmedSig = signatureHeader.trim().toLowerCase();
  const bodyBuf = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;

  let algo: 'sha1' | 'sha256' = 'sha1';
  let expectedPrefix = 'sha1=';
  let receivedDigest = trimmedSig;

  if (trimmedSig.startsWith('sha256=')) {
    algo = 'sha256';
    expectedPrefix = 'sha256=';
    receivedDigest = trimmedSig.slice('sha256='.length);
  } else if (trimmedSig.startsWith('sha1=')) {
    algo = 'sha1';
    expectedPrefix = 'sha1=';
    receivedDigest = trimmedSig.slice('sha1='.length);
  } else {
    expectedPrefix = '';
  }

  const computedDigest = crypto
    .createHmac(algo, secret)
    .update(bodyBuf)
    .digest('hex')
    .toLowerCase();

  const a = Buffer.from(`${expectedPrefix}${computedDigest}`, 'utf8');
  const b = Buffer.from(`${expectedPrefix}${receivedDigest}`, 'utf8');
  if (a.length !== b.length) {
    return { valid: false, reason: 'signature_length_mismatch' };
  }

  const ok = crypto.timingSafeEqual(a, b);
  return ok ? { valid: true } : { valid: false, reason: 'invalid_hmac_signature' };
}

export async function getActiveDefaultDigitalMarkup(db: DbInstance): Promise<number> {
  const rows = await db
    .select()
    .from(digitalMarkupSettings)
    .where(
      and(
        eq(digitalMarkupSettings.settingKey, 'default_unit_markup'),
        eq(digitalMarkupSettings.isActive, true)
      )
    )
    .limit(1);

  if (rows.length === 0) return DEFAULT_DIGITAL_MARKUP_IDR;
  const val = Number(rows[0].markupAmount);
  return Number.isFinite(val) && val >= 0 ? Math.round(val) : DEFAULT_DIGITAL_MARKUP_IDR;
}

export interface DigiflazzPriceListRawItem {
  product_name?: string;
  category?: string;
  brand?: string;
  type?: string;
  seller_name?: string;
  price?: number | string;
  buyer_sku_code?: string;
  buyer_product_status?: boolean;
  seller_product_status?: boolean;
  unlimited_stock?: boolean;
  stock?: number | string | null;
  multi?: boolean;
  start_cut_off?: string;
  end_cut_off?: string;
  desc?: string;
}

export async function syncDigiflazzPriceList(
  db: DbInstance,
  options?: {
    triggerType?: 'manual' | 'scheduled';
    triggeredByUserId?: string | null;
    fetchFn?: typeof fetch;
  }
): Promise<{
  ok: boolean;
  notConfigured?: boolean;
  syncLogId: string;
  totalFetched: number;
  upsertedCount: number;
  disabledCount: number;
  cutoffCount: number;
  message: string;
}> {
  const startedMs = Date.now();
  const startedIso = new Date().toISOString();
  const syncLogId = crypto.randomUUID();
  const triggerType = options?.triggerType ?? 'manual';

  await db.insert(digitalCatalogSyncLogs).values({
    id: syncLogId,
    triggerType,
    triggeredByUserId: options?.triggeredByUserId ?? null,
    status: 'STARTED',
    totalFetched: 0,
    upsertedCount: 0,
    disabledCount: 0,
    cutoffCount: 0,
    startedAt: startedIso,
  });

  const failAndLog = async (errMsg: string, extra?: { notConfigured?: boolean }) => {
    try {
      await db
        .update(digitalCatalogSyncLogs)
        .set({
          status: extra?.notConfigured ? 'NOT_CONFIGURED' : 'FAILED',
          errorMessage: errMsg.slice(0, 1000),
          durationMs: Date.now() - startedMs,
          completedAt: new Date().toISOString(),
        })
        .where(eq(digitalCatalogSyncLogs.id, syncLogId));
    } catch {
      // Preserve error payload return even if sync log update fails
    }

    return {
      ok: false,
      ...(extra?.notConfigured ? { notConfigured: true } : {}),
      syncLogId,
      totalFetched: 0,
      upsertedCount: 0,
      disabledCount: 0,
      cutoffCount: 0,
      message: extra?.notConfigured ? errMsg : `Sinkronisasi Digiflazz gagal: ${errMsg}`,
    };
  };

  const config = getDigiflazzConfigStatus();
  if (!config.configured) {
    return failAndLog(config.message, { notConfigured: true });
  }

  const username = process.env.DIGIFLAZZ_USERNAME!.trim();
  const apiKey = process.env.DIGIFLAZZ_API_KEY!.trim();
  const sign = generateDigiflazzSign(username, apiKey, 'pricelist');
  const fetchImpl = options?.fetchFn ?? fetch;

  let rawResponse: Record<string, unknown> = {};
  try {
    const requestInit: RequestInit = {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        cmd: 'prepaid',
        username,
        sign,
      }),
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      requestInit.signal = AbortSignal.timeout(25000);
    }

    const resp = await fetchImpl(`${config.apiBaseUrl}/price-list`, requestInit);
    const rawText = await resp.text();
    try {
      rawResponse = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      return failAndLog(
        `Digiflazz price-list mengembalikan respons non-JSON (HTTP ${resp.status}): ${rawText.slice(0, 160)}`
      );
    }

    if (!resp.ok || !Array.isArray(rawResponse.data)) {
      const dataObj =
        rawResponse.data && !Array.isArray(rawResponse.data)
          ? (rawResponse.data as Record<string, unknown>)
          : {};
      const rc = dataObj.rc !== undefined ? String(dataObj.rc).trim() : '';
      const rawMsg = String(
        dataObj.message ||
          rawResponse.message ||
          `Digiflazz price-list HTTP ${resp.status}`
      );
      let hint = '';
      if (rc === '45' || /ip anda tidak kami kenali|whitelist/i.test(rawMsg)) {
        const inlineIpMatch = rawMsg.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/);
        const detectedIp =
          inlineIpMatch?.[0] ?? (!options?.fetchFn ? await getServerOutboundIp() : null);
        hint = detectedIp
          ? ` IP keluar server terdeteksi: ${detectedIp}. Daftarkan IP ini ke Whitelist IP Buyer API di dashboard Digiflazz (Atur Koneksi -> Buyer API -> IP Whitelist).`
          : ' Pastikan IP keluar (outbound IP) server sudah ditambahkan ke Whitelist IP Buyer API di dashboard Digiflazz (Atur Koneksi -> Buyer API).';
      } else if (rc === '41' || /signature/i.test(rawMsg)) {
        hint =
          ' Periksa kecocokan DIGIFLAZZ_USERNAME dan DIGIFLAZZ_API_KEY (Development vs Production Key) pada secret server.';
      } else if (rc === '83' || resp.status === 429 || /limit|tunggu/i.test(rawMsg)) {
        hint =
          ' Digiflazz membatasi frekuensi cek daftar harga. Tunggu beberapa menit sebelum mencoba lagi.';
      }
      const errMsg = `${rc ? `[RC ${rc}] ` : ''}${rawMsg}${hint}`;
      return failAndLog(errMsg);
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Koneksi ke Digiflazz API gagal.';
    return failAndLog(errMsg);
  }

  try {
    const items = rawResponse.data as DigiflazzPriceListRawItem[];
    const defaultMarkup = await getActiveDefaultDigitalMarkup(db);

    // Ensure baseline 4 categories exist idempotently so foreign keys never fail
    for (const cat of DIGITAL_STORE_CATEGORIES) {
      await db
        .insert(digitalProductCategories)
        .values({
          id: `dcat_${cat.slug}`,
          slug: cat.slug,
          name: cat.name,
          description: cat.description,
          iconKey: cat.iconKey,
          sortOrder: cat.sortOrder,
          isActive: true,
        })
        .onConflictDoNothing();
    }

    const categoryRows = await db.select().from(digitalProductCategories);
    const categoryIdBySlug = new Map<DigitalCategorySlug, string>();
    for (const row of categoryRows) {
      categoryIdBySlug.set(row.slug as DigitalCategorySlug, row.id);
    }

    const existingRows = await db.select().from(digitalProducts);
    const existingBySku = new Map(existingRows.map((r) => [r.buyerSkuCode, r]));

    // Deduplicate incoming SKUs safely (last entry wins) so UNIQUE(buyer_sku_code) never fails
    const dedupedBySku = new Map<string, DigiflazzPriceListRawItem>();
    for (const raw of items) {
      const sku = String(raw.buyer_sku_code ?? '').trim();
      if (!sku) continue;
      dedupedBySku.set(sku, raw);
    }

    const syncedAt = new Date().toISOString();
    const seenSkus = new Set<string>();
    let upsertedCount = 0;
    let cutoffCount = 0;

    const toInsertProducts: Array<typeof digitalProducts.$inferInsert> = [];
    const toUpdateProducts: Array<{
      id: string;
      values: Partial<typeof digitalProducts.$inferInsert>;
    }> = [];
    const unchangedProductIds: string[] = [];
    const toInsertSnapshots: Array<typeof digitalProductPriceSnapshots.$inferInsert> = [];

    for (const [sku, raw] of dedupedBySku.entries()) {
      const productName = String(raw.product_name ?? '').trim();
      const brand = String(raw.brand ?? '').trim().toUpperCase();
      const basePrice = Math.round(Number(raw.price ?? 0));
      const categorySlug = mapDigiflazzCategoryToStoreSlug(raw.category, productName);

      if (!productName || !brand || !categorySlug) continue;
      if (!Number.isFinite(basePrice) || basePrice <= 0) continue;

      const categoryId = categoryIdBySlug.get(categorySlug);
      if (!categoryId) continue;

      seenSkus.add(sku);
      const buyerStatus = Boolean(raw.buyer_product_status);
      const sellerStatus = Boolean(raw.seller_product_status);
      const unlimitedStock = raw.unlimited_stock === undefined ? true : Boolean(raw.unlimited_stock);
      const stock =
        raw.stock !== undefined && raw.stock !== null && Number.isFinite(Number(raw.stock))
          ? Math.max(0, Math.round(Number(raw.stock)))
          : null;
      const multi = Boolean(raw.multi);
      const startCutOff = raw.start_cut_off ? String(raw.start_cut_off).trim() : null;
      const endCutOff = raw.end_cut_off ? String(raw.end_cut_off).trim() : null;
      const description = raw.desc ? String(raw.desc).trim() : null;
      const requiresZoneId = inferGameRequiresZoneId(brand, description);

      if (isProductInCutOff({ startCutOff, endCutOff })) {
        cutoffCount += 1;
      }

      const sellingPrice = basePrice + defaultMarkup;
      const rawHash = crypto
        .createHash('sha256')
        .update(
          JSON.stringify({
            sku,
            productName,
            brand,
            basePrice,
            defaultMarkup,
            buyerStatus,
            sellerStatus,
            unlimitedStock,
            stock,
            startCutOff,
            endCutOff,
          })
        )
        .digest('hex');

      const prev = existingBySku.get(sku);
      let productId: string;

      if (prev) {
        productId = prev.id;
        if (prev.rawHash === rawHash && prev.markupAmount === defaultMarkup) {
          unchangedProductIds.push(prev.id);
        } else {
          toUpdateProducts.push({
            id: prev.id,
            values: {
              categoryId,
              categorySlug,
              productName,
              brand,
              typeName: raw.type ? String(raw.type).trim() : null,
              sellerName: raw.seller_name ? String(raw.seller_name).trim() : null,
              basePrice,
              markupAmount: defaultMarkup,
              sellingPrice,
              buyerProductStatus: buyerStatus,
              sellerProductStatus: sellerStatus,
              unlimitedStock,
              stock,
              multi,
              startCutOff,
              endCutOff,
              description,
              requiresZoneId,
              inputSchemaJson: JSON.stringify({ requiresZoneId }),
              lastSyncedAt: syncedAt,
              rawHash,
              updatedAt: syncedAt,
            },
          });
        }
      } else {
        productId = crypto.randomUUID();
        toInsertProducts.push({
          id: productId,
          categoryId,
          categorySlug,
          buyerSkuCode: sku,
          productName,
          brand,
          typeName: raw.type ? String(raw.type).trim() : null,
          sellerName: raw.seller_name ? String(raw.seller_name).trim() : null,
          basePrice,
          markupAmount: defaultMarkup,
          sellingPrice,
          buyerProductStatus: buyerStatus,
          sellerProductStatus: sellerStatus,
          isAdminEnabled: true,
          unlimitedStock,
          stock,
          multi,
          startCutOff,
          endCutOff,
          description,
          requiresZoneId,
          inputSchemaJson: JSON.stringify({ requiresZoneId }),
          lastSyncedAt: syncedAt,
          rawHash,
          createdAt: syncedAt,
          updatedAt: syncedAt,
        });
      }

      upsertedCount += 1;

      const priceOrStatusChanged =
        !prev ||
        prev.basePrice !== basePrice ||
        prev.sellingPrice !== sellingPrice ||
        Boolean(prev.buyerProductStatus) !== buyerStatus ||
        Boolean(prev.sellerProductStatus) !== sellerStatus;

      if (priceOrStatusChanged) {
        toInsertSnapshots.push({
          id: crypto.randomUUID(),
          digitalProductId: productId,
          buyerSkuCode: sku,
          basePrice,
          markupAmount: defaultMarkup,
          sellingPrice,
          buyerProductStatus: buyerStatus,
          sellerProductStatus: sellerStatus,
          syncLogId,
          capturedAt: syncedAt,
        });
      }
    }

    // Batch insert new products (25 rows * 25 cols = 625 vars per statement, safely under SQLite 999 var limit)
    const PRODUCT_INSERT_CHUNK = 25;
    const insertStatements: any[] = [];
    for (let i = 0; i < toInsertProducts.length; i += PRODUCT_INSERT_CHUNK) {
      const chunk = toInsertProducts.slice(i, i + PRODUCT_INSERT_CHUNK);
      insertStatements.push(db.insert(digitalProducts).values(chunk));
    }
    for (let i = 0; i < insertStatements.length; i += 10) {
      const batchSlice = insertStatements.slice(i, i + 10);
      await db.batch(batchSlice as [any, ...any[]]);
    }

    // Batch update modified products in chunks of 50 statements per Turso HTTP round-trip
    const UPDATE_BATCH_CHUNK = 50;
    for (let i = 0; i < toUpdateProducts.length; i += UPDATE_BATCH_CHUNK) {
      const chunk = toUpdateProducts.slice(i, i + UPDATE_BATCH_CHUNK);
      const stmts = chunk.map((u) =>
        db.update(digitalProducts).set(u.values).where(eq(digitalProducts.id, u.id))
      );
      await db.batch(stmts as [any, ...any[]]);
    }

    // Batch touch lastSyncedAt on unchanged rows in chunks of 100 IDs
    const ID_CHUNK = 100;
    for (let i = 0; i < unchangedProductIds.length; i += ID_CHUNK) {
      const idSlice = unchangedProductIds.slice(i, i + ID_CHUNK);
      await db
        .update(digitalProducts)
        .set({ lastSyncedAt: syncedAt })
        .where(inArray(digitalProducts.id, idSlice));
    }

    // Batch insert price/status snapshots (80 rows * 10 cols = 800 vars per statement)
    const SNAP_INSERT_CHUNK = 80;
    const snapStatements: any[] = [];
    for (let i = 0; i < toInsertSnapshots.length; i += SNAP_INSERT_CHUNK) {
      const chunk = toInsertSnapshots.slice(i, i + SNAP_INSERT_CHUNK);
      snapStatements.push(db.insert(digitalProductPriceSnapshots).values(chunk));
    }
    for (let i = 0; i < snapStatements.length; i += 10) {
      const batchSlice = snapStatements.slice(i, i + 10);
      await db.batch(batchSlice as [any, ...any[]]);
    }

    // Disable SKUs missing from the latest Digiflazz price list using safe chunked ID updates
    const missingOldIds = existingRows
      .filter((r) => !seenSkus.has(r.buyerSkuCode) && (r.buyerProductStatus || r.sellerProductStatus))
      .map((r) => r.id);
    const disabledCount = missingOldIds.length;
    for (let i = 0; i < missingOldIds.length; i += ID_CHUNK) {
      const idSlice = missingOldIds.slice(i, i + ID_CHUNK);
      await db
        .update(digitalProducts)
        .set({
          buyerProductStatus: false,
          sellerProductStatus: false,
          lastSyncedAt: syncedAt,
          updatedAt: syncedAt,
        })
        .where(inArray(digitalProducts.id, idSlice));
    }

    const completedIso = new Date().toISOString();
    await db
      .update(digitalCatalogSyncLogs)
      .set({
        status: 'SUCCESS',
        totalFetched: items.length,
        upsertedCount,
        disabledCount,
        cutoffCount,
        durationMs: Date.now() - startedMs,
        completedAt: completedIso,
      })
      .where(eq(digitalCatalogSyncLogs.id, syncLogId));

    await recordActivityEvent(db, {
      userId: options?.triggeredByUserId ?? null,
      activityType: 'digital_catalog_synced',
      category: 'catalog',
      entityType: 'digital_catalog_sync_log',
      entityId: syncLogId,
      metadata: {
        triggerType,
        totalFetched: items.length,
        upsertedCount,
        disabledCount,
        cutoffCount,
      },
    });

    return {
      ok: true,
      syncLogId,
      totalFetched: items.length,
      upsertedCount,
      disabledCount,
      cutoffCount,
      message: `Sinkronisasi selesai: ${upsertedCount} produk kategori Digital Store diproses dari ${items.length} SKU Digiflazz (${cutoffCount} sedang cut-off).`,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? err.message
        : 'Gagal menyimpan hasil sinkronisasi Digiflazz ke database.';
    return failAndLog(errMsg);
  }
}

export async function recalculateDigitalCatalogSellingPrices(
  db: DbInstance,
  newMarkupAmount: number
): Promise<number> {
  const nowIso = new Date().toISOString();
  const safeMarkup = Math.max(0, Math.round(newMarkupAmount));
  const toChangeRows = await db
    .select({ id: digitalProducts.id })
    .from(digitalProducts)
    .where(
      sql`${digitalProducts.markupAmount} != ${safeMarkup} OR ${digitalProducts.sellingPrice} != (${digitalProducts.basePrice} + ${safeMarkup})`
    );

  if (toChangeRows.length === 0) return 0;

  await db.update(digitalProducts).set({
    markupAmount: safeMarkup,
    sellingPrice: sql`${digitalProducts.basePrice} + ${safeMarkup}`,
    updatedAt: nowIso,
  });

  return toChangeRows.length;
}

export function normalizeDigiflazzStatus(rawStatus: unknown): 'SUCCESS' | 'PENDING' | 'FAILED' {
  const s = String(rawStatus ?? '').trim().toLowerCase();
  if (s === 'sukses' || s === 'success') return 'SUCCESS';
  if (s === 'gagal' || s === 'failed') return 'FAILED';
  return 'PENDING';
}

export async function applyDigiflazzOutcomeToOrder(
  db: DbInstance,
  order: typeof digitalOrders.$inferSelect,
  outcome: {
    providerStatus: 'SUCCESS' | 'PENDING' | 'FAILED';
    rc?: string | null;
    message?: string | null;
    serialNumber?: string | null;
    providerPrice?: number | null;
    source: 'topup_response' | 'status_check' | 'webhook';
  },
  notifyTransports?: CommunicationTransports
): Promise<DigitalOrderStatus> {
  const nowIso = new Date().toISOString();
  const currentStatus = order.status as DigitalOrderStatus;

  if (outcome.providerStatus === 'SUCCESS') {
    if (currentStatus !== 'SUCCESS') {
      const nextStatus: DigitalOrderStatus = canTransitionDigitalOrderStatus(currentStatus, 'SUCCESS')
        ? 'SUCCESS'
        : 'SUCCESS';

      await db
        .update(digitalOrders)
        .set({
          status: nextStatus,
          fulfillmentStatus: 'DELIVERED',
          serialNumber: outcome.serialNumber ?? order.serialNumber ?? null,
          failureReason: null,
          reconciledAt: nowIso,
          updatedAt: nowIso,
        })
        .where(eq(digitalOrders.id, order.id));

      await db.insert(digitalOrderStatusHistory).values({
        id: crypto.randomUUID(),
        digitalOrderId: order.id,
        fromStatus: currentStatus,
        toStatus: nextStatus,
        actorType: 'digiflazz',
        notes: `Transaksi Digiflazz sukses (${outcome.source})${outcome.serialNumber ? ` — SN: ${outcome.serialNumber}` : ''}.`,
        createdAt: nowIso,
      });

      await db.insert(digitalTransactionAuditLogs).values({
        id: crypto.randomUUID(),
        digitalOrderId: order.id,
        entityType: 'digiflazz_transaction',
        entityId: order.digiflazzRefId,
        action: 'digiflazz_topup_success',
        afterJson: JSON.stringify(
          sanitizeActivityMetadata({
            source: outcome.source,
            rc: outcome.rc,
            serialNumber: outcome.serialNumber,
          })
        ),
        createdAt: nowIso,
      });

      if (order.userId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: order.userId,
          category: 'order',
          notificationType: 'digital_order_success',
          title: `Pesanan Digital ${order.orderNumber} Berhasil`,
          message: `${order.productName} untuk ${order.customerNoMasked} telah diproses${outcome.serialNumber ? `. SN/Token: ${outcome.serialNumber}` : '.'}`,
          relatedEntityType: 'digital_order',
          relatedRecordId: order.id,
          priority: 'normal',
          idempotencyKey: `digital_order_success:${order.id}`,
          transports: notifyTransports,
        });
      }

      await recordActivityEvent(db, {
        userId: order.userId,
        actorRole: order.buyerRoleCode,
        activityType: 'digital_order_fulfilled',
        category: 'commerce',
        entityType: 'digital_order',
        entityId: order.id,
        metadata: {
          orderNumber: order.orderNumber,
          buyerSkuCode: order.buyerSkuCode,
          grossAmount: order.grossAmount,
        },
      });
    }
    return 'SUCCESS';
  }

  if (outcome.providerStatus === 'FAILED') {
    if (currentStatus !== 'FAILED' && currentStatus !== 'SUCCESS') {
      await db
        .update(digitalOrders)
        .set({
          status: 'FAILED',
          fulfillmentStatus: 'FAILED',
          failureReason: outcome.message || outcome.rc || 'Transaksi ditolak atau gagal oleh Digiflazz.',
          updatedAt: nowIso,
        })
        .where(eq(digitalOrders.id, order.id));

      await db.insert(digitalOrderStatusHistory).values({
        id: crypto.randomUUID(),
        digitalOrderId: order.id,
        fromStatus: currentStatus,
        toStatus: 'FAILED',
        actorType: 'digiflazz',
        notes: `Transaksi Digiflazz gagal (${outcome.source}): ${outcome.message || outcome.rc || 'Unknown error'}`,
        createdAt: nowIso,
      });

      if (order.userId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: order.userId,
          category: 'order',
          notificationType: 'digital_order_failed',
          title: `Pesanan Digital ${order.orderNumber} Gagal`,
          message: `Pemrosesan ${order.productName} gagal (${outcome.message || 'kesalahan provider'}). Silakan hubungi admin untuk tindak lanjut atau refund.`,
          relatedEntityType: 'digital_order',
          relatedRecordId: order.id,
          priority: 'high',
          idempotencyKey: `digital_order_failed:${order.id}`,
          transports: notifyTransports,
        });
      }

      await notifyAdminsDirectInAppOnly(db, {
        category: 'order',
        notificationType: 'digital_order_failed_admin',
        title: `Transaksi Digital Gagal — ${order.orderNumber}`,
        message: `${order.productName} (${order.buyerSkuCode}) gagal di Digiflazz setelah pembayaran terverifikasi. Perlu tinjauan/refund admin.`,
        relatedEntityType: 'digital_order',
        relatedRecordId: order.id,
        priority: 'high',
      });
    }
    return 'FAILED';
  }

  // PENDING stays PROCESSING
  if (currentStatus !== 'PROCESSING' && currentStatus !== 'SUCCESS' && currentStatus !== 'FAILED') {
    await db
      .update(digitalOrders)
      .set({
        status: 'PROCESSING',
        fulfillmentStatus: 'PROCESSING',
        updatedAt: nowIso,
      })
      .where(eq(digitalOrders.id, order.id));
  }
  return 'PROCESSING';
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(msg);
}

/**
 * Executes prepaid topup to Digiflazz ONLY AFTER verified Midtrans payment.
 * Strictly idempotent: enforces a unique `digiflazz_transactions` row per order & `ref_id`.
 * Never automatically re-purchases an order that already has a PENDING, TIMEOUT, or SUCCESS attempt.
 */
export async function sendDigiflazzTopup(
  db: DbInstance,
  digitalOrderId: string,
  options?: {
    fetchFn?: typeof fetch;
    notifyTransports?: CommunicationTransports;
  }
): Promise<{
  ok: boolean;
  idempotentSkip?: boolean;
  notConfigured?: boolean;
  providerStatus: string;
  orderStatus: DigitalOrderStatus;
  refId: string;
  serialNumber?: string | null;
  message: string;
}> {
  const orderRows = await db
    .select()
    .from(digitalOrders)
    .where(eq(digitalOrders.id, digitalOrderId))
    .limit(1);

  if (orderRows.length === 0) {
    throw new Error('Pesanan digital tidak ditemukan.');
  }
  const order = orderRows[0];

  if (order.paymentStatus !== 'VERIFIED') {
    return {
      ok: false,
      providerStatus: 'BLOCKED_UNPAID',
      orderStatus: order.status as DigitalOrderStatus,
      refId: order.digiflazzRefId,
      message: 'Topup Digiflazz ditolak: pembayaran Midtrans belum terverifikasi.',
    };
  }

  if (order.status === 'SUCCESS' || order.fulfillmentStatus === 'DELIVERED') {
    return {
      ok: true,
      idempotentSkip: true,
      providerStatus: 'SUCCESS',
      orderStatus: 'SUCCESS',
      refId: order.digiflazzRefId,
      serialNumber: order.serialNumber,
      message: 'Pesanan digital sudah berhasil diproses sebelumnya.',
    };
  }

  // Check if a Digiflazz execution record already exists for this order
  const existingTxRows = await db
    .select()
    .from(digiflazzTransactions)
    .where(eq(digiflazzTransactions.digitalOrderId, order.id))
    .limit(1);

  if (existingTxRows.length > 0) {
    const existingTx = existingTxRows[0];
    if (existingTx.providerStatus === 'SUCCESS') {
      await applyDigiflazzOutcomeToOrder(
        db,
        order,
        {
          providerStatus: 'SUCCESS',
          rc: existingTx.rc,
          message: existingTx.message,
          serialNumber: existingTx.serialNumber,
          providerPrice: existingTx.providerPrice,
          source: 'topup_response',
        },
        options?.notifyTransports
      );
      return {
        ok: true,
        idempotentSkip: true,
        providerStatus: 'SUCCESS',
        orderStatus: 'SUCCESS',
        refId: existingTx.refId,
        serialNumber: existingTx.serialNumber,
        message: 'Topup Digiflazz sudah sukses (idempotent).',
      };
    }

    return {
      ok: true,
      idempotentSkip: true,
      providerStatus: existingTx.providerStatus,
      orderStatus: order.status as DigitalOrderStatus,
      refId: existingTx.refId,
      serialNumber: existingTx.serialNumber,
      message:
        'Transaksi Digiflazz untuk pesanan ini sudah pernah dikirim dengan ref_id yang sama; dilarang melakukan pembelian ulang otomatis.',
    };
  }

  const nowIso = new Date().toISOString();
  const txId = crypto.randomUUID();

  // Atomic single-execution lock via UNIQUE(digital_order_id) & UNIQUE(ref_id)
  try {
    await db.insert(digiflazzTransactions).values({
      id: txId,
      digitalOrderId: order.id,
      refId: order.digiflazzRefId,
      buyerSkuCode: order.buyerSkuCode,
      customerNo: order.customerNo,
      requestCount: 1,
      providerStatus: 'PENDING',
      lastStatusCheckAt: nowIso,
      rawRequestSummaryJson: JSON.stringify({
        buyer_sku_code: order.buyerSkuCode,
        customer_no_masked: order.customerNoMasked,
        ref_id: order.digiflazzRefId,
      }),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: true,
        idempotentSkip: true,
        providerStatus: 'PENDING',
        orderStatus: order.status as DigitalOrderStatus,
        refId: order.digiflazzRefId,
        message: 'Permintaan topup duplikat dicegah oleh kunci idempotensi database.',
      };
    }
    throw err;
  }

  // Transition order to PROCESSING
  if (order.status !== 'PROCESSING') {
    await db
      .update(digitalOrders)
      .set({
        status: 'PROCESSING',
        fulfillmentStatus: 'PROCESSING',
        updatedAt: nowIso,
      })
      .where(eq(digitalOrders.id, order.id));

    await db.insert(digitalOrderStatusHistory).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      fromStatus: order.status,
      toStatus: 'PROCESSING',
      actorType: 'system',
      notes: `Mengirim transaksi topup ke Digiflazz (ref_id: ${order.digiflazzRefId}).`,
      createdAt: nowIso,
    });
  }

  const config = getDigiflazzConfigStatus();
  if (!config.configured) {
    const errIso = new Date().toISOString();
    await db
      .update(digiflazzTransactions)
      .set({
        providerStatus: 'NOT_CONFIGURED',
        lastError: config.message,
        updatedAt: errIso,
      })
      .where(eq(digiflazzTransactions.id, txId));

    await db
      .update(digitalOrders)
      .set({
        status: 'MANUAL_REVIEW',
        fulfillmentStatus: 'MANUAL_REVIEW',
        failureReason: 'Pembayaran terverifikasi, namun integrasi Digiflazz belum dikonfigurasi.',
        updatedAt: errIso,
      })
      .where(eq(digitalOrders.id, order.id));

    await db.insert(digitalOrderStatusHistory).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      fromStatus: 'PROCESSING',
      toStatus: 'MANUAL_REVIEW',
      actorType: 'system',
      notes: 'Kredensial Digiflazz belum disetel; dialihkan ke Manual Review Admin.',
      createdAt: errIso,
    });

    await notifyAdminsDirectInAppOnly(db, {
      category: 'order',
      notificationType: 'digital_order_manual_review',
      title: `Manual Review Digiflazz — ${order.orderNumber}`,
      message: `Pembayaran Midtrans terverifikasi untuk ${order.productName}, tetapi kredensial Digiflazz belum dikonfigurasi.`,
      relatedEntityType: 'digital_order',
      relatedRecordId: order.id,
      priority: 'critical',
    });

    return {
      ok: false,
      notConfigured: true,
      providerStatus: 'NOT_CONFIGURED',
      orderStatus: 'MANUAL_REVIEW',
      refId: order.digiflazzRefId,
      message: config.message,
    };
  }

  const username = process.env.DIGIFLAZZ_USERNAME!.trim();
  const apiKey = process.env.DIGIFLAZZ_API_KEY!.trim();
  const sign = generateDigiflazzSign(username, apiKey, order.digiflazzRefId);
  const fetchImpl = options?.fetchFn ?? fetch;

  const requestBody: Record<string, unknown> = {
    username,
    buyer_sku_code: order.buyerSkuCode,
    customer_no: order.customerNo,
    ref_id: order.digiflazzRefId,
    sign,
  };
  if (config.testingMode) {
    requestBody.testing = true;
  }

  let dataObj: Record<string, unknown> | null = null;
  try {
    const resp = await fetchImpl(`${config.apiBaseUrl}/transaction`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    const parsed = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    if (!resp.ok || !parsed || typeof parsed.data !== 'object' || parsed.data === null) {
      throw new Error(
        String(
          (parsed?.data as Record<string, unknown> | undefined)?.message ||
            parsed?.message ||
            `Digiflazz HTTP ${resp.status}`
        )
      );
    }
    dataObj = parsed.data as Record<string, unknown>;
  } catch (err) {
    const timeoutMsg = err instanceof Error ? err.message : 'Timeout saat menghubungi Digiflazz API.';
    const errIso = new Date().toISOString();

    await db
      .update(digiflazzTransactions)
      .set({
        providerStatus: 'TIMEOUT',
        lastError: timeoutMsg,
        updatedAt: errIso,
      })
      .where(eq(digiflazzTransactions.id, txId));

    await db
      .update(digitalOrders)
      .set({
        status: 'MANUAL_REVIEW',
        fulfillmentStatus: 'MANUAL_REVIEW',
        failureReason: `Timeout provider: ${timeoutMsg}. Cek status menggunakan ref_id yang sama.`,
        updatedAt: errIso,
      })
      .where(eq(digitalOrders.id, order.id));

    await db.insert(digitalOrderStatusHistory).values({
      id: crypto.randomUUID(),
      digitalOrderId: order.id,
      fromStatus: 'PROCESSING',
      toStatus: 'MANUAL_REVIEW',
      actorType: 'system',
      notes: `Timeout Digiflazz (${timeoutMsg}). Tidak dilakukan pembelian ulang otomatis; ref_id dipertahankan.`,
      createdAt: errIso,
    });

    await notifyAdminsDirectInAppOnly(db, {
      category: 'order',
      notificationType: 'digital_order_timeout',
      title: `Timeout Digiflazz — ${order.orderNumber}`,
      message: `Permintaan topup timeout untuk ref_id ${order.digiflazzRefId}. Gunakan Cek Status pada Manual Review.`,
      relatedEntityType: 'digital_order',
      relatedRecordId: order.id,
      priority: 'high',
    });

    return {
      ok: false,
      providerStatus: 'TIMEOUT',
      orderStatus: 'MANUAL_REVIEW',
      refId: order.digiflazzRefId,
      message: `Timeout menghubungi Digiflazz (${timeoutMsg}). Pesanan masuk antrean cek status dengan ref_id ${order.digiflazzRefId}.`,
    };
  }

  const normalized = normalizeDigiflazzStatus(dataObj.status);
  const rc = dataObj.rc !== undefined ? String(dataObj.rc) : null;
  const msg = dataObj.message !== undefined ? String(dataObj.message) : null;
  const sn = dataObj.sn !== undefined && dataObj.sn !== null ? String(dataObj.sn).trim() || null : null;
  const providerPrice =
    dataObj.price !== undefined && Number.isFinite(Number(dataObj.price))
      ? Math.round(Number(dataObj.price))
      : null;
  const buyerLastSaldo =
    dataObj.buyer_last_saldo !== undefined && Number.isFinite(Number(dataObj.buyer_last_saldo))
      ? Math.round(Number(dataObj.buyer_last_saldo))
      : null;

  const doneIso = new Date().toISOString();
  await db
    .update(digiflazzTransactions)
    .set({
      providerStatus: normalized,
      rc,
      message: msg,
      serialNumber: sn,
      providerPrice,
      buyerLastSaldo,
      lastError: normalized === 'FAILED' ? msg : null,
      rawResponseJson: JSON.stringify(sanitizeActivityMetadata(dataObj)),
      updatedAt: doneIso,
    })
    .where(eq(digiflazzTransactions.id, txId));

  const freshOrderRows = await db
    .select()
    .from(digitalOrders)
    .where(eq(digitalOrders.id, order.id))
    .limit(1);
  const latestOrder = freshOrderRows[0] ?? order;

  const orderStatus = await applyDigiflazzOutcomeToOrder(
    db,
    latestOrder,
    {
      providerStatus: normalized,
      rc,
      message: msg,
      serialNumber: sn,
      providerPrice,
      source: 'topup_response',
    },
    options?.notifyTransports
  );

  return {
    ok: normalized !== 'FAILED',
    providerStatus: normalized,
    orderStatus,
    refId: order.digiflazzRefId,
    serialNumber: sn,
    message: msg || `Status Digiflazz: ${normalized}`,
  };
}

const MIN_STATUS_CHECK_INTERVAL_MS = 45_000;

/**
 * Checks existing Digiflazz transaction status using the EXACT SAME `ref_id`,
 * with cooldown throttling to prevent flooding Digiflazz status endpoint.
 */
export async function checkDigiflazzTransactionStatus(
  db: DbInstance,
  digitalOrderId: string,
  options?: {
    fetchFn?: typeof fetch;
    notifyTransports?: CommunicationTransports;
    bypassCooldown?: boolean;
    actorUserId?: string | null;
  }
): Promise<{
  ok: boolean;
  throttled?: boolean;
  providerStatus: string;
  orderStatus: DigitalOrderStatus;
  refId: string;
  serialNumber?: string | null;
  message: string;
}> {
  const orderRows = await db
    .select()
    .from(digitalOrders)
    .where(eq(digitalOrders.id, digitalOrderId))
    .limit(1);

  if (orderRows.length === 0) {
    throw new Error('Pesanan digital tidak ditemukan.');
  }
  const order = orderRows[0];

  const txRows = await db
    .select()
    .from(digiflazzTransactions)
    .where(eq(digiflazzTransactions.digitalOrderId, order.id))
    .limit(1);

  if (txRows.length === 0) {
    throw new Error(
      'Belum ada catatan transaksi Digiflazz untuk pesanan ini. Gunakan topup terlebih dahulu jika pembayaran sudah terverifikasi.'
    );
  }
  const tx = txRows[0];

  if (tx.providerStatus === 'SUCCESS') {
    const orderStatus = await applyDigiflazzOutcomeToOrder(
      db,
      order,
      {
        providerStatus: 'SUCCESS',
        rc: tx.rc,
        message: tx.message,
        serialNumber: tx.serialNumber,
        providerPrice: tx.providerPrice,
        source: 'status_check',
      },
      options?.notifyTransports
    );
    return {
      ok: true,
      providerStatus: 'SUCCESS',
      orderStatus,
      refId: tx.refId,
      serialNumber: tx.serialNumber,
      message: 'Transaksi sudah berstatus Sukses.',
    };
  }

  // Cooldown check for active PENDING transactions
  if (
    !options?.bypassCooldown &&
    tx.providerStatus === 'PENDING' &&
    tx.lastStatusCheckAt
  ) {
    const elapsed = Date.now() - new Date(tx.lastStatusCheckAt).getTime();
    if (elapsed >= 0 && elapsed < MIN_STATUS_CHECK_INTERVAL_MS) {
      const waitSec = Math.ceil((MIN_STATUS_CHECK_INTERVAL_MS - elapsed) / 1000);
      return {
        ok: false,
        throttled: true,
        providerStatus: tx.providerStatus,
        orderStatus: order.status as DigitalOrderStatus,
        refId: tx.refId,
        message: `Cek status ke Digiflazz dibatasi interval. Coba lagi dalam ${waitSec} detik.`,
      };
    }
  }

  const config = getDigiflazzConfigStatus();
  if (!config.configured) {
    return {
      ok: false,
      providerStatus: tx.providerStatus,
      orderStatus: order.status as DigitalOrderStatus,
      refId: tx.refId,
      message: config.message,
    };
  }

  const username = process.env.DIGIFLAZZ_USERNAME!.trim();
  const apiKey = process.env.DIGIFLAZZ_API_KEY!.trim();
  const sign = generateDigiflazzSign(username, apiKey, tx.refId);
  const fetchImpl = options?.fetchFn ?? fetch;

  const checkPayload: Record<string, unknown> = {
    username,
    buyer_sku_code: tx.buyerSkuCode,
    customer_no: tx.customerNo,
    ref_id: tx.refId, // STRICTLY IDENTICAL ref_id
    sign,
  };
  if (config.testingMode) {
    checkPayload.testing = true;
  }

  const nowIso = new Date().toISOString();
  const resp = await fetchImpl(`${config.apiBaseUrl}/transaction`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(checkPayload),
  });

  const parsed = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
  if (!resp.ok || !parsed || typeof parsed.data !== 'object' || parsed.data === null) {
    const errMsg = String(
      (parsed?.data as Record<string, unknown> | undefined)?.message ||
        parsed?.message ||
        `Digiflazz status check HTTP ${resp.status}`
    );
    await db
      .update(digiflazzTransactions)
      .set({
        lastStatusCheckAt: nowIso,
        requestCount: tx.requestCount + 1,
        lastError: errMsg,
        updatedAt: nowIso,
      })
      .where(eq(digiflazzTransactions.id, tx.id));

    return {
      ok: false,
      providerStatus: tx.providerStatus,
      orderStatus: order.status as DigitalOrderStatus,
      refId: tx.refId,
      message: `Cek status Digiflazz gagal: ${errMsg}`,
    };
  }

  const dataObj = parsed.data as Record<string, unknown>;
  const normalized = normalizeDigiflazzStatus(dataObj.status);
  const rc = dataObj.rc !== undefined ? String(dataObj.rc) : null;
  const msg = dataObj.message !== undefined ? String(dataObj.message) : null;
  const sn = dataObj.sn !== undefined && dataObj.sn !== null ? String(dataObj.sn).trim() || null : null;
  const providerPrice =
    dataObj.price !== undefined && Number.isFinite(Number(dataObj.price))
      ? Math.round(Number(dataObj.price))
      : null;

  await db
    .update(digiflazzTransactions)
    .set({
      providerStatus: normalized,
      rc,
      message: msg,
      serialNumber: sn,
      providerPrice,
      lastStatusCheckAt: nowIso,
      requestCount: tx.requestCount + 1,
      lastError: normalized === 'FAILED' ? msg : null,
      rawResponseJson: JSON.stringify(sanitizeActivityMetadata(dataObj)),
      updatedAt: nowIso,
    })
    .where(eq(digiflazzTransactions.id, tx.id));

  await db.insert(digitalTransactionAuditLogs).values({
    id: crypto.randomUUID(),
    digitalOrderId: order.id,
    entityType: 'digiflazz_transaction',
    entityId: tx.refId,
    action: 'digiflazz_status_checked',
    actorUserId: options?.actorUserId ?? null,
    afterJson: JSON.stringify(
      sanitizeActivityMetadata({
        refId: tx.refId,
        providerStatus: normalized,
        rc,
        serialNumber: sn,
      })
    ),
    createdAt: nowIso,
  });

  const orderStatus = await applyDigiflazzOutcomeToOrder(
    db,
    order,
    {
      providerStatus: normalized,
      rc,
      message: msg,
      serialNumber: sn,
      providerPrice,
      source: 'status_check',
    },
    options?.notifyTransports
  );

  return {
    ok: true,
    providerStatus: normalized,
    orderStatus,
    refId: tx.refId,
    serialNumber: sn,
    message: msg || `Status Digiflazz diperbarui: ${normalized}`,
  };
}

let catalogSchedulerHandle: ReturnType<typeof setInterval> | null = null;

export function startDigiflazzCatalogScheduler(): void {
  if (catalogSchedulerHandle) return;
  const intervalMin = Math.max(
    5,
    Number(process.env.DIGIFLAZZ_SYNC_INTERVAL_MINUTES || 15) || 15
  );

  // Trigger a single non-blocking initial sync shortly after startup ONLY if catalog is currently empty
  const initTimer = setTimeout(async () => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    const digiflazz = getDigiflazzConfigStatus();
    if (!turso.configured || !db || !digiflazz.configured) return;
    try {
      const existing = await db.select({ id: digitalProducts.id }).from(digitalProducts).limit(1);
      if (existing.length === 0) {
        await syncDigiflazzPriceList(db, { triggerType: 'scheduled' });
      }
    } catch {
      // Non-fatal startup sync guard
    }
  }, 4000);
  initTimer.unref();

  const timer = setInterval(async () => {
    const turso = getTursoConfigStatus();
    const db = getDb();
    const digiflazz = getDigiflazzConfigStatus();
    if (!turso.configured || !db || !digiflazz.configured) return;
    try {
      await syncDigiflazzPriceList(db, { triggerType: 'scheduled' });
    } catch {
      // Non-fatal background sync guard
    }
  }, intervalMin * 60 * 1000);
  timer.unref();
  catalogSchedulerHandle = timer;
}
