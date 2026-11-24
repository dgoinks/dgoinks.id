import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import {
  administrativeNotifications,
  notificationRecipients,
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

/**
 * Persists an administrative notification and fans out recipient rows
 * to active enterprise staff members in Turso. Never throws to avoid
 * interrupting primary business transactions.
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
      }
    }

    return notificationId;
  } catch {
    return null;
  }
}
