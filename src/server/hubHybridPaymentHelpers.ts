import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, lt, ne } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type * as schema from '../db/schema';
import {
  hubPaymentProfileHistory,
  hubPickupRecords,
  hubProcurementItems,
  hubProcurementOrders,
  hubProfiles,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  productPrices,
  systemSettings,
} from '../db/schema';

type DbInstance = LibSQLDatabase<typeof schema>;
import {
  isOrderReservationExpired,
  maskBankAccountNumber,
  normalizeHubPaymentVerificationStatus,
  parseHubPaymentMethods,
  type HubPaymentProfileSnapshot,
  type HubPaymentVerificationStatus,
} from '../shared/hubHybridPayment';
import { releaseOrderStockReservationsTx } from './inventoryHelpers';
import { cancelOrReverseOrderCommissions } from './prompt6FinanceRoutes';
import { writeAuditLog } from './stage2Routes';

export const DEFAULT_ORDER_RESERVATION_TTL_MINUTES = 24 * 60;

export async function getOrderReservationTtlMinutes(db: DbInstance): Promise<number> {
  const rows = await db
    .select({ valueJson: systemSettings.valueJson })
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, 'finance.order_reservation_ttl_minutes'))
    .limit(1);

  if (rows.length === 0 || rows[0].valueJson == null) {
    return DEFAULT_ORDER_RESERVATION_TTL_MINUTES;
  }

  let parsedValue: unknown = rows[0].valueJson;
  try {
    parsedValue = JSON.parse(rows[0].valueJson);
  } catch {
    parsedValue = rows[0].valueJson;
  }
  const num = Number(parsedValue);
  if (Number.isFinite(num) && num >= 5 && num <= 43200) {
    return Math.floor(num);
  }
  return DEFAULT_ORDER_RESERVATION_TTL_MINUTES;
}

export async function resolveHubWholesaleUnitCostMap(
  db: DbInstance,
  hubPartnerId: string | null | undefined,
  items: Array<{ productId: string; variantId?: string | null }>
): Promise<Map<string, { unitCost: number | null; source: 'procurement' | 'catalog_hub_price' | 'unavailable' }>> {
  const result = new Map<
    string,
    { unitCost: number | null; source: 'procurement' | 'catalog_hub_price' | 'unavailable' }
  >();
  if (items.length === 0) return result;

  const productIds = [...new Set(items.map((i) => i.productId))];

  const [procRows, hubPriceRows] = await Promise.all([
    hubPartnerId
      ? db
          .select({
            productId: hubProcurementItems.productId,
            variantId: hubProcurementItems.variantId,
            unitPriceSnapshot: hubProcurementItems.unitPriceSnapshot,
            poCreatedAt: hubProcurementOrders.createdAt,
            poStatus: hubProcurementOrders.status,
          })
          .from(hubProcurementItems)
          .innerJoin(
            hubProcurementOrders,
            eq(hubProcurementItems.procurementOrderId, hubProcurementOrders.id)
          )
          .where(
            and(
              eq(hubProcurementOrders.hubPartnerId, hubPartnerId),
              inArray(hubProcurementItems.productId, productIds),
              inArray(hubProcurementOrders.status, [
                'RECEIVED',
                'PARTIALLY_RECEIVED',
                'COMPLETED',
                'SHIPPED',
              ])
            )
          )
          .orderBy(desc(hubProcurementOrders.createdAt))
      : Promise.resolve([]),
    db
      .select()
      .from(productPrices)
      .where(
        and(
          inArray(productPrices.productId, productIds),
          eq(productPrices.priceType, 'hub'),
          eq(productPrices.isActive, true)
        )
      ),
  ]);

  for (const item of items) {
    const key = `${item.productId}::${item.variantId || '__BASE__'}`;
    if (result.has(key)) continue;

    // 1. Prefer latest received PO procurement cost for this Hub
    const exactReceived = procRows.find(
      (r) =>
        r.productId === item.productId &&
        (r.variantId ?? null) === (item.variantId ?? null) &&
        r.poStatus !== 'SHIPPED'
    );
    const anyReceived =
      exactReceived ??
      procRows.find((r) => r.productId === item.productId && r.poStatus !== 'SHIPPED') ??
      procRows.find(
        (r) => r.productId === item.productId && (r.variantId ?? null) === (item.variantId ?? null)
      ) ??
      procRows.find((r) => r.productId === item.productId);

    if (anyReceived && Number(anyReceived.unitPriceSnapshot) > 0) {
      result.set(key, {
        unitCost: Number(anyReceived.unitPriceSnapshot),
        source: 'procurement',
      });
      continue;
    }

    // 2. Fallback to HQ configured Hub wholesale price
    const exactPrice = hubPriceRows.find(
      (p) => p.productId === item.productId && (p.variantId ?? null) === (item.variantId ?? null)
    );
    const basePrice =
      exactPrice ?? hubPriceRows.find((p) => p.productId === item.productId && p.variantId == null);

    if (basePrice && Number(basePrice.amount) > 0) {
      result.set(key, {
        unitCost: Number(basePrice.amount),
        source: 'catalog_hub_price',
      });
      continue;
    }

    result.set(key, { unitCost: null, source: 'unavailable' });
  }

  return result;
}

export async function releaseExpiredUnpaidOrderReservations(
  db: DbInstance,
  now = new Date()
): Promise<{ releasedCount: number; orderIds: string[] }> {
  const nowIso = now.toISOString();
  const expiredCandidates = await db
    .select({
      orderId: orders.id,
      orderNumber: orders.orderNumber,
      orderStatus: orders.orderStatus,
      warehouseId: orders.warehouseId,
      stockReservationExpiresAt: orders.stockReservationExpiresAt,
      paymentMethod: payments.paymentMethod,
      paymentStatus: payments.paymentStatus,
    })
    .from(orders)
    .leftJoin(payments, eq(payments.orderId, orders.id))
    .where(
      and(
        isNotNull(orders.stockReservationExpiresAt),
        lt(orders.stockReservationExpiresAt, nowIso),
        inArray(orders.orderStatus, [
          'pending',
          'awaiting_payment',
          'pending_payment',
          'payment_pending_verification',
        ]),
        ne(payments.paymentStatus, 'paid')
      )
    );

  const releasedOrderIds: string[] = [];

  for (const row of expiredCandidates) {
    if (
      !isOrderReservationExpired(
        {
          orderStatus: row.orderStatus,
          paymentStatus: row.paymentStatus ?? 'unpaid',
          stockReservationExpiresAt: row.stockReservationExpiresAt,
        },
        now
      )
    ) {
      continue;
    }

    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, row.orderId));

    await db.transaction(async (tx) => {
      await tx
        .update(orders)
        .set({
          orderStatus: 'cancelled',
          fulfillmentStatus: 'cancelled',
          updatedAt: nowIso,
        })
        .where(eq(orders.id, row.orderId));

      await tx
        .update(payments)
        .set({
          paymentStatus: 'failed',
          rejectedReason: 'Batas waktu pembayaran habis; reservasi stok dilepas otomatis.',
        })
        .where(and(eq(payments.orderId, row.orderId), ne(payments.paymentStatus, 'paid')));

      await tx
        .update(hubPickupRecords)
        .set({ status: 'CANCELLED', updatedAt: nowIso })
        .where(eq(hubPickupRecords.orderId, row.orderId));

      await tx.insert(orderStatusHistory).values({
        id: crypto.randomUUID(),
        orderId: row.orderId,
        fromStatus: row.orderStatus,
        toStatus: 'cancelled',
        changedByUserId: null,
        reason: 'Pembayaran kedaluwarsa otomatis; reservasi stok dilepas kembali ke Hub.',
      });

      await releaseOrderStockReservationsTx(tx, {
        orderId: row.orderId,
        orderNumber: row.orderNumber,
        fallbackWarehouseId: row.warehouseId || 'wh-main-central',
        items,
        actorUserId: null,
        reason: `Reservasi kedaluwarsa otomatis (${row.orderNumber})`,
      });
    });

    await cancelOrReverseOrderCommissions(
      db,
      row.orderId,
      null,
      `Pesanan ${row.orderNumber} dibatalkan otomatis karena batas waktu pembayaran habis.`
    ).catch(() => undefined);

    await writeAuditLog(db, null, 'order_reservation_expired_released', 'orders', row.orderId, {
      orderNumber: row.orderNumber,
      expiredAt: row.stockReservationExpiresAt,
    }).catch(() => undefined);

    releasedOrderIds.push(row.orderId);
  }

  return {
    releasedCount: releasedOrderIds.length,
    orderIds: releasedOrderIds,
  };
}

export function extractHubPaymentSnapshot(
  hp: typeof hubProfiles.$inferSelect
): HubPaymentProfileSnapshot {
  return {
    bankName: hp.paymentBankName ?? null,
    accountNumber: hp.paymentAccountNumber ?? null,
    accountHolder: hp.paymentAccountHolder ?? null,
    qrisMerchantId: hp.paymentQrisMerchantId ?? null,
    qrisPayload: hp.paymentQrisPayload ?? null,
    qrisImageUrl: hp.paymentQrisImageUrl ?? null,
    isPersonalAccount: Boolean(hp.paymentIsPersonalAccount),
    methods: parseHubPaymentMethods(hp.paymentMethodsJson, Boolean(hp.cashPaymentEnabled)),
  };
}

export function buildHubPaymentProfileView(
  hp: typeof hubProfiles.$inferSelect,
  options: { maskAccountNumber: boolean }
) {
  const snapshot = extractHubPaymentSnapshot(hp);
  const verificationStatus = normalizeHubPaymentVerificationStatus(hp.paymentVerificationStatus);
  return {
    verificationStatus,
    bankName: snapshot.bankName,
    accountNumber: options.maskAccountNumber
      ? maskBankAccountNumber(snapshot.accountNumber)
      : snapshot.accountNumber,
    accountNumberMasked: maskBankAccountNumber(snapshot.accountNumber),
    accountHolder: snapshot.accountHolder,
    qrisMerchantId: snapshot.qrisMerchantId,
    qrisPayload: options.maskAccountNumber ? null : snapshot.qrisPayload,
    qrisImageUrl: snapshot.qrisImageUrl,
    methods: snapshot.methods,
    isPersonalAccount: snapshot.isPersonalAccount,
    personalAccountPolicyNote: hp.paymentPersonalAccountPolicyNote ?? null,
    personalAccountApprovedByUserId: hp.paymentPersonalAccountApprovedByUserId ?? null,
    verifiedAt: hp.paymentVerifiedAt ?? null,
    verifiedByUserId: hp.paymentVerifiedByUserId ?? null,
    rejectedReason: hp.paymentRejectedReason ?? null,
    profileUpdatedAt: hp.paymentProfileUpdatedAt ?? null,
  };
}

export async function recordHubPaymentProfileHistoryTx(
  tx: Parameters<Parameters<DbInstance['transaction']>[0]>[0] | DbInstance,
  params: {
    hubPartnerId: string;
    changedByUserId: string | null;
    actorRole: string;
    actionType: 'created' | 'updated' | 'verified' | 'rejected' | 'policy_override';
    previousSnapshot: HubPaymentProfileSnapshot | null;
    newSnapshot: HubPaymentProfileSnapshot | null;
    previousVerificationStatus: HubPaymentVerificationStatus | null;
    nextVerificationStatus: HubPaymentVerificationStatus;
    reason?: string | null;
  }
): Promise<void> {
  await tx.insert(hubPaymentProfileHistory).values({
    id: crypto.randomUUID(),
    hubPartnerId: params.hubPartnerId,
    changedByUserId: params.changedByUserId,
    actorRole: params.actorRole,
    actionType: params.actionType,
    previousSnapshotJson: params.previousSnapshot ? JSON.stringify(params.previousSnapshot) : null,
    newSnapshotJson: params.newSnapshot ? JSON.stringify(params.newSnapshot) : null,
    previousVerificationStatus: params.previousVerificationStatus,
    nextVerificationStatus: params.nextVerificationStatus,
    reason: params.reason ?? null,
    createdAt: new Date().toISOString(),
  });
}
