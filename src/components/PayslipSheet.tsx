import React from 'react';
import type { Employee, PayrollRun, PayrollRunItem, School } from '../types/edugap';
import { formatMoney, getInitials } from '../lib/utils';

export interface ComputedPayslipData {
  dateStarted: string;
  dateEnded: string;
  paymentPeriodLabel: string;
  employeeName: string;
  employeeCode: string;
  taxNumber: string;
  roleTitle: string;
  department: string;
  basic: number;
  dailyRate: number;
  hourlyRate: number;
  bonus: number;
  allowances: number;
  overtimeAmount: number;
  overtimeRatePct?: number;
  overtimeHours?: number;
  grossPay: number;
  deductionRows: { label: string; badgeText?: string; amount: number }[];
  totalDeductions: number;
  netPay: number;
  paymentMethod: string;
  status: PayrollRun['status'];
  daysWorked?: number;
  daysLate?: number;
  expectedWorkDays?: number;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
];

export function computePayslipPresentation(
  monthRaw: string,
  item: PayrollRunItem,
  employee?: Partial<Employee> | null
): ComputedPayslipData {
  const cleanMonth = String(monthRaw || '').trim();
  let year = new Date().getFullYear();
  let monthIdx = new Date().getMonth();

  const ymMatch = cleanMonth.match(/^(\d{4})-(\d{1,2})/);
  if (ymMatch) {
    year = Number(ymMatch[1]) || year;
    monthIdx = Math.max(0, Math.min(11, (Number(ymMatch[2]) || 1) - 1));
  } else {
    const upper = cleanMonth.toUpperCase();
    const foundMonthIdx = FULL_MONTHS.findIndex((m) => upper.includes(m) || upper.includes(m.slice(0, 3)));
    if (foundMonthIdx >= 0) monthIdx = foundMonthIdx;
    const yearMatch = cleanMonth.match(/\b(20\d{2})\b/);
    if (yearMatch) year = Number(yearMatch[1]);
  }

  const lastDay = new Date(year, monthIdx + 1, 0).getDate();
  const shortM = SHORT_MONTHS[monthIdx] || 'Jan';
  const fullM = FULL_MONTHS[monthIdx] || cleanMonth.toUpperCase() || 'PAY PERIOD';
  const dateStarted = `01-${shortM}-${year}`;
  const dateEnded = `${String(lastDay).padStart(2, '0')}-${shortM}-${year}`;
  const paymentPeriodLabel = `${fullM} ${year}`;

  const basic = Number(item.basic || 0);
  const bonus = Number(item.bonus || 0);
  const allowances = Number(item.allowances || 0);
  const overtimeAmount = Number(item.overtimeAmount || 0);
  const grossPay = basic + bonus + allowances + overtimeAmount;
  const totalDeductions = Number(item.deductions || 0);
  const netPay = Number(item.netPay ?? Math.max(0, grossPay - totalDeductions));

  const dailyRate = basic > 0 ? basic / 22 : 0;
  const hourlyRate = basic > 0 ? basic / 176 : 0;

  const hasItemizedDeductions =
    Number(item.taxAmount || 0) > 0 ||
    Number(item.ssnitAmount || 0) > 0 ||
    Number(item.healthInsuranceAmount || 0) > 0 ||
    Number(item.absenteeismAmount || 0) > 0 ||
    Number(item.otherDeductionsAmount || 0) > 0;

  const deductionRows: { label: string; badgeText?: string; amount: number }[] = [];
  if (hasItemizedDeductions) {
    if (Number(item.taxAmount || 0) > 0) {
      const pct = item.taxPct ?? (grossPay > 0 ? Math.round((Number(item.taxAmount) / grossPay) * 1000) / 10 : undefined);
      deductionRows.push({
        label: 'Income Tax (PAYE)',
        badgeText: pct ? `${pct}%` : undefined,
        amount: Number(item.taxAmount),
      });
    }
    if (Number(item.ssnitAmount || 0) > 0) {
      const pct = item.ssnitPct ?? (grossPay > 0 ? Math.round((Number(item.ssnitAmount) / grossPay) * 1000) / 10 : undefined);
      deductionRows.push({
        label: 'Social Security (SSNIT)',
        badgeText: pct ? `${pct}%` : undefined,
        amount: Number(item.ssnitAmount),
      });
    }
    if (Number(item.healthInsuranceAmount || 0) > 0) {
      const pct =
        item.healthInsurancePct ??
        (grossPay > 0 ? Math.round((Number(item.healthInsuranceAmount) / grossPay) * 1000) / 10 : undefined);
      deductionRows.push({
        label: 'Health Insurance',
        badgeText: pct ? `${pct}%` : undefined,
        amount: Number(item.healthInsuranceAmount),
      });
    }
    if (Number(item.absenteeismAmount || 0) > 0) {
      deductionRows.push({
        label: 'Absenteeism',
        badgeText: item.absenteeismDays ? `${item.absenteeismDays}` : undefined,
        amount: Number(item.absenteeismAmount),
      });
    }
    if (Number(item.otherDeductionsAmount || 0) > 0) {
      deductionRows.push({
        label: 'Other Deductions',
        amount: Number(item.otherDeductionsAmount),
      });
    }
  } else {
    const effPct =
      grossPay > 0 && totalDeductions > 0
        ? `${((totalDeductions / grossPay) * 100).toFixed(1).replace(/\.0$/, '')}%`
        : undefined;
    deductionRows.push({
      label: totalDeductions > 0 ? 'Statutory Tax & SSNIT Deductions' : 'Tax / Social Security',
      badgeText: effPct,
      amount: totalDeductions,
    });
  }

  return {
    dateStarted,
    dateEnded,
    paymentPeriodLabel,
    employeeName: item.employeeName || employee?.fullName || 'Staff Member',
    employeeCode: item.employeeCode || employee?.employeeCode || item.employeeId || '—',
    taxNumber:
      item.taxNumber ||
      employee?.taxNumber ||
      employee?.ssnitNumber ||
      employee?.department ||
      '—',
    roleTitle: item.roleTitle || employee?.roleTitle || 'Staff',
    department: item.department || employee?.department || '',
    basic,
    dailyRate,
    hourlyRate,
    bonus,
    allowances,
    overtimeAmount,
    overtimeRatePct: item.overtimeRatePct,
    overtimeHours: item.overtimeHours,
    grossPay,
    deductionRows,
    totalDeductions,
    netPay,
    paymentMethod: item.paymentMethod || employee?.paymentMethod || 'Bank Transfer',
    status: 'approved',
    daysWorked: item.daysWorked !== undefined ? Number(item.daysWorked) : undefined,
    daysLate: item.daysLate !== undefined ? Number(item.daysLate) : undefined,
    expectedWorkDays: item.expectedWorkDays !== undefined ? Number(item.expectedWorkDays) : undefined,
  };
}

interface PayslipSheetProps {
  school: School;
  month: string;
  status?: PayrollRun['status'];
  item: PayrollRunItem;
  employee?: Partial<Employee> | null;
}

export const PayslipSheet: React.FC<PayslipSheetProps> = ({
  school,
  month,
  status = 'approved',
  item,
  employee,
}) => {
  const data = computePayslipPresentation(month, item, employee);
  const currency = school.currency || 'GHS';

  return (
    <div className="mx-auto w-full max-w-[780px] rounded-xl border border-slate-300 bg-white p-5 sm:p-8 text-slate-900 shadow-sm print:border-0 print:shadow-none print:p-4">
      {/* Official School Letterhead Strip */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          {school.logoUrl ? (
            <img
              src={school.logoUrl}
              alt={school.name}
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded object-contain border border-slate-200 bg-white p-0.5 shrink-0"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-[#27467B] text-xs font-bold text-white">
              {getInitials(school.name)}
            </div>
          )}
          <div className="min-w-0">
            <div className="font-bold text-slate-900 truncate uppercase tracking-tight">
              {school.name}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {school.address || school.town}, {school.country} · {school.phone}
            </div>
          </div>
        </div>
        <div className="text-right text-[11px] text-slate-600 shrink-0">
          <div className="font-mono font-semibold text-slate-800">{school.schoolCode}</div>
          <div className="capitalize">
            {data.paymentMethod} · <span className="font-semibold text-slate-800">{status}</span>
          </div>
        </div>
      </div>

      {/* Top Banner: Ice-Blue Payslip Block + Date Started / Date Ended */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
        <div className="sm:col-span-6 flex items-center justify-center bg-[#CFE0F5] px-6 py-4">
          <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-950">Payslip</h2>
        </div>

        <div className="sm:col-span-6 flex items-center">
          <div className="w-full grid grid-cols-2 border border-slate-200/80 text-center text-xs">
            <div className="border-r border-slate-400 px-3 py-1.5 font-medium text-slate-700 bg-white">
              Date Started
            </div>
            <div className="px-3 py-1.5 font-medium text-slate-700 bg-white">
              Date Ended
            </div>
            <div className="border-r border-slate-400 bg-[#F3F4F6] px-3 py-1.5 font-mono tabular-nums text-slate-800">
              {data.dateStarted}
            </div>
            <div className="bg-[#F3F4F6] px-3 py-1.5 font-mono tabular-nums text-slate-800">
              {data.dateEnded}
            </div>
          </div>
        </div>
      </div>

      {/* Payment Period + Employee Identity Grid */}
      <div className="mt-5 grid grid-cols-1 sm:grid-cols-12 gap-5 items-end">
        <div className="sm:col-span-6 pb-1">
          <div className="text-center text-[11px] font-medium tracking-wider text-slate-700 uppercase">
            Payment Period
          </div>
          <div className="mt-1.5 border-b border-slate-800 pb-1.5 text-center text-sm font-bold tracking-wide text-slate-950 uppercase">
            {data.paymentPeriodLabel}
          </div>
        </div>

        <div className="sm:col-span-6 text-xs">
          <div className="grid grid-cols-12 items-center border-b border-dotted border-slate-300 py-1.5">
            <div className="col-span-5 text-slate-700">Employee Name:</div>
            <div className="col-span-7 bg-[#F3F4F6] px-2.5 py-1 text-center font-bold text-slate-950 truncate">
              {data.employeeName}
            </div>
          </div>
          <div className="grid grid-cols-12 items-center border-b border-dotted border-slate-300 py-1.5">
            <div className="col-span-5 text-slate-700">ID:</div>
            <div className="col-span-7 bg-[#F3F4F6] px-2.5 py-1 text-center font-mono tabular-nums text-slate-800 truncate">
              {data.employeeCode}
            </div>
          </div>
          <div className="grid grid-cols-12 items-center border-b border-dotted border-slate-300 py-1.5">
            <div className="col-span-5 text-slate-700">
              {employee?.taxNumber || item.taxNumber ? 'Tax Number:' : employee?.ssnitNumber ? 'SSNIT No.:' : 'Department:'}
            </div>
            <div className="col-span-7 bg-[#F3F4F6] px-2.5 py-1 text-center font-mono tabular-nums text-slate-800 truncate">
              {data.taxNumber}
            </div>
          </div>
        </div>
      </div>

      {/* HR Attendance Summary Strip (Days Worked & Days Late) */}
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="grid grid-cols-12 items-center border border-slate-200">
          <div className="col-span-6 bg-[#CFE0F5] px-3 py-1.5 font-bold uppercase tracking-wide text-slate-900">
            Days Worked
          </div>
          <div className="col-span-6 bg-[#F3F4F6] px-3 py-1.5 text-center font-mono tabular-nums font-bold text-slate-950">
            {data.daysWorked !== undefined
              ? `${data.daysWorked}${data.expectedWorkDays ? ` / ${data.expectedWorkDays}` : ''} days`
              : '—'}
          </div>
        </div>
        <div className="grid grid-cols-12 items-center border border-slate-200">
          <div className="col-span-6 bg-[#CFE0F5] px-3 py-1.5 font-bold uppercase tracking-wide text-slate-900">
            Days Late
          </div>
          <div
            className={`col-span-6 bg-[#F3F4F6] px-3 py-1.5 text-center font-mono tabular-nums font-bold ${
              (data.daysLate ?? 0) > 0 ? 'text-amber-700' : 'text-slate-950'
            }`}
          >
            {data.daysLate !== undefined ? `${data.daysLate} days` : '—'}
          </div>
        </div>
      </div>

      {/* EARNINGS Section */}
      <div className="mt-6">
        <div className="border-t-2 border-slate-800 bg-[#B9CEE9] px-3 py-1.5 text-xs font-bold tracking-wide text-slate-950 uppercase">
          Earnings
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-800">
                <th className="py-2 pl-2 text-left font-medium w-[34%]" />
                <th className="py-2 px-2 text-center font-semibold w-[14%]" />
                <th className="py-2 px-2 text-right font-semibold w-[16%]">Daily</th>
                <th className="py-2 px-2 text-right font-semibold w-[16%]">Hourly</th>
                <th className="py-2 pr-2 text-right font-semibold w-[20%]">Monthly</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              <tr className="bg-white">
                <td className="py-2 pl-2 text-slate-800">Basic Salary</td>
                <td className="py-2 px-2" />
                <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-800">
                  {formatMoney(data.dailyRate, currency)}
                </td>
                <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-800">
                  {formatMoney(data.hourlyRate, currency)}
                </td>
                <td className="py-2 pr-2 text-right font-mono tabular-nums font-bold text-slate-950">
                  {formatMoney(data.basic, currency)}
                </td>
              </tr>

              {data.bonus > 0 && (
                <tr className="bg-[#FAFBFD]">
                  <td className="py-2 pl-2 text-slate-800">Bonus</td>
                  <td className="py-2 px-2" />
                  <td className="py-2 px-2" />
                  <td className="py-2 px-2" />
                  <td className="py-2 pr-2 text-right font-mono tabular-nums font-bold text-slate-950">
                    {formatMoney(data.bonus, currency)}
                  </td>
                </tr>
              )}

              <tr className="bg-white">
                <td className="py-2 pl-2 text-slate-800">Allowance</td>
                <td className="py-2 px-2" />
                <td className="py-2 px-2" />
                <td className="py-2 px-2" />
                <td className="py-2 pr-2 text-right font-mono tabular-nums font-bold text-slate-950">
                  {formatMoney(data.allowances, currency)}
                </td>
              </tr>

              {data.overtimeAmount > 0 && (
                <tr className="bg-[#FAFBFD]">
                  <td className="py-2 pl-2 text-slate-800">Over Time</td>
                  <td className="py-2 px-2 text-center font-mono italic font-semibold text-emerald-700">
                    {data.overtimeRatePct ? `${data.overtimeRatePct}%` : ''}
                  </td>
                  <td className="py-2 px-2" />
                  <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-700">
                    {data.overtimeHours ? `${data.overtimeHours}` : ''}
                  </td>
                  <td className="py-2 pr-2 text-right font-mono tabular-nums font-bold text-slate-950">
                    {formatMoney(data.overtimeAmount, currency)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* GROSS PAY Summary Bar */}
        <div className="mt-1 grid grid-cols-12 border-y border-slate-800 text-xs">
          <div className="hidden sm:block sm:col-span-4" />
          <div className="col-span-7 sm:col-span-5 bg-[#CFE0F5] px-3 py-1.5 text-center font-bold tracking-wide text-slate-950 uppercase">
            Gross Pay:
          </div>
          <div className="col-span-5 sm:col-span-3 bg-[#F3F4F6] px-2.5 py-1.5 text-right font-mono tabular-nums font-bold text-slate-950">
            {formatMoney(data.grossPay, currency)}
          </div>
        </div>
      </div>

      {/* DEDUCTIONS Section */}
      <div className="mt-6">
        <div className="border-t-2 border-slate-800 bg-[#B9CEE9] px-3 py-1.5 text-xs font-bold tracking-wide text-slate-950 uppercase">
          Deductions
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <tbody className="divide-y divide-slate-200/80">
              {data.deductionRows.map((row, idx) => (
                <tr key={row.label} className={idx % 2 === 0 ? 'bg-white' : 'bg-[#FAFBFD]'}>
                  <td className="py-2 pl-2 text-slate-800 w-[45%]">{row.label}</td>
                  <td className="py-2 px-2 text-center font-mono italic font-bold text-rose-700 w-[25%]">
                    {row.badgeText || ''}
                  </td>
                  <td className="py-2 pr-2 text-right font-mono tabular-nums font-bold text-slate-950 w-[30%]">
                    {formatMoney(row.amount, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* TOTAL DEDUCTIONS Summary Bar */}
        <div className="mt-1 grid grid-cols-12 border-y border-slate-800 text-xs">
          <div className="hidden sm:block sm:col-span-4" />
          <div className="col-span-7 sm:col-span-5 bg-[#CFE0F5] px-3 py-1.5 text-center font-bold tracking-wide text-slate-950 uppercase">
            Total Deductions:
          </div>
          <div className="col-span-5 sm:col-span-3 bg-[#F3F4F6] px-2.5 py-1.5 text-right font-mono tabular-nums font-bold text-slate-950">
            {formatMoney(data.totalDeductions, currency)}
          </div>
        </div>
      </div>

      {/* NET PAY Full-Width Strip */}
      <div className="mt-5 grid grid-cols-12 border-y-2 border-slate-800 text-xs sm:text-sm">
        <div className="col-span-7 sm:col-span-9 bg-[#C4D7F2] px-3 py-2 font-bold tracking-wide text-slate-950 uppercase">
          Net Pay:
        </div>
        <div className="col-span-5 sm:col-span-3 bg-[#F3F4F6] px-2.5 py-2 text-right font-mono tabular-nums font-bold text-slate-950">
          {formatMoney(data.netPay, currency)}
        </div>
      </div>

      {/* Footer: Employer Signature + Thank You! */}
      <div className="mt-7 grid grid-cols-1 sm:grid-cols-12 gap-5 items-end">
        <div className="sm:col-span-6 text-center pt-4">
          <div className="font-serif italic text-sm text-slate-800 mb-1">
            {school.headteacherName || 'Signature'}
          </div>
          <div className="mx-auto w-4/5 border-t border-slate-600 pt-1.5 text-[10px] font-semibold tracking-wider text-slate-700 uppercase">
            Employer&apos;s Signature
          </div>
          <div className="mt-1 text-[10px] text-slate-500">
            {data.roleTitle}
            {data.department ? ` · ${data.department}` : ''}
          </div>
        </div>

        <div className="sm:col-span-6 bg-[#CFE0F5] px-6 py-5 text-center">
          <div className="font-serif text-2xl sm:text-[28px] font-bold tracking-tight text-[#1E3A6E]">
            Thank You!
          </div>
        </div>
      </div>
    </div>
  );
};
