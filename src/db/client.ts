import { createRequire } from 'node:module';
import { createClient as createWebClient, type Client } from '@libsql/client/web';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { drizzle } from 'drizzle-orm/libsql/web';
import {
  classifyTursoError,
  type TursoDiagnosticCategory,
} from '../shared/dbDiagnostics';
import * as schema from './schema';

const nodeRequire = createRequire(import.meta.url);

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
    const url = process.env.TURSO_DATABASE_URL!.trim();
    const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
    if (url.startsWith('file:') || url === ':memory:') {
      const localLibsql = nodeRequire('@libsql/client') as typeof import('@libsql/client');
      cachedClient = localLibsql.createClient({
        url,
        authToken,
      }) as unknown as Client;
    } else {
      cachedClient = createWebClient({
        url,
        authToken,
      });
    }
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
  latencyMs: number | null;
  category: TursoDiagnosticCategory;
  errorCode: string | null;
  urlScheme: string | null;
  message: string;
  guidanceId: string;
  guidanceEn: string;
}

/**
 * Lightweight 2-query Turso connectivity & schema readiness check for /api/health and client hydration.
 */
export async function getFastTursoHealthReport(): Promise<FastTursoHealthReport> {
  const startedAt = Date.now();
  const status = getTursoConfigStatus();
  if (!status.configured) {
    const classified = classifyTursoError(status.message, status);
    return {
      configured: false,
      connected: false,
      tableCount: 0,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      latencyMs: null,
      category: classified.category,
      errorCode: classified.errorCode,
      urlScheme: status.urlScheme,
      message: status.message,
      guidanceId: classified.guidanceId,
      guidanceEn: classified.guidanceEn,
    };
  }

  const client = getTursoClient();
  if (!client) {
    const classified = classifyTursoError('Unable to initialize @libsql/client.', status);
    return {
      configured: false,
      connected: false,
      tableCount: 0,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      latencyMs: null,
      category: classified.category,
      errorCode: classified.errorCode,
      urlScheme: status.urlScheme,
      message: 'Unable to initialize @libsql/client.',
      guidanceId: classified.guidanceId,
      guidanceEn: classified.guidanceEn,
    };
  }

  try {
    const withTimeout = <T>(promise: Promise<T>, label: string): Promise<T> =>
      Promise.race([
        promise,
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error(`${label} timed out after 4000ms`)), 4000)
        ),
      ]);
    await withTimeout(client.execute('SELECT 1'), 'Turso health ping');
    const tablesRes = await withTimeout(
      client.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
      ),
      'Turso table inspection'
    );
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const existingNames = new Set(
      tablesRes.rows.map((r) => String(r.name ?? '')).filter(Boolean)
    );
    const missingStage1Tables = STAGE1_EXPECTED_TABLES.filter((t) => !existingNames.has(t));
    if (missingStage1Tables.length > 0) {
      return {
        configured: true,
        connected: true,
        tableCount: existingNames.size,
        missingStage1Tables,
        latencyMs,
        category: 'schema_incomplete',
        errorCode: 'SQLITE_SCHEMA_MISSING',
        urlScheme: status.urlScheme,
        message: `Connected to Turso, but ${missingStage1Tables.length} core tables are missing.`,
        guidanceId:
          'Turso terhubung, tetapi sebagian tabel inti belum tersedia. Jalankan sinkronisasi database otomatis.',
        guidanceEn:
          'Turso is connected, but some core tables are missing. Run automatic database synchronization.',
      };
    }

    return {
      configured: true,
      connected: true,
      tableCount: existingNames.size,
      missingStage1Tables,
      latencyMs,
      category: 'ok',
      errorCode: null,
      urlScheme: status.urlScheme,
      message: 'Connected to Turso Cloud Database.',
      guidanceId: 'Server autentikasi dan database Turso terhubung normal.',
      guidanceEn: 'Authentication server and Turso database are connected normally.',
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const classified = classifyTursoError(err, status);
    return {
      configured: true,
      connected: false,
      tableCount: 0,
      missingStage1Tables: STAGE1_EXPECTED_TABLES,
      latencyMs,
      category: classified.category,
      errorCode: classified.errorCode,
      urlScheme: status.urlScheme,
      message: classified.safeMessage,
      guidanceId: classified.guidanceId,
      guidanceEn: classified.guidanceEn,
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
