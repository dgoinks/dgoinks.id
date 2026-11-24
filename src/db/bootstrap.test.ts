import assert from 'node:assert/strict';
import test from 'node:test';
import { loadGeneratedEcosystemSqlStatements, makeSqlIdempotent } from './bootstrap';

test('makeSqlIdempotent converts CREATE TABLE and INDEX into IF NOT EXISTS without destructive SQL', () => {
  const sample = `
    CREATE TABLE \`products\` (\`id\` text PRIMARY KEY NOT NULL);
    --> statement-breakpoint
    CREATE UNIQUE INDEX \`products_slug_unique\` ON \`products\` (\`slug\`);
  `;

  const statements = makeSqlIdempotent(sample);
  assert.equal(statements.length, 2);
  assert.ok(statements[0].startsWith('CREATE TABLE IF NOT EXISTS `products`'));
  assert.ok(statements[1].startsWith('CREATE UNIQUE INDEX IF NOT EXISTS `products_slug_unique`'));
  for (const stmt of statements) {
    assert.equal(/DROP\s+TABLE|TRUNCATE|DELETE\s+FROM/i.test(stmt), false);
  }
});

test('generated Drizzle migration files load cleanly, contain zero destructive SQL, and cover all 23 DGOINKS tables', () => {
  const statements = loadGeneratedEcosystemSqlStatements();
  assert.ok(statements.length >= 23);
  const joined = statements.join('\n');
  assert.equal(/DROP\s+TABLE|TRUNCATE|DELETE\s+FROM/i.test(joined), false);

  const expectedTables = [
    'roles',
    'permissions',
    'users',
    'user_roles',
    'member_sequences',
    'member_verification_tokens',
    'password_reset_tokens',
    'user_sessions',
    'customer_profiles',
    'partner_profiles',
    'partner_applications',
    'partner_approval_history',
    'product_categories',
    'products',
    'inventory_stocks',
    'addresses',
    'orders',
    'order_items',
    'payments',
    'contact_inquiries',
    'site_contents',
    'faqs',
    'audit_logs',
  ];
  for (const table of expectedTables) {
    assert.ok(joined.includes(`\`${table}\``), `Missing table ${table} in generated SQL`);
  }
});
