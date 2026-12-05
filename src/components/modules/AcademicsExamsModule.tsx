import React, { useMemo, useState } from 'react';
import { CheckCircle2, FileDown, FileSpreadsheet, Lock, MessageSquare, Plus, Save, Upload } from 'lucide-react';
import type {
  AcademicYear,
  AssessmentComponent,
  AttendanceRecord,
  ClassRoom,
  Employee,
  Exam,
  GradeBand,
  School,
  Student,
  StudentMark,
  Subject,
  Term,
  TimetableSlot,
} from '../../types/edugap';
import {
  bulkCreateSubjects,
  computeGrade,
  createTenantRecord,
  logAuditEvent,
  sendSchoolSmsDispatch,
  updateSchoolProfile,
  updateTenantRecord,
} from '../../services/edugapService';
import { downloadBroadsheetPdf, downloadReportCardPdf } from '../../lib/pdfService';
import { exportToExcel, formatChildrenSummary, generateId, normalizePhoneKey, parseExcelFile } from '../../lib/utils';
import { Button, Card, Input, Modal, Select } from '../ui/Primitives';

interface AcademicsExamsModuleProps {
  mode: 'academics' | 'examinations';
  school: School;
  academicYears: AcademicYear[];
  terms: Term[];
  classes: ClassRoom[];
  subjects: Subject[];
  timetables: TimetableSlot[];
  employees: Employee[];
  students: Student[];
  exams: Exam[];
  marks: StudentMark[];
  attendance: AttendanceRecord[];
  actorUid: string;
  actorEmail: string;
}

export const AcademicsExamsModule: React.FC<AcademicsExamsModuleProps> = ({
  mode,
  school,
  academicYears,
  terms,
  classes,
  subjects,
  timetables,
  employees,
  students,
  exams,
  marks,
  attendance,
  actorUid,
  actorEmail,
}) => {
  const [subTab, setSubTab] = useState<'structure' | 'timetable' | 'rubric' | 'marks' | 'broadsheet'>(
    mode === 'academics' ? 'structure' : 'marks'
  );
  const [notice, setNotice] = useState('');

  // Academic creation states
  const [newClassName, setNewClassName] = useState('');
  const [newClassArms, setNewClassArms] = useState('A, B');
  const [newClassTeacherId, setNewClassTeacherId] = useState('');
  const [newSubject, setNewSubject] = useState({ code: '', name: '', department: 'Sciences', teacherId: '', classIds: [] as string[] });
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [editSubTeacherIds, setEditSubTeacherIds] = useState<string[]>([]);
  const [editSubClassIds, setEditSubClassIds] = useState<string[]>([]);
  const [newSlot, setNewSlot] = useState({
    classId: classes[0]?.id || '',
    arm: classes[0]?.arms[0] || 'A',
    day: 'Monday',
    startTime: '08:00',
    endTime: '09:00',
    subjectId: subjects[0]?.id || '',
    teacherId: employees[0]?.id || '',
  });

  const teachingStaff = useMemo(
    () => employees.filter((e) => e.category === 'Teaching' || e.roleTitle.toLowerCase().includes('teacher')),
    [employees]
  );

  // Assessment Rubric & Grading state
  const [components, setComponents] = useState<AssessmentComponent[]>(school.assessmentComponents);
  const [gradingScale, setGradingScale] = useState<GradeBand[]>(school.gradingScale);

  // Examination & Marks entry state
  const [newExamTitle, setNewExamTitle] = useState('');
  const [selectedExamId, setSelectedExamId] = useState(exams[0]?.id || '');
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id || '');
  const [selectedSubjectId, setSelectedSubjectId] = useState(subjects[0]?.id || '');
  const [draftScores, setDraftScores] = useState<Record<string, Record<string, number>>>({});
  const [sendingExamSms, setSendingExamSms] = useState(false);

  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0];
  const totalWeight = components.reduce((s, c) => s + Number(c.weight || 0), 0);

  const classStudents = useMemo(
    () => students.filter((s) => s.classId === selectedClassId && s.status === 'active'),
    [students, selectedClassId]
  );

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    const clsId = await createTenantRecord(school.id, 'classes', {
      name: newClassName.trim(),
      levelOrder: classes.length + 1,
      arms: newClassArms.split(',').map((a) => a.trim()).filter(Boolean),
      ...(newClassTeacherId ? { classTeacherId: newClassTeacherId, classTeacherIds: [newClassTeacherId] } : {}),
      capacity: 40,
    });
    if (newClassTeacherId) {
      const emp = employees.find((x) => x.id === newClassTeacherId);
      if (emp) {
        await updateTenantRecord(school.id, 'employees', emp.id, {
          assignedClassIds: Array.from(new Set([...(emp.assignedClassIds || []), clsId])),
        });
      }
    }
    setNewClassName('');
    setNewClassTeacherId('');
    setNotice('Class created.');
  };

  const handleAssignClassTeacher = async (cls: ClassRoom, teacherId: string) => {
    await updateTenantRecord(school.id, 'classes', cls.id, {
      classTeacherId: teacherId,
      classTeacherIds: teacherId ? [teacherId] : [],
    });
    if (teacherId) {
      const emp = employees.find((x) => x.id === teacherId);
      if (emp) {
        await updateTenantRecord(school.id, 'employees', emp.id, {
          assignedClassIds: Array.from(new Set([...(emp.assignedClassIds || []), cls.id])),
        });
      }
    }
    setNotice(`Updated Class Teacher for ${cls.name}.`);
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject.code.trim() || !newSubject.name.trim()) return;
    const subId = await createTenantRecord(school.id, 'subjects', {
      code: newSubject.code.trim().toUpperCase(),
      name: newSubject.name.trim(),
      department: newSubject.department,
      isCore: true,
      ...(newSubject.teacherId ? { teacherId: newSubject.teacherId, teacherIds: [newSubject.teacherId] } : {}),
      ...(newSubject.classIds.length > 0 ? { classIds: newSubject.classIds } : {}),
    });
    if (newSubject.teacherId) {
      const emp = employees.find((x) => x.id === newSubject.teacherId);
      if (emp) {
        await updateTenantRecord(school.id, 'employees', emp.id, {
          subjectIds: Array.from(new Set([...(emp.subjectIds || []), subId])),
        });
      }
    }
    setNewSubject({ code: '', name: '', department: 'Sciences', teacherId: '', classIds: [] });
    setNotice('Subject added.');
  };

  const handleImportSubjectsExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rows = await parseExcelFile(file);
      const parsed: {
        code: string;
        name: string;
        department: string;
        isCore: boolean;
        teacherId?: string;
        teacherIds?: string[];
        classIds?: string[];
      }[] = [];

      rows.forEach((row, index) => {
        const rawName = String(
          row.Name || row.name || row.SubjectName || row.Subject || row['Subject Name'] || ''
        ).trim();
        if (!rawName) return;
        const rawCode = String(
          row.Code || row.code || row.SubjectCode || row['Subject Code'] || ''
        ).trim().toUpperCase() || `${rawName.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase()}${101 + subjects.length + index}`;
        const rawDept = String(row.Department || row.Dept || row.department || 'General').trim();
        const rawCore = String(row.Core ?? row.IsCore ?? row.Type ?? 'Yes').trim().toLowerCase();
        const isCore = !['no', 'false', '0', 'elective'].includes(rawCore);

        const rawTeacher = String(row.TeacherEmail || row.Teacher || row.teacher || '').trim().toLowerCase();
        const matchedTeacher = rawTeacher
          ? employees.find(
              (emp) =>
                emp.email.toLowerCase() === rawTeacher ||
                emp.fullName.toLowerCase() === rawTeacher ||
                emp.employeeCode.toLowerCase() === rawTeacher
            )
          : undefined;

        const rawClasses = String(row.Classes || row.Class || row.AssignedClasses || '').trim();
        const matchedClassIds = rawClasses
          ? rawClasses
              .split(/[,;|]/)
              .map((token) => token.trim().toLowerCase())
              .map((token) => classes.find((c) => c.name.toLowerCase() === token)?.id)
              .filter((id): id is string => Boolean(id))
          : [];

        parsed.push({
          code: rawCode,
          name: rawName,
          department: rawDept,
          isCore,
          ...(matchedTeacher ? { teacherId: matchedTeacher.id, teacherIds: [matchedTeacher.id] } : {}),
          ...(matchedClassIds.length > 0 ? { classIds: matchedClassIds } : {}),
        });
      });

      if (parsed.length === 0) {
        setNotice('No valid subject rows found in Excel file. Expected columns: Code, Name, Department, Core, Classes, TeacherEmail.');
      } else {
        const count = await bulkCreateSubjects(school.id, parsed);
        await logAuditEvent(school.id, actorUid, actorEmail, 'SUBJECTS_IMPORTED', 'subjects', school.id, `Imported ${count} subjects from Excel`);
        setNotice(`Successfully uploaded ${count} subjects from Excel.`);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to parse Excel subject sheet.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAddTimetableSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSlot.classId || !newSlot.subjectId) return;
    await createTenantRecord(school.id, 'timetables', newSlot);
    setNotice('Timetable slot saved.');
  };

  const handleSaveRubric = async () => {
    if (Math.abs(totalWeight - 100) > 0.01) {
      setNotice(`Error: Assessment weights total ${totalWeight}%. They must equal 100% before publishing.`);
      return;
    }
    await updateSchoolProfile(school.id, {
      assessmentComponents: components,
      gradingScale,
    });
    await logAuditEvent(school.id, actorUid, actorEmail, 'RUBRIC_UPDATED', 'schools', school.id, 'Updated assessment weights & grading scale');
    setNotice('Assessment components (100%) and grading scale saved.');
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExamTitle.trim()) return;
    const id = await createTenantRecord(school.id, 'exams', {
      academicYearId: academicYears[0]?.id || '',
      termId: terms[0]?.id || '',
      title: newExamTitle.trim(),
      startDate: new Date().toISOString().slice(0, 10),
      endDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      status: 'marks_entry',
      showPosition: true,
    });
    setSelectedExamId(id);
    setNewExamTitle('');
    setNotice('Examination created and opened for marks entry.');
  };

  const handleSaveMarksForClass = async () => {
    if (!activeExam || activeExam.status === 'locked') return;
    for (const stu of classStudents) {
      const existingMark = marks.find(
        (m) => m.examId === activeExam.id && m.studentId === stu.id && m.subjectId === selectedSubjectId
      );
      const stuDraft = draftScores[stu.id] || existingMark?.componentScores || {};
      const total = components.reduce((sum, c) => sum + Number(stuDraft[c.id] || 0), 0);
      const clampedTotal = Math.min(100, Math.max(0, total));
      const { grade, remark } = computeGrade(clampedTotal, school.gradingScale);

      if (existingMark) {
        await updateTenantRecord(school.id, 'marks', existingMark.id, {
          componentScores: stuDraft,
          totalScore: clampedTotal,
          grade,
          remark,
          submittedBy: actorEmail,
        });
      } else {
        await createTenantRecord(school.id, 'marks', {
          examId: activeExam.id,
          studentId: stu.id,
          classId: selectedClassId,
          subjectId: selectedSubjectId,
          componentScores: stuDraft,
          totalScore: clampedTotal,
          grade,
          remark,
          submittedBy: actorEmail,
        });
      }
    }
    setNotice(`Saved marks for ${classStudents.length} students.`);
  };

  const handleExamWorkflow = async (nextStatus: Exam['status']) => {
    if (!activeExam) return;
    await updateTenantRecord(school.id, 'exams', activeExam.id, { status: nextStatus });
    await logAuditEvent(school.id, actorUid, actorEmail, 'EXAM_STATUS', 'exams', activeExam.id, `Moved ${activeExam.title} to ${nextStatus}`);
    setNotice(`Examination transitioned to ${nextStatus}.`);
  };

  const handleNotifyParentsExamPublished = async () => {
    if (!activeExam) return;
    setSendingExamSms(true);
    try {
      const markedStudentIds = new Set(marks.filter((m) => m.examId === activeExam.id).map((m) => m.studentId));
      const targets = students.filter(
        (s) => s.status === 'active' && s.guardianPhone?.trim() && (markedStudentIds.size === 0 || markedStudentIds.has(s.id))
      );
      const classMap = new Map(classes.map((c) => [c.id, c.name]));
      const grouped = new Map<string, { phone: string; guardianName: string; children: { name: string; className: string }[] }>();
      targets.forEach((stu) => {
        const key = normalizePhoneKey(stu.guardianPhone) || stu.guardianPhone.trim();
        const child = { name: `${stu.firstName} ${stu.lastName}`, className: classMap.get(stu.classId) || 'Class' };
        const existing = grouped.get(key);
        if (existing) existing.children.push(child);
        else grouped.set(key, { phone: stu.guardianPhone.trim(), guardianName: stu.guardianName || 'Parent', children: [child] });
      });

      const messages = Array.from(grouped.values()).map((g) => {
        const summary = formatChildrenSummary(g.children);
        return {
          recipient: g.phone,
          message: `Dear ${g.guardianName}, ${activeExam.title} results for ${summary} are now published on the EDUGAP Parent Portal. - ${school.name}`,
        };
      });

      if (messages.length === 0) {
        setNotice('No guardians with phone numbers found for exam notification.');
        return;
      }

      const res = await sendSchoolSmsDispatch({
        school,
        messages,
        category: 'exam_notification',
        logPreviewMessage: messages[0].message,
        logRecipientCount: messages.length,
        logRecipientsPreview: messages.slice(0, 3).map((m) => m.recipient).join(', '),
      });

      setNotice(
        res.status === 'delivered'
          ? `Sent deduplicated ${activeExam.title} publication SMS to ${messages.length} unique parents.`
          : res.error || 'Exam notification SMS queued/logged (configure ARKESEL_API_KEY on server).'
      );
    } finally {
      setSendingExamSms(false);
    }
  };

  // Broadsheet aggregation
  const broadsheetRows = useMemo(() => {
    if (!activeExam) return [];
    const examMarks = marks.filter((m) => m.examId === activeExam.id && m.classId === selectedClassId);
    const list = classStudents.map((stu) => {
      const stuMarks = examMarks.filter((m) => m.studentId === stu.id);
      const subjectTotals: Record<string, number> = {};
      subjects.forEach((sub) => {
        const found = stuMarks.find((m) => m.subjectId === sub.id);
        subjectTotals[sub.id] = found ? found.totalScore : 0;
      });
      const avg = stuMarks.length ? stuMarks.reduce((s, m) => s + m.totalScore, 0) / stuMarks.length : 0;
      return { student: stu, subjectTotals, avg, marks: stuMarks };
    });
    return list.sort((a, b) => b.avg - a.avg);
  }, [activeExam, marks, selectedClassId, classStudents, subjects]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold">
            {mode === 'academics' ? 'Academic Administration & Curriculum' : 'Examinations, Broadsheets & Report Cards'}
          </h2>
          <p className="text-xs text-slate-500">
            Configurable assessment percentages, approval gates, and official PDF report generation
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          {[
            { key: 'structure', label: 'Classes & Subjects' },
            { key: 'timetable', label: 'Timetables' },
            { key: 'rubric', label: 'Assessment Rubric (100%)' },
            { key: 'marks', label: 'Exam & Marks Entry' },
            { key: 'broadsheet', label: 'Broadsheet & Reports' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubTab(t.key as typeof subTab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === t.key
                  ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {subTab === 'structure' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Classes, Arms &amp; Class Teachers</h3>
              <span className="text-xs text-slate-500">{classes.length} classes</span>
            </div>
            <form onSubmit={handleAddClass} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <Input className="sm:col-span-5" placeholder="Class name (e.g. Form 1)" value={newClassName} onChange={(e) => setNewClassName(e.target.value)} />
              <Input className="sm:col-span-3" placeholder="Arms (A, B)" value={newClassArms} onChange={(e) => setNewClassArms(e.target.value)} />
              <Select className="sm:col-span-3" value={newClassTeacherId} onChange={(e) => setNewClassTeacherId(e.target.value)}>
                <option value="">Class Teacher (Optional)</option>
                {teachingStaff.map((t) => (
                  <option key={t.id} value={t.id}>{t.fullName}</option>
                ))}
              </Select>
              <Button type="submit" size="sm" className="sm:col-span-1"><Plus className="h-3.5 w-3.5" /></Button>
            </form>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {classes.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div>
                    <div className="font-semibold text-sm">{c.name}</div>
                    <div className="text-slate-500">Arms: {c.arms.join(', ')} · Cap {c.capacity}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Class Teacher:</span>
                    <Select
                      className="h-8 w-44 text-xs"
                      value={c.classTeacherId || ''}
                      onChange={(e) => handleAssignClassTeacher(c, e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {teachingStaff.map((t) => (
                        <option key={t.id} value={t.id}>{t.fullName}</option>
                      ))}
                    </Select>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">Subjects, Excel Upload &amp; Teacher Allocation</h3>
                <p className="text-xs text-slate-500">Upload subjects via Excel and assign teachers &amp; classes</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      [
                        {
                          Code: 'ENG101',
                          Name: 'English Language',
                          Department: 'Languages',
                          Core: 'Yes',
                          Classes: classes.map((c) => c.name).join(', ') || 'Form 1, Form 2',
                          TeacherEmail: teachingStaff[0]?.email || '',
                        },
                        {
                          Code: 'MTH101',
                          Name: 'Core Mathematics',
                          Department: 'Mathematics',
                          Core: 'Yes',
                          Classes: classes.map((c) => c.name).join(', ') || 'Form 1, Form 2',
                          TeacherEmail: '',
                        },
                      ],
                      `${school.schoolCode}_Subjects_Template.xlsx`,
                      'Subjects'
                    )
                  }
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Template
                </Button>
                <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-800 bg-emerald-900 px-3 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer whitespace-nowrap">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Excel</span>
                  <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportSubjectsExcel} />
                </label>
                {subjects.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      exportToExcel(
                        subjects.map((s) => ({
                          Code: s.code,
                          Name: s.name,
                          Department: s.department,
                          Core: s.isCore ? 'Yes' : 'No',
                          Teacher: employees.find((e) => e.id === s.teacherId)?.fullName || '',
                          Classes: (s.classIds || []).map((cid) => classes.find((c) => c.id === cid)?.name || cid).join(', '),
                        })),
                        `${school.schoolCode}_Subjects.xlsx`
                      )
                    }
                  >
                    <FileDown className="h-3.5 w-3.5" /> Export
                  </Button>
                )}
              </div>
            </div>

            <form onSubmit={handleAddSubject} className="grid grid-cols-12 gap-2">
              <Input className="col-span-3" placeholder="Code" value={newSubject.code} onChange={(e) => setNewSubject({ ...newSubject, code: e.target.value })} />
              <Input className="col-span-4" placeholder="Subject Name" value={newSubject.name} onChange={(e) => setNewSubject({ ...newSubject, name: e.target.value })} />
              <Input className="col-span-2" placeholder="Dept" value={newSubject.department} onChange={(e) => setNewSubject({ ...newSubject, department: e.target.value })} />
              <Select className="col-span-2" value={newSubject.teacherId} onChange={(e) => setNewSubject({ ...newSubject, teacherId: e.target.value })}>
                <option value="">Teacher</option>
                {teachingStaff.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
              </Select>
              <Button type="submit" size="sm" className="col-span-1"><Plus className="h-3.5 w-3.5" /></Button>
            </form>

            {subjects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                No subjects loaded yet. Download the Excel template above, populate your school&apos;s subjects, and click <strong>Upload Excel</strong>, or add subjects manually.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                {subjects.map((s) => {
                  const assignedTeacherNames = Array.from(
                    new Set([...(s.teacherIds || []), ...(s.teacherId ? [s.teacherId] : [])])
                  )
                    .map((tid) => employees.find((e) => e.id === tid)?.fullName)
                    .filter(Boolean);
                  const assignedClassNames = (s.classIds || [])
                    .map((cid) => classes.find((c) => c.id === cid)?.name)
                    .filter(Boolean);

                  return (
                    <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div>
                        <div className="font-medium text-sm">
                          <span className="font-mono text-xs text-slate-500 mr-2">{s.code}</span>
                          {s.name}
                        </div>
                        <div className="text-slate-500">
                          {s.department} · Teachers: {assignedTeacherNames.length ? assignedTeacherNames.join(', ') : 'Unassigned'} · Classes: {assignedClassNames.length ? assignedClassNames.join(', ') : 'All Classes'}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingSubject(s);
                          const tIds = new Set<string>(s.teacherIds || []);
                          if (s.teacherId) tIds.add(s.teacherId);
                          setEditSubTeacherIds(Array.from(tIds));
                          setEditSubClassIds(s.classIds || []);
                        }}
                      >
                        Assign Teacher &amp; Classes
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Modal
            open={Boolean(editingSubject)}
            onClose={() => setEditingSubject(null)}
            title={editingSubject ? `Assign Subject · ${editingSubject.name} (${editingSubject.code})` : ''}
            subtitle="Teachers assigned to this subject automatically gain access to the selected classes in the Teacher Portal"
          >
            {editingSubject && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-xs font-semibold mb-2">Assigned Subject Teacher(s)</h4>
                  {teachingStaff.length === 0 ? (
                    <p className="text-xs text-slate-500">No teaching staff registered yet. Add teachers in HR &amp; Payroll first.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                      {teachingStaff.map((t) => {
                        const checked = editSubTeacherIds.includes(t.id);
                        return (
                          <label key={t.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs cursor-pointer dark:border-slate-800">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setEditSubTeacherIds(
                                  e.target.checked
                                    ? [...editSubTeacherIds, t.id]
                                    : editSubTeacherIds.filter((id) => id !== t.id)
                                )
                              }
                            />
                            <span className="truncate">{t.fullName}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-semibold mb-1">Classes Offering This Subject</h4>
                  <p className="text-[11px] text-slate-500 mb-2">Leave unchecked to grant access across all classes in the school, or pick specific classes.</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {classes.map((c) => {
                      const checked = editSubClassIds.includes(c.id);
                      return (
                        <label key={c.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs cursor-pointer dark:border-slate-800">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setEditSubClassIds(
                                e.target.checked
                                  ? [...editSubClassIds, c.id]
                                  : editSubClassIds.filter((id) => id !== c.id)
                              )
                            }
                          />
                          <span>{c.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setEditingSubject(null)}>Cancel</Button>
                  <Button
                    onClick={async () => {
                      await updateTenantRecord(school.id, 'subjects', editingSubject.id, {
                        teacherId: editSubTeacherIds[0] || '',
                        teacherIds: editSubTeacherIds,
                        classIds: editSubClassIds,
                      });
                      for (const emp of teachingStaff) {
                        const existingSubjs = new Set<string>(emp.subjectIds || []);
                        if (editSubTeacherIds.includes(emp.id)) {
                          if (!existingSubjs.has(editingSubject.id)) {
                            existingSubjs.add(editingSubject.id);
                            await updateTenantRecord(school.id, 'employees', emp.id, {
                              subjectIds: Array.from(existingSubjs),
                            });
                          }
                        } else if (existingSubjs.has(editingSubject.id)) {
                          existingSubjs.delete(editingSubject.id);
                          await updateTenantRecord(school.id, 'employees', emp.id, {
                            subjectIds: Array.from(existingSubjs),
                          });
                        }
                      }
                      setNotice(`Updated teacher & class allocations for ${editingSubject.name}.`);
                      setEditingSubject(null);
                    }}
                  >
                    Save Allocations
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        </div>
      )}

      {subTab === 'timetable' && (
        <Card className="p-6 space-y-5">
          <h3 className="text-base font-semibold">Class Timetable Scheduler</h3>
          <form onSubmit={handleAddTimetableSlot} className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-end">
            <div>
              <label className="block text-xs mb-1">Class</label>
              <Select value={newSlot.classId} onChange={(e) => setNewSlot({ ...newSlot, classId: e.target.value })}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="block text-xs mb-1">Day</label>
              <Select value={newSlot.day} onChange={(e) => setNewSlot({ ...newSlot, day: e.target.value })}>
                {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => <option key={d} value={d}>{d}</option>)}
              </Select>
            </div>
            <div>
              <label className="block text-xs mb-1">Start</label>
              <Input type="time" value={newSlot.startTime} onChange={(e) => setNewSlot({ ...newSlot, startTime: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1">End</label>
              <Input type="time" value={newSlot.endTime} onChange={(e) => setNewSlot({ ...newSlot, endTime: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1">Subject</label>
              <Select value={newSlot.subjectId} onChange={(e) => setNewSlot({ ...newSlot, subjectId: e.target.value })}>
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="block text-xs mb-1">Teacher</label>
              <Select value={newSlot.teacherId} onChange={(e) => setNewSlot({ ...newSlot, teacherId: e.target.value })}>
                <option value="">Select Teacher</option>
                {teachingStaff.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
              </Select>
            </div>
            <Button type="submit" size="sm">Add Period</Button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Day</th>
                  <th className="py-2 pr-4">Time</th>
                  <th className="py-2 pr-4">Class</th>
                  <th className="py-2 pr-4">Subject</th>
                  <th className="py-2 pr-4">Teacher</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {timetables.map((slot) => (
                  <tr key={slot.id}>
                    <td className="py-2.5 pr-4 font-medium">{slot.day}</td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums">{slot.startTime} - {slot.endTime}</td>
                    <td className="py-2.5 pr-4">{classes.find((c) => c.id === slot.classId)?.name || slot.classId} ({slot.arm})</td>
                    <td className="py-2.5 pr-4">{subjects.find((s) => s.id === slot.subjectId)?.name || slot.subjectId}</td>
                    <td className="py-2.5 pr-4">{employees.find((e) => e.id === slot.teacherId)?.fullName || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {subTab === 'rubric' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Assessment Weights (Must Equal 100%)</h3>
              <span className={`font-mono text-sm font-bold tabular-nums ${Math.abs(totalWeight - 100) < 0.01 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                {totalWeight}%
              </span>
            </div>
            {components.map((c, idx) => (
              <div key={c.id} className="grid grid-cols-12 gap-2 items-center">
                <Input
                  className="col-span-8"
                  value={c.name}
                  onChange={(e) => {
                    const next = [...components];
                    next[idx].name = e.target.value;
                    setComponents(next);
                  }}
                />
                <Input
                  type="number"
                  className="col-span-4"
                  value={c.weight}
                  onChange={(e) => {
                    const next = [...components];
                    next[idx].weight = Number(e.target.value);
                    setComponents(next);
                  }}
                />
              </div>
            ))}
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setComponents([...components, { id: generateId('cmp'), name: 'Practical', weight: 0 }])}
              >
                <Plus className="h-3.5 w-3.5" /> Add Component
              </Button>
              <Button size="sm" onClick={handleSaveRubric}>
                <Save className="h-3.5 w-3.5" /> Publish Configuration
              </Button>
            </div>
          </Card>

          <Card className="p-6 space-y-3">
            <h3 className="text-base font-semibold">Grading Scale</h3>
            {gradingScale.map((band, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                <Input
                  className="col-span-2"
                  value={band.grade}
                  onChange={(e) => {
                    const next = [...gradingScale];
                    next[idx].grade = e.target.value;
                    setGradingScale(next);
                  }}
                />
                <Input
                  type="number"
                  className="col-span-3"
                  value={band.minScore}
                  onChange={(e) => {
                    const next = [...gradingScale];
                    next[idx].minScore = Number(e.target.value);
                    setGradingScale(next);
                  }}
                />
                <Input
                  type="number"
                  className="col-span-3"
                  value={band.maxScore}
                  onChange={(e) => {
                    const next = [...gradingScale];
                    next[idx].maxScore = Number(e.target.value);
                    setGradingScale(next);
                  }}
                />
                <Input
                  className="col-span-4"
                  value={band.remark}
                  onChange={(e) => {
                    const next = [...gradingScale];
                    next[idx].remark = e.target.value;
                    setGradingScale(next);
                  }}
                />
              </div>
            ))}
          </Card>
        </div>
      )}

      {subTab === 'marks' && (
        <div className="space-y-5">
          <Card className="p-5 flex flex-wrap items-end justify-between gap-4">
            <form onSubmit={handleCreateExam} className="flex flex-wrap items-end gap-2">
              <div>
                <label className="block text-xs font-medium mb-1">New Examination Session</label>
                <Input placeholder="e.g. Term 1 Final Exams" value={newExamTitle} onChange={(e) => setNewExamTitle(e.target.value)} />
              </div>
              <Button type="submit" size="sm"><Plus className="h-3.5 w-3.5" /> Create Exam</Button>
            </form>

            {activeExam && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold capitalize">Status: {activeExam.status.replace('_', ' ')}</span>
                {activeExam.status === 'marks_entry' && (
                  <Button size="sm" variant="outline" onClick={() => handleExamWorkflow('verified')}>
                    Verify Marks
                  </Button>
                )}
                {activeExam.status === 'verified' && (
                  <Button size="sm" variant="outline" onClick={() => handleExamWorkflow('approved')}>
                    Headteacher Approve
                  </Button>
                )}
                {activeExam.status === 'approved' && (
                  <Button size="sm" onClick={() => handleExamWorkflow('published')}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Publish Results
                  </Button>
                )}
                {activeExam.status === 'published' && (
                  <Button size="sm" variant="outline" onClick={() => handleExamWorkflow('locked')}>
                    <Lock className="h-3.5 w-3.5" /> Lock Results
                  </Button>
                )}
                {(activeExam.status === 'published' || activeExam.status === 'locked') && (
                  <Button
                    size="sm"
                    variant="gold"
                    disabled={sendingExamSms}
                    onClick={handleNotifyParentsExamPublished}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    {sendingExamSms ? 'Sending SMS...' : 'Notify Parents (SMS)'}
                  </Button>
                )}
              </div>
            )}
          </Card>

          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3">
              <Select className="w-52" value={activeExam?.id || ''} onChange={(e) => setSelectedExamId(e.target.value)}>
                {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.title}</option>)}
              </Select>
              <Select className="w-44" value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select className="w-52" value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)}>
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </div>
            <Button
              size="sm"
              disabled={!activeExam || activeExam.status === 'locked' || classStudents.length === 0}
              onClick={handleSaveMarksForClass}
            >
              <Save className="h-3.5 w-3.5" /> Save Subject Marks
            </Button>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  {components.map((c) => (
                    <th key={c.id} className="px-3 py-3">{c.name} ({c.weight}%)</th>
                  ))}
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Grade</th>
                  <th className="px-4 py-3">Remark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {classStudents.map((stu) => {
                  const saved = marks.find(
                    (m) => m.examId === activeExam?.id && m.studentId === stu.id && m.subjectId === selectedSubjectId
                  );
                  const scores = draftScores[stu.id] || saved?.componentScores || {};
                  const total = components.reduce((s, c) => s + Number(scores[c.id] || 0), 0);
                  const { grade, remark } = computeGrade(total, school.gradingScale);

                  return (
                    <tr key={stu.id}>
                      <td className="px-4 py-2.5 font-medium">
                        {stu.firstName} {stu.lastName}
                        <div className="font-mono text-[11px] text-slate-500">{stu.studentIdCode}</div>
                      </td>
                      {components.map((c) => (
                        <td key={c.id} className="px-3 py-2.5">
                          <Input
                            type="number"
                            min={0}
                            max={c.weight}
                            step="0.5"
                            disabled={activeExam?.status === 'locked'}
                            className="h-8 w-20 text-xs tabular-nums"
                            value={scores[c.id] ?? ''}
                            onChange={(e) => {
                              const val = Math.min(c.weight, Math.max(0, Number(e.target.value)));
                              setDraftScores({
                                ...draftScores,
                                [stu.id]: { ...scores, [c.id]: val },
                              });
                            }}
                          />
                        </td>
                      ))}
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">{total.toFixed(1)}</td>
                      <td className="px-4 py-2.5 font-semibold">{grade}</td>
                      <td className="px-4 py-2.5 text-slate-500">{remark}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {subTab === 'broadsheet' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3">
              <Select className="w-52" value={activeExam?.id || ''} onChange={(e) => setSelectedExamId(e.target.value)}>
                {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.title}</option>)}
              </Select>
              <Select className="w-44" value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToExcel(
                    broadsheetRows.map((row, idx) => {
                      const rec: Record<string, unknown> = {
                        Position: idx + 1,
                        StudentID: row.student.studentIdCode,
                        StudentName: `${row.student.firstName} ${row.student.lastName}`,
                      };
                      subjects.forEach((s) => {
                        rec[s.code] = row.subjectTotals[s.id] ?? 0;
                      });
                      rec.Average = row.avg.toFixed(1);
                      return rec;
                    }),
                    `Broadsheet_${activeExam?.title || 'Exam'}.xlsx`
                  )
                }
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const headers = ['Pos', 'ID', 'Student', ...subjects.map((s) => s.code), 'Avg%'];
                  const rows = broadsheetRows.map((r, i) => [
                    String(i + 1),
                    r.student.studentIdCode,
                    `${r.student.firstName} ${r.student.lastName}`,
                    ...subjects.map((s) => String(r.subjectTotals[s.id] ?? 0)),
                    r.avg.toFixed(1),
                  ]);
                  downloadBroadsheetPdf(school, `CLASS BROADSHEET - ${activeExam?.title || ''}`, headers, rows);
                }}
              >
                <FileDown className="h-3.5 w-3.5" /> Broadsheet PDF
              </Button>
            </div>
          </div>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-3">Pos</th>
                  <th className="px-4 py-3">Student</th>
                  {subjects.map((s) => <th key={s.id} className="px-3 py-3 text-right">{s.code}</th>)}
                  <th className="px-4 py-3 text-right">Average</th>
                  <th className="px-4 py-3 text-right">Report Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {broadsheetRows.map((row, idx) => {
                  const stuAttendance = attendance.filter((a) => a.type === 'student' && a.targetId === row.student.id);
                  const presentCount = stuAttendance.filter((a) => a.status === 'present' || a.status === 'late').length;
                  const clsName = classes.find((c) => c.id === row.student.classId)?.name || 'Class';
                  return (
                    <tr key={row.student.id}>
                      <td className="px-4 py-3 font-mono font-bold tabular-nums">{idx + 1}</td>
                      <td className="px-4 py-3 font-medium">{row.student.firstName} {row.student.lastName}</td>
                      {subjects.map((s) => (
                        <td key={s.id} className="px-3 py-3 text-right font-mono tabular-nums">
                          {row.subjectTotals[s.id] ? row.subjectTotals[s.id].toFixed(0) : '—'}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">{row.avg.toFixed(1)}%</td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!activeExam}
                          onClick={() =>
                            activeExam &&
                            downloadReportCardPdf({
                              school,
                              student: row.student,
                              className: clsName,
                              exam: activeExam,
                              academicYearName: academicYears[0]?.name || '2026/2027',
                              termName: terms[0]?.name || 'Term 1',
                              marks: row.marks,
                              subjects,
                              attendanceSummary: { present: presentCount, total: stuAttendance.length || 0 },
                              positionText: `${idx + 1} of ${broadsheetRows.length}`,
                            })
                          }
                        >
                          <FileDown className="h-3.5 w-3.5" /> Report PDF
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
};
