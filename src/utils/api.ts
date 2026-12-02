import { handleLocalFallbackApi } from './localFallbackApi';

let memorySessionToken: string | null = null;
const BACKEND_MODE_KEY = 'tsp_backend_mode';

export function getStoredToken(): string | null {
  return memorySessionToken;
}

export function setStoredToken(token: string | null): void {
  memorySessionToken = token;
}

function getBackendMode(): 'server' | 'fallback' | null {
  try {
    const val = sessionStorage.getItem(BACKEND_MODE_KEY);
    return val === 'server' || val === 'fallback' ? val : null;
  } catch {
    return null;
  }
}

function setBackendMode(mode: 'server' | 'fallback'): void {
  try {
    sessionStorage.setItem(BACKEND_MODE_KEY, mode);
  } catch {
    // ignore
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('X-Session-Token', token);
  }

  if (getBackendMode() === 'fallback') {
    return await handleLocalFallbackApi<T>(path, options);
  }

  try {
    const rawMethod = (options.method || 'GET').toUpperCase();
    let res = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers,
    });

    if (
      getBackendMode() === 'server' &&
      ['PUT', 'PATCH', 'DELETE'].includes(rawMethod) &&
      (res.status === 405 || (res.status === 403 && !(res.headers.get('content-type') || '').includes('application/json')))
    ) {
      const retryHeaders = new Headers(headers);
      retryHeaders.set('X-HTTP-Method-Override', rawMethod);
      res = await fetch(path, {
        ...options,
        method: 'POST',
        credentials: 'same-origin',
        headers: retryHeaders,
      });
    }

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');

    if (isJson) {
      setBackendMode('server');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new ApiError(
          data.error || `Request failed (${res.status})`,
          res.status,
          data.code
        );
      }
      return data as T;
    }

    // Only fall back to local ERP engine when no live server backend has been detected (e.g. static preview hosts).
    if (
      getBackendMode() !== 'server' &&
      (res.status === 404 || res.status === 405 || res.status >= 500 || !isJson)
    ) {
      setBackendMode('fallback');
      return await handleLocalFallbackApi<T>(path, options);
    }

    const rawText = await res.text().catch(() => '');
    const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
    throw new ApiError(
      snippet || `Server returned HTTP ${res.status} (non-JSON response).`,
      res.status
    );
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (getBackendMode() === 'server') {
      throw new ApiError(
        err instanceof Error ? err.message : 'Network error communicating with server.',
        0
      );
    }
    setBackendMode('fallback');
    return await handleLocalFallbackApi<T>(path, options);
  }
}
