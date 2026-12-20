import React, { useMemo } from 'react';
import {
  Briefcase,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Coins,
  Receipt,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  Employee,
  PayrollRun,
  School,
} from '../../types/edugap';
import { formatDate, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card } from '../ui/Primitives';

interface HrDashboardProps {
  school: School;
  employees: Employee[];
  payrollRuns: PayrollRun[];
  attendance: AttendanceRecord[];
  onNavigate: (nav: 'hr_payroll' | 'attendance' | 'welfare_clinic' | 'chat_room') => void;
}

const DEPT_COLORS = [
  'bg-violet-600',
  'bg-fuchsia-600',
  'bg-indigo-600',
  'bg-purple-500',
  'bg-pink-600',
];

export const HrDashboard: React.FC<HrDashboardProps> = ({
  school,
  employees,
  payrollRuns,
  attendance,
  onNavigate,
}) => {
  const today = new Date().toISOString().slice(0, 10);

  const activeStaff = useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees]
  );
  const onLeaveStaff = useMemo(
    () => employees.filter((e) => e.status === 'on_leave'),
    [employees]
  );
  const teachingCount = useMemo(
    () => employees.filter((e) => e.category === 'Teaching').length,
    [employees]
  );
  const nonTeachingCount = employees.length - teachingCount;

  const todayStaffAttendance = useMemo(
    () => attendance.filter((a) => a.type === 'staff' && a.date === today),
    [attendance, today]
  );
  const staffPresentToday = useMemo(
    () => todayStaffAttendance.filter((a) => a.status === 'present' || a.status === 'late').length,
    [todayStaffAttendance]
  );

  const latestPayroll = useMemo(() => {
    if (payrollRuns.length === 0) return null;
    return [...payrollRuns].sort((a, b) => (b.month || '').localeCompare(a.month || ''))[0];
  }, [payrollRuns]);

  const monthlyPayrollEstimate = useMemo(
    () =>
      activeStaff.reduce(
        (sum, emp) =>
          sum + Math.max(0, Number(emp.basicSalary || 0) + Number(emp.allowances || 0) - Number(emp.deductions || 0)),
        0
      ),
    [activeStaff]
  );

  const departmentBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    employees.forEach((emp) => {
      const dept = emp.department || 'General';
      map.set(dept, (map.get(dept) || 0) + 1);
    });
    const list = Array.from(map.entries())
      .map(([department, count], idx) => ({
        department,
        count,
        color: DEPT_COLORS[idx % DEPT_COLORS.length],
      }))
      .sort((a, b) => b.count - a.count);
    const max = Math.max(1, ...list.map((d) => d.count));
    return list.map((d) => ({
      ...d,
      pct: Math.max(8, Math.round((d.count / max) * 100)),
    }));
  }, [employees]);

  const contractMix = useMemo(() => {
    return {
      fullTime: employees.filter((e) => e.contractType === 'Full-Time').length,
      partTime: employees.filter((e) => e.contractType === 'Part-Time').length,
      contract: employees.filter((e) => e.contractType === 'Contract').length,
    };
  }, [employees]);

  return (
    <div className="space-y-5">
      {/* Workforce Hero Action Strip */}
      <Card className="p-5 border-t-2 border-t-rose-500">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
              <Briefcase className="h-4 w-4" />
              <span>Human Resources &amp; Staff Payroll Hub · {school.name}</span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-950 dark:text-white">
              People Operations &amp; Workforce Roster
            </h1>
            <p className="text-xs text-slate-500 dark:text-rose-200/60">
              Total Staff: <strong className="font-mono text-slate-900 dark:text-white">{employees.length}</strong>{' '}
              ({teachingCount} Teaching · {nonTeachingCount} Non-Teaching) · Est. Net Payroll:{' '}
              <strong className="font-mono text-rose-600 dark:text-rose-400">
                {formatMoney(latestPayroll ? latestPayroll.totalNet : monthlyPayrollEstimate, school.currency)}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => onNavigate('hr_payroll')} className="bg-rose-600 hover:bg-rose-500 text-white">
              <UserPlus className="h-3.5 w-3.5" /> Invite &amp; Manage Staff
            </Button>
            <Button size="sm" variant="outline" onClick={() => onNavigate('attendance')}>
              <CalendarCheck className="h-3.5 w-3.5" /> Staff Attendance
            </Button>
          </div>
        </div>
      </Card>

      {/* 4 People KPI Tiles (Soft Violet / Indigo Aesthetic) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <p className="font-display text-2xl font-bold tabular-nums">{activeStaff.length}</p>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Active Employees</p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {teachingCount} Teachers · {nonTeachingCount} Support
            </p>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="font-display text-2xl font-bold tabular-nums">{staffPresentToday}</p>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Clocked In Today</p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Out of {todayStaffAttendance.length || activeStaff.length} expected
            </p>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <p className="font-display text-2xl font-bold tabular-nums">{onLeaveStaff.length}</p>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Staff on Leave</p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {employees.filter((e) => e.status === 'terminated').length} archived
            </p>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-950/60 dark:text-fuchsia-300">
            <Coins className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-2xl font-bold tabular-nums truncate">
              {formatMoney(latestPayroll ? latestPayroll.totalNet : monthlyPayrollEstimate, school.currency)}
            </p>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {latestPayroll ? `Payroll (${latestPayroll.month})` : 'Monthly Est. Net'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {payrollRuns.length} payroll run{payrollRuns.length === 1 ? '' : 's'}
            </p>
          </div>
        </Card>
      </div>

      {/* Asymmetric 7/5 Grid: Department Headcount + Staff Attendance & Leave Watch */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-violet-700 dark:text-violet-400" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                Workforce by Department &amp; Contract Mix
              </h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('hr_payroll')}>
              Manage Staff
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-lg bg-rose-50/70 p-3 text-center text-xs dark:bg-white/[0.04]">
            <div>
              <div className="font-mono text-base font-bold tabular-nums text-rose-900 dark:text-rose-200">
                {contractMix.fullTime}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-rose-200/60">Full-Time</div>
            </div>
            <div>
              <div className="font-mono text-base font-bold tabular-nums text-rose-900 dark:text-rose-200">
                {contractMix.partTime}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-rose-200/60">Part-Time</div>
            </div>
            <div>
              <div className="font-mono text-base font-bold tabular-nums text-rose-900 dark:text-rose-200">
                {contractMix.contract}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-rose-200/60">Contract</div>
            </div>
          </div>

          {departmentBreakdown.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No staff profiles added yet. Open HR &amp; Payroll to register or invite staff.
            </p>
          ) : (
            <div className="space-y-3">
              {departmentBreakdown.map((dept) => (
                <div key={dept.department} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">{dept.department}</span>
                    <span className="font-mono font-semibold tabular-nums">{dept.count} staff</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                    <div className={`h-full rounded-full ${dept.color}`} style={{ width: `${dept.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-violet-700 dark:text-violet-400" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                Today&apos;s Staff Clock-Ins &amp; Leave Watch
              </h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('attendance')}>
              Open Log
            </Button>
          </div>
          {todayStaffAttendance.length === 0 && onLeaveStaff.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 space-y-2">
              <p>No staff attendance logs submitted for today ({today}).</p>
              <Button size="sm" variant="outline" onClick={() => onNavigate('attendance')}>
                Record Staff Attendance
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-64 overflow-y-auto">
              {onLeaveStaff.map((emp) => (
                <div key={emp.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{emp.fullName}</div>
                    <div className="text-[11px] text-slate-500">{emp.roleTitle} · {emp.department}</div>
                  </div>
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>On Leave</span>
                  </span>
                </div>
              ))}
              {todayStaffAttendance.slice(0, 6).map((att) => (
                <div key={att.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{att.targetName}</div>
                    <div className="text-[11px] text-slate-500">
                      {att.session} {att.clockInTime ? `· In ${att.clockInTime}` : ''}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold capitalize ${
                      att.status === 'present'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : att.status === 'late'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {att.status === 'present' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : att.status === 'late' ? (
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{att.status}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Row: Staff Payroll Roster + Monthly Payroll Run History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-violet-700 dark:text-violet-400" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                Staff Compensation Snapshot
              </h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('hr_payroll')}>
              Full Directory
            </Button>
          </div>
          {employees.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No employees registered yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {employees.slice(0, 5).map((emp) => {
                const netPay =
                  Number(emp.basicSalary || 0) + Number(emp.allowances || 0) - Number(emp.deductions || 0);
                return (
                  <div key={emp.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-[11px] font-bold text-violet-900 dark:bg-violet-950/60 dark:text-violet-300">
                        {getInitials(emp.fullName)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white truncate">{emp.fullName}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {emp.roleTitle} · {emp.paymentMethod}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-violet-700 dark:text-violet-300 shrink-0">
                      {formatMoney(netPay, school.currency)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-violet-700 dark:text-violet-400" />
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                Recent Payroll Runs
              </h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('hr_payroll')}>
              Run Payroll
            </Button>
          </div>
          {payrollRuns.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 space-y-2">
              <p>No monthly payroll runs generated yet.</p>
              <Button size="sm" variant="outline" onClick={() => onNavigate('hr_payroll')}>
                Generate First Payroll Run
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {[...payrollRuns]
                .sort((a, b) => (b.month || '').localeCompare(a.month || ''))
                .slice(0, 5)
                .map((run) => (
                  <div key={run.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">
                        {run.month} · {run.staffCount} staff
                      </div>
                      <div className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        {run.status === 'paid' || run.status === 'approved' ? (
                          <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Clock className="h-3 w-3 text-amber-600 dark:text-amber-400 shrink-0" />
                        )}
                        <span className="capitalize">{run.status}</span>
                        <span>· {formatDate(run.createdAt)}</span>
                      </div>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatMoney(run.totalNet, school.currency)}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
