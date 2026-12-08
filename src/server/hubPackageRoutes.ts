import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  auditLogs,
  hubProfiles,
  inventoryBalances,
  inventoryMovements,
  partnerApplications,
  partnerApprovalHistory,
  partnerPayments,
  partnerProfiles,
  productPrices,
  products,
  resellerPackageItems,
  resellerPackageOrders,
  resellerPackagePayments,
  resellerPackages,
  users,
} from '../db/schema';
import {
  DGOINKS_HUB_PACKAGE_CODE,
  DGOINKS_HUB_PACKAGE_NAME,
  DGOINKS_HUB_PACKAGE_PRICE_IDR,
  DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR,
  canActivateHubFromLifecycle,
  computeHubPaymentDueAt,
  evaluateHubPaymentTimeline,
  isDisallowedHubPackageVariantCode,
  validateHubPackageComposition,
  type HubCatalogProductSnapshot,
  type HubPackageItemInput,
} from '../shared/dgoinksHubPackage';
import { isAdminRole, generatePartnerCode } from './auth';
import { requireEnterprisePermission } from './enterpriseAdminRoutes';
import { emitAdminNotification } from './enterpriseNotifications';
import { ensureHubWarehouse, upsertBalanceAndSyncLegacyStock } from './inventoryHelpers';
import { createAndQueueBusinessNotification } from './notificationEngine';
import {
  requireSameOriginForCookieMutation,
  writeAuditLog,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';

function generateDocCode(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export async function ensureHubSinglePackageRow(db: DbInstance) {
  const existing = await db
    .select()
    .from(resellerPackages)
    .where(eq(resellerPackages.code, DGOINKS_HUB_PACKAGE_CODE))
    .limit(1);

  if (existing.length > 0) return existing[0];

  const id = 'pkg_dgoinks_hub_partner';
  await db
    .insert(resellerPackages)
    .values({
      id,
      code: DGOINKS_HUB_PACKAGE_CODE,
      name: DGOINKS_HUB_PACKAGE_NAME,
      description:
        'Paket tunggal kemitraan DGOINKS HUB senilai Rp500.000 dengan nilai produk resmi Rp500.000 ditetapkan sepenuhnya oleh PT AINK JAYA SEJAHTERA. Tanpa biaya tambahan atau perpanjangan.',
      partnerTier: 'dgoinks_hub',
      isActive: false,
      isPublished: false,
      isMandatory: true,
      maxPurchasesPerUser: 1,
      shippingRule: 'company_included',
      isRenewable: false,
      sourceWarehouseId: 'wh-main-central',
      hppTotalAmount: DGOINKS_HUB_PACKAGE_PRICE_IDR,
      packagePriceAmount: DGOINKS_HUB_PACKAGE_PRICE_IDR,
      benefitsText:
        'Nilai produk fisik resmi DGOINKS senilai tepat Rp500.000. Bebas biaya pendaftaran tambahan, aktivasi, dan perpanjangan bulanan/tahunan.',
      termsText:
        'Komposisi produk dalam paket DGOINKS HUB PARTNER ditentukan sepenuhnya oleh Admin Perusahaan dengan total nilai harga jual resmi tepat Rp500.000. Pengadaan stok lanjutan dilakukan langsung kepada PT AINK JAYA SEJAHTERA.',
      sortOrder: 0,
    })
    .onConflictDoNothing();

  const created = await db
    .select()
    .from(resellerPackages)
    .where(eq(resellerPackages.code, DGOINKS_HUB_PACKAGE_CODE))
    .limit(1);
  return created[0];
}

export async function loadHubSinglePackageConfig(db: DbInstance) {
  const pkg = await ensureHubSinglePackageRow(db);

  const [itemRows, allProducts, retailPriceRows, centralStockRows, pkgAuditLogs] = await Promise.all([
    db.select().from(resellerPackageItems).where(eq(resellerPackageItems.packageId, pkg.id)),
    db.select().from(products).orderBy(asc(products.name)),
    db
      .select()
      .from(productPrices)
      .where(and(eq(productPrices.priceType, 'retail'), eq(productPrices.isActive, true))),
    db
      .select({
        productId: inventoryBalances.productId,
        available: sql<number>`COALESCE(SUM(${inventoryBalances.quantityAvailable}), 0)`,
      })
      .from(inventoryBalances)
      .where(eq(inventoryBalances.warehouseId, pkg.sourceWarehouseId || 'wh-main-central'))
      .groupBy(inventoryBalances.productId),
    db
      .select({
        id: auditLogs.id,
        actorUserId: auditLogs.actorUserId,
        actorEmail: users.email,
        action: auditLogs.action,
        detailsJson: auditLogs.detailsJson,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(and(eq(auditLogs.targetTable, 'reseller_packages'), eq(auditLogs.targetId, pkg.id)))
      .orderBy(desc(auditLogs.createdAt))
      .limit(25),
  ]);

  const retailByProd = new Map<string, number>();
  for (const pr of retailPriceRows) {
    if (pr.amount > 0 && !retailByProd.has(pr.productId)) {
      retailByProd.set(pr.productId, pr.amount);
    }
  }
  const stockByProd = new Map<string, number>();
  for (const st of centralStockRows) {
    stockByProd.set(st.productId, Number(st.available ?? 0));
  }

  const catalogById = new Map<string, HubCatalogProductSnapshot>();
  const catalogProducts = allProducts.map((p) => {
    const officialRetailPrice = retailByProd.get(p.id) ?? p.priceAmount ?? 0;
    const snap: HubCatalogProductSnapshot = {
      id: p.id,
      sku: p.sku,
      name: p.name,
      unitLabel: p.unitLabel,
      officialRetailPrice,
      status: p.status,
    };
    catalogById.set(p.id, snap);
    return {
      ...snap,
      imageUrl: p.imageUrl,
      centralStockAvailable: stockByProd.get(p.id) ?? 0,
    };
  });

  const itemInputs: HubPackageItemInput[] = itemRows.map((it) => ({
    productId: it.productId,
    variantId: it.variantId,
    variantKey: it.variantKey,
    quantity: it.quantity,
  }));

  const validation = validateHubPackageComposition({
    items: itemInputs,
    productsById: catalogById,
    effectiveStartAt: pkg.effectiveStartAt,
  });

  const enrichedItems = itemRows.map((it) => {
    const prod = catalogById.get(it.productId);
    const officialPrice = prod?.officialRetailPrice ?? it.unitRetailPriceSnapshot ?? 0;
    return {
      id: it.id,
      productId: it.productId,
      variantId: it.variantId,
      variantKey: it.variantKey,
      sku: prod?.sku || it.skuSnapshot || it.productId.slice(0, 8).toUpperCase(),
      productName: prod?.name || it.productNameSnapshot || it.productId,
      unitLabel: prod?.unitLabel || 'Unit',
      unitRetailPrice: officialPrice,
      quantity: it.quantity,
      lineTotalValue: officialPrice * it.quantity,
      productStatus: prod?.status || 'inactive',
      centralStockAvailable: stockByProd.get(it.productId) ?? 0,
    };
  });

  return {
    package: {
      id: pkg.id,
      code: DGOINKS_HUB_PACKAGE_CODE,
      name: DGOINKS_HUB_PACKAGE_NAME,
      description: pkg.description,
      packagePriceAmount: DGOINKS_HUB_PACKAGE_PRICE_IDR,
      productValueAmount: DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR,
      isActive: Boolean(pkg.isActive) && validation.valid,
      isPublished: Boolean(pkg.isPublished) && validation.valid,
      isRenewable: false,
      extraRegistrationFee: 0,
      extraActivationFee: 0,
      mandatoryMonthlyPurchase: false,
      partnerCanCustomize: false,
      effectiveStartAt: pkg.effectiveStartAt,
      benefitsText: pkg.benefitsText,
      termsText: pkg.termsText,
      updatedAt: pkg.updatedAt,
    },
    items: enrichedItems,
    validation,
    catalogProducts: catalogProducts.filter((p) => p.status === 'active'),
    allCatalogProductsCount: catalogProducts.length,
    auditLogs: pkgAuditLogs,
  };
}

export async function sweepHubApplicationDeadlines(
  db: DbInstance,
  options?: { now?: Date }
): Promise<{
  checked: number;
  day7Sent: number;
  day14Sent: number;
  expiredCount: number;
}> {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();

  const pendingHubApps = await db
    .select()
    .from(partnerApplications)
    .where(
      and(
        eq(partnerApplications.partnershipTier, 'dgoinks_hub'),
        eq(partnerApplications.applicationStatus, 'APPROVED_PENDING_PAYMENT')
      )
    );

  let day7Sent = 0;
  let day14Sent = 0;
  let expiredCount = 0;

  for (const appRow of pendingHubApps) {
    if (appRow.paymentStatus === 'PAID') continue;

    const evalRes = evaluateHubPaymentTimeline({
      applicationStatus: appRow.applicationStatus,
      paymentStatus: appRow.paymentStatus,
      approvedAt: appRow.approvedAt,
      paymentDueAt: appRow.paymentDueAt,
      reminderDay7SentAt: appRow.reminderDay7SentAt,
      reminderDay14SentAt: appRow.reminderDay14SentAt,
      now,
    });

    if (evalRes.isExpired) {
      await db.transaction(async (tx) => {
        await tx
          .update(partnerApplications)
          .set({
            applicationStatus: 'EXPIRED',
            reviewStatus: 'rejected',
            expiredAt: appRow.expiredAt ?? nowIso,
            statusReason:
              'Batas waktu pembayaran paket DGOINKS HUB PARTNER Rp500.000 selama 30 hari telah terlewati.',
          })
          .where(eq(partnerApplications.id, appRow.id));

        await tx
          .update(partnerPayments)
          .set({
            paymentStatus: 'FAILED',
            rejectionReason: 'Tagihan kedaluwarsa karena melewati batas 30 hari kalender.',
            updatedAt: nowIso,
          })
          .where(
            and(
              eq(partnerPayments.applicationId, appRow.id),
              inArray(partnerPayments.paymentStatus, ['UNPAID', 'PENDING'])
            )
          );

        await tx.insert(partnerApprovalHistory).values({
          id: crypto.randomUUID(),
          applicationId: appRow.id,
          fromStatus: 'APPROVED_PENDING_PAYMENT',
          toStatus: 'EXPIRED',
          decisionReason:
            'Pembayaran Rp500.000 tidak diselesaikan dalam batas waktu 30 hari kalender. Akun Member tetap aktif.',
          actorUserId: null,
          actorEmail: 'system-scheduler',
        });
      });

      if (appRow.userId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: appRow.userId,
          category: 'partner',
          messageGroup: 'transactional',
          notificationType: 'hub_application_expired',
          title: 'Pengajuan DGOINKS HUB Kedaluwarsa (Batas Pembayaran 30 Hari)',
          message: `Pengajuan ${appRow.companyOrStoreName} berstatus EXPIRED karena pembayaran paket DGOINKS HUB PARTNER Rp500.000 tidak diterima dalam 30 hari. Akun Member Anda tetap aktif dan Anda dapat mengajukan kembali jika berminat.`,
          relatedEntityType: 'partner_applications',
          relatedRecordId: appRow.id,
          priority: 'high',
        });
      }

      await writeAuditLog(db, null, 'hub_application_expired_30d', 'partner_applications', appRow.id, {
        memberId: appRow.applicantMemberId,
        approvedAt: appRow.approvedAt,
        paymentDueAt: evalRes.paymentDueAt,
        expiredAt: nowIso,
      });

      expiredCount += 1;
      continue;
    }

    if (evalRes.shouldSendDay14Reminder) {
      await db
        .update(partnerApplications)
        .set({ reminderDay14SentAt: nowIso })
        .where(eq(partnerApplications.id, appRow.id));

      if (appRow.userId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: appRow.userId,
          category: 'payment',
          messageGroup: 'transactional',
          notificationType: 'hub_payment_reminder_day14',
          title: 'Pengingat Hari ke-14: Pembayaran Paket DGOINKS HUB PARTNER Rp500.000',
          message: `Sudah 14 hari sejak persetujuan awal ${appRow.companyOrStoreName}. Selesaikan pembayaran Rp500.000 sebelum ${evalRes.paymentDueAt?.slice(0, 10)} (sisa ${evalRes.daysRemaining} hari) agar pengajuan tidak kedaluwarsa.`,
          relatedEntityType: 'partner_applications',
          relatedRecordId: appRow.id,
          priority: 'high',
        });
      }
      await writeAuditLog(db, null, 'hub_payment_reminder_day14', 'partner_applications', appRow.id, {
        daysRemaining: evalRes.daysRemaining,
        paymentDueAt: evalRes.paymentDueAt,
      });
      day14Sent += 1;
    } else if (evalRes.shouldSendDay7Reminder) {
      await db
        .update(partnerApplications)
        .set({ reminderDay7SentAt: nowIso })
        .where(eq(partnerApplications.id, appRow.id));

      if (appRow.userId) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: appRow.userId,
          category: 'payment',
          messageGroup: 'transactional',
          notificationType: 'hub_payment_reminder_day7',
          title: 'Pengingat Hari ke-7: Tagihan Paket DGOINKS HUB PARTNER Rp500.000',
          message: `Tagihan paket DGOINKS HUB PARTNER sebesar Rp500.000 untuk ${appRow.companyOrStoreName} menunggu pembayaran. Sisa waktu pembayaran ${evalRes.daysRemaining} hari lagi (jatuh tempo ${evalRes.paymentDueAt?.slice(0, 10)}).`,
          relatedEntityType: 'partner_applications',
          relatedRecordId: appRow.id,
          priority: 'normal',
        });
      }
      await writeAuditLog(db, null, 'hub_payment_reminder_day7', 'partner_applications', appRow.id, {
        daysRemaining: evalRes.daysRemaining,
        paymentDueAt: evalRes.paymentDueAt,
      });
      day7Sent += 1;
    }
  }

  return {
    checked: pendingHubApps.length,
    day7Sent,
    day14Sent,
    expiredCount,
  };
}

export async function approveHubInitialAndEmitInvoice(
  db: DbInstance,
  params: {
    application: typeof partnerApplications.$inferSelect;
    actorUserId: string;
    actorEmail: string;
    reason?: string | null;
  }
): Promise<{ ok: boolean; statusCode: number; message: string; paymentDueAt?: string }> {
  const { application, actorUserId, actorEmail, reason } = params;

  if (!['SUBMITTED', 'UNDER_REVIEW'].includes(application.applicationStatus)) {
    return {
      ok: false,
      statusCode: 400,
      message: `Persetujuan awal hanya dapat dilakukan saat pengajuan berstatus SUBMITTED atau UNDER_REVIEW (saat ini: ${application.applicationStatus}).`,
    };
  }

  if (!application.acceptedTermsAt) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Syarat & ketentuan kemitraan belum disetujui pemohon.',
    };
  }

  const pkgConfig = await loadHubSinglePackageConfig(db);
  if (!pkgConfig.validation.valid || pkgConfig.items.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      message:
        'Komposisi paket DGOINKS HUB PARTNER (Rp500.000) belum dikonfigurasi valid oleh Admin pada menu Pengaturan Paket DGOINKS HUB.',
    };
  }

  const nowIso = new Date().toISOString();
  const paymentDueAt = computeHubPaymentDueAt(nowIso);

  await db.transaction(async (tx) => {
    const existingPay = await tx
      .select()
      .from(partnerPayments)
      .where(eq(partnerPayments.applicationId, application.id))
      .orderBy(desc(partnerPayments.createdAt))
      .limit(1);

    if (existingPay.length === 0) {
      await tx.insert(partnerPayments).values({
        id: crypto.randomUUID(),
        paymentNumber: generateDocCode('HUBPAY'),
        applicationId: application.id,
        userId: application.userId!,
        partnershipTier: 'dgoinks_hub',
        amount: DGOINKS_HUB_PACKAGE_PRICE_IDR,
        currency: 'IDR',
        paymentMethod: 'bank_transfer',
        paymentChannel: 'official_gateway',
        paymentStatus: 'UNPAID',
        expiresAt: paymentDueAt,
      });
    }

    await tx
      .update(partnerApplications)
      .set({
        applicationStatus: 'APPROVED_PENDING_PAYMENT',
        reviewStatus: 'under_review',
        paymentStatus: 'UNPAID',
        activationStatus: 'PENDING_ACTIVATION',
        packageId: pkgConfig.package.id,
        approvedAt: application.approvedAt ?? nowIso,
        paymentDueAt,
        reviewedByUserId: actorUserId,
        reviewedAt: nowIso,
        reviewNotes: reason ?? null,
        statusReason:
          reason ||
          'Persetujuan awal disetujui. Tagihan paket tunggal DGOINKS HUB PARTNER Rp500.000 diterbitkan dengan batas waktu 30 hari.',
      })
      .where(eq(partnerApplications.id, application.id));

    await tx.insert(partnerApprovalHistory).values({
      id: crypto.randomUUID(),
      applicationId: application.id,
      fromStatus: application.applicationStatus,
      toStatus: 'APPROVED_PENDING_PAYMENT',
      decisionReason:
        reason ||
        `Persetujuan awal DGOINKS HUB disetujui. Tagihan DGOINKS HUB PARTNER Rp500.000 diterbitkan (jatuh tempo ${paymentDueAt.slice(0, 10)}).`,
      actorUserId,
      actorEmail,
    });
  });

  if (application.userId) {
    await createAndQueueBusinessNotification(db, {
      recipientUserId: application.userId,
      category: 'payment',
      messageGroup: 'transactional',
      notificationType: 'hub_invoice_issued',
      title: 'Pengajuan DGOINKS HUB Disetujui Awal — Tagihan Rp500.000 Diterbitkan',
      message: `Pengajuan ${application.companyOrStoreName} lolos verifikasi awal! Silakan lakukan pembayaran paket tunggal DGOINKS HUB PARTNER sebesar Rp500.000 sebelum ${paymentDueAt.slice(0, 10)} melalui menu Kemitraan Saya.`,
      relatedEntityType: 'partner_applications',
      relatedRecordId: application.id,
      priority: 'high',
    });
  }

  return {
    ok: true,
    statusCode: 200,
    paymentDueAt,
    message: 'Persetujuan awal berhasil dan tagihan DGOINKS HUB PARTNER Rp500.000 (batas 30 hari) telah diterbitkan.',
  };
}

export async function verifyHubPaymentAndCreatePackageOrder(
  db: DbInstance,
  params: {
    application: typeof partnerApplications.$inferSelect;
    actorUserId: string | null;
    actorEmail: string;
    gatewayReference?: string | null;
    notes?: string | null;
  }
): Promise<{
  ok: boolean;
  statusCode: number;
  message: string;
  packageOrderId?: string;
  orderNumber?: string;
  idempotentReplay?: boolean;
}> {
  const { application, actorUserId, actorEmail, gatewayReference, notes } = params;

  if (application.applicationStatus === 'EXPIRED') {
    return {
      ok: false,
      statusCode: 400,
      message: 'Pengajuan ini sudah berstatus EXPIRED (melewati batas 30 hari pembayaran).',
    };
  }

  if (
    ['REJECTED', 'CANCELLED'].includes(application.applicationStatus)
  ) {
    return {
      ok: false,
      statusCode: 400,
      message: `Pengajuan berstatus ${application.applicationStatus} tidak dapat diverifikasi pembayarannya.`,
    };
  }

  if (application.paymentStatus === 'PAID' && application.packageOrderId) {
    const existingOrd = await db
      .select({ id: resellerPackageOrders.id, orderNumber: resellerPackageOrders.orderNumber })
      .from(resellerPackageOrders)
      .where(eq(resellerPackageOrders.id, application.packageOrderId))
      .limit(1);
    return {
      ok: true,
      statusCode: 200,
      idempotentReplay: true,
      packageOrderId: existingOrd[0]?.id ?? application.packageOrderId,
      orderNumber: existingOrd[0]?.orderNumber,
      message: 'Pembayaran paket DGOINKS HUB PARTNER Rp500.000 sudah terverifikasi sebelumnya.',
    };
  }

  if (application.applicationStatus !== 'APPROVED_PENDING_PAYMENT') {
    return {
      ok: false,
      statusCode: 400,
      message: `Pembayaran hanya dapat diverifikasi pada status APPROVED_PENDING_PAYMENT (saat ini: ${application.applicationStatus}).`,
    };
  }

  const payRows = await db
    .select()
    .from(partnerPayments)
    .where(eq(partnerPayments.applicationId, application.id))
    .orderBy(desc(partnerPayments.createdAt))
    .limit(1);
  if (payRows.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Tagihan resmi Rp500.000 belum diterbitkan untuk pengajuan ini.',
    };
  }
  const payment = payRows[0];
  if (payment.amount !== DGOINKS_HUB_PACKAGE_PRICE_IDR) {
    return {
      ok: false,
      statusCode: 400,
      message: `Nominal tagihan tidak sesuai ketentuan Rp${DGOINKS_HUB_PACKAGE_PRICE_IDR.toLocaleString('id-ID')}.`,
    };
  }

  const pkgConfig = await loadHubSinglePackageConfig(db);
  if (!pkgConfig.validation.valid || pkgConfig.items.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      message:
        'Komposisi paket DGOINKS HUB PARTNER belum lengkap atau total tidak tepat Rp500.000. Periksa menu Pengaturan Paket DGOINKS HUB.',
    };
  }

  const nowIso = new Date().toISOString();
  const idempotencyKey = `hubpkg-${application.id}`;

  const txResult = await db.transaction(async (tx) => {
    // Atomic double-check inside transaction to prevent duplicate orders/payments
    const freshAppRows = await tx
      .select()
      .from(partnerApplications)
      .where(eq(partnerApplications.id, application.id))
      .limit(1);
    const freshApp = freshAppRows[0];
    if (freshApp?.paymentStatus === 'PAID' && freshApp.packageOrderId) {
      const ordRows = await tx
        .select()
        .from(resellerPackageOrders)
        .where(eq(resellerPackageOrders.id, freshApp.packageOrderId))
        .limit(1);
      return {
        idempotentReplay: true,
        orderId: freshApp.packageOrderId,
        orderNumber: ordRows[0]?.orderNumber ?? '',
      };
    }

    const existingOrderByKey = await tx
      .select()
      .from(resellerPackageOrders)
      .where(eq(resellerPackageOrders.idempotencyKey, idempotencyKey))
      .limit(1);

    let orderId: string;
    let orderNumber: string;

    if (existingOrderByKey.length > 0) {
      orderId = existingOrderByKey[0].id;
      orderNumber = existingOrderByKey[0].orderNumber;
    } else {
      orderId = crypto.randomUUID();
      orderNumber = generateDocCode('HUBPKG');
      const frozenItems = pkgConfig.items.map((it) => ({
        productId: it.productId,
        variantId: it.variantId,
        variantKey: it.variantKey,
        skuSnapshot: it.sku,
        productNameSnapshot: it.productName,
        unitLabelSnapshot: it.unitLabel,
        unitRetailPriceSnapshot: it.unitRetailPrice,
        quantity: it.quantity,
        lineTotalValue: it.lineTotalValue,
      }));

      await tx.insert(resellerPackageOrders).values({
        id: orderId,
        orderNumber,
        idempotencyKey,
        userId: application.userId!,
        memberIdSnapshot: application.applicantMemberId || 'MEMBER',
        applicationId: application.id,
        packageId: pkgConfig.package.id,
        sourceWarehouseId: 'wh-main-central',
        packageNameSnapshot: DGOINKS_HUB_PACKAGE_NAME,
        packageCodeSnapshot: DGOINKS_HUB_PACKAGE_CODE,
        packageTermsSnapshot: pkgConfig.package.termsText ?? null,
        itemsSnapshotJson: JSON.stringify(frozenItems),
        packageFeeSnapshot: 0,
        productValueSnapshot: DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR,
        hppTotalSnapshot: DGOINKS_HUB_PACKAGE_PRICE_IDR,
        totalAmountSnapshot: DGOINKS_HUB_PACKAGE_PRICE_IDR,
        currency: 'IDR',
        paymentStatus: 'PAID',
        fulfillmentStatus: 'READY_FOR_DISPATCH',
        partnerTierSnapshot: 'dgoinks_hub',
        paidAt: nowIso,
        notes: notes || 'Pesanan otomatis dibuat setelah pembayaran Rp500.000 terverifikasi di server.',
      });

      await tx.insert(resellerPackagePayments).values({
        id: crypto.randomUUID(),
        packageOrderId: orderId,
        userId: application.userId!,
        paymentReference: payment.paymentNumber,
        externalTransactionId: gatewayReference ?? payment.gatewayReference ?? null,
        paymentMethod: payment.paymentMethod,
        providerKey: payment.paymentChannel,
        amountExpected: DGOINKS_HUB_PACKAGE_PRICE_IDR,
        amountPaid: DGOINKS_HUB_PACKAGE_PRICE_IDR,
        currency: 'IDR',
        status: 'PAID',
        proofReference: payment.gatewayReference,
        proofImageUrl: payment.proofImageUrl,
        verifiedByUserId: actorUserId,
        verifiedAt: nowIso,
        notes: notes || payment.proofNotes || null,
      });
    }

    await tx
      .update(partnerPayments)
      .set({
        paymentStatus: 'PAID',
        gatewayReference: gatewayReference ?? payment.gatewayReference,
        verifiedByUserId: actorUserId,
        verifiedAt: nowIso,
        paidAt: payment.paidAt ?? nowIso,
        updatedAt: nowIso,
      })
      .where(eq(partnerPayments.id, payment.id));

    await tx
      .update(partnerApplications)
      .set({
        applicationStatus: 'PAYMENT_VERIFIED',
        paymentStatus: 'PAID',
        packageId: pkgConfig.package.id,
        packageOrderId: orderId,
        hubPackagePaymentVerifiedAt: nowIso,
        statusReason:
          notes ||
          `Pembayaran paket DGOINKS HUB PARTNER Rp500.000 terverifikasi di server. Pesanan paket ${orderNumber} dibuat.`,
      })
      .where(eq(partnerApplications.id, application.id));

    await tx.insert(partnerApprovalHistory).values({
      id: crypto.randomUUID(),
      applicationId: application.id,
      fromStatus: 'APPROVED_PENDING_PAYMENT',
      toStatus: 'PAYMENT_VERIFIED',
      decisionReason:
        notes ||
        `Pembayaran paket Rp500.000 terverifikasi di server. Pesanan paket ${orderNumber} dibuat otomatis.`,
      actorUserId,
      actorEmail,
    });

    return {
      idempotentReplay: false,
      orderId,
      orderNumber,
    };
  });

  if (!txResult.idempotentReplay && application.userId) {
    await createAndQueueBusinessNotification(db, {
      recipientUserId: application.userId,
      category: 'payment',
      messageGroup: 'transactional',
      notificationType: 'hub_payment_verified',
      title: `Pembayaran Rp500.000 Terverifikasi — Pesanan Paket ${txResult.orderNumber} Dibuat`,
      message: `Pembayaran paket DGOINKS HUB PARTNER sebesar Rp500.000 untuk ${application.companyOrStoreName} telah terverifikasi. Perusahaan pusat sedang memproses paket produk awal Anda.`,
      relatedEntityType: 'reseller_package_orders',
      relatedRecordId: txResult.orderId,
      priority: 'high',
    });
  }

  return {
    ok: true,
    statusCode: 200,
    idempotentReplay: txResult.idempotentReplay,
    packageOrderId: txResult.orderId,
    orderNumber: txResult.orderNumber,
    message: `Pembayaran Rp500.000 terverifikasi dan pesanan paket ${txResult.orderNumber} berhasil dibuat.`,
  };
}

export async function prepareHubPackageOrder(
  db: DbInstance,
  params: {
    application: typeof partnerApplications.$inferSelect;
    actorUserId: string;
    actorEmail: string;
    notes?: string | null;
  }
) {
  const { application, actorUserId, actorEmail, notes } = params;
  if (application.applicationStatus !== 'PAYMENT_VERIFIED' || !application.packageOrderId) {
    return {
      ok: false,
      statusCode: 400,
      message: `Pesanan paket hanya dapat diproses setelah berstatus PAYMENT_VERIFIED (saat ini: ${application.applicationStatus}).`,
    };
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx
      .update(resellerPackageOrders)
      .set({
        preparedAt: nowIso,
        notes: notes || 'Paket produk DGOINKS HUB PARTNER sedang disiapkan PT AINK JAYA SEJAHTERA.',
        updatedAt: nowIso,
      })
      .where(eq(resellerPackageOrders.id, application.packageOrderId!));

    await tx
      .update(partnerApplications)
      .set({
        applicationStatus: 'PRODUCT_PREPARATION',
        statusReason: notes || 'Perusahaan pusat memproses pengemasan paket DGOINKS HUB PARTNER Rp500.000.',
      })
      .where(eq(partnerApplications.id, application.id));

    await tx.insert(partnerApprovalHistory).values({
      id: crypto.randomUUID(),
      applicationId: application.id,
      fromStatus: application.applicationStatus,
      toStatus: 'PRODUCT_PREPARATION',
      decisionReason: notes || 'Paket produk awal DGOINKS HUB PARTNER sedang disiapkan oleh PT AINK JAYA SEJAHTERA.',
      actorUserId,
      actorEmail,
    });
  });

  if (application.userId) {
    await createAndQueueBusinessNotification(db, {
      recipientUserId: application.userId,
      category: 'partner',
      messageGroup: 'operational',
      notificationType: 'hub_package_preparation',
      title: 'Paket Produk Awal DGOINKS HUB Sedang Diproses',
      message: `PT AINK JAYA SEJAHTERA sedang menyiapkan komposisi produk senilai Rp500.000 untuk ${application.companyOrStoreName}.`,
      relatedEntityType: 'partner_applications',
      relatedRecordId: application.id,
    });
  }

  return {
    ok: true,
    statusCode: 200,
    message: 'Status diperbarui ke PRODUCT_PREPARATION.',
  };
}

export async function deliverHubPackageOrder(
  db: DbInstance,
  params: {
    application: typeof partnerApplications.$inferSelect;
    actorUserId: string;
    actorEmail: string;
    courierName?: string | null;
    trackingNumber?: string | null;
    deliveryProofUrl?: string | null;
    deliveryProofNotes?: string | null;
  }
) {
  const { application, actorUserId, actorEmail } = params;
  if (
    !['PAYMENT_VERIFIED', 'PRODUCT_PREPARATION'].includes(application.applicationStatus) ||
    !application.packageOrderId
  ) {
    return {
      ok: false,
      statusCode: 400,
      message: `Pengiriman/serah terima paket hanya dapat dicatat pada status PAYMENT_VERIFIED atau PRODUCT_PREPARATION (saat ini: ${application.applicationStatus}).`,
    };
  }

  const courierName = (params.courierName ?? '').trim() || 'Armada PT AINK JAYA SEJAHTERA';
  const trackingNumber = (params.trackingNumber ?? '').trim() || null;
  const deliveryProofUrl = (params.deliveryProofUrl ?? '').trim() || null;
  const deliveryProofNotes = (params.deliveryProofNotes ?? '').trim() || null;

  if (!trackingNumber && !deliveryProofUrl && !deliveryProofNotes) {
    return {
      ok: false,
      statusCode: 400,
      message:
        'Wajib mengisi minimal salah satu bukti serah terima atau pengiriman (nomor resi, URL foto bukti, atau catatan serah terima).',
    };
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx
      .update(resellerPackageOrders)
      .set({
        fulfillmentStatus: 'RECEIVED',
        courierName,
        trackingNumber,
        deliveryProofUrl,
        deliveryProofNotes,
        dispatchedAt: nowIso,
        deliveredAt: nowIso,
        receivedAt: nowIso,
        deliveredByUserId: actorUserId,
        receiptConfirmedByUserId: actorUserId,
        updatedAt: nowIso,
      })
      .where(eq(resellerPackageOrders.id, application.packageOrderId!));

    await tx
      .update(partnerApplications)
      .set({
        applicationStatus: 'PRODUCT_DELIVERED',
        statusReason:
          deliveryProofNotes ||
          `Paket produk awal diterima/dikirim (${courierName}${trackingNumber ? ` · Resi ${trackingNumber}` : ''}). Siap aktivasi Hub.`,
      })
      .where(eq(partnerApplications.id, application.id));

    await tx.insert(partnerApprovalHistory).values({
      id: crypto.randomUUID(),
      applicationId: application.id,
      fromStatus: application.applicationStatus,
      toStatus: 'PRODUCT_DELIVERED',
      decisionReason:
        deliveryProofNotes ||
        `Bukti serah terima/pengiriman paket awal dicatat (${courierName}${trackingNumber ? ` · ${trackingNumber}` : ''}).`,
      actorUserId,
      actorEmail,
    });
  });

  if (application.userId) {
    await createAndQueueBusinessNotification(db, {
      recipientUserId: application.userId,
      category: 'partner',
      messageGroup: 'operational',
      notificationType: 'hub_package_delivered',
      title: 'Paket Produk Awal DGOINKS HUB Telah Dikirim / Diserahterimakan',
      message: `Paket produk awal senilai Rp500.000 untuk ${application.companyOrStoreName} telah berstatus PRODUCT_DELIVERED dan siap untuk aktivasi operasional Hub oleh Admin.`,
      relatedEntityType: 'partner_applications',
      relatedRecordId: application.id,
      priority: 'high',
    });
  }

  return {
    ok: true,
    statusCode: 200,
    message: 'Bukti serah terima/pengiriman paket tercatat (PRODUCT_DELIVERED). Mitra kini siap diaktifkan.',
  };
}

export async function activateHubAfterDelivery(
  db: DbInstance,
  params: {
    application: typeof partnerApplications.$inferSelect;
    actorUserId: string;
    actorEmail: string;
    reason?: string | null;
  }
) {
  const { application, actorUserId, actorEmail, reason } = params;

  const ordRows = application.packageOrderId
    ? await db
        .select()
        .from(resellerPackageOrders)
        .where(eq(resellerPackageOrders.id, application.packageOrderId))
        .limit(1)
    : [];
  const pkgOrder = ordRows[0] ?? null;

  const hasDeliveryProof = Boolean(
    pkgOrder &&
      (pkgOrder.deliveryProofUrl ||
        pkgOrder.deliveryProofNotes ||
        pkgOrder.trackingNumber ||
        pkgOrder.deliveredAt)
  );

  const check = canActivateHubFromLifecycle({
    applicationStatus: application.applicationStatus,
    paymentStatus: application.paymentStatus,
    packageOrderId: application.packageOrderId,
    packageOrderPaymentStatus: pkgOrder?.paymentStatus ?? null,
    packageOrderFulfillmentStatus: pkgOrder?.fulfillmentStatus ?? null,
    hasDeliveryProof,
  });

  if (!check.allowed) {
    return {
      ok: false,
      statusCode: 400,
      message: check.reason || 'Syarat aktivasi DGOINKS HUB belum terpenuhi.',
    };
  }

  if (!application.userId) {
    return { ok: false, statusCode: 400, message: 'Akun Member pemohon tidak ditemukan.' };
  }

  const targetUsers = await db
    .select({ id: users.id, memberId: users.memberId, fullName: users.fullName })
    .from(users)
    .where(eq(users.id, application.userId))
    .limit(1);
  if (targetUsers.length === 0) {
    return { ok: false, statusCode: 404, message: 'Akun Member pemohon tidak ditemukan.' };
  }
  const targetUser = targetUsers[0];
  const nowIso = new Date().toISOString();

  let detailsObj: Record<string, unknown> = {};
  try {
    detailsObj = application.businessDetailsJson ? JSON.parse(application.businessDetailsJson) : {};
  } catch {
    detailsObj = {};
  }

  const streetAddress =
    typeof detailsObj.streetAddress === 'string' && detailsObj.streetAddress.trim()
      ? detailsObj.streetAddress.trim()
      : application.district || application.cityProvince;
  const serviceArea =
    typeof detailsObj.serviceArea === 'string' && detailsObj.serviceArea.trim()
      ? detailsObj.serviceArea.trim()
      : application.cityProvince;
  const operatingSchedule =
    typeof detailsObj.operatingHours === 'string' && detailsObj.operatingHours.trim()
      ? detailsObj.operatingHours.trim()
      : typeof detailsObj.operatingSchedule === 'string' && detailsObj.operatingSchedule.trim()
        ? detailsObj.operatingSchedule.trim()
        : 'Senin - Sabtu 08:30 - 17:00 WIB';
  const storageCap =
    typeof detailsObj.storageReadiness === 'string' && detailsObj.storageReadiness.trim()
      ? detailsObj.storageReadiness.trim()
      : typeof detailsObj.storageCapacityDesc === 'string'
        ? detailsObj.storageCapacityDesc.trim()
        : null;

  await db.transaction(async (tx) => {
    const existingLegacy = await tx
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, targetUser.id))
      .limit(1);

    let partnerId: string;
    let partnerCode: string;

    if (existingLegacy.length === 0) {
      partnerId = crypto.randomUUID();
      partnerCode = generatePartnerCode('dgoinks_hub');
      await tx.insert(partnerProfiles).values({
        id: partnerId,
        userId: targetUser.id,
        partnerCode,
        partnerTier: 'dgoinks_hub',
        businessName: application.companyOrStoreName,
        contactPerson: application.applicantName,
        phoneWhatsapp: application.phoneWhatsapp,
        cityProvince: application.cityProvince,
        verificationStatus: 'approved',
        isPublicListed: true,
        publicAddress: streetAddress,
        publicContact: application.phoneWhatsapp,
        operatingHours: operatingSchedule,
        approvedByUserId: actorUserId,
        approvedAt: nowIso,
        activePackageId: pkgOrder!.packageId,
        activePackageOrderId: pkgOrder!.id,
        packageNameSnapshot: DGOINKS_HUB_PACKAGE_NAME,
      });
    } else {
      partnerId = existingLegacy[0].id;
      partnerCode = existingLegacy[0].partnerCode;
      await tx
        .update(partnerProfiles)
        .set({
          partnerTier: 'dgoinks_hub',
          businessName: application.companyOrStoreName,
          contactPerson: application.applicantName,
          phoneWhatsapp: application.phoneWhatsapp,
          cityProvince: application.cityProvince,
          verificationStatus: 'approved',
          isPublicListed: true,
          publicAddress: streetAddress,
          publicContact: application.phoneWhatsapp,
          operatingHours: operatingSchedule,
          approvedByUserId: actorUserId,
          approvedAt: existingLegacy[0].approvedAt ?? nowIso,
          activePackageId: pkgOrder!.packageId,
          activePackageOrderId: pkgOrder!.id,
          packageNameSnapshot: DGOINKS_HUB_PACKAGE_NAME,
          updatedAt: nowIso,
        })
        .where(eq(partnerProfiles.id, partnerId));
    }

    const wh = await ensureHubWarehouse(tx, {
      id: partnerId,
      partnerCode,
      businessName: application.companyOrStoreName,
      contactPerson: application.applicantName,
      phoneWhatsapp: application.phoneWhatsapp,
      cityProvince: application.cityProvince,
      publicAddress: streetAddress,
    });

    const existingHp = await tx
      .select()
      .from(hubProfiles)
      .where(eq(hubProfiles.partnerProfileId, partnerId))
      .limit(1);

    if (existingHp.length === 0) {
      await tx.insert(hubProfiles).values({
        id: crypto.randomUUID(),
        partnerProfileId: partnerId,
        userId: targetUser.id,
        operationalStatus: 'ACTIVE',
        serviceArea,
        streetAddress,
        district: application.district ?? null,
        operationalPhone: application.phoneWhatsapp,
        storageCapacityNote: storageCap,
        operatingHoursJson: JSON.stringify({ schedule: operatingSchedule }),
        setupCompletedAt: nowIso,
        activatedByUserId: actorUserId,
        activatedAt: nowIso,
      });
    } else {
      await tx
        .update(hubProfiles)
        .set({
          operationalStatus: 'ACTIVE',
          serviceArea,
          streetAddress,
          operationalPhone: application.phoneWhatsapp,
          storageCapacityNote: storageCap ?? existingHp[0].storageCapacityNote,
          operatingHoursJson: JSON.stringify({ schedule: operatingSchedule }),
          activatedByUserId: actorUserId,
          activatedAt: existingHp[0].activatedAt ?? nowIso,
          updatedAt: nowIso,
        })
        .where(eq(hubProfiles.id, existingHp[0].id));
    }

    // Link Hub warehouse & credit initial Rp500.000 package inventory idempotently
    await tx
      .update(resellerPackageOrders)
      .set({ targetResellerWarehouseId: wh.id, updatedAt: nowIso })
      .where(eq(resellerPackageOrders.id, pkgOrder!.id));

    let pkgItems: Array<{ productId: string; variantId?: string | null; quantity: number; productNameSnapshot?: string }> = [];
    try {
      pkgItems = JSON.parse(pkgOrder!.itemsSnapshotJson || '[]');
    } catch {
      pkgItems = [];
    }

    for (const item of pkgItems) {
      if (!item.productId || !item.quantity || item.quantity <= 0) continue;
      const moveIdem = `hub_init_pkg:${pkgOrder!.id}:${item.productId}:${item.variantId || 'base'}`;
      const existingMove = await tx
        .select({ id: inventoryMovements.id })
        .from(inventoryMovements)
        .where(eq(inventoryMovements.idempotencyKey, moveIdem))
        .limit(1);
      if (existingMove.length > 0) continue;

      const snap = await upsertBalanceAndSyncLegacyStock(tx, {
        productId: item.productId,
        variantId: item.variantId ?? null,
        warehouseId: wh.id,
        availableDelta: item.quantity,
      });

      await tx.insert(inventoryMovements).values({
        id: crypto.randomUUID(),
        productId: item.productId,
        variantId: item.variantId ?? null,
        warehouseId: wh.id,
        movementType: 'purchase_receipt',
        quantityDelta: item.quantity,
        quantityBefore: snap.beforeAvailable,
        quantityAfter: snap.afterAvailable,
        referenceType: 'hub_initial_package_order',
        referenceId: pkgOrder!.id,
        idempotencyKey: moveIdem,
        stockOwnerType: 'dgoinks_hub',
        stockOwnerPartnerId: partnerId,
        reason: `Penerimaan stok paket awal DGOINKS HUB PARTNER (${pkgOrder!.orderNumber})`,
        actorUserId,
      });
    }

    // Update user roleId ONLY when customer_member, NEVER changing user.memberId!
    await tx
      .update(users)
      .set({ roleId: 'role_dgoinks_hub', updatedAt: nowIso })
      .where(and(eq(users.id, targetUser.id), eq(users.roleId, 'role_customer_member')));

    await tx
      .update(partnerApplications)
      .set({
        applicationStatus: 'ACTIVE',
        activationStatus: 'ACTIVE',
        reviewStatus: 'approved',
        activatedAt: nowIso,
        statusReason: reason || 'Mitra DGOINKS HUB resmi diaktifkan setelah paket awal Rp500.000 diterima.',
      })
      .where(eq(partnerApplications.id, application.id));

    await tx.insert(partnerApprovalHistory).values({
      id: crypto.randomUUID(),
      applicationId: application.id,
      fromStatus: application.applicationStatus,
      toStatus: 'ACTIVE',
      decisionReason:
        reason ||
        `Mitra DGOINKS HUB diaktifkan pada akun ${targetUser.memberId} (Member ID tetap, tidak dibuat ID baru).`,
      actorUserId,
      actorEmail,
    });
  });

  if (application.userId) {
    await createAndQueueBusinessNotification(db, {
      recipientUserId: application.userId,
      category: 'partner',
      messageGroup: 'operational',
      notificationType: 'hub_activated',
      title: `Selamat! DGOINKS HUB ${application.companyOrStoreName} Resmi ACTIVE`,
      message: `Kemitraan DGOINKS HUB Anda telah aktif dengan Member ID tetap ${targetUser.memberId}. Stok paket awal DGOINKS HUB PARTNER Rp500.000 telah tersedia di gudang Hub Anda.`,
      relatedEntityType: 'partner_applications',
      relatedRecordId: application.id,
      priority: 'high',
    });
  }

  return {
    ok: true,
    statusCode: 200,
    message: `Mitra DGOINKS HUB ${application.companyOrStoreName} resmi ACTIVE dengan Member ID ${targetUser.memberId}.`,
  };
}

export function registerHubPackageRoutes(app: Express) {
  // 1. Public / Member Read-Only Single Package Info (DGOINKS HUB PARTNER Rp500.000)
  app.get('/api/hub/package-config', async (_req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({ configured: false, message: config.message });
    }
    try {
      const data = await loadHubSinglePackageConfig(db);
      return res.json({
        ok: true,
        configured: true,
        package: data.package,
        items: data.items,
        validation: {
          valid: data.validation.valid,
          totalValueIdr: data.validation.totalValueIdr,
          targetValueIdr: data.validation.targetValueIdr,
        },
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memuat konfigurasi paket DGOINKS HUB.',
      });
    }
  });

  // 2. Admin Menu: Pengaturan Paket DGOINKS HUB (GET)
  app.get(
    '/api/enterprise/hub-package',
    requireEnterprisePermission('reseller_packages', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const data = await loadHubSinglePackageConfig(db);
        return res.json({ ok: true, ...data });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal memuat Pengaturan Paket DGOINKS HUB.',
        });
      }
    }
  );

  // 3. Admin Menu: Pengaturan Paket DGOINKS HUB (PUT — strictly single package Rp500.000)
  app.put(
    '/api/enterprise/hub-package',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('reseller_packages', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;

      if (!isAdminRole(actor.roleCode) && actor.roleCode !== 'ceo') {
        return res.status(403).json({
          ok: false,
          message: 'Hanya Administrator atau CEO yang berwenang mengatur komposisi paket DGOINKS HUB.',
        });
      }

      const requestedCode = String(req.body?.code ?? DGOINKS_HUB_PACKAGE_CODE).trim().toUpperCase();
      const requestedName = String(req.body?.name ?? DGOINKS_HUB_PACKAGE_NAME).trim().toUpperCase();
      if (
        isDisallowedHubPackageVariantCode(requestedCode) ||
        isDisallowedHubPackageVariantCode(requestedName) ||
        (requestedCode !== DGOINKS_HUB_PACKAGE_CODE && requestedCode !== '')
      ) {
        return res.status(400).json({
          ok: false,
          message:
            'DGOINKS HUB hanya memiliki satu paket tunggal resmi: DGOINKS HUB PARTNER (Rp500.000). Varian Starter, Standard, atau Premium dilarang.',
        });
      }

      if (
        req.body?.packagePriceAmount !== undefined &&
        Number(req.body.packagePriceAmount) !== DGOINKS_HUB_PACKAGE_PRICE_IDR
      ) {
        return res.status(400).json({
          ok: false,
          message: 'Harga paket DGOINKS HUB PARTNER wajib tepat Rp500.000.',
        });
      }

      const rawItems = Array.isArray(req.body?.items) ? (req.body.items as HubPackageItemInput[]) : [];
      const effectiveStartAt =
        typeof req.body?.effectiveStartAt === 'string' && req.body.effectiveStartAt.trim()
          ? req.body.effectiveStartAt.trim()
          : null;
      const wantActive = Boolean(req.body?.isActive ?? true);
      const description =
        typeof req.body?.description === 'string' && req.body.description.trim()
          ? req.body.description.trim()
          : undefined;
      const termsText =
        typeof req.body?.termsText === 'string' && req.body.termsText.trim()
          ? req.body.termsText.trim()
          : undefined;

      try {
        const pkg = await ensureHubSinglePackageRow(db);

        const [allProducts, retailPriceRows] = await Promise.all([
          db.select().from(products),
          db
            .select()
            .from(productPrices)
            .where(and(eq(productPrices.priceType, 'retail'), eq(productPrices.isActive, true))),
        ]);

        const retailByProd = new Map<string, number>();
        for (const pr of retailPriceRows) {
          if (pr.amount > 0 && !retailByProd.has(pr.productId)) {
            retailByProd.set(pr.productId, pr.amount);
          }
        }

        const catalogMap = new Map<string, HubCatalogProductSnapshot>();
        for (const p of allProducts) {
          catalogMap.set(p.id, {
            id: p.id,
            sku: p.sku,
            name: p.name,
            unitLabel: p.unitLabel,
            officialRetailPrice: retailByProd.get(p.id) ?? p.priceAmount ?? 0,
            status: p.status,
          });
        }

        const validation = validateHubPackageComposition({
          items: rawItems,
          productsById: catalogMap,
          effectiveStartAt,
        });

        if (!validation.valid) {
          return res.status(400).json({
            ok: false,
            message: validation.errors[0],
            validation,
          });
        }

        if (wantActive && !validation.canPublishOrActivate) {
          return res.status(400).json({
            ok: false,
            message: 'Paket DGOINKS HUB PARTNER tidak dapat diaktifkan sebelum total nilai resmi tepat Rp500.000.',
            validation,
          });
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx
            .update(resellerPackages)
            .set({
              name: DGOINKS_HUB_PACKAGE_NAME,
              code: DGOINKS_HUB_PACKAGE_CODE,
              partnerTier: 'dgoinks_hub',
              packagePriceAmount: DGOINKS_HUB_PACKAGE_PRICE_IDR,
              hppTotalAmount: DGOINKS_HUB_PACKAGE_PRICE_IDR,
              isActive: wantActive,
              isPublished: wantActive,
              isRenewable: false,
              maxPurchasesPerUser: 1,
              effectiveStartAt: effectiveStartAt ?? pkg.effectiveStartAt ?? nowIso,
              ...(description ? { description } : {}),
              ...(termsText ? { termsText } : {}),
              updatedByUserId: actor.id,
              updatedAt: nowIso,
            })
            .where(eq(resellerPackages.id, pkg.id));

          await tx.delete(resellerPackageItems).where(eq(resellerPackageItems.packageId, pkg.id));

          for (const it of validation.items) {
            await tx.insert(resellerPackageItems).values({
              id: crypto.randomUUID(),
              packageId: pkg.id,
              productId: it.productId,
              variantId: it.variantId,
              variantKey: it.variantKey,
              quantity: it.quantity,
              productNameSnapshot: it.productNameSnapshot,
              skuSnapshot: it.skuSnapshot,
              unitRetailPriceSnapshot: it.unitRetailPriceSnapshot,
            });
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          'hub_package_composition_updated',
          'reseller_packages',
          pkg.id,
          {
            packageCode: DGOINKS_HUB_PACKAGE_CODE,
            totalValueIdr: validation.totalValueIdr,
            effectiveStartAt: effectiveStartAt ?? pkg.effectiveStartAt ?? nowIso,
            isActive: wantActive,
            items: validation.items.map((i) => ({
              sku: i.skuSnapshot,
              name: i.productNameSnapshot,
              qty: i.quantity,
              unitPrice: i.unitRetailPriceSnapshot,
              lineTotal: i.lineTotalValue,
            })),
          },
          { actorRole: actor.roleCode, eventType: 'partnership' }
        );

        const refreshed = await loadHubSinglePackageConfig(db);
        return res.json({
          ok: true,
          message: 'Konfigurasi paket DGOINKS HUB PARTNER (Rp500.000) berhasil diperbarui. Pesanan lama tetap menggunakan snapshot sebelumnya.',
          ...refreshed,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan paket DGOINKS HUB.',
        });
      }
    }
  );

  // 4. Admin Reminder & 30-Day Expiration Sweep Endpoint
  app.post(
    '/api/enterprise/partnership/hub-reminders/sweep',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('partnership_management', 'manage'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const result = await sweepHubApplicationDeadlines(db);
        return res.json({
          ok: true,
          ...result,
          message: `Pemindaian tenggat 30 hari selesai (${result.checked} dipantau, ${result.day7Sent} pengingat H-7, ${result.day14Sent} pengingat H-14, ${result.expiredCount} kedaluwarsa).`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gagal menjalankan pemindaian tenggat DGOINKS HUB.',
        });
      }
    }
  );

  // Guard: block partners/applicants from modifying Hub package
  app.post('/api/hub/package-config', (_req: Request, res: Response) => {
    return res.status(403).json({
      ok: false,
      message: 'Mitra tidak diperbolehkan mengubah komposisi paket DGOINKS HUB PARTNER.',
    });
  });
}
