import React, { useMemo, useState } from 'react';
import { Download, FileUp, Plus, Search, Trash2, X } from 'lucide-react';
import type { Employee, Shift, TenantConfig } from '../../types/erp';
import type { PlanCapabilities } from '../../utils/planMatrix';
import { apiRequest } from '../../utils/api';
import { formatCurrencyINR, sanitizeCsvCell } from '../../utils/security';

interface EmployeesModuleProps {
  tenant: TenantConfig;
  capabilities: PlanCapabilities;
  employees: Employee[];
  shifts: Shift[];
  onRefresh: () => Promise<void>;
}

const TALEEMPRO_CSV_HEADERS = [
  'Employee_ID',
  'Name',
  'Guardian_Name',
  'Gender',
  'Phone',
  'Email',
  'Department',
  'Designation',
  'Shift',
  'Monthly_Salary',
  'Biometric_ID',
  'Bank_Name',
  'Account_No',
  'IFSC',
  'PAN',
  'UAN',
  'Academic_Year',
];

export const EmployeesModule: React.FC<EmployeesModuleProps> = ({
  tenant,
  capabilities,
  employees,
  shifts,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('All');
  const [showAddModal, setShowAddModal] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    employeeId: `EMP-${1001 + employees.length}`,
    name: '',
    guardianName: '',
    gender: 'Male' as Employee['gender'],
    phone: '',
    email: '',
    department: '',
    designation: '',
    branch: tenant.branches[0] || 'Main Campus',
    shiftId: shifts[0]?.id || 'shift-morning',
    monthlySalary: 30000,
    biometricId: String(101 + employees.length),
    bankName: '',
    accountNo: '',
    ifsc: '',
    pan: '',
    uan: '',
    academicYear: '2026-2027',
  });

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return employees.filter((e) => {
      const matchBranch = branchFilter === 'All' || e.branch === branchFilter;
      const matchQuery =
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.employeeId.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.biometricId.toLowerCase().includes(q);
      return matchBranch && matchQuery;
    });
  }, [employees, search, branchFilter]);

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await apiRequest('/api/employees', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setShowAddModal(false);
      setNotice(`Added employee ${form.employeeId} (${form.name}).`);
      await onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to create employee.');
    }
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/api/employees/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const handleDownloadSampleCsv = () => {
    const sampleRow = [
      'EMP-1025',
      'Maulana Yusuf Siddiqui',
      'Hafiz Ibrahim Siddiqui',
      'Male',
      '9849012345',
      'yusuf@taleempro.com',
      'Arabic & Theology',
      'Senior Instructor',
      'MRN-01',
      '34000',
      '125',
      'State Bank of India',
      '30982210455',
      'SBIN0004321',
      'ABCPS4411K',
      '100984512399',
      '2026-2027',
    ];
    const csv = [TALEEMPRO_CSV_HEADERS.join(','), sampleRow.map(sanitizeCsvCell).join(',')].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'TaleemPro_Staff_Import_Template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const rows = employees.map((e) => {
      const shiftCode = shifts.find((s) => s.id === e.shiftId)?.code || 'MRN-01';
      return [
        e.employeeId,
        e.name,
        e.guardianName,
        e.gender,
        e.phone,
        e.email,
        e.department,
        e.designation,
        shiftCode,
        e.monthlySalary,
        e.biometricId,
        e.bankName,
        e.accountNo,
        e.ifsc,
        e.pan,
        e.uan,
        e.academicYear,
      ]
        .map(sanitizeCsvCell)
        .join(',');
    });
    const csv = [TALEEMPRO_CSV_HEADERS.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TaleemPro_Employees_Export_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      try {
        const res = await apiRequest<{ imported: number; updated: number }>(
          '/api/employees/import-csv',
          {
            method: 'POST',
            body: JSON.stringify({ csvText: reader.result }),
          }
        );
        setNotice(`TaleemPro CSV Import complete: ${res.imported} added, ${res.updated} updated.`);
        await onRefresh();
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'CSV import failed.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">Employee & Faculty Directory</h2>
          <p className="text-sm text-slate-500">
            {employees.length} active personnel · Bank, PAN, UAN, Biometric ID & TaleemPro CSV compatibility
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {capabilities.taleemProCsv && (
            <>
              <button
                type="button"
                onClick={handleDownloadSampleCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-[#0077d9]" />
                <span>Sample CSV</span>
              </button>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer whitespace-nowrap">
                <FileUp className="h-3.5 w-3.5 text-[#2e9e6b]" />
                <span>Import CSV</span>
                <input type="file" accept=".csv" onChange={handleImportCsvFile} className="hidden" />
              </label>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-slate-600" />
                <span>Export CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Employee</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute start-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Employee ID, Name, Department, or Biometric ID..."
            className="w-full rounded-lg border border-slate-200 bg-white ps-9 pe-3 py-2 text-sm text-[#072f5e] focus:border-[#0077d9] focus:outline-none"
          />
        </div>
        {capabilities.multiBranchSupport && (
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {['All', ...tenant.branches].map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBranchFilter(b)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  branchFilter === b
                    ? 'bg-[#0077d9] text-white'
                    : 'text-slate-600 hover:bg-[#eef4fc]'
                }`}
              >
                {b}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
            <tr>
              <th className="px-4 py-3 font-semibold">Employee ID / Bio ID</th>
              <th className="px-4 py-3 font-semibold">Name & Guardian</th>
              <th className="px-4 py-3 font-semibold">Department / Branch</th>
              <th className="px-4 py-3 font-semibold">Contact & PIN</th>
              <th className="px-4 py-3 font-semibold">Bank / PAN / UAN</th>
              <th className="px-4 py-3 font-semibold text-right">Monthly Salary</th>
              <th className="px-4 py-3 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((emp) => (
              <tr key={emp.id} className="hover:bg-[#f4f7fb]/60">
                <td className="px-4 py-3 font-mono">
                  <div className="font-bold text-[#072f5e]">{emp.employeeId}</div>
                  <div className="text-[11px] text-[#0077d9]">Bio #{emp.biometricId || '--'}</div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#072f5e]">{emp.name}</div>
                  <div className="text-slate-500">S/D/o {emp.guardianName || '--'} · {emp.designation}</div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-medium">{emp.department}</div>
                  <div className="text-slate-500">
                    {emp.branch} · {shifts.find((s) => s.id === emp.shiftId)?.code || 'MRN'}
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-[11px]">
                  <div>{emp.phone}</div>
                  <div className="text-slate-500">PIN: {emp.portalPin || '1234'}</div>
                </td>
                <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                  <div>{emp.bankName || '--'} · {emp.accountNo || '--'}</div>
                  <div>PAN: {emp.pan || '--'} · UAN: {emp.uan || '--'}</div>
                </td>
                <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#072f5e]">
                  {formatCurrencyINR(emp.monthlySalary)}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleDelete(emp.id)}
                    className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    title="Delete Employee"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <form
            onSubmit={handleAddEmployee}
            className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#072f5e]">Add New Faculty / Staff Member</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Employee ID</label>
                <input required value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Full Name</label>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Guardian Name</label>
                <input value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Mobile Phone</label>
                <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Biometric Machine ID</label>
                <input value={form.biometricId} onChange={(e) => setForm({ ...form, biometricId: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Department</label>
                <input required value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Designation</label>
                <input required value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Monthly Salary (INR)</label>
                <input type="number" required value={form.monthlySalary} onChange={(e) => setForm({ ...form, monthlySalary: Number(e.target.value) })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Branch</label>
                <select value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2">
                  {tenant.branches.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Shift</label>
                <select value={form.shiftId} onChange={(e) => setForm({ ...form, shiftId: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2">
                  {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Bank Name</label>
                <input value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Account No</label>
                <input value={form.accountNo} onChange={(e) => setForm({ ...form, accountNo: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">IFSC</label>
                <input value={form.ifsc} onChange={(e) => setForm({ ...form, ifsc: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">PAN / UAN</label>
                <input placeholder="PAN" value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddModal(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#0077d9] px-5 py-2 text-xs font-semibold text-white cursor-pointer">
                Save Employee
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
