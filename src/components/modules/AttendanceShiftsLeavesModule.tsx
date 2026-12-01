import React, { useState } from 'react';
import {
  Check,
  Clock,
  Edit3,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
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
import { formatMinutesAsHours } from '../../utils/security';

export const ShiftsModule: React.FC<{
  tenant: TenantConfig;
  shifts: Shift[];
  onRefresh: () => Promise<void>;
}> = ({ tenant, shifts, onRefresh }) => {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [graceMinutes, setGraceMinutes] = useState(10);
  const [breakMinutes, setBreakMinutes] = useState(30);
  const [branch, setBranch] = useState(tenant.branches[0] || 'Main Campus');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/shifts', {
      method: 'POST',
      body: JSON.stringify({
        name,
        code,
        startTime,
        endTime,
        graceMinutes,
        breakMinutes,
        branch,
      }),
    });
    setName('');
    setCode('');
    setShowAdd(false);
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">Shift Management</h2>
          <p className="text-sm text-slate-500">
            Configure academic & administrative shift timings, grace periods, and break allowances.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>Add Shift</span>
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3 text-xs"
        >
          <div>
            <label className="block font-semibold mb-1">Shift Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Evening Lab Shift" className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Code</label>
            <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="LAB-02" className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Branch</label>
            <select value={branch} onChange={(e) => setBranch(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2">
              {tenant.branches.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Start Time</label>
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
          </div>
          <div>
            <label className="block font-semibold mb-1">End Time</label>
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold mb-1">Grace (min)</label>
              <input type="number" value={graceMinutes} onChange={(e) => setGraceMinutes(Number(e.target.value))} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Break (min)</label>
              <input type="number" value={breakMinutes} onChange={(e) => setBreakMinutes(Number(e.target.value))} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
            </div>
          </div>
          <div className="sm:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600 cursor-pointer">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0077d9] px-4 py-2 font-semibold text-white cursor-pointer">Save Shift</button>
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
              <button
                type="button"
                onClick={async () => {
                  await apiRequest(`/api/shifts/${s.id}`, { method: 'DELETE' });
                  await onRefresh();
                }}
                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 font-mono text-sm font-semibold text-[#072f5e] tabular-nums">
              <Clock className="h-4 w-4 text-[#18a4d9]" />
              <span>{s.startTime} — {s.endTime}</span>
            </div>
            <div className="border-t border-slate-100 pt-3 text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
              <span>{s.branch}</span>
              <span>·</span>
              <span>Grace {s.graceMinutes}m</span>
              <span>·</span>
              <span>Break {s.breakMinutes}m</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const AttendanceModule: React.FC<{
  employees: Employee[];
  attendance: AttendanceRecord[];
  corrections: AttendanceCorrection[];
  capabilities: PlanCapabilities;
  onRefresh: () => Promise<void>;
}> = ({ employees, attendance, corrections, capabilities, onRefresh }) => {
  const today = new Date().toISOString().slice(0, 10);
  const [empId, setEmpId] = useState(employees[0]?.employeeId || '');
  const [date, setDate] = useState(today);
  const [signIn, setSignIn] = useState('08:30');
  const [signOut, setSignOut] = useState('15:30');
  const [status, setStatus] = useState<AttendanceRecord['status']>('Present');
  const [notice, setNotice] = useState<string | null>(null);

  const [correcting, setCorrecting] = useState<AttendanceRecord | null>(null);
  const [newIn, setNewIn] = useState('');
  const [newOut, setNewOut] = useState('');
  const [reason, setReason] = useState('');

  const handleManualLog = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/attendance/manual', {
      method: 'POST',
      body: JSON.stringify({ employeeId: empId, date, signIn, signOut, status }),
    });
    setNotice(`Attendance recorded for ${empId} on ${date}.`);
    await onRefresh();
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correcting) return;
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
    setNotice('Attendance corrected and recorded in immutable Audit Log.');
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#072f5e]">Daily Attendance Register & Audit Corrections</h2>
        <p className="text-sm text-slate-500">
          Combined view of Manual, Biometric USB, Biometric Cloud, and GPS Mobile attendance logs.
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* Manual Attendance Quick Form */}
      <form
        onSubmit={handleManualLog}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-6 items-end text-xs"
      >
        <div className="sm:col-span-2">
          <label className="block font-semibold text-[#072f5e] mb-1">Employee</label>
          <select value={empId} onChange={(e) => setEmpId(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 text-sm">
            {employees.map((e) => (
              <option key={e.id} value={e.employeeId}>{e.employeeId} — {e.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-semibold text-[#072f5e] mb-1">Date</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm" />
        </div>
        <div>
          <label className="block font-semibold text-[#072f5e] mb-1">Sign-In</label>
          <input type="time" value={signIn} onChange={(e) => setSignIn(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm" />
        </div>
        <div>
          <label className="block font-semibold text-[#072f5e] mb-1">Sign-Out</label>
          <input type="time" value={signOut} onChange={(e) => setSignOut(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono text-sm" />
        </div>
        <div className="flex gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value as AttendanceRecord['status'])} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-2 py-2 text-xs">
            <option value="Present">Present</option>
            <option value="Late">Late</option>
            <option value="Half Day">Half Day</option>
            <option value="Absent">Absent</option>
          </select>
          <button type="submit" className="rounded-lg bg-[#0077d9] px-4 py-2 font-semibold text-white hover:bg-[#0062b5] whitespace-nowrap cursor-pointer">
            Mark
          </button>
        </div>
      </form>

      {/* Register Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
            <tr>
              <th className="px-4 py-3 font-semibold">Date</th>
              <th className="px-4 py-3 font-semibold">Employee</th>
              <th className="px-4 py-3 font-semibold">Source</th>
              <th className="px-4 py-3 font-semibold">Sign-In / Out</th>
              <th className="px-4 py-3 font-semibold text-right">Worked</th>
              <th className="px-4 py-3 font-semibold text-right">Late / OT</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              {capabilities.attendanceCorrections && (
                <th className="px-4 py-3 font-semibold text-right">Correction</th>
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
                <td className="px-4 py-3 text-slate-600">{rec.source}</td>
                <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                  {rec.signIn || '--'} → {rec.signOut || '--'}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatMinutesAsHours(rec.workingMinutes)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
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
                    {rec.status}
                  </span>
                </td>
                {capabilities.attendanceCorrections && (
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setCorrecting(rec);
                        setNewIn(rec.signIn || '09:00');
                        setNewOut(rec.signOut || '17:00');
                        setReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Correct</span>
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
          <h3 className="text-sm font-bold text-[#072f5e]">Attendance Correction Audit Trail</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {corrections.map((c) => (
              <div key={c.id} className="flex flex-wrap justify-between gap-2 py-2">
                <div>
                  <span className="font-semibold text-[#072f5e]">{c.employeeName}</span> ({c.date}) —{' '}
                  <span className="font-mono">{c.oldSignIn || '--'}-{c.oldSignOut || '--'}</span> →{' '}
                  <span className="font-mono font-semibold text-[#0077d9]">{c.newSignIn || '--'}-{c.newSignOut || '--'}</span>
                </div>
                <div className="text-slate-500">
                  Reason: {c.reason} · By {c.correctedBy}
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
              Correct Attendance · {correcting.employeeName} ({correcting.date})
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">New Sign-In</label>
                <input type="time" value={newIn} onChange={(e) => setNewIn(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">New Sign-Out</label>
                <input type="time" value={newOut} onChange={(e) => setNewOut(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
            </div>
            <div className="text-xs">
              <label className="block font-semibold mb-1">Audit Reason (Mandatory)</label>
              <input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Biometric finger mismatch / Approved field duty" className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCorrecting(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer">Cancel</button>
              <button type="submit" className="rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white cursor-pointer">Save Correction</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const LeavesModule: React.FC<{
  leaves: LeaveRequest[];
  onRefresh: () => Promise<void>;
}> = ({ leaves, onRefresh }) => {
  const handleDecision = async (id: string, status: 'Approved' | 'Rejected') => {
    await apiRequest(`/api/leaves/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#072f5e]">Leave Management & Approvals</h2>
        <p className="text-sm text-slate-500">
          Approved paid leaves automatically sync with monthly payroll attendance calculations.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
            <tr>
              <th className="px-4 py-3 font-semibold">Employee</th>
              <th className="px-4 py-3 font-semibold">Type</th>
              <th className="px-4 py-3 font-semibold">Dates & Days</th>
              <th className="px-4 py-3 font-semibold">Reason</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {leaves.map((lv) => (
              <tr key={lv.id} className="hover:bg-[#f4f7fb]/60">
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#072f5e]">{lv.employeeName}</div>
                  <div className="font-mono text-[11px] text-slate-500">{lv.employeeId} · {lv.department}</div>
                </td>
                <td className="px-4 py-3 font-medium">{lv.leaveType}</td>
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
                    {lv.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  {lv.status === 'Pending' ? (
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDecision(lv.id, 'Approved')}
                        className="inline-flex items-center gap-1 rounded bg-[#2e9e6b] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        <Check className="h-3 w-3" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(lv.id, 'Rejected')}
                        className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                        <span>Reject</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-slate-400">By {lv.reviewedBy || 'admin'}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const WorkReportsModule: React.FC<{ workReports: WorkReport[] }> = ({ workReports }) => (
  <div className="space-y-6">
    <div>
      <h2 className="text-xl font-bold text-[#072f5e]">Daily Faculty & Staff Work Reports</h2>
      <p className="text-sm text-slate-500">
        Submitted directly from the Employee Self-Service Portal on the Premium Plan.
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
            Tasks: {wr.tasksCompleted}
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const SecurityAuditModule: React.FC<{ logs: SecurityAuditLog[] }> = ({ logs }) => {
  const [severityFilter, setSeverityFilter] = useState<'All' | SecurityAuditLog['severity']>('All');
  const filtered = logs.filter((l) => severityFilter === 'All' || l.severity === severityFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">Immutable Security Audit Log</h2>
          <p className="text-sm text-slate-500">
            Tracks logins, 5-attempt brute-force lockouts, SaaS license changes, biometric syncs, and payroll approvals.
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
              {sev}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
            <tr>
              <th className="px-4 py-3 font-semibold">Timestamp (UTC)</th>
              <th className="px-4 py-3 font-semibold">Actor & Role</th>
              <th className="px-4 py-3 font-semibold">Action & Module</th>
              <th className="px-4 py-3 font-semibold">IP</th>
              <th className="px-4 py-3 font-semibold">Severity</th>
              <th className="px-4 py-3 font-semibold">Details</th>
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
                  <span className="text-slate-400">({log.role})</span>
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
                    <span>{log.severity}</span>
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
