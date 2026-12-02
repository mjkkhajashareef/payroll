import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AttendanceCorrection,
  AttendanceRecord,
  BiometricDevice,
  Employee,
  LeavePolicy,
  LeaveRequest,
  PayrollLineItem,
  PayrollRun,
  SecurityAuditLog,
  Shift,
  TenantConfig,
  UserRole,
  WorkReport,
} from '../types/erp';
import { getPlanCapabilities } from '../utils/planMatrix';
import { calculateMonthLeaveBreakdown } from '../utils/security';
import { hashSecret } from './security';

export interface UserCredentialRecord {
  id: string;
  tenantId?: string;
  username: string;
  displayName: string;
  role: Exclude<UserRole, 'employee'>;
  passwordHash: string;
  issuedPassword?: string;
  branch: string;
  active: boolean;
  lastLoginAt?: string;
}

export interface ErpDatabase {
  tenant: TenantConfig;
  tenants: TenantConfig[];
  users: UserCredentialRecord[];
  shifts: Array<Shift & { tenantId?: string }>;
  employees: Array<Employee & { tenantId?: string }>;
  devices: Array<BiometricDevice & { tenantId?: string }>;
  attendance: Array<AttendanceRecord & { tenantId?: string }>;
  corrections: Array<AttendanceCorrection & { tenantId?: string }>;
  leaves: Array<LeaveRequest & { tenantId?: string }>;
  workReports: Array<WorkReport & { tenantId?: string }>;
  payrollRuns: Array<PayrollRun & { tenantId?: string }>;
  auditLogs: Array<SecurityAuditLog & { tenantId?: string }>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'erp-db.json');

export function defaultLeavePolicy(overrides: Partial<LeavePolicy> = {}): LeavePolicy {
  return {
    casualLeavesPerYear: overrides.casualLeavesPerYear ?? 10,
    sickLeavesPerYear: overrides.sickLeavesPerYear ?? 8,
    earnedLeavesPerYear: overrides.earnedLeavesPerYear ?? 12,
    carryForwardAllowed: overrides.carryForwardAllowed ?? true,
    maxConsecutiveDays: overrides.maxConsecutiveDays ?? 5,
    noticeDaysRequired: overrides.noticeDaysRequired ?? 2,
    policyNotes:
      overrides.policyNotes ??
      'Casual & Earned leaves require prior approval from Principal / Nazim. Sick leave beyond 2 consecutive days requires a medical certificate.',
  };
}

export function createDefaultTenant(overrides: Partial<TenantConfig> = {}): TenantConfig {
  return {
    id: overrides.id || 'tenant-1',
    subdomain: overrides.subdomain || 'payroll.technoevident.tech',
    brand: overrides.brand || 'TaleemPro',
    institutionName: overrides.institutionName || 'Techno Evident',
    institutionAddress:
      overrides.institutionAddress ??
      '14-2-418, Mehdipatnam Educational Corridor, Hyderabad, Telangana 500028',
    institutionPhone: overrides.institutionPhone ?? '+91 40 2354 8810',
    institutionEmail: overrides.institutionEmail ?? 'payroll@technoevident.tech',
    saasPlan: overrides.saasPlan || 'Premium',
    licenseExpiry: overrides.licenseExpiry || '2027-03-31',
    licenseStatus: overrides.licenseStatus || 'Active',
    branches:
      overrides.branches && overrides.branches.length > 0
        ? overrides.branches
        : ['Main Campus', 'North Wing', 'City Center'],
    geofence: overrides.geofence || {
      enabled: true,
      latitude: 17.385044,
      longitude: 78.486671,
      radiusMeters: 250,
      label: 'Main Campus Academic Boundary',
    },
    payrollRules: overrides.payrollRules || {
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
    leavePolicy: defaultLeavePolicy(overrides.leavePolicy),
    featureOverrides: overrides.featureOverrides || {},
    whatsappEnabled: overrides.whatsappEnabled ?? true,
  };
}

function createSeedDatabase(): ErpDatabase {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const currentMonth = `${yyyy}-${mm}`;
  const prevMonthDate = new Date(yyyy, today.getMonth() - 1, 1);
  const prevMonth = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

  const d1 = `${currentMonth}-02`;
  const d2 = `${currentMonth}-03`;
  const d3 = `${currentMonth}-04`;
  const todayStr = `${yyyy}-${mm}-${String(today.getDate()).padStart(2, '0')}`;

  const tenant = createDefaultTenant();

  const users: UserCredentialRecord[] = [
    {
      id: 'usr-supreme',
      tenantId: 'tenant-1',
      username: 'supreme',
      displayName: 'Techno Evident Supreme Admin',
      role: 'vendor',
      passwordHash: hashSecret('Supreme@2026').hash,
      branch: 'All Branches',
      active: true,
    },
    {
      id: 'usr-nazim',
      tenantId: 'tenant-1',
      username: 'nazim',
      displayName: 'Maulana Rashid Ahmed (Nazim)',
      role: 'super_admin',
      passwordHash: hashSecret('Nazim@2026').hash,
      issuedPassword: 'Nazim@2026',
      branch: 'Main Campus',
      active: true,
    },
    {
      id: 'usr-payroll',
      tenantId: 'tenant-1',
      username: 'payroll_admin',
      displayName: 'Farhana Begum (Payroll Admin)',
      role: 'admin',
      passwordHash: hashSecret('Admin@2026').hash,
      branch: 'Main Campus',
      active: true,
    },
    {
      id: 'usr-hr',
      tenantId: 'tenant-1',
      username: 'hr_manager',
      displayName: 'Tariq Mahmood (HR Manager)',
      role: 'manager',
      passwordHash: hashSecret('Manager@2026').hash,
      branch: 'North Wing',
      active: true,
    },
  ];

  const shifts: Array<Shift & { tenantId?: string }> = [
    {
      id: 'shift-morning',
      tenantId: 'tenant-1',
      name: 'Morning Academic Shift',
      code: 'MRN-01',
      startTime: '08:30',
      endTime: '15:30',
      graceMinutes: 10,
      breakMinutes: 30,
      halfDayHours: 3.5,
      fullDayHours: 7,
      branch: 'Main Campus',
    },
    {
      id: 'shift-admin',
      tenantId: 'tenant-1',
      name: 'General Administrative Shift',
      code: 'ADM-01',
      startTime: '09:30',
      endTime: '17:30',
      graceMinutes: 15,
      breakMinutes: 45,
      halfDayHours: 4,
      fullDayHours: 8,
      branch: 'Main Campus',
    },
    {
      id: 'shift-evening',
      tenantId: 'tenant-1',
      name: 'Evening Coaching & Hifz Shift',
      code: 'EVE-02',
      startTime: '14:00',
      endTime: '20:30',
      graceMinutes: 10,
      breakMinutes: 30,
      halfDayHours: 3.5,
      fullDayHours: 6.5,
      branch: 'North Wing',
    },
  ];

  const employees: Array<Employee & { tenantId?: string }> = [
    {
      id: 'emp-1',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1001',
      name: 'Dr. Tariq Mahmood',
      guardianName: 'Haji Abdul Mahmood',
      gender: 'Male',
      phone: '9849010001',
      email: 'tariq.mahmood@technoevident.tech',
      department: 'Administration',
      designation: 'Principal & Academic Dean',
      branch: 'Main Campus',
      shiftId: 'shift-morning',
      monthlySalary: 68000,
      biometricId: '101',
      bankName: 'State Bank of India',
      accountNo: '30981145001',
      ifsc: 'SBIN0004321',
      pan: 'ABCPM4821K',
      uan: '100984512301',
      academicYear: '2026-2027',
      status: 'Active',
      joinedDate: '2022-06-01',
      portalPin: '1001',
    },
    {
      id: 'emp-2',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1002',
      name: 'Prof. Ayesha Siddiqua',
      guardianName: 'Syed Kareemuddin',
      gender: 'Female',
      phone: '9849010002',
      email: 'ayesha.siddiqua@technoevident.tech',
      department: 'Computer Science',
      designation: 'Senior Lecturer',
      branch: 'Main Campus',
      shiftId: 'shift-morning',
      monthlySalary: 42000,
      biometricId: '102',
      bankName: 'HDFC Bank',
      accountNo: '501002398412',
      ifsc: 'HDFC0001290',
      pan: 'BTRPS8192M',
      uan: '100984512302',
      academicYear: '2026-2027',
      status: 'Active',
      joinedDate: '2023-01-15',
      portalPin: '1002',
    },
    {
      id: 'emp-3',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1003',
      name: 'Mufti Salman Qasmi',
      guardianName: 'Maulana Yusuf Qasmi',
      gender: 'Male',
      phone: '9849010003',
      email: 'salman.qasmi@technoevident.tech',
      department: 'Islamic Studies',
      designation: 'Head of Theology',
      branch: 'Main Campus',
      shiftId: 'shift-morning',
      monthlySalary: 38000,
      biometricId: '103',
      bankName: 'Union Bank of India',
      accountNo: '449001000283',
      ifsc: 'UBIN0544901',
      pan: 'CLMPQ2291R',
      uan: '100984512303',
      academicYear: '2026-2027',
      status: 'Active',
      joinedDate: '2021-08-10',
      portalPin: '1003',
    },
    {
      id: 'emp-4',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1004',
      name: 'Zaid Bin Harith',
      guardianName: 'Harith Al-Ansari',
      gender: 'Male',
      phone: '9849010004',
      email: 'zaid.harith@technoevident.tech',
      department: 'IT & Operations',
      designation: 'Systems & Biometric Coordinator',
      branch: 'North Wing',
      shiftId: 'shift-admin',
      monthlySalary: 32000,
      biometricId: '104',
      bankName: 'ICICI Bank',
      accountNo: '004901554820',
      ifsc: 'ICIC0000049',
      pan: 'DFGPH7743L',
      uan: '100984512304',
      academicYear: '2026-2027',
      status: 'Active',
      joinedDate: '2024-02-01',
      portalPin: '1004',
    },
    {
      id: 'emp-5',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1005',
      name: 'Farhana Begum',
      guardianName: 'Mohammed Ismail',
      gender: 'Female',
      phone: '9849010005',
      email: 'farhana.begum@technoevident.tech',
      department: 'Accounts',
      designation: 'Senior Accounts Officer',
      branch: 'Main Campus',
      shiftId: 'shift-admin',
      monthlySalary: 36000,
      biometricId: '105',
      bankName: 'State Bank of India',
      accountNo: '30981145992',
      ifsc: 'SBIN0004321',
      pan: 'EKLFB5510P',
      uan: '100984512305',
      academicYear: '2026-2027',
      status: 'Active',
      joinedDate: '2022-11-01',
      portalPin: '1005',
    },
    {
      id: 'emp-6',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1006',
      name: 'Imran Khan Pathan',
      guardianName: 'Sher Khan Pathan',
      gender: 'Male',
      phone: '9849010006',
      email: 'imran.pathan@technoevident.tech',
      department: 'Science',
      designation: 'Physics Lab Instructor',
      branch: 'North Wing',
      shiftId: 'shift-morning',
      monthlySalary: 20500,
      biometricId: '106',
      bankName: 'Bank of Baroda',
      accountNo: '2918010004512',
      ifsc: 'BARB0HYDERA',
      pan: 'GHJPK3104N',
      uan: '100984512306',
      academicYear: '2026-2027',
      status: 'Active',
      joinedDate: '2024-07-01',
      portalPin: '1006',
    },
    {
      id: 'emp-7',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1007',
      name: 'Nusrat Jahan',
      guardianName: 'Abdul Qadir',
      gender: 'Female',
      phone: '9849010007',
      email: 'nusrat.jahan@technoevident.tech',
      department: 'Mathematics',
      designation: 'Assistant Teacher',
      branch: 'City Center',
      shiftId: 'shift-evening',
      monthlySalary: 19500,
      biometricId: '107',
      bankName: 'Canara Bank',
      accountNo: '110045892310',
      ifsc: 'CNRB0002410',
      pan: 'JKLPN9982Q',
      uan: '100984512307',
      academicYear: '2026-2027',
      status: 'Active',
      joinedDate: '2025-01-10',
      portalPin: '1007',
    },
    {
      id: 'emp-8',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1008',
      name: 'Abdul Rahman Ansari',
      guardianName: 'Hafiz Ibrahim Ansari',
      gender: 'Male',
      phone: '9849010008',
      email: 'abdul.ansari@technoevident.tech',
      department: 'Administration',
      designation: 'Front Desk & Dispatch Clerk',
      branch: 'City Center',
      shiftId: 'shift-admin',
      monthlySalary: 17500,
      biometricId: '108',
      bankName: 'Axis Bank',
      accountNo: '9180100442198',
      ifsc: 'UTIB0000812',
      pan: 'MNOPA4432C',
      uan: '100984512308',
      academicYear: '2026-2027',
      status: 'Active',
      joinedDate: '2025-04-01',
      portalPin: '1008',
    },
  ];

  const devices: Array<BiometricDevice & { tenantId?: string }> = [
    {
      id: 'dev-1',
      tenantId: 'tenant-1',
      deviceName: 'Main Gate Attendance Terminal',
      serialNumber: 'ESSL-X990-2601',
      brand: 'eSSL',
      model: 'X990 Pro',
      branch: 'Main Campus',
      location: 'Admin Block Entrance',
      pushToken: 'te_bio_essl_8f42a9c1',
      lastSyncAt: `${todayStr}T08:42:00.000Z`,
      status: 'Online',
      totalPunchesSynced: 1482,
    },
    {
      id: 'dev-2',
      tenantId: 'tenant-1',
      deviceName: 'North Wing Faculty Desk',
      serialNumber: 'ZKT-K40P-8812',
      brand: 'ZKTeco',
      model: 'K40 Pro Cloud',
      branch: 'North Wing',
      location: 'Faculty Lounge',
      pushToken: 'te_bio_zkt_3b19d7e4',
      lastSyncAt: `${todayStr}T08:35:00.000Z`,
      status: 'Online',
      totalPunchesSynced: 914,
    },
    {
      id: 'dev-3',
      tenantId: 'tenant-1',
      deviceName: 'City Center Face Terminal',
      serialNumber: 'HIK-341AM-409',
      brand: 'Hikvision',
      model: 'DS-K1T341AM',
      branch: 'City Center',
      location: 'Reception Desk',
      pushToken: 'te_bio_hik_7c05e2a9',
      lastSyncAt: `${d3}T17:40:00.000Z`,
      status: 'Offline',
      totalPunchesSynced: 428,
    },
  ];

  const attendance: Array<AttendanceRecord & { tenantId?: string }> = [
    {
      id: 'att-1',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1001',
      employeeName: 'Dr. Tariq Mahmood',
      biometricId: '101',
      branch: 'Main Campus',
      date: todayStr,
      shiftId: 'shift-morning',
      signIn: '08:25',
      signOut: '15:40',
      breakMinutes: 30,
      workingMinutes: 405,
      lateMinutes: 0,
      overtimeMinutes: 10,
      status: 'Present',
      source: 'Biometric Cloud',
      deviceSerial: 'ESSL-X990-2601',
      rawPunches: ['08:25', '15:40'],
    },
    {
      id: 'att-2',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1002',
      employeeName: 'Prof. Ayesha Siddiqua',
      biometricId: '102',
      branch: 'Main Campus',
      date: todayStr,
      shiftId: 'shift-morning',
      signIn: '08:48',
      signOut: null,
      breakMinutes: 0,
      workingMinutes: 0,
      lateMinutes: 18,
      overtimeMinutes: 0,
      status: 'Late',
      source: 'Biometric Cloud',
      deviceSerial: 'ESSL-X990-2601',
      rawPunches: ['08:48'],
    },
    {
      id: 'att-3',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1003',
      employeeName: 'Mufti Salman Qasmi',
      biometricId: '103',
      branch: 'Main Campus',
      date: todayStr,
      shiftId: 'shift-morning',
      signIn: '08:28',
      signOut: '16:15',
      breakMinutes: 30,
      workingMinutes: 437,
      lateMinutes: 0,
      overtimeMinutes: 45,
      status: 'Present',
      source: 'Biometric Cloud',
      deviceSerial: 'ESSL-X990-2601',
      rawPunches: ['08:28', '16:15'],
    },
    {
      id: 'att-4',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1004',
      employeeName: 'Zaid Bin Harith',
      biometricId: '104',
      branch: 'North Wing',
      date: todayStr,
      shiftId: 'shift-admin',
      signIn: '09:22',
      signOut: null,
      breakMinutes: 0,
      workingMinutes: 0,
      lateMinutes: 0,
      overtimeMinutes: 0,
      status: 'Present',
      source: 'GPS Mobile',
      gpsCoordinates: { lat: 17.385044, lng: 78.486671, distanceMeters: 42 },
      rawPunches: ['09:22'],
    },
    {
      id: 'att-5',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1005',
      employeeName: 'Farhana Begum',
      biometricId: '105',
      branch: 'Main Campus',
      date: todayStr,
      shiftId: 'shift-admin',
      signIn: '09:30',
      signOut: '17:45',
      breakMinutes: 45,
      workingMinutes: 450,
      lateMinutes: 0,
      overtimeMinutes: 15,
      status: 'Present',
      source: 'Biometric Cloud',
      deviceSerial: 'ESSL-X990-2601',
      rawPunches: ['09:30', '17:45'],
    },
    {
      id: 'att-6',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1006',
      employeeName: 'Imran Khan Pathan',
      biometricId: '106',
      branch: 'North Wing',
      date: todayStr,
      shiftId: 'shift-morning',
      signIn: '08:55',
      signOut: '15:32',
      breakMinutes: 30,
      workingMinutes: 367,
      lateMinutes: 25,
      overtimeMinutes: 0,
      status: 'Late',
      source: 'Biometric USB',
      deviceSerial: 'ZKT-K40P-8812',
      rawPunches: ['08:55', '15:32'],
    },
    {
      id: 'att-7',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1001',
      employeeName: 'Dr. Tariq Mahmood',
      biometricId: '101',
      branch: 'Main Campus',
      date: d1,
      shiftId: 'shift-morning',
      signIn: '08:27',
      signOut: '15:35',
      breakMinutes: 30,
      workingMinutes: 398,
      lateMinutes: 0,
      overtimeMinutes: 5,
      status: 'Present',
      source: 'Biometric Cloud',
      deviceSerial: 'ESSL-X990-2601',
    },
    {
      id: 'att-8',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1002',
      employeeName: 'Prof. Ayesha Siddiqua',
      biometricId: '102',
      branch: 'Main Campus',
      date: d2,
      shiftId: 'shift-morning',
      signIn: '08:31',
      signOut: '15:30',
      breakMinutes: 30,
      workingMinutes: 389,
      lateMinutes: 0,
      overtimeMinutes: 0,
      status: 'Present',
      source: 'Biometric Cloud',
      deviceSerial: 'ESSL-X990-2601',
    },
  ];

  const leaves: Array<LeaveRequest & { tenantId?: string }> = [
    {
      id: 'lv-1',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1007',
      employeeName: 'Nusrat Jahan',
      department: 'Mathematics',
      leaveType: 'Casual',
      fromDate: todayStr,
      toDate: todayStr,
      days: 1,
      reason: 'Family medical appointment',
      status: 'Pending',
      appliedAt: `${d3}T11:20:00.000Z`,
    },
    {
      id: 'lv-2',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1008',
      employeeName: 'Abdul Rahman Ansari',
      department: 'Administration',
      leaveType: 'Sick',
      fromDate: d2,
      toDate: d3,
      days: 2,
      reason: 'Seasonal fever recovery',
      status: 'Approved',
      appliedAt: `${d1}T09:15:00.000Z`,
      reviewedBy: 'nazim',
      reviewedAt: `${d1}T14:05:00.000Z`,
    },
  ];

  const workReports: Array<WorkReport & { tenantId?: string }> = [
    {
      id: 'wr-1',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1002',
      employeeName: 'Prof. Ayesha Siddiqua',
      department: 'Computer Science',
      date: todayStr,
      summary: 'Completed Python Data Structures practical batch evaluation and updated lab attendance.',
      tasksCompleted: 'CS-204 Lab Session, Mid-term rubric grading (34 scripts)',
      hoursSpent: 6.5,
      submittedAt: `${todayStr}T15:10:00.000Z`,
    },
    {
      id: 'wr-2',
      tenantId: 'tenant-1',
      employeeId: 'EMP-1004',
      employeeName: 'Zaid Bin Harith',
      department: 'IT & Operations',
      date: todayStr,
      summary: 'Synced ZKTeco K40 Pro terminal firmware and verified campus Wi-Fi failover.',
      tasksCompleted: 'Biometric push webhook verification, Campus router backup check',
      hoursSpent: 7.5,
      submittedAt: `${todayStr}T16:45:00.000Z`,
    },
  ];

  const prevRun = {
    ...buildPayrollRunObject(prevMonth, '2026-2027', employees, attendance, leaves, tenant, 'nazim', 'Approved'),
    tenantId: 'tenant-1',
  };

  const auditLogs: Array<SecurityAuditLog & { tenantId?: string }> = [
    {
      id: 'aud-1',
      tenantId: 'tenant-1',
      timestamp: `${todayStr}T08:30:12.000Z`,
      actor: 'supreme',
      role: 'vendor',
      action: 'LICENSE_PLAN_VERIFIED',
      module: 'Supreme Vendor',
      ipAddress: '103.21.58.14',
      details: 'Active SaaS Plan verified: Premium for subdomain payroll.technoevident.tech',
      severity: 'Info',
    },
    {
      id: 'aud-2',
      tenantId: 'tenant-1',
      timestamp: `${todayStr}T08:42:05.000Z`,
      actor: 'ESSL-X990-2601',
      role: 'biometric_device',
      action: 'BIOMETRIC_CLOUD_PUSH',
      module: 'Biometric',
      ipAddress: '192.168.1.45',
      details: 'Synced 5 live punch events from Main Gate Attendance Terminal',
      severity: 'Info',
    },
    {
      id: 'aud-3',
      tenantId: 'tenant-1',
      timestamp: `${d1}T14:05:19.000Z`,
      actor: 'nazim',
      role: 'super_admin',
      action: 'PAYROLL_APPROVED',
      module: 'Payroll',
      ipAddress: '103.21.58.19',
      details: `Approved monthly payroll run for ${prevMonth} (${employees.length} staff members)`,
      severity: 'Warning',
    },
  ];

  return {
    tenant,
    tenants: [tenant],
    users,
    shifts,
    employees,
    devices,
    attendance,
    corrections: [],
    leaves,
    workReports,
    payrollRuns: [prevRun],
    auditLogs,
  };
}

export function buildPayrollRunObject(
  month: string,
  academicYear: string,
  employees: Employee[],
  attendance: AttendanceRecord[],
  leaves: LeaveRequest[],
  tenant: TenantConfig,
  generatedBy: string,
  status: 'Draft' | 'Reviewed' | 'Approved' = 'Draft',
  existingItems?: PayrollLineItem[]
): PayrollRun & { tenantId: string } {
  const caps = getPlanCapabilities(tenant.saasPlan, tenant.featureOverrides);
  const rules = tenant.payrollRules;
  const workingDays = Math.max(1, rules.workingDaysPerMonth);

  const items: PayrollLineItem[] = employees
    .filter((e) => e.status === 'Active')
    .map((emp) => {
      const existing = existingItems?.find((it) => it.employeeId === emp.employeeId);
      const monthAtt = attendance.filter(
        (a) => a.employeeId === emp.employeeId && a.date.startsWith(month)
      );
      const empLeaves = leaves.filter(
        (l) => l.employeeId === emp.employeeId && l.status === 'Approved'
      );
      const { paidLeaveDays, unpaidLeaveDays } = calculateMonthLeaveBreakdown(empLeaves, monthAtt, month);

      const recordedPresent = monthAtt.filter(
        (a) => a.status === 'Present' || a.status === 'Late'
      ).length;
      const recordedHalf = monthAtt.filter((a) => a.status === 'Half Day').length * 0.5;
      const markedWorkOrAbsentLogs = monthAtt.filter(
        (a) => a.status === 'Present' || a.status === 'Late' || a.status === 'Half Day' || a.status === 'Absent'
      ).length;

      let presentDays: number;
      let leaveDays: number;
      let absentDays: number;
      if (markedWorkOrAbsentLogs > 0) {
        presentDays = Math.min(workingDays, recordedPresent + recordedHalf);
        leaveDays = Math.min(Math.max(0, workingDays - presentDays), paidLeaveDays);
        absentDays = Math.max(0, workingDays - presentDays - leaveDays);
      } else {
        leaveDays = Math.min(workingDays, paidLeaveDays);
        absentDays = Math.min(Math.max(0, workingDays - leaveDays), unpaidLeaveDays);
        presentDays = Math.max(0, workingDays - leaveDays - absentDays);
      }

      const tenantGrace = rules.lateGraceMinutes ?? 10;
      const lateMinutes = monthAtt.reduce(
        (sum, a) => sum + ((a.lateMinutes || 0) > tenantGrace ? a.lateMinutes || 0 : 0),
        0
      );
      const overtimeMinutes = monthAtt.reduce((sum, a) => sum + (a.overtimeMinutes || 0), 0);

      const dailyRate = emp.monthlySalary / workingDays;
      const hourlyRate = dailyRate / 8;
      const earnedBasic = Math.round(dailyRate * (presentDays + leaveDays));

      const overtimePay = caps.lateFineAndOvertime
        ? Math.round((overtimeMinutes / 60) * hourlyRate * rules.overtimeRateMultiplier)
        : 0;
      const bonusAllowance = existing?.bonusAllowance ?? 0;

      const lateFineDeduction = caps.lateFineAndOvertime
        ? Math.round(lateMinutes * rules.lateFinePerMinute)
        : 0;
      const advanceLoanDeduction = existing?.advanceLoanDeduction ?? 0;

      const pfDeduction =
        caps.indianStatutoryPayroll && rules.pfEnabled
          ? Math.round(Math.min(earnedBasic, 15000) * (rules.pfEmployeePercent / 100))
          : 0;
      const esicDeduction =
        caps.indianStatutoryPayroll &&
        rules.esicEnabled &&
        emp.monthlySalary <= rules.esicWageCeiling
          ? Math.round(earnedBasic * (rules.esicPercent / 100))
          : 0;
      const professionalTax =
        caps.indianStatutoryPayroll && rules.professionalTaxEnabled && earnedBasic >= 15000
          ? rules.professionalTaxAmount
          : 0;
      const tdsDeduction =
        caps.indianStatutoryPayroll && rules.tdsEnabled && emp.monthlySalary >= 50000
          ? Math.round(earnedBasic * (rules.tdsPercent / 100))
          : 0;

      const grossEarnings = earnedBasic + overtimePay + bonusAllowance;
      const totalDeductions =
        lateFineDeduction +
        advanceLoanDeduction +
        pfDeduction +
        esicDeduction +
        professionalTax +
        tdsDeduction;
      const netPayable = Math.max(0, grossEarnings - totalDeductions);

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
        leaveDays,
        lateMinutes,
        overtimeMinutes,
        earnedBasic,
        overtimePay,
        bonusAllowance,
        lateFineDeduction,
        advanceLoanDeduction,
        pfDeduction,
        esicDeduction,
        professionalTax,
        tdsDeduction,
        grossEarnings,
        totalDeductions,
        netPayable,
      };
    });

  const totalGross = items.reduce((s, i) => s + i.grossEarnings, 0);
  const totalDeductions = items.reduce((s, i) => s + i.totalDeductions, 0);
  const totalNetPayable = items.reduce((s, i) => s + i.netPayable, 0);

  return {
    id: tenant.id === 'tenant-1' ? `pay-${month}` : `pay-${tenant.id}-${month}`,
    tenantId: tenant.id,
    month,
    academicYear,
    status,
    generatedBy,
    generatedAt: new Date().toISOString(),
    approvedBy: status === 'Approved' ? generatedBy : undefined,
    approvedAt: status === 'Approved' ? new Date().toISOString() : undefined,
    totalGross,
    totalDeductions,
    totalNetPayable,
    items,
  };
}

function normalizeDb(db: ErpDatabase): ErpDatabase {
  if (!Array.isArray(db.tenants) || db.tenants.length === 0) {
    db.tenants = [db.tenant || createDefaultTenant()];
  }
  if (!db.tenant) {
    db.tenant = db.tenants[0];
  }
  for (const t of db.tenants) {
    if (!t.leavePolicy) t.leavePolicy = defaultLeavePolicy();
    if (!t.featureOverrides) t.featureOverrides = {};
    if (t.id === 'tenant-1' && t.institutionName === 'Al-Noor International Academy & Trust') {
      t.institutionName = 'Techno Evident';
      if (t.subdomain === 'payroll.taleempro.com') {
        t.subdomain = 'payroll.technoevident.tech';
      }
      if (t.institutionEmail === 'payroll@taleempro.com') {
        t.institutionEmail = 'payroll@technoevident.tech';
      }
    }
  }
  if (!db.tenant.leavePolicy) db.tenant.leavePolicy = defaultLeavePolicy();
  if (!db.tenant.featureOverrides) db.tenant.featureOverrides = {};
  if (db.tenant.id === 'tenant-1' && db.tenant.institutionName === 'Al-Noor International Academy & Trust') {
    db.tenant.institutionName = 'Techno Evident';
    if (db.tenant.subdomain === 'payroll.taleempro.com') db.tenant.subdomain = 'payroll.technoevident.tech';
    if (db.tenant.institutionEmail === 'payroll@taleempro.com') db.tenant.institutionEmail = 'payroll@technoevident.tech';
  }

  for (const u of db.users) if (!u.tenantId) u.tenantId = 'tenant-1';
  for (const s of db.shifts) if (!s.tenantId) s.tenantId = 'tenant-1';
  for (const e of db.employees) if (!e.tenantId) e.tenantId = 'tenant-1';
  for (const d of db.devices) if (!d.tenantId) d.tenantId = 'tenant-1';
  for (const a of db.attendance) if (!a.tenantId) a.tenantId = 'tenant-1';
  for (const c of db.corrections) if (!c.tenantId) c.tenantId = 'tenant-1';
  for (const l of db.leaves) if (!l.tenantId) l.tenantId = 'tenant-1';
  for (const w of db.workReports) if (!w.tenantId) w.tenantId = 'tenant-1';
  for (const p of db.payrollRuns) if (!p.tenantId) p.tenantId = 'tenant-1';
  for (const lg of db.auditLogs) if (!lg.tenantId) lg.tenantId = 'tenant-1';

  return db;
}

let cachedDb: ErpDatabase | null = null;

export function getDb(): ErpDatabase {
  if (cachedDb) return cachedDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      cachedDb = normalizeDb(JSON.parse(raw) as ErpDatabase);
      return cachedDb;
    } catch {
      // Fallback to fresh seed if corrupted
    }
  }
  cachedDb = createSeedDatabase();
  saveDb(cachedDb);
  return cachedDb;
}

export function saveDb(db: ErpDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  cachedDb = db;
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
}

export function getTenantById(db: ErpDatabase, tenantId?: string): TenantConfig {
  if (tenantId) {
    const found = db.tenants.find((t) => t.id === tenantId);
    if (found) return found;
  }
  return db.tenants[0] || db.tenant;
}

export function appendAuditLog(
  db: ErpDatabase,
  actor: string,
  role: string,
  action: string,
  module: string,
  ipAddress: string,
  details: string,
  severity: 'Info' | 'Warning' | 'Critical' = 'Info',
  tenantId = 'tenant-1'
): void {
  const entry: SecurityAuditLog & { tenantId?: string } = {
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    tenantId,
    timestamp: new Date().toISOString(),
    actor,
    role,
    action,
    module,
    ipAddress,
    details,
    severity,
  };
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

export function timeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function computeAttendanceMetrics(
  signIn: string | null,
  signOut: string | null,
  shift: Shift | undefined,
  breakMinutes = 0,
  tenantGrace?: number
): {
  workingMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
  status: AttendanceRecord['status'];
} {
  if (!signIn) {
    return { workingMinutes: 0, lateMinutes: 0, overtimeMinutes: 0, status: 'Absent' };
  }
  const startMins = timeToMinutes(shift?.startTime || '09:00');
  const endMins = timeToMinutes(shift?.endTime || '17:00');
  const shiftGrace = shift?.graceMinutes ?? tenantGrace ?? 10;
  const grace = tenantGrace !== undefined ? Math.max(shiftGrace, tenantGrace) : shiftGrace;

  const inMins = timeToMinutes(signIn);
  const lateMinutes = inMins > startMins + grace ? inMins - startMins : 0;

  let workingMinutes = 0;
  let overtimeMinutes = 0;
  if (signOut) {
    const outMins = timeToMinutes(signOut);
    workingMinutes = Math.max(0, outMins - inMins - breakMinutes);
    if (outMins > endMins) {
      overtimeMinutes = outMins - endMins;
    }
  }

  let status: AttendanceRecord['status'] = lateMinutes > 0 ? 'Late' : 'Present';
  if (signOut && shift && workingMinutes < shift.halfDayHours * 60) {
    status = 'Half Day';
  }

  return { workingMinutes, lateMinutes, overtimeMinutes, status };
}
