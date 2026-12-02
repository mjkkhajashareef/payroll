import { useCallback, useEffect, useState } from 'react';
import { AuthoritiesWorkspace, MODULE_PATHS, type ModuleKey } from './components/AuthoritiesWorkspace';
import { AuthorityLoginScreen, StaffLoginScreen } from './components/LoginPortals';
import { StaffSelfService } from './components/StaffSelfService';
import type { Language } from './i18n/translations';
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
  SecurityAuditLog,
  Shift,
  StaffAccountInfo,
  TenantConfig,
  WorkReport,
} from './types/erp';
import { ApiError, apiRequest, setStoredToken } from './utils/api';
import type { PlanCapabilities } from './utils/planMatrix';

interface BootstrapPayload {
  tenant: TenantConfig;
  capabilities: PlanCapabilities;
  organizations?: OrganizationSummary[];
  shifts: Shift[];
  employees?: Employee[];
  employee?: Employee;
  devices?: BiometricDevice[];
  attendance: AttendanceRecord[];
  corrections?: AttendanceCorrection[];
  leaves?: LeaveRequest[];
  workReports?: WorkReport[];
  payrollRuns: PayrollRun[];
  auditLogs?: SecurityAuditLog[];
  staffAccounts?: StaffAccountInfo[];
}

function detectPortalFromPath(pathname: string): 'user' | 'login' {
  const lower = pathname.toLowerCase();
  if (lower.startsWith('/login')) return 'login';
  return 'user';
}

function detectModuleFromPath(pathname: string): ModuleKey {
  const lower = pathname.toLowerCase();
  if (lower.includes('/supreme')) return 'supreme';
  if (lower.includes('/settings')) return 'settings';
  if (lower.includes('/employees')) return 'employees';
  if (lower.includes('/shifts')) return 'shifts';
  if (lower.includes('/attendance')) return 'attendance';
  if (lower.includes('/biometric')) return 'biometric';
  if (lower.includes('/leaves')) return 'leaves';
  if (lower.includes('/payroll')) return 'payroll';
  if (lower.includes('/work-reports') || lower.includes('/workreports')) return 'workReports';
  if (lower.includes('/audit')) return 'audit';
  return 'overview';
}

const IDLE_LIMIT_MS = 30 * 60 * 1000; // 30-minute auto-logout

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [lang, setLang] = useState<Language>('en');

  const [publicBrand, setPublicBrand] = useState<{
    brand: BrandKey;
    subdomain: string;
    institutionName: string;
    isCentralDomain?: boolean;
  }>({
    brand: 'TaleemPro',
    subdomain: 'payroll.technoevident.tech',
    institutionName: 'Techno Evident StaffPay',
    isCentralDomain: true,
  });

  const [user, setUser] = useState<AuthUser | null>(null);
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [subscriptionHoldReason, setSubscriptionHoldReason] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [activeModule, setActiveModule] = useState<ModuleKey>(() =>
    detectModuleFromPath(window.location.pathname)
  );

  // Sync HTML dir & lang attributes for Urdu Nastaliq RTL / English LTR
  useEffect(() => {
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const onPop = () => {
      setPathname(window.location.pathname);
      setActiveModule(detectModuleFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigateUrl = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
    }
  }, []);

  const refreshPublicBrand = useCallback(async () => {
    try {
      const host = typeof window !== 'undefined' ? window.location.host : '';
      const brandRes = await apiRequest<{
        brand: BrandKey;
        subdomain: string;
        institutionName: string;
        isCentralDomain?: boolean;
      }>(`/api/public/brand?host=${encodeURIComponent(host)}`);
      setPublicBrand(brandRes);
    } catch {
      setPublicBrand({
        brand: 'TaleemPro',
        subdomain: 'payroll.technoevident.tech',
        institutionName: 'Techno Evident StaffPay',
        isCentralDomain: true,
      });
    }
  }, []);

  const handleLogout = useCallback(async () => {
    const currentPortal = detectPortalFromPath(window.location.pathname);
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore if already expired
    }
    setStoredToken(null);
    setUser(null);
    setData(null);
    setSubscriptionHoldReason(null);
    await refreshPublicBrand();
    navigateUrl(currentPortal === 'login' ? '/login' : '/user');
  }, [navigateUrl, refreshPublicBrand]);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await apiRequest<BootstrapPayload>('/api/bootstrap');
      setSubscriptionHoldReason(null);
      setData(res);
      if (res?.tenant) {
        setPublicBrand({
          brand: res.tenant.brand,
          subdomain: res.tenant.subdomain,
          institutionName: res.tenant.institutionName,
        });
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
        setUser(null);
        setData(null);
      } else if (
        (err instanceof ApiError && (err.status === 403 || err.code === 'SUBSCRIPTION_HOLD')) ||
        (err instanceof Error && /On Hold|Suspended/i.test(err.message))
      ) {
        setSubscriptionHoldReason(
          err instanceof Error
            ? err.message
            : 'Organization subscription is currently On Hold or Suspended.'
        );
      }
    }
  }, []);

  // Initial load: check public brand & restore active HttpOnly cookie session if present
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const host = typeof window !== 'undefined' ? window.location.host : '';
        const brandRes = await apiRequest<{
          brand: BrandKey;
          subdomain: string;
          institutionName: string;
          isCentralDomain?: boolean;
        }>(`/api/public/brand?host=${encodeURIComponent(host)}`);
        if (active) setPublicBrand(brandRes);
      } catch {
        // fallback defaults
      }

      try {
        const me = await apiRequest<{ user: AuthUser }>('/api/auth/me');
        if (active && me?.user) {
          setUser(me.user);
          await loadBootstrap();
        }
      } catch {
        setStoredToken(null);
      }
      if (active) setInitializing(false);
    })();
    return () => {
      active = false;
    };
  }, [loadBootstrap]);

  // 30-minute idle auto-logout watchdog
  useEffect(() => {
    if (!user) return;
    let timer = window.setTimeout(() => {
      handleLogout();
    }, IDLE_LIMIT_MS);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        handleLogout();
      }, IDLE_LIMIT_MS);
    };

    const events = ['mousemove', 'keydown', 'click', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [user, handleLogout]);

  const handleLoginSuccess = async (loggedUser: AuthUser, tenant: TenantConfig) => {
    setUser(loggedUser);
    setPublicBrand({
      brand: tenant.brand,
      subdomain: tenant.subdomain,
      institutionName: tenant.institutionName,
    });
    await loadBootstrap();
    if (loggedUser.portal === 'login') {
      navigateUrl('/login/self-service');
    } else {
      const startMod: ModuleKey = loggedUser.role === 'vendor' ? 'supreme' : 'overview';
      setActiveModule(startMod);
      navigateUrl(MODULE_PATHS[startMod]);
    }
  };

  const handleSelectModule = (mod: ModuleKey) => {
    setActiveModule(mod);
    navigateUrl(MODULE_PATHS[mod]);
  };

  const handleSwitchOrganization = async (orgId: string) => {
    await apiRequest(`/api/organizations/${orgId}/switch`, { method: 'POST' });
    setUser((prev) => (prev ? { ...prev, tenantId: orgId } : prev));
    await loadBootstrap();
  };

  if (initializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f4f7fb] text-sm font-semibold text-[#072f5e]">
        {lang === 'ur' ? 'ٹیکنو اسٹاف پے ای آر پی لوڈ ہو رہا ہے...' : 'Loading Techno StaffPay ERP...'}
      </div>
    );
  }

  if (subscriptionHoldReason) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f4f7fb] p-4">
        <div className="w-full max-w-md rounded-xl border border-orange-200 bg-white p-6 text-center space-y-4">
          <div className="text-lg font-bold text-[#072f5e]">{publicBrand.institutionName}</div>
          <div className="rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-medium text-orange-800">
            {subscriptionHoldReason}
          </div>
          <p className="text-xs text-slate-500">
            {lang === 'ur'
              ? 'سبسکرپشن کی ادائیگی یا تجدید کے لیے براہِ کرم ٹیکنو ایویڈنٹ سپورٹ سے رابطہ کریں۔'
              : 'Please contact Techno Evident Support to renew or reactivate your subscription.'}
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'en' ? 'ur' : 'en'))}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-[#072f5e] cursor-pointer"
            >
              {lang === 'en' ? 'اردو' : 'English'}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg bg-[#072f5e] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {lang === 'ur' ? 'سائن آؤٹ کریں' : 'Sign Out'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const portal = detectPortalFromPath(pathname);

  // Strict URL-Based Dual Portal Routing when unauthenticated
  if (!user || !data) {
    if (portal === 'login') {
      return (
        <StaffLoginScreen
          brand={publicBrand.brand}
          institutionName={publicBrand.institutionName}
          subdomain={publicBrand.subdomain}
          isCentralDomain={publicBrand.isCentralDomain}
          lang={lang}
          onToggleLang={() => setLang((l) => (l === 'en' ? 'ur' : 'en'))}
          onLoginSuccess={handleLoginSuccess}
        />
      );
    }

    return (
      <AuthorityLoginScreen
        brand={publicBrand.brand}
        institutionName={publicBrand.institutionName}
        subdomain={publicBrand.subdomain}
        isCentralDomain={publicBrand.isCentralDomain}
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'en' ? 'ur' : 'en'))}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  // Authenticated Employee Self-Service Portal (/login/self-service)
  if (user.portal === 'login' && data.employee) {
    return (
      <StaffSelfService
        user={user}
        tenant={data.tenant}
        capabilities={data.capabilities}
        employee={data.employee}
        attendance={data.attendance}
        leaves={data.leaves || []}
        workReports={data.workReports || []}
        payrollRuns={data.payrollRuns}
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'en' ? 'ur' : 'en'))}
        onLogout={handleLogout}
        onRefresh={loadBootstrap}
      />
    );
  }

  // Authenticated Authorities & Management Workspace (/user/...)
  return (
    <AuthoritiesWorkspace
      user={user}
      tenant={data.tenant}
      capabilities={data.capabilities}
      organizations={data.organizations || []}
      onSwitchOrganization={handleSwitchOrganization}
      shifts={data.shifts}
      employees={data.employees || []}
      devices={data.devices || []}
      attendance={data.attendance}
      corrections={data.corrections || []}
      leaves={data.leaves || []}
      workReports={data.workReports || []}
      payrollRuns={data.payrollRuns}
      auditLogs={data.auditLogs || []}
      staffAccounts={data.staffAccounts || []}
      activeModule={activeModule}
      onSelectModule={handleSelectModule}
      lang={lang}
      onToggleLang={() => setLang((l) => (l === 'en' ? 'ur' : 'en'))}
      onLogout={handleLogout}
      onRefresh={loadBootstrap}
    />
  );
}
