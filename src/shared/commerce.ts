import type { PartnershipTierCode, RoleCode } from './ecosystem';

export type OrderStatus =
  | 'draft'
  | 'pending'
  | 'awaiting_payment'
  | 'pending_payment'
  | 'payment_pending_verification'
  | 'paid'
  | 'confirmed'
  | 'processing'
  | 'ready_for_fulfillment'
  | 'shipped'
  | 'completed'
  | 'cancelled'
  | 'return_requested'
  | 'returned';

export type PaymentStatus =
  | 'unpaid'
  | 'pending_verification'
  | 'paid'
  | 'failed'
  | 'refunded';

export type PaymentMethod = 'bank_transfer' | 'qris_manual' | 'cod';

export type DeliveryMode = 'delivery' | 'pickup';

export interface CartItem {
  productId: string;
  variantId?: string | null;
  variantName?: string | null;
  sku?: string | null;
  slug: string;
  name: string;
  unitLabel: string | null;
  priceAmount: number;
  currency: string;
  imageUrl: string | null;
  quantity: number;
  maxAvailable: number;
}

export interface FulfillmentLocationOption {
  partnerProfileId: string | null;
  warehouseId?: string | null;
  locationLabel: string;
  cityProvince: string;
  partnerTier: PartnershipTierCode | null;
  publicAddress: string | null;
  operatingHours: string | null;
  operationalPhone?: string | null;
  pickupEnabled?: boolean;
  deliveryEnabled?: boolean;
  deliveryCoverageAreas?: string[];
  deliveryTariffMode?: 'unconfigured' | 'free' | 'flat';
  deliveryFlatFeeAmount?: number | null;
  paymentProfileSummary?: {
    verificationStatus: 'UNCONFIGURED' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED';
    bankTransferEnabled: boolean;
    qrisEnabled: boolean;
    cashEnabled: boolean;
    codEnabled?: boolean;
    bankName: string | null;
    accountNumberMasked: string | null;
    accountHolder: string | null;
    qrisMerchantId: string | null;
    qrisImageUrl: string | null;
    canAcceptTransferOrQris: boolean;
  } | null;
  stockByProductId: Record<string, number>;
  stockByVariantKey?: Record<string, number>;
}

export interface ShippingSnapshot {
  deliveryMode: DeliveryMode;
  recipientName: string;
  phoneWhatsapp: string;
  streetLine: string;
  district: string | null;
  city: string;
  province: string;
  postalCode: string | null;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  productId: string;
  variantId?: string | null;
  skuSnapshot?: string | null;
  variantNameSnapshot?: string | null;
  productNameSnapshot: string;
  unitPriceAmount: number;
  quantity: number;
  lineTotalAmount: number;
  fulfillmentSourceType?: string | null;
  fulfillmentWarehouseId?: string | null;
  fulfillmentPartnerId?: string | null;
  fulfillmentSourceLabel?: string | null;
  companyBasePriceSnapshot?: number | null;
  resellerPriceSnapshot?: number | null;
  actualSellingPriceSnapshot?: number | null;
  hubPurchaseCostSnapshot?: number | null;
  hubGrossMarginSnapshot?: number | null;
  estimatedGrossProfit?: number | null;
  shippingCostShare?: number | null;
  fulfillmentStatus?: string | null;
  courierName?: string | null;
  trackingNumber?: string | null;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  paymentMethod: PaymentMethod;
  paymentReference: string | null;
  amountPaid: number;
  currency: string;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  recipientType?: 'dgoinks_hub' | string;
  recipientPartnerId?: string | null;
  recipientLabelSnapshot?: string | null;
  recipientBankName?: string | null;
  recipientAccountNumber?: string | null;
  recipientAccountHolder?: string | null;
  recipientQrisMerchantId?: string | null;
  recipientQrisImageUrl?: string | null;
  proofImageUrl?: string | null;
  proofNotes?: string | null;
  verifiedByUserId?: string | null;
  verifiedAt?: string | null;
  rejectedByUserId?: string | null;
  rejectedReason?: string | null;
  externalTransactionId?: string | null;
  expiresAt?: string | null;
  createdAt: string;
}

export interface OrderStatusHistoryRecord {
  id: string;
  orderId: string;
  fromStatus: string | null;
  toStatus: string;
  changedByUserId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface FulfillmentRecord {
  id: string;
  fulfillmentNumber: string;
  orderId: string;
  warehouseId: string;
  warehouseName?: string | null;
  status: string;
  courierName: string | null;
  trackingNumber: string | null;
  pickedByUserId: string | null;
  packedByUserId: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderRecord {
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
  fulfillmentLocationLabel: string;
  fulfillmentStatus?: string;
  fulfillmentMethod?: 'PICKUP' | 'DELIVERY' | string | null;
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
  shippingSnapshot: ShippingSnapshot | null;
  orderChannel: string;
  orderStatus: OrderStatus;
  subtotalAmount: number;
  shippingCostAmount?: number;
  discountAmount?: number;
  totalAmount: number;
  currency: string;
  priceTierSnapshot?: string | null;
  notes: string | null;
  resellerPartnerId?: string | null;
  fulfillmentMode?: string | null;
  estimatedGrossProfit?: number | null;
  customerType?: 'guest' | 'member';
  affiliateCode?: string | null;
  affiliateClickId?: string | null;
  affiliateAttributionSource?: string | null;
  affiliateAttributedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItemRecord[];
  payment: PaymentRecord | null;
  statusHistory?: OrderStatusHistoryRecord[];
  fulfillments?: FulfillmentRecord[];
  pickupRecord?: {
    id: string;
    pickupCode: string;
    qrPayload: string;
    status: string;
    readyAt: string | null;
    pickedUpAt: string | null;
    recipientVerificationNote?: string | null;
  } | null;
}

export const PAYMENT_METHOD_OPTIONS: {
  code: PaymentMethod;
  title: string;
  summary: string;
  instructions: string;
}[] = [
  {
    code: 'bank_transfer',
    title: 'Transfer Bank DGOINKS Hub',
    summary: 'Transfer directly to the serving DGOINKS Hub verified bank account and attach transfer proof.',
    instructions:
      'Include your Order Number in the transfer remark, then submit your transfer reference/proof for Hub payment verification.',
  },
  {
    code: 'qris_manual',
    title: 'QRIS Resmi DGOINKS Hub',
    summary: 'Pay via the serving DGOINKS Hub verified QRIS merchant code and submit payment reference.',
    instructions:
      'Scan the verified QRIS issued for your chosen DGOINKS Hub and submit your transfer reference or proof.',
  },
  {
    code: 'cod',
    title: 'Cash on Delivery / Pay at Hub',
    summary: 'Pay cash directly to the serving DGOINKS Hub upon local delivery handover or Hub pickup.',
    instructions:
      'Have exact payment ready when your DGOINKS Hub courier arrives or during Hub pickup verification.',
  },
];

export function calculateOrderTotals(
  lines: { unitPriceAmount: number; quantity: number }[],
  shippingCostAmount = 0,
  discountAmount = 0
): {
  valid: boolean;
  subtotalAmount: number;
  shippingCostAmount: number;
  discountAmount: number;
  totalAmount: number;
  totalUnits: number;
  error?: string;
} {
  if (!Array.isArray(lines) || lines.length === 0) {
    return {
      valid: false,
      subtotalAmount: 0,
      shippingCostAmount: 0,
      discountAmount: 0,
      totalAmount: 0,
      totalUnits: 0,
      error: 'Order must contain at least one item.',
    };
  }

  let subtotalAmount = 0;
  let totalUnits = 0;

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      return {
        valid: false,
        subtotalAmount: 0,
        shippingCostAmount: 0,
        discountAmount: 0,
        totalAmount: 0,
        totalUnits: 0,
        error: 'Each item quantity must be a positive whole number.',
      };
    }
    if (!Number.isFinite(line.unitPriceAmount) || line.unitPriceAmount <= 0) {
      return {
        valid: false,
        subtotalAmount: 0,
        shippingCostAmount: 0,
        discountAmount: 0,
        totalAmount: 0,
        totalUnits: 0,
        error: 'All ordered products must have a valid positive price.',
      };
    }
    const lineTotal = Math.round(line.unitPriceAmount) * line.quantity;
    subtotalAmount += lineTotal;
    totalUnits += line.quantity;
  }

  const cleanShipping = Math.max(0, Math.round(shippingCostAmount || 0));
  const cleanDiscount = Math.max(0, Math.min(subtotalAmount, Math.round(discountAmount || 0)));
  const totalAmount = Math.max(0, subtotalAmount + cleanShipping - cleanDiscount);

  return {
    valid: true,
    subtotalAmount,
    shippingCostAmount: cleanShipping,
    discountAmount: cleanDiscount,
    totalAmount,
    totalUnits,
  };
}

export function canLocationFulfillCart(
  location: FulfillmentLocationOption,
  items: { productId: string; variantId?: string | null; quantity: number }[]
): { eligible: boolean; missingProducts: string[] } {
  const missingProducts: string[] = [];
  for (const item of items) {
    const avail =
      item.variantId && location.stockByVariantKey
        ? (location.stockByVariantKey[`${item.productId}::${item.variantId}`] ??
          location.stockByProductId[item.productId] ??
          0)
        : (location.stockByProductId[item.productId] ?? 0);
    if (avail < item.quantity) {
      missingProducts.push(item.productId);
    }
  }
  return {
    eligible: missingProducts.length === 0 && items.length > 0,
    missingProducts,
  };
}

export function canBuyerCancelOrder(status: OrderStatus): boolean {
  return (
    status === 'draft' ||
    status === 'pending' ||
    status === 'awaiting_payment' ||
    status === 'pending_payment' ||
    status === 'payment_pending_verification'
  );
}

const ADMIN_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: ['pending_payment', 'cancelled'],
  pending: ['awaiting_payment', 'pending_payment', 'payment_pending_verification', 'paid', 'confirmed', 'cancelled'],
  awaiting_payment: ['payment_pending_verification', 'paid', 'confirmed', 'cancelled'],
  pending_payment: ['payment_pending_verification', 'paid', 'processing', 'cancelled'],
  payment_pending_verification: ['paid', 'pending_payment', 'processing', 'cancelled'],
  paid: ['processing', 'ready_for_fulfillment', 'cancelled'],
  confirmed: ['processing', 'ready_for_fulfillment', 'cancelled'],
  processing: ['ready_for_fulfillment', 'shipped', 'completed', 'cancelled'],
  ready_for_fulfillment: ['shipped', 'completed', 'cancelled'],
  shipped: ['completed', 'return_requested'],
  completed: ['return_requested'],
  cancelled: [],
  return_requested: ['returned', 'completed'],
  returned: [],
};

const PARTNER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: [],
  pending: ['confirmed', 'processing', 'cancelled'],
  awaiting_payment: ['confirmed', 'cancelled'],
  pending_payment: ['payment_pending_verification', 'cancelled'],
  payment_pending_verification: ['processing'],
  paid: ['processing', 'ready_for_fulfillment'],
  confirmed: ['processing', 'ready_for_fulfillment', 'cancelled'],
  processing: ['ready_for_fulfillment', 'shipped', 'completed'],
  ready_for_fulfillment: ['shipped', 'completed'],
  shipped: ['completed'],
  completed: ['return_requested'],
  cancelled: [],
  return_requested: ['returned'],
  returned: [],
};

export function getAllowedNextOrderStatuses(
  current: OrderStatus,
  actorType: 'admin' | 'partner'
): OrderStatus[] {
  const map = actorType === 'admin' ? ADMIN_TRANSITIONS : PARTNER_TRANSITIONS;
  return map[current] ?? [];
}

export function isStockReservedStatus(status: OrderStatus | string): boolean {
  return (
    status === 'draft' ||
    status === 'pending' ||
    status === 'awaiting_payment' ||
    status === 'pending_payment' ||
    status === 'payment_pending_verification' ||
    status === 'paid' ||
    status === 'confirmed' ||
    status === 'processing' ||
    status === 'ready_for_fulfillment' ||
    status === 'packed'
  );
}

export function isStockCommittedStatus(status: OrderStatus): boolean {
  return status === 'shipped' || status === 'completed';
}

export function canManageOrderFulfillment(
  roleCode: RoleCode,
  userPartnerId: string | null | undefined,
  orderFulfillmentPartnerId: string | null | undefined
): boolean {
  if (
    roleCode === 'admin' ||
    roleCode === 'super_admin' ||
    roleCode === 'order_manager' ||
    roleCode === 'warehouse_manager'
  ) {
    return true;
  }
  if (!userPartnerId) {
    return false;
  }
  return Boolean(orderFulfillmentPartnerId) && userPartnerId === orderFulfillmentPartnerId;
}

export function validateCheckoutRequest(input: {
  items: { productId: string; quantity: number }[];
  deliveryMode: string;
  shippingAddressId?: string | null;
  guestShipping?: {
    recipientName: string;
    phoneWhatsapp: string;
    streetLine: string;
    city: string;
    province: string;
    email?: string;
  } | null;
  paymentMethod: string;
  notes?: string;
}): { valid: boolean; message?: string } {
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { valid: false, message: 'Your shopping bag is empty.' };
  }
  for (const item of input.items) {
    if (!item.productId || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      return { valid: false, message: 'Invalid item quantity in your shopping bag.' };
    }
  }
  if (input.deliveryMode !== 'delivery' && input.deliveryMode !== 'pickup') {
    return { valid: false, message: 'Please choose Home Delivery or Hub Pickup.' };
  }
  if (input.deliveryMode === 'delivery' && !input.shippingAddressId?.trim()) {
    const g = input.guestShipping;
    if (
      !g ||
      g.recipientName.trim().length < 2 ||
      g.phoneWhatsapp.replace(/[^0-9]/g, '').length < 8 ||
      g.streetLine.trim().length < 5 ||
      g.city.trim().length < 2 ||
      g.province.trim().length < 2
    ) {
      return {
        valid: false,
        message: 'Please provide complete delivery recipient, phone, and address details.',
      };
    }
  }
  if (
    input.paymentMethod !== 'bank_transfer' &&
    input.paymentMethod !== 'qris_manual' &&
    input.paymentMethod !== 'cod'
  ) {
    return { valid: false, message: 'Please select a valid payment method.' };
  }
  if (input.notes && input.notes.length > 500) {
    return { valid: false, message: 'Order notes must be 500 characters or fewer.' };
  }
  return { valid: true };
}

export function generateOrderNumber(now = new Date(), randomHex?: string): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const suffix = (
    randomHex ?? Math.random().toString(16).slice(2, 8)
  )
    .toUpperCase()
    .slice(0, 6)
    .padEnd(6, '0');
  return `DGO-${yyyy}${mm}${dd}-${suffix}`;
}

export function formatOrderStatusLabel(status: string, lang: 'id' | 'en' = 'en'): string {
  if (lang === 'id') {
    switch (status) {
      case 'draft':
        return 'Draf';
      case 'awaiting_payment':
      case 'pending_payment':
        return 'Menunggu Pembayaran';
      case 'payment_pending_verification':
        return 'Verifikasi Pembayaran';
      case 'paid':
        return 'Sudah Dibayar';
      case 'confirmed':
        return 'Dikonfirmasi';
      case 'processing':
        return 'Sedang Diproses';
      case 'ready_for_fulfillment':
        return 'Siap Dikirim';
      case 'packed':
        return 'Dikemas';
      case 'shipped':
        return 'Dikirim';
      case 'completed':
        return 'Selesai';
      case 'cancelled':
        return 'Dibatalkan';
      case 'return_requested':
        return 'Ajukan Retur';
      case 'returned':
        return 'Diretur';
      case 'pending':
      default:
        return 'Menunggu';
    }
  }
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'awaiting_payment':
    case 'pending_payment':
      return 'Pending Payment';
    case 'payment_pending_verification':
      return 'Verifying Payment';
    case 'paid':
      return 'Paid';
    case 'confirmed':
      return 'Confirmed';
    case 'processing':
      return 'Processing';
    case 'ready_for_fulfillment':
      return 'Ready for Fulfillment';
    case 'packed':
      return 'Packed';
    case 'shipped':
      return 'Shipped';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'return_requested':
      return 'Return Requested';
    case 'returned':
      return 'Returned';
    case 'pending':
    default:
      return 'Pending';
  }
}

export function formatPaymentStatusLabel(status: string, lang: 'id' | 'en' = 'en'): string {
  if (lang === 'id') {
    switch (status) {
      case 'pending_verification':
        return 'Verifikasi Transfer';
      case 'paid':
        return 'Lunas';
      case 'failed':
        return 'Pembayaran Ditolak';
      case 'refunded':
        return 'Dana Dikembalikan';
      case 'unpaid':
      default:
        return 'Belum Dibayar';
    }
  }
  switch (status) {
    case 'pending_verification':
      return 'Verifying Transfer';
    case 'paid':
      return 'Paid';
    case 'failed':
      return 'Payment Rejected';
    case 'refunded':
      return 'Refunded';
    case 'unpaid':
    default:
      return 'Unpaid';
  }
}

export function formatPaymentMethodLabel(
  method: string | null | undefined,
  lang: 'id' | 'en' = 'en'
): string {
  if (lang === 'id') {
    switch (method) {
      case 'bank_transfer':
        return 'Transfer Bank Manual';
      case 'qris_manual':
        return 'QRIS Resmi Merchant';
      case 'cod':
        return 'Bayar di Tempat / di Hub (COD)';
      default:
        return 'Pembayaran Langsung';
    }
  }
  switch (method) {
    case 'bank_transfer':
      return 'Manual Bank Transfer';
    case 'qris_manual':
      return 'Official QRIS Merchant';
    case 'cod':
      return 'Cash on Delivery / Pay at Hub';
    default:
      return 'Direct Payment';
  }
}

export function getLocalizedPaymentMethodOptions(lang: 'id' | 'en' = 'id'): Array<{
  code: PaymentMethod;
  label: string;
  description: string;
}> {
  if (lang === 'en') {
    return [
      {
        code: 'bank_transfer',
        label: 'DGOINKS Hub Bank Transfer',
        description: 'Transfer directly to the serving DGOINKS Hub verified bank account and confirm reference.',
      },
      {
        code: 'qris_manual',
        label: 'DGOINKS Hub QRIS Merchant',
        description: 'Scan the serving DGOINKS Hub verified QRIS and submit proof for Hub verification.',
      },
      {
        code: 'cod',
        label: 'Cash on Delivery / Pay at Hub',
        description: 'Settle payment directly upon local delivery or pickup at the serving DGOINKS Hub.',
      },
    ];
  }
  return [
    {
      code: 'bank_transfer',
      label: 'Transfer Bank DGOINKS Hub',
      description: 'Transfer langsung ke rekening terverifikasi DGOINKS Hub pelayan lalu kirim referensi pembayaran.',
    },
    {
      code: 'qris_manual',
      label: 'QRIS Resmi DGOINKS Hub',
      description: 'Pindai QRIS resmi DGOINKS Hub pelayan dan kirim bukti transaksi untuk verifikasi Hub.',
    },
    {
      code: 'cod',
      label: 'Bayar di Tempat / di Hub (COD)',
      description: 'Bayar langsung saat kurir tiba atau saat mengambil pesanan di DGOINKS Hub resmi.',
    },
  ];
}

export function orderStatusTone(
  status: string
): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  switch (status) {
    case 'completed':
    case 'confirmed':
    case 'paid':
      return 'success';
    case 'processing':
    case 'ready_for_fulfillment':
    case 'packed':
    case 'shipped':
    case 'payment_pending_verification':
      return 'info';
    case 'cancelled':
    case 'returned':
      return 'error';
    case 'return_requested':
    case 'awaiting_payment':
    case 'pending_payment':
    case 'pending':
      return 'warning';
    case 'draft':
    default:
      return 'neutral';
  }
}

export function paymentStatusTone(
  status: string
): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  switch (status) {
    case 'paid':
      return 'success';
    case 'pending_verification':
      return 'info';
    case 'failed':
      return 'error';
    case 'refunded':
      return 'neutral';
    case 'unpaid':
    default:
      return 'warning';
  }
}

export interface WishlistItemRecord {
  id: string;
  productId: string;
  variantId: string | null;
  variantName: string | null;
  variantSku: string | null;
  sku: string | null;
  slug: string;
  name: string;
  shortDescription: string | null;
  categoryName: string | null;
  unitLabel: string | null;
  imageUrl: string | null;
  status: string;
  priceAmount: number | null;
  currency: string;
  resolvedTier: string;
  availableStock: number;
  createdAt: string;
}

export interface OrderTrackingStep {
  key: 'placed' | 'payment' | 'processing' | 'shipped' | 'completed';
  label: string;
  state: 'completed' | 'current' | 'upcoming' | 'cancelled';
  timestamp: string | null;
  detail: string | null;
}

export function isActiveOrderStatus(status: string): boolean {
  return ![
    'completed',
    'cancelled',
    'returned',
  ].includes(status);
}

export function buildOrderTrackingSteps(
  order: OrderRecord,
  lang: 'id' | 'en' = 'en'
): OrderTrackingStep[] {
  const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  const fulfillments = Array.isArray(order.fulfillments) ? order.fulfillments : [];
  const latestFulfillment = fulfillments[0] ?? null;

  const findHistoryTimestamp = (statuses: string[]): string | null => {
    const match = history.find((entry) => statuses.includes(entry.toStatus));
    return match ? match.createdAt : null;
  };

  const status = order.orderStatus;
  if (status === 'cancelled' || status === 'returned') {
    const cancelTime =
      findHistoryTimestamp(['cancelled', 'returned']) ?? order.updatedAt ?? order.createdAt;
    return [
      {
        key: 'placed',
        label: lang === 'id' ? 'Pesanan Dibuat' : 'Order Placed',
        state: 'completed',
        timestamp: order.createdAt,
        detail: order.orderNumber,
      },
      {
        key: 'payment',
        label: lang === 'id' ? 'Verifikasi Pembayaran' : 'Payment Verification',
        state: order.payment?.paymentStatus === 'paid' ? 'completed' : 'cancelled',
        timestamp: order.payment?.paidAt ?? null,
        detail: formatPaymentStatusLabel(order.payment?.paymentStatus ?? 'unpaid', lang),
      },
      {
        key: 'processing',
        label: lang === 'id' ? 'Diproses Gudang' : 'Warehouse Processing',
        state: 'cancelled',
        timestamp: null,
        detail: null,
      },
      {
        key: 'shipped',
        label: lang === 'id' ? 'Dikirim / Siap Diambil' : 'Dispatched / Ready',
        state: 'cancelled',
        timestamp: null,
        detail: null,
      },
      {
        key: 'completed',
        label:
          status === 'returned'
            ? lang === 'id'
              ? 'Diretur'
              : 'Returned'
            : lang === 'id'
              ? 'Dibatalkan'
              : 'Cancelled',
        state: 'cancelled',
        timestamp: cancelTime,
        detail: formatOrderStatusLabel(status, lang),
      },
    ];
  }

  let currentIndex = 0;
  if (status === 'completed') currentIndex = 4;
  else if (status === 'shipped' || status === 'return_requested') currentIndex = 3;
  else if (status === 'processing' || status === 'ready_for_fulfillment') currentIndex = 2;
  else if (status === 'paid' || status === 'confirmed' || order.payment?.paymentStatus === 'paid') {
    currentIndex = 1;
  }

  const resolveState = (stepIdx: number): 'completed' | 'current' | 'upcoming' => {
    if (status === 'completed') return 'completed';
    if (stepIdx < currentIndex) return 'completed';
    if (stepIdx === currentIndex) return 'current';
    return 'upcoming';
  };

  const paymentPaidTime =
    order.payment?.paidAt ??
    findHistoryTimestamp(['paid', 'confirmed']) ??
    null;

  const processingTime =
    findHistoryTimestamp(['processing', 'ready_for_fulfillment']) ??
    (latestFulfillment ? latestFulfillment.createdAt : null);

  const shippedTime =
    latestFulfillment?.dispatchedAt ??
    findHistoryTimestamp(['shipped']) ??
    null;

  const completedTime =
    latestFulfillment?.deliveredAt ??
    findHistoryTimestamp(['completed']) ??
    null;

  return [
    {
      key: 'placed',
      label: lang === 'id' ? 'Pesanan Dibuat' : 'Order Placed',
      state: resolveState(0),
      timestamp: order.createdAt,
      detail: order.fulfillmentLocationLabel,
    },
    {
      key: 'payment',
      label: lang === 'id' ? 'Pembayaran Dikonfirmasi' : 'Payment Confirmed',
      state: resolveState(1),
      timestamp: paymentPaidTime,
      detail: formatPaymentStatusLabel(order.payment?.paymentStatus ?? 'unpaid', lang),
    },
    {
      key: 'processing',
      label: lang === 'id' ? 'Diproses Gudang' : 'Warehouse Processing',
      state: resolveState(2),
      timestamp: processingTime,
      detail: latestFulfillment?.warehouseName ?? null,
    },
    {
      key: 'shipped',
      label:
        order.shippingSnapshot?.deliveryMode === 'pickup'
          ? lang === 'id'
            ? 'Siap Diambil'
            : 'Ready for Pickup'
          : lang === 'id'
            ? 'Sedang Dikirim'
            : 'Dispatched',
      state: resolveState(3),
      timestamp: shippedTime,
      detail: latestFulfillment?.trackingNumber
        ? `${latestFulfillment.courierName ? `${latestFulfillment.courierName} · ` : ''}${latestFulfillment.trackingNumber}`
        : latestFulfillment?.courierName ?? null,
    },
    {
      key: 'completed',
      label: lang === 'id' ? 'Selesai / Diterima' : 'Delivered / Completed',
      state: resolveState(4),
      timestamp: completedTime,
      detail:
        status === 'return_requested'
          ? lang === 'id'
            ? 'Ajukan Retur'
            : 'Return Requested'
          : null,
    },
  ];
}

export function formatOrderChannelLabel(
  channel: string | null | undefined,
  lang: 'id' | 'en' = 'id'
): string {
  if (lang === 'id') {
    switch (channel) {
      case 'member_direct':
        return 'Member Terdaftar';
      case 'partner_reseller':
        return 'Mitra / Reseller';
      case 'hub_pickup':
        return 'Ambil di DGOINKS Hub';
      case 'guest_direct':
      default:
        return 'Pembeli Langsung (Tamu)';
    }
  }
  switch (channel) {
    case 'member_direct':
      return 'Registered Member';
    case 'partner_reseller':
      return 'Partner / Reseller';
    case 'hub_pickup':
      return 'Hub Pickup';
    case 'guest_direct':
    default:
      return 'Direct Guest Buyer';
  }
}

export function formatDeliveryModeLabel(
  mode: string | null | undefined,
  lang: 'id' | 'en' = 'id'
): string {
  if (mode === 'pickup') {
    return lang === 'id' ? 'Ambil Sendiri di DGOINKS Hub' : 'Self-Pickup at DGOINKS Hub';
  }
  return lang === 'id' ? 'Pengiriman ke Alamat' : 'Home / Address Delivery';
}

const TERBILANG_WORDS = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function terbilangChunk(n: number): string {
  const num = Math.floor(n);
  if (num <= 0) return '';
  if (num < 12) return TERBILANG_WORDS[num];
  if (num < 20) return `${terbilangChunk(num - 10)} Belas`;
  if (num < 100) {
    const tens = Math.floor(num / 10);
    const rem = num % 10;
    return `${terbilangChunk(tens)} Puluh${rem > 0 ? ` ${terbilangChunk(rem)}` : ''}`;
  }
  if (num < 200) {
    const rem = num - 100;
    return `Seratus${rem > 0 ? ` ${terbilangChunk(rem)}` : ''}`;
  }
  if (num < 1000) {
    const hundreds = Math.floor(num / 100);
    const rem = num % 100;
    return `${terbilangChunk(hundreds)} Ratus${rem > 0 ? ` ${terbilangChunk(rem)}` : ''}`;
  }
  if (num < 2000) {
    const rem = num - 1000;
    return `Seribu${rem > 0 ? ` ${terbilangChunk(rem)}` : ''}`;
  }
  if (num < 1_000_000) {
    const thousands = Math.floor(num / 1000);
    const rem = num % 1000;
    return `${terbilangChunk(thousands)} Ribu${rem > 0 ? ` ${terbilangChunk(rem)}` : ''}`;
  }
  if (num < 1_000_000_000) {
    const millions = Math.floor(num / 1_000_000);
    const rem = num % 1_000_000;
    return `${terbilangChunk(millions)} Juta${rem > 0 ? ` ${terbilangChunk(rem)}` : ''}`;
  }
  if (num < 1_000_000_000_000) {
    const billions = Math.floor(num / 1_000_000_000);
    const rem = num % 1_000_000_000;
    return `${terbilangChunk(billions)} Miliar${rem > 0 ? ` ${terbilangChunk(rem)}` : ''}`;
  }
  const trillions = Math.floor(num / 1_000_000_000_000);
  const rem = num % 1_000_000_000_000;
  return `${terbilangChunk(trillions)} Triliun${rem > 0 ? ` ${terbilangChunk(rem)}` : ''}`;
}

export function formatTerbilangIdr(amount: number): string {
  const clean = Math.max(0, Math.round(Number(amount) || 0));
  if (clean === 0) return 'Nol Rupiah';
  return `${terbilangChunk(clean).replace(/\s+/g, ' ').trim()} Rupiah`;
}

export function normalizeOrderLookupInput(
  rawOrderNumber: string,
  rawContact: string
): {
  orderNumber: string;
  contact: string;
  normalizedEmail: string;
  normalizedDigits: string;
} {
  const orderNumber = String(rawOrderNumber ?? '')
    .trim()
    .replace(/^#/, '')
    .toUpperCase();
  const contact = String(rawContact ?? '').trim();
  const normalizedEmail = contact.toLowerCase();
  let normalizedDigits = contact.replace(/[^0-9]/g, '');
  if (normalizedDigits.startsWith('62')) {
    normalizedDigits = `0${normalizedDigits.slice(2)}`;
  } else if (normalizedDigits.startsWith('8')) {
    normalizedDigits = `0${normalizedDigits}`;
  }
  return {
    orderNumber,
    contact,
    normalizedEmail,
    normalizedDigits,
  };
}



