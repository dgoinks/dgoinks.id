import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  inventoryBalances,
  inventoryStocks,
  productCategories,
  productImages,
  productPrices,
  products,
  productVariants,
  systemSettings,
} from '../db/schema';
import {
  OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
  validateProductAffiliateEligibility,
} from '../shared/commissionWallet';
import {
  PRICE_TIER_TYPES,
  PRODUCT_STATUSES,
  validateSkuCode,
  type PriceTierType,
} from '../shared/operations';
import { validatePhysicalProductKind } from '../shared/centralPricing';
import { normalizeSlug } from './auth';
import { uploadMediaAsset } from './cloudinaryService';
import { recordActivityEvent } from './notificationEngine';
import { requireCapability } from './rbac';
import { type AuthedRequest, getRequestClientKey, writeAuditLog } from './stage2Routes';

async function getConfiguredDefaultAffiliateRateBps(
  db: NonNullable<ReturnType<typeof getDb>>
): Promise<number> {
  const rows = await db
    .select({ valueJson: systemSettings.valueJson })
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, 'affiliate.default_commission_rate_bps'))
    .limit(1);
  let raw: unknown = OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS;
  if (rows[0]?.valueJson != null) {
    try {
      raw = JSON.parse(rows[0].valueJson);
    } catch {
      raw = rows[0].valueJson;
    }
  }
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 5000) {
    return parsed;
  }
  return OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS;
}

function detectImageExtension(buffer: Buffer): { ext: string; mime: string } | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

async function isSkuInUse(
  db: NonNullable<ReturnType<typeof getDb>>,
  sku: string,
  excludeProductId?: string,
  excludeVariantId?: string
): Promise<boolean> {
  const prodRows = await db
    .select({ id: products.id })
    .from(products)
    .where(excludeProductId ? and(eq(products.sku, sku), ne(products.id, excludeProductId)) : eq(products.sku, sku))
    .limit(1);
  if (prodRows.length > 0) return true;

  const varRows = await db
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(
      excludeVariantId
        ? and(eq(productVariants.sku, sku), ne(productVariants.id, excludeVariantId))
        : eq(productVariants.sku, sku)
    )
    .limit(1);
  return varRows.length > 0;
}

export function registerPrompt4CatalogRoutes(app: Express) {
  const canCatalog = requireCapability('catalog.manage');
  const canPricing = requireCapability('pricing.manage');

  // ---------------------------------------------------------------------------
  // 1. Category Edit (extends existing GET/POST/DELETE in stage2Routes)
  // ---------------------------------------------------------------------------
  app.patch('/api/admin/categories/:id', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const id = String(req.params.id ?? '');

    try {
      const existing = await db
        .select()
        .from(productCategories)
        .where(eq(productCategories.id, id))
        .limit(1);
      if (existing.length === 0) {
        return res.status(404).json({ ok: false, message: 'Category not found.' });
      }

      const updates: Record<string, unknown> = {};
      if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
        updates.name = req.body.name.trim();
      }
      if (typeof req.body?.slug === 'string' && req.body.slug.trim()) {
        const cleanSlug = normalizeSlug(req.body.slug);
        if (!cleanSlug) {
          return res.status(400).json({ ok: false, message: 'Invalid category slug.' });
        }
        updates.slug = cleanSlug;
      }
      if (req.body?.description !== undefined) {
        updates.description = String(req.body.description ?? '').trim() || null;
      }
      if (req.body?.imageUrl !== undefined) {
        const img = String(req.body.imageUrl ?? '').trim() || null;
        if (img && !/^(https?:\/\/|\/)/i.test(img)) {
          return res.status(400).json({ ok: false, message: 'Category image URL must be a valid path or URL.' });
        }
        updates.imageUrl = img;
      }
      if (typeof req.body?.status === 'string') {
        const st = req.body.status.trim();
        if (st !== 'active' && st !== 'inactive') {
          return res.status(400).json({ ok: false, message: 'Category status must be active or inactive.' });
        }
        updates.status = st;
        updates.isActive = st === 'active';
      } else if (typeof req.body?.isActive === 'boolean') {
        updates.isActive = req.body.isActive;
        updates.status = req.body.isActive ? 'active' : 'inactive';
      }
      if (req.body?.sortOrder !== undefined) {
        updates.sortOrder = Number(req.body.sortOrder) || 0;
      }

      await db.update(productCategories).set(updates).where(eq(productCategories.id, id));
      await writeAuditLog(db, actor.id, 'category_updated', 'product_categories', id, updates);
      return res.json({ ok: true, message: 'Category updated.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to update category.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Extended Operational Product List, Full Detail, Full Edit & Batch Actions
  // ---------------------------------------------------------------------------
  app.get('/api/operations/products', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';

    try {
      const [prodRows, varRows, priceRows, imgRows, balRows] = await Promise.all([
        db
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
            verifiedHppAmount: products.verifiedHppAmount,
            marginReviewedByUserId: products.marginReviewedByUserId,
            marginReviewedAt: products.marginReviewedAt,
            archivedAt: products.archivedAt,
            createdAt: products.createdAt,
            updatedAt: products.updatedAt,
          })
          .from(products)
          .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
          .orderBy(desc(products.createdAt), asc(products.name)),
        db.select().from(productVariants).orderBy(asc(productVariants.sortOrder), asc(productVariants.variantName)),
        db.select().from(productPrices).orderBy(asc(productPrices.priceType), asc(productPrices.minQty)),
        db.select().from(productImages).orderBy(desc(productImages.isPrimary), asc(productImages.sortOrder)),
        db
          .select({
            productId: inventoryBalances.productId,
            totalAvailable: sql<number>`COALESCE(SUM(${inventoryBalances.quantityAvailable}), 0)`,
            totalReserved: sql<number>`COALESCE(SUM(${inventoryBalances.quantityReserved}), 0)`,
            totalIncoming: sql<number>`COALESCE(SUM(${inventoryBalances.quantityIncoming}), 0)`,
          })
          .from(inventoryBalances)
          .groupBy(inventoryBalances.productId),
      ]);

      const balMap = new Map(
        balRows.map((b) => [
          b.productId,
          {
            available: Number(b.totalAvailable ?? 0),
            reserved: Number(b.totalReserved ?? 0),
            incoming: Number(b.totalIncoming ?? 0),
          },
        ])
      );

      // Fallback count from inventoryStocks if balances wasn't populated yet
      const stockFallback = await db
        .select({
          productId: inventoryStocks.productId,
          totalAvailable: sql<number>`COALESCE(SUM(${inventoryStocks.quantityAvailable}), 0)`,
        })
        .from(inventoryStocks)
        .groupBy(inventoryStocks.productId);
      const fallbackMap = new Map(
        stockFallback.map((s) => [s.productId, Number(s.totalAvailable ?? 0)])
      );

      const varsByProd = new Map<string, typeof varRows>();
      for (const v of varRows) {
        const list = varsByProd.get(v.productId) ?? [];
        list.push(v);
        varsByProd.set(v.productId, list);
      }

      const pricesByProd = new Map<string, typeof priceRows>();
      for (const p of priceRows) {
        const list = pricesByProd.get(p.productId) ?? [];
        list.push(p);
        pricesByProd.set(p.productId, list);
      }

      const imgsByProd = new Map<string, typeof imgRows>();
      for (const img of imgRows) {
        const list = imgsByProd.get(img.productId) ?? [];
        list.push(img);
        imgsByProd.set(img.productId, list);
      }

      const defaultAffiliateRateBps = await getConfiguredDefaultAffiliateRateBps(db);

      const allItems = prodRows.map((p) => {
        const b = balMap.get(p.id);
        const avail = b ? b.available : fallbackMap.get(p.id) ?? 0;
        const pImages = imgsByProd.get(p.id) ?? [];
        const primaryImg =
          pImages.find((i) => i.isPrimary)?.imageUrl ?? pImages[0]?.imageUrl ?? p.imageUrl;
        const marginCheck = validateProductAffiliateEligibility({
          priceAmount: p.priceAmount,
          verifiedHppAmount: p.verifiedHppAmount,
          affiliateEligible: Boolean(p.affiliateEligible),
          commissionRateBps: p.commissionRateBps,
          defaultRateBps: defaultAffiliateRateBps,
        });
        return {
          ...p,
          imageUrl: primaryImg,
          isFeatured: Boolean(p.isFeatured),
          affiliateEligible: Boolean(p.affiliateEligible),
          effectiveCommissionRateBps: marginCheck.effectiveRateBps,
          expectedCommissionAmount: marginCheck.expectedCommissionAmount,
          grossMarginAmount: marginCheck.grossMarginAmount,
          netMarginAfterCommission: marginCheck.netMarginAfterCommission,
          availableStock: avail,
          reservedStock: b?.reserved ?? 0,
          incomingStock: b?.incoming ?? 0,
          variants: varsByProd.get(p.id) ?? [],
          tierPrices: pricesByProd.get(p.id) ?? [],
          images: pImages,
        };
      });

      const filtered = allItems.filter((item) => {
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (categoryId && item.categoryId !== categoryId) return false;
        if (!search) return true;
        const variantSkus = item.variants.map((v) => `${v.sku} ${v.variantName}`).join(' ');
        return `${item.name} ${item.sku ?? ''} ${item.categoryName ?? ''} ${variantSkus}`
          .toLowerCase()
          .includes(search);
      });

      const counts = {
        all: allItems.length,
        active: allItems.filter((i) => i.status === 'active').length,
        draft: allItems.filter((i) => i.status === 'draft').length,
        inactive: allItems.filter((i) => i.status === 'inactive').length,
        archived: allItems.filter((i) => i.status === 'archived').length,
        lowStock: allItems.filter((i) => i.status === 'active' && i.availableStock <= 10).length,
        affiliateEligible: allItems.filter((i) => i.affiliateEligible && i.commissionEligibilityStatus === 'eligible').length,
      };

      return res.json({ items: filtered, counts, defaultAffiliateRateBps });
    } catch (err) {
      return res.status(500).json({
        items: [],
        message: err instanceof Error ? err.message : 'Unable to load operational products.',
      });
    }
  });

  app.post('/api/operations/products', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;

    const name = String(req.body?.name ?? '').trim();
    const slug = normalizeSlug(String(req.body?.slug ?? name));
    if (name.length < 2 || !slug) {
      return res.status(400).json({ ok: false, message: 'Product name and valid slug are required.' });
    }

    const rawSku = String(req.body?.sku ?? '').trim();
    let cleanSku: string | null = null;
    if (rawSku) {
      const check = validateSkuCode(rawSku);
      if (!check.valid) {
        return res.status(400).json({ ok: false, message: check.error });
      }
      cleanSku = check.normalized;
      if (await isSkuInUse(db, cleanSku)) {
        return res.status(409).json({
          ok: false,
          message: `SKU "${cleanSku}" is already assigned to another product or variant.`,
        });
      }
    }

    const kindCheck = validatePhysicalProductKind(req.body?.productKind);
    if (!kindCheck.valid) {
      return res.status(400).json({ ok: false, message: kindCheck.error });
    }

    const statusRaw = String(req.body?.status ?? 'active').trim();
    if (!PRODUCT_STATUSES.includes(statusRaw as (typeof PRODUCT_STATUSES)[number])) {
      return res.status(400).json({ ok: false, message: 'Invalid product status.' });
    }

    const priceRaw = req.body?.priceAmount;
    const priceAmount =
      priceRaw !== null && priceRaw !== undefined && String(priceRaw).trim() !== ''
        ? Math.max(0, Math.round(Number(priceRaw)))
        : null;
    if (priceAmount !== null && !Number.isFinite(priceAmount)) {
      return res.status(400).json({ ok: false, message: 'Price must be a valid integer amount.' });
    }

    const affiliateEligible = Boolean(req.body?.affiliateEligible);
    const verifiedHppRaw = req.body?.verifiedHppAmount;
    const verifiedHppAmount =
      verifiedHppRaw !== null && verifiedHppRaw !== undefined && String(verifiedHppRaw).trim() !== ''
        ? Math.round(Number(verifiedHppRaw))
        : null;
    if (verifiedHppAmount !== null && (!Number.isFinite(verifiedHppAmount) || verifiedHppAmount < 0)) {
      return res.status(400).json({ ok: false, message: 'HPP/biaya produk harus bernilai angka >= 0.' });
    }
    const rateBpsRaw = req.body?.commissionRateBps;
    const commissionRateBps =
      rateBpsRaw !== null && rateBpsRaw !== undefined && String(rateBpsRaw).trim() !== ''
        ? Math.round(Number(rateBpsRaw))
        : null;
    const defaultAffiliateRateBps = await getConfiguredDefaultAffiliateRateBps(db);
    const marginCheck = validateProductAffiliateEligibility({
      priceAmount,
      verifiedHppAmount,
      affiliateEligible,
      commissionRateBps,
      defaultRateBps: defaultAffiliateRateBps,
    });
    if (!marginCheck.valid) {
      return res.status(400).json({ ok: false, message: marginCheck.error });
    }

    const imageUrl = String(req.body?.imageUrl ?? '').trim() || null;
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    try {
      await db.transaction(async (tx) => {
        await tx.insert(products).values({
          id,
          categoryId: String(req.body?.categoryId ?? '').trim() || null,
          slug,
          sku: cleanSku,
          name,
          shortDescription: String(req.body?.shortDescription ?? '').trim() || null,
          description: String(req.body?.description ?? '').trim() || null,
          naturalIngredients: String(req.body?.naturalIngredients ?? '').trim() || null,
          nutritionInfo: String(req.body?.nutritionInfo ?? '').trim() || null,
          verifiedBenefits: String(req.body?.verifiedBenefits ?? '').trim() || null,
          intendedUse: String(req.body?.intendedUse ?? '').trim() || null,
          packagingInfo: String(req.body?.packagingInfo ?? '').trim() || null,
          storageInstructions: String(req.body?.storageInstructions ?? '').trim() || null,
          originInfo: String(req.body?.originInfo ?? '').trim() || null,
          halalReference: String(req.body?.halalReference ?? '').trim() || null,
          unitLabel: String(req.body?.unitLabel ?? '').trim() || null,
          weightVolumeLabel: String(req.body?.weightVolumeLabel ?? '').trim() || null,
          priceAmount,
          currency: String(req.body?.currency ?? 'IDR').trim() || 'IDR',
          imageUrl,
          galleryImagesJson: null,
          status: statusRaw,
          isFeatured: Boolean(req.body?.isFeatured),
          affiliateEligible,
          commissionRateBps,
          commissionCalculationBasis:
            String(req.body?.commissionCalculationBasis ?? 'net_eligible_product_sales').trim() ||
            'net_eligible_product_sales',
          commissionEligibilityStatus: marginCheck.eligibilityStatus,
          verifiedHppAmount,
          marginReviewedByUserId: verifiedHppAmount !== null ? actor.id : null,
          marginReviewedAt: verifiedHppAmount !== null ? nowIso : null,
          archivedAt: statusRaw === 'archived' ? nowIso : null,
        });

        if (imageUrl) {
          await tx.insert(productImages).values({
            id: crypto.randomUUID(),
            productId: id,
            variantId: null,
            imageUrl,
            storagePath: imageUrl.startsWith('/uploads/') ? imageUrl : null,
            altText: name,
            isPrimary: true,
            sortOrder: 0,
          });
        }

        if (priceAmount !== null && priceAmount > 0) {
          await tx.insert(productPrices).values({
            id: crypto.randomUUID(),
            productId: id,
            variantId: null,
            variantKey: '__BASE__',
            priceType: 'retail',
            amount: priceAmount,
            currency: String(req.body?.currency ?? 'IDR').trim() || 'IDR',
            minQty: 1,
            isActive: true,
          });
        }

        const initialStockRaw = req.body?.initialStock;
        if (
          initialStockRaw !== undefined &&
          initialStockRaw !== null &&
          String(initialStockRaw).trim() !== ''
        ) {
          const qty = Math.max(0, Math.floor(Number(initialStockRaw)));
          const whId = String(req.body?.warehouseId ?? 'wh-main-central').trim() || 'wh-main-central';
          if (Number.isFinite(qty)) {
            await tx.insert(inventoryBalances).values({
              id: crypto.randomUUID(),
              productId: id,
              variantId: null,
              variantKey: '__BASE__',
              warehouseId: whId,
              quantityAvailable: qty,
              quantityReserved: 0,
              quantityIncoming: 0,
              quantityOutgoing: 0,
              reorderThreshold: Math.max(0, Math.floor(Number(req.body?.reorderThreshold ?? 10))) || 10,
            });
            await tx.insert(inventoryStocks).values({
              id: crypto.randomUUID(),
              productId: id,
              partnerProfileId: null,
              locationLabel: 'Central Warehouse',
              quantityAvailable: qty,
              quantityReserved: 0,
            });
          }
        }
      });

      await writeAuditLog(db, actor.id, 'product_created', 'products', id, { name, slug, sku: cleanSku });
      return res.status(201).json({ ok: true, id, message: 'Product created in Turso.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to save product.',
      });
    }
  });

  app.patch('/api/operations/products/:id', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const productId = String(req.params.id ?? '');

    try {
      const existingRows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
      if (existingRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Product not found.' });
      }

      const nowIso = new Date().toISOString();
      const updates: Record<string, unknown> = { updatedAt: nowIso };

      if (req.body?.productKind !== undefined) {
        const kindCheck = validatePhysicalProductKind(req.body.productKind);
        if (!kindCheck.valid) {
          return res.status(400).json({ ok: false, message: kindCheck.error });
        }
        updates.productKind = 'physical';
      }
      if (typeof req.body?.name === 'string') {
        if (req.body.name.trim().length < 2) {
          return res.status(400).json({ ok: false, message: 'Product name must be at least 2 characters.' });
        }
        updates.name = req.body.name.trim();
      }
      if (typeof req.body?.slug === 'string' && req.body.slug.trim()) {
        const cleanSlug = normalizeSlug(req.body.slug);
        if (!cleanSlug) return res.status(400).json({ ok: false, message: 'Invalid slug.' });
        updates.slug = cleanSlug;
      }
      if (req.body?.sku !== undefined) {
        const rawSku = String(req.body.sku ?? '').trim();
        if (!rawSku) {
          updates.sku = null;
        } else {
          const skuCheck = validateSkuCode(rawSku);
          if (!skuCheck.valid) return res.status(400).json({ ok: false, message: skuCheck.error });
          if (await isSkuInUse(db, skuCheck.normalized, productId)) {
            return res.status(409).json({
              ok: false,
              message: `SKU "${skuCheck.normalized}" is already assigned to another record.`,
            });
          }
          updates.sku = skuCheck.normalized;
        }
      }
      if (req.body?.categoryId !== undefined) {
        updates.categoryId = String(req.body.categoryId ?? '').trim() || null;
      }
      const optionalTextFields = [
        'shortDescription',
        'description',
        'naturalIngredients',
        'nutritionInfo',
        'verifiedBenefits',
        'intendedUse',
        'packagingInfo',
        'storageInstructions',
        'originInfo',
        'halalReference',
        'unitLabel',
        'weightVolumeLabel',
        'imageUrl',
      ] as const;
      for (const field of optionalTextFields) {
        if (req.body?.[field] !== undefined) {
          updates[field] = String(req.body[field] ?? '').trim() || null;
        }
      }
      if (req.body?.priceAmount !== undefined) {
        const raw = String(req.body.priceAmount ?? '').trim();
        updates.priceAmount = raw === '' ? null : Math.max(0, Math.round(Number(raw)));
      }
      if (typeof req.body?.status === 'string') {
        const st = req.body.status.trim();
        if (!PRODUCT_STATUSES.includes(st as (typeof PRODUCT_STATUSES)[number])) {
          return res.status(400).json({ ok: false, message: 'Invalid product status.' });
        }
        updates.status = st;
        updates.archivedAt = st === 'archived' ? nowIso : null;
      }
      if (typeof req.body?.isFeatured === 'boolean') {
        updates.isFeatured = req.body.isFeatured;
      }

      const touchesAffiliateOrMargin =
        req.body?.affiliateEligible !== undefined ||
        req.body?.verifiedHppAmount !== undefined ||
        req.body?.commissionRateBps !== undefined ||
        req.body?.commissionCalculationBasis !== undefined ||
        req.body?.priceAmount !== undefined;

      if (touchesAffiliateOrMargin) {
        const existingProd = existingRows[0];
        const nextPrice =
          updates.priceAmount !== undefined
            ? (updates.priceAmount as number | null)
            : existingProd.priceAmount;
        const nextEligible =
          typeof req.body?.affiliateEligible === 'boolean'
            ? req.body.affiliateEligible
            : Boolean(existingProd.affiliateEligible);
        const nextHpp =
          req.body?.verifiedHppAmount !== undefined
            ? req.body.verifiedHppAmount === null || String(req.body.verifiedHppAmount).trim() === ''
              ? null
              : Math.round(Number(req.body.verifiedHppAmount))
            : existingProd.verifiedHppAmount;
        if (nextHpp !== null && (!Number.isFinite(nextHpp) || nextHpp < 0)) {
          return res.status(400).json({ ok: false, message: 'HPP/biaya produk harus bernilai angka >= 0.' });
        }
        const nextRateBps =
          req.body?.commissionRateBps !== undefined
            ? req.body.commissionRateBps === null || String(req.body.commissionRateBps).trim() === ''
              ? null
              : Math.round(Number(req.body.commissionRateBps))
            : existingProd.commissionRateBps;

        const defaultAffiliateRateBps = await getConfiguredDefaultAffiliateRateBps(db);
        const marginCheck = validateProductAffiliateEligibility({
          priceAmount: nextPrice,
          verifiedHppAmount: nextHpp,
          affiliateEligible: nextEligible,
          commissionRateBps: nextRateBps,
          defaultRateBps: defaultAffiliateRateBps,
        });
        if (!marginCheck.valid) {
          return res.status(400).json({ ok: false, message: marginCheck.error });
        }

        updates.affiliateEligible = nextEligible;
        updates.verifiedHppAmount = nextHpp;
        updates.commissionRateBps = nextRateBps;
        updates.commissionEligibilityStatus = marginCheck.eligibilityStatus;
        if (typeof req.body?.commissionCalculationBasis === 'string' && req.body.commissionCalculationBasis.trim()) {
          updates.commissionCalculationBasis = req.body.commissionCalculationBasis.trim();
        }
        if (req.body?.verifiedHppAmount !== undefined && nextHpp !== null) {
          updates.marginReviewedByUserId = actor.id;
          updates.marginReviewedAt = nowIso;
        }
      }

      await db.update(products).set(updates).where(eq(products.id, productId));
      await writeAuditLog(db, actor.id, 'product_updated', 'products', productId, updates);
      return res.json({ ok: true, message: 'Product updated cleanly.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to update product.',
      });
    }
  });

  app.patch('/api/operations/products/:id/affiliate-policy', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const productId = String(req.params.id ?? '').trim();

    try {
      const existingRows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
      if (existingRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Produk tidak ditemukan.' });
      }
      const prod = existingRows[0];
      const nextEligible =
        typeof req.body?.affiliateEligible === 'boolean'
          ? req.body.affiliateEligible
          : Boolean(prod.affiliateEligible);
      const nextHpp =
        req.body?.verifiedHppAmount !== undefined
          ? req.body.verifiedHppAmount === null || String(req.body.verifiedHppAmount).trim() === ''
            ? null
            : Math.round(Number(req.body.verifiedHppAmount))
          : prod.verifiedHppAmount;
      if (nextHpp !== null && (!Number.isFinite(nextHpp) || nextHpp < 0)) {
        return res.status(400).json({ ok: false, message: 'HPP/biaya produk harus bernilai angka >= 0.' });
      }
      const nextRateBps =
        req.body?.commissionRateBps !== undefined
          ? req.body.commissionRateBps === null || String(req.body.commissionRateBps).trim() === ''
            ? null
            : Math.round(Number(req.body.commissionRateBps))
          : prod.commissionRateBps;

      const defaultAffiliateRateBps = await getConfiguredDefaultAffiliateRateBps(db);
      const marginCheck = validateProductAffiliateEligibility({
        priceAmount: prod.priceAmount,
        verifiedHppAmount: nextHpp,
        affiliateEligible: nextEligible,
        commissionRateBps: nextRateBps,
        defaultRateBps: defaultAffiliateRateBps,
      });
      if (!marginCheck.valid) {
        return res.status(400).json({ ok: false, message: marginCheck.error });
      }

      const nowIso = new Date().toISOString();
      await db
        .update(products)
        .set({
          affiliateEligible: nextEligible,
          verifiedHppAmount: nextHpp,
          commissionRateBps: nextRateBps,
          commissionCalculationBasis: 'net_eligible_product_sales',
          commissionEligibilityStatus: marginCheck.eligibilityStatus,
          marginReviewedByUserId: nextHpp !== null ? actor.id : prod.marginReviewedByUserId,
          marginReviewedAt: nextHpp !== null ? nowIso : prod.marginReviewedAt,
          updatedAt: nowIso,
        })
        .where(eq(products.id, productId));

      await writeAuditLog(db, actor.id, 'product_affiliate_policy_updated', 'products', productId, {
        affiliateEligible: nextEligible,
        verifiedHppAmount: nextHpp,
        commissionRateBps: nextRateBps,
        eligibilityStatus: marginCheck.eligibilityStatus,
        effectiveRateBps: marginCheck.effectiveRateBps,
        netMarginAfterCommission: marginCheck.netMarginAfterCommission,
      });

      return res.json({
        ok: true,
        affiliateEligible: nextEligible,
        commissionRateBps: nextRateBps,
        commissionEligibilityStatus: marginCheck.eligibilityStatus,
        verifiedHppAmount: nextHpp,
        effectiveCommissionRateBps: marginCheck.effectiveRateBps,
        expectedCommissionAmount: marginCheck.expectedCommissionAmount,
        grossMarginAmount: marginCheck.grossMarginAmount,
        netMarginAfterCommission: marginCheck.netMarginAfterCommission,
        message: nextEligible
          ? `Produk "${prod.name}" diaktifkan dalam program affiliate (${(marginCheck.effectiveRateBps / 100).toFixed(2).replace(/\.00$/, '')}%).`
          : `Kelayakan affiliate produk "${prod.name}" diperbarui (${marginCheck.eligibilityStatus}).`,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memperbarui kelayakan affiliate produk.',
      });
    }
  });

  app.post('/api/operations/products/batch', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const ids = Array.isArray(req.body?.productIds)
      ? req.body.productIds.map((id: unknown) => String(id ?? '').trim()).filter(Boolean)
      : [];
    const action = String(req.body?.action ?? '').trim();

    if (ids.length === 0) {
      return res.status(400).json({ ok: false, message: 'Select at least one product.' });
    }
    if (!['activate', 'deactivate', 'archive', 'draft'].includes(action)) {
      return res.status(400).json({ ok: false, message: 'Invalid batch action.' });
    }

    const statusMap: Record<string, string> = {
      activate: 'active',
      deactivate: 'inactive',
      archive: 'archived',
      draft: 'draft',
    };
    const nextStatus = statusMap[action];
    const nowIso = new Date().toISOString();

    try {
      for (const pid of ids) {
        await db
          .update(products)
          .set({
            status: nextStatus,
            archivedAt: nextStatus === 'archived' ? nowIso : null,
            updatedAt: nowIso,
          })
          .where(eq(products.id, pid));
      }
      await writeAuditLog(db, actor.id, `products_batch_${action}`, 'products', null, {
        count: ids.length,
        productIds: ids,
      });
      return res.json({ ok: true, message: `Updated ${ids.length} product(s) to ${nextStatus}.` });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Batch update failed.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Product Variants CRUD
  // ---------------------------------------------------------------------------
  app.post('/api/operations/products/:id/variants', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const productId = String(req.params.id ?? '');

    const variantName = String(req.body?.variantName ?? '').trim();
    const skuCheck = validateSkuCode(String(req.body?.sku ?? ''));
    if (variantName.length < 1 || !skuCheck.valid) {
      return res.status(400).json({
        ok: false,
        message: skuCheck.error ?? 'Variant name and valid unique SKU are required.',
      });
    }

    try {
      const prodRows = await db.select({ id: products.id }).from(products).where(eq(products.id, productId)).limit(1);
      if (prodRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Parent product not found.' });
      }
      if (await isSkuInUse(db, skuCheck.normalized)) {
        return res.status(409).json({
          ok: false,
          message: `Variant SKU "${skuCheck.normalized}" is already in use.`,
        });
      }

      const variantId = crypto.randomUUID();
      await db.insert(productVariants).values({
        id: variantId,
        productId,
        sku: skuCheck.normalized,
        barcode: String(req.body?.barcode ?? '').trim() || null,
        variantName,
        optionType: String(req.body?.optionType ?? '').trim() || null,
        optionValue: String(req.body?.optionValue ?? '').trim() || null,
        weightVolumeLabel: String(req.body?.weightVolumeLabel ?? '').trim() || null,
        status: String(req.body?.status ?? 'active').trim() === 'inactive' ? 'inactive' : 'active',
        sortOrder: Number(req.body?.sortOrder ?? 0) || 0,
      });

      await writeAuditLog(db, actor.id, 'variant_created', 'product_variants', variantId, {
        productId,
        sku: skuCheck.normalized,
        variantName,
      });
      return res.status(201).json({ ok: true, id: variantId, sku: skuCheck.normalized });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to create product variant.',
      });
    }
  });

  app.patch('/api/operations/variants/:variantId', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const variantId = String(req.params.variantId ?? '');

    try {
      const existing = await db.select().from(productVariants).where(eq(productVariants.id, variantId)).limit(1);
      if (existing.length === 0) {
        return res.status(404).json({ ok: false, message: 'Variant not found.' });
      }
      const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      if (typeof req.body?.variantName === 'string' && req.body.variantName.trim()) {
        updates.variantName = req.body.variantName.trim();
      }
      if (typeof req.body?.sku === 'string' && req.body.sku.trim()) {
        const skuCheck = validateSkuCode(req.body.sku);
        if (!skuCheck.valid) return res.status(400).json({ ok: false, message: skuCheck.error });
        if (await isSkuInUse(db, skuCheck.normalized, undefined, variantId)) {
          return res.status(409).json({ ok: false, message: `SKU "${skuCheck.normalized}" is already in use.` });
        }
        updates.sku = skuCheck.normalized;
      }
      if (req.body?.barcode !== undefined) updates.barcode = String(req.body.barcode ?? '').trim() || null;
      if (req.body?.optionType !== undefined) updates.optionType = String(req.body.optionType ?? '').trim() || null;
      if (req.body?.optionValue !== undefined) updates.optionValue = String(req.body.optionValue ?? '').trim() || null;
      if (req.body?.weightVolumeLabel !== undefined) updates.weightVolumeLabel = String(req.body.weightVolumeLabel ?? '').trim() || null;
      if (typeof req.body?.status === 'string') {
        const st = req.body.status.trim();
        if (['active', 'inactive', 'archived'].includes(st)) updates.status = st;
      }

      await db.update(productVariants).set(updates).where(eq(productVariants.id, variantId));
      await writeAuditLog(db, actor.id, 'variant_updated', 'product_variants', variantId, updates);
      return res.json({ ok: true, message: 'Variant updated.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to update variant.',
      });
    }
  });

  app.delete('/api/operations/variants/:variantId', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const variantId = String(req.params.variantId ?? '');
    try {
      await db.delete(productVariants).where(eq(productVariants.id, variantId));
      await writeAuditLog(db, actor.id, 'variant_deleted', 'product_variants', variantId);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to remove variant.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Secure Server-Side Product Image Upload & Gallery Management
  // ---------------------------------------------------------------------------
  app.post(
    '/api/operations/uploads/product-image',
    express.json({ limit: '7mb' }),
    canCatalog,
    async (req: AuthedRequest, res: Response) => {
      const dataUrlOrBase64 = String(req.body?.dataUrl ?? req.body?.base64 ?? '').trim();
      if (!dataUrlOrBase64) {
        return res.status(400).json({ ok: false, message: 'No image data supplied.' });
      }

      const stripped = dataUrlOrBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      let buf: Buffer;
      try {
        buf = Buffer.from(stripped, 'base64');
      } catch {
        return res.status(400).json({ ok: false, message: 'Invalid image encoding.' });
      }

      if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
        return res.status(400).json({
          ok: false,
          message: 'Product image file must be non-empty and under 5 MB.',
        });
      }

      const detected = detectImageExtension(buf);
      if (!detected) {
        return res.status(400).json({
          ok: false,
          message: 'Unsupported image format. Only PNG, JPEG, and WEBP images are permitted.',
        });
      }

      const db = getDb();
      const actor = req.authUser!;
      const result = await uploadMediaAsset({
        db,
        ownerUserId: actor.id,
        dataUrlOrBase64,
        originalFilename: typeof req.body?.originalFilename === 'string' ? req.body.originalFilename : `product.${detected.ext}`,
        declaredMime: detected.mime,
        entityType: 'product',
        entityId: typeof req.body?.entityId === 'string' ? req.body.entityId : null,
        allowLocalFallback: true,
        localSubdir: 'products',
      });

      await recordActivityEvent(db, {
        userId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleCode,
        activityType: result.ok ? 'product_image_uploaded' : 'product_image_upload_failed',
        category: 'media',
        entityType: 'media_assets',
        entityId: result.assetId ?? null,
        result: result.ok ? 'success' : 'failure',
        ipAddress: getRequestClientKey(req),
        metadata: {
          storageProvider: result.storageProvider,
          mimeType: detected.mime,
          bytes: buf.length,
        },
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({
          ok: false,
          message: result.message,
        });
      }

      return res.status(201).json({
        ok: true,
        imageUrl: result.imageUrl,
        secureUrl: result.secureUrl,
        storageProvider: result.storageProvider,
        cloudinaryConfigured: result.cloudinaryConfigured,
        storagePath: result.storagePath,
        mimeType: result.mimeType,
        fileSizeBytes: result.fileSizeBytes,
        assetId: result.assetId,
      });
    }
  );

  app.post('/api/operations/products/:id/images', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const productId = String(req.params.id ?? '');
    const imageUrl = String(req.body?.imageUrl ?? '').trim();
    const altText = String(req.body?.altText ?? '').trim() || null;
    const isPrimary = Boolean(req.body?.isPrimary);
    const variantId = String(req.body?.variantId ?? '').trim() || null;

    if (!imageUrl || !/^(https?:\/\/|\/)/i.test(imageUrl)) {
      return res.status(400).json({ ok: false, message: 'Provide a valid uploaded path or image URL.' });
    }

    try {
      const prodRows = await db.select({ id: products.id }).from(products).where(eq(products.id, productId)).limit(1);
      if (prodRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Product not found.' });
      }

      const imageId = crypto.randomUUID();
      await db.transaction(async (tx) => {
        if (isPrimary) {
          await tx
            .update(productImages)
            .set({ isPrimary: false })
            .where(eq(productImages.productId, productId));
          await tx
            .update(products)
            .set({ imageUrl, updatedAt: new Date().toISOString() })
            .where(eq(products.id, productId));
        }

        await tx.insert(productImages).values({
          id: imageId,
          productId,
          variantId,
          imageUrl,
          storagePath: req.body?.storagePath ? String(req.body.storagePath) : imageUrl.startsWith('/uploads/') ? imageUrl : null,
          mimeType: req.body?.mimeType ? String(req.body.mimeType) : null,
          fileSizeBytes: req.body?.fileSizeBytes ? Number(req.body.fileSizeBytes) : null,
          altText,
          isPrimary,
          sortOrder: Number(req.body?.sortOrder ?? 0) || 0,
        });

        const allImgs = await tx
          .select({ imageUrl: productImages.imageUrl })
          .from(productImages)
          .where(eq(productImages.productId, productId))
          .orderBy(desc(productImages.isPrimary), asc(productImages.sortOrder));
        await tx
          .update(products)
          .set({
            imageUrl: isPrimary ? imageUrl : allImgs[0]?.imageUrl ?? imageUrl,
            galleryImagesJson: JSON.stringify(allImgs.map((i) => i.imageUrl)),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(products.id, productId));
      });

      await writeAuditLog(db, actor.id, 'product_image_added', 'product_images', imageId, {
        productId,
        imageUrl,
        isPrimary,
      });
      return res.status(201).json({ ok: true, id: imageId, imageUrl });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to save product image.',
      });
    }
  });

  app.patch('/api/operations/product-images/:imageId/primary', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const imageId = String(req.params.imageId ?? '');

    try {
      const rows = await db.select().from(productImages).where(eq(productImages.id, imageId)).limit(1);
      if (rows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Product image not found.' });
      }
      const target = rows[0];

      await db.transaction(async (tx) => {
        await tx
          .update(productImages)
          .set({ isPrimary: false })
          .where(eq(productImages.productId, target.productId));
        await tx
          .update(productImages)
          .set({ isPrimary: true })
          .where(eq(productImages.id, imageId));

        const allImgs = await tx
          .select({ imageUrl: productImages.imageUrl })
          .from(productImages)
          .where(eq(productImages.productId, target.productId))
          .orderBy(desc(productImages.isPrimary), asc(productImages.sortOrder));

        await tx
          .update(products)
          .set({
            imageUrl: target.imageUrl,
            galleryImagesJson: JSON.stringify(allImgs.map((i) => i.imageUrl)),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(products.id, target.productId));
      });

      await writeAuditLog(db, actor.id, 'product_primary_image_changed', 'product_images', imageId);
      return res.json({ ok: true, message: 'Primary product image updated.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to set primary image.',
      });
    }
  });

  app.delete('/api/operations/product-images/:imageId', canCatalog, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const imageId = String(req.params.imageId ?? '');

    try {
      const rows = await db.select().from(productImages).where(eq(productImages.id, imageId)).limit(1);
      if (rows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Product image not found.' });
      }
      const img = rows[0];

      await db.transaction(async (tx) => {
        await tx.delete(productImages).where(eq(productImages.id, imageId));
        const remaining = await tx
          .select()
          .from(productImages)
          .where(eq(productImages.productId, img.productId))
          .orderBy(desc(productImages.isPrimary), asc(productImages.sortOrder));

        const nextPrimary = remaining[0]?.imageUrl ?? null;
        if (remaining.length > 0 && !remaining.some((r) => r.isPrimary)) {
          await tx
            .update(productImages)
            .set({ isPrimary: true })
            .where(eq(productImages.id, remaining[0].id));
        }

        await tx
          .update(products)
          .set({
            imageUrl: nextPrimary,
            galleryImagesJson: remaining.length > 0 ? JSON.stringify(remaining.map((r) => r.imageUrl)) : null,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(products.id, img.productId));
      });

      await writeAuditLog(db, actor.id, 'product_image_deleted', 'product_images', imageId);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to delete product image.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Tiered Product Pricing Structure (explicit configuration, zero invented defaults)
  // ---------------------------------------------------------------------------
  app.put('/api/operations/products/:id/prices', canPricing, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const productId = String(req.params.id ?? '');

    const priceType = String(req.body?.priceType ?? '').trim() as PriceTierType;
    const variantId = req.body?.variantId ? String(req.body.variantId).trim() : null;
    const variantKey = variantId || '__BASE__';
    const amount = Math.round(Number(req.body?.amount ?? -1));
    const minQty = Math.max(1, Math.floor(Number(req.body?.minQty ?? 1)) || 1);
    const currency = String(req.body?.currency ?? 'IDR').trim() || 'IDR';
    const isActive = req.body?.isActive !== false;

    if (!PRICE_TIER_TYPES.includes(priceType)) {
      return res.status(400).json({ ok: false, message: 'Invalid pricing tier type.' });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ ok: false, message: 'Price amount must be greater than zero.' });
    }

    try {
      const existing = await db
        .select({ id: productPrices.id })
        .from(productPrices)
        .where(
          and(
            eq(productPrices.productId, productId),
            eq(productPrices.variantKey, variantKey),
            eq(productPrices.priceType, priceType),
            eq(productPrices.minQty, minQty)
          )
        )
        .limit(1);

      const nowIso = new Date().toISOString();
      let priceId: string;

      if (existing.length > 0) {
        priceId = existing[0].id;
        await db
          .update(productPrices)
          .set({ amount, currency, isActive, updatedAt: nowIso })
          .where(eq(productPrices.id, priceId));
      } else {
        priceId = crypto.randomUUID();
        await db.insert(productPrices).values({
          id: priceId,
          productId,
          variantId,
          variantKey,
          priceType,
          amount,
          currency,
          minQty,
          isActive,
        });
      }

      // Sync retail base price onto products.priceAmount when configuring base retail minQty=1
      if (!variantId && priceType === 'retail' && minQty === 1 && isActive) {
        await db
          .update(products)
          .set({ priceAmount: amount, currency, updatedAt: nowIso })
          .where(eq(products.id, productId));
      }

      await writeAuditLog(db, actor.id, 'product_tier_price_saved', 'product_prices', priceId, {
        productId,
        variantId,
        priceType,
        amount,
        minQty,
      });

      return res.json({ ok: true, id: priceId, message: 'Pricing tier saved to Turso.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to save pricing tier.',
      });
    }
  });

  app.delete('/api/operations/product-prices/:priceId', canPricing, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const priceId = String(req.params.priceId ?? '');
    try {
      await db.delete(productPrices).where(eq(productPrices.id, priceId));
      await writeAuditLog(db, actor.id, 'product_tier_price_deleted', 'product_prices', priceId);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to delete pricing rule.',
      });
    }
  });
}
