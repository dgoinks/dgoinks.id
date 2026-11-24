import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInventoryAdjustment,
  canTransitionFulfillmentStatus,
  canTransitionPurchaseOrderStatus,
  canTransitionReturnStatus,
  canTransitionTransferStatus,
  computePoStatusAfterReceipt,
  hasOperationalCapability,
  resolveEffectiveUnitPrice,
  validateSkuCode,
  validateSupplierInput,
  validateWarehouseInput,
} from './operations';
import { calculateOrderTotals, validateCheckoutRequest } from './commerce';

test('SKU normalization and validation enforces clean uppercase format', () => {
  const valid = validateSkuCode(' dgo herbal 250 ');
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized, 'DGO-HERBAL-250');

  const short = validateSkuCode('ab');
  assert.equal(short.valid, false);
});

test('Operational RBAC separates inventory, warehouse, procurement, order managers, and admins', () => {
  assert.equal(hasOperationalCapability('inventory_manager', [], 'inventory.adjust'), true);
  assert.equal(hasOperationalCapability('inventory_manager', [], 'purchase_orders.manage'), false);
  assert.equal(hasOperationalCapability('procurement_officer', [], 'suppliers.manage'), true);
  assert.equal(hasOperationalCapability('procurement_officer', [], 'orders.manage'), false);
  assert.equal(hasOperationalCapability('order_manager', [], 'fulfillments.manage'), true);
  assert.equal(hasOperationalCapability('order_manager', [], 'catalog.manage'), false);
  assert.equal(hasOperationalCapability('customer_member', [], 'operations.dashboard.read'), false);
  assert.equal(
    hasOperationalCapability('customer_member', ['warehouse_manager'], 'transfers.manage'),
    true
  );
});

test('Inventory adjustments enforce positive quantities and block negative stock', () => {
  const base = {
    quantityAvailable: 20,
    quantityReserved: 5,
    quantityIncoming: 0,
    quantityOutgoing: 0,
  };

  const inbound = applyInventoryAdjustment(base, 'purchase_receipt', 15);
  assert.equal(inbound.valid, true);
  assert.equal(inbound.delta, 15);
  assert.equal(inbound.next?.quantityAvailable, 35);

  const outboundOk = applyInventoryAdjustment(base, 'adjustment_decrease', 20);
  assert.equal(outboundOk.valid, true);
  assert.equal(outboundOk.delta, -20);
  assert.equal(outboundOk.next?.quantityAvailable, 0);

  const negativeAttempt = applyInventoryAdjustment(base, 'sales_deduction', 21);
  assert.equal(negativeAttempt.valid, false);
  assert.match(negativeAttempt.error ?? '', /Negative stock is prohibited/i);

  const zeroQty = applyInventoryAdjustment(base, 'adjustment_increase', 0);
  assert.equal(zeroQty.valid, false);
});

test('Multi-step stock transfer workflow transitions strictly', () => {
  assert.equal(canTransitionTransferStatus('requested', 'under_review'), true);
  assert.equal(canTransitionTransferStatus('requested', 'completed'), false);
  assert.equal(canTransitionTransferStatus('approved', 'dispatched'), true);
  assert.equal(canTransitionTransferStatus('dispatched', 'completed'), true);
  assert.equal(canTransitionTransferStatus('completed', 'cancelled'), false);
});

test('Purchase order transitions and partial vs full goods receipt status computation', () => {
  assert.equal(canTransitionPurchaseOrderStatus('draft', 'pending_approval'), true);
  assert.equal(canTransitionPurchaseOrderStatus('approved', 'ordered'), true);
  assert.equal(canTransitionPurchaseOrderStatus('draft', 'received'), false);

  assert.equal(
    computePoStatusAfterReceipt([
      { quantityOrdered: 100, quantityReceivedAfter: 40 },
      { quantityOrdered: 50, quantityReceivedAfter: 50 },
    ]),
    'partially_received'
  );
  assert.equal(
    computePoStatusAfterReceipt([
      { quantityOrdered: 100, quantityReceivedAfter: 100 },
      { quantityOrdered: 50, quantityReceivedAfter: 50 },
    ]),
    'received'
  );
});

test('Fulfillment & return inspection state machines prevent skipping inspection before restock', () => {
  assert.equal(canTransitionFulfillmentStatus('pending', 'picking'), true);
  assert.equal(canTransitionFulfillmentStatus('packing', 'shipped'), true);
  assert.equal(canTransitionFulfillmentStatus('delivered', 'cancelled'), false);

  assert.equal(canTransitionReturnStatus('requested', 'approved_restock'), false);
  assert.equal(canTransitionReturnStatus('requested', 'under_inspection'), true);
  assert.equal(canTransitionReturnStatus('under_inspection', 'approved_restock'), true);
});

test('Tiered pricing resolves strictly configured prices without inventing discounts', () => {
  const tiers = [
    { variantId: null, priceType: 'retail', amount: 85000, currency: 'IDR', minQty: 1, isActive: true },
    { variantId: null, priceType: 'member', amount: 80000, currency: 'IDR', minQty: 1, isActive: true },
    { variantId: null, priceType: 'reseller', amount: 72000, currency: 'IDR', minQty: 1, isActive: true },
    { variantId: 'var-500', priceType: 'reseller', amount: 135000, currency: 'IDR', minQty: 1, isActive: true },
  ];

  // Guest / retail customer only receives retail tier
  const guest = resolveEffectiveUnitPrice({
    fallbackBasePrice: 85000,
    fallbackCurrency: 'IDR',
    tierPrices: tiers,
    buyerRoleCode: 'guest_customer',
    isApprovedPartner: false,
  });
  assert.equal(guest.priceAmount, 85000);
  assert.equal(guest.resolvedTier, 'retail');

  // Unapproved reseller role stays at member tier until partner profile approved
  const unapprovedPartner = resolveEffectiveUnitPrice({
    fallbackBasePrice: 85000,
    fallbackCurrency: 'IDR',
    tierPrices: tiers,
    buyerRoleCode: 'reseller',
    isApprovedPartner: false,
  });
  assert.equal(unapprovedPartner.priceAmount, 80000);
  assert.equal(unapprovedPartner.resolvedTier, 'member');

  // Approved reseller on specific variant receives configured variant tier price
  const approvedVariant = resolveEffectiveUnitPrice({
    fallbackBasePrice: 85000,
    fallbackCurrency: 'IDR',
    tierPrices: tiers,
    variantId: 'var-500',
    buyerRoleCode: 'reseller',
    isApprovedPartner: true,
  });
  assert.equal(approvedVariant.priceAmount, 135000);
  assert.equal(approvedVariant.resolvedTier, 'reseller');
});

test('Guest checkout validation and order total computation with shipping & discount', () => {
  const guestValid = validateCheckoutRequest({
    items: [{ productId: 'prod-1', quantity: 2 }],
    deliveryMode: 'delivery',
    shippingAddressId: null,
    guestShipping: {
      recipientName: 'Siti Rahma',
      phoneWhatsapp: '081234567890',
      streetLine: 'Jl. Melati No. 12',
      city: 'Bandung',
      province: 'Jawa Barat',
      email: 'siti@example.com',
    },
    paymentMethod: 'bank_transfer',
  });
  assert.equal(guestValid.valid, true);

  const totals = calculateOrderTotals([{ unitPriceAmount: 85000, quantity: 2 }], 15000, 10000);
  assert.equal(totals.valid, true);
  assert.equal(totals.subtotalAmount, 170000);
  assert.equal(totals.totalAmount, 175000);
});

test('Supplier and warehouse payload validators reject incomplete inputs', () => {
  const badSup = validateSupplierInput({
    code: 'A',
    name: '',
    contactPerson: '',
    phone: '123',
    email: 'invalid',
    address: '',
    cityProvince: '',
  });
  assert.equal(badSup.valid, false);
  assert.ok(badSup.errors.code && badSup.errors.name && badSup.errors.email);

  const goodWh = validateWarehouseInput({
    code: 'WH-BDG',
    name: 'Bandung Main Hub',
    warehouseType: 'dgoinks_hub',
    address: 'Jl. Soekarno Hatta No. 88',
    cityProvince: 'Bandung, Jawa Barat',
  });
  assert.equal(goodWh.valid, true);
});
