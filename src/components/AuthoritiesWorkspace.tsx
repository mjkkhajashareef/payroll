import React, { useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CalendarCheck,
  Clock,
  Crown,
  FileText,
  Fingerprint,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Receipt,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  TRANSLATIONS,
  translatePlan,
  translateRole,
  translateSource,
  translateStatus,
  tx,
  type Language,
} from '../i18n/translations';
import type {
  AttendanceCorrection,
  AttendanceRecord,
  AuthUser,
  BiometricDevice,
  Employee,
  LeaveRequest,
  OrganizationSummary,
  PayrollRun,
  SecurityAuditLog,
  Shift,
  StaffAccountInfo,
  TenantConfig,
  WorkReport,
} from '../types/erp';
import type { PlanCapabilities } from '../utils/planMatrix';
import { formatCurrencyINR, getLocalTodayDate } from '../utils/security';
import { BrandMark } from './BrandMark';
import { MandatoryFooter } from './MandatoryFooter';
import {
  AttendanceModule,
  LeavesModule,
  SecurityAuditModule,
  ShiftsModule,
  WorkReportsModule,
} from './modules/AttendanceShiftsLeavesModule';
import { BiometricModule } from './modules/BiometricModule';
import { EmployeesModule } from './modules/EmployeesModule';
import { InstitutionSettingsModule } from './modules/InstitutionSettingsModule';
import { PayrollModule } from './modules/PayrollModule';
import { SupremeVendorModule } from './modules/SupremeVendorModule';

export type ModuleKey =
  | 'overview'
  | 'supreme'
  | 'settings'
  | 'employees'
  | 'shifts'
  | 'attendance'
  | 'biometric'
  | 'leaves'
  | 'payroll'
  | 'workReports'
  | 'audit';

export const MODULE_PATHS: Record<ModuleKey, string> = {
  overview: '/user/overview',
  supreme: '/user/supreme',
  settings: '/user/settings',
  employees: '/user/employees',
  shifts: '/user/shifts',
  attendance: '/user/attendance',
  biometric: '/user/biometric',
  leaves: '/user/leaves',
  payroll: '/user/payroll',
  workReports: '/user/work-reports',
  audit: '/user/audit',
};

interface AuthoritiesWorkspaceProps {
  user: AuthUser;
  tenant: TenantConfig;
  capabilities: PlanCapabilities;
  organizations: OrganizationSummary[];
  onSwitchOrganization: (orgId: string) => Promise<void>;
  shifts: Shift[];
  employees: Employee[];
  devices: BiometricDevice[];
  attendance: AttendanceRecord[];
  corrections: AttendanceCorrection[];
  leaves: LeaveRequest[];
  workReports: WorkReport[];
  payrollRuns: PayrollRun[];
  auditLogs: SecurityAuditLog[];
  staffAccounts: StaffAccountInfo[];
  activeModule: ModuleKey;
  onSelectModule: (mod: ModuleKey) => void;
  lang: Language;
  onToggleLang: () => void;
  onLogout: () => void;
  onRefresh: () => Promise<void>;
}

export const AuthoritiesWorkspace: React.FC<AuthoritiesWorkspaceProps> = ({
  user,
  tenant,
  capabilities,
  organizations,
  onSwitchOrganization,
  shifts,
  employees,
  devices,
  attendance,
  corrections,
  leaves,
  workReports,
  payrollRuns,
  auditLogs,
  staffAccounts,
  activeModule,
  onSelectModule,
  lang,
  onToggleLang,
  onLogout,
  onRefresh,
}) => {
  const t = TRANSLATIONS[lang];
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [inspectingClient, setInspectingClient] = useState(false);

  const isVendorMasterMode = user.role === 'vendor' && !inspectingClient;
  const isSuperAdminGovernanceMode = user.role === 'super_admin';

  const todayStr = getLocalTodayDate();
  const todayAtt = attendance.filter((a) => a.date === todayStr);
  const presentToday = todayAtt.filter((a) => a.status === 'Present' || a.status === 'Late').length;
  const lateToday = todayAtt.filter((a) => a.lateMinutes > 0).length;
  const pendingLeaves = leaves.filter((l) => l.status === 'Pending').length;
  const latestRun = payrollRuns[0];

  const handleInspectOrganization = async (orgId: string) => {
    await onSwitchOrganization(orgId);
    setInspectingClient(true);
    onSelectModule('overview');
  };

  const handleExitInspect = () => {
    setInspectingClient(false);
    onSelectModule('supreme');
  };

  const navItems: Array<{
    key: ModuleKey;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    locked: boolean;
    requiredPlan?: string;
  }> = [
    {
      key: 'supreme',
      label: t.supremePanel,
      icon: <Crown className="h-4 w-4" />,
      visible: user.role === 'vendor',
      locked: false,
    },
    {
      key: 'overview',
      label: t.dashboard,
      icon: <LayoutDashboard className="h-4 w-4" />,
      visible: !isVendorMasterMode,
      locked: false,
    },
    {
      key: 'settings',
      label: t.institutionSettings,
      icon: <Building2 className="h-4 w-4" />,
      visible: !isVendorMasterMode && (user.role === 'vendor' || user.role === 'super_admin'),
      locked: false,
    },
    {
      key: 'employees',
      label: t.employees,
      icon: <Users className="h-4 w-4" />,
      visible: !isVendorMasterMode && !isSuperAdminGovernanceMode,
      locked: !capabilities.employeeDirectory,
    },
    {
      key: 'shifts',
      label: t.shifts,
      icon: <Clock className="h-4 w-4" />,
      visible: !isVendorMasterMode,
      locked: !capabilities.shiftManagement,
    },
    {
      key: 'attendance',
      label: t.attendance,
      icon: <CalendarCheck className="h-4 w-4" />,
      visible: !isVendorMasterMode && !isSuperAdminGovernanceMode,
      locked: !capabilities.manualAttendance,
    },
    {
      key: 'biometric',
      label: t.biometric,
      icon: <Fingerprint className="h-4 w-4" />,
      visible: !isVendorMasterMode && !isSuperAdminGovernanceMode,
      locked: !capabilities.biometricIntegration,
      requiredPlan: 'Advance',
    },
    {
      key: 'leaves',
      label: t.leaves,
      icon: <CalendarCheck className="h-4 w-4" />,
      visible: !isVendorMasterMode && !isSuperAdminGovernanceMode,
      locked: !capabilities.leaveManagement,
      requiredPlan: 'Standard',
    },
    {
      key: 'payroll',
      label: t.payroll,
      icon: <Receipt className="h-4 w-4" />,
      visible: !isVendorMasterMode && !isSuperAdminGovernanceMode,
      locked: !capabilities.basicPayrollAndPayslip,
    },
    {
      key: 'workReports',
      label: t.workReports,
      icon: <FileText className="h-4 w-4" />,
      visible: !isVendorMasterMode && !isSuperAdminGovernanceMode,
      locked: !capabilities.dailyWorkReports,
      requiredPlan: 'Premium',
    },
    {
      key: 'audit',
      label: t.auditLogs,
      icon: <ShieldCheck className="h-4 w-4" />,
      visible: true,
      locked: !isVendorMasterMode && !capabilities.fullSecurityAuditLog,
      requiredPlan: 'Premium',
    },
  ];

  const superAdminAllowedModules: ModuleKey[] = ['overview', 'settings', 'shifts', 'audit'];
  const resolvedActiveModule: ModuleKey =
    isVendorMasterMode && activeModule !== 'supreme' && activeModule !== 'audit'
      ? 'supreme'
      : isSuperAdminGovernanceMode && !superAdminAllowedModules.includes(activeModule)
      ? 'overview'
      : activeModule;

  const currentNav = navItems.find((n) => n.key === resolvedActiveModule);

  const renderLockedNotice = (planNeeded = 'Advance') => (
    <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
      <Lock className="mx-auto h-10 w-10 text-slate-400" />
      <h3 className="text-lg font-bold text-[#072f5e]">
        {t.lockedByPlan} ({translatePlan(capabilities.plan, lang)})
      </h3>
      <p className="mx-auto max-w-md text-sm text-slate-500">
        {tx(
          lang,
          `This module requires the ${planNeeded} Plan or higher. ${t.upgradeRequired}`,
          `یہ ماڈیول استعمال کرنے کے لیے ${translatePlan(planNeeded as TenantConfig['saasPlan'], lang)} پلان یا اس سے اعلیٰ پلان درکار ہے۔ ${t.upgradeRequired}`
        )}
      </p>
    </div>
  );

  const SidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-white border-e border-slate-200">
      <div className="p-4 space-y-5">
        <BrandMark brand={isVendorMasterMode ? 'TaleemPro' : tenant.brand} />

        {isVendorMasterMode ? (
          <div className="rounded-lg border border-[#0077d9]/30 bg-[#eef4fc] px-3 py-2.5 text-xs space-y-1">
            <div className="font-bold text-[#072f5e]">
              {tx(lang, 'Techno Evident Master SaaS', 'ٹیکنو ایویڈنٹ ماسٹر کنسول')}
            </div>
            <div className="text-slate-600 font-mono text-[11px]">
              {tx(lang, `${organizations.length} Client Organizations`, `${organizations.length} کلائنٹ ادارے`)}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-[#f4f7fb] px-3 py-2.5 text-xs space-y-1">
            <div className="font-semibold text-[#072f5e] truncate">{tenant.institutionName}</div>
            <div className="text-slate-500 font-mono text-[11px] truncate">
              {tenant.subdomain} · {translatePlan(tenant.saasPlan, lang)}
            </div>
          </div>
        )}

        <nav className="space-y-1">
          {navItems
            .filter((i) => i.visible)
            .map((item) => {
              const isActive = resolvedActiveModule === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    onSelectModule(item.key);
                    setMobileDrawerOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#0077d9] text-white'
                      : 'text-[#072f5e] hover:bg-[#eef4fc]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.locked && (
                    <Lock
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? 'text-white/80' : 'text-slate-400'
                      }`}
                    />
                  )}
                </button>
              );
            })}
        </nav>
      </div>

      <div className="border-t border-slate-200 p-4 space-y-2 text-xs">
        <div className="font-semibold text-[#072f5e] truncate">{user.displayName}</div>
        <div className="text-slate-500 text-[11px]">
          {translateRole(user.role, lang)} · {user.branch}
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#072f5e] hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>{t.logout}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f4f7fb]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[80vw] h-full bg-white">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              className="absolute end-3 top-3 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label={tx(lang, 'Close menu', 'مینو بند کریں')}
            >
              <X className="h-4 w-4" />
            </button>
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                className="rounded-lg border border-slate-200 p-2 text-[#072f5e] lg:hidden cursor-pointer"
                aria-label={tx(lang, 'Open navigation', 'نیویگیشن کھولیں')}
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="truncate text-sm font-bold text-[#072f5e]">
                {isVendorMasterMode
                  ? tx(lang, 'Techno StaffPay SaaS', 'ٹیکنو اسٹاف پے SaaS')
                  : `${tenant.brand} StaffPay`}{' '}
                <span className="text-slate-400 font-normal">/</span>{' '}
                <span className="text-[#0077d9]">{currentNav?.label}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isVendorMasterMode && (
                <span className="hidden sm:inline text-xs font-medium text-slate-500">
                  {t.activePlan}: <strong className="text-[#072f5e]">{translatePlan(tenant.saasPlan, lang)}</strong>
                </span>
              )}
              <button
                type="button"
                onClick={onToggleLang}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer whitespace-nowrap"
              >
                <Globe className="h-3.5 w-3.5 text-[#0077d9]" />
                <span>{lang === 'en' ? t.switchToUrdu : t.switchToEnglish}</span>
              </button>
            </div>
          </div>

          {/* Inspect Client Mode Banner for Supreme Admin */}
          {user.role === 'vendor' && inspectingClient && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200 bg-amber-50 px-4 py-2 sm:px-6 text-xs">
              <div className="font-semibold text-amber-900">
                {tx(
                  lang,
                  `Inspecting Client Workspace: ${tenant.institutionName} (${tenant.subdomain} · ${tenant.saasPlan} Plan)`,
                  `کلائنٹ ورک اسپیس کا معائنہ: ${tenant.institutionName} (${tenant.subdomain} · ${translatePlan(tenant.saasPlan, lang)} پلان)`
                )}
              </div>
              <button
                type="button"
                onClick={handleExitInspect}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#072f5e] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0b3e7a] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{tx(lang, 'Back to Supreme Master Console', 'سپریم ماسٹر کنسول پر واپس جائیں')}</span>
              </button>
            </div>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {resolvedActiveModule === 'overview' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-[#072f5e]">{tenant.institutionName}</h1>
                <p className="text-sm text-slate-500">
                  {tenant.subdomain} · {tenant.brand} StaffPay · {translatePlan(tenant.saasPlan, lang)} (
                  {tx(lang, `Expires ${tenant.licenseExpiry}`, `میعاد ${tenant.licenseExpiry}`)})
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">{t.totalEmployees}</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#072f5e]">
                    {employees.filter((e) => e.status === 'Active').length}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">{t.presentToday}</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#2e9e6b]">
                    {presentToday}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">{t.lateArrivals}</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-600">
                    {lateToday}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">{t.pendingLeaves}</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#0077d9]">
                    {pendingLeaves}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">{t.monthlyPayrollTotal}</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#072f5e]">
                    {latestRun ? formatCurrencyINR(latestRun.totalNetPayable) : '₹0'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">{t.biometricDevicesOnline}</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#18a4d9]">
                    {capabilities.biometricIntegration
                      ? `${devices.filter((d) => d.status === 'Online').length} / ${devices.length}`
                      : tx(lang, 'Advance+', 'ایڈوانس پلان+')}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <div className="border-b border-slate-100 px-5 py-4 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#072f5e]">
                    {tx(lang, 'Latest Attendance Activity', 'حاضری کی تازہ سرگرمیاں')}
                  </h2>
                  {!isSuperAdminGovernanceMode && (
                    <button
                      type="button"
                      onClick={() => onSelectModule('attendance')}
                      className="text-xs font-semibold text-[#0077d9] hover:underline cursor-pointer"
                    >
                      {tx(lang, 'Open Full Register →', 'مکمل حاضری رجسٹر کھولیں ←')}
                    </button>
                  )}
                </div>
                <table className="w-full text-start text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">{tx(lang, 'Date', 'تاریخ')}</th>
                      <th className="px-4 py-3 font-semibold">{tx(lang, 'Employee', 'ملازم')}</th>
                      <th className="px-4 py-3 font-semibold">{tx(lang, 'Source', 'ذریعہ')}</th>
                      <th className="px-4 py-3 font-semibold">{tx(lang, 'Sign-In / Out', 'آمد / رخصت')}</th>
                      <th className="px-4 py-3 font-semibold">{tx(lang, 'Status', 'کیفیت')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attendance.slice(0, 6).map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-3 font-mono tabular-nums">{a.date}</td>
                        <td className="px-4 py-3 font-semibold text-[#072f5e]">{a.employeeName}</td>
                        <td className="px-4 py-3 text-slate-500">{translateSource(a.source, lang)}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">
                          {a.signIn || '--'} → {a.signOut || '--'}
                        </td>
                        <td className="px-4 py-3 font-semibold">{translateStatus(a.status, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {resolvedActiveModule === 'supreme' && user.role === 'vendor' && (
            <SupremeVendorModule
              tenant={tenant}
              organizations={organizations}
              staffAccounts={staffAccounts}
              lang={lang}
              onSwitchOrganization={onSwitchOrganization}
              onInspectOrganization={handleInspectOrganization}
              onRefresh={onRefresh}
            />
          )}

          {resolvedActiveModule === 'settings' &&
            (user.role === 'vendor' || user.role === 'super_admin') && (
              <InstitutionSettingsModule
                tenant={tenant}
                staffAccounts={staffAccounts}
                currentUserId={user.id}
                lang={lang}
                onRefresh={onRefresh}
              />
            )}

          {resolvedActiveModule === 'employees' && !isSuperAdminGovernanceMode && (
            <EmployeesModule
              tenant={tenant}
              capabilities={capabilities}
              employees={employees}
              shifts={shifts}
              lang={lang}
              onRefresh={onRefresh}
            />
          )}

          {resolvedActiveModule === 'shifts' && (
            <ShiftsModule
              tenant={tenant}
              shifts={shifts}
              lang={lang}
              onRefresh={onRefresh}
            />
          )}

          {resolvedActiveModule === 'attendance' && !isSuperAdminGovernanceMode && (
            <AttendanceModule
              employees={employees}
              attendance={attendance}
              corrections={corrections}
              capabilities={capabilities}
              lang={lang}
              onRefresh={onRefresh}
            />
          )}

          {resolvedActiveModule === 'biometric' && !isSuperAdminGovernanceMode &&
            (capabilities.biometricIntegration ? (
              <BiometricModule
                tenant={tenant}
                devices={devices}
                employees={employees}
                attendance={attendance}
                lang={lang}
                onRefresh={onRefresh}
              />
            ) : (
              renderLockedNotice('Advance')
            ))}

          {resolvedActiveModule === 'leaves' && !isSuperAdminGovernanceMode &&
            (capabilities.leaveManagement ? (
              <LeavesModule
                tenant={tenant}
                employees={employees}
                leaves={leaves}
                lang={lang}
                onRefresh={onRefresh}
              />
            ) : (
              renderLockedNotice('Standard')
            ))}

          {resolvedActiveModule === 'payroll' && !isSuperAdminGovernanceMode && (
            <PayrollModule
              tenant={tenant}
              capabilities={capabilities}
              employees={employees}
              payrollRuns={payrollRuns}
              lang={lang}
              userRole={user.role}
              onRefresh={onRefresh}
            />
          )}

          {resolvedActiveModule === 'workReports' && !isSuperAdminGovernanceMode &&
            (capabilities.dailyWorkReports ? (
              <WorkReportsModule workReports={workReports} lang={lang} />
            ) : (
              renderLockedNotice('Premium')
            ))}

          {resolvedActiveModule === 'audit' &&
            (isVendorMasterMode || capabilities.fullSecurityAuditLog ? (
              <SecurityAuditModule logs={auditLogs} lang={lang} />
            ) : (
              renderLockedNotice('Premium')
            ))}
        </main>

        <MandatoryFooter lang={lang} />
      </div>
    </div>
  );
};
