import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  Award,
  Bell,
  BookMarked,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileDown,
  FileText,
  GraduationCap,
  Hash,
  HeartPulse,
  Home,
  Laptop,
  Megaphone,
  MessageSquare,
  MessagesSquare,
  Printer,
  Receipt,
  Search,
  Settings,
  TrendingDown,
  TrendingUp,
  User,
  UserCheck,
  Utensils,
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
  ParentWardTeacherInfo,
  PaymentRecord,
  School,
  Student,
  StudentMark,
  Subject,
  Term,
} from '../../types/edugap';
import { downloadInvoicePdf, downloadReceiptPdf, downloadReportCardPdf } from '../../lib/pdfService';
import { computeStudentFeeBillSummary } from '../../lib/feeScheduleUtils';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { formatDate, formatMoney, getInitials } from '../../lib/utils';
import {
  resolveSchoolParentGroupHref,
  resolveSchoolWhatsAppHref,
  WhatsAppButton,
} from '../../lib/whatsapp';
import { Button, Card, Input, Select } from '../ui/Primitives';
import { ReceiptPreviewModal } from '../modals/ReceiptPreviewModal';

export type ParentPortalTab =
  | 'overview'
  | 'wards'
  | 'teachers'
  | 'academics'
  | 'assignments'
  | 'books'
  | 'menu'
  | 'financials'
  | 'messages'
  | 'settings';

interface ParentDashboardOverviewProps {
  school: School;
  scopedStudents: Student[];
  activeStudent: Student;
  classes: ClassRoom[];
  subjects: Subject[];
  exams: Exam[];
  marks: StudentMark[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  attendance: AttendanceRecord[];
  learningMaterials: LearningMaterial[];
  complaints: ParentComplaint[];
  notifications: AppNotification[];
  wardContext: ParentWardContextPayload | null;
  academicYears: AcademicYear[];
  terms: Term[];
  feeStructures?: FeeStructure[];
  isStrictScoped: boolean;
  onSelectStudent: (studentId: string) => void;
  onOpenReportModal: (studentId: string, examId?: string, autoPrint?: boolean) => void;
  onNavigateTab: (tab: ParentPortalTab) => void;
  onQuickMessage?: (target: 'admin' | string) => void;
}

interface FinancialRowItem {
  id: string;
  kind: 'invoice' | 'payment';
  refNo: string;
  label: string;
  studentId: string;
  studentName: string;
  amount: number;
  status: 'Paid' | 'Due';
  dateIso: string;
  invoice?: Invoice;
  payment?: PaymentRecord;
}

export const ParentDashboardOverview: React.FC<ParentDashboardOverviewProps> = ({
  school,
  scopedStudents,
  activeStudent,
  classes,
  subjects,
  exams,
  marks,
  invoices,
  payments,
  attendance,
  learningMaterials,
  complaints,
  notifications,
  wardContext,
  academicYears,
  terms,
  feeStructures = [],
  isStrictScoped,
  onSelectStudent,
  onOpenReportModal,
  onNavigateTab,
  onQuickMessage,
}) => {
  const [chartView, setChartView] = useState<'trend' | 'subjects'>('trend');
  const [finSearchRef, setFinSearchRef] = useState('');
  const [finSearchDate, setFinSearchDate] = useState('');
  const [finFilterStatus, setFinFilterStatus] = useState<'all' | 'Paid' | 'Due'>('all');
  const [previewReceiptTarget, setPreviewReceiptTarget] = useState<{
    payment: PaymentRecord;
    invoice?: Invoice;
    student?: Student;
  } | null>(null);
  const readStorageKey = `edugap_parent_notifs_read_v1:${school.id}`;
  const [readNoticeIds, setReadNoticeIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(readStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const effectiveFeeStructures = useMemo(
    () => (feeStructures.length > 0 ? feeStructures : wardContext?.feeStructures || []),
    [feeStructures, wardContext?.feeStructures]
  );

  const publishedExams = useMemo(() => {
    const visible = isStrictScoped
      ? exams.filter((e) => e.status === 'published' || e.status === 'locked')
      : exams;
    return [...visible].sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
  }, [exams, isStrictScoped]);

  const latestPublishedExam = publishedExams[publishedExams.length - 1];

  const getHomeroomTeacherForClass = (classId: string): ParentWardTeacherInfo | undefined => {
    const teachers = wardContext?.wardTeachers || [];
    const cls = classMap.get(classId);
    return (
      teachers.find((t) => t.isHomeroomClassIds.includes(classId)) ||
      (cls?.classTeacherId ? teachers.find((t) => t.id === cls.classTeacherId) : undefined) ||
      teachers.find((t) => t.assignedClassIds.includes(classId)) ||
      teachers[0]
    );
  };

  // KPI computations across parent's linked wards (Fee Structure Termly Bill + Previous Arrears - Paid)
  const wardBills = useMemo(
    () =>
      scopedStudents.map((stu) =>
        computeStudentFeeBillSummary({
          school,
          student: stu,
          feeStructures: effectiveFeeStructures,
          invoices,
          payments,
          classes,
          currentTermId: terms[0]?.id || school.activeTermId,
          currentAcademicYearId: academicYears[0]?.id || school.activeAcademicYearId,
        })
      ),
    [scopedStudents, school, effectiveFeeStructures, invoices, payments, classes, terms, academicYears]
  );

  const totalDueFees = useMemo(
    () => wardBills.reduce((sum, b) => sum + Math.max(0, b.netBalanceDue), 0),
    [wardBills]
  );
  const unpaidInvoicesCount = useMemo(
    () => invoices.filter((inv) => Number(inv.balance || 0) > 0).length,
    [invoices]
  );
  const totalPaidFees = useMemo(() => {
    const paySum = payments
      .filter((p) => p.status === 'verified')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const invPaid = invoices.reduce((sum, inv) => sum + Number(inv.paidAmount || 0), 0);
    return Math.max(paySum, invPaid);
  }, [payments, invoices]);

  const wardClassIds = useMemo(
    () => new Set(scopedStudents.map((s) => s.classId).filter(Boolean)),
    [scopedStudents]
  );

  const activeAssignments = useMemo(
    () =>
      learningMaterials.filter(
        (m) =>
          (!m.classId || wardClassIds.has(m.classId)) &&
          (m.type === 'Assignment' || m.type === 'Online Quiz' || m.type === 'Online Classroom')
      ),
    [learningMaterials, wardClassIds]
  );

  const activeWardBooksCount = useMemo(
    () =>
      (school.requiredBookList || []).filter(
        (b) => !b.classId || b.classId === activeStudent.classId
      ).length,
    [school.requiredBookList, activeStudent.classId]
  );

  // Academic Improvement Trajectory Chart for Active Ward
  const { examTrendData, subjectChartData, improvementDelta, latestAvg } = useMemo(() => {
    const trend = publishedExams
      .map((ex) => {
        const exMarks = marks.filter((m) => m.examId === ex.id && m.studentId === activeStudent.id);
        if (exMarks.length === 0) return null;
        const avg = exMarks.reduce((s, m) => s + Number(m.totalScore || 0), 0) / exMarks.length;
        return {
          examId: ex.id,
          label: ex.title.length > 18 ? `${ex.title.slice(0, 17)}…` : ex.title,
          fullTitle: ex.title,
          average: Number(avg.toFixed(1)),
          subjectsCount: exMarks.length,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    const latestMarks = latestPublishedExam
      ? marks.filter((m) => m.examId === latestPublishedExam.id && m.studentId === activeStudent.id)
      : [];
    const subjData = latestMarks.map((m) => {
      const subName = subjectMap.get(m.subjectId)?.name || m.subjectId;
      return {
        subject: subName.length > 14 ? `${subName.slice(0, 13)}…` : subName,
        fullSubject: subName,
        score: Number(Number(m.totalScore || 0).toFixed(1)),
        grade: m.grade,
      };
    });

    const latestScore = trend.length > 0 ? trend[trend.length - 1].average : null;
    const prevScore = trend.length > 1 ? trend[trend.length - 2].average : null;
    const delta =
      latestScore !== null && prevScore !== null
        ? Number((latestScore - prevScore).toFixed(1))
        : null;

    return {
      examTrendData: trend,
      subjectChartData: subjData,
      improvementDelta: delta,
      latestAvg: latestScore,
    };
  }, [publishedExams, marks, activeStudent.id, latestPublishedExam, subjectMap]);

  // Unified Notice Board Feed (School Notices + Ward Welfare + Admin Complaint Replies)
  const noticeItems = useMemo(() => {
    const items: {
      id: string;
      kind: 'notice' | 'welfare' | 'reply';
      date: string;
      author: string;
      authorColor: string;
      title: string;
      body: string;
    }[] = [];

    notifications.forEach((n) => {
      items.push({
        id: `notif-${n.id}`,
        kind: 'notice',
        date: n.createdAt,
        author: n.category || 'School Notice',
        authorColor: 'text-sky-700 dark:text-sky-400',
        title: n.title,
        body: n.body,
      });
    });

    (wardContext?.wardWelfare || []).forEach((w) => {
      items.push({
        id: `welfare-${w.id}`,
        kind: 'welfare',
        date: w.date,
        author: `${w.recordType} · ${w.studentName}`,
        authorColor: 'text-amber-700 dark:text-amber-400',
        title: w.summary,
        body: w.actionTaken || 'Recorded by school welfare team.',
      });
    });

    complaints
      .filter((c) => Boolean(c.adminReply))
      .forEach((c) => {
        const sender =
          c.replyByRole === 'Teacher'
            ? `${c.replyByName || c.targetTeacherName || 'Teacher'} (Teacher)`
            : 'Admin Reply';
        items.push({
          id: `reply-${c.id}`,
          kind: 'reply',
          date: c.resolvedAt || c.createdAt,
          author: `${sender} · ${c.studentName}`,
          authorColor: 'text-emerald-700 dark:text-emerald-400',
          title: `Re: ${c.subject}`,
          body: c.adminReply || '',
        });
      });

    return items
      .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime())
      .slice(0, 8);
  }, [notifications, wardContext?.wardWelfare, complaints]);

  const unreadNoticesCount = useMemo(() => {
    const readSet = new Set(readNoticeIds);
    return noticeItems.filter((n) => !readSet.has(n.id)).length;
  }, [noticeItems, readNoticeIds]);

  const handleMarkAllNoticesRead = () => {
    const allIds = Array.from(new Set([...readNoticeIds, ...noticeItems.map((n) => n.id)]));
    setReadNoticeIds(allIds);
    try {
      window.localStorage.setItem(readStorageKey, JSON.stringify(allIds));
    } catch {
      // ignore storage quota
    }
  };

  const upcomingExams = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return [...exams]
      .filter((ex) => {
        if (!ex.startDate) return ex.status !== 'locked';
        return ex.startDate.slice(0, 10) >= todayIso || (ex.endDate && ex.endDate.slice(0, 10) >= todayIso);
      })
      .sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999'))
      .slice(0, 4);
  }, [exams]);

  // Financial Reports Table Rows
  const financialRows = useMemo(() => {
    const studentNameMap = new Map(
      scopedStudents.map((s) => [s.id, `${s.firstName} ${s.lastName}`])
    );
    const list: FinancialRowItem[] = [];

    invoices.forEach((inv) => {
      const label =
        inv.items?.map((i) => i.label).filter(Boolean).slice(0, 2).join(', ') || 'School Fee Bill';
      list.push({
        id: `inv-${inv.id}`,
        kind: 'invoice',
        refNo: inv.invoiceNumber,
        label,
        studentId: inv.studentId,
        studentName: studentNameMap.get(inv.studentId) || 'Ward',
        amount: Number(inv.balance > 0 ? inv.balance : inv.totalAmount || 0),
        status: inv.balance > 0 ? 'Due' : 'Paid',
        dateIso: inv.dueDate || inv.createdAt,
        invoice: inv,
      });
    });

    payments.forEach((pay) => {
      list.push({
        id: `pay-${pay.id}`,
        kind: 'payment',
        refNo: pay.reference,
        label: `Fee Payment (${pay.method})`,
        studentId: pay.studentId,
        studentName: studentNameMap.get(pay.studentId) || 'Ward',
        amount: Number(pay.amount || 0),
        status: pay.status === 'failed' || pay.status === 'reversed' ? 'Due' : 'Paid',
        dateIso: pay.paidAt,
        payment: pay,
        invoice: invoices.find((i) => i.id === pay.invoiceId),
      });
    });

    const query = finSearchRef.trim().toLowerCase();
    const dateQuery = finSearchDate.trim().toLowerCase();
    return list
      .filter((row) => {
        if (finFilterStatus !== 'all' && row.status !== finFilterStatus) return false;
        if (
          query &&
          !row.refNo.toLowerCase().includes(query) &&
          !row.label.toLowerCase().includes(query) &&
          !row.studentName.toLowerCase().includes(query)
        ) {
          return false;
        }
        if (
          dateQuery &&
          !String(row.dateIso || '').toLowerCase().includes(dateQuery) &&
          !formatDate(row.dateIso).toLowerCase().includes(dateQuery)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.dateIso || 0).getTime() - new Date(a.dateIso || 0).getTime());
  }, [scopedStudents, invoices, payments, finSearchRef, finSearchDate, finFilterStatus]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (Mockup Ward Profile Stack + Quick Academics/Books Snapshot) */}
        <div className="xl:col-span-5 space-y-5">
          {scopedStudents.map((ward, idx) => {
            const cls = classMap.get(ward.classId);
            const clsName = cls?.name || 'Assigned Class';
            const homeroomTeacher = getHomeroomTeacherForClass(ward.classId);
            const isSelected = ward.id === activeStudent.id;
            const wardMarks = latestPublishedExam
              ? marks.filter((m) => m.examId === latestPublishedExam.id && m.studentId === ward.id)
              : [];

            return (
              <Card
                key={ward.id}
                className={`overflow-hidden transition-all ${
                  isSelected
                    ? 'ring-2 ring-rose-500 dark:ring-rose-400 border-rose-500/40'
                    : 'hover:border-slate-300 dark:hover:border-white/20'
                }`}
              >
                <div
                  onClick={() => onSelectStudent(ward.id)}
                  className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-5 py-3 dark:border-white/10 dark:bg-[#150b14] cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <User className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                      My Ward {String(idx + 1).padStart(2, '0')}
                    </h3>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        <span>Active</span>
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectStudent(ward.id);
                      onNavigateTab('wards');
                    }}
                    className="text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400 cursor-pointer whitespace-nowrap"
                  >
                    Full Profile →
                  </button>
                </div>

                <div className="p-5 flex flex-col sm:flex-row gap-5">
                  {/* Avatar & 4 Crisp Action Buttons with Clear Captions */}
                  <div className="flex flex-col items-center sm:items-start gap-2 shrink-0">
                    {ward.photoUrl ? (
                      <img
                        src={ward.photoUrl}
                        alt={`${ward.firstName} ${ward.lastName}`}
                        referrerPolicy="no-referrer"
                        onClick={() => onSelectStudent(ward.id)}
                        className="h-32 w-32 rounded-xl object-cover border border-slate-200 dark:border-slate-700 cursor-pointer bg-slate-100"
                      />
                    ) : (
                      <div
                        onClick={() => onSelectStudent(ward.id)}
                        className={`flex h-32 w-32 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 font-display text-3xl font-bold cursor-pointer ${
                          idx % 2 === 0
                            ? 'bg-sky-50 text-[#0b3a75] dark:bg-sky-950/50 dark:text-sky-300'
                            : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        }`}
                      >
                        {getInitials(`${ward.firstName} ${ward.lastName}`)}
                      </div>
                    )}

                    <div className="grid grid-cols-4 gap-1.5 w-32">
                      <button
                        type="button"
                        title="View Report Card"
                        onClick={() => {
                          onSelectStudent(ward.id);
                          onOpenReportModal(ward.id, latestPublishedExam?.id, false);
                        }}
                        className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-rose-600 hover:text-white dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100 transition-colors cursor-pointer"
                      >
                        <Award className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Print Academic Report"
                        onClick={() => {
                          onSelectStudent(ward.id);
                          onOpenReportModal(ward.id, latestPublishedExam?.id, true);
                        }}
                        className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-rose-600 hover:text-white dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100 transition-colors cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Download Report PDF"
                        onClick={() => {
                          onSelectStudent(ward.id);
                          if (latestPublishedExam) {
                            downloadReportCardPdf({
                              school,
                              student: ward,
                              className: clsName,
                              exam: latestPublishedExam,
                              academicYearName: academicYears[0]?.name || 'Current Year',
                              termName: terms[0]?.name || 'Current Term',
                              marks: wardMarks,
                              subjects,
                              attendanceSummary: computeStudentAttendanceSummary(attendance, ward.id),
                              feeStructures: effectiveFeeStructures,
                              invoices,
                              payments,
                              classes,
                              currentTermId: latestPublishedExam.termId || terms[0]?.id || school.activeTermId,
                              currentAcademicYearId:
                                latestPublishedExam.academicYearId ||
                                academicYears[0]?.id ||
                                school.activeAcademicYearId,
                            });
                          } else {
                            onNavigateTab('academics');
                          }
                        }}
                        className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-rose-600 hover:text-white dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100 transition-colors cursor-pointer"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Message Class Teacher or Administrator"
                        onClick={() => {
                          onSelectStudent(ward.id);
                          if (onQuickMessage && homeroomTeacher) {
                            onQuickMessage(homeroomTeacher.id);
                          } else {
                            onNavigateTab('messages');
                          }
                        }}
                        className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-rose-600 hover:text-white dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100 transition-colors cursor-pointer"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 w-32 text-center text-[9px] font-medium text-slate-500">
                      <span>Report</span>
                      <span>Print</span>
                      <span>PDF</span>
                      <span>Chat</span>
                    </div>
                  </div>

                  {/* Structured Ward Details Table with Explanatory Icons */}
                  <div className="flex-1 min-w-0 text-xs">
                    <dl className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="flex items-center gap-1.5 text-slate-500">
                          <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Name</span>
                        </dt>
                        <dd className="font-semibold text-slate-950 dark:text-white text-right truncate">
                          {ward.firstName} {ward.lastName}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="flex items-center gap-1.5 text-slate-500">
                          <UserCheck className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Gender</span>
                        </dt>
                        <dd className="font-medium text-slate-800 dark:text-slate-200">{ward.gender}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="flex items-center gap-1.5 text-slate-500">
                          <Hash className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Student ID</span>
                        </dt>
                        <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {ward.studentIdCode}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="flex items-center gap-1.5 text-slate-500">
                          <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Admission Date</span>
                        </dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {ward.admissionDate ? formatDate(ward.admissionDate) : '—'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="flex items-center gap-1.5 text-slate-500">
                          <GraduationCap className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Class &amp; Section</span>
                        </dt>
                        <dd className="font-semibold text-slate-900 dark:text-white">
                          {clsName} ({ward.classArm || 'A'})
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="flex items-center gap-1.5 text-slate-500">
                          <Home className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Residency</span>
                        </dt>
                        <dd className="font-medium text-slate-800 dark:text-slate-200">{ward.boardingStatus}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="flex items-center gap-1.5 text-slate-500">
                          <BookOpen className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Class Teacher</span>
                        </dt>
                        <dd className="text-right min-w-0">
                          {homeroomTeacher ? (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectStudent(ward.id);
                                onNavigateTab('teachers');
                              }}
                              className="font-semibold text-rose-600 hover:underline dark:text-rose-400 cursor-pointer truncate max-w-[160px]"
                            >
                              {homeroomTeacher.fullName}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectStudent(ward.id);
                                onNavigateTab('teachers');
                              }}
                              className="text-slate-500 hover:underline cursor-pointer"
                            >
                              View Staff
                            </button>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </Card>
            );
          })}

          {/* 2x2 Colored Metric Tiles matching mockup bottom-left grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onNavigateTab('assignments')}
              className="flex items-center justify-between gap-3 rounded-lg bg-[#4e69a2] px-5 py-4 text-white shadow-xs hover:brightness-105 transition-all cursor-pointer text-left"
            >
              <div className="min-w-0">
                <Laptop className="h-5 w-5 mb-1.5 opacity-95" />
                <div className="text-xs font-semibold text-white leading-snug">
                  Online Class &amp; Tasks
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  Lessons &amp; homework
                </div>
              </div>
              <div className="flex items-center gap-3.5 shrink-0">
                <span className="h-10 w-px bg-white/30" aria-hidden="true" />
                <span className="font-display text-2xl font-bold tabular-nums">
                  {learningMaterials
                    .filter((m) => !m.classId || m.classId === activeStudent.classId)
                    .length.toLocaleString()}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('books')}
              className="flex items-center justify-between gap-3 rounded-lg bg-[#1da1f2] px-5 py-4 text-white shadow-xs hover:brightness-105 transition-all cursor-pointer text-left"
            >
              <div className="min-w-0">
                <BookMarked className="h-5 w-5 mb-1.5 opacity-95" />
                <div className="text-xs font-semibold text-white leading-snug">
                  Required Book List
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  Assigned textbooks
                </div>
              </div>
              <div className="flex items-center gap-3.5 shrink-0">
                <span className="h-10 w-px bg-white/30" aria-hidden="true" />
                <span className="font-display text-2xl font-bold tabular-nums">
                  {activeWardBooksCount.toLocaleString()}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('teachers')}
              className="flex items-center justify-between gap-3 rounded-lg bg-[#dd4b39] px-5 py-4 text-white shadow-xs hover:brightness-105 transition-all cursor-pointer text-left"
            >
              <div className="min-w-0">
                <UserCheck className="h-5 w-5 mb-1.5 opacity-95" />
                <div className="text-xs font-semibold text-white leading-snug">
                  Class Teachers
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  Subject &amp; homeroom staff
                </div>
              </div>
              <div className="flex items-center gap-3.5 shrink-0">
                <span className="h-10 w-px bg-white/30" aria-hidden="true" />
                <span className="font-display text-2xl font-bold tabular-nums">
                  {(wardContext?.wardTeachers || []).length.toLocaleString()}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                onQuickMessage ? onQuickMessage('admin') : onNavigateTab('messages')
              }
              className="flex items-center justify-between gap-3 rounded-lg bg-[#0277bd] px-5 py-4 text-white shadow-xs hover:brightness-105 transition-all cursor-pointer text-left"
            >
              <div className="min-w-0">
                <MessagesSquare className="h-5 w-5 mb-1.5 opacity-95" />
                <div className="text-xs font-semibold text-white leading-snug">
                  Messages &amp; Replies
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  Teacher &amp; admin inbox
                </div>
              </div>
              <div className="flex items-center gap-3.5 shrink-0">
                <span className="h-10 w-px bg-white/30" aria-hidden="true" />
                <span className="font-display text-2xl font-bold tabular-nums">
                  {complaints.length.toLocaleString()}
                </span>
              </div>
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN (2x2 Colored-Block KPIs + Academic Improvement Chart + Notice Board + Financial Reports Table) */}
        <div className="xl:col-span-7 space-y-6">
          {/* Top 2x2 Colored Icon-Block KPI Cards matching mockup */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onNavigateTab('financials')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-rose-400 transition-colors dark:border-white/10 dark:bg-[#190f18] cursor-pointer"
            >
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-[#ff3b30] text-white">
                <AlertCircle className="h-6 w-6" />
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">Balance</span>
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                  {formatMoney(totalDueFees, school.currency)}
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-rose-200/60 mt-0.5">
                  Due Fees ({unpaidInvoicesCount} unpaid bill{unpaidInvoicesCount === 1 ? '' : 's'})
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('assignments')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-emerald-400 transition-colors dark:border-white/10 dark:bg-[#190f18] cursor-pointer"
            >
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-[#6cc538] text-white">
                <ClipboardList className="h-6 w-6" />
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">Homework</span>
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {String(activeAssignments.length).padStart(2, '0')}
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-rose-200/60 mt-0.5">
                  Assignments &amp; Online Class
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('academics')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-sky-400 transition-colors dark:border-white/10 dark:bg-[#190f18] cursor-pointer"
            >
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-[#1e90ff] text-white">
                <GraduationCap className="h-6 w-6" />
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">Exams</span>
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {String(publishedExams.length).padStart(2, '0')}
                  {latestAvg !== null && (
                    <span className="ml-2 text-sm font-semibold text-rose-600 dark:text-rose-400">
                      ({latestAvg}%)
                    </span>
                  )}
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-rose-200/60 mt-0.5">
                  Results Published {latestAvg !== null ? '· Latest average' : ''}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('financials')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-cyan-400 transition-colors dark:border-white/10 dark:bg-[#190f18] cursor-pointer"
            >
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-[#17c3b2] text-white">
                <Receipt className="h-6 w-6" />
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">Receipts</span>
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                  {formatMoney(totalPaidFees, school.currency)}
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-rose-200/60 mt-0.5">
                  Total Fees Paid ({payments.length} receipt{payments.length === 1 ? '' : 's'})
                </div>
              </div>
            </button>
          </div>

          {/* Academic Improvement Chart Card */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                    Academic Progress &amp; Improvement · {activeStudent.firstName} {activeStudent.lastName}
                  </h3>
                  {improvementDelta !== null && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                        improvementDelta > 0
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                          : improvementDelta < 0
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {improvementDelta >= 0 ? (
                        <TrendingUp className="h-3 w-3" />
                      ) : (
                        <TrendingDown className="h-3 w-3" />
                      )}
                      {improvementDelta > 0 ? `+${improvementDelta}% Improving` : improvementDelta < 0 ? `${improvementDelta}% Dip` : 'Steady (0.0%)'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {chartView === 'trend'
                    ? 'Tracks term-by-term exam average to verify academic improvement'
                    : `Subject score breakdown for ${latestPublishedExam?.title || 'latest exam'}`}
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-[#120911]">
                <button
                  type="button"
                  onClick={() => setChartView('trend')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    chartView === 'trend'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#2a1728] dark:text-white'
                      : 'text-slate-600 dark:text-rose-200/60'
                  }`}
                >
                  Term Trend
                </button>
                <button
                  type="button"
                  onClick={() => setChartView('subjects')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    chartView === 'subjects'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#2a1728] dark:text-white'
                      : 'text-slate-600 dark:text-rose-200/60'
                  }`}
                >
                  By Subject
                </button>
              </div>
            </div>

            {examTrendData.length === 0 && subjectChartData.length === 0 ? (
              <div className="h-52 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-white/15 text-center px-4">
                <GraduationCap className="h-7 w-7 text-slate-400 mb-2" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  No published examination results available for {activeStudent.firstName} yet.
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Once teachers enter marks and the administrator publishes term results, improvement charts will appear here.
                </p>
              </div>
            ) : chartView === 'trend' ? (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={examTrendData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="parentAcademicArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ec4899" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#ec4899" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#9ca3af' }} unit="%" axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#190f18',
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: '12px',
                        color: '#fff',
                        fontSize: '12px',
                      }}
                      formatter={(val) => [`${Number(val ?? 0).toFixed(1)}%`, 'Overall Average']}
                      labelFormatter={(_label, payload) =>
                        String(payload?.[0]?.payload?.fullTitle || _label || '')
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="average"
                      stroke="#f472b6"
                      strokeWidth={2.5}
                      fill="url(#parentAcademicArea)"
                      dot={{ r: 4, fill: '#ec4899', strokeWidth: 2, stroke: '#ffffff' }}
                      activeDot={{ r: 6 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={subjectChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} vertical={false} />
                    <XAxis dataKey="subject" tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#9ca3af' }} unit="%" axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#190f18',
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: '12px',
                        color: '#fff',
                        fontSize: '12px',
                      }}
                      formatter={(val) => [`${Number(val ?? 0).toFixed(1)}%`, 'Score']}
                      labelFormatter={(_label, payload) =>
                        String(payload?.[0]?.payload?.fullSubject || _label || '')
                      }
                    />
                    <Bar dataKey="score" fill="#ec4899" radius={[6, 6, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* Upcoming Exams & Weekly Menu Quick Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-7 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-white/10">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-[#0b3a75] dark:text-sky-400" />
                  <h3 className="text-sm font-bold text-slate-950 dark:text-white">Upcoming Exams</h3>
                </div>
                <Button size="sm" variant="ghost" onClick={() => onNavigateTab('academics')}>
                  View Reports
                </Button>
              </div>
              {upcomingExams.length === 0 ? (
                <p className="py-5 text-center text-xs text-slate-500">
                  No scheduled exams yet. Exam dates will appear here once announced by the school.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {upcomingExams.map((ex) => {
                    const startMs = ex.startDate ? new Date(`${ex.startDate.slice(0, 10)}T00:00:00`).getTime() : NaN;
                    const diffDays = Number.isFinite(startMs)
                      ? Math.ceil((startMs - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
                      : null;
                    return (
                      <div key={ex.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {ex.title}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {ex.startDate ? formatDate(ex.startDate) : 'Date TBA'}
                            {ex.endDate ? ` – ${formatDate(ex.endDate)}` : ''}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-bold text-[#0b3a75] dark:text-amber-400">
                          {diffDays === null
                            ? ex.status
                            : diffDays <= 0
                              ? 'In progress'
                              : `In ${diffDays}d`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card className="lg:col-span-5 p-5 flex flex-col justify-between gap-3 bg-gradient-to-br from-amber-50/70 to-white dark:from-amber-950/25 dark:to-[#190f18]">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-400">
                  <Utensils className="h-4 w-4" />
                  <span>Canteen &amp; Daily Menu</span>
                </div>
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  {school.weeklyFeedingMenu?.title || 'Weekly Feeding Menu'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {school.weeklyFeedingMenu?.days?.some((d) => d.breakfast || d.lunch)
                    ? school.weeklyFeedingMenu?.effectiveWeek || 'View Monday–Friday breakfast, snack & lunch plans.'
                    : 'Check this week’s planned school meals and dietary notes.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => onNavigateTab('menu')}>
                  <Utensils className="h-3.5 w-3.5" /> View Weekly Menu
                </Button>
                <Button size="sm" variant="outline" onClick={() => onNavigateTab('settings')}>
                  <Settings className="h-3.5 w-3.5" /> Settings &amp; Help
                </Button>
              </div>
            </Card>
          </div>

          {/* Notice Board Card with Mark All Read */}
          <Card className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  Recent School Notifications
                </h3>
                {unreadNoticesCount > 0 && (
                  <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    {unreadNoticesCount} new
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {unreadNoticesCount > 0 && (
                  <Button size="sm" variant="outline" onClick={handleMarkAllNoticesRead}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Mark all read
                  </Button>
                )}
                {getHomeroomTeacherForClass(activeStudent.classId) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const ht = getHomeroomTeacherForClass(activeStudent.classId);
                      if (onQuickMessage && ht) onQuickMessage(ht.id);
                      else onNavigateTab('messages');
                    }}
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Message Teacher
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onQuickMessage ? onQuickMessage('admin') : onNavigateTab('messages')
                  }
                >
                  <MessagesSquare className="h-3.5 w-3.5" /> Message Admin
                </Button>
                {(() => {
                  const schoolWa = resolveSchoolWhatsAppHref(
                    school,
                    `Hello ${school.name}, I am the parent/guardian of ${activeStudent.firstName} ${activeStudent.lastName}.`
                  );
                  const parentGroupWa = resolveSchoolParentGroupHref(school);
                  return (
                    <>
                      {schoolWa && (
                        <WhatsAppButton
                          href={schoolWa}
                          label="School WhatsApp"
                          size="sm"
                          title={`Send a WhatsApp message to ${school.name}`}
                        />
                      )}
                      {parentGroupWa && (
                        <WhatsAppButton
                          href={parentGroupWa}
                          label="Parents Group"
                          size="sm"
                          variant="soft"
                          title={`Join ${school.name} Parents' WhatsApp Group`}
                        />
                      )}
                    </>
                  );
                })()}
              </div>
            </div>

            {noticeItems.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No notifications yet. School announcements, welfare updates, and replies will appear here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto pr-1">
                {noticeItems.map((item) => {
                  const isUnread = !readNoticeIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`py-3 space-y-1 text-xs ${isUnread ? 'bg-sky-50/50 -mx-2 px-2 rounded-lg dark:bg-sky-950/20' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                        <span className="flex items-center gap-1.5">
                          <Calendar className="h-3 w-3 shrink-0" />
                          <span>{item.date ? formatDate(item.date) : 'Recent'}</span>
                        </span>
                        {isUnread && (
                          <span className="font-sans text-[10px] font-bold text-sky-700 dark:text-sky-400">
                            Unread
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.kind === 'welfare' ? (
                          <HeartPulse className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        ) : item.kind === 'reply' ? (
                          <MessageSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Megaphone className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        )}
                        <span className={`font-semibold ${item.authorColor}`}>{item.author}</span>
                        <span className="font-semibold text-slate-900 dark:text-white">· {item.title}</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed pl-5">{item.body}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Financial Reports Table (Searchable Invoices & Receipts matching mockup) */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  Financial Reports (Invoices &amp; Receipts)
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    className="h-8 w-36 rounded-full pl-8 text-xs"
                    placeholder="Search by ID ..."
                    value={finSearchRef}
                    onChange={(e) => setFinSearchRef(e.target.value)}
                  />
                </div>
                <Input
                  className="h-8 w-32 rounded-full text-xs"
                  placeholder="Search by Date ..."
                  value={finSearchDate}
                  onChange={(e) => setFinSearchDate(e.target.value)}
                />
                <Select
                  className="h-8 w-24 text-xs"
                  value={finFilterStatus}
                  onChange={(e) => setFinFilterStatus(e.target.value as 'all' | 'Paid' | 'Due')}
                >
                  <option value="all">All</option>
                  <option value="Due">Due</option>
                  <option value="Paid">Paid</option>
                </Select>
                <button
                  type="button"
                  onClick={() => onNavigateTab('financials')}
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-rose-600 px-3.5 text-[11px] font-bold uppercase tracking-wide text-white hover:bg-rose-500 cursor-pointer whitespace-nowrap"
                >
                  Full Ledger
                </button>
              </div>
            </div>

            {financialRows.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No fee invoices or payment receipts match your search.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-64">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-rose-200/55">
                      <th className="py-2 pr-3">ID No</th>
                      <th className="py-2 pr-3">Description</th>
                      <th className="py-2 pr-3">Ward</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 text-right">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {financialRows.slice(0, 12).map((row) => {
                      const stu = scopedStudents.find((s) => s.id === row.studentId) || activeStudent;
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.03]">
                          <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {row.refNo}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[175px]">
                            <span className="inline-flex items-center gap-1.5 truncate max-w-full">
                              {row.kind === 'payment' ? (
                                <Receipt className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                              )}
                              <span className="truncate">{row.label}</span>
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.studentName}
                          </td>
                          <td className="py-2.5 pr-3 font-mono font-semibold tabular-nums whitespace-nowrap">
                            {formatMoney(row.amount, school.currency)}
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white ${
                                row.status === 'Paid'
                                  ? 'bg-[#6cc538]'
                                  : 'bg-[#ff3b30]'
                              }`}
                            >
                              {row.status === 'Paid' ? (
                                <CheckCircle2 className="h-3 w-3 shrink-0" />
                              ) : (
                                <AlertCircle className="h-3 w-3 shrink-0" />
                              )}
                              <span>{row.status}</span>
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {row.dateIso ? formatDate(row.dateIso) : '—'}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                            {row.kind === 'invoice' && row.invoice ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                title="Download Invoice PDF"
                                onClick={() => downloadInvoicePdf(school, row.invoice!, stu)}
                              >
                                <FileDown className="h-3.5 w-3.5" />
                              </Button>
                            ) : row.payment ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  title="Open Official Receipt"
                                  onClick={() =>
                                    setPreviewReceiptTarget({
                                      payment: row.payment!,
                                      invoice: row.invoice,
                                      student: stu,
                                    })
                                  }
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  title="Download Receipt PDF"
                                  onClick={() => downloadReceiptPdf(school, row.payment!, row.invoice, stu)}
                                >
                                  <FileDown className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>

      <ReceiptPreviewModal
        open={Boolean(previewReceiptTarget)}
        onClose={() => setPreviewReceiptTarget(null)}
        school={school}
        payment={previewReceiptTarget?.payment || null}
        invoice={previewReceiptTarget?.invoice}
        student={previewReceiptTarget?.student}
      />
    </div>
  );
};
