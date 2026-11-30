import crypto from 'node:crypto';
import { desc } from 'drizzle-orm';
import {
  getDb,
  getFastTursoHealthReport,
  getTursoConfigStatus,
} from '../db/client';
import { authConnectionDiagnostics } from '../db/schema';
import {
  classifyTursoError,
  sanitizeDatabaseErrorMessage,
  type ClassifiedTursoError,
  type DatabaseConnectionSnapshot,
} from '../shared/dbDiagnostics';

export interface DiagnosticLogEntry {
  id: string;
  source: string;
  status: 'connected' | 'degraded' | 'error' | 'not_configured';
  errorCategory: string;
  errorCode: string | null;
  diagnosticMessage: string;
  latencyMs: number | null;
  urlScheme: string | null;
  tableCount: number;
  runtimeEnv: 'vercel' | 'node';
  createdAt: string;
}

const MAX_BUFFER_ENTRIES = 50;
const recentDiagnosticBuffer: DiagnosticLogEntry[] = [];

export function detectServerRuntime(): 'vercel' | 'node' {
  return process.env.VERCEL ? 'vercel' : 'node';
}

function pushToBuffer(entry: DiagnosticLogEntry) {
  recentDiagnosticBuffer.unshift(entry);
  if (recentDiagnosticBuffer.length > MAX_BUFFER_ENTRIES) {
    recentDiagnosticBuffer.length = MAX_BUFFER_ENTRIES;
  }
}

export function getRecentDiagnosticBufferCount(): number {
  return recentDiagnosticBuffer.filter((e) => e.status === 'error' || e.status === 'not_configured').length;
}

export function clearDiagnosticBufferForTests() {
  recentDiagnosticBuffer.length = 0;
}

function maskClientIp(rawIp: string | null | undefined): string | null {
  if (!rawIp) return null;
  const trimmed = rawIp.trim();
  if (!trimmed || trimmed === 'unknown') return null;
  return crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 16);
}

/**
 * Classifies, redacts, logs, buffers, and best-effort persists Turso client connection diagnostics.
 * Never throws or exposes credentials.
 */
export async function recordTursoConnectionDiagnostic(params: {
  source: string;
  error?: unknown;
  statusOverride?: 'connected' | 'degraded' | 'error' | 'not_configured';
  latencyMs?: number | null;
  tableCount?: number;
  missingTables?: string[];
  clientIp?: string | null;
}): Promise<ClassifiedTursoError> {
  const config = getTursoConfigStatus();
  const runtimeEnv = detectServerRuntime();
  const classified = params.error
    ? classifyTursoError(params.error, config)
    : !config.configured
      ? classifyTursoError(config.message, config)
      : {
          category: 'ok' as const,
          errorCode: '',
          safeMessage: 'Connected to Turso Cloud Database.',
          guidanceId: 'Server autentikasi dan database Turso terhubung normal.',
          guidanceEn: 'Authentication server and Turso database are connected normally.',
        };

  const entryStatus: DiagnosticLogEntry['status'] =
    params.statusOverride ??
    (!config.configured
      ? 'not_configured'
      : classified.category === 'ok'
        ? 'connected'
        : classified.category === 'schema_incomplete'
          ? 'degraded'
          : 'error');

  const safeMsg = sanitizeDatabaseErrorMessage(classified.safeMessage);
  const entry: DiagnosticLogEntry = {
    id: crypto.randomUUID(),
    source: params.source.slice(0, 64),
    status: entryStatus,
    errorCategory: classified.category,
    errorCode: classified.errorCode || null,
    diagnosticMessage: safeMsg,
    latencyMs: params.latencyMs ?? null,
    urlScheme: config.urlScheme,
    tableCount: params.tableCount ?? 0,
    runtimeEnv,
    createdAt: new Date().toISOString(),
  };

  pushToBuffer(entry);

  if (entryStatus === 'error' || entryStatus === 'not_configured' || entryStatus === 'degraded') {
    console.error(
      `[Turso Auth Diagnostic] source=${entry.source} status=${entry.status} category=${entry.errorCategory} code=${entry.errorCode ?? 'none'} runtime=${entry.runtimeEnv} msg="${entry.diagnosticMessage}"`
    );
  }

  // Best-effort persistence to Turso when connected (never throws)
  if (config.configured && entry.errorCategory !== 'network_unreachable' && entry.errorCategory !== 'auth_rejected') {
    try {
      const db = getDb();
      if (db) {
        await db.insert(authConnectionDiagnostics).values({
          id: entry.id,
          source: entry.source,
          status: entry.status,
          errorCategory: entry.errorCategory,
          errorCode: entry.errorCode,
          diagnosticMessage: entry.diagnosticMessage,
          latencyMs: entry.latencyMs,
          urlScheme: entry.urlScheme,
          tableCount: entry.tableCount,
          missingTablesJson:
            params.missingTables && params.missingTables.length > 0
              ? JSON.stringify(params.missingTables.slice(0, 30))
              : null,
          runtimeEnv: entry.runtimeEnv,
          clientIp: maskClientIp(params.clientIp),
        });
      }
    } catch {
      // Non-fatal: Turso may be unreachable or auth_connection_diagnostics not yet created
    }
  }

  return classified;
}

export async function runTursoDiagnosticProbe(options?: {
  source?: string;
  logOnSuccess?: boolean;
  clientIp?: string | null;
}): Promise<DatabaseConnectionSnapshot> {
  const report = await getFastTursoHealthReport();
  const runtime = detectServerRuntime();
  const checkedAt = new Date().toISOString();

  if (!report.configured) {
    await recordTursoConnectionDiagnostic({
      source: options?.source ?? 'diagnostic_probe',
      error: report.message,
      statusOverride: 'not_configured',
      latencyMs: report.latencyMs,
      tableCount: report.tableCount,
      missingTables: report.missingStage1Tables,
      clientIp: options?.clientIp,
    });

    return {
      status: 'not_configured',
      configured: false,
      connected: false,
      authServerReachable: true,
      category: report.category,
      errorCode: report.errorCode,
      latencyMs: null,
      tableCount: 0,
      missingTableCount: report.missingStage1Tables.length,
      urlScheme: report.urlScheme,
      runtime,
      checkedAt,
      message: report.message,
      userGuidanceId: report.guidanceId,
      userGuidanceEn: report.guidanceEn,
      recentErrorCount: getRecentDiagnosticBufferCount(),
    };
  }

  if (!report.connected) {
    await recordTursoConnectionDiagnostic({
      source: options?.source ?? 'diagnostic_probe',
      error: report.message,
      statusOverride: 'error',
      latencyMs: report.latencyMs,
      tableCount: 0,
      missingTables: report.missingStage1Tables,
      clientIp: options?.clientIp,
    });

    return {
      status: 'disconnected',
      configured: true,
      connected: false,
      authServerReachable: true,
      category: report.category,
      errorCode: report.errorCode,
      latencyMs: report.latencyMs,
      tableCount: 0,
      missingTableCount: report.missingStage1Tables.length,
      urlScheme: report.urlScheme,
      runtime,
      checkedAt,
      message: report.message,
      userGuidanceId: report.guidanceId,
      userGuidanceEn: report.guidanceEn,
      recentErrorCount: getRecentDiagnosticBufferCount(),
    };
  }

  const isDegraded = report.missingStage1Tables.length > 0;
  if (isDegraded || options?.logOnSuccess) {
    await recordTursoConnectionDiagnostic({
      source: options?.source ?? 'diagnostic_probe',
      error: isDegraded ? report.message : undefined,
      statusOverride: isDegraded ? 'degraded' : 'connected',
      latencyMs: report.latencyMs,
      tableCount: report.tableCount,
      missingTables: report.missingStage1Tables,
      clientIp: options?.clientIp,
    });
  }

  return {
    status: isDegraded ? 'degraded' : 'connected',
    configured: true,
    connected: true,
    authServerReachable: true,
    category: report.category,
    errorCode: report.errorCode,
    latencyMs: report.latencyMs,
    tableCount: report.tableCount,
    missingTableCount: report.missingStage1Tables.length,
    urlScheme: report.urlScheme,
    runtime,
    checkedAt,
    message: report.message,
    userGuidanceId: report.guidanceId,
    userGuidanceEn: report.guidanceEn,
    recentErrorCount: getRecentDiagnosticBufferCount(),
  };
}

export async function listRecentTursoDiagnostics(limit = 25): Promise<DiagnosticLogEntry[]> {
  const safeLimit = Math.min(Math.max(1, limit), 100);
  const db = getDb();
  if (!db) {
    return recentDiagnosticBuffer.slice(0, safeLimit);
  }

  try {
    const dbRows = await db
      .select({
        id: authConnectionDiagnostics.id,
        source: authConnectionDiagnostics.source,
        status: authConnectionDiagnostics.status,
        errorCategory: authConnectionDiagnostics.errorCategory,
        errorCode: authConnectionDiagnostics.errorCode,
        diagnosticMessage: authConnectionDiagnostics.diagnosticMessage,
        latencyMs: authConnectionDiagnostics.latencyMs,
        urlScheme: authConnectionDiagnostics.urlScheme,
        tableCount: authConnectionDiagnostics.tableCount,
        runtimeEnv: authConnectionDiagnostics.runtimeEnv,
        createdAt: authConnectionDiagnostics.createdAt,
      })
      .from(authConnectionDiagnostics)
      .orderBy(desc(authConnectionDiagnostics.createdAt))
      .limit(safeLimit);

    const byId = new Map<string, DiagnosticLogEntry>();
    for (const row of dbRows) {
      byId.set(row.id, {
        id: row.id,
        source: row.source,
        status: (row.status as DiagnosticLogEntry['status']) || 'error',
        errorCategory: row.errorCategory,
        errorCode: row.errorCode ?? null,
        diagnosticMessage: row.diagnosticMessage,
        latencyMs: row.latencyMs ?? null,
        urlScheme: row.urlScheme ?? null,
        tableCount: Number(row.tableCount ?? 0),
        runtimeEnv: row.runtimeEnv === 'vercel' ? 'vercel' : 'node',
        createdAt: row.createdAt,
      });
    }
    for (const mem of recentDiagnosticBuffer) {
      if (!byId.has(mem.id)) {
        byId.set(mem.id, mem);
      }
    }

    return Array.from(byId.values())
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, safeLimit);
  } catch {
    return recentDiagnosticBuffer.slice(0, safeLimit);
  }
}
