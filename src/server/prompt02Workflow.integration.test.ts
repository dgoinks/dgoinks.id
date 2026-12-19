import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { and, eq } from 'drizzle-orm';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  administrativeNotifications,
  auditLogs,
  commissionRecords,
  financialAuditLogs,
  fulfillments,
  hubPosTransactions,
  hubStockExtensions,
  inventoryBalances,
  notifications,
  payments,
  productCategories,
  productPrices,
  products,
  systemSettings,
} from '../db/schema';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-prompt02-${Date.now()}.sqlite`);

describe('PROMPT 02 — DGOINKS Hub Mobile Operational Workflow Integration Tests (TEST 1–TEST 7)', () => {
  let server: Server;
  let baseUrl = '';
  let originalDbUrl: string | undefined;
  let originalDbToken: string | undefined;
  let originalWebhookSecret: string | undefined;

  let superAdminCookie = '';
  let hubACookie = '';
  let hubAUserId = '';
  let hubAPartnerId = '';
  let hubAWarehouseId = '';

  let hubBCookie = '';
  let hubBPartnerId = '';

  let memberCookie = '';
  let memberUserId = '';
  let affiliateCookie = '';
  let affiliateUserId = '';
  let affiliateCode = '';

  const prodJaheId = 'prod-p02-jahe';
  const prodMaduId = 'prod-p02-madu';

  async function apiJson(
    urlPath: string,
    options: {
      method?: string;
      body?: unknown;
      cookie?: string;
      headers?: Record<string, string>;
    } = {}
  ) {
    const headers: Record<string, string> = {
      ...(options.headers ?? {}),
    };
    if (options.cookie) headers.Cookie = options.cookie;
    let bodyStr: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      bodyStr = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }

    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: options.method ?? 'GET',
      headers,
      body: bodyStr,
    });
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];
    const cookieHeader = setCookies
      .map((c) => c.split(';')[0]?.trim())
      .filter(Boolean)
      .join('; ');

    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data, cookie: cookieHeader, rawText: text };
  }

  async function registerUser(fullName: string, email: string, phone: string) {
    const reg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        fullName,
        email,
        phoneWhatsapp: phone,
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    return { cookie: reg.cookie, user: reg.data.user };
  }

  async function onboardAndActivateHub(opts: {
    ownerName: string;
    email: string;
    phone: string;
    hubName: string;
    cityProvince: string;
    district: string;
    cashPaymentEnabled: boolean;
  }) {
    const reg = await registerUser(opts.ownerName, opts.email, opts.phone);
    const apply = await apiJson('/api/hub/apply', {
      method: 'POST',
      cookie: reg.cookie,
      body: {
        ownerName: opts.ownerName,
        hubName: opts.hubName,
        streetAddress: `Jl. Operasional ${opts.hubName} No. 12`,
        cityProvince: opts.cityProvince,
        district: opts.district,
        operationalPhone: opts.phone,
        email: opts.email,
        operatingHours: '08:00 - 17:00 WIB',
        storageCapacityNote: 'Gudang higienis berpendingin',
        documentReferences: ['KTP', 'Foto Lokasi Hub'],
        businessSummary: 'Melayani pickup, delivery lokal, dan kasir POS.',
        acceptTerms: true,
      },
    });
    assert.equal(apply.status, 201, JSON.stringify(apply.data));
    const appId = apply.data.id ?? apply.data.applicationId;

    const appApprove = await apiJson(`/api/admin/applications/${appId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Hub disetujui.' },
    });
    assert.equal(appApprove.status, 200, JSON.stringify(appApprove.data));

    const st = await apiJson('/api/hub/me/status', { cookie: reg.cookie });
    const partnerId = st.data.partnerProfile.id;
    const warehouseId = st.data.warehouse.id;

    const act = await apiJson(`/api/enterprise/hubs/${partnerId}/activate`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Aktivasi DGOINKS Hub Operasional' },
    });
    assert.equal(act.status, 200, JSON.stringify(act.data));

    const cfg = await apiJson(`/api/enterprise/hubs/${partnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        pickupEnabled: true,
        deliveryEnabled: true,
        deliveryTariffMode: 'flat',
        deliveryFlatFeeAmount: 12000,
        deliveryCoverageAreas: ['Jakarta Selatan', 'Bandung'],
        posEnabled: true,
        cashPaymentEnabled: opts.cashPaymentEnabled,
        isPublicListed: true,
      },
    });
    assert.equal(cfg.status, 200, JSON.stringify(cfg.data));

    return { cookie: reg.cookie, userId: reg.user.id, partnerId, warehouseId };
  }

  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.PAYMENT_WEBHOOK_SECRET = 'prompt02-webhook-secret-key';

    resetDbClientCache();
    const boot = await bootstrapTursoDatabase();
    assert.equal(boot.connected, true);
    assert.equal(boot.synced, true);

    const app = express();
    app.use(
      express.json({
        verify: (req, _res, buf) => {
          (req as any).rawBody = buf;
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

    const adminRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Pusat',
        email: 'admin.prompt02@dgoinks.id',
        phoneWhatsapp: '+6281100009001',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    superAdminCookie = adminRes.cookie;

    const db = getDb()!;
    await db
      .insert(productCategories)
      .values({
        id: 'cat-p02',
        slug: 'minuman-herbal-p02',
        name: 'Minuman Herbal',
        description: 'Produk resmi PT AINK JAYA SEJAHTERA',
        sortOrder: 1,
      })
      .onConflictDoNothing();

    await db
      .insert(products)
      .values([
        {
          id: prodJaheId,
          slug: 'jahe-p02',
          sku: 'DGO-P02-01',
          name: 'DGOINKS Jahe Merah Premium',
          categoryId: 'cat-p02',
          packagingInfo: 'Pouch 250g',
          priceAmount: 100000,
          currency: 'IDR',
          unitLabel: 'pouch',
          shortDescription: 'Jahe merah asli.',
          description: 'Jahe merah murni.',
          intendedUse: 'Harian',
          imageUrl: 'https://example.com/jahe.jpg',
          status: 'active',
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
          commissionRateBps: 500,
        },
        {
          id: prodMaduId,
          slug: 'madu-p02',
          sku: 'DGO-P02-02',
          name: 'DGOINKS Madu Hutan 350ml',
          categoryId: 'cat-p02',
          packagingInfo: 'Botol 350ml',
          priceAmount: 120000,
          currency: 'IDR',
          unitLabel: 'botol',
          shortDescription: 'Madu hutan alami.',
          description: 'Madu hutan.',
          intendedUse: 'Harian',
          imageUrl: 'https://example.com/madu.jpg',
          status: 'active',
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
          commissionRateBps: 500,
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(productPrices)
      .values([
        { id: 'p02-ret-1', productId: prodJaheId, priceType: 'retail', amount: 100000, currency: 'IDR', isActive: true },
        { id: 'p02-mem-1', productId: prodJaheId, priceType: 'member', amount: 90000, currency: 'IDR', isActive: true },
        { id: 'p02-hub-1', productId: prodJaheId, priceType: 'hub', amount: 60000, currency: 'IDR', isActive: true },
        { id: 'p02-ret-2', productId: prodMaduId, priceType: 'retail', amount: 120000, currency: 'IDR', isActive: true },
        { id: 'p02-mem-2', productId: prodMaduId, priceType: 'member', amount: 110000, currency: 'IDR', isActive: true },
        { id: 'p02-hub-2', productId: prodMaduId, priceType: 'hub', amount: 75000, currency: 'IDR', isActive: true },
      ])
      .onConflictDoNothing();

    // Seed company-authorized POS promo rule
    await db
      .insert(systemSettings)
      .values({
        id: crypto.randomUUID(),
        settingGroup: 'pos',
        settingKey: 'pos.authorized_promos',
        valueJson: JSON.stringify([
          {
            code: 'DGO10',
            discountType: 'percent',
            value: 10,
            minSubtotal: 50000,
            maxDiscount: 25000,
            isActive: true,
          },
        ]),
        isSensitive: false,
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          valueJson: JSON.stringify([
            {
              code: 'DGO10',
              discountType: 'percent',
              value: 10,
              minSubtotal: 50000,
              maxDiscount: 25000,
              isActive: true,
            },
          ]),
        },
      });

    for (const pid of [prodJaheId, prodMaduId]) {
      const adj = await apiJson('/api/operations/inventory/adjustments', {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          productId: pid,
          warehouseId: 'wh-main-central',
          quantity: 500,
          movementType: 'adjustment_increase',
          reason: 'Stok Gudang Pusat PT AINK JAYA SEJAHTERA',
        },
      });
      assert.equal(adj.status, 200);
    }

    // Affiliate reseller setup
    const affReg = await registerUser('Nadia Affiliate', 'nadia.aff.p02@example.com', '+6281200009010');
    affiliateCookie = affReg.cookie;
    affiliateUserId = affReg.user.id;
    const rslApp = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: affiliateCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Nadia Affiliate',
        companyOrStoreName: 'Nadia Herbal',
        phoneWhatsapp: '+6281200009010',
        cityProvince: 'Jakarta Selatan',
        district: 'Tebet',
        businessSummary: 'Promosi affiliate resmi.',
      },
    });
    assert.equal(rslApp.status, 201);
    const appRslId = rslApp.data.item.id;
    await apiJson(`/api/partnership/applications/${appRslId}/agreement`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { accepted: true, signatureText: 'Nadia Affiliate' },
    });
    await apiJson(`/api/partnership/applications/${appRslId}/submit`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: {},
    });
    const rslInitApprove = await apiJson(`/api/enterprise/partnership/applications/${appRslId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'initial_approve', reason: 'Syarat lengkap, buka tagihan Rp50.000.' },
    });
    assert.equal(rslInitApprove.status, 200, JSON.stringify(rslInitApprove.data));
    await apiJson(`/api/partnership/applications/${appRslId}/payment/initiate`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    await apiJson(`/api/partnership/applications/${appRslId}/payment/proof`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { gatewayReference: 'QR-P02-AFF', proofNotes: 'Lunas' },
    });
    const rslVerPay = await apiJson(`/api/enterprise/partnership/applications/${appRslId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'verify_payment', reason: 'Valid QRIS' },
    });
    assert.equal(rslVerPay.status, 200, JSON.stringify(rslVerPay.data));
    const rslApprove = await apiJson(`/api/enterprise/partnership/applications/${appRslId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', activateImmediately: true, reason: 'Aktif' },
    });
    assert.equal(rslApprove.status, 200, JSON.stringify(rslApprove.data));
    const affOv = await apiJson('/api/affiliate/overview', { cookie: affiliateCookie });
    assert.equal(affOv.status, 200, JSON.stringify(affOv.data));
    affiliateCode = affOv.data.profile.affiliateCode;
    assert.ok(affiliateCode);

    // Member buyer
    const memReg = await registerUser('Bima Member', 'bima.mem.p02@example.com', '+6281200009020');
    memberCookie = memReg.cookie;
    memberUserId = memReg.user.id;

    // Hub A & Hub B
    const hubA = await onboardAndActivateHub({
      ownerName: 'Surya Hub A',
      email: 'surya.huba.p02@example.com',
      phone: '+6281200009030',
      hubName: 'DGOINKS Hub Tebet',
      cityProvince: 'Jakarta Selatan, DKI Jakarta',
      district: 'Tebet',
      cashPaymentEnabled: true,
    });
    hubACookie = hubA.cookie;
    hubAUserId = hubA.userId;
    hubAPartnerId = hubA.partnerId;
    hubAWarehouseId = hubA.warehouseId;

    const hubB = await onboardAndActivateHub({
      ownerName: 'Wulan Hub B',
      email: 'wulan.hubb.p02@example.com',
      phone: '+6281200009040',
      hubName: 'DGOINKS Hub Dago',
      cityProvince: 'Bandung, Jawa Barat',
      district: 'Coblong',
      cashPaymentEnabled: false,
    });
    hubBCookie = hubB.cookie;
    hubBPartnerId = hubB.partnerId;
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      if (server) server.close(() => resolve());
      else resolve();
    });
    resetDbClientCache();
    if (originalDbUrl !== undefined) process.env.TURSO_DATABASE_URL = originalDbUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (originalDbToken !== undefined) process.env.TURSO_AUTH_TOKEN = originalDbToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (originalWebhookSecret !== undefined) process.env.PAYMENT_WEBHOOK_SECRET = originalWebhookSecret;
    else delete process.env.PAYMENT_WEBHOOK_SECRET;
    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // Ignore cleanup errors
    }
  });

  let orderDeliveryId = '';
  let orderPickupId = '';

  test('TEST 4 (part 1 — Initial Hub Procurement Draft -> Edit Qty -> Submit -> Admin Lifecycle -> Goods Receipt + Notifications)', async () => {
    // 1. Create PO as DRAFT (submitNow: false)
    const draftPo = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        sourceType: 'hq',
        sourceWarehouseId: 'wh-main-central',
        paymentMethod: 'bank_transfer',
        paymentTerms: 'prepaid',
        saveAsDraft: true,
        notes: 'Draft stok awal Hub Tebet',
        items: [
          { productId: prodJaheId, quantity: 10 },
          { productId: prodMaduId, quantity: 5 },
        ],
      },
    });
    assert.equal(draftPo.status, 201, JSON.stringify(draftPo.data));
    assert.equal(draftPo.data.status, 'DRAFT');
    const poId = draftPo.data.id;

    // 2. Edit draft quantities inline & submit via PATCH /api/hub/procurement/:id
    const editPo = await apiJson(`/api/hub/procurement/${poId}`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: {
        items: [
          { productId: prodJaheId, quantity: 14 },
          { productId: prodMaduId, quantity: 12 },
        ],
        submit: true,
        notes: 'Final submit stok Hub Tebet',
      },
    });
    assert.equal(editPo.status, 200, JSON.stringify(editPo.data));
    assert.equal(editPo.data.status, 'SUBMITTED');
    assert.equal(editPo.data.totalAmount, 14 * 60000 + 12 * 75000);

    // 3. Admin approves + requests payment -> triggers real hub_po_* notification
    for (const action of ['approve', 'request_payment']) {
      const r = await apiJson(`/api/enterprise/hub-procurement/${poId}/review`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action, notes: `Tahap ${action}` },
      });
      assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.data)}`);
    }

    // 4. Hub submits payment reference (PATCH) -> triggers Admin notification
    const payRef = await apiJson(`/api/hub/procurement/${poId}/payment-reference`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: { paymentReference: 'TRF-P02-HUBA-001', notes: 'Transfer BCA Pusat' },
    });
    assert.equal(payRef.status, 200, JSON.stringify(payRef.data));

    const poListAdmin = await apiJson('/api/enterprise/hub-procurement', { cookie: superAdminCookie });
    const poRow = poListAdmin.data.items.find((p: any) => p.id === poId);
    const jaheItem = poRow.items.find((i: any) => i.productId === prodJaheId);
    const maduItem = poRow.items.find((i: any) => i.productId === prodMaduId);

    for (const action of ['verify_payment', 'start_processing', 'ready_to_ship', 'dispatch']) {
      const r = await apiJson(`/api/enterprise/hub-procurement/${poId}/review`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          action,
          ...(action === 'dispatch'
            ? {
                courierName: 'Armada Pusat PT AINK',
                trackingNumber: 'P02-AWB-001',
                dispatchQuantities: { [jaheItem.id]: 14, [maduItem.id]: 12 },
              }
            : {}),
        },
      });
      assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.data)}`);
    }

    // 5. Partial + damaged Goods Receipt (Jahe: 12 good + 1 damaged = 13 of 14; Madu: 12 good)
    const grn = await apiJson('/api/hub/goods-receipts', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        procurementOrderId: poId,
        notes: '1 pouch Jahe bocor di ekspedisi',
        items: [
          { procurementItemId: jaheItem.id, productId: prodJaheId, quantityReceivedGood: 12, quantityDamaged: 1 },
          { procurementItemId: maduItem.id, productId: prodMaduId, quantityReceivedGood: 12, quantityDamaged: 0 },
        ],
      },
    });
    assert.equal(grn.status, 201, JSON.stringify(grn.data));
    assert.equal(grn.data.hasDiscrepancy, true);
    assert.equal(grn.data.procurementStatus, 'PARTIALLY_RECEIVED');

    const db = getDb()!;
    const [jaheBal] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));
    assert.equal(jaheBal.quantityAvailable, 12);

    const [jaheExt] = await db
      .select()
      .from(hubStockExtensions)
      .where(and(eq(hubStockExtensions.warehouseId, hubAWarehouseId), eq(hubStockExtensions.productId, prodJaheId)));
    assert.equal(jaheExt.quantityUnsellable, 1);

    // Check real DB notifications for Hub owner and Admin
    const hubNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUserId, hubAUserId));
    assert.ok(hubNotifs.some((n) => n.notificationType === 'hub_po_approved'));
    assert.ok(hubNotifs.some((n) => n.notificationType === 'hub_po_dispatched'));
    assert.ok(hubNotifs.some((n) => n.notificationType === 'hub_goods_received'));

    const adminNotifs = await db.select().from(administrativeNotifications);
    assert.ok(adminNotifs.some((a) => a.title.includes('Bukti Bayar Pengadaan PO')));
    assert.ok(adminNotifs.some((a) => a.title.includes('Selisih Penerimaan Barang Hub')));
  });

  test('TEST 1 & TEST 2 — Hub Payment Profile Gate, Checkout Reservation, Proof Upload, Anti-Double-Verify 409, Webhook Idempotency, Profile Edit Reset', async () => {
    const saveProf = await apiJson('/api/hub/payment-profile', {
      method: 'PUT',
      cookie: hubACookie,
      body: {
        paymentBankName: 'Mandiri',
        paymentAccountNumber: '1330099887766',
        paymentAccountHolder: 'Hub Tebet Jaya',
        paymentQrisMerchantId: 'QRIS-P02-HUBA',
        paymentQrisPayload: '00020101021126QRISP02HUBA',
        paymentQrisImageUrl: 'https://example.com/qris-p02.png',
        paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
        paymentIsPersonalAccount: false,
      },
    });
    assert.equal(saveProf.status, 200);
    assert.equal(saveProf.data.profile.verificationStatus, 'PENDING_VERIFICATION');

    // Unverified Hub blocked at checkout
    const unverifiedTry = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'bank_transfer',
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(unverifiedTry.status, 400, JSON.stringify(unverifiedTry.data));
    assert.equal(unverifiedTry.data.code, 'HUB_PAYMENT_PROFILE_UNVERIFIED');

    // Admin verifies Hub A payment profile
    const verifyProf = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/payment-profile/verify`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'VERIFIED', reason: 'Rekening Hub Tebet valid.' },
    });
    assert.equal(verifyProf.status, 200);

    // Public directory shows verified Hub with masked account
    const dir = await apiJson('/api/commerce/fulfillment-options');
    const listedHubA = dir.data.items.find((i: any) => i.partnerProfileId === hubAPartnerId);
    assert.ok(listedHubA);
    assert.equal(listedHubA.paymentProfileSummary.verificationStatus, 'VERIFIED');
    assert.equal(listedHubA.paymentProfileSummary.accountNumberMasked, '*********7766');
    assert.equal(JSON.stringify(dir.data).includes('1330099887766'), false);

    // Member places delivery order with affiliate attribution
    const click = await apiJson('/api/affiliate/click', {
      method: 'POST',
      body: { code: affiliateCode },
    });
    assert.equal(click.status, 200);

    const db = getDb()!;
    const [balBeforeOrder] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));

    const createOrder = await apiJson('/api/orders', {
      method: 'POST',
      cookie: `${memberCookie}; ${click.cookie}`,
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'bank_transfer',
        affiliateCode,
        guestShipping: {
          recipientName: 'Bima Member',
          phoneWhatsapp: '+6281200009020',
          streetLine: 'Jl. Tebet Dalam No. 8',
          district: 'Tebet',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
        },
        items: [{ productId: prodJaheId, quantity: 2 }],
      },
    });
    assert.equal(createOrder.status, 201, JSON.stringify(createOrder.data));
    orderDeliveryId = createOrder.data.order.id;

    // Verify stock reservation increased by 2 & available reduced by 2
    const [balAfterOrder] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));
    assert.equal(balAfterOrder.quantityAvailable, balBeforeOrder.quantityAvailable - 2);
    assert.equal(balAfterOrder.quantityReserved, balBeforeOrder.quantityReserved + 2);

    // Buyer uploads payment proof -> stays pending_verification (NEVER auto-paid)
    const uploadProof = await apiJson(`/api/orders/${orderDeliveryId}/payment-reference`, {
      method: 'PATCH',
      cookie: memberCookie,
      body: {
        paymentReference: 'TRF-BIMA-001',
        proofImageUrl: 'https://example.com/bima-proof.jpg',
        proofNotes: 'Transfer Mandiri ke Hub Tebet',
      },
    });
    assert.equal(uploadProof.status, 200, JSON.stringify(uploadProof.data));
    const [payRowAfterProof] = await db.select().from(payments).where(eq(payments.orderId, orderDeliveryId));
    assert.equal(payRowAfterProof.paymentStatus, 'pending_verification');

    // Hub A verifies payment -> PAID
    const verifyOrderPay = await apiJson(`/api/hub/orders/${orderDeliveryId}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: { decision: 'verify', reason: 'Dana mutasi masuk Mandiri Hub Tebet.' },
    });
    assert.equal(verifyOrderPay.status, 200, JSON.stringify(verifyOrderPay.data));
    assert.equal(verifyOrderPay.data.paymentStatus, 'paid');

    // TEST 2: Anti-double-verification returns 409 Conflict
    const doubleVerify = await apiJson(`/api/hub/orders/${orderDeliveryId}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: { decision: 'verify', reason: 'Coba verifikasi kedua kali' },
    });
    assert.equal(doubleVerify.status, 409, JSON.stringify(doubleVerify.data));
    assert.equal(doubleVerify.data.alreadyPaid, true);

    // TEST 2: Rejecting an already PAID payment also returns 409 Conflict
    const rejectPaid = await apiJson(`/api/hub/orders/${orderDeliveryId}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: { decision: 'reject', reason: 'Coba tolak pesanan yang sudah lunas' },
    });
    assert.equal(rejectPaid.status, 409, JSON.stringify(rejectPaid.data));

    // TEST 2: Webhook idempotency + downgrade rejection (409)
    const whOrderRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'qris_manual',
        items: [{ productId: prodMaduId, quantity: 1 }],
      },
    });
    assert.equal(whOrderRes.status, 201);
    orderPickupId = whOrderRes.data.order.id;
    const pickupOrderNum = whOrderRes.data.order.orderNumber;
    const pickupAmount = whOrderRes.data.order.totalAmount;

    const paidBody = JSON.stringify({
      orderNumber: pickupOrderNum,
      hubPartnerId: hubAPartnerId,
      merchantId: 'QRIS-P02-HUBA',
      amount: pickupAmount,
      status: 'PAID',
      externalTransactionId: 'WH-P02-100',
    });
    const paidSig = crypto
      .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!)
      .update(paidBody, 'utf8')
      .digest('hex');

    const wh1 = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': `sha256=${paidSig}` },
      body: paidBody,
    });
    assert.equal(wh1.status, 200);
    assert.equal(wh1.data.paymentStatus, 'paid');

    const wh2 = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': `sha256=${paidSig}` },
      body: paidBody,
    });
    assert.equal(wh2.status, 200);
    assert.equal(wh2.data.idempotentReplay, true);

    const downgradeBody = JSON.stringify({
      orderNumber: pickupOrderNum,
      hubPartnerId: hubAPartnerId,
      merchantId: 'QRIS-P02-HUBA',
      amount: pickupAmount,
      status: 'FAILED',
      externalTransactionId: 'WH-P02-DOWN',
    });
    const downgradeSig = crypto
      .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!)
      .update(downgradeBody, 'utf8')
      .digest('hex');
    const whDowngrade = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': `sha256=${downgradeSig}` },
      body: downgradeBody,
    });
    assert.equal(whDowngrade.status, 409, JSON.stringify(whDowngrade.data));

    // Hub changes account number -> status resets to PENDING_VERIFICATION, then Admin re-verifies
    const editProf = await apiJson('/api/hub/payment-profile', {
      method: 'PUT',
      cookie: hubACookie,
      body: {
        paymentBankName: 'Mandiri',
        paymentAccountNumber: '1330011223344',
        paymentAccountHolder: 'Hub Tebet Jaya',
        paymentQrisMerchantId: 'QRIS-P02-HUBA',
        paymentQrisPayload: '00020101021126QRISP02HUBA',
        paymentQrisImageUrl: 'https://example.com/qris-p02.png',
        paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
        paymentIsPersonalAccount: false,
      },
    });
    assert.equal(editProf.status, 200);
    assert.equal(editProf.data.profile.verificationStatus, 'PENDING_VERIFICATION');

    const reVerify = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/payment-profile/verify`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'VERIFIED', reason: 'Rekening baru verified.' },
    });
    assert.equal(reVerify.status, 200);
  });

  test('TEST 3 — Hub POS (Promo Rule Validation, Payment Reference, Low-Stock Notification) + Inventory & Valuation Reports', async () => {
    // 1. Check GET /api/hub/inventory returns categoryName, hubPrice, retailPrice
    const invRes = await apiJson('/api/hub/inventory', { cookie: hubACookie });
    assert.equal(invRes.status, 200);
    const jaheInv = invRes.data.items.find((i: any) => i.productId === prodJaheId);
    assert.ok(jaheInv);
    assert.equal(jaheInv.categoryName, 'Minuman Herbal');
    assert.equal(jaheInv.hubPrice, 60000);
    assert.equal(jaheInv.retailPrice, 100000);

    // 2. Unauthorized promo code MUST be rejected
    const badPromo = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Tamu Promo Palsu',
        paymentMethod: 'cash',
        cashAmountReceived: 100000,
        promoCode: 'DISKON_KASIR_BEBAS',
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(badPromo.status, 400);

    // 3. Valid authorized promo DGO10 + QRIS paymentReference drops stock from 10 to 4 (<= min threshold 5) -> triggers hub_low_stock
    const goodPos = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Pembeli POS Promo',
        paymentMethod: 'qris_manual',
        paymentReference: 'QRIS-REF-8821',
        promoCode: 'DGO10',
        items: [{ productId: prodJaheId, quantity: 6 }],
      },
    });
    assert.equal(goodPos.status, 201, JSON.stringify(goodPos.data));
    assert.equal(goodPos.data.transaction.subtotalAmount, 600000);
    assert.equal(goodPos.data.transaction.discountAmount, 25000); // capped at maxDiscountAmount 25,000
    assert.equal(goodPos.data.transaction.totalAmount, 575000);
    assert.equal(goodPos.data.transaction.authorizedPromoCode, 'DGO10');
    assert.equal(goodPos.data.transaction.paymentReference, 'QRIS-REF-8821');
    assert.equal(goodPos.data.requiresPaymentVerification, true);

    const verifyGoodPos = await apiJson(
      `/api/hub/pos/transactions/${goodPos.data.transaction.id}/verify-payment`,
      {
        method: 'POST',
        cookie: hubACookie,
        body: { decision: 'verify', paymentReference: 'QRIS-REF-8821' },
      }
    );
    assert.equal(verifyGoodPos.status, 200, JSON.stringify(verifyGoodPos.data));

    const db = getDb()!;
    const hubLowStockNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.recipientUserId, hubAUserId), eq(notifications.notificationType, 'hub_low_stock')));
    assert.ok(hubLowStockNotifs.length >= 1, 'Expected hub_low_stock notification after stock dropped <= threshold');

    const adminLowNotifs = await db
      .select()
      .from(administrativeNotifications)
      .where(eq(administrativeNotifications.category, 'low_stock'));
    assert.ok(adminLowNotifs.some((a) => a.title.includes('Stok Menipis')));

    // 4. Verify inventory valuation in GET /api/hub/reports
    const repRes = await apiJson('/api/hub/reports', { cookie: hubACookie });
    assert.equal(repRes.status, 200, JSON.stringify(repRes.data));
    assert.ok(repRes.data.summary.inventoryTotalUnits > 0);
    assert.ok(repRes.data.summary.inventoryValuationCost > 0);
    assert.ok(repRes.data.summary.inventoryValuationRetail > repRes.data.summary.inventoryValuationCost);
    assert.equal(repRes.data.summary.affiliateCommissionDeductedFromHubTotal, 0);
  });

  test('TEST 5 & TEST 6 — PKP Pickup Flow, Delivery Proof Persistence, Affiliate Auto-Approve Notification & Refund Reversal', async () => {
    // 1. Complete PKP Pickup order (orderPickupId)
    const pReady = await apiJson(`/api/hub/pickups/${orderPickupId}/ready`, {
      method: 'POST',
      cookie: hubACookie,
      body: {},
    });
    assert.equal(pReady.status, 200, JSON.stringify(pReady.data));
    const pCode = pReady.data.pickup.pickupCode;

    const pComplete = await apiJson('/api/hub/pickups/verify-complete', {
      method: 'POST',
      cookie: hubACookie,
      body: { pickupCode: pCode, handoverNotes: 'Diambil langsung oleh Bima.' },
    });
    assert.equal(pComplete.status, 200, JSON.stringify(pComplete.data));

    // 2. Ship & Complete Delivery order (orderDeliveryId) with deliveryProofUrl & deliveryProofNotes
    const shipRes = await apiJson(`/api/hub/orders/${orderDeliveryId}/status`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: {
        status: 'shipped',
        courierName: 'Kurir Hub Tebet',
        trackingNumber: 'HUB-TBT-099',
        notes: 'Dalam pengantaran ke Tebet Dalam',
      },
    });
    assert.equal(shipRes.status, 200, JSON.stringify(shipRes.data));

    const completeRes = await apiJson(`/api/hub/orders/${orderDeliveryId}/status`, {
      method: 'PATCH',
      cookie: hubACookie,
      body: {
        status: 'completed',
        courierName: 'Kurir Hub Tebet',
        trackingNumber: 'HUB-TBT-099',
        deliveryProofNotes: 'Diterima oleh satpam rumah',
        deliveryProofUrl: 'https://example.com/pod-tebet-099.jpg',
      },
    });
    assert.equal(completeRes.status, 200, JSON.stringify(completeRes.data));

    const db = getDb()!;
    const [fulRow] = await db.select().from(fulfillments).where(eq(fulfillments.orderId, orderDeliveryId));
    assert.ok(fulRow);
    assert.ok(String(fulRow.notes || '').includes('Diterima oleh satpam rumah'));
    assert.ok(String(fulRow.notes || '').includes('https://example.com/pod-tebet-099.jpg'));

    // Buyer received order_delivery_shipped & order_delivery_completed notifications
    const buyerNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUserId, memberUserId));
    assert.ok(buyerNotifs.some((n) => n.notificationType === 'order_delivery_shipped'));
    assert.ok(buyerNotifs.some((n) => n.notificationType === 'order_delivery_completed'));

    // TEST 6: Affiliate commission auto-approved on delivery & Affiliate user notified
    const [commRow] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, orderDeliveryId));
    assert.ok(commRow);
    assert.equal(commRow.status, 'credited');

    const affNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUserId, affiliateUserId));
    assert.ok(affNotifs.some((n) => n.notificationType === 'commission_approved'));

    // TEST 6b: Refund a separate affiliate POS order cancels commission
    const posAff = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Tamu Refund Affiliate',
        paymentMethod: 'qris_manual',
        affiliateCode,
        items: [{ productId: prodMaduId, quantity: 1 }],
      },
    });
    assert.equal(posAff.status, 201, JSON.stringify(posAff.data));
    const posOrdId = posAff.data.transaction.orderId;

    const verifyPosAff = await apiJson(
      `/api/hub/pos/transactions/${posAff.data.transaction.id}/verify-payment`,
      {
        method: 'POST',
        cookie: hubACookie,
        body: { decision: 'verify', paymentReference: 'QRIS-AFF-001' },
      }
    );
    assert.equal(verifyPosAff.status, 200, JSON.stringify(verifyPosAff.data));

    const refRes = await apiJson(`/api/hub/orders/${posOrdId}/refund`, {
      method: 'POST',
      cookie: hubACookie,
      body: {
        refundReason: 'Pelanggan membatalkan transaksi di kasir',
        refundMethod: 'qris_manual',
        refundReference: 'REF-P02-POS',
      },
    });
    assert.equal(refRes.status, 200);
    const [posCommAfter] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, posOrdId));
    assert.ok(['cancelled', 'reversed'].includes(posCommAfter.status));
  });

  test('TEST 7 — Cross-Hub Isolation 403, Role Enforcement & Persistent Audit Logs', async () => {
    // Hub B cannot read/verify/ship Hub A order
    const crossVerify = await apiJson(`/api/hub/orders/${orderDeliveryId}/verify-payment`, {
      method: 'POST',
      cookie: hubBCookie,
      body: { decision: 'verify' },
    });
    assert.equal(crossVerify.status, 403);

    const crossStatus = await apiJson(`/api/hub/orders/${orderDeliveryId}/status`, {
      method: 'PATCH',
      cookie: hubBCookie,
      body: { status: 'completed' },
    });
    assert.equal(crossStatus.status, 403);

    // Normal Member & Affiliate blocked from Hub operational routes
    const memBlocked = await apiJson('/api/hub/inventory', { cookie: memberCookie });
    assert.ok([401, 403].includes(memBlocked.status));

    const affBlocked = await apiJson('/api/hub/reports', { cookie: affiliateCookie });
    assert.ok([401, 403].includes(affBlocked.status));

    // Hub operator blocked from Admin enterprise routes
    const hubAdminBlocked = await apiJson('/api/enterprise/hub-procurement', { cookie: hubACookie });
    assert.equal(hubAdminBlocked.status, 403);

    // Verify audit_logs and financial_audit_logs persisted
    const db = getDb()!;
    const aLogs = await db.select().from(auditLogs);
    const fLogs = await db.select().from(financialAuditLogs);
    assert.ok(aLogs.some((l) => l.action === 'hub_order_payment_verified'));
    assert.ok(aLogs.some((l) => l.action === 'hub_pos_sale_completed'));
    assert.ok(aLogs.some((l) => l.action === 'hub_order_status_updated'));
    assert.ok(fLogs.some((l) => l.eventType === 'hub_customer_payment_verified'));
  });
});
