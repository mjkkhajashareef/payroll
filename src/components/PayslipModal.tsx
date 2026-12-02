import React from 'react';
import { MessageCircle, Printer, X } from 'lucide-react';
import { translateStatus, tx, type Language } from '../i18n/translations';
import type { PayrollLineItem, PayrollRun, TenantConfig } from '../types/erp';
import { formatCurrencyINR } from '../utils/security';
import { MandatoryFooter } from './MandatoryFooter';
import { TechnoEvidentLogo } from './BrandMark';

interface PayslipModalProps {
  run: PayrollRun;
  item: PayrollLineItem;
  tenant: TenantConfig;
  phone?: string;
  allowWhatsApp: boolean;
  lang?: Language;
  onClose: () => void;
}

export const PayslipModal: React.FC<PayslipModalProps> = ({
  run,
  item,
  tenant,
  phone,
  allowWhatsApp,
  lang = 'en',
  onClose,
}) => {
  const handleWhatsAppShare = () => {
    const cleanPhone = (phone || '').replace(/\D/g, '');
    const targetPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const summaryText =
      lang === 'ur'
        ? [
            `*${tenant.institutionName}* (${tenant.brand} StaffPay)`,
            `ماہانہ پے سلپ — *${run.month}*`,
            `ملازم: ${item.employeeName} (${item.employeeId})`,
            `حاضری: ${item.presentDays} دن | رخصت: ${item.leaveDays} دن | غیر حاضر: ${item.absentDays} دن`,
            `مجموعی آمدنی: ${formatCurrencyINR(item.grossEarnings)}`,
            `کل کٹوتیاں: ${formatCurrencyINR(item.totalDeductions)}`,
            `*خالص قابلِ ادائیگی تنخواہ: ${formatCurrencyINR(item.netPayable)}*`,
            `بینک اکاؤنٹ: ${item.bankName || '--'} (${item.accountNo || '--'})`,
          ].join('\n')
        : [
            `*${tenant.institutionName}* (${tenant.brand} StaffPay)`,
            `Salary Slip — *${run.month}*`,
            `Employee: ${item.employeeName} (${item.employeeId})`,
            `Present: ${item.presentDays}d | Leave: ${item.leaveDays}d | Absent: ${item.absentDays}d`,
            `Gross Earnings: ${formatCurrencyINR(item.grossEarnings)}`,
            `Total Deductions: ${formatCurrencyINR(item.totalDeductions)} (PF: ${formatCurrencyINR(item.pfDeduction)}, ESIC: ${formatCurrencyINR(item.esicDeduction)}, PT: ${formatCurrencyINR(item.professionalTax)}, TDS: ${formatCurrencyINR(item.tdsDeduction)})`,
            `*Net Payable: ${formatCurrencyINR(item.netPayable)}*`,
            `Bank A/C: ${item.bankName} (${item.accountNo})`,
          ].join('\n');

    const url = `https://wa.me/${targetPhone}?text=${encodeURIComponent(summaryText)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-4 sm:py-8">
      <div className="print-only-full w-full max-w-3xl rounded-xl border border-slate-200 bg-white">
        {/* Action Bar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-3.5 rounded-t-xl">
          <div className="text-sm font-semibold text-[#072f5e]">
            {tx(lang, `A4 Salary Slip Preview · ${run.month}`, `A4 پے سلپ پیش نظارہ · ${run.month}`)}
          </div>
          <div className="flex items-center gap-2">
            {allowWhatsApp && (
              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2e9e6b] px-3 py-2 text-xs font-semibold text-white hover:bg-[#258559] transition-colors cursor-pointer whitespace-nowrap"
              >
                <MessageCircle className="h-4 w-4" />
                <span>{tx(lang, 'Send WhatsApp', 'واٹس ایپ بھیجیں')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0077d9] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0062b5] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              <span>{tx(lang, 'Print A4 Payslip', 'A4 پے سلپ پرنٹ کریں')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={tx(lang, 'Close payslip preview', 'بند کریں')}
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Payslip Body */}
        <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="p-6 sm:p-8 space-y-6 text-[#072f5e]">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-[#072f5e]">{tenant.institutionName}</h2>
              <p className="text-xs text-slate-600 max-w-md">{tenant.institutionAddress}</p>
              <p className="text-xs text-slate-500">
                {tenant.institutionPhone} · {tenant.institutionEmail} · {tenant.subdomain}
              </p>
            </div>
            <div className="text-end space-y-1">
              <TechnoEvidentLogo className="h-8 w-auto ms-auto" />
              <div className="text-sm font-bold text-[#0077d9]">
                {tx(lang, `PAYSLIP · ${run.month}`, `پے سلپ · ${run.month}`)}
              </div>
              <div className="text-xs text-slate-500">
                {tx(lang, 'Academic Year:', 'تعلیمی سال:')} {run.academicYear} · {tx(lang, 'Status:', 'کیفیت:')} {translateStatus(run.status, lang)}
              </div>
            </div>
          </div>

          {/* Employee & Statutory Metadata Grid */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-[#f4f7fb]/60 p-4 sm:grid-cols-2 text-xs">
            <div className="space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{tx(lang, 'Employee Name', 'ملازم کا نام')}</span>
                <span className="font-semibold text-[#072f5e]">{item.employeeName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{tx(lang, 'Employee ID', 'ملازم آئی ڈی')}</span>
                <span className="font-mono font-semibold tabular-nums">{item.employeeId}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{tx(lang, 'Department / Designation', 'شعبہ / عہدہ')}</span>
                <span className="font-medium text-end">{item.department} · {item.designation}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{tx(lang, 'Branch', 'برانچ')}</span>
                <span className="font-medium">{item.branch}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{tx(lang, 'Bank Name & A/C', 'بینک اور اکاؤنٹ نمبر')}</span>
                <span className="font-mono font-medium tabular-nums">
                  {item.bankName || 'N/A'} · {item.accountNo || 'N/A'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{tx(lang, 'IFSC Code', 'IFSC کوڈ')}</span>
                <span className="font-mono font-medium">{item.ifsc || 'N/A'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{tx(lang, 'PAN Number', 'پین نمبر')}</span>
                <span className="font-mono font-medium">{item.pan || 'N/A'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{tx(lang, 'PF UAN', 'PF UAN نمبر')}</span>
                <span className="font-mono font-medium">{item.uan || 'N/A'}</span>
              </div>
            </div>
          </div>

          {/* Attendance Metrics Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-center text-xs">
            <div className="rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-500">{tx(lang, 'Base Monthly', 'مقررہ ماہانہ')}</div>
              <div className="mt-0.5 font-mono font-bold tabular-nums">{formatCurrencyINR(item.baseMonthlySalary)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-500">{tx(lang, 'Present Days', 'حاضری کے دن')}</div>
              <div className="mt-0.5 font-mono font-bold tabular-nums text-[#2e9e6b]">{item.presentDays}</div>
            </div>
            <div className="rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-500">{tx(lang, 'Approved Leave', 'منظور رخصت')}</div>
              <div className="mt-0.5 font-mono font-bold tabular-nums">{item.leaveDays}</div>
            </div>
            <div className="rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-500">{tx(lang, 'Absent Days', 'غیر حاضری')}</div>
              <div className="mt-0.5 font-mono font-bold tabular-nums text-red-600">{item.absentDays}</div>
            </div>
            <div className="rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-500">{tx(lang, 'Late / OT (min)', 'تاخیر / اوورٹائم')}</div>
              <div className="mt-0.5 font-mono font-bold tabular-nums">
                {item.lateMinutes}m / {item.overtimeMinutes}m
              </div>
            </div>
          </div>

          {/* Earnings & Deductions Table */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <div className="bg-[#072f5e] px-4 py-2 text-xs font-semibold text-white">
                {tx(lang, 'Earnings', 'آمدنی / مشاہرہ')}
              </div>
              <div className="divide-y divide-slate-100 px-4 text-xs">
                <div className="flex justify-between py-2.5">
                  <span>{tx(lang, 'Earned Basic & Pay', 'بنیادی واجب الادا تنخواہ')}</span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrencyINR(item.earnedBasic)}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span>{tx(lang, 'Overtime Pay', 'اوور ٹائم اجرت')}</span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrencyINR(item.overtimePay)}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span>{tx(lang, 'Bonus & Allowances', 'بونس اور الاؤنس')}</span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrencyINR(item.bonusAllowance)}</span>
                </div>
                <div className="flex justify-between py-2.5 font-bold text-[#072f5e]">
                  <span>{tx(lang, 'Gross Earnings', 'کل مجموعی آمدنی')}</span>
                  <span className="font-mono tabular-nums">{formatCurrencyINR(item.grossEarnings)}</span>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <div className="bg-slate-700 px-4 py-2 text-xs font-semibold text-white">
                {tx(lang, 'Deductions & Statutory', 'کٹوتیاں اور قانونی ٹیکس')}
              </div>
              <div className="divide-y divide-slate-100 px-4 text-xs">
                <div className="flex justify-between py-2">
                  <span>
                    {tx(
                      lang,
                      `Provident Fund (PF ${tenant.payrollRules.pfEmployeePercent}%)`,
                      `پراویڈنٹ فنڈ (PF ${tenant.payrollRules.pfEmployeePercent}%)`
                    )}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrencyINR(item.pfDeduction)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span>
                    {tx(
                      lang,
                      `ESIC (${tenant.payrollRules.esicPercent}%)`,
                      `ای ایس آئی سی (${tenant.payrollRules.esicPercent}%)`
                    )}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrencyINR(item.esicDeduction)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span>{tx(lang, 'Professional Tax (PT)', 'پروفیشنل ٹیکس (PT)')}</span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrencyINR(item.professionalTax)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span>{tx(lang, 'TDS Income Tax', 'ٹی ڈی ایس انکم ٹیکس')}</span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrencyINR(item.tdsDeduction)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span>{tx(lang, 'Late Fine & Advances', 'تاخیر جرمانہ اور ایڈوانس')}</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrencyINR(item.lateFineDeduction + item.advanceLoanDeduction)}
                  </span>
                </div>
                <div className="flex justify-between py-2.5 font-bold text-red-700">
                  <span>{tx(lang, 'Total Deductions', 'کل کٹوتیاں')}</span>
                  <span className="font-mono tabular-nums">{formatCurrencyINR(item.totalDeductions)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Net Payable Box */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#0077d9]/30 bg-[#eef4fc] px-5 py-4">
            <div>
              <div className="text-xs font-medium text-slate-600">
                {tx(lang, 'Net Salary Payable (Bank Transfer)', 'خالص قابلِ ادائیگی تنخواہ (بینک ٹرانسفر)')}
              </div>
              <div className="text-xs text-slate-500">
                {tx(lang, `Generated by ${run.generatedBy} · Electronically verified`, `تیار کردہ: ${run.generatedBy} · الیکٹرانک طور پر تصدیق شدہ`)}
              </div>
            </div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#072f5e]">
              {formatCurrencyINR(item.netPayable)}
            </div>
          </div>
        </div>

        <MandatoryFooter lang={lang} />
      </div>
    </div>
  );
};
