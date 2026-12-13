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
  Award,
  BookMarked,
  BookOpen,
  Bus,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  ExternalLink,
  Eye,
  FileDown,
  GraduationCap,
  HeartPulse,
  Home,
  IdCard,
  LayoutDashboard,
  Mail,
  MessageSquareWarning,
  Phone,
  Send,
  TrendingUp,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import type {
  AcademicYear,
  AppNotification,
  AttendanceRecord,
  ClassRoom,
  Exam,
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
import { createTenantRecord } from '../../services/edugapService';
import {
  downloadFinancialStatementPdf,
  downloadInvoicePdf,
  downloadReceiptPdf,
  downloadReportCardPdf,
} from '../../lib/pdfService';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { formatDate, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card, Input, Select, Textarea } from '../ui/Primitives';
import { ReportCardPreviewModal } from '../modals/ReportCardPreviewModal';
import { StudentIdCardModal } from '../modals/StudentIdCardModal';
import { ParentDashboardOverview, type ParentPortalTab } from '../dashboards/ParentDashboardOverview';

export type { ParentPortalTab };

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
  memberRole?: string;
  linkedStudentIds?: string[];
  actorUid: string;
  actorEmail: string;
  controlledTab?: ParentPortalTab;
  onTabChange?: (tab: ParentPortalTab) => void;
  hideInternalShell?: boolean;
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
  memberRole,
  linkedStudentIds = [],
  actorUid,
  actorEmail,
  controlledTab,
  onTabChange,
  hideInternalShell = false,
}) => {
  const isStrictScoped = memberRole === 'Parent' || memberRole === 'Student';

  const scopedStudents = useMemo(() => {
    if (!isStrictScoped) return students;
    const allowed = new Set(linkedStudentIds);
    return students.filter((s) => allowed.has(s.id));
  }, [students, isStrictScoped, linkedStudentIds]);

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => scopedStudents[0]?.id || '');
  const [internalTab, setInternalTab] = useState<ParentPortalTab>('overview');
  const activeTab = portalType === 'parent' ? (controlledTab ?? internalTab) : 'overview';

  const setActiveTab = (next: ParentPortalTab) => {
    setInternalTab(next);
    onTabChange?.(next);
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
    'all' | 'Assignment' | 'Online Quiz' | 'Online Classroom' | 'Notes'
  >('all');
  const [showAllClassBooks, setShowAllClassBooks] = useState(false);
  const [finSearch, setFinSearch] = useState('');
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

  const student = scopedStudents.find((s) => s.id === selectedStudentId) || scopedStudents[0];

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
    if (materialFilter === 'Notes') return m.type === 'PDF Note' || m.type === 'Video Lesson';
    return m.type === materialFilter;
  });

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
      { key: 'financials', label: 'Financials', icon: CreditCard },
      { key: 'messages', label: 'Messages', icon: MessageSquareWarning },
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
                  Published examination report cards, cumulative grading breakdown, and term progression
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
                        })
                      }
                    >
                      <FileDown className="h-3.5 w-3.5" /> Download PDF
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
              </Card>

              <Card className="lg:col-span-7 p-6 space-y-4">
                <h3 className="text-sm font-bold">
                  Subject Scores Breakdown ({publishedExam?.title || 'Term Exam'})
                </h3>
                {stuMarks.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">
                    No published marks recorded for this examination yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <th className="py-2 pr-3">Subject</th>
                          <th className="py-2 pr-3 text-right">Score</th>
                          <th className="py-2 pr-3 text-center">Grade</th>
                          <th className="py-2">Remark &amp; Teacher Comment</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {stuMarks.map((m) => (
                          <tr key={m.id}>
                            <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                              {subjectMap.get(m.subjectId)?.name || m.subjectId}
                            </td>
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
                )}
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
                  {(['all', 'Assignment', 'Online Quiz', 'Online Classroom', 'Notes'] as const).map((f) => (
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

              {filteredMaterials.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                  No {materialFilter === 'all' ? 'assignments, online classrooms, or study materials' : materialFilter.toLowerCase()} posted for {clsName} yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredMaterials.map((mat) => {
                    const safeUrl = getSafeExternalUrl(mat.meetingUrl || mat.resourceUrl);
                    return (
                      <div
                        key={mat.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/50 text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-sm text-slate-950 dark:text-white">
                            {mat.title}
                            {mat.isVacationClass && (
                              <span className="ml-2 text-xs font-semibold text-indigo-700 dark:text-indigo-400">
                                · Vacation Class
                              </span>
                            )}
                          </div>
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              mat.type === 'Assignment'
                                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                                : mat.type === 'Online Quiz'
                                  ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300'
                                  : mat.type === 'Online Classroom'
                                    ? 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300'
                                    : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {mat.type}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span>Subject: <strong>{subjectMap.get(mat.subjectId)?.name || 'General'}</strong></span>
                          {mat.platform && <span>Platform: <strong>{mat.platform}</strong></span>}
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
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1.5 font-semibold ${
                              mat.type === 'Online Classroom'
                                ? 'rounded-lg bg-[#0b3a75] px-3 py-1.5 text-white hover:bg-[#0f4891]'
                                : 'text-[#0b3a75] hover:underline dark:text-sky-400'
                            }`}
                          >
                            {mat.type === 'Online Classroom' ? (
                              <>
                                <Video className="h-3.5 w-3.5" /> Join Online Classroom
                              </>
                            ) : (
                              <>
                                <ExternalLink className="h-3.5 w-3.5" /> Open Attachment / Resource
                              </>
                            )}
                          </a>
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
                  })}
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

        {/* 7. FINANCIAL REPORTS */}
        {activeTab === 'financials' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Card className="p-5 space-y-1">
                <div className="text-xs text-slate-500">Total Billed ({student.firstName})</div>
                <div className="font-display text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                  {formatMoney(totalBilledStu, school.currency)}
                </div>
              </Card>
              <Card className="p-5 space-y-1">
                <div className="text-xs text-slate-500">Total Paid ({stuPayments.length} receipts)</div>
                <div className="font-display text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatMoney(totalPaidStu, school.currency)}
                </div>
              </Card>
              <Card className="p-5 space-y-1">
                <div className="text-xs text-slate-500">Outstanding Balance Due</div>
                <div
                  className={`font-display text-2xl font-bold font-mono tabular-nums ${
                    outstanding > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {formatMoney(outstanding, school.currency)}
                </div>
              </Card>
            </div>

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
                      .map((inv) => (
                        <div key={inv.id} className="flex items-center justify-between gap-3 py-3">
                          <div className="space-y-0.5">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {inv.invoiceNumber}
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
                          <Button size="sm" variant="outline" onClick={() => downloadInvoicePdf(school, inv, student)}>
                            <FileDown className="h-3.5 w-3.5" /> Invoice PDF
                          </Button>
                        </div>
                      ))}
                  </div>
                )}
              </Card>

              <Card className="p-6 space-y-4">
                <h3 className="text-sm font-bold">Verified Payment Receipts ({stuPayments.length})</h3>
                {stuPayments.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No fee payments recorded for {student.firstName} yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {stuPayments.map((pay) => (
                      <div key={pay.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="space-y-0.5">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">{pay.reference}</div>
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
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            downloadReceiptPdf(school, pay, stuInvoices.find((i) => i.id === pay.invoiceId), student)
                          }
                        >
                          <FileDown className="h-3.5 w-3.5" /> Receipt PDF
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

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
              <h3 className="text-base font-semibold">Sent Messages &amp; Official Replies</h3>
              {myComplaints.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No messages sent yet. Your messages to teachers or the School Administrator and their replies appear here.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
                  {myComplaints.map((c) => {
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
              )}
            </Card>
          </div>
          );
        })()}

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
          />
        )}

        <StudentIdCardModal
          open={Boolean(idCardStudent)}
          onClose={() => setIdCardStudent(null)}
          school={school}
          student={idCardStudent}
          className={idCardStudent ? classMap.get(idCardStudent.classId)?.name || 'Class' : 'Class'}
        />
      </div>
    );
  }

  // STUDENT PORTAL VIEW (Preserved & enhanced with Required Book List)
  return (
    <div className="space-y-6">
      <Card className="p-6 border-t-2 border-t-amber-600 bg-gradient-to-br from-amber-50/70 via-white to-white dark:from-amber-950/20 dark:via-slate-900 dark:to-slate-900">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            {student.photoUrl ? (
              <img
                src={student.photoUrl}
                alt={`${student.firstName} ${student.lastName}`}
                referrerPolicy="no-referrer"
                className="h-20 w-20 rounded-2xl object-cover border-2 border-amber-200 dark:border-amber-800 shrink-0"
              />
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-amber-200 bg-amber-100/80 font-display text-xl font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                {getInitials(`${student.firstName} ${student.lastName}`)}
              </div>
            )}
            <div className="space-y-1">
              <div className="text-xs font-semibold text-amber-800 dark:text-amber-400">
                My Student Learning Dashboard · {school.name}
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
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
            {publishedExam && (
              <>
                <Button
                  size="sm"
                  onClick={() => setReportModalTarget({ studentId: student.id, examId: publishedExam.id })}
                  className="bg-amber-700 hover:bg-amber-600 text-white"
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
                    })
                  }
                >
                  <FileDown className="h-3.5 w-3.5" /> PDF
                </Button>
              </>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>School Attendance</span>
            <span className="font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums">{attendancePct}%</span>
          </div>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
            {presentCount} / {stuAttendance.length} days
          </p>
          <div className="h-2 w-full rounded-full bg-amber-100 dark:bg-slate-800 overflow-hidden">
            <div className="h-full rounded-full bg-amber-600 transition-all" style={{ width: `${attendancePct}%` }} />
          </div>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Published Exam Standing</span>
            <span className="font-mono text-[11px] text-slate-500">{stuMarks.length} subjects</span>
          </div>
          <p className="font-display text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {averageScore !== null ? `${averageScore.toFixed(1)}%` : 'Pending'}
          </p>
          <p className="text-[11px] text-slate-500">
            {publishedExam ? publishedExam.title : 'Awaiting published results'}
          </p>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Required Class Books</span>
            <Award className="h-4 w-4 text-amber-600" />
          </div>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
            {requiredBooksForWard.length}
          </p>
          <p className="text-[11px] text-slate-500">Assigned reading &amp; textbooks</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <h3 className="text-base font-semibold">Subject Performance ({publishedExam?.title || 'Term Exam'})</h3>
          {stuMarks.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No published exam scores recorded yet.</p>
          ) : (
            <div className="space-y-3 text-xs">
              {stuMarks.map((m) => {
                const scoreVal = Math.min(100, Math.max(0, Number(m.totalScore || 0)));
                const barTone =
                  scoreVal >= 75 ? 'bg-emerald-600' : scoreVal >= 50 ? 'bg-amber-500' : 'bg-rose-500';
                return (
                  <div key={m.id} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {subjectMap.get(m.subjectId)?.name || m.subjectId}
                      </span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        <strong>{scoreVal.toFixed(1)}%</strong> · {m.grade} ({m.remark})
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className={`h-full rounded-full ${barTone}`} style={{ width: `${scoreVal}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="p-6 space-y-4">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <span>Class Timetable &amp; Learning Materials</span>
          </h3>
          {stuTimetable.length > 0 && (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {stuTimetable.map((slot) => (
                <div key={slot.id} className="flex justify-between py-2">
                  <span>{slot.day} · {slot.startTime}–{slot.endTime}</span>
                  <span className="font-medium">{subjectMap.get(slot.subjectId)?.name || 'Subject'}</span>
                </div>
              ))}
            </div>
          )}
          <div className="space-y-3 pt-2">
            {stuMaterials.map((mat) => {
              const safeLink = getSafeExternalUrl(mat.meetingUrl || mat.resourceUrl);
              return (
              <div key={mat.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 text-xs space-y-2">
                <div className="flex justify-between font-semibold">
                  <span>
                    {mat.title}
                    {mat.isVacationClass ? ' (Vacation Class)' : ''}
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400">{mat.type}</span>
                </div>
                {mat.scheduledDate && (
                  <div className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                    {mat.platform || 'Online Classroom'} · {formatDate(mat.scheduledDate)}
                    {mat.scheduledTime ? ` at ${mat.scheduledTime}` : ''}
                    {mat.durationMinutes ? ` (${mat.durationMinutes} mins)` : ''}
                  </div>
                )}
                <p className="text-slate-600 dark:text-slate-300">{mat.description}</p>
                {safeLink && (
                  <a
                    href={safeLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 font-semibold ${
                      mat.type === 'Online Classroom'
                        ? 'rounded-md bg-amber-700 px-3 py-1.5 text-white hover:bg-amber-600'
                        : 'text-[#0b3a75] hover:underline dark:text-sky-400'
                    }`}
                  >
                    {mat.type === 'Online Classroom' ? (
                      <>
                        <Video className="h-3.5 w-3.5" /> Join Online Classroom
                      </>
                    ) : (
                      <>
                        <ExternalLink className="h-3.5 w-3.5" /> Open Resource
                      </>
                    )}
                  </a>
                )}
                {mat.quizQuestions?.map((q) => (
                  <div key={q.id} className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <p className="font-medium">{q.prompt}</p>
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
                          [mat.id]: correct ? 'Correct (100%)' : `Incorrect — Correct option is ${q.options[q.correctIndex]}`,
                        });
                      }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Submit Quiz
                    </Button>
                    {quizResult[mat.id] && (
                      <p className="font-semibold text-emerald-700 dark:text-emerald-400">{quizResult[mat.id]}</p>
                    )}
                  </div>
                ))}
              </div>
              );
            })}
          </div>
        </Card>
      </div>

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
        />
      )}

      <StudentIdCardModal
        open={Boolean(idCardStudent)}
        onClose={() => setIdCardStudent(null)}
        school={school}
        student={idCardStudent}
        className={idCardStudent ? classMap.get(idCardStudent.classId)?.name || 'Class' : 'Class'}
      />
    </div>
  );
};
