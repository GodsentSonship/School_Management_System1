import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  ChevronDown,
  ClipboardList,
  Clock,
  CreditCard,
  FileSpreadsheet,
  FileWarning,
  GraduationCap,
  HeartPulse,
  Home,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  MessageSquareWarning,
  MessagesSquare,
  Moon,
  Package,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  UserCheck,
  UserCog,
  Users,
  Utensils,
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
  ParentWardContextPayload,
  PaymentRecord,
  PayrollRun,
  School,
  SmsLog,
  Student,
  StudentMark,
  PlatformPricingRules,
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
  syncSchoolPwaIcons,
  syncSchoolSenderStatus,
  updateSchoolProfile,
  updateTenantRecord,
} from '../services/edugapService';
import { computeLogoVersion } from '../lib/schoolIconGenerator';
import { supabase } from '../lib/supabase';
import { formatDate, formatMoney, getInitials } from '../lib/utils';
import {
  resolveOwnerWhatsAppHref,
  resolveSchoolParentGroupHref,
  resolveSchoolStaffGroupHref,
  resolveSchoolWhatsAppHref,
  WhatsAppButton,
} from '../lib/whatsapp';
import {
  getClassDepartment,
  getHeadedDepartmentsForEmployee,
  normalizeDepartmentName,
} from '../lib/departmentUtils';
import { Button, Card, Input, Modal, PWAInstallButton, Select } from './ui/Primitives';
import { StudentsModule } from './modules/StudentsModule';
import { ClassesDirectoryModule } from './modules/ClassesDirectoryModule';
import { AcademicsExamsModule } from './modules/AcademicsExamsModule';
import { FeesAccountingModule } from './modules/FeesAccountingModule';
import { CommunicationAttendanceModule } from './modules/CommunicationAttendanceModule';
import { HrPayrollOperationsModule } from './modules/HrPayrollOperationsModule';
import {
  ParentStudentPortalModule,
  type ParentPortalTab,
  type StudentPortalTab,
} from './modules/ParentStudentPortalModule';
import { TeacherPortalModule, type TeacherTab } from './modules/TeacherPortalModule';
import { ComplaintsInboxModule } from './modules/ComplaintsInboxModule';
import { ChatRoomModule } from './modules/ChatRoomModule';
import { getSchoolExpiryIso, isSchoolPlanExpired } from '../lib/subscription';
import { SmsTopUpModal } from './modals/SmsTopUpModal';
import { ReactivateSubscriptionModal } from './modals/ReactivateSubscriptionModal';
import { DocumentTemplateStudio } from './DocumentTemplateStudio';
import { AccountantDashboard } from './dashboards/AccountantDashboard';
import { AdminDashboardOverview, handleAdminCompleteActivation } from './dashboards/AdminDashboardOverview';
import { HrDashboard } from './dashboards/HrDashboard';
import { StaffPayslipsModule } from './modules/StaffPayslipsModule';
import { HeadmasterDeskModule, StaffQueriesPanel } from './modules/HeadmasterWorkflowsModule';
import { ParentMobileBottomBar } from './parent/ParentPortalExtras';
import { PopulateClassesSubjectsModal } from './academics/PopulateClassesSubjectsModal';

type NavKey =
  | 'dashboard'
  | 'students'
  | 'classes'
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
  | 'teacher_dept_timetable'
  | 'teacher_dept_teachers'
  | 'teacher_lesson_plans'
  | 'teacher_student_edits'
  | 'teacher_queries'
  | 'teacher_messages'
  | 'teacher_payslips'
  | 'headmaster_desk'
  | 'my_queries'
  | 'my_payslips'
  | 'parent_portal'
  | 'parent_dashboard'
  | 'parent_wards'
  | 'parent_teachers'
  | 'parent_academics'
  | 'parent_assignments'
  | 'parent_books'
  | 'parent_menu'
  | 'parent_financials'
  | 'parent_messages'
  | 'parent_settings'
  | 'student_portal'
  | 'student_dashboard'
  | 'student_learning'
  | 'student_reopening'
  | 'student_profile'
  | 'document_designer'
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
  mustChangePasswordInitial?: boolean;
  showAdminActivationBanner?: boolean;
  ownerPricingRules?: PlatformPricingRules;
  onToggleDark: () => void;
  onSwitchSchool: (school: School) => void;
  onSchoolUpdated?: (school: School) => void;
  onRegisterNewSchool: () => void;
  onSignOut: () => void;
}

const AdminSubscriptionCountdown: React.FC<{
  targetIso?: string;
  isTrial?: boolean;
}> = ({ targetIso, isTrial }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!targetIso) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [targetIso]);

  if (!targetIso) return null;
  const endMs = new Date(targetIso).getTime();
  if (!Number.isFinite(endMs)) return null;

  const diffMs = endMs - nowMs;
  const expired = diffMs <= 0;
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const urgent = !expired && days < 3;

  const colorCls = expired
    ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-800/80 dark:bg-red-950/40 dark:text-red-300'
    : urgent
      ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/80 dark:bg-amber-950/40 dark:text-amber-300'
      : 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-700/50 dark:bg-emerald-950/30 dark:text-emerald-300';

  return (
    <div
      className={`hidden sm:flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${colorCls}`}
      title={
        expired
          ? 'School subscription has expired'
          : `Remaining ${isTrial ? 'trial' : 'subscription'} time until ${new Date(targetIso).toLocaleString()}`
      }
    >
      <Clock className="h-3.5 w-3.5 shrink-0" />
      {expired ? (
        <span>Plan Expired</span>
      ) : (
        <span>
          {isTrial ? 'Trial: ' : 'Time Left: '}
          {days}d {pad(hours)}h {pad(mins)}m {pad(secs)}s
        </span>
      )}
    </div>
  );
};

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
  mustChangePasswordInitial,
  showAdminActivationBanner = false,
  ownerPricingRules,
  onToggleDark,
  onSwitchSchool,
  onSchoolUpdated,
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
  const isTeacherRole =
    effectiveRole === 'Teacher' ||
    effectiveRole === 'Class Teacher' ||
    effectiveRole === 'Departmental Head';
  const isAccountantRole =
    effectiveRole === 'Accountant' ||
    effectiveRole === 'Bursar' ||
    effectiveRole === 'Financial Officer' ||
    effectiveRole === 'Account Officer';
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
  const isProprietorOrSchoolAdmin =
    isSuperAdmin ||
    (effectiveRole === 'Administrator' &&
      (school.ownerUid === actorUid ||
        ['School Proprietor', 'School Administrator', 'Platform Super Admin'].includes(memberRole))) ||
    ['School Proprietor', 'School Administrator', 'Platform Super Admin'].includes(effectiveRole);
  const isStaffRole =
    isTeacherRole ||
    isAccountantRole ||
    isHrRole ||
    isExamOfficerRole ||
    isLibrarianRole ||
    isStorekeeperRole ||
    isTransportRole ||
    isNonTeachingRole ||
    effectiveRole === 'Headteacher/Principal' ||
    effectiveRole === 'Assistant Administrator';
  const isFinanceRole = isAdminOrOwner || isAccountantRole;

  const showSidebar = true;

  const shellTheme = {
    sidebarBg: 'bg-[#140a13]',
    sidebarBorder: 'border-white/10',
    roleCardBg: 'bg-white/[0.04] border-white/10',
    badgeBg: 'bg-gradient-to-br from-rose-500 to-pink-700 text-white',
    activeBtn: 'sidebar-active-cutout font-semibold',
    activeCollapsedBtn: 'bg-white text-[#160a14] font-semibold rounded-xl shadow-xs',
    inactiveBtn: 'text-rose-100/70 hover:bg-white/[0.06] hover:text-white rounded-xl',
    sectionLabel: 'text-rose-200/45',
    subtitleText: 'text-rose-200/60',
    canvasBg: 'bg-[#faf8fa] dark:bg-[#0f070e]',
    workspaceTag: isParentRole
      ? 'Parent Portal'
      : isStudentRole
        ? 'Student Portal'
        : isTeacherRole
          ? 'Teacher Studio'
          : isAccountantRole
            ? 'Treasury & Accounts'
            : isHrRole
              ? 'People & Payroll'
              : isExamOfficerRole
                ? 'Examinations'
                : isLibrarianRole
                  ? 'Library Desk'
                  : isStorekeeperRole
                    ? 'Stores & Assets'
                    : isTransportRole
                      ? 'Fleet & Transport'
                      : isAdminOrOwner
                        ? 'Administration'
                        : 'Staff Workspace',
  };

  const getDefaultNavForRole = (): NavKey => {
    if (isParentRole) return 'parent_dashboard';
    if (isStudentRole) return 'student_dashboard';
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
  const [expandedSections, setExpandedSections] = useState<Record<NavSectionKey, boolean>>({
    MAIN: true,
    STUDENTS: true,
    FEES: true,
    ACADEMICS: false,
    OPERATIONS: false,
    ADMIN: false,
  });
  const [showNotifs, setShowNotifs] = useState(false);
  const [headerQuery, setHeaderQuery] = useState('');
  const [headerSearchOpen, setHeaderSearchOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [liveSchool, setLiveSchool] = useState<School>(school);
  const [completingActivation, setCompletingActivation] = useState(false);
  const [activationDismissed, setActivationDismissed] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);

  // Account Password Change Modal
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(Boolean(mustChangePasswordInitial));
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  useEffect(() => {
    if (typeof mustChangePasswordInitial === 'boolean') {
      setMustChangePassword(mustChangePasswordInitial);
      return;
    }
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
  }, [actorUid, mustChangePasswordInitial]);

  useEffect(() => {
    setLiveSchool(school);
    setActivationDismissed(false);
  }, [school]);

  useEffect(() => {
    setActiveNav(getDefaultNavForRole());
  }, [effectiveRole, school.id]);

  const [reactivateOpen, setReactivateOpen] = useState(false);
  const [expiryNowMs, setExpiryNowMs] = useState(() => Date.now());

  const currentSchool = liveSchool && liveSchool.id === school.id ? liveSchool : school;
  const isLiveSchoolExpired = !isSuperAdmin && isSchoolPlanExpired(currentSchool, expiryNowMs);
  const isLiveSchoolLocked =
    !isSuperAdmin &&
    (currentSchool.approved !== true ||
      currentSchool.subscriptionStatus === 'suspended' ||
      isLiveSchoolExpired);

  useEffect(() => {
    if (isSuperAdmin || isLiveSchoolExpired) return;
    const id = window.setInterval(() => setExpiryNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [isSuperAdmin, isLiveSchoolExpired]);

  const pwaIconSyncAttemptedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isAdminOrOwner || !currentSchool.id || !currentSchool.logoUrl) return;
    const expectedVersion = computeLogoVersion(currentSchool.logoUrl);
    if (!expectedVersion || currentSchool.pwaIcons?.version === expectedVersion) return;
    const syncKey = `${currentSchool.id}:${expectedVersion}`;
    if (pwaIconSyncAttemptedRef.current.has(syncKey)) return;
    pwaIconSyncAttemptedRef.current.add(syncKey);
    let cancelled = false;
    void syncSchoolPwaIcons(currentSchool.id, currentSchool.logoUrl).then((res) => {
      if (cancelled || !res.ok || !res.pwaIcons) return;
      const nextPwaIcons = res.pwaIcons;
      setLiveSchool((prev) =>
        prev && prev.id === currentSchool.id ? { ...prev, pwaIcons: nextPwaIcons } : prev
      );
      onSchoolUpdated?.({ ...currentSchool, pwaIcons: nextPwaIcons });
    });
    return () => {
      cancelled = true;
    };
  }, [isAdminOrOwner, currentSchool.id, currentSchool.logoUrl, currentSchool.pwaIcons?.version, onSchoolUpdated]);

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
  const [populateCurriculumOpen, setPopulateCurriculumOpen] = useState(false);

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
    const viewingStudentSide =
      isStudentRole || activeNav === 'student_portal' || activeNav.startsWith('student_');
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
        subscribeSchoolSubcollection<FeeStructure>(school.id, 'feeStructures', setFeeStructures),
        subscribeScopedEmployees<Employee>(school.id, setEmployees, { stripCompensation: true }),
        subscribeSchoolSubcollection<ChatMessage>(school.id, 'chatMessages', setChatMessages)
      );
      fetchTeacherMessages(school.id)
        .then(setComplaints)
        .catch(() => setComplaints([]));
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

  const headedDepartments = useMemo(
    () =>
      getHeadedDepartmentsForEmployee(
        currentSchool,
        matchedTeacherEmp,
        actorEmail,
        effectiveRole,
        classes
      ),
    [currentSchool, matchedTeacherEmp, actorEmail, effectiveRole, classes]
  );

  const teacherAssignedClassIds = useMemo(() => {
    if (!isTeacherRole || !matchedTeacherEmp) return [] as string[];
    const assignedClassIds = new Set<string>();
    const headedDeptNames = new Set(headedDepartments.map((d) => d.name.toLowerCase()));
    classes.forEach((cls) => {
      if (
        cls.classTeacherId === matchedTeacherEmp.id ||
        cls.classTeacherIds?.includes(matchedTeacherEmp.id) ||
        matchedTeacherEmp.assignedClassIds?.includes(cls.id) ||
        (headedDeptNames.size > 0 &&
          headedDeptNames.has(getClassDepartment(cls, currentSchool).toLowerCase()))
      ) {
        assignedClassIds.add(cls.id);
      }
    });
    timetables
      .filter((slot) => slot.teacherId === matchedTeacherEmp.id)
      .forEach((slot) => assignedClassIds.add(slot.classId));
    subjects.forEach((sub) => {
      const mappedClassIds = sub.classTeacherMap
        ? Object.entries(sub.classTeacherMap)
            .filter(([, tid]) => tid === matchedTeacherEmp.id)
            .map(([cid]) => cid)
        : [];
      const isGeneralTeacher =
        sub.teacherId === matchedTeacherEmp.id ||
        sub.teacherIds?.includes(matchedTeacherEmp.id) ||
        matchedTeacherEmp.subjectIds?.includes(sub.id);

      mappedClassIds.forEach((cid) => assignedClassIds.add(cid));
      if (isGeneralTeacher && sub.classIds && sub.classIds.length > 0) {
        sub.classIds.forEach((cid) => {
          const explicitOther = sub.classTeacherMap?.[cid];
          if (!explicitOther || explicitOther === matchedTeacherEmp.id) {
            assignedClassIds.add(cid);
          }
        });
      }
    });
    return Array.from(assignedClassIds).sort();
  }, [isTeacherRole, matchedTeacherEmp, headedDepartments, currentSchool, classes, timetables, subjects]);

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
    const headedDeptNames = new Set(headedDepartments.map((d) => d.name.toLowerCase()));
    const headedDeptClassIds = new Set(
      classes
        .filter((c) => headedDeptNames.has(getClassDepartment(c, currentSchool).toLowerCase()))
        .map((c) => c.id)
    );
    const empTimetables = timetables.filter(
      (slot) =>
        slot.teacherId === matchedTeacherEmp.id ||
        headedDeptClassIds.has(slot.classId) ||
        (slot.department && headedDeptNames.has(normalizeDepartmentName(slot.department).toLowerCase()))
    );
    const empSubjects = subjects.filter(
      (sub) =>
        sub.teacherId === matchedTeacherEmp.id ||
        sub.teacherIds?.includes(matchedTeacherEmp.id) ||
        matchedTeacherEmp.subjectIds?.includes(sub.id) ||
        Boolean(
          sub.classTeacherMap &&
            Object.values(sub.classTeacherMap).includes(matchedTeacherEmp.id)
        )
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
    headedDepartments,
    currentSchool,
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

  // Real-time header search helpers & notice count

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
        return !target || ['All', 'Accountant', 'Bursar', 'Financial Officer', 'Account Officer'].includes(target);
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
    { key: 'student_dashboard', label: 'Dashboard', section: 'MAIN', icon: LayoutDashboard },
    { key: 'students', label: 'All Students', section: 'STUDENTS', icon: Users },
    { key: 'parent_wards', label: 'Wards & Welfare', section: 'STUDENTS', icon: Users },
    { key: 'student_reopening', label: 'Reopening Registration', section: 'STUDENTS', icon: CalendarCheck },
    { key: 'attendance', label: 'Attendance', section: 'STUDENTS', icon: CalendarCheck },
    { key: 'fees', label: 'Fee Collection', section: 'FEES', icon: CreditCard },
    { key: 'parent_financials', label: 'Financial Reports', section: 'FEES', icon: CreditCard },
    { key: 'accounting', label: 'Expenses & Ledger', section: 'FEES', icon: FileSpreadsheet },
    {
      key: 'classes',
      label: 'Class',
      section: 'ACADEMICS',
      icon: Building2,
    },
    {
      key: 'academics',
      label: 'Academics & Classes',
      section: 'ACADEMICS',
      icon: BookOpen,
      badge: (currentSchool.teacherAssignmentRequests || []).filter((r) => r.status === 'pending').length,
    },
    { key: 'examinations', label: 'Exams & Marks', section: 'ACADEMICS', icon: Award },
    { key: 'elearning', label: 'E-Learning', section: 'ACADEMICS', icon: GraduationCap },
    { key: 'student_learning', label: 'Online Class & Timetable', section: 'ACADEMICS', icon: BookOpen },
    { key: 'parent_teachers', label: 'Class Teacher', section: 'ACADEMICS', icon: UserCheck },
    { key: 'parent_academics', label: 'Academic Reports', section: 'ACADEMICS', icon: GraduationCap },
    { key: 'parent_assignments', label: 'Assignments & Online Class', section: 'ACADEMICS', icon: ClipboardList },
    { key: 'parent_books', label: 'Required Book List', section: 'ACADEMICS', icon: BookMarked },
    { key: 'parent_menu', label: 'Weekly Menu', section: 'OPERATIONS', icon: Utensils },
    { key: 'parent_settings', label: 'Settings & Help', section: 'ADMIN', icon: Settings },
    { key: 'teacher_classes', label: 'Classes & Students', section: 'ACADEMICS', icon: Users },
    { key: 'teacher_attendance', label: 'Class Attendance', section: 'ACADEMICS', icon: CalendarCheck },
    { key: 'teacher_marks', label: 'Marks & Assessments', section: 'ACADEMICS', icon: Award },
    { key: 'teacher_materials', label: 'Online Class & Tasks', section: 'ACADEMICS', icon: BookOpen },
    { key: 'teacher_lesson_plans', label: 'Weekly Lesson Plans', section: 'ACADEMICS', icon: BookOpen },
    {
      key: 'teacher_student_edits',
      label:
        headedDepartments.length > 0 || effectiveRole === 'Departmental Head'
          ? 'Student Edit Approvals'
          : 'My Edit Requests',
      section: 'STUDENTS',
      icon: UserCheck,
    },
    { key: 'teacher_dept_timetable', label: 'Department Timetable', section: 'ACADEMICS', icon: Calendar },
    { key: 'teacher_dept_teachers', label: 'Department Teachers', section: 'ACADEMICS', icon: UserCheck },
    { key: 'teacher_queries', label: 'My Queries', section: 'OPERATIONS', icon: FileWarning },
    { key: 'teacher_messages', label: 'Parent Messages', section: 'OPERATIONS', icon: MessageSquareWarning, badge: openTeacherMessagesCount },
    { key: 'teacher_payslips', label: 'My Payslips', section: 'OPERATIONS', icon: Receipt },
    { key: 'teacher_portal', label: 'Teacher Portal', section: 'ACADEMICS', icon: Briefcase },
    { key: 'parent_portal', label: 'Parent Portal', section: 'ACADEMICS', icon: Users },
    { key: 'student_portal', label: 'Student Portal', section: 'ACADEMICS', icon: GraduationCap },
    { key: 'headmaster_desk', label: 'Headmaster Desk', section: 'OPERATIONS', icon: FileWarning },
    { key: 'sms', label: 'Bulk SMS & Alerts', section: 'OPERATIONS', icon: MessageSquare },
    { key: 'chat_room', label: 'Staff Chat Room', section: 'OPERATIONS', icon: MessagesSquare },
    { key: 'parent_messages', label: 'Messages (Teacher / Admin)', section: 'OPERATIONS', icon: MessageSquareWarning },
    { key: 'complaints', label: 'Parent Complaints', section: 'OPERATIONS', icon: MessageSquareWarning, badge: openComplaintsCount },
    { key: 'hr_payroll', label: 'Staff & Payroll', section: 'OPERATIONS', icon: UserCheck },
    { key: 'my_queries', label: 'My Queries', section: 'OPERATIONS', icon: FileWarning },
    { key: 'my_payslips', label: 'My Payslips', section: 'OPERATIONS', icon: Receipt },
    { key: 'library', label: 'Library', section: 'OPERATIONS', icon: BookOpen },
    { key: 'inventory', label: 'Inventory', section: 'OPERATIONS', icon: Package },
    { key: 'transport', label: 'Transport', section: 'OPERATIONS', icon: Bus },
    { key: 'boarding', label: 'Boarding', section: 'OPERATIONS', icon: Home },
    { key: 'welfare_clinic', label: 'Clinic & Welfare', section: 'OPERATIONS', icon: HeartPulse },
    { key: 'student_profile', label: 'My Profile', section: 'ADMIN', icon: UserCog },
    { key: 'document_designer', label: 'Receipts & Reports Designer', section: 'ADMIN', icon: Palette },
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
          'parent_menu',
          'parent_financials',
          'parent_messages',
          'parent_settings',
        ].includes(n.key)
      );
    }
    if (isStudentRole) {
      return allNavItems.filter((n) =>
        ['student_dashboard', 'student_learning', 'student_reopening', 'student_profile'].includes(
          n.key
        )
      );
    }
    if (isTeacherRole) {
      const teacherAllowedKeys = [
        'teacher_dashboard',
        'teacher_classes',
        'teacher_attendance',
        'teacher_marks',
        'teacher_materials',
        'teacher_lesson_plans',
        'teacher_student_edits',
        ...(headedDepartments.length > 0 || effectiveRole === 'Departmental Head'
          ? ['teacher_dept_timetable', 'teacher_dept_teachers']
          : []),
        'teacher_queries',
        'teacher_messages',
        'teacher_payslips',
        'chat_room',
      ];
      return allNavItems.filter((n) => teacherAllowedKeys.includes(n.key));
    }
    if (isHrRole) {
      return allNavItems.filter((n) =>
        ['dashboard', 'hr_payroll', 'attendance', 'my_queries', 'my_payslips', 'chat_room'].includes(n.key)
      );
    }
    if (isAccountantRole) {
      return allNavItems.filter((n) =>
        ['dashboard', 'fees', 'accounting', 'students', 'my_queries', 'my_payslips', 'chat_room'].includes(n.key)
      );
    }
    if (isExamOfficerRole) {
      return allNavItems.filter((n) =>
        ['examinations', 'academics', 'elearning', 'my_queries', 'my_payslips', 'chat_room'].includes(n.key)
      );
    }
    if (isLibrarianRole) {
      return allNavItems.filter((n) => ['library', 'my_queries', 'my_payslips', 'chat_room'].includes(n.key));
    }
    if (isStorekeeperRole) {
      return allNavItems.filter((n) => ['inventory', 'my_queries', 'my_payslips', 'chat_room'].includes(n.key));
    }
    if (isTransportRole) {
      return allNavItems.filter((n) => ['transport', 'my_queries', 'my_payslips', 'chat_room'].includes(n.key));
    }
    if (isNonTeachingRole) {
      return allNavItems.filter((n) => ['attendance', 'my_queries', 'my_payslips', 'chat_room'].includes(n.key));
    }
    if (isAdminOrOwner) {
      const hiddenForAdmin = new Set<NavKey>([
        'teacher_payslips',
        'teacher_lesson_plans',
        'teacher_student_edits',
        'teacher_queries',
        'my_queries',
        'parent_menu',
        'parent_settings',
        ...(adminHasAdmittedChild ? [] : (['parent_portal'] as NavKey[])),
      ]);
      return allNavItems.filter((n) => !hiddenForAdmin.has(n.key));
    }
    return allNavItems.filter((n) => ['my_queries', 'my_payslips', 'chat_room'].includes(n.key));
  }, [
    isParentRole,
    isStudentRole,
    isTeacherRole,
    headedDepartments.length,
    effectiveRole,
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
    const sectionMeta: {
      key: NavSectionKey;
      title: string;
      icon: React.ComponentType<{ className?: string }>;
    }[] = [
      { key: 'MAIN', title: 'Overview', icon: LayoutDashboard },
      { key: 'STUDENTS', title: 'People', icon: Users },
      { key: 'FEES', title: 'Finance', icon: CreditCard },
      { key: 'ACADEMICS', title: 'Academics', icon: BookOpen },
      { key: 'OPERATIONS', title: 'Operations', icon: Briefcase },
      { key: 'ADMIN', title: 'System', icon: Settings },
    ];
    return sectionMeta
      .map((sec) => ({
        ...sec,
        items: navItems.filter((item) => item.section === sec.key),
        badgeTotal: navItems
          .filter((item) => item.section === sec.key)
          .reduce((acc, it) => acc + Number(it.badge || 0), 0),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [navItems]);

  useEffect(() => {
    const currentItem = navItems.find((n) => n.key === activeNav);
    if (!currentItem) return;
    setExpandedSections((prev) =>
      prev[currentItem.section] ? prev : { ...prev, [currentItem.section]: true }
    );
  }, [activeNav, navItems]);

  const activeNavLabel =
    navItems.find((n) => n.key === activeNav)?.label ||
    allNavItems.find((n) => n.key === activeNav)?.label ||
    'Dashboard';

  const headerSearchResults = useMemo(() => {
    const q = headerQuery.trim().toLowerCase();
    if (!q) return [];
    const results: { id: string; title: string; subtitle: string; nav: NavKey }[] = [];
    navItems.forEach((n) => {
      if (n.label.toLowerCase().includes(q)) {
        results.push({ id: `nav-${n.key}`, title: n.label, subtitle: 'Navigation Section', nav: n.key });
      }
    });
    if (allowedNavSet.has('students')) {
      students
        .filter((s) => `${s.firstName} ${s.lastName} ${s.studentIdCode}`.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((s) =>
          results.push({
            id: `stu-${s.id}`,
            title: `${s.firstName} ${s.lastName}`,
            subtitle: `Student · ${s.studentIdCode}`,
            nav: 'students',
          })
        );
    }
    if (allowedNavSet.has('fees')) {
      invoices
        .filter((i) => i.invoiceNumber.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((i) =>
          results.push({
            id: `inv-${i.id}`,
            title: i.invoiceNumber,
            subtitle: `Invoice · Balance ${formatMoney(i.balance, currentSchool.currency)}`,
            nav: 'fees',
          })
        );
    }
    if (allowedNavSet.has('classes')) {
      classes
        .filter((c) => `${c.name} ${c.department || ''} ${(c.arms || []).join(' ')}`.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((c) =>
          results.push({
            id: `cls-${c.id}`,
            title: c.name,
            subtitle: `Class · ${c.department || 'General'}`,
            nav: 'classes',
          })
        );
    }
    return results.slice(0, 8);
  }, [headerQuery, navItems, allowedNavSet, students, invoices, classes, currentSchool.currency]);

  const headerMessageNav: NavKey | null = useMemo(() => {
    if (allowedNavSet.has('complaints')) return 'complaints';
    if (allowedNavSet.has('parent_messages')) return 'parent_messages';
    if (allowedNavSet.has('teacher_messages')) return 'teacher_messages';
    if (allowedNavSet.has('chat_room')) return 'chat_room';
    return null;
  }, [allowedNavSet]);

  const headerMessageBadge = isAdminOrOwner
    ? openComplaintsCount
    : isTeacherRole
      ? openTeacherMessagesCount
      : 0;

  const actorDisplayName = useMemo(() => {
    if (isParentRole) {
      return (
        (isTrueAdminOrOwner ? adminChildStudents[0]?.guardianName : students[0]?.guardianName) ||
        actorEmail.split('@')[0] ||
        'Parent'
      );
    }
    if (isStudentRole) {
      return students[0] ? `${students[0].firstName} ${students[0].lastName}` : actorEmail.split('@')[0];
    }
    return matchedTeacherEmp?.fullName || actorEmail.split('@')[0] || effectiveRole;
  }, [isParentRole, isStudentRole, isTrueAdminOrOwner, adminChildStudents, students, matchedTeacherEmp, actorEmail, effectiveRole]);

  const breadcrumbRoleTitle = isParentRole
    ? 'Parents'
    : isStudentRole
      ? 'Student'
      : isAdminOrOwner && !isAccountantRole && !isHrRole
        ? 'Administrator'
        : effectiveRole;

  const breadcrumbLabel =
    activeNav === 'dashboard' ||
    activeNav === 'parent_dashboard' ||
    activeNav === 'student_dashboard' ||
    activeNav === 'teacher_dashboard'
      ? breadcrumbRoleTitle
      : activeNavLabel;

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
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        setPasswordError('Your session has expired. Please sign out and sign in again before changing your password.');
        return;
      }
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
        data: { mustChangePassword: false },
      });
      if (error) {
        const lower = error.message.toLowerCase();
        setPasswordError(
          lower.includes('auth session missing')
            ? 'Your session has expired. Please sign out and sign in again before changing your password.'
            : error.message
        );
        return;
      }
      setMustChangePassword(false);
      setPasswordSuccess('Personal password updated successfully.');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to update password.';
      setPasswordError(
        rawMsg.toLowerCase().includes('auth session missing')
          ? 'Your session has expired. Please sign out and sign in again before changing your password.'
          : rawMsg
      );
    } finally {
      setPasswordBusy(false);
    }
  };

  const renderSidebarContent = () => {
    const primaryOverviewItem = navItems.find((item) => item.section === 'MAIN');
    const groupedSections = navSections.filter((sec) => sec.key !== 'MAIN');
    const compactRoleShell = navItems.length <= 8;

    return (
      <div className={`flex h-full min-h-0 flex-col ${shellTheme.sidebarBg} text-rose-50 select-none`}>
        {/* Top Brand Lockup */}
        <div className={`shrink-0 flex items-center justify-between gap-2 border-b ${shellTheme.sidebarBorder} px-4 py-4`}>
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              {currentSchool.logoUrl ? (
                <img
                  src={currentSchool.logoUrl}
                  alt={currentSchool.name}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-xl object-contain bg-white p-0.5 shrink-0 shadow-xs"
                />
              ) : (
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${shellTheme.badgeBg} text-xs font-bold shadow-md shadow-rose-950/50`}>
                  {getInitials(currentSchool.name)}
                </div>
              )}
              <div className="min-w-0">
                <div className="font-display text-sm font-bold tracking-tight text-white truncate">
                  {currentSchool.name}
                </div>
                <div className={`text-[11px] truncate ${shellTheme.subtitleText}`}>
                  {currentSchool.schoolCode} · {shellTheme.workspaceTag}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="hidden lg:inline-flex rounded-lg p-1.5 text-rose-200/60 hover:bg-white/[0.08] hover:text-white cursor-pointer shrink-0 transition-colors"
            aria-label="Toggle sidebar"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {/* Navigation Area */}
        <nav className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden sidebar-scroll ${collapsed ? 'px-2' : 'pl-3 pr-0'} py-3 space-y-3`}>
          {/* Top Primary Links: Overview & Inbox */}
          <div className="space-y-1">
            {primaryOverviewItem && (
              <button
                type="button"
                onClick={() => {
                  setActiveNav(primaryOverviewItem.key);
                  setMobileDrawer(false);
                }}
                className={`flex w-full items-center gap-3 py-2.5 text-xs transition-all cursor-pointer whitespace-nowrap ${
                  activeNav === primaryOverviewItem.key
                    ? collapsed
                      ? `${shellTheme.activeCollapsedBtn} px-3 justify-center`
                      : `${shellTheme.activeBtn} px-3.5 pr-4`
                    : `${shellTheme.inactiveBtn} ${collapsed ? 'px-3 justify-center' : 'px-3.5 mr-3'}`
                }`}
                title="Overview"
              >
                <primaryOverviewItem.icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">Overview</span>}
              </button>
            )}

            {headerMessageNav && headerMessageNav !== primaryOverviewItem?.key && (
              <button
                type="button"
                onClick={() => {
                  setActiveNav(headerMessageNav);
                  setMobileDrawer(false);
                }}
                className={`flex w-full items-center gap-3 py-2.5 text-xs transition-all cursor-pointer whitespace-nowrap ${
                  activeNav === headerMessageNav
                    ? collapsed
                      ? `${shellTheme.activeCollapsedBtn} px-3 justify-center`
                      : `${shellTheme.activeBtn} px-3.5 pr-4`
                    : `${shellTheme.inactiveBtn} ${collapsed ? 'px-3 justify-center' : 'px-3.5 mr-3'}`
                }`}
                title="Inbox & Messages"
              >
                <Inbox className="h-4 w-4 shrink-0" />
                {!collapsed && (
                  <span className="flex flex-1 items-center justify-between gap-2 truncate">
                    <span className="truncate">Inbox</span>
                    {headerMessageBadge > 0 && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                          activeNav === headerMessageNav
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-rose-500 text-white'
                        }`}
                      >
                        {headerMessageBadge}
                      </span>
                    )}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className={`${collapsed ? 'mx-1' : 'mr-3'} border-t border-white/10`} />

          {/* Accordion Parent Categories + Vertical Tree Sub-Items */}
          <div className="space-y-1.5">
            {groupedSections.map((sec) => {
              const SectionIcon = sec.icon;
              const isOpen = compactRoleShell || Boolean(expandedSections[sec.key]);
              const hasActiveChild = sec.items.some((it) => it.key === activeNav);

              if (collapsed) {
                return (
                  <div key={sec.key} className="space-y-1">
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
                          className={`flex w-full items-center justify-center py-2.5 px-2 text-xs transition-colors cursor-pointer ${
                            active ? shellTheme.activeCollapsedBtn : shellTheme.inactiveBtn
                          }`}
                          title={item.label}
                        >
                          <item.icon className="h-4 w-4 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                );
              }

              return (
                <div key={sec.key} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSections((prev) => ({ ...prev, [sec.key]: !isOpen }))
                    }
                    className={`flex w-[calc(100%-0.75rem)] items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      hasActiveChild
                        ? 'text-white bg-white/[0.04]'
                        : 'text-rose-100/75 hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <SectionIcon className="h-4 w-4 shrink-0 text-rose-300/75" />
                      <span className="truncate">{sec.title}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {sec.badgeTotal > 0 && (
                        <span className="rounded-md bg-rose-500/90 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                          {sec.badgeTotal}
                        </span>
                      )}
                      <ChevronDown
                        className={`h-3.5 w-3.5 text-rose-200/50 transition-transform duration-200 ${
                          isOpen ? 'rotate-0' : '-rotate-90'
                        }`}
                      />
                    </span>
                  </button>

                  {isOpen && (
                    <div className="ml-4 pl-2.5 border-l border-white/12 space-y-0.5 py-0.5">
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
                            className={`flex w-full items-center gap-2.5 py-2 text-xs transition-all cursor-pointer whitespace-nowrap ${
                              active
                                ? `${shellTheme.activeBtn} pl-3 pr-4`
                                : `${shellTheme.inactiveBtn} w-[calc(100%-0.75rem)] px-3`
                            }`}
                            title={item.label}
                          >
                            <item.icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="flex flex-1 items-center justify-between gap-2 truncate">
                              <span className="truncate">{item.label}</span>
                              {Boolean(item.badge && item.badge > 0) && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                    active
                                      ? 'bg-rose-100 text-rose-700'
                                      : 'bg-rose-500/25 text-rose-200'
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        {/* Bottom Workspace Switcher, Security & Profile Footer */}
        <div className="shrink-0 border-t border-white/10 px-3 py-3 space-y-2">
          {!collapsed && isTrueAdminOrOwner && (
            <div className="space-y-1">
              <label
                htmlFor="admin-workspace-mode-select"
                className={`block px-1 text-[10px] font-semibold uppercase tracking-wider ${shellTheme.sectionLabel}`}
              >
                Workspace Mode
              </label>
              <select
                id="admin-workspace-mode-select"
                value={adminViewMode}
                onChange={(e) => setAdminViewMode(e.target.value as AdminWorkspaceMode)}
                className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-rose-50 outline-none focus:border-rose-400/50 cursor-pointer"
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

          {!collapsed && (
            <button
              type="button"
              onClick={() => {
                setPasswordError('');
                setPasswordSuccess('');
                setPasswordModalOpen(true);
                setMobileDrawer(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-rose-100/70 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
              title="Password Change"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Password &amp; Security</span>
            </button>
          )}

          <div
            className={`flex items-center ${
              collapsed ? 'justify-center p-1.5' : 'justify-between gap-2 px-2.5 py-2'
            } rounded-xl border ${shellTheme.roleCardBg}`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {isTeacherRole && matchedTeacherEmp?.photoUrl ? (
                <img
                  src={matchedTeacherEmp.photoUrl}
                  alt={actorDisplayName}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 rounded-full object-cover border border-white/20 shrink-0"
                />
              ) : (
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${shellTheme.badgeBg} text-[11px] font-bold`}>
                  {getInitials(actorDisplayName)}
                </div>
              )}
              {!collapsed && (
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{actorDisplayName}</div>
                  <div className="text-[11px] text-rose-200/55 truncate">
                    {isParentRole
                      ? `${(isTrueAdminOrOwner ? adminChildStudents : students).length} Ward${(isTrueAdminOrOwner ? adminChildStudents : students).length === 1 ? '' : 's'}`
                      : isStudentRole
                        ? students[0]?.studentIdCode || 'Student'
                        : effectiveRole}
                  </div>
                </div>
              )}
            </div>
            {!collapsed && (
              <button
                type="button"
                onClick={onSignOut}
                className="rounded-lg p-1.5 text-rose-200/60 hover:bg-rose-500/20 hover:text-rose-200 transition-colors cursor-pointer shrink-0"
                title="Sign Out"
                aria-label="Sign Out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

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
                  ? 'School Pending CEO of EduGap Approval'
                  : isLiveSchoolExpired
                    ? 'Your Subscription Is Expired'
                    : 'School Workspace Suspended'}
              </h2>
              <p className="text-xs text-slate-500">
                {currentSchool.name} ({currentSchool.schoolCode})
              </p>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {currentSchool.approved !== true
              ? 'This school tenant has not been approved by the CEO of EduGap yet.'
              : isLiveSchoolExpired
                ? `Your subscription is expired${
                    getSchoolExpiryIso(currentSchool)
                      ? ` (expired ${new Date(getSchoolExpiryIso(currentSchool)!).toLocaleDateString()})`
                      : ''
                  }. Reactivate your plan to regain access to your school workspace.`
                : currentSchool.statusReason || 'Access to this school workspace has been suspended by the CEO of EduGap.'}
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
            {isLiveSchoolExpired && (
              <Button
                size="sm"
                className="bg-red-600 text-white hover:bg-red-700"
                onClick={() => setReactivateOpen(true)}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reactivate Subscription
              </Button>
            )}
            <Button size="sm" variant="gold" onClick={onSignOut}>
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </Button>
          </div>
        </Card>
        <ReactivateSubscriptionModal
          open={reactivateOpen}
          info={
            isLiveSchoolExpired
              ? {
                  schoolId: currentSchool.id,
                  schoolName: currentSchool.name,
                  schoolCode: currentSchool.schoolCode,
                  expiredAt: getSchoolExpiryIso(currentSchool),
                }
              : null
          }
          defaultEmail={actorEmail}
          onClose={() => setReactivateOpen(false)}
        />
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-clip flex relative ${shellTheme.canvasBg} text-slate-900 dark:text-slate-100`}
    >
      {/* Subtle Ambient Top-Right Rose-Plum Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_65%_45%_at_82%_-5%,rgba(232,121,168,0.14),transparent_65%)] dark:bg-[radial-gradient(ellipse_65%_45%_at_82%_-5%,rgba(219,39,119,0.22),transparent_68%)]"
      />

      {/* Desktop Fixed-Height Sticky Sidebar with Independent Scroll */}
      {showSidebar && (
        <aside
          className={`hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen lg:overflow-hidden shrink-0 z-20 border-r ${shellTheme.sidebarBorder} ${shellTheme.sidebarBg} transition-all ${
            collapsed ? 'w-16' : 'w-64'
          }`}
        >
          {renderSidebarContent()}
        </aside>
      )}

      {/* Mobile Navigation Drawer */}
      {showSidebar && mobileDrawer && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" onClick={() => setMobileDrawer(false)} />
          <div className={`relative z-10 w-64 ${shellTheme.sidebarBg} h-full overflow-hidden flex flex-col shadow-2xl border-r border-white/10`}>
            <button
              type="button"
              onClick={() => setMobileDrawer(false)}
              className="absolute right-3 top-3 z-20 p-1.5 text-rose-200/70 hover:text-white cursor-pointer"
              aria-label="Close drawer"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Sleek Top Header Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 sm:gap-4 border-b border-slate-200/80 bg-white/85 backdrop-blur-md px-3 sm:px-6 py-2.5 dark:border-white/10 dark:bg-[#140a13]/85">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawer(true)}
              className="lg:hidden rounded-lg p-1.5 sm:p-2 text-slate-600 hover:bg-slate-100 dark:text-rose-100/80 dark:hover:bg-white/10 shrink-0 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex items-center gap-3">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-950 dark:text-white truncate">
                {activeNavLabel === 'Dashboard' ? 'Overview' : activeNavLabel}
              </h2>
              {isSuperAdmin && allAccessibleSchools.length > 1 && (
                <Select
                  className="hidden sm:block h-8 text-xs w-44 shrink-0"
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
          </div>

          <div className="relative hidden md:block w-60 lg:w-80 shrink-0">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 dark:text-rose-200/45" />
            <input
              type="text"
              value={headerQuery}
              onFocus={() => setHeaderSearchOpen(true)}
              onBlur={() => setTimeout(() => setHeaderSearchOpen(false), 180)}
              onChange={(e) => {
                setHeaderQuery(e.target.value);
                setHeaderSearchOpen(true);
              }}
              placeholder="Search students, receipts, or modules..."
              className="h-9 w-full rounded-full border border-slate-200 bg-slate-100/80 pl-9 pr-4 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-rose-400 focus:bg-white dark:border-white/10 dark:bg-white/[0.05] dark:text-rose-50 dark:placeholder:text-rose-200/40 dark:focus:border-rose-400/60 dark:focus:bg-white/[0.08] transition-colors"
            />
            {headerSearchOpen && headerSearchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-10 z-50 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-white/10 dark:bg-[#190f18]">
                {headerSearchResults.map((res) => (
                  <button
                    key={res.id}
                    type="button"
                    onMouseDown={() => {
                      setActiveNav(res.nav);
                      setHeaderQuery('');
                      setHeaderSearchOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                  >
                    <span className="font-semibold text-slate-900 dark:text-white truncate">{res.title}</span>
                    <span className="text-[11px] text-slate-500 dark:text-rose-200/55 shrink-0">{res.subtitle}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden xl:flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100/85 whitespace-nowrap shrink-0">
              <Calendar className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
              <span>{academicYears[0]?.name || 'Academic Year'}</span>
              {terms[0]?.name ? <span>· {terms[0].name}</span> : null}
            </div>

            {isAdminOrOwner &&
              !isParentRole &&
              !isStudentRole &&
              (!isTrueAdminOrOwner || adminViewMode === 'Administrator') && (
                <AdminSubscriptionCountdown
                  targetIso={currentSchool.subscriptionExpiresAt || currentSchool.trialEndsAt}
                  isTrial={currentSchool.subscriptionStatus === 'trial'}
                />
              )}

            <PWAInstallButton compact />

            {isSuperAdmin && (
              <Button size="sm" variant="outline" onClick={onRegisterNewSchool} className="hidden sm:inline-flex whitespace-nowrap shrink-0">
                + New School
              </Button>
            )}

            {headerMessageNav && (
              <button
                type="button"
                onClick={() => setActiveNav(headerMessageNav)}
                className="relative flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100/80 dark:hover:bg-white/[0.08] cursor-pointer shrink-0 transition-colors"
                aria-label="Messages"
                title="Messages & Inbox"
              >
                <Mail className="h-4 w-4" />
                {headerMessageBadge > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white tabular-nums">
                    {headerMessageBadge}
                  </span>
                )}
              </button>
            )}

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowNotifs(!showNotifs)}
                className="relative flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100/80 dark:hover:bg-white/[0.08] cursor-pointer transition-colors"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white tabular-nums">
                    {unreadNotifs}
                  </span>
                )}
              </button>

              {showNotifs && (
                <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-auto sm:mt-2 w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-[#190f18] z-50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold">Notification Centre</span>
                    <button
                      type="button"
                      className="text-[11px] text-rose-600 dark:text-rose-400 cursor-pointer"
                      onClick={() => setShowNotifs(false)}
                    >
                      Close
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-white/10 max-h-64 overflow-y-auto">
                    {visibleNotifications.length === 0 ? (
                      <p className="py-4 text-xs text-slate-500 dark:text-rose-200/50 text-center">No notifications yet.</p>
                    ) : (
                      visibleNotifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => !n.read && updateTenantRecord(school.id, 'notifications', n.id, { read: true })}
                          className={`py-2.5 text-xs cursor-pointer ${n.read ? 'opacity-60' : ''}`}
                        >
                          <div className="font-semibold">{n.title}</div>
                          <p className="text-slate-500 dark:text-rose-200/60">{n.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {(() => {
              const showSchoolDirectWa = isStudentRole || isStaffRole || isParentRole;
              const headerSchoolWa = showSchoolDirectWa
                ? resolveSchoolWhatsAppHref(
                    currentSchool,
                    `Hello ${currentSchool.name}, I am reaching out from the school portal.`
                  )
                : '';
              const headerStaffGroupWa = isStaffRole
                ? resolveSchoolStaffGroupHref(currentSchool)
                : '';
              const headerParentGroupWa = isParentRole
                ? resolveSchoolParentGroupHref(currentSchool)
                : '';
              const headerCeoWa = isProprietorOrSchoolAdmin
                ? resolveOwnerWhatsAppHref(
                    ownerPricingRules,
                    `Hello CEO of EduGap, I am the ${effectiveRole === 'School Proprietor' ? 'School Proprietor' : 'School Administrator'} for ${currentSchool.name} (${currentSchool.schoolCode}). I need assistance.`
                  )
                : '';
              if (headerSchoolWa || headerStaffGroupWa || headerParentGroupWa) {
                return (
                  <div className="hidden sm:inline-flex items-center gap-1.5">
                    {headerSchoolWa && (
                      <WhatsAppButton
                        href={headerSchoolWa}
                        label="School WhatsApp"
                        size="xs"
                        title={`Send a WhatsApp message to ${currentSchool.name}`}
                      />
                    )}
                    {headerStaffGroupWa && (
                      <WhatsAppButton
                        href={headerStaffGroupWa}
                        label="Staff Group"
                        size="xs"
                        variant="soft"
                        title={`Join ${currentSchool.name} Staff WhatsApp Group`}
                      />
                    )}
                    {headerParentGroupWa && (
                      <WhatsAppButton
                        href={headerParentGroupWa}
                        label="Parents Group"
                        size="xs"
                        variant="soft"
                        title={`Join ${currentSchool.name} Parents' WhatsApp Group`}
                      />
                    )}
                  </div>
                );
              }
              if (headerCeoWa) {
                return (
                  <WhatsAppButton
                    href={headerCeoWa}
                    label="Chat CEO"
                    size="xs"
                    className="hidden md:inline-flex"
                    title="Chat with the CEO of EduGap on WhatsApp"
                  />
                );
              }
              return null;
            })()}

            <button
              type="button"
              onClick={onToggleDark}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100/80 dark:hover:bg-white/[0.08] cursor-pointer shrink-0 transition-colors"
              aria-label="Toggle theme"
              title={darkMode ? 'Switch to Light Mode' : 'Switch to Obsidian Plum Dark Mode'}
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-white/10">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-rose-500 to-pink-700 text-[11px] font-bold text-white">
                {getInitials(actorDisplayName)}
              </div>
              <div className="hidden lg:block leading-tight max-w-[130px]">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {actorDisplayName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-rose-200/55 truncate">{breadcrumbRoleTitle}</div>
              </div>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-3 sm:p-5 lg:p-6 max-w-7xl w-full mx-auto flex flex-col">
          {isTrueAdminOrOwner && adminViewMode !== 'Administrator' && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-500 dark:text-rose-200/60">
                <span>Previewing Role</span>
                <span>·</span>
                <span className="font-semibold text-rose-600 dark:text-rose-400">{breadcrumbLabel}</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAdminViewMode('Administrator')}
                className="h-7 px-2.5 text-[11px]"
              >
                Return to Administrator Mode
              </Button>
            </div>
          )}
          <div className="flex-1">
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
            (!isTrueAdminOrOwner || adminViewMode === 'Administrator') &&
            (currentSchool.adminActivationCompleted === false || showAdminActivationBanner) &&
            !activationDismissed &&
            activeNav !== 'dashboard' && (
              <Card className="mb-5 p-4 border-emerald-300 bg-emerald-50/80 dark:border-emerald-800 dark:bg-emerald-950/30 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <div className="font-bold text-emerald-950 dark:text-emerald-200">
                      Finish Your School Setup
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 mt-0.5">
                      Complete your school details, logo, phone, SMS Sender ID, and payment settings before marking setup complete.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {mustChangePassword && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPasswordError('');
                        setPasswordSuccess('');
                        setPasswordModalOpen(true);
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Set Password
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveNav('settings')}
                  >
                    <Settings className="h-3.5 w-3.5" /> School Settings
                  </Button>
                  <Button
                    size="sm"
                    disabled={completingActivation}
                    onClick={async () => {
                      setCompletingActivation(true);
                      try {
                        await updateSchoolProfile(currentSchool.id, { adminActivationCompleted: true });
                        setLiveSchool((prev) => ({ ...prev, adminActivationCompleted: true }));
                        setActivationDismissed(true);
                      } finally {
                        setCompletingActivation(false);
                      }
                    }}
                  >
                    {completingActivation ? 'Saving...' : 'Mark Setup Complete'}
                  </Button>
                </div>
              </Card>
            )}

          {isAdminOrOwner &&
            !isParentRole &&
            !isStudentRole &&
            (!isTrueAdminOrOwner || adminViewMode === 'Administrator') &&
            currentSchool.smsCredits <= 0 && (
              <Card className="mb-5 p-4 border-amber-300 bg-amber-50/90 dark:border-amber-700 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <MessageSquare className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <div className="font-bold text-amber-950 dark:text-amber-200">
                      SMS Credits Finished (0 Remaining) — Top Up Required
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 mt-0.5">
                      Your school has used up all {currentSchool.smsLimit ?? 100} assigned SMS credits. Top up a package to continue sending SMS alerts. Verified top-ups credit 85% of purchased units to your school account.
                    </p>
                  </div>
                </div>
                <Button size="sm" variant="gold" onClick={() => setTopUpOpen(true)}>
                  <CreditCard className="h-3.5 w-3.5" /> Top Up SMS Package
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
            <AdminDashboardOverview
              school={currentSchool}
              greetingName={actorDisplayName}
              students={students}
              classes={classes}
              employees={employees}
              exams={exams}
              invoices={invoices}
              payments={payments}
              expenses={expenses}
              notifications={visibleNotifications}
              complaints={complaints}
              smsLogs={smsLogs}
              academicYears={academicYears}
              terms={terms}
              classFilter={classFilter}
              onChangeClassFilter={setClassFilter}
              seeding={seeding}
              onSeedDemo={handleSeedDemo}
              onPopulateClassesSubjects={() => setPopulateCurriculumOpen(true)}
              isAdminOrOwner={isAdminOrOwner}
              isFinanceRole={isFinanceRole}
              showAdminActivationBanner={showAdminActivationBanner}
              activationDismissed={activationDismissed}
              completingActivation={completingActivation}
              onCompleteActivation={async () => {
                setCompletingActivation(true);
                try {
                  await handleAdminCompleteActivation(currentSchool.id, () =>
                    setActivationDismissed(true)
                  );
                } finally {
                  setCompletingActivation(false);
                }
              }}
              onOpenTopUp={() => setTopUpOpen(true)}
              onNavigate={(nav) => setActiveNav(nav as NavKey)}
              ownerPricingRules={ownerPricingRules}
              canChatCeo={isProprietorOrSchoolAdmin}
            />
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
              academicYears={academicYears}
              terms={terms}
              feeStructures={feeStructures}
              invoices={invoices}
              payments={payments}
              actorUid={actorUid}
              actorEmail={actorEmail}
              readOnly={isAccountantRole}
              onSchoolUpdated={(updated) => setLiveSchool(updated)}
              onStudentUpdated={(updated) =>
                setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
              }
            />
          )}

          {allowedNavSet.has('classes') && activeNav === 'classes' && (
            <ClassesDirectoryModule
              school={currentSchool}
              classes={classes}
              subjects={subjects}
              employees={employees}
              students={students}
              timetables={timetables}
              attendance={attendance}
              exams={exams}
              marks={marks}
              feeStructures={feeStructures}
              invoices={invoices}
              payments={payments}
              academicYears={academicYears}
              terms={terms}
              actorUid={actorUid}
              actorEmail={actorEmail}
              onNavigate={(nav) => setActiveNav(nav as NavKey)}
              onOpenPopulateCurriculum={isAdminOrOwner ? () => setPopulateCurriculumOpen(true) : undefined}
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
              feeStructures={feeStructures}
              invoices={invoices}
              payments={payments}
              actorUid={actorUid}
              actorEmail={actorEmail}
              canBroadcastSms={isAdminOrOwner}
              canConfigureReportCard={isAdminOrOwner}
              onOpenPopulateCurriculum={isAdminOrOwner ? () => setPopulateCurriculumOpen(true) : undefined}
              onSchoolUpdated={(updated) => setLiveSchool(updated)}
              onTimetableSlotSaved={(slot) =>
                setTimetables((prev) => {
                  const exists = prev.some((t) => t.id === slot.id);
                  return exists ? prev.map((t) => (t.id === slot.id ? slot : t)) : [...prev, slot];
                })
              }
              onTimetableSlotDeleted={(slotId) =>
                setTimetables((prev) => prev.filter((t) => t.id !== slotId))
              }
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
              userRole={effectiveRole}
              canManageFeeStructures={isFinanceRole}
              onSchoolUpdated={(updated) => setLiveSchool(updated)}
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
              canConfigureBiometrics={isAdminOrOwner || isHrRole}
              onSchoolUpdated={(updated) => setLiveSchool(updated)}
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
                attendance={attendance}
                feeStructures={feeStructures}
                terms={terms}
                actorUid={actorUid}
                actorEmail={actorEmail}
                isSchoolAdmin={isAdminOrOwner}
                onSchoolUpdated={(updated) => {
                  setLiveSchool(updated);
                  onSchoolUpdated?.(updated);
                }}
                onMaterialCreated={(mat) =>
                  setLearningMaterials((prev) => [mat, ...prev.filter((m) => m.id !== mat.id)])
                }
                onMaterialUpdated={(mat) =>
                  setLearningMaterials((prev) => prev.map((m) => (m.id === mat.id ? mat : m)))
                }
                onMaterialDeleted={(matId) =>
                  setLearningMaterials((prev) => prev.filter((m) => m.id !== matId))
                }
              />
            )}

          {allowedNavSet.has('document_designer') && activeNav === 'document_designer' && (
            <DocumentTemplateStudio
              school={currentSchool}
              actorUid={actorUid}
              actorEmail={actorEmail}
              initialTab="financial"
              onSchoolUpdated={(updated) => setLiveSchool(updated)}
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

          {allowedNavSet.has('headmaster_desk') && activeNav === 'headmaster_desk' && isAdminOrOwner && (
            <HeadmasterDeskModule
              school={currentSchool}
              classes={classes}
              subjects={subjects}
              employees={employees}
              onStudentUpdated={(updatedStudent) =>
                setStudents((prev) =>
                  prev.map((s) => (s.id === updatedStudent.id ? { ...s, ...updatedStudent } : s))
                )
              }
            />
          )}

          {allowedNavSet.has('my_queries') && activeNav === 'my_queries' && (
            <StaffQueriesPanel school={currentSchool} mode="staff_self" />
          )}

          {allowedNavSet.has('my_payslips') && activeNav === 'my_payslips' && (
            <StaffPayslipsModule
              school={currentSchool}
              fallbackEmployee={matchedTeacherEmp}
              actorEmail={actorEmail}
            />
          )}

          {(activeNav === 'teacher_portal' ||
            activeNav === 'teacher_dashboard' ||
            activeNav === 'teacher_classes' ||
            activeNav === 'teacher_attendance' ||
            activeNav === 'teacher_marks' ||
            activeNav === 'teacher_materials' ||
            activeNav === 'teacher_lesson_plans' ||
            activeNav === 'teacher_student_edits' ||
            activeNav === 'teacher_queries' ||
            activeNav === 'teacher_dept_timetable' ||
            activeNav === 'teacher_dept_teachers' ||
            activeNav === 'teacher_messages' ||
            activeNav === 'teacher_payslips') &&
            allowedNavSet.has(activeNav) && (
              <TeacherPortalModule
                school={currentSchool}
                employees={employees}
                classes={teacherScopedClasses}
                allSchoolClasses={isTrueAdminOrOwner ? classes : teacherScopedClasses}
                subjects={subjects}
                students={teacherScopedStudents}
                exams={exams}
                marks={teacherScopedMarks}
                attendance={teacherScopedAttendance}
                timetables={teacherScopedTimetables}
                allSchoolTimetables={timetables}
                learningMaterials={teacherScopedMaterials}
                chatMessages={chatMessages}
                complaints={complaints}
                academicYears={academicYears}
                terms={terms}
                feeStructures={feeStructures}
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
                onTimetableSlotSaved={(slot) =>
                  setTimetables((prev) => {
                    const exists = prev.some((t) => t.id === slot.id);
                    return exists ? prev.map((t) => (t.id === slot.id ? slot : t)) : [...prev, slot];
                  })
                }
                onTimetableSlotDeleted={(slotId) =>
                  setTimetables((prev) => prev.filter((t) => t.id !== slotId))
                }
                onMaterialCreated={(mat) =>
                  setLearningMaterials((prev) => [mat, ...prev.filter((m) => m.id !== mat.id)])
                }
                onMaterialUpdated={(mat) =>
                  setLearningMaterials((prev) => {
                    const exists = prev.some((m) => m.id === mat.id);
                    return exists ? prev.map((m) => (m.id === mat.id ? mat : m)) : [mat, ...prev];
                  })
                }
                onMaterialDeleted={(matId) =>
                  setLearningMaterials((prev) => prev.filter((m) => m.id !== matId))
                }
                onAttendanceSubmitted={(submittedRecords) => {
                  if (!submittedRecords.length) return;
                  const targetClassId = submittedRecords[0].classId;
                  const targetDate = submittedRecords[0].date?.slice(0, 10);
                  const targetSession = submittedRecords[0].session;
                  setAttendance((prev) => {
                    const remaining = prev.filter(
                      (a) =>
                        !(
                          a.type === 'student' &&
                          a.classId === targetClassId &&
                          a.date?.slice(0, 10) === targetDate &&
                          a.session === targetSession
                        )
                    );
                    return [...remaining, ...submittedRecords];
                  });
                }}
                onStudentUpdated={(updatedStudent) =>
                  setStudents((prev) =>
                    prev.map((s) => (s.id === updatedStudent.id ? { ...s, ...updatedStudent } : s))
                  )
                }
                onSchoolUpdated={(updated) => setLiveSchool(updated)}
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
                            : activeNav === 'teacher_lesson_plans'
                              ? 'lesson_plans'
                              : activeNav === 'teacher_student_edits'
                                ? 'student_edits'
                                : activeNav === 'teacher_queries'
                                  ? 'queries'
                                  : activeNav === 'teacher_dept_timetable'
                                    ? 'dept_timetable'
                                    : activeNav === 'teacher_dept_teachers'
                                      ? 'dept_teachers'
                                      : activeNav === 'teacher_messages'
                                        ? 'messages'
                                        : activeNav === 'teacher_payslips'
                                          ? 'payslips'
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
                        else if (nextTab === 'lesson_plans') setActiveNav('teacher_lesson_plans');
                        else if (nextTab === 'student_edits') setActiveNav('teacher_student_edits');
                        else if (nextTab === 'queries') setActiveNav('teacher_queries');
                        else if (nextTab === 'dept_timetable') setActiveNav('teacher_dept_timetable');
                        else if (nextTab === 'dept_teachers') setActiveNav('teacher_dept_teachers');
                        else if (nextTab === 'messages') setActiveNav('teacher_messages');
                        else if (nextTab === 'payslips') setActiveNav('teacher_payslips');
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
            activeNav === 'parent_menu' ||
            activeNav === 'parent_financials' ||
            activeNav === 'parent_messages' ||
            activeNav === 'parent_settings' ||
            activeNav === 'student_portal' ||
            activeNav === 'student_dashboard' ||
            activeNav === 'student_learning' ||
            activeNav === 'student_reopening' ||
            activeNav === 'student_profile') &&
            allowedNavSet.has(activeNav) && (
              <ParentStudentPortalModule
                portalType={
                  isStudentRole || activeNav === 'student_portal' || activeNav.startsWith('student_')
                    ? 'student'
                    : 'parent'
                }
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
                feeStructures={feeStructures}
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
                hideInternalShell={isParentRole || isStudentRole}
                onStudentUpdated={(updated) =>
                  setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
                }
                onInvoiceUpserted={(inv) =>
                  setInvoices((prev) => {
                    const exists = prev.some((i) => i.id === inv.id);
                    return exists ? prev.map((i) => (i.id === inv.id ? inv : i)) : [inv, ...prev];
                  })
                }
                onPaymentUpserted={(pay) =>
                  setPayments((prev) => {
                    const exists = prev.some((p) => p.id === pay.id);
                    return exists ? prev.map((p) => (p.id === pay.id ? pay : p)) : [pay, ...prev];
                  })
                }
                onMaterialUpdated={(mat) =>
                  setLearningMaterials((prev) => {
                    const exists = prev.some((m) => m.id === mat.id);
                    return exists ? prev.map((m) => (m.id === mat.id ? mat : m)) : [mat, ...prev];
                  })
                }
                onSignOut={onSignOut}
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
                              : activeNav === 'parent_menu'
                                ? 'menu'
                                : activeNav === 'parent_financials'
                                  ? 'financials'
                                  : activeNav === 'parent_messages'
                                    ? 'messages'
                                    : activeNav === 'parent_settings'
                                      ? 'settings'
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
                        else if (nextTab === 'menu') setActiveNav('parent_menu');
                        else if (nextTab === 'financials') setActiveNav('parent_financials');
                        else if (nextTab === 'messages') setActiveNav('parent_messages');
                        else if (nextTab === 'settings') setActiveNav('parent_settings');
                        else setActiveNav('parent_dashboard');
                      }
                    : undefined
                }
                controlledStudentTab={
                  isStudentRole
                    ? activeNav === 'student_learning'
                      ? 'learning'
                      : activeNav === 'student_reopening'
                        ? 'reopening'
                        : activeNav === 'student_profile'
                          ? 'profile'
                          : 'overview'
                    : undefined
                }
                onStudentTabChange={
                  isStudentRole
                    ? (nextTab: StudentPortalTab) => {
                        if (nextTab === 'learning') setActiveNav('student_learning');
                        else if (nextTab === 'reopening') setActiveNav('student_reopening');
                        else if (nextTab === 'profile') setActiveNav('student_profile');
                        else setActiveNav('student_dashboard');
                      }
                    : undefined
                }
              />
            )}
          </div>
          <footer className={`mt-8 pt-4 border-t border-slate-200/80 dark:border-white/10 text-[11px] text-slate-500 dark:text-rose-200/45 ${isParentRole ? 'pb-20 lg:pb-0' : ''}`}>
            © {new Date().getFullYear()} {currentSchool.name}. All rights reserved.
          </footer>
        </main>
      </div>

      {isParentRole && (
        <ParentMobileBottomBar
          activeTab={
            activeNav === 'parent_wards'
              ? 'wards'
              : activeNav === 'parent_teachers'
                ? 'teachers'
                : activeNav === 'parent_academics'
                  ? 'academics'
                  : activeNav === 'parent_assignments'
                    ? 'assignments'
                    : activeNav === 'parent_books'
                      ? 'books'
                      : activeNav === 'parent_menu'
                        ? 'menu'
                        : activeNav === 'parent_financials'
                          ? 'financials'
                          : activeNav === 'parent_messages'
                            ? 'messages'
                            : activeNav === 'parent_settings'
                              ? 'settings'
                              : 'overview'
          }
          unreadRepliesCount={complaints.filter((c) => Boolean(c.adminReply) && c.status !== 'open').length}
          onSelect={(nextTab) => {
            if (nextTab === 'wards') setActiveNav('parent_wards');
            else if (nextTab === 'teachers') setActiveNav('parent_teachers');
            else if (nextTab === 'academics') setActiveNav('parent_academics');
            else if (nextTab === 'assignments') setActiveNav('parent_assignments');
            else if (nextTab === 'books') setActiveNav('parent_books');
            else if (nextTab === 'menu') setActiveNav('parent_menu');
            else if (nextTab === 'financials') setActiveNav('parent_financials');
            else if (nextTab === 'messages') setActiveNav('parent_messages');
            else if (nextTab === 'settings') setActiveNav('parent_settings');
            else setActiveNav('parent_dashboard');
          }}
        />
      )}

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

      <PopulateClassesSubjectsModal
        open={populateCurriculumOpen}
        onClose={() => setPopulateCurriculumOpen(false)}
        school={currentSchool}
        existingClasses={classes}
        existingSubjects={subjects}
        employees={employees}
        actorUid={actorUid}
        actorEmail={actorEmail}
        onSchoolUpdated={(updated) => setLiveSchool(updated)}
        onEmployeeCreated={(emp) =>
          setEmployees((prev) => (prev.some((e) => e.id === emp.id) ? prev : [emp, ...prev]))
        }
        onGoToDepartments={() => setActiveNav('academics')}
        onGoToClasses={() => setActiveNav('classes')}
      />
    </div>
  );
};
