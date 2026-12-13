import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarCheck,
  ExternalLink,
  Eye,
  FileDown,
  GraduationCap,
  IdCard,
  LayoutGrid,
  MessageSquare,
  MessageSquareWarning,
  Save,
  Send,
  Trash2,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import type {
  AcademicYear,
  AttendanceRecord,
  ChatMessage,
  ClassRoom,
  Employee,
  Exam,
  LearningMaterial,
  ParentComplaint,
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
  deleteTenantRecord,
  logAuditEvent,
  replyTeacherMessage,
  updateTenantRecord,
} from '../../services/edugapService';
import { downloadReportCardPdf } from '../../lib/pdfService';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { formatDate, getInitials } from '../../lib/utils';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';
import { ChatRoomModule } from './ChatRoomModule';
import { ReportCardPreviewModal } from '../modals/ReportCardPreviewModal';
import { StudentIdCardModal } from '../modals/StudentIdCardModal';
import { TeacherDashboardOverview } from '../dashboards/TeacherDashboardOverview';

export type TeacherTab =
  | 'overview'
  | 'classes'
  | 'marks'
  | 'attendance'
  | 'timetable'
  | 'messages'
  | 'chat';

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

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
  complaints?: ParentComplaint[];
  academicYears: AcademicYear[];
  terms: Term[];
  memberRole?: string;
  linkedEmployeeId?: string;
  actorUid: string;
  actorEmail: string;
  allowTeacherSwitch?: boolean;
  onRefreshMessages?: () => void;
  controlledTab?: TeacherTab;
  onTabChange?: (tab: TeacherTab) => void;
  hideInternalShell?: boolean;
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
  complaints = [],
  academicYears,
  terms,
  memberRole,
  linkedEmployeeId,
  actorUid,
  actorEmail,
  allowTeacherSwitch = false,
  onRefreshMessages,
  controlledTab,
  onTabChange,
  hideInternalShell = false,
}) => {
  const [internalTab, setInternalTab] = useState<TeacherTab>('overview');
  const tab = controlledTab ?? internalTab;
  const setTab = (next: TeacherTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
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
    !allowTeacherSwitch && (memberRole === 'Teacher' || memberRole === 'Class Teacher');

  const [selectedTeacherId, setSelectedTeacherId] = useState(
    matchedEmployee?.id || (isLockedTeacher ? '' : teachingStaff[0]?.id || '')
  );

  useEffect(() => {
    if (matchedEmployee && (isLockedTeacher || !selectedTeacherId)) {
      setSelectedTeacherId(matchedEmployee.id);
    } else if (!isLockedTeacher && !selectedTeacherId && teachingStaff[0]) {
      setSelectedTeacherId(teachingStaff[0].id);
    }
  }, [matchedEmployee, teachingStaff, selectedTeacherId, isLockedTeacher]);

  const activeTeacher = isLockedTeacher
    ? matchedEmployee
    : teachingStaff.find((t) => t.id === selectedTeacherId) || matchedEmployee || teachingStaff[0];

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
  const [draftComments, setDraftComments] = useState<Record<string, string>>({});
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attSession, setAttSession] = useState<'Morning' | 'Afternoon'>('Morning');
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);
  const [reportPreviewStudent, setReportPreviewStudent] = useState<Student | null>(null);
  const [idCardStudent, setIdCardStudent] = useState<Student | null>(null);

  // E-Learning, Assignment & Online Classroom creation state for teacher
  const [matForm, setMatForm] = useState({
    title: '',
    type: 'PDF Note' as LearningMaterial['type'],
    description: '',
    resourceUrl: '',
    dueDate: '',
    platform: 'Jitsi Meet' as NonNullable<LearningMaterial['platform']>,
    meetingUrl: '',
    roomCode: '',
    scheduledDate: new Date().toISOString().slice(0, 10),
    scheduledTime: '09:00',
    durationMinutes: 45,
    isVacationClass: false,
    quizPrompt: '',
    optA: '',
    optB: '',
    optC: '',
    correctIndex: 0,
  });

  // Parent message inbox reply state
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, ParentComplaint['status']>>({});
  const [localMessageUpdates, setLocalMessageUpdates] = useState<
    Record<string, Partial<ParentComplaint>>
  >({});
  const [savingReplyId, setSavingReplyId] = useState<string | null>(null);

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
      const teacherComment = (draftComments[stu.id] ?? existingMark?.teacherComment ?? '').trim();

      if (existingMark) {
        await updateTenantRecord(school.id, 'marks', existingMark.id, {
          componentScores: stuDraft,
          totalScore: clampedTotal,
          grade,
          remark,
          teacherComment: teacherComment || undefined,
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
          teacherComment: teacherComment || undefined,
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
      `Teacher ${activeTeacher?.fullName || actorEmail} saved marks & assessments for ${activeClassEntry.classRoom.name}`
    );
    setNotice(
      `Saved ${subjects.find((s) => s.id === selectedSubjectId)?.name || 'subject'} marks & assessment comments for ${classStudents.length} students in ${activeClassEntry.classRoom.name}.`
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

  const handleGenerateJitsiRoom = () => {
    const schoolSlug = (school.name || school.id || 'school').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
    const clsSlug = (activeClassEntry?.classRoom.name || 'class').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
    const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
    const roomCode = `${schoolSlug}-${clsSlug}-${rand}`;
    setMatForm((prev) => ({
      ...prev,
      platform: 'Jitsi Meet',
      roomCode,
      meetingUrl: `https://meet.jit.si/edugap-${roomCode}`,
    }));
  };

  const handlePublishMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matForm.title.trim() || !activeClassEntry) return;
    const isClassroom = matForm.type === 'Online Classroom';
    const isQuiz = matForm.type === 'Online Quiz';
    const generatedRoom =
      isClassroom && !matForm.meetingUrl.trim()
        ? `https://meet.jit.si/edugap-${(school.name || school.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`
        : matForm.meetingUrl.trim();

    await createTenantRecord(school.id, 'learningMaterials', {
      title: matForm.title.trim(),
      subjectId: selectedSubjectId || assignedSubjects[0]?.id || '',
      classId: activeClassEntry.classRoom.id,
      type: matForm.type,
      description: matForm.description.trim(),
      resourceUrl: isClassroom ? generatedRoom : matForm.resourceUrl.trim(),
      dueDate: matForm.dueDate || undefined,
      platform: isClassroom ? matForm.platform : undefined,
      meetingUrl: isClassroom ? generatedRoom : undefined,
      roomCode: isClassroom ? matForm.roomCode.trim() || undefined : undefined,
      scheduledDate: isClassroom ? matForm.scheduledDate || undefined : undefined,
      scheduledTime: isClassroom ? matForm.scheduledTime || undefined : undefined,
      durationMinutes: isClassroom ? Number(matForm.durationMinutes || 45) : undefined,
      isVacationClass: isClassroom ? matForm.isVacationClass : undefined,
      quizQuestions:
        isQuiz && matForm.quizPrompt.trim()
          ? [
              {
                id: `q_${Date.now()}`,
                prompt: matForm.quizPrompt.trim(),
                options: [
                  matForm.optA.trim() || 'Option A',
                  matForm.optB.trim() || 'Option B',
                  matForm.optC.trim() || 'Option C',
                ],
                correctIndex: Number(matForm.correctIndex),
              },
            ]
          : undefined,
      createdBy: activeTeacher?.fullName || actorEmail,
    });
    setMatForm((prev) => ({
      ...prev,
      title: '',
      description: '',
      resourceUrl: '',
      dueDate: '',
      meetingUrl: '',
      roomCode: '',
      quizPrompt: '',
      optA: '',
      optB: '',
      optC: '',
    }));
    setNotice(
      isClassroom
        ? `Scheduled ${matForm.isVacationClass ? 'Vacation ' : ''}Online Classroom for ${activeClassEntry.classRoom.name}.`
        : `Published ${matForm.type} to ${activeClassEntry.classRoom.name}.`
    );
  };

  if (teachingStaff.length === 0 || (isLockedTeacher && !activeTeacher)) {
    return (
      <Card className="p-8 text-center space-y-2">
        <UserCheck className="h-8 w-8 mx-auto text-slate-400" />
        <h3 className="text-base font-semibold">
          {isLockedTeacher
            ? 'Your Staff Profile Has Not Been Assigned Yet'
            : 'No Teaching Staff Profiles Configured Yet'}
        </h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          {isLockedTeacher
            ? `Signed in as ${actorEmail}. Ask your School Administrator to link your staff profile and assign your classes/subjects.`
            : 'Register teachers in HR & Payroll, then assign them as Class Teachers or Subject Teachers in Academics to unlock their scoped Teacher Portal.'}
        </p>
      </Card>
    );
  }

  const accessibleStudentIds = useMemo(() => {
    const classIdSet = new Set(accessibleClasses.map((c) => c.classRoom.id));
    return new Set(students.filter((s) => classIdSet.has(s.classId)).map((s) => s.id));
  }, [students, accessibleClasses]);

  const teacherMessages = useMemo(() => {
    const merged = complaints
      .filter((c) => c.recipientType === 'teacher')
      .filter(
        (c) =>
          (activeTeacher && c.targetTeacherId === activeTeacher.id) ||
          (!c.targetTeacherId && c.studentId && accessibleStudentIds.has(c.studentId))
      )
      .map((c) => ({ ...c, ...(localMessageUpdates[c.id] || {}) }));
    return merged.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  }, [complaints, activeTeacher, accessibleStudentIds, localMessageUpdates]);

  const openTeacherMessagesCount = teacherMessages.filter((m) => m.status !== 'resolved').length;

  const classRequiredBooks = useMemo(() => {
    if (!activeClassEntry) return [];
    return (school.requiredBookList || []).filter(
      (b) => !b.classId || b.classId === activeClassEntry.classRoom.id
    );
  }, [school.requiredBookList, activeClassEntry]);

  const handleSendTeacherReply = async (item: ParentComplaint) => {
    const nextStatus = statusDrafts[item.id] ?? (item.status === 'open' ? 'resolved' : item.status);
    const nextReply = (replyDrafts[item.id] ?? item.adminReply ?? '').trim();
    if (!nextReply) return;
    setSavingReplyId(item.id);
    try {
      const result = await replyTeacherMessage({
        schoolId: school.id,
        messageId: item.id,
        reply: nextReply,
        status: nextStatus,
      });
      setLocalMessageUpdates((prev) => ({
        ...prev,
        [item.id]: {
          adminReply: nextReply,
          status: nextStatus,
          replyByName: result?.replyByName || activeTeacher?.fullName || actorEmail,
          replyByRole: result?.replyByRole || 'Teacher',
          resolvedAt: new Date().toISOString(),
        },
      }));
      onRefreshMessages?.();
      setNotice(`Sent reply to ${item.parentName} regarding ${item.studentName}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to send reply to parent.');
    } finally {
      setSavingReplyId(null);
    }
  };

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
    <div className="space-y-5">
      {hideInternalShell && allowTeacherSwitch && !isLockedTeacher && teachingStaff.length > 0 && (
        <Card className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-900">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            <strong className="text-slate-950 dark:text-white">Administrator Teacher Mode</strong> — Inspecting classes assigned to{' '}
            <strong className="text-[#081B5E] dark:text-blue-400">{activeTeacher?.fullName}</strong>
          </div>
          <Select
            className="w-64 h-8 text-xs"
            value={activeTeacher?.id || ''}
            onChange={(e) => setSelectedTeacherId(e.target.value)}
            aria-label="Select teacher to preview"
          >
            {teachingStaff.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName} ({t.employeeCode} · {t.roleTitle})
              </option>
            ))}
          </Select>
        </Card>
      )}

      {!hideInternalShell && (
        <>
          {/* Academic Classroom Studio Banner (Admin Preview / Multi-Teacher Switcher) */}
          <Card className="p-5 bg-white dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {activeTeacher?.photoUrl ? (
                  <img
                    src={activeTeacher.photoUrl}
                    alt={activeTeacher.fullName}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#081B5E] font-display text-sm font-bold text-white">
                    {getInitials(activeTeacher?.fullName || actorEmail)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#081B5E] dark:text-blue-400">
                    Faculty &amp; Classroom Studio · {activeTeacher?.roleTitle || 'Teacher'}
                  </div>
                  <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white truncate">
                    {activeTeacher?.fullName || actorEmail}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {accessibleClasses.length} Assigned Class{accessibleClasses.length === 1 ? '' : 'es'} ·{' '}
                    {assignedSubjects.length} Subject{assignedSubjects.length === 1 ? '' : 's'} ·{' '}
                    {accessibleStudentCount} Student{accessibleStudentCount === 1 ? '' : 's'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isLockedTeacher && (
                  <Select
                    className="w-56 h-9 text-xs"
                    value={activeTeacher?.id || ''}
                    onChange={(e) => setSelectedTeacherId(e.target.value)}
                  >
                    {teachingStaff.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName} ({t.employeeCode} · {t.roleTitle})
                      </option>
                    ))}
                  </Select>
                )}
                <Button
                  size="sm"
                  onClick={() => setTab('marks')}
                  className="bg-[#081B5E] hover:bg-[#0f2970] dark:bg-blue-600"
                >
                  <Award className="h-3.5 w-3.5" /> Enter Marks
                </Button>
                <Button size="sm" variant="outline" onClick={() => setTab('attendance')}>
                  <CalendarCheck className="h-3.5 w-3.5" /> Take Attendance
                </Button>
              </div>
            </div>
          </Card>

          {/* Navigation Tabs */}
          <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 w-fit dark:border-slate-800 dark:bg-slate-900">
            {[
              { key: 'overview', label: 'Dashboard', icon: LayoutGrid },
              { key: 'classes', label: 'My Classes & Students', icon: Users },
              { key: 'marks', label: 'Assessments & Marks', icon: Award },
              { key: 'attendance', label: 'Class Attendance', icon: CalendarCheck },
              { key: 'timetable', label: 'Online Class & Assignments', icon: BookOpen },
              {
                key: 'messages',
                label: `Parent Messages${openTeacherMessagesCount > 0 ? ` (${openTeacherMessagesCount})` : ''}`,
                icon: MessageSquareWarning,
              },
              { key: 'chat', label: 'Chat Room', icon: MessageSquare },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key as TeacherTab)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  tab === item.key
                    ? 'bg-[#081B5E] text-white shadow-sm dark:bg-blue-600'
                    : 'text-slate-700 hover:bg-white/80 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <item.icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {notice && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300">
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
          lockIdentity={isLockedTeacher}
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
          {tab === 'overview' && (
            <TeacherDashboardOverview
              school={school}
              teacher={activeTeacher}
              actorEmail={actorEmail}
              accessibleClasses={accessibleClasses}
              assignedSubjects={assignedSubjects}
              students={students}
              subjects={subjects}
              exams={exams}
              marks={marks}
              attendance={attendance}
              timetables={teacherTimetableSlots}
              learningMaterials={teacherMaterials}
              academicYears={academicYears}
              terms={terms}
              selectedClassId={activeClassEntry?.classRoom.id || ''}
              onSelectClassId={setSelectedClassId}
              onOpenTab={setTab}
              onPreviewStudentReport={(stu) => setReportPreviewStudent(stu)}
            />
          )}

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
                                onClick={() => setIdCardStudent(stu)}
                              >
                                <IdCard className="h-3.5 w-3.5" /> ID Card
                              </Button>
                              {latestExam && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setReportPreviewStudent(stu)}
                                  >
                                    <Eye className="h-3.5 w-3.5" /> Report
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      downloadReportCardPdf({
                                        school,
                                        student: stu,
                                        className: activeClassEntry?.classRoom.name || 'Class',
                                        exam: latestExam,
                                        academicYearName: academicYears[0]?.name || 'Current Year',
                                        termName: terms[0]?.name || 'Current Term',
                                        marks: marks.filter((m) => m.examId === latestExam.id && m.studentId === stu.id),
                                        subjects,
                                        attendanceSummary: computeStudentAttendanceSummary(attendance, stu.id),
                                        teacherName: activeTeacher?.fullName,
                                      })
                                    }
                                  >
                                    <FileDown className="h-3.5 w-3.5" /> PDF
                                  </Button>
                                </>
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

          {tab === 'marks' && (() => {
            const gradedCount = classStudents.filter((stu) =>
              marks.some(
                (m) =>
                  m.examId === activeExam?.id &&
                  m.studentId === stu.id &&
                  m.subjectId === selectedSubjectId
              )
            ).length;
            const liveTotals = classStudents.map((stu) => {
              const existing = marks.find(
                (m) =>
                  m.examId === activeExam?.id &&
                  m.studentId === stu.id &&
                  m.subjectId === selectedSubjectId
              );
              const currentScores = draftScores[stu.id] || existing?.componentScores || {};
              return school.assessmentComponents.reduce(
                (s, c) => s + Number(currentScores[c.id] || 0),
                0
              );
            });
            const classAvg =
              liveTotals.length > 0
                ? liveTotals.reduce((a, b) => a + b, 0) / liveTotals.length
                : 0;
            return (
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">Subject Assessments &amp; Marks Entry</h3>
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
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                    <div>
                      <span className="text-slate-500">Students Graded:</span>{' '}
                      <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {gradedCount} / {classStudents.length}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Class Subject Average:</span>{' '}
                      <strong className="font-mono tabular-nums text-[#081B5E] dark:text-blue-400">
                        {classAvg.toFixed(1)}%
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Exam Status:</span>{' '}
                      <strong className="capitalize text-slate-900 dark:text-white">{activeExam.status}</strong>
                    </div>
                  </div>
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
                          <th className="px-3 py-2.5">Teacher Assessment Comment</th>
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
                          const currentComment = draftComments[stu.id] ?? existing?.teacherComment ?? '';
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
                              <td className="px-3 py-2 font-medium whitespace-nowrap">{grade} · {remark}</td>
                              <td className="px-2 py-2 min-w-[200px]">
                                <Input
                                  disabled={activeExam.status === 'locked'}
                                  className="h-8 text-xs"
                                  placeholder="e.g. Strong class participation"
                                  value={currentComment}
                                  onChange={(e) =>
                                    setDraftComments({
                                      ...draftComments,
                                      [stu.id]: e.target.value,
                                    })
                                  }
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end">
                    <Button disabled={activeExam.status === 'locked'} onClick={handleSaveMarks}>
                      <Save className="h-3.5 w-3.5" /> Save Assessments &amp; Marks
                    </Button>
                  </div>
                </>
              )}
            </Card>
            );
          })()}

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
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <div className="space-y-6">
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

                <Card className="p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold">
                      Class Required Book List · {activeClassEntry?.classRoom.name}
                    </h3>
                    <span className="font-mono text-xs text-slate-500">
                      {classRequiredBooks.length} book{classRequiredBooks.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  {classRequiredBooks.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No required textbooks configured for {activeClassEntry?.classRoom.name} yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs max-h-72 overflow-y-auto">
                      {classRequiredBooks.map((bk) => (
                        <div key={bk.id} className="py-2.5 flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{bk.title}</div>
                            <div className="text-slate-500">
                              {[bk.author, bk.subjectName || subjects.find((s) => s.id === bk.subjectId)?.name]
                                .filter(Boolean)
                                .join(' · ') || 'Standard edition'}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              bk.compulsory ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'
                            }`}
                          >
                            {bk.compulsory ? 'Compulsory' : 'Recommended'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              <Card className="p-6 space-y-4">
                <div>
                  <h3 className="text-base font-semibold">
                    Assignments, Online Vacation Classrooms &amp; Quizzes
                  </h3>
                  <p className="text-xs text-slate-500">
                    Deliver homework, launch live Online Vacation / Holiday Classrooms, or publish CBT quizzes directly to your assigned class students &amp; parents
                  </p>
                </div>
                <form onSubmit={handlePublishMaterial} className="space-y-3.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Target Class *</label>
                      <Select value={activeClassEntry?.classRoom.id || ''} onChange={(e) => setSelectedClassId(e.target.value)}>
                        {accessibleClasses.map((entry) => (
                          <option key={entry.classRoom.id} value={entry.classRoom.id}>{entry.classRoom.name}</option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Subject *</label>
                      <Select value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)}>
                        {availableSubjectsForSelectedClass.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Title *</label>
                      <Input
                        required
                        placeholder={
                          matForm.type === 'Online Classroom'
                            ? 'e.g. Vacation Mathematics Revision Live'
                            : 'e.g. Algebra Worksheet 2'
                        }
                        value={matForm.title}
                        onChange={(e) => setMatForm({ ...matForm, title: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Material / Session Type *</label>
                      <Select value={matForm.type} onChange={(e) => setMatForm({ ...matForm, type: e.target.value as LearningMaterial['type'] })}>
                        <option value="PDF Note">PDF Note</option>
                        <option value="Video Lesson">Video Lesson</option>
                        <option value="Assignment">Assignment</option>
                        <option value="Online Quiz">Online Quiz</option>
                        <option value="Online Classroom">Online Classroom (Vacation / Live)</option>
                      </Select>
                    </div>
                  </div>

                  {matForm.type === 'Online Classroom' ? (
                    <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-[#081B5E] dark:text-blue-300">
                          <Video className="h-4 w-4" />
                          <span>Live Virtual Classroom Schedule</span>
                        </div>
                        <Button type="button" size="sm" variant="outline" onClick={handleGenerateJitsiRoom}>
                          Instant Jitsi Classroom
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-medium mb-1">Classroom Platform</label>
                          <Select
                            value={matForm.platform}
                            onChange={(e) =>
                              setMatForm({
                                ...matForm,
                                platform: e.target.value as NonNullable<LearningMaterial['platform']>,
                              })
                            }
                          >
                            <option value="Jitsi Meet">Jitsi Meet</option>
                            <option value="Google Meet">Google Meet</option>
                            <option value="Zoom">Zoom</option>
                            <option value="Microsoft Teams">Microsoft Teams</option>
                            <option value="School Stream">School Stream</option>
                          </Select>
                        </div>
                        <div>
                          <label className="block font-medium mb-1">Duration (minutes)</label>
                          <Input
                            type="number"
                            min={15}
                            max={240}
                            value={matForm.durationMinutes}
                            onChange={(e) =>
                              setMatForm({ ...matForm, durationMinutes: Number(e.target.value || 45) })
                            }
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">Session Date</label>
                          <Input
                            type="date"
                            value={matForm.scheduledDate}
                            onChange={(e) => setMatForm({ ...matForm, scheduledDate: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">Start Time</label>
                          <Input
                            type="time"
                            value={matForm.scheduledTime}
                            onChange={(e) => setMatForm({ ...matForm, scheduledTime: e.target.value })}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block font-medium mb-1">Meeting Link (leave blank to auto-create Jitsi room)</label>
                        <Input
                          type="url"
                          placeholder="https://meet.jit.si/..."
                          value={matForm.meetingUrl}
                          onChange={(e) => setMatForm({ ...matForm, meetingUrl: e.target.value })}
                        />
                      </div>
                      <label className="flex items-center gap-2 font-medium cursor-pointer text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={matForm.isVacationClass}
                          onChange={(e) => setMatForm({ ...matForm, isVacationClass: e.target.checked })}
                        />
                        <span>Vacation / Holiday Online Class</span>
                      </label>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Resource / Reference Link (Optional)</label>
                        <Input
                          type="url"
                          placeholder="https://..."
                          value={matForm.resourceUrl}
                          onChange={(e) => setMatForm({ ...matForm, resourceUrl: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Due Date (for Assignments)</label>
                        <Input
                          type="date"
                          value={matForm.dueDate}
                          onChange={(e) => setMatForm({ ...matForm, dueDate: e.target.value })}
                        />
                      </div>
                    </div>
                  )}

                  {matForm.type === 'Online Quiz' && (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                      <div>
                        <label className="block font-medium mb-1">Objective Question Prompt *</label>
                        <Input
                          required
                          placeholder="Enter practice / assessment question"
                          value={matForm.quizPrompt}
                          onChange={(e) => setMatForm({ ...matForm, quizPrompt: e.target.value })}
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <Input
                          placeholder="Option A"
                          value={matForm.optA}
                          onChange={(e) => setMatForm({ ...matForm, optA: e.target.value })}
                        />
                        <Input
                          placeholder="Option B"
                          value={matForm.optB}
                          onChange={(e) => setMatForm({ ...matForm, optB: e.target.value })}
                        />
                        <Input
                          placeholder="Option C"
                          value={matForm.optC}
                          onChange={(e) => setMatForm({ ...matForm, optC: e.target.value })}
                        />
                        <Select
                          value={matForm.correctIndex}
                          onChange={(e) => setMatForm({ ...matForm, correctIndex: Number(e.target.value) })}
                        >
                          <option value={0}>Correct: Option A</option>
                          <option value={1}>Correct: Option B</option>
                          <option value={2}>Correct: Option C</option>
                        </Select>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Instructions / Lesson Summary</label>
                    <Textarea
                      placeholder="Write clear instructions, topics to revise during vacation, or submission guidance..."
                      value={matForm.description}
                      onChange={(e) => setMatForm({ ...matForm, description: e.target.value })}
                    />
                  </div>
                  <Button type="submit" size="sm">
                    {matForm.type === 'Online Classroom' ? 'Schedule Online Classroom' : 'Publish to Class Portal'}
                  </Button>
                </form>

                {teacherMaterials.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 pt-2 text-xs">
                    {teacherMaterials.map((m) => {
                      const safeLink = getSafeExternalUrl(m.meetingUrl || m.resourceUrl);
                      return (
                        <div key={m.id} className="py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {m.title}
                              {m.isVacationClass && (
                                <span className="ml-2 text-[11px] font-semibold text-indigo-700 dark:text-indigo-400">
                                  · Vacation Class
                                </span>
                              )}
                            </div>
                            <div className="text-slate-500">
                              {classes.find((c) => c.id === m.classId)?.name || 'Class'} · {m.type}
                              {m.scheduledDate ? ` · ${m.scheduledDate}${m.scheduledTime ? ` at ${m.scheduledTime}` : ''}` : ''}
                              {m.dueDate ? ` · Due ${m.dueDate}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {safeLink && (
                              <a
                                href={safeLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#081B5E] hover:bg-slate-100 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-slate-800"
                              >
                                <ExternalLink className="h-3 w-3" />
                                {m.type === 'Online Classroom' ? 'Join Room' : 'Open'}
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteTenantRecord(school.id, 'learningMaterials', m.id);
                                setNotice(`Removed "${m.title}".`);
                              }}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              aria-label={`Delete ${m.title}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          )}

          {tab === 'messages' && (
            <Card className="p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">
                    Parent Messages · {activeTeacher?.fullName}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Direct questions and messages sent by parents of students in your assigned classes ({teacherMessages.length} message{teacherMessages.length === 1 ? '' : 's'})
                  </p>
                </div>
                {onRefreshMessages && (
                  <Button size="sm" variant="outline" onClick={onRefreshMessages}>
                    Refresh Inbox
                  </Button>
                )}
              </div>

              {teacherMessages.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                  <MessageSquareWarning className="h-7 w-7 mx-auto mb-2 text-slate-400" />
                  <p className="font-semibold text-slate-700 dark:text-slate-300">No Parent Messages Yet</p>
                  <p className="mt-1">
                    When parents of students in your assigned classes message you from the Parent Portal, they appear here for your reply.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {teacherMessages.map((item) => {
                    const currentStatus =
                      statusDrafts[item.id] ?? (item.status === 'open' ? 'resolved' : item.status);
                    const currentReply = replyDrafts[item.id] ?? item.adminReply ?? '';
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-200 p-4 space-y-3 dark:border-slate-800"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="text-sm font-semibold text-slate-950 dark:text-white">
                              {item.subject}
                            </div>
                            <div className="text-xs text-slate-500">
                              From: <strong className="text-slate-700 dark:text-slate-200">{item.parentName}</strong>{' '}
                              ({item.parentPhone || item.submittedByEmail}) · Ward:{' '}
                              <strong className="text-slate-700 dark:text-slate-200">{item.studentName}</strong> ({item.studentCode} · {item.className}) ·{' '}
                              {formatDate(item.createdAt)}
                            </div>
                          </div>
                          <span
                            className={`text-xs font-semibold capitalize ${
                              item.status === 'resolved'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : item.status === 'in_review'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {item.status.replace('_', ' ')}
                          </span>
                        </div>

                        <p className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:bg-slate-950/60 dark:text-slate-200">
                          {item.message}
                        </p>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                          <div className="md:col-span-3">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Status</label>
                            <Select
                              value={currentStatus}
                              onChange={(e) =>
                                setStatusDrafts({
                                  ...statusDrafts,
                                  [item.id]: e.target.value as ParentComplaint['status'],
                                })
                              }
                            >
                              <option value="open">Open</option>
                              <option value="in_review">In Review</option>
                              <option value="resolved">Resolved</option>
                            </Select>
                          </div>
                          <div className="md:col-span-7">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Your Reply to Parent</label>
                            <Textarea
                              rows={2}
                              placeholder="Write your feedback or update for this parent..."
                              value={currentReply}
                              onChange={(e) =>
                                setReplyDrafts({ ...replyDrafts, [item.id]: e.target.value })
                              }
                            />
                          </div>
                          <div className="md:col-span-2 md:pt-5">
                            <Button
                              size="sm"
                              className="w-full"
                              disabled={savingReplyId === item.id || !currentReply.trim()}
                              onClick={() => handleSendTeacherReply(item)}
                            >
                              <Send className="h-3.5 w-3.5" />
                              {savingReplyId === item.id ? 'Sending...' : 'Reply'}
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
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
                    <Button size="sm" variant="outline" onClick={() => setIdCardStudent(profileStudent)}>
                      <IdCard className="h-3.5 w-3.5" /> Printable ID Card (Front &amp; Back)
                    </Button>
                    {latestExam && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setReportPreviewStudent(profileStudent)}
                        >
                          <Eye className="h-3.5 w-3.5" /> View Report Card
                        </Button>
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
                              attendanceSummary: computeStudentAttendanceSummary(attendance, profileStudent.id),
                              teacherName: activeTeacher?.fullName,
                            })
                          }
                        >
                          <FileDown className="h-3.5 w-3.5" /> Terminal Report PDF
                        </Button>
                      </>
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

      {reportPreviewStudent && latestExam && (
        <ReportCardPreviewModal
          open={Boolean(reportPreviewStudent)}
          onClose={() => setReportPreviewStudent(null)}
          school={school}
          student={reportPreviewStudent}
          className={
            classes.find((c) => c.id === reportPreviewStudent.classId)?.name ||
            activeClassEntry?.classRoom.name ||
            'Class'
          }
          exam={latestExam}
          academicYearName={academicYears[0]?.name || 'Current Year'}
          termName={terms[0]?.name || 'Current Term'}
          marks={marks.filter(
            (m) => m.examId === latestExam.id && m.studentId === reportPreviewStudent.id
          )}
          subjects={subjects}
          attendanceSummary={computeStudentAttendanceSummary(attendance, reportPreviewStudent.id)}
          teacherName={activeTeacher?.fullName}
        />
      )}

      <StudentIdCardModal
        open={Boolean(idCardStudent)}
        onClose={() => setIdCardStudent(null)}
        school={school}
        student={idCardStudent}
        className={
          idCardStudent
            ? classes.find((c) => c.id === idCardStudent.classId)?.name ||
              activeClassEntry?.classRoom.name ||
              'Class'
            : 'Class'
        }
      />
    </div>
  );
};
