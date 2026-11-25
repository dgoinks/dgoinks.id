import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAdvancedReportDataset,
  computeCommissionWalletAnalytics,
  computeCustomerAnalytics,
  computeExecutiveDashboardMetrics,
  computeInventoryAnalytics,
  computePartnerAnalytics,
  computeProductAnalytics,
  computeSalesAnalytics,
  detectReconciliationDiscrepancies,
  resolveBiDateWindow,
  resolveRoleDataScope,
  toJakartaDayKey,
  type BiDatasetBundle,
  type ExtraReportTables,
} from './businessIntelligence';
import { buildSafeCsvContent } from './enterpriseAdmin';
import { buildReportPdfBytes } from './pdfExport';

function buildFixtureBundle(): { bundle: BiDatasetBundle; extra: ExtraReportTables } {
  const bundle: BiDatasetBundle = {
    users: [
      {
        id: 'u-cust-1',
        memberId: 'ID00010',
        fullName: 'Siti Rahayu',
        email: 'siti@example.com',
        phoneWhatsapp: '62811111111',
        roleCode: 'customer_member',
        accountStatus: 'active',
        referredByMemberId: 'ID00002',
        createdAt: '2026-11-05 03:00:00',
      },
      {
        id: 'u-cust-2',
        memberId: 'ID00011',
        fullName: 'Budi Santoso',
        email: 'budi@example.com',
        phoneWhatsapp: '62822222222',
        roleCode: 'customer_member',
        accountStatus: 'active',
        referredByMemberId: null,
        createdAt: '2026-11-10 04:00:00',
      },
      {
        id: 'u-dist-1',
        memberId: 'ID00002',
        fullName: 'PT Nusantara Distribusi',
        email: 'dist@example.com',
        phoneWhatsapp: '62833333333',
        roleCode: 'distributor',
        accountStatus: 'active',
        referredByMemberId: null,
        createdAt: '2026-10-15 02:00:00',
      },
      {
        id: 'u-hub-1',
        memberId: 'ID00003',
        fullName: 'Hub Bandung Selatan',
        email: 'hub@example.com',
        phoneWhatsapp: '62844444444',
        roleCode: 'dgoinks_hub',
        accountStatus: 'active',
        referredByMemberId: null,
        createdAt: '2026-10-18 02:00:00',
      },
      {
        id: 'u-res-1',
        memberId: 'ID00004',
        fullName: 'Toko Sehat',
        email: 'reseller@example.com',
        phoneWhatsapp: '62855555555',
        roleCode: 'reseller',
        accountStatus: 'active',
        referredByMemberId: null,
        createdAt: '2026-10-20 02:00:00',
      },
    ],
    partners: [
      {
        id: 'p-dist-1',
        userId: 'u-dist-1',
        partnerCode: 'DST-001',
        partnerTier: 'distributor',
        businessName: 'PT Nusantara Distribusi',
        contactPerson: 'Hendra',
        phoneWhatsapp: '62833333333',
        cityProvince: 'Surabaya, Jawa Timur',
        verificationStatus: 'approved',
        isPublicListed: true,
        approvedAt: '2026-10-16 05:00:00',
        createdAt: '2026-10-15 02:00:00',
      },
      {
        id: 'p-hub-1',
        userId: 'u-hub-1',
        partnerCode: 'HUB-001',
        partnerTier: 'dgoinks_hub',
        businessName: 'Hub Bandung Selatan',
        contactPerson: 'Rina',
        phoneWhatsapp: '62844444444',
        cityProvince: 'Bandung, Jawa Barat',
        verificationStatus: 'approved',
        isPublicListed: true,
        approvedAt: '2026-10-19 05:00:00',
        createdAt: '2026-10-18 02:00:00',
      },
      {
        id: 'p-res-1',
        userId: 'u-res-1',
        partnerCode: 'RSL-001',
        partnerTier: 'reseller',
        businessName: 'Toko Sehat',
        contactPerson: 'Dewi',
        phoneWhatsapp: '62855555555',
        cityProvince: 'Jakarta Selatan',
        verificationStatus: 'approved',
        isPublicListed: false,
        approvedAt: '2026-10-21 05:00:00',
        createdAt: '2026-10-20 02:00:00',
      },
    ],
    applications: [
      {
        id: 'app-1',
        applicantName: 'Calon Reseller',
        companyOrStoreName: 'Warung Herbal Baru',
        email: 'calon@example.com',
        cityProvince: 'Semarang',
        partnershipTier: 'reseller',
        reviewStatus: 'pending_review',
        reviewedAt: null,
        createdAt: '2026-11-12 05:00:00',
      },
    ],
    products: [
      {
        id: 'prod-1',
        sku: 'DGO-HERB-01',
        name: 'DGOINKS Kunyit Asam Alami',
        categoryId: 'cat-1',
        categoryName: 'Minuman Herbal',
        priceAmount: 50000,
        currency: 'IDR',
        status: 'active',
        createdAt: '2026-10-01 00:00:00',
      },
      {
        id: 'prod-2',
        sku: 'DGO-HONEY-02',
        name: 'Madu Hutan Asli 250g',
        categoryId: 'cat-1',
        categoryName: 'Minuman Herbal',
        priceAmount: 100000,
        currency: 'IDR',
        status: 'active',
        createdAt: '2026-10-01 00:00:00',
      },
    ],
    orders: [
      // Verified paid order (Siti)
      {
        id: 'ord-1',
        orderNumber: 'ORD-20261110-001',
        buyerUserId: 'u-cust-1',
        buyerRoleCode: 'customer_member',
        buyerName: 'Siti Rahayu',
        guestName: null,
        fulfillmentPartnerId: 'p-dist-1',
        warehouseId: 'wh-1',
        orderChannel: 'direct',
        orderStatus: 'delivered',
        fulfillmentStatus: 'delivered',
        subtotalAmount: 200000,
        shippingCostAmount: 15000,
        discountAmount: 0,
        totalAmount: 215000,
        currency: 'IDR',
        idempotencyKey: 'idem-1',
        createdAt: '2026-11-10T04:00:00.000Z',
        updatedAt: '2026-11-11T04:00:00.000Z',
      },
      // Unpaid active order
      {
        id: 'ord-2',
        orderNumber: 'ORD-20261111-002',
        buyerUserId: 'u-cust-1',
        buyerRoleCode: 'customer_member',
        buyerName: 'Siti Rahayu',
        guestName: null,
        fulfillmentPartnerId: 'p-hub-1',
        warehouseId: 'wh-1',
        orderChannel: 'hub_pickup',
        orderStatus: 'awaiting_payment',
        fulfillmentStatus: 'pending',
        subtotalAmount: 100000,
        shippingCostAmount: 0,
        discountAmount: 0,
        totalAmount: 100000,
        currency: 'IDR',
        idempotencyKey: 'idem-2',
        createdAt: '2026-11-11T04:00:00.000Z',
        updatedAt: '2026-11-11T04:00:00.000Z',
      },
      // Cancelled order
      {
        id: 'ord-3',
        orderNumber: 'ORD-20261112-003',
        buyerUserId: 'u-cust-2',
        buyerRoleCode: 'customer_member',
        buyerName: 'Budi Santoso',
        guestName: null,
        fulfillmentPartnerId: null,
        warehouseId: 'wh-1',
        orderChannel: 'direct',
        orderStatus: 'cancelled',
        fulfillmentStatus: 'cancelled',
        subtotalAmount: 50000,
        shippingCostAmount: 10000,
        discountAmount: 0,
        totalAmount: 60000,
        currency: 'IDR',
        idempotencyKey: 'idem-3',
        createdAt: '2026-11-12T04:00:00.000Z',
        updatedAt: '2026-11-12T05:00:00.000Z',
      },
    ],
    orderItems: [
      {
        id: 'oi-1',
        orderId: 'ord-1',
        productId: 'prod-1',
        variantId: null,
        skuSnapshot: 'DGO-HERB-01',
        productNameSnapshot: 'DGOINKS Kunyit Asam Alami',
        unitPriceAmount: 50000,
        quantity: 4,
        lineTotalAmount: 200000,
      },
      {
        id: 'oi-2',
        orderId: 'ord-2',
        productId: 'prod-1',
        variantId: null,
        skuSnapshot: 'DGO-HERB-01',
        productNameSnapshot: 'DGOINKS Kunyit Asam Alami',
        unitPriceAmount: 50000,
        quantity: 2,
        lineTotalAmount: 100000,
      },
      {
        id: 'oi-3',
        orderId: 'ord-3',
        productId: 'prod-2',
        variantId: null,
        skuSnapshot: 'DGO-HONEY-02',
        productNameSnapshot: 'Madu Hutan Asli 250g',
        unitPriceAmount: 50000,
        quantity: 1,
        lineTotalAmount: 50000,
      },
    ],
    payments: [
      {
        id: 'pay-1',
        orderId: 'ord-1',
        paymentMethod: 'bank_transfer',
        paymentReference: 'TRF-001',
        amountPaid: 215000,
        currency: 'IDR',
        paymentStatus: 'paid',
        paidAt: '2026-11-10T05:00:00.000Z',
        createdAt: '2026-11-10T04:30:00.000Z',
      },
      // Pending verification payment on ord-2
      {
        id: 'pay-2',
        orderId: 'ord-2',
        paymentMethod: 'bank_transfer',
        paymentReference: 'TRF-002',
        amountPaid: 100000,
        currency: 'IDR',
        paymentStatus: 'pending_verification',
        paidAt: null,
        createdAt: '2026-11-11T05:00:00.000Z',
      },
    ],
    returns: [],
    inventoryBalances: [
      {
        id: 'ib-1',
        productId: 'prod-1',
        productName: 'DGOINKS Kunyit Asam Alami',
        productSku: 'DGO-HERB-01',
        categoryId: 'cat-1',
        warehouseId: 'wh-1',
        warehouseName: 'Gudang Utama',
        warehouseType: 'main',
        partnerProfileId: null,
        variantId: null,
        variantName: null,
        quantityAvailable: 46,
        quantityReserved: 0,
        quantityIncoming: 0,
        quantityOutgoing: 0,
        reorderThreshold: 10,
        updatedAt: '2026-11-10T05:00:00.000Z',
      },
      {
        id: 'ib-2',
        productId: 'prod-2',
        productName: 'Madu Hutan Asli 250g',
        productSku: 'DGO-HONEY-02',
        categoryId: 'cat-1',
        warehouseId: 'wh-1',
        warehouseName: 'Gudang Utama',
        warehouseType: 'main',
        partnerProfileId: null,
        variantId: null,
        variantName: null,
        quantityAvailable: 5,
        quantityReserved: 0,
        quantityIncoming: 0,
        quantityOutgoing: 0,
        reorderThreshold: 10,
        updatedAt: '2026-11-10T05:00:00.000Z',
      },
    ],
    inventoryMovements: [
      {
        id: 'mov-1',
        productId: 'prod-1',
        productName: 'DGOINKS Kunyit Asam Alami',
        warehouseId: 'wh-1',
        warehouseName: 'Gudang Utama',
        movementType: 'purchase_receipt',
        quantityDelta: 50,
        quantityBefore: 0,
        quantityAfter: 50,
        referenceType: 'goods_receipt',
        referenceId: 'gr-1',
        reason: 'Penerimaan PO awal',
        createdAt: '2026-11-01T05:00:00.000Z',
      },
      {
        id: 'mov-2',
        productId: 'prod-1',
        productName: 'DGOINKS Kunyit Asam Alami',
        warehouseId: 'wh-1',
        warehouseName: 'Gudang Utama',
        movementType: 'sales_deduction',
        quantityDelta: -4,
        quantityBefore: 50,
        quantityAfter: 46,
        referenceType: 'order',
        referenceId: 'ord-1',
        reason: 'Penjualan ORD-20261110-001',
        createdAt: '2026-11-10T06:00:00.000Z',
      },
      {
        id: 'mov-3',
        productId: 'prod-2',
        productName: 'Madu Hutan Asli 250g',
        warehouseId: 'wh-1',
        warehouseName: 'Gudang Utama',
        movementType: 'purchase_receipt',
        quantityDelta: 5,
        quantityBefore: 0,
        quantityAfter: 5,
        referenceType: 'goods_receipt',
        referenceId: 'gr-1',
        reason: 'Penerimaan PO awal',
        createdAt: '2026-11-01T05:00:00.000Z',
      },
    ],
    stockTransfers: [],
    purchaseOrders: [
      {
        id: 'po-1',
        poNumber: 'PO-20261101-001',
        supplierId: 'sup-1',
        supplierName: 'Koperasi Tani Herbal',
        targetWarehouseId: 'wh-1',
        warehouseName: 'Gudang Utama',
        status: 'received',
        subtotalAmount: 1500000,
        totalAmount: 1500000,
        currency: 'IDR',
        orderedAt: '2026-11-01T01:00:00.000Z',
        createdAt: '2026-11-01T01:00:00.000Z',
      },
    ],
    policies: [
      {
        id: 'pol-1',
        code: 'REF_DIRECT_10',
        policyStatus: 'active',
        mlmProhibited: true,
        applicablePartnerTier: 'distributor',
        applicableTransactionType: 'direct_referral_sale',
        calculationBasis: 'subtotal_excluding_shipping',
        commissionType: 'percentage',
        commissionRateBps: 1000, // 10%
        fixedAmount: null,
        minOrderAmount: 50000,
        maxLimitAmount: null,
        effectiveStartAt: null,
        effectiveEndAt: null,
        approvedByUserId: 'admin-1',
      },
    ],
    commissions: [
      {
        id: 'comm-1',
        commissionNumber: 'COM-20261110-001',
        partnerId: 'p-dist-1',
        partnerUserId: 'u-dist-1',
        partnerCode: 'DST-001',
        partnerName: 'PT Nusantara Distribusi',
        partnerTier: 'distributor',
        sourceOrderId: 'ord-1',
        sourceOrderNumber: 'ORD-20261110-001',
        sourcePaymentId: 'pay-1',
        policyId: 'pol-1',
        policyCode: 'REF_DIRECT_10',
        policyStatus: 'active',
        referralRelationshipId: 'ref-1',
        commissionType: 'percentage',
        calculationBasis: 'subtotal_excluding_shipping',
        eligibleBaseAmount: 200000,
        commissionAmount: 20000,
        currency: 'IDR',
        status: 'credited',
        calculatedAt: '2026-11-10T06:00:00.000Z',
      },
    ],
    wallets: [
      {
        id: 'wal-1',
        partnerId: 'p-dist-1',
        partnerCode: 'DST-001',
        partnerName: 'PT Nusantara Distribusi',
        partnerTier: 'distributor',
        availableBalance: 20000,
        pendingBalance: 0,
        reservedBalance: 0,
        totalCredited: 20000,
        totalDebited: 0,
        status: 'active',
      },
    ],
    walletLedger: [
      {
        id: 'wl-1',
        walletId: 'wal-1',
        partnerId: 'p-dist-1',
        partnerCode: 'DST-001',
        partnerName: 'PT Nusantara Distribusi',
        entryNumber: 'LED-001',
        transactionType: 'COMMISSION_CREDIT',
        direction: 'credit',
        amount: 20000,
        balanceBeforeAvailable: 0,
        balanceAfterAvailable: 20000,
        referenceType: 'commission',
        referenceId: 'comm-1',
        description: 'Kredit komisi COM-20261110-001',
        createdAt: '2026-11-10T06:05:00.000Z',
      },
    ],
    settlementBatches: [
      {
        id: 'sb-1',
        batchNumber: 'STL-001',
        partnerId: 'p-dist-1',
        partnerCode: 'DST-001',
        partnerName: 'PT Nusantara Distribusi',
        walletId: 'wal-1',
        currency: 'IDR',
        totalAmount: 15000,
        payoutChannelLabel: 'BCA Transfer Manual',
        externalReference: null,
        status: 'PENDING_APPROVAL',
        createdAt: '2026-11-11T02:00:00.000Z',
        paidAt: null,
        reconciledAt: null,
      },
    ],
    settlementItems: [
      {
        id: 'si-1',
        batchId: 'sb-1',
        commissionId: 'comm-1',
        description: 'Pencairan sebagian komisi',
        amount: 15000,
      },
    ],
    referralLinks: [
      {
        id: 'ref-1',
        referrerUserId: 'u-dist-1',
        referredUserId: 'u-cust-1',
        status: 'active',
        createdAt: '2026-11-05 03:00:00',
      },
    ],
  };

  const extra: ExtraReportTables = {
    warehouses: [
      { id: 'wh-1', code: 'WH-MAIN', name: 'Gudang Utama', partnerProfileId: null, warehouseType: 'main' },
    ],
    suppliers: [{ id: 'sup-1', code: 'SUP-01', name: 'Koperasi Tani Herbal' }],
    categories: [{ id: 'cat-1', name: 'Minuman Herbal' }],
    goodsReceipts: [
      {
        id: 'gr-1',
        receiptNumber: 'GR-001',
        purchaseOrderId: 'po-1',
        warehouseId: 'wh-1',
        receivedAt: '2026-11-01T05:00:00.000Z',
      },
    ],
    adminLogs: [
      {
        id: 'al-1',
        actorUserId: 'admin-1',
        actorEmail: 'admin@dgoinks.id',
        actorRole: 'super_admin',
        action: 'payment_verified',
        targetTable: 'payments',
        targetId: 'pay-1',
        createdAt: '2026-11-10T05:00:00.000Z',
      },
    ],
    financialAuditLogs: [
      {
        id: 'fal-1',
        actorUserId: 'fin-1',
        actorEmail: 'finance@dgoinks.id',
        actorRole: 'finance_officer',
        eventType: 'commission',
        action: 'commission_credited',
        targetTable: 'commission_records',
        targetId: 'comm-1',
        amount: 20000,
        createdAt: '2026-11-10T06:05:00.000Z',
      },
    ],
  };

  return { bundle, extra };
}

test('Asia/Jakarta date conversion handles UTC evening boundary (+07:00)', () => {
  assert.equal(toJakartaDayKey('2026-11-10T18:30:00.000Z'), '2026-11-11');
  const win = resolveBiDateWindow({ month: '11', year: '2026' });
  assert.equal(win.startDay, '2026-11-01');
  assert.equal(win.endDay, '2026-11-30');
  assert.equal(win.timezone, 'Asia/Jakarta');
});

test('Executive Dashboard computes all 17 KPIs accurately and never mixes revenue metrics', () => {
  const { bundle } = buildFixtureBundle();
  const win = resolveBiDateWindow({ period: 'all' });
  const metrics = computeExecutiveDashboardMetrics(bundle, win);

  assert.equal(metrics.kpis.length, 17);
  const byKey = new Map(metrics.kpis.map((k) => [k.key, k]));

  assert.equal(byKey.get('registered_customers')?.value, 2);
  assert.equal(byKey.get('active_partners')?.value, 3);
  assert.equal(byKey.get('active_distributors')?.value, 1);
  assert.equal(byKey.get('active_hubs')?.value, 1);
  assert.equal(byKey.get('active_resellers')?.value, 1);
  assert.equal(byKey.get('total_products')?.value, 2);
  assert.equal(byKey.get('total_orders')?.value, 3);
  assert.equal(byKey.get('verified_paid_orders')?.value, 1);
  assert.equal(byKey.get('order_value_by_status')?.value, 315000);
  assert.equal(byKey.get('verified_sales_value')?.value, 215000);
  assert.equal(byKey.get('total_available_stock')?.value, 51);
  assert.equal(byKey.get('low_stock_products')?.value, 1);
  assert.equal(byKey.get('supplier_purchase_transactions')?.value, 1);
  assert.equal(byKey.get('active_policy_commissions')?.value, 20000);
  assert.equal(byKey.get('ledger_wallet_balance')?.value, 20000);
  assert.equal(byKey.get('pending_settlements')?.value, 1);
  assert.equal(byKey.get('pending_partner_applications')?.value, 1);

  assert.equal(metrics.financialSeparation.totalOrderValueAllStatuses, 375000);
  assert.equal(metrics.financialSeparation.grossActiveOrderValue, 315000);
  assert.equal(metrics.financialSeparation.verifiedPaidSalesValue, 215000);
  assert.equal(metrics.financialSeparation.unpaidOrdersValue, 100000);
  assert.equal(metrics.financialSeparation.cancelledOrdersValue, 60000);
  assert.equal(metrics.financialSeparation.netVerifiedRevenue, 215000);
});

test('All 6 BI Pillars compute grounded DB insights without unsupported assumptions', () => {
  const { bundle } = buildFixtureBundle();
  const win = resolveBiDateWindow({ period: 'all' });

  const cust = computeCustomerAnalytics(bundle, win);
  assert.equal(cust.totalRegisteredCustomers, 2);
  assert.equal(cust.repeatCustomersCount, 1); // Siti placed 2 active orders

  const partner = computePartnerAnalytics(bundle, win);
  assert.equal(partner.activePartnersCount, 3);
  assert.equal(partner.tierCounts.distributor, 1);

  const sales = computeSalesAnalytics(bundle, win);
  assert.equal(sales.verifiedPaidRevenue, 215000);
  assert.equal(sales.grossActiveOrderValue, 315000);
  assert.equal(sales.cancelledValue, 60000);
  assert.equal(sales.averageOrderValue, 215000);

  const prod = computeProductAnalytics(bundle, win);
  assert.equal(prod.slowMovingProducts.length, 1); // prod-2 had only a cancelled order
  assert.equal(prod.slowMovingProducts[0].productId, 'prod-2');
  const prod2Need = prod.procurementNeeds.find((n) => n.productId === 'prod-2');
  assert.equal(prod2Need?.recommendedOrderQty, null); // no hallucinated forecast without sales history

  const inv = computeInventoryAnalytics(bundle, win);
  assert.equal(inv.totalAvailable, 51);
  assert.equal(inv.stockInUnits, 55);
  assert.equal(inv.stockOutUnits, 4);
  assert.ok(inv.ledgerReconciliation.every((r) => r.matched));

  const cw = computeCommissionWalletAnalytics(bundle, win);
  assert.equal(cw.directReferralOnlyEnforced, true);
  assert.equal(cw.creditedAmount, 20000);
  assert.equal(cw.ledgerDerivedAvailableTotal, 20000);
});

test('Reconciliation engine detects all discrepancy types and never misses anomalies', () => {
  const { bundle } = buildFixtureBundle();
  // Inject anomalies across orders, payments, commissions, wallet, settlements
  bundle.orders.push({
    id: 'ord-no-pay',
    orderNumber: 'ORD-NOPAY',
    buyerUserId: 'u-cust-2',
    buyerRoleCode: 'customer_member',
    buyerName: 'Budi',
    guestName: null,
    fulfillmentPartnerId: null,
    warehouseId: 'wh-1',
    orderChannel: 'direct',
    orderStatus: 'pending',
    fulfillmentStatus: 'pending',
    subtotalAmount: 50000,
    shippingCostAmount: 0,
    discountAmount: 0,
    totalAmount: 50000,
    currency: 'IDR',
    idempotencyKey: null,
    createdAt: '2026-11-12T06:00:00.000Z',
    updatedAt: '2026-11-12T06:00:00.000Z',
  });
  bundle.payments.push({
    id: 'pay-orphan',
    orderId: 'missing-ord',
    paymentMethod: 'qris',
    paymentReference: 'QR-ORPHAN',
    amountPaid: 45000,
    currency: 'IDR',
    paymentStatus: 'paid',
    paidAt: '2026-11-12T07:00:00.000Z',
    createdAt: '2026-11-12T07:00:00.000Z',
  });
  // Payment mismatch & duplicate payment on ord-1
  bundle.payments.push({
    id: 'pay-dup-mismatch',
    orderId: 'ord-1',
    paymentMethod: 'qris',
    paymentReference: 'QR-DUP',
    amountPaid: 10000,
    currency: 'IDR',
    paymentStatus: 'paid',
    paidAt: '2026-11-12T08:00:00.000Z',
    createdAt: '2026-11-12T08:00:00.000Z',
  });
  // Commission mismatch with wallet + policy
  bundle.commissions.push({
    id: 'comm-bad',
    commissionNumber: 'COM-BAD',
    partnerId: 'p-dist-1',
    partnerUserId: 'u-dist-1',
    partnerCode: 'DST-001',
    partnerName: 'PT Nusantara Distribusi',
    partnerTier: 'distributor',
    sourceOrderId: 'ord-3', // cancelled order!
    sourceOrderNumber: 'ORD-20261112-003',
    sourcePaymentId: null,
    policyId: 'pol-1',
    policyCode: 'REF_DIRECT_10',
    policyStatus: 'active',
    referralRelationshipId: null,
    commissionType: 'percentage',
    calculationBasis: 'subtotal_excluding_shipping',
    eligibleBaseAmount: 50000,
    commissionAmount: 5000,
    currency: 'IDR',
    status: 'credited',
    calculatedAt: '2026-11-12T09:00:00.000Z',
  });
  // Settlement item mismatch + unreconciled status
  bundle.settlementBatches[0].totalAmount = 99999;
  bundle.settlementBatches[0].status = 'PAID';

  const result = detectReconciliationDiscrepancies(bundle);
  const types = new Set(result.findings.map((f) => f.discrepancyType));

  assert.ok(types.has('order_without_payment'));
  assert.ok(types.has('orphan_payment'));
  assert.ok(types.has('unverified_payment'));
  assert.ok(types.has('duplicate_transaction'));
  assert.ok(types.has('payment_amount_mismatch'));
  assert.ok(types.has('commission_missing_source'));
  assert.ok(types.has('settlement_amount_mismatch'));
  assert.ok(types.has('unreconciled_settlement'));
});

test('Advanced Reporting Center enforces role scoping and generates identical CSV & valid PDF bytes', () => {
  const { bundle, extra } = buildFixtureBundle();

  // Enterprise scope sees all orders
  const adminReport = buildAdvancedReportDataset({
    bundle,
    extra,
    filters: { reportType: 'orders' },
    scope: resolveRoleDataScope({ userId: 'ceo-1', roleCode: 'ceo' }),
    creatorIdentity: 'CEO Utama (ceo@dgoinks.id)',
  });
  assert.equal(adminReport.rows.length, 3);

  // Hub partner scope sees ONLY orders fulfilled by or purchased by them (ord-2)
  const hubReport = buildAdvancedReportDataset({
    bundle,
    extra,
    filters: { reportType: 'orders' },
    scope: resolveRoleDataScope({
      userId: 'u-hub-1',
      roleCode: 'dgoinks_hub',
      partnerId: 'p-hub-1',
      partnerTier: 'dgoinks_hub',
    }),
    creatorIdentity: 'Hub Bandung (hub@example.com)',
  });
  assert.equal(hubReport.rows.length, 1);
  assert.equal(hubReport.rows[0][0], 'ORD-20261111-002');

  // Formula-safe CSV & valid PDF-1.4 parity
  const csv = buildSafeCsvContent(adminReport.headers, adminReport.rows);
  assert.ok(csv.includes('ORD-20261110-001'));

  const pdfBytes = buildReportPdfBytes({
    title: adminReport.title,
    periodLabel: adminReport.periodLabel,
    generatedAtWib: adminReport.generatedAtWib,
    filtersSummary: adminReport.appliedFiltersSummary,
    dataSource: adminReport.dataSource,
    creatorIdentity: adminReport.creatorIdentity,
    summaryItems: adminReport.summaryItems,
    headers: adminReport.headers,
    rows: adminReport.rows,
    totalsRow: adminReport.totalsRow,
  });
  const pdfText = new TextDecoder('latin1').decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('%%EOF'));
  assert.ok(pdfText.includes('ORD-20261110-001'));
  assert.ok(pdfText.includes('Laporan Pesanan Pelanggan'));
});
