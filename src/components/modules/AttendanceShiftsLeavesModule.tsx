import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Edit3,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  translateLeaveType,
  translateRole,
  translateSeverity,
  translateSource,
  translateStatus,
  tx,
  type Language,
} from '../../i18n/translations';
import type {
  AttendanceCorrection,
  AttendanceRecord,
  Employee,
  LeaveRequest,
  SecurityAuditLog,
  Shift,
  TenantConfig,
  WorkReport,
} from '../../types/erp';
import type { PlanCapabilities } from '../../utils/planMatrix';
import { apiRequest } from '../../utils/api';
import { formatMinutesAsHours, getLocalTodayDate } from '../../utils/security';

export const ShiftsModule: React.FC<{
  tenant: TenantConfig;
  shifts: Shift[];
  lang: Language;
  onRefresh: () => Promise<void>;
}> = ({ tenant, shifts, lang, onRefresh }) => {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [graceMinutes, setGraceMinutes] = useState(tenant.payrollRules.lateGraceMinutes ?? 10);
  const [breakMinutes, setBreakMinutes] = useState(30);
  const [halfDayHours, setHalfDayHours] = useState(4);
  const [fullDayHours, setFullDayHours] = useState(8);
  const [branch, setBranch] = useState(tenant.branches[0] || 'Main Campus');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    code: '',
    startTime: '09:00',
    endTime: '17:00',
    graceMinutes: tenant.payrollRules.lateGraceMinutes ?? 10,
    breakMinutes: 30,
    halfDayHours: 4,
    fullDayHours: 8,
    branch: tenant.branches[0] || 'Main Campus',
  });

  useEffect(() => {
    setBranch(tenant.branches[0] || 'Main Campus');
    setGraceMinutes(tenant.payrollRules.lateGraceMinutes ?? 10);
  }, [tenant]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await apiRequest('/api/shifts', {
        method: 'POST',
        body: JSON.stringify({
          name,
          code,
          startTime,
          endTime,
          graceMinutes,
          breakMinutes,
          halfDayHours,
          fullDayHours,
          branch,
        }),
      });
      setName('');
      setCode('');
      setShowAdd(false);
      setNotice({
        type: 'success',
        text: tx(lang, `Shift "${name}" created.`, `شفٹ "${name}" محفوظ کر دی گئی۔`),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not save shift.', 'شفٹ محفوظ نہیں ہو سکی۔'),
      });
    }
  };

  const openEditShift = (s: Shift) => {
    setEditError(null);
    setEditingShift(s);
    setEditForm({
      name: s.name,
      code: s.code,
      startTime: s.startTime,
      endTime: s.endTime,
      graceMinutes: s.graceMinutes,
      breakMinutes: s.breakMinutes,
      halfDayHours: s.halfDayHours,
      fullDayHours: s.fullDayHours,
      branch: s.branch,
    });
  };

  const handleUpdateShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingShift) return;
    setEditError(null);
    try {
      await apiRequest(`/api/shifts/${editingShift.id}`, {
        method: 'PUT',
        body: JSON.stringify(editForm),
      });
      const updatedName = editForm.name;
      setEditingShift(null);
      setNotice({
        type: 'success',
        text: tx(lang, `Updated shift "${updatedName}".`, `شفٹ "${updatedName}" اپ ڈیٹ ہو گئی۔`),
      });
      await onRefresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : tx(lang, 'Could not update shift.', 'شفٹ اپ ڈیٹ نہیں ہو سکی۔'));
    }
  };

  const handleDeleteShift = async (s: Shift) => {
    setNotice(null);
    try {
      await apiRequest(`/api/shifts/${s.id}`, { method: 'DELETE' });
      setNotice({
        type: 'success',
        text: tx(lang, `Shift "${s.name}" removed.`, `شفٹ "${s.name}" حذف کر دی گئی۔`),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not delete shift.', 'شفٹ حذف نہیں ہو سکی۔'),
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">
            {tx(lang, 'Shift Management', 'شفٹ مینجمنٹ')}
          </h2>
          <p className="text-sm text-slate-500">
            {tx(
              lang,
              'Configure academic & administrative shift timings, grace periods, and break allowances.',
              'تعلیمی اور انتظامی شفٹوں کے اوقات، رعایتی منٹ اور وقفہ اوقات ترتیب دیں۔'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>{tx(lang, 'Add Shift', 'نئی شفٹ شامل کریں')}</span>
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

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3 text-xs"
        >
          <div>
            <label className="block font-semibold mb-1">{tx(lang, 'Shift Name', 'شفٹ کا نام')}</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tx(lang, 'Evening Lab Shift', 'شام لیب شفٹ')}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{tx(lang, 'Code', 'کوڈ')}</label>
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="LAB-02"
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{tx(lang, 'Branch', 'برانچ')}</label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
            >
              {tenant.branches.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">{tx(lang, 'Start Time', 'شروع ہونے کا وقت')}</label>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{tx(lang, 'End Time', 'ختم ہونے کا وقت')}</label>
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold mb-1">{tx(lang, 'Grace (min)', 'رعایت (منٹ)')}</label>
              <input
                type="number"
                value={graceMinutes}
                onChange={(e) => setGraceMinutes(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{tx(lang, 'Break (min)', 'وقفہ (منٹ)')}</label>
              <input
                type="number"
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">{tx(lang, 'Half Day Hours', 'نصف دن کے گھنٹے')}</label>
            <input
              type="number"
              step="0.5"
              value={halfDayHours}
              onChange={(e) => setHalfDayHours(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{tx(lang, 'Full Day Hours', 'مکمل دن کے گھنٹے')}</label>
            <input
              type="number"
              step="0.5"
              value={fullDayHours}
              onChange={(e) => setFullDayHours(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
            />
          </div>
          <div className="sm:col-span-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600 cursor-pointer"
            >
              {tx(lang, 'Cancel', 'منسوخ کریں')}
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#0077d9] px-4 py-2 font-semibold text-white cursor-pointer"
            >
              {tx(lang, 'Save Shift', 'شفٹ محفوظ کریں')}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {shifts.map((s) => (
          <div key={s.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs font-semibold text-[#0077d9]">{s.code}</div>
                <h3 className="text-base font-bold text-[#072f5e]">{s.name}</h3>
              </div>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEditShift(s)}
                  className="rounded p-1 text-slate-400 hover:bg-[#eef4fc] hover:text-[#0077d9] cursor-pointer"
                  title={tx(lang, 'Edit Shift', 'شفٹ میں ترمیم کریں')}
                >
                  <Edit3 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteShift(s)}
                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                  title={tx(lang, 'Delete Shift', 'شفٹ حذف کریں')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 font-mono text-sm font-semibold text-[#072f5e] tabular-nums">
              <Clock className="h-4 w-4 text-[#18a4d9]" />
              <span>{s.startTime} — {s.endTime}</span>
            </div>
            <div className="border-t border-slate-100 pt-3 text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
              <span>{s.branch}</span>
              <span>·</span>
              <span>{tx(lang, `Grace ${s.graceMinutes}m`, `رعایت ${s.graceMinutes} منٹ`)}</span>
              <span>·</span>
              <span>{tx(lang, `Break ${s.breakMinutes}m`, `وقفہ ${s.breakMinutes} منٹ`)}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Edit Shift Modal */}
      {editingShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleUpdateShift}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#072f5e]">
                {tx(lang, `Edit Shift: ${editingShift.code}`, `شفٹ میں ترمیم: ${editingShift.code}`)}
              </h3>
              <button
                type="button"
                onClick={() => setEditingShift(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {editError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {editError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Shift Name', 'شفٹ کا نام')}</label>
                <input
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Code', 'کوڈ')}</label>
                <input
                  required
                  value={editForm.code}
                  onChange={(e) => setEditForm({ ...editForm, code: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Branch', 'برانچ')}</label>
                <select
                  value={editForm.branch}
                  onChange={(e) => setEditForm({ ...editForm, branch: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {tenant.branches.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Start Time', 'شروع وقت')}</label>
                <input
                  type="time"
                  value={editForm.startTime}
                  onChange={(e) => setEditForm({ ...editForm, startTime: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'End Time', 'اختتامی وقت')}</label>
                <input
                  type="time"
                  value={editForm.endTime}
                  onChange={(e) => setEditForm({ ...editForm, endTime: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Grace (min)', 'رعایت (منٹ)')}</label>
                <input
                  type="number"
                  value={editForm.graceMinutes}
                  onChange={(e) => setEditForm({ ...editForm, graceMinutes: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Break (min)', 'وقفہ (منٹ)')}</label>
                <input
                  type="number"
                  value={editForm.breakMinutes}
                  onChange={(e) => setEditForm({ ...editForm, breakMinutes: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Half Day Hours', 'نصف دن کے گھنٹے')}</label>
                <input
                  type="number"
                  step="0.5"
                  value={editForm.halfDayHours}
                  onChange={(e) => setEditForm({ ...editForm, halfDayHours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Full Day Hours', 'مکمل دن کے گھنٹے')}</label>
                <input
                  type="number"
                  step="0.5"
                  value={editForm.fullDayHours}
                  onChange={(e) => setEditForm({ ...editForm, fullDayHours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingShift(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tx(lang, 'Cancel', 'منسوخ کریں')}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {tx(lang, 'Update Shift', 'شفٹ اپ ڈیٹ کریں')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const AttendanceModule: React.FC<{
  employees: Employee[];
  attendance: AttendanceRecord[];
  corrections: AttendanceCorrection[];
  capabilities: PlanCapabilities;
  lang: Language;
  onRefresh: () => Promise<void>;
}> = ({ employees, attendance, corrections, capabilities, lang, onRefresh }) => {
  const today = getLocalTodayDate();
  const [empId, setEmpId] = useState(employees[0]?.employeeId || '');
  const [date, setDate] = useState(today);
  const [signIn, setSignIn] = useState('08:30');
  const [signOut, setSignOut] = useState('15:30');
  const [status, setStatus] = useState<AttendanceRecord['status']>('Present');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [correcting, setCorrecting] = useState<AttendanceRecord | null>(null);
  const [newIn, setNewIn] = useState('');
  const [newOut, setNewOut] = useState('');
  const [reason, setReason] = useState('');
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  useEffect(() => {
    if (employees.length > 0 && !employees.some((e) => e.employeeId === empId)) {
      setEmpId(employees[0].employeeId);
    }
  }, [employees, empId]);

  const handleManualLog = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!empId) {
      setNotice({
        type: 'error',
        text: tx(lang, 'Select an employee first.', 'پہلے کسی ملازم کو منتخب کریں۔'),
      });
      return;
    }
    try {
      await apiRequest('/api/attendance/manual', {
        method: 'POST',
        body: JSON.stringify({ employeeId: empId, date, signIn, signOut, status }),
      });
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Attendance recorded for ${empId} on ${date}.`,
          `${empId} کی حاضری بتاریخ ${date} درج کر دی گئی۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not mark attendance.', 'حاضری درج نہیں ہو سکی۔'),
      });
    }
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correcting) return;
    setCorrectionError(null);
    try {
      await apiRequest('/api/attendance/correction', {
        method: 'POST',
        body: JSON.stringify({
          attendanceId: correcting.id,
          newSignIn: newIn || null,
          newSignOut: newOut || null,
          reason,
        }),
      });
      setCorrecting(null);
      setReason('');
      setNotice({
        type: 'success',
        text: tx(
          lang,
          'Attendance corrected and recorded in immutable Audit Log.',
          'حاضری کی تصحیح کر دی گئی اور سیکیورٹی آڈٹ لاگ میں درج ہو گئی۔'
        ),
      });
      await onRefresh();
    } catch (err) {
      setCorrectionError(
        err instanceof Error ? err.message : tx(lang, 'Correction failed.', 'تصحیح محفوظ نہیں ہو سکی۔')
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#072f5e]">
          {tx(lang, 'Daily Attendance Register & Audit Corrections', 'روزانہ حاضری رجسٹر اور تصحیح')}
        </h2>
        <p className="text-sm text-slate-500">
          {tx(
            lang,
            'Combined view of Manual, Biometric USB, Biometric Cloud, and GPS Mobile attendance logs.',
            'دستی، بایومیٹرک یو ایس بی، بایومیٹرک کلاؤڈ اور جی پی ایس موبائل حاضری کا مشترکہ ریکارڈ۔'
          )}
        </p>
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

      {/* Manual Attendance Quick Form */}
      <form
        onSubmit={handleManualLog}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-6 items-end text-xs"
      >
        <div className="sm:col-span-2">
          <label className="block font-semibold text-[#072f5e] mb-1">
            {tx(lang, 'Employee', 'ملازم')}
          </label>
          <select
            value={empId}
            onChange={(e) => setEmpId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm"
          >
            {employees.map((e) => (
              <option key={e.id} value={e.employeeId}>{e.employeeId} — {e.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-semibold text-[#072f5e] mb-1">{tx(lang, 'Date', 'تاریخ')}</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
          />
        </div>
        <div>
          <label className="block font-semibold text-[#072f5e] mb-1">{tx(lang, 'Sign-In', 'آمد')}</label>
          <input
            type="time"
            value={signIn}
            onChange={(e) => setSignIn(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
          />
        </div>
        <div>
          <label className="block font-semibold text-[#072f5e] mb-1">{tx(lang, 'Sign-Out', 'رخصت')}</label>
          <input
            type="time"
            value={signOut}
            onChange={(e) => setSignOut(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm"
          />
        </div>
        <div className="flex gap-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as AttendanceRecord['status'])}
            className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-2 py-2 text-xs"
          >
            <option value="Present">{translateStatus('Present', lang)}</option>
            <option value="Late">{translateStatus('Late', lang)}</option>
            <option value="Half Day">{translateStatus('Half Day', lang)}</option>
            <option value="Absent">{translateStatus('Absent', lang)}</option>
            <option value="On Leave">{translateStatus('On Leave', lang)}</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-[#0077d9] px-4 py-2 font-semibold text-white hover:bg-[#0062b5] whitespace-nowrap cursor-pointer"
          >
            {tx(lang, 'Mark', 'درج کریں')}
          </button>
        </div>
      </form>

      {/* Register Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
            <tr>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Date', 'تاریخ')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Employee', 'ملازم')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Source', 'ذریعہ')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Sign-In / Out', 'آمد و رخصت')}</th>
              <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Worked', 'کل وقت')}</th>
              <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Late / OT', 'تاخیر / اوور ٹائم')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Status', 'کیفیت')}</th>
              {capabilities.attendanceCorrections && (
                <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Correction', 'تصحیح')}</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {attendance.map((rec) => (
              <tr key={rec.id} className="hover:bg-[#f4f7fb]/60">
                <td className="px-4 py-3 font-mono tabular-nums">{rec.date}</td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#072f5e]">{rec.employeeName}</div>
                  <div className="font-mono text-[11px] text-slate-500">{rec.employeeId} · {rec.branch}</div>
                </td>
                <td className="px-4 py-3 text-slate-600">{translateSource(rec.source, lang)}</td>
                <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                  {rec.signIn || '--'} → {rec.signOut || '--'}
                </td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">
                  {formatMinutesAsHours(rec.workingMinutes)}
                </td>
                <td className="px-4 py-3 text-end font-mono tabular-nums">
                  <span className={rec.lateMinutes > 0 ? 'text-amber-600 font-semibold' : 'text-slate-400'}>
                    {rec.lateMinutes}m
                  </span>
                  {' / '}
                  <span className={rec.overtimeMinutes > 0 ? 'text-[#2e9e6b] font-semibold' : 'text-slate-400'}>
                    {rec.overtimeMinutes}m
                  </span>
                </td>
                <td className="px-4 py-3 font-semibold">
                  <span
                    className={
                      rec.status === 'Present'
                        ? 'text-[#2e9e6b]'
                        : rec.status === 'Late'
                        ? 'text-amber-600'
                        : 'text-red-600'
                    }
                  >
                    {translateStatus(rec.status, lang)}
                  </span>
                </td>
                {capabilities.attendanceCorrections && (
                  <td className="px-4 py-3 text-end">
                    <button
                      type="button"
                      onClick={() => {
                        setCorrectionError(null);
                        setCorrecting(rec);
                        setNewIn(rec.signIn || '09:00');
                        setNewOut(rec.signOut || '17:00');
                        setReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>{tx(lang, 'Correct', 'درست کریں')}</span>
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {capabilities.attendanceCorrections && corrections.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#072f5e]">
            {tx(lang, 'Attendance Correction Audit Trail', 'حاضری کی تصحیح کا آڈٹ ریکارڈ')}
          </h3>
          <div className="divide-y divide-slate-100 text-xs">
            {corrections.map((c) => (
              <div key={c.id} className="flex flex-wrap justify-between gap-2 py-2">
                <div>
                  <span className="font-semibold text-[#072f5e]">{c.employeeName}</span> ({c.date}) —{' '}
                  <span className="font-mono">{c.oldSignIn || '--'}-{c.oldSignOut || '--'}</span> →{' '}
                  <span className="font-mono font-semibold text-[#0077d9]">{c.newSignIn || '--'}-{c.newSignOut || '--'}</span>
                </div>
                <div className="text-slate-500">
                  {tx(lang, 'Reason:', 'وجہ:')} {c.reason} · {tx(lang, 'By', 'از')} {c.correctedBy}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {correcting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleCorrectionSubmit} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="text-base font-bold text-[#072f5e]">
              {tx(lang, 'Correct Attendance', 'حاضری کی تصحیح')} · {correcting.employeeName} ({correcting.date})
            </h3>
            {correctionError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {correctionError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'New Sign-In', 'نیا وقتِ آمد')}</label>
                <input type="time" value={newIn} onChange={(e) => setNewIn(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'New Sign-Out', 'نیا وقتِ رخصت')}</label>
                <input type="time" value={newOut} onChange={(e) => setNewOut(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
            </div>
            <div className="text-xs">
              <label className="block font-semibold mb-1">{tx(lang, 'Audit Reason (Mandatory)', 'تصحیح کی وجہ (لازمی)')}</label>
              <input
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={tx(lang, 'Biometric finger mismatch / Approved field duty', 'بایومیٹرک خرابی / منظور شدہ فیلڈ ڈیوٹی')}
                className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrecting(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tx(lang, 'Cancel', 'منسوخ کریں')}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {tx(lang, 'Save Correction', 'تصحیح محفوظ کریں')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const LeavesModule: React.FC<{
  tenant?: TenantConfig;
  employees: Employee[];
  leaves: LeaveRequest[];
  lang: Language;
  onRefresh: () => Promise<void>;
}> = ({ tenant, employees, leaves, lang, onRefresh }) => {
  const today = getLocalTodayDate();
  const [showAdd, setShowAdd] = useState(false);
  const [empId, setEmpId] = useState(employees[0]?.employeeId || '');
  const [leaveType, setLeaveType] = useState<LeaveRequest['leaveType']>('Casual');
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [reason, setReason] = useState('');
  const [approveImmediately, setApproveImmediately] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (employees.length > 0 && !employees.some((e) => e.employeeId === empId)) {
      setEmpId(employees[0].employeeId);
    }
  }, [employees, empId]);

  const handleDecision = async (id: string, status: 'Approved' | 'Rejected') => {
    setNotice(null);
    try {
      await apiRequest(`/api/leaves/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      setNotice({
        type: 'success',
        text: tx(lang, `Leave marked as ${status}.`, `رخصت کی کیفیت "${translateStatus(status, lang)}" کر دی گئی۔`),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not update leave status.', 'رخصت کی کیفیت تبدیل نہیں ہو سکی۔'),
      });
    }
  };

  const handleDeleteLeave = async (id: string) => {
    setNotice(null);
    try {
      await apiRequest(`/api/leaves/${id}`, { method: 'DELETE' });
      setNotice({ type: 'success', text: tx(lang, 'Leave request deleted.', 'رخصت کی درخواست حذف کر دی گئی۔') });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not delete leave.', 'رخصت حذف نہیں ہو سکی۔'),
      });
    }
  };

  const handleCreateLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!empId) {
      setNotice({ type: 'error', text: tx(lang, 'Select an employee first.', 'پہلے کسی ملازم کو منتخب کریں۔') });
      return;
    }
    if (toDate < fromDate) {
      setNotice({
        type: 'error',
        text: tx(lang, 'To Date cannot be earlier than From Date.', 'آخری تاریخ ابتدائی تاریخ سے پہلے نہیں ہو سکتی۔'),
      });
      return;
    }
    try {
      await apiRequest('/api/leaves', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: empId,
          leaveType,
          fromDate,
          toDate,
          reason,
          status: approveImmediately ? 'Approved' : 'Pending',
        }),
      });
      setReason('');
      setShowAdd(false);
      setNotice({ type: 'success', text: tx(lang, 'Leave record added.', 'رخصت کا اندراج مکمل ہو گیا۔') });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not add leave record.', 'رخصت کا اندراج نہیں ہو سکا۔'),
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">
            {tx(lang, 'Leave Management & Approvals', 'رخصت مینجمنٹ اور منظوری')}
          </h2>
          <p className="text-sm text-slate-500">
            {tx(
              lang,
              'Approved paid leaves automatically sync with monthly payroll attendance calculations.',
              'منظور شدہ رخصتیں خودکار طور پر ماہانہ پے رول حساب میں شامل ہو جاتی ہیں۔'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>{tx(lang, 'Record Staff Leave', 'عملے کی رخصت درج کریں')}</span>
        </button>
      </div>

      {tenant?.leavePolicy && (
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 font-semibold text-[#072f5e]">
            <span>
              {tx(lang, 'Active Leave Policy:', 'موجودہ رخصت پالیسی:')}
            </span>
            <span className="rounded bg-[#eef4fc] px-2 py-1 text-[#0077d9]">
              {tx(lang, 'Casual', 'اتفاقیہ')}: {tenant.leavePolicy.casualLeavesPerYear}/{tx(lang, 'yr', 'سال')}
            </span>
            <span className="rounded bg-[#eef4fc] px-2 py-1 text-[#0077d9]">
              {tx(lang, 'Sick', 'بیماری')}: {tenant.leavePolicy.sickLeavesPerYear}/{tx(lang, 'yr', 'سال')}
            </span>
            <span className="rounded bg-[#eef4fc] px-2 py-1 text-[#0077d9]">
              {tx(lang, 'Earned', 'استحقاقی')}: {tenant.leavePolicy.earnedLeavesPerYear}/{tx(lang, 'yr', 'سال')}
            </span>
            <span className="text-slate-500">
              {tx(lang, 'Max Days:', 'حد:')}{' '}
              <strong className="font-mono">{tenant.leavePolicy.maxConsecutiveDays}</strong> ·{' '}
              {tx(lang, 'Notice:', 'پیشگی اطلاع:')}{' '}
              <strong className="font-mono">{tenant.leavePolicy.noticeDaysRequired}d</strong>
            </span>
          </div>
          <div className="text-slate-500 truncate max-w-xl">{tenant.leavePolicy.policyNotes}</div>
        </div>
      )}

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

      {showAdd && (
        <form
          onSubmit={handleCreateLeave}
          className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4 text-xs"
        >
          <div className="sm:col-span-2">
            <label className="block font-semibold mb-1">{tx(lang, 'Employee', 'ملازم')}</label>
            <select
              value={empId}
              onChange={(e) => setEmpId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
            >
              {employees.map((e) => (
                <option key={e.id} value={e.employeeId}>{e.employeeId} — {e.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">{tx(lang, 'Leave Type', 'رخصت کی قسم')}</label>
            <select
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveRequest['leaveType'])}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
            >
              <option value="Casual">{translateLeaveType('Casual', lang)}</option>
              <option value="Sick">{translateLeaveType('Sick', lang)}</option>
              <option value="Earned">{translateLeaveType('Earned', lang)}</option>
              <option value="Unpaid">{translateLeaveType('Unpaid', lang)}</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold mb-1">{tx(lang, 'From', 'از تاریخ')}</label>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-2 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold mb-1">{tx(lang, 'To', 'تا تاریخ')}</label>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-2 py-2 font-mono" />
            </div>
          </div>
          <div className="sm:col-span-3">
            <label className="block font-semibold mb-1">{tx(lang, 'Reason', 'وجہ')}</label>
            <input
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={tx(lang, 'Medical / Family emergency / Official permission', 'طبی / گھریلو ضرورت / سرکاری اجازت')}
              className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
            />
          </div>
          <div className="flex items-end justify-between gap-2">
            <label className="flex items-center gap-1.5 font-semibold text-[#072f5e] pb-2">
              <input
                type="checkbox"
                checked={approveImmediately}
                onChange={(e) => setApproveImmediately(e.target.checked)}
              />
              <span>{tx(lang, 'Approve now', 'فوری منظور')}</span>
            </label>
            <button type="submit" className="rounded-lg bg-[#0077d9] px-4 py-2 font-semibold text-white cursor-pointer">
              {tx(lang, 'Save', 'محفوظ کریں')}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
            <tr>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Employee', 'ملازم')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Type', 'قسم')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Dates & Days', 'تواریخ اور دن')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Reason', 'وجہ')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Status', 'کیفیت')}</th>
              <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Decision', 'فیصلہ')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {leaves.map((lv) => (
              <tr key={lv.id} className="hover:bg-[#f4f7fb]/60">
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#072f5e]">{lv.employeeName}</div>
                  <div className="font-mono text-[11px] text-slate-500">{lv.employeeId} · {lv.department}</div>
                </td>
                <td className="px-4 py-3 font-medium">{translateLeaveType(lv.leaveType, lang)}</td>
                <td className="px-4 py-3 font-mono tabular-nums">
                  {lv.fromDate} → {lv.toDate} ({lv.days}d)
                </td>
                <td className="px-4 py-3 text-slate-600">{lv.reason}</td>
                <td className="px-4 py-3 font-semibold">
                  <span
                    className={
                      lv.status === 'Approved'
                        ? 'text-[#2e9e6b]'
                        : lv.status === 'Rejected'
                        ? 'text-red-600'
                        : 'text-amber-600'
                    }
                  >
                    {translateStatus(lv.status, lang)}
                  </span>
                </td>
                <td className="px-4 py-3 text-end">
                  <div className="inline-flex items-center gap-1.5">
                    {lv.status === 'Pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecision(lv.id, 'Approved')}
                          className="inline-flex items-center gap-1 rounded bg-[#2e9e6b] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          <Check className="h-3 w-3" />
                          <span>{tx(lang, 'Approve', 'منظور')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(lv.id, 'Rejected')}
                          className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                          <span>{tx(lang, 'Reject', 'مسترد')}</span>
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-400">
                        {tx(lang, 'By', 'از')} {lv.reviewedBy || 'admin'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteLeave(lv.id)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      title={tx(lang, 'Delete', 'حذف کریں')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const WorkReportsModule: React.FC<{ workReports: WorkReport[]; lang: Language }> = ({
  workReports,
  lang,
}) => (
  <div className="space-y-6">
    <div>
      <h2 className="text-xl font-bold text-[#072f5e]">
        {tx(lang, 'Daily Faculty & Staff Work Reports', 'روزانہ اساتذہ اور عملے کی کارکردگی رپورٹس')}
      </h2>
      <p className="text-sm text-slate-500">
        {tx(
          lang,
          'Submitted directly from the Employee Self-Service Portal on the Premium Plan.',
          'پریمیم پلان پر ملازمین کے سیلف سروس پورٹل سے براہ راست جمع شدہ رپورٹس۔'
        )}
      </p>
    </div>
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {workReports.map((wr) => (
        <div key={wr.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[#072f5e]">{wr.employeeName} ({wr.employeeId})</span>
            <span className="font-mono text-slate-500 tabular-nums">{wr.date} · {wr.hoursSpent}h</span>
          </div>
          <div className="text-xs font-medium text-[#0077d9]">{wr.department}</div>
          <p className="text-sm text-slate-700">{wr.summary}</p>
          <div className="border-t border-slate-100 pt-2 text-xs text-slate-500">
            {tx(lang, 'Tasks:', 'مکمل کام:')} {wr.tasksCompleted}
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const SecurityAuditModule: React.FC<{ logs: SecurityAuditLog[]; lang: Language }> = ({
  logs,
  lang,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'All' | SecurityAuditLog['severity']>('All');
  const filtered = logs.filter((l) => severityFilter === 'All' || l.severity === severityFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">
            {tx(lang, 'Immutable Security Audit Log', 'سیکیورٹی آڈٹ لاگ')}
          </h2>
          <p className="text-sm text-slate-500">
            {tx(
              lang,
              'Tracks logins, 5-attempt brute-force lockouts, SaaS license changes, biometric syncs, and payroll approvals.',
              'لاگ ان، غلط پاس ورڈ لاک آؤٹ، پلان کی تبدیلیاں، بایومیٹرک سنک اور پے رول منظوری کا مکمل ریکارڈ۔'
            )}
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {(['All', 'Info', 'Warning', 'Critical'] as const).map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                severityFilter === sev ? 'bg-[#072f5e] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {sev === 'All' ? tx(lang, 'All', 'تمام') : translateSeverity(sev, lang)}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
            <tr>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Timestamp (UTC)', 'وقت')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Actor & Role', 'صارف اور رول')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Action & Module', 'کارروائی اور ماڈیول')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'IP', 'آئی پی')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Severity', 'اہمیت')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Details', 'تفصیلات')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((log) => (
              <tr key={log.id} className="hover:bg-[#f4f7fb]/60">
                <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-slate-500">
                  {log.timestamp.replace('T', ' ').slice(0, 19)}
                </td>
                <td className="px-4 py-2.5">
                  <span className="font-mono font-semibold text-[#072f5e]">{log.actor}</span>{' '}
                  <span className="text-slate-400">({translateRole(log.role, lang)})</span>
                </td>
                <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-[#0077d9]">
                  {log.action} · {log.module}
                </td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{log.ipAddress}</td>
                <td className="px-4 py-2.5 font-semibold">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      log.severity === 'Critical'
                        ? 'text-red-600'
                        : log.severity === 'Warning'
                        ? 'text-amber-600'
                        : 'text-[#2e9e6b]'
                    }`}
                  >
                    {log.severity === 'Critical' && <ShieldAlert className="h-3.5 w-3.5" />}
                    <span>{translateSeverity(log.severity, lang)}</span>
                  </span>
                </td>
                <td className="px-4 py-2.5 text-slate-600">{log.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
