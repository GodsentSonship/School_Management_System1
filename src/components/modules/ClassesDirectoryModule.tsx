import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookMarked,
  BookOpen,
  Building2,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  FileDown,
  FileWarning,
  Layers,
  LayoutGrid,
  List,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Star,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  AcademicYear,
  AttendanceRecord,
  ClassRoom,
  Employee,
  Exam,
  FeeStructure,
  Invoice,
  PaymentRecord,
  School,
  StaffQuery,
  StaffQueryCategory,
  StaffQuerySeverity,
  Student,
  StudentMark,
  Subject,
  Term,
  TimetableSlot,
  WeeklyLessonPlan,
} from '../../types/edugap';
import {
  createTenantRecord,
  fetchStaffQueries,
  fetchWeeklyLessonPlans,
  issueStaffQuery,
  logAuditEvent,
  updateTenantRecord,
} from '../../services/edugapService';
import {
  getClassDepartment,
  getEffectiveSchoolDepartments,
  inferDepartmentForClass,
} from '../../lib/departmentUtils';
import { exportToExcel, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';

interface ClassesDirectoryModuleProps {
  school: School;
  classes: ClassRoom[];
  subjects: Subject[];
  employees: Employee[];
  students: Student[];
  timetables: TimetableSlot[];
  attendance: AttendanceRecord[];
  exams: Exam[];
  marks: StudentMark[];
  feeStructures: FeeStructure[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  academicYears: AcademicYear[];
  terms: Term[];
  actorUid: string;
  actorEmail: string;
  onNavigate?: (nav: string) => void;
  onOpenPopulateCurriculum?: () => void;
}

type DetailTabKey =
  | 'overview'
  | 'performance'
  | 'subjects'
  | 'students'
  | 'timetable'
  | 'fees_books'
  | 'attendance_marks';

function ratingForScore(score: number): { label: string; colorCls: string } {
  if (score >= 85) {
    return {
      label: 'Excellent',
      colorCls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    };
  }
  if (score >= 70) {
    return {
      label: 'Good',
      colorCls: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    };
  }
  if (score >= 55) {
    return {
      label: 'Satisfactory',
      colorCls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    };
  }
  return {
    label: 'Needs Support',
    colorCls: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  };
}

function normalizeWhatsAppPhone(phone?: string): string {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 10) return `233${digits.slice(1)}`;
  return digits;
}

const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function resolveClassTeachers(cls: ClassRoom, employees: Employee[]): Employee[] {
  const ids = new Set<string>();
  if (cls.classTeacherId) ids.add(cls.classTeacherId);
  if (Array.isArray(cls.classTeacherIds)) {
    cls.classTeacherIds.forEach((id) => {
      if (id) ids.add(id);
    });
  }
  const direct = employees.filter((e) => ids.has(e.id));
  if (direct.length > 0) return direct;
  // Fallback: employees whose assignedClassIds includes this class and role suggests homeroom/class teacher
  return employees.filter(
    (e) =>
      Array.isArray(e.assignedClassIds) &&
      e.assignedClassIds.includes(cls.id) &&
      /class teacher|homeroom/i.test(e.roleTitle || '')
  );
}

function resolveSubjectTeachers(sub: Subject, employees: Employee[]): Employee[] {
  const ids = new Set<string>();
  if (sub.teacherId) ids.add(sub.teacherId);
  if (Array.isArray(sub.teacherIds)) {
    sub.teacherIds.forEach((id) => {
      if (id) ids.add(id);
    });
  }
  employees.forEach((e) => {
    if (Array.isArray(e.subjectIds) && e.subjectIds.includes(sub.id)) {
      ids.add(e.id);
    }
  });
  return employees.filter((e) => ids.has(e.id));
}

function resolveSubjectsForClass(
  cls: ClassRoom,
  subjects: Subject[],
  timetables: TimetableSlot[],
  marks: StudentMark[]
): { subject: Subject; linkSource: 'assigned' | 'timetable' | 'marks' | 'school_wide' }[] {
  const ttSubIds = new Set(
    timetables.filter((t) => t.classId === cls.id).map((t) => t.subjectId).filter(Boolean)
  );
  const markSubIds = new Set(
    marks.filter((m) => m.classId === cls.id).map((m) => m.subjectId).filter(Boolean)
  );

  const result: { subject: Subject; linkSource: 'assigned' | 'timetable' | 'marks' | 'school_wide' }[] = [];
  subjects.forEach((sub) => {
    const classIds = Array.isArray(sub.classIds) ? sub.classIds.filter(Boolean) : [];
    if (classIds.includes(cls.id)) {
      result.push({ subject: sub, linkSource: 'assigned' });
    } else if (ttSubIds.has(sub.id)) {
      result.push({ subject: sub, linkSource: 'timetable' });
    } else if (markSubIds.has(sub.id)) {
      result.push({ subject: sub, linkSource: 'marks' });
    } else if (classIds.length === 0) {
      result.push({ subject: sub, linkSource: 'school_wide' });
    }
  });

  return result.sort((a, b) => {
    const rank = (src: string) => (src === 'assigned' ? 0 : src === 'timetable' ? 1 : src === 'marks' ? 2 : 3);
    const diff = rank(a.linkSource) - rank(b.linkSource);
    if (diff !== 0) return diff;
    if (a.subject.isCore !== b.subject.isCore) return a.subject.isCore ? -1 : 1;
    return a.subject.name.localeCompare(b.subject.name);
  });
}

function resolveApplicableFees(
  cls: ClassRoom,
  department: string,
  feeStructures: FeeStructure[]
): FeeStructure[] {
  const deptLower = department.toLowerCase();
  return feeStructures.filter((f) => {
    const scope = f.scopeType || (f.classId || (f.classIds && f.classIds.length > 0) ? 'class' : f.departmentName ? 'department' : 'all');
    if (scope === 'all') return true;
    if (scope === 'department') {
      return (f.departmentName || '').trim().toLowerCase() === deptLower;
    }
    if (scope === 'class') {
      if (f.classId === cls.id) return true;
      if (Array.isArray(f.classIds) && f.classIds.includes(cls.id)) return true;
    }
    return false;
  });
}

export const ClassesDirectoryModule: React.FC<ClassesDirectoryModuleProps> = ({
  school,
  classes,
  subjects,
  employees,
  students,
  timetables,
  attendance,
  exams,
  marks,
  feeStructures,
  invoices,
  payments,
  academicYears,
  terms,
  actorUid,
  actorEmail,
  onNavigate,
  onOpenPopulateCurriculum,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [teacherStatusFilter, setTeacherStatusFilter] = useState<'all' | 'assigned' | 'unassigned' | 'near_full'>('all');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTabKey>('overview');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentArmFilter, setStudentArmFilter] = useState('all');
  const [timetableArmFilter, setTimetableArmFilter] = useState('all');
  const [notice, setNotice] = useState('');
  const [savingAction, setSavingAction] = useState(false);

  // Live lesson plans & staff queries for Class Teacher performance reviews
  const [lessonPlans, setLessonPlans] = useState<WeeklyLessonPlan[]>([]);
  const [staffQueries, setStaffQueries] = useState<StaffQuery[]>([]);
  const [loadingPerfData, setLoadingPerfData] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingPerfData(true);
    Promise.all([
      fetchWeeklyLessonPlans(school.id).catch(() => [] as WeeklyLessonPlan[]),
      fetchStaffQueries(school.id).catch(() => [] as StaffQuery[]),
    ])
      .then(([plans, queries]) => {
        if (!active) return;
        setLessonPlans(plans);
        setStaffQueries(queries);
      })
      .finally(() => {
        if (active) setLoadingPerfData(false);
      });
    return () => {
      active = false;
    };
  }, [school.id]);

  // Class Teacher Appraisal form state
  const [appraisalScore, setAppraisalScore] = useState('80');
  const [appraisalStrengths, setAppraisalStrengths] = useState('');
  const [appraisalImprovements, setAppraisalImprovements] = useState('');
  const [appraisalNote, setAppraisalNote] = useState('');

  // Send Query modal state
  const [queryModalTeacher, setQueryModalTeacher] = useState<Employee | null>(null);
  const [querySubject, setQuerySubject] = useState('');
  const [queryCategory, setQueryCategory] = useState<StaffQueryCategory>('Academic Performance');
  const [querySeverity, setQuerySeverity] = useState<StaffQuerySeverity>('warning');
  const [queryMessage, setQueryMessage] = useState('');
  const [queryDueDate, setQueryDueDate] = useState('');

  // Add / Edit class modal
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRoom | null>(null);
  const [formName, setFormName] = useState('');
  const [formDepartment, setFormDepartment] = useState('');
  const [formArms, setFormArms] = useState('A, B');
  const [formCapacity, setFormCapacity] = useState('40');
  const [formLevelOrder, setFormLevelOrder] = useState('1');
  const [formTeacherId, setFormTeacherId] = useState('');

  // Link Subject modal inside detail view
  const [linkSubjectModalOpen, setLinkSubjectModalOpen] = useState(false);
  const [subjectSearchTerm, setSubjectSearchTerm] = useState('');

  const departments = useMemo(
    () => getEffectiveSchoolDepartments(school, classes),
    [school, classes]
  );

  const teachingStaff = useMemo(
    () =>
      employees
        .filter((e) => e.status !== 'terminated')
        .sort((a, b) => {
          const aTeach = a.category === 'Teaching' || /teacher|head|lecturer|tutor|instructor/i.test(a.roleTitle) ? 0 : 1;
          const bTeach = b.category === 'Teaching' || /teacher|head|lecturer|tutor|instructor/i.test(b.roleTitle) ? 0 : 1;
          if (aTeach !== bTeach) return aTeach - bTeach;
          return a.fullName.localeCompare(b.fullName);
        }),
    [employees]
  );

  const activeAcademicYear = useMemo(
    () => academicYears.find((y) => y.isCurrent || y.id === school.activeAcademicYearId) || academicYears[0],
    [academicYears, school.activeAcademicYearId]
  );

  const activeTerm = useMemo(
    () => terms.find((t) => t.isCurrent || t.id === school.activeTermId) || terms[0],
    [terms, school.activeTermId]
  );

  const enrichedClasses = useMemo(() => {
    return [...classes]
      .sort((a, b) => (a.levelOrder ?? 999) - (b.levelOrder ?? 999) || a.name.localeCompare(b.name))
      .map((cls) => {
        const department = getClassDepartment(cls, school, departments);
        const deptConfig = departments.find((d) => d.name.toLowerCase() === department.toLowerCase());
        const deptHead = deptConfig?.headEmployeeId
          ? employees.find((e) => e.id === deptConfig.headEmployeeId)
          : undefined;

        const teachers = resolveClassTeachers(cls, employees);
        const classSubjects = resolveSubjectsForClass(cls, subjects, timetables, marks);
        const directSubjectsCount = classSubjects.filter((s) => s.linkSource !== 'school_wide').length;
        const schoolWideSubjectsCount = classSubjects.filter((s) => s.linkSource === 'school_wide').length;

        const allClassStudents = students.filter((s) => s.classId === cls.id);
        const activeStudents = allClassStudents.filter((s) => s.status === 'active');
        const boysCount = activeStudents.filter((s) => s.gender === 'Male').length;
        const girlsCount = activeStudents.filter((s) => s.gender === 'Female').length;
        const dayCount = activeStudents.filter((s) => s.boardingStatus === 'Day').length;
        const boardingCount = activeStudents.filter((s) => s.boardingStatus === 'Boarding').length;
        const capacity = Math.max(1, Number(cls.capacity) || 40);
        const occupancyPct = Math.round((activeStudents.length / capacity) * 100);

        const classTimetables = timetables.filter((t) => t.classId === cls.id);
        const classBooks = (school.requiredBookList || []).filter(
          (b) => !b.classId || b.classId === cls.id
        );
        const applicableFees = resolveApplicableFees(cls, department, feeStructures);

        const activeStudentIds = new Set(activeStudents.map((s) => s.id));
        const allStudentIds = new Set(allClassStudents.map((s) => s.id));

        const classAttendance = attendance.filter(
          (a) =>
            a.type === 'student' &&
            (a.classId === cls.id || activeStudentIds.has(a.targetId))
        );
        const presentAtt = classAttendance.filter((a) => a.status === 'present' || a.status === 'late').length;
        const attendanceRate =
          classAttendance.length > 0 ? Math.round((presentAtt / classAttendance.length) * 100) : null;

        const classInvoices = invoices.filter((inv) => allStudentIds.has(inv.studentId));
        const totalBilled = classInvoices.reduce((acc, inv) => acc + Number(inv.totalAmount || 0), 0);
        const totalPaid = classInvoices.reduce((acc, inv) => acc + Number(inv.paidAmount || 0), 0);
        const totalBalance = classInvoices.reduce((acc, inv) => acc + Number(inv.balance || 0), 0);

        const classPaymentsCount = payments.filter(
          (p) => allStudentIds.has(p.studentId) && p.status === 'verified'
        ).length;

        const classMarks = marks.filter((m) => m.classId === cls.id);
        const avgScore =
          classMarks.length > 0
            ? Math.round(
                classMarks.reduce((acc, m) => acc + Number(m.totalScore || 0), 0) / classMarks.length
              )
            : null;

        const arms = Array.isArray(cls.arms) && cls.arms.length > 0 ? cls.arms : ['A'];

        // Class Teacher Performance metrics (computed from live Supabase data)
        const primaryTeacher = teachers[0];
        const teacherIds = new Set(teachers.map((t) => t.id));
        const teacherEmails = new Set(teachers.map((t) => (t.email || '').toLowerCase()).filter(Boolean));

        const teacherStaffAtt = attendance.filter(
          (a) => a.type === 'staff' && teacherIds.has(a.targetId)
        );
        const teacherPresent = teacherStaffAtt.filter((a) => a.status === 'present').length;
        const teacherLate = teacherStaffAtt.filter((a) => a.status === 'late').length;
        const teacherAbsent = teacherStaffAtt.filter((a) => a.status === 'absent').length;
        const staffAttendanceRate =
          teacherStaffAtt.length > 0
            ? Math.round(((teacherPresent + teacherLate) / teacherStaffAtt.length) * 100)
            : null;

        const teacherLessonPlans = lessonPlans.filter(
          (lp) =>
            lp.classId === cls.id ||
            (lp.teacherEmployeeId && teacherIds.has(lp.teacherEmployeeId)) ||
            (lp.teacherEmail && teacherEmails.has(lp.teacherEmail.toLowerCase()))
        );
        const lpApproved = teacherLessonPlans.filter((lp) => lp.status === 'approved').length;
        const lpNeedsRevision = teacherLessonPlans.filter((lp) => lp.status === 'needs_revision').length;
        const lpSubmitted = teacherLessonPlans.filter((lp) => lp.status === 'submitted').length;
        const lpApprovalRate =
          teacherLessonPlans.length > 0
            ? Math.round((lpApproved / teacherLessonPlans.length) * 100)
            : null;

        const teacherQueries = staffQueries.filter((q) => teacherIds.has(q.targetEmployeeId));
        const openQueries = teacherQueries.filter((q) => q.status === 'open').length;
        const respondedQueries = teacherQueries.filter((q) => q.status === 'responded').length;
        const closedQueries = teacherQueries.filter((q) => q.status === 'closed').length;

        const subjectsWithMarks = new Set(classMarks.map((m) => m.subjectId).filter(Boolean)).size;
        const marksCoveragePct =
          classSubjects.length > 0
            ? Math.min(100, Math.round((subjectsWithMarks / classSubjects.length) * 100))
            : null;

        const passRate =
          classMarks.length > 0
            ? Math.round(
                (classMarks.filter((m) => Number(m.totalScore || 0) >= 50).length / classMarks.length) * 100
              )
            : null;

        // Weighted composite index from whichever real signals exist
        const scoreParts: { value: number; weight: number }[] = [];
        if (staffAttendanceRate !== null) scoreParts.push({ value: staffAttendanceRate, weight: 25 });
        if (attendanceRate !== null) scoreParts.push({ value: attendanceRate, weight: 20 });
        if (avgScore !== null) scoreParts.push({ value: avgScore, weight: 25 });
        if (marksCoveragePct !== null && classMarks.length > 0) scoreParts.push({ value: marksCoveragePct, weight: 15 });
        if (lpApprovalRate !== null) scoreParts.push({ value: lpApprovalRate, weight: 15 });
        const totalWeight = scoreParts.reduce((s, p) => s + p.weight, 0);
        const compositeScore =
          totalWeight > 0
            ? Math.round(scoreParts.reduce((s, p) => s + p.value * p.weight, 0) / totalWeight)
            : primaryTeacher?.lastAppraisalScore ?? null;

        const teacherPerf = {
          primaryTeacher,
          staffAttendanceRate,
          teacherPresent,
          teacherLate,
          teacherAbsent,
          staffAttendanceTotal: teacherStaffAtt.length,
          teacherLessonPlans,
          lpApproved,
          lpNeedsRevision,
          lpSubmitted,
          lpApprovalRate,
          teacherQueries,
          openQueries,
          respondedQueries,
          closedQueries,
          subjectsWithMarks,
          marksCoveragePct,
          passRate,
          compositeScore,
          appraisalScore: primaryTeacher?.lastAppraisalScore ?? null,
        };

        return {
          cls,
          arms,
          department,
          deptConfig,
          deptHead,
          teachers,
          classSubjects,
          directSubjectsCount,
          schoolWideSubjectsCount,
          allClassStudents,
          activeStudents,
          boysCount,
          girlsCount,
          dayCount,
          boardingCount,
          capacity,
          occupancyPct,
          classTimetables,
          classBooks,
          applicableFees,
          classAttendance,
          attendanceRate,
          classInvoices,
          totalBilled,
          totalPaid,
          totalBalance,
          classPaymentsCount,
          classMarks,
          avgScore,
          teacherPerf,
        };
      });
  }, [
    classes,
    school,
    departments,
    employees,
    subjects,
    timetables,
    marks,
    students,
    feeStructures,
    attendance,
    invoices,
    payments,
    lessonPlans,
    staffQueries,
  ]);

  const filteredClasses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedClasses.filter((item) => {
      if (departmentFilter !== 'all' && item.department.toLowerCase() !== departmentFilter.toLowerCase()) {
        return false;
      }
      if (teacherStatusFilter === 'assigned' && item.teachers.length === 0) return false;
      if (teacherStatusFilter === 'unassigned' && item.teachers.length > 0) return false;
      if (teacherStatusFilter === 'near_full' && item.occupancyPct < 85) return false;

      if (!q) return true;
      const haystack = [
        item.cls.name,
        item.department,
        item.arms.join(' '),
        ...item.teachers.flatMap((t) => [t.fullName, t.email, t.phone]),
        ...item.classSubjects.flatMap((s) => [s.subject.name, s.subject.code]),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [enrichedClasses, searchQuery, departmentFilter, teacherStatusFilter]);

  const selectedEntry = useMemo(
    () => (selectedClassId ? enrichedClasses.find((item) => item.cls.id === selectedClassId) || null : null),
    [enrichedClasses, selectedClassId]
  );

  const summaryStats = useMemo(() => {
    const totalActiveStudents = enrichedClasses.reduce((s, c) => s + c.activeStudents.length, 0);
    const totalCapacity = enrichedClasses.reduce((s, c) => s + c.capacity, 0);
    const assignedTeachers = enrichedClasses.filter((c) => c.teachers.length > 0).length;
    const totalArms = enrichedClasses.reduce((s, c) => s + c.arms.length, 0);
    const occupancy = totalCapacity > 0 ? Math.round((totalActiveStudents / totalCapacity) * 100) : 0;
    return {
      totalClasses: enrichedClasses.length,
      totalArms,
      totalActiveStudents,
      totalCapacity,
      occupancy,
      assignedTeachers,
      unassignedTeachers: enrichedClasses.length - assignedTeachers,
      totalSubjects: subjects.length,
    };
  }, [enrichedClasses, subjects.length]);

  const openAddClassModal = () => {
    setEditingClass(null);
    setFormName('');
    setFormDepartment(departments[0]?.name || '');
    setFormArms('A, B');
    setFormCapacity('40');
    setFormLevelOrder(String(classes.length + 1));
    setFormTeacherId('');
    setClassModalOpen(true);
  };

  const openEditClassModal = (cls: ClassRoom) => {
    setEditingClass(cls);
    setFormName(cls.name);
    setFormDepartment(getClassDepartment(cls, school, departments));
    setFormArms((cls.arms || ['A']).join(', '));
    setFormCapacity(String(cls.capacity || 40));
    setFormLevelOrder(String(cls.levelOrder ?? 1));
    setFormTeacherId(cls.classTeacherId || cls.classTeacherIds?.[0] || '');
    setClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    setSavingAction(true);
    try {
      const armsList = formArms
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      const resolvedDept =
        formDepartment.trim() || inferDepartmentForClass(formName.trim(), school.schoolType, departments);
      const payload = {
        name: formName.trim(),
        department: resolvedDept,
        arms: armsList.length > 0 ? armsList : ['A'],
        capacity: Math.max(1, Number(formCapacity) || 40),
        levelOrder: Math.max(1, Number(formLevelOrder) || 1),
        classTeacherId: formTeacherId || '',
        classTeacherIds: formTeacherId ? [formTeacherId] : [],
      };

      if (editingClass) {
        await updateTenantRecord(school.id, 'classes', editingClass.id, payload);
        if (formTeacherId) {
          const emp = employees.find((x) => x.id === formTeacherId);
          if (emp && !(emp.assignedClassIds || []).includes(editingClass.id)) {
            await updateTenantRecord(school.id, 'employees', emp.id, {
              assignedClassIds: Array.from(new Set([...(emp.assignedClassIds || []), editingClass.id])),
            });
          }
        }
        await logAuditEvent(
          school.id,
          actorUid,
          actorEmail,
          'CLASS_UPDATED',
          'classes',
          editingClass.id,
          `Updated class ${payload.name} (${resolvedDept})`
        );
        setNotice(`Updated class "${payload.name}".`);
      } else {
        const clsId = await createTenantRecord(school.id, 'classes', payload);
        if (formTeacherId) {
          const emp = employees.find((x) => x.id === formTeacherId);
          if (emp) {
            await updateTenantRecord(school.id, 'employees', emp.id, {
              assignedClassIds: Array.from(new Set([...(emp.assignedClassIds || []), clsId])),
            });
          }
        }
        await logAuditEvent(
          school.id,
          actorUid,
          actorEmail,
          'CLASS_CREATED',
          'classes',
          clsId,
          `Created class ${payload.name} (${resolvedDept})`
        );
        setNotice(`Created class "${payload.name}" under ${resolvedDept}.`);
      }
      setClassModalOpen(false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to save class details.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleQuickAssignTeacher = async (cls: ClassRoom, teacherId: string) => {
    setSavingAction(true);
    try {
      await updateTenantRecord(school.id, 'classes', cls.id, {
        classTeacherId: teacherId || '',
        classTeacherIds: teacherId ? [teacherId] : [],
      });
      if (teacherId) {
        const emp = employees.find((x) => x.id === teacherId);
        if (emp && !(emp.assignedClassIds || []).includes(cls.id)) {
          await updateTenantRecord(school.id, 'employees', emp.id, {
            assignedClassIds: Array.from(new Set([...(emp.assignedClassIds || []), cls.id])),
          });
        }
        setNotice(`Assigned ${emp?.fullName || 'teacher'} as Class Teacher for ${cls.name}.`);
      } else {
        setNotice(`Removed Class Teacher from ${cls.name}.`);
      }
      await logAuditEvent(
        school.id,
        actorUid,
        actorEmail,
        'CLASS_TEACHER_UPDATED',
        'classes',
        cls.id,
        `Updated Class Teacher for ${cls.name}`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to update class teacher.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleToggleSubjectForClass = async (cls: ClassRoom, sub: Subject, link: boolean) => {
    setSavingAction(true);
    try {
      const existing = Array.isArray(sub.classIds) ? sub.classIds.filter(Boolean) : [];
      const nextClassIds = link
        ? Array.from(new Set([...existing, cls.id]))
        : existing.filter((id) => id !== cls.id);
      await updateTenantRecord(school.id, 'subjects', sub.id, { classIds: nextClassIds });
      setNotice(
        link
          ? `Linked "${sub.name}" to ${cls.name}.`
          : `Unlinked "${sub.name}" from ${cls.name}.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to update subject allocation.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleExportClasses = () => {
    const rows = enrichedClasses.map((item) => ({
      Class: item.cls.name,
      Department: item.department,
      Arms: item.arms.join(', '),
      'Class Teacher': item.teachers.map((t) => t.fullName).join('; ') || 'Unassigned',
      'Teacher Phone': item.teachers.map((t) => t.phone).filter(Boolean).join('; '),
      'Teacher Email': item.teachers.map((t) => t.email).filter(Boolean).join('; '),
      'Active Students': item.activeStudents.length,
      Boys: item.boysCount,
      Girls: item.girlsCount,
      Day: item.dayCount,
      Boarding: item.boardingCount,
      Capacity: item.capacity,
      'Occupancy %': `${item.occupancyPct}%`,
      'Subjects Count': item.classSubjects.length,
      Subjects: item.classSubjects.map((s) => `${s.subject.name} (${s.subject.code})`).join('; '),
      'Weekly Periods': item.classTimetables.length,
      'Required Books': item.classBooks.length,
      'Attendance Rate': item.attendanceRate !== null ? `${item.attendanceRate}%` : '—',
      'Total Billed': item.totalBilled,
      'Total Paid': item.totalPaid,
      'Outstanding Balance': item.totalBalance,
    }));
    exportToExcel(rows, `${school.schoolCode || 'school'}_classes_directory`);
  };

  // ==============================================================
  // FULL CLASS DETAIL VIEW
  // ==============================================================
  if (selectedEntry) {
    const {
      cls,
      arms,
      department,
      deptHead,
      teachers,
      classSubjects,
      activeStudents,
      allClassStudents,
      boysCount,
      girlsCount,
      dayCount,
      boardingCount,
      capacity,
      occupancyPct,
      classTimetables,
      classBooks,
      applicableFees,
      classAttendance,
      attendanceRate,
      classInvoices,
      totalBilled,
      totalPaid,
      totalBalance,
      classMarks,
      avgScore,
    } = selectedEntry;

    const filteredStudents = activeStudents.filter((s) => {
      if (studentArmFilter !== 'all' && (s.classArm || 'A') !== studentArmFilter) return false;
      const q = studentSearch.trim().toLowerCase();
      if (!q) return true;
      return `${s.firstName} ${s.lastName} ${s.otherNames || ''} ${s.studentIdCode} ${s.guardianName} ${s.guardianPhone}`
        .toLowerCase()
        .includes(q);
    });

    const filteredSlots = classTimetables
      .filter((t) => timetableArmFilter === 'all' || (t.arm || 'A') === timetableArmFilter)
      .sort((a, b) => {
        const dayDiff = DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day);
        if (dayDiff !== 0) return dayDiff;
        return a.startTime.localeCompare(b.startTime);
      });

    const slotsByDay = DAY_ORDER.map((day) => ({
      day,
      slots: filteredSlots.filter((s) => s.day.toLowerCase() === day.toLowerCase()),
    })).filter((g) => g.slots.length > 0);

    // Group recent attendance sessions by date + session
    const attendanceSessions = Array.from(
      classAttendance
        .reduce((map, rec) => {
          const key = `${rec.date}__${rec.session || 'Daily'}`;
          const curr = map.get(key) || {
            date: rec.date,
            session: rec.session || 'Daily',
            present: 0,
            absent: 0,
            late: 0,
            excused: 0,
            total: 0,
          };
          curr.total += 1;
          if (rec.status === 'present') curr.present += 1;
          else if (rec.status === 'absent') curr.absent += 1;
          else if (rec.status === 'late') curr.late += 1;
          else if (rec.status === 'excused') curr.excused += 1;
          map.set(key, curr);
          return map;
        }, new Map<string, { date: string; session: string; present: number; absent: number; late: number; excused: number; total: number }>())
        .values()
    ).sort((a, b) => b.date.localeCompare(a.date));

    const examSummaries = exams
      .map((exam) => {
        const examMarks = classMarks.filter((m) => m.examId === exam.id);
        if (examMarks.length === 0) return null;
        const avg = Math.round(
          examMarks.reduce((acc, m) => acc + Number(m.totalScore || 0), 0) / examMarks.length
        );
        const passed = examMarks.filter((m) => Number(m.totalScore || 0) >= 50).length;
        const uniqueStudents = new Set(examMarks.map((m) => m.studentId)).size;
        return {
          exam,
          entries: examMarks.length,
          uniqueStudents,
          avg,
          passRate: Math.round((passed / examMarks.length) * 100),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return (
      <div className="space-y-6">
        {/* Detail Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedClassId(null);
                setStudentSearch('');
                setStudentArmFilter('all');
                setTimetableArmFilter('all');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to All Classes
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {cls.name}
              </h2>
              <span className="rounded-md bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
                {department}
              </span>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Arms: {arms.join(', ')}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Class Teacher:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {teachers.length > 0 ? teachers.map((t) => t.fullName).join(', ') : 'Unassigned'}
              </strong>
              {activeAcademicYear ? ` · ${activeAcademicYear.name}` : ''}
              {activeTerm ? ` · ${activeTerm.name}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => openEditClassModal(cls)}>
              <Pencil className="h-3.5 w-3.5" /> Edit Class Info
            </Button>
            {onNavigate && (
              <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('students')}>
                <Users className="h-3.5 w-3.5" /> Manage Students
              </Button>
            )}
          </div>
        </div>

        {notice && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="text-[11px] underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Quick Class Metrics */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <Card className="p-4">
            <div className="text-[11px] font-medium text-slate-500">Active Students</div>
            <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
              {activeStudents.length}
              <span className="text-xs font-normal text-slate-400"> / {capacity}</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">{occupancyPct}% capacity</div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] font-medium text-slate-500">Gender Split</div>
            <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
              {boysCount} <span className="text-xs font-medium text-slate-400">M</span> / {girlsCount}{' '}
              <span className="text-xs font-medium text-slate-400">F</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {dayCount} Day · {boardingCount} Boarding
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] font-medium text-slate-500">Subjects</div>
            <div className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-400">
              {classSubjects.length}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {classSubjects.filter((s) => s.subject.isCore).length} core ·{' '}
              {classSubjects.filter((s) => !s.subject.isCore).length} elective
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] font-medium text-slate-500">Timetable Periods</div>
            <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
              {classTimetables.length}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Scheduled weekly</div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] font-medium text-slate-500">Attendance Rate</div>
            <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
              {attendanceRate !== null ? `${attendanceRate}%` : '—'}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {classAttendance.length > 0 ? `${attendanceSessions.length} session(s)` : 'No logs yet'}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] font-medium text-slate-500">Fee Balance</div>
            <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white truncate">
              {formatMoney(totalBalance, school.currency)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {avgScore !== null ? `Avg Exam: ${avgScore}%` : `${classBooks.length} book(s)`}
            </div>
          </Card>
        </div>

        {/* Sub-Tabs */}
        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900 w-fit max-w-full overflow-x-auto">
          {(
            [
              { key: 'overview', label: 'Overview', icon: Building2 },
              { key: 'performance', label: 'Teacher Performance', icon: ClipboardCheck },
              { key: 'subjects', label: `Subjects (${classSubjects.length})`, icon: BookOpen },
              { key: 'students', label: `Students (${activeStudents.length})`, icon: Users },
              { key: 'timetable', label: `Timetable (${classTimetables.length})`, icon: Calendar },
              { key: 'fees_books', label: 'Fees & Books', icon: CreditCard },
              { key: 'attendance_marks', label: 'Attendance & Marks', icon: CalendarCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = detailTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setDetailTab(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Detail Tab: Overview */}
        {detailTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Left column: Teacher + Dept Head */}
            <div className="space-y-5">
              <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                    Class Teacher{teachers.length > 1 ? 's' : ''}
                  </h3>
                  {teachers.length > 0 && (
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                      Assigned
                    </span>
                  )}
                </div>

                {teachers.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                    No Class Teacher is currently assigned to {cls.name}. Select one below.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {teachers.map((teacher) => (
                      <div
                        key={teacher.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-slate-900/50"
                      >
                        <div className="flex items-center gap-3">
                          {teacher.photoUrl ? (
                            <img
                              src={teacher.photoUrl}
                              alt={teacher.fullName}
                              className="h-11 w-11 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="h-11 w-11 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 flex items-center justify-center font-bold text-sm shrink-0">
                              {getInitials(teacher.fullName)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                              {teacher.fullName}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {teacher.roleTitle || 'Class Teacher'}
                              {teacher.employeeCode ? ` · ${teacher.employeeCode}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                          {teacher.phone && (
                            <a
                              href={`tel:${teacher.phone}`}
                              className="flex items-center gap-2 hover:text-emerald-700 dark:hover:text-emerald-400"
                            >
                              <Phone className="h-3.5 w-3.5 text-slate-400" />
                              {teacher.phone}
                            </a>
                          )}
                          {teacher.email && (
                            <a
                              href={`mailto:${teacher.email}`}
                              className="flex items-center gap-2 truncate hover:text-emerald-700 dark:hover:text-emerald-400"
                            >
                              <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <span className="truncate">{teacher.email}</span>
                            </a>
                          )}
                          {teacher.qualification && (
                            <div className="text-[11px] text-slate-500 pt-0.5">
                              Qualification: {teacher.qualification}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1.5">
                    Change / Assign Class Teacher
                  </label>
                  <Select
                    disabled={savingAction}
                    value={cls.classTeacherId || cls.classTeacherIds?.[0] || ''}
                    onChange={(e) => handleQuickAssignTeacher(cls, e.target.value)}
                    className="h-9 text-xs"
                  >
                    <option value="">-- Unassigned --</option>
                    {teachingStaff.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.roleTitle})
                      </option>
                    ))}
                  </Select>
                </div>
              </Card>

              {deptHead && (
                <Card className="p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                    Departmental Head ({department})
                  </h3>
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300 flex items-center justify-center font-bold text-xs shrink-0">
                      {getInitials(deptHead.fullName)}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {deptHead.fullName}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{deptHead.email || deptHead.phone}</div>
                    </div>
                  </div>
                </Card>
              )}
            </div>

            {/* Right 2 columns: Class Profile + Enrollment by Arm + Subjects */}
            <div className="lg:col-span-2 space-y-5">
              <Card className="p-5 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Class Information &amp; Enrollment Breakdown
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                    <div className="text-slate-500">Class Name</div>
                    <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">{cls.name}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                    <div className="text-slate-500">Department</div>
                    <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">{department}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                    <div className="text-slate-500">Level Order</div>
                    <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">#{cls.levelOrder ?? 1}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                    <div className="text-slate-500">Max Capacity</div>
                    <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">{capacity} students</div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-slate-600 dark:text-slate-300">
                      Occupancy: {activeStudents.length} of {capacity} seats filled
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">{occupancyPct}%</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        occupancyPct > 100
                          ? 'bg-rose-500'
                          : occupancyPct >= 85
                            ? 'bg-amber-500'
                            : 'bg-emerald-600'
                      }`}
                      style={{ width: `${Math.min(100, occupancyPct)}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Streams / Arms Breakdown
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {arms.map((arm) => {
                      const armStudents = activeStudents.filter((s) => (s.classArm || 'A') === arm);
                      const armBoys = armStudents.filter((s) => s.gender === 'Male').length;
                      const armGirls = armStudents.filter((s) => s.gender === 'Female').length;
                      return (
                        <div
                          key={arm}
                          className="rounded-xl border border-slate-200 p-3 dark:border-slate-800 flex items-center justify-between"
                        >
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              {cls.name} {arm}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {armBoys} Boys · {armGirls} Girls
                            </div>
                          </div>
                          <div className="text-base font-bold text-emerald-700 dark:text-emerald-400">
                            {armStudents.length}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {allClassStudents.length > activeStudents.length && (
                  <p className="text-[11px] text-slate-500">
                    Plus {allClassStudents.length - activeStudents.length} inactive/transferred/graduated historical student record(s).
                  </p>
                )}
              </Card>

              <Card className="p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                    Subjects Offered ({classSubjects.length})
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setDetailTab('subjects')}
                  >
                    View All Subjects
                  </Button>
                </div>
                {classSubjects.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No subjects are linked to {cls.name} yet. Click &ldquo;Subjects&rdquo; to assign subjects.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {classSubjects.map(({ subject, linkSource }) => {
                      const subTeachers = resolveSubjectTeachers(subject, employees);
                      return (
                        <div
                          key={subject.id}
                          className="rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                              {subject.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {subject.code} ·{' '}
                              {subTeachers.length > 0
                                ? subTeachers.map((t) => t.fullName).join(', ')
                                : 'No teacher assigned'}
                            </div>
                          </div>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${
                              linkSource === 'school_wide'
                                ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                : subject.isCore
                                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                            }`}
                          >
                            {subject.isCore ? 'Core' : 'Elective'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* Detail Tab: Subjects & Teachers */}
        {detailTab === 'subjects' && (
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Subjects &amp; Subject Teachers for {cls.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Shows subjects explicitly assigned to {cls.name}, scheduled on its timetable, or offered school-wide.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setSubjectSearchTerm('');
                    setLinkSubjectModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Assign / Manage Subjects
                </Button>
              </div>
            </div>

            {classSubjects.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                No subjects linked to {cls.name} yet. Click &ldquo;Assign / Manage Subjects&rdquo; above to add subjects.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 pr-3">Code</th>
                      <th className="py-2.5 pr-3">Subject Name</th>
                      <th className="py-2.5 pr-3">Type</th>
                      <th className="py-2.5 pr-3">Subject Dept</th>
                      <th className="py-2.5 pr-3">Assigned Teacher(s)</th>
                      <th className="py-2.5 pr-3">Weekly Periods</th>
                      <th className="py-2.5 pr-3">Link Type</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {classSubjects.map(({ subject, linkSource }) => {
                      const subTeachers = resolveSubjectTeachers(subject, employees);
                      const periodCount = classTimetables.filter((t) => t.subjectId === subject.id).length;
                      const isExplicit = Array.isArray(subject.classIds) && subject.classIds.includes(cls.id);
                      return (
                        <tr key={subject.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                          <td className="py-3 pr-3 font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {subject.code}
                          </td>
                          <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                            {subject.name}
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                subject.isCore
                                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                              }`}
                            >
                              {subject.isCore ? 'Core' : 'Elective'}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-slate-600 dark:text-slate-300">
                            {subject.department || 'General'}
                          </td>
                          <td className="py-3 pr-3">
                            {subTeachers.length === 0 ? (
                              <span className="text-amber-700 dark:text-amber-400">Unassigned</span>
                            ) : (
                              <div className="space-y-0.5">
                                {subTeachers.map((t) => (
                                  <div key={t.id} className="text-slate-800 dark:text-slate-200">
                                    <span className="font-medium">{t.fullName}</span>
                                    {t.phone && <span className="text-slate-400"> · {t.phone}</span>}
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-3 font-medium text-slate-700 dark:text-slate-300">
                            {periodCount} period{periodCount === 1 ? '' : 's'}
                          </td>
                          <td className="py-3 pr-3">
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {linkSource === 'assigned'
                                ? 'Assigned'
                                : linkSource === 'timetable'
                                  ? 'On Timetable'
                                  : linkSource === 'marks'
                                    ? 'Has Marks'
                                    : 'School-Wide'}
                            </span>
                          </td>
                          <td className="py-3 text-right">
                            {isExplicit ? (
                              <button
                                type="button"
                                disabled={savingAction}
                                onClick={() => handleToggleSubjectForClass(cls, subject, false)}
                                className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer disabled:opacity-50"
                              >
                                Unlink
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={savingAction}
                                onClick={() => handleToggleSubjectForClass(cls, subject, true)}
                                className="text-[11px] font-medium text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer disabled:opacity-50"
                              >
                                Pin to Class
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {/* Detail Tab: Students */}
        {detailTab === 'students' && (
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Students in {cls.name} ({filteredStudents.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Active learners enrolled in {cls.name} with guardian contact details.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search student or guardian..."
                    className="h-9 pl-8 w-56 text-xs"
                  />
                </div>
                {arms.length > 1 && (
                  <Select
                    value={studentArmFilter}
                    onChange={(e) => setStudentArmFilter(e.target.value)}
                    className="h-9 w-32 text-xs"
                  >
                    <option value="all">All Arms</option>
                    {arms.map((a) => (
                      <option key={a} value={a}>
                        Arm {a}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            </div>

            {filteredStudents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                No matching active students found in {cls.name}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 pr-3">Student ID</th>
                      <th className="py-2.5 pr-3">Student Name</th>
                      <th className="py-2.5 pr-3">Gender</th>
                      <th className="py-2.5 pr-3">Arm</th>
                      <th className="py-2.5 pr-3">Residency</th>
                      <th className="py-2.5 pr-3">Guardian</th>
                      <th className="py-2.5 pr-3">Guardian Phone</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredStudents
                      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName))
                      .map((stu) => (
                        <tr key={stu.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                          <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400">
                            {stu.studentIdCode}
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-2.5">
                              {stu.photoUrl ? (
                                <img
                                  src={stu.photoUrl}
                                  alt={stu.firstName}
                                  className="h-7 w-7 rounded-full object-cover shrink-0"
                                />
                              ) : (
                                <div className="h-7 w-7 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 flex items-center justify-center text-[10px] font-bold shrink-0">
                                  {getInitials(`${stu.firstName} ${stu.lastName}`)}
                                </div>
                              )}
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {stu.firstName} {stu.otherNames ? `${stu.otherNames} ` : ''}
                                {stu.lastName}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{stu.gender}</td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{stu.classArm || 'A'}</td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                                stu.boardingStatus === 'Boarding'
                                  ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {stu.boardingStatus}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">{stu.guardianName || '—'}</td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400">
                            {stu.guardianPhone ? (
                              <a href={`tel:${stu.guardianPhone}`} className="hover:text-emerald-700 dark:hover:text-emerald-400">
                                {stu.guardianPhone}
                              </a>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {/* Detail Tab: Timetable */}
        {detailTab === 'timetable' && (
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Weekly Timetable for {cls.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {filteredSlots.length} scheduled lesson period{filteredSlots.length === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {arms.length > 1 && (
                  <Select
                    value={timetableArmFilter}
                    onChange={(e) => setTimetableArmFilter(e.target.value)}
                    className="h-9 w-32 text-xs"
                  >
                    <option value="all">All Arms</option>
                    {arms.map((a) => (
                      <option key={a} value={a}>
                        Arm {a}
                      </option>
                    ))}
                  </Select>
                )}
                {onNavigate && (
                  <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('academics')}>
                    Edit Timetables
                  </Button>
                )}
              </div>
            </div>

            {slotsByDay.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                No timetable periods have been scheduled for {cls.name} yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {slotsByDay.map(({ day, slots }) => (
                  <div
                    key={day}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-slate-900/40"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 dark:border-slate-800">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">{day}</span>
                      <span className="text-[11px] text-slate-500">
                        {slots.length} period{slots.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {slots.map((slot) => {
                        const sub = subjects.find((s) => s.id === slot.subjectId);
                        const teacher = employees.find((e) => e.id === slot.teacherId);
                        return (
                          <div
                            key={slot.id}
                            className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-[#190f18]"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                <Clock className="h-3 w-3" />
                                {slot.startTime} – {slot.endTime}
                              </span>
                              <span>Arm {slot.arm || 'A'}</span>
                            </div>
                            <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                              {sub?.name || 'Subject'}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {teacher?.fullName || 'No teacher'}
                              {slot.room ? ` · Room ${slot.room}` : ''}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        {/* Detail Tab: Fees & Books */}
        {detailTab === 'fees_books' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  Applicable Fee Structure ({applicableFees.length})
                </h3>
                {onNavigate && (
                  <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('fees')}>
                    Open Fees
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                  <div className="text-slate-500">Billed</div>
                  <div className="mt-0.5 font-bold text-slate-900 dark:text-white">
                    {formatMoney(totalBilled, school.currency)}
                  </div>
                </div>
                <div className="rounded-lg bg-emerald-50 p-3 dark:bg-emerald-950/40">
                  <div className="text-emerald-700 dark:text-emerald-400">Collected</div>
                  <div className="mt-0.5 font-bold text-emerald-800 dark:text-emerald-300">
                    {formatMoney(totalPaid, school.currency)}
                  </div>
                </div>
                <div className="rounded-lg bg-amber-50 p-3 dark:bg-amber-950/40">
                  <div className="text-amber-700 dark:text-amber-400">Balance</div>
                  <div className="mt-0.5 font-bold text-amber-800 dark:text-amber-300">
                    {formatMoney(totalBalance, school.currency)}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Computed from {classInvoices.length} invoice(s) issued to students in {cls.name}.
              </p>

              {applicableFees.length === 0 ? (
                <p className="text-xs text-slate-500">No fee structures apply to {cls.name} yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {applicableFees.map((fee) => (
                    <div key={fee.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{fee.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {fee.category} · {fee.billingFrequency || 'term'} · {fee.boardingStatus || 'All'}
                        </div>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white shrink-0">
                        {formatMoney(fee.amount, school.currency)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <BookMarked className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  Required Book List ({classBooks.length})
                </h3>
              </div>
              {classBooks.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No required books have been listed for {cls.name} yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {classBooks.map((book) => (
                    <div key={book.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white">{book.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {[book.author, book.publisher, book.subjectName].filter(Boolean).join(' · ') || 'General'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            book.compulsory
                              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {book.compulsory ? 'Compulsory' : 'Optional'}
                        </span>
                        {book.estimatedPrice ? (
                          <div className="mt-1 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                            {formatMoney(Number(book.estimatedPrice), school.currency)}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}

        {/* Detail Tab: Attendance & Marks */}
        {detailTab === 'attendance_marks' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CalendarCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  Recent Attendance Sessions
                </h3>
                {attendanceRate !== null && (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Overall: {attendanceRate}%
                  </span>
                )}
              </div>
              {attendanceSessions.length === 0 ? (
                <p className="text-xs text-slate-500">No attendance records submitted for {cls.name} yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                      <tr>
                        <th className="py-2 pr-2">Date</th>
                        <th className="py-2 pr-2">Session</th>
                        <th className="py-2 pr-2">Present</th>
                        <th className="py-2 pr-2">Absent</th>
                        <th className="py-2 pr-2">Late</th>
                        <th className="py-2 text-right">Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {attendanceSessions.slice(0, 12).map((sess) => {
                        const rate =
                          sess.total > 0 ? Math.round(((sess.present + sess.late) / sess.total) * 100) : 0;
                        return (
                          <tr key={`${sess.date}-${sess.session}`}>
                            <td className="py-2 pr-2 font-medium">{sess.date}</td>
                            <td className="py-2 pr-2 text-slate-500">{sess.session}</td>
                            <td className="py-2 pr-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                              {sess.present}
                            </td>
                            <td className="py-2 pr-2 text-rose-600 dark:text-rose-400 font-semibold">
                              {sess.absent}
                            </td>
                            <td className="py-2 pr-2 text-amber-600 dark:text-amber-400">{sess.late}</td>
                            <td className="py-2 text-right font-semibold">{rate}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Award className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  Exam Performance Summary
                </h3>
                {onNavigate && (
                  <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('examinations')}>
                    Open Exams
                  </Button>
                )}
              </div>
              {examSummaries.length === 0 ? (
                <p className="text-xs text-slate-500">No exam marks recorded for {cls.name} yet.</p>
              ) : (
                <div className="space-y-3">
                  {examSummaries.map(({ exam, uniqueStudents, entries, avg, passRate }) => (
                    <div
                      key={exam.id}
                      className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">{exam.title}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300 capitalize">
                          {exam.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300">
                        <span>Avg Score: <strong>{avg}%</strong></span>
                        <span>Pass Rate (≥50%): <strong>{passRate}%</strong></span>
                        <span>{uniqueStudents} student(s) · {entries} mark(s)</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}

        {/* Detail Tab: Teacher Performance & Direct Access */}
        {detailTab === 'performance' && (() => {
          const perf = selectedEntry.teacherPerf;
          const primaryTeacher = perf.primaryTeacher;
          const waPhone = normalizeWhatsAppPhone(primaryTeacher?.phone);
          const numericScore = Math.max(0, Math.min(100, Number(appraisalScore) || 0));
          const scoreMeta = ratingForScore(numericScore);
          const compositeMeta = perf.compositeScore !== null ? ratingForScore(perf.compositeScore) : null;

          const handleSaveAppraisal = async (e: React.FormEvent) => {
            e.preventDefault();
            if (!primaryTeacher) return;
            setSavingAction(true);
            try {
              const nowIso = new Date().toISOString();
              const reviewEntry = {
                id: `rev_${Date.now().toString(36)}`,
                score: numericScore,
                rating: scoreMeta.label,
                ...(appraisalStrengths.trim() ? { strengths: appraisalStrengths.trim() } : {}),
                ...(appraisalImprovements.trim() ? { improvements: appraisalImprovements.trim() } : {}),
                ...(appraisalNote.trim() ? { note: appraisalNote.trim() } : {}),
                classId: cls.id,
                className: cls.name,
                reviewedBy: actorEmail,
                reviewedAt: nowIso,
              };
              const nextHistory = [reviewEntry, ...(primaryTeacher.appraisalHistory || [])].slice(0, 20);
              await updateTenantRecord(school.id, 'employees', primaryTeacher.id, {
                lastAppraisalScore: numericScore,
                lastAppraisalNote: appraisalNote.trim() || appraisalStrengths.trim() || '',
                lastAppraisalDate: nowIso,
                lastAppraisalBy: actorEmail,
                appraisalHistory: nextHistory,
              });
              await logAuditEvent(
                school.id,
                actorUid,
                actorEmail,
                'CLASS_TEACHER_APPRAISED',
                'employees',
                primaryTeacher.id,
                `Appraised ${primaryTeacher.fullName} (${cls.name}): ${numericScore}/100 (${scoreMeta.label})`
              );
              setAppraisalStrengths('');
              setAppraisalImprovements('');
              setAppraisalNote('');
              setNotice(`Saved performance appraisal for ${primaryTeacher.fullName} (${numericScore}/100 · ${scoreMeta.label}).`);
            } catch (err) {
              setNotice(err instanceof Error ? err.message : 'Unable to save performance appraisal.');
            } finally {
              setSavingAction(false);
            }
          };

          if (!primaryTeacher) {
            return (
              <Card className="p-8 text-center space-y-3">
                <UserCheck className="h-10 w-10 text-amber-400 mx-auto" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  No Class Teacher Assigned to {cls.name}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Assign a class teacher to review their attendance, lesson plans, exam outcomes, queries, and submit formal appraisals.
                </p>
                <Button type="button" size="sm" onClick={() => openEditClassModal(cls)}>
                  <Plus className="h-3.5 w-3.5" /> Assign Class Teacher
                </Button>
              </Card>
            );
          }

          return (
            <div className="space-y-5">
              {/* Direct Access Bar */}
              <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  {primaryTeacher.photoUrl ? (
                    <img
                      src={primaryTeacher.photoUrl}
                      alt={primaryTeacher.fullName}
                      className="h-14 w-14 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 flex items-center justify-center font-bold text-lg shrink-0">
                      {getInitials(primaryTeacher.fullName)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white truncate">
                        {primaryTeacher.fullName}
                      </h3>
                      {compositeMeta && perf.compositeScore !== null && (
                        <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${compositeMeta.colorCls}`}>
                          {perf.compositeScore}/100 · {compositeMeta.label}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {primaryTeacher.roleTitle || 'Class Teacher'} · {cls.name} ({department})
                      {primaryTeacher.employeeCode ? ` · ${primaryTeacher.employeeCode}` : ''}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                      {primaryTeacher.phone && <span>{primaryTeacher.phone}</span>}
                      {primaryTeacher.email && <span>{primaryTeacher.email}</span>}
                      {primaryTeacher.qualification && <span>{primaryTeacher.qualification}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {primaryTeacher.phone && (
                    <a
                      href={`tel:${primaryTeacher.phone}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <Phone className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" /> Call
                    </a>
                  )}
                  {waPhone && (
                    <a
                      href={`https://wa.me/${waPhone}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                    </a>
                  )}
                  {primaryTeacher.email && (
                    <a
                      href={`mailto:${primaryTeacher.email}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <Mail className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" /> Email
                    </a>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQueryModalTeacher(primaryTeacher);
                      setQuerySubject(`${cls.name} — Performance Follow-up`);
                      setQueryCategory('Academic Performance');
                      setQuerySeverity('warning');
                      setQueryMessage('');
                      setQueryDueDate('');
                    }}
                  >
                    <FileWarning className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" /> Send Query
                  </Button>
                  {onNavigate && (
                    <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('hr_payroll')}>
                      Staff Record
                    </Button>
                  )}
                </div>
              </Card>

              {/* Performance Scorecard KPIs */}
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                <Card className="p-4">
                  <div className="text-[11px] font-medium text-slate-500">Composite Index</div>
                  <div className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-400">
                    {perf.compositeScore !== null ? `${perf.compositeScore}%` : '—'}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {compositeMeta ? compositeMeta.label : 'No signals yet'}
                  </div>
                </Card>
                <Card className="p-4">
                  <div className="text-[11px] font-medium text-slate-500">Teacher Attendance</div>
                  <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {perf.staffAttendanceRate !== null ? `${perf.staffAttendanceRate}%` : '—'}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {perf.staffAttendanceTotal > 0
                      ? `${perf.teacherPresent}P · ${perf.teacherLate}L · ${perf.teacherAbsent}A`
                      : 'No staff logs'}
                  </div>
                </Card>
                <Card className="p-4">
                  <div className="text-[11px] font-medium text-slate-500">Class Attendance</div>
                  <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {attendanceRate !== null ? `${attendanceRate}%` : '—'}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {classAttendance.length > 0 ? `${attendanceSessions.length} session(s)` : 'No logs yet'}
                  </div>
                </Card>
                <Card className="p-4">
                  <div className="text-[11px] font-medium text-slate-500">Student Avg / Pass</div>
                  <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {avgScore !== null ? `${avgScore}%` : '—'}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {perf.passRate !== null ? `${perf.passRate}% pass (≥50%)` : 'No marks yet'}
                  </div>
                </Card>
                <Card className="p-4">
                  <div className="text-[11px] font-medium text-slate-500">Lesson Plans</div>
                  <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {perf.lpApproved} / {perf.teacherLessonPlans.length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {loadingPerfData
                      ? 'Loading...'
                      : `${perf.lpSubmitted} pending · ${perf.lpNeedsRevision} rev.`}
                  </div>
                </Card>
                <Card className="p-4">
                  <div className="text-[11px] font-medium text-slate-500">Staff Queries</div>
                  <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {perf.teacherQueries.length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {loadingPerfData
                      ? 'Loading...'
                      : `${perf.openQueries} open · ${perf.respondedQueries} replied`}
                  </div>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Appraisal Form */}
                <Card className="p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Star className="h-4 w-4 text-amber-500" />
                      Assess / Appraise Class Teacher
                    </h3>
                    {primaryTeacher.lastAppraisalScore !== undefined && (
                      <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${ratingForScore(primaryTeacher.lastAppraisalScore).colorCls}`}>
                        Last: {primaryTeacher.lastAppraisalScore}/100
                      </span>
                    )}
                  </div>
                  <form onSubmit={handleSaveAppraisal} className="space-y-3.5">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <label className="font-semibold text-slate-700 dark:text-slate-300">
                          Appraisal Score (0–100)
                        </label>
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${scoreMeta.colorCls}`}>
                          {numericScore}/100 · {scoreMeta.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={numericScore}
                          onChange={(e) => setAppraisalScore(e.target.value)}
                          className="flex-1 accent-emerald-700"
                        />
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          value={appraisalScore}
                          onChange={(e) => setAppraisalScore(e.target.value)}
                          className="w-20 h-9 text-xs text-center font-bold"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Strengths Observed
                      </label>
                      <Input
                        value={appraisalStrengths}
                        onChange={(e) => setAppraisalStrengths(e.target.value)}
                        placeholder="e.g. Punctual, strong classroom control, timely marks..."
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Areas for Improvement
                      </label>
                      <Input
                        value={appraisalImprovements}
                        onChange={(e) => setAppraisalImprovements(e.target.value)}
                        placeholder="e.g. Submit lesson plans earlier, follow up absentees..."
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Overall Review Notes
                      </label>
                      <Textarea
                        value={appraisalNote}
                        onChange={(e) => setAppraisalNote(e.target.value)}
                        placeholder="Summary recommendation or comments for this teacher..."
                        className="text-xs min-h-[70px]"
                      />
                    </div>
                    <Button type="submit" size="sm" disabled={savingAction}>
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      {savingAction ? 'Saving Appraisal...' : 'Save Appraisal Score'}
                    </Button>
                  </form>
                </Card>

                {/* Appraisal History + Lesson Plans + Queries */}
                <div className="space-y-5">
                  <Card className="p-5 space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Appraisal History ({primaryTeacher.appraisalHistory?.length || 0})
                    </h3>
                    {!primaryTeacher.appraisalHistory || primaryTeacher.appraisalHistory.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No formal appraisal reviews recorded yet. Submit your first review using the form.
                      </p>
                    ) : (
                      <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                        {primaryTeacher.appraisalHistory.map((rev) => {
                          const rMeta = ratingForScore(rev.score);
                          return (
                            <div
                              key={rev.id}
                              className="rounded-xl border border-slate-200 p-3 text-xs space-y-1 dark:border-slate-800"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${rMeta.colorCls}`}>
                                  {rev.score}/100 · {rev.rating}
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {new Date(rev.reviewedAt).toLocaleDateString()}
                                </span>
                              </div>
                              {rev.strengths && (
                                <div className="text-slate-700 dark:text-slate-300">
                                  <strong>Strengths:</strong> {rev.strengths}
                                </div>
                              )}
                              {rev.improvements && (
                                <div className="text-slate-700 dark:text-slate-300">
                                  <strong>Improve:</strong> {rev.improvements}
                                </div>
                              )}
                              {rev.note && <div className="text-slate-600 dark:text-slate-400">{rev.note}</div>}
                              <div className="text-[10px] text-slate-400">
                                Reviewed by {rev.reviewedBy}
                                {rev.className ? ` · ${rev.className}` : ''}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>

                  <Card className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Weekly Lesson Plans ({perf.teacherLessonPlans.length})
                      </h3>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('headmaster_desk')}
                          className="text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                        >
                          Headmaster Desk
                        </button>
                      )}
                    </div>
                    {perf.teacherLessonPlans.length === 0 ? (
                      <p className="text-xs text-slate-500">No weekly lesson plans submitted yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                        {perf.teacherLessonPlans.slice(0, 6).map((lp) => (
                          <div key={lp.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white truncate">
                                {lp.topic}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {lp.weekLabel} · {lp.subjectName || lp.className}
                              </div>
                            </div>
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold capitalize shrink-0 ${
                                lp.status === 'approved'
                                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : lp.status === 'needs_revision'
                                    ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              }`}
                            >
                              {lp.status.replace('_', ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>

                  <Card className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Queries Sent ({perf.teacherQueries.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setQueryModalTeacher(primaryTeacher);
                          setQuerySubject(`${cls.name} — Follow-up`);
                          setQueryCategory('Academic Performance');
                          setQuerySeverity('normal');
                          setQueryMessage('');
                          setQueryDueDate('');
                        }}
                        className="text-[11px] font-semibold text-amber-700 hover:underline dark:text-amber-400 cursor-pointer"
                      >
                        + Send Query
                      </button>
                    </div>
                    {perf.teacherQueries.length === 0 ? (
                      <p className="text-xs text-slate-500">No queries issued to this teacher.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                        {perf.teacherQueries.slice(0, 6).map((q) => (
                          <div key={q.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white truncate">
                                {q.subject}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {q.category} · {new Date(q.issuedAt).toLocaleDateString()}
                              </div>
                            </div>
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold capitalize shrink-0 ${
                                q.status === 'closed'
                                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : q.status === 'responded'
                                    ? 'bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              }`}
                            >
                              {q.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Link Subject Modal */}
        <Modal
          open={linkSubjectModalOpen}
          onClose={() => setLinkSubjectModalOpen(false)}
          title={`Manage Subjects · ${cls.name}`}
          subtitle="Toggle which subjects are explicitly assigned to this class."
          maxWidth="max-w-xl"
        >
          <div className="space-y-4">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={subjectSearchTerm}
                onChange={(e) => setSubjectSearchTerm(e.target.value)}
                placeholder="Filter subjects by name or code..."
                className="pl-8 text-xs"
              />
            </div>
            {subjects.length === 0 ? (
              <p className="text-xs text-slate-500">
                No curriculum subjects exist yet. Add subjects in Academics &amp; Classes first.
              </p>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                {subjects
                  .filter((sub) => {
                    const q = subjectSearchTerm.trim().toLowerCase();
                    if (!q) return true;
                    return `${sub.name} ${sub.code} ${sub.department}`.toLowerCase().includes(q);
                  })
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((sub) => {
                    const isAssigned = Array.isArray(sub.classIds) && sub.classIds.includes(cls.id);
                    const isSchoolWide = !Array.isArray(sub.classIds) || sub.classIds.length === 0;
                    const subTeachers = resolveSubjectTeachers(sub, employees);
                    return (
                      <label
                        key={sub.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-900/50 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={savingAction}
                            checked={isAssigned}
                            onChange={(e) => handleToggleSubjectForClass(cls, sub, e.target.checked)}
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {sub.name}{' '}
                              <span className="font-mono font-normal text-slate-500">({sub.code})</span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {sub.isCore ? 'Core' : 'Elective'} ·{' '}
                              {subTeachers.length > 0 ? subTeachers.map((t) => t.fullName).join(', ') : 'No teacher'}
                              {isSchoolWide ? ' · Currently school-wide' : ''}
                            </div>
                          </div>
                        </div>
                      </label>
                    );
                  })}
              </div>
            )}
            <div className="flex justify-end">
              <Button type="button" size="sm" onClick={() => setLinkSubjectModalOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        </Modal>

        {/* Edit Class Modal */}
        <Modal
          open={classModalOpen}
          onClose={() => setClassModalOpen(false)}
          title={editingClass ? `Edit Class · ${editingClass.name}` : 'Add New Class'}
          subtitle="Update class name, department, arms/streams, capacity, and assigned class teacher."
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleSaveClass} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Class Name <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Basic 4, JHS 1"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Department
                </label>
                <Select value={formDepartment} onChange={(e) => setFormDepartment(e.target.value)}>
                  <option value="">Auto-detect department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Arms / Streams
                </label>
                <Input
                  value={formArms}
                  onChange={(e) => setFormArms(e.target.value)}
                  placeholder="A, B"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Capacity
                </label>
                <Input
                  type="number"
                  min={1}
                  value={formCapacity}
                  onChange={(e) => setFormCapacity(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Order
                </label>
                <Input
                  type="number"
                  min={1}
                  value={formLevelOrder}
                  onChange={(e) => setFormLevelOrder(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Class Teacher
              </label>
              <Select value={formTeacherId} onChange={(e) => setFormTeacherId(e.target.value)}>
                <option value="">-- Unassigned --</option>
                {teachingStaff.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName} ({emp.roleTitle})
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setClassModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingAction}>
                {savingAction ? 'Saving...' : editingClass ? 'Save Changes' : 'Create Class'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* Send Staff Query Modal */}
        <Modal
          open={Boolean(queryModalTeacher)}
          onClose={() => setQueryModalTeacher(null)}
          title={queryModalTeacher ? `Send Query · ${queryModalTeacher.fullName}` : 'Send Query'}
          subtitle="Issue a formal query that appears in the teacher's My Queries panel for response."
          maxWidth="max-w-lg"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!queryModalTeacher || !querySubject.trim() || !queryMessage.trim()) return;
              setSavingAction(true);
              try {
                const created = await issueStaffQuery(school.id, {
                  targetEmployeeId: queryModalTeacher.id,
                  subject: querySubject.trim(),
                  category: queryCategory,
                  severity: querySeverity,
                  message: queryMessage.trim(),
                  ...(queryDueDate ? { dueDate: queryDueDate } : {}),
                });
                setStaffQueries((prev) => [created, ...prev]);
                setNotice(`Query sent to ${queryModalTeacher.fullName}.`);
                setQueryModalTeacher(null);
              } catch (err) {
                setNotice(err instanceof Error ? err.message : 'Unable to send query.');
              } finally {
                setSavingAction(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Subject <span className="text-rose-500">*</span>
              </label>
              <Input
                required
                value={querySubject}
                onChange={(e) => setQuerySubject(e.target.value)}
                placeholder="e.g. Late submission of weekly lesson plans"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Category
                </label>
                <Select
                  value={queryCategory}
                  onChange={(e) => setQueryCategory(e.target.value as StaffQueryCategory)}
                >
                  <option value="Academic Performance">Academic Performance</option>
                  <option value="Lesson Plan">Lesson Plan</option>
                  <option value="Punctuality & Attendance">Punctuality &amp; Attendance</option>
                  <option value="Conduct">Conduct</option>
                  <option value="Administrative">Administrative</option>
                  <option value="General">General</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Severity
                </label>
                <Select
                  value={querySeverity}
                  onChange={(e) => setQuerySeverity(e.target.value as StaffQuerySeverity)}
                >
                  <option value="normal">Normal</option>
                  <option value="warning">Warning</option>
                  <option value="urgent">Urgent</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Due Date
                </label>
                <Input
                  type="date"
                  value={queryDueDate}
                  onChange={(e) => setQueryDueDate(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Query Details <span className="text-rose-500">*</span>
              </label>
              <Textarea
                required
                value={queryMessage}
                onChange={(e) => setQueryMessage(e.target.value)}
                placeholder="Clearly describe the observation and expected response..."
                className="min-h-[96px]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setQueryModalTeacher(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingAction}>
                {savingAction ? 'Sending...' : 'Send Query'}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // ==============================================================
  // CLASSES DIRECTORY (CARDS & TABLE VIEW)
  // ==============================================================
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Classes
          </h2>
          <p className="text-xs text-slate-500">
            View every class, assigned class teacher, subjects offered, enrollment, timetable, attendance, and fees
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={handleExportClasses} disabled={classes.length === 0}>
            <FileDown className="h-3.5 w-3.5" /> Export Excel
          </Button>
          {onOpenPopulateCurriculum && (
            <Button type="button" size="sm" variant="outline" onClick={onOpenPopulateCurriculum}>
              <Layers className="h-3.5 w-3.5" /> Populate Classes &amp; Subjects
            </Button>
          )}
          {onNavigate && (
            <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('academics')}>
              <BookOpen className="h-3.5 w-3.5" /> Academics Setup
            </Button>
          )}
          <Button type="button" size="sm" onClick={openAddClassModal}>
            <Plus className="h-3.5 w-3.5" /> Add Class
          </Button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 flex items-center gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs text-slate-500">Total Classes</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white">{summaryStats.totalClasses}</div>
            <div className="text-[11px] text-slate-500">
              {departments.length} dept(s) · {summaryStats.totalArms} arm(s)
            </div>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300 flex items-center justify-center shrink-0">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs text-slate-500">Active Enrollment</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white">
              {summaryStats.totalActiveStudents}
            </div>
            <div className="text-[11px] text-slate-500">
              {summaryStats.occupancy}% of {summaryStats.totalCapacity} seats
            </div>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3.5">
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
              summaryStats.unassignedTeachers > 0
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
            }`}
          >
            {summaryStats.unassignedTeachers > 0 ? (
              <AlertCircle className="h-5 w-5" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
          </div>
          <div>
            <div className="text-xs text-slate-500">Class Teachers</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white">
              {summaryStats.assignedTeachers} / {summaryStats.totalClasses}
            </div>
            <div className="text-[11px] text-slate-500">
              {summaryStats.unassignedTeachers > 0
                ? `${summaryStats.unassignedTeachers} unassigned`
                : 'All classes assigned'}
            </div>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300 flex items-center justify-center shrink-0">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs text-slate-500">Curriculum Subjects</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white">{summaryStats.totalSubjects}</div>
            <div className="text-[11px] text-slate-500">
              {timetables.length} timetable period(s)
            </div>
          </div>
        </Card>
      </div>

      {/* Filters & View Toggle */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search class, teacher, or subject..."
              className="pl-9 h-9 text-xs"
            />
          </div>
          <Select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="h-9 w-44 text-xs"
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name}
              </option>
            ))}
          </Select>
          <Select
            value={teacherStatusFilter}
            onChange={(e) => setTeacherStatusFilter(e.target.value as typeof teacherStatusFilter)}
            className="h-9 w-44 text-xs"
          >
            <option value="all">All Classes</option>
            <option value="assigned">Has Class Teacher</option>
            <option value="unassigned">No Teacher Assigned</option>
            <option value="near_full">Near / Over Capacity</option>
          </Select>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
              viewMode === 'cards'
                ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Cards
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
              viewMode === 'table'
                ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <List className="h-3.5 w-3.5" /> Table
          </button>
        </div>
      </Card>

      {/* Empty State */}
      {classes.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <Building2 className="h-10 w-10 text-slate-300 mx-auto" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">No classes created yet</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Add your first class to view its class teacher, subjects, student roster, weekly timetable, attendance, and fees in one place.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {onOpenPopulateCurriculum && (
              <Button type="button" size="sm" onClick={onOpenPopulateCurriculum}>
                <Layers className="h-3.5 w-3.5" /> Populate Classes &amp; Subjects
              </Button>
            )}
            <Button type="button" size="sm" variant={onOpenPopulateCurriculum ? 'outline' : 'primary'} onClick={openAddClassModal}>
              <Plus className="h-3.5 w-3.5" /> Create First Class
            </Button>
            {onNavigate && (
              <Button type="button" size="sm" variant="outline" onClick={() => onNavigate('academics')}>
                Go to Academics Setup
              </Button>
            )}
          </div>
        </Card>
      ) : filteredClasses.length === 0 ? (
        <Card className="p-8 text-center text-xs text-slate-500">
          No classes match your current search or filters.
        </Card>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredClasses.map((item) => {
            const {
              cls,
              arms,
              department,
              teachers,
              classSubjects,
              activeStudents,
              boysCount,
              girlsCount,
              dayCount,
              boardingCount,
              capacity,
              occupancyPct,
              classTimetables,
              classBooks,
              attendanceRate,
              totalBalance,
            } = item;
            const visibleSubjects = classSubjects.slice(0, 5);
            const remainingSubjects = Math.max(0, classSubjects.length - visibleSubjects.length);

            return (
              <Card
                key={cls.id}
                className="p-5 flex flex-col justify-between gap-4 hover:border-emerald-300 dark:hover:border-emerald-800 transition-colors"
              >
                <div className="space-y-4">
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedClassId(cls.id);
                          setDetailTab('overview');
                        }}
                        className="text-left font-display text-lg font-bold text-slate-900 hover:text-emerald-700 dark:text-white dark:hover:text-emerald-400 cursor-pointer"
                      >
                        {cls.name}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                          {department}
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          Arms: {arms.join(', ')}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditClassModal(cls)}
                      title={`Edit ${cls.name}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer shrink-0"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Class Teacher Block + Direct Access & Performance */}
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-2.5 dark:border-slate-800 dark:bg-slate-900/50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Class Teacher{teachers.length > 1 ? 's' : ''}
                      </span>
                      {item.teacherPerf.compositeScore !== null && (
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                            ratingForScore(item.teacherPerf.compositeScore).colorCls
                          }`}
                        >
                          {item.teacherPerf.compositeScore}% Perf
                        </span>
                      )}
                    </div>
                    {teachers.length === 0 ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                          Not assigned yet
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditClassModal(cls)}
                          className="text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                        >
                          Assign
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {teachers.map((teacher) => (
                          <div key={teacher.id} className="flex items-center gap-2.5">
                            {teacher.photoUrl ? (
                              <img
                                src={teacher.photoUrl}
                                alt={teacher.fullName}
                                className="h-8 w-8 rounded-full object-cover shrink-0"
                              />
                            ) : (
                              <div className="h-8 w-8 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 flex items-center justify-center text-xs font-bold shrink-0">
                                {getInitials(teacher.fullName)}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {teacher.fullName}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {teacher.phone || teacher.email || teacher.roleTitle}
                              </div>
                            </div>
                          </div>
                        ))}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                          {teachers[0]?.phone && (
                            <a
                              href={`tel:${teachers[0].phone}`}
                              title="Call Class Teacher"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <Phone className="h-3 w-3 text-emerald-700 dark:text-emerald-400" /> Call
                            </a>
                          )}
                          {teachers[0]?.email && (
                            <a
                              href={`mailto:${teachers[0].email}`}
                              title="Email Class Teacher"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <Mail className="h-3 w-3 text-sky-600 dark:text-sky-400" /> Email
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedClassId(cls.id);
                              setDetailTab('performance');
                              setAppraisalScore(String(teachers[0]?.lastAppraisalScore ?? 80));
                            }}
                            className="ml-auto inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-1 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-300 cursor-pointer"
                          >
                            <ClipboardCheck className="h-3 w-3" /> Review Teacher
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Enrollment Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {activeStudents.length} / {capacity} Students
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {boysCount}M · {girlsCount}F · {dayCount}D/{boardingCount}B
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          occupancyPct > 100
                            ? 'bg-rose-500'
                            : occupancyPct >= 85
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                        style={{ width: `${Math.min(100, occupancyPct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Subjects Offered */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">
                        Subjects Offered ({classSubjects.length})
                      </span>
                      {classSubjects.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedClassId(cls.id);
                            setDetailTab('subjects');
                          }}
                          className="text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                        >
                          See all
                        </button>
                      )}
                    </div>
                    {classSubjects.length === 0 ? (
                      <p className="text-[11px] text-slate-400 italic">No subjects linked yet</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {visibleSubjects.map(({ subject }) => (
                          <span
                            key={subject.id}
                            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            {subject.name}
                          </span>
                        ))}
                        {remainingSubjects > 0 && (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            +{remainingSubjects} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Extra Metrics Strip */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-center">
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {classTimetables.length}
                      </div>
                      <div className="text-[10px] text-slate-500">Periods</div>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {attendanceRate !== null ? `${attendanceRate}%` : '—'}
                      </div>
                      <div className="text-[10px] text-slate-500">Attendance</div>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {classBooks.length}
                      </div>
                      <div className="text-[10px] text-slate-500">Books</div>
                    </div>
                  </div>
                </div>

                {/* Footer Action */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] text-slate-500 truncate">
                    Balance: <strong className="text-slate-800 dark:text-slate-200">{formatMoney(totalBalance, school.currency)}</strong>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedClassId(cls.id);
                      setDetailTab('overview');
                    }}
                  >
                    View Details
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        /* Table View */
        <Card className="p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500 dark:bg-slate-900/70 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4">Class</th>
                  <th className="py-3 px-3">Department</th>
                  <th className="py-3 px-3">Arms</th>
                  <th className="py-3 px-3">Class Teacher</th>
                  <th className="py-3 px-3">Students (M/F)</th>
                  <th className="py-3 px-3">Subjects</th>
                  <th className="py-3 px-3">Periods</th>
                  <th className="py-3 px-3">Attendance</th>
                  <th className="py-3 px-3">Fee Balance</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredClasses.map((item) => (
                  <tr
                    key={item.cls.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                  >
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {item.cls.name}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {item.department}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                      {item.arms.join(', ')}
                    </td>
                    <td className="py-3 px-3">
                      {item.teachers.length > 0 ? (
                        <div>
                          <div className="font-medium text-slate-900 dark:text-white">
                            {item.teachers.map((t) => t.fullName).join(', ')}
                          </div>
                          {item.teachers[0]?.phone && (
                            <div className="text-[11px] text-slate-500">{item.teachers[0].phone}</div>
                          )}
                        </div>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400 font-medium">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {item.activeStudents.length}
                      </span>
                      <span className="text-slate-400"> / {item.capacity}</span>
                      <div className="text-[11px] text-slate-500">
                        {item.boysCount}M · {item.girlsCount}F
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {item.classSubjects.length} subject{item.classSubjects.length === 1 ? '' : 's'}
                      </div>
                      <div className="text-[11px] text-slate-500 max-w-[200px] truncate">
                        {item.classSubjects.map((s) => s.subject.name).join(', ') || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                      {item.classTimetables.length}
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                      {item.attendanceRate !== null ? `${item.attendanceRate}%` : '—'}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {formatMoney(item.totalBalance, school.currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => openEditClassModal(item.cls)}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedClassId(item.cls.id);
                          setDetailTab('overview');
                        }}
                        className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add / Edit Class Modal */}
      <Modal
        open={classModalOpen}
        onClose={() => setClassModalOpen(false)}
        title={editingClass ? `Edit Class · ${editingClass.name}` : 'Add New Class'}
        subtitle="Set class name, department, streams/arms, capacity, and assigned class teacher."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveClass} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Class Name <span className="text-rose-500">*</span>
              </label>
              <Input
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Basic 4, JHS 1"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Department
              </label>
              <Select value={formDepartment} onChange={(e) => setFormDepartment(e.target.value)}>
                <option value="">Auto-detect department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Arms / Streams
              </label>
              <Input
                value={formArms}
                onChange={(e) => setFormArms(e.target.value)}
                placeholder="A, B"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Capacity
              </label>
              <Input
                type="number"
                min={1}
                value={formCapacity}
                onChange={(e) => setFormCapacity(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Order
              </label>
              <Input
                type="number"
                min={1}
                value={formLevelOrder}
                onChange={(e) => setFormLevelOrder(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Class Teacher
            </label>
            <Select value={formTeacherId} onChange={(e) => setFormTeacherId(e.target.value)}>
              <option value="">-- Unassigned --</option>
              {teachingStaff.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} ({emp.roleTitle})
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setClassModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingAction}>
              {savingAction ? 'Saving...' : editingClass ? 'Save Changes' : 'Create Class'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
