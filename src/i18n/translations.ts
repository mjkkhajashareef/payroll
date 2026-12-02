export type Language = 'en' | 'ur';

export interface TranslationDictionary {
  brandTitle: string;
  erpSubtitle: string;
  switchToUrdu: string;
  switchToEnglish: string;
  authoritiesPortalTitle: string;
  authoritiesPortalSubtitle: string;
  staffPortalTitle: string;
  staffPortalSubtitle: string;
  username: string;
  password: string;
  employeeId: string;
  mobileOrPin: string;
  logIn: string;
  forgotPassword: string;
  resetPasswordTitle: string;
  resetPasswordHint: string;
  submitReset: string;
  cancel: string;
  logout: string;
  dashboard: string;
  supremePanel: string;
  institutionSettings: string;
  employees: string;
  shifts: string;
  attendance: string;
  biometric: string;
  leaves: string;
  payroll: string;
  workReports: string;
  auditLogs: string;
  selfService: string;
  lockedByPlan: string;
  upgradeRequired: string;
  activePlan: string;
  subdomain: string;
  licenseExpiry: string;
  totalEmployees: string;
  presentToday: string;
  lateArrivals: string;
  pendingLeaves: string;
  monthlyPayrollTotal: string;
  biometricDevicesOnline: string;
  searchPlaceholder: string;
  saveChanges: string;
  addEmployee: string;
  importCsv: string;
  exportCsv: string;
  downloadSampleCsv: string;
  addDevice: string;
  uploadPunchLog: string;
  simulateLivePunch: string;
  runPayroll: string;
  approvePayroll: string;
  markReviewed: string;
  printPayslip: string;
  sendWhatsApp: string;
  bankTransferSheet: string;
  gpsCheckIn: string;
  gpsCheckOut: string;
  startBreak: string;
  endBreak: string;
  applyLeave: string;
  submitWorkReport: string;
  correctAttendance: string;
  signIn: string;
  signOut: string;
  status: string;
  actions: string;
  date: string;
  department: string;
  designation: string;
  branch: string;
  monthlySalary: string;
  netPayable: string;
  grossEarnings: string;
  totalDeductions: string;
  pfLabel: string;
  esicLabel: string;
  ptLabel: string;
  tdsLabel: string;
  overtimePay: string;
  lateFine: string;
  idleWarning: string;
  footerLine1: string;
  footerLine2: string;
}

export const TRANSLATIONS: Record<Language, TranslationDictionary> = {
  en: {
    brandTitle: 'Techno StaffPay',
    erpSubtitle: 'Biometric Attendance, Shift & Payroll ERP',
    switchToUrdu: 'اردو',
    switchToEnglish: 'English',
    authoritiesPortalTitle: 'Authorities & Management Login',
    authoritiesPortalSubtitle: 'Sign in with your administrative credentials to manage attendance, shifts, and payroll.',
    staffPortalTitle: 'Employee & Teacher Self-Service',
    staffPortalSubtitle: 'Sign in with your Employee ID and registered Mobile or PIN to view attendance, leaves, and payslips.',
    username: 'Username',
    password: 'Password',
    employeeId: 'Employee ID',
    mobileOrPin: 'Mobile Number / PIN',
    logIn: 'Log In',
    forgotPassword: 'Forgot Password?',
    resetPasswordTitle: 'Request Credential Reset',
    resetPasswordHint: 'Enter your username to log an administrative password reset request with your Super Admin.',
    submitReset: 'Submit Request',
    cancel: 'Cancel',
    logout: 'Sign Out',
    dashboard: 'Overview',
    supremePanel: 'Supreme Vendor',
    institutionSettings: 'Institution & Rules',
    employees: 'Employees',
    shifts: 'Shifts',
    attendance: 'Attendance',
    biometric: 'Biometric Devices',
    leaves: 'Leave Requests',
    payroll: 'Monthly Payroll',
    workReports: 'Daily Work Reports',
    auditLogs: 'Security Audit Log',
    selfService: 'Self-Service Desk',
    lockedByPlan: 'Locked in Current Plan',
    upgradeRequired: 'Contact Techno Evident Supreme Admin to upgrade your subscription tier.',
    activePlan: 'Active Tier',
    subdomain: 'Subdomain',
    licenseExpiry: 'License Expiry',
    totalEmployees: 'Total Active Staff',
    presentToday: 'Present Today',
    lateArrivals: 'Late Arrivals',
    pendingLeaves: 'Pending Leaves',
    monthlyPayrollTotal: 'Net Payroll Disbursement',
    biometricDevicesOnline: 'Biometric Machines Online',
    searchPlaceholder: 'Search by name, ID, or department...',
    saveChanges: 'Save Changes',
    addEmployee: 'Add Employee',
    importCsv: 'Import TaleemPro CSV',
    exportCsv: 'Export CSV',
    downloadSampleCsv: 'Sample CSV Template',
    addDevice: 'Register Device',
    uploadPunchLog: 'Upload Punch Log (.csv / .txt / .dat)',
    simulateLivePunch: 'Simulate Live Biometric Punch',
    runPayroll: 'Calculate Payroll',
    approvePayroll: 'Approve Payroll',
    markReviewed: 'Mark Reviewed',
    printPayslip: 'Print A4 Payslip',
    sendWhatsApp: 'WhatsApp Summary',
    bankTransferSheet: 'Bank Transfer CSV',
    gpsCheckIn: 'GPS Check-In',
    gpsCheckOut: 'GPS Check-Out',
    startBreak: 'Start Break',
    endBreak: 'End Break',
    applyLeave: 'Apply for Leave',
    submitWorkReport: 'Submit Daily Report',
    correctAttendance: 'Correct Entry',
    signIn: 'Sign-In',
    signOut: 'Sign-Out',
    status: 'Status',
    actions: 'Actions',
    date: 'Date',
    department: 'Department',
    designation: 'Designation',
    branch: 'Branch',
    monthlySalary: 'Monthly Salary',
    netPayable: 'Net Payable',
    grossEarnings: 'Gross Earnings',
    totalDeductions: 'Total Deductions',
    pfLabel: 'Provident Fund (PF 12%)',
    esicLabel: 'ESIC (0.75%)',
    ptLabel: 'Professional Tax',
    tdsLabel: 'TDS Deduction',
    overtimePay: 'Overtime Pay',
    lateFine: 'Late Fine',
    idleWarning: 'Session idle timeout active (30 minutes)',
    footerLine1: 'Copyright © 2026 Techno Evident Pvt. Ltd. |',
    footerLine2: 'Designed by Mufti Khaja Shareef Naqshbandi (COO, Techno Evident Pvt. Ltd.)',
  },
  ur: {
    brandTitle: 'ٹیکنو اسٹاف پے',
    erpSubtitle: 'بایومیٹرک حاضری، شفٹ اور پے رول ای آر پی',
    switchToUrdu: 'اردو',
    switchToEnglish: 'English',
    authoritiesPortalTitle: 'انتظامیہ اور حکام لاگ ان',
    authoritiesPortalSubtitle: 'حاضری، شفٹس اور تنخواہوں کے انتظام کے لیے اپنے انتظامی کوائف درج کریں۔',
    staffPortalTitle: 'ملازم اور استاد سیلف سروس پورٹل',
    staffPortalSubtitle: 'حاضری، رخصت اور تنخواہ کی پرچی دیکھنے کے لیے ایمپلائی آئی ڈی اور موبائل یا پن درج کریں۔',
    username: 'صارف کا نام',
    password: 'پاس ورڈ',
    employeeId: 'ملازم آئی ڈی',
    mobileOrPin: 'موبائل نمبر / پن',
    logIn: 'لاگ ان کریں',
    forgotPassword: 'پاس ورڈ بھول گئے؟',
    resetPasswordTitle: 'پاس ورڈ بحالی کی درخواست',
    resetPasswordHint: 'سپر ایڈمن کو پاس ورڈ بحالی کی درخواست بھیجنے کے لیے اپنا یوزر نیم درج کریں۔',
    submitReset: 'درخواست جمع کریں',
    cancel: 'منسوخ کریں',
    logout: 'لاگ آؤٹ',
    dashboard: 'جائزہ',
    supremePanel: 'سپریم وینڈر پینل',
    institutionSettings: 'ادارہ اور قواعد',
    employees: 'ملازمین',
    shifts: 'شفٹس',
    attendance: 'حاضری رجسٹر',
    biometric: 'بایومیٹرک مشینیں',
    leaves: 'رخصت کی درخواستیں',
    payroll: 'ماہانہ پے رول',
    workReports: 'روزانہ کارکردگی رپورٹ',
    auditLogs: 'سیکیورٹی آڈٹ لاگ',
    selfService: 'سیلف سروس ڈیسک',
    lockedByPlan: 'موجودہ پلان میں مقفل',
    upgradeRequired: 'اس ماڈیول کو فعال کرنے کے لیے ٹیکنو ایویڈنٹ سپریم ایڈمن سے پلان اپ گریڈ کروائیں۔',
    activePlan: 'فعال پلان',
    subdomain: 'سب ڈومین',
    licenseExpiry: 'لائسنس کی میعاد',
    totalEmployees: 'کل فعال عملہ',
    presentToday: 'آج حاضر',
    lateArrivals: 'تاخیر سے آمد',
    pendingLeaves: 'زیر التواء رخصتیں',
    monthlyPayrollTotal: 'کل خالص تنخواہ',
    biometricDevicesOnline: 'آن لائن بایومیٹرک مشینیں',
    searchPlaceholder: 'نام، آئی ڈی یا شعبہ سے تلاش کریں...',
    saveChanges: 'تبدیلیاں محفوظ کریں',
    addEmployee: 'نیا ملازم شامل کریں',
    importCsv: 'تعلیم پرو سی ایس وی درآمد',
    exportCsv: 'سی ایس وی برآمد',
    downloadSampleCsv: 'نمونہ سی ایس وی ٹیمپلیٹ',
    addDevice: 'مشین رجسٹر کریں',
    uploadPunchLog: 'پنچ لاگ اپ لوڈ کریں',
    simulateLivePunch: 'لائیو بایومیٹرک پنچ ٹیسٹ',
    runPayroll: 'پے رول حساب کریں',
    approvePayroll: 'پے رول منظور کریں',
    markReviewed: 'جائزہ مکمل کریں',
    printPayslip: 'پے سلپ پرنٹ کریں',
    sendWhatsApp: 'واٹس ایپ خلاصہ',
    bankTransferSheet: 'بینک ٹرانسفر شیٹ',
    gpsCheckIn: 'جی پی ایس چیک ان',
    gpsCheckOut: 'جی پی ایس چیک آؤٹ',
    startBreak: 'وقفہ شروع کریں',
    endBreak: 'وقفہ ختم کریں',
    applyLeave: 'رخصت کی درخواست',
    submitWorkReport: 'روزانہ رپورٹ جمع کریں',
    correctAttendance: 'حاضری کی تصحیح',
    signIn: 'آمد',
    signOut: 'رخصت',
    status: 'کیفیت',
    actions: 'اقدامات',
    date: 'تاریخ',
    department: 'شعبہ',
    designation: 'عہدہ',
    branch: 'شاخ',
    monthlySalary: 'ماہانہ تنخواہ',
    netPayable: 'واجب الادا رقم',
    grossEarnings: 'مجموعی آمدنی',
    totalDeductions: 'کل کٹوتیاں',
    pfLabel: 'پراویڈنٹ فنڈ (12%)',
    esicLabel: 'ای ایس آئی سی (0.75%)',
    ptLabel: 'پروفیشنل ٹیکس',
    tdsLabel: 'ٹی ڈی ایس کٹوتی',
    overtimePay: 'اوور ٹائم معاوضہ',
    lateFine: 'تاخیر جرمانہ',
    idleWarning: 'سیشن عدم فعالیت ٹائم آؤٹ فعال ہے (30 منٹ)',
    footerLine1: 'Copyright © 2026 Techno Evident Pvt. Ltd. |',
    footerLine2: 'Designed by Mufti Khaja Shareef Naqshbandi (COO, Techno Evident Pvt. Ltd.)',
  },
};

export function tx(lang: Language, en: string, ur: string): string {
  return lang === 'ur' ? ur : en;
}

export function translatePlan(plan: string, lang: Language): string {
  if (lang !== 'ur') return plan;
  const map: Record<string, string> = {
    Basic: 'بیسک',
    Standard: 'اسٹینڈرڈ',
    Advance: 'ایڈوانس',
    Premium: 'پریمیم',
  };
  return map[plan] || plan;
}

export function translateStatus(status: string, lang: Language): string {
  if (lang !== 'ur') return status;
  const map: Record<string, string> = {
    Present: 'حاضر',
    Late: 'تاخیر',
    'Half Day': 'نصف دن',
    Absent: 'غیر حاضر',
    'On Leave': 'رخصت پر',
    Active: 'فعال',
    Inactive: 'غیر فعال',
    'On Hold': 'ہولڈ پر',
    'Expiring Soon': 'جلد ختم ہونے والا',
    Suspended: 'معطل',
    Disabled: 'غیر فعال / معطل',
    Expired: 'میعاد ختم',
    Online: 'آن لائن',
    Offline: 'آف لائن',
    Pending: 'زیر التواء',
    Approved: 'منظور شدہ',
    Rejected: 'مسترد',
    Draft: 'ڈرافٹ',
    Reviewed: 'جائزہ شدہ',
  };
  return map[status] || status;
}

export function translateLeaveType(leaveType: string, lang: Language): string {
  if (lang !== 'ur') return leaveType;
  const map: Record<string, string> = {
    Casual: 'اتفاقیہ رخصت',
    Sick: 'طبی رخصت',
    Medical: 'طبی رخصت',
    Earned: 'کمائی گئی رخصت',
    Unpaid: 'بلا معاوضہ رخصت',
  };
  return map[leaveType] || leaveType;
}

export function translateRole(role: string, lang: Language): string {
  if (lang !== 'ur') return role;
  const map: Record<string, string> = {
    vendor: 'سپریم ایڈمن',
    super_admin: 'سپر ایڈمن (ناظم)',
    admin: 'پے رول ایڈمن',
    manager: 'ایچ آر مینیجر',
    employee: 'ملازم / استاد',
  };
  return map[role] || role;
}

export function translateSource(source: string, lang: Language): string {
  if (lang !== 'ur') return source;
  const map: Record<string, string> = {
    'Biometric Cloud': 'بایومیٹرک کلاؤڈ',
    'Biometric USB': 'بایومیٹرک یو ایس بی',
    'GPS Mobile': 'جی پی ایس موبائل',
    Manual: 'دستی اندراج',
  };
  return map[source] || source;
}

export function translateSeverity(severity: string, lang: Language): string {
  if (lang !== 'ur') return severity;
  const map: Record<string, string> = {
    Info: 'معلومات',
    Warning: 'انتباہ',
    Critical: 'اہم الرٹ',
  };
  return map[severity] || severity;
}

export function translateGender(gender: string, lang: Language): string {
  if (lang !== 'ur') return gender;
  return gender === 'Female' ? 'خاتون' : 'مرد';
}

