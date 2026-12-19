import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLE_ARCHITECTURE } from '../shared/ecosystem';
import { EMAIL_TEMPLATE_SPECS, WHATSAPP_TEMPLATE_SPECS } from '../shared/communications';
import { BASELINE_ROLE_GRANTS, DEFAULT_SYSTEM_SETTINGS } from '../shared/enterpriseAdmin';
import {
  DEFAULT_HOMEPAGE_CMS_SECTIONS,
  DEFAULT_PUBLIC_PAGES,
  PUBLIC_PAGE_SLUGS,
} from '../shared/publicWebsite';
import { formatMemberId, generateMemberVerificationToken, parseMemberIdSequence } from '../server/auth';
import {
  getTursoClient,
  getTursoConfigStatus,
  STAGE1_EXPECTED_TABLES,
} from './client';

export interface BootstrapResult {
  configured: boolean;
  connected: boolean;
  synced: boolean;
  statementsExecuted: number;
  rolesSeeded: boolean;
  existingTables: string[];
  missingTablesAfterSync: string[];
  message: string;
}

export const BASELINE_PERMISSIONS: Array<{ code: string; description: string }> = [
  { code: 'portal.profile.read', description: 'View own member profile and digital member card' },
  { code: 'portal.profile.write', description: 'Update permitted own member profile fields' },
  { code: 'partner.application.submit', description: 'Submit and track partner applications' },
  { code: 'partner.directory.manage', description: 'Manage own approved partner directory visibility' },
  { code: 'partner.inventory.manage', description: 'Update own approved partner stock counts' },
  { code: 'orders.place', description: 'Submit product orders through platform checkout' },
  { code: 'orders.fulfill', description: 'Process assigned partner or hub fulfillment orders' },
  { code: 'admin.applications.review', description: 'Review, approve, or reject partner applications' },
  { code: 'admin.catalog.manage', description: 'Manage categories, products, FAQs, and warehouse stock' },
  { code: 'admin.users.manage', description: 'Manage user account status and standard roles' },
  { code: 'super_admin.rbac.manage', description: 'Assign Admin/Super Admin roles and suspend accounts' },
  { code: 'operations.dashboard.read', description: 'View operational analytics and stock dashboards' },
  { code: 'catalog.manage', description: 'Create, edit, activate, and archive products, variants, and images' },
  { code: 'pricing.manage', description: 'Configure multi-tier product pricing rules' },
  { code: 'suppliers.manage', description: 'Manage verified suppliers and vendor contacts' },
  { code: 'warehouses.manage', description: 'Manage multi-location warehouses and operator assignments' },
  { code: 'inventory.adjust', description: 'Record traceable inventory adjustments and ledger movements' },
  { code: 'transfers.manage', description: 'Request, approve, dispatch, and receive inter-warehouse stock transfers' },
  { code: 'purchase_orders.manage', description: 'Create, approve, order, and receive purchase orders' },
  { code: 'orders.manage', description: 'Manage customer orders and status transitions' },
  { code: 'payments.verify', description: 'Verify manual customer payment references' },
  { code: 'fulfillments.manage', description: 'Manage warehouse picking, packing, shipping, and delivery' },
  { code: 'returns.manage', description: 'Process customer return requests and quality inspections' },
  { code: 'commissions.manage', description: 'Create, review, approve, and reconcile direct partner commissions' },
  { code: 'wallet.manage', description: 'Inspect partner wallets, ledger history, and adjustment approvals' },
  { code: 'settlements.prepare', description: 'Prepare, approve, and reconcile manual partner settlement batches' },
  { code: 'bi.analytics.read', description: 'Access executive KPIs and Business Intelligence analytics' },
  { code: 'reconciliation.read', description: 'Inspect automated financial reconciliation checks and findings' },
  { code: 'reconciliation.manage', description: 'Run financial reconciliation scans and resolve findings with audit trail' },
  { code: 'reports.pdf.export', description: 'Export authorized executive and operational reports to PDF and CSV' },
  { code: 'communications.manage', description: 'Configure communication integrations, templates, and retry queues' },
  { code: 'activity_logs.read', description: 'Inspect system-wide activity monitoring logs' },
  { code: 'media.upload', description: 'Upload verified images, videos, and files to configured media storage' },
];

/**
 * Converts Drizzle-generated SQL statements into idempotent, non-destructive
 * `CREATE TABLE IF NOT EXISTS` and `CREATE UNIQUE INDEX IF NOT EXISTS` statements.
 */
export function makeSqlIdempotent(rawSql: string): string[] {
  const withoutComments = rawSql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  return withoutComments
    .split(/--> statement-breakpoint|;\s*(?:\r?\n|$)/)
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0)
    .map((stmt) => {
      let safe = stmt.replace(/^CREATE TABLE\s+(?!IF NOT EXISTS\s)/i, 'CREATE TABLE IF NOT EXISTS ');
      safe = safe.replace(
        /^CREATE UNIQUE INDEX\s+(?!IF NOT EXISTS\s)/i,
        'CREATE UNIQUE INDEX IF NOT EXISTS '
      );
      safe = safe.replace(/^CREATE INDEX\s+(?!IF NOT EXISTS\s)/i, 'CREATE INDEX IF NOT EXISTS ');
      return safe;
    });
}

function resolveDrizzleDirectory(): string | null {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'drizzle'),
    path.resolve(moduleDir, '../drizzle'),
    path.resolve(moduleDir, '../../drizzle'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function loadGeneratedEcosystemSqlStatements(): string[] {
  const drizzleDir = resolveDrizzleDirectory();
  if (!drizzleDir) {
    return [];
  }

  const sqlFiles = fs
    .readdirSync(drizzleDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const statements: string[] = [];
  for (const file of sqlFiles) {
    const content = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
    statements.push(...makeSqlIdempotent(content));
  }
  return statements;
}

/**
 * Automatically connects to Turso when credentials are configured, inspects existing tables,
 * creates missing DGOINKS tables non-destructively (preserving all existing data),
 * seeds roles & permissions idempotently, and safely backfills Member IDs for legacy rows
 * without ever modifying existing Member IDs or overwriting data.
 */
export async function bootstrapTursoDatabase(options?: {
  force?: boolean;
}): Promise<BootstrapResult> {
  const config = getTursoConfigStatus();
  if (!config.configured) {
    return {
      configured: false,
      connected: false,
      synced: false,
      statementsExecuted: 0,
      rolesSeeded: false,
      existingTables: [],
      missingTablesAfterSync: [],
      message: config.message,
    };
  }

  const client = getTursoClient();
  if (!client) {
    return {
      configured: false,
      connected: false,
      synced: false,
      statementsExecuted: 0,
      rolesSeeded: false,
      existingTables: [],
      missingTablesAfterSync: [],
      message: 'Failed to create @libsql/client instance.',
    };
  }

  try {
    await client.execute('SELECT 1');

    // Enforce SQLite foreign key constraints
    await client.execute('PRAGMA foreign_keys = ON');

    const ddlStatements = loadGeneratedEcosystemSqlStatements();
    const schemaSignature = crypto
      .createHash('sha256')
      .update(`${ddlStatements.length}:${ddlStatements.join('\n')}:prompt05_aff_bank_v1`)
      .digest('hex')
      .slice(0, 20);

    if (!options?.force) {
      const quickTablesRes = await client.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
      );
      const quickTables = quickTablesRes.rows.map((r) => String(r.name ?? '')).filter(Boolean);
      const quickSet = new Set(quickTables);
      const missingQuick = STAGE1_EXPECTED_TABLES.filter((t) => !quickSet.has(t));
      if (
        missingQuick.length === 0 &&
        quickSet.has('system_settings') &&
        quickSet.has('reseller_pricing_rules') &&
        quickSet.has('reseller_customers') &&
        quickSet.has('reseller_stock_orders') &&
        quickSet.has('reseller_stock_order_items') &&
        quickSet.has('notifications') &&
        quickSet.has('auth_connection_diagnostics') &&
        quickSet.has('reseller_packages') &&
        quickSet.has('reseller_package_items') &&
        quickSet.has('reseller_package_orders') &&
        quickSet.has('reseller_package_payments') &&
        quickSet.has('reseller_package_stock_reservations') &&
        quickSet.has('hub_profiles') &&
        quickSet.has('hub_stock_extensions') &&
        quickSet.has('hub_stock_opnames') &&
        quickSet.has('hub_stock_corrections') &&
        quickSet.has('hub_procurement_orders') &&
        quickSet.has('hub_procurement_items') &&
        quickSet.has('hub_goods_receipts') &&
        quickSet.has('hub_goods_receipt_items') &&
        quickSet.has('hub_pickup_records') &&
        quickSet.has('hub_pos_transactions') &&
        quickSet.has('hub_pos_items') &&
        quickSet.has('hub_operational_costs') &&
        quickSet.has('hub_training_events') &&
        quickSet.has('hub_training_registrations') &&
        quickSet.has('user_profiles') &&
        quickSet.has('organizations') &&
        quickSet.has('organization_members') &&
        quickSet.has('partner_tier_memberships') &&
        quickSet.has('partner_application_documents') &&
        quickSet.has('partner_agreements') &&
        quickSet.has('partner_payments') &&
        quickSet.has('affiliate_profiles') &&
        quickSet.has('affiliate_links') &&
        quickSet.has('affiliate_click_events') &&
        quickSet.has('affiliate_payout_requests') &&
        quickSet.has('supplier_product_proposals') &&
        quickSet.has('hub_payment_profile_history') &&
        quickSet.has('product_hpp_profiles') &&
        quickSet.has('product_price_schedules') &&
        quickSet.has('pricing_promotions') &&
        quickSet.has('pricing_promotion_usages') &&
        quickSet.has('pricing_bundles') &&
        quickSet.has('pricing_bundle_items') &&
        quickSet.has('pricing_change_proposals') &&
        quickSet.has('pricing_change_logs') &&
        quickSet.has('web_push_subscriptions') &&
        quickSet.has('account_verifications') &&
        quickSet.has('homepage_banners') &&
        quickSet.has('public_pages') &&
        quickSet.has('carts') &&
        quickSet.has('cart_items') &&
        quickSet.has('product_brands') &&
        quickSet.has('stock_opnames') &&
        quickSet.has('stock_opname_items') &&
        quickSet.has('pos_sessions') &&
        quickSet.has('pos_cash_movements') &&
        quickSet.has('pos_receipts') &&
        quickSet.has('receipt_print_logs') &&
        quickSet.has('payment_verification_logs') &&
        quickSet.has('pos_printer_settings')
      ) {
        const versionRes = await client.execute({
          sql: `SELECT setting_key, value_json FROM system_settings WHERE setting_key = 'db.bootstrap_version'`,
          args: [],
        });
        const settingsMap = new Map(
          versionRes.rows.map((r) => [String(r.setting_key ?? ''), String(r.value_json ?? '')])
        );
        if (settingsMap.get('db.bootstrap_version') === JSON.stringify(schemaSignature)) {
          const affColsRes = await client.execute('PRAGMA table_info(affiliate_profiles)');
          const affCols = new Set(affColsRes.rows.map((r) => String(r.name ?? '')));
          const hasAffBankCols =
            affCols.has('bank_verification_status') &&
            affCols.has('bank_verified_at') &&
            affCols.has('bank_verified_by_user_id') &&
            affCols.has('bank_verification_note');
          if (hasAffBankCols) {
            return {
              configured: true,
              connected: true,
              synced: true,
              statementsExecuted: 0,
              rolesSeeded: true,
              existingTables: quickTables,
              missingTablesAfterSync: [],
              message: `Connected to Turso (${quickTables.length} tables verified).`,
            };
          }
        }
      }
    }

    let executed = 0;

    // Order table creation so parent tables exist before dependent foreign keys,
    // ALTER TABLE statements run after parent CREATE TABLEs and before child CREATE TABLEs that reference altered tables,
    // and INDEXES run last.
    const orderedStatements = [...ddlStatements].sort((a, b) => {
      const rank = (s: string): number => {
        if (/^CREATE TABLE IF NOT EXISTS `roles`/i.test(s)) return 1;
        if (/^CREATE TABLE IF NOT EXISTS `users`/i.test(s)) return 2;
        if (/^CREATE TABLE IF NOT EXISTS `product_categories`/i.test(s)) return 3;
        if (/^CREATE TABLE IF NOT EXISTS `product_brands`/i.test(s)) return 3;
        if (/^CREATE TABLE IF NOT EXISTS `products`/i.test(s)) return 4;
        if (/^CREATE TABLE IF NOT EXISTS `product_variants`/i.test(s)) return 5;
        if (/^CREATE TABLE IF NOT EXISTS `suppliers`/i.test(s)) return 5;
        if (/^CREATE TABLE IF NOT EXISTS `partner_profiles`/i.test(s)) return 5;
        if (/^CREATE TABLE IF NOT EXISTS `commission_policies`/i.test(s)) return 5;
        if (/^CREATE TABLE IF NOT EXISTS `warehouses`/i.test(s)) return 6;
        if (/^CREATE TABLE IF NOT EXISTS `partner_applications`/i.test(s)) return 6;
        if (/^CREATE TABLE IF NOT EXISTS `partner_wallets`/i.test(s)) return 6;
        if (/^CREATE TABLE IF NOT EXISTS `referral_relationships`/i.test(s)) return 6;
        if (/^CREATE TABLE IF NOT EXISTS `addresses`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `purchase_orders`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `stock_transfers`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `orders`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `commission_records`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `settlement_batches`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `financial_reconciliation`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `order_items`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `purchase_order_items`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `goods_receipts`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `returns`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `reconciliation_findings`/i.test(s)) return 10;
        if (/^CREATE TABLE IF NOT EXISTS `reconciliation_finding_history`/i.test(s)) return 11;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_pricing_rules`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_customers`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_stock_orders`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_stock_order_items`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_packages`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_package_items`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_package_orders`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_package_payments`/i.test(s)) return 10;
        if (/^CREATE TABLE IF NOT EXISTS `reseller_package_stock_reservations`/i.test(s)) return 10;
        if (/^CREATE TABLE IF NOT EXISTS `hub_profiles`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `hub_stock_extensions`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `hub_stock_opnames`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `hub_stock_corrections`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `hub_procurement_orders`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `hub_procurement_items`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `hub_goods_receipts`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `hub_goods_receipt_items`/i.test(s)) return 10;
        if (/^CREATE TABLE IF NOT EXISTS `hub_pickup_records`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `hub_pos_transactions`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `hub_pos_items`/i.test(s)) return 10;
        if (/^CREATE TABLE IF NOT EXISTS `hub_operational_costs`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `hub_training_events`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `hub_training_registrations`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `user_profiles`/i.test(s)) return 6;
        if (/^CREATE TABLE IF NOT EXISTS `account_verifications`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `organizations`/i.test(s)) return 6;
        if (/^CREATE TABLE IF NOT EXISTS `organization_members`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `partner_tier_memberships`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `partner_application_documents`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `partner_agreements`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `partner_payments`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `supplier_product_proposals`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `affiliate_profiles`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `affiliate_links`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `affiliate_payout_requests`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `affiliate_click_events`/i.test(s)) return 10;
        if (/^CREATE TABLE IF NOT EXISTS `homepage_banners`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `public_pages`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `carts`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `cart_items`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `stock_opnames`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `stock_opname_items`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `pos_sessions`/i.test(s)) return 8;
        if (/^CREATE TABLE IF NOT EXISTS `pos_printer_settings`/i.test(s)) return 7;
        if (/^CREATE TABLE IF NOT EXISTS `pos_cash_movements`/i.test(s)) return 9;
        if (/^CREATE TABLE IF NOT EXISTS `pos_receipts`/i.test(s)) return 10;
        if (/^CREATE TABLE IF NOT EXISTS `receipt_print_logs`/i.test(s)) return 11;
        if (/^CREATE TABLE IF NOT EXISTS `payment_verification_logs`/i.test(s)) return 10;
        if (/^CREATE TABLE IF NOT EXISTS\s+/i.test(s)) return 11;
        if (/^ALTER TABLE\s+/i.test(s)) return 12;
        return 13; // indexes after tables & alter statements
      };
      return rank(a) - rank(b);
    });

    const existingColumnsCache = new Map<string, Set<string>>();

    for (const stmt of orderedStatements) {
      const alterMatch = stmt.match(
        /^ALTER TABLE\s+`?([a-zA-Z0-9_]+)`?\s+ADD(?:\s+COLUMN)?\s+`?([a-zA-Z0-9_]+)`?/i
      );
      if (alterMatch) {
        const [, tableName, columnName] = alterMatch;
        let cols = existingColumnsCache.get(tableName);
        if (!cols) {
          const info = await client.execute(`PRAGMA table_info("${tableName.replace(/"/g, '""')}")`);
          cols = new Set(info.rows.map((r) => String(r.name ?? '').toLowerCase()));
          existingColumnsCache.set(tableName, cols);
        }
        if (cols.has(columnName.toLowerCase())) {
          continue;
        }
        await client.execute(stmt);
        cols.add(columnName.toLowerCase());
        executed += 1;
        continue;
      }

      await client.execute(stmt);
      executed += 1;
    }

    // Seed official DGOINKS roles idempotently without overwriting existing rows
    for (const role of ROLE_ARCHITECTURE) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO roles (id, code, display_name, description, requires_admin_approval, is_public_registrable)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          `role_${role.code}`,
          role.code,
          role.label,
          role.summary,
          role.requiresAdminApproval ? 1 : 0,
          role.publiclyRegistrable ? 1 : 0,
        ],
      });
    }

    // Non-destructively ensure retired roles cannot be publicly registered while preserving historical rows
    await client.execute(
      `UPDATE roles
       SET is_public_registrable = 0
       WHERE code IN ('distributor', 'strategic_partner') AND is_public_registrable != 0`
    );

    // Seed baseline permissions idempotently
    for (const perm of BASELINE_PERMISSIONS) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO permissions (id, code, description) VALUES (?, ?, ?)`,
        args: [`perm_${perm.code.replace(/\./g, '_')}`, perm.code, perm.description],
      });
    }

    // Backfill user_roles for any existing user rows missing a user_roles record
    await client.execute(
      `INSERT OR IGNORE INTO user_roles (id, user_id, role_id)
       SELECT lower(hex(randomblob(16))), id, role_id FROM users`
    );

    // Safely backfill sequential member_id values ONLY for existing users where member_id IS NULL,
    // and initialize/advance member_sequences ('member_id') without ever decreasing or altering existing IDs.
    await client.execute({
      sql: `INSERT OR IGNORE INTO member_sequences (name, last_value) VALUES (?, ?)`,
      args: ['member_id', 0],
    });

    const seqRow = await client.execute({
      sql: `SELECT last_value FROM member_sequences WHERE name = ? LIMIT 1`,
      args: ['member_id'],
    });
    let highestSeq = Number(seqRow.rows[0]?.last_value ?? 0);

    const existingUsersRes = await client.execute(
      `SELECT id, member_id FROM users ORDER BY created_at ASC, id ASC`
    );

    for (const row of existingUsersRes.rows) {
      const existingSeq = parseMemberIdSequence(
        row.member_id != null ? String(row.member_id) : null
      );
      if (existingSeq > highestSeq) {
        highestSeq = existingSeq;
      }
    }

    for (const row of existingUsersRes.rows) {
      const uid = String(row.id);
      if (!row.member_id) {
        highestSeq += 1;
        const assignedMemberId = formatMemberId(highestSeq);
        await client.execute({
          sql: `UPDATE users SET member_id = ? WHERE id = ? AND member_id IS NULL`,
          args: [assignedMemberId, uid],
        });
      }
    }

    await client.execute({
      sql: `UPDATE member_sequences
            SET last_value = MAX(last_value, ?), updated_at = datetime('now')
            WHERE name = ?`,
      args: [highestSeq, 'member_id'],
    });

    // Ensure every user has a member_verification_tokens entry without replacing existing tokens
    const usersWithoutToken = await client.execute(
      `SELECT u.id
       FROM users u
       LEFT JOIN member_verification_tokens mvt ON mvt.user_id = u.id
       WHERE mvt.id IS NULL`
    );
    for (const row of usersWithoutToken.rows) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO member_verification_tokens (id, user_id, verification_token, is_active)
              VALUES (?, ?, ?, 1)`,
        args: [crypto.randomUUID(), String(row.id), generateMemberVerificationToken()],
      });
    }

    // Ensure Main Central Warehouse exists idempotently without overwriting edits
    await client.execute({
      sql: `INSERT OR IGNORE INTO warehouses (id, code, name, warehouse_type, partner_profile_id, address, city_province, status)
            VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
      args: [
        'wh-main-central',
        'WH-MAIN',
        'Central Warehouse (PT AINK JAYA SEJAHTERA)',
        'main',
        'PT AINK JAYA SEJAHTERA Central Distribution Center',
        'Headquarters',
        'active',
      ],
    });

    // Non-destructively link existing inventory_stocks central rows into inventory_balances if missing
    await client.execute(
      `INSERT OR IGNORE INTO inventory_balances (id, product_id, variant_id, variant_key, warehouse_id, quantity_available, quantity_reserved)
       SELECT lower(hex(randomblob(16))), product_id, NULL, '__BASE__', 'wh-main-central', quantity_available, quantity_reserved
       FROM inventory_stocks
       WHERE partner_profile_id IS NULL`
    );

    // Seed default HQ organization scope
    await client.execute({
      sql: `INSERT OR IGNORE INTO organization_scopes (id, code, name, scope_type, parent_scope_id, description, status)
            VALUES (?, ?, ?, 'hq', NULL, ?, 'active')`,
      args: [
        'scope_hq',
        'PT-AINK-HQ',
        'PT AINK JAYA SEJAHTERA HQ',
        'Central enterprise governance scope for DGOINKS.',
      ],
    });

    // Seed default system settings non-destructively
    for (const s of DEFAULT_SYSTEM_SETTINGS) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, ?, ?, ?, ?)`,
        args: [
          `set_${s.key.replace(/[^a-zA-Z0-9_]/g, '_')}`,
          s.group,
          s.key,
          JSON.stringify(s.value),
          s.isSensitive ? 1 : 0,
        ],
      });
    }

    // Seed baseline role_permissions once so Super Admin edits are preserved across restarts
    const rbacInitRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.baseline_seeded'],
    });
    if (rbacInitRow.rows.length === 0) {
      for (const spec of BASELINE_ROLE_GRANTS) {
        for (const grant of spec.grants) {
          await client.execute({
            sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                  VALUES (?, ?, ?, ?, ?, ?)`,
            args: [
              crypto.randomUUID(),
              `role_${spec.roleCode}`,
              grant.moduleKey,
              grant.actionKey,
              grant.dataScope ?? 'all',
              grant.dataScope === 'org' ? 'scope_hq' : null,
            ],
          });
        }
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.baseline_seeded', 'true', 1)`,
        args: ['set_rbac_baseline_seeded'],
      });
    }

    // One-time Prompt 6 RBAC upgrade seed for existing DBs where rbac.baseline_seeded already ran
    const p6RbacRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.prompt6_seeded'],
    });
    if (p6RbacRow.rows.length === 0) {
      const prompt6Grants: Array<[string, string, string]> = [
        ['role_admin', 'commissions', 'create'],
        ['role_admin', 'commissions', 'update'],
        ['role_admin', 'commissions', 'approve'],
        ['role_admin', 'commissions', 'reject'],
        ['role_admin', 'commissions', 'export'],
        ['role_admin', 'finance', 'create'],
        ['role_admin', 'finance', 'update'],
        ['role_admin', 'finance', 'approve'],
        ['role_admin', 'finance', 'reject'],
        ['role_admin', 'finance', 'export'],
        ['role_finance_officer', 'commissions', 'create'],
        ['role_finance_officer', 'commissions', 'update'],
        ['role_finance_officer', 'commissions', 'approve'],
        ['role_finance_officer', 'commissions', 'reject'],
        ['role_finance_officer', 'commissions', 'export'],
        ['role_finance_officer', 'finance', 'create'],
        ['role_finance_officer', 'finance', 'update'],
        ['role_finance_officer', 'finance', 'approve'],
        ['role_finance_officer', 'finance', 'reject'],
        ['role_finance_officer', 'finance', 'export'],
        ['role_finance_officer', 'audit_logs', 'view'],
      ];
      for (const [roleId, mod, act] of prompt6Grants) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                VALUES (?, ?, ?, ?, 'all', NULL)`,
          args: [crypto.randomUUID(), roleId, mod, act],
        });
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.prompt6_seeded', 'true', 1)`,
        args: ['set_rbac_prompt6_seeded'],
      });
    }

    // One-time Prompt 7 RBAC upgrade seed for existing DBs (BI Analytics, Financial Reconciliation Center, CEO & Director roles)
    const p7RbacRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.prompt7_seeded'],
    });
    if (p7RbacRow.rows.length === 0) {
      const prompt7Grants: Array<[string, string, string]> = [
        ['role_admin', 'bi_analytics', 'view'],
        ['role_admin', 'bi_analytics', 'export'],
        ['role_admin', 'reconciliation', 'view'],
        ['role_admin', 'reconciliation', 'create'],
        ['role_admin', 'reconciliation', 'update'],
        ['role_admin', 'reconciliation', 'approve'],
        ['role_admin', 'reconciliation', 'export'],
        ['role_finance_officer', 'bi_analytics', 'view'],
        ['role_finance_officer', 'bi_analytics', 'export'],
        ['role_finance_officer', 'reconciliation', 'view'],
        ['role_finance_officer', 'reconciliation', 'create'],
        ['role_finance_officer', 'reconciliation', 'update'],
        ['role_finance_officer', 'reconciliation', 'approve'],
        ['role_finance_officer', 'reconciliation', 'export'],
        ['role_reporting_officer', 'bi_analytics', 'view'],
        ['role_reporting_officer', 'bi_analytics', 'export'],
        ['role_reporting_officer', 'reconciliation', 'view'],
        ['role_inventory_manager', 'bi_analytics', 'view'],
        ['role_warehouse_manager', 'bi_analytics', 'view'],
        ['role_order_manager', 'bi_analytics', 'view'],
        ['role_procurement_officer', 'bi_analytics', 'view'],
      ];
      for (const [roleId, mod, act] of prompt7Grants) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                VALUES (?, ?, ?, ?, 'all', NULL)`,
          args: [crypto.randomUUID(), roleId, mod, act],
        });
      }
      // Also seed CEO and Director grants if baseline already existed earlier
      for (const spec of BASELINE_ROLE_GRANTS) {
        if (spec.roleCode === 'ceo' || spec.roleCode === 'director') {
          for (const grant of spec.grants) {
            await client.execute({
              sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                    VALUES (?, ?, ?, ?, ?, NULL)`,
              args: [
                crypto.randomUUID(),
                `role_${spec.roleCode}`,
                grant.moduleKey,
                grant.actionKey,
                grant.dataScope ?? 'all',
              ],
            });
          }
        }
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.prompt7_seeded', 'true', 1)`,
        args: ['set_rbac_prompt7_seeded'],
      });
    }

    // Seed Commission Policy baseline STRICTLY in disabled/pending state with zero invented rates
    await client.execute({
      sql: `INSERT OR IGNORE INTO commission_policies (id, code, name, description, policy_status, mlm_prohibited, rules_json)
            VALUES (?, ?, ?, ?, 'disabled_pending_approval', 1, ?)`,
      args: [
        'comm_policy_direct_partner',
        'DIRECT_PARTNER_PREPARATION',
        'Direct Ecosystem Partner Policy (Preparation)',
        'Arsitektur kebijakan transaksi langsung terverifikasi. Nonaktif sampai persetujuan resmi manajemen. Tidak ada tier MLM atau komisi rekrutmen.',
        JSON.stringify({ activeRates: null, payoutEnabled: false, note: 'Pending approved policy rules' }),
      ],
    });

    // Seed Official Affiliate Reseller Commission Policy: 5% of Net Eligible Product Sales (Level-1 physical products only)
    await client.execute({
      sql: `INSERT OR IGNORE INTO commission_policies
            (id, code, name, description, policy_status, applicable_partner_tier, applicable_transaction_type, calculation_basis, commission_type, commission_rate_bps, min_order_amount, mlm_prohibited, rules_json, approved_by_user_id, approved_at)
            VALUES (?, ?, ?, ?, 'active', 'reseller', 'direct_referral_sale', 'net_eligible_product_sales', 'percentage', 500, 0, 1, ?, 'system_corporate_policy', datetime('now'))`,
      args: [
        'comm_policy_affiliate_official_5pct',
        'OFFICIAL_AFFILIATE_5PCT',
        'Kebijakan Komisi Resmi Affiliate Reseller (5% Penjualan Bersih Produk Eligible)',
        'Komisi resmi Affiliate Reseller = 5% dari Net Eligible Product Sales (produk fisik yang lolos pemeriksaan HPP & margin), tidak termasuk ongkos kirim, pajak, biaya layanan, biaya transaksi, produk tidak eligible, dan biaya pendaftaran.',
        JSON.stringify({
          defaultRateBps: 500,
          calculationBasis: 'net_eligible_product_sales',
          mlmProhibited: true,
          excludesShippingTaxFees: true,
          requiresVerifiedProductMargin: true,
        }),
      ],
    });

    await client.execute({
      sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
            VALUES (?, 'finance', 'affiliate.default_commission_rate_bps', ?, 0)`,
      args: ['set_affiliate_default_commission_rate_bps', JSON.stringify(500)],
    });
    await client.execute({
      sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
            VALUES (?, 'finance', 'affiliate.calculation_basis', ?, 0)`,
      args: ['set_affiliate_calculation_basis', JSON.stringify('net_eligible_product_sales')],
    });

    const financePrepModules: Array<[string, string, string, string, string]> = [
      ['financial_overview', 'Ringkasan Keuangan', 'operational', 'manual_review', 'Melacak pendapatan kotor vs terverifikasi dan kesehatan dompet ledger dari transaksi nyata.'],
      ['partner_wallet', 'Dompet Mitra', 'operational', 'ledger_verified', 'Aktif berbasis ledger immutabel. Saldo hanya berubah melalui entri kredit/debit terotorisasi.'],
      ['commission_ledger', 'Buku Besar Komisi', 'operational', 'approved_policy_only', 'Menghitung komisi hanya bila terdapat kebijakan aktif yang telah disetujui manajemen.'],
      ['settlements', 'Persiapan Settlement & Pencairan', 'manual_preparation_only', 'manual_preparation_only', 'Persiapan batch & persetujuan berjenjang aktif; transfer bank otomatis tetap dinonaktifkan.'],
    ];
    for (const [mKey, dName, status, mode, notes] of financePrepModules) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO finance_module_settings (id, module_key, display_name, status, settlement_mode, notes)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [`fin_${mKey}`, mKey, dName, status, mode, notes],
      });
    }

    // One-time Prompt 8 RBAC upgrade seed for existing DBs
    const p8RbacRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.prompt8_seeded'],
    });
    if (p8RbacRow.rows.length === 0) {
      const prompt8Grants: Array<[string, string, string]> = [
        ['role_admin', 'communications', 'view'],
        ['role_admin', 'communications', 'create'],
        ['role_admin', 'communications', 'update'],
        ['role_admin', 'communications', 'manage'],
        ['role_admin', 'activity_logs', 'view'],
        ['role_admin', 'activity_logs', 'export'],
        ['role_director', 'activity_logs', 'view'],
        ['role_director', 'communications', 'view'],
        ['role_ceo', 'activity_logs', 'view'],
        ['role_ceo', 'activity_logs', 'export'],
        ['role_ceo', 'communications', 'view'],
      ];
      for (const [roleId, mod, act] of prompt8Grants) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                VALUES (?, ?, ?, ?, 'all', NULL)`,
          args: [crypto.randomUUID(), roleId, mod, act],
        });
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.prompt8_seeded', 'true', 1)`,
        args: ['set_rbac_prompt8_seeded'],
      });
    }

    // One-time Prompt 9 RBAC upgrade seed for reseller_packages module on existing DBs
    const p9RbacRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.prompt9_packages_seeded'],
    });
    if (p9RbacRow.rows.length === 0) {
      const prompt9Grants: Array<[string, string, string]> = [
        ['role_admin', 'reseller_packages', 'view'],
        ['role_admin', 'reseller_packages', 'create'],
        ['role_admin', 'reseller_packages', 'update'],
        ['role_admin', 'reseller_packages', 'delete'],
        ['role_admin', 'reseller_packages', 'approve'],
        ['role_admin', 'reseller_packages', 'export'],
        ['role_admin', 'reseller_packages', 'manage'],
        ['role_finance_officer', 'reseller_packages', 'view'],
        ['role_finance_officer', 'reseller_packages', 'approve'],
        ['role_finance_officer', 'reseller_packages', 'export'],
        ['role_order_manager', 'reseller_packages', 'view'],
        ['role_order_manager', 'reseller_packages', 'update'],
        ['role_director', 'reseller_packages', 'view'],
        ['role_ceo', 'reseller_packages', 'view'],
        ['role_ceo', 'reseller_packages', 'approve'],
        ['role_ceo', 'reseller_packages', 'export'],
      ];
      for (const [roleId, mod, act] of prompt9Grants) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                VALUES (?, ?, ?, ?, 'all', NULL)`,
          args: [crypto.randomUUID(), roleId, mod, act],
        });
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.prompt9_packages_seeded', 'true', 1)`,
        args: ['set_rbac_prompt9_packages_seeded'],
      });
    }

    // One-time Prompt 10 RBAC upgrade seed for partnership_management module & unified application backfill
    const p10RbacRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.prompt10_partnership_seeded'],
    });
    if (p10RbacRow.rows.length === 0) {
      const prompt10Grants: Array<[string, string, string]> = [
        ['role_admin', 'partnership_management', 'view'],
        ['role_admin', 'partnership_management', 'create'],
        ['role_admin', 'partnership_management', 'update'],
        ['role_admin', 'partnership_management', 'approve'],
        ['role_admin', 'partnership_management', 'reject'],
        ['role_admin', 'partnership_management', 'export'],
        ['role_admin', 'partnership_management', 'manage'],
        ['role_finance_officer', 'partnership_management', 'view'],
        ['role_finance_officer', 'partnership_management', 'approve'],
        ['role_finance_officer', 'partnership_management', 'export'],
        ['role_director', 'partnership_management', 'view'],
        ['role_ceo', 'partnership_management', 'view'],
        ['role_ceo', 'partnership_management', 'approve'],
        ['role_ceo', 'partnership_management', 'export'],
      ];
      for (const [roleId, mod, act] of prompt10Grants) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                VALUES (?, ?, ?, ?, 'all', NULL)`,
          args: [crypto.randomUUID(), roleId, mod, act],
        });
      }

      // Idempotently backfill application_number & unified state columns ONLY where application_number IS NULL
      await client.execute(`
        UPDATE partner_applications
        SET
          application_number = COALESCE(application_number, 'APP-' || upper(substr(replace(id, '-', ''), 1, 8))),
          application_status = CASE review_status
            WHEN 'under_review' THEN 'UNDER_REVIEW'
            WHEN 'revision_required' THEN 'REVISION_REQUIRED'
            WHEN 'approved' THEN 'APPROVED'
            WHEN 'rejected' THEN 'REJECTED'
            WHEN 'active' THEN 'APPROVED'
            ELSE 'SUBMITTED'
          END,
          payment_status = CASE
            WHEN partnership_tier = 'reseller' AND review_status IN ('approved', 'active') THEN 'PAID'
            WHEN partnership_tier = 'reseller' THEN 'UNPAID'
            ELSE 'NOT_REQUIRED'
          END,
          activation_status = CASE
            WHEN review_status IN ('approved', 'active') THEN 'ACTIVE'
            ELSE 'INACTIVE'
          END,
          submitted_at = COALESCE(submitted_at, created_at),
          approved_at = CASE
            WHEN review_status IN ('approved', 'active') THEN COALESCE(approved_at, reviewed_at, created_at)
            ELSE approved_at
          END,
          activated_at = CASE
            WHEN review_status IN ('approved', 'active') THEN COALESCE(activated_at, reviewed_at, created_at)
            ELSE activated_at
          END
        WHERE application_number IS NULL
      `);

      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.prompt10_partnership_seeded', 'true', 1)`,
        args: ['set_rbac_prompt10_partnership_seeded'],
      });
    }

    // Seed 3 editable starter package templates STRICTLY as inactive unpriced drafts (never invent HPP/prices/items)
    const starterPkgTemplates: Array<[string, string, string, string, number]> = [
      [
        'pkg_tpl_starter',
        'RESELLER_STARTER',
        'Reseller Starter',
        'Template draf paket awal reseller. Lengkapi HPP, komposisi produk fisik, dan harga jual melalui modul Manajemen Paket Reseller sebelum diaktifkan.',
        1,
      ],
      [
        'pkg_tpl_growth',
        'RESELLER_GROWTH',
        'Reseller Growth',
        'Template draf paket pengembangan reseller. Lengkapi HPP, komposisi produk fisik, dan harga jual melalui modul Manajemen Paket Reseller sebelum diaktifkan.',
        2,
      ],
      [
        'pkg_tpl_pro',
        'RESELLER_PRO',
        'Reseller Premium',
        'Template draf paket reseller premium. Lengkapi HPP, komposisi produk fisik, dan harga jual melalui modul Manajemen Paket Reseller sebelum diaktifkan.',
        3,
      ],
    ];
    for (const [id, code, name, desc, sortOrder] of starterPkgTemplates) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO reseller_packages
              (id, code, name, description, is_active, is_published, is_mandatory, max_purchases_per_user, shipping_rule, is_renewable, source_warehouse_id, hpp_total_amount, package_price_amount, sort_order)
              VALUES (?, ?, ?, ?, 0, 0, 1, 1, 'flat_configured', 0, 'wh-main-central', NULL, NULL, ?)`,
        args: [id, code, name, desc, sortOrder],
      });
    }

    // Create Hub payment profile audit history table non-destructively
    await client.execute(`CREATE TABLE IF NOT EXISTS hub_payment_profile_history (
      id TEXT PRIMARY KEY NOT NULL,
      hub_partner_id TEXT NOT NULL REFERENCES partner_profiles(id) ON DELETE CASCADE,
      changed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actor_role TEXT,
      action_type TEXT NOT NULL,
      previous_snapshot_json TEXT,
      new_snapshot_json TEXT,
      previous_verification_status TEXT,
      next_verification_status TEXT,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await client.execute(
      `CREATE INDEX IF NOT EXISTS hub_pay_hist_partner_idx ON hub_payment_profile_history(hub_partner_id, created_at)`
    );

    // Create PWA Web Push Subscriptions table non-destructively
    await client.execute(`CREATE TABLE IF NOT EXISTS web_push_subscriptions (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh_key TEXT NOT NULL,
      auth_key TEXT NOT NULL,
      user_agent TEXT,
      device_label TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      revoked_at TEXT,
      last_dispatched_at TEXT,
      last_failure_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await client.execute(
      `CREATE INDEX IF NOT EXISTS web_push_subs_user_active_idx ON web_push_subscriptions(user_id, is_active)`
    );

    // Idempotent additive columns for DGOINKS HUB PARTNER Rp500.000 & Hub-Centric Hybrid Payment System
    const additiveTableColumns: Array<{
      table: string;
      columns: Array<{ name: string; sqlType: string }>;
    }> = [
      {
        table: 'partner_applications',
        columns: [
          { name: 'payment_due_at', sqlType: 'TEXT' },
          { name: 'reminder_day7_sent_at', sqlType: 'TEXT' },
          { name: 'reminder_day14_sent_at', sqlType: 'TEXT' },
          { name: 'expired_at', sqlType: 'TEXT' },
          { name: 'hub_package_payment_verified_at', sqlType: 'TEXT' },
        ],
      },
      {
        table: 'reseller_packages',
        columns: [
          { name: 'partner_tier', sqlType: "TEXT NOT NULL DEFAULT 'reseller'" },
          { name: 'effective_start_at', sqlType: 'TEXT' },
        ],
      },
      {
        table: 'reseller_package_orders',
        columns: [
          { name: 'partner_tier_snapshot', sqlType: "TEXT DEFAULT 'reseller'" },
          { name: 'delivery_proof_url', sqlType: 'TEXT' },
          { name: 'delivery_proof_notes', sqlType: 'TEXT' },
          { name: 'prepared_at', sqlType: 'TEXT' },
          { name: 'delivered_at', sqlType: 'TEXT' },
          { name: 'delivered_by_user_id', sqlType: 'TEXT' },
        ],
      },
      {
        table: 'products',
        columns: [
          { name: 'barcode', sqlType: 'TEXT' },
          { name: 'sales_start_date', sqlType: 'TEXT' },
          { name: 'shelf_life_info', sqlType: 'TEXT' },
          { name: 'brand_id', sqlType: 'TEXT' },
          { name: 'brand_name', sqlType: 'TEXT' },
          { name: 'product_kind', sqlType: "TEXT NOT NULL DEFAULT 'physical'" },
          { name: 'affiliate_ineligible_reason', sqlType: 'TEXT' },
          { name: 'consignment_partner_name', sqlType: 'TEXT' },
          { name: 'consignment_commission_bps', sqlType: 'INTEGER' },
          { name: 'consignment_settlement_days', sqlType: 'INTEGER' },
          { name: 'consignment_terms_json', sqlType: 'TEXT' },
        ],
      },
      {
        table: 'inventory_balances',
        columns: [
          { name: 'quantity_damaged', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'quantity_expired', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
        ],
      },
      {
        table: 'product_hpp_profiles',
        columns: [
          { name: 'hpp_detail_status', sqlType: "TEXT NOT NULL DEFAULT 'SUDAH_DIHITUNG'" },
          { name: 'cost_allocation_method', sqlType: "TEXT NOT NULL DEFAULT 'equal_unit'" },
          { name: 'consignment_share_bps', sqlType: 'INTEGER' },
          { name: 'consignment_payout_amount', sqlType: 'INTEGER' },
        ],
      },
      {
        table: 'pricing_promotions',
        columns: [
          { name: 'company_share_pct', sqlType: 'INTEGER NOT NULL DEFAULT 100' },
          { name: 'hub_share_pct', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
        ],
      },
      {
        table: 'product_prices',
        columns: [{ name: 'region_code', sqlType: 'TEXT' }],
      },
      {
        table: 'orders',
        columns: [
          { name: 'stock_reservation_expires_at', sqlType: 'TEXT' },
          { name: 'refund_amount', sqlType: 'INTEGER' },
          { name: 'refund_method', sqlType: 'TEXT' },
          { name: 'refund_reference', sqlType: 'TEXT' },
          { name: 'refund_proof_url', sqlType: 'TEXT' },
          { name: 'refund_reason', sqlType: 'TEXT' },
          { name: 'refund_initiated_by_user_id', sqlType: 'TEXT' },
          { name: 'refund_completed_by_user_id', sqlType: 'TEXT' },
          { name: 'promo_code', sqlType: 'TEXT' },
          { name: 'promo_id', sqlType: 'TEXT' },
          { name: 'promo_burden_bearer', sqlType: 'TEXT' },
          { name: 'company_discount_amount', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'hub_discount_amount', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'bundle_id', sqlType: 'TEXT' },
        ],
      },
      {
        table: 'order_items',
        columns: [
          { name: 'hub_purchase_cost_snapshot', sqlType: 'INTEGER' },
          { name: 'hub_gross_margin_snapshot', sqlType: 'INTEGER' },
          { name: 'retail_price_snapshot', sqlType: 'INTEGER' },
          { name: 'hpp_snapshot', sqlType: 'INTEGER' },
          { name: 'promo_discount_share', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
        ],
      },
      {
        table: 'payments',
        columns: [
          { name: 'recipient_type', sqlType: "TEXT NOT NULL DEFAULT 'dgoinks_hub'" },
          { name: 'recipient_partner_id', sqlType: 'TEXT' },
          { name: 'recipient_label_snapshot', sqlType: 'TEXT' },
          { name: 'recipient_bank_name', sqlType: 'TEXT' },
          { name: 'recipient_account_number', sqlType: 'TEXT' },
          { name: 'recipient_account_holder', sqlType: 'TEXT' },
          { name: 'recipient_qris_merchant_id', sqlType: 'TEXT' },
          { name: 'recipient_qris_image_url', sqlType: 'TEXT' },
          { name: 'proof_image_url', sqlType: 'TEXT' },
          { name: 'proof_notes', sqlType: 'TEXT' },
          { name: 'verified_by_user_id', sqlType: 'TEXT' },
          { name: 'verified_at', sqlType: 'TEXT' },
          { name: 'rejected_by_user_id', sqlType: 'TEXT' },
          { name: 'rejected_reason', sqlType: 'TEXT' },
          { name: 'external_transaction_id', sqlType: 'TEXT' },
          { name: 'idempotency_key', sqlType: 'TEXT' },
          { name: 'provider_key', sqlType: 'TEXT' },
          { name: 'provider_payload_json', sqlType: 'TEXT' },
          { name: 'expires_at', sqlType: 'TEXT' },
        ],
      },
      {
        table: 'hub_profiles',
        columns: [
          { name: 'payment_bank_name', sqlType: 'TEXT' },
          { name: 'payment_account_number', sqlType: 'TEXT' },
          { name: 'payment_account_holder', sqlType: 'TEXT' },
          { name: 'payment_qris_merchant_id', sqlType: 'TEXT' },
          { name: 'payment_qris_payload', sqlType: 'TEXT' },
          { name: 'payment_qris_image_url', sqlType: 'TEXT' },
          { name: 'payment_methods_json', sqlType: 'TEXT' },
          { name: 'payment_verification_status', sqlType: "TEXT NOT NULL DEFAULT 'UNCONFIGURED'" },
          { name: 'payment_verified_at', sqlType: 'TEXT' },
          { name: 'payment_verified_by_user_id', sqlType: 'TEXT' },
          { name: 'payment_rejected_reason', sqlType: 'TEXT' },
          { name: 'payment_is_personal_account', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'payment_personal_account_approved_by_user_id', sqlType: 'TEXT' },
          { name: 'payment_personal_account_policy_note', sqlType: 'TEXT' },
          { name: 'payment_profile_updated_at', sqlType: 'TEXT' },
        ],
      },
      {
        table: 'hub_pos_transactions',
        columns: [
          { name: 'affiliate_code', sqlType: 'TEXT' },
          { name: 'affiliate_user_id', sqlType: 'TEXT' },
          { name: 'affiliate_click_id', sqlType: 'TEXT' },
          { name: 'promo_id', sqlType: 'TEXT' },
          { name: 'promo_burden_bearer', sqlType: 'TEXT' },
          { name: 'company_discount_amount', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'hub_discount_amount', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'bundle_id', sqlType: 'TEXT' },
          { name: 'pos_session_id', sqlType: 'TEXT' },
          { name: 'idempotency_key', sqlType: 'TEXT' },
          { name: 'cashier_name_snapshot', sqlType: 'TEXT' },
          { name: 'fee_amount', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'fee_label', sqlType: 'TEXT' },
          { name: 'refunded_amount', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'cancelled_at', sqlType: 'TEXT' },
          { name: 'cancelled_by_user_id', sqlType: 'TEXT' },
          { name: 'cancel_reason', sqlType: 'TEXT' },
          { name: 'stock_restored_at', sqlType: 'TEXT' },
          { name: 'stock_deducted_at', sqlType: 'TEXT' },
          { name: 'payment_reference', sqlType: 'TEXT' },
          { name: 'payment_verified_by_user_id', sqlType: 'TEXT' },
          { name: 'payment_verified_at', sqlType: 'TEXT' },
        ],
      },
      {
        table: 'hub_pos_items',
        columns: [
          { name: 'hub_purchase_cost_snapshot', sqlType: 'INTEGER' },
          { name: 'hub_gross_margin_snapshot', sqlType: 'INTEGER' },
          { name: 'promo_discount_share', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'refunded_quantity', sqlType: 'INTEGER NOT NULL DEFAULT 0' },
        ],
      },
      {
        table: 'affiliate_profiles',
        columns: [
          { name: 'bank_verification_status', sqlType: "TEXT NOT NULL DEFAULT 'UNSET'" },
          { name: 'bank_verified_at', sqlType: 'TEXT' },
          { name: 'bank_verified_by_user_id', sqlType: 'TEXT' },
          { name: 'bank_verification_note', sqlType: 'TEXT' },
        ],
      },
    ];

    for (const spec of additiveTableColumns) {
      const colRes = await client.execute(`PRAGMA table_info(${spec.table})`);
      const existingCols = new Set(colRes.rows.map((r) => String(r.name ?? '')));
      for (const col of spec.columns) {
        if (!existingCols.has(col.name)) {
          await client.execute(
            `ALTER TABLE ${spec.table} ADD COLUMN ${col.name} ${col.sqlType}`
          );
          executed += 1;
        }
      }
    }

    // Seed SINGLE DGOINKS HUB PARTNER Rp500.000 package non-destructively (no Starter/Standard/Premium variants, non-renewable)
    await client.execute({
      sql: `INSERT OR IGNORE INTO reseller_packages
            (id, code, name, description, partner_tier, is_active, is_published, is_mandatory, max_purchases_per_user, shipping_rule, is_renewable, source_warehouse_id, hpp_total_amount, package_price_amount, benefits_text, terms_text, sort_order)
            VALUES (?, ?, ?, ?, 'dgoinks_hub', 0, 0, 1, 1, 'company_included', 0, 'wh-main-central', 500000, 500000, ?, ?, 0)`,
      args: [
        'pkg_dgoinks_hub_partner',
        'DGOINKS_HUB_PARTNER',
        'DGOINKS HUB PARTNER',
        'Paket tunggal kemitraan DGOINKS HUB senilai Rp500.000 dengan nilai produk resmi Rp500.000 ditetapkan sepenuhnya oleh PT AINK JAYA SEJAHTERA. Tanpa biaya tambahan atau perpanjangan.',
        'Nilai produk fisik resmi DGOINKS senilai tepat Rp500.000. Bebas biaya pendaftaran tambahan, aktivasi, dan perpanjangan bulanan/tahunan.',
        'Komposisi produk dalam paket DGOINKS HUB PARTNER ditentukan sepenuhnya oleh Admin Perusahaan dengan total nilai harga jual resmi tepat Rp500.000. Pengadaan stok lanjutan dilakukan langsung kepada PT AINK JAYA SEJAHTERA.',
      ],
    });

    // Seed official Email & WhatsApp notification templates idempotently (preserves edits)
    for (const tpl of [...EMAIL_TEMPLATE_SPECS, ...WHATSAPP_TEMPLATE_SPECS]) {
      const initialApproval = tpl.channel === 'email' ? 'APPROVED' : 'PENDING_APPROVAL';
      await client.execute({
        sql: `INSERT OR IGNORE INTO notification_templates
              (id, template_key, channel, category, name, subject, body_text, body_html, provider_template_name, language_code, approval_status, variables_json, is_active)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'id', ?, ?, 1)`,
        args: [
          `tpl_${tpl.channel}_${tpl.templateKey}`,
          tpl.templateKey,
          tpl.channel,
          tpl.category,
          tpl.name,
          tpl.subject,
          tpl.bodyText,
          tpl.bodyHtml,
          tpl.providerTemplateName,
          initialApproval,
          JSON.stringify(tpl.variables),
        ],
      });
    }

    // Seed non-secret communication & Cloudinary media integration metadata rows
    const integrationDefaults: Array<[string, string, Record<string, unknown>]> = [
      [
        'email',
        'Official Email Transport (SMTP / Resend)',
        {
          senderName: 'DGOINKS — PT AINK JAYA SEJAHTERA',
          rateLimitPerMinute: 30,
          maxRetries: 3,
        },
      ],
      [
        'whatsapp',
        'Meta WhatsApp Business Cloud API',
        {
          apiEndpoint: 'https://graph.facebook.com/v21.0',
          rateLimitPerMinute: 20,
          maxRetries: 3,
        },
      ],
      [
        'cloudinary',
        'Cloudinary Media Storage (Images, Videos, Files)',
        {
          uploadFolder: process.env.CLOUDINARY_UPLOAD_FOLDER || 'dgoinks',
          maxImageMb: 5,
          maxDocumentMb: 10,
          maxVideoMb: 25,
        },
      ],
    ];
    for (const [key, pname, cfg] of integrationDefaults) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO communication_integrations
              (id, provider_key, provider_name, is_enabled, config_json, verification_status)
              VALUES (?, ?, ?, 0, ?, 'NOT_CONFIGURED')`,
        args: [`int_${key}`, key, pname, JSON.stringify(cfg)],
      });
    }

    await client.execute({
      sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
            VALUES (?, 'finance', 'affiliate.attribution_policy', ?, 0)`,
      args: [
        'set_affiliate_attribution_policy',
        JSON.stringify({
          model: 'last_click',
          cookieTtlDays: 30,
          repeatPurchaseRule: 'use_active_referral',
          expiredReferralHandling: 'ignore',
          autoApproveOnDelivery: true,
        }),
      ],
    });

    // Seed default centralized pricing policy (regional pricing strictly OFF by default)
    await client.execute({
      sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
            VALUES (?, 'pricing', 'pricing.central_policy', ?, 0)`,
      args: [
        'set_pricing_central_policy',
        JSON.stringify({
          defaultHubMarginTargetBps: 2000,
          defaultAffiliateCommissionBps: 500,
          roundingMode: 'nearest_100',
          minCentralContributionAmount: 0,
          minCentralGrossMarginBps: 500,
          allowNegativePromoOverride: false,
          regionalPricingEnabled: false,
          requireFinanceReviewBeforeSuperAdmin: true,
          promoAffiliateCalculationRule: 'after_promo_net',
        }),
      ],
    });

    // One-time RBAC seed for pricing_management module across existing DBs
    const pricingRbacRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.central_pricing_seeded'],
    });
    if (pricingRbacRow.rows.length === 0) {
      const pricingGrants: Array<[string, string, string]> = [
        ['role_admin', 'pricing_management', 'view'],
        ['role_admin', 'pricing_management', 'create'],
        ['role_admin', 'pricing_management', 'update'],
        ['role_inventory_manager', 'pricing_management', 'view'],
        ['role_inventory_manager', 'pricing_management', 'create'],
        ['role_inventory_manager', 'pricing_management', 'update'],
        ['role_finance_officer', 'pricing_management', 'view'],
        ['role_finance_officer', 'pricing_management', 'update'],
        ['role_finance_officer', 'pricing_management', 'approve'],
        ['role_finance_officer', 'pricing_management', 'reject'],
        ['role_finance_officer', 'pricing_management', 'export'],
        ['role_ceo', 'pricing_management', 'view'],
        ['role_ceo', 'pricing_management', 'approve'],
        ['role_ceo', 'pricing_management', 'export'],
        ['role_director', 'pricing_management', 'view'],
        ['role_reporting_officer', 'pricing_management', 'view'],
      ];
      for (const [roleId, mod, act] of pricingGrants) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                VALUES (?, ?, ?, ?, 'all', NULL)`,
          args: [crypto.randomUUID(), roleId, mod, act],
        });
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.central_pricing_seeded', 'true', 1)`,
        args: ['set_rbac_central_pricing_seeded'],
      });
    }

    // One-time RBAC seed for affiliate_center oversight console
    const affCenterRbacRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.affiliate_center_seeded'],
    });
    if (affCenterRbacRow.rows.length === 0) {
      const affCenterGrants: Array<[string, string, string]> = [
        ['role_admin', 'affiliate_center', 'view'],
        ['role_admin', 'affiliate_center', 'create'],
        ['role_admin', 'affiliate_center', 'update'],
        ['role_admin', 'affiliate_center', 'approve'],
        ['role_admin', 'affiliate_center', 'reject'],
        ['role_admin', 'affiliate_center', 'export'],
        ['role_admin', 'affiliate_center', 'manage'],
        ['role_finance_officer', 'affiliate_center', 'view'],
        ['role_finance_officer', 'affiliate_center', 'update'],
        ['role_finance_officer', 'affiliate_center', 'approve'],
        ['role_finance_officer', 'affiliate_center', 'reject'],
        ['role_finance_officer', 'affiliate_center', 'export'],
        ['role_ceo', 'affiliate_center', 'view'],
        ['role_ceo', 'affiliate_center', 'approve'],
        ['role_ceo', 'affiliate_center', 'export'],
        ['role_director', 'affiliate_center', 'view'],
        ['role_director', 'affiliate_center', 'export'],
      ];
      for (const [roleId, mod, act] of affCenterGrants) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                VALUES (?, ?, ?, ?, 'all', NULL)`,
          args: [crypto.randomUUID(), roleId, mod, act],
        });
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.affiliate_center_seeded', 'true', 1)`,
        args: ['set_rbac_affiliate_center_seeded'],
      });
    }

    // Additive non-destructive performance & traceability indexes for Affiliate Master Rebuild
    const affIndexes: string[] = [
      'CREATE INDEX IF NOT EXISTS orders_affiliate_user_idx ON orders(affiliate_user_id)',
      'CREATE INDEX IF NOT EXISTS orders_affiliate_code_idx ON orders(affiliate_code)',
      'CREATE INDEX IF NOT EXISTS affiliate_click_events_code_created_idx ON affiliate_click_events(link_code, created_at)',
      'CREATE INDEX IF NOT EXISTS commission_records_partner_status_idx ON commission_records(partner_user_id, status)',
      'CREATE INDEX IF NOT EXISTS affiliate_payout_requests_user_status_idx ON affiliate_payout_requests(user_id, status)',
    ];
    for (const idxSql of affIndexes) {
      await client.execute(idxSql);
    }

    // Prompt 03: Seed editable public pages, homepage CMS sections, default banner (once), SEO keys, and RBAC
    for (const slug of PUBLIC_PAGE_SLUGS) {
      const tpl = DEFAULT_PUBLIC_PAGES[slug];
      await client.execute({
        sql: `INSERT OR IGNORE INTO public_pages
              (id, slug, title, subtitle, meta_title, meta_description, summary, content_body, is_published)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        args: [
          `page_${slug}`,
          slug,
          tpl.titleId,
          tpl.subtitleId,
          tpl.metaTitle,
          tpl.metaDescription,
          tpl.summaryId,
          tpl.contentBodyId,
        ],
      });
    }

    for (const [sectionKey, section] of Object.entries(DEFAULT_HOMEPAGE_CMS_SECTIONS)) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO site_contents (id, section_key, title, subtitle, body_json, is_published)
              VALUES (?, ?, ?, ?, ?, 1)`,
        args: [
          `cms_${sectionKey}`,
          sectionKey,
          section.title,
          section.subtitle,
          JSON.stringify(section.body),
        ],
      });
    }

    const bannerSeedRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['website.default_banner_seeded'],
    });
    if (bannerSeedRow.rows.length === 0) {
      const existingBannerCountRes = await client.execute(
        `SELECT COUNT(*) as total FROM homepage_banners`
      );
      if (Number(existingBannerCountRes.rows[0]?.total ?? 0) === 0) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO homepage_banners
                (id, title, subtitle, eyebrow, cta_label, cta_href, placement, sort_order, is_active)
                VALUES (?, ?, ?, ?, ?, ?, 'hero', 0, 1)`,
          args: [
            'banner_default_natural_goodness',
            'Kebaikan Alami Terkurasi dari PT AINK JAYA SEJAHTERA',
            'Temukan produk alami berstandar halal & thoyyib dengan harga resmi satu pintu dan layanan DGOINKS HUB terdekat.',
            'DGOINKS — Natural Goodness',
            'Belanja Sekarang',
            '#products',
          ],
        });
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'website', 'website.default_banner_seeded', 'true', 0)`,
        args: ['set_website_default_banner_seeded'],
      });
    }

    const seoDefaultSettings: Array<[string, string]> = [
      ['seo.google_site_verification', ''],
      ['seo.ga4_measurement_id', ''],
      ['seo.default_meta_title', 'DGOINKS — Natural Goodness | Produk Alami PT AINK JAYA SEJAHTERA'],
      [
        'seo.default_meta_description',
        'Website resmi dan katalog produk alami DGOINKS milik PT AINK JAYA SEJAHTERA.',
      ],
    ];
    for (const [k, v] of seoDefaultSettings) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'website', ?, ?, 0)`,
        args: [`set_${k.replace(/[^a-zA-Z0-9_]/g, '_')}`, k, JSON.stringify(v)],
      });
    }

    const p3WebsiteRbacRow = await client.execute({
      sql: `SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1`,
      args: ['rbac.prompt3_website_seeded'],
    });
    if (p3WebsiteRbacRow.rows.length === 0) {
      const p3Grants: Array<[string, string, string]> = [
        ['role_admin', 'website_content', 'view'],
        ['role_admin', 'website_content', 'create'],
        ['role_admin', 'website_content', 'update'],
        ['role_admin', 'website_content', 'delete'],
        ['role_admin', 'website_content', 'manage'],
        ['role_director', 'website_content', 'view'],
        ['role_ceo', 'website_content', 'view'],
        ['role_ceo', 'website_content', 'update'],
      ];
      for (const [roleId, mod, act] of p3Grants) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO role_permissions (id, role_id, module_key, action_key, data_scope, org_scope_id)
                VALUES (?, ?, ?, ?, 'all', NULL)`,
          args: [crypto.randomUUID(), roleId, mod, act],
        });
      }
      await client.execute({
        sql: `INSERT OR IGNORE INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES (?, 'security', 'rbac.prompt3_website_seeded', 'true', 1)`,
        args: ['set_rbac_prompt3_website_seeded'],
      });
    }

    // Prompt 04: Seed default official brand DGOINKS idempotently without overwriting edits
    await client.execute({
      sql: `INSERT OR IGNORE INTO product_brands
            (id, code, slug, name, description, is_own_brand, status)
            VALUES (?, ?, ?, ?, ?, 1, 'active')`,
      args: [
        'brand_dgoinks',
        'DGOINKS',
        'dgoinks',
        'DGOINKS',
        'Merek resmi produk alami PT AINK JAYA SEJAHTERA — Natural Goodness.',
      ],
    });

    const tablesAfterRes = await client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
    );
    const existingTables = tablesAfterRes.rows.map((r) => String(r.name ?? '')).filter(Boolean);
    const existingSet = new Set(existingTables);
    const missingTablesAfterSync = STAGE1_EXPECTED_TABLES.filter((t) => !existingSet.has(t));

    if (missingTablesAfterSync.length === 0) {
      await client.execute({
        sql: `INSERT INTO system_settings (id, setting_group, setting_key, value_json, is_sensitive)
              VALUES ('set_db_bootstrap_version', 'system', 'db.bootstrap_version', ?, 0)
              ON CONFLICT(setting_key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`,
        args: [JSON.stringify(schemaSignature)],
      });
    }

    return {
      configured: true,
      connected: true,
      synced: missingTablesAfterSync.length === 0,
      statementsExecuted: executed,
      rolesSeeded: true,
      existingTables,
      missingTablesAfterSync,
      message:
        missingTablesAfterSync.length === 0
          ? `Connected to Turso and synchronized ${existingTables.length} tables non-destructively.`
          : `Connected to Turso; remaining missing tables: ${missingTablesAfterSync.join(', ')}`,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      synced: false,
      statementsExecuted: 0,
      rolesSeeded: false,
      existingTables: [],
      missingTablesAfterSync: [],
      message: err instanceof Error ? err.message : 'Turso auto-bootstrap failed.',
    };
  }
}
