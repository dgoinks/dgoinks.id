import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import {
  hubPosItems,
  hubPosTransactions,
  hubProfiles,
  orderItems,
  orders,
  partnerProfiles,
  paymentVerificationLogs,
  posPrinterSettings,
  posReceipts,
  receiptPrintLogs,
  users,
} from '../db/schema';
import {
  buildSanitizedPosReceiptSnapshot,
  DEFAULT_POS_PRINTER_SETTINGS,
  normalizePosFontSize,
  normalizePosPaperWidth,
  normalizePosPrinterType,
  type PosPrinterSettingsConfig,
  type PosReceiptSnapshot,
} from '../shared/posKasir';
import { commitOrderStockReservationsTx, type DbTx } from './inventoryHelpers';
import type { DbInstance } from './stage2Routes';

export async function getHubPrinterSettings(
  db: DbInstance | DbTx,
  hubPartnerId: string
): Promise<PosPrinterSettingsConfig> {
  const rows = await db
    .select()
    .from(posPrinterSettings)
    .where(eq(posPrinterSettings.hubPartnerId, hubPartnerId))
    .limit(1);
  if (rows.length === 0) return { ...DEFAULT_POS_PRINTER_SETTINGS };
  const r = rows[0];
  return {
    printerType: normalizePosPrinterType(r.printerType),
    paperWidth: normalizePosPaperWidth(r.paperWidth),
    marginMm: Math.max(0, Math.min(20, Number(r.marginMm ?? 4))),
    fontSize: normalizePosFontSize(r.fontSize),
    copies: Math.max(1, Math.min(5, Number(r.copies ?? 1))),
    autoPrint: Boolean(r.autoPrint),
    showLogo: Boolean(r.showLogo),
    showSku: Boolean(r.showSku),
    showCashier: Boolean(r.showCashier),
    showCustomer: Boolean(r.showCustomer),
    closingMessage: r.closingMessage || DEFAULT_POS_PRINTER_SETTINGS.closingMessage,
    hubContactNote: r.hubContactNote || '',
  };
}

export async function upsertPosReceiptTx(
  tx: DbTx,
  params: {
    posTransactionId: string;
    orderId: string;
    hubPartnerId: string;
    cashierUserId: string | null;
    buyerName: string;
    buyerMemberId: string | null;
    buyerPhone: string | null;
    snapshot: PosReceiptSnapshot;
  }
): Promise<{ receiptId: string; receiptNumber: string }> {
  const nowIso = new Date().toISOString();
  const existing = await tx
    .select({ id: posReceipts.id, receiptNumber: posReceipts.receiptNumber })
    .from(posReceipts)
    .where(eq(posReceipts.posTransactionId, params.posTransactionId))
    .limit(1);

  if (existing.length > 0) {
    await tx
      .update(posReceipts)
      .set({
        buyerName: params.buyerName,
        buyerMemberId: params.buyerMemberId,
        buyerPhone: params.buyerPhone,
        receiptSnapshotJson: JSON.stringify(params.snapshot),
        updatedAt: nowIso,
      })
      .where(eq(posReceipts.id, existing[0].id));
    return { receiptId: existing[0].id, receiptNumber: existing[0].receiptNumber };
  }

  const receiptId = crypto.randomUUID();
  await tx.insert(posReceipts).values({
    id: receiptId,
    receiptNumber: params.snapshot.receiptNumber,
    posTransactionId: params.posTransactionId,
    orderId: params.orderId,
    hubPartnerId: params.hubPartnerId,
    cashierUserId: params.cashierUserId,
    buyerName: params.buyerName,
    buyerMemberId: params.buyerMemberId,
    buyerPhone: params.buyerPhone,
    receiptSnapshotJson: JSON.stringify(params.snapshot),
    reprintCount: 0,
    createdAt: params.snapshot.createdAt || nowIso,
    updatedAt: nowIso,
  });

  return { receiptId, receiptNumber: params.snapshot.receiptNumber };
}

export async function refreshPosReceiptByOrderOrTx(
  tx: DbTx,
  params: {
    posTxId: string;
    nowIso?: string;
  }
): Promise<PosReceiptSnapshot | null> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const [posRows, itemRows] = await Promise.all([
    tx.select().from(hubPosTransactions).where(eq(hubPosTransactions.id, params.posTxId)).limit(1),
    tx.select().from(hubPosItems).where(eq(hubPosItems.posTransactionId, params.posTxId)),
  ]);
  const posTx = posRows[0];
  if (!posTx) return null;

  const [orderRows, partnerRows, hubRows, cashierRows, printerCfg] = await Promise.all([
    tx.select().from(orders).where(eq(orders.id, posTx.orderId)).limit(1),
    tx.select().from(partnerProfiles).where(eq(partnerProfiles.id, posTx.hubPartnerId)).limit(1),
    tx.select().from(hubProfiles).where(eq(hubProfiles.partnerProfileId, posTx.hubPartnerId)).limit(1),
    tx
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, posTx.cashierUserId))
      .limit(1),
    getHubPrinterSettings(tx, posTx.hubPartnerId),
  ]);

  const order = orderRows[0];
  const partner = partnerRows[0];
  const hubProf = hubRows[0];
  const cashierName = posTx.cashierNameSnapshot || cashierRows[0]?.fullName || 'Kasir Hub';

  const snapshot = buildSanitizedPosReceiptSnapshot({
    receiptNumber: posTx.receiptNumber,
    orderNumber: order?.orderNumber || posTx.receiptNumber,
    hubName: partner?.businessName || 'DGOINKS Hub',
    hubCode: partner?.partnerCode || 'HUB',
    hubAddress: hubProf?.streetAddress || partner?.publicAddress || partner?.cityProvince || '-',
    hubContact: hubProf?.operationalPhone || partner?.publicContact || partner?.phoneWhatsapp || '-',
    cashierName,
    buyerType: posTx.buyerType,
    buyerName: posTx.buyerName,
    buyerMemberId: posTx.buyerMemberIdSnapshot,
    buyerPhone: posTx.buyerPhone,
    fulfillmentKind: posTx.fulfillmentKind,
    items: itemRows.map((it) => ({
      productId: it.productId,
      variantId: it.variantId,
      skuSnapshot: it.skuSnapshot,
      productNameSnapshot: it.productNameSnapshot,
      variantNameSnapshot: it.variantNameSnapshot,
      unitPriceSnapshot: it.unitPriceSnapshot,
      quantity: it.quantity,
      promoDiscountShare: it.promoDiscountShare,
      lineTotalAmount: it.lineTotalAmount,
      refundedQuantity: it.refundedQuantity,
    })),
    subtotalAmount: posTx.subtotalAmount,
    discountAmount: posTx.discountAmount,
    authorizedPromoCode: posTx.authorizedPromoCode,
    feeAmount: posTx.feeAmount,
    feeLabel: posTx.feeLabel,
    totalAmount: posTx.totalAmount,
    paymentMethod: posTx.paymentMethod,
    paymentStatus: posTx.paymentStatus,
    orderStatus: order?.orderStatus || posTx.status,
    cashAmountReceived: posTx.cashAmountReceived,
    changeAmount: posTx.changeAmount,
    paymentReference: posTx.paymentReference,
    refundedAmount: posTx.refundedAmount,
    affiliateCode: posTx.affiliateCode,
    notes: posTx.notes,
    createdAt: posTx.createdAt,
    verifiedAt: posTx.paymentVerifiedAt,
    closingMessage: printerCfg.closingMessage,
    hubContactNote: printerCfg.hubContactNote,
  });

  await upsertPosReceiptTx(tx, {
    posTransactionId: posTx.id,
    orderId: posTx.orderId,
    hubPartnerId: posTx.hubPartnerId,
    cashierUserId: posTx.cashierUserId,
    buyerName: posTx.buyerName,
    buyerMemberId: posTx.buyerMemberIdSnapshot,
    buyerPhone: posTx.buyerPhone,
    snapshot,
  });

  return snapshot;
}

export async function syncHubPosSettlementOnOrderPaidTx(
  tx: DbTx,
  params: {
    orderId: string;
    paymentId: string;
    verifiedByUserId: string | null;
    action: 'VERIFY_PAID' | 'WEBHOOK_SETTLED';
    referenceNumber: string | null;
    proofUrl?: string | null;
    notes?: string | null;
    nowIso: string;
  }
): Promise<{ posTxId: string | null; settled: boolean }> {
  const posRows = await tx
    .select()
    .from(hubPosTransactions)
    .where(eq(hubPosTransactions.orderId, params.orderId))
    .limit(1);

  if (posRows.length === 0) {
    return { posTxId: null, settled: false };
  }
  const posTx = posRows[0];

  const ordItems = await tx
    .select({
      productId: orderItems.productId,
      variantId: orderItems.variantId,
      quantity: orderItems.quantity,
      fulfillmentWarehouseId: orderItems.fulfillmentWarehouseId,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, params.orderId));

  if (!posTx.stockDeductedAt) {
    await commitOrderStockReservationsTx(tx, {
      orderId: params.orderId,
      fallbackWarehouseId: posTx.warehouseId,
      items: ordItems,
    });
  }

  const nextStatus = posTx.fulfillmentKind === 'shipping_order' ? 'processing' : 'completed';

  await tx
    .update(hubPosTransactions)
    .set({
      paymentStatus: 'PAID',
      status: nextStatus,
      paymentReference: params.referenceNumber || posTx.paymentReference || posTx.receiptNumber,
      paymentVerifiedByUserId: params.verifiedByUserId,
      paymentVerifiedAt: params.nowIso,
      stockDeductedAt: posTx.stockDeductedAt || params.nowIso,
    })
    .where(eq(hubPosTransactions.id, posTx.id));

  await tx
    .update(orders)
    .set({
      orderStatus: nextStatus,
      fulfillmentStatus: nextStatus === 'processing' ? 'PACKING' : 'completed',
      updatedAt: params.nowIso,
    })
    .where(eq(orders.id, params.orderId));

  await tx.insert(paymentVerificationLogs).values({
    id: crypto.randomUUID(),
    paymentId: params.paymentId,
    orderId: params.orderId,
    posTransactionId: posTx.id,
    hubPartnerId: posTx.hubPartnerId,
    paymentMethod: posTx.paymentMethod,
    action: params.action,
    verifiedByUserId: params.verifiedByUserId,
    amount: posTx.totalAmount,
    referenceNumber: params.referenceNumber,
    proofUrl: params.proofUrl ?? null,
    notes: params.notes ?? null,
    createdAt: params.nowIso,
  });

  await refreshPosReceiptByOrderOrTx(tx, { posTxId: posTx.id, nowIso: params.nowIso });
  return { posTxId: posTx.id, settled: true };
}

export async function loadPosReceiptAndLogs(
  db: DbInstance,
  posTxIdOrReceiptId: string,
  hubPartnerId: string
) {
  let receiptRow = (
    await db
      .select()
      .from(posReceipts)
      .where(eq(posReceipts.id, posTxIdOrReceiptId))
      .limit(1)
  )[0];

  if (!receiptRow) {
    receiptRow = (
      await db
        .select()
        .from(posReceipts)
        .where(eq(posReceipts.posTransactionId, posTxIdOrReceiptId))
        .limit(1)
    )[0];
  }
  if (!receiptRow) {
    receiptRow = (
      await db
        .select()
        .from(posReceipts)
        .where(eq(posReceipts.receiptNumber, posTxIdOrReceiptId))
        .limit(1)
    )[0];
  }

  let posTxRow = receiptRow
    ? (
        await db
          .select()
          .from(hubPosTransactions)
          .where(eq(hubPosTransactions.id, receiptRow.posTransactionId))
          .limit(1)
      )[0]
    : (
        await db
          .select()
          .from(hubPosTransactions)
          .where(eq(hubPosTransactions.id, posTxIdOrReceiptId))
          .limit(1)
      )[0];

  if (!posTxRow) {
    posTxRow = (
      await db
        .select()
        .from(hubPosTransactions)
        .where(eq(hubPosTransactions.orderId, posTxIdOrReceiptId))
        .limit(1)
    )[0];
  }

  if (!posTxRow && !receiptRow) {
    return null;
  }

  const resolvedHubId = receiptRow?.hubPartnerId || posTxRow?.hubPartnerId;
  if (resolvedHubId !== hubPartnerId) {
    return 'FORBIDDEN' as const;
  }

  if (!receiptRow && posTxRow) {
    await db.transaction(async (tx) => {
      await refreshPosReceiptByOrderOrTx(tx, { posTxId: posTxRow!.id });
    });
    receiptRow = (
      await db
        .select()
        .from(posReceipts)
        .where(eq(posReceipts.posTransactionId, posTxRow.id))
        .limit(1)
    )[0];
  }

  if (!receiptRow) return null;

  const [printLogs, printerSettings] = await Promise.all([
    db
      .select()
      .from(receiptPrintLogs)
      .where(eq(receiptPrintLogs.posReceiptId, receiptRow.id))
      .orderBy(desc(receiptPrintLogs.printedAt))
      .limit(25),
    getHubPrinterSettings(db, hubPartnerId),
  ]);

  let snapshot: PosReceiptSnapshot | null = null;
  try {
    snapshot = JSON.parse(receiptRow.receiptSnapshotJson) as PosReceiptSnapshot;
  } catch {
    snapshot = null;
  }

  return {
    receipt: receiptRow,
    snapshot,
    printLogs,
    printerSettings,
    posTransaction: posTxRow,
  };
}
