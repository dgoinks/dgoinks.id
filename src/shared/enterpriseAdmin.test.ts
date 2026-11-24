import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  buildSafeCsvContent,
  computeEnterpriseSalesMetrics,
  escapeCsvCell,
  evaluatePermissionFromGrants,
  evaluateUserManagementAction,
  isEnterpriseConsoleRole,
  resolveDateRangeWindow,
} from './enterpriseAdmin';

describe('Enterprise Administration Shared Domain Logic', () => {
  test('isEnterpriseConsoleRole distinguishes console staff from members and partners', () => {
    assert.equal(isEnterpriseConsoleRole('super_admin'), true);
    assert.equal(isEnterpriseConsoleRole('admin'), true);
    assert.equal(isEnterpriseConsoleRole('finance_officer'), true);
    assert.equal(isEnterpriseConsoleRole('reporting_officer'), true);
    assert.equal(isEnterpriseConsoleRole('customer_member'), false);
    assert.equal(isEnterpriseConsoleRole('distributor'), false);
    assert.equal(isEnterpriseConsoleRole('customer_member', ['inventory_manager']), true);
    assert.equal(isEnterpriseConsoleRole(null, []), false);
  });

  test('evaluatePermissionFromGrants enforces exact action, manage wildcard, and super_admin', () => {
    const grants = [
      { roleCode: 'order_manager', moduleKey: 'orders', actionKey: 'view' },
      { roleCode: 'order_manager', moduleKey: 'fulfillment', actionKey: 'manage' },
      { roleCode: 'finance_officer', moduleKey: 'orders', actionKey: 'approve' },
    ];

    assert.equal(evaluatePermissionFromGrants(['order_manager'], grants, 'orders', 'view'), true);
    assert.equal(evaluatePermissionFromGrants(['order_manager'], grants, 'orders', 'approve'), false);
    assert.equal(evaluatePermissionFromGrants(['order_manager'], grants, 'fulfillment', 'update'), true);
    assert.equal(evaluatePermissionFromGrants(['finance_officer'], grants, 'orders', 'approve'), true);
    assert.equal(evaluatePermissionFromGrants(['custom_empty_role'], grants, 'dashboard', 'view'), false);
    assert.equal(evaluatePermissionFromGrants(['super_admin'], grants, 'roles', 'manage'), true);
  });

  test('evaluateUserManagementAction enforces anti-escalation and self-suspension rules', () => {
    // Non-admin cannot manage users
    assert.equal(
      evaluateUserManagementAction({
        actorUserId: 'u1',
        actorRoleCode: 'inventory_manager',
        targetUserId: 'u2',
        targetCurrentRoleCode: 'customer_member',
        nextStatus: 'suspended',
      }).allowed,
      false
    );

    // Self-suspension blocked even for super_admin
    assert.equal(
      evaluateUserManagementAction({
        actorUserId: 'sa1',
        actorRoleCode: 'super_admin',
        targetUserId: 'sa1',
        targetCurrentRoleCode: 'super_admin',
        nextStatus: 'suspended',
      }).allowed,
      false
    );

    // Admin cannot assign super_admin or admin or suspend users or touch super_admin
    assert.equal(
      evaluateUserManagementAction({
        actorUserId: 'adm1',
        actorRoleCode: 'admin',
        targetUserId: 'u2',
        targetCurrentRoleCode: 'customer_member',
        nextRoleCode: 'super_admin',
      }).allowed,
      false
    );
    assert.equal(
      evaluateUserManagementAction({
        actorUserId: 'adm1',
        actorRoleCode: 'admin',
        targetUserId: 'u2',
        targetCurrentRoleCode: 'customer_member',
        nextRoleCode: 'admin',
      }).allowed,
      false
    );
    assert.equal(
      evaluateUserManagementAction({
        actorUserId: 'adm1',
        actorRoleCode: 'admin',
        targetUserId: 'u2',
        targetCurrentRoleCode: 'customer_member',
        nextStatus: 'suspended',
      }).allowed,
      false
    );
    assert.equal(
      evaluateUserManagementAction({
        actorUserId: 'adm1',
        actorRoleCode: 'admin',
        targetUserId: 'sa1',
        targetCurrentRoleCode: 'super_admin',
        nextRoleCode: 'order_manager',
      }).allowed,
      false
    );

    // Super Admin can promote/suspend other users
    assert.equal(
      evaluateUserManagementAction({
        actorUserId: 'sa1',
        actorRoleCode: 'super_admin',
        targetUserId: 'u2',
        targetCurrentRoleCode: 'customer_member',
        nextRoleCode: 'finance_officer',
        nextStatus: 'active',
      }).allowed,
      true
    );
    assert.equal(
      evaluateUserManagementAction({
        actorUserId: 'sa1',
        actorRoleCode: 'super_admin',
        targetUserId: 'u2',
        targetCurrentRoleCode: 'finance_officer',
        nextStatus: 'suspended',
      }).allowed,
      true
    );
  });

  test('resolveDateRangeWindow computes UTC date ranges accurately', () => {
    const fixedNow = new Date('2026-11-17T14:30:00.000Z');
    const today = resolveDateRangeWindow('today', undefined, undefined, fixedNow);
    assert.equal(today.startIso, '2026-11-17T00:00:00.000Z');
    assert.equal(today.endIso, '2026-11-17T23:59:59.999Z');

    const month = resolveDateRangeWindow('month', undefined, undefined, fixedNow);
    assert.equal(month.startIso, '2026-11-01T00:00:00.000Z');

    const custom = resolveDateRangeWindow('custom', '2026-11-05', '2026-11-10', fixedNow);
    assert.equal(custom.startIso, '2026-11-05T00:00:00.000Z');
    assert.equal(custom.endIso, '2026-11-10T23:59:59.999Z');

    // Invalid custom range (from > to) falls back to custom preset normalization -> month
    const badCustom = resolveDateRangeWindow('custom', '2026-11-15', '2026-11-10', fixedNow);
    assert.equal(badCustom.preset, 'month');
  });

  test('computeEnterpriseSalesMetrics distinguishes Gross vs Verified Revenue without double-counting', () => {
    const orders = [
      {
        id: 'o1',
        orderNumber: 'ORD-1',
        orderStatus: 'paid',
        totalAmount: 200000,
        currency: 'IDR',
        buyerUserId: 'u1',
        orderChannel: 'web',
        createdAt: '2026-11-17T08:00:00.000Z',
      },
      {
        id: 'o2',
        orderNumber: 'ORD-2',
        orderStatus: 'pending',
        totalAmount: 150000,
        currency: 'IDR',
        buyerUserId: null,
        orderChannel: 'web',
        createdAt: '2026-11-17T09:00:00.000Z',
      },
      {
        id: 'o3',
        orderNumber: 'ORD-3',
        orderStatus: 'cancelled',
        totalAmount: 300000,
        currency: 'IDR',
        buyerUserId: 'u1',
        orderChannel: 'web',
        createdAt: '2026-11-17T10:00:00.000Z',
      },
      {
        id: 'o4',
        orderNumber: 'ORD-4',
        orderStatus: 'returned',
        totalAmount: 100000,
        currency: 'IDR',
        buyerUserId: 'u2',
        orderChannel: 'web',
        createdAt: '2026-11-17T11:00:00.000Z',
      },
    ];

    // Duplicate paid payment records for o1 and a stale paid record on cancelled o3 must NOT double-count or inflate verified revenue
    const payments = [
      { orderId: 'o1', paymentStatus: 'paid', amountPaid: 200000 },
      { orderId: 'o1', paymentStatus: 'paid', amountPaid: 200000 },
      { orderId: 'o2', paymentStatus: 'unpaid', amountPaid: 0 },
      { orderId: 'o3', paymentStatus: 'paid', amountPaid: 300000 },
    ];

    const summary = computeEnterpriseSalesMetrics(orders, payments, 'Today');
    assert.equal(summary.ordersCount, 4);
    assert.equal(summary.grossOrderValue, 350000); // 200k + 150k (excludes cancelled 300k & returned 100k)
    assert.equal(summary.verifiedRevenue, 200000); // o1 paid once; o3 cancelled excluded
    assert.equal(summary.pendingPaymentValue, 150000);
    assert.equal(summary.cancelledOrderValue, 400000);
    assert.equal(summary.verifiedPaidOrdersCount, 1);
    assert.equal(summary.pendingPaymentOrdersCount, 1);
    assert.equal(summary.cancelledOrReturnedCount, 2);
  });

  test('escapeCsvCell & buildSafeCsvContent neutralize formula injection', () => {
    assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(escapeCsvCell('+123'), "'+123");
    assert.equal(escapeCsvCell('-cmd'), "'-cmd");
    assert.equal(escapeCsvCell('@evil'), "'@evil");
    assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');

    const csv = buildSafeCsvContent(['Name', 'Note'], [['=CMD()', 'Safe, value']]);
    assert.equal(csv, 'Name,Note\r\n\'=CMD(),"Safe, value"');
  });
});
