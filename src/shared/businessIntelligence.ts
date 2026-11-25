import {
  computeCommissionForTransaction,
  deriveWalletBalancesFromLedger,
  type CommissionPolicyRule,
} from './commissionWallet';
import { formatCurrencyAmount } from './ecosystem';

export const ASIA_JAKARTA_TZ = 'Asia/Jakarta';
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

export function parseUtcTimestampMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Normalize SQLite datetime('now') format "YYYY-MM-DD HH:MM:SS" to UTC ISO
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T00:00:00Z`
      : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

export function toJakartaDayKey(raw: string | null | undefined): string | null {
  const ms = parseUtcTimestampMs(raw);
  if (ms == null) return null;
  const jkt = new Date(ms + JAKARTA_OFFSET_MS);
  const y = jkt.getUTCFullYear();
  const m = String(jkt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jkt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toJakartaMonthKey(raw: string | null | undefined): string | null {
  const day = toJakartaDayKey(raw);
  return day ? day.slice(0, 7) : null;
}

export function formatJakartaDateTime(raw: string | Date | null | undefined): string {
  const ms =
    raw instanceof Date
      ? raw.getTime()
      : parseUtcTimestampMs(typeof raw === 'string' ? raw : new Date().toISOString());
  if (ms == null || !Number.isFinite(ms)) return '-';
  const jkt = new Date(ms + JAKARTA_OFFSET_MS);
  const y = jkt.getUTCFullYear();
  const m = String(jkt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jkt.getUTCDate()).padStart(2, '0');
  const hh = String(jkt.getUTCHours()).padStart(2, '0');
  const mm = String(jkt.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm} WIB`;
}

export type BiPeriodPreset = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';

export interface BiDateFilterInput {
  period?: string;
  dateFrom?: string;
  dateTo?: string;
  month?: string; // e.g. "1"-"12" or "2026-11"
  year?: string; // e.g. "2026"
  nowDate?: Date;
}

export interface BiDateWindow {
  preset: BiPeriodPreset;
  startDay: string | null; // YYYY-MM-DD in Asia/Jakarta
  endDay: string | null; // YYYY-MM-DD in Asia/Jakarta
  label: string;
  timezone: typeof ASIA_JAKARTA_TZ;
}

export function resolveBiDateWindow(input: BiDateFilterInput = {}): BiDateWindow {
  const now = input.nowDate ?? new Date();
  const todayJkt = toJakartaDayKey(now.toISOString())!;
  const currentYear = todayJkt.slice(0, 4);
  const currentMonth = todayJkt.slice(5, 7);

  const rawFrom = (input.dateFrom ?? '').trim().slice(0, 10);
  const rawTo = (input.dateTo ?? '').trim().slice(0, 10);
  const monthRaw = (input.month ?? '').trim();
  const yearRaw = (input.year ?? '').trim();

  if (rawFrom || rawTo) {
    const startDay = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : null;
    const endDay = /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : null;
    if (startDay && endDay && startDay <= endDay) {
      return {
        preset: 'custom',
        startDay,
        endDay,
        label: `${startDay} s/d ${endDay}`,
        timezone: ASIA_JAKARTA_TZ,
      };
    }
    if (startDay || endDay) {
      return {
        preset: 'custom',
        startDay,
        endDay,
        label: `${startDay ?? '...'} s/d ${endDay ?? '...'}`,
        timezone: ASIA_JAKARTA_TZ,
      };
    }
  }

  if (/^\d{4}-\d{2}$/.test(monthRaw)) {
    const [yr, mo] = monthRaw.split('-').map(Number);
    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    return {
      preset: 'custom',
      startDay: `${monthRaw}-01`,
      endDay: `${monthRaw}-${String(lastDay).padStart(2, '0')}`,
      label: `Bulan ${monthRaw}`,
      timezone: ASIA_JAKARTA_TZ,
    };
  }

  if (monthRaw && /^\d{1,2}$/.test(monthRaw)) {
    const mo = Math.max(1, Math.min(12, Number(monthRaw)));
    const yr = /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : Number(currentYear);
    const moStr = String(mo).padStart(2, '0');
    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    return {
      preset: 'custom',
      startDay: `${yr}-${moStr}-01`,
      endDay: `${yr}-${moStr}-${String(lastDay).padStart(2, '0')}`,
      label: `Bulan ${yr}-${moStr}`,
      timezone: ASIA_JAKARTA_TZ,
    };
  }

  if (/^\d{4}$/.test(yearRaw)) {
    return {
      preset: 'year',
      startDay: `${yearRaw}-01-01`,
      endDay: `${yearRaw}-12-31`,
      label: `Tahun ${yearRaw}`,
      timezone: ASIA_JAKARTA_TZ,
    };
  }

  const preset: BiPeriodPreset =
    input.period === 'today' ||
    input.period === 'week' ||
    input.period === 'month' ||
    input.period === 'year' ||
    input.period === 'all' ||
    input.period === 'custom'
      ? input.period
      : 'all';

  if (preset === 'today') {
    return {
      preset: 'today',
      startDay: todayJkt,
      endDay: todayJkt,
      label: `Hari Ini (${todayJkt})`,
      timezone: ASIA_JAKARTA_TZ,
    };
  }

  if (preset === 'week') {
    const weekAgoJkt = toJakartaDayKey(new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString())!;
    return {
      preset: 'week',
      startDay: weekAgoJkt,
      endDay: todayJkt,
      label: `7 Hari Terakhir (${weekAgoJkt} s/d ${todayJkt})`,
      timezone: ASIA_JAKARTA_TZ,
    };
  }

  if (preset === 'month') {
    return {
      preset: 'month',
      startDay: `${currentYear}-${currentMonth}-01`,
      endDay: todayJkt,
      label: `Bulan Ini (${currentYear}-${currentMonth})`,
      timezone: ASIA_JAKARTA_TZ,
    };
  }

  if (preset === 'year') {
    return {
      preset: 'year',
      startDay: `${currentYear}-01-01`,
      endDay: todayJkt,
      label: `Tahun Ini (${currentYear})`,
      timezone: ASIA_JAKARTA_TZ,
    };
  }

  return {
    preset: 'all',
    startDay: null,
    endDay: null,
    label: 'Semua Periode Tercatat',
    timezone: ASIA_JAKARTA_TZ,
  };
}

export function isTimestampInBiWindow(
  rawTimestamp: string | null | undefined,
  window: BiDateWindow
): boolean {
  if (!window.startDay && !window.endDay) return true;
  const day = toJakartaDayKey(rawTimestamp);
  if (!day) return false;
  if (window.startDay && day < window.startDay) return false;
  if (window.endDay && day > window.endDay) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Input Data Row Contracts (Strictly Reflecting Turso Schema)
// ---------------------------------------------------------------------------

export interface BiUserRow {
  id: string;
  memberId: string | null;
  fullName: string;
  email: string;
  phoneWhatsapp: string | null;
  roleCode: string;
  accountStatus: string;
  referredByMemberId: string | null;
  createdAt: string;
}

export interface BiPartnerRow {
  id: string;
  userId: string;
  partnerCode: string;
  partnerTier: string;
  businessName: string;
  contactPerson: string;
  phoneWhatsapp: string;
  cityProvince: string;
  verificationStatus: string;
  isPublicListed: boolean;
  approvedAt: string | null;
  createdAt: string;
}

export interface BiPartnerApplicationRow {
  id: string;
  applicantName: string;
  companyOrStoreName: string;
  email: string;
  cityProvince: string;
  partnershipTier: string;
  reviewStatus: string;
  reviewedAt: string | null;
  createdAt: string;
}

export interface BiProductRow {
  id: string;
  sku: string | null;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  priceAmount: number | null;
  currency: string;
  status: string;
  createdAt: string;
}

export interface BiOrderRow {
  id: string;
  orderNumber: string;
  buyerUserId: string | null;
  buyerRoleCode: string | null;
  buyerName: string | null;
  guestName: string | null;
  fulfillmentPartnerId: string | null;
  warehouseId: string | null;
  orderChannel: string;
  orderStatus: string;
  fulfillmentStatus: string;
  subtotalAmount: number;
  shippingCostAmount: number;
  discountAmount: number;
  totalAmount: number;
  currency: string;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BiOrderItemRow {
  id: string;
  orderId: string;
  productId: string;
  variantId: string | null;
  skuSnapshot: string | null;
  productNameSnapshot: string;
  unitPriceAmount: number;
  quantity: number;
  lineTotalAmount: number;
}

export interface BiPaymentRow {
  id: string;
  orderId: string;
  paymentMethod: string;
  paymentReference: string | null;
  amountPaid: number;
  currency: string;
  paymentStatus: string;
  paidAt: string | null;
  createdAt: string;
}

export interface BiReturnRow {
  id: string;
  returnNumber: string;
  orderId: string;
  warehouseId: string;
  status: string;
  reason: string;
  refundPrepStatus: string;
  createdAt: string;
}

export interface BiInventoryBalanceRow {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  categoryId: string | null;
  warehouseId: string;
  warehouseName: string;
  warehouseType: string;
  partnerProfileId: string | null;
  variantId: string | null;
  variantName: string | null;
  quantityAvailable: number;
  quantityReserved: number;
  quantityIncoming: number;
  quantityOutgoing: number;
  reorderThreshold: number;
  updatedAt: string;
}

export interface BiInventoryMovementRow {
  id: string;
  productId: string;
  productName: string;
  warehouseId: string;
  warehouseName: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  reason: string;
  createdAt: string;
}

export interface BiStockTransferRow {
  id: string;
  transferNumber: string;
  sourceWarehouseId: string;
  sourceWarehouseName: string;
  targetWarehouseId: string;
  targetWarehouseName: string;
  status: string;
  requestedAt: string;
  approvedAt: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  createdAt: string;
}

export interface BiPurchaseOrderRow {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  targetWarehouseId: string;
  warehouseName: string;
  status: string;
  subtotalAmount: number;
  totalAmount: number;
  currency: string;
  orderedAt: string | null;
  createdAt: string;
}

export interface BiCommissionRow {
  id: string;
  commissionNumber: string;
  partnerId: string;
  partnerUserId: string;
  partnerCode: string;
  partnerName: string;
  partnerTier: string;
  sourceOrderId: string;
  sourceOrderNumber: string;
  sourcePaymentId: string | null;
  policyId: string;
  policyCode: string | null;
  policyStatus: string | null;
  referralRelationshipId: string | null;
  commissionType: string;
  calculationBasis: string;
  eligibleBaseAmount: number;
  commissionAmount: number;
  currency: string;
  status: string;
  calculatedAt: string;
}

export interface BiWalletRow {
  id: string;
  partnerId: string;
  partnerCode: string;
  partnerName: string;
  partnerTier: string;
  availableBalance: number;
  pendingBalance: number;
  reservedBalance: number;
  totalCredited: number;
  totalDebited: number;
  status: string;
}

export interface BiWalletLedgerRow {
  id: string;
  walletId: string;
  partnerId: string;
  partnerCode: string;
  partnerName: string;
  entryNumber: string;
  transactionType: string;
  direction: string;
  amount: number;
  balanceBeforeAvailable: number;
  balanceAfterAvailable: number;
  referenceType: string | null;
  referenceId: string | null;
  description: string;
  createdAt: string;
}

export interface BiSettlementBatchRow {
  id: string;
  batchNumber: string;
  partnerId: string;
  partnerCode: string;
  partnerName: string;
  walletId: string;
  currency: string;
  totalAmount: number;
  payoutChannelLabel: string | null;
  externalReference: string | null;
  status: string;
  createdAt: string;
  paidAt: string | null;
  reconciledAt: string | null;
}

export interface BiSettlementItemRow {
  id: string;
  batchId: string;
  commissionId: string | null;
  description: string;
  amount: number;
}

export interface BiDatasetBundle {
  users: BiUserRow[];
  partners: BiPartnerRow[];
  applications: BiPartnerApplicationRow[];
  products: BiProductRow[];
  orders: BiOrderRow[];
  orderItems: BiOrderItemRow[];
  payments: BiPaymentRow[];
  returns: BiReturnRow[];
  inventoryBalances: BiInventoryBalanceRow[];
  inventoryMovements: BiInventoryMovementRow[];
  stockTransfers: BiStockTransferRow[];
  purchaseOrders: BiPurchaseOrderRow[];
  policies: CommissionPolicyRule[];
  commissions: BiCommissionRow[];
  wallets: BiWalletRow[];
  walletLedger: BiWalletLedgerRow[];
  settlementBatches: BiSettlementBatchRow[];
  settlementItems: BiSettlementItemRow[];
  referralLinks: Array<{
    id: string;
    referrerUserId: string;
    referredUserId: string;
    status: string;
    createdAt: string;
  }>;
}

// ---------------------------------------------------------------------------
// B. 17 Executive KPIs with Exact Calculation Definitions & Revenue Separation
// ---------------------------------------------------------------------------

export interface ExecutiveKpiDefinitionItem {
  number: number;
  key: string;
  labelId: string;
  labelEn: string;
  value: number | string;
  formattedValue: string;
  unit: string;
  definitionId: string;
  definitionEn: string;
  formula: string;
  dataSource: string;
  dataAvailable: boolean;
  emptyNoteId: string;
  emptyNoteEn: string;
  targetSection?: string;
}

export interface ExecutiveFinancialSeparation {
  totalOrderValueAllStatuses: number;
  grossActiveOrderValue: number;
  unpaidOrdersValue: number;
  verifiedPaidSalesValue: number;
  cancelledOrdersValue: number;
  refundedOrReturnedValue: number;
  netVerifiedRevenue: number;
  currency: string;
  orderValueByStatus: Array<{
    status: string;
    ordersCount: number;
    totalAmount: number;
  }>;
}

export interface ExecutiveDashboardMetrics {
  kpis: ExecutiveKpiDefinitionItem[];
  financialSeparation: ExecutiveFinancialSeparation;
  ledgerDerivedWalletTotalAvailable: number;
  ledgerDerivedWalletTotalReserved: number;
  activeCommissionPolicyCount: number;
  hasSufficientData: boolean;
  dataNotes: string[];
}

function deduplicatePaymentsByOrder(payments: BiPaymentRow[]): Map<
  string,
  {
    hasPaid: boolean;
    paidAmount: number;
    hasRefunded: boolean;
    refundedAmount: number;
    hasPendingVerification: boolean;
    latestStatus: string;
    latestPaidAt: string | null;
  }
> {
  const map = new Map<
    string,
    {
      hasPaid: boolean;
      paidAmount: number;
      hasRefunded: boolean;
      refundedAmount: number;
      hasPendingVerification: boolean;
      latestStatus: string;
      latestPaidAt: string | null;
    }
  >();

  for (const p of payments) {
    const cur = map.get(p.orderId) ?? {
      hasPaid: false,
      paidAmount: 0,
      hasRefunded: false,
      refundedAmount: 0,
      hasPendingVerification: false,
      latestStatus: p.paymentStatus,
      latestPaidAt: p.paidAt,
    };
    const amt = Math.max(0, Number(p.amountPaid || 0));
    if (p.paymentStatus === 'paid') {
      cur.hasPaid = true;
      cur.paidAmount = Math.max(cur.paidAmount, amt);
      if (p.paidAt) cur.latestPaidAt = p.paidAt;
    } else if (p.paymentStatus === 'refunded') {
      cur.hasRefunded = true;
      cur.refundedAmount += amt;
    } else if (p.paymentStatus === 'pending_verification' || p.paymentStatus === 'awaiting_verification') {
      cur.hasPendingVerification = true;
    }
    cur.latestStatus = p.paymentStatus;
    map.set(p.orderId, cur);
  }
  return map;
}

export function computeExecutiveDashboardMetrics(
  bundle: BiDatasetBundle,
  window: BiDateWindow
): ExecutiveDashboardMetrics {
  const ordersInWindow = bundle.orders.filter((o) => isTimestampInBiWindow(o.createdAt, window));
  const payMap = deduplicatePaymentsByOrder(bundle.payments);

  let totalOrderValueAllStatuses = 0;
  let grossActiveOrderValue = 0;
  let unpaidOrdersValue = 0;
  let verifiedPaidSalesValue = 0;
  let cancelledOrdersValue = 0;
  let refundedOrReturnedValue = 0;
  let verifiedPaidOrdersCount = 0;

  const statusMap = new Map<string, { status: string; ordersCount: number; totalAmount: number }>();

  for (const ord of ordersInWindow) {
    const total = Math.max(0, Number(ord.totalAmount || 0));
    totalOrderValueAllStatuses += total;

    const st = statusMap.get(ord.orderStatus) ?? {
      status: ord.orderStatus,
      ordersCount: 0,
      totalAmount: 0,
    };
    st.ordersCount += 1;
    st.totalAmount += total;
    statusMap.set(ord.orderStatus, st);

    const pInfo = payMap.get(ord.id);
    if (ord.orderStatus === 'cancelled') {
      cancelledOrdersValue += total;
      continue;
    }
    if (ord.orderStatus === 'returned') {
      refundedOrReturnedValue += pInfo?.hasRefunded ? pInfo.refundedAmount : total;
      continue;
    }

    grossActiveOrderValue += total;
    if (pInfo?.hasPaid) {
      verifiedPaidOrdersCount += 1;
      const verifiedAmt = pInfo.paidAmount > 0 ? Math.min(total, pInfo.paidAmount) : total;
      verifiedPaidSalesValue += verifiedAmt;
      if (pInfo.hasRefunded) {
        refundedOrReturnedValue += pInfo.refundedAmount;
      }
    } else {
      unpaidOrdersValue += total;
    }
  }

  const netVerifiedRevenue = Math.max(0, verifiedPaidSalesValue - refundedOrReturnedValue);
  const orderValueByStatus = Array.from(statusMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);

  // Customers & Partners
  const registeredCustomers = bundle.users.filter(
    (u) => u.roleCode === 'customer_member' || u.roleCode === 'guest_customer'
  );
  const activePartners = bundle.partners.filter((p) => p.verificationStatus === 'approved');
  const activeDistributors = activePartners.filter((p) => p.partnerTier === 'distributor');
  const activeHubs = activePartners.filter((p) => p.partnerTier === 'dgoinks_hub');
  const activeResellers = activePartners.filter((p) => p.partnerTier === 'reseller');
  const pendingApplications = bundle.applications.filter(
    (a) => a.reviewStatus === 'pending_review' || a.reviewStatus === 'under_review'
  );

  // Inventory
  const totalAvailableStock = bundle.inventoryBalances.reduce(
    (sum, b) => sum + Math.max(0, Number(b.quantityAvailable || 0)),
    0
  );
  const lowStockRows = bundle.inventoryBalances.filter(
    (b) => Number(b.quantityAvailable || 0) <= Number(b.reorderThreshold || 0)
  );

  // Supplier Purchase Orders (excluding draft & cancelled in active count; or total non-cancelled POs)
  const validPos = bundle.purchaseOrders.filter(
    (po) => po.status !== 'draft' && po.status !== 'cancelled' && isTimestampInBiWindow(po.createdAt, window)
  );

  // Active Policies & Recorded Commissions
  const activePolicyIds = new Set(
    bundle.policies.filter((p) => p.policyStatus === 'active' && Boolean(p.approvedByUserId)).map((p) => p.id)
  );
  const recordedCommissionsUnderActivePolicies = bundle.commissions.filter(
    (c) =>
      activePolicyIds.has(c.policyId) &&
      ['pending_review', 'approved', 'credited'].includes(c.status) &&
      isTimestampInBiWindow(c.calculatedAt, window)
  );
  const totalCommissionsAmount = recordedCommissionsUnderActivePolicies.reduce(
    (s, c) => s + Math.max(0, Number(c.commissionAmount || 0)),
    0
  );

  // Ledger-derived Wallet Balances (Strict Ledger Sum across all wallets)
  const ledgerByWallet = new Map<string, Array<{ transactionType: string; amount: number }>>();
  for (const entry of bundle.walletLedger) {
    const list = ledgerByWallet.get(entry.walletId) ?? [];
    list.push({ transactionType: entry.transactionType, amount: entry.amount });
    ledgerByWallet.set(entry.walletId, list);
  }
  let ledgerDerivedWalletTotalAvailable = 0;
  let ledgerDerivedWalletTotalReserved = 0;
  for (const w of bundle.wallets) {
    const derived = deriveWalletBalancesFromLedger(ledgerByWallet.get(w.id) ?? [], 0);
    ledgerDerivedWalletTotalAvailable += derived.availableBalance;
    ledgerDerivedWalletTotalReserved += derived.reservedBalance;
  }

  // Pending settlements
  const pendingSettlements = bundle.settlementBatches.filter((b) =>
    ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING'].includes(b.status)
  );
  const pendingSettlementAmount = pendingSettlements.reduce(
    (s, b) => s + Math.max(0, Number(b.totalAmount || 0)),
    0
  );

  const fmtIdr = (v: number) => formatCurrencyAmount(v, 'IDR') ?? 'Rp 0';

  const kpis: ExecutiveKpiDefinitionItem[] = [
    {
      number: 1,
      key: 'registered_customers',
      labelId: 'Total Pelanggan Terdaftar',
      labelEn: 'Total Registered Customers',
      value: registeredCustomers.length,
      formattedValue: String(registeredCustomers.length),
      unit: 'akun',
      definitionId: 'Jumlah akun pengguna berstatus peran customer_member pada tabel users.',
      definitionEn: 'Count of registered user accounts with customer_member role in users table.',
      formula: 'COUNT(users WHERE role = customer_member)',
      dataSource: 'users + roles',
      dataAvailable: registeredCustomers.length > 0,
      emptyNoteId: 'Belum ada pelanggan terdaftar pada database.',
      emptyNoteEn: 'No registered customers yet.',
      targetSection: 'customers',
    },
    {
      number: 2,
      key: 'active_partners',
      labelId: 'Total Mitra Aktif',
      labelEn: 'Total Active Partners',
      value: activePartners.length,
      formattedValue: String(activePartners.length),
      unit: 'mitra',
      definitionId: 'Jumlah seluruh profil mitra dengan verification_status = approved.',
      definitionEn: 'Count of partner_profiles with verification_status = approved across all tiers.',
      formula: 'COUNT(partner_profiles WHERE verification_status = approved)',
      dataSource: 'partner_profiles',
      dataAvailable: activePartners.length > 0,
      emptyNoteId: 'Belum ada mitra yang disetujui.',
      emptyNoteEn: 'No approved partners yet.',
      targetSection: 'partners',
    },
    {
      number: 3,
      key: 'active_distributors',
      labelId: 'Distributor Aktif',
      labelEn: 'Active Distributors',
      value: activeDistributors.length,
      formattedValue: String(activeDistributors.length),
      unit: 'mitra',
      definitionId: 'Mitra aktif dengan tier distributor dan status disetujui.',
      definitionEn: 'Approved partners with partner_tier = distributor.',
      formula: 'COUNT(partner_profiles WHERE tier = distributor AND approved)',
      dataSource: 'partner_profiles',
      dataAvailable: activeDistributors.length > 0,
      emptyNoteId: 'Data distributor aktif belum tersedia.',
      emptyNoteEn: 'No active distributors recorded.',
      targetSection: 'distributors',
    },
    {
      number: 4,
      key: 'active_hubs',
      labelId: 'DGOINKS Hub Aktif',
      labelEn: 'Active DGOINKS Hubs',
      value: activeHubs.length,
      formattedValue: String(activeHubs.length),
      unit: 'hub',
      definitionId: 'Mitra aktif dengan tier dgoinks_hub dan status disetujui.',
      definitionEn: 'Approved partners with partner_tier = dgoinks_hub.',
      formula: 'COUNT(partner_profiles WHERE tier = dgoinks_hub AND approved)',
      dataSource: 'partner_profiles',
      dataAvailable: activeHubs.length > 0,
      emptyNoteId: 'Data DGOINKS Hub aktif belum tersedia.',
      emptyNoteEn: 'No active DGOINKS Hubs recorded.',
      targetSection: 'hubs',
    },
    {
      number: 5,
      key: 'active_resellers',
      labelId: 'Reseller Aktif',
      labelEn: 'Active Resellers',
      value: activeResellers.length,
      formattedValue: String(activeResellers.length),
      unit: 'reseller',
      definitionId: 'Mitra aktif dengan tier reseller dan status disetujui.',
      definitionEn: 'Approved partners with partner_tier = reseller.',
      formula: 'COUNT(partner_profiles WHERE tier = reseller AND approved)',
      dataSource: 'partner_profiles',
      dataAvailable: activeResellers.length > 0,
      emptyNoteId: 'Data reseller aktif belum tersedia.',
      emptyNoteEn: 'No active resellers recorded.',
      targetSection: 'resellers',
    },
    {
      number: 6,
      key: 'total_products',
      labelId: 'Total Produk Terdaftar',
      labelEn: 'Total Registered Products',
      value: bundle.products.length,
      formattedValue: String(bundle.products.length),
      unit: 'SKU',
      definitionId: 'Seluruh produk yang terdaftar pada tabel products.',
      definitionEn: 'All registered SKUs in products table.',
      formula: 'COUNT(products)',
      dataSource: 'products',
      dataAvailable: bundle.products.length > 0,
      emptyNoteId: 'Belum ada produk terdaftar.',
      emptyNoteEn: 'No products registered yet.',
      targetSection: 'products',
    },
    {
      number: 7,
      key: 'total_orders',
      labelId: 'Total Pesanan',
      labelEn: 'Total Orders',
      value: ordersInWindow.length,
      formattedValue: String(ordersInWindow.length),
      unit: 'pesanan',
      definitionId: 'Jumlah seluruh pesanan pada periode terpilih (mencakup semua status).',
      definitionEn: 'Total orders recorded in selected period across all statuses.',
      formula: 'COUNT(orders IN window)',
      dataSource: 'orders',
      dataAvailable: ordersInWindow.length > 0,
      emptyNoteId: 'Belum ada pesanan pada periode ini.',
      emptyNoteEn: 'No orders in this period.',
      targetSection: 'orders',
    },
    {
      number: 8,
      key: 'verified_paid_orders',
      labelId: 'Pesanan Lunas Terverifikasi',
      labelEn: 'Verified Paid Orders',
      value: verifiedPaidOrdersCount,
      formattedValue: String(verifiedPaidOrdersCount),
      unit: 'pesanan',
      definitionId: 'Pesanan aktif (tidak dibatalkan/retur) yang memiliki pembayaran berstatus paid.',
      definitionEn: 'Non-cancelled/non-returned orders linked to a verified paid payment record.',
      formula: 'COUNT(orders WHERE status NOT IN (cancelled,returned) AND payment = paid)',
      dataSource: 'orders + payments',
      dataAvailable: verifiedPaidOrdersCount > 0,
      emptyNoteId: 'Belum ada pembayaran pesanan terverifikasi.',
      emptyNoteEn: 'No verified paid orders yet.',
      targetSection: 'orders',
    },
    {
      number: 9,
      key: 'order_value_by_status',
      labelId: 'Nilai Pesanan Aktif (Per Status)',
      labelEn: 'Active Order Value (By Status)',
      value: grossActiveOrderValue,
      formattedValue: fmtIdr(grossActiveOrderValue),
      unit: `${orderValueByStatus.length} status`,
      definitionId: 'Total nilai pesanan tidak termasuk batal/retur; rincian tiap status tersedia terpisah.',
      definitionEn: 'Total order value excluding cancelled/returned; per-status breakdown displayed separately.',
      formula: 'SUM(orders.total_amount GROUP BY order_status)',
      dataSource: 'orders',
      dataAvailable: ordersInWindow.length > 0,
      emptyNoteId: 'Nilai pesanan per status belum tersedia.',
      emptyNoteEn: 'No order values recorded.',
      targetSection: 'orders',
    },
    {
      number: 10,
      key: 'verified_sales_value',
      labelId: 'Nilai Penjualan Terverifikasi',
      labelEn: 'Verified Sales Value',
      value: verifiedPaidSalesValue,
      formattedValue: fmtIdr(verifiedPaidSalesValue),
      unit: 'IDR',
      definitionId: 'Total nilai pembayaran terverifikasi lunas untuk pesanan aktif (tidak dicampur piutang/batal).',
      definitionEn: 'Sum of verified paid payments for non-cancelled/non-returned orders.',
      formula: 'SUM(MIN(order.total, payment.amount_paid) WHERE payment = paid AND order active)',
      dataSource: 'orders + payments',
      dataAvailable: verifiedPaidSalesValue > 0,
      emptyNoteId: 'Belum ada penjualan terverifikasi.',
      emptyNoteEn: 'No verified sales value yet.',
      targetSection: 'finance',
    },
    {
      number: 11,
      key: 'total_available_stock',
      labelId: 'Total Stok Tersedia',
      labelEn: 'Total Available Stock',
      value: totalAvailableStock,
      formattedValue: totalAvailableStock.toLocaleString('id-ID'),
      unit: 'unit',
      definitionId: 'Akumulasi quantity_available di seluruh gudang pada tabel inventory_balances.',
      definitionEn: 'Sum of quantity_available across all warehouse inventory_balances rows.',
      formula: 'SUM(inventory_balances.quantity_available)',
      dataSource: 'inventory_balances',
      dataAvailable: bundle.inventoryBalances.length > 0,
      emptyNoteId: 'Saldo stok gudang belum dicatat.',
      emptyNoteEn: 'No inventory balances recorded.',
      targetSection: 'inventory',
    },
    {
      number: 12,
      key: 'low_stock_products',
      labelId: 'Produk Stok Rendah',
      labelEn: 'Low-Stock SKUs',
      value: lowStockRows.length,
      formattedValue: String(lowStockRows.length),
      unit: 'item gudang',
      definitionId: 'Baris persediaan gudang dengan quantity_available <= reorder_threshold.',
      definitionEn: 'Inventory balance entries where quantity_available <= reorder_threshold.',
      formula: 'COUNT(inventory_balances WHERE quantity_available <= reorder_threshold)',
      dataSource: 'inventory_balances',
      dataAvailable: bundle.inventoryBalances.length > 0,
      emptyNoteId: 'Belum ada data ambang batas stok.',
      emptyNoteEn: 'No stock threshold rows recorded.',
      targetSection: 'inventory',
    },
    {
      number: 13,
      key: 'supplier_purchase_transactions',
      labelId: 'Transaksi Pembelian Supplier',
      labelEn: 'Supplier Purchase Transactions',
      value: validPos.length,
      formattedValue: String(validPos.length),
      unit: 'PO aktif',
      definitionId: 'Jumlah Purchase Order ke pemasok yang sah (tidak berstatus draft atau cancelled).',
      definitionEn: 'Count of supplier purchase_orders excluding draft and cancelled orders.',
      formula: 'COUNT(purchase_orders WHERE status NOT IN (draft, cancelled))',
      dataSource: 'purchase_orders',
      dataAvailable: validPos.length > 0,
      emptyNoteId: 'Belum ada transaksi PO supplier.',
      emptyNoteEn: 'No supplier purchase transactions recorded.',
      targetSection: 'purchase_orders',
    },
    {
      number: 14,
      key: 'active_policy_commissions',
      labelId: 'Komisi Kebijakan Aktif',
      labelEn: 'Active-Policy Commissions',
      value: totalCommissionsAmount,
      formattedValue: fmtIdr(totalCommissionsAmount),
      unit: `${recordedCommissionsUnderActivePolicies.length} catatan`,
      definitionId: 'Komisi tercatat yang berasal dari kebijakan berstatus active & disetujui manajemen (Direct Level 1).',
      definitionEn: 'Recorded commissions linked to approved active policies (excluding rejected/cancelled/reversed).',
      formula: 'SUM(commission_records.amount WHERE policy = active AND status IN (pending_review,approved,credited))',
      dataSource: 'commission_records + commission_policies',
      dataAvailable: recordedCommissionsUnderActivePolicies.length > 0,
      emptyNoteId: activePolicyIds.size === 0 ? 'Belum ada kebijakan komisi aktif.' : 'Belum ada catatan komisi pada kebijakan aktif.',
      emptyNoteEn: 'No commissions recorded under active policies.',
      targetSection: 'commissions',
    },
    {
      number: 15,
      key: 'ledger_wallet_balance',
      labelId: 'Saldo Wallet Berbasis Ledger',
      labelEn: 'Ledger-Derived Wallet Balance',
      value: ledgerDerivedWalletTotalAvailable,
      formattedValue: fmtIdr(ledgerDerivedWalletTotalAvailable),
      unit: `cadangan ${fmtIdr(ledgerDerivedWalletTotalReserved)}`,
      definitionId: 'Total saldo tersedia dompet mitra yang dihitung ulang langsung dari entri wallet_ledger.',
      definitionEn: 'Sum of partner wallet available balances strictly recomputed from immutable wallet_ledger entries.',
      formula: 'SUM(CREDIT + RELEASE - DEBIT - RESERVATION - REVERSAL) FROM wallet_ledger',
      dataSource: 'wallet_ledger + partner_wallets',
      dataAvailable: bundle.walletLedger.length > 0,
      emptyNoteId: 'Belum ada mutasi buku besar dompet mitra.',
      emptyNoteEn: 'No wallet ledger entries recorded yet.',
      targetSection: 'partner_wallet',
    },
    {
      number: 16,
      key: 'pending_settlements',
      labelId: 'Settlement Menunggu Proses',
      labelEn: 'Pending Settlements',
      value: pendingSettlements.length,
      formattedValue: `${pendingSettlements.length} (${fmtIdr(pendingSettlementAmount)})`,
      unit: 'batch',
      definitionId: 'Batch pencairan berstatus DRAFT, PENDING_APPROVAL, APPROVED, atau PROCESSING.',
      definitionEn: 'Settlement batches in DRAFT, PENDING_APPROVAL, APPROVED, or PROCESSING.',
      formula: 'COUNT & SUM(settlement_batches WHERE status IN (DRAFT,PENDING_APPROVAL,APPROVED,PROCESSING))',
      dataSource: 'settlement_batches',
      dataAvailable: pendingSettlements.length > 0,
      emptyNoteId: 'Tidak ada batch settlement yang tertunda.',
      emptyNoteEn: 'No pending settlement batches.',
      targetSection: 'settlements',
    },
    {
      number: 17,
      key: 'pending_partner_applications',
      labelId: 'Pengajuan Mitra Menunggu',
      labelEn: 'Pending Partner Applications',
      value: pendingApplications.length,
      formattedValue: String(pendingApplications.length),
      unit: 'pengajuan',
      definitionId: 'Pengajuan kemitraan berstatus pending_review atau under_review.',
      definitionEn: 'Partner applications awaiting review (pending_review or under_review).',
      formula: 'COUNT(partner_applications WHERE review_status IN (pending_review, under_review))',
      dataSource: 'partner_applications',
      dataAvailable: pendingApplications.length > 0,
      emptyNoteId: 'Tidak ada antrean pengajuan kemitraan.',
      emptyNoteEn: 'No pending partner applications.',
      targetSection: 'partners',
    },
  ];

  const dataNotes: string[] = [];
  if (ordersInWindow.length === 0) {
    dataNotes.push('Belum ada transaksi pesanan pada rentang waktu yang dipilih.');
  }
  if (activePolicyIds.size === 0) {
    dataNotes.push('Belum ada kebijakan komisi berstatus aktif yang disetujui manajemen.');
  }
  if (bundle.walletLedger.length === 0) {
    dataNotes.push('Saldo dompet berbasis ledger saat ini bernilai Rp 0 karena belum ada mutasi ledger.');
  }

  return {
    kpis,
    financialSeparation: {
      totalOrderValueAllStatuses,
      grossActiveOrderValue,
      unpaidOrdersValue,
      verifiedPaidSalesValue,
      cancelledOrdersValue,
      refundedOrReturnedValue,
      netVerifiedRevenue,
      currency: 'IDR',
      orderValueByStatus,
    },
    ledgerDerivedWalletTotalAvailable,
    ledgerDerivedWalletTotalReserved,
    activeCommissionPolicyCount: activePolicyIds.size,
    hasSufficientData: ordersInWindow.length > 0 || bundle.users.length > 0 || bundle.products.length > 0,
    dataNotes,
  };
}

// ---------------------------------------------------------------------------
// C. 6 Business Intelligence Pillars
// ---------------------------------------------------------------------------

export interface CustomerAnalyticsResult {
  totalRegisteredCustomers: number;
  newCustomersInPeriod: number;
  activePurchasingCustomers: number;
  repeatCustomersCount: number;
  totalCustomerOrders: number;
  totalVerifiedCustomerSpend: number;
  averageOrderValue: number | null;
  growthByMonth: Array<{ month: string; newCustomers: number; cumulativeCustomers: number }>;
  frequencyDistribution: Array<{ bucket: string; customerCount: number }>;
  segmentation: Array<{ segment: string; count: number; totalSpend: number }>;
  topCustomers: Array<{
    userId: string;
    memberId: string;
    fullName: string;
    ordersCount: number;
    verifiedOrdersCount: number;
    verifiedSpend: number;
    grossSpend: number;
    lastOrderAt: string | null;
  }>;
  dataNote: string | null;
}

export function computeCustomerAnalytics(
  bundle: BiDatasetBundle,
  window: BiDateWindow
): CustomerAnalyticsResult {
  const customerUsers = bundle.users.filter(
    (u) => u.roleCode === 'customer_member' || u.roleCode === 'guest_customer'
  );
  const newCustomersInPeriod = customerUsers.filter((u) =>
    isTimestampInBiWindow(u.createdAt, window)
  ).length;

  const monthCounts = new Map<string, number>();
  for (const u of customerUsers) {
    const mo = toJakartaMonthKey(u.createdAt);
    if (mo) monthCounts.set(mo, (monthCounts.get(mo) ?? 0) + 1);
  }
  const sortedMonths = Array.from(monthCounts.keys()).sort();
  let running = 0;
  const growthByMonth = sortedMonths.map((month) => {
    const cnt = monthCounts.get(month) ?? 0;
    running += cnt;
    return { month, newCustomers: cnt, cumulativeCustomers: running };
  });

  const payMap = deduplicatePaymentsByOrder(bundle.payments);
  const ordersInWindow = bundle.orders.filter(
    (o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'returned' && isTimestampInBiWindow(o.createdAt, window)
  );

  const custOrderStats = new Map<
    string,
    {
      ordersCount: number;
      verifiedOrdersCount: number;
      verifiedSpend: number;
      grossSpend: number;
      lastOrderAt: string | null;
    }
  >();

  let totalVerifiedSpend = 0;
  for (const ord of ordersInWindow) {
    const key = ord.buyerUserId ?? `guest:${ord.guestName ?? ord.orderNumber}`;
    const st = custOrderStats.get(key) ?? {
      ordersCount: 0,
      verifiedOrdersCount: 0,
      verifiedSpend: 0,
      grossSpend: 0,
      lastOrderAt: null,
    };
    const pInfo = payMap.get(ord.id);
    const verAmt = pInfo?.hasPaid
      ? pInfo.paidAmount > 0
        ? Math.min(ord.totalAmount, pInfo.paidAmount)
        : ord.totalAmount
      : 0;
    st.ordersCount += 1;
    st.grossSpend += ord.totalAmount;
    if (pInfo?.hasPaid) {
      st.verifiedOrdersCount += 1;
      st.verifiedSpend += verAmt;
      totalVerifiedSpend += verAmt;
    }
    if (!st.lastOrderAt || ord.createdAt > st.lastOrderAt) {
      st.lastOrderAt = ord.createdAt;
    }
    custOrderStats.set(key, st);
  }

  let freq1 = 0;
  let freq2to3 = 0;
  let freq4Plus = 0;
  let nonBuyerRegistered = 0;
  const userById = new Map(bundle.users.map((u) => [u.id, u]));

  const segMap = new Map<string, { segment: string; count: number; totalSpend: number }>([
    ['Pembeli Berulang (>=2x)', { segment: 'Pembeli Berulang (>=2x)', count: 0, totalSpend: 0 }],
    ['Pembeli Satu Kali (1x)', { segment: 'Pembeli Satu Kali (1x)', count: 0, totalSpend: 0 }],
    ['Pelanggan Terdaftar Belum Transaksi', { segment: 'Pelanggan Terdaftar Belum Transaksi', count: 0, totalSpend: 0 }],
  ]);

  const topCustomers: CustomerAnalyticsResult['topCustomers'] = [];
  for (const u of customerUsers) {
    const st = custOrderStats.get(u.id);
    if (!st || st.ordersCount === 0) {
      nonBuyerRegistered += 1;
      const s = segMap.get('Pelanggan Terdaftar Belum Transaksi')!;
      s.count += 1;
    } else if (st.ordersCount === 1) {
      freq1 += 1;
      const s = segMap.get('Pembeli Satu Kali (1x)')!;
      s.count += 1;
      s.totalSpend += st.verifiedSpend;
    } else {
      if (st.ordersCount <= 3) freq2to3 += 1;
      else freq4Plus += 1;
      const s = segMap.get('Pembeli Berulang (>=2x)')!;
      s.count += 1;
      s.totalSpend += st.verifiedSpend;
    }

    if (st && st.ordersCount > 0) {
      topCustomers.push({
        userId: u.id,
        memberId: u.memberId ?? '-',
        fullName: u.fullName,
        ordersCount: st.ordersCount,
        verifiedOrdersCount: st.verifiedOrdersCount,
        verifiedSpend: st.verifiedSpend,
        grossSpend: st.grossSpend,
        lastOrderAt: st.lastOrderAt,
      });
    }
  }

  // Include guest orders in frequency counts if present
  for (const [key, st] of custOrderStats.entries()) {
    if (!key.startsWith('guest:')) continue;
    if (st.ordersCount === 1) freq1 += 1;
    else if (st.ordersCount <= 3) freq2to3 += 1;
    else freq4Plus += 1;
    if (!userById.has(key)) {
      topCustomers.push({
        userId: key,
        memberId: 'TAMU',
        fullName: key.replace(/^guest:/, ''),
        ordersCount: st.ordersCount,
        verifiedOrdersCount: st.verifiedOrdersCount,
        verifiedSpend: st.verifiedSpend,
        grossSpend: st.grossSpend,
        lastOrderAt: st.lastOrderAt,
      });
    }
  }

  topCustomers.sort((a, b) => b.verifiedSpend - a.verifiedSpend || b.ordersCount - a.ordersCount);

  return {
    totalRegisteredCustomers: customerUsers.length,
    newCustomersInPeriod,
    activePurchasingCustomers: custOrderStats.size,
    repeatCustomersCount: freq2to3 + freq4Plus,
    totalCustomerOrders: ordersInWindow.length,
    totalVerifiedCustomerSpend: totalVerifiedSpend,
    averageOrderValue:
      ordersInWindow.length > 0 ? Math.round(totalVerifiedSpend / Math.max(1, ordersInWindow.filter((o) => payMap.get(o.id)?.hasPaid).length)) : null,
    growthByMonth,
    frequencyDistribution: [
      { bucket: 'Belum Bertransaksi', customerCount: nonBuyerRegistered },
      { bucket: '1x Transaksi', customerCount: freq1 },
      { bucket: '2–3x Transaksi', customerCount: freq2to3 },
      { bucket: '4+x Transaksi', customerCount: freq4Plus },
    ],
    segmentation: Array.from(segMap.values()),
    topCustomers: topCustomers.slice(0, 15),
    dataNote:
      customerUsers.length === 0 && ordersInWindow.length === 0
        ? 'Data pelanggan dan riwayat pembelian belum tersedia.'
        : null,
  };
}

export interface PartnerAnalyticsResult {
  tierCounts: {
    reseller: number;
    dgoinks_hub: number;
    distributor: number;
    strategic_partner: number;
  };
  activePartnersCount: number;
  inactiveOrUnapprovedCount: number;
  applicationStatusBreakdown: Array<{ status: string; count: number }>;
  growthByMonth: Array<{ month: string; newPartners: number }>;
  partnerPerformance: Array<{
    partnerId: string;
    partnerCode: string;
    businessName: string;
    partnerTier: string;
    verificationStatus: string;
    validOrdersCount: number;
    verifiedTransactionValue: number;
    recordedCommissions: number;
    localStockUnits: number;
  }>;
  dataNote: string | null;
}

export function computePartnerAnalytics(
  bundle: BiDatasetBundle,
  window: BiDateWindow
): PartnerAnalyticsResult {
  const approved = bundle.partners.filter((p) => p.verificationStatus === 'approved');
  const inactive = bundle.partners.filter((p) => p.verificationStatus !== 'approved');

  const appCounts = new Map<string, number>();
  for (const app of bundle.applications) {
    if (!isTimestampInBiWindow(app.createdAt, window)) continue;
    appCounts.set(app.reviewStatus, (appCounts.get(app.reviewStatus) ?? 0) + 1);
  }

  const growthMap = new Map<string, number>();
  for (const p of bundle.partners) {
    const mo = toJakartaMonthKey(p.approvedAt ?? p.createdAt);
    if (mo) growthMap.set(mo, (growthMap.get(mo) ?? 0) + 1);
  }

  const payMap = deduplicatePaymentsByOrder(bundle.payments);
  const validOrders = bundle.orders.filter(
    (o) =>
      o.orderStatus !== 'cancelled' &&
      o.orderStatus !== 'returned' &&
      isTimestampInBiWindow(o.createdAt, window)
  );

  // Stock per partner via warehouses or inventory balances
  const stockByPartner = new Map<string, number>();
  for (const b of bundle.inventoryBalances) {
    if (b.partnerProfileId) {
      stockByPartner.set(b.partnerProfileId, (stockByPartner.get(b.partnerProfileId) ?? 0) + b.quantityAvailable);
    }
  }

  // Commissions per partner (active/credited/approved/pending_review)
  const commByPartner = new Map<string, number>();
  for (const c of bundle.commissions) {
    if (!['pending_review', 'approved', 'credited'].includes(c.status)) continue;
    if (!isTimestampInBiWindow(c.calculatedAt, window)) continue;
    commByPartner.set(c.partnerId, (commByPartner.get(c.partnerId) ?? 0) + c.commissionAmount);
  }

  const partnerPerformance = bundle.partners.map((p) => {
    const pOrders = validOrders.filter(
      (o) => o.fulfillmentPartnerId === p.id || o.buyerUserId === p.userId
    );
    let verifiedValue = 0;
    for (const o of pOrders) {
      const pInfo = payMap.get(o.id);
      if (pInfo?.hasPaid) {
        verifiedValue += pInfo.paidAmount > 0 ? Math.min(o.totalAmount, pInfo.paidAmount) : o.totalAmount;
      }
    }
    return {
      partnerId: p.id,
      partnerCode: p.partnerCode,
      businessName: p.businessName,
      partnerTier: p.partnerTier,
      verificationStatus: p.verificationStatus,
      validOrdersCount: pOrders.length,
      verifiedTransactionValue: verifiedValue,
      recordedCommissions: commByPartner.get(p.id) ?? 0,
      localStockUnits: stockByPartner.get(p.id) ?? 0,
    };
  });

  partnerPerformance.sort(
    (a, b) => b.verifiedTransactionValue - a.verifiedTransactionValue || b.validOrdersCount - a.validOrdersCount
  );

  return {
    tierCounts: {
      reseller: approved.filter((p) => p.partnerTier === 'reseller').length,
      dgoinks_hub: approved.filter((p) => p.partnerTier === 'dgoinks_hub').length,
      distributor: approved.filter((p) => p.partnerTier === 'distributor').length,
      strategic_partner: approved.filter((p) => p.partnerTier === 'strategic_partner').length,
    },
    activePartnersCount: approved.length,
    inactiveOrUnapprovedCount: inactive.length,
    applicationStatusBreakdown: Array.from(appCounts.entries()).map(([status, count]) => ({ status, count })),
    growthByMonth: Array.from(growthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, newPartners]) => ({ month, newPartners })),
    partnerPerformance,
    dataNote:
      bundle.partners.length === 0
        ? 'Belum ada data profil mitra yang terdaftar di database.'
        : null,
  };
}

export interface SalesAnalyticsResult {
  totalOrdersCount: number;
  verifiedPaidOrdersCount: number;
  cancelledOrdersCount: number;
  returnedOrdersCount: number;
  grossActiveOrderValue: number;
  verifiedPaidRevenue: number;
  averageOrderValue: number | null;
  cancelledValue: number;
  refundedValue: number;
  seriesByPeriod: Array<{ date: string; ordersCount: number; grossOrderValue: number; verifiedRevenue: number }>;
  byProduct: Array<{ productId: string; productName: string; units: number; orderValue: number; orderCount: number }>;
  byCategory: Array<{ categoryName: string; units: number; orderValue: number }>;
  byChannel: Array<{ channel: string; ordersCount: number; grossValue: number; verifiedRevenue: number }>;
  byCustomerType: Array<{ customerType: string; ordersCount: number; grossValue: number; verifiedRevenue: number }>;
  dataNote: string | null;
}

export function computeSalesAnalytics(
  bundle: BiDatasetBundle,
  window: BiDateWindow
): SalesAnalyticsResult {
  const ordersInWindow = bundle.orders.filter((o) => isTimestampInBiWindow(o.createdAt, window));
  const payMap = deduplicatePaymentsByOrder(bundle.payments);
  const prodMap = new Map(bundle.products.map((p) => [p.id, p]));

  let verifiedPaidOrdersCount = 0;
  let cancelledOrdersCount = 0;
  let returnedOrdersCount = 0;
  let grossActiveOrderValue = 0;
  let verifiedPaidRevenue = 0;
  let cancelledValue = 0;
  let refundedValue = 0;

  const dayMap = new Map<string, { date: string; ordersCount: number; grossOrderValue: number; verifiedRevenue: number }>();
  const channelMap = new Map<string, { channel: string; ordersCount: number; grossValue: number; verifiedRevenue: number }>();
  const custTypeMap = new Map<string, { customerType: string; ordersCount: number; grossValue: number; verifiedRevenue: number }>();
  const activeOrderIds = new Set<string>();

  for (const ord of ordersInWindow) {
    const pInfo = payMap.get(ord.id);
    const total = Math.max(0, Number(ord.totalAmount || 0));
    const day = toJakartaDayKey(ord.createdAt) ?? ord.createdAt.slice(0, 10);

    const dEntry = dayMap.get(day) ?? { date: day, ordersCount: 0, grossOrderValue: 0, verifiedRevenue: 0 };
    dEntry.ordersCount += 1;

    if (ord.orderStatus === 'cancelled') {
      cancelledOrdersCount += 1;
      cancelledValue += total;
      dayMap.set(day, dEntry);
      continue;
    }
    if (ord.orderStatus === 'returned') {
      returnedOrdersCount += 1;
      refundedValue += pInfo?.hasRefunded ? pInfo.refundedAmount : total;
      dayMap.set(day, dEntry);
      continue;
    }

    activeOrderIds.add(ord.id);
    grossActiveOrderValue += total;
    const isPaid = Boolean(pInfo?.hasPaid);
    const verAmt = isPaid
      ? pInfo!.paidAmount > 0
        ? Math.min(total, pInfo!.paidAmount)
        : total
      : 0;
    if (isPaid) {
      verifiedPaidOrdersCount += 1;
      verifiedPaidRevenue += verAmt;
      if (pInfo?.hasRefunded) refundedValue += pInfo.refundedAmount;
    }

    dEntry.grossOrderValue += total;
    dEntry.verifiedRevenue += verAmt;
    dayMap.set(day, dEntry);

    const ch = channelMap.get(ord.orderChannel) ?? {
      channel: ord.orderChannel || 'direct',
      ordersCount: 0,
      grossValue: 0,
      verifiedRevenue: 0,
    };
    ch.ordersCount += 1;
    ch.grossValue += total;
    ch.verifiedRevenue += verAmt;
    channelMap.set(ord.orderChannel, ch);

    const cType = ord.buyerRoleCode ?? (ord.buyerUserId ? 'customer_member' : 'guest_customer');
    const ct = custTypeMap.get(cType) ?? {
      customerType: cType,
      ordersCount: 0,
      grossValue: 0,
      verifiedRevenue: 0,
    };
    ct.ordersCount += 1;
    ct.grossValue += total;
    ct.verifiedRevenue += verAmt;
    custTypeMap.set(cType, ct);
  }

  const byProdMap = new Map<
    string,
    { productId: string; productName: string; units: number; orderValue: number; orderIds: Set<string> }
  >();
  const byCatMap = new Map<string, { categoryName: string; units: number; orderValue: number }>();

  for (const item of bundle.orderItems) {
    if (!activeOrderIds.has(item.orderId)) continue;
    const p = prodMap.get(item.productId);
    const catName = p?.categoryName ?? 'Tanpa Kategori';

    const pe = byProdMap.get(item.productId) ?? {
      productId: item.productId,
      productName: item.productNameSnapshot,
      units: 0,
      orderValue: 0,
      orderIds: new Set<string>(),
    };
    pe.units += item.quantity;
    pe.orderValue += item.lineTotalAmount;
    pe.orderIds.add(item.orderId);
    byProdMap.set(item.productId, pe);

    const ce = byCatMap.get(catName) ?? { categoryName: catName, units: 0, orderValue: 0 };
    ce.units += item.quantity;
    ce.orderValue += item.lineTotalAmount;
    byCatMap.set(catName, ce);
  }

  return {
    totalOrdersCount: ordersInWindow.length,
    verifiedPaidOrdersCount,
    cancelledOrdersCount,
    returnedOrdersCount,
    grossActiveOrderValue,
    verifiedPaidRevenue,
    averageOrderValue:
      verifiedPaidOrdersCount > 0 ? Math.round(verifiedPaidRevenue / verifiedPaidOrdersCount) : null,
    cancelledValue,
    refundedValue,
    seriesByPeriod: Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    byProduct: Array.from(byProdMap.values())
      .map((x) => ({
        productId: x.productId,
        productName: x.productName,
        units: x.units,
        orderValue: x.orderValue,
        orderCount: x.orderIds.size,
      }))
      .sort((a, b) => b.orderValue - a.orderValue),
    byCategory: Array.from(byCatMap.values()).sort((a, b) => b.orderValue - a.orderValue),
    byChannel: Array.from(channelMap.values()).sort((a, b) => b.grossValue - a.grossValue),
    byCustomerType: Array.from(custTypeMap.values()).sort((a, b) => b.grossValue - a.grossValue),
    dataNote:
      ordersInWindow.length === 0
        ? 'Belum ada data pesanan pada periode ini; nilai AOV belum dapat dihitung.'
        : verifiedPaidOrdersCount === 0
          ? 'Ada pesanan tercatat tetapi belum ada pembayaran terverifikasi lunas.'
          : null,
  };
}

export interface ProductAnalyticsResult {
  topOrderedProducts: Array<{
    productId: string;
    sku: string;
    name: string;
    unitsOrdered: number;
    orderFrequency: number;
    transactionValue: number;
  }>;
  slowMovingProducts: Array<{
    productId: string;
    sku: string;
    name: string;
    availableStock: number;
    unitsOrderedInWindow: number;
  }>;
  lowStockProducts: Array<{
    productId: string;
    sku: string;
    name: string;
    warehouseName: string;
    availableStock: number;
    reorderThreshold: number;
  }>;
  procurementNeeds: Array<{
    productId: string;
    sku: string;
    name: string;
    availableStock: number;
    historicalUnitsSold: number;
    avgDailyUnits: number;
    recommendedOrderQty: number | null;
    basisNote: string;
  }>;
  dataNote: string | null;
}

export function computeProductAnalytics(
  bundle: BiDatasetBundle,
  window: BiDateWindow
): ProductAnalyticsResult {
  const activeOrders = bundle.orders.filter(
    (o) =>
      o.orderStatus !== 'cancelled' &&
      o.orderStatus !== 'returned' &&
      isTimestampInBiWindow(o.createdAt, window)
  );
  const activeOrderIds = new Set(activeOrders.map((o) => o.id));

  const agg = new Map<string, { units: number; value: number; orders: Set<string> }>();
  for (const item of bundle.orderItems) {
    if (!activeOrderIds.has(item.orderId)) continue;
    const cur = agg.get(item.productId) ?? { units: 0, value: 0, orders: new Set<string>() };
    cur.units += item.quantity;
    cur.value += item.lineTotalAmount;
    cur.orders.add(item.orderId);
    agg.set(item.productId, cur);
  }

  const stockByProd = new Map<string, number>();
  const lowStockProducts: ProductAnalyticsResult['lowStockProducts'] = [];
  for (const b of bundle.inventoryBalances) {
    stockByProd.set(b.productId, (stockByProd.get(b.productId) ?? 0) + b.quantityAvailable);
    if (b.quantityAvailable <= b.reorderThreshold) {
      lowStockProducts.push({
        productId: b.productId,
        sku: b.productSku ?? '-',
        name: b.productName,
        warehouseName: b.warehouseName,
        availableStock: b.quantityAvailable,
        reorderThreshold: b.reorderThreshold,
      });
    }
  }

  // Span days based strictly on recorded window or span between earliest & latest active order
  let spanDays = 30;
  if (window.startDay && window.endDay) {
    const diff = Math.round(
      (Date.parse(`${window.endDay}T00:00:00Z`) - Date.parse(`${window.startDay}T00:00:00Z`)) /
        (24 * 60 * 60 * 1000)
    );
    spanDays = Math.max(1, diff + 1);
  } else if (activeOrders.length >= 2) {
    const sortedDates = activeOrders.map((o) => o.createdAt).sort();
    const minMs = parseUtcTimestampMs(sortedDates[0]) ?? 0;
    const maxMs = parseUtcTimestampMs(sortedDates[sortedDates.length - 1]) ?? 0;
    spanDays = Math.max(1, Math.ceil((maxMs - minMs) / (24 * 60 * 60 * 1000)) + 1);
  }

  const topOrderedProducts: ProductAnalyticsResult['topOrderedProducts'] = [];
  const slowMovingProducts: ProductAnalyticsResult['slowMovingProducts'] = [];
  const procurementNeeds: ProductAnalyticsResult['procurementNeeds'] = [];

  for (const p of bundle.products) {
    const stat = agg.get(p.id);
    const units = stat?.units ?? 0;
    const avail = stockByProd.get(p.id) ?? 0;

    if (units > 0) {
      topOrderedProducts.push({
        productId: p.id,
        sku: p.sku ?? '-',
        name: p.name,
        unitsOrdered: units,
        orderFrequency: stat?.orders.size ?? 0,
        transactionValue: stat?.value ?? 0,
      });
    } else if (p.status === 'active') {
      slowMovingProducts.push({
        productId: p.id,
        sku: p.sku ?? '-',
        name: p.name,
        availableStock: avail,
        unitsOrderedInWindow: 0,
      });
    }

    if (units > 0) {
      const avgDaily = Number((units / spanDays).toFixed(2));
      const target14Days = Math.ceil(avgDaily * 14);
      const needed = Math.max(0, target14Days - avail);
      procurementNeeds.push({
        productId: p.id,
        sku: p.sku ?? '-',
        name: p.name,
        availableStock: avail,
        historicalUnitsSold: units,
        avgDailyUnits: avgDaily,
        recommendedOrderQty: needed,
        basisNote:
          needed > 0
            ? `Berdasarkan rata-rata historis ${avgDaily} unit/hari (${spanDays} hari) untuk cakupan 14 hari.`
            : `Stok cukup untuk >=14 hari berdasarkan laju historis ${avgDaily} unit/hari.`,
      });
    } else {
      procurementNeeds.push({
        productId: p.id,
        sku: p.sku ?? '-',
        name: p.name,
        availableStock: avail,
        historicalUnitsSold: 0,
        avgDailyUnits: 0,
        recommendedOrderQty: null,
        basisNote: 'Data riwayat penjualan belum mencukupi untuk proyeksi pengadaan.',
      });
    }
  }

  topOrderedProducts.sort((a, b) => b.unitsOrdered - a.unitsOrdered);

  return {
    topOrderedProducts,
    slowMovingProducts,
    lowStockProducts: lowStockProducts.sort((a, b) => a.availableStock - b.availableStock),
    procurementNeeds: procurementNeeds.sort(
      (a, b) => (b.recommendedOrderQty ?? -1) - (a.recommendedOrderQty ?? -1)
    ),
    dataNote:
      bundle.products.length === 0
        ? 'Belum ada data produk di katalog.'
        : activeOrders.length === 0
          ? 'Belum ada riwayat penjualan pada periode ini; rekomendasi pengadaan ditahan.'
          : null,
  };
}

export interface InventoryAnalyticsResult {
  totalAvailable: number;
  totalReserved: number;
  totalIncoming: number;
  totalOutgoing: number;
  stockInUnits: number;
  stockOutUnits: number;
  damagedOrLostUnits: number;
  transferCountsByStatus: Array<{ status: string; count: number }>;
  lowStockAlertsCount: number;
  ledgerReconciliation: Array<{
    productId: string;
    productName: string;
    warehouseId: string;
    warehouseName: string;
    recordedAvailable: number;
    recordedReserved: number;
    recordedOnHand: number;
    ledgerCalculatedNet: number;
    variance: number;
    matched: boolean;
    movementCount: number;
  }>;
  recentMovements: BiInventoryMovementRow[];
  dataNote: string | null;
}

export function computeInventoryAnalytics(
  bundle: BiDatasetBundle,
  window: BiDateWindow
): InventoryAnalyticsResult {
  const totalAvailable = bundle.inventoryBalances.reduce((s, b) => s + b.quantityAvailable, 0);
  const totalReserved = bundle.inventoryBalances.reduce((s, b) => s + b.quantityReserved, 0);
  const totalIncoming = bundle.inventoryBalances.reduce((s, b) => s + b.quantityIncoming, 0);
  const totalOutgoing = bundle.inventoryBalances.reduce((s, b) => s + b.quantityOutgoing, 0);

  let stockInUnits = 0;
  let stockOutUnits = 0;
  let damagedOrLostUnits = 0;

  const movementsInWindow = bundle.inventoryMovements.filter((m) =>
    isTimestampInBiWindow(m.createdAt, window)
  );
  for (const m of movementsInWindow) {
    if (m.quantityDelta > 0) stockInUnits += m.quantityDelta;
    else if (m.quantityDelta < 0) stockOutUnits += Math.abs(m.quantityDelta);
    if (m.movementType === 'damage_expiry') {
      damagedOrLostUnits += Math.abs(m.quantityDelta);
    }
  }

  const tCounts = new Map<string, number>();
  for (const tr of bundle.stockTransfers) {
    if (!isTimestampInBiWindow(tr.createdAt, window)) continue;
    tCounts.set(tr.status, (tCounts.get(tr.status) ?? 0) + 1);
  }

  // Reconcile EVERY inventory_balance row against full historical inventory_movements sum
  const movSumMap = new Map<string, { net: number; count: number }>();
  for (const m of bundle.inventoryMovements) {
    const key = `${m.productId}::${m.warehouseId}`;
    const cur = movSumMap.get(key) ?? { net: 0, count: 0 };
    cur.net += m.quantityDelta;
    cur.count += 1;
    movSumMap.set(key, cur);
  }

  const balSumMap = new Map<
    string,
    {
      productId: string;
      productName: string;
      warehouseId: string;
      warehouseName: string;
      available: number;
      reserved: number;
    }
  >();
  for (const b of bundle.inventoryBalances) {
    const key = `${b.productId}::${b.warehouseId}`;
    const cur = balSumMap.get(key) ?? {
      productId: b.productId,
      productName: b.productName,
      warehouseId: b.warehouseId,
      warehouseName: b.warehouseName,
      available: 0,
      reserved: 0,
    };
    cur.available += b.quantityAvailable;
    cur.reserved += b.quantityReserved;
    balSumMap.set(key, cur);
  }

  const ledgerReconciliation: InventoryAnalyticsResult['ledgerReconciliation'] = [];
  for (const [key, bInfo] of balSumMap.entries()) {
    const mov = movSumMap.get(key) ?? { net: 0, count: 0 };
    const onHand = bInfo.available + bInfo.reserved;
    // Physical warehouse stock (available + reserved) vs immutable ledger movements sum
    const variance = onHand - mov.net;
    ledgerReconciliation.push({
      productId: bInfo.productId,
      productName: bInfo.productName,
      warehouseId: bInfo.warehouseId,
      warehouseName: bInfo.warehouseName,
      recordedAvailable: bInfo.available,
      recordedReserved: bInfo.reserved,
      recordedOnHand: onHand,
      ledgerCalculatedNet: mov.net,
      variance,
      matched: mov.count === 0 ? onHand === 0 : variance === 0,
      movementCount: mov.count,
    });
  }

  return {
    totalAvailable,
    totalReserved,
    totalIncoming,
    totalOutgoing,
    stockInUnits,
    stockOutUnits,
    damagedOrLostUnits,
    transferCountsByStatus: Array.from(tCounts.entries()).map(([status, count]) => ({ status, count })),
    lowStockAlertsCount: bundle.inventoryBalances.filter((b) => b.quantityAvailable <= b.reorderThreshold).length,
    ledgerReconciliation,
    recentMovements: movementsInWindow.slice(0, 30),
    dataNote:
      bundle.inventoryBalances.length === 0 && bundle.inventoryMovements.length === 0
        ? 'Belum ada catatan persediaan dan pergerakan stok di database.'
        : null,
  };
}

export interface CommissionWalletAnalyticsResult {
  directReferralOnlyEnforced: true;
  directReferralCount: number;
  activePoliciesCount: number;
  byStatus: Array<{ status: string; count: number; amount: number }>;
  pendingApprovalAmount: number;
  approvedNotCreditedAmount: number;
  creditedAmount: number;
  cancelledOrReversedAmount: number;
  ledgerDerivedAvailableTotal: number;
  ledgerDerivedReservedTotal: number;
  walletSummaries: Array<{
    walletId: string;
    partnerCode: string;
    partnerName: string;
    partnerTier: string;
    ledgerAvailable: number;
    ledgerReserved: number;
    reportedAvailable: number;
    balanceMatched: boolean;
  }>;
  preparedSettlementsCount: number;
  preparedSettlementsAmount: number;
  reconciledSettlementsCount: number;
  reconciledSettlementsAmount: number;
  recentLedgerHistory: BiWalletLedgerRow[];
  dataNote: string | null;
}

export function computeCommissionWalletAnalytics(
  bundle: BiDatasetBundle,
  window: BiDateWindow
): CommissionWalletAnalyticsResult {
  const activePolicies = bundle.policies.filter((p) => p.policyStatus === 'active' && Boolean(p.approvedByUserId));
  const commsInWindow = bundle.commissions.filter((c) => isTimestampInBiWindow(c.calculatedAt, window));

  const statusAgg = new Map<string, { status: string; count: number; amount: number }>();
  let pendingApprovalAmount = 0;
  let approvedNotCreditedAmount = 0;
  let creditedAmount = 0;
  let cancelledOrReversedAmount = 0;

  for (const c of commsInWindow) {
    const s = statusAgg.get(c.status) ?? { status: c.status, count: 0, amount: 0 };
    s.count += 1;
    s.amount += c.commissionAmount;
    statusAgg.set(c.status, s);

    if (c.status === 'pending_review') pendingApprovalAmount += c.commissionAmount;
    else if (c.status === 'approved') approvedNotCreditedAmount += c.commissionAmount;
    else if (c.status === 'credited') creditedAmount += c.commissionAmount;
    else if (['rejected', 'cancelled', 'reversed'].includes(c.status)) {
      cancelledOrReversedAmount += c.commissionAmount;
    }
  }

  const ledgerByWallet = new Map<string, Array<{ transactionType: string; amount: number }>>();
  for (const entry of bundle.walletLedger) {
    const list = ledgerByWallet.get(entry.walletId) ?? [];
    list.push({ transactionType: entry.transactionType, amount: entry.amount });
    ledgerByWallet.set(entry.walletId, list);
  }

  let ledgerDerivedAvailableTotal = 0;
  let ledgerDerivedReservedTotal = 0;
  const walletSummaries = bundle.wallets.map((w) => {
    const derived = deriveWalletBalancesFromLedger(ledgerByWallet.get(w.id) ?? [], 0);
    ledgerDerivedAvailableTotal += derived.availableBalance;
    ledgerDerivedReservedTotal += derived.reservedBalance;
    return {
      walletId: w.id,
      partnerCode: w.partnerCode,
      partnerName: w.partnerName,
      partnerTier: w.partnerTier,
      ledgerAvailable: derived.availableBalance,
      ledgerReserved: derived.reservedBalance,
      reportedAvailable: w.availableBalance,
      balanceMatched:
        derived.availableBalance === w.availableBalance && derived.reservedBalance === w.reservedBalance,
    };
  });

  const preparedBatches = bundle.settlementBatches.filter((b) =>
    ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING'].includes(b.status)
  );
  const reconciledBatches = bundle.settlementBatches.filter((b) =>
    ['PAID', 'RECONCILED'].includes(b.status)
  );

  return {
    directReferralOnlyEnforced: true,
    directReferralCount: bundle.referralLinks.length,
    activePoliciesCount: activePolicies.length,
    byStatus: Array.from(statusAgg.values()),
    pendingApprovalAmount,
    approvedNotCreditedAmount,
    creditedAmount,
    cancelledOrReversedAmount,
    ledgerDerivedAvailableTotal,
    ledgerDerivedReservedTotal,
    walletSummaries,
    preparedSettlementsCount: preparedBatches.length,
    preparedSettlementsAmount: preparedBatches.reduce((s, b) => s + b.totalAmount, 0),
    reconciledSettlementsCount: reconciledBatches.length,
    reconciledSettlementsAmount: reconciledBatches.reduce((s, b) => s + b.totalAmount, 0),
    recentLedgerHistory: bundle.walletLedger
      .filter((e) => isTimestampInBiWindow(e.createdAt, window))
      .slice(0, 25),
    dataNote:
      activePolicies.length === 0
        ? 'Belum ada kebijakan komisi aktif; seluruh komisi berjalan pada mode persiapan & Direct Referral Level 1.'
        : null,
  };
}

// ---------------------------------------------------------------------------
// E. Automated Financial Reconciliation Engine (10 Discrepancy Checks)
// ---------------------------------------------------------------------------

export const DISCREPANCY_TYPES = [
  'order_without_payment',
  'orphan_payment',
  'payment_amount_mismatch',
  'unverified_payment',
  'commission_policy_mismatch',
  'commission_missing_source',
  'commission_wallet_mismatch',
  'unreconciled_settlement',
  'duplicate_transaction',
  'settlement_amount_mismatch',
  'matched_verification',
] as const;
export type DiscrepancyType = (typeof DISCREPANCY_TYPES)[number];

export const INSPECTION_STATUSES = [
  'MATCHED',
  'UNMATCHED',
  'DISCREPANCY',
  'UNDER_REVIEW',
  'RESOLVED',
] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export interface DetectedReconciliationFinding {
  referenceType: 'order' | 'payment' | 'commission' | 'wallet_ledger' | 'settlement_batch' | 'settlement_item' | 'system';
  referenceId: string | null;
  referenceNumber: string;
  discrepancyType: DiscrepancyType;
  discrepancyLabel: string;
  severity: 'info' | 'warning' | 'critical';
  nominalAmount: number | null;
  currency: string;
  transactionDate: string | null;
  inspectionStatus: InspectionStatus;
  dataSource: string;
  relatedOrderId?: string | null;
  relatedPaymentId?: string | null;
  relatedCommissionId?: string | null;
  relatedWalletId?: string | null;
  relatedBatchId?: string | null;
  details: Record<string, unknown>;
}

export function detectReconciliationDiscrepancies(bundle: BiDatasetBundle): {
  findings: DetectedReconciliationFinding[];
  matchedCount: number;
  unmatchedCount: number;
  discrepancyCount: number;
  totalCheckedEntities: number;
} {
  const findings: DetectedReconciliationFinding[] = [];
  const orderById = new Map(bundle.orders.map((o) => [o.id, o]));
  const partnerById = new Map(bundle.partners.map((p) => [p.id, p]));
  const policyById = new Map(bundle.policies.map((p) => [p.id, p]));
  const referralSet = new Set(
    bundle.referralLinks.map((r) => `${r.referrerUserId}:${r.referredUserId}`)
  );

  const paymentsByOrderId = new Map<string, BiPaymentRow[]>();
  for (const p of bundle.payments) {
    const list = paymentsByOrderId.get(p.orderId) ?? [];
    list.push(p);
    paymentsByOrderId.set(p.orderId, list);
  }

  // 1, 3, 4, 9: Check Orders <-> Payments
  let matchedOrders = 0;
  for (const ord of bundle.orders) {
    const pRows = paymentsByOrderId.get(ord.id) ?? [];
    if (ord.orderStatus === 'cancelled') continue;

    if (pRows.length === 0) {
      // 1. Pesanan tanpa catatan pembayaran
      findings.push({
        referenceType: 'order',
        referenceId: ord.id,
        referenceNumber: ord.orderNumber,
        discrepancyType: 'order_without_payment',
        discrepancyLabel: 'Pesanan tanpa catatan pembayaran',
        severity: 'warning',
        nominalAmount: ord.totalAmount,
        currency: ord.currency,
        transactionDate: ord.createdAt,
        inspectionStatus: 'UNMATCHED',
        dataSource: 'orders -> payments',
        relatedOrderId: ord.id,
        details: { orderStatus: ord.orderStatus, totalAmount: ord.totalAmount },
      });
      continue;
    }

    const paidRows = pRows.filter((p) => p.paymentStatus === 'paid');
    if (paidRows.length > 1) {
      // 9. Potensi transaksi ganda (duplicate verified payments on same order)
      findings.push({
        referenceType: 'order',
        referenceId: ord.id,
        referenceNumber: ord.orderNumber,
        discrepancyType: 'duplicate_transaction',
        discrepancyLabel: 'Potensi transaksi pembayaran ganda pada pesanan',
        severity: 'critical',
        nominalAmount: paidRows.reduce((s, p) => s + p.amountPaid, 0),
        currency: ord.currency,
        transactionDate: paidRows[0].paidAt ?? paidRows[0].createdAt,
        inspectionStatus: 'DISCREPANCY',
        dataSource: 'payments (duplicate paid)',
        relatedOrderId: ord.id,
        relatedPaymentId: paidRows[0].id,
        details: { paidRecordCount: paidRows.length, paymentIds: paidRows.map((p) => p.id) },
      });
    }

    if (paidRows.length === 0) {
      // 4. Pembayaran belum terverifikasi
      const latestPay = pRows[0];
      findings.push({
        referenceType: 'payment',
        referenceId: latestPay.id,
        referenceNumber: ord.orderNumber,
        discrepancyType: 'unverified_payment',
        discrepancyLabel: `Pembayaran belum terverifikasi (${latestPay.paymentStatus})`,
        severity: 'warning',
        nominalAmount: ord.totalAmount,
        currency: ord.currency,
        transactionDate: latestPay.createdAt,
        inspectionStatus: 'UNMATCHED',
        dataSource: 'payments + orders',
        relatedOrderId: ord.id,
        relatedPaymentId: latestPay.id,
        details: { paymentStatus: latestPay.paymentStatus, paymentRef: latestPay.paymentReference },
      });
    } else {
      const paidTotal = paidRows.reduce((s, p) => s + Math.max(0, p.amountPaid), 0);
      if (paidTotal !== ord.totalAmount) {
        // 3. Ketidaksesuaian nominal pembayaran
        findings.push({
          referenceType: 'payment',
          referenceId: paidRows[0].id,
          referenceNumber: ord.orderNumber,
          discrepancyType: 'payment_amount_mismatch',
          discrepancyLabel: 'Ketidaksesuaian nominal pembayaran vs total pesanan',
          severity: 'critical',
          nominalAmount: Math.abs(paidTotal - ord.totalAmount),
          currency: ord.currency,
          transactionDate: paidRows[0].paidAt ?? ord.createdAt,
          inspectionStatus: 'DISCREPANCY',
          dataSource: 'orders <-> payments',
          relatedOrderId: ord.id,
          relatedPaymentId: paidRows[0].id,
          details: { orderTotal: ord.totalAmount, paidTotal, variance: paidTotal - ord.totalAmount },
        });
      } else {
        matchedOrders += 1;
      }
    }
  }

  // 2. Pembayaran tanpa pesanan yang terhubung (Orphan payment)
  for (const pay of bundle.payments) {
    if (!orderById.has(pay.orderId)) {
      findings.push({
        referenceType: 'payment',
        referenceId: pay.id,
        referenceNumber: pay.paymentReference ?? pay.id,
        discrepancyType: 'orphan_payment',
        discrepancyLabel: 'Pembayaran tanpa pesanan yang terhubung',
        severity: 'critical',
        nominalAmount: pay.amountPaid,
        currency: pay.currency,
        transactionDate: pay.paidAt ?? pay.createdAt,
        inspectionStatus: 'UNMATCHED',
        dataSource: 'payments -> orders',
        relatedPaymentId: pay.id,
        details: { missingOrderId: pay.orderId },
      });
    }
  }

  // 5, 6, 7, 9: Check Commissions <-> Orders, Policies, Wallet Ledger
  const ledgerByCommissionId = new Map<string, BiWalletLedgerRow[]>();
  for (const l of bundle.walletLedger) {
    if (l.referenceType === 'commission' && l.referenceId) {
      const list = ledgerByCommissionId.get(l.referenceId) ?? [];
      list.push(l);
      ledgerByCommissionId.set(l.referenceId, list);
    }
  }

  const dupCommTracker = new Map<string, BiCommissionRow[]>();
  for (const comm of bundle.commissions) {
    if (!['rejected', 'cancelled', 'reversed'].includes(comm.status)) {
      const k = `${comm.sourceOrderId}::${comm.partnerId}`;
      const arr = dupCommTracker.get(k) ?? [];
      arr.push(comm);
      dupCommTracker.set(k, arr);
    }

    const srcOrder = orderById.get(comm.sourceOrderId);
    const pRows = srcOrder ? paymentsByOrderId.get(srcOrder.id) ?? [] : [];
    const hasPaidPayment = pRows.some((p) => p.paymentStatus === 'paid');

    // 6. Komisi tanpa transaksi sumber yang valid
    if (
      !srcOrder ||
      srcOrder.orderStatus === 'cancelled' ||
      srcOrder.orderStatus === 'returned' ||
      !hasPaidPayment
    ) {
      findings.push({
        referenceType: 'commission',
        referenceId: comm.id,
        referenceNumber: comm.commissionNumber,
        discrepancyType: 'commission_missing_source',
        discrepancyLabel: 'Komisi tanpa transaksi sumber yang valid atau lunas',
        severity: 'critical',
        nominalAmount: comm.commissionAmount,
        currency: comm.currency,
        transactionDate: comm.calculatedAt,
        inspectionStatus: 'DISCREPANCY',
        dataSource: 'commission_records -> orders + payments',
        relatedCommissionId: comm.id,
        relatedOrderId: comm.sourceOrderId,
        details: {
          orderExists: Boolean(srcOrder),
          orderStatus: srcOrder?.orderStatus ?? null,
          hasPaidPayment,
        },
      });
      continue;
    }

    // 5. Komisi tidak sesuai kebijakan aktif
    const policy = policyById.get(comm.policyId) ?? null;
    const partner = partnerById.get(comm.partnerId);
    if (!['rejected', 'cancelled', 'reversed'].includes(comm.status)) {
      const hasDirectRef = Boolean(
        srcOrder.buyerUserId &&
          partner &&
          referralSet.has(`${partner.userId}:${srcOrder.buyerUserId}`)
      );
      const decision = computeCommissionForTransaction({
        orderId: srcOrder.id,
        orderNumber: srcOrder.orderNumber,
        orderStatus: srcOrder.orderStatus,
        paymentStatus: 'paid',
        orderSubtotalAmount: srcOrder.subtotalAmount,
        orderShippingAmount: srcOrder.shippingCostAmount,
        orderDiscountAmount: srcOrder.discountAmount,
        orderTotalAmount: srcOrder.totalAmount,
        orderCreatedAt: srcOrder.createdAt,
        buyerUserId: srcOrder.buyerUserId,
        partnerId: comm.partnerId,
        partnerUserId: comm.partnerUserId,
        partnerTier: comm.partnerTier,
        partnerVerificationStatus: partner?.verificationStatus ?? 'pending',
        hasDirectReferralLink: hasDirectRef,
        isPartnerFulfillment: srcOrder.fulfillmentPartnerId === comm.partnerId,
        isPartnerOwnOrder: srcOrder.buyerUserId === comm.partnerUserId,
        policy,
      });

      if (!decision.eligible || decision.commissionAmount !== comm.commissionAmount) {
        findings.push({
          referenceType: 'commission',
          referenceId: comm.id,
          referenceNumber: comm.commissionNumber,
          discrepancyType: 'commission_policy_mismatch',
          discrepancyLabel: 'Komisi tidak sesuai kebijakan aktif yang berlaku',
          severity: 'critical',
          nominalAmount: Math.abs(comm.commissionAmount - decision.commissionAmount),
          currency: comm.currency,
          transactionDate: comm.calculatedAt,
          inspectionStatus: 'DISCREPANCY',
          dataSource: 'commission_records <-> commission_policies',
          relatedCommissionId: comm.id,
          relatedOrderId: comm.sourceOrderId,
          details: {
            recordedAmount: comm.commissionAmount,
            expectedAmount: decision.commissionAmount,
            policyReason: decision.reason,
          },
        });
      }
    }

    // 7. Selisih komisi terhadap wallet ledger
    if (comm.status === 'credited') {
      const ledgerMatches = (ledgerByCommissionId.get(comm.id) ?? []).filter(
        (l) => l.transactionType === 'COMMISSION_CREDIT'
      );
      const creditedLedgerSum = ledgerMatches.reduce((s, l) => s + l.amount, 0);
      if (ledgerMatches.length === 0 || creditedLedgerSum !== comm.commissionAmount) {
        findings.push({
          referenceType: 'commission',
          referenceId: comm.id,
          referenceNumber: comm.commissionNumber,
          discrepancyType: 'commission_wallet_mismatch',
          discrepancyLabel: 'Selisih komisi dikreditkan terhadap entri wallet ledger',
          severity: 'critical',
          nominalAmount: Math.abs(comm.commissionAmount - creditedLedgerSum),
          currency: comm.currency,
          transactionDate: comm.calculatedAt,
          inspectionStatus: 'DISCREPANCY',
          dataSource: 'commission_records <-> wallet_ledger',
          relatedCommissionId: comm.id,
          details: {
            commissionAmount: comm.commissionAmount,
            ledgerCreditedAmount: creditedLedgerSum,
          },
        });
      }
    }
  }

  // 9b. Duplicate active commissions for same (order, partner)
  for (const [, list] of dupCommTracker.entries()) {
    if (list.length > 1) {
      findings.push({
        referenceType: 'commission',
        referenceId: list[0].id,
        referenceNumber: list[0].commissionNumber,
        discrepancyType: 'duplicate_transaction',
        discrepancyLabel: 'Potensi pencatatan komisi ganda untuk pesanan & mitra yang sama',
        severity: 'critical',
        nominalAmount: list.reduce((s, c) => s + c.commissionAmount, 0),
        currency: list[0].currency,
        transactionDate: list[0].calculatedAt,
        inspectionStatus: 'DISCREPANCY',
        dataSource: 'commission_records',
        relatedCommissionId: list[0].id,
        relatedOrderId: list[0].sourceOrderId,
        details: { duplicateCommissionNumbers: list.map((c) => c.commissionNumber) },
      });
    }
  }

  // 7b. Wallet cached balance vs ledger sum check
  const ledgerByWallet = new Map<string, BiWalletLedgerRow[]>();
  for (const l of bundle.walletLedger) {
    const arr = ledgerByWallet.get(l.walletId) ?? [];
    arr.push(l);
    ledgerByWallet.set(l.walletId, arr);
  }
  for (const w of bundle.wallets) {
    const derived = deriveWalletBalancesFromLedger(ledgerByWallet.get(w.id) ?? [], 0);
    const diff =
      Math.abs(w.availableBalance - derived.availableBalance) +
      Math.abs(w.reservedBalance - derived.reservedBalance);
    if (diff > 0 || derived.negativeBalanceAnomaly) {
      findings.push({
        referenceType: 'wallet_ledger',
        referenceId: w.id,
        referenceNumber: w.partnerCode,
        discrepancyType: 'commission_wallet_mismatch',
        discrepancyLabel: 'Selisih saldo dompet mitra terhadap perhitungan wallet ledger',
        severity: 'critical',
        nominalAmount: diff,
        currency: 'IDR',
        transactionDate: null,
        inspectionStatus: 'DISCREPANCY',
        dataSource: 'partner_wallets <-> wallet_ledger',
        relatedWalletId: w.id,
        details: {
          reportedAvailable: w.availableBalance,
          ledgerAvailable: derived.availableBalance,
          reportedReserved: w.reservedBalance,
          ledgerReserved: derived.reservedBalance,
          negativeAnomaly: derived.negativeBalanceAnomaly,
        },
      });
    }
  }

  // 8 & 10. Settlement batches <-> Settlement items & Ledger
  const itemsByBatchId = new Map<string, BiSettlementItemRow[]>();
  for (const it of bundle.settlementItems) {
    const arr = itemsByBatchId.get(it.batchId) ?? [];
    arr.push(it);
    itemsByBatchId.set(it.batchId, arr);
  }
  for (const batch of bundle.settlementBatches) {
    const bItems = itemsByBatchId.get(batch.id) ?? [];
    const itemsSum = bItems.reduce((s, it) => s + Math.max(0, it.amount), 0);

    if (bItems.length > 0 && itemsSum !== batch.totalAmount) {
      // 10. Ketidaksesuaian nilai settlement
      findings.push({
        referenceType: 'settlement_batch',
        referenceId: batch.id,
        referenceNumber: batch.batchNumber,
        discrepancyType: 'settlement_amount_mismatch',
        discrepancyLabel: 'Ketidaksesuaian total batch settlement terhadap rincian item',
        severity: 'critical',
        nominalAmount: Math.abs(batch.totalAmount - itemsSum),
        currency: batch.currency,
        transactionDate: batch.createdAt,
        inspectionStatus: 'DISCREPANCY',
        dataSource: 'settlement_batches <-> settlement_items',
        relatedBatchId: batch.id,
        details: { batchTotal: batch.totalAmount, itemsSum, itemCount: bItems.length },
      });
    }

    if (batch.status === 'PAID' || batch.status === 'PROCESSING') {
      // 8. Settlement yang belum direkonsiliasi
      findings.push({
        referenceType: 'settlement_batch',
        referenceId: batch.id,
        referenceNumber: batch.batchNumber,
        discrepancyType: 'unreconciled_settlement',
        discrepancyLabel: `Batch settlement berstatus ${batch.status} belum direkonsiliasi`,
        severity: 'warning',
        nominalAmount: batch.totalAmount,
        currency: batch.currency,
        transactionDate: batch.paidAt ?? batch.createdAt,
        inspectionStatus: 'UNMATCHED',
        dataSource: 'settlement_batches',
        relatedBatchId: batch.id,
        details: { batchStatus: batch.status, externalReference: batch.externalReference },
      });
    }
  }

  // Always add an executive verification anchor if entities checked are completely matched
  const discrepancyCount = findings.filter((f) => f.inspectionStatus === 'DISCREPANCY').length;
  const unmatchedCount = findings.filter((f) => f.inspectionStatus === 'UNMATCHED').length;
  const totalCheckedEntities =
    bundle.orders.length +
    bundle.payments.length +
    bundle.commissions.length +
    bundle.wallets.length +
    bundle.settlementBatches.length;

  if (matchedOrders > 0 && discrepancyCount === 0 && unmatchedCount === 0) {
    findings.push({
      referenceType: 'system',
      referenceId: null,
      referenceNumber: `VER-${new Date().toISOString().slice(0, 10)}`,
      discrepancyType: 'matched_verification',
      discrepancyLabel: `Seluruh ${matchedOrders} pesanan terverifikasi & buku besar cocok (0 selisih)`,
      severity: 'info',
      nominalAmount: 0,
      currency: 'IDR',
      transactionDate: new Date().toISOString(),
      inspectionStatus: 'MATCHED',
      dataSource: 'orders + payments + commission_records + wallet_ledger + settlement_batches',
      details: { matchedOrders, totalCheckedEntities },
    });
  }

  return {
    findings,
    matchedCount: matchedOrders,
    unmatchedCount,
    discrepancyCount,
    totalCheckedEntities,
  };
}

// ---------------------------------------------------------------------------
// D. 17 Advanced Reports + 13 Multi-Filter Engine + Role Scoping
// ---------------------------------------------------------------------------

export const ADVANCED_REPORT_KEYS = [
  'customers',
  'partners',
  'distributors',
  'hubs',
  'resellers',
  'products',
  'orders',
  'sales',
  'payments',
  'inventory',
  'supplier_purchases',
  'movements',
  'commissions',
  'wallets',
  'settlements',
  'admin_activity',
  'system_audit',
] as const;
export type AdvancedReportKey = (typeof ADVANCED_REPORT_KEYS)[number];

export interface ReportFilterParams {
  reportType: string;
  q?: string;
  dateFrom?: string;
  dateTo?: string;
  month?: string;
  year?: string;
  status?: string;
  categoryId?: string;
  productId?: string;
  customerType?: string;
  partnerTier?: string;
  distributorId?: string;
  hubId?: string;
  resellerId?: string;
  warehouseId?: string;
  supplierId?: string;
}

export interface RoleDataScope {
  level: 'enterprise_all' | 'partner_scoped' | 'customer_own';
  userId: string;
  roleCode: string;
  partnerId?: string | null;
  partnerTier?: string | null;
}

export interface AdvancedReportDataset {
  reportType: AdvancedReportKey;
  title: string;
  periodLabel: string;
  generatedAtWib: string;
  appliedFiltersSummary: string;
  dataSource: string;
  creatorIdentity: string;
  summaryItems: Array<{ label: string; value: string }>;
  headers: string[];
  rows: Array<Array<string | number | boolean | null>>;
  totalsRow: Array<string | number | null>;
  dataNote: string | null;
}

export interface ExtraReportTables {
  warehouses: Array<{ id: string; code: string; name: string; partnerProfileId: string | null; warehouseType: string }>;
  suppliers: Array<{ id: string; code: string; name: string }>;
  categories: Array<{ id: string; name: string }>;
  goodsReceipts: Array<{ id: string; receiptNumber: string; purchaseOrderId: string; warehouseId: string; receivedAt: string }>;
  adminLogs: Array<{
    id: string;
    actorUserId: string | null;
    actorEmail: string | null;
    actorRole: string | null;
    action: string;
    targetTable: string;
    targetId: string | null;
    createdAt: string;
  }>;
  financialAuditLogs: Array<{
    id: string;
    actorUserId: string | null;
    actorEmail: string | null;
    actorRole: string | null;
    eventType: string;
    action: string;
    targetTable: string;
    targetId: string | null;
    amount: number | null;
    createdAt: string;
  }>;
}

const REPORT_TITLES_ID: Record<AdvancedReportKey, string> = {
  customers: 'Laporan Pelanggan',
  partners: 'Laporan Mitra Ekosistem',
  distributors: 'Laporan Distributor Regional',
  hubs: 'Laporan DGOINKS Hub',
  resellers: 'Laporan Reseller',
  products: 'Laporan Katalog Produk',
  orders: 'Laporan Pesanan Pelanggan',
  sales: 'Laporan Penjualan Terverifikasi',
  payments: 'Laporan Pembayaran & Verifikasi',
  inventory: 'Laporan Saldo Persediaan',
  supplier_purchases: 'Laporan Pembelian ke Pemasok (PO)',
  movements: 'Laporan Pergerakan Stok (Ledger)',
  commissions: 'Laporan Komisi Mitra',
  wallets: 'Laporan Dompet Mitra (Ledger)',
  settlements: 'Laporan Settlement & Pencairan',
  admin_activity: 'Laporan Aktivitas Admin',
  system_audit: 'Laporan Audit Sistem & Keuangan',
};

export function resolveRoleDataScope(params: {
  userId: string;
  roleCode: string;
  secondaryRoles?: string[];
  partnerId?: string | null;
  partnerTier?: string | null;
}): RoleDataScope {
  const enterpriseRoles = new Set([
    'super_admin',
    'admin',
    'ceo',
    'director',
    'finance_officer',
    'reporting_officer',
    'inventory_manager',
    'warehouse_manager',
    'procurement_officer',
    'order_manager',
  ]);
  const allRoles = [params.roleCode, ...(params.secondaryRoles ?? [])];
  if (allRoles.some((r) => enterpriseRoles.has(r))) {
    return { level: 'enterprise_all', userId: params.userId, roleCode: params.roleCode };
  }
  if (
    params.partnerId &&
    ['distributor', 'dgoinks_hub', 'reseller', 'strategic_partner'].includes(params.roleCode)
  ) {
    return {
      level: 'partner_scoped',
      userId: params.userId,
      roleCode: params.roleCode,
      partnerId: params.partnerId,
      partnerTier: params.partnerTier,
    };
  }
  return {
    level: 'customer_own',
    userId: params.userId,
    roleCode: params.roleCode,
  };
}

export function buildAdvancedReportDataset(params: {
  bundle: BiDatasetBundle;
  extra: ExtraReportTables;
  filters: ReportFilterParams;
  scope: RoleDataScope;
  creatorIdentity: string;
  nowDate?: Date;
}): AdvancedReportDataset {
  const { bundle, extra, filters, scope, creatorIdentity } = params;
  const rawType = String(filters.reportType ?? 'sales').trim();
  const reportType: AdvancedReportKey = ADVANCED_REPORT_KEYS.includes(rawType as AdvancedReportKey)
    ? (rawType as AdvancedReportKey)
    : 'sales';

  const window = resolveBiDateWindow({
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    month: filters.month,
    year: filters.year,
    nowDate: params.nowDate,
  });

  const q = (filters.q ?? '').trim().toLowerCase();
  const statusFilter = (filters.status ?? '').trim().toLowerCase();
  const partnerScopeId = scope.level === 'partner_scoped' ? scope.partnerId ?? null : null;
  const scopedWarehouseIds = partnerScopeId
    ? new Set(extra.warehouses.filter((w) => w.partnerProfileId === partnerScopeId).map((w) => w.id))
    : null;

  const targetPartnerFilterId =
    filters.distributorId || filters.hubId || filters.resellerId || '';

  const filterList: string[] = [];
  if (q) filterList.push(`Cari="${filters.q}"`);
  if (statusFilter) filterList.push(`Status=${filters.status}`);
  if (filters.categoryId) filterList.push(`Kategori=${filters.categoryId}`);
  if (filters.productId) filterList.push(`Produk=${filters.productId}`);
  if (filters.customerType) filterList.push(`TipePelanggan=${filters.customerType}`);
  if (filters.partnerTier) filterList.push(`KategoriMitra=${filters.partnerTier}`);
  if (filters.distributorId) filterList.push(`Distributor=${filters.distributorId}`);
  if (filters.hubId) filterList.push(`Hub=${filters.hubId}`);
  if (filters.resellerId) filterList.push(`Reseller=${filters.resellerId}`);
  if (filters.warehouseId) filterList.push(`Gudang=${filters.warehouseId}`);
  if (filters.supplierId) filterList.push(`Pemasok=${filters.supplierId}`);
  if (scope.level !== 'enterprise_all') filterList.push(`Scope=${scope.roleCode}`);

  const generatedAtWib = formatJakartaDateTime(params.nowDate ?? new Date());
  const payMap = deduplicatePaymentsByOrder(bundle.payments);
  const orderById = new Map(bundle.orders.map((o) => [o.id, o]));
  const itemsByOrder = new Map<string, BiOrderItemRow[]>();
  for (const it of bundle.orderItems) {
    const arr = itemsByOrder.get(it.orderId) ?? [];
    arr.push(it);
    itemsByOrder.set(it.orderId, arr);
  }
  const prodById = new Map(bundle.products.map((p) => [p.id, p]));

  const isOrderScopedVisible = (o: BiOrderRow): boolean => {
    if (scope.level === 'customer_own') return o.buyerUserId === scope.userId;
    if (scope.level === 'partner_scoped') {
      return o.buyerUserId === scope.userId || o.fulfillmentPartnerId === scope.partnerId;
    }
    return true;
  };

  let headers: string[] = [];
  let rows: Array<Array<string | number | boolean | null>> = [];
  let totalsRow: Array<string | number | null> = [];
  let summaryItems: Array<{ label: string; value: string }> = [];
  let dataSource = 'Turso DB';
  let dataNote: string | null = null;

  if (reportType === 'customers') {
    dataSource = 'users + roles + orders';
    const visibleUsers = bundle.users.filter((u) => {
      if (scope.level === 'customer_own') return u.id === scope.userId;
      if (scope.level === 'partner_scoped') return u.id === scope.userId;
      return true;
    });
    const filtered = visibleUsers.filter((u) => {
      if (!isTimestampInBiWindow(u.createdAt, window)) return false;
      if (statusFilter && u.accountStatus.toLowerCase() !== statusFilter) return false;
      if (filters.customerType && u.roleCode !== filters.customerType) return false;
      if (q && !`${u.memberId ?? ''} ${u.fullName} ${u.email}`.toLowerCase().includes(q)) return false;
      return true;
    });
    headers = ['Member ID', 'Nama Lengkap', 'Email', 'WhatsApp', 'Peran', 'Status', 'Referral', 'Terdaftar (WIB)'];
    rows = filtered.map((u) => [
      u.memberId ?? '-',
      u.fullName,
      u.email,
      u.phoneWhatsapp ?? '-',
      u.roleCode,
      u.accountStatus,
      u.referredByMemberId ?? '-',
      formatJakartaDateTime(u.createdAt),
    ]);
    summaryItems = [{ label: 'Total Akun', value: String(rows.length) }];
    totalsRow = ['TOTAL', `${rows.length} akun`, '', '', '', '', '', ''];
  } else if (
    reportType === 'partners' ||
    reportType === 'distributors' ||
    reportType === 'hubs' ||
    reportType === 'resellers'
  ) {
    dataSource = 'partner_profiles';
    const forcedTier =
      reportType === 'distributors'
        ? 'distributor'
        : reportType === 'hubs'
          ? 'dgoinks_hub'
          : reportType === 'resellers'
            ? 'reseller'
            : filters.partnerTier || '';

    const filtered = bundle.partners.filter((p) => {
      if (scope.level === 'customer_own') return false;
      if (scope.level === 'partner_scoped' && p.id !== scope.partnerId) return false;
      if (forcedTier && p.partnerTier !== forcedTier) return false;
      if (targetPartnerFilterId && p.id !== targetPartnerFilterId) return false;
      if (!isTimestampInBiWindow(p.createdAt, window)) return false;
      if (statusFilter && p.verificationStatus.toLowerCase() !== statusFilter) return false;
      if (
        q &&
        !`${p.partnerCode} ${p.businessName} ${p.cityProvince} ${p.contactPerson}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    headers = ['Kode Mitra', 'Kategori', 'Nama Usaha', 'Kontak', 'Telepon', 'Kota/Provinsi', 'Status', 'Tampil Publik', 'Terdaftar (WIB)'];
    rows = filtered.map((p) => [
      p.partnerCode,
      p.partnerTier,
      p.businessName,
      p.contactPerson,
      p.phoneWhatsapp,
      p.cityProvince,
      p.verificationStatus,
      p.isPublicListed ? 'Ya' : 'Tidak',
      formatJakartaDateTime(p.createdAt),
    ]);
    summaryItems = [
      { label: 'Total Mitra', value: String(rows.length) },
      { label: 'Disetujui', value: String(filtered.filter((p) => p.verificationStatus === 'approved').length) },
    ];
    totalsRow = ['TOTAL', `${rows.length} mitra`, '', '', '', '', '', '', ''];
  } else if (reportType === 'products') {
    dataSource = 'products + product_categories';
    const filtered = bundle.products.filter((p) => {
      if (!isTimestampInBiWindow(p.createdAt, window)) return false;
      if (statusFilter && p.status.toLowerCase() !== statusFilter) return false;
      if (filters.categoryId && p.categoryId !== filters.categoryId) return false;
      if (filters.productId && p.id !== filters.productId) return false;
      if (q && !`${p.sku ?? ''} ${p.name} ${p.categoryName ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    headers = ['SKU', 'Nama Produk', 'Kategori', 'Status', 'Harga Dasar', 'Mata Uang', 'Dibuat (WIB)'];
    rows = filtered.map((p) => [
      p.sku ?? '-',
      p.name,
      p.categoryName ?? 'Tanpa Kategori',
      p.status,
      p.priceAmount ?? 0,
      p.currency,
      formatJakartaDateTime(p.createdAt),
    ]);
    summaryItems = [{ label: 'Total SKU', value: String(rows.length) }];
    totalsRow = ['TOTAL', `${rows.length} SKU`, '', '', '', '', ''];
  } else if (reportType === 'orders' || reportType === 'sales') {
    dataSource = 'orders + order_items + payments';
    const filteredOrders = bundle.orders.filter((o) => {
      if (!isOrderScopedVisible(o)) return false;
      if (!isTimestampInBiWindow(o.createdAt, window)) return false;
      if (statusFilter && o.orderStatus.toLowerCase() !== statusFilter) return false;
      if (filters.warehouseId && o.warehouseId !== filters.warehouseId) return false;
      if (targetPartnerFilterId && o.fulfillmentPartnerId !== targetPartnerFilterId) return false;
      if (filters.customerType && (o.buyerRoleCode ?? 'guest_customer') !== filters.customerType) return false;
      if (filters.productId || filters.categoryId) {
        const items = itemsByOrder.get(o.id) ?? [];
        const matchItem = items.some((it) => {
          if (filters.productId && it.productId !== filters.productId) return false;
          if (filters.categoryId) {
            const p = prodById.get(it.productId);
            if (p?.categoryId !== filters.categoryId) return false;
          }
          return true;
        });
        if (!matchItem) return false;
      }
      if (
        q &&
        !`${o.orderNumber} ${o.buyerName ?? ''} ${o.guestName ?? ''} ${o.orderChannel}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (reportType === 'sales') {
      const dailyMap = new Map<
        string,
        { date: string; totalOrders: number; paidOrders: number; grossActive: number; verifiedRevenue: number }
      >();
      let sumOrders = 0;
      let sumPaidOrders = 0;
      let sumGross = 0;
      let sumVerified = 0;

      for (const o of filteredOrders) {
        const day = toJakartaDayKey(o.createdAt) ?? o.createdAt.slice(0, 10);
        const cur = dailyMap.get(day) ?? {
          date: day,
          totalOrders: 0,
          paidOrders: 0,
          grossActive: 0,
          verifiedRevenue: 0,
        };
        cur.totalOrders += 1;
        sumOrders += 1;
        if (o.orderStatus !== 'cancelled' && o.orderStatus !== 'returned') {
          cur.grossActive += o.totalAmount;
          sumGross += o.totalAmount;
          const pInfo = payMap.get(o.id);
          if (pInfo?.hasPaid) {
            const verAmt = pInfo.paidAmount > 0 ? Math.min(o.totalAmount, pInfo.paidAmount) : o.totalAmount;
            cur.paidOrders += 1;
            cur.verifiedRevenue += verAmt;
            sumPaidOrders += 1;
            sumVerified += verAmt;
          }
        }
        dailyMap.set(day, cur);
      }

      const sorted = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      headers = ['Tanggal (WIB)', 'Total Pesanan', 'Pesanan Lunas', 'Nilai Pesanan Aktif (IDR)', 'Penjualan Terverifikasi (IDR)'];
      rows = sorted.map((d) => [d.date, d.totalOrders, d.paidOrders, d.grossActive, d.verifiedRevenue]);
      summaryItems = [
        { label: 'Total Pesanan', value: String(sumOrders) },
        { label: 'Pesanan Lunas', value: String(sumPaidOrders) },
        { label: 'Nilai Aktif', value: formatCurrencyAmount(sumGross, 'IDR') ?? 'Rp 0' },
        { label: 'Terverifikasi', value: formatCurrencyAmount(sumVerified, 'IDR') ?? 'Rp 0' },
      ];
      totalsRow = ['TOTAL', sumOrders, sumPaidOrders, sumGross, sumVerified];
    } else {
      let sumTotal = 0;
      let sumVerified = 0;
      headers = ['No. Pesanan', 'Pembeli', 'Tipe', 'Kanal', 'Status Pesanan', 'Status Bayar', 'Total (IDR)', 'Dibuat (WIB)'];
      rows = filteredOrders.map((o) => {
        const pInfo = payMap.get(o.id);
        const pStatus = pInfo?.hasPaid ? 'paid' : pInfo?.latestStatus ?? 'unpaid';
        sumTotal += o.totalAmount;
        if (pInfo?.hasPaid && o.orderStatus !== 'cancelled' && o.orderStatus !== 'returned') {
          sumVerified += pInfo.paidAmount > 0 ? Math.min(o.totalAmount, pInfo.paidAmount) : o.totalAmount;
        }
        return [
          o.orderNumber,
          o.buyerName ?? o.guestName ?? 'Tamu',
          o.buyerRoleCode ?? 'guest_customer',
          o.orderChannel,
          o.orderStatus,
          pStatus,
          o.totalAmount,
          formatJakartaDateTime(o.createdAt),
        ];
      });
      summaryItems = [
        { label: 'Total Pesanan', value: String(rows.length) },
        { label: 'Nilai Total', value: formatCurrencyAmount(sumTotal, 'IDR') ?? 'Rp 0' },
        { label: 'Terverifikasi Lunas', value: formatCurrencyAmount(sumVerified, 'IDR') ?? 'Rp 0' },
      ];
      totalsRow = ['TOTAL', `${rows.length} pesanan`, '', '', '', '', sumTotal, ''];
    }
  } else if (reportType === 'payments') {
    dataSource = 'payments + orders';
    const filtered = bundle.payments.filter((p) => {
      const ord = orderById.get(p.orderId);
      if (scope.level !== 'enterprise_all') {
        if (!ord || !isOrderScopedVisible(ord)) return false;
      }
      if (!isTimestampInBiWindow(p.paidAt ?? p.createdAt, window)) return false;
      if (statusFilter && p.paymentStatus.toLowerCase() !== statusFilter) return false;
      if (
        q &&
        !`${ord?.orderNumber ?? ''} ${p.paymentReference ?? ''} ${p.paymentMethod}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const totalPaidSum = filtered
      .filter((p) => p.paymentStatus === 'paid')
      .reduce((s, p) => s + p.amountPaid, 0);
    headers = ['No. Pesanan', 'Metode Bayar', 'Referensi', 'Nominal (IDR)', 'Status Bayar', 'Tgl Bayar (WIB)'];
    rows = filtered.map((p) => [
      orderById.get(p.orderId)?.orderNumber ?? `UNLINKED:${p.orderId}`,
      p.paymentMethod,
      p.paymentReference ?? '-',
      p.amountPaid,
      p.paymentStatus,
      formatJakartaDateTime(p.paidAt ?? p.createdAt),
    ]);
    summaryItems = [
      { label: 'Total Catatan', value: String(rows.length) },
      { label: 'Total Terverifikasi Lunas', value: formatCurrencyAmount(totalPaidSum, 'IDR') ?? 'Rp 0' },
    ];
    totalsRow = ['TOTAL LUNAS', '', '', totalPaidSum, '', ''];
  } else if (reportType === 'inventory') {
    dataSource = 'inventory_balances + warehouses + products';
    const filtered = bundle.inventoryBalances.filter((b) => {
      if (scope.level === 'customer_own') return false;
      if (scopedWarehouseIds && !scopedWarehouseIds.has(b.warehouseId) && b.partnerProfileId !== partnerScopeId) {
        return false;
      }
      if (filters.warehouseId && b.warehouseId !== filters.warehouseId) return false;
      if (filters.productId && b.productId !== filters.productId) return false;
      if (filters.categoryId && b.categoryId !== filters.categoryId) return false;
      if (statusFilter === 'low_stock' && b.quantityAvailable > b.reorderThreshold) return false;
      if (q && !`${b.productSku ?? ''} ${b.productName} ${b.warehouseName}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    const sumAvail = filtered.reduce((s, b) => s + b.quantityAvailable, 0);
    const sumRes = filtered.reduce((s, b) => s + b.quantityReserved, 0);
    headers = ['SKU', 'Produk', 'Varian', 'Gudang', 'Tersedia', 'Direservasi', 'Ambang Minimum', 'Diperbarui (WIB)'];
    rows = filtered.map((b) => [
      b.productSku ?? '-',
      b.productName,
      b.variantName ?? 'Standar',
      b.warehouseName,
      b.quantityAvailable,
      b.quantityReserved,
      b.reorderThreshold,
      formatJakartaDateTime(b.updatedAt),
    ]);
    summaryItems = [
      { label: 'Baris Stok', value: String(rows.length) },
      { label: 'Total Tersedia', value: String(sumAvail) },
      { label: 'Total Direservasi', value: String(sumRes) },
    ];
    totalsRow = ['TOTAL', '', '', '', sumAvail, sumRes, '', ''];
  } else if (reportType === 'supplier_purchases') {
    dataSource = 'purchase_orders + suppliers + warehouses';
    const receiptCountByPo = new Map<string, number>();
    for (const gr of extra.goodsReceipts) {
      receiptCountByPo.set(gr.purchaseOrderId, (receiptCountByPo.get(gr.purchaseOrderId) ?? 0) + 1);
    }
    const filtered = bundle.purchaseOrders.filter((po) => {
      if (scope.level !== 'enterprise_all') return false;
      if (!isTimestampInBiWindow(po.createdAt, window)) return false;
      if (statusFilter && po.status.toLowerCase() !== statusFilter) return false;
      if (filters.supplierId && po.supplierId !== filters.supplierId) return false;
      if (filters.warehouseId && po.targetWarehouseId !== filters.warehouseId) return false;
      if (q && !`${po.poNumber} ${po.supplierName} ${po.warehouseName}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const totalPoAmt = filtered.reduce((s, p) => s + p.totalAmount, 0);
    headers = ['No. PO', 'Pemasok', 'Gudang Tujuan', 'Status', 'Jml Penerimaan', 'Total (IDR)', 'Dibuat (WIB)'];
    rows = filtered.map((po) => [
      po.poNumber,
      po.supplierName,
      po.warehouseName,
      po.status,
      receiptCountByPo.get(po.id) ?? 0,
      po.totalAmount,
      formatJakartaDateTime(po.createdAt),
    ]);
    summaryItems = [
      { label: 'Total PO', value: String(rows.length) },
      { label: 'Nilai PO', value: formatCurrencyAmount(totalPoAmt, 'IDR') ?? 'Rp 0' },
    ];
    totalsRow = ['TOTAL', '', '', '', '', totalPoAmt, ''];
  } else if (reportType === 'movements') {
    dataSource = 'inventory_movements + products + warehouses';
    const filtered = bundle.inventoryMovements.filter((m) => {
      if (scope.level === 'customer_own') return false;
      if (scopedWarehouseIds && !scopedWarehouseIds.has(m.warehouseId)) return false;
      if (!isTimestampInBiWindow(m.createdAt, window)) return false;
      if (statusFilter && m.movementType.toLowerCase() !== statusFilter) return false;
      if (filters.warehouseId && m.warehouseId !== filters.warehouseId) return false;
      if (filters.productId && m.productId !== filters.productId) return false;
      if (q && !`${m.movementType} ${m.productName} ${m.warehouseName} ${m.reason}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    const sumDelta = filtered.reduce((s, m) => s + m.quantityDelta, 0);
    headers = ['Jenis Mutasi', 'Produk', 'Gudang', 'Delta', 'Sebelum', 'Sesudah', 'Referensi', 'Alasan', 'Waktu (WIB)'];
    rows = filtered.map((m) => [
      m.movementType,
      m.productName,
      m.warehouseName,
      m.quantityDelta,
      m.quantityBefore,
      m.quantityAfter,
      m.referenceType ?? '-',
      m.reason,
      formatJakartaDateTime(m.createdAt),
    ]);
    summaryItems = [
      { label: 'Total Mutasi', value: String(rows.length) },
      { label: 'Perubahan Bersih', value: String(sumDelta) },
    ];
    totalsRow = ['TOTAL DELTA', '', '', sumDelta, '', '', '', '', ''];
  } else if (reportType === 'commissions') {
    dataSource = 'commission_records + partner_profiles';
    const filtered = bundle.commissions.filter((c) => {
      if (scope.level === 'customer_own') return false;
      if (scope.level === 'partner_scoped' && c.partnerId !== scope.partnerId) return false;
      if (!isTimestampInBiWindow(c.calculatedAt, window)) return false;
      if (statusFilter && c.status.toLowerCase() !== statusFilter) return false;
      if (filters.partnerTier && c.partnerTier !== filters.partnerTier) return false;
      if (targetPartnerFilterId && c.partnerId !== targetPartnerFilterId) return false;
      if (
        q &&
        !`${c.commissionNumber} ${c.sourceOrderNumber} ${c.partnerCode} ${c.partnerName}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const sumComm = filtered.reduce((s, c) => s + c.commissionAmount, 0);
    headers = ['No. Komisi', 'No. Pesanan', 'Kode Mitra', 'Mitra', 'Kategori', 'Dasar (IDR)', 'Komisi (IDR)', 'Status', 'Tanggal (WIB)'];
    rows = filtered.map((c) => [
      c.commissionNumber,
      c.sourceOrderNumber,
      c.partnerCode,
      c.partnerName,
      c.partnerTier,
      c.eligibleBaseAmount,
      c.commissionAmount,
      c.status,
      formatJakartaDateTime(c.calculatedAt),
    ]);
    summaryItems = [
      { label: 'Total Catatan', value: String(rows.length) },
      { label: 'Total Komisi', value: formatCurrencyAmount(sumComm, 'IDR') ?? 'Rp 0' },
    ];
    totalsRow = ['TOTAL', '', '', '', '', '', sumComm, '', ''];
  } else if (reportType === 'wallets') {
    dataSource = 'partner_wallets + wallet_ledger';
    const ledgerByWallet = new Map<string, Array<{ transactionType: string; amount: number }>>();
    for (const l of bundle.walletLedger) {
      const list = ledgerByWallet.get(l.walletId) ?? [];
      list.push({ transactionType: l.transactionType, amount: l.amount });
      ledgerByWallet.set(l.walletId, list);
    }
    const filtered = bundle.wallets.filter((w) => {
      if (scope.level === 'customer_own') return false;
      if (scope.level === 'partner_scoped' && w.partnerId !== scope.partnerId) return false;
      if (statusFilter && w.status.toLowerCase() !== statusFilter) return false;
      if (filters.partnerTier && w.partnerTier !== filters.partnerTier) return false;
      if (targetPartnerFilterId && w.partnerId !== targetPartnerFilterId) return false;
      if (q && !`${w.partnerCode} ${w.partnerName}`.toLowerCase().includes(q)) return false;
      return true;
    });
    let sumLedgerAvail = 0;
    let sumRes = 0;
    headers = ['Kode Mitra', 'Nama Mitra', 'Kategori', 'Tersedia (Ledger)', 'Dicadangkan', 'Total Kredit', 'Total Debit', 'Status'];
    rows = filtered.map((w) => {
      const derived = deriveWalletBalancesFromLedger(ledgerByWallet.get(w.id) ?? [], 0);
      sumLedgerAvail += derived.availableBalance;
      sumRes += derived.reservedBalance;
      return [
        w.partnerCode,
        w.partnerName,
        w.partnerTier,
        derived.availableBalance,
        derived.reservedBalance,
        derived.totalCredited,
        derived.totalDebited,
        w.status,
      ];
    });
    summaryItems = [
      { label: 'Dompet Mitra', value: String(rows.length) },
      { label: 'Saldo Ledger Tersedia', value: formatCurrencyAmount(sumLedgerAvail, 'IDR') ?? 'Rp 0' },
    ];
    totalsRow = ['TOTAL', '', '', sumLedgerAvail, sumRes, '', '', ''];
  } else if (reportType === 'settlements') {
    dataSource = 'settlement_batches + settlement_items';
    const filtered = bundle.settlementBatches.filter((b) => {
      if (scope.level === 'customer_own') return false;
      if (scope.level === 'partner_scoped' && b.partnerId !== scope.partnerId) return false;
      if (!isTimestampInBiWindow(b.createdAt, window)) return false;
      if (statusFilter && b.status.toLowerCase() !== statusFilter) return false;
      if (targetPartnerFilterId && b.partnerId !== targetPartnerFilterId) return false;
      if (q && !`${b.batchNumber} ${b.partnerCode} ${b.partnerName} ${b.externalReference ?? ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    const sumAmt = filtered.reduce((s, b) => s + b.totalAmount, 0);
    headers = ['No. Batch', 'Kode Mitra', 'Nama Mitra', 'Nominal (IDR)', 'Status', 'Ref Eksternal', 'Dibuat (WIB)'];
    rows = filtered.map((b) => [
      b.batchNumber,
      b.partnerCode,
      b.partnerName,
      b.totalAmount,
      b.status,
      b.externalReference ?? '-',
      formatJakartaDateTime(b.createdAt),
    ]);
    summaryItems = [
      { label: 'Total Batch', value: String(rows.length) },
      { label: 'Total Nominal', value: formatCurrencyAmount(sumAmt, 'IDR') ?? 'Rp 0' },
    ];
    totalsRow = ['TOTAL', '', '', sumAmt, '', '', ''];
  } else if (reportType === 'admin_activity') {
    dataSource = 'audit_logs';
    const filtered = extra.adminLogs.filter((l) => {
      if (scope.level !== 'enterprise_all') return false;
      if (!isTimestampInBiWindow(l.createdAt, window)) return false;
      if (statusFilter && l.action.toLowerCase() !== statusFilter) return false;
      if (q && !`${l.actorEmail ?? ''} ${l.action} ${l.targetTable}`.toLowerCase().includes(q)) return false;
      return true;
    });
    headers = ['Aktor', 'Peran', 'Aksi', 'Tabel Target', 'ID Target', 'Waktu (WIB)'];
    rows = filtered.map((l) => [
      l.actorEmail ?? 'System',
      l.actorRole ?? '-',
      l.action,
      l.targetTable,
      l.targetId ?? '-',
      formatJakartaDateTime(l.createdAt),
    ]);
    summaryItems = [{ label: 'Log Aktivitas', value: String(rows.length) }];
    totalsRow = ['TOTAL', `${rows.length} aktivitas`, '', '', '', ''];
  } else {
    // system_audit: audit_logs + financial_audit_logs combined
    dataSource = 'audit_logs + financial_audit_logs';
    const combined = [
      ...extra.adminLogs.map((l) => ({
        domain: 'Operasional / RBAC',
        actorEmail: l.actorEmail ?? 'System',
        actorRole: l.actorRole ?? '-',
        action: l.action,
        target: `${l.targetTable}:${l.targetId ?? '-'}`,
        amount: null as number | null,
        createdAt: l.createdAt,
      })),
      ...extra.financialAuditLogs.map((f) => ({
        domain: `Keuangan (${f.eventType})`,
        actorEmail: f.actorEmail ?? 'System',
        actorRole: f.actorRole ?? '-',
        action: f.action,
        target: `${f.targetTable}:${f.targetId ?? '-'}`,
        amount: f.amount,
        createdAt: f.createdAt,
      })),
    ]
      .filter((entry) => scope.level === 'enterprise_all')
      .filter((entry) => isTimestampInBiWindow(entry.createdAt, window))
      .filter((entry) => !statusFilter || entry.action.toLowerCase().includes(statusFilter))
      .filter((entry) => !q || `${entry.domain} ${entry.actorEmail} ${entry.action} ${entry.target}`.toLowerCase().includes(q))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    headers = ['Domain', 'Aktor', 'Peran', 'Aksi', 'Target', 'Nominal', 'Waktu (WIB)'];
    rows = combined.map((c) => [
      c.domain,
      c.actorEmail,
      c.actorRole,
      c.action,
      c.target,
      c.amount ?? '-',
      formatJakartaDateTime(c.createdAt),
    ]);
    summaryItems = [{ label: 'Total Entri Audit', value: String(rows.length) }];
    totalsRow = ['TOTAL', `${rows.length} entri audit`, '', '', '', '', ''];
  }

  if (rows.length === 0) {
    dataNote = 'Belum ada data yang sesuai dengan filter dan hak akses untuk laporan ini.';
  }

  return {
    reportType,
    title: REPORT_TITLES_ID[reportType],
    periodLabel: window.label,
    generatedAtWib,
    appliedFiltersSummary: filterList.length > 0 ? filterList.join(' · ') : 'Semua data pada periode aktif',
    dataSource,
    creatorIdentity,
    summaryItems,
    headers,
    rows,
    totalsRow,
    dataNote,
  };
}
