import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import {
  appendAuditLog,
  buildPayrollRunObject,
  computeAttendanceMetrics,
  createDefaultTenant,
  defaultLeavePolicy,
  getDb,
  getTenantById,
  saveDb,
  type ErpDatabase,
} from './src/server/store';
import {
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TIMEOUT_MS,
  clearFailedAttempts,
  createSession,
  destroySession,
  destroySessionsByUserId,
  getClientIp,
  getLockoutStatus,
  getSession,
  hashSecret,
  parseCookieHeader,
  recordFailedAttempt,
  sanitizePlainText,
  setSessionTenant,
  unsanitizeCsvValue,
  verifySecret,
} from './src/server/security';
import { getPlanCapabilities } from './src/utils/planMatrix';
import {
  calculateDistanceMeters,
  formatIstDateTime,
  parseCsvLine,
  validateStrongPassword,
} from './src/utils/security';
import type {
  AttendanceRecord,
  AuthUser,
  BiometricDevice,
  BrandKey,
  Employee,
  FeatureKey,
  FeatureOverrides,
  LeaveRequest,
  OrganizationSummary,
  PayrollRun,
  SaaSPlan,
  Shift,
  TenantConfig,
  WorkReport,
} from './src/types/erp';

const PORT = 3000;

function extractToken(req: express.Request): string | undefined {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const xToken = req.headers['x-session-token'];
  if (typeof xToken === 'string' && xToken.trim()) return xToken.trim();
  const cookies = parseCookieHeader(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) return cookies[SESSION_COOKIE_NAME];
  return undefined;
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
  const maxAge = Math.floor(SESSION_IDLE_TIMEOUT_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

interface AuthedRequest extends express.Request {
  authUser?: AuthUser;
  sessionToken?: string;
  activeTenantId?: string;
}

function requireAuth(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  const token = extractToken(req);
  const check = getSession(token);
  if (!check.valid || !check.session) {
    return res.status(401).json({
      error: check.expired
        ? 'Session expired due to 30 minutes of inactivity. Please log in again.'
        : 'Authentication required.',
      code: check.expired ? 'SESSION_IDLE_EXPIRED' : 'UNAUTHORIZED',
    });
  }
  req.authUser = check.session.user;
  req.sessionToken = token;
  req.activeTenantId =
    check.session.user.role === 'vendor'
      ? check.session.activeTenantId || check.session.user.tenantId || 'tenant-1'
      : check.session.user.tenantId || 'tenant-1';
  if (check.session.user.role !== 'vendor' && req.path !== '/api/auth/logout') {
    const db = getDb();
    const activeTenant = getTenantById(db, req.activeTenantId);
    if (activeTenant.licenseStatus === 'On Hold' || activeTenant.licenseStatus === 'Suspended') {
      return res.status(403).json({
        error: `Subscription ${activeTenant.licenseStatus}: "${activeTenant.institutionName}" portal access is temporarily paused. Please contact Techno Evident billing.`,
        code: 'SUBSCRIPTION_HOLD',
        licenseStatus: activeTenant.licenseStatus,
      });
    }
  }
  next();
}

function requireAuthority(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  if (!req.authUser || req.authUser.portal !== 'user') {
    return res.status(403).json({ error: 'Authorities portal access required.' });
  }
  next();
}

function requireOperationalRole(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  if (!req.authUser || req.authUser.portal !== 'user') {
    return res.status(403).json({ error: 'Authorities portal access required.' });
  }
  if (req.authUser.role === 'super_admin') {
    return res.status(403).json({
      error:
        'Super Admin (Nazim) is restricted to organization governance & setup. Delegate daily operations to Admin or Manager accounts.',
      code: 'GOVERNANCE_ROLE_ONLY',
    });
  }
  next();
}

const VALID_FEATURE_KEYS: FeatureKey[] = [
  'leaveManagement',
  'attendanceCorrections',
  'lateFineAndOvertime',
  'taleemProCsv',
  'biometricIntegration',
  'indianStatutoryPayroll',
  'gpsGeofencedSelfCheckIn',
  'dailyWorkReports',
  'whatsappAlerts',
  'multiBranchSupport',
  'fullSecurityAuditLog',
];

function sanitizeFeatureOverrides(raw: unknown): FeatureOverrides {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: FeatureOverrides = {};
  for (const k of VALID_FEATURE_KEYS) {
    if (typeof obj[k] === 'boolean' && obj[k]) {
      out[k] = true;
    }
  }
  return out;
}

function buildOrgSummaries(db: ErpDatabase): OrganizationSummary[] {
  return db.tenants.map((t) => {
    const nazim = db.users.find(
      (u) => (u.tenantId || 'tenant-1') === t.id && u.role === 'super_admin'
    );
    const empCount = db.employees.filter((e) => (e.tenantId || 'tenant-1') === t.id).length;
    const deviceCount = db.devices.filter((d) => (d.tenantId || 'tenant-1') === t.id).length;
    return {
      id: t.id,
      institutionName: t.institutionName,
      subdomain: t.subdomain,
      brand: t.brand,
      saasPlan: t.saasPlan,
      licenseExpiry: t.licenseExpiry,
      licenseStatus: t.licenseStatus,
      branches: t.branches,
      featureOverrides: t.featureOverrides || {},
      institutionAddress: t.institutionAddress,
      institutionPhone: t.institutionPhone,
      institutionEmail: t.institutionEmail,
      nazimUsername: nazim?.username,
      nazimDisplayName: nazim?.displayName,
      nazimIssuedPassword: nazim?.issuedPassword,
      employeeCount: empCount,
      deviceCount,
    };
  });
}

function parseUniversalPunchLines(rawText: string): Array<{ biometricId: string; date: string; time: string }> {
  const results: Array<{ biometricId: string; date: string; time: string }> = [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  for (const line of lines) {
    if (/^(biometric|emp|user|id|pin|enroll)/i.test(line) && /(date|time|punch)/i.test(line)) {
      continue;
    }

    const parts = line.includes(',')
      ? line.split(',').map((s) => unsanitizeCsvValue(s.trim()))
      : line.split(/[\t;]+|\s{2,}|\s+/).map((s) => unsanitizeCsvValue(s.trim()));

    if (parts.length < 2) continue;

    const bioId = parts[0].replace(/^0+/, '') || parts[0];
    let dateStr = '';
    let timeStr = '';

    for (let i = 1; i < parts.length; i++) {
      const token = parts[i];
      const combinedMatch = token.match(/^(\d{4}-\d{2}-\d{2})[T\s]+(\d{2}:\d{2})(?::\d{2})?/);
      if (combinedMatch) {
        dateStr = combinedMatch[1];
        timeStr = combinedMatch[2];
        break;
      }
      const isoDateMatch = token.match(/^(\d{4}-\d{2}-\d{2})$/);
      if (isoDateMatch) {
        dateStr = isoDateMatch[1];
        continue;
      }
      const dmyDateMatch = token.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
      if (dmyDateMatch) {
        dateStr = `${dmyDateMatch[3]}-${dmyDateMatch[2]}-${dmyDateMatch[1]}`;
        continue;
      }
      const timeMatch = token.match(/^(\d{1,2}:\d{2})(?::\d{2})?/);
      if (timeMatch && !timeStr) {
        const [hh, mm] = timeMatch[1].split(':');
        timeStr = `${hh.padStart(2, '0')}:${mm}`;
      }
    }

    if (bioId && dateStr && timeStr) {
      results.push({ biometricId: bioId, date: dateStr, time: timeStr });
    }
  }
  return results;
}

function syncApprovedLeaveToAttendance(
  db: ErpDatabase,
  tenantId: string,
  emp: Employee,
  fromDate: string,
  toDate: string
): void {
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${(!toDate || toDate < fromDate ? fromDate : toDate)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return;
  let cur = new Date(start.getTime());
  let steps = 0;
  while (cur.getTime() <= end.getTime() && steps < 60) {
    const ds = cur.toISOString().slice(0, 10);
    const existing = db.attendance.find(
      (a) => (a.tenantId || 'tenant-1') === tenantId && a.employeeId === emp.employeeId && a.date === ds
    );
    if (!existing) {
      db.attendance.unshift({
        id: `att-${crypto.randomUUID().slice(0, 6)}`,
        tenantId,
        employeeId: emp.employeeId,
        employeeName: emp.name,
        biometricId: emp.biometricId,
        branch: emp.branch,
        date: ds,
        shiftId: emp.shiftId,
        signIn: null,
        signOut: null,
        breakMinutes: 0,
        workingMinutes: 0,
        lateMinutes: 0,
        overtimeMinutes: 0,
        status: 'On Leave',
        source: 'Manual',
      });
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
    steps++;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use((req, res, next) => {
    const override = String(req.headers['x-http-method-override'] || '').toUpperCase();
    if (req.method === 'POST' && ['PUT', 'PATCH', 'DELETE'].includes(override)) {
      req.method = override;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self)');
    if (req.path.startsWith('/api/')) {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }
    next();
  });

  const normalizeSubdomainHost = (raw: string): string => {
    let host = raw.trim().toLowerCase().replace(/^https?:\/\//i, '');
    host = host.split('/')[0].split(':')[0].replace(/^\.+|\.+$/g, '');
    if (host && !host.includes('.')) {
      host = `${host}.technoevident.tech`;
    }
    return host;
  };

  const normalizeHostHeader = (raw: unknown): string => {
    const first = String(raw || '').split(',')[0].trim().toLowerCase();
    return first.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].replace(/^\.+|\.+$/g, '');
  };

  const isCentralPortalHost = (rawHost: string): boolean => {
    const host = normalizeHostHeader(rawHost);
    if (!host) return true;
    const withoutWww = host.replace(/^www\./, '');
    return (
      withoutWww === 'payroll.technoevident.tech' ||
      withoutWww === 'localhost' ||
      withoutWww === '127.0.0.1' ||
      withoutWww.endsWith('.run.app') ||
      withoutWww.endsWith('.googleusercontent.com')
    );
  };

  const findCustomTenantByHost = (db: ReturnType<typeof getDb>, rawHost: unknown) => {
    const host = normalizeHostHeader(rawHost);
    if (!host || isCentralPortalHost(host)) return undefined;
    const withoutWww = host.replace(/^www\./, '');
    return db.tenants.find((t) => {
      const sub = normalizeHostHeader(t.subdomain).replace(/^www\./, '');
      return sub !== '' && sub !== 'payroll.technoevident.tech' && sub === withoutWww;
    });
  };

  // Public minimal white-label brand info matched by custom subdomain or neutral central portal
  app.get('/api/public/brand', (req, res) => {
    const db = getDb();
    const rawHost = req.query.host || req.headers['x-forwarded-host'] || req.headers.host || '';
    const customMatched = findCustomTenantByHost(db, rawHost);
    if (customMatched) {
      return res.json({
        brand: customMatched.brand,
        subdomain: customMatched.subdomain,
        institutionName: customMatched.institutionName,
        isCentralDomain: false,
      });
    }
    return res.json({
      brand: 'TaleemPro',
      subdomain: 'payroll.technoevident.tech',
      institutionName: 'Techno Evident StaffPay',
      isCentralDomain: true,
    });
  });

  // Route 1 Login: Authorities & Management (/user)
  app.post('/api/auth/user-login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    const cleanUser = (username || '').trim();
    const ip = getClientIp(req);

    if (!cleanUser || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const lockoutUser = getLockoutStatus('user', cleanUser);
    const lockoutIp = getLockoutStatus('user', `ip:${ip}`);
    if (lockoutUser.locked || lockoutIp.locked) {
      const remSec = Math.max(lockoutUser.remainingSeconds, lockoutIp.remainingSeconds);
      const mins = Math.ceil(remSec / 60);
      return res.status(429).json({
        error: `Account or IP temporarily locked due to 5 failed attempts. Try again in ${mins} minute(s).`,
        locked: true,
        remainingSeconds: remSec,
      });
    }

    const db = getDb();
    const customTenant = findCustomTenantByHost(
      db,
      req.headers['x-forwarded-host'] || req.headers.host || ''
    );
    const userCandidates = db.users
      .filter((u) => u.username.toLowerCase() === cleanUser.toLowerCase() && u.active)
      .sort((a, b) => {
        if (!customTenant) return 0;
        const aScore = (a.tenantId || 'tenant-1') === customTenant.id || a.role === 'vendor' ? 0 : 1;
        const bScore = (b.tenantId || 'tenant-1') === customTenant.id || b.role === 'vendor' ? 0 : 1;
        return aScore - bScore;
      });
    const found = userCandidates.find((u) => verifySecret(password, u.passwordHash));

    if (!found) {
      const failUser = recordFailedAttempt('user', cleanUser);
      const failIp = recordFailedAttempt('user', `ip:${ip}`);
      const isLocked = failUser.locked || failIp.locked;
      const attemptsRem = Math.min(failUser.attemptsRemaining, failIp.attemptsRemaining);
      appendAuditLog(
        db,
        cleanUser,
        'unknown',
        'LOGIN_FAILED',
        'Auth',
        ip,
        isLocked
          ? `Brute-force 30-min lockout triggered (5 failed attempts) for authority user "${cleanUser}" / IP ${ip}`
          : `Invalid password attempt for authority user "${cleanUser}" (${attemptsRem} remaining)`,
        isLocked ? 'Critical' : 'Warning'
      );
      saveDb(db);

      return res.status(isLocked ? 429 : 401).json({
        error: isLocked
          ? 'Too many failed login attempts. Account & IP locked for 30 minutes.'
          : `Invalid username or password. ${attemptsRem} attempt(s) remaining before 30-minute lockout.`,
        locked: isLocked,
        attemptsRemaining: attemptsRem,
      });
    }

    const tenantId = found.tenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);

    if (found.role !== 'vendor' && (tenant.licenseStatus === 'On Hold' || tenant.licenseStatus === 'Suspended')) {
      appendAuditLog(
        db,
        found.username,
        found.role,
        'LOGIN_BLOCKED_LICENSE',
        'Auth',
        ip,
        `Login blocked: ${tenant.institutionName} subscription is ${tenant.licenseStatus}`,
        'Warning',
        tenantId
      );
      saveDb(db);
      return res.status(403).json({
        error: `Account ${tenant.licenseStatus}: Your institution subscription for "${tenant.institutionName}" is currently ${tenant.licenseStatus}. Please contact Techno Evident billing support.`,
        licenseStatus: tenant.licenseStatus,
      });
    }

    clearFailedAttempts('user', cleanUser);
    clearFailedAttempts('user', `ip:${ip}`);
    found.lastLoginAt = new Date().toISOString();

    const authUser: AuthUser = {
      id: found.id,
      username: found.username,
      displayName: found.displayName,
      role: found.role,
      portal: 'user',
      tenantId,
      branch: found.branch,
    };

    const session = createSession(authUser, ip);
    setSessionCookie(req, res, session.token);

    appendAuditLog(
      db,
      found.username,
      found.role,
      'LOGIN_SUCCESS',
      'Auth',
      ip,
      `Authority portal login successful (${found.role})`,
      'Info',
      tenantId
    );
    saveDb(db);

    res.json({ token: session.token, user: authUser, tenant });
  });

  // Route 2 Login: Employee / Teacher Self-Service (/login)
  app.post('/api/auth/staff-login', (req, res) => {
    const { employeeId, credential } = req.body as {
      employeeId?: string;
      credential?: string;
    };
    const cleanId = (employeeId || '').trim().toUpperCase();
    const cleanCred = (credential || '').trim();
    const ip = getClientIp(req);

    if (!cleanId || !cleanCred) {
      return res.status(400).json({ error: 'Employee ID and Mobile / PIN are required.' });
    }

    const lockoutId = getLockoutStatus('login', cleanId);
    const lockoutIp = getLockoutStatus('login', `ip:${ip}`);
    if (lockoutId.locked || lockoutIp.locked) {
      const remSec = Math.max(lockoutId.remainingSeconds, lockoutIp.remainingSeconds);
      const mins = Math.ceil(remSec / 60);
      return res.status(429).json({
        error: `Self-service login locked for ${mins} minute(s) after 5 failed attempts.`,
        locked: true,
        remainingSeconds: remSec,
      });
    }

    const db = getDb();
    const hostTenant = findCustomTenantByHost(
      db,
      req.headers['x-forwarded-host'] || req.headers.host || ''
    );

    const empCandidates = db.employees
      .filter((e) => e.employeeId.toUpperCase() === cleanId && e.status === 'Active')
      .sort((a, b) => {
        if (!hostTenant) return 0;
        const aScore = (a.tenantId || 'tenant-1') === hostTenant.id ? 0 : 1;
        const bScore = (b.tenantId || 'tenant-1') === hostTenant.id ? 0 : 1;
        return aScore - bScore;
      });

    const credDigits = cleanCred.replace(/\D+/g, '');
    const emp = empCandidates.find((candidate) => {
      const empPhoneDigits = (candidate.phone || '').replace(/\D+/g, '');
      const phoneMatched = Boolean(
        candidate.phone === cleanCred ||
          (credDigits.length >= 7 &&
            empPhoneDigits.length >= 7 &&
            (empPhoneDigits === credDigits || empPhoneDigits.slice(-10) === credDigits.slice(-10)))
      );
      const effectivePin = candidate.portalPin || (empPhoneDigits ? empPhoneDigits.slice(-4) : '');
      return Boolean(phoneMatched || (effectivePin && effectivePin === cleanCred));
    });

    if (!emp) {
      const failId = recordFailedAttempt('login', cleanId);
      const failIp = recordFailedAttempt('login', `ip:${ip}`);
      const isLocked = failId.locked || failIp.locked;
      const attemptsRem = Math.min(failId.attemptsRemaining, failIp.attemptsRemaining);
      appendAuditLog(
        db,
        cleanId,
        'employee',
        'STAFF_LOGIN_FAILED',
        'Auth',
        ip,
        isLocked
          ? `Brute-force 30-min lockout triggered for Employee ID "${cleanId}" / IP ${ip}`
          : `Failed self-service login for Employee ID "${cleanId}"`,
        isLocked ? 'Critical' : 'Warning'
      );
      saveDb(db);
      return res.status(isLocked ? 429 : 401).json({
        error: isLocked
          ? 'Too many failed attempts. Self-service login & IP locked for 30 minutes.'
          : `Invalid Employee ID or Mobile/PIN. ${attemptsRem} attempt(s) remaining.`,
        locked: isLocked,
      });
    }

    const tenantId = emp.tenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);

    if (tenant.licenseStatus === 'On Hold' || tenant.licenseStatus === 'Suspended') {
      return res.status(403).json({
        error: `Portal ${tenant.licenseStatus}: Access for "${tenant.institutionName}" is paused. Please contact your institution administration or Techno Evident.`,
        licenseStatus: tenant.licenseStatus,
      });
    }

    clearFailedAttempts('login', cleanId);
    clearFailedAttempts('login', `ip:${ip}`);

    const authUser: AuthUser = {
      id: emp.id,
      username: emp.employeeId,
      displayName: emp.name,
      role: 'employee',
      portal: 'login',
      tenantId,
      employeeId: emp.employeeId,
      department: emp.department,
      designation: emp.designation,
      branch: emp.branch,
    };

    const session = createSession(authUser, ip);
    setSessionCookie(req, res, session.token);

    appendAuditLog(
      db,
      emp.employeeId,
      'employee',
      'STAFF_LOGIN_SUCCESS',
      'SelfService',
      ip,
      `Employee self-service login (${emp.name})`,
      'Info',
      tenantId
    );
    saveDb(db);

    res.json({ token: session.token, user: authUser, tenant });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const { username } = req.body as { username?: string };
    const cleanUser = (username || '').trim();
    const ip = getClientIp(req);
    if (!cleanUser) {
      return res.status(400).json({ error: 'Please provide your username.' });
    }
    const db = getDb();
    appendAuditLog(
      db,
      cleanUser,
      'unknown',
      'PASSWORD_RESET_REQUESTED',
      'Auth',
      ip,
      `Password reset ticket logged for username "${cleanUser}". Super Admin (Nazim) notified.`,
      'Warning'
    );
    saveDb(db);
    res.json({
      message:
        'Password reset request logged securely. Please contact your Super Admin (Nazim) or Techno Evident support.',
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const ip = getClientIp(req);
    if (req.authUser) {
      appendAuditLog(
        db,
        req.authUser.username,
        req.authUser.role,
        'LOGOUT',
        'Auth',
        ip,
        'User signed out cleanly',
        'Info',
        req.activeTenantId || 'tenant-1'
      );
      saveDb(db);
    }
    destroySession(req.sessionToken);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenant = getTenantById(db, req.activeTenantId);
    res.json({ user: req.authUser, tenant });
  });

  // Bootstrap all data scoped to active tenant, role & plan
  app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    if (user.role !== 'vendor' && (tenant.licenseStatus === 'On Hold' || tenant.licenseStatus === 'Suspended')) {
      return res.status(403).json({
        error: `Subscription ${tenant.licenseStatus}: "${tenant.institutionName}" portal access is temporarily paused. Please contact Techno Evident billing.`,
        code: 'SUBSCRIPTION_HOLD',
        licenseStatus: tenant.licenseStatus,
      });
    }
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);

    const tShifts = db.shifts.filter((s) => (s.tenantId || 'tenant-1') === tenantId);
    const tEmployees = db.employees.filter((e) => (e.tenantId || 'tenant-1') === tenantId);
    const tDevices = db.devices.filter((d) => (d.tenantId || 'tenant-1') === tenantId);
    const tAttendance = db.attendance.filter((a) => (a.tenantId || 'tenant-1') === tenantId);
    const tCorrections = db.corrections.filter((c) => (c.tenantId || 'tenant-1') === tenantId);
    const tLeaves = db.leaves.filter((l) => (l.tenantId || 'tenant-1') === tenantId);
    const tWorkReports = db.workReports.filter((w) => (w.tenantId || 'tenant-1') === tenantId);
    const tPayrollRuns = db.payrollRuns.filter((p) => (p.tenantId || 'tenant-1') === tenantId);
    const tAuditLogs = db.auditLogs.filter((l) => (l.tenantId || 'tenant-1') === tenantId);
    const tUsers = db.users.filter((u) => (u.tenantId || 'tenant-1') === tenantId);

    if (user.portal === 'login' && user.employeeId) {
      const emp = tEmployees.find((e) => e.employeeId === user.employeeId);
      return res.json({
        tenant,
        capabilities: caps,
        employee: emp,
        shifts: tShifts,
        attendance: tAttendance.filter((a) => a.employeeId === user.employeeId),
        leaves: tLeaves.filter((l) => l.employeeId === user.employeeId),
        workReports: caps.dailyWorkReports
          ? tWorkReports.filter((w) => w.employeeId === user.employeeId)
          : [],
        payrollRuns: tPayrollRuns.map((run) => ({
          ...run,
          items: run.items.filter((i) => i.employeeId === user.employeeId),
        })),
      });
    }

    res.json({
      tenant,
      capabilities: caps,
      organizations: user.role === 'vendor' ? buildOrgSummaries(db) : undefined,
      shifts: tShifts,
      employees: tEmployees,
      devices: caps.biometricIntegration ? tDevices : [],
      attendance: tAttendance,
      corrections: caps.attendanceCorrections ? tCorrections : [],
      leaves: caps.leaveManagement ? tLeaves : [],
      workReports: caps.dailyWorkReports ? tWorkReports : [],
      payrollRuns: tPayrollRuns,
      auditLogs: tAuditLogs,
      staffAccounts:
        user.role === 'vendor' || user.role === 'super_admin'
          ? tUsers.map((u) => ({
              id: u.id,
              username: u.username,
              displayName: u.displayName,
              role: u.role,
              branch: u.branch,
              active: u.active,
              lastLoginAt: u.lastLoginAt,
            }))
          : [],
    });
  });

  // =========================================================================
  // SUPREME VENDOR: MULTI-ORGANIZATION CLIENT ONBOARDING & MANAGEMENT
  // =========================================================================
  app.get('/api/organizations', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor') {
      return res.status(403).json({ error: 'Only Supreme Vendor Admin can access organization directory.' });
    }
    const db = getDb();
    res.json({ organizations: buildOrgSummaries(db) });
  });

  app.post('/api/organizations', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor') {
      return res.status(403).json({ error: 'Only Supreme Vendor Admin can create client organizations.' });
    }
    const db = getDb();
    const body = req.body as {
      institutionName?: string;
      subdomain?: string;
      brand?: BrandKey;
      saasPlan?: SaaSPlan;
      licenseExpiry?: string;
      licenseStatus?: TenantConfig['licenseStatus'];
      branches?: string[];
      featureOverrides?: FeatureOverrides;
      institutionAddress?: string;
      institutionPhone?: string;
      institutionEmail?: string;
      nazimUsername?: string;
      nazimDisplayName?: string;
      nazimPassword?: string;
    };

    const instName = sanitizePlainText(body.institutionName || '', 200);
    const subdomain = normalizeSubdomainHost(body.subdomain || '');
    const nazimUser = sanitizePlainText(body.nazimUsername || '', 80);
    const nazimPass = (body.nazimPassword || '').trim();

    if (!instName || !subdomain || !nazimUser || !nazimPass) {
      return res.status(400).json({
        error: 'Institution name, subdomain, Nazim username, and strong password are required.',
      });
    }
    const pwCheck = validateStrongPassword(nazimPass);
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.error });
    }
    if (db.tenants.some((t) => t.subdomain.toLowerCase() === subdomain)) {
      return res.status(409).json({ error: 'Subdomain already registered to another organization.' });
    }
    if (db.users.some((u) => u.username.toLowerCase() === nazimUser.toLowerCase())) {
      return res.status(409).json({ error: 'Nazim username is already in use.' });
    }

    const orgId = `org-${crypto.randomUUID().slice(0, 6)}`;
    const branches =
      Array.isArray(body.branches) && body.branches.length > 0
        ? body.branches.map((b) => sanitizePlainText(b, 100)).filter(Boolean)
        : ['Main Campus'];

    const newTenant = createDefaultTenant({
      id: orgId,
      institutionName: instName,
      subdomain,
      brand: body.brand || 'TaleemPro',
      saasPlan: body.saasPlan || 'Premium',
      licenseExpiry: body.licenseExpiry || '2027-03-31',
      licenseStatus: body.licenseStatus || 'Active',
      branches,
      featureOverrides: sanitizeFeatureOverrides(body.featureOverrides),
      institutionAddress: sanitizePlainText(body.institutionAddress || '', 400),
      institutionPhone: sanitizePlainText(body.institutionPhone || '', 40),
      institutionEmail: sanitizePlainText(body.institutionEmail || `admin@${subdomain}`, 120),
    });

    db.tenants.push(newTenant);

    db.users.push({
      id: `usr-${crypto.randomUUID().slice(0, 6)}`,
      tenantId: orgId,
      username: nazimUser,
      displayName: sanitizePlainText(body.nazimDisplayName || `${instName} (Nazim)`, 150),
      role: 'super_admin',
      passwordHash: hashSecret(nazimPass).hash,
      issuedPassword: nazimPass,
      branch: branches[0] || 'Main Campus',
      active: true,
    });

    db.shifts.push({
      id: `shift-${crypto.randomUUID().slice(0, 6)}`,
      tenantId: orgId,
      name: 'Morning Shift',
      code: 'MRN-01',
      startTime: '08:30',
      endTime: '15:30',
      graceMinutes: 10,
      breakMinutes: 30,
      halfDayHours: 3.5,
      fullDayHours: 7,
      branch: branches[0] || 'Main Campus',
    });

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'ORGANIZATION_CREATED',
      'Supreme Vendor',
      getClientIp(req),
      `Created client organization "${instName}" (${subdomain}, ${newTenant.saasPlan}) with Nazim "${nazimUser}"`,
      'Warning',
      orgId
    );
    saveDb(db);
    res.json({ organization: buildOrgSummaries(db).find((o) => o.id === orgId) });
  });

  const handleUpdateOrganization = (req: AuthedRequest, res: express.Response) => {
    if (req.authUser!.role !== 'vendor') {
      return res.status(403).json({ error: 'Only Supreme Vendor Admin can edit client organizations.' });
    }
    const db = getDb();
    const target = db.tenants.find((t) => t.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Organization not found.' });

    const body = req.body as Partial<TenantConfig> & {
      nazimUsername?: string;
      nazimDisplayName?: string;
      nazimNewPassword?: string;
      nazimPassword?: string;
    };

    const nextPass = (body.nazimNewPassword || body.nazimPassword || '').trim();
    if (nextPass.length > 0) {
      const pwCheck = validateStrongPassword(nextPass);
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.error });
      }
    }

    if (body.institutionName && sanitizePlainText(body.institutionName, 200)) {
      target.institutionName = sanitizePlainText(body.institutionName, 200);
    }
    if (body.subdomain && body.subdomain.trim()) {
      const nextSub = normalizeSubdomainHost(body.subdomain);
      if (db.tenants.some((t) => t.id !== target.id && t.subdomain.toLowerCase() === nextSub)) {
        return res.status(409).json({ error: 'Subdomain already belongs to another organization.' });
      }
      target.subdomain = nextSub;
    }
    if (body.brand) target.brand = body.brand;
    if (body.saasPlan) target.saasPlan = body.saasPlan;
    if (body.licenseExpiry) target.licenseExpiry = body.licenseExpiry;
    if (body.licenseStatus) target.licenseStatus = body.licenseStatus;
    if (body.institutionAddress !== undefined) target.institutionAddress = sanitizePlainText(body.institutionAddress, 400);
    if (body.institutionPhone !== undefined) target.institutionPhone = sanitizePlainText(body.institutionPhone, 40);
    if (body.institutionEmail !== undefined) target.institutionEmail = sanitizePlainText(body.institutionEmail, 120);
    if (Array.isArray(body.branches) && body.branches.length > 0) {
      target.branches = body.branches.map((b) => sanitizePlainText(b, 100)).filter(Boolean);
    }
    if (body.leavePolicy) {
      target.leavePolicy = { ...defaultLeavePolicy(target.leavePolicy), ...body.leavePolicy };
    }
    if (body.featureOverrides !== undefined) {
      target.featureOverrides = sanitizeFeatureOverrides(body.featureOverrides);
    }
    if (target.id === 'tenant-1') {
      db.tenant = target;
    }

    const nazim = db.users.find(
      (u) => (u.tenantId || 'tenant-1') === target.id && u.role === 'super_admin'
    );
    if (nazim) {
      if (body.nazimUsername && body.nazimUsername.trim()) {
        const nextU = sanitizePlainText(body.nazimUsername, 80);
        if (db.users.some((u) => u.id !== nazim.id && u.username.toLowerCase() === nextU.toLowerCase())) {
          return res.status(409).json({ error: 'Nazim username already exists.' });
        }
        nazim.username = nextU;
      }
      if (body.nazimDisplayName && body.nazimDisplayName.trim()) {
        nazim.displayName = sanitizePlainText(body.nazimDisplayName, 150);
      }
      if (nextPass.length > 0) {
        nazim.passwordHash = hashSecret(nextPass).hash;
        nazim.issuedPassword = nextPass;
        destroySessionsByUserId(nazim.id);
      }
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'ORGANIZATION_UPDATED',
      'Supreme Vendor',
      getClientIp(req),
      `Updated organization "${target.institutionName}" (${target.subdomain}, ${target.saasPlan})`,
      'Warning',
      target.id
    );
    saveDb(db);
    res.json({ organization: buildOrgSummaries(db).find((o) => o.id === target.id), tenant: target });
  };

  app.put('/api/organizations/:id', requireAuth, requireAuthority, handleUpdateOrganization);
  app.post('/api/organizations/:id/update', requireAuth, requireAuthority, handleUpdateOrganization);

  app.post('/api/organizations/:id/switch', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor') {
      return res.status(403).json({ error: 'Only Supreme Vendor Admin can switch organizations.' });
    }
    const db = getDb();
    const target = db.tenants.find((t) => t.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Organization not found.' });

    setSessionTenant(req.sessionToken, target.id);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'ORGANIZATION_SWITCHED',
      'Supreme Vendor',
      getClientIp(req),
      `Switched active workspace to "${target.institutionName}" (${target.id})`,
      'Info',
      target.id
    );
    saveDb(db);
    res.json({ ok: true, tenant: target });
  });

  const handleDeleteOrganization = (req: AuthedRequest, res: express.Response) => {
    if (req.authUser!.role !== 'vendor') {
      return res.status(403).json({ error: 'Only Supreme Vendor Admin can delete organizations.' });
    }
    if (req.params.id === 'tenant-1') {
      return res.status(400).json({ error: 'Primary platform organization cannot be deleted.' });
    }
    const db = getDb();
    const target = db.tenants.find((t) => t.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Organization not found.' });

    const orgId = target.id;
    db.tenants = db.tenants.filter((t) => t.id !== orgId);
    db.users = db.users.filter((u) => (u.tenantId || 'tenant-1') !== orgId || u.role === 'vendor');
    db.shifts = db.shifts.filter((s) => (s.tenantId || 'tenant-1') !== orgId);
    db.employees = db.employees.filter((e) => (e.tenantId || 'tenant-1') !== orgId);
    db.devices = db.devices.filter((d) => (d.tenantId || 'tenant-1') !== orgId);
    db.attendance = db.attendance.filter((a) => (a.tenantId || 'tenant-1') !== orgId);
    db.corrections = db.corrections.filter((c) => (c.tenantId || 'tenant-1') !== orgId);
    db.leaves = db.leaves.filter((l) => (l.tenantId || 'tenant-1') !== orgId);
    db.workReports = db.workReports.filter((w) => (w.tenantId || 'tenant-1') !== orgId);
    db.payrollRuns = db.payrollRuns.filter((p) => (p.tenantId || 'tenant-1') !== orgId);

    if (req.activeTenantId === orgId) {
      setSessionTenant(req.sessionToken, 'tenant-1');
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'ORGANIZATION_DELETED',
      'Supreme Vendor',
      getClientIp(req),
      `Deleted client organization "${target.institutionName}" (${orgId})`,
      'Critical',
      'tenant-1'
    );
    saveDb(db);
    res.json({ ok: true });
  };

  app.delete('/api/organizations/:id', requireAuth, requireAuthority, handleDeleteOrganization);
  app.post('/api/organizations/:id/delete', requireAuth, requireAuthority, handleDeleteOrganization);

  // Supreme Vendor Admin: Update Active Tenant Brand, Plan Tier, License, Institution Profile, Nazim Credentials
  app.put('/api/tenant', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor') {
      return res.status(403).json({ error: 'Only Supreme Vendor Admin can modify licensing & SaaS plans.' });
    }
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const ip = getClientIp(req);
    const {
      brand,
      saasPlan,
      subdomain,
      licenseExpiry,
      licenseStatus,
      institutionName,
      institutionAddress,
      institutionPhone,
      institutionEmail,
      branches,
      featureOverrides,
      nazimUsername,
      nazimDisplayName,
      nazimNewPassword,
      nazimPassword,
    } = req.body as Partial<TenantConfig> & {
      nazimUsername?: string;
      nazimDisplayName?: string;
      nazimNewPassword?: string;
      nazimPassword?: string;
    };

    const nextTenantPass = (nazimNewPassword || nazimPassword || '').trim();
    if (nextTenantPass.length > 0) {
      const pwCheck = validateStrongPassword(nextTenantPass);
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.error });
      }
    }

    const prevPlan = tenant.saasPlan;
    if (subdomain && subdomain.trim()) {
      const nextSub = normalizeSubdomainHost(subdomain);
      if (db.tenants.some((t) => t.id !== tenant.id && t.subdomain.toLowerCase() === nextSub)) {
        return res.status(409).json({ error: 'Subdomain already belongs to another organization.' });
      }
      tenant.subdomain = nextSub;
    }
    if (licenseExpiry && !/^\d{4}-\d{2}-\d{2}$/.test(String(licenseExpiry))) {
      return res.status(400).json({ error: 'License expiry must use YYYY-MM-DD format.' });
    }
    if (brand) tenant.brand = brand;
    if (saasPlan) tenant.saasPlan = saasPlan as SaaSPlan;
    if (licenseExpiry) tenant.licenseExpiry = licenseExpiry;
    if (licenseStatus) tenant.licenseStatus = licenseStatus;
    if (institutionName && sanitizePlainText(institutionName, 200)) tenant.institutionName = sanitizePlainText(institutionName, 200);
    if (institutionAddress !== undefined) tenant.institutionAddress = sanitizePlainText(institutionAddress, 400);
    if (institutionPhone !== undefined) tenant.institutionPhone = sanitizePlainText(institutionPhone, 40);
    if (institutionEmail !== undefined) tenant.institutionEmail = sanitizePlainText(institutionEmail, 120);
    if (Array.isArray(branches) && branches.length > 0) {
      tenant.branches = branches.map((b) => sanitizePlainText(b, 100)).filter(Boolean);
    }
    if (featureOverrides !== undefined) {
      tenant.featureOverrides = sanitizeFeatureOverrides(featureOverrides);
    }
    if (tenant.id === 'tenant-1') db.tenant = tenant;

    const nazim = db.users.find(
      (u) => (u.tenantId || 'tenant-1') === tenantId && u.role === 'super_admin'
    );
    if (nazim) {
      if (nazimUsername && nazimUsername.trim()) {
        const nextU = sanitizePlainText(nazimUsername, 80);
        if (db.users.some((u) => u.id !== nazim.id && u.username.toLowerCase() === nextU.toLowerCase())) {
          return res.status(409).json({ error: 'Nazim username already exists.' });
        }
        nazim.username = nextU;
      }
      if (nazimDisplayName && nazimDisplayName.trim()) nazim.displayName = sanitizePlainText(nazimDisplayName, 150);
      if (nextTenantPass.length > 0) {
        nazim.passwordHash = hashSecret(nextTenantPass).hash;
        nazim.issuedPassword = nextTenantPass;
        destroySessionsByUserId(nazim.id);
      }
    } else if (nazimUsername && nazimUsername.trim() && nextTenantPass.length > 0) {
      const nextU = sanitizePlainText(nazimUsername, 80);
      if (db.users.some((u) => u.username.toLowerCase() === nextU.toLowerCase())) {
        return res.status(409).json({ error: 'Nazim username already exists.' });
      }
      db.users.push({
        id: `usr-${crypto.randomUUID().slice(0, 6)}`,
        tenantId,
        username: nextU,
        displayName: sanitizePlainText(nazimDisplayName || `${tenant.institutionName} (Nazim)`, 150),
        role: 'super_admin',
        passwordHash: hashSecret(nextTenantPass).hash,
        issuedPassword: nextTenantPass,
        branch: tenant.branches[0] || 'Main Campus',
        active: true,
      });
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'TENANT_PLAN_UPDATED',
      'Supreme Vendor',
      ip,
      `Org=${tenant.institutionName}, Brand=${tenant.brand}, Plan=${prevPlan}->${tenant.saasPlan}, Subdomain=${tenant.subdomain}, Expiry=${tenant.licenseExpiry}`,
      'Warning',
      tenantId
    );
    saveDb(db);
    res.json({ tenant, capabilities: getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides) });
  });

  // Super Admin (Nazim) / Vendor: Institution & Statutory Payroll Rules & Geofence
  app.put('/api/settings', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor' && req.authUser!.role !== 'super_admin') {
      return res.status(403).json({ error: 'Super Admin (Nazim) privileges required.' });
    }
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const ip = getClientIp(req);
    const payload = req.body as Partial<TenantConfig>;

    if (payload.institutionName) tenant.institutionName = sanitizePlainText(payload.institutionName, 200);
    if (payload.institutionAddress !== undefined) tenant.institutionAddress = sanitizePlainText(payload.institutionAddress, 400);
    if (payload.institutionPhone !== undefined) tenant.institutionPhone = sanitizePlainText(payload.institutionPhone, 40);
    if (payload.institutionEmail !== undefined) tenant.institutionEmail = sanitizePlainText(payload.institutionEmail, 120);
    if (payload.branches && Array.isArray(payload.branches)) {
      const cleanBranches = payload.branches.map((b) => sanitizePlainText(b, 100)).filter(Boolean);
      if (cleanBranches.length > 0) tenant.branches = cleanBranches;
    }
    if (payload.geofence) {
      tenant.geofence = {
        ...tenant.geofence,
        ...payload.geofence,
        label: sanitizePlainText(payload.geofence.label ?? tenant.geofence.label, 150),
      };
    }
    if (payload.payrollRules) {
      tenant.payrollRules = { ...tenant.payrollRules, ...payload.payrollRules };
    }
    if (payload.leavePolicy) {
      tenant.leavePolicy = {
        ...defaultLeavePolicy(tenant.leavePolicy),
        ...payload.leavePolicy,
        policyNotes: sanitizePlainText(
          payload.leavePolicy.policyNotes ?? tenant.leavePolicy?.policyNotes ?? '',
          500
        ),
      };
    }
    if (typeof payload.whatsappEnabled === 'boolean') {
      tenant.whatsappEnabled = payload.whatsappEnabled;
    }
    if (tenant.id === 'tenant-1') db.tenant = tenant;

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'INSTITUTION_RULES_UPDATED',
      'Settings',
      ip,
      'Updated institution profile, statutory payroll percentages, or GPS geofence rules.',
      'Info',
      tenantId
    );
    saveDb(db);
    res.json({ tenant });
  });

  // Role-based Admin / Manager Accounts
  app.post('/api/staff-accounts', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor' && req.authUser!.role !== 'super_admin') {
      return res.status(403).json({ error: 'Only Nazim or Supreme Admin can create staff portal accounts.' });
    }
    const { username, displayName, role, branch, password } = req.body as {
      username: string;
      displayName: string;
      role: 'admin' | 'manager';
      branch: string;
      password: string;
    };
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const cleanUser = sanitizePlainText(username, 80);
    if (!cleanUser || !password) {
      return res.status(400).json({ error: 'Username and strong password are required.' });
    }
    const pwCheck = validateStrongPassword(password);
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.error });
    }
    if (db.users.some((u) => u.username.toLowerCase() === cleanUser.toLowerCase())) {
      return res.status(409).json({ error: 'Username already exists.' });
    }
    const newUser = {
      id: `usr-${crypto.randomUUID().slice(0, 6)}`,
      tenantId,
      username: cleanUser,
      displayName: sanitizePlainText(displayName || cleanUser, 150),
      role: role === 'manager' ? ('manager' as const) : ('admin' as const),
      passwordHash: hashSecret(password).hash,
      branch: sanitizePlainText(branch || 'Main Campus', 100) || 'Main Campus',
      active: true,
    };
    db.users.push(newUser);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'STAFF_ACCOUNT_CREATED',
      'Settings',
      getClientIp(req),
      `Created ${newUser.role} account "${newUser.username}"`,
      'Warning',
      tenantId
    );
    saveDb(db);
    res.json({
      id: newUser.id,
      username: newUser.username,
      displayName: newUser.displayName,
      role: newUser.role,
      branch: newUser.branch,
      active: newUser.active,
    });
  });

  app.put('/api/staff-accounts/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor' && req.authUser!.role !== 'super_admin') {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const target = db.users.find(
      (u) => u.id === req.params.id && (u.tenantId || 'tenant-1') === tenantId
    );
    if (!target || target.role === 'vendor') {
      return res.status(404).json({ error: 'Account not found.' });
    }
    const { active, newPassword, displayName, role, branch } = req.body as {
      active?: boolean;
      newPassword?: string;
      displayName?: string;
      role?: 'super_admin' | 'admin' | 'manager';
      branch?: string;
    };
    const nextPw = (newPassword || '').trim();
    if (nextPw.length > 0) {
      const pwCheck = validateStrongPassword(nextPw);
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.error });
      }
    }
    if (typeof active === 'boolean') target.active = active;
    if (displayName && sanitizePlainText(displayName, 150)) target.displayName = sanitizePlainText(displayName, 150);
    if (branch && sanitizePlainText(branch, 100)) target.branch = sanitizePlainText(branch, 100);
    if (role && target.role !== 'super_admin' && (role === 'admin' || role === 'manager')) {
      target.role = role;
    }
    if (nextPw.length > 0) {
      target.passwordHash = hashSecret(nextPw).hash;
    }
    if (target.active === false || nextPw.length > 0) {
      destroySessionsByUserId(target.id);
    }
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'STAFF_ACCOUNT_UPDATED',
      'Settings',
      getClientIp(req),
      `Updated account "${target.username}" (active=${target.active}, branch=${target.branch})`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json({ ok: true });
  });

  const handleDeleteStaffAccount = (req: AuthedRequest, res: express.Response) => {
    if (req.authUser!.role !== 'vendor' && req.authUser!.role !== 'super_admin') {
      return res.status(403).json({ error: 'Only Nazim or Supreme Admin can delete staff portal accounts.' });
    }
    if (req.params.id === req.authUser!.id) {
      return res.status(400).json({ error: 'Cannot delete your own currently active account.' });
    }
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const target = db.users.find(
      (u) => u.id === req.params.id && (u.tenantId || 'tenant-1') === tenantId
    );
    if (!target || target.role === 'vendor') {
      return res.status(404).json({ error: 'Protected or non-existent staff account cannot be deleted.' });
    }
    db.users = db.users.filter((u) => u.id !== target.id);
    destroySessionsByUserId(target.id);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'STAFF_ACCOUNT_DELETED',
      'Settings',
      getClientIp(req),
      `Permanently deleted ${target.role} account "${target.username}"`,
      'Critical',
      tenantId
    );
    saveDb(db);
    res.json({ ok: true });
  };

  app.delete('/api/staff-accounts/:id', requireAuth, requireAuthority, handleDeleteStaffAccount);
  app.post('/api/staff-accounts/:id/delete', requireAuth, requireAuthority, handleDeleteStaffAccount);

  // Employees CRUD + TaleemPro CSV Import
  app.post('/api/employees', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const body = req.body as Partial<Employee>;
    if (!body.name || !body.employeeId) {
      return res.status(400).json({ error: 'Employee ID and Name are required.' });
    }
    if (
      db.employees.some(
        (e) =>
          (e.tenantId || 'tenant-1') === tenantId &&
          e.employeeId.toUpperCase() === body.employeeId!.toUpperCase()
      )
    ) {
      return res.status(409).json({ error: 'Employee ID already exists.' });
    }
    const tShifts = db.shifts.filter((s) => (s.tenantId || 'tenant-1') === tenantId);
    const emp: Employee & { tenantId?: string } = {
      id: `emp-${crypto.randomUUID().slice(0, 6)}`,
      tenantId,
      employeeId: body.employeeId.trim().toUpperCase(),
      name: sanitizePlainText(body.name, 150),
      guardianName: sanitizePlainText(body.guardianName || '', 150),
      gender: body.gender || 'Male',
      phone: sanitizePlainText(body.phone || '', 30),
      email: sanitizePlainText(body.email || '', 150),
      department: sanitizePlainText(body.department || 'General', 100) || 'General',
      designation: sanitizePlainText(body.designation || 'Staff', 120) || 'Staff',
      branch: sanitizePlainText(body.branch || tenant.branches[0] || 'Main Campus', 100),
      shiftId: body.shiftId || tShifts[0]?.id || 'shift-morning',
      monthlySalary: Number(body.monthlySalary) || 20000,
      biometricId: sanitizePlainText(body.biometricId || '', 50),
      bankName: sanitizePlainText(body.bankName || '', 120),
      accountNo: sanitizePlainText(body.accountNo || '', 60),
      ifsc: sanitizePlainText(body.ifsc || '', 20).toUpperCase(),
      pan: sanitizePlainText(body.pan || '', 20).toUpperCase(),
      uan: sanitizePlainText(body.uan || '', 30),
      academicYear: body.academicYear || '2026-2027',
      status: body.status || 'Active',
      joinedDate: body.joinedDate || formatIstDateTime().date,
      portalPin:
        (body.portalPin && body.portalPin.trim()) ||
        (body.phone || '').replace(/\D+/g, '').slice(-4) ||
        '1234',
    };
    db.employees.push(emp);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'EMPLOYEE_CREATED',
      'Employees',
      getClientIp(req),
      `Added employee ${emp.employeeId} (${emp.name})`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(emp);
  });

  app.put('/api/employees/:id', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const idx = db.employees.findIndex(
      (e) => e.id === req.params.id && (e.tenantId || 'tenant-1') === tenantId
    );
    if (idx === -1) return res.status(404).json({ error: 'Employee not found.' });
    const existing = db.employees[idx];
    const body = req.body as Partial<Employee>;
    db.employees[idx] = {
      ...existing,
      name: body.name !== undefined ? sanitizePlainText(body.name, 150) : existing.name,
      guardianName: body.guardianName !== undefined ? sanitizePlainText(body.guardianName, 150) : existing.guardianName,
      gender: body.gender || existing.gender,
      phone: body.phone !== undefined ? sanitizePlainText(body.phone, 30) : existing.phone,
      email: body.email !== undefined ? sanitizePlainText(body.email, 150) : existing.email,
      department: body.department !== undefined ? sanitizePlainText(body.department, 100) : existing.department,
      designation: body.designation !== undefined ? sanitizePlainText(body.designation, 120) : existing.designation,
      branch: body.branch !== undefined ? sanitizePlainText(body.branch, 100) : existing.branch,
      shiftId: body.shiftId !== undefined ? body.shiftId : existing.shiftId,
      monthlySalary: body.monthlySalary !== undefined ? Number(body.monthlySalary) : existing.monthlySalary,
      biometricId: body.biometricId !== undefined ? sanitizePlainText(body.biometricId, 50) : existing.biometricId,
      bankName: body.bankName !== undefined ? sanitizePlainText(body.bankName, 120) : existing.bankName,
      accountNo: body.accountNo !== undefined ? sanitizePlainText(body.accountNo, 60) : existing.accountNo,
      ifsc: body.ifsc !== undefined ? sanitizePlainText(body.ifsc, 20).toUpperCase() : existing.ifsc,
      pan: body.pan !== undefined ? sanitizePlainText(body.pan, 20).toUpperCase() : existing.pan,
      uan: body.uan !== undefined ? sanitizePlainText(body.uan, 30) : existing.uan,
      academicYear: body.academicYear !== undefined ? String(body.academicYear).trim() : existing.academicYear,
      status: body.status === 'Inactive' ? 'Inactive' : body.status === 'Active' ? 'Active' : existing.status,
      portalPin:
        body.portalPin !== undefined && String(body.portalPin).trim()
          ? String(body.portalPin).trim()
          : existing.portalPin,
      id: existing.id,
      tenantId,
    };
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'EMPLOYEE_UPDATED',
      'Employees',
      getClientIp(req),
      `Updated employee ${db.employees[idx].employeeId} (${db.employees[idx].name})`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(db.employees[idx]);
  });

  app.delete('/api/employees/:id', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const emp = db.employees.find(
      (e) => e.id === req.params.id && (e.tenantId || 'tenant-1') === tenantId
    );
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });
    db.employees = db.employees.filter((e) => e.id !== req.params.id);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'EMPLOYEE_DELETED',
      'Employees',
      getClientIp(req),
      `Removed employee ${emp.employeeId} (${emp.name})`,
      'Warning',
      tenantId
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // TaleemPro CSV Bulk Importer (Standard+)
  app.post('/api/employees/import-csv', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
    if (!caps.taleemProCsv) {
      return res.status(403).json({ error: 'TaleemPro CSV Import requires Standard Plan or higher.' });
    }
    const { csvText } = req.body as { csvText?: string };
    if (!csvText) return res.status(400).json({ error: 'CSV content is empty.' });

    const cleanedCsv = csvText.replace(/^\uFEFF/, '');
    const lines = cleanedCsv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      return res.status(400).json({ error: 'CSV must include header row and at least one data row.' });
    }

    const tShifts = db.shifts.filter((s) => (s.tenantId || 'tenant-1') === tenantId);
    const istToday = formatIstDateTime().date;
    let imported = 0;
    let updated = 0;
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      if (cols.length < 2 || !cols[0] || !cols[1]) continue;

      const [
        empId,
        name,
        guardianName,
        gender,
        phone,
        email,
        department,
        designation,
        shiftNameOrCode,
        monthlySalaryStr,
        biometricId,
        bankName,
        accountNo,
        ifsc,
        pan,
        uan,
        academicYear,
      ] = cols;

      const matchedShift =
        tShifts.find(
          (s) =>
            s.code.toLowerCase() === (shiftNameOrCode || '').toLowerCase() ||
            s.name.toLowerCase().includes((shiftNameOrCode || '').toLowerCase())
        ) || tShifts[0];

      const cleanEmpId = empId.trim().toUpperCase();
      const phoneDigits = (phone || '').replace(/\D+/g, '');
      const existingIdx = db.employees.findIndex(
        (e) => (e.tenantId || 'tenant-1') === tenantId && e.employeeId.toUpperCase() === cleanEmpId
      );
      const record: Employee & { tenantId?: string } = {
        id: existingIdx >= 0 ? db.employees[existingIdx].id : `emp-${crypto.randomUUID().slice(0, 6)}`,
        tenantId,
        employeeId: cleanEmpId,
        name: name.trim(),
        guardianName: (guardianName || '').trim(),
        gender: gender === 'Female' ? 'Female' : gender === 'Other' ? 'Other' : 'Male',
        phone: (phone || '').trim(),
        email: (email || '').trim(),
        department: (department || 'General').trim(),
        designation: (designation || 'Faculty').trim(),
        branch: existingIdx >= 0 ? db.employees[existingIdx].branch : (tenant.branches[0] || 'Main Campus'),
        shiftId: matchedShift?.id || 'shift-morning',
        monthlySalary: Number(monthlySalaryStr) || 25000,
        biometricId: (biometricId || '').trim(),
        bankName: (bankName || '').trim(),
        accountNo: (accountNo || '').trim(),
        ifsc: (ifsc || '').trim().toUpperCase(),
        pan: (pan || '').trim().toUpperCase(),
        uan: (uan || '').trim(),
        academicYear: (academicYear || '2026-2027').trim(),
        status: existingIdx >= 0 ? db.employees[existingIdx].status : 'Active',
        joinedDate: existingIdx >= 0 ? db.employees[existingIdx].joinedDate : istToday,
        portalPin:
          existingIdx >= 0
            ? db.employees[existingIdx].portalPin
            : (phoneDigits ? phoneDigits.slice(-4) : '1234'),
      };

      if (existingIdx >= 0) {
        db.employees[existingIdx] = record;
        updated++;
      } else {
        db.employees.push(record);
        imported++;
      }
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'TALEEMPRO_CSV_IMPORT',
      'Employees',
      getClientIp(req),
      `Imported ${imported} new and updated ${updated} existing staff records via TaleemPro CSV`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json({
      imported,
      updated,
      employees: db.employees.filter((e) => (e.tenantId || 'tenant-1') === tenantId),
    });
  });

  // Shifts CRUD
  app.post('/api/shifts', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const s = req.body as Partial<Shift>;
    if (!s.name || !s.startTime || !s.endTime) {
      return res.status(400).json({ error: 'Shift name, start time, and end time are required.' });
    }
    const newShift: Shift & { tenantId?: string } = {
      id: `shift-${crypto.randomUUID().slice(0, 6)}`,
      tenantId,
      name: s.name.trim(),
      code: (s.code || s.name.slice(0, 3).toUpperCase() + '-01').trim(),
      startTime: s.startTime,
      endTime: s.endTime,
      graceMinutes: Number(s.graceMinutes ?? tenant.payrollRules.lateGraceMinutes ?? 10),
      breakMinutes: Number(s.breakMinutes ?? 30),
      halfDayHours: Number(s.halfDayHours ?? 4),
      fullDayHours: Number(s.fullDayHours ?? 8),
      branch: s.branch || tenant.branches[0] || 'Main Campus',
    };
    db.shifts.push(newShift);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'SHIFT_CREATED',
      'Shifts',
      getClientIp(req),
      `Created shift ${newShift.name} (${newShift.startTime}-${newShift.endTime})`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(newShift);
  });

  app.put('/api/shifts/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const idx = db.shifts.findIndex(
      (s) => s.id === req.params.id && (s.tenantId || 'tenant-1') === tenantId
    );
    if (idx === -1) return res.status(404).json({ error: 'Shift not found.' });
    const cur = db.shifts[idx];
    const body = req.body as Partial<Shift>;
    db.shifts[idx] = {
      ...cur,
      name: body.name !== undefined ? String(body.name).trim() : cur.name,
      code: body.code !== undefined ? String(body.code).trim() : cur.code,
      startTime: body.startTime !== undefined ? body.startTime : cur.startTime,
      endTime: body.endTime !== undefined ? body.endTime : cur.endTime,
      graceMinutes: body.graceMinutes !== undefined ? Number(body.graceMinutes) : cur.graceMinutes,
      breakMinutes: body.breakMinutes !== undefined ? Number(body.breakMinutes) : cur.breakMinutes,
      halfDayHours: body.halfDayHours !== undefined ? Number(body.halfDayHours) : cur.halfDayHours,
      fullDayHours: body.fullDayHours !== undefined ? Number(body.fullDayHours) : cur.fullDayHours,
      branch: body.branch !== undefined ? body.branch : cur.branch,
      id: cur.id,
      tenantId,
    };
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'SHIFT_UPDATED',
      'Shifts',
      getClientIp(req),
      `Updated shift ${db.shifts[idx].name} (${db.shifts[idx].startTime}-${db.shifts[idx].endTime})`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(db.shifts[idx]);
  });

  app.delete('/api/shifts/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    db.shifts = db.shifts.filter(
      (s) => !(s.id === req.params.id && (s.tenantId || 'tenant-1') === tenantId)
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // Attendance: Manual entry
  app.post('/api/attendance/manual', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const { employeeId, date, signIn, signOut, status } = req.body as {
      employeeId: string;
      date: string;
      signIn: string | null;
      signOut: string | null;
      status?: AttendanceRecord['status'];
    };
    const emp = db.employees.find(
      (e) => (e.tenantId || 'tenant-1') === tenantId && e.employeeId === employeeId
    );
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });
    const shift = db.shifts.find((s) => s.id === emp.shiftId);
    const metrics = computeAttendanceMetrics(
      signIn,
      signOut,
      shift,
      shift?.breakMinutes || 0,
      tenant.payrollRules.lateGraceMinutes
    );

    const existingIdx = db.attendance.findIndex(
      (a) => (a.tenantId || 'tenant-1') === tenantId && a.employeeId === employeeId && a.date === date
    );
    const record: AttendanceRecord & { tenantId?: string } = {
      id: existingIdx >= 0 ? db.attendance[existingIdx].id : `att-${crypto.randomUUID().slice(0, 6)}`,
      tenantId,
      employeeId: emp.employeeId,
      employeeName: emp.name,
      biometricId: emp.biometricId,
      branch: emp.branch,
      date,
      shiftId: emp.shiftId,
      signIn: status === 'Absent' || status === 'On Leave' ? null : signIn,
      signOut: status === 'Absent' || status === 'On Leave' ? null : signOut,
      breakMinutes: shift?.breakMinutes || 0,
      workingMinutes: status === 'Absent' || status === 'On Leave' ? 0 : metrics.workingMinutes,
      lateMinutes: status === 'Absent' || status === 'On Leave' ? 0 : metrics.lateMinutes,
      overtimeMinutes: status === 'Absent' || status === 'On Leave' ? 0 : metrics.overtimeMinutes,
      status: status || metrics.status,
      source: 'Manual',
    };
    if (existingIdx >= 0) db.attendance[existingIdx] = record;
    else db.attendance.unshift(record);

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'MANUAL_ATTENDANCE_LOGGED',
      'Attendance',
      getClientIp(req),
      `Marked ${emp.employeeId} as ${record.status} on ${date}`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(record);
  });

  // Attendance Corrections with Audit Log (Standard+)
  app.post('/api/attendance/correction', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
    if (!caps.attendanceCorrections) {
      return res.status(403).json({ error: 'Attendance corrections require Standard Plan or higher.' });
    }
    const { attendanceId, newSignIn, newSignOut, reason } = req.body as {
      attendanceId: string;
      newSignIn: string | null;
      newSignOut: string | null;
      reason: string;
    };
    const cleanReason = sanitizePlainText(reason, 400);
    const att = db.attendance.find(
      (a) => a.id === attendanceId && (a.tenantId || 'tenant-1') === tenantId
    );
    if (!att) return res.status(404).json({ error: 'Attendance record not found.' });
    if (!cleanReason || cleanReason.length < 3) {
      return res.status(400).json({ error: 'Correction reason is required for audit compliance.' });
    }

    const shift = db.shifts.find((s) => s.id === att.shiftId);
    const metrics = computeAttendanceMetrics(
      newSignIn,
      newSignOut,
      shift,
      att.breakMinutes,
      tenant.payrollRules.lateGraceMinutes
    );

    const correction = {
      id: `cor-${crypto.randomUUID().slice(0, 6)}`,
      tenantId,
      attendanceId: att.id,
      employeeId: att.employeeId,
      employeeName: att.employeeName,
      date: att.date,
      oldSignIn: att.signIn,
      oldSignOut: att.signOut,
      newSignIn,
      newSignOut,
      reason: cleanReason,
      correctedBy: req.authUser!.username,
      correctedAt: new Date().toISOString(),
    };
    db.corrections.unshift(correction);

    att.signIn = newSignIn;
    att.signOut = newSignOut;
    att.workingMinutes = metrics.workingMinutes;
    att.lateMinutes = metrics.lateMinutes;
    att.overtimeMinutes = metrics.overtimeMinutes;
    att.status = metrics.status;

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'ATTENDANCE_CORRECTED',
      'Attendance',
      getClientIp(req),
      `Corrected ${att.employeeId} (${att.date}): ${correction.oldSignIn || '--'}-${correction.oldSignOut || '--'} -> ${newSignIn || '--'}-${newSignOut || '--'} | Reason: ${cleanReason}`,
      'Warning',
      tenantId
    );
    saveDb(db);
    res.json({ attendance: att, correction });
  });

  // GPS Geofenced Self Check-In/Out & Break Timer (Premium)
  app.post('/api/attendance/gps-checkin', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
    if (!caps.gpsGeofencedSelfCheckIn) {
      return res.status(403).json({ error: 'GPS Geofenced Self Check-In requires Premium Plan.' });
    }

    const empId = req.authUser!.employeeId;
    if (!empId) return res.status(403).json({ error: 'Employee profile required.' });
    const emp = db.employees.find(
      (e) => (e.tenantId || 'tenant-1') === tenantId && e.employeeId === empId
    );
    if (!emp) return res.status(404).json({ error: 'Employee record not found.' });

    const { action, latitude, longitude } = req.body as {
      action: 'checkin' | 'checkout' | 'break_start' | 'break_end';
      latitude?: number;
      longitude?: number;
    };

    const geo = tenant.geofence;
    let distanceMeters = 0;
    if (geo.enabled && (action === 'checkin' || action === 'checkout')) {
      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        return res.status(400).json({ error: 'GPS coordinates are required for campus geofence verification.' });
      }
      distanceMeters = calculateDistanceMeters(latitude, longitude, geo.latitude, geo.longitude);
      if (distanceMeters > geo.radiusMeters) {
        return res.status(403).json({
          error: `Outside campus geofence (${distanceMeters}m away; allowed radius is ${geo.radiusMeters}m).`,
          distanceMeters,
          allowedMeters: geo.radiusMeters,
        });
      }
    }

    const now = new Date();
    const { date: todayStr, time: nowHHMM } = formatIstDateTime(now);
    const shift = db.shifts.find((s) => s.id === emp.shiftId);

    let att = db.attendance.find(
      (a) => (a.tenantId || 'tenant-1') === tenantId && a.employeeId === emp.employeeId && a.date === todayStr
    );

    if (action === 'checkin') {
      if (att && att.signIn) {
        return res.status(400).json({ error: 'You have already checked in today.' });
      }
      const metrics = computeAttendanceMetrics(
        nowHHMM,
        null,
        shift,
        0,
        tenant.payrollRules.lateGraceMinutes
      );
      att = {
        id: att ? att.id : `att-${crypto.randomUUID().slice(0, 6)}`,
        tenantId,
        employeeId: emp.employeeId,
        employeeName: emp.name,
        biometricId: emp.biometricId,
        branch: emp.branch,
        date: todayStr,
        shiftId: emp.shiftId,
        signIn: nowHHMM,
        signOut: null,
        breakMinutes: 0,
        breakActiveSince: null,
        workingMinutes: 0,
        lateMinutes: metrics.lateMinutes,
        overtimeMinutes: 0,
        status: metrics.status,
        source: 'GPS Mobile',
        gpsCoordinates: {
          lat: latitude ?? geo.latitude,
          lng: longitude ?? geo.longitude,
          distanceMeters,
        },
        rawPunches: [nowHHMM],
      };
      if (!db.attendance.some((a) => a.id === att!.id)) {
        db.attendance.unshift(att);
      } else {
        const idx = db.attendance.findIndex((a) => a.id === att!.id);
        db.attendance[idx] = att;
      }
    } else if (action === 'break_start') {
      if (!att || !att.signIn) return res.status(400).json({ error: 'Check in first before starting break.' });
      if (att.breakActiveSince) return res.status(400).json({ error: 'Break is already active.' });
      att.breakActiveSince = now.toISOString();
    } else if (action === 'break_end') {
      if (!att || !att.breakActiveSince) return res.status(400).json({ error: 'No active break found.' });
      const diffMins = Math.max(
        1,
        Math.round((now.getTime() - new Date(att.breakActiveSince).getTime()) / 60000)
      );
      att.breakMinutes = (att.breakMinutes || 0) + diffMins;
      att.breakActiveSince = null;
    } else if (action === 'checkout') {
      if (!att || !att.signIn) return res.status(400).json({ error: 'Check in first before checking out.' });
      if (att.breakActiveSince) {
        const diffMins = Math.max(
          1,
          Math.round((now.getTime() - new Date(att.breakActiveSince).getTime()) / 60000)
        );
        att.breakMinutes = (att.breakMinutes || 0) + diffMins;
        att.breakActiveSince = null;
      }
      att.signOut = nowHHMM;
      const metrics = computeAttendanceMetrics(
        att.signIn,
        att.signOut,
        shift,
        att.breakMinutes,
        tenant.payrollRules.lateGraceMinutes
      );
      att.workingMinutes = metrics.workingMinutes;
      att.lateMinutes = metrics.lateMinutes;
      att.overtimeMinutes = metrics.overtimeMinutes;
      att.status = metrics.status;
      att.rawPunches = [...(att.rawPunches || [att.signIn]), nowHHMM];
    }

    appendAuditLog(
      db,
      emp.employeeId,
      'employee',
      `GPS_${action.toUpperCase()}`,
      'SelfService',
      getClientIp(req),
      `GPS ${action} for ${emp.name} at ${nowHHMM} (${distanceMeters}m from geofence center)`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json({ attendance: att, distanceMeters });
  });

  // Leave Requests (Standard+)
  app.post('/api/leaves', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.portal === 'user' && req.authUser!.role === 'super_admin') {
      return res.status(403).json({
        error: 'Super Admin (Nazim) is restricted to organization governance & setup. Delegate daily operations to Admin or Manager accounts.',
        code: 'GOVERNANCE_ROLE_ONLY',
      });
    }
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
    if (!caps.leaveManagement) {
      return res.status(403).json({ error: 'Leave Management requires Standard Plan or higher.' });
    }
    const { employeeId, leaveType, fromDate, toDate, reason, status: initialStatus } = req.body as {
      employeeId?: string;
      leaveType: LeaveRequest['leaveType'];
      fromDate: string;
      toDate: string;
      reason: string;
      status?: LeaveRequest['status'];
    };
    const targetEmpId = req.authUser!.portal === 'login' ? req.authUser!.employeeId! : employeeId;
    const emp = db.employees.find(
      (e) => (e.tenantId || 'tenant-1') === tenantId && e.employeeId === targetEmpId
    );
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });

    if (!fromDate || !toDate) {
      return res.status(400).json({ error: 'From date and To date are required.' });
    }
    if (toDate < fromDate) {
      return res.status(400).json({ error: 'To date cannot be earlier than From date.' });
    }
    const d1 = new Date(`${fromDate}T00:00:00Z`);
    const d2 = new Date(`${toDate}T00:00:00Z`);
    const days = Math.max(1, Math.round((d2.getTime() - d1.getTime()) / 86400000) + 1);

    const status =
      req.authUser!.portal === 'user' && initialStatus === 'Approved' ? 'Approved' : 'Pending';

    const reqObj: LeaveRequest & { tenantId?: string } = {
      id: `lv-${crypto.randomUUID().slice(0, 6)}`,
      tenantId,
      employeeId: emp.employeeId,
      employeeName: emp.name,
      department: emp.department,
      leaveType: leaveType || 'Casual',
      fromDate,
      toDate,
      days,
      reason: sanitizePlainText(reason || '', 500),
      status,
      appliedAt: new Date().toISOString(),
      reviewedBy: status === 'Approved' ? req.authUser!.username : undefined,
      reviewedAt: status === 'Approved' ? new Date().toISOString() : undefined,
    };
    db.leaves.unshift(reqObj);
    if (status === 'Approved') {
      syncApprovedLeaveToAttendance(db, tenantId, emp, fromDate, toDate);
    }
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'LEAVE_APPLIED',
      'Leaves',
      getClientIp(req),
      `${emp.name} recorded for ${days} day(s) ${reqObj.leaveType} leave (${status})`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(reqObj);
  });

  app.put('/api/leaves/:id', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const lv = db.leaves.find(
      (l) => l.id === req.params.id && (l.tenantId || 'tenant-1') === tenantId
    );
    if (!lv) return res.status(404).json({ error: 'Leave request not found.' });
    const { status } = req.body as { status: 'Approved' | 'Rejected' };
    lv.status = status;
    lv.reviewedBy = req.authUser!.username;
    lv.reviewedAt = new Date().toISOString();

    if (status === 'Approved') {
      const emp = db.employees.find(
        (e) => (e.tenantId || 'tenant-1') === tenantId && e.employeeId === lv.employeeId
      );
      if (emp) {
        syncApprovedLeaveToAttendance(db, tenantId, emp, lv.fromDate, lv.toDate);
      }
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      `LEAVE_${status.toUpperCase()}`,
      'Leaves',
      getClientIp(req),
      `${status} leave request for ${lv.employeeName} (${lv.fromDate} to ${lv.toDate})`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(lv);
  });

  app.delete('/api/leaves/:id', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const lv = db.leaves.find(
      (l) => l.id === req.params.id && (l.tenantId || 'tenant-1') === tenantId
    );
    if (!lv) return res.status(404).json({ error: 'Leave request not found.' });
    db.leaves = db.leaves.filter((l) => l.id !== req.params.id);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'LEAVE_DELETED',
      'Leaves',
      getClientIp(req),
      `Deleted leave record for ${lv.employeeName} (${lv.fromDate} to ${lv.toDate})`,
      'Warning',
      tenantId
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // Daily Work Reports (Premium)
  app.post('/api/work-reports', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.portal === 'user' && req.authUser!.role === 'super_admin') {
      return res.status(403).json({
        error: 'Super Admin (Nazim) is restricted to organization governance & setup. Delegate daily operations to Admin or Manager accounts.',
        code: 'GOVERNANCE_ROLE_ONLY',
      });
    }
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
    if (!caps.dailyWorkReports) {
      return res.status(403).json({ error: 'Daily Work Reports require Premium Plan.' });
    }
    const empId = req.authUser!.employeeId || (req.body.employeeId as string);
    const emp = db.employees.find(
      (e) => (e.tenantId || 'tenant-1') === tenantId && e.employeeId === empId
    );
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });

    const { date, summary, tasksCompleted, hoursSpent } = req.body as Partial<WorkReport>;
    const report: WorkReport & { tenantId?: string } = {
      id: `wr-${crypto.randomUUID().slice(0, 6)}`,
      tenantId,
      employeeId: emp.employeeId,
      employeeName: emp.name,
      department: emp.department,
      date: date || formatIstDateTime().date,
      summary: sanitizePlainText(summary || '', 1000),
      tasksCompleted: sanitizePlainText(tasksCompleted || '', 1000),
      hoursSpent: Number(hoursSpent || 7),
      submittedAt: new Date().toISOString(),
    };
    db.workReports.unshift(report);
    saveDb(db);
    res.json(report);
  });

  // Biometric Devices & Mapping (Advance+)
  app.post('/api/biometric/devices', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
    if (!caps.biometricIntegration) {
      return res.status(403).json({ error: 'Biometric Integration requires Advance Plan or higher.' });
    }
    const body = req.body as Partial<BiometricDevice>;
    if (!body.deviceName || !body.serialNumber) {
      return res.status(400).json({ error: 'Device name and serial number are required.' });
    }
    const dev: BiometricDevice & { tenantId?: string } = {
      id: `dev-${crypto.randomUUID().slice(0, 6)}`,
      tenantId,
      deviceName: sanitizePlainText(body.deviceName, 150),
      serialNumber: sanitizePlainText(body.serialNumber, 80).toUpperCase(),
      brand: body.brand || 'eSSL',
      model: sanitizePlainText(body.model || 'Cloud Terminal', 80),
      branch: sanitizePlainText(body.branch || tenant.branches[0] || 'Main Campus', 100),
      location: sanitizePlainText(body.location || 'Main Entrance', 120),
      pushToken: `te_bio_${crypto.randomBytes(6).toString('hex')}`,
      lastSyncAt: null,
      status: 'Online',
      totalPunchesSynced: 0,
    };
    db.devices.push(dev);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'BIOMETRIC_DEVICE_ADDED',
      'Biometric',
      getClientIp(req),
      `Registered ${dev.brand} ${dev.model} (${dev.serialNumber}) at ${dev.branch}`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(dev);
  });

  app.put('/api/biometric/devices/:id', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const idx = db.devices.findIndex(
      (d) => d.id === req.params.id && (d.tenantId || 'tenant-1') === tenantId
    );
    if (idx === -1) return res.status(404).json({ error: 'Biometric device not found.' });
    const cur = db.devices[idx];
    const body = req.body as Partial<BiometricDevice>;
    const nextStatus =
      body.status === 'Disabled'
        ? 'Disabled'
        : body.status === 'Offline'
          ? 'Offline'
          : body.status === 'Online'
            ? 'Online'
            : cur.status;
    db.devices[idx] = {
      ...cur,
      deviceName: body.deviceName !== undefined ? sanitizePlainText(body.deviceName, 150) : cur.deviceName,
      serialNumber:
        body.serialNumber !== undefined ? sanitizePlainText(body.serialNumber, 80).toUpperCase() : cur.serialNumber,
      brand: body.brand || cur.brand,
      model: body.model !== undefined ? sanitizePlainText(body.model, 80) : cur.model,
      branch: body.branch !== undefined ? sanitizePlainText(body.branch, 100) : cur.branch,
      location: body.location !== undefined ? sanitizePlainText(body.location, 120) : cur.location,
      status: nextStatus,
      id: cur.id,
      tenantId,
    };
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'BIOMETRIC_DEVICE_UPDATED',
      'Biometric',
      getClientIp(req),
      `Updated biometric device ${db.devices[idx].deviceName} (${db.devices[idx].serialNumber}, status=${nextStatus})`,
      nextStatus === 'Disabled' ? 'Warning' : 'Info',
      tenantId
    );
    saveDb(db);
    res.json(db.devices[idx]);
  });

  app.delete('/api/biometric/devices/:id', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    db.devices = db.devices.filter(
      (d) => !(d.id === req.params.id && (d.tenantId || 'tenant-1') === tenantId)
    );
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/biometric/map-employee', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const { employeeId, biometricId } = req.body as { employeeId: string; biometricId: string };
    const emp = db.employees.find(
      (e) => (e.tenantId || 'tenant-1') === tenantId && e.employeeId === employeeId
    );
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });
    emp.biometricId = sanitizePlainText(biometricId || '', 50);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'BIOMETRIC_ID_MAPPED',
      'Biometric',
      getClientIp(req),
      `Mapped ${emp.employeeId} (${emp.name}) -> Machine Biometric ID ${emp.biometricId}`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(emp);
  });

  // Method A: Universal Punch Log Importer (.csv, .txt, .dat)
  app.post('/api/biometric/import', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
    if (!caps.biometricIntegration) {
      return res.status(403).json({ error: 'Biometric Punch Log Importer requires Advance Plan or higher.' });
    }
    const { rawLogText, deviceSerial } = req.body as { rawLogText?: string; deviceSerial?: string };
    if (!rawLogText) return res.status(400).json({ error: 'No punch log data provided.' });

    const matchedDev = deviceSerial
      ? db.devices.find(
          (d) => (d.tenantId || 'tenant-1') === tenantId && d.serialNumber === deviceSerial
        )
      : undefined;
    if (matchedDev && (matchedDev.status === 'Disabled' || matchedDev.status === 'Offline')) {
      return res.status(403).json({
        error: `Biometric device ${matchedDev.serialNumber} is currently ${matchedDev.status}. Activate the device before importing punches.`,
        code: 'DEVICE_DISABLED',
      });
    }

    const punches = parseUniversalPunchLines(rawLogText);
    if (punches.length === 0) {
      return res.status(400).json({
        error: 'Could not detect valid punches. Expected format: BiometricID, YYYY-MM-DD, HH:MM (CSV/TXT/DAT).',
      });
    }

    const grouped = new Map<string, string[]>();
    for (const p of punches) {
      const key = `${p.biometricId}::${p.date}`;
      const list = grouped.get(key) || [];
      list.push(p.time);
      grouped.set(key, list);
    }

    let matchedRecords = 0;
    const unmatchedIds: string[] = [];

    for (const [key, times] of grouped.entries()) {
      const [bioId, date] = key.split('::');
      const emp = db.employees.find(
        (e) =>
          (e.tenantId || 'tenant-1') === tenantId &&
          (e.biometricId === bioId || e.employeeId.toUpperCase() === bioId.toUpperCase())
      );
      if (!emp) {
        if (!unmatchedIds.includes(bioId)) unmatchedIds.push(bioId);
        continue;
      }

      const sorted = [...new Set(times)].sort();
      const signIn = sorted[0];
      const signOut = sorted.length > 1 ? sorted[sorted.length - 1] : null;
      const shift = db.shifts.find((s) => s.id === emp.shiftId);
      const metrics = computeAttendanceMetrics(
        signIn,
        signOut,
        shift,
        shift?.breakMinutes || 0,
        tenant.payrollRules.lateGraceMinutes
      );

      const existingIdx = db.attendance.findIndex(
        (a) => (a.tenantId || 'tenant-1') === tenantId && a.employeeId === emp.employeeId && a.date === date
      );
      const rec: AttendanceRecord & { tenantId?: string } = {
        id: existingIdx >= 0 ? db.attendance[existingIdx].id : `att-${crypto.randomUUID().slice(0, 6)}`,
        tenantId,
        employeeId: emp.employeeId,
        employeeName: emp.name,
        biometricId: emp.biometricId,
        branch: emp.branch,
        date,
        shiftId: emp.shiftId,
        signIn,
        signOut,
        breakMinutes: shift?.breakMinutes || 0,
        workingMinutes: metrics.workingMinutes,
        lateMinutes: metrics.lateMinutes,
        overtimeMinutes: metrics.overtimeMinutes,
        status: metrics.status,
        source: 'Biometric USB',
        deviceSerial: deviceSerial || 'USB-IMPORT',
        rawPunches: sorted,
      };
      if (existingIdx >= 0) db.attendance[existingIdx] = rec;
      else db.attendance.unshift(rec);
      matchedRecords++;
    }

    if (matchedDev) {
      matchedDev.lastSyncAt = new Date().toISOString();
      matchedDev.totalPunchesSynced += punches.length;
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'BIOMETRIC_USB_IMPORT',
      'Biometric',
      getClientIp(req),
      `Imported ${punches.length} raw punches -> ${matchedRecords} attendance records updated`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json({
      totalPunchesParsed: punches.length,
      matchedRecords,
      unmatchedIds,
      attendance: db.attendance.filter((a) => (a.tenantId || 'tenant-1') === tenantId),
    });
  });

  // Method B: Live Cloud Push Webhook (/api/biometric_push.php)
  app.post('/api/biometric_push.php', (req, res) => {
    const db = getDb();
    const { serialNumber, pushToken, biometricId, timestamp } = req.body as {
      serialNumber?: string;
      pushToken?: string;
      biometricId?: string;
      timestamp?: string;
    };

    const headerToken = (req.headers['x-device-token'] as string | undefined) || pushToken;
    const device = db.devices.find(
      (d) =>
        (serialNumber && d.serialNumber === serialNumber) ||
        (headerToken && d.pushToken === headerToken)
    );

    if (!device || (headerToken && device.pushToken !== headerToken)) {
      return res.status(401).json({ error: 'Invalid Biometric Device Serial or Push Token.' });
    }

    if (device.status === 'Disabled' || device.status === 'Offline') {
      return res.status(403).json({
        error: `Biometric device ${device.serialNumber} is ${device.status}. Incoming punches are blocked until reactivated.`,
        code: 'DEVICE_DISABLED',
      });
    }

    const tenantId = device.tenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    if (tenant.licenseStatus === 'On Hold' || tenant.licenseStatus === 'Suspended') {
      return res.status(403).json({
        error: `Subscription ${tenant.licenseStatus}: Biometric sync paused for "${tenant.institutionName}".`,
        code: 'SUBSCRIPTION_HOLD',
      });
    }
    const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
    if (!caps.biometricIntegration) {
      return res.status(403).json({ error: 'Biometric Cloud Push API requires Advance Plan or higher.' });
    }

    const cleanBioId = String(biometricId || '').trim();
    const emp = db.employees.find(
      (e) =>
        (e.tenantId || 'tenant-1') === tenantId &&
        e.biometricId === cleanBioId &&
        e.status === 'Active'
    );
    if (!emp) {
      return res.status(404).json({ error: `No active employee mapped to Biometric ID "${cleanBioId}".` });
    }

    const { date: dateStr, time: timeStr } = formatIstDateTime(timestamp);

    const shift = db.shifts.find((s) => s.id === emp.shiftId);
    const existingIdx = db.attendance.findIndex(
      (a) => (a.tenantId || 'tenant-1') === tenantId && a.employeeId === emp.employeeId && a.date === dateStr
    );

    let record: AttendanceRecord & { tenantId?: string };
    if (existingIdx >= 0) {
      const existing = db.attendance[existingIdx];
      const punches = [
        ...new Set([...(existing.rawPunches || []), ...(existing.signIn ? [existing.signIn] : []), timeStr]),
      ].sort();
      const signIn = punches[0];
      const signOut = punches.length > 1 ? punches[punches.length - 1] : null;
      const metrics = computeAttendanceMetrics(
        signIn,
        signOut,
        shift,
        existing.breakMinutes || 0,
        tenant.payrollRules.lateGraceMinutes
      );
      record = {
        ...existing,
        signIn,
        signOut,
        workingMinutes: metrics.workingMinutes,
        lateMinutes: metrics.lateMinutes,
        overtimeMinutes: metrics.overtimeMinutes,
        status: metrics.status,
        source: 'Biometric Cloud',
        deviceSerial: device.serialNumber,
        rawPunches: punches,
      };
      db.attendance[existingIdx] = record;
    } else {
      const metrics = computeAttendanceMetrics(
        timeStr,
        null,
        shift,
        shift?.breakMinutes || 0,
        tenant.payrollRules.lateGraceMinutes
      );
      record = {
        id: `att-${crypto.randomUUID().slice(0, 6)}`,
        tenantId,
        employeeId: emp.employeeId,
        employeeName: emp.name,
        biometricId: emp.biometricId,
        branch: emp.branch,
        date: dateStr,
        shiftId: emp.shiftId,
        signIn: timeStr,
        signOut: null,
        breakMinutes: shift?.breakMinutes || 0,
        workingMinutes: 0,
        lateMinutes: metrics.lateMinutes,
        overtimeMinutes: 0,
        status: metrics.status,
        source: 'Biometric Cloud',
        deviceSerial: device.serialNumber,
        rawPunches: [timeStr],
      };
      db.attendance.unshift(record);
    }

    device.lastSyncAt = new Date().toISOString();
    device.totalPunchesSynced += 1;

    appendAuditLog(
      db,
      device.serialNumber,
      'biometric_device',
      'BIOMETRIC_CLOUD_PUSH',
      'Biometric',
      getClientIp(req),
      `Live punch for ${emp.name} (BioID ${cleanBioId}) at ${dateStr} ${timeStr} via ${device.brand} ${device.model}`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json({ ok: true, device, attendance: record });
  });

  // Payroll Calculation & Workflow
  app.post('/api/payroll/generate', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const tenant = getTenantById(db, tenantId);
    const { month, academicYear } = req.body as { month: string; academicYear?: string };
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: 'Valid YYYY-MM month is required.' });
    }
    const existingIdx = db.payrollRuns.findIndex(
      (p) => (p.tenantId || 'tenant-1') === tenantId && p.month === month
    );
    if (existingIdx >= 0 && db.payrollRuns[existingIdx].status === 'Approved') {
      return res.status(400).json({ error: `Payroll for ${month} is already Approved and locked.` });
    }
    const existingItems = existingIdx >= 0 ? db.payrollRuns[existingIdx].items : undefined;
    const tEmps = db.employees.filter((e) => (e.tenantId || 'tenant-1') === tenantId);
    const tAtt = db.attendance.filter((a) => (a.tenantId || 'tenant-1') === tenantId);
    const tLeaves = db.leaves.filter((l) => (l.tenantId || 'tenant-1') === tenantId);

    const run = buildPayrollRunObject(
      month,
      academicYear || '2026-2027',
      tEmps,
      tAtt,
      tLeaves,
      tenant,
      req.authUser!.username,
      'Draft',
      existingItems
    );
    if (existingIdx >= 0) db.payrollRuns[existingIdx] = run;
    else db.payrollRuns.unshift(run);

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'PAYROLL_CALCULATED',
      'Payroll',
      getClientIp(req),
      `Calculated payroll run for ${month} (${run.items.length} employees, Net: ₹${run.totalNetPayable})`,
      'Info',
      tenantId
    );
    saveDb(db);
    res.json(run);
  });

  app.put('/api/payroll/:id/item', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const run = db.payrollRuns.find(
      (r) => r.id === req.params.id && (r.tenantId || 'tenant-1') === tenantId
    );
    if (!run) return res.status(404).json({ error: 'Payroll run not found.' });
    if (run.status === 'Approved') {
      return res.status(400).json({ error: 'Cannot edit an Approved payroll run.' });
    }
    const { employeeId, bonusAllowance, advanceLoanDeduction } = req.body as {
      employeeId: string;
      bonusAllowance: number;
      advanceLoanDeduction: number;
    };
    const item = run.items.find((i) => i.employeeId === employeeId);
    if (!item) return res.status(404).json({ error: 'Employee line item not found.' });

    item.bonusAllowance = Math.max(0, Number(bonusAllowance) || 0);
    item.advanceLoanDeduction = Math.max(0, Number(advanceLoanDeduction) || 0);
    item.grossEarnings = item.earnedBasic + item.overtimePay + item.bonusAllowance;
    item.totalDeductions =
      item.lateFineDeduction +
      item.advanceLoanDeduction +
      item.pfDeduction +
      item.esicDeduction +
      item.professionalTax +
      item.tdsDeduction;
    item.netPayable = Math.max(0, item.grossEarnings - item.totalDeductions);

    run.totalGross = run.items.reduce((s, i) => s + i.grossEarnings, 0);
    run.totalDeductions = run.items.reduce((s, i) => s + i.totalDeductions, 0);
    run.totalNetPayable = run.items.reduce((s, i) => s + i.netPayable, 0);

    saveDb(db);
    res.json(run);
  });

  app.put('/api/payroll/:id/status', requireAuth, requireOperationalRole, (req: AuthedRequest, res) => {
    const db = getDb();
    const tenantId = req.activeTenantId || 'tenant-1';
    const run = db.payrollRuns.find(
      (r) => r.id === req.params.id && (r.tenantId || 'tenant-1') === tenantId
    );
    if (!run) return res.status(404).json({ error: 'Payroll run not found.' });
    const { status } = req.body as { status: PayrollRun['status'] };
    if (
      run.status === 'Approved' &&
      status === 'Draft' &&
      req.authUser!.role !== 'vendor' &&
      req.authUser!.role !== 'super_admin'
    ) {
      return res.status(403).json({ error: 'Only Nazim or Supreme Admin can reopen Approved payroll.' });
    }
    run.status = status;
    if (status === 'Reviewed') run.reviewedBy = req.authUser!.username;
    if (status === 'Approved') {
      run.approvedBy = req.authUser!.username;
      run.approvedAt = new Date().toISOString();
    }
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      `PAYROLL_${status.toUpperCase()}`,
      'Payroll',
      getClientIp(req),
      `Payroll run ${run.month} transitioned to ${status} (Net ₹${run.totalNetPayable})`,
      status === 'Approved' ? 'Warning' : 'Info',
      tenantId
    );
    saveDb(db);
    res.json(run);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not built yet.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Techno StaffPay ERP server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
