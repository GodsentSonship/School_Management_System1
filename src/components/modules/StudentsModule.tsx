import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarCheck,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileDown,
  FileSpreadsheet,
  IdCard,
  Loader2,
  Mail,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AttendanceRecord, ClassRoom, Exam, Guardian, School, Student, StudentMark, Subject } from '../../types/edugap';
import {
  createOrUpdateParentInviteOnStudentAdmission,
  createTenantRecord,
  logAuditEvent,
  registerStudentForReopening,
  resetSchoolReopeningRegistrations,
  saveSchoolReopeningSettings,
  updateTenantRecord,
} from '../../services/edugapService';
import {
  exportMultiSheetExcel,
  exportToExcel,
  formatDate,
  generateId,
  getInitials,
  parseExcelWorkbook,
  readAndCompressImageFile,
} from '../../lib/utils';
import {
  getEffectiveSchoolDepartments,
  parseMultiSheetStudentRoster,
  type ParsedStudentSheetGroup,
} from '../../lib/departmentUtils';
import { downloadAdmissionLetterPdf, downloadReportCardPdf } from '../../lib/pdfService';
import { deriveAcademicYearLabel, downloadStudentRegisterPdf } from '../../lib/studentRegisterPdf';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';
import { ReportCardPreviewModal } from '../modals/ReportCardPreviewModal';
import { StudentIdCardModal } from '../modals/StudentIdCardModal';
import type { AcademicYear, FeeStructure, Invoice, PaymentRecord, Term } from '../../types/edugap';

interface StudentsModuleProps {
  school: School;
  students: Student[];
  classes: ClassRoom[];
  guardians: Guardian[];
  exams?: Exam[];
  marks?: StudentMark[];
  subjects?: Subject[];
  attendance?: AttendanceRecord[];
  academicYears?: AcademicYear[];
  terms?: Term[];
  feeStructures?: FeeStructure[];
  invoices?: Invoice[];
  payments?: PaymentRecord[];
  actorUid: string;
  actorEmail: string;
  readOnly?: boolean;
  onSchoolUpdated?: (school: School) => void;
  onStudentUpdated?: (student: Student) => void;
}

export const StudentsModule: React.FC<StudentsModuleProps> = ({
  school,
  students,
  classes,
  guardians,
  exams = [],
  marks = [],
  subjects = [],
  attendance = [],
  academicYears = [],
  terms = [],
  feeStructures = [],
  invoices = [],
  payments = [],
  actorUid,
  actorEmail,
  readOnly = false,
  onSchoolUpdated,
  onStudentUpdated,
}) => {
  const [studentViewTab, setStudentViewTab] = useState<'registry' | 'reopening'>('registry');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [registerPdfModalOpen, setRegisterPdfModalOpen] = useState(false);
  const [regPdfClassId, setRegPdfClassId] = useState<string>('all');
  const [regPdfStatus, setRegPdfStatus] = useState<string>('active');
  const [regPdfAcademicYear, setRegPdfAcademicYear] = useState<string>(() => deriveAcademicYearLabel(academicYears));
  const [regPdfIncludeOverview, setRegPdfIncludeOverview] = useState(true);
  const [regPdfBusy, setRegPdfBusy] = useState(false);
  const [regPdfProgress, setRegPdfProgress] = useState('');
  const [reopeningDate, setReopeningDate] = useState(school.reopeningDate || '');
  const [reopeningDeadline, setReopeningDeadline] = useState(
    school.reopeningRegistrationDeadline || ''
  );
  const [reopeningTermLabel, setReopeningTermLabel] = useState(school.reopeningTermLabel || '');
  const [reopeningEnabled, setReopeningEnabled] = useState<boolean>(
    school.reopeningRegistrationEnabled ?? true
  );
  const [savingReopening, setSavingReopening] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [resettingReopening, setResettingReopening] = useState(false);
  const [reopeningSearch, setReopeningSearch] = useState('');
  const [reopeningStatusFilter, setReopeningStatusFilter] = useState<'all' | 'registered' | 'pending'>('all');
  const [updatingStuReturnId, setUpdatingStuReturnId] = useState<string | null>(null);

  useEffect(() => {
    setReopeningDate(school.reopeningDate || '');
    setReopeningDeadline(school.reopeningRegistrationDeadline || '');
    setReopeningTermLabel(school.reopeningTermLabel || '');
    setReopeningEnabled(school.reopeningRegistrationEnabled ?? true);
  }, [
    school.id,
    school.reopeningDate,
    school.reopeningRegistrationDeadline,
    school.reopeningTermLabel,
    school.reopeningRegistrationEnabled,
  ]);
  const [showAdmissionPage, setShowAdmissionPage] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [idCardStudent, setIdCardStudent] = useState<Student | null>(null);
  const [showReportPreview, setShowReportPreview] = useState(false);
  const [promoteTargetClass, setPromoteTargetClass] = useState('');
  const [notice, setNotice] = useState('');
  const [pendingStudentWorkbookImport, setPendingStudentWorkbookImport] = useState<ParsedStudentSheetGroup[] | null>(null);
  const [importingStudentWorkbook, setImportingStudentWorkbook] = useState(false);
  const deptConfigs = useMemo(() => getEffectiveSchoolDepartments(school, classes), [school, classes]);
  const [latestParentInvite, setLatestParentInvite] = useState<{
    studentName: string;
    guardianPhone: string;
    signupUrl: string;
    smsStatus: string;
    emailStatus?: string;
    alreadyActiveParent: boolean;
    results?: {
      fullName: string;
      relationship: string;
      phone: string;
      email?: string;
      inviteId: string;
      signupUrl: string;
      activationCode?: string;
      alreadyActiveParent: boolean;
      smsStatus: string;
      smsError?: string;
      emailStatus?: string;
      emailError?: string;
    }[];
  } | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const curYr = new Date().getFullYear();
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '2012-01-15',
    gender: 'Male' as 'Male' | 'Female',
    nationality: 'Ghanaian',
    address: '',
    previousSchool: '',
    admissionDate: new Date().toISOString().slice(0, 10),
    admissionAcademicYear: `${curYr}/${curYr + 1}`,
    classId: classes[0]?.id || '',
    classArm: classes[0]?.arms[0] || 'A',
    boardingStatus: 'Day' as 'Day' | 'Boarding',
    studentCategory: 'Regular' as 'Regular' | 'Scholarship' | 'Staff Child',
    photoUrl: '',
    fatherName: '',
    fatherPhone: '',
    fatherEmail: '',
    motherName: '',
    motherPhone: '',
    motherEmail: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    guardianRelationship: 'Guardian',
    extraGuardians: [] as { fullName: string; relationship: string; phone: string; email: string }[],
    emergencyContactName: '',
    emergencyContactPhone: '',
    medicalNotes: '',
  });

  const filtered = useMemo(() => {
    return students.filter((s) => {
      const q = search.toLowerCase();
      const matchesQuery =
        !q ||
        `${s.firstName} ${s.lastName}`.toLowerCase().includes(q) ||
        s.studentIdCode.toLowerCase().includes(q) ||
        s.guardianPhone.toLowerCase().includes(q);
      const matchesClass = classFilter === 'all' || s.classId === classFilter;
      const matchesStatus = statusFilter === 'all' || s.status === statusFilter;
      return matchesQuery && matchesClass && matchesStatus;
    });
  }, [students, search, classFilter, statusFilter]);

  const classMap = useMemo(() => {
    const m = new Map<string, ClassRoom>();
    classes.forEach((c) => m.set(c.id, c));
    return m;
  }, [classes]);

  const activeStudents = useMemo(() => students.filter((s) => s.status === 'active'), [students]);
  const registeredReopeningCount = useMemo(
    () => activeStudents.filter((s) => Boolean(s.reopeningRegistration?.registeredAt)).length,
    [activeStudents]
  );
  const pendingReopeningCount = activeStudents.length - registeredReopeningCount;

  const filteredReopeningStudents = useMemo(() => {
    const q = reopeningSearch.trim().toLowerCase();
    return activeStudents.filter((s) => {
      const matchesQuery =
        !q ||
        `${s.firstName} ${s.lastName}`.toLowerCase().includes(q) ||
        s.studentIdCode.toLowerCase().includes(q) ||
        (classMap.get(s.classId)?.name || '').toLowerCase().includes(q);
      const isReg = Boolean(s.reopeningRegistration?.registeredAt);
      const matchesState =
        reopeningStatusFilter === 'all' ||
        (reopeningStatusFilter === 'registered' && isReg) ||
        (reopeningStatusFilter === 'pending' && !isReg);
      return matchesQuery && matchesState;
    });
  }, [activeStudents, reopeningSearch, reopeningStatusFilter, classMap]);

  const todayIsoUtc = new Date().toISOString().slice(0, 10);
  const effectiveDeadline = school.reopeningRegistrationDeadline || '';
  const isDeadlinePassed = Boolean(effectiveDeadline && todayIsoUtc > effectiveDeadline);
  const reopeningWindowLabel =
    school.reopeningRegistrationEnabled === false
      ? 'Closed by Admin'
      : isDeadlinePassed
        ? 'Deadline Passed'
        : 'Open';

  const handleNewStudentPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const dataUrl = await readAndCompressImageFile(file, { maxSize: 320, quality: 0.84 });
      setForm((prev) => ({ ...prev, photoUrl: dataUrl }));
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSelectedStudentPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedStudent) return;
    setUploadingPhoto(true);
    try {
      const dataUrl = await readAndCompressImageFile(file, { maxSize: 320, quality: 0.84 });
      await updateTenantRecord(school.id, 'students', selectedStudent.id, { photoUrl: dataUrl });
      await logAuditEvent(
        school.id,
        actorUid,
        actorEmail,
        'STUDENT_PHOTO_UPDATED',
        'students',
        selectedStudent.id,
        `Updated passport photo for ${selectedStudent.firstName} ${selectedStudent.lastName}`
      );
      setSelectedStudent({ ...selectedStudent, photoUrl: dataUrl });
      setNotice(`Updated photo for ${selectedStudent.firstName} ${selectedStudent.lastName}.`);
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleRemoveSelectedStudentPhoto = async () => {
    if (!selectedStudent) return;
    await updateTenantRecord(school.id, 'students', selectedStudent.id, { photoUrl: '' });
    setSelectedStudent({ ...selectedStudent, photoUrl: '' });
    setNotice(`Removed photo for ${selectedStudent.firstName} ${selectedStudent.lastName}.`);
  };

  const handleRegisterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim()) return;

    const parentsList: { fullName: string; relationship: string; phone: string; email?: string }[] = [];
    if (form.fatherName.trim() && (form.fatherPhone.trim() || form.fatherEmail.trim())) {
      parentsList.push({
        fullName: form.fatherName.trim(),
        relationship: 'Father',
        phone: form.fatherPhone.trim(),
        email: form.fatherEmail.trim() || undefined,
      });
    }
    if (form.motherName.trim() && (form.motherPhone.trim() || form.motherEmail.trim())) {
      parentsList.push({
        fullName: form.motherName.trim(),
        relationship: 'Mother',
        phone: form.motherPhone.trim(),
        email: form.motherEmail.trim() || undefined,
      });
    }
    if (form.guardianName.trim() && (form.guardianPhone.trim() || form.guardianEmail.trim())) {
      parentsList.push({
        fullName: form.guardianName.trim(),
        relationship: form.guardianRelationship || 'Guardian',
        phone: form.guardianPhone.trim(),
        email: form.guardianEmail.trim() || undefined,
      });
    }
    form.extraGuardians.forEach((eg) => {
      if (eg.fullName.trim() && (eg.phone.trim() || eg.email.trim())) {
        parentsList.push({
          fullName: eg.fullName.trim(),
          relationship: eg.relationship || 'Guardian',
          phone: eg.phone.trim(),
          email: eg.email.trim() || undefined,
        });
      }
    });

    const primaryParent = parentsList[0] || {
      fullName: form.guardianName.trim() || form.fatherName.trim() || form.motherName.trim(),
      relationship: form.guardianRelationship || 'Parent',
      phone: form.guardianPhone.trim() || form.fatherPhone.trim() || form.motherPhone.trim(),
      email: form.guardianEmail.trim() || form.fatherEmail.trim() || form.motherEmail.trim(),
    };
    if (!primaryParent.fullName || !primaryParent.phone) return;

    const stuId = generateId('stu');
    const studentIdCode = `${school.schoolCode}-${String(students.length + 1).padStart(3, '0')}`;
    const cls = classMap.get(form.classId) || classes[0];

    await createTenantRecord(
      school.id,
      'students',
      {
        studentIdCode,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        nationality: form.nationality,
        address: form.address.trim() || school.town,
        previousSchool: form.previousSchool.trim(),
        admissionDate: form.admissionDate,
        admissionAcademicYear: form.admissionAcademicYear,
        classId: cls?.id || form.classId,
        classArm: form.classArm || 'A',
        boardingStatus: form.boardingStatus,
        studentCategory: form.studentCategory,
        status: 'active',
        ...(form.photoUrl ? { photoUrl: form.photoUrl } : {}),
        guardianName: primaryParent.fullName,
        guardianPhone: primaryParent.phone,
        guardianEmail: primaryParent.email || '',
        guardianRelationship: primaryParent.relationship,
        ...(form.fatherName.trim() ? { fatherName: form.fatherName.trim() } : {}),
        ...(form.fatherPhone.trim() ? { fatherPhone: form.fatherPhone.trim() } : {}),
        ...(form.fatherEmail.trim() ? { fatherEmail: form.fatherEmail.trim() } : {}),
        ...(form.motherName.trim() ? { motherName: form.motherName.trim() } : {}),
        ...(form.motherPhone.trim() ? { motherPhone: form.motherPhone.trim() } : {}),
        ...(form.motherEmail.trim() ? { motherEmail: form.motherEmail.trim() } : {}),
        ...(form.extraGuardians.length > 0 ? { extraGuardians: form.extraGuardians } : {}),
        emergencyContactName: form.emergencyContactName.trim() || primaryParent.fullName,
        emergencyContactPhone: form.emergencyContactPhone.trim() || primaryParent.phone,
        medicalNotes: form.medicalNotes.trim(),
        academicHistory: [
          {
            academicYear: form.admissionAcademicYear || 'Current',
            className: cls?.name || 'Assigned Class',
            outcome: 'Admitted',
          },
        ],
      },
      stuId
    );

    // Link or create guardian record(s) automatically (deduplicated by phone)
    const handledPhones = new Set<string>();
    for (const p of parentsList) {
      const cleanPhoneKey = p.phone.replace(/\s/g, '');
      if (!cleanPhoneKey || handledPhones.has(cleanPhoneKey)) continue;
      handledPhones.add(cleanPhoneKey);
      const existingGuardian = guardians.find((g) => g.phone.replace(/\s/g, '') === cleanPhoneKey);
      if (existingGuardian) {
        await updateTenantRecord(school.id, 'guardians', existingGuardian.id, {
          studentIds: Array.from(new Set([...existingGuardian.studentIds, stuId])),
        });
      } else {
        await createTenantRecord(school.id, 'guardians', {
          fullName: p.fullName,
          relationship: p.relationship,
          phone: p.phone,
          email: p.email || '',
          address: form.address.trim() || school.town,
          studentIds: [stuId],
        });
      }
    }

    await logAuditEvent(
      school.id,
      actorUid,
      actorEmail,
      'STUDENT_ADMITTED',
      'students',
      stuId,
      `Admitted ${form.firstName} ${form.lastName} (${studentIdCode})`
    );

    const studentFullName = `${form.firstName.trim()} ${form.lastName.trim()}`;
    let inviteSummary = '';
    if (parentsList.length > 0) {
      try {
        const inviteRes = await createOrUpdateParentInviteOnStudentAdmission({
          school,
          studentId: stuId,
          studentFullName,
          className: cls?.name || 'Assigned Class',
          guardianName: primaryParent.fullName,
          guardianPhone: primaryParent.phone,
          guardianEmail: primaryParent.email || undefined,
          parents: parentsList,
          createdByUid: actorUid,
        });
        setLatestParentInvite({
          studentName: studentFullName,
          guardianPhone: primaryParent.phone,
          signupUrl: inviteRes.signupUrl,
          smsStatus: inviteRes.smsStatus,
          emailStatus: inviteRes.emailStatus,
          alreadyActiveParent: inviteRes.alreadyActiveParent,
          results: inviteRes.results,
        });
        const deliveredCount = (inviteRes.results || []).filter((r) => r.smsStatus === 'delivered').length;
        const emailSentCount = (inviteRes.results || []).filter((r) => r.emailStatus === 'sent').length;
        inviteSummary = ` Parent Portal link(s) ready — SMS delivered: ${deliveredCount}, Email sent: ${emailSentCount}.`;
      } catch (err) {
        console.warn('Parent auto-invite error:', err);
      }
    }

    setShowAdmissionPage(false);
    setNotice(`Registered ${studentFullName} (${studentIdCode}).${inviteSummary}`);
    setForm({
      ...form,
      firstName: '',
      lastName: '',
      address: '',
      previousSchool: '',
      photoUrl: '',
      fatherName: '',
      fatherPhone: '',
      fatherEmail: '',
      motherName: '',
      motherPhone: '',
      motherEmail: '',
      guardianName: '',
      guardianPhone: '',
      guardianEmail: '',
      extraGuardians: [],
      emergencyContactName: '',
      emergencyContactPhone: '',
      medicalNotes: '',
    });
  };

  const handleBulkImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const sheets = await parseExcelWorkbook(file);
      const groups = parseMultiSheetStudentRoster(
        sheets,
        classes,
        school.town || 'Accra',
        school.schoolType
      );
      if (groups.length === 0) {
        setNotice(
          'No valid student records found. Save each class as its own sheet tab (e.g. Nursery 1, Basic 1, JHS 1) with student details inside the cells.'
        );
      } else {
        const totalStudents = groups.reduce((sum, g) => sum + g.students.length, 0);
        setPendingStudentWorkbookImport(groups);
        setStudentViewTab('registry');
        setNotice(
          `Parsed ${totalStudents} student${totalStudents === 1 ? '' : 's'} across ${groups.length} class sheet${groups.length === 1 ? '' : 's'} from "${file.name}". Review the preview below and confirm import.`
        );
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to parse student Excel workbook.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmStudentWorkbookImport = async () => {
    if (!pendingStudentWorkbookImport || pendingStudentWorkbookImport.length === 0) return;
    setImportingStudentWorkbook(true);
    try {
      const workingClasses = [...classes];
      let classesCreated = 0;
      let studentsCreated = 0;
      let seq = students.length;

      for (const group of pendingStudentWorkbookImport) {
        const cleanName = group.className.trim();
        const compactName = cleanName.toLowerCase().replace(/\s+/g, '');
        let targetClass =
          (group.matchedClassId ? workingClasses.find((c) => c.id === group.matchedClassId) : undefined) ||
          workingClasses.find(
            (c) =>
              c.name.trim().toLowerCase() === cleanName.toLowerCase() ||
              c.name.trim().toLowerCase().replace(/\s+/g, '') === compactName
          );

        const uniqueArms = Array.from(
          new Set(group.students.map((s) => s.classArm.trim()).filter(Boolean))
        );

        if (!targetClass) {
          const newClassId = await createTenantRecord(school.id, 'classes', {
            name: cleanName,
            department: group.department,
            levelOrder: workingClasses.length + 1,
            arms: uniqueArms.length > 0 ? uniqueArms : ['A'],
            capacity: Math.max(40, group.students.length + 5),
          });
          targetClass = {
            id: newClassId,
            schoolId: school.id,
            name: cleanName,
            department: group.department,
            levelOrder: workingClasses.length + 1,
            arms: uniqueArms.length > 0 ? uniqueArms : ['A'],
            capacity: Math.max(40, group.students.length + 5),
          };
          workingClasses.push(targetClass);
          classesCreated += 1;
        } else {
          const mergedArms = Array.from(new Set([...(targetClass.arms || ['A']), ...uniqueArms]));
          const armsChanged = mergedArms.length !== (targetClass.arms || []).length;
          const deptNeedsUpdate = !targetClass.department && Boolean(group.department);
          if (armsChanged || deptNeedsUpdate) {
            await updateTenantRecord(school.id, 'classes', targetClass.id, {
              ...(armsChanged ? { arms: mergedArms } : {}),
              ...(deptNeedsUpdate ? { department: group.department } : {}),
            });
            targetClass.arms = mergedArms;
            if (deptNeedsUpdate) targetClass.department = group.department;
          }
        }

        const admissionToday = new Date().toISOString().slice(0, 10);
        for (const row of group.students) {
          seq += 1;
          const stuId = generateId('stu');
          const code =
            row.studentIdCode ||
            `${school.schoolCode}-${String(seq).padStart(3, '0')}`;
          await createTenantRecord(
            school.id,
            'students',
            {
              studentIdCode: code,
              firstName: row.firstName,
              lastName: row.lastName,
              ...(row.otherNames ? { otherNames: row.otherNames } : {}),
              dateOfBirth: row.dateOfBirth,
              gender: row.gender,
              nationality: row.nationality,
              address: row.address,
              admissionDate: admissionToday,
              classId: targetClass.id,
              classArm: row.classArm || targetClass.arms?.[0] || 'A',
              boardingStatus: row.boardingStatus,
              studentCategory: 'Regular',
              status: 'active',
              guardianName: row.guardianName,
              guardianPhone: row.guardianPhone,
              ...(row.guardianEmail ? { guardianEmail: row.guardianEmail } : {}),
              guardianRelationship: row.guardianRelationship,
              emergencyContactName: row.guardianName,
              emergencyContactPhone: row.guardianPhone,
              academicHistory: [
                {
                  academicYear: 'Current',
                  className: targetClass.name,
                  outcome: 'Multi-Sheet Excel Import',
                },
              ],
            },
            stuId
          );
          studentsCreated += 1;
        }
      }

      await logAuditEvent(
        school.id,
        actorUid,
        actorEmail,
        'STUDENTS_MULTI_SHEET_IMPORTED',
        'students',
        school.id,
        `Imported ${studentsCreated} students across ${pendingStudentWorkbookImport.length} class sheet(s)${
          classesCreated > 0 ? ` (${classesCreated} new classes created)` : ''
        }`
      );

      setPendingStudentWorkbookImport(null);
      setNotice(
        `Imported ${studentsCreated} student${studentsCreated === 1 ? '' : 's'} across ${
          pendingStudentWorkbookImport.length
        } class sheet${pendingStudentWorkbookImport.length === 1 ? '' : 's'}${
          classesCreated > 0 ? ` (${classesCreated} new class${classesCreated === 1 ? '' : 'es'} created)` : ''
        }.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to import student workbook.');
    } finally {
      setImportingStudentWorkbook(false);
    }
  };

  const handleDownloadStudentMultiSheetTemplate = () => {
    const targetNames =
      classes.length > 0
        ? classes.map((c) => c.name)
        : ['Nursery 1', 'Basic 1', 'Basic 4', 'JHS 1'];
    const sheets = targetNames.map((clsName, idx) => ({
      sheetName: clsName,
      rows: [
        {
          StudentID: `${school.schoolCode}-${String(idx * 10 + 1).padStart(3, '0')}`,
          FullName: 'Ama Mensah',
          Gender: 'Female',
          DOB: '2016-04-12',
          Arm: 'A',
          Boarding: 'Day',
          GuardianName: 'Kwame Mensah',
          GuardianPhone: '0241234567',
          GuardianEmail: 'parent@example.com',
          Address: school.town || 'Accra',
        },
        {
          StudentID: `${school.schoolCode}-${String(idx * 10 + 2).padStart(3, '0')}`,
          FullName: 'Kofi Boateng',
          Gender: 'Male',
          DOB: '2016-08-22',
          Arm: 'A',
          Boarding: 'Day',
          GuardianName: 'Akua Boateng',
          GuardianPhone: '0209876543',
          GuardianEmail: '',
          Address: school.town || 'Accra',
        },
      ],
    }));
    exportMultiSheetExcel(sheets, `${school.schoolCode}_Class_Student_List_Template.xlsx`);
  };

  const handleExportStudentsByClassSheet = () => {
    if (filtered.length === 0) {
      setNotice('No student records match the current filter to export.');
      return;
    }
    const grouped = new Map<string, Record<string, unknown>[]>();
    filtered.forEach((s) => {
      const clsName = classMap.get(s.classId)?.name || 'Unassigned';
      const list = grouped.get(clsName) || [];
      list.push({
        StudentID: s.studentIdCode,
        FullName: `${s.firstName} ${s.otherNames ? `${s.otherNames} ` : ''}${s.lastName}`.trim(),
        FirstName: s.firstName,
        LastName: s.lastName,
        Gender: s.gender,
        DOB: s.dateOfBirth,
        Arm: s.classArm,
        Boarding: s.boardingStatus,
        Status: s.status,
        GuardianName: s.guardianName,
        GuardianPhone: s.guardianPhone,
        GuardianEmail: s.guardianEmail || '',
        Address: s.address,
      });
      grouped.set(clsName, list);
    });
    const sheets = Array.from(grouped.entries()).map(([sheetName, rows]) => ({
      sheetName,
      rows,
    }));
    exportMultiSheetExcel(sheets, `${school.schoolCode}_Students_By_Class.xlsx`);
  };

  const handleLifecycleAction = async (
    student: Student,
    newStatus: Student['status'],
    newClassId?: string
  ) => {
    const targetCls = newClassId ? classMap.get(newClassId) : classMap.get(student.classId);
    const outcome =
      newClassId && newClassId !== student.classId
        ? `Promoted to ${targetCls?.name || 'Next Class'}`
        : `Status changed to ${newStatus}`;

    await updateTenantRecord(school.id, 'students', student.id, {
      status: newStatus,
      classId: newClassId || student.classId,
      academicHistory: [
        ...(student.academicHistory || []),
        {
          academicYear: new Date().getFullYear().toString(),
          className: targetCls?.name || 'Current',
          outcome,
        },
      ],
    });
    await logAuditEvent(
      school.id,
      actorUid,
      actorEmail,
      'STUDENT_LIFECYCLE_UPDATE',
      'students',
      student.id,
      `${student.studentIdCode}: ${outcome}`
    );
    setNotice(`${student.firstName} ${student.lastName}: ${outcome}.`);
    setSelectedStudent(null);
  };

  if (showAdmissionPage) {
    const previewStudentIdCode = `${school.schoolCode}-${String(students.length + 1).padStart(3, '0')}`;
    const hasFatherOrMother =
      Boolean(form.fatherName.trim() && (form.fatherPhone.trim() || form.fatherEmail.trim())) ||
      Boolean(form.motherName.trim() && (form.motherPhone.trim() || form.motherEmail.trim()));

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setShowAdmissionPage(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Student Directory
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              Student Admission &amp; Enrollment Form
            </h2>
            <p className="text-xs text-slate-500">
              Complete all sections below to issue a permanent student identity ({previewStudentIdCode}), assign class placement, and provision Parent Portal access.
            </p>
          </div>
          <div className="text-left sm:text-right">
            <div className="text-[11px] text-slate-500">Assigned Student ID</div>
            <div className="font-mono text-sm font-bold text-emerald-900 dark:text-emerald-300 tabular-nums">
              {previewStudentIdCode}
            </div>
          </div>
        </div>

        <form onSubmit={handleRegisterStudent} className="space-y-6 max-w-5xl">
          {/* 01. Student Identity & Photograph */}
          <Card className="p-6 space-y-5">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Student Identity &amp; Passport Photograph</h3>
              <p className="text-xs text-slate-500">
                Legal name, demographic details, previous school history, and official ID card photograph.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              {form.photoUrl ? (
                <img
                  src={form.photoUrl}
                  alt="Student preview"
                  referrerPolicy="no-referrer"
                  className="h-24 w-24 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              ) : (
                <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-sm font-bold text-slate-400 dark:border-slate-700 dark:bg-slate-900">
                  {form.firstName || form.lastName ? getInitials(`${form.firstName} ${form.lastName}`) : 'PHOTO'}
                </div>
              )}
              <div className="flex-1 min-w-0 w-full sm:min-w-[220px] space-y-1.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Official Student Passport Photo</p>
                <p className="text-xs text-slate-500 max-w-xl">
                  Used on the Front &amp; Back printable Student ID Card, Terminal Report Card, Admission Letter, and Attendance Roster.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                    <Camera className="h-3.5 w-3.5" />
                    <span>{uploadingPhoto ? 'Processing Photo...' : form.photoUrl ? 'Change Passport Photo' : 'Upload Passport Photo'}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={handleNewStudentPhoto} />
                  </label>
                  {form.photoUrl && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setForm({ ...form, photoUrl: '' })}>
                      <Trash2 className="h-3.5 w-3.5" /> Remove Photo
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">First Name *</label>
                <Input required placeholder="e.g. Kwabena" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Last Name / Surname *</label>
                <Input required placeholder="e.g. Osei-Mensah" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Date of Birth *</label>
                <Input type="date" required value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Gender *</label>
                <Select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as 'Male' | 'Female' })}>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Nationality</label>
                <Input placeholder="e.g. Ghanaian" value={form.nationality} onChange={(e) => setForm({ ...form, nationality: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Previous School Attended (Optional)</label>
                <Input placeholder="Previous school name" value={form.previousSchool} onChange={(e) => setForm({ ...form, previousSchool: e.target.value })} />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium mb-1.5">Residential / Digital Address</label>
                <Input placeholder="House number, street, town, or GhanaPost GPS (e.g. GA-184-2201)" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
            </div>
          </Card>

          {/* 02. Academic Placement & Enrollment Category */}
          <Card className="p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Academic Placement &amp; Enrollment</h3>
              <p className="text-xs text-slate-500">
                Assign starting class, arm, boarding house eligibility, and enrollment fee category.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Class Allocation *</label>
                <Select
                  value={form.classId}
                  onChange={(e) => {
                    const c = classMap.get(e.target.value);
                    setForm({ ...form, classId: e.target.value, classArm: c?.arms[0] || 'A' });
                  }}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Class Arm / Stream</label>
                <Select value={form.classArm} onChange={(e) => setForm({ ...form, classArm: e.target.value })}>
                  {(classMap.get(form.classId)?.arms || ['A']).map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Boarding Status *</label>
                <Select value={form.boardingStatus} onChange={(e) => setForm({ ...form, boardingStatus: e.target.value as 'Day' | 'Boarding' })}>
                  <option value="Day">Day Student</option>
                  <option value="Boarding">Boarding House</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Student Category</label>
                <Select value={form.studentCategory} onChange={(e) => setForm({ ...form, studentCategory: e.target.value as Student['studentCategory'] })}>
                  <option value="Regular">Regular</option>
                  <option value="Scholarship">Scholarship</option>
                  <option value="Staff Child">Staff Child</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Admission Date *</label>
                <Input type="date" required value={form.admissionDate} onChange={(e) => setForm({ ...form, admissionDate: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Admission Academic Year *</label>
                <Input required placeholder="e.g. 2026/2027" value={form.admissionAcademicYear} onChange={(e) => setForm({ ...form, admissionAcademicYear: e.target.value })} />
              </div>
            </div>
          </Card>

          {/* 03. Parents, Guardians & Emergency Contacts */}
          <Card className="p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-950 dark:text-white">03. Parents, Guardians &amp; Emergency Contacts</h3>
                <p className="text-xs text-slate-500">
                  Existing guardians matching the same phone number are automatically linked without duplication; new contacts receive a Parent Portal sign-in invite.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setForm({
                    ...form,
                    extraGuardians: [...form.extraGuardians, { fullName: '', relationship: 'Guardian', phone: '', email: '' }],
                  })
                }
              >
                <Plus className="h-3.5 w-3.5" /> Additional Guardian
              </Button>
            </div>

            <div className="space-y-4">
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Father&apos;s Details</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Father&apos;s Full Name</label>
                    <Input placeholder="Full name" value={form.fatherName} onChange={(e) => setForm({ ...form, fatherName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Father&apos;s Phone</label>
                    <Input placeholder="e.g. 0244000000" value={form.fatherPhone} onChange={(e) => setForm({ ...form, fatherPhone: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Father&apos;s Email (Optional)</label>
                    <Input type="email" placeholder="father@example.com" value={form.fatherEmail} onChange={(e) => setForm({ ...form, fatherEmail: e.target.value })} />
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4 dark:border-slate-800/80">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Mother&apos;s Details</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Mother&apos;s Full Name</label>
                    <Input placeholder="Full name" value={form.motherName} onChange={(e) => setForm({ ...form, motherName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Mother&apos;s Phone</label>
                    <Input placeholder="e.g. 0244000000" value={form.motherPhone} onChange={(e) => setForm({ ...form, motherPhone: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Mother&apos;s Email (Optional)</label>
                    <Input type="email" placeholder="mother@example.com" value={form.motherEmail} onChange={(e) => setForm({ ...form, motherEmail: e.target.value })} />
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4 dark:border-slate-800/80">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Primary Guardian {hasFatherOrMother ? '(Optional if different from parents)' : '(Required)'}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Guardian Full Name {!hasFatherOrMother && '*'}</label>
                    <Input
                      required={!hasFatherOrMother}
                      placeholder="Guardian full name"
                      value={form.guardianName}
                      onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Relationship</label>
                    <Input
                      placeholder="e.g. Guardian, Aunt, Sponsor"
                      value={form.guardianRelationship}
                      onChange={(e) => setForm({ ...form, guardianRelationship: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Guardian Phone {!hasFatherOrMother && '*'}</label>
                    <Input
                      required={!hasFatherOrMother}
                      placeholder="e.g. 0244000000"
                      value={form.guardianPhone}
                      onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Guardian Email (Optional)</label>
                    <Input type="email" placeholder="guardian@example.com" value={form.guardianEmail} onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })} />
                  </div>
                </div>
              </div>

              {form.extraGuardians.length > 0 && (
                <div className="border-t border-slate-100 pt-4 dark:border-slate-800/80 space-y-3">
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Additional Authorized Guardians</h4>
                  {form.extraGuardians.map((eg, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
                      <div>
                        <label className="block text-xs font-medium mb-1">Full Name</label>
                        <Input
                          placeholder="Full name"
                          value={eg.fullName}
                          onChange={(e) => {
                            const next = [...form.extraGuardians];
                            next[idx].fullName = e.target.value;
                            setForm({ ...form, extraGuardians: next });
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Relationship</label>
                        <Input
                          placeholder="Relationship"
                          value={eg.relationship}
                          onChange={(e) => {
                            const next = [...form.extraGuardians];
                            next[idx].relationship = e.target.value;
                            setForm({ ...form, extraGuardians: next });
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Phone Number</label>
                        <Input
                          placeholder="Phone"
                          value={eg.phone}
                          onChange={(e) => {
                            const next = [...form.extraGuardians];
                            next[idx].phone = e.target.value;
                            setForm({ ...form, extraGuardians: next });
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Email (Optional)</label>
                        <Input
                          type="email"
                          placeholder="Email"
                          value={eg.email}
                          onChange={(e) => {
                            const next = [...form.extraGuardians];
                            next[idx].email = e.target.value;
                            setForm({ ...form, extraGuardians: next });
                          }}
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setForm({
                            ...form,
                            extraGuardians: form.extraGuardians.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-600" /> Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="border-t border-slate-100 pt-4 dark:border-slate-800/80">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Emergency Contact (Defaults to Primary Parent/Guardian if Blank)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Emergency Contact Name</label>
                    <Input placeholder="Person to contact during school emergencies" value={form.emergencyContactName} onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Emergency Contact Phone</label>
                    <Input placeholder="e.g. 0244000000" value={form.emergencyContactPhone} onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })} />
                  </div>
                </div>
              </div>
            </div>
          </Card>

          {/* 04. Health, Allergies & Welfare */}
          <Card className="p-6 space-y-3">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">04. Health, Allergies &amp; Staff-Restricted Notes</h3>
              <p className="text-xs text-slate-500">
                Protected health notes are visible only to authorized administrators, teachers, and infirmary staff.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Medical Conditions, Allergies, Blood Group &amp; Medication Instructions</label>
              <Textarea
                className="min-h-[96px]"
                placeholder="Document food/drug allergies, asthma/inhaler protocols, blood group, sickle cell status, or dietary guidance..."
                value={form.medicalNotes}
                onChange={(e) => setForm({ ...form, medicalNotes: e.target.value })}
              />
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500">
              Submitting issues ID <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{previewStudentIdCode}</span> and automatically creates linked guardian profiles.
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAdmissionPage(false)}>
                Cancel &amp; Return
              </Button>
              <Button type="submit">
                <Plus className="h-4 w-4" /> Complete Student Admission
              </Button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold">Student Information Management</h2>
          <p className="text-xs text-slate-500">
            Permanent student identities across academic years · {students.length} total records
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && (
            <>
              <label className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>Import Class Excel</span>
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleBulkImport} />
              </label>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadStudentMultiSheetTemplate}
              >
                <FileDown className="h-3.5 w-3.5" /> Class Sheet Template
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setRegPdfClassId(classFilter);
              setRegPdfStatus(statusFilter);
              setRegPdfAcademicYear(deriveAcademicYearLabel(academicYears));
              setRegPdfProgress('');
              setRegisterPdfModalOpen(true);
            }}
          >
            <FileDown className="h-3.5 w-3.5" /> Register PDF
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportStudentsByClassSheet}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Export by Class
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportToExcel(
                filtered.map((s) => ({
                  StudentID: s.studentIdCode,
                  FirstName: s.firstName,
                  LastName: s.lastName,
                  Gender: s.gender,
                  Class: classMap.get(s.classId)?.name || s.classId,
                  Arm: s.classArm,
                  Boarding: s.boardingStatus,
                  Status: s.status,
                  Guardian: s.guardianName,
                  GuardianPhone: s.guardianPhone,
                })),
                `${school.schoolCode}_Students.xlsx`
              )
            }
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Flat Export
          </Button>
          {!readOnly && studentViewTab === 'registry' && (
            <Button size="sm" onClick={() => setShowAdmissionPage(true)}>
              <Plus className="h-3.5 w-3.5" /> Admit Student
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setStudentViewTab('registry')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            studentViewTab === 'registry'
              ? 'bg-emerald-950 text-white dark:bg-emerald-600'
              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
          }`}
        >
          <span>Student Registry</span>
          <span className="font-mono tabular-nums opacity-80">({students.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setStudentViewTab('reopening')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            studentViewTab === 'reopening'
              ? 'bg-emerald-950 text-white dark:bg-emerald-600'
              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
          }`}
        >
          <CalendarCheck className="h-3.5 w-3.5" />
          <span>Reopening &amp; Return Registration</span>
          <span className="font-mono tabular-nums opacity-80">
            ({registeredReopeningCount}/{activeStudents.length})
          </span>
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {pendingStudentWorkbookImport && (
        <Card className="p-6 space-y-4 border-2 border-emerald-600/40 bg-emerald-50/40 dark:bg-emerald-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-emerald-950 dark:text-emerald-200">
                Multi-Sheet Class Student Roster Preview ({pendingStudentWorkbookImport.length} Sheet
                {pendingStudentWorkbookImport.length === 1 ? '' : 's'})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Each worksheet tab name is mapped to a Class and its student rows are imported directly into that class.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={importingStudentWorkbook}
                onClick={() => setPendingStudentWorkbookImport(null)}
              >
                <X className="h-3.5 w-3.5" /> Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={importingStudentWorkbook}
                onClick={handleConfirmStudentWorkbookImport}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {importingStudentWorkbook
                  ? 'Importing Students...'
                  : `Import ${pendingStudentWorkbookImport.reduce((sum, g) => sum + g.students.length, 0)} Students Across ${pendingStudentWorkbookImport.length} Classes`}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[380px] overflow-y-auto pr-1">
            {pendingStudentWorkbookImport.map((group, idx) => (
              <div
                key={`${group.sheetName}-${idx}`}
                className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-slate-900 dark:text-white">
                    Sheet: {group.className}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      group.willCreateClass
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
                    }`}
                  >
                    {group.willCreateClass ? 'New Class' : 'Matched Class'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-500">Dept:</span>
                  <Select
                    className="h-7 text-[11px]"
                    value={group.department}
                    onChange={(e) =>
                      setPendingStudentWorkbookImport((prev) =>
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
                  {group.students.length} student{group.students.length === 1 ? '' : 's'} detected
                </div>
                <div className="space-y-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                  {group.students.slice(0, 4).map((stu, sIdx) => (
                    <div key={sIdx} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {stu.firstName} {stu.lastName}
                      </span>
                      <span className="text-slate-500 shrink-0">
                        {stu.gender} · Arm {stu.classArm}
                      </span>
                    </div>
                  ))}
                  {group.students.length > 4 && (
                    <div className="text-[10px] text-slate-400">
                      +{group.students.length - 4} more student{group.students.length - 4 === 1 ? '' : 's'}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {studentViewTab === 'reopening' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="p-4 border-t-2 border-t-slate-600 space-y-1">
              <div className="text-xs text-slate-500">Active Continuing Students</div>
              <div className="font-display text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                {activeStudents.length}
              </div>
              <div className="text-[11px] text-slate-500">Expected to confirm return</div>
            </Card>
            <Card className="p-4 border-t-2 border-t-emerald-600 space-y-1">
              <div className="text-xs text-slate-500">Confirmed Returning</div>
              <div className="font-display text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {registeredReopeningCount}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {activeStudents.length > 0
                  ? `${Math.round((registeredReopeningCount / activeStudents.length) * 100)}% confirmed`
                  : '0% confirmed'}
              </div>
            </Card>
            <Card className="p-4 border-t-2 border-t-amber-500 space-y-1">
              <div className="text-xs text-slate-500">Pending Confirmation</div>
              <div className="font-display text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                {pendingReopeningCount}
              </div>
              <div className="text-[11px] text-slate-500">Not yet registered</div>
            </Card>
            <Card className="p-4 border-t-2 border-t-sky-600 space-y-1">
              <div className="text-xs text-slate-500">Registration Window</div>
              <div
                className={`font-display text-lg font-bold ${
                  reopeningWindowLabel === 'Open'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {reopeningWindowLabel}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                {effectiveDeadline ? `Deadline: ${formatDate(effectiveDeadline)}` : 'No deadline set'}
              </div>
            </Card>
          </div>

          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Reopening Schedule &amp; Student Registration Deadline
                </h3>
                <p className="text-xs text-slate-500">
                  Continuing students must register before the deadline on their Student Portal to confirm they are returning to {school.name}.
                </p>
              </div>
              {!readOnly && registeredReopeningCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmResetAll((prev) => !prev)}
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Start New Term Cycle
                </Button>
              )}
            </div>

            {confirmResetAll && !readOnly && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 dark:border-amber-800 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="text-amber-950 dark:text-amber-200">
                  <strong>Reset all {registeredReopeningCount} reopening confirmation(s)?</strong>{' '}
                  Students will need to register again for the upcoming term cycle.
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmResetAll(false)}
                    disabled={resettingReopening}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    disabled={resettingReopening}
                    onClick={async () => {
                      setResettingReopening(true);
                      try {
                        const res = await resetSchoolReopeningRegistrations(school.id, 'all');
                        students.forEach((stu) => {
                          if (stu.reopeningRegistration) {
                            onStudentUpdated?.({ ...stu, reopeningRegistration: undefined });
                          }
                        });
                        setConfirmResetAll(false);
                        setNotice(`Cleared ${res.clearedCount} reopening registration(s) for the new term cycle.`);
                      } catch (err) {
                        setNotice(err instanceof Error ? err.message : 'Unable to reset reopening registrations.');
                      } finally {
                        setResettingReopening(false);
                      }
                    }}
                  >
                    {resettingReopening ? 'Resetting...' : 'Confirm Reset All'}
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs items-end">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Reopening Term / Session Label</label>
                <Input
                  disabled={readOnly}
                  placeholder="e.g. Term 2 · 2026/2027 Academic Year"
                  value={reopeningTermLabel}
                  onChange={(e) => setReopeningTermLabel(e.target.value)}
                />
              </div>
              <div>
                <label className="block font-medium mb-1">School Reopening Date</label>
                <Input
                  type="date"
                  disabled={readOnly}
                  value={reopeningDate}
                  onChange={(e) => setReopeningDate(e.target.value)}
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Registration Deadline *</label>
                <Input
                  type="date"
                  disabled={readOnly}
                  value={reopeningDeadline}
                  onChange={(e) => setReopeningDeadline(e.target.value)}
                />
              </div>
            </div>

            {!readOnly && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reopeningEnabled}
                    onChange={(e) => setReopeningEnabled(e.target.checked)}
                  />
                  <span>Accept continuing-student reopening registrations on Student Portal</span>
                </label>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingReopening}
                  onClick={async () => {
                    setSavingReopening(true);
                    try {
                      const updated = await saveSchoolReopeningSettings(school.id, {
                        reopeningDate,
                        reopeningRegistrationDeadline: reopeningDeadline,
                        reopeningTermLabel,
                        reopeningRegistrationEnabled: reopeningEnabled,
                      });
                      if (updated) onSchoolUpdated?.(updated);
                      setNotice(
                        reopeningDeadline
                          ? `Saved reopening (${reopeningDate || 'TBA'}) and student registration deadline (${reopeningDeadline}).`
                          : 'Saved reopening registration settings.'
                      );
                    } catch (err) {
                      setNotice(err instanceof Error ? err.message : 'Unable to save reopening settings.');
                    } finally {
                      setSavingReopening(false);
                    }
                  }}
                >
                  <CalendarCheck className="h-3.5 w-3.5" />
                  {savingReopening ? 'Saving...' : 'Save Reopening & Deadline'}
                </Button>
              </div>
            )}
          </Card>

          <Card className="p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-0 w-full sm:min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
              <Input
                className="pl-9"
                placeholder="Search active student by name, ID, or class..."
                value={reopeningSearch}
                onChange={(e) => setReopeningSearch(e.target.value)}
              />
            </div>
            <Select
              className="w-full sm:w-48"
              value={reopeningStatusFilter}
              onChange={(e) => setReopeningStatusFilter(e.target.value as 'all' | 'registered' | 'pending')}
            >
              <option value="all">All Active Students ({activeStudents.length})</option>
              <option value="registered">Confirmed Returning ({registeredReopeningCount})</option>
              <option value="pending">Pending Confirmation ({pendingReopeningCount})</option>
            </Select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                exportToExcel(
                  filteredReopeningStudents.map((s) => ({
                    StudentID: s.studentIdCode,
                    StudentName: `${s.firstName} ${s.lastName}`,
                    Class: `${classMap.get(s.classId)?.name || 'Class'} (${s.classArm})`,
                    ReturnStatus: s.reopeningRegistration?.registeredAt ? 'Registered' : 'Pending',
                    BoardingChoice: s.reopeningRegistration?.boardingStatus || s.boardingStatus,
                    ArrivalDate: s.reopeningRegistration?.arrivalDate || '',
                    RegisteredAt: s.reopeningRegistration?.registeredAt || '',
                    GuardianConfirmed: s.reopeningRegistration?.guardianConfirmed ? 'Yes' : 'No',
                    Note: s.reopeningRegistration?.note || '',
                  })),
                  `${school.schoolCode}_Reopening_Return_List.xlsx`
                )
              }
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Export Return List
            </Button>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                  <tr>
                    <th className="px-4 py-3 font-medium">Student</th>
                    <th className="px-4 py-3 font-medium">Class</th>
                    <th className="px-4 py-3 font-medium">Return Status</th>
                    <th className="px-4 py-3 font-medium">Boarding &amp; Arrival</th>
                    <th className="px-4 py-3 font-medium">Notes / Guardian</th>
                    {!readOnly && <th className="px-4 py-3 font-medium text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredReopeningStudents.length === 0 ? (
                    <tr>
                      <td colSpan={readOnly ? 5 : 6} className="px-4 py-8 text-center text-slate-500">
                        No continuing students match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredReopeningStudents.map((stu) => {
                      const reg = stu.reopeningRegistration;
                      const clsName = classMap.get(stu.classId)?.name || 'Unassigned';
                      const isBusy = updatingStuReturnId === stu.id;
                      return (
                        <tr key={stu.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {stu.firstName} {stu.lastName}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">{stu.studentIdCode}</div>
                          </td>
                          <td className="px-4 py-3">
                            {clsName} ({stu.classArm})
                          </td>
                          <td className="px-4 py-3">
                            {reg?.registeredAt ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Confirmed Returning
                                </span>
                                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  {formatDate(reg.registeredAt)}
                                </div>
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                                <Clock className="h-3.5 w-3.5" /> Pending
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            {reg?.registeredAt ? (
                              <div>
                                <span className="font-medium">{reg.boardingStatus || stu.boardingStatus}</span>
                                {reg.arrivalDate && (
                                  <div className="font-mono text-[11px] text-slate-500">
                                    Arrival: {formatDate(reg.arrivalDate)}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">{stu.boardingStatus}</span>
                            )}
                          </td>
                          <td className="px-4 py-3 max-w-xs">
                            {reg?.registeredAt ? (
                              <div className="space-y-0.5">
                                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                  Guardian Confirmed: {reg.guardianConfirmed ? 'Yes' : 'No'}
                                </div>
                                {reg.note && <div className="text-[11px] text-slate-500 truncate">{reg.note}</div>}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          {!readOnly && (
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {reg?.registeredAt ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setUpdatingStuReturnId(stu.id);
                                    try {
                                      await resetSchoolReopeningRegistrations(school.id, 'student', stu.id);
                                      onStudentUpdated?.({ ...stu, reopeningRegistration: undefined });
                                      setNotice(`Reset reopening confirmation for ${stu.firstName} ${stu.lastName}.`);
                                    } catch (err) {
                                      setNotice(err instanceof Error ? err.message : 'Unable to reset student.');
                                    } finally {
                                      setUpdatingStuReturnId(null);
                                    }
                                  }}
                                >
                                  Reset
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setUpdatingStuReturnId(stu.id);
                                    try {
                                      const updated = await registerStudentForReopening({
                                        schoolId: school.id,
                                        studentId: stu.id,
                                        boardingStatus: stu.boardingStatus,
                                        arrivalDate:
                                          reopeningDate ||
                                          school.reopeningDate ||
                                          new Date().toISOString().slice(0, 10),
                                        guardianConfirmed: true,
                                        note: 'Marked returning by School Administrator',
                                      });
                                      onStudentUpdated?.(updated);
                                      setNotice(`Marked ${stu.firstName} ${stu.lastName} as confirmed returning.`);
                                    } catch (err) {
                                      setNotice(err instanceof Error ? err.message : 'Unable to confirm return.');
                                    } finally {
                                      setUpdatingStuReturnId(null);
                                    }
                                  }}
                                >
                                  {isBusy ? 'Saving...' : 'Mark Returned'}
                                </Button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <>
          {latestParentInvite && (
            <Card className="p-4 border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/20 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>Parent / Guardian Portal Accounts Ready</strong> for{' '}
                  <strong>{latestParentInvite.studentName}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setLatestParentInvite(null)}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              {(latestParentInvite.results && latestParentInvite.results.length > 0
                ? latestParentInvite.results
                : [
                    {
                      fullName: 'Parent / Guardian',
                      relationship: 'Guardian',
                      phone: latestParentInvite.guardianPhone,
                      inviteId: '',
                      signupUrl: latestParentInvite.signupUrl,
                      alreadyActiveParent: latestParentInvite.alreadyActiveParent,
                      smsStatus: latestParentInvite.smsStatus,
                      emailStatus: latestParentInvite.emailStatus,
                    },
                  ]
              ).map((res, idx) => (
                <div key={idx} className="rounded-lg bg-white/80 dark:bg-slate-900/60 p-2.5 border border-emerald-200 dark:border-emerald-900 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>{res.fullName}</strong> ({res.relationship}) · {res.phone}
                    </span>
                    <span className="font-mono text-[11px]">
                      {res.alreadyActiveParent ? 'Linked to existing account' : 'New invite'} · Email:{' '}
                      {res.emailStatus || 'skipped'} · SMS: {res.smsStatus}
                      {res.activationCode ? ` · Code: ${res.activationCode}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input readOnly value={res.signupUrl} className="font-mono text-[11px] h-8" />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => navigator.clipboard?.writeText(res.signupUrl)}
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </Button>
                  </div>
                </div>
              ))}
            </Card>
          )}

          <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-0 w-full sm:min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
          <Input
            className="pl-9"
            placeholder="Search by name, student ID, guardian phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select className="w-full sm:w-44" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
          <option value="all">All Classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
        <Select className="w-full sm:w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="active">Active Students</option>
          <option value="graduated">Graduated / Alumni</option>
          <option value="transferred">Transferred</option>
          <option value="withdrawn">Withdrawn</option>
          <option value="all">All Statuses</option>
        </Select>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950">
              <tr>
                <th className="px-4 py-3 font-medium">ID &amp; Name</th>
                <th className="px-4 py-3 font-medium">Class &amp; Boarding</th>
                <th className="px-4 py-3 font-medium">Guardian</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Documents &amp; Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                    No students match your filters. Admit a student or import from Excel.
                  </td>
                </tr>
              ) : (
                filtered.map((stu) => {
                  const clsName = classMap.get(stu.classId)?.name || 'Unassigned';
                  return (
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
                            <div className="text-xs font-mono text-slate-500">{stu.studentIdCode} · {stu.gender}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium">{clsName} ({stu.classArm})</div>
                        <div className="text-slate-500">{stu.boardingStatus} · {stu.studentCategory}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div>{stu.guardianName}</div>
                        <div className="font-mono text-slate-500">{stu.guardianPhone}</div>
                      </td>
                      <td className="px-4 py-3 text-xs capitalize font-medium">{stu.status}</td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setIdCardStudent(stu)}
                          title="Preview & Download Front & Back Student ID Card"
                        >
                          <IdCard className="h-3.5 w-3.5" /> ID Card
                        </Button>
                        {!readOnly && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => downloadAdmissionLetterPdf(school, stu, clsName)}
                              title="Download Admission Letter PDF"
                            >
                              <Mail className="h-3.5 w-3.5" /> Letter
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => {
                                setSelectedStudent(stu);
                                setPromoteTargetClass(stu.classId);
                              }}
                            >
                              Manage <ArrowUpRight className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
        </>
      )}

      {/* Student Front & Back ID Card Modal */}
      <StudentIdCardModal
        open={Boolean(idCardStudent)}
        onClose={() => setIdCardStudent(null)}
        school={school}
        student={idCardStudent}
        className={idCardStudent ? (classMap.get(idCardStudent.classId)?.name || 'Unassigned') : ''}
      />

      {/* Manage / Promote Student Modal */}
      <Modal
        open={Boolean(selectedStudent)}
        onClose={() => setSelectedStudent(null)}
        title={selectedStudent ? `${selectedStudent.firstName} ${selectedStudent.lastName} (${selectedStudent.studentIdCode})` : ''}
        subtitle="Academic history, promotion, transfer, and graduation controls (no duplicate IDs created)"
      >
        {selectedStudent && (() => {
          const selectedClsName = classMap.get(selectedStudent.classId)?.name || 'Unassigned';
          const latestExam = exams.find((e) => e.status === 'published' || e.status === 'locked') || exams[0];
          const stuExamMarks = latestExam
            ? marks.filter((m) => m.examId === latestExam.id && m.studentId === selectedStudent.id)
            : [];
          const stuAtt = attendance.filter((a) => a.type === 'student' && a.targetId === selectedStudent.id);
          const stuPresent = stuAtt.filter((a) => a.status === 'present' || a.status === 'late').length;

          return (
            <div className="space-y-5">
              {/* Student Profile Header & Photo Controls */}
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                {selectedStudent.photoUrl ? (
                  <img
                    src={selectedStudent.photoUrl}
                    alt={`${selectedStudent.firstName} ${selectedStudent.lastName}`}
                    referrerPolicy="no-referrer"
                    className="h-20 w-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white font-display text-xl font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    {getInitials(`${selectedStudent.firstName} ${selectedStudent.lastName}`)}
                  </div>
                )}
                <div className="flex-1 min-w-0 w-full sm:min-w-[200px] space-y-2">
                  <div>
                    <div className="font-display text-base font-bold">
                      {selectedStudent.firstName} {selectedStudent.lastName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {selectedStudent.studentIdCode} · {selectedClsName} ({selectedStudent.classArm}) · {selectedStudent.boardingStatus} · {selectedStudent.gender}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
                      <Camera className="h-3.5 w-3.5" />
                      <span>{uploadingPhoto ? 'Uploading...' : selectedStudent.photoUrl ? 'Change Photo' : 'Upload Photo'}</span>
                      <input type="file" accept="image/*" className="hidden" onChange={handleSelectedStudentPhoto} />
                    </label>
                    {selectedStudent.photoUrl && (
                      <Button type="button" size="sm" variant="ghost" onClick={handleRemoveSelectedStudentPhoto}>
                        <Trash2 className="h-3.5 w-3.5" /> Remove Photo
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setIdCardStudent(selectedStudent)}
                    >
                      <IdCard className="h-3.5 w-3.5" /> Printable ID Card
                    </Button>
                    {latestExam && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowReportPreview(true)}
                        >
                          <Eye className="h-3.5 w-3.5" /> View Report Card
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            downloadReportCardPdf({
                              school,
                              student: selectedStudent,
                              className: selectedClsName,
                              exam: latestExam,
                              academicYearName: 'Current Year',
                              termName: terms[0]?.name || 'Current Term',
                              marks: stuExamMarks,
                              subjects,
                              attendanceSummary: computeStudentAttendanceSummary(attendance, selectedStudent.id),
                              feeStructures,
                              invoices,
                              payments,
                              classes,
                              currentTermId: latestExam.termId || terms[0]?.id || school.activeTermId,
                            })
                          }
                        >
                          <FileDown className="h-3.5 w-3.5" /> Report Card PDF
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {latestExam && showReportPreview && (
                <ReportCardPreviewModal
                  open={showReportPreview}
                  onClose={() => setShowReportPreview(false)}
                  school={school}
                  student={selectedStudent}
                  className={selectedClsName}
                  exam={latestExam}
                  academicYearName="Current Year"
                  termName={terms[0]?.name || 'Current Term'}
                  marks={stuExamMarks}
                  subjects={subjects}
                  attendanceSummary={computeStudentAttendanceSummary(attendance, selectedStudent.id)}
                  feeStructures={feeStructures}
                  invoices={invoices}
                  payments={payments}
                  classes={classes}
                  currentTermId={latestExam.termId || terms[0]?.id || school.activeTermId}
                />
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div><span className="text-slate-500">Date of Birth:</span> {selectedStudent.dateOfBirth}</div>
                <div><span className="text-slate-500">Admission Date:</span> {selectedStudent.admissionDate}</div>
                <div><span className="text-slate-500">Nationality:</span> {selectedStudent.nationality}</div>
                <div><span className="text-slate-500">Guardian:</span> {selectedStudent.guardianName} ({selectedStudent.guardianPhone})</div>
                <div><span className="text-slate-500">Guardian Email:</span> {selectedStudent.guardianEmail || '—'}</div>
                <div><span className="text-slate-500">Emergency:</span> {selectedStudent.emergencyContactPhone}</div>
                <div className="col-span-2 sm:col-span-3"><span className="text-slate-500">Address:</span> {selectedStudent.address}</div>
              </div>

              {selectedStudent.medicalNotes && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  <strong>Medical Note (Restricted):</strong> {selectedStudent.medicalNotes}
                </div>
              )}

              <div>
                <h4 className="text-xs font-semibold mb-2">Academic Progression History</h4>
                <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {(selectedStudent.academicHistory || []).map((h, i) => (
                    <div key={i} className="flex justify-between px-3 py-2 text-xs">
                      <span>{h.academicYear} · {h.className}</span>
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">{h.outcome}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3">
                <h4 className="text-xs font-semibold">Promote or Transfer Without Creating Duplicate Account</h4>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    className="flex-1 min-w-0 w-full sm:min-w-[180px]"
                    value={promoteTargetClass}
                    onChange={(e) => setPromoteTargetClass(e.target.value)}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                  <Button size="sm" onClick={() => handleLifecycleAction(selectedStudent, 'active', promoteTargetClass)}>
                    Promote to Class
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => handleLifecycleAction(selectedStudent, 'graduated')}>
                    Mark Graduated / Alumni
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleLifecycleAction(selectedStudent, 'transferred')}>
                    Mark Transferred
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => handleLifecycleAction(selectedStudent, 'withdrawn')}>
                    Withdraw Student
                  </Button>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={registerPdfModalOpen}
        onClose={() => {
          if (!regPdfBusy) setRegisterPdfModalOpen(false);
        }}
        title="Download Student Register PDF"
        subtitle="Formatted A4 landscape register with school crest, student photos, status badges, and medical alerts"
        maxWidth="max-w-lg"
        compact
      >
        {(() => {
          const matchingCount = students.filter((s) => {
            const cOk = regPdfClassId === 'all' || s.classId === regPdfClassId;
            const sOk = regPdfStatus === 'all' || s.status === regPdfStatus;
            return cOk && sOk;
          }).length;
          return (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Class Scope
                </label>
                <Select
                  value={regPdfClassId}
                  onChange={(e) => setRegPdfClassId(e.target.value)}
                  disabled={regPdfBusy}
                >
                  <option value="all">All Classes (Separate Page per Class + Overview)</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Student Status
                  </label>
                  <Select
                    value={regPdfStatus}
                    onChange={(e) => setRegPdfStatus(e.target.value)}
                    disabled={regPdfBusy}
                  >
                    <option value="active">Active Students</option>
                    <option value="all">All Statuses</option>
                    <option value="graduated">Graduated</option>
                    <option value="alumni">Alumni</option>
                    <option value="transferred">Transferred</option>
                    <option value="withdrawn">Withdrawn</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Academic Year Label
                  </label>
                  <Input
                    value={regPdfAcademicYear}
                    onChange={(e) => setRegPdfAcademicYear(e.target.value)}
                    placeholder="2026 / 2027"
                    disabled={regPdfBusy}
                  />
                </div>
              </div>

              {regPdfClassId === 'all' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={regPdfIncludeOverview}
                    onChange={(e) => setRegPdfIncludeOverview(e.target.checked)}
                    disabled={regPdfBusy}
                    className="rounded border-slate-300 text-emerald-800"
                  />
                  <span>Include School Overview summary page at the end</span>
                </label>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-white/10 dark:bg-black/20 dark:text-slate-300 flex items-center justify-between gap-2">
                <span>
                  Students included: <strong className="text-slate-950 dark:text-white">{matchingCount}</strong>
                </span>
                <span className="text-[11px] text-slate-500">A4 Landscape · 14 Columns</span>
              </div>

              {regPdfBusy && regPdfProgress && (
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{regPdfProgress}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={regPdfBusy}
                  onClick={() => setRegisterPdfModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={regPdfBusy || matchingCount === 0}
                  onClick={async () => {
                    setRegPdfBusy(true);
                    setRegPdfProgress('Preparing PDF register...');
                    try {
                      await downloadStudentRegisterPdf({
                        school,
                        classes,
                        students,
                        selectedClassId: regPdfClassId,
                        statusFilter: regPdfStatus,
                        academicYearLabel: regPdfAcademicYear.trim() || deriveAcademicYearLabel(academicYears),
                        includeOverviewPage: regPdfIncludeOverview,
                        onProgress: (label) => setRegPdfProgress(label),
                      });
                      setNotice('Student Register PDF downloaded.');
                      setRegisterPdfModalOpen(false);
                    } catch (err) {
                      setNotice(err instanceof Error ? err.message : 'Failed to generate Student Register PDF.');
                    } finally {
                      setRegPdfBusy(false);
                      setRegPdfProgress('');
                    }
                  }}
                >
                  {regPdfBusy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Generating...
                    </>
                  ) : (
                    <>
                      <FileDown className="h-3.5 w-3.5" /> Download Register PDF
                    </>
                  )}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
