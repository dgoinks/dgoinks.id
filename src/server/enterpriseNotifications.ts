import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import {
  administrativeNotifications,
  notificationRecipients,
  notifications,
  roles,
  users,
} from '../db/schema';
import type { DbInstance } from './stage2Routes';

export type NotificationSeverity = 'info' | 'warning' | 'critical';

const ENTERPRISE_RECIPIENT_ROLE_CODES = [
  'super_admin',
  'admin',
  'inventory_manager',
  'warehouse_manager',
  'procurement_officer',
  'order_manager',
  'finance_officer',
  'reporting_officer',
];

export interface EmitNotificationParams {
  category:
    | 'registration'
    | 'partner_application'
    | 'order'
    | 'low_stock'
    | 'purchase_order'
    | 'governance'
    | 'system';
  title: string;
  message: string;
  severity?: NotificationSeverity;
  targetEntity?: string | null;
  targetId?: string | null;
  createdByUserId?: string | null;
}

function mapAdminCategoryToUnified(cat: EmitNotificationParams['category']): string {
  switch (cat) {
    case 'partner_application':
      return 'partner';
    case 'low_stock':
    case 'purchase_order':
      return 'inventory';
    case 'governance':
      return 'security';
    case 'registration':
      return 'transactional';
    default:
      return cat;
  }
}

/**
 * Persists an administrative notification and fans out recipient rows
 * to active enterprise staff members in Turso (syncing both legacy
 * `administrative_notifications` and unified Prompt 8 `notifications`).
 * Never throws to avoid interrupting primary business transactions.
 */
export async function emitAdminNotification(
  db: DbInstance,
  params: EmitNotificationParams
): Promise<string | null> {
  try {
    const notificationId = crypto.randomUUID();
    await db.insert(administrativeNotifications).values({
      id: notificationId,
      category: params.category,
      title: params.title,
      message: params.message,
      severity: params.severity ?? 'info',
      targetEntity: params.targetEntity ?? null,
      targetId: params.targetId ?? null,
      createdByUserId: params.createdByUserId ?? null,
    });

    const staffUsers = await db
      .select({ id: users.id })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(inArray(roles.code, ENTERPRISE_RECIPIENT_ROLE_CODES));

    const unifiedCat = mapAdminCategoryToUnified(params.category);
    const priority =
      params.severity === 'critical' ? 'critical' : params.severity === 'warning' ? 'high' : 'normal';
    const nowIso = new Date().toISOString();

    if (staffUsers.length > 0) {
      for (const u of staffUsers) {
        await db
          .insert(notificationRecipients)
          .values({
            id: crypto.randomUUID(),
            notificationId,
            recipientUserId: u.id,
            isRead: false,
          })
          .onConflictDoNothing();

        await db
          .insert(notifications)
          .values({
            id: crypto.randomUUID(),
            recipientUserId: u.id,
            category: unifiedCat,
            notificationType: `admin_${params.category}`,
            title: params.title,
            message: params.message,
            relatedEntityType: params.targetEntity ?? null,
            relatedRecordId: params.targetId ?? null,
            channel: 'in_app',
            priority,
            deliveryStatus: 'DELIVERED',
            isRead: false,
            idempotencyKey: `in_app:admin_fanout:${notificationId}:${u.id}`,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .onConflictDoNothing();
      }
    }

    return notificationId;
  } catch {
    return null;
  }
}
