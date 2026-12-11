import type { HubMenuKey, HubMenuPermissions } from './dgoinksHub';

export type HubOrderUnifiedFilter =
  | 'all'
  | 'awaiting_payment'
  | 'awaiting_verification'
  | 'paid'
  | 'processing'
  | 'ready_for_pickup'
  | 'in_delivery'
  | 'completed'
  | 'cancelled_returned';

export interface HubOrderFilterTarget {
  orderStatus: string;
  fulfillmentStatus?: string | null;
  orderChannel?: string | null;
  fulfillmentMode?: string | null;
  refundStatus?: string | null;
  payment?: {
    paymentStatus?: string | null;
    paymentMethod?: string | null;
  } | null;
  pickupRecord?: {
    status?: string | null;
  } | null;
}

export function classifyHubOrderUnifiedStatus(order: HubOrderUnifiedFilter | HubOrderFilterTarget): Exclude<HubOrderUnifiedFilter, 'all'> {
  if (typeof order === 'string') {
    return order === 'all' ? 'processing' : order;
  }
  const os = String(order.orderStatus ?? '').toLowerCase();
  const fs = String(order.fulfillmentStatus ?? '').toLowerCase();
  const ps = String(order.payment?.paymentStatus ?? '').toLowerCase();
  const rs = String(order.refundStatus ?? '').toLowerCase();
  const pickupStatus = String(order.pickupRecord?.status ?? '').toUpperCase();

  if (
    os === 'cancelled' ||
    os === 'returned' ||
    rs === 'completed' ||
    ps === 'refunded' ||
    pickupStatus === 'CANCELLED'
  ) {
    return 'cancelled_returned';
  }
  if (os === 'completed' || fs === 'delivered' || pickupStatus === 'PICKED_UP') {
    return 'completed';
  }
  if (os === 'shipped' || fs === 'shipped') {
    return 'in_delivery';
  }
  if (pickupStatus === 'READY_FOR_PICKUP' || os === 'ready_for_pickup' || fs === 'ready_for_pickup') {
    return 'ready_for_pickup';
  }
  if (
    os === 'processing' ||
    os === 'packed' ||
    fs === 'processing' ||
    fs === 'packing' ||
    fs === 'ready_to_ship' ||
    pickupStatus === 'PREPARING'
  ) {
    return 'processing';
  }
  if (ps === 'pending_verification') {
    return 'awaiting_verification';
  }
  if (ps === 'paid') {
    return 'paid';
  }
  return 'awaiting_payment';
}

export function matchesHubOrderFilter(
  order: HubOrderFilterTarget,
  filter: HubOrderUnifiedFilter
): boolean {
  if (filter === 'all') return true;
  return classifyHubOrderUnifiedStatus(order) === filter;
}

export type HubOrderDateRangeFilter = 'all' | 'today' | 'week' | 'month';

export function matchesHubOrderDateFilter(
  createdAt: string | null | undefined,
  range: HubOrderDateRangeFilter,
  nowMs: number = Date.now()
): boolean {
  if (range === 'all') return true;
  const raw = String(createdAt ?? '').trim();
  if (!raw) return false;
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const createdMs = Date.parse(normalized);
  if (!Number.isFinite(createdMs)) return false;

  const now = new Date(nowMs);
  const createdDate = new Date(createdMs);
  const todayKey = now.toISOString().slice(0, 10);
  const createdKey = createdDate.toISOString().slice(0, 10);

  if (range === 'today') {
    return createdKey === todayKey;
  }
  if (range === 'week') {
    const startOfWindow = new Date(now);
    startOfWindow.setUTCHours(0, 0, 0, 0);
    startOfWindow.setUTCDate(startOfWindow.getUTCDate() - 6);
    return createdMs >= startOfWindow.getTime() && createdMs <= nowMs + 86_400_000;
  }
  return createdKey.slice(0, 7) === todayKey.slice(0, 7);
}

export function getHubOrderUnifiedLabel(
  category: Exclude<HubOrderUnifiedFilter, 'all'>
): {
  labelId: string;
  tone: 'success' | 'warning' | 'error' | 'info' | 'neutral';
} {
  switch (category) {
    case 'awaiting_payment':
      return { labelId: 'Menunggu Pembayaran', tone: 'warning' };
    case 'awaiting_verification':
      return { labelId: 'Menunggu Verifikasi', tone: 'warning' };
    case 'paid':
      return { labelId: 'Sudah Dibayar', tone: 'success' };
    case 'processing':
      return { labelId: 'Diproses', tone: 'info' };
    case 'ready_for_pickup':
      return { labelId: 'Siap Diambil', tone: 'info' };
    case 'in_delivery':
      return { labelId: 'Dalam Pengiriman', tone: 'info' };
    case 'completed':
      return { labelId: 'Selesai', tone: 'success' };
    case 'cancelled_returned':
      return { labelId: 'Dibatalkan / Dikembalikan', tone: 'error' };
  }
}

export function computeHubOrderFulfillmentProgress(order: HubOrderFilterTarget): {
  stepIndex: number;
  totalSteps: number;
  steps: string[];
  isPickup: boolean;
  isCancelled: boolean;
} {
  const isPickup =
    order.orderChannel === 'hub_pickup' || Boolean(order.pickupRecord);
  const category = classifyHubOrderUnifiedStatus(order);
  const isCancelled = category === 'cancelled_returned';

  const steps = isPickup
    ? ['Pembayaran', 'Disiapkan', 'Siap Diambil', 'Diambil']
    : ['Pembayaran', 'Dikemas', 'Dikirim', 'Selesai'];

  if (isCancelled) {
    return { stepIndex: 0, totalSteps: 4, steps, isPickup, isCancelled: true };
  }

  let stepIndex = 0;
  switch (category) {
    case 'awaiting_payment':
    case 'awaiting_verification':
      stepIndex = 0;
      break;
    case 'paid':
    case 'processing':
      stepIndex = 1;
      break;
    case 'ready_for_pickup':
    case 'in_delivery':
      stepIndex = 2;
      break;
    case 'completed':
      stepIndex = 3;
      break;
  }

  return { stepIndex, totalSteps: 4, steps, isPickup, isCancelled: false };
}

export interface HubDailySalesPoint {
  dateKey: string;
  label: string;
  salesAmount: number;
  ordersCount: number;
}

export function buildHubAnalyticsBuckets(params: {
  orders: Array<{
    id: string;
    totalAmount: number;
    orderStatus: string;
    refundStatus?: string | null;
    createdAt: string;
  }>;
  posTransactions: Array<{
    id: string;
    orderId?: string | null;
    totalAmount: number;
    status: string;
    createdAt: string;
  }>;
  resellerStockOrders: Array<{
    id: string;
    totalAmount: number;
    status: string;
    createdAt: string;
  }>;
  nowMs?: number;
}): {
  salesTodayAmount: number;
  ordersTodayCount: number;
  dailySalesSeries: HubDailySalesPoint[];
} {
  const now = new Date(params.nowMs ?? Date.now());
  const todayKey = now.toISOString().slice(0, 10);

  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const series: HubDailySalesPoint[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    series.push({
      dateKey: key,
      label: i === 0 ? 'Hari ini' : `${dayNames[d.getUTCDay()]} ${d.getUTCDate()}`,
      salesAmount: 0,
      ordersCount: 0,
    });
  }

  const bucketByDate = new Map(series.map((s) => [s.dateKey, s]));
  const posOrderIds = new Set(
    params.posTransactions.map((p) => p.orderId).filter((v): v is string => Boolean(v))
  );

  let salesTodayAmount = 0;
  let ordersTodayCount = 0;

  for (const p of params.posTransactions) {
    if (p.status !== 'completed') continue;
    const key = String(p.createdAt ?? '').slice(0, 10);
    const amt = Math.max(0, Number(p.totalAmount ?? 0));
    if (key === todayKey) {
      salesTodayAmount += amt;
      ordersTodayCount += 1;
    }
    const b = bucketByDate.get(key);
    if (b) {
      b.salesAmount += amt;
      b.ordersCount += 1;
    }
  }

  for (const o of params.orders) {
    if (posOrderIds.has(o.id)) continue;
    if (o.orderStatus === 'cancelled' || o.orderStatus === 'returned' || o.refundStatus === 'completed') {
      continue;
    }
    const key = String(o.createdAt ?? '').slice(0, 10);
    const amt = Math.max(0, Number(o.totalAmount ?? 0));
    if (key === todayKey) {
      salesTodayAmount += amt;
      ordersTodayCount += 1;
    }
    const b = bucketByDate.get(key);
    if (b) {
      b.salesAmount += amt;
      b.ordersCount += 1;
    }
  }

  for (const po of params.resellerStockOrders) {
    if (po.status === 'cancelled') continue;
    const key = String(po.createdAt ?? '').slice(0, 10);
    const amt = Math.max(0, Number(po.totalAmount ?? 0));
    if (key === todayKey) {
      salesTodayAmount += amt;
      ordersTodayCount += 1;
    }
    const b = bucketByDate.get(key);
    if (b) {
      b.salesAmount += amt;
      b.ordersCount += 1;
    }
  }

  return {
    salesTodayAmount,
    ordersTodayCount,
    dailySalesSeries: series,
  };
}

export interface HubActivityItem {
  id: string;
  kind: 'order' | 'pos' | 'procurement' | 'grn' | 'stock';
  title: string;
  subtitle: string;
  amount: number | null;
  createdAt: string;
  targetMenu: string;
}

export function buildHubRecentActivities(params: {
  orders: Array<{
    id: string;
    orderNumber: string;
    guestName?: string | null;
    orderChannel?: string | null;
    orderStatus: string;
    totalAmount: number;
    createdAt: string;
  }>;
  posTransactions: Array<{
    id: string;
    receiptNumber: string;
    buyerName?: string | null;
    totalAmount: number;
    status: string;
    createdAt: string;
  }>;
  procurementOrders: Array<{
    id: string;
    poNumber: string;
    status: string;
    totalAmount: number;
    createdAt: string;
  }>;
  goodsReceipts: Array<{
    id: string;
    receiptNumber: string;
    status: string;
    receivedAt?: string | null;
    createdAt?: string | null;
  }>;
  limit?: number;
}): HubActivityItem[] {
  const items: HubActivityItem[] = [];

  for (const p of params.posTransactions.slice(0, 6)) {
    items.push({
      id: `pos-${p.id}`,
      kind: 'pos',
      title: `Transaksi POS ${p.receiptNumber}`,
      subtitle: `${p.buyerName || 'Pelanggan Walk-In'} · ${p.status}`,
      amount: Number(p.totalAmount ?? 0),
      createdAt: p.createdAt,
      targetMenu: 'transactions',
    });
  }

  for (const o of params.orders.slice(0, 6)) {
    items.push({
      id: `ord-${o.id}`,
      kind: 'order',
      title: `Pesanan ${o.orderNumber}`,
      subtitle: `${o.guestName || 'Pelanggan'} · ${o.orderStatus}`,
      amount: Number(o.totalAmount ?? 0),
      createdAt: o.createdAt,
      targetMenu: o.orderChannel === 'hub_pickup' ? 'pickup_point' : 'incoming_orders',
    });
  }

  for (const po of params.procurementOrders.slice(0, 4)) {
    items.push({
      id: `po-${po.id}`,
      kind: 'procurement',
      title: `Pengadaan Pusat ${po.poNumber}`,
      subtitle: `Status: ${po.status}`,
      amount: Number(po.totalAmount ?? 0),
      createdAt: po.createdAt,
      targetMenu: 'purchase_order_history',
    });
  }

  for (const g of params.goodsReceipts.slice(0, 4)) {
    items.push({
      id: `grn-${g.id}`,
      kind: 'grn',
      title: `Penerimaan Barang ${g.receiptNumber}`,
      subtitle: g.status === 'confirmed_with_discrepancy' ? 'Diterima dengan catatan selisih' : 'Masuk stok gudang Hub',
      amount: null,
      createdAt: g.receivedAt || g.createdAt || '',
      targetMenu: 'goods_receiving',
    });
  }

  return items
    .filter((i) => Boolean(i.createdAt))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, params.limit ?? 8);
}

export type HubExtendedViewKey = HubMenuKey | 'resellers_served' | 'fulfillment';

export interface HubFullMenuItemDef {
  viewKey: HubExtendedViewKey;
  permissionKey: HubMenuKey;
  labelId: string;
  descId: string;
  group: 'main' | 'orders_pos' | 'stock_procurement' | 'relations_support';
  requiresServiceFlag?: 'pickupEnabled' | 'deliveryOrDropship' | 'posEnabled';
}

export const HUB_FULL_MENU_ITEMS: HubFullMenuItemDef[] = [
  {
    viewKey: 'dashboard',
    permissionKey: 'dashboard',
    labelId: 'Dashboard',
    descId: 'Ringkasan penjualan, pesanan, stok & aktivitas Hub',
    group: 'main',
  },
  {
    viewKey: 'hub_profile',
    permissionKey: 'hub_profile',
    labelId: 'Profil DGOINKS Hub',
    descId: 'Alamat, jam operasional, rekening & QRIS resmi Hub',
    group: 'main',
  },
  {
    viewKey: 'member_card',
    permissionKey: 'member_card',
    labelId: 'Kartu Mitra',
    descId: 'Kartu identitas resmi & QR verifikasi DGOINKS Hub',
    group: 'main',
  },
  {
    viewKey: 'catalog',
    permissionKey: 'catalog',
    labelId: 'Katalog Produk',
    descId: 'Daftar produk resmi & harga beli/jual DGOINKS',
    group: 'stock_procurement',
  },
  {
    viewKey: 'inventory',
    permissionKey: 'inventory',
    labelId: 'Inventori',
    descId: 'Stok tersedia, cadangan, rusak & batas minimum',
    group: 'stock_procurement',
  },
  {
    viewKey: 'stock_procurement',
    permissionKey: 'stock_procurement',
    labelId: 'Pengadaan Stok',
    descId: 'Pembelian stok langsung ke PT AINK JAYA SEJAHTERA',
    group: 'stock_procurement',
  },
  {
    viewKey: 'purchase_order_history',
    permissionKey: 'purchase_order_history',
    labelId: 'Riwayat Purchase Order',
    descId: 'Pantau persetujuan PO, tagihan & pengiriman Pusat',
    group: 'stock_procurement',
  },
  {
    viewKey: 'goods_receiving',
    permissionKey: 'goods_receiving',
    labelId: 'Penerimaan Barang',
    descId: 'Konfirmasi barang datang (GRN), batch & selisih',
    group: 'stock_procurement',
  },
  {
    viewKey: 'stock_movements',
    permissionKey: 'stock_movements',
    labelId: 'Mutasi Stok',
    descId: 'Riwayat keluar-masuk stok gudang Hub secara audit',
    group: 'stock_procurement',
  },
  {
    viewKey: 'stock_opname',
    permissionKey: 'stock_opname',
    labelId: 'Stock Opname',
    descId: 'Hitung fisik stok & ajukan koreksi ke Admin',
    group: 'stock_procurement',
  },
  {
    viewKey: 'incoming_orders',
    permissionKey: 'incoming_orders',
    labelId: 'Pesanan Masuk',
    descId: 'Antrean order pelanggan, verifikasi bayar & retur',
    group: 'orders_pos',
  },
  {
    viewKey: 'fulfillment',
    permissionKey: 'incoming_orders',
    labelId: 'Fulfillment',
    descId: 'Alur kemas, verifikasi bayar & progres pemenuhan',
    group: 'orders_pos',
  },
  {
    viewKey: 'pickup_point',
    permissionKey: 'pickup_point',
    labelId: 'Pickup',
    descId: 'Siapkan pesanan ambil di tempat & verifikasi PKP',
    group: 'orders_pos',
    requiresServiceFlag: 'pickupEnabled',
  },
  {
    viewKey: 'delivery_orders',
    permissionKey: 'delivery_orders',
    labelId: 'Pengiriman',
    descId: 'Input kurir, resi & selesaikan pengiriman Hub',
    group: 'orders_pos',
    requiresServiceFlag: 'deliveryOrDropship',
  },
  {
    viewKey: 'pos',
    permissionKey: 'pos',
    labelId: 'POS',
    descId: 'Kasir penjualan langsung walk-in, Member & Reseller',
    group: 'orders_pos',
    requiresServiceFlag: 'posEnabled',
  },
  {
    viewKey: 'transactions',
    permissionKey: 'transactions',
    labelId: 'Riwayat Transaksi',
    descId: 'Gabungan transaksi POS, Website, Pickup & Reseller PO',
    group: 'orders_pos',
  },
  {
    viewKey: 'customers',
    permissionKey: 'customers',
    labelId: 'Pelanggan',
    descId: 'Daftar pelanggan Member & Guest yang dilayani Hub',
    group: 'relations_support',
  },
  {
    viewKey: 'resellers_served',
    permissionKey: 'customers',
    labelId: 'Reseller Terlayani',
    descId: 'Reseller yang membeli stok atau dropship via Hub',
    group: 'relations_support',
  },
  {
    viewKey: 'reports',
    permissionKey: 'reports',
    labelId: 'Laporan',
    descId: 'Penjualan, HPP, pengadaan Pusat & biaya operasional',
    group: 'relations_support',
  },
  {
    viewKey: 'notifications',
    permissionKey: 'notifications',
    labelId: 'Notifikasi',
    descId: 'Pemberitahuan pesanan masuk, bayar & stok menipis',
    group: 'relations_support',
  },
  {
    viewKey: 'help_center',
    permissionKey: 'help_center',
    labelId: 'Bantuan',
    descId: 'Panduan SOP resmi DGOINKS Hub & pelatihan',
    group: 'relations_support',
  },
];

export function getAuthorizedHubFullMenus(params: {
  permissions: Partial<HubMenuPermissions> | null | undefined;
  serviceFlags?: {
    pickupEnabled?: boolean;
    deliveryEnabled?: boolean;
    dropshipEnabled?: boolean;
    posEnabled?: boolean;
  } | null;
}): HubFullMenuItemDef[] {
  const perms = params.permissions ?? {};
  const flags = params.serviceFlags ?? {};

  return HUB_FULL_MENU_ITEMS.filter((item) => {
    if (perms[item.permissionKey] === false) return false;
    if (item.requiresServiceFlag === 'pickupEnabled' && flags.pickupEnabled === false) {
      return false;
    }
    if (
      item.requiresServiceFlag === 'deliveryOrDropship' &&
      flags.deliveryEnabled === false &&
      flags.dropshipEnabled === false
    ) {
      return false;
    }
    if (item.requiresServiceFlag === 'posEnabled' && flags.posEnabled === false) {
      return false;
    }
    return true;
  });
}

export type HubMobileNavTabKey = 'beranda' | 'pesanan' | 'pos' | 'stok' | 'akun';

export function resolveHubMobileNavTabForView(view: HubExtendedViewKey): HubMobileNavTabKey {
  switch (view) {
    case 'dashboard':
      return 'beranda';
    case 'incoming_orders':
    case 'fulfillment':
    case 'pickup_point':
    case 'delivery_orders':
    case 'transactions':
      return 'pesanan';
    case 'pos':
      return 'pos';
    case 'inventory':
    case 'catalog':
    case 'stock_procurement':
    case 'purchase_order_history':
    case 'goods_receiving':
    case 'stock_movements':
    case 'stock_opname':
      return 'stok';
    default:
      return 'akun';
  }
}

export function canVerifyOrRejectHubOrderPayment(
  currentPaymentStatus: string | null | undefined,
  decision: 'verify' | 'reject'
): {
  allowed: boolean;
  statusCode?: number;
  message?: string;
} {
  const status = String(currentPaymentStatus ?? '').trim().toLowerCase();
  if (status === 'paid') {
    return {
      allowed: false,
      statusCode: 409,
      message:
        decision === 'verify'
          ? 'Verifikasi ganda ditolak: pembayaran pesanan ini sudah berstatus PAID.'
          : 'Pembayaran sudah berstatus PAID dan tidak dapat ditolak. Gunakan proses Refund jika ingin mengembalikan dana.',
    };
  }
  if (status === 'refunded') {
    return {
      allowed: false,
      statusCode: 409,
      message: 'Pembayaran pesanan ini sudah berstatus REFUNDED dan tidak dapat diverifikasi ulang.',
    };
  }
  return { allowed: true };
}

export interface HubInventoryValuationItem {
  quantityAvailable: number;
  hubPrice?: number | null;
  retailPrice?: number | null;
}

export function computeHubInventoryValuation(items: HubInventoryValuationItem[]): {
  totalUnits: number;
  valuationCostTotal: number;
  valuationRetailTotal: number;
  pricedCostSkuCount: number;
  unpricedCostSkuCount: number;
} {
  let totalUnits = 0;
  let valuationCostTotal = 0;
  let valuationRetailTotal = 0;
  let pricedCostSkuCount = 0;
  let unpricedCostSkuCount = 0;

  for (const it of items) {
    const qty = Math.max(0, Math.round(Number(it.quantityAvailable ?? 0)));
    totalUnits += qty;
    if (it.hubPrice != null && Number.isFinite(it.hubPrice) && it.hubPrice > 0) {
      valuationCostTotal += qty * Math.round(it.hubPrice);
      pricedCostSkuCount += 1;
    } else {
      unpricedCostSkuCount += 1;
    }
    if (it.retailPrice != null && Number.isFinite(it.retailPrice) && it.retailPrice > 0) {
      valuationRetailTotal += qty * Math.round(it.retailPrice);
    }
  }

  return {
    totalUnits,
    valuationCostTotal,
    valuationRetailTotal,
    pricedCostSkuCount,
    unpricedCostSkuCount,
  };
}

export interface HubPosPromoRule {
  code: string;
  discountType: 'percent' | 'fixed';
  value: number;
  minSubtotal?: number | null;
  maxDiscount?: number | null;
  isActive?: boolean;
}

export function resolveAuthorizedPosPromoDiscount(params: {
  promoCode?: string | null;
  subtotalAmount: number;
  rules: HubPosPromoRule[];
  minAllowedTotalAfterDiscount?: number | null;
}): {
  valid: boolean;
  appliedCode: string | null;
  discountAmount: number;
  netTotalAmount: number;
  message?: string;
} {
  const subtotal = Math.max(0, Math.round(params.subtotalAmount));
  const code = String(params.promoCode ?? '').trim().toUpperCase();
  if (!code) {
    return {
      valid: true,
      appliedCode: null,
      discountAmount: 0,
      netTotalAmount: subtotal,
    };
  }

  const rule = params.rules.find((r) => String(r.code ?? '').trim().toUpperCase() === code && r.isActive !== false);
  if (!rule) {
    return {
      valid: false,
      appliedCode: null,
      discountAmount: 0,
      netTotalAmount: subtotal,
      message: `Kode promo "${code}" tidak terdaftar atau tidak aktif di konfigurasi perusahaan.`,
    };
  }

  const minSub = rule.minSubtotal != null ? Math.max(0, Math.round(rule.minSubtotal)) : 0;
  if (subtotal < minSub) {
    return {
      valid: false,
      appliedCode: null,
      discountAmount: 0,
      netTotalAmount: subtotal,
      message: `Kode promo "${code}" memerlukan minimum belanja Rp ${minSub.toLocaleString('id-ID')}.`,
    };
  }

  let discount =
    rule.discountType === 'percent'
      ? Math.round((subtotal * Math.max(0, Math.min(100, Number(rule.value ?? 0)))) / 100)
      : Math.max(0, Math.round(Number(rule.value ?? 0)));

  if (rule.maxDiscount != null && Number.isFinite(rule.maxDiscount) && rule.maxDiscount >= 0) {
    discount = Math.min(discount, Math.round(rule.maxDiscount));
  }
  discount = Math.max(0, Math.min(subtotal, discount));

  if (params.minAllowedTotalAfterDiscount != null && Number.isFinite(params.minAllowedTotalAfterDiscount)) {
    const floor = Math.max(0, Math.round(params.minAllowedTotalAfterDiscount));
    const maxDiscountByFloor = Math.max(0, subtotal - floor);
    discount = Math.min(discount, maxDiscountByFloor);
  }

  return {
    valid: true,
    appliedCode: code,
    discountAmount: discount,
    netTotalAmount: Math.max(0, subtotal - discount),
  };
}
