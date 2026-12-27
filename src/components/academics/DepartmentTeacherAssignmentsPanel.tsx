import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  GraduationCap,
  Loader2,
  Send,
  Trash2,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react';
import type {
  ClassRoom,
  Employee,
  School,
  Subject,
  TeacherAssignmentRequest,
} from '../../types/edugap';
import {
  getClassDepartment,
  getEffectiveSchoolDepartments,
  normalizeDepartmentName,
} from '../../lib/departmentUtils';
import { getSubjectTeacherForClass } from '../../lib/timetableColors';
import {
  cancelTeacherAssignmentRequest,
  reviewTeacherAssignmentRequest,
  submitTeacherAssignmentRequest,
} from '../../services/edugapService';
import { Button, Card, Input, Select } from '../ui/Primitives';

interface DepartmentTeacherAssignmentsPanelProps {
  mode: 'hod' | 'admin';
  school: School;
  classes: ClassRoom[];
  subjects: Subject[];
  employees: Employee[];
  /** For 'hod' mode: restrict nominations to these headed department names. */
  headedDepartmentNames?: string[];
  /** Admin preview inside Teacher Portal allows nominating across all departments. */
  canManageAllDepartments?: boolean;
  onSchoolUpdated?: (school: School) => void;
}

export const DepartmentTeacherAssignmentsPanel: React.FC<DepartmentTeacherAssignmentsPanelProps> = ({
  mode,
  school,
  classes,
  subjects,
  employees,
  headedDepartmentNames = [],
  canManageAllDepartments = false,
  onSchoolUpdated,
}) => {
  const departments = useMemo(
    () => getEffectiveSchoolDepartments(school, classes),
    [school, classes]
  );

  const manageableDepts = useMemo(() => {
    if (mode === 'admin' || canManageAllDepartments) return departments;
    const allowedSet = new Set(
      headedDepartmentNames.map((n) => normalizeDepartmentName(n).toLowerCase())
    );
    return departments.filter((d) =>
      allowedSet.has(normalizeDepartmentName(d.name).toLowerCase())
    );
  }, [mode, canManageAllDepartments, departments, headedDepartmentNames]);

  const [selectedDeptName, setSelectedDeptName] = useState<string>('');
  const activeDeptName = useMemo(() => {
    if (
      selectedDeptName &&
      manageableDepts.some((d) => d.name.toLowerCase() === selectedDeptName.toLowerCase())
    ) {
      return selectedDeptName;
    }
    return manageableDepts[0]?.name || '';
  }, [selectedDeptName, manageableDepts]);

  const teachingStaff = useMemo(
    () =>
      employees.filter((e) => e.status === 'active').sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [employees]
  );

  const empById = useMemo(() => {
    const map = new Map<string, Employee>();
    employees.forEach((e) => map.set(e.id, e));
    return map;
  }, [employees]);

  const allRequests: TeacherAssignmentRequest[] = useMemo(() => {
    const raw = Array.isArray(school.teacherAssignmentRequests)
      ? school.teacherAssignmentRequests
      : [];
    return [...raw].sort((a, b) => String(b.requestedAt || '').localeCompare(String(a.requestedAt || '')));
  }, [school.teacherAssignmentRequests]);

  const [classDraftTeacher, setClassDraftTeacher] = useState<Record<string, string>>({});
  const [subjectDraftTeacher, setSubjectDraftTeacher] = useState<Record<string, string>>({});
  const [nominationNote, setNominationNote] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [busyKey, setBusyKey] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeDeptNorm = normalizeDepartmentName(activeDeptName).toLowerCase();

  const deptClasses = useMemo(() => {
    if (!activeDeptNorm) return [];
    return classes.filter(
      (c) => normalizeDepartmentName(getClassDepartment(c, school, departments)).toLowerCase() === activeDeptNorm
    );
  }, [classes, school, departments, activeDeptNorm]);

  const deptClassIdSet = useMemo(() => new Set(deptClasses.map((c) => c.id)), [deptClasses]);

  const deptSubjects = useMemo(() => {
    if (!activeDeptNorm) return [];
    return subjects.filter((s) => {
      const subDept = normalizeDepartmentName(s.department).toLowerCase();
      if (subDept && subDept === activeDeptNorm) return true;
      if (Array.isArray(s.classIds) && s.classIds.some((cid) => deptClassIdSet.has(cid))) return true;
      return false;
    });
  }, [subjects, activeDeptNorm, deptClassIdSet]);

  const pendingByClassId = useMemo(() => {
    const map = new Map<string, TeacherAssignmentRequest>();
    allRequests.forEach((r) => {
      if (r.status === 'pending' && r.assignmentType === 'class_teacher' && r.classId) {
        map.set(r.classId, r);
      }
    });
    return map;
  }, [allRequests]);

  const pendingBySubjectId = useMemo(() => {
    const map = new Map<string, TeacherAssignmentRequest>();
    allRequests.forEach((r) => {
      if (r.status === 'pending' && r.assignmentType === 'subject_teacher' && r.subjectId) {
        map.set(r.subjectId, r);
      }
    });
    return map;
  }, [allRequests]);

  const handleSubmitClassNomination = async (
    cls: ClassRoom,
    action: 'assign' | 'unassign'
  ) => {
    if (!activeDeptName || !deptClassIdSet.has(cls.id)) {
      setNotice({ type: 'err', text: 'You can only nominate teachers for classes in your assigned department.' });
      return;
    }
    const teacherId = action === 'assign' ? classDraftTeacher[cls.id] || '' : '';
    if (action === 'assign' && !teacherId) {
      setNotice({ type: 'err', text: `Select a teacher for ${cls.name} before submitting.` });
      return;
    }
    const key = `cls_${cls.id}`;
    setBusyKey(key);
    setNotice(null);
    try {
      const res = await submitTeacherAssignmentRequest(school.id, {
        department: activeDeptName,
        assignmentType: 'class_teacher',
        action,
        classId: cls.id,
        teacherId: teacherId || undefined,
        note: nominationNote.trim() || undefined,
      });
      if (res.school) onSchoolUpdated?.(res.school);
      setClassDraftTeacher((prev) => ({ ...prev, [cls.id]: '' }));
      setNotice({
        type: 'ok',
        text: `Submitted ${cls.name} Class Teacher ${action === 'unassign' ? 'removal' : 'nomination'} to the School Administrator for approval.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit Class Teacher nomination.',
      });
    } finally {
      setBusyKey('');
    }
  };

  const handleSubmitSubjectNomination = async (
    sub: Subject,
    action: 'assign' | 'unassign'
  ) => {
    if (!activeDeptName || !deptSubjects.some((s) => s.id === sub.id)) {
      setNotice({ type: 'err', text: 'You can only nominate teachers for subjects in your assigned department.' });
      return;
    }
    const teacherId = action === 'assign' ? subjectDraftTeacher[sub.id] || '' : '';
    if (action === 'assign' && !teacherId) {
      setNotice({ type: 'err', text: `Select a teacher for ${sub.name} before submitting.` });
      return;
    }
    const key = `sub_${sub.id}`;
    setBusyKey(key);
    setNotice(null);
    try {
      const linkedClassId = (sub.classIds || []).find((cid) => deptClassIdSet.has(cid));
      const res = await submitTeacherAssignmentRequest(school.id, {
        department: activeDeptName,
        assignmentType: 'subject_teacher',
        action,
        subjectId: sub.id,
        classId: linkedClassId,
        teacherId: teacherId || undefined,
        note: nominationNote.trim() || undefined,
      });
      if (res.school) onSchoolUpdated?.(res.school);
      setSubjectDraftTeacher((prev) => ({ ...prev, [sub.id]: '' }));
      setNotice({
        type: 'ok',
        text: `Submitted ${sub.name} Subject Teacher ${action === 'unassign' ? 'removal' : 'nomination'} to the School Administrator for approval.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit Subject Teacher nomination.',
      });
    } finally {
      setBusyKey('');
    }
  };

  const handleWithdraw = async (reqItem: TeacherAssignmentRequest) => {
    const allowedDeptSet = new Set(manageableDepts.map((d) => normalizeDepartmentName(d.name).toLowerCase()));
    if (!canManageAllDepartments && !allowedDeptSet.has(normalizeDepartmentName(reqItem.department).toLowerCase())) {
      setNotice({ type: 'err', text: 'You can only withdraw requests from your assigned department.' });
      return;
    }
    setBusyKey(`wd_${reqItem.id}`);
    setNotice(null);
    try {
      const res = await cancelTeacherAssignmentRequest(school.id, reqItem.id);
      if (res.school) onSchoolUpdated?.(res.school);
      setNotice({ type: 'ok', text: 'Pending nomination withdrawn.' });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to withdraw nomination.',
      });
    } finally {
      setBusyKey('');
    }
  };

  const handleReview = async (
    reqItem: TeacherAssignmentRequest,
    decision: 'approve' | 'reject'
  ) => {
    setBusyKey(`rev_${reqItem.id}_${decision}`);
    setNotice(null);
    try {
      const res = await reviewTeacherAssignmentRequest(
        school.id,
        reqItem.id,
        decision,
        reviewNotes[reqItem.id]?.trim() || undefined
      );
      if (res.school) onSchoolUpdated?.(res.school);
      setReviewNotes((prev) => {
        const next = { ...prev };
        delete next[reqItem.id];
        return next;
      });
      setNotice({
        type: 'ok',
        text:
          decision === 'approve'
            ? `Approved ${reqItem.assignmentType === 'class_teacher' ? 'Class Teacher' : 'Subject Teacher'} assignment (${reqItem.className || reqItem.subjectName}). Changes are now active.`
            : `Rejected nomination for ${reqItem.className || reqItem.subjectName}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to process review.',
      });
    } finally {
      setBusyKey('');
    }
  };

  const statusBadge = (status: TeacherAssignmentRequest['status']) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" /> Approved
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-300">
          <XCircle className="h-3 w-3" /> Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
        <Clock className="h-3 w-3" /> Pending Approval
      </span>
    );
  };

  // ============================================================
  // SCHOOL SYSTEM ADMINISTRATOR APPROVAL QUEUE VIEW
  // ============================================================
  if (mode === 'admin') {
    const pendingCount = allRequests.filter((r) => r.status === 'pending').length;
    const approvedCount = allRequests.filter((r) => r.status === 'approved').length;
    const rejectedCount = allRequests.filter((r) => r.status === 'rejected').length;
    const filtered = allRequests.filter((r) =>
      statusFilter === 'all' ? true : r.status === statusFilter
    );

    return (
      <Card className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <span>Teacher Assignment Approvals ({pendingCount} Pending)</span>
            </h3>
            <p className="text-xs text-slate-500">
              Review and approve or reject Class Teacher and Subject Teacher assignments submitted by Departmental Heads.
            </p>
          </div>
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
            {[
              { key: 'pending', label: `Pending (${pendingCount})` },
              { key: 'approved', label: `Approved (${approvedCount})` },
              { key: 'rejected', label: `Rejected (${rejectedCount})` },
              { key: 'all', label: `All (${allRequests.length})` },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setStatusFilter(item.key as typeof statusFilter)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  statusFilter === item.key
                    ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
              notice.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
            }`}
          >
            {notice.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
            {statusFilter === 'pending'
              ? 'No pending teacher assignment nominations from Departmental Heads right now.'
              : `No ${statusFilter === 'all' ? '' : statusFilter + ' '}teacher assignment requests recorded yet.`}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map((reqItem) => {
              const currentTeacherName =
                reqItem.assignmentType === 'class_teacher'
                  ? empById.get(classes.find((c) => c.id === reqItem.classId)?.classTeacherId || '')?.fullName || 'Unassigned'
                  : empById.get(
                      getSubjectTeacherForClass(
                        subjects.find((s) => s.id === reqItem.subjectId),
                        reqItem.classId
                      )
                    )?.fullName || 'Unassigned';

              return (
                <div key={reqItem.id} className="py-3.5 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">
                          {reqItem.assignmentType === 'class_teacher'
                            ? reqItem.className || 'Class'
                            : `${reqItem.subjectCode ? `${reqItem.subjectCode} · ` : ''}${reqItem.subjectName || 'Subject'}`}
                        </span>
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                          {reqItem.assignmentType === 'class_teacher' ? 'Class Teacher' : 'Subject Teacher'}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {reqItem.department}
                        </span>
                        {statusBadge(reqItem.status)}
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">
                        {reqItem.action === 'unassign' ? (
                          <>
                            Request to <strong>remove</strong> current teacher ({currentTeacherName})
                          </>
                        ) : (
                          <>
                            Current: <span className="text-slate-500">{currentTeacherName}</span> → Proposed:{' '}
                            <strong className="text-emerald-800 dark:text-emerald-300">{reqItem.teacherName}</strong>
                          </>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Submitted by <strong>{reqItem.requestedByName}</strong> ({reqItem.requestedByEmail}) on{' '}
                        {new Date(reqItem.requestedAt).toLocaleString()}
                        {reqItem.note ? ` · Note: "${reqItem.note}"` : ''}
                      </p>
                      {reqItem.status !== 'pending' && reqItem.reviewedAt && (
                        <p className="text-[11px] text-slate-500">
                          {reqItem.status === 'approved' ? 'Approved' : 'Rejected'} by{' '}
                          <strong>{reqItem.reviewedByEmail}</strong> on {new Date(reqItem.reviewedAt).toLocaleString()}
                          {reqItem.reviewNote ? ` · Comment: "${reqItem.reviewNote}"` : ''}
                        </p>
                      )}
                    </div>

                    {reqItem.status === 'pending' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          className="h-8 w-44 text-xs"
                          placeholder="Optional note / reason"
                          value={reviewNotes[reqItem.id] || ''}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                          }
                        />
                        <Button
                          size="sm"
                          disabled={Boolean(busyKey)}
                          onClick={() => handleReview(reqItem, 'approve')}
                        >
                          {busyKey === `rev_${reqItem.id}_approve` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300"
                          disabled={Boolean(busyKey)}
                          onClick={() => handleReview(reqItem, 'reject')}
                        >
                          {busyKey === `rev_${reqItem.id}_reject` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <UserX className="h-3.5 w-3.5" />
                          )}
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    );
  }

  // ============================================================
  // DEPARTMENTAL HEAD ASSIGNMENT SUBMISSION VIEW
  // ============================================================
  if (manageableDepts.length === 0) {
    return (
      <Card className="p-6 text-center space-y-2">
        <Building2 className="h-8 w-8 text-slate-400 mx-auto" />
        <h3 className="font-semibold text-sm">No Department Assigned</h3>
        <p className="text-xs text-slate-500">
          Your School System Administrator has not assigned you as Head of any department yet.
        </p>
      </Card>
    );
  }

  const deptRequests = allRequests.filter(
    (r) => normalizeDepartmentName(r.department).toLowerCase() === activeDeptNorm
  );

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <span>Assign Class &amp; Subject Teachers</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select teachers for classes and subjects in your department. Every assignment is submitted to the School System Administrator for approval before taking effect.
            </p>
          </div>
          {manageableDepts.length > 1 ? (
            <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
              {manageableDepts.map((dept) => (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() => setSelectedDeptName(dept.name)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                    normalizeDepartmentName(dept.name).toLowerCase() === activeDeptNorm
                      ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {dept.name}
                </button>
              ))}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700/30 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:border-emerald-700/50 dark:bg-emerald-950/40 dark:text-emerald-200">
              <Building2 className="h-3.5 w-3.5" />
              {activeDeptName} Department (Locked)
            </span>
          )}
        </div>

        <div className="max-w-md">
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
            Optional note to School Administrator (applies to next nomination)
          </label>
          <Input
            className="h-8 text-xs"
            placeholder="e.g., Covering Term 2 maternity leave or subject specialty..."
            value={nominationNote}
            onChange={(e) => setNominationNote(e.target.value)}
          />
        </div>

        {notice && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
              notice.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
            }`}
          >
            {notice.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Class Teachers */}
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold flex items-center gap-2">
              <GraduationCap className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              <span>Class Teachers — {activeDeptName} ({deptClasses.length})</span>
            </h4>
          </div>
          {deptClasses.length === 0 ? (
            <p className="text-xs text-slate-500">No classes are assigned to {activeDeptName} yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {deptClasses.map((cls) => {
                const currentEmp = cls.classTeacherId ? empById.get(cls.classTeacherId) : undefined;
                const pendingReq = pendingByClassId.get(cls.id);
                return (
                  <div key={cls.id} className="py-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-slate-900 dark:text-white">{cls.name}</div>
                        <div className="text-slate-500">
                          Approved Class Teacher:{' '}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {currentEmp?.fullName || 'Unassigned'}
                          </strong>
                        </div>
                      </div>
                      {pendingReq && (
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            <Clock className="h-3 w-3" />
                            Pending: {pendingReq.action === 'unassign' ? 'Remove' : pendingReq.teacherName}
                          </span>
                          <button
                            type="button"
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Withdraw nomination"
                            disabled={busyKey === `wd_${pendingReq.id}`}
                            onClick={() => handleWithdraw(pendingReq)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        className="h-8 flex-1 min-w-[160px] text-xs"
                        value={classDraftTeacher[cls.id] || ''}
                        onChange={(e) =>
                          setClassDraftTeacher((prev) => ({ ...prev, [cls.id]: e.target.value }))
                        }
                      >
                        <option value="">Select Class Teacher...</option>
                        {teachingStaff.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.fullName}
                            {t.department ? ` (${t.department})` : ''}
                          </option>
                        ))}
                      </Select>
                      <Button
                        size="sm"
                        disabled={Boolean(busyKey) || !classDraftTeacher[cls.id]}
                        onClick={() => handleSubmitClassNomination(cls, 'assign')}
                      >
                        {busyKey === `cls_${cls.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Submit for Approval
                      </Button>
                      {currentEmp && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={Boolean(busyKey)}
                          onClick={() => handleSubmitClassNomination(cls, 'unassign')}
                        >
                          Request Removal
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Subject Teachers */}
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <span>Subject Teachers — {activeDeptName} ({deptSubjects.length})</span>
            </h4>
          </div>
          {deptSubjects.length === 0 ? (
            <p className="text-xs text-slate-500">No subjects are linked to {activeDeptName} yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[540px] overflow-y-auto pr-1">
              {deptSubjects.map((sub) => {
                const linkedClassId = (sub.classIds || []).find((cid) => deptClassIdSet.has(cid));
                const currentEmpId = getSubjectTeacherForClass(sub, linkedClassId);
                const currentEmp = currentEmpId ? empById.get(currentEmpId) : undefined;
                const pendingReq = pendingBySubjectId.get(sub.id);
                const linkedClassNames = (sub.classIds || [])
                  .filter((cid) => canManageAllDepartments || deptClassIdSet.has(cid))
                  .map((cid) => classes.find((c) => c.id === cid)?.name)
                  .filter(Boolean)
                  .join(', ');
                return (
                  <div key={sub.id} className="py-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-slate-900 dark:text-white">
                          <span className="font-mono text-xs text-emerald-800 dark:text-emerald-400 mr-1.5">
                            {sub.code}
                          </span>
                          {sub.name}
                        </div>
                        <div className="text-slate-500">
                          Approved Teacher:{' '}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {currentEmp?.fullName || 'Unassigned'}
                          </strong>
                          {linkedClassNames ? ` · ${linkedClassNames}` : ''}
                        </div>
                      </div>
                      {pendingReq && (
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            <Clock className="h-3 w-3" />
                            Pending: {pendingReq.action === 'unassign' ? 'Remove' : pendingReq.teacherName}
                          </span>
                          <button
                            type="button"
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Withdraw nomination"
                            disabled={busyKey === `wd_${pendingReq.id}`}
                            onClick={() => handleWithdraw(pendingReq)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        className="h-8 flex-1 min-w-[160px] text-xs"
                        value={subjectDraftTeacher[sub.id] || ''}
                        onChange={(e) =>
                          setSubjectDraftTeacher((prev) => ({ ...prev, [sub.id]: e.target.value }))
                        }
                      >
                        <option value="">Select Subject Teacher...</option>
                        {teachingStaff.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.fullName}
                            {t.department ? ` (${t.department})` : ''}
                          </option>
                        ))}
                      </Select>
                      <Button
                        size="sm"
                        disabled={Boolean(busyKey) || !subjectDraftTeacher[sub.id]}
                        onClick={() => handleSubmitSubjectNomination(sub, 'assign')}
                      >
                        {busyKey === `sub_${sub.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Submit for Approval
                      </Button>
                      {currentEmp && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={Boolean(busyKey)}
                          onClick={() => handleSubmitSubjectNomination(sub, 'unassign')}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Request History for Active Department */}
      {deptRequests.length > 0 && (
        <Card className="p-5 space-y-3">
          <h4 className="text-sm font-semibold">Recent Submissions — {activeDeptName}</h4>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
            {deptRequests.map((r) => (
              <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {r.assignmentType === 'class_teacher' ? r.className : `${r.subjectCode ? `${r.subjectCode} · ` : ''}${r.subjectName}`}
                  </span>{' '}
                  <span className="text-slate-500">
                    ({r.assignmentType === 'class_teacher' ? 'Class Teacher' : 'Subject Teacher'}) →{' '}
                  </span>
                  <strong>{r.action === 'unassign' ? 'Remove current teacher' : r.teacherName}</strong>
                  {r.reviewNote ? (
                    <span className="text-slate-500"> · Admin note: &ldquo;{r.reviewNote}&rdquo;</span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {statusBadge(r.status)}
                  <span className="text-[11px] text-slate-400">
                    {new Date(r.requestedAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
