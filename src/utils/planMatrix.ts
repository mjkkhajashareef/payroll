import type { SaaSPlan } from '../types/erp';

export interface PlanCapabilities {
  plan: SaaSPlan;
  rank: number;
  employeeDirectory: boolean;
  manualAttendance: boolean;
  shiftManagement: boolean;
  basicPayrollAndPayslip: boolean;
  leaveManagement: boolean;
  attendanceCorrections: boolean;
  lateFineAndOvertime: boolean;
  taleemProCsv: boolean;
  biometricIntegration: boolean;
  indianStatutoryPayroll: boolean;
  gpsGeofencedSelfCheckIn: boolean;
  dailyWorkReports: boolean;
  whatsappAlerts: boolean;
  multiBranchSupport: boolean;
  fullSecurityAuditLog: boolean;
}

const RANK: Record<SaaSPlan, number> = {
  Basic: 1,
  Standard: 2,
  Advance: 3,
  Premium: 4,
};

export function getPlanCapabilities(plan: SaaSPlan): PlanCapabilities {
  const rank = RANK[plan] ?? 1;
  return {
    plan,
    rank,
    employeeDirectory: rank >= 1,
    manualAttendance: rank >= 1,
    shiftManagement: rank >= 1,
    basicPayrollAndPayslip: rank >= 1,
    leaveManagement: rank >= 2,
    attendanceCorrections: rank >= 2,
    lateFineAndOvertime: rank >= 2,
    taleemProCsv: rank >= 2,
    biometricIntegration: rank >= 3,
    indianStatutoryPayroll: rank >= 3,
    gpsGeofencedSelfCheckIn: rank >= 4,
    dailyWorkReports: rank >= 4,
    whatsappAlerts: rank >= 4,
    multiBranchSupport: rank >= 4,
    fullSecurityAuditLog: rank >= 4,
  };
}

export const PLAN_DESCRIPTIONS: Record<SaaSPlan, { audience: string; priceLabel: string; features: string[] }> = {
  Basic: {
    audience: 'For small schools & single-branch teams',
    priceLabel: '₹2,499 / month',
    features: [
      'Employee Directory & Profiles',
      'Manual & Daily Attendance Register',
      'Shift Management',
      'Basic Salary Sheet & Printable A4 Payslip',
    ],
  },
  Standard: {
    audience: 'For growing institutions & academies',
    priceLabel: '₹4,999 / month',
    features: [
      'Everything in Basic Plan',
      'Leave Management & Approvals',
      'Attendance Corrections with Audit Trail',
      'Late Fine & Overtime Rules',
      'TaleemPro 17-Column CSV Import & Export',
    ],
  },
  Advance: {
    audience: 'For biometric-enabled campuses & offices',
    priceLabel: '₹8,999 / month',
    features: [
      'Everything in Standard Plan',
      'Universal Biometric Integration (eSSL, ZKTeco, Matrix, BioMax, Hikvision)',
      'USB/CSV/DAT Log Importer + Live Cloud Push Webhook',
      'Indian Statutory Payroll (PF 12%, ESIC 0.75%, PT, TDS)',
    ],
  },
  Premium: {
    audience: 'For multi-branch enterprise deployments',
    priceLabel: '₹14,999 / month',
    features: [
      'Everything in Advance Plan',
      'GPS Geofenced Mobile Self Check-In/Out & Break Timer',
      'Daily Work Reports',
      '1-Click WhatsApp Payslip & Attendance Alerts',
      'Multi-Branch Support & Full Security Audit Log',
    ],
  },
};
