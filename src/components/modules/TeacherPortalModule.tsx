import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  FileWarning,
  GraduationCap,
  IdCard,
  Layers,
  LayoutGrid,
  Lock,
  MessageSquare,
  MessageSquareWarning,
  Paperclip,
  Pencil,
  PenTool,
  Plus,
  Receipt,
  Save,
  Send,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  AcademicYear,
  AttendanceRecord,
  ChatMessage,
  ClassRoom,
  ClassroomSlide,
  Employee,
  Exam,
  FeeStructure,
  Invoice,
  LearningMaterial,
  ParentComplaint,
  PaymentRecord,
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
  deleteTeacherMaterial,
  gradeStudentAssignment,
  logAuditEvent,
  publishTeacherMaterial,
  replyTeacherMessage,
  submitLockedClassAttendance,
  updateTenantRecord,
  uploadTeacherMaterialFile,
} from '../../services/edugapService';
import { downloadReportCardPdf } from '../../lib/pdfService';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { formatDate, getInitials } from '../../lib/utils';
import {
  resolveSchoolStaffGroupHref,
  resolveSchoolWhatsAppHref,
  WhatsAppButton,
} from '../../lib/whatsapp';
import { convertPdfToSlidePages } from '../../lib/pdfCanvasRenderer';
import { convertPptxToSlideImageFiles } from '../../lib/officeDocumentRenderer';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';
import { ChatRoomModule } from './ChatRoomModule';
import { ReportCardPreviewModal } from '../modals/ReportCardPreviewModal';
import { StudentIdCardModal } from '../modals/StudentIdCardModal';
import { StudentEditRequestModal } from '../modals/StudentEditRequestModal';
import { TeacherDashboardOverview } from '../dashboards/TeacherDashboardOverview';
import { StaffPayslipsModule } from './StaffPayslipsModule';
import {
  StaffQueriesPanel,
  StudentEditApprovalsPanel,
  WeeklyLessonPlansPanel,
} from './HeadmasterWorkflowsModule';
import { LiveClassroomBoardModal } from '../classroom/LiveClassroomBoardModal';
import { InAppLessonViewerModal } from '../classroom/InAppLessonViewerModal';
import { DepartmentTimetableWorkspace } from '../academics/DepartmentTimetableWorkspace';
import { DepartmentTeacherAssignmentsPanel } from '../academics/DepartmentTeacherAssignmentsPanel';
import {
  getClassDepartment,
  getHeadedDepartmentsForEmployee,
  normalizeDepartmentName,
} from '../../lib/departmentUtils';
import {
  doesTeacherTeachSubjectInClass,
  getSubjectColor,
  getTeacherColor,
  getShortInitials,
} from '../../lib/timetableColors';
import { CalendarDays } from 'lucide-react';

export type TeacherTab =
  | 'overview'
  | 'classes'
  | 'marks'
  | 'attendance'
  | 'timetable'
  | 'lesson_plans'
  | 'student_edits'
  | 'queries'
  | 'dept_timetable'
  | 'dept_teachers'
  | 'messages'
  | 'payslips'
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

function formatFileBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface TeacherPortalModuleProps {
  school: School;
  employees: Employee[];
  classes: ClassRoom[];
  allSchoolClasses?: ClassRoom[];
  subjects: Subject[];
  students: Student[];
  exams: Exam[];
  marks: StudentMark[];
  attendance: AttendanceRecord[];
  timetables: TimetableSlot[];
  allSchoolTimetables?: TimetableSlot[];
  learningMaterials: LearningMaterial[];
  chatMessages: ChatMessage[];
  complaints?: ParentComplaint[];
  academicYears: AcademicYear[];
  terms: Term[];
  feeStructures?: FeeStructure[];
  invoices?: Invoice[];
  payments?: PaymentRecord[];
  memberRole?: string;
  linkedEmployeeId?: string;
  actorUid: string;
  actorEmail: string;
  allowTeacherSwitch?: boolean;
  onRefreshMessages?: () => void;
  onTimetableSlotSaved?: (slot: TimetableSlot) => void;
  onTimetableSlotDeleted?: (slotId: string) => void;
  onMaterialCreated?: (material: LearningMaterial) => void;
  onMaterialUpdated?: (material: LearningMaterial) => void;
  onMaterialDeleted?: (materialId: string) => void;
  onAttendanceSubmitted?: (records: AttendanceRecord[]) => void;
  onStudentUpdated?: (student: Student) => void;
  onSchoolUpdated?: (school: School) => void;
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
  allSchoolClasses,
  subjects,
  students,
  exams,
  marks,
  attendance,
  timetables,
  allSchoolTimetables,
  learningMaterials,
  chatMessages,
  complaints = [],
  academicYears,
  terms,
  feeStructures = [],
  invoices = [],
  payments = [],
  memberRole,
  linkedEmployeeId,
  actorUid,
  actorEmail,
  allowTeacherSwitch = false,
  onRefreshMessages,
  onTimetableSlotSaved,
  onTimetableSlotDeleted,
  onMaterialCreated,
  onMaterialUpdated,
  onMaterialDeleted,
  onAttendanceSubmitted,
  onStudentUpdated,
  onSchoolUpdated,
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
    !allowTeacherSwitch &&
    (memberRole === 'Teacher' || memberRole === 'Class Teacher' || memberRole === 'Departmental Head');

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

  const effectiveClassesForDepts = allSchoolClasses && allSchoolClasses.length > 0 ? allSchoolClasses : classes;
  const headedDepartments = useMemo(
    () =>
      getHeadedDepartmentsForEmployee(
        school,
        activeTeacher,
        actorEmail,
        memberRole,
        effectiveClassesForDepts
      ),
    [school, activeTeacher, actorEmail, memberRole, effectiveClassesForDepts]
  );

  const effectiveTimetablesForDepts =
    allSchoolTimetables && allSchoolTimetables.length > 0 ? allSchoolTimetables : timetables;

  const headedDeptNameSet = useMemo(
    () => new Set(headedDepartments.map((d) => normalizeDepartmentName(d.name).toLowerCase()).filter(Boolean)),
    [headedDepartments]
  );

  const hodScopedClasses = useMemo(() => {
    if (allowTeacherSwitch) return effectiveClassesForDepts;
    if (headedDeptNameSet.size === 0) return [];
    return effectiveClassesForDepts.filter((cls) =>
      headedDeptNameSet.has(normalizeDepartmentName(getClassDepartment(cls, school)).toLowerCase())
    );
  }, [allowTeacherSwitch, effectiveClassesForDepts, headedDeptNameSet, school]);

  const hodScopedClassIdSet = useMemo(
    () => new Set(hodScopedClasses.map((c) => c.id)),
    [hodScopedClasses]
  );

  const hodScopedSubjects = useMemo(() => {
    if (allowTeacherSwitch) return subjects;
    if (headedDeptNameSet.size === 0) return [];
    return subjects.filter((sub) => {
      const subDept = normalizeDepartmentName(sub.department).toLowerCase();
      if (subDept && headedDeptNameSet.has(subDept)) return true;
      if (Array.isArray(sub.classIds) && sub.classIds.some((cid) => hodScopedClassIdSet.has(cid))) {
        return true;
      }
      return !subDept && (!sub.classIds || sub.classIds.length === 0);
    });
  }, [allowTeacherSwitch, subjects, headedDeptNameSet, hodScopedClassIdSet]);

  const hodScopedTimetables = useMemo(() => {
    if (allowTeacherSwitch) return effectiveTimetablesForDepts;
    if (headedDeptNameSet.size === 0) return [];
    const knownClassIds = new Set(effectiveClassesForDepts.map((c) => c.id));
    return effectiveTimetablesForDepts.filter((slot) => {
      if (hodScopedClassIdSet.has(slot.classId)) return true;
      if (knownClassIds.has(slot.classId)) return false;
      const slotDept = normalizeDepartmentName(slot.department).toLowerCase();
      return Boolean(slotDept && headedDeptNameSet.has(slotDept));
    });
  }, [allowTeacherSwitch, effectiveTimetablesForDepts, effectiveClassesForDepts, headedDeptNameSet, hodScopedClassIdSet]);

  const departmentsNeedingTimetable = useMemo(() => {
    if (headedDepartments.length === 0) return [];
    const scheduledClassIds = new Set(effectiveTimetablesForDepts.map((slot) => slot.classId));
    return headedDepartments.filter((dept) => {
      const deptNameLower = normalizeDepartmentName(dept.name).toLowerCase();
      const deptClasses = hodScopedClasses.filter(
        (cls) => normalizeDepartmentName(getClassDepartment(cls, school)).toLowerCase() === deptNameLower
      );
      if (deptClasses.length === 0) return true;
      return !deptClasses.some((cls) => scheduledClassIds.has(cls.id));
    });
  }, [headedDepartments, hodScopedClasses, effectiveTimetablesForDepts, school]);

  const [hodTimetablePromptOpen, setHodTimetablePromptOpen] = useState(false);

  useEffect(() => {
    if (allowTeacherSwitch) return;
    if (departmentsNeedingTimetable.length === 0) {
      setHodTimetablePromptOpen(false);
      return;
    }
    const dismissKey = `edugap_hod_tt_prompt_${school.id}_${actorUid}`;
    try {
      if (window.sessionStorage.getItem(dismissKey) === '1') return;
      window.sessionStorage.setItem(dismissKey, '1');
    } catch {
      // Ignore storage errors
    }
    setHodTimetablePromptOpen(true);
  }, [allowTeacherSwitch, departmentsNeedingTimetable.length, school.id, actorUid]);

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
        Boolean(
          sub.classTeacherMap &&
            Object.values(sub.classTeacherMap).includes(activeTeacher.id)
        ) ||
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

      const mappedClassIds = sub.classTeacherMap
        ? Object.entries(sub.classTeacherMap)
            .filter(([, tid]) => tid === activeTeacher.id)
            .map(([cid]) => cid)
        : [];

      const isExplicitlyOnEmp = Boolean(activeTeacher.subjectIds?.includes(sub.id));

      const candidateClassIds = Array.from(
        new Set([...(sub.classIds || []), ...mappedClassIds, ...timetableClassIds])
      );

      if (candidateClassIds.length > 0) {
        candidateClassIds.forEach((cid) => {
          const explicitOther =
            sub.classTeacherMap?.[cid] && sub.classTeacherMap[cid] !== activeTeacher.id;
          const matchesTimetable = timetableClassIds.includes(cid);
          const matchesMap = mappedClassIds.includes(cid);
          if (
            matchesTimetable ||
            matchesMap ||
            (!explicitOther &&
              (doesTeacherTeachSubjectInClass(sub, activeTeacher.id, cid) ||
                isExplicitlyOnEmp))
          ) {
            addSubjectToClass(cid, sub);
          }
        });
      } else if (activeTeacher.assignedClassIds && activeTeacher.assignedClassIds.length > 0) {
        activeTeacher.assignedClassIds.forEach((cid) => {
          const explicitOther =
            sub.classTeacherMap?.[cid] && sub.classTeacherMap[cid] !== activeTeacher.id;
          if (!explicitOther) {
            addSubjectToClass(cid, sub);
          }
        });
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
  const [draftScores, setDraftScores] = useState<Record<string, Record<string, number | string>>>({});
  const [draftComments, setDraftComments] = useState<Record<string, string>>({});
  const [savingMarks, setSavingMarks] = useState(false);
  const [marksError, setMarksError] = useState('');
  const [marksSuccess, setMarksSuccess] = useState('');
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attSession, setAttSession] = useState<'Morning' | 'Afternoon' | 'Full Day'>('Morning');
  const [draftAttendance, setDraftAttendance] = useState<Record<string, AttendanceRecord['status']>>({});
  const [submittedLocalRecords, setSubmittedLocalRecords] = useState<AttendanceRecord[]>([]);
  const [showSubmitAttModal, setShowSubmitAttModal] = useState(false);
  const [submittingAttendance, setSubmittingAttendance] = useState(false);
  const [attendanceError, setAttendanceError] = useState('');
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);
  const [editRequestStudent, setEditRequestStudent] = useState<Student | null>(null);
  const [reportPreviewStudent, setReportPreviewStudent] = useState<Student | null>(null);
  const [idCardStudent, setIdCardStudent] = useState<Student | null>(null);

  // E-Learning, Assignment & Online Classroom creation state for teacher
  const [matForm, setMatForm] = useState({
    title: '',
    type: 'PDF Note' as LearningMaterial['type'],
    description: '',
    resourceUrl: '',
    dueDate: '',
    maxScore: 100,
    platform: 'School Stream' as NonNullable<LearningMaterial['platform']>,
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
  const [matSlides, setMatSlides] = useState<ClassroomSlide[]>([]);
  const [slideDraftTitle, setSlideDraftTitle] = useState('');
  const [slideDraftBody, setSlideDraftBody] = useState('');
  const [uploadingSlides, setUploadingSlides] = useState(false);
  const [uploadedAttachment, setUploadedAttachment] = useState<{
    attachmentUrl: string;
    attachmentName: string;
    attachmentMime: string;
    attachmentSizeBytes: number;
  } | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [publishingMat, setPublishingMat] = useState(false);
  const [matError, setMatError] = useState('');

  // Live Classroom Board, Lesson Preview, and Assignment Grading modals
  const [liveClassroomMaterial, setLiveClassroomMaterial] = useState<LearningMaterial | null>(null);
  const [previewLessonMaterial, setPreviewLessonMaterial] = useState<LearningMaterial | null>(null);
  const [gradingAssignmentId, setGradingAssignmentId] = useState<string | null>(null);
  const [gradeScoreDrafts, setGradeScoreDrafts] = useState<Record<string, string>>({});
  const [gradeFeedbackDrafts, setGradeFeedbackDrafts] = useState<Record<string, string>>({});
  const [savingGradeKey, setSavingGradeKey] = useState<string | null>(null);
  const [gradingNotice, setGradingNotice] = useState('');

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
    if (!activeClassEntry.isHomeroom) {
      return activeClassEntry.taughtSubjects;
    }
    // Class teachers see their taught subjects plus subjects explicitly linked to THIS class (never unrelated school subjects)
    const classId = activeClassEntry.classRoom.id;
    const taughtIds = new Set(activeClassEntry.taughtSubjects.map((s) => s.id));
    const timetableSubjectIds = new Set(
      timetables.filter((slot) => slot.classId === classId).map((slot) => slot.subjectId)
    );
    const linkedClassSubjects = subjects.filter(
      (s) =>
        !taughtIds.has(s.id) &&
        ((Array.isArray(s.classIds) && s.classIds.includes(classId)) || timetableSubjectIds.has(s.id))
    );
    return [...activeClassEntry.taughtSubjects, ...linkedClassSubjects];
  }, [activeClassEntry, subjects, timetables]);

  useEffect(() => {
    if (
      availableSubjectsForSelectedClass.length > 0 &&
      !availableSubjectsForSelectedClass.some((s) => s.id === selectedSubjectId)
    ) {
      setSelectedSubjectId(availableSubjectsForSelectedClass[0].id);
    } else if (availableSubjectsForSelectedClass.length === 0 && selectedSubjectId) {
      setSelectedSubjectId('');
    }
  }, [availableSubjectsForSelectedClass, selectedSubjectId]);

  useEffect(() => {
    setMarksError('');
    setMarksSuccess('');
  }, [selectedExamId, selectedClassId, selectedSubjectId]);

  useEffect(() => {
    setDraftAttendance({});
    setAttendanceError('');
  }, [selectedClassId, attDate, attSession]);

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

  const effectiveAssessmentComponents = useMemo(() => {
    if (Array.isArray(school.assessmentComponents) && school.assessmentComponents.length > 0) {
      return school.assessmentComponents;
    }
    return [
      { id: 'ca', name: 'Class Work / CA', weight: 30 },
      { id: 'exam', name: 'Examination', weight: 70 },
    ];
  }, [school.assessmentComponents]);

  const effectiveGradingScale = useMemo(
    () => (Array.isArray(school.gradingScale) ? school.gradingScale : []),
    [school.gradingScale]
  );

  const mergedAttendance = useMemo(() => {
    if (submittedLocalRecords.length === 0) return attendance;
    const byId = new Map<string, AttendanceRecord>();
    attendance.forEach((a) => byId.set(a.id, a));
    submittedLocalRecords.forEach((a) => byId.set(a.id, a));
    return Array.from(byId.values());
  }, [attendance, submittedLocalRecords]);

  const slotAttendanceRecords = useMemo(() => {
    if (!activeClassEntry) return [] as AttendanceRecord[];
    const classId = activeClassEntry.classRoom.id;
    const classStudentIdSet = new Set(classStudents.map((s) => s.id));
    return mergedAttendance.filter(
      (a) =>
        a.type === 'student' &&
        a.date?.slice(0, 10) === attDate &&
        a.session === attSession &&
        (a.classId === classId || (!a.classId && classStudentIdSet.has(a.targetId)))
    );
  }, [mergedAttendance, activeClassEntry, classStudents, attDate, attSession]);

  const isAttendanceLocked = useMemo(
    () => slotAttendanceRecords.some((a) => Boolean(a.locked || a.submitted)),
    [slotAttendanceRecords]
  );

  const lockedAttendanceMeta = useMemo(
    () => slotAttendanceRecords.find((a) => Boolean(a.locked || a.submitted)) || null,
    [slotAttendanceRecords]
  );

  const handleSaveMarks = async () => {
    if (!activeExam || activeExam.status === 'locked' || !activeClassEntry || !selectedSubjectId) {
      return;
    }
    if (classStudents.length === 0) {
      setMarksError('No active students are enrolled in this class yet.');
      return;
    }
    setSavingMarks(true);
    setMarksError('');
    setMarksSuccess('');
    try {
      const targetSubjectName = subjects.find((s) => s.id === selectedSubjectId)?.name || 'subject';
      for (const stu of classStudents) {
        const existingMark = marks.find(
          (m) =>
            m.examId === activeExam.id &&
            m.studentId === stu.id &&
            m.subjectId === selectedSubjectId
        );
        const rawDraft = draftScores[stu.id] || {};
        const normalizedScores: Record<string, number> = {};
        effectiveAssessmentComponents.forEach((c) => {
          const candidate =
            rawDraft[c.id] !== undefined ? rawDraft[c.id] : existingMark?.componentScores?.[c.id];
          const num = candidate === '' || candidate === undefined ? 0 : Number(candidate);
          normalizedScores[c.id] = Number.isFinite(num)
            ? Math.min(c.weight, Math.max(0, num))
            : 0;
        });

        const total = effectiveAssessmentComponents.reduce(
          (sum, c) => sum + Number(normalizedScores[c.id] || 0),
          0
        );
        const clampedTotal = Math.min(100, Math.max(0, total));
        const { grade, remark } = computeGrade(clampedTotal, effectiveGradingScale);
        const teacherComment = (draftComments[stu.id] ?? existingMark?.teacherComment ?? '').trim();

        if (existingMark) {
          await updateTenantRecord(school.id, 'marks', existingMark.id, {
            componentScores: normalizedScores,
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
            componentScores: normalizedScores,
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
      const okText = `Saved ${targetSubjectName} marks & assessment comments for ${classStudents.length} students in ${activeClassEntry.classRoom.name}.`;
      setMarksSuccess(okText);
      setNotice(okText);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to save marks right now. Please check your connection and try again.';
      setMarksError(msg);
      setNotice(msg);
    } finally {
      setSavingMarks(false);
    }
  };

  const handleMarkAttendanceDraft = (studentId: string, status: AttendanceRecord['status']) => {
    if (isAttendanceLocked) return;
    setAttendanceError('');
    setDraftAttendance((prev) => ({ ...prev, [studentId]: status }));
  };

  const handleMarkAllPresent = () => {
    if (isAttendanceLocked) return;
    setAttendanceError('');
    const next: Record<string, AttendanceRecord['status']> = {};
    classStudents.forEach((stu) => {
      next[stu.id] = 'present';
    });
    setDraftAttendance(next);
  };

  const handleConfirmSubmitAttendance = async () => {
    if (!activeClassEntry || isAttendanceLocked) return;
    const recordsToSubmit: Array<{ studentId: string; status: AttendanceRecord['status'] }> = [];
    classStudents.forEach((stu) => {
      const existingUnlocked = slotAttendanceRecords.find((a) => a.targetId === stu.id);
      const status = draftAttendance[stu.id] || existingUnlocked?.status;
      if (status) {
        recordsToSubmit.push({ studentId: stu.id, status });
      }
    });
    if (recordsToSubmit.length === 0) {
      setAttendanceError('Mark at least one student before submitting attendance.');
      setShowSubmitAttModal(false);
      return;
    }

    setSubmittingAttendance(true);
    setAttendanceError('');
    try {
      const result = await submitLockedClassAttendance(school.id, {
        classId: activeClassEntry.classRoom.id,
        date: attDate,
        session: attSession,
        records: recordsToSubmit,
      });
      setSubmittedLocalRecords((prev) => {
        const filtered = prev.filter(
          (a) =>
            !(
              a.type === 'student' &&
              a.classId === activeClassEntry.classRoom.id &&
              a.date?.slice(0, 10) === attDate &&
              a.session === attSession
            )
        );
        return [...filtered, ...result.records];
      });
      onAttendanceSubmitted?.(result.records);
      setDraftAttendance({});
      setShowSubmitAttModal(false);
      setNotice(
        `Submitted and permanently locked ${attSession} attendance for ${activeClassEntry.classRoom.name} on ${attDate} (${result.count} student${result.count === 1 ? '' : 's'}).`
      );
    } catch (err) {
      setAttendanceError(
        err instanceof Error ? err.message : 'Unable to submit and lock attendance right now.'
      );
      setShowSubmitAttModal(false);
    } finally {
      setSubmittingAttendance(false);
    }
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

  const handleMaterialFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMatError('');
    setUploadingFile(true);
    try {
      const uploaded = await uploadTeacherMaterialFile({
        schoolId: school.id,
        classId: activeClassEntry?.classRoom.id,
        file,
      });
      setUploadedAttachment(uploaded);
      if (!matForm.title.trim()) {
        const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        setMatForm((prev) => ({ ...prev, title: cleanTitle }));
      }
      setNotice(`Uploaded file "${uploaded.attachmentName}" (${formatFileBytes(uploaded.attachmentSizeBytes)}) ready to publish.`);
    } catch (err) {
      setMatError(err instanceof Error ? err.message : 'Unable to upload file.');
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const handleSlideImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setMatError('');
    setUploadingSlides(true);
    try {
      const added: ClassroomSlide[] = [];
      for (let i = 0; i < Math.min(files.length, 30); i++) {
        const f = files[i];
        const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
        const isPptx =
          f.type ===
            'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
          /\.pptx$/i.test(f.name);
        if (isPdf || isPptx) {
          const baseTitle = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Slide';
          const pageEntries = isPdf
            ? await convertPdfToSlidePages({
                fileOrBlob: f,
                baseTitle,
                maxPages: 25,
              })
            : await (async () => {
                const res = await convertPptxToSlideImageFiles({
                  blob: f,
                  baseTitle,
                  maxSlides: 30,
                });
                return res.files.map((file) => ({ file, width: res.width, height: res.height }));
              })();
          for (let p = 0; p < pageEntries.length; p++) {
            const entry = pageEntries[p];
            const uploaded = await uploadTeacherMaterialFile({
              schoolId: school.id,
              classId: activeClassEntry?.classRoom.id,
              file: entry.file,
            });
            added.push({
              id: `sl_${Date.now()}_${i}_${p}`,
              title: `${baseTitle} · ${isPptx ? 'Slide' : 'Page'} ${p + 1}`,
              imageUrl: uploaded.attachmentUrl,
              width: entry.width,
              height: entry.height,
              strokes: [],
            });
          }
          continue;
        }
        const uploaded = await uploadTeacherMaterialFile({
          schoolId: school.id,
          classId: activeClassEntry?.classRoom.id,
          file: f,
        });
        added.push({
          id: `sl_${Date.now()}_${i}`,
          title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || `Slide ${matSlides.length + added.length + 1}`,
          imageUrl: uploaded.attachmentUrl,
          strokes: [],
        });
      }
      setMatSlides((prev) => [...prev, ...added]);
      if (!matForm.title.trim() && added[0]?.title) {
        setMatForm((prev) => ({ ...prev, title: added[0].title?.replace(/\s*·\s*Page\s*\d+$/i, '') || '' }));
      }
      setNotice(`Added ${added.length} slide${added.length === 1 ? '' : 's'} ready to publish for students.`);
    } catch (err) {
      setMatError(err instanceof Error ? err.message : 'Unable to process or upload slides.');
    } finally {
      setUploadingSlides(false);
      e.target.value = '';
    }
  };

  const handlePublishMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassEntry) {
      setMatError('Select a class before publishing.');
      return;
    }
    if (!matForm.title.trim()) {
      setMatError('Please enter a title before publishing.');
      return;
    }
    const targetSubjectId =
      selectedSubjectId || availableSubjectsForSelectedClass[0]?.id || assignedSubjects[0]?.id || '';
    if (!targetSubjectId) {
      setMatError('No subject is linked to this class yet. Ask your Departmental Head to assign subjects first.');
      return;
    }
    setMatError('');
    setPublishingMat(true);
    const isClassroom = matForm.type === 'Online Classroom';
    const isQuiz = matForm.type === 'Online Quiz';
    const isAssignment = matForm.type === 'Assignment';
    const generatedRoom =
      isClassroom && matForm.platform === 'Jitsi Meet' && !matForm.meetingUrl.trim()
        ? `https://meet.jit.si/edugap-${(school.name || school.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`
        : matForm.meetingUrl.trim();

    try {
      const created = await publishTeacherMaterial({
        schoolId: school.id,
        title: matForm.title.trim(),
        subjectId: targetSubjectId,
        classId: activeClassEntry.classRoom.id,
        type: matForm.type,
        description: matForm.description.trim(),
        resourceUrl: matForm.resourceUrl.trim() || (isClassroom && generatedRoom ? generatedRoom : undefined),
        ...(uploadedAttachment
          ? {
              attachmentUrl: uploadedAttachment.attachmentUrl,
              attachmentName: uploadedAttachment.attachmentName,
              attachmentMime: uploadedAttachment.attachmentMime,
              attachmentSizeBytes: uploadedAttachment.attachmentSizeBytes,
            }
          : {}),
        dueDate: matForm.dueDate || undefined,
        maxScore: isAssignment ? Math.max(1, Number(matForm.maxScore || 100)) : undefined,
        slides: matSlides.length > 0 ? matSlides : undefined,
        platform: isClassroom ? matForm.platform : undefined,
        meetingUrl: isClassroom && generatedRoom ? generatedRoom : undefined,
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

      onMaterialCreated?.(created);
      setMatForm((prev) => ({
        ...prev,
        title: '',
        description: '',
        resourceUrl: '',
        dueDate: '',
        maxScore: 100,
        meetingUrl: '',
        roomCode: '',
        quizPrompt: '',
        optA: '',
        optB: '',
        optC: '',
      }));
      setUploadedAttachment(null);
      setMatSlides([]);
      setSlideDraftTitle('');
      setSlideDraftBody('');
      setNotice(
        isClassroom
          ? `Published ${matForm.isVacationClass ? 'Vacation ' : ''}Online Classroom for ${activeClassEntry.classRoom.name}. Click "Start Live Board" to begin teaching.`
          : `Published ${matForm.type} to ${activeClassEntry.classRoom.name}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to publish class material or online classroom.';
      setMatError(msg);
      setNotice(msg);
    } finally {
      setPublishingMat(false);
    }
  };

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
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Assigned Classes:{' '}
                    <strong className="font-bold text-slate-950 dark:text-white">
                      {accessibleClasses.length > 0
                        ? accessibleClasses.map((c) => c.classRoom.name).join(', ')
                        : 'None assigned'}
                    </strong>{' '}
                    · {assignedSubjects.length} Subject{assignedSubjects.length === 1 ? '' : 's'} ·{' '}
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
                {(() => {
                  const schoolWa = resolveSchoolWhatsAppHref(
                    school,
                    `Hello ${school.name}, I am ${activeTeacher?.fullName || actorEmail} from the Teacher Portal.`
                  );
                  const staffGroupWa = resolveSchoolStaffGroupHref(school);
                  return (
                    <>
                      {schoolWa && (
                        <WhatsAppButton
                          href={schoolWa}
                          label="School WhatsApp"
                          size="sm"
                          title={`Send a WhatsApp message to ${school.name}`}
                        />
                      )}
                      {staffGroupWa && (
                        <WhatsAppButton
                          href={staffGroupWa}
                          label="Staff Group"
                          size="sm"
                          variant="soft"
                          title={`Join ${school.name} Staff WhatsApp Group`}
                        />
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          </Card>

          {/* Navigation Tabs */}
          <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 w-full sm:w-fit max-w-full dark:border-slate-800 dark:bg-slate-900">
            {[
              { key: 'overview', label: 'Dashboard', icon: LayoutGrid },
              { key: 'classes', label: 'My Classes & Students', icon: Users },
              { key: 'marks', label: 'Assessments & Marks', icon: Award },
              { key: 'attendance', label: 'Class Attendance', icon: CalendarCheck },
              { key: 'timetable', label: 'Online Class & Assignments', icon: BookOpen },
              { key: 'lesson_plans', label: 'Lesson Plans', icon: BookOpen },
              {
                key: 'student_edits',
                label:
                  headedDepartments.length > 0 || allowTeacherSwitch || memberRole === 'Departmental Head'
                    ? 'Student Edit Approvals'
                    : 'My Edit Requests',
                icon: ClipboardCheck,
              },
              { key: 'queries', label: 'My Queries', icon: FileWarning },
              ...(headedDepartments.length > 0 || allowTeacherSwitch || memberRole === 'Departmental Head'
                ? [
                    { key: 'dept_timetable', label: 'Department Timetable', icon: CalendarDays },
                    { key: 'dept_teachers', label: 'Department Teachers', icon: UserCheck },
                  ]
                : []),
              {
                key: 'messages',
                label: `Parent Messages${openTeacherMessagesCount > 0 ? ` (${openTeacherMessagesCount})` : ''}`,
                icon: MessageSquareWarning,
              },
              { key: 'payslips', label: 'My Payslips', icon: Receipt },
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

      {!allowTeacherSwitch && departmentsNeedingTimetable.length > 0 && tab !== 'dept_timetable' && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-700/70 dark:bg-amber-950/35 dark:text-amber-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CalendarDays className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Action Required: Draw Your Academic Timetable</div>
              <p className="text-[11px] opacity-90">
                As Departmental Head for{' '}
                <strong>{departmentsNeedingTimetable.map((d) => d.name).join(', ')}</strong>, please draw the academic timetable for learning so teachers and students can view their lesson schedules.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => setTab('dept_timetable')}
            className="bg-amber-700 hover:bg-amber-800 text-white shrink-0"
          >
            <CalendarDays className="h-3.5 w-3.5" /> Draw Academic Timetable
          </Button>
        </div>
      )}

      {tab === 'payslips' ? (
        <StaffPayslipsModule
          school={school}
          previewEmployeeId={allowTeacherSwitch ? activeTeacher?.id : undefined}
          fallbackEmployee={activeTeacher}
          actorEmail={actorEmail}
        />
      ) : tab === 'chat' ? (
        <ChatRoomModule
          school={school}
          employees={employees}
          messages={chatMessages}
          actorUid={actorUid}
          actorEmail={actorEmail}
          fixedSenderEmployee={activeTeacher}
          lockIdentity={isLockedTeacher}
        />
      ) : tab === 'dept_timetable' ? (
        <div className="space-y-4">
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Departmental Timetable Preparation
              </h3>
              <p className="text-xs text-slate-500">
                {headedDepartments.length > 0
                  ? `You are assigned as Departmental Head for ${headedDepartments.map((d) => d.name).join(', ')}. Access is strictly limited to your assigned department.`
                  : allowTeacherSwitch
                    ? 'Administrator preview: manage departmental timetables across all school departments.'
                    : 'No department is currently assigned to your account. Contact your School Administrator.'}
              </p>
            </div>
          </Card>
          <DepartmentTimetableWorkspace
            school={school}
            classes={allowTeacherSwitch ? effectiveClassesForDepts : hodScopedClasses}
            subjects={allowTeacherSwitch ? subjects : hodScopedSubjects}
            timetables={allowTeacherSwitch ? effectiveTimetablesForDepts : hodScopedTimetables}
            conflictTimetables={effectiveTimetablesForDepts}
            employees={employees}
            editableDepartmentNames={headedDepartments.map((d) => d.name)}
            canEditAllDepartments={allowTeacherSwitch}
            onSlotSaved={onTimetableSlotSaved}
            onSlotDeleted={onTimetableSlotDeleted}
            onSchoolUpdated={onSchoolUpdated}
          />
        </div>
      ) : tab === 'dept_teachers' ? (
        <DepartmentTeacherAssignmentsPanel
          mode="hod"
          school={school}
          classes={allowTeacherSwitch ? effectiveClassesForDepts : hodScopedClasses}
          subjects={allowTeacherSwitch ? subjects : hodScopedSubjects}
          employees={employees}
          headedDepartmentNames={headedDepartments.map((d) => d.name)}
          canManageAllDepartments={allowTeacherSwitch}
          onSchoolUpdated={onSchoolUpdated}
        />
      ) : tab === 'lesson_plans' ? (
        <WeeklyLessonPlansPanel
          school={school}
          classes={allowTeacherSwitch ? effectiveClassesForDepts : accessibleClasses.map((c) => c.classRoom)}
          subjects={subjects}
          mode={allowTeacherSwitch ? 'headmaster' : 'teacher'}
        />
      ) : tab === 'student_edits' ? (
        <StudentEditApprovalsPanel
          school={school}
          canReview={allowTeacherSwitch || headedDepartments.length > 0 || memberRole === 'Departmental Head'}
          onStudentUpdated={onStudentUpdated}
        />
      ) : tab === 'queries' ? (
        <StaffQueriesPanel school={school} mode="staff_self" />
      ) : accessibleClasses.length === 0 ? (
        <div className="space-y-4">
          <Card className="p-6 sm:p-7 border-t-4 border-t-[#081B5E] dark:border-t-amber-400 bg-gradient-to-br from-white via-slate-50 to-indigo-50/40 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-4 min-w-0">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#081B5E] text-white dark:bg-amber-400 dark:text-slate-950 font-display font-bold text-base">
                  {getInitials(activeTeacher?.fullName || actorEmail)}
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Welcome to {school.name}
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white tracking-tight">
                    Welcome, {(activeTeacher?.fullName || actorEmail).split(' ')[0]}!
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                    Your teaching account is active as{' '}
                    <strong>{activeTeacher?.roleTitle || memberRole || 'Teacher'}</strong>
                    {activeTeacher?.department ? ` (${activeTeacher.department})` : ''}.
                    {headedDepartments.length > 0
                      ? ` You head the ${headedDepartments.map((d) => d.name).join(', ')} department — you can start assigning teachers and preparing timetables right away.`
                      : ' Your Departmental Head will assign your classes and subjects soon. Once approved, they will appear right here.'}
                  </p>
                </div>
              </div>
              {(() => {
                const schoolWa = resolveSchoolWhatsAppHref(
                  school,
                  `Hello ${school.name}, I am ${activeTeacher?.fullName || actorEmail} from the Teacher Portal.`
                );
                const staffGroupWa = resolveSchoolStaffGroupHref(school);
                return schoolWa || staffGroupWa ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {schoolWa && (
                      <WhatsAppButton
                        href={schoolWa}
                        label="Message School"
                        size="sm"
                        title={`Send a WhatsApp message to ${school.name}`}
                      />
                    )}
                    {staffGroupWa && (
                      <WhatsAppButton
                        href={staffGroupWa}
                        label="Staff Group"
                        size="sm"
                        variant="soft"
                        title={`Join ${school.name} Staff WhatsApp Group`}
                      />
                    )}
                  </div>
                ) : null;
              })()}
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {headedDepartments.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setTab('dept_teachers')}
                    className="text-left rounded-xl border border-indigo-200 bg-white hover:bg-indigo-50/70 p-3.5 transition-colors cursor-pointer dark:border-indigo-900 dark:bg-slate-900 dark:hover:bg-indigo-950/40"
                  >
                    <UserCheck className="h-4 w-4 text-[#081B5E] dark:text-amber-400 mb-1.5" />
                    <div className="text-xs font-bold text-slate-900 dark:text-white">Assign Teachers</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {headedDepartments.map((d) => d.name).join(', ')}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('dept_timetable')}
                    className="text-left rounded-xl border border-indigo-200 bg-white hover:bg-indigo-50/70 p-3.5 transition-colors cursor-pointer dark:border-indigo-900 dark:bg-slate-900 dark:hover:bg-indigo-950/40"
                  >
                    <CalendarDays className="h-4 w-4 text-[#081B5E] dark:text-amber-400 mb-1.5" />
                    <div className="text-xs font-bold text-slate-900 dark:text-white">Department Timetable</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Plan class periods</div>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setTab('lesson_plans')}
                className="text-left rounded-xl border border-slate-200 bg-white hover:bg-slate-50 p-3.5 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70"
              >
                <BookOpen className="h-4 w-4 text-[#081B5E] dark:text-amber-400 mb-1.5" />
                <div className="text-xs font-bold text-slate-900 dark:text-white">Lesson Plans</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Submit weekly plans</div>
              </button>
              <button
                type="button"
                onClick={() => setTab('queries')}
                className="text-left rounded-xl border border-slate-200 bg-white hover:bg-slate-50 p-3.5 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70"
              >
                <FileWarning className="h-4 w-4 text-amber-600 dark:text-amber-400 mb-1.5" />
                <div className="text-xs font-bold text-slate-900 dark:text-white">My Queries</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Read &amp; respond to queries</div>
              </button>
              <button
                type="button"
                onClick={() => setTab('payslips')}
                className="text-left rounded-xl border border-slate-200 bg-white hover:bg-slate-50 p-3.5 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70"
              >
                <Receipt className="h-4 w-4 text-emerald-700 dark:text-emerald-400 mb-1.5" />
                <div className="text-xs font-bold text-slate-900 dark:text-white">My Payslips</div>
                <div className="text-[11px] text-slate-500 mt-0.5">View &amp; download salary slips</div>
              </button>
              <button
                type="button"
                onClick={() => setTab('chat')}
                className="text-left rounded-xl border border-slate-200 bg-white hover:bg-slate-50 p-3.5 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70"
              >
                <MessageSquare className="h-4 w-4 text-sky-700 dark:text-sky-400 mb-1.5" />
                <div className="text-xs font-bold text-slate-900 dark:text-white">Staff Chat Room</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Message colleagues &amp; office</div>
              </button>
            </div>
          </Card>

          <Card className="p-5 flex items-start gap-3">
            <GraduationCap className="h-5 w-5 text-slate-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                No Classes or Subjects Assigned Yet
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                {allowTeacherSwitch
                  ? `Assign ${activeTeacher?.fullName || 'this teacher'} in Academics → Classes, Academics → Subjects, or HR & Payroll → Assign Classes & Subjects.`
                  : 'Once your Departmental Head assigns your class or subject and the School Administrator approves it, your attendance register, marks sheet, and timetable will show up automatically.'}
              </p>
            </div>
          </Card>
        </div>
      ) : (
        <>
          {/* Persistent Top Assigned Classes Banner & Subject-Teacher Class Switcher */}
          <Card className="p-4 border-t-2 border-t-[#081B5E] dark:border-t-amber-400 bg-white dark:bg-slate-900">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#081B5E] text-white dark:bg-amber-400 dark:text-slate-950">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {accessibleClasses.length > 1 ? `Assigned Classes (${accessibleClasses.length}):` : 'Assigned Class:'}
                    </span>
                    <span className="font-display text-lg sm:text-xl font-extrabold text-[#081B5E] dark:text-amber-400 tracking-tight">
                      {activeClassEntry?.classRoom.name}
                    </span>
                    {activeClassEntry?.isHomeroom && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-300">
                        <UserCheck className="h-3 w-3 shrink-0" />
                        <span>Class Teacher</span>
                      </span>
                    )}
                    {activeClassEntry && activeClassEntry.taughtSubjects.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 border border-sky-200 px-2 py-0.5 text-[11px] font-bold text-sky-900 dark:bg-sky-950/50 dark:border-sky-800 dark:text-sky-300">
                        <BookOpen className="h-3 w-3 shrink-0" />
                        <span>
                          {activeClassEntry.taughtSubjects.map((s) => s.name).join(', ')}
                        </span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    {accessibleClasses.length > 1 ? (
                      <>
                        All assigned:{' '}
                        <strong className="font-bold text-slate-900 dark:text-white">
                          {accessibleClasses.map((c) => c.classRoom.name).join(' · ')}
                        </strong>{' '}
                        · Active roster: <strong className="font-mono tabular-nums">{classStudents.length}</strong> student{classStudents.length === 1 ? '' : 's'}
                      </>
                    ) : (
                      <>
                        Active roster: <strong className="font-mono tabular-nums">{classStudents.length}</strong> student{classStudents.length === 1 ? '' : 's'}
                        {activeClassEntry?.classRoom.arms?.length
                          ? ` · Arms: ${activeClassEntry.classRoom.arms.join(', ')}`
                          : ''}
                      </>
                    )}
                  </p>
                </div>
              </div>

              {accessibleClasses.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mr-0.5">
                    Switch Class:
                  </span>
                  {accessibleClasses.map((entry) => {
                    const isSelected = activeClassEntry?.classRoom.id === entry.classRoom.id;
                    const count = students.filter(
                      (s) => s.classId === entry.classRoom.id && s.status === 'active'
                    ).length;
                    const subNames = entry.taughtSubjects
                      .map((s) => s.code || s.name)
                      .slice(0, 2)
                      .join(', ');
                    const subLabel =
                      entry.isHomeroom && entry.taughtSubjects.length > 0
                        ? `Homeroom + ${subNames}`
                        : entry.isHomeroom
                          ? 'Homeroom'
                          : entry.taughtSubjects.length > 0
                            ? subNames
                            : `${count} students`;
                    return (
                      <button
                        key={entry.classRoom.id}
                        type="button"
                        onClick={() => setSelectedClassId(entry.classRoom.id)}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-left transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'border-[#081B5E] bg-[#081B5E] text-white shadow-xs dark:border-amber-400 dark:bg-amber-400 dark:text-slate-950'
                            : 'border-slate-300 bg-slate-50 text-slate-900 hover:border-[#081B5E] hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:border-amber-400'
                        }`}
                      >
                        <span className="font-display text-xs sm:text-sm font-extrabold tracking-tight">
                          {entry.classRoom.name}
                        </span>
                        <span
                          className={`text-[10px] font-semibold ${
                            isSelected
                              ? 'text-white/85 dark:text-slate-900/80'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          ({subLabel})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>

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

              {/* Assigned Subjects & Timetable Quick Summary for Selected Class */}
              {activeClassEntry && (
                <Card className="p-4 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {activeClassEntry.classRoom.name} · Subjects ({availableSubjectsForSelectedClass.length})
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {availableSubjectsForSelectedClass.length > 0
                        ? availableSubjectsForSelectedClass.map((s) => s.name).join(' · ')
                        : 'No subjects linked to this class yet.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <Button size="sm" variant="outline" onClick={() => setTab('timetable')}>
                      <CalendarDays className="h-3.5 w-3.5" /> My Timetable
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setTab('attendance')}>
                      <CalendarCheck className="h-3.5 w-3.5" /> Attendance
                    </Button>
                    <Button size="sm" onClick={() => setTab('marks')}>
                      <Award className="h-3.5 w-3.5" /> Enter Marks
                    </Button>
                  </div>
                </Card>
              )}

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
                                        feeStructures,
                                        invoices,
                                        payments,
                                        currentTermId: latestExam.termId || terms[0]?.id || school.activeTermId,
                                        currentAcademicYearId:
                                          latestExam.academicYearId ||
                                          academicYears[0]?.id ||
                                          school.activeAcademicYearId,
                                      })
                                    }
                                  >
                                    <FileDown className="h-3.5 w-3.5" /> PDF
                                  </Button>
                                </>
                              )}
                              <Button size="sm" variant="outline" onClick={() => setEditRequestStudent(stu)}>
                                <Pencil className="h-3.5 w-3.5" /> Request Edit
                              </Button>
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
              const rawDraft = draftScores[stu.id] || {};
              return effectiveAssessmentComponents.reduce((s, c) => {
                const candidate =
                  rawDraft[c.id] !== undefined ? rawDraft[c.id] : existing?.componentScores?.[c.id];
                const num = candidate === '' || candidate === undefined ? 0 : Number(candidate);
                return s + (Number.isFinite(num) ? num : 0);
              }, 0);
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
                    {exams.length === 0 ? (
                      <option value="">No exams available</option>
                    ) : (
                      exams.map((ex) => (
                        <option key={ex.id} value={ex.id}>{ex.title} ({ex.status})</option>
                      ))
                    )}
                  </Select>
                  <Select className="w-40" value={activeClassEntry?.classRoom.id || ''} onChange={(e) => setSelectedClassId(e.target.value)}>
                    {accessibleClasses.map((entry) => (
                      <option key={entry.classRoom.id} value={entry.classRoom.id}>
                        {entry.classRoom.name}
                      </option>
                    ))}
                  </Select>
                  <Select className="w-48" value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)}>
                    {availableSubjectsForSelectedClass.length === 0 ? (
                      <option value="">No subjects assigned</option>
                    ) : (
                      availableSubjectsForSelectedClass.map((sub) => (
                        <option key={sub.id} value={sub.id}>{sub.code} · {sub.name}</option>
                      ))
                    )}
                  </Select>
                </div>
              </div>

              {marksError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{marksError}</span>
                </div>
              )}
              {marksSuccess && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{marksSuccess}</span>
                </div>
              )}

              {!activeExam ? (
                <p className="text-xs text-slate-500">No examinations created yet. Ask the School Administrator or Examination Officer to create an exam session first.</p>
              ) : availableSubjectsForSelectedClass.length === 0 ? (
                <p className="text-xs text-slate-500">No subjects are linked to {activeClassEntry?.classRoom.name} yet.</p>
              ) : (
                <>
                  {activeExam.status === 'locked' && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                      <Lock className="h-4 w-4 shrink-0" />
                      <span>This examination session is locked. Scores are shown as read-only.</span>
                    </div>
                  )}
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
                          {effectiveAssessmentComponents.map((c) => (
                            <th key={c.id} className="px-3 py-2.5 text-center">{c.name} ({c.weight})</th>
                          ))}
                          <th className="px-3 py-2.5 text-center">Total (100)</th>
                          <th className="px-3 py-2.5">Grade &amp; Remark</th>
                          <th className="px-3 py-2.5">Teacher Assessment Comment</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {classStudents.length === 0 ? (
                          <tr>
                            <td
                              colSpan={effectiveAssessmentComponents.length + 4}
                              className="px-4 py-6 text-center text-slate-500"
                            >
                              No active students enrolled in {activeClassEntry?.classRoom.name} yet.
                            </td>
                          </tr>
                        ) : (
                          classStudents.map((stu) => {
                            const existing = marks.find(
                              (m) =>
                                m.examId === activeExam.id &&
                                m.studentId === stu.id &&
                                m.subjectId === selectedSubjectId
                            );
                            const rawDraft = draftScores[stu.id] || {};
                            const liveTotal = effectiveAssessmentComponents.reduce((s, c) => {
                              const candidate =
                                rawDraft[c.id] !== undefined
                                  ? rawDraft[c.id]
                                  : existing?.componentScores?.[c.id];
                              const num =
                                candidate === '' || candidate === undefined ? 0 : Number(candidate);
                              return s + (Number.isFinite(num) ? num : 0);
                            }, 0);
                            const { grade, remark } = computeGrade(liveTotal, effectiveGradingScale);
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
                                {effectiveAssessmentComponents.map((c) => {
                                  const displayVal =
                                    rawDraft[c.id] !== undefined
                                      ? rawDraft[c.id]
                                      : existing?.componentScores?.[c.id] !== undefined
                                        ? existing.componentScores[c.id]
                                        : '';
                                  return (
                                    <td key={c.id} className="px-2 py-2 text-center">
                                      <Input
                                        type="number"
                                        min={0}
                                        max={c.weight}
                                        step="any"
                                        placeholder="0"
                                        disabled={activeExam.status === 'locked' || savingMarks}
                                        className="w-16 h-8 text-center mx-auto tabular-nums"
                                        value={displayVal}
                                        onChange={(e) => {
                                          const raw = e.target.value;
                                          const nextVal =
                                            raw === ''
                                              ? ''
                                              : Math.min(c.weight, Math.max(0, Number(raw)));
                                          setDraftScores((prev) => ({
                                            ...prev,
                                            [stu.id]: {
                                              ...(prev[stu.id] || {}),
                                              [c.id]: nextVal,
                                            },
                                          }));
                                        }}
                                      />
                                    </td>
                                  );
                                })}
                                <td className="px-3 py-2 text-center font-mono font-bold tabular-nums">{liveTotal.toFixed(1)}</td>
                                <td className="px-3 py-2 font-medium whitespace-nowrap">{grade} · {remark}</td>
                                <td className="px-2 py-2 min-w-[200px]">
                                  <Input
                                    disabled={activeExam.status === 'locked' || savingMarks}
                                    className="h-8 text-xs"
                                    placeholder="e.g. Strong class participation"
                                    value={currentComment}
                                    onChange={(e) =>
                                      setDraftComments((prev) => ({
                                        ...prev,
                                        [stu.id]: e.target.value,
                                      }))
                                    }
                                  />
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      disabled={
                        activeExam.status === 'locked' ||
                        savingMarks ||
                        classStudents.length === 0 ||
                        !selectedSubjectId
                      }
                      onClick={() => void handleSaveMarks()}
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingMarks ? 'Saving Marks...' : 'Save Assessments & Marks'}
                    </Button>
                  </div>
                </>
              )}
            </Card>
            );
          })()}

          {tab === 'attendance' && (() => {
            const canSubmitAttendance = allowTeacherSwitch || Boolean(activeClassEntry?.isHomeroom);
            const statusCounts = { present: 0, late: 0, absent: 0, excused: 0, unmarked: 0 };
            classStudents.forEach((stu) => {
              const saved = slotAttendanceRecords.find((a) => a.targetId === stu.id);
              const effectiveStatus = isAttendanceLocked
                ? saved?.status
                : draftAttendance[stu.id] || saved?.status;
              if (effectiveStatus === 'present') statusCounts.present++;
              else if (effectiveStatus === 'late') statusCounts.late++;
              else if (effectiveStatus === 'absent') statusCounts.absent++;
              else if (effectiveStatus === 'excused') statusCounts.excused++;
              else statusCounts.unmarked++;
            });
            const totalMarked = classStudents.length - statusCounts.unmarked;

            return (
              <Card className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold">
                      Class Attendance Register · {activeClassEntry?.classRoom.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Mark each student, then click Submit &amp; Lock Attendance. Once submitted, it cannot be changed.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Input type="date" className="w-40" value={attDate} onChange={(e) => setAttDate(e.target.value)} />
                    <Select className="w-40" value={activeClassEntry?.classRoom.id || ''} onChange={(e) => setSelectedClassId(e.target.value)}>
                      {accessibleClasses.map((entry) => (
                        <option key={entry.classRoom.id} value={entry.classRoom.id}>{entry.classRoom.name}</option>
                      ))}
                    </Select>
                    <Select
                      className="w-36"
                      value={attSession}
                      onChange={(e) => setAttSession(e.target.value as 'Morning' | 'Afternoon' | 'Full Day')}
                    >
                      <option value="Morning">Morning</option>
                      <option value="Afternoon">Afternoon</option>
                      <option value="Full Day">Full Day</option>
                    </Select>
                  </div>
                </div>

                {attendanceError && (
                  <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{attendanceError}</span>
                  </div>
                )}

                {isAttendanceLocked ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <div className="flex items-start gap-2.5">
                      <Lock className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                      <div>
                        <div className="font-bold">Submitted &amp; Permanently Locked</div>
                        <div className="text-emerald-800 dark:text-emerald-300 mt-0.5">
                          Submitted by <strong>{lockedAttendanceMeta?.submittedByName || 'Class Teacher'}</strong>
                          {lockedAttendanceMeta?.submittedAt
                            ? ` on ${new Date(lockedAttendanceMeta.submittedAt).toLocaleString()}`
                            : ''}
                          . This register cannot be edited or corrected again.
                        </div>
                      </div>
                    </div>
                  </div>
                ) : !canSubmitAttendance ? (
                  <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    <Lock className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>Only the assigned Class Teacher for {activeClassEntry?.classRoom.name} or a School Administrator can mark and submit attendance.</span>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-wrap items-center gap-4">
                    <span>
                      Marked:{' '}
                      <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {totalMarked} / {classStudents.length}
                      </strong>
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      Present: {statusCounts.present}
                    </span>
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">
                      Late: {statusCounts.late}
                    </span>
                    <span className="text-rose-700 dark:text-rose-400 font-semibold">
                      Absent: {statusCounts.absent}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300 font-semibold">
                      Excused: {statusCounts.excused}
                    </span>
                  </div>
                  {!isAttendanceLocked && canSubmitAttendance && classStudents.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={handleMarkAllPresent}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Mark All Present
                      </Button>
                      <Button
                        size="sm"
                        disabled={totalMarked === 0 || submittingAttendance}
                        onClick={() => setShowSubmitAttModal(true)}
                      >
                        <Lock className="h-3.5 w-3.5" /> Submit &amp; Lock Attendance
                      </Button>
                    </div>
                  )}
                </div>

                {classStudents.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No active students enrolled in {activeClassEntry?.classRoom.name} yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {classStudents.map((stu) => {
                      const rec = slotAttendanceRecords.find((a) => a.targetId === stu.id);
                      const currentStatus = isAttendanceLocked
                        ? rec?.status
                        : draftAttendance[stu.id] || rec?.status;
                      const badgeTone =
                        currentStatus === 'present'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : currentStatus === 'late'
                            ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                            : currentStatus === 'absent'
                              ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                              : currentStatus === 'excused'
                                ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                                : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400';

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
                                {stu.studentIdCode} ·{' '}
                                {currentStatus ? `Status: ${currentStatus}` : 'Not marked yet'}
                              </div>
                            </div>
                          </div>

                          {isAttendanceLocked || !canSubmitAttendance ? (
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-bold capitalize ${badgeTone}`}
                            >
                              {isAttendanceLocked && <Lock className="h-3 w-3" />}
                              <span>{currentStatus || 'Not recorded'}</span>
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {(['present', 'late', 'absent', 'excused'] as const).map((st) => (
                                <Button
                                  key={st}
                                  size="sm"
                                  className="capitalize"
                                  variant={currentStatus === st ? 'primary' : 'outline'}
                                  onClick={() => handleMarkAttendanceDraft(stu.id, st)}
                                >
                                  {st}
                                </Button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {!isAttendanceLocked && canSubmitAttendance && classStudents.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                    <p className="text-xs text-slate-500">
                      Draft changes are only saved when you submit and lock the attendance register.
                    </p>
                    <Button
                      disabled={totalMarked === 0 || submittingAttendance}
                      onClick={() => setShowSubmitAttModal(true)}
                    >
                      <Lock className="h-3.5 w-3.5" />
                      {submittingAttendance ? 'Submitting...' : 'Submit & Lock Attendance'}
                    </Button>
                  </div>
                )}
              </Card>
            );
          })()}

          {tab === 'timetable' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <div className="space-y-6">
                <Card className="p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold">My Teaching Timetable</h3>
                    {(headedDepartments.length > 0 || memberRole === 'Departmental Head') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setTab('dept_timetable')}
                      >
                        <CalendarDays className="h-3.5 w-3.5" /> Prepare Department Timetable
                      </Button>
                    )}
                  </div>
                  {teacherTimetableSlots.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No timetable periods assigned yet. Periods prepared by your Departmental Head appear here.
                    </p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {teacherTimetableSlots.map((slot) => {
                        const subj = subjects.find((s) => s.id === slot.subjectId);
                        const cls = classes.find((c) => c.id === slot.classId);
                        const subColor = getSubjectColor(subj?.id || subj?.name || slot.subjectId, subj?.color);
                        const tchColor = getTeacherColor(activeTeacher?.id || activeTeacher?.fullName || 'me');
                        return (
                          <div
                            key={slot.id}
                            className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${subColor.bg} ${subColor.border}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="h-3 w-3 rounded-full shrink-0 ring-2 ring-white/70 dark:ring-slate-900/70"
                                style={{ backgroundColor: subColor.swatch }}
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <div className={`font-semibold truncate ${subColor.text}`}>
                                  {subj?.name || 'Subject'}
                                  <span className="font-normal opacity-80">
                                    {' '}· {cls?.name || 'Class'} ({slot.arm})
                                  </span>
                                </div>
                                <div className="text-[11px] opacity-80 tabular-nums font-mono">
                                  {slot.day} · {slot.startTime}–{slot.endTime}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${tchColor.solidBg}`}
                              title={activeTeacher?.fullName || 'Assigned Teacher'}
                            >
                              {getShortInitials(activeTeacher?.fullName || 'T')}
                            </span>
                          </div>
                        );
                      })}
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
                        <option value="PDF Note">PDF / Lesson Note</option>
                        <option value="Slide Deck">Slide Deck (Interactive Slides &amp; Offline)</option>
                        <option value="Video Lesson">Video Lesson</option>
                        <option value="Assignment">Assignment (Student Submit &amp; Mark)</option>
                        <option value="Online Quiz">Online Quiz</option>
                        <option value="Online Classroom">Online Classroom (Live Teaching Board)</option>
                      </Select>
                    </div>
                  </div>

                  {matForm.type === 'Online Classroom' ? (
                    <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-[#081B5E] dark:text-blue-300">
                          <Video className="h-4 w-4" />
                          <span>Live Interactive Teaching Board &amp; Schedule</span>
                        </div>
                        <Button type="button" size="sm" variant="outline" onClick={handleGenerateJitsiRoom}>
                          Add Optional Jitsi Video Link
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-medium mb-1">Classroom Mode</label>
                          <Select
                            value={matForm.platform}
                            onChange={(e) =>
                              setMatForm({
                                ...matForm,
                                platform: e.target.value as NonNullable<LearningMaterial['platform']>,
                              })
                            }
                          >
                            <option value="School Stream">EDUGAP Live Teaching Board</option>
                            <option value="Jitsi Meet">Live Board + Jitsi Audio/Video</option>
                            <option value="Google Meet">Live Board + Google Meet</option>
                            <option value="Zoom">Live Board + Zoom</option>
                            <option value="Microsoft Teams">Live Board + Microsoft Teams</option>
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
                        <label className="block font-medium mb-1">Optional Video Call Link (built-in Live Teaching Board always included)</label>
                        <Input
                          type="url"
                          placeholder="https://meet.jit.si/... (optional)"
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
                      <div>
                        <label className="block font-medium mb-1">Optional Handout / Slide Link</label>
                        <Input
                          type="url"
                          placeholder="https://... (optional lesson notes URL)"
                          value={matForm.resourceUrl}
                          onChange={(e) => setMatForm({ ...matForm, resourceUrl: e.target.value })}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Resource Link (Optional)</label>
                        <Input
                          type="url"
                          placeholder="https://..."
                          value={matForm.resourceUrl}
                          onChange={(e) => setMatForm({ ...matForm, resourceUrl: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Due Date (Assignments)</label>
                        <Input
                          type="date"
                          value={matForm.dueDate}
                          onChange={(e) => setMatForm({ ...matForm, dueDate: e.target.value })}
                        />
                      </div>
                      {matForm.type === 'Assignment' && (
                        <div>
                          <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Total Marks / Max Score *</label>
                          <Input
                            type="number"
                            min={1}
                            max={1000}
                            value={matForm.maxScore}
                            onChange={(e) => setMatForm({ ...matForm, maxScore: Number(e.target.value || 100) })}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {(matForm.type === 'Slide Deck' || matForm.type === 'Online Classroom') && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 space-y-3 dark:border-sky-900/60 dark:bg-sky-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[#081B5E] dark:text-sky-300 flex items-center gap-1.5">
                            <Layers className="h-4 w-4" />
                            <span>Interactive Class Slides ({matSlides.length} added)</span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Upload a PDF, PowerPoint (.pptx), or slide images (PNG/JPG) or write text slides below. Exact page orientation is preserved in-app and on the Live Board.
                          </p>
                        </div>
                        <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200 cursor-pointer shrink-0">
                          <Upload className="h-3.5 w-3.5" />
                          <span>{uploadingSlides ? 'Preparing Slides...' : 'Upload Slides / PDF / PPTX'}</span>
                          <input
                            type="file"
                            multiple
                            accept="image/png,image/jpeg,image/webp,.pdf,application/pdf,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                            disabled={uploadingSlides || publishingMat}
                            onChange={handleSlideImagesUpload}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                        <Input
                          className="sm:col-span-4"
                          placeholder="New slide title (e.g. Lesson Objectives)"
                          value={slideDraftTitle}
                          onChange={(e) => setSlideDraftTitle(e.target.value)}
                        />
                        <Input
                          className="sm:col-span-6"
                          placeholder="Key points / content for this slide..."
                          value={slideDraftBody}
                          onChange={(e) => setSlideDraftBody(e.target.value)}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="sm:col-span-2"
                          onClick={() => {
                            if (!slideDraftTitle.trim() && !slideDraftBody.trim()) return;
                            setMatSlides((prev) => [
                              ...prev,
                              {
                                id: `sl_${Date.now()}_${prev.length}`,
                                title: slideDraftTitle.trim() || `Slide ${prev.length + 1}`,
                                bodyText: slideDraftBody.trim(),
                                strokes: [],
                              },
                            ]);
                            setSlideDraftTitle('');
                            setSlideDraftBody('');
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" /> Add Slide
                        </Button>
                      </div>

                      {matSlides.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {matSlides.map((sl, idx) => (
                            <div
                              key={sl.id}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 dark:border-sky-800 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <span>{idx + 1}. {sl.title || `Slide ${idx + 1}`}</span>
                              <button
                                type="button"
                                onClick={() => setMatSlides((prev) => prev.filter((x) => x.id !== sl.id))}
                                className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* File Attachment Upload (Always available for Online Class, Notes, Assignments, Quizzes) */}
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-950/40 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <Paperclip className="h-3.5 w-3.5 text-[#081B5E] dark:text-blue-400" />
                          <span>Attach File for Students (PDF, Word, Slides, Audio, Video, Image · Max 6 MB)</span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Upload lesson notes, worksheets, slides, or recordings directly to this class or online classroom.
                        </p>
                      </div>
                      <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer shrink-0">
                        <Upload className="h-3.5 w-3.5" />
                        <span>{uploadingFile ? 'Uploading File...' : uploadedAttachment ? 'Replace File' : 'Upload File'}</span>
                        <input
                          type="file"
                          disabled={uploadingFile || publishingMat}
                          accept=".pdf,.doc,.docx,.odt,.rtf,.ppt,.pptx,.odp,.xls,.xlsx,.txt,.csv,.png,.jpg,.jpeg,.webp,.mp3,.m4a,.wav,.mp4,.webm"
                          className="hidden"
                          onChange={handleMaterialFileSelect}
                        />
                      </label>
                    </div>
                    {uploadedAttachment && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                        <div className="min-w-0 truncate font-medium text-emerald-950 dark:text-emerald-200">
                          Attached: <strong>{uploadedAttachment.attachmentName}</strong>{' '}
                          <span className="font-mono text-[11px] tabular-nums text-emerald-700 dark:text-emerald-400">
                            ({formatFileBytes(uploadedAttachment.attachmentSizeBytes)})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setUploadedAttachment(null)}
                          className="p-1 text-emerald-800 hover:text-rose-600 dark:text-emerald-300 cursor-pointer shrink-0"
                          aria-label="Remove attached file"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    {matError && (
                      <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                        {matError}
                      </p>
                    )}
                  </div>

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
                  <Button type="submit" size="sm" disabled={uploadingFile || uploadingSlides || publishingMat}>
                    {uploadingFile || uploadingSlides
                      ? 'Uploading Media...'
                      : publishingMat
                        ? 'Publishing...'
                        : matForm.type === 'Online Classroom'
                          ? 'Schedule & Publish Online Classroom'
                          : 'Publish to Class Portal'}
                  </Button>
                </form>

                {teacherMaterials.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 pt-2 text-xs">
                    {teacherMaterials.map((m) => {
                      const safeLink = getSafeExternalUrl(m.meetingUrl || m.resourceUrl);
                      const safeAttachment = getSafeExternalUrl(m.attachmentUrl);
                      const subs = m.submissions || [];
                      const gradedCount = subs.filter((s) => s.status === 'graded').length;
                      const slideCount = m.recordedTeaching?.slides?.length || m.slides?.length || 0;
                      const hasViewable = Boolean(slideCount > 0 || safeAttachment);
                      return (
                        <div key={m.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {m.title}
                              {m.isVacationClass && (
                                <span className="ml-2 text-[11px] font-semibold text-indigo-700 dark:text-indigo-400">
                                  · Vacation Class
                                </span>
                              )}
                              {m.recordedTeaching?.slides?.length ? (
                                <span className="ml-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  · Board Recording Saved ({m.recordedTeaching.slides.length} slides)
                                </span>
                              ) : null}
                            </div>
                            <div className="text-slate-500">
                              {classes.find((c) => c.id === m.classId)?.name || 'Class'} · {m.type}
                              {m.scheduledDate ? ` · ${m.scheduledDate}${m.scheduledTime ? ` at ${m.scheduledTime}` : ''}` : ''}
                              {m.dueDate ? ` · Due ${m.dueDate}` : ''}
                              {m.type === 'Assignment' ? ` · Max ${m.maxScore || 100} marks · ${subs.length} submitted (${gradedCount} marked)` : ''}
                            </div>
                            {m.attachmentName && (
                              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                                File: {m.attachmentName}
                                {m.attachmentSizeBytes ? ` (${formatFileBytes(m.attachmentSizeBytes)})` : ''}
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                            {(m.type === 'Online Classroom' ||
                              m.type === 'Slide Deck' ||
                              m.type === 'PDF Note' ||
                              m.type === 'Assignment') && (
                              <Button
                                size="sm"
                                onClick={() => setLiveClassroomMaterial(m)}
                              >
                                <PenTool className="h-3 w-3" />{' '}
                                {m.type === 'Online Classroom' ? 'Start Live Board' : 'Present Live'}
                              </Button>
                            )}
                            {m.type === 'Assignment' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setGradingNotice('');
                                  setGradingAssignmentId(m.id);
                                }}
                              >
                                <CheckCircle2 className="h-3 w-3" /> Mark ({subs.length})
                              </Button>
                            )}
                            {hasViewable && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setPreviewLessonMaterial(m)}
                              >
                                <Eye className="h-3 w-3" /> View Lesson
                              </Button>
                            )}
                            {safeAttachment && (
                              <a
                                href={safeAttachment}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                              >
                                <Download className="h-3 w-3" /> File
                              </a>
                            )}
                            {safeLink && (
                              <a
                                href={safeLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#081B5E] hover:bg-slate-100 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-slate-800"
                              >
                                <ExternalLink className="h-3 w-3" /> Link
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await deleteTeacherMaterial(school.id, m.id);
                                  onMaterialDeleted?.(m.id);
                                  setNotice(`Removed "${m.title}".`);
                                } catch (err) {
                                  setNotice(err instanceof Error ? err.message : 'Unable to delete material.');
                                }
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
                    <Button size="sm" variant="outline" onClick={() => setEditRequestStudent(profileStudent)}>
                      <Pencil className="h-3.5 w-3.5" /> Request Edit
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
                              feeStructures,
                              invoices,
                              payments,
                              currentTermId: latestExam.termId || terms[0]?.id || school.activeTermId,
                              currentAcademicYearId:
                                latestExam.academicYearId ||
                                academicYears[0]?.id ||
                                school.activeAcademicYearId,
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
          feeStructures={feeStructures}
          invoices={invoices}
          payments={payments}
          currentTermId={latestExam.termId || terms[0]?.id || school.activeTermId}
          currentAcademicYearId={
            latestExam.academicYearId ||
            academicYears[0]?.id ||
            school.activeAcademicYearId
          }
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

      {/* Live Interactive Teaching Board Modal */}
      <LiveClassroomBoardModal
        open={Boolean(liveClassroomMaterial)}
        onClose={() => setLiveClassroomMaterial(null)}
        schoolId={school.id}
        material={liveClassroomMaterial}
        initialRole="teacher"
        availableSlideDecks={teacherMaterials.filter(
          (item) =>
            item.id !== liveClassroomMaterial?.id &&
            (!liveClassroomMaterial?.classId || item.classId === liveClassroomMaterial.classId) &&
            (Boolean(item.slides?.length) ||
              Boolean(item.recordedTeaching?.slides?.length) ||
              item.type === 'Slide Deck')
        )}
        subjectName={
          liveClassroomMaterial
            ? subjects.find((s) => s.id === liveClassroomMaterial.subjectId)?.name
            : undefined
        }
        className={
          liveClassroomMaterial
            ? classes.find((c) => c.id === liveClassroomMaterial.classId)?.name
            : undefined
        }
        onMaterialSaved={(updated) => {
          onMaterialUpdated?.(updated);
          setLiveClassroomMaterial(updated);
          setNotice(`Saved board lesson "${updated.title}" for students' offline in-app access.`);
        }}
      />

      {/* In-App Slide & Lesson Preview Modal */}
      <InAppLessonViewerModal
        open={Boolean(previewLessonMaterial)}
        onClose={() => setPreviewLessonMaterial(null)}
        material={previewLessonMaterial}
        subjectName={
          previewLessonMaterial
            ? subjects.find((s) => s.id === previewLessonMaterial.subjectId)?.name
            : undefined
        }
        className={
          previewLessonMaterial
            ? classes.find((c) => c.id === previewLessonMaterial.classId)?.name
            : undefined
        }
      />

      {/* Assignment Submissions & Teacher Marking Modal */}
      {(() => {
        const activeAssignment = gradingAssignmentId
          ? learningMaterials.find((m) => m.id === gradingAssignmentId) || null
          : null;
        const assignmentClassStudents = activeAssignment
          ? students.filter((s) => s.classId === activeAssignment.classId && s.status === 'active')
          : [];
        const maxScore = Math.max(1, Number(activeAssignment?.maxScore || 100));

        return (
          <Modal
            open={Boolean(activeAssignment)}
            onClose={() => setGradingAssignmentId(null)}
            title={activeAssignment ? `Mark Assignment: ${activeAssignment.title}` : 'Mark Assignment'}
            subtitle={
              activeAssignment
                ? `${classes.find((c) => c.id === activeAssignment.classId)?.name || 'Class'} · Max Score: ${maxScore} marks`
                : ''
            }
          >
            {activeAssignment && (
              <div className="space-y-4 text-xs max-h-[72vh] overflow-y-auto pr-1">
                {gradingNotice && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                    {gradingNotice}
                  </div>
                )}
                {assignmentClassStudents.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">
                    No active students enrolled in this class yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {assignmentClassStudents.map((stu) => {
                      const sub = (activeAssignment.submissions || []).find(
                        (item) => item.studentId === stu.id
                      );
                      const draftKey = `${activeAssignment.id}::${stu.id}`;
                      const scoreValue =
                        gradeScoreDrafts[draftKey] ??
                        (sub?.score !== undefined ? String(sub.score) : '');
                      const feedbackValue =
                        gradeFeedbackDrafts[draftKey] ?? (sub?.feedback || '');
                      const safeSubFile = getSafeExternalUrl(sub?.attachmentUrl);

                      return (
                        <div
                          key={stu.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/40"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-bold text-slate-950 dark:text-white">
                                {stu.firstName} {stu.lastName}
                              </span>{' '}
                              <span className="font-mono text-[11px] text-slate-500">
                                ({stu.studentIdCode})
                              </span>
                            </div>
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                sub?.status === 'graded'
                                  ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : sub?.status === 'submitted'
                                    ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300'
                                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {sub?.status === 'graded'
                                ? `Marked: ${sub.score}/${sub.maxScore || maxScore}`
                                : sub?.status === 'submitted'
                                  ? `Submitted · ${formatDate(sub.submittedAt)}`
                                  : 'Not Submitted Online'}
                            </span>
                          </div>

                          {sub?.answerText && (
                            <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-slate-700 whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                              {sub.answerText}
                            </div>
                          )}

                          {safeSubFile && (
                            <a
                              href={safeSubFile}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-semibold text-[#0b3a75] hover:underline dark:text-sky-400"
                            >
                              <Paperclip className="h-3.5 w-3.5" />
                              <span>Open Student Attachment: {sub?.attachmentName || 'Submission File'}</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end pt-1">
                            <div className="sm:col-span-3">
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                Score (0–{maxScore})
                              </label>
                              <Input
                                type="number"
                                min={0}
                                max={maxScore}
                                step="0.5"
                                placeholder="e.g. 85"
                                value={scoreValue}
                                onChange={(e) =>
                                  setGradeScoreDrafts((prev) => ({
                                    ...prev,
                                    [draftKey]: e.target.value,
                                  }))
                                }
                              />
                            </div>
                            <div className="sm:col-span-6">
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                Teacher Remark / Feedback
                              </label>
                              <Input
                                placeholder="Well done! Check step 2..."
                                value={feedbackValue}
                                onChange={(e) =>
                                  setGradeFeedbackDrafts((prev) => ({
                                    ...prev,
                                    [draftKey]: e.target.value,
                                  }))
                                }
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <Button
                                size="sm"
                                className="w-full"
                                disabled={savingGradeKey === draftKey || scoreValue === ''}
                                onClick={async () => {
                                  const num = Number(scoreValue);
                                  if (!Number.isFinite(num)) return;
                                  setSavingGradeKey(draftKey);
                                  setGradingNotice('');
                                  try {
                                    const res = await gradeStudentAssignment({
                                      schoolId: school.id,
                                      materialId: activeAssignment.id,
                                      studentId: stu.id,
                                      score: num,
                                      feedback: feedbackValue.trim(),
                                    });
                                    onMaterialUpdated?.(res.material);
                                    setGradingNotice(
                                      `Saved score ${res.submission.score}/${maxScore} for ${stu.firstName} ${stu.lastName}.`
                                    );
                                  } catch (err) {
                                    setGradingNotice(
                                      err instanceof Error ? err.message : 'Unable to save grade.'
                                    );
                                  } finally {
                                    setSavingGradeKey(null);
                                  }
                                }}
                              >
                                <Save className="h-3.5 w-3.5" />
                                <span>{savingGradeKey === draftKey ? 'Saving...' : 'Save Score'}</span>
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </Modal>
        );
      })()}

      {/* Permanent Attendance Submission Confirmation Modal */}
      <Modal
        open={showSubmitAttModal}
        onClose={() => !submittingAttendance && setShowSubmitAttModal(false)}
        title="Confirm & Lock Attendance Register"
        subtitle={
          activeClassEntry
            ? `${activeClassEntry.classRoom.name} · ${attDate} · ${attSession}`
            : ''
        }
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200 space-y-1.5">
            <div className="flex items-center gap-2 font-bold">
              <Lock className="h-4 w-4 shrink-0" />
              <span>Important: Permanent Submission</span>
            </div>
            <p className="leading-relaxed">
              Once you submit attendance for <strong>{activeClassEntry?.classRoom.name}</strong> on{' '}
              <strong>{attDate} ({attSession})</strong>, it will be permanently locked and{' '}
              <strong>cannot be edited or corrected again</strong>.
            </p>
          </div>

          {(() => {
            const unmarked = classStudents.filter((stu) => {
              const saved = slotAttendanceRecords.find((a) => a.targetId === stu.id);
              return !(draftAttendance[stu.id] || saved?.status);
            });
            return (
              <p className="text-slate-600 dark:text-slate-300">
                Marked students: <strong>{classStudents.length - unmarked.length}</strong> of{' '}
                <strong>{classStudents.length}</strong>.
                {unmarked.length > 0 && (
                  <span className="block mt-1 text-rose-700 dark:text-rose-400 font-medium">
                    Warning: {unmarked.length} student{unmarked.length === 1 ? ' is' : 's are'} still unmarked and will not be included.
                  </span>
                )}
              </p>
            );
          })()}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={submittingAttendance}
              onClick={() => setShowSubmitAttModal(false)}
            >
              Go Back &amp; Review
            </Button>
            <Button
              disabled={submittingAttendance}
              onClick={() => void handleConfirmSubmitAttendance()}
            >
              <Lock className="h-3.5 w-3.5" />
              {submittingAttendance ? 'Submitting...' : 'Yes, Submit & Lock'}
            </Button>
          </div>
        </div>
      </Modal>

      <StudentEditRequestModal
        open={Boolean(editRequestStudent)}
        schoolId={school.id}
        student={editRequestStudent}
        className={
          editRequestStudent
            ? classes.find((c) => c.id === editRequestStudent.classId)?.name ||
              activeClassEntry?.classRoom.name ||
              'Class'
            : ''
        }
        onClose={() => setEditRequestStudent(null)}
        onSubmitted={(req) =>
          setNotice(`Edit request for ${req.studentName} sent for HOD/Administrator approval.`)
        }
      />

      <Modal
        open={hodTimetablePromptOpen}
        onClose={() => setHodTimetablePromptOpen(false)}
        title="Draw Your Academic Timetable"
        subtitle={
          departmentsNeedingTimetable.length > 0
            ? `Departmental Head — ${departmentsNeedingTimetable.map((d) => d.name).join(', ')}`
            : 'Departmental Head Action Required'
        }
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs text-slate-700 dark:text-slate-200">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 dark:border-amber-800/60 dark:bg-amber-950/30">
            <CalendarDays className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <p className="font-semibold text-slate-950 dark:text-white">
                Welcome to {school.name}!
              </p>
              <p>
                You have been appointed Departmental Head for{' '}
                <strong>{departmentsNeedingTimetable.map((d) => d.name).join(', ')}</strong>. Please draw the{' '}
                <strong>academic timetable for learning</strong> so teachers, students, and parents can view class lesson schedules.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setHodTimetablePromptOpen(false)}
            >
              Do This Later
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-[#081B5E] hover:bg-[#0f2970] text-white dark:bg-emerald-600 dark:hover:bg-emerald-500"
              onClick={() => {
                setHodTimetablePromptOpen(false);
                setTab('dept_timetable');
              }}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Draw Academic Timetable Now
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
