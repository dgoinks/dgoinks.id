import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  auditLogs,
  hubGoodsReceiptItems,
  hubGoodsReceipts,
  hubOperationalCosts,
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
  products,
  productVariants,
  users,
  warehouses,
} from '../db/schema';
import {
  HUB_MENU_KEYS,
  buildDefaultHubPermissions,
  parseHubPermissions,
  type HubMenuPermissions,
} from '../shared/dgoinksHub';
import { requireEnterprisePermission } from './enterpriseAdminRoutes';
import {
  ensureHubWarehouse,
  getWarehouseOwnerMeta,
  upsertBalanceAndSyncLegacyStock,
} from './inventoryHelpers';
import { createAndQueueBusinessNotification } from './notificationEngine';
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
                'hub_procurement_orders',
                'hub_goods_receipts',
                'hub_stock_corrections',
                'hub_pos_transactions',
              ])
            )
            .orderBy(desc(auditLogs.createdAt))
            .limit(40),
        ]);

        const extMap = new Map(extRows.map((e) => [`${e.productId}::${e.variantKey}`, e]));
        const inventory = balRows.map((b) => {
          const ext = extMap.get(`${b.productId}::${b.variantKey}`);
          return {
            ...b,
            quantityUnsellable: ext?.quantityUnsellable ?? 0,
            minStockThreshold: ext?.minStockThreshold ?? b.reorderThreshold,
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

        return res.json({
          ok: true,
          owner: ownerRows[0] ?? null,
          partner,
          hubProfile,
          permissions: parseHubPermissions(hubProfile.permissionsJson),
          warehouse,
          inventory,
          procurements: procRows.map((p) => ({ ...p, items: procItemsByPo.get(p.id) ?? [] })),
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
      const action = String(req.body?.action ?? '').trim(); // approve | verify_payment | dispatch | reject
      const courierName = req.body?.courierName ? String(req.body.courierName).trim() : null;
      const trackingNumber = req.body?.trackingNumber ? String(req.body.trackingNumber).trim() : null;
      const notes = req.body?.notes ? String(req.body.notes).trim() : null;

      if (!['approve', 'verify_payment', 'dispatch', 'reject'].includes(action)) {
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
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          if (action === 'approve') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'approved',
                approvedByUserId: actor.id,
                approvedAt: nowIso,
                notes: notes ?? po.notes,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'verify_payment') {
            await tx
              .update(hubProcurementOrders)
              .set({
                paymentStatus: 'PAID',
                paidAt: nowIso,
                status: po.status === 'submitted' ? 'payment_verified' : po.status,
                approvedByUserId: po.approvedByUserId ?? actor.id,
                approvedAt: po.approvedAt ?? nowIso,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'dispatch') {
            if (!['approved', 'payment_verified'].includes(po.status)) {
              throw new Error('Pengadaan harus disetujui terlebih dahulu sebelum dikirim ke Hub.');
            }
            if (po.paymentTerms === 'prepaid' && !['PAID', 'TERMS_APPROVED'].includes(po.paymentStatus)) {
              throw new Error('Pembayaran prepaid pengadaan harus diverifikasi PAID sebelum dikirim.');
            }

            if (po.sourceWarehouseId) {
              const srcOwner = await getWarehouseOwnerMeta(tx, po.sourceWarehouseId);
              for (const item of poItems) {
                const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                  productId: item.productId,
                  variantId: item.variantId,
                  warehouseId: po.sourceWarehouseId,
                  availableDelta: -item.quantityOrdered,
                });
                await tx.insert(inventoryMovements).values({
                  id: crypto.randomUUID(),
                  productId: item.productId,
                  variantId: item.variantId,
                  warehouseId: po.sourceWarehouseId,
                  movementType: 'transfer_out',
                  quantityDelta: -item.quantityOrdered,
                  quantityBefore: beforeAvailable,
                  quantityAfter: afterAvailable,
                  referenceType: 'hub_procurement',
                  referenceId: poId,
                  stockOwnerType: srcOwner.stockOwnerType,
                  stockOwnerPartnerId: srcOwner.stockOwnerPartnerId,
                  reason: `Pengiriman pengadaan Hub ${po.poNumber}`,
                  actorUserId: actor.id,
                });
              }
            }

            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'dispatched',
                courierName: courierName ?? po.courierName,
                trackingNumber: trackingNumber ?? po.trackingNumber,
                dispatchedAt: nowIso,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poId));
          } else if (action === 'reject') {
            await tx
              .update(hubProcurementOrders)
              .set({
                status: 'rejected',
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
          { poNumber: po.poNumber, courierName, trackingNumber, notes },
          { actorRole: actor.roleCode, eventType: 'operations' }
        );

        return res.json({
          ok: true,
          message: `Pengadaan Hub ${po.poNumber} berhasil diperbarui (${action}).`,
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
