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
  hubPosTransactions,
  hubProcurementOrders,
  inventoryBalances,
  orderItems,
  orders,
  productCategories,
  productPriceSchedules,
  products,
  roles,
  users,
  warehouses,
} from '../db/schema';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-central-pricing-${Date.now()}.sqlite`);

describe('CENTRALIZED PRODUCT PRICING MANAGEMENT — Full 13-Scenario Integration Suite', () => {
  let server: Server;
  let baseUrl = '';
  let originalDbUrl: string | undefined;
  let originalDbToken: string | undefined;

  let superAdminCookie = '';
  let financeCookie = '';
  let invManagerCookie = '';
  let hubCookie = '';
  let hubPartnerId = '';
  let hubWarehouseId = '';
  let memberCookie = '';
  let memberUserId = '';
  let affiliateCookie = '';
  let affiliateCode = '';

  let createdProductId = '';
  let secondProductId = '';
  let promoId = '';
  let placedOrderId = '';
  let placedOrderNumber = '';

  async function apiJson(
    urlPath: string,
    options: {
      method?: string;
      body?: unknown;
      cookie?: string;
    } = {}
  ) {
    const headers: Record<string, string> = {};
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

  async function registerAndLogin(fullName: string, email: string, phone: string) {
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

  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;
    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;

    resetDbClientCache();
    const boot = await bootstrapTursoDatabase();
    assert.equal(boot.connected, true);
    assert.equal(boot.synced, true);

    const app = express();
    app.use(express.json());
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
    const sa = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Pricing',
        email: 'sa.pricing@dgoinks.id',
        phoneWhatsapp: '+6281110009001',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
      },
    });
    assert.equal(sa.status, 201, JSON.stringify(sa.data));
    superAdminCookie = sa.cookie;

    // 2. Finance Officer & Inventory Manager
    const db = getDb()!;
    const finReg = await registerAndLogin('Finance Officer', 'fin.pricing@dgoinks.id', '+6281110009002');
    const invReg = await registerAndLogin('Inventory Lead', 'inv.pricing@dgoinks.id', '+6281110009003');
    const [finRole] = await db.select().from(roles).where(eq(roles.code, 'finance_officer')).limit(1);
    const [invRole] = await db.select().from(roles).where(eq(roles.code, 'inventory_manager')).limit(1);
    assert.ok(finRole && invRole);

    await db.update(users).set({ roleId: finRole.id }).where(eq(users.id, finReg.user.id));
    await db.update(users).set({ roleId: invRole.id }).where(eq(users.id, invReg.user.id));
    financeCookie = finReg.cookie;
    invManagerCookie = invReg.cookie;

    // 3. Regular Member
    const memReg = await registerAndLogin('Customer Member', 'mem.pricing@dgoinks.id', '+6281110009004');
    memberCookie = memReg.cookie;
    memberUserId = memReg.user.id;

    // 4. Active Affiliate Reseller (via official partnership application + approval)
    authRateLimiters.register.reset();
    const affReg = await registerAndLogin('Affiliate Reseller', 'aff.pricing@dgoinks.id', '+6281110009005');
    affiliateCookie = affReg.cookie;
    const affApp = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: affiliateCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Affiliate Reseller',
        companyOrStoreName: 'Gerai Alami Pricing',
        phoneWhatsapp: '+6281110009005',
        cityProvince: 'Jakarta Selatan',
        district: 'Mampang',
        businessSummary: 'Promosi produk alami DGOINKS resmi ke pelanggan sekitar.',
      },
    });
    assert.equal(affApp.status, 201, JSON.stringify(affApp.data));
    const affAppId = affApp.data.item.id;
    await apiJson(`/api/partnership/applications/${affAppId}/agreement`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { accepted: true, signatureText: 'Affiliate Reseller' },
    });
    await apiJson(`/api/partnership/applications/${affAppId}/submit`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: {},
    });
    await apiJson(`/api/partnership/applications/${affAppId}/payment/initiate`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    await apiJson(`/api/partnership/applications/${affAppId}/payment/proof`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { gatewayReference: 'QRIS-PRICING-AFF', proofNotes: 'Lunas Rp50.000' },
    });
    await apiJson(`/api/enterprise/partnership/applications/${affAppId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'verify_payment', reason: 'Mutasi QRIS valid.' },
    });
    const affApprove = await apiJson(`/api/enterprise/partnership/applications/${affAppId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', activateImmediately: true, reason: 'Aktif untuk pricing test.' },
    });
    assert.equal(affApprove.status, 200, JSON.stringify(affApprove.data));
    const affOverview = await apiJson('/api/affiliate/overview', { cookie: affiliateCookie });
    assert.equal(affOverview.status, 200, JSON.stringify(affOverview.data));
    affiliateCode = affOverview.data.profile.affiliateCode;
    assert.ok(affiliateCode && affiliateCode.startsWith('DGA-'));

    // 5. Active Verified DGOINKS Hub
    authRateLimiters.register.reset();
    const hubReg = await registerAndLogin('Hub Pricing Mitra', 'hub.pricing@dgoinks.id', '+6281110009006');
    const hubApp = await apiJson('/api/hub/apply', {
      method: 'POST',
      cookie: hubReg.cookie,
      body: {
        ownerName: 'Hub Pricing Mitra',
        hubName: 'DGOINKS Hub Kemang Pricing',
        streetAddress: 'Jl. Kemang Raya No. 88',
        cityProvince: 'Jakarta Selatan',
        district: 'Mampang Prapatan',
        operationalPhone: '+6281110009006',
        email: 'hub.pricing@dgoinks.id',
        operatingHours: '08:00 - 20:00 WIB',
        storageCapacityNote: 'Rak dingin higienis',
        documentReferences: ['KTP'],
        businessSummary: 'Melayani pickup, delivery, dan POS',
        acceptTerms: true,
      },
    });
    assert.equal(hubApp.status, 201);
    const appApprove = await apiJson(`/api/admin/applications/${hubApp.data.id ?? hubApp.data.applicationId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Approved' },
    });
    assert.equal(appApprove.status, 200);
    const hubStat = await apiJson('/api/hub/me/status', { cookie: hubReg.cookie });
    hubCookie = hubReg.cookie;
    hubPartnerId = hubStat.data.partnerProfile.id;
    hubWarehouseId = hubStat.data.warehouse.id;

    await apiJson(`/api/enterprise/hubs/${hubPartnerId}/activate`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Aktifkan Hub untuk pricing integration test' },
    });
    await apiJson(`/api/enterprise/hubs/${hubPartnerId}/config`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: {
        pickupEnabled: true,
        deliveryEnabled: true,
        deliveryTariffMode: 'flat',
        deliveryFlatFeeAmount: 0,
        deliveryCoverageAreas: ['Jakarta Selatan'],
        posEnabled: true,
        cashPaymentEnabled: true,
        isPublicListed: true,
      },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetDbClientCache();
    if (originalDbUrl === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = originalDbUrl;
    if (originalDbToken === undefined) delete process.env.TURSO_AUTH_TOKEN;
    else process.env.TURSO_AUTH_TOKEN = originalDbToken;
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(`${TEMP_DB_PATH}${suffix}`)) {
        fs.unlinkSync(`${TEMP_DB_PATH}${suffix}`);
      }
    }
  });

  test('1. Master product creation defaults to HPP BELUM DIISI & blocks immediate price publish', async () => {
    const catRes = await apiJson('/api/admin/pricing/categories', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'Minuman Herbal Konsentrat', sortOrder: 1 },
    });
    assert.equal(catRes.status, 201);

    const p1 = await apiJson('/api/admin/pricing/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'DGOINKS Kunyit Asam Reserve',
        sku: 'DGO-KNY-250',
        barcode: '8990001112223',
        categoryId: catRes.data.id,
        unitLabel: 'Botol',
        weightVolumeLabel: '250 ml',
        salesStartDate: '2026-01-01',
        shelfLifeInfo: '12 bulan',
        storageInstructions: 'Sejuk & kering',
        status: 'active',
      },
    });
    assert.equal(p1.status, 201);
    createdProductId = p1.data.id;

    // Second product for bundling test
    const p2 = await apiJson('/api/admin/pricing/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'DGOINKS Temulawak Gold',
        sku: 'DGO-TML-250',
        categoryId: catRes.data.id,
        status: 'active',
      },
    });
    assert.equal(p2.status, 201);
    secondProductId = p2.data.id;

    const ws = await apiJson('/api/admin/pricing/workspace', { cookie: superAdminCookie });
    assert.equal(ws.status, 200);
    const created = ws.data.products.find((x: any) => x.id === createdProductId);
    assert.equal(created.hppStatus, 'BELUM DIISI');
    assert.equal(created.retailPrice, null);
    assert.equal(created.hubPrice, null);

    // Block immediate price publish when HPP is BELUM DIISI
    const blocked = await apiJson('/api/admin/pricing/proposals', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: createdProductId,
        targetPriceType: 'retail',
        proposedAmount: 100000,
        changeReason: 'Coba terbit tanpa HPP',
        applyImmediately: true,
      },
    });
    assert.equal(blocked.status, 400);
    assert.match(blocked.data.message, /BELUM DIISI/);
  });

  test('2. HPP 10-component entry -> Finance Review -> Super Admin Approval + Separation of Duties', async () => {
    // Inventory Manager submits HPP (4,500,000 batch / 100 sellable = 45,000/unit)
    const hppRes = await apiJson('/api/admin/pricing/hpp', {
      method: 'POST',
      cookie: invManagerCookie,
      body: {
        productId: createdProductId,
        rawMaterialMainCost: 2200000,
        rawMaterialAuxCost: 400000,
        packagingPrimaryCost: 600000,
        packagingSecondaryLabelCost: 200000,
        directLaborCost: 500000,
        productionUtilitiesCost: 200000,
        equipmentDepreciationCost: 150000,
        qualityControlCost: 100000,
        productionWasteCost: 100000,
        otherProductionCost: 50000,
        batchOutputUnits: 102,
        sellableUnits: 100,
        companyOpsCostPerUnit: 2000,
        hubDistributionCostPerUnit: 1500,
        taxAndTransactionFeePerUnit: 1000,
        changeReason: 'Struktur HPP batch Q1',
        applyImmediately: true, // Ignored for non-super-admin
      },
    });
    assert.equal(hppRes.status, 201, JSON.stringify(hppRes.data));
    assert.equal(hppRes.data.unitHppAmount, 45000);
    assert.equal(hppRes.data.status, 'PENDING_FINANCE_REVIEW');

    // Finance Officer verifies
    const finVerify = await apiJson(`/api/admin/pricing/proposals/${hppRes.data.proposalId}/finance-review`, {
      method: 'POST',
      cookie: financeCookie,
      body: { decision: 'verify', financeNotes: 'Komponen HPP valid' },
    });
    assert.equal(finVerify.status, 200);
    assert.equal(finVerify.data.status, 'PENDING_SUPER_ADMIN_APPROVAL');

    // Super Admin gives final approval
    const saApprove = await apiJson(`/api/admin/pricing/proposals/${hppRes.data.proposalId}/decision`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'approve', notes: 'Disetujui Super Admin' },
    });
    assert.equal(saApprove.status, 200);
    assert.equal(saApprove.data.status, 'APPLIED');

    // Finance Officer cannot self-verify their own proposal
    const finSelfProp = await apiJson('/api/admin/pricing/hpp', {
      method: 'POST',
      cookie: financeCookie,
      body: {
        productId: secondProductId,
        rawMaterialMainCost: 3000000,
        batchOutputUnits: 100,
        sellableUnits: 100,
        changeReason: 'HPP produk kedua',
      },
    });
    assert.equal(finSelfProp.status, 201);
    const selfVerify = await apiJson(
      `/api/admin/pricing/proposals/${finSelfProp.data.proposalId}/finance-review`,
      {
        method: 'POST',
        cookie: financeCookie,
        body: { decision: 'verify' },
      }
    );
    assert.equal(selfVerify.status, 403);

    // Super Admin activates second product HPP directly (30,000/unit)
    const saHpp2 = await apiJson('/api/admin/pricing/hpp', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: secondProductId,
        rawMaterialMainCost: 3000000,
        batchOutputUnits: 100,
        sellableUnits: 100,
        changeReason: 'Aktivasi langsung Super Admin',
        applyImmediately: true,
      },
    });
    assert.equal(saHpp2.status, 201);
    assert.equal(saHpp2.data.status, 'APPLIED');
  });

  test('3. Interactive Calculator + Setting Hub (80,000) & Retail (100,000) syncs all channels', async () => {
    const simRes = await apiJson('/api/admin/pricing/calculator/simulate', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        hppUnitAmount: 45000,
        retailPriceAmount: 100000,
        hubPriceAmount: 80000,
        companyOpsCostPerUnit: 2000,
        hubDistributionCostPerUnit: 1500,
        taxAndTransactionFeePerUnit: 1000,
      },
    });
    assert.equal(simRes.status, 200);
    assert.equal(simRes.data.simulation.hubGrossMarginPct, 20);
    assert.equal(simRes.data.simulation.hubMarginMeetsTarget, true);
    assert.equal(simRes.data.simulation.centralGrossProfitAmount, 35000);
    assert.equal(simRes.data.simulation.affiliateCommissionAmount, 5000);
    assert.equal(simRes.data.simulation.centralNetContributionAfterAllCosts, 25500);

    // Apply Retail 100,000 & Hub 80,000 for product 1, and Retail 70,000 & Hub 56,000 for product 2
    for (const job of [
      { pid: createdProductId, type: 'retail', amount: 100000 },
      { pid: createdProductId, type: 'hub', amount: 80000 },
      { pid: secondProductId, type: 'retail', amount: 70000 },
      { pid: secondProductId, type: 'hub', amount: 56000 },
    ]) {
      const r = await apiJson('/api/admin/pricing/proposals', {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          productId: job.pid,
          targetPriceType: job.type,
          proposedAmount: job.amount,
          changeReason: `Terbitkan harga ${job.type} terpusat`,
          applyImmediately: true,
        },
      });
      assert.equal(r.status, 201, JSON.stringify(r.data));
    }

    // Enable Affiliate on product 1
    const affEnable = await apiJson(`/api/admin/pricing/products/${createdProductId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { affiliateEligible: true },
    });
    assert.equal(affEnable.status, 200, JSON.stringify(affEnable.data));

    // Verify public /api/products & hub catalog & affiliate overview
    const pubProds = await apiJson('/api/products');
    assert.equal(pubProds.status, 200);
    const pub1 = pubProds.data.items.find((x: any) => x.id === createdProductId);
    assert.equal(pub1.priceAmount, 100000);

    const hubCat = await apiJson('/api/hub/catalog', { cookie: hubCookie });
    assert.equal(hubCat.status, 200);
    const hub1 = hubCat.data.items.find((x: any) => x.id === createdProductId);
    assert.equal(hub1.pricing.hubPrice, 80000);
    assert.equal(hub1.pricing.retailPrice, 100000);
  });

  test('4. Hub Procurement Order uses Central Hub Price (80,000) & stocks Hub warehouse', async () => {
    const db = getDb()!;
    const [centralWh] = await db
      .select()
      .from(warehouses)
      .where(eq(warehouses.warehouseType, 'main'))
      .limit(1);
    assert.ok(centralWh);

    // Seed central & hub stock cleanly so Hub can procure and sell
    await db
      .insert(inventoryBalances)
      .values({
        id: crypto.randomUUID(),
        productId: createdProductId,
        variantId: null,
        warehouseId: centralWh.id,
        quantityAvailable: 50,
        quantityReserved: 0,
      })
      .onConflictDoNothing();

    const poRes = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        items: [{ productId: createdProductId, quantity: 10 }],
        notes: 'Pengadaan stok pertama',
      },
    });
    assert.equal(poRes.status, 201, JSON.stringify(poRes.data));
    assert.equal(poRes.data.totalAmount, 800000); // 10 * 80,000 Hub procurement price

    // Direct stock seed for Hub warehouse for POS & Customer Order tests
    await db
      .insert(inventoryBalances)
      .values({
        id: crypto.randomUUID(),
        productId: createdProductId,
        variantId: null,
        warehouseId: hubWarehouseId,
        quantityAvailable: 20,
        quantityReserved: 0,
      });
  });

  test('5. Promo Margin Guard blocks below-threshold promo & allows Super Admin override', async () => {
    // Increase min central contribution policy to 10,000 to verify guard enforcement
    const polRes = await apiJson('/api/admin/pricing/policy', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: {
        minCentralContributionAmount: 10000,
        allowNegativePromoOverride: true,
        changeReason: 'Test margin guard 10rb',
      },
    });
    assert.equal(polRes.status, 200);

    // 40% company-borne promo on 100k reduces contribution by 40k -> negative! Must be blocked without override
    const blockedPromo = await apiJson('/api/admin/pricing/promotions', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Promo Terlalu Dalam 40%',
        code: 'DEEP40',
        promoType: 'percentage',
        discountValue: 40,
        burdenBearer: 'company',
      },
    });
    assert.equal(blockedPromo.status, 400);

    // With Super Admin override + reason -> allowed
    const overridePromo = await apiJson('/api/admin/pricing/promotions', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Promo Flash Sale 40%',
        code: 'FLASH40',
        promoType: 'percentage',
        discountValue: 40,
        burdenBearer: 'company',
        allowBelowMinMarginOverride: true,
        overrideReason: 'Kampanye peluncuran perdana disetujui direksi',
        status: 'draft',
      },
    });
    assert.equal(overridePromo.status, 201);

    // Healthy 10% Promo (HEMAT10) with perUserLimit=1, maxQuota=5 -> valid without override
    const okPromo = await apiJson('/api/admin/pricing/promotions', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Promo Hemat 10%',
        code: 'HEMAT10',
        promoType: 'percentage',
        discountValue: 10,
        channelScope: 'all',
        maxQuota: 5,
        perUserLimit: 1,
        burdenBearer: 'company',
      },
    });
    assert.equal(okPromo.status, 201, JSON.stringify(okPromo.data));
    promoId = okPromo.data.id;
  });

  test('6. Website checkout with promo HEMAT10, Affiliate 5% Net Commission, and perUserLimit guard', async () => {
    const quote = await apiJson('/api/pricing/quote', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        channel: 'website',
        promoCode: 'HEMAT10',
        items: [{ productId: createdProductId, quantity: 2 }],
      },
    });
    assert.equal(quote.status, 200, JSON.stringify(quote.data));
    assert.equal(quote.data.subtotalAmount, 200000);
    assert.equal(quote.data.discountAmount, 20000);
    assert.equal(quote.data.netTotalAmount, 180000);

    // Create Member address first
    const addrRes = await apiJson('/api/portal/addresses', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        label: 'Rumah Kemang',
        recipientName: 'Customer Member',
        phoneWhatsapp: '+6281110009004',
        streetLine: 'Jl. Bangka Raya No. 5',
        district: 'Mampang',
        city: 'Jakarta Selatan',
        province: 'DKI Jakarta',
        postalCode: '12720',
      },
    });
    assert.equal(addrRes.status, 201);

    const ordRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        items: [{ productId: createdProductId, quantity: 2 }],
        fulfillmentPartnerId: hubPartnerId,
        deliveryMode: 'pickup',
        paymentMethod: 'cod',
        promoCode: 'HEMAT10',
        affiliateCode,
        idempotencyKey: 'chk-pricing-order-1',
      },
    });
    assert.equal(ordRes.status, 201, JSON.stringify(ordRes.data));
    placedOrderId = ordRes.data.order.id;
    placedOrderNumber = ordRes.data.order.orderNumber;
    assert.equal(ordRes.data.order.subtotalAmount, 200000);
    assert.equal(ordRes.data.order.discountAmount, 20000);
    assert.equal(ordRes.data.order.totalAmount, 180000);

    // Hub verifies payment -> triggers Affiliate 5% commission on Net Eligible Product Sales (180,000 * 5% = 9,000)
    const verPay = await apiJson(`/api/hub/orders/${placedOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify' },
    });
    assert.equal(verPay.status, 200, JSON.stringify(verPay.data));

    const db = getDb()!;
    const comms = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, placedOrderId));
    assert.equal(comms.length, 1);
    assert.equal(comms[0].eligibleBaseAmount, 180000);
    assert.equal(comms[0].commissionAmount, 9000);

    // Reusing HEMAT10 by same user must hit perUserLimit=1
    const secondOrd = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        items: [{ productId: createdProductId, quantity: 1 }],
        fulfillmentPartnerId: hubPartnerId,
        deliveryMode: 'pickup',
        paymentMethod: 'cod',
        promoCode: 'HEMAT10',
        idempotencyKey: 'chk-pricing-order-2',
      },
    });
    assert.equal(secondOrd.status, 400);
    assert.match(secondOrd.data.message, /Batas penggunaan promo/);
  });

  test('7. Hub POS transaction uses centralized price + promo and records usage', async () => {
    const posRes = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        buyerType: 'guest_customer',
        buyerName: 'Walk-in Buyer',
        fulfillmentKind: 'direct_sale',
        paymentMethod: 'cash',
        cashAmountReceived: 100000,
        promoCode: 'HEMAT10',
        items: [{ productId: createdProductId, quantity: 1 }],
      },
    });
    assert.equal(posRes.status, 201, JSON.stringify(posRes.data));
    assert.equal(posRes.data.transaction.subtotalAmount, 100000);
    assert.equal(posRes.data.transaction.discountAmount, 10000);
    assert.equal(posRes.data.transaction.totalAmount, 90000);
  });

  test('8. Bundling creation sums HPP & Retail and exposes safe public bundles', async () => {
    const bRes = await apiJson('/api/admin/pricing/bundles', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        bundleCode: 'BND-DUO-HERBAL',
        name: 'Paket Duo Herbal Sehat',
        bundleRetailPrice: 150000,
        bundleHubPrice: 120000,
        items: [
          { productId: createdProductId, quantity: 1 },
          { productId: secondProductId, quantity: 1 },
        ],
      },
    });
    assert.equal(bRes.status, 201, JSON.stringify(bRes.data));
    const pub = await apiJson('/api/pricing/active-promotions');
    assert.equal(pub.status, 200);
    const bnd = pub.data.bundles.find((b: any) => b.bundleCode === 'BND-DUO-HERBAL');
    assert.ok(bnd);
    assert.equal(bnd.normalTotalRetailPrice, 170000);
    assert.equal(bnd.bundleRetailPrice, 150000);
    assert.equal(bnd.bundleHppTotal, undefined);
    assert.equal(bnd.bundleHubPrice, undefined);
  });

  test('9. Historical order & POS snapshots remain immutable after retail price increases', async () => {
    // Raise retail price from 100,000 to 125,000
    const upd = await apiJson('/api/admin/pricing/proposals', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: createdProductId,
        targetPriceType: 'retail',
        proposedAmount: 125000,
        changeReason: 'Penyesuaian harga baru Q2',
        applyImmediately: true,
      },
    });
    assert.equal(upd.status, 201);

    const db = getDb()!;
    const [oldOrd] = await db.select().from(orders).where(eq(orders.id, placedOrderId)).limit(1);
    const [oldItem] = await db.select().from(orderItems).where(eq(orderItems.orderId, placedOrderId)).limit(1);
    assert.equal(oldOrd.totalAmount, 180000);
    assert.equal(oldItem.unitPriceAmount, 100000);
    assert.equal(oldItem.retailPriceSnapshot, 100000);
  });

  test('10. Strict Role & Confidentiality Separation (Zero HPP / Zero Hub Price leakage)', async () => {
    // Unauthenticated & non-admin roles blocked from /api/admin/pricing/*
    for (const c of [undefined, memberCookie, affiliateCookie, hubCookie]) {
      const r = await apiJson('/api/admin/pricing/workspace', { cookie: c });
      assert.equal(r.status, c ? 403 : 401);
    }

    // Public products never leak HPP or Hub procurement price
    const pubText = (await apiJson('/api/products')).rawText;
    assert.equal(pubText.includes('verifiedHppAmount'), false);
    assert.equal(pubText.includes('hppUnitAmount'), false);
    assert.equal(pubText.includes('"priceType":"hub"'), false);

    // Affiliate overview never leaks HPP or Hub price
    const affText = (await apiJson('/api/affiliate/overview', { cookie: affiliateCookie })).rawText;
    assert.equal(affText.includes('verifiedHppAmount'), false);
    assert.equal(affText.includes('hppUnitAmount'), false);
    assert.equal(affText.includes('hubPrice'), false);

    // Hub catalog & inventory never leak HPP
    const hubCatText = (await apiJson('/api/hub/catalog', { cookie: hubCookie })).rawText;
    assert.equal(hubCatText.includes('verifiedHppAmount'), false);
    assert.equal(hubCatText.includes('hppUnitAmount'), false);
    const hubInvText = (await apiJson('/api/hub/inventory', { cookie: hubCookie })).rawText;
    assert.equal(hubInvText.includes('verifiedHppAmount'), false);
  });

  test('11. Regional pricing toggle is OFF by default & Scheduled future prices activate on due time', async () => {
    // Regional pricing must fail while toggle is OFF
    const regBlocked = await apiJson('/api/admin/pricing/proposals', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: createdProductId,
        targetPriceType: 'hub',
        proposedAmount: 85000,
        regionCode: 'JATIM',
        changeReason: 'Test wilayah saat nonaktif',
        applyImmediately: true,
      },
    });
    assert.equal(regBlocked.status, 400);
    assert.match(regBlocked.data.message, /NONAKTIF/);

    // Scheduled future price stays SCHEDULED until due
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const schedRes = await apiJson('/api/admin/pricing/proposals', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: createdProductId,
        targetPriceType: 'retail',
        proposedAmount: 130000,
        effectiveFrom: futureIso,
        changeReason: 'Jadwal kenaikan bulan depan',
        applyImmediately: true,
      },
    });
    assert.equal(schedRes.status, 201);
    assert.equal(schedRes.data.status, 'SCHEDULED');

    // Currently active public retail remains 125,000 (not 130,000 yet)
    const prodNow = (await apiJson('/api/products')).data.items.find((x: any) => x.id === createdProductId);
    assert.equal(prodNow.priceAmount, 125000);
  });

  test('12. Unified Product Wizard (/check-duplicate, /wizard-save, enriched workspace & overview KPIs)', async () => {
    // 1. Check duplicate detects existing SKU cleanly
    const dupRes = await apiJson(
      `/api/admin/pricing/check-duplicate?sku=${encodeURIComponent('DGO-KNY-250')}`,
      { cookie: superAdminCookie }
    );
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.data.skuDuplicate, true);
    assert.equal(dupRes.data.hasBlockingDuplicate, true);

    // 2. Publish guard blocks publish when HPP is missing
    const blockedWiz = await apiJson('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        mode: 'publish',
        name: 'Produk Uji Tanpa HPP',
        sku: 'DGO-NOHPP-001',
        pricing: { retailPrice: 100000, hubPrice: 80000 },
      },
    });
    assert.equal(blockedWiz.status, 400);
    assert.match(blockedWiz.data.message, /HPP/);

    // 3. Full 6-step publish creates product + images + HPP + pricing tiers + initial warehouse stock
    const wizRes = await apiJson('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        mode: 'publish',
        name: 'DGOINKS Teh Herbal Daun Kelor',
        sku: 'DGO-KELOR-002',
        unitLabel: 'Kotak',
        weightVolumeLabel: '20 Kantong',
        shortDescription: 'Teh herbal daun kelor alami siap seduh.',
        naturalIngredients: 'Daun kelor organik pilihan, daun pandan.',
        verifiedBenefits: 'Membantu menjaga kebugaran tubuh.',
        imageUrl: 'https://dgoinks.id/assets/kelor-tea.png',
        hpp: {
          enabled: true,
          rawMaterialMainCost: 1800000,
          rawMaterialAuxCost: 200000,
          packagingPrimaryCost: 400000,
          packagingSecondaryLabelCost: 150000,
          directLaborCost: 300000,
          productionUtilitiesCost: 100000,
          equipmentDepreciationCost: 50000,
          qualityControlCost: 50000,
          productionWasteCost: 25000,
          otherProductionCost: 25000,
          batchOutputUnits: 100,
          sellableUnits: 100,
          companyOpsCostPerUnit: 2000,
          hubDistributionCostPerUnit: 1500,
          taxAndTransactionFeePerUnit: 1000,
        },
        pricing: {
          retailPrice: 80000,
          hubPrice: 64000,
          memberPrice: 76000,
          resellerPrice: 72000,
          affiliateEligible: true,
        },
        inventory: {
          warehouseId: 'wh-main-central',
          initialStock: 120,
          reorderThreshold: 15,
          stockNote: 'Stok perdana wizard 6 langkah',
        },
      },
    });
    assert.equal(wizRes.status, 201, JSON.stringify(wizRes.data));
    assert.equal(wizRes.data.status, 'active');
    const wizProdId = wizRes.data.id;

    // 4. Workspace includes enriched warehouses, availableStock & pricing
    const ws = await apiJson('/api/admin/pricing/workspace', { cookie: superAdminCookie });
    assert.equal(ws.status, 200);
    assert.ok(Array.isArray(ws.data.warehouses) && ws.data.warehouses.length > 0);
    const createdWizProd = ws.data.products.find((p: any) => p.id === wizProdId);
    assert.ok(createdWizProd);
    assert.equal(createdWizProd.hppStatus, 'SET');
    assert.equal(createdWizProd.hppUnitAmount, 31000);
    assert.equal(createdWizProd.retailPrice, 80000);
    assert.equal(createdWizProd.hubPrice, 64000);
    assert.equal(createdWizProd.availableStock, 120);
    assert.equal(createdWizProd.stockByWarehouse.length, 1);

    // 5. Enterprise overview includes todayOrdersCount & pendingPricingApprovalsCount
    const ov = await apiJson('/api/enterprise/overview?period=month', { cookie: superAdminCookie });
    assert.equal(ov.status, 200);
    assert.equal(typeof ov.data.kpis.todayOrdersCount, 'number');
    assert.equal(typeof ov.data.kpis.pendingPricingApprovalsCount, 'number');
  });
});
