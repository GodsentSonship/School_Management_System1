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
  Bell,
  BookMarked,
  BookOpen,
  ClipboardList,
  Coins,
  CreditCard,
  Eye,
  FileDown,
  GraduationCap,
  MessageSquare,
  Printer,
  Search,
  TrendingDown,
  TrendingUp,
  UserCheck,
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
  ParentWardTeacherInfo,
  PaymentRecord,
  School,
  Student,
  StudentMark,
  Subject,
  Term,
} from '../../types/edugap';
import { downloadInvoicePdf, downloadReceiptPdf, downloadReportCardPdf } from '../../lib/pdfService';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { formatDate, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card, Input, Select } from '../ui/Primitives';

export type ParentPortalTab =
  | 'overview'
  | 'wards'
  | 'teachers'
  | 'academics'
  | 'assignments'
  | 'books'
  | 'financials'
  | 'messages';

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
  isStrictScoped,
  onSelectStudent,
  onOpenReportModal,
  onNavigateTab,
  onQuickMessage,
}) => {
  const [chartView, setChartView] = useState<'trend' | 'subjects'>('trend');
  const [finSearchRef, setFinSearchRef] = useState('');
  const [finFilterStatus, setFinFilterStatus] = useState<'all' | 'Paid' | 'Due'>('all');

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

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

  // KPI computations across parent's linked wards
  const totalDueFees = useMemo(
    () => invoices.reduce((sum, inv) => sum + Math.max(0, Number(inv.balance || 0)), 0),
    [invoices]
  );
  const unpaidInvoicesCount = useMemo(
    () => invoices.filter((inv) => Number(inv.balance || 0) > 0).length,
    [invoices]
  );
  const totalPaidFees = useMemo(
    () =>
      payments
        .filter((p) => p.status !== 'failed' && p.status !== 'reversed')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0) ||
      invoices.reduce((sum, inv) => sum + Number(inv.paidAmount || 0), 0),
    [payments, invoices]
  );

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
      date: string;
      author: string;
      authorColor: string;
      title: string;
      body: string;
    }[] = [];

    notifications.forEach((n) => {
      items.push({
        id: `notif-${n.id}`,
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
    return list
      .filter((row) => {
        if (finFilterStatus !== 'all' && row.status !== finFilterStatus) return false;
        if (!query) return true;
        return (
          row.refNo.toLowerCase().includes(query) ||
          row.label.toLowerCase().includes(query) ||
          row.studentName.toLowerCase().includes(query)
        );
      })
      .sort((a, b) => new Date(b.dateIso || 0).getTime() - new Date(a.dateIso || 0).getTime());
  }, [scopedStudents, invoices, payments, finSearchRef, finFilterStatus]);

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
                    ? 'ring-2 ring-[#0b3a75] dark:ring-amber-400 border-[#0b3a75]/40'
                    : 'hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div
                  onClick={() => onSelectStudent(ward.id)}
                  className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/80 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                      My Ward {String(idx + 1).padStart(2, '0')}
                    </h3>
                    {isSelected && (
                      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        · Active View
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
                    className="text-xs font-semibold text-[#0b3a75] hover:underline dark:text-sky-400 cursor-pointer whitespace-nowrap"
                  >
                    Full Profile →
                  </button>
                </div>

                <div className="p-5 flex flex-col sm:flex-row gap-5">
                  {/* Avatar & 4 Crisp Action Buttons matching mockup */}
                  <div className="flex flex-col items-center sm:items-start gap-3 shrink-0">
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
                        className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-[#0b3a75] hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Print Academic Report"
                        onClick={() => {
                          onSelectStudent(ward.id);
                          onOpenReportModal(ward.id, latestPublishedExam?.id, true);
                        }}
                        className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-[#0b3a75] hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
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
                            });
                          } else {
                            onNavigateTab('academics');
                          }
                        }}
                        className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-[#0b3a75] hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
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
                        className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-amber-600 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Structured Ward Details Table */}
                  <div className="flex-1 min-w-0 text-xs">
                    <dl className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="text-slate-500">Name</dt>
                        <dd className="font-semibold text-slate-950 dark:text-white text-right truncate">
                          {ward.firstName} {ward.lastName}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="text-slate-500">Gender</dt>
                        <dd className="font-medium text-slate-800 dark:text-slate-200">{ward.gender}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="text-slate-500">Student ID</dt>
                        <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {ward.studentIdCode}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="text-slate-500">Admission Date</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {ward.admissionDate ? formatDate(ward.admissionDate) : '—'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="text-slate-500">Class &amp; Section</dt>
                        <dd className="font-semibold text-slate-900 dark:text-white">
                          {clsName} ({ward.classArm || 'A'})
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="text-slate-500">Residency</dt>
                        <dd className="font-medium text-slate-800 dark:text-slate-200">{ward.boardingStatus}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="text-slate-500">Class Teacher</dt>
                        <dd className="text-right min-w-0">
                          {homeroomTeacher ? (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectStudent(ward.id);
                                onNavigateTab('teachers');
                              }}
                              className="font-semibold text-[#0b3a75] hover:underline dark:text-sky-400 cursor-pointer truncate max-w-[160px]"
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

          {/* Learning & Book Readiness Summary Card (replaces mockup dummy social boxes with real school actions) */}
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BookMarked className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <span>Ward Learning &amp; Preparation</span>
              </h3>
              <span className="text-[11px] font-medium text-slate-500">
                {activeStudent.firstName} {activeStudent.lastName}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onNavigateTab('assignments')}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left hover:border-emerald-500 hover:bg-emerald-50/50 dark:border-slate-800 dark:bg-slate-800/40 transition-colors cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                  <ClipboardList className="h-4 w-4" />
                  <span className="font-mono text-lg font-bold tabular-nums">
                    {learningMaterials.filter((m) => !m.classId || m.classId === activeStudent.classId).length}
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Assignments &amp; Online Class
                </div>
                <div className="text-[11px] text-slate-500">Homework, online rooms &amp; PDFs</div>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('books')}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left hover:border-sky-500 hover:bg-sky-50/50 dark:border-slate-800 dark:bg-slate-800/40 transition-colors cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between text-sky-700 dark:text-sky-400">
                  <BookOpen className="h-4 w-4" />
                  <span className="font-mono text-lg font-bold tabular-nums">{activeWardBooksCount}</span>
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Required Book List
                </div>
                <div className="text-[11px] text-slate-500">School textbooks for term</div>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('teachers')}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left hover:border-indigo-500 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-800/40 transition-colors cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-400">
                  <UserCheck className="h-4 w-4" />
                  <span className="font-mono text-lg font-bold tabular-nums">
                    {(wardContext?.wardTeachers || []).length}
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Class &amp; Subject Teachers
                </div>
                <div className="text-[11px] text-slate-500">View &amp; message educators</div>
              </button>

              <button
                type="button"
                onClick={() =>
                  onQuickMessage ? onQuickMessage('admin') : onNavigateTab('messages')
                }
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left hover:border-amber-500 hover:bg-amber-50/50 dark:border-slate-800 dark:bg-slate-800/40 transition-colors cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between text-amber-700 dark:text-amber-400">
                  <MessageSquare className="h-4 w-4" />
                  <span className="font-mono text-lg font-bold tabular-nums">{complaints.length}</span>
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Message Teacher / Admin
                </div>
                <div className="text-[11px] text-slate-500">Direct messages &amp; replies</div>
              </button>
            </div>
          </Card>
        </div>

        {/* RIGHT COLUMN (2x2 Colored-Block KPIs + Academic Improvement Chart + Notice Board + Financial Reports Table) */}
        <div className="xl:col-span-7 space-y-6">
          {/* Top 2x2 Colored Icon-Block KPI Cards matching mockup */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onNavigateTab('financials')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-rose-300 transition-colors dark:border-slate-800 dark:bg-slate-900 cursor-pointer"
            >
              <div className="flex w-24 shrink-0 items-center justify-center bg-[#ef4444] text-white">
                <Coins className="h-7 w-7" />
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                  {formatMoney(totalDueFees, school.currency)}
                </div>
                <div className="text-xs font-medium text-slate-500 mt-0.5">
                  Due Fees ({unpaidInvoicesCount} unpaid)
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('assignments')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-emerald-300 transition-colors dark:border-slate-800 dark:bg-slate-900 cursor-pointer"
            >
              <div className="flex w-24 shrink-0 items-center justify-center bg-[#22c55e] text-white">
                <ClipboardList className="h-7 w-7" />
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {String(activeAssignments.length).padStart(2, '0')}
                </div>
                <div className="text-xs font-medium text-slate-500 mt-0.5">
                  Assignments &amp; Online Class
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('academics')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-sky-300 transition-colors dark:border-slate-800 dark:bg-slate-900 cursor-pointer"
            >
              <div className="flex w-24 shrink-0 items-center justify-center bg-[#0ea5e9] text-white">
                <GraduationCap className="h-7 w-7" />
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {String(publishedExams.length).padStart(2, '0')}
                  {latestAvg !== null && (
                    <span className="ml-2 text-sm font-semibold text-sky-700 dark:text-sky-400">
                      ({latestAvg}%)
                    </span>
                  )}
                </div>
                <div className="text-xs font-medium text-slate-500 mt-0.5">
                  Results Published
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('financials')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-cyan-300 transition-colors dark:border-slate-800 dark:bg-slate-900 cursor-pointer"
            >
              <div className="flex w-24 shrink-0 items-center justify-center bg-[#06b6d4] text-white">
                <CreditCard className="h-7 w-7" />
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white truncate">
                  {formatMoney(totalPaidFees, school.currency)}
                </div>
                <div className="text-xs font-medium text-slate-500 mt-0.5">
                  Total Fees Paid
                </div>
              </div>
            </button>
          </div>

          {/* Academic Improvement Chart Card */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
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

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setChartView('trend')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    chartView === 'trend'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Term Trend
                </button>
                <button
                  type="button"
                  onClick={() => setChartView('subjects')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    chartView === 'subjects'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  By Subject
                </button>
              </div>
            </div>

            {examTrendData.length === 0 && subjectChartData.length === 0 ? (
              <div className="h-52 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center px-4">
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
                        <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                    <Tooltip
                      formatter={(val) => [`${Number(val ?? 0).toFixed(1)}%`, 'Overall Average']}
                      labelFormatter={(_label, payload) =>
                        String(payload?.[0]?.payload?.fullTitle || _label || '')
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="average"
                      stroke="#0284c7"
                      strokeWidth={2.5}
                      fill="url(#parentAcademicArea)"
                      dot={{ r: 4, fill: '#0284c7', strokeWidth: 2, stroke: '#ffffff' }}
                      activeDot={{ r: 6 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={subjectChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                    <Tooltip
                      formatter={(val) => [`${Number(val ?? 0).toFixed(1)}%`, 'Score']}
                      labelFormatter={(_label, payload) =>
                        String(payload?.[0]?.payload?.fullSubject || _label || '')
                      }
                    />
                    <Bar dataKey="score" fill="#0b3a75" radius={[6, 6, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* Notice Board Card matching mockup */}
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">Notice Board</h3>
              </div>
              <div className="flex items-center gap-2">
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
                    Message Teacher
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onQuickMessage ? onQuickMessage('admin') : onNavigateTab('messages')
                  }
                >
                  Message Admin
                </Button>
              </div>
            </div>

            {noticeItems.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No school notices, welfare updates, or admin replies posted yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto pr-1">
                {noticeItems.map((item) => (
                  <div key={item.id} className="py-3 space-y-1 text-xs">
                    <div className="text-[11px] font-mono text-slate-400">
                      {item.date ? formatDate(item.date) : 'Recent'}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-semibold ${item.authorColor}`}>{item.author}</span>
                      <span className="font-semibold text-slate-900 dark:text-white">· {item.title}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{item.body}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Financial Reports Table (Searchable Invoices & Receipts matching mockup) */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                Financial Reports (Invoices &amp; Receipts)
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    className="h-8 w-44 pl-8 text-xs"
                    placeholder="Search ID or fee..."
                    value={finSearchRef}
                    onChange={(e) => setFinSearchRef(e.target.value)}
                  />
                </div>
                <Select
                  className="h-8 w-28 text-xs"
                  value={finFilterStatus}
                  onChange={(e) => setFinFilterStatus(e.target.value as 'all' | 'Paid' | 'Due')}
                >
                  <option value="all">All Status</option>
                  <option value="Due">Due</option>
                  <option value="Paid">Paid</option>
                </Select>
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
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-3">ID No</th>
                      <th className="py-2 pr-3">Description</th>
                      <th className="py-2 pr-3">Ward</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 text-right">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {financialRows.slice(0, 12).map((row) => {
                      const stu = scopedStudents.find((s) => s.id === row.studentId) || activeStudent;
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {row.refNo}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[160px] truncate">
                            {row.label}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.studentName}
                          </td>
                          <td className="py-2.5 pr-3 font-mono font-semibold tabular-nums whitespace-nowrap">
                            {formatMoney(row.amount, school.currency)}
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                                row.status === 'Paid'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {row.dateIso ? formatDate(row.dateIso) : '—'}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            {row.kind === 'invoice' && row.invoice ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => downloadInvoicePdf(school, row.invoice!, stu)}
                              >
                                <FileDown className="h-3.5 w-3.5" />
                              </Button>
                            ) : row.payment ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => downloadReceiptPdf(school, row.payment!, row.invoice, stu)}
                              >
                                <FileDown className="h-3.5 w-3.5" />
                              </Button>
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
    </div>
  );
};
