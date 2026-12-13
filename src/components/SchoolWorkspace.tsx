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
  AlertTriangle,
  Award,
  Bell,
  BookMarked,
  BookOpen,
  Briefcase,
  Building2,
  Bus,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Coins,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  HeartPulse,
  Home,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  MessageSquareWarning,
  MessagesSquare,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  Sun,
  UserCheck,
  UserPlus,
  Users,
  X,
  Zap,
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
  ParentWardContextPayload,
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
  fetchParentWardContext,
  fetchTeacherMessages,
  populateSampleTenantRecords,
  subscribeParentComplaints,
  subscribeSchoolDoc,
  subscribeSchoolSubcollection,
  subscribeScopedByClassIds,
  subscribeScopedByStudentIds,
  subscribeScopedEmployees,
  syncSchoolSenderStatus,
  updateSchoolProfile,
  updateTenantRecord,
} from '../services/edugapService';
import { supabase } from '../lib/supabase';
import { formatDate, formatMoney, getInitials } from '../lib/utils';
import { Button, Card, Input, Modal, PWAInstallButton, Select } from './ui/Primitives';
import { StudentsModule } from './modules/StudentsModule';
import { AcademicsExamsModule } from './modules/AcademicsExamsModule';
import { FeesAccountingModule } from './modules/FeesAccountingModule';
import { CommunicationAttendanceModule } from './modules/CommunicationAttendanceModule';
import { HrPayrollOperationsModule } from './modules/HrPayrollOperationsModule';
import { ParentStudentPortalModule, type ParentPortalTab } from './modules/ParentStudentPortalModule';
import { TeacherPortalModule, type TeacherTab } from './modules/TeacherPortalModule';
import { ComplaintsInboxModule } from './modules/ComplaintsInboxModule';
import { ChatRoomModule } from './modules/ChatRoomModule';
import { SmsTopUpModal } from './modals/SmsTopUpModal';
import { AccountantDashboard } from './dashboards/AccountantDashboard';
import { HrDashboard } from './dashboards/HrDashboard';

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
  | 'teacher_dashboard'
  | 'teacher_classes'
  | 'teacher_attendance'
  | 'teacher_marks'
  | 'teacher_materials'
  | 'teacher_messages'
  | 'parent_portal'
  | 'parent_dashboard'
  | 'parent_wards'
  | 'parent_teachers'
  | 'parent_academics'
  | 'parent_assignments'
  | 'parent_books'
  | 'parent_financials'
  | 'parent_messages'
  | 'student_portal'
  | 'settings';

type AdminWorkspaceMode =
  | 'Administrator'
  | 'Teacher'
  | 'Accountant'
  | 'Human Resource Manager'
  | 'Examination Officer'
  | 'Librarian'
  | 'Storekeeper'
  | 'Transport Manager'
  | 'Student'
  | 'Parent';

type NavSectionKey = 'MAIN' | 'STUDENTS' | 'FEES' | 'ACADEMICS' | 'OPERATIONS' | 'ADMIN';

interface NavItemConfig {
  key: NavKey;
  label: string;
  section: NavSectionKey;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

const CLASS_BAR_COLORS = [
  'bg-sky-500',
  'bg-teal-500',
  'bg-amber-400',
  'bg-emerald-500',
  'bg-violet-500',
  'bg-orange-400',
  'bg-rose-500',
];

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
  onRegisterNewSchool,
  onSignOut,
}) => {
  const isTrueAdminOrOwner =
    isSuperAdmin ||
    school.ownerUid === actorUid ||
    [
      'Platform Super Admin',
      'School Proprietor',
      'Headteacher/Principal',
      'School Administrator',
      'Assistant Administrator',
    ].includes(memberRole);

  const [adminViewMode, setAdminViewMode] = useState<AdminWorkspaceMode>('Administrator');

  useEffect(() => {
    setAdminViewMode('Administrator');
  }, [school.id, memberRole]);

  const effectiveRole =
    isTrueAdminOrOwner && adminViewMode !== 'Administrator' ? adminViewMode : memberRole;

  const isParentRole = effectiveRole === 'Parent';
  const isStudentRole = effectiveRole === 'Student';
  const isTeacherRole = effectiveRole === 'Teacher' || effectiveRole === 'Class Teacher';
  const isAccountantRole = effectiveRole === 'Accountant' || effectiveRole === 'Bursar';
  const isHrRole = effectiveRole === 'Human Resource Manager';
  const isExamOfficerRole = effectiveRole === 'Examination Officer';
  const isLibrarianRole = effectiveRole === 'Librarian';
  const isStorekeeperRole = effectiveRole === 'Storekeeper';
  const isTransportRole = effectiveRole === 'Transport Manager';
  const isNonTeachingRole = effectiveRole === 'Non-Teaching Staff';
  const isAdminOrOwner =
    effectiveRole === 'Administrator' ||
    [
      'Platform Super Admin',
      'School Proprietor',
      'Headteacher/Principal',
      'School Administrator',
      'Assistant Administrator',
    ].includes(effectiveRole);
  const isFinanceRole = isAdminOrOwner || isAccountantRole;

  const showSidebar = !isStudentRole;

  const shellTheme = isParentRole
    ? {
        sidebarBg: 'bg-[#072347]',
        sidebarBorder: 'border-[#0e3463]',
        roleCardBg: 'bg-[#0c2f59] border-[#19467c]',
        badgeBg: 'bg-[#f59e0b]',
        activeBtn: 'bg-[#0e4a8f] text-white font-semibold',
        inactiveBtn: 'text-slate-200/85 hover:bg-[#0c2f59] hover:text-white',
        sectionLabel: 'text-amber-300/75',
        subtitleText: 'text-sky-200/80',
        canvasBg: 'bg-[#f1f4f9]',
        workspaceTag: 'Parent Portal',
      }
    : isAccountantRole
    ? {
        sidebarBg: 'bg-[#0f172a]',
        sidebarBorder: 'border-[#1e293b]',
        roleCardBg: 'bg-[#1e293b] border-[#334155]',
        badgeBg: 'bg-[#0284c7]',
        activeBtn: 'bg-[#0284c7] text-white font-semibold',
        inactiveBtn: 'text-slate-300 hover:bg-[#1e293b] hover:text-white',
        sectionLabel: 'text-slate-400',
        subtitleText: 'text-sky-300/80',
        canvasBg: 'bg-[#f1f5f9]',
        workspaceTag: 'Treasury & Accounts',
      }
    : isHrRole
      ? {
          sidebarBg: 'bg-[#1f162b]',
          sidebarBorder: 'border-[#332447]',
          roleCardBg: 'bg-[#2a1f3a] border-[#3f2f57]',
          badgeBg: 'bg-[#7c3aed]',
          activeBtn: 'bg-[#7c3aed] text-white font-semibold',
          inactiveBtn: 'text-purple-100/80 hover:bg-[#2a1f3a] hover:text-white',
          sectionLabel: 'text-purple-300/60',
          subtitleText: 'text-purple-200/75',
          canvasBg: 'bg-[#f6f5fa]',
          workspaceTag: 'People & Payroll',
        }
      : isTeacherRole
        ? {
            sidebarBg: 'bg-[#081B5E]',
            sidebarBorder: 'border-[#162d7a]',
            roleCardBg: 'bg-[#0f2673] border-[#1f3d99]',
            badgeBg: 'bg-[#2563eb]',
            activeBtn: 'bg-[#2563eb] text-white font-semibold',
            inactiveBtn: 'text-blue-100/80 hover:bg-[#10297a] hover:text-white',
            sectionLabel: 'text-blue-200/55',
            subtitleText: 'text-blue-200/75',
            canvasBg: 'bg-[#f6f8fc]',
            workspaceTag: 'Teacher Studio',
          }
        : isExamOfficerRole || isLibrarianRole || isStorekeeperRole || isTransportRole || isNonTeachingRole
          ? {
              sidebarBg: 'bg-[#14222b]',
              sidebarBorder: 'border-[#203645]',
              roleCardBg: 'bg-[#1b2f3b] border-[#294455]',
              badgeBg: 'bg-[#0d9488]',
              activeBtn: 'bg-[#0d9488] text-white font-semibold',
              inactiveBtn: 'text-slate-200/85 hover:bg-[#1b2f3b] hover:text-white',
              sectionLabel: 'text-teal-200/55',
              subtitleText: 'text-teal-200/75',
              canvasBg: 'bg-[#f4f7f8]',
              workspaceTag: isExamOfficerRole
                ? 'Examinations'
                : isLibrarianRole
                  ? 'Library Desk'
                  : isStorekeeperRole
                    ? 'Stores & Assets'
                    : isTransportRole
                      ? 'Fleet & Transport'
                      : 'Staff Workspace',
            }
          : {
              sidebarBg: 'bg-[#082926]',
              sidebarBorder: 'border-[#13423d]',
              roleCardBg: 'bg-[#0d3531] border-[#144640]',
              badgeBg: 'bg-[#0f8c6c]',
              activeBtn: 'bg-[#0f8c6c] text-white font-semibold',
              inactiveBtn: 'text-emerald-100/80 hover:bg-[#0e3935] hover:text-white',
              sectionLabel: 'text-emerald-200/50',
              subtitleText: 'text-emerald-200/70',
              canvasBg: 'bg-[#f4f7f6]',
              workspaceTag: 'Management',
            };

  const getDefaultNavForRole = (): NavKey => {
    if (isParentRole) return 'parent_dashboard';
    if (isStudentRole) return 'student_portal';
    if (isTeacherRole) return 'teacher_dashboard';
    if (isExamOfficerRole) return 'examinations';
    if (isLibrarianRole) return 'library';
    if (isStorekeeperRole) return 'inventory';
    if (isTransportRole) return 'transport';
    if (isNonTeachingRole) return 'chat_room';
    if (isAccountantRole || isHrRole || isAdminOrOwner) return 'dashboard';
    return 'chat_room';
  };

  const [activeNav, setActiveNav] = useState<NavKey>(getDefaultNavForRole);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [liveSchool, setLiveSchool] = useState<School>(school);
  const [completingActivation, setCompletingActivation] = useState(false);
  const [activationDismissed, setActivationDismissed] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);

  // Account Password Change Modal
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  useEffect(() => {
    let active = true;
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!active) return;
        setMustChangePassword(data?.user?.user_metadata?.mustChangePassword === true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [actorUid]);

  useEffect(() => {
    setLiveSchool(school);
    setActivationDismissed(false);
  }, [school]);

  useEffect(() => {
    setActiveNav(getDefaultNavForRole());
  }, [effectiveRole, school.id]);

  const currentSchool = liveSchool && liveSchool.id === school.id ? liveSchool : school;
  const isLiveSchoolLocked =
    !isSuperAdmin &&
    (currentSchool.approved !== true || currentSchool.subscriptionStatus === 'suspended');

  useEffect(() => {
    if (!isAdminOrOwner || isLiveSchoolLocked || !currentSchool.id || !currentSchool.smsSenderId) return;
    if (currentSchool.smsSenderStatus === 'approved') return;

    let cancelled = false;
    const runSync = async () => {
      try {
        const res = await syncSchoolSenderStatus(currentSchool.id, true);
        if (!cancelled && res.status) {
          setLiveSchool((prev) =>
            prev && prev.id === currentSchool.id
              ? {
                  ...prev,
                  smsSenderStatus: res.status,
                  smsSenderMessage: res.message,
                  ...(res.approved
                    ? {
                        smsSenderApprovedName: res.senderId,
                        ...(res.newlyApproved ? { smsSenderApprovalAck: false } : {}),
                      }
                    : {}),
                }
              : prev
          );
        }
      } catch {
        // silent background sync
      }
    };

    runSync();
    const timer = window.setInterval(runSync, 60000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isAdminOrOwner, isLiveSchoolLocked, currentSchool.id, currentSchool.smsSenderId, currentSchool.smsSenderStatus]);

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
  const [parentWardContext, setParentWardContext] = useState<ParentWardContextPayload | null>(null);

  const canViewAllComplaints = isTrueAdminOrOwner;
  const linkedIdsKey = linkedStudentIds.join(',');

  // Detect whether a School Administrator personally has a child admitted in this school
  const adminChildStudents = useMemo(() => {
    if (!isTrueAdminOrOwner) return [] as Student[];
    const linkedSet = new Set(linkedStudentIds);
    const emailLower = actorEmail.trim().toLowerCase();
    const guardianLinkedIds = new Set<string>();
    guardians.forEach((g) => {
      if (
        g.portalUserUid === actorUid ||
        (emailLower && (g.email || '').trim().toLowerCase() === emailLower)
      ) {
        (g.studentIds || []).forEach((sid) => guardianLinkedIds.add(sid));
      }
    });
    return students.filter((s) => {
      if (linkedSet.has(s.id) || guardianLinkedIds.has(s.id)) return true;
      if (!emailLower) return false;
      if ((s.guardianEmail || '').trim().toLowerCase() === emailLower) return true;
      if ((s.fatherEmail || '').trim().toLowerCase() === emailLower) return true;
      if ((s.motherEmail || '').trim().toLowerCase() === emailLower) return true;
      if (
        Array.isArray(s.extraGuardians) &&
        s.extraGuardians.some((eg) => (eg.email || '').trim().toLowerCase() === emailLower)
      ) {
        return true;
      }
      return false;
    });
  }, [isTrueAdminOrOwner, students, guardians, linkedStudentIds, actorUid, actorEmail]);

  const adminHasAdmittedChild = adminChildStudents.length > 0;
  const adminChildStudentIds = useMemo(
    () => adminChildStudents.map((s) => s.id),
    [adminChildStudents]
  );
  const adminChildIdsKey = adminChildStudentIds.join(',');

  useEffect(() => {
    if (isTrueAdminOrOwner && adminViewMode === 'Parent' && !adminHasAdmittedChild) {
      setAdminViewMode('Administrator');
    }
  }, [isTrueAdminOrOwner, adminViewMode, adminHasAdmittedChild]);

  // Fetch safely scoped Parent/Student context (ward teachers, welfare, library books, transport & boarding)
  useEffect(() => {
    if (isLiveSchoolLocked) return;
    const viewingParentSide = isParentRole || activeNav === 'parent_portal';
    const viewingStudentSide = isStudentRole || activeNav === 'student_portal';
    const shouldFetchWardContext =
      viewingParentSide || viewingStudentSide;
    if (!shouldFetchWardContext) return;
    if (isTrueAdminOrOwner && viewingParentSide && !adminHasAdmittedChild) {
      setParentWardContext(null);
      return;
    }

    let cancelled = false;
    const previewIds =
      isTrueAdminOrOwner && viewingParentSide
        ? adminChildStudentIds
        : undefined;
    fetchParentWardContext(school.id, previewIds)
      .then((payload) => {
        if (!cancelled) setParentWardContext(payload);
      })
      .catch(() => {
        if (!cancelled) setParentWardContext(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    school.id,
    isLiveSchoolLocked,
    isParentRole,
    isStudentRole,
    isTrueAdminOrOwner,
    adminHasAdmittedChild,
    adminChildIdsKey,
    activeNav,
    linkedIdsKey,
  ]);

  // Base Role-Isolated Subscriptions (no cross-role or sensitive table downloads)
  useEffect(() => {
    const schoolDocUnsub = subscribeSchoolDoc(school.id, (updated) => {
      if (updated) setLiveSchool(updated);
    });
    if (isLiveSchoolLocked) {
      return () => schoolDocUnsub();
    }

    const unsubs: (() => void)[] = [
      schoolDocUnsub,
      subscribeSchoolSubcollection<AcademicYear>(school.id, 'academicYears', setAcademicYears),
      subscribeSchoolSubcollection<Term>(school.id, 'terms', setTerms),
      subscribeSchoolSubcollection<AppNotification>(school.id, 'notifications', setNotifications),
    ];

    if (!isTrueAdminOrOwner && (isParentRole || isStudentRole)) {
      unsubs.push(
        subscribeSchoolSubcollection<ClassRoom>(school.id, 'classes', setClasses),
        subscribeSchoolSubcollection<Subject>(school.id, 'subjects', setSubjects),
        subscribeSchoolSubcollection<Exam>(school.id, 'exams', setExams),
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
      if (isParentRole) {
        unsubs.push(subscribeParentComplaints<ParentComplaint>(school.id, actorUid, false, setComplaints));
      } else {
        setComplaints([]);
      }
      setFeeStructures([]);
      setGuardians([]);
      setEmployees([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setPayrollRuns([]);
      setSmsLogs([]);
      setLibraryBooks([]);
      setBookIssues([]);
      setInventory([]);
      setVehicles([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
      setChatMessages([]);
    } else if (!isTrueAdminOrOwner && isTeacherRole) {
      unsubs.push(
        subscribeSchoolSubcollection<ClassRoom>(school.id, 'classes', setClasses),
        subscribeSchoolSubcollection<Subject>(school.id, 'subjects', setSubjects),
        subscribeSchoolSubcollection<TimetableSlot>(school.id, 'timetables', setTimetables),
        subscribeSchoolSubcollection<Exam>(school.id, 'exams', setExams),
        subscribeScopedEmployees<Employee>(school.id, setEmployees, { stripCompensation: true }),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      fetchTeacherMessages(school.id)
        .then(setComplaints)
        .catch(() => setComplaints([]));
      setFeeStructures([]);
      setGuardians([]);
      setInvoices([]);
      setPayments([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setPayrollRuns([]);
      setSmsLogs([]);
      setLibraryBooks([]);
      setBookIssues([]);
      setInventory([]);
      setVehicles([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
    } else if (!isTrueAdminOrOwner && isHrRole) {
      unsubs.push(
        subscribeSchoolSubcollection<Employee>(school.id, 'employees', setEmployees),
        subscribeSchoolSubcollection<PayrollRun>(school.id, 'payrollRuns', setPayrollRuns),
        subscribeSchoolSubcollection<AttendanceRecord>(school.id, 'attendance', (rows) =>
          setAttendance(rows.filter((r) => r.type === 'staff'))
        ),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      setClasses([]);
      setSubjects([]);
      setTimetables([]);
      setExams([]);
      setFeeStructures([]);
      setLearningMaterials([]);
      setStudents([]);
      setGuardians([]);
      setMarks([]);
      setInvoices([]);
      setPayments([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setSmsLogs([]);
      setLibraryBooks([]);
      setBookIssues([]);
      setInventory([]);
      setVehicles([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
      setComplaints([]);
    } else if (!isTrueAdminOrOwner && isAccountantRole) {
      unsubs.push(
        subscribeSchoolSubcollection<ClassRoom>(school.id, 'classes', setClasses),
        subscribeSchoolSubcollection<FeeStructure>(school.id, 'feeStructures', setFeeStructures),
        subscribeSchoolSubcollection<Student>(school.id, 'students', setStudents),
        subscribeSchoolSubcollection<Invoice>(school.id, 'invoices', setInvoices),
        subscribeSchoolSubcollection<PaymentRecord>(school.id, 'payments', setPayments),
        subscribeSchoolSubcollection<ChartAccount>(school.id, 'chartOfAccounts', setChartOfAccounts),
        subscribeSchoolSubcollection<JournalEntry>(school.id, 'journalEntries', setJournalEntries),
        subscribeSchoolSubcollection<ExpenseRecord>(school.id, 'expenses', setExpenses),
        subscribeScopedEmployees<Employee>(school.id, setEmployees, { stripCompensation: true }),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      setSubjects([]);
      setTimetables([]);
      setExams([]);
      setLearningMaterials([]);
      setGuardians([]);
      setMarks([]);
      setPayrollRuns([]);
      setAttendance([]);
      setSmsLogs([]);
      setLibraryBooks([]);
      setBookIssues([]);
      setInventory([]);
      setVehicles([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
      setComplaints([]);
    } else if (!isTrueAdminOrOwner && isExamOfficerRole) {
      unsubs.push(
        subscribeSchoolSubcollection<ClassRoom>(school.id, 'classes', setClasses),
        subscribeSchoolSubcollection<Subject>(school.id, 'subjects', setSubjects),
        subscribeSchoolSubcollection<TimetableSlot>(school.id, 'timetables', setTimetables),
        subscribeSchoolSubcollection<Exam>(school.id, 'exams', setExams),
        subscribeSchoolSubcollection<Student>(school.id, 'students', setStudents),
        subscribeSchoolSubcollection<StudentMark>(school.id, 'marks', setMarks),
        subscribeSchoolSubcollection<AttendanceRecord>(school.id, 'attendance', (rows) =>
          setAttendance(rows.filter((r) => r.type === 'student'))
        ),
        subscribeSchoolSubcollection<LearningMaterial>(school.id, 'learningMaterials', setLearningMaterials),
        subscribeScopedEmployees<Employee>(school.id, setEmployees, { stripCompensation: true }),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      setFeeStructures([]);
      setGuardians([]);
      setInvoices([]);
      setPayments([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setPayrollRuns([]);
      setSmsLogs([]);
      setLibraryBooks([]);
      setBookIssues([]);
      setInventory([]);
      setVehicles([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
      setComplaints([]);
    } else if (!isTrueAdminOrOwner && isLibrarianRole) {
      unsubs.push(
        subscribeSchoolSubcollection<LibraryBook>(school.id, 'libraryBooks', setLibraryBooks),
        subscribeSchoolSubcollection<BookIssue>(school.id, 'bookIssues', setBookIssues),
        subscribeSchoolSubcollection<Student>(school.id, 'students', setStudents),
        subscribeScopedEmployees<Employee>(school.id, setEmployees, { stripCompensation: true }),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      setClasses([]);
      setSubjects([]);
      setTimetables([]);
      setExams([]);
      setFeeStructures([]);
      setLearningMaterials([]);
      setGuardians([]);
      setMarks([]);
      setInvoices([]);
      setPayments([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setPayrollRuns([]);
      setAttendance([]);
      setSmsLogs([]);
      setInventory([]);
      setVehicles([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
      setComplaints([]);
    } else if (!isTrueAdminOrOwner && isStorekeeperRole) {
      unsubs.push(
        subscribeSchoolSubcollection<InventoryAsset>(school.id, 'inventory', setInventory),
        subscribeScopedEmployees<Employee>(school.id, setEmployees, { stripCompensation: true }),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      setClasses([]);
      setSubjects([]);
      setTimetables([]);
      setExams([]);
      setFeeStructures([]);
      setLearningMaterials([]);
      setStudents([]);
      setGuardians([]);
      setMarks([]);
      setInvoices([]);
      setPayments([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setPayrollRuns([]);
      setAttendance([]);
      setSmsLogs([]);
      setLibraryBooks([]);
      setBookIssues([]);
      setVehicles([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
      setComplaints([]);
    } else if (!isTrueAdminOrOwner && isTransportRole) {
      unsubs.push(
        subscribeSchoolSubcollection<TransportVehicle>(school.id, 'vehicles', setVehicles),
        subscribeScopedEmployees<Employee>(school.id, setEmployees, { stripCompensation: true }),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      setClasses([]);
      setSubjects([]);
      setTimetables([]);
      setExams([]);
      setFeeStructures([]);
      setLearningMaterials([]);
      setStudents([]);
      setGuardians([]);
      setMarks([]);
      setInvoices([]);
      setPayments([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setPayrollRuns([]);
      setAttendance([]);
      setSmsLogs([]);
      setLibraryBooks([]);
      setBookIssues([]);
      setInventory([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
      setComplaints([]);
    } else if (!isTrueAdminOrOwner && isNonTeachingRole) {
      unsubs.push(
        subscribeScopedEmployees<Employee>(school.id, setEmployees, { stripCompensation: true }),
        subscribeSchoolSubcollection<AttendanceRecord>(school.id, 'attendance', (rows) =>
          setAttendance(rows.filter((r) => r.type === 'staff'))
        ),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      setClasses([]);
      setSubjects([]);
      setTimetables([]);
      setExams([]);
      setFeeStructures([]);
      setLearningMaterials([]);
      setStudents([]);
      setGuardians([]);
      setMarks([]);
      setInvoices([]);
      setPayments([]);
      setChartOfAccounts([]);
      setJournalEntries([]);
      setExpenses([]);
      setPayrollRuns([]);
      setSmsLogs([]);
      setLibraryBooks([]);
      setBookIssues([]);
      setInventory([]);
      setVehicles([]);
      setBoardingHouses([]);
      setWelfareRecords([]);
      setAuditLogs([]);
      setComplaints([]);
    } else if (isTrueAdminOrOwner) {
      unsubs.push(
        subscribeSchoolSubcollection<ClassRoom>(school.id, 'classes', setClasses),
        subscribeSchoolSubcollection<Subject>(school.id, 'subjects', setSubjects),
        subscribeSchoolSubcollection<TimetableSlot>(school.id, 'timetables', setTimetables),
        subscribeSchoolSubcollection<Exam>(school.id, 'exams', setExams),
        subscribeSchoolSubcollection<FeeStructure>(school.id, 'feeStructures', setFeeStructures),
        subscribeSchoolSubcollection<LearningMaterial>(school.id, 'learningMaterials', setLearningMaterials),
        subscribeParentComplaints<ParentComplaint>(school.id, actorUid, true, setComplaints),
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
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages),
        subscribeSchoolSubcollection<ChartAccount>(school.id, 'chartOfAccounts', setChartOfAccounts),
        subscribeSchoolSubcollection<JournalEntry>(school.id, 'journalEntries', setJournalEntries),
        subscribeSchoolSubcollection<ExpenseRecord>(school.id, 'expenses', setExpenses),
        subscribeSchoolSubcollection<PayrollRun>(school.id, 'payrollRuns', setPayrollRuns),
        subscribeSchoolSubcollection<AuditLog>(school.id, 'auditLogs', setAuditLogs)
      );
    }

    return () => unsubs.forEach((u) => u());
  }, [
    school.id,
    actorUid,
    canViewAllComplaints,
    isTrueAdminOrOwner,
    isParentRole,
    isStudentRole,
    isTeacherRole,
    isHrRole,
    isAccountantRole,
    isExamOfficerRole,
    isLibrarianRole,
    isStorekeeperRole,
    isTransportRole,
    isNonTeachingRole,
    linkedIdsKey,
    isLiveSchoolLocked,
  ]);

  // Strict Teacher & Parent/Student Matching
  const matchedTeacherEmp = useMemo(() => {
    const emailLower = actorEmail.toLowerCase();
    return employees.find(
      (e) =>
        (linkedEmployeeId && e.id === linkedEmployeeId) ||
        (emailLower && (e.email || '').toLowerCase() === emailLower)
    );
  }, [employees, linkedEmployeeId, actorEmail]);

  const teacherAssignedClassIds = useMemo(() => {
    if (!isTeacherRole || !matchedTeacherEmp) return [] as string[];
    const assignedClassIds = new Set<string>();
    classes.forEach((cls) => {
      if (
        cls.classTeacherId === matchedTeacherEmp.id ||
        cls.classTeacherIds?.includes(matchedTeacherEmp.id) ||
        matchedTeacherEmp.assignedClassIds?.includes(cls.id)
      ) {
        assignedClassIds.add(cls.id);
      }
    });
    timetables
      .filter((slot) => slot.teacherId === matchedTeacherEmp.id)
      .forEach((slot) => assignedClassIds.add(slot.classId));
    subjects
      .filter(
        (sub) =>
          sub.teacherId === matchedTeacherEmp.id ||
          sub.teacherIds?.includes(matchedTeacherEmp.id) ||
          matchedTeacherEmp.subjectIds?.includes(sub.id)
      )
      .forEach((sub) => {
        if (sub.classIds && sub.classIds.length > 0) {
          sub.classIds.forEach((cid) => assignedClassIds.add(cid));
        }
      });
    return Array.from(assignedClassIds).sort();
  }, [isTeacherRole, matchedTeacherEmp, classes, timetables, subjects]);

  const teacherAssignedClassIdsKey = teacherAssignedClassIds.join(',');
  const childClassIdsKey = useMemo(
    () =>
      isParentRole || isStudentRole
        ? Array.from(new Set(students.map((s) => s.classId).filter(Boolean)))
            .sort()
            .join(',')
        : '',
    [isParentRole, isStudentRole, students]
  );

  // Secondary Scoped Subscriptions: Teacher (assigned classes only) & Parent/Student (child classes only)
  useEffect(() => {
    if (isLiveSchoolLocked || isTrueAdminOrOwner) return;

    if (isTeacherRole) {
      if (teacherAssignedClassIds.length === 0 && !matchedTeacherEmp?.id) {
        setStudents([]);
        setMarks([]);
        setAttendance([]);
        setLearningMaterials([]);
        return;
      }
      const unsubs = [
        subscribeScopedByClassIds<Student>(school.id, 'students', teacherAssignedClassIds, setStudents),
        subscribeScopedByClassIds<StudentMark>(school.id, 'marks', teacherAssignedClassIds, setMarks),
        subscribeScopedByClassIds<AttendanceRecord>(school.id, 'attendance', teacherAssignedClassIds, setAttendance, {
          staffSelfId: matchedTeacherEmp?.id,
        }),
        subscribeScopedByClassIds<LearningMaterial>(
          school.id,
          'learningMaterials',
          teacherAssignedClassIds,
          setLearningMaterials
        ),
      ];
      return () => unsubs.forEach((u) => u());
    }

    if (isParentRole || isStudentRole) {
      const childClassIds = childClassIdsKey ? childClassIdsKey.split(',').filter(Boolean) : [];
      if (childClassIds.length === 0) {
        setTimetables([]);
        setLearningMaterials([]);
        return;
      }
      const unsubs = [
        subscribeScopedByClassIds<TimetableSlot>(school.id, 'timetables', childClassIds, setTimetables),
        subscribeScopedByClassIds<LearningMaterial>(
          school.id,
          'learningMaterials',
          childClassIds,
          setLearningMaterials,
          { includeOpenMaterials: true }
        ),
      ];
      return () => unsubs.forEach((u) => u());
    }
  }, [
    school.id,
    isLiveSchoolLocked,
    isTrueAdminOrOwner,
    isTeacherRole,
    isParentRole,
    isStudentRole,
    teacherAssignedClassIdsKey,
    childClassIdsKey,
    matchedTeacherEmp?.id,
  ]);

  const {
    teacherScopedClasses,
    teacherScopedStudents,
    teacherScopedMarks,
    teacherScopedAttendance,
    teacherScopedTimetables,
    teacherScopedMaterials,
  } = useMemo(() => {
    if (!isTeacherRole || isTrueAdminOrOwner) {
      return {
        teacherScopedClasses: classes,
        teacherScopedStudents: students,
        teacherScopedMarks: marks,
        teacherScopedAttendance: attendance,
        teacherScopedTimetables: timetables,
        teacherScopedMaterials: learningMaterials,
      };
    }

    if (!matchedTeacherEmp) {
      return {
        teacherScopedClasses: [] as ClassRoom[],
        teacherScopedStudents: [] as Student[],
        teacherScopedMarks: [] as StudentMark[],
        teacherScopedAttendance: [] as AttendanceRecord[],
        teacherScopedTimetables: [] as TimetableSlot[],
        teacherScopedMaterials: [] as LearningMaterial[],
      };
    }

    const assignedClassIds = new Set(teacherAssignedClassIds);
    const empTimetables = timetables.filter((slot) => slot.teacherId === matchedTeacherEmp.id);
    const empSubjects = subjects.filter(
      (sub) =>
        sub.teacherId === matchedTeacherEmp.id ||
        sub.teacherIds?.includes(matchedTeacherEmp.id) ||
        matchedTeacherEmp.subjectIds?.includes(sub.id)
    );
    const empSubjectIds = new Set(empSubjects.map((s) => s.id));
    const filteredClasses = classes.filter((c) => assignedClassIds.has(c.id));
    const filteredStudents = students.filter((s) => assignedClassIds.has(s.classId));
    const filteredStudentIds = new Set(filteredStudents.map((s) => s.id));
    const filteredMarks = marks.filter((m) => filteredStudentIds.has(m.studentId));
    const filteredAttendance = attendance.filter(
      (a) =>
        (a.classId && assignedClassIds.has(a.classId)) ||
        filteredStudentIds.has(a.targetId) ||
        a.targetId === matchedTeacherEmp.id
    );
    const filteredMaterials = learningMaterials.filter(
      (m) =>
        assignedClassIds.has(m.classId) &&
        (!m.subjectId || empSubjectIds.has(m.subjectId) || filteredClasses.some((c) => c.id === m.classId))
    );

    return {
      teacherScopedClasses: filteredClasses,
      teacherScopedStudents: filteredStudents,
      teacherScopedMarks: filteredMarks,
      teacherScopedAttendance: filteredAttendance,
      teacherScopedTimetables: empTimetables,
      teacherScopedMaterials: filteredMaterials,
    };
  }, [
    isTeacherRole,
    isTrueAdminOrOwner,
    matchedTeacherEmp,
    teacherAssignedClassIds,
    classes,
    students,
    marks,
    attendance,
    timetables,
    subjects,
    learningMaterials,
  ]);

  const {
    parentScopedClasses,
    parentScopedTimetables,
    parentScopedMaterials,
  } = useMemo(() => {
    if (!isParentRole && !isStudentRole) {
      return {
        parentScopedClasses: classes,
        parentScopedTimetables: timetables,
        parentScopedMaterials: learningMaterials,
      };
    }
    const targetStudents =
      isTrueAdminOrOwner && isParentRole ? adminChildStudents : students;
    const childClassIds = new Set(targetStudents.map((s) => s.classId).filter(Boolean));
    return {
      parentScopedClasses: classes.filter((c) => childClassIds.has(c.id)),
      parentScopedTimetables: timetables.filter((t) => childClassIds.has(t.classId)),
      parentScopedMaterials: learningMaterials.filter(
        (m) => !m.classId || childClassIds.has(m.classId)
      ),
    };
  }, [
    isParentRole,
    isStudentRole,
    isTrueAdminOrOwner,
    adminChildStudents,
    students,
    classes,
    timetables,
    learningMaterials,
  ]);

  // Real-time Dashboard calculations (zero hardcoded values)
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

  const monthlyCollectionChart = useMemo(() => {
    if (payments.length === 0) {
      return [
        { label: 'Billed', Amount: totalBilled },
        { label: 'Collected', Amount: totalCollected },
        { label: 'Pending', Amount: totalOutstanding },
        { label: 'Expenses', Amount: totalExpenses },
      ];
    }
    const grouped = new Map<string, number>();
    payments.forEach((p) => {
      const iso = (p.paidAt || '').slice(0, 7);
      if (!iso) return;
      grouped.set(iso, (grouped.get(iso) || 0) + Number(p.amount || 0));
    });
    const sortedKeys = Array.from(grouped.keys()).sort().slice(-6);
    if (sortedKeys.length === 0) {
      return [{ label: 'Collected', Amount: totalCollected }];
    }
    return sortedKeys.map((ym) => {
      const [y, m] = ym.split('-');
      return {
        label: m && y ? `${m}/${y}` : ym,
        Amount: grouped.get(ym) || 0,
      };
    });
  }, [payments, totalBilled, totalCollected, totalOutstanding, totalExpenses]);

  const topFeeDefaulters = useMemo(() => {
    return invoices
      .filter((inv) => Number(inv.balance || 0) > 0)
      .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0))
      .slice(0, 5)
      .map((inv) => {
        const student = students.find((s) => s.id === inv.studentId);
        const cls = classes.find((c) => c.id === student?.classId);
        return {
          id: inv.id,
          studentName: student ? `${student.firstName} ${student.lastName}` : inv.studentId,
          className: cls?.name || 'Unassigned',
          balance: Number(inv.balance || 0),
        };
      });
  }, [invoices, students, classes]);

  const recentPaymentsList = useMemo(() => {
    return [...payments]
      .sort((a, b) => (b.paidAt || '').localeCompare(a.paidAt || ''))
      .slice(0, 5)
      .map((p) => {
        const student = students.find((s) => s.id === p.studentId);
        return {
          id: p.id,
          reference: p.reference,
          method: p.method,
          studentName: student ? `${student.firstName} ${student.lastName}` : p.studentId,
          amount: Number(p.amount || 0),
        };
      });
  }, [payments, students]);

  const visibleNotifications = useMemo(() => {
    return notifications.filter((n) => {
      const target = (n.targetRole || '').trim();
      const text = `${n.title || ''} ${n.body || ''}`.toLowerCase();
      if (isParentRole) {
        if (target && !['All', 'Parent'].includes(target)) return false;
        return !/sender id|arkesel|payroll|salary|audit|sms limit|staff application/.test(text);
      }
      if (isStudentRole) {
        if (target && !['All', 'Student'].includes(target)) return false;
        return !/sender id|arkesel|payroll|salary|audit|sms limit|fee|payment|staff application/.test(text);
      }
      if (isTeacherRole) {
        return !target || ['All', 'Teacher', 'Class Teacher'].includes(target);
      }
      if (isHrRole) {
        return !target || ['All', 'Human Resource Manager'].includes(target);
      }
      if (isAccountantRole) {
        return !target || ['All', 'Accountant', 'Bursar'].includes(target);
      }
      if (!isAdminOrOwner) {
        return !target || target === 'All' || target === memberRole;
      }
      return true;
    });
  }, [notifications, isParentRole, isStudentRole, isTeacherRole, isHrRole, isAccountantRole, isAdminOrOwner, memberRole]);

  const unreadNotifs = visibleNotifications.filter((n) => !n.read).length;
  const openComplaintsCount = complaints.filter((c) => c.status === 'open').length;
  const openTeacherMessagesCount = complaints.filter(
    (c) =>
      c.status === 'open' &&
      c.recipientType === 'teacher' &&
      (!matchedTeacherEmp || !c.targetTeacherId || c.targetTeacherId === matchedTeacherEmp.id)
  ).length;

  const allNavItems: NavItemConfig[] = [
    { key: 'dashboard', label: 'Dashboard', section: 'MAIN', icon: LayoutDashboard },
    { key: 'teacher_dashboard', label: "Teacher's Dashboard", section: 'MAIN', icon: LayoutDashboard },
    { key: 'parent_dashboard', label: 'Dashboard', section: 'MAIN', icon: LayoutDashboard },
    { key: 'students', label: 'All Students', section: 'STUDENTS', icon: Users },
    { key: 'parent_wards', label: 'Wards & Welfare', section: 'STUDENTS', icon: Users },
    { key: 'attendance', label: 'Attendance', section: 'STUDENTS', icon: CalendarCheck },
    { key: 'fees', label: 'Fee Collection', section: 'FEES', icon: CreditCard },
    { key: 'parent_financials', label: 'Financial Reports', section: 'FEES', icon: CreditCard },
    { key: 'accounting', label: 'Expenses & Ledger', section: 'FEES', icon: FileSpreadsheet },
    { key: 'academics', label: 'Academics & Classes', section: 'ACADEMICS', icon: BookOpen },
    { key: 'examinations', label: 'Exams & Marks', section: 'ACADEMICS', icon: Award },
    { key: 'elearning', label: 'E-Learning', section: 'ACADEMICS', icon: GraduationCap },
    { key: 'parent_teachers', label: 'Class Teacher', section: 'ACADEMICS', icon: UserCheck },
    { key: 'parent_academics', label: 'Academic Reports', section: 'ACADEMICS', icon: GraduationCap },
    { key: 'parent_assignments', label: 'Assignments & Online Class', section: 'ACADEMICS', icon: ClipboardList },
    { key: 'parent_books', label: 'Required Book List', section: 'ACADEMICS', icon: BookMarked },
    { key: 'teacher_classes', label: 'Classes & Students', section: 'ACADEMICS', icon: Users },
    { key: 'teacher_attendance', label: 'Class Attendance', section: 'ACADEMICS', icon: CalendarCheck },
    { key: 'teacher_marks', label: 'Marks & Assessments', section: 'ACADEMICS', icon: Award },
    { key: 'teacher_materials', label: 'Online Class & Tasks', section: 'ACADEMICS', icon: BookOpen },
    { key: 'teacher_messages', label: 'Parent Messages', section: 'OPERATIONS', icon: MessageSquareWarning, badge: openTeacherMessagesCount },
    { key: 'teacher_portal', label: 'Teacher Portal', section: 'ACADEMICS', icon: Briefcase },
    { key: 'parent_portal', label: 'Parent Portal', section: 'ACADEMICS', icon: Users },
    { key: 'student_portal', label: 'Student Portal', section: 'ACADEMICS', icon: GraduationCap },
    { key: 'sms', label: 'Bulk SMS & Alerts', section: 'OPERATIONS', icon: MessageSquare },
    { key: 'chat_room', label: 'Staff Chat Room', section: 'OPERATIONS', icon: MessagesSquare },
    { key: 'parent_messages', label: 'Messages (Teacher / Admin)', section: 'OPERATIONS', icon: MessageSquareWarning },
    { key: 'complaints', label: 'Parent Complaints', section: 'OPERATIONS', icon: MessageSquareWarning, badge: openComplaintsCount },
    { key: 'hr_payroll', label: 'Staff & Payroll', section: 'OPERATIONS', icon: UserCheck },
    { key: 'library', label: 'Library', section: 'OPERATIONS', icon: BookOpen },
    { key: 'inventory', label: 'Inventory', section: 'OPERATIONS', icon: Package },
    { key: 'transport', label: 'Transport', section: 'OPERATIONS', icon: Bus },
    { key: 'boarding', label: 'Boarding', section: 'OPERATIONS', icon: Home },
    { key: 'welfare_clinic', label: 'Clinic & Welfare', section: 'OPERATIONS', icon: HeartPulse },
    { key: 'settings', label: 'Settings & Audit', section: 'ADMIN', icon: Settings },
  ];

  const navItems = useMemo(() => {
    if (isParentRole) {
      return allNavItems.filter((n) =>
        [
          'parent_dashboard',
          'parent_wards',
          'parent_teachers',
          'parent_academics',
          'parent_assignments',
          'parent_books',
          'parent_financials',
          'parent_messages',
        ].includes(n.key)
      );
    }
    if (isStudentRole) {
      return allNavItems.filter((n) => n.key === 'student_portal');
    }
    if (isTeacherRole) {
      return allNavItems.filter((n) =>
        [
          'teacher_dashboard',
          'teacher_classes',
          'teacher_attendance',
          'teacher_marks',
          'teacher_materials',
          'teacher_messages',
          'chat_room',
        ].includes(n.key)
      );
    }
    if (isHrRole) {
      return allNavItems.filter((n) =>
        ['dashboard', 'hr_payroll', 'attendance', 'chat_room'].includes(n.key)
      );
    }
    if (isAccountantRole) {
      return allNavItems.filter((n) =>
        ['dashboard', 'fees', 'accounting', 'students', 'chat_room'].includes(n.key)
      );
    }
    if (isExamOfficerRole) {
      return allNavItems.filter((n) =>
        ['examinations', 'academics', 'elearning', 'chat_room'].includes(n.key)
      );
    }
    if (isLibrarianRole) {
      return allNavItems.filter((n) => ['library', 'chat_room'].includes(n.key));
    }
    if (isStorekeeperRole) {
      return allNavItems.filter((n) => ['inventory', 'chat_room'].includes(n.key));
    }
    if (isTransportRole) {
      return allNavItems.filter((n) => ['transport', 'chat_room'].includes(n.key));
    }
    if (isNonTeachingRole) {
      return allNavItems.filter((n) => ['attendance', 'chat_room'].includes(n.key));
    }
    if (isAdminOrOwner) {
      return adminHasAdmittedChild
        ? allNavItems
        : allNavItems.filter((n) => n.key !== 'parent_portal');
    }
    return allNavItems.filter((n) => n.key === 'chat_room');
  }, [
    isParentRole,
    isStudentRole,
    isTeacherRole,
    isHrRole,
    isAccountantRole,
    isExamOfficerRole,
    isLibrarianRole,
    isStorekeeperRole,
    isTransportRole,
    isNonTeachingRole,
    isAdminOrOwner,
    adminHasAdmittedChild,
    openComplaintsCount,
    openTeacherMessagesCount,
  ]);

  const allowedNavSet = useMemo(() => new Set(navItems.map((n) => n.key)), [navItems]);

  useEffect(() => {
    if (!allowedNavSet.has(activeNav)) {
      setActiveNav(getDefaultNavForRole());
    }
  }, [allowedNavSet, activeNav, effectiveRole, school.id]);

  const navSections = useMemo(() => {
    const sectionOrder: { key: NavSectionKey; title: string }[] = [
      { key: 'MAIN', title: 'MAIN' },
      { key: 'STUDENTS', title: 'STUDENTS' },
      { key: 'FEES', title: 'FEES & FINANCE' },
      { key: 'ACADEMICS', title: 'ACADEMICS' },
      { key: 'OPERATIONS', title: 'OPERATIONS' },
      { key: 'ADMIN', title: 'ADMIN' },
    ];
    return sectionOrder
      .map((sec) => ({
        ...sec,
        items: navItems.filter((item) => item.section === sec.key),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [navItems]);

  const activeNavLabel =
    navItems.find((n) => n.key === activeNav)?.label ||
    allNavItems.find((n) => n.key === activeNav)?.label ||
    'Dashboard';

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      await populateSampleTenantRecords(currentSchool, classes, subjects, actorUid, actorEmail);
    } finally {
      setSeeding(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');
    if (newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
        data: { mustChangePassword: false },
      });
      if (error) {
        setPasswordError(error.message);
        return;
      }
      setMustChangePassword(false);
      setPasswordSuccess('Personal password updated successfully.');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const renderSidebarContent = () => (
    <div className={`flex h-full flex-col ${shellTheme.sidebarBg} text-slate-100`}>
      <div
        className={`flex items-center justify-between gap-2 border-b ${
          isParentRole ? 'bg-[#f59e0b] border-[#d97706] text-slate-950' : `${shellTheme.sidebarBorder}`
        } px-4 py-3.5`}
      >
        {!collapsed && (
          <div className="flex items-center gap-2.5 min-w-0">
            {currentSchool.logoUrl ? (
              <img
                src={currentSchool.logoUrl}
                alt={currentSchool.name}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-lg object-contain bg-white p-0.5 shrink-0"
              />
            ) : (
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  isParentRole ? 'bg-[#072347]' : shellTheme.badgeBg
                } text-xs font-bold text-white`}
              >
                {getInitials(currentSchool.name)}
              </div>
            )}
            <div className="min-w-0">
              <div
                className={`font-display text-sm font-bold tracking-tight truncate ${
                  isParentRole ? 'text-slate-950' : 'text-white'
                }`}
              >
                {currentSchool.name}
              </div>
              <div
                className={`font-mono text-[11px] truncate ${
                  isParentRole ? 'text-slate-900/80 font-semibold' : shellTheme.subtitleText
                }`}
              >
                {currentSchool.schoolCode} · {shellTheme.workspaceTag}
              </div>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className={`hidden lg:inline-flex rounded-lg p-1.5 cursor-pointer shrink-0 ${
            isParentRole ? 'text-slate-950 hover:bg-amber-400/60' : shellTheme.inactiveBtn
          }`}
          aria-label="Toggle sidebar"
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      {!collapsed && (
        isTeacherRole ? (
          <div className={`mx-3 mt-3 rounded-xl border px-3 py-3 text-center space-y-2 ${shellTheme.roleCardBg}`}>
            {matchedTeacherEmp?.photoUrl ? (
              <img
                src={matchedTeacherEmp.photoUrl}
                alt={matchedTeacherEmp.fullName}
                referrerPolicy="no-referrer"
                className="mx-auto h-14 w-14 rounded-full object-cover border-2 border-white/30"
              />
            ) : (
              <div className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${shellTheme.badgeBg} text-base font-bold text-white border-2 border-white/25`}>
                {getInitials(matchedTeacherEmp?.fullName || actorEmail)}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">
                Hello, {(matchedTeacherEmp?.fullName || actorEmail.split('@')[0]).split(' ')[0]}
              </div>
              <div className={`text-[11px] ${shellTheme.subtitleText} truncate`}>
                {matchedTeacherEmp?.roleTitle || effectiveRole}
              </div>
            </div>
          </div>
        ) : (
          <div className={`mx-3 mt-3 rounded-xl border px-3 py-2.5 ${shellTheme.roleCardBg}`}>
            <div className="flex items-center gap-2.5">
              <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${shellTheme.badgeBg} text-xs font-bold text-white`}>
                {getInitials(
                  isParentRole
                    ? ((isTrueAdminOrOwner ? adminChildStudents[0]?.guardianName : students[0]?.guardianName) || effectiveRole)
                    : effectiveRole
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {isParentRole
                    ? ((isTrueAdminOrOwner ? adminChildStudents[0]?.guardianName : students[0]?.guardianName) || 'Parent / Guardian')
                    : effectiveRole}
                </div>
                <div className="text-[11px] text-amber-300/90 truncate">
                  {isParentRole
                    ? `${(isTrueAdminOrOwner ? adminChildStudents : students).length} Admitted Ward${(isTrueAdminOrOwner ? adminChildStudents : students).length === 1 ? '' : 's'}`
                    : `${currentSchool.subscriptionPlan} Plan`}
                </div>
              </div>
            </div>
          </div>
        )
      )}

      {!collapsed && isTrueAdminOrOwner && (
        <div className="mx-3 mt-2.5 space-y-1">
          <label
            htmlFor="admin-workspace-mode-select"
            className={`block px-0.5 text-[10px] font-semibold uppercase tracking-wider ${shellTheme.sectionLabel}`}
          >
            Workspace Mode
          </label>
          <select
            id="admin-workspace-mode-select"
            value={adminViewMode}
            onChange={(e) => setAdminViewMode(e.target.value as AdminWorkspaceMode)}
            className="w-full rounded-lg border border-white/15 bg-black/25 px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-white/40 cursor-pointer"
          >
            <option value="Administrator" className="text-slate-900 bg-white">Administrator (Full School)</option>
            <option value="Teacher" className="text-slate-900 bg-white">Teacher Mode</option>
            <option value="Accountant" className="text-slate-900 bg-white">Accountant Mode</option>
            <option value="Human Resource Manager" className="text-slate-900 bg-white">HR Manager Mode</option>
            <option value="Examination Officer" className="text-slate-900 bg-white">Examination Officer Mode</option>
            <option value="Librarian" className="text-slate-900 bg-white">Librarian Mode</option>
            <option value="Storekeeper" className="text-slate-900 bg-white">Storekeeper Mode</option>
            <option value="Transport Manager" className="text-slate-900 bg-white">Transport Mode</option>
            <option value="Student" className="text-slate-900 bg-white">Student Mode</option>
            {adminHasAdmittedChild && (
              <option value="Parent" className="text-slate-900 bg-white">
                Parent Mode ({adminChildStudents.length} Ward{adminChildStudents.length === 1 ? '' : 's'})
              </option>
            )}
          </select>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {navSections.map((sec) => (
          <div key={sec.key} className="space-y-1">
            {!collapsed && (
              <div className={`px-3 pb-1 text-[10px] font-semibold tracking-wider ${shellTheme.sectionLabel} uppercase`}>
                {sec.title}
              </div>
            )}
            {sec.items.map((item) => {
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
                    active ? shellTheme.activeBtn : shellTheme.inactiveBtn
                  }`}
                  title={item.label}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {!collapsed && (
                    <span className="flex flex-1 items-center justify-between gap-2 truncate">
                      <span className="truncate">{item.label}</span>
                      {Boolean(item.badge && item.badge > 0) && (
                        <span className="font-mono text-[11px] font-bold tabular-nums text-amber-300">
                          {item.badge}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}

        <div className={`space-y-1 border-t ${shellTheme.sidebarBorder} pt-3`}>
          {!collapsed && (
            <div className={`px-3 pb-1 text-[10px] font-semibold tracking-wider ${shellTheme.sectionLabel} uppercase`}>
              ACCOUNT
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setPasswordError('');
              setPasswordSuccess('');
              setPasswordModalOpen(true);
              setMobileDrawer(false);
            }}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${shellTheme.inactiveBtn}`}
            title="Password Change"
          >
            <KeyRound className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="truncate">Password Change</span>}
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-950/50 hover:text-rose-200 transition-colors cursor-pointer whitespace-nowrap"
            title="Logout"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="truncate">Logout</span>}
          </button>
        </div>
      </nav>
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
            {isSuperAdmin && allAccessibleSchools.length > 1 && (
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
    <div
      className={`min-h-screen flex ${
        showSidebar ? shellTheme.canvasBg : 'bg-[#fbf8f2]'
      } text-slate-900 dark:bg-slate-950 dark:text-slate-100`}
    >
      {/* Desktop Collapsible Sidebar (hidden for Parent/Student top-bar family layout) */}
      {showSidebar && (
        <aside
          className={`hidden lg:block shrink-0 border-r ${shellTheme.sidebarBorder} ${shellTheme.sidebarBg} transition-all ${
            collapsed ? 'w-16' : 'w-64'
          }`}
        >
          {renderSidebarContent()}
        </aside>
      )}

      {/* Mobile Navigation Drawer */}
      {showSidebar && mobileDrawer && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileDrawer(false)} />
          <div className={`relative z-10 w-64 ${shellTheme.sidebarBg} h-full shadow-xl`}>
            <button
              type="button"
              onClick={() => setMobileDrawer(false)}
              className="absolute right-3 top-3 p-1.5 text-slate-200 hover:text-white"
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
        <header
          className={`sticky top-0 z-30 flex items-center justify-between gap-4 border-b px-4 sm:px-6 py-3 ${
            showSidebar
              ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
              : 'border-amber-200/80 bg-[#fdfbf7] dark:border-slate-800 dark:bg-slate-900'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            {showSidebar ? (
              <button
                type="button"
                onClick={() => setMobileDrawer(true)}
                className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 shrink-0"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
            ) : currentSchool.logoUrl ? (
              <img
                src={currentSchool.logoUrl}
                alt={currentSchool.name}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-lg object-contain bg-white border border-amber-200 p-0.5 shrink-0"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-700 text-xs font-bold text-white">
                {getInitials(currentSchool.name)}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="font-display text-base sm:text-lg font-bold text-slate-950 dark:text-white truncate">
                  {activeNavLabel}
                </h2>
                {isSuperAdmin && allAccessibleSchools.length > 1 && (
                  <Select
                    className="h-8 text-xs w-48 shrink-0"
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
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {effectiveRole}
                {isTrueAdminOrOwner && adminViewMode !== 'Administrator' ? ` (Admin Switch)` : ''} · {currentSchool.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
              <Calendar className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              <span>{academicYears[0]?.name || 'Academic Year'}</span>
              {terms[0]?.name ? <span>· {terms[0].name}</span> : null}
            </div>

            <PWAInstallButton compact />

            {!showSidebar && isTrueAdminOrOwner && (
              <Button
                size="sm"
                onClick={() => setAdminViewMode('Administrator')}
                className="whitespace-nowrap shrink-0"
              >
                Return to Admin Mode
              </Button>
            )}

            {!showSidebar && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setPasswordError('');
                  setPasswordSuccess('');
                  setPasswordModalOpen(true);
                }}
                className="whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-3.5 w-3.5" /> Password
              </Button>
            )}

            {isSuperAdmin && (
              <Button size="sm" variant="outline" onClick={onRegisterNewSchool} className="whitespace-nowrap shrink-0">
                + New School
              </Button>
            )}

            <div className="relative shrink-0">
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
                    {visibleNotifications.length === 0 ? (
                      <p className="py-4 text-xs text-slate-500 text-center">No notifications yet.</p>
                    ) : (
                      visibleNotifications.map((n) => (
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
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <Button size="sm" variant="ghost" onClick={onSignOut} title="Sign Out" className="shrink-0">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {mustChangePassword && (
            <Card className="mb-5 p-4 border-amber-300 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <KeyRound className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <div className="font-bold text-amber-950 dark:text-amber-200">
                    Temporary Password Active — Set Your Personal Password
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 mt-0.5">
                    You signed in with an administrator-issued temporary password. Choose a personal password now to secure your account.
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  setPasswordError('');
                  setPasswordSuccess('');
                  setPasswordModalOpen(true);
                }}
              >
                <KeyRound className="h-3.5 w-3.5" /> Set Personal Password
              </Button>
            </Card>
          )}

          {isAdminOrOwner &&
            !isParentRole &&
            !isStudentRole &&
            currentSchool.smsSenderStatus === 'approved' &&
            currentSchool.smsSenderApprovalAck !== true && (
              <Card className="mb-5 p-4 border-emerald-300 bg-emerald-50/80 dark:border-emerald-800 dark:bg-emerald-950/30 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <div className="font-bold text-emerald-950 dark:text-emerald-200">
                      SMS Sender ID Approved &amp; Live:{' '}
                      <span className="font-mono">{currentSchool.smsSenderApprovedName || currentSchool.smsSenderId}</span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 mt-0.5">
                      Arkesel has approved your school&apos;s Sender ID. All school SMS alerts and Bulk SMS campaigns can now be forwarded directly to parents, teachers, debtors, and staff under{' '}
                      <strong className="font-mono">{currentSchool.smsSenderApprovedName || currentSchool.smsSenderId}</strong>.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    onClick={async () => {
                      const approvedId = currentSchool.smsSenderApprovedName || currentSchool.smsSenderId || 'EDUGAP';
                      await updateSchoolProfile(currentSchool.id, {
                        smsSenderId: approvedId,
                        smsSenderApprovalAck: true,
                      });
                      setLiveSchool((prev) =>
                        prev ? { ...prev, smsSenderId: approvedId, smsSenderApprovalAck: true } : prev
                      );
                      setActiveNav('sms');
                    }}
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Forward SMS via {currentSchool.smsSenderApprovedName || currentSchool.smsSenderId}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await updateSchoolProfile(currentSchool.id, { smsSenderApprovalAck: true });
                      setLiveSchool((prev) => (prev ? { ...prev, smsSenderApprovalAck: true } : prev));
                    }}
                  >
                    Dismiss
                  </Button>
                </div>
              </Card>
            )}

          {allowedNavSet.has('dashboard') && activeNav === 'dashboard' && isAccountantRole && (
            <AccountantDashboard
              school={currentSchool}
              students={students}
              classes={classes}
              invoices={invoices}
              payments={payments}
              expenses={expenses}
              chartOfAccounts={chartOfAccounts}
              journalEntries={journalEntries}
              onNavigate={(nav) => setActiveNav(nav)}
              onOpenTopUp={() => setTopUpOpen(true)}
            />
          )}

          {allowedNavSet.has('dashboard') && activeNav === 'dashboard' && isHrRole && (
            <HrDashboard
              school={currentSchool}
              employees={employees}
              payrollRuns={payrollRuns}
              attendance={attendance}
              onNavigate={(nav) => setActiveNav(nav)}
            />
          )}

          {allowedNavSet.has('dashboard') && activeNav === 'dashboard' && isAdminOrOwner && !isAccountantRole && !isHrRole && (
            <div className="space-y-5">
              {/* Filter & Populate Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <Building2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>{currentSchool.name}</span>
                  <span>·</span>
                  <span className="font-mono">{currentSchool.schoolCode}</span>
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
                          <p className="text-slate-500">Generate personal Email &amp; SMS links for teachers and staff.</p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setActiveNav('hr_payroll')}>
                          Staff &amp; HR
                        </Button>
                      </div>
                    </div>
                  </Card>
                )}

              {isFinanceRole && currentSchool.smsCredits <= 10 && (
                <Card className="p-4 flex flex-wrap items-center justify-between gap-3 border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/20">
                  <div className="flex items-center gap-2.5 text-xs">
                    <Coins className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {currentSchool.smsCredits <= 0 ? 'SMS credit limit reached' : 'Low SMS credits'}:{' '}
                      <strong className="font-mono">{currentSchool.smsCredits} / {currentSchool.smsLimit ?? 100}</strong> credits remaining. Top up an SMS package at Platform Owner rates.
                    </span>
                  </div>
                  <Button size="sm" variant="gold" onClick={() => setTopUpOpen(true)}>
                    <Coins className="h-3.5 w-3.5" /> Top Up SMS Package
                  </Button>
                </Card>
              )}

              {/* 4 KPI Cards with Top Hairline Accent */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-4 border-t-2 border-t-sky-500">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                      <Users className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                        {activeScopedStudents.length}
                      </p>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Active Students</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Male: {maleCount} · Female: {femaleCount}
                      </p>
                    </div>
                  </div>
                </Card>

                <Card className="p-4 border-t-2 border-t-emerald-500">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                      <Coins className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                        {formatMoney(totalCollected, currentSchool.currency)}
                      </p>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Total Collected</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Today: {formatMoney(todayCollected, currentSchool.currency)}
                      </p>
                    </div>
                  </div>
                </Card>

                <Card className="p-4 border-t-2 border-t-rose-500">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                        {formatMoney(totalOutstanding, currentSchool.currency)}
                      </p>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Pending Fees</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {unpaidInvoicesCount} invoice{unpaidInvoicesCount === 1 ? '' : 's'} due
                      </p>
                    </div>
                  </div>
                </Card>

                <Card className="p-4 border-t-2 border-t-amber-500">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                      <FileSpreadsheet className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                        {formatMoney(totalExpenses, currentSchool.currency)}
                      </p>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Total Expenses</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        SMS Credits: {currentSchool.smsCredits}/{currentSchool.smsLimit ?? 100}
                      </p>
                    </div>
                  </div>
                </Card>
              </div>

              {/* Analytics Row: Monthly Fee Collection + Students by Class */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Card className="p-5">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <Coins className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                        Monthly Fee Collection ({currentSchool.currency})
                      </h3>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setActiveNav('fees')}>
                      View Ledger
                    </Button>
                  </div>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyCollectionChart}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip
                          formatter={(value) => [formatMoney(Number(value ?? 0), currentSchool.currency), 'Amount']}
                        />
                        <Bar dataKey="Amount" fill="#1d9bf0" radius={[6, 6, 0, 0]} maxBarSize={44} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="p-5">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <GraduationCap className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                      <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Students by Class</h3>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setActiveNav('academics')}>
                      Manage Classes
                    </Button>
                  </div>
                  {classEnrollmentBars.length === 0 ? (
                    <div className="h-60 flex flex-col items-center justify-center text-center text-xs text-slate-500 gap-2">
                      <p>No classes configured yet.</p>
                      <Button size="sm" variant="outline" onClick={() => setActiveNav('academics')}>
                        Set Up Classes
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                      {classEnrollmentBars.map((cls) => (
                        <div key={cls.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                              {cls.name}
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {cls.count}
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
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
              </div>

              {/* Quick Actions 8-Tile Grid */}
              <Card className="p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Zap className="h-4 w-4 text-amber-500" />
                  <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Quick Actions</h3>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveNav('students')}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-emerald-50 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      New Admission
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveNav('fees')}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-emerald-50 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Zap className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      Collect Fees
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveNav('attendance')}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-emerald-50 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <CalendarCheck className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      Attendance
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveNav('sms')}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-emerald-50 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <MessageSquare className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      Bulk SMS
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveNav('accounting')}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-emerald-50 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <FileSpreadsheet className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      Add Expense
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveNav('examinations')}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-emerald-50 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Award className="h-5 w-5 text-violet-600 dark:text-violet-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      Exams &amp; Marks
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveNav('hr_payroll')}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-emerald-50 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <UserCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      Staff &amp; Links
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveNav('settings')}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center hover:bg-emerald-50 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Settings className="h-5 w-5 text-slate-600 dark:text-slate-300" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      School Settings
                    </span>
                  </button>
                </div>
              </Card>

              {/* Top Fee Defaulters & Recent Payments */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Card className="p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                      <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Top Fee Defaulters</h3>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setActiveNav('fees')}>
                      View All
                    </Button>
                  </div>
                  {topFeeDefaulters.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500">No pending student fee balances.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            <th className="py-2 pr-2">Student</th>
                            <th className="py-2 pr-2">Class</th>
                            <th className="py-2 pr-2">Due</th>
                            <th className="py-2 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {topFeeDefaulters.map((row) => (
                            <tr key={row.id}>
                              <td className="py-2.5 pr-2 font-medium text-slate-900 dark:text-slate-100">
                                {row.studentName}
                              </td>
                              <td className="py-2.5 pr-2 text-slate-600 dark:text-slate-400">{row.className}</td>
                              <td className="py-2.5 pr-2 font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                                {formatMoney(row.balance, currentSchool.currency)}
                              </td>
                              <td className="py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => setActiveNav('fees')}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
                                >
                                  <Zap className="h-3 w-3" /> Collect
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
                      <CreditCard className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                      <h3 className="text-sm font-semibold text-slate-950 dark:text-white">Recent Payments</h3>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setActiveNav('fees')}>
                      View All
                    </Button>
                  </div>
                  {recentPaymentsList.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500">No payments recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            <th className="py-2 pr-2">Receipt</th>
                            <th className="py-2 pr-2">Student</th>
                            <th className="py-2 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {recentPaymentsList.map((row) => (
                            <tr key={row.id}>
                              <td className="py-2.5 pr-2 font-mono font-medium text-slate-700 dark:text-slate-300">
                                {row.reference}
                              </td>
                              <td className="py-2.5 pr-2 font-medium text-slate-900 dark:text-slate-100">
                                {row.studentName}
                              </td>
                              <td className="py-2.5 text-right font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {formatMoney(row.amount, currentSchool.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>

              {/* Latest Notices & School Alerts */}
              <Card className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Megaphone className="h-4 w-4 text-amber-500" />
                    <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                      Latest Notices &amp; Parent Complaints
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {openComplaintsCount > 0 && (
                      <Button size="sm" variant="outline" onClick={() => setActiveNav('complaints')}>
                        Review Complaints ({openComplaintsCount})
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setActiveNav('sms')}>
                      Manage Alerts
                    </Button>
                  </div>
                </div>

                {notifications.length === 0 && complaints.length === 0 && smsLogs.length === 0 ? (
                  <p className="py-3 text-xs text-slate-500">
                    No notices, parent complaints, or SMS dispatches recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {complaints.slice(0, 2).map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            Parent Complaint: {c.subject}
                          </div>
                          <p className="text-slate-500">
                            {c.submittedByEmail} · {c.status} · {formatDate(c.createdAt)}
                          </p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setActiveNav('complaints')}>
                          Open
                        </Button>
                      </div>
                    ))}
                    {notifications.slice(0, 3).map((n) => (
                      <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{n.title}</div>
                          <p className="text-slate-500">
                            {n.body} · {formatDate(n.createdAt)}
                          </p>
                        </div>
                      </div>
                    ))}
                    {notifications.length === 0 &&
                      complaints.length === 0 &&
                      smsLogs.slice(0, 3).map((log) => (
                        <div key={log.id} className="py-2.5">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            SMS Campaign ({log.status})
                          </div>
                          <p className="text-slate-500">
                            {log.message} · {log.recipientCount} recipient(s) · {formatDate(log.createdAt)}
                          </p>
                        </div>
                      ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          {allowedNavSet.has('students') && activeNav === 'students' && (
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
              readOnly={isAccountantRole}
            />
          )}

          {(activeNav === 'academics' || activeNav === 'examinations') && allowedNavSet.has(activeNav) && (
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
              canBroadcastSms={isAdminOrOwner}
              canConfigureReportCard={isAdminOrOwner}
            />
          )}

          {(activeNav === 'fees' || activeNav === 'accounting') && allowedNavSet.has(activeNav) && (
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

          {(activeNav === 'sms' || activeNav === 'attendance') && allowedNavSet.has(activeNav) && (
            <CommunicationAttendanceModule
              mode={activeNav}
              school={currentSchool}
              students={isAdminOrOwner ? students : []}
              employees={
                isNonTeachingRole && matchedTeacherEmp
                  ? [matchedTeacherEmp]
                  : employees
              }
              classes={isAdminOrOwner ? classes : []}
              invoices={isAdminOrOwner ? invoices : []}
              attendance={attendance}
              smsLogs={isAdminOrOwner ? smsLogs : []}
              allowedTabs={
                isAdminOrOwner
                  ? undefined
                  : isHrRole || isNonTeachingRole
                    ? ['staff_att']
                    : ['staff_att']
              }
            />
          )}

          {(activeNav === 'hr_payroll' ||
            activeNav === 'library' ||
            activeNav === 'inventory' ||
            activeNav === 'transport' ||
            activeNav === 'boarding' ||
            activeNav === 'elearning' ||
            activeNav === 'welfare_clinic' ||
            activeNav === 'settings') &&
            allowedNavSet.has(activeNav) && (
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
                isSchoolAdmin={isAdminOrOwner}
              />
            )}

          {allowedNavSet.has('chat_room') && activeNav === 'chat_room' && (
            <ChatRoomModule
              school={currentSchool}
              employees={employees}
              messages={chatMessages}
              actorUid={actorUid}
              actorEmail={actorEmail}
              fixedSenderEmployee={isAdminOrOwner ? undefined : matchedTeacherEmp}
              lockIdentity={!isAdminOrOwner}
            />
          )}

          {allowedNavSet.has('complaints') && activeNav === 'complaints' && isAdminOrOwner && (
            <ComplaintsInboxModule
              school={currentSchool}
              complaints={complaints}
              actorUid={actorUid}
              actorEmail={actorEmail}
            />
          )}

          {(activeNav === 'teacher_portal' ||
            activeNav === 'teacher_dashboard' ||
            activeNav === 'teacher_classes' ||
            activeNav === 'teacher_attendance' ||
            activeNav === 'teacher_marks' ||
            activeNav === 'teacher_materials' ||
            activeNav === 'teacher_messages') &&
            allowedNavSet.has(activeNav) && (
              <TeacherPortalModule
                school={currentSchool}
                employees={employees}
                classes={teacherScopedClasses}
                subjects={subjects}
                students={teacherScopedStudents}
                exams={exams}
                marks={teacherScopedMarks}
                attendance={teacherScopedAttendance}
                timetables={teacherScopedTimetables}
                learningMaterials={teacherScopedMaterials}
                chatMessages={chatMessages}
                complaints={complaints}
                academicYears={academicYears}
                terms={terms}
                memberRole={isTrueAdminOrOwner ? 'School Administrator' : memberRole}
                linkedEmployeeId={linkedEmployeeId}
                actorUid={actorUid}
                actorEmail={actorEmail}
                allowTeacherSwitch={isTrueAdminOrOwner}
                onRefreshMessages={() => {
                  if (!isTrueAdminOrOwner) {
                    fetchTeacherMessages(currentSchool.id)
                      .then(setComplaints)
                      .catch(() => {});
                  }
                }}
                hideInternalShell={isTeacherRole}
                controlledTab={
                  isTeacherRole
                    ? activeNav === 'teacher_classes'
                      ? 'classes'
                      : activeNav === 'teacher_attendance'
                        ? 'attendance'
                        : activeNav === 'teacher_marks'
                          ? 'marks'
                          : activeNav === 'teacher_materials'
                            ? 'timetable'
                            : activeNav === 'teacher_messages'
                              ? 'messages'
                              : 'overview'
                    : undefined
                }
                onTabChange={
                  isTeacherRole
                    ? (nextTab: TeacherTab) => {
                        if (nextTab === 'classes') setActiveNav('teacher_classes');
                        else if (nextTab === 'attendance') setActiveNav('teacher_attendance');
                        else if (nextTab === 'marks') setActiveNav('teacher_marks');
                        else if (nextTab === 'timetable') setActiveNav('teacher_materials');
                        else if (nextTab === 'messages') setActiveNav('teacher_messages');
                        else if (nextTab === 'chat') setActiveNav('chat_room');
                        else setActiveNav('teacher_dashboard');
                      }
                    : undefined
                }
              />
            )}

          {((activeNav === 'parent_portal' && (!isTrueAdminOrOwner || adminHasAdmittedChild)) ||
            activeNav === 'parent_dashboard' ||
            activeNav === 'parent_wards' ||
            activeNav === 'parent_teachers' ||
            activeNav === 'parent_academics' ||
            activeNav === 'parent_assignments' ||
            activeNav === 'parent_books' ||
            activeNav === 'parent_financials' ||
            activeNav === 'parent_messages' ||
            activeNav === 'student_portal') &&
            allowedNavSet.has(activeNav) && (
              <ParentStudentPortalModule
                portalType={activeNav === 'student_portal' ? 'student' : 'parent'}
                school={currentSchool}
                students={
                  isTrueAdminOrOwner && (isParentRole || activeNav === 'parent_portal')
                    ? adminChildStudents
                    : students
                }
                classes={parentScopedClasses}
                subjects={subjects}
                exams={exams}
                marks={
                  isTrueAdminOrOwner && (isParentRole || activeNav === 'parent_portal')
                    ? marks.filter((m) => adminChildStudentIds.includes(m.studentId))
                    : marks
                }
                invoices={
                  isTrueAdminOrOwner && (isParentRole || activeNav === 'parent_portal')
                    ? invoices.filter((i) => adminChildStudentIds.includes(i.studentId))
                    : invoices
                }
                payments={
                  isTrueAdminOrOwner && (isParentRole || activeNav === 'parent_portal')
                    ? payments.filter((p) => adminChildStudentIds.includes(p.studentId))
                    : payments
                }
                attendance={
                  isTrueAdminOrOwner && (isParentRole || activeNav === 'parent_portal')
                    ? attendance.filter(
                        (a) => a.type === 'student' && adminChildStudentIds.includes(a.targetId)
                      )
                    : attendance
                }
                timetables={parentScopedTimetables}
                learningMaterials={parentScopedMaterials}
                complaints={
                  isTrueAdminOrOwner && (isParentRole || activeNav === 'parent_portal')
                    ? complaints.filter(
                        (c) => adminChildStudentIds.includes(c.studentId) || c.submittedByUid === actorUid
                      )
                    : complaints
                }
                notifications={visibleNotifications}
                wardContext={parentWardContext}
                academicYears={academicYears}
                terms={terms}
                memberRole={
                  isTrueAdminOrOwner && (isParentRole || activeNav === 'parent_portal')
                    ? 'Parent'
                    : isTrueAdminOrOwner
                      ? 'School Administrator'
                      : memberRole
                }
                linkedStudentIds={
                  isTrueAdminOrOwner && (isParentRole || activeNav === 'parent_portal')
                    ? adminChildStudentIds
                    : linkedStudentIds
                }
                actorUid={actorUid}
                actorEmail={actorEmail}
                hideInternalShell={isParentRole}
                controlledTab={
                  isParentRole
                    ? activeNav === 'parent_wards'
                      ? 'wards'
                      : activeNav === 'parent_teachers'
                        ? 'teachers'
                        : activeNav === 'parent_academics'
                          ? 'academics'
                          : activeNav === 'parent_assignments'
                            ? 'assignments'
                            : activeNav === 'parent_books'
                              ? 'books'
                              : activeNav === 'parent_financials'
                                ? 'financials'
                                : activeNav === 'parent_messages'
                                  ? 'messages'
                                  : 'overview'
                    : undefined
                }
                onTabChange={
                  isParentRole
                    ? (nextTab: ParentPortalTab) => {
                        if (nextTab === 'wards') setActiveNav('parent_wards');
                        else if (nextTab === 'teachers') setActiveNav('parent_teachers');
                        else if (nextTab === 'academics') setActiveNav('parent_academics');
                        else if (nextTab === 'assignments') setActiveNav('parent_assignments');
                        else if (nextTab === 'books') setActiveNav('parent_books');
                        else if (nextTab === 'financials') setActiveNav('parent_financials');
                        else if (nextTab === 'messages') setActiveNav('parent_messages');
                        else setActiveNav('parent_dashboard');
                      }
                    : undefined
                }
              />
            )}
        </main>
      </div>

      <SmsTopUpModal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        school={currentSchool}
        triggerReason={
          currentSchool.smsCredits <= 0
            ? 'Your school has exhausted its assigned SMS quota. Top up an SMS package to resume notifications.'
            : ''
        }
        onSuccess={(newCredits, newLimit) => {
          setLiveSchool((prev) => ({
            ...prev,
            smsCredits: newCredits,
            smsLimit: newLimit,
          }));
        }}
      />

      <Modal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        title="Change Account Password"
        subtitle={`Signed in as ${actorEmail}`}
        maxWidth="max-w-md"
        compact
      >
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              New Password
            </label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              required
              minLength={6}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Confirm New Password
            </label>
            <Input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              required
              minLength={6}
            />
          </div>

          {passwordError && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
              {passwordError}
            </p>
          )}
          {passwordSuccess && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
              {passwordSuccess}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => setPasswordModalOpen(false)}>
              Close
            </Button>
            <Button type="submit" size="sm" disabled={passwordBusy}>
              {passwordBusy ? 'Updating...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
