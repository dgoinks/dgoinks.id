export type TursoDiagnosticCategory =
  | 'ok'
  | 'env_missing'
  | 'token_missing'
  | 'auth_rejected'
  | 'network_unreachable'
  | 'timeout'
  | 'schema_incomplete'
  | 'server_error'
  | 'unknown_db_error';

export type DatabaseVisualStatus =
  | 'checking'
  | 'connected'
  | 'degraded'
  | 'disconnected'
  | 'not_configured';

export interface DatabaseConnectionSnapshot {
  status: DatabaseVisualStatus;
  configured: boolean;
  connected: boolean;
  authServerReachable: boolean;
  category: TursoDiagnosticCategory;
  errorCode: string | null;
  latencyMs: number | null;
  tableCount: number;
  missingTableCount: number;
  urlScheme: string | null;
  runtime: 'vercel' | 'node';
  checkedAt: string;
  message: string;
  userGuidanceId: string;
  userGuidanceEn: string;
  recentErrorCount: number;
}

export interface ClassifiedTursoError {
  category: TursoDiagnosticCategory;
  errorCode: string;
  safeMessage: string;
  guidanceId: string;
  guidanceEn: string;
}

export interface TursoConfigHint {
  configured: boolean;
  hasUrl: boolean;
  hasAuthToken: boolean;
  urlScheme?: string | null;
  message?: string;
}

export function sanitizeDatabaseErrorMessage(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/(libsql|https?|wss?|file):\/\/[^\s'"`]+/gi, '[endpoint-redacted]')
    .replace(/([?&](?:authToken|token|key|secret|password)=)[^&\s'"`]+/gi, '$1[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?/g, '[jwt-redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Database client error.';
  return cleaned.length > 280 ? `${cleaned.slice(0, 277)}...` : cleaned;
}

export function extractErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const record = err as Record<string, unknown>;
  if (typeof record.code === 'string' && record.code.trim()) {
    return record.code.trim().slice(0, 64);
  }
  const cause = record.cause;
  if (cause && typeof cause === 'object') {
    const causeCode = (cause as Record<string, unknown>).code;
    if (typeof causeCode === 'string' && causeCode.trim()) {
      return causeCode.trim().slice(0, 64);
    }
  }
  return null;
}

export function classifyTursoError(
  errOrMessage: unknown,
  configHint?: TursoConfigHint
): ClassifiedTursoError {
  if (configHint && !configHint.hasUrl) {
    return {
      category: 'env_missing',
      errorCode: 'TURSO_URL_MISSING',
      safeMessage:
        configHint.message ||
        'TURSO_DATABASE_URL is not configured in server environment variables.',
      guidanceId:
        'Variabel TURSO_DATABASE_URL belum diatur di server (tambahkan di Environment Variables Vercel / .env server lalu redeploy).',
      guidanceEn:
        'TURSO_DATABASE_URL is missing in server environment variables (configure it in Vercel / server secrets and redeploy).',
    };
  }

  if (
    configHint &&
    configHint.hasUrl &&
    !configHint.hasAuthToken &&
    (configHint.urlScheme === 'libsql' || configHint.urlScheme === 'https')
  ) {
    return {
      category: 'token_missing',
      errorCode: 'TURSO_TOKEN_MISSING',
      safeMessage:
        configHint.message ||
        'TURSO_AUTH_TOKEN is missing for remote Turso libSQL connection.',
      guidanceId:
        'TURSO_AUTH_TOKEN belum diatur di server untuk koneksi Turso Cloud. Pastikan token aktif untuk Production & Preview di Vercel.',
      guidanceEn:
        'TURSO_AUTH_TOKEN is missing on the server for remote Turso Cloud access. Verify Production & Preview env vars.',
    };
  }

  const rawMsg =
    errOrMessage instanceof Error
      ? errOrMessage.message
      : typeof errOrMessage === 'string'
        ? errOrMessage
        : String(errOrMessage ?? '');
  const safeMessage = sanitizeDatabaseErrorMessage(rawMsg);
  const rawCode = extractErrorCode(errOrMessage);
  const lower = `${rawCode ?? ''} ${rawMsg}`.toLowerCase();

  if (
    /401|403|unauthori|forbidden|invalid.*token|jwt|auth.*fail|hrana.*401|server_error.*401/i.test(
      lower
    )
  ) {
    return {
      category: 'auth_rejected',
      errorCode: rawCode || 'TURSO_AUTH_REJECTED',
      safeMessage,
      guidanceId:
        'Server berhasil menjangkau endpoint Turso, tetapi TURSO_AUTH_TOKEN ditolak atau kedaluwarsa. Perbarui token Turso di server.',
      guidanceEn:
        'Server reached Turso, but TURSO_AUTH_TOKEN was rejected or expired. Refresh the Turso auth token on the server.',
    };
  }

  if (/timeout|timed out|etimedout|aborterror|und_err_connect_timeout/i.test(lower)) {
    return {
      category: 'timeout',
      errorCode: rawCode || 'TURSO_TIMEOUT',
      safeMessage,
      guidanceId:
        'Koneksi dari server autentikasi ke Turso Cloud melewati batas waktu (timeout). Silakan coba ulang beberapa saat lagi.',
      guidanceEn:
        'Connection from the authentication server to Turso Cloud timed out. Please retry shortly.',
    };
  }

  if (
    /enotfound|econnrefused|econnreset|eai_again|ehostunreach|fetch failed|network|socket hang up|ssl|tls/i.test(
      lower
    )
  ) {
    return {
      category: 'network_unreachable',
      errorCode: rawCode || 'TURSO_NETWORK_UNREACHABLE',
      safeMessage,
      guidanceId:
        'Server autentikasi tidak dapat menjangkau host Turso Cloud (periksa TURSO_DATABASE_URL atau koneksi jaringan server).',
      guidanceEn:
        'The authentication server could not reach the Turso Cloud host (check TURSO_DATABASE_URL and server network connectivity).',
    };
  }

  if (/no such table|no such column|sqlite_error/i.test(lower)) {
    return {
      category: 'schema_incomplete',
      errorCode: rawCode || 'SQLITE_SCHEMA_MISSING',
      safeMessage,
      guidanceId:
        'Turso terhubung, tetapi tabel skema DGOINKS belum tersinkron penuh. Jalankan sinkronisasi otomatis (/api/db/sync).',
      guidanceEn:
        'Turso is connected, but required DGOINKS tables are missing. Run automatic schema sync (/api/db/sync).',
    };
  }

  return {
    category: 'unknown_db_error',
    errorCode: rawCode || 'TURSO_CLIENT_ERROR',
    safeMessage,
    guidanceId:
      'Terjadi kendala pada klien database Turso saat memproses autentikasi. Periksa log diagnostik Turso.',
    guidanceEn:
      'The Turso database client encountered an error while processing authentication. Check Turso diagnostics.',
  };
}

export interface AuthErrorDisplayModel {
  kind: 'authentication_error' | 'database_connection_error' | 'network_error';
  titleId: string;
  titleEn: string;
  detailId: string;
  detailEn: string;
  diagnosticCode?: string | null;
}

export function buildAuthErrorDisplayModel(params: {
  networkException?: boolean;
  navigatorOnline?: boolean;
  nonJsonResponse?: boolean;
  httpStatus?: number;
  serverMessage?: string | null;
  diagnosticCategory?: TursoDiagnosticCategory | null;
  errorCode?: string | null;
  guidanceId?: string | null;
  guidanceEn?: string | null;
  liveSnapshot?: DatabaseConnectionSnapshot | null;
}): AuthErrorDisplayModel {
  const {
    networkException = false,
    navigatorOnline = true,
    nonJsonResponse = false,
    httpStatus,
    serverMessage,
    diagnosticCategory,
    errorCode,
    guidanceId,
    guidanceEn,
    liveSnapshot,
  } = params;

  if (networkException) {
    if (!navigatorOnline) {
      return {
        kind: 'network_error',
        titleId: 'Koneksi Jaringan Terputus (Offline)',
        titleEn: 'Network Connection Offline',
        detailId:
          'Perangkat Anda tidak terhubung ke internet sehingga tidak dapat menjangkau server autentikasi DGOINKS. Ini bukan kesalahan kata sandi—periksa Wi-Fi atau data seluler Anda lalu coba lagi.',
        detailEn:
          'Your device is offline and cannot reach the DGOINKS authentication server. This is not a credential error—check your internet connection and retry.',
        diagnosticCode: 'BROWSER_OFFLINE',
      };
    }

    if (liveSnapshot && liveSnapshot.authServerReachable && !liveSnapshot.connected) {
      return {
        kind: 'database_connection_error',
        titleId: 'Koneksi Database Turso Bermasalah',
        titleEn: 'Turso Database Connection Failed',
        detailId: liveSnapshot.userGuidanceId,
        detailEn: liveSnapshot.userGuidanceEn,
        diagnosticCode: liveSnapshot.errorCode,
      };
    }

    return {
      kind: 'network_error',
      titleId: 'Server Autentikasi Tidak Dapat Dijangkau',
      titleEn: 'Authentication Server Unreachable',
      detailId:
        'Permintaan ke /api/auth gagal mencapai server DGOINKS (gangguan jaringan, timeout, atau rute serverless API belum aktif di deployment). Ini bukan penolakan email/kata sandi.',
      detailEn:
        'The request to /api/auth could not reach the DGOINKS backend (network interruption, timeout, or serverless API route unavailable). This is not an invalid credential error.',
      diagnosticCode: liveSnapshot?.errorCode ?? 'API_UNREACHABLE',
    };
  }

  if (
    nonJsonResponse ||
    (httpStatus === 404 && !serverMessage)
  ) {
    return {
      kind: 'network_error',
      titleId: `Endpoint API Autentikasi Tidak Merespons JSON (HTTP ${httpStatus ?? 404})`,
      titleEn: `Authentication API Route Unavailable (HTTP ${httpStatus ?? 404})`,
      detailId:
        'Permintaan ke /api/auth menerima respons non-JSON atau 404 dari hosting (fungsi serverless API tidak aktif atau gagal dijalankan). Ini bukan kesalahan email/kata sandi Anda.',
      detailEn:
        'The /api/auth endpoint returned a non-JSON or 404 response from the host (serverless function inactive or failed to boot). This is not an invalid credential error.',
      diagnosticCode: errorCode || `API_ROUTE_HTTP_${httpStatus ?? 404}`,
    };
  }

  if (typeof httpStatus === 'number' && httpStatus >= 500) {
    const resolvedGuidanceId =
      guidanceId ||
      liveSnapshot?.userGuidanceId ||
      'Server autentikasi merespons, tetapi koneksi ke database Turso gagal memproses permintaan ini.';
    const resolvedGuidanceEn =
      guidanceEn ||
      liveSnapshot?.userGuidanceEn ||
      'The authentication server responded, but the Turso database connection failed to complete this request.';

    const suffixId = serverMessage ? ` Detail: ${serverMessage}` : '';
    const suffixEn = serverMessage ? ` Detail: ${serverMessage}` : '';

    return {
      kind: 'database_connection_error',
      titleId: `Gangguan Koneksi Server / Turso (HTTP ${httpStatus})`,
      titleEn: `Server / Turso Connection Error (HTTP ${httpStatus})`,
      detailId: `${resolvedGuidanceId}${suffixId}`,
      detailEn: `${resolvedGuidanceEn}${suffixEn}`,
      diagnosticCode: errorCode || diagnosticCategory || `HTTP_${httpStatus}`,
    };
  }

  return {
    kind: 'authentication_error',
    titleId: 'Autentikasi Ditolak (Server & Database Terhubung)',
    titleEn: 'Authentication Rejected (Server & Database Connected)',
    detailId:
      serverMessage ||
      'Server dan database Turso terhubung normal, namun kredensial atau data yang Anda masukkan ditolak.',
    detailEn:
      serverMessage ||
      'Server and Turso database are connected, but the submitted credentials or input could not be accepted.',
    diagnosticCode: httpStatus ? `HTTP_${httpStatus}` : null,
  };
}
