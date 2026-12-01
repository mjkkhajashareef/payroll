import React, { useState } from 'react';
import { Check, Crown, KeyRound, Save } from 'lucide-react';
import type { BrandKey, SaaSPlan, StaffAccountInfo, TenantConfig } from '../../types/erp';
import { PLAN_DESCRIPTIONS } from '../../utils/planMatrix';
import { apiRequest } from '../../utils/api';

interface SupremeVendorModuleProps {
  tenant: TenantConfig;
  staffAccounts: StaffAccountInfo[];
  onRefresh: () => Promise<void>;
}

const PLANS: SaaSPlan[] = ['Basic', 'Standard', 'Advance', 'Premium'];
const BRANDS: BrandKey[] = ['TaleemPro', 'EdSof', 'PhilSof'];

export const SupremeVendorModule: React.FC<SupremeVendorModuleProps> = ({
  tenant,
  staffAccounts,
  onRefresh,
}) => {
  const nazimAccount = staffAccounts.find((s) => s.role === 'super_admin');

  const [brand, setBrand] = useState<BrandKey>(tenant.brand);
  const [saasPlan, setSaasPlan] = useState<SaaSPlan>(tenant.saasPlan);
  const [subdomain, setSubdomain] = useState(tenant.subdomain);
  const [licenseExpiry, setLicenseExpiry] = useState(tenant.licenseExpiry);
  const [licenseStatus, setLicenseStatus] = useState(tenant.licenseStatus);
  const [nazimUsername, setNazimUsername] = useState(nazimAccount?.username || 'nazim');
  const [nazimDisplayName, setNazimDisplayName] = useState(
    nazimAccount?.displayName || 'Client Super Admin (Nazim)'
  );
  const [nazimNewPassword, setNazimNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      await apiRequest('/api/tenant', {
        method: 'PUT',
        body: JSON.stringify({
          brand,
          saasPlan,
          subdomain,
          licenseExpiry,
          licenseStatus,
          nazimUsername,
          nazimDisplayName,
          nazimNewPassword: nazimNewPassword || undefined,
        }),
      });
      setNazimNewPassword('');
      setNotice(
        `License updated: ${brand} (${saasPlan} Plan) for ${subdomain}. Modules dynamically refreshed.`
      );
      await onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to update tenant.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">
            Supreme Vendor Control Panel (Techno Evident)
          </h2>
          <p className="text-sm text-slate-500">
            Configure white-label suite, SaaS subscription tier, subdomain license expiry, and Client Super Admin (Nazim) credentials.
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {notice}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Top Split: Brand Showcase + Licensing Form */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="text-sm font-bold text-[#072f5e]">
                Techno Evident Product Family
              </div>
              {!imgFailed ? (
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-09-26_at_8.58.43_AM_76e360b5.jpeg"
                  alt="Techno Evident — TaleemPro, EdSof & PhilSof Brand Suite"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full rounded-lg border border-slate-100 object-contain max-h-72 bg-white"
                />
              ) : (
                <div className="rounded-lg border border-slate-200 bg-[#f4f7fb] p-6 text-center text-xs text-slate-600">
                  Techno Evident Brand Suite: TaleemPro · EdSof · PhilSof
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2">
              <label className="block text-xs font-semibold text-[#072f5e]">
                Active White-Label Suite
              </label>
              <div className="grid grid-cols-3 gap-2">
                {BRANDS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBrand(b)}
                    className={`rounded-lg border px-3 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                      brand === b
                        ? 'border-[#0077d9] bg-[#0077d9] text-white'
                        : 'border-slate-200 bg-[#eef4fc] text-[#072f5e] hover:bg-slate-100'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 lg:col-span-7">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Crown className="h-5 w-5 text-[#0077d9]" />
              <h3 className="text-base font-bold text-[#072f5e]">
                Subdomain License & Nazim Credentials
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  Client Subdomain
                </label>
                <input
                  required
                  value={subdomain}
                  onChange={(e) => setSubdomain(e.target.value)}
                  placeholder="payroll.taleempro.com"
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  License Expiry Date
                </label>
                <input
                  type="date"
                  required
                  value={licenseExpiry}
                  onChange={(e) => setLicenseExpiry(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  License Status
                </label>
                <select
                  value={licenseStatus}
                  onChange={(e) =>
                    setLicenseStatus(e.target.value as TenantConfig['licenseStatus'])
                  }
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                >
                  <option value="Active">Active</option>
                  <option value="Expiring Soon">Expiring Soon</option>
                  <option value="Suspended">Suspended</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  Client Super Admin (Nazim) Username
                </label>
                <input
                  required
                  value={nazimUsername}
                  onChange={(e) => setNazimUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm text-[#072f5e]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  Nazim Display Name
                </label>
                <input
                  required
                  value={nazimDisplayName}
                  onChange={(e) => setNazimDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm text-[#072f5e]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#072f5e] mb-1">
                  Reset Nazim Password (optional)
                </label>
                <div className="relative">
                  <input
                    type="password"
                    value={nazimNewPassword}
                    onChange={(e) => setNazimNewPassword(e.target.value)}
                    placeholder="Leave blank to keep current"
                    className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 pe-9 text-sm text-[#072f5e]"
                  />
                  <KeyRound className="absolute end-3 top-2.5 h-4 w-4 text-slate-400" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 4 Commercial SaaS Tier Cards */}
        <div className="space-y-3">
          <h3 className="text-base font-bold text-[#072f5e]">
            Assign Commercial SaaS Plan Tier (Dynamically Enables / Locks Modules)
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((plan) => {
              const info = PLAN_DESCRIPTIONS[plan];
              const isSelected = saasPlan === plan;
              return (
                <button
                  key={plan}
                  type="button"
                  onClick={() => setSaasPlan(plan)}
                  className={`flex flex-col justify-between rounded-xl border p-5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#0077d9] bg-[#eef4fc]/70 ring-2 ring-[#0077d9]/25'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-base font-bold text-[#072f5e]">{plan} Plan</span>
                      {isSelected && (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0077d9] text-white">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">{info.audience}</div>
                    <div className="font-mono text-lg font-bold text-[#0077d9] tabular-nums">
                      {info.priceLabel}
                    </div>
                    <ul className="space-y-1.5 border-t border-slate-200/80 pt-3 text-xs text-slate-600">
                      {info.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-1.5">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2e9e6b]" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0077d9] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#0062b5] disabled:opacity-60 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Applying License...' : 'Save License & SaaS Plan'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
