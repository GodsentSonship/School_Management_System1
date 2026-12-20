import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  BookMarked,
  BookOpen,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileDown,
  GraduationCap,
  Hash,
  Home,
  IdCard,
  Laptop,
  Printer,
  Search,
  User,
  UserCog,
  Users,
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
  PaymentRecord,
  School,
  Student,
  StudentMark,
  Subject,
  Term,
  TimetableSlot,
} from '../../types/edugap';
import type { OfflineSavedLesson } from '../../lib/offlineLessons';
import { downloadReportCardPdf } from '../../lib/pdfService';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { formatDate, getInitials } from '../../lib/utils';
import { Button, Card, Input, Select } from '../ui/Primitives';

export type StudentPortalTab = 'overview' | 'learning' | 'reopening' | 'profile';

interface StudentDashboardOverviewProps {
  school: School;
  student: Student;
  scopedStudents: Student[];
  isStrictScoped: boolean;
  classRoom?: ClassRoom;
  classes?: ClassRoom[];
  subjects: Subject[];
  publishedExam?: Exam;
  stuMarks: StudentMark[];
  stuAttendance: AttendanceRecord[];
  stuTimetable: TimetableSlot[];
  stuMaterials: LearningMaterial[];
  offlineLessons: OfflineSavedLesson[];
  notifications: AppNotification[];
  requiredBooksCount: number;
  academicYears: AcademicYear[];
  terms: Term[];
  feeStructures: FeeStructure[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  onSelectStudent: (studentId: string) => void;
  onNavigateTab: (tab: StudentPortalTab) => void;
  onOpenReportModal: (studentId: string, examId?: string) => void;
  onOpenIdCard: (student: Student) => void;
}

export const StudentDashboardOverview: React.FC<StudentDashboardOverviewProps> = ({
  school,
  student,
  scopedStudents,
  isStrictScoped,
  classRoom,
  classes,
  subjects,
  publishedExam,
  stuMarks,
  stuAttendance,
  stuTimetable,
  stuMaterials,
  offlineLessons,
  notifications,
  requiredBooksCount,
  academicYears,
  terms,
  feeStructures,
  invoices,
  payments,
  onSelectStudent,
  onNavigateTab,
  onOpenReportModal,
  onOpenIdCard,
}) => {
  const [tableSearch, setTableSearch] = useState('');
  const [tableFilter, setTableFilter] = useState<'all' | 'results' | 'timetable'>('all');

  const clsName = classRoom?.name || 'Assigned Class';
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const presentCount = stuAttendance.filter((a) => a.status === 'present').length;
  const attendancePct =
    stuAttendance.length > 0 ? Math.round((presentCount / stuAttendance.length) * 100) : 100;

  const averageScore = useMemo(() => {
    if (stuMarks.length === 0) return null;
    const total = stuMarks.reduce((sum, m) => sum + Number(m.totalScore || 0), 0);
    return Number((total / stuMarks.length).toFixed(1));
  }, [stuMarks]);

  const assignmentsList = useMemo(
    () =>
      stuMaterials.filter(
        (m) => m.type === 'Assignment' || m.type === 'Online Quiz'
      ),
    [stuMaterials]
  );

  const pendingAssignmentsCount = useMemo(
    () =>
      assignmentsList.filter((m) => {
        const sub = m.submissions?.find((s) => s.studentId === student.id);
        return !sub || sub.status !== 'graded';
      }).length,
    [assignmentsList, student.id]
  );

  const isAlreadyRegistered = Boolean(student.reopeningRegistration?.registeredAt);
  const todayUtc = new Date().toISOString().slice(0, 10);
  const reopeningClosedByAdmin = school.reopeningRegistrationEnabled === false;
  const reopeningDeadlinePassed = Boolean(
    school.reopeningRegistrationDeadline && todayUtc > school.reopeningRegistrationDeadline
  );

  // Notice Board items for Student
  const noticeItems = useMemo(() => {
    const items: {
      id: string;
      kind: 'reopening' | 'material' | 'notice';
      date: string;
      author: string;
      authorCls: string;
      title: string;
      body: string;
      tab: StudentPortalTab;
    }[] = [];

    items.push({
      id: 'reopen-status',
      kind: 'reopening',
      date: school.reopeningDate || todayUtc,
      author: 'School Administration',
      authorCls: isAlreadyRegistered
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-amber-700 dark:text-amber-400',
      title: `${school.reopeningTermLabel || 'Reopening Registration'} · ${
        isAlreadyRegistered
          ? 'Return Confirmed'
          : reopeningClosedByAdmin
            ? 'Closed'
            : reopeningDeadlinePassed
              ? 'Deadline Passed'
              : 'Action Required'
      }`,
      body: school.reopeningDate
        ? `School reopens on ${formatDate(school.reopeningDate)}. Click to view or confirm your return registration.`
        : 'Confirm your return registration for the upcoming academic term.',
      tab: 'reopening',
    });

    stuMaterials.slice(0, 4).forEach((m) => {
      items.push({
        id: `mat-${m.id}`,
        kind: 'material',
        date: m.createdAt,
        author: `${m.type} · ${subjectMap.get(m.subjectId)?.name || clsName}`,
        authorCls: 'text-sky-700 dark:text-sky-400',
        title: m.title,
        body: m.description || 'Shared by your class teacher in Online Class & Learning Materials.',
        tab: 'learning',
      });
    });

    notifications.slice(0, 4).forEach((n) => {
      items.push({
        id: `notif-${n.id}`,
        kind: 'notice',
        date: n.createdAt,
        author: n.category || 'School Notice',
        authorCls: 'text-purple-700 dark:text-purple-400',
        title: n.title,
        body: n.body,
        tab: 'overview',
      });
    });

    return items.slice(0, 8);
  }, [
    school.reopeningDate,
    school.reopeningTermLabel,
    todayUtc,
    isAlreadyRegistered,
    reopeningClosedByAdmin,
    reopeningDeadlinePassed,
    stuMaterials,
    notifications,
    subjectMap,
    clsName,
  ]);

  // Unified Table: Exam Results & Weekly Class Timetable
  const tableRows = useMemo(() => {
    const list: {
      id: string;
      refCode: string;
      title: string;
      metric: string;
      status: 'Graded' | 'Scheduled' | 'Needs Work';
      detail: string;
      dateOrDay: string;
      kind: 'results' | 'timetable';
    }[] = [];

    stuMarks.forEach((m) => {
      const sub = subjectMap.get(m.subjectId);
      const score = Number(m.totalScore || 0);
      list.push({
        id: `mk-${m.id}`,
        refCode: sub?.code || 'SUB',
        title: sub?.name || m.subjectId,
        metric: `${score.toFixed(1)}% (${m.grade})`,
        status: score >= 50 ? 'Graded' : 'Needs Work',
        detail: m.remark || publishedExam?.title || 'Published Result',
        dateOrDay: publishedExam?.startDate ? formatDate(publishedExam.startDate) : 'Published',
        kind: 'results',
      });
    });

    stuTimetable.forEach((slot) => {
      const sub = subjectMap.get(slot.subjectId);
      list.push({
        id: `tt-${slot.id}`,
        refCode: sub?.code || 'CLS',
        title: sub?.name || 'Class Lesson',
        metric: `${slot.startTime} - ${slot.endTime}`,
        status: 'Scheduled',
        detail: `${clsName} (${slot.arm || classRoom?.arms?.[0] || 'A'})`,
        dateOrDay: slot.day,
        kind: 'timetable',
      });
    });

    const q = tableSearch.trim().toLowerCase();
    return list.filter((row) => {
      if (tableFilter !== 'all' && row.kind !== tableFilter) return false;
      if (!q) return true;
      return (
        row.refCode.toLowerCase().includes(q) ||
        row.title.toLowerCase().includes(q) ||
        row.dateOrDay.toLowerCase().includes(q) ||
        row.detail.toLowerCase().includes(q)
      );
    });
  }, [stuMarks, stuTimetable, subjectMap, publishedExam, clsName, classRoom?.arms, tableSearch, tableFilter]);

  return (
    <div className="space-y-6">
      {!isStrictScoped && scopedStudents.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Previewing Student Account:
          </span>
          <Select
            className="w-60 h-9 text-xs"
            value={student.id}
            onChange={(e) => onSelectStudent(e.target.value)}
          >
            {scopedStudents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.firstName} {s.lastName} ({s.studentIdCode})
              </option>
            ))}
          </Select>
        </div>
      )}

      {/* AKKHOR TWO-COLUMN LAYOUT */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Student Profile Card + 2x2 Colored Metric Tiles */}
        <div className="xl:col-span-5 space-y-6">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-5 py-3 dark:border-white/10 dark:bg-[#150b14]">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  My Student Profile
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('profile')}
                className="text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400 cursor-pointer whitespace-nowrap"
              >
                Edit Profile →
              </button>
            </div>

            <div className="p-5 flex flex-col sm:flex-row gap-5">
              <div className="flex flex-col items-center sm:items-start gap-2 shrink-0">
                {student.photoUrl ? (
                  <img
                    src={student.photoUrl}
                    alt={`${student.firstName} ${student.lastName}`}
                    referrerPolicy="no-referrer"
                    className="h-32 w-32 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-slate-100"
                  />
                ) : (
                  <div className="flex h-32 w-32 items-center justify-center rounded-xl border border-slate-200 bg-rose-50 font-display text-3xl font-bold text-rose-700 dark:border-white/10 dark:bg-rose-950/40 dark:text-rose-300">
                    {getInitials(`${student.firstName} ${student.lastName}`)}
                  </div>
                )}

                <div className="grid grid-cols-4 gap-1.5 w-32">
                  <button
                    type="button"
                    title="View Report Card"
                    onClick={() => onOpenReportModal(student.id, publishedExam?.id)}
                    className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-rose-600 hover:text-white dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100 transition-colors cursor-pointer"
                  >
                    <Award className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Printable ID Card"
                    onClick={() => onOpenIdCard(student)}
                    className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-rose-600 hover:text-white dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100 transition-colors cursor-pointer"
                  >
                    <IdCard className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Download Report Card PDF"
                    onClick={() => {
                      if (publishedExam) {
                        downloadReportCardPdf({
                          school,
                          student,
                          className: clsName,
                          exam: publishedExam,
                          academicYearName: academicYears[0]?.name || 'Current Year',
                          termName: terms[0]?.name || 'Current Term',
                          marks: stuMarks,
                          subjects,
                          attendanceSummary: computeStudentAttendanceSummary(stuAttendance, student.id),
                          feeStructures,
                          invoices,
                          payments,
                          classes: classes || (classRoom ? [classRoom] : undefined),
                          currentTermId: publishedExam.termId || terms[0]?.id || school.activeTermId,
                          currentAcademicYearId:
                            publishedExam.academicYearId ||
                            academicYears[0]?.id ||
                            school.activeAcademicYearId,
                        });
                      } else {
                        onOpenReportModal(student.id, undefined);
                      }
                    }}
                    className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-rose-600 hover:text-white dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100 transition-colors cursor-pointer"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Edit Student Profile"
                    onClick={() => onNavigateTab('profile')}
                    className="flex h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-rose-600 hover:text-white dark:border-white/10 dark:bg-white/[0.04] dark:text-rose-100 transition-colors cursor-pointer"
                  >
                    <UserCog className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5 w-32 text-center text-[9px] font-medium text-slate-500">
                  <span>Report</span>
                  <span>ID Card</span>
                  <span>PDF</span>
                  <span>Profile</span>
                </div>
              </div>

              <div className="flex-1 min-w-0 text-xs">
                <dl className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="flex items-center gap-1.5 text-slate-500">
                      <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Name</span>
                    </dt>
                    <dd className="font-semibold text-slate-950 dark:text-white text-right truncate">
                      {student.firstName} {student.lastName}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="flex items-center gap-1.5 text-slate-500">
                      <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Gender</span>
                    </dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200">{student.gender}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="flex items-center gap-1.5 text-slate-500">
                      <Hash className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Student ID</span>
                    </dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {student.studentIdCode}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="flex items-center gap-1.5 text-slate-500">
                      <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Admission Date</span>
                    </dt>
                    <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {student.admissionDate ? formatDate(student.admissionDate) : '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="flex items-center gap-1.5 text-slate-500">
                      <GraduationCap className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Class &amp; Section</span>
                    </dt>
                    <dd className="font-semibold text-slate-900 dark:text-white">
                      {clsName} ({student.classArm || 'A'})
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="flex items-center gap-1.5 text-slate-500">
                      <Home className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Residency</span>
                    </dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200">{student.boardingStatus}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="flex items-center gap-1.5 text-slate-500">
                      <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Guardian</span>
                    </dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[160px]">
                      {student.guardianName}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </Card>

          {/* 2x2 Colored Action/Metric Tiles matching mockup */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onNavigateTab('learning')}
              className="flex items-center justify-between gap-3 rounded-lg bg-[#4e69a2] px-5 py-4 text-white shadow-xs hover:brightness-105 transition-all cursor-pointer text-left"
            >
              <div className="min-w-0">
                <Laptop className="h-5 w-5 mb-1.5 opacity-95" />
                <div className="text-xs font-semibold text-white leading-snug">
                  Online Class &amp; Notes
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  Slides &amp; live lessons
                </div>
              </div>
              <div className="flex items-center gap-3.5 shrink-0">
                <span className="h-10 w-px bg-white/30" aria-hidden="true" />
                <span className="font-display text-2xl font-bold tabular-nums">
                  {stuMaterials.length.toLocaleString()}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('learning')}
              className="flex items-center justify-between gap-3 rounded-lg bg-[#1da1f2] px-5 py-4 text-white shadow-xs hover:brightness-105 transition-all cursor-pointer text-left"
            >
              <div className="min-w-0">
                <ClipboardList className="h-5 w-5 mb-1.5 opacity-95" />
                <div className="text-xs font-semibold text-white leading-snug">
                  Assignments &amp; Quizzes
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  Submit &amp; view scores
                </div>
              </div>
              <div className="flex items-center gap-3.5 shrink-0">
                <span className="h-10 w-px bg-white/30" aria-hidden="true" />
                <span className="font-display text-2xl font-bold tabular-nums">
                  {assignmentsList.length.toLocaleString()}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('learning')}
              className="flex items-center justify-between gap-3 rounded-lg bg-[#dd4b39] px-5 py-4 text-white shadow-xs hover:brightness-105 transition-all cursor-pointer text-left"
            >
              <div className="min-w-0">
                <BookMarked className="h-5 w-5 mb-1.5 opacity-95" />
                <div className="text-xs font-semibold text-white leading-snug">
                  Required Class Books
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  Textbooks for {clsName}
                </div>
              </div>
              <div className="flex items-center gap-3.5 shrink-0">
                <span className="h-10 w-px bg-white/30" aria-hidden="true" />
                <span className="font-display text-2xl font-bold tabular-nums">
                  {requiredBooksCount.toLocaleString()}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('reopening')}
              className="flex items-center justify-between gap-3 rounded-lg bg-[#0277bd] px-5 py-4 text-white shadow-xs hover:brightness-105 transition-all cursor-pointer text-left"
            >
              <div className="min-w-0">
                <CalendarCheck className="h-5 w-5 mb-1.5 opacity-95" />
                <div className="text-xs font-semibold text-white leading-snug">
                  Days Present
                </div>
                <div className="text-[11px] text-white/80 mt-0.5 truncate">
                  Verified roll call
                </div>
              </div>
              <div className="flex items-center gap-3.5 shrink-0">
                <span className="h-10 w-px bg-white/30" aria-hidden="true" />
                <span className="font-display text-2xl font-bold tabular-nums">
                  {presentCount.toLocaleString()}
                </span>
              </div>
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN: 2x2 Colored Icon-Block KPIs + Notice Board + Searchable Results & Timetable */}
        <div className="xl:col-span-7 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onNavigateTab('learning')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-rose-400 transition-colors dark:border-white/10 dark:bg-[#190f18] cursor-pointer"
            >
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-[#ff3b30] text-white">
                <ClipboardList className="h-6 w-6" />
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">To Do</span>
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {String(pendingAssignmentsCount).padStart(2, '0')}
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-rose-200/60 mt-0.5">
                  Active Assignments (awaiting grade or submission)
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('reopening')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-emerald-400 transition-colors dark:border-white/10 dark:bg-[#190f18] cursor-pointer"
            >
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-[#6cc538] text-white">
                <CheckCircle2 className="h-6 w-6" />
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">Present</span>
              </div>
              <div className="flex-1 px-5 py-3.5 min-w-0 flex flex-col justify-center">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {attendancePct}%
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-rose-200/60 mt-0.5">
                  Attendance ({presentCount}/{stuAttendance.length} days)
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-white/[0.08] overflow-hidden">
                  <div className="h-full rounded-full bg-[#6cc538]" style={{ width: `${attendancePct}%` }} />
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenReportModal(student.id, publishedExam?.id)}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-sky-400 transition-colors dark:border-white/10 dark:bg-[#190f18] cursor-pointer"
            >
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-[#1e90ff] text-white">
                <Award className="h-6 w-6" />
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">Grades</span>
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {averageScore !== null ? `${averageScore.toFixed(1)}%` : 'Pending'}
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-rose-200/60 mt-0.5 truncate">
                  {publishedExam ? `${publishedExam.title} · ${stuMarks.length} subject(s)` : 'Exam Standing'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('learning')}
              className="group flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xs hover:border-cyan-400 transition-colors dark:border-white/10 dark:bg-[#190f18] cursor-pointer"
            >
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-[#17c3b2] text-white">
                <WifiOff className="h-6 w-6" />
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">Offline</span>
              </div>
              <div className="flex-1 px-5 py-4 min-w-0">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {String(offlineLessons.length).padStart(2, '0')}
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-rose-200/60 mt-0.5">
                  Saved Offline Lessons (in-app only)
                </div>
              </div>
            </button>
          </div>

          {/* Notice Board Card */}
          <Card className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">Notice Board</h3>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => onNavigateTab('reopening')}>
                  <CalendarCheck className="h-3.5 w-3.5" /> {isAlreadyRegistered ? 'Return Confirmed' : 'Reopening Registration'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onNavigateTab('learning')}>
                  <BookOpen className="h-3.5 w-3.5" /> Open Classroom
                </Button>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto pr-1">
              {noticeItems.map((item) => (
                <div
                  key={item.id}
                  onClick={() => onNavigateTab(item.tab)}
                  className="py-3 space-y-1 text-xs cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/30 rounded px-1 transition-colors"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                    <Calendar className="h-3 w-3 shrink-0" />
                    <span>{item.date ? formatDate(item.date) : 'Recent'}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.kind === 'reopening' ? (
                      <CalendarCheck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    ) : item.kind === 'material' ? (
                      <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                    ) : (
                      <Bell className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                    )}
                    <span className={`font-semibold ${item.authorCls}`}>{item.author}</span>
                    <span className="font-semibold text-slate-900 dark:text-white">· {item.title}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2 pl-5">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          {/* Searchable Exam Scores & Class Timetable Table */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <GraduationCap className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  Exam Results &amp; Class Timetable
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    className="h-8 w-44 rounded-full pl-8 text-xs"
                    placeholder="Search subject or day..."
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                  />
                </div>
                <Select
                  className="h-8 w-28 text-xs"
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value as 'all' | 'results' | 'timetable')}
                >
                  <option value="all">All Items</option>
                  <option value="results">Exam Marks</option>
                  <option value="timetable">Timetable</option>
                </Select>
                <button
                  type="button"
                  onClick={() => onOpenReportModal(student.id, publishedExam?.id)}
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-rose-600 px-3.5 text-[11px] font-bold text-white hover:bg-rose-500 cursor-pointer whitespace-nowrap"
                >
                  <Printer className="h-3 w-3" /> Report Card
                </button>
              </div>
            </div>

            {tableRows.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No published exam scores or timetable entries found for {clsName}.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-64">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-[11px] font-semibold text-slate-600 dark:text-rose-200/55">
                      <th className="py-2 pr-3">Code</th>
                      <th className="py-2 pr-3">Subject</th>
                      <th className="py-2 pr-3">Score / Time</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Details</th>
                      <th className="py-2 text-right">Day / Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {tableRows.slice(0, 14).map((row) => (
                      <tr
                        key={row.id}
                        onClick={() =>
                          row.kind === 'results'
                            ? onOpenReportModal(student.id, publishedExam?.id)
                            : onNavigateTab('learning')
                        }
                        className="hover:bg-slate-50 dark:hover:bg-white/[0.03] cursor-pointer"
                      >
                        <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {row.refCode}
                        </td>
                        <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white max-w-[165px]">
                          <span className="inline-flex items-center gap-1.5 truncate max-w-full">
                            {row.kind === 'results' ? (
                              <Award className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                            )}
                            <span className="truncate">{row.title}</span>
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-mono font-semibold tabular-nums whitespace-nowrap">
                          {row.metric}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white ${
                              row.status === 'Graded'
                                ? 'bg-[#6cc538]'
                                : row.status === 'Needs Work'
                                  ? 'bg-[#ff3b30]'
                                  : 'bg-[#1e90ff]'
                            }`}
                          >
                            {row.status === 'Graded' ? (
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                            ) : row.status === 'Needs Work' ? (
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                            ) : (
                              <Calendar className="h-3 w-3 shrink-0" />
                            )}
                            <span>{row.status}</span>
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[140px] truncate">
                          {row.detail}
                        </td>
                        <td className="py-2.5 text-right font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {row.dateOrDay}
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
    </div>
  );
};
