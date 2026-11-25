const SESSION_STORAGE_KEY = 'dgoinks_iframe_session_v1';

let inMemorySessionToken: string | null = null;

export function getClientSessionToken(): string | null {
  if (inMemorySessionToken) return inMemorySessionToken;
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (stored && stored.trim()) {
      inMemorySessionToken = stored.trim();
      return inMemorySessionToken;
    }
  } catch {
    // Ignore storage access errors in restricted iframes
  }
  return null;
}

export function setClientSessionToken(token: string | null | undefined): void {
  const normalized = typeof token === 'string' && token.trim() ? token.trim() : null;
  inMemorySessionToken = normalized;
  if (typeof window === 'undefined') return;
  try {
    if (normalized) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, normalized);
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted iframes
  }
}

export function clearClientSessionToken(): void {
  setClientSessionToken(null);
}

function getRequestPath(input: RequestInfo | URL): string | null {
  if (typeof input === 'string') return input;
  if (input instanceof URL) {
    if (typeof window !== 'undefined' && input.origin === window.location.origin) {
      return `${input.pathname}${input.search}`;
    }
    return null;
  }
  if (typeof Request !== 'undefined' && input instanceof Request) {
    try {
      const parsed = new URL(input.url);
      if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
        return `${parsed.pathname}${parsed.search}`;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function isProtectedApiPath(urlPath: string): boolean {
  return (
    urlPath.startsWith('/api/portal') ||
    urlPath.startsWith('/api/members/me') ||
    urlPath.startsWith('/api/wishlist') ||
    urlPath.startsWith('/api/orders') ||
    urlPath.startsWith('/api/fulfillment') ||
    urlPath.startsWith('/api/operations') ||
    urlPath.startsWith('/api/admin') ||
    urlPath.startsWith('/api/enterprise') ||
    urlPath.startsWith('/api/notifications') ||
    urlPath.startsWith('/api/communication-preferences') ||
    urlPath.startsWith('/api/media') ||
    urlPath.startsWith('/api/digital-store/history') ||
    urlPath.startsWith('/api/digital-store/orders/claim')
  );
}

/**
 * Explicit same-origin API fetch wrapper that avoids mutating Window.fetch (read-only getter
 * in sandboxed iframes) while attaching an ephemeral tab-scoped Bearer token fallback backed
 * by Turso sessions when third-party cookies are restricted.
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const urlPath = getRequestPath(input);
  const isSameOriginApi = Boolean(urlPath && urlPath.startsWith('/api/'));

  if (!isSameOriginApi || !urlPath) {
    return window.fetch(input, init);
  }

  const token = getClientSessionToken();
  const headers = new Headers(
    init?.headers ??
      (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
  );
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await window.fetch(input, {
    ...init,
    credentials: init?.credentials ?? 'same-origin',
    headers,
  });

  if (urlPath.startsWith('/api/auth/logout') && response.ok) {
    clearClientSessionToken();
  } else if (response.status === 401 && isProtectedApiPath(urlPath)) {
    clearClientSessionToken();
  }

  return response;
}
