import crypto from 'node:crypto';
import type { Express, NextFunction, Response } from 'express';
import { and, asc, desc, eq, gte, inArray, like, lt, or, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  affiliateLinks,
  affiliateProfiles,
  commissionRecords,
  financialAuditLogs,
  fulfillments,
  hubGoodsReceiptItems,
  hubGoodsReceipts,
  hubOperationalCosts,
  hubPaymentProfileHistory,
  hubPickupRecords,
  hubPosItems,
  hubPosTransactions,
  hubProcurementItems,
  hubProcurementOrders,
  hubProfiles,
  hubStockCorrections,
  hubStockExtensions,
  hubStockOpnames,
  hubTrainingEvents,
  hubTrainingRegistrations,
  inventoryBalances,
  inventoryMovements,
  notifications,
  orderItems,
  orders,
  orderStatusHistory,
  partnerApplications,
  partnerApprovalHistory,
  partnerProfiles,
  payments,
  posReceipts,
  posSessions,
  pricingPromotions,
  pricingPromotionUsages,
  productCategories,
  productPrices,
  products,
  productVariants,
  resellerPackageOrders,
  resellerPricingRules,
  resellerStockOrderItems,
  resellerStockOrders,
  returnItems,
  returns,
  stockReservations,
  stockTransfers,
  suppliers,
  systemSettings,
  users,
  warehouses,
} from '../db/schema';
import { generateOrderNumber, isStockReservedStatus, type OrderStatus } from '../shared/commerce';
import {
  buildDefaultHubPermissions,
  buildHubPickupQrPayload,
  canDispatchDropshipOrder,
  canHubOperate,
  canHubSaveSetup,
  canTransitionHubDropshipStatus,
  canTransitionHubPickupStatus,
  computeGoodsReceiptLine,
  computeHubOperationalReport,
  computeStockOpnameVariance,
  formatHubPickupCode,
  isHubMenuAllowed,
  mapHubDropshipStatusToOrderStatus,
  mapOrderStatusToHubDropshipStatus,
  normalizeHubProcurementStatus,
  parseHubPermissions,
  redactResellerPrivateFinancials,
  resolveHubOperationalLifecycle,
  validateHubApplicationInput,
  validateHubOperationalSetup,
  validateHubPosCheckoutInput,
  validateHubUnitPriceAgainstCompanyBounds,
  type HubDropshipStatus,
  type HubMenuKey,
  type HubMenuPermissions,
  type HubOperationalStatus,
  type HubPosBuyerType,
  type HubPosFulfillmentKind,
} from '../shared/dgoinksHub';
import {
  buildHubAnalyticsBuckets,
  buildHubRecentActivities,
  canVerifyOrRejectHubOrderPayment,
  computeHubInventoryValuation,
  resolveAuthorizedPosPromoDiscount,
  type HubPosPromoRule,
} from '../shared/hubMobileDashboard';
import { generateOperationalCode } from '../shared/operations';
import { emitAdminNotification } from './enterpriseNotifications';
import {
  checkAndNotifyHubLowStock,
  ensureHubWarehouse,
  ensureResellerWarehouse,
  getWarehouseOwnerMeta,
  releaseOrderStockReservationsTx,
  commitOrderStockReservationsTx,
  upsertBalanceAndSyncLegacyStock,
} from './inventoryHelpers';
import { createAndQueueBusinessNotification } from './notificationEngine';
import {
  autoApproveCommissionOnOrderDelivered,
  cancelOrReverseOrderCommissions,
  evaluateAndRecordOrderCommissions,
} from './prompt6FinanceRoutes';
import {
  type AuthedRequest,
  requireAuth,
  resolveSessionUser,
  writeAuditLog,
} from './stage2Routes';
import {
  computeOrderLineMargin,
  detectCriticalPaymentProfileChange,
  evaluateWebhookSignature,
  normalizeHubPaymentVerificationStatus,
  validateCustomerPaymentRouting,
  validateHubPaymentProfileInput,
} from '../shared/hubHybridPayment';
import { validateAffiliateAttribution } from '../shared/unifiedPartnership';
import {
  buildHubPaymentProfileView,
  extractHubPaymentSnapshot,
  recordHubPaymentProfileHistoryTx,
  releaseExpiredUnpaidOrderReservations,
  resolveHubWholesaleUnitCostMap,
} from './hubHybridPaymentHelpers';
import { evaluatePromotionForOrderLines } from '../shared/centralPricing';
import { loadActivePricingContext, resolveProductTierWithContext } from './centralPricingHelpers';
import { isSelfReferralByIdentity } from './affiliateAttributionHelpers';
import {
  calculatePosTotals,
  mapRawOrderStatusToCanonical,
  mapRawPaymentStatusToCanonical,
  resolvePosInitialStates,
} from '../shared/posKasir';
import {
  refreshPosReceiptByOrderOrTx,
  syncHubPosSettlementOnOrderPaidTx,
} from './posKasirHelpers';

export interface HubRequestContext {
  userId: string;
  memberId: string;
  fullName: string;
  email: string;
  hubPartnerId: string;
  hubCode: string;
  hubName: string;
  hubWarehouseId: string;
  hubWarehouseName: string;
  hubProfile: typeof hubProfiles.$inferSelect;
  partnerProfile: NonNullable<AuthedRequest['authUser']>['partnerProfile'];
  permissions: HubMenuPermissions;
}

export type HubAuthedRequest = AuthedRequest & { hubCtx?: HubRequestContext };

async function ensureHubProfileRecord(
  db: NonNullable<ReturnType<typeof getDb>>,
  partner: NonNullable<NonNullable<AuthedRequest['authUser']>['partnerProfile']>,
  userId: string
): Promise<typeof hubProfiles.$inferSelect> {
  const existing = await db
    .select()
    .from(hubProfiles)
    .where(eq(hubProfiles.partnerProfileId, partner.id))
    .limit(1);
  if (existing.length > 0) return existing[0];

  const defaultStatus: HubOperationalStatus =
    partner.verificationStatus === 'suspended'
      ? 'SUSPENDED'
      : partner.verificationStatus === 'terminated'
        ? 'TERMINATED'
        : 'APPROVED';

  const id = crypto.randomUUID();
  await db
    .insert(hubProfiles)
    .values({
      id,
      partnerProfileId: partner.id,
      userId,
      operationalStatus: defaultStatus,
      streetAddress: partner.publicAddress ?? null,
      operationalPhone: partner.publicContact ?? partner.phoneWhatsapp,
      permissionsJson: JSON.stringify(buildDefaultHubPermissions()),
    })
    .onConflictDoNothing();

  const created = await db
    .select()
    .from(hubProfiles)
    .where(eq(hubProfiles.partnerProfileId, partner.id))
    .limit(1);
  return created[0];
}

export function requireApprovedActiveHub(menuKey?: HubMenuKey | HubMenuKey[]) {
  return async (req: HubAuthedRequest, res: Response, next: NextFunction) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    try {
      const user = await resolveSessionUser(req);
      if (!user) {
        return res.status(401).json({
          ok: false,
          message: 'Autentikasi diperlukan. Silakan login terlebih dahulu.',
        });
      }

      const pp = user.partnerProfile;
      if (!pp || pp.partnerTier !== 'dgoinks_hub') {
        return res.status(403).json({
          ok: false,
          message: 'Akses khusus untuk mitra DGOINKS Hub resmi PT AINK JAYA SEJAHTERA.',
        });
      }

      if (pp.verificationStatus !== 'approved') {
        return res.status(403).json({
          ok: false,
          code: 'HUB_NOT_APPROVED',
          message:
            pp.verificationStatus === 'suspended'
              ? 'DGOINKS Hub ini sedang dinonaktifkan sementara oleh administrator.'
              : pp.verificationStatus === 'terminated'
                ? 'Kemitraan DGOINKS Hub ini telah dihentikan.'
                : 'Pengajuan DGOINKS Hub belum disetujui administrator.',
        });
      }

      const hp = await ensureHubProfileRecord(db, pp, user.id);
      if (!canHubOperate(hp.operationalStatus, pp.verificationStatus)) {
        return res.status(403).json({
          ok: false,
          code: 'HUB_NOT_ACTIVE',
          operationalStatus: hp.operationalStatus,
          message:
            hp.operationalStatus === 'APPROVED'
              ? 'Pengajuan DGOINKS Hub telah disetujui, namun operasional Hub belum diaktifkan oleh Admin. Lengkapi konfigurasi operasional dan tunggu aktivasi Admin.'
              : `Status operasional Hub saat ini "${hp.operationalStatus}". Akses operasional dinonaktifkan.`,
        });
      }

      const permissions = parseHubPermissions(hp.permissionsJson);
      if (menuKey) {
        const keys = Array.isArray(menuKey) ? menuKey : [menuKey];
        const anyAllowed = keys.some((k) => isHubMenuAllowed(permissions, k));
        if (!anyAllowed) {
          return res.status(403).json({
            ok: false,
            code: 'HUB_MENU_DISABLED',
            message: `Menu "${keys.join('" / "')}" tidak diaktifkan oleh Administrator untuk DGOINKS Hub ini.`,
          });
        }
      }

      const wh = await ensureHubWarehouse(db, {
        id: pp.id,
        partnerCode: pp.partnerCode,
        businessName: pp.businessName,
        contactPerson: pp.contactPerson,
        phoneWhatsapp: pp.phoneWhatsapp,
        cityProvince: pp.cityProvince,
        publicAddress: hp.streetAddress || pp.publicAddress,
      });

      req.authUser = user;
      req.hubCtx = {
        userId: user.id,
        memberId: user.memberId,
        fullName: user.fullName,
        email: user.email,
        hubPartnerId: pp.id,
        hubCode: pp.partnerCode,
        hubName: pp.businessName,
        hubWarehouseId: wh.id,
        hubWarehouseName: wh.name,
        hubProfile: hp,
        partnerProfile: pp,
        permissions,
      };
      return next();
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memverifikasi akses DGOINKS Hub.',
      });
    }
  };
}

export function registerDgoinksHubRoutes(app: Express) {
  // ===========================================================================
  // 1. Hub Registration, Lifecycle Status & Pre-Activation Operational Setup
  // ===========================================================================
  app.get('/api/hub/me/status', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    try {
      const appRows = await db
        .select()
        .from(partnerApplications)
        .where(
          and(
            eq(partnerApplications.userId, user.id),
            eq(partnerApplications.partnershipTier, 'dgoinks_hub')
          )
        )
        .orderBy(desc(partnerApplications.createdAt))
        .limit(1);

      const latestApp = appRows[0] ?? null;
      const history = latestApp
        ? await db
            .select()
            .from(partnerApprovalHistory)
            .where(eq(partnerApprovalHistory.applicationId, latestApp.id))
            .orderBy(asc(partnerApprovalHistory.createdAt))
        : [];

      const isHubPartner = user.partnerProfile?.partnerTier === 'dgoinks_hub';
      const hp =
        isHubPartner && user.partnerProfile
          ? await ensureHubProfileRecord(db, user.partnerProfile, user.id)
          : null;

      const whRows =
        isHubPartner && user.partnerProfile
          ? await db
              .select({ id: warehouses.id, code: warehouses.code, name: warehouses.name })
              .from(warehouses)
              .where(
                and(
                  eq(warehouses.partnerProfileId, user.partnerProfile.id),
                  eq(warehouses.warehouseType, 'dgoinks_hub')
                )
              )
              .limit(1)
          : [];

      const operationalStatus = resolveHubOperationalLifecycle({
        partnerTier: user.partnerProfile?.partnerTier,
        verificationStatus: user.partnerProfile?.verificationStatus,
        hubOperationalStatus: hp?.operationalStatus,
        applicationStatus: latestApp?.reviewStatus,
      });

      const permissions = parseHubPermissions(hp?.permissionsJson);

      let initialPackage: Record<string, unknown> | null = null;
      if (latestApp?.packageOrderId) {
        const pkgOrdRows = await db
          .select()
          .from(resellerPackageOrders)
          .where(eq(resellerPackageOrders.id, latestApp.packageOrderId))
          .limit(1);
        const ord = pkgOrdRows[0];
        if (ord) {
          let parsedItems: unknown[] = [];
          try {
            parsedItems = JSON.parse(ord.itemsSnapshotJson || '[]');
          } catch {
            parsedItems = [];
          }
          initialPackage = {
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            packageCode: ord.packageCodeSnapshot,
            packageName: ord.packageNameSnapshot,
            packagePriceAmount: ord.totalAmountSnapshot,
            productValueAmount: ord.productValueSnapshot,
            paymentStatus: ord.paymentStatus,
            fulfillmentStatus: ord.fulfillmentStatus,
            courierName: ord.courierName,
            trackingNumber: ord.trackingNumber,
            deliveryProofUrl: ord.deliveryProofUrl,
            deliveryProofNotes: ord.deliveryProofNotes,
            preparedAt: ord.preparedAt,
            deliveredAt: ord.deliveredAt,
            items: parsedItems,
          };
        }
      }

      return res.json({
        ok: true,
        operationalStatus,
        canOperate: canHubOperate(hp?.operationalStatus, user.partnerProfile?.verificationStatus),
        canSaveSetup: canHubSaveSetup(operationalStatus),
        user: {
          id: user.id,
          memberId: user.memberId,
          fullName: user.fullName,
          email: user.email,
          phoneWhatsapp: user.phoneWhatsapp,
          roleCode: user.roleCode,
        },
        application: latestApp ? { ...latestApp, history } : null,
        initialPackage,
        partnerProfile: isHubPartner ? user.partnerProfile : null,
        hubProfile: hp,
        paymentProfile: hp ? buildHubPaymentProfileView(hp, { maskAccountNumber: false }) : null,
        warehouse: whRows[0] ?? null,
        permissions,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat status DGOINKS Hub.',
      });
    }
  });

  app.post('/api/hub/apply', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    const ownerName = String(req.body?.ownerName ?? user.fullName).trim();
    const hubName = String(req.body?.hubName ?? '').trim();
    const streetAddress = String(req.body?.streetAddress ?? '').trim();
    const cityProvince = String(req.body?.cityProvince ?? '').trim();
    const district = String(req.body?.district ?? '').trim();
    const postalCode = String(req.body?.postalCode ?? '').trim();
    const operationalPhone = String(req.body?.operationalPhone ?? user.phoneWhatsapp ?? '').trim();
    const email = String(req.body?.email ?? user.email).trim().toLowerCase();
    const storageCapacityNote = String(req.body?.storageCapacityNote ?? '').trim();
    const operatingHours = String(req.body?.operatingHours ?? '').trim();
    const serviceArea = String(req.body?.serviceArea ?? `${district}, ${cityProvince}`).trim();
    const businessSummary = String(req.body?.businessSummary ?? '').trim();
    const acceptTerms = Boolean(req.body?.acceptTerms);
    const rawDocs = Array.isArray(req.body?.documentReferences)
      ? req.body.documentReferences.map((d: unknown) => String(d ?? '').trim()).filter(Boolean)
      : typeof req.body?.documentReferences === 'string'
        ? req.body.documentReferences
            .split(/[\n,]+/)
            .map((d: string) => d.trim())
            .filter(Boolean)
        : [];

    const validation = validateHubApplicationInput({
      ownerName,
      hubName,
      streetAddress,
      cityProvince,
      district,
      operationalPhone,
      email,
      storageCapacityNote,
      operatingHours,
      businessSummary,
      documentReferences: rawDocs,
      acceptTerms,
    });

    if (!validation.valid) {
      return res.status(400).json({
        ok: false,
        message: Object.values(validation.errors)[0] || 'Lengkapi seluruh data pengajuan Hub.',
        errors: validation.errors,
      });
    }

    try {
      const existingApps = await db
        .select()
        .from(partnerApplications)
        .where(
          and(
            eq(partnerApplications.userId, user.id),
            eq(partnerApplications.partnershipTier, 'dgoinks_hub')
          )
        )
        .orderBy(desc(partnerApplications.createdAt))
        .limit(1);

      const latest = existingApps[0];
      if (
        latest &&
        ['application_submitted', 'pending_review', 'under_review', 'approved'].includes(
          latest.reviewStatus
        )
      ) {
        return res.status(409).json({
          ok: false,
          message: `Pengajuan DGOINKS Hub untuk akun ${user.memberId} sudah ada dengan status "${latest.reviewStatus}".`,
        });
      }

      const nowIso = new Date().toISOString();
      const detailsPayload = {
        hubName,
        ownerName,
        streetAddress,
        postalCode: postalCode || null,
        operationalPhone,
        serviceArea,
        storageCapacityDesc: storageCapacityNote,
        operatingSchedule: operatingHours,
        documentReferences: rawDocs,
        feePolicyNote: 'Tidak ada biaya pendaftaran atau deposit tanpa kebijakan resmi perusahaan.',
      };

      let appId: string;
      const isResubmit = latest && latest.reviewStatus === 'revision_required';

      await db.transaction(async (tx) => {
        if (isResubmit) {
          appId = latest.id;
          await tx
            .update(partnerApplications)
            .set({
              applicantName: ownerName,
              companyOrStoreName: hubName,
              email,
              phoneWhatsapp: operationalPhone,
              cityProvince,
              district,
              businessSummary,
              businessDetailsJson: JSON.stringify(detailsPayload),
              acceptedTermsAt: nowIso,
              reviewStatus: 'application_submitted',
              reviewNotes: null,
              statusReason: 'Revisi diajukan kembali oleh calon DGOINKS Hub.',
            })
            .where(eq(partnerApplications.id, appId));

          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: appId,
            fromStatus: latest.reviewStatus,
            toStatus: 'application_submitted',
            decisionReason: 'Pemohon mengirimkan pembaruan pengajuan revisi DGOINKS Hub.',
            actorUserId: user.id,
            actorEmail: user.email,
          });
        } else {
          appId = crypto.randomUUID();
          await tx.insert(partnerApplications).values({
            id: appId,
            userId: user.id,
            applicantMemberId: user.memberId,
            applicantName: ownerName,
            companyOrStoreName: hubName,
            email,
            phoneWhatsapp: operationalPhone,
            cityProvince,
            district,
            partnershipTier: 'dgoinks_hub',
            businessSummary,
            businessDetailsJson: JSON.stringify(detailsPayload),
            acceptedTermsAt: nowIso,
            reviewStatus: 'application_submitted',
          });

          await tx.insert(partnerApprovalHistory).values({
            id: crypto.randomUUID(),
            applicationId: appId,
            fromStatus: null,
            toStatus: 'application_submitted',
            decisionReason: 'Pengajuan kemitraan DGOINKS Hub dikirim dari akun member yang sama.',
            actorUserId: user.id,
            actorEmail: user.email,
          });
        }
      });

      await writeAuditLog(db, user.id, 'hub_application_submitted', 'partner_applications', appId!, {
        memberId: user.memberId,
        hubName,
        cityProvince,
        isResubmit,
      });

      await emitAdminNotification(db, {
        category: 'partner_application',
        title: `Pengajuan DGOINKS Hub Baru (${user.memberId})`,
        message: `${hubName} (${ownerName}, ${cityProvince}) mengajukan diri sebagai DGOINKS Hub.`,
        severity: 'info',
        targetEntity: 'partner_applications',
        targetId: appId!,
        createdByUserId: user.id,
      });

      return res.status(isResubmit ? 200 : 201).json({
        ok: true,
        id: appId!,
        operationalStatus: 'APPLICATION_SUBMITTED',
        message: isResubmit
          ? 'Revisi pengajuan DGOINKS Hub berhasil dikirim untuk peninjauan ulang admin.'
          : 'Pengajuan DGOINKS Hub berhasil dikirim menggunakan akun dan Member ID Anda. Menunggu peninjauan admin.',
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal mengirim pengajuan DGOINKS Hub.',
      });
    }
  });

  app.put('/api/hub/setup', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const pp = user.partnerProfile;
    if (!pp || pp.partnerTier !== 'dgoinks_hub') {
      return res.status(403).json({
        ok: false,
        message: 'Hanya mitra dengan pengajuan DGOINKS Hub disetujui yang dapat mengatur konfigurasi Hub.',
      });
    }

    const hp = await ensureHubProfileRecord(db, pp, user.id);
    if (!canHubSaveSetup(hp.operationalStatus)) {
      return res.status(403).json({
        ok: false,
        message: `Konfigurasi Hub tidak dapat diubah pada status "${hp.operationalStatus}".`,
      });
    }

    const streetAddress = String(req.body?.streetAddress ?? hp.streetAddress ?? pp.publicAddress ?? '').trim();
    const district = String(req.body?.district ?? hp.district ?? '').trim();
    const cityProvince = String(req.body?.cityProvince ?? pp.cityProvince ?? '').trim();
    const postalCode = String(req.body?.postalCode ?? hp.postalCode ?? '').trim();
    const operationalPhone = String(req.body?.operationalPhone ?? hp.operationalPhone ?? pp.phoneWhatsapp ?? '').trim();
    const serviceArea = String(req.body?.serviceArea ?? hp.serviceArea ?? cityProvince).trim();
    const operatingHours = String(req.body?.operatingHours ?? pp.operatingHours ?? '').trim();
    const storageCapacityNote = String(req.body?.storageCapacityNote ?? hp.storageCapacityNote ?? '').trim();
    const isPublicListed = Boolean(req.body?.isPublicListed ?? pp.isPublicListed);

    const validation = validateHubOperationalSetup({
      streetAddress,
      district,
      cityProvince,
      postalCode,
      operationalPhone,
      serviceArea,
      operatingHours,
      storageCapacityNote,
      isPublicListed,
    });

    if (!validation.valid) {
      return res.status(400).json({ ok: false, message: validation.message });
    }

    const nowIso = new Date().toISOString();

    try {
      await db.transaction(async (tx) => {
        await tx
          .update(hubProfiles)
          .set({
            streetAddress,
            district: district || null,
            postalCode: postalCode || null,
            operationalPhone,
            serviceArea,
            storageCapacityNote: storageCapacityNote || null,
            operatingHoursJson: JSON.stringify({ schedule: operatingHours }),
            setupCompletedAt: hp.setupCompletedAt || nowIso,
            updatedAt: nowIso,
          })
          .where(eq(hubProfiles.id, hp.id));

        await tx
          .update(partnerProfiles)
          .set({
            cityProvince: cityProvince || pp.cityProvince,
            publicAddress: streetAddress,
            publicContact: operationalPhone,
            operatingHours,
            isPublicListed,
            updatedAt: nowIso,
          })
          .where(eq(partnerProfiles.id, pp.id));

        await tx
          .update(warehouses)
          .set({
            address: streetAddress,
            cityProvince: cityProvince || pp.cityProvince,
            phone: operationalPhone,
            updatedAt: nowIso,
          })
          .where(
            and(eq(warehouses.partnerProfileId, pp.id), eq(warehouses.warehouseType, 'dgoinks_hub'))
          );
      });

      await writeAuditLog(db, user.id, 'hub_operational_setup_updated', 'hub_profiles', hp.id, {
        serviceArea,
        isPublicListed,
      });

      return res.json({
        ok: true,
        message:
          hp.operationalStatus === 'APPROVED'
            ? 'Konfigurasi operasional DGOINKS Hub tersimpan. Menunggu aktivasi resmi Administrator.'
            : 'Konfigurasi operasional DGOINKS Hub berhasil diperbarui.',
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi Hub.',
      });
    }
  });

  // ===========================================================================
  // 2. Hub Dashboard Overview & Identity / Member Card
  // ===========================================================================
  app.get(
    '/api/hub/dashboard',
    requireApprovedActiveHub('dashboard'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const todayPrefix = new Date().toISOString().slice(0, 10);

      try {
        await releaseExpiredUnpaidOrderReservations(db).catch(() => undefined);

        const [
          balRows,
          extRows,
          allOrders,
          dropshipItemRows,
          pickupRows,
          posRows,
          resellerPoRows,
          procRows,
          opCostRows,
          grnRows,
          unreadNotifRows,
        ] = await Promise.all([
          db
            .select({
              id: inventoryBalances.id,
              productId: inventoryBalances.productId,
              productName: products.name,
              productSku: products.sku,
              imageUrl: products.imageUrl,
              variantId: inventoryBalances.variantId,
              variantKey: inventoryBalances.variantKey,
              quantityAvailable: inventoryBalances.quantityAvailable,
              quantityReserved: inventoryBalances.quantityReserved,
              reorderThreshold: inventoryBalances.reorderThreshold,
            })
            .from(inventoryBalances)
            .innerJoin(products, eq(inventoryBalances.productId, products.id))
            .where(eq(inventoryBalances.warehouseId, ctx.hubWarehouseId)),
          db
            .select()
            .from(hubStockExtensions)
            .where(eq(hubStockExtensions.warehouseId, ctx.hubWarehouseId)),
          db
            .select()
            .from(orders)
            .where(
              or(
                eq(orders.fulfillmentPartnerId, ctx.hubPartnerId),
                eq(orders.warehouseId, ctx.hubWarehouseId)
              )
            )
            .orderBy(desc(orders.createdAt)),
          db
            .select({
              orderId: orderItems.orderId,
              fulfillmentSourceType: orderItems.fulfillmentSourceType,
            })
            .from(orderItems)
            .where(eq(orderItems.fulfillmentWarehouseId, ctx.hubWarehouseId)),
          db
            .select()
            .from(hubPickupRecords)
            .where(eq(hubPickupRecords.hubPartnerId, ctx.hubPartnerId)),
          db
            .select()
            .from(hubPosTransactions)
            .where(eq(hubPosTransactions.hubPartnerId, ctx.hubPartnerId))
            .orderBy(desc(hubPosTransactions.createdAt)),
          db
            .select()
            .from(resellerStockOrders)
            .where(
              or(
                eq(resellerStockOrders.sourcePartnerId, ctx.hubPartnerId),
                eq(resellerStockOrders.sourceWarehouseId, ctx.hubWarehouseId)
              )
            ),
          db
            .select()
            .from(hubProcurementOrders)
            .where(eq(hubProcurementOrders.hubPartnerId, ctx.hubPartnerId))
            .orderBy(desc(hubProcurementOrders.createdAt)),
          db
            .select()
            .from(hubOperationalCosts)
            .where(eq(hubOperationalCosts.hubPartnerId, ctx.hubPartnerId)),
          db
            .select({
              id: hubGoodsReceipts.id,
              receiptNumber: hubGoodsReceipts.receiptNumber,
              status: hubGoodsReceipts.status,
              receivedAt: hubGoodsReceipts.receivedAt,
            })
            .from(hubGoodsReceipts)
            .where(eq(hubGoodsReceipts.hubPartnerId, ctx.hubPartnerId))
            .orderBy(desc(hubGoodsReceipts.receivedAt))
            .limit(8),
          db
            .select({ id: notifications.id })
            .from(notifications)
            .where(and(eq(notifications.recipientUserId, ctx.userId), eq(notifications.isRead, false))),
        ]);

        const dropshipOrderIds = new Set(
          dropshipItemRows
            .filter((i) => i.fulfillmentSourceType === 'dropship_hub')
            .map((i) => i.orderId)
        );
        const allItemOrderIds = new Set(dropshipItemRows.map((i) => i.orderId));

        let extraHubOrders: Array<typeof orders.$inferSelect> = [];
        const missingIds = [...allItemOrderIds].filter(
          (id) => !allOrders.some((o) => o.id === id)
        );
        if (missingIds.length > 0) {
          extraHubOrders = await db.select().from(orders).where(inArray(orders.id, missingIds));
        }
        const combinedOrders = [...allOrders, ...extraHubOrders];
        const combinedOrderIds = combinedOrders.map((o) => o.id);

        const [orderPayRows, orderItemCostRows, hubAffCommRows] = await Promise.all([
          combinedOrderIds.length > 0
            ? db.select().from(payments).where(inArray(payments.orderId, combinedOrderIds))
            : Promise.resolve([]),
          combinedOrderIds.length > 0
            ? db
                .select({
                  orderId: orderItems.orderId,
                  lineTotalAmount: orderItems.lineTotalAmount,
                  hubPurchaseCostSnapshot: orderItems.hubPurchaseCostSnapshot,
                  hubGrossMarginSnapshot: orderItems.hubGrossMarginSnapshot,
                })
                .from(orderItems)
                .where(inArray(orderItems.orderId, combinedOrderIds))
            : Promise.resolve([]),
          combinedOrderIds.length > 0
            ? db
                .select({
                  sourceOrderId: commissionRecords.sourceOrderId,
                  commissionAmount: commissionRecords.commissionAmount,
                  status: commissionRecords.status,
                })
                .from(commissionRecords)
                .where(inArray(commissionRecords.sourceOrderId, combinedOrderIds))
            : Promise.resolve([]),
        ]);

        const payByOrderId = new Map(orderPayRows.map((p) => [p.orderId, p]));

        const extMap = new Map(extRows.map((e) => [`${e.productId}::${e.variantKey}`, e]));

        const totalHubStock = balRows.reduce((s, b) => s + Number(b.quantityAvailable ?? 0), 0);
        const lowStockItems = balRows.filter((b) => {
          const ext = extMap.get(`${b.productId}::${b.variantKey}`);
          const threshold = ext ? ext.minStockThreshold : b.reorderThreshold;
          return b.quantityAvailable <= threshold;
        });

        const ordersToday = combinedOrders.filter(
          (o) => o.createdAt.slice(0, 10) === todayPrefix && o.orderStatus !== 'cancelled'
        ).length;

        const ordersAwaitingProcessing = combinedOrders.filter((o) =>
          ['pending_payment', 'confirmed', 'processing', 'paid'].includes(o.orderStatus)
        ).length;

        const ordersReadyForPickup = pickupRows.filter(
          (p) => p.status === 'READY_FOR_PICKUP'
        ).length;

        const dropshipOrdersList = combinedOrders.filter(
          (o) => dropshipOrderIds.has(o.id) || o.fulfillmentMode === 'dropship_hub'
        );
        const dropshipOrdersToProcess = dropshipOrdersList.filter((o) =>
          !['shipped', 'completed', 'cancelled', 'returned'].includes(o.orderStatus)
        ).length;

        const posTransactionsCount = posRows.filter((p) => p.status !== 'cancelled').length;
        const posSales = posRows
          .filter((p) => p.status === 'completed')
          .reduce((s, p) => s + Number(p.totalAmount ?? 0), 0);

        const posOrderIdSet = new Set(posRows.map((p) => p.orderId));
        const nonPosHubSales = combinedOrders
          .filter((o) => !posOrderIdSet.has(o.id) && o.orderStatus !== 'cancelled')
          .reduce((s, o) => s + Number(o.totalAmount ?? 0), 0);
        const resellerPoSales = resellerPoRows
          .filter((po) => po.status !== 'cancelled')
          .reduce((s, po) => s + Number(po.totalAmount ?? 0), 0);
        const totalHubSales = posSales + nonPosHubSales + resellerPoSales;

        const servedResellerIds = new Set<string>();
        for (const o of combinedOrders) {
          if (o.resellerPartnerId) servedResellerIds.add(o.resellerPartnerId);
        }
        for (const po of resellerPoRows) {
          servedResellerIds.add(po.resellerPartnerId);
        }
        for (const p of posRows) {
          if (p.buyerType === 'reseller' && p.buyerPartnerId) servedResellerIds.add(p.buyerPartnerId);
        }

        const shippedOrdersCount = combinedOrders.filter((o) =>
          ['shipped', 'completed'].includes(o.orderStatus)
        ).length;

        // 18 Section K Financial & Operational KPIs
        const paymentsPendingVerificationCount = orderPayRows.filter(
          (p) => p.paymentStatus === 'pending_verification' || p.paymentStatus === 'unpaid'
        ).length;
        const paymentsPendingVerificationAmount = combinedOrders
          .filter((o) => {
            const p = payByOrderId.get(o.id);
            return (
              o.orderStatus !== 'cancelled' &&
              p &&
              (p.paymentStatus === 'pending_verification' || p.paymentStatus === 'unpaid')
            );
          })
          .reduce((s, o) => s + Number(o.totalAmount ?? 0), 0);

        const verifiedCustomerPaymentsAmount = orderPayRows
          .filter((p) => p.paymentStatus === 'paid')
          .reduce((s, p) => s + Number(p.amountPaid || 0), 0);

        const activeProcurementOrdersCount = procRows.filter(
          (pr) => !['CANCELLED', 'REJECTED', 'COMPLETED', 'RECEIVED'].includes(normalizeHubProcurementStatus(pr.status))
        ).length;
        const hqProcurementPaymentsTotal = procRows
          .filter((pr) => pr.paymentStatus === 'PAID' || pr.paymentStatus === 'PAYMENT_VERIFIED')
          .reduce((s, pr) => s + Number(pr.totalAmount ?? 0), 0);

        const refundedOrdersList = combinedOrders.filter(
          (o) => o.refundStatus === 'completed' || payByOrderId.get(o.id)?.paymentStatus === 'refunded'
        );
        const refundsCount = refundedOrdersList.length;
        const refundsTotalAmount = refundedOrdersList.reduce(
          (s, o) => s + Number(o.refundAmount ?? o.totalAmount ?? 0),
          0
        );

        const activePaidOrderIds = new Set(
          combinedOrders
            .filter(
              (o) =>
                o.orderStatus !== 'cancelled' &&
                o.orderStatus !== 'returned' &&
                o.refundStatus !== 'completed' &&
                payByOrderId.get(o.id)?.paymentStatus === 'paid'
            )
            .map((o) => o.id)
        );
        let verifiedCogsTotal = 0;
        let verifiedGrossMarginTotal = 0;
        let hasVerifiedCogs = false;
        for (const it of orderItemCostRows) {
          if (!activePaidOrderIds.has(it.orderId)) continue;
          if (it.hubPurchaseCostSnapshot != null) {
            hasVerifiedCogs = true;
            verifiedCogsTotal += Number(it.hubPurchaseCostSnapshot);
            verifiedGrossMarginTotal += Number(
              it.hubGrossMarginSnapshot ?? Number(it.lineTotalAmount) - Number(it.hubPurchaseCostSnapshot)
            );
          }
        }
        const operationalExpensesTotal = opCostRows.reduce((s, c) => s + Number(c.amount ?? 0), 0);
        const affiliateAttributedSalesTotal = combinedOrders
          .filter((o) => Boolean(o.affiliateCode) && o.orderStatus !== 'cancelled' && o.refundStatus !== 'completed')
          .reduce((s, o) => s + Number(o.totalAmount ?? 0), 0);
        const affiliateCommissionsCoveredByHqTotal = hubAffCommRows
          .filter((c) => !['cancelled', 'rejected', 'reversed'].includes(c.status))
          .reduce((s, c) => s + Number(c.commissionAmount ?? 0), 0);

        const initialPkgRows = await db
          .select()
          .from(resellerPackageOrders)
          .where(
            and(
              eq(resellerPackageOrders.userId, ctx.userId),
              eq(resellerPackageOrders.partnerTierSnapshot, 'dgoinks_hub')
            )
          )
          .orderBy(desc(resellerPackageOrders.createdAt))
          .limit(1);
        const rawInitPkg = initialPkgRows[0] ?? null;
        let parsedInitItems: unknown[] = [];
        if (rawInitPkg?.itemsSnapshotJson) {
          try {
            parsedInitItems = JSON.parse(rawInitPkg.itemsSnapshotJson);
          } catch {
            parsedInitItems = [];
          }
        }

        const analyticsBuckets = buildHubAnalyticsBuckets({
          orders: combinedOrders,
          posTransactions: posRows,
          resellerStockOrders: resellerPoRows,
        });
        const recentActivities = buildHubRecentActivities({
          orders: combinedOrders,
          posTransactions: posRows,
          procurementOrders: procRows,
          goodsReceipts: grnRows,
          limit: 8,
        });

        return res.json({
          ok: true,
          unreadNotificationsCount: unreadNotifRows.length,
          identity: {
            hubPartnerId: ctx.hubPartnerId,
            hubCode: ctx.hubCode,
            hubName: ctx.hubName,
            memberId: ctx.memberId,
            ownerName: ctx.partnerProfile?.contactPerson ?? ctx.fullName,
            address:
              ctx.hubProfile.streetAddress ||
              ctx.partnerProfile?.publicAddress ||
              ctx.partnerProfile?.cityProvince ||
              '-',
            cityProvince: ctx.partnerProfile?.cityProvince ?? '-',
            serviceArea: ctx.hubProfile.serviceArea ?? ctx.partnerProfile?.cityProvince ?? '-',
            operationalPhone: ctx.hubProfile.operationalPhone ?? ctx.partnerProfile?.phoneWhatsapp,
            operationalStatus: ctx.hubProfile.operationalStatus,
            verificationStatus: ctx.partnerProfile?.verificationStatus ?? 'approved',
            warehouseId: ctx.hubWarehouseId,
            warehouseName: ctx.hubWarehouseName,
            serviceFlags: {
              pickupEnabled: Boolean(ctx.hubProfile.pickupEnabled),
              deliveryEnabled: Boolean(ctx.hubProfile.deliveryEnabled),
              dropshipEnabled: Boolean(ctx.hubProfile.dropshipEnabled),
              posEnabled: Boolean(ctx.hubProfile.posEnabled),
              resellerStockSaleEnabled: Boolean(ctx.hubProfile.resellerStockSaleEnabled),
              cashPaymentEnabled: Boolean(ctx.hubProfile.cashPaymentEnabled),
              trainingCenterEnabled: Boolean(ctx.hubProfile.trainingCenterEnabled),
            },
          },
          paymentProfile: buildHubPaymentProfileView(ctx.hubProfile, { maskAccountNumber: false }),
          initialPackage: rawInitPkg
            ? {
                orderId: rawInitPkg.id,
                orderNumber: rawInitPkg.orderNumber,
                packageCode: rawInitPkg.packageCodeSnapshot,
                packageName: rawInitPkg.packageNameSnapshot,
                packagePriceAmount: rawInitPkg.totalAmountSnapshot,
                productValueAmount: rawInitPkg.productValueSnapshot,
                paymentStatus: rawInitPkg.paymentStatus,
                fulfillmentStatus: rawInitPkg.fulfillmentStatus,
                courierName: rawInitPkg.courierName,
                trackingNumber: rawInitPkg.trackingNumber,
                deliveryProofUrl: rawInitPkg.deliveryProofUrl,
                deliveryProofNotes: rawInitPkg.deliveryProofNotes,
                deliveredAt: rawInitPkg.deliveredAt,
                items: parsedInitItems,
              }
            : null,
          permissions: ctx.permissions,
          kpis: {
            ordersToday,
            salesTodayAmount: analyticsBuckets.salesTodayAmount,
            ordersAwaitingProcessing,
            ordersReadyForPickup,
            dropshipOrdersToProcess,
            totalHubStock,
            lowStockProductsCount: lowStockItems.length,
            posTransactionsCount,
            totalHubSales,
            resellersServedCount: servedResellerIds.size,
            shippedOrdersCount,
            posSalesTotal: posSales,
            websiteSalesTotal: nonPosHubSales,
            paymentsPendingVerificationCount,
            paymentsPendingVerificationAmount,
            verifiedCustomerPaymentsAmount,
            activeProcurementOrdersCount,
            hqProcurementPaymentsTotal,
            refundsCount,
            refundsTotalAmount,
            cogsBasisAvailable: hasVerifiedCogs,
            verifiedCogsTotal: hasVerifiedCogs ? verifiedCogsTotal : null,
            verifiedGrossMarginTotal: hasVerifiedCogs ? verifiedGrossMarginTotal : null,
            operationalExpensesTotal,
            affiliateAttributedSalesTotal,
            affiliateCommissionsCoveredByHqTotal,
            affiliateCommissionDeductedFromHubTotal: 0,
          },
          dailySalesSeries: analyticsBuckets.dailySalesSeries,
          recentActivities,
          lowStockAlerts: lowStockItems.slice(0, 8).map((item) => {
            const ext = extMap.get(`${item.productId}::${item.variantKey}`);
            return {
              ...item,
              reorderThreshold: ext ? ext.minStockThreshold : item.reorderThreshold,
            };
          }),
          recentOrders: combinedOrders
            .slice(0, 8)
            .map((o) => ({
              ...redactResellerPrivateFinancials(o),
              paymentStatus: payByOrderId.get(o.id)?.paymentStatus ?? 'unpaid',
            })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat dashboard DGOINKS Hub.',
        });
      }
    }
  );

  app.get(
    '/api/hub/profile',
    requireApprovedActiveHub('hub_profile'),
    async (req: HubAuthedRequest, res: Response) => {
      const ctx = req.hubCtx!;
      return res.json({
        ok: true,
        hubProfile: ctx.hubProfile,
        paymentProfile: buildHubPaymentProfileView(ctx.hubProfile, { maskAccountNumber: false }),
        partnerProfile: ctx.partnerProfile,
        warehouse: {
          id: ctx.hubWarehouseId,
          name: ctx.hubWarehouseName,
        },
        memberId: ctx.memberId,
        permissions: ctx.permissions,
      });
    }
  );

  // ===========================================================================
  // 3. Hub Catalog, Inventory, Stock Opname, Corrections & Movements
  // ===========================================================================
  app.get(
    '/api/hub/catalog',
    requireApprovedActiveHub('catalog'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const [prodRows, varRows, ruleRows, balRows, extRows] = await Promise.all([
          db
            .select({
              id: products.id,
              sku: products.sku,
              barcode: products.barcode,
              name: products.name,
              categoryName: productCategories.name,
              unitLabel: products.unitLabel,
              priceAmount: products.priceAmount,
              currency: products.currency,
              imageUrl: products.imageUrl,
              status: products.status,
            })
            .from(products)
            .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
            .where(eq(products.status, 'active'))
            .orderBy(asc(products.name)),
          db.select().from(productVariants).where(eq(productVariants.status, 'active')),
          db.select().from(resellerPricingRules).where(eq(resellerPricingRules.isActive, true)),
          db
            .select()
            .from(inventoryBalances)
            .where(eq(inventoryBalances.warehouseId, ctx.hubWarehouseId)),
          db
            .select()
            .from(hubStockExtensions)
            .where(eq(hubStockExtensions.warehouseId, ctx.hubWarehouseId)),
        ]);

        const nowIso = new Date().toISOString();
        const pricingCtx = await loadActivePricingContext(
          db,
          prodRows.map((p) => p.id),
          nowIso
        );

        const balMap = new Map(balRows.map((b) => [`${b.productId}::${b.variantKey}`, b]));
        const extMap = new Map(extRows.map((e) => [`${e.productId}::${e.variantKey}`, e]));
        const ruleMap = new Map(ruleRows.map((r) => [`${r.productId}::${r.variantKey}`, r]));

        const resolveTier = (prodId: string, varId: string | null, tier: string, fallback: number | null = null): number | null =>
          resolveProductTierWithContext({
            candidates: pricingCtx.candidates,
            policy: pricingCtx.policy,
            productId: prodId,
            variantId: varId,
            priceType: tier,
            fallbackBasePrice: fallback,
            atIso: nowIso,
          });

        const items = prodRows.map((prod) => {
          const prodVars = varRows.filter((v) => v.productId === prod.id);
          const baseBal = balMap.get(`${prod.id}::__BASE__`);
          const baseExt = extMap.get(`${prod.id}::__BASE__`);
          const baseRule = ruleMap.get(`${prod.id}::__BASE__`);

          const retailPrice = resolveTier(prod.id, null, 'retail', prod.priceAmount);
          const memberPrice = resolveTier(prod.id, null, 'member', retailPrice) ?? retailPrice;
          const resellerPrice =
            baseRule?.resellerSpecialPrice ?? resolveTier(prod.id, null, 'reseller', memberPrice) ?? memberPrice;
          const hubPrice = resolveTier(prod.id, null, 'hub', null);

          return {
            ...prod,
            pricing: {
              retailPrice,
              memberPrice,
              resellerPrice,
              hubPrice,
              hubPriceConfigured: hubPrice !== null && hubPrice > 0,
              minSellingPrice: baseRule?.minSellingPrice ?? null,
              maxSellingPrice: baseRule?.maxSellingPrice ?? null,
              recommendedRetailPrice: baseRule?.recommendedRetailPrice ?? retailPrice,
            },
            hubStock: {
              available: baseBal?.quantityAvailable ?? 0,
              reserved: baseBal?.quantityReserved ?? 0,
              unsellable: baseExt?.quantityUnsellable ?? 0,
              minThreshold: baseExt?.minStockThreshold ?? baseBal?.reorderThreshold ?? 5,
            },
            variants: prodVars.map((v) => {
              const vBal = balMap.get(`${prod.id}::${v.id}`);
              const vExt = extMap.get(`${prod.id}::${v.id}`);
              const vRule = ruleMap.get(`${prod.id}::${v.id}`) ?? baseRule;
              const vRetail = resolveTier(prod.id, v.id, 'retail', retailPrice) ?? retailPrice;
              const vMember = resolveTier(prod.id, v.id, 'member', vRetail) ?? vRetail;
              const vReseller =
                vRule?.resellerSpecialPrice ?? resolveTier(prod.id, v.id, 'reseller', vMember) ?? vMember;
              const vHub = resolveTier(prod.id, v.id, 'hub', hubPrice);
              return {
                ...v,
                pricing: {
                  retailPrice: vRetail,
                  memberPrice: vMember,
                  resellerPrice: vReseller,
                  hubPrice: vHub,
                  hubPriceConfigured: vHub !== null && vHub > 0,
                  minSellingPrice: vRule?.minSellingPrice ?? null,
                  maxSellingPrice: vRule?.maxSellingPrice ?? null,
                  recommendedRetailPrice: vRule?.recommendedRetailPrice ?? vRetail,
                },
                hubStock: {
                  available: vBal?.quantityAvailable ?? 0,
                  reserved: vBal?.quantityReserved ?? 0,
                  unsellable: vExt?.quantityUnsellable ?? 0,
                  minThreshold: vExt?.minStockThreshold ?? vBal?.reorderThreshold ?? 5,
                },
              };
            }),
          };
        });

        return res.json({ ok: true, items });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat katalog Hub.',
        });
      }
    }
  );

  app.get(
    '/api/hub/inventory',
    requireApprovedActiveHub('inventory'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const [balRows, extRows] = await Promise.all([
          db
            .select({
              id: inventoryBalances.id,
              productId: inventoryBalances.productId,
              productName: products.name,
              productSku: products.sku,
              imageUrl: products.imageUrl,
              categoryName: productCategories.name,
              retailFallback: products.priceAmount,
              variantId: inventoryBalances.variantId,
              variantKey: inventoryBalances.variantKey,
              variantName: productVariants.variantName,
              variantSku: productVariants.sku,
              quantityAvailable: inventoryBalances.quantityAvailable,
              quantityReserved: inventoryBalances.quantityReserved,
              quantityIncoming: inventoryBalances.quantityIncoming,
              quantityOutgoing: inventoryBalances.quantityOutgoing,
              reorderThreshold: inventoryBalances.reorderThreshold,
              updatedAt: inventoryBalances.updatedAt,
            })
            .from(inventoryBalances)
            .innerJoin(products, eq(inventoryBalances.productId, products.id))
            .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
            .leftJoin(productVariants, eq(inventoryBalances.variantId, productVariants.id))
            .where(eq(inventoryBalances.warehouseId, ctx.hubWarehouseId))
            .orderBy(asc(products.name)),
          db
            .select()
            .from(hubStockExtensions)
            .where(eq(hubStockExtensions.warehouseId, ctx.hubWarehouseId)),
        ]);

        const nowIso = new Date().toISOString();
        const prodIds = Array.from(new Set(balRows.map((b) => b.productId).filter(Boolean)));
        const pricingCtx = await loadActivePricingContext(db, prodIds, nowIso);

        const extMap = new Map(extRows.map((e) => [`${e.productId}::${e.variantKey}`, e]));
        const findPrice = (prodId: string, varId: string | null, priceType: string, fallback: number | null = null) =>
          resolveProductTierWithContext({
            candidates: pricingCtx.candidates,
            policy: pricingCtx.policy,
            productId: prodId,
            variantId: varId,
            priceType,
            fallbackBasePrice: fallback,
            atIso: nowIso,
          });

        const items = balRows.map((b) => {
          const ext = extMap.get(`${b.productId}::${b.variantKey}`);
          const minThreshold = ext ? ext.minStockThreshold : b.reorderThreshold;
          const retailPrice = findPrice(b.productId, b.variantId, 'retail', b.retailFallback ?? null);
          const memberPrice = findPrice(b.productId, b.variantId, 'member', retailPrice);
          const hubPrice = findPrice(b.productId, b.variantId, 'hub', null);
          return {
            ...b,
            categoryName: b.categoryName ?? null,
            retailPrice,
            memberPrice,
            hubPrice,
            quantityUnsellable: ext?.quantityUnsellable ?? 0,
            minStockThreshold: minThreshold,
            batchCode: ext?.batchCode ?? null,
            expiryDate: ext?.expiryDate ?? null,
            isLowStock: b.quantityAvailable <= minThreshold,
          };
        });

        return res.json({
          ok: true,
          warehouse: {
            id: ctx.hubWarehouseId,
            name: ctx.hubWarehouseName,
          },
          items,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat inventaris Hub.',
        });
      }
    }
  );

  app.put(
    '/api/hub/inventory/threshold',
    requireApprovedActiveHub('inventory'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const productId = String(req.body?.productId ?? '').trim();
      const variantId = req.body?.variantId ? String(req.body.variantId).trim() : null;
      const variantKey = variantId || '__BASE__';
      const minStockThreshold = Math.max(0, Math.floor(Number(req.body?.minStockThreshold ?? 5)));

      if (!productId || !Number.isFinite(minStockThreshold)) {
        return res.status(400).json({ ok: false, message: 'productId dan batas minimum valid diperlukan.' });
      }

      try {
        const nowIso = new Date().toISOString();
        const existingExt = await db
          .select()
          .from(hubStockExtensions)
          .where(
            and(
              eq(hubStockExtensions.warehouseId, ctx.hubWarehouseId),
              eq(hubStockExtensions.productId, productId),
              eq(hubStockExtensions.variantKey, variantKey)
            )
          )
          .limit(1);

        if (existingExt.length > 0) {
          await db
            .update(hubStockExtensions)
            .set({ minStockThreshold, updatedByUserId: ctx.userId, updatedAt: nowIso })
            .where(eq(hubStockExtensions.id, existingExt[0].id));
        } else {
          await db.insert(hubStockExtensions).values({
            id: crypto.randomUUID(),
            warehouseId: ctx.hubWarehouseId,
            productId,
            variantId,
            variantKey,
            quantityUnsellable: 0,
            minStockThreshold,
            updatedByUserId: ctx.userId,
            updatedAt: nowIso,
          });
        }

        await db
          .update(inventoryBalances)
          .set({ reorderThreshold: minStockThreshold, updatedAt: nowIso })
          .where(
            and(
              eq(inventoryBalances.warehouseId, ctx.hubWarehouseId),
              eq(inventoryBalances.productId, productId),
              eq(inventoryBalances.variantKey, variantKey)
            )
          );

        return res.json({ ok: true, message: 'Batas minimum stok Hub diperbarui.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui batas minimum stok.',
        });
      }
    }
  );

  app.get(
    '/api/hub/stock-opnames',
    requireApprovedActiveHub('stock_opname'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const items = await db
          .select({
            id: hubStockOpnames.id,
            opnameNumber: hubStockOpnames.opnameNumber,
            productId: hubStockOpnames.productId,
            productName: products.name,
            variantId: hubStockOpnames.variantId,
            variantName: productVariants.variantName,
            systemAvailableQty: hubStockOpnames.systemAvailableQty,
            physicalCountedQty: hubStockOpnames.physicalCountedQty,
            varianceQty: hubStockOpnames.varianceQty,
            notes: hubStockOpnames.notes,
            status: hubStockOpnames.status,
            createdAt: hubStockOpnames.createdAt,
          })
          .from(hubStockOpnames)
          .innerJoin(products, eq(hubStockOpnames.productId, products.id))
          .leftJoin(productVariants, eq(hubStockOpnames.variantId, productVariants.id))
          .where(eq(hubStockOpnames.hubPartnerId, ctx.hubPartnerId))
          .orderBy(desc(hubStockOpnames.createdAt))
          .limit(100);
        return res.json({ ok: true, items });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat catatan stock opname.',
        });
      }
    }
  );

  app.post(
    '/api/hub/stock-opnames',
    requireApprovedActiveHub('stock_opname'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const productId = String(req.body?.productId ?? '').trim();
      const variantId = req.body?.variantId ? String(req.body.variantId).trim() : null;
      const variantKey = variantId || '__BASE__';
      const physicalCountedQty = Math.floor(Number(req.body?.physicalCountedQty ?? -1));
      const notes = String(req.body?.notes ?? '').trim() || null;
      const requestCorrection = Boolean(req.body?.requestCorrection ?? true);

      if (!productId || !Number.isFinite(physicalCountedQty) || physicalCountedQty < 0) {
        return res.status(400).json({ ok: false, message: 'Produk dan jumlah fisik non-negatif wajib diisi.' });
      }

      try {
        const balRows = await db
          .select()
          .from(inventoryBalances)
          .where(
            and(
              eq(inventoryBalances.warehouseId, ctx.hubWarehouseId),
              eq(inventoryBalances.productId, productId),
              eq(inventoryBalances.variantKey, variantKey)
            )
          )
          .limit(1);
        const systemAvailableQty = balRows[0]?.quantityAvailable ?? 0;

        const variance = computeStockOpnameVariance({ systemAvailableQty, physicalCountedQty });
        if (!variance.valid) {
          return res.status(400).json({ ok: false, message: 'Angka stock opname tidak valid.' });
        }

        const opnameId = crypto.randomUUID();
        const opnameNumber = generateOperationalCode('OPN', crypto.randomBytes(3).toString('hex'));
        let correctionId: string | null = null;

        await db.transaction(async (tx) => {
          const status = variance.needsCorrectionRequest && requestCorrection ? 'correction_requested' : 'recorded';
          await tx.insert(hubStockOpnames).values({
            id: opnameId,
            opnameNumber,
            hubPartnerId: ctx.hubPartnerId,
            warehouseId: ctx.hubWarehouseId,
            productId,
            variantId,
            variantKey,
            systemAvailableQty,
            physicalCountedQty,
            varianceQty: variance.varianceQty,
            notes,
            status,
            recordedByUserId: ctx.userId,
          });

          if (variance.needsCorrectionRequest && requestCorrection) {
            correctionId = crypto.randomUUID();
            await tx.insert(hubStockCorrections).values({
              id: correctionId,
              correctionNumber: generateOperationalCode('COR', crypto.randomBytes(3).toString('hex')),
              hubPartnerId: ctx.hubPartnerId,
              warehouseId: ctx.hubWarehouseId,
              opnameId,
              productId,
              variantId,
              variantKey,
              deltaQty: variance.varianceQty,
              targetBucket: 'available',
              reason: notes || `Selisih Stock Opname ${opnameNumber}: fisik ${physicalCountedQty} vs sistem ${systemAvailableQty}`,
              status: 'pending_admin',
              requestedByUserId: ctx.userId,
            });
          }
        });

        await writeAuditLog(db, ctx.userId, 'hub_stock_opname_recorded', 'hub_stock_opnames', opnameId, {
          opnameNumber,
          systemAvailableQty,
          physicalCountedQty,
          varianceQty: variance.varianceQty,
          correctionId,
        });

        return res.status(201).json({
          ok: true,
          opnameId,
          opnameNumber,
          varianceQty: variance.varianceQty,
          correctionId,
          message: correctionId
            ? `Stock opname ${opnameNumber} dicatat (selisih ${variance.varianceQty}) dan pengajuan koreksi stok dikirim ke Admin.`
            : `Stock opname ${opnameNumber} dicatat tanpa selisih stok.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mencatat stock opname.',
        });
      }
    }
  );

  app.get(
    '/api/hub/stock-corrections',
    requireApprovedActiveHub('stock_opname'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const items = await db
          .select({
            id: hubStockCorrections.id,
            correctionNumber: hubStockCorrections.correctionNumber,
            productId: hubStockCorrections.productId,
            productName: products.name,
            variantId: hubStockCorrections.variantId,
            variantName: productVariants.variantName,
            deltaQty: hubStockCorrections.deltaQty,
            targetBucket: hubStockCorrections.targetBucket,
            reason: hubStockCorrections.reason,
            status: hubStockCorrections.status,
            reviewNotes: hubStockCorrections.reviewNotes,
            reviewedAt: hubStockCorrections.reviewedAt,
            createdAt: hubStockCorrections.createdAt,
          })
          .from(hubStockCorrections)
          .innerJoin(products, eq(hubStockCorrections.productId, products.id))
          .leftJoin(productVariants, eq(hubStockCorrections.variantId, productVariants.id))
          .where(eq(hubStockCorrections.hubPartnerId, ctx.hubPartnerId))
          .orderBy(desc(hubStockCorrections.createdAt))
          .limit(100);
        return res.json({ ok: true, items });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat riwayat koreksi stok.',
        });
      }
    }
  );

  app.post(
    '/api/hub/stock-corrections',
    requireApprovedActiveHub('stock_opname'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const productId = String(req.body?.productId ?? '').trim();
      const variantId = req.body?.variantId ? String(req.body.variantId).trim() : null;
      const variantKey = variantId || '__BASE__';
      const deltaQty = Math.floor(Number(req.body?.deltaQty ?? 0));
      const targetBucket = req.body?.targetBucket === 'unsellable' ? 'unsellable' : 'available';
      const reason = String(req.body?.reason ?? '').trim();

      if (!productId || !Number.isFinite(deltaQty) || deltaQty === 0 || reason.length < 5) {
        return res.status(400).json({
          ok: false,
          message: 'Produk, selisih non-nol, dan alasan koreksi minimal 5 karakter wajib diisi.',
        });
      }

      try {
        const id = crypto.randomUUID();
        const correctionNumber = generateOperationalCode('COR', crypto.randomBytes(3).toString('hex'));
        await db.insert(hubStockCorrections).values({
          id,
          correctionNumber,
          hubPartnerId: ctx.hubPartnerId,
          warehouseId: ctx.hubWarehouseId,
          productId,
          variantId,
          variantKey,
          deltaQty,
          targetBucket,
          reason,
          status: 'pending_admin',
          requestedByUserId: ctx.userId,
        });

        await writeAuditLog(db, ctx.userId, 'hub_stock_correction_requested', 'hub_stock_corrections', id, {
          correctionNumber,
          deltaQty,
          targetBucket,
        });

        await emitAdminNotification(db, {
          category: 'low_stock',
          title: `Permintaan Koreksi Stok Hub (${correctionNumber})`,
          message: `${ctx.hubName} mengajukan koreksi ${deltaQty > 0 ? `+${deltaQty}` : deltaQty} unit (${targetBucket}). Alasan: ${reason}`,
          severity: 'warning',
          targetEntity: 'hub_stock_corrections',
          targetId: id,
          createdByUserId: ctx.userId,
        });

        return res.status(201).json({
          ok: true,
          id,
          correctionNumber,
          message: `Permintaan koreksi ${correctionNumber} dikirim dan menunggu persetujuan Admin.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mengirim permintaan koreksi stok.',
        });
      }
    }
  );

  app.get(
    '/api/hub/stock-movements',
    requireApprovedActiveHub('stock_movements'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const rows = await db
          .select({
            id: inventoryMovements.id,
            productId: inventoryMovements.productId,
            productName: products.name,
            variantName: productVariants.variantName,
            movementType: inventoryMovements.movementType,
            quantityDelta: inventoryMovements.quantityDelta,
            quantityBefore: inventoryMovements.quantityBefore,
            quantityAfter: inventoryMovements.quantityAfter,
            referenceType: inventoryMovements.referenceType,
            referenceId: inventoryMovements.referenceId,
            reason: inventoryMovements.reason,
            actorName: users.fullName,
            createdAt: inventoryMovements.createdAt,
          })
          .from(inventoryMovements)
          .innerJoin(products, eq(inventoryMovements.productId, products.id))
          .leftJoin(productVariants, eq(inventoryMovements.variantId, productVariants.id))
          .leftJoin(users, eq(inventoryMovements.actorUserId, users.id))
          .where(eq(inventoryMovements.warehouseId, ctx.hubWarehouseId))
          .orderBy(desc(inventoryMovements.createdAt))
          .limit(200);
        return res.json({ ok: true, items: rows });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat mutasi stok Hub.',
        });
      }
    }
  );

  // ===========================================================================
  // 4. Hub Stock Procurement & Idempotent Goods Receiving
  // ===========================================================================
  app.get(
    '/api/hub/procurement/sources',
    requireApprovedActiveHub(['stock_procurement', 'purchase_order_history']),
    async (_req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const whRows = await db
          .select()
          .from(warehouses)
          .where(and(eq(warehouses.status, 'active'), eq(warehouses.warehouseType, 'main')));

        // Direct Central-to-Hub supply ONLY: PT AINK JAYA SEJAHTERA Central Warehouse
        const sources = whRows.map((w) => ({
          sourceType: 'hq' as const,
          sourceWarehouseId: w.id,
          sourcePartnerId: null,
          sourceSupplierId: null,
          label: `${w.name} — PT AINK JAYA SEJAHTERA`,
          cityProvince: w.cityProvince,
        }));

        return res.json({ ok: true, sources });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          sources: [],
          message: err instanceof Error ? err.message : 'Gagal memuat sumber pengadaan stok.',
        });
      }
    }
  );

  app.get(
    '/api/hub/procurement',
    requireApprovedActiveHub(['stock_procurement', 'purchase_order_history']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const pos = await db
          .select()
          .from(hubProcurementOrders)
          .where(eq(hubProcurementOrders.hubPartnerId, ctx.hubPartnerId))
          .orderBy(desc(hubProcurementOrders.createdAt));

        if (pos.length === 0) return res.json({ ok: true, items: [] });

        const poIds = pos.map((p) => p.id);
        const items = await db
          .select()
          .from(hubProcurementItems)
          .where(inArray(hubProcurementItems.procurementOrderId, poIds));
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
            items: itemsByPo.get(po.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat pesanan pengadaan stok.',
        });
      }
    }
  );

  app.post(
    '/api/hub/procurement',
    requireApprovedActiveHub('stock_procurement'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const sourceType = String(req.body?.sourceType ?? 'hq').trim().toLowerCase();
      const sourceWarehouseId = req.body?.sourceWarehouseId ? String(req.body.sourceWarehouseId).trim() : null;
      const paymentMethod = String(req.body?.paymentMethod ?? 'bank_transfer').trim();
      const paymentTerms = String(req.body?.paymentTerms ?? 'prepaid').trim();
      const notes = String(req.body?.notes ?? '').trim() || null;
      const saveAsDraft = Boolean(req.body?.saveAsDraft);
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (sourceType !== 'hq') {
        return res.status(400).json({
          ok: false,
          message:
            'Pengadaan stok DGOINKS Hub hanya dapat dilakukan langsung ke Perusahaan Pusat (PT AINK JAYA SEJAHTERA). Pembelian ke Distributor atau Supplier langsung tidak diizinkan.',
        });
      }

      if (rawItems.length === 0) {
        return res.status(400).json({ ok: false, message: 'Minimal 1 produk pengadaan wajib dipilih.' });
      }

      try {
        const whRows = await db
          .select()
          .from(warehouses)
          .where(eq(warehouses.id, sourceWarehouseId || 'wh-main-central'))
          .limit(1);
        if (whRows.length === 0 || whRows[0].warehouseType !== 'main') {
          return res.status(400).json({ ok: false, message: 'Gudang Pusat PT AINK JAYA SEJAHTERA tidak valid.' });
        }
        const resolvedSourceWhId = whRows[0].id;
        const sourceLabelSnapshot = whRows[0].name;

        const prodIds = [...new Set<string>(rawItems.map((i: { productId?: unknown }) => String(i.productId ?? '')))];
        const procNowIso = new Date().toISOString();
        const [prodRows, varRows, pricingCtx] = await Promise.all([
          db.select().from(products).where(inArray(products.id, prodIds)),
          db.select().from(productVariants).where(inArray(productVariants.productId, prodIds)),
          loadActivePricingContext(db, prodIds, procNowIso),
        ]);
        const prodMap = new Map(prodRows.map((p) => [p.id, p]));
        const varMap = new Map(varRows.map((v) => [v.id, v]));

        let subtotalAmount = 0;
        const lines: Array<{
          productId: string;
          variantId: string | null;
          variantKey: string;
          productNameSnapshot: string;
          variantNameSnapshot: string | null;
          skuSnapshot: string | null;
          unitPriceSnapshot: number;
          quantityOrdered: number;
          lineTotalAmount: number;
        }> = [];

        for (const it of rawItems) {
          const productId = String(it?.productId ?? '').trim();
          const variantId = it?.variantId ? String(it.variantId).trim() : null;
          const variantKey = variantId || '__BASE__';
          const quantityOrdered = Math.floor(Number(it?.quantity ?? 0));
          const prod = prodMap.get(productId);
          if (!prod || prod.status !== 'active' || !Number.isFinite(quantityOrdered) || quantityOrdered <= 0) {
            return res.status(400).json({ ok: false, message: 'Produk pengadaan dan jumlah > 0 wajib valid.' });
          }

          const unitPrice =
            resolveProductTierWithContext({
              candidates: pricingCtx.candidates,
              policy: pricingCtx.policy,
              productId,
              variantId,
              priceType: 'hub',
              fallbackBasePrice: null,
              quantity: quantityOrdered,
              atIso: procNowIso,
            }) ?? 0;

          if (unitPrice <= 0) {
            return res.status(400).json({
              ok: false,
              message: `Harga beli khusus DGOINKS Hub (priceType: hub) untuk "${prod.name}" belum ditetapkan perusahaan. Silakan hubungi Admin.`,
            });
          }

          const lineTotal = unitPrice * quantityOrdered;
          subtotalAmount += lineTotal;
          const variant = variantId ? varMap.get(variantId) : null;
          lines.push({
            productId,
            variantId,
            variantKey,
            productNameSnapshot: prod.name,
            variantNameSnapshot: variant?.variantName ?? null,
            skuSnapshot: variant?.sku ?? prod.sku,
            unitPriceSnapshot: unitPrice,
            quantityOrdered,
            lineTotalAmount: lineTotal,
          });
        }

        const poId = crypto.randomUUID();
        const poNumber = generateOperationalCode('HPO', crypto.randomBytes(3).toString('hex'));
        const initialStatus = saveAsDraft ? 'DRAFT' : 'SUBMITTED';

        await db.transaction(async (tx) => {
          await tx.insert(hubProcurementOrders).values({
            id: poId,
            poNumber,
            hubPartnerId: ctx.hubPartnerId,
            hubUserId: ctx.userId,
            hubWarehouseId: ctx.hubWarehouseId,
            sourceType: 'hq',
            sourceWarehouseId: resolvedSourceWhId,
            sourcePartnerId: null,
            sourceSupplierId: null,
            sourceLabelSnapshot,
            status: initialStatus,
            adminApprovalRequired: true,
            paymentMethod,
            paymentTerms,
            paymentStatus: 'UNPAID',
            subtotalAmount,
            shippingCostAmount: 0,
            totalAmount: subtotalAmount,
            currency: 'IDR',
            notes,
          });

          for (const line of lines) {
            await tx.insert(hubProcurementItems).values({
              id: crypto.randomUUID(),
              procurementOrderId: poId,
              ...line,
            });
          }
        });

        await writeAuditLog(
          db,
          ctx.userId,
          saveAsDraft ? 'hub_procurement_draft_saved' : 'hub_procurement_submitted',
          'hub_procurement_orders',
          poId,
          {
            poNumber,
            sourceType: 'hq',
            sourceLabelSnapshot,
            status: initialStatus,
            totalAmount: subtotalAmount,
          }
        );

        if (!saveAsDraft) {
          await emitAdminNotification(db, {
            category: 'purchase_order',
            title: `Pengadaan Stok Hub Baru (${poNumber})`,
            message: `${ctx.hubName} mengajukan pengadaan stok senilai Rp ${subtotalAmount.toLocaleString('id-ID')} dari ${sourceLabelSnapshot}.`,
            severity: 'info',
            targetEntity: 'hub_procurement_orders',
            targetId: poId,
            createdByUserId: ctx.userId,
          });
        }

        return res.status(201).json({
          ok: true,
          id: poId,
          poNumber,
          status: initialStatus,
          totalAmount: subtotalAmount,
          message: saveAsDraft
            ? `Draft PO pengadaan ${poNumber} disimpan.`
            : `Pengadaan stok ${poNumber} dikirim ke Perusahaan Pusat dan menunggu tinjauan Admin.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membuat pesanan pengadaan stok.',
        });
      }
    }
  );

  app.patch(
    '/api/hub/procurement/:id',
    requireApprovedActiveHub(['stock_procurement', 'purchase_order_history']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const poId = String(req.params.id ?? '').trim();

      try {
        const poRows = await db
          .select()
          .from(hubProcurementOrders)
          .where(
            and(
              eq(hubProcurementOrders.id, poId),
              eq(hubProcurementOrders.hubPartnerId, ctx.hubPartnerId)
            )
          )
          .limit(1);
        if (poRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan pengadaan tidak ditemukan.' });
        }
        const po = poRows[0];
        const currentStatus = normalizeHubProcurementStatus(po.status);
        if (!['DRAFT', 'REVISION_REQUIRED'].includes(currentStatus)) {
          return res.status(400).json({
            ok: false,
            message: `PO berstatus "${currentStatus}" tidak dapat diubah. Hanya status DRAFT atau REVISION_REQUIRED yang dapat diperbarui.`,
          });
        }

        const paymentMethod = req.body?.paymentMethod
          ? String(req.body.paymentMethod).trim()
          : po.paymentMethod;
        const paymentTerms = req.body?.paymentTerms
          ? String(req.body.paymentTerms).trim()
          : po.paymentTerms;
        const notes = req.body?.notes !== undefined ? String(req.body.notes ?? '').trim() || null : po.notes;
        const shouldSubmit = Boolean(req.body?.submit);
        const rawItems = Array.isArray(req.body?.items) ? req.body.items : null;
        const nowIso = new Date().toISOString();

        let nextSubtotal = po.subtotalAmount;
        const newLines: Array<{
          productId: string;
          variantId: string | null;
          variantKey: string;
          productNameSnapshot: string;
          variantNameSnapshot: string | null;
          skuSnapshot: string | null;
          unitPriceSnapshot: number;
          quantityOrdered: number;
          lineTotalAmount: number;
        }> = [];

        if (rawItems) {
          if (rawItems.length === 0) {
            return res.status(400).json({ ok: false, message: 'Minimal 1 produk wajib diisi pada PO.' });
          }
          const prodIds = [...new Set<string>(rawItems.map((i: { productId?: unknown }) => String(i.productId ?? '')))];
          const [prodRows, varRows, pricingCtx] = await Promise.all([
            db.select().from(products).where(inArray(products.id, prodIds)),
            db.select().from(productVariants).where(inArray(productVariants.productId, prodIds)),
            loadActivePricingContext(db, prodIds, nowIso),
          ]);
          const prodMap = new Map(prodRows.map((p) => [p.id, p]));
          const varMap = new Map(varRows.map((v) => [v.id, v]));
          nextSubtotal = 0;

          for (const it of rawItems) {
            const productId = String(it?.productId ?? '').trim();
            const variantId = it?.variantId ? String(it.variantId).trim() : null;
            const variantKey = variantId || '__BASE__';
            const quantityOrdered = Math.floor(Number(it?.quantity ?? 0));
            const prod = prodMap.get(productId);
            if (!prod || prod.status !== 'active' || !Number.isFinite(quantityOrdered) || quantityOrdered <= 0) {
              return res.status(400).json({ ok: false, message: 'Produk pengadaan dan jumlah > 0 wajib valid.' });
            }
            const unitPrice =
              resolveProductTierWithContext({
                candidates: pricingCtx.candidates,
                policy: pricingCtx.policy,
                productId,
                variantId,
                priceType: 'hub',
                fallbackBasePrice: null,
                quantity: quantityOrdered,
                atIso: nowIso,
              }) ?? 0;
            if (unitPrice <= 0) {
              return res.status(400).json({
                ok: false,
                message: `Harga beli khusus DGOINKS Hub untuk "${prod.name}" belum ditetapkan perusahaan.`,
              });
            }
            const lineTotal = unitPrice * quantityOrdered;
            nextSubtotal += lineTotal;
            const variant = variantId ? varMap.get(variantId) : null;
            newLines.push({
              productId,
              variantId,
              variantKey,
              productNameSnapshot: prod.name,
              variantNameSnapshot: variant?.variantName ?? null,
              skuSnapshot: variant?.sku ?? prod.sku,
              unitPriceSnapshot: unitPrice,
              quantityOrdered,
              lineTotalAmount: lineTotal,
            });
          }
        }

        const nextStatus = shouldSubmit ? 'SUBMITTED' : currentStatus;
        await db.transaction(async (tx) => {
          if (rawItems) {
            await tx.delete(hubProcurementItems).where(eq(hubProcurementItems.procurementOrderId, poId));
            for (const line of newLines) {
              await tx.insert(hubProcurementItems).values({
                id: crypto.randomUUID(),
                procurementOrderId: poId,
                ...line,
              });
            }
          }
          await tx
            .update(hubProcurementOrders)
            .set({
              paymentMethod,
              paymentTerms,
              notes,
              subtotalAmount: nextSubtotal,
              totalAmount: nextSubtotal + (po.shippingCostAmount || 0),
              status: nextStatus,
              updatedAt: nowIso,
            })
            .where(eq(hubProcurementOrders.id, poId));
        });

        await writeAuditLog(db, ctx.userId, 'hub_procurement_updated', 'hub_procurement_orders', poId, {
          poNumber: po.poNumber,
          nextStatus,
          totalAmount: nextSubtotal,
        });

        return res.json({
          ok: true,
          status: nextStatus,
          totalAmount: nextSubtotal,
          message: shouldSubmit
            ? `PO ${po.poNumber} berhasil dikirim ulang ke Pusat.`
            : `PO ${po.poNumber} berhasil diperbarui.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui PO pengadaan Hub.',
        });
      }
    }
  );

  app.post(
    '/api/hub/procurement/:id/cancel',
    requireApprovedActiveHub('purchase_order_history'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const poId = String(req.params.id ?? '').trim();
      const reason = String(req.body?.reason ?? '').trim() || 'Dibatalkan oleh DGOINKS Hub';

      try {
        const poRows = await db
          .select()
          .from(hubProcurementOrders)
          .where(
            and(
              eq(hubProcurementOrders.id, poId),
              eq(hubProcurementOrders.hubPartnerId, ctx.hubPartnerId)
            )
          )
          .limit(1);
        if (poRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan pengadaan tidak ditemukan.' });
        }
        const po = poRows[0];
        const currentStatus = normalizeHubProcurementStatus(po.status);
        const cancellableBeforeShip = [
          'DRAFT',
          'SUBMITTED',
          'UNDER_REVIEW',
          'REVISION_REQUIRED',
          'APPROVED',
          'PAYMENT_PENDING',
          'PAYMENT_VERIFIED',
          'PROCESSING',
          'READY_TO_SHIP',
        ];
        if (!cancellableBeforeShip.includes(currentStatus)) {
          return res.status(400).json({
            ok: false,
            message: `PO berstatus "${currentStatus}" tidak dapat dibatalkan karena sudah dikirim atau selesai.`,
          });
        }

        await db
          .update(hubProcurementOrders)
          .set({
            status: 'CANCELLED',
            notes: reason,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(hubProcurementOrders.id, poId));

        await writeAuditLog(db, ctx.userId, 'hub_procurement_cancelled_by_hub', 'hub_procurement_orders', poId, {
          poNumber: po.poNumber,
          fromStatus: currentStatus,
          reason,
        });

        return res.json({
          ok: true,
          status: 'CANCELLED',
          message: `PO pengadaan ${po.poNumber} berhasil dibatalkan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal membatalkan PO pengadaan Hub.',
        });
      }
    }
  );

  app.patch(
    '/api/hub/procurement/:id/payment-reference',
    requireApprovedActiveHub(['stock_procurement', 'purchase_order_history']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const poId = String(req.params.id ?? '').trim();
      const paymentReference = String(req.body?.paymentReference ?? '').trim();

      if (paymentReference.length < 3) {
        return res.status(400).json({ ok: false, message: 'Masukkan nomor referensi pembayaran yang valid.' });
      }

      try {
        const poRows = await db
          .select()
          .from(hubProcurementOrders)
          .where(
            and(
              eq(hubProcurementOrders.id, poId),
              eq(hubProcurementOrders.hubPartnerId, ctx.hubPartnerId)
            )
          )
          .limit(1);
        if (poRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan pengadaan tidak ditemukan.' });
        }

        const extraNotes = req.body?.notes ? String(req.body.notes).trim() : null;
        await db
          .update(hubProcurementOrders)
          .set({
            paymentReference,
            paymentStatus: poRows[0].paymentStatus === 'PAID' ? 'PAID' : 'PENDING',
            ...(extraNotes ? { notes: extraNotes } : {}),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(hubProcurementOrders.id, poId));

        await emitAdminNotification(db, {
          category: 'purchase_order',
          title: `Bukti Bayar Pengadaan PO (${poRows[0].poNumber})`,
          message: `${ctx.hubName} mengirim referensi pembayaran pengadaan ${poRows[0].poNumber}: ${paymentReference}. Mohon verifikasi di Finance/Hub.`,
          severity: 'info',
          targetEntity: 'hub_procurement_orders',
          targetId: poId,
          createdByUserId: ctx.userId,
        }).catch(() => undefined);

        return res.json({ ok: true, message: 'Referensi pembayaran pengadaan tersimpan & dikirim ke Pusat.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan referensi pembayaran.',
        });
      }
    }
  );

  app.get(
    '/api/hub/goods-receipts',
    requireApprovedActiveHub('goods_receiving'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const receipts = await db
          .select()
          .from(hubGoodsReceipts)
          .where(eq(hubGoodsReceipts.hubPartnerId, ctx.hubPartnerId))
          .orderBy(desc(hubGoodsReceipts.createdAt));

        if (receipts.length === 0) return res.json({ ok: true, items: [] });

        const grnIds = receipts.map((r) => r.id);
        const itemRows = await db
          .select()
          .from(hubGoodsReceiptItems)
          .where(inArray(hubGoodsReceiptItems.goodsReceiptId, grnIds));
        const byGrn = new Map<string, typeof itemRows>();
        for (const it of itemRows) {
          const list = byGrn.get(it.goodsReceiptId) ?? [];
          list.push(it);
          byGrn.set(it.goodsReceiptId, list);
        }

        return res.json({
          ok: true,
          items: receipts.map((r) => ({ ...r, items: byGrn.get(r.id) ?? [] })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat riwayat penerimaan barang.',
        });
      }
    }
  );

  app.post(
    '/api/hub/goods-receipts',
    requireApprovedActiveHub('goods_receiving'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const procurementOrderId = req.body?.procurementOrderId
        ? String(req.body.procurementOrderId).trim()
        : null;
      const stockTransferId = req.body?.stockTransferId ? String(req.body.stockTransferId).trim() : null;
      const idempotencyKey = req.body?.idempotencyKey ? String(req.body.idempotencyKey).trim() : null;
      const notes = String(req.body?.notes ?? '').trim() || null;
      const rawLines = Array.isArray(req.body?.items) ? req.body.items : [];

      if ((!procurementOrderId && !stockTransferId) || rawLines.length === 0) {
        return res.status(400).json({
          ok: false,
          message: 'Pilih dokumen pengadaan/transfer yang telah dikirim dan isi detail barang diterima.',
        });
      }

      try {
        if (idempotencyKey) {
          const dup = await db
            .select()
            .from(hubGoodsReceipts)
            .where(eq(hubGoodsReceipts.idempotencyKey, idempotencyKey))
            .limit(1);
          if (dup.length > 0) {
            return res.json({
              ok: true,
              idempotentReplay: true,
              receipt: dup[0],
              message: `Penerimaan barang ${dup[0].receiptNumber} sudah tercatat sebelumnya.`,
            });
          }
        }

        let sourceLabel = 'Pengadaan Resmi DGOINKS';
        let poRow: typeof hubProcurementOrders.$inferSelect | null = null;
        let poItems: Array<typeof hubProcurementItems.$inferSelect> = [];

        if (procurementOrderId) {
          const rows = await db
            .select()
            .from(hubProcurementOrders)
            .where(
              and(
                eq(hubProcurementOrders.id, procurementOrderId),
                eq(hubProcurementOrders.hubPartnerId, ctx.hubPartnerId)
              )
            )
            .limit(1);
          if (rows.length === 0) {
            return res.status(404).json({ ok: false, message: 'Dokumen pengadaan Hub tidak ditemukan.' });
          }
          poRow = rows[0];
          const normalizedPoStatus = normalizeHubProcurementStatus(poRow.status);
          if (!['SHIPPED', 'PARTIALLY_RECEIVED'].includes(normalizedPoStatus)) {
            return res.status(400).json({
              ok: false,
              message: `Penerimaan barang hanya dapat dilakukan untuk pengadaan berstatus SHIPPED atau PARTIALLY_RECEIVED (status saat ini: ${normalizedPoStatus}).`,
            });
          }
          sourceLabel = poRow.sourceLabelSnapshot;
          poItems = await db
            .select()
            .from(hubProcurementItems)
            .where(eq(hubProcurementItems.procurementOrderId, poRow.id));
        }

        if (stockTransferId) {
          const trRows = await db
            .select()
            .from(stockTransfers)
            .where(
              and(
                eq(stockTransfers.id, stockTransferId),
                eq(stockTransfers.targetWarehouseId, ctx.hubWarehouseId)
              )
            )
            .limit(1);
          if (trRows.length === 0) {
            return res.status(404).json({ ok: false, message: 'Dokumen transfer stok ke Hub tidak ditemukan.' });
          }
          sourceLabel = `Transfer ${trRows[0].transferNumber}`;
        }

        const poItemMap = new Map(poItems.map((it) => [it.id, it]));
        const prodIds = [...new Set<string>(rawLines.map((l: { productId?: unknown }) => String(l.productId ?? '')))];
        const prodRows = await db.select().from(products).where(inArray(products.id, prodIds));
        const prodMap = new Map(prodRows.map((p) => [p.id, p]));

        let anyDiscrepancy = false;
        let totalReceivedAllLines = 0;
        const preparedLines: Array<{
          procurementItemId: string | null;
          productId: string;
          variantId: string | null;
          variantKey: string;
          productNameSnapshot: string;
          quantityExpected: number;
          quantityReceivedGood: number;
          quantityDamaged: number;
          discrepancyQty: number;
          conditionNotes: string | null;
          batchCode: string | null;
          expiryDate: string | null;
        }> = [];

        for (const l of rawLines) {
          const procurementItemId = l?.procurementItemId ? String(l.procurementItemId).trim() : null;
          const matchedPoItem = procurementItemId ? poItemMap.get(procurementItemId) : null;
          const productId = matchedPoItem?.productId ?? String(l?.productId ?? '').trim();
          const variantId = matchedPoItem ? matchedPoItem.variantId : l?.variantId ? String(l.variantId).trim() : null;
          const variantKey = variantId || '__BASE__';

          const ceilingQty = matchedPoItem
            ? matchedPoItem.quantityShipped > 0
              ? matchedPoItem.quantityShipped
              : matchedPoItem.quantityOrdered
            : Math.floor(Number(l?.quantityExpected ?? 0));
          const remainingExpected = matchedPoItem
            ? Math.max(0, ceilingQty - matchedPoItem.quantityReceived)
            : ceilingQty;

          const calc = computeGoodsReceiptLine({
            quantityExpected: remainingExpected,
            quantityReceivedGood: Number(l?.quantityReceivedGood ?? 0),
            quantityDamaged: Number(l?.quantityDamaged ?? 0),
          });
          if (!calc.valid) {
            return res.status(400).json({ ok: false, message: calc.error || 'Baris penerimaan tidak valid.' });
          }

          if (matchedPoItem && calc.quantityReceivedTotal > remainingExpected) {
            return res.status(400).json({
              ok: false,
              message: `Jumlah diterima (${calc.quantityReceivedTotal}) untuk "${matchedPoItem.productNameSnapshot}" melebihi sisa dikirim (${remainingExpected}).`,
            });
          }

          if (calc.hasDiscrepancy) anyDiscrepancy = true;
          totalReceivedAllLines += calc.quantityReceivedTotal;

          const prodName =
            matchedPoItem?.productNameSnapshot ?? prodMap.get(productId)?.name ?? 'Produk DGOINKS';

          preparedLines.push({
            procurementItemId,
            productId,
            variantId,
            variantKey,
            productNameSnapshot: prodName,
            quantityExpected: calc.quantityExpected,
            quantityReceivedGood: calc.quantityReceivedGood,
            quantityDamaged: calc.quantityDamaged,
            discrepancyQty: calc.discrepancyQty,
            conditionNotes: l?.conditionNotes ? String(l.conditionNotes).trim() : null,
            batchCode: l?.batchCode ? String(l.batchCode).trim() : matchedPoItem?.batchCode ?? null,
            expiryDate: l?.expiryDate ? String(l.expiryDate).trim() : matchedPoItem?.expiryDate ?? null,
          });
        }

        if (totalReceivedAllLines <= 0) {
          return res.status(400).json({
            ok: false,
            message: 'Total barang diterima (baik + rusak) harus lebih dari 0.',
          });
        }

        const grnId = crypto.randomUUID();
        const receiptNumber = generateOperationalCode('HGR', crypto.randomBytes(3).toString('hex'));
        const nowIso = new Date().toISOString();

        let updatedProcurementStatus: string | null = null;
        await db.transaction(async (tx) => {
          await tx.insert(hubGoodsReceipts).values({
            id: grnId,
            receiptNumber,
            idempotencyKey,
            hubPartnerId: ctx.hubPartnerId,
            hubWarehouseId: ctx.hubWarehouseId,
            procurementOrderId,
            stockTransferId,
            sourceLabel,
            status: anyDiscrepancy ? 'confirmed_with_discrepancy' : 'confirmed',
            hasDiscrepancy: anyDiscrepancy,
            discrepancyStatus: anyDiscrepancy ? 'pending_review' : 'none',
            receivedByUserId: ctx.userId,
            notes,
            receivedAt: nowIso,
          });

          for (const line of preparedLines) {
            await tx.insert(hubGoodsReceiptItems).values({
              id: crypto.randomUUID(),
              goodsReceiptId: grnId,
              procurementItemId: line.procurementItemId,
              productId: line.productId,
              variantId: line.variantId,
              variantKey: line.variantKey,
              productNameSnapshot: line.productNameSnapshot,
              quantityExpected: line.quantityExpected,
              quantityReceivedGood: line.quantityReceivedGood,
              quantityDamaged: line.quantityDamaged,
              discrepancyQty: line.discrepancyQty,
              conditionNotes: line.conditionNotes,
            });

            if (line.quantityReceivedGood > 0) {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: line.productId,
                variantId: line.variantId,
                warehouseId: ctx.hubWarehouseId,
                availableDelta: line.quantityReceivedGood,
              });

              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: line.productId,
                variantId: line.variantId,
                warehouseId: ctx.hubWarehouseId,
                movementType: 'purchase_receipt',
                quantityDelta: line.quantityReceivedGood,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'hub_goods_receipt',
                referenceId: grnId,
                stockOwnerType: 'hub',
                stockOwnerPartnerId: ctx.hubPartnerId,
                reason: `Penerimaan barang baik (${receiptNumber}) dari ${sourceLabel}`,
                actorUserId: ctx.userId,
              });
            }

            if (line.quantityDamaged > 0 || line.batchCode || line.expiryDate) {
              const existingExt = await tx
                .select()
                .from(hubStockExtensions)
                .where(
                  and(
                    eq(hubStockExtensions.warehouseId, ctx.hubWarehouseId),
                    eq(hubStockExtensions.productId, line.productId),
                    eq(hubStockExtensions.variantKey, line.variantKey)
                  )
                )
                .limit(1);

              if (existingExt.length > 0) {
                await tx
                  .update(hubStockExtensions)
                  .set({
                    quantityUnsellable: existingExt[0].quantityUnsellable + line.quantityDamaged,
                    batchCode: line.batchCode ?? existingExt[0].batchCode,
                    expiryDate: line.expiryDate ?? existingExt[0].expiryDate,
                    updatedByUserId: ctx.userId,
                    updatedAt: nowIso,
                  })
                  .where(eq(hubStockExtensions.id, existingExt[0].id));
              } else {
                await tx.insert(hubStockExtensions).values({
                  id: crypto.randomUUID(),
                  warehouseId: ctx.hubWarehouseId,
                  productId: line.productId,
                  variantId: line.variantId,
                  variantKey: line.variantKey,
                  quantityUnsellable: line.quantityDamaged,
                  minStockThreshold: 5,
                  batchCode: line.batchCode,
                  expiryDate: line.expiryDate,
                  updatedByUserId: ctx.userId,
                  updatedAt: nowIso,
                });
              }

              // Also ensure balance row exists if only damaged qty arrived
              if (line.quantityReceivedGood === 0) {
                await upsertBalanceAndSyncLegacyStock(tx, {
                  productId: line.productId,
                  variantId: line.variantId,
                  warehouseId: ctx.hubWarehouseId,
                  availableDelta: 0,
                });
              }
            }

            if (line.procurementItemId) {
              const existingPoItem = poItemMap.get(line.procurementItemId);
              if (existingPoItem) {
                await tx
                  .update(hubProcurementItems)
                  .set({
                    quantityReceived:
                      existingPoItem.quantityReceived +
                      line.quantityReceivedGood +
                      line.quantityDamaged,
                    batchCode: line.batchCode ?? existingPoItem.batchCode,
                    expiryDate: line.expiryDate ?? existingPoItem.expiryDate,
                  })
                  .where(eq(hubProcurementItems.id, line.procurementItemId));
              }
            }
          }

          if (poRow) {
            const refreshedItems = await tx
              .select()
              .from(hubProcurementItems)
              .where(eq(hubProcurementItems.procurementOrderId, poRow.id));
            const allFulfilled = refreshedItems.every(
              (ri) => ri.quantityReceived >= ri.quantityOrdered
            );
            const receivedQtyTotal = refreshedItems.reduce((s, ri) => s + ri.quantityReceived, 0);
            updatedProcurementStatus = allFulfilled ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
            await tx
              .update(hubProcurementOrders)
              .set({
                status: updatedProcurementStatus,
                receivedQtyTotal,
                updatedAt: nowIso,
              })
              .where(eq(hubProcurementOrders.id, poRow.id));
          }
        });

        await writeAuditLog(db, ctx.userId, 'hub_goods_received', 'hub_goods_receipts', grnId, {
          receiptNumber,
          procurementOrderId,
          anyDiscrepancy,
        });

        await emitAdminNotification(db, {
          category: anyDiscrepancy ? 'low_stock' : 'order',
          title: anyDiscrepancy
            ? `Selisih Penerimaan Barang Hub (${receiptNumber})`
            : `Barang Diterima Hub (${receiptNumber})`,
          message: anyDiscrepancy
            ? `${ctx.hubName} melaporkan selisih atau barang rusak pada penerimaan ${receiptNumber}.`
            : `${ctx.hubName} telah mengonfirmasi penerimaan stok ${receiptNumber} dalam kondisi baik.`,
          severity: anyDiscrepancy ? 'warning' : 'info',
          targetEntity: 'hub_goods_receipts',
          targetId: grnId,
          createdByUserId: ctx.userId,
        }).catch(() => undefined);

        if (ctx.userId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: ctx.userId,
            category: 'inventory',
            messageGroup: 'operational',
            notificationType: 'hub_goods_received',
            title: `Penerimaan Barang ${receiptNumber} Selesai`,
            message: anyDiscrepancy
              ? `Penerimaan ${receiptNumber} tercatat dengan selisih/rusak. Stok baik sudah masuk gudang Hub & laporan dikirim ke Pusat.`
              : `Penerimaan ${receiptNumber} berhasil dikonfirmasi. Saldo stok gudang ${ctx.hubName} telah bertambah.`,
            relatedEntityType: 'hub_goods_receipts',
            relatedRecordId: grnId,
            priority: anyDiscrepancy ? 'high' : 'normal',
            idempotencyKey: `hub_grn_done:${grnId}`,
          }).catch(() => undefined);
        }

        return res.status(201).json({
          ok: true,
          id: grnId,
          receiptNumber,
          hasDiscrepancy: anyDiscrepancy,
          procurementStatus: updatedProcurementStatus,
          message: anyDiscrepancy
            ? `Penerimaan ${receiptNumber} tercatat dengan selisih/rusak. Stok baik masuk ke inventaris Hub dan laporan selisih dikirim ke Admin.`
            : `Penerimaan ${receiptNumber} berhasil dikonfirmasi dan stok baik telah masuk ke inventaris Hub.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses penerimaan barang.',
        });
      }
    }
  );

  // ===========================================================================
  // 5. Incoming Orders, Dropship Fulfillment & Pickup Point
  // ===========================================================================
  async function loadHubScopedOrderIds(
    db: NonNullable<ReturnType<typeof getDb>>,
    ctx: HubRequestContext
  ): Promise<{
    orderRows: Array<typeof orders.$inferSelect>;
    dropshipOrderIds: Set<string>;
    itemsByOrder: Map<string, Array<typeof orderItems.$inferSelect & { productImageUrl?: string | null }>>;
    payByOrder: Map<string, typeof payments.$inferSelect>;
    fulByOrder: Map<string, Array<typeof fulfillments.$inferSelect>>;
    pickupByOrder: Map<string, typeof hubPickupRecords.$inferSelect>;
    historyByOrder: Map<string, Array<typeof orderStatusHistory.$inferSelect>>;
  }> {
    const [directOrders, whItemRows] = await Promise.all([
      db
        .select()
        .from(orders)
        .where(
          or(
            eq(orders.fulfillmentPartnerId, ctx.hubPartnerId),
            eq(orders.warehouseId, ctx.hubWarehouseId)
          )
        )
        .orderBy(desc(orders.createdAt)),
      db
        .select()
        .from(orderItems)
        .where(eq(orderItems.fulfillmentWarehouseId, ctx.hubWarehouseId)),
    ]);

    const dropshipOrderIds = new Set(
      whItemRows.filter((i) => i.fulfillmentSourceType === 'dropship_hub').map((i) => i.orderId)
    );
    const knownIds = new Set(directOrders.map((o) => o.id));
    const missingOrderIds = [...new Set(whItemRows.map((i) => i.orderId))].filter(
      (id) => !knownIds.has(id)
    );

    const extraOrders =
      missingOrderIds.length > 0
        ? await db.select().from(orders).where(inArray(orders.id, missingOrderIds))
        : [];
    const orderRows = [...directOrders, ...extraOrders].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );

    if (orderRows.length === 0) {
      return {
        orderRows: [],
        dropshipOrderIds,
        itemsByOrder: new Map(),
        payByOrder: new Map(),
        fulByOrder: new Map(),
        pickupByOrder: new Map(),
        historyByOrder: new Map(),
      };
    }

    const orderIds = orderRows.map((o) => o.id);
    const [allItems, payRows, fulRows, pickupRows, historyRows] = await Promise.all([
      db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
      db.select().from(payments).where(inArray(payments.orderId, orderIds)),
      db.select().from(fulfillments).where(inArray(fulfillments.orderId, orderIds)),
      db.select().from(hubPickupRecords).where(inArray(hubPickupRecords.orderId, orderIds)),
      db
        .select()
        .from(orderStatusHistory)
        .where(inArray(orderStatusHistory.orderId, orderIds))
        .orderBy(asc(orderStatusHistory.createdAt)),
    ]);

    const itemProductIds = Array.from(new Set(allItems.map((it) => it.productId).filter(Boolean)));
    const prodImages =
      itemProductIds.length > 0
        ? await db
            .select({ id: products.id, imageUrl: products.imageUrl })
            .from(products)
            .where(inArray(products.id, itemProductIds))
        : [];
    const prodImgMap = new Map(prodImages.map((p) => [p.id, p.imageUrl]));

    const itemsByOrder = new Map<
      string,
      Array<typeof orderItems.$inferSelect & { productImageUrl?: string | null }>
    >();
    for (const it of allItems) {
      const list = itemsByOrder.get(it.orderId) ?? [];
      list.push({ ...it, productImageUrl: prodImgMap.get(it.productId) ?? null });
      itemsByOrder.set(it.orderId, list);
    }
    const payByOrder = new Map(payRows.map((p) => [p.orderId, p]));
    const fulByOrder = new Map<string, Array<typeof fulfillments.$inferSelect>>();
    for (const f of fulRows) {
      const list = fulByOrder.get(f.orderId) ?? [];
      list.push(f);
      fulByOrder.set(f.orderId, list);
    }
    const pickupByOrder = new Map(pickupRows.map((p) => [p.orderId, p]));
    const historyByOrder = new Map<string, Array<typeof orderStatusHistory.$inferSelect>>();
    for (const h of historyRows) {
      const list = historyByOrder.get(h.orderId) ?? [];
      list.push(h);
      historyByOrder.set(h.orderId, list);
    }

    return {
      orderRows,
      dropshipOrderIds,
      itemsByOrder,
      payByOrder,
      fulByOrder,
      pickupByOrder,
      historyByOrder,
    };
  }

  function sanitizeOrderForHub(
    order: typeof orders.$inferSelect,
    items: Array<typeof orderItems.$inferSelect & { productImageUrl?: string | null }>,
    pay: typeof payments.$inferSelect | null,
    ful: Array<typeof fulfillments.$inferSelect>,
    pickup: typeof hubPickupRecords.$inferSelect | null,
    hubWarehouseId: string,
    isDropshipOrder: boolean,
    statusHistory: Array<typeof orderStatusHistory.$inferSelect> = []
  ) {
    let shippingSnapshot = null;
    try {
      shippingSnapshot = order.shippingSnapshotJson ? JSON.parse(order.shippingSnapshotJson) : null;
    } catch {
      shippingSnapshot = null;
    }

    // Hub NEVER sees private reseller margin / selling profit!
    const redactedOrder = redactResellerPrivateFinancials(order);
    const scopedItems = items
      .filter(
        (it) => !it.fulfillmentWarehouseId || it.fulfillmentWarehouseId === hubWarehouseId || order.warehouseId === hubWarehouseId
      )
      .map((it) => {
        const cleanItem = { ...it } as Record<string, unknown>;
        delete cleanItem.estimatedGrossProfit;
        delete cleanItem.actualSellingPriceSnapshot;
        return cleanItem;
      });

    return {
      ...redactedOrder,
      isDropshipOrder,
      dropshipStatus: isDropshipOrder
        ? mapOrderStatusToHubDropshipStatus(order.orderStatus, order.fulfillmentStatus)
        : null,
      shippingSnapshot,
      items: scopedItems,
      payment: pay
        ? {
            id: pay.id,
            paymentMethod: pay.paymentMethod,
            paymentStatus: pay.paymentStatus,
            paymentReference: pay.paymentReference,
            amountPaid: pay.amountPaid,
            paidAt: pay.paidAt,
            recipientType: pay.recipientType,
            recipientPartnerId: pay.recipientPartnerId,
            recipientLabelSnapshot: pay.recipientLabelSnapshot,
            recipientBankName: pay.recipientBankName,
            recipientAccountNumber: pay.recipientAccountNumber,
            recipientAccountHolder: pay.recipientAccountHolder,
            recipientQrisMerchantId: pay.recipientQrisMerchantId,
            recipientQrisImageUrl: pay.recipientQrisImageUrl,
            proofImageUrl: pay.proofImageUrl,
            proofNotes: pay.proofNotes,
            verifiedByUserId: pay.verifiedByUserId,
            verifiedAt: pay.verifiedAt,
            rejectedByUserId: pay.rejectedByUserId,
            rejectedReason: pay.rejectedReason,
            expiresAt: pay.expiresAt,
          }
        : null,
      fulfillments: ful.filter((f) => f.warehouseId === hubWarehouseId || !isDropshipOrder),
      pickupRecord: pickup,
      statusHistory,
    };
  }

  app.get(
    '/api/hub/orders',
    requireApprovedActiveHub('incoming_orders'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const [{ orderRows, dropshipOrderIds, itemsByOrder, payByOrder, fulByOrder, pickupByOrder, historyByOrder }, resellerPos] =
          await Promise.all([
            loadHubScopedOrderIds(db, ctx),
            db
              .select()
              .from(resellerStockOrders)
              .where(
                or(
                  eq(resellerStockOrders.sourcePartnerId, ctx.hubPartnerId),
                  eq(resellerStockOrders.sourceWarehouseId, ctx.hubWarehouseId)
                )
              )
              .orderBy(desc(resellerStockOrders.createdAt)),
          ]);

        const items = orderRows.map((o) =>
          sanitizeOrderForHub(
            o,
            itemsByOrder.get(o.id) ?? [],
            payByOrder.get(o.id) ?? null,
            fulByOrder.get(o.id) ?? [],
            pickupByOrder.get(o.id) ?? null,
            ctx.hubWarehouseId,
            dropshipOrderIds.has(o.id) || o.fulfillmentMode === 'dropship_hub',
            historyByOrder.get(o.id) ?? []
          )
        );

        let resellerPoItemsMap = new Map<string, Array<typeof resellerStockOrderItems.$inferSelect>>();
        if (resellerPos.length > 0) {
          const rpoItems = await db
            .select()
            .from(resellerStockOrderItems)
            .where(inArray(resellerStockOrderItems.stockOrderId, resellerPos.map((p) => p.id)));
          for (const it of rpoItems) {
            const list = resellerPoItemsMap.get(it.stockOrderId) ?? [];
            list.push(it);
            resellerPoItemsMap.set(it.stockOrderId, list);
          }
        }

        return res.json({
          ok: true,
          items,
          resellerStockOrders: resellerPos.map((po) => ({
            ...po,
            items: resellerPoItemsMap.get(po.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat pesanan masuk Hub.',
        });
      }
    }
  );

  app.patch(
    '/api/hub/orders/:id/status',
    requireApprovedActiveHub(['incoming_orders', 'delivery_orders']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const orderId = String(req.params.id ?? '').trim();
      const nextStatus = String(req.body?.status ?? '').trim() as OrderStatus | 'packed';
      const courierName = req.body?.courierName ? String(req.body.courierName).trim() : null;
      const trackingNumber = req.body?.trackingNumber ? String(req.body.trackingNumber).trim() : null;
      const deliveryProofUrl = req.body?.deliveryProofUrl ? String(req.body.deliveryProofUrl).trim() : null;
      const deliveryProofNotes = req.body?.deliveryProofNotes ? String(req.body.deliveryProofNotes).trim() : null;
      const rawNotes = req.body?.notes ? String(req.body.notes).trim() : null;
      const combinedNotes = [
        rawNotes,
        deliveryProofNotes ? `Bukti Serah Terima: ${deliveryProofNotes}` : null,
        deliveryProofUrl ? `URL Bukti: ${deliveryProofUrl}` : null,
      ]
        .filter(Boolean)
        .join(' | ') || null;

      if (!['processing', 'packed', 'shipped', 'completed', 'cancelled'].includes(nextStatus)) {
        return res.status(400).json({ ok: false, message: 'Status pesanan Hub tidak valid.' });
      }

      try {
        const [orderRows, itemRows, payRows] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
          db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
          db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1),
        ]);
        if (orderRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan tidak ditemukan.' });
        }
        const order = orderRows[0];
        if (order.fulfillmentPartnerId !== ctx.hubPartnerId && order.warehouseId !== ctx.hubWarehouseId) {
          return res.status(403).json({ ok: false, message: 'Anda tidak berwenang mengelola pesanan Hub lain.' });
        }
        const pay = payRows[0] ?? null;
        if (
          ['shipped', 'completed'].includes(nextStatus) &&
          pay &&
          pay.paymentMethod !== 'cod' &&
          pay.paymentStatus !== 'paid'
        ) {
          return res.status(400).json({
            ok: false,
            message: 'Pembayaran harus terverifikasi PAID sebelum pesanan dikirim atau diselesaikan.',
          });
        }

        const nowIso = new Date().toISOString();
        const wasReserved = isStockReservedStatus(order.orderStatus as OrderStatus);

        await db.transaction(async (tx) => {
          await tx
            .update(orders)
            .set({
              orderStatus: nextStatus,
              fulfillmentStatus: nextStatus,
              ...(courierName ? { deliveryCourier: courierName } : {}),
              ...(trackingNumber ? { deliveryTrackingNumber: trackingNumber } : {}),
              ...(nextStatus === 'shipped' ? { shippedAt: order.shippedAt ?? nowIso } : {}),
              ...(nextStatus === 'completed' ? { deliveredAt: order.deliveredAt ?? nowIso } : {}),
              updatedAt: nowIso,
            })
            .where(eq(orders.id, orderId));

          const existingFul = await tx
            .select({ id: fulfillments.id })
            .from(fulfillments)
            .where(and(eq(fulfillments.orderId, orderId), eq(fulfillments.warehouseId, ctx.hubWarehouseId)))
            .limit(1);

          if (existingFul.length > 0) {
            await tx
              .update(fulfillments)
              .set({
                status: nextStatus,
                courierName: courierName ?? undefined,
                trackingNumber: trackingNumber ?? undefined,
                packedByUserId: nextStatus === 'packed' ? ctx.userId : undefined,
                dispatchedAt: nextStatus === 'shipped' ? nowIso : undefined,
                deliveredAt: nextStatus === 'completed' ? nowIso : undefined,
                notes: combinedNotes ?? undefined,
                updatedAt: nowIso,
              })
              .where(eq(fulfillments.id, existingFul[0].id));
          } else {
            await tx.insert(fulfillments).values({
              id: crypto.randomUUID(),
              fulfillmentNumber: generateOperationalCode('FUL', crypto.randomBytes(3).toString('hex')),
              orderId,
              warehouseId: ctx.hubWarehouseId,
              status: nextStatus,
              courierName,
              trackingNumber,
              packedByUserId: nextStatus === 'packed' ? ctx.userId : null,
              dispatchedAt: nextStatus === 'shipped' ? nowIso : null,
              deliveredAt: nextStatus === 'completed' ? nowIso : null,
              notes: combinedNotes,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId,
            fromStatus: order.orderStatus,
            toStatus: nextStatus,
            changedByUserId: ctx.userId,
            reason: combinedNotes || `Diperbarui oleh ${ctx.hubName}`,
          });

          if (wasReserved && nextStatus === 'cancelled') {
            await releaseOrderStockReservationsTx(tx, {
              orderId,
              orderNumber: order.orderNumber,
              fallbackWarehouseId: ctx.hubWarehouseId,
              items: itemRows,
              actorUserId: ctx.userId,
              reason: `Pesanan ${order.orderNumber} dibatalkan oleh ${ctx.hubName}`,
            });
          } else if (wasReserved && (nextStatus === 'shipped' || nextStatus === 'completed')) {
            await commitOrderStockReservationsTx(tx, {
              orderId,
              fallbackWarehouseId: ctx.hubWarehouseId,
              items: itemRows,
            });
          }
        });

        if (nextStatus === 'completed') {
          await autoApproveCommissionOnOrderDelivered(db, orderId, ctx.userId);
        } else if (nextStatus === 'cancelled') {
          await cancelOrReverseOrderCommissions(
            db,
            orderId,
            ctx.userId,
            combinedNotes || `Pesanan ${order.orderNumber} dibatalkan oleh ${ctx.hubName}`
          );
        }

        if (order.buyerUserId) {
          const statusTitleMap: Record<string, string> = {
            processing: `Pesanan ${order.orderNumber} Diproses Hub`,
            packed: `Pesanan ${order.orderNumber} Sedang Dikemas`,
            shipped: `Pesanan ${order.orderNumber} Dalam Pengiriman`,
            completed: `Pesanan ${order.orderNumber} Selesai Terkirim`,
            cancelled: `Pesanan ${order.orderNumber} Dibatalkan`,
          };
          const trackingText =
            courierName || trackingNumber
              ? ` (${courierName || 'Kurir Hub'}${trackingNumber ? ` · Resi ${trackingNumber}` : ''})`
              : '';
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'order',
            messageGroup: 'transactional',
            notificationType: `order_delivery_${nextStatus}`,
            title: statusTitleMap[nextStatus] || `Pengiriman ${order.orderNumber} Diperbarui`,
            message: `${ctx.hubName} memperbarui status pesanan ${order.orderNumber} menjadi ${nextStatus}${trackingText}.`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: nextStatus === 'shipped' || nextStatus === 'completed' ? 'high' : 'normal',
            idempotencyKey: `hub_order_ship:${orderId}:${nextStatus}:${nowIso.slice(0, 16)}`,
          }).catch(() => undefined);
        }

        await writeAuditLog(db, ctx.userId, 'hub_order_status_updated', 'orders', orderId, {
          orderNumber: order.orderNumber,
          nextStatus,
          courierName,
          trackingNumber,
          deliveryProofUrl,
          deliveryProofNotes,
        });

        return res.json({
          ok: true,
          orderStatus: nextStatus,
          message: `Status pesanan ${order.orderNumber} diperbarui menjadi "${nextStatus}".`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui status pesanan.',
        });
      }
    }
  );

  app.patch(
    '/api/hub/reseller-stock-orders/:id/status',
    requireApprovedActiveHub('incoming_orders'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      if (!ctx.hubProfile.resellerStockSaleEnabled) {
        return res.status(403).json({
          ok: false,
          message: 'Penjualan stok ke reseller tidak aktif pada Hub ini.',
        });
      }

      const poId = String(req.params.id ?? '').trim();
      const nextStatus = String(req.body?.status ?? '').trim();
      const courierName = req.body?.courierName ? String(req.body.courierName).trim() : null;
      const trackingNumber = req.body?.trackingNumber ? String(req.body.trackingNumber).trim() : null;

      if (!['paid_verified', 'dispatched', 'cancelled'].includes(nextStatus)) {
        return res.status(400).json({ ok: false, message: 'Status PO reseller tidak valid.' });
      }

      try {
        const rows = await db
          .select()
          .from(resellerStockOrders)
          .where(eq(resellerStockOrders.id, poId))
          .limit(1);
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: 'PO stok reseller tidak ditemukan.' });
        }
        const po = rows[0];
        if (po.sourcePartnerId !== ctx.hubPartnerId && po.sourceWarehouseId !== ctx.hubWarehouseId) {
          return res.status(403).json({ ok: false, message: 'PO stok ini bukan milik DGOINKS Hub Anda.' });
        }
        if (po.status === 'received' || po.status === 'cancelled') {
          return res.status(400).json({
            ok: false,
            message: `PO dalam status "${po.status}" tidak dapat diubah lagi.`,
          });
        }

        const poItems = await db
          .select()
          .from(resellerStockOrderItems)
          .where(eq(resellerStockOrderItems.stockOrderId, poId));
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          if (nextStatus === 'paid_verified') {
            await tx
              .update(resellerStockOrders)
              .set({ status: 'paid_verified', paymentStatus: 'paid', paidAt: nowIso, updatedAt: nowIso })
              .where(eq(resellerStockOrders.id, poId));
          } else if (nextStatus === 'dispatched') {
            if (po.paymentStatus !== 'paid') {
              throw new Error('Pembayaran PO harus diverifikasi PAID sebelum dikirim oleh Hub.');
            }
            await tx
              .update(resellerStockOrders)
              .set({
                status: 'dispatched',
                courierName: courierName ?? po.courierName,
                trackingNumber: trackingNumber ?? po.trackingNumber,
                dispatchedAt: nowIso,
                updatedAt: nowIso,
              })
              .where(eq(resellerStockOrders.id, poId));
          } else if (nextStatus === 'cancelled') {
            for (const item of poItems) {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: po.sourceWarehouseId,
                availableDelta: item.quantityOrdered,
                reservedDelta: -item.quantityOrdered,
                outgoingDelta: -item.quantityOrdered,
              });
              await upsertBalanceAndSyncLegacyStock(tx, {
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: po.targetResellerWarehouseId,
                incomingDelta: -item.quantityOrdered,
              });
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: po.sourceWarehouseId,
                movementType: 'adjustment_increase',
                quantityDelta: item.quantityOrdered,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'reseller_stock_po',
                referenceId: poId,
                stockOwnerType: 'hub',
                stockOwnerPartnerId: ctx.hubPartnerId,
                reason: `Pelepasan reservasi PO stok ${po.poNumber} dibatalkan Hub`,
                actorUserId: ctx.userId,
              });
            }
            await tx
              .update(resellerStockOrders)
              .set({ status: 'cancelled', updatedAt: nowIso })
              .where(eq(resellerStockOrders.id, poId));
          }
        });

        await writeAuditLog(db, ctx.userId, `hub_reseller_stock_po_${nextStatus}`, 'reseller_stock_orders', poId, {
          poNumber: po.poNumber,
          courierName,
          trackingNumber,
        });

        await createAndQueueBusinessNotification(db, {
          recipientUserId: po.resellerUserId,
          category: 'order',
          messageGroup: 'operational',
          notificationType: `reseller_po_${nextStatus}`,
          title: `PO Stok ${po.poNumber}: ${nextStatus.toUpperCase()}`,
          message:
            nextStatus === 'dispatched'
              ? `PO ${po.poNumber} telah dikirim dari ${ctx.hubName}. Konfirmasi penerimaan barang untuk memasukkan stok ke Own Stock Anda.`
              : `PO Stok ${po.poNumber} diperbarui menjadi ${nextStatus} oleh ${ctx.hubName}.`,
          relatedEntityType: 'reseller_stock_orders',
          relatedRecordId: poId,
        });

        return res.json({
          ok: true,
          message: `PO Stok ${po.poNumber} diperbarui ke "${nextStatus}".`,
        });
      } catch (err) {
        return res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui PO stok reseller.',
        });
      }
    }
  );

  app.get(
    '/api/hub/dropship-orders',
    requireApprovedActiveHub('delivery_orders'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      if (!ctx.hubProfile.dropshipEnabled) {
        return res.status(403).json({
          ok: false,
          message: 'Layanan Pengiriman / Dropship dinonaktifkan untuk DGOINKS Hub ini oleh Administrator.',
        });
      }

      try {
        const { orderRows, dropshipOrderIds, itemsByOrder, payByOrder, fulByOrder, pickupByOrder } =
          await loadHubScopedOrderIds(db, ctx);

        const dropshipOnly = orderRows
          .filter((o) => dropshipOrderIds.has(o.id) || o.fulfillmentMode === 'dropship_hub')
          .map((o) =>
            sanitizeOrderForHub(
              o,
              itemsByOrder.get(o.id) ?? [],
              payByOrder.get(o.id) ?? null,
              fulByOrder.get(o.id) ?? [],
              pickupByOrder.get(o.id) ?? null,
              ctx.hubWarehouseId,
              true
            )
          );

        return res.json({ ok: true, items: dropshipOnly });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat pesanan pengiriman Hub.',
        });
      }
    }
  );

  app.patch(
    '/api/hub/dropship-orders/:id/status',
    requireApprovedActiveHub('delivery_orders'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      if (!ctx.hubProfile.dropshipEnabled) {
        return res.status(403).json({
          ok: false,
          message: 'Layanan Pengiriman / Dropship dinonaktifkan oleh Administrator untuk Hub ini.',
        });
      }

      const orderId = String(req.params.id ?? '').trim();
      const nextStatus = String(req.body?.status ?? '').trim().toUpperCase() as HubDropshipStatus;
      const courierName = req.body?.courierName ? String(req.body.courierName).trim() : null;
      const trackingNumber = req.body?.trackingNumber ? String(req.body.trackingNumber).trim() : null;
      const deliveryProofUrl = req.body?.deliveryProofUrl ? String(req.body.deliveryProofUrl).trim() : null;
      const deliveryProofNotes = req.body?.deliveryProofNotes ? String(req.body.deliveryProofNotes).trim() : null;
      const rawNote = req.body?.notes ? String(req.body.notes).trim() : null;
      const exceptionNote = [
        rawNote,
        deliveryProofNotes ? `Bukti Serah Terima: ${deliveryProofNotes}` : null,
        deliveryProofUrl ? `URL Bukti: ${deliveryProofUrl}` : null,
      ]
        .filter(Boolean)
        .join(' | ') || null;

      try {
        const [orderRows, itemRows, payRows] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
          db
            .select()
            .from(orderItems)
            .where(
              and(
                eq(orderItems.orderId, orderId),
                eq(orderItems.fulfillmentWarehouseId, ctx.hubWarehouseId)
              )
            ),
          db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1),
        ]);

        if (orderRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan pengiriman tidak ditemukan.' });
        }
        const order = orderRows[0];
        const belongsToHub =
          order.fulfillmentPartnerId === ctx.hubPartnerId ||
          order.warehouseId === ctx.hubWarehouseId ||
          itemRows.some((it) => it.fulfillmentSourceType === 'dropship_hub');

        if (!belongsToHub) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak memiliki akses ke pesanan milik Hub lain.',
          });
        }

        const currentDropshipStatus = mapOrderStatusToHubDropshipStatus(
          order.orderStatus,
          order.fulfillmentStatus
        );
        if (!canTransitionHubDropshipStatus(currentDropshipStatus, nextStatus)) {
          return res.status(400).json({
            ok: false,
            message: `Transisi status dari "${currentDropshipStatus}" ke "${nextStatus}" tidak diizinkan.`,
          });
        }

        const pay = payRows[0] ?? null;
        const dispatchCheck = canDispatchDropshipOrder({
          nextStatus,
          paymentStatus: pay?.paymentStatus,
        });
        if (!dispatchCheck.allowed) {
          return res.status(400).json({ ok: false, message: dispatchCheck.reason });
        }

        const nextOrderStatus = mapHubDropshipStatusToOrderStatus(nextStatus);
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          await tx
            .update(orders)
            .set({
              orderStatus: nextOrderStatus,
              fulfillmentStatus: nextStatus,
              ...(courierName ? { deliveryCourier: courierName } : {}),
              ...(trackingNumber ? { deliveryTrackingNumber: trackingNumber } : {}),
              ...(nextStatus === 'SHIPPED' ? { shippedAt: order.shippedAt ?? nowIso } : {}),
              ...(nextStatus === 'DELIVERED' ? { deliveredAt: order.deliveredAt ?? nowIso } : {}),
              updatedAt: nowIso,
            })
            .where(eq(orders.id, orderId));

          const existingFul = await tx
            .select({ id: fulfillments.id })
            .from(fulfillments)
            .where(and(eq(fulfillments.orderId, orderId), eq(fulfillments.warehouseId, ctx.hubWarehouseId)))
            .limit(1);

          if (existingFul.length > 0) {
            await tx
              .update(fulfillments)
              .set({
                status: nextStatus.toLowerCase(),
                courierName: courierName ?? undefined,
                trackingNumber: trackingNumber ?? undefined,
                packedByUserId: nextStatus === 'PACKING' || nextStatus === 'READY_TO_SHIP' ? ctx.userId : undefined,
                dispatchedAt: nextStatus === 'SHIPPED' ? nowIso : undefined,
                deliveredAt: nextStatus === 'DELIVERED' ? nowIso : undefined,
                notes: exceptionNote ?? undefined,
                updatedAt: nowIso,
              })
              .where(eq(fulfillments.id, existingFul[0].id));
          } else {
            await tx.insert(fulfillments).values({
              id: crypto.randomUUID(),
              fulfillmentNumber: generateOperationalCode('FUL', crypto.randomBytes(3).toString('hex')),
              orderId,
              warehouseId: ctx.hubWarehouseId,
              status: nextStatus.toLowerCase(),
              courierName,
              trackingNumber,
              packedByUserId: nextStatus === 'PACKING' || nextStatus === 'READY_TO_SHIP' ? ctx.userId : null,
              dispatchedAt: nextStatus === 'SHIPPED' ? nowIso : null,
              deliveredAt: nextStatus === 'DELIVERED' ? nowIso : null,
              notes: exceptionNote,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId,
            fromStatus: order.orderStatus,
            toStatus: nextOrderStatus,
            changedByUserId: ctx.userId,
            reason:
              exceptionNote ||
              `Pengiriman Hub (${ctx.hubName}): ${currentDropshipStatus} -> ${nextStatus}`,
          });

          const hubItems = itemRows.length > 0 ? itemRows : await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
          const wasReserved = isStockReservedStatus(order.orderStatus as OrderStatus);

          if (wasReserved && nextStatus === 'CANCELLED') {
            await releaseOrderStockReservationsTx(tx, {
              orderId,
              orderNumber: order.orderNumber,
              fallbackWarehouseId: ctx.hubWarehouseId,
              items: hubItems,
              actorUserId: ctx.userId,
              reason: `Pembatalan Pengiriman Hub ${order.orderNumber}`,
            });
          } else if (wasReserved && (nextStatus === 'SHIPPED' || nextStatus === 'DELIVERED')) {
            await commitOrderStockReservationsTx(tx, {
              orderId,
              fallbackWarehouseId: ctx.hubWarehouseId,
              items: hubItems,
            });
          }
        });

        if (nextStatus === 'DELIVERED') {
          await autoApproveCommissionOnOrderDelivered(db, orderId, ctx.userId);
        } else if (nextStatus === 'CANCELLED') {
          await cancelOrReverseOrderCommissions(
            db,
            orderId,
            ctx.userId,
            exceptionNote || `Pembatalan pesanan Hub ${order.orderNumber}`
          );
        }

        await writeAuditLog(db, ctx.userId, 'hub_dropship_status_updated', 'orders', orderId, {
          orderNumber: order.orderNumber,
          fromStatus: currentDropshipStatus,
          toStatus: nextStatus,
          courierName,
          trackingNumber,
          deliveryProofUrl,
          deliveryProofNotes,
        });

        if (order.buyerUserId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'order',
            messageGroup: 'transactional',
            notificationType: `hub_delivery_${nextStatus.toLowerCase()}`,
            title: `Pengiriman ${order.orderNumber}: ${nextStatus}`,
            message: trackingNumber
              ? `Pesanan Anda (${order.orderNumber}) diperbarui ke ${nextStatus} (${courierName || 'Kurir'} • Resi: ${trackingNumber}).`
              : `Pesanan Anda (${order.orderNumber}) diperbarui ke ${nextStatus} oleh ${ctx.hubName}.`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: nextStatus === 'SHIPPED' || nextStatus === 'DELIVERED' ? 'high' : 'normal',
            idempotencyKey: `hub_buyer_delivery:${orderId}:${nextStatus}`,
          }).catch(() => undefined);
        }

        if (order.resellerPartnerId) {
          const rPartner = await db
            .select({ userId: partnerProfiles.userId })
            .from(partnerProfiles)
            .where(eq(partnerProfiles.id, order.resellerPartnerId))
            .limit(1);
          if (rPartner[0]?.userId) {
            await createAndQueueBusinessNotification(db, {
              recipientUserId: rPartner[0].userId,
              category: 'order',
              messageGroup: 'operational',
              notificationType: `hub_dropship_${nextStatus.toLowerCase()}`,
              title: `Dropship ${order.orderNumber}: ${nextStatus}`,
              message: trackingNumber
                ? `Pesanan Dropship ${order.orderNumber} diperbarui ke ${nextStatus} (${courierName || 'Kurir'} • Resi: ${trackingNumber}).`
                : `Pesanan Dropship ${order.orderNumber} diperbarui ke ${nextStatus} oleh ${ctx.hubName}.`,
              relatedEntityType: 'orders',
              relatedRecordId: orderId,
              idempotencyKey: `hub_dropship:${orderId}:${nextStatus}`,
            });
          }
        }

        return res.json({
          ok: true,
          dropshipStatus: nextStatus,
          orderStatus: nextOrderStatus,
          message: `Status Dropship ${order.orderNumber} diperbarui ke ${nextStatus}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui status Dropship Hub.',
        });
      }
    }
  );

  app.get(
    '/api/hub/pickups',
    requireApprovedActiveHub('pickup_point'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      if (!ctx.hubProfile.pickupEnabled) {
        return res.status(403).json({
          ok: false,
          message: 'Layanan Pickup Point dinonaktifkan untuk Hub ini oleh Administrator.',
        });
      }

      try {
        const { orderRows, itemsByOrder, payByOrder, pickupByOrder } = await loadHubScopedOrderIds(
          db,
          ctx
        );

        const pickupOrders = orderRows.filter((o) => {
          if (o.orderChannel === 'hub_pickup' || pickupByOrder.has(o.id)) return true;
          try {
            const snap = o.shippingSnapshotJson ? JSON.parse(o.shippingSnapshotJson) : null;
            return snap?.deliveryMode === 'pickup';
          } catch {
            return false;
          }
        });

        const enriched = await Promise.all(
          pickupOrders.map(async (o) => {
            const pr = pickupByOrder.get(o.id) ?? null;
            const qrSvg = pr
              ? await QRCode.toString(pr.qrPayload, { type: 'svg', margin: 1, width: 140 }).catch(
                  () => null
                )
              : null;
            const pay = payByOrder.get(o.id) ?? null;
            return {
              orderId: o.id,
              orderNumber: o.orderNumber,
              buyerName: o.guestName || 'Pelanggan Member',
              buyerPhone: o.guestPhone || '-',
              orderStatus: o.orderStatus,
              totalAmount: o.totalAmount,
              currency: o.currency,
              paymentStatus: pay?.paymentStatus ?? 'unpaid',
              items: (itemsByOrder.get(o.id) ?? []).map((it) => ({
                productNameSnapshot: it.productNameSnapshot,
                variantNameSnapshot: it.variantNameSnapshot,
                quantity: it.quantity,
              })),
              pickup: pr ? { ...pr, qrSvg } : null,
              createdAt: o.createdAt,
            };
          })
        );

        return res.json({ ok: true, items: enriched });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat antrean Pickup Point.',
        });
      }
    }
  );

  app.post(
    '/api/hub/pickups/:orderId/ready',
    requireApprovedActiveHub('pickup_point'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      if (!ctx.hubProfile.pickupEnabled) {
        return res.status(403).json({ ok: false, message: 'Layanan Pickup Point dinonaktifkan.' });
      }

      const orderId = String(req.params.orderId ?? '').trim();

      try {
        const [orderRows, payRows, existingPickups] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
          db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1),
          db.select().from(hubPickupRecords).where(eq(hubPickupRecords.orderId, orderId)).limit(1),
        ]);

        if (orderRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan Pickup tidak ditemukan.' });
        }
        const order = orderRows[0];
        if (order.fulfillmentPartnerId !== ctx.hubPartnerId && order.warehouseId !== ctx.hubWarehouseId) {
          return res.status(403).json({ ok: false, message: 'Pesanan ini tidak dialokasikan ke Hub Anda.' });
        }

        const pay = payRows[0];
        if (pay && pay.paymentMethod !== 'cod' && pay.paymentStatus !== 'paid') {
          return res.status(400).json({
            ok: false,
            message: 'Pembayaran pesanan Pickup harus terverifikasi PAID sebelum siap diambil.',
          });
        }

        const nowIso = new Date().toISOString();
        let pickupRecord = existingPickups[0] ?? null;

        if (!pickupRecord) {
          const pickupCode = formatHubPickupCode(crypto.randomBytes(4).toString('hex'));
          const qrPayload = buildHubPickupQrPayload({
            pickupCode,
            orderNumber: order.orderNumber,
            hubCode: ctx.hubCode,
          });
          const id = crypto.randomUUID();
          await db.insert(hubPickupRecords).values({
            id,
            orderId,
            hubPartnerId: ctx.hubPartnerId,
            warehouseId: ctx.hubWarehouseId,
            pickupCode,
            qrPayload,
            status: 'READY_FOR_PICKUP',
            readyAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          const inserted = await db.select().from(hubPickupRecords).where(eq(hubPickupRecords.id, id)).limit(1);
          pickupRecord = inserted[0];
        } else {
          if (!canTransitionHubPickupStatus(pickupRecord.status as any, 'READY_FOR_PICKUP')) {
            return res.status(400).json({
              ok: false,
              message: `Status Pickup "${pickupRecord.status}" tidak dapat diubah menjadi READY_FOR_PICKUP.`,
            });
          }
          await db
            .update(hubPickupRecords)
            .set({ status: 'READY_FOR_PICKUP', readyAt: nowIso, updatedAt: nowIso })
            .where(eq(hubPickupRecords.id, pickupRecord.id));
          pickupRecord = { ...pickupRecord, status: 'READY_FOR_PICKUP', readyAt: nowIso };
        }

        await db
          .update(orders)
          .set({
            orderStatus: 'packed',
            fulfillmentStatus: 'READY_FOR_PICKUP',
            fulfillmentMethod: 'PICKUP',
            pickupReadyAt: nowIso,
            updatedAt: nowIso,
          })
          .where(eq(orders.id, orderId));

        if (order.buyerUserId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'order',
            messageGroup: 'transactional',
            notificationType: 'hub_pickup_ready',
            title: `Pesanan ${order.orderNumber} Siap Diambil`,
            message: `Pesanan Anda siap diambil di ${ctx.hubName}. Tunjukkan Kode Pickup: ${pickupRecord.pickupCode}`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: 'high',
            idempotencyKey: `hub_pickup_ready:${orderId}`,
          });
        }

        const qrSvg = await QRCode.toString(pickupRecord.qrPayload, {
          type: 'svg',
          margin: 1,
          width: 140,
        }).catch(() => null);

        return res.json({
          ok: true,
          pickup: { ...pickupRecord, qrSvg },
          message: `Pesanan ${order.orderNumber} siap diambil dengan kode ${pickupRecord.pickupCode}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyiapkan pesanan Pickup.',
        });
      }
    }
  );

  app.post(
    '/api/hub/pickups/verify-complete',
    requireApprovedActiveHub('pickup_point'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      if (!ctx.hubProfile.pickupEnabled) {
        return res.status(403).json({ ok: false, message: 'Layanan Pickup Point dinonaktifkan.' });
      }

      const pickupCode = String(req.body?.pickupCode ?? '').trim().toUpperCase();
      const verificationNote = String(req.body?.recipientVerificationNote ?? '').trim() || 'Identitas & kode pengambilan terverifikasi';
      const proofImageUrl = req.body?.proofImageUrl ? String(req.body.proofImageUrl).trim() : null;

      if (!pickupCode) {
        return res.status(400).json({ ok: false, message: 'Kode Pickup wajib dimasukkan.' });
      }

      try {
        const recRows = await db
          .select()
          .from(hubPickupRecords)
          .where(
            and(
              eq(hubPickupRecords.pickupCode, pickupCode),
              eq(hubPickupRecords.hubPartnerId, ctx.hubPartnerId)
            )
          )
          .limit(1);

        if (recRows.length === 0) {
          return res.status(404).json({
            ok: false,
            message: 'Kode Pickup tidak ditemukan di DGOINKS Hub ini.',
          });
        }

        const rec = recRows[0];
        if (!canTransitionHubPickupStatus(rec.status as any, 'PICKED_UP')) {
          return res.status(400).json({
            ok: false,
            message: `Pesanan berstatus "${rec.status}" harus berstatus READY_FOR_PICKUP terlebih dahulu.`,
          });
        }

        const [ordRows, items] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, rec.orderId)).limit(1),
          db.select().from(orderItems).where(eq(orderItems.orderId, rec.orderId)),
        ]);
        const order = ordRows[0];
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          await tx
            .update(hubPickupRecords)
            .set({
              status: 'PICKED_UP',
              pickedUpAt: nowIso,
              handedOverByUserId: ctx.userId,
              recipientVerificationNote: verificationNote,
              proofImageUrl,
              updatedAt: nowIso,
            })
            .where(eq(hubPickupRecords.id, rec.id));

          await tx
            .update(orders)
            .set({
              orderStatus: 'completed',
              fulfillmentStatus: 'PICKED_UP',
              fulfillmentMethod: 'PICKUP',
              pickedUpAt: nowIso,
              deliveredAt: nowIso,
              updatedAt: nowIso,
            })
            .where(eq(orders.id, rec.orderId));

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId: rec.orderId,
            fromStatus: order?.orderStatus ?? 'packed',
            toStatus: 'completed',
            changedByUserId: ctx.userId,
            reason: `Diambil langsung di ${ctx.hubName} (Kode ${pickupCode})`,
          });

          if (order && isStockReservedStatus(order.orderStatus as OrderStatus)) {
            await commitOrderStockReservationsTx(tx, {
              orderId: rec.orderId,
              fallbackWarehouseId: ctx.hubWarehouseId,
              items,
            });
          }
        });

        await autoApproveCommissionOnOrderDelivered(db, rec.orderId, ctx.userId);

        await writeAuditLog(db, ctx.userId, 'hub_pickup_completed', 'hub_pickup_records', rec.id, {
          orderId: rec.orderId,
          pickupCode,
        });

        return res.json({
          ok: true,
          orderId: rec.orderId,
          orderNumber: order?.orderNumber ?? null,
          pickupCode,
          pickedUpAt: nowIso,
          handedOverByUserId: ctx.userId,
          message: `Serah terima Pickup ${pickupCode} selesai dan pesanan telah ditandai COMPLETED.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyelesaikan pengambilan pesanan.',
        });
      }
    }
  );

  // ===========================================================================
  // 6. Hub POS, Transactions, Customers, Resellers, Shipping, Reports & Training
  // ===========================================================================
  async function handlePosLookupBuyer(req: HubAuthedRequest, res: Response) {
    const db = getDb()!;
    const rawQ = req.body?.q ?? req.query?.q ?? req.body?.memberId ?? req.query?.memberId ?? '';
    const isLegacyMemberIdOnly =
      req.body?.q === undefined &&
      req.query?.q === undefined &&
      (req.body?.memberId !== undefined || req.query?.memberId !== undefined);
    const queryStr = String(rawQ).trim();
    if (!queryStr || queryStr.length < 2) {
      return res.status(400).json({
        ok: false,
        message: 'Masukkan minimal 2 karakter (Nama, ID Anggota, atau Nomor WhatsApp).',
      });
    }

    const upperQuery = queryStr.toUpperCase();
    const digitsOnly = queryStr.replace(/\D/g, '');
    const normalizedWaSuffix = digitsOnly.length >= 6 ? digitsOnly.replace(/^0+/, '').replace(/^62/, '') : '';

    try {
      const searchConds = [
        eq(users.memberId, upperQuery),
        like(sql`upper(${users.memberId})`, `%${upperQuery}%`),
        like(sql`lower(${users.fullName})`, `%${queryStr.toLowerCase()}%`),
        like(users.phoneWhatsapp, `%${queryStr}%`),
      ];
      if (normalizedWaSuffix) {
        searchConds.push(like(users.phoneWhatsapp, `%${normalizedWaSuffix}%`));
      }

      const rows = await db
        .select({
          userId: users.id,
          memberId: users.memberId,
          fullName: users.fullName,
          phoneWhatsapp: users.phoneWhatsapp,
          accountStatus: users.accountStatus,
        })
        .from(users)
        .where(and(sql`${users.accountStatus} != 'suspended'`, or(...searchConds)))
        .orderBy(asc(users.fullName))
        .limit(12);

      if (rows.length === 0) {
        if (isLegacyMemberIdOnly) {
          return res.status(404).json({ ok: false, message: `ID Anggota "${upperQuery}" tidak ditemukan.` });
        }
        return res.json({ ok: true, buyer: null, matches: [] });
      }

      const userIds = rows.map((r) => r.userId);
      const partnerRows = await db
        .select({
          id: partnerProfiles.id,
          userId: partnerProfiles.userId,
          partnerCode: partnerProfiles.partnerCode,
          partnerTier: partnerProfiles.partnerTier,
          businessName: partnerProfiles.businessName,
          verificationStatus: partnerProfiles.verificationStatus,
        })
        .from(partnerProfiles)
        .where(and(inArray(partnerProfiles.userId, userIds), eq(partnerProfiles.verificationStatus, 'approved')));

      const partnerByUser = new Map(partnerRows.map((p) => [p.userId, p]));
      const matches = rows.map((row) => {
        const activePartner = partnerByUser.get(row.userId) ?? null;
        const suggestedBuyerType: HubPosBuyerType =
          activePartner?.partnerTier === 'reseller'
            ? 'reseller'
            : activePartner?.partnerTier === 'dgoinks_hub'
              ? 'partner_hub'
              : 'registered_customer';
        return {
          userId: row.userId,
          memberId: row.memberId,
          fullName: row.fullName,
          phoneWhatsapp: row.phoneWhatsapp,
          partnerProfile: activePartner
            ? {
                id: activePartner.id,
                partnerCode: activePartner.partnerCode,
                partnerTier: activePartner.partnerTier,
                businessName: activePartner.businessName,
                verificationStatus: activePartner.verificationStatus,
              }
            : null,
          suggestedBuyerType,
        };
      });

      return res.json({
        ok: true,
        buyer: matches[0],
        matches,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal mencari data pembeli/anggota.',
      });
    }
  }

  app.get('/api/hub/pos/lookup-buyer', requireApprovedActiveHub('pos'), handlePosLookupBuyer);
  app.post('/api/hub/pos/lookup-buyer', requireApprovedActiveHub('pos'), handlePosLookupBuyer);

  app.post(
    '/api/hub/pos/transactions',
    requireApprovedActiveHub('pos'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      if (!ctx.hubProfile.posEnabled) {
        return res.status(403).json({
          ok: false,
          message: 'Modul POS / Penjualan Langsung Hub dinonaktifkan oleh Administrator.',
        });
      }

      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
          ? req.body.idempotencyKey.trim().slice(0, 120)
          : null;
      const buyerType = String(req.body?.buyerType ?? 'guest_customer').trim() as HubPosBuyerType;
      const fulfillmentKind = String(req.body?.fulfillmentKind ?? 'direct_sale').trim() as HubPosFulfillmentKind;
      const buyerMemberId = req.body?.buyerMemberId ? String(req.body.buyerMemberId).trim().toUpperCase() : null;
      const buyerNameInput = String(req.body?.buyerName ?? '').trim();
      const buyerPhone = req.body?.buyerPhone ? String(req.body.buyerPhone).trim() : null;
      const rawPaymentMethod = String(req.body?.paymentMethod ?? 'qris_manual').trim();
      const paymentMethod = rawPaymentMethod === 'qris' ? 'qris_manual' : rawPaymentMethod;
      const requestedRecipientType =
        typeof req.body?.paymentRecipientType === 'string'
          ? req.body.paymentRecipientType.trim()
          : null;
      const rawAffiliateCode =
        typeof req.body?.affiliateCode === 'string' && req.body.affiliateCode.trim()
          ? req.body.affiliateCode.trim().toUpperCase()
          : null;
      const rawCash = req.body?.cashAmountReceived ?? req.body?.cashReceivedAmount;
      const cashAmountReceived = rawCash != null ? Number(rawCash) : null;
      const promoCodeInput =
        typeof req.body?.promoCode === 'string' && req.body.promoCode.trim()
          ? req.body.promoCode.trim().toUpperCase()
          : null;
      const requestedFeeCode =
        typeof req.body?.feeCode === 'string' && req.body.feeCode.trim()
          ? req.body.feeCode.trim().toUpperCase()
          : null;
      const submittedFeeAmountRaw =
        req.body?.feeAmount != null ? Math.round(Number(req.body.feeAmount)) : 0;
      const submittedPaymentRef =
        typeof req.body?.paymentReference === 'string' && req.body.paymentReference.trim()
          ? req.body.paymentReference.trim()
          : null;
      const proofNotes = req.body?.proofNotes ? String(req.body.proofNotes).trim() : null;
      const notes = req.body?.notes ? String(req.body.notes).trim() : null;
      const requireOpenSession = Boolean(req.body?.requireOpenSession);
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (
        String(fulfillmentKind) === 'reseller_stock_purchase' ||
        String(buyerType) === 'reseller_stock_purchase'
      ) {
        return res.status(410).json({
          ok: false,
          code: 'DEPRECATED_STOCK_RESELLER',
          message:
            'Model Reseller DGOINKS adalah Affiliate Reseller tanpa stok. Pembelian stok reseller di POS Hub dinonaktifkan.',
        });
      }

      if (!['cash', 'qris_manual', 'bank_transfer'].includes(paymentMethod)) {
        return res.status(400).json({
          ok: false,
          message: 'Metode pembayaran POS tidak valid. Pilih cash, qris_manual, atau bank_transfer.',
        });
      }

      // Idempotency Replay Guard before checkout execution
      if (idempotencyKey) {
        const existingIdem = await db
          .select()
          .from(hubPosTransactions)
          .where(
            and(
              eq(hubPosTransactions.hubPartnerId, ctx.hubPartnerId),
              eq(hubPosTransactions.idempotencyKey, idempotencyKey)
            )
          )
          .limit(1);
        if (existingIdem.length > 0) {
          const prev = existingIdem[0];
          const [prevItems, prevOrdRows, prevReceiptRows] = await Promise.all([
            db.select().from(hubPosItems).where(eq(hubPosItems.posTransactionId, prev.id)),
            db.select({ orderNumber: orders.orderNumber, orderStatus: orders.orderStatus }).from(orders).where(eq(orders.id, prev.orderId)).limit(1),
            db.select().from(posReceipts).where(eq(posReceipts.posTransactionId, prev.id)).limit(1),
          ]);
          return res.status(200).json({
            ok: true,
            idempotentReplay: true,
            transaction: {
              ...prev,
              orderNumber: prevOrdRows[0]?.orderNumber ?? prev.receiptNumber,
              items: prevItems,
              canonicalPaymentStatus: mapRawPaymentStatusToCanonical({
                paymentStatus: prev.paymentStatus,
                orderStatus: prevOrdRows[0]?.orderStatus ?? prev.status,
                refundedAmount: prev.refundedAmount,
                totalAmount: prev.totalAmount,
              }),
              canonicalOrderStatus: mapRawOrderStatusToCanonical({
                orderStatus: prevOrdRows[0]?.orderStatus ?? prev.status,
                refundedAmount: prev.refundedAmount,
                totalAmount: prev.totalAmount,
              }),
            },
            receipt: prevReceiptRows[0] ?? null,
            receiptSnapshot: prevReceiptRows[0]?.receiptSnapshotJson
              ? JSON.parse(prevReceiptRows[0].receiptSnapshotJson)
              : null,
            message: `Transaksi ${prev.receiptNumber} sudah tercatat sebelumnya (idempotent replay).`,
          });
        }
      }

      const posPaymentMethodForRouting =
        paymentMethod === 'cash'
          ? 'cash'
          : paymentMethod === 'bank_transfer'
            ? 'bank_transfer'
            : 'qris_manual';
      const routingCheck = validateCustomerPaymentRouting({
        requestedRecipientType,
        fulfillmentPartnerId: ctx.hubPartnerId,
        activeHubCountInSystem: 1,
        paymentMethod: posPaymentMethodForRouting,
        hubOperationalStatus: ctx.hubProfile.operationalStatus,
        hubPaymentProfile: ctx.hubProfile,
      });
      if (!routingCheck.allowed) {
        return res.status(400).json({
          ok: false,
          code: routingCheck.code,
          message: routingCheck.message,
        });
      }

      try {
        const openSessionRows = await db
          .select()
          .from(posSessions)
          .where(and(eq(posSessions.hubPartnerId, ctx.hubPartnerId), eq(posSessions.status, 'OPEN')))
          .orderBy(desc(posSessions.openedAt))
          .limit(1);
        const activeSession = openSessionRows[0] ?? null;
        if (requireOpenSession && !activeSession) {
          return res.status(400).json({
            ok: false,
            code: 'POS_SESSION_REQUIRED',
            message: 'Sesi kasir belum dibuka. Buka sesi kasir terlebih dahulu sebelum memproses transaksi.',
          });
        }

        let buyerUserId: string | null = null;
        let buyerPartnerId: string | null = null;
        let resolvedBuyerName = buyerNameInput || 'Pelanggan Walk-In';
        let resolvedBuyerPhone = buyerPhone;
        let resolvedBuyerEmail: string | null = req.body?.buyerEmail
          ? String(req.body.buyerEmail).trim() || null
          : null;
        let resolvedBuyerTier: 'retail' | 'member' | 'reseller' | 'hub' = 'retail';
        let buyerResellerPartner: typeof partnerProfiles.$inferSelect | null = null;

        if (buyerType !== 'guest_customer') {
          if (!buyerMemberId) {
            return res.status(400).json({
              ok: false,
              message: 'Pembeli terdaftar / reseller / mitra wajib menggunakan ID Anggota.',
            });
          }
          const uRows = await db
            .select()
            .from(users)
            .where(eq(users.memberId, buyerMemberId))
            .limit(1);
          if (uRows.length === 0) {
            return res.status(404).json({ ok: false, message: `ID Anggota ${buyerMemberId} tidak ditemukan.` });
          }
          buyerUserId = uRows[0].id;
          resolvedBuyerName = uRows[0].fullName;
          resolvedBuyerPhone = resolvedBuyerPhone || uRows[0].phoneWhatsapp || null;
          resolvedBuyerEmail = resolvedBuyerEmail || uRows[0].email || null;

          const pRows = await db
            .select()
            .from(partnerProfiles)
            .where(
              and(
                eq(partnerProfiles.userId, uRows[0].id),
                eq(partnerProfiles.verificationStatus, 'approved')
              )
            )
            .limit(1);

          if (buyerType === 'reseller') {
            if (pRows.length === 0 || pRows[0].partnerTier !== 'reseller') {
              return res.status(400).json({
                ok: false,
                message: `ID Anggota ${buyerMemberId} bukan merupakan Reseller terverifikasi.`,
              });
            }
            buyerPartnerId = pRows[0].id;
            buyerResellerPartner = pRows[0];
            resolvedBuyerTier = 'reseller';
          } else if (buyerType === 'partner_hub') {
            if (pRows.length === 0) {
              return res.status(400).json({ ok: false, message: `ID Anggota ${buyerMemberId} bukan mitra aktif.` });
            }
            buyerPartnerId = pRows[0].id;
            resolvedBuyerTier = 'hub';
          } else {
            resolvedBuyerTier = 'member';
          }
        }

        // Optional Affiliate Attribution on POS
        let resolvedPosAffiliateCode: string | null = null;
        let resolvedPosAffiliateUserId: string | null = null;
        let resolvedPosAffiliateProfileId: string | null = null;
        let resolvedPosAffiliateLinkId: string | null = null;
        if (rawAffiliateCode && String(fulfillmentKind) !== 'reseller_stock_purchase') {
          const affRows = await db
            .select()
            .from(affiliateProfiles)
            .where(eq(affiliateProfiles.affiliateCode, rawAffiliateCode))
            .limit(1);
          let matchedAff = affRows[0] ?? null;
          if (!matchedAff) {
            const linkRows = await db
              .select()
              .from(affiliateLinks)
              .where(eq(affiliateLinks.linkCode, rawAffiliateCode))
              .limit(1);
            if (linkRows[0]?.isActive) {
              const linkedAffRows = await db
                .select()
                .from(affiliateProfiles)
                .where(eq(affiliateProfiles.id, linkRows[0].affiliateProfileId))
                .limit(1);
              matchedAff = linkedAffRows[0] ?? null;
              if (matchedAff) resolvedPosAffiliateLinkId = linkRows[0].id;
            }
          }
          if (!matchedAff) {
            return res.status(400).json({
              ok: false,
              message: `Kode affiliate "${rawAffiliateCode}" tidak ditemukan.`,
            });
          }
          const affCheck = validateAffiliateAttribution({
            affiliateUserId: matchedAff.userId,
            affiliateActivationStatus: String(matchedAff.activationStatus ?? '').toUpperCase(),
            buyerUserId,
          });
          if (!affCheck.eligible) {
            return res.status(400).json({
              ok: false,
              message: affCheck.reason ?? 'Kode affiliate tidak memenuhi syarat komisi.',
            });
          }
          const [affOwner] = await db
            .select({ email: users.email, phoneWhatsapp: users.phoneWhatsapp })
            .from(users)
            .where(eq(users.id, matchedAff.userId))
            .limit(1);
          const posSelfCheck = isSelfReferralByIdentity({
            affiliateUserId: matchedAff.userId,
            affiliateEmail: affOwner?.email,
            affiliatePhone: affOwner?.phoneWhatsapp,
            buyerUserId,
            buyerEmail: resolvedBuyerEmail,
            buyerPhone: resolvedBuyerPhone,
          });
          if (posSelfCheck.isSelf) {
            return res.status(400).json({
              ok: false,
              message: posSelfCheck.reason ?? 'Self-referral tidak diizinkan.',
            });
          }
          resolvedPosAffiliateCode = matchedAff.affiliateCode;
          resolvedPosAffiliateUserId = matchedAff.userId;
          resolvedPosAffiliateProfileId = matchedAff.id;
        }

        const prodIds = [...new Set<string>(rawItems.map((i: { productId?: unknown }) => String(i.productId ?? '')))];
        if (prodIds.length === 0) {
          return res.status(400).json({ ok: false, message: 'Keranjang POS masih kosong.' });
        }

        const posNowIso = new Date().toISOString();
        const [prodRows, varRows, ruleRows, promoSettingRows, feeSettingRows, pricingCtx] = await Promise.all([
          db.select().from(products).where(inArray(products.id, prodIds)),
          db.select().from(productVariants).where(inArray(productVariants.productId, prodIds)),
          db.select().from(resellerPricingRules).where(inArray(resellerPricingRules.productId, prodIds)),
          promoCodeInput
            ? db
                .select({ valueJson: systemSettings.valueJson })
                .from(systemSettings)
                .where(eq(systemSettings.settingKey, 'pos.authorized_promos'))
                .limit(1)
            : Promise.resolve([]),
          requestedFeeCode || submittedFeeAmountRaw > 0
            ? db
                .select({ valueJson: systemSettings.valueJson })
                .from(systemSettings)
                .where(eq(systemSettings.settingKey, 'pos.approved_fees'))
                .limit(1)
            : Promise.resolve([]),
          loadActivePricingContext(db, prodIds, posNowIso),
        ]);

        let resolvedFeeAmount = 0;
        let resolvedFeeLabel: string | null = null;
        if (requestedFeeCode || submittedFeeAmountRaw > 0) {
          let approvedFees: Array<{ code?: string; label?: string; amount?: number; isActive?: boolean }> = [];
          if (feeSettingRows.length > 0 && feeSettingRows[0].valueJson) {
            try {
              const parsed = JSON.parse(feeSettingRows[0].valueJson);
              if (Array.isArray(parsed)) approvedFees = parsed;
            } catch {
              approvedFees = [];
            }
          }
          const matchedFee = approvedFees.find(
            (f) =>
              f.isActive !== false &&
              ((requestedFeeCode && String(f.code ?? '').toUpperCase() === requestedFeeCode) ||
                (!requestedFeeCode && Number(f.amount ?? 0) === submittedFeeAmountRaw))
          );
          if (!matchedFee) {
            return res.status(400).json({
              ok: false,
              message: 'Biaya tambahan tidak terdaftar dalam konfigurasi resmi Admin.',
            });
          }
          resolvedFeeAmount = Math.max(0, Math.round(Number(matchedFee.amount ?? 0)));
          resolvedFeeLabel = String(matchedFee.label || matchedFee.code || 'Biaya Tambahan Resmi');
        }

        const prodMap = new Map(prodRows.map((p) => [p.id, p]));
        const varMap = new Map(varRows.map((v) => [v.id, v]));

        let subtotalAmount = 0;
        let minAllowedTotalFloor = 0;
        const preparedLines: Array<{
          productId: string;
          categoryId: string | null;
          variantId: string | null;
          variantKey: string;
          skuSnapshot: string | null;
          productNameSnapshot: string;
          variantNameSnapshot: string | null;
          unitPriceSnapshot: number;
          retailPriceSnapshot: number;
          hppSnapshot: number | null;
          promoDiscountShare: number;
          quantity: number;
          lineTotalAmount: number;
          affiliateEligibleSnapshot: boolean;
          commissionRateBpsSnapshot: number | null;
          eligibleLineAmountSnapshot: number;
        }> = [];

        for (const it of rawItems) {
          const productId = String(it?.productId ?? '').trim();
          const variantId = it?.variantId ? String(it.variantId).trim() : null;
          const variantKey = variantId || '__BASE__';
          const quantity = Math.floor(Number(it?.quantity ?? 0));
          const prod = prodMap.get(productId);
          if (!prod || prod.status !== 'active' || !Number.isFinite(quantity) || quantity <= 0) {
            return res.status(400).json({ ok: false, message: 'Produk dan jumlah item POS harus valid.' });
          }

          const findTier = (t: string, fallback: number | null = null): number | null =>
            resolveProductTierWithContext({
              candidates: pricingCtx.candidates,
              policy: pricingCtx.policy,
              productId,
              variantId,
              priceType: t,
              fallbackBasePrice: fallback,
              quantity,
              atIso: posNowIso,
            });

          const rule = ruleRows.find((r) => r.isActive && r.productId === productId && r.variantKey === variantKey);
          const companyRetail = findTier('retail', prod.priceAmount ?? null) ?? 0;
          const authorizedTierPrice =
            resolvedBuyerTier === 'reseller'
              ? rule?.resellerSpecialPrice ?? findTier('reseller', companyRetail) ?? companyRetail
              : resolvedBuyerTier === 'hub'
                ? findTier('hub', companyRetail) ?? rule?.resellerSpecialPrice ?? companyRetail
                : resolvedBuyerTier === 'member'
                  ? findTier('member', companyRetail) ?? companyRetail
                  : companyRetail;

          const priceCheck = validateHubUnitPriceAgainstCompanyBounds({
            companyRetailPrice: companyRetail,
            authorizedTierPrice,
            submittedUnitPrice: it?.unitPrice != null ? Number(it.unitPrice) : null,
            minAllowedPrice: resolvedBuyerTier === 'retail' ? rule?.minSellingPrice : null,
            maxAllowedPrice: rule?.maxSellingPrice ?? null,
          });
          if (!priceCheck.valid) {
            return res.status(400).json({ ok: false, message: priceCheck.reason });
          }

          const lineTotal = priceCheck.resolvedUnitPrice * quantity;
          subtotalAmount += lineTotal;
          if (rule?.minSellingPrice != null && rule.minSellingPrice > 0) {
            minAllowedTotalFloor += rule.minSellingPrice * quantity;
          }
          const variant = variantId ? varMap.get(variantId) : null;
          const lineEligible =
            Boolean(prod.affiliateEligible) && prod.commissionEligibilityStatus === 'eligible';
          preparedLines.push({
            productId,
            categoryId: prod.categoryId ?? null,
            variantId,
            variantKey,
            skuSnapshot: variant?.sku ?? prod.sku,
            productNameSnapshot: prod.name,
            variantNameSnapshot: variant?.variantName ?? null,
            unitPriceSnapshot: priceCheck.resolvedUnitPrice,
            retailPriceSnapshot: companyRetail > 0 ? companyRetail : priceCheck.resolvedUnitPrice,
            hppSnapshot: prod.verifiedHppAmount ?? null,
            promoDiscountShare: 0,
            quantity,
            lineTotalAmount: lineTotal,
            affiliateEligibleSnapshot: lineEligible,
            commissionRateBpsSnapshot: lineEligible
              ? (prod.commissionRateBps ?? pricingCtx.policy.defaultAffiliateCommissionBps ?? 500)
              : null,
            eligibleLineAmountSnapshot: lineEligible ? lineTotal : 0,
          });
        }

        const centralPromoEval = evaluatePromotionForOrderLines({
          promotions: pricingCtx.activePromotions,
          promoCode: promoCodeInput,
          channel: 'hub_pos',
          subtotalAmount,
          lines: preparedLines.map((l) => ({
            productId: l.productId,
            categoryId: l.categoryId,
            lineTotalAmount: l.lineTotalAmount,
          })),
          atIso: posNowIso,
        });

        let appliedCentralPromo = centralPromoEval.appliedPromo;
        let discountAmount = 0;
        let appliedPromoCode: string | null = null;
        let companyDiscountAmount = 0;
        let hubDiscountAmount = 0;

        if (centralPromoEval.appliedPromo) {
          const posCustomerKey = buyerUserId ?? resolvedBuyerPhone ?? resolvedBuyerName;
          if (
            centralPromoEval.appliedPromo.perUserLimit != null &&
            centralPromoEval.appliedPromo.perUserLimit > 0 &&
            posCustomerKey
          ) {
            const usedByCust = await db
              .select({ id: pricingPromotionUsages.id })
              .from(pricingPromotionUsages)
              .where(
                and(
                  eq(pricingPromotionUsages.promotionId, centralPromoEval.appliedPromo.id),
                  buyerUserId
                    ? eq(pricingPromotionUsages.userId, buyerUserId)
                    : eq(pricingPromotionUsages.customerKey, posCustomerKey)
                )
              );
            if (usedByCust.length >= centralPromoEval.appliedPromo.perUserLimit) {
              return res.status(400).json({
                ok: false,
                message: `Batas pemakaian promo "${centralPromoEval.appliedPromo.code ?? centralPromoEval.appliedPromo.name}" per pelanggan sudah tercapai.`,
              });
            }
          }
          discountAmount = centralPromoEval.discountAmount;
          companyDiscountAmount = centralPromoEval.companyBorneDiscount;
          hubDiscountAmount = centralPromoEval.hubBorneDiscount;
          appliedPromoCode = centralPromoEval.appliedPromo.code ?? centralPromoEval.appliedPromo.name;
        } else if (promoCodeInput) {
          let promoRules: HubPosPromoRule[] = [];
          if (promoSettingRows.length > 0 && promoSettingRows[0].valueJson) {
            try {
              const parsed = JSON.parse(promoSettingRows[0].valueJson);
              if (Array.isArray(parsed)) promoRules = parsed;
            } catch {
              promoRules = [];
            }
          }
          const matchedLegacy = promoRules.some(
            (r) => String(r.code ?? '').toUpperCase() === promoCodeInput.toUpperCase()
          );
          if (!matchedLegacy) {
            return res.status(400).json({
              ok: false,
              message: centralPromoEval.reason || 'Kode promo POS tidak valid atau kuota habis.',
            });
          }
          const legacyRes = resolveAuthorizedPosPromoDiscount({
            promoCode: promoCodeInput,
            subtotalAmount,
            rules: promoRules,
            minAllowedTotalAfterDiscount: minAllowedTotalFloor > 0 ? minAllowedTotalFloor : null,
          });
          if (!legacyRes.valid) {
            return res.status(400).json({
              ok: false,
              message: legacyRes.message || 'Kode promo POS tidak valid.',
            });
          }
          discountAmount = legacyRes.discountAmount;
          companyDiscountAmount = discountAmount;
          appliedPromoCode = legacyRes.appliedCode;
          appliedCentralPromo = null;
        }

        if (discountAmount > 0 && subtotalAmount > 0) {
          let rem = discountAmount;
          preparedLines.forEach((line, idx) => {
            const share =
              idx === preparedLines.length - 1
                ? rem
                : Math.min(line.lineTotalAmount, Math.round((discountAmount * line.lineTotalAmount) / subtotalAmount));
            rem = Math.max(0, rem - share);
            line.promoDiscountShare = share;
            if (line.affiliateEligibleSnapshot) {
              line.eligibleLineAmountSnapshot =
                pricingCtx.policy.promoAffiliateCalculationRule === 'before_promo_retail'
                  ? line.lineTotalAmount
                  : Math.max(0, line.lineTotalAmount - share);
            }
          });
        }

        const totalsCalc = calculatePosTotals({
          lines: preparedLines.map((l) => ({
            unitPrice: l.unitPriceSnapshot,
            quantity: l.quantity,
          })),
          discountAmount,
          approvedFeeAmount: resolvedFeeAmount,
        });
        const netTotalAmount = totalsCalc.totalAmount;

        const posCheck = validateHubPosCheckoutInput({
          buyerType,
          fulfillmentKind,
          buyerName: resolvedBuyerName,
          paymentMethod,
          cashPaymentEnabled: Boolean(ctx.hubProfile.cashPaymentEnabled),
          cashAmountReceived,
          totalAmount: netTotalAmount,
          itemsCount: preparedLines.length,
        });
        if (!posCheck.valid) {
          return res.status(400).json({ ok: false, message: posCheck.message });
        }

        const statePlan = resolvePosInitialStates({
          paymentMethod,
          fulfillmentKind,
          hasSubmittedPaymentRef: Boolean(submittedPaymentRef),
        });

        const wholesaleCostMap = await resolveHubWholesaleUnitCostMap(db, ctx.hubPartnerId, preparedLines);
        const orderId = crypto.randomUUID();
        const posId = crypto.randomUUID();
        const orderNumber = generateOrderNumber();
        const receiptNumber = generateOperationalCode('HPOS', crypto.randomBytes(3).toString('hex'));
        const resolvedPaymentRef =
          paymentMethod !== 'cash' ? submittedPaymentRef : receiptNumber;
        const nowIso = new Date().toISOString();
        const reservationExpiresAt =
          statePlan.stockMode === 'reserve_until_verified'
            ? new Date(Date.now() + 30 * 60_000).toISOString()
            : null;

        let createdReceipt: { receiptId: string; receiptNumber: string } | null = null;
        let createdReceiptSnapshot: unknown = null;

        await db.transaction(async (tx) => {
          await tx.insert(orders).values({
            id: orderId,
            orderNumber,
            buyerUserId,
            guestName: buyerUserId ? null : resolvedBuyerName,
            guestPhone: buyerUserId ? null : resolvedBuyerPhone,
            warehouseId: ctx.hubWarehouseId,
            fulfillmentPartnerId: ctx.hubPartnerId,
            fulfillmentLocationLabel: `${ctx.hubName} (${ctx.hubCode})`,
            fulfillmentStatus: statePlan.fulfillmentStatus,
            shippingSnapshotJson: JSON.stringify({
              deliveryMode: fulfillmentKind === 'shipping_order' ? 'delivery' : 'pickup',
              recipientName: resolvedBuyerName,
              phoneWhatsapp: resolvedBuyerPhone || '-',
              streetLine: ctx.hubProfile.streetAddress || ctx.hubName,
              district: ctx.hubProfile.district ?? null,
              city: ctx.partnerProfile?.cityProvince ?? 'Hub Outlet',
              province: 'Hub POS',
              postalCode: ctx.hubProfile.postalCode ?? null,
            }),
            orderChannel: 'hub_pos',
            orderStatus: statePlan.dbOrderStatus,
            stockReservationExpiresAt: reservationExpiresAt,
            priceTierSnapshot: resolvedBuyerTier,
            subtotalAmount,
            shippingCostAmount: resolvedFeeAmount,
            discountAmount,
            promoCode: appliedPromoCode,
            promoId: appliedCentralPromo?.id ?? null,
            promoBurdenBearer: appliedCentralPromo ? appliedCentralPromo.burdenBearer : null,
            companyDiscountAmount,
            hubDiscountAmount,
            totalAmount: netTotalAmount,
            currency: 'IDR',
            resellerPartnerId: buyerResellerPartner?.id ?? null,
            fulfillmentMode: 'hub_pos_direct',
            affiliateCode: resolvedPosAffiliateCode,
            affiliateUserId: resolvedPosAffiliateUserId,
            affiliateLinkId: resolvedPosAffiliateLinkId,
            affiliateAttributionSource: resolvedPosAffiliateCode ? 'pos_manual_code' : null,
            customerType: buyerUserId ? 'member' : 'guest',
            affiliateAttributedAt: resolvedPosAffiliateUserId ? nowIso : null,
            notes,
            createdAt: nowIso,
            updatedAt: nowIso,
          });

          if (appliedCentralPromo) {
            if (appliedCentralPromo.maxQuota != null && appliedCentralPromo.maxQuota > 0) {
              const qRes = await tx
                .update(pricingPromotions)
                .set({
                  usedQuota: sql`${pricingPromotions.usedQuota} + 1`,
                  updatedAt: nowIso,
                })
                .where(
                  and(
                    eq(pricingPromotions.id, appliedCentralPromo.id),
                    lt(pricingPromotions.usedQuota, appliedCentralPromo.maxQuota)
                  )
                );
              if (qRes.rowsAffected === 0) {
                throw new Error(`Kuota promo "${appliedPromoCode}" sudah habis.`);
              }
            } else {
              await tx
                .update(pricingPromotions)
                .set({
                  usedQuota: sql`${pricingPromotions.usedQuota} + 1`,
                  updatedAt: nowIso,
                })
                .where(eq(pricingPromotions.id, appliedCentralPromo.id));
            }
            await tx.insert(pricingPromotionUsages).values({
              id: crypto.randomUUID(),
              promotionId: appliedCentralPromo.id,
              orderId,
              userId: buyerUserId,
              customerKey: buyerUserId ?? resolvedBuyerPhone ?? resolvedBuyerName,
              discountAmount,
              companyBorneDiscount: companyDiscountAmount,
              hubBorneDiscount: hubDiscountAmount,
            });
          }

          if (resolvedPosAffiliateProfileId) {
            await tx
              .update(affiliateProfiles)
              .set({
                totalOrders: sql`${affiliateProfiles.totalOrders} + 1`,
                totalAttributedSales: sql`${affiliateProfiles.totalAttributedSales} + ${netTotalAmount}`,
                updatedAt: nowIso,
              })
              .where(eq(affiliateProfiles.id, resolvedPosAffiliateProfileId));
          }

          await tx.insert(hubPosTransactions).values({
            id: posId,
            receiptNumber,
            orderId,
            hubPartnerId: ctx.hubPartnerId,
            warehouseId: ctx.hubWarehouseId,
            cashierUserId: ctx.userId,
            posSessionId: activeSession?.id ?? null,
            idempotencyKey,
            cashierNameSnapshot: ctx.fullName,
            buyerType,
            fulfillmentKind,
            buyerUserId,
            buyerMemberIdSnapshot: buyerMemberId,
            buyerName: resolvedBuyerName,
            buyerPhone: resolvedBuyerPhone,
            buyerPartnerId,
            affiliateCode: resolvedPosAffiliateCode,
            affiliateUserId: resolvedPosAffiliateUserId,
            paymentMethod,
            paymentStatus: statePlan.posPaymentStatus,
            paymentReference: resolvedPaymentRef,
            paymentVerifiedByUserId: statePlan.isInstantPaid ? ctx.userId : null,
            paymentVerifiedAt: statePlan.isInstantPaid ? nowIso : null,
            cashReceivedByUserId: paymentMethod === 'cash' ? ctx.userId : null,
            cashAmountReceived: paymentMethod === 'cash' ? Math.round(cashAmountReceived!) : null,
            changeAmount: paymentMethod === 'cash' ? posCheck.changeAmount : 0,
            authorizedPromoCode: appliedPromoCode,
            promoId: appliedCentralPromo?.id ?? null,
            promoBurdenBearer: appliedCentralPromo ? appliedCentralPromo.burdenBearer : null,
            companyDiscountAmount,
            hubDiscountAmount,
            subtotalAmount,
            discountAmount,
            feeAmount: resolvedFeeAmount,
            feeLabel: resolvedFeeLabel,
            refundedAmount: 0,
            totalAmount: netTotalAmount,
            currency: 'IDR',
            status: statePlan.posOrderStatus,
            stockDeductedAt: statePlan.stockMode === 'deduct_now' ? nowIso : null,
            notes,
            createdAt: nowIso,
          });

          for (const line of preparedLines) {
            const costInfo = wholesaleCostMap.get(`${line.productId}::${line.variantId || '__BASE__'}`);
            const marginCalc = computeOrderLineMargin({
              unitSellingPrice: line.unitPriceSnapshot,
              hubUnitCost: costInfo?.unitCost ?? null,
              quantity: line.quantity,
            });

            await tx.insert(orderItems).values({
              id: crypto.randomUUID(),
              orderId,
              productId: line.productId,
              variantId: line.variantId,
              skuSnapshot: line.skuSnapshot,
              variantNameSnapshot: line.variantNameSnapshot,
              productNameSnapshot: line.productNameSnapshot,
              unitPriceAmount: line.unitPriceSnapshot,
              retailPriceSnapshot: line.retailPriceSnapshot,
              hppSnapshot: line.hppSnapshot,
              promoDiscountShare: line.promoDiscountShare,
              quantity: line.quantity,
              lineTotalAmount: line.lineTotalAmount,
              fulfillmentSourceType: 'hub_pos',
              fulfillmentWarehouseId: ctx.hubWarehouseId,
              fulfillmentPartnerId: ctx.hubPartnerId,
              fulfillmentSourceLabel: ctx.hubName,
              hubPurchaseCostSnapshot: marginCalc.costTotal,
              hubGrossMarginSnapshot: marginCalc.grossMargin,
              affiliateEligibleSnapshot: line.affiliateEligibleSnapshot,
              commissionRateBpsSnapshot: line.commissionRateBpsSnapshot,
              eligibleLineAmountSnapshot: line.eligibleLineAmountSnapshot,
              fulfillmentStatus: statePlan.isInstantPaid ? 'completed' : 'pending_payment',
            });

            await tx.insert(hubPosItems).values({
              id: crypto.randomUUID(),
              posTransactionId: posId,
              productId: line.productId,
              variantId: line.variantId,
              variantKey: line.variantKey,
              skuSnapshot: line.skuSnapshot,
              productNameSnapshot: line.productNameSnapshot,
              variantNameSnapshot: line.variantNameSnapshot,
              unitPriceSnapshot: line.unitPriceSnapshot,
              promoDiscountShare: line.promoDiscountShare,
              quantity: line.quantity,
              refundedQuantity: 0,
              lineTotalAmount: line.lineTotalAmount,
              hubPurchaseCostSnapshot: marginCalc.costTotal,
              hubGrossMarginSnapshot: marginCalc.grossMargin,
            });

            if (statePlan.stockMode === 'deduct_now') {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: line.productId,
                variantId: line.variantId,
                warehouseId: ctx.hubWarehouseId,
                availableDelta: -line.quantity,
              });

              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: line.productId,
                variantId: line.variantId,
                warehouseId: ctx.hubWarehouseId,
                movementType: 'sales_deduction',
                quantityDelta: -line.quantity,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'hub_pos',
                referenceId: posId,
                stockOwnerType: 'hub',
                stockOwnerPartnerId: ctx.hubPartnerId,
                reason: `Penjualan Tunai POS Hub (${receiptNumber}) ke ${resolvedBuyerName}`,
                actorUserId: ctx.userId,
              });
            } else {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: line.productId,
                variantId: line.variantId,
                warehouseId: ctx.hubWarehouseId,
                availableDelta: -line.quantity,
                reservedDelta: line.quantity,
              });

              await tx.insert(stockReservations).values({
                id: crypto.randomUUID(),
                orderId,
                warehouseId: ctx.hubWarehouseId,
                productId: line.productId,
                variantId: line.variantId,
                quantityReserved: line.quantity,
                status: 'active',
                createdAt: nowIso,
                updatedAt: nowIso,
              });

              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: line.productId,
                variantId: line.variantId,
                warehouseId: ctx.hubWarehouseId,
                movementType: 'stock_reserve',
                quantityDelta: -line.quantity,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'hub_pos',
                referenceId: posId,
                stockOwnerType: 'hub',
                stockOwnerPartnerId: ctx.hubPartnerId,
                reason: `Reservasi stok POS non-tunai (${receiptNumber}) menunggu verifikasi pembayaran`,
                actorUserId: ctx.userId,
              });
            }
          }

          await tx.insert(payments).values({
            id: crypto.randomUUID(),
            orderId,
            paymentMethod,
            paymentReference: resolvedPaymentRef,
            proofNotes,
            amountPaid: statePlan.isInstantPaid ? netTotalAmount : 0,
            currency: 'IDR',
            paymentStatus: statePlan.ledgerPaymentStatus,
            paidAt: statePlan.isInstantPaid ? nowIso : null,
            recipientType: 'dgoinks_hub',
            recipientPartnerId: ctx.hubPartnerId,
            recipientLabelSnapshot: `${ctx.hubName} (${ctx.hubCode})`,
            recipientBankName:
              paymentMethod === 'bank_transfer' ? ctx.hubProfile.paymentBankName ?? null : null,
            recipientAccountNumber:
              paymentMethod === 'bank_transfer' ? ctx.hubProfile.paymentAccountNumber ?? null : null,
            recipientAccountHolder:
              paymentMethod === 'bank_transfer' ? ctx.hubProfile.paymentAccountHolder ?? null : null,
            recipientQrisMerchantId:
              paymentMethod === 'qris_manual' ? ctx.hubProfile.paymentQrisMerchantId ?? null : null,
            recipientQrisImageUrl:
              paymentMethod === 'qris_manual' ? ctx.hubProfile.paymentQrisImageUrl ?? null : null,
            verifiedByUserId: statePlan.isInstantPaid ? ctx.userId : null,
            verifiedAt: statePlan.isInstantPaid ? nowIso : null,
          });

          createdReceiptSnapshot = await refreshPosReceiptByOrderOrTx(tx, { posTxId: posId, nowIso });
          const rRows = await tx
            .select({ id: posReceipts.id, receiptNumber: posReceipts.receiptNumber })
            .from(posReceipts)
            .where(eq(posReceipts.posTransactionId, posId))
            .limit(1);
          if (rRows[0]) {
            createdReceipt = { receiptId: rRows[0].id, receiptNumber: rRows[0].receiptNumber };
          }
        });

        let commissionCreatedCount = 0;
        if (statePlan.isInstantPaid) {
          if (resolvedPosAffiliateUserId) {
            const commEval = await evaluateAndRecordOrderCommissions(db, orderId, ctx.userId).catch(() => ({
              createdCount: 0,
            }));
            commissionCreatedCount = commEval.createdCount;
            if (fulfillmentKind !== 'shipping_order') {
              await autoApproveCommissionOnOrderDelivered(db, orderId, ctx.userId).catch(() => undefined);
            }
          }

          await checkAndNotifyHubLowStock(db, {
            warehouseId: ctx.hubWarehouseId,
            hubPartnerId: ctx.hubPartnerId,
            hubOwnerUserId: ctx.userId,
            hubName: ctx.hubName,
            items: preparedLines.map((l) => ({
              productId: l.productId,
              variantId: l.variantId,
              productName: l.productNameSnapshot,
            })),
            actorUserId: ctx.userId,
          });
        }

        await writeAuditLog(
          db,
          ctx.userId,
          statePlan.isInstantPaid ? 'hub_pos_sale_completed' : 'hub_pos_sale_awaiting_payment',
          'hub_pos_transactions',
          posId,
          {
            receiptNumber,
            orderNumber,
            posSessionId: activeSession?.id ?? null,
            buyerType,
            fulfillmentKind,
            paymentMethod,
            paymentStatus: statePlan.posPaymentStatus,
            paymentReference: resolvedPaymentRef,
            subtotalAmount,
            discountAmount,
            feeAmount: resolvedFeeAmount,
            authorizedPromoCode: appliedPromoCode,
            totalAmount: netTotalAmount,
            affiliateCode: resolvedPosAffiliateCode,
          }
        );

        const paymentInstructions =
          !statePlan.isInstantPaid
            ? {
                method: paymentMethod,
                hubName: ctx.hubName,
                hubCode: ctx.hubCode,
                bankName: ctx.hubProfile.paymentBankName ?? null,
                accountNumber: ctx.hubProfile.paymentAccountNumber ?? null,
                accountHolder: ctx.hubProfile.paymentAccountHolder ?? null,
                qrisMerchantId: ctx.hubProfile.paymentQrisMerchantId ?? null,
                qrisImageUrl: ctx.hubProfile.paymentQrisImageUrl ?? null,
                qrisPayload: ctx.hubProfile.paymentQrisPayload ?? null,
                expiresAt: reservationExpiresAt,
              }
            : null;

        return res.status(201).json({
          ok: true,
          requiresPaymentVerification: !statePlan.isInstantPaid,
          paymentInstructions,
          receipt: createdReceipt,
          receiptSnapshot: createdReceiptSnapshot,
          transaction: {
            id: posId,
            receiptNumber,
            orderId,
            orderNumber,
            posSessionId: activeSession?.id ?? null,
            cashierName: ctx.fullName,
            buyerType,
            fulfillmentKind,
            buyerName: resolvedBuyerName,
            buyerMemberId,
            paymentMethod,
            paymentStatus: statePlan.posPaymentStatus,
            status: statePlan.posOrderStatus,
            canonicalPaymentStatus: statePlan.canonicalPaymentStatus,
            canonicalOrderStatus: statePlan.canonicalOrderStatus,
            paymentReference: resolvedPaymentRef,
            subtotalAmount,
            discountAmount,
            feeAmount: resolvedFeeAmount,
            feeLabel: resolvedFeeLabel,
            authorizedPromoCode: appliedPromoCode,
            totalAmount: netTotalAmount,
            changeAmount: paymentMethod === 'cash' ? posCheck.changeAmount : 0,
            affiliateCode: resolvedPosAffiliateCode,
            commissionCreatedCount,
            recipientType: 'dgoinks_hub',
            recipientPartnerId: ctx.hubPartnerId,
            items: preparedLines,
            hubName: ctx.hubName,
            hubCode: ctx.hubCode,
            hubAddress: ctx.hubProfile.streetAddress || ctx.partnerProfile?.cityProvince,
            createdAt: nowIso,
          },
          message: statePlan.isInstantPaid
            ? `Transaksi POS tunai ${receiptNumber} selesai dan stok Hub otomatis berkurang.`
            : `Transaksi POS ${receiptNumber} dibuat dengan status MENUNGGU PEMBAYARAN (${paymentMethod === 'qris_manual' ? 'QRIS' : 'Transfer Bank'}). Lakukan verifikasi pembayaran untuk menyelesaikan.`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memproses transaksi POS Hub.';
        if (idempotencyKey && /UNIQUE constraint failed/i.test(msg)) {
          const replayRow = await db
            .select()
            .from(hubPosTransactions)
            .where(
              and(
                eq(hubPosTransactions.hubPartnerId, ctx.hubPartnerId),
                eq(hubPosTransactions.idempotencyKey, idempotencyKey)
              )
            )
            .limit(1);
          if (replayRow[0]) {
            return res.status(200).json({
              ok: true,
              idempotentReplay: true,
              transaction: replayRow[0],
              message: `Transaksi ${replayRow[0].receiptNumber} sudah tercatat sebelumnya.`,
            });
          }
        }
        return res.status(/Insufficient available stock|Negative stock|SQLITE_BUSY/i.test(msg) ? 409 : 500).json({
          ok: false,
          message: msg,
        });
      }
    }
  );

  app.get(
    '/api/hub/transactions',
    requireApprovedActiveHub('transactions'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const datePreset = typeof req.query.datePreset === 'string' ? req.query.datePreset.trim() : '';
      const startDateParam = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
      const endDateParam = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
      const qFilter = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const paymentMethodFilter = typeof req.query.paymentMethod === 'string' ? req.query.paymentMethod.trim().toLowerCase() : '';
      const paymentStatusFilter = typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus.trim().toUpperCase() : '';
      const cashierFilter = typeof req.query.cashierUserId === 'string' ? req.query.cashierUserId.trim() : '';

      try {
        const [posRows, { orderRows, dropshipOrderIds, pickupByOrder }, rPos] = await Promise.all([
          db
            .select()
            .from(hubPosTransactions)
            .where(eq(hubPosTransactions.hubPartnerId, ctx.hubPartnerId))
            .orderBy(desc(hubPosTransactions.createdAt)),
          loadHubScopedOrderIds(db, ctx),
          db
            .select()
            .from(resellerStockOrders)
            .where(
              or(
                eq(resellerStockOrders.sourcePartnerId, ctx.hubPartnerId),
                eq(resellerStockOrders.sourceWarehouseId, ctx.hubWarehouseId)
              )
            )
            .orderBy(desc(resellerStockOrders.createdAt)),
        ]);

        const posIds = posRows.map((p) => p.id);
        const [posItemRows, receiptRows] = await Promise.all([
          posIds.length > 0
            ? db.select().from(hubPosItems).where(inArray(hubPosItems.posTransactionId, posIds))
            : Promise.resolve([]),
          posIds.length > 0
            ? db.select().from(posReceipts).where(inArray(posReceipts.posTransactionId, posIds))
            : Promise.resolve([]),
        ]);

        const itemsByPos = new Map<string, typeof posItemRows>();
        for (const pi of posItemRows) {
          const list = itemsByPos.get(pi.posTransactionId) ?? [];
          list.push(pi);
          itemsByPos.set(pi.posTransactionId, list);
        }
        const receiptByPos = new Map(receiptRows.map((r) => [r.posTransactionId, r]));
        const posByOrderId = new Set(posRows.map((p) => p.orderId));

        let combined = [
          ...posRows.map((p) => {
            const rec = receiptByPos.get(p.id);
            const canonicalPaymentStatus = mapRawPaymentStatusToCanonical({
              paymentStatus: p.paymentStatus,
              orderStatus: p.status,
              refundedAmount: p.refundedAmount,
              totalAmount: p.totalAmount,
            });
            const canonicalOrderStatus = mapRawOrderStatusToCanonical({
              orderStatus: p.status,
              refundedAmount: p.refundedAmount,
              totalAmount: p.totalAmount,
            });
            return {
              id: p.id,
              sourceType: 'hub_pos' as const,
              orderId: p.orderId,
              receiptId: rec?.id ?? null,
              posSessionId: p.posSessionId ?? null,
              referenceNumber: p.receiptNumber,
              category:
                p.fulfillmentKind === 'shipping_order'
                  ? 'POS_SHIPPING_ORDER'
                  : p.fulfillmentKind === 'pickup_order'
                    ? 'POS_PICKUP_ORDER'
                    : 'DIRECT_WALKIN_POS',
              buyerName: p.buyerName,
              buyerMemberId: p.buyerMemberIdSnapshot,
              buyerPhone: p.buyerPhone,
              buyerType: p.buyerType,
              cashierUserId: p.cashierUserId,
              cashierName: p.cashierNameSnapshot || ctx.fullName,
              paymentMethod: p.paymentMethod,
              paymentStatus: p.paymentStatus,
              canonicalPaymentStatus,
              canonicalOrderStatus,
              paymentReference: p.paymentReference ?? null,
              subtotalAmount: p.subtotalAmount,
              discountAmount: p.discountAmount,
              feeAmount: p.feeAmount ?? 0,
              refundedAmount: p.refundedAmount ?? 0,
              reprintCount: rec?.reprintCount ?? 0,
              affiliateCode: p.affiliateCode ?? null,
              totalAmount: p.totalAmount,
              status: p.status,
              createdAt: p.createdAt,
              items: itemsByPos.get(p.id) ?? [],
            };
          }),
          ...orderRows
            .filter((o) => !posByOrderId.has(o.id))
            .map((o) => ({
              id: o.id,
              sourceType: 'order' as const,
              orderId: o.id,
              receiptId: null as string | null,
              posSessionId: null as string | null,
              referenceNumber: o.orderNumber,
              category:
                dropshipOrderIds.has(o.id) || o.fulfillmentMode === 'dropship_hub'
                  ? 'DROPSHIP_ORDER'
                  : pickupByOrder.has(o.id) || o.orderChannel === 'hub_pickup'
                    ? 'PICKUP_ORDER'
                    : 'SHIPPING_ORDER',
              buyerName: o.guestName || 'Member DGOINKS',
              buyerMemberId: null as string | null,
              buyerPhone: o.guestPhone ?? null,
              buyerType: o.resellerPartnerId ? 'reseller' : 'customer',
              cashierUserId: null as string | null,
              cashierName: '-',
              paymentMethod: 'integrated',
              paymentStatus: o.orderStatus === 'pending_payment' ? 'PENDING' : 'PAID',
              canonicalPaymentStatus: mapRawPaymentStatusToCanonical({
                paymentStatus: o.orderStatus === 'pending_payment' ? 'PENDING' : 'PAID',
                orderStatus: o.orderStatus,
                refundedAmount: o.refundAmount ?? 0,
                totalAmount: o.totalAmount,
              }),
              canonicalOrderStatus: mapRawOrderStatusToCanonical({
                orderStatus: o.orderStatus,
                refundedAmount: o.refundAmount ?? 0,
                totalAmount: o.totalAmount,
              }),
              paymentReference: null as string | null,
              subtotalAmount: o.subtotalAmount,
              discountAmount: o.discountAmount,
              feeAmount: o.shippingCostAmount ?? 0,
              refundedAmount: o.refundAmount ?? 0,
              reprintCount: 0,
              affiliateCode: o.affiliateCode ?? null,
              totalAmount: o.totalAmount,
              status: o.orderStatus,
              createdAt: o.createdAt,
              items: [],
            })),
          ...rPos.map((po) => ({
            id: po.id,
            sourceType: 'reseller_stock_order' as const,
            orderId: po.id,
            receiptId: null as string | null,
            posSessionId: null as string | null,
            referenceNumber: po.poNumber,
            category: 'RESELLER_STOCK_PURCHASE',
            buyerName: 'Reseller Own-Stock PO',
            buyerMemberId: null as string | null,
            buyerPhone: null as string | null,
            buyerType: 'reseller',
            cashierUserId: null as string | null,
            cashierName: '-',
            paymentMethod: po.paymentMethod,
            paymentStatus: po.paymentStatus,
            canonicalPaymentStatus: mapRawPaymentStatusToCanonical({
              paymentStatus: po.paymentStatus,
              orderStatus: po.status,
              refundedAmount: 0,
              totalAmount: po.totalAmount,
            }),
            canonicalOrderStatus: mapRawOrderStatusToCanonical({
              orderStatus: po.status,
              refundedAmount: 0,
              totalAmount: po.totalAmount,
            }),
            paymentReference: null as string | null,
            subtotalAmount: po.totalAmount,
            discountAmount: 0,
            feeAmount: 0,
            refundedAmount: 0,
            reprintCount: 0,
            affiliateCode: null as string | null,
            totalAmount: po.totalAmount,
            status: po.status,
            createdAt: po.createdAt,
            items: [],
          })),
        ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const todayStr = new Date().toISOString().slice(0, 10);
        if (datePreset === 'today') {
          combined = combined.filter((item) => item.createdAt.slice(0, 10) === todayStr);
        }
        if (startDateParam) {
          combined = combined.filter((item) => item.createdAt.slice(0, 10) >= startDateParam);
        }
        if (endDateParam) {
          combined = combined.filter((item) => item.createdAt.slice(0, 10) <= endDateParam);
        }
        if (qFilter) {
          combined = combined.filter(
            (item) =>
              item.referenceNumber.toLowerCase().includes(qFilter) ||
              item.buyerName.toLowerCase().includes(qFilter) ||
              (item.buyerMemberId ?? '').toLowerCase().includes(qFilter) ||
              (item.buyerPhone ?? '').toLowerCase().includes(qFilter) ||
              (item.paymentReference ?? '').toLowerCase().includes(qFilter)
          );
        }
        if (paymentMethodFilter && paymentMethodFilter !== 'all') {
          combined = combined.filter((item) => item.paymentMethod.toLowerCase() === paymentMethodFilter);
        }
        if (paymentStatusFilter && paymentStatusFilter !== 'ALL') {
          combined = combined.filter(
            (item) =>
              item.canonicalPaymentStatus === paymentStatusFilter ||
              item.paymentStatus.toUpperCase() === paymentStatusFilter
          );
        }
        if (cashierFilter && cashierFilter !== 'all') {
          combined = combined.filter((item) => item.cashierUserId === cashierFilter);
        }

        return res.json({ ok: true, items: combined });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi Hub.',
        });
      }
    }
  );

  app.get(
    '/api/hub/shipping',
    requireApprovedActiveHub('delivery_orders'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const { orderRows, fulByOrder, dropshipOrderIds } = await loadHubScopedOrderIds(db, ctx);
        const items = orderRows
          .filter((o) => o.orderChannel !== 'hub_pickup' && o.orderChannel !== 'hub_pos')
          .map((o) => ({
            orderId: o.id,
            orderNumber: o.orderNumber,
            orderStatus: o.orderStatus,
            fulfillmentStatus: o.fulfillmentStatus,
            isDropship: dropshipOrderIds.has(o.id) || o.fulfillmentMode === 'dropship_hub',
            recipientName: (() => {
              try {
                return o.shippingSnapshotJson ? JSON.parse(o.shippingSnapshotJson).recipientName : o.guestName;
              } catch {
                return o.guestName;
              }
            })(),
            fulfillments: fulByOrder.get(o.id) ?? [],
            createdAt: o.createdAt,
          }));
        return res.json({ ok: true, items });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat data pengiriman Hub.',
        });
      }
    }
  );

  app.get(
    '/api/hub/customers',
    requireApprovedActiveHub('customers'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        // Strictly scoped to customers who placed orders / POS / pickup at THIS Hub only!
        const [posRows, { orderRows }] = await Promise.all([
          db
            .select()
            .from(hubPosTransactions)
            .where(eq(hubPosTransactions.hubPartnerId, ctx.hubPartnerId)),
          loadHubScopedOrderIds(db, ctx),
        ]);

        const map = new Map<
          string,
          {
            key: string;
            name: string;
            memberId: string | null;
            phone: string | null;
            ordersCount: number;
            totalSpent: number;
            lastOrderAt: string;
          }
        >();

        for (const p of posRows) {
          if (p.buyerType === 'reseller') continue;
          const k = p.buyerMemberIdSnapshot || `${p.buyerName}:${p.buyerPhone || '-'}`;
          const prev = map.get(k);
          map.set(k, {
            key: k,
            name: p.buyerName,
            memberId: p.buyerMemberIdSnapshot ?? null,
            phone: p.buyerPhone ?? null,
            ordersCount: (prev?.ordersCount ?? 0) + 1,
            totalSpent: (prev?.totalSpent ?? 0) + p.totalAmount,
            lastOrderAt: prev && prev.lastOrderAt > p.createdAt ? prev.lastOrderAt : p.createdAt,
          });
        }

        const posIds = new Set(posRows.map((p) => p.orderId));
        for (const o of orderRows) {
          if (posIds.has(o.id) || o.resellerPartnerId) continue;
          const name = o.guestName || 'Pelanggan Terdaftar';
          const k = o.buyerUserId || `${name}:${o.guestPhone || '-'}`;
          const prev = map.get(k);
          map.set(k, {
            key: k,
            name,
            memberId: null,
            phone: o.guestPhone ?? null,
            ordersCount: (prev?.ordersCount ?? 0) + 1,
            totalSpent: (prev?.totalSpent ?? 0) + o.totalAmount,
            lastOrderAt: prev && prev.lastOrderAt > o.createdAt ? prev.lastOrderAt : o.createdAt,
          });
        }

        return res.json({
          ok: true,
          items: Array.from(map.values()).sort((a, b) => b.lastOrderAt.localeCompare(a.lastOrderAt)),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat daftar pelanggan Hub.',
        });
      }
    }
  );

  app.get(
    '/api/hub/resellers',
    requireApprovedActiveHub('customers'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const [rPos, { orderRows }, posRows] = await Promise.all([
          db
            .select()
            .from(resellerStockOrders)
            .where(
              or(
                eq(resellerStockOrders.sourcePartnerId, ctx.hubPartnerId),
                eq(resellerStockOrders.sourceWarehouseId, ctx.hubWarehouseId)
              )
            ),
          loadHubScopedOrderIds(db, ctx),
          db
            .select()
            .from(hubPosTransactions)
            .where(
              and(
                eq(hubPosTransactions.hubPartnerId, ctx.hubPartnerId),
                eq(hubPosTransactions.buyerType, 'reseller')
              )
            ),
        ]);

        const partnerIds = Array.from(
          new Set<string>([
            ...rPos.map((p) => p.resellerPartnerId),
            ...orderRows.map((o) => o.resellerPartnerId).filter((v): v is string => Boolean(v)),
            ...posRows.map((p) => p.buyerPartnerId).filter((v): v is string => Boolean(v)),
          ])
        );

        if (partnerIds.length === 0) return res.json({ ok: true, items: [] });

        const partners = await db
          .select({
            id: partnerProfiles.id,
            partnerCode: partnerProfiles.partnerCode,
            businessName: partnerProfiles.businessName,
            contactPerson: partnerProfiles.contactPerson,
            cityProvince: partnerProfiles.cityProvince,
            memberId: users.memberId,
          })
          .from(partnerProfiles)
          .innerJoin(users, eq(partnerProfiles.userId, users.id))
          .where(inArray(partnerProfiles.id, partnerIds));

        const items = partners.map((p) => {
          const ownStockOrdersCount =
            rPos.filter((po) => po.resellerPartnerId === p.id).length +
            posRows.filter((pos) => pos.buyerPartnerId === p.id).length;
          const dropshipOrdersCount = orderRows.filter(
            (o) => o.resellerPartnerId === p.id && o.fulfillmentMode !== 'own_stock'
          ).length;
          return {
            partnerId: p.id,
            partnerCode: p.partnerCode,
            memberId: p.memberId,
            businessName: p.businessName,
            contactPerson: p.contactPerson,
            cityProvince: p.cityProvince,
            ownStockOrdersCount,
            dropshipOrdersCount,
          };
        });

        return res.json({ ok: true, items });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat daftar reseller yang dilayani.',
        });
      }
    }
  );

  app.get(
    '/api/hub/reports',
    requireApprovedActiveHub('reports'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        await releaseExpiredUnpaidOrderReservations(db).catch(() => undefined);

        const [posRows, { orderRows, itemsByOrder, payByOrder }, rPos, procRows, costRows, commRows, invBalRows] =
          await Promise.all([
            db
              .select()
              .from(hubPosTransactions)
              .where(eq(hubPosTransactions.hubPartnerId, ctx.hubPartnerId)),
            loadHubScopedOrderIds(db, ctx),
            db
              .select()
              .from(resellerStockOrders)
              .where(
                or(
                  eq(resellerStockOrders.sourcePartnerId, ctx.hubPartnerId),
                  eq(resellerStockOrders.sourceWarehouseId, ctx.hubWarehouseId)
                )
              ),
            db
              .select()
              .from(hubProcurementOrders)
              .where(eq(hubProcurementOrders.hubPartnerId, ctx.hubPartnerId)),
            db
              .select()
              .from(hubOperationalCosts)
              .where(eq(hubOperationalCosts.hubPartnerId, ctx.hubPartnerId))
              .orderBy(desc(hubOperationalCosts.incurredDate)),
            db
              .select()
              .from(commissionRecords)
              .where(
                and(
                  eq(commissionRecords.partnerId, ctx.hubPartnerId),
                  inArray(commissionRecords.status, ['approved', 'credited', 'paid'])
                )
              ),
            db
              .select({
                productId: inventoryBalances.productId,
                variantId: inventoryBalances.variantId,
                quantityAvailable: inventoryBalances.quantityAvailable,
                retailFallback: products.priceAmount,
              })
              .from(inventoryBalances)
              .innerJoin(products, eq(inventoryBalances.productId, products.id))
              .where(eq(inventoryBalances.warehouseId, ctx.hubWarehouseId)),
          ]);

        const invProdIds = Array.from(new Set(invBalRows.map((b) => b.productId).filter(Boolean)));
        const invPriceRows =
          invProdIds.length > 0
            ? await db
                .select()
                .from(productPrices)
                .where(and(inArray(productPrices.productId, invProdIds), eq(productPrices.isActive, true)))
            : [];
        const findInvPrice = (prodId: string, varId: string | null, pType: string) => {
          const exact = invPriceRows.find(
            (p) => p.productId === prodId && p.variantId === varId && p.priceType === pType
          );
          if (exact) return exact.amount;
          return (
            invPriceRows.find((p) => p.productId === prodId && p.variantId === null && p.priceType === pType)
              ?.amount ?? null
          );
        };
        const inventoryValuation = computeHubInventoryValuation(
          invBalRows.map((b) => ({
            quantityAvailable: b.quantityAvailable,
            hubPrice: findInvPrice(b.productId, b.variantId, 'hub'),
            retailPrice: findInvPrice(b.productId, b.variantId, 'retail') ?? b.retailFallback ?? null,
          }))
        );

        const posOrderIds = new Set(posRows.map((p) => p.orderId));
        const posSalesTotal = posRows
          .filter((p) => p.status === 'completed' && p.fulfillmentKind !== 'reseller_stock_purchase')
          .reduce((s, p) => s + p.totalAmount, 0);
        const posResellerStockSales = posRows
          .filter((p) => p.status === 'completed' && p.fulfillmentKind === 'reseller_stock_purchase')
          .reduce((s, p) => s + p.totalAmount, 0);
        const poResellerStockSales = rPos
          .filter((po) => po.status !== 'cancelled')
          .reduce((s, po) => s + po.totalAmount, 0);
        const onlineAndPickupSalesTotal = orderRows
          .filter((o) => !posOrderIds.has(o.id) && o.orderStatus !== 'cancelled')
          .reduce((s, o) => s + o.totalAmount, 0);

        const stockPurchaseTotal = procRows
          .filter((pr) => !['CANCELLED', 'REJECTED'].includes(normalizeHubProcurementStatus(pr.status)))
          .reduce((s, pr) => s + pr.subtotalAmount, 0);
        const shippingCostTotal = procRows
          .filter((pr) => !['CANCELLED', 'REJECTED'].includes(normalizeHubProcurementStatus(pr.status)))
          .reduce((s, pr) => s + pr.shippingCostAmount, 0);
        const operationalCostTotal = costRows.reduce((s, c) => s + c.amount, 0);
        const approvedCommissionTotal = commRows.reduce((s, c) => s + c.commissionAmount, 0);

        let verifiedCogsTotal = 0;
        let hasVerifiedCogs = false;
        let paidHubSalesForCogs = 0;
        for (const o of orderRows) {
          const pay = payByOrder.get(o.id);
          if (o.orderStatus === 'cancelled' || o.orderStatus === 'returned' || o.refundStatus === 'completed') {
            continue;
          }
          if (pay?.paymentStatus !== 'paid') continue;
          const its = itemsByOrder.get(o.id) ?? [];
          let orderHasAllCosts = its.length > 0;
          let orderCostSum = 0;
          for (const it of its) {
            if (it.hubPurchaseCostSnapshot == null) {
              orderHasAllCosts = false;
              break;
            }
            orderCostSum += Number(it.hubPurchaseCostSnapshot);
          }
          if (orderHasAllCosts) {
            hasVerifiedCogs = true;
            verifiedCogsTotal += orderCostSum;
            paidHubSalesForCogs += Number(o.subtotalAmount || o.totalAmount || 0);
          }
        }

        const pendingVerificationPaymentsTotal = orderRows
          .filter((o) => {
            const p = payByOrder.get(o.id);
            return (
              o.orderStatus !== 'cancelled' &&
              p &&
              (p.paymentStatus === 'pending_verification' || p.paymentStatus === 'unpaid')
            );
          })
          .reduce((s, o) => s + o.totalAmount, 0);
        const verifiedCustomerPaymentsTotal = orderRows
          .filter((o) => payByOrder.get(o.id)?.paymentStatus === 'paid')
          .reduce((s, o) => s + Number(payByOrder.get(o.id)?.amountPaid || o.totalAmount || 0), 0);
        const refundedTotal = orderRows
          .filter((o) => o.refundStatus === 'completed' || payByOrder.get(o.id)?.paymentStatus === 'refunded')
          .reduce((s, o) => s + Number(o.refundAmount ?? o.totalAmount ?? 0), 0);

        const orderIds = orderRows.map((o) => o.id);
        const affCommRows =
          orderIds.length > 0
            ? await db
                .select({
                  commissionAmount: commissionRecords.commissionAmount,
                  status: commissionRecords.status,
                })
                .from(commissionRecords)
                .where(inArray(commissionRecords.sourceOrderId, orderIds))
            : [];
        const affiliateCommissionsCoveredByHqTotal = affCommRows
          .filter((c) => !['cancelled', 'rejected', 'reversed'].includes(c.status))
          .reduce((s, c) => s + Number(c.commissionAmount ?? 0), 0);

        const baseSummary = computeHubOperationalReport({
          posSalesTotal,
          resellerStockSalesTotal: posResellerStockSales + poResellerStockSales,
          onlineAndPickupSalesTotal,
          stockPurchaseTotal,
          operationalCostTotal,
          shippingCostTotal,
          verifiedCogsTotal: hasVerifiedCogs ? verifiedCogsTotal : null,
          approvedCommissionTotal,
        });

        const realGrossMarginAmount = hasVerifiedCogs
          ? paidHubSalesForCogs - verifiedCogsTotal
          : null;
        const grossMarginPercent =
          hasVerifiedCogs && paidHubSalesForCogs > 0 && realGrossMarginAmount !== null
            ? Math.round((realGrossMarginAmount / paidHubSalesForCogs) * 10000) / 100
            : null;

        return res.json({
          ok: true,
          summary: {
            ...baseSummary,
            grossProfitAmount: realGrossMarginAmount ?? 0,
            verifiedCogsTotal: hasVerifiedCogs ? verifiedCogsTotal : null,
            paidHubSalesWithCogsTotal: hasVerifiedCogs ? paidHubSalesForCogs : null,
            grossMarginAmount: realGrossMarginAmount,
            grossMarginPercent,
            pendingVerificationPaymentsTotal,
            verifiedCustomerPaymentsTotal,
            refundedTotal,
            hqProcurementPaidTotal: procRows
              .filter((pr) => pr.paymentStatus === 'PAID' || pr.paymentStatus === 'PAYMENT_VERIFIED')
              .reduce((s, pr) => s + Number(pr.totalAmount ?? 0), 0),
            affiliateCommissionsCoveredByHqTotal,
            affiliateCommissionDeductedFromHubTotal: 0,
            inventoryTotalUnits: inventoryValuation.totalUnits,
            inventoryValuationCost: inventoryValuation.valuationCostTotal,
            inventoryValuationRetail: inventoryValuation.valuationRetailTotal,
            inventoryUnpricedSkuCount: inventoryValuation.unpricedCostSkuCount,
          },
          operationalCosts: costRows,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyusun laporan operasional Hub.',
        });
      }
    }
  );

  app.post(
    '/api/hub/operational-costs',
    requireApprovedActiveHub('reports'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const costCategory = String(req.body?.costCategory ?? 'logistics').trim();
      const description = String(req.body?.description ?? '').trim();
      const amount = Math.round(Number(req.body?.amount ?? 0));
      const incurredDate = String(req.body?.incurredDate ?? new Date().toISOString().slice(0, 10)).trim();
      const referenceNumber = req.body?.referenceNumber ? String(req.body.referenceNumber).trim() : null;

      if (description.length < 3 || !Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ ok: false, message: 'Deskripsi dan nominal biaya valid (> 0) wajib diisi.' });
      }

      try {
        const id = crypto.randomUUID();
        await db.insert(hubOperationalCosts).values({
          id,
          hubPartnerId: ctx.hubPartnerId,
          costCategory,
          description,
          amount,
          currency: 'IDR',
          incurredDate,
          referenceNumber,
          recordedByUserId: ctx.userId,
        });
        return res.status(201).json({ ok: true, id, message: 'Biaya operasional Hub dicatat.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mencatat biaya operasional.',
        });
      }
    }
  );

  app.get(
    '/api/hub/notifications',
    requireApprovedActiveHub('notifications'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const items = await db
          .select()
          .from(notifications)
          .where(eq(notifications.recipientUserId, ctx.userId))
          .orderBy(desc(notifications.createdAt))
          .limit(60);
        return res.json({ ok: true, items });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat notifikasi Hub.',
        });
      }
    }
  );

  app.patch(
    '/api/hub/notifications/:id/read',
    requireApprovedActiveHub('notifications'),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const id = String(req.params.id ?? '').trim();
      await db
        .update(notifications)
        .set({ isRead: true, readAt: new Date().toISOString() })
        .where(and(eq(notifications.id, id), eq(notifications.recipientUserId, ctx.userId)));
      return res.json({ ok: true });
    }
  );

  app.get(
    '/api/hub/help-center',
    requireApprovedActiveHub('help_center'),
    async (req: HubAuthedRequest, res: Response) => {
      const ctx = req.hubCtx!;
      return res.json({
        ok: true,
        trainingCenterEnabled: Boolean(ctx.hubProfile.trainingCenterEnabled),
        guides: [
          {
            code: 'SOP-INV',
            title: 'Manajemen Mini Warehouse & Goods Receiving',
            summary:
              'Setiap pengadaan stok harus disetujui Admin dan dikonfirmasi melalui Penerimaan Barang idempoten agar saldo stok akurat dan selisih tercatat.',
          },
          {
            code: 'SOP-DROPSHIP',
            title: 'Pemenuhan Pesanan Dropship Reseller',
            summary:
              'Pastikan pembayaran pesanan berstatus PAID sebelum mengubah status ke READY_TO_SHIP atau SHIPPED. Hub tidak dapat mengubah harga jual maupun melihat margin pribadi Reseller.',
          },
          {
            code: 'SOP-PICKUP',
            title: 'Layanan Pickup Point & Verifikasi Kode Unik',
            summary:
              'Siapkan pesanan terlebih dahulu, klik Siap Diambil untuk menerbitkan Kode Pickup & QR unik, lalu verifikasi kode tersebut saat serah terima barang.',
          },
          {
            code: 'SOP-POS',
            title: 'POS Penjualan Langsung & Struk Resmi',
            summary:
              'Gunakan pemindai SKU/barcode atau pilih produk sesuai tier pembeli (Tamu, Member, Reseller, Hub) mengikuti harga resmi perusahaan.',
          },
        ],
      });
    }
  );

  // ===========================================================================
  // 7. Hub Training Center (Strictly Gated by trainingCenterEnabled)
  // ===========================================================================
  function requireTrainingCenterEnabled(req: HubAuthedRequest, res: Response, next: NextFunction) {
    if (!req.hubCtx?.hubProfile.trainingCenterEnabled) {
      return res.status(403).json({
        ok: false,
        code: 'TRAINING_CENTER_DISABLED',
        message: 'Modul Training Center belum diaktifkan oleh Administrator perusahaan untuk Hub ini.',
      });
    }
    return next();
  }

  app.get(
    '/api/hub/training',
    requireApprovedActiveHub('help_center'),
    requireTrainingCenterEnabled,
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const [events, regs] = await Promise.all([
          db
            .select()
            .from(hubTrainingEvents)
            .where(eq(hubTrainingEvents.hubPartnerId, ctx.hubPartnerId))
            .orderBy(desc(hubTrainingEvents.scheduledStartAt)),
          db
            .select()
            .from(hubTrainingRegistrations)
            .where(eq(hubTrainingRegistrations.hubPartnerId, ctx.hubPartnerId))
            .orderBy(desc(hubTrainingRegistrations.createdAt)),
        ]);

        const regsByEvent = new Map<string, typeof regs>();
        for (const r of regs) {
          const list = regsByEvent.get(r.eventId) ?? [];
          list.push(r);
          regsByEvent.set(r.eventId, list);
        }

        return res.json({
          ok: true,
          events: events.map((ev) => ({
            ...ev,
            registrations: regsByEvent.get(ev.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          events: [],
          message: err instanceof Error ? err.message : 'Gagal memuat modul Training Center Hub.',
        });
      }
    }
  );

  app.post(
    '/api/hub/training/events',
    requireApprovedActiveHub('help_center'),
    requireTrainingCenterEnabled,
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const title = String(req.body?.title ?? '').trim();
      const topic = String(req.body?.topic ?? '').trim();
      const description = req.body?.description ? String(req.body.description).trim() : null;
      const trainerName = req.body?.trainerName ? String(req.body.trainerName).trim() : null;
      const locationDetail = req.body?.locationDetail ? String(req.body.locationDetail).trim() : ctx.hubName;
      const scheduledStartAt = String(req.body?.scheduledStartAt ?? '').trim();
      const scheduledEndAt = req.body?.scheduledEndAt ? String(req.body.scheduledEndAt).trim() : null;
      const maxParticipants = req.body?.maxParticipants ? Math.max(1, Math.floor(Number(req.body.maxParticipants))) : null;

      if (title.length < 3 || topic.length < 3 || !scheduledStartAt) {
        return res.status(400).json({ ok: false, message: 'Judul, topik, dan jadwal mulai pelatihan wajib diisi.' });
      }

      try {
        const id = crypto.randomUUID();
        await db.insert(hubTrainingEvents).values({
          id,
          hubPartnerId: ctx.hubPartnerId,
          title,
          topic,
          description,
          trainerName,
          locationDetail,
          scheduledStartAt,
          scheduledEndAt,
          maxParticipants,
          status: 'scheduled',
          createdByUserId: ctx.userId,
        });
        return res.status(201).json({ ok: true, id, message: 'Jadwal pelatihan mitra ditambahkan.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan jadwal pelatihan.',
        });
      }
    }
  );

  app.post(
    '/api/hub/training/events/:id/registrations',
    requireApprovedActiveHub('help_center'),
    requireTrainingCenterEnabled,
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const eventId = String(req.params.id ?? '').trim();
      const participantName = String(req.body?.participantName ?? '').trim();
      const participantMemberId = req.body?.participantMemberId ? String(req.body.participantMemberId).trim().toUpperCase() : null;
      const participantPhone = req.body?.participantPhone ? String(req.body.participantPhone).trim() : null;

      if (participantName.length < 2) {
        return res.status(400).json({ ok: false, message: 'Nama peserta pelatihan wajib diisi.' });
      }

      try {
        const evRows = await db
          .select()
          .from(hubTrainingEvents)
          .where(and(eq(hubTrainingEvents.id, eventId), eq(hubTrainingEvents.hubPartnerId, ctx.hubPartnerId)))
          .limit(1);
        if (evRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Sesi pelatihan tidak ditemukan di Hub ini.' });
        }

        const id = crypto.randomUUID();
        await db.insert(hubTrainingRegistrations).values({
          id,
          eventId,
          hubPartnerId: ctx.hubPartnerId,
          participantMemberId,
          participantName,
          participantPhone,
          attendanceStatus: 'registered',
        });
        return res.status(201).json({ ok: true, id, message: 'Peserta berhasil didaftarkan.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal mendaftarkan peserta pelatihan.',
        });
      }
    }
  );

  app.patch(
    '/api/hub/training/registrations/:id',
    requireApprovedActiveHub('help_center'),
    requireTrainingCenterEnabled,
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const regId = String(req.params.id ?? '').trim();
      const attendanceStatus = String(req.body?.attendanceStatus ?? '').trim();

      if (!['registered', 'attended', 'absent', 'cancelled'].includes(attendanceStatus)) {
        return res.status(400).json({ ok: false, message: 'Status kehadiran tidak valid.' });
      }

      await db
        .update(hubTrainingRegistrations)
        .set({ attendanceStatus })
        .where(
          and(
            eq(hubTrainingRegistrations.id, regId),
            eq(hubTrainingRegistrations.hubPartnerId, ctx.hubPartnerId)
          )
        );
      return res.json({ ok: true, message: 'Status kehadiran peserta diperbarui.' });
    }
  );

  // ===========================================================================
  // 8. Hub Payment Profile, Order Payment Verification, Refunds, Returns & Webhook
  // ===========================================================================
  app.get('/api/hub/payment-profile', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const pp = user.partnerProfile;
    if (!pp || pp.partnerTier !== 'dgoinks_hub') {
      return res.status(403).json({
        ok: false,
        message: 'Hanya mitra DGOINKS Hub yang dapat mengakses profil rekening dan QRIS Hub.',
      });
    }

    try {
      const hp = await ensureHubProfileRecord(db, pp, user.id);
      const historyRows = await db
        .select()
        .from(hubPaymentProfileHistory)
        .where(eq(hubPaymentProfileHistory.hubPartnerId, pp.id))
        .orderBy(desc(hubPaymentProfileHistory.createdAt))
        .limit(30);

      return res.json({
        ok: true,
        profile: buildHubPaymentProfileView(hp, { maskAccountNumber: false }),
        history: historyRows,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat profil pembayaran Hub.',
      });
    }
  });

  app.put('/api/hub/payment-profile', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const pp = user.partnerProfile;
    if (!pp || pp.partnerTier !== 'dgoinks_hub') {
      return res.status(403).json({
        ok: false,
        message: 'Hanya mitra DGOINKS Hub yang dapat mengatur rekening dan QRIS Hub.',
      });
    }

    try {
      const hp = await ensureHubProfileRecord(db, pp, user.id);
      if (!['APPROVED', 'ACTIVE'].includes(hp.operationalStatus)) {
        return res.status(403).json({
          ok: false,
          message: `Profil pembayaran tidak dapat diubah pada status Hub "${hp.operationalStatus}".`,
        });
      }

      const validation = validateHubPaymentProfileInput({
        paymentBankName: req.body?.paymentBankName ?? req.body?.bankName,
        paymentAccountNumber: req.body?.paymentAccountNumber ?? req.body?.accountNumber,
        paymentAccountHolder: req.body?.paymentAccountHolder ?? req.body?.accountHolder,
        paymentQrisMerchantId: req.body?.paymentQrisMerchantId ?? req.body?.qrisMerchantId,
        paymentQrisPayload: req.body?.paymentQrisPayload ?? req.body?.qrisPayload,
        paymentQrisImageUrl: req.body?.paymentQrisImageUrl ?? req.body?.qrisImageUrl,
        paymentMethods: req.body?.paymentMethods ?? req.body?.methods,
        paymentIsPersonalAccount: req.body?.paymentIsPersonalAccount ?? req.body?.isPersonalAccount,
      });

      if (!validation.valid) {
        return res.status(400).json({ ok: false, message: validation.message });
      }

      const prevSnap = extractHubPaymentSnapshot(hp);
      const prevStatus = normalizeHubPaymentVerificationStatus(hp.paymentVerificationStatus);
      const criticalChanged = detectCriticalPaymentProfileChange(hp, validation.normalized);
      const nextStatus =
        prevStatus === 'VERIFIED' && !criticalChanged
          ? 'VERIFIED'
          : 'PENDING_VERIFICATION';
      const verificationReset = prevStatus === 'VERIFIED' && nextStatus === 'PENDING_VERIFICATION';
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx
          .update(hubProfiles)
          .set({
            paymentBankName: validation.normalized.paymentBankName,
            paymentAccountNumber: validation.normalized.paymentAccountNumber,
            paymentAccountHolder: validation.normalized.paymentAccountHolder,
            paymentQrisMerchantId: validation.normalized.paymentQrisMerchantId,
            paymentQrisPayload: validation.normalized.paymentQrisPayload,
            paymentQrisImageUrl: validation.normalized.paymentQrisImageUrl,
            paymentMethodsJson: JSON.stringify(validation.normalized.paymentMethods),
            paymentIsPersonalAccount: validation.normalized.paymentIsPersonalAccount,
            paymentVerificationStatus: nextStatus,
            paymentRejectedReason: nextStatus === 'PENDING_VERIFICATION' ? null : hp.paymentRejectedReason,
            ...(verificationReset
              ? {
                  paymentVerifiedAt: null,
                  paymentVerifiedByUserId: null,
                  paymentPersonalAccountApprovedByUserId: null,
                }
              : {}),
            paymentProfileUpdatedAt: nowIso,
            updatedAt: nowIso,
          })
          .where(eq(hubProfiles.id, hp.id));

        await recordHubPaymentProfileHistoryTx(tx, {
          hubPartnerId: pp.id,
          changedByUserId: user.id,
          actorRole: user.roleCode,
          actionType: prevStatus === 'UNCONFIGURED' ? 'created' : 'updated',
          previousSnapshot: prevSnap,
          newSnapshot: {
            bankName: validation.normalized.paymentBankName,
            accountNumber: validation.normalized.paymentAccountNumber,
            accountHolder: validation.normalized.paymentAccountHolder,
            qrisMerchantId: validation.normalized.paymentQrisMerchantId,
            qrisPayload: validation.normalized.paymentQrisPayload,
            qrisImageUrl: validation.normalized.paymentQrisImageUrl,
            isPersonalAccount: validation.normalized.paymentIsPersonalAccount,
            methods: validation.normalized.paymentMethods,
          },
          previousVerificationStatus: prevStatus,
          nextVerificationStatus: nextStatus,
          reason: verificationReset
            ? 'Perubahan data rekening/QRIS mereset status verifikasi menjadi PENDING_VERIFICATION.'
            : 'Pembaruan profil pembayaran Hub.',
        });
      });

      const updatedRows = await db
        .select()
        .from(hubProfiles)
        .where(eq(hubProfiles.id, hp.id))
        .limit(1);

      await writeAuditLog(db, user.id, 'hub_payment_profile_updated', 'hub_profiles', hp.id, {
        hubPartnerId: pp.id,
        previousStatus: prevStatus,
        nextStatus,
        verificationReset,
      });

      if (nextStatus === 'PENDING_VERIFICATION') {
        await emitAdminNotification(db, {
          category: 'partner_application',
          title: `Verifikasi Rekening / QRIS Hub (${pp.partnerCode})`,
          message: `${pp.businessName} mengajukan verifikasi rekening/QRIS penerima pembayaran pelanggan.`,
          severity: 'info',
          targetEntity: 'hub_profiles',
          targetId: pp.id,
          createdByUserId: user.id,
        });
      }

      return res.json({
        ok: true,
        verificationReset,
        profile: buildHubPaymentProfileView(updatedRows[0], { maskAccountNumber: false }),
        message: verificationReset
          ? 'Perubahan data rekening/QRIS tersimpan. Status verifikasi direset ke Menunggu Verifikasi Admin.'
          : nextStatus === 'PENDING_VERIFICATION'
            ? 'Profil rekening & QRIS Hub tersimpan dan menunggu verifikasi Administrator.'
            : 'Pengaturan metode pembayaran Hub diperbarui.',
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menyimpan profil pembayaran Hub.',
      });
    }
  });

  app.post(
    '/api/hub/orders/:id/verify-payment',
    requireApprovedActiveHub(['incoming_orders', 'delivery_orders']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const orderId = String(req.params.id ?? '').trim();
      const decision = String(req.body?.decision ?? 'verify').trim().toLowerCase();
      const reasonInput = String(req.body?.reason ?? req.body?.notes ?? '').trim();

      if (decision !== 'verify' && decision !== 'reject') {
        return res.status(400).json({ ok: false, message: 'Keputusan verifikasi harus "verify" atau "reject".' });
      }
      if (decision === 'reject' && reasonInput.length < 3) {
        return res.status(400).json({
          ok: false,
          message: 'Alasan penolakan bukti pembayaran minimal 3 karakter wajib diisi.',
        });
      }

      try {
        const [orderRows, payRows] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
          db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1),
        ]);

        if (orderRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan tidak ditemukan.' });
        }
        const order = orderRows[0];
        if (order.fulfillmentPartnerId !== ctx.hubPartnerId && order.warehouseId !== ctx.hubWarehouseId) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak berwenang memverifikasi pembayaran pesanan milik DGOINKS Hub lain.',
          });
        }
        if (order.orderStatus === 'cancelled' || order.orderStatus === 'returned') {
          return res.status(400).json({
            ok: false,
            message: 'Pesanan yang sudah dibatalkan/diretur tidak dapat diverifikasi pembayarannya.',
          });
        }

        const pay = payRows[0];
        if (!pay) {
          return res.status(404).json({ ok: false, message: 'Catatan pembayaran pesanan tidak ditemukan.' });
        }

        const guard = canVerifyOrRejectHubOrderPayment(pay.paymentStatus, decision as 'verify' | 'reject');
        if (!guard.allowed) {
          return res.status(guard.statusCode ?? 409).json({
            ok: false,
            alreadyPaid: pay.paymentStatus === 'paid',
            message: guard.message,
          });
        }

        const nowIso = new Date().toISOString();

        if (decision === 'verify') {
          await db.transaction(async (tx) => {
            await tx
              .update(payments)
              .set({
                paymentStatus: 'paid',
                amountPaid: order.totalAmount,
                paidAt: pay.paidAt || nowIso,
                recipientType: 'dgoinks_hub',
                recipientPartnerId: ctx.hubPartnerId,
                verifiedByUserId: ctx.userId,
                verifiedAt: nowIso,
                rejectedByUserId: null,
                rejectedReason: null,
              })
              .where(eq(payments.id, pay.id));

            if (['pending', 'awaiting_payment', 'pending_payment', 'payment_pending_verification'].includes(order.orderStatus)) {
              await tx
                .update(orders)
                .set({
                  orderStatus: 'paid',
                  updatedAt: nowIso,
                })
                .where(eq(orders.id, order.id));

              await tx.insert(orderStatusHistory).values({
                id: crypto.randomUUID(),
                orderId: order.id,
                fromStatus: order.orderStatus,
                toStatus: 'paid',
                changedByUserId: ctx.userId,
                reason: reasonInput || `Pembayaran ke rekening/QRIS ${ctx.hubName} diverifikasi Lunas.`,
              });
            }

            await syncHubPosSettlementOnOrderPaidTx(tx, {
              orderId: order.id,
              paymentId: pay.id,
              verifiedByUserId: ctx.userId,
              action: 'VERIFY_PAID',
              referenceNumber: pay.paymentReference,
              notes: reasonInput || null,
              nowIso,
            });

            await tx.insert(financialAuditLogs).values({
              id: crypto.randomUUID(),
              actorUserId: ctx.userId,
              actorRole: 'hub_operator',
              eventType: 'hub_customer_payment_verified',
              action: 'verify_paid',
              targetTable: 'payments',
              targetId: pay.id,
              amount: order.totalAmount,
              currency: order.currency,
              detailsJson: JSON.stringify({
                orderId: order.id,
                orderNumber: order.orderNumber,
                hubPartnerId: ctx.hubPartnerId,
                paymentReference: pay.paymentReference,
              }),
            });
          });

          const commRes = await evaluateAndRecordOrderCommissions(db, order.id, ctx.userId).catch(() => ({
            createdCount: 0,
          }));
          if (order.orderChannel === 'hub_pos') {
            await autoApproveCommissionOnOrderDelivered(db, order.id, ctx.userId).catch(() => undefined);
          }

          if (order.buyerUserId) {
            await createAndQueueBusinessNotification(db, {
              recipientUserId: order.buyerUserId,
              category: 'payment',
              messageGroup: 'transactional',
              notificationType: 'payment_verified',
              title: `Pembayaran Pesanan ${order.orderNumber} Diterima Hub`,
              message: `${ctx.hubName} telah memverifikasi pembayaran Anda senilai Rp ${order.totalAmount.toLocaleString('id-ID')}. Pesanan segera diproses.`,
              relatedEntityType: 'orders',
              relatedRecordId: order.id,
              priority: 'high',
              idempotencyKey: `hub_pay_verified:${order.id}`,
            });
          }

          await writeAuditLog(db, ctx.userId, 'hub_order_payment_verified', 'orders', order.id, {
            orderNumber: order.orderNumber,
            amountPaid: order.totalAmount,
            commissionsCreated: commRes.createdCount,
          });

          return res.json({
            ok: true,
            paymentStatus: 'paid',
            commissionsCreated: commRes.createdCount,
            message: `Pembayaran pesanan ${order.orderNumber} berhasil diverifikasi LUNAS oleh ${ctx.hubName}.`,
          });
        }

        // Reject decision
        await db.transaction(async (tx) => {
          await tx
            .update(payments)
            .set({
              paymentStatus: 'failed',
              rejectedByUserId: ctx.userId,
              rejectedReason: reasonInput,
              verifiedByUserId: null,
              verifiedAt: null,
            })
            .where(eq(payments.id, pay.id));

          await tx
            .update(orders)
            .set({
              orderStatus: 'pending_payment',
              updatedAt: nowIso,
            })
            .where(eq(orders.id, order.id));

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId: order.id,
            fromStatus: order.orderStatus,
            toStatus: 'pending_payment',
            changedByUserId: ctx.userId,
            reason: `Bukti pembayaran ditolak oleh ${ctx.hubName}: ${reasonInput}`,
          });

          await tx.insert(financialAuditLogs).values({
            id: crypto.randomUUID(),
            actorUserId: ctx.userId,
            actorRole: 'hub_operator',
            eventType: 'hub_customer_payment_rejected',
            action: 'reject_payment_proof',
            targetTable: 'payments',
            targetId: pay.id,
            amount: order.totalAmount,
            currency: order.currency,
            detailsJson: JSON.stringify({
              orderId: order.id,
              orderNumber: order.orderNumber,
              hubPartnerId: ctx.hubPartnerId,
              reason: reasonInput,
            }),
          });
        });

        await cancelOrReverseOrderCommissions(
          db,
          order.id,
          ctx.userId,
          `Bukti pembayaran ditolak Hub: ${reasonInput}`
        ).catch(() => undefined);

        if (order.buyerUserId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'payment',
            messageGroup: 'transactional',
            notificationType: 'payment_rejected',
            title: `Bukti Pembayaran ${order.orderNumber} Perlu Diunggah Ulang`,
            message: `${ctx.hubName} menolak verifikasi bukti pembayaran Anda: ${reasonInput}. Silakan unggah ulang bukti transfer yang valid.`,
            relatedEntityType: 'orders',
            relatedRecordId: order.id,
            priority: 'high',
            idempotencyKey: `hub_pay_rejected:${order.id}:${Date.now()}`,
          });
        }

        await writeAuditLog(db, ctx.userId, 'hub_order_payment_rejected', 'orders', order.id, {
          orderNumber: order.orderNumber,
          reason: reasonInput,
        });

        return res.json({
          ok: true,
          paymentStatus: 'failed',
          orderStatus: 'pending_payment',
          message: `Bukti pembayaran ${order.orderNumber} ditolak dan pembeli diminta mengunggah ulang.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memverifikasi pembayaran pesanan.',
        });
      }
    }
  );

  app.post(
    '/api/hub/orders/:id/refund',
    requireApprovedActiveHub(['incoming_orders', 'delivery_orders']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const orderId = String(req.params.id ?? '').trim();
      const refundReason = String(req.body?.refundReason ?? req.body?.reason ?? '').trim();
      const refundMethod = String(req.body?.refundMethod ?? 'bank_transfer').trim();
      const refundReference = String(req.body?.refundReference ?? '').trim();
      const refundProofUrl =
        typeof req.body?.refundProofUrl === 'string' && req.body.refundProofUrl.trim()
          ? req.body.refundProofUrl.trim()
          : null;

      if (refundReason.length < 3) {
        return res.status(400).json({ ok: false, message: 'Alasan refund minimal 3 karakter wajib diisi.' });
      }
      if (!refundReference && !refundProofUrl) {
        return res.status(400).json({
          ok: false,
          message: 'Nomor referensi atau tautan bukti transfer pengembalian dana wajib dilampirkan.',
        });
      }

      try {
        const [orderRows, payRows, itemRows] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
          db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1),
          db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
        ]);
        if (orderRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Pesanan tidak ditemukan.' });
        }
        const order = orderRows[0];
        if (order.fulfillmentPartnerId !== ctx.hubPartnerId && order.warehouseId !== ctx.hubWarehouseId) {
          return res.status(403).json({ ok: false, message: 'Anda tidak berwenang memproses refund Hub lain.' });
        }
        const pay = payRows[0];
        if (!pay || (pay.paymentStatus !== 'paid' && pay.paymentStatus !== 'refunded')) {
          return res.status(400).json({
            ok: false,
            message: 'Refund hanya berlaku untuk pesanan yang pembayarannya sudah diterima Hub (PAID).',
          });
        }
        if (order.refundStatus === 'completed' || pay.paymentStatus === 'refunded') {
          return res.status(400).json({ ok: false, message: 'Refund pesanan ini sudah diselesaikan sebelumnya.' });
        }

        const requestedAmount =
          req.body?.refundAmount != null ? Math.round(Number(req.body.refundAmount)) : order.totalAmount;
        if (!Number.isFinite(requestedAmount) || requestedAmount <= 0 || requestedAmount > order.totalAmount) {
          return res.status(400).json({
            ok: false,
            message: `Nominal refund harus berada di antara Rp 1 s.d. Rp ${order.totalAmount.toLocaleString('id-ID')}.`,
          });
        }

        const nowIso = new Date().toISOString();
        const nextOrderStatus = order.orderStatus === 'returned' ? 'returned' : 'cancelled';
        const wasReserved = isStockReservedStatus(order.orderStatus as OrderStatus);

        await db.transaction(async (tx) => {
          await tx
            .update(orders)
            .set({
              orderStatus: nextOrderStatus,
              fulfillmentStatus: nextOrderStatus,
              refundStatus: 'completed',
              refundedAt: nowIso,
              refundAmount: requestedAmount,
              refundMethod,
              refundReference: refundReference || null,
              refundProofUrl,
              refundReason,
              refundInitiatedByUserId: order.refundInitiatedByUserId ?? ctx.userId,
              refundCompletedByUserId: ctx.userId,
              updatedAt: nowIso,
            })
            .where(eq(orders.id, order.id));

          await tx
            .update(payments)
            .set({
              paymentStatus: 'refunded',
            })
            .where(eq(payments.id, pay.id));

          await tx
            .update(hubPosTransactions)
            .set({
              status: 'refunded',
            })
            .where(eq(hubPosTransactions.orderId, order.id));

          await tx
            .update(hubPickupRecords)
            .set({ status: 'CANCELLED', updatedAt: nowIso })
            .where(eq(hubPickupRecords.orderId, order.id));

          if (wasReserved) {
            await releaseOrderStockReservationsTx(tx, {
              orderId: order.id,
              orderNumber: order.orderNumber,
              fallbackWarehouseId: ctx.hubWarehouseId,
              items: itemRows,
              actorUserId: ctx.userId,
              reason: `Refund pesanan ${order.orderNumber}: ${refundReason}`,
            });
          }

          await tx.insert(orderStatusHistory).values({
            id: crypto.randomUUID(),
            orderId: order.id,
            fromStatus: order.orderStatus,
            toStatus: nextOrderStatus,
            changedByUserId: ctx.userId,
            reason: `Refund langsung dari Hub (${refundMethod} · ${refundReference || 'bukti terlampir'}): ${refundReason}`,
          });

          await tx.insert(financialAuditLogs).values({
            id: crypto.randomUUID(),
            actorUserId: ctx.userId,
            actorRole: 'hub_operator',
            eventType: 'hub_customer_refund_completed',
            action: 'refund_completed',
            targetTable: 'orders',
            targetId: order.id,
            amount: requestedAmount,
            currency: order.currency,
            detailsJson: JSON.stringify({
              orderNumber: order.orderNumber,
              hubPartnerId: ctx.hubPartnerId,
              refundMethod,
              refundReference,
              refundReason,
            }),
          });
        });

        await cancelOrReverseOrderCommissions(
          db,
          order.id,
          ctx.userId,
          `Pesanan ${order.orderNumber} di-refund oleh Hub: ${refundReason}`
        ).catch(() => undefined);

        if (order.buyerUserId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'payment',
            messageGroup: 'transactional',
            notificationType: 'refund_completed',
            title: `Pengembalian Dana ${order.orderNumber} Selesai`,
            message: `${ctx.hubName} telah mengirimkan pengembalian dana sebesar Rp ${requestedAmount.toLocaleString('id-ID')} (${refundReference || refundMethod}).`,
            relatedEntityType: 'orders',
            relatedRecordId: order.id,
            priority: 'high',
            idempotencyKey: `hub_refund_done:${order.id}`,
          });
        }

        await writeAuditLog(db, ctx.userId, 'hub_order_refund_completed', 'orders', order.id, {
          orderNumber: order.orderNumber,
          refundAmount: requestedAmount,
          refundMethod,
          refundReference,
        });

        return res.json({
          ok: true,
          refundStatus: 'completed',
          paymentStatus: 'refunded',
          refundAmount: requestedAmount,
          message: `Refund Rp ${requestedAmount.toLocaleString('id-ID')} untuk pesanan ${order.orderNumber} dicatat selesai & komisi affiliate dibatalkan.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses pengembalian dana Hub.',
        });
      }
    }
  );

  app.get(
    '/api/hub/returns',
    requireApprovedActiveHub(['incoming_orders', 'delivery_orders']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      try {
        const retRows = await db
          .select({
            id: returns.id,
            returnNumber: returns.returnNumber,
            orderId: returns.orderId,
            warehouseId: returns.warehouseId,
            status: returns.status,
            reason: returns.reason,
            inspectionNotes: returns.inspectionNotes,
            refundPrepStatus: returns.refundPrepStatus,
            createdAt: returns.createdAt,
            updatedAt: returns.updatedAt,
            orderNumber: orders.orderNumber,
            orderTotalAmount: orders.totalAmount,
            fulfillmentPartnerId: orders.fulfillmentPartnerId,
            refundStatus: orders.refundStatus,
            refundAmount: orders.refundAmount,
          })
          .from(returns)
          .innerJoin(orders, eq(returns.orderId, orders.id))
          .where(
            or(
              eq(returns.warehouseId, ctx.hubWarehouseId),
              eq(orders.fulfillmentPartnerId, ctx.hubPartnerId)
            )
          )
          .orderBy(desc(returns.createdAt));

        const retIds = retRows.map((r) => r.id);
        const itemRows =
          retIds.length > 0
            ? await db.select().from(returnItems).where(inArray(returnItems.returnId, retIds))
            : [];

        const itemsByRet = new Map<string, typeof itemRows>();
        for (const it of itemRows) {
          const list = itemsByRet.get(it.returnId) ?? [];
          list.push(it);
          itemsByRet.set(it.returnId, list);
        }

        return res.json({
          ok: true,
          items: retRows.map((r) => ({
            ...r,
            items: itemsByRet.get(r.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          items: [],
          message: err instanceof Error ? err.message : 'Gagal memuat daftar retur Hub.',
        });
      }
    }
  );

  app.post(
    '/api/hub/returns/:id/process',
    requireApprovedActiveHub(['incoming_orders', 'delivery_orders']),
    async (req: HubAuthedRequest, res: Response) => {
      const db = getDb()!;
      const ctx = req.hubCtx!;
      const returnId = String(req.params.id ?? '').trim();
      const decision = String(req.body?.decision ?? 'approve_restock').trim();
      const inspectionNotes = req.body?.inspectionNotes
        ? String(req.body.inspectionNotes).trim()
        : null;
      const itemAdjustments = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!['approve_restock', 'approve_damaged', 'reject', 'complete_refund'].includes(decision)) {
        return res.status(400).json({ ok: false, message: 'Keputusan pemrosesan retur Hub tidak valid.' });
      }

      try {
        const retRows = await db.select().from(returns).where(eq(returns.id, returnId)).limit(1);
        if (retRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Permintaan retur tidak ditemukan.' });
        }
        const ret = retRows[0];

        const [orderRows, retItemRows] = await Promise.all([
          db.select().from(orders).where(eq(orders.id, ret.orderId)).limit(1),
          db.select().from(returnItems).where(eq(returnItems.returnId, ret.id)),
        ]);
        const order = orderRows[0];
        if (
          !order ||
          (ret.warehouseId !== ctx.hubWarehouseId && order.fulfillmentPartnerId !== ctx.hubPartnerId)
        ) {
          return res.status(403).json({
            ok: false,
            message: 'Anda tidak berwenang memproses retur milik Hub lain.',
          });
        }

        const nowIso = new Date().toISOString();

        if (decision === 'reject') {
          await db
            .update(returns)
            .set({
              status: 'rejected',
              inspectionNotes,
              inspectedByUserId: ctx.userId,
              updatedAt: nowIso,
            })
            .where(eq(returns.id, ret.id));
          await writeAuditLog(db, ctx.userId, 'hub_return_rejected', 'returns', ret.id, {
            returnNumber: ret.returnNumber,
            inspectionNotes,
          });
          return res.json({ ok: true, status: 'rejected', message: `Retur ${ret.returnNumber} ditolak.` });
        }

        const adjMap = new Map<string, { restock: number; damaged: number }>();
        for (const row of itemAdjustments) {
          const itemId = String(row?.itemId ?? '').trim();
          if (itemId) {
            adjMap.set(itemId, {
              restock: Math.max(0, Math.floor(Number(row?.quantityApprovedRestock ?? 0))),
              damaged: Math.max(0, Math.floor(Number(row?.quantityDamaged ?? 0))),
            });
          }
        }

        await db.transaction(async (tx) => {
          for (const item of retItemRows) {
            const explicit = adjMap.get(item.id);
            const restockQty = explicit
              ? explicit.restock
              : decision === 'approve_damaged'
                ? 0
                : item.quantityRequested;
            const damagedQty = explicit
              ? explicit.damaged
              : decision === 'approve_damaged'
                ? item.quantityRequested
                : 0;

            await tx
              .update(returnItems)
              .set({
                quantityApprovedRestock: restockQty,
                quantityDamaged: damagedQty,
                conditionStatus: damagedQty > 0 && restockQty === 0 ? 'damaged' : 'inspected',
              })
              .where(eq(returnItems.id, item.id));

            if (restockQty > 0) {
              const { beforeAvailable, afterAvailable } = await upsertBalanceAndSyncLegacyStock(tx, {
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: ctx.hubWarehouseId,
                availableDelta: restockQty,
              });
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: ctx.hubWarehouseId,
                movementType: 'return_restock',
                quantityDelta: restockQty,
                quantityBefore: beforeAvailable,
                quantityAfter: afterAvailable,
                referenceType: 'return',
                referenceId: ret.id,
                stockOwnerType: 'hub',
                stockOwnerPartnerId: ctx.hubPartnerId,
                reason: `Restock barang retur baik (${ret.returnNumber})`,
                actorUserId: ctx.userId,
              });
            }

            if (damagedQty > 0) {
              const variantKey = item.variantId || '__BASE__';
              const [existingBal] = await tx
                .select()
                .from(inventoryBalances)
                .where(
                  and(
                    eq(inventoryBalances.warehouseId, ctx.hubWarehouseId),
                    eq(inventoryBalances.productId, item.productId),
                    eq(inventoryBalances.variantKey, variantKey)
                  )
                )
                .limit(1);
              const existingExt = await tx
                .select()
                .from(hubStockExtensions)
                .where(
                  and(
                    eq(hubStockExtensions.warehouseId, ctx.hubWarehouseId),
                    eq(hubStockExtensions.productId, item.productId),
                    eq(hubStockExtensions.variantKey, variantKey)
                  )
                )
                .limit(1);

              if (existingExt.length > 0) {
                await tx
                  .update(hubStockExtensions)
                  .set({
                    quantityUnsellable: existingExt[0].quantityUnsellable + damagedQty,
                    updatedByUserId: ctx.userId,
                    updatedAt: nowIso,
                  })
                  .where(eq(hubStockExtensions.id, existingExt[0].id));
              } else {
                await tx.insert(hubStockExtensions).values({
                  id: crypto.randomUUID(),
                  warehouseId: ctx.hubWarehouseId,
                  productId: item.productId,
                  variantId: item.variantId,
                  variantKey,
                  quantityUnsellable: damagedQty,
                  minStockThreshold: existingBal?.reorderThreshold ?? 5,
                  updatedByUserId: ctx.userId,
                  updatedAt: nowIso,
                });
              }

              const currentAvail = existingBal?.quantityAvailable ?? 0;
              await tx.insert(inventoryMovements).values({
                id: crypto.randomUUID(),
                productId: item.productId,
                variantId: item.variantId,
                warehouseId: ctx.hubWarehouseId,
                movementType: 'damage_writeoff',
                quantityDelta: 0,
                quantityBefore: currentAvail,
                quantityAfter: currentAvail,
                referenceType: 'return',
                referenceId: ret.id,
                stockOwnerType: 'hub',
                stockOwnerPartnerId: ctx.hubPartnerId,
                reason: `Karantina barang retur rusak (${ret.returnNumber}): ${damagedQty} unit`,
                actorUserId: ctx.userId,
              });
            }
          }

          const finalRetStatus =
            decision === 'complete_refund'
              ? 'completed'
              : decision === 'approve_damaged'
                ? 'approved_damaged'
                : 'approved_restock';

          await tx
            .update(returns)
            .set({
              status: finalRetStatus,
              inspectionNotes,
              inspectedByUserId: ctx.userId,
              refundPrepStatus: decision === 'complete_refund' ? 'completed' : 'ready_for_manual_settlement',
              updatedAt: nowIso,
            })
            .where(eq(returns.id, ret.id));

          if (decision === 'complete_refund') {
            const refundAmt =
              req.body?.refundAmount != null
                ? Math.min(order.totalAmount, Math.max(1, Math.round(Number(req.body.refundAmount))))
                : order.totalAmount;
            const refundRef = req.body?.refundReference
              ? String(req.body.refundReference).trim()
              : ret.returnNumber;
            const refundMeth = req.body?.refundMethod
              ? String(req.body.refundMethod).trim()
              : 'bank_transfer';

            await tx
              .update(orders)
              .set({
                orderStatus: 'returned',
                fulfillmentStatus: 'returned',
                refundStatus: 'completed',
                refundedAt: nowIso,
                refundAmount: refundAmt,
                refundMethod: refundMeth,
                refundReference: refundRef,
                refundReason: inspectionNotes || ret.reason,
                refundCompletedByUserId: ctx.userId,
                updatedAt: nowIso,
              })
              .where(eq(orders.id, order.id));

            await tx
              .update(payments)
              .set({ paymentStatus: 'refunded' })
              .where(eq(payments.orderId, order.id));

            await tx.insert(financialAuditLogs).values({
              id: crypto.randomUUID(),
              actorUserId: ctx.userId,
              actorRole: 'hub_operator',
              eventType: 'hub_return_refund_completed',
              action: 'return_refund_completed',
              targetTable: 'returns',
              targetId: ret.id,
              amount: refundAmt,
              currency: order.currency,
              detailsJson: JSON.stringify({
                returnNumber: ret.returnNumber,
                orderNumber: order.orderNumber,
                refundRef,
                refundMeth,
              }),
            });
          } else {
            await tx
              .update(orders)
              .set({
                orderStatus: 'returned',
                fulfillmentStatus: 'returned',
                updatedAt: nowIso,
              })
              .where(eq(orders.id, order.id));
          }
        });

        await cancelOrReverseOrderCommissions(
          db,
          order.id,
          ctx.userId,
          `Retur ${ret.returnNumber} disetujui oleh Hub ${ctx.hubName}`
        ).catch(() => undefined);

        await writeAuditLog(db, ctx.userId, 'hub_return_processed', 'returns', ret.id, {
          returnNumber: ret.returnNumber,
          decision,
        });

        return res.json({
          ok: true,
          message: `Retur ${ret.returnNumber} berhasil diproses (${decision}).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memproses retur Hub.',
        });
      }
    }
  );

  // Payment Gateway Webhook for Direct Hub Payments (HMAC-SHA256 verified against PAYMENT_WEBHOOK_SECRET)
  app.post('/api/payments/hub-webhook', async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    if (!db) {
      return res.status(503).json({ ok: false, configured: false, message: 'Database unavailable.' });
    }

    const secret = process.env.PAYMENT_WEBHOOK_SECRET?.trim() ?? '';
    if (!secret) {
      return res.status(503).json({
        ok: false,
        configured: false,
        message: 'PAYMENT_WEBHOOK_SECRET belum dikonfigurasi di server.',
      });
    }

    const rawBodyBuf = (req as AuthedRequest & { rawBody?: Buffer }).rawBody;
    const rawBodyText = rawBodyBuf ? rawBodyBuf.toString('utf8') : JSON.stringify(req.body ?? {});
    const signatureHeader = String(
      req.headers['x-dgoinks-signature'] ?? req.headers['x-hub-webhook-signature'] ?? ''
    ).trim();

    const sigEval = evaluateWebhookSignature({
      secret,
      rawBody: rawBodyText,
      signatureHeader,
    });
    if (!sigEval.valid) {
      return res.status(401).json({ ok: false, message: sigEval.reason ?? 'Invalid webhook signature.' });
    }

    const payload = req.body ?? {};
    const orderNumber = payload.orderNumber ? String(payload.orderNumber).trim().toUpperCase() : null;
    const orderId = payload.orderId ? String(payload.orderId).trim() : null;
    const externalTransactionId = payload.externalTransactionId
      ? String(payload.externalTransactionId).trim()
      : null;
    const idempotencyKey = payload.idempotencyKey
      ? String(payload.idempotencyKey).trim()
      : externalTransactionId;
    const providerKey = payload.providerKey ? String(payload.providerKey).trim() : 'hub_gateway';
    const webhookStatus = String(payload.status ?? 'PAID').trim().toUpperCase();
    const webhookAmount = Math.round(Number(payload.amount ?? payload.amountPaid ?? 0));
    const hubPartnerId = payload.hubPartnerId ? String(payload.hubPartnerId).trim() : null;
    const merchantId = payload.merchantId ? String(payload.merchantId).trim() : null;

    if (!orderNumber && !orderId) {
      return res.status(400).json({ ok: false, message: 'orderNumber or orderId is required.' });
    }

    try {
      const orderRows = orderId
        ? await db.select().from(orders).where(eq(orders.id, orderId)).limit(1)
        : await db.select().from(orders).where(sql`upper(${orders.orderNumber}) = ${orderNumber}`).limit(1);

      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Order not found.' });
      }
      const order = orderRows[0];

      const [payRows, hubRows] = await Promise.all([
        db.select().from(payments).where(eq(payments.orderId, order.id)).limit(1),
        order.fulfillmentPartnerId
          ? db
              .select()
              .from(hubProfiles)
              .where(eq(hubProfiles.partnerProfileId, order.fulfillmentPartnerId))
              .limit(1)
          : Promise.resolve([]),
      ]);

      const pay = payRows[0];
      const hp = hubRows[0];
      if (!pay) {
        return res.status(404).json({ ok: false, message: 'Payment record not found.' });
      }

      if (
        (idempotencyKey && pay.idempotencyKey === idempotencyKey) ||
        (externalTransactionId && pay.externalTransactionId === externalTransactionId)
      ) {
        return res.json({
          ok: true,
          idempotentReplay: true,
          paymentStatus: pay.paymentStatus,
          message: 'Webhook event already processed.',
        });
      }

      if (hubPartnerId && order.fulfillmentPartnerId !== hubPartnerId) {
        return res.status(400).json({
          ok: false,
          message: 'Webhook hubPartnerId does not match the serving Hub for this order.',
        });
      }
      if (merchantId && hp?.paymentQrisMerchantId && hp.paymentQrisMerchantId !== merchantId) {
        return res.status(400).json({
          ok: false,
          message: 'Webhook merchantId does not match the verified QRIS merchant ID of the serving Hub.',
        });
      }

      if (pay.paymentStatus === 'paid') {
        if (['PAID', 'SETTLED', 'SUCCESS'].includes(webhookStatus)) {
          return res.json({
            ok: true,
            idempotentReplay: true,
            paymentStatus: 'paid',
            message: 'Pembayaran pesanan ini sudah berstatus PAID.',
          });
        }
        return res.status(409).json({
          ok: false,
          message: 'Pembayaran sudah berstatus PAID dan tidak dapat diubah menjadi gagal oleh webhook.',
        });
      }

      if (['PAID', 'SETTLED', 'SUCCESS'].includes(webhookStatus)) {
        if (!Number.isFinite(webhookAmount) || webhookAmount !== order.totalAmount) {
          return res.status(400).json({
            ok: false,
            message: `Nominal webhook (${webhookAmount}) tidak sesuai dengan total tagihan (${order.totalAmount}).`,
          });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx
            .update(payments)
            .set({
              paymentStatus: 'paid',
              amountPaid: webhookAmount,
              paidAt: nowIso,
              paymentReference: externalTransactionId || pay.paymentReference,
              externalTransactionId,
              idempotencyKey,
              providerKey,
              providerPayloadJson: rawBodyText.slice(0, 2000),
              verifiedAt: nowIso,
            })
            .where(eq(payments.id, pay.id));

          if (['pending', 'awaiting_payment', 'pending_payment', 'payment_pending_verification'].includes(order.orderStatus)) {
            await tx
              .update(orders)
              .set({ orderStatus: 'paid', updatedAt: nowIso })
              .where(eq(orders.id, order.id));
            await tx.insert(orderStatusHistory).values({
              id: crypto.randomUUID(),
              orderId: order.id,
              fromStatus: order.orderStatus,
              toStatus: 'paid',
              changedByUserId: null,
              reason: `Webhook pembayaran ${providerKey} terverifikasi (${externalTransactionId || 'auto'}).`,
            });
          }

          await syncHubPosSettlementOnOrderPaidTx(tx, {
            orderId: order.id,
            paymentId: pay.id,
            verifiedByUserId: null,
            action: 'WEBHOOK_SETTLED',
            referenceNumber: externalTransactionId || pay.paymentReference,
            notes: `Webhook ${providerKey}`,
            nowIso,
          });

          await tx.insert(financialAuditLogs).values({
            id: crypto.randomUUID(),
            actorUserId: null,
            actorRole: 'payment_webhook',
            eventType: 'hub_webhook_payment_paid',
            action: 'webhook_paid',
            targetTable: 'payments',
            targetId: pay.id,
            amount: webhookAmount,
            currency: order.currency,
            detailsJson: JSON.stringify({
              orderNumber: order.orderNumber,
              hubPartnerId: order.fulfillmentPartnerId,
              externalTransactionId,
              providerKey,
            }),
          });
        });

        const commRes = await evaluateAndRecordOrderCommissions(db, order.id, null).catch(() => ({
          createdCount: 0,
        }));
        if (order.orderChannel === 'hub_pos') {
          await autoApproveCommissionOnOrderDelivered(db, order.id, null).catch(() => undefined);
        }

        return res.json({
          ok: true,
          paymentStatus: 'paid',
          commissionsCreated: commRes.createdCount,
          message: `Pembayaran pesanan ${order.orderNumber} ke Hub terverifikasi otomatis via webhook.`,
        });
      }

      if (['FAILED', 'EXPIRED'].includes(webhookStatus)) {
        await db
          .update(payments)
          .set({
            paymentStatus: 'failed',
            externalTransactionId,
            idempotencyKey,
            providerKey,
            rejectedReason: `Gateway webhook status: ${webhookStatus}`,
          })
          .where(eq(payments.id, pay.id));
        return res.json({ ok: true, paymentStatus: 'failed', message: `Webhook recorded status ${webhookStatus}.` });
      }

      return res.json({ ok: true, ignoredStatus: webhookStatus, message: 'Webhook received.' });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to process Hub payment webhook.',
      });
    }
  });
}
