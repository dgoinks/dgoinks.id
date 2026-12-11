import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  auditLogs,
  hubGoodsReceiptItems,
  hubGoodsReceipts,
  hubOperationalCosts,
  hubPaymentProfileHistory,
  hubPickupRecords,
  hubPosTransactions,
  hubProcurementItems,
  hubProcurementOrders,
  hubProfiles,
  hubStockCorrections,
  hubStockExtensions,
  hubStockOpnames,
  inventoryBalances,
  inventoryMovements,
  orders,
  partnerApplications,
  partnerApprovalHistory,
  partnerProfiles,
  payments,
  products,
  productVariants,
  users,
  warehouses,
} from '../db/schema';
import {
  HUB_MENU_KEYS,
  buildDefaultHubPermissions,
  canTransitionHubProcurementStatus,
  normalizeHubProcurementStatus,
  parseHubDeliveryCoverageAreas,
  parseHubPermissions,
  validateProcurementDispatchQuantities,
  type HubMenuPermissions,
  type HubProcurementStatus,
} from '../shared/dgoinksHub';
import { requireEnterprisePermission } from './enterpriseAdminRoutes';
import {
  buildHubPaymentProfileView,
  extractHubPaymentSnapshot,
  recordHubPaymentProfileHistoryTx,
} from './hubHybridPaymentHelpers';
import { normalizeHubPaymentVerificationStatus } from '../shared/hubHybridPayment';
import {
  ensureHubWarehouse,
  getWarehouseOwnerMeta,
  upsertBalanceAndSyncLegacyStock,
} from './inventoryHelpers';
import { createAndQueueBusinessNotification } from './notificationEngine';
import { writeFinancialAuditLog } from './prompt6FinanceRoutes';
import { writeAuditLog, type AuthedRequest } from './stage2Routes';

export function registerDgoinksHubAdminRoutes(app: Express) {
  async function loadHubByPartnerId(
    db: NonNullable<ReturnType<typeof getDb>>,
    partnerId: string
  ) {
    const partnerRows = await db
      .select()
      .from(partnerProfiles)
      .where(and(eq(partnerProfiles.id, partnerId), eq(partnerProfiles.partnerTier, 'dgoinks_hub')))
      .limit(1);
    if (partnerRows.length === 0) return null;
    const partner = partnerRows[0];

    let hubRows = await db
      .select()
      .from(hubProfiles)
      .where(eq(hubProfiles.partnerProfileId, partner.id))
      .limit(1);
    if (hubRows.length === 0) {
      await db
        .insert(hubProfiles)
        .values({
          id: crypto.randomUUID(),
          partnerProfileId: partner.id,
          userId: partner.userId,
          operationalStatus:
            partner.verificationStatus === 'suspended'
              ? 'SUSPENDED'
              : partner.verificationStatus === 'terminated'
                ? 'TERMINATED'
                : 'APPROVED',
          streetAddress: partner.publicAddress ?? null,
          operationalPhone: partner.publicContact ?? partner.phoneWhatsapp,
          permissionsJson: JSON.stringify(buildDefaultHubPermissions()),
        })
        .onConflictDoNothing();
      hubRows = await db
        .select()
        .from(hubProfiles)
        .where(eq(hubProfiles.partnerProfileId, partner.id))
        .limit(1);
    }

    const wh = await ensureHubWarehouse(db, {
      id: partner.id,
      partnerCode: partner.partnerCode,
      businessName: partner.businessName,
      contactPerson: partner.contactPerson,
      phoneWhatsapp: partner.phoneWhatsapp,
      cityProvince: partner.cityProvince,
      publicAddress: hubRows[0]?.streetAddress || partner.publicAddress,
    });

    return {
      partner,
      hubProfile: hubRows[0],
      warehouse: wh,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Inspect Specific Hub Operational Overview
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/hubs/:partnerId/overview',
    requireEnterprisePermission('hubs', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const partnerId = String(req.params.partnerId ?? '').trim();

      try {
        const bundle = await loadHubByPartnerId(db, partnerId);
        if (!bundle) {
          return res.status(404).json({ ok: false, message: 'DGOINKS Hub tidak ditemukan.' });
        }
        const { partner, hubProfile, warehouse } = bundle;

        const [
          ownerRows,
          balRows,
          centralBalRows,
          extRows,
          procRows,
          grnRows,
          opnameRows,
          corrRows,
          pickupRows,
          posRows,
          costRows,
          hubOrderRows,
          auditRows,
          payHistRows,
        ] = await Promise.all([
          db
            .select({
              id: users.id,
              memberId: users.memberId,
              fullName: users.fullName,
              email: users.email,
              phoneWhatsapp: users.phoneWhatsapp,
            })
            .from(users)
            .where(eq(users.id, partner.userId))
            .limit(1),
          db
            .select({
              productId: inventoryBalances.productId,
              productName: products.name,
              variantId: inventoryBalances.variantId,
              variantKey: inventoryBalances.variantKey,
              variantName: productVariants.variantName,
              quantityAvailable: inventoryBalances.quantityAvailable,
              quantityReserved: inventoryBalances.quantityReserved,
              reorderThreshold: inventoryBalances.reorderThreshold,
            })
            .from(inventoryBalances)
            .innerJoin(products, eq(inventoryBalances.productId, products.id))
            .leftJoin(productVariants, eq(inventoryBalances.variantId, productVariants.id))
            .where(eq(inventoryBalances.warehouseId, warehouse.id)),
          db
            .select({
              productId: inventoryBalances.productId,
              productName: products.name,
              variantId: inventoryBalances.variantId,
              variantKey: inventoryBalances.variantKey,
              variantName: productVariants.variantName,
              quantityAvailable: inventoryBalances.quantityAvailable,
              quantityReserved: inventoryBalances.quantityReserved,
            })
            .from(inventoryBalances)
            .innerJoin(products, eq(inventoryBalances.productId, products.id))
            .leftJoin(productVariants, eq(inventoryBalances.variantId, productVariants.id))
            .where(eq(inventoryBalances.warehouseId, 'wh-main-central')),
          db
            .select()
            .from(hubStockExtensions)
            .where(eq(hubStockExtensions.warehouseId, warehouse.id)),
          db
            .select()
            .from(hubProcurementOrders)
            .where(eq(hubProcurementOrders.hubPartnerId, partner.id))
            .orderBy(desc(hubProcurementOrders.createdAt))
            .limit(30),
          db
            .select()
            .from(hubGoodsReceipts)
            .where(eq(hubGoodsReceipts.hubPartnerId, partner.id))
            .orderBy(desc(hubGoodsReceipts.createdAt))
            .limit(30),
          db
            .select()
            .from(hubStockOpnames)
            .where(eq(hubStockOpnames.hubPartnerId, partner.id))
            .orderBy(desc(hubStockOpnames.createdAt))
            .limit(20),
          db
            .select({
              id: hubStockCorrections.id,
              correctionNumber: hubStockCorrections.correctionNumber,
              productName: products.name,
              deltaQty: hubStockCorrections.deltaQty,
              targetBucket: hubStockCorrections.targetBucket,
              reason: hubStockCorrections.reason,
              status: hubStockCorrections.status,
              reviewNotes: hubStockCorrections.reviewNotes,
              createdAt: hubStockCorrections.createdAt,
            })
            .from(hubStockCorrections)
            .innerJoin(products, eq(hubStockCorrections.productId, products.id))
            .where(eq(hubStockCorrections.hubPartnerId, partner.id))
            .orderBy(desc(hubStockCorrections.createdAt))
            .limit(30),
          db
            .select()
            .from(hubPickupRecords)
            .where(eq(hubPickupRecords.hubPartnerId, partner.id))
            .orderBy(desc(hubPickupRecords.createdAt))
            .limit(30),
          db
            .select()
            .from(hubPosTransactions)
            .where(eq(hubPosTransactions.hubPartnerId, partner.id))
            .orderBy(desc(hubPosTransactions.createdAt))
            .limit(30),
          db
            .select()
            .from(hubOperationalCosts)
            .where(eq(hubOperationalCosts.hubPartnerId, partner.id))
            .orderBy(desc(hubOperationalCosts.incurredDate))
            .limit(30),
          db
            .select({
              id: orders.id,
              orderNumber: orders.orderNumber,
              orderStatus: orders.orderStatus,
              fulfillmentStatus: orders.fulfillmentStatus,
              totalAmount: orders.totalAmount,
              createdAt: orders.createdAt,
            })
            .from(orders)
            .where(eq(orders.fulfillmentPartnerId, partner.id))
            .orderBy(desc(orders.createdAt))
            .limit(30),
          db
            .select()
            .from(auditLogs)
            .where(
              inArray(auditLogs.targetTable, [
                'hub_profiles',
                'hub_payment_profile_history',
                'hub_procurement_orders',
                'hub_goods_receipts',
                'hub_stock_corrections',
                'hub_pos_transactions',
              ])
            )
            .orderBy(desc(auditLogs.createdAt))
            .limit(40),
          db
            .select()
            .from(hubPaymentProfileHistory)
            .where(eq(hubPaymentProfileHistory.hubPartnerId, partner.id))
            .orderBy(desc(hubPaymentProfileHistory.createdAt))
            .limit(30),
        ]);

        const extMap = new Map(extRows.map((e) => [`${e.productId}::${e.variantKey}`, e]));
        const inventory = balRows.map((b) => {
          const ext = extMap.get(`${b.productId}::${b.variantKey}`);
          return {
            ...b,
            quantityUnsellable: ext?.quantityUnsellable ?? 0,
            minStockThreshold: ext?.minStockThreshold ?? b.reorderThreshold,
            batchCode: ext?.batchCode ?? null,
            expiryDate: ext?.expiryDate ?? null,
          };
        });

        let procItemsByPo = new Map<string, Array<typeof hubProcurementItems.$inferSelect>>();
        if (procRows.length > 0) {
          const pItems = await db
            .select()
            .from(hubProcurementItems)
            .where(inArray(hubProcurementItems.procurementOrderId, procRows.map((p) => p.id)));
          for (const pi of pItems) {
            const list = procItemsByPo.get(pi.procurementOrderId) ?? [];
            list.push(pi);
            procItemsByPo.set(pi.procurementOrderId, list);
          }
        }

        let grnItemsByGrn = new Map<string, Array<typeof hubGoodsReceiptItems.$inferSelect>>();
        if (grnRows.length > 0) {
          const gItems = await db
            .select()
            .from(hubGoodsReceiptItems)
            .where(inArray(hubGoodsReceiptItems.goodsReceiptId, grnRows.map((g) => g.id)));
          for (const gi of gItems) {
            const list = grnItemsByGrn.get(gi.goodsReceiptId) ?? [];
            list.push(gi);
            grnItemsByGrn.set(gi.goodsReceiptId, list);
          }
        }

        const deliveryCoverageAreas = parseHubDeliveryCoverageAreas(
          hubProfile.deliveryCoverageAreasJson,
          hubProfile.serviceArea
        );

        return res.json({
          ok: true,
          owner: ownerRows[0] ?? null,
          partner,
          hubProfile: {
            ...hubProfile,
            deliveryCoverageAreas,
          },
          paymentProfile: buildHubPaymentProfileView(hubProfile, { maskAccountNumber: false }),
          paymentProfileHistory: payHistRows,
          permissions: parseHubPermissions(hubProfile.permissionsJson),
          warehouse,
          inventory,
          centralInventory: centralBalRows,
          procurements: procRows.map((p) => ({
            ...p,
            status: normalizeHubProcurementStatus(p.status),
            items: procItemsByPo.get(p.id) ?? [],
          })),
          goodsReceipts: grnRows.map((g) => ({ ...g, items: grnItemsByGrn.get(g.id) ?? [] })),
          opnames: opnameRows,
          corrections: corrRows,
          pickups: pickupRows,
          posTransactions: posRows,
          operationalCosts: costRows,
          orders: hubOrderRows,
          auditLogs: auditRows,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat detail operasional DGOINKS Hub.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 1b. Hub Payment Profile Verification (Admin Review Only - Never Overwrites Account)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/hubs/:partnerId/payment-profile',
    requireEnterprisePermission('hubs', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const partnerId = String(req.params.partnerId ?? '').trim();
      try {
        const bundle = await loadHubByPartnerId(db, partnerId);
        if (!bundle) {
          return res.status(404).json({ ok: false, message: 'DGOINKS Hub tidak ditemukan.' });
        }
        const history = await db
          .select()
          .from(hubPaymentProfileHistory)
          .where(eq(hubPaymentProfileHistory.hubPartnerId, bundle.partner.id))
          .orderBy(desc(hubPaymentProfileHistory.createdAt))
          .limit(30);

        return res.json({
          ok: true,
          partner: {
            id: bundle.partner.id,
            partnerCode: bundle.partner.partnerCode,
            businessName: bundle.partner.businessName,
            verificationStatus: bundle.partner.verificationStatus,
          },
          paymentProfile: buildHubPaymentProfileView(bundle.hubProfile, { maskAccountNumber: false }),
          history,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat profil pembayaran Hub.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/hubs/:partnerId/payment-profile/verify',
    requireEnterprisePermission('hubs', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const partnerId = String(req.params.partnerId ?? '').trim();
      const rawDecision = String(req.body?.decision ?? '').trim().toUpperCase();
      const decision = rawDecision === 'VERIFIED' ? 'VERIFIED' : rawDecision === 'REJECTED' ? 'REJECTED' : null;
      const rejectedReason = String(req.body?.rejectedReason ?? req.body?.reason ?? '').trim();
      const approvePersonalAccount = Boolean(req.body?.approvePersonalAccount);
      const personalAccountPolicyNote =
        String(req.body?.personalAccountPolicyNote ?? '').trim() || null;

      if (!decision) {
        return res.status(400).json({
          ok: false,
          message: 'Keputusan verifikasi profil pembayaran Hub harus VERIFIED atau REJECTED.',
        });
      }
      if (decision === 'REJECTED' && rejectedReason.length < 5) {
        return res.status(400).json({
          ok: false,
          message: 'Alasan penolakan minimal 5 karakter wajib diisi saat menolak profil pembayaran Hub.',
        });
      }

      try {
        const bundle = await loadHubByPartnerId(db, partnerId);
        if (!bundle) {
          return res.status(404).json({ ok: false, message: 'DGOINKS Hub tidak ditemukan.' });
        }
        const { partner, hubProfile } = bundle;

        const hasBank = Boolean(
          hubProfile.paymentBankName &&
            hubProfile.paymentAccountNumber &&
            hubProfile.paymentAccountHolder
        );
        const hasQris = Boolean(
          hubProfile.paymentQrisMerchantId &&
            (hubProfile.paymentQrisPayload || hubProfile.paymentQrisImageUrl)
        );

        if (decision === 'VERIFIED') {
          if (!hasBank && !hasQris) {
            return res.status(400).json({
              ok: false,
              message:
                'DGOINKS Hub belum melengkapi data Rekening Bank atau QRIS sebelum diverifikasi.',
            });
          }
          if (
            hubProfile.paymentIsPersonalAccount &&
            !approvePersonalAccount &&
            !hubProfile.paymentPersonalAccountApprovedByUserId
          ) {
            return res.status(400).json({
              ok: false,
              message:
                'Rekening ditandai sebagai rekening pribadi. Centang persetujuan pengecualian kebijakan rekening pribadi untuk menyetujui.',
            });
          }
        }

        const nowIso = new Date().toISOString();
        const prevStatus = normalizeHubPaymentVerificationStatus(hubProfile.paymentVerificationStatus);
        const prevSnapshot = extractHubPaymentSnapshot(hubProfile);
        const nextPersonalApprovedBy =
          decision === 'VERIFIED'
            ? hubProfile.paymentIsPersonalAccount
              ? actor.id
              : null
            : hubProfile.paymentPersonalAccountApprovedByUserId;

        await db.transaction(async (tx) => {
          await tx
            .update(hubProfiles)
            .set({
              paymentVerificationStatus: decision,
              paymentVerifiedByUserId: decision === 'VERIFIED' ? actor.id : null,
              paymentVerifiedAt: decision === 'VERIFIED' ? nowIso : null,
              paymentRejectedReason: decision === 'REJECTED' ? rejectedReason : null,
              paymentPersonalAccountApprovedByUserId: nextPersonalApprovedBy,
              paymentPersonalAccountPolicyNote:
                personalAccountPolicyNote ?? hubProfile.paymentPersonalAccountPolicyNote,
              updatedAt: nowIso,
            })
            .where(eq(hubProfiles.id, hubProfile.id));

          await recordHubPaymentProfileHistoryTx(tx, {
            hubPartnerId: partner.id,
            changedByUserId: actor.id,
            actorRole: actor.roleCode,
            actionType: decision === 'VERIFIED' ? 'verified' : 'rejected',
            previousSnapshot: prevSnapshot,
            newSnapshot: prevSnapshot,
            previousVerificationStatus: prevStatus,
            nextVerificationStatus: decision,
            reason:
              decision === 'REJECTED'
                ? rejectedReason
                : personalAccountPolicyNote ?? 'Profil rekening & QRIS Hub diverifikasi sah',
          });
        });

        await Promise.all([
          writeAuditLog(
            db,
            actor.id,
            decision === 'VERIFIED' ? 'hub_payment_profile_verified' : 'hub_payment_profile_rejected',
            'hub_profiles',
            hubProfile.id,
            { partnerId: partner.id, decision, rejectedReason: rejectedReason || null },
            { actorRole: actor.roleCode, eventType: 'finance' }
          ),
          writeFinancialAuditLog(db, {
            actorUserId: actor.id,
            actorRole: actor.roleCode,
            eventType: 'hub_payment_profile',
            action:
              decision === 'VERIFIED'
                ? 'hub_payment_profile_verified'
                : 'hub_payment_profile_rejected',
            targetTable: 'hub_profiles',
            targetId: hubProfile.id,
            details: { partnerId: partner.id, decision, rejectedReason: rejectedReason || null },
          }),
          createAndQueueBusinessNotification(db, {
            recipientUserId: partner.userId,
            category: 'finance',
            messageGroup: 'operational',
            notificationType:
              decision === 'VERIFIED'
                ? 'hub_payment_profile_verified'
                : 'hub_payment_profile_rejected',
            title:
              decision === 'VERIFIED'
                ? `Profil Pembayaran ${partner.businessName} Terverifikasi`
                : `Profil Pembayaran ${partner.businessName} Ditolak`,
            message:
              decision === 'VERIFIED'
                ? `Rekening/QRIS resmi DGOINKS Hub Anda telah diverifikasi dan siap menerima pembayaran langsung dari pelanggan.`
                : `Profil rekening/QRIS Anda perlu diperbaiki: ${rejectedReason}`,
            relatedEntityType: 'hub_profiles',
            relatedRecordId: hubProfile.id,
            priority: 'high',
            idempotencyKey: `hub_pay_verify:${hubProfile.id}:${nowIso}`,
          }),
        ]);

        const updatedProfileRows = await db
          .select()
          .from(hubProfiles)
          .where(eq(hubProfiles.id, hubProfile.id))
          .limit(1);

        return res.json({
          ok: true,
          paymentProfile: buildHubPaymentProfileView(updatedProfileRows[0] ?? hubProfile, {
            maskAccountNumber: false,
          }),
          message:
            decision === 'VERIFIED'
              ? `Rekening & QRIS ${partner.businessName} resmi terverifikasi.`
              : `Profil pembayaran ${partner.businessName} ditolak dan dikembalikan ke Hub.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message:
            err instanceof Error ? err.message : 'Gagal memverifikasi profil pembayaran Hub.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 2. Hub Activation, Suspension & Termination
  // ---------------------------------------------------------------------------
  async function transitionHubOperationalState(params: {
    req: AuthedRequest;
    res: Response;
    targetState: 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
  }) {
    const { req, res, targetState } = params;
    const db = getDb()!;
    const actor = req.authUser!;
    const partnerId = String(req.params.partnerId ?? '').trim();
    const reason = String(req.body?.reason ?? '').trim() || null;

    if ((targetState === 'SUSPENDED' || targetState === 'TERMINATED') && !reason) {
      return res.status(400).json({
        ok: false,
        message: 'Alasan wajib diisi saat menonaktifkan sementara atau menghentikan DGOINKS Hub.',
      });
    }

    try {
      const bundle = await loadHubByPartnerId(db, partnerId);
      if (!bundle) {
        return res.status(404).json({ ok: false, message: 'DGOINKS Hub tidak ditemukan.' });
      }
      const { partner, hubProfile } = bundle;

      if (targetState === 'ACTIVE' && partner.verificationStatus !== 'approved' && partner.verificationStatus !== 'suspended') {
        return res.status(400).json({
          ok: false,
          message: 'Pengajuan DGOINKS Hub harus disetujui terlebih dahulu sebelum dapat diaktifkan.',
        });
      }

      const nowIso = new Date().toISOString();
      const nextVerification =
        targetState === 'ACTIVE'
          ? 'approved'
          : targetState === 'SUSPENDED'
            ? 'suspended'
            : 'terminated';

      await db.transaction(async (tx) => {
        await tx
          .update(hubProfiles)
          .set({
            operationalStatus: targetState,
            statusReason: reason,
            ...(targetState === 'ACTIVE'
              ? { activatedByUserId: actor.id, activatedAt: nowIso, suspendedAt: null }
              : targetState === 'SUSPENDED'
                ? { suspendedAt: nowIso }
                : { terminatedAt: nowIso }),
            updatedAt: nowIso,
          })
          .where(eq(hubProfiles.id, hubProfile.id));

        await tx
          .update(partnerProfiles)
          .set({
            verificationStatus: nextVerification,
            ...(targetState === 'TERMINATED' ? { isPublicListed: false } : {}),
            updatedAt: nowIso,
          })
          .where(eq(partnerProfiles.id, partner.id));

        const latestApps = await tx
          .select()
          .from(partnerApplications)
          .where(
            and(
              eq(partnerApplications.userId, partner.userId),
              eq(partnerApplications.partnershipTier, 'dgoinks_hub')
            )
          )
          .orderBy(desc(partnerApplications.createdAt))
          .limit(1);

        if (latestApps.length > 0) {
          const appRow = latestApps[0];
          await tx
            .update(partnerApplications)
            .set({
              reviewStatus: targetState === 'ACTIVE' ? 'approved' : nextVerification,
              statusReason: reason ?? appRow.statusReason,
              ...(targetState === 'SUSPENDED' ? { suspendedAt: nowIso } : {}),
              ...(targetState === 'TERMINATED' ? { terminatedAt: nowIso } : {}),
            })
            .where(eq(partnerApplications.id, appRow.id));

          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: appRow.id,
            fromStatus: hubProfile.operationalStatus,
            toStatus: targetState,
            decisionReason: reason || `Status operasional Hub diubah menjadi ${targetState} oleh ${actor.email}.`,
            actorUserId: actor.id,
            actorEmail: actor.email,
          });
        }

        if (targetState === 'TERMINATED') {
          await tx
            .update(users)
            .set({ roleId: 'role_customer_member', updatedAt: nowIso })
            .where(eq(users.id, partner.userId));
        } else if (targetState === 'ACTIVE') {
          await tx
            .update(users)
            .set({ roleId: 'role_dgoinks_hub', updatedAt: nowIso })
            .where(eq(users.id, partner.userId));
        }
      });

      await writeAuditLog(
        db,
        actor.id,
        `hub_operational_${targetState.toLowerCase()}`,
        'hub_profiles',
        hubProfile.id,
        {
          partnerId: partner.id,
          hubCode: partner.partnerCode,
          fromStatus: hubProfile.operationalStatus,
          toStatus: targetState,
          reason,
        },
        { actorRole: actor.roleCode, eventType: 'partnership' }
      );

      await createAndQueueBusinessNotification(db, {
        recipientUserId: partner.userId,
        category: 'partner',
        messageGroup: 'operational',
        notificationType: `hub_status_${targetState.toLowerCase()}`,
        title:
          targetState === 'ACTIVE'
            ? `DGOINKS Hub ${partner.businessName} Telah Diaktifkan`
            : `Status DGOINKS Hub: ${targetState}`,
        message:
          targetState === 'ACTIVE'
            ? `Selamat! ${partner.businessName} resmi berstatus ACTIVE. Dashboard operasional DGOINKS Hub kini siap digunakan.`
            : `Status operasional ${partner.businessName} diperbarui menjadi ${targetState}. ${reason || ''}`,
        relatedEntityType: 'hub_profiles',
        relatedRecordId: hubProfile.id,
        priority: 'high',
      });

      return res.json({
        ok: true,
        operationalStatus: targetState,
        message: `DGOINKS Hub ${partner.businessName} berhasil diperbarui ke status "${targetState}".`,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memperbarui status DGOINKS Hub.',
      });
    }
  }

  app.post(
    '/api/enterprise/hubs/:partnerId/activate',
    requireEnterprisePermission('hubs', 'manage'),
    (req, res) => transitionHubOperationalState({ req, res, targetState: 'ACTIVE' })
  );

  app.post(
    '/api/enterprise/hubs/:partnerId/suspend',
    requireEnterprisePermission('hubs', 'manage'),
    (req, res) => transitionHubOperationalState({ req, res, targetState: 'SUSPENDED' })
  );

  app.post(
    '/api/enterprise/hubs/:partnerId/terminate',
    requireEnterprisePermission('hubs', 'manage'),
    (req, res) => transitionHubOperationalState({ req, res, targetState: 'TERMINATED' })
  );

  // ---------------------------------------------------------------------------
  // 3. Hub Service Flags, 19-Menu Permissions, Service Area & Visibility Config
  // ---------------------------------------------------------------------------
  app.patch(
    '/api/enterprise/hubs/:partnerId/config',
    requireEnterprisePermission('hubs', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const partnerId = String(req.params.partnerId ?? '').trim();

      try {
        const forbiddenPaymentFields = [
          'paymentBankName',
          'paymentAccountNumber',
          'paymentAccountHolder',
          'paymentQrisMerchantId',
          'paymentQrisPayload',
          'paymentQrisImageUrl',
          'paymentIsPersonalAccount',
          'paymentMethods',
          'paymentMethodsJson',
        ].filter((k) => req.body?.[k] !== undefined);
        if (forbiddenPaymentFields.length > 0) {
          return res.status(403).json({
            ok: false,
            message:
              'Admin Pusat tidak diizinkan mengubah atau menimpa data rekening bank maupun QRIS milik DGOINKS Hub secara sepihak.',
          });
        }

        const bundle = await loadHubByPartnerId(db, partnerId);
        if (!bundle) {
          return res.status(404).json({ ok: false, message: 'DGOINKS Hub tidak ditemukan.' });
        }
        const { partner, hubProfile, warehouse } = bundle;
        const nowIso = new Date().toISOString();

        const currentPerms = parseHubPermissions(hubProfile.permissionsJson);
        const incomingPerms = req.body?.permissions as Partial<HubMenuPermissions> | undefined;
        let nextPerms = currentPerms;
        if (incomingPerms && typeof incomingPerms === 'object') {
          const updated: Partial<HubMenuPermissions> = { ...currentPerms };
          for (const key of HUB_MENU_KEYS) {
            if (typeof incomingPerms[key] === 'boolean') {
              updated[key] = incomingPerms[key]!;
            }
          }
          nextPerms = buildDefaultHubPermissions(updated);
        }

        const hubUpdates: Record<string, unknown> = {
          permissionsJson: JSON.stringify(nextPerms),
          updatedAt: nowIso,
        };
        if (typeof req.body?.pickupEnabled === 'boolean') hubUpdates.pickupEnabled = req.body.pickupEnabled;
        if (typeof req.body?.deliveryEnabled === 'boolean') {
          hubUpdates.deliveryEnabled = req.body.deliveryEnabled;
        }
        if (typeof req.body?.dropshipEnabled === 'boolean') hubUpdates.dropshipEnabled = req.body.dropshipEnabled;
        if (typeof req.body?.posEnabled === 'boolean') hubUpdates.posEnabled = req.body.posEnabled;
        if (typeof req.body?.resellerStockSaleEnabled === 'boolean') {
          hubUpdates.resellerStockSaleEnabled = req.body.resellerStockSaleEnabled;
        }
        if (typeof req.body?.cashPaymentEnabled === 'boolean') {
          hubUpdates.cashPaymentEnabled = req.body.cashPaymentEnabled;
        }
        if (typeof req.body?.trainingCenterEnabled === 'boolean') {
          hubUpdates.trainingCenterEnabled = req.body.trainingCenterEnabled;
        }
        if (req.body?.deliveryCoverageAreas !== undefined) {
          const areasRaw = req.body.deliveryCoverageAreas;
          const normalizedAreas = Array.isArray(areasRaw)
            ? areasRaw.map((a: unknown) => String(a ?? '').trim()).filter(Boolean)
            : typeof areasRaw === 'string'
              ? areasRaw
                  .split(/[,;\n]+/)
                  .map((s) => s.trim())
                  .filter(Boolean)
              : [];
          hubUpdates.deliveryCoverageAreasJson = JSON.stringify(normalizedAreas);
        }
        if (req.body?.deliveryTariffMode !== undefined) {
          const mode = String(req.body.deliveryTariffMode ?? '').trim().toLowerCase();
          if (!['unconfigured', 'free', 'flat'].includes(mode)) {
            return res.status(400).json({
              ok: false,
              message: 'Mode tarif pengiriman Hub harus unconfigured, free, atau flat.',
            });
          }
          hubUpdates.deliveryTariffMode = mode;
          if (mode === 'free') {
            hubUpdates.deliveryFlatFeeAmount = 0;
          } else if (mode === 'unconfigured') {
            hubUpdates.deliveryFlatFeeAmount = null;
          } else if (mode === 'flat') {
            const fee = Math.round(Number(req.body?.deliveryFlatFeeAmount ?? -1));
            if (!Number.isFinite(fee) || fee < 0) {
              return res.status(400).json({
                ok: false,
                message: 'Tarif pengiriman flat harus diisi angka Rupiah yang valid (>= 0).',
              });
            }
            hubUpdates.deliveryFlatFeeAmount = fee;
          }
        } else if (req.body?.deliveryFlatFeeAmount !== undefined) {
          const rawFee = req.body.deliveryFlatFeeAmount;
          if (rawFee === null || rawFee === '') {
            hubUpdates.deliveryFlatFeeAmount = null;
          } else {
            const fee = Math.round(Number(rawFee));
            if (!Number.isFinite(fee) || fee < 0) {
              return res.status(400).json({
                ok: false,
                message: 'Tarif flat pengiriman Hub harus bernilai >= 0.',
              });
            }
            hubUpdates.deliveryFlatFeeAmount = fee;
          }
        }
        if (req.body?.maxDailyOrders !== undefined) {
          if (req.body.maxDailyOrders === null || req.body.maxDailyOrders === '') {
            hubUpdates.maxDailyOrders = null;
          } else {
            const cap = Math.floor(Number(req.body.maxDailyOrders));
            if (!Number.isFinite(cap) || cap < 1) {
              return res.status(400).json({ ok: false, message: 'Batas order harian Hub minimal 1.' });
            }
            hubUpdates.maxDailyOrders = cap;
          }
        }
        if (req.body?.maxStockCapacityUnits !== undefined) {
          if (req.body.maxStockCapacityUnits === null || req.body.maxStockCapacityUnits === '') {
            hubUpdates.maxStockCapacityUnits = null;
          } else {
            const cap = Math.floor(Number(req.body.maxStockCapacityUnits));
            if (!Number.isFinite(cap) || cap < 1) {
              return res.status(400).json({ ok: false, message: 'Kapasitas maksimum stok Hub minimal 1 unit.' });
            }
            hubUpdates.maxStockCapacityUnits = cap;
          }
        }
        if (typeof req.body?.statusReason === 'string' || typeof req.body?.adminNotes === 'string') {
          const noteVal = String(req.body?.statusReason ?? req.body?.adminNotes ?? '').trim();
          hubUpdates.statusReason = noteVal || null;
        }
        if (typeof req.body?.serviceArea === 'string') {
          hubUpdates.serviceArea = req.body.serviceArea.trim() || null;
        }
        if (typeof req.body?.streetAddress === 'string') {
          hubUpdates.streetAddress = req.body.streetAddress.trim() || null;
        }
        if (typeof req.body?.operationalPhone === 'string') {
          hubUpdates.operationalPhone = req.body.operationalPhone.trim() || null;
        }

        const partnerUpdates: Record<string, unknown> = { updatedAt: nowIso };
        if (typeof req.body?.isPublicListed === 'boolean') {
          partnerUpdates.isPublicListed = req.body.isPublicListed;
        }
        if (typeof req.body?.publicAddress === 'string') {
          partnerUpdates.publicAddress = req.body.publicAddress.trim() || null;
        } else if (typeof req.body?.streetAddress === 'string') {
          partnerUpdates.publicAddress = req.body.streetAddress.trim() || null;
        }
        if (typeof req.body?.operatingHours === 'string') {
          partnerUpdates.operatingHours = req.body.operatingHours.trim() || null;
        }
        if (req.body?.latitude !== undefined) {
          const lat = String(req.body.latitude ?? '').trim();
          if (lat && !Number.isFinite(Number(lat))) {
            return res.status(400).json({ ok: false, message: 'Latitude harus berupa angka valid.' });
          }
          partnerUpdates.latitude = lat || null;
        }
        if (req.body?.longitude !== undefined) {
          const lng = String(req.body.longitude ?? '').trim();
          if (lng && !Number.isFinite(Number(lng))) {
            return res.status(400).json({ ok: false, message: 'Longitude harus berupa angka valid.' });
          }
          partnerUpdates.longitude = lng || null;
        }

        await db.transaction(async (tx) => {
          await tx.update(hubProfiles).set(hubUpdates).where(eq(hubProfiles.id, hubProfile.id));
          await tx.update(partnerProfiles).set(partnerUpdates).where(eq(partnerProfiles.id, partner.id));
          if (typeof req.body?.streetAddress === 'string') {
            await tx
              .update(warehouses)
              .set({ address: req.body.streetAddress.trim() || warehouse.name, updatedAt: nowIso })
              .where(eq(warehouses.id, warehouse.id));
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          'hub_config_and_permissions_updated',
          'hub_profiles',
          hubProfile.id,
          {
            partnerId: partner.id,
            serviceFlags: {
              pickupEnabled: hubUpdates.pickupEnabled ?? hubProfile.pickupEnabled,
              deliveryEnabled: hubUpdates.deliveryEnabled ?? hubProfile.deliveryEnabled,
              deliveryTariffMode: hubUpdates.deliveryTariffMode ?? hubProfile.deliveryTariffMode,
              deliveryFlatFeeAmount:
                hubUpdates.deliveryFlatFeeAmount !== undefined
                  ? hubUpdates.deliveryFlatFeeAmount
                  : hubProfile.deliveryFlatFeeAmount,
              dropshipEnabled: hubUpdates.dropshipEnabled ?? hubProfile.dropshipEnabled,
              posEnabled: hubUpdates.posEnabled ?? hubProfile.posEnabled,
              cashPaymentEnabled: hubUpdates.cashPaymentEnabled ?? hubProfile.cashPaymentEnabled,
              trainingCenterEnabled:
                hubUpdates.trainingCenterEnabled ?? hubProfile.trainingCenterEnabled,
            },
          },
          { actorRole: actor.roleCode, eventType: 'partnership' }
        );

        return res.json({
          ok: true,
          permissions: nextPerms,
          message: `Konfigurasi layanan & hak akses menu ${partner.businessName} tersimpan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi Hub.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 4. Hub Procurement Approval, Dispatch & Discrepancy / Stock Correction Review
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/hub-procurement',
    requireEnterprisePermission('hubs', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [pos, partners] = await Promise.all([
          db.select().from(hubProcurementOrders).orderBy(desc(hubProcurementOrders.createdAt)),
          db
            .select({ id: partnerProfiles.id, businessName: partnerProfiles.businessName, partnerCode: partnerProfiles.partnerCode })
            .from(partnerProfiles),
        ]);
        const pMap = new Map(partners.map((p) => [p.id, p]));
        const items =
          pos.length > 0
            ? await db
                .select()
                .from(hubProcurementItems)
                .where(inArray(hubProcurementItems.procurementOrderId, pos.map((p) => p.id)))
            : [];
        const itemsByPo = new Map<string, typeof items>();
        for (const it of items) {
          const list = itemsByPo.get(it.procurementOrderId) ?? [];
          list.push(it);
          itemsByPo.set(it.procurementOrderId, list);
        }

        return res.json({
          ok: true,
          items: pos.map((po) => ({
            ...po,
            status: normalizeHubProcurementStatus(po.status),
            hubName: pMap.get(po.hubPartnerId)?.businessName ?? po.hubPartnerId,
            hubCode: pMap.get(po.hubPartnerId)?.partnerCode ?? '-',
            items: itemsByPo.get(po.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat antrean pengadaan Hub.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/hub-procurement/:id/review',
    requireEnterprisePermission('hubs', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const poId = String(req.params.id ?? '').trim();
      const action = String(req.body?.action ?? '').trim();
      const courierName = req.body?.courierName ? String(req.body.courierName).trim() : null;
      const trackingNumber = req.body?.trackingNumber ? String(req.body.trackingNumber).trim() : null;
      const notes = req.body?.notes ? String(req.body.notes).trim() : null;
      const revisionNotes = req.body?.revisionNotes ? String(req.body.revisionNotes).trim() : notes;
      const overrideReason = req.body?.approvedOverrideReason
        ? String(req.body.approvedOverrideReason).trim()
        : null;
      const grantCompanyOverride = Boolean(req.body?.companyOverrideApproved);

      const actionTargetMap: Record<string, HubProcurementStatus> = {
        mark_under_review: 'UNDER_REVIEW',
        request_revision: 'REVISION_REQUIRED',
        approve: 'APPROVED',
        request_payment: 'PAYMENT_PENDING',
        verify_payment: 'PAYMENT_VERIFIED',
        start_processing: 'PROCESSING',
        ready_to_ship: 'READY_TO_SHIP',
        dispatch: 'SHIPPED',
        ship: 'SHIPPED',
        complete: 'COMPLETED',
        reject: 'REJECTED',
        cancel: 'CANCELLED',
      };

      const targetStatus = actionTargetMap[action];
      if (!targetStatus) {
        return res.status(400).json({ ok: false, message: 'Aksi review pengadaan Hub tidak valid.' });
      }

      try {
        const [poRows, poItems] = await Promise.all([
          db.select().from(hubProcurementOrders).where(eq(hubProcurementOrders.id, poId)).limit(1),
          db.select().from(hubProcurementItems).where(eq(hubProcurementItems.procurementOrderId, poId)),
        ]);
        if (poRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan pengadaan Hub tidak ditemukan.' });
        }
        const po = poRows[0];
        const currentStatus = normalizeHubProcurementStatus(po.status);
        const nowIso = new Date().toISOString();

        if (action !== 'verify_payment' && !canTransitionHubProcurementStatus(currentStatus, targetStatus)) {
          return res.status(400).json({
            ok: false,
            message: `Transisi PO pengadaan Hub dari "${currentStatus}" ke "${targetStatus}" tidak diizinkan.`,
          });
        }

        if (targetStatus === 'REVISION_REQUIRED' && !revisionNotes) {
          return res.status(400).json({
            ok: false,
            message: 'Catatan revisi wajib diisi saat meminta revisi PO Hub.',
          });
        }

        await db.transaction(async (tx) => {
          if (action === 'mark_under_review') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'UNDER_REVIEW',
                underReviewAt: nowIso,
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'request_revision') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'REVISION_REQUIRED',
                revisionNotes: revisionNotes ?? po.revisionNotes,
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'approve') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'APPROVED',
                approvedByUserId: actor.id,
                approvedAt: nowIso,
                notes: notes ?? po.notes,
                ...(grantCompanyOverride
                  ? {
                      companyOverrideApproved: true,
                      approvedOverrideReason: overrideReason ?? 'Disetujui oleh Admin Perusahaan',
                    }
                  : {}),
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'request_payment') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'PAYMENT_PENDING',
                paymentStatus: po.paymentStatus === 'PAID' ? 'PAID' : 'PENDING',
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'verify_payment') {
            const alreadyPostPayment = [
              'PROCESSING',
              'READY_TO_SHIP',
              'SHIPPED',
              'PARTIALLY_RECEIVED',
              'RECEIVED',
              'COMPLETED',
            ].includes(currentStatus);
            const nextStatus = alreadyPostPayment ? currentStatus : 'PAYMENT_VERIFIED';
            await tx
              .update(hubProcurementOrders)
              .set({
                paymentStatus: 'PAID',
                paidAt: nowIso,
                status: nextStatus,
                approvedByUserId: po.approvedByUserId ?? actor.id,
                approvedAt: po.approvedAt ?? nowIso,
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'start_processing') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'PROCESSING',
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'ready_to_ship') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'READY_TO_SHIP',
                courierName: courierName ?? po.courierName,
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'dispatch' || action === 'ship') {
            if (po.sourceType !== 'hq' && !po.companyOverrideApproved && !grantCompanyOverride) {
              throw new Error(
                'Pengadaan stok Hub harus bersumber dari Gudang Pusat PT AINK JAYA SEJAHTERA kecuali dengan override resmi Perusahaan.'
              );
            }
            if (po.paymentTerms === 'prepaid' && !['PAID', 'TERMS_APPROVED'].includes(po.paymentStatus)) {
              throw new Error('Pembayaran prepaid pengadaan harus diverifikasi PAID sebelum dikirim.');
            }

            const dispatchValidation = validateProcurementDispatchQuantities(
              poItems,
              req.body?.dispatchQuantities as Record<string, number> | undefined
            );
            if (!dispatchValidation.valid) {
              throw new Error(dispatchValidation.message || 'Jumlah kirim pengadaan tidak valid.');
            }
            const dispatchByItemId = new Map(dispatchValidation.lines.map((l) => [l.id, l.dispatchQty]));
            const itemBatches = (req.body?.itemBatches ?? {}) as Record<
              string,
              { batchCode?: string | null; expiryDate?: string | null }
            >;

            const sourceWhId = po.sourceWarehouseId || 'wh-main-central';
            const srcOwner = await getWarehouseOwnerMeta(tx, sourceWhId);
            let shippedTotal = 0;

            for (const item of poItems) {
              const dispatchQty = dispatchByItemId.get(item.id) ?? item.quantityOrdered;
              shippedTotal += dispatchQty;
              const batchMeta = itemBatches[item.id];
              const batchCode = batchMeta?.batchCode ? String(batchMeta.batchCode).trim() : item.batchCode;
              const expiryDate = batchMeta?.expiryDate ? String(batchMeta.expiryDate).trim() : item.expiryDate;

              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: sourceWhId,
                availableDelta: -dispatchQty,
              });

              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: sourceWhId,
                movementType: 'transfer_out',
                quantityDelta: -dispatchQty,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'hub_procurement',
                referenceId: poId,
                stockOwnerType: srcOwner.stockOwnerType,
                stockOwnerPartnerId: srcOwner.stockOwnerPartnerId,
                reason: `Pengiriman stok Pusat untuk PO Hub ${po.poNumber}`,
                actorUserId: actor.id,
              });

              await tx
                .update(hubProcurementItems)
                .set({
                  quantityShipped: dispatchQty,
                  batchCode: batchCode ?? null,
                  expiryDate: expiryDate ?? null,
                })
                .where(eq(hubProcurementItems.id, item.id));
            }

            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'SHIPPED',
                courierName: courierName ?? po.courierName,
                trackingNumber: trackingNumber ?? po.trackingNumber,
                shippedQtyTotal: shippedTotal,
                dispatchedAt: nowIso,
                ...(grantCompanyOverride
                  ? {
                      companyOverrideApproved: true,
                      approvedOverrideReason: overrideReason ?? 'Override disetujui Admin Pusat',
                    }
                  : {}),
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'complete') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'COMPLETED',
                completedAt: nowIso,
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'reject') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'REJECTED',
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'cancel') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'CANCELLED',
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          `hub_procurement_${action}`,
          'hub_procurement_orders',
          poId,
          { poNumber: po.poNumber, targetStatus, courierName, trackingNumber, notes },
          { actorRole: actor.roleCode, eventType: 'operations' }
        );

        const poNotifCopy: Record<
          string,
          { type: string; title: string; message: string; priority: 'normal' | 'high' }
        > = {
          approve: {
            type: 'hub_po_approved',
            title: `PO Pengadaan ${po.poNumber} Disetujui Pusat`,
            message: `PT AINK JAYA SEJAHTERA menyetujui PO ${po.poNumber} senilai Rp ${po.totalAmount.toLocaleString('id-ID')}.`,
            priority: 'high',
          },
          request_payment: {
            type: 'hub_po_payment_requested',
            title: `Tagihan Pengadaan ${po.poNumber} Terbit`,
            message: `Silakan lakukan pembayaran PO ${po.poNumber} senilai Rp ${po.totalAmount.toLocaleString('id-ID')} dan unggah nomor referensinya.`,
            priority: 'high',
          },
          verify_payment: {
            type: 'hub_po_payment_verified',
            title: `Pembayaran Pengadaan ${po.poNumber} Terverifikasi`,
            message: `Pembayaran PO ${po.poNumber} senilai Rp ${po.totalAmount.toLocaleString('id-ID')} telah diverifikasi lunas oleh Pusat.`,
            priority: 'high',
          },
          start_processing: {
            type: 'hub_po_processing',
            title: `PO Pengadaan ${po.poNumber} Sedang Diproses Pusat`,
            message: `Gudang Pusat sedang menyiapkan pesanan pengadaan ${po.poNumber}.`,
            priority: 'normal',
          },
          ready_to_ship: {
            type: 'hub_po_ready_to_ship',
            title: `PO Pengadaan ${po.poNumber} Siap Dikirim`,
            message: `Pesanan stok ${po.poNumber} telah dikemas dan siap diberangkatkan oleh Pusat.`,
            priority: 'normal',
          },
          dispatch: {
            type: 'hub_po_dispatched',
            title: `Barang Pengadaan ${po.poNumber} Dikirim Pusat`,
            message: `Stok untuk PO ${po.poNumber} telah dikirim${courierName ? ` via ${courierName}` : ''}${trackingNumber ? ` (Resi: ${trackingNumber})` : ''}.`,
            priority: 'high',
          },
          ship: {
            type: 'hub_po_dispatched',
            title: `Barang Pengadaan ${po.poNumber} Dikirim Pusat`,
            message: `Stok untuk PO ${po.poNumber} telah dikirim${courierName ? ` via ${courierName}` : ''}${trackingNumber ? ` (Resi: ${trackingNumber})` : ''}.`,
            priority: 'high',
          },
          request_revision: {
            type: 'hub_po_revision_required',
            title: `PO Pengadaan ${po.poNumber} Memerlukan Revisi`,
            message: `Admin Pusat meminta revisi PO ${po.poNumber}: ${revisionNotes}`,
            priority: 'high',
          },
          reject: {
            type: 'hub_po_rejected',
            title: `PO Pengadaan ${po.poNumber} Ditolak`,
            message: `PO pengadaan ${po.poNumber} ditolak${notes ? `: ${notes}` : '.'}`,
            priority: 'high',
          },
          complete: {
            type: 'hub_po_completed',
            title: `PO Pengadaan ${po.poNumber} Selesai`,
            message: `Dokumen pengadaan ${po.poNumber} telah ditandai selesai.`,
            priority: 'normal',
          },
        };
        const notifCfg = poNotifCopy[action];
        if (notifCfg && po.hubUserId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: po.hubUserId,
            category: action === 'request_payment' || action === 'verify_payment' ? 'payment' : 'inventory',
            messageGroup: 'operational',
            notificationType: notifCfg.type,
            title: notifCfg.title,
            message: notifCfg.message,
            relatedEntityType: 'hub_procurement_orders',
            relatedRecordId: poId,
            priority: notifCfg.priority,
            idempotencyKey: `hub_po_review:${poId}:${action}:${nowIso.slice(0, 16)}`,
          }).catch(() => undefined);
        }

        return res.json({
          ok: true,
          status: targetStatus,
          message: `Pengadaan Hub ${po.poNumber} berhasil diperbarui (${targetStatus}).`,
        });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses pengadaan Hub.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/hub-corrections/:id/review',
    requireEnterprisePermission('hubs', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const corrId = String(req.params.id ?? '').trim();
      const decision = String(req.body?.decision ?? '').trim(); // approve | reject
      const reviewNotes = String(req.body?.reviewNotes ?? '').trim() || null;

      if (!['approve', 'reject'].includes(decision)) {
        return res.status(400).json({ ok: false, message: 'Keputusan harus approve atau reject.' });
      }

      try {
        const rows = await db
          .select()
          .from(hubStockCorrections)
          .where(eq(hubStockCorrections.id, corrId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Permintaan koreksi stok tidak ditemukan.' });
        }
        const corr = rows[0];
        if (corr.status !== 'pending_admin') {
          return res.status(400).json({ ok: false, message: `Koreksi sudah berstatus ${corr.status}.` });
        }

        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          if (decision === 'approve') {
            if (corr.targetBucket === 'unsellable') {
              const extRows = await tx
                .select()
                .from(hubStockExtensions)
                .where(
                  and(
                    eq(hubStockExtensions.warehouseId, corr.warehouseId),
                    eq(hubStockExtensions.productId, corr.productId),
                    eq(hubStockExtensions.variantKey, corr.variantKey)
                  )
                )
                .limit(1);
              if (extRows.length > 0) {
                const nextVal = Math.max(0, extRows[0].quantityUnsellable + corr.deltaQty);
                await tx
                  .update(hubStockExtensions)
                  .set({ quantityUnsellable: nextVal, updatedByUserId: actor.id, updatedAt: nowIso })
                  .where(eq(hubStockExtensions.id, extRows[0].id));
              } else {
                await tx.insert(hubStockExtensions).values({
                  id: crypto.randomUUID(),
                  warehouseId: corr.warehouseId,
                  productId: corr.productId,
                  variantId: corr.variantId,
                  variantKey: corr.variantKey,
                  quantityUnsellable: Math.max(0, corr.deltaQty),
                  minStockThreshold: 5,
                  updatedByUserId: actor.id,
                  updatedAt: nowIso,
                });
              }
            } else {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: corr.productId,
                variantId: corr.variantId,
                warehouseId: corr.warehouseId,
                availableDelta: corr.deltaQty,
              });
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: corr.productId,
                variantId: corr.variantId,
                warehouseId: corr.warehouseId,
                movementType: corr.deltaQty >= 0 ? 'adjustment_increase' : 'adjustment_decrease',
                quantityDelta: corr.deltaQty,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'hub_stock_correction',
                referenceId: corr.id,
                stockOwnerType: 'hub',
                stockOwnerPartnerId: corr.hubPartnerId,
                reason: `Koreksi stok disetujui Admin (${corr.correctionNumber}): ${corr.reason}`,
                actorUserId: actor.id,
              });
            }

            if (corr.opnameId) {
              await tx
                .update(hubStockOpnames)
                .set({ status: 'applied' })
                .where(eq(hubStockOpnames.id, corr.opnameId));
            }

            await tx
              .update(hubStockCorrections)
              .set({
                status: 'approved_applied',
                reviewedByUserId: actor.id,
                reviewNotes,
                reviewedAt: nowIso,
              })
              .where(eq(hubStockCorrections.id, corrId));
          } else {
            await tx
              .update(hubStockCorrections)
              .set({
                status: 'rejected',
                reviewedByUserId: actor.id,
                reviewNotes,
                reviewedAt: nowIso,
              })
              .where(eq(hubStockCorrections.id, corrId));
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          `hub_stock_correction_${decision}`,
          'hub_stock_corrections',
          corrId,
          { correctionNumber: corr.correctionNumber, deltaQty: corr.deltaQty, reviewNotes },
          { actorRole: actor.roleCode, eventType: 'operations' }
        );

        const hubPartnerRows = await db
          .select({ userId: partnerProfiles.userId })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, corr.hubPartnerId))
          .limit(1);
        const hubOwnerId = hubPartnerRows[0]?.userId;
        if (hubOwnerId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: hubOwnerId,
            category: 'inventory',
            messageGroup: 'operational',
            notificationType: `hub_correction_${decision}`,
            title:
              decision === 'approve'
                ? `Koreksi Stok ${corr.correctionNumber} Disetujui`
                : `Koreksi Stok ${corr.correctionNumber} Ditolak`,
            message:
              decision === 'approve'
                ? `Admin menyetujui penyesuaian stok ${corr.correctionNumber} (${corr.deltaQty >= 0 ? `+${corr.deltaQty}` : corr.deltaQty} unit).`
                : `Permintaan koreksi stok ${corr.correctionNumber} ditolak Admin${reviewNotes ? `: ${reviewNotes}` : '.'}`,
            relatedEntityType: 'hub_stock_corrections',
            relatedRecordId: corrId,
            priority: 'normal',
            idempotencyKey: `hub_corr_review:${corrId}:${decision}`,
          }).catch(() => undefined);
        }

        return res.json({
          ok: true,
          message: `Koreksi stok ${corr.correctionNumber} berhasil ${decision === 'approve' ? 'disetujui & diterapkan' : 'ditolak'}.`,
        });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal meninjau koreksi stok Hub.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/hub-goods-receipts/:id/resolve-discrepancy',
    requireEnterprisePermission('hubs', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const grnId = String(req.params.id ?? '').trim();
      const resolutionNotes = String(req.body?.resolutionNotes ?? '').trim();

      if (resolutionNotes.length < 5) {
        return res.status(400).json({ ok: false, message: 'Catatan penyelesaian selisih minimal 5 karakter.' });
      }

      await db
        .update(hubGoodsReceipts)
        .set({
          discrepancyStatus: 'resolved',
          resolutionNotes,
        })
        .where(eq(hubGoodsReceipts.id, grnId));

      await writeAuditLog(
        db,
        actor.id,
        'hub_goods_receipt_discrepancy_resolved',
        'hub_goods_receipts',
        grnId,
        { resolutionNotes },
        { actorRole: actor.roleCode, eventType: 'operations' }
      );

      return res.json({ ok: true, message: 'Selisih penerimaan barang ditandai selesai.' });
    }
  );

  app.get(
    '/api/enterprise/hub-corrections',
    requireEnterprisePermission('hubs', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const rows = await db
          .select({
            id: hubStockCorrections.id,
            correctionNumber: hubStockCorrections.correctionNumber,
            hubPartnerId: hubStockCorrections.hubPartnerId,
            hubName: partnerProfiles.businessName,
            hubCode: partnerProfiles.partnerCode,
            productName: products.name,
            deltaQty: hubStockCorrections.deltaQty,
            targetBucket: hubStockCorrections.targetBucket,
            reason: hubStockCorrections.reason,
            status: hubStockCorrections.status,
            reviewNotes: hubStockCorrections.reviewNotes,
            createdAt: hubStockCorrections.createdAt,
          })
          .from(hubStockCorrections)
          .innerJoin(partnerProfiles, eq(hubStockCorrections.hubPartnerId, partnerProfiles.id))
          .innerJoin(products, eq(hubStockCorrections.productId, products.id))
          .orderBy(desc(hubStockCorrections.createdAt))
          .limit(100);
        return res.json({ ok: true, items: rows });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat antrean koreksi stok Hub.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/hub-goods-receipts',
    requireEnterprisePermission('hubs', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const rows = await db
          .select({
            id: hubGoodsReceipts.id,
            receiptNumber: hubGoodsReceipts.receiptNumber,
            hubPartnerId: hubGoodsReceipts.hubPartnerId,
            hubName: partnerProfiles.businessName,
            hubCode: partnerProfiles.partnerCode,
            sourceLabel: hubGoodsReceipts.sourceLabel,
            status: hubGoodsReceipts.status,
            hasDiscrepancy: hubGoodsReceipts.hasDiscrepancy,
            discrepancyStatus: hubGoodsReceipts.discrepancyStatus,
            resolutionNotes: hubGoodsReceipts.resolutionNotes,
            receivedAt: hubGoodsReceipts.receivedAt,
          })
          .from(hubGoodsReceipts)
          .innerJoin(partnerProfiles, eq(hubGoodsReceipts.hubPartnerId, partnerProfiles.id))
          .orderBy(desc(hubGoodsReceipts.createdAt))
          .limit(100);
        return res.json({ ok: true, items: rows });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat penerimaan barang Hub.',
        });
      }
    }
  );
}
