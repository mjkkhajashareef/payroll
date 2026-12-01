import React, { useState } from 'react';
import { Building2, MapPin, Save, Shield, UserPlus } from 'lucide-react';
import type { StaffAccountInfo, TenantConfig } from '../../types/erp';
import { apiRequest } from '../../utils/api';

interface InstitutionSettingsModuleProps {
  tenant: TenantConfig;
  staffAccounts: StaffAccountInfo[];
  onRefresh: () => Promise<void>;
}

export const InstitutionSettingsModule: React.FC<InstitutionSettingsModuleProps> = ({
  tenant,
  staffAccounts,
  onRefresh,
}) => {
  const [institutionName, setInstitutionName] = useState(tenant.institutionName);
  const [institutionAddress, setInstitutionAddress] = useState(tenant.institutionAddress);
  const [institutionPhone, setInstitutionPhone] = useState(tenant.institutionPhone);
  const [institutionEmail, setInstitutionEmail] = useState(tenant.institutionEmail);
  const [branchesText, setBranchesText] = useState(tenant.branches.join(', '));
  const [geofence, setGeofence] = useState(tenant.geofence);
  const [rules, setRules] = useState(tenant.payrollRules);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Create staff portal ID form
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'manager'>('admin');
  const [newBranch, setNewBranch] = useState(tenant.branches[0] || 'Main Campus');
  const [newPassword, setNewPassword] = useState('');

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      await apiRequest('/api/settings', {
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
          geofence,
          payrollRules: rules,
        }),
      });
      setNotice('Institution setup, statutory payroll rules, and campus GPS geofence updated.');
      await onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Save failed.');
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
      setNotice('Role-based administrative staff ID created.');
      await onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not create account.');
    }
  };

  const handleToggleAccount = async (acc: StaffAccountInfo) => {
    await apiRequest(`/api/staff-accounts/${acc.id}`, {
      method: 'PUT',
      body: JSON.stringify({ active: !acc.active }),
    });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#072f5e]">
          Institution Setup, Statutory Payroll & GPS Geofence
        </h2>
        <p className="text-sm text-slate-500">
          Configure institution identity, Indian PF/ESIC/PT/TDS parameters, late fine & overtime multipliers, and role-based management IDs.
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {notice}
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Institution Identity & Branches */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Building2 className="h-5 w-5 text-[#0077d9]" />
              <h3 className="text-base font-bold text-[#072f5e]">Institution & Multi-Branch Setup</h3>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Institution / Organization Name</label>
                <input
                  value={institutionName}
                  onChange={(e) => setInstitutionName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Address</label>
                <input
                  value={institutionAddress}
                  onChange={(e) => setInstitutionAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">Phone</label>
                  <input
                    value={institutionPhone}
                    onChange={(e) => setInstitutionPhone(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">Payroll Email</label>
                  <input
                    value={institutionEmail}
                    onChange={(e) => setInstitutionEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  Campuses / Branches (comma-separated)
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
                <h3 className="text-base font-bold text-[#072f5e]">Office GPS Geofence</h3>
              </div>
              <button
                type="button"
                onClick={handleUseCurrentGps}
                className="text-xs font-semibold text-[#0077d9] hover:underline cursor-pointer"
              >
                Use Current Browser GPS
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
                <span>Enforce GPS Campus Boundary on Mobile Self Check-In</span>
              </label>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Geofence Label</label>
                <input
                  value={geofence.label}
                  onChange={(e) => setGeofence({ ...geofence, label: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">Latitude</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={geofence.latitude}
                    onChange={(e) => setGeofence({ ...geofence, latitude: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">Longitude</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={geofence.longitude}
                    onChange={(e) => setGeofence({ ...geofence, longitude: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#072f5e] mb-1">Radius (meters)</label>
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
            Indian Statutory Payroll, Late Fine & Overtime Rules
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="space-y-2 rounded-lg border border-slate-100 p-3">
              <label className="flex items-center gap-2 font-semibold text-[#072f5e]">
                <input
                  type="checkbox"
                  checked={rules.pfEnabled}
                  onChange={(e) => setRules({ ...rules, pfEnabled: e.target.checked })}
                />
                <span>Provident Fund (PF)</span>
              </label>
              <div>
                <span className="text-slate-500">Employee PF %</span>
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
                <span>ESIC Contribution</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500">ESIC %</span>
                  <input
                    type="number"
                    step="0.05"
                    value={rules.esicPercent}
                    onChange={(e) => setRules({ ...rules, esicPercent: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500">Ceiling ₹</span>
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
              <label className="flex items-center gap-2 font-semibold text-[#072f5e]">
                <input
                  type="checkbox"
                  checked={rules.professionalTaxEnabled}
                  onChange={(e) => setRules({ ...rules, professionalTaxEnabled: e.target.checked })}
                />
                <span>Professional Tax & TDS</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500">PT ₹/mo</span>
                  <input
                    type="number"
                    value={rules.professionalTaxAmount}
                    onChange={(e) => setRules({ ...rules, professionalTaxAmount: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500">TDS %</span>
                  <input
                    type="number"
                    step="0.5"
                    value={rules.tdsPercent}
                    onChange={(e) => setRules({ ...rules, tdsPercent: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-100 p-3">
              <div className="font-semibold text-[#072f5e]">Late Fine & Overtime</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500">Fine ₹/min</span>
                  <input
                    type="number"
                    value={rules.lateFinePerMinute}
                    onChange={(e) => setRules({ ...rules, lateFinePerMinute: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500">OT Mult (x)</span>
                  <input
                    type="number"
                    step="0.25"
                    value={rules.overtimeRateMultiplier}
                    onChange={(e) => setRules({ ...rules, overtimeRateMultiplier: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-200 bg-[#eef4fc] px-2 py-1.5 font-mono"
                  />
                </div>
              </div>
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
            <span>{saving ? 'Saving...' : 'Save Institution & Rules'}</span>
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
            <h3 className="text-base font-bold text-[#072f5e]">Create Role-Based Staff ID</h3>
          </div>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">Username</label>
              <input
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="accounts_lead"
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">Display Name</label>
              <input
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Zainab Khatoon (Payroll)"
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'admin' | 'manager')}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
                >
                  <option value="admin">Payroll Admin</option>
                  <option value="manager">HR Manager</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">Branch</label>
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
              <label className="block text-xs font-semibold text-[#072f5e] mb-1">Initial Password (min 6 chars)</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
            >
              Create Staff ID
            </button>
          </div>
        </form>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
            <Shield className="h-5 w-5 text-[#072f5e]" />
            <h3 className="text-base font-bold text-[#072f5e]">Active Authorities Portal IDs</h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
              <tr>
                <th className="px-4 py-3 font-semibold">Username</th>
                <th className="px-4 py-3 font-semibold">Name & Role</th>
                <th className="px-4 py-3 font-semibold">Branch</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staffAccounts.map((acc) => (
                <tr key={acc.id}>
                  <td className="px-4 py-3 font-mono font-semibold text-[#072f5e]">{acc.username}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{acc.displayName}</div>
                    <div className="text-slate-500">{acc.role}</div>
                  </td>
                  <td className="px-4 py-3">{acc.branch}</td>
                  <td className="px-4 py-3 font-semibold">
                    <span className={acc.active ? 'text-[#2e9e6b]' : 'text-red-600'}>
                      {acc.active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {acc.role !== 'vendor' && (
                      <button
                        type="button"
                        onClick={() => handleToggleAccount(acc)}
                        className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        {acc.active ? 'Disable' : 'Enable'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
