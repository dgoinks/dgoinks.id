import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  faqs,
  homepageBanners,
  hubProfiles,
  inventoryBalances,
  inventoryStocks,
  partnerProfiles,
  productCategories,
  productImages,
  productPrices,
  products,
  productVariants,
  publicPages,
  siteContents,
  systemSettings,
  warehouses,
} from '../db/schema';
import { carts, cartItems } from '../db/schema';
import {
  parseGalleryImages,
  type HomepageBannerRecord,
  type ProductCategoryRecord,
  type ProductRecord,
  type PublicHubLocationRecord,
  type PublicPageRecord,
  type PublicSeoConfig,
  type ServerCartItemRecord,
  type ServerCartSummary,
  type WebsiteSectionContent,
} from '../shared/ecosystem';
import {
  buildRobotsTxt,
  buildSitemapXml,
  DEFAULT_HOMEPAGE_CMS_SECTIONS,
  DEFAULT_PUBLIC_PAGES,
  PUBLIC_PAGE_SLUGS,
  sanitizeCmsText,
  sanitizeCmsUrl,
  type PublicPageSlug,
} from '../shared/publicWebsite';
import { hashSessionToken, parseCookies } from './auth';
import { loadActivePricingContext, resolveProductTierWithContext } from './centralPricingHelpers';
import { uploadMediaAsset } from './cloudinaryService';
import { requireEnterprisePermission } from './enterpriseAdminRoutes';
import {
  isSecureRequest,
  requireSameOriginForCookieMutation,
  resolveSessionUser,
  writeAuditLog,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';

export const CART_COOKIE_NAME = 'dgoinks_cart_token';
const CART_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function detectImageSignature(buffer: Buffer): { ext: string; mime: string } | null {
  if (buffer.length < 12) return null;
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function resolveRequestBaseUrl(req: Request): string {
  const configured = (process.env.APP_URL || process.env.PUBLIC_SITE_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const forwardedProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : '';
  const proto = forwardedProto || req.protocol || 'https';
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.get('host')) || 'localhost:3000';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function parseJsonSetting<T>(raw: string | undefined, fallback: T): T {
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function loadActiveCatalogProductsForPublic(
  db: DbInstance,
  sessionUser: NonNullable<AuthedRequest['authUser']> | null
): Promise<ProductRecord[]> {
  const rows = await db
    .select({
      id: products.id,
      categoryId: products.categoryId,
      categoryName: productCategories.name,
      categorySlug: productCategories.slug,
      slug: products.slug,
      sku: products.sku,
      name: products.name,
      shortDescription: products.shortDescription,
      description: products.description,
      naturalIngredients: products.naturalIngredients,
      nutritionInfo: products.nutritionInfo,
      verifiedBenefits: products.verifiedBenefits,
      intendedUse: products.intendedUse,
      packagingInfo: products.packagingInfo,
      storageInstructions: products.storageInstructions,
      originInfo: products.originInfo,
      halalReference: products.halalReference,
      unitLabel: products.unitLabel,
      weightVolumeLabel: products.weightVolumeLabel,
      priceAmount: products.priceAmount,
      currency: products.currency,
      imageUrl: products.imageUrl,
      galleryImagesJson: products.galleryImagesJson,
      status: products.status,
      isFeatured: products.isFeatured,
      affiliateEligible: products.affiliateEligible,
      commissionRateBps: products.commissionRateBps,
      commissionCalculationBasis: products.commissionCalculationBasis,
      commissionEligibilityStatus: products.commissionEligibilityStatus,
      createdAt: products.createdAt,
    })
    .from(products)
    .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
    .where(eq(products.status, 'active'))
    .orderBy(desc(products.isFeatured), asc(products.name));

  if (rows.length === 0) return [];

  const isApprovedPartner = sessionUser?.partnerProfile?.verificationStatus === 'approved';
  const buyerTier =
    sessionUser && sessionUser.roleCode !== 'guest_customer'
      ? isApprovedPartner && sessionUser.roleCode === 'reseller'
        ? 'reseller'
        : 'member'
      : 'retail';

  const productIds = rows.map((r) => r.id);
  const nowIso = new Date().toISOString();

  const [stockRows, balanceRows, varRows, imgRows, priceRows, pricingCtx] = await Promise.all([
    db
      .select({
        productId: inventoryStocks.productId,
        totalAvailable: sql<number>`COALESCE(SUM(${inventoryStocks.quantityAvailable}), 0)`,
      })
      .from(inventoryStocks)
      .where(inArray(inventoryStocks.productId, productIds))
      .groupBy(inventoryStocks.productId),
    db
      .select({
        productId: inventoryBalances.productId,
        totalAvailable: sql<number>`COALESCE(SUM(${inventoryBalances.quantityAvailable}), 0)`,
      })
      .from(inventoryBalances)
      .where(inArray(inventoryBalances.productId, productIds))
      .groupBy(inventoryBalances.productId),
    db
      .select()
      .from(productVariants)
      .where(and(inArray(productVariants.productId, productIds), eq(productVariants.status, 'active')))
      .orderBy(asc(productVariants.sortOrder), asc(productVariants.variantName)),
    db
      .select()
      .from(productImages)
      .where(inArray(productImages.productId, productIds))
      .orderBy(desc(productImages.isPrimary), asc(productImages.sortOrder)),
    db
      .select()
      .from(productPrices)
      .where(and(inArray(productPrices.productId, productIds), eq(productPrices.isActive, true))),
    loadActivePricingContext(db, productIds, nowIso),
  ]);

  const legacyStockByProd = new Map(stockRows.map((s) => [s.productId, Number(s.totalAvailable ?? 0)]));
  const balStockByProd = new Map(balanceRows.map((b) => [b.productId, Number(b.totalAvailable ?? 0)]));

  const varsByProd = new Map<string, typeof varRows>();
  for (const v of varRows) {
    const list = varsByProd.get(v.productId) ?? [];
    list.push(v);
    varsByProd.set(v.productId, list);
  }

  const imgsByProd = new Map<string, string[]>();
  for (const im of imgRows) {
    const list = imgsByProd.get(im.productId) ?? [];
    if (!list.includes(im.imageUrl)) list.push(im.imageUrl);
    imgsByProd.set(im.productId, list);
  }

  const pricesByProd = new Map<string, typeof priceRows>();
  for (const pr of priceRows) {
    const list = pricesByProd.get(pr.productId) ?? [];
    list.push(pr);
    pricesByProd.set(pr.productId, list);
  }

  return rows.map((row) => {
    const scheduledRetail = resolveProductTierWithContext({
      candidates: pricingCtx.candidates,
      policy: pricingCtx.policy,
      productId: row.id,
      priceType: 'retail',
      fallbackBasePrice: row.priceAmount,
      atIso: nowIso,
    });
    const scheduledTierPrice =
      resolveProductTierWithContext({
        candidates: pricingCtx.candidates,
        policy: pricingCtx.policy,
        productId: row.id,
        priceType: buyerTier,
        fallbackBasePrice: scheduledRetail,
        atIso: nowIso,
      }) ?? scheduledRetail;

    const managedGallery = imgsByProd.get(row.id) ?? [];
    const mergedGallery = parseGalleryImages(row.galleryImagesJson, row.imageUrl);
    for (const u of managedGallery) {
      if (!mergedGallery.includes(u)) mergedGallery.push(u);
    }

    const hasStockEntry = legacyStockByProd.has(row.id) || balStockByProd.has(row.id);
    const availableStock = hasStockEntry
      ? Math.max(legacyStockByProd.get(row.id) ?? 0, balStockByProd.get(row.id) ?? 0)
      : null;

    const pPrices = pricesByProd.get(row.id) ?? [];
    const canSeeHubPrice =
      sessionUser?.roleCode === 'admin' ||
      sessionUser?.roleCode === 'super_admin' ||
      (isApprovedPartner && sessionUser?.partnerProfile?.partnerTier === 'dgoinks_hub');
    const visibleTiers = pPrices
      .filter((pr) => {
        if (pr.priceType === 'retail') return true;
        if (!sessionUser) return false;
        if (pr.priceType === 'member') return true;
        if (pr.priceType === 'hub') return canSeeHubPrice;
        return isApprovedPartner || sessionUser.roleCode === 'admin' || sessionUser.roleCode === 'super_admin';
      })
      .map((pr) => ({
        id: pr.id,
        productId: pr.productId,
        variantId: pr.variantId,
        priceType: pr.priceType,
        amount: pr.amount,
        currency: pr.currency,
        minQty: pr.minQty,
        isActive: pr.isActive,
      }));

    return {
      id: row.id,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      categorySlug: row.categorySlug,
      slug: row.slug,
      sku: row.sku,
      name: row.name,
      shortDescription: row.shortDescription,
      description: row.description,
      naturalIngredients: row.naturalIngredients,
      nutritionInfo: row.nutritionInfo,
      verifiedBenefits: row.verifiedBenefits,
      intendedUse: row.intendedUse,
      packagingInfo: row.packagingInfo,
      storageInstructions: row.storageInstructions,
      originInfo: row.originInfo,
      halalReference: row.halalReference,
      unitLabel: row.unitLabel,
      weightVolumeLabel: row.weightVolumeLabel,
      priceAmount: scheduledTierPrice,
      currency: row.currency,
      imageUrl: managedGallery[0] ?? row.imageUrl,
      galleryImages: mergedGallery,
      availableStock,
      variants: varsByProd.get(row.id) ?? [],
      tierPrices: visibleTiers,
      status: row.status,
      isFeatured: Boolean(row.isFeatured),
      affiliateEligible: Boolean(row.affiliateEligible),
      commissionRateBps: row.commissionRateBps ?? null,
      commissionCalculationBasis: row.commissionCalculationBasis ?? 'net_eligible_product_sales',
      commissionEligibilityStatus: row.commissionEligibilityStatus ?? 'not_configured',
      createdAt: row.createdAt,
    };
  });
}

export async function loadPublicHubLocations(db: DbInstance): Promise<PublicHubLocationRecord[]> {
  const [partners, profiles, whRows, balRows, stockRows] = await Promise.all([
    db
      .select({
        id: partnerProfiles.id,
        partnerCode: partnerProfiles.partnerCode,
        partnerTier: partnerProfiles.partnerTier,
        businessName: partnerProfiles.businessName,
        cityProvince: partnerProfiles.cityProvince,
        verificationStatus: partnerProfiles.verificationStatus,
        isPublicListed: partnerProfiles.isPublicListed,
        publicAddress: partnerProfiles.publicAddress,
        publicContact: partnerProfiles.publicContact,
        operatingHours: partnerProfiles.operatingHours,
        latitude: partnerProfiles.latitude,
        longitude: partnerProfiles.longitude,
      })
      .from(partnerProfiles)
      .where(
        and(
          eq(partnerProfiles.partnerTier, 'dgoinks_hub'),
          eq(partnerProfiles.verificationStatus, 'approved'),
          eq(partnerProfiles.isPublicListed, true)
        )
      )
      .orderBy(asc(partnerProfiles.cityProvince), asc(partnerProfiles.businessName)),
    db.select().from(hubProfiles),
    db.select().from(warehouses).where(eq(warehouses.status, 'active')),
    db
      .select({
        warehouseId: inventoryBalances.warehouseId,
        skuCount: sql<number>`COUNT(DISTINCT CASE WHEN ${inventoryBalances.quantityAvailable} > 0 THEN ${inventoryBalances.productId} END)`,
      })
      .from(inventoryBalances)
      .groupBy(inventoryBalances.warehouseId),
    db
      .select({
        partnerProfileId: inventoryStocks.partnerProfileId,
        skuCount: sql<number>`COUNT(DISTINCT CASE WHEN ${inventoryStocks.quantityAvailable} > 0 THEN ${inventoryStocks.productId} END)`,
      })
      .from(inventoryStocks)
      .groupBy(inventoryStocks.partnerProfileId),
  ]);

  const hubProfileByPartner = new Map(profiles.map((hp) => [hp.partnerProfileId, hp]));
  const whByPartner = new Map(
    whRows.filter((w) => Boolean(w.partnerProfileId)).map((w) => [w.partnerProfileId!, w])
  );
  const skuCountByWh = new Map(balRows.map((b) => [b.warehouseId, Number(b.skuCount ?? 0)]));
  const legacySkuByPartner = new Map(
    stockRows
      .filter((s) => Boolean(s.partnerProfileId))
      .map((s) => [s.partnerProfileId!, Number(s.skuCount ?? 0)])
  );

  return partners.map((p) => {
    const hp = hubProfileByPartner.get(p.id);
    const wh = whByPartner.get(p.id);
    const lat = p.latitude != null ? Number(p.latitude) : NaN;
    const lng = p.longitude != null ? Number(p.longitude) : NaN;
    const whSkuCount = wh ? skuCountByWh.get(wh.id) ?? 0 : 0;
    const legSkuCount = legacySkuByPartner.get(p.id) ?? 0;

    return {
      id: p.id,
      partnerCode: p.partnerCode,
      partnerTier: 'dgoinks_hub',
      businessName: p.businessName,
      cityProvince: p.cityProvince,
      publicAddress: p.publicAddress || hp?.streetAddress || null,
      publicContact: p.publicContact || hp?.operationalPhone || null,
      operatingHours: p.operatingHours || hp?.operatingHoursJson || null,
      latitude: Number.isFinite(lat) ? lat : null,
      longitude: Number.isFinite(lng) ? lng : null,
      supportsPickup: hp ? Boolean(hp.pickupEnabled) : true,
      supportsLocalDelivery: hp ? Boolean(hp.deliveryEnabled) : true,
      warehouseName: wh?.name ?? null,
      availableSkuCount: Math.max(whSkuCount, legSkuCount),
    };
  });
}

function getRawCartToken(req: Request): string {
  const cookies = parseCookies(req.headers.cookie);
  const fromCookie = cookies[CART_COOKIE_NAME]?.trim() || '';
  if (fromCookie) return fromCookie;
  const fromHeader =
    typeof req.headers['x-dgoinks-cart-token'] === 'string'
      ? req.headers['x-dgoinks-cart-token'].trim()
      : '';
  return fromHeader;
}

function setCartTokenCookie(req: Request, res: Response, rawToken: string) {
  const parts = [
    `${CART_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${CART_TTL_SECONDS}`,
  ];
  if (isSecureRequest(req)) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

async function resolveOrCreateActiveCart(
  db: DbInstance,
  req: Request,
  res: Response,
  user: NonNullable<AuthedRequest['authUser']> | null,
  options?: { createIfMissing?: boolean }
): Promise<{ cart: typeof carts.$inferSelect | null; rawCartToken: string | null }> {
  const rawToken = getRawCartToken(req);
  const tokenHash = rawToken ? hashSessionToken(rawToken) : null;

  let guestCart: typeof carts.$inferSelect | null = null;
  if (tokenHash) {
    const gRows = await db
      .select()
      .from(carts)
      .where(and(eq(carts.guestTokenHash, tokenHash), eq(carts.status, 'active')))
      .limit(1);
    guestCart = gRows[0] ?? null;
  }

  if (user) {
    const uRows = await db
      .select()
      .from(carts)
      .where(and(eq(carts.userId, user.id), eq(carts.status, 'active')))
      .orderBy(desc(carts.updatedAt))
      .limit(1);
    let userCart = uRows[0] ?? null;

    if (!userCart && guestCart && !guestCart.userId) {
      await db
        .update(carts)
        .set({
          userId: user.id,
          guestTokenHash: null,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(carts.id, guestCart.id));
      const updated = await db.select().from(carts).where(eq(carts.id, guestCart.id)).limit(1);
      return { cart: updated[0] ?? null, rawCartToken: null };
    }

    if (userCart && guestCart && guestCart.id !== userCart.id) {
      // Safely merge guest cart items into authenticated user cart
      const guestItems = await db
        .select()
        .from(cartItems)
        .where(eq(cartItems.cartId, guestCart.id));
      for (const gi of guestItems) {
        const existingItem = await db
          .select()
          .from(cartItems)
          .where(
            and(
              eq(cartItems.cartId, userCart.id),
              eq(cartItems.productId, gi.productId),
              eq(cartItems.variantKey, gi.variantKey)
            )
          )
          .limit(1);
        if (existingItem.length > 0) {
          await db
            .update(cartItems)
            .set({
              quantity: existingItem[0].quantity + gi.quantity,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(cartItems.id, existingItem[0].id));
        } else {
          await db.insert(cartItems).values({
            id: crypto.randomUUID(),
            cartId: userCart.id,
            productId: gi.productId,
            variantId: gi.variantId,
            variantKey: gi.variantKey,
            quantity: gi.quantity,
            unitPriceSnapshot: gi.unitPriceSnapshot,
            priceTierSnapshot: gi.priceTierSnapshot,
            currency: gi.currency,
          });
        }
      }
      if (guestCart.affiliateCode && !userCart.affiliateCode) {
        await db
          .update(carts)
          .set({ affiliateCode: guestCart.affiliateCode, updatedAt: new Date().toISOString() })
          .where(eq(carts.id, userCart.id));
        userCart = { ...userCart, affiliateCode: guestCart.affiliateCode };
      }
      await db
        .update(carts)
        .set({ status: 'converted', guestTokenHash: null, updatedAt: new Date().toISOString() })
        .where(eq(carts.id, guestCart.id));
    }

    if (!userCart && options?.createIfMissing) {
      const id = crypto.randomUUID();
      await db.insert(carts).values({
        id,
        userId: user.id,
        status: 'active',
        currency: 'IDR',
      });
      const created = await db.select().from(carts).where(eq(carts.id, id)).limit(1);
      userCart = created[0] ?? null;
    }

    return { cart: userCart, rawCartToken: null };
  }

  if (guestCart) {
    return { cart: guestCart, rawCartToken: rawToken };
  }

  if (!options?.createIfMissing) {
    return { cart: null, rawCartToken: rawToken || null };
  }

  const nextToken = rawToken || crypto.randomBytes(24).toString('hex');
  const nextHash = hashSessionToken(nextToken);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + CART_TTL_SECONDS * 1000).toISOString();
  await db.insert(carts).values({
    id,
    userId: null,
    guestTokenHash: nextHash,
    status: 'active',
    currency: 'IDR',
    expiresAt,
  });
  setCartTokenCookie(req, res, nextToken);
  const created = await db.select().from(carts).where(eq(carts.id, id)).limit(1);
  return { cart: created[0] ?? null, rawCartToken: nextToken };
}

async function buildAuthoritativeCartSummary(
  db: DbInstance,
  cart: typeof carts.$inferSelect | null,
  sessionUser: NonNullable<AuthedRequest['authUser']> | null
): Promise<ServerCartSummary> {
  if (!cart) {
    return {
      cartId: null,
      currency: 'IDR',
      items: [],
      itemCount: 0,
      subtotalAmount: 0,
      hasStockWarnings: false,
      warnings: [],
      affiliateCode: null,
    };
  }

  const rows = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(asc(cartItems.addedAt));

  if (rows.length === 0) {
    return {
      cartId: cart.id,
      currency: cart.currency || 'IDR',
      items: [],
      itemCount: 0,
      subtotalAmount: 0,
      hasStockWarnings: false,
      warnings: [],
      affiliateCode: cart.affiliateCode ?? null,
    };
  }

  const catalogProducts = await loadActiveCatalogProductsForPublic(db, sessionUser);
  const prodMap = new Map(catalogProducts.map((p) => [p.id, p]));

  const isApprovedPartner = sessionUser?.partnerProfile?.verificationStatus === 'approved';
  const buyerTier =
    sessionUser && sessionUser.roleCode !== 'guest_customer'
      ? isApprovedPartner && sessionUser.roleCode === 'reseller'
        ? 'reseller'
        : 'member'
      : 'retail';

  const warnings: string[] = [];
  const validItems: ServerCartItemRecord[] = [];
  let itemCount = 0;
  let subtotalAmount = 0;

  for (const row of rows) {
    const prod = prodMap.get(row.productId);
    if (!prod || prod.status !== 'active') {
      warnings.push('Sebagian produk di keranjang tidak lagi aktif atau telah dihapus.');
      continue;
    }
    const unitPrice = prod.priceAmount ?? 0;
    if (unitPrice <= 0) {
      warnings.push(`Harga resmi produk "${prod.name}" belum tersedia.`);
      continue;
    }

    const availableStock = prod.availableStock;
    let qty = Math.max(1, row.quantity);
    let stockAdjusted = false;
    let note: string | null = null;

    if (availableStock != null && availableStock <= 0) {
      note = 'Stok produk saat ini habis.';
      warnings.push(`Stok "${prod.name}" sedang habis.`);
    } else if (availableStock != null && qty > availableStock) {
      qty = availableStock;
      stockAdjusted = true;
      note = `Jumlah disesuaikan mengikuti stok tersedia (${availableStock}).`;
      warnings.push(
        `Jumlah "${prod.name}" disesuaikan menjadi ${availableStock} sesuai stok tersedia.`
      );
      await db
        .update(cartItems)
        .set({
          quantity: qty,
          unitPriceSnapshot: unitPrice,
          priceTierSnapshot: buyerTier,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(cartItems.id, row.id));
    } else if (row.unitPriceSnapshot !== unitPrice || row.priceTierSnapshot !== buyerTier) {
      await db
        .update(cartItems)
        .set({
          unitPriceSnapshot: unitPrice,
          priceTierSnapshot: buyerTier,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(cartItems.id, row.id));
    }

    const lineTotal = availableStock != null && availableStock <= 0 ? 0 : unitPrice * qty;
    const inStock = availableStock == null || availableStock > 0;
    if (inStock) {
      itemCount += qty;
      subtotalAmount += lineTotal;
    }

    validItems.push({
      id: row.id,
      productId: prod.id,
      variantId: row.variantId ?? null,
      variantKey: row.variantKey,
      slug: prod.slug,
      sku: prod.sku,
      name: prod.name,
      imageUrl: prod.imageUrl,
      unitLabel: prod.unitLabel,
      quantity: qty,
      unitPriceAmount: unitPrice,
      lineTotalAmount: lineTotal,
      priceTier: buyerTier,
      currency: prod.currency || 'IDR',
      availableStock,
      inStock,
      stockAdjusted,
      note,
    });
  }

  return {
    cartId: cart.id,
    currency: cart.currency || 'IDR',
    items: validItems,
    itemCount,
    subtotalAmount,
    hasStockWarnings: warnings.length > 0,
    warnings,
    affiliateCode: cart.affiliateCode ?? null,
  };
}

export function registerPublicWebsiteRoutes(app: Express) {
  const canViewWebsiteCms = requireEnterprisePermission('website_content', 'view');
  const canManageWebsiteCms = requireEnterprisePermission('website_content', 'update');

  // ---------------------------------------------------------------------------
  // 1. SEO Routes: Sitemap XML & Robots.txt
  // ---------------------------------------------------------------------------
  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    const db = getDb();
    const baseUrl = resolveRequestBaseUrl(req);
    try {
      if (!db) {
        const xml = buildSitemapXml({
          baseUrl,
          activeProducts: [],
          activeCategories: [],
          publicPages: [],
        });
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        return res.send(xml);
      }

      const [activeProds, activeCats, pages] = await Promise.all([
        db
          .select({ slug: products.slug, updatedAt: products.updatedAt })
          .from(products)
          .where(eq(products.status, 'active'))
          .orderBy(asc(products.name)),
        db
          .select({ slug: productCategories.slug })
          .from(productCategories)
          .where(eq(productCategories.isActive, true))
          .orderBy(asc(productCategories.sortOrder)),
        db
          .select({
            slug: publicPages.slug,
            updatedAt: publicPages.updatedAt,
            isPublished: publicPages.isPublished,
          })
          .from(publicPages)
          .where(eq(publicPages.isPublished, true)),
      ]);

      const xml = buildSitemapXml({
        baseUrl,
        activeProducts: activeProds,
        activeCategories: activeCats,
        publicPages: pages,
      });
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      return res.send(xml);
    } catch {
      const xml = buildSitemapXml({
        baseUrl,
        activeProducts: [],
        activeCategories: [],
        publicPages: [],
      });
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      return res.send(xml);
    }
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    const baseUrl = resolveRequestBaseUrl(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.send(buildRobotsTxt(baseUrl));
  });

  // ---------------------------------------------------------------------------
  // 2. Public Website Content & Storefront Hydration
  // ---------------------------------------------------------------------------
  app.get('/api/public/home', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({
        configured: false,
        banners: [],
        sections: DEFAULT_HOMEPAGE_CMS_SECTIONS,
        categories: [],
        featuredProducts: [],
        newestProducts: [],
        hubs: [],
        faqs: [],
        seo: {
          googleSiteVerification: null,
          ga4MeasurementId: null,
          defaultMetaTitle: null,
          defaultMetaDescription: null,
        } satisfies PublicSeoConfig,
      });
    }

    try {
      const nowIso = new Date().toISOString();
      const sessionUser = await resolveSessionUser(req).catch(() => null);

      const [
        bannerRows,
        sectionRows,
        catRows,
        activeProducts,
        hubs,
        faqRows,
        seoSettingRows,
      ] = await Promise.all([
        db
          .select()
          .from(homepageBanners)
          .where(eq(homepageBanners.isActive, true))
          .orderBy(asc(homepageBanners.sortOrder), desc(homepageBanners.createdAt)),
        db.select().from(siteContents).where(eq(siteContents.isPublished, true)),
        db
          .select()
          .from(productCategories)
          .where(eq(productCategories.isActive, true))
          .orderBy(asc(productCategories.sortOrder), asc(productCategories.name)),
        loadActiveCatalogProductsForPublic(db, sessionUser),
        loadPublicHubLocations(db),
        db
          .select({
            id: faqs.id,
            category: faqs.category,
            question: faqs.question,
            answer: faqs.answer,
            sortOrder: faqs.sortOrder,
          })
          .from(faqs)
          .where(eq(faqs.isPublished, true))
          .orderBy(asc(faqs.sortOrder), asc(faqs.question)),
        db
          .select({
            settingKey: systemSettings.settingKey,
            valueJson: systemSettings.valueJson,
          })
          .from(systemSettings)
          .where(
            inArray(systemSettings.settingKey, [
              'seo.google_site_verification',
              'seo.ga4_measurement_id',
              'seo.default_meta_title',
              'seo.default_meta_description',
            ])
          ),
      ]);

      const banners: HomepageBannerRecord[] = bannerRows
        .filter((b) => {
          if (b.startsAt && b.startsAt > nowIso) return false;
          if (b.endsAt && b.endsAt < nowIso) return false;
          return true;
        })
        .map((b) => ({
          id: b.id,
          title: b.title,
          subtitle: b.subtitle,
          eyebrow: b.eyebrow,
          ctaLabel: b.ctaLabel,
          ctaHref: b.ctaHref,
          imageUrl: b.imageUrl,
          placement: b.placement,
          sortOrder: b.sortOrder,
          isActive: Boolean(b.isActive),
          startsAt: b.startsAt,
          endsAt: b.endsAt,
          updatedAt: b.updatedAt,
        }));

      const sections: Record<string, WebsiteSectionContent> = {};
      for (const [k, def] of Object.entries(DEFAULT_HOMEPAGE_CMS_SECTIONS)) {
        sections[k] = {
          sectionKey: k,
          title: def.title,
          subtitle: def.subtitle,
          body: def.body,
          isPublished: true,
        };
      }
      for (const s of sectionRows) {
        sections[s.sectionKey] = {
          sectionKey: s.sectionKey,
          title: s.title,
          subtitle: s.subtitle,
          body: parseJsonSetting<Record<string, unknown>>(s.bodyJson ?? '{}', {}),
          isPublished: Boolean(s.isPublished),
          updatedAt: s.updatedAt,
        };
      }

      const featuredProducts = activeProducts.filter((p) => p.isFeatured).slice(0, 8);
      const newestProducts = [...activeProducts]
        .sort((a, b) => {
          const at = a.createdAt ? Date.parse(a.createdAt) : 0;
          const bt = b.createdAt ? Date.parse(b.createdAt) : 0;
          if (bt !== at) return bt - at;
          return a.name.localeCompare(b.name);
        })
        .slice(0, 8);

      const seoMap = new Map(
        seoSettingRows.map((r) => [r.settingKey, String(parseJsonSetting(r.valueJson, '') ?? '').trim()])
      );

      const seo: PublicSeoConfig = {
        googleSiteVerification: seoMap.get('seo.google_site_verification') || null,
        ga4MeasurementId: seoMap.get('seo.ga4_measurement_id') || null,
        defaultMetaTitle: seoMap.get('seo.default_meta_title') || null,
        defaultMetaDescription: seoMap.get('seo.default_meta_description') || null,
      };

      const categories: ProductCategoryRecord[] = catRows.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        description: c.description,
        imageUrl: c.imageUrl,
        status: c.status,
        sortOrder: c.sortOrder,
        isActive: Boolean(c.isActive),
      }));

      return res.json({
        configured: true,
        banners,
        sections,
        categories,
        featuredProducts,
        newestProducts,
        hubs,
        faqs: faqRows,
        seo,
      });
    } catch (err) {
      return res.status(500).json({
        configured: true,
        message: err instanceof Error ? err.message : 'Unable to load public website data.',
      });
    }
  });

  app.get('/api/public/pages/:slug', async (req: Request, res: Response) => {
    const slug = String(req.params.slug ?? '').trim().toLowerCase();
    if (!PUBLIC_PAGE_SLUGS.includes(slug as PublicPageSlug)) {
      return res.status(404).json({ ok: false, message: 'Halaman tidak ditemukan.' });
    }

    const db = getDb();
    const tpl = DEFAULT_PUBLIC_PAGES[slug as PublicPageSlug];
    if (!db) {
      return res.json({
        configured: false,
        page: {
          id: `page_${slug}`,
          slug,
          title: tpl.titleId,
          subtitle: tpl.subtitleId,
          metaTitle: tpl.metaTitle,
          metaDescription: tpl.metaDescription,
          summary: tpl.summaryId,
          contentBody: tpl.contentBodyId,
          heroImageUrl: null,
          isPublished: true,
        } satisfies PublicPageRecord,
      });
    }

    try {
      const rows = await db
        .select()
        .from(publicPages)
        .where(eq(publicPages.slug, slug))
        .limit(1);
      if (rows.length > 0) {
        const row = rows[0];
        if (!row.isPublished) {
          return res.status(404).json({ ok: false, message: 'Halaman belum dipublikasikan.' });
        }
        return res.json({
          configured: true,
          page: {
            id: row.id,
            slug: row.slug,
            title: row.title,
            subtitle: row.subtitle,
            metaTitle: row.metaTitle,
            metaDescription: row.metaDescription,
            summary: row.summary,
            contentBody: row.contentBody,
            heroImageUrl: row.heroImageUrl,
            isPublished: Boolean(row.isPublished),
            updatedAt: row.updatedAt,
          } satisfies PublicPageRecord,
        });
      }

      return res.json({
        configured: true,
        page: {
          id: `page_${slug}`,
          slug,
          title: tpl.titleId,
          subtitle: tpl.subtitleId,
          metaTitle: tpl.metaTitle,
          metaDescription: tpl.metaDescription,
          summary: tpl.summaryId,
          contentBody: tpl.contentBodyId,
          heroImageUrl: null,
          isPublished: true,
        } satisfies PublicPageRecord,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat halaman publik.',
      });
    }
  });

  app.get('/api/public/hubs', async (_req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({ configured: false, items: [] });
    }
    try {
      const items = await loadPublicHubLocations(db);
      return res.json({ configured: true, items });
    } catch (err) {
      return res.status(500).json({
        configured: true,
        items: [],
        message: err instanceof Error ? err.message : 'Gagal memuat daftar DGOINKS HUB.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Persistent Server-Side Shopping Cart (Guest Cookie + Authenticated Member)
  // ---------------------------------------------------------------------------
  app.get('/api/cart', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({
        ok: false,
        configured: false,
        cart: {
          cartId: null,
          currency: 'IDR',
          items: [],
          itemCount: 0,
          subtotalAmount: 0,
          hasStockWarnings: false,
          warnings: [],
          affiliateCode: null,
        } satisfies ServerCartSummary,
      });
    }

    try {
      const user = await resolveSessionUser(req).catch(() => null);
      const { cart, rawCartToken } = await resolveOrCreateActiveCart(db, req, res, user, {
        createIfMissing: false,
      });
      const summary = await buildAuthoritativeCartSummary(db, cart, user);
      return res.json({
        ok: true,
        configured: true,
        cartToken: rawCartToken,
        cart: summary,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat keranjang belanja.',
      });
    }
  });

  app.post(
    '/api/cart/items',
    requireSameOriginForCookieMutation,
    async (req: Request, res: Response) => {
      const db = getDb();
      if (!db) {
        return res.status(503).json({ ok: false, message: 'Database belum terkonfigurasi.' });
      }

      const productId = String(req.body?.productId ?? '').trim();
      const variantIdRaw = req.body?.variantId ? String(req.body.variantId).trim() : null;
      const requestedQty = Math.floor(Number(req.body?.quantity ?? 1));
      const affiliateCodeRaw =
        typeof req.body?.affiliateCode === 'string'
          ? req.body.affiliateCode.trim().slice(0, 64)
          : null;

      if (!productId || !Number.isFinite(requestedQty) || requestedQty < 1) {
        return res.status(400).json({
          ok: false,
          message: 'Produk dan jumlah minimal 1 wajib diisi.',
        });
      }

      try {
        const user = await resolveSessionUser(req).catch(() => null);
        const catalogProducts = await loadActiveCatalogProductsForPublic(db, user);
        const prod = catalogProducts.find((p) => p.id === productId);
        if (!prod || prod.status !== 'active') {
          return res.status(404).json({
            ok: false,
            message: 'Produk tidak ditemukan atau sedang tidak aktif di katalog.',
          });
        }
        if (prod.priceAmount == null || prod.priceAmount <= 0) {
          return res.status(400).json({
            ok: false,
            message: 'Harga resmi produk belum ditetapkan oleh perusahaan.',
          });
        }
        if (prod.availableStock != null && prod.availableStock <= 0) {
          return res.status(409).json({
            ok: false,
            message: `Stok produk "${prod.name}" sedang habis.`,
          });
        }

        const variantKey = variantIdRaw || '__BASE__';
        const { cart, rawCartToken } = await resolveOrCreateActiveCart(db, req, res, user, {
          createIfMissing: true,
        });
        if (!cart) {
          return res.status(500).json({ ok: false, message: 'Gagal membuat sesi keranjang.' });
        }

        if (affiliateCodeRaw && affiliateCodeRaw !== cart.affiliateCode) {
          await db
            .update(carts)
            .set({ affiliateCode: affiliateCodeRaw, updatedAt: new Date().toISOString() })
            .where(eq(carts.id, cart.id));
          cart.affiliateCode = affiliateCodeRaw;
        }

        const existingRows = await db
          .select()
          .from(cartItems)
          .where(
            and(
              eq(cartItems.cartId, cart.id),
              eq(cartItems.productId, prod.id),
              eq(cartItems.variantKey, variantKey)
            )
          )
          .limit(1);

        const nextQty = (existingRows[0]?.quantity ?? 0) + requestedQty;
        if (prod.availableStock != null && nextQty > prod.availableStock) {
          return res.status(409).json({
            ok: false,
            message: `Jumlah melebihi stok tersedia (${prod.availableStock} unit).`,
            availableStock: prod.availableStock,
          });
        }

        const isApprovedPartner = user?.partnerProfile?.verificationStatus === 'approved';
        const priceTier =
          user && user.roleCode !== 'guest_customer'
            ? isApprovedPartner && user.roleCode === 'reseller'
              ? 'reseller'
              : 'member'
            : 'retail';

        if (existingRows.length > 0) {
          await db
            .update(cartItems)
            .set({
              quantity: nextQty,
              unitPriceSnapshot: prod.priceAmount,
              priceTierSnapshot: priceTier,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(cartItems.id, existingRows[0].id));
        } else {
          await db.insert(cartItems).values({
            id: crypto.randomUUID(),
            cartId: cart.id,
            productId: prod.id,
            variantId: variantIdRaw,
            variantKey,
            quantity: nextQty,
            unitPriceSnapshot: prod.priceAmount,
            priceTierSnapshot: priceTier,
            currency: prod.currency || 'IDR',
          });
        }

        await db
          .update(carts)
          .set({ updatedAt: new Date().toISOString() })
          .where(eq(carts.id, cart.id));

        const summary = await buildAuthoritativeCartSummary(db, cart, user);
        return res.json({
          ok: true,
          message: 'Produk ditambahkan ke keranjang belanja.',
          cartToken: rawCartToken,
          cart: summary,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menambah produk ke keranjang.',
        });
      }
    }
  );

  app.patch(
    '/api/cart/items/:productId',
    requireSameOriginForCookieMutation,
    async (req: Request, res: Response) => {
      const db = getDb();
      if (!db) {
        return res.status(503).json({ ok: false, message: 'Database belum terkonfigurasi.' });
      }
      const productId = String(req.params.productId ?? '').trim();
      const variantKey = req.body?.variantId ? String(req.body.variantId).trim() : '__BASE__';
      const quantity = Math.floor(Number(req.body?.quantity ?? 0));

      if (!productId || !Number.isFinite(quantity)) {
        return res.status(400).json({ ok: false, message: 'Permintaan pembaruan keranjang tidak valid.' });
      }

      try {
        const user = await resolveSessionUser(req).catch(() => null);
        const { cart, rawCartToken } = await resolveOrCreateActiveCart(db, req, res, user, {
          createIfMissing: false,
        });
        if (!cart) {
          return res.status(404).json({ ok: false, message: 'Keranjang belanja kosong.' });
        }

        if (quantity <= 0) {
          await db
            .delete(cartItems)
            .where(
              and(
                eq(cartItems.cartId, cart.id),
                eq(cartItems.productId, productId),
                eq(cartItems.variantKey, variantKey)
              )
            );
          const summary = await buildAuthoritativeCartSummary(db, cart, user);
          return res.json({ ok: true, cartToken: rawCartToken, cart: summary });
        }

        const catalogProducts = await loadActiveCatalogProductsForPublic(db, user);
        const prod = catalogProducts.find((p) => p.id === productId);
        if (!prod || prod.status !== 'active') {
          return res.status(404).json({ ok: false, message: 'Produk tidak lagi aktif.' });
        }
        if (prod.availableStock != null && quantity > prod.availableStock) {
          return res.status(409).json({
            ok: false,
            message: `Stok tersedia untuk "${prod.name}" hanya ${prod.availableStock} unit.`,
            availableStock: prod.availableStock,
          });
        }

        await db
          .update(cartItems)
          .set({
            quantity,
            unitPriceSnapshot: prod.priceAmount ?? 0,
            updatedAt: new Date().toISOString(),
          })
          .where(
            and(
              eq(cartItems.cartId, cart.id),
              eq(cartItems.productId, productId),
              eq(cartItems.variantKey, variantKey)
            )
          );

        const summary = await buildAuthoritativeCartSummary(db, cart, user);
        return res.json({ ok: true, cartToken: rawCartToken, cart: summary });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui jumlah keranjang.',
        });
      }
    }
  );

  app.delete(
    '/api/cart/items/:productId',
    requireSameOriginForCookieMutation,
    async (req: Request, res: Response) => {
      const db = getDb();
      if (!db) {
        return res.status(503).json({ ok: false, message: 'Database belum terkonfigurasi.' });
      }
      const productId = String(req.params.productId ?? '').trim();
      const variantKey =
        typeof req.query.variantId === 'string' && req.query.variantId.trim()
          ? req.query.variantId.trim()
          : '__BASE__';

      try {
        const user = await resolveSessionUser(req).catch(() => null);
        const { cart, rawCartToken } = await resolveOrCreateActiveCart(db, req, res, user, {
          createIfMissing: false,
        });
        if (cart) {
          await db
            .delete(cartItems)
            .where(
              and(
                eq(cartItems.cartId, cart.id),
                eq(cartItems.productId, productId),
                eq(cartItems.variantKey, variantKey)
              )
            );
        }
        const summary = await buildAuthoritativeCartSummary(db, cart, user);
        return res.json({ ok: true, cartToken: rawCartToken, cart: summary });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menghapus item keranjang.',
        });
      }
    }
  );

  app.delete('/api/cart', requireSameOriginForCookieMutation, async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) {
      return res.status(503).json({ ok: false, message: 'Database belum terkonfigurasi.' });
    }
    try {
      const user = await resolveSessionUser(req).catch(() => null);
      const { cart, rawCartToken } = await resolveOrCreateActiveCart(db, req, res, user, {
        createIfMissing: false,
      });
      if (cart) {
        await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      }
      const summary = await buildAuthoritativeCartSummary(db, cart, user);
      return res.json({ ok: true, cartToken: rawCartToken, cart: summary });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal mengosongkan keranjang.',
      });
    }
  });

  app.post(
    '/api/cart/validate',
    requireSameOriginForCookieMutation,
    async (req: Request, res: Response) => {
      const db = getDb();
      if (!db) {
        return res.status(503).json({ ok: false, message: 'Database belum terkonfigurasi.' });
      }
      try {
        const user = await resolveSessionUser(req).catch(() => null);
        const submittedItems = Array.isArray(req.body?.items) ? req.body.items : null;

        if (!submittedItems) {
          const { cart, rawCartToken } = await resolveOrCreateActiveCart(db, req, res, user, {
            createIfMissing: false,
          });
          const summary = await buildAuthoritativeCartSummary(db, cart, user);
          return res.json({ ok: true, cartToken: rawCartToken, cart: summary });
        }

        const catalogProducts = await loadActiveCatalogProductsForPublic(db, user);
        const prodMap = new Map(catalogProducts.map((p) => [p.id, p]));
        const warnings: string[] = [];
        const validated: ServerCartItemRecord[] = [];
        let subtotal = 0;
        let itemCount = 0;

        for (const rawItem of submittedItems) {
          const pid = String(rawItem?.productId ?? '').trim();
          const qtyReq = Math.max(1, Math.floor(Number(rawItem?.quantity ?? 1)));
          const prod = prodMap.get(pid);
          if (!prod || prod.status !== 'active') {
            warnings.push(`Produk (${pid}) tidak aktif atau tidak ditemukan.`);
            continue;
          }
          const unitPrice = prod.priceAmount ?? 0;
          if (unitPrice <= 0) {
            warnings.push(`Harga resmi produk "${prod.name}" belum tersedia.`);
            continue;
          }
          const stock = prod.availableStock;
          const inStock = stock == null || stock > 0;
          const finalQty = stock != null && stock > 0 ? Math.min(qtyReq, stock) : qtyReq;
          const stockAdjusted = stock != null && stock > 0 && finalQty < qtyReq;
          if (!inStock) {
            warnings.push(`Stok "${prod.name}" sedang habis.`);
          } else if (stockAdjusted) {
            warnings.push(`Jumlah "${prod.name}" disesuaikan menjadi ${finalQty} unit sesuai stok.`);
          }
          const lineTotal = inStock ? unitPrice * finalQty : 0;
          if (inStock) {
            itemCount += finalQty;
            subtotal += lineTotal;
          }
          validated.push({
            id: pid,
            productId: pid,
            variantId: rawItem?.variantId ? String(rawItem.variantId) : null,
            variantKey: rawItem?.variantId ? String(rawItem.variantId) : '__BASE__',
            slug: prod.slug,
            sku: prod.sku,
            name: prod.name,
            imageUrl: prod.imageUrl,
            unitLabel: prod.unitLabel,
            quantity: finalQty,
            unitPriceAmount: unitPrice,
            lineTotalAmount: lineTotal,
            priceTier: user ? 'member' : 'retail',
            currency: prod.currency || 'IDR',
            availableStock: stock,
            inStock,
            stockAdjusted,
            note: !inStock ? 'Stok habis' : stockAdjusted ? `Disesuaikan ke ${finalQty}` : null,
          });
        }

        return res.json({
          ok: true,
          cart: {
            cartId: null,
            currency: 'IDR',
            items: validated,
            itemCount,
            subtotalAmount: subtotal,
            hasStockWarnings: warnings.length > 0,
            warnings,
            affiliateCode: null,
          } satisfies ServerCartSummary,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memvalidasi keranjang.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 4. Admin Website Content Management Panel (CMS, Banners, Pages, Featured, SEO)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/website/overview', canViewWebsiteCms, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [
        bannerRows,
        pageRows,
        sectionRows,
        catRows,
        prodRows,
        faqRows,
        seoSettingRows,
      ] = await Promise.all([
        db
          .select()
          .from(homepageBanners)
          .orderBy(asc(homepageBanners.sortOrder), desc(homepageBanners.createdAt)),
        db.select().from(publicPages).orderBy(asc(publicPages.slug)),
        db.select().from(siteContents).orderBy(asc(siteContents.sectionKey)),
        db
          .select()
          .from(productCategories)
          .orderBy(asc(productCategories.sortOrder), asc(productCategories.name)),
        db
          .select({
            id: products.id,
            slug: products.slug,
            sku: products.sku,
            name: products.name,
            status: products.status,
            isFeatured: products.isFeatured,
            priceAmount: products.priceAmount,
            imageUrl: products.imageUrl,
            categoryName: productCategories.name,
          })
          .from(products)
          .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
          .orderBy(desc(products.isFeatured), asc(products.name)),
        db.select().from(faqs).orderBy(asc(faqs.sortOrder), asc(faqs.question)),
        db
          .select({
            settingKey: systemSettings.settingKey,
            valueJson: systemSettings.valueJson,
          })
          .from(systemSettings)
          .where(
            inArray(systemSettings.settingKey, [
              'seo.google_site_verification',
              'seo.ga4_measurement_id',
              'seo.default_meta_title',
              'seo.default_meta_description',
            ])
          ),
      ]);

      const seoMap = new Map(
        seoSettingRows.map((r) => [r.settingKey, String(parseJsonSetting(r.valueJson, '') ?? '')])
      );

      return res.json({
        ok: true,
        banners: bannerRows,
        pages: pageRows,
        sections: sectionRows.map((s) => ({
          sectionKey: s.sectionKey,
          title: s.title,
          subtitle: s.subtitle,
          body: parseJsonSetting<Record<string, unknown>>(s.bodyJson ?? '{}', {}),
          isPublished: Boolean(s.isPublished),
          updatedAt: s.updatedAt,
        })),
        categories: catRows,
        products: prodRows.map((p) => ({ ...p, isFeatured: Boolean(p.isFeatured) })),
        faqs: faqRows,
        seo: {
          googleSiteVerification: seoMap.get('seo.google_site_verification') ?? '',
          ga4MeasurementId: seoMap.get('seo.ga4_measurement_id') ?? '',
          defaultMetaTitle: seoMap.get('seo.default_meta_title') ?? '',
          defaultMetaDescription: seoMap.get('seo.default_meta_description') ?? '',
        },
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat data konten website.',
      });
    }
  });

  app.post(
    '/api/admin/website/upload-image',
    canManageWebsiteCms,
    requireSameOriginForCookieMutation,
    express.json({ limit: '8mb' }),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rawDataUrl = String(req.body?.dataUrl ?? '');
      const filename = String(req.body?.filename ?? 'website-media.png');

      if (!rawDataUrl) {
        return res.status(400).json({ ok: false, message: 'Data gambar wajib dikirim.' });
      }
      const stripped = rawDataUrl.replace(/^data:[^;]+;base64,/i, '');
      let buf: Buffer;
      try {
        buf = Buffer.from(stripped, 'base64');
      } catch {
        return res.status(400).json({ ok: false, message: 'Format base64 tidak valid.' });
      }
      if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
        return res.status(400).json({
          ok: false,
          message: 'Ukuran gambar harus di antara 1 byte dan 5 MB.',
        });
      }
      const sig = detectImageSignature(buf);
      if (!sig) {
        return res.status(400).json({
          ok: false,
          message: 'Format gambar harus PNG, JPEG, atau WEBP yang valid.',
        });
      }

      const result = await uploadMediaAsset({
        db,
        ownerUserId: actor.id,
        dataUrlOrBase64: rawDataUrl,
        originalFilename: filename,
        declaredMime: sig.mime,
        entityType: 'general',
        allowLocalFallback: true,
        localSubdir: 'website',
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({ ok: false, message: result.message });
      }

      await writeAuditLog(db, actor.id, 'website_media_uploaded', 'media_assets', result.assetId ?? null, {
        secureUrl: result.secureUrl,
        storageProvider: result.storageProvider,
      });

      return res.json({
        ok: true,
        imageUrl: result.imageUrl || result.secureUrl,
        storageProvider: result.storageProvider,
      });
    }
  );

  app.post(
    '/api/admin/website/banners',
    canManageWebsiteCms,
    requireSameOriginForCookieMutation,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const title = sanitizeCmsText(req.body?.title, 200);
      if (title.length < 3) {
        return res.status(400).json({ ok: false, message: 'Judul banner minimal 3 karakter.' });
      }

      const subtitle = sanitizeCmsText(req.body?.subtitle, 500) || null;
      const eyebrow = sanitizeCmsText(req.body?.eyebrow, 100) || null;
      const ctaLabel = sanitizeCmsText(req.body?.ctaLabel, 60) || null;
      const ctaHref = sanitizeCmsUrl(req.body?.ctaHref) || '#products';
      const imageUrl = sanitizeCmsUrl(req.body?.imageUrl);
      const placement = req.body?.placement === 'promo_strip' ? 'promo_strip' : 'hero';
      const sortOrder = Number.isFinite(Number(req.body?.sortOrder))
        ? Math.floor(Number(req.body.sortOrder))
        : 0;
      const isActive = req.body?.isActive !== false;
      const startsAt = req.body?.startsAt ? String(req.body.startsAt).trim() : null;
      const endsAt = req.body?.endsAt ? String(req.body.endsAt).trim() : null;

      try {
        const id = crypto.randomUUID();
        await db.insert(homepageBanners).values({
          id,
          title,
          subtitle,
          eyebrow,
          ctaLabel,
          ctaHref,
          imageUrl,
          placement,
          sortOrder,
          isActive,
          startsAt,
          endsAt,
          updatedByUserId: actor.id,
        });
        await writeAuditLog(db, actor.id, 'website_banner_created', 'homepage_banners', id, { title });
        return res.status(201).json({ ok: true, id, message: 'Banner beranda disimpan.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan banner.',
        });
      }
    }
  );

  app.patch(
    '/api/admin/website/banners/:id',
    canManageWebsiteCms,
    requireSameOriginForCookieMutation,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '').trim();

      try {
        const existing = await db
          .select()
          .from(homepageBanners)
          .where(eq(homepageBanners.id, id))
          .limit(1);
        if (existing.length === 0) {
          return res.status(404).json({ ok: false, message: 'Banner tidak ditemukan.' });
        }

        const updates: Record<string, unknown> = {
          updatedByUserId: actor.id,
          updatedAt: new Date().toISOString(),
        };
        if (typeof req.body?.title === 'string' && sanitizeCmsText(req.body.title, 200).length >= 3) {
          updates.title = sanitizeCmsText(req.body.title, 200);
        }
        if (req.body?.subtitle !== undefined) {
          updates.subtitle = sanitizeCmsText(req.body.subtitle, 500) || null;
        }
        if (req.body?.eyebrow !== undefined) {
          updates.eyebrow = sanitizeCmsText(req.body.eyebrow, 100) || null;
        }
        if (req.body?.ctaLabel !== undefined) {
          updates.ctaLabel = sanitizeCmsText(req.body.ctaLabel, 60) || null;
        }
        if (req.body?.ctaHref !== undefined) {
          updates.ctaHref = sanitizeCmsUrl(req.body.ctaHref) || '#products';
        }
        if (req.body?.imageUrl !== undefined) {
          updates.imageUrl = sanitizeCmsUrl(req.body.imageUrl);
        }
        if (req.body?.placement === 'hero' || req.body?.placement === 'promo_strip') {
          updates.placement = req.body.placement;
        }
        if (req.body?.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))) {
          updates.sortOrder = Math.floor(Number(req.body.sortOrder));
        }
        if (typeof req.body?.isActive === 'boolean') {
          updates.isActive = req.body.isActive;
        }
        if (req.body?.startsAt !== undefined) {
          updates.startsAt = req.body.startsAt ? String(req.body.startsAt).trim() : null;
        }
        if (req.body?.endsAt !== undefined) {
          updates.endsAt = req.body.endsAt ? String(req.body.endsAt).trim() : null;
        }

        await db.update(homepageBanners).set(updates).where(eq(homepageBanners.id, id));
        await writeAuditLog(db, actor.id, 'website_banner_updated', 'homepage_banners', id, updates);
        return res.json({ ok: true, message: 'Banner diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui banner.',
        });
      }
    }
  );

  app.delete(
    '/api/admin/website/banners/:id',
    canManageWebsiteCms,
    requireSameOriginForCookieMutation,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '').trim();
      try {
        await db.delete(homepageBanners).where(eq(homepageBanners.id, id));
        await writeAuditLog(db, actor.id, 'website_banner_deleted', 'homepage_banners', id);
        return res.json({ ok: true, message: 'Banner dihapus.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menghapus banner.',
        });
      }
    }
  );

  app.put(
    '/api/admin/website/pages/:slug',
    canManageWebsiteCms,
    requireSameOriginForCookieMutation,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const slug = String(req.params.slug ?? '').trim().toLowerCase();
      if (!PUBLIC_PAGE_SLUGS.includes(slug as PublicPageSlug)) {
        return res.status(400).json({ ok: false, message: 'Slug halaman publik tidak valid.' });
      }

      const title = sanitizeCmsText(req.body?.title, 180);
      const contentBody = sanitizeCmsText(req.body?.contentBody, 25000);
      if (title.length < 3 || contentBody.length < 10) {
        return res.status(400).json({
          ok: false,
          message: 'Judul dan isi konten halaman wajib diisi.',
        });
      }

      const subtitle = sanitizeCmsText(req.body?.subtitle, 300) || null;
      const metaTitle = sanitizeCmsText(req.body?.metaTitle, 160) || null;
      const metaDescription = sanitizeCmsText(req.body?.metaDescription, 320) || null;
      const summary = sanitizeCmsText(req.body?.summary, 500) || null;
      const heroImageUrl = sanitizeCmsUrl(req.body?.heroImageUrl);
      const isPublished = req.body?.isPublished !== false;

      try {
        const nowIso = new Date().toISOString();
        await db
          .insert(publicPages)
          .values({
            id: `page_${slug}`,
            slug,
            title,
            subtitle,
            metaTitle,
            metaDescription,
            summary,
            contentBody,
            heroImageUrl,
            isPublished,
            updatedByUserId: actor.id,
          })
          .onConflictDoUpdate({
            target: publicPages.slug,
            set: {
              title,
              subtitle,
              metaTitle,
              metaDescription,
              summary,
              contentBody,
              heroImageUrl,
              isPublished,
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            },
          });

        await writeAuditLog(db, actor.id, 'website_public_page_updated', 'public_pages', slug, {
          title,
          isPublished,
        });
        return res.json({ ok: true, message: 'Halaman publik diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan halaman publik.',
        });
      }
    }
  );

  app.put(
    '/api/admin/website/sections/:sectionKey',
    canManageWebsiteCms,
    requireSameOriginForCookieMutation,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const sectionKey = String(req.params.sectionKey ?? '').trim();
      if (!/^[a-z0-9_]{3,60}$/.test(sectionKey)) {
        return res.status(400).json({ ok: false, message: 'Kunci bagian CMS tidak valid.' });
      }

      const title = sanitizeCmsText(req.body?.title, 200) || null;
      const subtitle = sanitizeCmsText(req.body?.subtitle, 500) || null;
      const rawBody = req.body?.body && typeof req.body.body === 'object' ? req.body.body : {};
      const cleanBodyJson = JSON.stringify(rawBody);
      const isPublished = req.body?.isPublished !== false;

      try {
        await db
          .insert(siteContents)
          .values({
            id: `cms_${sectionKey}`,
            sectionKey,
            title,
            subtitle,
            bodyJson: cleanBodyJson,
            isPublished,
            updatedAt: new Date().toISOString(),
          })
          .onConflictDoUpdate({
            target: siteContents.sectionKey,
            set: {
              title,
              subtitle,
              bodyJson: cleanBodyJson,
              isPublished,
              updatedAt: new Date().toISOString(),
            },
          });

        await writeAuditLog(db, actor.id, 'website_section_updated', 'site_contents', sectionKey, {
          title,
          isPublished,
        });
        return res.json({ ok: true, message: 'Konten beranda diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui bagian beranda.',
        });
      }
    }
  );

  app.put(
    '/api/admin/website/seo-config',
    canManageWebsiteCms,
    requireSameOriginForCookieMutation,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const gsc = sanitizeCmsText(req.body?.googleSiteVerification, 120);
      const ga4Raw = sanitizeCmsText(req.body?.ga4MeasurementId, 40);
      const defaultMetaTitle = sanitizeCmsText(req.body?.defaultMetaTitle, 160);
      const defaultMetaDescription = sanitizeCmsText(req.body?.defaultMetaDescription, 320);

      if (ga4Raw && !/^G-[A-Z0-9]{6,20}$/i.test(ga4Raw)) {
        return res.status(400).json({
          ok: false,
          message: 'Format GA4 Measurement ID harus diawali "G-" (contoh: G-XXXXXXXXXX).',
        });
      }

      try {
        const pairs: Array<[string, string]> = [
          ['seo.google_site_verification', gsc],
          ['seo.ga4_measurement_id', ga4Raw.toUpperCase()],
          ['seo.default_meta_title', defaultMetaTitle],
          ['seo.default_meta_description', defaultMetaDescription],
        ];
        const nowIso = new Date().toISOString();
        for (const [k, v] of pairs) {
          await db
            .insert(systemSettings)
            .values({
              id: `set_${k.replace(/[^a-zA-Z0-9_]/g, '_')}`,
              settingGroup: 'website',
              settingKey: k,
              valueJson: JSON.stringify(v),
              isSensitive: false,
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            })
            .onConflictDoUpdate({
              target: systemSettings.settingKey,
              set: {
                valueJson: JSON.stringify(v),
                updatedByUserId: actor.id,
                updatedAt: nowIso,
              },
            });
        }
        await writeAuditLog(db, actor.id, 'website_seo_config_updated', 'system_settings', 'seo', {
          hasGscToken: Boolean(gsc),
          hasGa4Id: Boolean(ga4Raw),
        });
        return res.json({ ok: true, message: 'Pengaturan SEO & Google Verification diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan SEO.',
        });
      }
    }
  );

  app.patch(
    '/api/admin/website/featured-products/:id',
    canManageWebsiteCms,
    requireSameOriginForCookieMutation,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const productId = String(req.params.id ?? '').trim();
      const isFeatured = Boolean(req.body?.isFeatured);

      try {
        const existing = await db
          .select({ id: products.id, name: products.name })
          .from(products)
          .where(eq(products.id, productId))
          .limit(1);
        if (existing.length === 0) {
          return res.status(404).json({ ok: false, message: 'Produk tidak ditemukan.' });
        }

        // Toggle ONLY storefront showcase flag — never alters pricing or HPP
        await db
          .update(products)
          .set({ isFeatured, updatedAt: new Date().toISOString() })
          .where(eq(products.id, productId));
        await writeAuditLog(db, actor.id, 'website_featured_product_toggled', 'products', productId, {
          isFeatured,
        });
        return res.json({ ok: true, message: 'Status Produk Unggulan diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui status produk unggulan.',
        });
      }
    }
  );
}
