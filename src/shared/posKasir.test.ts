import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEscPosReceiptTextLines,
  buildSanitizedPosReceiptSnapshot,
  calculatePosTotals,
  computePosCashierSessionReconciliation,
  computeShiftCloseVariance,
  evaluateWebThermalPrinterCapability,
  mapRawPaymentStatusToCanonical,
  resolvePosInitialStates,
} from './posKasir';

test('resolvePosInitialStates never marks QRIS or bank_transfer as PAID before verification', () => {
  const cashState = resolvePosInitialStates({
    paymentMethod: 'cash',
    fulfillmentKind: 'direct_sale',
  });
  assert.equal(cashState.posPaymentStatus, 'PAID');
  assert.equal(cashState.orderStatus, 'completed');
  assert.equal(cashState.stockAction, 'deduct_now');

  const qrisState = resolvePosInitialStates({
    paymentMethod: 'qris_manual',
    fulfillmentKind: 'direct_sale',
  });
  assert.equal(qrisState.posPaymentStatus, 'PENDING');
  assert.equal(qrisState.orderStatus, 'pending_payment');
  assert.equal(qrisState.stockAction, 'reserve_until_verified');

  const bankPendingVerif = resolvePosInitialStates({
    paymentMethod: 'bank_transfer',
    fulfillmentKind: 'direct_sale',
    hasPaymentProofSubmitted: true,
  });
  assert.equal(bankPendingVerif.posPaymentStatus, 'PENDING_VERIFICATION');
  assert.equal(bankPendingVerif.dbPaymentStatus, 'pending_verification');
});

test('calculatePosTotals prevents negative total when discount exceeds subtotal', () => {
  const res = calculatePosTotals({
    lines: [
      { unitPrice: 55000, quantity: 2 },
      { unitPrice: 25000, quantity: 1 },
    ],
    discountAmount: 20000,
    approvedFeeAmount: 5000,
  });
  assert.equal(res.subtotalAmount, 135000);
  assert.equal(res.discountAmount, 20000);
  assert.equal(res.feeAmount, 5000);
  assert.equal(res.totalAmount, 120000);

  const clamped = calculatePosTotals({
    lines: [{ unitPrice: 10000, quantity: 1 }],
    discountAmount: 50000,
  });
  assert.equal(clamped.discountAmount, 10000);
  assert.equal(clamped.totalAmount, 0);
});

test('computePosCashierSessionReconciliation separates Cash drawer from QRIS and Bank Transfer', () => {
  const recap = computePosCashierSessionReconciliation({
    openingCashAmount: 100000,
    transactions: [
      { paymentMethod: 'cash', paymentStatus: 'PAID', status: 'completed', totalAmount: 150000, refundedAmount: 0 },
      { paymentMethod: 'qris_manual', paymentStatus: 'PAID', status: 'completed', totalAmount: 250000, refundedAmount: 0 },
      { paymentMethod: 'bank_transfer', paymentStatus: 'PAID', status: 'completed', totalAmount: 100000, refundedAmount: 0 },
      { paymentMethod: 'qris_manual', paymentStatus: 'PENDING', status: 'pending_payment', totalAmount: 90000, refundedAmount: 0 },
      { paymentMethod: 'cash', paymentStatus: 'PARTIALLY_REFUNDED', status: 'completed', totalAmount: 50000, refundedAmount: 20000 },
    ],
    cashMovements: [
      { movementType: 'expense', amount: 15000 },
      { movementType: 'cash_in', amount: 25000 },
    ],
  });

  assert.equal(recap.paidTransactionCount, 4);
  assert.equal(recap.pendingTransactionCount, 1);
  assert.equal(recap.cashSalesTotal, 200000);
  assert.equal(recap.qrisSalesTotal, 250000);
  assert.equal(recap.bankTransferSalesTotal, 100000);
  assert.equal(recap.cashRefundsTotal, 20000);
  assert.equal(recap.cashExpensesTotal, 15000);
  assert.equal(recap.cashInTotal, 25000);
  // expectedCash = 100000 + 200000 + 25000 - 20000 - 15000 = 290000
  assert.equal(recap.expectedCashAmount, 290000);

  const variance = computeShiftCloseVariance(recap.expectedCashAmount, 285000);
  assert.equal(variance.varianceAmount, -5000);
  assert.equal(variance.varianceStatus, 'SHORTAGE');
});

test('buildSanitizedPosReceiptSnapshot excludes HPP, wholesale cost, Hub margin, and commission amounts', () => {
  const snapshot = buildSanitizedPosReceiptSnapshot({
    receiptNumber: 'HPOS-20261218-XYZ',
    orderNumber: 'DGO-20261218-XYZ',
    hubName: 'DGOINKS Hub Tebet',
    hubCode: 'HUB-TBT',
    hubAddress: 'Jl. Tebet Raya No. 12',
    hubContact: '08123456789',
    cashierName: 'Sari Kasir',
    buyerType: 'registered_customer',
    buyerName: 'Budi Member',
    buyerMemberId: 'ID00012',
    buyerPhone: '08129876543',
    fulfillmentKind: 'direct_sale',
    items: [
      {
        productId: 'p1',
        skuSnapshot: 'DGO-JHE-01',
        productNameSnapshot: 'Jahe Merah Alami',
        unitPriceSnapshot: 55000,
        quantity: 2,
        promoDiscountShare: 5000,
        lineTotalAmount: 110000,
        // Extra internal fields passed accidentally must never appear
        ...({ hppSnapshot: 22000, hubPurchaseCostSnapshot: 44000, hubGrossMarginSnapshot: 22000 } as object),
      },
    ],
    subtotalAmount: 110000,
    discountAmount: 5000,
    authorizedPromoCode: 'SEHAT5',
    totalAmount: 105000,
    paymentMethod: 'cash',
    paymentStatus: 'PAID',
    orderStatus: 'completed',
    cashAmountReceived: 120000,
    changeAmount: 15000,
    createdAt: '2026-12-18T10:00:00.000Z',
  });

  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes('hpp'), false);
  assert.equal(serialized.includes('hubPurchaseCost'), false);
  assert.equal(serialized.includes('hubGrossMargin'), false);
  assert.equal(serialized.includes('commissionAmount'), false);
  assert.equal(snapshot.brandName, 'DGOINKS');
  assert.equal(snapshot.companyName, 'PT AINK JAYA SEJAHTERA');
  assert.equal(snapshot.paymentStatus, 'BERHASIL');

  const lines = buildEscPosReceiptTextLines(snapshot, { isCopy: true, columns: 32 });
  assert.ok(lines.some((l) => l.includes('SALINAN STRUK')));
  assert.ok(lines.some((l) => l.includes('DGOINKS')));
});

test('mapRawPaymentStatusToCanonical handles partial and full refunds cleanly', () => {
  assert.equal(
    mapRawPaymentStatusToCanonical({ paymentStatus: 'PAID', refundedAmount: 30000, totalAmount: 100000 }),
    'DIKEMBALIKAN_SEBAGIAN'
  );
  assert.equal(
    mapRawPaymentStatusToCanonical({ paymentStatus: 'REFUNDED', refundedAmount: 100000, totalAmount: 100000 }),
    'DIKEMBALIKAN_PENUH'
  );
});

test('evaluateWebThermalPrinterCapability reports browser print vs ESC/POS interfaces honestly', () => {
  const cap = evaluateWebThermalPrinterCapability({
    hasPrint: true,
    hasWebBluetooth: false,
    hasWebSerial: false,
    hasBarcodeDetector: false,
  });
  assert.equal(cap.browserPrintSupported, true);
  assert.equal(cap.bluetoothEscPosSupported, false);
  assert.match(cap.summaryNoteId, /browser/i);
});
