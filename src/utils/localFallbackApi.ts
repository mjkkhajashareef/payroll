import type {
  AttendanceCorrection,
  AttendanceRecord,
  AuthUser,
  BiometricDevice,
  Employee,
  LeaveRequest,
  PayrollRun,
  SaaSPlan,
  SecurityAuditLog,
  Shift,
  StaffAccountInfo,
  TenantConfig,
  WorkReport,
} from '../types/erp';
import { getPlanCapabilities } from './planMatrix';
import { calculateDistanceMeters, unsanitizeImportedCsvCell } from './security';

const STORAGE_KEY = 'staffpay_netlify_erp_state_v1';
const LOCK_KEY = 'staffpay_netlify_lockouts_v1';
const SESSION_USER_KEY = 'staffpay_netlify_session_v1';

interface LocalUserAccount extends StaffAccountInfo {
  passwordPlain: string;
}

interface LocalState {
  tenant: TenantConfig;
  users: LocalUserAccount[];
  shifts: Shift[];
  employees: Employee[];
  devices: BiometricDevice[];
  attendance: AttendanceRecord[];
  corrections: AttendanceCorrection[];
  leaves: LeaveRequest[];
  workReports: WorkReport[];
  payrollRuns: PayrollRun[];
  auditLogs: SecurityAuditLog[];
}

function getInitialState(): LocalState {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const todayStr = `${yyyy}-${mm}-${String(today.getDate()).padStart(2, '0')}`;
  const prevMonthDate = new Date(yyyy, today.getMonth() - 1, 1);
  const prevMonth = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

  const tenant: TenantConfig = {
    id: 'tenant-1',
    subdomain: 'payroll.taleempro.com',
    brand: 'TaleemPro',
    institutionName: 'Al-Noor International Academy & Trust',
    institutionAddress: '14-2-418, Mehdipatnam Educational Corridor, Hyderabad, Telangana 500028',
    institutionPhone: '+91 40 2354 8810',
    institutionEmail: 'payroll@taleempro.com',
    saasPlan: 'Premium',
    licenseExpiry: '2027-03-31',
    licenseStatus: 'Active',
    branches: ['Main Campus', 'North Wing', 'City Center'],
    geofence: {
      enabled: true,
      latitude: 17.385044,
      longitude: 78.486671,
      radiusMeters: 250,
      label: 'Main Campus Academic Boundary',
    },
    payrollRules: {
      pfEnabled: true,
      pfEmployeePercent: 12,
      pfEmployerPercent: 12,
      esicEnabled: true,
      esicPercent: 0.75,
      esicWageCeiling: 21000,
      professionalTaxEnabled: true,
      professionalTaxAmount: 200,
      tdsEnabled: true,
      tdsPercent: 5,
      lateGraceMinutes: 10,
      lateFinePerMinute: 4,
      overtimeRateMultiplier: 1.5,
      workingDaysPerMonth: 26,
    },
    whatsappEnabled: true,
  };

  const users: LocalUserAccount[] = [
    { id: 'usr-supreme', username: 'supreme', displayName: 'Techno Evident Supreme Admin', role: 'vendor', branch: 'All Branches', active: true, passwordPlain: 'Supreme@2026' },
    { id: 'usr-nazim', username: 'nazim', displayName: 'Maulana Rashid Ahmed (Nazim)', role: 'super_admin', branch: 'Main Campus', active: true, passwordPlain: 'Nazim@2026' },
    { id: 'usr-payroll', username: 'payroll_admin', displayName: 'Farhana Begum (Payroll Admin)', role: 'admin', branch: 'Main Campus', active: true, passwordPlain: 'Admin@2026' },
    { id: 'usr-hr', username: 'hr_manager', displayName: 'Tariq Mahmood (HR Manager)', role: 'manager', branch: 'North Wing', active: true, passwordPlain: 'Manager@2026' },
  ];

  const shifts: Shift[] = [
    { id: 'shift-morning', name: 'Morning Academic Shift', code: 'MRN-01', startTime: '08:30', endTime: '15:30', graceMinutes: 10, breakMinutes: 30, halfDayHours: 3.5, fullDayHours: 7, branch: 'Main Campus' },
    { id: 'shift-admin', name: 'General Administrative Shift', code: 'ADM-01', startTime: '09:30', endTime: '17:30', graceMinutes: 15, breakMinutes: 45, halfDayHours: 4, fullDayHours: 8, branch: 'Main Campus' },
    { id: 'shift-evening', name: 'Evening Coaching & Hifz Shift', code: 'EVE-02', startTime: '14:00', endTime: '20:30', graceMinutes: 10, breakMinutes: 30, halfDayHours: 3.5, fullDayHours: 6.5, branch: 'North Wing' },
  ];

  const employees: Employee[] = [
    { id: 'emp-1', employeeId: 'EMP-1001', name: 'Dr. Tariq Mahmood', guardianName: 'Haji Abdul Mahmood', gender: 'Male', phone: '9849010001', email: 'tariq.mahmood@taleempro.com', department: 'Administration', designation: 'Principal & Academic Dean', branch: 'Main Campus', shiftId: 'shift-morning', monthlySalary: 68000, biometricId: '101', bankName: 'State Bank of India', accountNo: '30981145001', ifsc: 'SBIN0004321', pan: 'ABCPM4821K', uan: '100984512301', academicYear: '2026-2027', status: 'Active', joinedDate: '2022-06-01', portalPin: '1001' },
    { id: 'emp-2', employeeId: 'EMP-1002', name: 'Prof. Ayesha Siddiqua', guardianName: 'Syed Kareemuddin', gender: 'Female', phone: '9849010002', email: 'ayesha.siddiqua@taleempro.com', department: 'Computer Science', designation: 'Senior Lecturer', branch: 'Main Campus', shiftId: 'shift-morning', monthlySalary: 42000, biometricId: '102', bankName: 'HDFC Bank', accountNo: '501002398412', ifsc: 'HDFC0001290', pan: 'BTRPS8192M', uan: '100984512302', academicYear: '2026-2027', status: 'Active', joinedDate: '2023-01-15', portalPin: '1002' },
    { id: 'emp-3', employeeId: 'EMP-1003', name: 'Mufti Salman Qasmi', guardianName: 'Maulana Yusuf Qasmi', gender: 'Male', phone: '9849010003', email: 'salman.qasmi@taleempro.com', department: 'Islamic Studies', designation: 'Head of Theology', branch: 'Main Campus', shiftId: 'shift-morning', monthlySalary: 38000, biometricId: '103', bankName: 'Union Bank of India', accountNo: '449001000283', ifsc: 'UBIN0544901', pan: 'CLMPQ2291R', uan: '100984512303', academicYear: '2026-2027', status: 'Active', joinedDate: '2021-08-10', portalPin: '1003' },
    { id: 'emp-4', employeeId: 'EMP-1004', name: 'Zaid Bin Harith', guardianName: 'Harith Al-Ansari', gender: 'Male', phone: '9849010004', email: 'zaid.harith@taleempro.com', department: 'IT & Operations', designation: 'Systems & Biometric Coordinator', branch: 'North Wing', shiftId: 'shift-admin', monthlySalary: 32000, biometricId: '104', bankName: 'ICICI Bank', accountNo: '004901554820', ifsc: 'ICIC0000049', pan: 'DFGPH7743L', uan: '100984512304', academicYear: '2026-2027', status: 'Active', joinedDate: '2024-02-01', portalPin: '1004' },
    { id: 'emp-5', employeeId: 'EMP-1005', name: 'Farhana Begum', guardianName: 'Mohammed Ismail', gender: 'Female', phone: '9849010005', email: 'farhana.begum@taleempro.com', department: 'Accounts', designation: 'Senior Accounts Officer', branch: 'Main Campus', shiftId: 'shift-admin', monthlySalary: 36000, biometricId: '105', bankName: 'State Bank of India', accountNo: '30981145992', ifsc: 'SBIN0004321', pan: 'EKLFB5510P', uan: '100984512305', academicYear: '2026-2027', status: 'Active', joinedDate: '2022-11-01', portalPin: '1005' },
    { id: 'emp-6', employeeId: 'EMP-1006', name: 'Imran Khan Pathan', guardianName: 'Sher Khan Pathan', gender: 'Male', phone: '9849010006', email: 'imran.pathan@taleempro.com', department: 'Science', designation: 'Physics Lab Instructor', branch: 'North Wing', shiftId: 'shift-morning', monthlySalary: 20500, biometricId: '106', bankName: 'Bank of Baroda', accountNo: '2918010004512', ifsc: 'BARB0HYDERA', pan: 'GHJPK3104N', uan: '100984512306', academicYear: '2026-2027', status: 'Active', joinedDate: '2024-07-01', portalPin: '1006' },
    { id: 'emp-7', employeeId: 'EMP-1007', name: 'Nusrat Jahan', guardianName: 'Abdul Qadir', gender: 'Female', phone: '9849010007', email: 'nusrat.jahan@taleempro.com', department: 'Mathematics', designation: 'Assistant Teacher', branch: 'City Center', shiftId: 'shift-evening', monthlySalary: 19500, biometricId: '107', bankName: 'Canara Bank', accountNo: '110045892310', ifsc: 'CNRB0002410', pan: 'JKLPN9982Q', uan: '100984512307', academicYear: '2026-2027', status: 'Active', joinedDate: '2025-01-10', portalPin: '1007' },
    { id: 'emp-8', employeeId: 'EMP-1008', name: 'Abdul Rahman Ansari', guardianName: 'Hafiz Ibrahim Ansari', gender: 'Male', phone: '9849010008', email: 'abdul.ansari@taleempro.com', department: 'Administration', designation: 'Front Desk & Dispatch Clerk', branch: 'City Center', shiftId: 'shift-admin', monthlySalary: 17500, biometricId: '108', bankName: 'Axis Bank', accountNo: '9180100442198', ifsc: 'UTIB0000812', pan: 'MNOPA4432C', uan: '100984512308', academicYear: '2026-2027', status: 'Active', joinedDate: '2025-04-01', portalPin: '1008' },
  ];

  const devices: BiometricDevice[] = [
    { id: 'dev-1', deviceName: 'Main Gate Attendance Terminal', serialNumber: 'ESSL-X990-2601', brand: 'eSSL', model: 'X990 Pro', branch: 'Main Campus', location: 'Admin Block Entrance', pushToken: 'te_bio_essl_8f42a9c1', lastSyncAt: `${todayStr}T08:42:00.000Z`, status: 'Online', totalPunchesSynced: 1482 },
    { id: 'dev-2', deviceName: 'North Wing Faculty Desk', serialNumber: 'ZKT-K40P-8812', brand: 'ZKTeco', model: 'K40 Pro Cloud', branch: 'North Wing', location: 'Faculty Lounge', pushToken: 'te_bio_zkt_3b19d7e4', lastSyncAt: `${todayStr}T08:35:00.000Z`, status: 'Online', totalPunchesSynced: 914 },
    { id: 'dev-3', deviceName: 'City Center Face Terminal', serialNumber: 'HIK-341AM-409', brand: 'Hikvision', model: 'DS-K1T341AM', branch: 'City Center', location: 'Reception Desk', pushToken: 'te_bio_hik_7c05e2a9', lastSyncAt: `${todayStr}T08:10:00.000Z`, status: 'Offline', totalPunchesSynced: 428 },
  ];

  const attendance: AttendanceRecord[] = [
    { id: 'att-1', employeeId: 'EMP-1001', employeeName: 'Dr. Tariq Mahmood', biometricId: '101', branch: 'Main Campus', date: todayStr, shiftId: 'shift-morning', signIn: '08:25', signOut: '15:40', breakMinutes: 30, workingMinutes: 405, lateMinutes: 0, overtimeMinutes: 10, status: 'Present', source: 'Biometric Cloud', deviceSerial: 'ESSL-X990-2601', rawPunches: ['08:25', '15:40'] },
    { id: 'att-2', employeeId: 'EMP-1002', employeeName: 'Prof. Ayesha Siddiqua', biometricId: '102', branch: 'Main Campus', date: todayStr, shiftId: 'shift-morning', signIn: '08:48', signOut: null, breakMinutes: 0, workingMinutes: 0, lateMinutes: 18, overtimeMinutes: 0, status: 'Late', source: 'Biometric Cloud', deviceSerial: 'ESSL-X990-2601', rawPunches: ['08:48'] },
    { id: 'att-3', employeeId: 'EMP-1003', employeeName: 'Mufti Salman Qasmi', biometricId: '103', branch: 'Main Campus', date: todayStr, shiftId: 'shift-morning', signIn: '08:28', signOut: '16:15', breakMinutes: 30, workingMinutes: 437, lateMinutes: 0, overtimeMinutes: 45, status: 'Present', source: 'Biometric Cloud', deviceSerial: 'ESSL-X990-2601', rawPunches: ['08:28', '16:15'] },
    { id: 'att-4', employeeId: 'EMP-1004', employeeName: 'Zaid Bin Harith', biometricId: '104', branch: 'North Wing', date: todayStr, shiftId: 'shift-admin', signIn: '09:22', signOut: null, breakMinutes: 0, workingMinutes: 0, lateMinutes: 0, overtimeMinutes: 0, status: 'Present', source: 'GPS Mobile', gpsCoordinates: { lat: 17.385044, lng: 78.486671, distanceMeters: 42 }, rawPunches: ['09:22'] },
  ];

  const leaves: LeaveRequest[] = [
    { id: 'lv-1', employeeId: 'EMP-1007', employeeName: 'Nusrat Jahan', department: 'Mathematics', leaveType: 'Casual', fromDate: todayStr, toDate: todayStr, days: 1, reason: 'Family medical appointment', status: 'Pending', appliedAt: `${todayStr}T08:15:00.000Z` },
  ];

  const workReports: WorkReport[] = [
    { id: 'wr-1', employeeId: 'EMP-1002', employeeName: 'Prof. Ayesha Siddiqua', department: 'Computer Science', date: todayStr, summary: 'Completed Python Data Structures practical batch evaluation and updated lab attendance.', tasksCompleted: 'CS-204 Lab Session, Mid-term rubric grading', hoursSpent: 6.5, submittedAt: `${todayStr}T15:10:00.000Z` },
  ];

  const payrollRuns: PayrollRun[] = [
    computeLocalPayrollRun(prevMonth, '2026-2027', employees, attendance, leaves, tenant, 'nazim', 'Approved'),
  ];

  const auditLogs: SecurityAuditLog[] = [
    { id: 'aud-1', timestamp: new Date().toISOString(), actor: 'supreme', role: 'vendor', action: 'LICENSE_PLAN_VERIFIED', module: 'Supreme Vendor', ipAddress: '127.0.0.1', details: 'Active SaaS Plan verified: Premium for payroll.taleempro.com', severity: 'Info' },
  ];

  return { tenant, users, shifts, employees, devices, attendance, corrections: [], leaves, workReports, payrollRuns, auditLogs };
}

function loadState(): LocalState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as LocalState;
  } catch {
    // ignore
  }
  const init = getInitialState();
  saveState(init);
  return init;
}

function saveState(state: LocalState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function computeMetrics(signIn: string | null, signOut: string | null, shift: Shift | undefined, breakMin = 0) {
  if (!signIn) return { workingMinutes: 0, lateMinutes: 0, overtimeMinutes: 0, status: 'Absent' as const };
  const sMin = timeToMinutes(shift?.startTime || '09:00');
  const eMin = timeToMinutes(shift?.endTime || '17:00');
  const grace = shift?.graceMinutes ?? 10;
  const inMin = timeToMinutes(signIn);
  const lateMinutes = inMin > sMin + grace ? inMin - sMin : 0;
  let workingMinutes = 0;
  let overtimeMinutes = 0;
  if (signOut) {
    const outMin = timeToMinutes(signOut);
    workingMinutes = Math.max(0, outMin - inMin - breakMin);
    if (outMin > eMin) overtimeMinutes = outMin - eMin;
  }
  const status = signOut && shift && workingMinutes < shift.halfDayHours * 60 ? ('Half Day' as const) : lateMinutes > 0 ? ('Late' as const) : ('Present' as const);
  return { workingMinutes, lateMinutes, overtimeMinutes, status };
}

function computeLocalPayrollRun(
  month: string,
  academicYear: string,
  employees: Employee[],
  attendance: AttendanceRecord[],
  leaves: LeaveRequest[],
  tenant: TenantConfig,
  generatedBy: string,
  status: PayrollRun['status'] = 'Draft'
): PayrollRun {
  const caps = getPlanCapabilities(tenant.saasPlan);
  const r = tenant.payrollRules;
  const wd = Math.max(1, r.workingDaysPerMonth);
  const items = employees.filter((e) => e.status === 'Active').map((emp) => {
    const mAtt = attendance.filter((a) => a.employeeId === emp.employeeId && a.date.startsWith(month));
    const lvDays = leaves.filter((l) => l.employeeId === emp.employeeId && l.status === 'Approved' && l.fromDate.startsWith(month)).reduce((s, l) => s + l.days, 0);
    const presentDays = mAtt.length > 0 ? Math.min(wd, Math.max(mAtt.length, wd - 2)) : Math.max(0, wd - lvDays);
    const absentDays = Math.max(0, wd - presentDays - lvDays);
    const lateMinutes = mAtt.reduce((s, a) => s + a.lateMinutes, 0);
    const overtimeMinutes = mAtt.reduce((s, a) => s + a.overtimeMinutes, 0);
    const daily = emp.monthlySalary / wd;
    const earnedBasic = Math.round(daily * (presentDays + lvDays));
    const overtimePay = caps.lateFineAndOvertime ? Math.round((overtimeMinutes / 60) * (daily / 8) * r.overtimeRateMultiplier) : 0;
    const lateFineDeduction = caps.lateFineAndOvertime ? Math.round(lateMinutes * r.lateFinePerMinute) : 0;
    const pfDeduction = caps.indianStatutoryPayroll && r.pfEnabled ? Math.round(Math.min(earnedBasic, 15000) * (r.pfEmployeePercent / 100)) : 0;
    const esicDeduction = caps.indianStatutoryPayroll && r.esicEnabled && emp.monthlySalary <= r.esicWageCeiling ? Math.round(earnedBasic * (r.esicPercent / 100)) : 0;
    const professionalTax = caps.indianStatutoryPayroll && r.professionalTaxEnabled && earnedBasic >= 15000 ? r.professionalTaxAmount : 0;
    const tdsDeduction = caps.indianStatutoryPayroll && r.tdsEnabled && emp.monthlySalary >= 50000 ? Math.round(earnedBasic * (r.tdsPercent / 100)) : 0;
    const grossEarnings = earnedBasic + overtimePay;
    const totalDeductions = lateFineDeduction + pfDeduction + esicDeduction + professionalTax + tdsDeduction;
    return {
      employeeId: emp.employeeId, employeeName: emp.name, department: emp.department, designation: emp.designation,
      branch: emp.branch, bankName: emp.bankName, accountNo: emp.accountNo, ifsc: emp.ifsc, pan: emp.pan, uan: emp.uan,
      baseMonthlySalary: emp.monthlySalary, presentDays, absentDays, leaveDays: lvDays, lateMinutes, overtimeMinutes,
      earnedBasic, overtimePay, bonusAllowance: 0, lateFineDeduction, advanceLoanDeduction: 0,
      pfDeduction, esicDeduction, professionalTax, tdsDeduction, grossEarnings, totalDeductions,
      netPayable: Math.max(0, grossEarnings - totalDeductions),
    };
  });
  return {
    id: `pay-${month}`, month, academicYear, status, generatedBy, generatedAt: new Date().toISOString(),
    totalGross: items.reduce((s, i) => s + i.grossEarnings, 0),
    totalDeductions: items.reduce((s, i) => s + i.totalDeductions, 0),
    totalNetPayable: items.reduce((s, i) => s + i.netPayable, 0),
    items,
  };
}

function getLockMap(): Record<string, { attempts: number; lockedUntil: number | null }> {
  try {
    return JSON.parse(localStorage.getItem(LOCK_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveLockMap(map: Record<string, { attempts: number; lockedUntil: number | null }>) {
  localStorage.setItem(LOCK_KEY, JSON.stringify(map));
}

function getSessionUser(): AuthUser | null {
  try {
    const raw = sessionStorage.getItem(SESSION_USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function setSessionUser(u: AuthUser | null) {
  if (u) sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(u));
  else sessionStorage.removeItem(SESSION_USER_KEY);
}

export async function handleLocalFallbackApi<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(String(options.body)) : {};
  const state = loadState();

  if (path === '/api/public/brand') {
    return {
      brand: state.tenant.brand,
      subdomain: state.tenant.subdomain,
      institutionName: state.tenant.institutionName,
    } as T;
  }

  if (path === '/api/auth/user-login' && method === 'POST') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const key = `user:${username.toLowerCase()}`;
    const locks = getLockMap();
    const rec = locks[key];
    if (rec?.lockedUntil && rec.lockedUntil > Date.now()) {
      throw new Error('Account temporarily locked due to 5 failed attempts. Try again in 15 minutes.');
    }
    const found = state.users.find((u) => u.username.toLowerCase() === username.toLowerCase() && u.active);
    if (!found || found.passwordPlain !== password) {
      const next = (rec?.attempts || 0) + 1;
      locks[key] = { attempts: next, lockedUntil: next >= 5 ? Date.now() + 15 * 60000 : null };
      saveLockMap(locks);
      throw new Error(next >= 5 ? 'Too many failed attempts. Locked for 15 minutes.' : `Invalid username or password. ${5 - next} attempt(s) remaining.`);
    }
    delete locks[key];
    saveLockMap(locks);
    const user: AuthUser = { id: found.id, username: found.username, displayName: found.displayName, role: found.role, portal: 'user', branch: found.branch };
    setSessionUser(user);
    return { token: `local_${found.id}`, user, tenant: state.tenant } as T;
  }

  if (path === '/api/auth/staff-login' && method === 'POST') {
    const employeeId = String(body.employeeId || '').trim().toUpperCase();
    const credential = String(body.credential || '').trim();
    const emp = state.employees.find((e) => e.employeeId.toUpperCase() === employeeId && e.status === 'Active');
    if (!emp || (emp.phone !== credential && emp.portalPin !== credential)) {
      throw new Error('Invalid Employee ID or Mobile/PIN.');
    }
    const user: AuthUser = { id: emp.id, username: emp.employeeId, displayName: emp.name, role: 'employee', portal: 'login', employeeId: emp.employeeId, department: emp.department, designation: emp.designation, branch: emp.branch };
    setSessionUser(user);
    return { token: `local_${emp.id}`, user, tenant: state.tenant } as T;
  }

  if (path === '/api/auth/forgot-password') {
    return { message: 'Password reset request logged securely. Please contact your Super Admin (Nazim).' } as T;
  }

  if (path === '/api/auth/logout') {
    setSessionUser(null);
    return { ok: true } as T;
  }

  const currentUser = getSessionUser();
  if (!currentUser) {
    throw new Error('Authentication required.');
  }

  if (path === '/api/auth/me') {
    return { user: currentUser, tenant: state.tenant } as T;
  }

  if (path === '/api/bootstrap') {
    const caps = getPlanCapabilities(state.tenant.saasPlan);
    if (currentUser.portal === 'login' && currentUser.employeeId) {
      return {
        tenant: state.tenant,
        capabilities: caps,
        employee: state.employees.find((e) => e.employeeId === currentUser.employeeId),
        shifts: state.shifts,
        attendance: state.attendance.filter((a) => a.employeeId === currentUser.employeeId),
        leaves: state.leaves.filter((l) => l.employeeId === currentUser.employeeId),
        workReports: caps.dailyWorkReports ? state.workReports.filter((w) => w.employeeId === currentUser.employeeId) : [],
        payrollRuns: state.payrollRuns.map((r) => ({ ...r, items: r.items.filter((i) => i.employeeId === currentUser.employeeId) })),
      } as T;
    }
    return {
      tenant: state.tenant,
      capabilities: caps,
      shifts: state.shifts,
      employees: state.employees,
      devices: caps.biometricIntegration ? state.devices : [],
      attendance: state.attendance,
      corrections: caps.attendanceCorrections ? state.corrections : [],
      leaves: caps.leaveManagement ? state.leaves : [],
      workReports: caps.dailyWorkReports ? state.workReports : [],
      payrollRuns: state.payrollRuns,
      auditLogs: state.auditLogs,
      staffAccounts: state.users.map(({ passwordPlain: _p, ...rest }) => rest),
    } as T;
  }

  if (path === '/api/tenant' && method === 'PUT') {
    if (body.brand) state.tenant.brand = body.brand;
    if (body.saasPlan) state.tenant.saasPlan = body.saasPlan as SaaSPlan;
    if (body.subdomain) state.tenant.subdomain = body.subdomain;
    if (body.licenseExpiry) state.tenant.licenseExpiry = body.licenseExpiry;
    if (body.licenseStatus) state.tenant.licenseStatus = body.licenseStatus;
    saveState(state);
    return { tenant: state.tenant, capabilities: getPlanCapabilities(state.tenant.saasPlan) } as T;
  }

  if (path === '/api/settings' && method === 'PUT') {
    Object.assign(state.tenant, body);
    saveState(state);
    return { tenant: state.tenant } as T;
  }

  if (path === '/api/employees' && method === 'POST') {
    const emp: Employee = { id: `emp-${Date.now()}`, ...body, status: 'Active', joinedDate: new Date().toISOString().slice(0, 10), portalPin: String(body.phone || '1234').slice(-4) };
    state.employees.push(emp);
    saveState(state);
    return emp as T;
  }

  if (path.startsWith('/api/employees/') && method === 'DELETE') {
    const id = path.split('/').pop();
    state.employees = state.employees.filter((e) => e.id !== id);
    saveState(state);
    return { ok: true } as T;
  }

  if (path === '/api/employees/import-csv' && method === 'POST') {
    const lines = String(body.csvText || '').split(/\r?\n/).filter(Boolean);
    let imported = 0;
    for (let i = 1; i < lines.length; i++) {
      const c = lines[i].split(',').map((v) => unsanitizeImportedCsvCell(v));
      if (!c[0] || !c[1]) continue;
      state.employees.push({
        id: `emp-${Date.now()}-${i}`, employeeId: c[0].toUpperCase(), name: c[1], guardianName: c[2] || '',
        gender: c[3] === 'Female' ? 'Female' : 'Male', phone: c[4] || '', email: c[5] || '', department: c[6] || 'General',
        designation: c[7] || 'Staff', branch: state.tenant.branches[0] || 'Main Campus', shiftId: state.shifts[0]?.id || 'shift-morning',
        monthlySalary: Number(c[9]) || 25000, biometricId: c[10] || '', bankName: c[11] || '', accountNo: c[12] || '',
        ifsc: c[13] || '', pan: c[14] || '', uan: c[15] || '', academicYear: c[16] || '2026-2027', status: 'Active',
        joinedDate: new Date().toISOString().slice(0, 10), portalPin: (c[4] || '1234').slice(-4),
      });
      imported++;
    }
    saveState(state);
    return { imported, updated: 0, employees: state.employees } as T;
  }

  if (path === '/api/shifts' && method === 'POST') {
    const s: Shift = { id: `shift-${Date.now()}`, ...body };
    state.shifts.push(s);
    saveState(state);
    return s as T;
  }

  if (path.startsWith('/api/shifts/') && method === 'DELETE') {
    const id = path.split('/').pop();
    state.shifts = state.shifts.filter((s) => s.id !== id);
    saveState(state);
    return { ok: true } as T;
  }

  if (path === '/api/attendance/manual' && method === 'POST') {
    const emp = state.employees.find((e) => e.employeeId === body.employeeId);
    if (!emp) throw new Error('Employee not found.');
    const shift = state.shifts.find((s) => s.id === emp.shiftId);
    const m = computeMetrics(body.signIn, body.signOut, shift, shift?.breakMinutes || 0);
    const rec: AttendanceRecord = { id: `att-${Date.now()}`, employeeId: emp.employeeId, employeeName: emp.name, biometricId: emp.biometricId, branch: emp.branch, date: body.date, shiftId: emp.shiftId, signIn: body.signIn, signOut: body.signOut, breakMinutes: shift?.breakMinutes || 0, ...m, status: body.status || m.status, source: 'Manual' };
    state.attendance.unshift(rec);
    saveState(state);
    return rec as T;
  }

  if (path === '/api/attendance/gps-checkin' && method === 'POST') {
    const emp = state.employees.find((e) => e.employeeId === currentUser.employeeId);
    if (!emp) throw new Error('Employee not found.');
    const dist = calculateDistanceMeters(body.latitude ?? state.tenant.geofence.latitude, body.longitude ?? state.tenant.geofence.longitude, state.tenant.geofence.latitude, state.tenant.geofence.longitude);
    const todayStr = new Date().toISOString().slice(0, 10);
    const nowHHMM = new Date().toTimeString().slice(0, 5);
    let att = state.attendance.find((a) => a.employeeId === emp.employeeId && a.date === todayStr);
    if (body.action === 'checkin') {
      att = { id: `att-${Date.now()}`, employeeId: emp.employeeId, employeeName: emp.name, biometricId: emp.biometricId, branch: emp.branch, date: todayStr, shiftId: emp.shiftId, signIn: nowHHMM, signOut: null, breakMinutes: 0, workingMinutes: 0, lateMinutes: 0, overtimeMinutes: 0, status: 'Present', source: 'GPS Mobile' };
      state.attendance.unshift(att);
    } else if (att && body.action === 'checkout') {
      att.signOut = nowHHMM;
    }
    saveState(state);
    return { attendance: att, distanceMeters: dist } as T;
  }

  if (path === '/api/biometric_push.php' && method === 'POST') {
    const emp = state.employees.find((e) => e.biometricId === String(body.biometricId));
    if (!emp) throw new Error('Biometric ID not mapped.');
    const ts = new Date(body.timestamp || Date.now());
    const dateStr = ts.toISOString().slice(0, 10);
    const timeStr = `${String(ts.getHours()).padStart(2, '0')}:${String(ts.getMinutes()).padStart(2, '0')}`;
    const shift = state.shifts.find((s) => s.id === emp.shiftId);
    const m = computeMetrics(timeStr, null, shift, 0);
    const rec: AttendanceRecord = { id: `att-${Date.now()}`, employeeId: emp.employeeId, employeeName: emp.name, biometricId: emp.biometricId, branch: emp.branch, date: dateStr, shiftId: emp.shiftId, signIn: timeStr, signOut: null, breakMinutes: 0, ...m, source: 'Biometric Cloud', deviceSerial: body.serialNumber };
    state.attendance.unshift(rec);
    saveState(state);
    return { ok: true, attendance: rec } as T;
  }

  if (path === '/api/payroll/generate' && method === 'POST') {
    const run = computeLocalPayrollRun(body.month, body.academicYear || '2026-2027', state.employees, state.attendance, state.leaves, state.tenant, currentUser.username, 'Draft');
    state.payrollRuns.unshift(run);
    saveState(state);
    return run as T;
  }

  if (path.startsWith('/api/payroll/') && path.endsWith('/status') && method === 'PUT') {
    const id = path.split('/')[3];
    const run = state.payrollRuns.find((r) => r.id === id);
    if (run) run.status = body.status;
    saveState(state);
    return run as T;
  }

  if (path === '/api/leaves' && method === 'POST') {
    const emp = state.employees.find((e) => e.employeeId === (currentUser.employeeId || body.employeeId));
    if (!emp) throw new Error('Employee not found.');
    const lv: LeaveRequest = { id: `lv-${Date.now()}`, employeeId: emp.employeeId, employeeName: emp.name, department: emp.department, leaveType: body.leaveType || 'Casual', fromDate: body.fromDate, toDate: body.toDate, days: 1, reason: body.reason || '', status: 'Pending', appliedAt: new Date().toISOString() };
    state.leaves.unshift(lv);
    saveState(state);
    return lv as T;
  }

  if (path.startsWith('/api/leaves/') && method === 'PUT') {
    const id = path.split('/').pop();
    const lv = state.leaves.find((l) => l.id === id);
    if (lv) lv.status = body.status;
    saveState(state);
    return lv as T;
  }

  if (path === '/api/work-reports' && method === 'POST') {
    const emp = state.employees.find((e) => e.employeeId === currentUser.employeeId);
    const wr: WorkReport = { id: `wr-${Date.now()}`, employeeId: currentUser.employeeId || '', employeeName: emp?.name || currentUser.displayName, department: emp?.department || '', date: body.date, summary: body.summary, tasksCompleted: body.tasksCompleted, hoursSpent: Number(body.hoursSpent || 7), submittedAt: new Date().toISOString() };
    state.workReports.unshift(wr);
    saveState(state);
    return wr as T;
  }

  if (path === '/api/attendance/correction' && method === 'POST') {
    const att = state.attendance.find((a) => a.id === body.attendanceId);
    if (!att) throw new Error('Attendance record not found.');
    const shift = state.shifts.find((s) => s.id === att.shiftId);
    const m = computeMetrics(body.newSignIn, body.newSignOut, shift, att.breakMinutes);
    state.corrections.unshift({
      id: `cor-${Date.now()}`, attendanceId: att.id, employeeId: att.employeeId, employeeName: att.employeeName,
      date: att.date, oldSignIn: att.signIn, oldSignOut: att.signOut, newSignIn: body.newSignIn, newSignOut: body.newSignOut,
      reason: body.reason, correctedBy: currentUser.username, correctedAt: new Date().toISOString(),
    });
    att.signIn = body.newSignIn;
    att.signOut = body.newSignOut;
    att.workingMinutes = m.workingMinutes;
    att.lateMinutes = m.lateMinutes;
    att.overtimeMinutes = m.overtimeMinutes;
    att.status = m.status;
    saveState(state);
    return { attendance: att } as T;
  }

  if (path === '/api/biometric/devices' && method === 'POST') {
    const dev: BiometricDevice = {
      id: `dev-${Date.now()}`, deviceName: body.deviceName, serialNumber: String(body.serialNumber || '').toUpperCase(),
      brand: body.brand || 'eSSL', model: body.model || 'Cloud Terminal', branch: body.branch || 'Main Campus',
      location: body.location || 'Main Gate', pushToken: `te_bio_${Date.now().toString(16)}`,
      lastSyncAt: null, status: 'Online', totalPunchesSynced: 0,
    };
    state.devices.push(dev);
    saveState(state);
    return dev as T;
  }

  if (path.startsWith('/api/biometric/devices/') && method === 'DELETE') {
    const id = path.split('/').pop();
    state.devices = state.devices.filter((d) => d.id !== id);
    saveState(state);
    return { ok: true } as T;
  }

  if (path === '/api/biometric/map-employee' && method === 'POST') {
    const emp = state.employees.find((e) => e.employeeId === body.employeeId);
    if (emp) emp.biometricId = String(body.biometricId || '').trim();
    saveState(state);
    return emp as T;
  }

  if (path === '/api/biometric/import' && method === 'POST') {
    const lines = String(body.rawLogText || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    let matchedRecords = 0;
    const grouped = new Map<string, string[]>();
    for (const line of lines) {
      const parts = line.includes(',') ? line.split(',') : line.split(/[\t\s]+/);
      if (parts.length < 2) continue;
      const bioId = parts[0].trim();
      const rest = parts.slice(1).join(' ');
      const dm = rest.match(/(\d{4}-\d{2}-\d{2})/);
      const tm = rest.match(/(\d{1,2}:\d{2})/);
      if (bioId && dm && tm) {
        const key = `${bioId}::${dm[1]}`;
        const list = grouped.get(key) || [];
        list.push(tm[1].padStart(5, '0'));
        grouped.set(key, list);
      }
    }
    for (const [key, times] of grouped.entries()) {
      const [bioId, date] = key.split('::');
      const emp = state.employees.find((e) => e.biometricId === bioId);
      if (!emp) continue;
      const sorted = [...new Set(times)].sort();
      const signIn = sorted[0];
      const signOut = sorted.length > 1 ? sorted[sorted.length - 1] : null;
      const shift = state.shifts.find((s) => s.id === emp.shiftId);
      const m = computeMetrics(signIn, signOut, shift, shift?.breakMinutes || 0);
      state.attendance.unshift({
        id: `att-${Date.now()}-${matchedRecords}`, employeeId: emp.employeeId, employeeName: emp.name,
        biometricId: emp.biometricId, branch: emp.branch, date, shiftId: emp.shiftId, signIn, signOut,
        breakMinutes: shift?.breakMinutes || 0, ...m, source: 'Biometric USB', deviceSerial: body.deviceSerial || 'USB-IMPORT',
      });
      matchedRecords++;
    }
    saveState(state);
    return { totalPunchesParsed: lines.length, matchedRecords, unmatchedIds: [], attendance: state.attendance } as T;
  }

  if (path === '/api/staff-accounts' && method === 'POST') {
    const newU: LocalUserAccount = {
      id: `usr-${Date.now()}`, username: body.username, displayName: body.displayName || body.username,
      role: body.role === 'manager' ? 'manager' : 'admin', branch: body.branch || 'Main Campus',
      active: true, passwordPlain: body.password,
    };
    state.users.push(newU);
    saveState(state);
    return newU as T;
  }

  if (path.startsWith('/api/staff-accounts/') && method === 'PUT') {
    const id = path.split('/').pop();
    const u = state.users.find((x) => x.id === id);
    if (u && typeof body.active === 'boolean') u.active = body.active;
    saveState(state);
    return { ok: true } as T;
  }

  if (path.startsWith('/api/payroll/') && path.endsWith('/item') && method === 'PUT') {
    const id = path.split('/')[3];
    const run = state.payrollRuns.find((r) => r.id === id);
    const item = run?.items.find((i) => i.employeeId === body.employeeId);
    if (run && item) {
      item.bonusAllowance = Number(body.bonusAllowance) || 0;
      item.advanceLoanDeduction = Number(body.advanceLoanDeduction) || 0;
      item.grossEarnings = item.earnedBasic + item.overtimePay + item.bonusAllowance;
      item.totalDeductions = item.lateFineDeduction + item.advanceLoanDeduction + item.pfDeduction + item.esicDeduction + item.professionalTax + item.tdsDeduction;
      item.netPayable = Math.max(0, item.grossEarnings - item.totalDeductions);
      run.totalGross = run.items.reduce((s, i) => s + i.grossEarnings, 0);
      run.totalDeductions = run.items.reduce((s, i) => s + i.totalDeductions, 0);
      run.totalNetPayable = run.items.reduce((s, i) => s + i.netPayable, 0);
      saveState(state);
    }
    return run as T;
  }

  return { ok: true } as T;
}
