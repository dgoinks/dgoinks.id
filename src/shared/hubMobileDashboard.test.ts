import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHubAnalyticsBuckets,
  buildHubRecentActivities,
  canVerifyOrRejectHubOrderPayment,
  classifyHubOrderUnifiedStatus,
  computeHubInventoryValuation,
  computeHubOrderFulfillmentProgress,
  getAuthorizedHubFullMenus,
  matchesHubOrderDateFilter,
  matchesHubOrderFilter,
  resolveAuthorizedPosPromoDiscount,
  resolveHubMobileNavTabForView,
} from './hubMobileDashboard';

test('classifyHubOrderUnifiedStatus maps all 8 operational order states accurately', () => {
  assert.equal(
    classifyHubOrderUnifiedStatus({
      orderStatus: 'pending_payment',
      payment: { paymentStatus: 'unpaid' },
    }),
    'awaiting_payment'
  );
  assert.equal(
    classifyHubOrderUnifiedStatus({
      orderStatus: 'pending_payment',
      payment: { paymentStatus: 'pending_verification' },
    }),
    'awaiting_verification'
  );
  assert.equal(
    classifyHubOrderUnifiedStatus({
      orderStatus: 'confirmed',
      payment: { paymentStatus: 'paid' },
    }),
    'paid'
  );
  assert.equal(
    classifyHubOrderUnifiedStatus({
      orderStatus: 'packed',
      payment: { paymentStatus: 'paid' },
    }),
    'processing'
  );
  assert.equal(
    classifyHubOrderUnifiedStatus({
      orderStatus: 'packed',
      payment: { paymentStatus: 'paid' },
      pickupRecord: { status: 'READY_FOR_PICKUP' },
    }),
    'ready_for_pickup'
  );
  assert.equal(
    classifyHubOrderUnifiedStatus({
      orderStatus: 'shipped',
      payment: { paymentStatus: 'paid' },
    }),
    'in_delivery'
  );
  assert.equal(
    classifyHubOrderUnifiedStatus({
      orderStatus: 'completed',
      payment: { paymentStatus: 'paid' },
    }),
    'completed'
  );
  assert.equal(
    classifyHubOrderUnifiedStatus({
      orderStatus: 'cancelled',
      refundStatus: 'completed',
      payment: { paymentStatus: 'refunded' },
    }),
    'cancelled_returned'
  );
  assert.equal(
    matchesHubOrderFilter(
      { orderStatus: 'shipped', payment: { paymentStatus: 'paid' } },
      'in_delivery'
    ),
    true
  );
});

test('computeHubOrderFulfillmentProgress handles pickup vs delivery step progression', () => {
  const pickupReady = computeHubOrderFulfillmentProgress({
    orderStatus: 'packed',
    orderChannel: 'hub_pickup',
    payment: { paymentStatus: 'paid' },
    pickupRecord: { status: 'READY_FOR_PICKUP' },
  });
  assert.equal(pickupReady.isPickup, true);
  assert.equal(pickupReady.stepIndex, 2);
  assert.deepEqual(pickupReady.steps, ['Pembayaran', 'Disiapkan', 'Siap Diambil', 'Diambil']);

  const delivered = computeHubOrderFulfillmentProgress({
    orderStatus: 'completed',
    orderChannel: 'website',
    payment: { paymentStatus: 'paid' },
  });
  assert.equal(delivered.isPickup, false);
  assert.equal(delivered.stepIndex, 3);
});

test('buildHubAnalyticsBuckets computes real today revenue and 7-day buckets without double-counting POS linked orders', () => {
  const nowMs = Date.parse('2026-12-09T12:00:00Z');
  const result = buildHubAnalyticsBuckets({
    orders: [
      { id: 'o-pos', totalAmount: 100000, orderStatus: 'completed', createdAt: '2026-12-09T09:00:00Z' },
      { id: 'o-web', totalAmount: 250000, orderStatus: 'confirmed', createdAt: '2026-12-09T10:00:00Z' },
      { id: 'o-cancel', totalAmount: 900000, orderStatus: 'cancelled', createdAt: '2026-12-09T11:00:00Z' },
      { id: 'o-prev', totalAmount: 150000, orderStatus: 'completed', createdAt: '2026-12-08T10:00:00Z' },
    ],
    posTransactions: [
      { id: 'p-1', orderId: 'o-pos', totalAmount: 100000, status: 'completed', createdAt: '2026-12-09T09:00:00Z' },
    ],
    resellerStockOrders: [
      { id: 'r-1', totalAmount: 50000, status: 'paid_verified', createdAt: '2026-12-09T08:00:00Z' },
    ],
    nowMs,
  });

  // 100000 (POS) + 250000 (Web) + 50000 (Reseller PO) = 400000; o-pos not double-counted, cancelled excluded
  assert.equal(result.salesTodayAmount, 400000);
  assert.equal(result.ordersTodayCount, 3);
  assert.equal(result.dailySalesSeries.length, 7);
  assert.equal(result.dailySalesSeries[6].salesAmount, 400000);
  assert.equal(result.dailySalesSeries[5].salesAmount, 150000);
});

test('buildHubRecentActivities orders chronologically and getAuthorizedHubFullMenus enforces permissions and service flags', () => {
  const acts = buildHubRecentActivities({
    orders: [
      { id: 'o1', orderNumber: 'DG-1', orderChannel: 'website', orderStatus: 'confirmed', totalAmount: 50000, createdAt: '2026-12-09T08:00:00Z' },
    ],
    posTransactions: [
      { id: 'p1', receiptNumber: 'POS-1', buyerName: 'Budi', totalAmount: 75000, status: 'completed', createdAt: '2026-12-09T10:00:00Z' },
    ],
    procurementOrders: [],
    goodsReceipts: [],
  });
  assert.equal(acts.length, 2);
  assert.equal(acts[0].id, 'pos-p1');

  const menus = getAuthorizedHubFullMenus({
    permissions: { pos: false, customers: true, delivery_orders: true },
    serviceFlags: { posEnabled: true, pickupEnabled: false, deliveryEnabled: false, dropshipEnabled: false },
  });
  assert.equal(menus.some((m) => m.viewKey === 'pos'), false);
  assert.equal(menus.some((m) => m.viewKey === 'pickup_point'), false);
  assert.equal(menus.some((m) => m.viewKey === 'delivery_orders'), false);
  assert.equal(menus.some((m) => m.viewKey === 'resellers_served'), true);
  assert.equal(resolveHubMobileNavTabForView('stock_procurement'), 'stok');
  assert.equal(resolveHubMobileNavTabForView('pickup_point'), 'pesanan');
});

test('matchesHubOrderDateFilter filters today, week, month, and all accurately', () => {
  const nowMs = Date.parse('2026-12-10T10:00:00Z');
  assert.equal(matchesHubOrderDateFilter('2026-12-10T03:00:00Z', 'today', nowMs), true);
  assert.equal(matchesHubOrderDateFilter('2026-12-09 23:00:00', 'today', nowMs), false);
  assert.equal(matchesHubOrderDateFilter('2026-12-06T08:00:00Z', 'week', nowMs), true);
  assert.equal(matchesHubOrderDateFilter('2026-12-01T08:00:00Z', 'week', nowMs), false);
  assert.equal(matchesHubOrderDateFilter('2026-12-01T08:00:00Z', 'month', nowMs), true);
  assert.equal(matchesHubOrderDateFilter('2026-11-30T08:00:00Z', 'month', nowMs), false);
  assert.equal(matchesHubOrderDateFilter('2026-11-30T08:00:00Z', 'all', nowMs), true);
});

test('canVerifyOrRejectHubOrderPayment blocks double verification and post-paid rejection', () => {
  assert.equal(canVerifyOrRejectHubOrderPayment('pending_verification', 'verify').allowed, true);
  assert.equal(canVerifyOrRejectHubOrderPayment('unpaid', 'reject').allowed, true);
  const dupVerify = canVerifyOrRejectHubOrderPayment('paid', 'verify');
  assert.equal(dupVerify.allowed, false);
  assert.equal(dupVerify.statusCode, 409);
  const postPaidReject = canVerifyOrRejectHubOrderPayment('paid', 'reject');
  assert.equal(postPaidReject.allowed, false);
  assert.equal(postPaidReject.statusCode, 409);
  assert.equal(canVerifyOrRejectHubOrderPayment('refunded', 'verify').allowed, false);
});

test('computeHubInventoryValuation sums only priced units without guessing unconfigured prices', () => {
  const res = computeHubInventoryValuation([
    { quantityAvailable: 10, hubPrice: 80000, retailPrice: 120000 },
    { quantityAvailable: 5, hubPrice: null, retailPrice: 50000 },
  ]);
  assert.equal(res.totalUnits, 15);
  assert.equal(res.valuationCostTotal, 800000);
  assert.equal(res.valuationRetailTotal, 1450000);
  assert.equal(res.pricedCostSkuCount, 1);
  assert.equal(res.unpricedCostSkuCount, 1);
});

test('resolveAuthorizedPosPromoDiscount enforces official promo rules and min floor', () => {
  const rules = [
    { code: 'HUB10', discountType: 'percent' as const, value: 10, minSubtotal: 100000, maxDiscount: 25000, isActive: true },
    { code: 'OFF20K', discountType: 'fixed' as const, value: 20000, isActive: true },
  ];
  assert.equal(resolveAuthorizedPosPromoDiscount({ promoCode: '', subtotalAmount: 150000, rules }).netTotalAmount, 150000);
  assert.equal(resolveAuthorizedPosPromoDiscount({ promoCode: 'INVALID', subtotalAmount: 150000, rules }).valid, false);
  const okPct = resolveAuthorizedPosPromoDiscount({ promoCode: 'hub10', subtotalAmount: 300000, rules });
  assert.equal(okPct.valid, true);
  assert.equal(okPct.discountAmount, 25000);
  assert.equal(okPct.netTotalAmount, 275000);
  const floored = resolveAuthorizedPosPromoDiscount({
    promoCode: 'OFF20K',
    subtotalAmount: 100000,
    rules,
    minAllowedTotalAfterDiscount: 90000,
  });
  assert.equal(floored.discountAmount, 10000);
  assert.equal(floored.netTotalAmount, 90000);
});
