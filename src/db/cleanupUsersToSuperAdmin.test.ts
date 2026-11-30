import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hashPassword, verifyPassword } from '../server/auth';
import { bootstrapTursoDatabase } from './bootstrap';
import { cleanupUsersKeepSuperAdmin } from './cleanupUsersToSuperAdmin';
import { getTursoClient, resetDbClientCache } from './client';

test('cleanupUsersKeepSuperAdmin retains only super_admin, clears non-cascading FKs, and sets password hash', async () => {
  const tempDb = path.join(os.tmpdir(), `dgoinks-cleanup-test-${Date.now()}.db`);
  const origUrl = process.env.TURSO_DATABASE_URL;
  const origToken = process.env.TURSO_AUTH_TOKEN;

  try {
    process.env.TURSO_DATABASE_URL = `file:${tempDb}`;
    delete process.env.TURSO_AUTH_TOKEN;
    resetDbClientCache();

    const boot = await bootstrapTursoDatabase();
    assert.equal(boot.connected, true);
    assert.equal(boot.synced, true);

    const client = getTursoClient()!;
    const oldHash = await hashPassword('OldPass123!');

    await client.execute({
      sql: `INSERT INTO users (id, member_id, email, full_name, phone_whatsapp, password_hash, role_id, account_status)
            VALUES ('u-sa', 'ID00001', 'sa@dgoinks.id', 'Super Admin', '08111111111', ?, 'role_super_admin', 'active')`,
      args: [oldHash],
    });
    await client.execute({
      sql: `INSERT INTO users (id, member_id, email, full_name, phone_whatsapp, password_hash, role_id, account_status)
            VALUES ('u-cust', 'ID00002', 'cust@dgoinks.id', 'Customer Satu', '08222222222', ?, 'role_customer_member', 'active')`,
      args: [oldHash],
    });
    await client.execute({
      sql: `INSERT INTO partner_profiles (id, user_id, partner_code, partner_tier, business_name, contact_person, phone_whatsapp, city_province, verification_status)
            VALUES ('pp-cust', 'u-cust', 'DG-RSL-TEST1', 'reseller', 'Toko Uji', 'Customer Satu', '08222222222', 'Jakarta', 'approved')`,
    });
    await client.execute({
      sql: `INSERT INTO addresses (id, user_id, label, recipient_name, phone_whatsapp, street_line, city, province)
            VALUES ('addr-cust', 'u-cust', 'Rumah', 'Customer Satu', '08222222222', 'Jl Mawar 1', 'Jakarta', 'DKI Jakarta')`,
    });
    await client.execute({
      sql: `INSERT INTO orders (id, order_number, buyer_user_id, fulfillment_partner_id, shipping_address_id, total_amount)
            VALUES ('ord-1', 'ORD-TEST-001', 'u-cust', 'pp-cust', 'addr-cust', 15000)`,
    });
    await client.execute({
      sql: `INSERT INTO audit_logs (id, actor_user_id, action, target_table, target_id)
            VALUES ('aud-1', 'u-cust', 'login', 'users', 'u-cust')`,
    });

    const newHash = await hashPassword('admin123');
    const result = await cleanupUsersKeepSuperAdmin(client, newHash);

    assert.equal(result.keptUserId, 'u-sa');
    assert.equal(result.keptEmail, 'sa@dgoinks.id');
    assert.equal(result.keptMemberId, 'ID00001');
    assert.equal(result.createdNewSuperAdmin, false);
    assert.equal(result.deletedUserCount, 1);
    assert.equal(result.remainingUserCount, 1);

    const saRow = await client.execute(`SELECT password_hash, role_id FROM users WHERE id = 'u-sa'`);
    assert.equal(saRow.rows.length, 1);
    assert.equal(String(saRow.rows[0].role_id), 'role_super_admin');
    assert.equal(await verifyPassword('admin123', String(saRow.rows[0].password_hash)), true);
    assert.equal(await verifyPassword('OldPass123!', String(saRow.rows[0].password_hash)), false);

    // Orders & audit_logs preserved with nullified references
    const ordRow = await client.execute(`SELECT buyer_user_id, fulfillment_partner_id, shipping_address_id FROM orders WHERE id = 'ord-1'`);
    assert.equal(ordRow.rows[0].buyer_user_id, null);
    assert.equal(ordRow.rows[0].fulfillment_partner_id, null);
    assert.equal(ordRow.rows[0].shipping_address_id, null);
  } finally {
    resetDbClientCache();
    if (origUrl !== undefined) process.env.TURSO_DATABASE_URL = origUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (origToken !== undefined) process.env.TURSO_AUTH_TOKEN = origToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (fs.existsSync(tempDb)) fs.unlinkSync(tempDb);
  }
});

test('cleanupUsersKeepSuperAdmin creates super_admin when database has zero users', async () => {
  const tempDb = path.join(os.tmpdir(), `dgoinks-cleanup-empty-${Date.now()}.db`);
  const origUrl = process.env.TURSO_DATABASE_URL;
  const origToken = process.env.TURSO_AUTH_TOKEN;

  try {
    process.env.TURSO_DATABASE_URL = `file:${tempDb}`;
    delete process.env.TURSO_AUTH_TOKEN;
    resetDbClientCache();

    const boot = await bootstrapTursoDatabase();
    assert.equal(boot.connected, true);
    assert.equal(boot.synced, true);

    const client = getTursoClient()!;
    const newHash = await hashPassword('admin123');
    const result = await cleanupUsersKeepSuperAdmin(client, newHash, {
      email: 'dgoinks@gmail.com',
      fullName: 'Super Admin DGOINKS',
    });

    assert.equal(result.createdNewSuperAdmin, true);
    assert.equal(result.remainingUserCount, 1);
    assert.equal(result.keptEmail, 'dgoinks@gmail.com');
    assert.equal(result.keptMemberId, 'ID00001');

    const saRow = await client.execute(`SELECT password_hash, role_id FROM users WHERE id = ?`, [result.keptUserId]);
    assert.equal(String(saRow.rows[0].role_id), 'role_super_admin');
    assert.equal(await verifyPassword('admin123', String(saRow.rows[0].password_hash)), true);
  } finally {
    resetDbClientCache();
    if (origUrl !== undefined) process.env.TURSO_DATABASE_URL = origUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (origToken !== undefined) process.env.TURSO_AUTH_TOKEN = origToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (fs.existsSync(tempDb)) fs.unlinkSync(tempDb);
  }
});
