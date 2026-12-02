import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Plus,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  translatePlan,
  translateStatus,
  tx,
  type Language,
} from '../../i18n/translations';
import type {
  BrandKey,
  FeatureOverrides,
  LicenseStatus,
  OrganizationSummary,
  SaaSPlan,
  StaffAccountInfo,
  TenantConfig,
} from '../../types/erp';
import { apiRequest } from '../../utils/api';
import {
  FEATURE_OVERRIDE_OPTIONS,
  getPlanCapabilities,
  getPlanDescription,
} from '../../utils/planMatrix';
import { validateStrongPassword } from '../../utils/security';

interface SupremeVendorModuleProps {
  tenant: TenantConfig;
  organizations: OrganizationSummary[];
  staffAccounts: StaffAccountInfo[];
  lang: Language;
  onSwitchOrganization: (orgId: string) => Promise<void>;
  onInspectOrganization?: (orgId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}

const PLANS: SaaSPlan[] = ['Basic', 'Standard', 'Advance', 'Premium'];
const BRANDS: BrandKey[] = ['TaleemPro', 'EdSof', 'PhilSof'];
const STATUSES: LicenseStatus[] = ['Active', 'Expiring Soon', 'On Hold', 'Suspended'];

function statusBadgeClasses(status: LicenseStatus): string {
  switch (status) {
    case 'Active':
      return 'bg-emerald-50 text-[#2e9e6b] border-emerald-200';
    case 'Expiring Soon':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'On Hold':
      return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'Suspended':
      return 'bg-red-50 text-red-700 border-red-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export const SupremeVendorModule: React.FC<SupremeVendorModuleProps> = ({
  tenant,
  organizations,
  staffAccounts,
  lang,
  onSwitchOrganization,
  onInspectOrganization,
  onRefresh,
}) => {
  const nazimAccount = staffAccounts.find((s) => s.role === 'super_admin');

  // Directory filters
  const [planFilter, setPlanFilter] = useState<SaaSPlan | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<LicenseStatus | 'All'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [revealedPassIds, setRevealedPassIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Active organization editor state
  const [institutionName, setInstitutionName] = useState(tenant.institutionName);
  const [institutionAddress, setInstitutionAddress] = useState(tenant.institutionAddress);
  const [institutionPhone, setInstitutionPhone] = useState(tenant.institutionPhone);
  const [institutionEmail, setInstitutionEmail] = useState(tenant.institutionEmail);
  const [branchesText, setBranchesText] = useState(tenant.branches.join(', '));
  const [brand, setBrand] = useState<BrandKey>(tenant.brand);
  const [saasPlan, setSaasPlan] = useState<SaaSPlan>(tenant.saasPlan);
  const [subdomain, setSubdomain] = useState(tenant.subdomain);
  const [licenseExpiry, setLicenseExpiry] = useState(tenant.licenseExpiry);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus>(tenant.licenseStatus);
  const [nazimUsername, setNazimUsername] = useState(nazimAccount?.username || 'nazim');
  const [nazimDisplayName, setNazimDisplayName] = useState(
    nazimAccount?.displayName || 'Client Super Admin (Nazim)'
  );
  const [nazimNewPassword, setNazimNewPassword] = useState('');
  const [featureOverrides, setFeatureOverrides] = useState<FeatureOverrides>(
    tenant.featureOverrides || {}
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const normalizeSubPreview = (raw: string): string => {
    const clean = raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//i, '')
      .split('/')[0]
      .split(':')[0]
      .replace(/^\.+|\.+$/g, '');
    if (!clean) return '';
    return clean.includes('.') ? clean : `${clean}.technoevident.tech`;
  };

  useEffect(() => {
    const nAcc = staffAccounts.find((s) => s.role === 'super_admin');
    setInstitutionName(tenant.institutionName);
    setInstitutionAddress(tenant.institutionAddress);
    setInstitutionPhone(tenant.institutionPhone);
    setInstitutionEmail(tenant.institutionEmail);
    setBranchesText(tenant.branches.join(', '));
    setBrand(tenant.brand);
    setSaasPlan(tenant.saasPlan);
    setSubdomain(tenant.subdomain);
    setLicenseExpiry(tenant.licenseExpiry);
    setLicenseStatus(tenant.licenseStatus);
    setNazimUsername(nAcc?.username || 'nazim');
    setNazimDisplayName(nAcc?.displayName || 'Client Super Admin (Nazim)');
    setNazimNewPassword('');
    setFeatureOverrides(tenant.featureOverrides || {});
  }, [tenant, staffAccounts]);

  // Create New Client Organization modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    institutionName: '',
    subdomain: '',
    brand: 'TaleemPro' as BrandKey,
    saasPlan: 'Standard' as SaaSPlan,
    licenseExpiry: '2027-03-31',
    institutionPhone: '',
    institutionEmail: '',
    institutionAddress: '',
    branchesText: 'Main Campus',
    nazimUsername: '',
    nazimDisplayName: '',
    nazimPassword: '',
    featureOverrides: {} as FeatureOverrides,
  });

  // Edit Organization modal
  const [editingOrg, setEditingOrg] = useState<OrganizationSummary | null>(null);
  const [editForm, setEditForm] = useState({
    institutionName: '',
    subdomain: '',
    brand: 'TaleemPro' as BrandKey,
    saasPlan: 'Basic' as SaaSPlan,
    licenseExpiry: '2027-03-31',
    licenseStatus: 'Active' as LicenseStatus,
    institutionPhone: '',
    institutionEmail: '',
    institutionAddress: '',
    branchesText: 'Main Campus',
    nazimUsername: '',
    nazimDisplayName: '',
    nazimPassword: '',
    featureOverrides: {} as FeatureOverrides,
  });

  const renderFeatureOverrideGrid = (
    selectedPlan: SaaSPlan,
    currentOverrides: FeatureOverrides,
    onChangeOverrides: (next: FeatureOverrides) => void
  ) => {
    const baseCaps = getPlanCapabilities(selectedPlan);
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#072f5e]">
            {tx(
              lang,
              'Per-Client Custom Feature Add-Ons (Override Plan Defaults)',
              'کلائنٹ کے لیے اضافی ماڈیولز (پلان کے علاوہ حسبِ ضرورت فیچرز فعال کریں)'
            )}
          </div>
          <span className="text-[11px] text-slate-500">
            {tx(
              lang,
              `Included in ${selectedPlan} Plan + custom checked add-ons`,
              `${translatePlan(selectedPlan, lang)} پلان میں شامل فیچرز + اضافی منتخب کردہ فیچرز`
            )}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          {FEATURE_OVERRIDE_OPTIONS.map((opt) => {
            const includedInPlan = Boolean(baseCaps[opt.key]);
            const enabledByOverride = Boolean(currentOverrides[opt.key]);
            const checked = includedInPlan || enabledByOverride;
            return (
              <label
                key={opt.key}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                  includedInPlan
                    ? 'border-emerald-200 bg-emerald-50/60 text-slate-700'
                    : enabledByOverride
                    ? 'border-[#0077d9]/40 bg-[#eef4fc] text-[#072f5e]'
                    : 'border-slate-200 bg-white text-slate-700 cursor-pointer hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    disabled={includedInPlan}
                    checked={checked}
                    onChange={(e) =>
                      onChangeOverrides({
                        ...currentOverrides,
                        [opt.key]: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#0077d9]"
                  />
                  <span className="truncate font-medium">
                    {lang === 'ur' ? opt.labelUr : opt.labelEn}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] font-semibold text-slate-500">
                  {includedInPlan
                    ? tx(lang, 'Plan', 'پلان')
                    : enabledByOverride
                    ? tx(lang, 'Add-On', 'اضافی')
                    : opt.minPlan}
                </span>
              </label>
            );
          })}
        </div>
      </div>
    );
  };

  // Plan & Status Aggregates
  const stats = useMemo(() => {
    const byPlan: Record<SaaSPlan, number> = { Basic: 0, Standard: 0, Advance: 0, Premium: 0 };
    let activeCount = 0;
    let holdOrSuspendedCount = 0;
    let totalStaff = 0;

    for (const o of organizations) {
      byPlan[o.saasPlan] = (byPlan[o.saasPlan] || 0) + 1;
      if (o.licenseStatus === 'Active') activeCount++;
      if (o.licenseStatus === 'On Hold' || o.licenseStatus === 'Suspended') holdOrSuspendedCount++;
      totalStaff += o.employeeCount ?? 0;
    }

    return {
      total: organizations.length,
      activeCount,
      holdOrSuspendedCount,
      totalStaff,
      byPlan,
    };
  }, [organizations]);

  const filteredOrgs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return organizations.filter((o) => {
      if (planFilter !== 'All' && o.saasPlan !== planFilter) return false;
      if (statusFilter !== 'All' && o.licenseStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        o.institutionName.toLowerCase().includes(q) ||
        o.subdomain.toLowerCase().includes(q) ||
        (o.nazimUsername || '').toLowerCase().includes(q)
      );
    });
  }, [organizations, planFilter, statusFilter, searchQuery]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nazimNewPassword.trim()) {
      const pwCheck = validateStrongPassword(nazimNewPassword.trim());
      if (!pwCheck.valid) {
        setNotice({ type: 'error', text: pwCheck.error || tx(lang, 'Weak password.', 'پاس ورڈ مضبوط نہیں ہے۔') });
        return;
      }
    }
    setSaving(true);
    setNotice(null);
    try {
      await apiRequest('/api/tenant', {
        method: 'PUT',
        body: JSON.stringify({
          institutionName,
          institutionAddress,
          institutionPhone,
          institutionEmail,
          branches: branchesText
            .split(',')
            .map((b) => b.trim())
            .filter(Boolean),
          brand,
          saasPlan,
          subdomain,
          licenseExpiry,
          licenseStatus,
          featureOverrides,
          nazimUsername,
          nazimDisplayName,
          nazimNewPassword: nazimNewPassword || undefined,
        }),
      });
      setNazimNewPassword('');
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Saved ${institutionName} · ${brand} (${saasPlan} Plan) on ${subdomain}.`,
          `${institutionName} محفوظ ہو گیا · ${brand} (${translatePlan(saasPlan, lang)} پلان) برائے ${subdomain}۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Failed to update organization.', 'ادارے کی تفصیلات محفوظ نہیں ہو سکیں۔'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSub = normalizeSubPreview(createForm.subdomain);
    if (!cleanSub) {
      setModalError(tx(lang, 'Please enter a valid subdomain.', 'براہِ کرم درست سب ڈومین درج کریں۔'));
      return;
    }
    const pwCheck = validateStrongPassword(createForm.nazimPassword.trim());
    if (!pwCheck.valid) {
      setModalError(pwCheck.error || tx(lang, 'Weak password.', 'پاس ورڈ مضبوط نہیں ہے۔'));
      return;
    }
    setSaving(true);
    setNotice(null);
    setModalError(null);
    try {
      await apiRequest('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({
          institutionName: createForm.institutionName.trim(),
          subdomain: cleanSub,
          brand: createForm.brand,
          saasPlan: createForm.saasPlan,
          licenseExpiry: createForm.licenseExpiry,
          institutionPhone: createForm.institutionPhone.trim(),
          institutionEmail: createForm.institutionEmail.trim(),
          institutionAddress: createForm.institutionAddress.trim(),
          branches: createForm.branchesText.split(',').map((b) => b.trim()).filter(Boolean),
          featureOverrides: createForm.featureOverrides,
          nazimUsername: createForm.nazimUsername.trim(),
          nazimDisplayName: createForm.nazimDisplayName.trim() || `${createForm.institutionName.trim()} Nazim`,
          nazimPassword: createForm.nazimPassword.trim(),
        }),
      });
      setShowCreateModal(false);
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Client "${createForm.institutionName}" created on ${cleanSub} with Nazim ID "${createForm.nazimUsername}".`,
          `نیا کلائنٹ "${createForm.institutionName}" (${cleanSub}) ناظم آئی ڈی "${createForm.nazimUsername}" کے ساتھ تیار کر دیا گیا ہے۔`
        ),
      });
      setCreateForm({
        institutionName: '',
        subdomain: '',
        brand: 'TaleemPro',
        saasPlan: 'Standard',
        licenseExpiry: '2027-03-31',
        institutionPhone: '',
        institutionEmail: '',
        institutionAddress: '',
        branchesText: 'Main Campus',
        nazimUsername: '',
        nazimDisplayName: '',
        nazimPassword: '',
        featureOverrides: {},
      });
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : tx(lang, 'Could not create organization.', 'نیا ادارہ نہیں بن سکا۔');
      setModalError(msg);
      setNotice({ type: 'error', text: msg });
    } finally {
      setSaving(false);
    }
  };

  const openEditOrgModal = (org: OrganizationSummary) => {
    setModalError(null);
    setEditingOrg(org);
    setEditForm({
      institutionName: org.institutionName,
      subdomain: org.subdomain,
      brand: org.brand,
      saasPlan: org.saasPlan,
      licenseExpiry: org.licenseExpiry,
      licenseStatus: org.licenseStatus,
      institutionPhone: org.institutionPhone || '',
      institutionEmail: org.institutionEmail || '',
      institutionAddress: org.institutionAddress || '',
      branchesText: (org.branches || ['Main Campus']).join(', '),
      nazimUsername: org.nazimUsername || '',
      nazimDisplayName: org.nazimDisplayName || '',
      nazimPassword: '',
      featureOverrides: org.featureOverrides || {},
    });
  };

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrg) return;
    const cleanSub = normalizeSubPreview(editForm.subdomain);
    if (editForm.nazimPassword.trim().length > 0) {
      const pwCheck = validateStrongPassword(editForm.nazimPassword.trim());
      if (!pwCheck.valid) {
        setModalError(pwCheck.error || tx(lang, 'Weak password.', 'پاس ورڈ مضبوط نہیں ہے۔'));
        return;
      }
    }
    setSaving(true);
    setNotice(null);
    setModalError(null);
    try {
      await apiRequest(`/api/organizations/${editingOrg.id}/update`, {
        method: 'POST',
        body: JSON.stringify({
          institutionName: editForm.institutionName.trim(),
          subdomain: cleanSub || editForm.subdomain.trim(),
          brand: editForm.brand,
          saasPlan: editForm.saasPlan,
          licenseExpiry: editForm.licenseExpiry,
          licenseStatus: editForm.licenseStatus,
          institutionPhone: editForm.institutionPhone.trim(),
          institutionEmail: editForm.institutionEmail.trim(),
          institutionAddress: editForm.institutionAddress.trim(),
          branches: editForm.branchesText.split(',').map((b) => b.trim()).filter(Boolean),
          featureOverrides: editForm.featureOverrides,
          nazimUsername: editForm.nazimUsername.trim() || undefined,
          nazimDisplayName: editForm.nazimDisplayName.trim() || undefined,
          nazimNewPassword: editForm.nazimPassword.trim() || undefined,
        }),
      });
      setEditingOrg(null);
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Updated client "${editForm.institutionName}" (${cleanSub || editForm.subdomain}).`,
          `کلائنٹ "${editForm.institutionName}" (${cleanSub || editForm.subdomain}) اپ ڈیٹ ہو گیا۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : tx(lang, 'Could not update organization.', 'تبدیلیاں محفوظ نہیں ہو سکیں۔');
      setModalError(msg);
      setNotice({ type: 'error', text: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (org: OrganizationSummary, nextStatus: LicenseStatus) => {
    setActionBusyId(org.id);
    setNotice(null);
    try {
      await apiRequest(`/api/organizations/${org.id}/update`, {
        method: 'POST',
        body: JSON.stringify({ licenseStatus: nextStatus }),
      });
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `${org.institutionName} subscription marked as ${nextStatus}.`,
          `${org.institutionName} کی سبسکرپشن "${translateStatus(nextStatus, lang)}" کر دی گئی ہے۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Status update failed.', 'کیفیت تبدیل نہیں ہو سکی۔'),
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDeleteOrg = async (org: OrganizationSummary) => {
    setActionBusyId(org.id);
    setNotice(null);
    try {
      await apiRequest(`/api/organizations/${org.id}/delete`, { method: 'POST' });
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Organization "${org.institutionName}" removed.`,
          `ادارہ "${org.institutionName}" حذف کر دیا گیا۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Delete failed.', 'حذف نہیں ہو سکا۔'),
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const copyClientHandover = async (org: OrganizationSummary) => {
    const centralDomain = 'payroll.technoevident.tech';
    const cleanSub = org.subdomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const hasCustomDomain = Boolean(cleanSub && cleanSub.toLowerCase() !== centralDomain);
    const passText = org.nazimIssuedPassword
      ? org.nazimIssuedPassword
      : tx(lang, '(Reset via Supreme Edit to generate)', '(نیا پاس ورڈ ایڈٹ سے سیٹ کریں)');
    const text =
      lang === 'ur'
        ? `${org.brand} StaffPay — کلائنٹ ہینڈ اوور تفصیلات\nادارہ: ${org.institutionName}\nایڈمن پورٹل (ابھی فعال): https://${centralDomain}/user\nعملہ پورٹل (ابھی فعال): https://${centralDomain}/login\n${hasCustomDomain ? `اختیاری کسٹم ڈومین (DNS پوائنٹ کرنے کے بعد): https://${cleanSub}/user اور https://${cleanSub}/login\n` : ''}ناظم یوزر آئی ڈی: ${org.nazimUsername || 'nazim'}\nناظم پاس ورڈ: ${passText}\nپلان: ${translatePlan(org.saasPlan, lang)} | میعاد: ${org.licenseExpiry}`
        : `${org.brand} StaffPay — Client Handover Details\nInstitution: ${org.institutionName}\nAdmin Portal (Active Now): https://${centralDomain}/user\nStaff Portal (Active Now): https://${centralDomain}/login\n${hasCustomDomain ? `Optional Custom Domain (Once DNS Pointed): https://${cleanSub}/user & https://${cleanSub}/login\n` : ''}Nazim Username: ${org.nazimUsername || 'nazim'}\nNazim Password: ${passText}\nPlan: ${org.saasPlan} | Valid Until: ${org.licenseExpiry}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(org.id);
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      setNotice({ type: 'success', text });
    }
  };

  const toggleRevealPassword = (orgId: string) => {
    setRevealedPassIds((prev) => ({ ...prev, [orgId]: !prev[orgId] }));
  };

  return (
    <div className="space-y-6">
      {/* Top Title & New Client CTA */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e] flex items-center gap-2">
            <Crown className="h-5 w-5 text-[#0077d9]" />
            <span>
              {tx(
                lang,
                'Supreme Vendor Master Console & SaaS Client Directory',
                'سپریم وینڈر ماسٹر کنسول اور کلائنٹ اداروں کی فہرست'
              )}
            </span>
          </h2>
          <p className="text-sm text-slate-500">
            {tx(
              lang,
              'Manage client subdomains, SaaS plan tiers, billing holds/suspensions, and Nazim login credentials from one central control room.',
              'ایک ہی کنٹرول روم سے تمام کلائنٹس کے سب ڈومین، سافٹ ویئر پلان، سبسکرپشن ہولڈ/معطلی اور ناظم آئی ڈی پاس ورڈ سنبھالیں۔'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setModalError(null);
            setShowCreateModal(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>{tx(lang, 'Onboard New Client Organization', 'نیا کلائنٹ ادارہ شامل کریں')}</span>
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm font-medium ${
            notice.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Aggregate SaaS KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {tx(lang, 'Total Client Institutions', 'کل کلائنٹ ادارے')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#072f5e]">
            {stats.total}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {tx(lang, 'Active Subscriptions', 'فعال سبسکرپشنز')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#2e9e6b]">
            {stats.activeCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {tx(lang, 'On Hold / Suspended', 'ہولڈ یا معطل کلائنٹس')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-orange-600">
            {stats.holdOrSuspendedCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {tx(lang, 'Total Staff Across Clients', 'تمام اداروں کا کل عملہ')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0077d9]">
            {stats.totalStaff}
          </div>
        </div>
      </div>

      {/* Plan-Wise Filter Bar + Status Filter + Search */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPlanFilter('All')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer transition-colors ${
                planFilter === 'All'
                  ? 'bg-[#072f5e] text-white border-[#072f5e]'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tx(lang, `All Plans (${stats.total})`, `تمام پلان (${stats.total})`)}
            </button>
            {PLANS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPlanFilter(p)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer transition-colors ${
                  planFilter === p
                    ? 'bg-[#0077d9] text-white border-[#0077d9]'
                    : 'bg-white text-[#072f5e] border-slate-200 hover:bg-[#eef4fc]'
                }`}
              >
                {translatePlan(p, lang)} ({stats.byPlan[p] || 0})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as LicenseStatus | 'All')}
              className="rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-1.5 text-xs font-semibold text-[#072f5e]"
            >
              <option value="All">{tx(lang, 'All Statuses', 'تمام کیفیات')}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {translateStatus(s, lang)}
                </option>
              ))}
            </select>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute start-2.5 top-2.5" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tx(lang, 'Search school / subdomain / ID...', 'ادارہ / سب ڈومین / آئی ڈی تلاش کریں...')}
                className="rounded-lg border border-slate-200 bg-[#eef4fc] ps-8 pe-3 py-1.5 text-xs text-[#072f5e] w-56"
              />
            </div>
          </div>
        </div>

        {/* Client Cards Grid */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filteredOrgs.map((org) => {
            const isSelected = org.id === tenant.id;
            const isRevealed = Boolean(revealedPassIds[org.id]);
            const isOnHoldOrSuspended =
              org.licenseStatus === 'On Hold' || org.licenseStatus === 'Suspended';
            const cleanSub = org.subdomain.replace(/^https?:\/\//i, '');

            return (
              <div
                key={org.id}
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  isSelected
                    ? 'border-[#0077d9] bg-[#eef4fc]/40'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-[#072f5e] truncate">
                        {org.institutionName}
                      </h3>
                      <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-[#072f5e]">
                        {org.brand} · {translatePlan(org.saasPlan, lang)}
                      </span>
                      {Object.values(org.featureOverrides || {}).filter(Boolean).length > 0 && (
                        <span className="rounded border border-[#0077d9]/30 bg-[#eef4fc] px-2 py-0.5 text-[10px] font-bold text-[#0077d9]">
                          +{Object.values(org.featureOverrides || {}).filter(Boolean).length}{' '}
                          {tx(lang, 'Add-Ons', 'اضافی فیچرز')}
                        </span>
                      )}
                      <span
                        className={`rounded border px-2 py-0.5 text-[10px] font-bold ${statusBadgeClasses(
                          org.licenseStatus
                        )}`}
                      >
                        {translateStatus(org.licenseStatus, lang)}
                      </span>
                    </div>
                    <div className="mt-1 space-y-0.5 text-[11px] font-mono">
                      <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
                        <span className="font-semibold text-[#2e9e6b]">
                          {tx(lang, 'Central (Active):', 'مرکزی لنک (فعال):')}
                        </span>
                        <span>https://payroll.technoevident.tech/user</span>
                        <span>·</span>
                        <span>/login</span>
                      </div>
                      {cleanSub.toLowerCase() !== 'payroll.technoevident.tech' && (
                        <div className="flex flex-wrap items-center gap-1.5 text-slate-500">
                          <span className="font-semibold text-[#0077d9]">
                            {tx(lang, 'Custom (DNS Optional):', 'کسٹم ڈومین (اختیاری):')}
                          </span>
                          <span>https://{cleanSub}/user</span>
                          <span>·</span>
                          <span>/login</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-end text-[11px] font-mono text-slate-500 shrink-0">
                    <div>
                      {tx(lang, 'Expiry:', 'میعاد:')} <strong>{org.licenseExpiry}</strong>
                    </div>
                    <div>
                      {tx(lang, 'Staff:', 'عملہ:')} <strong>{org.employeeCount ?? 0}</strong> ·{' '}
                      {tx(lang, 'Machines:', 'مشینیں:')} <strong>{org.deviceCount ?? 0}</strong>
                    </div>
                  </div>
                </div>

                {/* Nazim ID & Password Box */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <div>
                      <span className="text-slate-500">{tx(lang, 'Nazim ID:', 'ناظم آئی ڈی:')} </span>
                      <span className="font-mono font-bold text-[#072f5e]">
                        {org.nazimUsername || '—'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500">{tx(lang, 'Password:', 'پاس ورڈ:')} </span>
                      {org.nazimIssuedPassword ? (
                        <>
                          <span className="font-mono font-bold text-[#072f5e]">
                            {isRevealed ? org.nazimIssuedPassword : '••••••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleRevealPassword(org.id)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 cursor-pointer"
                            title={tx(lang, 'Show/Hide Password', 'پاس ورڈ دیکھیں / چھپائیں')}
                          >
                            {isRevealed ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] text-amber-700 font-medium">
                          {tx(lang, 'Not stored yet — set via Edit', 'محفوظ نہیں — ایڈٹ سے نیا سیٹ کریں')}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => copyClientHandover(org)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer"
                  >
                    {copiedId === org.id ? (
                      <Check className="h-3 w-3 text-[#2e9e6b]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>
                      {copiedId === org.id
                        ? tx(lang, 'Copied!', 'کاپی ہو گیا!')
                        : tx(lang, 'Copy Handover', 'تفصیلات کاپی کریں')}
                    </span>
                  </button>
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isOnHoldOrSuspended ? (
                      <button
                        type="button"
                        disabled={actionBusyId === org.id}
                        onClick={() => handleQuickStatusChange(org, 'Active')}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#2e9e6b] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#248257] cursor-pointer"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        <span>{tx(lang, 'Reactivate', 'دوبارہ فعال کریں')}</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={actionBusyId === org.id || org.id === 'tenant-1'}
                          onClick={() => handleQuickStatusChange(org, 'On Hold')}
                          className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-40 cursor-pointer"
                          title={tx(lang, 'Pause logins until payment clears', 'فیس ادائیگی تک لاگ ان ہولڈ کریں')}
                        >
                          <PauseCircle className="h-3.5 w-3.5" />
                          <span>{tx(lang, 'Hold', 'ہولڈ کریں')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === org.id || org.id === 'tenant-1'}
                          onClick={() => handleQuickStatusChange(org, 'Suspended')}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40 cursor-pointer"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          <span>{tx(lang, 'Suspend', 'معطل کریں')}</span>
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditOrgModal(org)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#072f5e] hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{tx(lang, 'Edit & Credentials', 'ترمیم / آئی ڈی پاس ورڈ')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onInspectOrganization
                          ? onInspectOrganization(org.id)
                          : onSwitchOrganization(org.id)
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0077d9] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{tx(lang, 'Inspect Workspace', 'ورک اسپیس کھولیں')}</span>
                    </button>

                    {org.id !== 'tenant-1' && (
                      <button
                        type="button"
                        disabled={actionBusyId === org.id}
                        onClick={() => handleDeleteOrg(org)}
                        className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                        title={tx(lang, 'Delete Client', 'ادارہ حذف کریں')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {filteredOrgs.length === 0 && (
            <div className="xl:col-span-2 rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-500">
              {tx(lang, 'No client organizations match the current filter.', 'موجودہ فلٹر کے مطابق کوئی کلائنٹ ادارہ نہیں ملا۔')}
            </div>
          )}
        </div>
      </div>

      {/* Selected Organization Detailed White-Label & SaaS Tier Configuration */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#0077d9]" />
            <h3 className="text-base font-bold text-[#072f5e]">
              {tx(
                lang,
                `Selected Organization Settings: ${tenant.institutionName}`,
                `منتخب ادارے کی تفصیلی ترتیب: ${tenant.institutionName}`
              )}
            </h3>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2e9e6b]">
            <CheckCircle2 className="h-4 w-4" />
            <span>{translateStatus(tenant.licenseStatus, lang)}</span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'White-Label Brand', 'وائٹ لیبل برانڈ')}
            </label>
            <select
              value={brand}
              onChange={(e) => setBrand(e.target.value as BrandKey)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
            >
              {BRANDS.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'Active SaaS Tier', 'موجودہ SaaS پلان')}
            </label>
            <select
              value={saasPlan}
              onChange={(e) => setSaasPlan(e.target.value as SaaSPlan)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
            >
              {PLANS.map((p) => (
                <option key={p} value={p}>{translatePlan(p, lang)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'License Status', 'لائسنس کیفیت')}
            </label>
            <select
              value={licenseStatus}
              onChange={(e) => setLicenseStatus(e.target.value as LicenseStatus)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>{translateStatus(s, lang)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'License Expiry Date', 'لائسنس میعاد تاریخ')}
            </label>
            <input
              type="date"
              value={licenseExpiry}
              onChange={(e) => setLicenseExpiry(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'Institution Name', 'ادارے کا نام')}
            </label>
            <input
              value={institutionName}
              onChange={(e) => setInstitutionName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'Assigned Subdomain', 'مختص سب ڈومین')}
            </label>
            <input
              value={subdomain}
              onChange={(e) => setSubdomain(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'Phone', 'فون')}
            </label>
            <input
              value={institutionPhone}
              onChange={(e) => setInstitutionPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'Official Email', 'ای میل')}
            </label>
            <input
              value={institutionEmail}
              onChange={(e) => setInstitutionEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'Campuses / Branches', 'کیمپس / برانچز')}
            </label>
            <input
              value={branchesText}
              onChange={(e) => setBranchesText(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block font-semibold text-[#072f5e] mb-1">
              {tx(lang, 'Address', 'مکمل پتہ')}
            </label>
            <input
              value={institutionAddress}
              onChange={(e) => setInstitutionAddress(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
            />
          </div>
        </div>

        {/* Nazim Credentials sub-section */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#072f5e]">
            <KeyRound className="h-4 w-4 text-[#0077d9]" />
            <span>{tx(lang, 'Client Super Admin (Nazim) Login Credentials', 'کلائنٹ سپر ایڈمن (ناظم) لاگ ان تفصیلات')}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">{tx(lang, 'Nazim Username', 'ناظم یوزر نیم')}</label>
              <input
                value={nazimUsername}
                onChange={(e) => setNazimUsername(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{tx(lang, 'Nazim Display Name', 'ناظم کا پورا نام')}</label>
              <input
                value={nazimDisplayName}
                onChange={(e) => setNazimDisplayName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{tx(lang, 'Set / Reset Nazim Password (optional)', 'نیا پاس ورڈ سیٹ کریں (اختیاری)')}</label>
              <input
                type="password"
                value={nazimNewPassword}
                onChange={(e) => setNazimNewPassword(e.target.value)}
                placeholder={tx(lang, '8+ chars (A-Z, a-z, 0-9, symbol)', '8+ حروف (بڑا/چھوٹا حرف، نمبر، علامت)')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        {renderFeatureOverrideGrid(saasPlan, featureOverrides, setFeatureOverrides)}

        {/* Plan preview cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 text-xs">
          {PLANS.map((p) => {
            const planInfo = getPlanDescription(p, lang);
            return (
              <div
                key={p}
                className={`rounded-lg border p-3 ${
                  saasPlan === p ? 'border-[#0077d9] bg-[#eef4fc]' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#072f5e]">{translatePlan(p, lang)}</span>
                  <span className="text-[11px] font-semibold text-[#0077d9]">{planInfo.priceLabel}</span>
                </div>
                <div className="mt-1 text-slate-600 leading-relaxed">{planInfo.audience}</div>
                <ul className="mt-2 space-y-1 text-[11px] text-slate-500 list-disc ps-4">
                  {planInfo.features.slice(0, 3).map((feat) => (
                    <li key={feat}>{feat}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0077d9] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
          >
            <Save className="h-4 w-4" />
            <span>
              {saving
                ? tx(lang, 'Saving...', 'محفوظ ہو رہا ہے...')
                : tx(lang, 'Save Licensing & Plan Tier', 'لائسنس اور پلان محفوظ کریں')}
            </span>
          </button>
        </div>
      </form>

      {/* Create New Client Organization Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateOrg}
            className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, 'Onboard New Client School / Madrasa / Organization', 'نیا کلائنٹ اسکول / مدرسہ / ادارہ شامل کریں')}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Institution Name *', 'ادارے کا نام *')}</label>
                <input
                  required
                  value={createForm.institutionName}
                  onChange={(e) => setCreateForm({ ...createForm, institutionName: e.target.value })}
                  placeholder={tx(lang, 'Darul Uloom Suffah Academy', 'دارالعلوم صفہ اکیڈمی')}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Assigned Subdomain *', 'سب ڈومین *')}</label>
                <input
                  required
                  value={createForm.subdomain}
                  onChange={(e) => setCreateForm({ ...createForm, subdomain: e.target.value })}
                  placeholder="suffah.technoevident.tech"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
                {normalizeSubPreview(createForm.subdomain) && (
                  <div className="mt-1 text-[11px] font-mono text-[#0077d9]">
                    https://{normalizeSubPreview(createForm.subdomain)}/user{' '}
                    <span className="font-sans text-slate-400">
                      {tx(lang, '(or instant login via payroll.technoevident.tech)', '(یا فوری لاگ ان payroll.technoevident.tech سے)')}
                    </span>
                  </div>
                )}
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Brand', 'برانڈ')}</label>
                <select
                  value={createForm.brand}
                  onChange={(e) => setCreateForm({ ...createForm, brand: e.target.value as BrandKey })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {BRANDS.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'SaaS Plan Tier', 'سافٹ ویئر پلان')}</label>
                <select
                  value={createForm.saasPlan}
                  onChange={(e) => setCreateForm({ ...createForm, saasPlan: e.target.value as SaaSPlan })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {PLANS.map((p) => <option key={p} value={p}>{translatePlan(p, lang)}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'License Valid Until', 'لائسنس میعاد تاریخ')}</label>
                <input
                  type="date"
                  value={createForm.licenseExpiry}
                  onChange={(e) => setCreateForm({ ...createForm, licenseExpiry: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Phone', 'فون نمبر')}</label>
                <input
                  value={createForm.institutionPhone}
                  onChange={(e) => setCreateForm({ ...createForm, institutionPhone: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Official Email', 'ای میل')}</label>
                <input
                  type="email"
                  value={createForm.institutionEmail}
                  onChange={(e) => setCreateForm({ ...createForm, institutionEmail: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Branches (comma-separated)', 'برانچز (کوما سے جدا)')}</label>
                <input
                  value={createForm.branchesText}
                  onChange={(e) => setCreateForm({ ...createForm, branchesText: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Address', 'پتہ')}</label>
                <input
                  value={createForm.institutionAddress}
                  onChange={(e) => setCreateForm({ ...createForm, institutionAddress: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Nazim Login Username *', 'ناظم یوزر نیم *')}</label>
                <input
                  required
                  value={createForm.nazimUsername}
                  onChange={(e) => setCreateForm({ ...createForm, nazimUsername: e.target.value })}
                  placeholder="suffah_nazim"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Nazim Initial Password *', 'ناظم پاس ورڈ *')}</label>
                <input
                  required
                  minLength={8}
                  value={createForm.nazimPassword}
                  onChange={(e) => setCreateForm({ ...createForm, nazimPassword: e.target.value })}
                  placeholder="Suffah@2026"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Nazim Display Name', 'ناظم کا مکمل نام')}</label>
                <input
                  value={createForm.nazimDisplayName}
                  onChange={(e) => setCreateForm({ ...createForm, nazimDisplayName: e.target.value })}
                  placeholder={tx(lang, 'Maulana Zubair Ahmed (Nazim)', 'مولانا زبیر احمد (ناظم)')}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
            </div>
            {renderFeatureOverrideGrid(createForm.saasPlan, createForm.featureOverrides, (next) =>
              setCreateForm({ ...createForm, featureOverrides: next })
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tx(lang, 'Cancel', 'منسوخ کریں')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#0077d9] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {tx(lang, 'Create Client & Nazim ID', 'کلائنٹ اور ناظم آئی ڈی بنائیں')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Existing Organization Modal */}
      {editingOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <form
            onSubmit={handleUpdateOrg}
            className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, `Edit Organization & Credentials: ${editingOrg.institutionName}`, `ادارے اور آئی ڈی میں ترمیم: ${editingOrg.institutionName}`)}
              </h3>
              <button
                type="button"
                onClick={() => setEditingOrg(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Institution Name', 'ادارے کا نام')}</label>
                <input
                  required
                  value={editForm.institutionName}
                  onChange={(e) => setEditForm({ ...editForm, institutionName: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Subdomain', 'سب ڈومین')}</label>
                <input
                  required
                  value={editForm.subdomain}
                  onChange={(e) => setEditForm({ ...editForm, subdomain: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Brand', 'برانڈ')}</label>
                <select
                  value={editForm.brand}
                  onChange={(e) => setEditForm({ ...editForm, brand: e.target.value as BrandKey })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {BRANDS.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'SaaS Plan', 'پلان')}</label>
                <select
                  value={editForm.saasPlan}
                  onChange={(e) => setEditForm({ ...editForm, saasPlan: e.target.value as SaaSPlan })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {PLANS.map((p) => <option key={p} value={p}>{translatePlan(p, lang)}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'License Status', 'لائسنس کیفیت')}</label>
                <select
                  value={editForm.licenseStatus}
                  onChange={(e) => setEditForm({ ...editForm, licenseStatus: e.target.value as LicenseStatus })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>{translateStatus(s, lang)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'License Expiry', 'لائسنس میعاد')}</label>
                <input
                  type="date"
                  value={editForm.licenseExpiry}
                  onChange={(e) => setEditForm({ ...editForm, licenseExpiry: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Phone', 'فون')}</label>
                <input
                  value={editForm.institutionPhone}
                  onChange={(e) => setEditForm({ ...editForm, institutionPhone: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Branches (comma-separated)', 'برانچز (کوما سے جدا)')}</label>
                <input
                  value={editForm.branchesText}
                  onChange={(e) => setEditForm({ ...editForm, branchesText: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Nazim Username', 'ناظم یوزر نیم')}</label>
                <input
                  value={editForm.nazimUsername}
                  onChange={(e) => setEditForm({ ...editForm, nazimUsername: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Nazim Display Name', 'ناظم کا نام')}</label>
                <input
                  value={editForm.nazimDisplayName}
                  onChange={(e) => setEditForm({ ...editForm, nazimDisplayName: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">
                  {tx(lang, 'Set / Reset Nazim Password (leave blank to keep existing)', 'نیا پاس ورڈ (تبدیل نہ کرنا ہو تو خالی چھوڑ دیں)')}
                </label>
                <input
                  value={editForm.nazimPassword}
                  onChange={(e) => setEditForm({ ...editForm, nazimPassword: e.target.value })}
                  placeholder={editingOrg.nazimIssuedPassword ? `${tx(lang, 'Current:', 'موجودہ:')} ${editingOrg.nazimIssuedPassword}` : tx(lang, '8+ chars with uppercase, digit & symbol', '8+ حروف، بڑا حرف، ہندسہ و علامت')}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
            </div>
            {renderFeatureOverrideGrid(editForm.saasPlan, editForm.featureOverrides, (next) =>
              setEditForm({ ...editForm, featureOverrides: next })
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingOrg(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tx(lang, 'Cancel', 'منسوخ کریں')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#0077d9] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {tx(lang, 'Save Organization', 'تبدیلیاں محفوظ کریں')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
