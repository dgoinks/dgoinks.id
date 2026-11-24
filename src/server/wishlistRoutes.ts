import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  inventoryBalances,
  inventoryStocks,
  productCategories,
  productPrices,
  products,
  productVariants,
  wishlistItems,
} from '../db/schema';
import type { WishlistItemRecord } from '../shared/commerce';
import { resolveEffectiveUnitPrice } from '../shared/operations';
import {
  type AuthedRequest,
  requireAuth,
  requireSameOriginForCookieMutation,
  writeAuditLog,
} from './stage2Routes';

export function registerWishlistRoutes(app: Express) {
  // List all wishlist items saved by the authenticated user
  app.get('/api/wishlist', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    try {
      const savedRows = await db
        .select()
        .from(wishlistItems)
        .where(eq(wishlistItems.userId, user.id))
        .orderBy(desc(wishlistItems.createdAt));

      if (savedRows.length === 0) {
        return res.json({ ok: true, items: [] });
      }

      const productIds = Array.from(new Set(savedRows.map((r) => r.productId)));

      const [prodRows, catRows, variantRows, priceRows, balanceRows, legacyStockRows] =
        await Promise.all([
          db.select().from(products).where(inArray(products.id, productIds)),
          db.select().from(productCategories),
          db.select().from(productVariants).where(inArray(productVariants.productId, productIds)),
          db.select().from(productPrices).where(inArray(productPrices.productId, productIds)),
          db.select().from(inventoryBalances).where(inArray(inventoryBalances.productId, productIds)),
          db
            .select()
            .from(inventoryStocks)
            .where(and(inArray(inventoryStocks.productId, productIds), isNull(inventoryStocks.partnerProfileId))),
        ]);

      const productMap = new Map(prodRows.map((p) => [p.id, p]));
      const categoryMap = new Map(catRows.map((c) => [c.id, c.name]));
      const variantMap = new Map(variantRows.map((v) => [v.id, v]));
      const pricesByProduct = new Map<string, typeof priceRows>();
      for (const p of priceRows) {
        const list = pricesByProduct.get(p.productId) ?? [];
        list.push(p);
        pricesByProduct.set(p.productId, list);
      }

      const legacyStockByProd = new Map(legacyStockRows.map((s) => [s.productId, s.quantityAvailable]));
      const balanceByProdVar = new Map<string, number>();
      const totalProdBalance = new Map<string, number>();
      for (const bal of balanceRows) {
        const key = `${bal.productId}:${bal.variantKey}`;
        balanceByProdVar.set(key, (balanceByProdVar.get(key) ?? 0) + Number(bal.quantityAvailable ?? 0));
        totalProdBalance.set(
          bal.productId,
          (totalProdBalance.get(bal.productId) ?? 0) + Number(bal.quantityAvailable ?? 0)
        );
      }

      const isApprovedPartner = user.partnerProfile?.verificationStatus === 'approved';

      const items: WishlistItemRecord[] = [];
      for (const saved of savedRows) {
        const product = productMap.get(saved.productId);
        if (!product) continue;

        const variant = saved.variantId ? variantMap.get(saved.variantId) ?? null : null;
        const pricing = resolveEffectiveUnitPrice({
          fallbackBasePrice: product.priceAmount,
          fallbackCurrency: product.currency,
          tierPrices: pricesByProduct.get(product.id) ?? [],
          variantId: variant?.id ?? null,
          buyerRoleCode: user.roleCode,
          isApprovedPartner,
          quantity: 1,
        });

        const balKey = `${product.id}:${variant?.id ?? '__BASE__'}`;
        let availableStock = 0;
        if (balanceByProdVar.has(balKey)) {
          availableStock = balanceByProdVar.get(balKey) ?? 0;
        } else if (totalProdBalance.has(product.id)) {
          availableStock = totalProdBalance.get(product.id) ?? 0;
        } else {
          availableStock = legacyStockByProd.get(product.id) ?? 0;
        }

        items.push({
          id: saved.id,
          productId: product.id,
          variantId: variant?.id ?? null,
          variantName: variant?.variantName ?? null,
          variantSku: variant?.sku ?? null,
          sku: variant?.sku ?? product.sku ?? null,
          slug: product.slug,
          name: product.name,
          shortDescription: product.shortDescription,
          categoryName: product.categoryId ? categoryMap.get(product.categoryId) ?? null : null,
          unitLabel: variant?.weightVolumeLabel ?? product.unitLabel ?? null,
          imageUrl: product.imageUrl ?? null,
          status: product.status,
          priceAmount: pricing.priceAmount,
          currency: pricing.currency,
          resolvedTier: pricing.resolvedTier,
          availableStock,
          createdAt: saved.createdAt,
        });
      }

      return res.json({ ok: true, items });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        items: [],
        message: err instanceof Error ? err.message : 'Unable to load saved wishlist items.',
      });
    }
  });

  // Save a product (and optional variant) to the authenticated user's wishlist
  app.post(
    '/api/wishlist',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const productId = String(req.body?.productId ?? '').trim();
      const rawVariantId = req.body?.variantId ? String(req.body.variantId).trim() : '';

      if (!productId) {
        return res.status(400).json({ ok: false, message: 'Product ID is required.' });
      }

      try {
        const prodRows = await db
          .select({ id: products.id, name: products.name, status: products.status })
          .from(products)
          .where(eq(products.id, productId))
          .limit(1);

        if (prodRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Product not found.' });
        }

        let variantId: string | null = null;
        if (rawVariantId) {
          const varRows = await db
            .select({ id: productVariants.id })
            .from(productVariants)
            .where(and(eq(productVariants.id, rawVariantId), eq(productVariants.productId, productId)))
            .limit(1);
          if (varRows.length === 0) {
            return res.status(400).json({
              ok: false,
              message: 'Selected product variant does not match this product.',
            });
          }
          variantId = varRows[0].id;
        }

        const variantKey = variantId ?? '__BASE__';

        const existing = await db
          .select({ id: wishlistItems.id, createdAt: wishlistItems.createdAt })
          .from(wishlistItems)
          .where(
            and(
              eq(wishlistItems.userId, user.id),
              eq(wishlistItems.productId, productId),
              eq(wishlistItems.variantKey, variantKey)
            )
          )
          .limit(1);

        if (existing.length > 0) {
          return res.status(200).json({
            ok: true,
            alreadySaved: true,
            id: existing[0].id,
            productId,
            variantId,
            message: `${prodRows[0].name} is already in your saved wishlist.`,
          });
        }

        const id = crypto.randomUUID();
        await db.insert(wishlistItems).values({
          id,
          userId: user.id,
          productId,
          variantId,
          variantKey,
        });

        await writeAuditLog(db, user.id, 'wishlist_item_added', 'wishlist_items', id, {
          productId,
          variantId,
        });

        return res.status(201).json({
          ok: true,
          id,
          productId,
          variantId,
          message: `${prodRows[0].name} saved to your wishlist.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to save product to wishlist.',
        });
      }
    }
  );

  // Remove a saved item from the authenticated user's wishlist
  app.delete(
    '/api/wishlist/:productId',
    requireSameOriginForCookieMutation,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const productId = String(req.params.productId ?? '').trim();
      const variantId = req.query.variantId ? String(req.query.variantId).trim() : null;
      const removeAllVariants = req.query.all === '1';

      if (!productId) {
        return res.status(400).json({ ok: false, message: 'Product ID is required.' });
      }

      try {
        const whereCondition = removeAllVariants
          ? and(eq(wishlistItems.userId, user.id), eq(wishlistItems.productId, productId))
          : variantId
            ? and(
                eq(wishlistItems.userId, user.id),
                eq(wishlistItems.productId, productId),
                eq(wishlistItems.variantKey, variantId)
              )
            : and(
                eq(wishlistItems.userId, user.id),
                eq(wishlistItems.productId, productId),
                eq(wishlistItems.variantKey, '__BASE__')
              );

        const result = await db.delete(wishlistItems).where(whereCondition);

        await writeAuditLog(db, user.id, 'wishlist_item_removed', 'wishlist_items', productId, {
          variantId,
          removeAllVariants,
        });

        return res.json({
          ok: true,
          removed: (result.rowsAffected ?? 0) > 0,
          message: 'Removed from your wishlist.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to remove wishlist item.',
        });
      }
    }
  );
}
