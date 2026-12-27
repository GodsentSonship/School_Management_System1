import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, Building2, Check, CheckCircle2, Eye, FileDown, FileSpreadsheet, Layers, Lock, MessageSquare, Palette, Pencil, Plus, Save, Trash2, Upload, UserCheck, X } from 'lucide-react';
import type {
  AcademicDepartmentConfig,
  AcademicYear,
  AssessmentComponent,
  AttendanceRecord,
  ClassRoom,
  Employee,
  Exam,
  GradeBand,
  RequiredBookItem,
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
  saveSchoolDepartments,
  sendSchoolSmsDispatch,
  updateSchoolProfile,
  updateTenantRecord,
} from '../../services/edugapService';
import { downloadBroadsheetPdf, downloadReportCardPdf } from '../../lib/pdfService';
import { computeStudentAttendanceSummary, type ReportCardAttendanceSummary } from '../../lib/reportCardTheme';
import {
  exportMultiSheetExcel,
  exportToExcel,
  formatChildrenSummary,
  generateId,
  normalizePhoneKey,
  parseExcelFile,
  parseExcelWorkbook,
} from '../../lib/utils';
import {
  getClassDepartment,
  getEffectiveSchoolDepartments,
  inferDepartmentForClass,
  parseMultiSheetClassesAndSubjects,
  type ParsedClassSubjectsSheet,
} from '../../lib/departmentUtils';
import {
  TEACHING_MODE_OPTIONS,
  TIMETABLE_PALETTE,
  getSubjectColor,
} from '../../lib/timetableColors';
import { Button, Card, Input, Select } from '../ui/Primitives';
import { SmsTopUpModal } from '../modals/SmsTopUpModal';
import { ReportCardPreviewModal } from '../modals/ReportCardPreviewModal';
import { ReportCardThemeEditor } from '../ReportCardThemeEditor';
import { DepartmentTimetableWorkspace } from '../academics/DepartmentTimetableWorkspace';
import { DepartmentTeacherAssignmentsPanel } from '../academics/DepartmentTeacherAssignmentsPanel';
import type { FeeStructure, Invoice, PaymentRecord } from '../../types/edugap';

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
  feeStructures?: FeeStructure[];
  invoices?: Invoice[];
  payments?: PaymentRecord[];
  actorUid: string;
  actorEmail: string;
  canBroadcastSms?: boolean;
  canConfigureReportCard?: boolean;
  onOpenPopulateCurriculum?: () => void;
  onSchoolUpdated?: (school: School) => void;
  onTimetableSlotSaved?: (slot: TimetableSlot) => void;
  onTimetableSlotDeleted?: (slotId: string) => void;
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
  feeStructures = [],
  invoices = [],
  payments = [],
  actorUid,
  actorEmail,
  canBroadcastSms = true,
  canConfigureReportCard,
  onOpenPopulateCurriculum,
  onSchoolUpdated,
  onTimetableSlotSaved,
  onTimetableSlotDeleted,
}) => {
  const showColorConfig = canConfigureReportCard ?? canBroadcastSms;
  const [showColorEditor, setShowColorEditor] = useState(false);
  const [previewReportData, setPreviewReportData] = useState<{
    student: Student;
    className: string;
    exam: Exam;
    academicYearName: string;
    termName: string;
    marks: StudentMark[];
    attendanceSummary: ReportCardAttendanceSummary;
    teacherName?: string;
    positionText?: string;
  } | null>(null);
  const [subTab, setSubTab] = useState<'structure' | 'timetable' | 'books' | 'rubric' | 'marks' | 'broadsheet'>(
    mode === 'academics' ? 'structure' : 'marks'
  );
  const [notice, setNotice] = useState('');
  const [bookList, setBookList] = useState<RequiredBookItem[]>(school.requiredBookList || []);
  const [bookClassFilter, setBookClassFilter] = useState<string>('all');
  const [newBook, setNewBook] = useState({
    title: '',
    author: '',
    publisher: '',
    isbn: '',
    classId: '',
    subjectId: '',
    estimatedPrice: '',
    compulsory: true,
    notes: '',
  });
  const [savingBookList, setSavingBookList] = useState(false);

  // Academic creation states & full-page toggles
  const [showAddClassPage, setShowAddClassPage] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassDepartment, setNewClassDepartment] = useState('');
  const [newClassArms, setNewClassArms] = useState('A, B');
  const [newClassTeacherId, setNewClassTeacherId] = useState('');
  const [newClassCapacity, setNewClassCapacity] = useState('40');

  const [deptConfigs, setDeptConfigs] = useState<AcademicDepartmentConfig[]>(() =>
    getEffectiveSchoolDepartments(school, classes)
  );
  const [savingDepts, setSavingDepts] = useState(false);
  const [customDeptName, setCustomDeptName] = useState('');
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [editDeptDraft, setEditDeptDraft] = useState<{ name: string; shortCode: string; description: string }>({
    name: '',
    shortCode: '',
    description: '',
  });
  const [pendingClassDeptUpdates, setPendingClassDeptUpdates] = useState<Record<string, string>>({});

  useEffect(() => {
    setDeptConfigs(getEffectiveSchoolDepartments(school, classes));
  }, [school, classes]);

  const [pendingMultiSheetImport, setPendingMultiSheetImport] = useState<ParsedClassSubjectsSheet[] | null>(null);
  const [importingMultiSheet, setImportingMultiSheet] = useState(false);

  const [showAddSubjectPage, setShowAddSubjectPage] = useState(false);
  const [newSubject, setNewSubject] = useState({ code: '', name: '', department: 'Sciences', teacherId: '', classIds: [] as string[] });
  const [newSubjectIsCore, setNewSubjectIsCore] = useState(true);

  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [editSubTeacherIds, setEditSubTeacherIds] = useState<string[]>([]);
  const [editSubClassTeacherMap, setEditSubClassTeacherMap] = useState<Record<string, string>>({});
  const [editSubColor, setEditSubColor] = useState<string>('');
  const [editSubClassIds, setEditSubClassIds] = useState<string[]>([]);

  const [showAddSlotPage, setShowAddSlotPage] = useState(false);
  const [newSlot, setNewSlot] = useState({
    classId: classes[0]?.id || '',
    arm: classes[0]?.arms[0] || 'A',
    day: 'Monday',
    startTime: '08:00',
    endTime: '09:00',
    subjectId: subjects[0]?.id || '',
    teacherId: employees[0]?.id || '',
  });

  const [showAddBookPage, setShowAddBookPage] = useState(false);

  const teachingStaff = useMemo(
    () =>
      employees.filter(
        (e) =>
          e.category === 'Teaching' ||
          e.roleTitle.toLowerCase().includes('teacher') ||
          e.roleTitle.toLowerCase().includes('head')
      ),
    [employees]
  );

  const eligibleHodStaff = useMemo(() => {
    const active = employees.filter((e) => e.status !== 'terminated');
    return [...active].sort((a, b) => {
      const aTeach = a.category === 'Teaching' || /teacher|head|lecturer|tutor|instructor/i.test(a.roleTitle) ? 0 : 1;
      const bTeach = b.category === 'Teaching' || /teacher|head|lecturer|tutor|instructor/i.test(b.roleTitle) ? 0 : 1;
      if (aTeach !== bTeach) return aTeach - bTeach;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [employees]);

  // Assessment Rubric & Grading state
  const [components, setComponents] = useState<AssessmentComponent[]>(school.assessmentComponents);
  const [gradingScale, setGradingScale] = useState<GradeBand[]>(school.gradingScale);

  // Examination & Marks entry state
  const [showCreateExamPage, setShowCreateExamPage] = useState(false);
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamYearId, setNewExamYearId] = useState(academicYears[0]?.id || '');
  const [newExamTermId, setNewExamTermId] = useState(terms[0]?.id || '');
  const [newExamStartDate, setNewExamStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [newExamEndDate, setNewExamEndDate] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [newExamShowPosition, setNewExamShowPosition] = useState(true);
  const [selectedExamId, setSelectedExamId] = useState(exams[0]?.id || '');
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id || '');
  const [selectedSubjectId, setSelectedSubjectId] = useState(subjects[0]?.id || '');
  const [draftScores, setDraftScores] = useState<Record<string, Record<string, number>>>({});
  const [sendingExamSms, setSendingExamSms] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpReason, setTopUpReason] = useState('');

  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0];
  const totalWeight = components.reduce((s, c) => s + Number(c.weight || 0), 0);

  const classStudents = useMemo(
    () => students.filter((s) => s.classId === selectedClassId && s.status === 'active'),
    [students, selectedClassId]
  );

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    const armsList = newClassArms.split(',').map((a) => a.trim()).filter(Boolean);
    const resolvedDept =
      newClassDepartment.trim() ||
      inferDepartmentForClass(newClassName.trim(), school.schoolType, deptConfigs);
    const clsId = await createTenantRecord(school.id, 'classes', {
      name: newClassName.trim(),
      department: resolvedDept,
      levelOrder: classes.length + 1,
      arms: armsList.length > 0 ? armsList : ['A'],
      ...(newClassTeacherId ? { classTeacherId: newClassTeacherId, classTeacherIds: [newClassTeacherId] } : {}),
      capacity: Math.max(1, Number(newClassCapacity) || 40),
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
    setNewClassDepartment('');
    setNewClassArms('A, B');
    setNewClassTeacherId('');
    setNewClassCapacity('40');
    setShowAddClassPage(false);
    setNotice(`Class "${newClassName.trim()}" created under ${resolvedDept}.`);
  };

  const handleSaveDepartments = async () => {
    setSavingDepts(true);
    try {
      const classUpdates = Object.keys(pendingClassDeptUpdates).length > 0 ? pendingClassDeptUpdates : undefined;
      const res = await saveSchoolDepartments(school.id, deptConfigs, classUpdates);
      setDeptConfigs(res.academicDepartments);
      setPendingClassDeptUpdates({});
      if (res.school) {
        onSchoolUpdated?.(res.school);
      }
      setNotice('Saved academic departments and Departmental Head assignments.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to save academic departments.');
    } finally {
      setSavingDepts(false);
    }
  };

  const handleAssignClassDepartment = async (cls: ClassRoom, deptName: string) => {
    await updateTenantRecord(school.id, 'classes', cls.id, {
      department: deptName,
    });
    await logAuditEvent(
      school.id,
      actorUid,
      actorEmail,
      'CLASS_DEPARTMENT_UPDATED',
      'classes',
      cls.id,
      `Assigned ${cls.name} to ${deptName}`
    );
    setNotice(`Assigned ${cls.name} to ${deptName}.`);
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
      department: newSubject.department.trim() || 'General',
      isCore: newSubjectIsCore,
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
    setNewSubjectIsCore(true);
    setShowAddSubjectPage(false);
    setNotice('Subject added.');
  };

  const handleImportSubjectsExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const workbookSheets = await parseExcelWorkbook(file);
      const isGenericFlatSingleSheet =
        workbookSheets.length === 1 &&
        /^(sheet\s*1|subjects?|all\s*subjects?|template)$/i.test(workbookSheets[0].sheetName);

      if (!isGenericFlatSingleSheet && workbookSheets.length >= 1) {
        const parsedMulti = parseMultiSheetClassesAndSubjects(workbookSheets, employees, school.schoolType);
        if (parsedMulti.length > 0) {
          setPendingMultiSheetImport(parsedMulti);
          setNotice(
            `Parsed ${parsedMulti.length} class sheet${parsedMulti.length === 1 ? '' : 's'} from "${file.name}". Review the preview below and confirm to import classes & subjects.`
          );
          return;
        }
      }

      const rows = workbookSheets[0]?.rows || (await parseExcelFile(file));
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
        setNotice('No valid class sheets or subject rows found in Excel file. Put each Class in its own Excel sheet tab with its subjects inside.');
      } else {
        const count = await bulkCreateSubjects(school.id, parsed);
        await logAuditEvent(school.id, actorUid, actorEmail, 'SUBJECTS_IMPORTED', 'subjects', school.id, `Imported ${count} subjects from Excel`);
        setNotice(`Successfully uploaded ${count} subjects from Excel.`);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to parse Excel subject workbook.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmMultiSheetClassSubjects = async () => {
    if (!pendingMultiSheetImport || pendingMultiSheetImport.length === 0) return;
    setImportingMultiSheet(true);
    try {
      const workingClasses = [...classes];
      const workingSubjects = [...subjects];
      let classesCreated = 0;
      let subjectsCreated = 0;
      let subjectLinksUpdated = 0;

      for (let i = 0; i < pendingMultiSheetImport.length; i += 1) {
        const sheet = pendingMultiSheetImport[i];
        const cleanClsName = sheet.className.trim();
        const normClean = cleanClsName.toLowerCase().replace(/\s+/g, '');
        let targetClass = workingClasses.find(
          (c) => c.name.trim().toLowerCase() === cleanClsName.toLowerCase() || c.name.trim().toLowerCase().replace(/\s+/g, '') === normClean
        );

        if (!targetClass) {
          const newClsId = await createTenantRecord(school.id, 'classes', {
            name: cleanClsName,
            department: sheet.department,
            levelOrder: workingClasses.length + 1,
            arms: sheet.arms.length > 0 ? sheet.arms : ['A'],
            capacity: 40,
          });
          targetClass = {
            id: newClsId,
            schoolId: school.id,
            name: cleanClsName,
            department: sheet.department,
            levelOrder: workingClasses.length + 1,
            arms: sheet.arms.length > 0 ? sheet.arms : ['A'],
            capacity: 40,
          };
          workingClasses.push(targetClass);
          classesCreated += 1;
        } else if (!targetClass.department || targetClass.department !== sheet.department) {
          await updateTenantRecord(school.id, 'classes', targetClass.id, {
            department: sheet.department,
          });
          targetClass.department = sheet.department;
        }

        for (const sub of sheet.subjects) {
          const subNameLower = sub.name.trim().toLowerCase();
          const subCodeLower = sub.code.trim().toLowerCase();
          const existingSub = workingSubjects.find(
            (s) =>
              s.name.trim().toLowerCase() === subNameLower &&
              (!sub.matchedTeacherId || !s.teacherId || s.teacherId === sub.matchedTeacherId)
          ) || workingSubjects.find((s) => s.code.trim().toLowerCase() === subCodeLower);

          if (existingSub) {
            const nextClassIds = Array.from(new Set([...(existingSub.classIds || []), targetClass.id]));
            const nextTeacherIds = Array.from(
              new Set([
                ...(existingSub.teacherIds || []),
                ...(existingSub.teacherId ? [existingSub.teacherId] : []),
                ...(sub.matchedTeacherId ? [sub.matchedTeacherId] : []),
              ])
            );
            await updateTenantRecord(school.id, 'subjects', existingSub.id, {
              classIds: nextClassIds,
              ...(nextTeacherIds.length > 0
                ? { teacherId: existingSub.teacherId || nextTeacherIds[0], teacherIds: nextTeacherIds }
                : {}),
            });
            existingSub.classIds = nextClassIds;
            existingSub.teacherIds = nextTeacherIds;
            subjectLinksUpdated += 1;
          } else {
            const newSubId = await createTenantRecord(school.id, 'subjects', {
              code: sub.code,
              name: sub.name,
              department: sub.department || sheet.department || 'General',
              isCore: sub.isCore,
              classIds: [targetClass.id],
              ...(sub.matchedTeacherId
                ? { teacherId: sub.matchedTeacherId, teacherIds: [sub.matchedTeacherId] }
                : {}),
            });
            workingSubjects.push({
              id: newSubId,
              schoolId: school.id,
              code: sub.code,
              name: sub.name,
              department: sub.department || sheet.department || 'General',
              isCore: sub.isCore,
              classIds: [targetClass.id],
              ...(sub.matchedTeacherId
                ? { teacherId: sub.matchedTeacherId, teacherIds: [sub.matchedTeacherId] }
                : {}),
            });
            subjectsCreated += 1;
          }
        }
      }

      await logAuditEvent(
        school.id,
        actorUid,
        actorEmail,
        'MULTI_SHEET_CLASSES_SUBJECTS_IMPORTED',
        'subjects',
        school.id,
        `Imported ${pendingMultiSheetImport.length} class sheets (${classesCreated} new classes, ${subjectsCreated} new subjects, ${subjectLinksUpdated} linked)`
      );
      setNotice(
        `Multi-sheet Excel import complete: ${pendingMultiSheetImport.length} class sheets processed (${classesCreated} new classes created, ${subjectsCreated} new subjects added, ${subjectLinksUpdated} existing subjects linked).`
      );
      setPendingMultiSheetImport(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to complete multi-sheet class & subject import.');
    } finally {
      setImportingMultiSheet(false);
    }
  };

  const handleAddTimetableSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSlot.classId || !newSlot.subjectId) return;
    await createTenantRecord(school.id, 'timetables', newSlot);
    setShowAddSlotPage(false);
    setNotice('Timetable slot saved.');
  };

  const handleAddRequiredBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBook.title.trim()) return;
    setSavingBookList(true);
    try {
      const matchedCls = classes.find((c) => c.id === newBook.classId);
      const matchedSub = subjects.find((s) => s.id === newBook.subjectId);
      const item: RequiredBookItem = {
        id: generateId('rbook'),
        title: newBook.title.trim(),
        author: newBook.author.trim() || undefined,
        publisher: newBook.publisher.trim() || undefined,
        isbn: newBook.isbn.trim() || undefined,
        classId: newBook.classId || '',
        className: matchedCls?.name || 'All Classes',
        subjectId: newBook.subjectId || '',
        subjectName: matchedSub?.name || 'General',
        termLabel: terms[0]?.name || 'Current Term',
        estimatedPrice: newBook.estimatedPrice ? Math.max(0, Number(newBook.estimatedPrice)) : undefined,
        compulsory: newBook.compulsory,
        notes: newBook.notes.trim() || undefined,
        addedBy: actorEmail,
        createdAt: new Date().toISOString(),
      };
      const nextList = [item, ...bookList];
      setBookList(nextList);
      await updateSchoolProfile(school.id, { requiredBookList: nextList });
      await logAuditEvent(
        school.id,
        actorUid,
        actorEmail,
        'BOOK_LIST_UPDATED',
        'schools',
        school.id,
        `Added required book "${item.title}" for ${item.className}`
      );
      setNewBook({
        title: '',
        author: '',
        publisher: '',
        isbn: '',
        classId: newBook.classId,
        subjectId: '',
        estimatedPrice: '',
        compulsory: true,
        notes: '',
      });
      setShowAddBookPage(false);
      setNotice(`Added "${item.title}" to Required Book List.`);
    } finally {
      setSavingBookList(false);
    }
  };

  const handleRemoveRequiredBook = async (bookId: string) => {
    setSavingBookList(true);
    try {
      const nextList = bookList.filter((b) => b.id !== bookId);
      setBookList(nextList);
      await updateSchoolProfile(school.id, { requiredBookList: nextList });
      setNotice('Removed book from Required Book List.');
    } finally {
      setSavingBookList(false);
    }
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
      academicYearId: newExamYearId || academicYears[0]?.id || '',
      termId: newExamTermId || terms[0]?.id || '',
      title: newExamTitle.trim(),
      startDate: newExamStartDate || new Date().toISOString().slice(0, 10),
      endDate: newExamEndDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      status: 'marks_entry',
      showPosition: newExamShowPosition,
    });
    setSelectedExamId(id);
    setNewExamTitle('');
    setShowCreateExamPage(false);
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

      if (res.status === 'delivered') {
        setNotice(`Sent deduplicated ${activeExam.title} publication SMS to ${messages.length} unique parents.`);
      } else if (res.limitReached) {
        const msg = res.error || 'SMS quota limit reached. Top up an SMS package to send exam notifications.';
        setNotice(msg);
        setTopUpReason(msg);
        setTopUpOpen(true);
      } else {
        setNotice(res.error || 'Exam notification SMS queued/logged (configure central Arkesel API key).');
      }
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

  if (showAddClassPage) {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <button
              type="button"
              onClick={() => setShowAddClassPage(false)}
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Classes &amp; Subjects
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Create Academic Class &amp; Streams
            </h2>
            <p className="text-xs text-slate-500">
              Define class level, classroom arms/streams, student capacity, and assign a primary class teacher.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => setShowAddClassPage(false)}>
            Cancel
          </Button>
        </div>

        <form onSubmit={handleAddClass} className="space-y-6">
          <Card className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">01. Class Structure &amp; Capacity</h3>
              <p className="text-xs text-slate-500">Classes created here become available across admissions, fee schedules, and examinations.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Class Name <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  placeholder="e.g. Nursery 1, Basic 4, JHS 2"
                  value={newClassName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewClassName(val);
                    if (val.trim()) {
                      setNewClassDepartment(inferDepartmentForClass(val, school.schoolType, deptConfigs));
                    }
                  }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Academic Department
                </label>
                <Select
                  value={newClassDepartment || inferDepartmentForClass(newClassName, school.schoolType, deptConfigs)}
                  onChange={(e) => setNewClassDepartment(e.target.value)}
                >
                  {deptConfigs.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Streams / Arms (comma separated)
                </label>
                <Input
                  placeholder="e.g. A, B, Science"
                  value={newClassArms}
                  onChange={(e) => setNewClassArms(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Maximum Student Capacity
                </label>
                <Input
                  type="number"
                  min={1}
                  max={500}
                  value={newClassCapacity}
                  onChange={(e) => setNewClassCapacity(e.target.value)}
                />
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">02. Class Teacher Allocation</h3>
              <p className="text-xs text-slate-500">Assigned class teachers gain homeroom register and report-card sign-off access for this class.</p>
            </div>
            <div className="max-w-md">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Homeroom / Class Teacher (Optional)
              </label>
              <Select value={newClassTeacherId} onChange={(e) => setNewClassTeacherId(e.target.value)}>
                <option value="">Leave Unassigned for Now</option>
                {teachingStaff.map((t) => (
                  <option key={t.id} value={t.id}>{t.fullName} ({t.roleTitle})</option>
                ))}
              </Select>
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setShowAddClassPage(false)}>
              Cancel &amp; Return
            </Button>
            <Button type="submit">
              <Plus className="h-4 w-4" /> Create Academic Class
            </Button>
          </div>
        </form>
      </div>
    );
  }

  if (showAddSubjectPage) {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <button
              type="button"
              onClick={() => setShowAddSubjectPage(false)}
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Classes &amp; Subjects
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Add Curriculum Subject
            </h2>
            <p className="text-xs text-slate-500">
              Register a subject, classify it under an academic department, and link teachers and classes.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => setShowAddSubjectPage(false)}>
            Cancel
          </Button>
        </div>

        <form onSubmit={handleAddSubject} className="space-y-6">
          <Card className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">01. Subject Identification &amp; Department</h3>
              <p className="text-xs text-slate-500">Subject codes appear on student report cards, broadsheets, and timetables.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Subject Code <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  placeholder="e.g. MTH101"
                  value={newSubject.code}
                  onChange={(e) => setNewSubject({ ...newSubject, code: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Subject Name <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  placeholder="e.g. Core Mathematics"
                  value={newSubject.name}
                  onChange={(e) => setNewSubject({ ...newSubject, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Academic Department
                </label>
                <Input
                  placeholder="e.g. Sciences, Languages, Humanities"
                  value={newSubject.department}
                  onChange={(e) => setNewSubject({ ...newSubject, department: e.target.value })}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={newSubjectIsCore}
                onChange={(e) => setNewSubjectIsCore(e.target.checked)}
              />
              <span>Compulsory Core Subject (otherwise treated as an Elective)</span>
            </label>
          </Card>

          <Card className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">02. Teacher &amp; Class Allocation</h3>
              <p className="text-xs text-slate-500">Leave classes unchecked to offer this subject across all active classes.</p>
            </div>
            <div className="max-w-md">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Primary Subject Teacher (Optional)
              </label>
              <Select value={newSubject.teacherId} onChange={(e) => setNewSubject({ ...newSubject, teacherId: e.target.value })}>
                <option value="">Assign Teacher Later</option>
                {teachingStaff.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
              </Select>
            </div>
            {classes.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Applicable Classes ({newSubject.classIds.length === 0 ? 'All Classes' : `${newSubject.classIds.length} selected`})
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {classes.map((c) => {
                    const checked = newSubject.classIds.includes(c.id);
                    return (
                      <label key={c.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs cursor-pointer dark:border-slate-800">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setNewSubject({
                              ...newSubject,
                              classIds: e.target.checked
                                ? [...newSubject.classIds, c.id]
                                : newSubject.classIds.filter((id) => id !== c.id),
                            })
                          }
                        />
                        <span>{c.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setShowAddSubjectPage(false)}>
              Cancel &amp; Return
            </Button>
            <Button type="submit">
              <Plus className="h-4 w-4" /> Save Curriculum Subject
            </Button>
          </div>
        </form>
      </div>
    );
  }

  if (editingSubject) {
    const selectedClassesSorted = classes.filter((c) => editSubClassIds.includes(c.id));
    const currentSubColor = getSubjectColor(editingSubject.id || editingSubject.name, editSubColor || editingSubject.color);

    const handleApplyPrimaryToAll = () => {
      const primaryId = editSubTeacherIds[0];
      if (!primaryId || selectedClassesSorted.length === 0) return;
      setEditSubClassTeacherMap((prev) => {
        const next = { ...prev };
        selectedClassesSorted.forEach((cls) => {
          next[cls.id] = primaryId;
        });
        return next;
      });
    };

    return (
      <div className="space-y-6 max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <button
              type="button"
              onClick={() => setEditingSubject(null)}
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Classes &amp; Subjects
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <span
                className="h-4 w-4 rounded-full shrink-0 ring-2 ring-slate-200 dark:ring-slate-700"
                style={{ backgroundColor: currentSubColor.swatch }}
                aria-hidden="true"
              />
              <span>Assign Subject · {editingSubject.name} ({editingSubject.code})</span>
            </h2>
            <p className="text-xs text-slate-500">
              Assign a teacher across multiple classes (e.g., Ghanaian Language from Basic 4 to JHS 3) or set a different specialist teacher per class. Any subject teacher can also serve as a Class Teacher and keeps access to both.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => setEditingSubject(null)}>
            Cancel
          </Button>
        </div>

        <Card className="p-6 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">01. Timetable Color</h3>
            <p className="text-xs text-slate-500">Choose a color so Departmental Heads, teachers, and students spot this subject instantly on the timetable.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {TIMETABLE_PALETTE.map((token) => {
              const isActive = (editSubColor || currentSubColor.key) === token.key;
              return (
                <button
                  key={token.key}
                  type="button"
                  onClick={() => setEditSubColor(token.key)}
                  title={token.key}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform cursor-pointer ${
                    isActive
                      ? 'scale-110 border-slate-900 dark:border-white'
                      : 'border-transparent hover:scale-105'
                  }`}
                  style={{ backgroundColor: token.swatch }}
                >
                  {isActive && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">02. Default Subject Teacher(s)</h3>
              <p className="text-xs text-slate-500">Select one or more teaching staff members who instruct this subject.</p>
            </div>
            {editSubTeacherIds.length > 0 && selectedClassesSorted.length > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={handleApplyPrimaryToAll}>
                Apply {employees.find((e) => e.id === editSubTeacherIds[0])?.fullName.split(' ')[0] || 'primary teacher'} to all {selectedClassesSorted.length} classes
              </Button>
            )}
          </div>
          {teachingStaff.length === 0 ? (
            <p className="text-xs text-slate-500">No teaching staff registered yet. Add teachers in HR &amp; Payroll first.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {teachingStaff.map((t) => {
                const checked = editSubTeacherIds.includes(t.id);
                return (
                  <label key={t.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-xs cursor-pointer dark:border-slate-800">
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
                    <span className="truncate font-medium">{t.fullName}</span>
                  </label>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="p-6 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">03. Classes Offering This Subject &amp; Teacher per Class</h3>
            <p className="text-xs text-slate-500">
              Check every class taking {editingSubject.name} (even across departments). Optionally override which specialist teacher handles each specific class.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {classes.map((c) => {
              const checked = editSubClassIds.includes(c.id);
              const mappedTeacher = editSubClassTeacherMap[c.id] || '';
              return (
                <div
                  key={c.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                    checked
                      ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-800/70 dark:bg-emerald-950/20'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <label className="flex items-center gap-2 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setEditSubClassIds([...editSubClassIds, c.id]);
                        } else {
                          setEditSubClassIds(editSubClassIds.filter((id) => id !== c.id));
                          setEditSubClassTeacherMap((prev) => {
                            if (!(c.id in prev)) return prev;
                            const next = { ...prev };
                            delete next[c.id];
                            return next;
                          });
                        }
                      }}
                    />
                    <span className="font-semibold text-slate-900 dark:text-white">{c.name}</span>
                  </label>
                  {checked && teachingStaff.length > 0 && (
                    <Select
                      className="h-7 w-44 text-[11px]"
                      value={mappedTeacher}
                      onChange={(e) => {
                        const tid = e.target.value;
                        setEditSubClassTeacherMap((prev) => {
                          const next = { ...prev };
                          if (tid) {
                            next[c.id] = tid;
                          } else {
                            delete next[c.id];
                          }
                          return next;
                        });
                      }}
                    >
                      <option value="">Use default teacher</option>
                      {teachingStaff.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.fullName}
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={() => setEditingSubject(null)}>
            Cancel &amp; Return
          </Button>
          <Button
            type="button"
            onClick={async () => {
              const cleanedMap: Record<string, string> = {};
              editSubClassIds.forEach((cid) => {
                if (editSubClassTeacherMap[cid]) {
                  cleanedMap[cid] = editSubClassTeacherMap[cid];
                }
              });
              const unionTeacherIds = Array.from(
                new Set([...editSubTeacherIds, ...Object.values(cleanedMap)].filter(Boolean))
              );
              const primaryTeacherId = editSubTeacherIds[0] || unionTeacherIds[0] || '';
              await updateTenantRecord(school.id, 'subjects', editingSubject.id, {
                teacherId: primaryTeacherId,
                teacherIds: unionTeacherIds,
                classIds: editSubClassIds,
                classTeacherMap: cleanedMap,
                ...(editSubColor ? { color: editSubColor } : {}),
              });
              for (const emp of teachingStaff) {
                const existingSubjs = new Set<string>(emp.subjectIds || []);
                if (unionTeacherIds.includes(emp.id)) {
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
              setNotice(`Updated teacher, per-class specialist map & color for ${editingSubject.name}.`);
              setEditingSubject(null);
            }}
          >
            <Save className="h-4 w-4" /> Save Subject Allocations
          </Button>
        </div>
      </div>
    );
  }

  if (showAddSlotPage) {
    const selectedClsObj = classes.find((c) => c.id === newSlot.classId);
    const armOptions = selectedClsObj?.arms?.length ? selectedClsObj.arms : ['A'];
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <button
              type="button"
              onClick={() => setShowAddSlotPage(false)}
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Class Timetable
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Schedule Class Timetable Period
            </h2>
            <p className="text-xs text-slate-500">
              Assign a lesson period with day, time window, class arm, curriculum subject, and teaching instructor.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => setShowAddSlotPage(false)}>
            Cancel
          </Button>
        </div>

        <form onSubmit={handleAddTimetableSlot} className="space-y-6">
          <Card className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">01. Class, Stream &amp; Weekly Day</h3>
              <p className="text-xs text-slate-500">Pick which class stream attends this scheduled lesson.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Class <span className="text-rose-500">*</span>
                </label>
                <Select
                  value={newSlot.classId}
                  onChange={(e) => {
                    const cls = classes.find((c) => c.id === e.target.value);
                    setNewSlot({ ...newSlot, classId: e.target.value, arm: cls?.arms?.[0] || 'A' });
                  }}
                >
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Class Arm / Stream
                </label>
                <Select value={newSlot.arm} onChange={(e) => setNewSlot({ ...newSlot, arm: e.target.value })}>
                  {armOptions.map((arm) => <option key={arm} value={arm}>Arm {arm}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Day of Week <span className="text-rose-500">*</span>
                </label>
                <Select value={newSlot.day} onChange={(e) => setNewSlot({ ...newSlot, day: e.target.value })}>
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </Select>
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">02. Period Timing, Subject &amp; Teacher</h3>
              <p className="text-xs text-slate-500">Scheduled periods appear on teacher and student timetables immediately.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Start Time <span className="text-rose-500">*</span>
                </label>
                <Input type="time" required value={newSlot.startTime} onChange={(e) => setNewSlot({ ...newSlot, startTime: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  End Time <span className="text-rose-500">*</span>
                </label>
                <Input type="time" required value={newSlot.endTime} onChange={(e) => setNewSlot({ ...newSlot, endTime: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Subject <span className="text-rose-500">*</span>
                </label>
                <Select value={newSlot.subjectId} onChange={(e) => setNewSlot({ ...newSlot, subjectId: e.target.value })}>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Assigned Teacher
                </label>
                <Select value={newSlot.teacherId} onChange={(e) => setNewSlot({ ...newSlot, teacherId: e.target.value })}>
                  <option value="">Select Teacher</option>
                  {teachingStaff.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
                </Select>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setShowAddSlotPage(false)}>
              Cancel &amp; Return
            </Button>
            <Button type="submit">
              <Plus className="h-4 w-4" /> Save Timetable Period
            </Button>
          </div>
        </form>
      </div>
    );
  }

  if (showAddBookPage) {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <button
              type="button"
              onClick={() => setShowAddBookPage(false)}
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Required Book List
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Add Required Textbook / Learning Material
            </h2>
            <p className="text-xs text-slate-500">
              Published books are immediately visible to parents and students filtered by their ward&apos;s class.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => setShowAddBookPage(false)}>
            Cancel
          </Button>
        </div>

        <form onSubmit={handleAddRequiredBook} className="space-y-6">
          <Card className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">01. Book Details &amp; Edition</h3>
              <p className="text-xs text-slate-500">Specify the exact title, author, publisher, and ISBN so parents buy the correct edition.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Book / Workbook Title <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  placeholder="e.g. New General Mathematics Book 2"
                  value={newBook.title}
                  onChange={(e) => setNewBook({ ...newBook, title: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Author Name
                </label>
                <Input
                  placeholder="e.g. M. F. Macrae"
                  value={newBook.author}
                  onChange={(e) => setNewBook({ ...newBook, author: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Publisher
                </label>
                <Input
                  placeholder="e.g. Pearson / Aki-Ola"
                  value={newBook.publisher}
                  onChange={(e) => setNewBook({ ...newBook, publisher: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  ISBN Reference
                </label>
                <Input
                  placeholder="e.g. 978-0-582-00000-0"
                  value={newBook.isbn}
                  onChange={(e) => setNewBook({ ...newBook, isbn: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Estimated Bookstore Price ({school.currency})
                </label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={newBook.estimatedPrice}
                  onChange={(e) => setNewBook({ ...newBook, estimatedPrice: e.target.value })}
                />
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">02. Class Assignment &amp; Parent Guidance</h3>
              <p className="text-xs text-slate-500">Target a specific class and subject, mark whether it is compulsory, and include procurement notes.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Target Class
                </label>
                <Select value={newBook.classId} onChange={(e) => setNewBook({ ...newBook, classId: e.target.value })}>
                  <option value="">All Classes</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Subject
                </label>
                <Select value={newBook.subjectId} onChange={(e) => setNewBook({ ...newBook, subjectId: e.target.value })}>
                  <option value="">General</option>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Notes for Parents &amp; Students
                </label>
                <Input
                  placeholder="Edition details, stationery requirement, or school bookshop availability note"
                  value={newBook.notes}
                  onChange={(e) => setNewBook({ ...newBook, notes: e.target.value })}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newBook.compulsory}
                onChange={(e) => setNewBook({ ...newBook, compulsory: e.target.checked })}
              />
              <span>Compulsory Textbook (required for every student in this class)</span>
            </label>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setShowAddBookPage(false)}>
              Cancel &amp; Return
            </Button>
            <Button type="submit" disabled={savingBookList}>
              <Plus className="h-4 w-4" /> {savingBookList ? 'Saving...' : 'Publish to Book List'}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  if (showCreateExamPage) {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <button
              type="button"
              onClick={() => setShowCreateExamPage(false)}
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-400 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Exam &amp; Marks Entry
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Create Examination Session
            </h2>
            <p className="text-xs text-slate-500">
              Open a new grading session linked to an academic year, term, date range, and report-card ranking policy.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => setShowCreateExamPage(false)}>
            Cancel
          </Button>
        </div>

        <form onSubmit={handleCreateExam} className="space-y-6">
          <Card className="p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">01. Session Identity &amp; Academic Term</h3>
              <p className="text-xs text-slate-500">This title appears as the examination header on generated report cards and broadsheets.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Examination Session Title <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  placeholder="e.g. Term 2 End-of-Term Examination 2026"
                  value={newExamTitle}
                  onChange={(e) => setNewExamTitle(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Academic Year
                </label>
                <Select value={newExamYearId} onChange={(e) => setNewExamYearId(e.target.value)}>
                  {academicYears.length === 0 ? (
                    <option value="">Current Academic Year</option>
                  ) : (
                    academicYears.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)
                  )}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Academic Term
                </label>
                <Select value={newExamTermId} onChange={(e) => setNewExamTermId(e.target.value)}>
                  {terms.length === 0 ? (
                    <option value="">Current Term</option>
                  ) : (
                    terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)
                  )}
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Start Date</label>
                  <Input type="date" value={newExamStartDate} onChange={(e) => setNewExamStartDate(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">End Date</label>
                  <Input type="date" value={newExamEndDate} onChange={(e) => setNewExamEndDate(e.target.value)} />
                </div>
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">02. Report Card Display &amp; Active Rubric</h3>
              <p className="text-xs text-slate-500">
                Marks will be collected using your {components.length} active assessment components ({totalWeight}% total weight).
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newExamShowPosition}
                onChange={(e) => setNewExamShowPosition(e.target.checked)}
              />
              <span>Display Student Class Position / Rank on Published Report Cards</span>
            </label>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setShowCreateExamPage(false)}>
              Cancel &amp; Return
            </Button>
            <Button type="submit">
              <Plus className="h-4 w-4" /> Open Examination Session
            </Button>
          </div>
        </form>
      </div>
    );
  }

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
            {
              key: 'structure',
              label: (() => {
                const pendingCnt = (school.teacherAssignmentRequests || []).filter(
                  (r) => r.status === 'pending'
                ).length;
                return pendingCnt > 0
                  ? `Classes & Subjects (${pendingCnt})`
                  : 'Classes & Subjects';
              })(),
            },
            { key: 'timetable', label: 'Timetables' },
            { key: 'books', label: 'Required Book List' },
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
        <div className="space-y-6">
          {/* 1. Departments & Departmental Heads */}
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  <span>
                    Academic Departments &amp; Departmental Heads ({deptConfigs.length})
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  Assign staff as Departmental Heads. Departmental Heads assign Class &amp; Subject Teachers for their departments, and you approve those assignments below.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onOpenPopulateCurriculum && (
                  <Button type="button" size="sm" variant="outline" onClick={onOpenPopulateCurriculum}>
                    <Layers className="h-3.5 w-3.5" />
                    Populate Classes &amp; Subjects
                  </Button>
                )}
                <div className="flex items-center gap-1.5">
                  <Input
                    className="h-8 w-44 text-xs"
                    placeholder="Add department name..."
                    value={customDeptName}
                    onChange={(e) => setCustomDeptName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      const clean = customDeptName.trim();
                      if (!clean) return;
                      if (deptConfigs.some((d) => d.name.toLowerCase() === clean.toLowerCase())) {
                        setNotice(`Department "${clean}" already exists.`);
                        return;
                      }
                      setDeptConfigs((prev) => [
                        ...prev,
                        {
                          id: `dept_${Date.now().toString(36)}`,
                          name: clean,
                          shortCode: clean.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'DEP',
                          order: prev.length + 1,
                        },
                      ]);
                      setCustomDeptName('');
                      setNotice(`Added "${clean}" — click "Save Departments & Heads" to persist.`);
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const clean = customDeptName.trim();
                      if (!clean) return;
                      if (deptConfigs.some((d) => d.name.toLowerCase() === clean.toLowerCase())) {
                        setNotice(`Department "${clean}" already exists.`);
                        return;
                      }
                      setDeptConfigs((prev) => [
                        ...prev,
                        {
                          id: `dept_${Date.now().toString(36)}`,
                          name: clean,
                          shortCode: clean.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'DEP',
                          order: prev.length + 1,
                        },
                      ]);
                      setCustomDeptName('');
                      setNotice(`Added "${clean}" — click "Save Departments & Heads" to persist.`);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </Button>
                </div>
                <Button type="button" size="sm" disabled={savingDepts || deptConfigs.length === 0} onClick={handleSaveDepartments}>
                  <Save className="h-3.5 w-3.5" />
                  {savingDepts ? 'Saving...' : 'Save Departments & Heads'}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
              {deptConfigs.map((dept) => {
                const deptClassCount = classes.filter(
                  (c) => getClassDepartment(c, school, deptConfigs).toLowerCase() === dept.name.toLowerCase()
                ).length;
                const assignedEmp = employees.find((e) => e.id === dept.headEmployeeId);
                const isEditingThis = editingDeptId === dept.id;
                return (
                  <div
                    key={dept.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    {isEditingThis ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5">
                          <Input
                            className="h-8 text-xs font-semibold"
                            value={editDeptDraft.name}
                            placeholder="Department name"
                            onChange={(e) => setEditDeptDraft((d) => ({ ...d, name: e.target.value }))}
                          />
                          <Input
                            className="h-8 w-16 text-xs font-mono uppercase"
                            value={editDeptDraft.shortCode}
                            placeholder="Code"
                            maxLength={5}
                            onChange={(e) => setEditDeptDraft((d) => ({ ...d, shortCode: e.target.value.toUpperCase() }))}
                          />
                        </div>
                        <Input
                          className="h-8 text-xs"
                          value={editDeptDraft.description}
                          placeholder="Short description (optional)"
                          onChange={(e) => setEditDeptDraft((d) => ({ ...d, description: e.target.value }))}
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => setEditingDeptId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => {
                              const nextName = editDeptDraft.name.trim();
                              if (!nextName) return;
                              const duplicate = deptConfigs.some(
                                (item) => item.id !== dept.id && item.name.toLowerCase() === nextName.toLowerCase()
                              );
                              if (duplicate) {
                                setNotice(`Another department is already named "${nextName}".`);
                                return;
                              }
                              const oldNameLower = dept.name.toLowerCase();
                              const affectedClasses = classes.filter(
                                (c) => getClassDepartment(c, school, deptConfigs).toLowerCase() === oldNameLower
                              );
                              if (nextName.toLowerCase() !== oldNameLower && affectedClasses.length > 0) {
                                setPendingClassDeptUpdates((prev) => {
                                  const next = { ...prev };
                                  affectedClasses.forEach((c) => {
                                    next[c.id] = nextName;
                                  });
                                  return next;
                                });
                              }
                              setDeptConfigs((prev) =>
                                prev.map((item) =>
                                  item.id === dept.id
                                    ? {
                                        ...item,
                                        name: nextName,
                                        shortCode: editDeptDraft.shortCode.trim().toUpperCase() || item.shortCode || nextName.slice(0, 3).toUpperCase(),
                                        description: editDeptDraft.description.trim() || undefined,
                                      }
                                    : item
                                )
                              );
                              setEditingDeptId(null);
                              setNotice(`Updated "${nextName}" — click "Save Departments & Heads" to persist.`);
                            }}
                          >
                            <Check className="h-3 w-3" /> Apply
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                              {dept.name}
                            </div>
                            {dept.shortCode && (
                              <span className="font-mono text-[10px] font-semibold text-slate-500">
                                {dept.shortCode}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="rounded bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                              {deptClassCount} class{deptClassCount === 1 ? '' : 'es'}
                            </span>
                            <button
                              type="button"
                              aria-label={`Edit ${dept.name}`}
                              title="Edit department"
                              onClick={() => {
                                setEditingDeptId(dept.id);
                                setEditDeptDraft({
                                  name: dept.name,
                                  shortCode: dept.shortCode || '',
                                  description: dept.description || '',
                                });
                              }}
                              className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${dept.name}`}
                              title="Remove department"
                              onClick={() => {
                                if (deptConfigs.length <= 1) {
                                  setNotice('At least one academic department is required.');
                                  return;
                                }
                                if (deptClassCount > 0) {
                                  setNotice(
                                    `"${dept.name}" currently has ${deptClassCount} assigned class${deptClassCount === 1 ? '' : 'es'}. Reassign them first or click Save to keep the department structure consistent.`
                                  );
                                  return;
                                }
                                setDeptConfigs((prev) =>
                                  prev.filter((item) => item.id !== dept.id).map((item, idx) => ({ ...item, order: idx + 1 }))
                                );
                                setNotice(`Removed "${dept.name}" — click "Save Departments & Heads" to persist.`);
                              }}
                              className="rounded p-1 text-slate-500 hover:bg-red-100 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        {dept.description && (
                          <p className="text-[11px] text-slate-500 leading-snug">{dept.description}</p>
                        )}
                      </>
                    )}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Departmental Head (Timetable Lead)
                      </label>
                      <Select
                        className="h-8 text-xs"
                        value={dept.headEmployeeId || ''}
                        onChange={(e) => {
                          const empId = e.target.value;
                          const emp = employees.find((x) => x.id === empId);
                          setDeptConfigs((prev) =>
                            prev.map((item) =>
                              item.id === dept.id
                                ? {
                                    ...item,
                                    headEmployeeId: empId || undefined,
                                    headName: emp?.fullName,
                                    headEmail: emp?.email,
                                    headPhone: emp?.phone,
                                  }
                                : item
                            )
                          );
                        }}
                      >
                        <option value="">Assign Departmental Head...</option>
                        {eligibleHodStaff.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.fullName} ({t.roleTitle})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Teaching Mode
                      </label>
                      <Select
                        className="h-8 text-xs"
                        value={dept.teachingMode || school.defaultTeachingMode || 'hybrid'}
                        onChange={(e) => {
                          const modeVal = e.target.value as 'class_teacher' | 'subject_based' | 'hybrid';
                          setDeptConfigs((prev) =>
                            prev.map((item) =>
                              item.id === dept.id
                                ? { ...item, teachingMode: modeVal }
                                : item
                            )
                          );
                        }}
                      >
                        {TEACHING_MODE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.shortLabel}
                          </option>
                        ))}
                      </Select>
                    </div>
                    {assignedEmp ? (
                      <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                        <UserCheck className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {assignedEmp.email || assignedEmp.phone || assignedEmp.fullName}
                        </span>
                      </div>
                    ) : dept.headName ? (
                      <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                        <UserCheck className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{dept.headName}</span>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Multi-Sheet Class & Subjects Excel Preview */}
          {pendingMultiSheetImport && (
            <Card className="p-6 space-y-4 border-2 border-emerald-600/40 bg-emerald-50/40 dark:bg-emerald-950/20">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-emerald-950 dark:text-emerald-200">
                    Multi-Sheet Class &amp; Subjects Excel Preview ({pendingMultiSheetImport.length} Sheet{pendingMultiSheetImport.length === 1 ? '' : 's'})
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Each worksheet tab represents a Class and its subjects. Confirm department mapping and click Import.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={importingMultiSheet}
                    onClick={() => setPendingMultiSheetImport(null)}
                  >
                    <X className="h-3.5 w-3.5" /> Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={importingMultiSheet}
                    onClick={handleConfirmMultiSheetClassSubjects}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {importingMultiSheet
                      ? 'Importing...'
                      : `Import ${pendingMultiSheetImport.length} Classes & ${pendingMultiSheetImport.reduce((sum, s) => sum + s.subjects.length, 0)} Subjects`}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[380px] overflow-y-auto pr-1">
                {pendingMultiSheetImport.map((sheet, idx) => {
                  const exists = classes.some(
                    (c) => c.name.trim().toLowerCase() === sheet.className.trim().toLowerCase()
                  );
                  return (
                    <div
                      key={`${sheet.sheetName}-${idx}`}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          Sheet: {sheet.className}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            exists
                              ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                          }`}
                        >
                          {exists ? 'Existing Class' : 'New Class'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500">Dept:</span>
                        <Select
                          className="h-7 text-[11px]"
                          value={sheet.department}
                          onChange={(e) =>
                            setPendingMultiSheetImport((prev) =>
                              prev
                                ? prev.map((item, i) =>
                                    i === idx ? { ...item, department: e.target.value } : item
                                  )
                                : prev
                            )
                          }
                        >
                          {deptConfigs.map((d) => (
                            <option key={d.id} value={d.name}>
                              {d.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {sheet.subjects.length} subject{sheet.subjects.length === 1 ? '' : 's'} · Arms: {sheet.arms.join(', ')}
                      </div>
                      <ul className="max-h-28 overflow-y-auto space-y-1 border-t border-slate-100 pt-1.5 dark:border-slate-800">
                        {sheet.subjects.map((sub, sIdx) => (
                          <li key={sIdx} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate">
                              <span className="font-mono text-slate-400 mr-1">{sub.code}</span>
                              {sub.name}
                            </span>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {sub.isCore ? 'Core' : 'Elective'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* 2. Teacher Assignment Approvals Queue (School System Administrator) */}
          <DepartmentTeacherAssignmentsPanel
            mode="admin"
            school={school}
            classes={classes}
            subjects={subjects}
            employees={employees}
            onSchoolUpdated={onSchoolUpdated}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold">Classes, Departments, Arms &amp; Class Teachers</h3>
                  <p className="text-xs text-slate-500">{classes.length} active classes across {deptConfigs.length} departments</p>
                </div>
                <Button size="sm" onClick={() => setShowAddClassPage(true)}>
                  <Plus className="h-3.5 w-3.5" /> New Class
                </Button>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
                {classes.map((c) => {
                  const clsDept = getClassDepartment(c, school, deptConfigs);
                  return (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div>
                        <div className="font-semibold text-sm flex items-center gap-2">
                          <span>{c.name}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {clsDept}
                          </span>
                        </div>
                        <div className="text-slate-500">Arms: {c.arms.join(', ')} · Cap {c.capacity}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          className="h-8 w-36 text-xs"
                          value={clsDept}
                          aria-label={`Department for ${c.name}`}
                          onChange={(e) => handleAssignClassDepartment(c, e.target.value)}
                        >
                          {deptConfigs.map((d) => (
                            <option key={d.id} value={d.name}>
                              {d.name}
                            </option>
                          ))}
                        </Select>
                        <Select
                          className="h-8 w-40 text-xs"
                          value={c.classTeacherId || ''}
                          aria-label={`Class teacher for ${c.name}`}
                          onChange={(e) => handleAssignClassTeacher(c, e.target.value)}
                        >
                          <option value="">Class Teacher: Unassigned</option>
                          {teachingStaff.map((t) => (
                            <option key={t.id} value={t.id}>{t.fullName}</option>
                          ))}
                        </Select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold">Classes &amp; Subjects Multi-Sheet Excel Upload</h3>
                  <p className="text-xs text-slate-500">
                    Upload one Excel file where each sheet tab is a Class containing its subjects
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button type="button" size="sm" onClick={() => setShowAddSubjectPage(true)}>
                    <Plus className="h-3.5 w-3.5" /> Add Subject
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const starterSheets =
                        classes.length > 0
                          ? classes.map((c) => {
                              const clsSubs = subjects.filter((s) => s.classIds?.includes(c.id));
                              return {
                                sheetName: c.name,
                                rows:
                                  clsSubs.length > 0
                                    ? clsSubs.map((s) => ({
                                        Code: s.code,
                                        Subject: s.name,
                                        Department: getClassDepartment(c, school, deptConfigs),
                                        Core: s.isCore ? 'Yes' : 'No',
                                        TeacherEmail: employees.find((e) => e.id === s.teacherId)?.email || '',
                                      }))
                                    : [
                                        {
                                          Code: 'ENG101',
                                          Subject: 'English Language',
                                          Department: getClassDepartment(c, school, deptConfigs),
                                          Core: 'Yes',
                                          TeacherEmail: teachingStaff[0]?.email || '',
                                        },
                                        {
                                          Code: 'MTH101',
                                          Subject: 'Mathematics',
                                          Department: getClassDepartment(c, school, deptConfigs),
                                          Core: 'Yes',
                                          TeacherEmail: '',
                                        },
                                      ],
                              };
                            })
                          : [
                              {
                                sheetName: 'Nursery 1',
                                rows: [
                                  { Code: 'LIT01', Subject: 'Language & Literacy', Department: 'Pre School', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'NUM01', Subject: 'Numeracy', Department: 'Pre School', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'OWOP01', Subject: 'Our World Our People', Department: 'Pre School', Core: 'Yes', TeacherEmail: '' },
                                ],
                              },
                              {
                                sheetName: 'Basic 1',
                                rows: [
                                  { Code: 'ENG101', Subject: 'English Language', Department: 'Lower Primary', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'MTH101', Subject: 'Mathematics', Department: 'Lower Primary', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'SCI101', Subject: 'Science', Department: 'Lower Primary', Core: 'Yes', TeacherEmail: '' },
                                ],
                              },
                              {
                                sheetName: 'Basic 4',
                                rows: [
                                  { Code: 'ENG401', Subject: 'English Language', Department: 'Upper Primary', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'MTH401', Subject: 'Mathematics', Department: 'Upper Primary', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'COMP401', Subject: 'Computing', Department: 'Upper Primary', Core: 'Yes', TeacherEmail: '' },
                                ],
                              },
                              {
                                sheetName: 'JHS 1',
                                rows: [
                                  { Code: 'ENG701', Subject: 'English Language', Department: 'Junior High', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'MTH701', Subject: 'Core Mathematics', Department: 'Junior High', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'SCI701', Subject: 'Integrated Science', Department: 'Junior High', Core: 'Yes', TeacherEmail: '' },
                                  { Code: 'SOC701', Subject: 'Social Studies', Department: 'Junior High', Core: 'Yes', TeacherEmail: '' },
                                ],
                              },
                            ];
                      exportMultiSheetExcel(
                        starterSheets,
                        `${school.schoolCode}_Classes_Subjects_Workbook.xlsx`
                      );
                    }}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" /> Multi-Sheet Template
                  </Button>
                  <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-800 bg-emerald-900 px-3 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer whitespace-nowrap">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Class &amp; Subjects Excel</span>
                    <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportSubjectsExcel} />
                  </label>
                  {subjects.length > 0 && classes.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const sheetsByClass = classes.map((c) => {
                          const clsSubjects = subjects.filter(
                            (s) => !s.classIds || s.classIds.length === 0 || s.classIds.includes(c.id)
                          );
                          return {
                            sheetName: c.name,
                            rows: clsSubjects.map((s) => ({
                              Code: s.code,
                              Subject: s.name,
                              Department: getClassDepartment(c, school, deptConfigs),
                              Core: s.isCore ? 'Yes' : 'No',
                              Teacher: employees.find((e) => e.id === s.teacherId)?.fullName || '',
                              TeacherEmail: employees.find((e) => e.id === s.teacherId)?.email || '',
                            })),
                          };
                        });
                        exportMultiSheetExcel(
                          sheetsByClass,
                          `${school.schoolCode}_Classes_And_Subjects.xlsx`
                        );
                      }}
                    >
                      <FileDown className="h-3.5 w-3.5" /> Export Multi-Sheet
                    </Button>
                  )}
                </div>
              </div>

              {subjects.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                  No subjects loaded yet. Download the <strong>Multi-Sheet Template</strong> above (one sheet per Class), populate each class&apos;s subjects inside its sheet, and click <strong>Upload Class &amp; Subjects Excel</strong>.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                  {subjects.map((s) => {
                    const mappedTeacherIds = s.classTeacherMap ? Object.values(s.classTeacherMap) : [];
                    const assignedTeacherNames = Array.from(
                      new Set([...(s.teacherIds || []), ...(s.teacherId ? [s.teacherId] : []), ...mappedTeacherIds])
                    )
                      .map((tid) => employees.find((e) => e.id === tid)?.fullName)
                      .filter(Boolean);
                    const assignedClassNames = (s.classIds || [])
                      .map((cid) => classes.find((c) => c.id === cid)?.name)
                      .filter(Boolean);
                    const subColor = getSubjectColor(s.id || s.name, s.color);
                    const mappedCount = s.classTeacherMap ? Object.keys(s.classTeacherMap).length : 0;

                    return (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className="mt-1 h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: subColor.swatch }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-sm">
                              <span className="font-mono text-xs text-slate-500 mr-2">{s.code}</span>
                              {s.name}
                            </div>
                            <div className="text-slate-500">
                              {s.department} · Teachers: {assignedTeacherNames.length ? assignedTeacherNames.join(', ') : 'Unassigned'} · Classes: {assignedClassNames.length ? assignedClassNames.join(', ') : 'All Classes'}
                              {mappedCount > 0 ? ` · ${mappedCount} per-class map${mappedCount === 1 ? '' : 's'}` : ''}
                            </div>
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
                            setEditSubClassTeacherMap(s.classTeacherMap ? { ...s.classTeacherMap } : {});
                            setEditSubColor(s.color || '');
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
          </div>
        </div>
      )}

      {subTab === 'timetable' && (
        <DepartmentTimetableWorkspace
          school={school}
          classes={classes}
          subjects={subjects}
          timetables={timetables}
          employees={employees}
          canEditAllDepartments={true}
          onSlotSaved={onTimetableSlotSaved}
          onSlotDeleted={onTimetableSlotDeleted}
          onSchoolUpdated={onSchoolUpdated}
        />
      )}

      {subTab === 'books' && (
        <div className="space-y-5">
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  <span>School Required Book List (Visible to Parents &amp; Students)</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Publish required textbooks, workbooks, and reading titles per class so parents can prepare materials for their wards.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  className="w-44 h-8 text-xs"
                  value={bookClassFilter}
                  onChange={(e) => setBookClassFilter(e.target.value)}
                >
                  <option value="all">All Classes ({bookList.length})</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
                <Button size="sm" onClick={() => setShowAddBookPage(true)}>
                  <Plus className="h-3.5 w-3.5" /> Add Required Book
                </Button>
              </div>
            </div>

            {bookList.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                No required books published yet. Add required textbooks above to display them on the Parent &amp; Student portals.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Title &amp; Author</th>
                      <th className="py-2 pr-3">Class</th>
                      <th className="py-2 pr-3">Subject</th>
                      <th className="py-2 pr-3">Requirement</th>
                      <th className="py-2 pr-3">Est. Price</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {bookList
                      .filter((b) => bookClassFilter === 'all' || !b.classId || b.classId === bookClassFilter)
                      .map((b) => (
                        <tr key={b.id}>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-slate-900 dark:text-white">{b.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {[b.author, b.isbn, b.notes].filter(Boolean).join(' · ') || 'Standard edition'}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">{b.className || classes.find((c) => c.id === b.classId)?.name || 'All Classes'}</td>
                          <td className="py-2.5 pr-3">{b.subjectName || subjects.find((s) => s.id === b.subjectId)?.name || 'General'}</td>
                          <td className="py-2.5 pr-3">
                            <span className={`font-semibold ${b.compulsory ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                              {b.compulsory ? 'Compulsory' : 'Recommended'}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums">
                            {typeof b.estimatedPrice === 'number' && b.estimatedPrice > 0
                              ? `${school.currency} ${b.estimatedPrice.toFixed(2)}`
                              : '—'}
                          </td>
                          <td className="py-2.5 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={savingBookList}
                              onClick={() => handleRemoveRequiredBook(b.id)}
                              className="text-rose-600 hover:text-rose-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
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
          <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <h3 className="text-sm font-semibold">Examination Session &amp; Approval Gate</h3>
                <p className="text-xs text-slate-500">
                  {activeExam
                    ? `${activeExam.title} · ${activeExam.startDate} to ${activeExam.endDate}`
                    : 'Create an examination session to begin recording student scores.'}
                </p>
              </div>
              <Button size="sm" onClick={() => setShowCreateExamPage(true)}>
                <Plus className="h-3.5 w-3.5" /> New Examination Session
              </Button>
            </div>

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
                {canBroadcastSms && (activeExam.status === 'published' || activeExam.status === 'locked') && (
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
            <div className="flex flex-wrap gap-2">
              {showColorConfig && (
                <Button
                  size="sm"
                  variant={showColorEditor ? 'primary' : 'outline'}
                  onClick={() => setShowColorEditor((prev) => !prev)}
                >
                  <Palette className="h-3.5 w-3.5" /> Report Card Colors
                </Button>
              )}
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

          {showColorConfig && showColorEditor && (
            <ReportCardThemeEditor
              school={school}
              actorUid={actorUid}
              actorEmail={actorEmail}
              onSaved={(msg) => setNotice(msg)}
            />
          )}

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
                  const attSummary = computeStudentAttendanceSummary(attendance, row.student.id);
                  const clsObj = classes.find((c) => c.id === row.student.classId);
                  const clsName = clsObj?.name || 'Class';
                  const homeroomTeacher = employees.find(
                    (e) => e.id === clsObj?.classTeacherId || clsObj?.classTeacherIds?.includes(e.id)
                  )?.fullName;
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
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!activeExam}
                          onClick={() =>
                            activeExam &&
                            setPreviewReportData({
                              student: row.student,
                              className: clsName,
                              exam: activeExam,
                              academicYearName: academicYears[0]?.name || '2026/2027',
                              termName: terms[0]?.name || 'Term 1',
                              marks: row.marks,
                              attendanceSummary: attSummary,
                              teacherName: homeroomTeacher,
                              positionText: `${idx + 1} of ${broadsheetRows.length}`,
                            })
                          }
                        >
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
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
                              attendanceSummary: attSummary,
                              teacherName: homeroomTeacher,
                              positionText: `${idx + 1} of ${broadsheetRows.length}`,
                              feeStructures,
                              invoices,
                              payments,
                              classes,
                              currentTermId: activeExam.termId || terms[0]?.id || school.activeTermId,
                              currentAcademicYearId:
                                activeExam.academicYearId ||
                                academicYears[0]?.id ||
                                school.activeAcademicYearId,
                            })
                          }
                        >
                          <FileDown className="h-3.5 w-3.5" /> PDF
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

      {previewReportData && (
        <ReportCardPreviewModal
          open={Boolean(previewReportData)}
          onClose={() => setPreviewReportData(null)}
          school={school}
          student={previewReportData.student}
          className={previewReportData.className}
          exam={previewReportData.exam}
          academicYearName={previewReportData.academicYearName}
          termName={previewReportData.termName}
          marks={previewReportData.marks}
          subjects={subjects}
          attendanceSummary={previewReportData.attendanceSummary}
          teacherName={previewReportData.teacherName}
          positionText={previewReportData.positionText}
          feeStructures={feeStructures}
          invoices={invoices}
          payments={payments}
          classes={classes}
          currentTermId={previewReportData.exam.termId || terms[0]?.id || school.activeTermId}
          currentAcademicYearId={
            previewReportData.exam.academicYearId ||
            academicYears[0]?.id ||
            school.activeAcademicYearId
          }
        />
      )}

      <SmsTopUpModal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        school={school}
        triggerReason={topUpReason}
        onSuccess={(newCredits, newLimit) => {
          setTopUpReason('');
          setNotice(`SMS package credited! New balance: ${newCredits} / ${newLimit} credits.`);
        }}
      />
    </div>
  );
};
