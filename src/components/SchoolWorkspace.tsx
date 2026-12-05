import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Award,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  Bus,
  CalendarCheck,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  HeartPulse,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquareWarning,
  MessagesSquare,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AcademicYear,
  AppNotification,
  AttendanceRecord,
  AuditLog,
  BoardingHouse,
  BookIssue,
  ChartAccount,
  ChatMessage,
  ClassRoom,
  Employee,
  Exam,
  ExpenseRecord,
  FeeStructure,
  Guardian,
  InventoryAsset,
  Invoice,
  JournalEntry,
  LearningMaterial,
  LibraryBook,
  ParentComplaint,
  PaymentRecord,
  PayrollRun,
  School,
  SmsLog,
  Student,
  StudentMark,
  Subject,
  Term,
  TimetableSlot,
  TransportVehicle,
  WelfareClinicRecord,
} from '../types/edugap';
import {
  populateSampleTenantRecords,
  subscribeParentComplaints,
  subscribeSchoolDoc,
  subscribeSchoolSubcollection,
  subscribeScopedByStudentIds,
  updateSchoolProfile,
  updateTenantRecord,
} from '../services/edugapService';
import { formatDate, formatMoney, getInitials } from '../lib/utils';
import { Button, Card, PWAInstallButton, Select } from './ui/Primitives';
import { StudentsModule } from './modules/StudentsModule';
import { AcademicsExamsModule } from './modules/AcademicsExamsModule';
import { FeesAccountingModule } from './modules/FeesAccountingModule';
import { CommunicationAttendanceModule } from './modules/CommunicationAttendanceModule';
import { HrPayrollOperationsModule } from './modules/HrPayrollOperationsModule';
import { ParentStudentPortalModule } from './modules/ParentStudentPortalModule';
import { TeacherPortalModule } from './modules/TeacherPortalModule';
import { ComplaintsInboxModule } from './modules/ComplaintsInboxModule';
import { ChatRoomModule } from './modules/ChatRoomModule';

type NavKey =
  | 'dashboard'
  | 'students'
  | 'academics'
  | 'examinations'
  | 'fees'
  | 'accounting'
  | 'sms'
  | 'chat_room'
  | 'complaints'
  | 'attendance'
  | 'hr_payroll'
  | 'library'
  | 'inventory'
  | 'transport'
  | 'boarding'
  | 'elearning'
  | 'welfare_clinic'
  | 'teacher_portal'
  | 'parent_portal'
  | 'student_portal'
  | 'settings';

interface SchoolWorkspaceProps {
  school: School;
  allAccessibleSchools: School[];
  isSuperAdmin: boolean;
  memberRole?: string;
  linkedStudentIds?: string[];
  linkedEmployeeId?: string;
  actorUid: string;
  actorEmail: string;
  darkMode: boolean;
  showAdminActivationBanner?: boolean;
  onToggleDark: () => void;
  onSwitchSchool: (school: School) => void;
  onOpenSuperAdmin: () => void;
  onRegisterNewSchool: () => void;
  onSignOut: () => void;
}

export const SchoolWorkspace: React.FC<SchoolWorkspaceProps> = ({
  school,
  allAccessibleSchools,
  isSuperAdmin,
  memberRole = 'School Administrator',
  linkedStudentIds = [],
  linkedEmployeeId = '',
  actorUid,
  actorEmail,
  darkMode,
  showAdminActivationBanner = false,
  onToggleDark,
  onSwitchSchool,
  onOpenSuperAdmin,
  onRegisterNewSchool,
  onSignOut,
}) => {
  const isParentRole = memberRole === 'Parent';
  const isStudentRole = memberRole === 'Student';
  const isTeacherRole = memberRole === 'Teacher' || memberRole === 'Class Teacher';
  const isAdminOrOwner =
    isSuperAdmin ||
    school.ownerUid === actorUid ||
    [
      'Platform Super Admin',
      'School Proprietor',
      'Headteacher/Principal',
      'School Administrator',
      'Assistant Administrator',
    ].includes(memberRole);
  const isFinanceRole =
    isAdminOrOwner || memberRole === 'Accountant' || memberRole === 'Bursar';

  const getDefaultNavForRole = (): NavKey => {
    if (isParentRole) return 'parent_portal';
    if (isStudentRole) return 'student_portal';
    if (isTeacherRole) return 'teacher_portal';
    return 'dashboard';
  };

  const [activeNav, setActiveNav] = useState<NavKey>(getDefaultNavForRole);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [liveSchool, setLiveSchool] = useState<School>(school);
  const [completingActivation, setCompletingActivation] = useState(false);
  const [activationDismissed, setActivationDismissed] = useState(false);

  useEffect(() => {
    setLiveSchool(school);
    setActivationDismissed(false);
  }, [school]);

  useEffect(() => {
    setActiveNav(getDefaultNavForRole());
  }, [memberRole, school.id]);

  const currentSchool = liveSchool && liveSchool.id === school.id ? liveSchool : school;
  const isLiveSchoolLocked =
    !isSuperAdmin &&
    (currentSchool.approved !== true || currentSchool.subscriptionStatus === 'suspended');

  // Filters on Dashboard
  const [classFilter, setClassFilter] = useState('all');

  // Real-time Tenant Subcollections
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [timetables, setTimetables] = useState<TimetableSlot[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [marks, setMarks] = useState<StudentMark[]>([]);
  const [feeStructures, setFeeStructures] = useState<FeeStructure[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [chartOfAccounts, setChartOfAccounts] = useState<ChartAccount[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRun[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [smsLogs, setSmsLogs] = useState<SmsLog[]>([]);
  const [libraryBooks, setLibraryBooks] = useState<LibraryBook[]>([]);
  const [bookIssues, setBookIssues] = useState<BookIssue[]>([]);
  const [inventory, setInventory] = useState<InventoryAsset[]>([]);
  const [vehicles, setVehicles] = useState<TransportVehicle[]>([]);
  const [boardingHouses, setBoardingHouses] = useState<BoardingHouse[]>([]);
  const [learningMaterials, setLearningMaterials] = useState<LearningMaterial[]>([]);
  const [welfareRecords, setWelfareRecords] = useState<WelfareClinicRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [complaints, setComplaints] = useState<ParentComplaint[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const canViewAllComplaints = isAdminOrOwner;
  const linkedIdsKey = linkedStudentIds.join(',');

  useEffect(() => {
    const schoolDocUnsub = subscribeSchoolDoc(school.id, (updated) => {
      if (updated) setLiveSchool(updated);
    });
    if (isLiveSchoolLocked) {
      return () => schoolDocUnsub();
    }
    const unsubs = [
      schoolDocUnsub,
      subscribeSchoolSubcollection<AcademicYear>(school.id, 'academicYears', setAcademicYears),
      subscribeSchoolSubcollection<Term>(school.id, 'terms', setTerms),
      subscribeSchoolSubcollection<ClassRoom>(school.id, 'classes', setClasses),
      subscribeSchoolSubcollection<Subject>(school.id, 'subjects', setSubjects),
      subscribeSchoolSubcollection<TimetableSlot>(school.id, 'timetables', setTimetables),
      subscribeSchoolSubcollection<Exam>(school.id, 'exams', setExams),
      subscribeSchoolSubcollection<FeeStructure>(school.id, 'feeStructures', setFeeStructures),
      subscribeSchoolSubcollection<LearningMaterial>(school.id, 'learningMaterials', setLearningMaterials),
      subscribeSchoolSubcollection<AppNotification>(school.id, 'notifications', setNotifications),
      subscribeParentComplaints<ParentComplaint>(school.id, actorUid, canViewAllComplaints, setComplaints),
    ];

    if (isParentRole || isStudentRole) {
      unsubs.push(
        subscribeScopedByStudentIds<Student>(school.id, 'students', 'id', linkedStudentIds, setStudents),
        subscribeScopedByStudentIds<StudentMark>(school.id, 'marks', 'studentId', linkedStudentIds, setMarks),
        subscribeScopedByStudentIds<Invoice>(school.id, 'invoices', 'studentId', linkedStudentIds, setInvoices),
        subscribeScopedByStudentIds<PaymentRecord>(school.id, 'payments', 'studentId', linkedStudentIds, setPayments),
        subscribeScopedByStudentIds<AttendanceRecord>(
          school.id,
          'attendance',
          'targetId',
          linkedStudentIds,
          setAttendance,
          true
        )
      );
      setGuardians([]);
      setEmployees([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setPayrollRuns([]);
      setSmsLogs([]);
      setAuditLogs([]);
      setChatMessages([]);
    } else {
      unsubs.push(
        subscribeSchoolSubcollection<Student>(school.id, 'students', setStudents),
        subscribeSchoolSubcollection<Guardian>(school.id, 'guardians', setGuardians),
        subscribeSchoolSubcollection<Employee>(school.id, 'employees', setEmployees),
        subscribeSchoolSubcollection<StudentMark>(school.id, 'marks', setMarks),
        subscribeSchoolSubcollection<Invoice>(school.id, 'invoices', setInvoices),
        subscribeSchoolSubcollection<PaymentRecord>(school.id, 'payments', setPayments),
        subscribeSchoolSubcollection<AttendanceRecord>(school.id, 'attendance', setAttendance),
        subscribeSchoolSubcollection<SmsLog>(school.id, 'smsLogs', setSmsLogs),
        subscribeSchoolSubcollection<LibraryBook>(school.id, 'libraryBooks', setLibraryBooks),
        subscribeSchoolSubcollection<BookIssue>(school.id, 'bookIssues', setBookIssues),
        subscribeSchoolSubcollection<InventoryAsset>(school.id, 'inventory', setInventory),
        subscribeSchoolSubcollection<TransportVehicle>(school.id, 'vehicles', setVehicles),
        subscribeSchoolSubcollection<BoardingHouse>(school.id, 'boardingHouses', setBoardingHouses),
        subscribeSchoolSubcollection<WelfareClinicRecord>(school.id, 'welfareRecords', setWelfareRecords),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );

      if (isFinanceRole) {
        unsubs.push(
          subscribeSchoolSubcollection<ChartAccount>(school.id, 'chartOfAccounts', setChartOfAccounts),
          subscribeSchoolSubcollection<JournalEntry>(school.id, 'journalEntries', setJournalEntries),
          subscribeSchoolSubcollection<ExpenseRecord>(school.id, 'expenses', setExpenses),
          subscribeSchoolSubcollection<PayrollRun>(school.id, 'payrollRuns', setPayrollRuns)
        );
      } else {
        setChartOfAccounts([]);
        setJournalEntries([]);
        setExpenses([]);
        setPayrollRuns([]);
      }

      if (isAdminOrOwner) {
        unsubs.push(subscribeSchoolSubcollection<AuditLog>(school.id, 'auditLogs', setAuditLogs));
      } else {
        setAuditLogs([]);
      }
    }

    return () => unsubs.forEach((u) => u());
  }, [school.id, actorUid, canViewAllComplaints, isParentRole, isStudentRole, isFinanceRole, isAdminOrOwner, linkedIdsKey, isLiveSchoolLocked]);

  // Real-time Dashboard calculations (zero hardcoded values)
  const scopedStudents = useMemo(
    () => (classFilter === 'all' ? students : students.filter((s) => s.classId === classFilter)),
    [students, classFilter]
  );
  const maleCount = scopedStudents.filter((s) => s.gender === 'Male').length;
  const femaleCount = scopedStudents.filter((s) => s.gender === 'Female').length;
  const teacherCount = employees.filter((e) => e.category === 'Teaching').length;
  const today = new Date().toISOString().slice(0, 10);
  const todayStudentAtt = attendance.filter((a) => a.type === 'student' && a.date === today);
  const todayPresent = todayStudentAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
  const attendancePct = todayStudentAtt.length ? Math.round((todayPresent / todayStudentAtt.length) * 100) : 0;

  const totalBilled = invoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const totalCollected = invoices.reduce((s, i) => s + Number(i.paidAmount || 0), 0);
  const totalOutstanding = invoices.reduce((s, i) => s + Math.max(0, Number(i.balance || 0)), 0);
  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);

  const classEnrollmentChart = useMemo(
    () =>
      classes.map((c) => ({
        name: c.name,
        Students: students.filter((s) => s.classId === c.id && s.status === 'active').length,
      })),
    [classes, students]
  );

  const financeChart = useMemo(
    () => [
      { label: 'Billed', Amount: totalBilled },
      { label: 'Collected', Amount: totalCollected },
      { label: 'Outstanding', Amount: totalOutstanding },
      { label: 'Expenditure', Amount: totalExpenses },
    ],
    [totalBilled, totalCollected, totalOutstanding, totalExpenses]
  );

  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const openComplaintsCount = complaints.filter((c) => c.status === 'open').length;

  const allNavItems: { key: NavKey; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'students', label: 'Students', icon: Users },
    { key: 'academics', label: 'Academics', icon: BookOpen },
    { key: 'examinations', label: 'Examinations', icon: Award },
    { key: 'fees', label: 'Student Fees', icon: CreditCard },
    { key: 'accounting', label: 'Accounting', icon: FileSpreadsheet },
    { key: 'sms', label: 'Bulk SMS', icon: MessageSquare },
    { key: 'chat_room', label: 'Chat Room', icon: MessagesSquare },
    { key: 'complaints', label: 'Parent Complaints', icon: MessageSquareWarning, badge: openComplaintsCount },
    { key: 'attendance', label: 'Attendance', icon: CalendarCheck },
    { key: 'hr_payroll', label: 'HR & Payroll', icon: UserCheck },
    { key: 'library', label: 'Library', icon: BookOpen },
    { key: 'inventory', label: 'Inventory', icon: Package },
    { key: 'transport', label: 'Transport', icon: Bus },
    { key: 'boarding', label: 'Boarding', icon: Home },
    { key: 'elearning', label: 'E-Learning', icon: GraduationCap },
    { key: 'welfare_clinic', label: 'Clinic & Welfare', icon: HeartPulse },
    { key: 'teacher_portal', label: 'Teacher Portal', icon: Briefcase },
    { key: 'parent_portal', label: 'Parent Portal', icon: Users },
    { key: 'student_portal', label: 'Student Portal', icon: GraduationCap },
    { key: 'settings', label: 'Settings & Audit', icon: Settings },
  ];

  const navItems = useMemo(() => {
    if (isParentRole) {
      return allNavItems.filter((n) => n.key === 'parent_portal');
    }
    if (isStudentRole) {
      return allNavItems.filter((n) => n.key === 'student_portal');
    }
    if (isTeacherRole) {
      return allNavItems.filter((n) => ['teacher_portal', 'chat_room', 'elearning'].includes(n.key));
    }
    if (memberRole === 'Accountant' || memberRole === 'Bursar') {
      return allNavItems.filter((n) =>
        ['dashboard', 'fees', 'accounting', 'hr_payroll', 'students', 'chat_room'].includes(n.key)
      );
    }
    return allNavItems;
  }, [isParentRole, isStudentRole, isTeacherRole, memberRole, openComplaintsCount]);

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      await populateSampleTenantRecords(currentSchool, classes, subjects, actorUid, actorEmail);
    } finally {
      setSeeding(false);
    }
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
        {!collapsed && (
          <div className="flex items-center gap-2.5 min-w-0">
            {currentSchool.logoUrl ? (
              <img
                src={currentSchool.logoUrl}
                alt={currentSchool.name}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-lg object-contain bg-white border border-slate-200 p-0.5 shrink-0"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-900 text-xs font-bold text-white">
                {getInitials(currentSchool.name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-display text-sm font-extrabold tracking-tight text-emerald-900 dark:text-emerald-400 truncate">
                {currentSchool.name}
              </div>
              <div className="font-mono text-[11px] text-slate-500 truncate">{currentSchool.schoolCode}</div>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="hidden lg:inline-flex rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          aria-label="Toggle sidebar"
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
        {navItems.map((item) => {
          const active = activeNav === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setActiveNav(item.key);
                setMobileDrawer(false);
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-emerald-900 text-white dark:bg-emerald-700'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
              title={item.label}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {!collapsed && (
                <span className="flex flex-1 items-center justify-between gap-2 truncate">
                  <span className="truncate">{item.label}</span>
                  {Boolean(item.badge && item.badge > 0) && (
                    <span className="font-mono text-[11px] font-bold tabular-nums opacity-90">
                      {item.badge}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="border-t border-slate-200 p-3 dark:border-slate-800 space-y-2">
          <div className="text-[11px] text-slate-500 truncate">
            Plan: <strong className="text-slate-800 dark:text-slate-200">{currentSchool.subscriptionPlan}</strong> ({currentSchool.subscriptionStatus})
          </div>
          {isSuperAdmin && (
            <Button size="sm" variant="outline" className="w-full" onClick={onOpenSuperAdmin}>
              <Shield className="h-3.5 w-3.5" /> Super Admin Console
            </Button>
          )}
        </div>
      )}
    </div>
  );

  if (isLiveSchoolLocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <Card className="max-w-lg w-full p-8 space-y-5 border-amber-300 dark:border-amber-800">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                {currentSchool.approved !== true
                  ? 'School Pending Platform Owner Approval'
                  : 'School Workspace Suspended'}
              </h2>
              <p className="text-xs text-slate-500">
                {currentSchool.name} ({currentSchool.schoolCode})
              </p>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {currentSchool.approved !== true
              ? 'This school tenant has not been approved by the EDUGAP Platform Owner yet.'
              : currentSchool.statusReason || 'Access to this school workspace has been suspended by the Platform Owner.'}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {allAccessibleSchools.length > 1 && (
              <Select
                className="h-9 text-xs w-56"
                value={currentSchool.id}
                onChange={(e) => {
                  const found = allAccessibleSchools.find((s) => s.id === e.target.value);
                  if (found) onSwitchSchool(found);
                }}
              >
                {allAccessibleSchools.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.schoolCode})</option>
                ))}
              </Select>
            )}
            <Button size="sm" variant="gold" onClick={onSignOut}>
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 transition-all ${
          collapsed ? 'w-16' : 'w-64'
        }`}
      >
        {renderSidebarContent()}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileDrawer && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileDrawer(false)} />
          <div className="relative z-10 w-64 bg-white dark:bg-slate-900 h-full shadow-xl">
            <button
              type="button"
              onClick={() => setMobileDrawer(false)}
              className="absolute right-3 top-3 p-1.5 text-slate-500"
              aria-label="Close drawer"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawer(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              {currentSchool.logoUrl ? (
                <img
                  src={currentSchool.logoUrl}
                  alt={currentSchool.name}
                  referrerPolicy="no-referrer"
                  className="h-5 w-5 rounded object-contain bg-white border border-slate-200 shrink-0"
                />
              ) : (
                <Building2 className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0" />
              )}
              {allAccessibleSchools.length > 1 ? (
                <Select
                  className="h-8 text-xs w-52"
                  value={currentSchool.id}
                  onChange={(e) => {
                    const found = allAccessibleSchools.find((s) => s.id === e.target.value);
                    if (found) onSwitchSchool(found);
                  }}
                >
                  {allAccessibleSchools.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.schoolCode})</option>
                  ))}
                </Select>
              ) : (
                <span className="font-semibold text-slate-900 dark:text-white truncate">{currentSchool.name}</span>
              )}
              <span aria-hidden="true">/</span>
              <span className="capitalize">{activeNav.replace('_', ' ')}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs font-medium text-slate-500">
              {memberRole}
            </span>
            <PWAInstallButton compact />
            {isAdminOrOwner && (
              <Button size="sm" variant="outline" onClick={onRegisterNewSchool}>
                + New School
              </Button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifs(!showNotifs)}
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-slate-950">
                    {unreadNotifs}
                  </span>
                )}
              </button>

              {showNotifs && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900 z-50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold">Notification Centre</span>
                    <button
                      type="button"
                      className="text-[11px] text-emerald-700 dark:text-emerald-400 cursor-pointer"
                      onClick={() => setShowNotifs(false)}
                    >
                      Close
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="py-4 text-xs text-slate-500 text-center">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => !n.read && updateTenantRecord(school.id, 'notifications', n.id, { read: true })}
                          className={`py-2.5 text-xs cursor-pointer ${n.read ? 'opacity-60' : ''}`}
                        >
                          <div className="font-semibold">{n.title}</div>
                          <p className="text-slate-500">{n.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleDark}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <Button size="sm" variant="ghost" onClick={onSignOut} title="Sign Out">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeNav === 'dashboard' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                    {currentSchool.name} · Executive Dashboard
                  </h1>
                  <p className="text-xs text-slate-500">
                    {academicYears[0]?.name || 'Academic Year'} · {terms[0]?.name || 'Term 1'} · Live Firestore Metrics
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Select className="w-40 h-9 text-xs" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
                    <option value="all">All Classes</option>
                    {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                  {students.length === 0 && (
                    <Button size="sm" variant="gold" disabled={seeding} onClick={handleSeedDemo}>
                      {seeding ? 'Populating...' : 'Populate Sample Test Records'}
                    </Button>
                  )}
                </div>
              </div>

              {isAdminOrOwner &&
                !activationDismissed &&
                (currentSchool.adminActivationCompleted === false || showAdminActivationBanner) && (
                  <Card className="p-5 border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/20 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div>
                          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                            Welcome, School Administrator — Complete Your School Onboarding Checklist
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                            Your school tenant <strong>{currentSchool.name}</strong> ({currentSchool.schoolCode}) is
                            approved and active. Review these essential setup steps before opening portals to staff and parents.
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        disabled={completingActivation}
                        onClick={async () => {
                          setCompletingActivation(true);
                          try {
                            await updateSchoolProfile(currentSchool.id, { adminActivationCompleted: true });
                            setActivationDismissed(true);
                          } finally {
                            setCompletingActivation(false);
                          }
                        }}
                      >
                        {completingActivation ? 'Saving...' : 'Complete Activation'}
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 p-3 space-y-1">
                        <div className="font-semibold text-emerald-800 dark:text-emerald-300">1. Admin Account Active</div>
                        <p className="text-slate-500">Your administrator credentials and tenant permissions are verified.</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div className="font-semibold">2. School Details &amp; Logo</div>
                          <p className="text-slate-500">Verify logo, address, currency &amp; SMS Sender ID.</p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setActiveNav('settings')}>
                          Open Settings
                        </Button>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div className="font-semibold">3. Classes &amp; Subjects</div>
                          <p className="text-slate-500">Confirm academic year, classes, and bulk subject list.</p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setActiveNav('academics')}>
                          Open Academics
                        </Button>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div className="font-semibold">4. Staff Join Links</div>
                          <p className="text-slate-500">Generate recruitment links for teachers and staff.</p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setActiveNav('hr_payroll')}>
                          Staff &amp; HR
                        </Button>
                      </div>
                    </div>
                  </Card>
                )}

              {openComplaintsCount > 0 && (
                <Card className="p-4 flex flex-wrap items-center justify-between gap-3 border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20">
                  <div className="flex items-center gap-2.5 text-xs">
                    <MessageSquareWarning className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      <strong className="tabular-nums">{openComplaintsCount}</strong> open parent complaint{openComplaintsCount === 1 ? '' : 's'} sent directly to the School Administrator.
                    </span>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setActiveNav('complaints')}>
                    Review Parent Complaints
                  </Button>
                </Card>
              )}

              {/* Real-Time KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-5">
                  <p className="text-xs text-slate-500">Total Enrolled Students</p>
                  <p className="mt-1 font-display text-2xl font-bold tabular-nums">{scopedStudents.length}</p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    Male: {maleCount} · Female: {femaleCount}
                  </p>
                </Card>
                <Card className="p-5">
                  <p className="text-xs text-slate-500">Teaching &amp; Total Staff</p>
                  <p className="mt-1 font-display text-2xl font-bold tabular-nums">{employees.length}</p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    Teachers: {teacherCount} · Classes: {classes.length}
                  </p>
                </Card>
                <Card className="p-5">
                  <p className="text-xs text-slate-500">Fees Collected / Billed</p>
                  <p className="mt-1 font-display text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatMoney(totalCollected, school.currency)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    Outstanding: {formatMoney(totalOutstanding, school.currency)}
                  </p>
                </Card>
                <Card className="p-5">
                  <p className="text-xs text-slate-500">Net Position &amp; Attendance</p>
                  <p className="mt-1 font-display text-2xl font-bold tabular-nums">
                    {formatMoney(totalCollected - totalExpenses, school.currency)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    Today&apos;s Attendance: {attendancePct}% · SMS: {school.smsCredits} cr
                  </p>
                </Card>
              </div>

              {/* Charts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="p-6">
                  <h3 className="text-sm font-semibold mb-4">Fee Collection &amp; Expenditure ({school.currency})</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={financeChart}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="Amount" fill="#064e3b" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="p-6">
                  <h3 className="text-sm font-semibold mb-4">Active Enrollment by Class</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={classEnrollmentChart}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="Students" fill="#d97706" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              </div>

              {/* Recent Payments & Admissions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">Recent Fee Payments</h3>
                    <Button size="sm" variant="ghost" onClick={() => setActiveNav('fees')}>View All</Button>
                  </div>
                  {payments.length === 0 ? (
                    <p className="text-xs text-slate-500">No payments recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {payments.slice(0, 5).map((p) => (
                        <div key={p.id} className="flex justify-between py-2.5">
                          <span><strong className="font-mono">{p.reference}</strong> · {p.method}</span>
                          <span className="font-mono font-bold tabular-nums">{formatMoney(p.amount, school.currency)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card className="p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">Recent Student Admissions</h3>
                    <Button size="sm" variant="ghost" onClick={() => setActiveNav('students')}>View All</Button>
                  </div>
                  {students.length === 0 ? (
                    <p className="text-xs text-slate-500">No students admitted yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {students.slice(0, 5).map((s) => (
                        <div key={s.id} className="flex items-center justify-between py-2.5">
                          <div className="flex items-center gap-2.5">
                            {s.photoUrl ? (
                              <img
                                src={s.photoUrl}
                                alt={`${s.firstName} ${s.lastName}`}
                                referrerPolicy="no-referrer"
                                className="h-7 w-7 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {getInitials(`${s.firstName} ${s.lastName}`)}
                              </div>
                            )}
                            <span><strong>{s.firstName} {s.lastName}</strong> · {s.studentIdCode}</span>
                          </div>
                          <span className="text-slate-500">{formatDate(s.admissionDate)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}

          {activeNav === 'students' && (
            <StudentsModule
              school={currentSchool}
              students={students}
              classes={classes}
              guardians={guardians}
              exams={exams}
              marks={marks}
              subjects={subjects}
              attendance={attendance}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}

          {(activeNav === 'academics' || activeNav === 'examinations') && (
            <AcademicsExamsModule
              mode={activeNav}
              school={currentSchool}
              academicYears={academicYears}
              terms={terms}
              classes={classes}
              subjects={subjects}
              timetables={timetables}
              employees={employees}
              students={students}
              exams={exams}
              marks={marks}
              attendance={attendance}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}

          {(activeNav === 'fees' || activeNav === 'accounting') && (
            <FeesAccountingModule
              mode={activeNav}
              school={currentSchool}
              students={students}
              classes={classes}
              academicYears={academicYears}
              terms={terms}
              feeStructures={feeStructures}
              invoices={invoices}
              payments={payments}
              chartOfAccounts={chartOfAccounts}
              journalEntries={journalEntries}
              expenses={expenses}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}

          {(activeNav === 'sms' || activeNav === 'attendance') && (
            <CommunicationAttendanceModule
              mode={activeNav}
              school={currentSchool}
              students={students}
              employees={employees}
              classes={classes}
              invoices={invoices}
              attendance={attendance}
              smsLogs={smsLogs}
            />
          )}

          {(activeNav === 'hr_payroll' ||
            activeNav === 'library' ||
            activeNav === 'inventory' ||
            activeNav === 'transport' ||
            activeNav === 'boarding' ||
            activeNav === 'elearning' ||
            activeNav === 'welfare_clinic' ||
            activeNav === 'settings') && (
            <HrPayrollOperationsModule
              activeSection={activeNav}
              school={currentSchool}
              employees={employees}
              payrollRuns={payrollRuns}
              libraryBooks={libraryBooks}
              bookIssues={bookIssues}
              inventory={inventory}
              vehicles={vehicles}
              boardingHouses={boardingHouses}
              learningMaterials={learningMaterials}
              welfareRecords={welfareRecords}
              auditLogs={auditLogs}
              students={students}
              classes={classes}
              subjects={subjects}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}

          {activeNav === 'chat_room' && (
            <ChatRoomModule
              school={currentSchool}
              employees={employees}
              messages={chatMessages}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}

          {activeNav === 'complaints' && (
            <ComplaintsInboxModule
              school={currentSchool}
              complaints={complaints}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}

          {activeNav === 'teacher_portal' && (
            <TeacherPortalModule
              school={currentSchool}
              employees={employees}
              classes={classes}
              subjects={subjects}
              students={students}
              exams={exams}
              marks={marks}
              attendance={attendance}
              timetables={timetables}
              learningMaterials={learningMaterials}
              chatMessages={chatMessages}
              academicYears={academicYears}
              terms={terms}
              memberRole={memberRole}
              linkedEmployeeId={linkedEmployeeId}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}

          {(activeNav === 'parent_portal' || activeNav === 'student_portal') && (
            <ParentStudentPortalModule
              portalType={activeNav === 'parent_portal' ? 'parent' : 'student'}
              school={currentSchool}
              students={students}
              classes={classes}
              subjects={subjects}
              exams={exams}
              marks={marks}
              invoices={invoices}
              payments={payments}
              attendance={attendance}
              timetables={timetables}
              learningMaterials={learningMaterials}
              complaints={complaints}
              memberRole={memberRole}
              linkedStudentIds={linkedStudentIds}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}
        </main>
      </div>
    </div>
  );
};
