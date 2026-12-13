import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  addresses,
  affiliateLinks,
  affiliateProfiles,
  fulfillments,
  hubPickupRecords,
  hubProfiles,
  inventoryBalances,
  inventoryStocks,
  orderItems,
  orders,
  orderStatusHistory,
  partnerProfiles,
  payments,
  pricingPromotions,
  pricingPromotionUsages,
  productPrices,
  products,
  productVariants,
  stockReservations,
  systemSettings,
  users,
  warehouses,
} from '../db/schema';
import {
  calculateOrderTotals,
  canBuyerCancelOrder,
  canManageOrderFulfillment,
  generateOrderNumber,
  getAllowedNextOrderStatuses,
  isStockCommittedStatus,
  isStockReservedStatus,
  normalizeOrderLookupInput,
  validateCheckoutRequest,
  type FulfillmentLocationOption,
  type FulfillmentRecord,
  type OrderItemRecord,
  type OrderRecord,
  type OrderStatus,
  type OrderStatusHistoryRecord,
  type PaymentMethod,
  type PaymentRecord,
  type PaymentStatus,
  type ShippingSnapshot,
} from '../shared/commerce';
import type { PartnershipTierCode } from '../shared/ecosystem';
import { OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS } from '../shared/commissionWallet';
import { isEnterpriseConsoleRole } from '../shared/enterpriseAdmin';
import { resolveEffectiveUnitPrice } from '../shared/operations';
import { isAdminRole } from './auth';
import {
  createAndQueueBusinessNotification,
  notifyAdminsDirectInAppOnly,
} from './notificationEngine';
import {
  type AuthedRequest,
  requireAuth,
  resolveSessionUser,
  writeAuditLog,
} from './stage2Routes';
import { emitAdminNotification } from './enterpriseNotifications';
import {
  autoApproveCommissionOnOrderDelivered,
  cancelOrReverseOrderCommissions,
  evaluateAndRecordOrderCommissions,
} from './prompt6FinanceRoutes';
import {
  checkAndNotifyHubLowStock,
  commitOrderStockReservationsTx,
  releaseOrderStockReservationsTx,
} from './inventoryHelpers';
import {
  buildHubPickupQrPayload,
  formatHubPickupCode,
  parseHubDeliveryCoverageAreas,
  resolveHubDeliveryTariff,
} from '../shared/dgoinksHub';
import { validateAffiliateAttribution } from '../shared/unifiedPartnership';
import {
  getAffiliateAttributionSettings,
  isSelfReferralByIdentity,
  verifyAffiliateContextCookie,
} from './affiliateAttributionHelpers';
import {
  computeOrderLineMargin,
  redactHubPaymentProfileForPublic,
  validateCustomerPaymentRouting,
} from '../shared/hubHybridPayment';
import {
  getOrderReservationTtlMinutes,
  releaseExpiredUnpaidOrderReservations,
  resolveHubWholesaleUnitCostMap,
} from './hubHybridPaymentHelpers';
import { evaluatePromotionForOrderLines } from '../shared/centralPricing';
import { loadActivePricingContext, resolveProductTierWithContext } from './centralPricingHelpers';

type DbInstance = NonNullable<ReturnType<typeof getDb>>;

function safeParseShippingSnapshot(raw: string | null): ShippingSnapshot | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ShippingSnapshot;
  } catch {
    return null;
  }
}

async function hydrateOrders(
  db: DbInstance,
  orderRows: Array<{
    id: string;
    orderNumber: string;
    buyerUserId: string | null;
    buyerName?: string | null;
    buyerEmail?: string | null;
    buyerMemberId?: string | null;
    guestName?: string | null;
    guestEmail?: string | null;
    guestPhone?: string | null;
    warehouseId?: string | null;
    fulfillmentPartnerId: string | null;
    fulfillmentLocationLabel: string | null;
    fulfillmentStatus?: string;
    fulfillmentMethod?: string | null;
    pickupReadyAt?: string | null;
    pickedUpAt?: string | null;
    deliveryCourier?: string | null;
    deliveryTrackingNumber?: string | null;
    shippedAt?: string | null;
    deliveredAt?: string | null;
    stockReservationExpiresAt?: string | null;
    refundStatus?: string | null;
    refundedAt?: string | null;
    refundAmount?: number | null;
    refundMethod?: string | null;
    refundReference?: string | null;
    refundProofUrl?: string | null;
    refundReason?: string | null;
    shippingAddressId: string | null;
    shippingSnapshotJson: string | null;
    orderChannel: string;
    orderStatus: string;
    priceTierSnapshot?: string | null;
    subtotalAmount: number;
    shippingCostAmount?: number;
    discountAmount?: number;
    totalAmount: number;
    currency: string;
    notes: string | null;
    resellerPartnerId?: string | null;
    fulfillmentMode?: string | null;
    estimatedGrossProfit?: number | null;
    customerType?: string | null;
    affiliateCode?: string | null;
    affiliateClickId?: string | null;
    affiliateAttributionSource?: string | null;
    affiliateAttributedAt?: string | null;
    createdAt: string;
    updatedAt: string;
  }>
): Promise<OrderRecord[]> {
  if (orderRows.length === 0) return [];
  const orderIds = orderRows.map((o) => o.id);

    const [itemRows, paymentRows, historyRows, fulfillmentRows, warehouseRows, pickupRows] = await Promise.all([
    db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
    db.select().from(payments).where(inArray(payments.orderId, orderIds)),
    db
      .select()
      .from(orderStatusHistory)
      .where(inArray(orderStatusHistory.orderId, orderIds))
      .orderBy(asc(orderStatusHistory.createdAt)),
    db
      .select()
      .from(fulfillments)
      .where(inArray(fulfillments.orderId, orderIds))
      .orderBy(desc(fulfillments.createdAt)),
    db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses),
    db.select().from(hubPickupRecords).where(inArray(hubPickupRecords.orderId, orderIds)),
  ]);

  const pickupByOrder = new Map(pickupRows.map((p) => [p.orderId, p]));

  const warehouseNameMap = new Map(warehouseRows.map((w) => [w.id, w.name]));

  const itemsByOrder = new Map<string, OrderItemRecord[]>();
  for (const item of itemRows) {
    const arr = itemsByOrder.get(item.orderId) ?? [];
    arr.push(item);
    itemsByOrder.set(item.orderId, arr);
  }

  const paymentByOrder = new Map<string, PaymentRecord>();
  for (const pay of paymentRows) {
    paymentByOrder.set(pay.orderId, {
      ...pay,
      paymentMethod: pay.paymentMethod as PaymentMethod,
      paymentStatus: pay.paymentStatus as PaymentStatus,
    });
  }

  const historyByOrder = new Map<string, OrderStatusHistoryRecord[]>();
  for (const entry of historyRows) {
    const arr = historyByOrder.get(entry.orderId) ?? [];
    arr.push(entry);
    historyByOrder.set(entry.orderId, arr);
  }

  const fulfillmentsByOrder = new Map<string, FulfillmentRecord[]>();
  for (const ful of fulfillmentRows) {
    const arr = fulfillmentsByOrder.get(ful.orderId) ?? [];
    arr.push({
      ...ful,
      warehouseName: warehouseNameMap.get(ful.warehouseId) ?? null,
    });
    fulfillmentsByOrder.set(ful.orderId, arr);
  }

  return orderRows.map((row) => ({
    id: row.id,
    orderNumber: row.orderNumber,
    buyerUserId: row.buyerUserId,
    buyerName: row.buyerName ?? row.guestName ?? null,
    buyerEmail: row.buyerEmail ?? row.guestEmail ?? null,
    buyerMemberId: row.buyerMemberId ?? null,
    guestName: row.guestName ?? null,
    guestEmail: row.guestEmail ?? null,
    guestPhone: row.guestPhone ?? null,
    warehouseId: row.warehouseId ?? null,
    fulfillmentPartnerId: row.fulfillmentPartnerId,
    fulfillmentLocationLabel:
      row.fulfillmentLocationLabel ?? 'Central Warehouse (PT AINK JAYA SEJAHTERA)',
    fulfillmentStatus: row.fulfillmentStatus ?? 'pending',
    fulfillmentMethod: row.fulfillmentMethod ?? null,
    pickupReadyAt: row.pickupReadyAt ?? null,
    pickedUpAt: row.pickedUpAt ?? null,
    deliveryCourier: row.deliveryCourier ?? null,
    deliveryTrackingNumber: row.deliveryTrackingNumber ?? null,
    shippedAt: row.shippedAt ?? null,
    deliveredAt: row.deliveredAt ?? null,
    stockReservationExpiresAt: row.stockReservationExpiresAt ?? null,
    refundStatus: row.refundStatus ?? null,
    refundedAt: row.refundedAt ?? null,
    refundAmount: row.refundAmount ?? null,
    refundMethod: row.refundMethod ?? null,
    refundReference: row.refundReference ?? null,
    refundProofUrl: row.refundProofUrl ?? null,
    refundReason: row.refundReason ?? null,
    shippingAddressId: row.shippingAddressId,
    shippingSnapshot: safeParseShippingSnapshot(row.shippingSnapshotJson),
    orderChannel: row.orderChannel,
    orderStatus: row.orderStatus as OrderStatus,
    priceTierSnapshot: row.priceTierSnapshot ?? null,
    subtotalAmount: row.subtotalAmount,
    shippingCostAmount: row.shippingCostAmount ?? 0,
    discountAmount: row.discountAmount ?? 0,
    totalAmount: row.totalAmount,
    currency: row.currency,
    notes: row.notes,
    resellerPartnerId: row.resellerPartnerId ?? null,
    fulfillmentMode: row.fulfillmentMode ?? null,
    estimatedGrossProfit: row.estimatedGrossProfit ?? null,
    customerType: (row.customerType === 'guest' || row.customerType === 'member'
      ? row.customerType
      : row.buyerUserId
        ? 'member'
        : 'guest') as 'guest' | 'member',
    affiliateCode: row.affiliateCode ?? null,
    affiliateClickId: row.affiliateClickId ?? null,
    affiliateAttributionSource: row.affiliateAttributionSource ?? null,
    affiliateAttributedAt: row.affiliateAttributedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    items: itemsByOrder.get(row.id) ?? [],
    payment: paymentByOrder.get(row.id) ?? null,
    statusHistory: historyByOrder.get(row.id) ?? [],
    fulfillments: fulfillmentsByOrder.get(row.id) ?? [],
    pickupRecord: pickupByOrder.get(row.id) ?? null,
  }));
}

export function registerStage3Routes(app: Express) {
  // ---------------------------------------------------------------------------
  // 1. Public Commerce Fulfillment Locations & Stock Availability
  // ---------------------------------------------------------------------------
  app.get('/api/commerce/fulfillment-options', async (_req, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({ configured: false, items: [] });
    }

    try {
      await releaseExpiredUnpaidOrderReservations(db).catch(() => undefined);

      const [stockRows, balanceRows, warehouseRows, approvedPartners, hubProfileRows] = await Promise.all([
        db
          .select({
            productId: inventoryStocks.productId,
            partnerProfileId: inventoryStocks.partnerProfileId,
            locationLabel: inventoryStocks.locationLabel,
            quantityAvailable: inventoryStocks.quantityAvailable,
          })
          .from(inventoryStocks),
        db
          .select({
            warehouseId: inventoryBalances.warehouseId,
            productId: inventoryBalances.productId,
            variantId: inventoryBalances.variantId,
            quantityAvailable: inventoryBalances.quantityAvailable,
          })
          .from(inventoryBalances),
        db
          .select({
            id: warehouses.id,
            partnerProfileId: warehouses.partnerProfileId,
            warehouseType: warehouses.warehouseType,
            status: warehouses.status,
          })
          .from(warehouses),
        db
          .select({
            id: partnerProfiles.id,
            partnerCode: partnerProfiles.partnerCode,
            partnerTier: partnerProfiles.partnerTier,
            businessName: partnerProfiles.businessName,
            cityProvince: partnerProfiles.cityProvince,
            publicAddress: partnerProfiles.publicAddress,
            operatingHours: partnerProfiles.operatingHours,
          })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.verificationStatus, 'approved'))
          .orderBy(asc(partnerProfiles.cityProvince), asc(partnerProfiles.businessName)),
        db.select().from(hubProfiles),
      ]);

      const hubProfileByPartner = new Map(hubProfileRows.map((hp) => [hp.partnerProfileId, hp]));
      const warehouseByPartner = new Map<string, string>();
      const partnerByWarehouse = new Map<string, string | null>();
      for (const wh of warehouseRows) {
        if (wh.status !== 'active') continue;
        partnerByWarehouse.set(wh.id, wh.partnerProfileId ?? null);
        if (wh.partnerProfileId && !warehouseByPartner.has(wh.partnerProfileId)) {
          warehouseByPartner.set(wh.partnerProfileId, wh.id);
        }
      }

      const centralBalProducts: Record<string, number> = {};
      const centralBalVariants: Record<string, number> = {};
      const partnerBalProducts = new Map<string, Record<string, number>>();
      const partnerBalVariants = new Map<string, Record<string, number>>();

      for (const b of balanceRows) {
        const ownerPartnerId = partnerByWarehouse.get(b.warehouseId) ?? null;
        const qty = Number(b.quantityAvailable ?? 0);
        if (!ownerPartnerId) {
          if (b.warehouseId === 'wh-main-central' || partnerByWarehouse.has(b.warehouseId)) {
            centralBalProducts[b.productId] = (centralBalProducts[b.productId] ?? 0) + qty;
            if (b.variantId) {
              const vKey = `${b.productId}::${b.variantId}`;
              centralBalVariants[vKey] = (centralBalVariants[vKey] ?? 0) + qty;
            }
          }
        } else {
          const prodRec = partnerBalProducts.get(ownerPartnerId) ?? {};
          prodRec[b.productId] = (prodRec[b.productId] ?? 0) + qty;
          partnerBalProducts.set(ownerPartnerId, prodRec);
          if (b.variantId) {
            const varRec = partnerBalVariants.get(ownerPartnerId) ?? {};
            const vKey = `${b.productId}::${b.variantId}`;
            varRec[vKey] = (varRec[vKey] ?? 0) + qty;
            partnerBalVariants.set(ownerPartnerId, varRec);
          }
        }
      }

      const centralStockByProduct: Record<string, number> = { ...centralBalProducts };
      const partnerStockMap = new Map<string, Record<string, number>>();
      for (const [pid, rec] of partnerBalProducts.entries()) {
        partnerStockMap.set(pid, { ...rec });
      }

      for (const s of stockRows) {
        if (!s.partnerProfileId) {
          if (centralStockByProduct[s.productId] === undefined) {
            centralStockByProduct[s.productId] = Number(s.quantityAvailable ?? 0);
          }
        } else {
          const current = partnerStockMap.get(s.partnerProfileId) ?? {};
          if (current[s.productId] === undefined) {
            current[s.productId] = Number(s.quantityAvailable ?? 0);
            partnerStockMap.set(s.partnerProfileId, current);
          }
        }
      }

      const activeHubOptions: FulfillmentLocationOption[] = approvedPartners
        .filter((p) => {
          if (p.partnerTier !== 'dgoinks_hub') return false;
          const hp = hubProfileByPartner.get(p.id);
          if (!hp || hp.operationalStatus !== 'ACTIVE') return false;
          return Boolean(hp.pickupEnabled) || Boolean(hp.deliveryEnabled);
        })
        .map((p) => {
          const hp = hubProfileByPartner.get(p.id)!;
          const rawMode = String(hp.deliveryTariffMode ?? 'unconfigured').toLowerCase();
          const tariffMode: 'unconfigured' | 'free' | 'flat' =
            rawMode === 'free' || rawMode === 'flat' ? rawMode : 'unconfigured';
          const parsedOperatingHours = (() => {
            if (!hp.operatingHoursJson) return p.operatingHours ?? null;
            try {
              const parsed = JSON.parse(hp.operatingHoursJson);
              return typeof parsed?.schedule === 'string' && parsed.schedule.trim()
                ? parsed.schedule
                : p.operatingHours ?? hp.operatingHoursJson;
            } catch {
              return hp.operatingHoursJson;
            }
          })();
          const redactedPayment = redactHubPaymentProfileForPublic(hp);
          return {
            partnerProfileId: p.id,
            warehouseId: warehouseByPartner.get(p.id) ?? null,
            locationLabel: `${p.businessName} (${p.partnerCode})`,
            cityProvince: p.cityProvince,
            partnerTier: p.partnerTier as PartnershipTierCode,
            publicAddress: hp.streetAddress ?? p.publicAddress,
            operatingHours: parsedOperatingHours,
            operationalPhone: hp.operationalPhone ?? null,
            pickupEnabled: Boolean(hp.pickupEnabled),
            deliveryEnabled: Boolean(hp.deliveryEnabled),
            deliveryCoverageAreas: parseHubDeliveryCoverageAreas(
              hp.deliveryCoverageAreasJson,
              hp.serviceArea
            ),
            deliveryTariffMode: tariffMode,
            deliveryFlatFeeAmount: hp.deliveryFlatFeeAmount ?? null,
            paymentProfileSummary: {
              verificationStatus: redactedPayment.paymentVerificationStatus,
              bankTransferEnabled: redactedPayment.activeMethods.bank_transfer,
              qrisEnabled: redactedPayment.activeMethods.qris_manual,
              cashEnabled: redactedPayment.activeMethods.cod || redactedPayment.activeMethods.cash,
              codEnabled: redactedPayment.activeMethods.cod,
              bankName: redactedPayment.bankName,
              accountNumberMasked: redactedPayment.maskedAccountNumber,
              accountHolder: redactedPayment.accountHolder,
              qrisMerchantId: redactedPayment.verifiedForOnlinePayment
                ? (hp.paymentQrisMerchantId ?? null)
                : null,
              qrisImageUrl: redactedPayment.verifiedForOnlinePayment
                ? (hp.paymentQrisImageUrl ?? null)
                : null,
              canAcceptTransferOrQris:
                redactedPayment.activeMethods.bank_transfer || redactedPayment.activeMethods.qris_manual,
            },
            stockByProductId: partnerStockMap.get(p.id) ?? {},
            stockByVariantKey: partnerBalVariants.get(p.id) ?? {},
          };
        });

      const options: FulfillmentLocationOption[] =
        activeHubOptions.length > 0
          ? activeHubOptions
          : [
              {
                partnerProfileId: null,
                warehouseId: 'wh-main-central',
                locationLabel: 'Central Warehouse (PT AINK JAYA SEJAHTERA)',
                cityProvince: 'Headquarters Fulfillment',
                partnerTier: null,
                publicAddress: 'PT AINK JAYA SEJAHTERA Central Distribution Center',
                operatingHours: 'Mon–Sat 08:30–17:00 WIB',
                operationalPhone: null,
                pickupEnabled: true,
                deliveryEnabled: true,
                deliveryCoverageAreas: [],
                deliveryTariffMode: 'free',
                deliveryFlatFeeAmount: 0,
                paymentProfileSummary: null,
                stockByProductId: centralStockByProduct,
                stockByVariantKey: centralBalVariants,
              },
            ];

      return res.json({ configured: true, items: options });
    } catch (err) {
      return res.status(500).json({
        configured: true,
        items: [],
        message: err instanceof Error ? err.message : 'Unable to load fulfillment locations.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Guest & Authenticated Buyer Ordering Endpoints
  // ---------------------------------------------------------------------------
  app.post('/api/orders', async (req: AuthedRequest, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    const user = await resolveSessionUser(req);
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim()
        : null;

    if (idempotencyKey) {
      const existingOrd = await db
        .select()
        .from(orders)
        .where(eq(orders.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existingOrd.length > 0) {
        const hydratedExisting = await hydrateOrders(db, existingOrd);
        return res.status(200).json({
          ok: true,
          idempotentReplay: true,
          order: hydratedExisting[0],
          message: `Order ${hydratedExisting[0].orderNumber} already recorded.`,
        });
      }
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const normalizedItems: { productId: string; variantId: string | null; quantity: number }[] =
      rawItems.map((i: any) => ({
        productId: String(i?.productId ?? '').trim(),
        variantId: i?.variantId ? String(i.variantId).trim() : null,
        quantity: Math.floor(Number(i?.quantity ?? 0)),
      }));

    const deliveryMode = String(req.body?.deliveryMode ?? 'delivery');
    const shippingAddressId =
      req.body?.shippingAddressId && String(req.body.shippingAddressId).trim()
        ? String(req.body.shippingAddressId).trim()
        : null;
    const topLevelGuestEmail =
      typeof req.body?.guestEmail === 'string' && req.body.guestEmail.trim()
        ? req.body.guestEmail.trim()
        : undefined;
    const guestShippingRaw = req.body?.guestShipping ?? null;
    const guestShipping =
      guestShippingRaw && typeof guestShippingRaw === 'object'
        ? {
            recipientName: String(guestShippingRaw.recipientName ?? '').trim(),
            phoneWhatsapp: String(guestShippingRaw.phoneWhatsapp ?? '').trim(),
            streetLine: String(guestShippingRaw.streetLine ?? '').trim(),
            district: String(guestShippingRaw.district ?? '').trim() || null,
            city: String(guestShippingRaw.city ?? '').trim(),
            province: String(guestShippingRaw.province ?? '').trim(),
            postalCode: String(guestShippingRaw.postalCode ?? '').trim() || null,
            email: String(guestShippingRaw.email ?? topLevelGuestEmail ?? '').trim() || undefined,
          }
        : null;

    const paymentMethod = String(req.body?.paymentMethod ?? 'bank_transfer') as PaymentMethod;
    const fulfillmentPartnerId =
      req.body?.fulfillmentPartnerId && String(req.body.fulfillmentPartnerId).trim()
        ? String(req.body.fulfillmentPartnerId).trim()
        : null;
    const requestedWarehouseId =
      req.body?.warehouseId && String(req.body.warehouseId).trim()
        ? String(req.body.warehouseId).trim()
        : null;
    const notes = String(req.body?.notes ?? '').trim() || null;

    // Guests placing pickup orders still must provide guest contact info
    if (!user && deliveryMode === 'pickup') {
      if (
        !guestShipping ||
        guestShipping.recipientName.length < 2 ||
        guestShipping.phoneWhatsapp.replace(/[^0-9]/g, '').length < 8
      ) {
        return res.status(400).json({
          ok: false,
          message: 'Please provide your full name and phone/WhatsApp number for guest pickup.',
        });
      }
    }

    const validation = validateCheckoutRequest({
      items: normalizedItems,
      deliveryMode,
      shippingAddressId: user ? shippingAddressId : null,
      guestShipping: !user || !shippingAddressId ? guestShipping : null,
      paymentMethod,
      notes: notes ?? undefined,
    });
    if (!validation.valid) {
      return res.status(400).json({ ok: false, message: validation.message });
    }

    try {
      const productIds = [...new Set(normalizedItems.map((i) => i.productId))];
      const nowIso = new Date().toISOString();
      const [dbProducts, dbVariants, pricingCtx] = await Promise.all([
        db.select().from(products).where(inArray(products.id, productIds)),
        db.select().from(productVariants).where(inArray(productVariants.productId, productIds)),
        loadActivePricingContext(db, productIds, nowIso),
      ]);

      const productMap = new Map(dbProducts.map((p) => [p.id, p]));
      const variantMap = new Map(dbVariants.map((v) => [v.id, v]));
      const isApprovedPartner = user?.partnerProfile?.verificationStatus === 'approved';
      const resolvedTierUsed =
        user && user.roleCode !== 'guest_customer'
          ? isApprovedPartner && user.roleCode === 'reseller'
            ? 'reseller'
            : 'member'
          : 'retail';

      const defaultRateBps = pricingCtx.policy.defaultAffiliateCommissionBps || OFFICIAL_AFFILIATE_DEFAULT_RATE_BPS;

      const pricedLines: {
        productId: string;
        categoryId: string | null;
        variantId: string | null;
        variantNameSnapshot: string | null;
        skuSnapshot: string | null;
        name: string;
        unitPriceAmount: number;
        retailPriceSnapshot: number;
        hppSnapshot: number | null;
        promoDiscountShare: number;
        quantity: number;
        lineTotalAmount: number;
        affiliateEligibleSnapshot: boolean;
        commissionRateBpsSnapshot: number | null;
        eligibleLineAmountSnapshot: number;
      }[] = [];

      for (const reqItem of normalizedItems) {
        const prod = productMap.get(reqItem.productId);
        if (!prod || prod.status !== 'active') {
          return res.status(400).json({
            ok: false,
            message: 'One or more selected products are no longer active in the catalog.',
          });
        }
        const officialRetail = resolveProductTierWithContext({
          candidates: pricingCtx.candidates,
          policy: pricingCtx.policy,
          productId: prod.id,
          variantId: reqItem.variantId,
          priceType: 'retail',
          fallbackBasePrice: prod.priceAmount,
          quantity: reqItem.quantity,
          atIso: nowIso,
        });
        const resolvedUnit =
          resolveProductTierWithContext({
            candidates: pricingCtx.candidates,
            policy: pricingCtx.policy,
            productId: prod.id,
            variantId: reqItem.variantId,
            priceType: resolvedTierUsed,
            fallbackBasePrice: officialRetail,
            quantity: reqItem.quantity,
            atIso: nowIso,
          }) ?? officialRetail;
        if (resolvedUnit == null || resolvedUnit <= 0) {
          return res.status(400).json({
            ok: false,
            message: `"${prod.name}" does not have an active retail price configured yet.`,
          });
        }
        const variantRec = reqItem.variantId ? variantMap.get(reqItem.variantId) : undefined;
        const lineTotal = resolvedUnit * reqItem.quantity;
        const lineEligible =
          Boolean(prod.affiliateEligible) && prod.commissionEligibilityStatus === 'eligible';
        const lineRateBps = lineEligible ? (prod.commissionRateBps ?? defaultRateBps) : null;
        pricedLines.push({
          productId: prod.id,
          categoryId: prod.categoryId ?? null,
          variantId: variantRec?.id ?? null,
          variantNameSnapshot: variantRec?.variantName ?? null,
          skuSnapshot: variantRec?.sku ?? prod.sku ?? null,
          name: prod.name,
          unitPriceAmount: resolvedUnit,
          retailPriceSnapshot: officialRetail ?? resolvedUnit,
          hppSnapshot: prod.verifiedHppAmount ?? null,
          promoDiscountShare: 0,
          quantity: reqItem.quantity,
          lineTotalAmount: lineTotal,
          affiliateEligibleSnapshot: lineEligible,
          commissionRateBpsSnapshot: lineRateBps,
          eligibleLineAmountSnapshot: lineEligible ? lineTotal : 0,
        });
      }

      // Resolve fulfillment source & warehouse ID + enforce Hub-centric payment routing
      const requestedRecipientType =
        typeof req.body?.paymentRecipientType === 'string'
          ? req.body.paymentRecipientType.trim()
          : null;

      let fulfillmentLocationLabel = 'Central Warehouse (PT AINK JAYA SEJAHTERA)';
      let partnerRecord: {
        id: string;
        partnerTier: string;
        businessName: string;
        partnerCode: string;
        cityProvince: string;
        publicAddress: string | null;
      } | null = null;
      let activeHubProfile: typeof hubProfiles.$inferSelect | null = null;
      let resolvedWarehouseId = requestedWarehouseId || 'wh-main-central';

      const activeHubRows = await db
        .select({ id: hubProfiles.id })
        .from(hubProfiles)
        .innerJoin(partnerProfiles, eq(hubProfiles.partnerProfileId, partnerProfiles.id))
        .where(
          and(
            eq(hubProfiles.operationalStatus, 'ACTIVE'),
            eq(partnerProfiles.verificationStatus, 'approved')
          )
        );
      const activeHubCountInSystem = activeHubRows.length;

      if (fulfillmentPartnerId) {
        const partnerRows = await db
          .select({
            id: partnerProfiles.id,
            partnerTier: partnerProfiles.partnerTier,
            businessName: partnerProfiles.businessName,
            partnerCode: partnerProfiles.partnerCode,
            cityProvince: partnerProfiles.cityProvince,
            publicAddress: partnerProfiles.publicAddress,
            verificationStatus: partnerProfiles.verificationStatus,
          })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, fulfillmentPartnerId))
          .limit(1);

        if (partnerRows.length === 0 || partnerRows[0].verificationStatus !== 'approved') {
          return res.status(400).json({
            ok: false,
            message: 'Selected DGOINKS Hub is not currently active.',
          });
        }
        if (
          partnerRows[0].partnerTier === 'distributor' ||
          partnerRows[0].partnerTier === 'strategic_partner' ||
          partnerRows[0].partnerTier === 'reseller'
        ) {
          return res.status(400).json({
            ok: false,
            message: 'Pesanan hanya dapat dipenuhi melalui Gudang Pusat atau DGOINKS HUB resmi yang aktif.',
          });
        }
        if (partnerRows[0].partnerTier === 'dgoinks_hub') {
          const hpRows = await db
            .select()
            .from(hubProfiles)
            .where(eq(hubProfiles.partnerProfileId, partnerRows[0].id))
            .limit(1);
          if (hpRows.length === 0 || hpRows[0].operationalStatus !== 'ACTIVE') {
            return res.status(400).json({
              ok: false,
              message: 'Selected DGOINKS Hub is not currently active.',
            });
          }
          activeHubProfile = hpRows[0];
          if (deliveryMode === 'pickup' && !activeHubProfile.pickupEnabled) {
            return res.status(400).json({
              ok: false,
              message: 'Pickup Point service is disabled for the selected DGOINKS Hub.',
            });
          }
        }
        partnerRecord = partnerRows[0];
        fulfillmentLocationLabel = `${partnerRecord.businessName} (${partnerRecord.partnerCode})`;

        if (!requestedWarehouseId) {
          const whPartner = await db
            .select({ id: warehouses.id })
            .from(warehouses)
            .where(eq(warehouses.partnerProfileId, fulfillmentPartnerId))
            .limit(1);
          if (whPartner.length > 0) resolvedWarehouseId = whPartner[0].id;
        }
      }

      const routingCheck = validateCustomerPaymentRouting({
        requestedRecipientType,
        fulfillmentPartnerId,
        activeHubCountInSystem,
        paymentMethod,
        hubOperationalStatus: activeHubProfile?.operationalStatus ?? null,
        hubPaymentProfile: activeHubProfile,
      });
      if (!routingCheck.allowed) {
        return res.status(400).json({
          ok: false,
          code: routingCheck.code,
          message: routingCheck.message,
        });
      }

      // Resolve delivery or pickup snapshot
      let shippingSnapshot: ShippingSnapshot;
      let resolvedAddressId: string | null = null;

      if (deliveryMode === 'delivery') {
        if (user && shippingAddressId) {
          const addrRows = await db
            .select()
            .from(addresses)
            .where(and(eq(addresses.id, shippingAddressId), eq(addresses.userId, user.id)))
            .limit(1);
          if (addrRows.length === 0) {
            return res.status(400).json({
              ok: false,
              message: 'Selected delivery address was not found in your account.',
            });
          }
          const addr = addrRows[0];
          resolvedAddressId = addr.id;
          shippingSnapshot = {
            deliveryMode: 'delivery',
            recipientName: addr.recipientName,
            phoneWhatsapp: addr.phoneWhatsapp,
            streetLine: addr.streetLine,
            district: addr.district,
            city: addr.city,
            province: addr.province,
            postalCode: addr.postalCode,
          };
        } else if (guestShipping) {
          shippingSnapshot = {
            deliveryMode: 'delivery',
            recipientName: guestShipping.recipientName,
            phoneWhatsapp: guestShipping.phoneWhatsapp,
            streetLine: guestShipping.streetLine,
            district: guestShipping.district,
            city: guestShipping.city,
            province: guestShipping.province,
            postalCode: guestShipping.postalCode,
          };
        } else {
          return res.status(400).json({ ok: false, message: 'Complete delivery address is required.' });
        }
      } else {
        shippingSnapshot = {
          deliveryMode: 'pickup',
          recipientName: user?.fullName ?? guestShipping?.recipientName ?? 'Guest Pickup',
          phoneWhatsapp: user?.phoneWhatsapp ?? guestShipping?.phoneWhatsapp ?? '-',
          streetLine:
            activeHubProfile?.streetAddress ??
            partnerRecord?.publicAddress ??
            'PT AINK JAYA SEJAHTERA Central Distribution Pickup Desk',
          district: null,
          city: partnerRecord?.cityProvince ?? 'Headquarters',
          province: 'Hub Self-Pickup',
          postalCode: null,
        };
      }

      let serverShippingCostAmount = 0;
      if (deliveryMode === 'delivery' && activeHubProfile) {
        const tariffCheck = resolveHubDeliveryTariff({
          deliveryEnabled: Boolean(activeHubProfile.deliveryEnabled),
          tariffMode: activeHubProfile.deliveryTariffMode,
          flatFeeAmount: activeHubProfile.deliveryFlatFeeAmount,
          coverageAreas: parseHubDeliveryCoverageAreas(
            activeHubProfile.deliveryCoverageAreasJson,
            activeHubProfile.serviceArea
          ),
          customerCity: shippingSnapshot.city,
          customerDistrict: shippingSnapshot.district,
          customerProvince: shippingSnapshot.province,
        });
        if (!tariffCheck.allowed) {
          return res.status(400).json({
            ok: false,
            message: tariffCheck.reason ?? 'Pengiriman dari Hub ini tidak tersedia untuk tujuan Anda.',
          });
        }
        serverShippingCostAmount = tariffCheck.shippingFeeAmount;
      }

      const rawSubtotal = pricedLines.reduce((sum, l) => sum + l.lineTotalAmount, 0);
      const promoCodeInput =
        typeof req.body?.promoCode === 'string' && req.body.promoCode.trim()
          ? req.body.promoCode.trim().toUpperCase()
          : null;
      const promoEval = evaluatePromotionForOrderLines({
        promotions: pricingCtx.activePromotions,
        promoCode: promoCodeInput,
        channel: 'website',
        subtotalAmount: rawSubtotal,
        lines: pricedLines.map((l) => ({
          productId: l.productId,
          categoryId: l.categoryId,
          lineTotalAmount: l.lineTotalAmount,
        })),
        atIso: nowIso,
      });
      if (!promoEval.valid) {
        return res.status(400).json({ ok: false, message: promoEval.reason ?? 'Kode promo tidak berlaku.' });
      }

      const promoCustomerKey = user?.id ?? guestShipping?.email ?? guestShipping?.phoneWhatsapp ?? null;
      if (promoEval.appliedPromo && promoEval.appliedPromo.perUserLimit != null && promoEval.appliedPromo.perUserLimit > 0 && promoCustomerKey) {
        const existingUsages = await db
          .select({ id: pricingPromotionUsages.id })
          .from(pricingPromotionUsages)
          .where(
            and(
              eq(pricingPromotionUsages.promotionId, promoEval.appliedPromo.id),
              user?.id
                ? eq(pricingPromotionUsages.userId, user.id)
                : eq(pricingPromotionUsages.customerKey, promoCustomerKey)
            )
          );
        if (existingUsages.length >= promoEval.appliedPromo.perUserLimit) {
          return res.status(400).json({
            ok: false,
            message: `Batas penggunaan promo "${promoEval.appliedPromo.code ?? promoEval.appliedPromo.name}" per pelanggan sudah tercapai.`,
          });
        }
      }

      if (promoEval.discountAmount > 0 && rawSubtotal > 0) {
        let remainingShare = promoEval.discountAmount;
        pricedLines.forEach((line, idx) => {
          const share =
            idx === pricedLines.length - 1
              ? remainingShare
              : Math.min(line.lineTotalAmount, Math.round((promoEval.discountAmount * line.lineTotalAmount) / rawSubtotal));
          remainingShare = Math.max(0, remainingShare - share);
          line.promoDiscountShare = share;
          if (line.affiliateEligibleSnapshot) {
            line.eligibleLineAmountSnapshot =
              pricingCtx.policy.promoAffiliateCalculationRule === 'before_promo_retail'
                ? line.lineTotalAmount
                : Math.max(0, line.lineTotalAmount - share);
          }
        });
      }

      const totals = calculateOrderTotals(pricedLines, serverShippingCostAmount, promoEval.discountAmount);
      if (!totals.valid) {
        return res.status(400).json({ ok: false, message: totals.error });
      }

      // Resolve Level-1 Affiliate Attribution (signed HttpOnly cookie / explicit body code / legacy cookie)
      const [attrPolicy, verifiedCookie] = await Promise.all([
        getAffiliateAttributionSettings(db),
        Promise.resolve(verifyAffiliateContextCookie(req.headers.cookie)),
      ]);

      const explicitBodyCode =
        typeof req.body?.affiliateCode === 'string' && req.body.affiliateCode.trim()
          ? req.body.affiliateCode.trim()
          : null;
      const explicitBodyClickId =
        typeof req.body?.affiliateClickId === 'string' && req.body.affiliateClickId.trim()
          ? req.body.affiliateClickId.trim()
          : null;

      let rawAffiliateCode: string | null = null;
      let resolvedAffiliateClickId: string | null = null;
      let resolvedAttributionSource: string | null = null;

      const hasValidSignedCookie = Boolean(
        verifiedCookie.valid && !verifiedCookie.expired && verifiedCookie.payload
      );
      const signedExpiredIgnored = Boolean(
        verifiedCookie.valid &&
          verifiedCookie.expired &&
          attrPolicy.expiredReferralHandling === 'ignore'
      );

      if (hasValidSignedCookie && verifiedCookie.payload) {
        const signedCode = verifiedCookie.payload.linkCode || verifiedCookie.payload.code;
        if (
          explicitBodyCode &&
          attrPolicy.model === 'last_click' &&
          explicitBodyCode !== verifiedCookie.payload.code &&
          explicitBodyCode !== verifiedCookie.payload.linkCode
        ) {
          rawAffiliateCode = explicitBodyCode;
          resolvedAffiliateClickId = explicitBodyClickId;
          resolvedAttributionSource = 'explicit_code';
        } else {
          rawAffiliateCode = signedCode;
          resolvedAffiliateClickId = verifiedCookie.payload.clickId ?? explicitBodyClickId ?? null;
          resolvedAttributionSource = 'signed_cookie';
        }
      } else if (explicitBodyCode) {
        rawAffiliateCode = explicitBodyCode;
        resolvedAffiliateClickId = explicitBodyClickId;
        resolvedAttributionSource = 'explicit_code';
      } else if (!signedExpiredIgnored && verifiedCookie.legacyCode) {
        const cleanLegacy = verifiedCookie.legacyCode.split('|')[0]?.trim() || null;
        if (cleanLegacy) {
          rawAffiliateCode = cleanLegacy;
          resolvedAffiliateClickId = explicitBodyClickId;
          resolvedAttributionSource = 'legacy_cookie';
        }
      }

      let resolvedAffiliateCode: string | null = null;
      let resolvedAffiliateUserId: string | null = null;
      let resolvedAffiliateLinkId: string | null = null;
      let resolvedAffiliateProfileId: string | null = null;

      if (rawAffiliateCode) {
        const linkMatches = await db
          .select()
          .from(affiliateLinks)
          .where(eq(affiliateLinks.linkCode, rawAffiliateCode))
          .limit(1);

        let matchedAffProfile: typeof affiliateProfiles.$inferSelect | null = null;
        if (linkMatches.length > 0 && linkMatches[0].isActive) {
          const affRows = await db
            .select()
            .from(affiliateProfiles)
            .where(eq(affiliateProfiles.id, linkMatches[0].affiliateProfileId))
            .limit(1);
          matchedAffProfile = affRows[0] ?? null;
          if (matchedAffProfile) {
            resolvedAffiliateLinkId = linkMatches[0].id;
          }
        } else {
          const affRows = await db
            .select()
            .from(affiliateProfiles)
            .where(eq(affiliateProfiles.affiliateCode, rawAffiliateCode))
            .limit(1);
          matchedAffProfile = affRows[0] ?? null;
        }

        if (matchedAffProfile) {
          const [affOwner] = await db
            .select({ email: users.email, phoneWhatsapp: users.phoneWhatsapp })
            .from(users)
            .where(eq(users.id, matchedAffProfile.userId))
            .limit(1);
          const attrCheck = validateAffiliateAttribution({
            affiliateUserId: matchedAffProfile.userId,
            affiliateActivationStatus: String(matchedAffProfile.activationStatus ?? '').toUpperCase(),
            buyerUserId: user?.id ?? null,
          });
          const identitySelfCheck = isSelfReferralByIdentity({
            affiliateUserId: matchedAffProfile.userId,
            affiliateEmail: affOwner?.email,
            affiliatePhone: affOwner?.phoneWhatsapp,
            buyerUserId: user?.id ?? null,
            buyerEmail: user?.email ?? guestShipping?.email ?? null,
            buyerPhone: user?.phoneWhatsapp ?? guestShipping?.phoneWhatsapp ?? null,
          });
          if (attrCheck.eligible && !identitySelfCheck.isSelf) {
            resolvedAffiliateCode = matchedAffProfile.affiliateCode;
            resolvedAffiliateUserId = matchedAffProfile.userId;
            resolvedAffiliateProfileId = matchedAffProfile.id;
          } else {
            resolvedAffiliateLinkId = null;
            resolvedAffiliateClickId = null;
            resolvedAttributionSource = null;
          }
        } else {
          resolvedAffiliateClickId = null;
          resolvedAttributionSource = null;
        }
      }

      const customerType: 'guest' | 'member' = user ? 'member' : 'guest';
      const orderId = crypto.randomUUID();
      const orderNumber = generateOrderNumber(new Date(), crypto.randomBytes(3).toString('hex'));
      const initialOrderStatus: OrderStatus =
        paymentMethod === 'cod' ? 'confirmed' : 'pending_payment';
      const orderChannel =
        deliveryMode === 'pickup'
          ? 'hub_pickup'
          : user?.partnerProfile
            ? 'partner_reseller'
            : user
              ? 'member_direct'
              : 'guest_direct';

      const [ttlMinutes, wholesaleCostMap] = await Promise.all([
        getOrderReservationTtlMinutes(db),
        activeHubProfile
          ? resolveHubWholesaleUnitCostMap(db, fulfillmentPartnerId, pricedLines)
          : Promise.resolve(new Map()),
      ]);
      const reservationExpiresAt =
        paymentMethod === 'cod'
          ? null
          : new Date(Date.now() + ttlMinutes * 60_000).toISOString();

      await db.transaction(async (tx) => {
        await tx.insert(orders).values({
          id: orderId,
          orderNumber,
          buyerUserId: user?.id ?? null,
          guestName: user ? null : guestShipping?.recipientName ?? null,
          guestEmail: user ? null : guestShipping?.email ?? null,
          guestPhone: user ? null : guestShipping?.phoneWhatsapp ?? null,
          warehouseId: resolvedWarehouseId,
          fulfillmentPartnerId,
          fulfillmentLocationLabel,
          fulfillmentStatus: 'pending',
          fulfillmentMethod: deliveryMode === 'pickup' ? 'PICKUP' : 'DELIVERY',
          shippingAddressId: resolvedAddressId,
          shippingSnapshotJson: JSON.stringify(shippingSnapshot),
          orderChannel,
          orderStatus: initialOrderStatus,
          priceTierSnapshot: resolvedTierUsed,
          subtotalAmount: totals.subtotalAmount,
          shippingCostAmount: totals.shippingCostAmount,
          discountAmount: totals.discountAmount,
          promoCode: promoEval.appliedPromo?.code ?? null,
          promoId: promoEval.appliedPromo?.id ?? null,
          promoBurdenBearer: promoEval.appliedPromo ? promoEval.appliedPromo.burdenBearer : null,
          companyDiscountAmount: promoEval.companyBorneDiscount,
          hubDiscountAmount: promoEval.hubBorneDiscount,
          taxAmount: 0,
          serviceFeeAmount: 0,
          transactionFeeAmount: 0,
          totalAmount: totals.totalAmount,
          currency: 'IDR',
          stockReservationExpiresAt: reservationExpiresAt,
          affiliateCode: resolvedAffiliateCode,
          affiliateUserId: resolvedAffiliateUserId,
          affiliateLinkId: resolvedAffiliateLinkId,
          affiliateClickId: resolvedAffiliateUserId ? resolvedAffiliateClickId : null,
          affiliateAttributionSource: resolvedAffiliateUserId ? resolvedAttributionSource : null,
          customerType,
          affiliateAttributedAt: resolvedAffiliateUserId ? new Date().toISOString() : null,
          idempotencyKey,
          notes,
        });

        if (promoEval.appliedPromo) {
          if (promoEval.appliedPromo.maxQuota != null && promoEval.appliedPromo.maxQuota > 0) {
            const qRes = await tx
              .update(pricingPromotions)
              .set({
                usedQuota: sql`${pricingPromotions.usedQuota} + 1`,
                updatedAt: nowIso,
              })
              .where(
                and(
                  eq(pricingPromotions.id, promoEval.appliedPromo.id),
                  lt(pricingPromotions.usedQuota, promoEval.appliedPromo.maxQuota)
                )
              );
            if (qRes.rowsAffected === 0) {
              throw new Error(`Kuota promo "${promoEval.appliedPromo.code ?? promoEval.appliedPromo.name}" sudah habis.`);
            }
          } else {
            await tx
              .update(pricingPromotions)
              .set({
                usedQuota: sql`${pricingPromotions.usedQuota} + 1`,
                updatedAt: nowIso,
              })
              .where(eq(pricingPromotions.id, promoEval.appliedPromo.id));
          }

          await tx.insert(pricingPromotionUsages).values({
            id: crypto.randomUUID(),
            promotionId: promoEval.appliedPromo.id,
            orderId,
            userId: user?.id ?? null,
            customerKey: promoCustomerKey,
            discountAmount: promoEval.discountAmount,
            companyBorneDiscount: promoEval.companyBorneDiscount,
            hubBorneDiscount: promoEval.hubBorneDiscount,
          });
        }

        if (resolvedAffiliateProfileId) {
          await tx
            .update(affiliateProfiles)
            .set({
              totalOrders: sql`${affiliateProfiles.totalOrders} + 1`,
              totalAttributedSales: sql`${affiliateProfiles.totalAttributedSales} + ${totals.totalAmount}`,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(affiliateProfiles.id, resolvedAffiliateProfileId));

          if (resolvedAffiliateLinkId) {
            await tx
              .update(affiliateLinks)
              .set({
                ordersCount: sql`${affiliateLinks.ordersCount} + 1`,
                attributedSalesAmount: sql`${affiliateLinks.attributedSalesAmount} + ${totals.totalAmount}`,
                updatedAt: new Date().toISOString(),
              })
              .where(eq(affiliateLinks.id, resolvedAffiliateLinkId));
          }
        }

        for (const line of pricedLines) {
          // Deduct from legacy inventoryStocks for full storefront backward compatibility
          const stockWhere = fulfillmentPartnerId
            ? and(
                eq(inventoryStocks.productId, line.productId),
                eq(inventoryStocks.partnerProfileId, fulfillmentPartnerId),
                gte(inventoryStocks.quantityAvailable, line.quantity)
              )
            : and(
                eq(inventoryStocks.productId, line.productId),
                isNull(inventoryStocks.partnerProfileId),
                gte(inventoryStocks.quantityAvailable, line.quantity)
              );

          const updateResult = await tx
            .update(inventoryStocks)
            .set({
              quantityAvailable: sql`${inventoryStocks.quantityAvailable} - ${line.quantity}`,
              quantityReserved: sql`${inventoryStocks.quantityReserved} + ${line.quantity}`,
              updatedAt: new Date().toISOString(),
            })
            .where(stockWhere);

          // Also reserve cleanly in inventory_balances + stock_reservations
          const variantKey = line.variantId || '__BASE__';
          const existingBalRows = await tx
            .select({ id: inventoryBalances.id })
            .from(inventoryBalances)
            .where(
              and(
                eq(inventoryBalances.productId, line.productId),
                eq(inventoryBalances.variantKey, variantKey),
                eq(inventoryBalances.warehouseId, resolvedWarehouseId)
              )
            )
            .limit(1);

          const balWhere = and(
            eq(inventoryBalances.productId, line.productId),
            eq(inventoryBalances.variantKey, variantKey),
            eq(inventoryBalances.warehouseId, resolvedWarehouseId),
            gte(inventoryBalances.quantityAvailable, line.quantity)
          );
          const balRes = await tx
            .update(inventoryBalances)
            .set({
              quantityAvailable: sql`${inventoryBalances.quantityAvailable} - ${line.quantity}`,
              quantityReserved: sql`${inventoryBalances.quantityReserved} + ${line.quantity}`,
              updatedAt: new Date().toISOString(),
            })
            .where(balWhere);

          if ((existingBalRows.length > 0 && balRes.rowsAffected === 0) || (updateResult.rowsAffected === 0 && balRes.rowsAffected === 0)) {
            throw new Error(
              `Insufficient available stock at ${fulfillmentLocationLabel} for "${line.name}".`
            );
          }

          await tx.insert(stockReservations).values({
            id: crypto.randomUUID(),
            orderId,
            warehouseId: resolvedWarehouseId,
            productId: line.productId,
            variantId: line.variantId,
            quantityReserved: line.quantity,
            status: 'active',
          });
        }

        await tx.insert(orderStatusHistory).values({
          id: crypto.randomUUID(),
          orderId,
          fromStatus: null,
          toStatus: initialOrderStatus,
          changedByUserId: user?.id ?? null,
          reason: user ? 'Order submitted via portal checkout' : 'Guest order submitted via checkout',
        });

        for (const line of pricedLines) {
          const costKey = `${line.productId}::${line.variantId || '__BASE__'}`;
          const unitCostInfo = wholesaleCostMap.get(costKey);
          const marginCalc = computeOrderLineMargin({
            unitSellingPrice: line.unitPriceAmount,
            hubUnitCost: unitCostInfo?.unitCost ?? null,
            quantity: line.quantity,
          });
          await tx.insert(orderItems).values({
            id: crypto.randomUUID(),
            orderId,
            productId: line.productId,
            variantId: line.variantId,
            skuSnapshot: line.skuSnapshot,
            variantNameSnapshot: line.variantNameSnapshot,
            productNameSnapshot: line.name,
            unitPriceAmount: line.unitPriceAmount,
            retailPriceSnapshot: line.retailPriceSnapshot,
            hppSnapshot: line.hppSnapshot,
            promoDiscountShare: line.promoDiscountShare,
            quantity: line.quantity,
            lineTotalAmount: line.lineTotalAmount,
            fulfillmentSourceType: activeHubProfile ? 'hub_direct' : 'company_central',
            fulfillmentWarehouseId: resolvedWarehouseId,
            fulfillmentPartnerId,
            fulfillmentSourceLabel: fulfillmentLocationLabel,
            hubPurchaseCostSnapshot: marginCalc.costTotal,
            hubGrossMarginSnapshot: marginCalc.grossMargin,
            affiliateEligibleSnapshot: line.affiliateEligibleSnapshot,
            commissionRateBpsSnapshot: line.commissionRateBpsSnapshot,
            eligibleLineAmountSnapshot: line.eligibleLineAmountSnapshot,
          });
        }

        await tx.insert(payments).values({
          id: crypto.randomUUID(),
          orderId,
          paymentMethod,
          paymentReference: null,
          amountPaid: 0,
          currency: 'IDR',
          paymentStatus: 'unpaid',
          paidAt: null,
          recipientType: routingCheck.recipientType,
          recipientPartnerId: activeHubProfile ? fulfillmentPartnerId : null,
          recipientLabelSnapshot: fulfillmentLocationLabel,
          recipientBankName:
            activeHubProfile && paymentMethod === 'bank_transfer'
              ? activeHubProfile.paymentBankName ?? null
              : null,
          recipientAccountNumber:
            activeHubProfile && paymentMethod === 'bank_transfer'
              ? activeHubProfile.paymentAccountNumber ?? null
              : null,
          recipientAccountHolder:
            activeHubProfile && paymentMethod === 'bank_transfer'
              ? activeHubProfile.paymentAccountHolder ?? null
              : null,
          recipientQrisMerchantId:
            activeHubProfile && paymentMethod === 'qris_manual'
              ? activeHubProfile.paymentQrisMerchantId ?? null
              : null,
          recipientQrisImageUrl:
            activeHubProfile && paymentMethod === 'qris_manual'
              ? activeHubProfile.paymentQrisImageUrl ?? null
              : null,
          expiresAt: reservationExpiresAt,
        });

        if (deliveryMode === 'pickup' && partnerRecord?.partnerTier === 'dgoinks_hub') {
          const pickupCode = formatHubPickupCode(crypto.randomBytes(4).toString('hex'));
          await tx.insert(hubPickupRecords).values({
            id: crypto.randomUUID(),
            orderId,
            hubPartnerId: partnerRecord.id,
            warehouseId: resolvedWarehouseId,
            pickupCode,
            qrPayload: buildHubPickupQrPayload({
              pickupCode,
              orderNumber,
              hubCode: partnerRecord.partnerCode,
            }),
            status: 'ALLOCATED',
          });
        }
      });

      await writeAuditLog(db, user?.id ?? null, 'order_created', 'orders', orderId, {
        orderNumber,
        guestOrder: !user,
        totalAmount: totals.totalAmount,
        paymentMethod,
        fulfillmentLocationLabel,
      });

      await emitAdminNotification(db, {
        category: 'order',
        title: `New Order Placed (${orderNumber})`,
        message: `${user ? user.fullName : guestShipping?.recipientName ?? 'Guest Customer'} placed order ${orderNumber} (${fulfillmentLocationLabel}).`,
        severity: 'info',
        targetEntity: 'orders',
        targetId: orderId,
        createdByUserId: user?.id ?? null,
      });

      if (user) {
        await createAndQueueBusinessNotification(db, {
          recipientUserId: user.id,
          category: 'order',
          messageGroup: 'transactional',
          notificationType: 'order_created',
          title: `Pesanan ${orderNumber} Berhasil Dibuat`,
          message: `Pesanan Anda (${orderNumber}) senilai ${totals.totalAmount.toLocaleString('id-ID')} IDR berhasil dibuat melalui ${fulfillmentLocationLabel}.`,
          relatedEntityType: 'orders',
          relatedRecordId: orderId,
          priority: 'normal',
          idempotencyKey: `order_created:${orderId}:${user.id}`,
          emailTemplateKey: 'order_confirmation',
          whatsappTemplateKey: 'wa_order_created',
          templateVariables: {
            orderNumber,
            totalAmount: `Rp ${totals.totalAmount.toLocaleString('id-ID')}`,
            fulfillmentLocation: fulfillmentLocationLabel,
            status: initialOrderStatus,
          },
        });
      }

      if (fulfillmentPartnerId) {
        const partnerOwners = await db
          .select({ userId: partnerProfiles.userId })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, fulfillmentPartnerId))
          .limit(1);
        const partnerUserId = partnerOwners[0]?.userId;
        if (partnerUserId && partnerUserId !== user?.id) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: partnerUserId,
            category: 'partner',
            messageGroup: 'operational',
            notificationType: 'new_partner_order',
            title: `Pesanan Baru Masuk (${orderNumber})`,
            message: `Pesanan ${orderNumber} dialokasikan ke lokasi fulfillment Anda (${fulfillmentLocationLabel}).`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: 'high',
            idempotencyKey: `new_partner_order:${orderId}:${partnerUserId}`,
            emailTemplateKey: 'order_status_update',
            whatsappTemplateKey: 'wa_order_created',
            templateVariables: {
              orderNumber,
              totalAmount: `Rp ${totals.totalAmount.toLocaleString('id-ID')}`,
              status: initialOrderStatus,
            },
            });
        }
        if (activeHubProfile) {
          await checkAndNotifyHubLowStock(db, {
            warehouseId: resolvedWarehouseId,
            hubPartnerId: fulfillmentPartnerId!,
            hubOwnerUserId: partnerUserId,
            hubName: fulfillmentLocationLabel,
            items: pricedLines.map((l) => ({
              productId: l.productId,
              variantId: l.variantId,
              productName: l.name,
            })),
            actorUserId: user?.id ?? null,
          });
        }
      }

      const createdRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      const hydrated = await hydrateOrders(db, createdRows);

      return res.status(201).json({
        ok: true,
        order: hydrated[0],
        message: `Order ${orderNumber} placed and inventory reserved in Turso.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to place order.';
      const statusCode = /Insufficient available stock/i.test(msg) ? 409 : 500;
      return res.status(statusCode).json({ ok: false, message: msg });
    }
  });

  app.post('/api/orders/track', async (req: AuthedRequest, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    const { orderNumber, contact, normalizedEmail, normalizedDigits } = normalizeOrderLookupInput(
      typeof req.body?.orderNumber === 'string' ? req.body.orderNumber : '',
      typeof req.body?.contact === 'string' ? req.body.contact : ''
    );

    if (orderNumber.length < 6) {
      return res.status(400).json({
        ok: false,
        message: 'Mohon masukkan Nomor Pesanan yang valid (contoh: DGO-20261124-ABC123).',
      });
    }

    try {
      const sessionUser = await resolveSessionUser(req);
      const foundRows = await db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          buyerUserId: orders.buyerUserId,
          buyerName: users.fullName,
          buyerEmail: users.email,
          buyerMemberId: users.memberId,
          userPhone: users.phoneWhatsapp,
          guestName: orders.guestName,
          guestEmail: orders.guestEmail,
          guestPhone: orders.guestPhone,
          warehouseId: orders.warehouseId,
          fulfillmentPartnerId: orders.fulfillmentPartnerId,
          fulfillmentLocationLabel: orders.fulfillmentLocationLabel,
          fulfillmentStatus: orders.fulfillmentStatus,
          fulfillmentMethod: orders.fulfillmentMethod,
          pickupReadyAt: orders.pickupReadyAt,
          pickedUpAt: orders.pickedUpAt,
          deliveryCourier: orders.deliveryCourier,
          deliveryTrackingNumber: orders.deliveryTrackingNumber,
          shippedAt: orders.shippedAt,
          deliveredAt: orders.deliveredAt,
          stockReservationExpiresAt: orders.stockReservationExpiresAt,
          refundStatus: orders.refundStatus,
          refundedAt: orders.refundedAt,
          refundAmount: orders.refundAmount,
          refundMethod: orders.refundMethod,
          refundReference: orders.refundReference,
          refundProofUrl: orders.refundProofUrl,
          refundReason: orders.refundReason,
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
          customerType: orders.customerType,
          affiliateCode: orders.affiliateCode,
          affiliateClickId: orders.affiliateClickId,
          affiliateAttributionSource: orders.affiliateAttributionSource,
          affiliateAttributedAt: orders.affiliateAttributedAt,
          createdAt: orders.createdAt,
          updatedAt: orders.updatedAt,
        })
        .from(orders)
        .leftJoin(users, eq(orders.buyerUserId, users.id))
        .where(sql`upper(${orders.orderNumber}) = ${orderNumber}`)
        .limit(1);

      if (foundRows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: 'Pesanan tidak ditemukan atau nomor HP / email verifikasi tidak sesuai.',
        });
      }

      const row = foundRows[0];
      const isPrivilegedSession = Boolean(
        sessionUser &&
          (sessionUser.id === row.buyerUserId ||
            isEnterpriseConsoleRole(sessionUser.roleCode, sessionUser.secondaryRoles))
      );

      if (!isPrivilegedSession) {
        if (contact.length < 4) {
          return res.status(400).json({
            ok: false,
            message:
              'Masukkan No. HP / WhatsApp atau Email yang digunakan saat pemesanan untuk verifikasi.',
          });
        }
        const snap = safeParseShippingSnapshot(row.shippingSnapshotJson);
        const candidateEmails = [row.guestEmail, row.buyerEmail]
          .filter((v): v is string => Boolean(v && v.trim()))
          .map((v) => v.trim().toLowerCase());
        const candidatePhones = [row.guestPhone, snap?.phoneWhatsapp, row.userPhone]
          .filter((v): v is string => Boolean(v && v.trim()))
          .map((v) => normalizeOrderLookupInput('', v).normalizedDigits)
          .filter((d) => d.length >= 8);

        const emailMatches =
          normalizedEmail.includes('@') && candidateEmails.includes(normalizedEmail);
        const phoneMatches =
          normalizedDigits.length >= 8 && candidatePhones.includes(normalizedDigits);

        if (!emailMatches && !phoneMatches) {
          return res.status(404).json({
            ok: false,
            message: 'Pesanan tidak ditemukan atau nomor HP / email verifikasi tidak sesuai.',
          });
        }
      }

      const hydrated = await hydrateOrders(db, [row]);
      return res.json({ ok: true, order: hydrated[0] });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal memeriksa status pesanan.',
      });
    }
  });

  app.get('/api/orders/mine', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;

    try {
      const orderRows = await db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          buyerUserId: orders.buyerUserId,
          buyerName: users.fullName,
          buyerEmail: users.email,
          buyerMemberId: users.memberId,
          guestName: orders.guestName,
          guestEmail: orders.guestEmail,
          guestPhone: orders.guestPhone,
          warehouseId: orders.warehouseId,
          fulfillmentPartnerId: orders.fulfillmentPartnerId,
          fulfillmentLocationLabel: orders.fulfillmentLocationLabel,
          fulfillmentStatus: orders.fulfillmentStatus,
          fulfillmentMethod: orders.fulfillmentMethod,
          pickupReadyAt: orders.pickupReadyAt,
          pickedUpAt: orders.pickedUpAt,
          deliveryCourier: orders.deliveryCourier,
          deliveryTrackingNumber: orders.deliveryTrackingNumber,
          shippedAt: orders.shippedAt,
          deliveredAt: orders.deliveredAt,
          stockReservationExpiresAt: orders.stockReservationExpiresAt,
          refundStatus: orders.refundStatus,
          refundedAt: orders.refundedAt,
          refundAmount: orders.refundAmount,
          refundMethod: orders.refundMethod,
          refundReference: orders.refundReference,
          refundProofUrl: orders.refundProofUrl,
          refundReason: orders.refundReason,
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
          customerType: orders.customerType,
          affiliateCode: orders.affiliateCode,
          affiliateClickId: orders.affiliateClickId,
          affiliateAttributionSource: orders.affiliateAttributionSource,
          affiliateAttributedAt: orders.affiliateAttributedAt,
          createdAt: orders.createdAt,
          updatedAt: orders.updatedAt,
        })
        .from(orders)
        .leftJoin(users, eq(orders.buyerUserId, users.id))
        .where(eq(orders.buyerUserId, user.id))
        .orderBy(desc(orders.createdAt));

      const hydrated = await hydrateOrders(db, orderRows);
      return res.json({ items: hydrated });
    } catch (err) {
      return res.status(500).json({
        items: [],
        message: err instanceof Error ? err.message : 'Unable to load your orders.',
      });
    }
  });

  app.get('/api/orders/mine/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const orderId = String(req.params.id ?? '');

    try {
      const orderRows = await db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          buyerUserId: orders.buyerUserId,
          buyerName: users.fullName,
          buyerEmail: users.email,
          buyerMemberId: users.memberId,
          guestName: orders.guestName,
          guestEmail: orders.guestEmail,
          guestPhone: orders.guestPhone,
          warehouseId: orders.warehouseId,
          fulfillmentPartnerId: orders.fulfillmentPartnerId,
          fulfillmentLocationLabel: orders.fulfillmentLocationLabel,
          fulfillmentStatus: orders.fulfillmentStatus,
          fulfillmentMethod: orders.fulfillmentMethod,
          pickupReadyAt: orders.pickupReadyAt,
          pickedUpAt: orders.pickedUpAt,
          deliveryCourier: orders.deliveryCourier,
          deliveryTrackingNumber: orders.deliveryTrackingNumber,
          shippedAt: orders.shippedAt,
          deliveredAt: orders.deliveredAt,
          stockReservationExpiresAt: orders.stockReservationExpiresAt,
          refundStatus: orders.refundStatus,
          refundedAt: orders.refundedAt,
          refundAmount: orders.refundAmount,
          refundMethod: orders.refundMethod,
          refundReference: orders.refundReference,
          refundProofUrl: orders.refundProofUrl,
          refundReason: orders.refundReason,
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
          customerType: orders.customerType,
          affiliateCode: orders.affiliateCode,
          affiliateClickId: orders.affiliateClickId,
          affiliateAttributionSource: orders.affiliateAttributionSource,
          affiliateAttributedAt: orders.affiliateAttributedAt,
          createdAt: orders.createdAt,
          updatedAt: orders.updatedAt,
        })
        .from(orders)
        .leftJoin(users, eq(orders.buyerUserId, users.id))
        .where(and(eq(orders.id, orderId), eq(orders.buyerUserId, user.id)))
        .limit(1);

      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Order not found.' });
      }

      const hydrated = await hydrateOrders(db, orderRows);
      return res.json({ ok: true, order: hydrated[0] });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to load order tracking details.',
      });
    }
  });

  app.patch('/api/orders/track/payment-reference', async (req: AuthedRequest, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    const { orderNumber, contact, normalizedEmail, normalizedDigits } = normalizeOrderLookupInput(
      typeof req.body?.orderNumber === 'string' ? req.body.orderNumber : '',
      typeof req.body?.contact === 'string' ? req.body.contact : ''
    );
    const paymentReference = String(req.body?.paymentReference ?? '').trim();
    const proofImageUrl =
      typeof req.body?.proofImageUrl === 'string' && req.body.proofImageUrl.trim()
        ? req.body.proofImageUrl.trim().slice(0, 500)
        : null;
    const proofNotes =
      typeof req.body?.proofNotes === 'string' && req.body.proofNotes.trim()
        ? req.body.proofNotes.trim().slice(0, 300)
        : null;

    if (orderNumber.length < 6) {
      return res.status(400).json({
        ok: false,
        message: 'Mohon masukkan Nomor Pesanan yang valid.',
      });
    }
    if (paymentReference.length < 3 || paymentReference.length > 120) {
      return res.status(400).json({
        ok: false,
        message: 'Mohon masukkan referensi bukti transfer yang valid (3–120 karakter).',
      });
    }

    try {
      const sessionUser = await resolveSessionUser(req);
      const foundRows = await db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          orderStatus: orders.orderStatus,
          fulfillmentPartnerId: orders.fulfillmentPartnerId,
          buyerUserId: orders.buyerUserId,
          buyerEmail: users.email,
          userPhone: users.phoneWhatsapp,
          guestName: orders.guestName,
          guestEmail: orders.guestEmail,
          guestPhone: orders.guestPhone,
          shippingSnapshotJson: orders.shippingSnapshotJson,
        })
        .from(orders)
        .leftJoin(users, eq(orders.buyerUserId, users.id))
        .where(sql`upper(${orders.orderNumber}) = ${orderNumber}`)
        .limit(1);

      if (foundRows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: 'Pesanan tidak ditemukan atau kontak verifikasi tidak sesuai.',
        });
      }

      const order = foundRows[0];
      const isPrivilegedSession = Boolean(
        sessionUser &&
          (sessionUser.id === order.buyerUserId ||
            isEnterpriseConsoleRole(sessionUser.roleCode, sessionUser.secondaryRoles))
      );

      if (!isPrivilegedSession) {
        if (contact.length < 4) {
          return res.status(400).json({
            ok: false,
            message: 'Masukkan No. HP / WhatsApp atau Email pemesanan untuk verifikasi.',
          });
        }
        const snap = safeParseShippingSnapshot(order.shippingSnapshotJson);
        const candidateEmails = [order.guestEmail, order.buyerEmail]
          .filter((v): v is string => Boolean(v && v.trim()))
          .map((v) => v.trim().toLowerCase());
        const candidatePhones = [order.guestPhone, snap?.phoneWhatsapp, order.userPhone]
          .filter((v): v is string => Boolean(v && v.trim()))
          .map((v) => normalizeOrderLookupInput('', v).normalizedDigits)
          .filter((d) => d.length >= 8);

        const emailMatches =
          normalizedEmail.includes('@') && candidateEmails.includes(normalizedEmail);
        const phoneMatches =
          normalizedDigits.length >= 8 && candidatePhones.includes(normalizedDigits);

        if (!emailMatches && !phoneMatches) {
          return res.status(404).json({
            ok: false,
            message: 'Pesanan tidak ditemukan atau kontak verifikasi tidak sesuai.',
          });
        }
      }

      if (order.orderStatus === 'cancelled') {
        return res.status(400).json({
          ok: false,
          message: 'Tidak dapat mengunggah bukti pembayaran untuk pesanan yang dibatalkan.',
        });
      }

      await db
        .update(payments)
        .set({
          paymentReference,
          ...(proofImageUrl ? { proofImageUrl } : {}),
          ...(proofNotes ? { proofNotes } : {}),
          paymentStatus: 'pending_verification',
        })
        .where(eq(payments.orderId, order.id));

      await writeAuditLog(db, sessionUser?.id ?? null, 'guest_payment_reference_submitted', 'payments', order.id, {
        orderNumber: order.orderNumber,
        paymentReference,
        hasProofImage: Boolean(proofImageUrl),
        isGuest: !order.buyerUserId,
      });

      if (order.fulfillmentPartnerId) {
        const partnerOwners = await db
          .select({ userId: partnerProfiles.userId })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, order.fulfillmentPartnerId))
          .limit(1);
        const hubOwnerId = partnerOwners[0]?.userId;
        if (hubOwnerId && hubOwnerId !== sessionUser?.id) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: hubOwnerId,
            category: 'payment',
            messageGroup: 'operational',
            notificationType: 'hub_payment_proof_submitted',
            title: `Bukti Bayar Masuk untuk ${order.orderNumber}`,
            message: `${order.guestName ?? 'Pembeli'} mengirim bukti transfer "${paymentReference}" untuk pesanan ${order.orderNumber}. Silakan cek mutasi rekening/QRIS Hub Anda dan verifikasi.`,
            relatedEntityType: 'orders',
            relatedRecordId: order.id,
            priority: 'high',
            idempotencyKey: `hub_payproof:${order.id}:${paymentReference}`,
          });
        }
      }

      await notifyAdminsDirectInAppOnly(db, {
        category: 'payment',
        notificationType: 'payment_verification_needed',
        title: `Bukti Pembayaran Pelanggan (${order.orderNumber})`,
        message: `${order.guestName ?? 'Pembeli'} mengunggah referensi pembayaran "${paymentReference}" untuk ${order.orderNumber}.`,
        relatedEntityType: 'orders',
        relatedRecordId: order.id,
        priority: 'normal',
        roleCodes: ['super_admin', 'admin', 'finance_controller', 'operations_manager'],
      });

      return res.json({
        ok: true,
        paymentReference,
        proofImageUrl,
        proofNotes,
        paymentStatus: 'pending_verification',
        message: 'Referensi pembayaran berhasil dikirim dan menunggu verifikasi DGOINKS Hub.',
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal mengirim referensi pembayaran.',
      });
    }
  });

  app.post('/api/orders/track/cancel', async (req: AuthedRequest, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    const { orderNumber, contact, normalizedEmail, normalizedDigits } = normalizeOrderLookupInput(
      typeof req.body?.orderNumber === 'string' ? req.body.orderNumber : '',
      typeof req.body?.contact === 'string' ? req.body.contact : ''
    );
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 240)
        : 'Dibatalkan oleh pembeli sebelum pembayaran diverifikasi';

    if (orderNumber.length < 6) {
      return res.status(400).json({ ok: false, message: 'Nomor pesanan tidak valid.' });
    }

    try {
      const sessionUser = await resolveSessionUser(req);
      const foundRows = await db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          orderStatus: orders.orderStatus,
          warehouseId: orders.warehouseId,
          fulfillmentPartnerId: orders.fulfillmentPartnerId,
          buyerUserId: orders.buyerUserId,
          buyerEmail: users.email,
          userPhone: users.phoneWhatsapp,
          guestEmail: orders.guestEmail,
          guestPhone: orders.guestPhone,
          shippingSnapshotJson: orders.shippingSnapshotJson,
        })
        .from(orders)
        .leftJoin(users, eq(orders.buyerUserId, users.id))
        .where(sql`upper(${orders.orderNumber}) = ${orderNumber}`)
        .limit(1);

      if (foundRows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: 'Pesanan tidak ditemukan atau kontak verifikasi tidak sesuai.',
        });
      }

      const order = foundRows[0];
      const isPrivilegedSession = Boolean(
        sessionUser &&
          (sessionUser.id === order.buyerUserId ||
            isEnterpriseConsoleRole(sessionUser.roleCode, sessionUser.secondaryRoles))
      );

      if (!isPrivilegedSession) {
        if (contact.length < 4) {
          return res.status(400).json({
            ok: false,
            message: 'Masukkan No. HP / WhatsApp atau Email pemesanan untuk membatalkan pesanan.',
          });
        }
        const snap = safeParseShippingSnapshot(order.shippingSnapshotJson);
        const candidateEmails = [order.guestEmail, order.buyerEmail]
          .filter((v): v is string => Boolean(v && v.trim()))
          .map((v) => v.trim().toLowerCase());
        const candidatePhones = [order.guestPhone, snap?.phoneWhatsapp, order.userPhone]
          .filter((v): v is string => Boolean(v && v.trim()))
          .map((v) => normalizeOrderLookupInput('', v).normalizedDigits)
          .filter((d) => d.length >= 8);

        const emailMatches =
          normalizedEmail.includes('@') && candidateEmails.includes(normalizedEmail);
        const phoneMatches =
          normalizedDigits.length >= 8 && candidatePhones.includes(normalizedDigits);

        if (!emailMatches && !phoneMatches) {
          return res.status(404).json({
            ok: false,
            message: 'Pesanan tidak ditemukan atau kontak verifikasi tidak sesuai.',
          });
        }
      }

      const payRows = await db
        .select({ paymentStatus: payments.paymentStatus })
        .from(payments)
        .where(eq(payments.orderId, order.id))
        .limit(1);

      if (payRows[0]?.paymentStatus === 'paid') {
        return res.status(400).json({
          ok: false,
          message: 'Pesanan yang pembayarannya sudah diverifikasi lunas tidak dapat dibatalkan mandiri.',
        });
      }

      if (!canBuyerCancelOrder(order.orderStatus as OrderStatus)) {
        return res.status(400).json({
          ok: false,
          message: 'Pesanan yang sudah dikonfirmasi/diproses tidak dapat dibatalkan mandiri.',
        });
      }

      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx
          .update(orders)
          .set({ orderStatus: 'cancelled', fulfillmentStatus: 'cancelled', updatedAt: nowIso })
          .where(eq(orders.id, order.id));

        await tx.insert(orderStatusHistory).values({
          id: crypto.randomUUID(),
          orderId: order.id,
          fromStatus: order.orderStatus,
          toStatus: 'cancelled',
          changedByUserId: sessionUser?.id ?? null,
          reason,
        });

        await tx
          .update(hubPickupRecords)
          .set({ status: 'CANCELLED', updatedAt: nowIso })
          .where(eq(hubPickupRecords.orderId, order.id));

        if (isStockReservedStatus(order.orderStatus as OrderStatus)) {
          await releaseOrderStockReservationsTx(tx, {
            orderId: order.id,
            orderNumber: order.orderNumber,
            fallbackWarehouseId: order.warehouseId || 'wh-main-central',
            items,
            actorUserId: sessionUser?.id ?? null,
            reason: `Dibatalkan pembeli (${order.orderNumber}): ${reason}`,
          });
        }
      });

      await writeAuditLog(db, sessionUser?.id ?? null, 'guest_or_buyer_order_cancelled', 'orders', order.id, {
        orderNumber: order.orderNumber,
        reason,
        isGuest: !order.buyerUserId,
      });

      await cancelOrReverseOrderCommissions(db, order.id, sessionUser?.id ?? null, reason).catch(
        () => undefined
      );

      return res.json({
        ok: true,
        orderStatus: 'cancelled',
        message: `Pesanan ${order.orderNumber} dibatalkan dan reservasi stok dikembalikan.`,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal membatalkan pesanan.',
      });
    }
  });

  app.patch('/api/orders/:id/payment-reference', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const orderId = String(req.params.id ?? '');
    const paymentReference = String(req.body?.paymentReference ?? '').trim();
    const proofImageUrl =
      typeof req.body?.proofImageUrl === 'string' && req.body.proofImageUrl.trim()
        ? req.body.proofImageUrl.trim().slice(0, 500)
        : null;
    const proofNotes =
      typeof req.body?.proofNotes === 'string' && req.body.proofNotes.trim()
        ? req.body.proofNotes.trim().slice(0, 300)
        : null;

    if (paymentReference.length < 3 || paymentReference.length > 120) {
      return res.status(400).json({
        ok: false,
        message: 'Please provide a valid transfer / payment reference (3–120 characters).',
      });
    }

    try {
      const orderRows = await db
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.buyerUserId, user.id)))
        .limit(1);

      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Order not found.' });
      }
      const order = orderRows[0];
      if (order.orderStatus === 'cancelled') {
        return res.status(400).json({
          ok: false,
          message: 'Cannot submit payment confirmation for a cancelled order.',
        });
      }

      await db
        .update(payments)
        .set({
          paymentReference,
          ...(proofImageUrl ? { proofImageUrl } : {}),
          ...(proofNotes ? { proofNotes } : {}),
          paymentStatus: 'pending_verification',
        })
        .where(eq(payments.orderId, orderId));

      await writeAuditLog(db, user.id, 'payment_reference_submitted', 'payments', orderId, {
        orderNumber: order.orderNumber,
        paymentReference,
        hasProofImage: Boolean(proofImageUrl),
      });

      await createAndQueueBusinessNotification(db, {
        recipientUserId: user.id,
        category: 'payment',
        messageGroup: 'transactional',
        notificationType: 'payment_reference_submitted',
        title: `Bukti Pembayaran ${order.orderNumber} Diterima`,
        message: `Referensi pembayaran "${paymentReference}" telah dicatat dan menunggu verifikasi DGOINKS Hub.`,
        relatedEntityType: 'orders',
        relatedRecordId: orderId,
        priority: 'normal',
        idempotencyKey: `payref:${orderId}:${paymentReference}`,
      });

      if (order.fulfillmentPartnerId) {
        const partnerOwners = await db
          .select({ userId: partnerProfiles.userId })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, order.fulfillmentPartnerId))
          .limit(1);
        const hubOwnerId = partnerOwners[0]?.userId;
        if (hubOwnerId && hubOwnerId !== user.id) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: hubOwnerId,
            category: 'payment',
            messageGroup: 'operational',
            notificationType: 'hub_payment_proof_submitted',
            title: `Bukti Bayar Masuk untuk ${order.orderNumber}`,
            message: `${user.fullName} mengirim bukti transfer "${paymentReference}" untuk pesanan ${order.orderNumber}. Silakan cek mutasi rekening/QRIS Hub Anda dan verifikasi.`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: 'high',
            idempotencyKey: `hub_payproof:${orderId}:${paymentReference}`,
          });
        }
      }

      await notifyAdminsDirectInAppOnly(db, {
        category: 'payment',
        notificationType: 'payment_verification_needed',
        title: `Bukti Pembayaran Pelanggan (${order.orderNumber})`,
        message: `${user.fullName} mengunggah referensi pembayaran "${paymentReference}" untuk ${order.orderNumber}.`,
        relatedEntityType: 'orders',
        relatedRecordId: orderId,
        priority: 'normal',
        roleCodes: ['super_admin', 'admin', 'finance_controller', 'operations_manager'],
      });

      return res.json({
        ok: true,
        paymentStatus: 'pending_verification',
        paymentReference,
        proofImageUrl,
        proofNotes,
        message: 'Payment proof saved. Your serving DGOINKS Hub will verify it shortly.',
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to save payment reference.',
      });
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const orderId = String(req.params.id ?? '');

    try {
      const orderRows = await db
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.buyerUserId, user.id)))
        .limit(1);

      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Order not found.' });
      }
      const order = orderRows[0];

      if (!canBuyerCancelOrder(order.orderStatus as OrderStatus)) {
        return res.status(400).json({
          ok: false,
          message: 'Orders already confirmed or in processing can no longer be self-cancelled.',
        });
      }

      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));

      await db.transaction(async (tx) => {
        const nowIso = new Date().toISOString();
        await tx
          .update(orders)
          .set({ orderStatus: 'cancelled', fulfillmentStatus: 'cancelled', updatedAt: nowIso })
          .where(eq(orders.id, orderId));

        await tx.insert(orderStatusHistory).values({
          id: crypto.randomUUID(),
          orderId,
          fromStatus: order.orderStatus,
          toStatus: 'cancelled',
          changedByUserId: user.id,
          reason: 'Cancelled by buyer via Order Tracking',
        });

        await tx
          .update(hubPickupRecords)
          .set({ status: 'CANCELLED', updatedAt: nowIso })
          .where(eq(hubPickupRecords.orderId, orderId));

        if (isStockReservedStatus(order.orderStatus as OrderStatus)) {
          await releaseOrderStockReservationsTx(tx, {
            orderId,
            orderNumber: order.orderNumber,
            fallbackWarehouseId: order.warehouseId || 'wh-main-central',
            items,
            actorUserId: user.id,
            reason: `Cancelled by buyer via Order Tracking (${order.orderNumber})`,
          });
        }
      });

      await writeAuditLog(db, user.id, 'order_cancelled_by_buyer', 'orders', orderId, {
        orderNumber: order.orderNumber,
      });

      await cancelOrReverseOrderCommissions(
        db,
        orderId,
        user.id,
        'Pesanan dibatalkan oleh pembeli melalui Pelacakan Pesanan'
      ).catch(() => undefined);

      await createAndQueueBusinessNotification(db, {
        recipientUserId: user.id,
        category: 'order',
        messageGroup: 'transactional',
        notificationType: 'order_cancelled',
        title: `Pesanan ${order.orderNumber} Dibatalkan`,
        message: `Pesanan ${order.orderNumber} berhasil dibatalkan dan stok yang dicadangkan telah dikembalikan.`,
        relatedEntityType: 'orders',
        relatedRecordId: orderId,
        priority: 'normal',
        idempotencyKey: `order_cancelled_buyer:${orderId}`,
        emailTemplateKey: 'order_status_update',
        templateVariables: {
          orderNumber: order.orderNumber,
          status: 'cancelled',
        },
      });

      if (order.fulfillmentPartnerId) {
        const partnerOwners = await db
          .select({ userId: partnerProfiles.userId })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, order.fulfillmentPartnerId))
          .limit(1);
        const partnerUserId = partnerOwners[0]?.userId;
        if (partnerUserId && partnerUserId !== user.id) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: partnerUserId,
            category: 'partner',
            messageGroup: 'operational',
            notificationType: 'partner_order_cancelled',
            title: `Pesanan Mitra ${order.orderNumber} Dibatalkan`,
            message: `Pembeli membatalkan pesanan ${order.orderNumber}. Stok reservasi telah dikembalikan.`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: 'normal',
            idempotencyKey: `partner_order_cancelled:${orderId}:${partnerUserId}`,
          });
        }
      }

      return res.json({
        ok: true,
        message: `Order ${order.orderNumber} cancelled and reserved stock returned to inventory.`,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to cancel order.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Partner Hub & Admin Order Fulfillment Management
  // ---------------------------------------------------------------------------
  app.get('/api/fulfillment/orders', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const isAdmin = isAdminRole(user.roleCode);
    const partnerId =
      user.partnerProfile && user.partnerProfile.verificationStatus === 'approved'
        ? user.partnerProfile.id
        : null;

    if (!isAdmin && !partnerId) {
      return res.status(403).json({
        ok: false,
        message: 'Only verified fulfillment partners or administrators can access fulfillment orders.',
      });
    }

    try {
      const baseQuery = db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          buyerUserId: orders.buyerUserId,
          buyerName: users.fullName,
          buyerEmail: users.email,
          fulfillmentPartnerId: orders.fulfillmentPartnerId,
          fulfillmentLocationLabel: orders.fulfillmentLocationLabel,
          shippingAddressId: orders.shippingAddressId,
          shippingSnapshotJson: orders.shippingSnapshotJson,
          orderChannel: orders.orderChannel,
          orderStatus: orders.orderStatus,
          subtotalAmount: orders.subtotalAmount,
          totalAmount: orders.totalAmount,
          currency: orders.currency,
          notes: orders.notes,
          createdAt: orders.createdAt,
          updatedAt: orders.updatedAt,
        })
        .from(orders)
        .leftJoin(users, eq(orders.buyerUserId, users.id));

      const orderRows = isAdmin
        ? await baseQuery.orderBy(desc(orders.createdAt))
        : await baseQuery
            .where(eq(orders.fulfillmentPartnerId, partnerId!))
            .orderBy(desc(orders.createdAt));

      const hydrated = await hydrateOrders(db, orderRows);
      return res.json({ items: hydrated });
    } catch (err) {
      return res.status(500).json({
        items: [],
        message: err instanceof Error ? err.message : 'Unable to load fulfillment queue.',
      });
    }
  });

  app.patch('/api/fulfillment/orders/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb()!;
    const user = req.authUser!;
    const orderId = String(req.params.id ?? '');

    const nextOrderStatus =
      typeof req.body?.orderStatus === 'string' && req.body.orderStatus.trim()
        ? (req.body.orderStatus.trim() as OrderStatus)
        : null;
    const nextPaymentStatus =
      typeof req.body?.paymentStatus === 'string' && req.body.paymentStatus.trim()
        ? (req.body.paymentStatus.trim() as PaymentStatus)
        : null;

    if (!nextOrderStatus && !nextPaymentStatus) {
      return res.status(400).json({ ok: false, message: 'No status update supplied.' });
    }

    const isAdmin = isAdminRole(user.roleCode);
    const partnerId =
      user.partnerProfile && user.partnerProfile.verificationStatus === 'approved'
        ? user.partnerProfile.id
        : null;

    try {
      const orderRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (orderRows.length === 0) {
        return res.status(404).json({ ok: false, message: 'Order not found.' });
      }
      const order = orderRows[0];

      if (!canManageOrderFulfillment(user.roleCode, partnerId, order.fulfillmentPartnerId)) {
        return res.status(403).json({
          ok: false,
          message: 'You are not authorized to manage fulfillment for this order.',
        });
      }

      const currentStatus = order.orderStatus as OrderStatus;
      if (nextOrderStatus && nextOrderStatus !== currentStatus) {
        const allowed = getAllowedNextOrderStatuses(
          currentStatus,
          isAdmin ? 'admin' : 'partner'
        );
        if (!allowed.includes(nextOrderStatus)) {
          return res.status(400).json({
            ok: false,
            message: `Invalid status transition from "${currentStatus}" to "${nextOrderStatus}".`,
          });
        }
      }

      if (
        nextPaymentStatus &&
        !['unpaid', 'pending_verification', 'paid', 'failed', 'refunded'].includes(nextPaymentStatus)
      ) {
        return res.status(400).json({ ok: false, message: 'Invalid payment status.' });
      }

      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));

      await db.transaction(async (tx) => {
        if (nextOrderStatus && nextOrderStatus !== currentStatus) {
          await tx
            .update(orders)
            .set({
              orderStatus: nextOrderStatus,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(orders.id, orderId));

          const wasReserved = isStockReservedStatus(currentStatus);

          if (wasReserved && nextOrderStatus === 'cancelled') {
            await releaseOrderStockReservationsTx(tx, {
              orderId,
              orderNumber: order.orderNumber,
              fallbackWarehouseId: order.warehouseId || 'wh-main-central',
              items,
              actorUserId: user.id,
              reason: `Cancelled via Fulfillment Manager (${order.orderNumber})`,
            });
          } else if (wasReserved && isStockCommittedStatus(nextOrderStatus)) {
            await commitOrderStockReservationsTx(tx, {
              orderId,
              fallbackWarehouseId: order.warehouseId || 'wh-main-central',
              items,
            });
          }
        }

        if (nextPaymentStatus) {
          const paymentUpdates: Record<string, unknown> = {
            paymentStatus: nextPaymentStatus,
          };
          if (nextPaymentStatus === 'paid') {
            paymentUpdates.paidAt = new Date().toISOString();
            paymentUpdates.amountPaid = order.totalAmount;
          }
          await tx.update(payments).set(paymentUpdates).where(eq(payments.orderId, orderId));
        }
      });

      await writeAuditLog(db, user.id, 'order_fulfillment_updated', 'orders', orderId, {
        orderNumber: order.orderNumber,
        nextOrderStatus,
        nextPaymentStatus,
      });

      if (nextOrderStatus === 'cancelled' || nextOrderStatus === 'returned' || nextPaymentStatus === 'refunded' || nextPaymentStatus === 'failed') {
        await cancelOrReverseOrderCommissions(
          db,
          orderId,
          user.id,
          `Status fulfillment diperbarui ke ${nextOrderStatus ?? nextPaymentStatus}`
        ).catch(() => undefined);
      } else {
        if (nextPaymentStatus === 'paid' || nextOrderStatus === 'completed' || String(nextOrderStatus) === 'delivered') {
          await evaluateAndRecordOrderCommissions(db, orderId, user.id).catch(() => undefined);
        }
        if (nextOrderStatus === 'completed' || String(nextOrderStatus) === 'delivered') {
          await autoApproveCommissionOnOrderDelivered(db, orderId, user.id).catch(() => undefined);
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
            message: `Pembayaran sebesar ${order.totalAmount.toLocaleString('id-ID')} ${order.currency} untuk pesanan ${order.orderNumber} telah diverifikasi.`,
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
            message: `Status pembayaran pesanan ${order.orderNumber} telah diperbarui menjadi refunded setelah verifikasi.`,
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
            message: `Status pesanan ${order.orderNumber} diperbarui dari ${currentStatus} menjadi ${nextOrderStatus}.`,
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
            templateVariables: {
              orderNumber: order.orderNumber,
              status: nextOrderStatus,
            },
          });
        }
      }

      return res.json({
        ok: true,
        message: `Order ${order.orderNumber} updated in Turso.`,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to update order.',
      });
    }
  });
}
