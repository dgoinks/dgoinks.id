const LEGACY_SESSION_STORAGE_KEY = 'dgoinks_iframe_session_v1';

let inMemorySessionToken: string | null = null;

function purgeLegacyStorageTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted iframes
  }
}

export function getClientSessionToken(): string | null {
  return inMemorySessionToken;
}

export function setClientSessionToken(token: string | null | undefined): void {
  const normalized = typeof token === 'string' && token.trim() ? token.trim() : null;
  inMemorySessionToken = normalized;
  purgeLegacyStorageTokens();
}

export function clearClientSessionToken(): void {
  inMemorySessionToken = null;
  purgeLegacyStorageTokens();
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
    urlPath.startsWith('/api/reseller') ||
    urlPath.startsWith('/api/hub')
  );
}

/**
 * Explicit same-origin API fetch wrapper that relies primarily on HttpOnly cookies
 * managed by the server and attaches an in-memory-only Bearer fallback during the active SPA runtime
 * without persisting sensitive tokens into localStorage or sessionStorage.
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
