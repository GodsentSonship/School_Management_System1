import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  FileDown,
  ImagePlus,
  KeyRound,
  Link2,
  Mail,
  PauseCircle,
  Plus,
  Shield,
  Trash2,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AuditLog,
  BoardingHouse,
  BookIssue,
  ClassRoom,
  Employee,
  InventoryAsset,
  LearningMaterial,
  LibraryBook,
  ModuleKey,
  PayrollRun,
  PortalInvite,
  School,
  SchoolMember,
  StaffApplication,
  Student,
  Subject,
  TransportVehicle,
  WelfareClinicRecord,
} from '../../types/edugap';
import {
  ALL_MODULES,
  approveStaffApplication,
  createPortalInvite,
  createStaffRegistrationLink,
  createSupportTicket,
  createTenantRecord,
  listSchoolMembers,
  listSchoolPortalInvites,
  listStaffApplications,
  logAuditEvent,
  rejectStaffApplication,
  revokePortalInvite,
  sendMemberPasswordResetEmail,
  updateSchoolProfile,
  updateSchoolStaffAccess,
  updateTenantRecord,
} from '../../services/edugapService';
import { downloadPayslipPdf } from '../../lib/pdfService';
import { formatDate, formatMoney, getInitials, readAndCompressImageFile } from '../../lib/utils';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';

interface HrPayrollOperationsModuleProps {
  activeSection:
    | 'hr_payroll'
    | 'library'
    | 'inventory'
    | 'transport'
    | 'boarding'
    | 'elearning'
    | 'welfare_clinic'
    | 'settings';
  school: School;
  employees: Employee[];
  payrollRuns: PayrollRun[];
  libraryBooks: LibraryBook[];
  bookIssues: BookIssue[];
  inventory: InventoryAsset[];
  vehicles: TransportVehicle[];
  boardingHouses: BoardingHouse[];
  learningMaterials: LearningMaterial[];
  welfareRecords: WelfareClinicRecord[];
  auditLogs: AuditLog[];
  students: Student[];
  classes: ClassRoom[];
  subjects: Subject[];
  actorUid: string;
  actorEmail: string;
}

export const HrPayrollOperationsModule: React.FC<HrPayrollOperationsModuleProps> = ({
  activeSection,
  school,
  employees,
  payrollRuns,
  libraryBooks,
  bookIssues,
  inventory,
  vehicles,
  boardingHouses,
  learningMaterials,
  welfareRecords,
  auditLogs,
  students,
  classes,
  subjects,
  actorUid,
  actorEmail,
}) => {
  const [notice, setNotice] = useState('');

  // HR & Payroll states
  const [empForm, setEmpForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    category: 'Teaching' as 'Teaching' | 'Non-Teaching',
    roleTitle: 'Subject Teacher',
    department: 'Academics',
    basicSalary: 2500,
    allowances: 300,
    deductions: 250,
    paymentMethod: 'Bank Transfer' as Employee['paymentMethod'],
    accountDetails: '',
  });
  const [editingTeacher, setEditingTeacher] = useState<Employee | null>(null);
  const [teacherSubjectIds, setTeacherSubjectIds] = useState<string[]>([]);
  const [teacherClassIds, setTeacherClassIds] = useState<string[]>([]);
  const [payrollMonth, setPayrollMonth] = useState(new Date().toISOString().slice(0, 7));

  // Library states
  const [bookForm, setBookForm] = useState({ isbn: '', title: '', author: '', publisher: '', category: 'Textbook', totalCopies: 10 });
  const [issueForm, setIssueForm] = useState({ bookId: libraryBooks[0]?.id || '', studentId: students[0]?.id || '' });

  // Inventory states
  const [assetForm, setAssetForm] = useState({ name: '', category: 'Furniture', location: 'Main Block', quantity: 20, reorderLevel: 5, unitCost: 350, supplierName: 'Accra Supplies Ltd' });

  // Transport & Boarding states
  const [vehicleForm, setVehicleForm] = useState({ registrationNumber: '', model: 'Coaster Bus', capacity: 32, driverName: '', driverPhone: '', routeName: '', termFee: 450 });
  const [houseForm, setHouseForm] = useState({ name: '', gender: 'Male' as 'Male' | 'Female' | 'Mixed', houseMasterName: '', totalBeds: 60, termBoardingFee: 1200 });

  // E-Learning states
  const [matForm, setMatForm] = useState({
    title: '',
    subjectId: subjects[0]?.id || '',
    classId: classes[0]?.id || '',
    type: 'PDF Note' as LearningMaterial['type'],
    description: '',
    resourceUrl: '',
    quizPrompt: '',
    optA: '',
    optB: '',
    optC: '',
    correctIndex: 0,
  });

  // Welfare states
  const [welfareForm, setWelfareForm] = useState({
    studentId: students[0]?.id || '',
    recordType: 'Clinic Visit' as WelfareClinicRecord['recordType'],
    summary: '',
    actionTaken: '',
  });

  // Settings & Support
  const [enabledModules, setEnabledModules] = useState<ModuleKey[]>(school.enabledModules);
  const [smsSenderId, setSmsSenderId] = useState(school.smsSenderId || 'EDUGAP');
  const [smsEnabled, setSmsEnabled] = useState<boolean>(school.smsEnabled ?? true);
  const [smsTargets, setSmsTargets] = useState<string[]>(
    school.smsNotificationTargets || ['parents', 'teachers']
  );
  const [hubtelPosId, setHubtelPosId] = useState(school.hubtelPosId || '');
  const [momoMerchantCode, setMomoMerchantCode] = useState(school.momoMerchantCode || '');
  const [ticketForm, setTicketForm] = useState({ subject: '', message: '', priority: 'medium' as 'low' | 'medium' | 'high' });

  // Portal Access & Sign-Up Setup state
  const [allowTeacherSignup, setAllowTeacherSignup] = useState<boolean>(school.allowTeacherSignup ?? true);
  const [allowParentSignup, setAllowParentSignup] = useState<boolean>(school.allowParentSignup ?? true);
  const [allowStudentSignup, setAllowStudentSignup] = useState<boolean>(school.allowStudentSignup ?? true);
  const [portalInvites, setPortalInvites] = useState<PortalInvite[]>([]);
  const [schoolMembers, setSchoolMembers] = useState<SchoolMember[]>([]);
  const [staffApplications, setStaffApplications] = useState<StaffApplication[]>([]);
  const [staffLinkModalOpen, setStaffLinkModalOpen] = useState(false);
  const [staffLinkForm, setStaffLinkForm] = useState({
    defaultRole: 'Teacher' as PortalInvite['role'],
    expiresInDays: 7,
    singleUse: false,
    maxUses: 20,
    requiredFields: ['fullName', 'gender', 'phone', 'email', 'department', 'position', 'qualification', 'photoUrl'],
  });
  const [latestJoinLink, setLatestJoinLink] = useState('');
  const [generatingJoinLink, setGeneratingJoinLink] = useState(false);
  const [staffRoleChoice, setStaffRoleChoice] = useState<Record<string, PortalInvite['role']>>({});
  const [staffAppBusyId, setStaffAppBusyId] = useState('');
  const [rejectingStaffApp, setRejectingStaffApp] = useState<StaffApplication | null>(null);
  const [staffRejectReason, setStaffRejectReason] = useState('');
  const [inviteForm, setInviteForm] = useState({
    role: 'Teacher' as PortalInvite['role'],
    targetName: '',
    targetPhone: '',
    targetEmail: '',
    employeeId: '',
    linkedStudentIds: [] as string[],
    sendSms: true,
  });
  const [generatedSignupUrl, setGeneratedSignupUrl] = useState('');
  const [issuingInvite, setIssuingInvite] = useState(false);

  const loadPortalSetupData = async () => {
    try {
      const [invs, mems, staffApps] = await Promise.all([
        listSchoolPortalInvites(school.id),
        listSchoolMembers(school.id),
        listStaffApplications(school.id).catch(() => [] as StaffApplication[]),
      ]);
      setPortalInvites(invs);
      setSchoolMembers(mems);
      setStaffApplications(staffApps);
    } catch {
      // ignore if restricted
    }
  };

  useEffect(() => {
    setEnabledModules(school.enabledModules);
    setSmsSenderId(school.smsSenderId || 'EDUGAP');
    setSmsEnabled(school.smsEnabled ?? true);
    setSmsTargets(school.smsNotificationTargets || ['parents', 'teachers']);
    setAllowTeacherSignup(school.allowTeacherSignup ?? true);
    setAllowParentSignup(school.allowParentSignup ?? true);
    setAllowStudentSignup(school.allowStudentSignup ?? true);
  }, [
    school.id,
    school.enabledModules,
    school.smsSenderId,
    school.smsEnabled,
    school.smsNotificationTargets,
    school.allowTeacherSignup,
    school.allowParentSignup,
    school.allowStudentSignup,
  ]);

  useEffect(() => {
    if (activeSection === 'settings' || activeSection === 'hr_payroll') {
      loadPortalSetupData();
    }
  }, [school.id, activeSection]);

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.fullName.trim()) return;
    await createTenantRecord(school.id, 'employees', {
      employeeCode: `${school.schoolCode}-STF-${String(employees.length + 1).padStart(2, '0')}`,
      ...empForm,
      qualification: 'Degree / Professional Cert',
      contractType: 'Full-Time',
      hireDate: new Date().toISOString().slice(0, 10),
      subjectIds: [],
      status: 'active',
      leaveBalanceDays: 20,
    });
    setEmpForm({ ...empForm, fullName: '', email: '', phone: '', accountDetails: '' });
    setNotice('Staff member registered.');
  };

  const handleRunPayroll = async () => {
    const activeStaff = employees.filter((e) => e.status === 'active');
    if (activeStaff.length === 0) return;
    const items = activeStaff.map((emp) => {
      const netPay = Math.max(0, Number(emp.basicSalary) + Number(emp.allowances) - Number(emp.deductions));
      return {
        employeeId: emp.id,
        employeeName: emp.fullName,
        basic: Number(emp.basicSalary),
        allowances: Number(emp.allowances),
        deductions: Number(emp.deductions),
        netPay,
        paymentMethod: emp.paymentMethod,
      };
    });
    const totalGross = items.reduce((s, i) => s + i.basic + i.allowances, 0);
    const totalDeductions = items.reduce((s, i) => s + i.deductions, 0);
    const totalNet = items.reduce((s, i) => s + i.netPay, 0);

    await createTenantRecord(school.id, 'payrollRuns', {
      month: payrollMonth,
      totalGross,
      totalDeductions,
      totalNet,
      staffCount: items.length,
      status: 'approved',
      items,
    });
    await createTenantRecord(school.id, 'journalEntries', {
      entryNumber: `PAY-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString().slice(0, 10),
      description: `Monthly Payroll Batch (${payrollMonth})`,
      reference: payrollMonth,
      lines: [
        { accountCode: '5010', accountName: 'Staff Salaries & Payroll Expense', debit: totalNet, credit: 0 },
        { accountCode: '1020', accountName: 'School Bank Account', debit: 0, credit: totalNet },
      ],
      createdBy: actorEmail,
    });
    setNotice(`Processed payroll for ${items.length} staff (${formatMoney(totalNet, school.currency)}) and posted to General Ledger.`);
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {activeSection === 'hr_payroll' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold">Staff Management, HR &amp; Payroll</h2>
              <p className="text-xs text-slate-500">
                Staff recruitment links, pending approvals, access controls, individualized salaries &amp; payslips
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="gold" onClick={() => setStaffLinkModalOpen(true)}>
                <Link2 className="h-3.5 w-3.5" /> GENERATE STAFF REGISTRATION LINK
              </Button>
              <Input type="month" className="w-40" value={payrollMonth} onChange={(e) => setPayrollMonth(e.target.value)} />
              <Button size="sm" onClick={handleRunPayroll} disabled={employees.length === 0}>
                Process Monthly Payroll
              </Button>
            </div>
          </div>

          {latestJoinLink && (
            <Card className="p-4 border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <strong className="text-emerald-950 dark:text-emerald-200">
                  Staff Registration Link Ready (Share via WhatsApp / Email / SMS)
                </strong>
                <button type="button" onClick={() => setLatestJoinLink('')} className="text-slate-500 cursor-pointer">
                  Dismiss
                </button>
              </div>
              <div className="flex items-center gap-2">
                <Input readOnly value={latestJoinLink} className="font-mono text-[11px] h-8" />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigator.clipboard?.writeText(latestJoinLink)}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
              </div>
            </Card>
          )}

          {/* Pending Staff Approvals & Recruitment Links */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-7 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-600" />
                    Pending Staff Approvals ({staffApplications.filter((a) => a.status === 'pending').length})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Staff registering via invitation links stay locked until verified and approved here.
                  </p>
                </div>
              </div>
              {staffApplications.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No staff registration applications submitted yet. Click &ldquo;GENERATE STAFF REGISTRATION LINK&rdquo; above to invite teachers or non-teaching staff.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto text-xs">
                  {staffApplications.map((app) => {
                    const selectedRole =
                      staffRoleChoice[app.id] ||
                      (app.employmentCategory === 'Teaching' ? 'Teacher' : 'Non-Teaching Staff');
                    return (
                      <div key={app.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {app.photoUrl ? (
                            <img src={app.photoUrl} alt={app.fullName} className="h-10 w-10 rounded-lg object-cover border border-slate-200 shrink-0" />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {getInitials(app.fullName)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-950 dark:text-white truncate">
                              {app.fullName} · <span className="text-emerald-800 dark:text-emerald-400">{app.position}</span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {app.employmentCategory} · {app.department} · {app.qualification || 'No qual. listed'}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {app.email} · {app.phone}
                            </div>
                          </div>
                        </div>

                        {app.status === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <Select
                              className="h-8 w-40 text-xs"
                              value={selectedRole}
                              onChange={(e) =>
                                setStaffRoleChoice({
                                  ...staffRoleChoice,
                                  [app.id]: e.target.value as PortalInvite['role'],
                                })
                              }
                            >
                              <option value="Teacher">Teacher</option>
                              <option value="Class Teacher">Class Teacher</option>
                              <option value="Accountant">Accountant</option>
                              <option value="Bursar">Bursar</option>
                              <option value="Assistant Administrator">Assistant Administrator</option>
                              <option value="Non-Teaching Staff">Non-Teaching Staff</option>
                            </Select>
                            <Button
                              size="sm"
                              disabled={staffAppBusyId === app.id}
                              onClick={async () => {
                                setStaffAppBusyId(app.id);
                                try {
                                  const res = await approveStaffApplication({
                                    school,
                                    application: app,
                                    assignedRole: selectedRole,
                                    existingEmployeeCount: employees.length,
                                    actorUid,
                                    actorEmail,
                                  });
                                  await loadPortalSetupData();
                                  setNotice(
                                    `Approved ${app.fullName} as ${selectedRole}. SMS status: ${res.smsResult.status}.`
                                  );
                                } finally {
                                  setStaffAppBusyId('');
                                }
                              }}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setRejectingStaffApp(app);
                                setStaffRejectReason('');
                              }}
                            >
                              <XCircle className="h-3.5 w-3.5 text-red-600" />
                            </Button>
                          </div>
                        ) : (
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded capitalize shrink-0 ${
                              app.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                            }`}
                          >
                            {app.status}{app.approvedRole ? ` (${app.approvedRole})` : ''}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card className="lg:col-span-5 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Active Staff Join Links</h3>
                <Button size="sm" variant="outline" onClick={() => setStaffLinkModalOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> New Link
                </Button>
              </div>
              {portalInvites.filter((inv) => inv.inviteType === 'staff_join_link').length === 0 ? (
                <p className="text-xs text-slate-500">No staff registration links generated yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto text-xs">
                  {portalInvites
                    .filter((inv) => inv.inviteType === 'staff_join_link')
                    .map((inv) => {
                      const joinUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/join-school/${inv.id}`;
                      return (
                        <div key={inv.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{inv.targetName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              Uses: {inv.usageCount ?? 0}/{inv.maxUses ?? '∞'} · {inv.status} · Exp:{' '}
                              {(inv.expiresAt || '').slice(0, 10) || '—'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => navigator.clipboard?.writeText(joinUrl)}
                            >
                              <Copy className="h-3 w-3" />
                            </Button>
                            {inv.status === 'pending' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={async () => {
                                  await revokePortalInvite(inv.id);
                                  await loadPortalSetupData();
                                  setNotice('Staff registration link revoked.');
                                }}
                              >
                                <Trash2 className="h-3 w-3 text-red-600" />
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

          <Card className="p-5">
            <h3 className="text-sm font-semibold mb-3">Register Staff Member</h3>
            <form onSubmit={handleAddEmployee} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <Input required placeholder="Full Name" value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} />
              <Input type="email" placeholder="Staff Email (for Portal Login)" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} />
              <Input placeholder="Phone Number" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} />
              <Input placeholder="Role Title" value={empForm.roleTitle} onChange={(e) => setEmpForm({ ...empForm, roleTitle: e.target.value })} />
              <Select value={empForm.category} onChange={(e) => setEmpForm({ ...empForm, category: e.target.value as 'Teaching' | 'Non-Teaching' })}>
                <option value="Teaching">Teaching Staff</option>
                <option value="Non-Teaching">Non-Teaching Staff</option>
              </Select>
              <Select value={empForm.paymentMethod} onChange={(e) => setEmpForm({ ...empForm, paymentMethod: e.target.value as Employee['paymentMethod'] })}>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="MTN MoMo">MTN MoMo</option>
                <option value="Telecel Cash">Telecel Cash</option>
                <option value="Cash">Cash</option>
              </Select>
              <Input type="number" placeholder="Basic Salary" value={empForm.basicSalary} onChange={(e) => setEmpForm({ ...empForm, basicSalary: Number(e.target.value) })} />
              <Input type="number" placeholder="Allowances" value={empForm.allowances} onChange={(e) => setEmpForm({ ...empForm, allowances: Number(e.target.value) })} />
              <Input type="number" placeholder="Deductions" value={empForm.deductions} onChange={(e) => setEmpForm({ ...empForm, deductions: Number(e.target.value) })} />
              <Button type="submit" className="sm:col-span-3"><Plus className="h-3.5 w-3.5" /> Add Staff</Button>
            </form>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-3">Staff ID &amp; Name</th>
                  <th className="px-4 py-3">Department / Role</th>
                  <th className="px-4 py-3">Portal Assignments</th>
                  <th className="px-4 py-3">Disbursement</th>
                  <th className="px-4 py-3 text-right">Net Salary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {employees.map((emp) => {
                  const homeroomCount = classes.filter((c) => c.classTeacherId === emp.id || c.classTeacherIds?.includes(emp.id)).length;
                  const subjectCount = subjects.filter((s) => s.teacherId === emp.id || s.teacherIds?.includes(emp.id) || emp.subjectIds?.includes(s.id)).length;
                  return (
                    <tr key={emp.id}>
                      <td className="px-4 py-3 font-medium">
                        {emp.fullName}
                        <div className="font-mono text-[11px] text-slate-500">{emp.employeeCode} · {emp.category}</div>
                        {emp.email && <div className="text-[11px] text-slate-500">{emp.email}</div>}
                      </td>
                      <td className="px-4 py-3">{emp.roleTitle} · {emp.department}</td>
                      <td className="px-4 py-3">
                        {emp.category === 'Teaching' ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-slate-600 dark:text-slate-300">
                              {homeroomCount} class · {subjectCount} subjects
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingTeacher(emp);
                                const linkedSubjs = new Set<string>(emp.subjectIds || []);
                                subjects.forEach((s) => {
                                  if (s.teacherId === emp.id || s.teacherIds?.includes(emp.id)) linkedSubjs.add(s.id);
                                });
                                const linkedClasses = new Set<string>(emp.assignedClassIds || []);
                                classes.forEach((c) => {
                                  if (c.classTeacherId === emp.id || c.classTeacherIds?.includes(emp.id)) linkedClasses.add(c.id);
                                });
                                setTeacherSubjectIds(Array.from(linkedSubjs));
                                setTeacherClassIds(Array.from(linkedClasses));
                              }}
                            >
                              Assign Classes &amp; Subjects
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                const res = await createPortalInvite({
                                  school,
                                  role: homeroomCount > 0 ? 'Class Teacher' : 'Teacher',
                                  targetName: emp.fullName,
                                  targetPhone: emp.phone,
                                  targetEmail: emp.email,
                                  employeeId: emp.id,
                                  createdByUid: actorUid,
                                  sendSms: Boolean(emp.phone?.trim()),
                                });
                                await navigator.clipboard?.writeText(res.signupUrl).catch(() => {});
                                await loadPortalSetupData();
                                setNotice(
                                  `Teacher portal sign-up link created & copied for ${emp.fullName}: ${res.signupUrl}${
                                    res.smsResult?.status === 'delivered' ? ' (SMS sent)' : ''
                                  }`
                                );
                              }}
                            >
                              <Link2 className="h-3.5 w-3.5" /> Signup Link
                            </Button>
                          </div>
                        ) : (
                          <span className="text-slate-400">Non-teaching</span>
                        )}
                      </td>
                      <td className="px-4 py-3">{emp.paymentMethod}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                        {formatMoney(emp.basicSalary + emp.allowances - emp.deductions, school.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <Modal
            open={Boolean(editingTeacher)}
            onClose={() => setEditingTeacher(null)}
            title={editingTeacher ? `Teacher Access Assignments · ${editingTeacher.fullName}` : ''}
            subtitle="Grant Teacher Portal access to assigned homeroom classes and classes where their subjects are taught"
          >
            {editingTeacher && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-xs font-semibold mb-2">Assigned Classes (Class Teacher / Direct Class Access)</h4>
                  {classes.length === 0 ? (
                    <p className="text-xs text-slate-500">No classes created yet.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {classes.map((cls) => {
                        const checked = teacherClassIds.includes(cls.id);
                        return (
                          <label key={cls.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs cursor-pointer dark:border-slate-800">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setTeacherClassIds(
                                  e.target.checked
                                    ? [...teacherClassIds, cls.id]
                                    : teacherClassIds.filter((id) => id !== cls.id)
                                )
                              }
                            />
                            <span>{cls.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-semibold mb-2">Assigned Subjects Taught</h4>
                  {subjects.length === 0 ? (
                    <p className="text-xs text-slate-500">No subjects uploaded yet. Upload subjects in Academics first.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto">
                      {subjects.map((sub) => {
                        const checked = teacherSubjectIds.includes(sub.id);
                        return (
                          <label key={sub.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs cursor-pointer dark:border-slate-800">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setTeacherSubjectIds(
                                  e.target.checked
                                    ? [...teacherSubjectIds, sub.id]
                                    : teacherSubjectIds.filter((id) => id !== sub.id)
                                )
                              }
                            />
                            <span className="font-mono text-slate-500">{sub.code}</span>
                            <span className="truncate">{sub.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setEditingTeacher(null)}>Cancel</Button>
                  <Button
                    onClick={async () => {
                      await updateTenantRecord(school.id, 'employees', editingTeacher.id, {
                        subjectIds: teacherSubjectIds,
                        assignedClassIds: teacherClassIds,
                      });
                      for (const cls of classes) {
                        const shouldBeClassTeacher = teacherClassIds.includes(cls.id);
                        const prevTeachers = new Set<string>(cls.classTeacherIds || []);
                        if (cls.classTeacherId) prevTeachers.add(cls.classTeacherId);
                        if (shouldBeClassTeacher) {
                          prevTeachers.add(editingTeacher.id);
                          await updateTenantRecord(school.id, 'classes', cls.id, {
                            classTeacherId: cls.classTeacherId || editingTeacher.id,
                            classTeacherIds: Array.from(prevTeachers),
                          });
                        } else if (prevTeachers.has(editingTeacher.id)) {
                          prevTeachers.delete(editingTeacher.id);
                          const remaining = Array.from(prevTeachers);
                          await updateTenantRecord(school.id, 'classes', cls.id, {
                            classTeacherId: remaining[0] || '',
                            classTeacherIds: remaining,
                          });
                        }
                      }
                      for (const sub of subjects) {
                        const shouldTeach = teacherSubjectIds.includes(sub.id);
                        const prevTeachers = new Set<string>(sub.teacherIds || []);
                        if (sub.teacherId) prevTeachers.add(sub.teacherId);
                        if (shouldTeach) {
                          prevTeachers.add(editingTeacher.id);
                          await updateTenantRecord(school.id, 'subjects', sub.id, {
                            teacherId: sub.teacherId || editingTeacher.id,
                            teacherIds: Array.from(prevTeachers),
                          });
                        } else if (prevTeachers.has(editingTeacher.id)) {
                          prevTeachers.delete(editingTeacher.id);
                          const remaining = Array.from(prevTeachers);
                          await updateTenantRecord(school.id, 'subjects', sub.id, {
                            teacherId: remaining[0] || '',
                            teacherIds: remaining,
                          });
                        }
                      }
                      setNotice(`Updated class and subject access for ${editingTeacher.fullName}.`);
                      setEditingTeacher(null);
                    }}
                  >
                    Save Assignments
                  </Button>
                </div>
              </div>
            )}
          </Modal>

          {payrollRuns.length > 0 && (
            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold">Payroll Runs &amp; Payslips</h3>
              {payrollRuns.map((run) => (
                <div key={run.id} className="border border-slate-200 rounded-lg p-4 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>Batch {run.month} · {run.staffCount} staff</span>
                    <span className="font-mono tabular-nums">Net Total: {formatMoney(run.totalNet, school.currency)}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {run.items.map((item) => (
                      <Button
                        key={item.employeeId}
                        size="sm"
                        variant="outline"
                        onClick={() => downloadPayslipPdf(school, run, item, employees.find((e) => e.id === item.employeeId))}
                      >
                        <FileDown className="h-3.5 w-3.5" /> {item.employeeName} Payslip
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
            </Card>
          )}

          {/* Staff Portal Access, Role & Password Security Controls */}
          <Card className="p-5 space-y-3">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Shield className="h-4 w-4 text-emerald-800 dark:text-emerald-400" />
                Staff Portal Access &amp; Security Controls
              </h3>
              <p className="text-[11px] text-slate-500">
                Suspend, reactivate, update staff roles, or send password reset emails for verified school staff accounts.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                  <tr>
                    <th className="px-4 py-2.5">Staff Member</th>
                    <th className="px-4 py-2.5">Assigned Role</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Security Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {schoolMembers.filter((m) => m.role !== 'Parent' && m.role !== 'Student').length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-4 text-center text-slate-500">
                        No activated staff portal accounts yet.
                      </td>
                    </tr>
                  ) : (
                    schoolMembers
                      .filter((m) => m.role !== 'Parent' && m.role !== 'Student')
                      .map((mem) => (
                        <tr key={mem.uid}>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold">{mem.displayName}</div>
                            <div className="font-mono text-[11px] text-slate-500">{mem.email}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            <Select
                              className="h-8 w-44 text-xs"
                              value={mem.role}
                              disabled={mem.uid === actorUid}
                              onChange={async (e) => {
                                await updateSchoolStaffAccess({
                                  schoolId: school.id,
                                  memberUid: mem.uid,
                                  role: e.target.value,
                                  actorUid,
                                  actorEmail,
                                });
                                await loadPortalSetupData();
                                setNotice(`Updated role for ${mem.displayName} to ${e.target.value}.`);
                              }}
                            >
                              <option value="School Administrator">School Administrator</option>
                              <option value="Assistant Administrator">Assistant Administrator</option>
                              <option value="Teacher">Teacher</option>
                              <option value="Class Teacher">Class Teacher</option>
                              <option value="Accountant">Accountant</option>
                              <option value="Bursar">Bursar</option>
                              <option value="Non-Teaching Staff">Non-Teaching Staff</option>
                            </Select>
                          </td>
                          <td className="px-4 py-2.5 capitalize font-medium">{mem.status}</td>
                          <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                            {mem.email && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={async () => {
                                  const msg = await sendMemberPasswordResetEmail(school.id, mem.uid);
                                  setNotice(msg);
                                }}
                              >
                                <Mail className="h-3.5 w-3.5" /> Reset Password
                              </Button>
                            )}
                            {mem.uid !== actorUid && (
                              mem.status === 'suspended' ? (
                                <Button
                                  size="sm"
                                  onClick={async () => {
                                    await updateSchoolStaffAccess({
                                      schoolId: school.id,
                                      memberUid: mem.uid,
                                      employeeId: mem.employeeId,
                                      status: 'active',
                                      actorUid,
                                      actorEmail,
                                    });
                                    await loadPortalSetupData();
                                    setNotice(`Reactivated portal access for ${mem.displayName}.`);
                                  }}
                                >
                                  Reactivate
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={async () => {
                                    await updateSchoolStaffAccess({
                                      schoolId: school.id,
                                      memberUid: mem.uid,
                                      employeeId: mem.employeeId,
                                      status: 'suspended',
                                      actorUid,
                                      actorEmail,
                                    });
                                    await loadPortalSetupData();
                                    setNotice(`Suspended portal access for ${mem.displayName}.`);
                                  }}
                                >
                                  <PauseCircle className="h-3.5 w-3.5 text-amber-600" /> Suspend
                                </Button>
                              )
                            )}
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Generate Staff Registration Link Modal */}
          <Modal
            open={staffLinkModalOpen}
            onClose={() => setStaffLinkModalOpen(false)}
            title="Generate Staff Registration Link"
            subtitle="Configure expiration, usage limit, and compulsory fields for /join-school/ recruitment links"
            maxWidth="max-w-lg"
          >
            <form
              className="space-y-4 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                setGeneratingJoinLink(true);
                try {
                  const res = await createStaffRegistrationLink({
                    school,
                    defaultRole: staffLinkForm.defaultRole,
                    expiresInDays: staffLinkForm.expiresInDays,
                    singleUse: staffLinkForm.singleUse,
                    maxUses: staffLinkForm.singleUse ? 1 : staffLinkForm.maxUses,
                    requiredFields: staffLinkForm.requiredFields,
                    createdByUid: actorUid,
                    actorEmail,
                  });
                  setLatestJoinLink(res.joinUrl);
                  await navigator.clipboard?.writeText(res.joinUrl).catch(() => {});
                  await loadPortalSetupData();
                  setStaffLinkModalOpen(false);
                  setNotice(`Staff registration link generated & copied: ${res.joinUrl}`);
                } finally {
                  setGeneratingJoinLink(false);
                }
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Link Mode</label>
                  <Select
                    value={staffLinkForm.singleUse ? 'single' : 'multi'}
                    onChange={(e) => setStaffLinkForm({ ...staffLinkForm, singleUse: e.target.value === 'single' })}
                  >
                    <option value="multi">Multi-Use (Bulk Recruitment)</option>
                    <option value="single">Single-Use (One Staff Member)</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Link Expiration</label>
                  <Select
                    value={staffLinkForm.expiresInDays}
                    onChange={(e) => setStaffLinkForm({ ...staffLinkForm, expiresInDays: Number(e.target.value) })}
                  >
                    <option value={1}>1 Day (24 Hours)</option>
                    <option value={7}>7 Days</option>
                    <option value={14}>14 Days</option>
                    <option value={30}>30 Days</option>
                  </Select>
                </div>
                {!staffLinkForm.singleUse && (
                  <div>
                    <label className="block font-medium mb-1">Maximum Submissions</label>
                    <Input
                      type="number"
                      min={2}
                      max={500}
                      value={staffLinkForm.maxUses}
                      onChange={(e) => setStaffLinkForm({ ...staffLinkForm, maxUses: Number(e.target.value) })}
                    />
                  </div>
                )}
                <div>
                  <label className="block font-medium mb-1">Default Role Hint</label>
                  <Select
                    value={staffLinkForm.defaultRole}
                    onChange={(e) => setStaffLinkForm({ ...staffLinkForm, defaultRole: e.target.value as PortalInvite['role'] })}
                  >
                    <option value="Teacher">Teacher</option>
                    <option value="Class Teacher">Class Teacher</option>
                    <option value="Non-Teaching Staff">Non-Teaching Staff</option>
                    <option value="Accountant">Accountant</option>
                  </Select>
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1.5">Compulsory Fields on Staff Application Form</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'photoUrl', label: 'Profile Photo' },
                    { key: 'dateOfBirth', label: 'Date of Birth' },
                    { key: 'address', label: 'Residential Address' },
                    { key: 'staffIdCode', label: 'Existing Staff ID' },
                    { key: 'qualification', label: 'Qualification' },
                  ].map((fld) => {
                    const checked = staffLinkForm.requiredFields.includes(fld.key);
                    return (
                      <label key={fld.key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setStaffLinkForm({
                              ...staffLinkForm,
                              requiredFields: e.target.checked
                                ? [...staffLinkForm.requiredFields, fld.key]
                                : staffLinkForm.requiredFields.filter((x) => x !== fld.key),
                            })
                          }
                        />
                        <span>{fld.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => setStaffLinkModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={generatingJoinLink}>
                  {generatingJoinLink ? 'Generating...' : 'Create Registration Link'}
                </Button>
              </div>
            </form>
          </Modal>

          {/* Reject Staff Application Reason Modal */}
          <Modal
            open={Boolean(rejectingStaffApp)}
            onClose={() => setRejectingStaffApp(null)}
            title={`Reject Staff Application · ${rejectingStaffApp?.fullName || ''}`}
            maxWidth="max-w-md"
          >
            {rejectingStaffApp && (
              <div className="space-y-3 text-xs">
                <Textarea
                  placeholder="Optional reason for rejecting this staff application..."
                  value={staffRejectReason}
                  onChange={(e) => setStaffRejectReason(e.target.value)}
                />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setRejectingStaffApp(null)}>
                    Cancel
                  </Button>
                  <Button
                    variant="danger"
                    onClick={async () => {
                      await rejectStaffApplication({
                        school,
                        application: rejectingStaffApp,
                        reason: staffRejectReason.trim(),
                        actorUid,
                        actorEmail,
                      });
                      setRejectingStaffApp(null);
                      await loadPortalSetupData();
                      setNotice(`Rejected staff application for ${rejectingStaffApp.fullName}.`);
                    }}
                  >
                    Confirm Reject
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        </div>
      )}

      {activeSection === 'library' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <h2 className="font-display text-lg font-bold">Library Catalog</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!bookForm.title.trim()) return;
                await createTenantRecord(school.id, 'libraryBooks', {
                  ...bookForm,
                  availableCopies: bookForm.totalCopies,
                });
                setBookForm({ ...bookForm, isbn: '', title: '', author: '' });
                setNotice('Book added to library stock.');
              }}
              className="grid grid-cols-2 gap-2"
            >
              <Input placeholder="ISBN" value={bookForm.isbn} onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })} />
              <Input required placeholder="Book Title" value={bookForm.title} onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })} />
              <Input placeholder="Author" value={bookForm.author} onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })} />
              <Input type="number" placeholder="Copies" value={bookForm.totalCopies} onChange={(e) => setBookForm({ ...bookForm, totalCopies: Number(e.target.value) })} />
              <Button type="submit" className="col-span-2">Register Book</Button>
            </form>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {libraryBooks.map((b) => (
                <div key={b.id} className="flex justify-between py-2.5">
                  <span><strong>{b.title}</strong> · {b.author}</span>
                  <span className="font-mono tabular-nums">{b.availableCopies}/{b.totalCopies} avail</span>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="font-display text-lg font-bold">Book Borrowing &amp; Returns</h2>
            <div className="flex gap-2">
              <Select value={issueForm.bookId} onChange={(e) => setIssueForm({ ...issueForm, bookId: e.target.value })}>
                <option value="">Select Book</option>
                {libraryBooks.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </Select>
              <Select value={issueForm.studentId} onChange={(e) => setIssueForm({ ...issueForm, studentId: e.target.value })}>
                <option value="">Select Student</option>
                {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
              </Select>
              <Button
                size="sm"
                onClick={async () => {
                  const bk = libraryBooks.find((b) => b.id === issueForm.bookId);
                  const st = students.find((s) => s.id === issueForm.studentId);
                  if (!bk || !st || bk.availableCopies <= 0) return;
                  await createTenantRecord(school.id, 'bookIssues', {
                    bookId: bk.id,
                    bookTitle: bk.title,
                    studentId: st.id,
                    studentName: `${st.firstName} ${st.lastName}`,
                    issuedDate: new Date().toISOString().slice(0, 10),
                    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
                    status: 'borrowed',
                    fineAmount: 0,
                  });
                  await updateTenantRecord(school.id, 'libraryBooks', bk.id, { availableCopies: bk.availableCopies - 1 });
                  setNotice(`Issued "${bk.title}" to ${st.firstName}.`);
                }}
              >
                Issue
              </Button>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {bookIssues.map((iss) => (
                <div key={iss.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-medium">{iss.bookTitle} → {iss.studentName}</div>
                    <div className="text-slate-500">Due: {iss.dueDate} · Status: {iss.status}</div>
                  </div>
                  {iss.status === 'borrowed' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await updateTenantRecord(school.id, 'bookIssues', iss.id, {
                          status: 'returned',
                          returnedDate: new Date().toISOString().slice(0, 10),
                        });
                        const bk = libraryBooks.find((b) => b.id === iss.bookId);
                        if (bk) await updateTenantRecord(school.id, 'libraryBooks', bk.id, { availableCopies: bk.availableCopies + 1 });
                      }}
                    >
                      Mark Returned
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {activeSection === 'inventory' && (
        <Card className="p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Inventory &amp; Fixed Assets</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!assetForm.name.trim()) return;
              await createTenantRecord(school.id, 'inventory', {
                assetCode: `AST-${Date.now().toString().slice(-5)}`,
                ...assetForm,
                condition: 'Good',
                lastUpdated: new Date().toISOString().slice(0, 10),
              });
              setAssetForm({ ...assetForm, name: '' });
              setNotice('Asset/stock item recorded.');
            }}
            className="grid grid-cols-1 sm:grid-cols-5 gap-2"
          >
            <Input required placeholder="Item / Asset Name" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} />
            <Input placeholder="Location" value={assetForm.location} onChange={(e) => setAssetForm({ ...assetForm, location: e.target.value })} />
            <Input type="number" placeholder="Qty" value={assetForm.quantity} onChange={(e) => setAssetForm({ ...assetForm, quantity: Number(e.target.value) })} />
            <Input type="number" placeholder="Unit Cost" value={assetForm.unitCost} onChange={(e) => setAssetForm({ ...assetForm, unitCost: Number(e.target.value) })} />
            <Button type="submit">Add Asset</Button>
          </form>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {inventory.map((item) => (
              <div key={item.id} className="flex items-center justify-between py-2.5">
                <div>
                  <span className="font-mono font-semibold mr-2">{item.assetCode}</span>
                  <span>{item.name} ({item.location})</span>
                </div>
                <div className="font-mono tabular-nums">
                  Qty: <strong>{item.quantity}</strong> · {formatMoney(item.quantity * item.unitCost, school.currency)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {activeSection === 'transport' && (
        <Card className="p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Transport Fleet &amp; Routes</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!vehicleForm.registrationNumber.trim()) return;
              await createTenantRecord(school.id, 'vehicles', {
                ...vehicleForm,
                assignedStudentIds: [],
                fuelSpendMonth: 0,
                status: 'active',
              });
              setVehicleForm({ ...vehicleForm, registrationNumber: '', driverName: '', routeName: '' });
              setNotice('Vehicle and route registered.');
            }}
            className="grid grid-cols-1 sm:grid-cols-5 gap-2"
          >
            <Input required placeholder="Reg No (GR-4421-24)" value={vehicleForm.registrationNumber} onChange={(e) => setVehicleForm({ ...vehicleForm, registrationNumber: e.target.value })} />
            <Input placeholder="Driver Name" value={vehicleForm.driverName} onChange={(e) => setVehicleForm({ ...vehicleForm, driverName: e.target.value })} />
            <Input placeholder="Route (East Legon - Airport)" value={vehicleForm.routeName} onChange={(e) => setVehicleForm({ ...vehicleForm, routeName: e.target.value })} />
            <Input type="number" placeholder="Term Fee" value={vehicleForm.termFee} onChange={(e) => setVehicleForm({ ...vehicleForm, termFee: Number(e.target.value) })} />
            <Button type="submit">Add Bus Route</Button>
          </form>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {vehicles.map((v) => (
              <div key={v.id} className="flex items-center justify-between py-2.5">
                <div>
                  <strong>{v.registrationNumber}</strong> · {v.routeName} (Driver: {v.driverName})
                </div>
                <span className="font-mono tabular-nums">{formatMoney(v.termFee, school.currency)} / term</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {activeSection === 'boarding' && (
        <Card className="p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Boarding &amp; House Management</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!houseForm.name.trim()) return;
              await createTenantRecord(school.id, 'boardingHouses', {
                ...houseForm,
                occupiedBeds: 0,
                assignedStudentIds: [],
              });
              setHouseForm({ ...houseForm, name: '', houseMasterName: '' });
              setNotice('Boarding house registered.');
            }}
            className="grid grid-cols-1 sm:grid-cols-5 gap-2"
          >
            <Input required placeholder="House Name (e.g. Aggrey House)" value={houseForm.name} onChange={(e) => setHouseForm({ ...houseForm, name: e.target.value })} />
            <Select value={houseForm.gender} onChange={(e) => setHouseForm({ ...houseForm, gender: e.target.value as 'Male' | 'Female' | 'Mixed' })}>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Mixed">Mixed</option>
            </Select>
            <Input placeholder="House Master / Mistress" value={houseForm.houseMasterName} onChange={(e) => setHouseForm({ ...houseForm, houseMasterName: e.target.value })} />
            <Input type="number" placeholder="Total Beds" value={houseForm.totalBeds} onChange={(e) => setHouseForm({ ...houseForm, totalBeds: Number(e.target.value) })} />
            <Button type="submit">Create House</Button>
          </form>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {boardingHouses.map((h) => (
              <div key={h.id} className="flex items-center justify-between py-2.5">
                <div><strong>{h.name}</strong> ({h.gender}) · Head: {h.houseMasterName}</div>
                <span className="font-mono tabular-nums">{h.occupiedBeds}/{h.totalBeds} beds · {formatMoney(h.termBoardingFee, school.currency)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {activeSection === 'elearning' && (
        <Card className="p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">E-Learning Materials &amp; Online CBT Quizzes</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!matForm.title.trim()) return;
              await createTenantRecord(school.id, 'learningMaterials', {
                title: matForm.title.trim(),
                subjectId: matForm.subjectId,
                classId: matForm.classId,
                type: matForm.type,
                description: matForm.description,
                resourceUrl: matForm.resourceUrl,
                quizQuestions:
                  matForm.type === 'Online Quiz' && matForm.quizPrompt.trim()
                    ? [
                        {
                          id: 'q1',
                          prompt: matForm.quizPrompt.trim(),
                          options: [matForm.optA || 'Option A', matForm.optB || 'Option B', matForm.optC || 'Option C'],
                          correctIndex: Number(matForm.correctIndex),
                        },
                      ]
                    : [],
                createdBy: actorEmail,
              });
              setMatForm({ ...matForm, title: '', description: '', quizPrompt: '' });
              setNotice('Learning material published to Student Portal.');
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <Input required placeholder="Title" value={matForm.title} onChange={(e) => setMatForm({ ...matForm, title: e.target.value })} />
              <Select value={matForm.type} onChange={(e) => setMatForm({ ...matForm, type: e.target.value as LearningMaterial['type'] })}>
                <option value="PDF Note">PDF Note</option>
                <option value="Video Lesson">Video Lesson</option>
                <option value="Assignment">Assignment</option>
                <option value="Online Quiz">Online Quiz</option>
              </Select>
              <Select value={matForm.classId} onChange={(e) => setMatForm({ ...matForm, classId: e.target.value })}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select value={matForm.subjectId} onChange={(e) => setMatForm({ ...matForm, subjectId: e.target.value })}>
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </div>
            <Input placeholder="Description / Instructions" value={matForm.description} onChange={(e) => setMatForm({ ...matForm, description: e.target.value })} />
            {matForm.type === 'Online Quiz' && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <Input className="sm:col-span-4" placeholder="Objective Question Prompt" value={matForm.quizPrompt} onChange={(e) => setMatForm({ ...matForm, quizPrompt: e.target.value })} />
                <Input placeholder="Option A" value={matForm.optA} onChange={(e) => setMatForm({ ...matForm, optA: e.target.value })} />
                <Input placeholder="Option B" value={matForm.optB} onChange={(e) => setMatForm({ ...matForm, optB: e.target.value })} />
                <Input placeholder="Option C" value={matForm.optC} onChange={(e) => setMatForm({ ...matForm, optC: e.target.value })} />
                <Select value={matForm.correctIndex} onChange={(e) => setMatForm({ ...matForm, correctIndex: Number(e.target.value) })}>
                  <option value={0}>Correct: A</option>
                  <option value={1}>Correct: B</option>
                  <option value={2}>Correct: C</option>
                </Select>
              </div>
            )}
            <Button type="submit" size="sm">Publish to E-Learning</Button>
          </form>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {learningMaterials.map((m) => (
              <div key={m.id} className="py-2.5 flex justify-between">
                <div>
                  <strong>{m.title}</strong> · {m.type}
                  <p className="text-slate-500">{m.description}</p>
                </div>
                <span className="font-mono text-slate-500">{formatDate(m.createdAt)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {activeSection === 'welfare_clinic' && (
        <Card className="p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold">Discipline, Welfare &amp; School Clinic (Staff Restricted)</h2>
            <p className="text-xs text-slate-500">Sensitive student health and behavioural records protected by staff-only Firestore rules.</p>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const stu = students.find((s) => s.id === welfareForm.studentId);
              if (!stu || !welfareForm.summary.trim()) return;
              await createTenantRecord(school.id, 'welfareRecords', {
                studentId: stu.id,
                studentName: `${stu.firstName} ${stu.lastName}`,
                recordType: welfareForm.recordType,
                summary: welfareForm.summary,
                actionTaken: welfareForm.actionTaken,
                parentNotified: true,
                recordedBy: actorEmail,
                date: new Date().toISOString().slice(0, 10),
              });
              setWelfareForm({ ...welfareForm, summary: '', actionTaken: '' });
              setNotice('Restricted welfare/clinic record logged.');
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2"
          >
            <Select value={welfareForm.studentId} onChange={(e) => setWelfareForm({ ...welfareForm, studentId: e.target.value })}>
              {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
            </Select>
            <Select value={welfareForm.recordType} onChange={(e) => setWelfareForm({ ...welfareForm, recordType: e.target.value as WelfareClinicRecord['recordType'] })}>
              <option value="Clinic Visit">Clinic Visit</option>
              <option value="First Aid">First Aid</option>
              <option value="Discipline">Discipline</option>
              <option value="Commendation">Commendation</option>
              <option value="Counselling">Counselling</option>
            </Select>
            <Input required placeholder="Clinical / Incident Summary" value={welfareForm.summary} onChange={(e) => setWelfareForm({ ...welfareForm, summary: e.target.value })} />
            <Button type="submit">Log Record</Button>
          </form>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {welfareRecords.map((w) => (
              <div key={w.id} className="py-2.5 flex justify-between">
                <div><strong>{w.studentName}</strong> · {w.recordType}: {w.summary}</div>
                <span className="font-mono text-slate-500">{w.date}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {activeSection === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-5">
            <h2 className="font-display text-lg font-bold">School Branding, Logo &amp; Module Activation</h2>

            {/* School Logo Upload / Update */}
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                {school.logoUrl ? (
                  <img
                    src={school.logoUrl}
                    alt={`${school.name} logo`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <Building2 className="h-7 w-7 text-slate-400" />
                )}
              </div>
              <div className="flex-1 min-w-[180px] space-y-1.5">
                <div className="text-xs font-semibold">Official School Logo</div>
                <p className="text-[11px] text-slate-500">Shown across portals, ID cards, terminal report cards &amp; invoices.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-800 bg-emerald-900 px-3 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{school.logoUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const logoUrl = await readAndCompressImageFile(file, {
                          maxSize: 256,
                          quality: 0.88,
                          preserveTransparency: true,
                        });
                        await updateSchoolProfile(school.id, { logoUrl });
                        await logAuditEvent(school.id, actorUid, actorEmail, 'LOGO_UPDATED', 'schools', school.id, 'Updated official school logo');
                        setNotice('Official school logo updated across portals and PDF documents.');
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {school.logoUrl && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await updateSchoolProfile(school.id, { logoUrl: '' });
                        setNotice('School logo removed.');
                      }}
                    >
                      <X className="h-3.5 w-3.5" /> Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {ALL_MODULES.map((m) => {
                const active = enabledModules.includes(m.key);
                return (
                  <label key={m.key} className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(e) =>
                        setEnabledModules(
                          e.target.checked
                            ? [...enabledModules, m.key]
                            : enabledModules.filter((k) => k !== m.key)
                        )
                      }
                    />
                    <span>{m.label}</span>
                  </label>
                );
              })}
            </div>
            <Button
              size="sm"
              onClick={async () => {
                await updateSchoolProfile(school.id, { enabledModules });
                await logAuditEvent(school.id, actorUid, actorEmail, 'MODULES_UPDATED', 'schools', school.id, 'Updated active school modules');
                setNotice('School module configuration saved.');
              }}
            >
              Save Module Configuration
            </Button>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">School SMS Sender ID &amp; Default Recipients</h3>
                <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smsEnabled}
                    onChange={(e) => setSmsEnabled(e.target.checked)}
                  />
                  <span>SMS Enabled</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    School Initials / Sender ID (Max 11 alphanumeric chars)
                  </label>
                  <Input
                    maxLength={11}
                    value={smsSenderId}
                    onChange={(e) => setSmsSenderId(e.target.value.replace(/[^a-zA-Z0-9 ]/g, '').toUpperCase())}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500">Approved SMS Targets</label>
                  <div className="flex flex-wrap gap-3 text-xs pt-1">
                    {(['parents', 'teachers', 'others'] as const).map((tgt) => (
                      <label key={tgt} className="flex items-center gap-1.5 capitalize cursor-pointer">
                        <input
                          type="checkbox"
                          checked={smsTargets.includes(tgt)}
                          onChange={() =>
                            setSmsTargets((prev) =>
                              prev.includes(tgt) ? prev.filter((x) => x !== tgt) : [...prev, tgt]
                            )
                          }
                        />
                        <span>{tgt}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const cleaned = smsSenderId.replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11).toUpperCase();
                  if (cleaned.replace(/\s+/g, '').length < 3) {
                    setNotice('Sender ID must be at least 3 alphanumeric characters.');
                    return;
                  }
                  await updateSchoolProfile(school.id, {
                    smsSenderId: cleaned,
                    smsEnabled,
                    smsNotificationTargets: smsTargets,
                  });
                  await logAuditEvent(school.id, actorUid, actorEmail, 'SMS_SETTINGS_UPDATED', 'schools', school.id, `Updated SMS Sender ID to ${cleaned}`);
                  setSmsSenderId(cleaned);
                  setNotice(`Saved SMS configuration (Sender ID: ${cleaned}).`);
                }}
              >
                Save SMS Sender Settings
              </Button>
            </div>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-semibold">Payment Collection Merchant Identifiers</h3>
              <p className="text-[11px] text-slate-500">
                Public merchant routing IDs for fee collections (API secret keys remain strictly in server environment variables).
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Hubtel Merchant POS Sales ID
                  </label>
                  <Input
                    placeholder="e.g. 2021234"
                    value={hubtelPosId}
                    onChange={(e) => setHubtelPosId(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    MTN MoMo Merchant Code / Paybill
                  </label>
                  <Input
                    placeholder="Optional reference code"
                    value={momoMerchantCode}
                    onChange={(e) => setMomoMerchantCode(e.target.value)}
                  />
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await updateSchoolProfile(school.id, {
                    hubtelPosId: hubtelPosId.trim(),
                    momoMerchantCode: momoMerchantCode.trim(),
                  });
                  await logAuditEvent(school.id, actorUid, actorEmail, 'PAYMENT_SETTINGS_UPDATED', 'schools', school.id, 'Updated payment gateway merchant identifiers');
                  setNotice('Saved school payment gateway merchant identifiers.');
                }}
              >
                Save Payment Gateway IDs
              </Button>
            </div>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-semibold">Escalate Support Request to G’GAP Super Admin</h3>
              <Input placeholder="Ticket Subject" value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} />
              <Textarea placeholder="Describe your technical or billing request..." value={ticketForm.message} onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })} />
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  if (!ticketForm.subject.trim() || !ticketForm.message.trim()) return;
                  await createSupportTicket({
                    schoolId: school.id,
                    schoolName: school.name,
                    subject: ticketForm.subject.trim(),
                    message: ticketForm.message.trim(),
                    priority: ticketForm.priority,
                    createdByUid: actorUid,
                    createdByEmail: actorEmail,
                  });
                  setTicketForm({ subject: '', message: '', priority: 'medium' });
                  setNotice('Support ticket submitted to EDUGAP Central Admin.');
                }}
              >
                Submit Support Ticket
              </Button>
            </div>
          </Card>

          <div className="space-y-6">
            <Card className="p-6 space-y-4">
              <div className="flex items-start gap-2.5">
                <KeyRound className="h-5 w-5 text-emerald-800 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-lg font-bold">Portal Access &amp; Sign-Up Setup (Staff, Parents &amp; Students)</h2>
                  <p className="text-xs text-slate-500">
                    Activate sign-up portals for teachers, parents, and students, and generate dedicated portal links or SMS invitations.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 cursor-pointer dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={allowTeacherSignup}
                    onChange={(e) => setAllowTeacherSignup(e.target.checked)}
                  />
                  <span>Teachers / Staff Sign-Up</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 cursor-pointer dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={allowParentSignup}
                    onChange={(e) => setAllowParentSignup(e.target.checked)}
                  />
                  <span>Parents Portal Sign-Up</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 cursor-pointer dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={allowStudentSignup}
                    onChange={(e) => setAllowStudentSignup(e.target.checked)}
                  />
                  <span>Students Portal Sign-Up</span>
                </label>
              </div>

              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await updateSchoolProfile(school.id, {
                    portalSetupConfigured: true,
                    allowTeacherSignup,
                    allowParentSignup,
                    allowStudentSignup,
                  });
                  await logAuditEvent(
                    school.id,
                    actorUid,
                    actorEmail,
                    'PORTAL_SIGNUP_SETUP_SAVED',
                    'schools',
                    school.id,
                    `Configured portal sign-up access (Teachers: ${allowTeacherSignup}, Parents: ${allowParentSignup}, Students: ${allowStudentSignup})`
                  );
                  setNotice('Saved portal sign-up permissions for teachers, parents, and students.');
                }}
              >
                Save Portal Sign-Up Setup
              </Button>

              <form
                className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3 text-xs"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!inviteForm.targetName.trim()) return;
                  setIssuingInvite(true);
                  try {
                    const res = await createPortalInvite({
                      school,
                      role: inviteForm.role,
                      targetName: inviteForm.targetName.trim(),
                      targetPhone: inviteForm.targetPhone.trim(),
                      targetEmail: inviteForm.targetEmail.trim(),
                      employeeId: inviteForm.employeeId || undefined,
                      linkedStudentIds:
                        inviteForm.role === 'Parent' || inviteForm.role === 'Student'
                          ? inviteForm.linkedStudentIds
                          : undefined,
                      createdByUid: actorUid,
                      sendSms: inviteForm.sendSms && Boolean(inviteForm.targetPhone.trim()),
                    });
                    setGeneratedSignupUrl(res.signupUrl);
                    await loadPortalSetupData();
                    setNotice(
                      `Issued ${inviteForm.role} portal invite for ${inviteForm.targetName.trim()}${
                        res.smsResult?.status === 'delivered' ? ' and dispatched via SMS.' : '.'
                      }`
                    );
                    setInviteForm({
                      ...inviteForm,
                      targetName: '',
                      targetPhone: '',
                      targetEmail: '',
                      employeeId: '',
                      linkedStudentIds: [],
                    });
                  } finally {
                    setIssuingInvite(false);
                  }
                }}
              >
                <h3 className="text-sm font-semibold">Issue Teacher, Parent, Student or Admin Invite</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Portal Role</label>
                    <Select
                      value={inviteForm.role}
                      onChange={(e) =>
                        setInviteForm({
                          ...inviteForm,
                          role: e.target.value as PortalInvite['role'],
                          employeeId: '',
                          linkedStudentIds: [],
                        })
                      }
                    >
                      <option value="Teacher">Teacher</option>
                      <option value="Class Teacher">Class Teacher</option>
                      <option value="Parent">Parent / Guardian</option>
                      <option value="Student">Student</option>
                      <option value="Accountant">Accountant / Bursar</option>
                      <option value="School Administrator">School Administrator</option>
                    </Select>
                  </div>
                  {(inviteForm.role === 'Teacher' || inviteForm.role === 'Class Teacher') && employees.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Quick-Fill Staff Profile</label>
                      <Select
                        value={inviteForm.employeeId}
                        onChange={(e) => {
                          const emp = employees.find((x) => x.id === e.target.value);
                          setInviteForm({
                            ...inviteForm,
                            employeeId: e.target.value,
                            targetName: emp?.fullName || inviteForm.targetName,
                            targetPhone: emp?.phone || inviteForm.targetPhone,
                            targetEmail: emp?.email || inviteForm.targetEmail,
                          });
                        }}
                      >
                        <option value="">Select Registered Staff (Optional)</option>
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.fullName} ({emp.employeeCode})
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                </div>

                {(inviteForm.role === 'Parent' || inviteForm.role === 'Student') && (
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-500">
                      {inviteForm.role === 'Parent'
                        ? 'Link Allowed Child(ren) (Parent sees ONLY these selected children):'
                        : 'Select Student Record:'}
                    </label>
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {students.map((stu) => {
                        const checked = inviteForm.linkedStudentIds.includes(stu.id);
                        return (
                          <label key={stu.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
                            <input
                              type={inviteForm.role === 'Student' ? 'radio' : 'checkbox'}
                              name="inviteStudentSelect"
                              checked={checked}
                              onChange={(e) => {
                                if (inviteForm.role === 'Student') {
                                  setInviteForm({
                                    ...inviteForm,
                                    linkedStudentIds: [stu.id],
                                    targetName: `${stu.firstName} ${stu.lastName}`,
                                    targetPhone: stu.guardianPhone || '',
                                  });
                                } else {
                                  const nextIds = e.target.checked
                                    ? [...inviteForm.linkedStudentIds, stu.id]
                                    : inviteForm.linkedStudentIds.filter((id) => id !== stu.id);
                                  setInviteForm({
                                    ...inviteForm,
                                    linkedStudentIds: nextIds,
                                    targetName: inviteForm.targetName || stu.guardianName,
                                    targetPhone: inviteForm.targetPhone || stu.guardianPhone,
                                    targetEmail: inviteForm.targetEmail || stu.guardianEmail || '',
                                  });
                                }
                              }}
                            />
                            <span className="truncate">
                              {stu.firstName} {stu.lastName} ({stu.studentIdCode})
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Input
                    required
                    placeholder="Recipient Full Name *"
                    value={inviteForm.targetName}
                    onChange={(e) => setInviteForm({ ...inviteForm, targetName: e.target.value })}
                  />
                  <Input
                    placeholder="Phone (e.g. 024...)"
                    value={inviteForm.targetPhone}
                    onChange={(e) => setInviteForm({ ...inviteForm, targetPhone: e.target.value })}
                  />
                  <Input
                    type="email"
                    placeholder="Email (Optional)"
                    value={inviteForm.targetEmail}
                    onChange={(e) => setInviteForm({ ...inviteForm, targetEmail: e.target.value })}
                  />
                </div>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inviteForm.sendSms}
                    onChange={(e) => setInviteForm({ ...inviteForm, sendSms: e.target.checked })}
                  />
                  <span>Automatically SMS sign-up link to recipient phone number</span>
                </label>

                <Button type="submit" size="sm" disabled={issuingInvite}>
                  <UserPlus className="h-3.5 w-3.5" />
                  {issuingInvite ? 'Generating Invite...' : 'Generate Sign-Up Invite & Link'}
                </Button>
              </form>

              {generatedSignupUrl && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40 space-y-1.5 text-xs">
                  <div className="font-semibold text-emerald-950 dark:text-emerald-200">Generated Portal Sign-Up URL</div>
                  <div className="flex items-center gap-2">
                    <Input readOnly value={generatedSignupUrl} className="font-mono text-[11px] h-8" />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => navigator.clipboard?.writeText(generatedSignupUrl)}
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </Button>
                  </div>
                </div>
              )}

              <div className="border-t border-slate-200 pt-3 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span>Portal Invites ({portalInvites.length})</span>
                  <span className="text-slate-500">Active Members: {schoolMembers.length}</span>
                </div>
                {portalInvites.length === 0 ? (
                  <p className="text-slate-500">No portal invites issued yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-52 overflow-y-auto">
                    {portalInvites.map((inv) => {
                      const url = `${typeof window !== 'undefined' ? window.location.origin : ''}/?invite=${inv.id}`;
                      return (
                        <div key={inv.id} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold truncate">
                              {inv.targetName} · {inv.role}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {inv.id} · {inv.status}
                              {inv.linkedStudentIds?.length ? ` · ${inv.linkedStudentIds.length} child(ren)` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => navigator.clipboard?.writeText(url)}
                            >
                              <Copy className="h-3 w-3" /> Link
                            </Button>
                            {inv.status === 'pending' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={async () => {
                                  await revokePortalInvite(inv.id);
                                  await loadPortalSetupData();
                                }}
                              >
                                <Trash2 className="h-3 w-3 text-red-600" />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>

            <Card className="p-6 space-y-3">
              <h2 className="font-display text-lg font-bold">Immutable School Audit Trail</h2>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[360px] overflow-y-auto text-xs">
                {auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5">
                    <div className="flex justify-between font-semibold">
                      <span>{log.action}</span>
                      <span className="font-mono text-slate-500">{formatDate(log.createdAt)}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{log.summary}</p>
                    <p className="text-[11px] text-slate-500">Actor: {log.userEmail}</p>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
};
