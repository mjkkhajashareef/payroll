import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Info, Mail, ShieldCheck, User, X } from 'lucide-react';
import { TRANSLATIONS, tx, type Language } from '../i18n/translations';
import type { AuthUser, BrandKey, TenantConfig } from '../types/erp';
import { apiRequest, setStoredToken } from '../utils/api';
import { TechnoEvidentLogo, WhiteLabelBrandLogo } from './BrandMark';
import { MandatoryFooter } from './MandatoryFooter';

interface LoginProps {
  brand: BrandKey;
  institutionName: string;
  subdomain: string;
  isCentralDomain?: boolean;
  lang: Language;
  onToggleLang: () => void;
  onLoginSuccess: (user: AuthUser, tenant: TenantConfig) => void;
}

export const AuthorityLoginScreen: React.FC<LoginProps> = ({
  brand,
  institutionName,
  subdomain,
  isCentralDomain = false,
  lang,
  onToggleLang,
  onLoginSuccess,
}) => {
  const headerSubtitle = isCentralDomain
    ? tx(lang, 'Techno Evident StaffPay', 'ٹیکنو ایویڈنٹ اسٹاف پے')
    : institutionName;
  const t = TRANSLATIONS[lang];
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotStatus, setForgotStatus] = useState<string | null>(null);
  const [showPortalInfo, setShowPortalInfo] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser; tenant: TenantConfig }>(
        '/api/auth/user-login',
        {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        }
      );
      setStoredToken(res.token);
      onLoginSuccess(res.user, res.tenant);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx(lang, 'Unable to sign in.', 'لاگ ان نہیں ہو سکا۔'));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotStatus(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ username: forgotUsername }),
      });
      setForgotStatus(res.message);
    } catch (err) {
      setForgotStatus(err instanceof Error ? err.message : tx(lang, 'Could not log request.', 'درخواست محفوظ نہیں ہو سکی۔'));
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f7fb]">
      {/* Subtle Top-Right Language Toggle */}
      <div className="flex w-full justify-end px-4 pt-4 sm:px-6">
        <button
          type="button"
          onClick={onToggleLang}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce5f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Globe className="h-3.5 w-3.5 text-[#0077d9]" />
          <span>{lang === 'en' ? t.switchToUrdu : t.switchToEnglish}</span>
        </button>
      </div>

      {/* Centered Single-Card Layout */}
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-3">
        {/* Brand Logo Above Card */}
        <div className="mb-4 flex flex-col items-center text-center">
          <TechnoEvidentLogo className="h-14 w-auto" />
        </div>

        {/* Single White Login Card (max-w 430px) */}
        <div className="w-full max-w-[430px] rounded-xl border border-[#dce5f0] bg-white p-7 shadow-sm space-y-5">
          <div className="space-y-1 text-center">
            <h1 className="text-lg font-bold text-[#072f5e]">{t.authoritiesPortalTitle}</h1>
            <p className="text-xs font-medium text-slate-500">{headerSubtitle}</p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="auth-username" className="block text-xs font-semibold text-[#072f5e]">
                {t.username}
              </label>
              <div className="relative">
                <input
                  id="auth-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t.username}
                  className="w-full rounded-md border border-[#d4e0ee] bg-[#eef4fc] px-3.5 py-2.5 pe-10 text-sm text-[#072f5e] placeholder:text-slate-400 focus:border-[#0077d9] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0077d9]/15"
                />
                <span className="pointer-events-none absolute inset-y-0 end-0 flex items-center px-3 text-slate-400">
                  <Mail className="h-4 w-4" />
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-semibold text-[#072f5e]">
                {t.password}
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-md border border-[#d4e0ee] bg-[#eef4fc] px-3.5 py-2.5 pe-10 text-sm text-[#072f5e] placeholder:text-slate-400 focus:border-[#0077d9] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0077d9]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? tx(lang, 'Hide password', 'پاس ورڈ چھپائیں') : tx(lang, 'Show password', 'پاس ورڈ دکھائیں')}
                  className="absolute inset-y-0 end-0 flex items-center px-3 text-slate-400 hover:text-[#072f5e] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-[#0077d9] py-2.5 text-sm font-bold text-white hover:bg-[#005bb5] focus:outline-none focus:ring-2 focus:ring-[#0077d9]/35 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading ? '...' : t.logIn}
            </button>
          </form>

          {/* Clean Two-Sided Link Row */}
          <div className="flex items-center justify-between border-t border-slate-100 pt-3.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setForgotUsername(username);
                setForgotStatus(null);
                setShowForgotModal(true);
              }}
              className="font-semibold text-[#0077d9] hover:text-[#005bb5] hover:underline cursor-pointer"
            >
              {t.forgotPassword}
            </button>
            <button
              type="button"
              onClick={() => setShowPortalInfo(true)}
              className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-[#072f5e] cursor-pointer"
            >
              <Info className="h-3.5 w-3.5" />
              <span>{tx(lang, 'Portal Info', 'پورٹل کی معلومات')}</span>
            </button>
          </div>
        </div>

        {/* Powered By + White-Label Logo Below Card */}
        <div className="mt-4 flex flex-col items-center gap-1 text-center">
          <span className="text-[11px] font-medium text-slate-500">{tx(lang, 'Powered By', 'پیشکش از')}</span>
          <WhiteLabelBrandLogo brand={brand} size="md" />
        </div>
      </main>

      <MandatoryFooter lang={lang} />

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#dce5f0] bg-white p-6 space-y-4 shadow-lg">
            <h3 className="text-base font-bold text-[#072f5e]">{t.resetPasswordTitle}</h3>
            <p className="text-xs text-slate-600">{t.resetPasswordHint}</p>
            {forgotStatus && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                {forgotStatus}
              </div>
            )}
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <input
                type="text"
                required
                value={forgotUsername}
                onChange={(e) => setForgotUsername(e.target.value)}
                placeholder={t.username}
                className="w-full rounded-md border border-[#d4e0ee] bg-[#eef4fc] px-3.5 py-2.5 text-sm text-[#072f5e] focus:border-[#0077d9] focus:bg-white focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className="rounded-md border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-[#0077d9] px-4 py-2 text-xs font-bold text-white hover:bg-[#005bb5] cursor-pointer"
                >
                  {t.submitReset}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Read-Only Portal Info Modal */}
      {showPortalInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#dce5f0] bg-white p-6 space-y-4 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#2e9e6b]" />
                <h3 className="text-sm font-bold text-[#072f5e]">{tx(lang, 'Portal Information', 'پورٹل کی تفصیلات')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPortalInfo(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs text-slate-600">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{tx(lang, 'Portal Scope', 'پورٹل تفصیل')}</span>
                <span className="font-semibold text-[#072f5e] text-end">{headerSubtitle}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{t.subdomain}</span>
                <span className="font-mono text-[#072f5e]">{subdomain}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{tx(lang, 'Suite', 'پروڈکٹ سوٹ')}</span>
                <span className="font-semibold text-[#0077d9]">{brand} {tx(lang, 'StaffPay ERP', 'اسٹاف پے ای آر پی')}</span>
              </div>
              <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                {tx(
                  lang,
                  'Protected by 5-attempt IP & username brute-force lockout (30 min), single-session enforcement, and 30-minute idle auto-logout.',
                  '5 غلط کوششوں پر 30 منٹ IP اور یوزر نیم لاک آؤٹ، سنگل سیشن اور 30 منٹ عدم فعالیت پر خودکار لاگ آؤٹ سیکیورٹی فعال ہے۔'
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const StaffLoginScreen: React.FC<LoginProps> = ({
  brand,
  institutionName,
  subdomain,
  isCentralDomain = false,
  lang,
  onToggleLang,
  onLoginSuccess,
}) => {
  const headerSubtitle = isCentralDomain
    ? tx(lang, 'Techno Evident StaffPay', 'ٹیکنو ایویڈنٹ اسٹاف پے')
    : institutionName;
  const t = TRANSLATIONS[lang];
  const [employeeId, setEmployeeId] = useState('');
  const [credential, setCredential] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForgotInfo, setShowForgotInfo] = useState(false);
  const [showPortalInfo, setShowPortalInfo] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser; tenant: TenantConfig }>(
        '/api/auth/staff-login',
        {
          method: 'POST',
          body: JSON.stringify({ employeeId, credential }),
        }
      );
      setStoredToken(res.token);
      onLoginSuccess(res.user, res.tenant);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx(lang, 'Unable to sign in.', 'لاگ ان نہیں ہو سکا۔'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f7fb]">
      {/* Subtle Top-Right Language Toggle */}
      <div className="flex w-full justify-end px-4 pt-4 sm:px-6">
        <button
          type="button"
          onClick={onToggleLang}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce5f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Globe className="h-3.5 w-3.5 text-[#0077d9]" />
          <span>{lang === 'en' ? t.switchToUrdu : t.switchToEnglish}</span>
        </button>
      </div>

      {/* Centered Single-Card Layout */}
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-3">
        {/* Brand Logo Above Card */}
        <div className="mb-4 flex flex-col items-center text-center">
          <TechnoEvidentLogo className="h-14 w-auto" />
        </div>

        {/* Single White Login Card (max-w 430px) */}
        <div className="w-full max-w-[430px] rounded-xl border border-[#dce5f0] bg-white p-7 shadow-sm space-y-5">
          <div className="space-y-1 text-center">
            <h1 className="text-lg font-bold text-[#072f5e]">{t.staffPortalTitle}</h1>
            <p className="text-xs font-medium text-slate-500">{headerSubtitle}</p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="staff-empid" className="block text-xs font-semibold text-[#072f5e]">
                {t.employeeId}
              </label>
              <div className="relative">
                <input
                  id="staff-empid"
                  type="text"
                  required
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  placeholder="EMP-1001"
                  className="w-full rounded-md border border-[#d4e0ee] bg-[#eef4fc] px-3.5 py-2.5 pe-10 font-mono text-sm text-[#072f5e] placeholder:text-slate-400 focus:border-[#0077d9] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0077d9]/15"
                />
                <span className="pointer-events-none absolute inset-y-0 end-0 flex items-center px-3 text-slate-400">
                  <User className="h-4 w-4" />
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="staff-cred" className="block text-xs font-semibold text-[#072f5e]">
                {t.mobileOrPin}
              </label>
              <div className="relative">
                <input
                  id="staff-cred"
                  type={showPin ? 'text' : 'password'}
                  required
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-md border border-[#d4e0ee] bg-[#eef4fc] px-3.5 py-2.5 pe-10 font-mono text-sm text-[#072f5e] placeholder:text-slate-400 focus:border-[#0077d9] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0077d9]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((p) => !p)}
                  aria-label={showPin ? tx(lang, 'Hide PIN', 'پن چھپائیں') : tx(lang, 'Show PIN', 'پن دکھائیں')}
                  className="absolute inset-y-0 end-0 flex items-center px-3 text-slate-400 hover:text-[#072f5e] cursor-pointer"
                >
                  {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-[#0077d9] py-2.5 text-sm font-bold text-white hover:bg-[#005bb5] focus:outline-none focus:ring-2 focus:ring-[#0077d9]/35 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading ? '...' : t.logIn}
            </button>
          </form>

          {/* Clean Two-Sided Link Row */}
          <div className="flex items-center justify-between border-t border-slate-100 pt-3.5 text-xs">
            <button
              type="button"
              onClick={() => setShowForgotInfo(true)}
              className="font-semibold text-[#0077d9] hover:text-[#005bb5] hover:underline cursor-pointer"
            >
              {t.forgotPassword}
            </button>
            <button
              type="button"
              onClick={() => setShowPortalInfo(true)}
              className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-[#072f5e] cursor-pointer"
            >
              <Info className="h-3.5 w-3.5" />
              <span>{tx(lang, 'Portal Info', 'پورٹل کی معلومات')}</span>
            </button>
          </div>
        </div>

        {/* Powered By + White-Label Logo Below Card */}
        <div className="mt-4 flex flex-col items-center gap-1 text-center">
          <span className="text-[11px] font-medium text-slate-500">{tx(lang, 'Powered By', 'پیشکش از')}</span>
          <WhiteLabelBrandLogo brand={brand} size="md" />
        </div>
      </main>

      <MandatoryFooter lang={lang} />

      {showForgotInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#dce5f0] bg-white p-6 space-y-4 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-[#072f5e]">{tx(lang, 'PIN / Mobile Recovery', 'پن / موبائل بحالی')}</h3>
              <button
                type="button"
                onClick={() => setShowForgotInfo(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {tx(
                lang,
                'Please contact your HR Manager or Institution Office to verify your registered Mobile Number or reset your Self-Service Portal PIN.',
                'اپنا رجسٹرڈ موبائل نمبر تصدیق کرنے یا سیلف سروس پورٹل پن دوبارہ سیٹ کرنے کے لیے اپنے ایچ آر مینیجر یا ادارے کے دفتر سے رابطہ کریں۔'
              )}
            </p>
          </div>
        </div>
      )}

      {showPortalInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#dce5f0] bg-white p-6 space-y-4 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#2e9e6b]" />
                <h3 className="text-sm font-bold text-[#072f5e]">{tx(lang, 'Portal Information', 'پورٹل کی تفصیلات')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPortalInfo(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs text-slate-600">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{tx(lang, 'Portal Scope', 'پورٹل تفصیل')}</span>
                <span className="font-semibold text-[#072f5e] text-end">{headerSubtitle}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{t.subdomain}</span>
                <span className="font-mono text-[#072f5e]">{subdomain}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{tx(lang, 'Portal', 'پورٹل')}</span>
                <span className="font-semibold text-[#0077d9]">{t.staffPortalTitle}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
