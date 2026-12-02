import type { FeatureKey, FeatureOverrides, SaaSPlan } from '../types/erp';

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

export const FEATURE_OVERRIDE_OPTIONS: Array<{
  key: FeatureKey;
  minPlan: SaaSPlan;
  labelEn: string;
  labelUr: string;
}> = [
  { key: 'leaveManagement', minPlan: 'Standard', labelEn: 'Leave Management & Approvals', labelUr: 'رخصت مینجمنٹ اور منظوری' },
  { key: 'attendanceCorrections', minPlan: 'Standard', labelEn: 'Attendance Corrections', labelUr: 'حاضری کی تصحیح' },
  { key: 'lateFineAndOvertime', minPlan: 'Standard', labelEn: 'Late Fine & Overtime Rules', labelUr: 'تاخیر جرمانہ اور اوور ٹائم' },
  { key: 'taleemProCsv', minPlan: 'Standard', labelEn: '17-Column CSV Import / Export', labelUr: '17-کالم سی ایس وی امپورٹ / ایکسپورٹ' },
  { key: 'biometricIntegration', minPlan: 'Advance', labelEn: 'Biometric Integration (USB + Cloud)', labelUr: 'بایومیٹرک انٹیگریشن' },
  { key: 'indianStatutoryPayroll', minPlan: 'Advance', labelEn: 'Statutory PF / ESIC / PT / TDS Payroll', labelUr: 'قانونی PF / ESIC / PT / TDS پے رول' },
  { key: 'gpsGeofencedSelfCheckIn', minPlan: 'Premium', labelEn: 'Mobile GPS Geofenced Check-In', labelUr: 'موبائل جی پی ایس چیک ان' },
  { key: 'dailyWorkReports', minPlan: 'Premium', labelEn: 'Daily Work Reports', labelUr: 'روزانہ کارکردگی رپورٹس' },
  { key: 'whatsappAlerts', minPlan: 'Premium', labelEn: 'WhatsApp Payslip & Alerts', labelUr: 'واٹس ایپ پے سلپ الرٹس' },
  { key: 'multiBranchSupport', minPlan: 'Premium', labelEn: 'Multi-Branch Support', labelUr: 'ملٹی برانچ سپورٹ' },
  { key: 'fullSecurityAuditLog', minPlan: 'Premium', labelEn: 'Full Security Audit Log', labelUr: 'مکمل سیکیورٹی آڈٹ لاگ' },
];

const RANK: Record<SaaSPlan, number> = {
  Basic: 1,
  Standard: 2,
  Advance: 3,
  Premium: 4,
};

export function getPlanCapabilities(plan: SaaSPlan, featureOverrides?: FeatureOverrides): PlanCapabilities {
  const rank = RANK[plan] ?? 1;
  const ov = featureOverrides || {};
  return {
    plan,
    rank,
    employeeDirectory: rank >= 1,
    manualAttendance: rank >= 1,
    shiftManagement: rank >= 1,
    basicPayrollAndPayslip: rank >= 1,
    leaveManagement: rank >= 2 || Boolean(ov.leaveManagement),
    attendanceCorrections: rank >= 2 || Boolean(ov.attendanceCorrections),
    lateFineAndOvertime: rank >= 2 || Boolean(ov.lateFineAndOvertime),
    taleemProCsv: rank >= 2 || Boolean(ov.taleemProCsv),
    biometricIntegration: rank >= 3 || Boolean(ov.biometricIntegration),
    indianStatutoryPayroll: rank >= 3 || Boolean(ov.indianStatutoryPayroll),
    gpsGeofencedSelfCheckIn: rank >= 4 || Boolean(ov.gpsGeofencedSelfCheckIn),
    dailyWorkReports: rank >= 4 || Boolean(ov.dailyWorkReports),
    whatsappAlerts: rank >= 4 || Boolean(ov.whatsappAlerts),
    multiBranchSupport: rank >= 4 || Boolean(ov.multiBranchSupport),
    fullSecurityAuditLog: rank >= 4 || Boolean(ov.fullSecurityAuditLog),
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

export const PLAN_DESCRIPTIONS_UR: Record<SaaSPlan, { audience: string; priceLabel: string; features: string[] }> = {
  Basic: {
    audience: 'چھوٹے اسکولوں، مدارس اور واحد برانچ ٹیموں کے لیے',
    priceLabel: '₹2,499 / ماہانہ',
    features: [
      'ملازمین کی ڈائریکٹری اور مکمل پروفائلز',
      'دستی اور روزانہ حاضری رجسٹر',
      'شفٹ مینجمنٹ اور اوقات کار',
      'بنیادی تنخواہ شیٹ اور A4 پرنٹ ایبل پے سلپ',
    ],
  },
  Standard: {
    audience: 'بڑھتے ہوئے تعلیمی اداروں اور اکیڈمیوں کے لیے',
    priceLabel: '₹4,999 / ماہانہ',
    features: [
      'بیسک پلان کی تمام سہولیات شامل',
      'رخصت مینجمنٹ اور منظوری کا نظام',
      'آڈٹ ٹریل کے ساتھ حاضری کی تصحیح',
      'تاخیر جرمانہ اور اوور ٹائم کے قواعد',
      'تعلیم پرو 17-کالم سی ایس وی درآمد و برآمد',
    ],
  },
  Advance: {
    audience: 'بایومیٹرک کیمپسز اور جدید دفاتر کے لیے',
    priceLabel: '₹8,999 / ماہانہ',
    features: [
      'اسٹینڈرڈ پلان کی تمام سہولیات شامل',
      'یونیورسل بایومیٹرک انٹیگریشن (eSSL, ZKTeco, Matrix, BioMax, Hikvision)',
      'USB/CSV/DAT لاگ امپورٹر اور لائیو کلاؤڈ پش ویب ہک',
      'بھارتی قانونی پے رول (PF 12%, ESIC 0.75%, PT, TDS)',
    ],
  },
  Premium: {
    audience: 'ملٹی برانچ اور انٹرپرائز اداروں کے لیے',
    priceLabel: '₹14,999 / ماہانہ',
    features: [
      'ایڈوانس پلان کی تمام سہولیات شامل',
      'جی پی ایس جیو فینس موبائل چیک ان/آؤٹ اور وقفہ ٹائمر',
      'روزانہ کارکردگی رپورٹس',
      'ایک کلک واٹس ایپ پے سلپ اور حاضری الرٹس',
      'ملٹی برانچ سپورٹ اور مکمل سیکیورٹی آڈٹ لاگ',
    ],
  },
};

export function getPlanDescription(plan: SaaSPlan, lang: 'en' | 'ur') {
  return lang === 'ur' ? PLAN_DESCRIPTIONS_UR[plan] : PLAN_DESCRIPTIONS[plan];
}
