export type SaaSPlan = 'Basic' | 'Standard' | 'Advance' | 'Premium';

export type BrandKey = 'TaleemPro' | 'EdSof' | 'PhilSof';

export type UserRole = 'vendor' | 'super_admin' | 'admin' | 'manager' | 'employee';

export type PortalType = 'user' | 'login';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  portal: PortalType;
  tenantId?: string;
  employeeId?: string;
  department?: string;
  designation?: string;
  branch?: string;
  mustChangePassword?: boolean;
}

export type LicenseStatus = 'Active' | 'Expiring Soon' | 'On Hold' | 'Suspended';

export type FeatureKey =
  | 'leaveManagement'
  | 'attendanceCorrections'
  | 'lateFineAndOvertime'
  | 'taleemProCsv'
  | 'biometricIntegration'
  | 'indianStatutoryPayroll'
  | 'gpsGeofencedSelfCheckIn'
  | 'dailyWorkReports'
  | 'whatsappAlerts'
  | 'multiBranchSupport'
  | 'fullSecurityAuditLog';

export type FeatureOverrides = Partial<Record<FeatureKey, boolean>>;

export interface LeavePolicy {
  casualLeavesPerYear: number;
  sickLeavesPerYear: number;
  earnedLeavesPerYear: number;
  carryForwardAllowed: boolean;
  maxConsecutiveDays: number;
  noticeDaysRequired: number;
  policyNotes: string;
}

export interface OrganizationSummary {
  id: string;
  institutionName: string;
  subdomain: string;
  brand: BrandKey;
  saasPlan: SaaSPlan;
  licenseExpiry: string;
  licenseStatus: LicenseStatus;
  branches: string[];
  featureOverrides?: FeatureOverrides;
  institutionAddress?: string;
  institutionPhone?: string;
  institutionEmail?: string;
  nazimUsername?: string;
  nazimDisplayName?: string;
  nazimIssuedPassword?: string;
  employeeCount?: number;
  deviceCount?: number;
}

export interface TenantConfig {
  id: string;
  subdomain: string;
  brand: BrandKey;
  institutionName: string;
  institutionAddress: string;
  institutionPhone: string;
  institutionEmail: string;
  saasPlan: SaaSPlan;
  licenseExpiry: string;
  licenseStatus: LicenseStatus;
  branches: string[];
  geofence: {
    enabled: boolean;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    label: string;
  };
  payrollRules: {
    pfEnabled: boolean;
    pfEmployeePercent: number;
    pfEmployerPercent: number;
    esicEnabled: boolean;
    esicPercent: number;
    esicWageCeiling: number;
    professionalTaxEnabled: boolean;
    professionalTaxAmount: number;
    tdsEnabled: boolean;
    tdsPercent: number;
    lateGraceMinutes: number;
    lateFinePerMinute: number;
    overtimeRateMultiplier: number;
    workingDaysPerMonth: number;
  };
  leavePolicy?: LeavePolicy;
  featureOverrides?: FeatureOverrides;
  whatsappEnabled: boolean;
}

export interface Shift {
  id: string;
  name: string;
  code: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  graceMinutes: number;
  breakMinutes: number;
  halfDayHours: number;
  fullDayHours: number;
  branch: string;
}

export interface Employee {
  id: string;
  employeeId: string; // e.g., EMP-1001
  name: string;
  guardianName: string;
  gender: 'Male' | 'Female' | 'Other';
  phone: string;
  email: string;
  department: string;
  designation: string;
  branch: string;
  shiftId: string;
  monthlySalary: number;
  biometricId: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  pan: string;
  uan: string;
  academicYear: string;
  status: 'Active' | 'Inactive';
  joinedDate: string;
  portalPin?: string;
}

export type BiometricBrand = 'eSSL' | 'ZKTeco' | 'Matrix' | 'Realtime' | 'BioMax' | 'Hikvision' | 'Generic';

export interface BiometricDevice {
  id: string;
  deviceName: string;
  serialNumber: string;
  brand: BiometricBrand;
  model: string;
  branch: string;
  location: string;
  pushToken: string;
  lastSyncAt: string | null;
  status: 'Online' | 'Offline' | 'Disabled';
  totalPunchesSynced: number;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  biometricId: string;
  branch: string;
  date: string; // YYYY-MM-DD
  shiftId: string;
  signIn: string | null; // HH:mm
  signOut: string | null; // HH:mm
  breakMinutes: number;
  breakActiveSince?: string | null;
  workingMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
  status: 'Present' | 'Late' | 'Half Day' | 'Absent' | 'On Leave';
  source: 'Manual' | 'Biometric USB' | 'Biometric Cloud' | 'GPS Mobile';
  deviceSerial?: string;
  gpsCoordinates?: { lat: number; lng: number; distanceMeters: number };
  rawPunches?: string[];
}

export interface AttendanceCorrection {
  id: string;
  attendanceId: string;
  employeeId: string;
  employeeName: string;
  date: string;
  oldSignIn: string | null;
  oldSignOut: string | null;
  newSignIn: string | null;
  newSignOut: string | null;
  reason: string;
  correctedBy: string;
  correctedAt: string;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  department: string;
  leaveType: 'Casual' | 'Sick' | 'Earned' | 'Unpaid';
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  appliedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface WorkReport {
  id: string;
  employeeId: string;
  employeeName: string;
  department: string;
  date: string;
  summary: string;
  tasksCompleted: string;
  hoursSpent: number;
  submittedAt: string;
}

export interface PayrollLineItem {
  employeeId: string;
  employeeName: string;
  department: string;
  designation: string;
  branch: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  pan: string;
  uan: string;
  baseMonthlySalary: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  lateMinutes: number;
  overtimeMinutes: number;
  earnedBasic: number;
  overtimePay: number;
  bonusAllowance: number;
  lateFineDeduction: number;
  advanceLoanDeduction: number;
  pfDeduction: number;
  esicDeduction: number;
  professionalTax: number;
  tdsDeduction: number;
  grossEarnings: number;
  totalDeductions: number;
  netPayable: number;
}

export type PayrollStatus = 'Draft' | 'Reviewed' | 'Approved';

export interface PayrollRun {
  id: string;
  month: string; // YYYY-MM
  academicYear: string;
  status: PayrollStatus;
  generatedBy: string;
  generatedAt: string;
  reviewedBy?: string;
  approvedBy?: string;
  approvedAt?: string;
  totalGross: number;
  totalDeductions: number;
  totalNetPayable: number;
  items: PayrollLineItem[];
}

export interface SecurityAuditLog {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  action: string;
  module: string;
  ipAddress: string;
  details: string;
  severity: 'Info' | 'Warning' | 'Critical';
}

export interface StaffAccountInfo {
  id: string;
  username: string;
  displayName: string;
  role: 'vendor' | 'super_admin' | 'admin' | 'manager';
  branch: string;
  active: boolean;
  lastLoginAt?: string;
}
