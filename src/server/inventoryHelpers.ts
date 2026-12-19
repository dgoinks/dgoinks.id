import crypto from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  hubStockExtensions,
  inventoryBalances,
  inventoryMovements,
  inventoryStocks,
  products,
  stockReservations,
  warehouses,
} from '../db/schema';
import { resolveStockOwnerFromWarehouse } from '../shared/resellerHybrid';
import { emitAdminNotification } from './enterpriseNotifications';
import { createAndQueueBusinessNotification } from './notificationEngine';
import type { DbInstance } from './stage2Routes';

export type DbTx = Parameters<Parameters<DbInstance['transaction']>[0]>[0];

export async function upsertBalanceAndSyncLegacyStock(
  tx: DbTx,
  params: {
    productId: string;
    variantId: string | null;
    warehouseId: string;
    availableDelta?: number;
    reservedDelta?: number;
    incomingDelta?: number;
    outgoingDelta?: number;
    damagedDelta?: number;
    expiredDelta?: number;
    reorderThreshold?: number;
  }
): Promise<{ beforeAvailable: number; afterAvailable: number }> {
  const variantKey = params.variantId || '__BASE__';
  const existing = await tx
    .select()
    .from(inventoryBalances)
    .where(
      and(
        eq(inventoryBalances.productId, params.productId),
        eq(inventoryBalances.variantKey, variantKey),
        eq(inventoryBalances.warehouseId, params.warehouseId)
      )
    )
    .limit(1);

  const nowIso = new Date().toISOString();
  const availDelta = params.availableDelta ?? 0;
  const resDelta = params.reservedDelta ?? 0;
  const incDelta = params.incomingDelta ?? 0;
  const outDelta = params.outgoingDelta ?? 0;
  const dmgDelta = params.damagedDelta ?? 0;
  const expDelta = params.expiredDelta ?? 0;

  let beforeAvailable = 0;
  let afterAvailable = 0;

  if (existing.length === 0) {
    if (availDelta < 0) {
      throw new Error(
        'Insufficient available stock for this operation. Negative stock is prohibited.'
      );
    }
    afterAvailable = availDelta;
    await tx.insert(inventoryBalances).values({
      id: crypto.randomUUID(),
      productId: params.productId,
      variantId: params.variantId,
      variantKey,
      warehouseId: params.warehouseId,
      quantityAvailable: Math.max(0, availDelta),
      quantityReserved: Math.max(0, resDelta),
      quantityIncoming: Math.max(0, incDelta),
      quantityOutgoing: Math.max(0, outDelta),
      quantityDamaged: Math.max(0, dmgDelta),
      quantityExpired: Math.max(0, expDelta),
      reorderThreshold: params.reorderThreshold ?? 10,
      updatedAt: nowIso,
    });
  } else {
    const row = existing[0];
    beforeAvailable = row.quantityAvailable;
    if (availDelta < 0 && row.quantityAvailable + availDelta < 0) {
      throw new Error(
        `Insufficient available stock (${beforeAvailable} available, attempted deduction ${Math.abs(availDelta)}). Negative stock is prohibited.`
      );
    }

    const updateConditions = [eq(inventoryBalances.id, row.id)];
    if (availDelta < 0) {
      updateConditions.push(sql`${inventoryBalances.quantityAvailable} + ${availDelta} >= 0`);
    }
    if (resDelta < 0) {
      updateConditions.push(sql`${inventoryBalances.quantityReserved} + ${resDelta} >= 0`);
    }

    const updateRes = await tx
      .update(inventoryBalances)
      .set({
        quantityAvailable: sql`${inventoryBalances.quantityAvailable} + ${availDelta}`,
        quantityReserved: sql`MAX(0, ${inventoryBalances.quantityReserved} + ${resDelta})`,
        quantityIncoming: sql`MAX(0, ${inventoryBalances.quantityIncoming} + ${incDelta})`,
        quantityOutgoing: sql`MAX(0, ${inventoryBalances.quantityOutgoing} + ${outDelta})`,
        quantityDamaged: sql`MAX(0, COALESCE(${inventoryBalances.quantityDamaged}, 0) + ${dmgDelta})`,
        quantityExpired: sql`MAX(0, COALESCE(${inventoryBalances.quantityExpired}, 0) + ${expDelta})`,
        reorderThreshold: params.reorderThreshold ?? row.reorderThreshold,
        updatedAt: nowIso,
      })
      .where(and(...updateConditions));

    if (updateRes.rowsAffected === 0) {
      throw new Error(
        'Insufficient available stock due to concurrent checkout. Negative stock is prohibited.'
      );
    }

    const [updatedRow] = await tx
      .select({ quantityAvailable: inventoryBalances.quantityAvailable })
      .from(inventoryBalances)
      .where(eq(inventoryBalances.id, row.id))
      .limit(1);
    afterAvailable = updatedRow?.quantityAvailable ?? Math.max(0, beforeAvailable + availDelta);
  }

  // Keep inventory_stocks synchronized for company/Hub/distributor storefront checkout
  // Private reseller-owned warehouses stay strictly isolated in inventory_balances
  const whRows = await tx
    .select({
      id: warehouses.id,
      name: warehouses.name,
      warehouseType: warehouses.warehouseType,
      partnerProfileId: warehouses.partnerProfileId,
    })
    .from(warehouses)
    .where(eq(warehouses.id, params.warehouseId))
    .limit(1);

  if (whRows.length > 0 && whRows[0].warehouseType !== 'reseller') {
    const wh = whRows[0];
    const totalProdRows = await tx
      .select({
        avail: sql<number>`COALESCE(SUM(${inventoryBalances.quantityAvailable}), 0)`,
        resv: sql<number>`COALESCE(SUM(${inventoryBalances.quantityReserved}), 0)`,
      })
      .from(inventoryBalances)
      .where(
        and(
          eq(inventoryBalances.productId, params.productId),
          eq(inventoryBalances.warehouseId, params.warehouseId)
        )
      );

    const totalAvail = Number(totalProdRows[0]?.avail ?? 0);
    const totalResv = Number(totalProdRows[0]?.resv ?? 0);
    const locLabel = wh.partnerProfileId ? wh.name : 'Central Warehouse';

    const stockRows = await tx
      .select({ id: inventoryStocks.id })
      .from(inventoryStocks)
      .where(
        and(
          eq(inventoryStocks.productId, params.productId),
          eq(inventoryStocks.locationLabel, locLabel)
        )
      )
      .limit(1);

    if (stockRows.length > 0) {
      await tx
        .update(inventoryStocks)
        .set({
          quantityAvailable: totalAvail,
          quantityReserved: totalResv,
          updatedAt: nowIso,
        })
        .where(eq(inventoryStocks.id, stockRows[0].id));
    } else {
      await tx.insert(inventoryStocks).values({
        id: crypto.randomUUID(),
        productId: params.productId,
        partnerProfileId: wh.partnerProfileId,
        locationLabel: locLabel,
        quantityAvailable: totalAvail,
        quantityReserved: totalResv,
        updatedAt: nowIso,
      });
    }
  }

  return { beforeAvailable, afterAvailable };
}

export async function ensureResellerWarehouse(
  txOrDb: DbTx | DbInstance,
  partner: {
    id: string;
    partnerCode: string;
    businessName: string;
    contactPerson: string;
    phoneWhatsapp: string;
    cityProvince: string;
    publicAddress?: string | null;
  }
): Promise<{
  id: string;
  code: string;
  name: string;
  warehouseType: string;
  partnerProfileId: string | null;
  cityProvince: string;
}> {
  const existing = await txOrDb
    .select({
      id: warehouses.id,
      code: warehouses.code,
      name: warehouses.name,
      warehouseType: warehouses.warehouseType,
      partnerProfileId: warehouses.partnerProfileId,
      cityProvince: warehouses.cityProvince,
    })
    .from(warehouses)
    .where(
      and(
        eq(warehouses.partnerProfileId, partner.id),
        eq(warehouses.warehouseType, 'reseller')
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  const sanitizedCode = partner.partnerCode.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
  const whCode = `WH-RSL-${sanitizedCode || crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const whId = `wh-rsl-${partner.id}`;
  const whName = `${partner.businessName} — Own Stock`;

  await txOrDb
    .insert(warehouses)
    .values({
      id: whId,
      code: whCode,
      name: whName,
      warehouseType: 'reseller',
      partnerProfileId: partner.id,
      address: partner.publicAddress || partner.cityProvince,
      cityProvince: partner.cityProvince,
      contactPerson: partner.contactPerson,
      phone: partner.phoneWhatsapp,
      status: 'active',
    })
    .onConflictDoNothing();

  const created = await txOrDb
    .select({
      id: warehouses.id,
      code: warehouses.code,
      name: warehouses.name,
      warehouseType: warehouses.warehouseType,
      partnerProfileId: warehouses.partnerProfileId,
      cityProvince: warehouses.cityProvince,
    })
    .from(warehouses)
    .where(eq(warehouses.id, whId))
    .limit(1);

  if (created.length > 0) {
    return created[0];
  }

  // Fallback query by partnerProfileId + warehouseType in case id collided with pre-existing row
  const fallback = await txOrDb
    .select({
      id: warehouses.id,
      code: warehouses.code,
      name: warehouses.name,
      warehouseType: warehouses.warehouseType,
      partnerProfileId: warehouses.partnerProfileId,
      cityProvince: warehouses.cityProvince,
    })
    .from(warehouses)
    .where(
      and(
        eq(warehouses.partnerProfileId, partner.id),
        eq(warehouses.warehouseType, 'reseller')
      )
    )
    .limit(1);

  return fallback[0];
}

export async function ensureHubWarehouse(
  txOrDb: DbTx | DbInstance,
  partner: {
    id: string;
    partnerCode: string;
    businessName: string;
    contactPerson: string;
    phoneWhatsapp: string;
    cityProvince: string;
    publicAddress?: string | null;
  }
): Promise<{
  id: string;
  code: string;
  name: string;
  warehouseType: string;
  partnerProfileId: string | null;
  cityProvince: string;
}> {
  const existing = await txOrDb
    .select({
      id: warehouses.id,
      code: warehouses.code,
      name: warehouses.name,
      warehouseType: warehouses.warehouseType,
      partnerProfileId: warehouses.partnerProfileId,
      cityProvince: warehouses.cityProvince,
    })
    .from(warehouses)
    .where(
      and(
        eq(warehouses.partnerProfileId, partner.id),
        eq(warehouses.warehouseType, 'dgoinks_hub')
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  const sanitizedCode = partner.partnerCode.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
  const whCode = `WH-HUB-${sanitizedCode || crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const whId = `wh-hub-${partner.id}`;
  const whName = `${partner.businessName} — DGOINKS Hub`;

  await txOrDb
    .insert(warehouses)
    .values({
      id: whId,
      code: whCode,
      name: whName,
      warehouseType: 'dgoinks_hub',
      partnerProfileId: partner.id,
      address: partner.publicAddress || partner.cityProvince,
      cityProvince: partner.cityProvince,
      contactPerson: partner.contactPerson,
      phone: partner.phoneWhatsapp,
      status: 'active',
    })
    .onConflictDoNothing();

  const created = await txOrDb
    .select({
      id: warehouses.id,
      code: warehouses.code,
      name: warehouses.name,
      warehouseType: warehouses.warehouseType,
      partnerProfileId: warehouses.partnerProfileId,
      cityProvince: warehouses.cityProvince,
    })
    .from(warehouses)
    .where(eq(warehouses.id, whId))
    .limit(1);

  if (created.length > 0) {
    return created[0];
  }

  const fallback = await txOrDb
    .select({
      id: warehouses.id,
      code: warehouses.code,
      name: warehouses.name,
      warehouseType: warehouses.warehouseType,
      partnerProfileId: warehouses.partnerProfileId,
      cityProvince: warehouses.cityProvince,
    })
    .from(warehouses)
    .where(
      and(
        eq(warehouses.partnerProfileId, partner.id),
        eq(warehouses.warehouseType, 'dgoinks_hub')
      )
    )
    .limit(1);

  return fallback[0];
}

export async function getWarehouseOwnerMeta(
  txOrDb: DbTx | DbInstance,
  warehouseId: string
): Promise<{ stockOwnerType: string; stockOwnerPartnerId: string | null }> {
  const rows = await txOrDb
    .select({
      warehouseType: warehouses.warehouseType,
      partnerProfileId: warehouses.partnerProfileId,
    })
    .from(warehouses)
    .where(eq(warehouses.id, warehouseId))
    .limit(1);

  if (rows.length === 0) {
    return { stockOwnerType: 'company', stockOwnerPartnerId: null };
  }
  return resolveStockOwnerFromWarehouse(rows[0]);
}

export async function releaseOrderStockReservationsTx(
  tx: DbTx,
  params: {
    orderId: string;
    orderNumber: string;
    fallbackWarehouseId: string;
    items: Array<{ productId: string; variantId: string | null; quantity: number; fulfillmentWarehouseId?: string | null }>;
    actorUserId: string | null;
    reason?: string;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const activeReservations = await tx
    .select()
    .from(stockReservations)
    .where(and(eq(stockReservations.orderId, params.orderId), eq(stockReservations.status, 'active')));

  const entries =
    activeReservations.length > 0
      ? activeReservations.map((r) => ({
          productId: r.productId,
          variantId: r.variantId,
          warehouseId: r.warehouseId,
          quantity: r.quantityReserved,
        }))
      : params.items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          warehouseId: item.fulfillmentWarehouseId || params.fallbackWarehouseId,
          quantity: item.quantity,
        }));

  for (const entry of entries) {
    const ownerMeta = await getWarehouseOwnerMeta(tx, entry.warehouseId);
    const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
      productId: entry.productId,
      variantId: entry.variantId,
      warehouseId: entry.warehouseId,
      availableDelta: entry.quantity,
      reservedDelta: -entry.quantity,
    });

    await tx.insert(inventoryMovements).values({
      id: crypto.randomUUID(),
      productId: entry.productId,
      variantId: entry.variantId,
      warehouseId: entry.warehouseId,
      movementType: 'adjustment_increase',
      quantityDelta: entry.quantity,
      quantityBefore: beforeAvailable,
      quantityAfter: afterAvailable,
      referenceType: 'order',
      referenceId: params.orderId,
      stockOwnerType: ownerMeta.stockOwnerType,
      stockOwnerPartnerId: ownerMeta.stockOwnerPartnerId,
      reason:
        params.reason ||
        `Released reserved stock upon order ${params.orderNumber} cancellation`,
      actorUserId: params.actorUserId,
    });
  }

  await tx
    .update(stockReservations)
    .set({ status: 'released', updatedAt: nowIso })
    .where(and(eq(stockReservations.orderId, params.orderId), eq(stockReservations.status, 'active')));
}

export async function commitOrderStockReservationsTx(
  tx: DbTx,
  params: {
    orderId: string;
    fallbackWarehouseId: string;
    items: Array<{ productId: string; variantId: string | null; quantity: number; fulfillmentWarehouseId?: string | null }>;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const activeReservations = await tx
    .select()
    .from(stockReservations)
    .where(and(eq(stockReservations.orderId, params.orderId), eq(stockReservations.status, 'active')));

  const entries =
    activeReservations.length > 0
      ? activeReservations.map((r) => ({
          productId: r.productId,
          variantId: r.variantId,
          warehouseId: r.warehouseId,
          quantity: r.quantityReserved,
        }))
      : params.items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          warehouseId: item.fulfillmentWarehouseId || params.fallbackWarehouseId,
          quantity: item.quantity,
        }));

  for (const entry of entries) {
    await upsertBalanceAndSyncLegacyStock(tx, {
      productId: entry.productId,
      variantId: entry.variantId,
      warehouseId: entry.warehouseId,
      reservedDelta: -entry.quantity,
    });
  }

  await tx
    .update(stockReservations)
    .set({ status: 'committed', updatedAt: nowIso })
    .where(and(eq(stockReservations.orderId, params.orderId), eq(stockReservations.status, 'active')));
}

export async function checkAndNotifyHubLowStock(
  db: DbInstance,
  params: {
    warehouseId: string;
    hubPartnerId: string;
    hubOwnerUserId: string | null | undefined;
    hubName: string;
    items: Array<{ productId: string; variantId?: string | null; productName?: string | null }>;
    actorUserId?: string | null;
  }
): Promise<number> {
  if (!params.warehouseId || params.items.length === 0) return 0;
  const productIds = Array.from(new Set(params.items.map((i) => i.productId).filter(Boolean)));
  if (productIds.length === 0) return 0;

  const [balRows, extRows, prodRows] = await Promise.all([
    db
      .select()
      .from(inventoryBalances)
      .where(
        and(
          eq(inventoryBalances.warehouseId, params.warehouseId),
          inArray(inventoryBalances.productId, productIds)
        )
      ),
    db
      .select()
      .from(hubStockExtensions)
      .where(
        and(
          eq(hubStockExtensions.warehouseId, params.warehouseId),
          inArray(hubStockExtensions.productId, productIds)
        )
      ),
    db
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(inArray(products.id, productIds)),
  ]);

  const extMap = new Map(extRows.map((e) => [`${e.productId}::${e.variantKey}`, e]));
  const prodNameMap = new Map(prodRows.map((p) => [p.id, p.name]));
  const todayKey = new Date().toISOString().slice(0, 10);
  let alerted = 0;

  for (const item of params.items) {
    const vKey = item.variantId || '__BASE__';
    const bal = balRows.find((b) => b.productId === item.productId && b.variantKey === vKey);
    if (!bal) continue;
    const ext = extMap.get(`${item.productId}::${vKey}`);
    const threshold = ext?.minStockThreshold ?? bal.reorderThreshold ?? 5;
    if (bal.quantityAvailable > threshold) continue;

    const pName = item.productName || prodNameMap.get(item.productId) || item.productId;
    alerted += 1;

    if (params.hubOwnerUserId) {
      await createAndQueueBusinessNotification(db, {
        recipientUserId: params.hubOwnerUserId,
        category: 'inventory',
        messageGroup: 'operational',
        notificationType: 'hub_low_stock',
        title: `Stok Menipis: ${pName}`,
        message: `Stok tersedia ${pName} di ${params.hubName} tersisa ${bal.quantityAvailable} unit (batas minimum ${threshold} unit). Segera ajukan Pengadaan Stok ke Pusat.`,
        relatedEntityType: 'inventory_balances',
        relatedRecordId: bal.id,
        priority: 'high',
        idempotencyKey: `hub_low_stock:${params.hubPartnerId}:${item.productId}:${vKey}:${todayKey}`,
      }).catch(() => undefined);
    }

    await emitAdminNotification(db, {
      category: 'low_stock',
      title: `Stok Menipis di ${params.hubName}`,
      message: `${params.hubName}: stok ${pName} tersisa ${bal.quantityAvailable} unit (min ${threshold}).`,
      severity: 'warning',
      targetEntity: 'inventory_balances',
      targetId: bal.id,
      createdByUserId: params.actorUserId ?? null,
    }).catch(() => undefined);
  }

  return alerted;
}
