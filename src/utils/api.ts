import { handleLocalFallbackApi } from './localFallbackApi';

const TOKEN_KEY = 'staffpay_session_token';

export function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage restriction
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

  try {
    const res = await fetch(path, {
      ...options,
      headers,
    });

    const contentType = res.headers.get('content-type') || '';
    // Static hosts or unavailable serverless proxies (e.g. Netlify 404/405/503) fall back to local ERP engine.
    if (
      res.status === 404 ||
      res.status === 405 ||
      res.status >= 500 ||
      !contentType.includes('application/json')
    ) {
      return await handleLocalFallbackApi<T>(path, options);
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(
        data.error || `Request failed (${res.status})`,
        res.status,
        data.code
      );
    }
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Network / static host fallback
    return await handleLocalFallbackApi<T>(path, options);
  }
}
