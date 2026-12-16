import crypto from 'node:crypto';
import type { Express, NextFunction, Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  activityLogs,
  administrativeNotifications,
  auditLogs,
  commissionPolicies,
  financeModuleSettings,
  fulfillments,
  hubProfiles,
  inventoryBalances,
  inventoryMovements,
  notificationRecipients,
  orderItems,
  orders,
  orderStatusHistory,
  organizationScopes,
  partnerApplications,
  partnerApprovalHistory,
  partnerProfiles,
  payments,
  pricingChangeProposals,
  productCategories,
  products,
  productVariants,
  resellerPackageOrders,
  rolePermissions,
  roles,
  systemSettings,
  userProfiles,
  userRoles,
  users,
  userSessions,
  warehouses,
} from '../db/schema';
import {
  buildSafeCsvContent,
  computeEnterpriseSalesMetrics,
  ENTERPRISE_ACTIONS,
  ENTERPRISE_MODULE_DEFINITIONS,
  ENTERPRISE_MODULES,
  evaluatePermissionFromGrants,
  evaluateUserManagementAction,
  isEnterpriseConsoleRole,
  resolveDateRangeWindow,
  SYSTEM_SETTING_GROUPS,
  type EnterpriseActionKey,
  type EnterpriseModuleKey,
} from '../shared/enterpriseAdmin';
import { maskBankAccountNumber } from '../shared/hubHybridPayment';
import { hasOperationalCapability } from '../shared/operations';
import { emitAdminNotification } from './enterpriseNotifications';
import { createAndQueueBusinessNotification } from './notificationEngine';
import { evaluateAndRecordOrderCommissions, writeFinancialAuditLog } from './prompt6FinanceRoutes';
import {
  requireSameOriginForCookieMutation,
  resolveSessionUser,
  writeAuditLog,
  type AuthedRequest,
  type DbInstance,
} from './stage2Routes';

interface LoadedGrant {
  roleCode: string;
  moduleKey: string;
  actionKey: string;
  dataScope: string;
  orgScopeId: string | null;
}

const VALID_MODULE_SET = new Set<string>(ENTERPRISE_MODULES);
const VALID_ACTION_SET = new Set<string>(ENTERPRISE_ACTIONS);

function parsePagination(query: Record<string, unknown>): {
  page: number;
  pageSize: number;
  offset: number;
} {
  const pageRaw = Number(query.page ?? 1);
  const sizeRaw = Number(query.pageSize ?? 20);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  const pageSize =
    Number.isFinite(sizeRaw) && sizeRaw >= 1 ? Math.min(100, Math.floor(sizeRaw)) : 20;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function sanitizeAuditDetails(detailsJson: string | null): string | null {
  if (!detailsJson) return null;
  try {
    const parsed = JSON.parse(detailsJson);
    if (!parsed || typeof parsed !== 'object') return detailsJson;
    const scrub = (obj: Record<string, unknown>): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (/password|token|secret|hash|auth/i.test(k)) {
          out[k] = '[REDACTED]';
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
          out[k] = scrub(v as Record<string, unknown>);
        } else {
          out[k] = v;
        }
      }
      return out;
    };
    return JSON.stringify(scrub(parsed as Record<string, unknown>));
  } catch {
    return detailsJson;
  }
}

export async function resolveUserGrants(
  db: DbInstance,
  user: NonNullable<AuthedRequest['authUser']>
): Promise<{
  roleCodes: string[];
  isSuperAdmin: boolean;
  grants: LoadedGrant[];
}> {
  const roleCodes = Array.from(new Set([user.roleCode, ...(user.secondaryRoles ?? [])]));
  const isSuperAdmin = roleCodes.includes('super_admin');

  const rows = await db
    .select({
      roleCode: roles.code,
      moduleKey: rolePermissions.moduleKey,
      actionKey: rolePermissions.actionKey,
      dataScope: rolePermissions.dataScope,
      orgScopeId: rolePermissions.orgScopeId,
    })
    .from(rolePermissions)
    .innerJoin(roles, eq(rolePermissions.roleId, roles.id))
    .where(inArray(roles.code, roleCodes));

  return {
    roleCodes,
    isSuperAdmin,
    grants: rows,
  };
}

export function requireEnterprisePermission(
  moduleKey: EnterpriseModuleKey,
  actionKey: EnterpriseActionKey
) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    try {
      const user = await resolveSessionUser(req);
      if (!user) {
        return res.status(401).json({
          ok: false,
          message: 'Authentication required. Please sign in to continue.',
        });
      }

      const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, user);
      const hasAnyEnterpriseRole =
        isEnterpriseConsoleRole(user.roleCode, user.secondaryRoles) || grants.length > 0;

      if (!hasAnyEnterpriseRole) {
        return res.status(403).json({
          ok: false,
          message: 'Enterprise Administration Console access requires an authorized staff role.',
        });
      }

      const allowed =
        isSuperAdmin || evaluatePermissionFromGrants(roleCodes, grants, moduleKey, actionKey);
      if (!allowed) {
        return res.status(403).json({
          ok: false,
          message: `Insufficient RBAC permission: "${moduleKey}.${actionKey}" is required.`,
        });
      }

      req.authUser = user;
      return next();
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to verify RBAC permissions.',
      });
    }
  };
}

export function registerEnterpriseAdminRoutes(app: Express) {
  // ---------------------------------------------------------------------------
  // 1. Enterprise Session Permissions & Navigation Gate
  // ---------------------------------------------------------------------------
  app.get('/api/enterprise/me-permissions', async (req: AuthedRequest, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({ ok: false, message: config.message });
    }

    const user = await resolveSessionUser(req);
    if (!user) {
      return res.status(401).json({ ok: false, message: 'Authentication required.' });
    }

    const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, user);
    const hasAccess =
      isSuperAdmin || isEnterpriseConsoleRole(user.roleCode, user.secondaryRoles) || grants.length > 0;
    if (!hasAccess) {
      return res.status(403).json({
        ok: false,
        message: 'Enterprise Control Center access requires an authorized administrative or operational role.',
      });
    }

    const effectiveGrants = isSuperAdmin
      ? ENTERPRISE_MODULE_DEFINITIONS.flatMap((m) =>
          m.actions.map((actionKey) => ({
            moduleKey: m.key,
            actionKey,
            dataScope: 'all',
          }))
        )
      : grants;

    const unreadRows = await db
      .select({ total: sql<number>`COUNT(*)` })
      .from(notificationRecipients)
      .where(
        and(
          eq(notificationRecipients.recipientUserId, user.id),
          eq(notificationRecipients.isRead, false)
        )
      );

    return res.json({
      ok: true,
      user: {
        id: user.id,
        memberId: user.memberId,
        fullName: user.fullName,
        email: user.email,
        roleCode: user.roleCode,
        roleLabel: user.roleLabel,
        secondaryRoles: user.secondaryRoles,
      },
      roleCodes,
      isSuperAdmin,
      grants: effectiveGrants,
      unreadNotifications: Number(unreadRows[0]?.total ?? 0),
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Enterprise Overview & Sales Performance Analytics
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/overview',
    requireEnterprisePermission('dashboard', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const period = typeof req.query.period === 'string' ? req.query.period : 'month';
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
      const windowBounds = resolveDateRangeWindow(period, dateFrom, dateTo);

      try {
        const [
          userRoleRows,
          partnerRows,
          productRows,
          warehouseRows,
          openAppRows,
          lowStockRows,
          unreadNotifRows,
          allOrders,
          allPayments,
          allOrderItems,
          pendingPricingRows,
        ] = await Promise.all([
          db
            .select({
              id: users.id,
              roleCode: roles.code,
              accountStatus: users.accountStatus,
            })
            .from(users)
            .innerJoin(roles, eq(users.roleId, roles.id)),
          db
            .select({
              id: partnerProfiles.id,
              partnerTier: partnerProfiles.partnerTier,
              verificationStatus: partnerProfiles.verificationStatus,
            })
            .from(partnerProfiles),
          db
            .select({
              id: products.id,
              status: products.status,
            })
            .from(products),
          db
            .select({
              id: warehouses.id,
              status: warehouses.status,
            })
            .from(warehouses),
          db
            .select({ total: sql<number>`COUNT(*)` })
            .from(partnerApplications)
            .where(inArray(partnerApplications.reviewStatus, ['pending_review', 'under_review'])),
          db
            .select({
              productId: inventoryBalances.productId,
              productName: products.name,
              productSku: products.sku,
              warehouseName: warehouses.name,
              quantityAvailable: inventoryBalances.quantityAvailable,
              reorderThreshold: inventoryBalances.reorderThreshold,
            })
            .from(inventoryBalances)
            .innerJoin(products, eq(inventoryBalances.productId, products.id))
            .innerJoin(warehouses, eq(inventoryBalances.warehouseId, warehouses.id))
            .where(sql`${inventoryBalances.quantityAvailable} <= ${inventoryBalances.reorderThreshold}`)
            .orderBy(asc(inventoryBalances.quantityAvailable))
            .limit(8),
          db
            .select({ total: sql<number>`COUNT(*)` })
            .from(notificationRecipients)
            .where(
              and(
                eq(notificationRecipients.recipientUserId, user.id),
                eq(notificationRecipients.isRead, false)
              )
            ),
          db
            .select({
              id: orders.id,
              orderNumber: orders.orderNumber,
              orderStatus: orders.orderStatus,
              fulfillmentStatus: orders.fulfillmentStatus,
              totalAmount: orders.totalAmount,
              currency: orders.currency,
              buyerUserId: orders.buyerUserId,
              buyerName: users.fullName,
              guestName: orders.guestName,
              orderChannel: orders.orderChannel,
              createdAt: orders.createdAt,
            })
            .from(orders)
            .leftJoin(users, eq(orders.buyerUserId, users.id))
            .orderBy(desc(orders.createdAt)),
          db
            .select({
              orderId: payments.orderId,
              paymentStatus: payments.paymentStatus,
              amountPaid: payments.amountPaid,
            })
            .from(payments),
          db
            .select({
              orderId: orderItems.orderId,
              productId: orderItems.productId,
              productNameSnapshot: orderItems.productNameSnapshot,
              quantity: orderItems.quantity,
              lineTotalAmount: orderItems.lineTotalAmount,
            })
            .from(orderItems),
          db
            .select({ total: sql<number>`COUNT(*)` })
            .from(pricingChangeProposals)
            .where(
              inArray(pricingChangeProposals.status, [
                'PENDING_FINANCE_REVIEW',
                'PENDING_SUPER_ADMIN_APPROVAL',
              ])
            ),
        ]);

        const ordersInWindow = allOrders.filter(
          (o) => o.createdAt >= windowBounds.startIso && o.createdAt <= windowBounds.endIso
        );
        const orderIdsInWindow = new Set(ordersInWindow.map((o) => o.id));
        const paymentsInWindow = allPayments.filter((p) => orderIdsInWindow.has(p.orderId));

        const salesMetrics = computeEnterpriseSalesMetrics(
          ordersInWindow,
          paymentsInWindow,
          windowBounds.label
        );
        const allTimeSales = computeEnterpriseSalesMetrics(allOrders, allPayments, 'All Time');

        // Top products in period (excluding cancelled / returned orders)
        const excludedOrderIds = new Set(
          ordersInWindow
            .filter((o) => o.orderStatus === 'cancelled' || o.orderStatus === 'returned')
            .map((o) => o.id)
        );
        const prodAgg = new Map<
          string,
          { productId: string; name: string; unitsSold: number; grossAmount: number }
        >();
        for (const item of allOrderItems) {
          if (!orderIdsInWindow.has(item.orderId) || excludedOrderIds.has(item.orderId)) continue;
          const entry = prodAgg.get(item.productId) ?? {
            productId: item.productId,
            name: item.productNameSnapshot,
            unitsSold: 0,
            grossAmount: 0,
          };
          entry.unitsSold += item.quantity;
          entry.grossAmount += item.lineTotalAmount;
          prodAgg.set(item.productId, entry);
        }
        const topProducts = Array.from(prodAgg.values())
          .sort((a, b) => b.unitsSold - a.unitsSold)
          .slice(0, 6);

        const payMap = new Map(allPayments.map((p) => [p.orderId, p.paymentStatus]));
        const recentOrders = allOrders.slice(0, 8).map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          buyerName: o.buyerName ?? o.guestName ?? 'Guest Customer',
          orderChannel: o.orderChannel,
          orderStatus: o.orderStatus,
          paymentStatus: payMap.get(o.id) ?? 'unpaid',
          totalAmount: o.totalAmount,
          currency: o.currency,
          createdAt: o.createdAt,
        }));

        const approvedPartners = partnerRows.filter((p) => p.verificationStatus === 'approved');
        const activeOnlyPartners = approvedPartners.filter((p) =>
          ['reseller', 'dgoinks_hub', 'supplier'].includes(p.partnerTier)
        );
        const pendingOrdersCount = allOrders.filter((o) =>
          ['pending', 'awaiting_payment', 'pending_payment', 'payment_pending_verification'].includes(
            o.orderStatus
          )
        ).length;

        const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
        const nowWib = new Date(Date.now() + WIB_OFFSET_MS);
        const todayWibKey = nowWib.toISOString().slice(0, 10);
        const yesterdayWibKey = new Date(nowWib.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const toWibDay = (iso: string) => {
          const ms = Date.parse(iso);
          return Number.isFinite(ms) ? new Date(ms + WIB_OFFSET_MS).toISOString().slice(0, 10) : iso.slice(0, 10);
        };
        const todayOrdersCount = allOrders.filter((o) => toWibDay(o.createdAt) === todayWibKey).length;
        const yesterdayOrdersCount = allOrders.filter((o) => toWibDay(o.createdAt) === yesterdayWibKey).length;
        const openPartnerApplicationsCount = Number(openAppRows[0]?.total ?? 0);
        const pendingPricingApprovalsCount = Number(pendingPricingRows[0]?.total ?? 0);

        return res.json({
          ok: true,
          window: windowBounds,
          kpis: {
            totalUsers: userRoleRows.length,
            activeUsers: userRoleRows.filter((u) => u.accountStatus === 'active').length,
            registeredMembers: userRoleRows.filter((u) => u.roleCode === 'customer_member').length,
            activePartners: activeOnlyPartners.length,
            distributorsCount: 0,
            historicalDistributorsCount: approvedPartners.filter((p) => p.partnerTier === 'distributor').length,
            hubsCount: activeOnlyPartners.filter((p) => p.partnerTier === 'dgoinks_hub').length,
            resellersCount: activeOnlyPartners.filter((p) => p.partnerTier === 'reseller').length,
            totalProducts: productRows.length,
            activeProducts: productRows.filter((p) => p.status === 'active').length,
            totalOrders: allOrders.length,
            todayOrdersCount,
            yesterdayOrdersCount,
            pendingOrders: pendingOrdersCount,
            warehousesCount: warehouseRows.filter((w) => w.status === 'active').length,
            openPartnerApplications: openPartnerApplicationsCount,
            pendingPricingApprovalsCount,
            totalPendingApprovalsCount: openPartnerApplicationsCount + pendingPricingApprovalsCount,
            lowStockCount: lowStockRows.length,
            unreadNotifications: Number(unreadNotifRows[0]?.total ?? 0),
          },
          sales: salesMetrics,
          allTimeSales: {
            grossOrderValue: allTimeSales.grossOrderValue,
            verifiedRevenue: allTimeSales.verifiedRevenue,
            ordersCount: allTimeSales.ordersCount,
          },
          topProducts,
          recentOrders,
          lowStockAlerts: lowStockRows,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load enterprise overview.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3. Global Enterprise Search (Filtered by Caller Permissions)
  // ---------------------------------------------------------------------------
  app.get('/api/enterprise/search', async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    if (!db) return res.status(503).json({ ok: false, message: 'Database unavailable.' });

    const user = await resolveSessionUser(req);
    if (!user) return res.status(401).json({ ok: false, message: 'Authentication required.' });

    const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, user);
    const hasAccess =
      isSuperAdmin || isEnterpriseConsoleRole(user.roleCode, user.secondaryRoles) || grants.length > 0;
    if (!hasAccess) {
      return res.status(403).json({ ok: false, message: 'Enterprise access required.' });
    }

    const q = String(req.query.q ?? '').trim().toLowerCase();
    if (q.length < 2) {
      return res.json({ ok: true, results: [] });
    }

    const canView = (mod: EnterpriseModuleKey) =>
      isSuperAdmin || evaluatePermissionFromGrants(roleCodes, grants, mod, 'view');

    const results: Array<{
      type: string;
      id: string;
      title: string;
      subtitle: string;
      targetSection: string;
    }> = [];

    try {
      if (canView('users') || canView('customers')) {
        const uRows = await db
          .select({
            id: users.id,
            fullName: users.fullName,
            email: users.email,
            memberId: users.memberId,
            roleCode: roles.code,
          })
          .from(users)
          .innerJoin(roles, eq(users.roleId, roles.id));

        for (const u of uRows) {
          if (
            `${u.fullName} ${u.email} ${u.memberId ?? ''}`.toLowerCase().includes(q)
          ) {
            results.push({
              type: u.roleCode === 'customer_member' ? 'Customer' : 'User',
              id: u.id,
              title: `${u.fullName} (${u.memberId ?? 'No ID'})`,
              subtitle: `${u.email} · ${u.roleCode}`,
              targetSection: canView('users') ? 'users' : 'customers',
            });
          }
          if (results.length >= 15) break;
        }
      }

      if (canView('partners')) {
        const pRows = await db
          .select({
            id: partnerProfiles.id,
            businessName: partnerProfiles.businessName,
            partnerCode: partnerProfiles.partnerCode,
            partnerTier: partnerProfiles.partnerTier,
            cityProvince: partnerProfiles.cityProvince,
          })
          .from(partnerProfiles);

        for (const p of pRows) {
          if (`${p.businessName} ${p.partnerCode} ${p.cityProvince}`.toLowerCase().includes(q)) {
            results.push({
              type: 'Partner',
              id: p.id,
              title: `${p.businessName} (${p.partnerCode})`,
              subtitle: `${p.partnerTier} · ${p.cityProvince}`,
              targetSection: 'partners',
            });
          }
          if (results.length >= 20) break;
        }
      }

      if (canView('products')) {
        const prodRows = await db
          .select({ id: products.id, name: products.name, sku: products.sku, status: products.status })
          .from(products);
        for (const pr of prodRows) {
          if (`${pr.name} ${pr.sku ?? ''}`.toLowerCase().includes(q)) {
            results.push({
              type: 'Product',
              id: pr.id,
              title: pr.name,
              subtitle: `SKU: ${pr.sku ?? '—'} · ${pr.status}`,
              targetSection: canView('pricing_management') ? 'pricing_master' : 'products',
            });
          }
          if (results.length >= 25) break;
        }
      }

      if (canView('orders')) {
        const ordRows = await db
          .select({
            id: orders.id,
            orderNumber: orders.orderNumber,
            orderStatus: orders.orderStatus,
            guestName: orders.guestName,
          })
          .from(orders)
          .orderBy(desc(orders.createdAt));

        for (const o of ordRows) {
          if (`${o.orderNumber} ${o.guestName ?? ''}`.toLowerCase().includes(q)) {
            results.push({
              type: 'Order',
              id: o.id,
              title: o.orderNumber,
              subtitle: `Status: ${o.orderStatus}`,
              targetSection: 'orders',
            });
          }
          if (results.length >= 30) break;
        }
      }

      return res.json({ ok: true, results: results.slice(0, 20) });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Search failed.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Centralized User Management (Paginated, Never Exposes Secrets)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/users',
    requireEnterprisePermission('users', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const status = String(req.query.status ?? 'all').trim();
      const roleFilter = String(req.query.role ?? 'all').trim();

      try {
        const rows = await db
          .select({
            id: users.id,
            memberId: users.memberId,
            email: users.email,
            fullName: users.fullName,
            phoneWhatsapp: users.phoneWhatsapp,
            roleCode: roles.code,
            roleLabel: roles.displayName,
            accountStatus: users.accountStatus,
            emailVerified: users.emailVerified,
            referredByMemberId: users.referredByMemberId,
            lastLoginAt: users.lastLoginAt,
            createdAt: users.createdAt,
          })
          .from(users)
          .innerJoin(roles, eq(users.roleId, roles.id))
          .orderBy(desc(users.createdAt));

        const filtered = rows.filter((u) => {
          if (status !== 'all' && u.accountStatus !== status) return false;
          if (roleFilter !== 'all' && u.roleCode !== roleFilter) return false;
          if (!q) return true;
          return `${u.fullName} ${u.email} ${u.memberId ?? ''} ${u.phoneWhatsapp ?? ''}`
            .toLowerCase()
            .includes(q);
        });

        const paged = filtered.slice(offset, offset + pageSize);
        return res.json({
          ok: true,
          total: filtered.length,
          page,
          pageSize,
          items: paged,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Failed to load users.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/users/:id',
    requireEnterprisePermission('users', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const targetUserId = String(req.params.id ?? '');

      try {
        const uRows = await db
          .select({
            id: users.id,
            memberId: users.memberId,
            email: users.email,
            fullName: users.fullName,
            phoneWhatsapp: users.phoneWhatsapp,
            roleCode: roles.code,
            roleLabel: roles.displayName,
            accountStatus: users.accountStatus,
            emailVerified: users.emailVerified,
            phoneVerified: users.phoneVerified,
            referredByMemberId: users.referredByMemberId,
            lastLoginAt: users.lastLoginAt,
            createdAt: users.createdAt,
            updatedAt: users.updatedAt,
          })
          .from(users)
          .innerJoin(roles, eq(users.roleId, roles.id))
          .where(eq(users.id, targetUserId))
          .limit(1);

        if (uRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'User not found.' });
        }

        const nowIso = new Date().toISOString();
        const [
          secondaryRoleRows,
          partnerRows,
          userOrders,
          userLogs,
          userProfRows,
          activeSessionRows,
          recentActivities,
        ] = await Promise.all([
          db
            .select({ roleCode: roles.code, displayName: roles.displayName })
            .from(userRoles)
            .innerJoin(roles, eq(userRoles.roleId, roles.id))
            .where(eq(userRoles.userId, targetUserId)),
          db.select().from(partnerProfiles).where(eq(partnerProfiles.userId, targetUserId)).limit(1),
          db
            .select({
              id: orders.id,
              orderNumber: orders.orderNumber,
              orderStatus: orders.orderStatus,
              totalAmount: orders.totalAmount,
              createdAt: orders.createdAt,
            })
            .from(orders)
            .where(eq(orders.buyerUserId, targetUserId))
            .orderBy(desc(orders.createdAt))
            .limit(10),
          db
            .select({
              id: auditLogs.id,
              action: auditLogs.action,
              eventType: auditLogs.eventType,
              targetTable: auditLogs.targetTable,
              detailsJson: auditLogs.detailsJson,
              createdAt: auditLogs.createdAt,
            })
            .from(auditLogs)
            .where(orMatchUserId(targetUserId))
            .orderBy(desc(auditLogs.createdAt))
            .limit(20),
          db.select().from(userProfiles).where(eq(userProfiles.userId, targetUserId)).limit(1),
          db
            .select({ id: userSessions.id, expiresAt: userSessions.expiresAt })
            .from(userSessions)
            .where(eq(userSessions.userId, targetUserId)),
          db
            .select({
              id: activityLogs.id,
              activityType: activityLogs.activityType,
              category: activityLogs.category,
              result: activityLogs.result,
              createdAt: activityLogs.createdAt,
            })
            .from(activityLogs)
            .where(eq(activityLogs.userId, targetUserId))
            .orderBy(desc(activityLogs.createdAt))
            .limit(20),
        ]);

        const activeSessionsCount = activeSessionRows.filter((s) => s.expiresAt > nowIso).length;
        const recentFailedLoginsCount = recentActivities.filter(
          (a) => a.activityType === 'login_failed'
        ).length;

        return res.json({
          ok: true,
          user: {
            ...uRows[0],
            secondaryRoles: secondaryRoleRows.map((r) => r.roleCode),
            partnerProfile: partnerRows[0] ?? null,
            userProfile: userProfRows[0] ?? null,
          },
          securitySummary: {
            activeSessionsCount,
            recentFailedLoginsCount,
            emailVerified: Boolean(uRows[0].emailVerified),
            phoneVerified: Boolean(uRows[0].phoneVerified),
            lastLoginAt: uRows[0].lastLoginAt,
          },
          recentOrders: userOrders,
          recentAuditLogs: userLogs.map((l) => ({
            ...l,
            detailsJson: sanitizeAuditDetails(l.detailsJson),
          })),
          recentActivities,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load user details.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/users/:id',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('users', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const targetUserId = String(req.params.id ?? '');
      const nextRoleCode = typeof req.body?.roleCode === 'string' ? req.body.roleCode.trim() : null;
      const nextStatus = typeof req.body?.accountStatus === 'string' ? req.body.accountStatus.trim() : null;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      const secondaryRoleCodes: string[] | null = Array.isArray(req.body?.secondaryRoles)
        ? req.body.secondaryRoles.map((r: unknown) => String(r).trim()).filter(Boolean)
        : null;

      try {
        const targetRows = await db
          .select({
            id: users.id,
            email: users.email,
            accountStatus: users.accountStatus,
            roleCode: roles.code,
          })
          .from(users)
          .innerJoin(roles, eq(users.roleId, roles.id))
          .where(eq(users.id, targetUserId))
          .limit(1);

        if (targetRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'User record not found.' });
        }

        const target = targetRows[0];
        const check = evaluateUserManagementAction({
          actorUserId: actor.id,
          actorRoleCode: actor.roleCode,
          targetUserId: target.id,
          targetCurrentRoleCode: target.roleCode,
          nextRoleCode,
          nextStatus,
        });

        if (!check.allowed) {
          return res.status(403).json({ ok: false, message: check.reason });
        }

        const existingRoleRows = await db
          .select({ roleCode: roles.code })
          .from(userRoles)
          .innerJoin(roles, eq(userRoles.roleId, roles.id))
          .where(eq(userRoles.userId, targetUserId));
        const existingCodes = existingRoleRows.map((r) => r.roleCode);
        const isStatusChanging = Boolean(nextStatus && nextStatus !== target.accountStatus);
        const isDeactivatingRole = Boolean(
          secondaryRoleCodes && existingCodes.some((c) => c !== (nextRoleCode ?? target.roleCode) && !secondaryRoleCodes.includes(c))
        );

        if ((isStatusChanging || isDeactivatingRole) && reason.length < 5) {
          return res.status(400).json({
            ok: false,
            message:
              'Alasan perubahan wajib diisi minimal 5 karakter saat mengubah status akun atau menonaktifkan peran.',
          });
        }

        const retiredRoles = new Set(['distributor', 'strategic_partner']);
        if (
          (nextRoleCode && retiredRoles.has(nextRoleCode)) ||
          (secondaryRoleCodes && secondaryRoleCodes.some((r) => retiredRoles.has(r)))
        ) {
          return res.status(400).json({
            ok: false,
            message: 'Role Distributor dan Strategic Partner sudah dinonaktifkan dan tidak dapat ditetapkan sebagai role aktif.',
          });
        }

        if (
          secondaryRoleCodes &&
          actor.roleCode !== 'super_admin' &&
          secondaryRoleCodes.some((r) => r === 'admin' || r === 'super_admin')
        ) {
          return res.status(403).json({
            ok: false,
            message: 'Only Super Admin may assign Admin or Super Admin secondary roles.',
          });
        }

        const allRoleRows = await db.select().from(roles);
        const roleByCode = new Map(allRoleRows.map((r) => [r.code, r.id]));

        if (nextRoleCode && !roleByCode.has(nextRoleCode)) {
          return res.status(400).json({ ok: false, message: `Unknown role code "${nextRoleCode}".` });
        }

        if (nextStatus && !['active', 'pending_verification', 'suspended'].includes(nextStatus)) {
          return res.status(400).json({ ok: false, message: 'Invalid account status.' });
        }

        const nowIso = new Date().toISOString();
        const updates: Record<string, unknown> = { updatedAt: nowIso };
        if (nextRoleCode) updates.roleId = roleByCode.get(nextRoleCode)!;
        if (nextStatus) updates.accountStatus = nextStatus;

        await db.transaction(async (tx) => {
          await tx.update(users).set(updates).where(eq(users.id, targetUserId));

          if (nextRoleCode) {
            await tx
              .insert(userRoles)
              .values({
                id: crypto.randomUUID(),
                userId: targetUserId,
                roleId: roleByCode.get(nextRoleCode)!,
                assignedByUserId: actor.id,
              })
              .onConflictDoNothing();
          }

          if (secondaryRoleCodes) {
            const effectivePrimary = nextRoleCode ?? target.roleCode;
            const keepCodes = Array.from(new Set([effectivePrimary, ...secondaryRoleCodes]));
            await tx.delete(userRoles).where(eq(userRoles.userId, targetUserId));
            for (const rc of keepCodes) {
              const rId = roleByCode.get(rc);
              if (rId) {
                await tx.insert(userRoles).values({
                  id: crypto.randomUUID(),
                  userId: targetUserId,
                  roleId: rId,
                  assignedByUserId: actor.id,
                });
              }
            }
          }

          if (nextStatus === 'suspended') {
            await tx.delete(userSessions).where(eq(userSessions.userId, targetUserId));
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          nextStatus === 'suspended' ? 'account_suspended' : 'enterprise_user_updated',
          'users',
          targetUserId,
          {
            actorEmail: actor.email,
            previousRoleCode: target.roleCode,
            nextRoleCode,
            previousStatus: target.accountStatus,
            nextStatus,
            previousSecondaryRoles: existingCodes,
            secondaryRoleCodes,
            reason: reason || null,
            changedAt: nowIso,
          },
          { actorRole: actor.roleCode, eventType: 'governance' }
        );

        await emitAdminNotification(db, {
          category: 'governance',
          title: `User Access Updated (${target.email})`,
          message: `${actor.email} updated ${target.email}${nextRoleCode ? ` role to ${nextRoleCode}` : ''}${nextStatus ? ` status to ${nextStatus}` : ''}${reason ? ` — Alasan: ${reason}` : ''}.`,
          severity: nextStatus === 'suspended' ? 'warning' : 'info',
          targetEntity: 'users',
          targetId: targetUserId,
          createdByUserId: actor.id,
        });

        return res.json({ ok: true, message: 'User access updated and audited in Turso.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update user.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/users/:id/revoke-sessions',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('users', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const targetUserId = String(req.params.id ?? '');
      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim().length >= 3
          ? req.body.reason.trim()
          : 'Tindakan inspeksi keamanan oleh admin.';

      try {
        const targetRows = await db
          .select({ id: users.id, email: users.email, roleCode: roles.code })
          .from(users)
          .innerJoin(roles, eq(users.roleId, roles.id))
          .where(eq(users.id, targetUserId))
          .limit(1);

        if (targetRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'User not found.' });
        }

        const target = targetRows[0];
        if (
          (target.roleCode === 'super_admin' || target.roleCode === 'admin') &&
          actor.roleCode !== 'super_admin'
        ) {
          return res.status(403).json({
            ok: false,
            message: 'Hanya Super Admin yang dapat memutus sesi akun Admin atau Super Admin.',
          });
        }

        const existingSessions = await db
          .select({ id: userSessions.id })
          .from(userSessions)
          .where(eq(userSessions.userId, targetUserId));

        await db.delete(userSessions).where(eq(userSessions.userId, targetUserId));

        await writeAuditLog(
          db,
          actor.id,
          'admin_revoked_user_sessions',
          'user_sessions',
          targetUserId,
          {
            actorEmail: actor.email,
            targetEmail: target.email,
            revokedCount: existingSessions.length,
            reason,
          },
          { actorRole: actor.roleCode, eventType: 'security' }
        );

        return res.json({
          ok: true,
          revokedCount: existingSessions.length,
          message: `${existingSessions.length} sesi aktif milik ${target.email} telah diputus.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to revoke user sessions.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. Centralized Role & Permission Matrix Management
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/roles',
    requireEnterprisePermission('roles', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [roleRows, grantRows, userCountRows, scopeRows] = await Promise.all([
          db.select().from(roles).orderBy(asc(roles.createdAt)),
          db.select().from(rolePermissions),
          db
            .select({ roleId: users.roleId, total: sql<number>`COUNT(*)` })
            .from(users)
            .groupBy(users.roleId),
          db.select().from(organizationScopes).orderBy(asc(organizationScopes.name)),
        ]);

        const countMap = new Map(userCountRows.map((c) => [c.roleId, Number(c.total ?? 0)]));
        const grantsByRole = new Map<string, typeof grantRows>();
        for (const g of grantRows) {
          const list = grantsByRole.get(g.roleId) ?? [];
          list.push(g);
          grantsByRole.set(g.roleId, list);
        }

        return res.json({
          ok: true,
          roles: roleRows.map((r) => ({
            ...r,
            userCount: countMap.get(r.id) ?? 0,
            grants: grantsByRole.get(r.id) ?? [],
          })),
          modules: ENTERPRISE_MODULE_DEFINITIONS,
          scopes: scopeRows,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load role matrix.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/roles',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('roles', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      if (actor.roleCode !== 'super_admin') {
        return res.status(403).json({
          ok: false,
          message: 'Only Super Admin may create custom enterprise roles.',
        });
      }

      const rawCode = String(req.body?.code ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_');
      const displayName = String(req.body?.displayName ?? '').trim();
      const description = String(req.body?.description ?? '').trim();

      if (!/^[a-z0-9_]{3,40}$/.test(rawCode) || displayName.length < 3 || description.length < 5) {
        return res.status(400).json({
          ok: false,
          message: 'Valid role code (3-40 lowercase/underscore chars), display name, and description are required.',
        });
      }

      try {
        const dup = await db.select({ id: roles.id }).from(roles).where(eq(roles.code, rawCode)).limit(1);
        if (dup.length > 0) {
          return res.status(409).json({ ok: false, message: `Role code "${rawCode}" already exists.` });
        }

        const roleId = `role_${rawCode}`;
        // Newly created custom roles explicitly start with 0 permissions in role_permissions
        await db.insert(roles).values({
          id: roleId,
          code: rawCode,
          displayName,
          description,
          requiresAdminApproval: true,
          isPublicRegistrable: false,
        });

        await writeAuditLog(
          db,
          actor.id,
          'custom_role_created',
          'roles',
          roleId,
          { code: rawCode, displayName, initialPermissionsCount: 0 },
          { actorRole: actor.roleCode, eventType: 'governance' }
        );

        return res.status(201).json({
          ok: true,
          role: { id: roleId, code: rawCode, displayName, description, grants: [] },
          message: `Role "${displayName}" created with 0 permissions. Assign explicit permissions below.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to create custom role.',
        });
      }
    }
  );

  app.put(
    '/api/enterprise/roles/:roleCode/permissions',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('roles', 'manage'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      if (actor.roleCode !== 'super_admin') {
        return res.status(403).json({
          ok: false,
          message: 'Only Super Admin may modify the role-permission matrix.',
        });
      }

      const targetRoleCode = String(req.params.roleCode ?? '').trim();
      const rawGrants = Array.isArray(req.body?.grants) ? req.body.grants : null;
      if (!rawGrants) {
        return res.status(400).json({ ok: false, message: 'grants array is required.' });
      }

      const normalizedGrants: Array<{
        moduleKey: string;
        actionKey: string;
        dataScope: 'all' | 'org' | 'own';
        orgScopeId: string | null;
      }> = [];

      for (const g of rawGrants) {
        const mod = String(g?.moduleKey ?? '').trim();
        const act = String(g?.actionKey ?? '').trim();
        const scope = String(g?.dataScope ?? 'all').trim();
        if (!VALID_MODULE_SET.has(mod) || !VALID_ACTION_SET.has(act)) {
          return res.status(400).json({ ok: false, message: `Invalid permission grant (${mod}.${act}).` });
        }
        if (!['all', 'org', 'own'].includes(scope)) {
          return res.status(400).json({ ok: false, message: `Invalid dataScope "${scope}".` });
        }
        normalizedGrants.push({
          moduleKey: mod,
          actionKey: act,
          dataScope: scope as 'all' | 'org' | 'own',
          orgScopeId: g?.orgScopeId ? String(g.orgScopeId).trim() : null,
        });
      }

      // Guard against locking Super Admin out of roles or security settings
      if (targetRoleCode === 'super_admin') {
        const hasRolesManage = normalizedGrants.some(
          (g) => g.moduleKey === 'roles' && (g.actionKey === 'manage' || g.actionKey === 'view')
        );
        const hasSettingsManage = normalizedGrants.some(
          (g) => g.moduleKey === 'settings' && (g.actionKey === 'manage' || g.actionKey === 'update')
        );
        if (!hasRolesManage || !hasSettingsManage) {
          return res.status(400).json({
            ok: false,
            message: 'Super Admin must retain Roles & System Settings governance authority.',
          });
        }
      }

      try {
        const roleRows = await db
          .select()
          .from(roles)
          .where(eq(roles.code, targetRoleCode))
          .limit(1);
        if (roleRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Role not found.' });
        }
        const roleRow = roleRows[0];

        await db.transaction(async (tx) => {
          await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleRow.id));
          const dedup = new Set<string>();
          for (const g of normalizedGrants) {
            const key = `${g.moduleKey}:${g.actionKey}:${g.dataScope}`;
            if (dedup.has(key)) continue;
            dedup.add(key);
            await tx.insert(rolePermissions).values({
              id: crypto.randomUUID(),
              roleId: roleRow.id,
              moduleKey: g.moduleKey,
              actionKey: g.actionKey,
              dataScope: g.dataScope,
              orgScopeId: g.orgScopeId,
              grantedByUserId: actor.id,
            });
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          'role_permissions_updated',
          'role_permissions',
          roleRow.id,
          { roleCode: targetRoleCode, grantsCount: normalizedGrants.length },
          { actorRole: actor.roleCode, eventType: 'governance' }
        );

        return res.json({
          ok: true,
          message: `Updated ${normalizedGrants.length} permission(s) for ${roleRow.displayName}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to save permissions.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 6. Customer Management
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/customers',
    requireEnterprisePermission('customers', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const status = String(req.query.status ?? 'all').trim();

      try {
        const [userRows, orderRows, paymentRows] = await Promise.all([
          db
            .select({
              id: users.id,
              memberId: users.memberId,
              fullName: users.fullName,
              email: users.email,
              phoneWhatsapp: users.phoneWhatsapp,
              roleCode: roles.code,
              roleLabel: roles.displayName,
              accountStatus: users.accountStatus,
              referredByMemberId: users.referredByMemberId,
              createdAt: users.createdAt,
            })
            .from(users)
            .innerJoin(roles, eq(users.roleId, roles.id))
            .orderBy(desc(users.createdAt)),
          db
            .select({
              id: orders.id,
              buyerUserId: orders.buyerUserId,
              orderStatus: orders.orderStatus,
              totalAmount: orders.totalAmount,
            })
            .from(orders),
          db
            .select({ orderId: payments.orderId, paymentStatus: payments.paymentStatus })
            .from(payments),
        ]);

        const paidOrderIds = new Set(
          paymentRows.filter((p) => p.paymentStatus === 'paid').map((p) => p.orderId)
        );
        const orderStats = new Map<string, { ordersCount: number; verifiedSpent: number }>();
        for (const o of orderRows) {
          if (!o.buyerUserId) continue;
          const cur = orderStats.get(o.buyerUserId) ?? { ordersCount: 0, verifiedSpent: 0 };
          cur.ordersCount += 1;
          if (
            paidOrderIds.has(o.id) &&
            o.orderStatus !== 'cancelled' &&
            o.orderStatus !== 'returned'
          ) {
            cur.verifiedSpent += Number(o.totalAmount || 0);
          }
          orderStats.set(o.buyerUserId, cur);
        }

        const referralCountMap = new Map<string, number>();
        for (const u of userRows) {
          if (u.referredByMemberId) {
            referralCountMap.set(
              u.referredByMemberId,
              (referralCountMap.get(u.referredByMemberId) ?? 0) + 1
            );
          }
        }

        const customers = userRows.filter((u) => {
          if (status !== 'all' && u.accountStatus !== status) return false;
          if (!q) return true;
          return `${u.fullName} ${u.email} ${u.memberId ?? ''} ${u.phoneWhatsapp ?? ''} ${u.referredByMemberId ?? ''}`
            .toLowerCase()
            .includes(q);
        });

        const paged = customers.slice(offset, offset + pageSize).map((u) => ({
          ...u,
          directReferrals: u.memberId ? referralCountMap.get(u.memberId) ?? 0 : 0,
          ordersCount: orderStats.get(u.id)?.ordersCount ?? 0,
          verifiedSpent: orderStats.get(u.id)?.verifiedSpent ?? 0,
        }));

        return res.json({
          ok: true,
          total: customers.length,
          page,
          pageSize,
          items: paged,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load customers.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/customers/:id',
    requireEnterprisePermission('customers', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const userId = String(req.params.id ?? '');
      try {
        const custRows = await db
          .select({
            id: users.id,
            memberId: users.memberId,
            fullName: users.fullName,
            email: users.email,
            phoneWhatsapp: users.phoneWhatsapp,
            accountStatus: users.accountStatus,
            referredByMemberId: users.referredByMemberId,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        if (custRows.length === 0) return res.status(404).json({ ok: false, message: 'Customer not found.' });
        const cust = custRows[0];

        const [orderHistory, referrals] = await Promise.all([
          db
            .select({
              id: orders.id,
              orderNumber: orders.orderNumber,
              orderStatus: orders.orderStatus,
              totalAmount: orders.totalAmount,
              createdAt: orders.createdAt,
            })
            .from(orders)
            .where(eq(orders.buyerUserId, userId))
            .orderBy(desc(orders.createdAt)),
          cust.memberId
            ? db
                .select({
                  id: users.id,
                  memberId: users.memberId,
                  fullName: users.fullName,
                  createdAt: users.createdAt,
                })
                .from(users)
                .where(eq(users.referredByMemberId, cust.memberId))
            : Promise.resolve([]),
        ]);

        return res.json({ ok: true, customer: cust, orderHistory, referrals });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load customer profile.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 7. Partners, Distributors, Hubs, and Resellers Administration
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/partners',
    requireEnterprisePermission('partners', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const tier = String(req.query.tier ?? 'all').trim();
      const status = String(req.query.status ?? 'all').trim();
      const q = String(req.query.q ?? '').trim().toLowerCase();

      try {
        const [pRows, appRows, historyRows] = await Promise.all([
          db
            .select({
              id: partnerProfiles.id,
              userId: partnerProfiles.userId,
              email: users.email,
              memberId: users.memberId,
              partnerCode: partnerProfiles.partnerCode,
              partnerTier: partnerProfiles.partnerTier,
              businessName: partnerProfiles.businessName,
              contactPerson: partnerProfiles.contactPerson,
              phoneWhatsapp: partnerProfiles.phoneWhatsapp,
              cityProvince: partnerProfiles.cityProvince,
              parentPartnerId: partnerProfiles.parentPartnerId,
              verificationStatus: partnerProfiles.verificationStatus,
              isPublicListed: partnerProfiles.isPublicListed,
              publicAddress: partnerProfiles.publicAddress,
              publicContact: partnerProfiles.publicContact,
              operatingHours: partnerProfiles.operatingHours,
              latitude: partnerProfiles.latitude,
              longitude: partnerProfiles.longitude,
              approvedAt: partnerProfiles.approvedAt,
              createdAt: partnerProfiles.createdAt,
            })
            .from(partnerProfiles)
            .innerJoin(users, eq(partnerProfiles.userId, users.id))
            .orderBy(desc(partnerProfiles.createdAt)),
          db.select().from(partnerApplications).orderBy(desc(partnerApplications.createdAt)),
          db.select().from(partnerApprovalHistory).orderBy(asc(partnerApprovalHistory.createdAt)),
        ]);

        const byId = new Map(pRows.map((p) => [p.id, p]));
        const histMap = new Map<string, typeof historyRows>();
        for (const h of historyRows) {
          const list = histMap.get(h.applicationId) ?? [];
          list.push(h);
          histMap.set(h.applicationId, list);
        }

        const filteredPartners = pRows
          .filter((p) => {
            if (tier !== 'all' && p.partnerTier !== tier) return false;
            if (status !== 'all' && p.verificationStatus !== status) return false;
            if (!q) return true;
            return `${p.businessName} ${p.partnerCode} ${p.contactPerson} ${p.cityProvince} ${p.email}`
              .toLowerCase()
              .includes(q);
          })
          .map((p) => ({
            ...p,
            parentBusinessName: p.parentPartnerId
              ? byId.get(p.parentPartnerId)?.businessName ?? null
              : null,
          }));

        return res.json({
          ok: true,
          partners: filteredPartners,
          applications: appRows.map((a) => ({
            ...a,
            history: histMap.get(a.id) ?? [],
          })),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load partners.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/partners/:id',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('partners', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const partnerId = String(req.params.id ?? '');

      const parentPartnerId =
        req.body?.parentPartnerId !== undefined
          ? String(req.body.parentPartnerId ?? '').trim() || null
          : undefined;
      const verificationStatus =
        typeof req.body?.verificationStatus === 'string' ? req.body.verificationStatus.trim() : undefined;

      if (parentPartnerId && parentPartnerId === partnerId) {
        return res.status(400).json({
          ok: false,
          message: 'A partner cannot be assigned as its own parent.',
        });
      }

      try {
        const existingRows = await db
          .select()
          .from(partnerProfiles)
          .where(eq(partnerProfiles.id, partnerId))
          .limit(1);
        if (existingRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Partner record not found.' });
        }

        const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
        const reason = String(req.body?.reason ?? '').trim() || null;
        if (verificationStatus !== undefined) {
          if (!['pending_review', 'approved', 'rejected', 'suspended', 'terminated'].includes(verificationStatus)) {
            return res.status(400).json({ ok: false, message: 'Invalid verificationStatus.' });
          }
          updates.verificationStatus = verificationStatus;
        }
        if (parentPartnerId !== undefined) updates.parentPartnerId = parentPartnerId;
        if (req.body?.isPublicListed !== undefined) updates.isPublicListed = Boolean(req.body.isPublicListed);
        if (req.body?.publicAddress !== undefined) {
          updates.publicAddress = String(req.body.publicAddress ?? '').trim() || null;
        }
        if (req.body?.publicContact !== undefined) {
          updates.publicContact = String(req.body.publicContact ?? '').trim() || null;
        }
        if (req.body?.operatingHours !== undefined) {
          updates.operatingHours = String(req.body.operatingHours ?? '').trim() || null;
        }
        if (req.body?.latitude !== undefined) {
          const lat = String(req.body.latitude ?? '').trim();
          if (lat && !Number.isFinite(Number(lat))) {
            return res.status(400).json({ ok: false, message: 'Latitude must be numeric.' });
          }
          updates.latitude = lat || null;
        }
        if (req.body?.longitude !== undefined) {
          const lng = String(req.body.longitude ?? '').trim();
          if (lng && !Number.isFinite(Number(lng))) {
            return res.status(400).json({ ok: false, message: 'Longitude must be numeric.' });
          }
          updates.longitude = lng || null;
        }

        const existingPartner = existingRows[0];
        const nowIso = new Date().toISOString();

        await db.transaction(async (tx) => {
          await tx.update(partnerProfiles).set(updates).where(eq(partnerProfiles.id, partnerId));

          if (verificationStatus !== undefined && verificationStatus !== existingPartner.verificationStatus) {
            const linkedApps = await tx
              .select()
              .from(partnerApplications)
              .where(eq(partnerApplications.userId, existingPartner.userId))
              .orderBy(desc(partnerApplications.createdAt))
              .limit(1);

            if (linkedApps.length > 0) {
              const appRow = linkedApps[0];
              await tx
                .update(partnerApplications)
                .set({
                  reviewStatus: verificationStatus,
                  statusReason: reason ?? appRow.statusReason,
                  ...(verificationStatus === 'suspended' ? { suspendedAt: nowIso } : {}),
                  ...(verificationStatus === 'terminated' ? { terminatedAt: nowIso } : {}),
                })
                .where(eq(partnerApplications.id, appRow.id));

              await tx.insert(partnerApprovalHistory).values({
                id: crypto.randomUUID(),
                applicationId: appRow.id,
                fromStatus: appRow.reviewStatus,
                toStatus: verificationStatus,
                decisionReason: reason ?? `Status mitra diubah menjadi ${verificationStatus} oleh ${actor.email}.`,
                actorUserId: actor.id,
                actorEmail: actor.email,
              });
            }

            if (verificationStatus === 'terminated') {
              await tx
                .update(users)
                .set({ roleId: 'role_customer_member', updatedAt: nowIso })
                .where(eq(users.id, existingPartner.userId));
            }
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          'partner_enterprise_updated',
          'partner_profiles',
          partnerId,
          { ...updates, reason },
          { actorRole: actor.roleCode, eventType: 'partnership' }
        );

        return res.json({ ok: true, message: 'Partner record updated in Turso.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update partner.',
        });
      }
    }
  );

  async function handlePartnerTierDirectory(
    tierCode: 'distributor' | 'dgoinks_hub' | 'reseller',
    req: AuthedRequest,
    res: Response
  ) {
    const db = getDb()!;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const memberIdFilter = String(req.query.memberId ?? '').trim().toLowerCase();
    const phoneFilter = String(req.query.phone ?? '').trim().toLowerCase();
    const packageNameFilter = String(req.query.packageName ?? '').trim().toLowerCase();
    const applicationStatusFilter = String(req.query.applicationStatus ?? 'all').trim().toLowerCase();
    const paymentStatusFilter = String(req.query.paymentStatus ?? 'all').trim().toUpperCase();
    const verificationStatusFilter = String(req.query.verificationStatus ?? 'all').trim().toLowerCase();
    const dateFrom = String(req.query.dateFrom ?? '').trim();
    const dateTo = String(req.query.dateTo ?? '').trim();

    try {
      const [allPartners, hubProfileRows, whRows, balRows, ordRows, pkgOrders, appRows, historyRows] =
        await Promise.all([
          db
            .select({
              id: partnerProfiles.id,
              userId: partnerProfiles.userId,
              email: users.email,
              memberId: users.memberId,
              fullName: users.fullName,
              partnerCode: partnerProfiles.partnerCode,
              partnerTier: partnerProfiles.partnerTier,
              businessName: partnerProfiles.businessName,
              contactPerson: partnerProfiles.contactPerson,
              phoneWhatsapp: partnerProfiles.phoneWhatsapp,
              cityProvince: partnerProfiles.cityProvince,
              parentPartnerId: partnerProfiles.parentPartnerId,
              verificationStatus: partnerProfiles.verificationStatus,
              isPublicListed: partnerProfiles.isPublicListed,
              publicAddress: partnerProfiles.publicAddress,
              operatingHours: partnerProfiles.operatingHours,
              latitude: partnerProfiles.latitude,
              longitude: partnerProfiles.longitude,
              activePackageId: partnerProfiles.activePackageId,
              activePackageOrderId: partnerProfiles.activePackageOrderId,
              packageNameSnapshot: partnerProfiles.packageNameSnapshot,
              packageExpiresAt: partnerProfiles.packageExpiresAt,
              approvedAt: partnerProfiles.approvedAt,
              createdAt: partnerProfiles.createdAt,
            })
            .from(partnerProfiles)
            .innerJoin(users, eq(partnerProfiles.userId, users.id))
            .orderBy(asc(partnerProfiles.businessName)),
          tierCode === 'dgoinks_hub' ? db.select().from(hubProfiles) : Promise.resolve([]),
          db.select().from(warehouses),
          db
            .select({
              warehouseId: inventoryBalances.warehouseId,
              avail: sql<number>`COALESCE(SUM(${inventoryBalances.quantityAvailable}), 0)`,
            })
            .from(inventoryBalances)
            .groupBy(inventoryBalances.warehouseId),
          db
            .select({
              buyerUserId: orders.buyerUserId,
              fulfillmentPartnerId: orders.fulfillmentPartnerId,
              orderStatus: orders.orderStatus,
            })
            .from(orders),
          db.select().from(resellerPackageOrders).orderBy(desc(resellerPackageOrders.createdAt)),
          db.select().from(partnerApplications).orderBy(desc(partnerApplications.createdAt)),
          db.select().from(partnerApprovalHistory).orderBy(desc(partnerApprovalHistory.createdAt)),
        ]);

      const hubProfileByPartnerId = new Map(hubProfileRows.map((hp) => [hp.partnerProfileId, hp]));
      const parentLookup = new Map(allPartners.map((p) => [p.id, p.businessName]));
      const childrenCount = new Map<string, number>();
      for (const p of allPartners) {
        if (p.parentPartnerId) {
          childrenCount.set(p.parentPartnerId, (childrenCount.get(p.parentPartnerId) ?? 0) + 1);
        }
      }
      const stockByWh = new Map(balRows.map((b) => [b.warehouseId, Number(b.avail ?? 0)]));

      const latestPkgOrderByUser = new Map<string, (typeof pkgOrders)[number]>();
      for (const po of pkgOrders) {
        if (!latestPkgOrderByUser.has(po.userId)) latestPkgOrderByUser.set(po.userId, po);
      }
      const latestAppByUser = new Map<string, (typeof appRows)[number]>();
      for (const a of appRows) {
        if (a.userId && !latestAppByUser.has(a.userId)) latestAppByUser.set(a.userId, a);
      }

      const filtered = allPartners
        .filter((p) => p.partnerTier === tierCode)
        .map((p) => {
          const linkedWarehouses = whRows.filter((w) => w.partnerProfileId === p.id);
          const totalStockUnits = linkedWarehouses.reduce(
            (sum, w) => sum + (stockByWh.get(w.id) ?? 0),
            0
          );
          const ordersCount = ordRows.filter(
            (o) =>
              (o.fulfillmentPartnerId === p.id || o.buyerUserId === p.userId) &&
              o.orderStatus !== 'cancelled'
          ).length;

          const pkgOrder = latestPkgOrderByUser.get(p.userId) ?? null;
          const appRow = latestAppByUser.get(p.userId) ?? null;
          const hp = hubProfileByPartnerId.get(p.id) ?? null;

          return {
            ...p,
            parentBusinessName: p.parentPartnerId ? parentLookup.get(p.parentPartnerId) ?? null : null,
            linkedChildrenCount: childrenCount.get(p.id) ?? 0,
            linkedWarehousesCount: linkedWarehouses.length,
            totalStockUnits,
            ordersCount,
            packageName: p.packageNameSnapshot ?? pkgOrder?.packageNameSnapshot ?? null,
            packageOrderNumber: pkgOrder?.orderNumber ?? null,
            packagePaymentStatus: pkgOrder?.paymentStatus ?? null,
            packageFulfillmentStatus: pkgOrder?.fulfillmentStatus ?? null,
            applicationStatus: appRow?.reviewStatus ?? p.verificationStatus,
            registeredAt: appRow?.createdAt ?? p.createdAt,
            suspendedAt: appRow?.suspendedAt ?? null,
            terminatedAt: appRow?.terminatedAt ?? null,
            ...(tierCode === 'dgoinks_hub'
              ? {
                  paymentVerificationStatus: hp?.paymentVerificationStatus ?? 'UNCONFIGURED',
                  paymentBankSummary: hp?.paymentBankName
                    ? `${hp.paymentBankName} (${maskBankAccountNumber(hp.paymentAccountNumber) ?? '-'})`
                    : null,
                  paymentQrisConfigured: Boolean(hp?.paymentQrisMerchantId),
                  isPersonalAccount: Boolean(hp?.paymentIsPersonalAccount),
                  personalAccountApprovedByAdmin: Boolean(hp?.paymentPersonalAccountApprovedByUserId),
                }
              : {}),
          };
        })
        .filter((p) => {
          if (q) {
            const hay = `${p.businessName} ${p.partnerCode} ${p.cityProvince} ${p.contactPerson} ${p.memberId ?? ''} ${p.phoneWhatsapp} ${p.packageName ?? ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          if (memberIdFilter && !String(p.memberId ?? '').toLowerCase().includes(memberIdFilter)) {
            return false;
          }
          if (phoneFilter && !String(p.phoneWhatsapp ?? '').toLowerCase().includes(phoneFilter)) {
            return false;
          }
          if (
            packageNameFilter &&
            !String(p.packageName ?? '').toLowerCase().includes(packageNameFilter)
          ) {
            return false;
          }
          if (
            verificationStatusFilter !== 'all' &&
            p.verificationStatus.toLowerCase() !== verificationStatusFilter
          ) {
            return false;
          }
          if (
            applicationStatusFilter !== 'all' &&
            String(p.applicationStatus ?? '').toLowerCase() !== applicationStatusFilter
          ) {
            return false;
          }
          if (
            paymentStatusFilter !== 'ALL' &&
            String(p.packagePaymentStatus ?? '').toUpperCase() !== paymentStatusFilter
          ) {
            return false;
          }
          if (dateFrom && p.registeredAt < dateFrom) return false;
          if (dateTo && p.registeredAt.slice(0, 10) > dateTo) return false;
          return true;
        });

      const appMap = new Map(appRows.map((a) => [a.id, a]));
      const statusHistory = historyRows
        .filter((h) => appMap.get(h.applicationId)?.partnershipTier === tierCode)
        .slice(0, 80)
        .map((h) => {
          const app = appMap.get(h.applicationId);
          return {
            ...h,
            applicantMemberId: app?.applicantMemberId ?? null,
            applicantName: app?.applicantName ?? null,
            companyOrStoreName: app?.companyOrStoreName ?? null,
          };
        });

      return res.json({
        ok: true,
        isHistorical: tierCode === 'distributor',
        readOnly: tierCode === 'distributor',
        archiveNotice:
          tierCode === 'distributor'
            ? 'Distributor tidak lagi menjadi role operasional aktif DGOINKS. Data historis dipertahankan secara read-only untuk audit administratif.'
            : undefined,
        items: filtered.map((item) =>
          tierCode === 'distributor'
            ? { ...item, isHistorical: true, readOnly: true }
            : item
        ),
        statusHistory,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to load tier directory.',
      });
    }
  }

  app.get(
    '/api/enterprise/distributors',
    requireEnterprisePermission('distributors', 'view'),
    (req, res) => handlePartnerTierDirectory('distributor', req, res)
  );
  app.get(
    '/api/enterprise/hubs',
    requireEnterprisePermission('hubs', 'view'),
    (req, res) => handlePartnerTierDirectory('dgoinks_hub', req, res)
  );
  app.get(
    '/api/enterprise/resellers',
    requireEnterprisePermission('resellers', 'view'),
    (req, res) => handlePartnerTierDirectory('reseller', req, res)
  );

  // ---------------------------------------------------------------------------
  // 8. Enterprise Orders & Strict Payment Verification
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/orders',
    requireEnterprisePermission('orders', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const orderStatus = String(req.query.orderStatus ?? 'all').trim();
      const paymentStatus = String(req.query.paymentStatus ?? 'all').trim();
      const dateFrom = String(req.query.dateFrom ?? '').trim();
      const dateTo = String(req.query.dateTo ?? '').trim();

      try {
        const [orderRows, paymentRows, itemRows] = await Promise.all([
          db
            .select({
              id: orders.id,
              orderNumber: orders.orderNumber,
              buyerUserId: orders.buyerUserId,
              buyerName: users.fullName,
              buyerEmail: users.email,
              buyerMemberId: users.memberId,
              guestName: orders.guestName,
              guestEmail: orders.guestEmail,
              fulfillmentLocationLabel: orders.fulfillmentLocationLabel,
              fulfillmentPartnerId: orders.fulfillmentPartnerId,
              fulfillmentStatus: orders.fulfillmentStatus,
              orderChannel: orders.orderChannel,
              orderStatus: orders.orderStatus,
              totalAmount: orders.totalAmount,
              currency: orders.currency,
              stockReservationExpiresAt: orders.stockReservationExpiresAt,
              refundStatus: orders.refundStatus,
              refundAmount: orders.refundAmount,
              refundMethod: orders.refundMethod,
              refundReference: orders.refundReference,
              refundReason: orders.refundReason,
              refundedAt: orders.refundedAt,
              createdAt: orders.createdAt,
            })
            .from(orders)
            .leftJoin(users, eq(orders.buyerUserId, users.id))
            .orderBy(desc(orders.createdAt)),
          db.select().from(payments),
          db
            .select({
              orderId: orderItems.orderId,
              quantity: orderItems.quantity,
            })
            .from(orderItems),
        ]);

        const payMap = new Map(paymentRows.map((p) => [p.orderId, p]));
        const qtyMap = new Map<string, number>();
        for (const it of itemRows) {
          qtyMap.set(it.orderId, (qtyMap.get(it.orderId) ?? 0) + it.quantity);
        }

        const filtered = orderRows
          .map((o) => {
            const p = payMap.get(o.id);
            return {
              ...o,
              buyerDisplayName: o.buyerName ?? o.guestName ?? 'Guest Customer',
              buyerDisplayEmail: o.buyerEmail ?? o.guestEmail ?? null,
              paymentStatus: p?.paymentStatus ?? 'unpaid',
              paymentMethod: p?.paymentMethod ?? 'bank_transfer',
              paymentReference: p?.paymentReference ?? null,
              recipientType: p?.recipientType ?? 'dgoinks_hub',
              recipientPartnerId: p?.recipientPartnerId ?? o.fulfillmentPartnerId ?? null,
              recipientLabelSnapshot: p?.recipientLabelSnapshot ?? o.fulfillmentLocationLabel ?? null,
              recipientBankName: p?.recipientBankName ?? null,
              recipientAccountNumber: p?.recipientAccountNumber ?? null,
              recipientAccountHolder: p?.recipientAccountHolder ?? null,
              recipientQrisMerchantId: p?.recipientQrisMerchantId ?? null,
              proofImageUrl: p?.proofImageUrl ?? null,
              proofNotes: p?.proofNotes ?? null,
              rejectedReason: p?.rejectedReason ?? null,
              verifiedAt: p?.verifiedAt ?? null,
              totalUnits: qtyMap.get(o.id) ?? 0,
            };
          })
          .filter((o) => {
            if (orderStatus !== 'all' && o.orderStatus !== orderStatus) return false;
            if (paymentStatus !== 'all' && o.paymentStatus !== paymentStatus) return false;
            if (dateFrom && o.createdAt.slice(0, 10) < dateFrom) return false;
            if (dateTo && o.createdAt.slice(0, 10) > dateTo) return false;
            if (!q) return true;
            return `${o.orderNumber} ${o.buyerDisplayName} ${o.buyerDisplayEmail ?? ''} ${o.buyerMemberId ?? ''} ${o.paymentReference ?? ''} ${o.recipientLabelSnapshot ?? ''}`
              .toLowerCase()
              .includes(q);
          });

        return res.json({
          ok: true,
          total: filtered.length,
          page,
          pageSize,
          items: filtered.slice(offset, offset + pageSize),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load orders.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/orders/:id',
    requireEnterprisePermission('orders', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const orderId = String(req.params.id ?? '');
      try {
        const ordRows = await db
          .select({
            id: orders.id,
            orderNumber: orders.orderNumber,
            buyerUserId: orders.buyerUserId,
            buyerName: users.fullName,
            buyerEmail: users.email,
            buyerMemberId: users.memberId,
            guestName: orders.guestName,
            guestEmail: orders.guestEmail,
            guestPhone: orders.guestPhone,
            fulfillmentPartnerId: orders.fulfillmentPartnerId,
            fulfillmentLocationLabel: orders.fulfillmentLocationLabel,
            fulfillmentStatus: orders.fulfillmentStatus,
            shippingSnapshotJson: orders.shippingSnapshotJson,
            orderChannel: orders.orderChannel,
            orderStatus: orders.orderStatus,
            priceTierSnapshot: orders.priceTierSnapshot,
            subtotalAmount: orders.subtotalAmount,
            shippingCostAmount: orders.shippingCostAmount,
            discountAmount: orders.discountAmount,
            totalAmount: orders.totalAmount,
            currency: orders.currency,
            stockReservationExpiresAt: orders.stockReservationExpiresAt,
            refundStatus: orders.refundStatus,
            refundAmount: orders.refundAmount,
            refundMethod: orders.refundMethod,
            refundReference: orders.refundReference,
            refundReason: orders.refundReason,
            refundedAt: orders.refundedAt,
            notes: orders.notes,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .leftJoin(users, eq(orders.buyerUserId, users.id))
          .where(eq(orders.id, orderId))
          .limit(1);

        if (ordRows.length === 0) return res.status(404).json({ ok: false, message: 'Order not found.' });

        const [items, payRows, histRows, fulRows] = await Promise.all([
          db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
          db.select().from(payments).where(eq(payments.orderId, orderId)),
          db
            .select()
            .from(orderStatusHistory)
            .where(eq(orderStatusHistory.orderId, orderId))
            .orderBy(asc(orderStatusHistory.createdAt)),
          db
            .select()
            .from(fulfillments)
            .where(eq(fulfillments.orderId, orderId))
            .orderBy(desc(fulfillments.createdAt)),
        ]);

        let shippingSnapshot = null;
        try {
          shippingSnapshot = ordRows[0].shippingSnapshotJson
            ? JSON.parse(ordRows[0].shippingSnapshotJson)
            : null;
        } catch {
          shippingSnapshot = null;
        }

        return res.json({
          ok: true,
          order: {
            ...ordRows[0],
            shippingSnapshot,
            items,
            payment: payRows[0] ?? null,
            statusHistory: histRows,
            fulfillments: fulRows,
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load order detail.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/orders/:id/verify-payment',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('orders', 'approve'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;

      if (!hasOperationalCapability(actor.roleCode, actor.secondaryRoles, 'payments.verify')) {
        return res.status(403).json({
          ok: false,
          message: 'Insufficient authority: payment verification capability is required.',
        });
      }

      const orderId = String(req.params.id ?? '');
      const paymentReference = String(req.body?.paymentReference ?? '').trim();

      try {
        const ordRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
        if (ordRows.length === 0) {
          return res.status(404).json({ ok: false, message: 'Order not found.' });
        }
        const order = ordRows[0];
        if (order.orderStatus === 'cancelled' || order.orderStatus === 'returned') {
          return res.status(400).json({
            ok: false,
            message: 'Cannot verify payment for a cancelled or returned order.',
          });
        }

        const nowIso = new Date().toISOString();
        const nextStatus = ['pending', 'awaiting_payment', 'pending_payment', 'payment_pending_verification'].includes(
          order.orderStatus
        )
          ? 'paid'
          : order.orderStatus;

        await db.transaction(async (tx) => {
          const payRows = await tx.select().from(payments).where(eq(payments.orderId, orderId)).limit(1);
          if (payRows.length > 0) {
            await tx
              .update(payments)
              .set({
                paymentStatus: 'paid',
                amountPaid: order.totalAmount,
                paymentReference: paymentReference || payRows[0].paymentReference,
                verifiedByUserId: actor.id,
                verifiedAt: nowIso,
                rejectedReason: null,
                paidAt: nowIso,
              })
              .where(eq(payments.id, payRows[0].id));
          } else {
            await tx.insert(payments).values({
              id: crypto.randomUUID(),
              orderId,
              paymentMethod: 'manual_verification',
              paymentReference: paymentReference || null,
              amountPaid: order.totalAmount,
              currency: order.currency,
              paymentStatus: 'paid',
              recipientType: order.fulfillmentPartnerId ? 'dgoinks_hub' : 'hq',
              recipientPartnerId: order.fulfillmentPartnerId ?? null,
              recipientLabelSnapshot: order.fulfillmentLocationLabel ?? null,
              verifiedByUserId: actor.id,
              verifiedAt: nowIso,
              paidAt: nowIso,
            });
          }

          if (nextStatus !== order.orderStatus) {
            await tx
              .update(orders)
              .set({ orderStatus: nextStatus, updatedAt: nowIso })
              .where(eq(orders.id, orderId));

            await tx.insert(orderStatusHistory).values({
              id: crypto.randomUUID(),
              orderId,
              fromStatus: order.orderStatus,
              toStatus: nextStatus,
              changedByUserId: actor.id,
              reason: paymentReference
                ? `Payment verified by finance/admin (Ref: ${paymentReference})`
                : 'Payment verified manually by authorized staff',
            });
          }
        });

        await Promise.all([
          writeAuditLog(
            db,
            actor.id,
            'order_payment_verified',
            'payments',
            orderId,
            { orderNumber: order.orderNumber, amountPaid: order.totalAmount, paymentReference },
            { actorRole: actor.roleCode, eventType: 'commerce' }
          ),
          writeFinancialAuditLog(db, {
            actorUserId: actor.id,
            actorRole: actor.roleCode,
            eventType: 'payment_verification',
            action: 'admin_order_payment_verified',
            targetTable: 'orders',
            targetId: orderId,
            amount: order.totalAmount,
            currency: order.currency,
            details: { orderNumber: order.orderNumber, paymentReference: paymentReference || null },
          }),
        ]);

        await emitAdminNotification(db, {
          category: 'order',
          title: `Payment Verified (${order.orderNumber})`,
          message: `${actor.email} verified payment of ${order.totalAmount} ${order.currency} for ${order.orderNumber}.`,
          severity: 'info',
          targetEntity: 'orders',
          targetId: orderId,
          createdByUserId: actor.id,
        });

        await evaluateAndRecordOrderCommissions(db, orderId, actor.id).catch(() => undefined);

        if (order.buyerUserId) {
          await createAndQueueBusinessNotification(db, {
            recipientUserId: order.buyerUserId,
            category: 'payment',
            messageGroup: 'transactional',
            notificationType: 'payment_verified',
            title: `Pembayaran Pesanan ${order.orderNumber} Terverifikasi`,
            message: `Pembayaran sebesar Rp ${order.totalAmount.toLocaleString('id-ID')} untuk pesanan ${order.orderNumber} telah diverifikasi.`,
            relatedEntityType: 'orders',
            relatedRecordId: orderId,
            priority: 'high',
            idempotencyKey: `pay_verified:${orderId}`,
            emailTemplateKey: 'payment_confirmation',
            whatsappTemplateKey: 'wa_payment_verified',
            templateVariables: {
              orderNumber: order.orderNumber,
              amount: `Rp ${order.totalAmount.toLocaleString('id-ID')}`,
              currency: order.currency,
              paymentReference: paymentReference || 'Terverifikasi Finance',
            },
          });
        }

        if (order.fulfillmentPartnerId) {
          const pRows = await db
            .select({ userId: partnerProfiles.userId })
            .from(partnerProfiles)
            .where(eq(partnerProfiles.id, order.fulfillmentPartnerId))
            .limit(1);
          const pUserId = pRows[0]?.userId;
          if (pUserId && pUserId !== order.buyerUserId) {
            await createAndQueueBusinessNotification(db, {
              recipientUserId: pUserId,
              category: 'partner',
              messageGroup: 'operational',
              notificationType: 'partner_order_payment_verified',
              title: `Pembayaran Terverifikasi untuk Pesanan ${order.orderNumber}`,
              message: `Pembayaran pesanan ${order.orderNumber} telah terverifikasi dan siap diproses di hub/mitra Anda.`,
              relatedEntityType: 'orders',
              relatedRecordId: orderId,
              priority: 'normal',
              idempotencyKey: `partner_pay_verified:${orderId}:${pUserId}`,
            });
          }
        }

        return res.json({
          ok: true,
          orderStatus: nextStatus,
          paymentStatus: 'paid',
          message: `Payment verified for order ${order.orderNumber}.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to verify payment.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 9. Reports & Analytics (11 Real Reports + Formula-Safe CSV Export)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/reports',
    requireEnterprisePermission('reports', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const type = String(req.query.type ?? 'sales').trim();
      const format = String(req.query.format ?? 'json').trim();
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const dateFrom = String(req.query.dateFrom ?? '').trim();
      const dateTo = String(req.query.dateTo ?? '').trim();
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);

      if (format === 'csv') {
        const { roleCodes, isSuperAdmin, grants } = await resolveUserGrants(db, user);
        const canExport =
          isSuperAdmin || evaluatePermissionFromGrants(roleCodes, grants, 'reports', 'export');
        if (!canExport) {
          return res.status(403).json({
            ok: false,
            message: 'Insufficient RBAC permission: "reports.export" is required for CSV export.',
          });
        }
      }

      const inDateRange = (iso: string | null | undefined): boolean => {
        if (!iso) return true;
        const day = iso.slice(0, 10);
        if (dateFrom && day < dateFrom) return false;
        if (dateTo && day > dateTo) return false;
        return true;
      };

      try {
        let headers: string[] = [];
        let rows: Array<Array<string | number | boolean | null>> = [];

        if (type === 'customers') {
          const data = await db
            .select({
              memberId: users.memberId,
              fullName: users.fullName,
              email: users.email,
              phoneWhatsapp: users.phoneWhatsapp,
              roleCode: roles.code,
              accountStatus: users.accountStatus,
              referredByMemberId: users.referredByMemberId,
              createdAt: users.createdAt,
            })
            .from(users)
            .innerJoin(roles, eq(users.roleId, roles.id))
            .orderBy(desc(users.createdAt));

          headers = ['Member ID', 'Full Name', 'Email', 'Phone', 'Role', 'Status', 'Referred By', 'Joined At'];
          rows = data
            .filter((d) => inDateRange(d.createdAt))
            .filter((d) => !q || `${d.memberId ?? ''} ${d.fullName} ${d.email}`.toLowerCase().includes(q))
            .map((d) => [
              d.memberId ?? '-',
              d.fullName,
              d.email,
              d.phoneWhatsapp ?? '-',
              d.roleCode,
              d.accountStatus,
              d.referredByMemberId ?? '-',
              d.createdAt,
            ]);
        } else if (
          type === 'partners' ||
          type === 'distributors' ||
          type === 'hubs' ||
          type === 'resellers'
        ) {
          const data = await db
            .select({
              partnerCode: partnerProfiles.partnerCode,
              partnerTier: partnerProfiles.partnerTier,
              businessName: partnerProfiles.businessName,
              contactPerson: partnerProfiles.contactPerson,
              phoneWhatsapp: partnerProfiles.phoneWhatsapp,
              cityProvince: partnerProfiles.cityProvince,
              verificationStatus: partnerProfiles.verificationStatus,
              isPublicListed: partnerProfiles.isPublicListed,
              createdAt: partnerProfiles.createdAt,
            })
            .from(partnerProfiles)
            .orderBy(desc(partnerProfiles.createdAt));

          const tierMatch =
            type === 'distributors'
              ? 'distributor'
              : type === 'hubs'
                ? 'dgoinks_hub'
                : type === 'resellers'
                  ? 'reseller'
                  : null;

          headers = ['Partner Code', 'Tier', 'Business Name', 'Contact Person', 'Phone', 'City/Province', 'Verification', 'Public Listed', 'Created'];
          rows = data
            .filter((d) => (!tierMatch ? true : d.partnerTier === tierMatch))
            .filter((d) => inDateRange(d.createdAt))
            .filter((d) => !q || `${d.partnerCode} ${d.businessName} ${d.cityProvince}`.toLowerCase().includes(q))
            .map((d) => [
              d.partnerCode,
              d.partnerTier,
              d.businessName,
              d.contactPerson,
              d.phoneWhatsapp,
              d.cityProvince,
              d.verificationStatus,
              d.isPublicListed ? 'Yes' : 'No',
              d.createdAt,
            ]);
        } else if (type === 'products') {
          const data = await db
            .select({
              sku: products.sku,
              name: products.name,
              categoryName: productCategories.name,
              status: products.status,
              priceAmount: products.priceAmount,
              currency: products.currency,
              createdAt: products.createdAt,
            })
            .from(products)
            .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
            .orderBy(asc(products.name));

          headers = ['SKU', 'Product Name', 'Category', 'Status', 'Base Price', 'Currency', 'Created At'];
          rows = data
            .filter((d) => inDateRange(d.createdAt))
            .filter((d) => !q || `${d.sku ?? ''} ${d.name} ${d.categoryName ?? ''}`.toLowerCase().includes(q))
            .map((d) => [
              d.sku ?? '-',
              d.name,
              d.categoryName ?? 'Uncategorized',
              d.status,
              d.priceAmount ?? 0,
              d.currency,
              d.createdAt,
            ]);
        } else if (type === 'inventory') {
          const data = await db
            .select({
              sku: products.sku,
              productName: products.name,
              variantName: productVariants.variantName,
              warehouseName: warehouses.name,
              quantityAvailable: inventoryBalances.quantityAvailable,
              quantityReserved: inventoryBalances.quantityReserved,
              reorderThreshold: inventoryBalances.reorderThreshold,
              updatedAt: inventoryBalances.updatedAt,
            })
            .from(inventoryBalances)
            .innerJoin(products, eq(inventoryBalances.productId, products.id))
            .innerJoin(warehouses, eq(inventoryBalances.warehouseId, warehouses.id))
            .leftJoin(productVariants, eq(inventoryBalances.variantId, productVariants.id))
            .orderBy(asc(warehouses.name), asc(products.name));

          headers = ['SKU', 'Product', 'Variant', 'Warehouse', 'Available', 'Reserved', 'Reorder Level', 'Updated At'];
          rows = data
            .filter((d) => !q || `${d.sku ?? ''} ${d.productName} ${d.warehouseName}`.toLowerCase().includes(q))
            .map((d) => [
              d.sku ?? '-',
              d.productName,
              d.variantName ?? 'Standard',
              d.warehouseName,
              d.quantityAvailable,
              d.quantityReserved,
              d.reorderThreshold,
              d.updatedAt,
            ]);
        } else if (type === 'movements') {
          const data = await db
            .select({
              movementType: inventoryMovements.movementType,
              productName: products.name,
              warehouseName: warehouses.name,
              quantityDelta: inventoryMovements.quantityDelta,
              quantityBefore: inventoryMovements.quantityBefore,
              quantityAfter: inventoryMovements.quantityAfter,
              reason: inventoryMovements.reason,
              createdAt: inventoryMovements.createdAt,
            })
            .from(inventoryMovements)
            .innerJoin(products, eq(inventoryMovements.productId, products.id))
            .innerJoin(warehouses, eq(inventoryMovements.warehouseId, warehouses.id))
            .orderBy(desc(inventoryMovements.createdAt));

          headers = ['Type', 'Product', 'Warehouse', 'Delta', 'Before', 'After', 'Reason', 'Timestamp'];
          rows = data
            .filter((d) => inDateRange(d.createdAt))
            .filter((d) => !q || `${d.movementType} ${d.productName} ${d.warehouseName} ${d.reason}`.toLowerCase().includes(q))
            .map((d) => [
              d.movementType,
              d.productName,
              d.warehouseName,
              d.quantityDelta,
              d.quantityBefore,
              d.quantityAfter,
              d.reason,
              d.createdAt,
            ]);
        } else if (type === 'orders') {
          const [ordData, payData] = await Promise.all([
            db
              .select({
                id: orders.id,
                orderNumber: orders.orderNumber,
                buyerName: users.fullName,
                guestName: orders.guestName,
                orderChannel: orders.orderChannel,
                orderStatus: orders.orderStatus,
                totalAmount: orders.totalAmount,
                currency: orders.currency,
                createdAt: orders.createdAt,
              })
              .from(orders)
              .leftJoin(users, eq(orders.buyerUserId, users.id))
              .orderBy(desc(orders.createdAt)),
            db.select({ orderId: payments.orderId, paymentStatus: payments.paymentStatus }).from(payments),
          ]);
          const payMap = new Map(payData.map((p) => [p.orderId, p.paymentStatus]));

          headers = ['Order Number', 'Buyer', 'Channel', 'Order Status', 'Payment Status', 'Total Amount', 'Currency', 'Created At'];
          rows = ordData
            .filter((d) => inDateRange(d.createdAt))
            .filter((d) => !q || `${d.orderNumber} ${d.buyerName ?? ''} ${d.guestName ?? ''}`.toLowerCase().includes(q))
            .map((d) => [
              d.orderNumber,
              d.buyerName ?? d.guestName ?? 'Guest',
              d.orderChannel,
              d.orderStatus,
              payMap.get(d.id) ?? 'unpaid',
              d.totalAmount,
              d.currency,
              d.createdAt,
            ]);
        } else if (type === 'activity') {
          const data = await db
            .select({
              actorEmail: users.email,
              actorRole: auditLogs.actorRole,
              action: auditLogs.action,
              targetTable: auditLogs.targetTable,
              targetId: auditLogs.targetId,
              createdAt: auditLogs.createdAt,
            })
            .from(auditLogs)
            .leftJoin(users, eq(auditLogs.actorUserId, users.id))
            .orderBy(desc(auditLogs.createdAt));

          headers = ['Actor Email', 'Actor Role', 'Action', 'Target Table', 'Target ID', 'Timestamp'];
          rows = data
            .filter((d) => inDateRange(d.createdAt))
            .filter((d) => !q || `${d.actorEmail ?? ''} ${d.action} ${d.targetTable}`.toLowerCase().includes(q))
            .map((d) => [
              d.actorEmail ?? 'System',
              d.actorRole ?? '-',
              d.action,
              d.targetTable,
              d.targetId ?? '-',
              d.createdAt,
            ]);
        } else {
          // Default: 'sales' daily breakdown
          const [ordData, payData] = await Promise.all([
            db
              .select({
                id: orders.id,
                orderNumber: orders.orderNumber,
                orderStatus: orders.orderStatus,
                totalAmount: orders.totalAmount,
                currency: orders.currency,
                buyerUserId: orders.buyerUserId,
                orderChannel: orders.orderChannel,
                createdAt: orders.createdAt,
              })
              .from(orders),
            db
              .select({
                orderId: payments.orderId,
                paymentStatus: payments.paymentStatus,
                amountPaid: payments.amountPaid,
              })
              .from(payments),
          ]);
          const filteredOrds = ordData.filter((o) => inDateRange(o.createdAt));
          const summary = computeEnterpriseSalesMetrics(filteredOrds, payData, 'Selected Window');
          headers = ['Date', 'Orders Count', 'Gross Order Value (IDR)', 'Verified Revenue (IDR)'];
          rows = summary.dailySeries.map((d) => [
            d.date,
            d.ordersCount,
            d.grossAmount,
            d.verifiedRevenue,
          ]);
        }

        if (format === 'csv') {
          const csvBody = buildSafeCsvContent(headers, rows);
          await writeAuditLog(
            db,
            user.id,
            'report_exported_csv',
            'reports',
            type,
            { type, rowCount: rows.length },
            { actorRole: user.roleCode, eventType: 'operations' }
          );
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="dgoinks-${type}-report.csv"`
          );
          return res.send(csvBody);
        }

        return res.json({
          ok: true,
          reportType: type,
          headers,
          total: rows.length,
          page,
          pageSize,
          rows: rows.slice(offset, offset + pageSize),
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to build report.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 10. Immutable Audit Trail Viewer (Read-Only, Zero Edit/Delete Routes)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/audit-logs',
    requireEnterprisePermission('audit_logs', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const { page, pageSize, offset } = parsePagination(req.query as Record<string, unknown>);
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const targetTable = String(req.query.targetTable ?? 'all').trim();
      const action = String(req.query.action ?? 'all').trim();
      const dateFrom = String(req.query.dateFrom ?? '').trim();
      const dateTo = String(req.query.dateTo ?? '').trim();

      try {
        const rows = await db
          .select({
            id: auditLogs.id,
            actorUserId: auditLogs.actorUserId,
            actorEmail: users.email,
            actorName: users.fullName,
            actorRole: auditLogs.actorRole,
            eventType: auditLogs.eventType,
            action: auditLogs.action,
            targetTable: auditLogs.targetTable,
            targetId: auditLogs.targetId,
            detailsJson: auditLogs.detailsJson,
            createdAt: auditLogs.createdAt,
          })
          .from(auditLogs)
          .leftJoin(users, eq(auditLogs.actorUserId, users.id))
          .orderBy(desc(auditLogs.createdAt))
          .limit(500);

        const filtered = rows.filter((r) => {
          if (targetTable !== 'all' && r.targetTable !== targetTable) return false;
          if (action !== 'all' && r.action !== action) return false;
          if (dateFrom && r.createdAt.slice(0, 10) < dateFrom) return false;
          if (dateTo && r.createdAt.slice(0, 10) > dateTo) return false;
          if (!q) return true;
          return `${r.actorEmail ?? ''} ${r.actorName ?? ''} ${r.action} ${r.targetTable} ${r.targetId ?? ''}`
            .toLowerCase()
            .includes(q);
        });

        const paged = filtered.slice(offset, offset + pageSize).map((r) => ({
          ...r,
          detailsJson: sanitizeAuditDetails(r.detailsJson),
        }));

        return res.json({
          ok: true,
          total: filtered.length,
          page,
          pageSize,
          items: paged,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load audit logs.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 11. Administrative Notification Center
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/notifications',
    requireEnterprisePermission('notifications', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const category = String(req.query.category ?? 'all').trim();
      const unreadOnly = String(req.query.unreadOnly ?? 'false') === 'true';

      try {
        const rows = await db
          .select({
            recipientId: notificationRecipients.id,
            notificationId: administrativeNotifications.id,
            category: administrativeNotifications.category,
            title: administrativeNotifications.title,
            message: administrativeNotifications.message,
            severity: administrativeNotifications.severity,
            targetEntity: administrativeNotifications.targetEntity,
            targetId: administrativeNotifications.targetId,
            isRead: notificationRecipients.isRead,
            readAt: notificationRecipients.readAt,
            createdAt: administrativeNotifications.createdAt,
          })
          .from(notificationRecipients)
          .innerJoin(
            administrativeNotifications,
            eq(notificationRecipients.notificationId, administrativeNotifications.id)
          )
          .where(eq(notificationRecipients.recipientUserId, user.id))
          .orderBy(desc(administrativeNotifications.createdAt))
          .limit(100);

        const unreadCount = rows.filter((r) => !r.isRead).length;
        const filtered = rows.filter((r) => {
          if (category !== 'all' && r.category !== category) return false;
          if (unreadOnly && r.isRead) return false;
          return true;
        });

        return res.json({
          ok: true,
          unreadCount,
          items: filtered,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load notifications.',
        });
      }
    }
  );

  app.patch(
    '/api/enterprise/notifications/:id/read',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('notifications', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      const notificationId = String(req.params.id ?? '');
      try {
        await db
          .update(notificationRecipients)
          .set({ isRead: true, readAt: new Date().toISOString() })
          .where(
            and(
              eq(notificationRecipients.notificationId, notificationId),
              eq(notificationRecipients.recipientUserId, user.id)
            )
          );
        return res.json({ ok: true });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to update notification.',
        });
      }
    }
  );

  app.post(
    '/api/enterprise/notifications/read-all',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('notifications', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const user = req.authUser!;
      try {
        await db
          .update(notificationRecipients)
          .set({ isRead: true, readAt: new Date().toISOString() })
          .where(
            and(
              eq(notificationRecipients.recipientUserId, user.id),
              eq(notificationRecipients.isRead, false)
            )
          );
        return res.json({ ok: true });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to mark notifications read.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 12. Protected System Settings (Security Restricted Strictly to Super Admin)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/settings',
    requireEnterprisePermission('settings', 'view'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const isSuperAdmin = actor.roleCode === 'super_admin';

      try {
        const rows = await db
          .select()
          .from(systemSettings)
          .orderBy(asc(systemSettings.settingGroup), asc(systemSettings.settingKey));

        const items = rows.map((r) => {
          let parsedVal: unknown = r.valueJson;
          try {
            parsedVal = JSON.parse(r.valueJson);
          } catch {
            parsedVal = r.valueJson;
          }
          if (!isSuperAdmin && (r.isSensitive || r.settingGroup === 'security')) {
            return {
              id: r.id,
              settingGroup: r.settingGroup,
              settingKey: r.settingKey,
              value: '[RESTRICTED TO SUPER ADMIN]',
              isSensitive: true,
              restricted: true,
              updatedAt: r.updatedAt,
            };
          }
          return {
            id: r.id,
            settingGroup: r.settingGroup,
            settingKey: r.settingKey,
            value: parsedVal,
            isSensitive: Boolean(r.isSensitive),
            restricted: false,
            updatedAt: r.updatedAt,
          };
        });

        return res.json({
          ok: true,
          groups: SYSTEM_SETTING_GROUPS,
          isSuperAdmin,
          items,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load settings.',
        });
      }
    }
  );

  app.put(
    '/api/enterprise/settings',
    requireSameOriginForCookieMutation,
    requireEnterprisePermission('settings', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      const actor = req.authUser!;
      const isSuperAdmin = actor.roleCode === 'super_admin';
      const updates = Array.isArray(req.body?.settings) ? req.body.settings : null;

      if (!updates || updates.length === 0) {
        return res.status(400).json({ ok: false, message: 'Provide settings array to update.' });
      }

      try {
        const existingRows = await db.select().from(systemSettings);
        const existingByKey = new Map(existingRows.map((r) => [r.settingKey, r]));

        for (const item of updates) {
          const key = String(item?.settingKey ?? '').trim();
          const group = String(item?.settingGroup ?? '').trim();
          const existing = existingByKey.get(key);
          const effectiveGroup = existing?.settingGroup ?? group;
          const isSensitive = Boolean(existing?.isSensitive) || effectiveGroup === 'security';

          if (isSensitive && !isSuperAdmin) {
            return res.status(403).json({
              ok: false,
              message: `Only Super Admin may modify security or sensitive setting "${key}".`,
            });
          }
        }

        const nowIso = new Date().toISOString();
        await db.transaction(async (tx) => {
          for (const item of updates) {
            const key = String(item?.settingKey ?? '').trim();
            if (!key) continue;
            const existing = existingByKey.get(key);
            const valueJson = JSON.stringify(item?.value ?? '');
            if (existing) {
              await tx
                .update(systemSettings)
                .set({
                  valueJson,
                  updatedByUserId: actor.id,
                  updatedAt: nowIso,
                })
                .where(eq(systemSettings.id, existing.id));
            }
          }
        });

        await writeAuditLog(
          db,
          actor.id,
          'system_settings_updated',
          'system_settings',
          'batch',
          { keys: updates.map((u: any) => String(u?.settingKey ?? '')) },
          { actorRole: actor.roleCode, eventType: 'governance' }
        );

        return res.json({ ok: true, message: 'System settings saved to Turso.' });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to save system settings.',
        });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 13. Commission & Financial Module Preparation (Strictly Disabled / Honest)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/enterprise/preparation/commissions',
    requireEnterprisePermission('commissions', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [policies, partners] = await Promise.all([
          db.select().from(commissionPolicies).orderBy(asc(commissionPolicies.createdAt)),
          db
            .select({
              partnerTier: partnerProfiles.partnerTier,
              verificationStatus: partnerProfiles.verificationStatus,
            })
            .from(partnerProfiles),
        ]);

        const approved = partners.filter((p) => p.verificationStatus === 'approved');

        return res.json({
          ok: true,
          moduleStatus: 'pending_policy_approval',
          mlmProhibited: true,
          executionEnabled: false,
          policies,
          approvedPartnersSummary: {
            resellers: approved.filter((p) => p.partnerTier === 'reseller').length,
            hubs: approved.filter((p) => p.partnerTier === 'dgoinks_hub').length,
            distributors: approved.filter((p) => p.partnerTier === 'distributor').length,
            strategicPartners: approved.filter((p) => p.partnerTier === 'strategic_partner').length,
          },
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load commission preparation.',
        });
      }
    }
  );

  app.get(
    '/api/enterprise/preparation/finance',
    requireEnterprisePermission('finance', 'view'),
    async (_req: AuthedRequest, res: Response) => {
      const db = getDb()!;
      try {
        const [modules, allOrders, allPayments] = await Promise.all([
          db.select().from(financeModuleSettings).orderBy(asc(financeModuleSettings.displayName)),
          db
            .select({
              id: orders.id,
              orderNumber: orders.orderNumber,
              orderStatus: orders.orderStatus,
              totalAmount: orders.totalAmount,
              currency: orders.currency,
              buyerUserId: orders.buyerUserId,
              orderChannel: orders.orderChannel,
              createdAt: orders.createdAt,
            })
            .from(orders),
          db
            .select({
              orderId: payments.orderId,
              paymentStatus: payments.paymentStatus,
              amountPaid: payments.amountPaid,
            })
            .from(payments),
        ]);

        const allTime = computeEnterpriseSalesMetrics(allOrders, allPayments, 'All Time');
        const monthWin = resolveDateRangeWindow('month');
        const monthOrders = allOrders.filter(
          (o) => o.createdAt >= monthWin.startIso && o.createdAt <= monthWin.endIso
        );
        const monthIds = new Set(monthOrders.map((o) => o.id));
        const monthSummary = computeEnterpriseSalesMetrics(
          monthOrders,
          allPayments.filter((p) => monthIds.has(p.orderId)),
          'This Month'
        );

        return res.json({
          ok: true,
          moduleStatus: 'under_development',
          walletExecutionEnabled: false,
          settlementsExecutionEnabled: false,
          modules,
          allTimeSummary: allTime,
          currentMonthSummary: monthSummary,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to load financial preparation.',
        });
      }
    }
  );
}

function orMatchUserId(userId: string) {
  return sql`(${auditLogs.actorUserId} = ${userId} OR ${auditLogs.targetId} = ${userId})`;
}
