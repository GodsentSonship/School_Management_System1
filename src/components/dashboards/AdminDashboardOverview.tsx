import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Bell,
  BookOpen,
  Building2,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Coins,
  CreditCard,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  Megaphone,
  MessageSquare,
  MessageSquareWarning,
  Palette,
  Receipt,
  Search,
  Settings,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import type {
  AcademicYear,
  AppNotification,
  ClassRoom,
  Employee,
  Exam,
  ExpenseRecord,
  Invoice,
  ParentComplaint,
  PaymentRecord,
  PlatformPricingRules,
  School,
  SmsLog,
  Student,
  Term,
} from '../../types/edugap';
import { resolveOwnerWhatsAppHref, WhatsAppButton, WhatsAppIcon } from '../../lib/whatsapp';
import { updateSchoolProfile } from '../../services/edugapService';
import {
  resolveExpenseFeePool,
  resolveInvoiceFeePool,
  resolvePaymentFeePool,
} from '../../lib/feeScheduleUtils';
import { formatDate, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card, Input, Select } from '../ui/Primitives';

const CLASS_BAR_COLORS = [
  'bg-rose-500',
  'bg-pink-500',
  'bg-fuchsia-500',
  'bg-sky-500',
  'bg-emerald-500',
  'bg-amber-400',
  'bg-violet-500',
];

type CashflowPoolTab = 'all' | 'academic' | 'bus' | 'feeding' | 'expenses';

interface AdminDashboardOverviewProps {
  school: School;
  greetingName?: string;
  students: Student[];
  classes: ClassRoom[];
  employees: Employee[];
  exams: Exam[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  notifications: AppNotification[];
  complaints: ParentComplaint[];
  smsLogs: SmsLog[];
  academicYears: AcademicYear[];
  terms: Term[];
  classFilter: string;
  onChangeClassFilter: (val: string) => void;
  seeding: boolean;
  onSeedDemo: () => void;
  onPopulateClassesSubjects?: () => void;
  isAdminOrOwner: boolean;
  isFinanceRole: boolean;
  showAdminActivationBanner: boolean;
  activationDismissed: boolean;
  completingActivation: boolean;
  onCompleteActivation: () => Promise<void>;
  onOpenTopUp: () => void;
  onNavigate: (nav: string) => void;
  ownerPricingRules?: PlatformPricingRules;
  canChatCeo?: boolean;
}

interface AdminLedgerRow {
  id: string;
  kind: 'invoice' | 'payment' | 'expense';
  refNo: string;
  typeLabel: string;
  amount: number;
  status: 'Paid' | 'Due' | 'Expense';
  party: string;
  dateIso: string;
  actionNav: string;
}

export const AdminDashboardOverview: React.FC<AdminDashboardOverviewProps> = ({
  school,
  greetingName,
  students,
  classes,
  employees,
  exams,
  invoices,
  payments,
  expenses,
  notifications,
  complaints,
  smsLogs,
  academicYears,
  terms,
  classFilter,
  onChangeClassFilter,
  seeding,
  onSeedDemo,
  onPopulateClassesSubjects,
  isAdminOrOwner,
  isFinanceRole,
  showAdminActivationBanner,
  activationDismissed,
  completingActivation,
  onCompleteActivation,
  onOpenTopUp,
  onNavigate,
  ownerPricingRules,
  canChatCeo = false,
}) => {
  const ownerWhatsAppHref = resolveOwnerWhatsAppHref(
    ownerPricingRules,
    `Hello CEO of EduGap, I am contacting you regarding ${school.name} (${school.schoolCode}). I need assistance.`
  );
  const [cashflowTab, setCashflowTab] = useState<CashflowPoolTab>('all');
  const [ledgerIdQuery, setLedgerIdQuery] = useState('');
  const [ledgerDateQuery, setLedgerDateQuery] = useState('');
  const [ledgerStatusFilter, setLedgerStatusFilter] = useState<'all' | 'Paid' | 'Due' | 'Expense'>('all');
  const [appliedSearch, setAppliedSearch] = useState({ id: '', date: '' });

  const scopedStudents = useMemo(
    () => (classFilter === 'all' ? students : students.filter((s) => s.classId === classFilter)),
    [students, classFilter]
  );
  const activeScopedStudents = useMemo(
    () => scopedStudents.filter((s) => s.status === 'active'),
    [scopedStudents]
  );
  const maleCount = scopedStudents.filter((s) => s.gender === 'Male').length;
  const femaleCount = scopedStudents.filter((s) => s.gender === 'Female').length;
  const today = new Date().toISOString().slice(0, 10);

  const totalBilled = invoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const totalCollected = invoices.reduce((s, i) => s + Number(i.paidAmount || 0), 0);
  const todayCollected = payments
    .filter((p) => (p.paidAt || '').slice(0, 10) === today)
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const totalOutstanding = invoices.reduce((s, i) => s + Math.max(0, Number(i.balance || 0)), 0);
  const unpaidInvoicesCount = invoices.filter((i) => Number(i.balance || 0) > 0).length;
  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
  const publishedExamsCount = exams.filter((e) => e.status === 'published' || e.status === 'locked').length;
  const collectionRatePct = totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 100)) : 0;

  // Segregated pool totals matching school fee governance rules
  const poolStats = useMemo(() => {
    const academicCollected = invoices
      .filter((i) => resolveInvoiceFeePool(i) === 'academic')
      .reduce((s, i) => s + Number(i.paidAmount || 0), 0);
    const busCollected = invoices
      .filter((i) => resolveInvoiceFeePool(i) === 'bus')
      .reduce((s, i) => s + Number(i.paidAmount || 0), 0);
    const feedingCollected = invoices
      .filter((i) => resolveInvoiceFeePool(i) === 'feeding')
      .reduce((s, i) => s + Number(i.paidAmount || 0), 0);

    return {
      all: totalCollected,
      academic: academicCollected,
      bus: busCollected,
      feeding: feedingCollected,
      expenses: totalExpenses,
    };
  }, [invoices, totalCollected, totalExpenses]);

  const cashflowSeries = useMemo(() => {
    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    if (cashflowTab === 'expenses') {
      const grouped = new Map<string, number>();
      expenses.forEach((exp) => {
        const ym = (exp.date || '').slice(0, 7);
        if (!ym) return;
        grouped.set(ym, (grouped.get(ym) || 0) + Number(exp.amount || 0));
      });
      const keys = Array.from(grouped.keys()).sort().slice(-7);
      if (keys.length === 0) {
        return [
          { label: 'Budget', Value: 0 },
          { label: 'Outflow', Value: totalExpenses },
        ];
      }
      if (keys.length === 1) {
        const [y, m] = keys[0].split('-');
        const label = MONTH_NAMES[Math.max(0, Number(m) - 1)] || keys[0];
        return [
          { label: 'Prior', Value: 0 },
          { label: `${label} ${y.slice(-2)}`, Value: grouped.get(keys[0]) || 0 },
        ];
      }
      return keys.map((ym) => {
        const [y, m] = ym.split('-');
        const monthText = MONTH_NAMES[Math.max(0, Number(m) - 1)] || ym;
        return { label: `${monthText} '${y.slice(-2)}`, Value: grouped.get(ym) || 0 };
      });
    }

    const filteredPayments = payments.filter((p) => {
      if (cashflowTab === 'all') return true;
      return resolvePaymentFeePool(p, invoices) === cashflowTab;
    });

    const grouped = new Map<string, number>();
    filteredPayments.forEach((p) => {
      const ym = (p.paidAt || '').slice(0, 7);
      if (!ym) return;
      grouped.set(ym, (grouped.get(ym) || 0) + Number(p.amount || 0));
    });

    const keys = Array.from(grouped.keys()).sort().slice(-7);
    if (keys.length === 0) {
      return [
        { label: 'Opening', Value: 0 },
        { label: 'Collected', Value: poolStats[cashflowTab] },
        { label: 'Billed', Value: totalBilled },
      ];
    }
    if (keys.length === 1) {
      const [y, m] = keys[0].split('-');
      const monthText = MONTH_NAMES[Math.max(0, Number(m) - 1)] || keys[0];
      return [
        { label: 'Opening', Value: 0 },
        { label: `${monthText} '${y.slice(-2)}`, Value: grouped.get(keys[0]) || 0 },
      ];
    }
    return keys.map((ym) => {
      const [y, m] = ym.split('-');
      const monthText = MONTH_NAMES[Math.max(0, Number(m) - 1)] || ym;
      return { label: `${monthText} '${y.slice(-2)}`, Value: grouped.get(ym) || 0 };
    });
  }, [cashflowTab, payments, invoices, expenses, poolStats, totalBilled, totalExpenses]);

  const classEnrollmentBars = useMemo(() => {
    const rows = classes.map((c, idx) => ({
      id: c.id,
      name: c.name,
      count: students.filter((s) => s.classId === c.id && s.status === 'active').length,
      colorClass: CLASS_BAR_COLORS[idx % CLASS_BAR_COLORS.length],
    }));
    const maxCount = Math.max(1, ...rows.map((r) => r.count));
    return rows.map((r) => ({
      ...r,
      pct: r.count > 0 ? Math.max(6, Math.round((r.count / maxCount) * 100)) : 0,
    }));
  }, [classes, students]);

  const studentNameMap = useMemo(
    () => new Map(students.map((s) => [s.id, `${s.firstName} ${s.lastName}`])),
    [students]
  );

  const noticeFeed = useMemo(() => {
    const items: {
      id: string;
      kind: 'complaint' | 'notification' | 'sms';
      date: string;
      author: string;
      authorClass: string;
      title: string;
      body: string;
      nav: string;
    }[] = [];

    complaints.slice(0, 4).forEach((c) => {
      items.push({
        id: `cmp-${c.id}`,
        kind: 'complaint',
        date: c.createdAt,
        author: c.submittedByEmail || 'Parent Inquiry',
        authorClass: 'text-rose-600 dark:text-rose-400',
        title: c.subject,
        body: c.message || `${c.category} · Status: ${c.status}`,
        nav: 'complaints',
      });
    });

    notifications.slice(0, 6).forEach((n) => {
      items.push({
        id: `not-${n.id}`,
        kind: 'notification',
        date: n.createdAt,
        author: n.category || 'School Administration',
        authorClass: 'text-amber-600 dark:text-amber-400',
        title: n.title,
        body: n.body,
        nav: 'sms',
      });
    });

    smsLogs.slice(0, 4).forEach((s) => {
      items.push({
        id: `sms-${s.id}`,
        kind: 'sms',
        date: s.createdAt,
        author: `SMS Dispatch (${s.status})`,
        authorClass: 'text-emerald-600 dark:text-emerald-400',
        title: `${s.recipientCount} recipient(s)`,
        body: s.message,
        nav: 'sms',
      });
    });

    return items
      .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime())
      .slice(0, 8);
  }, [complaints, notifications, smsLogs]);

  const ledgerRows = useMemo(() => {
    const rows: AdminLedgerRow[] = [];

    invoices.forEach((inv) => {
      const stuName = studentNameMap.get(inv.studentId) || inv.studentId;
      const isDue = Number(inv.balance || 0) > 0;
      rows.push({
        id: `inv-${inv.id}`,
        kind: 'invoice',
        refNo: inv.invoiceNumber,
        typeLabel: inv.items?.[0]?.label || 'Termly Fee Bill',
        amount: Number(isDue ? inv.balance : inv.totalAmount || 0),
        status: isDue ? 'Due' : 'Paid',
        party: stuName,
        dateIso: inv.dueDate || inv.createdAt,
        actionNav: 'fees',
      });
    });

    payments.forEach((pay) => {
      const stuName = studentNameMap.get(pay.studentId) || pay.studentId;
      rows.push({
        id: `pay-${pay.id}`,
        kind: 'payment',
        refNo: pay.reference,
        typeLabel: `Fee Receipt (${pay.method})`,
        amount: Number(pay.amount || 0),
        status: pay.status === 'failed' || pay.status === 'reversed' ? 'Due' : 'Paid',
        party: stuName,
        dateIso: pay.paidAt,
        actionNav: 'fees',
      });
    });

    expenses.forEach((exp) => {
      const poolTag = resolveExpenseFeePool(exp);
      rows.push({
        id: `exp-${exp.id}`,
        kind: 'expense',
        refNo: exp.voucherNumber || exp.id.slice(-6).toUpperCase(),
        typeLabel: `${exp.category || exp.description}${poolTag !== 'academic' ? ` (${poolTag})` : ''}`,
        amount: Number(exp.amount || 0),
        status: 'Expense',
        party: exp.supplierName || 'School Operations',
        dateIso: exp.date,
        actionNav: 'accounting',
      });
    });

    const idQ = (appliedSearch.id || ledgerIdQuery).trim().toLowerCase();
    const dateQ = (appliedSearch.date || ledgerDateQuery).trim().toLowerCase();

    return rows
      .filter((r) => {
        if (ledgerStatusFilter !== 'all' && r.status !== ledgerStatusFilter) return false;
        if (
          idQ &&
          !r.refNo.toLowerCase().includes(idQ) &&
          !r.party.toLowerCase().includes(idQ) &&
          !r.typeLabel.toLowerCase().includes(idQ)
        ) {
          return false;
        }
        if (
          dateQ &&
          !String(r.dateIso || '').toLowerCase().includes(dateQ) &&
          !formatDate(r.dateIso).toLowerCase().includes(dateQ)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.dateIso || 0).getTime() - new Date(a.dateIso || 0).getTime());
  }, [invoices, payments, expenses, studentNameMap, ledgerStatusFilter, appliedSearch, ledgerIdQuery, ledgerDateQuery]);

  const headName = employees.find((e) =>
    /head|principal|proprietor|administrator/i.test(e.roleTitle)
  )?.fullName;

  const firstName = (greetingName || headName || 'Administrator').trim().split(' ')[0];
  const hour = new Date().getHours();
  const timeGreeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // Semicircular SVG arc gauge math (180 degrees from left to right)
  const radius = 82;
  const semiCircumference = Math.PI * radius;
  const targetOffset = semiCircumference * (1 - collectionRatePct / 100);

  return (
    <div className="space-y-6">
      {/* Executive Greeting & Action Header matching Video V40 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            {timeGreeting}, {firstName}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-rose-200/60">
            <span className="font-semibold text-slate-700 dark:text-rose-100">{school.name}</span>
            <span>·</span>
            <span className="font-mono">{school.schoolCode}</span>
            <span>·</span>
            <span>
              {academicYears[0]?.name || 'Current Session'}
              {terms[0]?.name ? ` · ${terms[0].name}` : ''}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Select
            className="w-40 h-9 text-xs"
            value={classFilter}
            onChange={(e) => onChangeClassFilter(e.target.value)}
          >
            <option value="all">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>

          {isAdminOrOwner && (
            <Button
              size="sm"
              variant="outline"
              disabled={seeding && !onPopulateClassesSubjects}
              onClick={onPopulateClassesSubjects || onSeedDemo}
            >
              {seeding && !onPopulateClassesSubjects ? 'Populating...' : 'Populate Classes & Subjects'}
            </Button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 px-4 text-xs font-semibold text-white shadow-md shadow-rose-950/25 hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5" /> New Admission
          </button>

          {canChatCeo && ownerWhatsAppHref && (
            <WhatsAppButton
              href={ownerWhatsAppHref}
              label="Chat CEO of EduGap"
              size="sm"
              className="rounded-xl shadow-sm"
              title="Chat with the CEO of EduGap via WhatsApp"
            />
          )}
        </div>
      </div>

      {/* Onboarding & SMS Banners */}
      {isAdminOrOwner &&
        !activationDismissed &&
        (school.adminActivationCompleted === false || showAdminActivationBanner) && (
          <Card className="p-5 border-emerald-300/80 bg-emerald-50/70 dark:border-emerald-500/25 dark:bg-emerald-950/20 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                    Welcome, School Administrator — Complete Your School Onboarding Checklist
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Your school tenant <strong>{school.name}</strong> ({school.schoolCode}) is approved and active.
                  </p>
                </div>
              </div>
              <Button size="sm" disabled={completingActivation} onClick={onCompleteActivation}>
                {completingActivation ? 'Saving...' : 'Complete Activation'}
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/25 bg-white dark:bg-[#120911] p-3 space-y-1">
                <div className="font-semibold text-emerald-800 dark:text-emerald-300">1. Admin Account Active</div>
                <p className="text-slate-500 dark:text-rose-200/55">Credentials and tenant permissions verified.</p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#120911] p-3 flex flex-col justify-between gap-2">
                <div>
                  <div className="font-semibold">2. School Details &amp; Logo</div>
                  <p className="text-slate-500 dark:text-rose-200/55">Verify logo, address, currency &amp; Sender ID.</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => onNavigate('settings')}>
                  Open Settings
                </Button>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#120911] p-3 flex flex-col justify-between gap-2">
                <div>
                  <div className="font-semibold">3. Classes &amp; Subjects</div>
                  <p className="text-slate-500 dark:text-rose-200/55">Confirm departments, classes &amp; subjects.</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => onNavigate('academics')}>
                  Open Academics
                </Button>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#120911] p-3 flex flex-col justify-between gap-2">
                <div>
                  <div className="font-semibold">4. Staff Join Links</div>
                  <p className="text-slate-500 dark:text-rose-200/55">Invite teachers and staff securely.</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => onNavigate('hr_payroll')}>
                  Staff &amp; HR
                </Button>
              </div>
            </div>
          </Card>
        )}

      {isFinanceRole && school.smsCredits <= 10 && (
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3 border-amber-300 bg-amber-50/70 dark:border-amber-500/25 dark:bg-amber-950/20">
          <div className="flex items-center gap-2.5 text-xs">
            <Coins className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {school.smsCredits <= 0 ? 'SMS credit limit reached' : 'Low SMS credits'}:{' '}
              <strong className="font-mono tabular-nums">
                {school.smsCredits} / {school.smsLimit ?? 100}
              </strong>{' '}
              credits remaining.
            </span>
          </div>
          <Button size="sm" variant="gold" onClick={onOpenTopUp}>
            <Coins className="h-3.5 w-3.5" /> Top Up SMS Package
          </Button>
        </Card>
      )}

      {/* TOP 12-COLUMN EXECUTIVE SPLIT (7 Cols Cashflow Area Chart + 5 Cols Collection Target Gauge) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left 7 Cols: Segregated Cashflow Hero Chart */}
        <Card className="xl:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-rose-200/60">
                <Coins className="h-4 w-4 text-rose-500" />
                <span>
                  {cashflowTab === 'expenses'
                    ? 'Total Operating Expenses'
                    : cashflowTab === 'bus'
                      ? 'Bus Fund Collections'
                      : cashflowTab === 'feeding'
                        ? 'Feeding Fund Collections'
                        : cashflowTab === 'academic'
                          ? 'Academic Fee Collections'
                          : 'Cashflow & Collections'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(cashflowTab === 'expenses' ? 'accounting' : 'fees')}
                className="text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400 cursor-pointer whitespace-nowrap"
              >
                Open Ledger →
              </button>
            </div>

            <div className="flex flex-wrap items-baseline gap-3">
              <span className="font-display text-3xl sm:text-4xl font-bold tracking-tight tabular-nums text-slate-950 dark:text-white">
                {formatMoney(poolStats[cashflowTab], school.currency)}
              </span>
              {cashflowTab !== 'expenses' && (
                <span className="text-xs text-slate-500 dark:text-rose-200/55 tabular-nums">
                  Today: <strong className="text-emerald-600 dark:text-emerald-400">+{formatMoney(todayCollected, school.currency)}</strong>
                </span>
              )}
            </div>

            {/* Underline Tabs matching V40 Video */}
            <div className="flex flex-wrap items-center gap-5 border-b border-slate-200 dark:border-white/10 pt-1">
              {(
                [
                  { id: 'all', label: 'All Funds' },
                  { id: 'academic', label: 'Academic Fees' },
                  { id: 'bus', label: 'Bus Fund' },
                  { id: 'feeding', label: 'Feeding Fund' },
                  { id: 'expenses', label: 'Expenses' },
                ] as { id: CashflowPoolTab; label: string }[]
              ).map((t) => {
                const isActive = cashflowTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCashflowTab(t.id)}
                    className={`pb-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap -mb-px ${
                      isActive
                        ? 'border-b-2 border-rose-500 text-slate-950 dark:text-white font-semibold'
                        : 'text-slate-500 hover:text-slate-800 dark:text-rose-200/50 dark:hover:text-rose-100'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Smooth Translucent Rose-Plum Area Chart */}
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={cashflowSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="cashflowRoseGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ec4899" stopOpacity={0.42} />
                    <stop offset="95%" stopColor="#ec4899" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#9ca3af' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#9ca3af' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#190f18',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '12px',
                    color: '#fff',
                    fontSize: '12px',
                  }}
                  formatter={(value) => [formatMoney(Number(value ?? 0), school.currency), 'Amount']}
                />
                <Area
                  type="monotone"
                  dataKey="Value"
                  stroke="#f472b6"
                  strokeWidth={2.5}
                  fill="url(#cashflowRoseGradient)"
                  activeDot={{ r: 5, fill: '#ec4899', stroke: '#fff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Right 5 Cols: Collection Target Semicircular Gauge */}
        <Card className="xl:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-rose-200/60">
              <Receipt className="h-4 w-4 text-rose-500" />
              <span>Term Fee Collection Target</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('fees')}
              className="text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400 cursor-pointer whitespace-nowrap"
            >
              Collect Fees →
            </button>
          </div>

          <div className="flex flex-col items-center justify-center py-2">
            <svg viewBox="0 0 220 124" className="w-full max-w-[260px] overflow-visible" aria-label={`Fee collection target ${collectionRatePct}%`}>
              <defs>
                <linearGradient id="gaugeRoseGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#fb7185" />
                  <stop offset="60%" stopColor="#ec4899" />
                  <stop offset="100%" stopColor="#a855f7" />
                </linearGradient>
              </defs>
              {/* Subtle outer tick arc */}
              <path
                d="M 18 110 A 92 92 0 0 1 202 110"
                fill="none"
                stroke="currentColor"
                strokeOpacity={0.14}
                strokeWidth={2}
                strokeDasharray="2 7"
              />
              {/* Background gauge track */}
              <path
                d="M 28 110 A 82 82 0 0 1 192 110"
                fill="none"
                stroke="currentColor"
                strokeOpacity={0.1}
                strokeWidth={14}
                strokeLinecap="round"
              />
              {/* Active progress arc */}
              <path
                d="M 28 110 A 82 82 0 0 1 192 110"
                fill="none"
                stroke="url(#gaugeRoseGrad)"
                strokeWidth={14}
                strokeLinecap="round"
                strokeDasharray={semiCircumference}
                strokeDashoffset={targetOffset}
              />
              <text
                x="110"
                y="88"
                textAnchor="middle"
                className="fill-slate-950 dark:fill-white font-display text-[30px] font-bold"
              >
                {collectionRatePct}%
              </text>
              <text
                x="110"
                y="108"
                textAnchor="middle"
                className="fill-slate-500 dark:fill-rose-200/55 text-[11px]"
              >
                of billed fees recovered
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t border-slate-200/80 dark:border-white/10 pt-4">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-rose-200/55">Collected</div>
              <div className="font-display text-sm font-bold tabular-nums text-slate-950 dark:text-white truncate mt-0.5">
                {formatMoney(totalCollected, school.currency)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-rose-200/55">Pending Arrears</div>
              <div className="font-display text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400 truncate mt-0.5">
                {formatMoney(totalOutstanding, school.currency)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-rose-200/55">Total Billed</div>
              <div className="font-display text-sm font-bold tabular-nums text-slate-950 dark:text-white truncate mt-0.5">
                {formatMoney(totalBilled, school.currency)}
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* MIDDLE 3-COLUMN SUMMARY ROW (Enrollment + Staff & Exams + School Identity & Shortcuts) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <button
          type="button"
          onClick={() => onNavigate('students')}
          className="text-left rounded-xl border border-slate-200 bg-white p-5 hover:border-rose-300 dark:border-white/10 dark:bg-[#190f18] dark:hover:border-rose-400/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-rose-200/60">
            <span className="flex items-center gap-2">
              <GraduationCap className="h-4 w-4 text-rose-500" />
              <span>Active Students</span>
            </span>
            <span className="font-mono text-[11px]">{classes.length} Classes</span>
          </div>
          <div className="mt-3 font-display text-3xl font-bold tabular-nums text-slate-950 dark:text-white">
            {activeScopedStudents.length.toLocaleString()}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-rose-200/55 tabular-nums">
            {maleCount} Boys · {femaleCount} Girls enrolled
          </div>
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#190f18] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-rose-200/60">
            <span className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-rose-500" />
              <span>Staff, Exams &amp; Billing</span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('hr_payroll')}
              className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              Roster →
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('hr_payroll')}
              className="text-left rounded-lg p-1.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] cursor-pointer"
            >
              <div className="font-display text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                {employees.length}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-rose-200/55">Staff</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('examinations')}
              className="text-left rounded-lg p-1.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] cursor-pointer"
            >
              <div className="font-display text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                {publishedExamsCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-rose-200/55">Exams</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('fees')}
              className="text-left rounded-lg p-1.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] cursor-pointer"
            >
              <div className="font-display text-xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
                {unpaidInvoicesCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-rose-200/55">Due Bills</div>
            </button>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-rose-200/50 tabular-nums">
            SMS Credits Remaining: <strong className="text-slate-800 dark:text-rose-100">{school.smsCredits} / {school.smsLimit ?? 100}</strong>
          </div>
        </div>

        <Card className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {school.logoUrl ? (
              <img
                src={school.logoUrl}
                alt={school.name}
                referrerPolicy="no-referrer"
                className="h-11 w-11 rounded-xl object-contain border border-slate-200 bg-white p-1 shrink-0 dark:border-white/15"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-700 text-white font-display text-base font-bold">
                {getInitials(school.name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-950 dark:text-white truncate">{school.name}</div>
              <div className="text-[11px] text-slate-500 dark:text-rose-200/55 truncate flex items-center gap-1">
                <Layers className="h-3 w-3 shrink-0" />
                <span>{school.schoolType} · {headName || school.town || 'Administration'}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5 pt-1">
            {[
              { nav: 'students', label: 'Pupils', icon: Users },
              { nav: 'fees', label: 'Fees', icon: CreditCard },
              { nav: 'document_designer', label: 'Studio', icon: Palette },
              { nav: 'settings', label: 'Setup', icon: Settings },
            ].map((tool) => (
              <button
                key={tool.nav}
                type="button"
                onClick={() => onNavigate(tool.nav)}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50/70 py-2 text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-rose-100/80 dark:hover:border-rose-400/40 dark:hover:bg-rose-500/15 dark:hover:text-white transition-colors cursor-pointer"
              >
                <tool.icon className="h-3.5 w-3.5" />
                <span className="text-[10px] font-medium">{tool.label}</span>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* LOWER SPLIT: Notice Board + Searchable Financial & Expenses Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <Card className="xl:col-span-5 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-white/10">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-rose-500" />
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">Notice Board</h3>
            </div>
            <div className="flex items-center gap-2">
              {complaints.filter((c) => c.status === 'open').length > 0 && (
                <Button size="sm" variant="outline" onClick={() => onNavigate('complaints')}>
                  <MessageSquareWarning className="h-3.5 w-3.5" /> Inbox ({complaints.filter((c) => c.status === 'open').length})
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => onNavigate('sms')}>
                <MessageSquare className="h-3.5 w-3.5" /> Alerts
              </Button>
            </div>
          </div>

          {noticeFeed.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-rose-200/50">
              No notices, parent inquiries, or SMS alerts recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/10 max-h-72 overflow-y-auto pr-1">
              {noticeFeed.map((item) => (
                <div
                  key={item.id}
                  onClick={() => onNavigate(item.nav)}
                  className="py-3 space-y-1 text-xs cursor-pointer hover:bg-slate-50/70 dark:hover:bg-white/[0.03] rounded-lg px-2 transition-colors"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 dark:text-rose-200/45">
                    <Calendar className="h-3 w-3 shrink-0" />
                    <span>{item.date ? formatDate(item.date) : 'Recent'}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.kind === 'complaint' ? (
                      <MessageSquareWarning className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                    ) : item.kind === 'sms' ? (
                      <MessageSquare className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <Megaphone className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                    )}
                    <span className={`font-semibold ${item.authorClass}`}>{item.author}</span>
                    <span className="font-semibold text-slate-900 dark:text-white">· {item.title}</span>
                  </div>
                  <p className="text-slate-600 dark:text-rose-100/70 leading-relaxed line-clamp-2 pl-5">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-7 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-rose-500" />
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                All Fees, Receipts &amp; Expenses
              </h3>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedSearch({ id: ledgerIdQuery, date: ledgerDateQuery });
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <Input
                className="h-8 w-32 rounded-full text-xs"
                placeholder="Search ID ..."
                value={ledgerIdQuery}
                onChange={(e) => setLedgerIdQuery(e.target.value)}
              />
              <Input
                className="h-8 w-32 rounded-full text-xs"
                placeholder="Date ..."
                value={ledgerDateQuery}
                onChange={(e) => setLedgerDateQuery(e.target.value)}
              />
              <Select
                className="h-8 w-24 text-xs"
                value={ledgerStatusFilter}
                onChange={(e) =>
                  setLedgerStatusFilter(e.target.value as 'all' | 'Paid' | 'Due' | 'Expense')
                }
              >
                <option value="all">All</option>
                <option value="Due">Due</option>
                <option value="Paid">Paid</option>
                <option value="Expense">Expense</option>
              </Select>
              <button
                type="submit"
                className="inline-flex h-8 items-center gap-1 rounded-full bg-rose-600 px-3.5 text-[11px] font-bold uppercase tracking-wide text-white hover:bg-rose-500 cursor-pointer whitespace-nowrap"
              >
                <Search className="h-3 w-3" /> Search
              </button>
            </form>
          </div>

          {ledgerRows.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-rose-200/50">
              No fee bills, payment receipts, or expenses match your filter.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-[11px] font-semibold text-slate-600 dark:text-rose-200/55">
                    <th className="py-2 pr-3">ID No</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Student / Vendor</th>
                    <th className="py-2 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {ledgerRows.slice(0, 15).map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => onNavigate(row.actionNav)}
                      className="hover:bg-slate-50 dark:hover:bg-white/[0.03] cursor-pointer"
                    >
                      <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800 dark:text-rose-100 whitespace-nowrap">
                        {row.refNo}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700 dark:text-rose-100/80 max-w-[165px]">
                        <span className="inline-flex items-center gap-1.5 truncate max-w-full">
                          {row.kind === 'payment' ? (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                          ) : row.kind === 'expense' ? (
                            <ArrowUpRight className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                          )}
                          <span className="truncate">{row.typeLabel}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-semibold tabular-nums whitespace-nowrap text-slate-900 dark:text-white">
                        {formatMoney(row.amount, school.currency)}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            row.status === 'Paid'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : row.status === 'Due'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {row.status === 'Paid' ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                          ) : row.status === 'Due' ? (
                            <AlertCircle className="h-3 w-3 shrink-0" />
                          ) : (
                            <Wallet className="h-3 w-3 shrink-0" />
                          )}
                          <span>{row.status}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-rose-200/65 max-w-[140px] truncate">
                        {row.party}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[11px] text-slate-500 dark:text-rose-200/50 whitespace-nowrap">
                        {row.dateIso ? formatDate(row.dateIso) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Students by Class + Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-5 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-rose-500" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Students by Class</h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('academics')}>
              Manage Classes
            </Button>
          </div>
          {classEnrollmentBars.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-rose-200/50 gap-2">
              <p>No classes configured yet.</p>
              <Button size="sm" variant="outline" onClick={() => onNavigate('academics')}>
                Set Up Classes
              </Button>
            </div>
          ) : (
            <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
              {classEnrollmentBars.map((cls) => (
                <div key={cls.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-rose-100/90 truncate">
                      {cls.name}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {cls.count}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${cls.colorClass}`}
                      style={{ width: `${cls.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-7 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Zap className="h-4 w-4 text-rose-500" />
            <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Quick Workspace Shortcuts</h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { nav: 'students', label: 'New Admission', icon: UserPlus },
              { nav: 'fees', label: 'Collect Fees', icon: CreditCard },
              { nav: 'attendance', label: 'Attendance', icon: CalendarCheck },
              { nav: 'sms', label: 'Bulk SMS', icon: MessageSquare },
              { nav: 'accounting', label: 'Add Expense', icon: FileSpreadsheet },
              { nav: 'academics', label: 'Timetables', icon: BookOpen },
              { nav: 'hr_payroll', label: 'Staff & Payroll', icon: Award },
              { nav: 'document_designer', label: 'Report Studio', icon: Palette },
            ].map((item) => (
              <button
                key={item.nav}
                type="button"
                onClick={() => onNavigate(item.nav)}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-rose-50 hover:border-rose-300 dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-rose-500/15 dark:hover:border-rose-400/40 transition-colors cursor-pointer"
              >
                <item.icon className="h-5 w-5 text-rose-500 dark:text-rose-400" />
                <span className="text-xs font-semibold text-slate-800 dark:text-rose-100 whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            ))}
            {canChatCeo && ownerWhatsAppHref && (
              <a
                href={ownerWhatsAppHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-center hover:bg-emerald-100 hover:border-emerald-400 dark:border-emerald-800 dark:bg-emerald-950/35 dark:hover:bg-emerald-900/40 transition-colors"
              >
                <WhatsAppIcon className="h-5 w-5 text-[#16a34a] dark:text-emerald-400" />
                <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 whitespace-nowrap">
                  Chat CEO of EduGap
                </span>
              </a>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};

export async function handleAdminCompleteActivation(
  schoolId: string,
  onDone: () => void
) {
  await updateSchoolProfile(schoolId, { adminActivationCompleted: true });
  onDone();
}
