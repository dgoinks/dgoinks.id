import 'dotenv/config';
import { getTursoClient, getTursoConfigStatus, resetDbClientCache } from './client';
import { hashPassword } from '../server/auth';

async function readPasswordFromStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    process.stderr.write('Enter new Super Admin password (min 8 chars): ');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    if (process.stdin.isTTY && chunks.some((b) => b.includes('\n'))) {
      break;
    }
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

async function run() {
  const cfg = getTursoConfigStatus();
  if (!cfg.configured) {
    console.error(`[db:reset-superadmin] ${cfg.message}`);
    process.exit(1);
  }

  let newPassword = process.env.NEW_SUPERADMIN_PASSWORD?.trim() ?? '';
  if (!newPassword) {
    newPassword = await readPasswordFromStdin();
  }

  if (newPassword.length < 8) {
    console.error(
      '[db:reset-superadmin] New password must be at least 8 characters. Pass NEW_SUPERADMIN_PASSWORD in environment or pipe it via stdin.'
    );
    process.exit(1);
  }

  const targetIdentifier = (process.env.TARGET_SUPERADMIN_IDENTIFIER ?? '').trim();
  const client = getTursoClient();
  if (!client) {
    console.error('[db:reset-superadmin] Unable to initialize @libsql/client.');
    process.exit(1);
  }

  try {
    const queryResult = targetIdentifier
      ? await client.execute({
          sql: `SELECT u.id, u.member_id, u.email, r.code AS role_code
                FROM users u
                INNER JOIN roles r ON r.id = u.role_id
                WHERE (lower(u.email) = lower(?) OR upper(u.member_id) = upper(?))
                  AND r.code IN ('super_admin', 'admin')
                LIMIT 1`,
          args: [targetIdentifier, targetIdentifier],
        })
      : await client.execute(`
          SELECT u.id, u.member_id, u.email, r.code AS role_code
          FROM users u
          INNER JOIN roles r ON r.id = u.role_id
          WHERE r.code = 'super_admin'
          ORDER BY u.created_at ASC
          LIMIT 1
        `);

    if (queryResult.rows.length === 0) {
      console.error('[db:reset-superadmin] No matching Super Admin account found in database.');
      process.exit(1);
    }

    const row = queryResult.rows[0];
    const userId = String(row.id);
    const email = String(row.email);
    const memberId = String(row.member_id ?? '-');
    const passwordHash = await hashPassword(newPassword);

    await client.execute({
      sql: `UPDATE users
            SET password_hash = ?, account_status = 'active', updated_at = datetime('now')
            WHERE id = ?`,
      args: [passwordHash, userId],
    });
    await client.execute({
      sql: `DELETE FROM user_sessions WHERE user_id = ?`,
      args: [userId],
    });

    console.log(
      `[db:reset-superadmin] Password updated and old sessions revoked for ${memberId} (${email}).`
    );
  } finally {
    resetDbClientCache();
  }
}

run().catch((err) => {
  console.error('[db:reset-superadmin] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
