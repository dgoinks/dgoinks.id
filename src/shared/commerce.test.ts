import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOrderTrackingSteps,
  calculateOrderTotals,
  canBuyerCancelOrder,
  canLocationFulfillCart,
  canManageOrderFulfillment,
  formatDeliveryModeLabel,
  formatOrderChannelLabel,
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  formatTerbilangIdr,
  generateOrderNumber,
  getAllowedNextOrderStatuses,
  isActiveOrderStatus,
  isStockCommittedStatus,
  isStockReservedStatus,
  normalizeOrderLookupInput,
  validateCheckoutRequest,
  type FulfillmentLocationOption,
  type OrderRecord,
} from './commerce';

test('calculateOrderTotals computes totals accurately and rejects invalid quantities or prices', () => {
  const ok = calculateOrderTotals([
    { unitPriceAmount: 95000, quantity: 2 },
    { unitPriceAmount: 40000, quantity: 3 },
  ]);
  assert.equal(ok.valid, true);
  assert.equal(ok.subtotalAmount, 310000);
  assert.equal(ok.totalAmount, 310000);
  assert.equal(ok.totalUnits, 5);

  assert.equal(calculateOrderTotals([]).valid, false);
  assert.equal(calculateOrderTotals([{ unitPriceAmount: 95000, quantity: 0 }]).valid, false);
  assert.equal(calculateOrderTotals([{ unitPriceAmount: 95000, quantity: 1.5 }]).valid, false);
  assert.equal(calculateOrderTotals([{ unitPriceAmount: 0, quantity: 1 }]).valid, false);
});

test('canLocationFulfillCart verifies per-location stock sufficiency', () => {
  const hub: FulfillmentLocationOption = {
    partnerProfileId: 'partner-1',
    locationLabel: 'Hub Bandung',
    cityProvince: 'Bandung, Jawa Barat',
    partnerTier: 'dgoinks_hub',
    publicAddress: 'Jl. Riau 10',
    operatingHours: '09:00-17:00',
    stockByProductId: {
      'prod-a': 10,
      'prod-b': 2,
    },
  };

  assert.equal(
    canLocationFulfillCart(hub, [
      { productId: 'prod-a', quantity: 5 },
      { productId: 'prod-b', quantity: 2 },
    ]).eligible,
    true
  );

  const partial = canLocationFulfillCart(hub, [
    { productId: 'prod-a', quantity: 5 },
    { productId: 'prod-b', quantity: 3 },
  ]);
  assert.equal(partial.eligible, false);
  assert.deepEqual(partial.missingProducts, ['prod-b']);
});

test('order state machine and cancellation rules enforce valid transitions and stock states', () => {
  assert.equal(canBuyerCancelOrder('pending'), true);
  assert.equal(canBuyerCancelOrder('awaiting_payment'), true);
  assert.equal(canBuyerCancelOrder('confirmed'), false);
  assert.equal(canBuyerCancelOrder('shipped'), false);

  assert.deepEqual(getAllowedNextOrderStatuses('awaiting_payment', 'admin'), [
    'payment_pending_verification',
    'paid',
    'confirmed',
    'cancelled',
  ]);
  assert.deepEqual(getAllowedNextOrderStatuses('completed', 'admin'), ['return_requested']);
  assert.deepEqual(getAllowedNextOrderStatuses('cancelled', 'partner'), []);

  assert.equal(isStockReservedStatus('confirmed'), true);
  assert.equal(isStockReservedStatus('shipped'), false);
  assert.equal(isStockCommittedStatus('shipped'), true);
  assert.equal(isStockCommittedStatus('completed'), true);
});

test('canManageOrderFulfillment isolates partner hubs to their own assigned orders', () => {
  assert.equal(canManageOrderFulfillment('super_admin', null, null), true);
  assert.equal(canManageOrderFulfillment('admin', null, 'partner-1'), true);
  assert.equal(canManageOrderFulfillment('dgoinks_hub', 'partner-1', 'partner-1'), true);
  assert.equal(canManageOrderFulfillment('dgoinks_hub', 'partner-1', 'partner-2'), false);
  assert.equal(canManageOrderFulfillment('dgoinks_hub', 'partner-1', null), false);
  assert.equal(canManageOrderFulfillment('customer_member', null, null), false);
});

test('validateCheckoutRequest, generateOrderNumber, and label formatters produce human-readable values', () => {
  const missingAddr = validateCheckoutRequest({
    items: [{ productId: 'p1', quantity: 1 }],
    deliveryMode: 'delivery',
    shippingAddressId: '',
    paymentMethod: 'bank_transfer',
  });
  assert.equal(missingAddr.valid, false);

  const pickupOk = validateCheckoutRequest({
    items: [{ productId: 'p1', quantity: 2 }],
    deliveryMode: 'pickup',
    shippingAddressId: null,
    paymentMethod: 'cod',
  });
  assert.equal(pickupOk.valid, true);

  const orderNo = generateOrderNumber(new Date('2026-11-16T00:00:00Z'), 'ab12ef');
  assert.equal(orderNo, 'DGO-20261116-AB12EF');

  assert.equal(formatPaymentMethodLabel('bank_transfer'), 'Manual Bank Transfer');
  assert.equal(formatPaymentMethodLabel('qris_manual'), 'Official QRIS Merchant');
  assert.equal(formatPaymentMethodLabel('cod'), 'Cash on Delivery / Pay at Hub');
  assert.equal(formatPaymentMethodLabel(null), 'Direct Payment');
  assert.equal(formatOrderStatusLabel('awaiting_payment'), 'Pending Payment');
  assert.equal(formatPaymentStatusLabel('pending_verification'), 'Verifying Transfer');
});

test('isActiveOrderStatus and buildOrderTrackingSteps track active, shipped, completed, and cancelled orders', () => {
  assert.equal(isActiveOrderStatus('awaiting_payment'), true);
  assert.equal(isActiveOrderStatus('processing'), true);
  assert.equal(isActiveOrderStatus('shipped'), true);
  assert.equal(isActiveOrderStatus('completed'), false);
  assert.equal(isActiveOrderStatus('cancelled'), false);
  assert.equal(isActiveOrderStatus('returned'), false);

  const baseOrder: OrderRecord = {
    id: 'ord-1',
    orderNumber: 'DGO-20261117-TRACK1',
    buyerUserId: 'user-1',
    guestName: null,
    guestEmail: null,
    guestPhone: null,
    fulfillmentPartnerId: null,
    fulfillmentLocationLabel: 'PT AINK Central Warehouse',
    shippingAddressId: null,
    orderChannel: 'web',
    subtotalAmount: 150000,
    totalAmount: 150000,
    currency: 'IDR',
    orderStatus: 'shipped',
    shippingSnapshot: {
      deliveryMode: 'delivery',
      recipientName: 'Siti',
      phoneWhatsapp: '08123456789',
      streetLine: 'Jl. Merdeka 10',
      district: null,
      city: 'Bandung',
      province: 'Jawa Barat',
      postalCode: null,
    },
    notes: null,
    createdAt: '2026-11-17T08:00:00.000Z',
    updatedAt: '2026-11-17T11:00:00.000Z',
    items: [],
    payment: {
      id: 'pay-1',
      orderId: 'ord-1',
      paymentMethod: 'bank_transfer',
      paymentReference: 'TRF-001',
      amountPaid: 150000,
      currency: 'IDR',
      paymentStatus: 'paid',
      paidAt: '2026-11-17T08:30:00.000Z',
      createdAt: '2026-11-17T08:00:00.000Z',
    },
    statusHistory: [
      {
        id: 'h-1',
        orderId: 'ord-1',
        fromStatus: null,
        toStatus: 'awaiting_payment',
        changedByUserId: 'user-1',
        reason: 'Order submitted',
        createdAt: '2026-11-17T08:00:00.000Z',
      },
      {
        id: 'h-2',
        orderId: 'ord-1',
        fromStatus: 'awaiting_payment',
        toStatus: 'paid',
        changedByUserId: 'admin-1',
        reason: 'Verified',
        createdAt: '2026-11-17T08:30:00.000Z',
      },
      {
        id: 'h-3',
        orderId: 'ord-1',
        fromStatus: 'paid',
        toStatus: 'processing',
        changedByUserId: 'admin-1',
        reason: 'Packed',
        createdAt: '2026-11-17T09:15:00.000Z',
      },
      {
        id: 'h-4',
        orderId: 'ord-1',
        fromStatus: 'processing',
        toStatus: 'shipped',
        changedByUserId: 'admin-1',
        reason: 'Handed to courier',
        createdAt: '2026-11-17T11:00:00.000Z',
      },
    ],
    fulfillments: [
      {
        id: 'ful-1',
        fulfillmentNumber: 'FUL-20261117-01',
        orderId: 'ord-1',
        warehouseId: 'wh-1',
        warehouseName: 'Central Hub Jakarta',
        status: 'dispatched',
        courierName: 'JNE Express',
        trackingNumber: 'JNE-889900',
        pickedByUserId: null,
        packedByUserId: null,
        dispatchedAt: '2026-11-17T11:00:00.000Z',
        deliveredAt: null,
        notes: null,
        createdAt: '2026-11-17T09:10:00.000Z',
        updatedAt: '2026-11-17T11:00:00.000Z',
      },
    ],
  };

  const shippedSteps = buildOrderTrackingSteps(baseOrder);
  assert.equal(shippedSteps.length, 5);
  assert.deepEqual(
    shippedSteps.map((s) => s.state),
    ['completed', 'completed', 'completed', 'current', 'upcoming']
  );
  assert.equal(shippedSteps[2].detail, 'Central Hub Jakarta');
  assert.equal(shippedSteps[3].detail, 'JNE Express · JNE-889900');

  const completedSteps = buildOrderTrackingSteps({
    ...baseOrder,
    orderStatus: 'completed',
    fulfillments: [
      {
        ...baseOrder.fulfillments![0],
        deliveredAt: '2026-11-17T16:00:00.000Z',
      },
    ],
  });
  assert.ok(completedSteps.every((s) => s.state === 'completed'));
  assert.equal(completedSteps[4].timestamp, '2026-11-17T16:00:00.000Z');

  const cancelledSteps = buildOrderTrackingSteps({
    ...baseOrder,
    orderStatus: 'cancelled',
    payment: { ...baseOrder.payment!, paymentStatus: 'unpaid', paidAt: null },
  });
  assert.equal(cancelledSteps[0].state, 'completed');
  assert.equal(cancelledSteps[4].state, 'cancelled');
  assert.equal(cancelledSteps[4].label, 'Cancelled');
});

test('formatTerbilangIdr, normalizeOrderLookupInput, and Indonesian invoice labels format accurately', () => {
  assert.equal(formatTerbilangIdr(0), 'Nol Rupiah');
  assert.equal(formatTerbilangIdr(170000), 'Seratus Tujuh Puluh Ribu Rupiah');
  assert.equal(formatTerbilangIdr(12500), 'Dua Belas Ribu Lima Ratus Rupiah');
  assert.equal(formatTerbilangIdr(1500000), 'Satu Juta Lima Ratus Ribu Rupiah');

  assert.equal(formatOrderChannelLabel('member_direct', 'id'), 'Member Terdaftar');
  assert.equal(formatOrderChannelLabel('guest_direct', 'id'), 'Pembeli Langsung (Tamu)');
  assert.equal(formatDeliveryModeLabel('pickup', 'id'), 'Ambil Sendiri di DGOINKS Hub');

  const phoneNorm = normalizeOrderLookupInput(' #dgo-20261124-abc123 ', '+62 812-3456-7890');
  assert.equal(phoneNorm.orderNumber, 'DGO-20261124-ABC123');
  assert.equal(phoneNorm.normalizedDigits, '081234567890');

  const emailNorm = normalizeOrderLookupInput('dgo-20261124-abc123', ' Buyer@Example.COM ');
  assert.equal(emailNorm.normalizedEmail, 'buyer@example.com');
});

