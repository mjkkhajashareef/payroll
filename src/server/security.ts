import crypto from 'crypto';
import type { Request } from 'express';
import type { AuthUser, PortalType } from '../types/erp';

export const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const LOCKOUT_MAX_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 30 * 60 * 1000; // 30 minutes
export const SESSION_COOKIE_NAME = 'te_erp_session';

export interface SessionRecord {
  token: string;
  user: AuthUser;
  activeTenantId: string;
  createdAt: number;
  lastActivityAt: number;
  ipAddress: string;
}

export interface LoginAttemptRecord {
  attempts: number;
  lockedUntil: number | null;
  lastAttemptAt: number;
}

const sessions = new Map<string, SessionRecord>();
const loginAttempts = new Map<string, LoginAttemptRecord>();

export function hashSecret(plain: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, actualSalt, 64).toString('hex');
  return { hash: `${actualSalt}:${derived}`, salt: actualSalt };
}

export function verifySecret(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(plain, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function getLockoutStatus(portal: PortalType, identifier: string): {
  locked: boolean;
  remainingSeconds: number;
  attempts: number;
} {
  const key = `${portal}:${identifier.toLowerCase().trim()}`;
  const rec = loginAttempts.get(key);
  if (!rec) return { locked: false, remainingSeconds: 0, attempts: 0 };

  const now = Date.now();
  if (rec.lockedUntil && rec.lockedUntil > now) {
    return {
      locked: true,
      remainingSeconds: Math.ceil((rec.lockedUntil - now) / 1000),
      attempts: rec.attempts,
    };
  }
  if (rec.lockedUntil && rec.lockedUntil <= now) {
    loginAttempts.delete(key);
    return { locked: false, remainingSeconds: 0, attempts: 0 };
  }
  return { locked: false, remainingSeconds: 0, attempts: rec.attempts };
}

export function recordFailedAttempt(portal: PortalType, identifier: string): {
  locked: boolean;
  attemptsRemaining: number;
  lockedMinutes: number;
} {
  const key = `${portal}:${identifier.toLowerCase().trim()}`;
  const existing = loginAttempts.get(key) || {
    attempts: 0,
    lockedUntil: null,
    lastAttemptAt: Date.now(),
  };
  const nextAttempts = existing.attempts + 1;
  const now = Date.now();
  if (nextAttempts >= LOCKOUT_MAX_ATTEMPTS) {
    loginAttempts.set(key, {
      attempts: nextAttempts,
      lockedUntil: now + LOCKOUT_DURATION_MS,
      lastAttemptAt: now,
    });
    return { locked: true, attemptsRemaining: 0, lockedMinutes: 30 };
  }
  loginAttempts.set(key, {
    attempts: nextAttempts,
    lockedUntil: null,
    lastAttemptAt: now,
  });
  return {
    locked: false,
    attemptsRemaining: LOCKOUT_MAX_ATTEMPTS - nextAttempts,
    lockedMinutes: 0,
  };
}

export function clearFailedAttempts(portal: PortalType, identifier: string): void {
  const key = `${portal}:${identifier.toLowerCase().trim()}`;
  loginAttempts.delete(key);
}

export function createSession(user: AuthUser, ipAddress: string): SessionRecord {
  // Single-session enforcement: evict any older active session for the same user account
  for (const [tok, rec] of sessions.entries()) {
    if (rec.user.id === user.id && rec.user.portal === user.portal) {
      sessions.delete(tok);
    }
  }
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const session: SessionRecord = {
    token,
    user,
    activeTenantId: user.tenantId || 'tenant-1',
    createdAt: now,
    lastActivityAt: now,
    ipAddress,
  };
  sessions.set(token, session);
  return session;
}

export function destroySessionsByUserId(userId: string): void {
  for (const [tok, rec] of sessions.entries()) {
    if (rec.user.id === userId) {
      sessions.delete(tok);
    }
  }
}

export function sanitizePlainText(value: unknown, maxLen = 500): string {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function getSession(token: string | undefined): {
  valid: boolean;
  expired?: boolean;
  session?: SessionRecord;
} {
  if (!token) return { valid: false };
  const session = sessions.get(token);
  if (!session) return { valid: false };
  const now = Date.now();
  if (now - session.lastActivityAt > SESSION_IDLE_TIMEOUT_MS) {
    sessions.delete(token);
    return { valid: false, expired: true };
  }
  session.lastActivityAt = now;
  return { valid: true, session };
}

export function setSessionTenant(token: string | undefined, tenantId: string): void {
  if (!token) return;
  const session = sessions.get(token);
  if (session) {
    session.activeTenantId = tenantId;
    session.user = { ...session.user, tenantId };
  }
}

export function destroySession(token: string | undefined): void {
  if (token) sessions.delete(token);
}

export function sanitizeCsvValue(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  return /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
}

export function unsanitizeCsvValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("'") && /^[=+\-@\t\r]/.test(trimmed.slice(1))) {
    return trimmed.slice(1);
  }
  return trimmed;
}
