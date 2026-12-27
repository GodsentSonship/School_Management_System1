import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  FileSpreadsheet,
  LayoutGrid,
  List,
  Plus,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type {
  ClassRoom,
  Employee,
  School,
  Subject,
  TimetableSlot,
} from '../../types/edugap';
import {
  findTimetableConflicts,
  getClassDepartment,
  getEffectiveSchoolDepartments,
  normalizeDepartmentName,
} from '../../lib/departmentUtils';
import {
  deleteDepartmentTimetableSlot,
  saveDepartmentTimetableSlot,
} from '../../services/edugapService';
import { exportToExcel } from '../../lib/utils';
import { Button, Card, Input, Select } from '../ui/Primitives';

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
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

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
  // Under no circumstances are other departments rendered or selectable.
  const visibleDepartments = useMemo(() => {
    if (canEditAllDepartments) return departments;
    return departments.filter((d) =>
      editableDeptSet.has(normalizeDepartmentName(d.name).toLowerCase())
    );
  }, [canEditAllDepartments, departments, editableDeptSet]);

  const initialDeptName = useMemo(() => {
    return visibleDepartments[0]?.name || '';
  }, [visibleDepartments]);

  const [selectedDeptName, setSelectedDeptName] = useState<string>(initialDeptName);
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showSlotForm, setShowSlotForm] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (
      visibleDepartments.length === 0 ||
      !visibleDepartments.some((d) => d.name.toLowerCase() === selectedDeptName.toLowerCase())
    ) {
      setSelectedDeptName(initialDeptName);
      setShowSlotForm(false);
      setEditingSlotId(null);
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

  const deptClasses = useMemo(() => {
    if (!activeDepartment) return [];
    const targetLower = normalizeDepartmentName(activeDepartment.name).toLowerCase();
    return classes
      .filter((c) => normalizeDepartmentName(getClassDepartment(c, school, departments)).toLowerCase() === targetLower)
      .sort((a, b) => (a.levelOrder || 0) - (b.levelOrder || 0) || a.name.localeCompare(b.name));
  }, [classes, activeDepartment, school, departments]);

  const deptClassIdSet = useMemo(() => new Set(deptClasses.map((c) => c.id)), [deptClasses]);

  const classById = useMemo(() => {
    const map = new Map<string, ClassRoom>();
    classes.forEach((c) => map.set(c.id, c));
    return map;
  }, [classes]);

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
      .filter((slot) => selectedClassFilter === 'all' || slot.classId === selectedClassFilter)
      .sort((a, b) => {
        const dayDiff = WEEKDAYS.indexOf(a.day) - WEEKDAYS.indexOf(b.day);
        if (dayDiff !== 0) return dayDiff;
        return a.startTime.localeCompare(b.startTime);
      });
  }, [activeDepartment, timetables, deptClassIdSet, classById, selectedClassFilter]);

  const deptSubjects = useMemo(() => {
    if (canEditAllDepartments) return subjects;
    if (!activeDepartment) return [];
    const targetLower = normalizeDepartmentName(activeDepartment.name).toLowerCase();
    return subjects.filter((s) => {
      const subDept = normalizeDepartmentName(s.department).toLowerCase();
      if (subDept && subDept === targetLower) return true;
      if (Array.isArray(s.classIds) && s.classIds.some((cid) => deptClassIdSet.has(cid))) return true;
      return !subDept && (!s.classIds || s.classIds.length === 0);
    });
  }, [canEditAllDepartments, subjects, activeDepartment, deptClassIdSet]);

  const teachingStaff = useMemo(
    () =>
      employees.filter(
        (e) =>
          e.status === 'active' &&
          (e.category === 'Teaching' || e.roleTitle.toLowerCase().includes('teacher') || e.roleTitle.toLowerCase().includes('head'))
      ),
    [employees]
  );

  const [slotForm, setSlotForm] = useState({
    classId: '',
    arm: 'A',
    day: 'Monday',
    startTime: '08:00',
    endTime: '09:00',
    subjectId: '',
    teacherId: '',
    room: '',
  });

  useEffect(() => {
    setSelectedClassFilter('all');
    const firstCls = deptClasses[0];
    setSlotForm((prev) => ({
      ...prev,
      classId: firstCls?.id || '',
      arm: firstCls?.arms?.[0] || 'A',
    }));
  }, [activeDepartment?.name]);

  const availableSubjectsForFormClass = useMemo(() => {
    const pool = canEditAllDepartments ? subjects : deptSubjects;
    if (!slotForm.classId) return pool;
    const matched = pool.filter((s) => !s.classIds || s.classIds.length === 0 || s.classIds.includes(slotForm.classId));
    return matched.length > 0 ? matched : pool;
  }, [canEditAllDepartments, subjects, deptSubjects, slotForm.classId]);

  const conflictCheck = useMemo(() => {
    if (!showSlotForm || !slotForm.classId || !slotForm.startTime || !slotForm.endTime) {
      return {};
    }
    const pool = conflictTimetables && conflictTimetables.length > 0 ? conflictTimetables : timetables;
    return findTimetableConflicts(pool, {
      id: editingSlotId || undefined,
      classId: slotForm.classId,
      arm: slotForm.arm,
      day: slotForm.day,
      startTime: slotForm.startTime,
      endTime: slotForm.endTime,
      teacherId: slotForm.teacherId || undefined,
    });
  }, [showSlotForm, conflictTimetables, timetables, editingSlotId, slotForm]);

  const openCreateForm = () => {
    if (!canEditActiveDepartment || !activeDepartment) return;
    const defaultCls =
      (selectedClassFilter !== 'all' ? deptClasses.find((c) => c.id === selectedClassFilter) : undefined) ||
      deptClasses[0];
    const pool = canEditAllDepartments ? subjects : deptSubjects;
    const clsSubjects = defaultCls
      ? pool.filter((s) => !s.classIds || s.classIds.length === 0 || s.classIds.includes(defaultCls.id))
      : pool;
    const defaultSub = clsSubjects[0] || pool[0];
    setEditingSlotId(null);
    setSlotForm({
      classId: defaultCls?.id || '',
      arm: defaultCls?.arms?.[0] || 'A',
      day: 'Monday',
      startTime: '08:00',
      endTime: '09:00',
      subjectId: defaultSub?.id || '',
      teacherId: defaultSub?.teacherId || defaultCls?.classTeacherId || '',
      room: '',
    });
    setFeedback(null);
    setShowSlotForm(true);
  };

  const openEditForm = (slot: TimetableSlot) => {
    if (!canEditActiveDepartment || !deptClassIdSet.has(slot.classId)) return;
    setEditingSlotId(slot.id);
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
      const saved = await saveDepartmentTimetableSlot(school.id, {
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
      onSlotSaved?.(saved);
      setShowSlotForm(false);
      setEditingSlotId(null);
      setFeedback({
        type: 'ok',
        text: `Saved period for ${activeDepartment.name} (${saved.day} ${saved.startTime}–${saved.endTime}).`,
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
    <div className="space-y-5">
      {/* Department Tabs (Admins / Exam Officers or multi-department assignment only) */}
      {visibleDepartments.length > 1 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {visibleDepartments.map((dept) => {
            const isActive = activeDepartment?.name.toLowerCase() === dept.name.toLowerCase();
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
            const isEditable = canEditAllDepartments || editableDeptSet.has(dept.name.toLowerCase());
            const headName =
              employees.find((e) => e.id === dept.headEmployeeId)?.fullName || dept.headName;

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
                    ? 'border-emerald-700 bg-emerald-50/80 ring-2 ring-emerald-700/15 dark:border-emerald-500 dark:bg-emerald-950/35'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${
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
                      <div className="text-[11px] text-slate-500 truncate">
                        {dClasses.length} class{dClasses.length === 1 ? '' : 'es'} · {dPeriodsCount} periods
                      </div>
                    </div>
                  </div>
                  {isEditable && (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 shrink-0">
                      Can Edit
                    </span>
                  )}
                </div>
                <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 truncate">
                  Head: <strong className="text-slate-900 dark:text-slate-200">{headName || 'Unassigned'}</strong>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-700/30 bg-emerald-50/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 dark:border-emerald-700/50 dark:bg-emerald-950/30">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-800 text-white text-[10px] font-bold dark:bg-emerald-600">
              {activeDepartment.shortCode || activeDepartment.name.slice(0, 3).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {activeDepartment.name} Department
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                {deptClasses.length} class{deptClasses.length === 1 ? '' : 'es'} · {deptSlots.length} periods scheduled
              </div>
            </div>
          </div>
          <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-200">
            Assigned Department Only
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Active Department Header & Controls */}
      <Card className="p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {activeDepartment?.name} Department Timetable
              </h3>
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <UserCheck className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                Departmental Head: {headDisplayName}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {activeDepartment?.description || 'Weekly teaching periods prepared by the Departmental Head for classes in this department.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              className="h-8 w-44 text-xs"
              value={selectedClassFilter}
              onChange={(e) => setSelectedClassFilter(e.target.value)}
            >
              <option value="all">All {activeDepartment?.name} Classes ({deptClasses.length})</option>
              {deptClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>

            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-emerald-900 text-white dark:bg-emerald-600'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" /> Weekly Grid
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-emerald-900 text-white dark:bg-emerald-600'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <List className="h-3.5 w-3.5" /> List
              </button>
            </div>

            {deptSlots.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToExcel(
                    deptSlots.map((s) => ({
                      Department: activeDepartment?.name || '',
                      Day: s.day,
                      StartTime: s.startTime,
                      EndTime: s.endTime,
                      Class: classes.find((c) => c.id === s.classId)?.name || s.classId,
                      Arm: s.arm || 'A',
                      Subject: subjects.find((sub) => sub.id === s.subjectId)?.name || s.subjectId,
                      Teacher: employees.find((e) => e.id === s.teacherId)?.fullName || 'Unassigned',
                      Room: s.room || '',
                    })),
                    `${school.schoolCode}_${(activeDepartment?.name || 'Department').replace(/\s+/g, '_')}_Timetable.xlsx`,
                    activeDepartment?.name || 'Timetable'
                  )
                }
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
              </Button>
            )}

            {canEditActiveDepartment && deptClasses.length > 0 && (
              <Button type="button" size="sm" onClick={openCreateForm}>
                <Plus className="h-3.5 w-3.5" /> Schedule Period
              </Button>
            )}
          </div>
        </div>

        {!canEditActiveDepartment && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            Read-only view: Timetable preparation for <strong>{activeDepartment?.name}</strong> is managed by its Departmental Head (<strong>{headDisplayName}</strong>) or the School Administrator.
          </div>
        )}

        {/* Departmental Timetable Period Form */}
        {showSlotForm && canEditActiveDepartment && (
          <form
            onSubmit={handleSaveSlot}
            className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-4 dark:border-emerald-900/60 dark:bg-emerald-950/20"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                {editingSlotId ? 'Edit Timetable Period' : `Prepare ${activeDepartment?.name} Timetable Period`}
              </div>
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">
                  Class ({activeDepartment?.name}) *
                </label>
                <Select
                  value={slotForm.classId}
                  onChange={(e) => {
                    const cls = deptClasses.find((c) => c.id === e.target.value);
                    setSlotForm({
                      ...slotForm,
                      classId: e.target.value,
                      arm: cls?.arms?.[0] || 'A',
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
                <label className="block font-semibold mb-1">Arm / Stream</label>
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
                <label className="block font-semibold mb-1">Day of Week *</label>
                <Select
                  value={slotForm.day}
                  onChange={(e) => setSlotForm({ ...slotForm, day: e.target.value })}
                >
                  {WEEKDAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Start *</label>
                  <Input
                    type="time"
                    required
                    value={slotForm.startTime}
                    onChange={(e) => setSlotForm({ ...slotForm, startTime: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">End *</label>
                  <Input
                    type="time"
                    required
                    value={slotForm.endTime}
                    onChange={(e) => setSlotForm({ ...slotForm, endTime: e.target.value })}
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Subject *</label>
                <Select
                  value={slotForm.subjectId}
                  onChange={(e) => {
                    const sub = subjects.find((s) => s.id === e.target.value);
                    setSlotForm({
                      ...slotForm,
                      subjectId: e.target.value,
                      teacherId: sub?.teacherId || slotForm.teacherId,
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

              <div>
                <label className="block font-semibold mb-1">Assigned Teacher</label>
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

              <div>
                <label className="block font-semibold mb-1">Room / Lab (Optional)</label>
                <Input
                  placeholder="e.g. Room 4 / ICT Lab"
                  value={slotForm.room}
                  onChange={(e) => setSlotForm({ ...slotForm, room: e.target.value })}
                />
              </div>
            </div>

            {(conflictCheck.classConflict || conflictCheck.teacherConflict) && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                <div>
                  {conflictCheck.classConflict && (
                    <div>
                      <strong>Class Overlap:</strong> {selectedFormClass?.name} ({slotForm.arm}) already has a lesson from {conflictCheck.classConflict.startTime} to {conflictCheck.classConflict.endTime} on {slotForm.day}.
                    </div>
                  )}
                  {conflictCheck.teacherConflict && (
                    <div>
                      <strong>Teacher Overlap:</strong> Selected teacher is already assigned to{' '}
                      {canEditAllDepartments || deptClassIdSet.has(conflictCheck.teacherConflict.classId)
                        ? classes.find((c) => c.id === conflictCheck.teacherConflict?.classId)?.name || 'another class'
                        : 'another class'}{' '}
                      from {conflictCheck.teacherConflict.startTime} to {conflictCheck.teacherConflict.endTime} on {slotForm.day}.
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button
                type="submit"
                size="sm"
                disabled={saving || Boolean(conflictCheck.classConflict || conflictCheck.teacherConflict)}
              >
                <Plus className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : editingSlotId ? 'Update Period' : 'Save Period to Department Timetable'}
              </Button>
            </div>
          </form>
        )}

        {deptClasses.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
            No classes assigned to <strong>{activeDepartment?.name}</strong> yet. Add classes or upload your class Excel workbook in <strong>Classes &amp; Subjects</strong>.
          </div>
        ) : deptSlots.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
            <CalendarDays className="mx-auto h-7 w-7 text-slate-400 mb-2" />
            No timetable periods prepared yet for <strong>{activeDepartment?.name}</strong>.
            {canEditActiveDepartment && ' Click "Schedule Period" above to begin.'}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {WEEKDAYS.slice(0, 5).map((day) => {
              const daySlots = deptSlots.filter((s) => s.day.toLowerCase() === day.toLowerCase());
              return (
                <div
                  key={day}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">{day}</span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {daySlots.length} {daySlots.length === 1 ? 'period' : 'periods'}
                    </span>
                  </div>
                  {daySlots.length === 0 ? (
                    <p className="text-[11px] text-slate-400 py-3 text-center">No periods</p>
                  ) : (
                    <div className="space-y-2">
                      {daySlots.map((slot) => {
                        const clsName = classes.find((c) => c.id === slot.classId)?.name || 'Class';
                        const subName = subjects.find((s) => s.id === slot.subjectId)?.name || 'Subject';
                        const teacherName = employees.find((e) => e.id === slot.teacherId)?.fullName;
                        return (
                          <div
                            key={slot.id}
                            className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs space-y-1 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                {slot.startTime}–{slot.endTime}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {clsName} ({slot.arm || 'A'})
                              </span>
                            </div>
                            <div className="font-semibold text-slate-900 dark:text-white leading-tight">
                              {subName}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {teacherName || 'Teacher TBA'}
                              {slot.room ? ` · ${slot.room}` : ''}
                            </div>
                            {canEditActiveDepartment && (
                              <div className="flex items-center justify-end gap-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                                <button
                                  type="button"
                                  onClick={() => openEditForm(slot)}
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Edit3 className="h-3 w-3" /> Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingId === slot.id}
                                  onClick={() => handleDeleteSlot(slot)}
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" /> Delete
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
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
                {deptSlots.map((slot) => (
                  <tr key={slot.id}>
                    <td className="py-2.5 pr-4 font-medium">{slot.day}</td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums">
                      {slot.startTime} - {slot.endTime}
                    </td>
                    <td className="py-2.5 pr-4">
                      {classes.find((c) => c.id === slot.classId)?.name || slot.classId} ({slot.arm || 'A'})
                    </td>
                    <td className="py-2.5 pr-4 font-medium">
                      {subjects.find((s) => s.id === slot.subjectId)?.name || slot.subjectId}
                    </td>
                    <td className="py-2.5 pr-4">
                      {employees.find((e) => e.id === slot.teacherId)?.fullName || '—'}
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
                          onClick={() => handleDeleteSlot(slot)}
                          className="text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
