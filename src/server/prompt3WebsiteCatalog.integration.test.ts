import assert from 'node:assert/strict';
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
  affiliateProfiles,
  auditLogs,
  hubProfiles,
  inventoryBalances,
  partnerProfiles,
  productCategories,
  productPrices,
  products,
  users,
  warehouses,
} from '../db/schema';
import { registerApiRoutes } from './registerApiRoutes';
import { authRateLimiters } from './stage2Routes';

const TEMP_DB_PATH = path.join(os.tmpdir(), `dgoinks-prompt3-web-${Date.now()}.sqlite`);

describe('PROMPT 03 — Public Website, Catalog, Server Cart, SEO & Website CMS Integration Tests', () => {
  let server: Server;
  let baseUrl = '';
  let originalDbUrl: string | undefined;
  let originalDbToken: string | undefined;

  let superAdminCookie = '';
  let memberCookie = '';

  const catHerbalId = 'cat-p3-herbal';
  const catMaduId = 'cat-p3-madu';

  const prodRosellaId = 'prod-p3-rosella';
  const prodMaduId = 'prod-p3-madu';
  const prodDraftId = 'prod-p3-draft';

  const publicHubWhId = 'wh-p3-public-hub';

  async function apiReq(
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
    return {
      status: res.status,
      data,
      cookie: cookieHeader,
      text,
      contentType: res.headers.get('content-type') ?? '',
    };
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
    app.use(
      express.json({
        limit: '10mb',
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

    const adminRes = await apiReq('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Super Admin Website',
        email: 'admin.p3@dgoinks.id',
        phoneWhatsapp: '+6281100003331',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(adminRes.status, 201, JSON.stringify(adminRes.data));
    superAdminCookie = adminRes.cookie;

    const memRes = await apiReq('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Member Pembeli',
        email: 'member.p3@dgoinks.id',
        phoneWhatsapp: '+6281100003332',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      },
    });
    assert.equal(memRes.status, 201, JSON.stringify(memRes.data));
    memberCookie = memRes.cookie;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    resetDbClientCache();
    if (originalDbUrl !== undefined) {
      process.env.TURSO_DATABASE_URL = originalDbUrl;
    } else {
      delete process.env.TURSO_DATABASE_URL;
    }
    if (originalDbToken !== undefined) {
      process.env.TURSO_AUTH_TOKEN = originalDbToken;
    } else {
      delete process.env.TURSO_AUTH_TOKEN;
    }
    try {
      if (fs.existsSync(TEMP_DB_PATH)) fs.unlinkSync(TEMP_DB_PATH);
    } catch {
      // ignore temp cleanup failure
    }
  });

  test('1. Empty catalog returns HTTP 200 without fabricated products and exposes valid sitemap & robots.txt', async () => {
    const [homeRes, prodsRes, sitemapRes, robotsRes] = await Promise.all([
      apiReq('/api/public/home'),
      apiReq('/api/products'),
      apiReq('/sitemap.xml'),
      apiReq('/robots.txt'),
    ]);

    assert.equal(homeRes.status, 200);
    assert.equal(homeRes.data.configured, true);
    assert.equal(homeRes.data.featuredProducts.length, 0);
    assert.equal(homeRes.data.newestProducts.length, 0);

    assert.equal(prodsRes.status, 200);
    assert.equal(prodsRes.data.items.length, 0);
    assert.equal(prodsRes.data.total, 0);

    assert.equal(sitemapRes.status, 200);
    assert.ok(sitemapRes.contentType.includes('xml'));
    assert.ok(sitemapRes.text.includes('/semua-produk'));

    assert.equal(robotsRes.status, 200);
    assert.ok(robotsRes.text.includes('Sitemap:'));
  });

  test('2. Active vs Draft catalog visibility, filtering, sorting, pagination & PDP HUB availability', async () => {
    const db = getDb()!;

    const [regHubPub, regHubPriv, regAff] = await Promise.all([
      apiReq('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Pemilik Hub Bandung',
          email: 'hub.pub@dgoinks.id',
          phoneWhatsapp: '+6289999990001',
          password: 'StrongPassword123!',
          confirmPassword: 'StrongPassword123!',
          acceptTerms: true,
        },
      }),
      apiReq('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Pemilik Hub Privat',
          email: 'hub.priv@dgoinks.id',
          phoneWhatsapp: '+6289999990002',
          password: 'StrongPassword123!',
          confirmPassword: 'StrongPassword123!',
          acceptTerms: true,
        },
      }),
      apiReq('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Affiliate Partner Test',
          email: 'aff.p3@dgoinks.id',
          phoneWhatsapp: '+6289999990003',
          password: 'StrongPassword123!',
          confirmPassword: 'StrongPassword123!',
          acceptTerms: true,
        },
      }),
    ]);
    assert.equal(regHubPub.status, 201);
    assert.equal(regHubPriv.status, 201);
    assert.equal(regAff.status, 201);

    const hubPubUserId = String(regHubPub.data.user.id);
    const hubPrivUserId = String(regHubPriv.data.user.id);
    const affUserId = String(regAff.data.user.id);
    (globalThis as any).__p3AffUserId = affUserId;

    await db
      .insert(productCategories)
      .values([
        {
          id: catHerbalId,
          slug: 'minuman-herbal',
          name: 'Minuman Herbal',
          description: 'Minuman alami tanpa pengawet',
          sortOrder: 1,
          isActive: true,
        },
        {
          id: catMaduId,
          slug: 'madu-alami',
          name: 'Madu Alami',
          description: 'Madu hutan terkurasi',
          sortOrder: 2,
          isActive: true,
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(products)
      .values([
        {
          id: prodRosellaId,
          categoryId: catHerbalId,
          slug: 'rosella-drink-250',
          sku: 'DGO-RS-250',
          name: 'Rosella Drink 250ml',
          shortDescription: 'Segar alami bunga rosella.',
          description: 'Minuman bunga rosella pilihan PT AINK JAYA SEJAHTERA.',
          naturalIngredients: 'Bunga Rosella Kering, Air Mineral, Gula Tebu',
          nutritionInfo: '80 kkal per sajian',
          halalReference: 'Halal MUI ID00001234',
          unitLabel: 'botol',
          weightVolumeLabel: '250ml',
          priceAmount: 45000,
          currency: 'IDR',
          status: 'active',
          isFeatured: true,
        },
        {
          id: prodMaduId,
          categoryId: catMaduId,
          slug: 'madu-hutan-500',
          sku: 'DGO-MD-500',
          name: 'Madu Hutan Asli 500ml',
          shortDescription: 'Madu hutan nusantara murni.',
          description: 'Dipanen higienis dengan uji kualitas.',
          unitLabel: 'botol',
          weightVolumeLabel: '500ml',
          priceAmount: 135000,
          currency: 'IDR',
          status: 'active',
          isFeatured: false,
        },
        {
          id: prodDraftId,
          categoryId: catHerbalId,
          slug: 'produk-rahasia-draft',
          sku: 'DGO-DRAFT-1',
          name: 'Produk Draft Belum Rilis',
          priceAmount: 99000,
          currency: 'IDR',
          status: 'draft',
          isFeatured: true,
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(productPrices)
      .values([
        { id: 'pp3-ros-ret', productId: prodRosellaId, priceType: 'retail', amount: 45000, currency: 'IDR', isActive: true },
        { id: 'pp3-ros-mem', productId: prodRosellaId, priceType: 'member', amount: 42000, currency: 'IDR', isActive: true },
        { id: 'pp3-mad-ret', productId: prodMaduId, priceType: 'retail', amount: 135000, currency: 'IDR', isActive: true },
      ])
      .onConflictDoNothing();

    await db
      .insert(partnerProfiles)
      .values([
        {
          id: 'part-hub-pub',
          userId: hubPubUserId,
          partnerCode: 'HUB-BDG-01',
          partnerTier: 'dgoinks_hub',
          businessName: 'DGOINKS HUB Bandung Timur',
          contactPerson: 'Rahasia Kontak Pribadi',
          phoneWhatsapp: '+6289999990001',
          cityProvince: 'Bandung, Jawa Barat',
          verificationStatus: 'approved',
          isPublicListed: true,
          publicAddress: 'Jl. Soekarno Hatta No. 88, Bandung',
          publicContact: '0811-2233-4455',
          operatingHours: '09:00 - 17:00 WIB',
        },
        {
          id: 'part-hub-priv',
          userId: hubPrivUserId,
          partnerCode: 'HUB-PRIV-02',
          partnerTier: 'dgoinks_hub',
          businessName: 'HUB Privat Tersembunyi',
          contactPerson: 'Privat',
          phoneWhatsapp: '+6289999990002',
          cityProvince: 'Surabaya, Jawa Timur',
          verificationStatus: 'approved',
          isPublicListed: false,
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(hubProfiles)
      .values({
        id: 'hp-pub-01',
        partnerProfileId: 'part-hub-pub',
        userId: hubPubUserId,
        operationalStatus: 'ACTIVE',
        streetAddress: 'Jl. Soekarno Hatta No. 88, Bandung',
        district: 'Gedebage',
        operationalPhone: '0811-2233-4455',
        pickupEnabled: true,
        deliveryEnabled: true,
      })
      .onConflictDoNothing();

    await db
      .insert(warehouses)
      .values({
        id: publicHubWhId,
        code: 'WH-HUB-BDG-01',
        name: 'Gudang Hub Bandung',
        warehouseType: 'dgoinks_hub',
        partnerProfileId: 'part-hub-pub',
        address: 'Jl. Soekarno Hatta No. 88, Bandung',
        cityProvince: 'Bandung, Jawa Barat',
        status: 'active',
      })
      .onConflictDoNothing();

    await db
      .insert(inventoryBalances)
      .values([
        {
          id: 'bal-rosella-hub',
          warehouseId: publicHubWhId,
          productId: prodRosellaId,
          variantKey: '__BASE__',
          quantityReserved: 0,
          quantityAvailable: 5,
        },
        {
          id: 'bal-madu-hub',
          warehouseId: publicHubWhId,
          productId: prodMaduId,
          variantKey: '__BASE__',
          quantityReserved: 0,
          quantityAvailable: 10,
        },
      ])
      .onConflictDoNothing();

    // Draft product excluded from /api/products, /api/products/:slug, and /sitemap.xml
    const listAll = await apiReq('/api/products?sort=price_asc&page=1&limit=10');
    assert.equal(listAll.status, 200);
    assert.equal(listAll.data.total, 2);
    assert.deepEqual(
      listAll.data.items.map((p: any) => p.slug),
      ['rosella-drink-250', 'madu-hutan-500']
    );

    const draftDetail = await apiReq('/api/products/produk-rahasia-draft');
    assert.equal(draftDetail.status, 404);

    const sitemapWithProds = await apiReq('/sitemap.xml');
    assert.ok(sitemapWithProds.text.includes('/product/rosella-drink-250'));
    assert.ok(!sitemapWithProds.text.includes('produk-rahasia-draft'));

    // Filter by minPrice + maxPrice + category
    const filtered = await apiReq('/api/products?category=madu-alami&minPrice=100000&maxPrice=150000&q=Madu');
    assert.equal(filtered.status, 200);
    assert.equal(filtered.data.items.length, 1);
    assert.equal(filtered.data.items[0].slug, 'madu-hutan-500');

    // Public HUBs & privacy check
    const hubsRes = await apiReq('/api/public/hubs');
    assert.equal(hubsRes.status, 200);
    assert.equal(hubsRes.data.items.length, 1);
    assert.equal(hubsRes.data.items[0].partnerCode, 'HUB-BDG-01');
    assert.equal(hubsRes.data.items[0].userId, undefined);
    assert.equal(hubsRes.data.items[0].phoneWhatsapp, undefined);

    // Product detail includes hubAvailability
    const pdp = await apiReq('/api/products/rosella-drink-250');
    assert.equal(pdp.status, 200);
    assert.equal(pdp.data.item.slug, 'rosella-drink-250');
    assert.equal(pdp.data.hubAvailability.length, 1);
    assert.equal(pdp.data.hubAvailability[0].availableQuantity, 5);
  });

  test('3. Persistent Server Cart enforces authoritative pricing & stock ceiling without stock deduction, and merges guest -> member', async () => {
    const db = getDb()!;

    // Seed an affiliate code for referral compatibility verification
    await db
      .insert(affiliateProfiles)
      .values({
        id: 'aff-p3-test',
        userId: String((globalThis as any).__p3AffUserId),
        affiliateCode: 'AFFP3TEST',
        activationStatus: 'ACTIVE',
      })
      .onConflictDoNothing();

    // Guest adds 2 Rosella Drink (stock=5) while attempting to tamper unitPrice in body
    const addGuest = await apiReq('/api/cart/items', {
      method: 'POST',
      body: {
        productId: prodRosellaId,
        quantity: 2,
        unitPrice: 1, // ignored tamper attempt
        affiliateCode: 'AFFP3TEST',
      },
    });
    assert.equal(addGuest.status, 200, JSON.stringify(addGuest.data));
    assert.ok(addGuest.data.cartToken, 'Guest cart token issued');
    const guestToken = String(addGuest.data.cartToken);
    assert.equal(addGuest.data.cart.items.length, 1);
    assert.equal(addGuest.data.cart.items[0].unitPriceAmount, 45000);
    assert.equal(addGuest.data.cart.subtotalAmount, 90000);
    assert.equal(addGuest.data.cart.affiliateCode, 'AFFP3TEST');

    // Attempt to exceed available stock (5)
    const exceedStock = await apiReq(`/api/cart/items/${prodRosellaId}`, {
      method: 'PATCH',
      headers: { 'x-dgoinks-cart-token': guestToken },
      body: { quantity: 10 },
    });
    assert.equal(exceedStock.status, 409);

    // Verify warehouse inventory balance was NOT deducted by cart actions
    const balAfterCart = await db
      .select({ qty: inventoryBalances.quantityAvailable, resv: inventoryBalances.quantityReserved })
      .from(inventoryBalances)
      .where(
        and(
          eq(inventoryBalances.warehouseId, publicHubWhId),
          eq(inventoryBalances.productId, prodRosellaId)
        )
      )
      .limit(1);
    assert.equal(balAfterCart[0].qty, 5);
    assert.equal(balAfterCart[0].resv, 0);

    // Guest cart automatically merges into logged-in member cart and resolves member tier price (42000)
    const mergedGet = await apiReq('/api/cart', {
      cookie: memberCookie,
      headers: { 'x-dgoinks-cart-token': guestToken },
    });
    assert.equal(mergedGet.status, 200, JSON.stringify(mergedGet.data));
    assert.equal(mergedGet.data.cart.itemCount, 2);
    assert.equal(mergedGet.data.cart.items[0].unitPriceAmount, 42000);
    assert.equal(mergedGet.data.cart.subtotalAmount, 84000);

    // Clear cart works cleanly
    const cleared = await apiReq('/api/cart', {
      method: 'DELETE',
      cookie: memberCookie,
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.cart.items.length, 0);
  });

  test('4. Admin Website CMS enforces RBAC, creates banners, updates pages & SEO config, toggles featured without changing prices, and logs audits', async () => {
    const db = getDb()!;

    // RBAC protection check
    const unauth = await apiReq('/api/admin/website/overview');
    assert.equal(unauth.status, 401);
    const memberForbidden = await apiReq('/api/admin/website/overview', { cookie: memberCookie });
    assert.equal(memberForbidden.status, 403);

    // Valid overview
    const overview = await apiReq('/api/admin/website/overview', { cookie: superAdminCookie });
    assert.equal(overview.status, 200);
    assert.equal(overview.data.ok, true);

    // Reject invalid base64 / non-image signature
    const badImg = await apiReq('/api/admin/website/upload-image', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        dataUrl: 'data:text/plain;base64,' + Buffer.from('NOT_AN_IMAGE_PAYLOAD').toString('base64'),
        filename: 'evil.txt',
      },
    });
    assert.equal(badImg.status, 400);

    // Accept valid 1x1 PNG signature
    const tinyPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    const okImg = await apiReq('/api/admin/website/upload-image', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        dataUrl: `data:image/png;base64,${tinyPng.toString('base64')}`,
        filename: 'banner-dgoinks.png',
      },
    });
    assert.equal(okImg.status, 200, JSON.stringify(okImg.data));
    assert.ok(okImg.data.imageUrl);

    // Create homepage banner
    const createBanner = await apiReq('/api/admin/website/banners', {
      method: 'POST',
      cookie: superAdminCookie,
      body: {
        title: 'Promo Segar DGOINKS Alami',
        eyebrow: 'Natural Goodness',
        subtitle: 'Kualitas terjaga dari PT AINK JAYA SEJAHTERA.',
        ctaLabel: 'Lihat Katalog',
        ctaHref: '#products',
        imageUrl: okImg.data.imageUrl,
        sortOrder: 1,
      },
    });
    assert.equal(createBanner.status, 201, JSON.stringify(createBanner.data));

    // Update public page (kebijakan privasi)
    const updPage = await apiReq('/api/admin/website/pages/privacy', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: {
        title: 'Kebijakan Privasi Resmi DGOINKS',
        subtitle: 'Perlindungan Data Pelanggan & Mitra',
        metaTitle: 'Kebijakan Privasi | DGOINKS',
        metaDescription: 'Standar perlindungan data di ekosistem DGOINKS.',
        summary: 'Ringkasan kebijakan privasi.',
        contentBody: '## Perlindungan Data\nPT AINK JAYA SEJAHTERA menjaga kerahasiaan data pengguna.',
        isPublished: true,
      },
    });
    assert.equal(updPage.status, 200);

    const getPriv = await apiReq('/api/public/pages/privacy');
    assert.equal(getPriv.status, 200);
    assert.equal(getPriv.data.page.title, 'Kebijakan Privasi Resmi DGOINKS');

    // Toggle featured status WITHOUT changing product official price
    const toggleFeat = await apiReq(`/api/admin/website/featured-products/${prodMaduId}`, {
      method: 'PATCH',
      cookie: superAdminCookie,
      body: { isFeatured: true },
    });
    assert.equal(toggleFeat.status, 200);
    const maduRow = await db
      .select({ isFeatured: products.isFeatured, priceAmount: products.priceAmount })
      .from(products)
      .where(eq(products.id, prodMaduId))
      .limit(1);
    assert.equal(Boolean(maduRow[0].isFeatured), true);
    assert.equal(maduRow[0].priceAmount, 135000);

    // Reject malformed GA4 ID & accept valid SEO config
    const badSeo = await apiReq('/api/admin/website/seo-config', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: {
        googleSiteVerification: 'abc-gsc-token',
        ga4MeasurementId: 'INVALID_ID',
      },
    });
    assert.equal(badSeo.status, 400);

    const okSeo = await apiReq('/api/admin/website/seo-config', {
      method: 'PUT',
      cookie: superAdminCookie,
      body: {
        googleSiteVerification: 'gsc-verify-token-xyz',
        ga4MeasurementId: 'G-DGOINKS2026',
        defaultMetaTitle: 'DGOINKS — Natural Goodness',
        defaultMetaDescription: 'Produk Alami PT AINK JAYA SEJAHTERA',
      },
    });
    assert.equal(okSeo.status, 200);

    // Verify /api/public/home reflects newly created banner & SEO config
    const homeAfter = await apiReq('/api/public/home');
    assert.equal(homeAfter.status, 200);
    assert.ok(
      homeAfter.data.banners.some((b: any) => b.title === 'Promo Segar DGOINKS Alami'),
      'Newly created banner returned in public home payload'
    );
    assert.equal(homeAfter.data.seo.googleSiteVerification, 'gsc-verify-token-xyz');
    assert.equal(homeAfter.data.seo.ga4MeasurementId, 'G-DGOINKS2026');

    // Audit log recorded
    const logs = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'website_banner_created'));
    assert.ok(logs.length >= 1);
  });
});
