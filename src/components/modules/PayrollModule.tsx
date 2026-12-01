import React, { useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import type {
  Employee,
  PayrollLineItem,
  PayrollRun,
  TenantConfig,
} from '../../types/erp';
import type { PlanCapabilities } from '../../utils/planMatrix';
import { apiRequest } from '../../utils/api';
import { formatCurrencyINR, sanitizeCsvCell } from '../../utils/security';
import { PayslipModal } from '../PayslipModal';

interface PayrollModuleProps {
  tenant: TenantConfig;
  capabilities: PlanCapabilities;
  employees: Employee[];
  payrollRuns: PayrollRun[];
  onRefresh: () => Promise<void>;
}

export const PayrollModule: React.FC<PayrollModuleProps> = ({
  tenant,
  capabilities,
  employees,
  payrollRuns,
  onRefresh,
}) => {
  const defaultMonth = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const [selectedMonth, setSelectedMonth] = useState(
    payrollRuns[0]?.month || defaultMonth
  );
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<{
    employeeId: string;
    bonusAllowance: number;
    advanceLoanDeduction: number;
  } | null>(null);
  const [previewItem, setPreviewItem] = useState<PayrollLineItem | null>(null);

  const activeRun = payrollRuns.find((r) => r.month === selectedMonth);

  const handleCalculatePayroll = async () => {
    setLoading(true);
    setNotice(null);
    try {
      await apiRequest('/api/payroll/generate', {
        method: 'POST',
        body: JSON.stringify({ month: selectedMonth, academicYear }),
      });
      setNotice(`Payroll calculated cleanly for ${selectedMonth}.`);
      await onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not calculate payroll.');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (status: PayrollRun['status']) => {
    if (!activeRun) return;
    setLoading(true);
    try {
      await apiRequest(`/api/payroll/${activeRun.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      setNotice(`Payroll run ${activeRun.month} marked as ${status}.`);
      await onRefresh();
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAdjustment = async () => {
    if (!activeRun || !editingItem) return;
    await apiRequest(`/api/payroll/${activeRun.id}/item`, {
      method: 'PUT',
      body: JSON.stringify(editingItem),
    });
    setEditingItem(null);
    await onRefresh();
  };

  const handleDownloadBankSheet = () => {
    if (!activeRun) return;
    const headers = [
      'Employee_ID',
      'Employee_Name',
      'Bank_Name',
      'Account_No',
      'IFSC',
      'Net_Payable_INR',
      'Month',
      'Academic_Year',
    ];
    const rows = activeRun.items.map((i) =>
      [
        i.employeeId,
        i.employeeName,
        i.bankName,
        i.accountNo,
        i.ifsc,
        i.netPayable,
        activeRun.month,
        activeRun.academicYear,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bank_Transfer_Sheet_${activeRun.month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleWhatsApp = (item: PayrollLineItem) => {
    const emp = employees.find((e) => e.employeeId === item.employeeId);
    const cleanPhone = (emp?.phone || '').replace(/\D/g, '');
    const target = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const msg = `Assalamu Alaikum ${item.employeeName}, your ${activeRun?.month} salary of ${formatCurrencyINR(
      item.netPayable
    )} has been processed by ${tenant.institutionName} (${tenant.brand} StaffPay).`;
    window.open(`https://wa.me/${target}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">
            Monthly Payroll Engine & Statutory Compliance
          </h2>
          <p className="text-sm text-slate-500">
            {capabilities.indianStatutoryPayroll
              ? 'Indian Statutory Rules Active: PF 12% · ESIC 0.75% · Professional Tax · TDS · Bank Transfer Sheet'
              : 'Basic / Standard Salary Sheet & Payslip Engine (Upgrade to Advance for PF/ESIC/PT/TDS)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={academicYear}
            onChange={(e) => setAcademicYear(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#072f5e]"
          >
            <option value="2026-2027">AY 2026-2027</option>
            <option value="2025-2026">AY 2025-2026</option>
          </select>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-semibold text-[#072f5e]"
          />
          <button
            type="button"
            disabled={loading || activeRun?.status === 'Approved'}
            onClick={handleCalculatePayroll}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Calculator className="h-4 w-4" />
            <span>{activeRun ? 'Recalculate Payroll' : 'Generate Payroll Run'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* Existing Months Quick Tabs */}
      {payrollRuns.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Saved Runs:</span>
          {payrollRuns.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedMonth(r.month)}
              className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                r.month === selectedMonth
                  ? 'border-[#0077d9] bg-[#eef4fc] text-[#0077d9]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {r.month} · {r.status}
            </button>
          ))}
        </div>
      )}

      {!activeRun ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
          <FileSpreadsheet className="mx-auto h-10 w-10 text-[#0077d9]" />
          <h3 className="text-base font-bold text-[#072f5e]">
            No Payroll Run Generated for {selectedMonth}
          </h3>
          <p className="mx-auto max-w-md text-xs text-slate-500">
            Click &ldquo;Generate Payroll Run&rdquo; to pull attendance, late minutes, overtime, approved leaves, and statutory PF/ESIC/PT/TDS deductions for all active staff.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary KPI Bar & Workflow */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Gross Payroll</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#072f5e]">
                {formatCurrencyINR(activeRun.totalGross)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Total Deductions & Statutory</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-red-600">
                {formatCurrencyINR(activeRun.totalDeductions)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Net Bank Disbursement</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#2e9e6b]">
                {formatCurrencyINR(activeRun.totalNetPayable)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">Run Status</span>
                <span className="font-bold text-[#0077d9]">{activeRun.status}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeRun.status === 'Draft' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange('Reviewed')}
                    className="flex-1 rounded-lg bg-[#18a4d9] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#148bb8] cursor-pointer"
                  >
                    Mark Reviewed
                  </button>
                )}
                {activeRun.status !== 'Approved' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange('Approved')}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#2e9e6b] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#248257] cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Approve</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadBankSheet}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Bank CSV</span>
                </button>
              </div>
            </div>
          </div>

          {/* Payroll Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Employee</th>
                  <th className="px-4 py-3 font-semibold text-right">Days (P/L/A)</th>
                  <th className="px-4 py-3 font-semibold text-right">Earned + OT + Bonus</th>
                  <th className="px-4 py-3 font-semibold text-right">Late Fine / Adv</th>
                  {capabilities.indianStatutoryPayroll && (
                    <>
                      <th className="px-4 py-3 font-semibold text-right">PF 12%</th>
                      <th className="px-4 py-3 font-semibold text-right">ESIC 0.75%</th>
                      <th className="px-4 py-3 font-semibold text-right">PT + TDS</th>
                    </>
                  )}
                  <th className="px-4 py-3 font-semibold text-right">Net Payable</th>
                  <th className="px-4 py-3 font-semibold text-right">Payslip & Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeRun.items.map((item) => {
                  const isEditing = editingItem?.employeeId === item.employeeId;
                  return (
                    <tr key={item.employeeId} className="hover:bg-[#f4f7fb]/60">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#072f5e]">{item.employeeName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {item.employeeId} · {item.department}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {item.presentDays} / {item.leaveDays} / {item.absentDays}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <div className="font-semibold text-[#072f5e]">
                          {formatCurrencyINR(item.grossEarnings)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          OT {formatCurrencyINR(item.overtimePay)} · Bonus{' '}
                          {isEditing ? (
                            <input
                              type="number"
                              value={editingItem.bonusAllowance}
                              onChange={(e) =>
                                setEditingItem({
                                  ...editingItem,
                                  bonusAllowance: Number(e.target.value),
                                })
                              }
                              className="w-16 rounded border border-[#0077d9] bg-white px-1 py-0.5 text-right"
                            />
                          ) : (
                            formatCurrencyINR(item.bonusAllowance)
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <div>{formatCurrencyINR(item.lateFineDeduction)}</div>
                        <div className="text-[11px] text-slate-500">
                          Adv{' '}
                          {isEditing ? (
                            <input
                              type="number"
                              value={editingItem.advanceLoanDeduction}
                              onChange={(e) =>
                                setEditingItem({
                                  ...editingItem,
                                  advanceLoanDeduction: Number(e.target.value),
                                })
                              }
                              className="w-16 rounded border border-[#0077d9] bg-white px-1 py-0.5 text-right"
                            />
                          ) : (
                            formatCurrencyINR(item.advanceLoanDeduction)
                          )}
                        </div>
                      </td>
                      {capabilities.indianStatutoryPayroll && (
                        <>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatCurrencyINR(item.pfDeduction)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatCurrencyINR(item.esicDeduction)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatCurrencyINR(item.professionalTax + item.tdsDeduction)}
                          </td>
                        </>
                      )}
                      <td className="px-4 py-3 text-right font-mono text-sm font-bold tabular-nums text-[#2e9e6b]">
                        {formatCurrencyINR(item.netPayable)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {activeRun.status !== 'Approved' &&
                            (isEditing ? (
                              <button
                                type="button"
                                onClick={handleSaveAdjustment}
                                className="inline-flex items-center gap-1 rounded bg-[#2e9e6b] px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Save</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingItem({
                                    employeeId: item.employeeId,
                                    bonusAllowance: item.bonusAllowance,
                                    advanceLoanDeduction: item.advanceLoanDeduction,
                                  })
                                }
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                Adjust
                              </button>
                            ))}
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="inline-flex items-center gap-1 rounded bg-[#0077d9] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
                          >
                            <Printer className="h-3 w-3" />
                            <span>Payslip</span>
                          </button>
                          {capabilities.whatsappAlerts && (
                            <button
                              type="button"
                              onClick={() => handleWhatsApp(item)}
                              title="Send WhatsApp Summary"
                              className="rounded bg-[#2e9e6b]/10 p-1.5 text-[#2e9e6b] hover:bg-[#2e9e6b] hover:text-white transition-colors cursor-pointer"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {previewItem && activeRun && (
        <PayslipModal
          run={activeRun}
          item={previewItem}
          tenant={tenant}
          phone={employees.find((e) => e.employeeId === previewItem.employeeId)?.phone}
          allowWhatsApp={capabilities.whatsappAlerts}
          onClose={() => setPreviewItem(null)}
        />
      )}
    </div>
  );
};
