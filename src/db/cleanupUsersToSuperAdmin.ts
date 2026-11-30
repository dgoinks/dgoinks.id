import crypto from 'node:crypto';
import type { Client } from '@libsql/client';
import { formatMemberId, generateMemberVerificationToken, parseMemberIdSequence } from '../server/auth';

export interface CleanupUsersResult {
  keptUserId: string;
  keptMemberId: string;
  keptEmail: string;
  createdNewSuperAdmin: boolean;
  deletedUserCount: number;
  remainingUserCount: number;
}

/**
 * Retains only a single Super Admin user in the database, safely clearing or
 * nullifying dependent references for all other users before deleting them,
 * and updates the retained Super Admin's password hash.
 */
export async function cleanupUsersKeepSuperAdmin(
  client: Client,
  newPasswordHash: string,
  fallbackAdmin?: {
    email?: string;
    fullName?: string;
    phoneWhatsapp?: string;
  }
): Promise<CleanupUsersResult> {
  if (!newPasswordHash || newPasswordHash.trim().length < 10) {
    throw new Error('A valid hashed password is required.');
  }

  await client.execute('PRAGMA foreign_keys = ON');

  const userRows = await client.execute(`
    SELECT
      u.id,
      u.member_id,
      u.email,
      u.full_name,
      u.role_id,
      r.code AS role_code,
      EXISTS(
        SELECT 1 FROM user_roles ur
        INNER JOIN roles sr ON sr.id = ur.role_id
        WHERE ur.user_id = u.id AND sr.code = 'super_admin'
      ) AS has_super_role
    FROM users u
    LEFT JOIN roles r ON r.id = u.role_id
    ORDER BY
      CASE
        WHEN r.code = 'super_admin' OR has_super_role = 1 THEN 0
        WHEN r.code = 'admin' THEN 1
        ELSE 2
      END ASC,
      u.created_at ASC,
      u.id ASC
  `);

  let keptUserId = '';
  let keptMemberId = '';
  let keptEmail = '';
  let createdNewSuperAdmin = false;
  let deletedUserCount = 0;

  if (userRows.rows.length === 0) {
    const seqRes = await client.execute({
      sql: `SELECT last_value FROM member_sequences WHERE name = ? LIMIT 1`,
      args: ['member_id'],
    });
    const nextSeq = Math.max(1, Number(seqRes.rows[0]?.last_value ?? 0) + 1);
    keptUserId = crypto.randomUUID();
    keptMemberId = formatMemberId(nextSeq);
    keptEmail = (fallbackAdmin?.email ?? 'superadmin@dgoinks.id').trim().toLowerCase();
    const fullName = (fallbackAdmin?.fullName ?? 'Super Admin DGOINKS').trim();
    const phoneWhatsapp = (fallbackAdmin?.phoneWhatsapp ?? '08110000001').trim();
    const nowIso = new Date().toISOString();

    await client.execute({
      sql: `INSERT OR IGNORE INTO member_sequences (name, last_value) VALUES ('member_id', ?)`,
      args: [nextSeq],
    });
    await client.execute({
      sql: `UPDATE member_sequences SET last_value = MAX(last_value, ?), updated_at = datetime('now') WHERE name = 'member_id'`,
      args: [nextSeq],
    });
    await client.execute({
      sql: `INSERT INTO users (
              id, member_id, email, full_name, phone_whatsapp, password_hash,
              role_id, email_verified, accepted_terms_at, account_status
            ) VALUES (?, ?, ?, ?, ?, ?, 'role_super_admin', 1, ?, 'active')`,
      args: [
        keptUserId,
        keptMemberId,
        keptEmail,
        fullName,
        phoneWhatsapp,
        newPasswordHash,
        nowIso,
      ],
    });
    await client.execute({
      sql: `INSERT OR IGNORE INTO user_roles (id, user_id, role_id) VALUES (?, ?, 'role_super_admin')`,
      args: [crypto.randomUUID(), keptUserId],
    });
    await client.execute({
      sql: `INSERT OR IGNORE INTO member_verification_tokens (id, user_id, verification_token, is_active) VALUES (?, ?, ?, 1)`,
      args: [crypto.randomUUID(), keptUserId, generateMemberVerificationToken()],
    });
    createdNewSuperAdmin = true;
  } else {
    const keeper = userRows.rows[0];
    keptUserId = String(keeper.id);
    keptEmail = String(keeper.email);
    keptMemberId = keeper.member_id ? String(keeper.member_id) : '';

    if (!keptMemberId) {
      let maxSeq = 0;
      for (const r of userRows.rows) {
        const s = parseMemberIdSequence(r.member_id != null ? String(r.member_id) : null);
        if (s > maxSeq) maxSeq = s;
      }
      keptMemberId = formatMemberId(maxSeq + 1);
    }

    // Ensure the retained account is an active Super Admin with the new password hash
    await client.execute({
      sql: `UPDATE users
            SET role_id = 'role_super_admin',
                member_id = ?,
                password_hash = ?,
                account_status = 'active',
                updated_at = datetime('now')
            WHERE id = ?`,
      args: [keptMemberId, newPasswordHash, keptUserId],
    });

    await client.execute({
      sql: `DELETE FROM user_roles WHERE user_id = ? AND role_id != 'role_super_admin'`,
      args: [keptUserId],
    });
    await client.execute({
      sql: `INSERT OR IGNORE INTO user_roles (id, user_id, role_id) VALUES (?, ?, 'role_super_admin')`,
      args: [crypto.randomUUID(), keptUserId],
    });
    await client.execute({
      sql: `INSERT OR IGNORE INTO member_verification_tokens (id, user_id, verification_token, is_active) VALUES (?, ?, ?, 1)`,
      args: [crypto.randomUUID(), keptUserId, generateMemberVerificationToken()],
    });

    // Clear non-cascading FKs before deleting all other users
    await client.execute({
      sql: `UPDATE orders SET buyer_user_id = NULL WHERE buyer_user_id IS NOT NULL AND buyer_user_id != ?`,
      args: [keptUserId],
    });
    await client.execute({
      sql: `UPDATE orders
            SET fulfillment_partner_id = NULL
            WHERE fulfillment_partner_id IN (
              SELECT id FROM partner_profiles WHERE user_id != ?
            )`,
      args: [keptUserId],
    });
    await client.execute({
      sql: `UPDATE orders
            SET shipping_address_id = NULL
            WHERE shipping_address_id IN (
              SELECT id FROM addresses WHERE user_id != ?
            )`,
      args: [keptUserId],
    });
    await client.execute({
      sql: `UPDATE audit_logs SET actor_user_id = NULL WHERE actor_user_id IS NOT NULL AND actor_user_id != ?`,
      args: [keptUserId],
    });

    // Clear all user sessions so stale tokens are invalidated cleanly
    await client.execute({
      sql: `DELETE FROM user_sessions`,
    });

    const delRes = await client.execute({
      sql: `DELETE FROM users WHERE id != ?`,
      args: [keptUserId],
    });
    deletedUserCount = Number(delRes.rowsAffected ?? Math.max(0, userRows.rows.length - 1));
  }

  const countRes = await client.execute(`SELECT COUNT(*) AS total FROM users`);
  const remainingUserCount = Number(countRes.rows[0]?.total ?? 0);

  return {
    keptUserId,
    keptMemberId,
    keptEmail,
    createdNewSuperAdmin,
    deletedUserCount,
    remainingUserCount,
  };
}
