import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

export interface TursoConfigStatus {
  configured: boolean;
  hasUrl: boolean;
  hasAuthToken: boolean;
  urlScheme: string | null;
  message: string;
}

export interface InspectedColumn {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  defaultValue: string | null;
  pk: number;
}

export interface InspectedForeignKey {
  id: number;
  table: string;
  from: string;
  to: string;
}

export interface InspectedTable {
  name: string;
  type: string;
  rowCount: number;
  columns: InspectedColumn[];
  foreignKeys: InspectedForeignKey[];
  sql: string | null;
}

export interface DatabaseInspectionReport {
  configured: boolean;
  connected: boolean;
  inspectedAt: string;
  tables: InspectedTable[];
  stage1SchemaTables: string[];
  missingStage1Tables: string[];
  error?: string;
}

export const STAGE1_EXPECTED_TABLES = [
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

let cachedClient: Client | null = null;
let cachedDb: LibSQLDatabase<typeof schema> | null = null;

export function getTursoConfigStatus(): TursoConfigStatus {
  const url = process.env.TURSO_DATABASE_URL?.trim() ?? '';
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() ?? '';
  const hasUrl = url.length > 0;
  const hasAuthToken = authToken.length > 0;

  let urlScheme: string | null = null;
  if (hasUrl) {
    const colonIdx = url.indexOf(':');
    urlScheme = colonIdx > 0 ? url.slice(0, colonIdx) : 'unknown';
  }

  const requiresToken = hasUrl && (url.startsWith('libsql://') || url.startsWith('https://'));
  const configured = hasUrl && (!requiresToken || hasAuthToken);

  if (!hasUrl) {
    return {
      configured: false,
      hasUrl: false,
      hasAuthToken,
      urlScheme: null,
      message:
        'TURSO_DATABASE_URL is not configured. Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in server environment secrets.',
    };
  }

  if (requiresToken && !hasAuthToken) {
    return {
      configured: false,
      hasUrl: true,
      hasAuthToken: false,
      urlScheme,
      message:
        'TURSO_AUTH_TOKEN is missing for remote libSQL connection. Configure TURSO_AUTH_TOKEN in server environment secrets.',
    };
  }

  return {
    configured: true,
    hasUrl: true,
    hasAuthToken,
    urlScheme,
    message: 'Turso credentials detected in server environment.',
  };
}

export function getTursoClient(): Client | null {
  const status = getTursoConfigStatus();
  if (!status.configured) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient({
      url: process.env.TURSO_DATABASE_URL!.trim(),
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    });
  }
  return cachedClient;
}

export function getDb(): LibSQLDatabase<typeof schema> | null {
  const client = getTursoClient();
  if (!client) return null;
  if (!cachedDb) {
    cachedDb = drizzle(client, { schema });
  }
  return cachedDb;
}

export function resetDbClientCache() {
  if (cachedClient && typeof cachedClient.close === 'function') {
    try {
      cachedClient.close();
    } catch {
      // Ignore close error
    }
  }
  cachedClient = null;
  cachedDb = null;
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export interface FastTursoHealthReport {
  configured: boolean;
  connected: boolean;
  tableCount: number;
  missingStage1Tables: string[];
  message: string;
}

/**
 * Lightweight 2-query Turso connectivity & schema readiness check for /api/health and client hydration.
 */
export async function getFastTursoHealthReport(): Promise<FastTursoHealthReport> {
  const status = getTursoConfigStatus();
  if (!status.configured) {
    return {
      configured: false,
      connected: false,
      tableCount: 0,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      message: status.message,
    };
  }

  const client = getTursoClient();
  if (!client) {
    return {
      configured: false,
      connected: false,
      tableCount: 0,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      message: 'Unable to initialize @libsql/client.',
    };
  }

  try {
    await client.execute('SELECT 1');
    const tablesRes = await client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
    );
    const existingNames = new Set(
      tablesRes.rows.map((r) => String(r.name ?? '')).filter(Boolean)
    );
    const missingStage1Tables = STAGE1_EXPECTED_TABLES.filter((t) => !existingNames.has(t));
    return {
      configured: true,
      connected: true,
      tableCount: existingNames.size,
      missingStage1Tables,
      message: 'Connected to Turso Cloud Database.',
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      tableCount: 0,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      message: err instanceof Error ? err.message : 'Failed to connect to Turso database.',
    };
  }
}

/**
 * Non-destructive inspection of the existing Turso database.
 * Inspects tables, columns, foreign keys, and row counts without altering any data.
 */
export async function inspectExistingDatabase(): Promise<DatabaseInspectionReport> {
  const inspectedAt = new Date().toISOString();
  const status = getTursoConfigStatus();

  if (!status.configured) {
    return {
      configured: false,
      connected: false,
      inspectedAt,
      tables: [],
      stage1SchemaTables: STAGE1_EXPECTED_TABLES,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      error: status.message,
    };
  }

  const client = getTursoClient();
  if (!client) {
    return {
      configured: false,
      connected: false,
      inspectedAt,
      tables: [],
      stage1SchemaTables: STAGE1_EXPECTED_TABLES,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      error: 'Unable to initialize @libsql/client.',
    };
  }

  try {
    await client.execute('SELECT 1');

    const objectsResult = await client.execute(
      "SELECT name, type, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
    );

    const tables: InspectedTable[] = [];

    for (const row of objectsResult.rows) {
      const tableName = String(row.name ?? '');
      if (!tableName) continue;

      const quoted = quoteIdentifier(tableName);
      const [colRes, fkRes, countRes] = await Promise.all([
        client.execute(`PRAGMA table_info(${quoted})`),
        client.execute(`PRAGMA foreign_key_list(${quoted})`),
        client.execute(`SELECT COUNT(*) as total FROM ${quoted}`),
      ]);

      const columns: InspectedColumn[] = colRes.rows.map((c) => ({
        cid: Number(c.cid ?? 0),
        name: String(c.name ?? ''),
        type: String(c.type ?? ''),
        notnull: Number(c.notnull ?? 0),
        defaultValue: c.dflt_value != null ? String(c.dflt_value) : null,
        pk: Number(c.pk ?? 0),
      }));

      const foreignKeys: InspectedForeignKey[] = fkRes.rows.map((fk) => ({
        id: Number(fk.id ?? 0),
        table: String(fk.table ?? ''),
        from: String(fk.from ?? ''),
        to: String(fk.to ?? ''),
      }));

      const rowCount = Number(countRes.rows[0]?.total ?? 0);

      tables.push({
        name: tableName,
        type: String(row.type ?? 'table'),
        rowCount,
        columns,
        foreignKeys,
        sql: row.sql != null ? String(row.sql) : null,
      });
    }

    const existingNames = new Set(tables.map((t) => t.name));
    const missingStage1Tables = STAGE1_EXPECTED_TABLES.filter((name) => !existingNames.has(name));

    return {
      configured: true,
      connected: true,
      inspectedAt,
      tables,
      stage1SchemaTables: STAGE1_EXPECTED_TABLES,
      missingStage1Tables,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      inspectedAt,
      tables: [],
      stage1SchemaTables: STAGE1_EXPECTED_TABLES,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      error: err instanceof Error ? err.message : 'Failed to inspect Turso database.',
    };
  }
}
