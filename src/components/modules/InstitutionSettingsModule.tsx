import React, { useEffect, useState } from 'react';
import { Building2, CalendarCheck, Edit3, MapPin, Save, Shield, Trash2, UserPlus, X } from 'lucide-react';
import { translateRole, translateStatus, tx, type Language } from '../../i18n/translations';
import type { StaffAccountInfo, TenantConfig } from '../../types/erp';
import { apiRequest } from '../../utils/api';
import { validateStrongPassword } from '../../utils/security';

interface InstitutionSettingsModuleProps {
  tenant: TenantConfig;
  staffAccounts: StaffAccountInfo[];
  currentUserId?: string;
  lang: Language;
  onRefresh: () => Promise<void>;
}

export const InstitutionSettingsModule: React.FC<InstitutionSettingsModuleProps> = ({
  tenant,
  staffAccounts,
  currentUserId,
  lang,
  onRefresh,
}) => {
  const [institutionName, setInstitutionName] = useState(tenant.institutionName);
  const [institutionAddress, setInstitutionAddress] = useState(tenant.institutionAddress);
  const [institutionPhone, setInstitutionPhone] = useState(tenant.institutionPhone);
  const [institutionEmail, setInstitutionEmail] = useState(tenant.institutionEmail);
  const [branchesText, setBranchesText] = useState(tenant.branches.join(', '));
  const defaultPolicy = tenant.leavePolicy || {
    casualLeavesPerYear: 12,
    sickLeavesPerYear: 10,
    earnedLeavesPerYear: 15,
    carryForwardAllowed: true,
    maxConsecutiveDays: 5,
    noticeDaysRequired: 2,
    policyNotes: 'Apply at least 2 days in advance for planned Casual/Earned leave. Medical proof is required for Sick leave exceeding 2 consecutive days.',
  };

  const [geofence, setGeofence] = useState(tenant.geofence);
  const [rules, setRules] = useState(tenant.payrollRules);
  const [leavePolicy, setLeavePolicy] = useState(defaultPolicy);
  const [whatsappEnabled, setWhatsappEnabled] = useState(Boolean(tenant.whatsappEnabled));
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Sync when tenant switches
  useEffect(() => {
    setInstitutionName(tenant.institutionName);
    setInstitutionAddress(tenant.institutionAddress);
    setInstitutionPhone(tenant.institutionPhone);
    setInstitutionEmail(tenant.institutionEmail);
    setBranchesText(tenant.branches.join(', '));
    setGeofence(tenant.geofence);
    setRules(tenant.payrollRules);
    setWhatsappEnabled(Boolean(tenant.whatsappEnabled));
    setLeavePolicy(
      tenant.leavePolicy || {
        casualLeavesPerYear: 12,
        sickLeavesPerYear: 10,
        earnedLeavesPerYear: 15,
        carryForwardAllowed: true,
        maxConsecutiveDays: 5,
        noticeDaysRequired: 2,
        policyNotes:
          'Apply at least 2 days in advance for planned Casual/Earned leave. Medical proof is required for Sick leave exceeding 2 consecutive days.',
      }
    );
    setNewBranch(tenant.branches[0] || 'Main Campus');
  }, [tenant]);

  // Create staff portal ID form
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'manager'>('admin');
  const [newBranch, setNewBranch] = useState(tenant.branches[0] || 'Main Campus');
  const [newPassword, setNewPassword] = useState('');

  // Edit authority account modal
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingAccount, setEditingAccount] = useState<StaffAccountInfo | null>(null);
  const [editAccForm, setEditAccForm] = useState({
    displayName: '',
    role: 'admin' as StaffAccountInfo['role'],
    branch: '',
    active: true,
    newPassword: '',
  });

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    const parsedBranches = branchesText
      .split(',')
      .map((b) => b.trim())
      .filter(Boolean);
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          institutionName: institutionName.trim(),
          institutionAddress,
          institutionPhone,
          institutionEmail,
          branches: parsedBranches.length > 0 ? parsedBranches : ['Main Campus'],
          geofence,
          payrollRules: rules,
          leavePolicy,
          whatsappEnabled,
        }),
      });
      setNotice({
        type: 'success',
        text: tx(
          lang,
          'Institution setup, statutory payroll rules, and campus GPS geofence updated.',
          'ادارے کی تفصیلات، تنخواہ کے قواعد اور کیمپس جی پی ایس جیو فینس محفوظ ہو گئے۔'
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Save failed.', 'محفوظ نہیں ہو سکا۔'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      setGeofence((prev) => ({
        ...prev,
        latitude: Number(pos.coords.latitude.toFixed(6)),
        longitude: Number(pos.coords.longitude.toFixed(6)),
      }));
    });
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const pwCheck = validateStrongPassword(newPassword);
    if (!pwCheck.valid) {
      setNotice({
        type: 'error',
        text: pwCheck.error || tx(lang, 'Weak password.', 'پاس ورڈ مضبوط نہیں ہے۔'),
      });
      return;
    }
    try {
      await apiRequest('/api/staff-accounts', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername,
          displayName: newDisplayName,
          role: newRole,
          branch: newBranch,
          password: newPassword,
        }),
      });
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNotice({
        type: 'success',
        text: tx(
          lang,
          'Role-based administrative staff ID created.',
          'نیا انتظامی صارف اکاؤنٹ تیار کر دیا گیا ہے۔'
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not create account.', 'اکاؤنٹ نہیں بن سکا۔'),
      });
    }
  };

  const openEditAccount = (acc: StaffAccountInfo) => {
    setModalError(null);
    setEditingAccount(acc);
    setEditAccForm({
      displayName: acc.displayName,
      role: acc.role,
      branch: acc.branch,
      active: acc.active,
      newPassword: '',
    });
  };

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setNotice(null);
    setModalError(null);
    if (editAccForm.newPassword) {
      const pwCheck = validateStrongPassword(editAccForm.newPassword);
      if (!pwCheck.valid) {
        setModalError(pwCheck.error || tx(lang, 'Weak password.', 'پاس ورڈ مضبوط نہیں ہے۔'));
        return;
      }
    }
    try {
      await apiRequest(`/api/staff-accounts/${editingAccount.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          displayName: editAccForm.displayName,
          role: editingAccount.role === 'vendor' ? undefined : editAccForm.role,
          branch: editAccForm.branch,
          active: editAccForm.active,
          newPassword: editAccForm.newPassword || undefined,
        }),
      });
      setEditingAccount(null);
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Updated authority account "${editingAccount.username}".`,
          `انتظامی اکاؤنٹ "${editingAccount.username}" اپ ڈیٹ کر دیا گیا ہے۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : tx(lang, 'Update failed.', 'اپ ڈیٹ ناکام رہا۔'));
    }
  };

  const handleToggleAccount = async (acc: StaffAccountInfo) => {
    setNotice(null);
    try {
      await apiRequest(`/api/staff-accounts/${acc.id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: !acc.active }),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Status update failed.', 'تبدیلی ناکام رہی۔'),
      });
    }
  };

  const handleDeleteAccount = async (acc: StaffAccountInfo) => {
    setNotice(null);
    try {
      await apiRequest(`/api/staff-accounts/${acc.id}`, {
        method: 'DELETE',
      });
      setConfirmDeleteId(null);
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Authority account "${acc.username}" permanently deleted.`,
          `انتظامی اکاؤنٹ "${acc.username}" مستقل طور پر حذف کر دیا گیا۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Delete failed.', 'حذف نہیں ہو سکا۔'),
      });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#072f5e]">
          {tx(
            lang,
            'Institution Setup, Statutory Payroll & GPS Geofence',
            'ادارے کا سیٹ اپ، پے رول قواعد اور جی پی ایس جیو فینس'
          )}
        </h2>
        <p className="text-sm text-slate-500">
          {tx(
            lang,
            'Configure institution identity, Indian PF/ESIC/PT/TDS parameters, late fine & overtime multipliers, and role-based management IDs.',
            'ادارے کی شناخت، قانونی PF/ESIC/PT/TDS کٹوتیاں، تاخیر جرمانہ، اوور ٹائم اور انتظامی اکاؤنٹس ترتیب دیں۔'
          )}
        </p>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm font-medium ${
            notice.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Institution Identity & Branches */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Building2 className="h-5 w-5 text-[#0077d9]" />
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, 'Institution & Multi-Branch Setup', 'ادارے اور برانچز کی تفصیلات')}
              </h3>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Institution / Organization Name', 'ادارے / تنظیم کا نام')}
                </label>
                <input
                  value={institutionName}
                  onChange={(e) => setInstitutionName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Address', 'پتہ')}
                </label>
                <input
                  value={institutionAddress}
                  onChange={(e) => setInstitutionAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                    {tx(lang, 'Phone', 'فون نمبر')}
                  </label>
                  <input
                    value={institutionPhone}
                    onChange={(e) => setInstitutionPhone(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                    {tx(lang, 'Payroll Email', 'پے رول ای میل')}
                  </label>
                  <input
                    value={institutionEmail}
                    onChange={(e) => setInstitutionEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Campuses / Branches (comma-separated)', 'کیمپس / برانچز (کوما سے جدا)')}
                </label>
                <input
                  value={branchesText}
                  onChange={(e) => setBranchesText(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
            </div>
          </div>

          {/* Office GPS Geofence */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-[#2e9e6b]" />
                <h3 className="text-base font-bold text-[#072f5e]">
                  {tx(lang, 'Office GPS Geofence', 'دفتر / کیمپس جی پی ایس حد')}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleUseCurrentGps}
                className="text-xs font-semibold text-[#0077d9] hover:underline cursor-pointer"
              >
                {tx(lang, 'Use Current Browser GPS', 'موجودہ لوکیشن حاصل کریں')}
              </button>
            </div>
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#072f5e]">
                <input
                  type="checkbox"
                  checked={geofence.enabled}
                  onChange={(e) => setGeofence({ ...geofence, enabled: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-[#0077d9]"
                />
                <span>
                  {tx(
                    lang,
                    'Enforce GPS Campus Boundary on Mobile Self Check-In',
                    'موبائل چیک ان پر کیمپس کی جی پی ایس حد لازمی کریں'
                  )}
                </span>
              </label>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Geofence Label', 'حد کا نام')}
                </label>
                <input
                  value={geofence.label}
                  onChange={(e) => setGeofence({ ...geofence, label: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                    {tx(lang, 'Latitude', 'عرض بلد')}
                  </label>
                  <input
                    type="number"
                    step="0.000001"
                    value={geofence.latitude}
                    onChange={(e) => setGeofence({ ...geofence, latitude: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                    {tx(lang, 'Longitude', 'طول بلد')}
                  </label>
                  <input
                    type="number"
                    step="0.000001"
                    value={geofence.longitude}
                    onChange={(e) => setGeofence({ ...geofence, longitude: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                    {tx(lang, 'Radius (meters)', 'دائرہ (میٹر)')}
                  </label>
                  <input
                    type="number"
                    value={geofence.radiusMeters}
                    onChange={(e) => setGeofence({ ...geofence, radiusMeters: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Statutory Payroll Rules */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h3 className="text-base font-bold text-[#072f5e] border-b border-slate-100 pb-3">
            {tx(
              lang,
              'Indian Statutory Payroll, Late Fine & Overtime Rules',
              'قانونی تنخواہ کٹوتیاں، تاخیر جرمانہ اور اوور ٹائم کے قواعد'
            )}
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="space-y-2 rounded-lg border border-slate-100 p-3">
              <label className="flex items-center gap-2 font-semibold text-[#072f5e]">
                <input
                  type="checkbox"
                  checked={rules.pfEnabled}
                  onChange={(e) => setRules({ ...rules, pfEnabled: e.target.checked })}
                />
                <span>{tx(lang, 'Provident Fund (PF)', 'پراویڈنٹ فنڈ (PF)')}</span>
              </label>
              <div>
                <span className="text-slate-500">{tx(lang, 'Employee PF %', 'ملازم PF فیصد')}</span>
                <input
                  type="number"
                  step="0.1"
                  value={rules.pfEmployeePercent}
                  onChange={(e) => setRules({ ...rules, pfEmployeePercent: Number(e.target.value) })}
                  className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2.5 py-1.5 font-mono"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-100 p-3">
              <label className="flex items-center gap-2 font-semibold text-[#072f5e]">
                <input
                  type="checkbox"
                  checked={rules.esicEnabled}
                  onChange={(e) => setRules({ ...rules, esicEnabled: e.target.checked })}
                />
                <span>{tx(lang, 'ESIC Contribution', 'ای ایس آئی سی (ESIC)')}</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500">{tx(lang, 'ESIC %', 'ESIC فیصد')}</span>
                  <input
                    type="number"
                    step="0.05"
                    value={rules.esicPercent}
                    onChange={(e) => setRules({ ...rules, esicPercent: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500">{tx(lang, 'Ceiling ₹', 'زیادہ سے زیادہ حد ₹')}</span>
                  <input
                    type="number"
                    value={rules.esicWageCeiling}
                    onChange={(e) => setRules({ ...rules, esicWageCeiling: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-100 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 font-semibold text-[#072f5e]">
                  <input
                    type="checkbox"
                    checked={rules.professionalTaxEnabled}
                    onChange={(e) => setRules({ ...rules, professionalTaxEnabled: e.target.checked })}
                  />
                  <span>{tx(lang, 'PT', 'PT')}</span>
                </label>
                <label className="flex items-center gap-2 font-semibold text-[#072f5e]">
                  <input
                    type="checkbox"
                    checked={rules.tdsEnabled}
                    onChange={(e) => setRules({ ...rules, tdsEnabled: e.target.checked })}
                  />
                  <span>{tx(lang, 'TDS', 'TDS')}</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500">{tx(lang, 'PT ₹/mo', 'ماہانہ PT ₹')}</span>
                  <input
                    type="number"
                    min={0}
                    value={rules.professionalTaxAmount}
                    onChange={(e) => setRules({ ...rules, professionalTaxAmount: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500">{tx(lang, 'TDS %', 'TDS فیصد')}</span>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={rules.tdsPercent}
                    onChange={(e) => setRules({ ...rules, tdsPercent: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-100 p-3">
              <div className="font-semibold text-[#072f5e]">
                {tx(lang, 'Late Grace, Fine & Overtime', 'رعایتی منٹ، تاخیر جرمانہ اور اوور ٹائم')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500">{tx(lang, 'Grace (min)', 'رعایت (منٹ)')}</span>
                  <input
                    type="number"
                    min={0}
                    max={180}
                    value={rules.lateGraceMinutes ?? 10}
                    onChange={(e) => setRules({ ...rules, lateGraceMinutes: Math.max(0, Number(e.target.value)) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500">{tx(lang, 'Work Days/Mo', 'ماہانہ ایام کار')}</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={rules.workingDaysPerMonth ?? 26}
                    onChange={(e) => setRules({ ...rules, workingDaysPerMonth: Math.max(1, Number(e.target.value)) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500">{tx(lang, 'Fine ₹/min', 'جرمانہ ₹/منٹ')}</span>
                  <input
                    type="number"
                    min={0}
                    value={rules.lateFinePerMinute}
                    onChange={(e) => setRules({ ...rules, lateFinePerMinute: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500">{tx(lang, 'OT Mult (x)', 'اوور ٹائم گنا (x)')}</span>
                  <input
                    type="number"
                    min={0}
                    step="0.25"
                    value={rules.overtimeRateMultiplier}
                    onChange={(e) => setRules({ ...rules, overtimeRateMultiplier: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 pt-1 font-semibold text-[#072f5e]">
                <input
                  type="checkbox"
                  checked={whatsappEnabled}
                  onChange={(e) => setWhatsappEnabled(e.target.checked)}
                />
                <span>{tx(lang, 'Enable WhatsApp Payslip & Late Alerts', 'واٹس ایپ پے سلپ اور تاخیر الرٹس فعال کریں')}</span>
              </label>
            </div>
          </div>
        </div>

        {/* Institution Leave Policy */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <CalendarCheck className="h-5 w-5 text-[#0077d9]" />
            <div>
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, 'Institution Leave Policy & Employee Quotas', 'ادارے کی رخصت پالیسی اور عملے کا سالانہ کوٹہ')}
              </h3>
              <p className="text-xs text-slate-500">
                {tx(
                  lang,
                  'Employees automatically see these quotas, remaining balances, and rules inside their Self-Service Portal.',
                  'ملازمین کو ان کے سیلف سروس پورٹل میں یہی سالانہ رخصت کا کوٹہ اور قواعد واضح نظر آئیں گے۔'
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-5 text-xs">
            <div>
              <label className="block font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Casual Leave / Year', 'سالانہ اتفاقیہ رخصت')}
              </label>
              <input
                type="number"
                min={0}
                value={leavePolicy.casualLeavesPerYear}
                onChange={(e) =>
                  setLeavePolicy({ ...leavePolicy, casualLeavesPerYear: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Sick Leave / Year', 'سالانہ بیماری رخصت')}
              </label>
              <input
                type="number"
                min={0}
                value={leavePolicy.sickLeavesPerYear}
                onChange={(e) =>
                  setLeavePolicy({ ...leavePolicy, sickLeavesPerYear: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Earned Leave / Year', 'سالانہ استحقاقی رخصت')}
              </label>
              <input
                type="number"
                min={0}
                value={leavePolicy.earnedLeavesPerYear}
                onChange={(e) =>
                  setLeavePolicy({ ...leavePolicy, earnedLeavesPerYear: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Max Consecutive Days', 'مسلسل زیادہ سے زیادہ دن')}
              </label>
              <input
                type="number"
                min={1}
                value={leavePolicy.maxConsecutiveDays}
                onChange={(e) =>
                  setLeavePolicy({ ...leavePolicy, maxConsecutiveDays: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Advance Notice Days', 'پیشگی اطلاع (دن)')}
              </label>
              <input
                type="number"
                min={0}
                value={leavePolicy.noticeDaysRequired}
                onChange={(e) =>
                  setLeavePolicy({ ...leavePolicy, noticeDaysRequired: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <label className="flex items-center gap-2 font-semibold text-[#072f5e]">
              <input
                type="checkbox"
                checked={leavePolicy.carryForwardAllowed}
                onChange={(e) =>
                  setLeavePolicy({ ...leavePolicy, carryForwardAllowed: e.target.checked })
                }
              />
              <span>
                {tx(
                  lang,
                  'Allow unused Earned Leave carry-forward to next academic year',
                  'باقی ماندہ استحقاقی رخصت آئندہ تعلیمی سال میں منتقل کرنے کی اجازت دیں'
                )}
              </span>
            </label>
            <div>
              <label className="block font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Institution Leave Rules & Policy Notes (Visible to All Employees)', 'ادارے کی رخصت کے قواعد و ضوابط (عملے کو پورٹل میں نظر آئیں گے)')}
              </label>
              <textarea
                rows={2}
                value={leavePolicy.policyNotes}
                onChange={(e) => setLeavePolicy({ ...leavePolicy, policyNotes: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] p-3 text-sm text-[#072f5e]"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0077d9] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
          >
            <Save className="h-4 w-4" />
            <span>
              {saving
                ? tx(lang, 'Saving...', 'محفوظ ہو رہا ہے...')
                : tx(lang, 'Save Institution & Rules', 'ادارے اور قواعد کی ترتیبات محفوظ کریں')}
            </span>
          </button>
        </div>
      </form>

      {/* Role-Based Management Staff IDs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleCreateAccount}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <UserPlus className="h-5 w-5 text-[#0077d9]" />
            <h3 className="text-base font-bold text-[#072f5e]">
              {tx(lang, 'Create Role-Based Staff ID', 'نیا انتظامی عملہ اکاؤنٹ بنائیں')}
            </h3>
          </div>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Username', 'یوزر نیم')}
              </label>
              <input
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="accounts_lead"
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Display Name', 'مکمل نام')}
              </label>
              <input
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder={tx(lang, 'Zainab Khatoon (Payroll)', 'زینب خاتون (پے رول)')}
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Role', 'ذمہ داری / رول')}
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'admin' | 'manager')}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
                >
                  <option value="admin">{translateRole('admin', lang)}</option>
                  <option value="manager">{translateRole('manager', lang)}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  {tx(lang, 'Branch', 'برانچ')}
                </label>
                <select
                  value={newBranch}
                  onChange={(e) => setNewBranch(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
                >
                  {tenant.branches.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                {tx(lang, 'Initial Password (8+ chars, A-Z, a-z, 0-9, symbol)', 'ابتدائی پاس ورڈ (کم از کم 8 حروف، بڑا/چھوٹا حرف، ہندسہ اور علامت)')}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Staff@2026"
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
            >
              {tx(lang, 'Create Staff ID', 'انتظامی اکاؤنٹ بنائیں')}
            </button>
          </div>
        </form>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
            <Shield className="h-5 w-5 text-[#072f5e]" />
            <h3 className="text-base font-bold text-[#072f5e]">
              {tx(lang, 'Active Authorities Portal IDs', 'فعال انتظامی پورٹل اکاؤنٹس')}
            </h3>
          </div>
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
              <tr>
                <th className="px-4 py-3 font-semibold">{tx(lang, 'Username', 'یوزر نیم')}</th>
                <th className="px-4 py-3 font-semibold">{tx(lang, 'Name & Role', 'نام اور رول')}</th>
                <th className="px-4 py-3 font-semibold">{tx(lang, 'Branch', 'برانچ')}</th>
                <th className="px-4 py-3 font-semibold">{tx(lang, 'Status', 'کیفیت')}</th>
                <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Action', 'اقدامات')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staffAccounts.map((acc) => (
                <tr key={acc.id}>
                  <td className="px-4 py-3 font-mono font-semibold text-[#072f5e]">{acc.username}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{acc.displayName}</div>
                    <div className="text-slate-500">{translateRole(acc.role, lang)}</div>
                  </td>
                  <td className="px-4 py-3">{acc.branch}</td>
                  <td className="px-4 py-3 font-semibold">
                    <span className={acc.active ? 'text-[#2e9e6b]' : 'text-red-600'}>
                      {acc.active ? translateStatus('Active', lang) : translateStatus('Inactive', lang)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-end">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditAccount(acc)}
                        className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-50 cursor-pointer"
                        title={tx(lang, 'Edit / Reset Password', 'ترمیم / پاس ورڈ تبدیل کریں')}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      {acc.role !== 'vendor' && acc.id !== currentUserId && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleAccount(acc)}
                            className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            {acc.active ? tx(lang, 'Disable', 'معطل کریں') : tx(lang, 'Enable', 'فعال کریں')}
                          </button>
                          {confirmDeleteId === acc.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteAccount(acc)}
                                className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                              >
                                {tx(lang, 'Confirm', 'پکا حذف')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-slate-200 px-1.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50 cursor-pointer"
                              >
                                {tx(lang, 'No', 'نہیں')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(acc.id)}
                              className="rounded border border-red-200 p-1 text-red-600 hover:bg-red-50 cursor-pointer"
                              title={tx(lang, 'Delete Account', 'اکاؤنٹ مستقل حذف کریں')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Authority Account Modal */}
      {editingAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleUpdateAccount}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, `Edit Authority: ${editingAccount.username}`, `انتظامی اکاؤنٹ ترمیم: ${editingAccount.username}`)}
              </h3>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {modalError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Display Name', 'مکمل نام')}</label>
                <input
                  required
                  value={editAccForm.displayName}
                  onChange={(e) => setEditAccForm({ ...editAccForm, displayName: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
                />
              </div>
              {editingAccount.role !== 'vendor' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">{tx(lang, 'Role', 'رول')}</label>
                    <select
                      value={editAccForm.role}
                      onChange={(e) => setEditAccForm({ ...editAccForm, role: e.target.value as StaffAccountInfo['role'] })}
                      className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                    >
                      <option value="super_admin">{translateRole('super_admin', lang)}</option>
                      <option value="admin">{translateRole('admin', lang)}</option>
                      <option value="manager">{translateRole('manager', lang)}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{tx(lang, 'Branch', 'برانچ')}</label>
                    <select
                      value={editAccForm.branch}
                      onChange={(e) => setEditAccForm({ ...editAccForm, branch: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                    >
                      {tenant.branches.map((b) => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </div>
                </div>
              )}
              <div>
                <label className="block font-semibold mb-1">
                  {tx(lang, 'New Password (min 8 chars + symbol, leave blank to keep)', 'نیا پاس ورڈ (کم از کم 8 حروف و علامت، یا خالی چھوڑ دیں)')}
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={editAccForm.newPassword}
                  onChange={(e) => setEditAccForm({ ...editAccForm, newPassword: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              {editingAccount.role !== 'vendor' && (
                <label className="flex items-center gap-2 font-semibold text-[#072f5e]">
                  <input
                    type="checkbox"
                    checked={editAccForm.active}
                    onChange={(e) => setEditAccForm({ ...editAccForm, active: e.target.checked })}
                  />
                  <span>{tx(lang, 'Account Active', 'اکاؤنٹ فعال ہے')}</span>
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tx(lang, 'Cancel', 'منسوخ کریں')}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0077d9] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {tx(lang, 'Save Changes', 'محفوظ کریں')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
