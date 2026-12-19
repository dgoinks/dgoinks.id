import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { and, eq } from 'drizzle-orm';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  affiliateProfiles,
  commissionRecords,
  hubPosTransactions,
  hubProfiles,
  inventoryBalances,
  partnerProfiles,
  productCategories,
  productPrices,
  products,
  systemSettings,
} from '../db/schema';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-pos31-${process.pid}-${Date.now()}.db`);

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;
let originalWebhookSecret: string | undefined;

function extractCookieHeader(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=[^;]+`));
  return match ? match[0] : '';
}

async function apiJson(
  route: string,
  options: {
    method?: string;
    body?: unknown;
    rawBody?: string;
    headers?: Record<string, string>;
    cookie?: string;
  } = {}
): Promise<{ status: number; data: any; cookie: string }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined || options.rawBody !== undefined
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers ?? {}),
  };

  const payloadBody =
    options.rawBody !== undefined
      ? options.rawBody
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined;

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: payloadBody,
  });

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return {
    status: res.status,
    data,
    cookie: extractCookieHeader(res),
  };
}

function signWebhookPayload(secret: string, rawBody: string): string {
  const hex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return `sha256=${hex}`;
}

describe('POS Kasir DGOINKS HUB — 31 End-to-End Business & Technical Scenarios', () => {
  let adminCookie = '';
  let hubACookie = '';
  let hubAUserId = '';
  let hubAMemberId = '';
  let hubAPartnerId = '';
  let hubAWarehouseId = '';
  let hubBCookie = '';
  let limitedCashierCookie = '';

  let memberCookie = '';
  let memberUserId = '';
  let memberId = '';

  let resellerCookie = '';
  let resellerMemberId = '';

  let affiliateCode = '';
  let affiliateCookie = '';

  const prodJaheId = 'pos31-prod-jahe';
  const prodMaduId = 'pos31-prod-madu';
  const prodLimitedId = 'pos31-prod-limited';

  let openSessionId = '';
  let paidCashTxId = '';
  let paidCashReceiptId = '';
  let qrisTxId = '';
  let partialRefundTxId = '';

  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.PAYMENT_WEBHOOK_SECRET = 'pos31-test-webhook-secret-dgoinks';

    resetDbClientCache();
    const bootstrap = await bootstrapTursoDatabase();
    assert.equal(bootstrap.connected, true);
    assert.equal(bootstrap.synced, true);

    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    registerApiRoutes(app);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    // 1. Bootstrap Super Admin
    const adminRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin POS31',
        email: 'admin.pos31@dgoinks.id',
        phoneWhatsapp: '+6281199990001',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    adminCookie = adminRes.cookie;

    // 2. Seed Products + Tiers + Promos + Approved Fees + Central Stock
    const db = getDb()!;
    await db
      .insert(productCategories)
      .values({
        id: 'cat-pos31-herbal',
        slug: 'pos31-herbal',
        name: 'Minuman Herbal Alami',
        description: 'Kategori test POS 31 skenario.',
        sortOrder: 1,
      })
      .onConflictDoNothing();

    await db
      .insert(products)
      .values([
        {
          id: prodJaheId,
          slug: 'pos31-jahe-merah',
          sku: 'DGO-P31-JAHE',
          barcode: '8991002003001',
          name: 'DGOINKS Jahe Merah 250g',
          categoryId: 'cat-pos31-herbal',
          packagingInfo: 'Pouch 250g',
          priceAmount: 50000,
          verifiedHppAmount: 22000,
          currency: 'IDR',
          unitLabel: 'pouch',
          shortDescription: 'Jahe merah asli.',
          description: 'Produk fisik herbal.',
          intendedUse: 'Seduh hangat.',
          imageUrl: 'https://example.com/jahe31.jpg',
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
          commissionRateBps: 500,
          status: 'active',
        },
        {
          id: prodMaduId,
          slug: 'pos31-madu-hutan',
          sku: 'DGO-P31-MADU',
          barcode: '8991002003002',
          name: 'DGOINKS Madu Hutan 300ml',
          categoryId: 'cat-pos31-herbal',
          packagingInfo: 'Botol 300ml',
          priceAmount: 100000,
          verifiedHppAmount: 48000,
          currency: 'IDR',
          unitLabel: 'botol',
          shortDescription: 'Madu hutan alami.',
          description: 'Produk fisik madu.',
          intendedUse: 'Minum 1 sdm.',
          imageUrl: 'https://example.com/madu31.jpg',
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
          commissionRateBps: 500,
          status: 'active',
        },
        {
          id: prodLimitedId,
          slug: 'pos31-habbatussauda-limited',
          sku: 'DGO-P31-HABBA',
          barcode: '8991002003003',
          name: 'DGOINKS Habbatussauda Limited',
          categoryId: 'cat-pos31-herbal',
          packagingInfo: 'Botol 60 Kapsul',
          priceAmount: 75000,
          verifiedHppAmount: 35000,
          currency: 'IDR',
          unitLabel: 'botol',
          shortDescription: 'Stok terbatas.',
          description: 'Untuk uji konkurensi stok terakhir.',
          intendedUse: 'Konsumsi rutin.',
          imageUrl: 'https://example.com/habba31.jpg',
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
          commissionRateBps: 500,
          status: 'active',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(productPrices)
      .values([
        { id: 'p31-j-ret', productId: prodJaheId, priceType: 'retail', amount: 50000, currency: 'IDR', isActive: true },
        { id: 'p31-j-mem', productId: prodJaheId, priceType: 'member', amount: 45000, currency: 'IDR', isActive: true },
        { id: 'p31-j-rsl', productId: prodJaheId, priceType: 'reseller', amount: 38000, currency: 'IDR', isActive: true },
        { id: 'p31-j-hub', productId: prodJaheId, priceType: 'hub', amount: 32000, currency: 'IDR', isActive: true },
        { id: 'p31-m-ret', productId: prodMaduId, priceType: 'retail', amount: 100000, currency: 'IDR', isActive: true },
        { id: 'p31-m-mem', productId: prodMaduId, priceType: 'member', amount: 90000, currency: 'IDR', isActive: true },
        { id: 'p31-m-rsl', productId: prodMaduId, priceType: 'reseller', amount: 78000, currency: 'IDR', isActive: true },
        { id: 'p31-m-hub', productId: prodMaduId, priceType: 'hub', amount: 65000, currency: 'IDR', isActive: true },
        { id: 'p31-l-ret', productId: prodLimitedId, priceType: 'retail', amount: 75000, currency: 'IDR', isActive: true },
        { id: 'p31-l-hub', productId: prodLimitedId, priceType: 'hub', amount: 48000, currency: 'IDR', isActive: true },
      ])
      .onConflictDoNothing();

    await db.insert(systemSettings).values([
      {
        id: 'set-pos31-promos',
        settingGroup: 'pos',
        settingKey: 'pos.authorized_promos',
        valueJson: JSON.stringify([
          { code: 'SEHAT10', discountType: 'percent', value: 10, maxDiscount: 20000, minSubtotal: 50000, isActive: true },
        ]),
      },
      {
        id: 'set-pos31-fees',
        settingGroup: 'pos',
        settingKey: 'pos.approved_fees',
        valueJson: JSON.stringify([
          { code: 'PACKING_KADO', label: 'Biaya Kemas Kado Resmi', amount: 5000, isActive: true },
        ]),
      },
    ]);

    for (const pid of [prodJaheId, prodMaduId, prodLimitedId]) {
      const adj = await apiJson('/api/operations/inventory/adjustments', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          productId: pid,
          warehouseId: 'wh-main-central',
          quantity: 100,
          movementType: 'adjustment_increase',
          reason: 'Stok awal test POS 31 skenario',
        },
      });
      assert.equal(adj.status, 200);
    }

    // 3. Register Member, Reseller, Affiliate, Hub A, Hub B, Limited Cashier
    const regUser = async (fullName: string, email: string, phoneWhatsapp: string) => {
      authRateLimiters.register.reset();
      const res = await apiJson('/api/auth/register', {
        method: 'POST',
        body: {
          fullName,
          email,
          phoneWhatsapp,
          password: 'Password123!',
          confirmPassword: 'Password123!',
          acceptTerms: true,
        },
      });
      assert.equal(res.status, 201);
      return res;
    };

    const mem = await regUser('Siti Pembeli Member', 'siti.pos31@example.com', '+6281200001001');
    memberCookie = mem.cookie;
    memberUserId = mem.data.user.id;
    memberId = mem.data.user.memberId;

    const rsl = await regUser('Budi Mitra Reseller', 'budi.pos31@example.com', '+6281200001002');
    resellerCookie = rsl.cookie;
    resellerMemberId = rsl.data.user.memberId;

    const aff = await regUser('Rani Kreator Affiliate', 'rani.pos31@example.com', '+6281200001003');
    affiliateCookie = aff.cookie;

    const hubAReg = await regUser('Hendra Pengelola Hub A', 'hendra.pos31@example.com', '+6281300001004');
    hubACookie = hubAReg.cookie;
    hubAUserId = hubAReg.data.user.id;
    hubAMemberId = hubAReg.data.user.memberId;

    const hubBReg = await regUser('Rina Pengelola Hub B', 'rina.pos31@example.com', '+6281300001005');
    hubBCookie = hubBReg.cookie;

    const limReg = await regUser('Kasir Terbatas Hub A', 'kasir.limited.pos31@example.com', '+6281300001006');
    limitedCashierCookie = limReg.cookie;

    // Approve & Activate Reseller (for lookup + tier pricing test)
    const rslApp = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: resellerCookie,
      body: {
        applicantName: 'Budi Mitra Reseller',
        companyOrStoreName: 'Toko Herbal Budi 31',
        email: 'budi.pos31@example.com',
        phoneWhatsapp: '+6281200001002',
        cityProvince: 'Jakarta Selatan',
        district: 'Kebayoran',
        partnershipTier: 'reseller',
        businessSummary: 'Reseller resmi DGOINKS.',
        acceptTerms: true,
        businessDetails: { salesChannel: 'Offline & WA', targetArea: 'Jakarta' },
      },
    });
    assert.equal(rslApp.status, 201);
    const rslReview = await apiJson(`/api/admin/applications/${rslApp.data.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Reseller OK' },
    });
    assert.equal(rslReview.status, 200);

    // Approve & Activate Affiliate via official unified partnership workflow
    const affApp = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: affiliateCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Rani Kreator Affiliate',
        companyOrStoreName: 'Komunitas Sehat Rani',
        phoneWhatsapp: '+6281200001003',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Dago',
        businessSummary: 'Promosi produk alami DGOINKS.',
      },
    });
    assert.equal(affApp.status, 201);
    const appAffId = affApp.data.item.id;
    await apiJson(`/api/partnership/applications/${appAffId}/agreement`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { accepted: true, signatureText: 'Rani Kreator Affiliate' },
    });
    await apiJson(`/api/partnership/applications/${appAffId}/submit`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: {},
    });
    const affInitApprove = await apiJson(`/api/enterprise/partnership/applications/${appAffId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'initial_approve', reason: 'Lulus tahap 1' },
    });
    assert.equal(affInitApprove.status, 200);
    await apiJson(`/api/partnership/applications/${appAffId}/payment/initiate`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    await apiJson(`/api/partnership/applications/${appAffId}/payment/proof`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { gatewayReference: 'QR-POS31-AFF', proofNotes: 'Lunas' },
    });
    const affVerPay = await apiJson(`/api/enterprise/partnership/applications/${appAffId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'verify_payment', reason: 'Valid QRIS' },
    });
    assert.equal(affVerPay.status, 200);
    const affFinalApprove = await apiJson(`/api/enterprise/partnership/applications/${appAffId}/action`, {
      method: 'POST',
      cookie: adminCookie,
      body: { action: 'approve', activateImmediately: true, reason: 'Aktif' },
    });
    assert.equal(affFinalApprove.status, 200);

    const affOv = await apiJson('/api/affiliate/overview', { cookie: affiliateCookie });
    assert.equal(affOv.status, 200);
    affiliateCode = affOv.data.profile.affiliateCode;
    assert.ok(affiliateCode);

    // 4. Register, Approve, Activate, Configure & Verify Payment Profile for Hub A and Hub B
    const setupHub = async (cookie: string, name: string, email: string, wa: string, qrisId: string) => {
      const appRes = await apiJson('/api/hub/apply', {
        method: 'POST',
        cookie,
        body: {
          ownerName: name,
          hubName: `${name} Outlet`,
          streetAddress: 'Jl. Kesehatan Alami No. 12',
          cityProvince: 'Bandung, Jawa Barat',
          district: 'Coblong',
          operationalPhone: wa,
          email,
          operatingHours: '08:00 - 20:00 WIB',
          storageCapacityNote: 'Gudang bersih ber-AC 40m2',
          documentReferences: ['KTP', 'Foto Lokasi Hub'],
          businessSummary: 'Distributor resmi produk DGOINKS.',
          acceptTerms: true,
        },
      });
      assert.equal(appRes.status, 201, JSON.stringify(appRes.data));
      const appId = appRes.data.id ?? appRes.data.applicationId;

      const rev = await apiJson(`/api/admin/applications/${appId}`, {
        method: 'PATCH',
        cookie: adminCookie,
        body: { reviewStatus: 'approved', reviewNotes: 'Hub disetujui.' },
      });
      assert.equal(rev.status, 200, JSON.stringify(rev.data));

      const st = await apiJson('/api/hub/me/status', { cookie });
      const partnerId = st.data.partnerProfile.id as string;
      const warehouseId = st.data.warehouse.id as string;

      const act = await apiJson(`/api/enterprise/hubs/${partnerId}/activate`, {
        method: 'POST',
        cookie: adminCookie,
        body: { reason: 'Aktifkan DGOINKS Hub untuk POS' },
      });
      assert.equal(act.status, 200, JSON.stringify(act.data));

      const cfg = await apiJson(`/api/enterprise/hubs/${partnerId}/config`, {
        method: 'PATCH',
        cookie: adminCookie,
        body: {
          pickupEnabled: true,
          deliveryEnabled: true,
          deliveryTariffMode: 'flat',
          deliveryFlatFeeAmount: 10000,
          deliveryCoverageAreas: ['Bandung', 'Coblong'],
          posEnabled: true,
          cashPaymentEnabled: true,
          isPublicListed: true,
        },
      });
      assert.equal(cfg.status, 200, JSON.stringify(cfg.data));

      const payProf = await apiJson('/api/hub/payment-profile', {
        method: 'PUT',
        cookie,
        body: {
          paymentBankName: 'Bank BCA',
          paymentAccountNumber: '1234567890',
          paymentAccountHolder: name,
          paymentQrisMerchantId: qrisId,
          paymentQrisPayload: `000201010211DGOINKS${qrisId}`,
          paymentQrisImageUrl: `https://example.com/${qrisId}.png`,
          paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
          paymentIsPersonalAccount: false,
        },
      });
      assert.equal(payProf.status, 200, JSON.stringify(payProf.data));

      const verProf = await apiJson(`/api/enterprise/hubs/${partnerId}/payment-profile/verify`, {
        method: 'POST',
        cookie: adminCookie,
        body: { decision: 'VERIFIED', reason: 'Rekening & QRIS Hub tervalidasi' },
      });
      assert.equal(verProf.status, 200, JSON.stringify(verProf.data));

      return { partnerId, warehouseId };
    };

    const hubAInfo = await setupHub(hubACookie, 'Hub Bandung Alpha', 'hendra.pos31@example.com', '+6281300001004', 'QRIS-HUBA-31');
    hubAPartnerId = hubAInfo.partnerId;
    hubAWarehouseId = hubAInfo.warehouseId;

    await setupHub(hubBCookie, 'Hub Surabaya Beta', 'rina.pos31@example.com', '+6281300001005', 'QRIS-HUBB-31');

    // Add Hub A stock directly via Admin operations adjustment (simulating received procurement stock in Hub A warehouse)
    for (const [pid, qty] of [
      [prodJaheId, 40],
      [prodMaduId, 30],
      [prodLimitedId, 1],
    ] as Array<[string, number]>) {
      const adjHub = await apiJson('/api/operations/inventory/adjustments', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          productId: pid,
          warehouseId: hubAWarehouseId,
          quantity: qty,
          movementType: 'adjustment_increase',
          reason: 'Stok awal test POS Hub A',
        },
      });
      assert.equal(adjHub.status, 200);
    }
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    resetDbClientCache();
    if (originalDbUrl === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = originalDbUrl;
    if (originalDbToken === undefined) delete process.env.TURSO_AUTH_TOKEN;
    else process.env.TURSO_AUTH_TOKEN = originalDbToken;
    if (originalWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = originalWebhookSecret;

    for (const suffix of ['', '-wal', '-shm']) {
      try {
        fs.unlinkSync(`${TEMP_DB_PATH}${suffix}`);
      } catch {
        // ignore cleanup misses
      }
    }
  });

  test('Scenarios 1-3: Buka Kasir, blokir duplikat shift OPEN, dan catat mutasi kas (cash_in & expense)', async () => {
    const openRes = await apiJson('/api/hub/pos/sessions/open', {
      method: 'POST',
      cookie: hubACookie,
      body: { openingCashAmount: 250000, notes: 'Shift pagi POS 31' },
    });
    assert.equal(openRes.status, 201);
    assert.equal(openRes.data.session.status, 'OPEN');
    assert.equal(openRes.data.session.openingCashAmount, 250000);
    openSessionId = openRes.data.session.id;

    // Scenario 2: Duplicate shift blocked
    const dupOpen = await apiJson('/api/hub/pos/sessions/open', {
      method: 'POST',
      cookie: hubACookie,
      body: { openingCashAmount: 100000 },
    });
    assert.equal(dupOpen.status, 409);
    assert.equal(dupOpen.data.code, 'SESSION_ALREADY_OPEN');

    // Scenario 3: Cash movements (cash_in +50.000, expense -20.000) -> expected cash 280.000
    const cashInRes = await apiJson(`/api/hub/pos/sessions/${openSessionId}/cash-movement`, {
      method: 'POST',
      cookie: hubACookie,
      body: { movementType: 'cash_in', amount: 50000, reason: 'Tambahan uang receh kembalian' },
    });
    assert.equal(cashInRes.status, 201);

    const expRes = await apiJson(`/api/hub/pos/sessions/${openSessionId}/cash-movement`, {
      method: 'POST',
      cookie: hubACookie,
      body: { movementType: 'expense', amount: 20000, reason: 'Beli lakban packing counter' },
    });
    assert.equal(expRes.status, 201);
    assert.equal(expRes.data.recap.expectedCashAmount, 280000);
  });

  test('Scenario 4: Lookup Pembeli berdasarkan Nama, Member ID, & WhatsApp (Member & Reseller)', async () => {
    const byName = await apiJson('/api/hub/pos/lookup-buyer?q=Siti', { cookie: hubACookie });
    assert.equal(byName.status, 200);
    assert.ok(byName.data.matches.some((m: any) => m.memberId === memberId));

    const byMemId = await apiJson(`/api/hub/pos/lookup-buyer?q=${encodeURIComponent(memberId)}`, {
      cookie: hubACookie,
    });
    assert.equal(byMemId.status, 200);
    assert.equal(byMemId.data.matches[0]?.fullName, 'Siti Pembeli Member');

    const byWa = await apiJson('/api/hub/pos/lookup-buyer?q=081200001002', { cookie: hubACookie });
    assert.equal(byWa.status, 200);
    assert.ok(
      byWa.data.matches.some((r: any) => r.memberId === resellerMemberId && r.suggestedBuyerType === 'reseller')
    );
  });

  test('Scenarios 5-8: Transaksi Tunai Pas, Tunai dengan Kembalian, Tunai Kurang (400), & Cash Disabled Guard (400)', async () => {
    const db = getDb()!;

    // Scenario 5: Exact cash sale (2 x 50.000 = 100.000)
    const exactCash = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Pelanggan Walk-In 01',
        buyerPhone: '08123400001',
        paymentMethod: 'cash',
        cashAmountReceived: 100000,
        items: [{ productId: prodJaheId, quantity: 2 }],
      },
    });
    assert.equal(exactCash.status, 201);
    assert.equal(exactCash.data.transaction.paymentStatus, 'PAID');
    assert.equal(exactCash.data.transaction.canonicalPaymentStatus, 'BERHASIL');
    assert.equal(exactCash.data.transaction.changeAmount, 0);
    paidCashTxId = exactCash.data.transaction.id;
    paidCashReceiptId = exactCash.data.receipt.receiptId;

    // Verify immediate stock deduction (40 - 2 = 38)
    const [balAfter5] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));
    assert.equal(balAfter5.quantityAvailable, 38);

    // Scenario 6: Cash with change (1 x 100.000 = 100.000, cash 150.000 -> change 50.000)
    const changeCash = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Pelanggan Walk-In 02',
        paymentMethod: 'cash',
        cashAmountReceived: 150000,
        items: [{ productId: prodMaduId, quantity: 1 }],
      },
    });
    assert.equal(changeCash.status, 201);
    assert.equal(changeCash.data.transaction.changeAmount, 50000);

    // Scenario 7: Insufficient cash rejected (total 50.000, cash 40.000)
    const lowCash = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Pelanggan Uang Kurang',
        paymentMethod: 'cash',
        cashAmountReceived: 40000,
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(lowCash.status, 400);

    // Scenario 8: Disable cash at Hub -> cash checkout blocked 400, then restore cashPaymentEnabled = true
    await db
      .update(hubProfiles)
      .set({ cashPaymentEnabled: false })
      .where(eq(hubProfiles.partnerProfileId, hubAPartnerId));
    const disabledCash = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Pelanggan Tunai Saat Nonaktif',
        paymentMethod: 'cash',
        cashAmountReceived: 50000,
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(disabledCash.status, 400);
    await db
      .update(hubProfiles)
      .set({ cashPaymentEnabled: true })
      .where(eq(hubProfiles.partnerProfileId, hubAPartnerId));
  });

  test('Scenarios 9-10: QRIS Manual mulai PENDING + reservasi stok, lalu Verify-Payment melunasi & memotong stok', async () => {
    const db = getDb()!;
    const [balBefore] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));

    // Scenario 9: QRIS starts PENDING / MENUNGGU_PEMBAYARAN with reservation
    const qrisRes = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'registered_customer',
        buyerMemberId: memberId,
        fulfillmentKind: 'direct_sale',
        paymentMethod: 'qris_manual',
        items: [{ productId: prodJaheId, quantity: 3 }],
      },
    });
    assert.equal(qrisRes.status, 201);
    assert.equal(qrisRes.data.requiresPaymentVerification, true);
    assert.equal(qrisRes.data.transaction.paymentStatus, 'PENDING');
    assert.equal(qrisRes.data.transaction.canonicalPaymentStatus, 'MENUNGGU_PEMBAYARAN');
    assert.equal(qrisRes.data.transaction.totalAmount, 135000); // Member tier: 3 * 45.000
    assert.ok(qrisRes.data.paymentInstructions?.qrisPayload);
    qrisTxId = qrisRes.data.transaction.id;

    const [balReserved] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));
    assert.equal(balReserved.quantityAvailable, balBefore.quantityAvailable - 3);
    assert.equal(balReserved.quantityReserved, balBefore.quantityReserved + 3);

    // Scenario 10: Verify payment -> BERHASIL, reservation committed
    const verRes = await apiJson(`/api/hub/pos/transactions/${qrisTxId}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: {
        decision: 'verify',
        paymentReference: 'QRIS-SETTLE-001',
        notes: 'Dana QRIS masuk rekening Hub A',
      },
    });
    assert.equal(verRes.status, 200);
    assert.equal(verRes.data.canonicalPaymentStatus, 'BERHASIL');
    assert.equal(verRes.data.receiptSnapshot?.paymentStatus, 'BERHASIL');

    const [balCommitted] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));
    assert.equal(balCommitted.quantityReserved, balBefore.quantityReserved);
    assert.equal(balCommitted.quantityAvailable, balBefore.quantityAvailable - 3);
  });

  test('Scenarios 11-13: Transfer Bank + Ref bukti -> MENUNGGU_VERIFIKASI + Webhook HMAC valid/invalid/amount mismatch', async () => {
    const tfRes = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Transfer Webhook Buyer',
        paymentMethod: 'bank_transfer',
        paymentReference: 'TRF-BCA-INITIAL',
        items: [{ productId: prodJaheId, quantity: 2 }],
      },
    });
    assert.equal(tfRes.status, 201);
    assert.equal(tfRes.data.transaction.canonicalPaymentStatus, 'MENUNGGU_VERIFIKASI');
    const orderNumber = tfRes.data.transaction.orderNumber;
    const totalAmount = tfRes.data.transaction.totalAmount;

    // Scenario 12: Invalid HMAC signature -> 401
    const badBody = JSON.stringify({ orderNumber, status: 'PAID', amount: totalAmount });
    const badSig = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      rawBody: badBody,
      headers: { 'x-dgoinks-signature': 'sha256=' + '0'.repeat(64) },
    });
    assert.equal(badSig.status, 401);

    // Scenario 13: Mismatched amount -> 400
    const mismatchBody = JSON.stringify({
      orderNumber,
      status: 'PAID',
      amount: totalAmount - 1000,
      externalTransactionId: 'EXT-MISMATCH-1',
    });
    const mismatchRes = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      rawBody: mismatchBody,
      headers: {
        'x-dgoinks-signature': signWebhookPayload(process.env.PAYMENT_WEBHOOK_SECRET!, mismatchBody),
      },
    });
    assert.equal(mismatchRes.status, 400);

    // Scenario 11: Valid signed HMAC webhook -> 200 PAID + replay idempotent
    const validBody = JSON.stringify({
      orderNumber,
      status: 'PAID',
      amount: totalAmount,
      externalTransactionId: 'EXT-SETTLE-3101',
    });
    const validSig = signWebhookPayload(process.env.PAYMENT_WEBHOOK_SECRET!, validBody);
    const okRes = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      rawBody: validBody,
      headers: { 'x-dgoinks-signature': validSig },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.paymentStatus, 'paid');

    const replayRes = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      rawBody: validBody,
      headers: { 'x-dgoinks-signature': validSig },
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.data.idempotentReplay, true);
  });

  test('Scenarios 14-16: Tolak Pembayaran, Batal Sebelum Lunas (restorasi reservasi), & Blokir Batal setelah Lunas', async () => {
    const db = getDb()!;
    const [balStart] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));

    // Create unpaid QRIS #1 for reject + release
    const r1 = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Buyer Reject Test',
        paymentMethod: 'qris_manual',
        items: [{ productId: prodJaheId, quantity: 2 }],
      },
    });
    assert.equal(r1.status, 201);

    // Scenario 14: Reject payment with cancelOrderOnReject: true -> restores stock cleanly
    const rejRes = await apiJson(`/api/hub/pos/transactions/${r1.data.transaction.id}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: { decision: 'reject', notes: 'Mutasi tidak masuk', cancelOrderOnReject: true },
    });
    assert.equal(rejRes.status, 200);
    assert.equal(rejRes.data.paymentStatus, 'FAILED');

    // Create unpaid QRIS #2 for explicit pre-payment cancel
    const r2 = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Buyer Cancel Test',
        paymentMethod: 'qris_manual',
        items: [{ productId: prodJaheId, quantity: 2 }],
      },
    });
    assert.equal(r2.status, 201);

    // Scenario 15: Cancel unpaid POS tx restores reserved stock
    const canRes = await apiJson(`/api/hub/pos/transactions/${r2.data.transaction.id}/cancel`, {
      method: 'POST',
      cookie: hubACookie,
      body: { reason: 'Pembeli batal di kasir' },
    });
    assert.equal(canRes.status, 200);
    assert.equal(canRes.data.canonicalPaymentStatus, 'DIBATALKAN');

    const [balEnd] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));
    assert.equal(balEnd.quantityAvailable, balStart.quantityAvailable);
    assert.equal(balEnd.quantityReserved, balStart.quantityReserved);

    // Scenario 16: Blocking cancel on already-PAID order (must use Retur / Refund)
    const blockCancel = await apiJson(`/api/hub/pos/transactions/${paidCashTxId}/cancel`, {
      method: 'POST',
      cookie: hubACookie,
      body: { reason: 'Coba batal transaksi lunas' },
    });
    assert.equal(blockCancel.status, 400);
  });

  test('Scenarios 17-22: Promo resmi, Promo ilegal, Biaya Admin resmi/ilegal, Harga Reseller, Affiliate + Anti Self-Referral, & Pickup PKP', async () => {
    const db = getDb()!;

    // Scenario 17 & 19: Valid Promo SEHAT10 (10% of 100.000 = 10.000) + Approved Fee PACKING_KADO (5.000) = Total 95.000
    const promoAndFeeOk = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Buyer Promo & Fee',
        paymentMethod: 'cash',
        promoCode: 'SEHAT10',
        feeCode: 'PACKING_KADO',
        cashAmountReceived: 100000,
        items: [{ productId: prodMaduId, quantity: 1 }],
      },
    });
    assert.equal(promoAndFeeOk.status, 201, JSON.stringify(promoAndFeeOk.data));
    assert.equal(promoAndFeeOk.data.transaction.subtotalAmount, 100000);
    assert.equal(promoAndFeeOk.data.transaction.discountAmount, 10000);
    assert.equal(promoAndFeeOk.data.transaction.feeAmount, 5000);
    assert.equal(promoAndFeeOk.data.transaction.totalAmount, 95000);
    assert.equal(promoAndFeeOk.data.transaction.changeAmount, 5000);

    // Scenario 18: Unauthorized promo code blocked -> 400
    const badPromo = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Buyer Bad Promo',
        paymentMethod: 'cash',
        promoCode: 'DISKON_LIAR99',
        cashAmountReceived: 100000,
        items: [{ productId: prodMaduId, quantity: 1 }],
      },
    });
    assert.equal(badPromo.status, 400);

    // Scenario 19b: Unapproved extra fee blocked -> 400
    const badFee = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Buyer Bad Fee',
        paymentMethod: 'cash',
        feeAmount: 7777,
        cashAmountReceived: 110000,
        items: [{ productId: prodMaduId, quantity: 1 }],
      },
    });
    assert.equal(badFee.status, 400);

    // Scenario 20: Reseller tier auto-resolved + custom price undercutting blocked -> 400
    const underCut = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Buyer Undercut',
        paymentMethod: 'cash',
        cashAmountReceived: 50000,
        items: [{ productId: prodJaheId, quantity: 1, unitPrice: 1000 }],
      },
    });
    assert.equal(underCut.status, 400);

    const rslLookup = await apiJson(`/api/hub/pos/lookup-buyer?q=${encodeURIComponent(resellerMemberId)}`, {
      cookie: hubACookie,
    });
    assert.equal(rslLookup.status, 200);
    assert.equal(rslLookup.data.matches[0]?.suggestedBuyerType, 'reseller');
    const rslSale = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'reseller',
        buyerMemberId: resellerMemberId,
        fulfillmentKind: 'direct_sale',
        paymentMethod: 'cash',
        cashAmountReceived: 80000,
        items: [{ productId: prodJaheId, quantity: 2 }],
      },
    });
    assert.equal(rslSale.status, 201, JSON.stringify(rslSale.data));
    assert.equal(rslSale.data.transaction.totalAmount, 76000); // Reseller tier 38.000 * 2

    // Scenario 21a: Affiliate attribution self-referral blocked -> 400
    const selfRefBlocked = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Rani Self Referral',
        buyerPhone: '+6281200001003', // Matches affiliate owner WA
        affiliateCode,
        paymentMethod: 'cash',
        cashAmountReceived: 100000,
        items: [{ productId: prodJaheId, quantity: 2 }],
      },
    });
    assert.equal(selfRefBlocked.status, 400);

    // Scenario 21b + 22: Valid Affiliate POS Pickup Sale -> awards commission & creates PKP record
    const affPickup = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'registered_customer',
        buyerMemberId: memberId,
        fulfillmentKind: 'pickup_order',
        affiliateCode,
        paymentMethod: 'cash',
        cashAmountReceived: 180000,
        items: [{ productId: prodMaduId, quantity: 2 }], // Member tier: 90.000 * 2 = 180.000
      },
    });
    assert.equal(affPickup.status, 201);
    assert.equal(affPickup.data.transaction.affiliateCode, affiliateCode);
    partialRefundTxId = affPickup.data.transaction.id;

    const comms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, affPickup.data.transaction.orderId));
    assert.ok(comms.length > 0);

    const detailPickup = await apiJson(`/api/hub/pickups`, { cookie: hubACookie });
    assert.equal(detailPickup.status, 200);
    assert.ok(
      detailPickup.data.items.some((p: any) => p.orderId === affPickup.data.transaction.orderId)
    );
  });

  test('Scenarios 23-25: Partial Return+Restock, Blokir Over-Return, & Damaged Full Return+Reversal Komisi', async () => {
    const db = getDb()!;
    const detail = await apiJson(`/api/hub/pos/transactions/${partialRefundTxId}`, { cookie: hubACookie });
    assert.equal(detail.status, 200);
    const posItem = detail.data.transaction.items[0];
    const [balBefore] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodMaduId)));

    // Scenario 23: Return 1 of 2 items with restockReturnedItems: true -> stock +1, DIKEMBALIKAN_SEBAGIAN
    const partRet = await apiJson(`/api/hub/pos/transactions/${partialRefundTxId}/refund`, {
      method: 'POST',
      cookie: hubACookie,
      body: {
        reason: 'Pembeli kembalikan 1 botol berlebih',
        refundMethod: 'cash',
        restockReturnedItems: true,
        items: [{ posItemId: posItem.id, quantity: 1 }],
      },
    });
    assert.equal(partRet.status, 200);
    assert.equal(partRet.data.isFullRefund, false);
    assert.equal(partRet.data.refundDelta, 90000);
    assert.equal(partRet.data.canonicalPaymentStatus, 'DIKEMBALIKAN_SEBAGIAN');

    const [balAfterRestock] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodMaduId)));
    assert.equal(balAfterRestock.quantityAvailable, balBefore.quantityAvailable + 1);

    // Scenario 24: Over-return quantity (try returning 2 when only 1 left) -> 400
    const overRet = await apiJson(`/api/hub/pos/transactions/${partialRefundTxId}/refund`, {
      method: 'POST',
      cookie: hubACookie,
      body: {
        reason: 'Coba retur melebihi sisa',
        refundMethod: 'cash',
        items: [{ posItemId: posItem.id, quantity: 2 }],
      },
    });
    assert.equal(overRet.status, 400);

    // Scenario 25: Damaged return of remaining 1 item (`restockReturnedItems: false`) -> stock NOT increased, full refund + full commission reversal
    const dmgRet = await apiJson(`/api/hub/pos/transactions/${partialRefundTxId}/refund`, {
      method: 'POST',
      cookie: hubACookie,
      body: {
        reason: 'Kemasan penyok saat pengiriman',
        refundMethod: 'cash',
        restockReturnedItems: false,
        items: [{ posItemId: posItem.id, quantity: 1 }],
      },
    });
    assert.equal(dmgRet.status, 200);
    assert.equal(dmgRet.data.isFullRefund, true);
    assert.equal(dmgRet.data.canonicalPaymentStatus, 'DIKEMBALIKAN_PENUH');

    const [balAfterDmg] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodMaduId)));
    assert.equal(balAfterDmg.quantityAvailable, balAfterRestock.quantityAvailable);

    const commsAfter = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, detail.data.transaction.orderId));
    assert.ok(commsAfter.every((c) => ['reversed', 'cancelled', 'partially_reversed'].includes(String(c.status))));
  });

  test('Scenarios 26-27: Kerahasiaan Struk (Tanpa HPP/Margin/Komisi), Print/Reprint Watermark Non-Mutating, & Setting Printer', async () => {
    // Scenario 26: Fetch receipt and print twice -> initial print vs SALINAN reprint
    const recRes = await apiJson(`/api/hub/pos/receipts/${paidCashReceiptId}`, { cookie: hubACookie });
    assert.equal(recRes.status, 200);
    const snapJson = JSON.stringify(recRes.data.snapshot).toLowerCase();
    for (const forbiddenKey of ['hpp', 'wholesale', 'margin', 'commission']) {
      assert.equal(snapJson.includes(forbiddenKey), false, `Receipt snapshot leaked ${forbiddenKey}`);
    }
    assert.equal(recRes.data.receipt.reprintCount, 0);

    const p1 = await apiJson(`/api/hub/pos/receipts/${paidCashReceiptId}/print-log`, {
      method: 'POST',
      cookie: hubACookie,
      body: { printAction: 'INITIAL_PRINT', paperWidth: '80mm', printerType: 'browser', copies: 1 },
    });
    assert.equal(p1.status, 201);
    assert.equal(p1.data.isCopyWatermark, false);
    assert.equal(p1.data.reprintCount, 0);

    const p2 = await apiJson(`/api/hub/pos/receipts/${paidCashReceiptId}/print-log`, {
      method: 'POST',
      cookie: hubACookie,
      body: { printAction: 'REPRINT', isReprint: true, paperWidth: '58mm', printerType: 'thermal_bluetooth', copies: 1 },
    });
    assert.equal(p2.status, 201);
    assert.equal(p2.data.isCopyWatermark, true);
    assert.equal(p2.data.reprintCount, 1);

    // Scenario 27: Persist Hub Printer Settings
    const putSet = await apiJson('/api/hub/pos/printer-settings', {
      method: 'PUT',
      cookie: hubACookie,
      body: {
        printerType: 'thermal_usb',
        paperWidth: '58mm',
        marginMm: 2,
        fontSize: 'compact',
        copies: 2,
        autoPrint: true,
        showLogo: true,
        showSku: false,
        showCashier: true,
        showCustomer: true,
        closingMessage: 'Terima kasih — Hub Bandung Alpha',
      },
    });
    assert.equal(putSet.status, 200);
    assert.equal(putSet.data.settings.paperWidth, '58mm');
    assert.equal(putSet.data.settings.printerType, 'thermal_usb');
    assert.equal(putSet.data.settings.autoPrint, true);

    const getSet = await apiJson('/api/hub/pos/printer-settings', { cookie: hubACookie });
    assert.equal(getSet.status, 200);
    assert.equal(getSet.data.settings.paperWidth, '58mm');
    assert.equal(getSet.data.settings.showSku, false);
  });

  test('Scenarios 28-29: Filter Riwayat Transaksi Server, Double-Tap Idempotency, & Konkurensi Stok Terakhir', async () => {
    // Scenario 28: Transaction history filter & sourceType
    const histAll = await apiJson('/api/hub/transactions?datePreset=today&paymentMethod=qris_manual', {
      cookie: hubACookie,
    });
    assert.equal(histAll.status, 200);
    assert.ok(histAll.data.items.some((it: any) => it.id === qrisTxId && it.sourceType === 'hub_pos'));

    // Scenario 29a: Double-tap with identical idempotencyKey -> 1 created + 1 replay
    const idemKey = 'idem-pos31-double-tap-001';
    const firstTap = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        idempotencyKey: idemKey,
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Double Tap Test',
        paymentMethod: 'cash',
        cashAmountReceived: 50000,
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(firstTap.status, 201);

    const secondTap = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        idempotencyKey: idemKey,
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Double Tap Test',
        paymentMethod: 'cash',
        cashAmountReceived: 50000,
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(secondTap.status, 200);
    assert.equal(secondTap.data.idempotentReplay, true);
    assert.equal(secondTap.data.transaction.id, firstTap.data.transaction.id);

    // Scenario 29b: Concurrent checkout on last 1 remaining unit of prodLimitedId -> 1 succeeds (201), 1 conflicts (409)
    const [race1, race2] = await Promise.all([
      apiJson('/api/hub/pos/transactions', {
        method: 'POST',
        cookie: hubACookie,
        body: {
          buyerType: 'guest_customer',
          fulfillmentKind: 'direct_sale',
          buyerName: 'Race Cashier 1',
          paymentMethod: 'cash',
          cashAmountReceived: 75000,
          items: [{ productId: prodLimitedId, quantity: 1 }],
        },
      }),
      apiJson('/api/hub/pos/transactions', {
        method: 'POST',
        cookie: hubACookie,
        body: {
          buyerType: 'guest_customer',
          fulfillmentKind: 'direct_sale',
          buyerName: 'Race Cashier 2',
          paymentMethod: 'cash',
          cashAmountReceived: 75000,
          items: [{ productId: prodLimitedId, quantity: 1 }],
        },
      }),
    ]);
    const statuses = [race1.status, race2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
  });

  test('Scenarios 30-31: Rekap & Tutup Kasir (Cash vs QRIS vs Transfer, Guard Selisih) serta Isolasi Antar-Hub & RBAC', async () => {
    // Scenario 31: Cross-Hub Hub B blocked (403) + non-Hub user blocked (403) + Hub permission gating on verify/refund
    const crossSession = await apiJson(`/api/hub/pos/sessions/${openSessionId}/summary`, {
      cookie: hubBCookie,
    });
    assert.equal(crossSession.status, 403);

    const crossReceipt = await apiJson(`/api/hub/pos/receipts/${paidCashReceiptId}`, {
      cookie: hubBCookie,
    });
    assert.equal(crossReceipt.status, 403);

    const nonHubBlocked = await apiJson(`/api/hub/pos/sessions/current`, {
      cookie: limitedCashierCookie,
    });
    assert.equal(nonHubBlocked.status, 403);

    // Disable incoming_orders permission on Hub A -> verify & refund endpoints return 403
    const revokePerm = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { permissions: { incoming_orders: false } },
    });
    assert.equal(revokePerm.status, 200);

    const limitedVerifyBlocked = await apiJson(`/api/hub/pos/transactions/${qrisTxId}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: { decision: 'verify' },
    });
    assert.equal(limitedVerifyBlocked.status, 403);

    const limitedRefundBlocked = await apiJson(`/api/hub/pos/transactions/${paidCashTxId}/refund`, {
      method: 'POST',
      cookie: hubACookie,
      body: { reason: 'Coba refund tanpa izin', refundMethod: 'cash' },
    });
    assert.equal(limitedRefundBlocked.status, 403);

    const restorePerm = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { permissions: { incoming_orders: true } },
    });
    assert.equal(restorePerm.status, 200);

    // Scenario 30: Recap separates Cash vs QRIS vs Transfer Bank & requires varianceNote when actualCash != expectedCash
    const recapRes = await apiJson(`/api/hub/pos/sessions/${openSessionId}/summary`, {
      cookie: hubACookie,
    });
    assert.equal(recapRes.status, 200);
    assert.ok(recapRes.data.recap.cashSalesTotal > 0);
    assert.ok(recapRes.data.recap.qrisSalesTotal > 0);
    assert.ok(recapRes.data.recap.bankTransferSalesTotal > 0);
    assert.ok(recapRes.data.recap.cashRefundsTotal >= 180000);
    const expectedCash = recapRes.data.recap.expectedCashAmount;

    // Close with variance WITHOUT note -> 400
    const badClose = await apiJson(`/api/hub/pos/sessions/${openSessionId}/close`, {
      method: 'POST',
      cookie: hubACookie,
      body: { actualCashAmount: expectedCash - 5000 },
    });
    assert.equal(badClose.status, 400);

    // Close with variance WITH note -> 200 CLOSED
    const okClose = await apiJson(`/api/hub/pos/sessions/${openSessionId}/close`, {
      method: 'POST',
      cookie: hubACookie,
      body: {
        actualCashAmount: expectedCash - 5000,
        varianceNote: 'Selisih Rp 5.000 pembulatan uang receh shift pagi',
      },
    });
    assert.equal(okClose.status, 200);
    assert.equal(okClose.data.session.status, 'CLOSED');
    assert.equal(okClose.data.varianceAmount, -5000);
    assert.equal(okClose.data.varianceStatus, 'SHORTAGE');
  });
});
