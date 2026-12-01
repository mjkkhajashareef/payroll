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
  PayrollRun,
  SecurityAuditLog,
  Shift,
  StaffAccountInfo,
  TenantConfig,
  WorkReport,
} from './types/erp';
import { ApiError, apiRequest, getStoredToken, setStoredToken } from './utils/api';
import type { PlanCapabilities } from './utils/planMatrix';

interface BootstrapPayload {
  tenant: TenantConfig;
  capabilities: PlanCapabilities;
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
  if (lower.includes('/modules/supreme')) return 'supreme';
  if (lower.includes('/modules/settings')) return 'settings';
  if (lower.includes('/modules/employees')) return 'employees';
  if (lower.includes('/modules/shifts')) return 'shifts';
  if (lower.includes('/modules/attendance')) return 'attendance';
  if (lower.includes('/modules/biometric')) return 'biometric';
  if (lower.includes('/modules/leaves')) return 'leaves';
  if (lower.includes('/modules/payroll')) return 'payroll';
  if (lower.includes('/modules/workreports')) return 'workReports';
  if (lower.includes('/modules/audit')) return 'audit';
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
  }>({
    brand: 'TaleemPro',
    subdomain: 'payroll.taleempro.com',
    institutionName: 'Al-Noor International Academy & Trust',
  });

  const [user, setUser] = useState<AuthUser | null>(null);
  const [data, setData] = useState<BootstrapPayload | null>(null);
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
    navigateUrl(currentPortal === 'login' ? '/login' : '/user');
  }, [navigateUrl]);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await apiRequest<BootstrapPayload>('/api/bootstrap');
      setData(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
        setUser(null);
        setData(null);
      }
    }
  }, []);

  // Initial load: check public brand & restore active session if present
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const brandRes = await apiRequest<{
          brand: BrandKey;
          subdomain: string;
          institutionName: string;
        }>('/api/public/brand');
        if (active) setPublicBrand(brandRes);
      } catch {
        // fallback defaults
      }

      const token = getStoredToken();
      if (token) {
        try {
          const me = await apiRequest<{ user: AuthUser }>('/api/auth/me');
          if (active) {
            setUser(me.user);
            await loadBootstrap();
          }
        } catch {
          setStoredToken(null);
        }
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
      navigateUrl('/login/modules/StaffSelfService/index.php');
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

  if (initializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f4f7fb] text-sm font-semibold text-[#072f5e]">
        Loading Techno StaffPay ERP...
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
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'en' ? 'ur' : 'en'))}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  // Authenticated Employee Self-Service Portal (/login/modules/StaffSelfService/index.php)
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

  // Authenticated Authorities & Management Workspace (/user/modules/...)
  return (
    <AuthoritiesWorkspace
      user={user}
      tenant={data.tenant}
      capabilities={data.capabilities}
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
