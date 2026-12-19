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
  commissionRecords,
  hubProcurementOrders,
  inventoryBalances,
  orders,
  payments,
  productCategories,
  productPrices,
  products,
  returns,
  users,
} from '../db/schema';
import { releaseExpiredUnpaidOrderReservations } from './hubHybridPaymentHelpers';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-hub-hybrid-${Date.now()}.sqlite`);

describe('DGOINKS Hub-Centric Hybrid Payment System Integration Tests (20 Scenarios)', () => {
  let server: Server;
  let baseUrl = '';
  let originalDbUrl: string | undefined;
  let originalDbToken: string | undefined;
  let originalWebhookSecret: string | undefined;

  let superAdminCookie = '';
  let hubACookie = '';
  let hubBCookie = '';
  let memberCookie = '';
  let resellerCookie = '';

  let hubAPartnerId = '';
  let hubAWarehouseId = '';
  let hubBPartnerId = '';
  let resellerMemberId = '';
  let resellerCode = '';

  const prodJaheId = 'prod-hyb-jahe';
  const prodIneligibleId = 'prod-hyb-gelas';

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
    cashPaymentEnabled?: boolean;
  }) {
    const reg = await registerUser(opts.ownerName, opts.email, opts.phone);
    const apply = await apiJson('/api/hub/apply', {
      method: 'POST',
      cookie: reg.cookie,
      body: {
        ownerName: opts.ownerName,
        hubName: opts.hubName,
        streetAddress: `Jl. Operasional ${opts.hubName} No. 10`,
        cityProvince: opts.cityProvince,
        district: opts.district,
        operationalPhone: opts.phone,
        email: opts.email,
        operatingHours: '08:00 - 17:00 WIB',
        storageCapacityNote: 'Mini warehouse higienis 30m2',
        documentReferences: ['KTP', 'Foto Lokasi Hub'],
        businessSummary: 'Melayani pickup, delivery area lokal, dan kasir POS.',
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
      body: { reason: 'Aktifkan DGOINKS Hub' },
    });
    assert.equal(act.status, 200, JSON.stringify(act.data));

    const cfg = await apiJson(`/api/enterprise/hubs/${partnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        pickupEnabled: true,
        deliveryEnabled: true,
        deliveryTariffMode: 'flat',
        deliveryFlatFeeAmount: 10000,
        deliveryCoverageAreas: ['Bandung', 'Jakarta Selatan', 'Tebet'],
        posEnabled: true,
        cashPaymentEnabled: Boolean(opts.cashPaymentEnabled),
        isPublicListed: true,
      },
    });
    assert.equal(cfg.status, 200, JSON.stringify(cfg.data));

    return { cookie: reg.cookie, partnerId, warehouseId };
  }

  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    originalWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;
    delete process.env.PAYMENT_WEBHOOK_SECRET;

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
        email: 'superadmin.hybrid@dgoinks.id',
        phoneWhatsapp: '+6281100008001',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    superAdminCookie = adminRes.cookie;

    // Seed category, products, prices & Central warehouse stock
    const db = getDb()!;
    await db
      .insert(productCategories)
      .values({
        id: 'cat-hybrid',
        slug: 'herbal-hybrid',
        name: 'Herbal DGOINKS',
        description: 'Produk resmi PT AINK JAYA SEJAHTERA',
        sortOrder: 1,
      })
      .onConflictDoNothing();

    await db
      .insert(products)
      .values([
        {
          id: prodJaheId,
          slug: 'jahe-merah-hybrid',
          sku: 'DGO-HYB-01',
          name: 'DGOINKS Jahe Merah 250g',
          categoryId: 'cat-hybrid',
          packagingInfo: 'Pouch 250g',
          priceAmount: 100000,
          currency: 'IDR',
          unitLabel: 'pouch',
          shortDescription: 'Jahe merah murni.',
          description: 'Produk utama DGOINKS.',
          intendedUse: 'Harian',
          imageUrl: 'https://example.com/jahe-hyb.jpg',
          status: 'active',
          affiliateEligible: true,
          commissionEligibilityStatus: 'eligible',
          commissionRateBps: 500,
        },
        {
          id: prodIneligibleId,
          slug: 'gelas-takar-hybrid',
          sku: 'DGO-HYB-02',
          name: 'Gelas Takar Non-Affiliate',
          categoryId: 'cat-hybrid',
          packagingInfo: 'Unit',
          priceAmount: 40000,
          currency: 'IDR',
          unitLabel: 'unit',
          shortDescription: 'Aksesoris.',
          description: 'Non-affiliate.',
          intendedUse: 'Alat bantu',
          imageUrl: 'https://example.com/gelas-hyb.jpg',
          status: 'active',
          affiliateEligible: false,
          commissionEligibilityStatus: 'non_eligible',
          commissionRateBps: null,
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(productPrices)
      .values([
        { id: 'hp-ret-1', productId: prodJaheId, priceType: 'retail', amount: 100000, currency: 'IDR', isActive: true },
        { id: 'hp-mem-1', productId: prodJaheId, priceType: 'member', amount: 90000, currency: 'IDR', isActive: true },
        { id: 'hp-rsl-1', productId: prodJaheId, priceType: 'reseller', amount: 80000, currency: 'IDR', isActive: true },
        { id: 'hp-hub-1', productId: prodJaheId, priceType: 'hub', amount: 60000, currency: 'IDR', isActive: true },
        { id: 'hp-ret-2', productId: prodIneligibleId, priceType: 'retail', amount: 40000, currency: 'IDR', isActive: true },
        { id: 'hp-hub-2', productId: prodIneligibleId, priceType: 'hub', amount: 25000, currency: 'IDR', isActive: true },
      ])
      .onConflictDoNothing();

    for (const pid of [prodJaheId, prodIneligibleId]) {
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

    // Register & activate Affiliate Reseller
    const rslReg = await registerUser('Rina Affiliate', 'rina.aff.hybrid@example.com', '+6281200008010');
    resellerCookie = rslReg.cookie;
    resellerMemberId = rslReg.user.memberId;

    const rslApp = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: resellerCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Rina Affiliate',
        companyOrStoreName: 'Rina Herbal',
        phoneWhatsapp: '+6281200008010',
        cityProvince: 'Jakarta Selatan',
        district: 'Tebet',
        businessSummary: 'Promosi affiliate link.',
      },
    });
    assert.equal(rslApp.status, 201);
    const appRslId = rslApp.data.item.id;
    await apiJson(`/api/partnership/applications/${appRslId}/agreement`, {
      method: 'POST',
      cookie: resellerCookie,
      body: { accepted: true, signatureText: 'Rina Affiliate' },
    });
    await apiJson(`/api/partnership/applications/${appRslId}/submit`, {
      method: 'POST',
      cookie: resellerCookie,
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
      cookie: resellerCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    await apiJson(`/api/partnership/applications/${appRslId}/payment/proof`, {
      method: 'POST',
      cookie: resellerCookie,
      body: { gatewayReference: 'QR-HYB-RSL', proofNotes: 'Lunas' },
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

    const affOv = await apiJson('/api/affiliate/overview', { cookie: resellerCookie });
    assert.equal(affOv.status, 200, JSON.stringify(affOv.data));
    resellerCode = affOv.data.profile.affiliateCode;
    assert.ok(resellerCode);

    // Register normal customer member
    const memReg = await registerUser('Siti Member', 'siti.mem.hybrid@example.com', '+6281200008020');
    memberCookie = memReg.cookie;

    // Onboard & activate Hub A and Hub B
    const hubA = await onboardAndActivateHub({
      ownerName: 'Andi Hub A',
      email: 'andi.huba@example.com',
      phone: '+6281200008030',
      hubName: 'DGOINKS Hub Jakarta Selatan',
      cityProvince: 'Jakarta Selatan, DKI Jakarta',
      district: 'Tebet',
      cashPaymentEnabled: true,
    });
    hubACookie = hubA.cookie;
    hubAPartnerId = hubA.partnerId;
    hubAWarehouseId = hubA.warehouseId;

    const hubB = await onboardAndActivateHub({
      ownerName: 'Budi Hub B',
      email: 'budi.hubb@example.com',
      phone: '+6281200008040',
      hubName: 'DGOINKS Hub Bandung',
      cityProvince: 'Bandung, Jawa Barat',
      district: 'Coblong',
      cashPaymentEnabled: false,
    });
    hubBCookie = hubB.cookie;
    hubBPartnerId = hubB.partnerId;

    // Hub A procures stock from PT AINK JAYA SEJAHTERA HQ (sets Hub COGS = Rp 60.000 / pouch)
    const poRes = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        sourceType: 'hq',
        sourceWarehouseId: 'wh-main-central',
        paymentMethod: 'bank_transfer',
        paymentTerms: 'prepaid',
        items: [
          { productId: prodJaheId, quantity: 50 },
          { productId: prodIneligibleId, quantity: 20 },
        ],
      },
    });
    assert.equal(poRes.status, 201, JSON.stringify(poRes.data));
    const poId = poRes.data.id;
    assert.equal(poRes.data.totalAmount, 50 * 60000 + 20 * 25000);

    await apiJson(`/api/hub/procurement/${poId}/payment-reference`, {
      method: 'POST',
      cookie: hubACookie,
      body: { paymentReference: 'TRF-PO-HUBA-01' },
    });
    const poListAdmin = await apiJson('/api/enterprise/hub-procurement', { cookie: superAdminCookie });
    const poRow = poListAdmin.data.items.find((p: any) => p.id === poId);
    const jahePoItem = poRow.items.find((i: any) => i.productId === prodJaheId);
    const gelasPoItem = poRow.items.find((i: any) => i.productId === prodIneligibleId);

    for (const action of ['mark_under_review', 'approve', 'verify_payment', 'start_processing', 'ready_to_ship', 'dispatch']) {
      const r = await apiJson(`/api/enterprise/hub-procurement/${poId}/review`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          action,
          ...(action === 'dispatch'
            ? {
                courierName: 'Armada Pusat',
                trackingNumber: 'HYB-AWB-01',
                dispatchQuantities: { [jahePoItem.id]: 50, [gelasPoItem.id]: 20 },
              }
            : {}),
        },
      });
      assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.data)}`);
    }
    const grnRes = await apiJson('/api/hub/goods-receipts', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        procurementOrderId: poId,
        notes: 'Semua unit diterima baik',
        items: [
          { procurementItemId: jahePoItem.id, productId: prodJaheId, quantityReceivedGood: 50, quantityDamaged: 0 },
          { procurementItemId: gelasPoItem.id, productId: prodIneligibleId, quantityReceivedGood: 20, quantityDamaged: 0 },
        ],
      },
    });
    assert.equal(grnRes.status, 201, JSON.stringify(grnRes.data));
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
      // Ignore temp cleanup
    }
  });

  let guestOrderNumber = '';
  let guestOrderId = '';
  let rejectedOrderId = '';
  let rejectedOrderNumber = '';
  let webhookOrderId = '';
  let webhookOrderNumber = '';

  test('1–4. Public directory masks account numbers, unverified Hub blocks online checkout, HQ overwrite forbidden 403, Admin verify & Hub critical edit resets to PENDING_VERIFICATION', async () => {
    // Hub A saves bank + QRIS (initially PENDING_VERIFICATION)
    const saveProf = await apiJson('/api/hub/payment-profile', {
      method: 'PUT',
      cookie: hubACookie,
      body: {
        paymentBankName: 'BCA',
        paymentAccountNumber: '1234567890',
        paymentAccountHolder: 'PT Hub Jakarta Selatan',
        paymentQrisMerchantId: 'QRIS-HUBA-001',
        paymentQrisPayload: '00020101021126QRISHUBA001',
        paymentQrisImageUrl: 'https://example.com/qris-huba.png',
        paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
        paymentIsPersonalAccount: false,
      },
    });
    assert.equal(saveProf.status, 200, JSON.stringify(saveProf.data));
    assert.equal(saveProf.data.profile.verificationStatus, 'PENDING_VERIFICATION');

    // Scenario 1: Public directory hides raw account number (masks digits) & marks unverified Hub online payment disabled
    const pubBefore = await apiJson('/api/commerce/fulfillment-options');
    assert.equal(pubBefore.status, 200);
    const pubHubABefore = pubBefore.data.items.find((i: any) => i.partnerProfileId === hubAPartnerId);
    assert.ok(pubHubABefore);
    assert.equal(pubHubABefore.paymentProfileSummary.verificationStatus, 'PENDING_VERIFICATION');
    assert.equal(pubHubABefore.paymentProfileSummary.bankTransferEnabled, false);
    assert.equal(pubHubABefore.paymentProfileSummary.accountNumberMasked, null);
    assert.equal(JSON.stringify(pubBefore.data).includes('1234567890'), false);

    // Scenario 2: Checkout using bank_transfer against unverified Hub MUST fail cleanly
    const blockedUnverified = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'bank_transfer',
        guestShipping: { recipientName: 'Guest Unverified Test', phoneWhatsapp: '+6281300001111' },
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(blockedUnverified.status, 400, JSON.stringify(blockedUnverified.data));
    assert.equal(blockedUnverified.data.code, 'HUB_PAYMENT_PROFILE_UNVERIFIED');

    // Scenario 3: Admin CANNOT overwrite Hub bank/QRIS fields via /config (403)
    const adminOverwrite = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { paymentBankName: 'BRI', paymentAccountNumber: '9999999999' },
    });
    assert.equal(adminOverwrite.status, 403);

    // Scenario 4a: Admin verifies Hub A payment profile -> VERIFIED
    const adminVerify = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/payment-profile/verify`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'VERIFIED', reason: 'Rekening BCA Hub A sah dan sesuai pemilik.' },
    });
    assert.equal(adminVerify.status, 200, JSON.stringify(adminVerify.data));
    assert.equal(adminVerify.data.paymentProfile.verificationStatus, 'VERIFIED');

    // Public directory now exposes masked account (******7890) and NEVER raw digits
    const pubAfter = await apiJson('/api/commerce/fulfillment-options');
    const pubHubAAfter = pubAfter.data.items.find((i: any) => i.partnerProfileId === hubAPartnerId);
    assert.equal(pubHubAAfter.paymentProfileSummary.bankTransferEnabled, true);
    assert.equal(pubHubAAfter.paymentProfileSummary.accountNumberMasked, '******7890');
    assert.equal(JSON.stringify(pubAfter.data).includes('1234567890'), false);

    // Scenario 4b: Hub A edits bank account number -> automatically resets VERIFIED to PENDING_VERIFICATION
    const hubEditReset = await apiJson('/api/hub/payment-profile', {
      method: 'PUT',
      cookie: hubACookie,
      body: {
        paymentBankName: 'BCA',
        paymentAccountNumber: '5544332211',
        paymentAccountHolder: 'PT Hub Jakarta Selatan',
        paymentQrisMerchantId: 'QRIS-HUBA-001',
        paymentQrisPayload: '00020101021126QRISHUBA001',
        paymentQrisImageUrl: 'https://example.com/qris-huba.png',
        paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
        paymentIsPersonalAccount: false,
      },
    });
    assert.equal(hubEditReset.status, 200);
    assert.equal(hubEditReset.data.profile.verificationStatus, 'PENDING_VERIFICATION');

    // Re-verify Hub A so subsequent checkout scenarios proceed
    const reVerify = await apiJson(`/api/enterprise/hubs/${hubAPartnerId}/payment-profile/verify`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'VERIFIED', reason: 'Perubahan rekening Hub A diverifikasi ulang.' },
    });
    assert.equal(reVerify.status, 200);
  });

  test('5–11. Guest ?ref= checkout routes payment to Hub, blocks HQ routing, proof stays pending_verification, cross-Hub verify 403, Hub verify grants 5% HQ affiliate commission, reject+resubmit', async () => {
    // Scenario 5: Guest clicks affiliate link, creates order at Hub A
    const clickRes = await apiJson('/api/affiliate/click', {
      method: 'POST',
      body: { code: resellerCode },
    });
    assert.equal(clickRes.status, 200, JSON.stringify(clickRes.data));
    const refCookie = clickRes.cookie;

    // Scenario 6: Explicit attempt to route customer payment to HQ MUST return 400
    const hqAttempt = await apiJson('/api/orders', {
      method: 'POST',
      cookie: refCookie,
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'bank_transfer',
        paymentRecipientType: 'hq',
        guestShipping: { recipientName: 'Tamu HQ Block', phoneWhatsapp: '+6281311112222' },
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(hqAttempt.status, 400, JSON.stringify(hqAttempt.data));
    assert.equal(hqAttempt.data.code, 'HQ_PAYMENT_FORBIDDEN_FOR_HUB_SALES');

    // Create legitimate Guest ?ref= order -> Hub A bank_transfer
    const gOrder = await apiJson('/api/orders', {
      method: 'POST',
      cookie: refCookie,
      body: {
        deliveryMode: 'delivery',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'bank_transfer',
        guestShipping: {
          recipientName: 'Dewi Tamu Hybrid',
          phoneWhatsapp: '+6281322223333',
          email: 'dewi.guest@example.com',
          streetLine: 'Jl. Tebet Raya No. 5',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
        },
        items: [
          { productId: prodJaheId, quantity: 2 }, // 2 * 100,000 = 200,000 eligible
          { productId: prodIneligibleId, quantity: 1 }, // 40,000 ineligible
        ],
      },
    });
    assert.equal(gOrder.status, 201, JSON.stringify(gOrder.data));
    guestOrderId = gOrder.data.order.id;
    guestOrderNumber = gOrder.data.order.orderNumber;
    assert.equal(gOrder.data.order.payment.recipientType, 'dgoinks_hub');
    assert.equal(gOrder.data.order.payment.recipientPartnerId, hubAPartnerId);
    assert.equal(gOrder.data.order.payment.recipientBankName, 'BCA');
    assert.equal(gOrder.data.order.payment.recipientAccountNumber, '5544332211');
    assert.ok(gOrder.data.order.stockReservationExpiresAt);
    assert.equal(gOrder.data.order.affiliateCode, resellerCode);

    // Scenario 7: Buyer proof upload NEVER marks payment as PAID (stays pending_verification)
    const proofRes = await apiJson('/api/orders/track/payment-reference', {
      method: 'PATCH',
      body: {
        orderNumber: guestOrderNumber,
        contact: '+6281322223333',
        paymentReference: 'TRF-GUEST-9988',
        proofImageUrl: 'https://example.com/proof-guest-9988.jpg',
        proofNotes: 'Transfer BCA ke Hub Jaksel',
      },
    });
    assert.equal(proofRes.status, 200, JSON.stringify(proofRes.data));
    const trackAfterProof = await apiJson('/api/orders/track', {
      method: 'POST',
      body: { orderNumber: guestOrderNumber, contact: '+6281322223333' },
    });
    assert.equal(trackAfterProof.data.order.payment.paymentStatus, 'pending_verification');

    // Scenario 8: Cross-Hub operator (Hub B) CANNOT verify or reject Hub A order (403)
    const crossVerify = await apiJson(`/api/hub/orders/${guestOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubBCookie,
      body: { decision: 'verify' },
    });
    assert.equal(crossVerify.status, 403);

    // Scenario 9: Serving Hub (Hub A) verifies payment PAID -> creates 5% HQ affiliate commission on eligible base (200,000 * 5% = 10,000, excludes 40,000 ineligible & 10,000 shipping)
    const hubVerify = await apiJson(`/api/hub/orders/${guestOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: { decision: 'verify', reason: 'Dana transfer masuk ke rekening BCA Hub A.' },
    });
    assert.equal(hubVerify.status, 200, JSON.stringify(hubVerify.data));
    assert.equal(hubVerify.data.paymentStatus, 'paid');
    assert.equal(hubVerify.data.commissionsCreated, 1);

    const db = getDb()!;
    const commRows = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, guestOrderId));
    assert.equal(commRows.length, 1);
    assert.equal(commRows[0].eligibleBaseAmount, 200000);
    assert.equal(commRows[0].commissionAmount, 10000);
    assert.equal(commRows[0].customerType, 'guest');

    // Scenario 10 & 11: Hub A rejects invalid buyer proof -> status reverts pending_payment -> buyer resubmits -> Hub A verifies
    const rejOrdRes = await apiJson('/api/orders', {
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
    assert.equal(rejOrdRes.status, 201);
    rejectedOrderId = rejOrdRes.data.order.id;
    rejectedOrderNumber = rejOrdRes.data.order.orderNumber;

    await apiJson(`/api/orders/${rejectedOrderId}/payment-reference`, {
      method: 'PATCH',
      cookie: memberCookie,
      body: { paymentReference: 'BUKTI-BURAM-01', proofNotes: 'Nominal belum jelas' },
    });

    const hubReject = await apiJson(`/api/hub/orders/${rejectedOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: { decision: 'reject', reason: 'Foto bukti transfer terpotong, silakan unggah ulang.' },
    });
    assert.equal(hubReject.status, 200);
    assert.equal(hubReject.data.paymentStatus, 'failed');
    assert.equal(hubReject.data.orderStatus, 'pending_payment');

    await apiJson(`/api/orders/${rejectedOrderId}/payment-reference`, {
      method: 'PATCH',
      cookie: memberCookie,
      body: { paymentReference: 'BUKTI-JELAS-02', proofImageUrl: 'https://example.com/clear.jpg' },
    });
    const hubAcceptRetry = await apiJson(`/api/hub/orders/${rejectedOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubACookie,
      body: { decision: 'verify', reason: 'Bukti jelas & mutasi cocok.' },
    });
    assert.equal(hubAcceptRetry.status, 200);
    assert.equal(hubAcceptRetry.data.paymentStatus, 'paid');
  });

  test('12–13. HMAC-SHA256 Hub payment webhook enforces 503/401/400/200 & idempotent replay + unpaid reservation expiry auto-releases Hub stock', async () => {
    const whOrderRes = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'qris_manual',
        guestShipping: { recipientName: 'Webhook Guest', phoneWhatsapp: '+6281355550000' },
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(whOrderRes.status, 201, JSON.stringify(whOrderRes.data));
    webhookOrderId = whOrderRes.data.order.id;
    webhookOrderNumber = whOrderRes.data.order.orderNumber;

    // 503 when PAYMENT_WEBHOOK_SECRET not set
    const unconfWh = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      body: { orderNumber: webhookOrderNumber, amount: 100000, status: 'PAID' },
    });
    assert.equal(unconfWh.status, 503);

    process.env.PAYMENT_WEBHOOK_SECRET = 'super-secret-hub-webhook-key-2026';

    // 401 when signature missing or invalid
    const badSigWh = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': '0'.repeat(64) },
      body: { orderNumber: webhookOrderNumber, amount: 100000, status: 'PAID' },
    });
    assert.equal(badSigWh.status, 401);

    // 400 when amount mismatches totalAmount
    const badAmtBody = JSON.stringify({
      orderNumber: webhookOrderNumber,
      hubPartnerId: hubAPartnerId,
      merchantId: 'QRIS-HUBA-001',
      amount: 50000,
      status: 'PAID',
      externalTransactionId: 'TXN-BAD-AMT',
    });
    const badAmtSig = crypto
      .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET)
      .update(badAmtBody, 'utf8')
      .digest('hex');
    const badAmtWh = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': `sha256=${badAmtSig}` },
      body: badAmtBody,
    });
    assert.equal(badAmtWh.status, 400);

    // 200 valid signed webhook + idempotent replay
    const okBody = JSON.stringify({
      orderNumber: webhookOrderNumber,
      hubPartnerId: hubAPartnerId,
      merchantId: 'QRIS-HUBA-001',
      amount: 100000,
      status: 'PAID',
      externalTransactionId: 'TXN-HUBA-200',
      idempotencyKey: 'IDEMP-HUBA-200',
    });
    const okSig = crypto
      .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET)
      .update(okBody, 'utf8')
      .digest('hex');

    const okWh = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': `sha256=${okSig}` },
      body: okBody,
    });
    assert.equal(okWh.status, 200, JSON.stringify(okWh.data));
    assert.equal(okWh.data.paymentStatus, 'paid');

    const replayWh = await apiJson('/api/payments/hub-webhook', {
      method: 'POST',
      headers: { 'x-dgoinks-signature': `sha256=${okSig}` },
      body: okBody,
    });
    assert.equal(replayWh.status, 200);
    assert.equal(replayWh.data.idempotentReplay, true);

    // Scenario 13: Expired unpaid order reservation auto-releases stock back to Hub available
    const db = getDb()!;
    const [balBeforeExp] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));
    const availBeforeExp = balBeforeExp.quantityAvailable;

    const expOrd = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        deliveryMode: 'pickup',
        fulfillmentPartnerId: hubAPartnerId,
        warehouseId: hubAWarehouseId,
        paymentMethod: 'bank_transfer',
        guestShipping: { recipientName: 'Expired Guest', phoneWhatsapp: '+6281366660000' },
        items: [{ productId: prodJaheId, quantity: 3 }],
      },
    });
    assert.equal(expOrd.status, 201, JSON.stringify(expOrd.data));
    const expOrdId = expOrd.data.order.id;

    // Backdate stockReservationExpiresAt in DB to simulate TTL expiration
    await db
      .update(orders)
      .set({ stockReservationExpiresAt: new Date(Date.now() - 60_000).toISOString() })
      .where(eq(orders.id, expOrdId));

    const swept = await releaseExpiredUnpaidOrderReservations(db);
    assert.ok(swept.orderIds.includes(expOrdId));

    const [balAfterExp] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubAWarehouseId), eq(inventoryBalances.productId, prodJaheId)));
    assert.equal(balAfterExp.quantityAvailable, availBeforeExp);
  });

  test('14–16. Hub POS QRIS with affiliate attribution (and self-referral block), Hub refund reverses commission, Hub return good+damaged split', async () => {
    // Scenario 14a: Walk-in POS QRIS with valid affiliate code -> commission created (5% * 100,000 = 5,000)
    const posRes = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'guest_customer',
        fulfillmentKind: 'direct_sale',
        buyerName: 'Tamu Kasir POS',
        paymentMethod: 'qris_manual',
        affiliateCode: resellerCode,
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(posRes.status, 201, JSON.stringify(posRes.data));
    assert.equal(posRes.data.transaction.affiliateCode, resellerCode);
    assert.equal(posRes.data.requiresPaymentVerification, true);
    const posOrderId = posRes.data.transaction.orderId;

    const db = getDb()!;
    const preVerifyComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, posOrderId));
    assert.equal(preVerifyComms.length, 0, 'Unverified POS QRIS must not create commission before payment verification');

    const verifyPosRes = await apiJson(
      `/api/hub/pos/transactions/${posRes.data.transaction.id}/verify-payment`,
      {
        method: 'POST',
        cookie: hubACookie,
        body: { decision: 'verify', paymentReference: 'QRIS-HYB-14A' },
      }
    );
    assert.equal(verifyPosRes.status, 200, JSON.stringify(verifyPosRes.data));

    const posComms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, posOrderId));
    assert.equal(posComms.length, 1);
    assert.equal(posComms[0].commissionAmount, 5000);

    // Scenario 14b: Self-referral on POS (reseller buys using own affiliate code) MUST be rejected
    const selfPos = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubACookie,
      body: {
        buyerType: 'reseller',
        fulfillmentKind: 'direct_sale',
        buyerMemberId: resellerMemberId,
        buyerName: 'Rina Affiliate',
        paymentMethod: 'qris_manual',
        affiliateCode: resellerCode,
        items: [{ productId: prodJaheId, quantity: 1 }],
      },
    });
    assert.equal(selfPos.status, 400);

    // Scenario 15: Hub refunds POS order -> marks refunded & cancels/reverses the 5,000 commission
    const refRes = await apiJson(`/api/hub/orders/${posOrderId}/refund`, {
      method: 'POST',
      cookie: hubACookie,
      body: {
        refundReason: 'Pelanggan salah varian di kasir',
        refundMethod: 'qris_manual',
        refundReference: 'REF-POS-001',
      },
    });
    assert.equal(refRes.status, 200, JSON.stringify(refRes.data));
    const [posCommAfterRefund] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, posOrderId));
    assert.ok(['cancelled', 'reversed'].includes(posCommAfterRefund.status));

    // Scenario 16: Complete pickup handover on rejectedOrderId, then Hub return splits good restock + damaged quarantine
    const pickupReady = await apiJson(`/api/hub/pickups/${rejectedOrderId}/ready`, {
      method: 'POST',
      cookie: hubACookie,
      body: {},
    });
    assert.equal(pickupReady.status, 200, JSON.stringify(pickupReady.data));
    const pickupComplete = await apiJson('/api/hub/pickups/verify-complete', {
      method: 'POST',
      cookie: hubACookie,
      body: { pickupCode: pickupReady.data.pickup.pickupCode },
    });
    assert.equal(pickupComplete.status, 200, JSON.stringify(pickupComplete.data));

    const retCreate = await apiJson(`/api/orders/${rejectedOrderId}/returns`, {
      method: 'POST',
      cookie: memberCookie,
      body: {
        reason: 'Segel pouch terbuka 1 unit',
        items: [{ orderItemId: (await apiJson(`/api/orders/mine/${rejectedOrderId}`, { cookie: memberCookie })).data.order.items[0].id, quantityRequested: 1 }],
      },
    });
    assert.equal(retCreate.status, 201, JSON.stringify(retCreate.data));
    const retId = retCreate.data.returnRecord?.id ?? retCreate.data.id;

    const hubRetList = await apiJson('/api/hub/returns', { cookie: hubACookie });
    assert.equal(hubRetList.status, 200);
    assert.ok(hubRetList.data.items.some((r: any) => r.id === retId));

    const procRet = await apiJson(`/api/hub/returns/${retId}/process`, {
      method: 'POST',
      cookie: hubACookie,
      body: {
        decision: 'approve_damaged',
        inspectionNotes: 'Pouch bocor saat pengantaran, dikarantina rusak.',
      },
    });
    assert.equal(procRet.status, 200, JSON.stringify(procRet.data));
    const [retAfter] = await db.select().from(returns).where(eq(returns.id, retId));
    assert.equal(retAfter.status, 'approved_damaged');
  });

  test('17–20. HQ->Hub settlement blocked 400, Hub 18 KPIs & COGS report (affiliate deduction = Rp0), Admin 3-group separated ledger + affiliate budget cap + CSV', async () => {
    // Scenario 17: Ensure wallet exists for Hub A, then confirm POST /api/enterprise/finance/settlements returns 400
    const ensureW = await apiJson(`/api/enterprise/finance/wallets/ensure/${hubAPartnerId}`, {
      method: 'POST',
      cookie: superAdminCookie,
    });
    assert.ok([200, 201].includes(ensureW.status), JSON.stringify(ensureW.data));
    const hubWalletId = ensureW.data.wallet?.id;
    assert.ok(hubWalletId);

    const blockedSettle = await apiJson('/api/enterprise/finance/settlements', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        walletId: hubWalletId,
        totalAmount: 50000,
        payoutChannelLabel: 'Transfer Bank Manual',
        notes: 'Coba settlement penjualan Hub',
      },
    });
    assert.equal(blockedSettle.status, 400);
    assert.ok(String(blockedSettle.data?.message ?? '').includes('DGOINKS Hub'));

    // Scenario 18: Hub Dashboard KPIs & Hub Financial Report with zero affiliate deduction from Hub margin
    const hubDash = await apiJson('/api/hub/dashboard', { cookie: hubACookie });
    assert.equal(hubDash.status, 200);
    assert.ok(hubDash.data.kpis.verifiedCustomerPaymentsAmount > 0);
    assert.ok(hubDash.data.kpis.verifiedCogsTotal > 0);
    assert.equal(hubDash.data.kpis.affiliateCommissionDeductedFromHubTotal, 0);

    const hubRep = await apiJson('/api/hub/reports', { cookie: hubACookie });
    assert.equal(hubRep.status, 200);
    assert.equal(hubRep.data.summary.affiliateCommissionDeductedFromHubTotal, 0);
    assert.ok(hubRep.data.summary.verifiedCogsTotal > 0);

    // Scenario 19: Admin sets affiliate budget cap & reservation TTL -> reflected in 3-group overview
    const saveCap = await apiJson('/api/enterprise/finance/affiliate-budget', {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { affiliateBudgetCapIdr: 5000000, orderReservationTtlMinutes: 720 },
    });
    assert.equal(saveCap.status, 200, JSON.stringify(saveCap.data));

    // Scenario 20: Admin 3-Group Separated Financial Ledger JSON & CSV export
    const ovRes = await apiJson('/api/enterprise/finance/hub-centric-overview', { cookie: superAdminCookie });
    assert.equal(ovRes.status, 200, JSON.stringify(ovRes.data));
    const { ledger, metrics } = ovRes.data;
    // Group 1 HQ revenue >= PO paid by Hub A (3,500,000) + Reseller package (50,000)
    assert.ok(ledger.group1CompanyHqFinance.hqProcurementPaidRevenue >= 3500000);
    // Group 2 Hub direct sales isolated (HQ settlement owed = 0, affiliate deduction = 0)
    assert.ok(ledger.group2HubDirectSales.hubGrossSalesTotal >= 300000);
    assert.ok(ledger.group2HubDirectSales.hubCogsTotal > 0);
    assert.equal(metrics.hqSettlementOwedToHubs, 0);
    assert.equal(metrics.affiliateCommissionDeductedFromHubTotal, 0);
    // Group 3 Affiliate liability funded by HQ within cap
    assert.equal(ledger.group3AffiliateLiability.affiliatePendingAmount, 10000);
    assert.equal(ledger.group3AffiliateLiability.affiliateBudgetCapIdr, 5000000);
    assert.equal(ledger.group3AffiliateLiability.budgetWithinCap, true);
    assert.equal(ovRes.data.reservationTtlMinutes, 720);

    const csvRes = await apiJson('/api/enterprise/finance/hub-centric-overview?format=csv', {
      cookie: superAdminCookie,
    });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.rawText.includes('DGOINKS Hub Jakarta Selatan'));
  });
});
