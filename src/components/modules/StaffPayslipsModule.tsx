import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Calendar,
  FileDown,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';
import type { Employee, PayrollRun, School, StaffPayslipRecord } from '../../types/edugap';
import { fetchStaffSelfPayslips } from '../../services/edugapService';
import { downloadPayslipPdf } from '../../lib/pdfService';
import { formatDate, formatMoney } from '../../lib/utils';
import { Button, Card, Input, Select } from '../ui/Primitives';
import { PayslipSheet } from '../PayslipSheet';

interface StaffPayslipsModuleProps {
  school: School;
  /** Only honored by the server when the signed-in user is a School Administrator previewing a staff account. */
  previewEmployeeId?: string;
  fallbackEmployee?: Partial<Employee> | null;
  actorEmail: string;
}

export const StaffPayslipsModule: React.FC<StaffPayslipsModuleProps> = ({
  school,
  previewEmployeeId,
  fallbackEmployee,
  actorEmail,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [payslips, setPayslips] = useState<StaffPayslipRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadPayslips = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchStaffSelfPayslips(school.id, previewEmployeeId);
      setEmployee(res.employee);
      setPayslips(res.payslips);
      setSelectedRunId((prev) => {
        if (prev && res.payslips.some((p) => p.runId === prev)) return prev;
        return res.payslips[0]?.runId || '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your payslips.');
    } finally {
      setLoading(false);
    }
  }, [school.id, previewEmployeeId]);

  useEffect(() => {
    loadPayslips();
  }, [loadPayslips]);

  const activeEmployee = employee || fallbackEmployee || null;

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    payslips.forEach((p) => {
      const m = String(p.month || '').match(/\b(20\d{2})\b/);
      if (m) years.add(m[1]);
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [payslips]);

  const filteredPayslips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payslips.filter((p) => {
      if (yearFilter !== 'all' && !String(p.month || '').includes(yearFilter)) return false;
      if (q) {
        const hay = `${p.month} ${p.item.paymentMethod} ${p.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payslips, yearFilter, searchQuery]);

  const selectedPayslip =
    filteredPayslips.find((p) => p.runId === selectedRunId) ||
    filteredPayslips[0] ||
    payslips[0] ||
    null;

  const latestSlip = payslips[0] || null;
  const latestGross = latestSlip
    ? Number(latestSlip.item.basic || 0) +
      Number(latestSlip.item.bonus || 0) +
      Number(latestSlip.item.allowances || 0) +
      Number(latestSlip.item.overtimeAmount || 0)
    : Number(activeEmployee?.basicSalary || 0) + Number(activeEmployee?.allowances || 0);
  const latestDeductions = latestSlip
    ? Number(latestSlip.item.deductions || 0)
    : Number(activeEmployee?.deductions || 0);
  const latestNet = latestSlip
    ? Number(latestSlip.item.netPay || 0)
    : Math.max(0, latestGross - latestDeductions);

  const handleDownloadPdf = async (slip: StaffPayslipRecord) => {
    setDownloadingId(slip.runId);
    try {
      const payrollRun: PayrollRun = {
        id: slip.runId,
        schoolId: school.id,
        month: slip.month,
        totalGross:
          Number(slip.item.basic || 0) +
          Number(slip.item.bonus || 0) +
          Number(slip.item.allowances || 0) +
          Number(slip.item.overtimeAmount || 0),
        totalDeductions: Number(slip.item.deductions || 0),
        totalNet: Number(slip.item.netPay || 0),
        staffCount: 1,
        status: slip.status,
        items: [slip.item],
        createdAt: slip.createdAt,
      };
      await downloadPayslipPdf(school, payrollRun, slip.item, activeEmployee);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800 print:hidden">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-950 dark:text-white truncate">
            My Salary &amp; Payslips
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {activeEmployee?.fullName || actorEmail}
            {activeEmployee?.employeeCode ? ` · ${activeEmployee.employeeCode}` : ''}
            {activeEmployee?.roleTitle ? ` · ${activeEmployee.roleTitle}` : ''}
            {activeEmployee?.department ? ` · ${activeEmployee.department}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={loadPayslips}
            disabled={loading}
            className="whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {selectedPayslip && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => window.print()}
                className="whitespace-nowrap shrink-0"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Payslip
              </Button>
              <Button
                size="sm"
                onClick={() => handleDownloadPdf(selectedPayslip)}
                disabled={downloadingId === selectedPayslip.runId}
                className="whitespace-nowrap shrink-0"
              >
                <FileDown className="h-3.5 w-3.5" />
                {downloadingId === selectedPayslip.runId ? 'Generating PDF...' : 'Download PDF'}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* 3 Compensation Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 print:hidden">
        <Card className="p-4 border-t-2 border-t-sky-600">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
              <Wallet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                {formatMoney(latestNet, school.currency)}
              </p>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {latestSlip ? `Latest Net Pay (${latestSlip.month})` : 'Configured Net Salary'}
              </p>
            </div>
          </div>
        </Card>

        <Card className="p-4 border-t-2 border-t-emerald-600">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Banknote className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                {formatMoney(latestGross, school.currency)}
              </p>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Gross Earnings ({payslips.length} issued slip{payslips.length === 1 ? '' : 's'})
              </p>
            </div>
          </div>
        </Card>

        <Card className="p-4 border-t-2 border-t-slate-400">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <Receipt className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                {formatMoney(latestDeductions, school.currency)}
              </p>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Deductions · {latestSlip?.item.paymentMethod || activeEmployee?.paymentMethod || 'Bank Transfer'}
              </p>
            </div>
          </div>
        </Card>
      </div>

      {error && (
        <Card className="p-4 border-rose-200 bg-rose-50/70 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200 flex items-center justify-between gap-3 print:hidden">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={loadPayslips}>
            Try Again
          </Button>
        </Card>
      )}

      {loading ? (
        <Card className="p-6 space-y-3 print:hidden">
          <div className="h-4 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-10 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-10 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-10 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
        </Card>
      ) : payslips.length === 0 ? (
        <Card className="p-8 text-center space-y-3 print:hidden">
          <Calendar className="h-9 w-9 mx-auto text-slate-400" />
          <h3 className="text-base font-semibold text-slate-950 dark:text-white">
            No Monthly Payslips Issued Yet
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            {activeEmployee
              ? `Once HR & Payroll processes a monthly salary batch for ${activeEmployee.fullName}, each payslip will appear here for viewing and PDF download.`
              : `Your login email (${actorEmail}) is not yet linked to an active staff payroll profile in ${school.name}. Contact your School Administrator or HR Manager to link your staff record.`}
          </p>
          <Button size="sm" variant="outline" onClick={loadPayslips}>
            <RefreshCw className="h-3.5 w-3.5" /> Check Again
          </Button>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Payslip History Table */}
          <Card className="p-5 space-y-4 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                  Issued Monthly Payslips
                </h3>
                <p className="text-[11px] text-slate-500">
                  Select any pay period below to inspect the breakdown or download an official PDF copy.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-44">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter month..."
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                {availableYears.length > 0 && (
                  <Select
                    value={yearFilter}
                    onChange={(e) => setYearFilter(e.target.value)}
                    className="h-8 w-28 text-xs"
                  >
                    <option value="all">All Years</option>
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                  <tr>
                    <th className="px-3.5 py-2.5">Pay Period</th>
                    <th className="px-3.5 py-2.5">Disbursement</th>
                    <th className="px-3.5 py-2.5">Attendance</th>
                    <th className="px-3.5 py-2.5 text-right">Gross Pay</th>
                    <th className="px-3.5 py-2.5 text-right">Deductions</th>
                    <th className="px-3.5 py-2.5 text-right">Net Pay</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredPayslips.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                        No payslips match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredPayslips.map((slip) => {
                      const gross =
                        Number(slip.item.basic || 0) +
                        Number(slip.item.bonus || 0) +
                        Number(slip.item.allowances || 0) +
                        Number(slip.item.overtimeAmount || 0);
                      const isSelected = selectedPayslip?.runId === slip.runId;
                      return (
                        <tr
                          key={slip.runId}
                          className={`transition-colors ${
                            isSelected
                              ? 'bg-sky-50/70 dark:bg-sky-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                          }`}
                        >
                          <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-950 dark:text-white">
                            {slip.month}
                            <div className="font-sans text-[11px] font-normal text-slate-500">
                              Issued {formatDate(slip.createdAt)}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300">
                            {slip.item.paymentMethod}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono tabular-nums text-[11px]">
                            {slip.item.daysWorked !== undefined ? (
                              <span className="inline-flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                                  {slip.item.daysWorked}d worked
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 font-semibold ${
                                    (slip.item.daysLate ?? 0) > 0
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  }`}
                                >
                                  {slip.item.daysLate ?? 0} late
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                            {formatMoney(gross, school.currency)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                            -{formatMoney(slip.item.deductions, school.currency)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold text-slate-950 dark:text-white">
                            {formatMoney(slip.item.netPay, school.currency)}
                          </td>
                          <td className="px-3.5 py-2.5 capitalize font-medium text-emerald-700 dark:text-emerald-400">
                            {slip.status}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant={isSelected ? 'primary' : 'outline'}
                                onClick={() => setSelectedRunId(slip.runId)}
                                className="whitespace-nowrap shrink-0"
                              >
                                {isSelected ? 'Viewing' : 'View'}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleDownloadPdf(slip)}
                                disabled={downloadingId === slip.runId}
                                className="whitespace-nowrap shrink-0"
                              >
                                <FileDown className="h-3.5 w-3.5" />
                                PDF
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Live Payslip Template Preview */}
          {selectedPayslip && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                  Payslip Preview · {selectedPayslip.month}
                </h3>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => window.print()}
                    className="whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5" /> Print
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleDownloadPdf(selectedPayslip)}
                    disabled={downloadingId === selectedPayslip.runId}
                    className="whitespace-nowrap shrink-0"
                  >
                    <FileDown className="h-3.5 w-3.5" /> Download PDF
                  </Button>
                </div>
              </div>

              <PayslipSheet
                school={school}
                month={selectedPayslip.month}
                status={selectedPayslip.status}
                item={selectedPayslip.item}
                employee={activeEmployee}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
