import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, CreditCard, FileDown, MessageSquareWarning, Send, Users } from 'lucide-react';
import type {
  AttendanceRecord,
  ClassRoom,
  Exam,
  Invoice,
  LearningMaterial,
  ParentComplaint,
  PaymentRecord,
  School,
  Student,
  StudentMark,
  Subject,
  TimetableSlot,
} from '../../types/edugap';
import { createTenantRecord } from '../../services/edugapService';
import { downloadInvoicePdf, downloadReceiptPdf, downloadReportCardPdf } from '../../lib/pdfService';
import { formatDate, formatMoney, getInitials } from '../../lib/utils';
import { Button, Card, Input, Select, Textarea } from '../ui/Primitives';

interface ParentStudentPortalModuleProps {
  portalType: 'parent' | 'student';
  school: School;
  students: Student[];
  classes: ClassRoom[];
  subjects: Subject[];
  exams: Exam[];
  marks: StudentMark[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  attendance: AttendanceRecord[];
  timetables: TimetableSlot[];
  learningMaterials: LearningMaterial[];
  complaints: ParentComplaint[];
  memberRole?: string;
  linkedStudentIds?: string[];
  actorUid: string;
  actorEmail: string;
}

export const ParentStudentPortalModule: React.FC<ParentStudentPortalModuleProps> = ({
  portalType,
  school,
  students,
  classes,
  subjects,
  exams,
  marks,
  invoices,
  payments,
  attendance,
  timetables,
  learningMaterials,
  complaints,
  memberRole,
  linkedStudentIds = [],
  actorUid,
  actorEmail,
}) => {
  const isStrictScoped = memberRole === 'Parent' || memberRole === 'Student';

  const scopedStudents = useMemo(() => {
    if (!isStrictScoped) return students;
    const allowed = new Set(linkedStudentIds);
    return students.filter((s) => allowed.has(s.id));
  }, [students, isStrictScoped, linkedStudentIds]);

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() =>
    scopedStudents.length === 1 ? scopedStudents[0].id : ''
  );

  useEffect(() => {
    if (scopedStudents.length === 1) {
      setSelectedStudentId(scopedStudents[0].id);
    } else if (selectedStudentId && !scopedStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId('');
    }
  }, [scopedStudents, selectedStudentId]);

  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<Record<string, string>>({});
  const [complaintCategory, setComplaintCategory] = useState<ParentComplaint['category']>('General');
  const [complaintPriority, setComplaintPriority] = useState<ParentComplaint['priority']>('normal');
  const [complaintSubject, setComplaintSubject] = useState('');
  const [complaintMessage, setComplaintMessage] = useState('');
  const [submittingComplaint, setSubmittingComplaint] = useState(false);
  const [complaintNotice, setComplaintNotice] = useState('');

  const student = scopedStudents.find((s) => s.id === selectedStudentId) || (portalType === 'student' ? scopedStudents[0] : undefined);

  const myComplaints = useMemo(
    () =>
      [...complaints]
        .filter((c) => !student || c.studentId === student.id || c.submittedByUid === actorUid)
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
    [complaints, student, actorUid]
  );

  if (scopedStudents.length === 0) {
    return (
      <Card className="p-8 text-center space-y-2 text-sm text-slate-500">
        <Users className="h-8 w-8 mx-auto text-slate-400" />
        <p className="font-semibold text-slate-800 dark:text-slate-200">
          {isStrictScoped
            ? `No linked ${portalType === 'parent' ? 'children' : 'student profile'} found on your account.`
            : `No student records available in this school yet.`}
        </p>
        <p className="text-xs">
          {isStrictScoped
            ? 'Please ask your School Administrator to register or link your child to this account.'
            : `Admit a student first to preview the ${portalType} portal.`}
        </p>
      </Card>
    );
  }

  const classNameMap = new Map(classes.map((c) => [c.id, c.name]));

  if (!student && portalType === 'parent') {
    return (
      <div className="space-y-6">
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
            <h2 className="font-display text-xl font-bold">Parent Portal · Select Your Child</h2>
            <p className="text-xs text-slate-500">
              You have {scopedStudents.length} linked children in {school.name}. Click a child&apos;s name below to view their academic results, attendance, fees, and complaints.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {scopedStudents.map((child) => {
            const childCls = classNameMap.get(child.classId) || 'Assigned Class';
            const childOutstanding = invoices
              .filter((i) => i.studentId === child.id)
              .reduce((sum, i) => sum + Math.max(0, i.balance), 0);
            return (
              <button
                key={child.id}
                type="button"
                onClick={() => setSelectedStudentId(child.id)}
                className="text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-emerald-700 hover:bg-emerald-50/40 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-500 dark:hover:bg-emerald-950/30 space-y-3"
              >
                <div className="flex items-center gap-3">
                  {child.photoUrl ? (
                    <img
                      src={child.photoUrl}
                      alt={`${child.firstName} ${child.lastName}`}
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-emerald-900/10 font-display text-base font-bold text-emerald-900 dark:border-slate-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                      {getInitials(`${child.firstName} ${child.lastName}`)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-display text-base font-bold text-slate-950 dark:text-white truncate">
                      {child.firstName} {child.lastName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {childCls} ({child.classArm}) · {child.studentIdCode}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <span className="text-slate-500">Fee Balance: <strong className="font-mono">{formatMoney(childOutstanding, school.currency)}</strong></span>
                  <span className="font-semibold text-emerald-800 dark:text-emerald-400">View Child Info →</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (!student) return null;

  const clsName = classNameMap.get(student.classId) || 'Class';
  const stuInvoices = invoices.filter((i) => i.studentId === student.id);
  const stuPayments = payments.filter((p) => p.studentId === student.id);
  const stuAttendance = attendance.filter((a) => a.type === 'student' && a.targetId === student.id);
  const presentCount = stuAttendance.filter((a) => a.status === 'present' || a.status === 'late').length;
  const publishedExam = exams.find((e) => e.status === 'published' || e.status === 'locked') || exams[0];
  const stuMarks = publishedExam
    ? marks.filter((m) => m.examId === publishedExam.id && m.studentId === student.id)
    : [];
  const stuTimetable = timetables.filter((t) => t.classId === student.classId);
  const stuMaterials = learningMaterials.filter((m) => !m.classId || m.classId === student.classId);

  const outstanding = stuInvoices.reduce((s, i) => s + Math.max(0, i.balance), 0);

  return (
    <div className="space-y-6">
      {portalType === 'parent' && scopedStudents.length > 1 && (
        <Card className="p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Your Linked Children ({scopedStudents.length}) — Click a child&apos;s name to view their information:
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {scopedStudents.map((child) => {
              const active = child.id === student.id;
              const childCls = classNameMap.get(child.classId) || 'Class';
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => setSelectedStudentId(child.id)}
                  className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'border-emerald-800 bg-emerald-900 text-white dark:border-emerald-500 dark:bg-emerald-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  <span>{child.firstName} {child.lastName}</span>
                  <span className={`font-mono text-[11px] ${active ? 'text-emerald-100' : 'text-slate-400'}`}>
                    ({childCls})
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {student.photoUrl ? (
            <img
              src={student.photoUrl}
              alt={`${student.firstName} ${student.lastName}`}
              referrerPolicy="no-referrer"
              className="h-16 w-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-emerald-900/10 font-display text-lg font-bold text-emerald-900 dark:border-slate-700 dark:bg-emerald-900/30 dark:text-emerald-300">
              {getInitials(`${student.firstName} ${student.lastName}`)}
            </div>
          )}
          <div>
            <div className="flex items-center gap-2">
              {school.logoUrl && (
                <img
                  src={school.logoUrl}
                  alt={school.name}
                  referrerPolicy="no-referrer"
                  className="h-6 w-6 rounded object-contain bg-white border border-slate-200 p-0.5"
                />
              )}
              <h2 className="font-display text-xl font-bold">
                {portalType === 'parent' ? 'Parent Portal · Child Monitoring' : 'Student Portal'}
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              {student.firstName} {student.lastName} · {student.studentIdCode} · {clsName} ({student.classArm})
            </p>
          </div>
        </div>

        {!isStrictScoped && scopedStudents.length > 1 && (
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">
              {portalType === 'parent' ? 'Switch Child:' : 'Active Student:'}
            </label>
            <Select className="w-56" value={student.id} onChange={(e) => setSelectedStudentId(e.target.value)}>
              {scopedStudents.map((s) => (
                <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.studentIdCode})</option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {/* Student Profile Information Card */}
      <Card className="p-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          {student.photoUrl ? (
            <img
              src={student.photoUrl}
              alt={`${student.firstName} ${student.lastName}`}
              referrerPolicy="no-referrer"
              className="h-20 w-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 font-display text-xl font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {getInitials(`${student.firstName} ${student.lastName}`)}
            </div>
          )}
          <div className="grid flex-1 grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="block text-[11px] text-slate-500">Full Name</span>
              <strong className="text-slate-900 dark:text-white">{student.firstName} {student.lastName}</strong>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Student ID</span>
              <strong className="font-mono">{student.studentIdCode}</strong>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Class &amp; Arm</span>
              <strong>{clsName} ({student.classArm})</strong>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Boarding / Gender</span>
              <strong>{student.boardingStatus} · {student.gender}</strong>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Date of Birth</span>
              <span>{student.dateOfBirth}</span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Guardian</span>
              <span>{student.guardianName} ({student.guardianRelationship})</span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Guardian Contact</span>
              <span className="font-mono">{student.guardianPhone}</span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Residential Address</span>
              <span>{student.address}</span>
            </div>
          </div>
        </div>
      </Card>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Attendance Record</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums">
            {presentCount} / {stuAttendance.length} days
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Outstanding Fee Balance</p>
          <p className="mt-1 font-display text-xl font-bold text-amber-600 tabular-nums">
            {formatMoney(outstanding, school.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Published Exam Average</p>
          <p className="mt-1 font-display text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {stuMarks.length
              ? `${(stuMarks.reduce((s, m) => s + m.totalScore, 0) / stuMarks.length).toFixed(1)}%`
              : 'Pending'}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Academic Results & Report Card */}
        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Academic Results ({publishedExam?.title || 'Term Exam'})</h3>
            {publishedExam && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadReportCardPdf({
                    school,
                    student,
                    className: clsName,
                    exam: publishedExam,
                    academicYearName: 'Current Year',
                    termName: 'Current Term',
                    marks: stuMarks,
                    subjects,
                    attendanceSummary: { present: presentCount, total: stuAttendance.length },
                  })
                }
              >
                <FileDown className="h-3.5 w-3.5" /> Report Card PDF
              </Button>
            )}
          </div>
          {stuMarks.length === 0 ? (
            <p className="text-xs text-slate-500">No published exam scores recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {stuMarks.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-2.5">
                  <span className="font-medium">{subjects.find((s) => s.id === m.subjectId)?.name || m.subjectId}</span>
                  <span className="font-mono tabular-nums">
                    <strong>{m.totalScore.toFixed(1)}%</strong> · {m.grade} ({m.remark})
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Fee Invoices & Payment History (Parent focus) or Timetable & E-Learning (Student focus) */}
        {portalType === 'parent' ? (
          <Card className="p-6 space-y-4">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <span>Fee Invoices &amp; Official Receipts</span>
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {stuInvoices.map((inv) => (
                <div key={inv.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-mono font-semibold">{inv.invoiceNumber}</div>
                    <div className="text-slate-500">Bal: {formatMoney(inv.balance, school.currency)} ({inv.status})</div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => downloadInvoicePdf(school, inv, student)}>
                    Invoice PDF
                  </Button>
                </div>
              ))}
              {stuPayments.map((pay) => (
                <div key={pay.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-mono font-semibold">{pay.reference}</div>
                    <div className="text-slate-500">{pay.method} · {formatMoney(pay.amount, school.currency)}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadReceiptPdf(school, pay, stuInvoices.find((i) => i.id === pay.invoiceId), student)}
                  >
                    Receipt PDF
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        ) : (
          <Card className="p-6 space-y-4">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <span>Class Timetable &amp; Learning Materials</span>
            </h3>
            {stuTimetable.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {stuTimetable.map((slot) => (
                  <div key={slot.id} className="flex justify-between py-2">
                    <span>{slot.day} · {slot.startTime}–{slot.endTime}</span>
                    <span className="font-medium">{subjects.find((s) => s.id === slot.subjectId)?.name || 'Subject'}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-3 pt-2">
              {stuMaterials.map((mat) => (
                <div key={mat.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 text-xs space-y-2">
                  <div className="flex justify-between font-semibold">
                    <span>{mat.title}</span>
                    <span className="text-emerald-700 dark:text-emerald-400">{mat.type}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{mat.description}</p>
                  {mat.quizQuestions?.map((q) => (
                    <div key={q.id} className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <p className="font-medium">{q.prompt}</p>
                      {q.options.map((opt, idx) => (
                        <label key={idx} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name={`${mat.id}_${q.id}`}
                            checked={quizAnswers[mat.id] === idx}
                            onChange={() => setQuizAnswers({ ...quizAnswers, [mat.id]: idx })}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                      <Button
                        size="sm"
                        className="mt-1"
                        onClick={() => {
                          const correct = quizAnswers[mat.id] === q.correctIndex;
                          setQuizResult({
                            ...quizResult,
                            [mat.id]: correct ? 'Correct (100%)' : `Incorrect — Correct option is ${q.options[q.correctIndex]}`,
                          });
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Submit Quiz
                      </Button>
                      {quizResult[mat.id] && (
                        <p className="font-semibold text-emerald-700 dark:text-emerald-400">{quizResult[mat.id]}</p>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* Parent Complaint Box (Direct to School Administrator) */}
      {portalType === 'parent' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-6 p-6 space-y-4">
            <div className="flex items-start gap-2.5">
              <MessageSquareWarning className="h-5 w-5 text-emerald-800 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-semibold">Parent Complaint Box · Direct to School Administrator</h3>
                <p className="text-xs text-slate-500">
                  Submit feedback, concerns, or formal complaints regarding {student.firstName} {student.lastName} directly to {school.headteacherName || 'the School Administrator'}.
                </p>
              </div>
            </div>

            {complaintNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                {complaintNotice}
              </div>
            )}

            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!complaintSubject.trim() || !complaintMessage.trim()) return;
                setSubmittingComplaint(true);
                setComplaintNotice('');
                try {
                  await createTenantRecord(school.id, 'complaints', {
                    studentId: student.id,
                    studentName: `${student.firstName} ${student.lastName}`,
                    studentCode: student.studentIdCode,
                    className: clsName,
                    parentName: student.guardianName || actorEmail.split('@')[0],
                    parentPhone: student.guardianPhone || '',
                    submittedByUid: actorUid,
                    submittedByEmail: actorEmail,
                    category: complaintCategory,
                    priority: complaintPriority,
                    subject: complaintSubject.trim(),
                    message: complaintMessage.trim(),
                    status: 'open',
                  });
                  setComplaintSubject('');
                  setComplaintMessage('');
                  setComplaintNotice('Your complaint has been sent directly to the School Administrator.');
                } finally {
                  setSubmittingComplaint(false);
                }
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Category</label>
                  <Select
                    value={complaintCategory}
                    onChange={(e) => setComplaintCategory(e.target.value as ParentComplaint['category'])}
                  >
                    <option value="General">General</option>
                    <option value="Academic">Academic</option>
                    <option value="Fees & Billing">Fees &amp; Billing</option>
                    <option value="Discipline & Welfare">Discipline &amp; Welfare</option>
                    <option value="Transport & Boarding">Transport &amp; Boarding</option>
                    <option value="Staff / Teaching">Staff / Teaching</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Urgency</label>
                  <Select
                    value={complaintPriority}
                    onChange={(e) => setComplaintPriority(e.target.value as ParentComplaint['priority'])}
                  >
                    <option value="normal">Normal</option>
                    <option value="urgent">Urgent Attention</option>
                  </Select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Subject *</label>
                <Input
                  required
                  placeholder="Brief title of your complaint or concern"
                  value={complaintSubject}
                  onChange={(e) => setComplaintSubject(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Complaint Details *</label>
                <Textarea
                  required
                  rows={3}
                  placeholder="Describe the issue clearly for the School Administrator..."
                  value={complaintMessage}
                  onChange={(e) => setComplaintMessage(e.target.value)}
                />
              </div>

              <Button type="submit" disabled={submittingComplaint} className="w-full">
                <Send className="h-3.5 w-3.5" />
                {submittingComplaint ? 'Sending to School Administrator...' : 'Send Complaint to School Administrator'}
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-6 p-6 space-y-4">
            <h3 className="text-base font-semibold">Submitted Complaints &amp; Administrator Replies</h3>
            {myComplaints.length === 0 ? (
              <p className="text-xs text-slate-500">
                No complaints submitted yet. Any message sent using the Complaint Box appears here with its review status and official reply.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                {myComplaints.map((c) => (
                  <div key={c.id} className="py-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{c.subject}</span>
                      <span
                        className={`font-semibold capitalize ${
                          c.status === 'resolved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : c.status === 'in_review'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {c.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {c.category} · Student: {c.studentName} · {formatDate(c.createdAt)}
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{c.message}</p>
                    {c.adminReply && (
                      <div className="mt-1.5 rounded-lg bg-emerald-50/80 px-3 py-2 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <strong>School Administrator Reply:</strong> {c.adminReply}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};
