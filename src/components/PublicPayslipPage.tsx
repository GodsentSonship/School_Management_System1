import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileDown,
  Loader2,
  Printer,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import type { PayrollRun, School } from '../types/edugap';
import { fetchPublicPayslipByToken, type PublicPayslipResponse } from '../services/edugapService';
import { downloadPayslipPdf } from '../lib/pdfService';
import { formatMoney, getInitials } from '../lib/utils';
import { Button, Card, Select } from './ui/Primitives';
import { PayslipSheet } from './PayslipSheet';

interface PublicPayslipPageProps {
  token: string;
  onExitHome: () => void;
}

export const PublicPayslipPage: React.FC<PublicPayslipPageProps> = ({ token, onExitHome }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<PublicPayslipResponse | null>(null);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetchPublicPayslipByToken(token)
      .then((res) => {
        if (!active) return;
        setData(res);
        setSelectedRunId(res.payslips[0]?.runId || '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load your payslip.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const activeSlip = useMemo(() => {
    if (!data || data.payslips.length === 0) return null;
    return data.payslips.find((p) => p.runId === selectedRunId) || data.payslips[0];
  }, [data, selectedRunId]);

  const buildRunModel = (slip: PublicPayslipResponse['payslips'][number]): PayrollRun => ({
    id: slip.runId,
    schoolId: data?.school.id || '',
    month: slip.month,
    totalGross: Number(slip.item.basic || 0) + Number(slip.item.allowances || 0) + Number(slip.item.bonus || 0),
    totalDeductions: Number(slip.item.deductions || 0),
    totalNet: Number(slip.item.netPay || 0),
    staffCount: 1,
    status: slip.status === 'paid' ? 'paid' : slip.status === 'draft' ? 'draft' : 'approved',
    items: [slip.item],
    createdAt: slip.createdAt,
  });

  const handleDownloadPdf = async () => {
    if (!data || !activeSlip) return;
    setDownloading(true);
    try {
      await downloadPayslipPdf(
        data.school as School,
        buildRunModel(activeSlip),
        activeSlip.item,
        data.employee
      );
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-[#081B5E] dark:text-amber-400" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Opening your payslip...
          </p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <Card className="max-w-md w-full p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="font-display text-lg font-bold text-slate-950 dark:text-white">
            Payslip Link Unavailable
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {error || 'This link may be incorrect or replaced by a newer link from your school office.'}
          </p>
          <p className="text-[11px] text-slate-500">
            Please ask your School Administrator or HR office to send you a fresh payslip SMS link.
          </p>
          <Button variant="outline" size="sm" onClick={onExitHome}>
            Go to Home Page
          </Button>
        </Card>
      </div>
    );
  }

  const currency = data.school.currency || 'GHS';
  const accent = data.school.primaryColor || '#081B5E';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-6 px-4 sm:px-6 print:bg-white print:p-0">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Friendly School-Branded Header */}
        <Card className="p-5 sm:p-6 border-t-4 print:hidden" style={{ borderTopColor: accent }}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              {data.school.logoUrl ? (
                <img
                  src={data.school.logoUrl}
                  alt={data.school.name}
                  className="h-14 w-14 rounded-xl object-contain border border-slate-200 bg-white p-1 shrink-0"
                />
              ) : (
                <div
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-white font-display font-bold text-lg"
                  style={{ backgroundColor: accent }}
                >
                  {getInitials(data.school.name)}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5" /> Personal Staff Payslip · No Login Needed
                </p>
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white truncate">
                  {data.school.name}
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Hello <strong>{data.employee.fullName}</strong> · {data.employee.roleTitle}
                  {data.employee.department ? ` · ${data.employee.department}` : ''}
                </p>
              </div>
            </div>

            {activeSlip && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button size="sm" onClick={handleDownloadPdf} disabled={downloading}>
                  <FileDown className="h-4 w-4" />
                  {downloading ? 'Preparing PDF...' : 'Download PDF'}
                </Button>
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" /> Print
                </Button>
              </div>
            )}
          </div>

          {data.payslips.length > 0 && activeSlip && (
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-slate-100 dark:bg-slate-800/70 p-3">
                <div className="text-[11px] font-medium text-slate-500">Selected Month</div>
                <div className="mt-1">
                  <Select
                    className="h-8 text-xs font-semibold"
                    value={activeSlip.runId}
                    onChange={(e) => setSelectedRunId(e.target.value)}
                    aria-label="Choose payslip month"
                  >
                    {data.payslips.map((slip) => (
                      <option key={slip.runId} value={slip.runId}>
                        {slip.month} ({slip.status === 'paid' ? 'Paid' : 'Approved'})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 p-3">
                <div className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                  Net Pay (Take Home)
                </div>
                <div className="font-mono text-xl font-extrabold text-emerald-900 dark:text-emerald-200 mt-0.5 tabular-nums">
                  {formatMoney(Number(activeSlip.item.netPay || 0), currency)}
                </div>
              </div>

              <div className="rounded-lg bg-slate-100 dark:bg-slate-800/70 p-3 flex flex-col justify-center">
                <div className="text-[11px] font-medium text-slate-500">Payment Status</div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white mt-0.5 capitalize">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  {activeSlip.status}
                  {data.employee.paymentMethod ? ` · ${data.employee.paymentMethod}` : ''}
                </div>
              </div>
            </div>
          )}
        </Card>

        {/* Payslip Preview or Friendly Empty State */}
        {!activeSlip ? (
          <Card className="p-10 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300">
              <Receipt className="h-6 w-6" />
            </div>
            <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
              No Payslips Ready Yet
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
              Your school has added you to payroll, but no monthly payslip has been published yet.
              Once your school runs payroll, open this same link from your SMS to view and download your PDF payslip.
            </p>
          </Card>
        ) : (
          <>
            <PayslipSheet
              school={data.school as School}
              month={activeSlip.month}
              status={activeSlip.status === 'paid' ? 'paid' : 'approved'}
              item={activeSlip.item}
              employee={data.employee}
            />

            {data.payslips.length > 1 && (
              <Card className="p-4 sm:p-5 print:hidden space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  All Your Available Payslips ({data.payslips.length})
                </h2>
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.payslips.map((slip) => {
                    const isSelected = slip.runId === activeSlip.runId;
                    return (
                      <div
                        key={slip.runId}
                        className={`py-2.5 flex items-center justify-between gap-3 ${
                          isSelected ? 'bg-slate-50 dark:bg-slate-800/40 -mx-2 px-2 rounded-lg' : ''
                        }`}
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-white">
                            {slip.month}
                          </div>
                          <div className="text-[11px] text-slate-500 capitalize">
                            {slip.status} · Net: {formatMoney(Number(slip.item.netPay || 0), currency)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant={isSelected ? 'primary' : 'outline'}
                            onClick={() => setSelectedRunId(slip.runId)}
                          >
                            {isSelected ? 'Viewing' : 'View'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              downloadPayslipPdf(
                                data.school as School,
                                buildRunModel(slip),
                                slip.item,
                                data.employee
                              )
                            }
                          >
                            <FileDown className="h-3.5 w-3.5" /> PDF
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
          </>
        )}

        <p className="text-center text-[11px] text-slate-500 print:hidden">
          Keep this SMS link private — it shows only your personal payslips for {data.school.name}.
          {data.school.phone ? ` Questions? Call your school office: ${data.school.phone}.` : ''}
        </p>
      </div>
    </div>
  );
};
