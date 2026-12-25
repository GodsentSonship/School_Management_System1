import React, { useEffect, useMemo, useState } from 'react';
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
  AlertTriangle,
  Award,
  BookMarked,
  BookOpen,
  Bus,
  Calendar,
  CalendarCheck,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  ExternalLink,
  Eye,
  FileDown,
  GraduationCap,
  HeartPulse,
  Home,
  IdCard,
  Layers,
  LayoutDashboard,
  Lock,
  Mail,
  MessageSquareWarning,
  Paperclip,
  PenTool,
  Phone,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload,
  UserCheck,
  UserCog,
  Users,
  Utensils,
  Video,
  WifiOff,
} from 'lucide-react';
import type {
  AcademicYear,
  AppNotification,
  AttendanceRecord,
  ClassRoom,
  Exam,
  FeeStructure,
  Invoice,
  LearningMaterial,
  ParentComplaint,
  ParentWardContextPayload,
  PaymentRecord,
  School,
  Student,
  StudentMark,
  Subject,
  Term,
  TimetableSlot,
} from '../../types/edugap';
import {
  createOrGetParentTermlyInvoice,
  createParentDailyWeeklyInvoices,
  createTenantRecord,
  recordParentPendingPayment,
  registerStudentForReopening,
  submitStudentAssignment,
  updateStudentSelfProfile,
  uploadStudentAssignmentFile,
  verifySchoolFeePayment,
} from '../../services/edugapService';
import { authenticatedFetch } from '../../lib/supabase';
import {
  listOfflineLessons,
  removeOfflineLesson,
  saveLessonForOfflineInApp,
  type OfflineSavedLesson,
} from '../../lib/offlineLessons';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import {
  downloadFinancialStatementPdf,
  downloadInvoicePdf,
  downloadReceiptPdf,
  downloadReportCardPdf,
} from '../../lib/pdfService';
import {
  computeStudentFeeBillSummary,
  doesFeeApplyToStudent,
  formatFeeScopeLabel,
  resolveFeePoolFromCategory,
  resolveInvoiceFeePool,
  resolvePaymentFeePool,
} from '../../lib/feeScheduleUtils';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { formatDate, formatMoney, getInitials, readAndCompressImageFile } from '../../lib/utils';
import { resolveSchoolWhatsAppHref, WhatsAppButton } from '../../lib/whatsapp';
import { Button, Card, Input, Select, Textarea } from '../ui/Primitives';
import { ReceiptPreviewModal } from '../modals/ReceiptPreviewModal';
import { ReportCardPreviewModal } from '../modals/ReportCardPreviewModal';
import { StudentIdCardModal } from '../modals/StudentIdCardModal';
import { LiveClassroomBoardModal } from '../classroom/LiveClassroomBoardModal';
import { InAppLessonViewerModal } from '../classroom/InAppLessonViewerModal';
import { ParentDashboardOverview, type ParentPortalTab } from '../dashboards/ParentDashboardOverview';
import { StudentDashboardOverview, type StudentPortalTab } from '../dashboards/StudentDashboardOverview';
import { ParentSettingsTab, ParentWeeklyMenuTab } from '../parent/ParentPortalExtras';

export type { ParentPortalTab, StudentPortalTab };

interface ParentStudentPortalModuleProps {
  portalType: 'parent' | 'student';
  school: School;
  students: Student[];
  classes: ClassRoom[];
  subjects: Subject[];
  exams: Exam[];
  marks: StudentMark[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  attendance: AttendanceRecord[];
  timetables: TimetableSlot[];
  learningMaterials: LearningMaterial[];
  complaints: ParentComplaint[];
  notifications?: AppNotification[];
  wardContext?: ParentWardContextPayload | null;
  academicYears?: AcademicYear[];
  terms?: Term[];
  feeStructures?: FeeStructure[];
  memberRole?: string;
  linkedStudentIds?: string[];
  actorUid: string;
  actorEmail: string;
  controlledTab?: ParentPortalTab;
  onTabChange?: (tab: ParentPortalTab) => void;
  controlledStudentTab?: StudentPortalTab;
  onStudentTabChange?: (tab: StudentPortalTab) => void;
  hideInternalShell?: boolean;
  onStudentUpdated?: (student: Student) => void;
  onInvoiceUpserted?: (invoice: Invoice) => void;
  onPaymentUpserted?: (payment: PaymentRecord) => void;
  onMaterialUpdated?: (material: LearningMaterial) => void;
  onSignOut?: () => void;
}

const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function formatFileBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ParentStudentPortalModule: React.FC<ParentStudentPortalModuleProps> = ({
  portalType,
  school,
  students,
  classes,
  subjects,
  exams,
  marks,
  invoices,
  payments,
  attendance,
  timetables,
  learningMaterials,
  complaints,
  notifications = [],
  wardContext = null,
  academicYears = [],
  terms = [],
  feeStructures = [],
  memberRole,
  linkedStudentIds = [],
  actorUid,
  actorEmail,
  controlledTab,
  onTabChange,
  controlledStudentTab,
  onStudentTabChange,
  hideInternalShell = false,
  onStudentUpdated,
  onInvoiceUpserted,
  onPaymentUpserted,
  onMaterialUpdated,
  onSignOut,
}) => {
  const isStrictScoped = memberRole === 'Parent' || memberRole === 'Student';

  const scopedStudents = useMemo(() => {
    if (!isStrictScoped) return students;
    const allowed = new Set(linkedStudentIds);
    return students.filter((s) => allowed.has(s.id));
  }, [students, isStrictScoped, linkedStudentIds]);

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => scopedStudents[0]?.id || '');
  const [internalTab, setInternalTab] = useState<ParentPortalTab>('overview');
  const [studentTab, setStudentTab] = useState<StudentPortalTab>('overview');
  const activeTab = portalType === 'parent' ? (controlledTab ?? internalTab) : 'overview';
  const activeStudentTab = portalType === 'student' ? (controlledStudentTab ?? studentTab) : 'overview';

  const setActiveTab = (next: ParentPortalTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const setActiveStudentTab = (next: StudentPortalTab) => {
    setStudentTab(next);
    onStudentTabChange?.(next);
  };

  useEffect(() => {
    if (scopedStudents.length > 0 && (!selectedStudentId || !scopedStudents.some((s) => s.id === selectedStudentId))) {
      setSelectedStudentId(scopedStudents[0].id);
    } else if (scopedStudents.length === 0 && selectedStudentId) {
      setSelectedStudentId('');
    }
  }, [scopedStudents, selectedStudentId]);

  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [materialFilter, setMaterialFilter] = useState<
    'all' | 'Slide Deck' | 'Assignment' | 'Online Quiz' | 'Online Classroom' | 'Notes'
  >('all');
  const [showAllClassBooks, setShowAllClassBooks] = useState(false);
  const [finSearch, setFinSearch] = useState('');
  const [feeItemSearch, setFeeItemSearch] = useState('');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [messageFolder, setMessageFolder] = useState<'all' | 'inbox' | 'sent'>('all');
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<Record<string, string>>({});

  const [recipientTarget, setRecipientTarget] = useState<string>('admin');
  const [complaintCategory, setComplaintCategory] = useState<ParentComplaint['category']>('General');
  const [complaintPriority, setComplaintPriority] = useState<ParentComplaint['priority']>('normal');
  const [complaintSubject, setComplaintSubject] = useState('');
  const [complaintMessage, setComplaintMessage] = useState('');
  const [submittingComplaint, setSubmittingComplaint] = useState(false);
  const [complaintNotice, setComplaintNotice] = useState('');

  const [reportModalTarget, setReportModalTarget] = useState<{
    studentId: string;
    examId?: string;
  } | null>(null);
  const [idCardStudent, setIdCardStudent] = useState<Student | null>(null);

  const isOnline = useOnlineStatus();
  const [offlineLessons, setOfflineLessons] = useState<OfflineSavedLesson[]>([]);
  const [savingOfflineId, setSavingOfflineId] = useState<string | null>(null);
  const [offlineNotice, setOfflineNotice] = useState('');
  const [liveClassroomMaterial, setLiveClassroomMaterial] = useState<LearningMaterial | null>(null);
  const [viewerTarget, setViewerTarget] = useState<{
    material: LearningMaterial | null;
    offlineEntry: OfflineSavedLesson | null;
  } | null>(null);

  // Assignment submission form state (keyed by materialId)
  const [openSubmitId, setOpenSubmitId] = useState<string | null>(null);
  const [subAnswerDrafts, setSubAnswerDrafts] = useState<Record<string, string>>({});
  const [subFileDrafts, setSubFileDrafts] = useState<
    Record<
      string,
      {
        attachmentUrl: string;
        attachmentName: string;
        attachmentMime: string;
        attachmentSizeBytes: number;
      }
    >
  >({});
  const [uploadingSubId, setUploadingSubId] = useState<string | null>(null);
  const [submittingSubId, setSubmittingSubId] = useState<string | null>(null);
  const [subFeedbackMsg, setSubFeedbackMsg] = useState<Record<string, string>>({});
  const [subErrorMsg, setSubErrorMsg] = useState<Record<string, string>>({});

  const student = scopedStudents.find((s) => s.id === selectedStudentId) || scopedStudents[0];

  useEffect(() => {
    if (!school.id || !student?.id) {
      setOfflineLessons([]);
      return;
    }
    listOfflineLessons(school.id, student.id)
      .then(setOfflineLessons)
      .catch(() => {});
  }, [school.id, student?.id]);

  // Student Self-Service Profile Form state
  const [profileForm, setProfileForm] = useState({
    photoUrl: '',
    address: '',
    phone: '',
    email: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    guardianPhone: '',
    guardianEmail: '',
    medicalNotes: '',
  });
  const [uploadingStuPhoto, setUploadingStuPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [profileError, setProfileError] = useState('');

  // Student School Reopening Registration state
  const [reopenBoarding, setReopenBoarding] = useState<'Day' | 'Boarding'>('Day');
  const [reopenArrivalDate, setReopenArrivalDate] = useState('');
  const [reopenGuardianConfirmed, setReopenGuardianConfirmed] = useState(false);
  const [reopenNote, setReopenNote] = useState('');
  const [savingReopen, setSavingReopen] = useState(false);
  const [reopenNotice, setReopenNotice] = useState('');
  const [reopenError, setReopenError] = useState('');

  // Parent Daily / Weekly Fee Payment Center state
  const [parentBillingCadence, setParentBillingCadence] = useState<'daily' | 'weekly' | 'custom_days'>('weekly');
  const [parentWeeksCount, setParentWeeksCount] = useState(1);
  const [parentCustomDays, setParentCustomDays] = useState(5);
  const [selectedDailyFeeIds, setSelectedDailyFeeIds] = useState<string[]>([]);
  const [includeAdmissionInParentPay, setIncludeAdmissionInParentPay] = useState(false);
  const [parentPayMethod, setParentPayMethod] = useState<PaymentRecord['method']>('MTN Mobile Money');
  const [parentPayBusy, setParentPayBusy] = useState(false);
  const [parentPayNotice, setParentPayNotice] = useState('');
  const [parentPayError, setParentPayError] = useState('');
  const [parentCheckoutUrl, setParentCheckoutUrl] = useState<{
    url: string;
    ref: string;
    providerRef?: string;
    method: PaymentRecord['method'];
  } | null>(null);
  const [termPayMode, setTermPayMode] = useState<
    'full_balance' | 'daily_rate' | 'weekly_rate' | 'custom'
  >('full_balance');
  const [termPayCustomAmount, setTermPayCustomAmount] = useState('');
  const [verifyingPayRef, setVerifyingPayRef] = useState<string | null>(null);
  const [previewReceiptTarget, setPreviewReceiptTarget] = useState<{
    payment: PaymentRecord;
    invoice?: Invoice;
  } | null>(null);

  useEffect(() => {
    if (!student) return;
    setProfileForm({
      photoUrl: student.photoUrl || '',
      address: student.address || '',
      phone: student.phone || '',
      email: student.email || '',
      emergencyContactName: student.emergencyContactName || '',
      emergencyContactPhone: student.emergencyContactPhone || '',
      guardianPhone: student.guardianPhone || '',
      guardianEmail: student.guardianEmail || '',
      medicalNotes: student.medicalNotes || '',
    });
    setProfileNotice('');
    setProfileError('');
    setReopenBoarding(
      student.reopeningRegistration?.boardingStatus || student.boardingStatus || 'Day'
    );
    setReopenArrivalDate(
      student.reopeningRegistration?.arrivalDate ||
        school.reopeningDate ||
        new Date().toISOString().slice(0, 10)
    );
    setReopenGuardianConfirmed(Boolean(student.reopeningRegistration?.guardianConfirmed));
    setReopenNote(student.reopeningRegistration?.note || '');
    setReopenNotice('');
    setReopenError('');
  }, [
    student?.id,
    student?.photoUrl,
    student?.address,
    student?.phone,
    student?.email,
    student?.emergencyContactName,
    student?.emergencyContactPhone,
    student?.guardianPhone,
    student?.guardianEmail,
    student?.medicalNotes,
    student?.boardingStatus,
    student?.reopeningRegistration?.registeredAt,
    school.reopeningDate,
  ]);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const visibleExams = useMemo(() => {
    const filtered = isStrictScoped
      ? exams.filter((e) => e.status === 'published' || e.status === 'locked')
      : exams;
    return [...filtered].sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  }, [exams, isStrictScoped]);

  const publishedExam =
    visibleExams.find((e) => e.id === selectedExamId) || visibleExams[0];

  const myComplaints = useMemo(
    () =>
      [...complaints]
        .filter((c) => !student || c.studentId === student.id || c.submittedByUid === actorUid)
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
    [complaints, student, actorUid]
  );

  if (scopedStudents.length === 0 || !student) {
    return (
      <Card className="p-8 text-center space-y-2 text-sm text-slate-500">
        <Users className="h-8 w-8 mx-auto text-slate-400" />
        <p className="font-semibold text-slate-800 dark:text-slate-200">
          {isStrictScoped
            ? `No linked ${portalType === 'parent' ? 'children' : 'student profile'} found on your account.`
            : `No student records available in this school yet.`}
        </p>
        <p className="text-xs">
          {isStrictScoped
            ? 'Please ask your School Administrator to register or link your ward to this account.'
            : `Admit a student first to preview the ${portalType} portal.`}
        </p>
      </Card>
    );
  }

  const clsName = classMap.get(student.classId)?.name || 'Class';
  const stuInvoices = invoices.filter((i) => i.studentId === student.id);
  const stuPayments = payments.filter((p) => p.studentId === student.id);
  const stuAttendance = attendance.filter((a) => a.type === 'student' && a.targetId === student.id);
  const presentCount = stuAttendance.filter((a) => a.status === 'present' || a.status === 'late').length;
  const stuMarks = publishedExam
    ? marks.filter((m) => m.examId === publishedExam.id && m.studentId === student.id)
    : [];
  const stuTimetable = timetables.filter((t) => t.classId === student.classId);
  const stuMaterials = learningMaterials.filter((m) => !m.classId || m.classId === student.classId);

  const outstanding = stuInvoices.reduce((s, i) => s + Math.max(0, i.balance), 0);
  const totalBilledStu = stuInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const totalPaidStu = stuInvoices.reduce((s, i) => s + Number(i.paidAmount || 0), 0);
  const allAvailableFees =
    feeStructures.length > 0 ? feeStructures : wardContext?.feeStructures || [];
  const wardFeeBill = computeStudentFeeBillSummary({
    school,
    student,
    feeStructures: allAvailableFees,
    invoices,
    payments,
    classes,
    currentTermId: terms[0]?.id || school.activeTermId,
    currentAcademicYearId: academicYears[0]?.id || school.activeAcademicYearId,
  });
  const attendancePct = stuAttendance.length > 0 ? Math.round((presentCount / stuAttendance.length) * 100) : 0;
  const averageScore = stuMarks.length
    ? stuMarks.reduce((s, m) => s + m.totalScore, 0) / stuMarks.length
    : null;

  const wardTeachers = wardContext?.wardTeachers || [];
  const homeroomTeachers = wardTeachers.filter(
    (t) =>
      t.isHomeroomClassIds.includes(student.classId) ||
      classMap.get(student.classId)?.classTeacherId === t.id
  );
  const subjectTeachers = wardTeachers.filter((t) => !homeroomTeachers.some((h) => h.id === t.id));
  const primaryClassTeacher = homeroomTeachers[0] || wardTeachers[0];

  const wardWelfare = (wardContext?.wardWelfare || []).filter((w) => w.studentId === student.id);
  const wardBookIssues = (wardContext?.wardBookIssues || []).filter((b) => b.studentId === student.id);
  const wardTransport = (wardContext?.wardTransport || []).filter((v) => v.studentIds.includes(student.id));
  const wardBoarding = (wardContext?.wardBoarding || []).filter((b) => b.studentIds.includes(student.id));

  const requiredBooksForWard = (school.requiredBookList || []).filter(
    (b) => showAllClassBooks || !b.classId || b.classId === student.classId
  );

  const academicTrendPoints = [...visibleExams]
    .reverse()
    .map((ex) => {
      const exMarks = marks.filter((m) => m.examId === ex.id && m.studentId === student.id);
      if (exMarks.length === 0) return null;
      const avg = exMarks.reduce((sum, m) => sum + Number(m.totalScore || 0), 0) / exMarks.length;
      return {
        title: ex.title,
        average: Number(avg.toFixed(1)),
      };
    })
    .filter((item): item is { title: string; average: number } => Boolean(item));

  const filteredMaterials = stuMaterials.filter((m) => {
    if (materialFilter === 'all') return true;
    if (materialFilter === 'Notes') {
      return m.type === 'PDF Note' || m.type === 'Slide Deck' || m.type === 'Video Lesson';
    }
    return m.type === materialFilter;
  });

  const offlineMap = new Map(offlineLessons.map((o) => [o.materialId, o]));

  const handleSaveOfflineInApp = async (mat: LearningMaterial) => {
    setSavingOfflineId(mat.id);
    setOfflineNotice('');
    try {
      const saved = await saveLessonForOfflineInApp({
        schoolId: school.id,
        studentId: student.id,
        material: mat,
        subjectName: subjectMap.get(mat.subjectId)?.name || 'General',
        className: clsName,
        teacherName: mat.createdBy,
      });
      setOfflineLessons((prev) => [saved, ...prev.filter((o) => o.id !== saved.id)]);
      setOfflineNotice(
        `Saved "${mat.title}" inside EDUGAP for offline study (${formatFileBytes(saved.totalBytes)}). It can only be opened inside this app.`
      );
    } catch (err) {
      setOfflineNotice(
        err instanceof Error ? err.message : 'Could not save lesson to offline app storage.'
      );
    } finally {
      setSavingOfflineId(null);
    }
  };

  const handleRemoveOfflineLesson = async (matId: string) => {
    await removeOfflineLesson(school.id, student.id, matId);
    setOfflineLessons((prev) => prev.filter((o) => o.materialId !== matId));
  };

  const renderSavedOfflineVaultCard = () => {
    if (offlineLessons.length === 0 && isOnline) return null;
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2.5 dark:border-emerald-900/60 dark:bg-emerald-950/20 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-emerald-950 dark:text-emerald-200">
            <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <span>Saved In-App Lessons &amp; Slides ({offlineLessons.length} available offline)</span>
          </div>
          {!isOnline && (
            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              <WifiOff className="h-3 w-3" /> Viewing Offline
            </span>
          )}
        </div>
        {offlineLessons.length === 0 ? (
          <p className="text-slate-600 dark:text-slate-300">
            Save slides, notes, or recorded board teachings while online to study them here offline inside EDUGAP.
          </p>
        ) : (
          <div className="divide-y divide-emerald-200/70 dark:divide-emerald-900/50">
            {offlineLessons.map((entry) => (
              <div key={entry.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-950 dark:text-white truncate">
                    {entry.material.title}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {entry.subjectName} · {entry.material.type} · Saved {formatDate(entry.savedAt)} ({formatFileBytes(entry.totalBytes)})
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    onClick={() => setViewerTarget({ material: entry.material, offlineEntry: entry })}
                  >
                    <Eye className="h-3.5 w-3.5" /> Open Offline
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleRemoveOfflineLesson(entry.materialId)}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    aria-label={`Remove ${entry.material.title} from offline vault`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderMaterialLearningCard = (mat: LearningMaterial) => {
    const safeUrl = getSafeExternalUrl(mat.meetingUrl || mat.resourceUrl);
    const safeAttachment = getSafeExternalUrl(mat.attachmentUrl);
    const savedOffline = offlineMap.get(mat.id) || null;
    const slideCount = mat.recordedTeaching?.slides?.length || mat.slides?.length || 0;
    const hasInAppViewable = Boolean(
      slideCount > 0 || safeAttachment || mat.recordedTeaching || mat.type === 'Slide Deck' || mat.type === 'PDF Note' || mat.type === 'Video Lesson'
    );
    const mySubmission = (mat.submissions || []).find((s) => s.studentId === student.id);
    const maxScore = Math.max(1, Number(mat.maxScore || 100));
    const isSubmittingOpen = openSubmitId === mat.id;
    const draftAnswer = subAnswerDrafts[mat.id] ?? mySubmission?.answerText ?? '';
    const draftFile = subFileDrafts[mat.id];

    return (
      <div
        key={mat.id}
        className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/50 text-xs space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-sm text-slate-950 dark:text-white">
            {mat.title}
            {mat.isVacationClass && (
              <span className="ml-2 text-xs font-semibold text-indigo-700 dark:text-indigo-400">
                · Vacation Class
              </span>
            )}
            {mat.recordedTeaching?.slides?.length ? (
              <span className="ml-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                · Recorded Board Lesson ({mat.recordedTeaching.slides.length} slides)
              </span>
            ) : null}
          </div>
          <span
            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
              mat.type === 'Assignment'
                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                : mat.type === 'Online Quiz'
                  ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300'
                  : mat.type === 'Online Classroom'
                    ? 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : mat.type === 'Slide Deck'
                      ? 'bg-violet-100 text-violet-900 dark:bg-violet-950/60 dark:text-violet-300'
                      : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
            }`}
          >
            {mat.type}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span>Subject: <strong>{subjectMap.get(mat.subjectId)?.name || 'General'}</strong></span>
          {mat.platform && <span>Mode: <strong>{mat.platform}</strong></span>}
          {slideCount > 0 && (
            <span className="inline-flex items-center gap-1 text-violet-700 dark:text-violet-300 font-medium">
              <Layers className="h-3 w-3" /> {slideCount} Slide{slideCount === 1 ? '' : 's'}
            </span>
          )}
          {mat.type === 'Assignment' && (
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
              Max Score: {maxScore}
            </span>
          )}
          {mat.scheduledDate && (
            <span className="font-mono text-indigo-700 dark:text-indigo-300">
              Session: {formatDate(mat.scheduledDate)}
              {mat.scheduledTime ? ` · ${mat.scheduledTime}` : ''}
              {mat.durationMinutes ? ` (${mat.durationMinutes} mins)` : ''}
            </span>
          )}
          {mat.dueDate && (
            <span className="font-mono text-rose-600 dark:text-rose-400">
              Due: {formatDate(mat.dueDate)}
            </span>
          )}
          <span>Posted: {mat.createdAt ? formatDate(mat.createdAt) : 'Recent'}</span>
        </div>

        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{mat.description}</p>

        {/* Actions: Live Board, In-App Protected Viewer, Save Offline In-App */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(mat.type === 'Online Classroom' ||
            mat.type === 'Slide Deck' ||
            mat.type === 'PDF Note') && (
            <Button
              size="sm"
              disabled={!isOnline}
              onClick={() => setLiveClassroomMaterial(mat)}
            >
              <PenTool className="h-3.5 w-3.5" />
              <span>
                {isOnline
                  ? mat.type === 'Online Classroom'
                    ? 'Join Live Teaching Board'
                    : 'Join Live Presentation'
                  : 'Live Class Requires Internet'}
              </span>
            </Button>
          )}

          {hasInAppViewable && (
            <Button
              size="sm"
              variant="outline"
              disabled={!isOnline && !savedOffline}
              onClick={() => setViewerTarget({ material: mat, offlineEntry: savedOffline })}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{savedOffline ? 'Open In-App (Offline Ready)' : 'View Lesson In-App'}</span>
            </Button>
          )}

          {hasInAppViewable && (
            <Button
              size="sm"
              variant={savedOffline ? 'gold' : 'outline'}
              disabled={!isOnline || savingOfflineId === mat.id}
              onClick={() => handleSaveOfflineInApp(mat)}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {savingOfflineId === mat.id
                  ? 'Saving Offline...'
                  : savedOffline
                    ? 'Update Offline Copy'
                    : 'Save Offline (In-App Only)'}
              </span>
            </Button>
          )}

          {safeUrl && mat.meetingUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200"
            >
              <Video className="h-3.5 w-3.5" /> Video Call
            </a>
          )}

          {safeUrl && !mat.meetingUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-[#0b3a75] hover:underline dark:text-sky-400"
            >
              <ExternalLink className="h-3.5 w-3.5" /> External Resource
            </a>
          )}
        </div>

        {/* Assignment Submission & Score Display */}
        {mat.type === 'Assignment' && (
          <div className="mt-2 rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900 dark:text-white">
                Assignment Status ({student.firstName})
              </div>
              {mySubmission?.status === 'graded' ? (
                <span className="rounded bg-emerald-100 px-2.5 py-1 font-mono text-xs font-bold text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-300 tabular-nums">
                  Marked Score: {mySubmission.score} / {mySubmission.maxScore || maxScore} (
                  {Math.round(((mySubmission.score || 0) / (mySubmission.maxScore || maxScore)) * 100)}%)
                </span>
              ) : mySubmission?.status === 'submitted' ? (
                <span className="rounded bg-sky-100 px-2.5 py-0.5 font-semibold text-sky-900 dark:bg-sky-950/60 dark:text-sky-300">
                  Submitted · Awaiting Teacher Marking
                </span>
              ) : (
                <span className="rounded bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                  Not Submitted Yet
                </span>
              )}
            </div>

            {mySubmission?.status === 'graded' && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 space-y-1 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                <div className="font-bold text-emerald-950 dark:text-emerald-200">
                  Teacher Grade: {mySubmission.score} / {mySubmission.maxScore || maxScore} marks
                  {mySubmission.gradedBy ? ` · Marked by ${mySubmission.gradedBy}` : ''}
                </div>
                {mySubmission.feedback && (
                  <p className="text-slate-700 dark:text-slate-300">
                    <strong>Teacher Remark:</strong> {mySubmission.feedback}
                  </p>
                )}
                {mySubmission.answerText && (
                  <p className="text-[11px] text-slate-500 pt-1">
                    Your Answer: {mySubmission.answerText}
                  </p>
                )}
              </div>
            )}

            {mySubmission?.status === 'submitted' && !isSubmittingOpen && (
              <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3 space-y-1 dark:border-sky-900 dark:bg-sky-950/20">
                <div className="text-[11px] text-slate-500">
                  Submitted on {formatDate(mySubmission.submittedAt)}
                  {mySubmission.attachmentName ? ` · File: ${mySubmission.attachmentName}` : ''}
                </div>
                {mySubmission.answerText && (
                  <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                    {mySubmission.answerText}
                  </p>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setOpenSubmitId(mat.id)}
                >
                  Update Submission
                </Button>
              </div>
            )}

            {mySubmission?.status !== 'graded' &&
              (mySubmission?.status !== 'submitted' || isSubmittingOpen) && (
                <div className="space-y-2.5">
                  {!isOnline ? (
                    <p className="text-amber-700 dark:text-amber-300 font-medium">
                      Connect to the internet to submit your assignment answers to your teacher.
                    </p>
                  ) : (
                    <>
                      <Textarea
                        rows={3}
                        placeholder="Type your assignment answers or solution notes here..."
                        value={draftAnswer}
                        onChange={(e) =>
                          setSubAnswerDrafts((prev) => ({ ...prev, [mat.id]: e.target.value }))
                        }
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer">
                          <Upload className="h-3.5 w-3.5" />
                          <span>
                            {uploadingSubId === mat.id
                              ? 'Uploading File...'
                              : draftFile
                                ? `Attached: ${draftFile.attachmentName}`
                                : mySubmission?.attachmentName
                                  ? `Replace File (${mySubmission.attachmentName})`
                                  : 'Attach Work File (Photo/PDF/Doc)'}
                          </span>
                          <input
                            type="file"
                            disabled={uploadingSubId === mat.id || submittingSubId === mat.id}
                            accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.png,.jpg,.jpeg,.webp"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              setUploadingSubId(mat.id);
                              setSubErrorMsg((prev) => ({ ...prev, [mat.id]: '' }));
                              try {
                                const uploaded = await uploadStudentAssignmentFile({
                                  schoolId: school.id,
                                  studentId: student.id,
                                  file,
                                });
                                setSubFileDrafts((prev) => ({ ...prev, [mat.id]: uploaded }));
                              } catch (err) {
                                setSubErrorMsg((prev) => ({
                                  ...prev,
                                  [mat.id]:
                                    err instanceof Error ? err.message : 'Unable to upload file.',
                                }));
                              } finally {
                                setUploadingSubId(null);
                                e.target.value = '';
                              }
                            }}
                          />
                        </label>

                        <div className="flex items-center gap-2">
                          {isSubmittingOpen && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setOpenSubmitId(null)}
                            >
                              Cancel
                            </Button>
                          )}
                          <Button
                            size="sm"
                            disabled={
                              submittingSubId === mat.id ||
                              uploadingSubId === mat.id ||
                              (!draftAnswer.trim() && !draftFile && !mySubmission?.attachmentUrl)
                            }
                            onClick={async () => {
                              setSubmittingSubId(mat.id);
                              setSubErrorMsg((prev) => ({ ...prev, [mat.id]: '' }));
                              setSubFeedbackMsg((prev) => ({ ...prev, [mat.id]: '' }));
                              try {
                                const fileMeta = draftFile || (mySubmission?.attachmentUrl
                                  ? {
                                      attachmentUrl: mySubmission.attachmentUrl,
                                      attachmentName: mySubmission.attachmentName,
                                      attachmentMime: mySubmission.attachmentMime,
                                      attachmentSizeBytes: mySubmission.attachmentSizeBytes,
                                    }
                                  : {});
                                const res = await submitStudentAssignment({
                                  schoolId: school.id,
                                  materialId: mat.id,
                                  studentId: student.id,
                                  answerText: draftAnswer.trim(),
                                  ...fileMeta,
                                });
                                onMaterialUpdated?.(res.material);
                                setOpenSubmitId(null);
                                setSubFeedbackMsg((prev) => ({
                                  ...prev,
                                  [mat.id]: 'Assignment submitted to your teacher for marking.',
                                }));
                              } catch (err) {
                                setSubErrorMsg((prev) => ({
                                  ...prev,
                                  [mat.id]:
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to submit assignment.',
                                }));
                              } finally {
                                setSubmittingSubId(null);
                              }
                            }}
                          >
                            <Send className="h-3.5 w-3.5" />
                            <span>
                              {submittingSubId === mat.id ? 'Submitting...' : 'Submit Assignment'}
                            </span>
                          </Button>
                        </div>
                      </div>
                    </>
                  )}
                  {subErrorMsg[mat.id] && (
                    <p className="text-rose-600 dark:text-rose-400 font-medium">
                      {subErrorMsg[mat.id]}
                    </p>
                  )}
                  {subFeedbackMsg[mat.id] && (
                    <p className="text-emerald-700 dark:text-emerald-400 font-medium">
                      {subFeedbackMsg[mat.id]}
                    </p>
                  )}
                </div>
              )}
          </div>
        )}

        {mat.quizQuestions?.map((q) => (
          <div key={q.id} className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <p className="font-semibold text-slate-900 dark:text-white">{q.prompt}</p>
            {q.options.map((opt, idx) => (
              <label key={idx} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name={`${mat.id}_${q.id}`}
                  checked={quizAnswers[mat.id] === idx}
                  onChange={() => setQuizAnswers({ ...quizAnswers, [mat.id]: idx })}
                />
                <span>{opt}</span>
              </label>
            ))}
            <Button
              size="sm"
              className="mt-1"
              onClick={() => {
                const correct = quizAnswers[mat.id] === q.correctIndex;
                setQuizResult({
                  ...quizResult,
                  [mat.id]: correct
                    ? 'Correct Answer!'
                    : `Practice Check — Correct option: ${q.options[q.correctIndex]}`,
                });
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Check Practice Answer
            </Button>
            {quizResult[mat.id] && (
              <p className="font-semibold text-emerald-700 dark:text-emerald-400">{quizResult[mat.id]}</p>
            )}
          </div>
        ))}
      </div>
    );
  };

  const modalStudent =
    scopedStudents.find((s) => s.id === reportModalTarget?.studentId) || student;
  const modalExam =
    visibleExams.find((e) => e.id === reportModalTarget?.examId) || publishedExam;
  const modalClassName = classMap.get(modalStudent.classId)?.name || 'Class';
  const modalMarks = modalExam
    ? marks.filter((m) => m.examId === modalExam.id && m.studentId === modalStudent.id)
    : [];
  const modalTeacher =
    wardTeachers.find((t) => t.isHomeroomClassIds.includes(modalStudent.classId)) ||
    primaryClassTeacher;

  // PARENT PORTAL FULL TABBED ARCHITECTURE
  if (portalType === 'parent') {
    const parentTabPills: { key: ParentPortalTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
      { key: 'overview', label: 'Dashboard', icon: LayoutDashboard },
      { key: 'wards', label: 'Wards & Welfare', icon: Users },
      { key: 'teachers', label: 'Class Teacher', icon: UserCheck },
      { key: 'academics', label: 'Academic Reports', icon: GraduationCap },
      { key: 'assignments', label: 'Assignments & Online Class', icon: ClipboardList },
      { key: 'books', label: 'Book List', icon: BookOpen },
      { key: 'menu', label: 'Weekly Menu', icon: Utensils },
      { key: 'financials', label: 'Financials', icon: CreditCard },
      { key: 'messages', label: 'Messages', icon: MessageSquareWarning },
      { key: 'settings', label: 'Settings & Help', icon: Settings },
    ];

    const startMessageTo = (target: string, category?: ParentComplaint['category']) => {
      setRecipientTarget(target);
      if (category) setComplaintCategory(category);
      setComplaintNotice('');
      setActiveTab('messages');
    };

    return (
      <div className="space-y-6">
        {!hideInternalShell && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap gap-1.5">
              {parentTabPills.map((t) => {
                const active = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setActiveTab(t.key)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#0b3a75] text-white'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <t.icon className="h-3.5 w-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Ward Switcher Strip on Sub-Pages */}
        {activeTab !== 'overview' && scopedStudents.length > 1 && (
          <Card className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Viewing Ward ({scopedStudents.length} linked):
            </span>
            <div className="flex flex-wrap gap-2">
              {scopedStudents.map((child) => {
                const active = child.id === student.id;
                const cName = classMap.get(child.classId)?.name || 'Class';
                return (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => setSelectedStudentId(child.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-[#0b3a75] bg-[#0b3a75] text-white dark:border-amber-500 dark:bg-amber-600'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {child.firstName} {child.lastName} · {cName}
                  </button>
                );
              })}
            </div>
          </Card>
        )}

        {/* 1. DASHBOARD OVERVIEW */}
        {activeTab === 'overview' && (
          <ParentDashboardOverview
            school={school}
            scopedStudents={scopedStudents}
            activeStudent={student}
            classes={classes}
            subjects={subjects}
            exams={exams}
            marks={marks}
            invoices={invoices}
            payments={payments}
            attendance={attendance}
            learningMaterials={learningMaterials}
            complaints={complaints}
            notifications={notifications}
            wardContext={wardContext}
            academicYears={academicYears}
            terms={terms}
            feeStructures={allAvailableFees}
            isStrictScoped={isStrictScoped}
            onSelectStudent={(sid) => setSelectedStudentId(sid)}
            onOpenReportModal={(sid, exId) => setReportModalTarget({ studentId: sid, examId: exId })}
            onNavigateTab={(next) => setActiveTab(next)}
            onQuickMessage={(target) => startMessageTo(target, target === 'admin' ? 'General' : 'Staff / Teaching')}
          />
        )}

        {/* 2. WARDS & WELFARE VIEW */}
        {activeTab === 'wards' && (
          <div className="space-y-6">
            <Card className="p-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
                <div className="flex items-center gap-4">
                  {student.photoUrl ? (
                    <img
                      src={student.photoUrl}
                      alt={`${student.firstName} ${student.lastName}`}
                      referrerPolicy="no-referrer"
                      className="h-20 w-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-sky-50 font-display text-2xl font-bold text-[#0b3a75] dark:border-slate-700 dark:bg-sky-950/50 dark:text-sky-300">
                      {getInitials(`${student.firstName} ${student.lastName}`)}
                    </div>
                  )}
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      Ward Bio-Data &amp; School Enrollment
                    </div>
                    <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                      {student.firstName} {student.lastName}
                    </h2>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{student.studentIdCode}</span>{' '}
                      · {clsName} ({student.classArm}) · {student.boardingStatus}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setIdCardStudent(student)}>
                    <IdCard className="h-3.5 w-3.5" /> Student ID Card
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('teachers')}>
                    <UserCheck className="h-3.5 w-3.5" /> Class Teacher
                  </Button>
                  <Button size="sm" onClick={() => setActiveTab('messages')}>
                    <Send className="h-3.5 w-3.5" /> Message Admin
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5 text-xs">
                <div>
                  <div className="text-slate-500">Gender</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{student.gender}</div>
                </div>
                <div>
                  <div className="text-slate-500">Date of Birth</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {student.dateOfBirth ? formatDate(student.dateOfBirth) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Admission Date</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {student.admissionDate ? formatDate(student.admissionDate) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Guardian Contact</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                    {student.guardianName} ({student.guardianPhone || '—'})
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Attendance Rate</div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                    {attendancePct}% ({presentCount}/{stuAttendance.length} days)
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Emergency Contact</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                    {student.emergencyContactName ? `${student.emergencyContactName} (${student.emergencyContactPhone || '—'})` : 'Not listed'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-slate-500">Medical / Allergy Notes</div>
                  <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                    {student.medicalNotes || 'No medical conditions reported on file.'}
                  </div>
                </div>
              </div>
            </Card>

            {/* Transport, Boarding & Welfare Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-6 space-y-4">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <CalendarCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Recent Attendance Records ({stuAttendance.length})</span>
                </h3>
                {stuAttendance.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">No daily attendance logs recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
                    {[...stuAttendance]
                      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
                      .slice(0, 15)
                      .map((att) => (
                        <div key={att.id} className="flex items-center justify-between py-2.5">
                          <div>
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              {formatDate(att.date)}
                            </span>
                            <span className="text-slate-500 ml-2">· {att.session}</span>
                          </div>
                          <span
                            className={`font-semibold capitalize ${
                              att.status === 'present'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : att.status === 'late'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {att.status}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </Card>

              <Card className="p-6 space-y-4">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <HeartPulse className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  <span>Clinic, Welfare &amp; Campus Logistics</span>
                </h3>

                {(wardTransport.length > 0 || wardBoarding.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {wardTransport.map((bus) => (
                      <div key={bus.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 space-y-1">
                        <div className="font-semibold flex items-center gap-1.5 text-sky-800 dark:text-sky-300">
                          <Bus className="h-3.5 w-3.5" /> {bus.routeName}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">
                          Driver: {bus.driverName} ({bus.driverPhone})
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">{bus.registrationNumber}</div>
                      </div>
                    ))}
                    {wardBoarding.map((house) => (
                      <div key={house.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 space-y-1">
                        <div className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                          <Home className="h-3.5 w-3.5" /> {house.name}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">
                          Housemaster: {house.houseMasterName}
                        </div>
                        <div className="text-[11px] text-slate-500">{house.gender} Hostel</div>
                      </div>
                    ))}
                  </div>
                )}

                {wardWelfare.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">No clinic or discipline/commendation records on file for {student.firstName}.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto text-xs">
                    {wardWelfare.map((w) => (
                      <div key={w.id} className="py-2.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900 dark:text-white">{w.recordType}</span>
                          <span className="font-mono text-[11px] text-slate-500">{formatDate(w.date)}</span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300">{w.summary}</p>
                        {w.actionTaken && <p className="text-[11px] text-slate-500">Action: {w.actionTaken}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* 3. WARD'S CLASS TEACHER & SUBJECT TEACHERS */}
        {activeTab === 'teachers' && (
          <div className="space-y-6">
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                    {student.firstName}&apos;s Class Teacher &amp; Subject Educators
                  </h2>
                  <p className="text-xs text-slate-500">
                    Official teachers assigned to {clsName} ({student.classArm}). Contact the School Administrator for meetings or formal inquiries.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {primaryClassTeacher && (
                    <Button
                      size="sm"
                      onClick={() => startMessageTo(primaryClassTeacher.id, 'Academic')}
                    >
                      <Send className="h-3.5 w-3.5" /> Message Class Teacher
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => startMessageTo('admin', 'Staff / Teaching')}
                  >
                    <Send className="h-3.5 w-3.5" /> Message Administrator
                  </Button>
                </div>
              </div>

              {homeroomTeachers.length === 0 && subjectTeachers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                  No teachers have been mapped to {clsName} yet. Ask your School Administrator to assign a Class Teacher or Subject Teachers in Academics.
                </div>
              ) : (
                <div className="space-y-6">
                  {homeroomTeachers.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                        Homeroom Class Teacher
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {homeroomTeachers.map((teacher) => {
                          const taughtNames = teacher.subjectIds
                            .map((sid) => subjectMap.get(sid)?.name)
                            .filter(Boolean);
                          return (
                            <div
                              key={teacher.id}
                              className="flex items-start gap-4 rounded-xl border border-amber-200 bg-amber-50/40 p-4 dark:border-amber-900/50 dark:bg-amber-950/20"
                            >
                              {teacher.photoUrl ? (
                                <img
                                  src={teacher.photoUrl}
                                  alt={teacher.fullName}
                                  referrerPolicy="no-referrer"
                                  className="h-16 w-16 rounded-xl object-cover border border-amber-200 shrink-0"
                                />
                              ) : (
                                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-[#0b3a75] font-display text-lg font-bold text-white">
                                  {getInitials(teacher.fullName)}
                                </div>
                              )}
                              <div className="min-w-0 flex-1 space-y-1 text-xs">
                                <div className="text-sm font-bold text-slate-950 dark:text-white">
                                  {teacher.fullName}
                                </div>
                                <div className="font-medium text-amber-800 dark:text-amber-300">
                                  {teacher.roleTitle || 'Class Teacher'} · {teacher.department}
                                </div>
                                {taughtNames.length > 0 && (
                                  <div className="text-slate-600 dark:text-slate-300">
                                    Subjects: {taughtNames.join(', ')}
                                  </div>
                                )}
                                <div className="flex flex-wrap gap-3 pt-1 text-slate-600 dark:text-slate-300">
                                  {teacher.phone && (
                                    <span className="inline-flex items-center gap-1 font-mono">
                                      <Phone className="h-3 w-3 text-slate-400" /> {teacher.phone}
                                    </span>
                                  )}
                                  {teacher.email && (
                                    <span className="inline-flex items-center gap-1">
                                      <Mail className="h-3 w-3 text-slate-400" /> {teacher.email}
                                    </span>
                                  )}
                                </div>
                                <div className="pt-2">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => startMessageTo(teacher.id, 'Academic')}
                                  >
                                    <Send className="h-3 w-3" /> Message {teacher.fullName.split(' ')[0]}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {subjectTeachers.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Subject Teachers ({subjectTeachers.length})
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {subjectTeachers.map((teacher) => {
                          const taughtNames = teacher.subjectIds
                            .map((sid) => subjectMap.get(sid)?.name)
                            .filter(Boolean);
                          return (
                            <div
                              key={teacher.id}
                              className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                            >
                              {teacher.photoUrl ? (
                                <img
                                  src={teacher.photoUrl}
                                  alt={teacher.fullName}
                                  referrerPolicy="no-referrer"
                                  className="h-12 w-12 rounded-xl object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 font-display text-sm font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                  {getInitials(teacher.fullName)}
                                </div>
                              )}
                              <div className="min-w-0 flex-1 space-y-1 text-xs">
                                <div className="font-bold text-slate-900 dark:text-white truncate">
                                  {teacher.fullName}
                                </div>
                                <div className="text-slate-500 truncate">{teacher.department || teacher.roleTitle}</div>
                                {taughtNames.length > 0 && (
                                  <div className="text-[11px] font-medium text-[#0b3a75] dark:text-sky-400">
                                    {taughtNames.join(', ')}
                                  </div>
                                )}
                                <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-500">
                                  {teacher.phone && <span className="font-mono">{teacher.phone}</span>}
                                  {teacher.email && <span className="truncate">{teacher.email}</span>}
                                </div>
                                <div className="pt-1.5">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => startMessageTo(teacher.id, 'Academic')}
                                  >
                                    <Send className="h-3 w-3" /> Message Teacher
                                  </Button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          </div>
        )}

        {/* 4. ACADEMIC REPORTS & IMPROVEMENT TREND */}
        {activeTab === 'academics' && (
          <div className="space-y-6">
            <Card className="p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold">
                  Academic Reports · {student.firstName} {student.lastName}
                </h2>
                <p className="text-xs text-slate-500">
                  Only terms whose report cards have been released by the school are listed below.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {visibleExams.length > 0 && (
                  <Select
                    className="h-9 w-52 text-xs"
                    value={publishedExam?.id || ''}
                    onChange={(e) => setSelectedExamId(e.target.value)}
                  >
                    {visibleExams.map((ex) => (
                      <option key={ex.id} value={ex.id}>{ex.title}</option>
                    ))}
                  </Select>
                )}
                {publishedExam && (
                  <>
                    <Button
                      size="sm"
                      onClick={() => setReportModalTarget({ studentId: student.id, examId: publishedExam.id })}
                    >
                      <Eye className="h-3.5 w-3.5" /> View Report Card
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadReportCardPdf({
                          school,
                          student,
                          className: clsName,
                          exam: publishedExam,
                          academicYearName: academicYears[0]?.name || 'Current Year',
                          termName: terms[0]?.name || 'Current Term',
                          marks: stuMarks,
                          subjects,
                          attendanceSummary: computeStudentAttendanceSummary(attendance, student.id),
                          feeStructures: allAvailableFees,
                          invoices,
                          payments,
                          classes,
                          currentTermId: publishedExam.termId || terms[0]?.id || school.activeTermId,
                          currentAcademicYearId:
                            publishedExam.academicYearId ||
                            academicYears[0]?.id ||
                            school.activeAcademicYearId,
                        })
                      }
                    >
                      <FileDown className="h-3.5 w-3.5" /> Download Report Card PDF
                    </Button>
                  </>
                )}
              </div>
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-5 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                    <span>Multi-Term Improvement Trajectory</span>
                  </h3>
                  {averageScore !== null && (
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      Avg: {averageScore.toFixed(1)}%
                    </span>
                  )}
                </div>
                {academicTrendPoints.length === 0 ? (
                  <p className="py-12 text-center text-xs text-slate-500">
                    No published examination results recorded yet.
                  </p>
                ) : (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={academicTrendPoints} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="title" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                        <Tooltip formatter={(v) => [`${Number(v ?? 0).toFixed(1)}%`, 'Average']} />
                        <Area
                          type="monotone"
                          dataKey="average"
                          stroke="#0284c7"
                          strokeWidth={2.5}
                          fill="#0ea5e9"
                          fillOpacity={0.18}
                          dot={{ r: 4, fill: '#0284c7' }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Reopening Date</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {school.reopeningDate ? formatDate(school.reopeningDate) : 'TBA'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Official Signatories</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      Class Teacher · Headteacher · Director
                    </span>
                  </div>
                </div>
              </Card>

              <Card className="lg:col-span-7 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold">
                    Report Card View ({publishedExam?.title || 'Term Exam'})
                  </h3>
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <Input
                      className="h-8 w-44 pl-8 text-xs"
                      placeholder="Search subjects..."
                      value={subjectSearch}
                      onChange={(e) => setSubjectSearch(e.target.value)}
                    />
                  </div>
                </div>
                {(() => {
                  const qSubj = subjectSearch.trim().toLowerCase();
                  const filteredStuMarks = qSubj
                    ? stuMarks.filter((m) => {
                        const sName = (subjectMap.get(m.subjectId)?.name || m.subjectId).toLowerCase();
                        return sName.includes(qSubj);
                      })
                    : stuMarks;
                  const comps =
                    Array.isArray(school.assessmentComponents) && school.assessmentComponents.length > 0
                      ? school.assessmentComponents
                      : [
                          { id: 'ca', name: 'Class', weight: 30 },
                          { id: 'exam', name: 'Exam', weight: 70 },
                        ];
                  return filteredStuMarks.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-500">
                      {qSubj
                        ? `No subjects matching "${subjectSearch}".`
                        : 'No published marks recorded for this examination yet.'}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            <th className="py-2 pr-3">Subject</th>
                            {comps.map((c) => (
                              <th key={c.id} className="py-2 pr-3 text-right whitespace-nowrap">
                                {c.name.split(' ')[0]} ({c.weight})
                              </th>
                            ))}
                            <th className="py-2 pr-3 text-right">Total</th>
                            <th className="py-2 pr-3 text-center">Grade</th>
                            <th className="py-2">Remark &amp; Comment</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredStuMarks.map((m) => (
                            <tr key={m.id}>
                              <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                                {subjectMap.get(m.subjectId)?.name || m.subjectId}
                              </td>
                              {comps.map((c) => (
                                <td key={c.id} className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                  {m.componentScores?.[c.id] !== undefined
                                    ? Number(m.componentScores[c.id]).toFixed(1)
                                    : '—'}
                                </td>
                              ))}
                              <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">
                                {Number(m.totalScore || 0).toFixed(1)}%
                              </td>
                              <td className="py-2.5 pr-3 text-center font-mono font-bold text-[#0b3a75] dark:text-sky-400">
                                {m.grade}
                              </td>
                              <td className="py-2.5 text-slate-600 dark:text-slate-300">
                                <span className="font-medium">{m.remark}</span>
                                {m.teacherComment ? ` — ${m.teacherComment}` : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </Card>
            </div>
          </div>
        )}

        {/* 5. ASSIGNMENTS, QUIZZES & CLASS ROUTINE */}
        {activeTab === 'assignments' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-7 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold flex items-center gap-2">
                    <ClipboardList className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                    <span>Assignments, Online Classrooms &amp; Study Notes</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Materials and vacation online lessons uploaded for {clsName} ({student.classArm})
                  </p>
                </div>
                <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                  {(['all', 'Slide Deck', 'Assignment', 'Online Quiz', 'Online Classroom', 'Notes'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setMaterialFilter(f)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        materialFilter === f
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f === 'all' ? 'All' : f}
                    </button>
                  ))}
                </div>
              </div>

              {offlineNotice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  {offlineNotice}
                </div>
              )}

              {renderSavedOfflineVaultCard()}

              {filteredMaterials.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                  No {materialFilter === 'all' ? 'assignments, online classrooms, or study materials' : materialFilter.toLowerCase()} posted for {clsName} yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredMaterials.map((mat) => renderMaterialLearningCard(mat))}
                </div>
              )}
            </Card>

            <Card className="lg:col-span-5 p-6 space-y-4">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#0b3a75] dark:text-sky-400" />
                <span>Weekly Class Routine · {clsName}</span>
              </h3>
              {stuTimetable.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No timetable slots published for {clsName} yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {WEEK_DAYS.map((dayName) => {
                    const slots = stuTimetable
                      .filter((s) => s.day === dayName)
                      .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
                    if (slots.length === 0) return null;
                    return (
                      <div key={dayName} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800 space-y-2">
                        <div className="text-xs font-bold text-[#0b3a75] dark:text-sky-400">{dayName}</div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {slots.map((slot) => {
                            const tName = wardTeachers.find((t) => t.id === slot.teacherId)?.fullName;
                            return (
                              <div key={slot.id} className="flex items-center justify-between gap-2 py-1.5">
                                <span className="font-mono text-[11px] text-slate-500">
                                  {slot.startTime} – {slot.endTime}
                                </span>
                                <div className="text-right">
                                  <div className="font-semibold text-slate-900 dark:text-white">
                                    {subjectMap.get(slot.subjectId)?.name || 'Subject'}
                                  </div>
                                  {tName && <div className="text-[11px] text-slate-500">{tName}</div>}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        )}

        {/* 6. REQUIRED BOOK LIST & LIBRARY CHECKOUTS */}
        {activeTab === 'books' && (
          <div className="space-y-6">
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold flex items-center gap-2">
                    <BookMarked className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                    <span>Official Required Book List · {clsName}</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Recommended and compulsory textbooks required by {school.name} for {student.firstName} {student.lastName}
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={showAllClassBooks}
                    onChange={(e) => setShowAllClassBooks(e.target.checked)}
                  />
                  <span>Show books for all school classes</span>
                </label>
              </div>

              {requiredBooksForWard.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                  No required books published for {clsName} yet. Ask your School Administrator to add items under Academics &rarr; Required Book List.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <th className="py-2.5 pr-3">Textbook / Title</th>
                        <th className="py-2.5 pr-3">Subject</th>
                        <th className="py-2.5 pr-3">Class</th>
                        <th className="py-2.5 pr-3">Requirement</th>
                        <th className="py-2.5 pr-3">Est. Price</th>
                        <th className="py-2.5">Parent Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {requiredBooksForWard.map((b) => (
                        <tr key={b.id}>
                          <td className="py-3 pr-3">
                            <div className="font-semibold text-slate-950 dark:text-white">{b.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {[b.author, b.publisher, b.isbn].filter(Boolean).join(' · ') || 'Standard school edition'}
                            </div>
                          </td>
                          <td className="py-3 pr-3 font-medium">
                            {b.subjectName || subjectMap.get(b.subjectId || '')?.name || 'General'}
                          </td>
                          <td className="py-3 pr-3">
                            {b.className || classMap.get(b.classId || '')?.name || 'All Classes'}
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                                b.compulsory
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {b.compulsory ? 'Compulsory' : 'Recommended'}
                            </span>
                          </td>
                          <td className="py-3 pr-3 font-mono font-semibold tabular-nums">
                            {typeof b.estimatedPrice === 'number' && b.estimatedPrice > 0
                              ? formatMoney(b.estimatedPrice, school.currency)
                              : '—'}
                          </td>
                          <td className="py-3 text-slate-600 dark:text-slate-300">{b.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Ward Library Issues & School Library Catalog */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-6 space-y-4">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-sky-700 dark:text-sky-400" />
                  <span>School Library Books Borrowed by {student.firstName}</span>
                </h3>
                {wardBookIssues.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No library books currently borrowed or checked out by {student.firstName}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {wardBookIssues.map((issue) => (
                      <div key={issue.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{issue.bookTitle}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            Issued: {formatDate(issue.issuedDate)} · Due: {formatDate(issue.dueDate)}
                          </div>
                        </div>
                        <span
                          className={`capitalize font-semibold ${
                            issue.status === 'returned'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : issue.status === 'borrowed'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {issue.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-6 space-y-4">
                <h3 className="text-sm font-bold">School Library Reference Catalog</h3>
                {(wardContext?.libraryBooks || []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No school library titles cataloged yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto text-xs">
                    {(wardContext?.libraryBooks || []).slice(0, 20).map((lib) => (
                      <div key={lib.id} className="flex items-center justify-between py-2.5 gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">{lib.title}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {lib.author} · {lib.category}
                          </div>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0 tabular-nums">
                          {lib.availableCopies}/{lib.totalCopies} avail
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* 7. FINANCIAL REPORTS & TERMLY FEE BILL */}
        {activeTab === 'financials' && (() => {
          const applicableFeesForWard = allAvailableFees.filter((f) =>
            doesFeeApplyToStudent({ fee: f, student, school, classes })
          );
          const dailyWeeklyFees = applicableFeesForWard.filter(
            (f) => f.billingFrequency === 'daily' || f.billingFrequency === 'weekly'
          );
          const effectiveFeesToShow =
            dailyWeeklyFees.length > 0 ? dailyWeeklyFees : applicableFeesForWard;

          const calcParentFeeAmount = (f: FeeStructure) => {
            const unit = Number(f.amount || 0);
            const freq = f.billingFrequency || 'term';
            const dpw = Math.min(7, Math.max(1, Number(f.schoolDaysPerWeek || 5)));
            if (freq === 'daily') {
              const days =
                parentBillingCadence === 'weekly'
                  ? parentWeeksCount * dpw
                  : parentBillingCadence === 'custom_days'
                    ? parentCustomDays
                    : 1;
              return Math.round(unit * days * 100) / 100;
            }
            if (freq === 'weekly') {
              const wks = parentBillingCadence === 'weekly' ? parentWeeksCount : 1;
              return Math.round(unit * wks * 100) / 100;
            }
            return Math.round(unit * 100) / 100;
          };

          const selectedFeeObjects = effectiveFeesToShow.filter((f) =>
            selectedDailyFeeIds.includes(f.id)
          );
          const admissionAddon =
            includeAdmissionInParentPay &&
            school.admissionFeeEnabled !== false &&
            Number(school.admissionFeeAmount || 0) > 0 &&
            !selectedFeeObjects.some((f) => f.category === 'Admission')
              ? Number(school.admissionFeeAmount)
              : 0;
          const plannedParentTotal =
            Math.round(
              (selectedFeeObjects.reduce((s, f) => s + calcParentFeeAmount(f), 0) +
                admissionAddon) *
                100
            ) / 100;

          const computedTermPayAmount = (() => {
            if (termPayMode === 'daily_rate') {
              return Math.min(
                wardFeeBill.netBalanceDue || wardFeeBill.dailyPayableRate,
                wardFeeBill.dailyPayableRate
              );
            }
            if (termPayMode === 'weekly_rate') {
              const wkAmt = Math.round(wardFeeBill.dailyPayableRate * 5 * 100) / 100;
              return Math.min(wardFeeBill.netBalanceDue || wkAmt, wkAmt);
            }
            if (termPayMode === 'custom') {
              const n = Number(termPayCustomAmount || 0);
              return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
            }
            return wardFeeBill.netBalanceDue;
          })();

          const initiateParentGatewayCheckout = async (
            inv: Invoice,
            overrideAmount?: number,
            extraNotice?: string
          ) => {
            const chargeAmount =
              Math.round(
                (overrideAmount && overrideAmount > 0
                  ? overrideAmount
                  : inv.balance > 0
                    ? inv.balance
                    : inv.totalAmount) * 100
              ) / 100;
            if (chargeAmount <= 0) {
              setParentPayError('Payment amount must be greater than zero.');
              return;
            }
            setParentPayBusy(true);
            setParentPayError('');
            setParentPayNotice('');
            setParentCheckoutUrl(null);
            try {
              const ref = `PAR-${Date.now().toString().slice(-7)}`;
              const isGateway =
                parentPayMethod === 'Paystack' ||
                parentPayMethod === 'Hubtel' ||
                parentPayMethod === 'MTN Mobile Money' ||
                parentPayMethod === 'Telecel Cash' ||
                parentPayMethod === 'AT Money';

              let providerReference: string | undefined;
              let checkoutUrl: string | undefined;
              let gatewayReason: string | undefined;

              if (isGateway) {
                const res = await authenticatedFetch('/api/payments/initiate', {
                  method: 'POST',
                  body: JSON.stringify({
                    schoolId: school.id,
                    studentId: student.id,
                    context: 'school_fees',
                    method: parentPayMethod,
                    amount: chargeAmount,
                    currency: school.currency,
                    email: student.guardianEmail || actorEmail || school.email,
                    phone: student.guardianPhone,
                    reference: ref,
                    schoolCode: school.schoolCode,
                    description: `${school.name} Fee Payment (${inv.invoiceNumber})`,
                    hubtelPosId: school.hubtelPosId,
                  }),
                });
                const gwData = (await res.json().catch(() => ({}))) as {
                  error?: string;
                  providerReference?: string;
                  checkoutUrl?: string;
                  authorizationUrl?: string;
                };
                if (res.status === 412) {
                  gatewayReason = gwData.error || 'Online gateway awaiting school configuration';
                } else if (!res.ok) {
                  throw new Error(gwData.error || `Failed to initiate ${parentPayMethod} checkout.`);
                } else {
                  providerReference = gwData.providerReference || ref;
                  checkoutUrl = gwData.checkoutUrl || gwData.authorizationUrl || undefined;
                  if (checkoutUrl) {
                    setParentCheckoutUrl({
                      url: checkoutUrl,
                      ref,
                      providerRef: providerReference,
                      method: parentPayMethod,
                    });
                  }
                }
              }

              const recordedPay = await recordParentPendingPayment({
                schoolId: school.id,
                invoiceId: inv.id,
                studentId: student.id,
                amount: chargeAmount,
                method: parentPayMethod,
                reference: ref,
                providerReference,
                checkoutUrl,
                gatewayReason,
                idempotencyKey: `idem_${inv.id}_${ref}`,
              });
              onPaymentUpserted?.(recordedPay);

              setParentPayNotice(
                (checkoutUrl
                  ? `Payment of ${formatMoney(chargeAmount, school.currency)} initiated for ${inv.invoiceNumber}. Complete checkout via the link below, then click "Verify & Issue Receipt" to deduct from your bill.`
                  : `Payment reference ${ref} (${formatMoney(chargeAmount, school.currency)}) submitted against ${inv.invoiceNumber} for bursar/gateway verification.`) +
                  (extraNotice || '')
              );
            } catch (err) {
              setParentPayError(err instanceof Error ? err.message : 'Unable to initiate payment.');
            } finally {
              setParentPayBusy(false);
            }
          };

          const handlePayTermlyBill = async () => {
            if (computedTermPayAmount <= 0) {
              setParentPayError('Enter or select a valid positive payment amount.');
              return;
            }
            setParentPayBusy(true);
            setParentPayError('');
            setParentPayNotice('');
            try {
              // Ensure an active invoice exists on server for deduction & official receipting
              const priorOpenInv = wardFeeBill.priorUnpaidInvoices[0];
              let targetInv: Invoice | undefined =
                priorOpenInv ||
                wardFeeBill.currentTermInvoices.find((i) => Number(i.balance || 0) > 0);
              if (!targetInv) {
                const ensured = await createOrGetParentTermlyInvoice({
                  schoolId: school.id,
                  studentId: student.id,
                  academicYearId: academicYears[0]?.id || school.activeAcademicYearId,
                  termId: terms[0]?.id || school.activeTermId,
                });
                targetInv = ensured.invoice;
                onInvoiceUpserted?.(ensured.invoice);
              }
              await initiateParentGatewayCheckout(targetInv, computedTermPayAmount);
              setTermPayCustomAmount('');
            } catch (err) {
              setParentPayError(
                err instanceof Error ? err.message : 'Failed to prepare fee bill payment.'
              );
              setParentPayBusy(false);
            }
          };

          const handleVerifyParentPayment = async (pay: PaymentRecord) => {
            setVerifyingPayRef(pay.reference);
            setParentPayError('');
            setParentPayNotice('');
            try {
              const res = await verifySchoolFeePayment({
                schoolId: school.id,
                studentId: student.id,
                method: pay.method,
                reference: pay.reference,
                providerReference: pay.providerReference,
                hubtelPosId: school.hubtelPosId,
              });
              if (res.payment) onPaymentUpserted?.(res.payment);
              if (res.invoice) onInvoiceUpserted?.(res.invoice);
              if (res.verified) {
                setParentPayNotice(
                  `Receipt ${pay.reference} verified! ${formatMoney(pay.amount, school.currency)} has been deducted from ${student.firstName}'s bill.`
                );
                if (res.payment) {
                  setPreviewReceiptTarget({
                    payment: res.payment,
                    invoice: res.invoice || stuInvoices.find((i) => i.id === pay.invoiceId),
                  });
                }
              } else {
                setParentPayNotice(
                  res.gatewayMessage ||
                    `Payment ${pay.reference} is currently "${res.transactionStatus}". Once settled, click Verify again to issue the official receipt.`
                );
              }
            } catch (err) {
              setParentPayError(
                err instanceof Error ? err.message : 'Unable to verify payment status right now.'
              );
            } finally {
              setVerifyingPayRef(null);
            }
          };

          const handleCreateAndPayDailyWeekly = async () => {
            if (selectedDailyFeeIds.length === 0 && !includeAdmissionInParentPay) {
              setParentPayError('Select at least one Daily / Weekly fee item to pay.');
              return;
            }
            setParentPayBusy(true);
            setParentPayError('');
            setParentPayNotice('');
            try {
              const res = await createParentDailyWeeklyInvoices({
                schoolId: school.id,
                studentId: student.id,
                billingCadence: parentBillingCadence,
                daysCount: parentBillingCadence === 'custom_days' ? parentCustomDays : undefined,
                weeksCount: parentBillingCadence === 'weekly' ? parentWeeksCount : undefined,
                selectedFeeIds: selectedDailyFeeIds,
                includeAdmissionFee: includeAdmissionInParentPay,
                academicYearId: academicYears[0]?.id || '',
                termId: terms[0]?.id || '',
              });
              res.invoices.forEach((inv) => onInvoiceUpserted?.(inv));
              const extraSplitNote =
                res.invoices.length > 1
                  ? ` Separate invoice(s) (${res.invoices
                      .slice(1)
                      .map((i) => i.invoiceNumber)
                      .join(', ')}) were also queued in Fee Invoices below so Academic, Bus, and Feeding funds remain strictly segregated.`
                  : '';
              await initiateParentGatewayCheckout(res.invoices[0], undefined, extraSplitNote);
              setSelectedDailyFeeIds([]);
              setIncludeAdmissionInParentPay(false);
            } catch (err) {
              setParentPayError(err instanceof Error ? err.message : 'Failed to create daily/weekly payment.');
              setParentPayBusy(false);
            }
          };

          const sortedPayments = [...stuPayments].sort((a, b) =>
            (b.paidAt || '').localeCompare(a.paidAt || '')
          );

          return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Card className="p-5 space-y-1">
                <div className="text-xs text-slate-500">
                  Official Termly Bill + Prior Arrears ({student.firstName})
                </div>
                <div className="font-display text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                  {formatMoney(wardFeeBill.grossPayableTotal, school.currency)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Term: {formatMoney(wardFeeBill.currentTermBilledTotal, school.currency)}
                  {wardFeeBill.previousTermArrears > 0
                    ? ` + Prior Arrears: ${formatMoney(wardFeeBill.previousTermArrears, school.currency)}`
                    : ''}
                </div>
              </Card>
              <Card className="p-5 space-y-1">
                <div className="text-xs text-slate-500">
                  Paid &amp; Deducted ({sortedPayments.filter((p) => p.status === 'verified').length} verified)
                </div>
                <div className="font-display text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatMoney(wardFeeBill.paidAmount, school.currency)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Automatically deducted from your ward&apos;s bill
                </div>
              </Card>
              <Card className="p-5 space-y-1">
                <div className="text-xs text-slate-500">Remaining Balance Due</div>
                <div
                  className={`font-display text-2xl font-bold font-mono tabular-nums ${
                    wardFeeBill.netBalanceDue > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {formatMoney(wardFeeBill.netBalanceDue, school.currency)}
                </div>
                <div className="text-[11px] text-slate-500">
                  {wardFeeBill.collectionMode === 'daily'
                    ? `Daily Rate: ${formatMoney(wardFeeBill.dailyPayableRate, school.currency)}/day (${wardFeeBill.termSchoolDays} term days)`
                    : `${stuInvoices.filter((i) => i.balance > 0).length} open invoice(s)`}
                </div>
              </Card>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="p-4 border-l-4 border-l-sky-600 flex items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-sky-800 dark:text-sky-300">
                    <Bus className="h-4 w-4 shrink-0" />
                    <span>Bus Fee Dedicated Account (Segregated)</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Paid: <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(wardFeeBill.segregatedFunds.bus.totalPaid, school.currency)}</strong>
                    {' · '}
                    {wardFeeBill.segregatedFunds.bus.dailyRate > 0
                      ? `Rate: ${formatMoney(wardFeeBill.segregatedFunds.bus.dailyRate, school.currency)}/day`
                      : 'Kept separate from tuition fees'}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Bus Balance</div>
                  <div className={`font-display text-lg font-bold font-mono tabular-nums ${wardFeeBill.segregatedFunds.bus.balanceDue > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {formatMoney(wardFeeBill.segregatedFunds.bus.balanceDue, school.currency)}
                  </div>
                </div>
              </Card>

              <Card className="p-4 border-l-4 border-l-emerald-600 flex items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    <Utensils className="h-4 w-4 shrink-0" />
                    <span>Feeding Fee Dedicated Account (Segregated)</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Paid: <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(wardFeeBill.segregatedFunds.feeding.totalPaid, school.currency)}</strong>
                    {' · '}
                    {wardFeeBill.segregatedFunds.feeding.dailyRate > 0
                      ? `Rate: ${formatMoney(wardFeeBill.segregatedFunds.feeding.dailyRate, school.currency)}/day`
                      : 'Kept separate from tuition fees'}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Feeding Balance</div>
                  <div className={`font-display text-lg font-bold font-mono tabular-nums ${wardFeeBill.segregatedFunds.feeding.balanceDue > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {formatMoney(wardFeeBill.segregatedFunds.feeding.balanceDue, school.currency)}
                  </div>
                </div>
              </Card>
            </div>

            {parentPayError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {parentPayError}
              </div>
            )}
            {parentPayNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                {parentPayNotice}
              </div>
            )}
            {parentCheckoutUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <span>
                  <strong>{parentCheckoutUrl.method}</strong> checkout link ready (Ref: {parentCheckoutUrl.ref})
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={parentCheckoutUrl.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b3a75] px-3 py-1.5 font-semibold text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open Payment Page
                  </a>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={verifyingPayRef === parentCheckoutUrl.ref}
                    onClick={() => {
                      const matched = sortedPayments.find((p) => p.reference === parentCheckoutUrl.ref);
                      if (matched) handleVerifyParentPayment(matched);
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {verifyingPayRef === parentCheckoutUrl.ref
                      ? 'Verifying...'
                      : 'Verify & Issue Receipt'}
                  </Button>
                </div>
              </div>
            )}

            {/* OFFICIAL TERMLY SCHOOL FEE BILL LINKED TO FEE STRUCTURE */}
            <Card className="p-6 space-y-5 border-t-2 border-t-emerald-700">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    School Fee Structure · Linked to Academic Report Card
                  </div>
                  <h3 className="text-base font-bold text-slate-950 dark:text-white">
                    {student.firstName} {student.lastName}&apos;s Official Termly Bill ({clsName})
                  </h3>
                  <p className="text-xs text-slate-500">
                    {wardFeeBill.collectionMode === 'daily'
                      ? `Daily Collection enabled: Termly Fee Structure divided by ${wardFeeBill.termSchoolDays} term days = ${formatMoney(wardFeeBill.dailyPayableRate, school.currency)} / day.`
                      : wardFeeBill.collectionMode === 'weekly'
                        ? `Weekly Collection Mode (${wardFeeBill.termSchoolDays} days/term reference).`
                        : 'Standard Termly Fee Bill schedule.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-emerald-200">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>
                    Online payments settle directly to <strong>{school.name}</strong>. You may pay less than the full balance now and settle the rest later. Only approve card or Mobile Money prompts that you started yourself.
                  </span>
                </div>
              </div>

              {wardFeeBill.items.length === 0 && wardFeeBill.grossPayableTotal <= 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  No fee structure items have been published for {clsName} yet.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Itemized Fee Breakdown ({wardFeeBill.items.length} item{wardFeeBill.items.length === 1 ? '' : 's'})
                    </span>
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <Input
                        className="h-8 w-44 pl-8 text-xs"
                        placeholder="Search fees..."
                        value={feeItemSearch}
                        onChange={(e) => setFeeItemSearch(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Fee Structure Item</th>
                          <th className="px-3 py-2.5">Category</th>
                          {wardFeeBill.collectionMode === 'daily' && (
                            <th className="px-3 py-2.5 text-right">
                              Daily Rate (÷ {wardFeeBill.termSchoolDays}d)
                            </th>
                          )}
                          <th className="px-4 py-2.5 text-right">Termly Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {wardFeeBill.items
                          .filter((item) => {
                            const q = feeItemSearch.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              item.name.toLowerCase().includes(q) ||
                              item.category.toLowerCase().includes(q)
                            );
                          })
                          .map((item) => (
                          <tr key={item.id}>
                            <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                              {item.name}
                            </td>
                            <td className="px-3 py-2.5 text-slate-500">{item.category}</td>
                            {wardFeeBill.collectionMode === 'daily' && (
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-sky-700 dark:text-sky-400">
                                {formatMoney(item.dailyAmount, school.currency)}
                              </td>
                            )}
                            <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                              {formatMoney(item.termlyAmount, school.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50/90 dark:bg-slate-900/70 border-t border-slate-200 dark:border-slate-800 font-semibold">
                        <tr>
                          <td colSpan={wardFeeBill.collectionMode === 'daily' ? 2 : 2} className="px-4 py-2">
                            Current Term Fee Subtotal
                          </td>
                          {wardFeeBill.collectionMode === 'daily' && (
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-sky-700 dark:text-sky-400">
                              {formatMoney(wardFeeBill.dailyPayableRate, school.currency)} / day
                            </td>
                          )}
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {formatMoney(wardFeeBill.currentTermBilledTotal, school.currency)}
                          </td>
                        </tr>
                        <tr>
                          <td colSpan={wardFeeBill.collectionMode === 'daily' ? 3 : 2} className="px-4 py-2">
                            Arrears from Previous Term
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                            {formatMoney(wardFeeBill.previousTermArrears, school.currency)}
                          </td>
                        </tr>
                        <tr>
                          <td colSpan={wardFeeBill.collectionMode === 'daily' ? 3 : 2} className="px-4 py-2">
                            Less Verified Payments Made
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            -{formatMoney(wardFeeBill.paidAmount, school.currency)}
                          </td>
                        </tr>
                        <tr className="border-t border-slate-300 dark:border-slate-700 text-sm font-bold">
                          <td colSpan={wardFeeBill.collectionMode === 'daily' ? 3 : 2} className="px-4 py-2.5">
                            Net Balance Payable
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                              wardFeeBill.netBalanceDue > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {formatMoney(wardFeeBill.netBalanceDue, school.currency)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {wardFeeBill.netBalanceDue > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900 dark:text-white">
                          Pay Towards {student.firstName}&apos;s Bill (Automatically Deducted Upon Confirmation)
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            {
                              id: 'full_balance',
                              label: `Full Balance (${formatMoney(wardFeeBill.netBalanceDue, school.currency)})`,
                            },
                            ...(wardFeeBill.dailyPayableRate > 0
                              ? [
                                  {
                                    id: 'daily_rate',
                                    label: `Daily Rate (${formatMoney(wardFeeBill.dailyPayableRate, school.currency)})`,
                                  },
                                  {
                                    id: 'weekly_rate',
                                    label: `1 Week / 5 Days (${formatMoney(Math.round(wardFeeBill.dailyPayableRate * 5 * 100) / 100, school.currency)})`,
                                  },
                                ]
                              : []),
                            { id: 'custom', label: 'Custom Amount' },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setTermPayMode(opt.id as typeof termPayMode)}
                              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                termPayMode === opt.id
                                  ? 'border-emerald-700 bg-emerald-700 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          {termPayMode === 'custom' && (
                            <Input
                              type="number"
                              min={1}
                              step="0.01"
                              placeholder="Enter amount"
                              className="h-9 w-36 text-xs font-mono"
                              value={termPayCustomAmount}
                              onChange={(e) => setTermPayCustomAmount(e.target.value)}
                            />
                          )}
                          <Select
                            className="h-9 w-44 text-xs"
                            value={parentPayMethod}
                            onChange={(e) =>
                              setParentPayMethod(e.target.value as PaymentRecord['method'])
                            }
                          >
                            {[
                              'MTN Mobile Money',
                              'Telecel Cash',
                              'AT Money',
                              'Paystack',
                              'Hubtel',
                              'Bank Transfer',
                            ].map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </Select>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right text-xs">
                            <div className="text-slate-500">Amount to Pay</div>
                            <div className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {formatMoney(computedTermPayAmount, school.currency)}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            disabled={parentPayBusy || computedTermPayAmount <= 0}
                            onClick={handlePayTermlyBill}
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            {parentPayBusy ? 'Processing...' : 'Pay & Deduct Bill'}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </Card>

            {effectiveFeesToShow.length > 0 && (
              <Card className="p-6 space-y-5 border-t-2 border-t-[#0b3a75]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      Flexible Daily &amp; Weekly Fee Checkout
                    </div>
                    <h3 className="text-base font-bold text-slate-950 dark:text-white">
                      Pay Daily or Weekly School, Bus, Classes &amp; Feeding Fees ({student.firstName})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Choose Daily (1 day) or Weekly (5 school days/week) payment frequency for your ward.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                    {[
                      { key: 'daily', label: 'Daily (1 Day)' },
                      { key: 'weekly', label: 'Weekly (5 Days/Wk)' },
                      { key: 'custom_days', label: 'Custom Days' },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setParentBillingCadence(opt.key as typeof parentBillingCadence)}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                          parentBillingCadence === opt.key
                            ? 'bg-[#0b3a75] text-white shadow-sm dark:bg-amber-600'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {parentBillingCadence === 'weekly' && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-slate-600 dark:text-slate-300">Weeks to Pay:</span>
                    {[1, 2, 3, 4].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setParentWeeksCount(w)}
                        className={`rounded-lg border px-3 py-1.5 font-semibold cursor-pointer ${
                          parentWeeksCount === w
                            ? 'border-[#0b3a75] bg-[#0b3a75] text-white dark:border-amber-500 dark:bg-amber-600'
                            : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {w} Week{w > 1 ? 's' : ''} ({w * 5} days)
                      </button>
                    ))}
                  </div>
                )}

                {parentBillingCadence === 'custom_days' && (
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-medium text-slate-600 dark:text-slate-300">Number of School Days:</span>
                    <Input
                      type="number"
                      min={1}
                      max={60}
                      value={parentCustomDays}
                      onChange={(e) => setParentCustomDays(Math.max(1, Number(e.target.value) || 1))}
                      className="h-8 w-24 text-xs"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  {effectiveFeesToShow.map((f) => {
                    const checked = selectedDailyFeeIds.includes(f.id);
                    const totalForPeriod = calcParentFeeAmount(f);
                    const dpw = Math.min(7, Math.max(1, Number(f.schoolDaysPerWeek || 5)));
                    const fPool = resolveFeePoolFromCategory(f.category, f.feePool);
                    return (
                      <label
                        key={f.id}
                        className={`rounded-xl border p-3.5 cursor-pointer transition-all space-y-2 ${
                          checked
                            ? 'border-[#0b3a75] bg-sky-50/70 dark:border-amber-500 dark:bg-amber-950/20'
                            : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedDailyFeeIds(
                                  e.target.checked
                                    ? [...selectedDailyFeeIds, f.id]
                                    : selectedDailyFeeIds.filter((id) => id !== f.id)
                                )
                              }
                            />
                            <span>{f.name}</span>
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              fPool === 'bus'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                : fPool === 'feeding'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {fPool === 'bus' ? 'Bus Fund' : fPool === 'feeding' ? 'Feeding Fund' : 'School Fees'}
                          </span>
                          <span className="text-slate-500 truncate">{formatFeeScopeLabel(f, classes)}</span>
                        </div>
                        <div className="flex items-baseline justify-between pt-1">
                          <span className="text-[11px] text-slate-500">
                            {f.billingFrequency === 'daily'
                              ? `${formatMoney(f.amount, school.currency)}/day (${dpw}d/wk)`
                              : f.category}
                          </span>
                          <span className="font-mono font-bold text-slate-950 dark:text-white tabular-nums">
                            {formatMoney(totalForPeriod, school.currency)}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {school.admissionFeeEnabled !== false &&
                  Number(school.admissionFeeAmount || 0) > 0 &&
                  !effectiveFeesToShow.some((f) => f.category === 'Admission') && (
                    <label className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs font-medium text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeAdmissionInParentPay}
                        onChange={(e) => setIncludeAdmissionInParentPay(e.target.checked)}
                      />
                      <span>
                        Include One-Time Admission Fee ({formatMoney(Number(school.admissionFeeAmount), school.currency)})
                      </span>
                    </label>
                  )}

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-medium text-slate-600 dark:text-slate-300">Payment Method:</span>
                    <Select
                      className="h-9 w-44 text-xs"
                      value={parentPayMethod}
                      onChange={(e) => setParentPayMethod(e.target.value as PaymentRecord['method'])}
                    >
                      {['MTN Mobile Money', 'Telecel Cash', 'AT Money', 'Paystack', 'Hubtel', 'Bank Transfer'].map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">
                        Selected {parentBillingCadence === 'weekly' ? `${parentWeeksCount} Week(s)` : parentBillingCadence === 'custom_days' ? `${parentCustomDays} Days` : '1 Day'} Total
                      </div>
                      <div className="font-mono text-lg font-bold text-[#0b3a75] dark:text-amber-400 tabular-nums">
                        {formatMoney(plannedParentTotal, school.currency)}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      disabled={parentPayBusy || plannedParentTotal <= 0}
                      onClick={handleCreateAndPayDailyWeekly}
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      {parentPayBusy ? 'Processing...' : 'Pay Selected Fees'}
                    </Button>
                  </div>
                </div>
              </Card>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">Fee Invoices ({stuInvoices.length})</h3>
                  <div className="flex flex-wrap items-center gap-2">
                    {stuInvoices.length > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadFinancialStatementPdf(
                            school,
                            `STUDENT FEE STATEMENT — ${student.firstName} ${student.lastName}`,
                            ['Invoice No', 'Due Date', 'Total Billed', 'Paid', 'Balance'],
                            [
                              ...stuInvoices.map((inv) => [
                                inv.invoiceNumber,
                                inv.dueDate,
                                formatMoney(inv.totalAmount, school.currency),
                                formatMoney(inv.paidAmount, school.currency),
                                formatMoney(inv.balance, school.currency),
                              ]),
                              [
                                'TOTALS',
                                `${stuInvoices.length} invoice(s)`,
                                formatMoney(totalBilledStu, school.currency),
                                formatMoney(totalPaidStu, school.currency),
                                formatMoney(outstanding, school.currency),
                              ],
                            ]
                          )
                        }
                      >
                        <FileDown className="h-3.5 w-3.5" /> Statement PDF
                      </Button>
                    )}
                    <Input
                      className="h-8 w-40 text-xs"
                      placeholder="Filter invoice no..."
                      value={finSearch}
                      onChange={(e) => setFinSearch(e.target.value)}
                    />
                  </div>
                </div>
                {stuInvoices.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No invoices issued for {student.firstName}.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {stuInvoices
                      .filter((inv) =>
                        !finSearch.trim() ||
                        inv.invoiceNumber.toLowerCase().includes(finSearch.trim().toLowerCase())
                      )
                      .map((inv) => {
                        const invPool = resolveInvoiceFeePool(inv);
                        return (
                        <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {inv.invoiceNumber}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  invPool === 'bus'
                                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                    : invPool === 'feeding'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {invPool === 'bus' ? 'Bus Fund' : invPool === 'feeding' ? 'Feeding Fund' : 'School Fees'}
                              </span>
                            </div>
                            <div className="text-slate-500">
                              Total: <span className="font-mono">{formatMoney(inv.totalAmount, school.currency)}</span> · Balance:{' '}
                              <strong className={`font-mono ${inv.balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                {formatMoney(inv.balance, school.currency)}
                              </strong>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Due {formatDate(inv.dueDate)} · Status: {inv.status}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {inv.balance > 0 && (
                              <Button
                                size="sm"
                                disabled={parentPayBusy}
                                onClick={() => initiateParentGatewayCheckout(inv)}
                              >
                                <CreditCard className="h-3.5 w-3.5" /> Pay Balance
                              </Button>
                            )}
                            <Button size="sm" variant="outline" onClick={() => downloadInvoicePdf(school, inv, student)}>
                              <FileDown className="h-3.5 w-3.5" /> Invoice PDF
                            </Button>
                          </div>
                        </div>
                        );
                      })}
                  </div>
                )}
              </Card>

              <Card className="p-6 space-y-4">
                <h3 className="text-sm font-bold">Official Payment Receipts ({sortedPayments.length})</h3>
                {sortedPayments.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No fee payments recorded for {student.firstName} yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {sortedPayments.map((pay) => {
                      const matchedInv = stuInvoices.find((i) => i.id === pay.invoiceId);
                      const payPool = resolvePaymentFeePool(pay, stuInvoices);
                      const isPending = pay.status === 'pending';
                      const isVerified = pay.status === 'verified';
                      return (
                        <div key={pay.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {pay.reference}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  payPool === 'bus'
                                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                    : payPool === 'feeding'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {payPool === 'bus' ? 'Bus Fund' : payPool === 'feeding' ? 'Feeding Fund' : 'School Fees'}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                  isVerified
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : isPending
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                }`}
                              >
                                {isVerified ? 'Verified · Deducted' : pay.status}
                              </span>
                            </div>
                            <div className="text-slate-600 dark:text-slate-300">
                              {pay.method} ·{' '}
                              <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                                {formatMoney(pay.amount, school.currency)}
                              </strong>
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              Paid on {formatDate(pay.paidAt)}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isPending && (
                              <Button
                                size="sm"
                                disabled={verifyingPayRef === pay.reference}
                                onClick={() => handleVerifyParentPayment(pay)}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {verifyingPayRef === pay.reference ? 'Checking...' : 'Verify'}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPreviewReceiptTarget({ payment: pay, invoice: matchedInv })}
                            >
                              <Eye className="h-3.5 w-3.5" /> Open
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => downloadReceiptPdf(school, pay, matchedInv, student)}
                            >
                              <FileDown className="h-3.5 w-3.5" /> PDF
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          </div>
          );
        })()}

        {/* 8. MESSAGE TEACHER OR SCHOOL ADMINISTRATOR */}
        {activeTab === 'messages' && (() => {
          const selectedTeacherRecipient =
            recipientTarget !== 'admin'
              ? wardTeachers.find((t) => t.id === recipientTarget)
              : undefined;
          const selectedRecipientLabel = selectedTeacherRecipient
            ? `${selectedTeacherRecipient.fullName} (${
                selectedTeacherRecipient.isHomeroomClassIds.includes(student.classId)
                  ? 'Class Teacher'
                  : 'Subject Teacher'
              })`
            : `School Administrator (${school.headteacherName || 'Principal'})`;

          return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-6 p-6 space-y-4">
              <div className="flex items-start gap-2.5">
                <MessageSquareWarning className="h-5 w-5 text-[#0b3a75] dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-semibold">Message Teacher or School Administrator</h3>
                  <p className="text-xs text-slate-500">
                    Send an inquiry, academic question, or formal concern regarding {student.firstName} {student.lastName} directly to your ward&apos;s Teacher or the School Administrator.
                  </p>
                </div>
              </div>

              {complaintNotice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {complaintNotice}
                </div>
              )}

              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!complaintSubject.trim() || !complaintMessage.trim()) return;
                  setSubmittingComplaint(true);
                  setComplaintNotice('');
                  try {
                    const isTeacherRecipient = Boolean(selectedTeacherRecipient);
                    await createTenantRecord(school.id, 'complaints', {
                      studentId: student.id,
                      studentName: `${student.firstName} ${student.lastName}`,
                      studentCode: student.studentIdCode,
                      className: clsName,
                      parentName: student.guardianName || actorEmail.split('@')[0],
                      parentPhone: student.guardianPhone || '',
                      submittedByUid: actorUid,
                      submittedByEmail: actorEmail,
                      recipientType: isTeacherRecipient ? 'teacher' : 'admin',
                      targetTeacherId: selectedTeacherRecipient?.id,
                      targetTeacherName: selectedTeacherRecipient?.fullName,
                      targetTeacherRole: selectedTeacherRecipient
                        ? selectedTeacherRecipient.isHomeroomClassIds.includes(student.classId)
                          ? 'Class Teacher'
                          : 'Subject Teacher'
                        : 'School Administrator',
                      category: complaintCategory,
                      priority: complaintPriority,
                      subject: complaintSubject.trim(),
                      message: complaintMessage.trim(),
                      status: 'open',
                    });
                    setComplaintSubject('');
                    setComplaintMessage('');
                    setComplaintNotice(
                      `Your message has been sent directly to ${selectedRecipientLabel}.`
                    );
                  } finally {
                    setSubmittingComplaint(false);
                  }
                }}
              >
                <div>
                  <label className="block text-xs font-medium mb-1">Send Message To *</label>
                  <Select
                    value={selectedTeacherRecipient ? selectedTeacherRecipient.id : 'admin'}
                    onChange={(e) => setRecipientTarget(e.target.value)}
                  >
                    <option value="admin">
                      School Administrator ({school.headteacherName || 'Principal'})
                    </option>
                    {wardTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName} —{' '}
                        {t.isHomeroomClassIds.includes(student.classId)
                          ? 'Class Teacher'
                          : 'Subject Teacher'}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Category</label>
                    <Select
                      value={complaintCategory}
                      onChange={(e) => setComplaintCategory(e.target.value as ParentComplaint['category'])}
                    >
                      <option value="General">General</option>
                      <option value="Academic">Academic</option>
                      <option value="Fees & Billing">Fees &amp; Billing</option>
                      <option value="Discipline & Welfare">Discipline &amp; Welfare</option>
                      <option value="Transport & Boarding">Transport &amp; Boarding</option>
                      <option value="Staff / Teaching">Staff / Teaching</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Urgency</label>
                    <Select
                      value={complaintPriority}
                      onChange={(e) => setComplaintPriority(e.target.value as ParentComplaint['priority'])}
                    >
                      <option value="normal">Normal</option>
                      <option value="urgent">Urgent Attention</option>
                    </Select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Subject *</label>
                  <Input
                    required
                    placeholder="Brief title of your message or concern"
                    value={complaintSubject}
                    onChange={(e) => setComplaintSubject(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Message Details *</label>
                  <Textarea
                    required
                    rows={4}
                    placeholder={`Write clearly to ${selectedRecipientLabel}...`}
                    value={complaintMessage}
                    onChange={(e) => setComplaintMessage(e.target.value)}
                  />
                </div>

                <Button type="submit" disabled={submittingComplaint} className="w-full">
                  <Send className="h-3.5 w-3.5" />
                  {submittingComplaint
                    ? 'Sending Message...'
                    : `Send to ${selectedTeacherRecipient ? selectedTeacherRecipient.fullName : 'School Administrator'}`}
                </Button>
              </form>
            </Card>

            <Card className="lg:col-span-6 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">Inbox &amp; Sent Messages</h3>
                <div className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800 text-[11px] font-semibold">
                  {[
                    { key: 'all', label: `All (${myComplaints.length})` },
                    {
                      key: 'inbox',
                      label: `Inbox (${myComplaints.filter((c) => Boolean(c.adminReply)).length})`,
                    },
                    { key: 'sent', label: `Sent (${myComplaints.length})` },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setMessageFolder(f.key as typeof messageFolder)}
                      className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                        messageFolder === f.key
                          ? 'bg-[#0b3a75] text-white dark:bg-amber-600'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              {(() => {
                const visibleMsgs =
                  messageFolder === 'inbox'
                    ? myComplaints.filter((c) => Boolean(c.adminReply))
                    : myComplaints;
                return visibleMsgs.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    {messageFolder === 'inbox'
                      ? 'No replies from the school yet. When a teacher or administrator replies, it will appear here.'
                      : 'No messages sent yet. Your messages to teachers or the School Administrator and their replies appear here.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
                    {visibleMsgs.map((c) => {
                      const recipientLabel =
                        c.recipientType === 'teacher' && c.targetTeacherName
                          ? `To: ${c.targetTeacherName} (${c.targetTeacherRole || 'Teacher'})`
                          : 'To: School Administrator';
                      const replyHeader =
                        c.replyByRole === 'Teacher'
                          ? `${c.replyByName || c.targetTeacherName || 'Teacher'} (Teacher) Reply:`
                          : 'School Administrator Reply:';
                      return (
                      <div key={c.id} className="py-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">{c.subject}</span>
                          <span
                            className={`font-semibold capitalize ${
                              c.status === 'resolved'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : c.status === 'in_review'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {c.status.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          <strong className="text-[#0b3a75] dark:text-sky-400">{recipientLabel}</strong> · {c.category} · Ward: {c.studentName} · {formatDate(c.createdAt)}
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{c.message}</p>
                        {c.adminReply && (
                          <div className="mt-1.5 rounded-lg bg-emerald-50/80 px-3 py-2 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-200">
                            <strong>{replyHeader}</strong> {c.adminReply}
                          </div>
                        )}
                      </div>
                      );
                    })}
                  </div>
                );
              })()}
            </Card>
          </div>
          );
        })()}

        {/* 9. WEEKLY CANTEEN / FEEDING MENU */}
        {activeTab === 'menu' && <ParentWeeklyMenuTab school={school} />}

        {/* 10. SETTINGS, PASSWORD, INSTALL & HELP */}
        {activeTab === 'settings' && (
          <ParentSettingsTab
            school={school}
            actorEmail={actorEmail}
            scopedStudents={scopedStudents}
            onSignOut={onSignOut}
            onNavigateTab={setActiveTab}
          />
        )}

        {reportModalTarget && modalExam && (
          <ReportCardPreviewModal
            open={Boolean(reportModalTarget)}
            onClose={() => setReportModalTarget(null)}
            school={school}
            student={modalStudent}
            className={modalClassName}
            exam={modalExam}
            academicYearName={academicYears[0]?.name || 'Current Year'}
            termName={terms[0]?.name || 'Current Term'}
            marks={modalMarks}
            subjects={subjects}
            attendanceSummary={computeStudentAttendanceSummary(attendance, modalStudent.id)}
            teacherName={modalTeacher?.fullName}
            feeStructures={allAvailableFees}
            invoices={invoices}
            payments={payments}
            classes={classes}
            currentTermId={modalExam.termId || terms[0]?.id || school.activeTermId}
            currentAcademicYearId={
              modalExam.academicYearId || academicYears[0]?.id || school.activeAcademicYearId
            }
          />
        )}

        <ReceiptPreviewModal
          open={Boolean(previewReceiptTarget)}
          onClose={() => setPreviewReceiptTarget(null)}
          school={school}
          payment={previewReceiptTarget?.payment || null}
          invoice={previewReceiptTarget?.invoice}
          student={student}
        />

        <StudentIdCardModal
          open={Boolean(idCardStudent)}
          onClose={() => setIdCardStudent(null)}
          school={school}
          student={idCardStudent}
          className={idCardStudent ? classMap.get(idCardStudent.classId)?.name || 'Class' : 'Class'}
        />

        <LiveClassroomBoardModal
          open={Boolean(liveClassroomMaterial)}
          onClose={() => setLiveClassroomMaterial(null)}
          schoolId={school.id}
          material={liveClassroomMaterial}
          subjectName={
            liveClassroomMaterial
              ? subjectMap.get(liveClassroomMaterial.subjectId)?.name
              : undefined
          }
          className={clsName}
          onMaterialSaved={(updated) => onMaterialUpdated?.(updated)}
        />

        <InAppLessonViewerModal
          open={Boolean(viewerTarget)}
          onClose={() => setViewerTarget(null)}
          material={viewerTarget?.material || null}
          offlineEntry={viewerTarget?.offlineEntry || null}
          subjectName={
            viewerTarget?.offlineEntry?.subjectName ||
            (viewerTarget?.material ? subjectMap.get(viewerTarget.material.subjectId)?.name : undefined)
          }
          className={viewerTarget?.offlineEntry?.className || clsName}
          isOffline={!isOnline}
        />
      </div>
    );
  }

  // STUDENT PORTAL VIEW (Overview, Online Class & Timetable, School Reopening Registration, Self-Service Profile)
  const todayUtc = new Date().toISOString().slice(0, 10);
  const reopeningDeadlineStr = school.reopeningRegistrationDeadline || '';
  const reopeningClosedByAdmin = school.reopeningRegistrationEnabled === false;
  const reopeningDeadlinePassed = Boolean(reopeningDeadlineStr && todayUtc > reopeningDeadlineStr);
  const canSubmitReopening = !reopeningClosedByAdmin && !reopeningDeadlinePassed;
  const isAlreadyRegistered = Boolean(student.reopeningRegistration?.registeredAt);
  const daysRemaining = reopeningDeadlineStr
    ? Math.ceil(
        (new Date(`${reopeningDeadlineStr}T00:00:00Z`).getTime() -
          new Date(`${todayUtc}T00:00:00Z`).getTime()) /
          86400000
      )
    : null;

  const studentTabs: {
    key: StudentPortalTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { key: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'learning', label: `Online Class & Timetable (${stuMaterials.length})`, icon: BookOpen },
    { key: 'reopening', label: 'School Reopening Registration', icon: CalendarCheck },
    { key: 'profile', label: 'My Profile', icon: UserCog },
  ];

  return (
    <div className="space-y-6">
      {!hideInternalShell ? (
        <Card className="p-5 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              {student.photoUrl ? (
                <img
                  src={student.photoUrl}
                  alt={`${student.firstName} ${student.lastName}`}
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-[#042954] font-display text-lg font-bold text-[#febe02] dark:border-slate-700">
                  {getInitials(`${student.firstName} ${student.lastName}`)}
                </div>
              )}
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#042954] dark:text-amber-400">
                  Student Portal · {school.name}
                </div>
                <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                  {student.firstName} {student.lastName}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <strong className="font-mono">{student.studentIdCode}</strong> · {clsName} ({student.classArm}) ·{' '}
                  {student.boardingStatus}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isStrictScoped && scopedStudents.length > 1 && (
                <Select className="w-52 h-9 text-xs" value={student.id} onChange={(e) => setSelectedStudentId(e.target.value)}>
                  {scopedStudents.map((s) => (
                    <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.studentIdCode})</option>
                  ))}
                </Select>
              )}
              <Button size="sm" variant="outline" onClick={() => setIdCardStudent(student)}>
                <IdCard className="h-3.5 w-3.5" /> Printable ID Card
              </Button>
              {(() => {
                const schoolWa = resolveSchoolWhatsAppHref(
                  school,
                  `Hello ${school.name}, I am student ${student.firstName} ${student.lastName} (${student.studentIdCode}).`
                );
                return schoolWa ? (
                  <WhatsAppButton
                    href={schoolWa}
                    label="School WhatsApp"
                    size="sm"
                    title={`Send a WhatsApp message to ${school.name}`}
                  />
                ) : null;
              })()}
              {publishedExam && (
                <>
                  <Button
                    size="sm"
                    onClick={() => setReportModalTarget({ studentId: student.id, examId: publishedExam.id })}
                    className="bg-[#042954] hover:bg-[#073a75] text-white"
                  >
                    <Eye className="h-3.5 w-3.5" /> View Report Card
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadReportCardPdf({
                        school,
                        student,
                        className: clsName,
                        exam: publishedExam,
                        academicYearName: academicYears[0]?.name || 'Current Year',
                        termName: terms[0]?.name || 'Current Term',
                        marks: stuMarks,
                        subjects,
                        attendanceSummary: computeStudentAttendanceSummary(attendance, student.id),
                        feeStructures: allAvailableFees,
                        invoices,
                        payments,
                        classes,
                        currentTermId: publishedExam.termId || terms[0]?.id || school.activeTermId,
                        currentAcademicYearId:
                          publishedExam.academicYearId ||
                          academicYears[0]?.id ||
                          school.activeAcademicYearId,
                      })
                    }
                  >
                    <FileDown className="h-3.5 w-3.5" /> PDF
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3.5 dark:border-slate-800">
            {studentTabs.map((t) => {
              const active = activeStudentTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveStudentTab(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#042954] text-white dark:bg-[#febe02] dark:text-slate-950'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <t.icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </Card>
      ) : (
        activeStudentTab !== 'overview' && (
          <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#042954] text-xs font-bold text-[#febe02]">
                {getInitials(`${student.firstName} ${student.lastName}`)}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-950 dark:text-white truncate">
                  {student.firstName} {student.lastName}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  <span className="font-mono">{student.studentIdCode}</span> · {clsName} ({student.classArm})
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button size="sm" variant="outline" onClick={() => setIdCardStudent(student)}>
                <IdCard className="h-3.5 w-3.5" /> ID Card
              </Button>
              {publishedExam && (
                <Button
                  size="sm"
                  onClick={() => setReportModalTarget({ studentId: student.id, examId: publishedExam.id })}
                >
                  <Eye className="h-3.5 w-3.5" /> Report Card
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setActiveStudentTab('overview')}>
                Back to Dashboard
              </Button>
            </div>
          </Card>
        )
      )}

      {activeStudentTab === 'overview' && (
        <StudentDashboardOverview
          school={school}
          student={student}
          scopedStudents={scopedStudents}
          isStrictScoped={isStrictScoped}
          classRoom={classMap.get(student.classId)}
          classes={classes}
          subjects={subjects}
          publishedExam={publishedExam}
          stuMarks={stuMarks}
          stuAttendance={stuAttendance}
          stuTimetable={stuTimetable}
          stuMaterials={stuMaterials}
          offlineLessons={offlineLessons}
          notifications={notifications}
          requiredBooksCount={requiredBooksForWard.length}
          academicYears={academicYears}
          terms={terms}
          feeStructures={allAvailableFees}
          invoices={invoices}
          payments={payments}
          onSelectStudent={(id) => setSelectedStudentId(id)}
          onNavigateTab={(tab) => setActiveStudentTab(tab)}
          onOpenReportModal={(sid, exId) => setReportModalTarget({ studentId: sid, examId: exId })}
          onOpenIdCard={(stu) => setIdCardStudent(stu)}
        />
      )}

      {activeStudentTab === 'learning' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Assignments, Online Classrooms &amp; Study Files</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Download teacher handouts, slides, assignments, and join scheduled online classes for {clsName}.
                </p>
              </div>
              <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(['all', 'Slide Deck', 'Assignment', 'Online Quiz', 'Online Classroom', 'Notes'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setMaterialFilter(f)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      materialFilter === f
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            {offlineNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                {offlineNotice}
              </div>
            )}

            {renderSavedOfflineVaultCard()}

            {filteredMaterials.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                No {materialFilter === 'all' ? 'assignments, online classrooms, or study files' : materialFilter.toLowerCase()} posted for {clsName} yet.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredMaterials.map((mat) => renderMaterialLearningCard(mat))}
              </div>
            )}
          </Card>

          <Card className="lg:col-span-5 p-6 space-y-5">
            <div className="space-y-3">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Calendar className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                <span>Class Timetable · {clsName}</span>
              </h3>
              {stuTimetable.length === 0 ? (
                <p className="py-4 text-xs text-slate-500">No timetable slots published for {clsName} yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {stuTimetable.map((slot) => (
                    <div key={slot.id} className="flex justify-between py-2">
                      <span className="tabular-nums">{slot.day} · {slot.startTime}–{slot.endTime}</span>
                      <span className="font-medium">{subjectMap.get(slot.subjectId)?.name || 'Subject'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {requiredBooksForWard.length > 0 && (
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-2 text-xs">
                <h4 className="font-bold text-slate-900 dark:text-white">Assigned Reading &amp; Book List</h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {requiredBooksForWard.map((bk) => (
                    <div key={bk.id} className="py-2">
                      <div className="font-semibold text-slate-900 dark:text-white">{bk.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {bk.subjectName} {bk.author ? `· ${bk.author}` : ''} · {bk.compulsory ? 'Compulsory' : 'Recommended'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {activeStudentTab === 'reopening' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 p-6 space-y-4">
            <div className="flex items-start gap-2.5">
              <CalendarCheck className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                  {school.reopeningTermLabel || 'School Reopening Schedule'}
                </h3>
                <p className="text-xs text-slate-500">
                  Confirm your attendance for the reopening term so your class desk, timetable, and hostel/day records stay active.
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Official Reopening Date</span>
                <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {school.reopeningDate ? formatDate(school.reopeningDate) : 'To be announced'}
                </strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Registration Deadline</span>
                <strong
                  className={`font-mono tabular-nums ${
                    reopeningDeadlinePassed
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {reopeningDeadlineStr ? formatDate(reopeningDeadlineStr) : 'Open until further notice'}
                </strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Window Status</span>
                <span
                  className={`font-semibold ${
                    canSubmitReopening
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {reopeningClosedByAdmin
                    ? 'Closed by School Administrator'
                    : reopeningDeadlinePassed
                      ? 'Deadline Passed'
                      : daysRemaining !== null && daysRemaining >= 0
                        ? daysRemaining === 0
                          ? 'Open · Closes Today'
                          : `Open · ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} remaining`
                        : 'Open'}
                </span>
              </div>
            </div>

            {isAlreadyRegistered && student.reopeningRegistration && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/80 p-4 text-xs space-y-2 dark:border-emerald-800 dark:bg-emerald-950/30">
                <div className="flex items-center gap-2 font-bold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Confirmed Returning for {student.reopeningRegistration.termLabel || school.reopeningTermLabel || 'Next Term'}</span>
                </div>
                <div className="space-y-1 text-slate-700 dark:text-slate-300 tabular-nums">
                  <div>
                    Confirmed On:{' '}
                    <strong className="font-mono">
                      {formatDate(student.reopeningRegistration.registeredAt)}
                    </strong>
                  </div>
                  <div>
                    Boarding Option: <strong>{student.reopeningRegistration.boardingStatus}</strong>
                  </div>
                  {student.reopeningRegistration.arrivalDate && (
                    <div>
                      Expected Arrival:{' '}
                      <strong className="font-mono">
                        {formatDate(student.reopeningRegistration.arrivalDate)}
                      </strong>
                    </div>
                  )}
                  {student.reopeningRegistration.note && (
                    <div>Note: {student.reopeningRegistration.note}</div>
                  )}
                </div>
              </div>
            )}
          </Card>

          <Card className="lg:col-span-7 p-6 space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                {isAlreadyRegistered ? 'Update Your Return Details' : 'Register Your Return to School'}
              </h3>
              <p className="text-xs text-slate-500">
                {canSubmitReopening
                  ? 'Confirm your resumption mode and expected arrival date before the administrator deadline.'
                  : 'Reopening registration is currently closed. Contact the School Administrator if you still need to confirm your return.'}
              </p>
            </div>

            {!canSubmitReopening && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200 flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  {reopeningClosedByAdmin
                    ? 'The School Administrator has closed continuing-student reopening registrations.'
                    : `The reopening registration deadline (${formatDate(reopeningDeadlineStr)}) has passed.`}
                </div>
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setReopenNotice('');
                setReopenError('');
                if (!reopenGuardianConfirmed) {
                  setReopenError('Please confirm that your parent or guardian approves your return for the term.');
                  return;
                }
                setSavingReopen(true);
                try {
                  const updated = await registerStudentForReopening({
                    schoolId: school.id,
                    studentId: student.id,
                    boardingStatus: reopenBoarding,
                    arrivalDate: reopenArrivalDate,
                    guardianConfirmed: reopenGuardianConfirmed,
                    note: reopenNote.trim(),
                  });
                  onStudentUpdated?.(updated);
                  setReopenNotice('Your return to school has been registered and confirmed with the School Administration.');
                } catch (err) {
                  setReopenError(err instanceof Error ? err.message : 'Unable to register reopening confirmation.');
                } finally {
                  setSavingReopen(false);
                }
              }}
              className="space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Resumption Status</label>
                  <Select
                    disabled={!canSubmitReopening}
                    value={reopenBoarding}
                    onChange={(e) => setReopenBoarding(e.target.value as 'Day' | 'Boarding')}
                  >
                    <option value="Day">Day Student</option>
                    <option value="Boarding">Boarding Student</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Expected Arrival Date *</label>
                  <Input
                    type="date"
                    required
                    disabled={!canSubmitReopening}
                    value={reopenArrivalDate}
                    onChange={(e) => setReopenArrivalDate(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Reporting Notes (Optional)</label>
                <Textarea
                  disabled={!canSubmitReopening}
                  placeholder="Optional arrival time, transport note, or message for the school administration..."
                  value={reopenNote}
                  onChange={(e) => setReopenNote(e.target.value)}
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 cursor-pointer dark:border-slate-800">
                <input
                  type="checkbox"
                  disabled={!canSubmitReopening}
                  checked={reopenGuardianConfirmed}
                  onChange={(e) => setReopenGuardianConfirmed(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm I am continuing at <strong>{school.name}</strong> and my parent/guardian ({student.guardianName}) is aware of my return on{' '}
                  <strong className="font-mono">{reopenArrivalDate || school.reopeningDate || 'reopening day'}</strong>.
                </span>
              </label>

              {reopenError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
                  {reopenError}
                </p>
              )}
              {reopenNotice && (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                  {reopenNotice}
                </p>
              )}

              <Button type="submit" disabled={!canSubmitReopening || savingReopen}>
                <CalendarCheck className="h-3.5 w-3.5" />
                {savingReopen
                  ? 'Confirming...'
                  : isAlreadyRegistered
                    ? 'Update Return Registration'
                    : 'Confirm Return to School'}
              </Button>
            </form>
          </Card>
        </div>
      )}

      {activeStudentTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 p-6 space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                Official School Identity
              </h3>
              <p className="text-xs text-slate-500">
                Academic placement and official ID fields are maintained by the School Administration.
              </p>
            </div>
            <div className="flex items-center gap-4">
              {profileForm.photoUrl ? (
                <img
                  src={profileForm.photoUrl}
                  alt={`${student.firstName} ${student.lastName}`}
                  referrerPolicy="no-referrer"
                  className="h-20 w-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-amber-50 font-display text-xl font-bold text-amber-800 dark:border-slate-700 dark:bg-amber-950/40 dark:text-amber-300">
                  {getInitials(`${student.firstName} ${student.lastName}`)}
                </div>
              )}
              <div className="space-y-1 text-xs">
                <div className="font-bold text-base text-slate-950 dark:text-white">
                  {student.firstName} {student.lastName}
                </div>
                <div className="font-mono text-slate-600 dark:text-slate-300">{student.studentIdCode}</div>
                <div className="text-slate-500">
                  {clsName} ({student.classArm}) · {student.boardingStatus}
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              <div className="py-2 flex justify-between gap-2">
                <span className="text-slate-500">Gender</span>
                <span className="font-medium">{student.gender}</span>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <span className="text-slate-500">Date of Birth</span>
                <span className="font-mono tabular-nums">{student.dateOfBirth ? formatDate(student.dateOfBirth) : '—'}</span>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <span className="text-slate-500">Admission Date</span>
                <span className="font-mono tabular-nums">{student.admissionDate ? formatDate(student.admissionDate) : '—'}</span>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <span className="text-slate-500">Student Category</span>
                <span className="font-medium">{student.studentCategory}</span>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <span className="text-slate-500">Enrollment Status</span>
                <span className="font-medium capitalize">{student.status}</span>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <span className="text-slate-500">Registered Guardian</span>
                <span className="font-medium">{student.guardianName}</span>
              </div>
            </div>
          </Card>

          <Card className="lg:col-span-7 p-6 space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                Update My Contact &amp; Profile Information
              </h3>
              <p className="text-xs text-slate-500">
                Keep your passport photo, residential address, contact phone/email, emergency contact, and medical notes current.
              </p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setProfileNotice('');
                setProfileError('');
                setSavingProfile(true);
                try {
                  const updated = await updateStudentSelfProfile({
                    schoolId: school.id,
                    studentId: student.id,
                    photoUrl: profileForm.photoUrl,
                    address: profileForm.address.trim(),
                    phone: profileForm.phone.trim(),
                    email: profileForm.email.trim(),
                    emergencyContactName: profileForm.emergencyContactName.trim(),
                    emergencyContactPhone: profileForm.emergencyContactPhone.trim(),
                    guardianPhone: profileForm.guardianPhone.trim(),
                    guardianEmail: profileForm.guardianEmail.trim(),
                    medicalNotes: profileForm.medicalNotes.trim(),
                  });
                  onStudentUpdated?.(updated);
                  setProfileNotice('Your student profile details have been saved.');
                } catch (err) {
                  setProfileError(err instanceof Error ? err.message : 'Unable to save profile updates.');
                } finally {
                  setSavingProfile(false);
                }
              }}
              className="space-y-4 text-xs"
            >
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                  <Camera className="h-3.5 w-3.5" />
                  <span>{uploadingStuPhoto ? 'Processing...' : profileForm.photoUrl ? 'Change Passport Photo' : 'Upload Passport Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setUploadingStuPhoto(true);
                      setProfileError('');
                      try {
                        const dataUrl = await readAndCompressImageFile(file, { maxSize: 320, quality: 0.84 });
                        setProfileForm((prev) => ({ ...prev, photoUrl: dataUrl }));
                      } catch (err) {
                        setProfileError(err instanceof Error ? err.message : 'Unable to process image.');
                      } finally {
                        setUploadingStuPhoto(false);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
                {profileForm.photoUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setProfileForm((prev) => ({ ...prev, photoUrl: '' }))}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove Photo
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Student Phone Number</label>
                  <Input
                    placeholder="e.g. 024..."
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Student Email Address</label>
                  <Input
                    type="email"
                    placeholder="student@example.com"
                    value={profileForm.email}
                    onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Residential Address</label>
                  <Input
                    placeholder="House / Street / Town"
                    value={profileForm.address}
                    onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Guardian Phone</label>
                  <Input
                    placeholder="Parent / Guardian phone"
                    value={profileForm.guardianPhone}
                    onChange={(e) => setProfileForm({ ...profileForm, guardianPhone: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Guardian Email</label>
                  <Input
                    type="email"
                    placeholder="parent@example.com"
                    value={profileForm.guardianEmail}
                    onChange={(e) => setProfileForm({ ...profileForm, guardianEmail: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Emergency Contact Name</label>
                  <Input
                    placeholder="Full name"
                    value={profileForm.emergencyContactName}
                    onChange={(e) => setProfileForm({ ...profileForm, emergencyContactName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Emergency Contact Phone</label>
                  <Input
                    placeholder="Phone number"
                    value={profileForm.emergencyContactPhone}
                    onChange={(e) => setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Medical / Allergy / Dietary Notes</label>
                  <Textarea
                    placeholder="Allergies, medication notes, or emergency guidance..."
                    value={profileForm.medicalNotes}
                    onChange={(e) => setProfileForm({ ...profileForm, medicalNotes: e.target.value })}
                  />
                </div>
              </div>

              {profileError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
                  {profileError}
                </p>
              )}
              {profileNotice && (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                  {profileNotice}
                </p>
              )}

              <Button type="submit" disabled={savingProfile || uploadingStuPhoto}>
                <UserCog className="h-3.5 w-3.5" />
                {savingProfile ? 'Saving Profile...' : 'Save My Profile Changes'}
              </Button>
            </form>
          </Card>
        </div>
      )}

      {reportModalTarget && modalExam && (
        <ReportCardPreviewModal
          open={Boolean(reportModalTarget)}
          onClose={() => setReportModalTarget(null)}
          school={school}
          student={modalStudent}
          className={modalClassName}
          exam={modalExam}
          academicYearName={academicYears[0]?.name || 'Current Year'}
          termName={terms[0]?.name || 'Current Term'}
          marks={modalMarks}
          subjects={subjects}
          attendanceSummary={computeStudentAttendanceSummary(attendance, modalStudent.id)}
          teacherName={modalTeacher?.fullName}
          feeStructures={allAvailableFees}
          invoices={invoices}
          payments={payments}
          classes={classes}
          currentTermId={modalExam.termId || terms[0]?.id || school.activeTermId}
          currentAcademicYearId={
            modalExam.academicYearId || academicYears[0]?.id || school.activeAcademicYearId
          }
        />
      )}

      <StudentIdCardModal
        open={Boolean(idCardStudent)}
        onClose={() => setIdCardStudent(null)}
        school={school}
        student={idCardStudent}
        className={idCardStudent ? classMap.get(idCardStudent.classId)?.name || 'Class' : 'Class'}
      />

      <LiveClassroomBoardModal
        open={Boolean(liveClassroomMaterial)}
        onClose={() => setLiveClassroomMaterial(null)}
        schoolId={school.id}
        material={liveClassroomMaterial}
        initialRole="student"
        subjectName={
          liveClassroomMaterial
            ? subjectMap.get(liveClassroomMaterial.subjectId)?.name
            : undefined
        }
        className={clsName}
        onMaterialSaved={(updated) => onMaterialUpdated?.(updated)}
      />

      <InAppLessonViewerModal
        open={Boolean(viewerTarget)}
        onClose={() => setViewerTarget(null)}
        material={viewerTarget?.material || null}
        offlineEntry={viewerTarget?.offlineEntry || null}
        subjectName={
          viewerTarget?.offlineEntry?.subjectName ||
          (viewerTarget?.material ? subjectMap.get(viewerTarget.material.subjectId)?.name : undefined)
        }
        className={viewerTarget?.offlineEntry?.className || clsName}
        isOffline={!isOnline}
      />
    </div>
  );
};
