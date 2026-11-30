import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { eq } from 'drizzle-orm';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  commissionRecords,
  digitalCatalogSyncLogs,
  digitalOrders,
  digitalProducts,
  digitalProductPriceSnapshots,
  digitalTransactionAuditLogs,
  digiflazzTransactions,
  inventoryBalances,
  midtransWebhookEvents,
  notifications,
  walletLedger,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-digital-int-${process.pid}-${Date.now()}.db`);

let server: http.Server;
let baseUrl = '';
let origEnv: Record<string, string | undefined> = {};

// Simulated Digiflazz & Midtrans Sandbox call trackers
const midtransSnapCalls: Array<{ order_id: string; gross_amount: number; item_details: any[] }> = [];
const digiflazzPriceListCalls: Array<{ username: string; sign: string }> = [];
const digiflazzTxCalls: Array<{
  username: string;
  buyer_sku_code: string;
  customer_no: string;
  ref_id: string;
  sign: string;
}> = [];

type DigiflazzSimMode = 'success' | 'pending_then_success' | 'timeout_then_success' | 'fail';
let digiflazzSimMode: DigiflazzSimMode = 'success';
let priceListMode: 'normal' | 'bulk_1100' | 'rc45_ip' = 'normal';
let refIdCheckCount: Record<string, number> = {};

const customGatewayFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.toString();
  const body = init?.body ? JSON.parse(String(init.body)) : {};

  // Midtrans Snap create transaction
  if (url.includes('/snap/v1/transactions')) {
    midtransSnapCalls.push(body);
    const tok = `snap-tok-${body.transaction_details?.order_id}`;
    return new Response(
      JSON.stringify({
        token: tok,
        redirect_url: `https://app.sandbox.midtrans.com/snap/v4/redirection/${tok}`,
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Midtrans Core Status API
  if (url.includes('api.sandbox.midtrans.com/v2/') && url.endsWith('/status')) {
    const orderId = decodeURIComponent(url.split('/v2/')[1].split('/status')[0]);
    return new Response(
      JSON.stringify({
        status_code: '200',
        order_id: orderId,
        transaction_status: 'settlement',
        fraud_status: 'accept',
        gross_amount: '10500.00',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Digiflazz Price List Sync
  if (url.includes('api.digiflazz.com/v1/price-list')) {
    digiflazzPriceListCalls.push({ username: body.username, sign: body.sign });
    if (priceListMode === 'rc45_ip') {
      return new Response(
        JSON.stringify({
          data: { rc: '45', message: 'IP Anda tidak kami kenali: 34.101.10.20' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (priceListMode === 'bulk_1100') {
      const bulkItems: any[] = [];
      for (let i = 1; i <= 1150; i++) {
        bulkItems.push({
          product_name: `Pulsa Bulk ${i}`,
          category: 'Pulsa',
          brand: 'TELKOMSEL',
          type: 'Umum',
          seller_name: 'MitraBulk',
          price: 5000 + i,
          buyer_sku_code: `BULK_${i}`,
          buyer_product_status: true,
          seller_product_status: true,
          unlimited_stock: true,
        });
      }
      // Include an intentional duplicate buyer_sku_code to verify safe deduplication
      bulkItems.push({
        product_name: 'Pulsa Bulk 1 Updated',
        category: 'Pulsa',
        brand: 'TELKOMSEL',
        type: 'Umum',
        seller_name: 'MitraBulk',
        price: 5005,
        buyer_sku_code: 'BULK_1',
        buyer_product_status: true,
        seller_product_status: true,
        unlimited_stock: true,
      });
      return new Response(JSON.stringify({ data: bulkItems }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        data: [
          {
            product_name: 'Telkomsel 10.000',
            category: 'Pulsa',
            brand: 'TELKOMSEL',
            type: 'Umum',
            seller_name: 'MitraPulsa',
            price: 10000,
            buyer_sku_code: 'TSEL10',
            buyer_product_status: true,
            seller_product_status: true,
            unlimited_stock: true,
            stock: 0,
            multi: false,
            start_cut_off: '23:55',
            end_cut_off: '23:56',
            desc: 'Pulsa Telkomsel 10.000 reguler',
          },
          {
            product_name: 'Indosat Freedom Internet 10GB',
            category: 'Data',
            brand: 'INDOSAT',
            type: 'Umum',
            seller_name: 'MitraData',
            price: 30000,
            buyer_sku_code: 'ISATDATA10',
            buyer_product_status: true,
            seller_product_status: true,
            unlimited_stock: true,
            stock: 0,
            multi: false,
            start_cut_off: '',
            end_cut_off: '',
            desc: 'Kuota Indosat 10GB 30 Hari',
          },
          {
            product_name: 'Token Listrik PLN 20.000',
            category: 'PLN',
            brand: 'PLN',
            type: 'Umum',
            seller_name: 'MitraPLN',
            price: 20000,
            buyer_sku_code: 'PLN20',
            buyer_product_status: true,
            seller_product_status: true,
            unlimited_stock: true,
            stock: 0,
            multi: true,
            start_cut_off: '',
            end_cut_off: '',
            desc: 'Token listrik prabayar PLN 20.000',
          },
          {
            product_name: 'Mobile Legends 86 Diamonds',
            category: 'Games',
            brand: 'MOBILE LEGENDS',
            type: 'Umum',
            seller_name: 'MitraGame',
            price: 19500,
            buyer_sku_code: 'ML86',
            buyer_product_status: true,
            seller_product_status: true,
            unlimited_stock: false,
            stock: 50,
            multi: false,
            start_cut_off: '',
            end_cut_off: '',
            desc: 'Masukkan User ID dan Zone ID Mobile Legends',
          },
          {
            product_name: 'Telkomsel Nonaktif Seller',
            category: 'Pulsa',
            brand: 'TELKOMSEL',
            price: 5000,
            buyer_sku_code: 'TSEL5OFF',
            buyer_product_status: true,
            seller_product_status: false,
            unlimited_stock: true,
          },
          {
            product_name: 'BPJS Kesehatan Pascabayar',
            category: 'Pascabayar',
            brand: 'BPJS',
            price: 50000,
            buyer_sku_code: 'BPJS',
            buyer_product_status: true,
            seller_product_status: true,
            unlimited_stock: true,
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Digiflazz Transaction (Purchase + Check Status)
  if (url.includes('api.digiflazz.com/v1/transaction')) {
    digiflazzTxCalls.push({
      username: body.username,
      buyer_sku_code: body.buyer_sku_code,
      customer_no: body.customer_no,
      ref_id: body.ref_id,
      sign: body.sign,
    });

    const refId = String(body.ref_id);
    refIdCheckCount[refId] = (refIdCheckCount[refId] ?? 0) + 1;
    const callNo = refIdCheckCount[refId];

    if (digiflazzSimMode === 'timeout_then_success') {
      if (callNo === 1) {
        throw new Error('ETIMEDOUT simulated Digiflazz gateway timeout');
      }
      return new Response(
        JSON.stringify({
          data: {
            ref_id: refId,
            customer_no: body.customer_no,
            buyer_sku_code: body.buyer_sku_code,
            message: 'Transaksi Sukses Setelah Cek Status',
            status: 'Sukses',
            rc: '00',
            sn: `SN-RECOVERED-${refId.slice(-6)}`,
            price: 10000,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (digiflazzSimMode === 'pending_then_success') {
      if (callNo === 1) {
        return new Response(
          JSON.stringify({
            data: {
              ref_id: refId,
              customer_no: body.customer_no,
              buyer_sku_code: body.buyer_sku_code,
              message: 'Transaksi Sedang Diproses',
              status: 'Pending',
              rc: '03',
              sn: null,
              price: 20000,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            ref_id: refId,
            customer_no: body.customer_no,
            buyer_sku_code: body.buyer_sku_code,
            message: 'Transaksi Sukses',
            status: 'Sukses',
            rc: '00',
            sn: `1234-5678-9012-3456-7890`,
            price: 20000,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (digiflazzSimMode === 'fail') {
      return new Response(
        JSON.stringify({
          data: {
            ref_id: refId,
            customer_no: body.customer_no,
            buyer_sku_code: body.buyer_sku_code,
            message: 'Nomor tujuan tidak valid / gangguan operator',
            status: 'Gagal',
            rc: '42',
            sn: null,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        data: {
          ref_id: refId,
          customer_no: body.customer_no,
          buyer_sku_code: body.buyer_sku_code,
          message: 'Transaksi Sukses',
          status: 'Sukses',
          rc: '00',
          sn: `SN-OK-${refId.slice(-6)}`,
          price: 10000,
          buyer_last_saldo: 500000,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  return new Response(JSON.stringify({ error: `Unhandled test fetch URL: ${url}` }), {
    status: 500,
  });
};

function extractCookieHeader(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=[^;]+`));
  return match ? match[0] : '';
}

async function apiReq(
  route: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    cookie?: string;
  } = {}
) {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers ?? {}),
  };
  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, res, data, cookie: extractCookieHeader(res) };
}

function buildMidtransWebhookPayload(params: {
  orderId: string;
  grossAmount: number;
  statusCode?: string;
  transactionStatus?: string;
  fraudStatus?: string;
  secretKey?: string;
  transactionId?: string;
  paymentType?: string;
  feeAmount?: number;
}) {
  const statusCode = params.statusCode ?? '200';
  const grossAmountStr = `${params.grossAmount}.00`;
  const secretKey = params.secretKey ?? process.env.MIDTRANS_SERVER_KEY!;
  const signature_key = crypto
    .createHash('sha512')
    .update(`${params.orderId}${statusCode}${grossAmountStr}${secretKey}`)
    .digest('hex');

  return {
    order_id: params.orderId,
    status_code: statusCode,
    gross_amount: grossAmountStr,
    transaction_status: params.transactionStatus ?? 'settlement',
    fraud_status: params.fraudStatus ?? 'accept',
    transaction_id: params.transactionId ?? `mt-tx-${crypto.randomUUID()}`,
    payment_type: params.paymentType ?? 'qris',
    settlement_time: '2026-11-25 10:00:00',
    ...(params.feeAmount !== undefined ? { fee_amount: params.feeAmount } : {}),
    signature_key,
  };
}

describe('DGOINKS Digital Store — Full Integration Suite', () => {
  let adminCookie = '';
  let customerCookie = '';
  let customer2Cookie = '';
  let resellerCookie = '';

  before(async () => {
    origEnv = {
      TURSO_DATABASE_URL: process.env.TURSO_DATABASE_URL,
      TURSO_AUTH_TOKEN: process.env.TURSO_AUTH_TOKEN,
      MIDTRANS_SERVER_KEY: process.env.MIDTRANS_SERVER_KEY,
      MIDTRANS_CLIENT_KEY: process.env.MIDTRANS_CLIENT_KEY,
      MIDTRANS_IS_PRODUCTION: process.env.MIDTRANS_IS_PRODUCTION,
      DIGIFLAZZ_USERNAME: process.env.DIGIFLAZZ_USERNAME,
      DIGIFLAZZ_API_KEY: process.env.DIGIFLAZZ_API_KEY,
      DIGIFLAZZ_WEBHOOK_SECRET: process.env.DIGIFLAZZ_WEBHOOK_SECRET,
      DIGIFLAZZ_TESTING: process.env.DIGIFLAZZ_TESTING,
    };

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    process.env.TURSO_AUTH_TOKEN = '';
    delete process.env.MIDTRANS_SERVER_KEY;
    delete process.env.MIDTRANS_CLIENT_KEY;
    delete process.env.DIGIFLAZZ_USERNAME;
    delete process.env.DIGIFLAZZ_API_KEY;
    delete process.env.DIGIFLAZZ_WEBHOOK_SECRET;

    resetDbClientCache();
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    const boot = await bootstrapTursoDatabase();
    assert.equal(boot.connected, true);

    const app = express();
    app.use(
      express.json({
        limit: '1mb',
        verify: (req, _res, buf) => {
          (req as any).rawBody = buf;
        },
      })
    );
    registerApiRoutes(app, {
      digitalStore: {
        fetchFn: customGatewayFetch,
      },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    // Bootstrap Super Admin + Customers + Approved Reseller
    const admReg = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Digital Super Admin',
        email: 'digadmin@dgoinks.id',
        phoneWhatsapp: '+628111111000',
        password: 'AdminPassword123!',
        confirmPassword: 'AdminPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(admReg.status, 201);
    adminCookie = admReg.cookie;

    const cust1Reg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Pelanggan Satu',
        email: 'cust1@dgoinks.id',
        phoneWhatsapp: '+628121111001',
        password: 'UserPassword123!',
        confirmPassword: 'UserPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(cust1Reg.status, 201);
    customerCookie = cust1Reg.cookie;

    const cust2Reg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Pelanggan Dua',
        email: 'cust2@dgoinks.id',
        phoneWhatsapp: '+628121111002',
        password: 'UserPassword123!',
        confirmPassword: 'UserPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(cust2Reg.status, 201);
    customer2Cookie = cust2Reg.cookie;

    // Reseller user + approved partner profile
    const resReg = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Reseller Digital Test',
        email: 'reseller-dig@dgoinks.id',
        phoneWhatsapp: '+628121111003',
        password: 'UserPassword123!',
        confirmPassword: 'UserPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(resReg.status, 201);
    resellerCookie = resReg.cookie;

    await apiReq('/api/portal/partnership-apply', {
      method: 'POST',
      cookie: resellerCookie,
      body: {
        partnerTier: 'reseller',
        businessName: 'Toko Herbal Jaya',
        contactPerson: 'Reseller Digital Test',
        phoneWhatsapp: '+628121111003',
        cityProvince: 'Bandung, Jawa Barat',
      },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetDbClientCache();
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // Ignore cleanup error
    }
  });

  test('1. Reports NOT_CONFIGURED honestly before env vars are set and enforces RBAC on admin endpoints', async () => {
    const cfgRes = await apiReq('/api/digital-store/config');
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.data.midtrans.status, 'NOT_CONFIGURED');
    assert.equal(cfgRes.data.digiflazz.status, 'NOT_CONFIGURED');
    assert.equal(cfgRes.data.defaultMarkupAmount, 500);

    // Non-admin blocked from digital store admin endpoints
    const custBlocked = await apiReq('/api/enterprise/digital-store/overview', {
      cookie: customerCookie,
    });
    assert.equal(custBlocked.status, 403);

    const resBlocked = await apiReq('/api/enterprise/digital-store/catalog/sync', {
      method: 'POST',
      cookie: resellerCookie,
    });
    assert.equal(resBlocked.status, 403);

    // Admin manual sync before Digiflazz env is set returns honest 503 NOT_CONFIGURED
    const unconfSync = await apiReq('/api/enterprise/digital-store/catalog/sync', {
      method: 'POST',
      cookie: adminCookie,
    });
    assert.equal(unconfSync.status, 503);
    assert.equal(unconfSync.data.notConfigured, true);
  });

  test('2. Syncs Digiflazz catalog with MD5 sign, records snapshots, filters disabled/postpaid, and serves identical Rp500 markup to all buyer types', async () => {
    process.env.MIDTRANS_SERVER_KEY = 'SB-Mid-server-TESTKEY123';
    process.env.MIDTRANS_CLIENT_KEY = 'SB-Mid-client-TESTKEY123';
    process.env.MIDTRANS_IS_PRODUCTION = 'false';
    process.env.DIGIFLAZZ_USERNAME = 'dgoinks_user';
    process.env.DIGIFLAZZ_API_KEY = 'dgoinks_dev_apikey';
    process.env.DIGIFLAZZ_WEBHOOK_SECRET = 'digiflazz_wh_secret';
    process.env.DIGIFLAZZ_TESTING = 'true';

    const syncRes = await apiReq('/api/enterprise/digital-store/catalog/sync', {
      method: 'POST',
      cookie: adminCookie,
    });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.data.ok, true);
    assert.equal(syncRes.data.upsertedCount, 5); // 4 active + 1 seller-disabled (postpaid excluded)

    // Verify MD5 sign = MD5(username + apiKey + 'pricelist')
    const expectedSign = crypto
      .createHash('md5')
      .update('dgoinks_userdgoinks_dev_apikeypricelist')
      .digest('hex');
    assert.equal(digiflazzPriceListCalls[0].sign, expectedSign);

    const db = getDb()!;
    const snaps = await db.select().from(digitalProductPriceSnapshots);
    assert.ok(snaps.length >= 5);
    const logs = await db.select().from(digitalCatalogSyncLogs);
    assert.ok(logs.some((l) => l.status === 'SUCCESS'));

    // Public catalog strictly excludes TSEL5OFF (seller_product_status=false) & BPJS Pascabayar
    const catGuest = await apiReq('/api/digital-store/catalog');
    assert.equal(catGuest.status, 200);
    const guestSkus = catGuest.data.items.map((i: any) => i.buyerSkuCode);
    assert.deepEqual(guestSkus.sort(), ['ISATDATA10', 'ML86', 'PLN20', 'TSEL10']);

    const tselGuest = catGuest.data.items.find((i: any) => i.buyerSkuCode === 'TSEL10');
    assert.equal(tselGuest.basePrice, 10000);
    assert.equal(tselGuest.markupAmount, 500);
    assert.equal(tselGuest.sellingPrice, 10500);

    // Reseller & Customer get exact same sellingPrice
    const catReseller = await apiReq('/api/digital-store/catalog', { cookie: resellerCookie });
    const tselReseller = catReseller.data.items.find((i: any) => i.buyerSkuCode === 'TSEL10');
    assert.equal(tselReseller.sellingPrice, 10500);
  });

  test('3. Rejects invalid target inputs & stale expected price, creates Snap session, verifies Midtrans SHA-512 webhook idempotently, and delivers SN with zero physical commission/stock side effects', async () => {
    // Reject PLN 08xx phone number
    const badPln = await apiReq('/api/digital-store/orders', {
      method: 'POST',
      body: {
        buyerSkuCode: 'PLN20',
        quantity: 1,
        input: { plnCustomerId: '08123456789' },
      },
    });
    assert.equal(badPln.status, 400);

    // Reject Pulsa operator mismatch (XL prefix for TELKOMSEL SKU)
    const badOp = await apiReq('/api/digital-store/orders', {
      method: 'POST',
      body: {
        buyerSkuCode: 'TSEL10',
        quantity: 1,
        input: { phone: '081812345678' },
      },
    });
    assert.equal(badOp.status, 400);

    // Reject Game missing Zone ID
    const badGame = await apiReq('/api/digital-store/orders', {
      method: 'POST',
      body: {
        buyerSkuCode: 'ML86',
        quantity: 1,
        input: { gameUserId: '12345678' },
      },
    });
    assert.equal(badGame.status, 400);

    // Reject stale price mismatch (409 Conflict)
    const stalePrice = await apiReq('/api/digital-store/orders', {
      method: 'POST',
      body: {
        buyerSkuCode: 'TSEL10',
        quantity: 1,
        expectedUnitPrice: 9999,
        input: { phone: '081234567890' },
      },
    });
    assert.equal(stalePrice.status, 409);
    assert.equal(stalePrice.data.priceChanged, true);

    const db = getDb()!;
    const [invBefore, commBefore, ledgerBefore] = await Promise.all([
      db.select().from(inventoryBalances),
      db.select().from(commissionRecords),
      db.select().from(walletLedger),
    ]);

    // Reseller buys Pulsa Telkomsel 10k via idempotency key (no partner discount, no commission)
    digiflazzSimMode = 'success';
    const idemKey = `test-idem-${crypto.randomUUID()}`;
    const [ordA, ordB] = await Promise.all([
      apiReq('/api/digital-store/orders', {
        method: 'POST',
        cookie: resellerCookie,
        headers: { 'x-idempotency-key': idemKey },
        body: {
          buyerSkuCode: 'TSEL10',
          quantity: 1,
          grossAmount: 1, // ignored: server strictly computes 10500
          input: { phone: '081234567890' },
        },
      }),
      apiReq('/api/digital-store/orders', {
        method: 'POST',
        cookie: resellerCookie,
        headers: { 'x-idempotency-key': idemKey },
        body: {
          buyerSkuCode: 'TSEL10',
          quantity: 1,
          input: { phone: '081234567890' },
        },
      }),
    ]);

    const createdRes = ordA.status === 201 ? ordA : ordB;
    const dupRes = ordA.status === 201 ? ordB : ordA;
    assert.equal(createdRes.data.order.grossAmount, 10500);
    assert.equal(dupRes.data.order.orderNumber, createdRes.data.order.orderNumber);
    assert.ok(createdRes.data.payment.snapToken);

    const midtransOrderId = createdRes.data.order.midtransOrderId;
    const digiflazzRefId = createdRes.data.order.digiflazzRefId;
    const txCallsBeforeWebhook = digiflazzTxCalls.length;

    // Invalid webhook signature -> 401 rejected
    const invalidWh = buildMidtransWebhookPayload({
      orderId: midtransOrderId,
      grossAmount: 10500,
      secretKey: 'WRONG_SECRET',
    });
    const invalidWhRes = await apiReq('/api/webhooks/midtrans', {
      method: 'POST',
      body: invalidWh,
    });
    assert.equal(invalidWhRes.status, 401);
    assert.equal(digiflazzTxCalls.length, txCallsBeforeWebhook);

    // Amount mismatch -> 400 rejected
    const badAmtWh = buildMidtransWebhookPayload({
      orderId: midtransOrderId,
      grossAmount: 5000,
    });
    const badAmtRes = await apiReq('/api/webhooks/midtrans', {
      method: 'POST',
      body: badAmtWh,
    });
    assert.equal(badAmtRes.status, 400);
    assert.equal(digiflazzTxCalls.length, txCallsBeforeWebhook);

    // Valid signed Midtrans webhook -> verifies payment -> executes Digiflazz topup -> SUCCESS + SN
    const validWh = buildMidtransWebhookPayload({
      orderId: midtransOrderId,
      grossAmount: 10500,
      feeAmount: 150,
    });
    const whRes = await apiReq('/api/webhooks/midtrans', {
      method: 'POST',
      body: validWh,
    });
    assert.equal(whRes.status, 200);
    assert.equal(whRes.data.classifiedStatus, 'VERIFIED');
    assert.equal(whRes.data.topupResult.orderStatus, 'SUCCESS');
    assert.equal(digiflazzTxCalls.length, txCallsBeforeWebhook + 1);
    assert.equal(digiflazzTxCalls[digiflazzTxCalls.length - 1].ref_id, digiflazzRefId);

    const expectedTopupSign = crypto
      .createHash('md5')
      .update(`dgoinks_userdgoinks_dev_apikey${digiflazzRefId}`)
      .digest('hex');
    assert.equal(digiflazzTxCalls[digiflazzTxCalls.length - 1].sign, expectedTopupSign);

    // Duplicate Midtrans webhook MUST NOT trigger a 2nd Digiflazz purchase
    const dupWhRes = await apiReq('/api/webhooks/midtrans', {
      method: 'POST',
      body: validWh,
    });
    assert.equal(dupWhRes.status, 200);
    assert.equal(dupWhRes.data.idempotent, true);
    assert.equal(digiflazzTxCalls.length, txCallsBeforeWebhook + 1);

    // Verify order record, net margin (500 - 150 = 350), and ZERO physical side effects
    const [updatedOrder] = await db
      .select()
      .from(digitalOrders)
      .where(eq(digitalOrders.id, createdRes.data.order.id));
    assert.equal(updatedOrder.status, 'SUCCESS');
    assert.equal(updatedOrder.netMarginAmount, 350);
    assert.ok(updatedOrder.serialNumber?.startsWith('SN-OK-'));

    const [invAfter, commAfter, ledgerAfter] = await Promise.all([
      db.select().from(inventoryBalances),
      db.select().from(commissionRecords),
      db.select().from(walletLedger),
    ]);
    assert.equal(invAfter.length, invBefore.length);
    assert.equal(commAfter.length, commBefore.length);
    assert.equal(ledgerAfter.length, ledgerBefore.length);
  });

  test('4. Handles Digiflazz Pending -> Check Status with identical ref_id -> Success, and Timeout -> Manual Review -> Recover with identical ref_id', async () => {
    // A. Pending -> Check Status with exact same ref_id -> Success
    digiflazzSimMode = 'pending_then_success';
    const plnOrderRes = await apiReq('/api/digital-store/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        buyerSkuCode: 'PLN20',
        quantity: 1,
        input: { plnCustomerId: '141234567890' },
      },
    });
    assert.equal(plnOrderRes.status, 201);
    const plnOrder = plnOrderRes.data.order;

    const whPln = await apiReq('/api/webhooks/midtrans', {
      method: 'POST',
      body: buildMidtransWebhookPayload({
        orderId: plnOrder.midtransOrderId,
        grossAmount: plnOrder.grossAmount,
      }),
    });
    assert.equal(whPln.status, 200);
    assert.equal(whPln.data.topupResult.orderStatus, 'PROCESSING');

    // Retry-topup must be blocked (409) because PENDING ref_id exists
    const blockedRetry = await apiReq(
      `/api/enterprise/digital-store/orders/${plnOrder.id}/retry-topup`,
      { method: 'POST', cookie: adminCookie }
    );
    assert.equal(blockedRetry.status, 409);

    // Check-status without bypass hits cooldown throttle (429), with bypass succeeds using SAME ref_id
    const throttled = await apiReq(
      `/api/enterprise/digital-store/orders/${plnOrder.id}/check-digiflazz`,
      { method: 'POST', cookie: adminCookie, body: { bypassCooldown: false } }
    );
    assert.equal(throttled.status, 429);

    const checkRes = await apiReq(
      `/api/enterprise/digital-store/orders/${plnOrder.id}/check-digiflazz`,
      { method: 'POST', cookie: adminCookie, body: { bypassCooldown: true } }
    );
    assert.equal(checkRes.status, 200);
    assert.equal(checkRes.data.refId, plnOrder.digiflazzRefId);
    assert.equal(checkRes.data.orderStatus, 'SUCCESS');
    assert.equal(checkRes.data.serialNumber, '1234-5678-9012-3456-7890');

    // B. Timeout -> Manual Review -> Recover via same ref_id
    digiflazzSimMode = 'timeout_then_success';
    const gameOrderRes = await apiReq('/api/digital-store/orders', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        buyerSkuCode: 'ML86',
        quantity: 1,
        input: { gameUserId: '99887766', gameZoneId: '1234' },
      },
    });
    assert.equal(gameOrderRes.status, 201);
    const gameOrder = gameOrderRes.data.order;

    const whGame = await apiReq('/api/webhooks/midtrans', {
      method: 'POST',
      body: buildMidtransWebhookPayload({
        orderId: gameOrder.midtransOrderId,
        grossAmount: gameOrder.grossAmount,
      }),
    });
    assert.equal(whGame.data.topupResult.orderStatus, 'MANUAL_REVIEW');

    const recoverRes = await apiReq(
      `/api/enterprise/digital-store/orders/${gameOrder.id}/check-digiflazz`,
      { method: 'POST', cookie: adminCookie, body: { bypassCooldown: false } }
    );
    assert.equal(recoverRes.status, 200);
    assert.equal(recoverRes.data.refId, gameOrder.digiflazzRefId);
    assert.equal(recoverRes.data.orderStatus, 'SUCCESS');

    const db = getDb()!;
    const txRows = await db
      .select()
      .from(digiflazzTransactions)
      .where(eq(digiflazzTransactions.digitalOrderId, gameOrder.id));
    assert.equal(txRows.length, 1);
    assert.equal(txRows[0].refId, gameOrder.digiflazzRefId);
  });

  test('5. Handles Digiflazz Gagal -> Admin Manual Refund workflow and protects Guest Lookup / Account Isolation', async () => {
    digiflazzSimMode = 'fail';
    const guestOrderRes = await apiReq('/api/digital-store/orders', {
      method: 'POST',
      body: {
        buyerSkuCode: 'ISATDATA10',
        quantity: 1,
        guestEmail: 'tamu@example.com',
        input: { phone: '085712345678' },
      },
    });
    assert.equal(guestOrderRes.status, 201);
    const guestOrder = guestOrderRes.data.order;
    const guestToken = guestOrderRes.data.guestAccessToken;
    assert.ok(guestToken);

    // Guest lookup by orderNumber alone MUST fail
    const lookupNoToken = await apiReq(
      `/api/digital-store/orders/guest-lookup?orderNumber=${encodeURIComponent(guestOrder.orderNumber)}`
    );
    assert.equal(lookupNoToken.status, 400);

    // Guest lookup with wrong token MUST fail (403)
    const lookupWrongToken = await apiReq(
      `/api/digital-store/orders/guest-lookup?orderNumber=${encodeURIComponent(guestOrder.orderNumber)}&accessToken=invalid-token`
    );
    assert.equal(lookupWrongToken.status, 403);

    // Midtrans verified webhook triggers Digiflazz -> FAILS -> order FAILED
    const whFail = await apiReq('/api/webhooks/midtrans', {
      method: 'POST',
      body: buildMidtransWebhookPayload({
        orderId: guestOrder.midtransOrderId,
        grossAmount: guestOrder.grossAmount,
      }),
    });
    assert.equal(whFail.status, 200);
    assert.equal(whFail.data.topupResult.orderStatus, 'FAILED');

    // Admin initiates & completes manual refund
    const refInit = await apiReq(
      `/api/enterprise/digital-store/orders/${guestOrder.id}/refund`,
      {
        method: 'POST',
        cookie: adminCookie,
        body: { action: 'initiate', reason: 'Operator gangguan' },
      }
    );
    assert.equal(refInit.status, 200);

    const refDone = await apiReq(
      `/api/enterprise/digital-store/orders/${guestOrder.id}/refund`,
      {
        method: 'POST',
        cookie: adminCookie,
        body: {
          action: 'complete',
          refundChannel: 'bank_transfer',
          providerRefundRef: 'TRF-REF-001',
        },
      }
    );
    assert.equal(refDone.status, 200);

    // Valid guest lookup sees REFUNDED status
    const lookupValid = await apiReq(
      `/api/digital-store/orders/guest-lookup?orderNumber=${encodeURIComponent(guestOrder.orderNumber)}&accessToken=${encodeURIComponent(guestToken)}`
    );
    assert.equal(lookupValid.status, 200);
    assert.equal(lookupValid.data.order.status, 'REFUNDED');

    // Customer 2 claims guest order into Customer 2 account; Customer 1 cannot see it
    const claimRes = await apiReq('/api/digital-store/orders/claim', {
      method: 'POST',
      cookie: customer2Cookie,
      body: { orderNumber: guestOrder.orderNumber, accessToken: guestToken },
    });
    assert.equal(claimRes.status, 200);

    const histCust2 = await apiReq('/api/digital-store/history', { cookie: customer2Cookie });
    assert.ok(
      histCust2.data.items.some((i: any) => i.orderNumber === guestOrder.orderNumber)
    );

    const histCust1 = await apiReq('/api/digital-store/history', { cookie: customerCookie });
    assert.equal(
      histCust1.data.items.some((i: any) => i.orderNumber === guestOrder.orderNumber),
      false
    );
  });

  test('6. Admin Markup update recalculates selling prices + logs audit trail, Reconciliation & CSV export work safely', async () => {
    const updMarkup = await apiReq('/api/enterprise/digital-store/markup', {
      method: 'PUT',
      cookie: adminCookie,
      body: { markupAmount: 750, notes: 'Uji perubahan markup admin' },
    });
    assert.equal(updMarkup.status, 200);
    assert.equal(updMarkup.data.markupAmount, 750);

    const catAfter = await apiReq('/api/digital-store/catalog');
    const tsel = catAfter.data.items.find((i: any) => i.buyerSkuCode === 'TSEL10');
    assert.equal(tsel.sellingPrice, 10750);

    const recRes = await apiReq('/api/enterprise/digital-store/reconciliation', {
      cookie: adminCookie,
    });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.data.summary.zeroPartnerCommissionVerified, true);
    assert.ok(recRes.data.summary.matchedSuccessCount >= 3);

    const csvRes = await apiReq('/api/enterprise/digital-store/reports/export', {
      cookie: adminCookie,
    });
    assert.equal(csvRes.status, 200);
    assert.ok(String(csvRes.data).includes('Order Number,Created At'));

    // Restore default 500 markup
    const restore = await apiReq('/api/enterprise/digital-store/markup', {
      method: 'PUT',
      cookie: adminCookie,
      body: { markupAmount: 500, notes: 'Restore default Rp500' },
    });
    assert.equal(restore.status, 200);
  });

  test('7. Handles >1,100 SKUs batch sync with duplicate SKU deduplication, safe deactivation without SQLite variable overflow, RC45 hint, and overview webhook URLs', async () => {
    // Verify overview exposes Digiflazz Payload URL & Midtrans Notification URL
    const ov = await apiReq('/api/enterprise/digital-store/overview', {
      cookie: adminCookie,
    });
    assert.equal(ov.status, 200);
    assert.equal(ov.data.integrations.webhooks.digiflazzPayloadPath, '/api/webhooks/digiflazz');
    assert.equal(ov.data.integrations.webhooks.midtransNotificationPath, '/api/webhooks/midtrans');

    // Verify RC45 IP whitelist error returns clear actionable message + FAILED sync log
    priceListMode = 'rc45_ip';
    const rc45Res = await apiReq('/api/enterprise/digital-store/catalog/sync', {
      method: 'POST',
      cookie: adminCookie,
    });
    assert.equal(rc45Res.status, 502);
    assert.equal(rc45Res.data.ok, false);
    assert.ok(String(rc45Res.data.message).includes('[RC 45]'));
    assert.ok(String(rc45Res.data.message).includes('Whitelist IP'));

    // Verify >1,100 SKUs (exceeding SQLite 999 bind-variable limit) syncs cleanly in batch
    priceListMode = 'bulk_1100';
    const bulkRes = await apiReq('/api/enterprise/digital-store/catalog/sync', {
      method: 'POST',
      cookie: adminCookie,
    });
    assert.equal(bulkRes.status, 200);
    assert.equal(bulkRes.data.ok, true);
    assert.equal(bulkRes.data.upsertedCount, 1150);
    assert.ok(bulkRes.data.disabledCount >= 4); // Prior 4+ SKUs deactivated cleanly

    // Restore normal list -> all 1150 bulk SKUs deactivated cleanly without >999 SQL variable crash
    priceListMode = 'normal';
    const backRes = await apiReq('/api/enterprise/digital-store/catalog/sync', {
      method: 'POST',
      cookie: adminCookie,
    });
    assert.equal(backRes.status, 200);
    assert.equal(backRes.data.ok, true);
    assert.equal(backRes.data.disabledCount, 1150);
  });

  test('8. Exposes real-time sync-status endpoint with Turso metrics & webhook security details, and verifies signed Digiflazz ping event', async () => {
    // Non-admin blocked
    const denied = await apiReq('/api/enterprise/digital-store/sync-status', {
      cookie: customerCookie,
    });
    assert.equal(denied.status, 403);

    // Admin gets real-time sync status from Turso
    const statusRes = await apiReq('/api/enterprise/digital-store/sync-status', {
      cookie: adminCookie,
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.ok, true);
    assert.equal(statusRes.data.turso.configured, true);
    assert.equal(statusRes.data.latestSync.status, 'SUCCESS');
    assert.ok(Array.isArray(statusRes.data.recentSyncLogs));
    assert.equal(statusRes.data.webhook.payloadPath, '/api/webhooks/digiflazz');
    assert.equal(statusRes.data.webhook.signatureHeader, 'X-Hub-Signature');
    assert.equal(statusRes.data.webhook.secretConfigured, true);
    assert.ok('network' in statusRes.data && 'outboundIp' in statusRes.data.network);

    // Ping with invalid signature rejected (401)
    const pingObj = { hook_id: 123456, zen: 'Digiflazz ping test' };
    const pingRaw = JSON.stringify(pingObj);
    const badPing = await apiReq('/api/webhooks/digiflazz', {
      method: 'POST',
      headers: {
        'X-Digiflazz-Event': 'ping',
        'X-Hub-Signature': 'sha1=0000000000000000000000000000000000000000',
      },
      body: pingObj,
    });
    assert.equal(badPing.status, 401);

    // Ping with valid HMAC-SHA1 signature accepted (200) and recorded
    const validSig = `sha1=${crypto
      .createHmac('sha1', 'digiflazz_wh_secret')
      .update(pingRaw, 'utf8')
      .digest('hex')}`;
    const okPing = await apiReq('/api/webhooks/digiflazz', {
      method: 'POST',
      headers: {
        'X-Digiflazz-Event': 'ping',
        'X-Hub-Signature': validSig,
      },
      body: pingObj,
    });
    assert.equal(okPing.status, 200);
    assert.equal(okPing.data.ok, true);
    assert.equal(okPing.data.event, 'ping');
    assert.equal(okPing.data.signatureVerified, true);

    const statusAfterPing = await apiReq('/api/enterprise/digital-store/sync-status', {
      cookie: adminCookie,
    });
    assert.ok(
      statusAfterPing.data.webhook.recentEvents.some(
        (ev: any) => ev.refId === 'PING' && ev.signatureVerified === true
      )
    );
  });
});
