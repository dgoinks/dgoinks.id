export type PosPaymentStatusCanonical =
  | 'MENUNGGU_PEMBAYARAN'
  | 'MENUNGGU_VERIFIKASI'
  | 'BERHASIL'
  | 'GAGAL'
  | 'KEDALUWARSA'
  | 'DIBATALKAN'
  | 'DIKEMBALIKAN_SEBAGIAN'
  | 'DIKEMBALIKAN_PENUH';

export type PosOrderStatusCanonical =
  | 'DRAF'
  | 'MENUNGGU_PEMBAYARAN'
  | 'DIPROSES'
  | 'SELESAI'
  | 'DIBATALKAN'
  | 'DIRETUR';

export type PosPaperWidth = '58mm' | '80mm' | 'A4';
export type PosPrinterType = 'browser' | 'thermal_bluetooth' | 'thermal_usb';
export type PosFontSize = 'compact' | 'normal' | 'large';

export interface PosPrinterSettingsConfig {
  printerType: PosPrinterType;
  paperWidth: PosPaperWidth;
  marginMm: number;
  fontSize: PosFontSize;
  copies: number;
  autoPrint: boolean;
  showLogo: boolean;
  showSku: boolean;
  showCashier: boolean;
  showCustomer: boolean;
  closingMessage: string;
  hubContactNote: string;
}

export const DEFAULT_POS_PRINTER_SETTINGS: PosPrinterSettingsConfig = {
  printerType: 'browser',
  paperWidth: '80mm',
  marginMm: 4,
  fontSize: 'normal',
  copies: 1,
  autoPrint: false,
  showLogo: true,
  showSku: true,
  showCashier: true,
  showCustomer: true,
  closingMessage: 'Terima kasih telah berbelanja di DGOINKS — Natural Goodness.',
  hubContactNote: '',
};

export interface PosReceiptLineItem {
  productId: string;
  variantId?: string | null;
  sku: string | null;
  productName: string;
  variantName?: string | null;
  unitPrice: number;
  quantity: number;
  promoDiscountShare: number;
  lineTotalAmount: number;
  refundedQuantity?: number;
}

export interface PosReceiptSnapshot {
  companyName: 'PT AINK JAYA SEJAHTERA';
  brandName: 'DGOINKS';
  brandTagline: 'Natural Goodness';
  receiptNumber: string;
  orderNumber: string;
  hubName: string;
  hubCode: string;
  hubAddress: string;
  hubContact: string;
  cashierName: string;
  buyerType: string;
  buyerName: string;
  buyerMemberId: string | null;
  buyerPhone: string | null;
  fulfillmentKind: string;
  items: PosReceiptLineItem[];
  subtotalAmount: number;
  discountAmount: number;
  authorizedPromoCode: string | null;
  feeAmount: number;
  feeLabel: string | null;
  totalAmount: number;
  paymentMethod: string;
  paymentMethodLabel: string;
  paymentStatus: PosPaymentStatusCanonical;
  paymentStatusLabel: string;
  orderStatus: PosOrderStatusCanonical;
  orderStatusLabel: string;
  cashAmountReceived: number | null;
  changeAmount: number;
  paymentReference: string | null;
  refundedAmount: number;
  affiliateCode: string | null;
  notes: string | null;
  createdAt: string;
  verifiedAt: string | null;
  closingMessage: string;
  hubContactNote: string | null;
}

export function normalizePosPaperWidth(raw: unknown): PosPaperWidth {
  if (raw === '58mm' || raw === '80mm' || raw === 'A4') return raw;
  return '80mm';
}

export function normalizePosPrinterType(raw: unknown): PosPrinterType {
  if (raw === 'browser' || raw === 'thermal_bluetooth' || raw === 'thermal_usb') return raw;
  return 'browser';
}

export function normalizePosFontSize(raw: unknown): PosFontSize {
  if (raw === 'compact' || raw === 'normal' || raw === 'large') return raw;
  return 'normal';
}

export function formatPosPaymentMethodLabel(method: string | null | undefined): string {
  switch (String(method ?? '').toLowerCase()) {
    case 'cash':
      return 'Tunai (Cash)';
    case 'qris_manual':
    case 'qris':
      return 'QRIS Resmi Hub';
    case 'bank_transfer':
      return 'Transfer Bank Hub';
    default:
      return String(method || 'Lainnya');
  }
}

export function mapRawPaymentStatusToCanonical(params: {
  paymentStatus?: string | null;
  orderStatus?: string | null;
  refundedAmount?: number | null;
  totalAmount?: number | null;
}): PosPaymentStatusCanonical {
  const ps = String(params.paymentStatus ?? '').trim().toUpperCase();
  const os = String(params.orderStatus ?? '').trim().toLowerCase();
  const refunded = Math.max(0, Number(params.refundedAmount ?? 0));
  const total = Math.max(0, Number(params.totalAmount ?? 0));

  if (ps === 'DIKEMBALIKAN_PENUH' || (ps === 'REFUNDED' && (total <= 0 || refunded >= total))) {
    return 'DIKEMBALIKAN_PENUH';
  }
  if (ps === 'DIKEMBALIKAN_SEBAGIAN' || ps === 'PARTIALLY_REFUNDED' || (refunded > 0 && refunded < total)) {
    return 'DIKEMBALIKAN_SEBAGIAN';
  }
  if (ps === 'PAID' || ps === 'BERHASIL') {
    return 'BERHASIL';
  }
  if (ps === 'EXPIRED' || ps === 'KEDALUWARSA') {
    return 'KEDALUWARSA';
  }
  if (ps === 'FAILED' || ps === 'GAGAL' || ps === 'REJECTED') {
    return 'GAGAL';
  }
  if (ps === 'CANCELLED' || ps === 'DIBATALKAN' || os === 'cancelled') {
    return 'DIBATALKAN';
  }
  if (ps === 'PENDING_VERIFICATION' || ps === 'MENUNGGU_VERIFIKASI' || ps === 'AWAITING_VERIFICATION') {
    return 'MENUNGGU_VERIFIKASI';
  }
  return 'MENUNGGU_PEMBAYARAN';
}

export function mapRawOrderStatusToCanonical(params: {
  orderStatus?: string | null;
  refundedAmount?: number | null;
  totalAmount?: number | null;
}): PosOrderStatusCanonical {
  const os = String(params.orderStatus ?? '').trim().toLowerCase();
  const refunded = Math.max(0, Number(params.refundedAmount ?? 0));
  const total = Math.max(0, Number(params.totalAmount ?? 0));
  if (os === 'returned' || (refunded > 0 && total > 0 && refunded >= total)) return 'DIRETUR';
  if (os === 'cancelled') return 'DIBATALKAN';
  if (os === 'completed') return 'SELESAI';
  if (os === 'processing' || os === 'packed' || os === 'shipped' || os === 'paid') return 'DIPROSES';
  if (os === 'draft') return 'DRAF';
  return 'MENUNGGU_PEMBAYARAN';
}

export function formatPosPaymentStatusLabel(status: PosPaymentStatusCanonical): string {
  switch (status) {
    case 'MENUNGGU_PEMBAYARAN':
      return 'Menunggu Pembayaran';
    case 'MENUNGGU_VERIFIKASI':
      return 'Menunggu Verifikasi';
    case 'BERHASIL':
      return 'Berhasil (Lunas)';
    case 'GAGAL':
      return 'Gagal / Ditolak';
    case 'KEDALUWARSA':
      return 'Kedaluwarsa';
    case 'DIBATALKAN':
      return 'Dibatalkan';
    case 'DIKEMBALIKAN_SEBAGIAN':
      return 'Dikembalikan Sebagian';
    case 'DIKEMBALIKAN_PENUH':
      return 'Dikembalikan Penuh';
  }
}

export function formatPosOrderStatusLabel(status: PosOrderStatusCanonical): string {
  switch (status) {
    case 'DRAF':
      return 'Draf';
    case 'MENUNGGU_PEMBAYARAN':
      return 'Menunggu Pembayaran';
    case 'DIPROSES':
      return 'Diproses';
    case 'SELESAI':
      return 'Selesai';
    case 'DIBATALKAN':
      return 'Dibatalkan';
    case 'DIRETUR':
      return 'Diretur';
  }
}

export function resolvePosInitialStates(params: {
  paymentMethod: string;
  fulfillmentKind: string;
  hasPaymentProofSubmitted?: boolean;
  hasSubmittedPaymentRef?: boolean;
}): {
  orderStatus: 'pending_payment' | 'processing' | 'completed';
  dbOrderStatus: 'pending_payment' | 'processing' | 'completed';
  fulfillmentStatus: string;
  posStatus: 'pending_payment' | 'completed' | 'processing';
  posOrderStatus: 'pending_payment' | 'completed' | 'processing';
  dbPaymentStatus: 'paid' | 'pending' | 'pending_verification';
  ledgerPaymentStatus: 'paid' | 'pending' | 'pending_verification';
  posPaymentStatus: 'PAID' | 'PENDING' | 'PENDING_VERIFICATION';
  stockAction: 'deduct_now' | 'reserve_until_verified';
  stockMode: 'deduct_now' | 'reserve_until_verified';
  isInstantPaid: boolean;
  canonicalPaymentStatus: PosPaymentStatusCanonical;
  canonicalOrderStatus: PosOrderStatusCanonical;
} {
  const method = String(params.paymentMethod ?? '').toLowerCase();
  if (method === 'cash') {
    const isShipping = params.fulfillmentKind === 'shipping_order';
    const orderStatus = isShipping ? 'processing' : 'completed';
    const posStatus = isShipping ? 'processing' : 'completed';
    return {
      orderStatus,
      dbOrderStatus: orderStatus,
      fulfillmentStatus: isShipping ? 'PACKING' : 'completed',
      posStatus,
      posOrderStatus: posStatus,
      dbPaymentStatus: 'paid',
      ledgerPaymentStatus: 'paid',
      posPaymentStatus: 'PAID',
      stockAction: 'deduct_now',
      stockMode: 'deduct_now',
      isInstantPaid: true,
      canonicalPaymentStatus: 'BERHASIL',
      canonicalOrderStatus: isShipping ? 'DIPROSES' : 'SELESAI',
    };
  }

  // Non-cash (QRIS & Transfer Bank): NEVER mark PAID at order creation.
  // Must await webhook confirmation OR explicit authorized Hub verification.
  const awaitingVerif = Boolean(params.hasPaymentProofSubmitted || params.hasSubmittedPaymentRef);
  const dbPaymentStatus = awaitingVerif ? 'pending_verification' : 'pending';
  const posPaymentStatus = awaitingVerif ? 'PENDING_VERIFICATION' : 'PENDING';
  return {
    orderStatus: 'pending_payment',
    dbOrderStatus: 'pending_payment',
    fulfillmentStatus: 'pending_payment',
    posStatus: 'pending_payment',
    posOrderStatus: 'pending_payment',
    dbPaymentStatus,
    ledgerPaymentStatus: dbPaymentStatus,
    posPaymentStatus,
    stockAction: 'reserve_until_verified',
    stockMode: 'reserve_until_verified',
    isInstantPaid: false,
    canonicalPaymentStatus: awaitingVerif ? 'MENUNGGU_VERIFIKASI' : 'MENUNGGU_PEMBAYARAN',
    canonicalOrderStatus: 'MENUNGGU_PEMBAYARAN',
  };
}

export function calculatePosTotals(params: {
  lines: Array<{ unitPrice: number; quantity: number }>;
  discountAmount?: number | null;
  approvedFeeAmount?: number | null;
}): {
  subtotalAmount: number;
  discountAmount: number;
  feeAmount: number;
  totalAmount: number;
} {
  const subtotalAmount = params.lines.reduce(
    (sum, line) =>
      sum + Math.max(0, Math.round(Number(line.unitPrice ?? 0))) * Math.max(0, Math.floor(Number(line.quantity ?? 0))),
    0
  );
  const discountAmount = Math.min(
    subtotalAmount,
    Math.max(0, Math.round(Number(params.discountAmount ?? 0)))
  );
  const feeAmount = Math.max(0, Math.round(Number(params.approvedFeeAmount ?? 0)));
  const totalAmount = Math.max(0, subtotalAmount - discountAmount + feeAmount);
  return { subtotalAmount, discountAmount, feeAmount, totalAmount };
}

export function computePosCashierSessionReconciliation(params: {
  openingCashAmount: number;
  transactions: Array<{
    paymentMethod: string;
    paymentStatus: string;
    status: string;
    totalAmount: number;
    refundedAmount?: number | null;
  }>;
  cashMovements: Array<{
    movementType: string;
    amount: number;
  }>;
}): {
  openingCashAmount: number;
  transactionCount: number;
  paidTransactionCount: number;
  pendingTransactionCount: number;
  cashSalesTotal: number;
  qrisSalesTotal: number;
  bankTransferSalesTotal: number;
  grossPaidSalesTotal: number;
  cashInTotal: number;
  cashExpensesTotal: number;
  cashRefundsTotal: number;
  nonCashRefundsTotal: number;
  expectedCashAmount: number;
} {
  const openingCashAmount = Math.max(0, Math.round(Number(params.openingCashAmount ?? 0)));
  let cashSalesTotal = 0;
  let qrisSalesTotal = 0;
  let bankTransferSalesTotal = 0;
  let paidTransactionCount = 0;
  let pendingTransactionCount = 0;
  let recordedCashRefundFromTx = 0;
  let nonCashRefundsTotal = 0;

  for (const tx of params.transactions) {
    const canonicalPay = mapRawPaymentStatusToCanonical({
      paymentStatus: tx.paymentStatus,
      orderStatus: tx.status,
      refundedAmount: tx.refundedAmount,
      totalAmount: tx.totalAmount,
    });

    if (canonicalPay === 'MENUNGGU_PEMBAYARAN' || canonicalPay === 'MENUNGGU_VERIFIKASI') {
      pendingTransactionCount += 1;
      continue;
    }

    if (
      canonicalPay !== 'BERHASIL' &&
      canonicalPay !== 'DIKEMBALIKAN_SEBAGIAN' &&
      canonicalPay !== 'DIKEMBALIKAN_PENUH'
    ) {
      continue;
    }

    paidTransactionCount += 1;
    const total = Math.max(0, Math.round(Number(tx.totalAmount ?? 0)));
    const refunded = Math.min(total, Math.max(0, Math.round(Number(tx.refundedAmount ?? 0))));
    const method = String(tx.paymentMethod ?? '').toLowerCase();

    if (method === 'cash') {
      cashSalesTotal += total;
      recordedCashRefundFromTx += refunded;
    } else if (method === 'qris_manual' || method === 'qris') {
      qrisSalesTotal += total;
      nonCashRefundsTotal += refunded;
    } else {
      bankTransferSalesTotal += total;
      nonCashRefundsTotal += refunded;
    }
  }

  let cashInTotal = 0;
  let cashExpensesTotal = 0;
  let movementCashRefunds = 0;
  for (const mv of params.cashMovements) {
    const amt = Math.max(0, Math.round(Number(mv.amount ?? 0)));
    if (mv.movementType === 'cash_in') cashInTotal += amt;
    else if (mv.movementType === 'expense') cashExpensesTotal += amt;
    else if (mv.movementType === 'cash_refund') movementCashRefunds += amt;
  }

  const cashRefundsTotal = Math.max(recordedCashRefundFromTx, movementCashRefunds);
  const grossPaidSalesTotal = cashSalesTotal + qrisSalesTotal + bankTransferSalesTotal;
  const expectedCashAmount =
    openingCashAmount + cashSalesTotal + cashInTotal - cashRefundsTotal - cashExpensesTotal;

  return {
    openingCashAmount,
    transactionCount: params.transactions.length,
    paidTransactionCount,
    pendingTransactionCount,
    cashSalesTotal,
    qrisSalesTotal,
    bankTransferSalesTotal,
    grossPaidSalesTotal,
    cashInTotal,
    cashExpensesTotal,
    cashRefundsTotal,
    nonCashRefundsTotal,
    expectedCashAmount,
  };
}

export function computeShiftCloseVariance(
  expectedCashAmount: number,
  actualCashAmount: number
): {
  varianceAmount: number;
  varianceStatus: 'MATCHED' | 'SURPLUS' | 'SHORTAGE';
} {
  const varianceAmount = Math.round(actualCashAmount) - Math.round(expectedCashAmount);
  const varianceStatus =
    varianceAmount === 0 ? 'MATCHED' : varianceAmount > 0 ? 'SURPLUS' : 'SHORTAGE';
  return { varianceAmount, varianceStatus };
}

export function buildSanitizedPosReceiptSnapshot(params: {
  receiptNumber: string;
  orderNumber: string;
  hubName: string;
  hubCode: string;
  hubAddress: string;
  hubContact: string;
  cashierName: string;
  buyerType: string;
  buyerName: string;
  buyerMemberId?: string | null;
  buyerPhone?: string | null;
  fulfillmentKind: string;
  items: Array<{
    productId: string;
    variantId?: string | null;
    sku?: string | null;
    skuSnapshot?: string | null;
    productName?: string;
    productNameSnapshot?: string;
    variantName?: string | null;
    variantNameSnapshot?: string | null;
    unitPrice?: number;
    unitPriceSnapshot?: number;
    quantity: number;
    promoDiscountShare?: number | null;
    lineTotalAmount: number;
    refundedQuantity?: number | null;
  }>;
  subtotalAmount: number;
  discountAmount: number;
  authorizedPromoCode?: string | null;
  feeAmount?: number | null;
  feeLabel?: string | null;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
  cashAmountReceived?: number | null;
  changeAmount?: number | null;
  paymentReference?: string | null;
  refundedAmount?: number | null;
  affiliateCode?: string | null;
  notes?: string | null;
  createdAt: string;
  verifiedAt?: string | null;
  closingMessage?: string | null;
  hubContactNote?: string | null;
}): PosReceiptSnapshot {
  const canonicalPay = mapRawPaymentStatusToCanonical({
    paymentStatus: params.paymentStatus,
    orderStatus: params.orderStatus,
    refundedAmount: params.refundedAmount,
    totalAmount: params.totalAmount,
  });
  const canonicalOrd = mapRawOrderStatusToCanonical({
    orderStatus: params.orderStatus,
    refundedAmount: params.refundedAmount,
    totalAmount: params.totalAmount,
  });

  // Security & confidentiality rule:
  // Explicitly project only customer-safe fields so HPP, Hub wholesale cost,
  // Hub margin, and Affiliate commission amounts NEVER leak onto receipts.
  const safeItems: PosReceiptLineItem[] = params.items.map((it) => ({
    productId: it.productId,
    variantId: it.variantId ?? null,
    sku: it.sku ?? it.skuSnapshot ?? null,
    productName: it.productName || it.productNameSnapshot || 'Produk DGOINKS',
    variantName: it.variantName ?? it.variantNameSnapshot ?? null,
    unitPrice: Math.round(Number(it.unitPrice ?? it.unitPriceSnapshot ?? 0)),
    quantity: Math.round(Number(it.quantity ?? 0)),
    promoDiscountShare: Math.max(0, Math.round(Number(it.promoDiscountShare ?? 0))),
    lineTotalAmount: Math.round(Number(it.lineTotalAmount ?? 0)),
    refundedQuantity: Math.max(0, Math.round(Number(it.refundedQuantity ?? 0))),
  }));

  return {
    companyName: 'PT AINK JAYA SEJAHTERA',
    brandName: 'DGOINKS',
    brandTagline: 'Natural Goodness',
    receiptNumber: params.receiptNumber,
    orderNumber: params.orderNumber,
    hubName: params.hubName,
    hubCode: params.hubCode,
    hubAddress: params.hubAddress,
    hubContact: params.hubContact,
    cashierName: params.cashierName,
    buyerType: params.buyerType,
    buyerName: params.buyerName,
    buyerMemberId: params.buyerMemberId ?? null,
    buyerPhone: params.buyerPhone ?? null,
    fulfillmentKind: params.fulfillmentKind,
    items: safeItems,
    subtotalAmount: Math.round(Number(params.subtotalAmount ?? 0)),
    discountAmount: Math.round(Number(params.discountAmount ?? 0)),
    authorizedPromoCode: params.authorizedPromoCode ?? null,
    feeAmount: Math.max(0, Math.round(Number(params.feeAmount ?? 0))),
    feeLabel: params.feeLabel ?? null,
    totalAmount: Math.round(Number(params.totalAmount ?? 0)),
    paymentMethod: params.paymentMethod,
    paymentMethodLabel: formatPosPaymentMethodLabel(params.paymentMethod),
    paymentStatus: canonicalPay,
    paymentStatusLabel: formatPosPaymentStatusLabel(canonicalPay),
    orderStatus: canonicalOrd,
    orderStatusLabel: formatPosOrderStatusLabel(canonicalOrd),
    cashAmountReceived:
      params.cashAmountReceived != null ? Math.round(Number(params.cashAmountReceived)) : null,
    changeAmount: Math.max(0, Math.round(Number(params.changeAmount ?? 0))),
    paymentReference: params.paymentReference ?? null,
    refundedAmount: Math.max(0, Math.round(Number(params.refundedAmount ?? 0))),
    affiliateCode: params.affiliateCode ?? null,
    notes: params.notes ?? null,
    createdAt: params.createdAt,
    verifiedAt: params.verifiedAt ?? null,
    closingMessage:
      params.closingMessage?.trim() || DEFAULT_POS_PRINTER_SETTINGS.closingMessage,
    hubContactNote: params.hubContactNote?.trim() || params.hubContact || null,
  };
}

export function evaluateWebThermalPrinterCapability(env?: {
  hasPrint?: boolean;
  hasWebSerial?: boolean;
  hasWebBluetooth?: boolean;
  hasBarcodeDetector?: boolean;
}): {
  browserPrintSupported: boolean;
  usbSerialSupported: boolean;
  bluetoothEscPosSupported: boolean;
  cameraBarcodeSupported: boolean;
  summaryNoteId: string;
} {
  const hasPrint =
    env?.hasPrint ??
    (typeof window !== 'undefined' && typeof window.print === 'function');
  const hasWebSerial =
    env?.hasWebSerial ??
    (typeof navigator !== 'undefined' && 'serial' in navigator);
  const hasWebBluetooth =
    env?.hasWebBluetooth ??
    (typeof navigator !== 'undefined' && 'bluetooth' in navigator);
  const hasBarcodeDetector =
    env?.hasBarcodeDetector ??
    (typeof window !== 'undefined' && 'BarcodeDetector' in window);

  const directChannels: string[] = [];
  if (hasWebBluetooth) directChannels.push('Web Bluetooth');
  if (hasWebSerial) directChannels.push('Web Serial USB');

  const summaryNoteId =
    directChannels.length > 0
      ? `Cetak sistem browser tersedia (58mm/80mm/A4). Perangkat ini juga mendukung antarmuka ${directChannels.join(' & ')} untuk pairing printer ESC/POS saat tombol Uji Pairing ditekan.`
      : 'Cetak sistem browser / Android Print Service tersedia (58mm/80mm/A4). Akses langsung Web Bluetooth / Web Serial tidak tersedia di browser ini — gunakan driver printer OS atau Chrome Android.';

  return {
    browserPrintSupported: hasPrint,
    usbSerialSupported: hasWebSerial,
    bluetoothEscPosSupported: hasWebBluetooth,
    cameraBarcodeSupported: hasBarcodeDetector,
    summaryNoteId,
  };
}

export function buildEscPosReceiptTextLines(
  snapshot: PosReceiptSnapshot,
  options?: { isCopy?: boolean; showSku?: boolean; columns?: number }
): string[] {
  const cols = Math.max(28, Math.min(48, options?.columns ?? 32));
  const sep = '-'.repeat(cols);
  const fmtRp = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
  const padLR = (left: string, right: string) => {
    const cleanL = left.slice(0, Math.max(1, cols - right.length - 1));
    const spaces = Math.max(1, cols - cleanL.length - right.length);
    return `${cleanL}${' '.repeat(spaces)}${right}`;
  };

  const lines: string[] = [
    snapshot.brandName,
    snapshot.brandTagline,
    snapshot.companyName,
    snapshot.hubName,
    snapshot.hubAddress,
    sep,
  ];
  if (options?.isCopy) {
    lines.push('*** SALINAN STRUK (REPRINT) ***', sep);
  }
  lines.push(
    `No Struk : ${snapshot.receiptNumber}`,
    `Order    : ${snapshot.orderNumber}`,
    `Tanggal  : ${snapshot.createdAt.slice(0, 19).replace('T', ' ')}`,
    `Kasir    : ${snapshot.cashierName}`,
    `Pembeli  : ${snapshot.buyerName}${snapshot.buyerMemberId ? ` (${snapshot.buyerMemberId})` : ''}`,
    sep
  );

  for (const item of snapshot.items) {
    lines.push(item.productName);
    if (options?.showSku !== false && item.sku) {
      lines.push(`SKU: ${item.sku}`);
    }
    lines.push(padLR(`${item.quantity} x ${fmtRp(item.unitPrice)}`, fmtRp(item.lineTotalAmount)));
  }
  lines.push(sep);
  lines.push(padLR('Subtotal', fmtRp(snapshot.subtotalAmount)));
  if (snapshot.discountAmount > 0) {
    lines.push(
      padLR(
        `Diskon${snapshot.authorizedPromoCode ? ` (${snapshot.authorizedPromoCode})` : ''}`,
        `-${fmtRp(snapshot.discountAmount)}`
      )
    );
  }
  if (snapshot.feeAmount > 0) {
    lines.push(padLR(snapshot.feeLabel || 'Biaya Layanan', fmtRp(snapshot.feeAmount)));
  }
  lines.push(padLR('TOTAL', fmtRp(snapshot.totalAmount)));
  lines.push(sep);
  lines.push(`Metode : ${snapshot.paymentMethodLabel}`);
  lines.push(`Status : ${snapshot.paymentStatusLabel}`);
  if (snapshot.cashAmountReceived != null) {
    lines.push(padLR('Bayar Tunai', fmtRp(snapshot.cashAmountReceived)));
    lines.push(padLR('Kembalian', fmtRp(snapshot.changeAmount)));
  }
  if (snapshot.paymentReference) {
    lines.push(`Ref    : ${snapshot.paymentReference}`);
  }
  lines.push(sep, snapshot.closingMessage);
  if (snapshot.hubContactNote) {
    lines.push(`Kontak Hub: ${snapshot.hubContactNote}`);
  }
  return lines;
}
