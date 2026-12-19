import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { and, desc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  affiliateClickEvents,
  affiliateLinks,
  affiliatePayoutRequests,
  affiliateProfiles,
  auditLogs,
  commissionPolicies,
  commissionRecords,
  commissionStatusHistory,
  financialAuditLogs,
  orderItems,
  orders,
  partnerApplications,
  partnerPayments,
  partnerProfiles,
  partnerTierMemberships,
  partnerWallets,
  payments,
  products,
  systemSettings,
  userRoles,
  users,
  walletLedger,
} from '../db/schema';
import {
  mapCommissionLifecycleStatus,
  OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
} from '../shared/commissionWallet';
import { computeAffiliateConversionRate } from '../shared/unifiedPartnership';
import {
  requireEnterprisePermission,
} from './enterpriseAdminRoutes';
import {
  requireSameOriginForCookieMutation,
  writeAuditLog,
  type AuthedRequest,
} from './stage2Routes';
import { writeFinancialAuditLog } from './prompt6FinanceRoutes';

const AFFILIATE_SETTING_KEYS = [
  'affiliate.default_commission_rate_bps',
  'affiliate.attribution_window_days',
  'affiliate.attribution_model',
  'affiliate.registration_fee_idr',
  'affiliate.minimum_payout_idr',
] as const;

export function registerAffiliateCenterRoutes(app: Express) {
  const canView = requireEnterprisePermission('affiliate_center', 'view');
  const canUpdate = requireEnterprisePermission('affiliate_center', 'update');
  const canManage = requireEnterprisePermission('affiliate_center', 'manage');

  // 1. Overview KPI summary for Super Admin Affiliate Oversight Center
  app.get('/api/enterprise/affiliate-center/overview', canView, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [
        allProfiles,
        allApps,
        allLinks,
        allClicks,
        allOrders,
        allComms,
        allPayouts,
        allPayApps,
      ] = await Promise.all([
        db.select().from(affiliateProfiles),
        db.select().from(partnerApplications).where(eq(partnerApplications.partnershipTier, 'reseller')),
        db.select().from(affiliateLinks),
        db.select({ id: affiliateClickEvents.id }).from(affiliateClickEvents),
        db.select().from(orders).where(or(isNotNull(orders.affiliateCode), isNotNull(orders.affiliateUserId))),
        db.select().from(commissionRecords),
        db.select().from(affiliatePayoutRequests),
        db.select().from(partnerPayments).where(eq(partnerPayments.partnershipTier, 'reseller')),
      ]);

      const attributedOrders = allOrders.filter(
        (o) => Boolean(o.affiliateUserId) || Boolean(o.affiliateCode)
      );
      const orderIds = attributedOrders.map((o) => o.id);
      const orderPayRows =
        orderIds.length > 0
          ? await db
              .select({ orderId: payments.orderId, paymentStatus: payments.paymentStatus })
              .from(payments)
              .where(inArray(payments.orderId, orderIds))
          : [];
      const orderPayMap = new Map(orderPayRows.map((p) => [p.orderId, p.paymentStatus]));

      const activeAffiliates = allProfiles.filter((p) => p.activationStatus === 'ACTIVE').length;
      const suspendedAffiliates = allProfiles.filter((p) => p.activationStatus === 'SUSPENDED').length;
      const pendingRegCount = allApps.filter((a) =>
        ['SUBMITTED', 'UNDER_REVIEW', 'REVISION_REQUIRED'].includes(a.applicationStatus || '')
      ).length;
      const pendingPaymentCount = allApps.filter(
        (a) => a.applicationStatus === 'APPROVED_PENDING_PAYMENT'
      ).length;
      const pendingVerifyPayCount = allPayApps.filter(
        (p) => (p.paymentStatus || '').toUpperCase() === 'PENDING'
      ).length;
      const pendingActivationCount = allApps.filter(
        (a) => a.applicationStatus === 'PAYMENT_VERIFIED'
      ).length;

      const totalClicks = Math.max(
        allClicks.length,
        allProfiles.reduce((s, p) => s + Number(p.totalClicks || 0), 0)
      );
      const eligibleOrders = attributedOrders.filter(
        (o) =>
          orderPayMap.get(o.id) === 'paid' &&
          !['cancelled', 'refunded'].includes(String(o.orderStatus).toLowerCase())
      );
      const totalEligibleSalesAmount = eligibleOrders.reduce(
        (s, o) => s + Number(o.subtotalAmount || o.totalAmount || 0),
        0
      );

      const affiliateComms = allComms.filter((c) => c.partnerTier === 'reseller');
      const pendingCommissionAmount = affiliateComms
        .filter((c) => c.status === 'pending_review')
        .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
      const approvedCommissionAmount = affiliateComms
        .filter((c) => (c.status === 'approved' || c.status === 'credited') && !c.paidAt)
        .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
      const paidCommissionAmount = affiliateComms
        .filter((c) => c.status === 'paid' || Boolean(c.paidAt))
        .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
      const reversedCommissionAmount = affiliateComms
        .filter((c) => c.status === 'reversed' || c.status === 'cancelled')
        .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);

      const requestedPayoutsCount = allPayouts.filter((p) => p.status === 'requested').length;
      const approvedPayoutsCount = allPayouts.filter((p) => p.status === 'approved').length;
      const paidPayoutsTotal = allPayouts
        .filter((p) => p.status === 'paid')
        .reduce((s, p) => s + Number(p.requestedAmount || 0), 0);

      return res.json({
        ok: true,
        kpis: {
          totalAffiliates: allProfiles.length,
          activeAffiliates,
          suspendedAffiliates,
          pendingRegistrationReview: pendingRegCount,
          pendingMemberPayment: pendingPaymentCount,
          pendingPaymentVerification: pendingVerifyPayCount,
          pendingFinalActivation: pendingActivationCount,
          totalLinks: allLinks.length,
          activeLinks: allLinks.filter((l) => Boolean(l.isActive)).length,
          totalClicks,
          totalAttributedOrders: attributedOrders.length,
          eligiblePaidOrders: eligibleOrders.length,
          conversionRatePct: computeAffiliateConversionRate(totalClicks, attributedOrders.length),
          totalEligibleSalesAmount,
          pendingCommissionAmount,
          approvedCommissionAmount,
          paidCommissionAmount,
          reversedCommissionAmount,
          requestedPayoutsCount,
          approvedPayoutsCount,
          paidPayoutsTotal,
        },
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat ringkasan Pusat Pengawasan Affiliate.',
      });
    }
  });

  // 2. Menu 1: Daftar Affiliate + Detail + Status Control
  app.get('/api/enterprise/affiliate-center/affiliates', canView, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? 'all').trim().toUpperCase();
    try {
      const [profiles, allUsers, allWallets, allLinks, allComms, allPayouts] = await Promise.all([
        db.select().from(affiliateProfiles).orderBy(desc(affiliateProfiles.createdAt)),
        db
          .select({
            id: users.id,
            fullName: users.fullName,
            email: users.email,
            memberId: users.memberId,
            phoneWhatsapp: users.phoneWhatsapp,
            accountStatus: users.accountStatus,
          })
          .from(users),
        db.select().from(partnerWallets),
        db.select().from(affiliateLinks),
        db.select().from(commissionRecords),
        db.select().from(affiliatePayoutRequests),
      ]);

      const userMap = new Map(allUsers.map((u) => [u.id, u]));
      const walletByUser = new Map(allWallets.map((w) => [w.userId, w]));

      const items = profiles
        .map((p) => {
          const u = userMap.get(p.userId);
          const w = walletByUser.get(p.userId);
          const myLinks = allLinks.filter((l) => l.userId === p.userId);
          const myComms = allComms.filter((c) => c.partnerUserId === p.userId);
          const myPayouts = allPayouts.filter((py) => py.userId === p.userId);
          const clicksSum = Math.max(
            Number(p.totalClicks || 0),
            myLinks.reduce((s, l) => s + Number(l.clicksCount || 0), 0)
          );
          const pendingComm = myComms
            .filter((c) => c.status === 'pending_review')
            .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
          const approvedComm = myComms
            .filter((c) => (c.status === 'approved' || c.status === 'credited') && !c.paidAt)
            .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
          const paidOut = myPayouts
            .filter((py) => py.status === 'paid')
            .reduce((s, py) => s + Number(py.requestedAmount || 0), 0);
          return {
            ...p,
            fullName: u?.fullName ?? '-',
            email: u?.email ?? '-',
            memberId: u?.memberId ?? '-',
            phoneWhatsapp: u?.phoneWhatsapp ?? '-',
            accountStatus: u?.accountStatus ?? 'active',
            linksCount: myLinks.length,
            activeLinksCount: myLinks.filter((l) => l.isActive).length,
            totalClicksActual: clicksSum,
            conversionRatePct: computeAffiliateConversionRate(clicksSum, Number(p.totalOrders || 0)),
            pendingCommission: pendingComm,
            approvedCommission: approvedComm,
            walletAvailable: Number(w?.availableBalance ?? 0),
            walletReserved: Number(w?.reservedBalance ?? 0),
            totalPaidOut: paidOut,
          };
        })
        .filter((item) => {
          if (statusFilter !== 'ALL' && item.activationStatus.toUpperCase() !== statusFilter) {
            return false;
          }
          if (!q) return true;
          return (
            item.fullName.toLowerCase().includes(q) ||
            item.email.toLowerCase().includes(q) ||
            item.memberId.toLowerCase().includes(q) ||
            item.affiliateCode.toLowerCase().includes(q)
          );
        });

      return res.json({ ok: true, items });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat daftar Affiliate.',
      });
    }
  });

  app.patch(
    '/api/enterprise/affiliate-center/affiliates/:userId/status',
    requireSameOriginForCookieMutation,
    canUpdate,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const targetUserId = String(req.params.userId ?? '').trim();
      const nextStatus = String(req.body?.activationStatus ?? '').trim().toUpperCase();
      const reason = String(req.body?.reason ?? '').trim() || `Diubah oleh ${actor.fullName}`;

      if (!['ACTIVE', 'SUSPENDED', 'REVOKED'].includes(nextStatus)) {
        return res.status(400).json({
          ok: false,
          message: 'Status harus ACTIVE, SUSPENDED, atau REVOKED.',
        });
      }

      try {
        const nowIso = new Date().toISOString();
        const existingProfiles = await db
          .select()
          .from(affiliateProfiles)
          .where(eq(affiliateProfiles.userId, targetUserId))
          .limit(1);
        if (existingProfiles.length === 0) {
          return res.status(404).json({ ok: false, message: 'Profil Affiliate tidak ditemukan.' });
        }

        await db.transaction(async (tx) => {
          await tx
            .update(affiliateProfiles)
            .set({ activationStatus: nextStatus, updatedAt: nowIso })
            .where(eq(affiliateProfiles.userId, targetUserId));

          await tx
            .update(partnerTierMemberships)
            .set({
              activationStatus: nextStatus,
              statusReason: reason,
              suspendedAt: nextStatus === 'SUSPENDED' ? nowIso : null,
              revokedAt: nextStatus === 'REVOKED' ? nowIso : null,
              updatedAt: nowIso,
            })
            .where(
              and(
                eq(partnerTierMemberships.userId, targetUserId),
                eq(partnerTierMemberships.partnerTier, 'reseller')
              )
            );

          if (nextStatus === 'SUSPENDED' || nextStatus === 'REVOKED') {
            await tx
              .update(affiliateLinks)
              .set({ isActive: false, updatedAt: nowIso })
              .where(eq(affiliateLinks.userId, targetUserId));
          } else if (nextStatus === 'ACTIVE') {
            await tx
              .update(affiliateLinks)
              .set({ isActive: true, updatedAt: nowIso })
              .where(eq(affiliateLinks.userId, targetUserId));

            await tx
              .insert(userRoles)
              .values({
                id: crypto.randomUUID(),
                userId: targetUserId,
                roleId: 'role_reseller',
                assignedByUserId: actor.id,
              })
              .onConflictDoNothing();
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          `set_affiliate_status_${nextStatus.toLowerCase()}`,
          'affiliate_profiles',
          existingProfiles[0].id,
          { targetUserId, nextStatus, reason },
          { actorRole: actor.roleCode, eventType: 'affiliate_status_updated' }
        );

        return res.json({
          ok: true,
          activationStatus: nextStatus,
          message: `Status Affiliate ${existingProfiles[0].affiliateCode} diperbarui menjadi ${nextStatus}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui status Affiliate.',
        });
      }
    }
  );

  // 2b. Verifikasi Rekening Pencairan Affiliate
  app.patch(
    '/api/enterprise/affiliate-center/affiliates/:userId/verify-bank',
    requireSameOriginForCookieMutation,
    canUpdate,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const targetUserId = String(req.params.userId ?? '').trim();
      const nextStatus = String(req.body?.bankVerificationStatus ?? '').trim().toUpperCase();
      const note = String(req.body?.note ?? req.body?.reason ?? '').trim() || null;

      if (!['VERIFIED', 'REJECTED', 'PENDING'].includes(nextStatus)) {
        return res.status(400).json({
          ok: false,
          message: 'Status verifikasi rekening harus VERIFIED, REJECTED, atau PENDING.',
        });
      }

      try {
        const rows = await db
          .select()
          .from(affiliateProfiles)
          .where(eq(affiliateProfiles.userId, targetUserId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Profil Affiliate tidak ditemukan.' });
        }
        const profile = rows[0];
        if (
          nextStatus === 'VERIFIED' &&
          (!profile.bankName?.trim() ||
            !profile.bankAccountNumber?.trim() ||
            !profile.bankAccountHolder?.trim())
        ) {
          return res.status(400).json({
            ok: false,
            message: 'Rekening bank Affiliate belum lengkap sehingga tidak dapat diverifikasi.',
          });
        }
        const nowIso = new Date().toISOString();
        await db
          .update(affiliateProfiles)
          .set({
            bankVerificationStatus: nextStatus,
            bankVerifiedAt: nextStatus === 'VERIFIED' ? nowIso : null,
            bankVerifiedByUserId: nextStatus === 'VERIFIED' ? actor.id : null,
            bankVerificationNote: note,
            updatedAt: nowIso,
          })
          .where(eq(affiliateProfiles.id, profile.id));

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'affiliate_bank_verification_updated',
          action: `bank_${nextStatus.toLowerCase()}`,
          targetTable: 'affiliate_profiles',
          targetId: profile.id,
          details: {
            targetUserId,
            bankName: profile.bankName,
            accountLast4: profile.bankAccountNumber ? profile.bankAccountNumber.slice(-4) : null,
            bankVerificationStatus: nextStatus,
            note,
          },
        });

        return res.json({
          ok: true,
          bankVerificationStatus: nextStatus,
          bankVerifiedAt: nextStatus === 'VERIFIED' ? nowIso : null,
          bankVerificationNote: note,
          message:
            nextStatus === 'VERIFIED'
              ? 'Rekening pencairan Affiliate berhasil diverifikasi.'
              : nextStatus === 'REJECTED'
                ? 'Rekening pencairan Affiliate ditolak. Mitra diminta memperbarui data.'
                : 'Status verifikasi rekening dikembalikan ke Menunggu Verifikasi.',
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui verifikasi rekening.',
        });
      }
    }
  );

  // 3. Menu 5: Link Affiliate
  app.get('/api/enterprise/affiliate-center/links', canView, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    try {
      const [links, prods, allUsers, allProfiles] = await Promise.all([
        db.select().from(affiliateLinks).orderBy(desc(affiliateLinks.createdAt)),
        db.select({ id: products.id, name: products.name, sku: products.sku }).from(products),
        db.select({ id: users.id, fullName: users.fullName, memberId: users.memberId }).from(users),
        db.select({ id: affiliateProfiles.id, affiliateCode: affiliateProfiles.affiliateCode, activationStatus: affiliateProfiles.activationStatus }).from(affiliateProfiles),
      ]);
      const prodMap = new Map(prods.map((p) => [p.id, p]));
      const userMap = new Map(allUsers.map((u) => [u.id, u]));
      const profMap = new Map(allProfiles.map((p) => [p.id, p]));

      const items = links
        .map((lnk) => {
          const u = userMap.get(lnk.userId);
          const pr = lnk.productId ? prodMap.get(lnk.productId) : null;
          const af = profMap.get(lnk.affiliateProfileId);
          return {
            ...lnk,
            affiliateName: u?.fullName ?? '-',
            memberId: u?.memberId ?? '-',
            affiliateCode: af?.affiliateCode ?? '-',
            affiliateStatus: af?.activationStatus ?? '-',
            productName: pr?.name ?? null,
            productSku: pr?.sku ?? null,
            conversionRatePct: computeAffiliateConversionRate(
              Number(lnk.clicksCount || 0),
              Number(lnk.ordersCount || 0)
            ),
          };
        })
        .filter((it) => {
          if (!q) return true;
          return (
            it.linkCode.toLowerCase().includes(q) ||
            it.title.toLowerCase().includes(q) ||
            it.affiliateName.toLowerCase().includes(q) ||
            it.affiliateCode.toLowerCase().includes(q) ||
            (it.productName ?? '').toLowerCase().includes(q)
          );
        });

      return res.json({ ok: true, items });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat daftar Link Affiliate.',
      });
    }
  });

  app.patch(
    '/api/enterprise/affiliate-center/links/:id/toggle',
    requireSameOriginForCookieMutation,
    canUpdate,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const id = String(req.params.id ?? '').trim();
      try {
        const rows = await db.select().from(affiliateLinks).where(eq(affiliateLinks.id, id)).limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Link Affiliate tidak ditemukan.' });
        }
        const nextActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : !rows[0].isActive;
        await db
          .update(affiliateLinks)
          .set({ isActive: nextActive, updatedAt: new Date().toISOString() })
          .where(eq(affiliateLinks.id, id));

        await writeAuditLog(
          db,
          actor.id,
          nextActive ? 'activate_link' : 'deactivate_link',
          'affiliate_links',
          id,
          { linkCode: rows[0].linkCode, isActive: nextActive },
          { actorRole: actor.roleCode, eventType: 'affiliate_link_toggled' }
        );
        return res.json({ ok: true, isActive: nextActive });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengubah status link.',
        });
      }
    }
  );

  // 4. Menu 6: Klik & Tracking
  app.get('/api/enterprise/affiliate-center/clicks', canView, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    try {
      const [clicks, links, profiles, allUsers] = await Promise.all([
        db.select().from(affiliateClickEvents).orderBy(desc(affiliateClickEvents.createdAt)).limit(300),
        db.select({ id: affiliateLinks.id, title: affiliateLinks.title, productId: affiliateLinks.productId }).from(affiliateLinks),
        db.select({ id: affiliateProfiles.id, userId: affiliateProfiles.userId, affiliateCode: affiliateProfiles.affiliateCode }).from(affiliateProfiles),
        db.select({ id: users.id, fullName: users.fullName, memberId: users.memberId }).from(users),
      ]);
      const linkMap = new Map(links.map((l) => [l.id, l]));
      const profMap = new Map(profiles.map((p) => [p.id, p]));
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const items = clicks
        .map((c) => {
          const prof = profMap.get(c.affiliateProfileId);
          const u = prof ? userMap.get(prof.userId) : null;
          const lnk = linkMap.get(c.affiliateLinkId);
          return {
            ...c,
            affiliateCode: prof?.affiliateCode ?? '-',
            affiliateName: u?.fullName ?? '-',
            linkTitle: lnk?.title ?? c.linkCode,
          };
        })
        .filter((it) => {
          if (!q) return true;
          return (
            it.linkCode.toLowerCase().includes(q) ||
            it.affiliateCode.toLowerCase().includes(q) ||
            it.affiliateName.toLowerCase().includes(q) ||
            it.linkTitle.toLowerCase().includes(q)
          );
        });

      return res.json({ ok: true, items });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat riwayat klik affiliate.',
      });
    }
  });

  // 5. Menu 7 & 8: Pesanan Referral & Penjualan Affiliate
  app.get('/api/enterprise/affiliate-center/orders', canView, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const onlyEligibleSales = String(req.query.salesOnly ?? '') === 'true';
    try {
      const [allOrders, allProfiles, allUsers, allComms] = await Promise.all([
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(affiliateProfiles),
        db.select({ id: users.id, fullName: users.fullName, memberId: users.memberId }).from(users),
        db.select().from(commissionRecords),
      ]);

      const attrOrders = allOrders.filter((o) => Boolean(o.affiliateUserId) || Boolean(o.affiliateCode));
      const orderIds = attrOrders.map((o) => o.id);
      const [payRows, itemRows] =
        orderIds.length > 0
          ? await Promise.all([
              db.select().from(payments).where(inArray(payments.orderId, orderIds)),
              db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
            ])
          : [[], []];

      const payMap = new Map(payRows.map((p) => [p.orderId, p]));
      const itemsMap = new Map<string, typeof itemRows>();
      for (const it of itemRows) {
        const l = itemsMap.get(it.orderId) ?? [];
        l.push(it);
        itemsMap.set(it.orderId, l);
      }
      const userMap = new Map(allUsers.map((u) => [u.id, u]));
      const profByUser = new Map(allProfiles.map((p) => [p.userId, p]));
      const commMap = new Map(allComms.map((c) => [c.sourceOrderId, c]));

      const rows = attrOrders
        .map((o) => {
          const pay = payMap.get(o.id);
          const affUser = o.affiliateUserId ? userMap.get(o.affiliateUserId) : null;
          const affProf = o.affiliateUserId ? profByUser.get(o.affiliateUserId) : null;
          const buyer = o.buyerUserId ? userMap.get(o.buyerUserId) : null;
          const comm = commMap.get(o.id);
          const oItems = itemsMap.get(o.id) ?? [];
          const paymentStatus = pay?.paymentStatus ?? 'unpaid';
          const isEligibleSale =
            paymentStatus === 'paid' &&
            !['cancelled', 'refunded'].includes(String(o.orderStatus).toLowerCase());
          return {
            id: o.id,
            orderNumber: o.orderNumber,
            orderStatus: o.orderStatus,
            fulfillmentStatus: o.fulfillmentStatus,
            paymentStatus,
            paidAt: pay?.paidAt ?? null,
            customerType: o.customerType || (o.buyerUserId ? 'member' : 'guest'),
            buyerName: buyer?.fullName ?? (o.customerType === 'guest' ? 'Pelanggan Tamu (Guest)' : '-'),
            affiliateUserId: o.affiliateUserId,
            affiliateCode: o.affiliateCode ?? affProf?.affiliateCode ?? '-',
            affiliateName: affUser?.fullName ?? '-',
            affiliateMemberId: affUser?.memberId ?? '-',
            subtotalAmount: o.subtotalAmount,
            discountAmount: o.discountAmount,
            shippingCostAmount: o.shippingCostAmount,
            totalAmount: o.totalAmount,
            itemsSummary:
              oItems.length === 0
                ? '-'
                : oItems.length === 1
                  ? `${oItems[0].productNameSnapshot} (${oItems[0].quantity})`
                  : `${oItems[0].productNameSnapshot} (+${oItems.length - 1} item)`,
            commissionId: comm?.id ?? null,
            commissionNumber: comm?.commissionNumber ?? null,
            commissionAmount: comm?.commissionAmount ?? 0,
            commissionStatus: comm ? mapCommissionLifecycleStatus(comm.status, { isPaidOut: Boolean(comm.paidAt) }) : null,
            eligibleBaseAmount: comm?.eligibleBaseAmount ?? o.subtotalAmount,
            excludedAmount: comm?.excludedAmount ?? o.shippingCostAmount,
            isEligibleSale,
            createdAt: o.createdAt,
          };
        })
        .filter((r) => {
          if (onlyEligibleSales && !r.isEligibleSale) return false;
          if (!q) return true;
          return (
            r.orderNumber.toLowerCase().includes(q) ||
            r.id.toLowerCase().includes(q) ||
            r.affiliateCode.toLowerCase().includes(q) ||
            r.affiliateName.toLowerCase().includes(q) ||
            r.buyerName.toLowerCase().includes(q)
          );
        });

      return res.json({ ok: true, items: rows });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat pesanan referral.',
      });
    }
  });

  // 6. Menu 9: Komisi Affiliate
  app.get('/api/enterprise/affiliate-center/commissions', canView, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? 'all').trim();
    try {
      const [comms, allUsers, allProfiles, policies] = await Promise.all([
        db
          .select()
          .from(commissionRecords)
          .where(eq(commissionRecords.partnerTier, 'reseller'))
          .orderBy(desc(commissionRecords.createdAt)),
        db.select({ id: users.id, fullName: users.fullName, memberId: users.memberId }).from(users),
        db.select().from(affiliateProfiles),
        db.select().from(commissionPolicies),
      ]);
      const userMap = new Map(allUsers.map((u) => [u.id, u]));
      const profByUser = new Map(allProfiles.map((p) => [p.userId, p]));
      const polMap = new Map(policies.map((p) => [p.id, p]));

      const items = comms
        .map((c) => {
          const u = userMap.get(c.partnerUserId);
          const prof = profByUser.get(c.partnerUserId);
          const pol = polMap.get(c.policyId);
          const canonicalStatus = mapCommissionLifecycleStatus(c.status, { isPaidOut: Boolean(c.paidAt) });
          return {
            ...c,
            canonicalStatus,
            affiliateName: u?.fullName ?? '-',
            memberId: u?.memberId ?? '-',
            affiliateIdentityCode: prof?.affiliateCode ?? c.affiliateCode ?? '-',
            policyName: pol?.name ?? 'Komisi Affiliate Reseller 5%',
          };
        })
        .filter((it) => {
          if (statusFilter !== 'all' && it.canonicalStatus !== statusFilter && it.status !== statusFilter) {
            return false;
          }
          if (!q) return true;
          return (
            it.commissionNumber.toLowerCase().includes(q) ||
            it.sourceOrderNumber.toLowerCase().includes(q) ||
            it.affiliateName.toLowerCase().includes(q) ||
            it.affiliateIdentityCode.toLowerCase().includes(q)
          );
        });

      return res.json({ ok: true, items });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat komisi affiliate.',
      });
    }
  });

  // 7. Menu 10: Dompet & Saldo Affiliate
  app.get('/api/enterprise/affiliate-center/wallets', canView, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [profiles, allWallets, allUsers, allLedgers, allPayouts, allComms] = await Promise.all([
        db.select().from(affiliateProfiles).orderBy(desc(affiliateProfiles.createdAt)),
        db.select().from(partnerWallets),
        db.select({ id: users.id, fullName: users.fullName, memberId: users.memberId, email: users.email }).from(users),
        db.select().from(walletLedger).orderBy(desc(walletLedger.createdAt)).limit(200),
        db.select().from(affiliatePayoutRequests),
        db.select().from(commissionRecords).where(eq(commissionRecords.partnerTier, 'reseller')),
      ]);
      const walletMap = new Map(allWallets.map((w) => [w.userId, w]));
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const items = profiles.map((p) => {
        const u = userMap.get(p.userId);
        const w = walletMap.get(p.userId);
        const myComms = allComms.filter((c) => c.partnerUserId === p.userId);
        const myPayouts = allPayouts.filter((py) => py.userId === p.userId);
        const pendingBalance = myComms
          .filter((c) => c.status === 'pending_review')
          .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
        const reservedBalance = myPayouts
          .filter((py) => py.status === 'requested' || py.status === 'approved')
          .reduce((s, py) => s + Number(py.requestedAmount || 0), 0);
        const paidOutBalance = myPayouts
          .filter((py) => py.status === 'paid')
          .reduce((s, py) => s + Number(py.requestedAmount || 0), 0);
        return {
          affiliateProfileId: p.id,
          userId: p.userId,
          affiliateCode: p.affiliateCode,
          activationStatus: p.activationStatus,
          fullName: u?.fullName ?? '-',
          memberId: u?.memberId ?? '-',
          email: u?.email ?? '-',
          walletId: w?.id ?? null,
          availableBalance: Number(w?.availableBalance ?? 0),
          pendingBalance,
          reservedBalance,
          totalCredited: Number(w?.totalCredited ?? 0),
          totalDebited: Number(w?.totalDebited ?? 0),
          totalPaidOut: paidOutBalance,
          bankName: p.bankName ?? '-',
          bankAccountNumber: p.bankAccountNumber ?? '-',
        };
      });

      return res.json({
        ok: true,
        items,
        recentLedger: allLedgers,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat dompet Affiliate.',
      });
    }
  });

  // 8. Menu 15: Penelusuran Transaksi End-to-End 8 Tahap
  // Affiliate -> Link -> Klik -> Pesanan -> Pembayaran -> Komisi -> Dompet -> Pencairan
  app.get('/api/enterprise/affiliate-center/traceability', canView, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? 'all').trim();
    const dateFrom = String(req.query.dateFrom ?? '').trim();
    const dateTo = String(req.query.dateTo ?? '').trim();

    try {
      const [allOrders, allProfiles, allUsers, allLinks, allComms, allPayouts, allWallets] =
        await Promise.all([
          db.select().from(orders).orderBy(desc(orders.createdAt)).limit(250),
          db.select().from(affiliateProfiles),
          db.select({ id: users.id, fullName: users.fullName, memberId: users.memberId }).from(users),
          db.select().from(affiliateLinks),
          db.select().from(commissionRecords),
          db.select().from(affiliatePayoutRequests),
          db.select().from(partnerWallets),
        ]);

      const attrOrders = allOrders.filter((o) => Boolean(o.affiliateUserId) || Boolean(o.affiliateCode));
      const orderIds = attrOrders.map((o) => o.id);
      const [payRows, clickRows, ledgerRows] =
        orderIds.length > 0
          ? await Promise.all([
              db.select().from(payments).where(inArray(payments.orderId, orderIds)),
              db.select().from(affiliateClickEvents).orderBy(desc(affiliateClickEvents.createdAt)).limit(400),
              db.select().from(walletLedger).orderBy(desc(walletLedger.createdAt)).limit(400),
            ])
          : [[], [], []];

      const payMap = new Map(payRows.map((p) => [p.orderId, p]));
      const profByUser = new Map(allProfiles.map((p) => [p.userId, p]));
      const profByCode = new Map(allProfiles.map((p) => [p.affiliateCode, p]));
      const userMap = new Map(allUsers.map((u) => [u.id, u]));
      const linkByCode = new Map(allLinks.map((l) => [l.linkCode, l]));
      const clickById = new Map(clickRows.map((c) => [c.id, c]));
      const commByOrder = new Map(allComms.map((c) => [c.sourceOrderId, c]));
      const walletByUser = new Map(allWallets.map((w) => [w.userId, w]));
      const payoutById = new Map(allPayouts.map((py) => [py.id, py]));
      const ledgerById = new Map(ledgerRows.map((lg) => [lg.id, lg]));

      const chains = attrOrders
        .map((ord) => {
          const affProfile =
            (ord.affiliateUserId ? profByUser.get(ord.affiliateUserId) : null) ??
            (ord.affiliateCode ? profByCode.get(ord.affiliateCode) : null) ??
            null;
          const affUser = affProfile ? userMap.get(affProfile.userId) : ord.affiliateUserId ? userMap.get(ord.affiliateUserId) : null;
          const lnk = ord.affiliateCode ? linkByCode.get(ord.affiliateCode) : null;
          const clk = ord.affiliateClickId ? clickById.get(ord.affiliateClickId) : null;
          const pay = payMap.get(ord.id) ?? null;
          const comm = commByOrder.get(ord.id) ?? null;
          const wallet = affProfile ? walletByUser.get(affProfile.userId) ?? null : null;
          const ledger = comm?.creditedLedgerId ? ledgerById.get(comm.creditedLedgerId) ?? null : null;
          const payout = comm?.payoutRequestId ? payoutById.get(comm.payoutRequestId) ?? null : null;

          const canonicalCommissionStatus = comm
            ? mapCommissionLifecycleStatus(comm.status, { isPaidOut: Boolean(comm.paidAt) })
            : null;

          return {
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            createdAt: ord.createdAt,
            overallStatus: payout?.status === 'paid'
              ? 'PAID_OUT'
              : canonicalCommissionStatus || pay?.paymentStatus || ord.orderStatus,
            stages: {
              stage1Affiliate: {
                ok: Boolean(affProfile),
                userId: affProfile?.userId ?? ord.affiliateUserId ?? null,
                affiliateCode: affProfile?.affiliateCode ?? ord.affiliateCode ?? '-',
                affiliateName: affUser?.fullName ?? '-',
                memberId: affUser?.memberId ?? '-',
                activationStatus: affProfile?.activationStatus ?? 'UNKNOWN',
              },
              stage2Link: {
                ok: Boolean(lnk || ord.affiliateCode),
                linkId: lnk?.id ?? null,
                linkCode: lnk?.linkCode ?? ord.affiliateCode ?? '-',
                linkType: lnk?.linkType ?? 'referral',
                title: lnk?.title ?? 'Tautan Affiliate',
              },
              stage3Click: {
                ok: Boolean(clk || ord.affiliateClickId),
                clickId: ord.affiliateClickId ?? clk?.id ?? null,
                clickedAt: clk?.createdAt ?? null,
                attributionSource: ord.affiliateAttributionSource ?? 'link_cookie',
              },
              stage4Order: {
                ok: true,
                orderId: ord.id,
                orderNumber: ord.orderNumber,
                customerType: ord.customerType || (ord.buyerUserId ? 'member' : 'guest'),
                orderStatus: ord.orderStatus,
                subtotalAmount: ord.subtotalAmount,
                shippingCostAmount: ord.shippingCostAmount,
                totalAmount: ord.totalAmount,
              },
              stage5Payment: {
                ok: pay?.paymentStatus === 'paid',
                paymentId: pay?.id ?? null,
                paymentMethod: pay?.paymentMethod ?? '-',
                paymentStatus: pay?.paymentStatus ?? 'unpaid',
                amountPaid: pay?.amountPaid ?? 0,
                paidAt: pay?.paidAt ?? null,
              },
              stage6Commission: {
                ok: Boolean(comm),
                commissionId: comm?.id ?? null,
                commissionNumber: comm?.commissionNumber ?? null,
                eligibleBaseAmount: comm?.eligibleBaseAmount ?? 0,
                excludedAmount: comm?.excludedAmount ?? 0,
                rateBps: comm?.rateBpsApplied ?? OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
                commissionAmount: comm?.commissionAmount ?? 0,
                status: canonicalCommissionStatus ?? 'Belum Terbentuk',
              },
              stage7Wallet: {
                ok: Boolean(ledger || (wallet && comm?.creditedLedgerId)),
                walletId: wallet?.id ?? null,
                ledgerEntryId: ledger?.id ?? comm?.creditedLedgerId ?? null,
                entryNumber: ledger?.entryNumber ?? null,
                availableBalanceNow: wallet?.availableBalance ?? 0,
              },
              stage8Payout: {
                ok: payout?.status === 'paid',
                payoutId: payout?.id ?? null,
                payoutNumber: payout?.payoutNumber ?? null,
                status: payout?.status ?? 'BELUM_DICAIRKAN',
                requestedAmount: payout?.requestedAmount ?? 0,
                paymentReference: payout?.paymentReference ?? null,
                processedAt: payout?.processedAt ?? null,
              },
            },
          };
        })
        .filter((row) => {
          if (dateFrom && row.createdAt.slice(0, 10) < dateFrom) return false;
          if (dateTo && row.createdAt.slice(0, 10) > dateTo) return false;
          if (statusFilter !== 'all') {
            const matchStage =
              row.stages.stage4Order.orderStatus.toLowerCase() === statusFilter.toLowerCase() ||
              row.stages.stage5Payment.paymentStatus.toLowerCase() === statusFilter.toLowerCase() ||
              row.stages.stage6Commission.status.toLowerCase() === statusFilter.toLowerCase() ||
              row.stages.stage8Payout.status.toLowerCase() === statusFilter.toLowerCase();
            if (!matchStage) return false;
          }
          if (!q) return true;
          return (
            row.orderNumber.toLowerCase().includes(q) ||
            row.orderId.toLowerCase().includes(q) ||
            row.stages.stage1Affiliate.affiliateName.toLowerCase().includes(q) ||
            row.stages.stage1Affiliate.affiliateCode.toLowerCase().includes(q) ||
            row.stages.stage1Affiliate.memberId.toLowerCase().includes(q) ||
            row.stages.stage2Link.linkCode.toLowerCase().includes(q) ||
            (row.stages.stage6Commission.commissionNumber ?? '').toLowerCase().includes(q)
          );
        });

      return res.json({ ok: true, items: chains });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menjalankan penelusuran 8 tahap.',
      });
    }
  });

  // 9. Menu 14: Audit & Anti-Fraud
  app.get('/api/enterprise/affiliate-center/fraud-audit', canView, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [allOrders, allComms, allProfiles, allClicks] = await Promise.all([
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(commissionRecords),
        db.select().from(affiliateProfiles),
        db.select().from(affiliateClickEvents).orderBy(desc(affiliateClickEvents.createdAt)).limit(500),
      ]);

      const selfReferralAttempts = allOrders.filter(
        (o) => Boolean(o.buyerUserId) && Boolean(o.affiliateUserId) && o.buyerUserId === o.affiliateUserId
      );
      const reversedOrCancelledComms = allComms.filter(
        (c) => c.partnerTier === 'reseller' && ['reversed', 'cancelled'].includes(c.status)
      );
      const inactiveProfMap = new Map(
        allProfiles.filter((p) => p.activationStatus !== 'ACTIVE').map((p) => [p.userId, p])
      );
      const commsForInactive = allComms.filter(
        (c) => c.partnerTier === 'reseller' && inactiveProfMap.has(c.partnerUserId) && c.status !== 'reversed' && c.status !== 'cancelled'
      );

      // Detect duplicate commission rows per sourceOrderId
      const commCountByOrder = new Map<string, number>();
      for (const c of allComms) {
        if (c.status === 'reversed' || c.status === 'cancelled') continue;
        commCountByOrder.set(c.sourceOrderId, (commCountByOrder.get(c.sourceOrderId) ?? 0) + 1);
      }
      const duplicateOrderCommissions = Array.from(commCountByOrder.entries())
        .filter(([, count]) => count > 1)
        .map(([orderId, count]) => ({ orderId, count }));

      // Click spike anomaly (single ipHash > 15 clicks on same linkCode)
      const ipLinkCounts = new Map<string, number>();
      for (const clk of allClicks) {
        if (!clk.ipHash) continue;
        const key = `${clk.linkCode}::${clk.ipHash}`;
        ipLinkCounts.set(key, (ipLinkCounts.get(key) ?? 0) + 1);
      }
      const clickAnomalies = Array.from(ipLinkCounts.entries())
        .filter(([, cnt]) => cnt > 15)
        .map(([key, count]) => {
          const [linkCode, ipHash] = key.split('::');
          return { linkCode, ipHash, count };
        });

      return res.json({
        ok: true,
        summary: {
          selfReferralBlockedCount: selfReferralAttempts.length,
          reversedOrCancelledCount: reversedOrCancelledComms.length,
          inactiveAffiliateActiveCommCount: commsForInactive.length,
          duplicateCommissionOrdersCount: duplicateOrderCommissions.length,
          clickSpikeAnomaliesCount: clickAnomalies.length,
        },
        details: {
          selfReferralAttempts: selfReferralAttempts.slice(0, 30),
          reversedOrCancelledComms: reversedOrCancelledComms.slice(0, 30),
          duplicateOrderCommissions,
          clickAnomalies,
        },
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menjalankan audit anti-fraud.',
      });
    }
  });

  // 10. Menu 16: Audit Kesehatan Database Affiliate
  app.get('/api/enterprise/affiliate-center/db-health', canView, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [
        allComms,
        allWallets,
        allPayouts,
        allOrders,
        allProfiles,
        allApps,
        allPayApps,
        allMemberships,
      ] = await Promise.all([
        db.select().from(commissionRecords),
        db.select().from(partnerWallets),
        db.select().from(affiliatePayoutRequests),
        db.select().from(orders),
        db.select().from(affiliateProfiles),
        db.select().from(partnerApplications).where(eq(partnerApplications.partnershipTier, 'reseller')),
        db.select().from(partnerPayments).where(eq(partnerPayments.partnershipTier, 'reseller')),
        db.select().from(partnerTierMemberships).where(eq(partnerTierMemberships.partnerTier, 'reseller')),
      ]);

      const orderIdsSet = new Set(allOrders.map((o) => o.id));
      const commCountByOrder = new Map<string, number>();
      for (const c of allComms) {
        if (c.status === 'reversed' || c.status === 'cancelled') continue;
        commCountByOrder.set(c.sourceOrderId, (commCountByOrder.get(c.sourceOrderId) ?? 0) + 1);
      }
      const duplicateOrderComms = Array.from(commCountByOrder.values()).filter((n) => n > 1).length;
      const orphanComms = allComms.filter((c) => !orderIdsSet.has(c.sourceOrderId)).length;
      const negativeWallets = allWallets.filter(
        (w) => Number(w.availableBalance) < 0 || Number(w.reservedBalance) < 0
      ).length;
      const selfRefPaidComms = allComms.filter((c) => {
        const ord = allOrders.find((o) => o.id === c.sourceOrderId);
        return ord && ord.buyerUserId && ord.buyerUserId === c.partnerUserId && c.status !== 'reversed' && c.status !== 'cancelled';
      }).length;
      const regFeeComms = allComms.filter(
        (c) => String(c.sourceOrderNumber || '').startsWith('PART-') || String(c.idempotencyKey || '').includes('registration')
      ).length;

      // Check Gate integrity: ACTIVE affiliate without PAID Rp50.000 payment (unless grandfathered/approved)
      const paidByApp = new Map(allPayApps.map((p) => [p.applicationId, p]));
      const activeWithoutPaymentCount = allApps.filter((a) => {
        const mem = allMemberships.find((m) => m.applicationId === a.id);
        const pay = paidByApp.get(a.id);
        return (
          mem?.activationStatus === 'ACTIVE' &&
          a.applicationStatus !== 'ACTIVE' &&
          pay?.paymentStatus !== 'PAID'
        );
      }).length;

      const checks = [
        {
          id: 'chk-no-dup-comm',
          label: 'Zero Komisi Ganda per Pesanan',
          passed: duplicateOrderComms === 0,
          value: duplicateOrderComms,
          detail: `${duplicateOrderComms} pesanan terdeteksi memiliki >1 komisi aktif.`,
        },
        {
          id: 'chk-no-orphan-comm',
          label: 'Integritas Foreign Key Komisi → Pesanan',
          passed: orphanComms === 0,
          value: orphanComms,
          detail: `${orphanComms} catatan komisi tanpa pesanan induk.`,
        },
        {
          id: 'chk-no-neg-wallet',
          label: 'Zero Saldo Dompet Affiliate Negatif',
          passed: negativeWallets === 0,
          value: negativeWallets,
          detail: `${negativeWallets} dompet memiliki saldo tersedia/cadangan < 0.`,
        },
        {
          id: 'chk-no-self-ref-comm',
          label: 'Zero Komisi Self-Referral Lolos',
          passed: selfRefPaidComms === 0,
          value: selfRefPaidComms,
          detail: `${selfRefPaidComms} komisi aktif dari transaksi milik diri sendiri.`,
        },
        {
          id: 'chk-no-reg-fee-comm',
          label: 'Zero Komisi dari Biaya Pendaftaran Rp50.000',
          passed: regFeeComms === 0,
          value: regFeeComms,
          detail: `${regFeeComms} komisi berasal dari biaya pendaftaran mitra.`,
        },
        {
          id: 'chk-gate-integrity',
          label: 'Kepatuhan Gerbang Pembayaran Rp50.000 sebelum Aktivasi',
          passed: activeWithoutPaymentCount === 0,
          value: activeWithoutPaymentCount,
          detail: `${activeWithoutPaymentCount} pengajuan aktif tanpa status lunas PAID.`,
        },
      ];

      return res.json({
        ok: true,
        healthy: checks.every((c) => c.passed),
        counts: {
          affiliateProfiles: allProfiles.length,
          partnerApplications: allApps.length,
          commissionRecords: allComms.length,
          partnerWallets: allWallets.length,
          payoutRequests: allPayouts.length,
        },
        checks,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menjalankan pemeriksaan kesehatan database.',
      });
    }
  });

  // 11. Menu 17: Log Aktivitas Affiliate
  app.get('/api/enterprise/affiliate-center/activity-logs', canView, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [audRows, finRows, commHist] = await Promise.all([
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(150),
        db.select().from(financialAuditLogs).orderBy(desc(financialAuditLogs.createdAt)).limit(150),
        db.select().from(commissionStatusHistory).orderBy(desc(commissionStatusHistory.createdAt)).limit(100),
      ]);

      const affiliateAudit = audRows
        .filter((a) => /affiliate|reseller|partner|commission|payout/i.test(`${a.eventType || ''} ${a.targetTable} ${a.action}`))
        .slice(0, 60);

      return res.json({
        ok: true,
        auditLogs: affiliateAudit,
        financialAuditLogs: finRows.slice(0, 60),
        commissionStatusHistory: commHist.slice(0, 60),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat log aktivitas affiliate.',
      });
    }
  });

  // 12. Menu 13 & 18: Aturan Komisi & Kebijakan Atribusi Affiliate
  app.get('/api/enterprise/affiliate-center/settings', canView, async (_req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    try {
      const [settingRows, policyRows, productRows] = await Promise.all([
        db
          .select()
          .from(systemSettings)
          .where(inArray(systemSettings.settingKey, [...AFFILIATE_SETTING_KEYS])),
        db.select().from(commissionPolicies).where(eq(commissionPolicies.applicablePartnerTier, 'reseller')),
        db
          .select({
            id: products.id,
            name: products.name,
            sku: products.sku,
            priceAmount: products.priceAmount,
            affiliateEligible: products.affiliateEligible,
            commissionRateBps: products.commissionRateBps,
            commissionEligibilityStatus: products.commissionEligibilityStatus,
            status: products.status,
          })
          .from(products)
          .where(eq(products.status, 'active')),
      ]);

      const map: Record<string, unknown> = {
        defaultCommissionRateBps: OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS,
        attributionWindowDays: 30,
        attributionModel: 'last_click',
        registrationFeeIdr: 50000,
        minimumPayoutIdr: null,
        minimumPayoutConfigured: false,
      };

      for (const s of settingRows) {
        let parsed: unknown = s.valueJson;
        try {
          parsed = JSON.parse(s.valueJson);
        } catch {
          parsed = s.valueJson;
        }
        if (s.settingKey === 'affiliate.default_commission_rate_bps') map.defaultCommissionRateBps = Number(parsed) || 500;
        if (s.settingKey === 'affiliate.attribution_window_days') map.attributionWindowDays = Number(parsed) || 30;
        if (s.settingKey === 'affiliate.attribution_model') map.attributionModel = String(parsed || 'last_click');
        if (s.settingKey === 'affiliate.registration_fee_idr') map.registrationFeeIdr = Number(parsed) || 50000;
        if (s.settingKey === 'affiliate.minimum_payout_idr') {
          const minNum = Number(parsed);
          if (Number.isInteger(minNum) && minNum > 0) {
            map.minimumPayoutIdr = minNum;
            map.minimumPayoutConfigured = true;
          } else {
            map.minimumPayoutIdr = null;
            map.minimumPayoutConfigured = false;
          }
        }
      }

      return res.json({
        ok: true,
        settings: map,
        policies: policyRows,
        products: productRows,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat pengaturan affiliate.',
      });
    }
  });

  app.put(
    '/api/enterprise/affiliate-center/settings',
    requireSameOriginForCookieMutation,
    canManage,
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const rateBps = Number(req.body?.defaultCommissionRateBps ?? 500);
      const windowDays = Number(req.body?.attributionWindowDays ?? 30);
      const attributionModel =
        req.body?.attributionModel === 'first_click' ? 'first_click' : 'last_click';
      const hasMinPayoutProp = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'minimumPayoutIdr');
      let minimumPayoutValue: number | null = null;
      if (hasMinPayoutProp && req.body?.minimumPayoutIdr !== null && req.body?.minimumPayoutIdr !== '') {
        const parsedMin = Number(req.body.minimumPayoutIdr);
        if (!Number.isInteger(parsedMin) || parsedMin < 0 || parsedMin > 100000000) {
          return res.status(400).json({
            ok: false,
            message: 'Batas minimum pencairan harus berupa bilangan bulat 0 - 100.000.000 IDR (atau kosongkan jika belum ditetapkan).',
          });
        }
        minimumPayoutValue = parsedMin > 0 ? parsedMin : null;
      }

      if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 5000) {
        return res.status(400).json({
          ok: false,
          message: 'Tarif komisi harus 0 - 5000 bps (0% - 50%). Standar resmi adalah 500 bps (5%).',
        });
      }
      if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 180) {
        return res.status(400).json({ ok: false, message: 'Masa berlaku atribusi harus 1 - 180 hari.' });
      }

      try {
        const nowIso = new Date().toISOString();
        const updates: Array<{ key: string; value: unknown }> = [
          { key: 'affiliate.default_commission_rate_bps', value: rateBps },
          { key: 'affiliate.attribution_window_days', value: windowDays },
          { key: 'affiliate.attribution_model', value: attributionModel },
        ];
        if (hasMinPayoutProp) {
          updates.push({ key: 'affiliate.minimum_payout_idr', value: minimumPayoutValue });
        }

        for (const item of updates) {
          const existing = await db
            .select()
            .from(systemSettings)
            .where(eq(systemSettings.settingKey, item.key))
            .limit(1);
          if (existing.length > 0) {
            await db
              .update(systemSettings)
              .set({
                valueJson: JSON.stringify(item.value),
                updatedByUserId: actor.id,
                updatedAt: nowIso,
              })
              .where(eq(systemSettings.settingKey, item.key));
          } else {
            await db.insert(systemSettings).values({
              id: crypto.randomUUID(),
              settingGroup: 'affiliate',
              settingKey: item.key,
              valueJson: JSON.stringify(item.value),
              isSensitive: false,
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            });
          }
        }

        await writeFinancialAuditLog(db, {
          actorUserId: actor.id,
          actorRole: actor.roleCode,
          eventType: 'affiliate_policy_updated',
          action: 'update_affiliate_commission_settings',
          targetTable: 'system_settings',
          targetId: 'affiliate.default_commission_rate_bps',
          details: { rateBps, windowDays, attributionModel, ...(hasMinPayoutProp ? { minimumPayoutIdr: minimumPayoutValue } : {}) },
        });

        return res.json({
          ok: true,
          message: 'Pengaturan komisi, atribusi, & minimum pencairan Affiliate berhasil disimpan.',
          settings: {
            defaultCommissionRateBps: rateBps,
            attributionWindowDays: windowDays,
            attributionModel,
            ...(hasMinPayoutProp
              ? {
                  minimumPayoutIdr: minimumPayoutValue,
                  minimumPayoutConfigured: Boolean(minimumPayoutValue && minimumPayoutValue > 0),
                }
              : {}),
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan affiliate.',
        });
      }
    }
  );
}
