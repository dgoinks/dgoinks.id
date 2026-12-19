import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  financialAuditLogs,
  hubPickupRecords,
  hubPosItems,
  hubPosTransactions,
  inventoryMovements,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  paymentVerificationLogs,
  posCashMovements,
  posPrinterSettings,
  posReceipts,
  posSessions,
  receiptPrintLogs,
  returnItems,
  returns,
} from '../db/schema';
import { generateOperationalCode } from '../shared/operations';
import { canVerifyOrRejectHubOrderPayment } from '../shared/hubMobileDashboard';
import {
  computePosCashierSessionReconciliation,
  computeShiftCloseVariance,
  DEFAULT_POS_PRINTER_SETTINGS,
  mapRawOrderStatusToCanonical,
  mapRawPaymentStatusToCanonical,
  normalizePosFontSize,
  normalizePosPaperWidth,
  normalizePosPrinterType,
} from '../shared/posKasir';
import { requireApprovedActiveHub, type HubAuthedRequest } from './dgoinksHubRoutes';
import {
  checkAndNotifyHubLowStock,
  releaseOrderStockReservationsTx,
  upsertBalanceAndSyncLegacyStock,
} from './inventoryHelpers';
import {
  autoApproveCommissionOnOrderDelivered,
  cancelOrReverseOrderCommissions,
  evaluateAndRecordOrderCommissions,
  partiallyReverseOrderCommissions,
} from './prompt6FinanceRoutes';
import {
  getHubPrinterSettings,
  loadPosReceiptAndLogs,
  refreshPosReceiptByOrderOrTx,
  syncHubPosSettlementOnOrderPaidTx,
} from './posKasirHelpers';
import { writeAuditLog } from './stage2Routes';

async function resolvePosTxRecord(
  db: NonNullable<ReturnType<typeof getDb>>,
  idOrReceiptOrOrderId: string
) {
  const clean = idOrReceiptOrOrderId.trim();
  if (!clean) return null;
  const rows = await db
    .select()
    .from(hubPosTransactions)
    .where(
      or(
        eq(hubPosTransactions.id, clean),
        eq(hubPosTransactions.orderId, clean),
        eq(hubPosTransactions.receiptNumber, clean)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

async function computeAndBuildSessionPayload(
  db: NonNullable<ReturnType<typeof getDb>>,
  session: typeof posSessions.$inferSelect
) {
  const [txRows, movements] = await Promise.all([
    db
      .select()
      .from(hubPosTransactions)
      .where(eq(hubPosTransactions.posSessionId, session.id))
      .orderBy(desc(hubPosTransactions.createdAt)),
    db
      .select()
      .from(posCashMovements)
      .where(eq(posCashMovements.posSessionId, session.id))
      .orderBy(desc(posCashMovements.createdAt)),
  ]);

  const recap = computePosCashierSessionReconciliation({
    openingCashAmount: session.openingCashAmount,
    transactions: txRows.map((t) => ({
      paymentMethod: t.paymentMethod,
      paymentStatus: t.paymentStatus,
      status: t.status,
      totalAmount: t.totalAmount,
      refundedAmount: t.refundedAmount,
    })),
    cashMovements: movements.map((m) => ({
      movementType: m.movementType,
      amount: m.amount,
    })),
  });

  return {
    session,
    recap,
    cashMovements: movements,
    transactions: txRows,
  };
}

export function registerPosKasirRoutes(app: Express) {
  // 1. Cashier Session Management (Buka Kasir, Mutasi Kas, Rekap, Tutup Kasir)
  app.get(
    '/api/hub/pos/sessions/current',
    requireApprovedActiveHub('pos'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const [openRows, recentRows] = await Promise.all([
          db
            .select()
            .from(posSessions)
            .where(and(eq(posSessions.hubPartnerId, ctx.hubPartnerId), eq(posSessions.status, 'OPEN')))
            .orderBy(desc(posSessions.openedAt))
            .limit(1),
          db
            .select()
            .from(posSessions)
            .where(eq(posSessions.hubPartnerId, ctx.hubPartnerId))
            .orderBy(desc(posSessions.openedAt))
            .limit(10),
        ]);

        const activePayload = openRows[0]
          ? await computeAndBuildSessionPayload(db, openRows[0])
          : null;

        return res.json({
          ok: true,
          activeSession: activePayload?.session ?? null,
          activeRecap: activePayload?.recap ?? null,
          cashMovements: activePayload?.cashMovements ?? [],
          recentSessions: recentRows,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat sesi kasir POS.',
        });
      }
    }
  );

  app.post(
    '/api/hub/pos/sessions/open',
    requireApprovedActiveHub('pos'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const openingCashRaw = Number(req.body?.openingCashAmount ?? 0);
      const openingCashAmount = Number.isFinite(openingCashRaw) ? Math.round(openingCashRaw) : -1;
      const notes = req.body?.notes ? String(req.body.notes).trim() : null;

      if (openingCashAmount < 0) {
        return res.status(400).json({
          ok: false,
          message: 'Saldo kas awal tidak boleh negatif.',
        });
      }

      try {
        const existingOpen = await db
          .select()
          .from(posSessions)
          .where(and(eq(posSessions.hubPartnerId, ctx.hubPartnerId), eq(posSessions.status, 'OPEN')))
          .limit(1);

        if (existingOpen.length > 0) {
          return res.status(409).json({
            ok: false,
            code: 'SESSION_ALREADY_OPEN',
            session: existingOpen[0],
            message: `Sesi kasir ${existingOpen[0].sessionNumber} masih aktif. Tutup sesi tersebut terlebih dahulu sebelum membuka shift baru.`,
          });
        }

        const sessionId = crypto.randomUUID();
        const sessionNumber = generateOperationalCode('SESS', crypto.randomBytes(3).toString('hex'));
        const nowIso = new Date().toISOString();

        await db.insert(posSessions).values({
          id: sessionId,
          hubPartnerId: ctx.hubPartnerId,
          warehouseId: ctx.hubWarehouseId,
          cashierUserId: ctx.userId,
          sessionNumber,
          status: 'OPEN',
          openingCashAmount,
          openedAt: nowIso,
          notes,
        });

        await db.insert(financialAuditLogs).values({
          id: crypto.randomUUID(),
          actorUserId: ctx.userId,
          actorRole: 'hub_operator',
          eventType: 'hub_pos_session_opened',
          action: 'open_session',
          targetTable: 'pos_sessions',
          targetId: sessionId,
          amount: openingCashAmount,
          currency: 'IDR',
          detailsJson: JSON.stringify({
            sessionNumber,
            hubPartnerId: ctx.hubPartnerId,
            openingCashAmount,
          }),
        });

        await writeAuditLog(db, ctx.userId, 'hub_pos_session_opened', 'pos_sessions', sessionId, {
          sessionNumber,
          openingCashAmount,
        });

        const [created] = await db.select().from(posSessions).where(eq(posSessions.id, sessionId)).limit(1);
        const payload = await computeAndBuildSessionPayload(db, created);
        return res.status(201).json({
          ok: true,
          session: payload.session,
          recap: payload.recap,
          message: `Sesi kasir ${sessionNumber} dibuka dengan saldo awal Rp ${openingCashAmount.toLocaleString('id-ID')}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuka sesi kasir.',
        });
      }
    }
  );

  app.post(
    '/api/hub/pos/sessions/:id/cash-movement',
    requireApprovedActiveHub('pos'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const sessionId = String(req.params.id ?? '').trim();
      const movementType = String(req.body?.movementType ?? 'expense').trim();
      const amount = Math.round(Number(req.body?.amount ?? 0));
      const reason = String(req.body?.reason ?? '').trim();
      const referenceNumber = req.body?.referenceNumber ? String(req.body.referenceNumber).trim() : null;

      if (!['expense', 'cash_in'].includes(movementType)) {
        return res.status(400).json({ ok: false, message: 'Jenis mutasi kas harus expense atau cash_in.' });
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ ok: false, message: 'Nominal mutasi kas harus lebih dari Rp 0.' });
      }
      if (reason.length < 3) {
        return res.status(400).json({ ok: false, message: 'Alasan mutasi kas minimal 3 karakter.' });
      }

      try {
        const [session] = await db
          .select()
          .from(posSessions)
          .where(eq(posSessions.id, sessionId))
          .limit(1);
        if (!session) {
          return res.status(404).json({ ok: false, message: 'Sesi kasir tidak ditemukan.' });
        }
        if (session.hubPartnerId !== ctx.hubPartnerId) {
          return res.status(403).json({ ok: false, message: 'Akses sesi kasir Hub lain ditolak.' });
        }
        if (session.status !== 'OPEN') {
          return res.status(400).json({ ok: false, message: 'Mutasi kas hanya dapat dicatat pada sesi kasir yang masih OPEN.' });
        }

        const mvId = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        await db.insert(posCashMovements).values({
          id: mvId,
          posSessionId: session.id,
          hubPartnerId: ctx.hubPartnerId,
          movementType,
          amount,
          reason,
          referenceNumber,
          recordedByUserId: ctx.userId,
          createdAt: nowIso,
        });

        await db.insert(financialAuditLogs).values({
          id: crypto.randomUUID(),
          actorUserId: ctx.userId,
          actorRole: 'hub_operator',
          eventType: 'hub_pos_cash_movement',
          action: movementType,
          targetTable: 'pos_cash_movements',
          targetId: mvId,
          amount,
          currency: 'IDR',
          detailsJson: JSON.stringify({
            sessionNumber: session.sessionNumber,
            reason,
            referenceNumber,
          }),
        });

        const payload = await computeAndBuildSessionPayload(db, session);
        return res.status(201).json({
          ok: true,
          recap: payload.recap,
          cashMovements: payload.cashMovements,
          message: `Mutasi kas (${movementType === 'expense' ? 'Pengeluaran' : 'Kas Masuk'}) Rp ${amount.toLocaleString('id-ID')} dicatat.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mencatat mutasi kas.',
        });
      }
    }
  );

  app.get(
    '/api/hub/pos/sessions/:id/summary',
    requireApprovedActiveHub(['pos', 'transactions', 'reports']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const sessionId = String(req.params.id ?? '').trim();
      try {
        const [session] = await db
          .select()
          .from(posSessions)
          .where(eq(posSessions.id, sessionId))
          .limit(1);
        if (!session) {
          return res.status(404).json({ ok: false, message: 'Sesi kasir tidak ditemukan.' });
        }
        if (session.hubPartnerId !== ctx.hubPartnerId) {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang melihat sesi kasir Hub lain.' });
        }
        const payload = await computeAndBuildSessionPayload(db, session);
        return res.json({ ok: true, ...payload });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat ringkasan sesi kasir.',
        });
      }
    }
  );

  app.post(
    '/api/hub/pos/sessions/:id/close',
    requireApprovedActiveHub('pos'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const sessionId = String(req.params.id ?? '').trim();
      const actualCashRaw = Number(req.body?.actualCashAmount ?? -1);
      const actualCashAmount = Number.isFinite(actualCashRaw) ? Math.round(actualCashRaw) : -1;
      const varianceNote = req.body?.varianceNote ? String(req.body.varianceNote).trim() : null;
      const notes = req.body?.notes ? String(req.body.notes).trim() : null;

      if (actualCashAmount < 0) {
        return res.status(400).json({
          ok: false,
          message: 'Kas fisik aktual saat tutup kasir wajib diisi dan tidak boleh negatif.',
        });
      }

      try {
        const [session] = await db
          .select()
          .from(posSessions)
          .where(eq(posSessions.id, sessionId))
          .limit(1);
        if (!session) {
          return res.status(404).json({ ok: false, message: 'Sesi kasir tidak ditemukan.' });
        }
        if (session.hubPartnerId !== ctx.hubPartnerId) {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang menutup sesi kasir Hub lain.' });
        }
        if (session.status === 'CLOSED') {
          return res.status(409).json({ ok: false, message: 'Sesi kasir ini sudah ditutup sebelumnya.' });
        }

        const payload = await computeAndBuildSessionPayload(db, session);
        const { varianceAmount, varianceStatus } = computeShiftCloseVariance(
          payload.recap.expectedCashAmount,
          actualCashAmount
        );

        if (varianceAmount !== 0 && (!varianceNote || varianceNote.length < 3)) {
          return res.status(400).json({
            ok: false,
            message: `Terdapat selisih kas (${varianceAmount > 0 ? '+' : ''}Rp ${varianceAmount.toLocaleString('id-ID')}). Wajib mengisi catatan alasan selisih minimal 3 karakter.`,
          });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          const updateRes = await tx
            .update(posSessions)
            .set({
              status: 'CLOSED',
              expectedCashAmount: payload.recap.expectedCashAmount,
              actualCashAmount,
              cashVarianceAmount: varianceAmount,
              varianceNote,
              closedAt: nowIso,
              closedByUserId: ctx.userId,
              notes: notes ?? session.notes,
              summarySnapshotJson: JSON.stringify({
                ...payload.recap,
                actualCashAmount,
                varianceAmount,
                varianceStatus,
              }),
            })
            .where(and(eq(posSessions.id, session.id), eq(posSessions.status, 'OPEN')));

          if (updateRes.rowsAffected === 0) {
            throw new Error('Sesi kasir sudah ditutup secara bersamaan.');
          }

          await tx.insert(financialAuditLogs).values({
            id: crypto.randomUUID(),
            actorUserId: ctx.userId,
            actorRole: 'hub_operator',
            eventType: 'hub_pos_session_closed',
            action: 'close_session',
            targetTable: 'pos_sessions',
            targetId: session.id,
            amount: actualCashAmount,
            currency: 'IDR',
            detailsJson: JSON.stringify({
              sessionNumber: session.sessionNumber,
              expectedCashAmount: payload.recap.expectedCashAmount,
              actualCashAmount,
              varianceAmount,
              varianceStatus,
              varianceNote,
            }),
          });
        });

        await writeAuditLog(db, ctx.userId, 'hub_pos_session_closed', 'pos_sessions', session.id, {
          sessionNumber: session.sessionNumber,
          expectedCashAmount: payload.recap.expectedCashAmount,
          actualCashAmount,
          varianceAmount,
        });

        const [closedSession] = await db
          .select()
          .from(posSessions)
          .where(eq(posSessions.id, session.id))
          .limit(1);

        return res.json({
          ok: true,
          session: closedSession,
          recap: payload.recap,
          varianceAmount,
          varianceStatus,
          message: `Sesi kasir ${session.sessionNumber} resmi ditutup. Selisih kas: Rp ${varianceAmount.toLocaleString('id-ID')}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menutup sesi kasir.',
        });
      }
    }
  );

  // 2. POS Transaction Detail
  app.get(
    '/api/hub/pos/transactions/:id',
    requireApprovedActiveHub(['pos', 'transactions']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const id = String(req.params.id ?? '').trim();

      try {
        const posTx = await resolvePosTxRecord(db, id);
        if (!posTx) {
          return res.status(404).json({ ok: false, message: 'Transaksi POS tidak ditemukan.' });
        }
        if (posTx.hubPartnerId !== ctx.hubPartnerId) {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang melihat transaksi POS Hub lain.' });
        }

        const [itemRows, payRows, orderRows, verifLogs, receiptBundle] = await Promise.all([
          db.select().from(hubPosItems).where(eq(hubPosItems.posTransactionId, posTx.id)),
          db.select().from(payments).where(eq(payments.orderId, posTx.orderId)).limit(1),
          db.select().from(orders).where(eq(orders.id, posTx.orderId)).limit(1),
          db
            .select()
            .from(paymentVerificationLogs)
            .where(eq(paymentVerificationLogs.orderId, posTx.orderId))
            .orderBy(desc(paymentVerificationLogs.createdAt)),
          loadPosReceiptAndLogs(db, posTx.id, ctx.hubPartnerId),
        ]);

        const canonicalPaymentStatus = mapRawPaymentStatusToCanonical({
          paymentStatus: posTx.paymentStatus,
          orderStatus: orderRows[0]?.orderStatus ?? posTx.status,
          refundedAmount: posTx.refundedAmount,
          totalAmount: posTx.totalAmount,
        });
        const canonicalOrderStatus = mapRawOrderStatusToCanonical({
          orderStatus: orderRows[0]?.orderStatus ?? posTx.status,
          refundedAmount: posTx.refundedAmount,
          totalAmount: posTx.totalAmount,
        });

        return res.json({
          ok: true,
          transaction: {
            ...posTx,
            canonicalPaymentStatus,
            canonicalOrderStatus,
            orderNumber: orderRows[0]?.orderNumber ?? posTx.receiptNumber,
            items: itemRows,
          },
          payment: payRows[0] ?? null,
          verificationLogs: verifLogs,
          receipt: receiptBundle && receiptBundle !== 'FORBIDDEN' ? receiptBundle.receipt : null,
          receiptSnapshot: receiptBundle && receiptBundle !== 'FORBIDDEN' ? receiptBundle.snapshot : null,
          printLogs: receiptBundle && receiptBundle !== 'FORBIDDEN' ? receiptBundle.printLogs : [],
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat detail transaksi POS.',
        });
      }
    }
  );

  // 3. POS Payment Verification (Non-Cash QRIS / Bank Transfer)
  app.post(
    '/api/hub/pos/transactions/:id/verify-payment',
    requireApprovedActiveHub(['pos', 'incoming_orders']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const id = String(req.params.id ?? '').trim();
      const decision = String(req.body?.decision ?? 'verify').trim().toLowerCase();
      const paymentReference = req.body?.paymentReference
        ? String(req.body.paymentReference).trim()
        : null;
      const proofUrl = req.body?.proofUrl ? String(req.body.proofUrl).trim() : null;
      const notes = String(req.body?.notes ?? req.body?.reason ?? '').trim() || null;

      if (!['verify', 'reject'].includes(decision)) {
        return res.status(400).json({ ok: false, message: 'Decision harus verify atau reject.' });
      }
      if (ctx.permissions.incoming_orders === false) {
        return res.status(403).json({
          ok: false,
          message: 'Akun kasir ini tidak memiliki izin verifikasi pembayaran non-tunai.',
        });
      }

      try {
        const posTx = await resolvePosTxRecord(db, id);
        if (!posTx) {
          return res.status(404).json({ ok: false, message: 'Transaksi POS tidak ditemukan.' });
        }
        if (posTx.hubPartnerId !== ctx.hubPartnerId) {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang memverifikasi transaksi Hub lain.' });
        }
        if (posTx.status === 'cancelled') {
          return res.status(409).json({
            ok: false,
            message: 'Transaksi sudah dibatalkan dan tidak dapat diverifikasi.',
          });
        }

        const [orderRows, payRows, itemRows] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, posTx.orderId)).limit(1),
          db.select().from(payments).where(eq(payments.orderId, posTx.orderId)).limit(1),
          db.select().from(hubPosItems).where(eq(hubPosItems.posTransactionId, posTx.id)),
        ]);
        const order = orderRows[0];
        const pay = payRows[0];
        if (!order || !pay) {
          return res.status(404).json({ ok: false, message: 'Data order/pembayaran POS tidak lengkap.' });
        }

        const verifCheck = canVerifyOrRejectHubOrderPayment(
          pay.paymentStatus,
          decision as 'verify' | 'reject'
        );
        if (!verifCheck.allowed) {
          return res.status(verifCheck.statusCode ?? 409).json({
            ok: false,
            message: verifCheck.message,
          });
        }

        if (decision === 'reject' && (!notes || notes.length < 3)) {
          return res.status(400).json({
            ok: false,
            message: 'Alasan penolakan pembayaran minimal 3 karakter wajib diisi.',
          });
        }

        const nowIso = new Date().toISOString();

        if (decision === 'verify') {
          await db.transaction(async (tx) => {
            const pUpdate = await tx
              .update(payments)
              .set({
                paymentStatus: 'paid',
                amountPaid: order.totalAmount,
                paidAt: nowIso,
                paymentReference: paymentReference || pay.paymentReference || posTx.receiptNumber,
                proofImageUrl: proofUrl ?? pay.proofImageUrl,
                proofNotes: notes ?? pay.proofNotes,
                verifiedByUserId: ctx.userId,
                verifiedAt: nowIso,
              })
              .where(and(eq(payments.id, pay.id), or(eq(payments.paymentStatus, 'pending'), eq(payments.paymentStatus, 'pending_verification'), eq(payments.paymentStatus, 'unpaid'), eq(payments.paymentStatus, 'failed'))));

            if (pUpdate.rowsAffected === 0) {
              throw new Error('Pembayaran sudah diverifikasi secara bersamaan.');
            }

            await syncHubPosSettlementOnOrderPaidTx(tx, {
              orderId: order.id,
              paymentId: pay.id,
              verifiedByUserId: ctx.userId,
              action: 'VERIFY_PAID',
              referenceNumber: paymentReference || pay.paymentReference || posTx.receiptNumber,
              proofUrl,
              notes,
              nowIso,
            });

            await tx.insert(orderStatusHistory).values({
              id: crypto.randomUUID(),
              orderId: order.id,
              fromStatus: order.orderStatus,
              toStatus: posTx.fulfillmentKind === 'shipping_order' ? 'processing' : 'completed',
              changedByUserId: ctx.userId,
              reason: `Pembayaran POS ${posTx.receiptNumber} (${posTx.paymentMethod}) diverifikasi oleh ${ctx.fullName}.`,
            });

            await tx.insert(financialAuditLogs).values({
              id: crypto.randomUUID(),
              actorUserId: ctx.userId,
              actorRole: 'hub_operator',
              eventType: 'hub_pos_payment_verified',
              action: 'verify_paid',
              targetTable: 'hub_pos_transactions',
              targetId: posTx.id,
              amount: posTx.totalAmount,
              currency: 'IDR',
              detailsJson: JSON.stringify({
                receiptNumber: posTx.receiptNumber,
                orderNumber: order.orderNumber,
                paymentMethod: posTx.paymentMethod,
                paymentReference: paymentReference || pay.paymentReference,
              }),
            });
          });

          let commissionCreatedCount = 0;
          if (posTx.affiliateUserId) {
            const commRes = await evaluateAndRecordOrderCommissions(db, order.id, ctx.userId).catch(() => ({
              createdCount: 0,
            }));
            commissionCreatedCount = commRes.createdCount;
            if (posTx.fulfillmentKind !== 'shipping_order') {
              await autoApproveCommissionOnOrderDelivered(db, order.id, ctx.userId).catch(() => undefined);
            }
          }

          await checkAndNotifyHubLowStock(db, {
            warehouseId: ctx.hubWarehouseId,
            hubPartnerId: ctx.hubPartnerId,
            hubOwnerUserId: ctx.userId,
            hubName: ctx.hubName,
            items: itemRows.map((i) => ({
              productId: i.productId,
              variantId: i.variantId,
              productName: i.productNameSnapshot,
            })),
            actorUserId: ctx.userId,
          }).catch(() => undefined);

          await writeAuditLog(db, ctx.userId, 'hub_pos_payment_verified', 'hub_pos_transactions', posTx.id, {
            receiptNumber: posTx.receiptNumber,
            paymentMethod: posTx.paymentMethod,
            paymentReference: paymentReference || pay.paymentReference,
            commissionCreatedCount,
          });
          await writeAuditLog(db, ctx.userId, 'hub_pos_sale_completed', 'hub_pos_transactions', posTx.id, {
            receiptNumber: posTx.receiptNumber,
            paymentMethod: posTx.paymentMethod,
            paymentReference: paymentReference || pay.paymentReference,
            settledVia: 'verify_payment',
            commissionCreatedCount,
          });

          const receiptBundle = await loadPosReceiptAndLogs(db, posTx.id, ctx.hubPartnerId);
          return res.json({
            ok: true,
            paymentStatus: 'PAID',
            canonicalPaymentStatus: 'BERHASIL',
            commissionCreatedCount,
            receipt: receiptBundle && receiptBundle !== 'FORBIDDEN' ? receiptBundle.receipt : null,
            receiptSnapshot: receiptBundle && receiptBundle !== 'FORBIDDEN' ? receiptBundle.snapshot : null,
            message: `Pembayaran ${posTx.receiptNumber} terverifikasi BERHASIL & stok resmi terpotong.`,
          });
        }

        // Reject decision
        const cancelOnReject = Boolean(req.body?.cancelOrderOnReject);
        await db.transaction(async (tx) => {
          await tx
            .update(payments)
            .set({
              paymentStatus: 'failed',
              rejectedByUserId: ctx.userId,
              rejectedReason: notes,
            })
            .where(eq(payments.id, pay.id));

          await tx
            .update(hubPosTransactions)
            .set({
              paymentStatus: 'FAILED',
              status: cancelOnReject ? 'cancelled' : 'pending_payment',
              cancelledAt: cancelOnReject ? nowIso : null,
              cancelledByUserId: cancelOnReject ? ctx.userId : null,
              cancelReason: cancelOnReject ? notes : null,
              stockRestoredAt: cancelOnReject && !posTx.stockRestoredAt ? nowIso : posTx.stockRestoredAt,
            })
            .where(eq(hubPosTransactions.id, posTx.id));

          if (cancelOnReject && !posTx.stockRestoredAt) {
            const ordItems = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
            await releaseOrderStockReservationsTx(tx, {
              orderId: order.id,
              orderNumber: order.orderNumber,
              fallbackWarehouseId: ctx.hubWarehouseId,
              items: ordItems,
              actorUserId: ctx.userId,
              reason: `Pembayaran POS ${posTx.receiptNumber} ditolak: ${notes}`,
            });
            await tx
              .update(orders)
              .set({ orderStatus: 'cancelled', fulfillmentStatus: 'cancelled', updatedAt: nowIso })
              .where(eq(orders.id, order.id));
          }

          await tx.insert(paymentVerificationLogs).values({
            id: crypto.randomUUID(),
            paymentId: pay.id,
            orderId: order.id,
            posTransactionId: posTx.id,
            hubPartnerId: ctx.hubPartnerId,
            paymentMethod: posTx.paymentMethod,
            action: 'REJECT',
            verifiedByUserId: ctx.userId,
            amount: posTx.totalAmount,
            referenceNumber: paymentReference,
            proofUrl,
            notes,
            createdAt: nowIso,
          });

          await refreshPosReceiptByOrderOrTx(tx, { posTxId: posTx.id, nowIso });
        });

        await writeAuditLog(db, ctx.userId, 'hub_pos_payment_rejected', 'hub_pos_transactions', posTx.id, {
          receiptNumber: posTx.receiptNumber,
          reason: notes,
          cancelOnReject,
        });

        return res.json({
          ok: true,
          paymentStatus: 'FAILED',
          canonicalPaymentStatus: cancelOnReject ? 'DIBATALKAN' : 'GAGAL',
          message: `Pembayaran ${posTx.receiptNumber} ditandai GAGAL: ${notes}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memverifikasi pembayaran POS.',
        });
      }
    }
  );

  // 4. Pre-Payment POS Cancellation (releases stock reservations cleanly without fake refund)
  app.post(
    '/api/hub/pos/transactions/:id/cancel',
    requireApprovedActiveHub(['pos', 'transactions']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const id = String(req.params.id ?? '').trim();
      const reason = String(req.body?.reason ?? '').trim();
      if (reason.length < 3) {
        return res.status(400).json({ ok: false, message: 'Alasan pembatalan minimal 3 karakter wajib diisi.' });
      }

      try {
        const posTx = await resolvePosTxRecord(db, id);
        if (!posTx) {
          return res.status(404).json({ ok: false, message: 'Transaksi POS tidak ditemukan.' });
        }
        if (posTx.hubPartnerId !== ctx.hubPartnerId) {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang membatalkan transaksi Hub lain.' });
        }
        if (posTx.status === 'cancelled') {
          return res.status(409).json({ ok: false, message: 'Transaksi ini sudah dibatalkan sebelumnya.' });
        }
        if (posTx.paymentStatus === 'PAID' || posTx.paymentStatus === 'PARTIALLY_REFUNDED' || posTx.paymentStatus === 'REFUNDED') {
          return res.status(400).json({
            ok: false,
            message: 'Transaksi yang sudah terbayar tidak bisa dibatalkan langsung. Gunakan menu Retur / Refund.',
          });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          const ordItems = await tx.select().from(orderItems).where(eq(orderItems.orderId, posTx.orderId));
          if (!posTx.stockRestoredAt) {
            await releaseOrderStockReservationsTx(tx, {
              orderId: posTx.orderId,
              orderNumber: posTx.receiptNumber,
              fallbackWarehouseId: ctx.hubWarehouseId,
              items: ordItems,
              actorUserId: ctx.userId,
              reason: `Pembatalan transaksi POS belum lunas (${posTx.receiptNumber}): ${reason}`,
            });
          }

          await tx
            .update(orders)
            .set({
              orderStatus: 'cancelled',
              fulfillmentStatus: 'cancelled',
              updatedAt: nowIso,
            })
            .where(eq(orders.id, posTx.orderId));

          await tx
            .update(payments)
            .set({ paymentStatus: 'failed', rejectedReason: `Dibatalkan: ${reason}` })
            .where(eq(payments.orderId, posTx.orderId));

          await tx
            .update(hubPosTransactions)
            .set({
              status: 'cancelled',
              paymentStatus: 'CANCELLED',
              cancelledAt: nowIso,
              cancelledByUserId: ctx.userId,
              cancelReason: reason,
              stockRestoredAt: posTx.stockRestoredAt || nowIso,
            })
            .where(eq(hubPosTransactions.id, posTx.id));

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId: posTx.orderId,
            fromStatus: 'pending_payment',
            toStatus: 'cancelled',
            changedByUserId: ctx.userId,
            reason,
          });

          await refreshPosReceiptByOrderOrTx(tx, { posTxId: posTx.id, nowIso });
        });

        await writeAuditLog(db, ctx.userId, 'hub_pos_tx_cancelled', 'hub_pos_transactions', posTx.id, {
          receiptNumber: posTx.receiptNumber,
          reason,
        });

        return res.json({
          ok: true,
          status: 'cancelled',
          canonicalPaymentStatus: 'DIBATALKAN',
          message: `Transaksi ${posTx.receiptNumber} dibatalkan dan reservasi stok dikembalikan ke Hub.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membatalkan transaksi POS.',
        });
      }
    }
  );

  // 5. Partial or Full POS Return & Refund (with idempotent stock restock guard & commission reversal)
  app.post(
    '/api/hub/pos/transactions/:id/refund',
    requireApprovedActiveHub(['pos', 'transactions', 'incoming_orders']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const id = String(req.params.id ?? '').trim();
      const refundReason = String(req.body?.reason ?? req.body?.refundReason ?? '').trim();
      const refundMethod = String(req.body?.refundMethod ?? 'cash').trim();
      const refundReference = req.body?.refundReference
        ? String(req.body.refundReference).trim()
        : null;
      const restockReturnedItems = req.body?.restockReturnedItems !== false;
      const reqItems: Array<{ posItemId?: string; productId?: string; quantity?: number }> =
        Array.isArray(req.body?.items) ? req.body.items : [];

      if (refundReason.length < 3) {
        return res.status(400).json({ ok: false, message: 'Alasan retur/refund minimal 3 karakter wajib diisi.' });
      }
      if (refundMethod !== 'cash' && !refundReference) {
        return res.status(400).json({
          ok: false,
          message: 'Refund non-tunai wajib melampirkan nomor referensi transfer/QRIS.',
        });
      }
      if (ctx.permissions.incoming_orders === false) {
        return res.status(403).json({
          ok: false,
          message: 'Akun kasir ini tidak berwenang memproses pengembalian dana.',
        });
      }

      try {
        const posTx = await resolvePosTxRecord(db, id);
        if (!posTx) {
          return res.status(404).json({ ok: false, message: 'Transaksi POS tidak ditemukan.' });
        }
        if (posTx.hubPartnerId !== ctx.hubPartnerId) {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang memproses refund Hub lain.' });
        }
        if (
          posTx.paymentStatus !== 'PAID' &&
          posTx.paymentStatus !== 'PARTIALLY_REFUNDED'
        ) {
          return res.status(400).json({
            ok: false,
            message: 'Refund hanya berlaku untuk transaksi POS yang sudah BERHASIL (PAID).',
          });
        }

        const [orderRows, orderItemRows, payRows, posItemRows, openSessionRows] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, posTx.orderId)).limit(1),
          db.select().from(orderItems).where(eq(orderItems.orderId, posTx.orderId)),
          db.select().from(payments).where(eq(payments.orderId, posTx.orderId)).limit(1),
          db.select().from(hubPosItems).where(eq(hubPosItems.posTransactionId, posTx.id)),
          db
            .select()
            .from(posSessions)
            .where(and(eq(posSessions.hubPartnerId, ctx.hubPartnerId), eq(posSessions.status, 'OPEN')))
            .limit(1),
        ]);

        const order = orderRows[0];
        const pay = payRows[0];
        if (!order || !pay) {
          return res.status(404).json({ ok: false, message: 'Data order/pembayaran transaksi POS tidak ditemukan.' });
        }

        const alreadyRefunded = Math.max(0, Number(posTx.refundedAmount ?? 0));
        const remainingRefundable = Math.max(0, posTx.totalAmount - alreadyRefunded);
        if (remainingRefundable <= 0) {
          return res.status(409).json({ ok: false, message: 'Transaksi ini sudah direfund penuh sebelumnya.' });
        }

        // Compute item-level return quantities if provided
        const itemRefundPlan: Array<{
          posItem: typeof hubPosItems.$inferSelect;
          returnQty: number;
          lineRefundValue: number;
        }> = [];

        if (reqItems.length > 0) {
          for (const ri of reqItems) {
            const matched = posItemRows.find(
              (p) => (ri.posItemId && p.id === ri.posItemId) || (ri.productId && p.productId === ri.productId)
            );
            const qty = Math.floor(Number(ri.quantity ?? 0));
            if (!matched || qty <= 0) {
              return res.status(400).json({ ok: false, message: 'Item retur tidak valid.' });
            }
            const maxReturnable = matched.quantity - Math.max(0, Number(matched.refundedQuantity ?? 0));
            if (qty > maxReturnable) {
              return res.status(400).json({
                ok: false,
                message: `Jumlah retur "${matched.productNameSnapshot}" (${qty}) melebihi sisa item terjual (${maxReturnable}).`,
              });
            }
            const netPerUnit = Math.max(
              0,
              Math.round((matched.lineTotalAmount - matched.promoDiscountShare) / Math.max(1, matched.quantity))
            );
            itemRefundPlan.push({
              posItem: matched,
              returnQty: qty,
              lineRefundValue: netPerUnit * qty,
            });
          }
        } else if (req.body?.refundAmount == null || Number(req.body.refundAmount) >= remainingRefundable) {
          // Full remaining refund: automatically plan remaining unreturned quantities
          for (const p of posItemRows) {
            const remQty = p.quantity - Math.max(0, Number(p.refundedQuantity ?? 0));
            if (remQty > 0) {
              const netPerUnit = Math.max(
                0,
                Math.round((p.lineTotalAmount - p.promoDiscountShare) / Math.max(1, p.quantity))
              );
              itemRefundPlan.push({ posItem: p, returnQty: remQty, lineRefundValue: netPerUnit * remQty });
            }
          }
        }

        const plannedAmount =
          req.body?.refundAmount != null
            ? Math.round(Number(req.body.refundAmount))
            : itemRefundPlan.reduce((s, r) => s + r.lineRefundValue, 0) || remainingRefundable;

        const refundDelta = Math.min(remainingRefundable, plannedAmount);
        if (!Number.isFinite(refundDelta) || refundDelta <= 0 || plannedAmount > remainingRefundable) {
          return res.status(400).json({
            ok: false,
            message: `Nominal refund harus di antara Rp 1 s.d. sisa dapat direfund (Rp ${remainingRefundable.toLocaleString('id-ID')}).`,
          });
        }

        const newCumulativeRefunded = alreadyRefunded + refundDelta;
        const isFullRefund = newCumulativeRefunded >= posTx.totalAmount;
        const nextPosPayStatus = isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        const nextPosStatus = isFullRefund ? 'refunded' : posTx.status;
        const nextOrderStatus = isFullRefund ? 'returned' : order.orderStatus;
        const nowIso = new Date().toISOString();
        const resolvedRef = refundReference || generateOperationalCode('RFD', crypto.randomBytes(2).toString('hex'));

        await db.transaction(async (tx) => {
          const returnId = crypto.randomUUID();
          const returnNumber = generateOperationalCode('RET', crypto.randomBytes(3).toString('hex'));
          await tx.insert(returns).values({
            id: returnId,
            returnNumber,
            orderId: order.id,
            requestedByUserId: order.buyerUserId,
            warehouseId: ctx.hubWarehouseId,
            status: 'completed',
            reason: refundReason,
            inspectionNotes: `${isFullRefund ? 'Refund penuh' : 'Refund sebagian'} POS ${posTx.receiptNumber} (${refundMethod} · ${resolvedRef})`,
            inspectedByUserId: ctx.userId,
            refundPrepStatus: 'completed',
            createdAt: nowIso,
            updatedAt: nowIso,
          });

          for (const plan of itemRefundPlan) {
            const matchedOrderItem =
              orderItemRows.find(
                (oi) =>
                  oi.productId === plan.posItem.productId &&
                  (oi.variantId ?? null) === (plan.posItem.variantId ?? null)
              ) ??
              orderItemRows.find((oi) => oi.productId === plan.posItem.productId) ??
              orderItemRows[0];
            if (matchedOrderItem) {
              await tx.insert(returnItems).values({
                id: crypto.randomUUID(),
                returnId,
                orderItemId: matchedOrderItem.id,
                productId: plan.posItem.productId,
                variantId: plan.posItem.variantId,
                quantityRequested: plan.returnQty,
                quantityApprovedRestock: restockReturnedItems ? plan.returnQty : 0,
                quantityDamaged: restockReturnedItems ? 0 : plan.returnQty,
                conditionStatus: restockReturnedItems ? 'restocked' : 'damaged',
              });
            }

            await tx
              .update(hubPosItems)
              .set({
                refundedQuantity: Math.max(0, Number(plan.posItem.refundedQuantity ?? 0)) + plan.returnQty,
              })
              .where(eq(hubPosItems.id, plan.posItem.id));

            if (restockReturnedItems && plan.returnQty > 0) {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: plan.posItem.productId,
                variantId: plan.posItem.variantId,
                warehouseId: ctx.hubWarehouseId,
                availableDelta: plan.returnQty,
              });
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: plan.posItem.productId,
                variantId: plan.posItem.variantId,
                warehouseId: ctx.hubWarehouseId,
                movementType: 'return_restock',
                quantityDelta: plan.returnQty,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'return',
                referenceId: returnId,
                stockOwnerType: 'hub',
                stockOwnerPartnerId: ctx.hubPartnerId,
                reason: `Restock retur POS (${posTx.receiptNumber} · ${returnNumber}): ${refundReason}`,
                actorUserId: ctx.userId,
              });
            }
          }

          await tx
            .update(hubPosTransactions)
            .set({
              paymentStatus: nextPosPayStatus,
              status: nextPosStatus,
              refundedAmount: newCumulativeRefunded,
              stockRestoredAt: restockReturnedItems && itemRefundPlan.length > 0 ? nowIso : posTx.stockRestoredAt,
            })
            .where(eq(hubPosTransactions.id, posTx.id));

          await tx
            .update(orders)
            .set({
              orderStatus: nextOrderStatus,
              fulfillmentStatus: isFullRefund ? 'returned' : order.fulfillmentStatus,
              refundStatus: isFullRefund ? 'completed' : 'partial',
              refundedAt: nowIso,
              refundAmount: newCumulativeRefunded,
              refundMethod,
              refundReference: resolvedRef,
              refundReason,
              refundCompletedByUserId: ctx.userId,
              updatedAt: nowIso,
            })
            .where(eq(orders.id, order.id));

          await tx
            .update(payments)
            .set({
              paymentStatus: isFullRefund ? 'refunded' : 'paid',
            })
            .where(eq(payments.id, pay.id));

          await tx
            .update(hubPickupRecords)
            .set({ status: isFullRefund ? 'CANCELLED' : 'PICKED_UP', updatedAt: nowIso })
            .where(eq(hubPickupRecords.orderId, order.id));

          // Record cash refund outflow in active cashier session if refunded in cash
          const targetSessionId =
            openSessionRows[0]?.id ??
            (posTx.posSessionId && refundMethod === 'cash' ? posTx.posSessionId : null);
          if (refundMethod === 'cash' && targetSessionId) {
            await tx.insert(posCashMovements).values({
              id: crypto.randomUUID(),
              posSessionId: targetSessionId,
              hubPartnerId: ctx.hubPartnerId,
              movementType: 'cash_refund',
              amount: refundDelta,
              reason: `Refund tunai POS ${posTx.receiptNumber}: ${refundReason}`,
              referenceNumber: resolvedRef,
              recordedByUserId: ctx.userId,
              createdAt: nowIso,
            });
          }

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId: order.id,
            fromStatus: order.orderStatus,
            toStatus: nextOrderStatus,
            changedByUserId: ctx.userId,
            reason: `${isFullRefund ? 'Refund penuh' : 'Refund sebagian'} POS Rp ${refundDelta.toLocaleString('id-ID')} (${refundMethod} · ${resolvedRef}): ${refundReason}`,
          });

          await tx.insert(financialAuditLogs).values({
            id: crypto.randomUUID(),
            actorUserId: ctx.userId,
            actorRole: 'hub_operator',
            eventType: isFullRefund ? 'hub_pos_refund_full' : 'hub_pos_refund_partial',
            action: isFullRefund ? 'refund_full' : 'refund_partial',
            targetTable: 'hub_pos_transactions',
            targetId: posTx.id,
            amount: refundDelta,
            currency: 'IDR',
            detailsJson: JSON.stringify({
              receiptNumber: posTx.receiptNumber,
              refundDelta,
              cumulativeRefunded: newCumulativeRefunded,
              refundMethod,
              refundReference: resolvedRef,
              restockReturnedItems,
              itemCountRestored: itemRefundPlan.reduce((s, r) => s + r.returnQty, 0),
            }),
          });

          await refreshPosReceiptByOrderOrTx(tx, { posTxId: posTx.id, nowIso });
        });

        if (isFullRefund) {
          await cancelOrReverseOrderCommissions(
            db,
            order.id,
            ctx.userId,
            `Refund penuh POS ${posTx.receiptNumber}: ${refundReason}`
          ).catch(() => undefined);
        } else {
          await partiallyReverseOrderCommissions(db, {
            orderId: order.id,
            refundDeltaAmount: refundDelta,
            orderTotalAmount: posTx.totalAmount,
            actorUserId: ctx.userId,
            reason: `Refund sebagian POS ${posTx.receiptNumber}: ${refundReason}`,
            idempotencyToken: resolvedRef,
          }).catch(() => undefined);
        }

        await writeAuditLog(db, ctx.userId, 'hub_pos_refund_processed', 'hub_pos_transactions', posTx.id, {
          receiptNumber: posTx.receiptNumber,
          isFullRefund,
          refundDelta,
          cumulativeRefunded: newCumulativeRefunded,
        });

        const receiptBundle = await loadPosReceiptAndLogs(db, posTx.id, ctx.hubPartnerId);
        return res.json({
          ok: true,
          isFullRefund,
          refundDelta,
          cumulativeRefunded: newCumulativeRefunded,
          paymentStatus: nextPosPayStatus,
          canonicalPaymentStatus: isFullRefund ? 'DIKEMBALIKAN_PENUH' : 'DIKEMBALIKAN_SEBAGIAN',
          receiptSnapshot: receiptBundle && receiptBundle !== 'FORBIDDEN' ? receiptBundle.snapshot : null,
          message: `Refund ${isFullRefund ? 'penuh' : 'sebagian'} Rp ${refundDelta.toLocaleString('id-ID')} untuk ${posTx.receiptNumber} berhasil dicatat.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses refund POS.',
        });
      }
    }
  );

  // 6. Receipts, Print Logs & Reprint (strictly non-mutating to transaction/payment/stock)
  app.get(
    '/api/hub/pos/receipts/:id',
    requireApprovedActiveHub(['pos', 'transactions']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const id = String(req.params.id ?? '').trim();
      try {
        const bundle = await loadPosReceiptAndLogs(db, id, ctx.hubPartnerId);
        if (!bundle) {
          return res.status(404).json({ ok: false, message: 'Struk POS tidak ditemukan.' });
        }
        if (bundle === 'FORBIDDEN') {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang mengakses struk milik Hub lain.' });
        }
        return res.json({
          ok: true,
          receipt: bundle.receipt,
          snapshot: bundle.snapshot,
          printLogs: bundle.printLogs,
          printerSettings: bundle.printerSettings,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat struk POS.',
        });
      }
    }
  );

  app.post(
    '/api/hub/pos/receipts/:id/print-log',
    requireApprovedActiveHub(['pos', 'transactions']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const id = String(req.params.id ?? '').trim();
      const requestedAction = String(req.body?.printAction ?? '').trim().toUpperCase();
      const explicitCopy = Boolean(req.body?.isReprint);
      const paperWidth = normalizePosPaperWidth(req.body?.paperWidth);
      const printerType = normalizePosPrinterType(req.body?.printerType);
      const copies = Math.max(1, Math.min(5, Math.round(Number(req.body?.copies ?? 1))));
      const notes = req.body?.notes ? String(req.body.notes).trim() : null;

      try {
        const bundle = await loadPosReceiptAndLogs(db, id, ctx.hubPartnerId);
        if (!bundle) {
          return res.status(404).json({ ok: false, message: 'Struk POS tidak ditemukan.' });
        }
        if (bundle === 'FORBIDDEN') {
          return res.status(403).json({ ok: false, message: 'Tidak berwenang mencetak struk milik Hub lain.' });
        }

        const nowIso = new Date().toISOString();
        const isReprint =
          explicitCopy ||
          requestedAction === 'REPRINT' ||
          (bundle.receipt.lastPrintedAt != null && !['PDF_DOWNLOAD', 'THERMAL_ESC_POS'].includes(requestedAction));

        const printAction = ['INITIAL_PRINT', 'REPRINT', 'PDF_DOWNLOAD', 'THERMAL_ESC_POS'].includes(
          requestedAction
        )
          ? requestedAction
          : isReprint
            ? 'REPRINT'
            : 'INITIAL_PRINT';

        const isCopyWatermark = isReprint || printAction === 'REPRINT';
        const logId = crypto.randomUUID();
        const nextReprintCount =
          isCopyWatermark ? Number(bundle.receipt.reprintCount ?? 0) + 1 : Number(bundle.receipt.reprintCount ?? 0);

        await db.transaction(async (tx) => {
          await tx.insert(receiptPrintLogs).values({
            id: logId,
            posReceiptId: bundle.receipt.id,
            posTransactionId: bundle.receipt.posTransactionId,
            hubPartnerId: ctx.hubPartnerId,
            printedByUserId: ctx.userId,
            printAction,
            isCopyWatermark,
            paperWidth,
            printerType,
            copies,
            status: 'COMPLETED',
            notes,
            printedAt: nowIso,
          });

          await tx
            .update(posReceipts)
            .set({
              reprintCount: nextReprintCount,
              lastPrintedAt: nowIso,
              updatedAt: nowIso,
            })
            .where(eq(posReceipts.id, bundle.receipt.id));
        });

        await writeAuditLog(db, ctx.userId, 'hub_pos_receipt_printed', 'pos_receipts', bundle.receipt.id, {
          receiptNumber: bundle.receipt.receiptNumber,
          printAction,
          isCopyWatermark,
          reprintCount: nextReprintCount,
          paperWidth,
          printerType,
        });

        const updatedBundle = await loadPosReceiptAndLogs(db, bundle.receipt.id, ctx.hubPartnerId);
        return res.status(201).json({
          ok: true,
          printLogId: logId,
          printAction,
          isCopyWatermark,
          reprintCount: nextReprintCount,
          receipt: updatedBundle && updatedBundle !== 'FORBIDDEN' ? updatedBundle.receipt : bundle.receipt,
          printLogs: updatedBundle && updatedBundle !== 'FORBIDDEN' ? updatedBundle.printLogs : [],
          message: isCopyWatermark
            ? `Cetak ulang struk ${bundle.receipt.receiptNumber} (SALINAN ke-${nextReprintCount}) dicatat.`
            : `Cetak struk ${bundle.receipt.receiptNumber} berhasil dicatat.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mencatat aktivitas cetak struk.',
        });
      }
    }
  );

  // 7. Hub Printer Settings
  app.get(
    '/api/hub/pos/printer-settings',
    requireApprovedActiveHub(['pos', 'transactions']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const settings = await getHubPrinterSettings(db, ctx.hubPartnerId);
        return res.json({ ok: true, settings });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat pengaturan printer.',
        });
      }
    }
  );

  app.put(
    '/api/hub/pos/printer-settings',
    requireApprovedActiveHub('pos'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const printerType = normalizePosPrinterType(req.body?.printerType);
      const paperWidth = normalizePosPaperWidth(req.body?.paperWidth);
      const marginMm = Math.max(0, Math.min(20, Math.round(Number(req.body?.marginMm ?? 4))));
      const fontSize = normalizePosFontSize(req.body?.fontSize);
      const copies = Math.max(1, Math.min(5, Math.round(Number(req.body?.copies ?? 1))));
      const autoPrint = Boolean(req.body?.autoPrint);
      const showLogo = req.body?.showLogo !== false;
      const showSku = req.body?.showSku !== false;
      const showCashier = req.body?.showCashier !== false;
      const showCustomer = req.body?.showCustomer !== false;
      const closingMessage =
        String(req.body?.closingMessage ?? DEFAULT_POS_PRINTER_SETTINGS.closingMessage).trim() ||
        DEFAULT_POS_PRINTER_SETTINGS.closingMessage;
      const hubContactNote = req.body?.hubContactNote
        ? String(req.body.hubContactNote).trim()
        : null;
      const nowIso = new Date().toISOString();

      try {
        const existing = await db
          .select({ id: posPrinterSettings.id })
          .from(posPrinterSettings)
          .where(eq(posPrinterSettings.hubPartnerId, ctx.hubPartnerId))
          .limit(1);

        if (existing.length > 0) {
          await db
            .update(posPrinterSettings)
            .set({
              printerType,
              paperWidth,
              marginMm,
              fontSize,
              copies,
              autoPrint,
              showLogo,
              showSku,
              showCashier,
              showCustomer,
              closingMessage,
              hubContactNote,
              updatedByUserId: ctx.userId,
              updatedAt: nowIso,
            })
            .where(eq(posPrinterSettings.id, existing[0].id));
        } else {
          await db.insert(posPrinterSettings).values({
            id: crypto.randomUUID(),
            hubPartnerId: ctx.hubPartnerId,
            printerType,
            paperWidth,
            marginMm,
            fontSize,
            copies,
            autoPrint,
            showLogo,
            showSku,
            showCashier,
            showCustomer,
            closingMessage,
            hubContactNote,
            updatedByUserId: ctx.userId,
            updatedAt: nowIso,
          });
        }

        const updated = await getHubPrinterSettings(db, ctx.hubPartnerId);
        return res.json({
          ok: true,
          settings: updated,
          message: `Pengaturan printer (${paperWidth}, ${printerType}) tersimpan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan printer.',
        });
      }
    }
  );
}
