import type { IncomingMessage, ServerResponse } from 'node:http';
import { sanitizeDatabaseErrorMessage } from '../shared/dbDiagnostics';
import { createDgoinksApp, type DgoinksAppBundle } from './createApp';

let cachedBundle: DgoinksAppBundle | null = null;

function getAppBundle(): DgoinksAppBundle {
  if (!cachedBundle) {
    cachedBundle = createDgoinksApp();
  }
  return cachedBundle;
}

/**
 * Restores the canonical `/api/...` pathname & query string whether invoked
 * directly (`/api/auth/login`), via prefix-stripped rewrite (`/auth/login`),
 * or via Vercel SPA rewrite (`/api/index.js?__vpath=auth/login`).
 */
export function normalizeVercelRequestUrl(rawUrl: string | undefined): string {
  const parsed = new URL(rawUrl || '/api', 'http://localhost');
  const vpath = parsed.searchParams.get('__vpath');

  if (vpath !== null) {
    parsed.searchParams.delete('__vpath');
    const cleanPath = vpath.replace(/^\/+/, '');
    const normalizedPathname = cleanPath ? `/api/${cleanPath}` : '/api';
    const remainingQuery = parsed.searchParams.toString();
    return remainingQuery ? `${normalizedPathname}?${remainingQuery}` : normalizedPathname;
  }

  let pathname = parsed.pathname || '/api';
  if (pathname === '/' || pathname === '/api/index' || pathname === '/api/index.js') {
    pathname = '/api';
  } else if (!pathname.startsWith('/api')) {
    pathname = `/api${pathname.startsWith('/') ? '' : '/'}${pathname}`;
  }

  return `${pathname}${parsed.search}`;
}

export default function vercelHandler(req: IncomingMessage, res: ServerResponse) {
  try {
    req.url = normalizeVercelRequestUrl(req.url);

    // Prevent express.json() from hanging if a serverless adapter already consumed the body stream
    const reqWithBody = req as IncomingMessage & { body?: unknown; _body?: boolean };
    if (!req.readable && reqWithBody.body !== undefined && !reqWithBody._body) {
      reqWithBody._body = true;
    }

    const { app } = getAppBundle();
    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    const safeMessage = sanitizeDatabaseErrorMessage(
      err instanceof Error ? err.message : 'Server initialization error.'
    );
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          message: safeMessage,
          diagnosticCategory: 'server_error',
          errorCode: 'SERVER_BOOT_ERROR',
          guidanceId:
            'Server API mengalami kegagalan inisialisasi pada runtime serverless. Periksa environment variables dan log deployment.',
          guidanceEn:
            'API serverless function failed to initialize. Check server environment variables and deployment logs.',
        })
      );
    }
    return undefined;
  }
}
