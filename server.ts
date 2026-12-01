import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import {
  appendAuditLog,
  buildPayrollRunObject,
  computeAttendanceMetrics,
  getDb,
  saveDb,
} from './src/server/store';
import {
  clearFailedAttempts,
  createSession,
  destroySession,
  getClientIp,
  getLockoutStatus,
  getSession,
  hashSecret,
  recordFailedAttempt,
  unsanitizeCsvValue,
  verifySecret,
} from './src/server/security';
import { getPlanCapabilities } from './src/utils/planMatrix';
import { calculateDistanceMeters } from './src/utils/security';
import type {
  AttendanceRecord,
  AuthUser,
  BiometricDevice,
  Employee,
  LeaveRequest,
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
  if (typeof xToken === 'string') return xToken.trim();
  return undefined;
}

interface AuthedRequest extends express.Request {
  authUser?: AuthUser;
  sessionToken?: string;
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
  next();
}

function requireAuthority(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  if (!req.authUser || req.authUser.portal !== 'user') {
    return res.status(403).json({ error: 'Authorities portal access required.' });
  }
  next();
}

function parseUniversalPunchLines(rawText: string): Array<{ biometricId: string; date: string; time: string }> {
  const results: Array<{ biometricId: string; date: string; time: string }> = [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  for (const line of lines) {
    // Skip header lines
    if (/^(biometric|emp|user|id|pin|enroll)/i.test(line) && /(date|time|punch)/i.test(line)) {
      continue;
    }

    // Support CSV, TSV, DAT (tab or multi-space separated)
    const parts = line.includes(',')
      ? line.split(',').map((s) => unsanitizeCsvValue(s.trim()))
      : line.split(/[\t;]+|\s{2,}|\s+/).map((s) => unsanitizeCsvValue(s.trim()));

    if (parts.length < 2) continue;

    // Pattern 1: BioID, YYYY-MM-DD HH:MM(:SS)
    // Pattern 2: BioID, YYYY-MM-DD, HH:MM(:SS)
    // Pattern 3: BioID, DD/MM/YYYY, HH:MM
    const bioId = parts[0].replace(/^0+/, '') || parts[0];
    let dateStr = '';
    let timeStr = '';

    for (let i = 1; i < parts.length; i++) {
      const token = parts[i];
      // Combined datetime: 2026-11-22 08:42:10 or 2026-11-22T08:42:10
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  // OWASP baseline security headers (compatible with preview iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self)');
    next();
  });

  // Public minimal white-label brand info for Login portals
  app.get('/api/public/brand', (_req, res) => {
    const db = getDb();
    res.json({
      brand: db.tenant.brand,
      subdomain: db.tenant.subdomain,
      institutionName: db.tenant.institutionName,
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

    const lockout = getLockoutStatus('user', cleanUser);
    if (lockout.locked) {
      const mins = Math.ceil(lockout.remainingSeconds / 60);
      return res.status(429).json({
        error: `Account temporarily locked due to 5 failed attempts. Try again in ${mins} minute(s).`,
        locked: true,
        remainingSeconds: lockout.remainingSeconds,
      });
    }

    const db = getDb();
    const found = db.users.find(
      (u) => u.username.toLowerCase() === cleanUser.toLowerCase() && u.active
    );

    if (!found || !verifySecret(password, found.passwordHash)) {
      const fail = recordFailedAttempt('user', cleanUser);
      appendAuditLog(
        db,
        cleanUser,
        'unknown',
        'LOGIN_FAILED',
        'Auth',
        ip,
        fail.locked
          ? `Brute-force lockout triggered (5 failed attempts) for authority user "${cleanUser}"`
          : `Invalid password attempt for authority user "${cleanUser}" (${fail.attemptsRemaining} remaining)`,
        fail.locked ? 'Critical' : 'Warning'
      );
      saveDb(db);

      return res.status(fail.locked ? 429 : 401).json({
        error: fail.locked
          ? 'Too many failed login attempts. Account locked for 15 minutes.'
          : `Invalid username or password. ${fail.attemptsRemaining} attempt(s) remaining before 15-minute lockout.`,
        locked: fail.locked,
        attemptsRemaining: fail.attemptsRemaining,
      });
    }

    clearFailedAttempts('user', cleanUser);
    found.lastLoginAt = new Date().toISOString();

    const authUser: AuthUser = {
      id: found.id,
      username: found.username,
      displayName: found.displayName,
      role: found.role,
      portal: 'user',
      branch: found.branch,
    };

    const session = createSession(authUser, ip);
    appendAuditLog(
      db,
      found.username,
      found.role,
      'LOGIN_SUCCESS',
      'Auth',
      ip,
      `Authority portal login successful (${found.role})`,
      'Info'
    );
    saveDb(db);

    res.json({ token: session.token, user: authUser, tenant: db.tenant });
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

    const lockout = getLockoutStatus('login', cleanId);
    if (lockout.locked) {
      const mins = Math.ceil(lockout.remainingSeconds / 60);
      return res.status(429).json({
        error: `Self-service login locked for ${mins} minute(s) after 5 failed attempts.`,
        locked: true,
        remainingSeconds: lockout.remainingSeconds,
      });
    }

    const db = getDb();
    const emp = db.employees.find(
      (e) => e.employeeId.toUpperCase() === cleanId && e.status === 'Active'
    );

    const validCred =
      emp && (emp.phone === cleanCred || (emp.portalPin && emp.portalPin === cleanCred));

    if (!emp || !validCred) {
      const fail = recordFailedAttempt('login', cleanId);
      appendAuditLog(
        db,
        cleanId,
        'employee',
        'STAFF_LOGIN_FAILED',
        'Auth',
        ip,
        fail.locked
          ? `Brute-force lockout triggered for Employee ID "${cleanId}"`
          : `Failed self-service login for Employee ID "${cleanId}"`,
        fail.locked ? 'Critical' : 'Warning'
      );
      saveDb(db);
      return res.status(fail.locked ? 429 : 401).json({
        error: fail.locked
          ? 'Too many failed attempts. Self-service login locked for 15 minutes.'
          : `Invalid Employee ID or Mobile/PIN. ${fail.attemptsRemaining} attempt(s) remaining.`,
        locked: fail.locked,
      });
    }

    clearFailedAttempts('login', cleanId);
    const authUser: AuthUser = {
      id: emp.id,
      username: emp.employeeId,
      displayName: emp.name,
      role: 'employee',
      portal: 'login',
      employeeId: emp.employeeId,
      department: emp.department,
      designation: emp.designation,
      branch: emp.branch,
    };

    const session = createSession(authUser, ip);
    appendAuditLog(
      db,
      emp.employeeId,
      'employee',
      'STAFF_LOGIN_SUCCESS',
      'SelfService',
      ip,
      `Employee self-service login (${emp.name})`,
      'Info'
    );
    saveDb(db);

    res.json({ token: session.token, user: authUser, tenant: db.tenant });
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
      message: 'Password reset request logged securely. Please contact your Super Admin (Nazim) or Techno Evident support.',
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
        'Info'
      );
      saveDb(db);
    }
    destroySession(req.sessionToken);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    res.json({ user: req.authUser, tenant: db.tenant });
  });

  // Bootstrap all data scoped to role & plan
  app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const caps = getPlanCapabilities(db.tenant.saasPlan);

    if (user.portal === 'login' && user.employeeId) {
      const emp = db.employees.find((e) => e.employeeId === user.employeeId);
      return res.json({
        tenant: db.tenant,
        capabilities: caps,
        employee: emp,
        shifts: db.shifts,
        attendance: db.attendance.filter((a) => a.employeeId === user.employeeId),
        leaves: db.leaves.filter((l) => l.employeeId === user.employeeId),
        workReports: caps.dailyWorkReports
          ? db.workReports.filter((w) => w.employeeId === user.employeeId)
          : [],
        payrollRuns: db.payrollRuns.map((run) => ({
          ...run,
          items: run.items.filter((i) => i.employeeId === user.employeeId),
        })),
      });
    }

    res.json({
      tenant: db.tenant,
      capabilities: caps,
      shifts: db.shifts,
      employees: db.employees,
      devices: caps.biometricIntegration ? db.devices : [],
      attendance: db.attendance,
      corrections: caps.attendanceCorrections ? db.corrections : [],
      leaves: caps.leaveManagement ? db.leaves : [],
      workReports: caps.dailyWorkReports ? db.workReports : [],
      payrollRuns: db.payrollRuns,
      auditLogs: db.auditLogs,
      staffAccounts:
        user.role === 'vendor' || user.role === 'super_admin'
          ? db.users.map((u) => ({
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

  // Supreme Vendor Admin: Update Tenant Brand, Plan Tier, License, Nazim Credentials
  app.put('/api/tenant', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor') {
      return res.status(403).json({ error: 'Only Supreme Vendor Admin can modify licensing & SaaS plans.' });
    }
    const db = getDb();
    const ip = getClientIp(req);
    const {
      brand,
      saasPlan,
      subdomain,
      licenseExpiry,
      licenseStatus,
      nazimUsername,
      nazimDisplayName,
      nazimNewPassword,
    } = req.body as Partial<TenantConfig> & {
      nazimUsername?: string;
      nazimDisplayName?: string;
      nazimNewPassword?: string;
    };

    const prevPlan = db.tenant.saasPlan;
    if (brand) db.tenant.brand = brand;
    if (saasPlan) db.tenant.saasPlan = saasPlan as SaaSPlan;
    if (subdomain) db.tenant.subdomain = subdomain.trim();
    if (licenseExpiry) db.tenant.licenseExpiry = licenseExpiry;
    if (licenseStatus) db.tenant.licenseStatus = licenseStatus;

    const nazim = db.users.find((u) => u.role === 'super_admin');
    if (nazim) {
      if (nazimUsername && nazimUsername.trim()) nazim.username = nazimUsername.trim();
      if (nazimDisplayName && nazimDisplayName.trim()) nazim.displayName = nazimDisplayName.trim();
      if (nazimNewPassword && nazimNewPassword.trim().length >= 6) {
        nazim.passwordHash = hashSecret(nazimNewPassword.trim()).hash;
      }
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'TENANT_PLAN_UPDATED',
      'Supreme Vendor',
      ip,
      `Brand=${db.tenant.brand}, Plan=${prevPlan}->${db.tenant.saasPlan}, Subdomain=${db.tenant.subdomain}, Expiry=${db.tenant.licenseExpiry}`,
      'Warning'
    );
    saveDb(db);
    res.json({ tenant: db.tenant, capabilities: getPlanCapabilities(db.tenant.saasPlan) });
  });

  // Super Admin (Nazim) / Vendor: Institution & Statutory Payroll Rules & Geofence
  app.put('/api/settings', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'vendor' && req.authUser!.role !== 'super_admin') {
      return res.status(403).json({ error: 'Super Admin (Nazim) privileges required.' });
    }
    const db = getDb();
    const ip = getClientIp(req);
    const payload = req.body as Partial<TenantConfig>;

    if (payload.institutionName) db.tenant.institutionName = payload.institutionName;
    if (payload.institutionAddress !== undefined) db.tenant.institutionAddress = payload.institutionAddress;
    if (payload.institutionPhone !== undefined) db.tenant.institutionPhone = payload.institutionPhone;
    if (payload.institutionEmail !== undefined) db.tenant.institutionEmail = payload.institutionEmail;
    if (payload.branches && Array.isArray(payload.branches)) {
      db.tenant.branches = payload.branches.filter((b) => b.trim().length > 0);
    }
    if (payload.geofence) {
      db.tenant.geofence = { ...db.tenant.geofence, ...payload.geofence };
    }
    if (payload.payrollRules) {
      db.tenant.payrollRules = { ...db.tenant.payrollRules, ...payload.payrollRules };
    }
    if (typeof payload.whatsappEnabled === 'boolean') {
      db.tenant.whatsappEnabled = payload.whatsappEnabled;
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'INSTITUTION_RULES_UPDATED',
      'Settings',
      ip,
      'Updated institution profile, statutory payroll percentages, or GPS geofence rules.',
      'Info'
    );
    saveDb(db);
    res.json({ tenant: db.tenant });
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
    if (!username || !password || password.length < 6) {
      return res.status(400).json({ error: 'Username and password (min 6 chars) required.' });
    }
    if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      return res.status(409).json({ error: 'Username already exists.' });
    }
    const newUser = {
      id: `usr-${crypto.randomUUID().slice(0, 6)}`,
      username: username.trim(),
      displayName: (displayName || username).trim(),
      role: role === 'manager' ? ('manager' as const) : ('admin' as const),
      passwordHash: hashSecret(password).hash,
      branch: branch || 'Main Campus',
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
      'Warning'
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
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target || target.role === 'vendor') {
      return res.status(404).json({ error: 'Account not found.' });
    }
    const { active, newPassword } = req.body as { active?: boolean; newPassword?: string };
    if (typeof active === 'boolean') target.active = active;
    if (newPassword && newPassword.trim().length >= 6) {
      target.passwordHash = hashSecret(newPassword.trim()).hash;
    }
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'STAFF_ACCOUNT_UPDATED',
      'Settings',
      getClientIp(req),
      `Updated account "${target.username}" (active=${target.active})`,
      'Info'
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // Employees CRUD + TaleemPro CSV Import
  app.post('/api/employees', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const body = req.body as Partial<Employee>;
    if (!body.name || !body.employeeId) {
      return res.status(400).json({ error: 'Employee ID and Name are required.' });
    }
    if (db.employees.some((e) => e.employeeId.toUpperCase() === body.employeeId!.toUpperCase())) {
      return res.status(409).json({ error: 'Employee ID already exists.' });
    }
    const emp: Employee = {
      id: `emp-${crypto.randomUUID().slice(0, 6)}`,
      employeeId: body.employeeId.trim().toUpperCase(),
      name: body.name.trim(),
      guardianName: (body.guardianName || '').trim(),
      gender: body.gender || 'Male',
      phone: (body.phone || '').trim(),
      email: (body.email || '').trim(),
      department: (body.department || 'General').trim(),
      designation: (body.designation || 'Staff').trim(),
      branch: (body.branch || db.tenant.branches[0] || 'Main Campus').trim(),
      shiftId: body.shiftId || db.shifts[0]?.id || 'shift-morning',
      monthlySalary: Number(body.monthlySalary) || 20000,
      biometricId: (body.biometricId || '').trim(),
      bankName: (body.bankName || '').trim(),
      accountNo: (body.accountNo || '').trim(),
      ifsc: (body.ifsc || '').trim().toUpperCase(),
      pan: (body.pan || '').trim().toUpperCase(),
      uan: (body.uan || '').trim(),
      academicYear: body.academicYear || '2026-2027',
      status: body.status || 'Active',
      joinedDate: body.joinedDate || new Date().toISOString().slice(0, 10),
      portalPin: body.portalPin || body.phone?.slice(-4) || '1234',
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
      'Info'
    );
    saveDb(db);
    res.json(emp);
  });

  app.put('/api/employees/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.employees.findIndex((e) => e.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Employee not found.' });
    db.employees[idx] = { ...db.employees[idx], ...req.body, id: db.employees[idx].id };
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'EMPLOYEE_UPDATED',
      'Employees',
      getClientIp(req),
      `Updated employee ${db.employees[idx].employeeId}`,
      'Info'
    );
    saveDb(db);
    res.json(db.employees[idx]);
  });

  app.delete('/api/employees/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const emp = db.employees.find((e) => e.id === req.params.id);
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
      'Warning'
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // TaleemPro CSV Bulk Importer (Standard+)
  app.post('/api/employees/import-csv', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const caps = getPlanCapabilities(db.tenant.saasPlan);
    if (!caps.taleemProCsv) {
      return res.status(403).json({ error: 'TaleemPro CSV Import requires Standard Plan or higher.' });
    }
    const { csvText } = req.body as { csvText?: string };
    if (!csvText) return res.status(400).json({ error: 'CSV content is empty.' });

    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      return res.status(400).json({ error: 'CSV must include header row and at least one data row.' });
    }

    let imported = 0;
    let updated = 0;
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => unsanitizeCsvValue(c.replace(/^"|"$/g, '')));
      if (cols.length < 7 || !cols[0] || !cols[1]) continue;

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
        db.shifts.find(
          (s) =>
            s.code.toLowerCase() === (shiftNameOrCode || '').toLowerCase() ||
            s.name.toLowerCase().includes((shiftNameOrCode || '').toLowerCase())
        ) || db.shifts[0];

      const cleanEmpId = empId.trim().toUpperCase();
      const existingIdx = db.employees.findIndex((e) => e.employeeId === cleanEmpId);
      const record: Employee = {
        id: existingIdx >= 0 ? db.employees[existingIdx].id : `emp-${crypto.randomUUID().slice(0, 6)}`,
        employeeId: cleanEmpId,
        name: name.trim(),
        guardianName: (guardianName || '').trim(),
        gender: gender === 'Female' ? 'Female' : gender === 'Other' ? 'Other' : 'Male',
        phone: (phone || '').trim(),
        email: (email || '').trim(),
        department: (department || 'General').trim(),
        designation: (designation || 'Faculty').trim(),
        branch: db.tenant.branches[0] || 'Main Campus',
        shiftId: matchedShift?.id || 'shift-morning',
        monthlySalary: Number(monthlySalaryStr) || 25000,
        biometricId: (biometricId || '').trim(),
        bankName: (bankName || '').trim(),
        accountNo: (accountNo || '').trim(),
        ifsc: (ifsc || '').trim().toUpperCase(),
        pan: (pan || '').trim().toUpperCase(),
        uan: (uan || '').trim(),
        academicYear: (academicYear || '2026-2027').trim(),
        status: 'Active',
        joinedDate: existingIdx >= 0 ? db.employees[existingIdx].joinedDate : new Date().toISOString().slice(0, 10),
        portalPin: existingIdx >= 0 ? db.employees[existingIdx].portalPin : (phone || '1234').slice(-4),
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
      'Info'
    );
    saveDb(db);
    res.json({ imported, updated, employees: db.employees });
  });

  // Shifts CRUD
  app.post('/api/shifts', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const s = req.body as Partial<Shift>;
    if (!s.name || !s.startTime || !s.endTime) {
      return res.status(400).json({ error: 'Shift name, start time, and end time are required.' });
    }
    const newShift: Shift = {
      id: `shift-${crypto.randomUUID().slice(0, 6)}`,
      name: s.name.trim(),
      code: (s.code || s.name.slice(0, 3).toUpperCase() + '-01').trim(),
      startTime: s.startTime,
      endTime: s.endTime,
      graceMinutes: Number(s.graceMinutes ?? 10),
      breakMinutes: Number(s.breakMinutes ?? 30),
      halfDayHours: Number(s.halfDayHours ?? 4),
      fullDayHours: Number(s.fullDayHours ?? 8),
      branch: s.branch || db.tenant.branches[0] || 'Main Campus',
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
      'Info'
    );
    saveDb(db);
    res.json(newShift);
  });

  app.put('/api/shifts/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.shifts.findIndex((s) => s.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Shift not found.' });
    db.shifts[idx] = { ...db.shifts[idx], ...req.body, id: db.shifts[idx].id };
    saveDb(db);
    res.json(db.shifts[idx]);
  });

  app.delete('/api/shifts/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    db.shifts = db.shifts.filter((s) => s.id !== req.params.id);
    saveDb(db);
    res.json({ ok: true });
  });

  // Attendance: Manual entry
  app.post('/api/attendance/manual', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const { employeeId, date, signIn, signOut, status } = req.body as {
      employeeId: string;
      date: string;
      signIn: string | null;
      signOut: string | null;
      status?: AttendanceRecord['status'];
    };
    const emp = db.employees.find((e) => e.employeeId === employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });
    const shift = db.shifts.find((s) => s.id === emp.shiftId);
    const metrics = computeAttendanceMetrics(signIn, signOut, shift, shift?.breakMinutes || 0);

    const existingIdx = db.attendance.findIndex((a) => a.employeeId === employeeId && a.date === date);
    const record: AttendanceRecord = {
      id: existingIdx >= 0 ? db.attendance[existingIdx].id : `att-${crypto.randomUUID().slice(0, 6)}`,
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
      'Info'
    );
    saveDb(db);
    res.json(record);
  });

  // Attendance Corrections with Audit Log (Standard+)
  app.post('/api/attendance/correction', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const caps = getPlanCapabilities(db.tenant.saasPlan);
    if (!caps.attendanceCorrections) {
      return res.status(403).json({ error: 'Attendance corrections require Standard Plan or higher.' });
    }
    const { attendanceId, newSignIn, newSignOut, reason } = req.body as {
      attendanceId: string;
      newSignIn: string | null;
      newSignOut: string | null;
      reason: string;
    };
    const att = db.attendance.find((a) => a.id === attendanceId);
    if (!att) return res.status(404).json({ error: 'Attendance record not found.' });
    if (!reason || reason.trim().length < 3) {
      return res.status(400).json({ error: 'Correction reason is required for audit compliance.' });
    }

    const shift = db.shifts.find((s) => s.id === att.shiftId);
    const metrics = computeAttendanceMetrics(newSignIn, newSignOut, shift, att.breakMinutes);

    const correction = {
      id: `cor-${crypto.randomUUID().slice(0, 6)}`,
      attendanceId: att.id,
      employeeId: att.employeeId,
      employeeName: att.employeeName,
      date: att.date,
      oldSignIn: att.signIn,
      oldSignOut: att.signOut,
      newSignIn,
      newSignOut,
      reason: reason.trim(),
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
      `Corrected ${att.employeeId} (${att.date}): ${correction.oldSignIn || '--'}-${correction.oldSignOut || '--'} -> ${newSignIn || '--'}-${newSignOut || '--'} | Reason: ${reason}`,
      'Warning'
    );
    saveDb(db);
    res.json({ attendance: att, correction });
  });

  // GPS Geofenced Self Check-In/Out & Break Timer (Premium)
  app.post('/api/attendance/gps-checkin', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const caps = getPlanCapabilities(db.tenant.saasPlan);
    if (!caps.gpsGeofencedSelfCheckIn) {
      return res.status(403).json({ error: 'GPS Geofenced Self Check-In requires Premium Plan.' });
    }

    const empId = req.authUser!.employeeId;
    if (!empId) return res.status(403).json({ error: 'Employee profile required.' });
    const emp = db.employees.find((e) => e.employeeId === empId);
    if (!emp) return res.status(404).json({ error: 'Employee record not found.' });

    const { action, latitude, longitude } = req.body as {
      action: 'checkin' | 'checkout' | 'break_start' | 'break_end';
      latitude?: number;
      longitude?: number;
    };

    const geo = db.tenant.geofence;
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
    const todayStr = now.toISOString().slice(0, 10);
    const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const shift = db.shifts.find((s) => s.id === emp.shiftId);

    let att = db.attendance.find((a) => a.employeeId === emp.employeeId && a.date === todayStr);

    if (action === 'checkin') {
      if (att && att.signIn) {
        return res.status(400).json({ error: 'You have already checked in today.' });
      }
      const metrics = computeAttendanceMetrics(nowHHMM, null, shift, 0);
      att = {
        id: `att-${crypto.randomUUID().slice(0, 6)}`,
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
      db.attendance.unshift(att);
    } else if (action === 'break_start') {
      if (!att || !att.signIn) return res.status(400).json({ error: 'Check in first before starting break.' });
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
      const metrics = computeAttendanceMetrics(att.signIn, att.signOut, shift, att.breakMinutes);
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
      'Info'
    );
    saveDb(db);
    res.json({ attendance: att, distanceMeters });
  });

  // Leave Requests (Standard+)
  app.post('/api/leaves', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const caps = getPlanCapabilities(db.tenant.saasPlan);
    if (!caps.leaveManagement) {
      return res.status(403).json({ error: 'Leave Management requires Standard Plan or higher.' });
    }
    const { employeeId, leaveType, fromDate, toDate, reason } = req.body as {
      employeeId?: string;
      leaveType: LeaveRequest['leaveType'];
      fromDate: string;
      toDate: string;
      reason: string;
    };
    const targetEmpId = req.authUser!.portal === 'login' ? req.authUser!.employeeId! : employeeId;
    const emp = db.employees.find((e) => e.employeeId === targetEmpId);
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });

    const d1 = new Date(fromDate);
    const d2 = new Date(toDate);
    const days = Math.max(1, Math.round((d2.getTime() - d1.getTime()) / 86400000) + 1);

    const reqObj: LeaveRequest = {
      id: `lv-${crypto.randomUUID().slice(0, 6)}`,
      employeeId: emp.employeeId,
      employeeName: emp.name,
      department: emp.department,
      leaveType: leaveType || 'Casual',
      fromDate,
      toDate,
      days,
      reason: (reason || '').trim(),
      status: 'Pending',
      appliedAt: new Date().toISOString(),
    };
    db.leaves.unshift(reqObj);
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'LEAVE_APPLIED',
      'Leaves',
      getClientIp(req),
      `${emp.name} applied for ${days} day(s) ${reqObj.leaveType} leave`,
      'Info'
    );
    saveDb(db);
    res.json(reqObj);
  });

  app.put('/api/leaves/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const lv = db.leaves.find((l) => l.id === req.params.id);
    if (!lv) return res.status(404).json({ error: 'Leave request not found.' });
    const { status } = req.body as { status: 'Approved' | 'Rejected' };
    lv.status = status;
    lv.reviewedBy = req.authUser!.username;
    lv.reviewedAt = new Date().toISOString();

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      `LEAVE_${status.toUpperCase()}`,
      'Leaves',
      getClientIp(req),
      `${status} leave request for ${lv.employeeName} (${lv.fromDate} to ${lv.toDate})`,
      'Info'
    );
    saveDb(db);
    res.json(lv);
  });

  // Daily Work Reports (Premium)
  app.post('/api/work-reports', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const caps = getPlanCapabilities(db.tenant.saasPlan);
    if (!caps.dailyWorkReports) {
      return res.status(403).json({ error: 'Daily Work Reports require Premium Plan.' });
    }
    const empId = req.authUser!.employeeId || (req.body.employeeId as string);
    const emp = db.employees.find((e) => e.employeeId === empId);
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });

    const { date, summary, tasksCompleted, hoursSpent } = req.body as Partial<WorkReport>;
    const report: WorkReport = {
      id: `wr-${crypto.randomUUID().slice(0, 6)}`,
      employeeId: emp.employeeId,
      employeeName: emp.name,
      department: emp.department,
      date: date || new Date().toISOString().slice(0, 10),
      summary: (summary || '').trim(),
      tasksCompleted: (tasksCompleted || '').trim(),
      hoursSpent: Number(hoursSpent || 7),
      submittedAt: new Date().toISOString(),
    };
    db.workReports.unshift(report);
    saveDb(db);
    res.json(report);
  });

  // Biometric Devices & Mapping (Advance+)
  app.post('/api/biometric/devices', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const caps = getPlanCapabilities(db.tenant.saasPlan);
    if (!caps.biometricIntegration) {
      return res.status(403).json({ error: 'Biometric Integration requires Advance Plan or higher.' });
    }
    const body = req.body as Partial<BiometricDevice>;
    if (!body.deviceName || !body.serialNumber) {
      return res.status(400).json({ error: 'Device name and serial number are required.' });
    }
    const dev: BiometricDevice = {
      id: `dev-${crypto.randomUUID().slice(0, 6)}`,
      deviceName: body.deviceName.trim(),
      serialNumber: body.serialNumber.trim().toUpperCase(),
      brand: body.brand || 'eSSL',
      model: (body.model || 'Cloud Terminal').trim(),
      branch: body.branch || db.tenant.branches[0] || 'Main Campus',
      location: (body.location || 'Main Entrance').trim(),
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
      'Info'
    );
    saveDb(db);
    res.json(dev);
  });

  app.delete('/api/biometric/devices/:id', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    db.devices = db.devices.filter((d) => d.id !== req.params.id);
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/biometric/map-employee', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const { employeeId, biometricId } = req.body as { employeeId: string; biometricId: string };
    const emp = db.employees.find((e) => e.employeeId === employeeId);
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });
    emp.biometricId = (biometricId || '').trim();
    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'BIOMETRIC_ID_MAPPED',
      'Biometric',
      getClientIp(req),
      `Mapped ${emp.employeeId} (${emp.name}) -> Machine Biometric ID ${emp.biometricId}`,
      'Info'
    );
    saveDb(db);
    res.json(emp);
  });

  // Method A: Universal Punch Log Importer (.csv, .txt, .dat)
  app.post('/api/biometric/import', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const caps = getPlanCapabilities(db.tenant.saasPlan);
    if (!caps.biometricIntegration) {
      return res.status(403).json({ error: 'Biometric Punch Log Importer requires Advance Plan or higher.' });
    }
    const { rawLogText, deviceSerial } = req.body as { rawLogText?: string; deviceSerial?: string };
    if (!rawLogText) return res.status(400).json({ error: 'No punch log data provided.' });

    const punches = parseUniversalPunchLines(rawLogText);
    if (punches.length === 0) {
      return res.status(400).json({
        error: 'Could not detect valid punches. Expected format: BiometricID, YYYY-MM-DD, HH:MM (CSV/TXT/DAT).',
      });
    }

    // Group punches by (biometricId, date)
    const grouped = new Map<string, string[]>();
    for (const p of punches) {
      const key = `${p.biometricId}::${p.date}`;
      const list = grouped.get(key) || [];
      list.push(p.time);
      grouped.set(key, list);
    }

    let matchedRecords = 0;
    let unmatchedIds: string[] = [];

    for (const [key, times] of grouped.entries()) {
      const [bioId, date] = key.split('::');
      const emp = db.employees.find(
        (e) => e.biometricId === bioId || e.employeeId.toUpperCase() === bioId.toUpperCase()
      );
      if (!emp) {
        if (!unmatchedIds.includes(bioId)) unmatchedIds.push(bioId);
        continue;
      }

      const sorted = [...new Set(times)].sort();
      const signIn = sorted[0];
      const signOut = sorted.length > 1 ? sorted[sorted.length - 1] : null;
      const shift = db.shifts.find((s) => s.id === emp.shiftId);
      const metrics = computeAttendanceMetrics(signIn, signOut, shift, shift?.breakMinutes || 0);

      const existingIdx = db.attendance.findIndex(
        (a) => a.employeeId === emp.employeeId && a.date === date
      );
      const rec: AttendanceRecord = {
        id: existingIdx >= 0 ? db.attendance[existingIdx].id : `att-${crypto.randomUUID().slice(0, 6)}`,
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

    if (deviceSerial) {
      const dev = db.devices.find((d) => d.serialNumber === deviceSerial);
      if (dev) {
        dev.lastSyncAt = new Date().toISOString();
        dev.totalPunchesSynced += punches.length;
        dev.status = 'Online';
      }
    }

    appendAuditLog(
      db,
      req.authUser!.username,
      req.authUser!.role,
      'BIOMETRIC_USB_IMPORT',
      'Biometric',
      getClientIp(req),
      `Imported ${punches.length} raw punches -> ${matchedRecords} attendance records updated`,
      'Info'
    );
    saveDb(db);
    res.json({
      totalPunchesParsed: punches.length,
      matchedRecords,
      unmatchedIds,
      attendance: db.attendance,
    });
  });

  // Method B: Live Cloud Push Webhook (/api/biometric_push.php)
  app.post('/api/biometric_push.php', (req, res) => {
    const db = getDb();
    const caps = getPlanCapabilities(db.tenant.saasPlan);
    if (!caps.biometricIntegration) {
      return res.status(403).json({ error: 'Biometric Cloud Push API requires Advance Plan or higher.' });
    }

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

    const cleanBioId = String(biometricId || '').trim();
    const emp = db.employees.find((e) => e.biometricId === cleanBioId);
    if (!emp) {
      return res.status(404).json({ error: `No employee mapped to Biometric ID "${cleanBioId}".` });
    }

    const punchDateObj = timestamp ? new Date(timestamp) : new Date();
    const dateStr = !Number.isNaN(punchDateObj.getTime())
      ? punchDateObj.toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    const timeStr = !Number.isNaN(punchDateObj.getTime())
      ? `${String(punchDateObj.getHours()).padStart(2, '0')}:${String(punchDateObj.getMinutes()).padStart(2, '0')}`
      : '09:00';

    const shift = db.shifts.find((s) => s.id === emp.shiftId);
    const existingIdx = db.attendance.findIndex(
      (a) => a.employeeId === emp.employeeId && a.date === dateStr
    );

    let record: AttendanceRecord;
    if (existingIdx >= 0) {
      const existing = db.attendance[existingIdx];
      const punches = [...new Set([...(existing.rawPunches || []), ...(existing.signIn ? [existing.signIn] : []), timeStr])].sort();
      const signIn = punches[0];
      const signOut = punches.length > 1 ? punches[punches.length - 1] : null;
      const metrics = computeAttendanceMetrics(signIn, signOut, shift, existing.breakMinutes || 0);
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
      const metrics = computeAttendanceMetrics(timeStr, null, shift, shift?.breakMinutes || 0);
      record = {
        id: `att-${crypto.randomUUID().slice(0, 6)}`,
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
    device.status = 'Online';
    device.totalPunchesSynced += 1;

    appendAuditLog(
      db,
      device.serialNumber,
      'biometric_device',
      'BIOMETRIC_CLOUD_PUSH',
      'Biometric',
      getClientIp(req),
      `Live punch for ${emp.name} (BioID ${cleanBioId}) at ${dateStr} ${timeStr} via ${device.brand} ${device.model}`,
      'Info'
    );
    saveDb(db);
    res.json({ ok: true, device, attendance: record });
  });

  // Payroll Calculation & Workflow
  app.post('/api/payroll/generate', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const { month, academicYear } = req.body as { month: string; academicYear?: string };
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: 'Valid YYYY-MM month is required.' });
    }
    const existingIdx = db.payrollRuns.findIndex((p) => p.month === month);
    if (existingIdx >= 0 && db.payrollRuns[existingIdx].status === 'Approved') {
      return res.status(400).json({ error: `Payroll for ${month} is already Approved and locked.` });
    }
    const existingItems = existingIdx >= 0 ? db.payrollRuns[existingIdx].items : undefined;
    const run = buildPayrollRunObject(
      month,
      academicYear || '2026-2027',
      db.employees,
      db.attendance,
      db.leaves,
      db.tenant,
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
      'Info'
    );
    saveDb(db);
    res.json(run);
  });

  app.put('/api/payroll/:id/item', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const run = db.payrollRuns.find((r) => r.id === req.params.id);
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

  app.put('/api/payroll/:id/status', requireAuth, requireAuthority, (req: AuthedRequest, res) => {
    const db = getDb();
    const run = db.payrollRuns.find((r) => r.id === req.params.id);
    if (!run) return res.status(404).json({ error: 'Payroll run not found.' });
    const { status } = req.body as { status: PayrollRun['status'] };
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
      status === 'Approved' ? 'Warning' : 'Info'
    );
    saveDb(db);
    res.json(run);
  });

  // Vite middleware in dev, static dist in production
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
