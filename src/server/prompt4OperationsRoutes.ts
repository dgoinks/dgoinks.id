import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  fulfillments,
  goodsReceiptItems,
  goodsReceipts,
  hubStockExtensions,
  inventoryBalances,
  inventoryMovements,
  inventoryStocks,
  orderItems,
  orders,
  orderStatusHistory,
  partnerProfiles,
  payments,
  productCategories,
  products,
  productVariants,
  purchaseOrderItems,
  purchaseOrders,
  returnItems,
  returns,
  stockOpnameItems,
  stockOpnames,
  stockReservations,
  stockTransferItems,
  stockTransfers,
  suppliers,
  users,
  warehouseUsers,
  warehouses,
} from '../db/schema';
import {
  getAllowedNextOrderStatuses,
  isStockCommittedStatus,
  isStockReservedStatus,
  normalizeOrderLookupInput,
  type OrderStatus,
} from '../shared/commerce';
import {
  applyInventoryAdjustment,
  canTransitionFulfillmentStatus,
  canTransitionPurchaseOrderStatus,
  canTransitionReturnStatus,
  canTransitionTransferStatus,
  computePoStatusAfterReceipt,
  generateOperationalCode,
  hasOperationalCapability,
  INVENTORY_MOVEMENT_TYPES,
  normalizeSkuCode,
  validateSupplierInput,
  validateWarehouseInput,
  type FulfillmentStatus,
  type InventoryMovementType,
  type PurchaseOrderStatus,
  type ReturnStatus,
  type StockTransferStatus,
} from '../shared/operations';
import { requireCapability } from './rbac';
import {
  type AuthedRequest,
  type DbInstance,
  requireAuth,
  resolveSessionUser,
  writeAuditLog,
} from './stage2Routes';
import { emitAdminNotification } from './enterpriseNotifications';
import {
  createAndQueueBusinessNotification,
  notifyAdminsDirectInAppOnly,
} from './notificationEngine';
import {
  adjustOrderCommissionsOnReturn,
  autoApproveCommissionOnOrderDelivered,
  cancelOrReverseOrderCommissions,
  evaluateAndRecordOrderCommissions,
} from './prompt6FinanceRoutes';
import {
  commitOrderStockReservationsTx,
  getWarehouseOwnerMeta,
  releaseOrderStockReservationsTx,
  upsertBalanceAndSyncLegacyStock,
} from './inventoryHelpers';

async function resolveWarehousePartnerUserMap(
  db: DbInstance,
  warehouseIds: string[]
): Promise<Map<string, { warehouseName: string; partnerUserId: string | null }>> {
  const uniqueIds = [...new Set(warehouseIds.filter(Boolean))];
  const map = new Map<string, { warehouseName: string; partnerUserId: string | null }>();
  if (uniqueIds.length === 0) return map;

  const whRows = await db
    .select({
      id: warehouses.id,
      name: warehouses.name,
      partnerProfileId: warehouses.partnerProfileId,
    })
    .from(warehouses)
    .where(inArray(warehouses.id, uniqueIds));

  const partnerIds = whRows.map((w) => w.partnerProfileId).filter((id): id is string => Boolean(id));
  const partnerUserByProfile = new Map<string, string>();
  if (partnerIds.length > 0) {
    const pRows = await db
      .select({ id: partnerProfiles.id, userId: partnerProfiles.userId })
      .from(partnerProfiles)
      .where(inArray(partnerProfiles.id, partnerIds));
    for (const p of pRows) {
      partnerUserByProfile.set(p.id, p.userId);
    }
  }

  for (const w of whRows) {
    map.set(w.id, {
      warehouseName: w.name,
      partnerUserId: w.partnerProfileId ? partnerUserByProfile.get(w.partnerProfileId) ?? null : null,
    });
  }
  return map;
}

export function registerPrompt4OperationsRoutes(app: Express) {
  const canDashboard = requireCapability('operations.dashboard.read');
  const canSuppliers = requireCapability('suppliers.manage');
  const canWarehouses = requireCapability('warehouses.manage');
  const canInventory = requireCapability('inventory.adjust');
  const canTransfers = requireCapability('transfers.manage');
  const canPo = requireCapability('purchase_orders.manage');
  const canOrders = requireCapability('orders.manage');
  const canPayments = requireCapability('payments.verify');
  const canFulfillment = requireCapability('fulfillments.manage');
  const canReturns = requireCapability('returns.manage');

  // ---------------------------------------------------------------------------
  // 1. Operational Dashboard & Inventory/Sales Reporting
  // ---------------------------------------------------------------------------
  app.get('/api/operations/dashboard', canDashboard, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const warehouseFilter = typeof req.query.warehouseId === 'string' ? req.query.warehouseId.trim() : '';
    const categoryFilter = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';

    try {
      const [allProducts, allBalances, allWarehouses, allOrders, allMovements, allPos, allTransfers, allReturns] =
        await Promise.all([
          db
            .select({
              id: products.id,
              name: products.name,
              sku: products.sku,
              categoryId: products.categoryId,
              categoryName: productCategories.name,
              priceAmount: products.priceAmount,
              status: products.status,
            })
            .from(products)
            .leftJoin(productCategories, eq(products.categoryId, productCategories.id)),
          db.select().from(inventoryBalances),
          db.select().from(warehouses).orderBy(asc(warehouses.name)),
          db.select().from(orders).orderBy(desc(orders.createdAt)),
          db.select().from(inventoryMovements).orderBy(desc(inventoryMovements.createdAt)).limit(100),
          db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.createdAt)),
          db.select().from(stockTransfers).orderBy(desc(stockTransfers.createdAt)),
          db.select().from(returns).orderBy(desc(returns.createdAt)),
        ]);

      const prodMap = new Map(allProducts.map((p) => [p.id, p]));
      const whMap = new Map(allWarehouses.map((w) => [w.id, w]));

      const filteredBalances = allBalances.filter((b) => {
        if (warehouseFilter && b.warehouseId !== warehouseFilter) return false;
        const p = prodMap.get(b.productId);
        if (categoryFilter && p?.categoryId !== categoryFilter) return false;
        return true;
      });

      const totalUnitsAvailable = filteredBalances.reduce((s, b) => s + b.quantityAvailable, 0);
      const totalUnitsReserved = filteredBalances.reduce((s, b) => s + b.quantityReserved, 0);
      const totalUnitsIncoming = filteredBalances.reduce((s, b) => s + b.quantityIncoming, 0);
      const lowStockBalances = filteredBalances.filter(
        (b) => b.quantityAvailable > 0 && b.quantityAvailable <= b.reorderThreshold
      );
      const outOfStockBalances = filteredBalances.filter((b) => b.quantityAvailable <= 0);
      const inventoryValuationAmount = filteredBalances.reduce((sum, b) => {
        const p = prodMap.get(b.productId);
        const unitPrice = p?.priceAmount ?? 0;
        return sum + unitPrice * b.quantityAvailable;
      }, 0);

      const inDateRange = (iso: string) => {
        if (dateFrom && iso.slice(0, 10) < dateFrom) return false;
        if (dateTo && iso.slice(0, 10) > dateTo) return false;
        return true;
      };

      const filteredOrders = allOrders.filter((o) => {
        if (warehouseFilter && o.warehouseId !== warehouseFilter) return false;
        return inDateRange(o.createdAt);
      });

      const filteredMovements = allMovements.filter((m) => {
        if (warehouseFilter && m.warehouseId !== warehouseFilter) return false;
        const p = prodMap.get(m.productId);
        if (categoryFilter && p?.categoryId !== categoryFilter) return false;
        return inDateRange(m.createdAt);
      });

      // Warehouse breakdown for chart
      const warehouseBreakdown = allWarehouses.map((w) => {
        const wBals = filteredBalances.filter((b) => b.warehouseId === w.id);
        return {
          warehouseId: w.id,
          code: w.code,
          name: w.name,
          warehouseType: w.warehouseType,
          available: wBals.reduce((s, b) => s + b.quantityAvailable, 0),
          reserved: wBals.reduce((s, b) => s + b.quantityReserved, 0),
          incoming: wBals.reduce((s, b) => s + b.quantityIncoming, 0),
        };
      });

      // Daily movement & order activity series (last 7 dates present or real empty list)
      const byDay = new Map<string, { date: string; inbound: number; outbound: number; ordersCount: number; salesAmount: number }>();
      for (const m of filteredMovements) {
        const day = m.createdAt.slice(0, 10);
        const row = byDay.get(day) ?? { date: day, inbound: 0, outbound: 0, ordersCount: 0, salesAmount: 0 };
        if (m.quantityDelta > 0) row.inbound += m.quantityDelta;
        else row.outbound += Math.abs(m.quantityDelta);
        byDay.set(day, row);
      }
      for (const o of filteredOrders) {
        if (o.orderStatus === 'cancelled') continue;
        const day = o.createdAt.slice(0, 10);
        const row = byDay.get(day) ?? { date: day, inbound: 0, outbound: 0, ordersCount: 0, salesAmount: 0 };
        row.ordersCount += 1;
        row.salesAmount += o.totalAmount;
        byDay.set(day, row);
      }
      const dailySeries = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-10);

      const recentActivities = filteredMovements.slice(0, 15).map((m) => ({
        id: m.id,
        productName: prodMap.get(m.productId)?.name ?? 'Unknown Product',
        sku: prodMap.get(m.productId)?.sku ?? null,
        warehouseName: whMap.get(m.warehouseId)?.name ?? 'Warehouse',
        movementType: m.movementType,
        quantityDelta: m.quantityDelta,
        quantityBefore: m.quantityBefore,
        quantityAfter: m.quantityAfter,
        reason: m.reason,
        createdAt: m.createdAt,
      }));

      const lowStockItems = lowStockBalances.slice(0, 12).map((b) => ({
        id: b.id,
        productId: b.productId,
        productName: prodMap.get(b.productId)?.name ?? 'Product',
        sku: prodMap.get(b.productId)?.sku ?? null,
        warehouseName: whMap.get(b.warehouseId)?.name ?? 'Warehouse',
        quantityAvailable: b.quantityAvailable,
        reorderThreshold: b.reorderThreshold,
      }));

      const nonCancelledSales = filteredOrders.filter((o) => o.orderStatus !== 'cancelled');

      return res.json({
        kpis: {
          totalProducts: allProducts.length,
          activeProducts: allProducts.filter((p) => p.status === 'active').length,
          totalWarehouses: allWarehouses.length,
          totalUnitsAvailable,
          totalUnitsReserved,
          totalUnitsIncoming,
          lowStockCount: lowStockBalances.length,
          outOfStockCount: outOfStockBalances.length,
          inventoryValuationAmount,
          totalOrders: filteredOrders.length,
          pendingOrders: filteredOrders.filter((o) =>
            ['pending', 'awaiting_payment', 'pending_payment', 'payment_pending_verification'].includes(o.orderStatus)
          ).length,
          processingOrders: filteredOrders.filter((o) =>
            ['paid', 'confirmed', 'processing', 'ready_for_fulfillment', 'shipped'].includes(o.orderStatus)
          ).length,
          completedOrders: filteredOrders.filter((o) => o.orderStatus === 'completed').length,
          cancelledOrders: filteredOrders.filter((o) => o.orderStatus === 'cancelled').length,
          totalSalesAmount: nonCancelledSales.reduce((s, o) => s + o.totalAmount, 0),
          openPurchaseOrders: allPos.filter((po) => !['closed', 'cancelled'].includes(po.status)).length,
          pendingTransfers: allTransfers.filter((t) => !['completed', 'rejected', 'cancelled'].includes(t.status)).length,
          openReturns: allReturns.filter((r) => !['completed', 'rejected'].includes(r.status)).length,
        },
        warehouseBreakdown,
        dailySeries,
        recentActivities,
        lowStockItems,
      });
    } catch (err) {
      return res.status(500).json({
        message: err instanceof Error ? err.message : 'Unable to load operations analytics.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Supplier Management CRUD
  // ---------------------------------------------------------------------------
  app.get('/api/operations/suppliers', canDashboard, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const items = await db.select().from(suppliers).orderBy(asc(suppliers.name));
      return res.json({ items });
    } catch (err) {
      return res.status(500).json({ items: [], message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  app.post('/api/operations/suppliers', canSuppliers, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const input = {
      code: normalizeSkuCode(String(req.body?.code ?? '')),
      name: String(req.body?.name ?? '').trim(),
      contactPerson: String(req.body?.contactPerson ?? '').trim(),
      phone: String(req.body?.phone ?? '').trim(),
      email: String(req.body?.email ?? '').trim(),
      address: String(req.body?.address ?? '').trim(),
      cityProvince: String(req.body?.cityProvince ?? '').trim(),
    };
    const check = validateSupplierInput(input);
    if (!check.valid) {
      return res.status(400).json({ ok: false, errors: check.errors, message: 'Please review supplier fields.' });
    }

    try {
      const id = crypto.randomUUID();
      await db.insert(suppliers).values({
        id,
        code: input.code,
        name: input.name,
        contactPerson: input.contactPerson,
        phone: input.phone,
        email: input.email || null,
        address: input.address || null,
        cityProvince: input.cityProvince,
        notes: String(req.body?.notes ?? '').trim() || null,
        status: req.body?.status === 'inactive' ? 'inactive' : 'active',
      });
      await writeAuditLog(db, actor.id, 'supplier_created', 'suppliers', id, { code: input.code, name: input.name });
      return res.status(201).json({ ok: true, id, message: `Supplier ${input.name} saved to Turso.` });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to save supplier.',
      });
    }
  });

  app.patch('/api/operations/suppliers/:id', canSuppliers, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const id = String(req.params.id ?? '');
    try {
      const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      for (const f of ['name', 'contactPerson', 'phone', 'email', 'address', 'cityProvince', 'notes'] as const) {
        if (req.body?.[f] !== undefined) updates[f] = String(req.body[f] ?? '').trim() || null;
      }
      if (typeof req.body?.status === 'string') {
        updates.status = req.body.status === 'inactive' ? 'inactive' : 'active';
      }
      await db.update(suppliers).set(updates).where(eq(suppliers.id, id));
      await writeAuditLog(db, actor.id, 'supplier_updated', 'suppliers', id, updates);
      return res.json({ ok: true, message: 'Supplier updated.' });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Update failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Warehouse Management & Operator Assignment
  // ---------------------------------------------------------------------------
  app.get('/api/operations/warehouses', canDashboard, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [whRows, userAssignments, staffUsers, balSummary] = await Promise.all([
        db
          .select({
            id: warehouses.id,
            code: warehouses.code,
            name: warehouses.name,
            warehouseType: warehouses.warehouseType,
            partnerProfileId: warehouses.partnerProfileId,
            partnerName: partnerProfiles.businessName,
            address: warehouses.address,
            cityProvince: warehouses.cityProvince,
            contactPerson: warehouses.contactPerson,
            phone: warehouses.phone,
            status: warehouses.status,
            createdAt: warehouses.createdAt,
          })
          .from(warehouses)
          .leftJoin(partnerProfiles, eq(warehouses.partnerProfileId, partnerProfiles.id))
          .orderBy(asc(warehouses.warehouseType), asc(warehouses.name)),
        db
          .select({
            id: warehouseUsers.id,
            warehouseId: warehouseUsers.warehouseId,
            userId: warehouseUsers.userId,
            userName: users.fullName,
            userEmail: users.email,
            roleLabel: warehouseUsers.roleLabel,
            isActive: warehouseUsers.isActive,
          })
          .from(warehouseUsers)
          .innerJoin(users, eq(warehouseUsers.userId, users.id)),
        db
          .select({ id: users.id, fullName: users.fullName, email: users.email, memberId: users.memberId })
          .from(users)
          .orderBy(asc(users.fullName)),
        db
          .select({
            warehouseId: inventoryBalances.warehouseId,
            totalUnits: sql<number>`COALESCE(SUM(${inventoryBalances.quantityAvailable}), 0)`,
          })
          .from(inventoryBalances)
          .groupBy(inventoryBalances.warehouseId),
      ]);

      const unitMap = new Map(balSummary.map((b) => [b.warehouseId, Number(b.totalUnits ?? 0)]));
      const opsByWh = new Map<string, typeof userAssignments>();
      for (const op of userAssignments) {
        const list = opsByWh.get(op.warehouseId) ?? [];
        list.push(op);
        opsByWh.set(op.warehouseId, list);
      }

      return res.json({
        items: whRows.map((w) => ({
          ...w,
          totalAvailableUnits: unitMap.get(w.id) ?? 0,
          operators: opsByWh.get(w.id) ?? [],
        })),
        assignableUsers: staffUsers,
      });
    } catch (err) {
      return res.status(500).json({ items: [], message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  app.post('/api/operations/warehouses', canWarehouses, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const input = {
      code: normalizeSkuCode(String(req.body?.code ?? '')),
      name: String(req.body?.name ?? '').trim(),
      warehouseType: String(req.body?.warehouseType ?? 'other').trim(),
      address: String(req.body?.address ?? '').trim(),
      cityProvince: String(req.body?.cityProvince ?? '').trim(),
    };
    const check = validateWarehouseInput(input);
    if (!check.valid) {
      return res.status(400).json({ ok: false, errors: check.errors, message: 'Please review warehouse fields.' });
    }

    try {
      const id = crypto.randomUUID();
      await db.insert(warehouses).values({
        id,
        code: input.code,
        name: input.name,
        warehouseType: input.warehouseType,
        partnerProfileId: String(req.body?.partnerProfileId ?? '').trim() || null,
        address: input.address,
        cityProvince: input.cityProvince,
        contactPerson: String(req.body?.contactPerson ?? '').trim() || null,
        phone: String(req.body?.phone ?? '').trim() || null,
        status: req.body?.status === 'inactive' ? 'inactive' : 'active',
      });
      await writeAuditLog(db, actor.id, 'warehouse_created', 'warehouses', id, { code: input.code, name: input.name });
      return res.status(201).json({ ok: true, id, message: `Warehouse ${input.name} created.` });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  app.patch('/api/operations/warehouses/:id', canWarehouses, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const id = String(req.params.id ?? '');
    try {
      const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      for (const f of ['name', 'address', 'cityProvince', 'contactPerson', 'phone'] as const) {
        if (req.body?.[f] !== undefined) updates[f] = String(req.body[f] ?? '').trim() || null;
      }
      if (typeof req.body?.status === 'string') {
        updates.status = req.body.status === 'inactive' ? 'inactive' : 'active';
      }
      await db.update(warehouses).set(updates).where(eq(warehouses.id, id));
      await writeAuditLog(db, actor.id, 'warehouse_updated', 'warehouses', id, updates);
      return res.json({ ok: true, message: 'Warehouse updated.' });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Update failed.' });
    }
  });

  app.post('/api/operations/warehouses/:id/users', canWarehouses, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const warehouseId = String(req.params.id ?? '');
    const userId = String(req.body?.userId ?? '').trim();
    const roleLabel = String(req.body?.roleLabel ?? 'Operator').trim() || 'Operator';
    if (!userId) {
      return res.status(400).json({ ok: false, message: 'Select a user to assign.' });
    }
    try {
      await db
        .insert(warehouseUsers)
        .values({
          id: crypto.randomUUID(),
          warehouseId,
          userId,
          roleLabel,
          assignedByUserId: actor.id,
          isActive: true,
        })
        .onConflictDoUpdate({
          target: [warehouseUsers.warehouseId, warehouseUsers.userId],
          set: { roleLabel, isActive: true },
        });
      await writeAuditLog(db, actor.id, 'warehouse_operator_assigned', 'warehouse_users', warehouseId, {
        userId,
        roleLabel,
      });
      return res.json({ ok: true, message: 'Warehouse operator assigned.' });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Assignment failed.' });
    }
  });

  app.delete('/api/operations/warehouses/:id/users/:userId', canWarehouses, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const warehouseId = String(req.params.id ?? '');
    const userId = String(req.params.userId ?? '');
    try {
      await db
        .delete(warehouseUsers)
        .where(and(eq(warehouseUsers.warehouseId, warehouseId), eq(warehouseUsers.userId, userId)));
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Remove failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Inventory Balances, Manual Adjustments & Immutable Ledger Movements
  // ---------------------------------------------------------------------------
  app.get('/api/operations/inventory/balances', canDashboard, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const warehouseId = typeof req.query.warehouseId === 'string' ? req.query.warehouseId.trim() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const lowStockOnly = req.query.lowStockOnly === 'true';

    try {
      const rows = await db
        .select({
          id: inventoryBalances.id,
          productId: inventoryBalances.productId,
          productName: products.name,
          productSku: products.sku,
          priceAmount: products.priceAmount,
          variantId: inventoryBalances.variantId,
          variantName: productVariants.variantName,
          variantSku: productVariants.sku,
          warehouseId: inventoryBalances.warehouseId,
          warehouseName: warehouses.name,
          warehouseCode: warehouses.code,
          warehouseType: warehouses.warehouseType,
          quantityAvailable: inventoryBalances.quantityAvailable,
          quantityReserved: inventoryBalances.quantityReserved,
          quantityIncoming: inventoryBalances.quantityIncoming,
          quantityOutgoing: inventoryBalances.quantityOutgoing,
          quantityDamaged: inventoryBalances.quantityDamaged,
          quantityExpired: inventoryBalances.quantityExpired,
          reorderThreshold: inventoryBalances.reorderThreshold,
          updatedAt: inventoryBalances.updatedAt,
        })
        .from(inventoryBalances)
        .innerJoin(products, eq(inventoryBalances.productId, products.id))
        .innerJoin(warehouses, eq(inventoryBalances.warehouseId, warehouses.id))
        .leftJoin(productVariants, eq(inventoryBalances.variantId, productVariants.id))
        .orderBy(asc(warehouses.name), asc(products.name));

      const filtered = rows.filter((r) => {
        if (warehouseId && r.warehouseId !== warehouseId) return false;
        if (lowStockOnly && r.quantityAvailable > r.reorderThreshold) return false;
        if (!search) return true;
        return `${r.productName} ${r.productSku ?? ''} ${r.variantSku ?? ''} ${r.warehouseName}`
          .toLowerCase()
          .includes(search);
      });

      return res.json({ items: filtered });
    } catch (err) {
      return res.status(500).json({ items: [], message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  app.post('/api/operations/inventory/adjustments', canInventory, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;

    const productId = String(req.body?.productId ?? '').trim();
    const variantId = req.body?.variantId ? String(req.body.variantId).trim() : null;
    const warehouseId = String(req.body?.warehouseId ?? '').trim();
    const movementType = String(req.body?.movementType ?? '').trim() as InventoryMovementType;
    const quantity = Math.floor(Number(req.body?.quantity ?? 0));
    const reason = String(req.body?.reason ?? '').trim();
    const idempotencyKey = req.body?.idempotencyKey ? String(req.body.idempotencyKey).trim() : null;
    const reorderThreshold =
      req.body?.reorderThreshold !== undefined
        ? Math.max(0, Math.floor(Number(req.body.reorderThreshold)))
        : undefined;

    if (!productId || !warehouseId) {
      return res.status(400).json({ ok: false, message: 'Product and warehouse are required.' });
    }
    if (!INVENTORY_MOVEMENT_TYPES.includes(movementType)) {
      return res.status(400).json({ ok: false, message: 'Invalid movement type.' });
    }
    if (reason.length < 3) {
      return res.status(400).json({ ok: false, message: 'Provide a clear reason for stock adjustment.' });
    }

    try {
      if (idempotencyKey) {
        const dup = await db
          .select()
          .from(inventoryMovements)
          .where(eq(inventoryMovements.idempotencyKey, idempotencyKey))
          .limit(1);
        if (dup.length > 0) {
          return res.json({ ok: true, idempotentReplay: true, movement: dup[0], message: 'Adjustment already recorded.' });
        }
      }

      const variantKey = variantId || '__BASE__';
      let resultSnapshot: { beforeAvailable: number; afterAvailable: number; delta: number } = {
        beforeAvailable: 0,
        afterAvailable: 0,
        delta: 0,
      };

      await db.transaction(async (tx) => {
        const balRows = await tx
          .select()
          .from(inventoryBalances)
          .where(
            and(
              eq(inventoryBalances.productId, productId),
              eq(inventoryBalances.variantKey, variantKey),
              eq(inventoryBalances.warehouseId, warehouseId)
            )
          )
          .limit(1);

        const current = balRows[0] ?? {
          quantityAvailable: 0,
          quantityReserved: 0,
          quantityIncoming: 0,
          quantityOutgoing: 0,
        };

        const adjCheck = applyInventoryAdjustment(current, movementType, quantity);
        if (!adjCheck.valid) {
          throw new Error(adjCheck.error);
        }

        const isExpired =
          movementType === 'damage_expiry' &&
          (req.body?.conditionType === 'expired' || /kedaluwarsa|kadaluarsa|expired/i.test(reason));
        const damagedDelta = movementType === 'damage_expiry' && !isExpired ? Math.abs(adjCheck.delta) : 0;
        const expiredDelta = movementType === 'damage_expiry' && isExpired ? Math.abs(adjCheck.delta) : 0;

        const updated = await upsertBalanceAndSyncLegacyStock(tx, {
          productId,
          variantId,
          warehouseId,
          availableDelta: adjCheck.delta,
          damagedDelta,
          expiredDelta,
          reorderThreshold,
        });

        const ownerMeta = await getWarehouseOwnerMeta(tx, warehouseId);
        await tx.insert(inventoryMovements).values({
          id: crypto.randomUUID(),
          productId,
          variantId,
          warehouseId,
          movementType,
          quantityDelta: adjCheck.delta,
          quantityBefore: updated.beforeAvailable,
          quantityAfter: updated.afterAvailable,
          referenceType: 'manual_adjustment',
          referenceId: null,
          idempotencyKey,
          stockOwnerType: ownerMeta.stockOwnerType,
          stockOwnerPartnerId: ownerMeta.stockOwnerPartnerId,
          reason,
          actorUserId: actor.id,
        });

        resultSnapshot = { ...updated, delta: adjCheck.delta };
      });

      await writeAuditLog(db, actor.id, 'inventory_ledger_adjustment', 'inventory_movements', productId, {
        warehouseId,
        movementType,
        ...resultSnapshot,
        reason,
      });

      if (Number(resultSnapshot.afterAvailable ?? 0) <= 10) {
        const isOut = Number(resultSnapshot.afterAvailable ?? 0) === 0;
        await emitAdminNotification(db, {
          category: 'low_stock',
          title: 'Low Stock Alert Triggered',
          message: `Inventory for product ${productId} at warehouse ${warehouseId} reached ${resultSnapshot.afterAvailable} unit(s) after ${movementType}.`,
          severity: isOut ? 'critical' : 'warning',
          targetEntity: 'inventory_balances',
          targetId: productId,
          createdByUserId: actor.id,
        });

        const whMap = await resolveWarehousePartnerUserMap(db, [warehouseId]);
        const whInfo = whMap.get(warehouseId);
        await notifyAdminsDirectInAppOnly(db, {
          category: 'inventory',
          notificationType: isOut ? 'stock_out_alert' : 'low_stock_alert',
          title: isOut ? 'Stok Habis di Gudang' : 'Peringatan Stok Rendah',
          message: `Stok produk ${productId} pada ${whInfo?.warehouseName || warehouseId} tersisa ${resultSnapshot.afterAvailable} unit.`,
          relatedEntityType: 'inventory_balances',
          relatedRecordId: productId,
          priority: isOut ? 'critical' : 'high',
          roleCodes: ['super_admin', 'admin', 'operations_manager', 'warehouse_manager'],
        });

        if (whInfo?.partnerUserId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: whInfo.partnerUserId,
            category: 'inventory',
            messageGroup: 'operational',
            notificationType: isOut ? 'stock_out_alert' : 'low_stock_alert',
            title: isOut ? 'Stok Habis pada Lokasi Anda' : 'Stok Menipis pada Lokasi Anda',
            message: `Stok produk ${productId} di ${whInfo.warehouseName} tinggal ${resultSnapshot.afterAvailable} unit.`,
            relatedEntityType: 'inventory_balances',
            relatedRecordId: productId,
            priority: isOut ? 'critical' : 'high',
          });
        }
      }

      return res.json({ ok: true, ...resultSnapshot, message: 'Inventory adjustment recorded cleanly.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to adjust inventory.';
      return res.status(/Negative stock|Insufficient available stock/i.test(msg) ? 409 : 500).json({
        ok: false,
        message: msg,
      });
    }
  });

  app.get('/api/operations/inventory/movements', canDashboard, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const warehouseId = typeof req.query.warehouseId === 'string' ? req.query.warehouseId.trim() : '';
    const movementType = typeof req.query.movementType === 'string' ? req.query.movementType.trim() : '';

    try {
      const rows = await db
        .select({
          id: inventoryMovements.id,
          productId: inventoryMovements.productId,
          productName: products.name,
          productSku: products.sku,
          variantName: productVariants.variantName,
          warehouseId: inventoryMovements.warehouseId,
          warehouseName: warehouses.name,
          movementType: inventoryMovements.movementType,
          quantityDelta: inventoryMovements.quantityDelta,
          quantityBefore: inventoryMovements.quantityBefore,
          quantityAfter: inventoryMovements.quantityAfter,
          referenceType: inventoryMovements.referenceType,
          referenceId: inventoryMovements.referenceId,
          stockOwnerType: inventoryMovements.stockOwnerType,
          stockOwnerPartnerId: inventoryMovements.stockOwnerPartnerId,
          reason: inventoryMovements.reason,
          actorName: users.fullName,
          createdAt: inventoryMovements.createdAt,
        })
        .from(inventoryMovements)
        .innerJoin(products, eq(inventoryMovements.productId, products.id))
        .innerJoin(warehouses, eq(inventoryMovements.warehouseId, warehouses.id))
        .leftJoin(productVariants, eq(inventoryMovements.variantId, productVariants.id))
        .leftJoin(users, eq(inventoryMovements.actorUserId, users.id))
        .orderBy(desc(inventoryMovements.createdAt))
        .limit(200);

      const filtered = rows.filter((r) => {
        if (warehouseId && r.warehouseId !== warehouseId) return false;
        if (movementType && r.movementType !== movementType) return false;
        return true;
      });

      return res.json({ items: filtered });
    } catch (err) {
      return res.status(500).json({ items: [], message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Inter-Warehouse Stock Transfers (Multi-Step Workflow)
  // ---------------------------------------------------------------------------
  app.get('/api/operations/stock-transfers', canDashboard, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [trRows, itemRows, whRows, prodRows] = await Promise.all([
        db.select().from(stockTransfers).orderBy(desc(stockTransfers.createdAt)),
        db.select().from(stockTransferItems),
        db.select().from(warehouses),
        db.select({ id: products.id, name: products.name, sku: products.sku }).from(products),
      ]);
      const whMap = new Map(whRows.map((w) => [w.id, w]));
      const prodMap = new Map(prodRows.map((p) => [p.id, p]));
      const itemsByTr = new Map<string, Array<Record<string, unknown>>>();

      for (const it of itemRows) {
        const list = itemsByTr.get(it.transferId) ?? [];
        const p = prodMap.get(it.productId);
        list.push({ ...it, productName: p?.name ?? 'Product', productSku: p?.sku ?? null });
        itemsByTr.set(it.transferId, list);
      }

      return res.json({
        items: trRows.map((t) => ({
          ...t,
          sourceWarehouseName: whMap.get(t.sourceWarehouseId)?.name ?? t.sourceWarehouseId,
          targetWarehouseName: whMap.get(t.targetWarehouseId)?.name ?? t.targetWarehouseId,
          items: itemsByTr.get(t.id) ?? [],
        })),
      });
    } catch (err) {
      return res.status(500).json({ items: [], message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  app.post('/api/operations/stock-transfers', canTransfers, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const sourceWarehouseId = String(req.body?.sourceWarehouseId ?? '').trim();
    const targetWarehouseId = String(req.body?.targetWarehouseId ?? '').trim();
    const notes = String(req.body?.notes ?? '').trim() || null;
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!sourceWarehouseId || !targetWarehouseId || sourceWarehouseId === targetWarehouseId) {
      return res.status(400).json({ ok: false, message: 'Select two distinct source and destination warehouses.' });
    }
    if (rawItems.length === 0) {
      return res.status(400).json({ ok: false, message: 'Add at least one item to transfer.' });
    }

    try {
      const transferId = crypto.randomUUID();
      const transferNumber = generateOperationalCode('TRF', crypto.randomBytes(3).toString('hex'));

      await db.transaction(async (tx) => {
        await tx.insert(stockTransfers).values({
          id: transferId,
          transferNumber,
          sourceWarehouseId,
          targetWarehouseId,
          status: 'requested',
          requestedByUserId: actor.id,
          notes,
        });

        for (const it of rawItems) {
          const qty = Math.floor(Number(it?.quantityRequested ?? it?.quantity ?? 0));
          const productId = String(it?.productId ?? '').trim();
          const variantId = it?.variantId ? String(it.variantId).trim() : null;
          if (!productId || !Number.isInteger(qty) || qty <= 0) {
            throw new Error('Each transfer line requires a valid product and positive quantity.');
          }
          await tx.insert(stockTransferItems).values({
            id: crypto.randomUUID(),
            transferId,
            productId,
            variantId,
            quantityRequested: qty,
          });
        }
      });

      await writeAuditLog(db, actor.id, 'stock_transfer_requested', 'stock_transfers', transferId, {
        transferNumber,
        sourceWarehouseId,
        targetWarehouseId,
      });

      const whMap = await resolveWarehousePartnerUserMap(db, [sourceWarehouseId, targetWarehouseId]);
      const notifiedUsers = new Set<string>();
      for (const whId of [sourceWarehouseId, targetWarehouseId]) {
        const info = whMap.get(whId);
        if (info?.partnerUserId && !notifiedUsers.has(info.partnerUserId)) {
          notifiedUsers.add(info.partnerUserId);
          await createAndQueueBusinessNotification(db, {
            recipientUserId: info.partnerUserId,
            category: 'inventory',
            messageGroup: 'operational',
            notificationType: 'stock_transfer_requested',
            title: `Permintaan Transfer Stok ${transferNumber}`,
            message: `Transfer stok ${transferNumber} (${whMap.get(sourceWarehouseId)?.warehouseName || sourceWarehouseId} -> ${whMap.get(targetWarehouseId)?.warehouseName || targetWarehouseId}) telah dibuat.`,
            relatedEntityType: 'stock_transfers',
            relatedRecordId: transferId,
            priority: 'normal',
            idempotencyKey: `tr_req:${transferId}:${info.partnerUserId}`,
          });
        }
      }

      return res.status(201).json({ ok: true, id: transferId, transferNumber, message: `Transfer ${transferNumber} requested.` });
    } catch (err) {
      return res.status(400).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to request transfer.' });
    }
  });

  app.patch('/api/operations/stock-transfers/:id/transition', canTransfers, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const id = String(req.params.id ?? '');
    const nextStatus = String(req.body?.status ?? '').trim() as StockTransferStatus;
    const trackingReference = String(req.body?.trackingReference ?? '').trim() || undefined;

    try {
      const trRows = await db.select().from(stockTransfers).where(eq(stockTransfers.id, id)).limit(1);
      if (trRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Transfer record not found.' });
      }
      const tr = trRows[0];
      const current = tr.status as StockTransferStatus;
      if (!canTransitionTransferStatus(current, nextStatus)) {
        return res.status(400).json({
          ok: false,
          message: `Cannot transition stock transfer from "${current}" to "${nextStatus}".`,
        });
      }

      const items = await db.select().from(stockTransferItems).where(eq(stockTransferItems.transferId, id));
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        const updates: Record<string, unknown> = { status: nextStatus, updatedAt: nowIso };
        if (trackingReference) updates.trackingReference = trackingReference;
        if (nextStatus === 'under_review') updates.reviewedByUserId = actor.id;
        if (nextStatus === 'approved') {
          updates.approvedByUserId = actor.id;
          updates.approvedAt = nowIso;
        }
        if (nextStatus === 'dispatched') {
          updates.dispatchedByUserId = actor.id;
          updates.dispatchedAt = nowIso;
          for (const item of items) {
            const qty = item.quantityRequested;
            const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: tr.sourceWarehouseId,
              availableDelta: -qty,
              outgoingDelta: qty,
            });
            await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: tr.targetWarehouseId,
              incomingDelta: qty,
            });
            const srcOwner = await getWarehouseOwnerMeta(tx, tr.sourceWarehouseId);
            await tx.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: tr.sourceWarehouseId,
              movementType: 'transfer_out',
              quantityDelta: -qty,
              quantityBefore: beforeAvailable,
              quantityAfter: afterAvailable,
              referenceType: 'stock_transfer',
              referenceId: tr.id,
              stockOwnerType: srcOwner.stockOwnerType,
              stockOwnerPartnerId: srcOwner.stockOwnerPartnerId,
              reason: `Dispatched transfer ${tr.transferNumber}`,
              actorUserId: actor.id,
            });
            await tx
              .update(stockTransferItems)
              .set({ quantityDispatched: qty })
              .where(eq(stockTransferItems.id, item.id));
          }
        }
        if (nextStatus === 'completed') {
          updates.receivedByUserId = actor.id;
          updates.receivedAt = nowIso;
          for (const item of items) {
            const qty = item.quantityDispatched || item.quantityRequested;
            await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: tr.sourceWarehouseId,
              outgoingDelta: -qty,
            });
            const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: tr.targetWarehouseId,
              availableDelta: qty,
              incomingDelta: -qty,
            });
            const tgtOwner = await getWarehouseOwnerMeta(tx, tr.targetWarehouseId);
            await tx.insert(inventoryMovements).values({
              id: crypto.randomUUID(),
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: tr.targetWarehouseId,
              movementType: 'transfer_in',
              quantityDelta: qty,
              quantityBefore: beforeAvailable,
              quantityAfter: afterAvailable,
              referenceType: 'stock_transfer',
              referenceId: tr.id,
              stockOwnerType: tgtOwner.stockOwnerType,
              stockOwnerPartnerId: tgtOwner.stockOwnerPartnerId,
              reason: `Received transfer ${tr.transferNumber}`,
              actorUserId: actor.id,
            });
            await tx
              .update(stockTransferItems)
              .set({ quantityReceived: qty })
              .where(eq(stockTransferItems.id, item.id));
          }
        }

        await tx.update(stockTransfers).set(updates).where(eq(stockTransfers.id, id));
      });

      await writeAuditLog(db, actor.id, 'stock_transfer_transition', 'stock_transfers', id, {
        fromStatus: current,
        toStatus: nextStatus,
      });

      const whMap = await resolveWarehousePartnerUserMap(db, [tr.sourceWarehouseId, tr.targetWarehouseId]);
      const notifiedUsers = new Set<string>();
      for (const whId of [tr.sourceWarehouseId, tr.targetWarehouseId]) {
        const info = whMap.get(whId);
        if (info?.partnerUserId && !notifiedUsers.has(info.partnerUserId)) {
          notifiedUsers.add(info.partnerUserId);
          await createAndQueueBusinessNotification(db, {
            recipientUserId: info.partnerUserId,
            category: 'inventory',
            messageGroup: 'operational',
            notificationType: `stock_transfer_${nextStatus}`,
            title: `Transfer Stok ${tr.transferNumber}: ${nextStatus.toUpperCase()}`,
            message: `Status transfer stok ${tr.transferNumber} berubah dari ${current} menjadi ${nextStatus}.`,
            relatedEntityType: 'stock_transfers',
            relatedRecordId: id,
            priority: nextStatus === 'dispatched' || nextStatus === 'completed' ? 'high' : 'normal',
            idempotencyKey: `tr_status:${id}:${nextStatus}:${info.partnerUserId}`,
          });
        }
      }

      return res.json({ ok: true, message: `Transfer ${tr.transferNumber} updated to ${nextStatus}.` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to transition stock transfer.';
      return res.status(/Negative stock|Insufficient available stock/i.test(msg) ? 409 : 500).json({
        ok: false,
        message: msg,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 6. Purchase Orders & Goods Receipts
  // ---------------------------------------------------------------------------
  app.get('/api/operations/purchase-orders', canDashboard, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [poRows, itemRows, receiptRows, supRows, whRows] = await Promise.all([
        db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.createdAt)),
        db.select().from(purchaseOrderItems),
        db.select().from(goodsReceipts).orderBy(desc(goodsReceipts.createdAt)),
        db.select().from(suppliers),
        db.select().from(warehouses),
      ]);
      const supMap = new Map(supRows.map((s) => [s.id, s]));
      const whMap = new Map(whRows.map((w) => [w.id, w]));
      const itemsByPo = new Map<string, typeof itemRows>();
      for (const it of itemRows) {
        const list = itemsByPo.get(it.purchaseOrderId) ?? [];
        list.push(it);
        itemsByPo.set(it.purchaseOrderId, list);
      }
      const receiptsByPo = new Map<string, typeof receiptRows>();
      for (const r of receiptRows) {
        const list = receiptsByPo.get(r.purchaseOrderId) ?? [];
        list.push(r);
        receiptsByPo.set(r.purchaseOrderId, list);
      }

      return res.json({
        items: poRows.map((po) => ({
          ...po,
          supplierName: supMap.get(po.supplierId)?.name ?? po.supplierId,
          warehouseName: whMap.get(po.targetWarehouseId)?.name ?? po.targetWarehouseId,
          items: itemsByPo.get(po.id) ?? [],
          receipts: receiptsByPo.get(po.id) ?? [],
        })),
      });
    } catch (err) {
      return res.status(500).json({ items: [], message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  app.post('/api/operations/purchase-orders', canPo, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const supplierId = String(req.body?.supplierId ?? '').trim();
    const targetWarehouseId = String(req.body?.targetWarehouseId ?? '').trim();
    const expectedDeliveryAt = String(req.body?.expectedDeliveryAt ?? '').trim() || null;
    const notes = String(req.body?.notes ?? '').trim() || null;
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!supplierId || !targetWarehouseId || rawItems.length === 0) {
      return res.status(400).json({ ok: false, message: 'Supplier, destination warehouse, and at least one item are required.' });
    }

    try {
      const prodIds: string[] = Array.from(
        new Set(
          rawItems
            .map((i: any) => String(i?.productId ?? '').trim())
            .filter((pid: string) => pid.length > 0)
        )
      );
      const dbProds = await db.select().from(products).where(inArray(products.id, prodIds));
      const prodMap = new Map(dbProds.map((p) => [p.id, p]));

      const poId = crypto.randomUUID();
      const poNumber = generateOperationalCode('PO', crypto.randomBytes(3).toString('hex'));

      await db.transaction(async (tx) => {
        let subtotal = 0;
        const linesToInsert = rawItems.map((it: any) => {
          const productId = String(it?.productId ?? '').trim();
          const prod = prodMap.get(productId);
          if (!prod) throw new Error('Selected product not found.');
          const qty = Math.floor(Number(it?.quantityOrdered ?? it?.quantity ?? 0));
          const unitCost = Math.max(0, Math.round(Number(it?.unitCostAmount ?? 0)));
          if (!Number.isInteger(qty) || qty <= 0) {
            throw new Error(`Invalid PO quantity for ${prod.name}.`);
          }
          const lineTotal = unitCost * qty;
          subtotal += lineTotal;
          return {
            id: crypto.randomUUID(),
            purchaseOrderId: poId,
            productId,
            variantId: it?.variantId ? String(it.variantId).trim() : null,
            productNameSnapshot: prod.name,
            skuSnapshot: prod.sku,
            quantityOrdered: qty,
            quantityReceived: 0,
            unitCostAmount: unitCost,
            lineTotalAmount: lineTotal,
          };
        });

        await tx.insert(purchaseOrders).values({
          id: poId,
          poNumber,
          supplierId,
          targetWarehouseId,
          status: 'draft',
          expectedDeliveryAt,
          createdByUserId: actor.id,
          subtotalAmount: subtotal,
          totalAmount: subtotal,
          currency: 'IDR',
          notes,
        });

        for (const line of linesToInsert) {
          await tx.insert(purchaseOrderItems).values(line);
        }
      });

      await writeAuditLog(db, actor.id, 'purchase_order_created', 'purchase_orders', poId, {
        poNumber,
        supplierId,
        targetWarehouseId,
      });

      return res.status(201).json({ ok: true, id: poId, poNumber, message: `Purchase Order ${poNumber} saved as Draft.` });
    } catch (err) {
      return res.status(400).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to create PO.' });
    }
  });

  app.patch('/api/operations/purchase-orders/:id/status', canPo, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const id = String(req.params.id ?? '');
    const nextStatus = String(req.body?.status ?? '').trim() as PurchaseOrderStatus;

    try {
      const poRows = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1);
      if (poRows.length === 0) return res.status(404).json({ ok: false, message: 'Purchase Order not found.' });
      const po = poRows[0];
      const current = po.status as PurchaseOrderStatus;

      if (!canTransitionPurchaseOrderStatus(current, nextStatus)) {
        return res.status(400).json({ ok: false, message: `Cannot move PO from "${current}" to "${nextStatus}".` });
      }

      const items = await db.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, id));
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        const updates: Record<string, unknown> = { status: nextStatus, updatedAt: nowIso };
        if (nextStatus === 'approved') updates.approvedByUserId = actor.id;
        if (nextStatus === 'ordered') {
          updates.orderedAt = nowIso;
          for (const item of items) {
            await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: po.targetWarehouseId,
              incomingDelta: item.quantityOrdered,
            });
          }
        }
        if (nextStatus === 'cancelled' && current === 'ordered') {
          for (const item of items) {
            const unreceived = Math.max(0, item.quantityOrdered - item.quantityReceived);
            if (unreceived > 0) {
              await upsertBalanceAndSyncLegacyStock(tx, {
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: po.targetWarehouseId,
                incomingDelta: -unreceived,
              });
            }
          }
        }
        await tx.update(purchaseOrders).set(updates).where(eq(purchaseOrders.id, id));
      });

      await writeAuditLog(db, actor.id, 'purchase_order_status_updated', 'purchase_orders', id, {
        fromStatus: current,
        toStatus: nextStatus,
      });

      await emitAdminNotification(db, {
        category: 'purchase_order',
        title: `Purchase Order ${po.poNumber} Updated`,
        message: `PO ${po.poNumber} transitioned from "${current}" to "${nextStatus}" by ${actor.email}.`,
        severity: nextStatus === 'cancelled' ? 'warning' : 'info',
        targetEntity: 'purchase_orders',
        targetId: id,
        createdByUserId: actor.id,
      });

      const whMap = await resolveWarehousePartnerUserMap(db, [po.targetWarehouseId]);
      const targetOwner = whMap.get(po.targetWarehouseId)?.partnerUserId;
      if (targetOwner) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: targetOwner,
          category: 'inventory',
          messageGroup: 'operational',
          notificationType: `po_${nextStatus}`,
          title: `Purchase Order ${po.poNumber}: ${nextStatus.toUpperCase()}`,
          message: `PO ${po.poNumber} berubah status dari ${current} menjadi ${nextStatus}.`,
          relatedEntityType: 'purchase_orders',
          relatedRecordId: id,
          priority: 'normal',
          idempotencyKey: `po_status:${id}:${nextStatus}:${targetOwner}`,
        });
      }

      return res.json({ ok: true, message: `PO ${po.poNumber} transitioned to ${nextStatus}.` });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to update PO.' });
    }
  });

  app.post('/api/operations/purchase-orders/:id/receipts', canDashboard, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    if (
      !hasOperationalCapability(actor.roleCode, actor.secondaryRoles, 'inventory.adjust') &&
      !hasOperationalCapability(actor.roleCode, actor.secondaryRoles, 'purchase_orders.manage')
    ) {
      return res.status(403).json({
        ok: false,
        message: 'Insufficient permissions: inventory or procurement authority required for goods receipts.',
      });
    }
    const poId = String(req.params.id ?? '');
    const idempotencyKey = req.body?.idempotencyKey ? String(req.body.idempotencyKey).trim() : null;
    const notes = String(req.body?.notes ?? '').trim() || null;
    const receivedLines = Array.isArray(req.body?.items) ? req.body.items : [];

    if (receivedLines.length === 0) {
      return res.status(400).json({ ok: false, message: 'Provide at least one received quantity line.' });
    }

    try {
      if (idempotencyKey) {
        const dup = await db.select().from(goodsReceipts).where(eq(goodsReceipts.idempotencyKey, idempotencyKey)).limit(1);
        if (dup.length > 0) {
          return res.json({ ok: true, idempotentReplay: true, receipt: dup[0] });
        }
      }

      const poRows = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, poId)).limit(1);
      if (poRows.length === 0) return res.status(404).json({ ok: false, message: 'Purchase Order not found.' });
      const po = poRows[0];

      if (!['ordered', 'partially_received'].includes(po.status)) {
        return res.status(400).json({ ok: false, message: 'Goods receipts are only permitted when PO is ordered or partially received.' });
      }

      const poItems = await db.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, poId));
      const poItemMap = new Map(poItems.map((i) => [i.id, i]));

      const receiptId = crypto.randomUUID();
      const receiptNumber = generateOperationalCode('GRN', crypto.randomBytes(3).toString('hex'));

      await db.transaction(async (tx) => {
        await tx.insert(goodsReceipts).values({
          id: receiptId,
          receiptNumber,
          purchaseOrderId: poId,
          warehouseId: po.targetWarehouseId,
          receivedByUserId: actor.id,
          idempotencyKey,
          notes,
        });

        const updatedTracker: { quantityOrdered: number; quantityReceivedAfter: number }[] = [];
        const lineQtyByPoItem = new Map<string, number>();

        for (const l of receivedLines) {
          const poItemId = String(l?.poItemId ?? '').trim();
          const qty = Math.floor(Number(l?.quantityReceived ?? 0));
          const poItem = poItemMap.get(poItemId);
          if (!poItem || !Number.isInteger(qty) || qty <= 0) continue;

          const remaining = poItem.quantityOrdered - poItem.quantityReceived;
          if (qty > remaining) {
            throw new Error(`Received qty (${qty}) exceeds remaining ordered qty (${remaining}) for ${poItem.productNameSnapshot}.`);
          }

          lineQtyByPoItem.set(poItemId, qty);
          await tx.insert(goodsReceiptItems).values({
            id: crypto.randomUUID(),
            goodsReceiptId: receiptId,
            poItemId,
            productId: poItem.productId,
            variantId: poItem.variantId,
            quantityReceived: qty,
            conditionNotes: l?.conditionNotes ? String(l.conditionNotes).trim() : null,
          });

          await tx
            .update(purchaseOrderItems)
            .set({ quantityReceived: poItem.quantityReceived + qty })
            .where(eq(purchaseOrderItems.id, poItemId));

          const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
            productId: poItem.productId,
            variantId: poItem.variantId,
            warehouseId: po.targetWarehouseId,
            availableDelta: qty,
            incomingDelta: -qty,
          });

          const whOwner = await getWarehouseOwnerMeta(tx, po.targetWarehouseId);
          await tx.insert(inventoryMovements).values({
            id: crypto.randomUUID(),
            productId: poItem.productId,
            variantId: poItem.variantId,
            warehouseId: po.targetWarehouseId,
            movementType: 'purchase_receipt',
            quantityDelta: qty,
            quantityBefore: beforeAvailable,
            quantityAfter: afterAvailable,
            referenceType: 'goods_receipt',
            referenceId: receiptId,
            stockOwnerType: whOwner.stockOwnerType,
            stockOwnerPartnerId: whOwner.stockOwnerPartnerId,
            reason: `Goods receipt ${receiptNumber} for PO ${po.poNumber}`,
            actorUserId: actor.id,
          });
        }

        if (lineQtyByPoItem.size === 0) {
          throw new Error('No positive receipt quantities were provided.');
        }

        for (const item of poItems) {
          const added = lineQtyByPoItem.get(item.id) ?? 0;
          updatedTracker.push({
            quantityOrdered: item.quantityOrdered,
            quantityReceivedAfter: item.quantityReceived + added,
          });
        }

        const nextPoStatus = computePoStatusAfterReceipt(updatedTracker);
        await tx
          .update(purchaseOrders)
          .set({ status: nextPoStatus, updatedAt: new Date().toISOString() })
          .where(eq(purchaseOrders.id, poId));
      });

      await writeAuditLog(db, actor.id, 'goods_receipt_recorded', 'goods_receipts', receiptId, {
        poId,
        poNumber: po.poNumber,
        receiptNumber,
      });

      const whMap = await resolveWarehousePartnerUserMap(db, [po.targetWarehouseId]);
      const targetInfo = whMap.get(po.targetWarehouseId);
      if (targetInfo?.partnerUserId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: targetInfo.partnerUserId,
          category: 'inventory',
          messageGroup: 'operational',
          notificationType: 'goods_receipt_recorded',
          title: `Penerimaan Stok ${receiptNumber} Selesai`,
          message: `Penerimaan barang ${receiptNumber} untuk PO ${po.poNumber} di ${targetInfo.warehouseName} telah diposting ke stok.`,
          relatedEntityType: 'goods_receipts',
          relatedRecordId: receiptId,
          priority: 'normal',
          idempotencyKey: `grn:${receiptId}:${targetInfo.partnerUserId}`,
        });
      }

      return res.status(201).json({ ok: true, id: receiptId, receiptNumber, message: `Goods receipt ${receiptNumber} posted to inventory.` });
    } catch (err) {
      return res.status(400).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to post goods receipt.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 7. Order Management, Payment Verification, Fulfillments & Returns
  // ---------------------------------------------------------------------------
  app.get('/api/operations/orders', canDashboard, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const warehouseFilter = typeof req.query.warehouseId === 'string' ? req.query.warehouseId.trim() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    try {
      const [orderRows, itemRows, payRows, histRows, fulRows] = await Promise.all([
        db
          .select({
            id: orders.id,
            orderNumber: orders.orderNumber,
            buyerUserId: orders.buyerUserId,
            buyerName: users.fullName,
            buyerEmail: users.email,
            guestName: orders.guestName,
            guestEmail: orders.guestEmail,
            guestPhone: orders.guestPhone,
            warehouseId: orders.warehouseId,
            fulfillmentPartnerId: orders.fulfillmentPartnerId,
            fulfillmentLocationLabel: orders.fulfillmentLocationLabel,
            fulfillmentStatus: orders.fulfillmentStatus,
            shippingAddressId: orders.shippingAddressId,
            shippingSnapshotJson: orders.shippingSnapshotJson,
            orderChannel: orders.orderChannel,
            orderStatus: orders.orderStatus,
            priceTierSnapshot: orders.priceTierSnapshot,
            subtotalAmount: orders.subtotalAmount,
            shippingCostAmount: orders.shippingCostAmount,
            discountAmount: orders.discountAmount,
            totalAmount: orders.totalAmount,
            currency: orders.currency,
            notes: orders.notes,
            createdAt: orders.createdAt,
            updatedAt: orders.updatedAt,
          })
          .from(orders)
          .leftJoin(users, eq(orders.buyerUserId, users.id))
          .orderBy(desc(orders.createdAt)),
        db.select().from(orderItems),
        db.select().from(payments),
        db.select().from(orderStatusHistory).orderBy(desc(orderStatusHistory.createdAt)),
        db.select().from(fulfillments).orderBy(desc(fulfillments.createdAt)),
      ]);

      const itemsMap = new Map<string, typeof itemRows>();
      for (const i of itemRows) {
        const list = itemsMap.get(i.orderId) ?? [];
        list.push(i);
        itemsMap.set(i.orderId, list);
      }
      const payMap = new Map(payRows.map((p) => [p.orderId, p]));
      const histMap = new Map<string, typeof histRows>();
      for (const h of histRows) {
        const list = histMap.get(h.orderId) ?? [];
        list.push(h);
        histMap.set(h.orderId, list);
      }
      const fulMap = new Map<string, typeof fulRows>();
      for (const f of fulRows) {
        const list = fulMap.get(f.orderId) ?? [];
        list.push(f);
        fulMap.set(f.orderId, list);
      }

      const hydrated = orderRows.map((o) => {
        let shippingSnapshot = null;
        try {
          shippingSnapshot = o.shippingSnapshotJson ? JSON.parse(o.shippingSnapshotJson) : null;
        } catch {
          shippingSnapshot = null;
        }
        return {
          ...o,
          buyerName: o.buyerName ?? o.guestName ?? 'Guest Customer',
          buyerEmail: o.buyerEmail ?? o.guestEmail ?? null,
          shippingSnapshot,
          items: itemsMap.get(o.id) ?? [],
          payment: payMap.get(o.id) ?? null,
          statusHistory: histMap.get(o.id) ?? [],
          fulfillments: fulMap.get(o.id) ?? [],
        };
      });

      const filtered = hydrated.filter((o) => {
        if (warehouseFilter && o.warehouseId !== warehouseFilter) return false;
        if (statusFilter === 'pending') {
          if (!['pending', 'awaiting_payment', 'pending_payment', 'payment_pending_verification', 'draft'].includes(o.orderStatus)) {
            return false;
          }
        } else if (statusFilter === 'processing') {
          if (!['paid', 'confirmed', 'processing', 'ready_for_fulfillment'].includes(o.orderStatus)) {
            return false;
          }
        } else if (statusFilter === 'shipped') {
          if (o.orderStatus !== 'shipped') return false;
        } else if (statusFilter === 'completed') {
          if (o.orderStatus !== 'completed') return false;
        } else if (statusFilter === 'cancelled') {
          if (!['cancelled', 'return_requested', 'returned'].includes(o.orderStatus)) return false;
        } else if (statusFilter !== 'all' && o.orderStatus !== statusFilter) {
          return false;
        }

        if (!search) return true;
        const itemText = o.items.map((i) => `${i.productNameSnapshot} ${i.skuSnapshot ?? ''}`).join(' ');
        return `${o.orderNumber} ${o.buyerName ?? ''} ${o.buyerEmail ?? ''} ${o.guestPhone ?? ''} ${itemText}`
          .toLowerCase()
          .includes(search);
      });

      const counts = {
        total: hydrated.length,
        pending: hydrated.filter((o) =>
          ['pending', 'awaiting_payment', 'pending_payment', 'payment_pending_verification'].includes(o.orderStatus)
        ).length,
        processing: hydrated.filter((o) =>
          ['paid', 'confirmed', 'processing', 'ready_for_fulfillment', 'shipped'].includes(o.orderStatus)
        ).length,
        completed: hydrated.filter((o) => o.orderStatus === 'completed').length,
        cancelled: hydrated.filter((o) => ['cancelled', 'returned'].includes(o.orderStatus)).length,
      };

      return res.json({ items: filtered, counts });
    } catch (err) {
      return res.status(500).json({ items: [], message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  app.patch('/api/operations/orders/:id/status', canOrders, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const orderId = String(req.params.id ?? '');
    const nextOrderStatus = req.body?.orderStatus ? (String(req.body.orderStatus).trim() as OrderStatus) : null;
    const nextPaymentStatus = req.body?.paymentStatus ? String(req.body.paymentStatus).trim() : null;
    const reason = String(req.body?.reason ?? '').trim() || null;

    try {
      const orderRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (orderRows.length === 0) return res.status(404).json({ ok: false, message: 'Order not found.' });
      const order = orderRows[0];
      const currentStatus = order.orderStatus as OrderStatus;

      if (nextOrderStatus && nextOrderStatus !== currentStatus) {
        const allowed = getAllowedNextOrderStatuses(currentStatus, 'admin');
        if (!allowed.includes(nextOrderStatus)) {
          return res.status(400).json({
            ok: false,
            message: `Invalid status transition from "${currentStatus}" to "${nextOrderStatus}".`,
          });
        }
      }

      if (
        nextPaymentStatus &&
        !hasOperationalCapability(actor.roleCode, actor.secondaryRoles, 'payments.verify')
      ) {
        return res.status(403).json({
          ok: false,
          message: 'Payment verification authority ("payments.verify") is required to update payment status.',
        });
      }

      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const whId = order.warehouseId || 'wh-main-central';
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        if (nextPaymentStatus) {
          const payUpdates: Record<string, unknown> = { paymentStatus: nextPaymentStatus };
          if (nextPaymentStatus === 'paid') {
            payUpdates.paidAt = nowIso;
            payUpdates.amountPaid = order.totalAmount;
          }
          await tx.update(payments).set(payUpdates).where(eq(payments.orderId, orderId));
        }

        if (nextOrderStatus && nextOrderStatus !== currentStatus) {
          await tx
            .update(orders)
            .set({ orderStatus: nextOrderStatus, updatedAt: nowIso })
            .where(eq(orders.id, orderId));

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId,
            fromStatus: currentStatus,
            toStatus: nextOrderStatus,
            changedByUserId: actor.id,
            reason,
          });

          const wasReserved = isStockReservedStatus(currentStatus);

          if (wasReserved && nextOrderStatus === 'cancelled') {
            await releaseOrderStockReservationsTx(tx, {
              orderId,
              orderNumber: order.orderNumber,
              fallbackWarehouseId: whId,
              items,
              actorUserId: actor.id,
              reason: `Released reserved stock upon order ${order.orderNumber} cancellation`,
            });
          } else if (wasReserved && isStockCommittedStatus(nextOrderStatus)) {
            await commitOrderStockReservationsTx(tx, {
              orderId,
              fallbackWarehouseId: whId,
              items,
            });
          }
        }
      });

      await writeAuditLog(db, actor.id, 'order_status_updated', 'orders', orderId, {
        orderNumber: order.orderNumber,
        fromStatus: currentStatus,
        toStatus: nextOrderStatus,
        nextPaymentStatus,
      });

      if (nextOrderStatus === 'cancelled' || nextOrderStatus === 'returned' || nextPaymentStatus === 'refunded' || nextPaymentStatus === 'failed') {
        await cancelOrReverseOrderCommissions(
          db,
          orderId,
          actor.id,
          `Status pesanan diubah ke ${nextOrderStatus ?? nextPaymentStatus}`
        ).catch(() => undefined);
      } else {
        if (nextPaymentStatus === 'paid' || nextOrderStatus === 'completed' || String(nextOrderStatus) === 'delivered') {
          await evaluateAndRecordOrderCommissions(db, orderId, actor.id).catch(() => undefined);
        }
        if (nextOrderStatus === 'completed' || String(nextOrderStatus) === 'delivered') {
          await autoApproveCommissionOnOrderDelivered(db, orderId, actor.id).catch(() => undefined);
        }
      }

      if (order.buyerUserId) {
        if (nextPaymentStatus === 'paid') {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'payment',
            messageGroup: 'transactional',
            notificationType: 'payment_verified',
            title: `Pembayaran Pesanan ${order.orderNumber} Terverifikasi`,
            message: `Pembayaran sebesar Rp ${order.totalAmount.toLocaleString('id-ID')} untuk pesanan ${order.orderNumber} telah diverifikasi.`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: 'high',
            idempotencyKey: `pay_verified:${orderId}`,
            emailTemplateKey: 'payment_confirmation',
            whatsappTemplateKey: 'wa_payment_verified',
            templateVariables: {
              orderNumber: order.orderNumber,
              amount: `Rp ${order.totalAmount.toLocaleString('id-ID')}`,
              currency: order.currency,
            },
          });
        } else if (nextPaymentStatus === 'refunded') {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'payment',
            messageGroup: 'transactional',
            notificationType: 'refund_completed',
            title: `Pengembalian Dana ${order.orderNumber} Selesai`,
            message: `Pengembalian dana untuk pesanan ${order.orderNumber} telah selesai diproses setelah verifikasi.`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: 'high',
            idempotencyKey: `refund_done:${orderId}`,
            emailTemplateKey: 'order_status_update',
            templateVariables: { orderNumber: order.orderNumber, status: 'refunded' },
          });
        }

        if (nextOrderStatus && nextOrderStatus !== currentStatus) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'order',
            messageGroup: 'transactional',
            notificationType: `order_status_${nextOrderStatus}`,
            title: `Status Pesanan ${order.orderNumber}: ${nextOrderStatus.toUpperCase()}`,
            message: `Pesanan ${order.orderNumber} diperbarui ke status ${nextOrderStatus}.`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: nextOrderStatus === 'shipped' || nextOrderStatus === 'completed' ? 'high' : 'normal',
            idempotencyKey: `order_status:${orderId}:${nextOrderStatus}`,
            emailTemplateKey: 'order_status_update',
            whatsappTemplateKey:
              nextOrderStatus === 'shipped'
                ? 'wa_order_shipped'
                : nextOrderStatus === 'completed'
                  ? 'wa_order_completed'
                  : null,
            templateVariables: { orderNumber: order.orderNumber, status: nextOrderStatus },
          });
        }
      }

      return res.json({ ok: true, message: `Order ${order.orderNumber} updated.` });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to update order.' });
    }
  });

  app.post('/api/operations/orders/:id/fulfillments', canFulfillment, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const orderId = String(req.params.id ?? '');
    const warehouseId = String(req.body?.warehouseId ?? '').trim();
    const courierName = String(req.body?.courierName ?? '').trim() || null;
    const trackingNumber = String(req.body?.trackingNumber ?? '').trim() || null;
    const nextStatus = String(req.body?.status ?? 'picking').trim() as FulfillmentStatus;
    const notes = String(req.body?.notes ?? '').trim() || null;

    try {
      const orderRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (orderRows.length === 0) return res.status(404).json({ ok: false, message: 'Order not found.' });
      const order = orderRows[0];
      const whId = warehouseId || order.warehouseId || 'wh-main-central';
      const nowIso = new Date().toISOString();
      const fulId = crypto.randomUUID();
      const fulNumber = generateOperationalCode('FUL', crypto.randomBytes(3).toString('hex'));

      await db.transaction(async (tx) => {
        await tx.insert(fulfillments).values({
          id: fulId,
          fulfillmentNumber: fulNumber,
          orderId,
          warehouseId: whId,
          status: nextStatus,
          courierName,
          trackingNumber,
          pickedByUserId: ['picking', 'packing', 'ready_to_ship', 'shipped', 'delivered'].includes(nextStatus)
            ? actor.id
            : null,
          packedByUserId: ['packing', 'ready_to_ship', 'shipped', 'delivered'].includes(nextStatus)
            ? actor.id
            : null,
          dispatchedAt: nextStatus === 'shipped' || nextStatus === 'delivered' ? nowIso : null,
          deliveredAt: nextStatus === 'delivered' ? nowIso : null,
          notes,
        });

        await tx
          .update(orders)
          .set({
            fulfillmentStatus: nextStatus,
            deliveryCourier: courierName ?? order.deliveryCourier,
            deliveryTrackingNumber: trackingNumber ?? order.deliveryTrackingNumber,
            shippedAt: nextStatus === 'shipped' ? (order.shippedAt ?? nowIso) : order.shippedAt,
            deliveredAt: nextStatus === 'delivered' ? nowIso : order.deliveredAt,
            orderStatus:
              nextStatus === 'delivered'
                ? 'completed'
                : nextStatus === 'shipped'
                  ? 'shipped'
                  : nextStatus === 'ready_to_ship'
                    ? 'ready_for_fulfillment'
                    : 'processing',
            updatedAt: nowIso,
          })
          .where(eq(orders.id, orderId));

        if (nextStatus === 'shipped' || nextStatus === 'delivered') {
          const activeRes = await tx
            .select()
            .from(stockReservations)
            .where(and(eq(stockReservations.orderId, orderId), eq(stockReservations.status, 'active')));
          if (activeRes.length > 0) {
            for (const r of activeRes) {
              await upsertBalanceAndSyncLegacyStock(tx, {
                productId: r.productId,
                variantId: r.variantId,
                warehouseId: r.warehouseId,
                reservedDelta: -r.quantityReserved,
              });
            }
            await tx
              .update(stockReservations)
              .set({ status: 'committed', updatedAt: nowIso })
              .where(eq(stockReservations.orderId, orderId));
          }
        }
      });

      await writeAuditLog(db, actor.id, 'fulfillment_created', 'fulfillments', fulId, {
        orderId,
        fulfillmentNumber: fulNumber,
        status: nextStatus,
        courierName,
        trackingNumber,
      });

      if (nextStatus === 'delivered') {
        await autoApproveCommissionOnOrderDelivered(db, orderId, actor.id).catch(() => undefined);
      }

      return res.status(201).json({ ok: true, id: fulId, fulfillmentNumber: fulNumber, message: `Fulfillment ${fulNumber} saved.` });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to create fulfillment.' });
    }
  });

  app.patch('/api/operations/fulfillments/:id', canFulfillment, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const id = String(req.params.id ?? '');
    const nextStatus = req.body?.status ? (String(req.body.status).trim() as FulfillmentStatus) : null;

    try {
      const rows = await db.select().from(fulfillments).where(eq(fulfillments.id, id)).limit(1);
      if (rows.length === 0) return res.status(404).json({ ok: false, message: 'Fulfillment not found.' });
      const ful = rows[0];

      if (nextStatus && nextStatus !== ful.status && !canTransitionFulfillmentStatus(ful.status as FulfillmentStatus, nextStatus)) {
        return res.status(400).json({ ok: false, message: `Invalid fulfillment transition from "${ful.status}" to "${nextStatus}".` });
      }

      const nowIso = new Date().toISOString();
      await db.transaction(async (tx) => {
        const updates: Record<string, unknown> = { updatedAt: nowIso };
        if (req.body?.courierName !== undefined) updates.courierName = String(req.body.courierName ?? '').trim() || null;
        if (req.body?.trackingNumber !== undefined) updates.trackingNumber = String(req.body.trackingNumber ?? '').trim() || null;
        if (req.body?.notes !== undefined) updates.notes = String(req.body.notes ?? '').trim() || null;
        if (nextStatus) {
          updates.status = nextStatus;
          if (nextStatus === 'packing') updates.packedByUserId = actor.id;
          if (nextStatus === 'shipped') updates.dispatchedAt = nowIso;
          if (nextStatus === 'delivered') updates.deliveredAt = nowIso;

          await tx
            .update(orders)
            .set({
              fulfillmentStatus: nextStatus,
              deliveryCourier:
                req.body?.courierName !== undefined
                  ? (String(req.body.courierName ?? '').trim() || null)
                  : undefined,
              deliveryTrackingNumber:
                req.body?.trackingNumber !== undefined
                  ? (String(req.body.trackingNumber ?? '').trim() || null)
                  : undefined,
              shippedAt: nextStatus === 'shipped' ? nowIso : undefined,
              deliveredAt: nextStatus === 'delivered' ? nowIso : undefined,
              orderStatus:
                nextStatus === 'delivered'
                  ? 'completed'
                  : nextStatus === 'shipped'
                    ? 'shipped'
                    : nextStatus === 'ready_to_ship'
                      ? 'ready_for_fulfillment'
                      : 'processing',
              updatedAt: nowIso,
            })
            .where(eq(orders.id, ful.orderId));

          if (nextStatus === 'shipped' || nextStatus === 'delivered') {
            const activeRes = await tx
              .select()
              .from(stockReservations)
              .where(and(eq(stockReservations.orderId, ful.orderId), eq(stockReservations.status, 'active')));
            for (const r of activeRes) {
              await upsertBalanceAndSyncLegacyStock(tx, {
                productId: r.productId,
                variantId: r.variantId,
                warehouseId: r.warehouseId,
                reservedDelta: -r.quantityReserved,
              });
            }
            if (activeRes.length > 0) {
              await tx
                .update(stockReservations)
                .set({ status: 'committed', updatedAt: nowIso })
                .where(eq(stockReservations.orderId, ful.orderId));
            }
          }
        }
        await tx.update(fulfillments).set(updates).where(eq(fulfillments.id, id));
      });

      if (nextStatus === 'delivered') {
        await autoApproveCommissionOnOrderDelivered(db, ful.orderId, actor.id).catch(() => undefined);
      }

      return res.json({ ok: true, message: 'Fulfillment updated cleanly.' });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to update fulfillment.' });
    }
  });

  // Returns & Inspection Preparation
  app.get('/api/operations/returns', canDashboard, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [retRows, rItems, ordRows] = await Promise.all([
        db.select().from(returns).orderBy(desc(returns.createdAt)),
        db.select().from(returnItems),
        db.select({ id: orders.id, orderNumber: orders.orderNumber }).from(orders),
      ]);
      const ordMap = new Map(ordRows.map((o) => [o.id, o.orderNumber]));
      const itemsByRet = new Map<string, typeof rItems>();
      for (const it of rItems) {
        const list = itemsByRet.get(it.returnId) ?? [];
        list.push(it);
        itemsByRet.set(it.returnId, list);
      }

      return res.json({
        items: retRows.map((r) => ({
          ...r,
          orderNumber: ordMap.get(r.orderId) ?? r.orderId,
          items: itemsByRet.get(r.id) ?? [],
        })),
      });
    } catch (err) {
      return res.status(500).json({ items: [], message: err instanceof Error ? err.message : 'Failed.' });
    }
  });

  app.post('/api/orders/:id/returns', async (req: Request, res: Response) => {
    const db = getDb();
    if (!db) return res.status(503).json({ ok: false, message: 'Database unavailable.' });
    const user = await resolveSessionUser(req);
    const orderId = String(req.params.id ?? '');
    const reason = String(req.body?.reason ?? '').trim();
    const lines = Array.isArray(req.body?.items) ? req.body.items : [];

    if (reason.length < 5) {
      return res.status(400).json({ ok: false, message: 'Provide a clear return reason (at least 5 characters).' });
    }

    try {
      const orderRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (orderRows.length === 0) return res.status(404).json({ ok: false, message: 'Order not found.' });
      const order = orderRows[0];

      // Buyers (Member or verified Guest) can request return for their own shipped/completed order; staff/admin for any order
      const isStaff = Boolean(
        user && ['admin', 'super_admin', 'order_manager', 'warehouse_manager', 'operations_manager'].includes(user.roleCode)
      );
      const isMemberOwner = Boolean(user && order.buyerUserId && order.buyerUserId === user.id);
      let isVerifiedGuest = false;
      if (!isStaff && !isMemberOwner && !order.buyerUserId) {
        const { orderNumber: lookupOrdNum, contact: lookupContact, normalizedEmail, normalizedDigits } =
          normalizeOrderLookupInput(
            typeof req.body?.orderNumber === 'string' ? req.body.orderNumber : order.orderNumber,
            typeof req.body?.contact === 'string' ? req.body.contact : ''
          );
        if (lookupOrdNum === order.orderNumber.toUpperCase() && lookupContact.length >= 4) {
          let snapPhone: string | null = null;
          try {
            const parsedSnap = order.shippingSnapshotJson
              ? (JSON.parse(order.shippingSnapshotJson) as { phoneWhatsapp?: string | null })
              : null;
            snapPhone = parsedSnap?.phoneWhatsapp ?? null;
          } catch {
            snapPhone = null;
          }
          const emailOk =
            Boolean(order.guestEmail) &&
            normalizedEmail.includes('@') &&
            order.guestEmail!.trim().toLowerCase() === normalizedEmail;
          const phoneCandidates = [order.guestPhone, snapPhone]
            .filter((v): v is string => Boolean(v && v.trim()))
            .map((v) => normalizeOrderLookupInput('', v).normalizedDigits)
            .filter((d) => d.length >= 8);
          const phoneOk = normalizedDigits.length >= 8 && phoneCandidates.includes(normalizedDigits);
          isVerifiedGuest = emailOk || phoneOk;
        }
      }

      if (!isStaff && !isMemberOwner && !isVerifiedGuest) {
        return res.status(403).json({ ok: false, message: 'Unauthorized to request return for this order.' });
      }
      if (!['shipped', 'completed'].includes(order.orderStatus)) {
        return res.status(400).json({ ok: false, message: 'Returns can only be requested on shipped or completed orders.' });
      }

      const oItems = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const oItemMap = new Map(oItems.map((i) => [i.id, i]));
      const returnId = crypto.randomUUID();
      const returnNumber = generateOperationalCode('RET', crypto.randomBytes(3).toString('hex'));

      await db.transaction(async (tx) => {
        await tx.insert(returns).values({
          id: returnId,
          returnNumber,
          orderId,
          warehouseId: order.warehouseId || 'wh-main-central',
          requestedByUserId: user?.id ?? null,
          status: 'requested',
          reason,
          refundPrepStatus: 'none',
        });

        const itemsToInsert = lines.length > 0 ? lines : oItems.map((i) => ({ orderItemId: i.id, quantityRequested: i.quantity }));
        for (const l of itemsToInsert) {
          const oi = oItemMap.get(String(l?.orderItemId ?? ''));
          const qty = Math.floor(Number(l?.quantityRequested ?? 0));
          if (!oi || !Number.isInteger(qty) || qty <= 0 || qty > oi.quantity) {
            throw new Error('Invalid return item quantity.');
          }
          await tx.insert(returnItems).values({
            id: crypto.randomUUID(),
            returnId,
            orderItemId: oi.id,
            productId: oi.productId,
            variantId: oi.variantId,
            quantityRequested: qty,
            conditionStatus: 'pending_inspection',
          });
        }

        await tx
          .update(orders)
          .set({ orderStatus: 'return_requested', updatedAt: new Date().toISOString() })
          .where(eq(orders.id, orderId));

        await tx.insert(orderStatusHistory).values({
          id: crypto.randomUUID(),
          orderId,
          fromStatus: order.orderStatus,
          toStatus: 'return_requested',
          changedByUserId: user?.id ?? null,
          reason: `Return ${returnNumber} requested: ${reason}`,
        });
      });

      if (order.buyerUserId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: order.buyerUserId,
          category: 'order',
          messageGroup: 'transactional',
          notificationType: 'return_requested',
          title: `Pengajuan Pengembalian ${returnNumber} Diproses`,
          message: `Pengajuan pengembalian untuk pesanan ${order.orderNumber} (${returnNumber}) telah diterima untuk inspeksi gudang.`,
          relatedEntityType: 'returns',
          relatedRecordId: returnId,
          priority: 'normal',
          idempotencyKey: `return_req:${returnId}:${order.buyerUserId}`,
        });
      }

      await notifyAdminsDirectInAppOnly(db, {
        category: 'order',
        notificationType: 'return_requested',
        title: `Pengajuan Retur Baru (${returnNumber})`,
        message: `Retur ${returnNumber} untuk pesanan ${order.orderNumber} menunggu inspeksi gudang.`,
        relatedEntityType: 'returns',
        relatedRecordId: returnId,
        priority: 'normal',
        roleCodes: ['super_admin', 'admin', 'warehouse_manager', 'operations_manager'],
      });

      return res.status(201).json({ ok: true, id: returnId, returnNumber, message: `Return ${returnNumber} submitted for warehouse inspection.` });
    } catch (err) {
      return res.status(400).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to submit return.' });
    }
  });

  app.patch('/api/operations/returns/:id/inspect', canReturns, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const id = String(req.params.id ?? '');
    const rawStatus = String(req.body?.status ?? '').trim();
    const nextStatus = (rawStatus === 'inspecting' ? 'under_inspection' : rawStatus) as ReturnStatus;
    const inspectionNotes = String(req.body?.inspectionNotes ?? '').trim() || null;

    try {
      const retRows = await db.select().from(returns).where(eq(returns.id, id)).limit(1);
      if (retRows.length === 0) return res.status(404).json({ ok: false, message: 'Return record not found.' });
      const ret = retRows[0];

      if (!canTransitionReturnStatus(ret.status as ReturnStatus, nextStatus)) {
        return res.status(400).json({
          ok: false,
          message: `Cannot transition return from "${ret.status}" to "${nextStatus}". Warehouse inspection must precede approval.`,
        });
      }

      const rItems = await db.select().from(returnItems).where(eq(returnItems.returnId, id));
      const rawInspected = Array.isArray(req.body?.inspectedItems) ? req.body.inspectedItems : null;
      const inspectedByOrderItemId = new Map<string, { goodQty: number; damagedQty: number }>();
      if (rawInspected) {
        for (const row of rawInspected) {
          const oiId = String(row?.orderItemId ?? '').trim();
          if (!oiId) continue;
          inspectedByOrderItemId.set(oiId, {
            goodQty: Math.max(0, Math.floor(Number(row?.goodQuantity ?? row?.quantityApprovedRestock ?? 0))),
            damagedQty: Math.max(0, Math.floor(Number(row?.damagedQuantity ?? row?.quantityDamaged ?? 0))),
          });
        }
      }
      const markRefundCompleted = Boolean(req.body?.markRefundCompleted);
      const nowIso = new Date().toISOString();
      const updatedRItemsForCommission: Array<{
        orderItemId: string;
        quantityRequested: number;
        quantityApprovedRestock?: number;
        quantityDamaged?: number;
      }> = [];

      await db.transaction(async (tx) => {
        const ordRows = await tx
          .select({ id: orders.id, totalAmount: orders.totalAmount })
          .from(orders)
          .where(eq(orders.id, ret.orderId))
          .limit(1);
        const ordItemRows = await tx
          .select({ id: orderItems.id, quantity: orderItems.quantity })
          .from(orderItems)
          .where(eq(orderItems.orderId, ret.orderId));
        const totalOrderedQty = ordItemRows.reduce((s, it) => s + Number(it.quantity || 0), 0);
        const totalReturnedApprovedQty = rItems.reduce((s, item) => {
          const spec = inspectedByOrderItemId.get(item.orderItemId);
          if (spec) return s + Math.min(item.quantityRequested, spec.goodQty + spec.damagedQty);
          return s + (nextStatus === 'approved_restock' || nextStatus === 'approved_damaged' ? item.quantityRequested : 0);
        }, 0);
        const isPartialReturn = totalReturnedApprovedQty > 0 && totalReturnedApprovedQty < totalOrderedQty;
        const resolvedRefundStatus = markRefundCompleted
          ? isPartialReturn
            ? 'partial_refund'
            : 'refund_completed'
          : 'refund_pending';

        await tx
          .update(returns)
          .set({
            status: nextStatus,
            inspectionNotes: inspectionNotes ?? ret.inspectionNotes,
            inspectedByUserId: actor.id,
            refundPrepStatus:
              nextStatus === 'approved_restock' || nextStatus === 'approved_damaged'
                ? markRefundCompleted
                  ? 'refunded'
                  : 'pending_finance'
                : ret.refundPrepStatus,
            updatedAt: nowIso,
          })
          .where(eq(returns.id, id));

        if (nextStatus === 'approved_restock' || nextStatus === 'approved_damaged') {
          const retOwner = await getWarehouseOwnerMeta(tx, ret.warehouseId);
          for (const item of rItems) {
            const spec = inspectedByOrderItemId.get(item.orderItemId);
            const goodQty = spec
              ? Math.min(item.quantityRequested, spec.goodQty)
              : nextStatus === 'approved_restock'
                ? item.quantityRequested
                : 0;
            const damagedQty = spec
              ? Math.min(item.quantityRequested - goodQty, spec.damagedQty)
              : nextStatus === 'approved_damaged'
                ? item.quantityRequested
                : 0;

            if (goodQty > 0) {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: ret.warehouseId,
                availableDelta: goodQty,
              });
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: ret.warehouseId,
                movementType: 'customer_return',
                quantityDelta: goodQty,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'return',
                referenceId: ret.id,
                stockOwnerType: retOwner.stockOwnerType,
                stockOwnerPartnerId: retOwner.stockOwnerPartnerId,
                reason: `Verified restock from return ${ret.returnNumber}`,
                actorUserId: actor.id,
              });
            }

            if (damagedQty > 0) {
              const variantKey = item.variantId || '__BASE__';
              const existingExt = await tx
                .select({ id: hubStockExtensions.id })
                .from(hubStockExtensions)
                .where(
                  and(
                    eq(hubStockExtensions.warehouseId, ret.warehouseId),
                    eq(hubStockExtensions.productId, item.productId),
                    eq(hubStockExtensions.variantKey, variantKey)
                  )
                )
                .limit(1);
              if (existingExt.length > 0) {
                await tx
                  .update(hubStockExtensions)
                  .set({
                    quantityUnsellable: sql`${hubStockExtensions.quantityUnsellable} + ${damagedQty}`,
                    updatedByUserId: actor.id,
                    updatedAt: nowIso,
                  })
                  .where(eq(hubStockExtensions.id, existingExt[0].id));
              } else {
                await tx.insert(hubStockExtensions).values({
                  id: crypto.randomUUID(),
                  warehouseId: ret.warehouseId,
                  productId: item.productId,
                  variantId: item.variantId,
                  variantKey,
                  quantityUnsellable: damagedQty,
                  updatedByUserId: actor.id,
                });
              }
            }

            await tx
              .update(returnItems)
              .set({
                quantityApprovedRestock: goodQty,
                quantityDamaged: damagedQty,
                conditionStatus:
                  goodQty > 0 && damagedQty > 0
                    ? 'partial_restock_damaged'
                    : goodQty > 0
                      ? 'good_restocked'
                      : 'damaged_not_restocked',
              })
              .where(eq(returnItems.id, item.id));

            updatedRItemsForCommission.push({
              orderItemId: item.orderItemId,
              quantityRequested: item.quantityRequested,
              quantityApprovedRestock: goodQty,
              quantityDamaged: damagedQty,
            });
          }

          await tx
            .update(orders)
            .set({
              orderStatus: 'returned',
              refundStatus: resolvedRefundStatus,
              refundedAt: markRefundCompleted ? nowIso : undefined,
              updatedAt: nowIso,
            })
            .where(eq(orders.id, ret.orderId));

          if (markRefundCompleted && !isPartialReturn && ordRows.length > 0) {
            await tx
              .update(payments)
              .set({ paymentStatus: 'refunded' })
              .where(eq(payments.orderId, ret.orderId));
          }
        }
      });

      await writeAuditLog(db, actor.id, 'return_inspected', 'returns', id, {
        returnNumber: ret.returnNumber,
        nextStatus,
        inspectionNotes,
      });

      if (nextStatus === 'approved_restock' || nextStatus === 'approved_damaged') {
        await adjustOrderCommissionsOnReturn(
          db,
          ret.orderId,
          ret.id,
          updatedRItemsForCommission.length > 0 ? updatedRItemsForCommission : rItems,
          actor.id,
          `Retur ${ret.returnNumber} disetujui (${nextStatus})`
        ).catch(() => undefined);
      }

      const retOrderRows = await db
        .select({ buyerUserId: orders.buyerUserId, orderNumber: orders.orderNumber })
        .from(orders)
        .where(eq(orders.id, ret.orderId))
        .limit(1);
      const retBuyerId = retOrderRows[0]?.buyerUserId;
      const retOrderNum = retOrderRows[0]?.orderNumber ?? ret.orderId;
      if (retBuyerId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: retBuyerId,
          category: 'order',
          messageGroup: 'transactional',
          notificationType: `return_${nextStatus}`,
          title: `Pembaruan Retur ${ret.returnNumber}`,
          message:
            nextStatus === 'approved_restock' || nextStatus === 'approved_damaged'
              ? `Pengembalian ${ret.returnNumber} untuk pesanan ${retOrderNum} telah disetujui dan diteruskan ke Finance untuk proses refund.`
              : `Status pengembalian ${ret.returnNumber} (pesanan ${retOrderNum}) diperbarui menjadi ${nextStatus}.`,
          relatedEntityType: 'returns',
          relatedRecordId: id,
          priority: 'high',
          idempotencyKey: `return_inspected:${id}:${nextStatus}`,
          emailTemplateKey: 'order_status_update',
          templateVariables: { orderNumber: retOrderNum, status: `retur_${nextStatus}` },
        });
      }

      return res.json({ ok: true, message: `Return ${ret.returnNumber} updated to ${nextStatus}.` });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Unable to process inspection.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 10. Unified Central & Hub Stok Opname Management
  // ---------------------------------------------------------------------------
  app.get('/api/operations/stock-opnames', canDashboard, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const warehouseFilter = typeof req.query.warehouseId === 'string' ? req.query.warehouseId.trim() : '';
    const scopeFilter = typeof req.query.locationScope === 'string' ? req.query.locationScope.trim() : '';
    try {
      const [opRows, itemRows, whRows, prodRows, userRows] = await Promise.all([
        db.select().from(stockOpnames).orderBy(desc(stockOpnames.createdAt)),
        db.select().from(stockOpnameItems),
        db.select().from(warehouses),
        db.select({ id: products.id, name: products.name, sku: products.sku }).from(products),
        db.select({ id: users.id, fullName: users.fullName }).from(users),
      ]);

      const whMap = new Map(whRows.map((w) => [w.id, w]));
      const prodMap = new Map(prodRows.map((p) => [p.id, p]));
      const userMap = new Map(userRows.map((u) => [u.id, u.fullName]));

      const itemsByOpname = new Map<string, Array<Record<string, unknown>>>();
      for (const it of itemRows) {
        const list = itemsByOpname.get(it.opnameId) ?? [];
        const p = prodMap.get(it.productId);
        list.push({
          ...it,
          productName: p?.name ?? it.productId,
          productSku: p?.sku ?? null,
        });
        itemsByOpname.set(it.opnameId, list);
      }

      const filtered = opRows.filter((op) => {
        if (warehouseFilter && op.warehouseId !== warehouseFilter) return false;
        if (scopeFilter && op.locationScope !== scopeFilter) return false;
        return true;
      });

      return res.json({
        ok: true,
        items: filtered.map((op) => {
          const opItems = itemsByOpname.get(op.id) ?? [];
          const wh = whMap.get(op.warehouseId);
          return {
            ...op,
            warehouseName: wh?.name ?? op.warehouseId,
            warehouseCode: wh?.code ?? null,
            countedByName: op.countedByUserId ? userMap.get(op.countedByUserId) ?? op.countedByUserId : null,
            reviewedByName: op.reviewedByUserId ? userMap.get(op.reviewedByUserId) ?? op.reviewedByUserId : null,
            totalItemsCounted: opItems.length,
            totalVarianceQty: opItems.reduce((s, x) => s + Number(x.varianceQty ?? 0), 0),
            items: opItems,
          };
        }),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        items: [],
        message: err instanceof Error ? err.message : 'Gagal memuat riwayat stok opname.',
      });
    }
  });

  app.post('/api/operations/stock-opnames', canInventory, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const warehouseId = String(req.body?.warehouseId ?? '').trim();
    const notes = req.body?.notes ? String(req.body.notes).trim() : null;
    const submitImmediately = Boolean(req.body?.submitImmediately);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!warehouseId) {
      return res.status(400).json({ ok: false, message: 'Gudang stok opname wajib dipilih.' });
    }
    if (rawItems.length === 0) {
      return res.status(400).json({ ok: false, message: 'Minimal satu produk wajib dihitung dalam stok opname.' });
    }

    try {
      const whRows = await db.select().from(warehouses).where(eq(warehouses.id, warehouseId)).limit(1);
      if (whRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Gudang tidak ditemukan.' });
      }
      const wh = whRows[0];
      const locationScope = wh.warehouseType === 'dgoinks_hub' ? 'hub' : 'central';

      const prodIds = [...new Set<string>(rawItems.map((i: any) => String(i?.productId ?? '').trim()).filter(Boolean))];
      const existingBals =
        prodIds.length > 0
          ? await db
              .select()
              .from(inventoryBalances)
              .where(and(eq(inventoryBalances.warehouseId, warehouseId), inArray(inventoryBalances.productId, prodIds)))
          : [];
      const balMap = new Map(existingBals.map((b) => [`${b.productId}::${b.variantKey}`, b]));

      const opnameId = crypto.randomUUID();
      const opnameNumber = generateOperationalCode('OPN', crypto.randomBytes(3).toString('hex'));
      const nowIso = new Date().toISOString();
      const initialStatus = submitImmediately ? 'submitted' : 'draft';

      await db.transaction(async (tx) => {
        await tx.insert(stockOpnames).values({
          id: opnameId,
          opnameNumber,
          locationScope,
          warehouseId,
          hubPartnerId: wh.partnerProfileId ?? null,
          status: initialStatus,
          notes,
          countedByUserId: actor.id,
          countedAt: nowIso,
          submittedAt: submitImmediately ? nowIso : null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        for (const it of rawItems) {
          const productId = String(it?.productId ?? '').trim();
          const variantId = it?.variantId ? String(it.variantId).trim() : null;
          const variantKey = variantId || '__BASE__';
          const physicalQty = Math.floor(Number(it?.physicalQty ?? 0));
          const damagedQty = Math.max(0, Math.floor(Number(it?.damagedQty ?? 0)));
          const expiredQty = Math.max(0, Math.floor(Number(it?.expiredQty ?? 0)));
          if (!productId || !Number.isFinite(physicalQty) || physicalQty < 0) {
            throw new Error('Jumlah fisik stok opname harus angka bulat >= 0.');
          }
          const bal = balMap.get(`${productId}::${variantKey}`);
          const systemQty = Number(bal?.quantityAvailable ?? 0);
          const varianceQty = physicalQty - systemQty;

          await tx.insert(stockOpnameItems).values({
            id: crypto.randomUUID(),
            opnameId,
            productId,
            variantId,
            variantKey,
            systemQty,
            physicalQty,
            varianceQty,
            damagedQty,
            expiredQty,
            reason: it?.reason ? String(it.reason).trim() : null,
            updatedAt: nowIso,
          });
        }
      });

      await writeAuditLog(db, actor.id, 'stock_opname_created', 'stock_opnames', opnameId, {
        opnameNumber,
        warehouseId,
        locationScope,
        status: initialStatus,
      });

      return res.status(201).json({
        ok: true,
        id: opnameId,
        opnameNumber,
        status: initialStatus,
        locationScope,
        message: `Stok opname ${opnameNumber} berhasil disimpan (${initialStatus === 'submitted' ? 'menunggu persetujuan' : 'draf'}).`,
      });
    } catch (err) {
      return res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal membuat stok opname.',
      });
    }
  });

  app.post('/api/operations/stock-opnames/:id/submit', canInventory, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const id = String(req.params.id ?? '').trim();
    try {
      const rows = await db.select().from(stockOpnames).where(eq(stockOpnames.id, id)).limit(1);
      if (rows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Stok opname tidak ditemukan.' });
      }
      if (rows[0].status !== 'draft') {
        return res.status(400).json({ ok: false, message: `Stok opname berstatus ${rows[0].status} tidak dapat diajukan lagi.` });
      }
      const nowIso = new Date().toISOString();
      await db
        .update(stockOpnames)
        .set({ status: 'submitted', submittedAt: nowIso, updatedAt: nowIso })
        .where(eq(stockOpnames.id, id));
      await writeAuditLog(db, actor.id, 'stock_opname_submitted', 'stock_opnames', id, { opnameNumber: rows[0].opnameNumber });
      return res.json({ ok: true, status: 'submitted', message: `Stok opname ${rows[0].opnameNumber} diajukan untuk persetujuan.` });
    } catch (err) {
      return res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Gagal mengajukan stok opname.' });
    }
  });

  app.post('/api/operations/stock-opnames/:id/review', canInventory, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const actor = req.authUser!;
    const rolesSet = new Set([actor.roleCode, ...(actor.secondaryRoles ?? [])]);
    if (!rolesSet.has('super_admin') && !rolesSet.has('admin') && !rolesSet.has('inventory_manager') && !rolesSet.has('warehouse_manager')) {
      return res.status(403).json({ ok: false, message: 'Anda tidak memiliki izin menyetujui hasil stok opname.' });
    }
    const id = String(req.params.id ?? '').trim();
    const decision = String(req.body?.decision ?? '').trim(); // approve | reject
    const reviewNotes = String(req.body?.reviewNotes ?? '').trim() || null;

    if (decision !== 'approve' && decision !== 'reject') {
      return res.status(400).json({ ok: false, message: 'Keputusan stok opname tidak valid (approve/reject).' });
    }

    try {
      const opRows = await db.select().from(stockOpnames).where(eq(stockOpnames.id, id)).limit(1);
      if (opRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Data stok opname tidak ditemukan.' });
      }
      const op = opRows[0];
      if (op.status !== 'submitted' && op.status !== 'draft') {
        return res.status(400).json({ ok: false, message: `Stok opname sudah berstatus "${op.status}".` });
      }

      const nowIso = new Date().toISOString();
      if (decision === 'reject') {
        await db
          .update(stockOpnames)
          .set({
            status: 'rejected',
            reviewedByUserId: actor.id,
            reviewedAt: nowIso,
            reviewNotes: reviewNotes || 'Ditolak oleh Admin / Manajemen Gudang',
            updatedAt: nowIso,
          })
          .where(eq(stockOpnames.id, id));
        await writeAuditLog(db, actor.id, 'stock_opname_rejected', 'stock_opnames', id, {
          opnameNumber: op.opnameNumber,
          reviewNotes,
        });
        return res.json({ ok: true, status: 'rejected', message: `Stok opname ${op.opnameNumber} ditolak.` });
      }

      const items = await db.select().from(stockOpnameItems).where(eq(stockOpnameItems.opnameId, id));
      await db.transaction(async (tx) => {
        const ownerMeta = await getWarehouseOwnerMeta(tx, op.warehouseId);
        for (const item of items) {
          const existingBal = await tx
            .select()
            .from(inventoryBalances)
            .where(
              and(
                eq(inventoryBalances.productId, item.productId),
                eq(inventoryBalances.variantKey, item.variantKey),
                eq(inventoryBalances.warehouseId, op.warehouseId)
              )
            )
            .limit(1);
          const currentAvail = Number(existingBal[0]?.quantityAvailable ?? 0);
          const delta = item.physicalQty - currentAvail;

          if (delta !== 0 || item.damagedQty > 0 || item.expiredQty > 0) {
            const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
              productId: item.productId,
              variantId: item.variantId,
              warehouseId: op.warehouseId,
              availableDelta: delta,
              damagedDelta: item.damagedQty,
              expiredDelta: item.expiredQty,
            });
            if (delta !== 0) {
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: op.warehouseId,
                movementType: delta > 0 ? 'adjustment_increase' : 'adjustment_decrease',
                quantityDelta: delta,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'stock_opname',
                referenceId: op.id,
                stockOwnerType: ownerMeta.stockOwnerType,
                stockOwnerPartnerId: ownerMeta.stockOwnerPartnerId,
                reason: item.reason || `Penyesuaian Stok Opname ${op.opnameNumber}`,
                actorUserId: actor.id,
                createdAt: nowIso,
              });
            }
            if (item.damagedQty > 0 || item.expiredQty > 0) {
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: op.warehouseId,
                movementType: 'damage_expiry',
                quantityDelta: -(item.damagedQty + item.expiredQty),
                quantityBefore: afterAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'stock_opname',
                referenceId: op.id,
                stockOwnerType: ownerMeta.stockOwnerType,
                stockOwnerPartnerId: ownerMeta.stockOwnerPartnerId,
                reason: `Temuan Stok Opname ${op.opnameNumber}: rusak ${item.damagedQty}, kedaluwarsa ${item.expiredQty}`,
                actorUserId: actor.id,
                createdAt: nowIso,
              });
            }
          }
        }

        await tx
          .update(stockOpnames)
          .set({
            status: 'approved',
            reviewedByUserId: actor.id,
            reviewedAt: nowIso,
            reviewNotes: reviewNotes || 'Disetujui dan saldo persediaan disesuaikan.',
            updatedAt: nowIso,
          })
          .where(eq(stockOpnames.id, id));
      });

      await writeAuditLog(db, actor.id, 'stock_opname_approved', 'stock_opnames', id, {
        opnameNumber: op.opnameNumber,
        warehouseId: op.warehouseId,
        itemsCount: items.length,
        reviewNotes,
      });

      return res.json({
        ok: true,
        status: 'approved',
        message: `Stok opname ${op.opnameNumber} disetujui dan saldo gudang telah disesuaikan.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyetujui stok opname.';
      return res.status(/Negative stock|Insufficient available stock/i.test(msg) ? 409 : 500).json({
        ok: false,
        message: msg,
      });
    }
  });
}
