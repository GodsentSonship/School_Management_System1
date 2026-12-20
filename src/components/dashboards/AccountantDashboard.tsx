import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowRightLeft,
  Banknote,
  BookOpenCheck,
  Bus,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  Landmark,
  Receipt,
  Smartphone,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';
import type {
  ChartAccount,
  ClassRoom,
  ExpenseRecord,
  FeePool,
  Invoice,
  JournalEntry,
  PaymentRecord,
  School,
  Student,
} from '../../types/edugap';
import {
  resolveExpenseFeePool,
  resolveInvoiceFeePool,
  resolvePaymentFeePool,
} from '../../lib/feeScheduleUtils';
import { formatDate, formatMoney } from '../../lib/utils';
import { Button, Card } from '../ui/Primitives';

interface AccountantDashboardProps {
  school: School;
  students: Student[];
  classes: ClassRoom[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  chartOfAccounts: ChartAccount[];
  journalEntries: JournalEntry[];
  onNavigate: (nav: 'fees' | 'accounting' | 'students') => void;
  onOpenTopUp: () => void;
}

const CHANNEL_BAR_COLORS: Record<string, string> = {
  Cash: 'bg-sky-600',
  'MTN Mobile Money': 'bg-amber-500',
  'Bank Transfer': 'bg-indigo-600',
  Paystack: 'bg-cyan-600',
  Hubtel: 'bg-teal-600',
  'Telecel Cash': 'bg-rose-500',
  'AT Money': 'bg-blue-500',
};

export const AccountantDashboard: React.FC<AccountantDashboardProps> = ({
  school,
  students,
  classes,
  invoices,
  payments,
  expenses,
  chartOfAccounts,
  journalEntries,
  onNavigate,
  onOpenTopUp,
}) => {
  const today = new Date().toISOString().slice(0, 10);

  const totalBilled = useMemo(
    () => invoices.reduce((sum, inv) => sum + Number(inv.totalAmount || 0), 0),
    [invoices]
  );
  const totalCollected = useMemo(
    () => invoices.reduce((sum, inv) => sum + Number(inv.paidAmount || 0), 0),
    [invoices]
  );
  const totalOutstanding = useMemo(
    () => invoices.reduce((sum, inv) => sum + Math.max(0, Number(inv.balance || 0)), 0),
    [invoices]
  );
  const totalExpenses = useMemo(
    () => expenses.reduce((sum, exp) => sum + Number(exp.amount || 0), 0),
    [expenses]
  );
  const todayCollections = useMemo(
    () =>
      payments
        .filter((p) => p.status !== 'reversed' && (p.paidAt || '').slice(0, 10) === today)
        .reduce((sum, p) => sum + Number(p.amount || 0), 0),
    [payments, today]
  );
  const netCashflow = totalCollected - totalExpenses;
  const collectionRatePct = totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 100)) : 0;

  const segregatedPools = useMemo(() => {
    const pools: Record<FeePool, { collected: number; expenses: number; outstanding: number }> = {
      academic: { collected: 0, expenses: 0, outstanding: 0 },
      bus: { collected: 0, expenses: 0, outstanding: 0 },
      feeding: { collected: 0, expenses: 0, outstanding: 0 },
    };
    invoices.forEach((inv) => {
      const p = resolveInvoiceFeePool(inv);
      pools[p].outstanding += Math.max(0, Number(inv.balance || 0));
      pools[p].collected += Number(inv.paidAmount || 0);
    });
    const verifiedPays: Record<FeePool, number> = { academic: 0, bus: 0, feeding: 0 };
    payments
      .filter((pay) => pay.status === 'verified')
      .forEach((pay) => {
        verifiedPays[resolvePaymentFeePool(pay, invoices)] += Number(pay.amount || 0);
      });
    (['academic', 'bus', 'feeding'] as FeePool[]).forEach((p) => {
      pools[p].collected = Math.max(pools[p].collected, verifiedPays[p]);
    });
    expenses.forEach((exp) => {
      pools[resolveExpenseFeePool(exp)].expenses += Number(exp.amount || 0);
    });
    return pools;
  }, [invoices, payments, expenses]);

  const paymentChannels = useMemo(() => {
    const grouped = new Map<string, { method: string; total: number; count: number }>();
    payments
      .filter((p) => p.status !== 'reversed')
      .forEach((p) => {
        const cur = grouped.get(p.method) || { method: p.method, total: 0, count: 0 };
        cur.total += Number(p.amount || 0);
        cur.count += 1;
        grouped.set(p.method, cur);
      });
    const list = Array.from(grouped.values()).sort((a, b) => b.total - a.total);
    const maxVal = Math.max(1, ...list.map((c) => c.total));
    return list.map((c) => ({
      ...c,
      pct: Math.max(8, Math.round((c.total / maxVal) * 100)),
      barColor: CHANNEL_BAR_COLORS[c.method] || 'bg-sky-500',
    }));
  }, [payments]);

  const cashflowChartData = useMemo(() => {
    const months = new Map<string, { ym: string; Collections: number; Expenses: number }>();
    payments
      .filter((p) => p.status !== 'reversed')
      .forEach((p) => {
        const ym = (p.paidAt || '').slice(0, 7);
        if (!ym) return;
        const row = months.get(ym) || { ym, Collections: 0, Expenses: 0 };
        row.Collections += Number(p.amount || 0);
        months.set(ym, row);
      });
    expenses.forEach((exp) => {
      const ym = (exp.date || '').slice(0, 7);
      if (!ym) return;
      const row = months.get(ym) || { ym, Collections: 0, Expenses: 0 };
      row.Expenses += Number(exp.amount || 0);
      months.set(ym, row);
    });
    const sorted = Array.from(months.values())
      .sort((a, b) => a.ym.localeCompare(b.ym))
      .slice(-6);
    if (sorted.length === 0) {
      return [
        { label: 'Billed vs Exp', Collections: totalBilled, Expenses: totalExpenses },
        { label: 'Collected vs Exp', Collections: totalCollected, Expenses: totalExpenses },
      ];
    }
    return sorted.map((item) => {
      const [y, m] = item.ym.split('-');
      return {
        label: m && y ? `${m}/${y}` : item.ym,
        Collections: item.Collections,
        Expenses: item.Expenses,
      };
    });
  }, [payments, expenses, totalBilled, totalCollected, totalExpenses]);

  const receivablesQueue = useMemo(() => {
    return invoices
      .filter((inv) => Number(inv.balance || 0) > 0)
      .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0))
      .slice(0, 6)
      .map((inv) => {
        const stu = students.find((s) => s.id === inv.studentId);
        const cls = classes.find((c) => c.id === stu?.classId);
        return {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          studentName: stu ? `${stu.firstName} ${stu.lastName}` : inv.studentId,
          className: cls?.name || 'Class',
          dueDate: inv.dueDate,
          balance: Number(inv.balance || 0),
        };
      });
  }, [invoices, students, classes]);

  const recentJournalSummary = useMemo(() => {
    return [...journalEntries]
      .sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''))
      .slice(0, 5)
      .map((je) => ({
        id: je.id,
        entryNumber: je.entryNumber,
        description: je.description,
        date: je.date || je.createdAt,
        totalAmount: je.lines.reduce((sum, l) => sum + Number(l.debit || 0), 0),
      }));
  }, [journalEntries]);

  return (
    <div className="space-y-5">
      {/* Top Treasury Efficiency Banner */}
      <Card className="p-5 border-t-2 border-t-rose-500">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
              <TrendingUp className="h-4 w-4" />
              <span>Bursar &amp; Treasury Command · {school.currency} Ledger</span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-950 dark:text-white">
              Financial &amp; Receivables Overview
            </h1>
            <p className="text-xs text-slate-500 dark:text-rose-200/60">
              Today&apos;s Verified Receipts:{' '}
              <strong className="font-mono text-slate-900 dark:text-white tabular-nums">
                {formatMoney(todayCollections, school.currency)}
              </strong>{' '}
              · Net Cash Position:{' '}
              <strong
                className={`font-mono tabular-nums ${
                  netCashflow >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(netCashflow, school.currency)}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => onNavigate('fees')} className="bg-rose-600 hover:bg-rose-500 text-white">
              <CreditCard className="h-3.5 w-3.5" /> Collect Fees
            </Button>
            <Button size="sm" variant="outline" onClick={() => onNavigate('accounting')}>
              <FileSpreadsheet className="h-3.5 w-3.5" /> General Ledger &amp; Expenses
            </Button>
            {school.smsCredits <= 10 && (
              <Button size="sm" variant="gold" onClick={onOpenTopUp}>
                <Coins className="h-3.5 w-3.5" /> Top Up SMS
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Segregated Fund Balances (Tuition vs Bus vs Feeding) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              Academic School Fees Pool
            </span>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-950 dark:text-white">
              {formatMoney(segregatedPools.academic.collected - segregatedPools.academic.expenses, school.currency)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-rose-200/55">
              In: {formatMoney(segregatedPools.academic.collected, school.currency)} · Due: {formatMoney(segregatedPools.academic.outstanding, school.currency)}
            </div>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <GraduationCap className="h-5 w-5" />
          </div>
        </Card>
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-400">
              Bus Fee Fund (Segregated 1040)
            </span>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-700 dark:text-sky-400">
              {formatMoney(segregatedPools.bus.collected - segregatedPools.bus.expenses, school.currency)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-rose-200/55">
              In: {formatMoney(segregatedPools.bus.collected, school.currency)} · Out: {formatMoney(segregatedPools.bus.expenses, school.currency)}
            </div>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
            <Bus className="h-5 w-5" />
          </div>
        </Card>
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
              Feeding Fee Fund (Segregated 1050)
            </span>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {formatMoney(segregatedPools.feeding.collected - segregatedPools.feeding.expenses, school.currency)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-rose-200/55">
              In: {formatMoney(segregatedPools.feeding.collected, school.currency)} · Out: {formatMoney(segregatedPools.feeding.expenses, school.currency)}
            </div>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Utensils className="h-5 w-5" />
          </div>
        </Card>
      </div>

      {/* 3 Financial Statement Panels (Distinct 3-Column Treasury Layout) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Receivables &amp; Recovery
            </span>
            <Banknote className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-500">Total Fee Collections</span>
              <span className="font-mono text-xl font-bold tabular-nums text-sky-700 dark:text-sky-400">
                {formatMoney(totalCollected, school.currency)}
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Recovery Progress</span>
                <span className="font-mono font-semibold tabular-nums">{collectionRatePct}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-rose-500 transition-all"
                  style={{ width: `${collectionRatePct}%` }}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-white/10">
              <div>
                <span className="block text-[11px] text-slate-500">Gross Billed</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatMoney(totalBilled, school.currency)}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[11px] text-slate-500">Outstanding AR</span>
                <span className="font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                  {formatMoney(totalOutstanding, school.currency)}
                </span>
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Collections by Payment Channel
            </span>
            <ArrowRightLeft className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          {paymentChannels.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No verified fee receipts recorded yet.
            </p>
          ) : (
            <div className="space-y-3">
              {paymentChannels.slice(0, 4).map((ch) => (
                <div key={ch.method} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200 truncate">
                      {ch.method === 'Cash' ? (
                        <Banknote className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                      ) : ch.method === 'Bank Transfer' ? (
                        <Landmark className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : (
                        <Smartphone className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      )}
                      <span className="truncate">{ch.method} ({ch.count})</span>
                    </span>
                    <span className="font-mono font-semibold tabular-nums shrink-0">
                      {formatMoney(ch.total, school.currency)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-white/[0.08] overflow-hidden">
                    <div className={`h-full rounded-full ${ch.barColor}`} style={{ width: `${ch.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Expenditure &amp; Double-Entry Books
            </span>
            <BookOpenCheck className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-500">Operating Expenses</span>
              <span className="font-mono text-xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
                {formatMoney(totalExpenses, school.currency)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-xs dark:bg-white/[0.04]">
              <div>
                <div className="font-mono text-base font-bold tabular-nums">{chartOfAccounts.length}</div>
                <div className="text-[11px] text-slate-500">GL Accounts</div>
              </div>
              <div>
                <div className="font-mono text-base font-bold tabular-nums">{journalEntries.length}</div>
                <div className="text-[11px] text-slate-500">Journals</div>
              </div>
              <div>
                <div className="font-mono text-base font-bold tabular-nums">{expenses.length}</div>
                <div className="text-[11px] text-slate-500">Vouchers</div>
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs dark:border-white/10">
              <span className="text-slate-500">Net Surplus / Deficit</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  netCashflow >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(netCashflow, school.currency)}
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Cashflow Comparison Chart + Recent Journal Entries */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                Monthly Cashflow: Collections vs Expenditure ({school.currency})
              </h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('accounting')}>
              Statements
            </Button>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cashflowChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#190f18',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '12px',
                    color: '#fff',
                    fontSize: '12px',
                  }}
                  formatter={(value) => formatMoney(Number(value ?? 0), school.currency)}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Collections" fill="#ec4899" radius={[5, 5, 0, 0]} maxBarSize={32} />
                <Bar dataKey="Expenses" fill="#fb923c" radius={[5, 5, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-5 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Recent Ledger Postings</h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('accounting')}>
              Open Journal
            </Button>
          </div>
          {recentJournalSummary.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No journal entries posted yet. Issue an invoice, fee receipt, or expense voucher to generate entries.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {recentJournalSummary.map((je) => (
                <div key={je.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {je.entryNumber}
                    </div>
                    <div className="text-slate-500 truncate">
                      {je.description} · {formatDate(je.date)}
                    </div>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-sky-700 dark:text-sky-400 shrink-0">
                    {formatMoney(je.totalAmount, school.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Row: Accounts Receivable Queue + Recent Expense Vouchers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                Accounts Receivable Queue
              </h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('fees')}>
              All Invoices
            </Button>
          </div>
          {receivablesQueue.length === 0 ? (
            <div className="py-6 flex flex-col items-center justify-center gap-1.5 text-center text-xs text-slate-500">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <span>All student fee invoices are settled.</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-rose-200/55">
                    <th className="py-2 pr-2">Invoice</th>
                    <th className="py-2 pr-2">Student</th>
                    <th className="py-2 pr-2">Balance</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {receivablesQueue.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 pr-2 font-mono text-slate-600 dark:text-slate-400">
                        {row.invoiceNumber}
                      </td>
                      <td className="py-2.5 pr-2">
                        <div className="font-medium text-slate-900 dark:text-white">{row.studentName}</div>
                        <div className="text-[11px] text-slate-500">{row.className}</div>
                      </td>
                      <td className="py-2.5 pr-2 font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                        <span className="inline-flex items-center gap-1">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>{formatMoney(row.balance, school.currency)}</span>
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onNavigate('fees')}
                          className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 cursor-pointer whitespace-nowrap"
                        >
                          <Zap className="h-3 w-3" /> Post Receipt
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                Recent Expense Vouchers
              </h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('accounting')}>
              Manage Expenses
            </Button>
          </div>
          {expenses.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No expense vouchers recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-rose-200/55">
                    <th className="py-2 pr-2">Voucher</th>
                    <th className="py-2 pr-2">Category &amp; Payee</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {[...expenses]
                    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
                    .slice(0, 6)
                    .map((exp) => (
                      <tr key={exp.id}>
                        <td className="py-2.5 pr-2 font-mono text-slate-600 dark:text-slate-400">
                          {exp.voucherNumber}
                        </td>
                        <td className="py-2.5 pr-2">
                          <div className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
                            <Receipt className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            <span>{exp.category}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {exp.supplierName || exp.description} · {formatDate(exp.date)}
                          </div>
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(exp.amount, school.currency)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
