import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Printer,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { translateStatus, tx, type Language } from '../../i18n/translations';
import type {
  Employee,
  PayrollLineItem,
  PayrollRun,
  TenantConfig,
  UserRole,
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
  lang: Language;
  userRole?: UserRole;
  onRefresh: () => Promise<void>;
}

export const PayrollModule: React.FC<PayrollModuleProps> = ({
  tenant,
  capabilities,
  employees,
  payrollRuns,
  lang,
  userRole,
  onRefresh,
}) => {
  const defaultMonth = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const [syncedTenantId, setSyncedTenantId] = useState(tenant.id);
  const [selectedMonth, setSelectedMonth] = useState(
    payrollRuns[0]?.month || defaultMonth
  );
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [editingItem, setEditingItem] = useState<{
    employeeId: string;
    bonusAllowance: number;
    advanceLoanDeduction: number;
  } | null>(null);
  const [previewItem, setPreviewItem] = useState<PayrollLineItem | null>(null);

  useEffect(() => {
    if (syncedTenantId !== tenant.id) {
      setSyncedTenantId(tenant.id);
      setSelectedMonth(payrollRuns[0]?.month || defaultMonth);
      setEditingItem(null);
      setPreviewItem(null);
      setNotice(null);
    }
  }, [tenant.id, syncedTenantId, payrollRuns, defaultMonth]);

  const activeRun = payrollRuns.find((r) => r.month === selectedMonth);
  const canReopen = userRole === 'vendor' || userRole === 'super_admin';

  const handleCalculatePayroll = async () => {
    setLoading(true);
    setNotice(null);
    try {
      await apiRequest('/api/payroll/generate', {
        method: 'POST',
        body: JSON.stringify({ month: selectedMonth, academicYear }),
      });
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Payroll calculated cleanly for ${selectedMonth}.`,
          `${selectedMonth} کا پے رول کامیابی سے تیار کر دیا گیا ہے۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx(lang, 'Could not calculate payroll.', 'پے رول تیار نہیں ہو سکا۔'),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (status: PayrollRun['status']) => {
    if (!activeRun) return;
    setLoading(true);
    setNotice(null);
    try {
      await apiRequest(`/api/payroll/${activeRun.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      setNotice({
        type: 'success',
        text: tx(
          lang,
          `Payroll run ${activeRun.month} marked as ${status}.`,
          `پے رول ${activeRun.month} کی کیفیت "${translateStatus(status, lang)}" کر دی گئی ہے۔`
        ),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx(lang, 'Status update failed.', 'کیفیت تبدیل نہیں ہو سکی۔'),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAdjustment = async () => {
    if (!activeRun || !editingItem) return;
    setNotice(null);
    try {
      await apiRequest(`/api/payroll/${activeRun.id}/item`, {
        method: 'PUT',
        body: JSON.stringify(editingItem),
      });
      setEditingItem(null);
      setNotice({
        type: 'success',
        text: tx(lang, 'Salary adjustment saved.', 'تنخواہ میں ترمیم محفوظ کر دی گئی۔'),
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : tx(lang, 'Could not save adjustment.', 'ترمیم محفوظ نہیں ہو سکی۔'),
      });
    }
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
    const msg =
      lang === 'ur'
        ? `السلام علیکم ${item.employeeName}، آپ کی ${activeRun?.month} کی خالص تنخواہ ${formatCurrencyINR(
            item.netPayable
          )} ادارہ ${tenant.institutionName} (${tenant.brand} StaffPay) کی جانب سے تیار کر دی گئی ہے۔`
        : `Assalamu Alaikum ${item.employeeName}, your ${activeRun?.month} salary of ${formatCurrencyINR(
            item.netPayable
          )} has been processed by ${tenant.institutionName} (${tenant.brand} StaffPay).`;
    window.open(`https://wa.me/${target}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#072f5e]">
            {tx(
              lang,
              'Monthly Payroll Engine & Statutory Compliance',
              'ماہانہ پے رول انجن اور قانونی کٹوتیاں'
            )}
          </h2>
          <p className="text-sm text-slate-500">
            {capabilities.indianStatutoryPayroll
              ? tx(
                  lang,
                  `Indian Statutory Rules Active: PF ${tenant.payrollRules.pfEmployeePercent}% · ESIC ${tenant.payrollRules.esicPercent}% · Professional Tax · TDS · Bank Transfer Sheet`,
                  `قانونی قواعد فعال ہیں: PF ${tenant.payrollRules.pfEmployeePercent}% · ESIC ${tenant.payrollRules.esicPercent}% · پروفیشنل ٹیکس · TDS · بینک ٹرانسفر شیٹ`
                )
              : tx(
                  lang,
                  'Basic / Standard Salary Sheet & Payslip Engine (Upgrade to Advance for PF/ESIC/PT/TDS)',
                  'بنیادی / اسٹینڈرڈ تنخواہ شیٹ اور پے سلپ انجن (PF/ESIC کے لیے ایڈوانس پلان درکار ہے)'
                )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={academicYear}
            onChange={(e) => setAcademicYear(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#072f5e]"
          >
            <option value="2026-2027">{tx(lang, 'AY 2026-2027', 'تعلیمی سال 2026-2027')}</option>
            <option value="2025-2026">{tx(lang, 'AY 2025-2026', 'تعلیمی سال 2025-2026')}</option>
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
            <span>
              {activeRun
                ? tx(lang, 'Recalculate Payroll', 'پے رول دوبارہ حساب کریں')
                : tx(lang, 'Generate Payroll Run', 'پے رول تیار کریں')}
            </span>
          </button>
        </div>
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

      {/* Existing Months Quick Tabs */}
      {payrollRuns.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">
            {tx(lang, 'Saved Runs:', 'محفوظ شدہ ماہ:')}
          </span>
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
              {r.month} · {translateStatus(r.status, lang)}
            </button>
          ))}
        </div>
      )}

      {!activeRun ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
          <FileSpreadsheet className="mx-auto h-10 w-10 text-[#0077d9]" />
          <h3 className="text-base font-bold text-[#072f5e]">
            {tx(
              lang,
              `No Payroll Run Generated for ${selectedMonth}`,
              `${selectedMonth} کے لیے ابھی پے رول تیار نہیں کیا گیا`
            )}
          </h3>
          <p className="mx-auto max-w-md text-xs text-slate-500">
            {tx(
              lang,
              'Click "Generate Payroll Run" to pull attendance, late minutes, overtime, approved leaves, and statutory deductions for all active staff.',
              'حاضری، تاخیر، اوور ٹائم، منظور شدہ رخصتیں اور قانونی کٹوتیاں خودکار شامل کرنے کے لیے "پے رول تیار کریں" دبائیں۔'
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary KPI Bar & Workflow */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">{tx(lang, 'Gross Payroll', 'کل مجموعی تنخواہ')}</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#072f5e]">
                {formatCurrencyINR(activeRun.totalGross)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">
                {tx(lang, 'Total Deductions & Statutory', 'کل کٹوتیاں اور ٹیکس')}
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-red-600">
                {formatCurrencyINR(activeRun.totalDeductions)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">
                {tx(lang, 'Net Bank Disbursement', 'خالص قابلِ ادائیگی رقم')}
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#2e9e6b]">
                {formatCurrencyINR(activeRun.totalNetPayable)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">{tx(lang, 'Run Status', 'کیفیت')}</span>
                <span className="font-bold text-[#0077d9]">{translateStatus(activeRun.status, lang)}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeRun.status === 'Draft' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange('Reviewed')}
                    className="flex-1 rounded-lg bg-[#18a4d9] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#148bb8] cursor-pointer"
                  >
                    {tx(lang, 'Mark Reviewed', 'جانچ مکمل')}
                  </button>
                )}
                {activeRun.status !== 'Approved' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange('Approved')}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#2e9e6b] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#248257] cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{tx(lang, 'Approve', 'منظور کریں')}</span>
                  </button>
                )}
                {activeRun.status === 'Approved' && canReopen && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange('Draft')}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{tx(lang, 'Reopen Draft', 'دوبارہ کھولیں')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadBankSheet}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#072f5e] hover:bg-[#eef4fc] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{tx(lang, 'Bank CSV', 'بینک CSV')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Payroll Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[#072f5e]">
                <tr>
                  <th className="px-4 py-3 font-semibold">{tx(lang, 'Employee', 'ملازم')}</th>
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Days (P/L/A)', 'حاضری / رخصت / غیرحاضر')}</th>
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Earned + OT + Bonus', 'اجرت + اوورٹائم + بونس')}</th>
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Late Fine / Adv', 'جرمانہ / ایڈوانس')}</th>
                  {capabilities.indianStatutoryPayroll && (
                    <>
                      <th className="px-4 py-3 font-semibold text-end">PF {tenant.payrollRules.pfEmployeePercent}%</th>
                      <th className="px-4 py-3 font-semibold text-end">ESIC {tenant.payrollRules.esicPercent}%</th>
                      <th className="px-4 py-3 font-semibold text-end">PT + TDS</th>
                    </>
                  )}
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Net Payable', 'خالص تنخواہ')}</th>
                  <th className="px-4 py-3 font-semibold text-end">{tx(lang, 'Payslip & Actions', 'پے سلپ اور اقدامات')}</th>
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
                      <td className="px-4 py-3 text-end font-mono tabular-nums">
                        {item.presentDays} / {item.leaveDays} / {item.absentDays}
                      </td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">
                        <div className="font-semibold text-[#072f5e]">
                          {formatCurrencyINR(item.grossEarnings)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tx(lang, 'OT', 'اوورٹائم')} {formatCurrencyINR(item.overtimePay)} · {tx(lang, 'Bonus', 'بونس')}{' '}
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
                              className="w-16 rounded border border-[#0077d9] bg-white px-1 py-0.5 text-end"
                            />
                          ) : (
                            formatCurrencyINR(item.bonusAllowance)
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">
                        <div>{formatCurrencyINR(item.lateFineDeduction)}</div>
                        <div className="text-[11px] text-slate-500">
                          {tx(lang, 'Adv', 'ایڈوانس')}{' '}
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
                              className="w-16 rounded border border-[#0077d9] bg-white px-1 py-0.5 text-end"
                            />
                          ) : (
                            formatCurrencyINR(item.advanceLoanDeduction)
                          )}
                        </div>
                      </td>
                      {capabilities.indianStatutoryPayroll && (
                        <>
                          <td className="px-4 py-3 text-end font-mono tabular-nums">
                            {formatCurrencyINR(item.pfDeduction)}
                          </td>
                          <td className="px-4 py-3 text-end font-mono tabular-nums">
                            {formatCurrencyINR(item.esicDeduction)}
                          </td>
                          <td className="px-4 py-3 text-end font-mono tabular-nums">
                            {formatCurrencyINR(item.professionalTax + item.tdsDeduction)}
                          </td>
                        </>
                      )}
                      <td className="px-4 py-3 text-end font-mono text-sm font-bold tabular-nums text-[#2e9e6b]">
                        {formatCurrencyINR(item.netPayable)}
                      </td>
                      <td className="px-4 py-3 text-end">
                        <div className="inline-flex items-center gap-1.5">
                          {activeRun.status !== 'Approved' &&
                            (isEditing ? (
                              <button
                                type="button"
                                onClick={handleSaveAdjustment}
                                className="inline-flex items-center gap-1 rounded bg-[#2e9e6b] px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>{tx(lang, 'Save', 'محفوظ')}</span>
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
                                {tx(lang, 'Adjust', 'ترمیم')}
                              </button>
                            ))}
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="inline-flex items-center gap-1 rounded bg-[#0077d9] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0062b5] cursor-pointer"
                          >
                            <Printer className="h-3 w-3" />
                            <span>{tx(lang, 'Payslip', 'پے سلپ')}</span>
                          </button>
                          {capabilities.whatsappAlerts && (
                            <button
                              type="button"
                              onClick={() => handleWhatsApp(item)}
                              title={tx(lang, 'Send WhatsApp Summary', 'واٹس ایپ پیغام بھیجیں')}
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
          lang={lang}
          onClose={() => setPreviewItem(null)}
        />
      )}
    </div>
  );
};
