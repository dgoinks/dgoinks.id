import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { bootstrapTursoDatabase } from '../db/bootstrap';
import { resetDbClientCache } from '../db/client';
import { SESSION_COOKIE_NAME } from './auth';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-prompt4-int-${process.pid}-${Date.now()}.db`);

// Minimal valid 1x1 PNG binary
const TINY_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

let server: http.Server;
let baseUrl = '';
let originalDbUrl: string | undefined;
let originalDbToken: string | undefined;
const createdUploadFiles: string[] = [];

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
    cookie?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; res: Response; data: any; cookie: string }> {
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
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return {
    status: res.status,
    res,
    data,
    cookie: extractCookieHeader(res),
  };
}

describe('DGOINKS Prompt 4 Enterprise Operations Integration Tests', () => {
  before(async () => {
    originalDbUrl = process.env.TURSO_DATABASE_URL;
    originalDbToken = process.env.TURSO_AUTH_TOKEN;

    process.env.TURSO_DATABASE_URL = `file:${TEMP_DB_PATH}`;
    delete process.env.TURSO_AUTH_TOKEN;

    resetDbClientCache();
    const bootstrap = await bootstrapTursoDatabase();
    assert.equal(bootstrap.connected, true);
    assert.equal(bootstrap.synced, true);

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

    for (const relPath of createdUploadFiles) {
      const abs = path.resolve(process.cwd(), 'public', relPath.replace(/^\//, ''));
      try {
        if (fs.existsSync(abs)) fs.unlinkSync(abs);
      } catch {
        // Ignore cleanup failure
      }
    }

    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // Ignore cleanup failure
    }
  });

  let superAdminCookie = '';
  let inventoryManagerCookie = '';
  let warehouseManagerCookie = '';
  let warehouseManagerId = '';
  let procurementOfficerCookie = '';
  let orderManagerCookie = '';
  let memberCookie = '';
  let distributorCookie = '';
  let pendingResellerCookie = '';

  let categoryId = '';
  let productId = '';
  let variant250Id = '';
  let variant500Id = '';
  let supplierId = '';
  let branchWarehouseId = '';
  let poId = '';
  let poItemId = '';
  let guestOrderId = '';
  let memberOrderId = '';

  test('1. RBAC setup and role boundary enforcement across staff, member, and partner roles', async () => {
    authRateLimiters.register.reset();
    authRateLimiters.login.reset();

    // Unauthenticated call -> 401
    const unauthDash = await apiJson('/api/operations/dashboard');
    assert.equal(unauthDash.status, 401);

    // Bootstrap Super Admin
    const adminRes = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin AINK',
        email: 'super@aink.co.id',
        phoneWhatsapp: '+628110000010',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201);
    superAdminCookie = adminRes.cookie;

    const createAccount = async (name: string, email: string, phone: string) => {
      authRateLimiters.register.reset();
      const r = await apiJson('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: name,
          email,
          phoneWhatsapp: phone,
          password: 'ValidPassword123!',
          confirmPassword: 'ValidPassword123!',
          acceptTerms: true,
        },
      });
      assert.equal(r.status, 201);
      return { id: r.data.user.id as string, cookie: r.cookie };
    };

    const m = await createAccount('Member One', 'member@example.com', '+628120000111');
    memberCookie = m.cookie;

    // Member cannot access operations endpoints -> 403
    const memberOps = await apiJson('/api/operations/products', { cookie: memberCookie });
    assert.equal(memberOps.status, 403);

    const invMgr = await createAccount('Inventory Mgr', 'invmgr@aink.co.id', '+628120000112');
    inventoryManagerCookie = invMgr.cookie;
    const whMgr = await createAccount('Warehouse Mgr', 'whmgr@aink.co.id', '+628120000113');
    warehouseManagerCookie = whMgr.cookie;
    warehouseManagerId = whMgr.id;
    const procOff = await createAccount('Procurement Officer', 'proc@aink.co.id', '+628120000114');
    procurementOfficerCookie = procOff.cookie;
    const ordMgr = await createAccount('Order Mgr', 'orders@aink.co.id', '+628120000115');
    orderManagerCookie = ordMgr.cookie;

    const assignRole = async (userId: string, roleCode: string) => {
      const r = await apiJson(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        cookie: superAdminCookie,
        body: { roleCode },
      });
      assert.equal(r.status, 200);
    };

    await assignRole(invMgr.id, 'inventory_manager');
    await assignRole(whMgr.id, 'warehouse_manager');
    await assignRole(procOff.id, 'procurement_officer');
    await assignRole(ordMgr.id, 'order_manager');

    // Verify retired Distributor tier is rejected for new registrations, while active Reseller tier succeeds
    const dist = await createAccount('PT Mitra Natural', 'dist@example.com', '+628120000116');
    distributorCookie = dist.cookie;
    const retiredDistApp = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: distributorCookie,
      body: {
        applicantName: 'PT Mitra Natural',
        companyOrStoreName: 'Mitra Jawa Barat',
        email: 'dist@example.com',
        phoneWhatsapp: '+628120000116',
        partnershipTier: 'distributor',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        businessSummary: 'Official regional partner for DGOINKS products across West Java.',
        acceptTerms: true,
        businessDetails: {
          warehouseCoverage: '400 m2 dedicated storage in Bandung with 3 box delivery vans',
          serviceProvinces: 'West Java & Banten corridor',
        },
      },
    });
    assert.equal(retiredDistApp.status, 400, JSON.stringify(retiredDistApp.data));

    const partnerApp = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: distributorCookie,
      body: {
        applicantName: 'PT Mitra Natural',
        companyOrStoreName: 'Mitra Jawa Barat',
        email: 'dist@example.com',
        phoneWhatsapp: '+628120000116',
        partnershipTier: 'reseller',
        cityProvince: 'Bandung, Jawa Barat',
        district: 'Coblong',
        businessSummary: 'Official reseller partner for DGOINKS products across West Java.',
        acceptTerms: true,
        businessDetails: {
          salesChannel: 'Retail & regional community network',
          storageReadiness: 'Clean indoor storage cabinet ready for product inventory',
        },
      },
    });
    assert.equal(partnerApp.status, 201, JSON.stringify(partnerApp.data));
    const approvePartner = await apiJson(`/api/admin/applications/${partnerApp.data.id}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { reviewStatus: 'approved', reviewNotes: 'Approved reseller partner tier' },
    });
    assert.equal(approvePartner.status, 200, JSON.stringify(approvePartner.data));

    const pendRes = await createAccount('Pending Reseller', 'pendingres@example.com', '+628120000117');
    pendingResellerCookie = pendRes.cookie;
    const pendApp = await apiJson('/api/partners/applications', {
      method: 'POST',
      cookie: pendingResellerCookie,
      body: {
        applicantName: 'Pending Reseller',
        companyOrStoreName: 'Toko Herbal Pending',
        email: 'pendingres@example.com',
        phoneWhatsapp: '+628120000117',
        partnershipTier: 'reseller',
        cityProvince: 'Semarang, Jawa Tengah',
        district: 'Tembalang',
        businessSummary: 'Applying for reseller tier to sell DGOINKS natural honey.',
        acceptTerms: true,
        businessDetails: {
          salesChannel: 'Retail storefront & WhatsApp community',
          storageReadiness: 'Clean dry indoor cabinet storage',
        },
      },
    });
    assert.equal(pendApp.status, 201, JSON.stringify(pendApp.data));

    // Verify procurement_officer cannot adjust inventory manually -> 403
    const forbiddenAdj = await apiJson('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: procurementOfficerCookie,
      body: {
        productId: 'any',
        warehouseId: 'wh-main-central',
        movementType: 'adjustment_increase',
        quantity: 5,
        reason: 'Should not be permitted',
      },
    });
    assert.equal(forbiddenAdj.status, 403);
  });

  test('2. Categories, Products, Unique SKU, Variants, Real Image Upload & 6-Tier Pricing', async () => {
    // Create & Edit Category
    const catRes = await apiJson('/api/admin/categories', {
      method: 'POST',
      cookie: superAdminCookie,
      body: { name: 'Raw Botanicals', slug: 'raw-botanicals', description: 'Pure extracts' },
    });
    assert.equal(catRes.status, 201);
    categoryId = catRes.data.id;

    const catEdit = await apiJson(`/api/admin/categories/${categoryId}`, {
      method: 'PATCH',
      cookie: inventoryManagerCookie,
      body: { name: 'Natural Honey & Botanicals', status: 'active' },
    });
    assert.equal(catEdit.status, 200);

    // Create Product
    const prodRes = await apiJson('/api/operations/products', {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: {
        categoryId,
        name: 'DGOINKS Wild Forest Honey',
        sku: 'DGO-HNY-BASE',
        unitLabel: 'Bottle',
        priceAmount: 140000,
        status: 'active',
        isFeatured: true,
        shortDescription: 'Pure forest honey harvested sustainably.',
        naturalIngredients: '100% Wild Multiflora Honey',
      },
    });
    assert.equal(prodRes.status, 201);
    productId = prodRes.data.id;

    // Duplicate SKU -> 409
    const dupProd = await apiJson('/api/operations/products', {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: {
        categoryId,
        name: 'Another Honey',
        sku: 'dgo-hny-base',
        status: 'draft',
      },
    });
    assert.equal(dupProd.status, 409);

    // Add 2 Variants & verify duplicate variant SKU rejected
    const v1 = await apiJson(`/api/operations/products/${productId}/variants`, {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: {
        variantName: '250g Glass Jar',
        sku: 'DGO-HNY-250',
        weightVolumeLabel: '250g',
        status: 'active',
      },
    });
    assert.equal(v1.status, 201);
    variant250Id = v1.data.id;

    const v2 = await apiJson(`/api/operations/products/${productId}/variants`, {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: {
        variantName: '500g Glass Jar',
        sku: 'DGO-HNY-500',
        weightVolumeLabel: '500g',
        status: 'active',
      },
    });
    assert.equal(v2.status, 201);
    variant500Id = v2.data.id;

    const dupVar = await apiJson(`/api/operations/products/${productId}/variants`, {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: { variantName: 'Duplicate', sku: 'DGO-HNY-250' },
    });
    assert.equal(dupVar.status, 409);

    // Reject non-image base64 upload
    const badImg = await apiJson('/api/operations/uploads/product-image', {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: { dataUrl: 'data:text/plain;base64,aGVsbG8gd29ybGQh' },
    });
    assert.equal(badImg.status, 400);

    // Real PNG Upload -> file exists on disk -> linked as primary image
    const goodImg = await apiJson('/api/operations/uploads/product-image', {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: { dataUrl: TINY_PNG_BASE64 },
    });
    assert.equal(goodImg.status, 201);
    assert.ok(String(goodImg.data.imageUrl).startsWith('/uploads/products/'));
    createdUploadFiles.push(goodImg.data.imageUrl);

    const diskPath = path.resolve(
      process.cwd(),
      'public',
      String(goodImg.data.imageUrl).replace(/^\//, '')
    );
    assert.equal(fs.existsSync(diskPath), true);

    const linkImg = await apiJson(`/api/operations/products/${productId}/images`, {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: { imageUrl: goodImg.data.imageUrl, isPrimary: true, altText: 'Forest Honey' },
    });
    assert.equal(linkImg.status, 201);

    // Explicit Tier Pricing: inventory_manager CANNOT set pricing -> 403; superAdmin CAN
    const deniedPrice = await apiJson(`/api/operations/products/${productId}/prices`, {
      method: 'PUT',
      cookie: inventoryManagerCookie,
      body: { priceType: 'retail', variantId: variant250Id, amount: 125000 },
    });
    assert.equal(deniedPrice.status, 403);

    const setPrice = async (variantId: string | null, priceType: string, amount: number) => {
      const r = await apiJson(`/api/operations/products/${productId}/prices`, {
        method: 'PUT',
        cookie: superAdminCookie,
        body: { variantId, priceType, amount, minQty: 1 },
      });
      assert.equal(r.status, 200);
    };

    await setPrice(variant250Id, 'retail', 120000);
    await setPrice(variant250Id, 'member', 110000);
    await setPrice(variant250Id, 'reseller', 85000);
    await setPrice(null, 'retail', 140000);
    await setPrice(null, 'member', 130000);
    await setPrice(null, 'reseller', 95000);

    // Public catalog hides reseller/hub tiers from guests & unapproved partners; shows to approved reseller
    const guestCat = await apiJson('/api/products');
    assert.equal(guestCat.status, 200);
    const gProd = guestCat.data.items.find((p: any) => p.id === productId);
    assert.equal(gProd.priceAmount, 140000);
    assert.equal(
      gProd.tierPrices.some((tp: any) => tp.priceType === 'reseller'),
      false
    );

    const unapprovedCat = await apiJson('/api/products', { cookie: pendingResellerCookie });
    const pProd = unapprovedCat.data.items.find((p: any) => p.id === productId);
    assert.equal(pProd.priceAmount, 130000);
    assert.equal(
      pProd.tierPrices.some((tp: any) => tp.priceType === 'reseller'),
      false
    );

    const distCat = await apiJson('/api/products', { cookie: distributorCookie });
    const dProd = distCat.data.items.find((p: any) => p.id === productId);
    assert.equal(dProd.priceAmount, 95000);
    assert.equal(
      dProd.tierPrices.some((tp: any) => tp.priceType === 'reseller'),
      true
    );
  });

  test('3. Suppliers, Warehouses, Purchase Orders & Partial/Full Goods Receipts', async () => {
    // Supplier CRUD
    const supRes = await apiJson('/api/operations/suppliers', {
      method: 'POST',
      cookie: procurementOfficerCookie,
      body: {
        code: 'SUP-FOREST-01',
        name: 'Koperasi Lebah Nusantara',
        contactPerson: 'Hendra Wijaya',
        phone: '+628131112223',
        email: 'hendra@lebah.id',
        cityProvince: 'Bogor, Jawa Barat',
      },
    });
    assert.equal(supRes.status, 201);
    supplierId = supRes.data.id;

    // Create Branch Warehouse & Assign Warehouse Manager
    const whRes = await apiJson('/api/operations/warehouses', {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: {
        code: 'WH-BDG-01',
        name: 'Bandung Regional Warehouse',
        warehouseType: 'distributor',
        address: 'Jl. Soekarno Hatta No. 120',
        cityProvince: 'Bandung, Jawa Barat',
      },
    });
    assert.equal(whRes.status, 201);
    branchWarehouseId = whRes.data.id;

    const assignWhUser = await apiJson(`/api/operations/warehouses/${branchWarehouseId}/users`, {
      method: 'POST',
      cookie: inventoryManagerCookie,
      body: { userId: warehouseManagerId, roleLabel: 'Branch Lead' },
    });
    assert.equal(assignWhUser.status, 200);

    // Create Purchase Order -> approve -> order -> verify incoming qty -> partial + full GRN
    const poRes = await apiJson('/api/operations/purchase-orders', {
      method: 'POST',
      cookie: procurementOfficerCookie,
      body: {
        supplierId,
        targetWarehouseId: 'wh-main-central',
        items: [{ productId, variantId: variant250Id, quantityOrdered: 20, unitCostAmount: 70000 }],
      },
    });
    assert.equal(poRes.status, 201);
    poId = poRes.data.id;

    const listPo = await apiJson('/api/operations/purchase-orders', { cookie: procurementOfficerCookie });
    poItemId = listPo.data.items.find((p: any) => p.id === poId).items[0].id;

    await apiJson(`/api/operations/purchase-orders/${poId}/status`, {
      method: 'PATCH',
      cookie: procurementOfficerCookie,
      body: { status: 'approved' },
    });
    const orderPo = await apiJson(`/api/operations/purchase-orders/${poId}/status`, {
      method: 'PATCH',
      cookie: procurementOfficerCookie,
      body: { status: 'ordered' },
    });
    assert.equal(orderPo.status, 200);

    const balBeforeGrn = await apiJson('/api/operations/inventory/balances?warehouseId=wh-main-central', {
      cookie: warehouseManagerCookie,
    });
    const rowBefore = balBeforeGrn.data.items.find(
      (b: any) => b.productId === productId && b.variantId === variant250Id
    );
    assert.equal(rowBefore.quantityIncoming, 20);
    assert.equal(rowBefore.quantityAvailable, 0);

    // Order Manager CANNOT post GRN -> 403
    const deniedGrn = await apiJson(`/api/operations/purchase-orders/${poId}/receipts`, {
      method: 'POST',
      cookie: orderManagerCookie,
      body: { items: [{ poItemId, quantityReceived: 5 }] },
    });
    assert.equal(deniedGrn.status, 403);

    // Partial GRN: 8 units received by warehouse_manager
    const grn1 = await apiJson(`/api/operations/purchase-orders/${poId}/receipts`, {
      method: 'POST',
      cookie: warehouseManagerCookie,
      body: { items: [{ poItemId, quantityReceived: 8 }], notes: 'Batch 1 received intact' },
    });
    assert.equal(grn1.status, 201);

    const afterGrn1Pos = await apiJson('/api/operations/purchase-orders', { cookie: warehouseManagerCookie });
    assert.equal(afterGrn1Pos.data.items.find((p: any) => p.id === poId).status, 'partially_received');

    // Full GRN: remaining 12 units -> PO becomes received, incoming=0, available=20
    const grn2 = await apiJson(`/api/operations/purchase-orders/${poId}/receipts`, {
      method: 'POST',
      cookie: warehouseManagerCookie,
      body: { items: [{ poItemId, quantityReceived: 12 }], notes: 'Remaining 12 units received' },
    });
    assert.equal(grn2.status, 201);

    const afterGrn2Pos = await apiJson('/api/operations/purchase-orders', { cookie: warehouseManagerCookie });
    assert.equal(afterGrn2Pos.data.items.find((p: any) => p.id === poId).status, 'received');

    const balAfterGrn = await apiJson('/api/operations/inventory/balances?warehouseId=wh-main-central', {
      cookie: warehouseManagerCookie,
    });
    const rowAfter = balAfterGrn.data.items.find(
      (b: any) => b.productId === productId && b.variantId === variant250Id
    );
    assert.equal(rowAfter.quantityIncoming, 0);
    assert.equal(rowAfter.quantityAvailable, 20);
  });

  test('4. Negative stock prohibition, Idempotent Ledger Adjustments & Inter-Warehouse Stock Transfers', async () => {
    // Reject negative stock deduction
    const overDeduct = await apiJson('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: warehouseManagerCookie,
      body: {
        productId,
        variantId: variant250Id,
        warehouseId: 'wh-main-central',
        movementType: 'damage_expiry',
        quantity: 25,
        reason: 'Attempted over-deduction test',
      },
    });
    assert.equal(overDeduct.status, 409);

    // Idempotent positive adjustment (+5 -> 25 total)
    const idemKey = `adj-${crypto.randomUUID()}`;
    const adj1 = await apiJson('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: warehouseManagerCookie,
      body: {
        productId,
        variantId: variant250Id,
        warehouseId: 'wh-main-central',
        movementType: 'adjustment_increase',
        quantity: 5,
        reason: 'Cycle count surplus',
        idempotencyKey: idemKey,
      },
    });
    assert.equal(adj1.status, 200);
    assert.equal(adj1.data.afterAvailable, 25);

    const adjReplay = await apiJson('/api/operations/inventory/adjustments', {
      method: 'POST',
      cookie: warehouseManagerCookie,
      body: {
        productId,
        variantId: variant250Id,
        warehouseId: 'wh-main-central',
        movementType: 'adjustment_increase',
        quantity: 5,
        reason: 'Cycle count surplus',
        idempotencyKey: idemKey,
      },
    });
    assert.equal(adjReplay.status, 200);
    assert.equal(adjReplay.data.idempotentReplay, true);

    // Multi-step Stock Transfer: wh-main-central -> branchWarehouseId (5 units)
    const trReq = await apiJson('/api/operations/stock-transfers', {
      method: 'POST',
      cookie: warehouseManagerCookie,
      body: {
        sourceWarehouseId: 'wh-main-central',
        targetWarehouseId: branchWarehouseId,
        items: [{ productId, variantId: variant250Id, quantity: 5 }],
        notes: 'Initial Bandung restock',
      },
    });
    assert.equal(trReq.status, 201);
    const transferId = trReq.data.id;

    for (const nextStatus of ['approved', 'dispatched', 'completed']) {
      const trStep = await apiJson(`/api/operations/stock-transfers/${transferId}/transition`, {
        method: 'PATCH',
        cookie: inventoryManagerCookie,
        body: { status: nextStatus, trackingReference: nextStatus === 'dispatched' ? 'TRF-DRV-01' : undefined },
      });
      assert.equal(trStep.status, 200);
    }

    const bals = await apiJson('/api/operations/inventory/balances', { cookie: inventoryManagerCookie });
    const mainRow = bals.data.items.find(
      (b: any) => b.warehouseId === 'wh-main-central' && b.variantId === variant250Id
    );
    const branchRow = bals.data.items.find(
      (b: any) => b.warehouseId === branchWarehouseId && b.variantId === variant250Id
    );
    assert.equal(mainRow.quantityAvailable, 20);
    assert.equal(branchRow.quantityAvailable, 5);
  });

  test('5. Guest Order, Idempotency Replay, Oversell Guard, Cancellation Restock, Fulfillment & Return Inspection', async () => {
    const guestIdem = `guest-${crypto.randomUUID()}`;
    const guestOrderRes = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        items: [{ productId, variantId: variant250Id, quantity: 3 }],
        deliveryMode: 'delivery',
        guestShipping: {
          recipientName: 'Siti Aminah Guest',
          phoneWhatsapp: '+628137778889',
          email: 'siti.guest@example.com',
          streetLine: 'Jl. Melati No. 45',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
        },
        paymentMethod: 'bank_transfer',
        idempotencyKey: guestIdem,
      },
    });
    assert.equal(guestOrderRes.status, 201, JSON.stringify(guestOrderRes.data));
    assert.equal(guestOrderRes.data.order.priceTierSnapshot, 'retail');
    assert.equal(guestOrderRes.data.order.totalAmount, 360000); // 3 * 120,000 variant retail price
    guestOrderId = guestOrderRes.data.order.id;

    // Idempotency replay does not create second order or deduct extra stock
    const guestReplay = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        items: [{ productId, variantId: variant250Id, quantity: 3 }],
        deliveryMode: 'delivery',
        guestShipping: {
          recipientName: 'Siti Aminah Guest',
          phoneWhatsapp: '+628137778889',
          streetLine: 'Jl. Melati No. 45',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
        },
        paymentMethod: 'bank_transfer',
        idempotencyKey: guestIdem,
      },
    });
    assert.equal(guestReplay.status, 200);
    assert.equal(guestReplay.data.idempotentReplay, true);

    // Oversell variant 500g (0 stock) or over available variant 250g (17 remaining) rejected
    const oversellRes = await apiJson('/api/orders', {
      method: 'POST',
      body: {
        items: [{ productId, variantId: variant250Id, quantity: 18 }],
        deliveryMode: 'pickup',
        guestShipping: { recipientName: 'Buyer Two', phoneWhatsapp: '+628138889990' },
        paymentMethod: 'cod',
      },
    });
    assert.equal(oversellRes.status, 409);

    // Cancel guest order -> reserved 3 returned to available (17 -> 20)
    const cancelGuest = await apiJson(`/api/operations/orders/${guestOrderId}/status`, {
      method: 'PATCH',
      cookie: orderManagerCookie,
      body: { orderStatus: 'cancelled', reason: 'Guest changed mind' },
    });
    assert.equal(cancelGuest.status, 200);

    // Member places order (2 units of 250g variant -> 2 * 110,000 member price = 220,000)
    const memberOrdRes = await apiJson('/api/orders', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        items: [{ productId, variantId: variant250Id, quantity: 2 }],
        deliveryMode: 'pickup',
        paymentMethod: 'cod',
      },
    });
    assert.equal(memberOrdRes.status, 201);
    assert.equal(memberOrdRes.data.order.priceTierSnapshot, 'member');
    assert.equal(memberOrdRes.data.order.totalAmount, 220000);
    memberOrderId = memberOrdRes.data.order.id;

    // Fulfill & Ship Member Order via Warehouse Manager
    const fulRes = await apiJson(`/api/operations/orders/${memberOrderId}/fulfillments`, {
      method: 'POST',
      cookie: warehouseManagerCookie,
      body: { warehouseId: 'wh-main-central', courierName: 'DGOINKS Express', status: 'picking' },
    });
    assert.equal(fulRes.status, 201);
    const fulId = fulRes.data.id;

    const packRes = await apiJson(`/api/operations/fulfillments/${fulId}`, {
      method: 'PATCH',
      cookie: warehouseManagerCookie,
      body: { status: 'packing' },
    });
    assert.equal(packRes.status, 200);

    const shipRes = await apiJson(`/api/operations/fulfillments/${fulId}`, {
      method: 'PATCH',
      cookie: warehouseManagerCookie,
      body: { status: 'shipped', trackingNumber: 'RESI-DGO-991' },
    });
    assert.equal(shipRes.status, 200);

    // Member submits Return Request
    const retReq = await apiJson(`/api/orders/${memberOrderId}/returns`, {
      method: 'POST',
      cookie: memberCookie,
      body: { reason: 'Packaging dented during courier transit' },
    });
    assert.equal(retReq.status, 201);
    const returnId = retReq.data.id;

    // Cannot jump straight to approved_restock without warehouse inspection
    const skipInspect = await apiJson(`/api/operations/returns/${returnId}/inspect`, {
      method: 'PATCH',
      cookie: warehouseManagerCookie,
      body: { status: 'approved_restock' },
    });
    assert.equal(skipInspect.status, 400);

    // Start inspection -> approve restock -> restores 2 units (18 -> 20 available at main warehouse)
    const startInsp = await apiJson(`/api/operations/returns/${returnId}/inspect`, {
      method: 'PATCH',
      cookie: warehouseManagerCookie,
      body: { status: 'under_inspection', inspectionNotes: 'Bottle seal verified intact' },
    });
    assert.equal(startInsp.status, 200);

    const approveRestock = await apiJson(`/api/operations/returns/${returnId}/inspect`, {
      method: 'PATCH',
      cookie: warehouseManagerCookie,
      body: { status: 'approved_restock', inspectionNotes: 'Seal untouched, approved for restock' },
    });
    assert.equal(approveRestock.status, 200);

    // Check final dashboard KPIs & balances reflect actual Turso figures
    const dashRes = await apiJson('/api/operations/dashboard', { cookie: superAdminCookie });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.data.kpis.totalUnitsAvailable, 25); // 20 main + 5 branch
    assert.equal(dashRes.data.kpis.totalUnitsReserved, 0);
    assert.equal(dashRes.data.kpis.totalOrders, 2);
    assert.equal(dashRes.data.kpis.cancelledOrders, 1);
  });
});
