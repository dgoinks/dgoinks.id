import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { getDb, resetDbClientCache } from '../db/client';
import {
  activityLogs,
  commissionRecords,
  inventoryBalances,
  inventoryMovements,
  orderItems,
  orders,
  pricingChangeLogs,
  productHppProfiles,
  products,
  roles,
  stockOpnames,
  users,
  warehouses,
} from '../db/schema';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-prompt4-20scenarios-${Date.now()}.sqlite`);

describe('PROMPT 04 — DGOINKS PRODUCT, HPP, PRICING & INVENTORY (20 End-to-End Scenarios)', () => {
  let server: Server;
  let baseUrl = '';
  let originalDbUrl: string | undefined;
  let originalDbToken: string | undefined;

  let superAdminCookie = '';
  let financeCookie = '';
  let invManagerCookie = '';
  let hubCookie = '';
  let hubUserId = '';
  let hubPartnerId = '';
  let hubWarehouseId = '';
  let memberCookie = '';
  let affiliateCookie = '';
  let affiliateCode = '';
  let centralWarehouseId = '';

  let categoryId = '';
  let ownBrandId = '';
  let partnerBrandId = '';
  let supplierId = '';
  let consignmentProdId = '';
  let mainProdId = '';
  let umkmProdId = '';
  let archiveProdId = '';
  let sharedPromoCode = 'BERSAMA20';
  let placedAffOrderId = '';
  let pastCommissionAmount = 0;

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
    authRateLimiters.register.reset();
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
        fullName: 'Super Admin Prompt4',
        email: 'sa.p4@dgoinks.id',
        phoneWhatsapp: '+6281110008001',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
      },
    });
    assert.equal(sa.status, 201, JSON.stringify(sa.data));
    superAdminCookie = sa.cookie;

    // 2. Finance & Inventory Manager roles
    const db = getDb()!;
    const finReg = await registerAndLogin('Finance P4', 'fin.p4@dgoinks.id', '+6281110008002');
    const invReg = await registerAndLogin('Inventory Lead P4', 'inv.p4@dgoinks.id', '+6281110008003');
    const [finRole] = await db.select().from(roles).where(eq(roles.code, 'finance_officer')).limit(1);
    const [invRole] = await db.select().from(roles).where(eq(roles.code, 'inventory_manager')).limit(1);
    assert.ok(finRole && invRole);
    await db.update(users).set({ roleId: finRole.id }).where(eq(users.id, finReg.user.id));
    await db.update(users).set({ roleId: invRole.id }).where(eq(users.id, invReg.user.id));
    financeCookie = finReg.cookie;
    invManagerCookie = invReg.cookie;

    // Central Warehouse lookup
    const [centralWh] = await db.select().from(warehouses).where(eq(warehouses.warehouseType, 'main')).limit(1);
    assert.ok(centralWh);
    centralWarehouseId = centralWh.id;

    // 3. Member
    const memReg = await registerAndLogin('Pelanggan P4', 'mem.p4@dgoinks.id', '+6281110008004');
    memberCookie = memReg.cookie;

    // 4. Approved Affiliate Reseller (Level 1)
    const affReg = await registerAndLogin('Affiliate P4', 'aff.p4@dgoinks.id', '+6281110008005');
    affiliateCookie = affReg.cookie;
    const affApp = await apiJson('/api/partnership/applications', {
      method: 'POST',
      cookie: affiliateCookie,
      body: {
        partnershipTier: 'reseller',
        applicantName: 'Affiliate P4',
        companyOrStoreName: 'Gerai Sehat P4',
        phoneWhatsapp: '+6281110008005',
        cityProvince: 'Jakarta Selatan',
        district: 'Mampang',
        businessSummary: 'Pemasaran produk alami DGOINKS resmi.',
      },
    });
    assert.equal(affApp.status, 201, JSON.stringify(affApp.data));
    const affAppId = affApp.data.item.id;
    const agr = await apiJson(`/api/partnership/applications/${affAppId}/agreement`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { accepted: true, signatureText: 'Affiliate P4' },
    });
    assert.equal(agr.status, 200, JSON.stringify(agr.data));
    const sub = await apiJson(`/api/partnership/applications/${affAppId}/submit`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: {},
    });
    assert.equal(sub.status, 200, JSON.stringify(sub.data));
    const preApprove = await apiJson(`/api/enterprise/partnership/applications/${affAppId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'approve', reason: 'Setujui pengajuan awal Affiliate' },
    });
    assert.equal(preApprove.status, 200, JSON.stringify(preApprove.data));
    const payInit = await apiJson(`/api/partnership/applications/${affAppId}/payment/initiate`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { paymentMethod: 'qris', amount: 50000 },
    });
    assert.ok(payInit.status === 200 || payInit.status === 201, JSON.stringify(payInit.data));
    const payPrf = await apiJson(`/api/partnership/applications/${affAppId}/payment/proof`, {
      method: 'POST',
      cookie: affiliateCookie,
      body: { gatewayReference: 'QRIS-P4-AFF', proofNotes: 'Lunas' },
    });
    assert.equal(payPrf.status, 200, JSON.stringify(payPrf.data));
    const verPay = await apiJson(`/api/enterprise/partnership/applications/${affAppId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'verify_payment', reason: 'Mutasi valid' },
    });
    assert.equal(verPay.status, 200, JSON.stringify(verPay.data));
    const actAff = await apiJson(`/api/enterprise/partnership/applications/${affAppId}/action`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { action: 'activate', reason: 'Aktifkan akun Affiliate P4' },
    });
    assert.equal(actAff.status, 200, JSON.stringify(actAff.data));
    const affOverview = await apiJson('/api/affiliate/overview', { cookie: affiliateCookie });
    assert.equal(affOverview.status, 200, JSON.stringify(affOverview.data));
    affiliateCode = affOverview.data.profile.affiliateCode;
    assert.ok(affiliateCode.startsWith('DGA-'));

    // 5. Verified DGOINKS HUB with verified payment profile
    const hubReg = await registerAndLogin('Hub Mitra P4', 'hub.p4@dgoinks.id', '+6281110008006');
    hubUserId = hubReg.user.id;
    const hubApp = await apiJson('/api/hub/apply', {
      method: 'POST',
      cookie: hubReg.cookie,
      body: {
        ownerName: 'Hub Mitra P4',
        hubName: 'DGOINKS Hub Tebet P4',
        streetAddress: 'Jl. Tebet Barat Dalam No. 12',
        cityProvince: 'Jakarta Selatan',
        district: 'Tebet',
        operationalPhone: '+6281110008006',
        email: 'hub.p4@dgoinks.id',
        operatingHours: '08:00 - 20:00 WIB',
        storageCapacityNote: 'Rak dingin bersih',
        documentReferences: ['KTP'],
        businessSummary: 'Pickup, Delivery, dan POS Resmi',
        acceptTerms: true,
      },
    });
    assert.equal(hubApp.status, 201);
    await apiJson(`/api/admin/applications/${hubApp.data.id ?? hubApp.data.applicationId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Disetujui' },
    });
    const hubStat = await apiJson('/api/hub/me/status', { cookie: hubReg.cookie });
    hubCookie = hubReg.cookie;
    hubPartnerId = hubStat.data.partnerProfile.id;
    hubWarehouseId = hubStat.data.warehouse.id;

    await apiJson(`/api/enterprise/hubs/${hubPartnerId}/activate`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Aktifkan Hub P4' },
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
    await apiJson('/api/hub/payment-profile', {
      method: 'PUT',
      cookie: hubCookie,
      body: {
        paymentBankName: 'BCA',
        paymentAccountNumber: '8800112233',
        paymentAccountHolder: 'DGOINKS Hub Tebet P4',
        paymentQrisMerchantId: 'QRIS-P4-HUB',
        paymentQrisPayload: '000201QRISP4HUB',
        paymentQrisImageUrl: 'https://dgoinks.id/qris-p4.png',
        paymentMethods: { bank_transfer: true, qris_manual: true, cod: true, cash: true },
        paymentIsPersonalAccount: false,
      },
    });
    await apiJson(`/api/enterprise/hubs/${hubPartnerId}/payment-profile/verify`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'VERIFIED', reason: 'Rekening Hub valid' },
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
      if (fs.existsSync(`${TEMP_DB_PATH}${suffix}`)) fs.unlinkSync(`${TEMP_DB_PATH}${suffix}`);
    }
  });

  test('Skenario 1: Penolakan tegas produk digital/virtual pada seluruh endpoint pembuatan produk', async () => {
    const r1 = await apiJson('/api/admin/pricing/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'E-Book Herbal Digital', sku: 'DIG-001', productKind: 'digital' },
    });
    assert.equal(r1.status, 400);
    assert.match(r1.data.message, /fisik|digital|virtual/i);

    const r2 = await apiJson('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { mode: 'draft', name: 'Voucher Virtual DGOINKS', sku: 'VIR-001', productKind: 'virtual' },
    });
    assert.equal(r2.status, 400);

    const r3 = await apiJson('/api/operations/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'Kelas Online Herbal', sku: 'CLS-001', productKind: 'digital' },
    });
    assert.equal(r3.status, 400);
  });

  test('Skenario 2 & 3: Manajemen Kategori & Merek (Sendiri vs Mitra) + Unik SKU/Slug', async () => {
    const cat = await apiJson('/api/admin/pricing/categories', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'Herbal Alami Harian', sortOrder: 1 },
    });
    assert.equal(cat.status, 201);
    categoryId = cat.data.id;

    const brOwn = await apiJson('/api/admin/pricing/brands', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'DGOINKS Reserve', code: 'DGO-OWN', isOwnBrand: true, description: 'Merek resmi PT AINK' },
    });
    assert.equal(brOwn.status, 201);
    ownBrandId = brOwn.data.id;

    const brPartner = await apiJson('/api/admin/pricing/brands', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'UMKM Sari Nusantara', code: 'UMK-PTR', isOwnBrand: false, description: 'Merek mitra konsinyasi' },
    });
    assert.equal(brPartner.status, 201);
    partnerBrandId = brPartner.data.id;

    const created = await apiJson('/api/admin/pricing/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'DGOINKS Jahe Merah Murni 250g',
        sku: 'DGO-JM-250',
        slug: 'dgoinks-jahe-merah-250',
        categoryId,
        brandId: ownBrandId,
        unitLabel: 'Botol',
        weightVolumeLabel: '250 g',
        productKind: 'physical',
      },
    });
    assert.equal(created.status, 201);
    mainProdId = created.data.id;

    const dupCheck = await apiJson('/api/admin/pricing/check-duplicate?sku=DGO-JM-250&slug=dgoinks-jahe-merah-250', {
      cookie: superAdminCookie,
    });
    assert.equal(dupCheck.status, 200);
    assert.equal(dupCheck.data.skuDuplicate, true);
    assert.equal(dupCheck.data.slugDuplicate, true);
    assert.equal(dupCheck.data.hasBlockingDuplicate, true);

    const dupConflict = await apiJson('/api/admin/pricing/products', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'Duplikat Jahe', sku: 'DGO-JM-250', categoryId },
    });
    assert.equal(dupConflict.status, 409);
  });

  test('Skenario 4: Pendaftaran Pemasok/UMKM dan Produk Konsinyasi (CONSIGNMENT)', async () => {
    const sup = await apiJson('/api/admin/pricing/suppliers', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Koperasi UMKM Tani Sehat',
        partnerKind: 'umkm',
        contactPerson: 'Pak Budi',
        phone: '081299988877',
        city: 'Garut, Jawa Barat',
      },
    });
    assert.equal(sup.status, 201);
    supplierId = sup.data.id;

    const consWiz = await apiJson('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        mode: 'publish',
        name: 'Gula Aren Cair Konsinyasi Garut',
        sku: 'DGO-AREN-KONS1',
        categoryId,
        brandId: partnerBrandId,
        sourceType: 'CONSIGNMENT',
        supplierId,
        consignmentPartnerName: 'Koperasi UMKM Tani Sehat',
        consignmentCommissionBps: 1500,
        consignmentSettlementDays: 14,
        hpp: {
          enabled: true,
          sourceType: 'CONSIGNMENT',
          purchasePricePerUnit: 25000,
          purchaseUnitLabel: 'Botol',
          unitsPerPurchasePack: 1,
          purchaseQty: 1,
          freightCost: 1500,
          repackagingCost: 500,
          handlingCost: 0,
          otherDirectCost: 0,
          requestedCompletenessStatus: 'VERIFIED',
        },
        pricing: {
          retailPrice: 50000,
          hubPrice: 40000, // 20% Hub margin
          affiliateEligible: true,
        },
        inventory: {
          warehouseId: centralWarehouseId,
          initialStock: 30,
        },
      },
    });
    assert.equal(consWiz.status, 201, JSON.stringify(consWiz.data));
    assert.equal(consWiz.data.sourceType, 'CONSIGNMENT');
    consignmentProdId = consWiz.data.id;
  });

  test('Skenario 5: Wizard 7 Langkah Simpan Draft lalu Lengkapi & Publish Resmi', async () => {
    const draftRes = await apiJson('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        mode: 'draft',
        name: 'DGOINKS VCO Kelapa Hijau',
        sku: 'DGO-VCO-300',
        categoryId,
        brandId: ownBrandId,
        unitLabel: 'Botol',
        weightVolumeLabel: '300 ml',
        shortDescription: 'Draft minyak kelapa murni cold-pressed',
      },
    });
    assert.equal(draftRes.status, 201, JSON.stringify(draftRes.data));
    assert.equal(draftRes.data.status, 'draft');
    const draftId = draftRes.data.id;

    const pubRes = await apiJson('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        editingProductId: draftId,
        mode: 'publish',
        name: 'DGOINKS VCO Kelapa Hijau',
        sku: 'DGO-VCO-300',
        categoryId,
        brandId: ownBrandId,
        unitLabel: 'Botol',
        weightVolumeLabel: '300 ml',
        shortDescription: 'Minyak kelapa murni cold-pressed alami',
        hpp: {
          enabled: true,
          sourceType: 'SELF_PRODUCED',
          rawMaterialMainCost: 1500000,
          rawMaterialAuxCost: 200000,
          packagingPrimaryCost: 350000,
          packagingSecondaryLabelCost: 100000,
          directLaborCost: 250000,
          productionUtilitiesCost: 50000,
          equipmentDepreciationCost: 25000,
          qualityControlCost: 25000,
          productionWasteCost: 0,
          otherProductionCost: 0,
          batchOutputUnits: 100,
          sellableUnits: 100, // Rp25.000/botol
        },
        pricing: {
          retailPrice: 70000,
          hubPrice: 56000, // 20% Hub margin
          affiliateEligible: true,
        },
        inventory: {
          warehouseId: centralWarehouseId,
          initialStock: 50,
          reorderThreshold: 10,
        },
      },
    });
    assert.ok(pubRes.status === 200 || pubRes.status === 201, JSON.stringify(pubRes.data));
    assert.equal(pubRes.data.status, 'active');
    archiveProdId = draftId;
  });

  test('Skenario 6, 7 & 8: HPP Produksi Sendiri, UMKM PROVISIONAL (null tanpa tebak 0), & Histori HPP Immutabel', async () => {
    // Self-produced 10 components on mainProdId: Rp3.600.000 / 100 unit layak jual = Rp36.000/unit
    const hpp1 = await apiJson('/api/admin/pricing/hpp', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: mainProdId,
        sourceType: 'SELF_PRODUCED',
        rawMaterialMainCost: 2000000,
        rawMaterialAuxCost: 300000,
        packagingPrimaryCost: 400000,
        packagingSecondaryLabelCost: 100000,
        directLaborCost: 400000,
        productionUtilitiesCost: 150000,
        equipmentDepreciationCost: 100000,
        qualityControlCost: 50000,
        productionWasteCost: 50000,
        otherProductionCost: 50000,
        batchOutputUnits: 105,
        sellableUnits: 100,
        applyImmediately: true,
        changeReason: 'Perhitungan HPP Batch Awal 10 komponen',
      },
    });
    assert.equal(hpp1.status, 201, JSON.stringify(hpp1.data));
    assert.equal(hpp1.data.unitHppAmount, 36000);

    // Update to version 2 (Rp40.000/unit) and verify old HPP version stays intact as historical inactive row
    const hpp2 = await apiJson('/api/admin/pricing/hpp', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: mainProdId,
        sourceType: 'SELF_PRODUCED',
        rawMaterialMainCost: 2400000,
        rawMaterialAuxCost: 300000,
        packagingPrimaryCost: 400000,
        packagingSecondaryLabelCost: 100000,
        directLaborCost: 400000,
        productionUtilitiesCost: 150000,
        equipmentDepreciationCost: 100000,
        qualityControlCost: 50000,
        productionWasteCost: 50000,
        otherProductionCost: 50000,
        batchOutputUnits: 100,
        sellableUnits: 100,
        applyImmediately: true,
        changeReason: 'Kenaikan harga rimpang jahe merah Q2',
      },
    });
    assert.equal(hpp2.status, 201);
    assert.equal(hpp2.data.unitHppAmount, 40000);

    const db = getDb()!;
    const hppHistory = await db
      .select()
      .from(productHppProfiles)
      .where(eq(productHppProfiles.productId, mainProdId))
      .orderBy(desc(productHppProfiles.createdAt));
    assert.equal(hppHistory.length, 2);
    assert.ok(hppHistory.some((h) => h.unitHppAmount === 36000 && h.status === 'superseded'));
    assert.ok(hppHistory.some((h) => h.unitHppAmount === 40000 && h.status === 'active'));

    // UMKM PROVISIONAL with null optional costs -> remains null + BELUM_TERPERINCI
    const umkmWiz = await apiJson('/api/admin/pricing/wizard-save', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        mode: 'publish',
        name: 'Kencur Bubuk UMKM Provisonal',
        sku: 'DGO-KNCR-UMKM',
        categoryId,
        sourceType: 'UMKM_LOCAL',
        supplierId,
        supplierOrUmkmName: 'Koperasi UMKM Tani Sehat',
        hpp: {
          enabled: true,
          sourceType: 'UMKM_LOCAL',
          purchasePricePerUnit: 30000,
          purchaseUnitLabel: 'Pouch',
          unitsPerPurchasePack: 1,
          purchaseQty: 1,
          freightCost: null,
          repackagingCost: null,
          handlingCost: null,
          otherDirectCost: null,
        },
        pricing: { retailPrice: 60000, hubPrice: 48000, affiliateEligible: true },
        inventory: { warehouseId: centralWarehouseId, initialStock: 25 },
      },
    });
    assert.equal(umkmWiz.status, 201, JSON.stringify(umkmWiz.data));
    assert.equal(umkmWiz.data.hppCompletenessStatus, 'PROVISIONAL');
    umkmProdId = umkmWiz.data.id;

    const ws1 = await apiJson('/api/admin/pricing/workspace', { cookie: superAdminCookie });
    const umkmRow = ws1.data.products.find((p: any) => p.id === umkmProdId);
    assert.equal(umkmRow.activeHppProfile.hppDetailStatus, 'BELUM_TERPERINCI');
    assert.equal(umkmRow.activeHppProfile.freightCost, null);
    assert.equal(umkmRow.unknownCostFields.length, 4);

    // Upgrade UMKM to VERIFIED -> SUDAH_DIHITUNG
    const umkmVer = await apiJson('/api/admin/pricing/hpp', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: umkmProdId,
        sourceType: 'UMKM_LOCAL',
        supplierId,
        purchasePricePerUnit: 30000,
        purchaseUnitLabel: 'Pouch',
        unitsPerPurchasePack: 1,
        purchaseQty: 1,
        freightCost: 2000,
        repackagingCost: 1000,
        handlingCost: 0,
        otherDirectCost: 0,
        requestedCompletenessStatus: 'VERIFIED',
        applyImmediately: true,
        changeReason: 'Biaya ongkir dan kemas ulang UMKM terperinci',
      },
    });
    assert.equal(umkmVer.status, 201);
    assert.equal(umkmVer.data.unitHppAmount, 33000);
    assert.equal(umkmVer.data.hppCompletenessStatus, 'VERIFIED');
  });

  test('Skenario 9: Harga Pengadaan Hub (80% / Margin 20%) & Simulasi Multi-Skenario', async () => {
    // Publish retail 100,000 and Hub 80,000 (20% margin) on mainProdId
    const pRet = await apiJson('/api/admin/pricing/proposals', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: mainProdId,
        targetPriceType: 'retail',
        proposedAmount: 100000,
        changeReason: 'Penetapan harga resmi Rp100.000',
        applyImmediately: true,
      },
    });
    assert.equal(pRet.status, 201);
    const pHub = await apiJson('/api/admin/pricing/proposals', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: mainProdId,
        targetPriceType: 'hub',
        proposedAmount: 80000,
        changeReason: 'Harga pengadaan Hub 80% (margin kotor 20%)',
        applyImmediately: true,
      },
    });
    assert.equal(pHub.status, 201);

    const actProd = await apiJson(`/api/admin/pricing/products/${mainProdId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { status: 'active', affiliateEligible: true },
    });
    assert.equal(actProd.status, 200, JSON.stringify(actProd.data));

    const multi = await apiJson('/api/admin/pricing/calculator/multi-scenario', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        hppUnitAmount: 40000,
        retailPriceAmount: 100000,
        hubPriceAmount: 80000,
        promoDiscountPerUnit: 10000,
      },
    });
    assert.equal(multi.status, 200);
    assert.equal(multi.data.scenarios.length, 5);
    const hubBearerRow = multi.data.scenarios.find((s: any) => s.scenarioKey === 'promo_hub');
    const sharedRow = multi.data.scenarios.find((s: any) => s.scenarioKey === 'promo_shared');
    assert.ok(hubBearerRow && sharedRow);
    assert.equal(hubBearerRow.affiliateCommissionAmount, 4500); // 5% * 90,000
    assert.equal(sharedRow.companyPromoCost, 5000);
    assert.equal(sharedRow.hubPromoCost, 5000);
  });

  test('Skenario 10 & 11: Promo Skema Company/Hub/Shared + Margin Guard + Override + Bundle', async () => {
    await apiJson('/api/admin/pricing/policy', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: {
        minCentralContributionAmount: 10000,
        allowNegativePromoOverride: true,
        changeReason: 'Aktifkan batas minimum kontribusi 10rb',
      },
    });

    // Reject promo that violates 100% split validation on shared
    const badShared = await apiJson('/api/admin/pricing/promotions', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Promo Split Salah',
        code: 'BADSPLIT',
        promoType: 'percentage',
        discountValue: 10,
        burdenBearer: 'shared',
        companySharePct: 40,
        hubSharePct: 40,
      },
    });
    assert.equal(badShared.status, 400);

    // Reject excessive discount without Super Admin override
    const tooDeep = await apiJson('/api/admin/pricing/promotions', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Diskon Ekstrem 50%',
        code: 'DEEP50',
        promoType: 'percentage',
        discountValue: 50,
        burdenBearer: 'company',
      },
    });
    assert.equal(tooDeep.status, 400);

    // Allow with Super Admin override + reason (as draft)
    const overrideOk = await apiJson('/api/admin/pricing/promotions', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Campaign Khusus 50%',
        code: 'OVR50',
        promoType: 'percentage',
        discountValue: 50,
        burdenBearer: 'company',
        allowBelowMinMarginOverride: true,
        overrideReason: 'Approval khusus peluncuran produk',
        status: 'draft',
      },
    });
    assert.equal(overrideOk.status, 201);

    // Create healthy shared 20% promo (60% Company / 40% Hub) -> 20% of 100k = 20k discount (12k company, 8k hub)
    const sharedPromo = await apiJson('/api/admin/pricing/promotions', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        name: 'Promo Bersama 20%',
        code: sharedPromoCode,
        promoType: 'percentage',
        discountValue: 20,
        burdenBearer: 'shared',
        companySharePct: 60,
        hubSharePct: 40,
        scopeType: 'product',
        targetProductId: mainProdId,
        channelScope: 'all',
        maxQuota: 20,
        perUserLimit: 5,
      },
    });
    assert.equal(sharedPromo.status, 201, JSON.stringify(sharedPromo.data));

    // Bundle creation
    const bundleRes = await apiJson('/api/admin/pricing/bundles', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        bundleCode: 'BND-JAHE-AREN',
        name: 'Paket Imun Jahe & Aren',
        bundleRetailPrice: 135000,
        bundleHubPrice: 108000,
        items: [
          { productId: mainProdId, quantity: 1 },
          { productId: consignmentProdId, quantity: 1 },
        ],
      },
    });
    assert.equal(bundleRes.status, 201, JSON.stringify(bundleRes.data));
  });

  test('Skenario 14: Pengadaan HUB (PO -> Approve -> Bayar -> Verifikasi -> Kirim -> GRN Tambah Stok HUB)', async () => {
    const db = getDb()!;
    await db
      .insert(inventoryBalances)
      .values({
        id: crypto.randomUUID(),
        productId: mainProdId,
        variantId: null,
        warehouseId: centralWarehouseId,
        quantityAvailable: 100,
        quantityReserved: 0,
      })
      .onConflictDoNothing();

    const poCreate = await apiJson('/api/hub/procurement', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        sourceType: 'hq',
        sourceWarehouseId: centralWarehouseId,
        paymentMethod: 'bank_transfer',
        paymentTerms: 'prepaid',
        items: [{ productId: mainProdId, quantity: 20 }],
        notes: 'Pengadaan PO Prompt 04',
      },
    });
    assert.equal(poCreate.status, 201, JSON.stringify(poCreate.data));
    assert.equal(poCreate.data.totalAmount, 20 * 80000);
    const poId = poCreate.data.id;

    for (const action of ['approve', 'request_payment']) {
      const r = await apiJson(`/api/enterprise/hub-procurement/${poId}/review`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: { action, notes: action },
      });
      assert.equal(r.status, 200);
    }

    await apiJson(`/api/hub/procurement/${poId}/payment-reference`, {
      method: 'PATCH',
      cookie: hubCookie,
      body: { paymentReference: 'TRF-P4-001', notes: 'Lunas PO' },
    });

    const poList = await apiJson('/api/enterprise/hub-procurement', { cookie: superAdminCookie });
    const poRow = poList.data.items.find((p: any) => p.id === poId);
    const poItem = poRow.items.find((i: any) => i.productId === mainProdId);

    for (const action of ['verify_payment', 'start_processing', 'ready_to_ship', 'dispatch']) {
      const r = await apiJson(`/api/enterprise/hub-procurement/${poId}/review`, {
        method: 'POST',
        cookie: superAdminCookie,
        body: {
          action,
          ...(action === 'dispatch'
            ? {
                courierName: 'Armada AINK',
                trackingNumber: 'RESI-P4-001',
                dispatchQuantities: { [poItem.id]: 20 },
              }
            : {}),
        },
      });
      assert.equal(r.status, 200, JSON.stringify(r.data));
    }

    const grn = await apiJson('/api/hub/goods-receipts', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        procurementOrderId: poId,
        notes: 'Penerimaan penuh kondisi baik',
        items: [{ procurementItemId: poItem.id, productId: mainProdId, quantityReceivedGood: 20, quantityDamaged: 0 }],
      },
    });
    assert.equal(grn.status, 201, JSON.stringify(grn.data));

    const [hubBal] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, hubWarehouseId), eq(inventoryBalances.productId, mainProdId)))
      .limit(1);
    assert.ok(hubBal);
    assert.equal(hubBal.quantityAvailable, 20);
  });

  test('Skenario 12, 13 & 15: Checkout + POS + Affiliate 5% (Net) + Promo Split + Cegah Stok Negatif + Immutabilitas Komisi', async () => {
    // 1. Place website order with Affiliate + BERSAMA20 (2 qty @ 100k = 200k, discount 40k, net = 160k -> commission 5% = 8,000)
    const addr = await apiJson('/api/portal/addresses', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        label: 'Rumah',
        recipientName: 'Pelanggan P4',
        phoneWhatsapp: '+6281110008004',
        streetLine: 'Jl. Tebet Raya 99',
        district: 'Tebet',
        city: 'Jakarta Selatan',
        province: 'DKI Jakarta',
        postalCode: '12810',
      },
    });
    assert.equal(addr.status, 201);

    const ord = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        items: [{ productId: mainProdId, quantity: 2 }],
        fulfillmentPartnerId: hubPartnerId,
        deliveryMode: 'pickup',
        paymentMethod: 'cod',
        promoCode: sharedPromoCode,
        affiliateCode,
        idempotencyKey: 'p4-aff-shared-ord-1',
      },
    });
    assert.equal(ord.status, 201, JSON.stringify(ord.data));
    placedAffOrderId = ord.data.order.id;
    assert.equal(ord.data.order.subtotalAmount, 200000);
    assert.equal(ord.data.order.discountAmount, 40000);
    assert.equal(ord.data.order.totalAmount, 160000);

    // Hub verifies order payment -> generates Affiliate 5% commission paid by PT AINK
    const verPay = await apiJson(`/api/hub/orders/${placedAffOrderId}/verify-payment`, {
      method: 'POST',
      cookie: hubCookie,
      body: { decision: 'verify' },
    });
    assert.equal(verPay.status, 200);

    const db = getDb()!;
    const [comm] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, placedAffOrderId))
      .limit(1);
    assert.ok(comm);
    assert.equal(comm.eligibleBaseAmount, 160000);
    assert.equal(comm.commissionAmount, 8000);
    pastCommissionAmount = comm.commissionAmount;

    // Verify HUB POS ignores client tampered price & applies central price
    const posOk = await apiJson('/api/hub/pos/transactions', {
      method: 'POST',
      cookie: hubCookie,
      body: {
        buyerType: 'guest_customer',
        buyerName: 'Tamu Kasir P4',
        fulfillmentKind: 'direct_sale',
        paymentMethod: 'cash',
        cashAmountReceived: 100000,
        items: [{ productId: mainProdId, quantity: 1, unitPriceAmount: 1000 }], // Attempt client price tamper -> must use 100k!
      },
    });
    assert.equal(posOk.status, 201, JSON.stringify(posOk.data));
    assert.equal(posOk.data.transaction.totalAmount, 100000);

    // Verify insufficient stock blocked cleanly (Hub now has 20 - 2 - 1 = 17 units; request 99)
    const oversell = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        items: [{ productId: mainProdId, quantity: 99 }],
        fulfillmentPartnerId: hubPartnerId,
        deliveryMode: 'pickup',
        paymentMethod: 'cod',
        idempotencyKey: 'p4-oversell-1',
      },
    });
    assert.ok(oversell.status === 400 || oversell.status === 409, `Expected 400/409, got ${oversell.status}`);

    // Scenario 13: Raising HPP so product becomes ineligible auto-flags product, while past commission remains Rp8.000
    const highHpp = await apiJson('/api/admin/pricing/hpp', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        productId: mainProdId,
        sourceType: 'SELF_PRODUCED',
        rawMaterialMainCost: 8500000, // 85k/unit > 80k Hub price
        batchOutputUnits: 100,
        sellableUnits: 100,
        applyImmediately: true,
        changeReason: 'Lonjakan biaya bahan ekstrem untuk uji re-evaluasi kelayakan',
      },
    });
    assert.equal(highHpp.status, 201);

    const [prodAfterHpp] = await db.select().from(products).where(eq(products.id, mainProdId)).limit(1);
    assert.equal(prodAfterHpp.affiliateEligible, false);

    const [commAfter] = await db
      .select()
      .from(commissionRecords)
      .where(eq(commissionRecords.sourceOrderId, placedAffOrderId))
      .limit(1);
    assert.equal(commAfter.commissionAmount, pastCommissionAmount);
  });

  test('Skenario 16 & 17: Pencatatan Barang Rusak/Kedaluwarsa & Alur Stok Opname (Submit -> Reject & Approve)', async () => {
    // Damaged + expired adjustments at Central Warehouse on mainProdId (currently has 80 available after dispatch 20 from 100)
    const dmg = await apiJson('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: invManagerCookie,
      body: {
        productId: mainProdId,
        warehouseId: centralWarehouseId,
        movementType: 'damage_expiry',
        conditionType: 'damaged',
        quantity: 3,
        reason: 'Botol pecah saat penataan rak',
      },
    });
    assert.equal(dmg.status, 200, JSON.stringify(dmg.data));

    const exp = await apiJson('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: invManagerCookie,
      body: {
        productId: mainProdId,
        warehouseId: centralWarehouseId,
        movementType: 'damage_expiry',
        conditionType: 'expired',
        quantity: 2,
        reason: 'Batch sampel mendekati tanggal kedaluwarsa',
      },
    });
    assert.equal(exp.status, 200, JSON.stringify(exp.data));

    const db = getDb()!;
    const [balAfterDmg] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, centralWarehouseId), eq(inventoryBalances.productId, mainProdId)))
      .limit(1);
    assert.equal(balAfterDmg.quantityDamaged, 3);
    assert.equal(balAfterDmg.quantityExpired, 2);

    // Stok Opname #1: draft -> submit -> reject (balances untouched)
    const opnRej = await apiJson('/api/operations/stock-opnames', {
      method: 'POST',
      cookie: invManagerCookie,
      body: {
        warehouseId: centralWarehouseId,
        notes: 'Opname uji tolak',
        submitImmediately: false,
        items: [{ productId: mainProdId, physicalQty: 50, damagedQty: 0, expiredQty: 0, reason: 'Salah hitung awal' }],
      },
    });
    assert.equal(opnRej.status, 201);
    const sub1 = await apiJson(`/api/operations/stock-opnames/${opnRej.data.id}/submit`, {
      method: 'POST',
      cookie: invManagerCookie,
      body: {},
    });
    assert.equal(sub1.status, 200);
    const rej1 = await apiJson(`/api/operations/stock-opnames/${opnRej.data.id}/review`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'reject', reviewNotes: 'Hitung ulang dengan supervisor' },
    });
    assert.equal(rej1.status, 200);
    const [balUnchanged] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, centralWarehouseId), eq(inventoryBalances.productId, mainProdId)))
      .limit(1);
    assert.equal(balUnchanged.quantityAvailable, balAfterDmg.quantityAvailable);

    // Stok Opname #2: submit -> approve (adjusts warehouse balance + writes stock_opname movement)
    const targetPhysical = balAfterDmg.quantityAvailable - 4;
    const opnApp = await apiJson('/api/operations/stock-opnames', {
      method: 'POST',
      cookie: invManagerCookie,
      body: {
        warehouseId: centralWarehouseId,
        notes: 'Opname bulanan Mei',
        submitImmediately: true,
        items: [
          {
            productId: mainProdId,
            physicalQty: targetPhysical,
            damagedQty: 1,
            expiredQty: 0,
            reason: 'Selisih verifikasi fisik bulanan',
          },
        ],
      },
    });
    assert.equal(opnApp.status, 201);
    const appRes = await apiJson(`/api/operations/stock-opnames/${opnApp.data.id}/review`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { decision: 'approve', reviewNotes: 'Disetujui sesuai berita acara' },
    });
    assert.equal(appRes.status, 200, JSON.stringify(appRes.data));

    const [balUpdated] = await db
      .select()
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.warehouseId, centralWarehouseId), eq(inventoryBalances.productId, mainProdId)))
      .limit(1);
    assert.equal(balUpdated.quantityAvailable, targetPhysical);

    const [opnRow] = await db.select().from(stockOpnames).where(eq(stockOpnames.id, opnApp.data.id)).limit(1);
    assert.equal(opnRow.status, 'approved');

    const opMoves = await db
      .select()
      .from(inventoryMovements)
      .where(and(eq(inventoryMovements.productId, mainProdId), eq(inventoryMovements.referenceType, 'stock_opname')));
    assert.ok(opMoves.length >= 1);
  });

  test('Skenario 18, 19 & 20: Audit Trail Immutabel, Guard Arsip/Hapus Produk, RBAC & Privasi Publik', async () => {
    const db = getDb()!;
    const pLogs = await db.select().from(pricingChangeLogs);
    const aLogs = await db.select().from(activityLogs);
    assert.ok(pLogs.length >= 3);
    assert.ok(aLogs.length >= 5);

    // Scenario 19: Deleting product with orders/stock/HPP must fail with 409; archive keeps history safe
    const delGuard = await apiJson(`/api/admin/pricing/products/${mainProdId}`, {
      method: 'DELETE',
      cookie: superAdminCookie,
    });
    assert.equal(delGuard.status, 409);

    const archRes = await apiJson(`/api/admin/pricing/products/${archiveProdId}/archive`, {
      method: 'POST',
      cookie: superAdminCookie,
      body: { reason: 'Diarsipkan untuk uji Prompt 04' },
    });
    assert.equal(archRes.status, 200);
    const [archRow] = await db.select().from(products).where(eq(products.id, archiveProdId)).limit(1);
    assert.equal(archRow.status, 'archived');

    // Scenario 20: RBAC + Public Privacy Check
    const hubTryCreateBrand = await apiJson('/api/admin/pricing/brands', {
      method: 'POST',
      cookie: hubCookie,
      body: { name: 'Illegal Brand Hub', isOwnBrand: false },
    });
    assert.equal(hubTryCreateBrand.status, 403);

    const affTryPricing = await apiJson('/api/admin/pricing/workspace', { cookie: affiliateCookie });
    assert.equal(affTryPricing.status, 403);

    for (const ep of ['/api/products', '/api/products/dgoinks-jahe-merah-250']) {
      const pubRes = await apiJson(ep);
      assert.equal(pubRes.status, 200);
      assert.equal(pubRes.rawText.includes('verifiedHppAmount'), false, `${ep} leaked verifiedHppAmount`);
      assert.equal(pubRes.rawText.includes('activeHppProfile'), false, `${ep} leaked activeHppProfile`);
      assert.equal(pubRes.rawText.includes('"hubPrice"'), false, `${ep} leaked hubPrice`);
    }
    const hubCatPrivacy = await apiJson('/api/hub/catalog', { cookie: hubCookie });
    assert.equal(hubCatPrivacy.status, 200);
    assert.equal(hubCatPrivacy.rawText.includes('verifiedHppAmount'), false);
    assert.equal(hubCatPrivacy.rawText.includes('activeHppProfile'), false);
  });
});
