import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarCheck,
  FileDown,
  GraduationCap,
  IdCard,
  MessageSquare,
  Save,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  AcademicYear,
  AttendanceRecord,
  ChatMessage,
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
import {
  computeGrade,
  createTenantRecord,
  logAuditEvent,
  updateTenantRecord,
} from '../../services/edugapService';
import { downloadReportCardPdf, downloadStudentIdCardPdf } from '../../lib/pdfService';
import { getInitials } from '../../lib/utils';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';
import { ChatRoomModule } from './ChatRoomModule';

interface TeacherPortalModuleProps {
  school: School;
  employees: Employee[];
  classes: ClassRoom[];
  subjects: Subject[];
  students: Student[];
  exams: Exam[];
  marks: StudentMark[];
  attendance: AttendanceRecord[];
  timetables: TimetableSlot[];
  learningMaterials: LearningMaterial[];
  chatMessages: ChatMessage[];
  academicYears: AcademicYear[];
  terms: Term[];
  memberRole?: string;
  linkedEmployeeId?: string;
  actorUid: string;
  actorEmail: string;
}

interface AccessibleClassEntry {
  classRoom: ClassRoom;
  isHomeroom: boolean;
  taughtSubjects: Subject[];
}

export const TeacherPortalModule: React.FC<TeacherPortalModuleProps> = ({
  school,
  employees,
  classes,
  subjects,
  students,
  exams,
  marks,
  attendance,
  timetables,
  learningMaterials,
  chatMessages,
  academicYears,
  terms,
  memberRole,
  linkedEmployeeId,
  actorUid,
  actorEmail,
}) => {
  const [tab, setTab] = useState<'classes' | 'marks' | 'attendance' | 'timetable' | 'chat'>('classes');
  const [notice, setNotice] = useState('');

  const teachingStaff = useMemo(() => {
    const teachers = employees.filter(
      (e) => e.category === 'Teaching' || e.roleTitle.toLowerCase().includes('teacher')
    );
    return teachers.length > 0 ? teachers : employees;
  }, [employees]);

  const matchedEmployee = useMemo(
    () =>
      (linkedEmployeeId ? employees.find((e) => e.id === linkedEmployeeId) : undefined) ||
      employees.find(
        (e) => e.email && e.email.trim().toLowerCase() === actorEmail.trim().toLowerCase()
      ),
    [employees, actorEmail, linkedEmployeeId]
  );

  const isLockedTeacher =
    (memberRole === 'Teacher' || memberRole === 'Class Teacher') && Boolean(matchedEmployee);

  const [selectedTeacherId, setSelectedTeacherId] = useState(
    matchedEmployee?.id || teachingStaff[0]?.id || ''
  );

  useEffect(() => {
    if (matchedEmployee && (isLockedTeacher || !selectedTeacherId)) {
      setSelectedTeacherId(matchedEmployee.id);
    } else if (!selectedTeacherId && teachingStaff[0]) {
      setSelectedTeacherId(teachingStaff[0].id);
    }
  }, [matchedEmployee, teachingStaff, selectedTeacherId, isLockedTeacher]);

  const activeTeacher =
    (isLockedTeacher ? matchedEmployee : teachingStaff.find((t) => t.id === selectedTeacherId)) ||
    matchedEmployee ||
    teachingStaff[0];

  // Compute homeroom classes, assigned subjects, and classes taught via assigned subjects
  const { homeroomClassIds, assignedSubjects, accessibleClasses } = useMemo(() => {
    if (!activeTeacher) {
      return {
        homeroomClassIds: new Set<string>(),
        assignedSubjects: [] as Subject[],
        accessibleClasses: [] as AccessibleClassEntry[],
      };
    }

    const homeroomSet = new Set<string>();
    classes.forEach((cls) => {
      if (
        cls.classTeacherId === activeTeacher.id ||
        cls.classTeacherIds?.includes(activeTeacher.id) ||
        activeTeacher.assignedClassIds?.includes(cls.id)
      ) {
        homeroomSet.add(cls.id);
      }
    });

    const teacherTimetables = timetables.filter((slot) => slot.teacherId === activeTeacher.id);

    const teacherSubjects = subjects.filter(
      (sub) =>
        sub.teacherId === activeTeacher.id ||
        sub.teacherIds?.includes(activeTeacher.id) ||
        activeTeacher.subjectIds?.includes(sub.id) ||
        teacherTimetables.some((slot) => slot.subjectId === sub.id)
    );

    const subjectMapByClass = new Map<string, Subject[]>();
    const addSubjectToClass = (classId: string, sub: Subject) => {
      const existing = subjectMapByClass.get(classId) || [];
      if (!existing.some((x) => x.id === sub.id)) {
        subjectMapByClass.set(classId, [...existing, sub]);
      }
    };

    teacherSubjects.forEach((sub) => {
      const timetableClassIds = teacherTimetables
        .filter((slot) => slot.subjectId === sub.id)
        .map((slot) => slot.classId);

      const explicitClassIds = Array.from(
        new Set([...(sub.classIds || []), ...timetableClassIds])
      );

      if (explicitClassIds.length > 0) {
        explicitClassIds.forEach((cid) => addSubjectToClass(cid, sub));
      } else if (activeTeacher.assignedClassIds && activeTeacher.assignedClassIds.length > 0) {
        activeTeacher.assignedClassIds.forEach((cid) => addSubjectToClass(cid, sub));
      } else {
        // Subject assigned without class restriction: grant access across school classes offering the subject
        classes.forEach((cls) => addSubjectToClass(cls.id, sub));
      }
    });

    const entries: AccessibleClassEntry[] = classes
      .filter((cls) => homeroomSet.has(cls.id) || subjectMapByClass.has(cls.id))
      .map((cls) => ({
        classRoom: cls,
        isHomeroom: homeroomSet.has(cls.id),
        taughtSubjects: subjectMapByClass.get(cls.id) || [],
      }));

    return {
      homeroomClassIds: homeroomSet,
      assignedSubjects: teacherSubjects,
      accessibleClasses: entries,
    };
  }, [activeTeacher, classes, subjects, timetables]);

  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedExamId, setSelectedExamId] = useState(exams[0]?.id || '');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [draftScores, setDraftScores] = useState<Record<string, Record<string, number>>>({});
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attSession, setAttSession] = useState<'Morning' | 'Afternoon'>('Morning');
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);

  // E-Learning material creation state for teacher
  const [matForm, setMatForm] = useState({
    title: '',
    type: 'PDF Note' as LearningMaterial['type'],
    description: '',
    resourceUrl: '',
    dueDate: '',
  });

  useEffect(() => {
    if (
      accessibleClasses.length > 0 &&
      !accessibleClasses.some((c) => c.classRoom.id === selectedClassId)
    ) {
      setSelectedClassId(accessibleClasses[0].classRoom.id);
    }
  }, [accessibleClasses, selectedClassId]);

  useEffect(() => {
    if (!selectedExamId && exams[0]) {
      setSelectedExamId(exams[0].id);
    }
  }, [exams, selectedExamId]);

  const activeClassEntry =
    accessibleClasses.find((c) => c.classRoom.id === selectedClassId) || accessibleClasses[0];

  const availableSubjectsForSelectedClass = useMemo(() => {
    if (!activeClassEntry) return [];
    if (activeClassEntry.taughtSubjects.length > 0 && !activeClassEntry.isHomeroom) {
      return activeClassEntry.taughtSubjects;
    }
    if (activeClassEntry.isHomeroom) {
      // Class teachers can view/enter marks for their taught subjects + all class subjects
      const taughtIds = new Set(activeClassEntry.taughtSubjects.map((s) => s.id));
      const sorted = [
        ...activeClassEntry.taughtSubjects,
        ...subjects.filter((s) => !taughtIds.has(s.id)),
      ];
      return sorted;
    }
    return activeClassEntry.taughtSubjects;
  }, [activeClassEntry, subjects]);

  useEffect(() => {
    if (
      availableSubjectsForSelectedClass.length > 0 &&
      !availableSubjectsForSelectedClass.some((s) => s.id === selectedSubjectId)
    ) {
      setSelectedSubjectId(availableSubjectsForSelectedClass[0].id);
    }
  }, [availableSubjectsForSelectedClass, selectedSubjectId]);

  const classStudents = useMemo(() => {
    if (!activeClassEntry) return [];
    return students.filter(
      (s) => s.classId === activeClassEntry.classRoom.id && s.status === 'active'
    );
  }, [students, activeClassEntry]);

  const accessibleStudentCount = useMemo(() => {
    const classIdSet = new Set(accessibleClasses.map((c) => c.classRoom.id));
    return students.filter((s) => classIdSet.has(s.classId) && s.status === 'active').length;
  }, [students, accessibleClasses]);

  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0];

  const handleSaveMarks = async () => {
    if (!activeExam || activeExam.status === 'locked' || !activeClassEntry || !selectedSubjectId) return;
    for (const stu of classStudents) {
      const existingMark = marks.find(
        (m) =>
          m.examId === activeExam.id &&
          m.studentId === stu.id &&
          m.subjectId === selectedSubjectId
      );
      const stuDraft = draftScores[stu.id] || existingMark?.componentScores || {};
      const total = school.assessmentComponents.reduce(
        (sum, c) => sum + Number(stuDraft[c.id] || 0),
        0
      );
      const clampedTotal = Math.min(100, Math.max(0, total));
      const { grade, remark } = computeGrade(clampedTotal, school.gradingScale);

      if (existingMark) {
        await updateTenantRecord(school.id, 'marks', existingMark.id, {
          componentScores: stuDraft,
          totalScore: clampedTotal,
          grade,
          remark,
          submittedBy: activeTeacher?.email || actorEmail,
        });
      } else {
        await createTenantRecord(school.id, 'marks', {
          examId: activeExam.id,
          studentId: stu.id,
          classId: activeClassEntry.classRoom.id,
          subjectId: selectedSubjectId,
          componentScores: stuDraft,
          totalScore: clampedTotal,
          grade,
          remark,
          submittedBy: activeTeacher?.email || actorEmail,
        });
      }
    }
    await logAuditEvent(
      school.id,
      actorUid,
      actorEmail,
      'TEACHER_MARKS_SUBMITTED',
      'marks',
      activeExam.id,
      `Teacher ${activeTeacher?.fullName || actorEmail} saved marks for ${activeClassEntry.classRoom.name}`
    );
    setNotice(
      `Saved ${subjects.find((s) => s.id === selectedSubjectId)?.name || 'subject'} marks for ${classStudents.length} students in ${activeClassEntry.classRoom.name}.`
    );
  };

  const handleMarkAttendance = async (stu: Student, status: AttendanceRecord['status']) => {
    await createTenantRecord(school.id, 'attendance', {
      type: 'student',
      targetId: stu.id,
      targetName: `${stu.firstName} ${stu.lastName}`,
      classId: stu.classId,
      date: attDate,
      session: attSession,
      status,
    });
    setNotice(`Marked ${stu.firstName} ${stu.lastName} as ${status} (${attSession}).`);
  };

  const handlePublishMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matForm.title.trim() || !activeClassEntry) return;
    await createTenantRecord(school.id, 'learningMaterials', {
      title: matForm.title.trim(),
      subjectId: selectedSubjectId || assignedSubjects[0]?.id || '',
      classId: activeClassEntry.classRoom.id,
      type: matForm.type,
      description: matForm.description.trim(),
      resourceUrl: matForm.resourceUrl.trim(),
      dueDate: matForm.dueDate || undefined,
      createdBy: activeTeacher?.fullName || actorEmail,
    });
    setMatForm({ title: '', type: 'PDF Note', description: '', resourceUrl: '', dueDate: '' });
    setNotice(`Published ${matForm.type} to ${activeClassEntry.classRoom.name}.`);
  };

  if (teachingStaff.length === 0) {
    return (
      <Card className="p-8 text-center space-y-2">
        <UserCheck className="h-8 w-8 mx-auto text-slate-400" />
        <h3 className="text-base font-semibold">No Teaching Staff Profiles Configured Yet</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Register teachers in HR &amp; Payroll, then assign them as Class Teachers or Subject Teachers in Academics to unlock their scoped Teacher Portal.
        </p>
      </Card>
    );
  }

  const teacherTimetableSlots = timetables.filter(
    (slot) =>
      activeTeacher &&
      (slot.teacherId === activeTeacher.id || homeroomClassIds.has(slot.classId))
  );

  const teacherMaterials = learningMaterials.filter((m) =>
    accessibleClasses.some((c) => c.classRoom.id === m.classId)
  );

  const latestExam = exams.find((e) => e.status === 'published' || e.status === 'locked') || exams[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {school.logoUrl && (
            <img
              src={school.logoUrl}
              alt={school.name}
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-lg object-contain bg-white border border-slate-200 p-1 shrink-0"
            />
          )}
          <div>
            <h2 className="font-display text-xl font-bold">Teachers Portal · Scoped Class &amp; Subject Workspace</h2>
            <p className="text-xs text-slate-500">
              {activeTeacher
                ? `${activeTeacher.fullName} (${activeTeacher.roleTitle}) · Access granted to assigned classes & classes for assigned subjects`
                : 'Select a teacher account'}
            </p>
          </div>
        </div>

        {!isLockedTeacher && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium text-slate-500">Teacher Account:</label>
            <Select
              className="w-64"
              value={activeTeacher?.id || ''}
              onChange={(e) => setSelectedTeacherId(e.target.value)}
            >
              {teachingStaff.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName} ({t.employeeCode} · {t.roleTitle})
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Accessible Classes</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums">{accessibleClasses.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Class Teacher Assignment</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums">{homeroomClassIds.size}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Assigned Subjects</p>
          <p className="mt-1 font-display text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {assignedSubjects.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Students Under Access</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums">{accessibleStudentCount}</p>
        </Card>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 w-fit dark:bg-slate-900">
        {[
          { key: 'classes', label: 'My Classes & Students', icon: Users },
          { key: 'marks', label: 'Subject Marks Entry', icon: Award },
          { key: 'attendance', label: 'Class Attendance', icon: CalendarCheck },
          { key: 'timetable', label: 'Timetable & E-Learning', icon: BookOpen },
          { key: 'chat', label: 'Chat Room', icon: MessageSquare },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              tab === item.key
                ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <item.icon className="h-3.5 w-3.5" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {tab === 'chat' ? (
        <ChatRoomModule
          school={school}
          employees={employees}
          messages={chatMessages}
          actorUid={actorUid}
          actorEmail={actorEmail}
          fixedSenderEmployee={activeTeacher}
        />
      ) : accessibleClasses.length === 0 ? (
        <Card className="p-8 text-center space-y-2">
          <GraduationCap className="h-8 w-8 mx-auto text-slate-400" />
          <h3 className="text-base font-semibold">No Classes or Subjects Assigned to {activeTeacher?.fullName}</h3>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Assign this teacher as a Class Teacher in Academics &rarr; Classes, assign them subjects in Academics &rarr; Subjects, or update their Portal Assignments in HR &amp; Payroll.
          </p>
        </Card>
      ) : (
        <>
          {tab === 'classes' && (
            <div className="space-y-6">
              {/* Accessible Classes Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {accessibleClasses.map((entry) => {
                  const isSelected = activeClassEntry?.classRoom.id === entry.classRoom.id;
                  const count = students.filter(
                    (s) => s.classId === entry.classRoom.id && s.status === 'active'
                  ).length;
                  return (
                    <button
                      key={entry.classRoom.id}
                      type="button"
                      onClick={() => setSelectedClassId(entry.classRoom.id)}
                      className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-emerald-700 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm font-bold">{entry.classRoom.name}</span>
                        <span className="text-xs font-mono tabular-nums text-slate-500">{count} students</span>
                      </div>
                      <div className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                        {entry.isHomeroom && (
                          <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                            Assigned Class Teacher
                          </div>
                        )}
                        {entry.taughtSubjects.length > 0 && (
                          <div>
                            Teaches: {entry.taughtSubjects.map((s) => s.name).join(', ')}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Roster for Selected Class */}
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-semibold">
                      {activeClassEntry?.classRoom.name} Student Roster ({classStudents.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Click any student to open full profile, passport photo, ID card, and terminal report PDF
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                      <tr>
                        <th className="px-4 py-3">Student</th>
                        <th className="px-4 py-3">Arm &amp; Boarding</th>
                        <th className="px-4 py-3">Guardian Contact</th>
                        <th className="px-4 py-3 text-right">Profile &amp; Reports</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {classStudents.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                            No active students enrolled in {activeClassEntry?.classRoom.name} yet.
                          </td>
                        </tr>
                      ) : (
                        classStudents.map((stu) => (
                          <tr key={stu.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                {stu.photoUrl ? (
                                  <img
                                    src={stu.photoUrl}
                                    alt={`${stu.firstName} ${stu.lastName}`}
                                    referrerPolicy="no-referrer"
                                    className="h-9 w-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                  />
                                ) : (
                                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    {getInitials(`${stu.firstName} ${stu.lastName}`)}
                                  </div>
                                )}
                                <div>
                                  <div className="font-semibold">{stu.firstName} {stu.lastName}</div>
                                  <div className="font-mono text-[11px] text-slate-500">{stu.studentIdCode} · {stu.gender}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              Arm {stu.classArm} · {stu.boardingStatus}
                            </td>
                            <td className="px-4 py-3">
                              <div>{stu.guardianName}</div>
                              <div className="font-mono text-slate-500">{stu.guardianPhone}</div>
                            </td>
                            <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  downloadStudentIdCardPdf(school, stu, activeClassEntry?.classRoom.name || 'Class')
                                }
                              >
                                <IdCard className="h-3.5 w-3.5" /> ID Card
                              </Button>
                              {latestExam && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    const stuAtt = attendance.filter((a) => a.type === 'student' && a.targetId === stu.id);
                                    const present = stuAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
                                    downloadReportCardPdf({
                                      school,
                                      student: stu,
                                      className: activeClassEntry?.classRoom.name || 'Class',
                                      exam: latestExam,
                                      academicYearName: academicYears[0]?.name || 'Current Year',
                                      termName: terms[0]?.name || 'Current Term',
                                      marks: marks.filter((m) => m.examId === latestExam.id && m.studentId === stu.id),
                                      subjects,
                                      attendanceSummary: { present, total: stuAtt.length },
                                    });
                                  }}
                                >
                                  <FileDown className="h-3.5 w-3.5" /> Report
                                </Button>
                              )}
                              <Button size="sm" onClick={() => setProfileStudent(stu)}>
                                View Profile
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}

          {tab === 'marks' && (
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">Subject Marks Entry</h3>
                  <p className="text-xs text-slate-500">
                    Scoped strictly to classes and subjects assigned to {activeTeacher?.fullName}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Select className="w-48" value={activeExam?.id || ''} onChange={(e) => setSelectedExamId(e.target.value)}>
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>{ex.title} ({ex.status})</option>
                    ))}
                  </Select>
                  <Select className="w-40" value={activeClassEntry?.classRoom.id || ''} onChange={(e) => setSelectedClassId(e.target.value)}>
                    {accessibleClasses.map((entry) => (
                      <option key={entry.classRoom.id} value={entry.classRoom.id}>
                        {entry.classRoom.name}
                      </option>
                    ))}
                  </Select>
                  <Select className="w-48" value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)}>
                    {availableSubjectsForSelectedClass.map((sub) => (
                      <option key={sub.id} value={sub.id}>{sub.code} · {sub.name}</option>
                    ))}
                  </Select>
                </div>
              </div>

              {!activeExam ? (
                <p className="text-xs text-slate-500">No examinations created yet. Create an exam session in Examinations first.</p>
              ) : availableSubjectsForSelectedClass.length === 0 ? (
                <p className="text-xs text-slate-500">No subjects assigned for this class yet.</p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                        <tr>
                          <th className="px-3 py-2.5">Student</th>
                          {school.assessmentComponents.map((c) => (
                            <th key={c.id} className="px-3 py-2.5 text-center">{c.name} ({c.weight})</th>
                          ))}
                          <th className="px-3 py-2.5 text-center">Total (100)</th>
                          <th className="px-3 py-2.5">Grade &amp; Remark</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {classStudents.map((stu) => {
                          const existing = marks.find(
                            (m) =>
                              m.examId === activeExam.id &&
                              m.studentId === stu.id &&
                              m.subjectId === selectedSubjectId
                          );
                          const currentScores = draftScores[stu.id] || existing?.componentScores || {};
                          const liveTotal = school.assessmentComponents.reduce(
                            (s, c) => s + Number(currentScores[c.id] || 0),
                            0
                          );
                          const { grade, remark } = computeGrade(liveTotal, school.gradingScale);
                          return (
                            <tr key={stu.id}>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-2.5">
                                  {stu.photoUrl ? (
                                    <img
                                      src={stu.photoUrl}
                                      alt={`${stu.firstName} ${stu.lastName}`}
                                      referrerPolicy="no-referrer"
                                      className="h-7 w-7 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                    />
                                  ) : (
                                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                      {getInitials(`${stu.firstName} ${stu.lastName}`)}
                                    </div>
                                  )}
                                  <div>
                                    <div className="font-semibold">{stu.firstName} {stu.lastName}</div>
                                    <div className="font-mono text-[10px] text-slate-500">{stu.studentIdCode}</div>
                                  </div>
                                </div>
                              </td>
                              {school.assessmentComponents.map((c) => (
                                <td key={c.id} className="px-2 py-2 text-center">
                                  <Input
                                    type="number"
                                    min={0}
                                    max={c.weight}
                                    disabled={activeExam.status === 'locked'}
                                    className="w-16 h-8 text-center mx-auto tabular-nums"
                                    value={currentScores[c.id] ?? 0}
                                    onChange={(e) => {
                                      const val = Math.min(c.weight, Math.max(0, Number(e.target.value)));
                                      setDraftScores({
                                        ...draftScores,
                                        [stu.id]: { ...currentScores, [c.id]: val },
                                      });
                                    }}
                                  />
                                </td>
                              ))}
                              <td className="px-3 py-2 text-center font-mono font-bold tabular-nums">{liveTotal.toFixed(1)}</td>
                              <td className="px-3 py-2 font-medium">{grade} · {remark}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end">
                    <Button disabled={activeExam.status === 'locked'} onClick={handleSaveMarks}>
                      <Save className="h-3.5 w-3.5" /> Save Class Subject Marks
                    </Button>
                  </div>
                </>
              )}
            </Card>
          )}

          {tab === 'attendance' && (
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-semibold">
                  Class Attendance Register · {activeClassEntry?.classRoom.name}
                </h3>
                <div className="flex flex-wrap gap-2">
                  <Input type="date" className="w-40" value={attDate} onChange={(e) => setAttDate(e.target.value)} />
                  <Select className="w-40" value={activeClassEntry?.classRoom.id || ''} onChange={(e) => setSelectedClassId(e.target.value)}>
                    {accessibleClasses.map((entry) => (
                      <option key={entry.classRoom.id} value={entry.classRoom.id}>{entry.classRoom.name}</option>
                    ))}
                  </Select>
                  <Select className="w-32" value={attSession} onChange={(e) => setAttSession(e.target.value as 'Morning' | 'Afternoon')}>
                    <option value="Morning">Morning</option>
                    <option value="Afternoon">Afternoon</option>
                  </Select>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {classStudents.map((stu) => {
                  const rec = attendance.find(
                    (a) =>
                      a.type === 'student' &&
                      a.targetId === stu.id &&
                      a.date === attDate &&
                      a.session === attSession
                  );
                  return (
                    <div key={stu.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                      <div className="flex items-center gap-3">
                        {stu.photoUrl ? (
                          <img
                            src={stu.photoUrl}
                            alt={`${stu.firstName} ${stu.lastName}`}
                            referrerPolicy="no-referrer"
                            className="h-9 w-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {getInitials(`${stu.firstName} ${stu.lastName}`)}
                          </div>
                        )}
                        <div>
                          <div className="font-medium">{stu.firstName} {stu.lastName}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {stu.studentIdCode} · Status: {rec?.status || 'Not marked'}
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        {(['present', 'late', 'absent', 'excused'] as const).map((st) => (
                          <Button
                            key={st}
                            size="sm"
                            variant={rec?.status === st ? 'primary' : 'outline'}
                            onClick={() => handleMarkAttendance(stu, st)}
                          >
                            {st}
                          </Button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {tab === 'timetable' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-6 space-y-4">
                <h3 className="text-base font-semibold">My Teaching Timetable</h3>
                {teacherTimetableSlots.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No timetable periods assigned yet. Periods created in Academics &rarr; Timetables appear here.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {teacherTimetableSlots.map((slot) => (
                      <div key={slot.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <div className="font-semibold">
                            {classes.find((c) => c.id === slot.classId)?.name || 'Class'} ({slot.arm}) ·{' '}
                            {subjects.find((s) => s.id === slot.subjectId)?.name || 'Subject'}
                          </div>
                          <div className="text-slate-500">{slot.day} · {slot.startTime}–{slot.endTime}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-6 space-y-4">
                <h3 className="text-base font-semibold">Publish Learning Material / Assignment</h3>
                <form onSubmit={handlePublishMaterial} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Select value={activeClassEntry?.classRoom.id || ''} onChange={(e) => setSelectedClassId(e.target.value)}>
                      {accessibleClasses.map((entry) => (
                        <option key={entry.classRoom.id} value={entry.classRoom.id}>{entry.classRoom.name}</option>
                      ))}
                    </Select>
                    <Select value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)}>
                      {availableSubjectsForSelectedClass.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      required
                      placeholder="Title (e.g. Algebra Worksheet 2)"
                      value={matForm.title}
                      onChange={(e) => setMatForm({ ...matForm, title: e.target.value })}
                    />
                    <Select value={matForm.type} onChange={(e) => setMatForm({ ...matForm, type: e.target.value as LearningMaterial['type'] })}>
                      <option value="PDF Note">PDF Note</option>
                      <option value="Video Lesson">Video Lesson</option>
                      <option value="Assignment">Assignment</option>
                    </Select>
                  </div>
                  <Textarea
                    placeholder="Instructions or lesson summary..."
                    value={matForm.description}
                    onChange={(e) => setMatForm({ ...matForm, description: e.target.value })}
                  />
                  <Button type="submit" size="sm">Publish to Class Portal</Button>
                </form>

                {teacherMaterials.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 pt-2 text-xs">
                    {teacherMaterials.map((m) => (
                      <div key={m.id} className="py-2 flex items-center justify-between">
                        <div>
                          <div className="font-semibold">{m.title}</div>
                          <div className="text-slate-500">
                            {classes.find((c) => c.id === m.classId)?.name || 'Class'} · {m.type}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}

      {/* Student Profile Modal */}
      <Modal
        open={Boolean(profileStudent)}
        onClose={() => setProfileStudent(null)}
        title={profileStudent ? `${profileStudent.firstName} ${profileStudent.lastName}` : ''}
        subtitle={profileStudent ? `${profileStudent.studentIdCode} · Student Profile & Academic Reports` : ''}
      >
        {profileStudent && (() => {
          const clsName = classes.find((c) => c.id === profileStudent.classId)?.name || 'Class';
          const stuAtt = attendance.filter((a) => a.type === 'student' && a.targetId === profileStudent.id);
          const present = stuAtt.filter((a) => a.status === 'present' || a.status === 'late').length;
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-4">
                {profileStudent.photoUrl ? (
                  <img
                    src={profileStudent.photoUrl}
                    alt={`${profileStudent.firstName} ${profileStudent.lastName}`}
                    referrerPolicy="no-referrer"
                    className="h-24 w-24 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 font-display text-2xl font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {getInitials(`${profileStudent.firstName} ${profileStudent.lastName}`)}
                  </div>
                )}
                <div className="space-y-1 text-xs">
                  <div className="font-display text-base font-bold">{profileStudent.firstName} {profileStudent.lastName}</div>
                  <div><span className="text-slate-500">ID:</span> <span className="font-mono">{profileStudent.studentIdCode}</span></div>
                  <div><span className="text-slate-500">Class:</span> {clsName} ({profileStudent.classArm}) · {profileStudent.boardingStatus}</div>
                  <div><span className="text-slate-500">Gender &amp; DOB:</span> {profileStudent.gender} · {profileStudent.dateOfBirth}</div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button size="sm" variant="outline" onClick={() => downloadStudentIdCardPdf(school, profileStudent, clsName)}>
                      <IdCard className="h-3.5 w-3.5" /> Student ID Card PDF
                    </Button>
                    {latestExam && (
                      <Button
                        size="sm"
                        onClick={() =>
                          downloadReportCardPdf({
                            school,
                            student: profileStudent,
                            className: clsName,
                            exam: latestExam,
                            academicYearName: academicYears[0]?.name || 'Current Year',
                            termName: terms[0]?.name || 'Current Term',
                            marks: marks.filter((m) => m.examId === latestExam.id && m.studentId === profileStudent.id),
                            subjects,
                            attendanceSummary: { present, total: stuAtt.length },
                          })
                        }
                      >
                        <FileDown className="h-3.5 w-3.5" /> Terminal Report PDF
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs border-t border-slate-200 pt-4 dark:border-slate-800">
                <div><span className="text-slate-500">Guardian:</span> {profileStudent.guardianName} ({profileStudent.guardianRelationship})</div>
                <div><span className="text-slate-500">Guardian Phone:</span> <span className="font-mono">{profileStudent.guardianPhone}</span></div>
                <div><span className="text-slate-500">Emergency Contact:</span> {profileStudent.emergencyContactPhone}</div>
                <div><span className="text-slate-500">Address:</span> {profileStudent.address}</div>
              </div>

              {profileStudent.medicalNotes && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  <strong>Medical / Allergy Note:</strong> {profileStudent.medicalNotes}
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
