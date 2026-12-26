import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  ImagePlus,
  KeyRound,
  Link2,
  Mail,
  Paperclip,
  PauseCircle,
  PenTool,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Upload,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AuditLog,
  BoardingHouse,
  BookIssue,
  ClassRoom,
  Employee,
  FeeStructure,
  InventoryAsset,
  LearningMaterial,
  LibraryBook,
  ModuleKey,
  PayrollRun,
  PortalInvite,
  School,
  SchoolMember,
  SchoolPaymentGatewayStatus,
  StaffApplication,
  Student,
  Subject,
  Term,
  TransportVehicle,
  WelfareClinicRecord,
} from '../../types/edugap';
import {
  ALL_MODULES,
  approveStaffApplication,
  checkSchoolSenderIdStatus,
  createPortalInvite,
  createStaffRegistrationLink,
  createSupportTicket,
  createTenantRecord,
  deleteTeacherMaterial,
  getSchoolPaymentSettings,
  generateEmployeePayslipLink,
  listSchoolMembers,
  listSchoolPortalInvites,
  listStaffApplications,
  logAuditEvent,
  publishTeacherMaterial,
  registerSchoolSenderId,
  rejectStaffApplication,
  revokePortalInvite,
  saveSchoolFeeConfig,
  saveSchoolPaymentSettings,
  saveSchoolReopeningSettings,
  saveSchoolSmsSettings,
  sendMemberPasswordResetEmail,
  sendPayrollRunPayslipSms,
  clearSchoolPwaIcons,
  syncSchoolPwaIcons,
  testSchoolPaymentSettings,
  updateSchoolProfile,
  updateSchoolStaffAccess,
  updateTenantRecord,
  uploadTeacherMaterialFile,
} from '../../services/edugapService';
import { computeApplicableFeeItems } from '../../lib/feeScheduleUtils';
import { downloadPayslipPdf } from '../../lib/pdfService';
import { formatDate, formatMoney, getInitials, readAndCompressImageFile } from '../../lib/utils';
import { Button, Card, Input, Modal, Select, Textarea } from '../ui/Primitives';
import { SmsTopUpModal } from '../modals/SmsTopUpModal';
import { ReportCardThemeEditor } from '../ReportCardThemeEditor';
import { AdminFeedingMenuEditorCard, SchoolWhatsAppEditorCard } from '../parent/ParentPortalExtras';
import { PayslipSheet } from '../PayslipSheet';
import { LiveClassroomBoardModal } from '../classroom/LiveClassroomBoardModal';
import { InAppLessonViewerModal } from '../classroom/InAppLessonViewerModal';
import { ClockTimerBiometricPanel } from '../hr/ClockTimerBiometricPanel';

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
  attendance?: AttendanceRecord[];
  feeStructures?: FeeStructure[];
  terms?: Term[];
  actorUid: string;
  actorEmail: string;
  isSchoolAdmin?: boolean;
  onSchoolUpdated?: (school: School) => void;
  onMaterialCreated?: (material: LearningMaterial) => void;
  onMaterialUpdated?: (material: LearningMaterial) => void;
  onMaterialDeleted?: (materialId: string) => void;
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
  attendance = [],
  feeStructures = [],
  terms = [],
  actorUid,
  actorEmail,
  isSchoolAdmin = true,
  onSchoolUpdated,
  onMaterialCreated,
  onMaterialUpdated,
  onMaterialDeleted,
}) => {
  const [notice, setNotice] = useState('');
  const [localStaffAtt, setLocalStaffAtt] = useState<AttendanceRecord[]>([]);

  // HR & Payroll states
  const [showAddStaffPage, setShowAddStaffPage] = useState(false);
  const [empForm, setEmpForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    category: 'Teaching' as 'Teaching' | 'Non-Teaching',
    roleTitle: 'Subject Teacher',
    department: 'Academics',
    qualification: 'B.Ed / Degree',
    contractType: 'Full-Time' as Employee['contractType'],
    hireDate: new Date().toISOString().slice(0, 10),
    basicSalary: 2500,
    allowances: 300,
    deductions: 250,
    paymentMethod: 'Bank Transfer' as Employee['paymentMethod'],
    accountDetails: '',
    taxNumber: '',
  });
  const [editingTeacher, setEditingTeacher] = useState<Employee | null>(null);
  const [teacherSubjectIds, setTeacherSubjectIds] = useState<string[]>([]);
  const [teacherClassIds, setTeacherClassIds] = useState<string[]>([]);
  const [payrollMonth, setPayrollMonth] = useState(new Date().toISOString().slice(0, 7));
  const [previewPayslip, setPreviewPayslip] = useState<{
    run: PayrollRun;
    item: PayrollRun['items'][number];
    employee?: Employee;
  } | null>(null);
  const [payslipBusyId, setPayslipBusyId] = useState('');

  // Library states
  const [libraryPageMode, setLibraryPageMode] = useState<'none' | 'add_book' | 'issue_book'>('none');
  const [bookForm, setBookForm] = useState({ isbn: '', title: '', author: '', publisher: '', category: 'Textbook', totalCopies: 10 });
  const [issueForm, setIssueForm] = useState({ bookId: libraryBooks[0]?.id || '', studentId: students[0]?.id || '' });

  // Inventory states
  const [showAddAssetPage, setShowAddAssetPage] = useState(false);
  const [assetForm, setAssetForm] = useState({ name: '', category: 'Furniture', location: 'Main Block', quantity: 20, reorderLevel: 5, unitCost: 350, supplierName: 'Accra Supplies Ltd' });

  // Transport & Boarding states
  const [showAddVehiclePage, setShowAddVehiclePage] = useState(false);
  const [showAddHousePage, setShowAddHousePage] = useState(false);
  const [vehicleForm, setVehicleForm] = useState({ registrationNumber: '', model: 'Coaster Bus', capacity: 32, driverName: '', driverPhone: '', routeName: '', termFee: 450 });
  const [houseForm, setHouseForm] = useState({ name: '', gender: 'Male' as 'Male' | 'Female' | 'Mixed', houseMasterName: '', totalBeds: 60, termBoardingFee: 1200 });

  // E-Learning states
  const [showAddMaterialPage, setShowAddMaterialPage] = useState(false);
  const [matForm, setMatForm] = useState({
    title: '',
    subjectId: subjects[0]?.id || '',
    classId: classes[0]?.id || '',
    type: 'PDF Note' as LearningMaterial['type'],
    description: '',
    resourceUrl: '',
    platform: 'Jitsi Meet' as NonNullable<LearningMaterial['platform']>,
    meetingUrl: '',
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
  const [matAttachment, setMatAttachment] = useState<{
    attachmentUrl: string;
    attachmentName: string;
    attachmentMime: string;
    attachmentSizeBytes: number;
  } | null>(null);
  const [uploadingMatFile, setUploadingMatFile] = useState(false);
  const [publishingMat, setPublishingMat] = useState(false);
  const [matError, setMatError] = useState('');
  const [liveClassroomMaterial, setLiveClassroomMaterial] = useState<LearningMaterial | null>(null);
  const [previewLessonMaterial, setPreviewLessonMaterial] = useState<LearningMaterial | null>(null);

  // School Reopening Registration Settings state
  const [reopeningDate, setReopeningDate] = useState(school.reopeningDate || '');
  const [reopeningDeadline, setReopeningDeadline] = useState(
    school.reopeningRegistrationDeadline || ''
  );
  const [reopeningTermLabel, setReopeningTermLabel] = useState(school.reopeningTermLabel || '');
  const [reopeningEnabled, setReopeningEnabled] = useState<boolean>(
    school.reopeningRegistrationEnabled ?? true
  );
  const [savingReopening, setSavingReopening] = useState(false);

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

  // Welfare states
  const [showAddWelfarePage, setShowAddWelfarePage] = useState(false);
  const [welfareForm, setWelfareForm] = useState({
    studentId: students[0]?.id || '',
    recordType: 'Clinic Visit' as WelfareClinicRecord['recordType'],
    summary: '',
    actionTaken: '',
  });

  // Settings & Support
  const [enabledModules, setEnabledModules] = useState<ModuleKey[]>(school.enabledModules);
  const [feeCollectionMode, setFeeCollectionMode] = useState<'termly' | 'daily' | 'weekly'>(
    school.feeCollectionMode || (school.defaultBillingCadence === 'daily' ? 'daily' : school.defaultBillingCadence === 'weekly' ? 'weekly' : 'termly')
  );
  const [termSchoolDays, setTermSchoolDays] = useState<number>(Number(school.termSchoolDays || 60));
  const [savingFeeMode, setSavingFeeMode] = useState(false);
  const [smsSenderId, setSmsSenderId] = useState(school.smsSenderId || 'EDUGAP');
  const [smsEnabled, setSmsEnabled] = useState<boolean>(school.smsEnabled ?? true);
  const [smsTargets, setSmsTargets] = useState<string[]>(
    school.smsNotificationTargets || ['parents', 'teachers']
  );
  const [hubtelPosId, setHubtelPosId] = useState(school.hubtelPosId || '');
  const [momoMerchantCode, setMomoMerchantCode] = useState(school.momoMerchantCode || '');
  const [ticketForm, setTicketForm] = useState({ subject: '', message: '', priority: 'medium' as 'low' | 'medium' | 'high' });
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [senderCheckBusy, setSenderCheckBusy] = useState(false);
  const [senderRegisterBusy, setSenderRegisterBusy] = useState(false);
  const [senderStatusInfo, setSenderStatusInfo] = useState<{
    approved?: boolean;
    registered?: boolean;
    defaultSenderId?: string;
    message: string;
  } | null>(null);

  // School Admin Online Fee-Collection Gateway Credentials (encrypted server-side)
  const [gwStatus, setGwStatus] = useState<(SchoolPaymentGatewayStatus & { isSchoolAdmin: boolean }) | null>(null);
  const [gwLoading, setGwLoading] = useState(false);
  const [gwSaving, setGwSaving] = useState(false);
  const [gwTesting, setGwTesting] = useState<Record<string, boolean>>({});
  const [gwTestFeedback, setGwTestFeedback] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [payGwForm, setPayGwForm] = useState({
    paystackPublicKey: school.paystackPublicKey || '',
    paystackSecretKey: '',
    hubtelClientId: '',
    hubtelClientSecret: '',
    hubtelPosId: school.hubtelPosId || '',
    mtnMomoSubKey: '',
    mtnMomoApiUser: '',
    mtnMomoApiKey: '',
    mtnMomoEnvironment: 'sandbox' as 'sandbox' | 'live',
    momoMerchantCode: school.momoMerchantCode || '',
  });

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
  const [generatedInviteCreds, setGeneratedInviteCreds] = useState<{
    targetName: string;
    role: string;
    email?: string;
    signupUrl: string;
    temporaryPassword?: string;
    accountStatus?: string;
    accountDetail?: string;
    source: 'hr' | 'settings';
  } | null>(null);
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

  const loadSchoolPaymentStatus = async () => {
    setGwLoading(true);
    try {
      const status = await getSchoolPaymentSettings(school.id);
      setGwStatus(status);
      setPayGwForm((prev) => ({
        ...prev,
        paystackPublicKey: status.paystackPublicKey || school.paystackPublicKey || '',
        hubtelPosId: status.hubtelPosId || school.hubtelPosId || '',
        mtnMomoEnvironment: status.mtnMomoEnvironment || 'sandbox',
        momoMerchantCode: school.momoMerchantCode || '',
      }));
    } catch {
      setGwStatus(null);
    } finally {
      setGwLoading(false);
    }
  };

  useEffect(() => {
    setEnabledModules(school.enabledModules);
    setSmsSenderId(school.smsSenderId || 'EDUGAP');
    setSmsEnabled(school.smsEnabled ?? true);
    setSmsTargets(school.smsNotificationTargets || ['parents', 'teachers']);
    setHubtelPosId(school.hubtelPosId || '');
    setMomoMerchantCode(school.momoMerchantCode || '');
    setAllowTeacherSignup(school.allowTeacherSignup ?? true);
    setAllowParentSignup(school.allowParentSignup ?? true);
    setAllowStudentSignup(school.allowStudentSignup ?? true);
    setReopeningDate(school.reopeningDate || '');
    setReopeningDeadline(school.reopeningRegistrationDeadline || '');
    setReopeningTermLabel(school.reopeningTermLabel || '');
    setReopeningEnabled(school.reopeningRegistrationEnabled ?? true);
    if (school.smsSenderStatus || school.smsSenderMessage) {
      setSenderStatusInfo({
        approved: school.smsSenderStatus === 'approved',
        registered:
          school.smsSenderStatus === 'approved' || school.smsSenderStatus === 'pending',
        message:
          school.smsSenderMessage ||
          (school.smsSenderStatus === 'approved'
            ? `"${school.smsSenderId}" is approved on Arkesel and active for all school SMS.`
            : `"${school.smsSenderId}" status: ${school.smsSenderStatus}.`),
      });
    }
  }, [
    school.id,
    school.enabledModules,
    school.smsSenderId,
    school.smsSenderStatus,
    school.smsSenderMessage,
    school.smsEnabled,
    school.smsNotificationTargets,
    school.hubtelPosId,
    school.momoMerchantCode,
    school.allowTeacherSignup,
    school.allowParentSignup,
    school.allowStudentSignup,
    school.reopeningDate,
    school.reopeningRegistrationDeadline,
    school.reopeningTermLabel,
    school.reopeningRegistrationEnabled,
  ]);

  useEffect(() => {
    if (!isSchoolAdmin) return;
    if (activeSection === 'settings' || activeSection === 'hr_payroll') {
      loadPortalSetupData();
    }
    if (activeSection === 'settings') {
      loadSchoolPaymentStatus();
    }
  }, [school.id, activeSection, isSchoolAdmin]);

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.fullName.trim()) return;
    await createTenantRecord(school.id, 'employees', {
      employeeCode: `${school.schoolCode}-STF-${String(employees.length + 1).padStart(2, '0')}`,
      ...empForm,
      qualification: empForm.qualification.trim() || 'Degree / Professional Cert',
      contractType: empForm.contractType || 'Full-Time',
      hireDate: empForm.hireDate || new Date().toISOString().slice(0, 10),
      subjectIds: [],
      status: 'active',
      leaveBalanceDays: 20,
    });
    setEmpForm({ ...empForm, fullName: '', email: '', phone: '', accountDetails: '', taxNumber: '' });
    setShowAddStaffPage(false);
    setNotice('Staff member registered successfully.');
  };

  const mergedStaffAttendance = React.useMemo(() => {
    const byId = new Map<string, AttendanceRecord>();
    attendance.filter((a) => a.type === 'staff').forEach((a) => byId.set(a.id, a));
    localStaffAtt.filter((a) => a.type === 'staff').forEach((a) => byId.set(a.id, a));
    return Array.from(byId.values());
  }, [attendance, localStaffAtt]);

  const handleRunPayroll = async () => {
    const activeStaff = employees.filter((e) => e.status === 'active');
    if (activeStaff.length === 0) return;
    const expectedWorkDays = Math.max(1, Number(school.expectedWorkDaysPerMonth || 22));
    const items = activeStaff.map((emp) => {
      const netPay = Math.max(0, Number(emp.basicSalary) + Number(emp.allowances) - Number(emp.deductions));
      const monthPunches = mergedStaffAttendance.filter(
        (a) => a.targetId === emp.id && String(a.date || '').startsWith(payrollMonth)
      );
      const workedDates = new Set(
        monthPunches
          .filter((a) => a.status === 'present' || a.status === 'late')
          .map((a) => a.date)
      );
      const lateDates = new Set(
        monthPunches.filter((a) => a.status === 'late').map((a) => a.date)
      );
      return {
        employeeId: emp.id,
        employeeName: emp.fullName,
        employeeCode: emp.employeeCode,
        department: emp.department,
        roleTitle: emp.roleTitle,
        taxNumber: emp.taxNumber || emp.ssnitNumber || '',
        basic: Number(emp.basicSalary),
        allowances: Number(emp.allowances),
        deductions: Number(emp.deductions),
        netPay,
        paymentMethod: emp.paymentMethod,
        daysWorked: workedDates.size,
        daysLate: lateDates.size,
        expectedWorkDays,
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
    setNotice(`Processed payroll for ${items.length} staff (${formatMoney(totalNet, school.currency)}) with HR Attendance Days Worked & Days Late synced to payslips and posted to General Ledger.`);
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {activeSection === 'hr_payroll' && showAddStaffPage && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setShowAddStaffPage(false)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Staff &amp; Payroll Directory
              </button>
              <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                Staff Onboarding &amp; Registration Form
              </h2>
              <p className="text-xs text-slate-500">
                Register teaching or non-teaching staff with official role placement, qualifications, and monthly payroll terms.
              </p>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-[11px] text-slate-500">Assigned Staff ID</div>
              <div className="font-mono text-sm font-bold text-emerald-900 dark:text-emerald-300 tabular-nums">
                {`${school.schoolCode}-STF-${String(employees.length + 1).padStart(2, '0')}`}
              </div>
            </div>
          </div>

          <form onSubmit={handleAddEmployee} className="space-y-6 max-w-5xl text-xs">
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Staff Identity &amp; Portal Contact</h3>
                <p className="text-xs text-slate-500">Used for official staff directory records and portal sign-in provisioning.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Full Legal Name *</label>
                  <Input required placeholder="e.g. Mrs. Abena Boateng" value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Official Email (For Portal Login)</label>
                  <Input type="email" placeholder="staff@school.edu.gh" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Phone / WhatsApp Number</label>
                  <Input placeholder="e.g. +233 24 000 0000" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} />
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Employment Role, Department &amp; Contract</h3>
                <p className="text-xs text-slate-500">Assign staff classification, department unit, contract type, and academic qualification.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Employment Category *</label>
                  <Select value={empForm.category} onChange={(e) => setEmpForm({ ...empForm, category: e.target.value as 'Teaching' | 'Non-Teaching' })}>
                    <option value="Teaching">Teaching Staff</option>
                    <option value="Non-Teaching">Non-Teaching / Support Staff</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Role Title *</label>
                  <Input required placeholder="e.g. Subject Teacher, Bursar, Librarian" value={empForm.roleTitle} onChange={(e) => setEmpForm({ ...empForm, roleTitle: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Department / Unit *</label>
                  <Input required placeholder="e.g. Academics, Finance, Sciences" value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Highest Qualification</label>
                  <Input placeholder="e.g. B.Ed Mathematics, HND Accounting" value={empForm.qualification} onChange={(e) => setEmpForm({ ...empForm, qualification: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Contract Type</label>
                  <Select value={empForm.contractType} onChange={(e) => setEmpForm({ ...empForm, contractType: e.target.value as Employee['contractType'] })}>
                    <option value="Full-Time">Full-Time</option>
                    <option value="Part-Time">Part-Time</option>
                    <option value="Contract">Contract / Temporary</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Date of Appointment / Hire</label>
                  <Input type="date" value={empForm.hireDate} onChange={(e) => setEmpForm({ ...empForm, hireDate: e.target.value })} />
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">03. Compensation &amp; Payroll Disbursement</h3>
                <p className="text-xs text-slate-500">Configure monthly salary structure, statutory deductions, and payout channel.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Basic Monthly Salary ({school.currency}) *</label>
                  <Input type="number" step="0.01" min={0} required value={empForm.basicSalary} onChange={(e) => setEmpForm({ ...empForm, basicSalary: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Monthly Allowances ({school.currency})</label>
                  <Input type="number" step="0.01" min={0} value={empForm.allowances} onChange={(e) => setEmpForm({ ...empForm, allowances: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Tax / SSNIT / Deductions ({school.currency})</label>
                  <Input type="number" step="0.01" min={0} value={empForm.deductions} onChange={(e) => setEmpForm({ ...empForm, deductions: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Disbursement Method *</label>
                  <Select value={empForm.paymentMethod} onChange={(e) => setEmpForm({ ...empForm, paymentMethod: e.target.value as Employee['paymentMethod'] })}>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="MTN MoMo">MTN MoMo</option>
                    <option value="Telecel Cash">Telecel Cash</option>
                    <option value="Cash">Cash</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Bank Account / Mobile Money Details (Optional)</label>
                  <Input placeholder="e.g. GCB Bank · 1012345678901 · Accra Main or MoMo Wallet Number" value={empForm.accountDetails} onChange={(e) => setEmpForm({ ...empForm, accountDetails: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Tax / TIN / SSNIT Number (Optional)</label>
                  <Input placeholder="e.g. P0012345678 / SSNIT" value={empForm.taxNumber} onChange={(e) => setEmpForm({ ...empForm, taxNumber: e.target.value })} />
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-slate-500">Projected Monthly Gross Pay</div>
                  <div className="font-mono text-sm font-semibold tabular-nums">
                    {formatMoney((Number(empForm.basicSalary) || 0) + (Number(empForm.allowances) || 0), school.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Projected Net Monthly Take-Home</div>
                  <div className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatMoney(Math.max(0, (Number(empForm.basicSalary) || 0) + (Number(empForm.allowances) || 0) - (Number(empForm.deductions) || 0)), school.currency)}
                  </div>
                </div>
              </div>
            </Card>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">After saving, you can assign classes/subjects or generate a sign-in link with a temporary password.</p>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={() => setShowAddStaffPage(false)}>Cancel &amp; Return</Button>
                <Button type="submit">
                  <Plus className="h-4 w-4" /> Register Staff Member
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'hr_payroll' && staffLinkModalOpen && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setStaffLinkModalOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Staff &amp; Payroll Directory
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              Generate Staff Registration Link (/join-school/)
            </h2>
            <p className="text-xs text-slate-500">
              Configure expiration, submission usage caps, and compulsory onboarding fields for prospective staff applications.
            </p>
          </div>

          <form
            className="space-y-6 max-w-4xl text-xs"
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
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Link Scope, Role Hint &amp; Expiry</h3>
                <p className="text-xs text-slate-500">Control how many applicants can submit and how long the URL stays active.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Link Usage Mode</label>
                  <Select
                    value={staffLinkForm.singleUse ? 'single' : 'multi'}
                    onChange={(e) => setStaffLinkForm({ ...staffLinkForm, singleUse: e.target.value === 'single' })}
                  >
                    <option value="multi">Multi-Use (Bulk Recruitment)</option>
                    <option value="single">Single-Use (One Staff Member)</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Link Expiration Window</label>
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
                    <label className="block font-medium mb-1.5">Maximum Allowed Submissions</label>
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
                  <label className="block font-medium mb-1.5">Default Portal Role Hint</label>
                  <Select
                    value={staffLinkForm.defaultRole}
                    onChange={(e) => setStaffLinkForm({ ...staffLinkForm, defaultRole: e.target.value as PortalInvite['role'] })}
                  >
                    <option value="Teacher">Teacher</option>
                    <option value="Class Teacher">Class Teacher</option>
                    <option value="Departmental Head">Departmental Head</option>
                    <option value="Accountant">Accountant</option>
                    <option value="Bursar">Bursar</option>
                    <option value="Human Resource Manager">Human Resource Manager</option>
                    <option value="Examination Officer">Examination Officer</option>
                    <option value="Librarian">Librarian</option>
                    <option value="Storekeeper">Storekeeper</option>
                    <option value="Transport Manager">Transport Manager</option>
                    <option value="Non-Teaching Staff">Non-Teaching Staff</option>
                  </Select>
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Compulsory Fields on Applicant Form</h3>
                <p className="text-xs text-slate-500">Applicants cannot submit without completing checked fields.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { key: 'photoUrl', label: 'Profile Photo' },
                  { key: 'dateOfBirth', label: 'Date of Birth' },
                  { key: 'address', label: 'Residential Address' },
                  { key: 'staffIdCode', label: 'Existing Staff ID' },
                  { key: 'qualification', label: 'Qualification' },
                ].map((fld) => {
                  const checked = staffLinkForm.requiredFields.includes(fld.key);
                  return (
                    <label key={fld.key} className="flex items-center gap-2.5 rounded-xl border border-slate-200 p-3 dark:border-slate-800 cursor-pointer">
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
                      <span className="font-medium">{fld.label}</span>
                    </label>
                  );
                })}
              </div>
            </Card>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setStaffLinkModalOpen(false)}>
                Cancel &amp; Return
              </Button>
              <Button type="submit" disabled={generatingJoinLink}>
                {generatingJoinLink ? 'Generating Link...' : 'Create Registration Link'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'hr_payroll' && !showAddStaffPage && !staffLinkModalOpen && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold">Staff Management, HR &amp; Payroll</h2>
              <p className="text-xs text-slate-500">
                Staff recruitment links, pending approvals, access controls, individualized salaries &amp; payslips
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => setShowAddStaffPage(true)}>
                <Plus className="h-3.5 w-3.5" /> Register Staff Member
              </Button>
              {isSchoolAdmin && (
                <Button size="sm" variant="gold" onClick={() => setStaffLinkModalOpen(true)}>
                  <Link2 className="h-3.5 w-3.5" /> Staff Recruitment Link
                </Button>
              )}
              <Input type="month" className="w-40" value={payrollMonth} onChange={(e) => setPayrollMonth(e.target.value)} />
              <Button size="sm" variant="outline" onClick={handleRunPayroll} disabled={employees.length === 0}>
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

          <ClockTimerBiometricPanel
            school={school}
            employees={employees}
            attendance={mergedStaffAttendance}
            isHrOrAdmin={true}
            onSchoolUpdated={onSchoolUpdated}
            onAttendanceRecorded={(rec) =>
              setLocalStaffAtt((prev) => [rec, ...prev.filter((r) => r.id !== rec.id)])
            }
          />

          {/* Pending Staff Approvals & Recruitment Links (School Admin Only) */}
          {isSchoolAdmin && (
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
                              <option value="Departmental Head">Departmental Head</option>
                              <option value="Accountant">Accountant</option>
                              <option value="Bursar">Bursar</option>
                              <option value="Human Resource Manager">Human Resource Manager</option>
                              <option value="Examination Officer">Examination Officer</option>
                              <option value="Librarian">Librarian</option>
                              <option value="Storekeeper">Storekeeper</option>
                              <option value="Transport Manager">Transport Manager</option>
                              <option value="Assistant Administrator">Assistant Administrator</option>
                              <option value="Non-Teaching Staff">Non-Teaching Staff (Payslip Only · No Login)</option>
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
                                  if (res.noPortalLogin && res.payslipLink) {
                                    await navigator.clipboard?.writeText(res.payslipLink).catch(() => {});
                                    setNotice(
                                      `Added ${app.fullName} as Non-Teaching Staff (no portal login). Personal payslip link sent by SMS (${res.smsResult.status}) and copied to clipboard.`
                                    );
                                  } else {
                                    if (res.portalLink) {
                                      setLatestJoinLink(res.portalLink);
                                    }
                                    setNotice(
                                      `Approved ${app.fullName} as ${selectedRole}. Login link sent — Email: ${
                                        res.emailResult?.status || 'skipped'
                                      }, SMS: ${res.smsResult.status}.`
                                    );
                                  }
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
          )}

          <Card className="p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Direct Staff Onboarding</h3>
              <p className="text-xs text-slate-500">
                Add teaching or non-teaching staff directly with full qualification, contract, and payroll details.
              </p>
            </div>
            <Button size="sm" onClick={() => setShowAddStaffPage(true)}>
              <Plus className="h-3.5 w-3.5" /> Open Staff Registration Form
            </Button>
          </Card>

          {generatedInviteCreds && generatedInviteCreds.source === 'hr' && (
            <Card className="p-4 border-emerald-300 bg-emerald-50/80 dark:border-emerald-800 dark:bg-emerald-950/40 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-emerald-950 dark:text-emerald-200">
                  Staff Portal Sign-In Credentials Ready · {generatedInviteCreds.targetName} ({generatedInviteCreds.role})
                </div>
                <button
                  type="button"
                  onClick={() => setGeneratedInviteCreds(null)}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input readOnly value={generatedInviteCreds.signupUrl} className="font-mono text-[11px] h-8 flex-1 min-w-0 w-full sm:min-w-[220px]" />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => navigator.clipboard?.writeText(generatedInviteCreds.signupUrl)}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy Link
                </Button>
              </div>
              {generatedInviteCreds.temporaryPassword ? (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="font-medium text-emerald-950 dark:text-emerald-200">Temporary Password:</span>
                  <code className="rounded bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 px-2.5 py-1 font-mono text-xs font-bold tracking-wider">
                    {generatedInviteCreds.temporaryPassword}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => navigator.clipboard?.writeText(generatedInviteCreds.temporaryPassword || '')}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy Password
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      navigator.clipboard?.writeText(
                        `Portal Link: ${generatedInviteCreds.signupUrl}\nEmail: ${generatedInviteCreds.email || ''}\nTemporary Password: ${generatedInviteCreds.temporaryPassword}`
                      )
                    }
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy Full Message
                  </Button>
                </div>
              ) : (
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {generatedInviteCreds.accountDetail ||
                    (generatedInviteCreds.email
                      ? 'Existing active account retains its current password (staff can sign in or click Reset Password).'
                      : 'Add a staff email address when registering or inviting to automatically provision a temporary password.')}
                </p>
              )}
            </Card>
          )}

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                <tr>
                  <th className="px-4 py-3">Staff ID &amp; Name</th>
                  <th className="px-4 py-3">Department / Role</th>
                  <th className="px-4 py-3">Portal Assignments &amp; Sign-In Link</th>
                  <th className="px-4 py-3">Disbursement</th>
                  <th className="px-4 py-3 text-right">Net Salary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {employees.map((emp) => {
                  const homeroomCount = classes.filter((c) => c.classTeacherId === emp.id || c.classTeacherIds?.includes(emp.id)).length;
                  const subjectCount = subjects.filter((s) => s.teacherId === emp.id || s.teacherIds?.includes(emp.id) || emp.subjectIds?.includes(s.id)).length;
                  const inferStaffRole = (): PortalInvite['role'] => {
                    const roleText = `${emp.roleTitle || ''} ${emp.department || ''}`.toLowerCase();
                    if (roleText.includes('account') || roleText.includes('bursar') || roleText.includes('finance')) return 'Accountant';
                    if (roleText.includes('human resource') || roleText.includes('hr')) return 'Human Resource Manager';
                    if (roleText.includes('exam')) return 'Examination Officer';
                    if (roleText.includes('librar')) return 'Librarian';
                    if (roleText.includes('store') || roleText.includes('inventor')) return 'Storekeeper';
                    if (roleText.includes('transport') || roleText.includes('driver')) return 'Transport Manager';
                    if (roleText.includes('head of dept') || roleText.includes('departmental head') || roleText.includes('hod')) return 'Departmental Head';
                    if (emp.category === 'Teaching') return homeroomCount > 0 ? 'Class Teacher' : 'Teacher';
                    return 'Non-Teaching Staff';
                  };
                  const resolvedRole = inferStaffRole();
                  return (
                    <tr key={emp.id}>
                      <td className="px-4 py-3 font-medium">
                        {emp.fullName}
                        <div className="font-mono text-[11px] text-slate-500">{emp.employeeCode} · {emp.category}</div>
                        {emp.email && <div className="text-[11px] text-slate-500">{emp.email}</div>}
                      </td>
                      <td className="px-4 py-3">{emp.roleTitle} · {emp.department}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {emp.category === 'Teaching' ? (
                            <>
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
                            </>
                          ) : (
                            <span className="inline-flex items-center rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300">
                              {resolvedRole === 'Non-Teaching Staff' ? 'Payslip Link Only · No Login' : resolvedRole}
                            </span>
                          )}
                          {resolvedRole === 'Non-Teaching Staff' ? (
                            <>
                              <Button
                                size="sm"
                                disabled={payslipBusyId === emp.id}
                                onClick={async () => {
                                  setPayslipBusyId(emp.id);
                                  try {
                                    const res = await generateEmployeePayslipLink({
                                      schoolId: school.id,
                                      employeeId: emp.id,
                                      sendSms: true,
                                    });
                                    await navigator.clipboard?.writeText(res.payslipUrl).catch(() => {});
                                    setNotice(
                                      `Payslip link for ${emp.fullName} sent via SMS (${res.sms?.status || 'done'})${res.sms?.detail ? ` — ${res.sms.detail}` : ''} and copied to clipboard.`
                                    );
                                  } catch (err) {
                                    setNotice(err instanceof Error ? err.message : 'Unable to send payslip SMS link.');
                                  } finally {
                                    setPayslipBusyId('');
                                  }
                                }}
                              >
                                <Send className="h-3.5 w-3.5" /> Send Payslip SMS
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={payslipBusyId === emp.id}
                                onClick={async () => {
                                  setPayslipBusyId(emp.id);
                                  try {
                                    const res = await generateEmployeePayslipLink({
                                      schoolId: school.id,
                                      employeeId: emp.id,
                                      sendSms: false,
                                    });
                                    await navigator.clipboard?.writeText(res.payslipUrl).catch(() => {});
                                    setNotice(`Copied personal payslip link for ${emp.fullName}: ${res.payslipUrl}`);
                                  } catch (err) {
                                    setNotice(err instanceof Error ? err.message : 'Unable to copy payslip link.');
                                  } finally {
                                    setPayslipBusyId('');
                                  }
                                }}
                              >
                                <Link2 className="h-3.5 w-3.5" /> Copy Payslip Link
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                try {
                                  const res = await createPortalInvite({
                                    school,
                                    role: resolvedRole,
                                    targetName: emp.fullName,
                                    targetPhone: emp.phone,
                                    targetEmail: emp.email,
                                    employeeId: emp.id,
                                    createdByUid: actorUid,
                                    sendSms: Boolean(emp.phone?.trim()),
                                  });
                                  await navigator.clipboard?.writeText(res.signupUrl).catch(() => {});
                                  setGeneratedInviteCreds({
                                    targetName: emp.fullName,
                                    role: resolvedRole,
                                    email: emp.email,
                                    signupUrl: res.signupUrl,
                                    temporaryPassword: res.temporaryPassword,
                                    accountStatus: res.accountStatus,
                                    accountDetail: res.accountDetail,
                                    source: 'hr',
                                  });
                                  await loadPortalSetupData();
                                  setNotice(
                                    `${resolvedRole} sign-in link created for ${emp.fullName}${
                                      res.temporaryPassword ? ' with temporary password' : ''
                                    }${res.emailResult?.status === 'sent' ? ' · Email sent' : ''}${
                                      res.smsResult?.status === 'delivered' ? ' · SMS sent' : ''
                                    }.`
                                  );
                                } catch (err) {
                                  setNotice(err instanceof Error ? err.message : 'Unable to generate staff sign-in link.');
                                }
                              }}
                            >
                              <Link2 className="h-3.5 w-3.5" /> Signup Link
                            </Button>
                          )}
                        </div>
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
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                    <span>Batch {run.month} · {run.staffCount} staff</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono tabular-nums">Net Total: {formatMoney(run.totalNet, school.currency)}</span>
                      {run.status !== 'draft' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={payslipBusyId === run.id}
                          onClick={async () => {
                            setPayslipBusyId(run.id);
                            try {
                              const res = await sendPayrollRunPayslipSms({
                                schoolId: school.id,
                                runId: run.id,
                                includeAll: false,
                              });
                              setNotice(
                                `Sent ${res.sentCount} payslip SMS link${res.sentCount === 1 ? '' : 's'} to non-teaching staff for ${res.month || run.month}${
                                  res.failedCount ? ` (${res.failedCount} failed)` : ''
                                }${res.skippedCount ? ` · ${res.skippedCount} skipped` : ''}.`
                              );
                            } catch (err) {
                              setNotice(err instanceof Error ? err.message : 'Unable to send payslip SMS links.');
                            } finally {
                              setPayslipBusyId('');
                            }
                          }}
                        >
                          <Send className="h-3.5 w-3.5" />
                          {payslipBusyId === run.id ? 'Sending...' : 'SMS Non-Teaching Payslips'}
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {run.items.map((item) => {
                      const empMatch = employees.find((e) => e.id === item.employeeId);
                      return (
                        <div key={item.employeeId} className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPreviewPayslip({ run, item, employee: empMatch })}
                          >
                            <Eye className="h-3.5 w-3.5" /> {item.employeeName}
                            {item.daysWorked !== undefined && (
                              <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {item.daysWorked}d{item.daysLate ? ` · ${item.daysLate} late` : ''}
                              </span>
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => downloadPayslipPdf(school, run, item, empMatch)}
                            title={`Download ${item.employeeName} Payslip PDF`}
                          >
                            <FileDown className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </Card>
          )}

          <Modal
            open={Boolean(previewPayslip)}
            onClose={() => setPreviewPayslip(null)}
            title={previewPayslip ? `Payslip · ${previewPayslip.item.employeeName} (${previewPayslip.run.month})` : 'Payslip Preview'}
            maxWidth="max-w-4xl"
          >
            {previewPayslip && (
              <div className="space-y-4">
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      downloadPayslipPdf(
                        school,
                        previewPayslip.run,
                        previewPayslip.item,
                        previewPayslip.employee
                      )
                    }
                  >
                    <FileDown className="h-3.5 w-3.5" /> Download Payslip PDF
                  </Button>
                </div>
                <PayslipSheet
                  school={school}
                  month={previewPayslip.run.month}
                  status={previewPayslip.run.status}
                  item={previewPayslip.item}
                  employee={previewPayslip.employee}
                />
              </div>
            )}
          </Modal>

          {/* Staff Portal Access, Role & Password Security Controls (School Admin Only) */}
          {isSchoolAdmin && (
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
                              <option value="Departmental Head">Departmental Head</option>
                              <option value="Accountant">Accountant</option>
                              <option value="Bursar">Bursar</option>
                              <option value="Human Resource Manager">Human Resource Manager</option>
                              <option value="Examination Officer">Examination Officer</option>
                              <option value="Librarian">Librarian</option>
                              <option value="Storekeeper">Storekeeper</option>
                              <option value="Transport Manager">Transport Manager</option>
                              <option value="Non-Teaching Staff">Non-Teaching Staff (No Login)</option>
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
          )}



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

      {activeSection === 'library' && libraryPageMode === 'add_book' && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setLibraryPageMode('none')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Library Catalog
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">Register New Library Book</h2>
            <p className="text-xs text-slate-500">Add textbooks, reading titles, or reference volumes to track available stock and loans.</p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!bookForm.title.trim()) return;
              await createTenantRecord(school.id, 'libraryBooks', {
                ...bookForm,
                availableCopies: bookForm.totalCopies,
              });
              setBookForm({ ...bookForm, isbn: '', title: '', author: '', publisher: '' });
              setLibraryPageMode('none');
              setNotice('Book added to library stock.');
            }}
            className="space-y-6 max-w-4xl text-xs"
          >
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Bibliographic &amp; Stock Details</h3>
                <p className="text-xs text-slate-500">Provide title, author, ISBN, classification, and total copies received.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1.5">Book Title *</label>
                  <Input required placeholder="e.g. Integrated Science for JHS Book 2" value={bookForm.title} onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Author(s)</label>
                  <Input placeholder="e.g. Prof. Kwame Yeboah" value={bookForm.author} onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Publisher</label>
                  <Input placeholder="e.g. Aki-Ola Publications" value={bookForm.publisher} onChange={(e) => setBookForm({ ...bookForm, publisher: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">ISBN / Catalog Code</label>
                  <Input placeholder="978-..." value={bookForm.isbn} onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Category</label>
                  <Select value={bookForm.category} onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })}>
                    <option value="Textbook">Textbook</option>
                    <option value="Reference">Reference</option>
                    <option value="Literature">Literature / Story</option>
                    <option value="Workbook">Workbook</option>
                    <option value="Other">Other</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Total Copies Received *</label>
                  <Input type="number" min={1} required value={bookForm.totalCopies} onChange={(e) => setBookForm({ ...bookForm, totalCopies: Number(e.target.value) })} />
                </div>
              </div>
            </Card>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setLibraryPageMode('none')}>Cancel &amp; Return</Button>
              <Button type="submit"><Plus className="h-4 w-4" /> Register Book in Library</Button>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'library' && libraryPageMode === 'issue_book' && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setLibraryPageMode('none')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Library Catalog
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">Issue Library Book to Student</h2>
            <p className="text-xs text-slate-500">Loans are automatically scheduled for a 14-day return window.</p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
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
              setLibraryPageMode('none');
              setNotice(`Issued "${bk.title}" to ${st.firstName}.`);
            }}
            className="space-y-6 max-w-3xl text-xs"
          >
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Book &amp; Borrower Selection</h3>
                <p className="text-xs text-slate-500">Select an in-stock title and the borrowing student.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Book Title *</label>
                  <Select required value={issueForm.bookId} onChange={(e) => setIssueForm({ ...issueForm, bookId: e.target.value })}>
                    <option value="">Select Book</option>
                    {libraryBooks.map((b) => (
                      <option key={b.id} value={b.id}>{b.title} ({b.availableCopies} avail)</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Borrowing Student *</label>
                  <Select required value={issueForm.studentId} onChange={(e) => setIssueForm({ ...issueForm, studentId: e.target.value })}>
                    <option value="">Select Student</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.studentIdCode})</option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60 flex justify-between">
                <span>Standard Return Due Date</span>
                <span className="font-mono font-semibold">{new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)}</span>
              </div>
            </Card>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setLibraryPageMode('none')}>Cancel &amp; Return</Button>
              <Button type="submit">Confirm &amp; Issue Book</Button>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'library' && libraryPageMode === 'none' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold">Library Catalog</h2>
              <Button size="sm" onClick={() => setLibraryPageMode('add_book')}>
                <Plus className="h-3.5 w-3.5" /> Register Book
              </Button>
            </div>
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
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold">Book Borrowing &amp; Returns</h2>
              <Button size="sm" variant="outline" onClick={() => setLibraryPageMode('issue_book')}>
                <Plus className="h-3.5 w-3.5" /> Issue Book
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

      {activeSection === 'inventory' && showAddAssetPage && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowAddAssetPage(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Inventory &amp; Assets
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">Register School Asset / Stock Item</h2>
            <p className="text-xs text-slate-500">Track furniture, ICT hardware, lab equipment, and consumables across campus blocks.</p>
          </div>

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
              setShowAddAssetPage(false);
              setNotice('Asset/stock item recorded.');
            }}
            className="space-y-6 max-w-4xl text-xs"
          >
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Asset Classification &amp; Location</h3>
                <p className="text-xs text-slate-500">Identify the asset name, department/room location, and supplier.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Item / Asset Name *</label>
                  <Input required placeholder="e.g. Classroom Dual Desk, Dell Desktop PC" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Asset Category</label>
                  <Select value={assetForm.category} onChange={(e) => setAssetForm({ ...assetForm, category: e.target.value })}>
                    <option value="Furniture">Furniture</option>
                    <option value="ICT & Lab">ICT &amp; Lab Equipment</option>
                    <option value="Stationery">Stationery &amp; Supplies</option>
                    <option value="Facilities">Campus Facilities</option>
                    <option value="Other">Other</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Assigned Room / Campus Block *</label>
                  <Input required placeholder="e.g. Main Block, Science Lab 1" value={assetForm.location} onChange={(e) => setAssetForm({ ...assetForm, location: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Supplier / Vendor</label>
                  <Input placeholder="Supplier company name" value={assetForm.supplierName} onChange={(e) => setAssetForm({ ...assetForm, supplierName: e.target.value })} />
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Quantity &amp; Valuation</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Quantity in Stock *</label>
                  <Input type="number" min={1} required value={assetForm.quantity} onChange={(e) => setAssetForm({ ...assetForm, quantity: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Reorder Threshold</label>
                  <Input type="number" min={0} value={assetForm.reorderLevel} onChange={(e) => setAssetForm({ ...assetForm, reorderLevel: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Unit Cost ({school.currency}) *</label>
                  <Input type="number" step="0.01" min={0} required value={assetForm.unitCost} onChange={(e) => setAssetForm({ ...assetForm, unitCost: Number(e.target.value) })} />
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60 flex justify-between">
                <span>Total Asset Valuation</span>
                <span className="font-mono font-bold tabular-nums">{formatMoney((Number(assetForm.quantity) || 0) * (Number(assetForm.unitCost) || 0), school.currency)}</span>
              </div>
            </Card>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAddAssetPage(false)}>Cancel &amp; Return</Button>
              <Button type="submit"><Plus className="h-4 w-4" /> Save Asset Record</Button>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'inventory' && !showAddAssetPage && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">Inventory &amp; Fixed Assets</h2>
            <Button size="sm" onClick={() => setShowAddAssetPage(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Asset / Stock Item
            </Button>
          </div>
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

      {activeSection === 'transport' && showAddVehiclePage && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowAddVehiclePage(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Transport Fleet
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">Register School Bus &amp; Route</h2>
            <p className="text-xs text-slate-500">Add a transport vehicle, assign driver credentials, and set per-term bus fees.</p>
          </div>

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
              setVehicleForm({ ...vehicleForm, registrationNumber: '', driverName: '', driverPhone: '', routeName: '' });
              setShowAddVehiclePage(false);
              setNotice('Vehicle and route registered.');
            }}
            className="space-y-6 max-w-4xl text-xs"
          >
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Vehicle Specifications &amp; Capacity</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Registration Number *</label>
                  <Input required placeholder="e.g. GR-4421-24" value={vehicleForm.registrationNumber} onChange={(e) => setVehicleForm({ ...vehicleForm, registrationNumber: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Vehicle Model</label>
                  <Input placeholder="e.g. Toyota Coaster Bus" value={vehicleForm.model} onChange={(e) => setVehicleForm({ ...vehicleForm, model: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Seating Capacity</label>
                  <Input type="number" min={1} value={vehicleForm.capacity} onChange={(e) => setVehicleForm({ ...vehicleForm, capacity: Number(e.target.value) })} />
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Assigned Driver, Route &amp; Term Tariff</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Assigned Route Name *</label>
                  <Input required placeholder="e.g. East Legon - Airport - Cantonments" value={vehicleForm.routeName} onChange={(e) => setVehicleForm({ ...vehicleForm, routeName: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Term Transport Fee ({school.currency}) *</label>
                  <Input type="number" step="0.01" min={0} required value={vehicleForm.termFee} onChange={(e) => setVehicleForm({ ...vehicleForm, termFee: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Driver Full Name *</label>
                  <Input required placeholder="Driver name" value={vehicleForm.driverName} onChange={(e) => setVehicleForm({ ...vehicleForm, driverName: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Driver Phone Number</label>
                  <Input placeholder="+233 24 000 0000" value={vehicleForm.driverPhone} onChange={(e) => setVehicleForm({ ...vehicleForm, driverPhone: e.target.value })} />
                </div>
              </div>
            </Card>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAddVehiclePage(false)}>Cancel &amp; Return</Button>
              <Button type="submit"><Plus className="h-4 w-4" /> Register Vehicle &amp; Route</Button>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'transport' && !showAddVehiclePage && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">Transport Fleet &amp; Routes</h2>
            <Button size="sm" onClick={() => setShowAddVehiclePage(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Bus Route
            </Button>
          </div>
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

      {activeSection === 'boarding' && showAddHousePage && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowAddHousePage(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Boarding &amp; Houses
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">Create Boarding House / Dormitory</h2>
            <p className="text-xs text-slate-500">Define dormitory capacity, assigned house master/mistress, and term boarding fees.</p>
          </div>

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
              setShowAddHousePage(false);
              setNotice('Boarding house registered.');
            }}
            className="space-y-6 max-w-3xl text-xs"
          >
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. House Details &amp; Capacity</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">House / Hall Name *</label>
                  <Input required placeholder="e.g. Aggrey House, Nkrumah Hall" value={houseForm.name} onChange={(e) => setHouseForm({ ...houseForm, name: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Gender Allocation *</label>
                  <Select value={houseForm.gender} onChange={(e) => setHouseForm({ ...houseForm, gender: e.target.value as 'Male' | 'Female' | 'Mixed' })}>
                    <option value="Male">Male Boarding House</option>
                    <option value="Female">Female Boarding House</option>
                    <option value="Mixed">Mixed / Junior Annex</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">House Master / Mistress *</label>
                  <Input required placeholder="Assigned staff supervisor" value={houseForm.houseMasterName} onChange={(e) => setHouseForm({ ...houseForm, houseMasterName: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Total Bed Capacity *</label>
                  <Input type="number" min={1} required value={houseForm.totalBeds} onChange={(e) => setHouseForm({ ...houseForm, totalBeds: Number(e.target.value) })} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1.5">Term Boarding Fee ({school.currency}) *</label>
                  <Input type="number" step="0.01" min={0} required value={houseForm.termBoardingFee} onChange={(e) => setHouseForm({ ...houseForm, termBoardingFee: Number(e.target.value) })} />
                </div>
              </div>
            </Card>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAddHousePage(false)}>Cancel &amp; Return</Button>
              <Button type="submit"><Plus className="h-4 w-4" /> Create Boarding House</Button>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'boarding' && !showAddHousePage && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">Boarding &amp; House Management</h2>
            <Button size="sm" onClick={() => setShowAddHousePage(true)}>
              <Plus className="h-3.5 w-3.5" /> Create Boarding House
            </Button>
          </div>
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

      {activeSection === 'elearning' && showAddMaterialPage && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowAddMaterialPage(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to E-Learning Hub
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">Publish E-Learning Material or CBT Quiz</h2>
            <p className="text-xs text-slate-500">Published resources appear immediately inside the Student &amp; Parent portals for the selected class.</p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!matForm.title.trim()) return;
              setMatError('');
              setPublishingMat(true);
              const isClassroom = matForm.type === 'Online Classroom';
              const classroomUrl =
                isClassroom && !matForm.meetingUrl.trim()
                  ? `https://meet.jit.si/edugap-${(school.name || school.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`
                  : matForm.meetingUrl.trim();
              try {
                const created = await publishTeacherMaterial({
                  schoolId: school.id,
                  title: matForm.title.trim(),
                  subjectId: matForm.subjectId,
                  classId: matForm.classId,
                  type: matForm.type,
                  description: matForm.description,
                  resourceUrl: matForm.resourceUrl.trim() || (isClassroom ? classroomUrl : undefined),
                  ...(matAttachment
                    ? {
                        attachmentUrl: matAttachment.attachmentUrl,
                        attachmentName: matAttachment.attachmentName,
                        attachmentMime: matAttachment.attachmentMime,
                        attachmentSizeBytes: matAttachment.attachmentSizeBytes,
                      }
                    : {}),
                  platform: isClassroom ? matForm.platform : undefined,
                  meetingUrl: isClassroom ? classroomUrl : undefined,
                  scheduledDate: isClassroom ? matForm.scheduledDate || undefined : undefined,
                  scheduledTime: isClassroom ? matForm.scheduledTime || undefined : undefined,
                  durationMinutes: isClassroom ? Number(matForm.durationMinutes || 45) : undefined,
                  isVacationClass: isClassroom ? matForm.isVacationClass : undefined,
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
                onMaterialCreated?.(created);
                setMatForm({ ...matForm, title: '', description: '', resourceUrl: '', meetingUrl: '', quizPrompt: '' });
                setMatAttachment(null);
                setShowAddMaterialPage(false);
                setNotice('Learning material published to Student Portal.');
              } catch (err) {
                setMatError(err instanceof Error ? err.message : 'Unable to publish learning material.');
              } finally {
                setPublishingMat(false);
              }
            }}
            className="space-y-6 max-w-4xl text-xs"
          >
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Material Placement &amp; Format</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1.5">Resource Title *</label>
                  <Input required placeholder="e.g. Quadratic Equations Worksheet 3" value={matForm.title} onChange={(e) => setMatForm({ ...matForm, title: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Material Type *</label>
                  <Select value={matForm.type} onChange={(e) => setMatForm({ ...matForm, type: e.target.value as LearningMaterial['type'] })}>
                    <option value="PDF Note">PDF Note</option>
                    <option value="Slide Deck">Slide Deck (Interactive Slides)</option>
                    <option value="Video Lesson">Video Lesson</option>
                    <option value="Assignment">Assignment</option>
                    <option value="Online Quiz">Online Quiz</option>
                    <option value="Online Classroom">Online Classroom (Vacation / Live)</option>
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Target Class *</label>
                  <Select value={matForm.classId} onChange={(e) => setMatForm({ ...matForm, classId: e.target.value })}>
                    {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Subject *</label>
                  <Select value={matForm.subjectId} onChange={(e) => setMatForm({ ...matForm, subjectId: e.target.value })}>
                    {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                </div>
                {matForm.type === 'Online Classroom' ? (
                  <>
                    <div>
                      <label className="block font-medium mb-1.5">Platform</label>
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
                      <label className="block font-medium mb-1.5">Session Date</label>
                      <Input
                        type="date"
                        value={matForm.scheduledDate}
                        onChange={(e) => setMatForm({ ...matForm, scheduledDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1.5">Start Time</label>
                      <Input
                        type="time"
                        value={matForm.scheduledTime}
                        onChange={(e) => setMatForm({ ...matForm, scheduledTime: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                      <div>
                        <label className="block font-medium mb-1.5">Meeting URL (optional — auto-generates Jitsi if blank)</label>
                        <Input
                          placeholder="https://meet.jit.si/..."
                          value={matForm.meetingUrl}
                          onChange={(e) => setMatForm({ ...matForm, meetingUrl: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1.5">Optional Handout / Reference Link</label>
                        <Input
                          placeholder="https://..."
                          value={matForm.resourceUrl}
                          onChange={(e) => setMatForm({ ...matForm, resourceUrl: e.target.value })}
                        />
                      </div>
                      <label className="flex items-center gap-2 font-medium cursor-pointer pb-1 sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={matForm.isVacationClass}
                          onChange={(e) => setMatForm({ ...matForm, isVacationClass: e.target.checked })}
                        />
                        <span>Vacation / Holiday Online Class</span>
                      </label>
                    </div>
                  </>
                ) : (
                  <div>
                    <label className="block font-medium mb-1.5">External Document / Video URL (Optional)</label>
                    <Input placeholder="https://..." value={matForm.resourceUrl} onChange={(e) => setMatForm({ ...matForm, resourceUrl: e.target.value })} />
                  </div>
                )}

                <div className="sm:col-span-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-950/40 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <Paperclip className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>Upload File Attachment (PDF, Word, Slides, Excel, Image, Audio/Video · Max 6 MB)</span>
                      </div>
                      <p className="text-[11px] text-slate-500">Attach documents or worksheets for students on any class note or Online Classroom session.</p>
                    </div>
                    <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer shrink-0">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingMatFile ? 'Uploading...' : matAttachment ? 'Replace File' : 'Upload File'}</span>
                      <input
                        type="file"
                        disabled={uploadingMatFile || publishingMat}
                        accept=".pdf,.doc,.docx,.odt,.rtf,.ppt,.pptx,.odp,.xls,.xlsx,.txt,.csv,.png,.jpg,.jpeg,.webp,.mp3,.m4a,.wav,.mp4,.webm"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setMatError('');
                          setUploadingMatFile(true);
                          try {
                            const uploaded = await uploadTeacherMaterialFile({
                              schoolId: school.id,
                              classId: matForm.classId,
                              file,
                            });
                            setMatAttachment(uploaded);
                            if (!matForm.title.trim()) {
                              setMatForm((prev) => ({
                                ...prev,
                                title: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(),
                              }));
                            }
                          } catch (err) {
                            setMatError(err instanceof Error ? err.message : 'Unable to upload file.');
                          } finally {
                            setUploadingMatFile(false);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  </div>
                  {matAttachment && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                      <span className="truncate font-medium text-emerald-950 dark:text-emerald-200">
                        Attached: <strong>{matAttachment.attachmentName}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setMatAttachment(null)}
                        className="p-1 text-emerald-800 hover:text-rose-600 cursor-pointer"
                        aria-label="Remove attachment"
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

                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1.5">Instructions / Study Description</label>
                  <Textarea
                    className="min-h-[84px]"
                    placeholder="Provide reading instructions, submission expectations, or topic objectives..."
                    value={matForm.description}
                    onChange={(e) => setMatForm({ ...matForm, description: e.target.value })}
                  />
                </div>
              </div>
            </Card>

            {matForm.type === 'Online Quiz' && (
              <Card className="p-6 space-y-4">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-base font-bold text-slate-950 dark:text-white">02. Online CBT Quiz Question</h3>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Objective Question Prompt *</label>
                  <Input required placeholder="Enter quiz question" value={matForm.quizPrompt} onChange={(e) => setMatForm({ ...matForm, quizPrompt: e.target.value })} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium mb-1.5">Option A</label>
                    <Input placeholder="Choice A" value={matForm.optA} onChange={(e) => setMatForm({ ...matForm, optA: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">Option B</label>
                    <Input placeholder="Choice B" value={matForm.optB} onChange={(e) => setMatForm({ ...matForm, optB: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">Option C</label>
                    <Input placeholder="Choice C" value={matForm.optC} onChange={(e) => setMatForm({ ...matForm, optC: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-medium mb-1.5">Correct Option</label>
                    <Select value={matForm.correctIndex} onChange={(e) => setMatForm({ ...matForm, correctIndex: Number(e.target.value) })}>
                      <option value={0}>Correct: Option A</option>
                      <option value={1}>Correct: Option B</option>
                      <option value={2}>Correct: Option C</option>
                    </Select>
                  </div>
                </div>
              </Card>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAddMaterialPage(false)}>Cancel &amp; Return</Button>
              <Button type="submit" disabled={uploadingMatFile || publishingMat}>
                <Plus className="h-4 w-4" />
                {uploadingMatFile ? 'Uploading File...' : publishingMat ? 'Publishing...' : 'Publish to Student Portal'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'elearning' && !showAddMaterialPage && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">E-Learning Materials &amp; Online CBT Quizzes</h2>
            <Button size="sm" onClick={() => setShowAddMaterialPage(true)}>
              <Plus className="h-3.5 w-3.5" /> Publish Material / Quiz
            </Button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {learningMaterials.map((m) => {
              const safeAtt =
                m.attachmentUrl && /^https?:\/\//i.test(m.attachmentUrl.trim())
                  ? m.attachmentUrl.trim()
                  : null;
              const safeUrl =
                (m.meetingUrl || m.resourceUrl) &&
                /^https?:\/\//i.test((m.meetingUrl || m.resourceUrl || '').trim())
                  ? (m.meetingUrl || m.resourceUrl || '').trim()
                  : null;
              const slideCount = m.recordedTeaching?.slides?.length || m.slides?.length || 0;
              const hasInAppView = Boolean(slideCount > 0 || safeAtt);
              return (
              <div key={m.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <strong>{m.title}</strong> · {m.type}
                  {m.attachmentName ? ` · File: ${m.attachmentName}` : ''}
                  <p className="text-slate-500">{m.description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(m.type === 'Online Classroom' ||
                    m.type === 'Slide Deck' ||
                    m.type === 'PDF Note' ||
                    m.type === 'Assignment') && (
                    <Button size="sm" onClick={() => setLiveClassroomMaterial(m)}>
                      <PenTool className="h-3 w-3" />{' '}
                      {m.type === 'Online Classroom' ? 'Start Live Board' : 'Present Live'}
                    </Button>
                  )}
                  {hasInAppView && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setPreviewLessonMaterial(m)}
                    >
                      <Eye className="h-3 w-3" /> View In-App
                    </Button>
                  )}
                  {safeAtt && (
                    <a
                      href={safeAtt}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                    >
                      <Download className="h-3 w-3" /> File
                    </a>
                  )}
                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                    >
                      <ExternalLink className="h-3 w-3" /> Open
                    </a>
                  )}
                  <span className="font-mono text-slate-500">{formatDate(m.createdAt)}</span>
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
        </Card>
      )}

      {activeSection === 'welfare_clinic' && showAddWelfarePage && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-slate-200 pb-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowAddWelfarePage(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Welfare &amp; Clinic Log
            </button>
            <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">Log Clinic, Welfare or Conduct Case</h2>
            <p className="text-xs text-slate-500">Staff-restricted student medical, counselling, commendation, or disciplinary documentation.</p>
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
              setShowAddWelfarePage(false);
              setNotice('Restricted welfare/clinic record logged.');
            }}
            className="space-y-6 max-w-3xl text-xs"
          >
            <Card className="p-6 space-y-4">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">01. Student &amp; Case Information</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium mb-1.5">Student *</label>
                  <Select value={welfareForm.studentId} onChange={(e) => setWelfareForm({ ...welfareForm, studentId: e.target.value })}>
                    {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.studentIdCode})</option>)}
                  </Select>
                </div>
                <div>
                  <label className="block font-medium mb-1.5">Record Category *</label>
                  <Select value={welfareForm.recordType} onChange={(e) => setWelfareForm({ ...welfareForm, recordType: e.target.value as WelfareClinicRecord['recordType'] })}>
                    <option value="Clinic Visit">Clinic Visit</option>
                    <option value="First Aid">First Aid</option>
                    <option value="Discipline">Discipline</option>
                    <option value="Commendation">Commendation</option>
                    <option value="Counselling">Counselling</option>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1.5">Clinical / Incident Summary *</label>
                  <Textarea
                    required
                    className="min-h-[84px]"
                    placeholder="Document observations, symptoms, commendation details, or incident description..."
                    value={welfareForm.summary}
                    onChange={(e) => setWelfareForm({ ...welfareForm, summary: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1.5">Action Taken &amp; Follow-Up</label>
                  <Textarea
                    className="min-h-[72px]"
                    placeholder="Medication dispensed, guardian notified, counselling follow-up..."
                    value={welfareForm.actionTaken}
                    onChange={(e) => setWelfareForm({ ...welfareForm, actionTaken: e.target.value })}
                  />
                </div>
              </div>
            </Card>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAddWelfarePage(false)}>Cancel &amp; Return</Button>
              <Button type="submit"><Plus className="h-4 w-4" /> Save Restricted Record</Button>
            </div>
          </form>
        </div>
      )}

      {activeSection === 'welfare_clinic' && !showAddWelfarePage && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold">Discipline, Welfare &amp; School Clinic (Staff Restricted)</h2>
              <p className="text-xs text-slate-500">Sensitive student health and behavioural records protected by staff-only access rules.</p>
            </div>
            <Button size="sm" onClick={() => setShowAddWelfarePage(true)}>
              <Plus className="h-3.5 w-3.5" /> Log Clinic / Welfare Case
            </Button>
          </div>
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
              <div className="flex-1 min-w-0 w-full sm:min-w-[180px] space-y-1.5">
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
                          maxSize: 384,
                          quality: 0.88,
                          preserveTransparency: true,
                        });
                        await updateSchoolProfile(school.id, { logoUrl });
                        const baseUpdated: School = { ...school, logoUrl, pwaIcons: undefined };
                        onSchoolUpdated?.(baseUpdated);
                        void syncSchoolPwaIcons(school.id, logoUrl).then((res) => {
                          if (res.ok && res.pwaIcons) {
                            onSchoolUpdated?.({ ...baseUpdated, pwaIcons: res.pwaIcons });
                          }
                        });
                        await logAuditEvent(school.id, actorUid, actorEmail, 'LOGO_UPDATED', 'schools', school.id, 'Updated official school logo');
                        setNotice('Official school logo updated across portals, installed apps, and PDF documents.');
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
                        onSchoolUpdated?.({ ...school, logoUrl: '', pwaIcons: undefined });
                        void clearSchoolPwaIcons(school.id);
                        setNotice('School logo removed.');
                      }}
                    >
                      <X className="h-3.5 w-3.5" /> Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Fee Collection Mode (Termly vs Daily Divided by Days in Term) */}
            {(() => {
              const feePreview = computeApplicableFeeItems({
                school: { ...school, feeCollectionMode, termSchoolDays },
                feeStructures,
                currentTermId: terms[0]?.id || school.activeTermId,
              });
              return (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                      School Fee Collection Mode &amp; Term Days
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Choose whether parents pay the Termly Fee Structure in lump/installments or collect fees daily (system automatically divides the Termly Fee Structure by the number of school days in the term).
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-medium mb-1">Collection Mode</label>
                      <Select
                        value={feeCollectionMode}
                        onChange={(e) =>
                          setFeeCollectionMode(e.target.value as 'termly' | 'daily' | 'weekly')
                        }
                      >
                        <option value="termly">Termly Bill (Standard Term Schedule)</option>
                        <option value="daily">Daily Collection (Termly Fee ÷ Term Days)</option>
                        <option value="weekly">Weekly Collection (5-Day Installments)</option>
                      </Select>
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Number of School Days in Term</label>
                      <Input
                        type="number"
                        min={1}
                        max={250}
                        value={termSchoolDays}
                        onChange={(e) =>
                          setTermSchoolDays(Math.min(250, Math.max(1, Number(e.target.value) || 1)))
                        }
                      />
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-900/80 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Total Termly Fee Structure:</span>
                      <strong className="font-mono tabular-nums text-slate-950 dark:text-white">
                        {formatMoney(feePreview.termlySubtotal, school.currency)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">
                        Daily Equivalent ({feePreview.termSchoolDays} days/term):
                      </span>
                      <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatMoney(feePreview.dailyPayableRate, school.currency)} / day
                      </strong>
                    </div>
                    {feePreview.items.length > 0 && feeCollectionMode === 'daily' && (
                      <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {feePreview.items.slice(0, 6).map((item) => (
                          <div key={item.id} className="flex items-center justify-between gap-2">
                            <span className="truncate">{item.name}:</span>
                            <span className="font-mono font-semibold shrink-0">
                              {formatMoney(item.dailyAmount, school.currency)}/day
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {feePreview.items.length === 0 && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        Configure your Fee Structure items in Fees &amp; Accounting to see itemized daily &amp; termly amounts.
                      </p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    disabled={savingFeeMode}
                    onClick={async () => {
                      setSavingFeeMode(true);
                      try {
                        const res = await saveSchoolFeeConfig(school.id, {
                          feeCollectionMode,
                          termSchoolDays,
                        });
                        if (res.school && onSchoolUpdated) onSchoolUpdated(res.school);
                        setNotice(
                          feeCollectionMode === 'daily'
                            ? `Daily Fee Collection enabled — Termly Fee Structure will be divided by ${termSchoolDays} school days across Report Cards & Parent Portal.`
                            : `Fee collection mode set to ${feeCollectionMode} (${termSchoolDays} days/term).`
                        );
                      } catch (err) {
                        setNotice(err instanceof Error ? err.message : 'Unable to save fee collection mode.');
                      } finally {
                        setSavingFeeMode(false);
                      }
                    }}
                  >
                    {savingFeeMode ? 'Saving Fee Mode...' : 'Save Fee Collection Mode'}
                  </Button>
                </div>
              );
            })()}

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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">School SMS Sender ID &amp; Quota</h3>
                  <p className="text-[11px] text-slate-500">
                    All schools send SMS through the Platform Owner&apos;s central Arkesel API. Your Sender ID is automatically registered on the owner&apos;s Arkesel account and you will be notified inside the system once approved. Verified SMS top-ups credit <strong>85%</strong> of purchased units to your school balance.
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smsEnabled}
                    onChange={(e) => setSmsEnabled(e.target.checked)}
                  />
                  <span>SMS Enabled</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/50">
                <span>
                  SMS Credit Quota:{' '}
                  <strong className="font-mono tabular-nums">
                    {school.smsCredits} / {school.smsLimit ?? 100} credits
                  </strong>
                </span>
                <Button size="sm" variant="gold" onClick={() => setTopUpOpen(true)}>
                  <Coins className="h-3.5 w-3.5" /> Top Up SMS Package
                </Button>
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
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={senderRegisterBusy}
                  onClick={async () => {
                    const cleaned = smsSenderId.replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11).toUpperCase();
                    if (cleaned.replace(/\s+/g, '').length < 3) {
                      setNotice('Sender ID must be at least 3 alphanumeric characters.');
                      return;
                    }
                    setSenderRegisterBusy(true);
                    try {
                      const res = await saveSchoolSmsSettings(school.id, {
                        smsSenderId: cleaned,
                        smsEnabled,
                        smsNotificationTargets: smsTargets,
                      });
                      await logAuditEvent(school.id, actorUid, actorEmail, 'SMS_SETTINGS_UPDATED', 'schools', school.id, `Updated SMS Sender ID to ${cleaned}`);
                      setSmsSenderId(cleaned);
                      setSenderStatusInfo({
                        approved: res.senderSync.approved,
                        registered: res.senderSync.registered,
                        defaultSenderId: res.senderSync.defaultSenderId,
                        message: res.senderSync.message,
                      });
                      setNotice(res.senderSync.message);
                    } catch (err) {
                      setNotice(err instanceof Error ? err.message : 'Unable to save SMS Sender settings.');
                    } finally {
                      setSenderRegisterBusy(false);
                    }
                  }}
                >
                  {senderRegisterBusy ? 'Saving & Registering...' : 'Save SMS Sender Settings'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={senderCheckBusy}
                  onClick={async () => {
                    const cleaned = smsSenderId.replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11).toUpperCase();
                    if (cleaned.replace(/\s+/g, '').length < 3) {
                      setNotice('Enter at least 3 alphanumeric characters to check Sender ID status.');
                      return;
                    }
                    setSenderCheckBusy(true);
                    try {
                      const st = await checkSchoolSenderIdStatus(school.id, cleaned);
                      setSenderStatusInfo(st);
                    } finally {
                      setSenderCheckBusy(false);
                    }
                  }}
                >
                  {senderCheckBusy ? 'Checking...' : 'Check Arkesel Approval'}
                </Button>
                {senderStatusInfo && !senderStatusInfo.approved && !senderStatusInfo.registered && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={senderRegisterBusy}
                    onClick={async () => {
                      const cleaned = smsSenderId.replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11).toUpperCase();
                      setSenderRegisterBusy(true);
                      try {
                        const res = await registerSchoolSenderId(
                          school.id,
                          cleaned,
                          `Official SMS notifications, fee receipts, and exam notices for ${school.name}.`
                        );
                        setSenderStatusInfo((prev) => ({
                          approved: Boolean(res.approved),
                          registered: res.ok,
                          defaultSenderId: res.defaultSenderId ?? prev?.defaultSenderId,
                          message: res.message,
                        }));
                        setNotice(res.message);
                      } finally {
                        setSenderRegisterBusy(false);
                      }
                    }}
                  >
                    {senderRegisterBusy ? 'Submitting...' : 'Request Arkesel Approval'}
                  </Button>
                )}
              </div>
              {senderStatusInfo && (
                <div
                  className={`rounded-lg border p-2.5 text-[11px] leading-relaxed ${
                    senderStatusInfo.approved
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
                  }`}
                >
                  <div>{senderStatusInfo.message}</div>
                  {!senderStatusInfo.approved && senderStatusInfo.defaultSenderId && (
                    <button
                      type="button"
                      onClick={() => setSmsSenderId(senderStatusInfo.defaultSenderId || smsSenderId)}
                      className="mt-1 font-semibold underline cursor-pointer"
                    >
                      Use approved platform Sender ID ({senderStatusInfo.defaultSenderId})
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold flex items-center gap-1.5">
                    <CreditCard className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                    Online Fee Collection Gateways (School Account)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Configured exclusively by your School Administrator so student &amp; parent fee collections settle into your school&apos;s own merchant account. Secret keys are encrypted at rest on the server.
                  </p>
                </div>
                <Button size="sm" variant="outline" disabled={gwLoading} onClick={loadSchoolPaymentStatus}>
                  <RefreshCw className={`h-3.5 w-3.5 ${gwLoading ? 'animate-spin' : ''}`} />
                  Refresh Status
                </Button>
              </div>

              {gwStatus && !gwStatus.isSchoolAdmin ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  Only an approved School Administrator or Proprietor can view or update fee-collection payment credentials.
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Paystack */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold">
                        Paystack Fee Checkout{' '}
                        <span
                          className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            gwStatus?.paystackConfigured
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {gwStatus?.paystackConfigured ? `Saved (${gwStatus.paystackMode})` : 'Not Configured'}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={gwTesting.paystack || !gwStatus?.paystackConfigured}
                        onClick={async () => {
                          setGwTesting((p) => ({ ...p, paystack: true }));
                          try {
                            const r = await testSchoolPaymentSettings(school.id, 'paystack');
                            setGwTestFeedback((p) => ({ ...p, paystack: { ok: r.ok, message: r.message } }));
                          } finally {
                            setGwTesting((p) => ({ ...p, paystack: false }));
                          }
                        }}
                      >
                        {gwTesting.paystack ? 'Testing...' : 'Test Paystack'}
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">Paystack Public Key</label>
                        <Input
                          placeholder="pk_test_... or pk_live_..."
                          value={payGwForm.paystackPublicKey}
                          onChange={(e) => setPayGwForm({ ...payGwForm, paystackPublicKey: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Paystack Secret Key {gwStatus?.paystackSecretMasked ? `(Saved: ${gwStatus.paystackSecretMasked})` : ''}
                        </label>
                        <Input
                          type="password"
                          autoComplete="new-password"
                          placeholder={gwStatus?.paystackSecretMasked ? 'Leave blank to keep saved key' : 'sk_test_... or sk_live_...'}
                          value={payGwForm.paystackSecretKey}
                          onChange={(e) => setPayGwForm({ ...payGwForm, paystackSecretKey: e.target.value })}
                        />
                      </div>
                    </div>
                    {gwTestFeedback.paystack && (
                      <p className={`text-[11px] ${gwTestFeedback.paystack.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                        {gwTestFeedback.paystack.message}
                      </p>
                    )}
                  </div>

                  {/* Hubtel */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold">
                        Hubtel Online Checkout{' '}
                        <span
                          className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            gwStatus?.hubtelConfigured
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {gwStatus?.hubtelConfigured ? 'Configured' : 'Not Configured'}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={gwTesting.hubtel || !gwStatus?.hubtelConfigured}
                        onClick={async () => {
                          setGwTesting((p) => ({ ...p, hubtel: true }));
                          try {
                            const r = await testSchoolPaymentSettings(school.id, 'hubtel');
                            setGwTestFeedback((p) => ({ ...p, hubtel: { ok: r.ok, message: r.message } }));
                          } finally {
                            setGwTesting((p) => ({ ...p, hubtel: false }));
                          }
                        }}
                      >
                        {gwTesting.hubtel ? 'Testing...' : 'Test Hubtel'}
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Client ID {gwStatus?.hubtelClientIdMasked ? `(${gwStatus.hubtelClientIdMasked})` : ''}
                        </label>
                        <Input
                          type="password"
                          autoComplete="new-password"
                          placeholder={gwStatus?.hubtelClientIdMasked ? 'Keep existing' : 'Hubtel Client ID'}
                          value={payGwForm.hubtelClientId}
                          onChange={(e) => setPayGwForm({ ...payGwForm, hubtelClientId: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Client Secret {gwStatus?.hubtelClientSecretMasked ? `(${gwStatus.hubtelClientSecretMasked})` : ''}
                        </label>
                        <Input
                          type="password"
                          autoComplete="new-password"
                          placeholder={gwStatus?.hubtelClientSecretMasked ? 'Keep existing' : 'Hubtel Client Secret'}
                          value={payGwForm.hubtelClientSecret}
                          onChange={(e) => setPayGwForm({ ...payGwForm, hubtelClientSecret: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">Merchant POS Sales ID</label>
                        <Input
                          placeholder="e.g. 2021234"
                          value={payGwForm.hubtelPosId}
                          onChange={(e) => {
                            setPayGwForm({ ...payGwForm, hubtelPosId: e.target.value });
                            setHubtelPosId(e.target.value);
                          }}
                        />
                      </div>
                    </div>
                    {gwTestFeedback.hubtel && (
                      <p className={`text-[11px] ${gwTestFeedback.hubtel.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                        {gwTestFeedback.hubtel.message}
                      </p>
                    )}
                  </div>

                  {/* MTN MoMo */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold">
                        MTN Mobile Money Collections{' '}
                        <span
                          className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            gwStatus?.mtnMomoConfigured
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {gwStatus?.mtnMomoConfigured ? `Configured (${gwStatus.mtnMomoEnvironment})` : 'Not Configured'}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={gwTesting.mtnMomo || !gwStatus?.mtnMomoConfigured}
                        onClick={async () => {
                          setGwTesting((p) => ({ ...p, mtnMomo: true }));
                          try {
                            const r = await testSchoolPaymentSettings(school.id, 'mtnMomo');
                            setGwTestFeedback((p) => ({ ...p, mtnMomo: { ok: r.ok, message: r.message } }));
                          } finally {
                            setGwTesting((p) => ({ ...p, mtnMomo: false }));
                          }
                        }}
                      >
                        {gwTesting.mtnMomo ? 'Testing...' : 'Test MTN MoMo'}
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Subscription Key {gwStatus?.mtnMomoSubKeyMasked ? `(${gwStatus.mtnMomoSubKeyMasked})` : ''}
                        </label>
                        <Input
                          type="password"
                          autoComplete="new-password"
                          placeholder={gwStatus?.mtnMomoSubKeyMasked ? 'Keep existing' : 'Ocp-Apim-Subscription-Key'}
                          value={payGwForm.mtnMomoSubKey}
                          onChange={(e) => setPayGwForm({ ...payGwForm, mtnMomoSubKey: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          API User UUID {gwStatus?.mtnMomoApiUserMasked ? `(${gwStatus.mtnMomoApiUserMasked})` : ''}
                        </label>
                        <Input
                          placeholder={gwStatus?.mtnMomoApiUserMasked ? 'Keep existing' : 'UUID v4 API User'}
                          value={payGwForm.mtnMomoApiUser}
                          onChange={(e) => setPayGwForm({ ...payGwForm, mtnMomoApiUser: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          API Key {gwStatus?.mtnMomoApiKeyMasked ? `(${gwStatus.mtnMomoApiKeyMasked})` : ''}
                        </label>
                        <Input
                          type="password"
                          autoComplete="new-password"
                          placeholder={gwStatus?.mtnMomoApiKeyMasked ? 'Keep existing' : 'MoMo API Key'}
                          value={payGwForm.mtnMomoApiKey}
                          onChange={(e) => setPayGwForm({ ...payGwForm, mtnMomoApiKey: e.target.value })}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Mode</label>
                          <Select
                            value={payGwForm.mtnMomoEnvironment}
                            onChange={(e) =>
                              setPayGwForm({ ...payGwForm, mtnMomoEnvironment: e.target.value as 'sandbox' | 'live' })
                            }
                          >
                            <option value="sandbox">Sandbox</option>
                            <option value="live">Live</option>
                          </Select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Merchant Code</label>
                          <Input
                            placeholder="Optional"
                            value={payGwForm.momoMerchantCode}
                            onChange={(e) => {
                              setPayGwForm({ ...payGwForm, momoMerchantCode: e.target.value });
                              setMomoMerchantCode(e.target.value);
                            }}
                          />
                        </div>
                      </div>
                    </div>
                    {gwTestFeedback.mtnMomo && (
                      <p className={`text-[11px] ${gwTestFeedback.mtnMomo.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                        {gwTestFeedback.mtnMomo.message}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      disabled={gwSaving}
                      onClick={async () => {
                        setGwSaving(true);
                        try {
                          const updated = await saveSchoolPaymentSettings(school.id, {
                            ...(payGwForm.paystackPublicKey.trim()
                              ? { paystackPublicKey: payGwForm.paystackPublicKey.trim() }
                              : {}),
                            ...(payGwForm.paystackSecretKey.trim()
                              ? { paystackSecretKey: payGwForm.paystackSecretKey.trim() }
                              : {}),
                            ...(payGwForm.hubtelClientId.trim()
                              ? { hubtelClientId: payGwForm.hubtelClientId.trim() }
                              : {}),
                            ...(payGwForm.hubtelClientSecret.trim()
                              ? { hubtelClientSecret: payGwForm.hubtelClientSecret.trim() }
                              : {}),
                            hubtelPosId: payGwForm.hubtelPosId.trim(),
                            ...(payGwForm.mtnMomoSubKey.trim()
                              ? { mtnMomoSubKey: payGwForm.mtnMomoSubKey.trim() }
                              : {}),
                            ...(payGwForm.mtnMomoApiUser.trim()
                              ? { mtnMomoApiUser: payGwForm.mtnMomoApiUser.trim() }
                              : {}),
                            ...(payGwForm.mtnMomoApiKey.trim()
                              ? { mtnMomoApiKey: payGwForm.mtnMomoApiKey.trim() }
                              : {}),
                            mtnMomoEnvironment: payGwForm.mtnMomoEnvironment,
                            momoMerchantCode: payGwForm.momoMerchantCode.trim(),
                          });
                          setGwStatus((prev) => ({
                            ...updated,
                            isSchoolAdmin: prev?.isSchoolAdmin ?? true,
                          }));
                          setPayGwForm((prev) => ({
                            ...prev,
                            paystackSecretKey: '',
                            hubtelClientId: '',
                            hubtelClientSecret: '',
                            mtnMomoSubKey: '',
                            mtnMomoApiUser: '',
                            mtnMomoApiKey: '',
                          }));
                          await logAuditEvent(
                            school.id,
                            actorUid,
                            actorEmail,
                            'PAYMENT_SETTINGS_UPDATED',
                            'schools',
                            school.id,
                            'Updated encrypted school fee-collection payment gateway settings'
                          );
                          setNotice('School fee-collection payment gateway credentials encrypted and saved.');
                        } catch (err) {
                          setNotice(err instanceof Error ? err.message : 'Unable to save payment credentials.');
                        } finally {
                          setGwSaving(false);
                        }
                      }}
                    >
                      {gwSaving ? 'Encrypting & Saving...' : 'Save School Fee Gateways'}
                    </Button>
                    {(gwStatus?.paystackConfigured || gwStatus?.hubtelConfigured || gwStatus?.mtnMomoConfigured) && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={gwSaving}
                        onClick={async () => {
                          setGwSaving(true);
                          try {
                            const updated = await saveSchoolPaymentSettings(school.id, {
                              clearFields: [
                                'paystackSecretKey',
                                'paystackPublicKey',
                                'hubtelClientId',
                                'hubtelClientSecret',
                                'mtnMomoSubKey',
                                'mtnMomoApiUser',
                                'mtnMomoApiKey',
                              ],
                            });
                            setGwStatus((prev) => ({
                              ...updated,
                              isSchoolAdmin: prev?.isSchoolAdmin ?? true,
                            }));
                            setGwTestFeedback({});
                            setNotice('Cleared saved school payment gateway secrets.');
                          } catch (err) {
                            setNotice(err instanceof Error ? err.message : 'Failed to clear credentials.');
                          } finally {
                            setGwSaving(false);
                          }
                        }}
                      >
                        Clear Saved Keys
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-3 text-xs">
              <h3 className="text-sm font-semibold">Escalate Support Request to G’GAP Super Admin</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Ticket Subject *</label>
                  <Input placeholder="e.g. Sender ID update or billing reconciliation" value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} />
                </div>
                <div>
                  <label className="block font-medium mb-1">Priority</label>
                  <Select value={ticketForm.priority} onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value as 'low' | 'medium' | 'high' })}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High / Urgent</option>
                  </Select>
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Detailed Support Message *</label>
                <Textarea placeholder="Describe your technical or billing request..." value={ticketForm.message} onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })} />
              </div>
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
                    setGeneratedInviteCreds({
                      targetName: inviteForm.targetName.trim(),
                      role: inviteForm.role,
                      email: inviteForm.targetEmail.trim(),
                      signupUrl: res.signupUrl,
                      temporaryPassword: res.temporaryPassword,
                      accountStatus: res.accountStatus,
                      accountDetail: res.accountDetail,
                      source: 'settings',
                    });
                    await loadPortalSetupData();
                    setNotice(
                      `Issued ${inviteForm.role} portal link for ${inviteForm.targetName.trim()}${
                        res.temporaryPassword ? ' with temporary password' : ''
                      } — Email: ${res.emailResult?.status || 'skipped'}, SMS: ${res.smsResult?.status || 'skipped'}.`
                    );
                    setInviteForm({
                      ...inviteForm,
                      targetName: '',
                      targetPhone: '',
                      targetEmail: '',
                      employeeId: '',
                      linkedStudentIds: [],
                    });
                  } catch (err) {
                    setNotice(err instanceof Error ? err.message : 'Unable to generate portal invite.');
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
                      <option value="Departmental Head">Departmental Head</option>
                      <option value="Parent">Parent / Guardian</option>
                      <option value="Student">Student</option>
                      <option value="Accountant">Accountant / Bursar</option>
                      <option value="Human Resource Manager">Human Resource Manager</option>
                      <option value="Examination Officer">Examination Officer</option>
                      <option value="Librarian">Librarian</option>
                      <option value="Storekeeper">Storekeeper</option>
                      <option value="Transport Manager">Transport Manager</option>
                      <option value="Non-Teaching Staff" disabled>
                        Non-Teaching Staff (Send Payslip SMS from HR &amp; Payroll — No Login)
                      </option>
                      <option value="School Administrator">School Administrator</option>
                    </Select>
                  </div>
                  {(inviteForm.role === 'Teacher' ||
                    inviteForm.role === 'Class Teacher' ||
                    inviteForm.role === 'Departmental Head' ||
                    inviteForm.role === 'Accountant' ||
                    inviteForm.role === 'Human Resource Manager' ||
                    inviteForm.role === 'Examination Officer' ||
                    inviteForm.role === 'Librarian' ||
                    inviteForm.role === 'Storekeeper' ||
                    inviteForm.role === 'Transport Manager' ||
                    inviteForm.role === 'Non-Teaching Staff') &&
                    employees.length > 0 && (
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Recipient Full Name *</label>
                    <Input
                      required
                      placeholder="Full name"
                      value={inviteForm.targetName}
                      onChange={(e) => setInviteForm({ ...inviteForm, targetName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Phone Number (For SMS)</label>
                    <Input
                      placeholder="e.g. 024..."
                      value={inviteForm.targetPhone}
                      onChange={(e) => setInviteForm({ ...inviteForm, targetPhone: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Email Address (Receives Link &amp; Password)</label>
                    <Input
                      type="email"
                      placeholder="user@school.edu.gh"
                      value={inviteForm.targetEmail}
                      onChange={(e) => setInviteForm({ ...inviteForm, targetEmail: e.target.value })}
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inviteForm.sendSms}
                    onChange={(e) => setInviteForm({ ...inviteForm, sendSms: e.target.checked })}
                  />
                  <span>Automatically dispatch portal sign-in link via SMS &amp; Email</span>
                </label>

                <Button type="submit" size="sm" disabled={issuingInvite}>
                  <UserPlus className="h-3.5 w-3.5" />
                  {issuingInvite ? 'Generating Invite...' : 'Generate Sign-Up Invite & Link'}
                </Button>
              </form>

              {generatedSignupUrl && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40 space-y-2 text-xs">
                  <div className="font-semibold text-emerald-950 dark:text-emerald-200">
                    Generated Portal Sign-Up URL
                    {generatedInviteCreds?.source === 'settings' ? ` · ${generatedInviteCreds.targetName} (${generatedInviteCreds.role})` : ''}
                  </div>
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
                  {generatedInviteCreds?.source === 'settings' && generatedInviteCreds.temporaryPassword ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-emerald-200/70 dark:border-emerald-800/70">
                      <span className="font-semibold text-emerald-950 dark:text-emerald-200">Temporary Password:</span>
                      <code className="rounded bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 px-2 py-0.5 font-mono font-bold tracking-wider">
                        {generatedInviteCreds.temporaryPassword}
                      </code>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => navigator.clipboard?.writeText(generatedInviteCreds.temporaryPassword || '')}
                      >
                        <Copy className="h-3 w-3" /> Copy Password
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          navigator.clipboard?.writeText(
                            `Portal Link: ${generatedSignupUrl}\nEmail: ${generatedInviteCreds.email || ''}\nTemporary Password: ${generatedInviteCreds.temporaryPassword}`
                          )
                        }
                      >
                        <Copy className="h-3 w-3" /> Copy Credentials
                      </Button>
                    </div>
                  ) : generatedInviteCreds?.source === 'settings' && generatedInviteCreds.accountDetail ? (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{generatedInviteCreds.accountDetail}</p>
                  ) : null}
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
                      const slug = String(school.portalSlug || school.name || school.schoolCode || '')
                        .toLowerCase()
                        .normalize('NFKD')
                        .replace(/[\u0300-\u036f]/g, '')
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-+|-+$/g, '')
                        .slice(0, 56);
                      const originStr = typeof window !== 'undefined' ? window.location.origin : '';
                      const url = slug
                        ? `${originStr}/school/${encodeURIComponent(slug)}?invite=${encodeURIComponent(inv.id)}&role=${encodeURIComponent(inv.role)}`
                        : `${originStr}/?invite=${inv.id}`;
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
            <Card className="p-6 space-y-4">
              <div className="flex items-start gap-2.5">
                <CalendarCheck className="h-5 w-5 text-emerald-800 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-lg font-bold">School Reopening &amp; Student Return Deadline</h2>
                  <p className="text-xs text-slate-500">
                    Set the official reopening date and deadline for continuing students to register their return on the Student Portal.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Reopening Term / Session Label</label>
                  <Input
                    placeholder="e.g. Term 2 · 2026/2027 Academic Year"
                    value={reopeningTermLabel}
                    onChange={(e) => setReopeningTermLabel(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">School Reopening Date</label>
                  <Input
                    type="date"
                    value={reopeningDate}
                    onChange={(e) => setReopeningDate(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Student Registration Deadline</label>
                  <Input
                    type="date"
                    value={reopeningDeadline}
                    onChange={(e) => setReopeningDeadline(e.target.value)}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={reopeningEnabled}
                  onChange={(e) => setReopeningEnabled(e.target.checked)}
                />
                <span>Allow continuing students to confirm return on Student Portal</span>
              </label>
              <Button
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
                        ? `Saved school reopening (${reopeningDate || 'TBA'}) with student registration deadline ${reopeningDeadline}.`
                        : 'Saved school reopening registration configuration.'
                    );
                  } catch (err) {
                    setNotice(err instanceof Error ? err.message : 'Unable to save reopening settings.');
                  } finally {
                    setSavingReopening(false);
                  }
                }}
              >
                {savingReopening ? 'Saving...' : 'Save Reopening & Deadline'}
              </Button>
            </Card>

            <ReportCardThemeEditor
              school={school}
              actorUid={actorUid}
              actorEmail={actorEmail}
              onSaved={setNotice}
              onSchoolUpdated={onSchoolUpdated}
            />

            <SchoolWhatsAppEditorCard
              school={school}
              onSchoolUpdated={onSchoolUpdated}
              onSaved={setNotice}
            />

            <AdminFeedingMenuEditorCard
              school={school}
              actorEmail={actorEmail}
              onSchoolUpdated={onSchoolUpdated}
              onSaved={setNotice}
            />
          </div>
        </div>
      )}

      <SmsTopUpModal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        school={school}
        onSuccess={(newCredits, newLimit) => {
          setNotice(`SMS package credited! New balance: ${newCredits} / ${newLimit} credits.`);
        }}
      />

      <LiveClassroomBoardModal
        open={Boolean(liveClassroomMaterial)}
        onClose={() => setLiveClassroomMaterial(null)}
        schoolId={school.id}
        material={liveClassroomMaterial}
        initialRole="teacher"
        availableSlideDecks={learningMaterials.filter(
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
          setNotice(`Saved board lesson "${updated.title}" for students.`);
        }}
      />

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
    </div>
  );
};
