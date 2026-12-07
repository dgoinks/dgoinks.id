import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HUB_MENU_KEYS,
  buildDefaultHubPermissions,
  parseHubPermissions,
  isHubMenuAllowed,
  canHubOperate,
  canHubSaveSetup,
  resolveHubOperationalLifecycle,
  validateHubApplicationInput,
  canTransitionHubDropshipStatus,
  canDispatchDropshipOrder,
  redactResellerPrivateFinancials,
  formatHubPickupCode,
  canTransitionHubPickupStatus,
  computeGoodsReceiptLine,
  computeStockOpnameVariance,
  validateHubUnitPriceAgainstCompanyBounds,
  validateHubPosCheckoutInput,
  computeHubOperationalReport,
} from './dgoinksHub';

describe('DGOINKS Hub Pure Domain Logic', () => {
  it('defines all 19 Admin-configurable Hub menus cleanly', () => {
    assert.equal(HUB_MENU_KEYS.length, 19);
    const defaults = buildDefaultHubPermissions({ pos: false });
    assert.equal(isHubMenuAllowed(defaults, 'dashboard'), true);
    assert.equal(isHubMenuAllowed(defaults, 'pos'), false);

    const parsed = parseHubPermissions(JSON.stringify({ reports: false, training: true }));
    assert.equal(parsed.reports, false);
    assert.equal(parsed.inventory, true);
  });

  it('enforces Hub activation lifecycle and operational guard', () => {
    assert.equal(
      resolveHubOperationalLifecycle({ applicationStatus: 'application_submitted' }),
      'APPLICATION_SUBMITTED'
    );
    assert.equal(
      resolveHubOperationalLifecycle({
        partnerTier: 'dgoinks_hub',
        verificationStatus: 'approved',
        hubOperationalStatus: 'APPROVED',
      }),
      'APPROVED'
    );
    assert.equal(canHubOperate('APPROVED', 'approved'), false);
    assert.equal(canHubSaveSetup('APPROVED'), true);
    assert.equal(canHubOperate('ACTIVE', 'approved'), true);
    assert.equal(canHubOperate('SUSPENDED', 'approved'), false);
    assert.equal(canHubOperate('TERMINATED', 'terminated'), false);
  });

  it('validates Hub registration inputs without inventing fees or deposits', () => {
    const invalid = validateHubApplicationInput({
      ownerName: 'A',
      hubName: 'H',
      streetAddress: 'Jl',
      cityProvince: 'JKT',
      district: '',
      operationalPhone: '123',
      email: 'bad',
      storageCapacityNote: 'x',
      operatingHours: '1',
      businessSummary: 'short',
      documentReferences: [],
      acceptTerms: false,
    });
    assert.equal(invalid.valid, false);
    assert.ok(invalid.errors.documentReferences);

    const valid = validateHubApplicationInput({
      ownerName: 'Budi Hartono',
      hubName: 'DGOINKS Hub Bandung Selatan',
      streetAddress: 'Jl. Buah Batu No. 120, Bandung',
      cityProvince: 'Bandung, Jawa Barat',
      district: 'Lengkong',
      operationalPhone: '081234567890',
      email: 'hub.bandung@example.com',
      storageCapacityNote: 'Ruang kering 30 m2 ber-AC dengan rak khusus stok makanan/minuman',
      operatingHours: 'Senin-Sabtu 08:00-17:00 WIB',
      businessSummary: 'Siap melayani pengambilan pesanan, dropship reseller, dan konsultasi produk.',
      documentReferences: ['NIB-HUB-BANDUNG-2026.pdf'],
      acceptTerms: true,
    });
    assert.equal(valid.valid, true);
  });

  it('enforces Dropship state transitions, payment verification before dispatch, and financial privacy', () => {
    assert.equal(canTransitionHubDropshipStatus('RESERVED', 'PROCESSING'), true);
    assert.equal(canTransitionHubDropshipStatus('DELIVERED', 'SHIPPED'), false);

    const blockedDispatch = canDispatchDropshipOrder({
      nextStatus: 'SHIPPED',
      paymentStatus: 'unpaid',
    });
    assert.equal(blockedDispatch.allowed, false);

    const allowedDispatch = canDispatchDropshipOrder({
      nextStatus: 'SHIPPED',
      paymentStatus: 'paid',
    });
    assert.equal(allowedDispatch.allowed, true);

    const sanitized = redactResellerPrivateFinancials({
      id: 'ord-1',
      orderNumber: 'DGO-123',
      estimatedGrossProfit: 45000,
      resellerSellingMargin: 15000,
      resellerWalletBalance: 900000,
    });
    assert.equal('estimatedGrossProfit' in sanitized, false);
    assert.equal('resellerSellingMargin' in sanitized, false);
    assert.equal('resellerWalletBalance' in sanitized, false);
    assert.equal(sanitized.orderNumber, 'DGO-123');
  });

  it('formats Pickup Point codes and verifies transitions', () => {
    assert.equal(formatHubPickupCode('a1b2c3d4ff'), 'PKP-A1B2C3D4');
    assert.equal(canTransitionHubPickupStatus('ALLOCATED', 'READY_FOR_PICKUP'), true);
    assert.equal(canTransitionHubPickupStatus('READY_FOR_PICKUP', 'PICKED_UP'), true);
    assert.equal(canTransitionHubPickupStatus('PICKED_UP', 'READY_FOR_PICKUP'), false);
  });

  it('computes Goods Receipt discrepancies, sellable vs damaged deltas, and Stock Opname variance', () => {
    const grn = computeGoodsReceiptLine({
      quantityExpected: 20,
      quantityReceivedGood: 17,
      quantityDamaged: 2,
    });
    assert.equal(grn.valid, true);
    assert.equal(grn.sellableDelta, 17);
    assert.equal(grn.unsellableDelta, 2);
    assert.equal(grn.discrepancyQty, -1);
    assert.equal(grn.hasDiscrepancy, true);
    assert.equal(grn.discrepancyKind, 'mixed');

    const opname = computeStockOpnameVariance({
      systemAvailableQty: 15,
      physicalCountedQty: 13,
    });
    assert.equal(opname.valid, true);
    assert.equal(opname.varianceQty, -2);
    assert.equal(opname.needsCorrectionRequest, true);
  });

  it('blocks unauthorized Hub price overrides and enforces POS cash permission gating', () => {
    const unauthorizedOverride = validateHubUnitPriceAgainstCompanyBounds({
      companyRetailPrice: 150000,
      authorizedTierPrice: 120000,
      submittedUnitPrice: 95000,
    });
    assert.equal(unauthorizedOverride.valid, false);

    const cashDisabled = validateHubPosCheckoutInput({
      buyerType: 'guest_customer',
      fulfillmentKind: 'direct_sale',
      buyerName: 'Tamu Walk-in',
      paymentMethod: 'cash',
      cashPaymentEnabled: false,
      cashAmountReceived: 200000,
      totalAmount: 150000,
      itemsCount: 1,
    });
    assert.equal(cashDisabled.valid, false);

    const cashOk = validateHubPosCheckoutInput({
      buyerType: 'guest_customer',
      fulfillmentKind: 'direct_sale',
      buyerName: 'Tamu Walk-in',
      paymentMethod: 'cash',
      cashPaymentEnabled: true,
      cashAmountReceived: 200000,
      totalAmount: 150000,
      itemsCount: 1,
    });
    assert.equal(cashOk.valid, true);
    assert.equal(cashOk.changeAmount, 50000);
  });

  it('strictly separates Hub sales, stock purchases, operational costs, shipping, gross profit, and approved commissions', () => {
    const report = computeHubOperationalReport({
      posSalesTotal: 500000,
      resellerStockSalesTotal: 800000,
      onlineAndPickupSalesTotal: 300000,
      stockPurchaseTotal: 1100000,
      operationalCostTotal: 120000,
      shippingCostTotal: 45000,
      verifiedCogsTotal: 1050000,
      approvedCommissionTotal: 0,
    });
    assert.equal(report.salesTotal, 1600000);
    assert.equal(report.stockPurchaseTotal, 1100000);
    assert.equal(report.operationalCostTotal, 120000);
    assert.equal(report.shippingCostTotal, 45000);
    assert.equal(report.grossProfitAmount, 550000);
    assert.equal(report.approvedCommissionTotal, 0);
  });

  it('enforces 15-stage Hub Procurement transitions, over-ship prevention & Hub delivery tariff governance', async () => {
    const mod = await import('./dgoinksHub');
    assert.equal(mod.HUB_PROCUREMENT_STATUSES.length, 15);
    assert.equal(mod.normalizeHubProcurementStatus('dispatched'), 'SHIPPED');
    assert.equal(mod.canTransitionHubProcurementStatus('DRAFT', 'SUBMITTED'), true);
    assert.equal(mod.canTransitionHubProcurementStatus('SHIPPED', 'PARTIALLY_RECEIVED'), true);
    assert.equal(mod.canTransitionHubProcurementStatus('RECEIVED', 'COMPLETED'), true);
    assert.equal(mod.canTransitionHubProcurementStatus('COMPLETED', 'CANCELLED'), false);

    const overShip = mod.validateProcurementDispatchQuantities(
      [{ id: 'item-1', productNameSnapshot: 'Jahe', quantityOrdered: 10 }],
      { 'item-1': 12 }
    );
    assert.equal(overShip.valid, false);

    const validShip = mod.validateProcurementDispatchQuantities(
      [{ id: 'item-1', productNameSnapshot: 'Jahe', quantityOrdered: 10 }],
      { 'item-1': 8 }
    );
    assert.equal(validShip.valid, true);
    assert.equal(validShip.lines[0].dispatchQty, 8);

    const unconfiguredDeliv = mod.resolveHubDeliveryTariff({
      deliveryEnabled: true,
      tariffMode: 'unconfigured',
      flatFeeAmount: null,
      coverageAreas: ['Bandung'],
      customerCity: 'Bandung',
    });
    assert.equal(unconfiguredDeliv.allowed, false);

    const flatDeliv = mod.resolveHubDeliveryTariff({
      deliveryEnabled: true,
      tariffMode: 'flat',
      flatFeeAmount: 15000,
      coverageAreas: ['Bandung Selatan', 'Lengkong'],
      customerCity: 'Bandung',
      customerDistrict: 'Lengkong',
    });
    assert.equal(flatDeliv.allowed, true);
    assert.equal(flatDeliv.shippingFeeAmount, 15000);

    const outOfArea = mod.resolveHubDeliveryTariff({
      deliveryEnabled: true,
      tariffMode: 'flat',
      flatFeeAmount: 15000,
      coverageAreas: ['Bandung Selatan'],
      customerCity: 'Surabaya',
    });
    assert.equal(outOfArea.allowed, false);
    assert.equal(outOfArea.coverageMatched, false);
  });
});

