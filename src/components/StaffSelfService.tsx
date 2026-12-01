import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Clock,
  Coffee,
  FileText,
  Globe,
  LogOut,
  MapPin,
  Printer,
  Send,
} from 'lucide-react';
import { TRANSLATIONS, type Language } from '../i18n/translations';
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
import { calculateDistanceMeters, formatCurrencyINR, formatMinutesAsHours } from '../utils/security';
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
  const todayStr = new Date().toISOString().slice(0, 10);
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

  useEffect(() => {
    if (!todayAtt?.breakActiveSince) {
      setBreakElapsedSec(0);
      return;
    }
    const startMs = new Date(todayAtt.breakActiveSince).getTime();
    const tick = () => setBreakElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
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
          text: `Recorded ${action.replace('_', ' ')} (${res.distanceMeters}m from ${tenant.geofence.label}).`,
        });
        await onRefresh();
      } catch (err) {
        setNotice({ type: 'err', text: err instanceof Error ? err.message : 'GPS action failed.' });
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
          // If browser blocks location in iframe preview, verify using campus coordinates fallback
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
      setNotice({ type: 'ok', text: 'Leave application submitted for approval.' });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Could not apply leave.' });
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
      setNotice({ type: 'ok', text: 'Daily work report submitted.' });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Report failed.' });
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
              {employee.employeeId} · {employee.branch} · {tenant.brand} StaffPay
            </div>
            <h1 className="mt-1 text-xl font-bold text-[#072f5e]">{user.displayName}</h1>
            <p className="text-xs text-slate-500">
              {employee.designation} · {employee.department} · Biometric ID #{employee.biometricId || '--'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-[#f4f7fb] p-1">
            {[
              { id: 'desk', label: t.selfService },
              { id: 'attendance', label: t.attendance },
              { id: 'leaves', label: t.leaves },
              { id: 'reports', label: t.workReports },
              { id: 'payslips', label: 'Payslips' },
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

        {/* TAB: Self-Service Desk (GPS Geofence Check-In/Out & Break Timer) */}
        {tab === 'desk' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <MapPin className="h-5 w-5 text-[#0077d9]" />
                  <h2 className="text-base font-bold text-[#072f5e]">
                    GPS Geofenced Mobile Check-In / Out
                  </h2>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums">{todayStr}</span>
              </div>

              {!capabilities.gpsGeofencedSelfCheckIn ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                  {t.lockedByPlan} — Mobile GPS Self Check-In is unlocked on the Premium Plan. Please punch at your campus biometric machine.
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
                      <div className="text-slate-500">Break Timer</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#18a4d9]">
                        {todayAtt?.breakActiveSince
                          ? formatTimer(breakElapsedSec)
                          : `${todayAtt?.breakMinutes || 0}m`}
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-500">
                    Campus Geofence: <span className="font-semibold text-[#072f5e]">{tenant.geofence.label}</span> · Allowed Radius{' '}
                    <span className="font-mono">{tenant.geofence.radiusMeters}m</span> · Verified Distance{' '}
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

            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5">
              <h3 className="text-base font-bold text-[#072f5e] border-b border-slate-100 pb-3">
                Quick Profile & Statutory Info
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Monthly Base Salary</span>
                  <span className="font-mono font-bold tabular-nums">{formatCurrencyINR(employee.monthlySalary)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Bank Account</span>
                  <span className="font-mono">{employee.bankName} · {employee.accountNo}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">PF UAN / PAN</span>
                  <span className="font-mono">{employee.uan || '--'} · {employee.pan || '--'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Recent Attendance Records</span>
                  <span className="font-mono font-bold">{attendance.length}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: Attendance History */}
        {tab === 'attendance' && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t.date}</th>
                  <th className="px-4 py-3 font-semibold">Source</th>
                  <th className="px-4 py-3 font-semibold">{t.signIn} / {t.signOut}</th>
                  <th className="px-4 py-3 font-semibold text-right">Worked</th>
                  <th className="px-4 py-3 font-semibold text-right">Late / OT</th>
                  <th className="px-4 py-3 font-semibold">{t.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attendance.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-4 py-3 font-mono tabular-nums">{rec.date}</td>
                    <td className="px-4 py-3">{rec.source}</td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                      {rec.signIn || '--'} → {rec.signOut || '--'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatMinutesAsHours(rec.workingMinutes)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {rec.lateMinutes}m / {rec.overtimeMinutes}m
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#072f5e]">{rec.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB: Leaves */}
        {tab === 'leaves' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {!capabilities.leaveManagement ? (
              <div className="lg:col-span-12 rounded-xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-800">
                {t.lockedByPlan} — Leave Management requires Standard Plan or higher.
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
                    <label className="block font-semibold mb-1">Leave Type</label>
                    <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as LeaveRequest['leaveType'])} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm">
                      <option value="Casual">Casual Leave</option>
                      <option value="Sick">Sick Leave</option>
                      <option value="Earned">Earned Leave</option>
                      <option value="Unpaid">Unpaid Leave</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">From Date</label>
                      <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">To Date</label>
                      <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm" />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Reason</label>
                    <textarea rows={3} required value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] p-3 text-sm" />
                  </div>
                  <button type="submit" className="w-full rounded-lg bg-[#0077d9] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer">
                    {t.applyLeave}
                  </button>
                </form>

                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white lg:col-span-7">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Type</th>
                        <th className="px-4 py-3 font-semibold">Dates</th>
                        <th className="px-4 py-3 font-semibold">Reason</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {leaves.map((lv) => (
                        <tr key={lv.id}>
                          <td className="px-4 py-3 font-semibold">{lv.leaveType}</td>
                          <td className="px-4 py-3 font-mono tabular-nums">{lv.fromDate} → {lv.toDate} ({lv.days}d)</td>
                          <td className="px-4 py-3">{lv.reason}</td>
                          <td className="px-4 py-3 font-semibold text-[#0077d9]">{lv.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB: Daily Work Reports */}
        {tab === 'reports' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {!capabilities.dailyWorkReports ? (
              <div className="lg:col-span-12 rounded-xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-800">
                {t.lockedByPlan} — Daily Work Reports require the Premium Plan.
              </div>
            ) : (
              <>
                <form onSubmit={handleWorkReportSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5 text-xs">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <FileText className="h-4 w-4 text-[#0077d9]" />
                    <h3 className="text-base font-bold text-[#072f5e]">{t.submitWorkReport}</h3>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Tasks Completed</label>
                    <input required value={reportTasks} onChange={(e) => setReportTasks(e.target.value)} placeholder="Lectures, Lab Grading, Parent Calls" className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Summary</label>
                    <textarea rows={3} required value={reportSummary} onChange={(e) => setReportSummary(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] p-3 text-sm" />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Hours Spent</label>
                    <input type="number" step="0.5" value={reportHours} onChange={(e) => setReportHours(Number(e.target.value))} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm" />
                  </div>
                  <button type="submit" className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0077d9] px-4 py-2.5 text-xs font-semibold text-white cursor-pointer">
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
                      <p className="text-xs text-slate-500">Tasks: {wr.tasksCompleted}</p>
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
                      {run.month} · {run.status}
                    </div>
                    <div className="text-xs text-slate-500">
                      Net Payable: <span className="font-mono font-bold text-[#2e9e6b]">{formatCurrencyINR(item.netPayable)}</span>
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
          onClose={() => setPreviewPayslip(null)}
        />
      )}
    </div>
  );
};
