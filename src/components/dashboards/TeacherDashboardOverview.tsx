import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar as CalendarIcon,
  CalendarCheck,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  MessageSquare,
  Minus,
  Play,
  Plus,
  Target,
  Trash2,
  TrendingUp,
  Users,
  Video,
  XCircle,
} from 'lucide-react';
import type {
  AcademicYear,
  AttendanceRecord,
  ClassRoom,
  Employee,
  Exam,
  LearningMaterial,
  School,
  Student,
  StudentMark,
  Subject,
  Term,
  TimetableSlot,
} from '../../types/edugap';
import { getInitials } from '../../lib/utils';
import { Button, Card, Input, Select } from '../ui/Primitives';

export interface TeacherAccessibleClass {
  classRoom: ClassRoom;
  isHomeroom: boolean;
  taughtSubjects: Subject[];
}

interface TeacherTodoItem {
  id: string;
  text: string;
  subtext: string;
  done: boolean;
  isCustom?: boolean;
}

interface TeacherDashboardOverviewProps {
  school: School;
  teacher?: Employee;
  actorEmail: string;
  accessibleClasses: TeacherAccessibleClass[];
  assignedSubjects: Subject[];
  students: Student[];
  subjects: Subject[];
  exams: Exam[];
  marks: StudentMark[];
  attendance: AttendanceRecord[];
  timetables: TimetableSlot[];
  learningMaterials: LearningMaterial[];
  academicYears: AcademicYear[];
  terms: Term[];
  selectedClassId: string;
  onSelectClassId: (classId: string) => void;
  onOpenTab: (tab: 'overview' | 'classes' | 'marks' | 'attendance' | 'timetable' | 'messages' | 'payslips' | 'chat') => void;
  onPreviewStudentReport: (student: Student) => void;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CALENDAR_WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const SCHEDULE_DOT_COLORS = ['bg-rose-500', 'bg-blue-600', 'bg-emerald-500', 'bg-amber-500', 'bg-indigo-500'];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const TeacherDashboardOverview: React.FC<TeacherDashboardOverviewProps> = ({
  school,
  teacher,
  actorEmail,
  accessibleClasses,
  assignedSubjects,
  students,
  subjects,
  exams,
  marks,
  attendance,
  timetables,
  learningMaterials,
  selectedClassId,
  onSelectClassId,
  onOpenTab,
  onPreviewStudentReport,
}) => {
  const todayDateObj = useMemo(() => new Date(), []);
  const todayIso = toIsoDate(todayDateObj);

  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [calendarCursor, setCalendarCursor] = useState<{ year: number; month: number }>({
    year: todayDateObj.getFullYear(),
    month: todayDateObj.getMonth(),
  });

  const [armFilter, setArmFilter] = useState<string>('all');
  const [performanceFilter, setPerformanceFilter] = useState<'all' | 'below50' | 'mid' | 'high'>('all');
  const [newTodoText, setNewTodoText] = useState('');
  const [showAddTodo, setShowAddTodo] = useState(false);

  const activeClassEntry =
    accessibleClasses.find((c) => c.classRoom.id === selectedClassId) || accessibleClasses[0];

  const availableArms = activeClassEntry?.classRoom.arms || [];

  useEffect(() => {
    setArmFilter('all');
  }, [activeClassEntry?.classRoom.id]);

  const selectedDateObj = useMemo(() => {
    const [y, m, d] = selectedDateIso.split('-').map(Number);
    if (!y || !m || !d) return new Date();
    return new Date(y, m - 1, d);
  }, [selectedDateIso]);

  const formattedSelectedDate = useMemo(
    () =>
      selectedDateObj.toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    [selectedDateObj]
  );

  const selectedWeekday = WEEKDAY_NAMES[selectedDateObj.getDay()] || 'Monday';

  // Scoped students for selected class + arm
  const filteredClassStudents = useMemo(() => {
    if (!activeClassEntry) return [];
    return students.filter(
      (s) =>
        s.classId === activeClassEntry.classRoom.id &&
        s.status === 'active' &&
        (armFilter === 'all' || s.classArm === armFilter)
    );
  }, [students, activeClassEntry, armFilter]);

  // Attendance overview metrics for selected date + class + arm
  const attendanceStats = useMemo(() => {
    const total = filteredClassStudents.length;
    const studentIdSet = new Set(filteredClassStudents.map((s) => s.id));
    const dayRecords = attendance.filter(
      (a) =>
        a.type === 'student' &&
        a.date === selectedDateIso &&
        studentIdSet.has(a.targetId)
    );
    const latestByStudent = new Map<string, AttendanceRecord['status']>();
    dayRecords.forEach((rec) => {
      latestByStudent.set(rec.targetId, rec.status);
    });

    let present = 0;
    let absent = 0;
    latestByStudent.forEach((st) => {
      if (st === 'present' || st === 'late') present += 1;
      else if (st === 'absent' || st === 'excused') absent += 1;
    });

    return {
      total,
      present,
      absent,
      markedCount: latestByStudent.size,
    };
  }, [filteredClassStudents, attendance, selectedDateIso]);

  // Schedule for selected weekday (falls back to all weekly slots if weekday has none)
  const { scheduleItems, showingFallbackSchedule } = useMemo(() => {
    const baseSlots = timetables.filter(
      (slot) =>
        (!activeClassEntry || slot.classId === activeClassEntry.classRoom.id) &&
        (armFilter === 'all' || slot.arm === armFilter)
    );
    const dayMatches = baseSlots
      .filter((s) => s.day.toLowerCase() === selectedWeekday.toLowerCase())
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    if (dayMatches.length > 0) {
      return { scheduleItems: dayMatches, showingFallbackSchedule: false };
    }
    const sortedAll = [...baseSlots].sort((a, b) => a.startTime.localeCompare(b.startTime));
    return { scheduleItems: sortedAll, showingFallbackSchedule: true };
  }, [timetables, activeClassEntry, armFilter, selectedWeekday]);

  // Latest exam + student performance rankings
  const latestExam = useMemo(
    () => exams.find((e) => e.status === 'published' || e.status === 'locked') || exams[0],
    [exams]
  );

  const studentPerformances = useMemo(() => {
    const rows = filteredClassStudents.map((stu) => {
      const stuMarks = latestExam
        ? marks.filter((m) => m.examId === latestExam.id && m.studentId === stu.id)
        : [];
      const avg =
        stuMarks.length > 0
          ? stuMarks.reduce((sum, m) => sum + Number(m.totalScore || 0), 0) / stuMarks.length
          : null;
      return {
        student: stu,
        avg,
        subjectsGraded: stuMarks.length,
      };
    });

    const filtered = rows.filter((row) => {
      if (performanceFilter === 'all') return true;
      if (row.avg === null) return performanceFilter === 'below50';
      if (performanceFilter === 'below50') return row.avg < 50;
      if (performanceFilter === 'mid') return row.avg >= 50 && row.avg < 75;
      return row.avg >= 75;
    });

    return filtered.sort((a, b) => (a.avg ?? -1) - (b.avg ?? -1));
  }, [filteredClassStudents, latestExam, marks, performanceFilter]);

  // Study materials scoped to selected class
  const scopedMaterials = useMemo(() => {
    if (!activeClassEntry) return learningMaterials;
    return learningMaterials.filter((m) => m.classId === activeClassEntry.classRoom.id);
  }, [learningMaterials, activeClassEntry]);

  // Persistent interactive Teacher To-Do list in localStorage
  const todoStorageKey = `edugap_teacher_todos_${school.id}_${teacher?.id || actorEmail}`;
  const [customTodos, setCustomTodos] = useState<TeacherTodoItem[]>(() => {
    try {
      const raw = localStorage.getItem(todoStorageKey);
      return raw ? (JSON.parse(raw) as TeacherTodoItem[]) : [];
    } catch {
      return [];
    }
  });
  const [checkedAutoIds, setCheckedAutoIds] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(`${todoStorageKey}_auto_${todayIso}`);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(todoStorageKey, JSON.stringify(customTodos));
    } catch {
      // ignore storage quota errors
    }
  }, [customTodos, todoStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(`${todoStorageKey}_auto_${todayIso}`, JSON.stringify(checkedAutoIds));
    } catch {
      // ignore storage quota errors
    }
  }, [checkedAutoIds, todoStorageKey, todayIso]);

  const autoTodoItems: TeacherTodoItem[] = useMemo(() => {
    const items: TeacherTodoItem[] = [];
    if (activeClassEntry) {
      const attDone = attendanceStats.total > 0 && attendanceStats.markedCount >= attendanceStats.total;
      items.push({
        id: `auto_att_${activeClassEntry.classRoom.id}`,
        text: `Submit ${activeClassEntry.classRoom.name} attendance register`,
        subtext: `${attendanceStats.markedCount}/${attendanceStats.total} marked (${formattedSelectedDate})`,
        done: attDone || Boolean(checkedAutoIds[`auto_att_${activeClassEntry.classRoom.id}`]),
      });
    }
    if (latestExam && assignedSubjects[0]) {
      const subj = assignedSubjects[0];
      const marksForSubj = marks.filter(
        (m) =>
          m.examId === latestExam.id &&
          m.subjectId === subj.id &&
          (!activeClassEntry || m.classId === activeClassEntry.classRoom.id)
      ).length;
      const done = filteredClassStudents.length > 0 && marksForSubj >= filteredClassStudents.length;
      items.push({
        id: `auto_marks_${latestExam.id}_${subj.id}`,
        text: `Verify ${subj.name} scores for ${latestExam.title}`,
        subtext: `${marksForSubj}/${filteredClassStudents.length} student marks entered`,
        done: done || Boolean(checkedAutoIds[`auto_marks_${latestExam.id}_${subj.id}`]),
      });
    }
    if (scopedMaterials.length === 0 && activeClassEntry) {
      items.push({
        id: `auto_mat_${activeClassEntry.classRoom.id}`,
        text: `Upload study notes for ${activeClassEntry.classRoom.name}`,
        subtext: 'Keep student E-Learning portal up to date',
        done: Boolean(checkedAutoIds[`auto_mat_${activeClassEntry.classRoom.id}`]),
      });
    }
    return items;
  }, [
    activeClassEntry,
    attendanceStats,
    formattedSelectedDate,
    checkedAutoIds,
    latestExam,
    assignedSubjects,
    marks,
    filteredClassStudents.length,
    scopedMaterials.length,
  ]);

  const allTodos = useMemo(() => [...autoTodoItems, ...customTodos], [autoTodoItems, customTodos]);

  const handleToggleTodo = (item: TeacherTodoItem) => {
    if (item.isCustom) {
      setCustomTodos((prev) =>
        prev.map((t) => (t.id === item.id ? { ...t, done: !t.done } : t))
      );
    } else {
      setCheckedAutoIds((prev) => ({
        ...prev,
        [item.id]: !item.done,
      }));
    }
  };

  const handleAddTodo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTodoText.trim()) return;
    setCustomTodos((prev) => [
      {
        id: `todo_${Date.now()}`,
        text: newTodoText.trim(),
        subtext: activeClassEntry ? `${activeClassEntry.classRoom.name} · Today` : 'Personal Task',
        done: false,
        isCustom: true,
      },
      ...prev,
    ]);
    setNewTodoText('');
    setShowAddTodo(false);
  };

  // Daily progress computation for "Your Day's Report" semicircle gauge
  const dayReportPct = useMemo(() => {
    const signals: number[] = [];
    if (attendanceStats.total > 0) {
      signals.push(Math.min(1, attendanceStats.markedCount / attendanceStats.total));
    }
    if (allTodos.length > 0) {
      const doneCount = allTodos.filter((t) => t.done).length;
      signals.push(doneCount / allTodos.length);
    }
    if (latestExam && filteredClassStudents.length > 0) {
      const targetSubject = assignedSubjects[0];
      if (targetSubject) {
        const graded = marks.filter(
          (m) =>
            m.examId === latestExam.id &&
            m.subjectId === targetSubject.id &&
            m.classId === activeClassEntry?.classRoom.id
        ).length;
        signals.push(Math.min(1, graded / filteredClassStudents.length));
      }
    }
    if (signals.length === 0) return 0;
    return Math.round((signals.reduce((a, b) => a + b, 0) / signals.length) * 100);
  }, [attendanceStats, allTodos, latestExam, filteredClassStudents.length, assignedSubjects, marks, activeClassEntry?.classRoom.id]);

  // Semi-circle SVG arc math (r = 58, circumference = pi * r = 182.2)
  const arcRadius = 58;
  const arcLength = Math.PI * arcRadius;
  const arcOffset = arcLength * (1 - dayReportPct / 100);

  // Calendar grid cells (Monday-first)
  const calendarData = useMemo(() => {
    const firstOfMonth = new Date(calendarCursor.year, calendarCursor.month, 1);
    const daysInMonth = new Date(calendarCursor.year, calendarCursor.month + 1, 0).getDate();
    // JS getDay(): 0 Sun, 1 Mon ... 6 Sat -> Monday-first offset: (getDay() + 6) % 7
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const cells: { day: number | null; iso: string | null }[] = [];
    for (let i = 0; i < startOffset; i += 1) {
      cells.push({ day: null, iso: null });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dt = new Date(calendarCursor.year, calendarCursor.month, d);
      cells.push({ day: d, iso: toIsoDate(dt) });
    }
    const monthLabel = firstOfMonth.toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
    return { cells, monthLabel };
  }, [calendarCursor]);

  const upcomingEvents = useMemo(() => {
    const events: { id: string; badge: string; title: string; meta: string; targetTab: 'marks' | 'timetable' }[] = [];
    scopedMaterials
      .filter((m) => m.dueDate)
      .slice(0, 2)
      .forEach((m) => {
        const dayNum = (m.dueDate || '').slice(8, 10) || '15';
        events.push({
          id: m.id,
          badge: dayNum,
          title: m.title,
          meta: `${m.type} · Due ${m.dueDate}`,
          targetTab: 'timetable',
        });
      });
    if (latestExam) {
      const dayNum = (latestExam.startDate || '').slice(8, 10) || '20';
      events.push({
        id: latestExam.id,
        badge: dayNum,
        title: latestExam.title,
        meta: `Exam Period · ${latestExam.startDate || 'Active'}`,
        targetTab: 'marks',
      });
    }
    return events.slice(0, 3);
  }, [scopedMaterials, latestExam]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Main Center Pedagogical Column */}
      <div className="xl:col-span-8 space-y-5">
        {/* Simple Welcome Banner for Teaching Staff Right After Login */}
        <Card className="p-4 sm:p-5 border-t-4 border-t-[#081B5E] dark:border-t-amber-400 bg-gradient-to-br from-white via-slate-50 to-indigo-50/40 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Welcome to {school.name}
              </div>
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-950 dark:text-white tracking-tight">
                Welcome, {(teacher?.fullName || 'Teacher').split(' ')[0]}! Here are your assigned duties:
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {teacher?.roleTitle || 'Teacher'}
                {teacher?.department ? ` · ${teacher.department}` : ''}
                {accessibleClasses.length > 0 && (
                  <>
                    {' '}
                    · <strong>{accessibleClasses.length}</strong> assigned{' '}
                    {accessibleClasses.length === 1 ? 'class' : 'classes'} ({accessibleClasses.map((c) => c.classRoom.name).join(', ')})
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button size="sm" onClick={() => onOpenTab('attendance')} className="bg-[#081B5E] hover:bg-[#0f2970] dark:bg-blue-600">
                Take Attendance
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenTab('marks')}>
                Enter Marks
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenTab('classes')}>
                My Classes
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenTab('payslips')}>
                My Payslips
              </Button>
            </div>
          </div>
        </Card>

        {/* Clean Dashboard Header with Bold Assigned Class Name & Class/Arm Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-950 dark:text-white tracking-tight">
              Teacher&apos;s Dashboard
              {activeClassEntry?.classRoom.name ? (
                <>
                  {' '}
                  ·{' '}
                  <span className="font-extrabold text-[#081B5E] dark:text-amber-400">
                    {activeClassEntry.classRoom.name}
                  </span>
                </>
              ) : null}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {formattedSelectedDate} · {selectedWeekday}
              {teacher ? ` · ${teacher.roleTitle}` : ''}
              {accessibleClasses.length > 0 && (
                <>
                  {' '}
                  · Assigned:{' '}
                  <strong className="font-bold text-slate-900 dark:text-white">
                    {accessibleClasses.map((c) => c.classRoom.name).join(', ')}
                  </strong>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => onOpenTab('timetable')}>
              <BookOpen className="h-3.5 w-3.5" /> New Online Class / Assignment
            </Button>
            <Button size="sm" variant="outline" onClick={() => onOpenTab('messages')}>
              <MessageSquare className="h-3.5 w-3.5" /> Parent Messages
            </Button>
            <Select
              className="h-9 min-w-[10.5rem] max-w-xs text-xs font-bold"
              value={activeClassEntry?.classRoom.id || ''}
              onChange={(e) => onSelectClassId(e.target.value)}
              aria-label="Switch assigned class"
            >
              {accessibleClasses.map((entry) => (
                <option key={entry.classRoom.id} value={entry.classRoom.id}>
                  {entry.classRoom.name}
                  {entry.taughtSubjects.length > 0
                    ? ` (${entry.taughtSubjects.map((s) => s.name).slice(0, 2).join(', ')})`
                    : entry.isHomeroom
                      ? ' (Class Teacher)'
                      : ''}
                </option>
              ))}
            </Select>

            <Select
              className="h-9 w-32 text-xs font-medium"
              value={armFilter}
              onChange={(e) => setArmFilter(e.target.value)}
              aria-label="Select class section"
            >
              <option value="all">All Sections</option>
              {availableArms.map((arm) => (
                <option key={arm} value={arm}>
                  Section {arm}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {/* 2-Column Bento Core Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Center-Left Stack (Attendance Overview, My Schedule, Student Performance) */}
          <div className="lg:col-span-7 space-y-5">
            {/* Attendance Overview */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <CalendarCheck className="h-4 w-4 text-[#081B5E] dark:text-blue-400" />
                    <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                      Attendance Overview
                    </h2>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {activeClassEntry?.classRoom.name || 'Class'}
                    {armFilter !== 'all' ? ` · Section ${armFilter}` : ''} · {selectedDateIso}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => onOpenTab('attendance')}>
                  <CalendarCheck className="h-3.5 w-3.5" /> Take Roll Call
                </Button>
              </div>

              <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 py-3.5 text-center">
                <div className="px-2">
                  <div className="font-display text-2xl sm:text-3xl font-bold tabular-nums text-[#081B5E] dark:text-blue-400">
                    {attendanceStats.total}
                  </div>
                  <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Users className="h-3 w-3 shrink-0" />
                    <span>Total Students</span>
                  </div>
                </div>
                <div className="px-2">
                  <div className="font-display text-2xl sm:text-3xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {attendanceStats.present}
                  </div>
                  <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                    <span>Present</span>
                  </div>
                </div>
                <div className="px-2">
                  <div className="font-display text-2xl sm:text-3xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
                    {attendanceStats.absent}
                  </div>
                  <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    <XCircle className="h-3 w-3 shrink-0" />
                    <span>Absent</span>
                  </div>
                </div>
              </div>
            </Card>

            {/* My Schedule */}
            <Card className="p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-[#081B5E] dark:text-blue-400" />
                    <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                      My Schedule
                    </h2>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {showingFallbackSchedule
                      ? 'Weekly teaching timetable'
                      : `${selectedWeekday} periods (${scheduleItems.length})`}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => onOpenTab('timetable')}>
                  View All
                </Button>
              </div>

              {scheduleItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center space-y-2">
                  <Clock className="h-6 w-6 mx-auto text-slate-400" />
                  <p className="text-xs text-slate-500">
                    No timetable periods scheduled for {activeClassEntry?.classRoom.name || 'this class'} yet.
                  </p>
                  <Button size="sm" variant="outline" onClick={() => onOpenTab('classes')}>
                    Open Class Roster
                  </Button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {scheduleItems.slice(0, 4).map((slot, idx) => {
                    const subjName = subjects.find((s) => s.id === slot.subjectId)?.name || 'Subject Period';
                    const clsName =
                      accessibleClasses.find((c) => c.classRoom.id === slot.classId)?.classRoom.name || 'Class';
                    return (
                      <div
                        key={slot.id}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`h-7 w-1.5 rounded-full shrink-0 ${
                              SCHEDULE_DOT_COLORS[idx % SCHEDULE_DOT_COLORS.length]
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="font-mono text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                              {slot.startTime} – {slot.endTime} · {slot.day}
                            </div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {subjName} · {clsName} ({slot.arm})
                            </div>
                            {slot.room && (
                              <div className="text-[11px] text-slate-500 truncate">Room {slot.room}</div>
                            )}
                          </div>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            onSelectClassId(slot.classId);
                            onOpenTab('attendance');
                          }}
                        >
                          <Play className="h-3 w-3" /> Start Class
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {/* Student's Performance */}
            <Card className="p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Award className="h-4 w-4 text-[#081B5E] dark:text-blue-400" />
                    <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                      Student&apos;s Performance
                    </h2>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {latestExam ? latestExam.title : 'Latest exam cycle'} · {studentPerformances.length} student
                    {studentPerformances.length === 1 ? '' : 's'}
                  </p>
                </div>

                <Select
                  className="h-8 w-36 text-xs"
                  value={performanceFilter}
                  onChange={(e) => setPerformanceFilter(e.target.value as typeof performanceFilter)}
                  aria-label="Filter student performance"
                >
                  <option value="all">All Students</option>
                  <option value="below50">Below 50%</option>
                  <option value="mid">50% – 74%</option>
                  <option value="high">75% &amp; Above</option>
                </Select>
              </div>

              {studentPerformances.length === 0 ? (
                <div className="py-6 text-center space-y-2 text-xs text-slate-500">
                  <Award className="h-6 w-6 mx-auto text-slate-400" />
                  <p>No student performance records match this filter yet.</p>
                  <Button size="sm" variant="outline" onClick={() => onOpenTab('marks')}>
                    Enter Subject Marks
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {studentPerformances.slice(0, 5).map(({ student, avg, subjectsGraded }) => (
                    <div
                      key={student.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {student.photoUrl ? (
                          <img
                            src={student.photoUrl}
                            alt={`${student.firstName} ${student.lastName}`}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#eef3ff] text-[11px] font-bold text-[#081B5E] dark:bg-indigo-950 dark:text-indigo-200">
                            {getInitials(`${student.firstName} ${student.lastName}`)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {student.firstName} {student.lastName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {student.studentIdCode} · {subjectsGraded} subject{subjectsGraded === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-bold tabular-nums ${
                            avg === null
                              ? 'text-slate-400'
                              : avg < 50
                                ? 'text-rose-600 dark:text-rose-400'
                                : avg >= 75
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {avg === null ? (
                            <Clock className="h-3 w-3" />
                          ) : avg < 50 ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : avg >= 75 ? (
                            <TrendingUp className="h-3 w-3" />
                          ) : (
                            <Minus className="h-3 w-3" />
                          )}
                          <span>{avg === null ? '—' : `${Math.round(avg)}%`}</span>
                        </span>
                        {latestExam && (
                          <button
                            type="button"
                            onClick={() => onPreviewStudentReport(student)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                            title="View report card"
                          >
                            <Eye className="h-3 w-3" /> Report
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Center-Right Stack (To-do List & Study Material) */}
          <div className="lg:col-span-5 space-y-5">
            {/* To-do List */}
            <Card className="p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <CheckSquare className="h-4 w-4 text-[#081B5E] dark:text-blue-400" />
                    <h2 className="text-sm font-semibold text-slate-950 dark:text-white">To-do List</h2>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">Today · {formattedSelectedDate}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddTodo((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#081B5E] hover:bg-slate-50 dark:border-slate-700 dark:text-blue-300 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" /> Add Task
                </button>
              </div>

              {showAddTodo && (
                <form onSubmit={handleAddTodo} className="flex gap-2">
                  <Input
                    value={newTodoText}
                    onChange={(e) => setNewTodoText(e.target.value)}
                    placeholder="e.g. Review essay drafts..."
                    className="h-8 text-xs flex-1"
                  />
                  <Button type="submit" size="sm" className="bg-[#081B5E] hover:bg-[#0f2970]">
                    Save
                  </Button>
                </form>
              )}

              {allTodos.length === 0 ? (
                <p className="py-5 text-center text-xs text-slate-500">
                  All tasks complete. Add a personal reminder above if needed.
                </p>
              ) : (
                <div className="space-y-2">
                  {allTodos.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleTodo(item)}
                        className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                            item.done
                              ? 'border-[#081B5E] bg-[#081B5E] text-white dark:border-blue-500 dark:bg-blue-600'
                              : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                          }`}
                        >
                          {item.done && <Check className="h-3 w-3" />}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-medium leading-snug ${
                              item.done
                                ? 'line-through text-slate-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {item.text}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">{item.subtext}</div>
                        </div>
                      </button>

                      {item.isCustom && (
                        <button
                          type="button"
                          onClick={() =>
                            setCustomTodos((prev) => prev.filter((t) => t.id !== item.id))
                          }
                          className="text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer shrink-0"
                          aria-label="Remove task"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Study Material */}
            <Card className="p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-[#081B5E] dark:text-blue-400" />
                    <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                      Study Material
                    </h2>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {activeClassEntry?.classRoom.name || 'Class'} · {scopedMaterials.length} item
                    {scopedMaterials.length === 1 ? '' : 's'}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => onOpenTab('timetable')}>
                  Publish
                </Button>
              </div>

              {scopedMaterials.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center space-y-2">
                  <BookOpen className="h-6 w-6 mx-auto text-slate-400" />
                  <p className="text-xs text-slate-500">
                    No notes or assignments published for {activeClassEntry?.classRoom.name || 'this class'} yet.
                  </p>
                  <Button size="sm" variant="outline" onClick={() => onOpenTab('timetable')}>
                    Share First Material
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {scopedMaterials.slice(0, 5).map((mat) => {
                    const targetLink = mat.meetingUrl || mat.resourceUrl;
                    const safeTarget =
                      targetLink && /^https?:\/\//i.test(targetLink.trim()) ? targetLink.trim() : null;
                    const safeAttachment =
                      mat.attachmentUrl && /^https?:\/\//i.test(mat.attachmentUrl.trim())
                        ? mat.attachmentUrl.trim()
                        : null;
                    return (
                    <div
                      key={mat.id}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#081B5E] dark:bg-slate-800 dark:text-blue-300">
                          {mat.type === 'Online Classroom' ? (
                            <Video className="h-3.5 w-3.5" />
                          ) : mat.type === 'Assignment' || mat.type === 'Online Quiz' ? (
                            <ClipboardList className="h-3.5 w-3.5" />
                          ) : (
                            <FileText className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {mat.title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {mat.type}
                            {mat.isVacationClass ? ' (Vacation)' : ''}
                            {mat.scheduledDate ? ` · ${mat.scheduledDate}${mat.scheduledTime ? ` ${mat.scheduledTime}` : ''}` : ''}
                            {mat.dueDate ? ` · Due ${mat.dueDate}` : ''}
                            {mat.attachmentName ? ` · ${mat.attachmentName}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {safeAttachment && (
                          <a
                            href={safeAttachment}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-slate-800 shrink-0"
                            aria-label={`Download ${mat.attachmentName || mat.title}`}
                            title={mat.attachmentName || 'Download attached file'}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {safeTarget ? (
                          <a
                            href={safeTarget}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg text-[#081B5E] hover:bg-slate-100 dark:text-blue-300 dark:hover:bg-slate-800 shrink-0"
                            aria-label={`Open ${mat.title}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : !safeAttachment ? (
                          <button
                            type="button"
                            onClick={() => onOpenTab('timetable')}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                            aria-label={`View ${mat.title}`}
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>

      {/* Right Summary & Interactive Calendar Rail */}
      <div className="xl:col-span-4 rounded-2xl border border-rose-100 bg-rose-50/50 p-4 space-y-4 dark:border-white/10 dark:bg-[#150b14]">
        {/* Your Day's Report Gauge */}
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                Your Day&apos;s Report
              </h2>
            </div>
            <span className="text-[11px] font-medium text-slate-500">Daily Progress</span>
          </div>

          <div className="flex flex-col items-center pt-1">
            <svg
              viewBox="0 0 150 86"
              className="w-44 h-24 overflow-visible"
              role="img"
              aria-label={`Daily completion rate ${dayReportPct} percent`}
            >
              {/* Background progress track (Amber / Remaining) */}
              <path
                d="M 17 75 A 58 58 0 0 1 133 75"
                fill="none"
                stroke="#F5D046"
                strokeWidth="12"
                strokeLinecap="round"
              />
              {/* Completed arc (Royal Blue) */}
              <path
                d="M 17 75 A 58 58 0 0 1 133 75"
                fill="none"
                stroke="#2563EB"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={arcLength}
                strokeDashoffset={arcOffset}
                className="transition-all duration-300"
              />
              <text
                x="75"
                y="67"
                textAnchor="middle"
                className="fill-slate-950 dark:fill-white font-display text-2xl font-bold tabular-nums"
              >
                {dayReportPct}%
              </text>
            </svg>

            <div className="flex items-center justify-center gap-5 pt-2 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#2563EB]" aria-hidden="true" />
                <span>Done</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#F5D046]" aria-hidden="true" />
                <span>Remaining</span>
              </span>
            </div>
          </div>
        </Card>

        {/* Interactive Monthly Calendar + Upcoming Deadlines */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <CalendarIcon className="h-3.5 w-3.5 text-[#081B5E] dark:text-blue-400" />
              <span className="text-xs font-semibold text-slate-950 dark:text-white">
                {calendarData.monthLabel}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setCalendarCursor((prev) =>
                    prev.month === 0
                      ? { year: prev.year - 1, month: 11 }
                      : { year: prev.year, month: prev.month - 1 }
                  )
                }
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setCalendarCursor((prev) =>
                    prev.month === 11
                      ? { year: prev.year + 1, month: 0 }
                      : { year: prev.year, month: prev.month + 1 }
                  )
                }
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-y-1.5 text-center text-[11px]">
            {CALENDAR_WEEKDAYS.map((wd) => (
              <div key={wd} className="font-semibold text-slate-400 py-1">
                {wd}
              </div>
            ))}
            {calendarData.cells.map((cell, idx) => {
              if (!cell.day || !cell.iso) {
                return <div key={`blank_${idx}`} />;
              }
              const isSelected = cell.iso === selectedDateIso;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDateIso(cell.iso!)}
                  className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full font-mono text-[11px] tabular-nums transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#081B5E] font-bold text-white dark:bg-blue-600'
                      : isToday
                        ? 'border border-[#081B5E] font-semibold text-[#081B5E] dark:border-blue-400 dark:text-blue-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2.5">
            {upcomingEvents.length === 0 ? (
              <p className="text-[11px] text-slate-500 text-center py-2">
                No upcoming exam or assignment dates scheduled yet.
              </p>
            ) : (
              upcomingEvents.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-2.5 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 font-mono text-[11px] font-bold tabular-nums text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      {ev.badge}
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                        {ev.title}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{ev.meta}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenTab(ev.targetTab)}
                    className="text-[11px] font-semibold text-[#081B5E] hover:underline dark:text-blue-400 shrink-0 cursor-pointer"
                  >
                    Open
                  </button>
                </div>
              ))
            )}
            <Button size="sm" variant="outline" className="w-full" onClick={() => onOpenTab('classes')}>
              <Users className="h-3.5 w-3.5" /> Open Class Roster
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
};
