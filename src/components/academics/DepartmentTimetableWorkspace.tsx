import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Coffee,
  Columns3,
  Edit3,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  List,
  Loader2,
  Paintbrush,
  Palette,
  Plus,
  Settings2,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  ClassRoom,
  Employee,
  School,
  Subject,
  TeachingMode,
  TimetablePeriodTemplate,
  TimetableSlot,
} from '../../types/edugap';
import {
  findTimetableConflicts,
  getClassDepartment,
  getEffectiveSchoolDepartments,
  normalizeDepartmentName,
} from '../../lib/departmentUtils';
import {
  DEFAULT_TIMETABLE_PERIODS,
  TEACHING_MODE_OPTIONS,
  getShortInitials,
  getSubjectColor,
  getSubjectTeacherForClass,
  getTeacherColor,
  getTeachingModeMeta,
} from '../../lib/timetableColors';
import {
  deleteDepartmentTimetableSlot,
  saveDepartmentTimetableConfig,
  saveDepartmentTimetableSlot,
} from '../../services/edugapService';
import { exportToExcel } from '../../lib/utils';
import { downloadDepartmentWordTemplate } from '../../lib/timetableImport';
import { Button, Card, Input, Select } from '../ui/Primitives';
import { DepartmentTimetableSheet } from './DepartmentTimetableSheet';
import { TimetableBulkImportModal } from './TimetableBulkImportModal';

interface DepartmentTimetableWorkspaceProps {
  school: School;
  classes: ClassRoom[];
  subjects: Subject[];
  timetables: TimetableSlot[];
  /** Optional school-wide slots used strictly for teacher double-booking checks (never displayed). */
  conflictTimetables?: TimetableSlot[];
  employees: Employee[];
  /** When provided, only these departments can be viewed and edited (Departmental Head scope). */
  editableDepartmentNames?: string[];
  /** Admins & Exam Officers can prepare timetables across all departments. */
  canEditAllDepartments?: boolean;
  onSlotSaved?: (slot: TimetableSlot) => void;
  onSlotDeleted?: (slotId: string) => void;
  onSchoolUpdated?: (school: School) => void;
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const ALL_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type ViewMode = 'dept_sheet' | 'class_grid' | 'teacher_grid' | 'day_master' | 'list';
type ColorMode = 'both' | 'subject' | 'teacher';

function timeMatchesPeriod(
  slot: TimetableSlot,
  period: TimetablePeriodTemplate
): boolean {
  return slot.startTime === period.startTime && slot.endTime === period.endTime;
}

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export const DepartmentTimetableWorkspace: React.FC<DepartmentTimetableWorkspaceProps> = ({
  school,
  classes,
  subjects,
  timetables,
  conflictTimetables,
  employees,
  editableDepartmentNames,
  canEditAllDepartments = false,
  onSlotSaved,
  onSlotDeleted,
  onSchoolUpdated,
}) => {
  const departments = useMemo(
    () => getEffectiveSchoolDepartments(school, classes),
    [school, classes]
  );

  const editableDeptSet = useMemo(() => {
    if (canEditAllDepartments) {
      return new Set(departments.map((d) => normalizeDepartmentName(d.name).toLowerCase()));
    }
    return new Set(
      (editableDepartmentNames || [])
        .map((n) => normalizeDepartmentName(n).toLowerCase())
        .filter(Boolean)
    );
  }, [canEditAllDepartments, departments, editableDepartmentNames]);

  // STRICT ISOLATION: Departmental Heads may ONLY see their assigned department(s).
  const visibleDepartments = useMemo(() => {
    if (canEditAllDepartments) return departments;
    return departments.filter((d) =>
      editableDeptSet.has(normalizeDepartmentName(d.name).toLowerCase())
    );
  }, [canEditAllDepartments, departments, editableDeptSet]);

  const initialDeptName = useMemo(
    () => visibleDepartments[0]?.name || '',
    [visibleDepartments]
  );

  const [selectedDeptName, setSelectedDeptName] = useState<string>(initialDeptName);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedArm, setSelectedArm] = useState<string>('A');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [selectedMasterDay, setSelectedMasterDay] = useState<string>('Monday');
  const [showSaturday, setShowSaturday] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>('dept_sheet');
  const [colorMode, setColorMode] = useState<ColorMode>('both');
  const [downloadingWord, setDownloadingWord] = useState(false);

  // Quick-Paint brush state
  const [paintSubjectId, setPaintSubjectId] = useState<string>('');
  const [paintTeacherOverride, setPaintTeacherOverride] = useState<string>('');
  const [paintingCellKey, setPaintingCellKey] = useState<string>('');

  // Modal editor state
  const [showSlotForm, setShowSlotForm] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [copyToDays, setCopyToDays] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Period schedule & teaching mode config state
  const [showPeriodEditor, setShowPeriodEditor] = useState(false);
  const [showBulkImportModal, setShowBulkImportModal] = useState(false);
  const [draftPeriods, setDraftPeriods] = useState<TimetablePeriodTemplate[]>([]);
  const [savingConfig, setSavingConfig] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (
      visibleDepartments.length === 0 ||
      !visibleDepartments.some((d) => d.name.toLowerCase() === selectedDeptName.toLowerCase())
    ) {
      setSelectedDeptName(initialDeptName);
      setShowSlotForm(false);
      setEditingSlotId(null);
      setPaintSubjectId('');
    }
  }, [visibleDepartments, selectedDeptName, initialDeptName]);

  const activeDepartment = useMemo(
    () =>
      visibleDepartments.find((d) => d.name.toLowerCase() === selectedDeptName.toLowerCase()) ||
      visibleDepartments[0],
    [visibleDepartments, selectedDeptName]
  );

  const canEditActiveDepartment = useMemo(() => {
    if (!activeDepartment) return false;
    if (canEditAllDepartments) return true;
    return editableDeptSet.has(normalizeDepartmentName(activeDepartment.name).toLowerCase());
  }, [canEditAllDepartments, activeDepartment, editableDeptSet]);

  const activeTeachingMode: TeachingMode =
    activeDepartment?.teachingMode || school.defaultTeachingMode || 'hybrid';

  const activeModeMeta = getTeachingModeMeta(activeTeachingMode);

  const periodTemplates: TimetablePeriodTemplate[] = useMemo(() => {
    const custom =
      activeDepartment?.timetablePeriods && activeDepartment.timetablePeriods.length > 0
        ? activeDepartment.timetablePeriods
        : school.timetablePeriods && school.timetablePeriods.length > 0
          ? school.timetablePeriods
          : DEFAULT_TIMETABLE_PERIODS;
    return [...custom].sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [activeDepartment?.timetablePeriods, school.timetablePeriods]);

  const daysToShow = showSaturday ? ALL_WEEKDAYS : WEEKDAYS;

  const deptClasses = useMemo(() => {
    if (!activeDepartment) return [];
    const targetLower = normalizeDepartmentName(activeDepartment.name).toLowerCase();
    return classes
      .filter(
        (c) =>
          normalizeDepartmentName(getClassDepartment(c, school, departments)).toLowerCase() ===
          targetLower
      )
      .sort((a, b) => (a.levelOrder || 0) - (b.levelOrder || 0) || a.name.localeCompare(b.name));
  }, [classes, activeDepartment, school, departments]);

  const deptClassIdSet = useMemo(() => new Set(deptClasses.map((c) => c.id)), [deptClasses]);

  const classById = useMemo(() => {
    const map = new Map<string, ClassRoom>();
    classes.forEach((c) => map.set(c.id, c));
    return map;
  }, [classes]);

  const subjectById = useMemo(() => {
    const map = new Map<string, Subject>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  const empById = useMemo(() => {
    const map = new Map<string, Employee>();
    employees.forEach((e) => map.set(e.id, e));
    return map;
  }, [employees]);

  // Reset selected class/arm/paint brush when department changes
  useEffect(() => {
    const firstCls = deptClasses[0];
    setSelectedClassId(firstCls?.id || '');
    setSelectedArm(firstCls?.arms?.[0] || 'A');
    setPaintSubjectId('');
    setPaintTeacherOverride('');
  }, [activeDepartment?.name]);

  useEffect(() => {
    if (deptClasses.length > 0 && !deptClasses.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(deptClasses[0].id);
      setSelectedArm(deptClasses[0].arms?.[0] || 'A');
    }
  }, [deptClasses, selectedClassId]);

  const activeClass = useMemo(
    () => deptClasses.find((c) => c.id === selectedClassId) || deptClasses[0],
    [deptClasses, selectedClassId]
  );

  const activeClassArms = useMemo(
    () => (activeClass?.arms?.length ? activeClass.arms : ['A']),
    [activeClass]
  );

  useEffect(() => {
    if (!activeClassArms.includes(selectedArm)) {
      setSelectedArm(activeClassArms[0] || 'A');
    }
  }, [activeClassArms, selectedArm]);

  const allConflictSlots = useMemo(
    () => (conflictTimetables && conflictTimetables.length > 0 ? conflictTimetables : timetables),
    [conflictTimetables, timetables]
  );

  const deptSlots = useMemo(() => {
    if (!activeDepartment) return [];
    const targetLower = normalizeDepartmentName(activeDepartment.name).toLowerCase();
    return timetables
      .filter((slot) => {
        if (deptClassIdSet.has(slot.classId)) return true;
        if (classById.has(slot.classId)) return false;
        const slotDept = normalizeDepartmentName(slot.department).toLowerCase();
        return Boolean(slotDept && slotDept === targetLower);
      })
      .sort((a, b) => {
        const dayDiff = ALL_WEEKDAYS.indexOf(a.day) - ALL_WEEKDAYS.indexOf(b.day);
        if (dayDiff !== 0) return dayDiff;
        return a.startTime.localeCompare(b.startTime);
      });
  }, [activeDepartment, timetables, deptClassIdSet, classById]);

  const deptSubjects = useMemo(() => {
    if (!activeDepartment) return [];
    const targetLower = normalizeDepartmentName(activeDepartment.name).toLowerCase();
    return subjects
      .filter((s) => {
        const subDept = normalizeDepartmentName(s.department).toLowerCase();
        if (subDept && subDept === targetLower) return true;
        if (Array.isArray(s.classIds) && s.classIds.some((cid) => deptClassIdSet.has(cid))) return true;
        return !subDept && (!s.classIds || s.classIds.length === 0);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [subjects, activeDepartment, deptClassIdSet]);

  const activeClassSubjects = useMemo(() => {
    const pool = canEditAllDepartments && deptSubjects.length === 0 ? subjects : deptSubjects;
    if (!activeClass) return pool;
    const matched = pool.filter(
      (s) => !s.classIds || s.classIds.length === 0 || s.classIds.includes(activeClass.id)
    );
    return matched.length > 0 ? matched : pool;
  }, [canEditAllDepartments, subjects, deptSubjects, activeClass]);

  const teachingStaff = useMemo(
    () =>
      employees
        .filter(
          (e) =>
            e.status === 'active' &&
            (e.category === 'Teaching' ||
              e.roleTitle.toLowerCase().includes('teacher') ||
              e.roleTitle.toLowerCase().includes('head') ||
              e.roleTitle.toLowerCase().includes('lecturer'))
        )
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [employees]
  );

  // Pick default teacher for Teacher Grid
  useEffect(() => {
    if (teachingStaff.length > 0 && !teachingStaff.some((t) => t.id === selectedTeacherId)) {
      const firstDeptSlotTeacher = deptSlots.find((s) => s.teacherId)?.teacherId;
      const firstClsTeacher = activeClass?.classTeacherId;
      setSelectedTeacherId(firstDeptSlotTeacher || firstClsTeacher || teachingStaff[0].id);
    }
  }, [teachingStaff, selectedTeacherId, deptSlots, activeClass?.classTeacherId]);

  /**
   * Smart teacher auto-resolution based on the department's teaching mode:
   * - class_teacher: prefer the class's homeroom Class Teacher (fallback to subject teacher)
   * - subject_based: prefer the subject's specialist teacher for that class (classTeacherMap -> teacherId)
   * - hybrid: prefer subject specialist mapped to that class, else homeroom Class Teacher
   */
  const resolveDefaultTeacherId = (
    subject?: Partial<Subject> | null,
    cls?: Partial<ClassRoom> | null
  ): string => {
    const classTeacher = cls?.classTeacherId || '';
    const subMappedForClass =
      cls?.id && subject?.classTeacherMap?.[cls.id] ? subject.classTeacherMap[cls.id] : '';
    const subPrimary = subject ? getSubjectTeacherForClass(subject, cls?.id) : '';

    if (activeTeachingMode === 'class_teacher') {
      return classTeacher || subMappedForClass || subPrimary || '';
    }
    if (activeTeachingMode === 'subject_based') {
      return subMappedForClass || subPrimary || classTeacher || '';
    }
    // hybrid
    return subMappedForClass || subPrimary || classTeacher || '';
  };

  // Slots for the active class & arm (Class Grid view)
  const activeClassSlots = useMemo(() => {
    if (!activeClass) return [];
    const armLower = selectedArm.trim().toLowerCase();
    return deptSlots.filter(
      (s) =>
        s.classId === activeClass.id &&
        (s.arm || 'A').trim().toLowerCase() === armLower
    );
  }, [deptSlots, activeClass, selectedArm]);

  // Slots outside our template rows (so custom times never disappear)
  const extraUnmatchedClassSlots = useMemo(
    () =>
      activeClassSlots.filter(
        (slot) => !periodTemplates.some((p) => !p.isBreak && timeMatchesPeriod(slot, p))
      ),
    [activeClassSlots, periodTemplates]
  );

  // Weekly load counts for Legend
  const subjectCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const source = viewMode === 'class_grid' ? activeClassSlots : deptSlots;
    source.forEach((s) => counts.set(s.subjectId, (counts.get(s.subjectId) || 0) + 1));
    return counts;
  }, [viewMode, activeClassSlots, deptSlots]);

  const teacherCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const source = viewMode === 'class_grid' ? activeClassSlots : deptSlots;
    source.forEach((s) => {
      if (s.teacherId) counts.set(s.teacherId, (counts.get(s.teacherId) || 0) + 1);
    });
    return counts;
  }, [viewMode, activeClassSlots, deptSlots]);

  // Active brush info
  const activeBrushSubject = paintSubjectId ? subjectById.get(paintSubjectId) : undefined;
  const activeBrushTeacherId = useMemo(() => {
    if (!activeBrushSubject) return '';
    if (paintTeacherOverride) return paintTeacherOverride;
    return resolveDefaultTeacherId(activeBrushSubject, activeClass);
  }, [activeBrushSubject, paintTeacherOverride, activeClass, activeTeachingMode]);

  const [slotForm, setSlotForm] = useState({
    classId: '',
    arm: 'A',
    day: 'Monday',
    startTime: '08:00',
    endTime: '08:45',
    subjectId: '',
    teacherId: '',
    room: '',
  });

  const availableSubjectsForFormClass = useMemo(() => {
    const pool = canEditAllDepartments && deptSubjects.length === 0 ? subjects : deptSubjects;
    if (!slotForm.classId) return pool;
    const matched = pool.filter(
      (s) => !s.classIds || s.classIds.length === 0 || s.classIds.includes(slotForm.classId)
    );
    return matched.length > 0 ? matched : pool;
  }, [canEditAllDepartments, subjects, deptSubjects, slotForm.classId]);

  const conflictCheck = useMemo(() => {
    if (!showSlotForm || !slotForm.classId || !slotForm.startTime || !slotForm.endTime) {
      return {};
    }
    return findTimetableConflicts(allConflictSlots, {
      id: editingSlotId || undefined,
      classId: slotForm.classId,
      arm: slotForm.arm,
      day: slotForm.day,
      startTime: slotForm.startTime,
      endTime: slotForm.endTime,
      teacherId: slotForm.teacherId || undefined,
    });
  }, [showSlotForm, allConflictSlots, editingSlotId, slotForm]);

  const isBrushTeacherBusyAt = (day: string, startTime: string, endTime: string): boolean => {
    if (!activeBrushTeacherId) return false;
    const dayLower = day.toLowerCase();
    return allConflictSlots.some(
      (slot) =>
        slot.teacherId === activeBrushTeacherId &&
        slot.day.toLowerCase() === dayLower &&
        timesOverlap(startTime, endTime, slot.startTime, slot.endTime)
    );
  };

  const handleTeachingModeChange = async (nextMode: TeachingMode) => {
    if (!canEditActiveDepartment || !activeDepartment || nextMode === activeTeachingMode) return;
    setSavingConfig(true);
    setFeedback(null);
    try {
      const res = await saveDepartmentTimetableConfig(school.id, activeDepartment.name, {
        teachingMode: nextMode,
      });
      if (res.school) onSchoolUpdated?.(res.school);
      if (nextMode === 'subject_based' && viewMode === 'class_grid') {
        setViewMode('teacher_grid');
      } else if (nextMode === 'class_teacher' && viewMode === 'teacher_grid') {
        setViewMode('class_grid');
      }
      setFeedback({
        type: 'ok',
        text: `${activeDepartment.name} is now set to ${getTeachingModeMeta(nextMode).label}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save teaching mode.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDownloadWordTemplate = async () => {
    if (!activeDepartment) return;
    setDownloadingWord(true);
    setFeedback(null);
    try {
      await downloadDepartmentWordTemplate({
        schoolName: school.name,
        schoolCode: school.schoolCode,
        departmentName: activeDepartment.name,
        deptClasses,
        subjects: canEditAllDepartments && deptSubjects.length === 0 ? subjects : deptSubjects,
        existingSlots: deptSlots,
        periods: periodTemplates,
      });
      setFeedback({
        type: 'ok',
        text: `Downloaded editable Word (.docx) template for ${activeDepartment.name}. Edit in Microsoft Word and upload back via Import Excel / Word.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to generate Word template.',
      });
    } finally {
      setDownloadingWord(false);
    }
  };

  const handleOpenPeriodEditor = () => {
    setDraftPeriods(periodTemplates.map((p) => ({ ...p })));
    setShowPeriodEditor(true);
  };

  const handleSavePeriodTemplates = async () => {
    if (!canEditActiveDepartment || !activeDepartment) return;
    const valid = draftPeriods
      .filter((p) => p.label.trim() && p.startTime && p.endTime && p.startTime < p.endTime)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    if (valid.length === 0) {
      setFeedback({ type: 'err', text: 'Add at least one period where End time is after Start time.' });
      return;
    }
    setSavingConfig(true);
    setFeedback(null);
    try {
      const res = await saveDepartmentTimetableConfig(school.id, activeDepartment.name, {
        timetablePeriods: valid,
      });
      if (res.school) onSchoolUpdated?.(res.school);
      setShowPeriodEditor(false);
      setFeedback({
        type: 'ok',
        text: `Updated bell & period schedule for ${activeDepartment.name} (${valid.length} rows).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save period schedule.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const openCreateForm = (prefill?: {
    classId?: string;
    arm?: string;
    day?: string;
    startTime?: string;
    endTime?: string;
    teacherId?: string;
  }) => {
    if (!canEditActiveDepartment || !activeDepartment) return;
    const defaultCls =
      (prefill?.classId ? deptClasses.find((c) => c.id === prefill.classId) : undefined) ||
      activeClass ||
      deptClasses[0];
    const pool = canEditAllDepartments && deptSubjects.length === 0 ? subjects : deptSubjects;
    const clsSubjects = defaultCls
      ? pool.filter((s) => !s.classIds || s.classIds.length === 0 || s.classIds.includes(defaultCls.id))
      : pool;
    const defaultSub = clsSubjects[0] || pool[0];
    const defaultTeach = prefill?.teacherId || resolveDefaultTeacherId(defaultSub, defaultCls);

    setEditingSlotId(null);
    setCopyToDays([]);
    setSlotForm({
      classId: defaultCls?.id || '',
      arm: prefill?.arm || (defaultCls?.id === activeClass?.id ? selectedArm : defaultCls?.arms?.[0] || 'A'),
      day: prefill?.day || 'Monday',
      startTime: prefill?.startTime || periodTemplates.find((p) => !p.isBreak)?.startTime || '08:00',
      endTime: prefill?.endTime || periodTemplates.find((p) => !p.isBreak)?.endTime || '08:45',
      subjectId: defaultSub?.id || '',
      teacherId: defaultTeach,
      room: '',
    });
    setFeedback(null);
    setShowSlotForm(true);
  };

  const openEditForm = (slot: TimetableSlot) => {
    if (!canEditActiveDepartment || !deptClassIdSet.has(slot.classId)) return;
    setEditingSlotId(slot.id);
    setCopyToDays([]);
    setSlotForm({
      classId: slot.classId,
      arm: slot.arm || 'A',
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      subjectId: slot.subjectId,
      teacherId: slot.teacherId || '',
      room: slot.room || '',
    });
    setFeedback(null);
    setShowSlotForm(true);
  };

  const handleQuickPaintCell = async (
    targetClass: ClassRoom,
    arm: string,
    day: string,
    period: TimetablePeriodTemplate
  ) => {
    if (!canEditActiveDepartment || !activeDepartment || !activeBrushSubject) return;
    if (!deptClassIdSet.has(targetClass.id)) return;

    const teacherId = paintTeacherOverride || resolveDefaultTeacherId(activeBrushSubject, targetClass);
    const cellKey = `${targetClass.id}_${arm}_${day}_${period.id}`;

    // Check conflicts immediately before calling server
    const check = findTimetableConflicts(allConflictSlots, {
      classId: targetClass.id,
      arm,
      day,
      startTime: period.startTime,
      endTime: period.endTime,
      teacherId: teacherId || undefined,
    });
    if (check.classConflict) {
      openEditForm(check.classConflict);
      return;
    }
    if (check.teacherConflict) {
      const busyElsewhere =
        !canEditAllDepartments && !deptClassIdSet.has(check.teacherConflict.classId);
      setFeedback({
        type: 'err',
        text: `Teacher clash: ${empById.get(teacherId)?.fullName || 'Selected teacher'} is already assigned to ${
          busyElsewhere
            ? 'another class'
            : classById.get(check.teacherConflict.classId)?.name || 'another class'
        } (${day} ${period.startTime}–${period.endTime}).`,
      });
      return;
    }

    setPaintingCellKey(cellKey);
    setFeedback(null);
    try {
      const saved = await saveDepartmentTimetableSlot(school.id, {
        department: activeDepartment.name,
        classId: targetClass.id,
        arm: arm || 'A',
        day,
        startTime: period.startTime,
        endTime: period.endTime,
        subjectId: activeBrushSubject.id,
        teacherId: teacherId || '',
      });
      onSlotSaved?.(saved);
      setFeedback({
        type: 'ok',
        text: `Added ${activeBrushSubject.name} to ${targetClass.name} (${arm}) · ${day} ${period.startTime}–${period.endTime}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to place lesson.',
      });
    } finally {
      setPaintingCellKey('');
    }
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditActiveDepartment || !activeDepartment) {
      setFeedback({ type: 'err', text: 'You can only prepare timetables for your assigned department.' });
      return;
    }
    if (!slotForm.classId || !deptClassIdSet.has(slotForm.classId)) {
      setFeedback({ type: 'err', text: `Selected class does not belong to ${activeDepartment.name}.` });
      return;
    }
    if (!slotForm.subjectId) return;
    if (slotForm.startTime >= slotForm.endTime) {
      setFeedback({ type: 'err', text: 'End time must be later than start time.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const savedPrimary = await saveDepartmentTimetableSlot(school.id, {
        ...(editingSlotId ? { id: editingSlotId } : {}),
        department: activeDepartment.name,
        classId: slotForm.classId,
        arm: slotForm.arm || 'A',
        day: slotForm.day,
        startTime: slotForm.startTime,
        endTime: slotForm.endTime,
        subjectId: slotForm.subjectId,
        teacherId: slotForm.teacherId || '',
        room: slotForm.room.trim() || undefined,
      });
      onSlotSaved?.(savedPrimary);

      let copiedCount = 0;
      const skippedDays: string[] = [];
      for (const extraDay of copyToDays) {
        if (extraDay === slotForm.day) continue;
        const clash = findTimetableConflicts(allConflictSlots, {
          classId: slotForm.classId,
          arm: slotForm.arm || 'A',
          day: extraDay,
          startTime: slotForm.startTime,
          endTime: slotForm.endTime,
          teacherId: slotForm.teacherId || undefined,
        });
        if (clash.classConflict || clash.teacherConflict) {
          skippedDays.push(extraDay.slice(0, 3));
          continue;
        }
        try {
          const copied = await saveDepartmentTimetableSlot(school.id, {
            department: activeDepartment.name,
            classId: slotForm.classId,
            arm: slotForm.arm || 'A',
            day: extraDay,
            startTime: slotForm.startTime,
            endTime: slotForm.endTime,
            subjectId: slotForm.subjectId,
            teacherId: slotForm.teacherId || '',
            room: slotForm.room.trim() || undefined,
          });
          onSlotSaved?.(copied);
          copiedCount += 1;
        } catch {
          skippedDays.push(extraDay.slice(0, 3));
        }
      }

      setShowSlotForm(false);
      setEditingSlotId(null);
      setCopyToDays([]);
      setFeedback({
        type: 'ok',
        text:
          copiedCount > 0
            ? `Saved ${savedPrimary.day} + copied to ${copiedCount} more day${copiedCount === 1 ? '' : 's'}${
                skippedDays.length ? ` (skipped conflict: ${skippedDays.join(', ')})` : ''
              }.`
            : `Saved period for ${activeDepartment.name} (${savedPrimary.day} ${savedPrimary.startTime}–${savedPrimary.endTime}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save timetable slot.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSlot = async (slot: TimetableSlot) => {
    if (!canEditActiveDepartment || !deptClassIdSet.has(slot.classId)) {
      setFeedback({ type: 'err', text: 'You can only remove periods from your assigned department.' });
      return;
    }
    setDeletingId(slot.id);
    setFeedback(null);
    try {
      await deleteDepartmentTimetableSlot(school.id, slot.id);
      onSlotDeleted?.(slot.id);
      if (editingSlotId === slot.id) {
        setShowSlotForm(false);
        setEditingSlotId(null);
      }
      setFeedback({
        type: 'ok',
        text: `Removed ${slot.day} ${slot.startTime}–${slot.endTime} period from ${activeDepartment?.name}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete timetable period.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const getTileColors = (sub?: Subject, teacher?: Employee, slot?: TimetableSlot) => {
    const sColor = getSubjectColor(sub?.id || sub?.name || slot?.subjectId || '', sub?.color);
    const tColor = getTeacherColor(teacher?.id || slot?.teacherId || '');
    if (colorMode === 'teacher') {
      return { card: tColor, badge: sColor };
    }
    return { card: sColor, badge: tColor };
  };

  const renderLessonCard = (
    slot: TimetableSlot,
    opts?: { showClassLabel?: boolean; compact?: boolean }
  ) => {
    const sub = subjectById.get(slot.subjectId);
    const teacher = empById.get(slot.teacherId);
    const cls = classById.get(slot.classId);
    const { card, badge } = getTileColors(sub, teacher, slot);

    return (
      <div
        key={slot.id}
        onClick={() => {
          if (canEditActiveDepartment && deptClassIdSet.has(slot.classId)) {
            openEditForm(slot);
          }
        }}
        className={`group relative h-full rounded-lg border ${card.bg} ${card.border} ${
          opts?.compact ? 'p-1.5' : 'p-2'
        } transition-all ${
          canEditActiveDepartment && deptClassIdSet.has(slot.classId)
            ? 'cursor-pointer hover:shadow-sm'
            : ''
        }`}
      >
        <div className="flex items-start justify-between gap-1">
          <div className={`font-semibold leading-tight ${opts?.compact ? 'text-[11px]' : 'text-xs'} ${card.text}`}>
            {sub?.name || 'Subject'}
          </div>
          {canEditActiveDepartment && deptClassIdSet.has(slot.classId) && (
            <button
              type="button"
              title="Remove period"
              disabled={deletingId === slot.id}
              onClick={(e) => {
                e.stopPropagation();
                void handleDeleteSlot(slot);
              }}
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 rounded p-0.5 text-slate-500 hover:text-rose-600 transition-opacity cursor-pointer shrink-0"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {opts?.showClassLabel && (
          <div className="mt-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate">
            {cls?.name || 'Class'} ({slot.arm || 'A'})
          </div>
        )}

        <div className="mt-1.5 flex items-center gap-1.5 min-w-0">
          <span
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8px] font-bold text-white"
            style={{ backgroundColor: badge.swatch }}
            title={colorMode === 'teacher' ? sub?.name || 'Subject' : teacher?.fullName || 'Teacher TBA'}
          >
            {colorMode === 'teacher'
              ? (sub?.code || sub?.name || 'S').slice(0, 2).toUpperCase()
              : getShortInitials(teacher?.fullName)}
          </span>
          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
            {colorMode === 'teacher'
              ? sub?.name || 'Subject'
              : teacher?.fullName || 'Teacher TBA'}
          </span>
        </div>

        {slot.room && (
          <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 truncate">
            Room: {slot.room}
          </div>
        )}
      </div>
    );
  };

  const assignedHeadEmployee = useMemo(() => {
    if (!activeDepartment) return undefined;
    if (activeDepartment.headEmployeeId) {
      return employees.find((e) => e.id === activeDepartment.headEmployeeId);
    }
    if (activeDepartment.headEmail) {
      return employees.find(
        (e) => e.email.toLowerCase() === activeDepartment.headEmail?.toLowerCase()
      );
    }
    return undefined;
  }, [activeDepartment, employees]);

  const headDisplayName =
    assignedHeadEmployee?.fullName || activeDepartment?.headName || 'Not Assigned Yet';

  const selectedFormClass = deptClasses.find((c) => c.id === slotForm.classId);
  const selectedFormArms = selectedFormClass?.arms?.length ? selectedFormClass.arms : ['A'];

  if (visibleDepartments.length === 0 || !activeDepartment) {
    return (
      <Card className="p-6 text-center space-y-2">
        <Building2 className="h-8 w-8 text-slate-400 mx-auto" />
        <h3 className="font-semibold text-sm">No Department Assigned</h3>
        <p className="text-xs text-slate-500">
          Your School Administrator has not assigned you as Departmental Head for any department yet.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Department Selector (Admins / Exam Officers only; single-dept HOD sees locked header) */}
      {visibleDepartments.length > 1 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {visibleDepartments.map((dept) => {
            const isActive = activeDepartment.name.toLowerCase() === dept.name.toLowerCase();
            const dClasses = classes.filter(
              (c) => getClassDepartment(c, school, departments).toLowerCase() === dept.name.toLowerCase()
            );
            const dClassIds = new Set(dClasses.map((c) => c.id));
            const dPeriodsCount = timetables.filter(
              (t) =>
                dClassIds.has(t.classId) ||
                (!classById.has(t.classId) &&
                  normalizeDepartmentName(t.department).toLowerCase() === dept.name.toLowerCase())
            ).length;
            const headName =
              employees.find((e) => e.id === dept.headEmployeeId)?.fullName || dept.headName;
            const modeMeta = getTeachingModeMeta(dept.teachingMode || school.defaultTeachingMode);

            return (
              <button
                key={dept.id}
                type="button"
                onClick={() => {
                  if (
                    !canEditAllDepartments &&
                    !editableDeptSet.has(normalizeDepartmentName(dept.name).toLowerCase())
                  ) {
                    return;
                  }
                  setSelectedDeptName(dept.name);
                  setShowSlotForm(false);
                }}
                className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                  isActive
                    ? 'border-emerald-700 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/35'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${
                      isActive
                        ? 'bg-emerald-800 text-white dark:bg-emerald-600'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {dept.shortCode || dept.name.slice(0, 3).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {dept.name}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums truncate">
                      {dClasses.length} class{dClasses.length === 1 ? '' : 'es'} · {dPeriodsCount} periods
                    </div>
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {modeMeta.shortLabel} · Head: <span className="font-medium text-slate-800 dark:text-slate-200">{headName || 'Unassigned'}</span>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-800 text-white text-xs font-bold dark:bg-emerald-600">
              {activeDepartment.shortCode || activeDepartment.name.slice(0, 3).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {activeDepartment.name} Department
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {deptClasses.length} class{deptClasses.length === 1 ? '' : 'es'} · {deptSlots.length} periods scheduled · {activeModeMeta.shortLabel}
              </div>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Departmental Head: <strong className="text-slate-900 dark:text-white">{headDisplayName}</strong>
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <Card className="p-5 space-y-4">
        {/* Top Row: Title + Teaching Mode Switcher + Actions */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="space-y-1 min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>{activeDepartment.name} Timetable Builder</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              {activeModeMeta.description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEditActiveDepartment && (
              <Button type="button" size="sm" variant="outline" onClick={handleOpenPeriodEditor}>
                <Settings2 className="h-3.5 w-3.5" /> Period Times
              </Button>
            )}
            {deptClasses.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={downloadingWord}
                onClick={() => void handleDownloadWordTemplate()}
              >
                {downloadingWord ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}{' '}
                Word Template
              </Button>
            )}
            {canEditActiveDepartment && deptClasses.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowBulkImportModal(true)}
              >
                <Upload className="h-3.5 w-3.5" /> Import Excel / Word
              </Button>
            )}
            {deptSlots.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToExcel(
                    deptSlots.map((s) => ({
                      Department: activeDepartment.name,
                      Day: s.day,
                      StartTime: s.startTime,
                      EndTime: s.endTime,
                      Class: classById.get(s.classId)?.name || s.classId,
                      Arm: s.arm || 'A',
                      Subject: subjectById.get(s.subjectId)?.name || s.subjectId,
                      Teacher: empById.get(s.teacherId)?.fullName || 'Unassigned',
                      Room: s.room || '',
                    })),
                    `${school.schoolCode}_${activeDepartment.name.replace(/\s+/g, '_')}_Timetable.xlsx`,
                    activeDepartment.name
                  )
                }
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
              </Button>
            )}
            {canEditActiveDepartment && deptClasses.length > 0 && (
              <Button type="button" size="sm" onClick={() => openCreateForm()}>
                <Plus className="h-3.5 w-3.5" /> Add Period
              </Button>
            )}
          </div>
        </div>

        {/* Teaching Mode Switcher + View Mode + Color Mode */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Teaching Mode */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Mode:
            </span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/80">
              {TEACHING_MODE_OPTIONS.map((opt) => {
                const active = activeTeachingMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={!canEditActiveDepartment || savingConfig}
                    title={opt.description}
                    onClick={() => void handleTeachingModeChange(opt.value)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-default ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
            {savingConfig && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700" />}
          </div>

          {/* View Mode + Color Mode */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/80">
              {[
                { key: 'dept_sheet' as ViewMode, label: 'Dept Sheet', icon: FileText },
                { key: 'class_grid' as ViewMode, label: 'Class Grid', icon: LayoutGrid },
                { key: 'teacher_grid' as ViewMode, label: 'Teacher Grid', icon: Users },
                { key: 'day_master' as ViewMode, label: 'Day Master', icon: Columns3 },
                { key: 'list' as ViewMode, label: 'List', icon: List },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setViewMode(item.key)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    viewMode === item.key
                      ? 'bg-emerald-900 text-white dark:bg-emerald-600'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <item.icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900">
              <Palette className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <select
                aria-label="Color code by"
                value={colorMode}
                onChange={(e) => setColorMode(e.target.value as ColorMode)}
                className="bg-transparent text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                <option value="both">Color: Both</option>
                <option value="subject">Color: Subject</option>
                <option value="teacher">Color: Teacher</option>
              </select>
            </div>
          </div>
        </div>

        {/* Editable Period Bell Schedule Panel */}
        {showPeriodEditor && canEditActiveDepartment && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                  Customize Daily Period &amp; Break Times ({activeDepartment.name})
                </h4>
                <p className="text-[11px] text-slate-500">
                  Set your school&apos;s exact bell schedule once — every timetable cell uses these times automatically.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setDraftPeriods((prev) => [
                      ...prev,
                      {
                        id: `p_${Date.now()}`,
                        label: `Period ${prev.filter((x) => !x.isBreak).length + 1}`,
                        startTime: prev[prev.length - 1]?.endTime || '14:30',
                        endTime: '15:15',
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Row
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowPeriodEditor(false)}
                >
                  Close
                </Button>
              </div>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {draftPeriods.map((row, idx) => (
                <div key={row.id} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <div className="col-span-4">
                    <Input
                      className="h-8 text-xs"
                      value={row.label}
                      placeholder="Period label"
                      onChange={(e) =>
                        setDraftPeriods((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                        )
                      }
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="time"
                      className="h-8 text-xs font-mono tabular-nums"
                      value={row.startTime}
                      onChange={(e) =>
                        setDraftPeriods((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, startTime: e.target.value } : x))
                        )
                      }
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="time"
                      className="h-8 text-xs font-mono tabular-nums"
                      value={row.endTime}
                      onChange={(e) =>
                        setDraftPeriods((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, endTime: e.target.value } : x))
                        )
                      }
                    />
                  </div>
                  <label className="col-span-3 flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(row.isBreak)}
                      onChange={(e) =>
                        setDraftPeriods((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, isBreak: e.target.checked } : x))
                        )
                      }
                    />
                    <span>Break / Lunch</span>
                  </label>
                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      disabled={draftPeriods.length <= 1}
                      onClick={() => setDraftPeriods((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDraftPeriods(DEFAULT_TIMETABLE_PERIODS.map((p) => ({ ...p })))}
                className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-400 cursor-pointer"
              >
                Reset to standard 7-period day
              </button>
              <Button type="button" size="sm" disabled={savingConfig} onClick={() => void handleSavePeriodTemplates()}>
                {savingConfig ? 'Saving...' : 'Save Period Schedule'}
              </Button>
            </div>
          </div>
        )}

        {/* Contextual Controls Row */}
        {deptClasses.length > 0 && viewMode !== 'dept_sheet' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-800/40">
            {viewMode === 'class_grid' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Class:</span>
                <Select
                  className="h-8 w-44 text-xs"
                  value={activeClass?.id || ''}
                  onChange={(e) => {
                    const cls = deptClasses.find((c) => c.id === e.target.value);
                    setSelectedClassId(e.target.value);
                    setSelectedArm(cls?.arms?.[0] || 'A');
                  }}
                >
                  {deptClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <Select
                  className="h-8 w-28 text-xs"
                  value={selectedArm}
                  onChange={(e) => setSelectedArm(e.target.value)}
                >
                  {activeClassArms.map((a) => (
                    <option key={a} value={a}>
                      Arm {a}
                    </option>
                  ))}
                </Select>
                {activeClass?.classTeacherId && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 pl-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: getTeacherColor(activeClass.classTeacherId).swatch }}
                    />
                    Class Teacher:{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {empById.get(activeClass.classTeacherId)?.fullName || 'Assigned'}
                    </strong>
                  </span>
                )}
              </div>
            )}

            {viewMode === 'teacher_grid' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Teacher:</span>
                <Select
                  className="h-8 w-60 text-xs"
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                >
                  {teachingStaff.map((t) => {
                    const count = allConflictSlots.filter((s) => s.teacherId === t.id).length;
                    return (
                      <option key={t.id} value={t.id}>
                        {t.fullName} ({count} period{count === 1 ? '' : 's'}/wk)
                      </option>
                    );
                  })}
                </Select>
                {selectedTeacherId && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: getTeacherColor(selectedTeacherId).swatch }}
                    />
                    <span className="font-mono tabular-nums">
                      {deptSlots.filter((s) => s.teacherId === selectedTeacherId).length} in {activeDepartment.name}
                    </span>
                  </span>
                )}
              </div>
            )}

            {viewMode === 'day_master' && (
              <div className="flex flex-wrap items-center gap-1">
                {daysToShow.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedMasterDay(d)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                      selectedMasterDay === d
                        ? 'bg-emerald-900 text-white dark:bg-emerald-600'
                        : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {d.slice(0, 3)}
                  </button>
                ))}
              </div>
            )}

            {viewMode === 'list' && (
              <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                Showing {deptSlots.length} total period{deptSlots.length === 1 ? '' : 's'} across {deptClasses.length} class{deptClasses.length === 1 ? '' : 'es'}
              </div>
            )}

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={showSaturday}
                onChange={(e) => setShowSaturday(e.target.checked)}
              />
              Include Saturday
            </label>
          </div>
        )}

        {/* Quick-Paint Subject Palette (One-Click Drawing!) */}
        {canEditActiveDepartment &&
          (viewMode === 'class_grid' || viewMode === 'day_master') &&
          deptClasses.length > 0 &&
          activeClassSubjects.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <Paintbrush className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>
                    {activeBrushSubject
                      ? `Quick-Fill Active: Click any empty cell to place ${activeBrushSubject.name}`
                      : 'Quick-Fill Palette: Pick a subject below, then click any empty time slot'}
                  </span>
                </div>
                {activeBrushSubject && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      className="h-7 w-48 text-[11px]"
                      value={paintTeacherOverride}
                      onChange={(e) => setPaintTeacherOverride(e.target.value)}
                    >
                      <option value="">
                        Auto Teacher:{' '}
                        {empById.get(resolveDefaultTeacherId(activeBrushSubject, activeClass))?.fullName ||
                          'Unassigned'}
                      </option>
                      {teachingStaff.map((t) => (
                        <option key={t.id} value={t.id}>
                          Teacher: {t.fullName}
                        </option>
                      ))}
                    </Select>
                    <button
                      type="button"
                      onClick={() => {
                        setPaintSubjectId('');
                        setPaintTeacherOverride('');
                      }}
                      className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {activeClassSubjects.map((sub) => {
                  const sColor = getSubjectColor(sub.id || sub.name, sub.color);
                  const selected = paintSubjectId === sub.id;
                  const tId = resolveDefaultTeacherId(sub, activeClass);
                  const tColor = getTeacherColor(tId);
                  const tName = empById.get(tId)?.fullName;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        if (selected) {
                          setPaintSubjectId('');
                          setPaintTeacherOverride('');
                        } else {
                          setPaintSubjectId(sub.id);
                          setPaintTeacherOverride('');
                        }
                      }}
                      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                        selected
                          ? `${sColor.bg} ${sColor.border} ${sColor.text} ring-2 ring-emerald-700/25`
                          : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-white dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: sColor.swatch }}
                      />
                      <span className="truncate max-w-[140px]">{sub.name}</span>
                      {tName && (
                        <span
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8px] font-bold text-white"
                          style={{ backgroundColor: tColor.swatch }}
                          title={tName}
                        >
                          {getShortInitials(tName)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        {/* Quick Period Create / Edit Modal */}
        {showSlotForm && canEditActiveDepartment && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <form
              onSubmit={handleSaveSlot}
              className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Clock className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  <span>{editingSlotId ? 'Edit Timetable Period' : `Add ${activeDepartment.name} Period`}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowSlotForm(false);
                    setEditingSlotId(null);
                  }}
                  className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">Class *</label>
                  <Select
                    value={slotForm.classId}
                    onChange={(e) => {
                      const cls = deptClasses.find((c) => c.id === e.target.value);
                      const sub = subjectById.get(slotForm.subjectId);
                      setSlotForm({
                        ...slotForm,
                        classId: e.target.value,
                        arm: cls?.arms?.[0] || 'A',
                        teacherId: resolveDefaultTeacherId(sub, cls) || slotForm.teacherId,
                      });
                    }}
                  >
                    {deptClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Arm</label>
                  <Select
                    value={slotForm.arm}
                    onChange={(e) => setSlotForm({ ...slotForm, arm: e.target.value })}
                  >
                    {selectedFormArms.map((a) => (
                      <option key={a} value={a}>
                        Arm {a}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Day *</label>
                  <Select
                    value={slotForm.day}
                    onChange={(e) => setSlotForm({ ...slotForm, day: e.target.value })}
                  >
                    {ALL_WEEKDAYS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Start *</label>
                  <Input
                    type="time"
                    className="font-mono tabular-nums"
                    required
                    value={slotForm.startTime}
                    onChange={(e) => setSlotForm({ ...slotForm, startTime: e.target.value })}
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">End *</label>
                  <Input
                    type="time"
                    className="font-mono tabular-nums"
                    required
                    value={slotForm.endTime}
                    onChange={(e) => setSlotForm({ ...slotForm, endTime: e.target.value })}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">Room / Lab (Optional)</label>
                  <Input
                    placeholder="e.g. Room 4 / ICT Lab"
                    value={slotForm.room}
                    onChange={(e) => setSlotForm({ ...slotForm, room: e.target.value })}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">Subject *</label>
                  <Select
                    value={slotForm.subjectId}
                    onChange={(e) => {
                      const sub = subjectById.get(e.target.value);
                      const cls = classById.get(slotForm.classId);
                      setSlotForm({
                        ...slotForm,
                        subjectId: e.target.value,
                        teacherId: resolveDefaultTeacherId(sub, cls) || slotForm.teacherId,
                      });
                    }}
                  >
                    <option value="">Select Subject</option>
                    {availableSubjectsForFormClass.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">
                    Teacher {activeTeachingMode === 'class_teacher' ? '(Class Teacher auto-filled)' : ''}
                  </label>
                  <Select
                    value={slotForm.teacherId}
                    onChange={(e) => setSlotForm({ ...slotForm, teacherId: e.target.value })}
                  >
                    <option value="">Select Teacher</option>
                    {teachingStaff.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Quick Repeat Across Days */}
              <div className="rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Also copy this same period to other days (optional):
                </div>
                <div className="flex flex-wrap gap-2">
                  {WEEKDAYS.filter((d) => d !== slotForm.day).map((d) => {
                    const checked = copyToDays.includes(d);
                    return (
                      <label key={d} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setCopyToDays((prev) =>
                              e.target.checked ? [...prev, d] : prev.filter((x) => x !== d)
                            )
                          }
                        />
                        <span>{d.slice(0, 3)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {(conflictCheck.classConflict || conflictCheck.teacherConflict) && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <div>
                    {conflictCheck.classConflict && (
                      <div>
                        <strong>Class Overlap:</strong> {selectedFormClass?.name} ({slotForm.arm}) already has a lesson from{' '}
                        {conflictCheck.classConflict.startTime} to {conflictCheck.classConflict.endTime} on {slotForm.day}.
                      </div>
                    )}
                    {conflictCheck.teacherConflict && (
                      <div>
                        <strong>Teacher Overlap:</strong> Selected teacher is already assigned to{' '}
                        {canEditAllDepartments || deptClassIdSet.has(conflictCheck.teacherConflict.classId)
                          ? classById.get(conflictCheck.teacherConflict.classId)?.name || 'another class'
                          : 'another class'}{' '}
                        from {conflictCheck.teacherConflict.startTime} to {conflictCheck.teacherConflict.endTime} on {slotForm.day}.
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  {editingSlotId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/30"
                      disabled={deletingId === editingSlotId}
                      onClick={() => {
                        const existing = deptSlots.find((s) => s.id === editingSlotId);
                        if (existing) void handleDeleteSlot(existing);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove Period
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setShowSlotForm(false);
                      setEditingSlotId(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving || Boolean(conflictCheck.classConflict || conflictCheck.teacherConflict)}
                  >
                    {saving ? 'Saving...' : editingSlotId ? 'Update Period' : copyToDays.length > 0 ? `Save & Copy (${copyToDays.length + 1} days)` : 'Save Period'}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Empty State */}
        {deptClasses.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
            No classes assigned to <strong>{activeDepartment.name}</strong> yet. Add classes in <strong>Classes &amp; Subjects</strong> first.
          </div>
        ) : viewMode === 'dept_sheet' ? (
          /* ======================== 0. PDF-STYLE DEPARTMENTAL SHEET ======================== */
          <DepartmentTimetableSheet
            school={school}
            departmentName={activeDepartment.name}
            deptClasses={deptClasses}
            subjects={canEditAllDepartments && deptSubjects.length === 0 ? subjects : deptSubjects}
            employees={teachingStaff}
            slots={deptSlots}
            periods={periodTemplates}
            selectedArm={selectedArm}
            onArmChange={setSelectedArm}
            canEdit={canEditActiveDepartment}
            onCellClick={(cls, arm, day, period, existingSlot) => {
              if (!canEditActiveDepartment) return;
              if (existingSlot) {
                openEditForm(existingSlot);
              } else {
                openCreateForm({
                  classId: cls.id,
                  arm,
                  day,
                  startTime: period.startTime,
                  endTime: period.endTime,
                });
              }
            }}
            onDownloadWord={() => void handleDownloadWordTemplate()}
            downloadingWord={downloadingWord}
          />
        ) : viewMode === 'class_grid' && activeClass ? (
          /* ======================== 1. CLASS WEEKLY PERIOD GRID ======================== */
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                    <th className="w-32 px-3 py-2.5 font-semibold text-slate-600 dark:text-slate-300">
                      Time / Period
                    </th>
                    {daysToShow.map((day) => (
                      <th
                        key={day}
                        className="px-2.5 py-2.5 font-semibold text-slate-800 dark:text-slate-100 border-l border-slate-200 dark:border-slate-800"
                      >
                        {day}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {periodTemplates.map((period) => {
                    if (period.isBreak) {
                      return (
                        <tr key={period.id} className="bg-amber-50/60 dark:bg-amber-950/20">
                          <td className="px-3 py-1.5 font-medium text-amber-900 dark:text-amber-300">
                            <div className="flex items-center gap-1.5">
                              <Coffee className="h-3.5 w-3.5 shrink-0" />
                              <span>{period.label}</span>
                            </div>
                            <div className="font-mono text-[10px] text-amber-700/80 dark:text-amber-400/80 tabular-nums">
                              {period.startTime}–{period.endTime}
                            </div>
                          </td>
                          <td
                            colSpan={daysToShow.length}
                            className="px-3 py-1.5 text-center text-[11px] font-medium text-amber-800/80 dark:text-amber-300/80 border-l border-slate-200 dark:border-slate-800"
                          >
                            {period.label}
                          </td>
                        </tr>
                      );
                    }

                    return (
                      <tr key={period.id} className="align-top">
                        <td className="px-3 py-2.5 bg-slate-50/50 dark:bg-slate-900/50">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            {period.label}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {period.startTime}–{period.endTime}
                          </div>
                        </td>
                        {daysToShow.map((day) => {
                          const slot = activeClassSlots.find(
                            (s) =>
                              s.day.toLowerCase() === day.toLowerCase() &&
                              timesOverlap(s.startTime, s.endTime, period.startTime, period.endTime)
                          );
                          const cellKey = `${activeClass.id}_${selectedArm}_${day}_${period.id}`;
                          const isPainting = paintingCellKey === cellKey;
                          const brushBusy =
                            !slot && Boolean(activeBrushSubject) && isBrushTeacherBusyAt(day, period.startTime, period.endTime);

                          return (
                            <td
                              key={day}
                              className="p-1.5 border-l border-slate-200 dark:border-slate-800 h-[78px] w-[18%]"
                            >
                              {slot ? (
                                renderLessonCard(slot)
                              ) : canEditActiveDepartment ? (
                                <button
                                  type="button"
                                  disabled={isPainting || brushBusy}
                                  onClick={() => {
                                    if (activeBrushSubject) {
                                      void handleQuickPaintCell(activeClass, selectedArm, day, period);
                                    } else {
                                      openCreateForm({
                                        classId: activeClass.id,
                                        arm: selectedArm,
                                        day,
                                        startTime: period.startTime,
                                        endTime: period.endTime,
                                      });
                                    }
                                  }}
                                  className={`h-full w-full min-h-[64px] rounded-lg border border-dashed text-[11px] font-medium transition-colors flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:cursor-not-allowed ${
                                    brushBusy
                                      ? 'border-amber-300 bg-amber-50/70 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/25 dark:text-amber-300'
                                      : activeBrushSubject
                                        ? 'border-emerald-300 bg-emerald-50/30 text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/15 dark:text-emerald-300 dark:hover:bg-emerald-950/35'
                                        : 'border-slate-200 text-slate-400 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-600 dark:border-slate-800 dark:hover:bg-slate-800/40'
                                  }`}
                                >
                                  {isPainting ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : brushBusy ? (
                                    <span>Teacher Busy</span>
                                  ) : activeBrushSubject ? (
                                    <span>+ {activeBrushSubject.code || activeBrushSubject.name.slice(0, 8)}</span>
                                  ) : (
                                    <span className="opacity-0 hover:opacity-100 focus:opacity-100">+ Add</span>
                                  )}
                                </button>
                              ) : (
                                <div className="h-full min-h-[64px] rounded-lg bg-slate-50/40 dark:bg-slate-900/20" />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {extraUnmatchedClassSlots.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Custom-time periods (outside default bell schedule):
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {extraUnmatchedClassSlots.map((slot) => (
                    <div key={slot.id} className="space-y-1">
                      <div className="text-[10px] font-mono text-slate-500 tabular-nums">
                        {slot.day} · {slot.startTime}–{slot.endTime}
                      </div>
                      {renderLessonCard(slot, { compact: true })}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : viewMode === 'teacher_grid' ? (
          /* ======================== 2. TEACHER WEEKLY MATRIX (SUBJECT-BASED) ======================== */
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                  <th className="w-32 px-3 py-2.5 font-semibold text-slate-600 dark:text-slate-300">
                    Time / Period
                  </th>
                  {daysToShow.map((day) => (
                    <th
                      key={day}
                      className="px-2.5 py-2.5 font-semibold text-slate-800 dark:text-slate-100 border-l border-slate-200 dark:border-slate-800"
                    >
                      {day}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {periodTemplates.map((period) => {
                  if (period.isBreak) {
                    return (
                      <tr key={period.id} className="bg-amber-50/60 dark:bg-amber-950/20">
                        <td className="px-3 py-1.5 font-medium text-amber-900 dark:text-amber-300">
                          {period.label}
                        </td>
                        <td
                          colSpan={daysToShow.length}
                          className="px-3 py-1.5 text-center text-[11px] font-medium text-amber-800/80 dark:text-amber-300/80 border-l border-slate-200 dark:border-slate-800"
                        >
                          {period.startTime}–{period.endTime}
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={period.id} className="align-top">
                      <td className="px-3 py-2.5 bg-slate-50/50 dark:bg-slate-900/50">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {period.label}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {period.startTime}–{period.endTime}
                        </div>
                      </td>
                      {daysToShow.map((day) => {
                        const deptMatch = deptSlots.find(
                          (s) =>
                            s.teacherId === selectedTeacherId &&
                            s.day.toLowerCase() === day.toLowerCase() &&
                            timesOverlap(s.startTime, s.endTime, period.startTime, period.endTime)
                        );
                        const busyElsewhere =
                          !deptMatch &&
                          Boolean(selectedTeacherId) &&
                          allConflictSlots.some(
                            (s) =>
                              s.teacherId === selectedTeacherId &&
                              s.day.toLowerCase() === day.toLowerCase() &&
                              timesOverlap(s.startTime, s.endTime, period.startTime, period.endTime)
                          );

                        return (
                          <td
                            key={day}
                            className="p-1.5 border-l border-slate-200 dark:border-slate-800 h-[76px] w-[18%]"
                          >
                            {deptMatch ? (
                              renderLessonCard(deptMatch, { showClassLabel: true, compact: true })
                            ) : busyElsewhere ? (
                              <div className="h-full min-h-[62px] rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-1.5 flex items-center justify-center text-center text-[11px] font-medium text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/25 dark:text-amber-300">
                                Teaching in another department
                              </div>
                            ) : canEditActiveDepartment ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openCreateForm({
                                    day,
                                    startTime: period.startTime,
                                    endTime: period.endTime,
                                    teacherId: selectedTeacherId,
                                  })
                                }
                                className="h-full w-full min-h-[62px] rounded-lg border border-dashed border-slate-200 text-[11px] text-slate-400 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-600 dark:border-slate-800 dark:hover:bg-slate-800/40 cursor-pointer"
                              >
                                Free · + Assign
                              </button>
                            ) : (
                              <div className="h-full min-h-[62px] rounded-lg bg-slate-50/40 flex items-center justify-center text-[11px] text-slate-400">
                                Free
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : viewMode === 'day_master' ? (
          /* ======================== 3. DAY MASTER VIEW (ALL CLASSES SIDE BY SIDE) ======================== */
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                  <th className="w-32 px-3 py-2.5 font-semibold text-slate-600 dark:text-slate-300">
                    {selectedMasterDay}
                  </th>
                  {deptClasses.map((cls) => (
                    <th
                      key={cls.id}
                      className="px-2.5 py-2.5 font-semibold text-slate-800 dark:text-slate-100 border-l border-slate-200 dark:border-slate-800"
                    >
                      <div>{cls.name}</div>
                      {cls.classTeacherId && (
                        <div className="text-[10px] font-normal text-slate-500 truncate">
                          {empById.get(cls.classTeacherId)?.fullName}
                        </div>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {periodTemplates.map((period) => {
                  if (period.isBreak) {
                    return (
                      <tr key={period.id} className="bg-amber-50/60 dark:bg-amber-950/20">
                        <td className="px-3 py-1.5 font-medium text-amber-900 dark:text-amber-300">
                          {period.label}
                        </td>
                        <td
                          colSpan={deptClasses.length}
                          className="px-3 py-1.5 text-center text-[11px] font-medium text-amber-800/80 dark:text-amber-300/80 border-l border-slate-200 dark:border-slate-800"
                        >
                          {period.startTime}–{period.endTime}
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={period.id} className="align-top">
                      <td className="px-3 py-2.5 bg-slate-50/50 dark:bg-slate-900/50">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {period.label}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {period.startTime}–{period.endTime}
                        </div>
                      </td>
                      {deptClasses.map((cls) => {
                        const clsSlot = deptSlots.find(
                          (s) =>
                            s.classId === cls.id &&
                            s.day.toLowerCase() === selectedMasterDay.toLowerCase() &&
                            timesOverlap(s.startTime, s.endTime, period.startTime, period.endTime)
                        );
                        const defaultArm = cls.arms?.[0] || 'A';
                        const cellKey = `${cls.id}_${defaultArm}_${selectedMasterDay}_${period.id}`;
                        const isPainting = paintingCellKey === cellKey;
                        const brushBusy =
                          !clsSlot &&
                          Boolean(activeBrushSubject) &&
                          isBrushTeacherBusyAt(selectedMasterDay, period.startTime, period.endTime);

                        return (
                          <td
                            key={cls.id}
                            className="p-1.5 border-l border-slate-200 dark:border-slate-800 h-[76px] min-w-[140px]"
                          >
                            {clsSlot ? (
                              renderLessonCard(clsSlot, { compact: true })
                            ) : canEditActiveDepartment ? (
                              <button
                                type="button"
                                disabled={isPainting || brushBusy}
                                onClick={() => {
                                  if (activeBrushSubject) {
                                    void handleQuickPaintCell(cls, defaultArm, selectedMasterDay, period);
                                  } else {
                                    openCreateForm({
                                      classId: cls.id,
                                      arm: defaultArm,
                                      day: selectedMasterDay,
                                      startTime: period.startTime,
                                      endTime: period.endTime,
                                    });
                                  }
                                }}
                                className={`h-full w-full min-h-[62px] rounded-lg border border-dashed text-[11px] font-medium cursor-pointer disabled:cursor-not-allowed ${
                                  brushBusy
                                    ? 'border-amber-300 bg-amber-50/70 text-amber-800'
                                    : activeBrushSubject
                                      ? 'border-emerald-300 bg-emerald-50/30 text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300'
                                      : 'border-slate-200 text-slate-400 hover:border-slate-400 hover:bg-slate-50 dark:border-slate-800'
                                }`}
                              >
                                {isPainting ? '...' : brushBusy ? 'Busy' : activeBrushSubject ? `+ ${activeBrushSubject.code || 'Add'}` : '+'}
                              </button>
                            ) : (
                              <div className="h-full min-h-[62px]" />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* ======================== 4. LIST VIEW ======================== */
          <div className="overflow-x-auto">
            {deptSlots.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                No timetable periods scheduled yet for <strong>{activeDepartment.name}</strong>.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Day</th>
                    <th className="py-2 pr-4">Time</th>
                    <th className="py-2 pr-4">Class</th>
                    <th className="py-2 pr-4">Subject</th>
                    <th className="py-2 pr-4">Teacher</th>
                    <th className="py-2 pr-4">Room</th>
                    {canEditActiveDepartment && <th className="py-2 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {deptSlots.map((slot) => {
                    const sub = subjectById.get(slot.subjectId);
                    const tch = empById.get(slot.teacherId);
                    const sColor = getSubjectColor(sub?.id || sub?.name || slot.subjectId, sub?.color);
                    const tColor = getTeacherColor(tch?.id || slot.teacherId);
                    return (
                      <tr key={slot.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 pr-4 font-medium">{slot.day}</td>
                        <td className="py-2.5 pr-4 font-mono tabular-nums">
                          {slot.startTime}–{slot.endTime}
                        </td>
                        <td className="py-2.5 pr-4">
                          {classById.get(slot.classId)?.name || slot.classId} ({slot.arm || 'A'})
                        </td>
                        <td className="py-2.5 pr-4">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                              style={{ backgroundColor: sColor.swatch }}
                            />
                            {sub?.name || slot.subjectId}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: tColor.swatch }}
                            />
                            {tch?.fullName || '—'}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-slate-500">{slot.room || '—'}</td>
                        {canEditActiveDepartment && (
                          <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                            <Button size="sm" variant="ghost" onClick={() => openEditForm(slot)}>
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={deletingId === slot.id}
                              onClick={() => void handleDeleteSlot(slot)}
                              className="text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Color Legend Strip (Subjects & Teachers with Period Counts) */}
        {(subjectCounts.size > 0 || teacherCounts.size > 0) && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            {colorMode !== 'teacher' && subjectCounts.size > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-800 dark:text-slate-100">Subjects:</span>
                {Array.from(subjectCounts.entries()).map(([subId, cnt]) => {
                  const sub = subjectById.get(subId);
                  const col = getSubjectColor(sub?.id || sub?.name || subId, sub?.color);
                  return (
                    <span key={subId} className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: col.swatch }}
                      />
                      <span>{sub?.name || 'Subject'}</span>
                      <span className="font-mono text-slate-400 tabular-nums">({cnt})</span>
                    </span>
                  );
                })}
              </div>
            )}
            {teacherCounts.size > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1">
                  <UserCheck className="h-3 w-3 text-slate-400" />
                  Teachers:
                </span>
                {Array.from(teacherCounts.entries()).map(([tId, cnt]) => {
                  const tch = empById.get(tId);
                  const col = getTeacherColor(tId);
                  return (
                    <button
                      key={tId}
                      type="button"
                      onClick={() => {
                        setSelectedTeacherId(tId);
                        setViewMode('teacher_grid');
                      }}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      title="View this teacher's weekly timetable"
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: col.swatch }}
                      />
                      <span>{tch?.fullName || 'Teacher'}</span>
                      <span className="font-mono text-slate-400 tabular-nums">({cnt})</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Card>

      {canEditActiveDepartment && activeDepartment && (
        <TimetableBulkImportModal
          open={showBulkImportModal}
          onClose={() => setShowBulkImportModal(false)}
          school={school}
          departmentName={activeDepartment.name}
          teachingMode={activeTeachingMode}
          deptClasses={deptClasses}
          subjects={canEditAllDepartments && deptSubjects.length === 0 ? subjects : deptSubjects}
          employees={teachingStaff}
          periods={periodTemplates}
          existingConflictSlots={allConflictSlots}
          defaultClassId={selectedClassId}
          defaultArm={selectedArm}
          canEditAllDepartments={canEditAllDepartments}
          onImported={({ savedSlots, replacedSlotIds, skippedCount, fileName }) => {
            replacedSlotIds.forEach((id) => onSlotDeleted?.(id));
            savedSlots.forEach((slot) => onSlotSaved?.(slot));
            setFeedback({
              type: 'ok',
              text: `Imported ${savedSlots.length} period${savedSlots.length === 1 ? '' : 's'} from ${fileName}${
                replacedSlotIds.length ? ` (replaced ${replacedSlotIds.length})` : ''
              }${skippedCount ? ` · skipped ${skippedCount}` : ''}.`,
            });
          }}
        />
      )}
    </div>
  );
};
