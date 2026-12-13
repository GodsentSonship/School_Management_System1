import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Camera, Copy, Eye, FileDown, FileSpreadsheet, IdCard, Mail, Plus, Search, Trash2, Upload } from 'lucide-react';
import type { AttendanceRecord, ClassRoom, Exam, Guardian, School, Student, StudentMark, Subject } from '../../types/edugap';
import {
  createOrUpdateParentInviteOnStudentAdmission,
  createTenantRecord,
  logAuditEvent,
  updateTenantRecord,
} from '../../services/edugapService';
import { exportToExcel, generateId, getInitials, parseExcelFile, readAndCompressImageFile } from '../../lib/utils';
import { downloadAdmissionLetterPdf, downloadReportCardPdf } from '../../lib/pdfService';
import { computeStudentAttendanceSummary } from '../../lib/reportCardTheme';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';
import { ReportCardPreviewModal } from '../modals/ReportCardPreviewModal';
import { StudentIdCardModal } from '../modals/StudentIdCardModal';

interface StudentsModuleProps {
  school: School;
  students: Student[];
  classes: ClassRoom[];
  guardians: Guardian[];
  exams?: Exam[];
  marks?: StudentMark[];
  subjects?: Subject[];
  attendance?: AttendanceRecord[];
  actorUid: string;
  actorEmail: string;
  readOnly?: boolean;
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
  actorUid,
  actorEmail,
  readOnly = false,
}) => {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [showAdmissionPage, setShowAdmissionPage] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [idCardStudent, setIdCardStudent] = useState<Student | null>(null);
  const [showReportPreview, setShowReportPreview] = useState(false);
  const [promoteTargetClass, setPromoteTargetClass] = useState('');
  const [notice, setNotice] = useState('');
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
    const rows = await parseExcelFile(file);
    let imported = 0;
    const defaultClass = classes[0];
    for (const row of rows) {
      const firstName = String(row.FirstName || row.firstName || '').trim();
      const lastName = String(row.LastName || row.lastName || '').trim();
      if (!firstName || !lastName) continue;
      const stuId = generateId('stu');
      const code = `${school.schoolCode}-${String(students.length + imported + 1).padStart(3, '0')}`;
      await createTenantRecord(
        school.id,
        'students',
        {
          studentIdCode: code,
          firstName,
          lastName,
          dateOfBirth: String(row.DOB || '2012-01-01'),
          gender: String(row.Gender || 'Male').toLowerCase().startsWith('f') ? 'Female' : 'Male',
          nationality: String(row.Nationality || 'Ghanaian'),
          address: String(row.Address || school.town),
          admissionDate: new Date().toISOString().slice(0, 10),
          classId: defaultClass?.id || '',
          classArm: String(row.Arm || defaultClass?.arms[0] || 'A'),
          boardingStatus: String(row.Boarding || 'Day') === 'Boarding' ? 'Boarding' : 'Day',
          studentCategory: 'Regular',
          status: 'active',
          guardianName: String(row.GuardianName || 'Parent / Guardian'),
          guardianPhone: String(row.GuardianPhone || '0240000000'),
          guardianRelationship: 'Parent',
          emergencyContactName: String(row.GuardianName || 'Emergency Contact'),
          emergencyContactPhone: String(row.GuardianPhone || '0240000000'),
          academicHistory: [{ academicYear: 'Current', className: defaultClass?.name || 'Class', outcome: 'Bulk Imported' }],
        },
        stuId
      );
      imported += 1;
    }
    setNotice(`Bulk imported ${imported} student records from Excel.`);
    e.target.value = '';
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
              <div className="flex-1 min-w-[220px] space-y-1.5">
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
            <label className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>Import Excel</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleBulkImport} />
            </label>
          )}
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
            <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
          </Button>
          {!readOnly && (
            <Button size="sm" onClick={() => setShowAdmissionPage(true)}>
              <Plus className="h-3.5 w-3.5" /> Admit Student
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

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
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
          <Input
            className="pl-9"
            placeholder="Search by name, student ID, guardian phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select className="w-44" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
          <option value="all">All Classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
        <Select className="w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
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
                <div className="flex-1 min-w-[200px] space-y-2">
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
                              termName: 'Current Term',
                              marks: stuExamMarks,
                              subjects,
                              attendanceSummary: computeStudentAttendanceSummary(attendance, selectedStudent.id),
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
                  termName="Current Term"
                  marks={stuExamMarks}
                  subjects={subjects}
                  attendanceSummary={computeStudentAttendanceSummary(attendance, selectedStudent.id)}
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
                    className="flex-1 min-w-[180px]"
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
    </div>
  );
};
