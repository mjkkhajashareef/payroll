import React, { useMemo, useState } from 'react';
import { Download, Edit3, FileUp, Plus, Search, Trash2, X } from 'lucide-react';
import { translateGender, translateStatus, tx, type Language } from '../../i18n/translations';
import type { Employee, Shift, TenantConfig } from '../../types/erp';
import type { PlanCapabilities } from '../../utils/planMatrix';
import { apiRequest } from '../../utils/api';
import { formatCurrencyINR, getLocalTodayDate, sanitizeCsvCell } from '../../utils/security';

interface EmployeesModuleProps {
  tenant: TenantConfig;
  capabilities: PlanCapabilities;
  employees: Employee[];
  shifts: Shift[];
  lang: Language;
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
  lang,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('All');
  const [showModal, setShowModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const emptyForm = () => ({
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
    status: 'Active' as Employee['status'],
    portalPin: '',
  });

  const [form, setForm] = useState(emptyForm);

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

  const openAddModal = () => {
    setModalError(null);
    setEditingEmployee(null);
    setForm(emptyForm());
    setShowModal(true);
  };

  const openEditModal = (emp: Employee) => {
    setModalError(null);
    setEditingEmployee(emp);
    setForm({
      employeeId: emp.employeeId,
      name: emp.name,
      guardianName: emp.guardianName || '',
      gender: emp.gender || 'Male',
      phone: emp.phone || '',
      email: emp.email || '',
      department: emp.department || '',
      designation: emp.designation || '',
      branch: emp.branch || tenant.branches[0] || 'Main Campus',
      shiftId: emp.shiftId || shifts[0]?.id || '',
      monthlySalary: emp.monthlySalary,
      biometricId: emp.biometricId || '',
      bankName: emp.bankName || '',
      accountNo: emp.accountNo || '',
      ifsc: emp.ifsc || '',
      pan: emp.pan || '',
      uan: emp.uan || '',
      academicYear: emp.academicYear || '2026-2027',
      status: emp.status || 'Active',
      portalPin: emp.portalPin || '',
    });
    setShowModal(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setModalError(null);
    try {
      if (editingEmployee) {
        await apiRequest(`/api/employees/${editingEmployee.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        setNotice({
          type: 'success',
          text: tx(
            lang,
            `Updated employee ${form.employeeId} (${form.name}).`,
            `ملازم ${form.employeeId} (${form.name}) کی تفصیلات اپ ڈیٹ ہو گئیں۔`
          ),
        });
      } else {
        await apiRequest('/api/employees', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setNotice({
          type: 'success',
          text: tx(
            lang,
            `Added employee ${form.employeeId} (${form.name}).`,
            `نیا ملازم ${form.employeeId} (${form.name}) شامل کر دیا گیا۔`
          ),
        });
      }
      setShowModal(false);
      setEditingEmployee(null);
      await onRefresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : tx(lang, 'Failed to save employee.', 'ملازم محفوظ نہیں ہو سکا۔'));
    }
  };

  const handleDelete = async (id: string) => {
    setNotice(null);
    try {
      await apiRequest(`/api/employees/${id}`, { method: 'DELETE' });
      setNotice({ type: 'success', text: tx(lang, 'Employee deleted.', 'ملازم کا ریکارڈ حذف کر دیا گیا۔') });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not delete employee.', 'ملازم حذف نہیں ہو سکا۔'),
      });
    }
  };

  const handleDownloadSampleCsv = () => {
    const sampleRow = [
      'EMP-1025',
      'Maulana Yusuf Siddiqui',
      'Hafiz Ibrahim Siddiqui',
      'Male',
      '9849012345',
      'yusuf@technoevident.tech',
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
    a.download = `TaleemPro_Employees_Export_${getLocalTodayDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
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
        setNotice({
          type: 'success',
          text: tx(
            lang,
            `TaleemPro CSV Import complete: ${res.imported} added, ${res.updated} updated.`,
            `سی ایس وی درآمد مکمل: ${res.imported} نئے شامل، ${res.updated} اپ ڈیٹ ہوئے۔`
          ),
        });
        await onRefresh();
      } catch (err) {
        setNotice({
          type: 'error',
          text: err instanceof Error ? err.message : tx(lang, 'CSV import failed.', 'سی ایس وی درآمد ناکام رہی۔'),
        });
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">
            {tx(lang, 'Employee & Faculty Directory', 'ملازمین اور اساتذہ کی ڈائریکٹری')}
          </h2>
          <p className="text-sm text-slate-500">
            {employees.length}{' '}
            {tx(
              lang,
              'active personnel · Bank, PAN, UAN, Biometric ID & TaleemPro CSV compatibility',
              'ملازمین · بینک، PAN، UAN، بایومیٹرک آئی ڈی اور تعلیم پرو CSV سہولت'
            )}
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
                <span>{tx(lang, 'Sample CSV', 'نمونہ سی ایس وی')}</span>
              </button>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer whitespace-nowrap">
                <FileUp className="h-3.5 w-3.5 text-[#2e9e6b]" />
                <span>{tx(lang, 'Import CSV', 'سی ایس وی درآمد')}</span>
                <input type="file" accept=".csv" onChange={handleImportCsvFile} className="hidden" />
              </label>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-slate-600" />
                <span>{tx(lang, 'Export CSV', 'سی ایس وی برآمد')}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{tx(lang, 'Add Employee', 'نیا ملازم شامل کریں')}</span>
          </button>
        </div>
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

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute start-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tx(
              lang,
              'Search by Employee ID, Name, Department, or Biometric ID...',
              'ملازم آئی ڈی، نام، شعبہ یا بایومیٹرک آئی ڈی سے تلاش کریں...'
            )}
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
                {b === 'All' ? tx(lang, 'All', 'تمام') : b}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
            <tr>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Employee ID / Bio ID', 'آئی ڈی / بایومیٹرک')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Name & Guardian', 'نام اور سرپرست')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Department / Branch', 'شعبہ اور برانچ')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Contact & PIN', 'رابطہ اور پن')}</th>
              <th className="px-4 py-3 font-semibold">{tx(lang, 'Bank / PAN / UAN', 'بینک / PAN / UAN')}</th>
              <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Monthly Salary', 'ماہانہ تنخواہ')}</th>
              <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Action', 'اقدامات')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((emp) => (
              <tr key={emp.id} className="hover:bg-[#f4f7fb]/60">
                <td className="px-4 py-3 font-mono">
                  <div className="font-bold text-[#072f5e]">{emp.employeeId}</div>
                  <div className="text-[11px] text-[#0077d9]">Bio #{emp.biometricId || '--'}</div>
                  <div className={`text-[10px] font-semibold ${emp.status === 'Active' ? 'text-[#2e9e6b]' : 'text-red-500'}`}>
                    {translateStatus(emp.status, lang)}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#072f5e]">{emp.name}</div>
                  <div className="text-slate-500">
                    {emp.guardianName || '--'} · {emp.designation} · {translateGender(emp.gender, lang)}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-medium">{emp.department}</div>
                  <div className="text-slate-500">
                    {emp.branch} · {shifts.find((s) => s.id === emp.shiftId)?.code || 'MRN'}
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-[11px]">
                  <div>{emp.phone}</div>
                  <div className="text-slate-500">
                    PIN: {emp.portalPin || emp.phone?.replace(/\D/g, '').slice(-4) || '1234'}
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                  <div>{emp.bankName || '--'} · {emp.accountNo || '--'}</div>
                  <div>PAN: {emp.pan || '--'} · UAN: {emp.uan || '--'}</div>
                </td>
                <td className="px-4 py-3 text-end font-mono font-bold tabular-nums text-[#072f5e]">
                  {formatCurrencyINR(emp.monthlySalary)}
                </td>
                <td className="px-4 py-3 text-end">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(emp)}
                      className="rounded p-1.5 text-slate-500 hover:bg-[#eef4fc] hover:text-[#0077d9] cursor-pointer"
                      title={tx(lang, 'Edit Employee', 'ترمیم کریں')}
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(emp.id)}
                      className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      title={tx(lang, 'Delete Employee', 'حذف کریں')}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEmployee}
            className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#072f5e]">
                {editingEmployee
                  ? tx(lang, `Edit Faculty / Staff: ${editingEmployee.employeeId}`, `ملازم کی ترمیم: ${editingEmployee.employeeId}`)
                  : tx(lang, 'Add New Faculty / Staff Member', 'نیا ملازم / استاد شامل کریں')}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Employee ID', 'ملازم آئی ڈی')}</label>
                <input
                  required
                  readOnly={Boolean(editingEmployee)}
                  value={form.employeeId}
                  onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                  className={`w-full rounded-lg border border-slate-200 px-3 py-2 font-mono ${
                    editingEmployee ? 'bg-slate-100 text-slate-500' : 'bg-[#eef4fc]'
                  }`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{tx(lang, 'Full Name', 'پورا نام')}</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Guardian Name', 'والد / سرپرست کا نام')}</label>
                <input
                  value={form.guardianName}
                  onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Gender', 'جنس')}</label>
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value as Employee['gender'] })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  <option value="Male">{translateGender('Male', lang)}</option>
                  <option value="Female">{translateGender('Female', lang)}</option>
                  <option value="Other">{translateGender('Other', lang)}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Mobile Phone', 'موبائل نمبر')}</label>
                <input
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Email', 'ای میل')}</label>
                <input
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Biometric Machine ID', 'بایومیٹرک مشین آئی ڈی')}</label>
                <input
                  value={form.biometricId}
                  onChange={(e) => setForm({ ...form, biometricId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Portal PIN', 'سیلف سروس پن')}</label>
                <input
                  value={form.portalPin}
                  onChange={(e) => setForm({ ...form, portalPin: e.target.value })}
                  placeholder={tx(lang, 'Auto last 4 digits', 'آخری 4 ہندسے')}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Department', 'شعبہ')}</label>
                <input
                  required
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Designation', 'عہدہ')}</label>
                <input
                  required
                  value={form.designation}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Monthly Salary (INR)', 'ماہانہ تنخواہ (₹)')}</label>
                <input
                  type="number"
                  required
                  value={form.monthlySalary}
                  onChange={(e) => setForm({ ...form, monthlySalary: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Branch', 'برانچ')}</label>
                <select
                  value={form.branch}
                  onChange={(e) => setForm({ ...form, branch: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {tenant.branches.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Shift', 'شفٹ')}</label>
                <select
                  value={form.shiftId}
                  onChange={(e) => setForm({ ...form, shiftId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Status', 'کیفیت')}</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as Employee['status'] })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                >
                  <option value="Active">{translateStatus('Active', lang)}</option>
                  <option value="Inactive">{translateStatus('Inactive', lang)}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Bank Name', 'بینک کا نام')}</label>
                <input
                  value={form.bankName}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Account No', 'اکاؤنٹ نمبر')}</label>
                <input
                  value={form.accountNo}
                  onChange={(e) => setForm({ ...form, accountNo: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">IFSC</label>
                <input
                  value={form.ifsc}
                  onChange={(e) => setForm({ ...form, ifsc: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">PAN</label>
                <input
                  value={form.pan}
                  onChange={(e) => setForm({ ...form, pan: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">UAN</label>
                <input
                  value={form.uan}
                  onChange={(e) => setForm({ ...form, uan: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{tx(lang, 'Academic Year', 'تعلیمی سال')}</label>
                <input
                  value={form.academicYear}
                  onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-[#eef4fc] px-3 py-2 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tx(lang, 'Cancel', 'منسوخ کریں')}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0077d9] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {editingEmployee
                  ? tx(lang, 'Update Employee', 'تبدیلیاں محفوظ کریں')
                  : tx(lang, 'Save Employee', 'ملازم محفوظ کریں')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
