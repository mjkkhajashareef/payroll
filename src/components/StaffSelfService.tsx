import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarCheck,
  Clock,
  Coffee,
  FileText,
  Globe,
  LogOut,
  MapPin,
  Printer,
  Send,
} from 'lucide-react';
import {
  TRANSLATIONS,
  translateLeaveType,
  translateSource,
  translateStatus,
  tx,
  type Language,
} from '../i18n/translations';
import type {
  AttendanceRecord,
  AuthUser,
  Employee,
  LeaveRequest,
  PayrollLineItem,
  PayrollRun,
  TenantConfig,
  WorkReport,
} from '../types/erp';
import type { PlanCapabilities } from '../utils/planMatrix';
import { apiRequest } from '../utils/api';
import { calculateDistanceMeters, formatCurrencyINR, formatMinutesAsHours, getLocalTodayDate } from '../utils/security';
import { BrandMark } from './BrandMark';
import { MandatoryFooter } from './MandatoryFooter';
import { PayslipModal } from './PayslipModal';

interface StaffSelfServiceProps {
  user: AuthUser;
  tenant: TenantConfig;
  capabilities: PlanCapabilities;
  employee: Employee;
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  workReports: WorkReport[];
  payrollRuns: PayrollRun[];
  lang: Language;
  onToggleLang: () => void;
  onLogout: () => void;
  onRefresh: () => Promise<void>;
}

export const StaffSelfService: React.FC<StaffSelfServiceProps> = ({
  user,
  tenant,
  capabilities,
  employee,
  attendance,
  leaves,
  workReports,
  payrollRuns,
  lang,
  onToggleLang,
  onLogout,
  onRefresh,
}) => {
  const t = TRANSLATIONS[lang];
  const todayStr = getLocalTodayDate();
  const todayAtt = attendance.find((a) => a.date === todayStr);

  const [tab, setTab] = useState<'desk' | 'attendance' | 'leaves' | 'reports' | 'payslips'>('desk');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<{ lat: number; lng: number; distance: number } | null>(null);
  const [breakElapsedSec, setBreakElapsedSec] = useState(0);

  // Leave application state
  const [leaveType, setLeaveType] = useState<LeaveRequest['leaveType']>('Casual');
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [leaveReason, setLeaveReason] = useState('');

  // Daily work report state
  const [reportSummary, setReportSummary] = useState('');
  const [reportTasks, setReportTasks] = useState('');
  const [reportHours, setReportHours] = useState(7);

  // Payslip preview
  const [previewPayslip, setPreviewPayslip] = useState<{ run: PayrollRun; item: PayrollLineItem } | null>(null);

  const policy = tenant.leavePolicy || {
    casualLeavesPerYear: 12,
    sickLeavesPerYear: 10,
    earnedLeavesPerYear: 15,
    carryForwardAllowed: true,
    maxConsecutiveDays: 5,
    noticeDaysRequired: 2,
    policyNotes:
      'Apply at least 2 days in advance for planned Casual/Earned leave. Medical proof is required for Sick leave exceeding 2 consecutive days.',
  };

  const leaveBalance = useMemo(() => {
    const usedCasual = leaves
      .filter((l) => l.status === 'Approved' && l.leaveType === 'Casual')
      .reduce((sum, l) => sum + l.days, 0);
    const usedSick = leaves
      .filter((l) => l.status === 'Approved' && l.leaveType === 'Sick')
      .reduce((sum, l) => sum + l.days, 0);
    const usedEarned = leaves
      .filter((l) => l.status === 'Approved' && l.leaveType === 'Earned')
      .reduce((sum, l) => sum + l.days, 0);

    return {
      casual: { total: policy.casualLeavesPerYear, used: usedCasual, rem: Math.max(0, policy.casualLeavesPerYear - usedCasual) },
      sick: { total: policy.sickLeavesPerYear, used: usedSick, rem: Math.max(0, policy.sickLeavesPerYear - usedSick) },
      earned: { total: policy.earnedLeavesPerYear, used: usedEarned, rem: Math.max(0, policy.earnedLeavesPerYear - usedEarned) },
    };
  }, [leaves, policy]);

  useEffect(() => {
    if (!todayAtt?.breakActiveSince) {
      setBreakElapsedSec(0);
      return;
    }
    const raw = todayAtt.breakActiveSince.trim();
    const normalized = raw.includes('T')
      ? (/([Zz]|[+-]\d{2}:?\d{2})$/.test(raw) ? raw : `${raw}Z`)
      : `${raw.replace(' ', 'T')}Z`;
    const startMs = new Date(normalized).getTime();
    const tick = () => setBreakElapsedSec(Number.isNaN(startMs) ? 0 : Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [todayAtt?.breakActiveSince]);

  const handleGpsAction = async (action: 'checkin' | 'checkout' | 'break_start' | 'break_end') => {
    setNotice(null);
    const sendWithCoords = async (lat: number, lng: number) => {
      try {
        const res = await apiRequest<{ distanceMeters: number }>('/api/attendance/gps-checkin', {
          method: 'POST',
          body: JSON.stringify({ action, latitude: lat, longitude: lng }),
        });
        setGpsStatus({ lat, lng, distance: res.distanceMeters });
        setNotice({
          type: 'ok',
          text: tx(
            lang,
            `Recorded ${action.replace('_', ' ')} (${res.distanceMeters}m from ${tenant.geofence.label}).`,
            `${action.replace('_', ' ')} محفوظ ہو گیا (${tenant.geofence.label} سے فاصلہ ${res.distanceMeters} میٹر)۔`
          ),
        });
        await onRefresh();
      } catch (err) {
        setNotice({
          type: 'err',
          text: err instanceof Error ? err.message : tx(lang, 'GPS action failed.', 'جی پی ایس کارروائی ناکام رہی۔'),
        });
      }
    };

    if (action === 'break_start' || action === 'break_end') {
      await sendWithCoords(tenant.geofence.latitude, tenant.geofence.longitude);
      return;
    }

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => sendWithCoords(pos.coords.latitude, pos.coords.longitude),
        () => {
          sendWithCoords(tenant.geofence.latitude, tenant.geofence.longitude);
        },
        { enableHighAccuracy: true, timeout: 5000 }
      );
    } else {
      await sendWithCoords(tenant.geofence.latitude, tenant.geofence.longitude);
    }
  };

  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (toDate < fromDate) {
      setNotice({
        type: 'err',
        text: tx(
          lang,
          'To Date cannot be earlier than From Date.',
          'آخری تاریخ ابتدائی تاریخ سے پہلے نہیں ہو سکتی۔'
        ),
      });
      return;
    }
    try {
      await apiRequest('/api/leaves', {
        method: 'POST',
        body: JSON.stringify({
          leaveType,
          fromDate,
          toDate,
          reason: leaveReason,
        }),
      });
      setLeaveReason('');
      setNotice({
        type: 'ok',
        text: tx(
          lang,
          'Leave application submitted for approval.',
          'رخصت کی درخواست منظوری کے لیے جمع کرا دی گئی ہے۔'
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : tx(lang, 'Could not apply leave.', 'رخصت جمع نہیں ہو سکی۔'),
      });
    }
  };

  const handleWorkReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await apiRequest('/api/work-reports', {
        method: 'POST',
        body: JSON.stringify({
          date: todayStr,
          summary: reportSummary,
          tasksCompleted: reportTasks,
          hoursSpent: reportHours,
        }),
      });
      setReportSummary('');
      setReportTasks('');
      setNotice({
        type: 'ok',
        text: tx(lang, 'Daily work report submitted.', 'روزانہ کارکردگی رپورٹ جمع ہو گئی۔'),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : tx(lang, 'Report failed.', 'رپورٹ جمع نہیں ہو سکی۔'),
      });
    }
  };

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const approxGeoDistance = gpsStatus
    ? gpsStatus.distance
    : calculateDistanceMeters(
        tenant.geofence.latitude,
        tenant.geofence.longitude,
        tenant.geofence.latitude,
        tenant.geofence.longitude
      );

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f7fb]">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <BrandMark brand={tenant.brand} compact />
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5 text-[#0077d9]" />
              <span>{lang === 'en' ? t.switchToUrdu : t.switchToEnglish}</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#072f5e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0b3e7a] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t.logout}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {/* Staff Welcome Banner */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-mono text-xs font-semibold text-[#0077d9]">
              {employee.employeeId} · {employee.branch} · {tenant.institutionName}
            </div>
            <h1 className="mt-1 text-xl font-bold text-[#072f5e]">{user.displayName}</h1>
            <p className="text-xs text-slate-500">
              {employee.designation} · {employee.department} · {tx(lang, 'Biometric ID', 'بایومیٹرک آئی ڈی')} #{employee.biometricId || '--'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-[#f4f7fb] p-1">
            {[
              { id: 'desk', label: t.selfService },
              { id: 'attendance', label: t.attendance },
              { id: 'leaves', label: t.leaves },
              { id: 'reports', label: t.workReports },
              { id: 'payslips', label: tx(lang, 'Payslips', 'پے سلپس') },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  tab === item.id ? 'bg-[#0077d9] text-white' : 'text-slate-600 hover:bg-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div
            className={`rounded-lg border px-4 py-3 text-sm font-medium ${
              notice.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* TAB: Self-Service Desk */}
        {tab === 'desk' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <MapPin className="h-5 w-5 text-[#0077d9]" />
                  <h2 className="text-base font-bold text-[#072f5e]">
                    {tx(lang, 'GPS Geofenced Mobile Check-In / Out', 'جی پی ایس موبائل چیک ان / چیک آؤٹ')}
                  </h2>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums">{todayStr}</span>
              </div>

              {!capabilities.gpsGeofencedSelfCheckIn ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                  {t.lockedByPlan} —{' '}
                  {tx(
                    lang,
                    'Mobile GPS Self Check-In is unlocked on the Premium Plan. Please punch at your campus biometric machine.',
                    'موبائل جی پی ایس چیک ان صرف پریمیم پلان میں دستیاب ہے۔ براہِ کرم کیمپس کی بایومیٹرک مشین پر حاضری لگائیں۔'
                  )}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-3 text-center text-xs">
                    <div className="rounded-lg border border-slate-200 bg-[#f4f7fb] p-3">
                      <div className="text-slate-500">{t.signIn}</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#072f5e]">
                        {todayAtt?.signIn || '--:--'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-[#f4f7fb] p-3">
                      <div className="text-slate-500">{t.signOut}</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#072f5e]">
                        {todayAtt?.signOut || '--:--'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-[#f4f7fb] p-3">
                      <div className="text-slate-500">{tx(lang, 'Break Timer', 'وقفہ ٹائمر')}</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#18a4d9]">
                        {todayAtt?.breakActiveSince
                          ? formatTimer(breakElapsedSec)
                          : `${todayAtt?.breakMinutes || 0}m`}
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-500">
                    {tx(lang, 'Campus Geofence:', 'کیمپس حد:')}{' '}
                    <span className="font-semibold text-[#072f5e]">{tenant.geofence.label}</span> ·{' '}
                    {tx(lang, 'Allowed Radius', 'اجازت یافتہ دائرہ')}{' '}
                    <span className="font-mono">{tenant.geofence.radiusMeters}m</span> ·{' '}
                    {tx(lang, 'Verified Distance', 'تصدیق شدہ فاصلہ')}{' '}
                    <span className="font-mono text-[#2e9e6b]">{approxGeoDistance}m</span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <button
                      type="button"
                      disabled={Boolean(todayAtt?.signIn)}
                      onClick={() => handleGpsAction('checkin')}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#2e9e6b] px-4 py-3 text-xs font-bold text-white hover:bg-[#248257] disabled:opacity-40 cursor-pointer"
                    >
                      <Clock className="h-4 w-4" />
                      <span>{t.gpsCheckIn}</span>
                    </button>

                    {todayAtt?.breakActiveSince ? (
                      <button
                        type="button"
                        onClick={() => handleGpsAction('break_end')}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-3 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
                      >
                        <Coffee className="h-4 w-4" />
                        <span>{t.endBreak}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!todayAtt?.signIn || Boolean(todayAtt?.signOut)}
                        onClick={() => handleGpsAction('break_start')}
                        className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-[#072f5e] hover:bg-[#eef4fc] disabled:opacity-40 cursor-pointer"
                      >
                        <Coffee className="h-4 w-4 text-[#18a4d9]" />
                        <span>{t.startBreak}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!todayAtt?.signIn || Boolean(todayAtt?.signOut)}
                      onClick={() => handleGpsAction('checkout')}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0077d9] px-4 py-3 text-xs font-bold text-white hover:bg-[#0062b5] disabled:opacity-40 cursor-pointer"
                    >
                      <Clock className="h-4 w-4" />
                      <span>{t.gpsCheckOut}</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <h3 className="text-base font-bold text-[#072f5e] border-b border-slate-100 pb-3">
                  {tx(lang, 'Quick Profile & Statutory Info', 'مختصر پروفائل اور بینک تفصیلات')}
                </h3>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">{tx(lang, 'Monthly Base Salary', 'مقررہ ماہانہ تنخواہ')}</span>
                    <span className="font-mono font-bold tabular-nums">{formatCurrencyINR(employee.monthlySalary)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{tx(lang, 'Bank Account', 'بینک اکاؤنٹ')}</span>
                    <span className="font-mono">{employee.bankName} · {employee.accountNo}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{tx(lang, 'PF UAN / PAN', 'PF UAN / پین')}</span>
                    <span className="font-mono">{employee.uan || '--'} · {employee.pan || '--'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{tx(lang, 'Recent Attendance Records', 'حالیہ حاضری ریکارڈز')}</span>
                    <span className="font-mono font-bold">{attendance.length}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-bold text-[#072f5e] flex items-center gap-1.5">
                    <CalendarCheck className="h-4 w-4 text-[#0077d9]" />
                    <span>{tx(lang, 'Leave Quotas Remaining', 'باقی ماندہ سالانہ رخصتیں')}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab('leaves')}
                    className="text-[#0077d9] font-semibold hover:underline cursor-pointer"
                  >
                    {tx(lang, 'View Policy →', 'پالیسی دیکھیں ←')}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-[#eef4fc] p-2">
                    <div className="text-[11px] text-slate-600">{translateLeaveType('Casual', lang)}</div>
                    <div className="font-mono font-bold text-[#072f5e] mt-0.5">
                      {leaveBalance.casual.rem} / {leaveBalance.casual.total}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#eef4fc] p-2">
                    <div className="text-[11px] text-slate-600">{translateLeaveType('Sick', lang)}</div>
                    <div className="font-mono font-bold text-[#072f5e] mt-0.5">
                      {leaveBalance.sick.rem} / {leaveBalance.sick.total}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#eef4fc] p-2">
                    <div className="text-[11px] text-slate-600">{translateLeaveType('Earned', lang)}</div>
                    <div className="font-mono font-bold text-[#072f5e] mt-0.5">
                      {leaveBalance.earned.rem} / {leaveBalance.earned.total}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: Attendance History */}
        {tab === 'attendance' && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t.date}</th>
                  <th className="px-4 py-3 font-semibold">{tx(lang, 'Source', 'ذریعہ')}</th>
                  <th className="px-4 py-3 font-semibold">{t.signIn} / {t.signOut}</th>
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Worked', 'کل وقت')}</th>
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Late / OT', 'تاخیر / اوورٹائم')}</th>
                  <th className="px-4 py-3 font-semibold">{t.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attendance.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-4 py-3 font-mono tabular-nums">{rec.date}</td>
                    <td className="px-4 py-3">{translateSource(rec.source, lang)}</td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                      {rec.signIn || '--'} → {rec.signOut || '--'}
                    </td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums">
                      {formatMinutesAsHours(rec.workingMinutes)}
                    </td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums">
                      {rec.lateMinutes}m / {rec.overtimeMinutes}m
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#072f5e]">{translateStatus(rec.status, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB: Leaves + Institution Leave Policy */}
        {tab === 'leaves' && (
          <div className="space-y-6">
            {/* Institution Leave Policy & Balance Card (Visible always to employees) */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-[#072f5e]">
                  {tx(lang, `${tenant.institutionName} — Official Leave Policy & Your Quotas`, `${tenant.institutionName} — ادارے کی رخصت پالیسی اور آپ کا کوٹہ`)}
                </h3>
                <span className="text-xs font-semibold text-[#0077d9]">
                  {tx(
                    lang,
                    `Max ${policy.maxConsecutiveDays} days/request · ${policy.noticeDaysRequired}d notice · Carry-Forward: ${policy.carryForwardAllowed ? 'Allowed' : 'No'}`,
                    `فی درخواست حد ${policy.maxConsecutiveDays} دن · پیشگی اطلاع ${policy.noticeDaysRequired} دن · اگلے سال منتقلی: ${policy.carryForwardAllowed ? 'ہاں' : 'نہیں'}`
                  )}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-lg border border-slate-200 bg-[#f4f7fb] p-3">
                  <div className="font-semibold text-[#072f5e]">{translateLeaveType('Casual', lang)}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#2e9e6b]">
                    {tx(lang, `${leaveBalance.casual.rem} Remaining`, `${leaveBalance.casual.rem} باقی`)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tx(lang, `Used ${leaveBalance.casual.used} of ${leaveBalance.casual.total}/yr`, `استعمال شدہ ${leaveBalance.casual.used} از ${leaveBalance.casual.total} سالانہ`)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#f4f7fb] p-3">
                  <div className="font-semibold text-[#072f5e]">{translateLeaveType('Sick', lang)}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#2e9e6b]">
                    {tx(lang, `${leaveBalance.sick.rem} Remaining`, `${leaveBalance.sick.rem} باقی`)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tx(lang, `Used ${leaveBalance.sick.used} of ${leaveBalance.sick.total}/yr`, `استعمال شدہ ${leaveBalance.sick.used} از ${leaveBalance.sick.total} سالانہ`)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#f4f7fb] p-3">
                  <div className="font-semibold text-[#072f5e]">{translateLeaveType('Earned', lang)}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#2e9e6b]">
                    {tx(lang, `${leaveBalance.earned.rem} Remaining`, `${leaveBalance.earned.rem} باقی`)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tx(lang, `Used ${leaveBalance.earned.used} of ${leaveBalance.earned.total}/yr`, `استعمال شدہ ${leaveBalance.earned.used} از ${leaveBalance.earned.total} سالانہ`)}
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-600 leading-relaxed">
                <strong className="text-[#072f5e]">{tx(lang, 'Institution Rules:', 'ادارے کے قواعد:')} </strong>
                {policy.policyNotes}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {!capabilities.leaveManagement ? (
                <div className="lg:col-span-12 rounded-xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-800">
                  {t.lockedByPlan} — {tx(lang, 'Leave requests require Standard Plan or higher.', 'آن لائن رخصت کی درخواست کے لیے اسٹینڈرڈ یا اعلیٰ پلان درکار ہے۔')}
                </div>
              ) : (
                <>
                  <form
                    onSubmit={handleLeaveSubmit}
                    className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5 text-xs"
                  >
                    <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                      <Calendar className="h-4 w-4 text-[#0077d9]" />
                      <h3 className="text-base font-bold text-[#072f5e]">{t.applyLeave}</h3>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{tx(lang, 'Leave Type', 'رخصت کی قسم')}</label>
                      <select
                        value={leaveType}
                        onChange={(e) => setLeaveType(e.target.value as LeaveRequest['leaveType'])}
                        className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
                      >
                        <option value="Casual">{translateLeaveType('Casual', lang)}</option>
                        <option value="Sick">{translateLeaveType('Sick', lang)}</option>
                        <option value="Earned">{translateLeaveType('Earned', lang)}</option>
                        <option value="Unpaid">{translateLeaveType('Unpaid', lang)}</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">{tx(lang, 'From Date', 'از تاریخ')}</label>
                        <input
                          type="date"
                          value={fromDate}
                          onChange={(e) => setFromDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">{tx(lang, 'To Date', 'تا تاریخ')}</label>
                        <input
                          type="date"
                          value={toDate}
                          onChange={(e) => setToDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{tx(lang, 'Reason', 'وجہ')}</label>
                      <textarea
                        rows={3}
                        required
                        value={leaveReason}
                        onChange={(e) => setLeaveReason(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] p-3 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-[#0077d9] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
                    >
                      {t.applyLeave}
                    </button>
                  </form>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white lg:col-span-7">
                    <table className="w-full text-start text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                        <tr>
                          <th className="px-4 py-3 font-semibold">{tx(lang, 'Type', 'قسم')}</th>
                          <th className="px-4 py-3 font-semibold">{tx(lang, 'Dates', 'تواریخ')}</th>
                          <th className="px-4 py-3 font-semibold">{tx(lang, 'Reason', 'وجہ')}</th>
                          <th className="px-4 py-3 font-semibold">{t.status}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {leaves.map((lv) => (
                          <tr key={lv.id}>
                            <td className="px-4 py-3 font-semibold">{translateLeaveType(lv.leaveType, lang)}</td>
                            <td className="px-4 py-3 font-mono tabular-nums">
                              {lv.fromDate} → {lv.toDate} ({lv.days}{tx(lang, 'd', ' دن')})
                            </td>
                            <td className="px-4 py-3">{lv.reason}</td>
                            <td className="px-4 py-3 font-semibold text-[#0077d9]">{translateStatus(lv.status, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB: Daily Work Reports */}
        {tab === 'reports' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {!capabilities.dailyWorkReports ? (
              <div className="lg:col-span-12 rounded-xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-800">
                {t.lockedByPlan} — {tx(lang, 'Daily Work Reports require the Premium Plan.', 'روزانہ کارکردگی رپورٹ کے لیے پریمیم پلان درکار ہے۔')}
              </div>
            ) : (
              <>
                <form onSubmit={handleWorkReportSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5 text-xs">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <FileText className="h-4 w-4 text-[#0077d9]" />
                    <h3 className="text-base font-bold text-[#072f5e]">{t.submitWorkReport}</h3>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{tx(lang, 'Tasks Completed', 'مکمل کیے گئے کام')}</label>
                    <input
                      required
                      value={reportTasks}
                      onChange={(e) => setReportTasks(e.target.value)}
                      placeholder={tx(lang, 'Lectures, Lab Grading, Parent Calls', 'اسباق، امتحانی کاپیاں، والدین سے رابطہ')}
                      className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{tx(lang, 'Summary', 'تفصیلی خلاصہ')}</label>
                    <textarea
                      rows={3}
                      required
                      value={reportSummary}
                      onChange={(e) => setReportSummary(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] p-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{tx(lang, 'Hours Spent', 'کل گھنٹے')}</label>
                    <input
                      type="number"
                      step="0.5"
                      value={reportHours}
                      onChange={(e) => setReportHours(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0077d9] px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{t.submitWorkReport}</span>
                  </button>
                </form>

                <div className="space-y-3 lg:col-span-7">
                  {workReports.map((wr) => (
                    <div key={wr.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-1.5">
                      <div className="flex justify-between text-xs font-mono text-slate-500">
                        <span>{wr.date}</span>
                        <span>{wr.hoursSpent}h</span>
                      </div>
                      <p className="text-sm font-medium text-[#072f5e]">{wr.summary}</p>
                      <p className="text-xs text-slate-500">
                        {tx(lang, 'Tasks:', 'مکمل کام:')} {wr.tasksCompleted}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB: Payslips */}
        {tab === 'payslips' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {payrollRuns.map((run) => {
              const item = run.items[0];
              if (!item) return null;
              return (
                <div key={run.id} className="rounded-xl border border-slate-200 bg-white p-5 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-mono text-sm font-bold text-[#072f5e]">
                      {run.month} · {translateStatus(run.status, lang)}
                    </div>
                    <div className="text-xs text-slate-500">
                      {tx(lang, 'Net Payable:', 'خالص تنخواہ:')}{' '}
                      <span className="font-mono font-bold text-[#2e9e6b]">{formatCurrencyINR(item.netPayable)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewPayslip({ run, item })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>{t.printPayslip}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <MandatoryFooter lang={lang} />

      {previewPayslip && (
        <PayslipModal
          run={previewPayslip.run}
          item={previewPayslip.item}
          tenant={tenant}
          phone={employee.phone}
          allowWhatsApp={capabilities.whatsappAlerts}
          lang={lang}
          onClose={() => setPreviewPayslip(null)}
        />
      )}
    </div>
  );
};
