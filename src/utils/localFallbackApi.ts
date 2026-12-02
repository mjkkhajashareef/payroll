import type {
  AttendanceCorrection,
  AttendanceRecord,
  AuthUser,
  BiometricDevice,
  BrandKey,
  Employee,
  LeaveRequest,
  OrganizationSummary,
  PayrollRun,
  SaaSPlan,
  SecurityAuditLog,
  Shift,
  StaffAccountInfo,
  TenantConfig,
  WorkReport,
} from '../types/erp';
import { getPlanCapabilities } from './planMatrix';
import {
  calculateDistanceMeters,
  calculateMonthLeaveBreakdown,
  formatIstDateTime,
  getLocalTodayDate,
  parseCsvLine,
  validateStrongPassword,
} from './security';

const STORAGE_KEY = 'staffpay_netlify_erp_state_v2';
const LOCK_KEY = 'staffpay_netlify_lockouts_v1';
const SESSION_USER_KEY = 'staffpay_netlify_session_v1';

interface ScopedItem {
  tenantId?: string;
}

interface LocalUserAccount extends StaffAccountInfo, ScopedItem {
  passwordPlain: string;
}

interface LocalState {
  tenants: TenantConfig[];
  users: LocalUserAccount[];
  shifts: (Shift & ScopedItem)[];
  employees: (Employee & ScopedItem)[];
  devices: (BiometricDevice & ScopedItem)[];
  attendance: (AttendanceRecord & ScopedItem)[];
  corrections: (AttendanceCorrection & ScopedItem)[];
  leaves: (LeaveRequest & ScopedItem)[];
  workReports: (WorkReport & ScopedItem)[];
  payrollRuns: (PayrollRun & ScopedItem)[];
  auditLogs: (SecurityAuditLog & ScopedItem)[];
}

function defaultLeavePolicy(overrides: Partial<NonNullable<TenantConfig['leavePolicy']>> = {}): NonNullable<TenantConfig['leavePolicy']> {
  return {
    casualLeavesPerYear: Number(overrides.casualLeavesPerYear ?? 12),
    sickLeavesPerYear: Number(overrides.sickLeavesPerYear ?? 10),
    earnedLeavesPerYear: Number(overrides.earnedLeavesPerYear ?? 15),
    carryForwardAllowed: overrides.carryForwardAllowed !== undefined ? Boolean(overrides.carryForwardAllowed) : true,
    maxConsecutiveDays: Number(overrides.maxConsecutiveDays ?? 5),
    noticeDaysRequired: Number(overrides.noticeDaysRequired ?? 2),
    policyNotes: String(
      overrides.policyNotes ??
        'Apply at least 2 days in advance for planned Casual/Earned leave. Medical proof is required for Sick leave exceeding 2 consecutive days.'
    ),
  };
}

function createDefaultTenant(): TenantConfig {
  return {
    id: 'tenant-1',
    subdomain: 'payroll.technoevident.tech',
    brand: 'TaleemPro',
    institutionName: 'Techno Evident',
    institutionAddress: '14-2-418, Mehdipatnam Educational Corridor, Hyderabad, Telangana 500028',
    institutionPhone: '+91 40 2354 8810',
    institutionEmail: 'payroll@technoevident.tech',
    saasPlan: 'Premium',
    licenseExpiry: '2027-03-31',
    licenseStatus: 'Active',
    branches: ['Main Campus', 'North Wing', 'City Center'],
    leavePolicy: defaultLeavePolicy(),
    featureOverrides: {},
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
}

function getInitialState(): LocalState {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const todayStr = `${yyyy}-${mm}-${String(today.getDate()).padStart(2, '0')}`;
  const prevMonthDate = new Date(yyyy, today.getMonth() - 1, 1);
  const prevMonth = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

  const tenant = createDefaultTenant();

  const users: LocalUserAccount[] = [
    { tenantId: 'tenant-1', id: 'usr-supreme', username: 'supreme', displayName: 'Techno Evident Supreme Admin', role: 'vendor', branch: 'All Branches', active: true, passwordPlain: 'Supreme@2026' },
    { tenantId: 'tenant-1', id: 'usr-nazim', username: 'nazim', displayName: 'Maulana Rashid Ahmed (Nazim)', role: 'super_admin', branch: 'Main Campus', active: true, passwordPlain: 'Nazim@2026' },
    { tenantId: 'tenant-1', id: 'usr-payroll', username: 'payroll_admin', displayName: 'Farhana Begum (Payroll Admin)', role: 'admin', branch: 'Main Campus', active: true, passwordPlain: 'Admin@2026' },
    { tenantId: 'tenant-1', id: 'usr-hr', username: 'hr_manager', displayName: 'Tariq Mahmood (HR Manager)', role: 'manager', branch: 'North Wing', active: true, passwordPlain: 'Manager@2026' },
  ];

  const shifts: (Shift & ScopedItem)[] = [
    { tenantId: 'tenant-1', id: 'shift-morning', name: 'Morning Academic Shift', code: 'MRN-01', startTime: '08:30', endTime: '15:30', graceMinutes: 10, breakMinutes: 30, halfDayHours: 3.5, fullDayHours: 7, branch: 'Main Campus' },
    { tenantId: 'tenant-1', id: 'shift-admin', name: 'General Administrative Shift', code: 'ADM-01', startTime: '09:30', endTime: '17:30', graceMinutes: 15, breakMinutes: 45, halfDayHours: 4, fullDayHours: 8, branch: 'Main Campus' },
    { tenantId: 'tenant-1', id: 'shift-evening', name: 'Evening Coaching & Hifz Shift', code: 'EVE-02', startTime: '14:00', endTime: '20:30', graceMinutes: 10, breakMinutes: 30, halfDayHours: 3.5, fullDayHours: 6.5, branch: 'North Wing' },
  ];

  const employees: (Employee & ScopedItem)[] = [
    { tenantId: 'tenant-1', id: 'emp-1', employeeId: 'EMP-1001', name: 'Dr. Tariq Mahmood', guardianName: 'Haji Abdul Mahmood', gender: 'Male', phone: '9849010001', email: 'tariq.mahmood@technoevident.tech', department: 'Administration', designation: 'Principal & Academic Dean', branch: 'Main Campus', shiftId: 'shift-morning', monthlySalary: 68000, biometricId: '101', bankName: 'State Bank of India', accountNo: '30981145001', ifsc: 'SBIN0004321', pan: 'ABCPM4821K', uan: '100984512301', academicYear: '2026-2027', status: 'Active', joinedDate: '2022-06-01', portalPin: '1001' },
    { tenantId: 'tenant-1', id: 'emp-2', employeeId: 'EMP-1002', name: 'Prof. Ayesha Siddiqua', guardianName: 'Syed Kareemuddin', gender: 'Female', phone: '9849010002', email: 'ayesha.siddiqua@technoevident.tech', department: 'Computer Science', designation: 'Senior Lecturer', branch: 'Main Campus', shiftId: 'shift-morning', monthlySalary: 42000, biometricId: '102', bankName: 'HDFC Bank', accountNo: '501002398412', ifsc: 'HDFC0001290', pan: 'BTRPS8192M', uan: '100984512302', academicYear: '2026-2027', status: 'Active', joinedDate: '2023-01-15', portalPin: '1002' },
    { tenantId: 'tenant-1', id: 'emp-3', employeeId: 'EMP-1003', name: 'Mufti Salman Qasmi', guardianName: 'Maulana Yusuf Qasmi', gender: 'Male', phone: '9849010003', email: 'salman.qasmi@technoevident.tech', department: 'Islamic Studies', designation: 'Head of Theology', branch: 'Main Campus', shiftId: 'shift-morning', monthlySalary: 38000, biometricId: '103', bankName: 'Union Bank of India', accountNo: '449001000283', ifsc: 'UBIN0544901', pan: 'CLMPQ2291R', uan: '100984512303', academicYear: '2026-2027', status: 'Active', joinedDate: '2021-08-10', portalPin: '1003' },
    { tenantId: 'tenant-1', id: 'emp-4', employeeId: 'EMP-1004', name: 'Zaid Bin Harith', guardianName: 'Harith Al-Ansari', gender: 'Male', phone: '9849010004', email: 'zaid.harith@technoevident.tech', department: 'IT & Operations', designation: 'Systems & Biometric Coordinator', branch: 'North Wing', shiftId: 'shift-admin', monthlySalary: 32000, biometricId: '104', bankName: 'ICICI Bank', accountNo: '004901554820', ifsc: 'ICIC0000049', pan: 'DFGPH7743L', uan: '100984512304', academicYear: '2026-2027', status: 'Active', joinedDate: '2024-02-01', portalPin: '1004' },
    { tenantId: 'tenant-1', id: 'emp-5', employeeId: 'EMP-1005', name: 'Farhana Begum', guardianName: 'Mohammed Ismail', gender: 'Female', phone: '9849010005', email: 'farhana.begum@technoevident.tech', department: 'Accounts', designation: 'Senior Accounts Officer', branch: 'Main Campus', shiftId: 'shift-admin', monthlySalary: 36000, biometricId: '105', bankName: 'State Bank of India', accountNo: '30981145992', ifsc: 'SBIN0004321', pan: 'EKLFB5510P', uan: '100984512305', academicYear: '2026-2027', status: 'Active', joinedDate: '2022-11-01', portalPin: '1005' },
    { tenantId: 'tenant-1', id: 'emp-6', employeeId: 'EMP-1006', name: 'Imran Khan Pathan', guardianName: 'Sher Khan Pathan', gender: 'Male', phone: '9849010006', email: 'imran.pathan@technoevident.tech', department: 'Science', designation: 'Physics Lab Instructor', branch: 'North Wing', shiftId: 'shift-morning', monthlySalary: 20500, biometricId: '106', bankName: 'Bank of Baroda', accountNo: '2918010004512', ifsc: 'BARB0HYDERA', pan: 'GHJPK3104N', uan: '100984512306', academicYear: '2026-2027', status: 'Active', joinedDate: '2024-07-01', portalPin: '1006' },
    { tenantId: 'tenant-1', id: 'emp-7', employeeId: 'EMP-1007', name: 'Nusrat Jahan', guardianName: 'Abdul Qadir', gender: 'Female', phone: '9849010007', email: 'nusrat.jahan@technoevident.tech', department: 'Mathematics', designation: 'Assistant Teacher', branch: 'City Center', shiftId: 'shift-evening', monthlySalary: 19500, biometricId: '107', bankName: 'Canara Bank', accountNo: '110045892310', ifsc: 'CNRB0002410', pan: 'JKLPN9982Q', uan: '100984512307', academicYear: '2026-2027', status: 'Active', joinedDate: '2025-01-10', portalPin: '1007' },
    { tenantId: 'tenant-1', id: 'emp-8', employeeId: 'EMP-1008', name: 'Abdul Rahman Ansari', guardianName: 'Hafiz Ibrahim Ansari', gender: 'Male', phone: '9849010008', email: 'abdul.ansari@technoevident.tech', department: 'Administration', designation: 'Front Desk & Dispatch Clerk', branch: 'City Center', shiftId: 'shift-admin', monthlySalary: 17500, biometricId: '108', bankName: 'Axis Bank', accountNo: '9180100442198', ifsc: 'UTIB0000812', pan: 'MNOPA4432C', uan: '100984512308', academicYear: '2026-2027', status: 'Active', joinedDate: '2025-04-01', portalPin: '1008' },
  ];

  const devices: (BiometricDevice & ScopedItem)[] = [
    { tenantId: 'tenant-1', id: 'dev-1', deviceName: 'Main Gate Attendance Terminal', serialNumber: 'ESSL-X990-2601', brand: 'eSSL', model: 'X990 Pro', branch: 'Main Campus', location: 'Admin Block Entrance', pushToken: 'te_bio_essl_8f42a9c1', lastSyncAt: `${todayStr}T08:42:00.000Z`, status: 'Online', totalPunchesSynced: 1482 },
    { tenantId: 'tenant-1', id: 'dev-2', deviceName: 'North Wing Faculty Desk', serialNumber: 'ZKT-K40P-8812', brand: 'ZKTeco', model: 'K40 Pro Cloud', branch: 'North Wing', location: 'Faculty Lounge', pushToken: 'te_bio_zkt_3b19d7e4', lastSyncAt: `${todayStr}T08:35:00.000Z`, status: 'Online', totalPunchesSynced: 914 },
    { tenantId: 'tenant-1', id: 'dev-3', deviceName: 'City Center Face Terminal', serialNumber: 'HIK-341AM-409', brand: 'Hikvision', model: 'DS-K1T341AM', branch: 'City Center', location: 'Reception Desk', pushToken: 'te_bio_hik_7c05e2a9', lastSyncAt: `${todayStr}T08:10:00.000Z`, status: 'Offline', totalPunchesSynced: 428 },
  ];

  const attendance: (AttendanceRecord & ScopedItem)[] = [
    { tenantId: 'tenant-1', id: 'att-1', employeeId: 'EMP-1001', employeeName: 'Dr. Tariq Mahmood', biometricId: '101', branch: 'Main Campus', date: todayStr, shiftId: 'shift-morning', signIn: '08:25', signOut: '15:40', breakMinutes: 30, workingMinutes: 405, lateMinutes: 0, overtimeMinutes: 10, status: 'Present', source: 'Biometric Cloud', deviceSerial: 'ESSL-X990-2601', rawPunches: ['08:25', '15:40'] },
    { tenantId: 'tenant-1', id: 'att-2', employeeId: 'EMP-1002', employeeName: 'Prof. Ayesha Siddiqua', biometricId: '102', branch: 'Main Campus', date: todayStr, shiftId: 'shift-morning', signIn: '08:48', signOut: null, breakMinutes: 0, workingMinutes: 0, lateMinutes: 18, overtimeMinutes: 0, status: 'Late', source: 'Biometric Cloud', deviceSerial: 'ESSL-X990-2601', rawPunches: ['08:48'] },
    { tenantId: 'tenant-1', id: 'att-3', employeeId: 'EMP-1003', employeeName: 'Mufti Salman Qasmi', biometricId: '103', branch: 'Main Campus', date: todayStr, shiftId: 'shift-morning', signIn: '08:28', signOut: '16:15', breakMinutes: 30, workingMinutes: 437, lateMinutes: 0, overtimeMinutes: 45, status: 'Present', source: 'Biometric Cloud', deviceSerial: 'ESSL-X990-2601', rawPunches: ['08:28', '16:15'] },
    { tenantId: 'tenant-1', id: 'att-4', employeeId: 'EMP-1004', employeeName: 'Zaid Bin Harith', biometricId: '104', branch: 'North Wing', date: todayStr, shiftId: 'shift-admin', signIn: '09:22', signOut: null, breakMinutes: 0, workingMinutes: 0, lateMinutes: 0, overtimeMinutes: 0, status: 'Present', source: 'GPS Mobile', gpsCoordinates: { lat: 17.385044, lng: 78.486671, distanceMeters: 42 }, rawPunches: ['09:22'] },
  ];

  const leaves: (LeaveRequest & ScopedItem)[] = [
    { tenantId: 'tenant-1', id: 'lv-1', employeeId: 'EMP-1007', employeeName: 'Nusrat Jahan', department: 'Mathematics', leaveType: 'Casual', fromDate: todayStr, toDate: todayStr, days: 1, reason: 'Family medical appointment', status: 'Pending', appliedAt: `${todayStr}T08:15:00.000Z` },
  ];

  const workReports: (WorkReport & ScopedItem)[] = [
    { tenantId: 'tenant-1', id: 'wr-1', employeeId: 'EMP-1002', employeeName: 'Prof. Ayesha Siddiqua', department: 'Computer Science', date: todayStr, summary: 'Completed Python Data Structures practical batch evaluation and updated lab attendance.', tasksCompleted: 'CS-204 Lab Session, Mid-term rubric grading', hoursSpent: 6.5, submittedAt: `${todayStr}T15:10:00.000Z` },
  ];

  const payrollRuns: (PayrollRun & ScopedItem)[] = [
    {
      ...computeLocalPayrollRun(prevMonth, '2026-2027', employees, attendance, leaves, tenant, 'nazim', 'Approved'),
      tenantId: 'tenant-1',
    },
  ];

  const auditLogs: (SecurityAuditLog & ScopedItem)[] = [
    { tenantId: 'tenant-1', id: 'aud-1', timestamp: new Date().toISOString(), actor: 'supreme', role: 'vendor', action: 'LICENSE_PLAN_VERIFIED', module: 'Supreme Vendor', ipAddress: '127.0.0.1', details: 'Active SaaS Plan verified: Premium for payroll.technoevident.tech', severity: 'Info' },
  ];

  return { tenants: [tenant], users, shifts, employees, devices, attendance, corrections: [], leaves, workReports, payrollRuns, auditLogs };
}

function normalizeState(raw: unknown): LocalState {
  if (!raw || typeof raw !== 'object') return getInitialState();
  const obj = raw as Record<string, unknown>;
  let tenants: TenantConfig[] = Array.isArray(obj.tenants) ? (obj.tenants as TenantConfig[]) : [];
  if (tenants.length === 0 && obj.tenant && typeof obj.tenant === 'object') {
    tenants = [obj.tenant as TenantConfig];
  }
  if (tenants.length === 0) {
    tenants = [createDefaultTenant()];
  }
  tenants = tenants.map((t) => {
    const id = t.id || 'tenant-1';
    const next = { ...t, id };
    if (next.institutionName === 'Al-Noor International Academy & Trust') {
      next.institutionName = 'Techno Evident';
    }
    if (next.subdomain === 'payroll.taleempro.com') {
      next.subdomain = 'payroll.technoevident.tech';
    }
    if (next.institutionEmail === 'payroll@taleempro.com') {
      next.institutionEmail = 'payroll@technoevident.tech';
    }
    next.leavePolicy = defaultLeavePolicy(next.leavePolicy || {});
    return next;
  });

  const tag = <T extends ScopedItem>(arr: unknown): T[] =>
    Array.isArray(arr) ? arr.map((x) => ({ ...(x as T), tenantId: (x as T).tenantId || 'tenant-1' })) : [];

  return {
    tenants,
    users: tag<LocalUserAccount>(obj.users),
    shifts: tag<Shift & ScopedItem>(obj.shifts),
    employees: tag<Employee & ScopedItem>(obj.employees),
    devices: tag<BiometricDevice & ScopedItem>(obj.devices),
    attendance: tag<AttendanceRecord & ScopedItem>(obj.attendance),
    corrections: tag<AttendanceCorrection & ScopedItem>(obj.corrections),
    leaves: tag<LeaveRequest & ScopedItem>(obj.leaves),
    workReports: tag<WorkReport & ScopedItem>(obj.workReports),
    payrollRuns: tag<PayrollRun & ScopedItem>(obj.payrollRuns),
    auditLogs: tag<SecurityAuditLog & ScopedItem>(obj.auditLogs),
  };
}

function loadState(): LocalState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('staffpay_netlify_erp_state_v1');
    if (raw) {
      const normalized = normalizeState(JSON.parse(raw));
      saveState(normalized);
      return normalized;
    }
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

function getTenantById(state: LocalState, tenantId?: string): TenantConfig {
  return state.tenants.find((t) => t.id === tenantId) || state.tenants[0];
}

function getTenantByHost(state: LocalState, host?: string): TenantConfig {
  const cleanHost = (host || '').toLowerCase().split(':')[0].trim();
  if (cleanHost) {
    const match = state.tenants.find((t) => t.subdomain.toLowerCase().split(':')[0] === cleanHost);
    if (match) return match;
  }
  return state.tenants[0];
}

function buildOrgSummaries(state: LocalState): OrganizationSummary[] {
  return state.tenants.map((t) => {
    const nazim = state.users.find((u) => (u.tenantId || 'tenant-1') === t.id && u.role === 'super_admin');
    return {
      ...t,
      employeeCount: state.employees.filter((e) => (e.tenantId || 'tenant-1') === t.id).length,
      deviceCount: state.devices.filter((d) => (d.tenantId || 'tenant-1') === t.id).length,
      nazimUsername: nazim?.username,
      nazimDisplayName: nazim?.displayName,
      nazimIssuedPassword: nazim?.passwordPlain,
    };
  });
}

function addAuditLog(state: LocalState, tenantId: string, actor: string, role: AuthUser['role'], action: string, module: string, details: string, severity: SecurityAuditLog['severity'] = 'Info') {
  state.auditLogs.unshift({
    tenantId,
    id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: new Date().toISOString(),
    actor,
    role,
    action,
    module,
    ipAddress: '127.0.0.1',
    details,
    severity,
  });
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function computeMetrics(
  signIn: string | null,
  signOut: string | null,
  shift: Shift | undefined,
  breakMin = 0,
  tenantGrace?: number
) {
  if (!signIn) return { workingMinutes: 0, lateMinutes: 0, overtimeMinutes: 0, status: 'Absent' as const };
  const sMin = timeToMinutes(shift?.startTime || '09:00');
  const eMin = timeToMinutes(shift?.endTime || '17:00');
  const shiftGrace = shift?.graceMinutes ?? 10;
  const grace = typeof tenantGrace === 'number' ? Math.max(shiftGrace, tenantGrace) : shiftGrace;
  const inMin = timeToMinutes(signIn);
  const lateMinutes = inMin > sMin + grace ? inMin - sMin : 0;
  let workingMinutes = 0;
  let overtimeMinutes = 0;
  if (signOut) {
    const outMin = timeToMinutes(signOut);
    workingMinutes = Math.max(0, outMin - inMin - breakMin);
    if (outMin > eMin) overtimeMinutes = outMin - eMin;
  }
  const status =
    signOut && shift && workingMinutes < shift.halfDayHours * 60
      ? ('Half Day' as const)
      : lateMinutes > 0
      ? ('Late' as const)
      : ('Present' as const);
  return { workingMinutes, lateMinutes, overtimeMinutes, status };
}

function syncLocalApprovedLeaveToAttendance(
  state: LocalState,
  tenantId: string,
  emp: Employee,
  fromDate: string,
  toDate: string
): void {
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${(!toDate || toDate < fromDate ? fromDate : toDate)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return;
  const cur = new Date(start.getTime());
  let steps = 0;
  while (cur.getTime() <= end.getTime() && steps < 60) {
    const ds = cur.toISOString().slice(0, 10);
    const exists = state.attendance.some(
      (a) => (a.tenantId || 'tenant-1') === tenantId && a.employeeId === emp.employeeId && a.date === ds
    );
    if (!exists) {
      state.attendance.unshift({
        tenantId,
        id: `att-${Date.now()}-${steps}`,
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
  const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
  const r = tenant.payrollRules;
  const wd = Math.max(1, r.workingDaysPerMonth);
  const grace = Math.max(0, Number(r.lateGraceMinutes ?? 0));
  const items = employees
    .filter((e) => e.status === 'Active')
    .map((emp) => {
      const mAtt = attendance.filter((a) => a.employeeId === emp.employeeId && a.date.startsWith(month));
      const mLeaves = leaves.filter((l) => l.employeeId === emp.employeeId && l.status === 'Approved');
      const { paidLeaveDays, unpaidLeaveDays } = calculateMonthLeaveBreakdown(mLeaves, mAtt, month);

      const fullWorked = mAtt.filter((a) => a.status === 'Present' || a.status === 'Late').length;
      const halfWorked = mAtt.filter((a) => a.status === 'Half Day').length * 0.5;
      const explicitWorked = fullWorked + halfWorked;
      const markedWorkOrAbsentLogs = mAtt.filter((a) => a.status !== 'On Leave').length;

      const presentDays =
        markedWorkOrAbsentLogs > 0
          ? Math.min(wd, explicitWorked)
          : Math.max(0, wd - paidLeaveDays - unpaidLeaveDays);
      const totalApprovedLeaveDays = paidLeaveDays + unpaidLeaveDays;
      const absentDays = Math.max(0, wd - presentDays - totalApprovedLeaveDays);

      const lateMinutes = mAtt.reduce(
        (s, a) => s + (a.lateMinutes > grace ? a.lateMinutes : 0),
        0
      );
      const overtimeMinutes = mAtt.reduce((s, a) => s + a.overtimeMinutes, 0);
      const daily = emp.monthlySalary / wd;
      const payableDays = Math.min(wd, presentDays + paidLeaveDays);
      const earnedBasic = Math.round(daily * payableDays);
      const overtimePay = caps.lateFineAndOvertime
        ? Math.round((overtimeMinutes / 60) * (daily / 8) * r.overtimeRateMultiplier)
        : 0;
      const lateFineDeduction = caps.lateFineAndOvertime
        ? Math.round(lateMinutes * r.lateFinePerMinute)
        : 0;
      const pfDeduction =
        caps.indianStatutoryPayroll && r.pfEnabled
          ? Math.round(Math.min(earnedBasic, 15000) * (r.pfEmployeePercent / 100))
          : 0;
      const esicDeduction =
        caps.indianStatutoryPayroll && r.esicEnabled && emp.monthlySalary <= r.esicWageCeiling
          ? Math.round(earnedBasic * (r.esicPercent / 100))
          : 0;
      const professionalTax =
        caps.indianStatutoryPayroll && r.professionalTaxEnabled && earnedBasic >= 15000
          ? r.professionalTaxAmount
          : 0;
      const tdsDeduction =
        caps.indianStatutoryPayroll && r.tdsEnabled && emp.monthlySalary >= 50000
          ? Math.round(earnedBasic * (r.tdsPercent / 100))
          : 0;
      const grossEarnings = earnedBasic + overtimePay;
      const totalDeductions =
        lateFineDeduction + pfDeduction + esicDeduction + professionalTax + tdsDeduction;
      return {
        employeeId: emp.employeeId,
        employeeName: emp.name,
        department: emp.department,
        designation: emp.designation,
        branch: emp.branch,
        bankName: emp.bankName,
        accountNo: emp.accountNo,
        ifsc: emp.ifsc,
        pan: emp.pan,
        uan: emp.uan,
        baseMonthlySalary: emp.monthlySalary,
        presentDays,
        absentDays,
        leaveDays: totalApprovedLeaveDays,
        lateMinutes,
        overtimeMinutes,
        earnedBasic,
        overtimePay,
        bonusAllowance: 0,
        lateFineDeduction,
        advanceLoanDeduction: 0,
        pfDeduction,
        esicDeduction,
        professionalTax,
        tdsDeduction,
        grossEarnings,
        totalDeductions,
        netPayable: Math.max(0, grossEarnings - totalDeductions),
      };
    });
  return {
    id: `pay-${tenant.id}-${month}`,
    month,
    academicYear,
    status,
    generatedBy,
    generatedAt: new Date().toISOString(),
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
  rawPath: string,
  options: RequestInit = {}
): Promise<T> {
  const [pathOnly, queryStr] = rawPath.split('?');
  const path = pathOnly;
  const query = new URLSearchParams(queryStr || '');
  let method = (options.method || 'GET').toUpperCase();
  const hdrs = new Headers(options.headers || {});
  const override = (hdrs.get('X-HTTP-Method-Override') || '').toUpperCase();
  if (method === 'POST' && ['PUT', 'PATCH', 'DELETE'].includes(override)) {
    method = override;
  }
  const normalizeSub = (raw: string): string => {
    let host = raw.trim().toLowerCase().replace(/^https?:\/\//i, '');
    host = host.split('/')[0].split(':')[0].replace(/^\.+|\.+$/g, '');
    if (host && !host.includes('.')) host = `${host}.technoevident.tech`;
    return host;
  };
  const body = options.body ? JSON.parse(String(options.body)) : {};
  const state = loadState();

  const isCentralDomainHost = (rawHost: string): boolean => {
    const h = rawHost.split(':')[0].toLowerCase().replace(/^www\./, '');
    return (
      !h ||
      h === 'payroll.technoevident.tech' ||
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h.endsWith('.run.app') ||
      h.endsWith('.googleusercontent.com')
    );
  };

  const findCustomDomainTenant = (rawHost: string) => {
    const h = rawHost.split(':')[0].toLowerCase().replace(/^www\./, '');
    if (!h || isCentralDomainHost(h)) return undefined;
    return state.tenants.find((t) => t.subdomain.toLowerCase().replace(/^www\./, '') === h);
  };

  if (path === '/api/public/brand') {
    const hostParam = query.get('host') || (typeof window !== 'undefined' ? window.location.host : '');
    const customTenant = findCustomDomainTenant(hostParam);
    if (customTenant) {
      return {
        brand: customTenant.brand,
        subdomain: customTenant.subdomain,
        institutionName: customTenant.institutionName,
        isCentralDomain: false,
      } as T;
    }
    return {
      brand: 'TaleemPro',
      subdomain: 'payroll.technoevident.tech',
      institutionName: 'Techno Evident StaffPay',
      isCentralDomain: true,
    } as T;
  }

  if (path === '/api/auth/user-login' && method === 'POST') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const key = `user:${username.toLowerCase()}`;
    const locks = getLockMap();
    const rec = locks[key];
    if (rec?.lockedUntil && rec.lockedUntil > Date.now()) {
      throw new Error('Account temporarily locked due to 5 failed attempts. Try again in 30 minutes.');
    }
    const hostParam = typeof window !== 'undefined' ? window.location.host : '';
    const customTenant = findCustomDomainTenant(hostParam);
    const candidates = state.users.filter((u) => u.username.toLowerCase() === username.toLowerCase() && u.active);
    const ordered = customTenant
      ? [
          ...candidates.filter((u) => (u.tenantId || 'tenant-1') === customTenant.id || u.role === 'vendor'),
          ...candidates.filter((u) => (u.tenantId || 'tenant-1') !== customTenant.id && u.role !== 'vendor'),
        ]
      : candidates;
    const found = ordered.find((u) => u.passwordPlain === password);
    if (!found) {
      const next = (rec?.attempts || 0) + 1;
      locks[key] = { attempts: next, lockedUntil: next >= 5 ? Date.now() + 30 * 60000 : null };
      saveLockMap(locks);
      throw new Error(next >= 5 ? 'Too many failed attempts. Locked for 30 minutes.' : `Invalid username or password. ${5 - next} attempt(s) remaining.`);
    }
    delete locks[key];
    saveLockMap(locks);
    const activeTenant = getTenantById(state, found.tenantId || 'tenant-1');
    if (found.role !== 'vendor' && (activeTenant.licenseStatus === 'On Hold' || activeTenant.licenseStatus === 'Suspended')) {
      throw new Error(
        `Organization account is currently ${activeTenant.licenseStatus} pending subscription settlement. Please contact Techno Evident Support.`
      );
    }
    const user: AuthUser = { id: found.id, username: found.username, displayName: found.displayName, role: found.role, portal: 'user', branch: found.branch, tenantId: activeTenant.id };
    setSessionUser(user);
    return { token: `local_${found.id}`, user, tenant: activeTenant } as T;
  }

  if (path === '/api/auth/staff-login' && method === 'POST') {
    const employeeId = String(body.employeeId || '').trim().toUpperCase();
    const credential = String(body.credential || '').trim();
    const hostParam = typeof window !== 'undefined' ? window.location.host : '';
    const customTenant = findCustomDomainTenant(hostParam);
    const matchesEmployeeCred = (e: Employee) => {
      const credDigits = credential.replace(/\D+/g, '');
      const empDigits = (e.phone || '').replace(/\D+/g, '');
      const phoneMatch = Boolean(
        e.phone === credential ||
          (credDigits.length >= 7 &&
            empDigits.length >= 7 &&
            (empDigits === credDigits || empDigits.slice(-10) === credDigits.slice(-10)))
      );
      const effectivePin = e.portalPin || (empDigits ? empDigits.slice(-4) : '');
      return Boolean(phoneMatch || (effectivePin && effectivePin === credential));
    };
    const pool = state.employees.filter((e) => e.employeeId.toUpperCase() === employeeId && e.status === 'Active');
    const orderedPool = customTenant
      ? pool.filter((e) => (e.tenantId || 'tenant-1') === customTenant.id)
      : pool;
    const emp = orderedPool.find(matchesEmployeeCred) || (customTenant ? pool.find(matchesEmployeeCred) : undefined);
    if (!emp) {
      throw new Error('Invalid Employee ID or Mobile/PIN.');
    }
    const activeTenant = getTenantById(state, emp.tenantId || 'tenant-1');
    if (activeTenant.licenseStatus === 'On Hold' || activeTenant.licenseStatus === 'Suspended') {
      throw new Error(
        `Organization subscription is currently ${activeTenant.licenseStatus}. Self-service portal access is paused until reactivated.`
      );
    }
    const user: AuthUser = { id: emp.id, username: emp.employeeId, displayName: emp.name, role: 'employee', portal: 'login', employeeId: emp.employeeId, department: emp.department, designation: emp.designation, branch: emp.branch, tenantId: activeTenant.id };
    setSessionUser(user);
    return { token: `local_${emp.id}`, user, tenant: activeTenant } as T;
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

  const activeTenantId = currentUser.tenantId || 'tenant-1';
  const activeTenant = getTenantById(state, activeTenantId);

  if (currentUser.role !== 'vendor' && (activeTenant.licenseStatus === 'On Hold' || activeTenant.licenseStatus === 'Suspended')) {
    throw new Error(`Organization subscription is ${activeTenant.licenseStatus}. Please contact Techno Evident Support.`);
  }

  if (path === '/api/auth/me') {
    return { user: currentUser, tenant: activeTenant } as T;
  }

  const isSuperAdmin = currentUser.role === 'super_admin';
  const assertOperationalRole = () => {
    if (isSuperAdmin) {
      throw new Error('Super Admin (Nazim) is restricted to governance & setup. Delegate daily operations to Admin/Manager accounts.');
    }
  };

  if (path === '/api/bootstrap') {
    const caps = getPlanCapabilities(activeTenant.saasPlan, activeTenant.featureOverrides);
    const tShifts = state.shifts.filter((s) => (s.tenantId || 'tenant-1') === activeTenantId);
    const tEmployees = state.employees.filter((e) => (e.tenantId || 'tenant-1') === activeTenantId);
    const tDevices = state.devices.filter((d) => (d.tenantId || 'tenant-1') === activeTenantId);
    const tAttendance = state.attendance.filter((a) => (a.tenantId || 'tenant-1') === activeTenantId);
    const tCorrections = state.corrections.filter((c) => (c.tenantId || 'tenant-1') === activeTenantId);
    const tLeaves = state.leaves.filter((l) => (l.tenantId || 'tenant-1') === activeTenantId);
    const tReports = state.workReports.filter((w) => (w.tenantId || 'tenant-1') === activeTenantId);
    const tPayroll = state.payrollRuns.filter((p) => (p.tenantId || 'tenant-1') === activeTenantId);
    const tAudit = state.auditLogs.filter((a) => (a.tenantId || 'tenant-1') === activeTenantId);
    const tUsers = state.users.filter((u) => (u.tenantId || 'tenant-1') === activeTenantId);

    if (currentUser.portal === 'login' && currentUser.employeeId) {
      return {
        tenant: activeTenant,
        capabilities: caps,
        employee: tEmployees.find((e) => e.employeeId === currentUser.employeeId),
        shifts: tShifts,
        attendance: tAttendance.filter((a) => a.employeeId === currentUser.employeeId),
        leaves: tLeaves.filter((l) => l.employeeId === currentUser.employeeId),
        workReports: caps.dailyWorkReports ? tReports.filter((w) => w.employeeId === currentUser.employeeId) : [],
        payrollRuns: tPayroll.map((r) => ({ ...r, items: r.items.filter((i) => i.employeeId === currentUser.employeeId) })),
      } as T;
    }

    return {
      tenant: activeTenant,
      capabilities: caps,
      organizations: currentUser.role === 'vendor' ? buildOrgSummaries(state) : undefined,
      shifts: tShifts,
      employees: tEmployees,
      devices: caps.biometricIntegration ? tDevices : [],
      attendance: tAttendance,
      corrections: caps.attendanceCorrections ? tCorrections : [],
      leaves: caps.leaveManagement ? tLeaves : [],
      workReports: caps.dailyWorkReports ? tReports : [],
      payrollRuns: tPayroll,
      auditLogs: tAudit,
      staffAccounts: tUsers.map(({ passwordPlain: _p, ...rest }) => rest),
    } as T;
  }

  // Supreme Organizations CRUD & Switch
  if (path === '/api/organizations' && method === 'GET') {
    if (currentUser.role !== 'vendor') throw new Error('Supreme Vendor privilege required.');
    return { organizations: buildOrgSummaries(state), activeTenantId } as T;
  }

  if (path === '/api/organizations' && method === 'POST') {
    if (currentUser.role !== 'vendor') throw new Error('Supreme Vendor privilege required.');
    const instName = String(body.institutionName || '').trim();
    const subdomain = normalizeSub(String(body.subdomain || ''));
    const nazimUsername = String(body.nazimUsername || '').trim();
    const nazimPassword = String(body.nazimPassword || '');
    if (!instName || !subdomain || !nazimUsername) {
      throw new Error('Institution name, subdomain, and Nazim username are required.');
    }
    const pwCheck = validateStrongPassword(nazimPassword);
    if (!pwCheck.valid) throw new Error(pwCheck.error);
    if (state.users.some((u) => u.username.toLowerCase() === nazimUsername.toLowerCase())) {
      throw new Error('Nazim username is already registered.');
    }
    const newId = `tenant-${Date.now()}`;
    const branches = Array.isArray(body.branches) && body.branches.length > 0 ? body.branches : ['Main Campus'];
    const base = createDefaultTenant();
    const newTenant: TenantConfig = {
      ...base,
      id: newId,
      subdomain,
      brand: (body.brand as BrandKey) || 'TaleemPro',
      institutionName: instName,
      institutionAddress: String(body.institutionAddress || ''),
      institutionPhone: String(body.institutionPhone || ''),
      institutionEmail: String(body.institutionEmail || ''),
      saasPlan: (body.saasPlan as SaaSPlan) || 'Basic',
      licenseExpiry: String(body.licenseExpiry || '2027-03-31'),
      licenseStatus: 'Active',
      branches,
      featureOverrides: body.featureOverrides && typeof body.featureOverrides === 'object' ? body.featureOverrides : {},
      geofence: { ...base.geofence, label: `${branches[0]} Boundary` },
    };
    state.tenants.push(newTenant);
    state.users.push({
      tenantId: newId,
      id: `usr-${Date.now()}`,
      username: nazimUsername,
      displayName: String(body.nazimDisplayName || `${instName} Nazim`),
      role: 'super_admin',
      branch: branches[0],
      active: true,
      passwordPlain: nazimPassword,
    });
    state.shifts.push({
      tenantId: newId,
      id: `shift-${Date.now()}`,
      name: 'Morning Academic Shift',
      code: 'MRN-01',
      startTime: '08:30',
      endTime: '15:30',
      graceMinutes: 10,
      breakMinutes: 30,
      halfDayHours: 3.5,
      fullDayHours: 7,
      branch: branches[0],
    });
    addAuditLog(state, newId, currentUser.username, currentUser.role, 'ORG_CREATED', 'Supreme Vendor', `Onboarded client ${instName} (${subdomain}) on ${newTenant.saasPlan}`, 'Info');
    saveState(state);
    return { organization: buildOrgSummaries(state).find((o) => o.id === newId) } as T;
  }

  if (path.startsWith('/api/organizations/') && path.endsWith('/switch') && method === 'POST') {
    if (currentUser.role !== 'vendor') throw new Error('Supreme Vendor privilege required.');
    const targetId = path.split('/')[3];
    const target = state.tenants.find((t) => t.id === targetId);
    if (!target) throw new Error('Organization not found.');
    const updatedUser: AuthUser = { ...currentUser, tenantId: target.id };
    setSessionUser(updatedUser);
    return { ok: true, tenant: target, activeTenantId: target.id } as T;
  }

  if (
    (path.startsWith('/api/organizations/') && !path.endsWith('/switch') && !path.endsWith('/delete') && method === 'PUT') ||
    (path.startsWith('/api/organizations/') && path.endsWith('/update') && method === 'POST')
  ) {
    if (currentUser.role !== 'vendor') throw new Error('Supreme Vendor privilege required.');
    const targetId = path.split('/')[3];
    const target = state.tenants.find((t) => t.id === targetId);
    if (!target) throw new Error('Organization not found.');
    if (body.brand) target.brand = body.brand;
    if (body.saasPlan) target.saasPlan = body.saasPlan as SaaSPlan;
    if (body.subdomain) target.subdomain = normalizeSub(String(body.subdomain));
    if (body.institutionName) target.institutionName = String(body.institutionName).trim();
    if (body.institutionAddress !== undefined) target.institutionAddress = String(body.institutionAddress);
    if (body.institutionPhone !== undefined) target.institutionPhone = String(body.institutionPhone);
    if (body.institutionEmail !== undefined) target.institutionEmail = String(body.institutionEmail);
    if (body.licenseExpiry) target.licenseExpiry = String(body.licenseExpiry);
    if (body.licenseStatus) target.licenseStatus = body.licenseStatus;
    if (Array.isArray(body.branches) && body.branches.length > 0) target.branches = body.branches;
    if (body.featureOverrides && typeof body.featureOverrides === 'object') target.featureOverrides = body.featureOverrides;
    const nazim = state.users.find((u) => (u.tenantId || 'tenant-1') === targetId && u.role === 'super_admin');
    if (nazim) {
      if (body.nazimUsername && String(body.nazimUsername).trim()) {
        const nextU = String(body.nazimUsername).trim();
        if (state.users.some((u) => u.id !== nazim.id && u.username.toLowerCase() === nextU.toLowerCase())) {
          throw new Error('Nazim username is already registered.');
        }
        nazim.username = nextU;
      }
      if (body.nazimDisplayName) nazim.displayName = String(body.nazimDisplayName);
      const nextPass = String(body.nazimNewPassword || body.nazimPassword || '').trim();
      if (nextPass) {
        const pwCheck = validateStrongPassword(nextPass);
        if (!pwCheck.valid) throw new Error(pwCheck.error);
        nazim.passwordPlain = nextPass;
      }
    }
    saveState(state);
    return { organization: buildOrgSummaries(state).find((o) => o.id === targetId), tenant: target } as T;
  }

  if (
    (path.startsWith('/api/organizations/') && method === 'DELETE') ||
    (path.startsWith('/api/organizations/') && path.endsWith('/delete') && method === 'POST')
  ) {
    if (currentUser.role !== 'vendor') throw new Error('Supreme Vendor privilege required.');
    const targetId = path.split('/')[3];
    if (targetId === 'tenant-1') throw new Error('Primary system organization cannot be deleted.');
    state.tenants = state.tenants.filter((t) => t.id !== targetId);
    state.users = state.users.filter((u) => u.tenantId !== targetId);
    state.shifts = state.shifts.filter((s) => s.tenantId !== targetId);
    state.employees = state.employees.filter((e) => e.tenantId !== targetId);
    state.devices = state.devices.filter((d) => d.tenantId !== targetId);
    state.attendance = state.attendance.filter((a) => a.tenantId !== targetId);
    state.corrections = state.corrections.filter((c) => c.tenantId !== targetId);
    state.leaves = state.leaves.filter((l) => l.tenantId !== targetId);
    state.workReports = state.workReports.filter((w) => w.tenantId !== targetId);
    state.payrollRuns = state.payrollRuns.filter((p) => p.tenantId !== targetId);
    state.auditLogs = state.auditLogs.filter((a) => a.tenantId !== targetId);
    if (currentUser.tenantId === targetId) {
      setSessionUser({ ...currentUser, tenantId: 'tenant-1' });
    }
    saveState(state);
    return { ok: true } as T;
  }

  if (path === '/api/tenant' && method === 'PUT') {
    if (currentUser.role !== 'vendor') throw new Error('Supreme Vendor privilege required.');
    if (body.subdomain && String(body.subdomain).trim()) {
      const nextSub = normalizeSub(String(body.subdomain));
      if (state.tenants.some((t) => t.id !== activeTenant.id && t.subdomain.toLowerCase() === nextSub)) {
        throw new Error('Subdomain already belongs to another organization.');
      }
      activeTenant.subdomain = nextSub;
    }
    if (body.licenseExpiry && !/^\d{4}-\d{2}-\d{2}$/.test(String(body.licenseExpiry))) {
      throw new Error('License expiry must use YYYY-MM-DD format.');
    }
    if (body.brand) activeTenant.brand = body.brand;
    if (body.saasPlan) activeTenant.saasPlan = body.saasPlan as SaaSPlan;
    if (body.licenseExpiry) activeTenant.licenseExpiry = body.licenseExpiry;
    if (body.licenseStatus) activeTenant.licenseStatus = body.licenseStatus;
    if (body.institutionName) activeTenant.institutionName = String(body.institutionName).trim();
    if (body.institutionAddress !== undefined) activeTenant.institutionAddress = body.institutionAddress;
    if (body.institutionPhone !== undefined) activeTenant.institutionPhone = body.institutionPhone;
    if (body.institutionEmail !== undefined) activeTenant.institutionEmail = body.institutionEmail;
    if (Array.isArray(body.branches) && body.branches.length > 0) activeTenant.branches = body.branches;
    if (body.featureOverrides && typeof body.featureOverrides === 'object') activeTenant.featureOverrides = body.featureOverrides;
    const nazim = state.users.find((u) => (u.tenantId || 'tenant-1') === activeTenantId && u.role === 'super_admin');
    const nextPass = String(body.nazimNewPassword || body.nazimPassword || '').trim();
    if (nextPass) {
      const pwCheck = validateStrongPassword(nextPass);
      if (!pwCheck.valid) throw new Error(pwCheck.error);
    }
    if (nazim) {
      if (body.nazimUsername && String(body.nazimUsername).trim()) {
        const nextU = String(body.nazimUsername).trim();
        if (state.users.some((u) => u.id !== nazim.id && u.username.toLowerCase() === nextU.toLowerCase())) {
          throw new Error('Nazim username already exists.');
        }
        nazim.username = nextU;
      }
      if (body.nazimDisplayName && String(body.nazimDisplayName).trim()) nazim.displayName = String(body.nazimDisplayName).trim();
      if (nextPass) nazim.passwordPlain = nextPass;
    } else if (body.nazimUsername && String(body.nazimUsername).trim() && nextPass) {
      const nextU = String(body.nazimUsername).trim();
      if (state.users.some((u) => u.username.toLowerCase() === nextU.toLowerCase())) {
        throw new Error('Nazim username already exists.');
      }
      state.users.push({
        tenantId: activeTenantId,
        id: `usr-${Date.now()}`,
        username: nextU,
        displayName: String(body.nazimDisplayName || `${activeTenant.institutionName} Nazim`),
        role: 'super_admin',
        branch: activeTenant.branches[0] || 'Main Campus',
        active: true,
        passwordPlain: nextPass,
      });
    }
    saveState(state);
    return { tenant: activeTenant, capabilities: getPlanCapabilities(activeTenant.saasPlan, activeTenant.featureOverrides) } as T;
  }

  if (path === '/api/settings' && method === 'PUT') {
    const existingOverrides = activeTenant.featureOverrides;
    Object.assign(activeTenant, {
      ...body,
      featureOverrides: existingOverrides,
      geofence: body.geofence ? { ...activeTenant.geofence, ...body.geofence } : activeTenant.geofence,
      payrollRules: body.payrollRules ? { ...activeTenant.payrollRules, ...body.payrollRules } : activeTenant.payrollRules,
      leavePolicy: body.leavePolicy ? defaultLeavePolicy({ ...(activeTenant.leavePolicy || {}), ...body.leavePolicy }) : activeTenant.leavePolicy,
    });
    saveState(state);
    return { tenant: activeTenant } as T;
  }

  if (path === '/api/employees' && method === 'POST') {
    assertOperationalRole();
    const cleanId = String(body.employeeId || '').trim().toUpperCase();
    if (!cleanId || !String(body.name || '').trim()) {
      throw new Error('Employee ID and Name are required.');
    }
    if (state.employees.some((e) => (e.tenantId || 'tenant-1') === activeTenantId && e.employeeId.toUpperCase() === cleanId)) {
      throw new Error('Employee ID already exists.');
    }
    const phoneDigits = String(body.phone || '').replace(/\D+/g, '');
    const emp: Employee & ScopedItem = {
      tenantId: activeTenantId,
      id: `emp-${Date.now()}`,
      ...body,
      employeeId: cleanId,
      name: String(body.name).trim(),
      status: body.status || 'Active',
      joinedDate: body.joinedDate || getLocalTodayDate(),
      portalPin: (body.portalPin && String(body.portalPin).trim()) || (phoneDigits ? phoneDigits.slice(-4) : '1234'),
    };
    state.employees.push(emp);
    saveState(state);
    return emp as T;
  }

  if (path.startsWith('/api/employees/') && method === 'PUT') {
    assertOperationalRole();
    const id = path.split('/').pop();
    const emp = state.employees.find((e) => e.id === id && (e.tenantId || 'tenant-1') === activeTenantId);
    if (!emp) throw new Error('Employee not found.');
    Object.assign(emp, {
      name: body.name ?? emp.name,
      guardianName: body.guardianName ?? emp.guardianName,
      gender: body.gender ?? emp.gender,
      phone: body.phone ?? emp.phone,
      email: body.email ?? emp.email,
      department: body.department ?? emp.department,
      designation: body.designation ?? emp.designation,
      branch: body.branch ?? emp.branch,
      shiftId: body.shiftId ?? emp.shiftId,
      monthlySalary: body.monthlySalary !== undefined ? Number(body.monthlySalary) : emp.monthlySalary,
      biometricId: body.biometricId ?? emp.biometricId,
      bankName: body.bankName ?? emp.bankName,
      accountNo: body.accountNo ?? emp.accountNo,
      ifsc: body.ifsc ?? emp.ifsc,
      pan: body.pan ?? emp.pan,
      uan: body.uan ?? emp.uan,
      academicYear: body.academicYear ?? emp.academicYear,
      status: body.status ?? emp.status,
      portalPin: body.portalPin || emp.portalPin,
    });
    saveState(state);
    return emp as T;
  }

  if (path.startsWith('/api/employees/') && method === 'DELETE') {
    assertOperationalRole();
    const id = path.split('/').pop();
    state.employees = state.employees.filter((e) => !(e.id === id && (e.tenantId || 'tenant-1') === activeTenantId));
    saveState(state);
    return { ok: true } as T;
  }

  if (path === '/api/employees/import-csv' && method === 'POST') {
    assertOperationalRole();
    const cleanedCsv = String(body.csvText || '').replace(/^\uFEFF/, '');
    const lines = cleanedCsv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let imported = 0;
    let updated = 0;
    const tenantShifts = state.shifts.filter((s) => (s.tenantId || 'tenant-1') === activeTenantId);
    const istToday = getLocalTodayDate();
    for (let i = 1; i < lines.length; i++) {
      const c = parseCsvLine(lines[i]);
      if (c.length < 2 || !c[0] || !c[1]) continue;
      const cleanEmpId = c[0].trim().toUpperCase();
      const matchedShift =
        tenantShifts.find(
          (s) =>
            s.code.toLowerCase() === (c[8] || '').toLowerCase() ||
            s.name.toLowerCase().includes((c[8] || '').toLowerCase())
        ) || tenantShifts[0];
      const phoneDigits = (c[4] || '').replace(/\D+/g, '');
      const existingIdx = state.employees.findIndex(
        (e) => (e.tenantId || 'tenant-1') === activeTenantId && e.employeeId.toUpperCase() === cleanEmpId
      );
      const record: Employee & ScopedItem = {
        tenantId: activeTenantId,
        id: existingIdx >= 0 ? state.employees[existingIdx].id : `emp-${Date.now()}-${i}`,
        employeeId: cleanEmpId,
        name: c[1].trim(),
        guardianName: (c[2] || '').trim(),
        gender: c[3] === 'Female' ? 'Female' : c[3] === 'Other' ? 'Other' : 'Male',
        phone: (c[4] || '').trim(),
        email: (c[5] || '').trim(),
        department: (c[6] || 'General').trim(),
        designation: (c[7] || 'Staff').trim(),
        branch: existingIdx >= 0 ? state.employees[existingIdx].branch : (activeTenant.branches[0] || 'Main Campus'),
        shiftId: matchedShift?.id || 'shift-morning',
        monthlySalary: Number(c[9]) || 25000,
        biometricId: (c[10] || '').trim(),
        bankName: (c[11] || '').trim(),
        accountNo: (c[12] || '').trim(),
        ifsc: (c[13] || '').trim().toUpperCase(),
        pan: (c[14] || '').trim().toUpperCase(),
        uan: (c[15] || '').trim(),
        academicYear: (c[16] || '2026-2027').trim(),
        status: existingIdx >= 0 ? state.employees[existingIdx].status : 'Active',
        joinedDate: existingIdx >= 0 ? state.employees[existingIdx].joinedDate : istToday,
        portalPin: existingIdx >= 0 ? state.employees[existingIdx].portalPin : (phoneDigits ? phoneDigits.slice(-4) : '1234'),
      };
      if (existingIdx >= 0) {
        state.employees[existingIdx] = record;
        updated++;
      } else {
        state.employees.push(record);
        imported++;
      }
    }
    saveState(state);
    return { imported, updated, employees: state.employees.filter((e) => (e.tenantId || 'tenant-1') === activeTenantId) } as T;
  }

  if (path === '/api/shifts' && method === 'POST') {
    const s: Shift & ScopedItem = {
      tenantId: activeTenantId,
      id: `shift-${Date.now()}`,
      name: String(body.name || '').trim(),
      code: String(body.code || 'SHF-01').trim().toUpperCase(),
      startTime: body.startTime || '09:00',
      endTime: body.endTime || '17:00',
      graceMinutes: Number(body.graceMinutes ?? activeTenant.payrollRules.lateGraceMinutes ?? 10),
      breakMinutes: Number(body.breakMinutes ?? 30),
      halfDayHours: Number(body.halfDayHours ?? 4),
      fullDayHours: Number(body.fullDayHours ?? 8),
      branch: body.branch || activeTenant.branches[0] || 'Main Campus',
    };
    state.shifts.push(s);
    saveState(state);
    return s as T;
  }

  if (path.startsWith('/api/shifts/') && method === 'PUT') {
    const id = path.split('/').pop();
    const s = state.shifts.find((x) => x.id === id && (x.tenantId || 'tenant-1') === activeTenantId);
    if (!s) throw new Error('Shift not found.');
    Object.assign(s, {
      name: body.name ?? s.name,
      code: body.code ? String(body.code).toUpperCase() : s.code,
      startTime: body.startTime ?? s.startTime,
      endTime: body.endTime ?? s.endTime,
      graceMinutes: body.graceMinutes !== undefined ? Number(body.graceMinutes) : s.graceMinutes,
      breakMinutes: body.breakMinutes !== undefined ? Number(body.breakMinutes) : s.breakMinutes,
      halfDayHours: body.halfDayHours !== undefined ? Number(body.halfDayHours) : s.halfDayHours,
      fullDayHours: body.fullDayHours !== undefined ? Number(body.fullDayHours) : s.fullDayHours,
      branch: body.branch ?? s.branch,
    });
    saveState(state);
    return s as T;
  }

  if (path.startsWith('/api/shifts/') && method === 'DELETE') {
    const id = path.split('/').pop();
    state.shifts = state.shifts.filter((s) => !(s.id === id && (s.tenantId || 'tenant-1') === activeTenantId));
    saveState(state);
    return { ok: true } as T;
  }

  if (path === '/api/attendance/manual' && method === 'POST') {
    assertOperationalRole();
    const emp = state.employees.find((e) => e.employeeId === body.employeeId && (e.tenantId || 'tenant-1') === activeTenantId);
    if (!emp) throw new Error('Employee not found.');
    const shift = state.shifts.find((s) => s.id === emp.shiftId);
    const isOff = body.status === 'Absent' || body.status === 'On Leave';
    const m = computeMetrics(
      isOff ? null : body.signIn,
      isOff ? null : body.signOut,
      shift,
      shift?.breakMinutes || 0,
      activeTenant.payrollRules.lateGraceMinutes
    );
    const existingIdx = state.attendance.findIndex(
      (a) => (a.tenantId || 'tenant-1') === activeTenantId && a.employeeId === emp.employeeId && a.date === body.date
    );
    const rec: AttendanceRecord & ScopedItem = {
      tenantId: activeTenantId,
      id: existingIdx >= 0 ? state.attendance[existingIdx].id : `att-${Date.now()}`,
      employeeId: emp.employeeId,
      employeeName: emp.name,
      biometricId: emp.biometricId,
      branch: emp.branch,
      date: body.date,
      shiftId: emp.shiftId,
      signIn: isOff ? null : body.signIn,
      signOut: isOff ? null : body.signOut,
      breakMinutes: shift?.breakMinutes || 0,
      workingMinutes: isOff ? 0 : m.workingMinutes,
      lateMinutes: isOff ? 0 : m.lateMinutes,
      overtimeMinutes: isOff ? 0 : m.overtimeMinutes,
      status: body.status || m.status,
      source: 'Manual',
    };
    if (existingIdx >= 0) state.attendance[existingIdx] = rec;
    else state.attendance.unshift(rec);
    saveState(state);
    return rec as T;
  }

  if (path === '/api/attendance/gps-checkin' && method === 'POST') {
    const emp = state.employees.find((e) => e.employeeId === currentUser.employeeId && (e.tenantId || 'tenant-1') === activeTenantId);
    if (!emp) throw new Error('Employee not found.');
    const geo = activeTenant.geofence;
    let dist = 0;
    if (geo.enabled && (body.action === 'checkin' || body.action === 'checkout')) {
      if (typeof body.latitude !== 'number' || typeof body.longitude !== 'number') {
        throw new Error('GPS coordinates are required for campus geofence verification.');
      }
      dist = calculateDistanceMeters(body.latitude, body.longitude, geo.latitude, geo.longitude);
      if (dist > geo.radiusMeters) {
        throw new Error(`Outside campus geofence (${dist}m away; allowed radius is ${geo.radiusMeters}m).`);
      }
    }
    const now = new Date();
    const { date: todayStr, time: nowHHMM } = formatIstDateTime(now);
    const shift = state.shifts.find((s) => s.id === emp.shiftId);
    let att = state.attendance.find((a) => a.employeeId === emp.employeeId && a.date === todayStr && (a.tenantId || 'tenant-1') === activeTenantId);
    if (body.action === 'checkin') {
      if (att && att.signIn) throw new Error('You have already checked in today.');
      const m = computeMetrics(nowHHMM, null, shift, 0, activeTenant.payrollRules.lateGraceMinutes);
      att = {
        tenantId: activeTenantId,
        id: att ? att.id : `att-${Date.now()}`,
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
        lateMinutes: m.lateMinutes,
        overtimeMinutes: 0,
        status: m.status,
        source: 'GPS Mobile',
        gpsCoordinates: { lat: body.latitude ?? geo.latitude, lng: body.longitude ?? geo.longitude, distanceMeters: dist },
        rawPunches: [nowHHMM],
      };
      const idx = state.attendance.findIndex((a) => a.id === att!.id);
      if (idx >= 0) state.attendance[idx] = att;
      else state.attendance.unshift(att);
    } else if (body.action === 'break_start') {
      if (!att || !att.signIn) throw new Error('Check in first before starting break.');
      if (att.breakActiveSince) throw new Error('Break is already active.');
      att.breakActiveSince = now.toISOString();
    } else if (body.action === 'break_end') {
      if (!att || !att.breakActiveSince) throw new Error('No active break found.');
      const diffMins = Math.max(1, Math.round((now.getTime() - new Date(att.breakActiveSince).getTime()) / 60000));
      att.breakMinutes = (att.breakMinutes || 0) + diffMins;
      att.breakActiveSince = null;
    } else if (body.action === 'checkout') {
      if (!att || !att.signIn) throw new Error('Check in first before checking out.');
      if (att.breakActiveSince) {
        const diffMins = Math.max(1, Math.round((now.getTime() - new Date(att.breakActiveSince).getTime()) / 60000));
        att.breakMinutes = (att.breakMinutes || 0) + diffMins;
        att.breakActiveSince = null;
      }
      att.signOut = nowHHMM;
      const m = computeMetrics(att.signIn, att.signOut, shift, att.breakMinutes, activeTenant.payrollRules.lateGraceMinutes);
      att.workingMinutes = m.workingMinutes;
      att.lateMinutes = m.lateMinutes;
      att.overtimeMinutes = m.overtimeMinutes;
      att.status = m.status;
      att.rawPunches = [...(att.rawPunches || [att.signIn]), nowHHMM];
    }
    saveState(state);
    return { attendance: att, distanceMeters: dist } as T;
  }

  if (path === '/api/biometric_push.php' && method === 'POST') {
    const dev = state.devices.find(
      (d) =>
        (body.serialNumber && d.serialNumber === String(body.serialNumber).toUpperCase()) ||
        (body.pushToken && d.pushToken === body.pushToken)
    );
    if (dev && (dev.status === 'Disabled' || dev.status === 'Offline')) {
      throw new Error(`DEVICE_DISABLED: Biometric terminal ${dev.serialNumber} is ${dev.status}. Incoming punches are blocked.`);
    }
    const targetTenantId = dev?.tenantId || activeTenantId;
    const targetTenant = getTenantById(state, targetTenantId);
    if (targetTenant.licenseStatus === 'On Hold' || targetTenant.licenseStatus === 'Suspended') {
      throw new Error(`Subscription ${targetTenant.licenseStatus}: Biometric sync paused.`);
    }
    const cleanBioId = String(body.biometricId || '').trim();
    const emp = state.employees.find(
      (e) => e.biometricId === cleanBioId && e.status === 'Active' && (e.tenantId || 'tenant-1') === targetTenantId
    );
    if (!emp) throw new Error(`No active employee mapped to Biometric ID "${cleanBioId}".`);
    const { date: dateStr, time: timeStr } = formatIstDateTime(body.timestamp);
    const shift = state.shifts.find((s) => s.id === emp.shiftId);
    const existingIdx = state.attendance.findIndex(
      (a) => (a.tenantId || 'tenant-1') === targetTenantId && a.employeeId === emp.employeeId && a.date === dateStr
    );
    let rec: AttendanceRecord & ScopedItem;
    if (existingIdx >= 0) {
      const existing = state.attendance[existingIdx];
      const punches = [...new Set([...(existing.rawPunches || []), ...(existing.signIn ? [existing.signIn] : []), timeStr])].sort();
      const signIn = punches[0];
      const signOut = punches.length > 1 ? punches[punches.length - 1] : null;
      const m = computeMetrics(signIn, signOut, shift, existing.breakMinutes || 0, targetTenant.payrollRules.lateGraceMinutes);
      rec = { ...existing, signIn, signOut, ...m, source: 'Biometric Cloud', deviceSerial: dev?.serialNumber || body.serialNumber, rawPunches: punches };
      state.attendance[existingIdx] = rec;
    } else {
      const m = computeMetrics(timeStr, null, shift, shift?.breakMinutes || 0, targetTenant.payrollRules.lateGraceMinutes);
      rec = {
        tenantId: targetTenantId,
        id: `att-${Date.now()}`,
        employeeId: emp.employeeId,
        employeeName: emp.name,
        biometricId: emp.biometricId,
        branch: emp.branch,
        date: dateStr,
        shiftId: emp.shiftId,
        signIn: timeStr,
        signOut: null,
        breakMinutes: shift?.breakMinutes || 0,
        ...m,
        source: 'Biometric Cloud',
        deviceSerial: dev?.serialNumber || body.serialNumber,
        rawPunches: [timeStr],
      };
      state.attendance.unshift(rec);
    }
    if (dev) {
      dev.lastSyncAt = new Date().toISOString();
      dev.totalPunchesSynced += 1;
    }
    saveState(state);
    return { ok: true, device: dev, attendance: rec } as T;
  }

  if (path === '/api/payroll/generate' && method === 'POST') {
    assertOperationalRole();
    const existing = state.payrollRuns.find((r) => (r.tenantId || 'tenant-1') === activeTenantId && r.month === body.month);
    if (existing?.status === 'Approved') {
      throw new Error('Payroll for this month is already Approved & Locked. Reopen first to recalculate.');
    }
    const tEmps = state.employees.filter((e) => (e.tenantId || 'tenant-1') === activeTenantId);
    const tAtt = state.attendance.filter((a) => (a.tenantId || 'tenant-1') === activeTenantId);
    const tLvs = state.leaves.filter((l) => (l.tenantId || 'tenant-1') === activeTenantId);
    const run = { ...computeLocalPayrollRun(body.month, body.academicYear || '2026-2027', tEmps, tAtt, tLvs, activeTenant, currentUser.username, 'Draft'), tenantId: activeTenantId };
    state.payrollRuns = state.payrollRuns.filter((r) => !((r.tenantId || 'tenant-1') === activeTenantId && r.month === body.month));
    state.payrollRuns.unshift(run);
    saveState(state);
    return run as T;
  }

  if (path.startsWith('/api/payroll/') && path.endsWith('/status') && method === 'PUT') {
    assertOperationalRole();
    const id = path.split('/')[3];
    const run = state.payrollRuns.find((r) => r.id === id && (r.tenantId || 'tenant-1') === activeTenantId);
    if (!run) throw new Error('Payroll run not found.');
    if (run.status === 'Approved' && body.status === 'Draft' && currentUser.role !== 'vendor' && currentUser.role !== 'super_admin') {
      throw new Error('Only Supreme Admin or Super Admin (Nazim) can reopen an Approved payroll.');
    }
    run.status = body.status;
    saveState(state);
    return run as T;
  }

  if (path === '/api/leaves' && method === 'POST') {
    if (currentUser.portal === 'user') assertOperationalRole();
    const empId = currentUser.portal === 'login' ? currentUser.employeeId : body.employeeId;
    const emp = state.employees.find((e) => e.employeeId === empId && (e.tenantId || 'tenant-1') === activeTenantId);
    if (!emp) throw new Error('Employee not found.');
    if (!body.fromDate || !body.toDate) throw new Error('From date and To date are required.');
    if (body.toDate < body.fromDate) throw new Error('To date cannot be earlier than From date.');
    const fromD = new Date(`${body.fromDate}T00:00:00Z`);
    const toD = new Date(`${body.toDate}T00:00:00Z`);
    const days = !isNaN(fromD.getTime()) && !isNaN(toD.getTime()) ? Math.max(1, Math.round((toD.getTime() - fromD.getTime()) / 86400000) + 1) : 1;
    const initialStatus = currentUser.portal === 'user' && body.status === 'Approved' ? 'Approved' : 'Pending';
    const lv: LeaveRequest & ScopedItem = { tenantId: activeTenantId, id: `lv-${Date.now()}`, employeeId: emp.employeeId, employeeName: emp.name, department: emp.department, leaveType: body.leaveType || 'Casual', fromDate: body.fromDate, toDate: body.toDate, days, reason: body.reason || '', status: initialStatus, appliedAt: new Date().toISOString() };
    state.leaves.unshift(lv);
    if (initialStatus === 'Approved') {
      syncLocalApprovedLeaveToAttendance(state, activeTenantId, emp, lv.fromDate, lv.toDate);
    }
    saveState(state);
    return lv as T;
  }

  if (path.startsWith('/api/leaves/') && method === 'PUT') {
    assertOperationalRole();
    const id = path.split('/').pop();
    const lv = state.leaves.find((l) => l.id === id && (l.tenantId || 'tenant-1') === activeTenantId);
    if (!lv) throw new Error('Leave request not found.');
    lv.status = body.status;
    if (body.status === 'Approved') {
      const emp = state.employees.find((e) => e.employeeId === lv.employeeId && (e.tenantId || 'tenant-1') === activeTenantId);
      if (emp) syncLocalApprovedLeaveToAttendance(state, activeTenantId, emp, lv.fromDate, lv.toDate);
    }
    saveState(state);
    return lv as T;
  }

  if (path.startsWith('/api/leaves/') && method === 'DELETE') {
    assertOperationalRole();
    const id = path.split('/').pop();
    state.leaves = state.leaves.filter((l) => !(l.id === id && (l.tenantId || 'tenant-1') === activeTenantId));
    saveState(state);
    return { ok: true } as T;
  }

  if (path === '/api/work-reports' && method === 'POST') {
    if (currentUser.portal === 'user') assertOperationalRole();
    const emp = state.employees.find((e) => e.employeeId === currentUser.employeeId && (e.tenantId || 'tenant-1') === activeTenantId);
    const wr: WorkReport & ScopedItem = { tenantId: activeTenantId, id: `wr-${Date.now()}`, employeeId: currentUser.employeeId || '', employeeName: emp?.name || currentUser.displayName, department: emp?.department || '', date: body.date || getLocalTodayDate(), summary: body.summary, tasksCompleted: body.tasksCompleted, hoursSpent: Number(body.hoursSpent || 7), submittedAt: new Date().toISOString() };
    state.workReports.unshift(wr);
    saveState(state);
    return wr as T;
  }

  if (path === '/api/attendance/correction' && method === 'POST') {
    assertOperationalRole();
    const att = state.attendance.find((a) => a.id === body.attendanceId && (a.tenantId || 'tenant-1') === activeTenantId);
    if (!att) throw new Error('Attendance record not found.');
    const shift = state.shifts.find((s) => s.id === att.shiftId);
    const m = computeMetrics(body.newSignIn, body.newSignOut, shift, att.breakMinutes, activeTenant.payrollRules.lateGraceMinutes);
    state.corrections.unshift({
      tenantId: activeTenantId,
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
    assertOperationalRole();
    const dev: BiometricDevice & ScopedItem = {
      tenantId: activeTenantId,
      id: `dev-${Date.now()}`, deviceName: body.deviceName, serialNumber: String(body.serialNumber || '').toUpperCase(),
      brand: body.brand || 'eSSL', model: body.model || 'Cloud Terminal', branch: body.branch || activeTenant.branches[0] || 'Main Campus',
      location: body.location || 'Main Gate', pushToken: `te_bio_${Date.now().toString(16)}`,
      lastSyncAt: null, status: 'Online', totalPunchesSynced: 0,
    };
    state.devices.push(dev);
    saveState(state);
    return dev as T;
  }

  if (path.startsWith('/api/biometric/devices/') && method === 'PUT') {
    assertOperationalRole();
    const id = path.split('/').pop();
    const dev = state.devices.find((d) => d.id === id && (d.tenantId || 'tenant-1') === activeTenantId);
    if (!dev) throw new Error('Device not found.');
    Object.assign(dev, {
      deviceName: body.deviceName ?? dev.deviceName,
      serialNumber: body.serialNumber ? String(body.serialNumber).toUpperCase() : dev.serialNumber,
      brand: body.brand ?? dev.brand,
      model: body.model ?? dev.model,
      branch: body.branch ?? dev.branch,
      location: body.location ?? dev.location,
      status: body.status ?? dev.status,
    });
    saveState(state);
    return dev as T;
  }

  if (path.startsWith('/api/biometric/devices/') && method === 'DELETE') {
    assertOperationalRole();
    const id = path.split('/').pop();
    state.devices = state.devices.filter((d) => !(d.id === id && (d.tenantId || 'tenant-1') === activeTenantId));
    saveState(state);
    return { ok: true } as T;
  }

  if (path === '/api/biometric/map-employee' && method === 'POST') {
    assertOperationalRole();
    const emp = state.employees.find((e) => e.employeeId === body.employeeId && (e.tenantId || 'tenant-1') === activeTenantId);
    if (emp) emp.biometricId = String(body.biometricId || '').trim();
    saveState(state);
    return emp as T;
  }

  if (path === '/api/biometric/import' && method === 'POST') {
    assertOperationalRole();
    if (body.deviceSerial && body.deviceSerial !== 'USB-OFFLINE') {
      const targetDev = state.devices.find((d) => (d.tenantId || 'tenant-1') === activeTenantId && d.serialNumber === body.deviceSerial);
      if (targetDev && (targetDev.status === 'Disabled' || targetDev.status === 'Offline')) {
        throw new Error(`DEVICE_DISABLED: Selected device "${targetDev.deviceName}" is ${targetDev.status}.`);
      }
    }
    const lines = String(body.rawLogText || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    let matchedRecords = 0;
    let totalPunchesParsed = 0;
    const unmatchedIds: string[] = [];
    const grouped = new Map<string, string[]>();
    for (const line of lines) {
      if (/^(biometric|emp|user|id|pin|enroll)/i.test(line) && /(date|time|punch)/i.test(line)) continue;
      const parts = line.includes(',') ? parseCsvLine(line) : line.split(/[\t;]+|\s+/);
      if (parts.length < 2) continue;
      const bioId = parts[0].trim().replace(/^0+/, '') || parts[0].trim();
      const rest = parts.slice(1).join(' ');
      const dm = rest.match(/(\d{4}-\d{2}-\d{2})/);
      const tm = rest.match(/(\d{1,2}:\d{2})/);
      if (bioId && dm && tm) {
        totalPunchesParsed++;
        const key = `${bioId}::${dm[1]}`;
        const list = grouped.get(key) || [];
        const [hh, mm] = tm[1].split(':');
        list.push(`${hh.padStart(2, '0')}:${mm}`);
        grouped.set(key, list);
      }
    }
    for (const [key, times] of grouped.entries()) {
      const [bioId, date] = key.split('::');
      const emp = state.employees.find(
        (e) =>
          (e.tenantId || 'tenant-1') === activeTenantId &&
          (e.biometricId === bioId || e.employeeId.toUpperCase() === bioId.toUpperCase())
      );
      if (!emp) {
        if (!unmatchedIds.includes(bioId)) unmatchedIds.push(bioId);
        continue;
      }
      const sorted = [...new Set(times)].sort();
      const signIn = sorted[0];
      const signOut = sorted.length > 1 ? sorted[sorted.length - 1] : null;
      const shift = state.shifts.find((s) => s.id === emp.shiftId);
      const m = computeMetrics(signIn, signOut, shift, shift?.breakMinutes || 0, activeTenant.payrollRules.lateGraceMinutes);
      const existingIdx = state.attendance.findIndex(
        (a) => (a.tenantId || 'tenant-1') === activeTenantId && a.employeeId === emp.employeeId && a.date === date
      );
      const rec: AttendanceRecord & ScopedItem = {
        tenantId: activeTenantId,
        id: existingIdx >= 0 ? state.attendance[existingIdx].id : `att-${Date.now()}-${matchedRecords}`,
        employeeId: emp.employeeId,
        employeeName: emp.name,
        biometricId: emp.biometricId,
        branch: emp.branch,
        date,
        shiftId: emp.shiftId,
        signIn,
        signOut,
        breakMinutes: shift?.breakMinutes || 0,
        ...m,
        source: 'Biometric USB',
        deviceSerial: body.deviceSerial || 'USB-IMPORT',
        rawPunches: sorted,
      };
      if (existingIdx >= 0) state.attendance[existingIdx] = rec;
      else state.attendance.unshift(rec);
      matchedRecords++;
    }
    if (body.deviceSerial) {
      const dev = state.devices.find((d) => (d.tenantId || 'tenant-1') === activeTenantId && d.serialNumber === body.deviceSerial);
      if (dev) {
        dev.lastSyncAt = new Date().toISOString();
        dev.totalPunchesSynced += totalPunchesParsed;
      }
    }
    saveState(state);
    return { totalPunchesParsed, matchedRecords, unmatchedIds, attendance: state.attendance.filter((a) => (a.tenantId || 'tenant-1') === activeTenantId) } as T;
  }

  if (path === '/api/staff-accounts' && method === 'POST') {
    const pwCheck = validateStrongPassword(String(body.password || ''));
    if (!pwCheck.valid) throw new Error(pwCheck.error);
    const newU: LocalUserAccount = {
      tenantId: activeTenantId,
      id: `usr-${Date.now()}`, username: body.username, displayName: body.displayName || body.username,
      role: body.role === 'super_admin' || body.role === 'manager' ? body.role : 'admin', branch: body.branch || activeTenant.branches[0] || 'Main Campus',
      active: true, passwordPlain: body.password,
    };
    state.users.push(newU);
    saveState(state);
    return newU as T;
  }

  if (path.startsWith('/api/staff-accounts/') && method === 'PUT') {
    const id = path.split('/').pop();
    const u = state.users.find((x) => x.id === id && (x.tenantId || 'tenant-1') === activeTenantId);
    if (!u) throw new Error('Account not found.');
    if (body.newPassword) {
      const pwCheck = validateStrongPassword(String(body.newPassword));
      if (!pwCheck.valid) throw new Error(pwCheck.error);
      u.passwordPlain = String(body.newPassword);
    }
    if (typeof body.active === 'boolean') u.active = body.active;
    if (body.displayName) u.displayName = String(body.displayName);
    if (body.branch) u.branch = String(body.branch);
    if (body.role && ['super_admin', 'admin', 'manager'].includes(body.role)) u.role = body.role;
    saveState(state);
    return { ok: true } as T;
  }

  if (
    (path.startsWith('/api/staff-accounts/') && method === 'DELETE') ||
    (path.startsWith('/api/staff-accounts/') && path.endsWith('/delete') && method === 'POST')
  ) {
    const parts = path.split('/');
    const id = parts[3];
    const u = state.users.find((x) => x.id === id && (x.tenantId || 'tenant-1') === activeTenantId);
    if (!u) throw new Error('Account not found.');
    if (u.role === 'vendor' || u.id === currentUser.id) {
      throw new Error('Cannot delete Supreme Vendor account or currently signed-in user.');
    }
    state.users = state.users.filter((x) => x.id !== id);
    saveState(state);
    return { ok: true } as T;
  }

  if (path.startsWith('/api/payroll/') && path.endsWith('/item') && method === 'PUT') {
    assertOperationalRole();
    const id = path.split('/')[3];
    const run = state.payrollRuns.find((r) => r.id === id && (r.tenantId || 'tenant-1') === activeTenantId);
    if (run?.status === 'Approved') throw new Error('Approved payroll run is locked. Reopen first to edit allowances.');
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
