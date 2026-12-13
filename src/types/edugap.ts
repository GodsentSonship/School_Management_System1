export type SchoolType =
  | 'Nursery and Kindergarten'
  | 'Primary School'
  | 'Basic School'
  | 'Junior High School'
  | 'Senior High School'
  | 'Technical and Vocational'
  | 'College and University'
  | 'Other';

export type SubscriptionPlanId = 'STARTER' | 'STANDARD' | 'PROFESSIONAL' | 'ENTERPRISE' | 'CUSTOM';
export type BillingCycle = 'monthly' | 'quarterly' | 'annual';
export type SubscriptionStatus = 'trial' | 'active' | 'grace' | 'suspended';
export type PricingModelType = 'hybrid' | 'per_student' | 'flat_tier';

export type RoleName =
  | 'Platform Super Admin'
  | 'School Proprietor'
  | 'Headteacher/Principal'
  | 'School Administrator'
  | 'Assistant Administrator'
  | 'Accountant'
  | 'Bursar'
  | 'Teacher'
  | 'Class Teacher'
  | 'Non-Teaching Staff'
  | 'Examination Officer'
  | 'Human Resource Manager'
  | 'Librarian'
  | 'Storekeeper'
  | 'Transport Manager'
  | 'Parent'
  | 'Student';

export type PermissionAction = 'create' | 'read' | 'update' | 'delete' | 'approve' | 'export' | 'print';

export type ModuleKey =
  | 'dashboard'
  | 'students'
  | 'parents'
  | 'academics'
  | 'examinations'
  | 'fees'
  | 'accounting'
  | 'sms'
  | 'attendance'
  | 'hr_payroll'
  | 'library'
  | 'inventory'
  | 'transport'
  | 'boarding'
  | 'elearning'
  | 'welfare_clinic'
  | 'reports'
  | 'settings';

export interface RolePermission {
  roleName: string;
  isCustom?: boolean;
  modules: Record<ModuleKey, PermissionAction[]>;
}

export interface AssessmentComponent {
  id: string;
  name: string;
  weight: number;
}

export interface GradeBand {
  grade: string;
  minScore: number;
  maxScore: number;
  remark: string;
}

export interface SubscriptionPlanConfig {
  id: SubscriptionPlanId;
  name: string;
  tagline: string;
  maxStudents: number;
  monthlyPriceGhs: number;
  quarterlyPriceGhs: number;
  annualPriceGhs: number;
  perStudentMonthlyGhs?: number;
  perStudentQuarterlyGhs?: number;
  perStudentAnnualGhs?: number;
  includedModules: ModuleKey[];
}

export interface SmsTopUpPackage {
  id: string;
  name: string;
  credits: number;
  priceGhs: number;
}

export interface PlatformPricingRules {
  pricingModel: PricingModelType;
  currency: string;
  perStudentMonthlyGhs: number;
  perStudentQuarterlyGhs: number;
  perStudentAnnualGhs: number;
  smsCreditPriceGhs: number;
  smsTopUpPackages?: SmsTopUpPackage[];
  moduleMonthlyPricesGhs: Record<ModuleKey, number>;
}

export interface SmsTopUpRecord {
  id: string;
  schoolId: string;
  packageId: string;
  packageName: string;
  reference: string;
  providerReference?: string;
  method: string;
  creditsPurchased: number;
  amountGhs: number;
  status: 'pending' | 'verified' | 'failed';
  checkoutUrl?: string;
  gatewayMessage?: string;
  createdAt: string;
  verifiedAt?: string;
}

export interface SchoolPaymentGatewayStatus {
  paystackConfigured: boolean;
  paystackPublicKey: string;
  paystackSecretMasked: string;
  paystackMode: 'sandbox' | 'live' | 'configured' | 'unconfigured';
  hubtelConfigured: boolean;
  hubtelClientIdMasked: string;
  hubtelClientSecretMasked: string;
  hubtelPosId: string;
  mtnMomoConfigured: boolean;
  mtnMomoSubKeyMasked: string;
  mtnMomoApiUserMasked: string;
  mtnMomoApiKeyMasked: string;
  mtnMomoEnvironment: 'sandbox' | 'live';
}

export interface PlatformGatewaySettingsStatus {
  arkeselConfigured: boolean;
  arkeselSource: 'database' | 'env' | 'none';
  arkeselApiKeyMasked: string;
  arkeselSandbox: boolean;
  arkeselDefaultSenderId: string;
  billing: SchoolPaymentGatewayStatus & {
    paystackSource: 'database' | 'env' | 'none';
    hubtelSource: 'database' | 'env' | 'none';
    mtnMomoSource: 'database' | 'env' | 'none';
  };
}

export type IdCardTemplateId =
  | 'classic_crest'
  | 'modern_vertical'
  | 'editorial_minimal'
  | 'executive_dark';

export interface IdCardTemplateConfig {
  primaryColor: string;
  accentColor: string;
  surfaceColor: string;
  textColor: string;
  showLogoWatermark: boolean;
  showQrBarcode: boolean;
  showEmergencyPhone: boolean;
  showGuardianName: boolean;
  showBoardingStatus: boolean;
  showValidUntil: boolean;
  validUntilText: string;
  backNoticeText: string;
  signatureTitle: string;
  mottoText?: string;
}

export type ReportCardTemplateId =
  | 'pill_grid'
  | 'classic_ruled'
  | 'modern_executive'
  | 'compact_transcript';

export interface ReportCardTemplateConfig {
  titleText: string;
  watermarkOpacity: number;
  showGradingScale: boolean;
  showAttendanceBreakdown: boolean;
  showClassPosition: boolean;
  showSubjectRemarks: boolean;
  showNextTermDate: boolean;
  footerMotto?: string;
}

export type FinancialTemplateId =
  | 'emerald_official'
  | 'corporate_blue'
  | 'minimal_monochrome'
  | 'bordered_voucher';

export interface FinancialTemplateConfig {
  primaryColor: string;
  accentColor: string;
  surfaceColor: string;
  showLogoWatermark: boolean;
  showSignatureBlocks: boolean;
  showPaymentInstructions: boolean;
  paymentInstructionsText: string;
  bursarTitle: string;
  footerNote: string;
}

export interface School {
  id: string;
  schoolCode: string;
  name: string;
  schoolType: SchoolType;
  registrationNumber: string;
  country: string;
  region: string;
  district: string;
  town: string;
  address: string;
  email: string;
  phone: string;
  website?: string;
  proprietorName: string;
  headteacherName: string;
  currency: string;
  dateFormat: string;
  timezone: string;
  workingDays: string[];
  logoUrl?: string;
  primaryColor: string;
  accentColor: string;
  reportCardPrimaryColor?: string;
  reportCardSecondaryColor?: string;
  reportCardSurfaceColor?: string;
  reportCardTextColor?: string;
  reportCardTemplate?: ReportCardTemplateId;
  reportCardConfig?: Partial<ReportCardTemplateConfig>;
  idCardTemplate?: IdCardTemplateId;
  idCardConfig?: Partial<IdCardTemplateConfig>;
  financialTemplate?: FinancialTemplateId;
  financialConfig?: Partial<FinancialTemplateConfig>;
  activeAcademicYearId?: string;
  activeTermId?: string;
  subscriptionPlan: SubscriptionPlanId;
  billingCycle: BillingCycle;
  subscriptionStatus: SubscriptionStatus;
  trialEndsAt: string;
  subscriptionExpiresAt: string;
  graceDays: number;
  approved: boolean;
  ownerUid: string;
  enabledModules: ModuleKey[];
  assessmentComponents: AssessmentComponent[];
  gradingScale: GradeBand[];
  smsSenderId?: string;
  smsSenderStatus?: 'not_registered' | 'pending' | 'approved' | 'rejected' | 'manual_required';
  smsSenderMessage?: string;
  smsSenderSubmittedAt?: string;
  smsSenderApprovedAt?: string;
  smsSenderApprovalAck?: boolean;
  smsSenderApprovedName?: string;
  smsCredits: number;
  smsLimit?: number;
  smsTotalUsed?: number;
  smsEnabled?: boolean;
  smsNotificationTargets?: string[];
  estimatedStudentCount?: number;
  customSubscriptionPriceGhs?: number;
  pricingModelApplied?: PricingModelType;
  paystackPublicKey?: string;
  momoMerchantCode?: string;
  hubtelPosId?: string;
  reopeningDate?: string;
  portalSetupConfigured?: boolean;
  allowTeacherSignup?: boolean;
  allowParentSignup?: boolean;
  allowStudentSignup?: boolean;
  approvalApplicationId?: string;
  statusReason?: string;
  adminActivationCompleted?: boolean;
  requiredStaffSignupFields?: string[];
  requiredBookList?: RequiredBookItem[];
  subscriptionAmountPaidGhs?: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: string;
  schoolId: string;
  linkedStudentIds?: string[];
  employeeId?: string;
  status: 'active' | 'pending' | 'suspended';
  mfaEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SchoolMember {
  id: string;
  schoolId: string;
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  role: string;
  linkedStudentIds?: string[];
  employeeId?: string;
  inviteId?: string;
  status: 'active' | 'invited' | 'pending_approval' | 'suspended';
  createdAt: string;
}

export interface PortalInvite {
  id: string;
  inviteCode: string;
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  role:
    | 'School Administrator'
    | 'Assistant Administrator'
    | 'Teacher'
    | 'Class Teacher'
    | 'Accountant'
    | 'Bursar'
    | 'Human Resource Manager'
    | 'Examination Officer'
    | 'Librarian'
    | 'Storekeeper'
    | 'Transport Manager'
    | 'Non-Teaching Staff'
    | 'Parent'
    | 'Student';
  targetName: string;
  targetPhone?: string;
  targetEmail?: string;
  linkedStudentIds?: string[];
  employeeId?: string;
  inviteType?: 'direct' | 'staff_join_link';
  expiresAt?: string;
  maxUses?: number | null;
  usageCount?: number;
  requiredFields?: string[];
  activationCode?: string;
  registeredEmails?: string[];
  status: 'pending' | 'claimed' | 'revoked';
  claimedByUid?: string;
  claimedByEmail?: string;
  claimedAt?: string;
  createdByUid: string;
  createdAt: string;
}

export interface AcademicYear {
  id: string;
  schoolId: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export interface Term {
  id: string;
  schoolId: string;
  academicYearId: string;
  name: string;
  startDate: string;
  endDate: string;
  reopeningDate?: string;
  isCurrent: boolean;
}

export interface ClassRoom {
  id: string;
  schoolId: string;
  name: string;
  levelOrder: number;
  arms: string[];
  classTeacherId?: string;
  classTeacherIds?: string[];
  capacity: number;
}

export interface Subject {
  id: string;
  schoolId: string;
  code: string;
  name: string;
  department: string;
  isCore: boolean;
  teacherId?: string;
  teacherIds?: string[];
  classIds?: string[];
}

export interface TimetableSlot {
  id: string;
  schoolId: string;
  classId: string;
  arm: string;
  day: string;
  startTime: string;
  endTime: string;
  subjectId: string;
  teacherId: string;
  room?: string;
}

export interface Student {
  id: string;
  schoolId: string;
  studentIdCode: string;
  firstName: string;
  lastName: string;
  otherNames?: string;
  dateOfBirth: string;
  gender: 'Male' | 'Female';
  nationality: string;
  address: string;
  previousSchool?: string;
  admissionDate: string;
  classId: string;
  classArm: string;
  boardingStatus: 'Day' | 'Boarding';
  studentCategory: 'Regular' | 'Scholarship' | 'Staff Child';
  status: 'active' | 'graduated' | 'transferred' | 'withdrawn' | 'alumni';
  photoUrl?: string;
  admissionAcademicYear?: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail?: string;
  guardianRelationship: string;
  fatherName?: string;
  fatherPhone?: string;
  fatherEmail?: string;
  motherName?: string;
  motherPhone?: string;
  motherEmail?: string;
  extraGuardians?: { fullName: string; relationship: string; phone: string; email?: string }[];
  emergencyContactName: string;
  emergencyContactPhone: string;
  medicalNotes?: string;
  academicHistory: { academicYear: string; className: string; outcome: string }[];
  createdAt: string;
}

export interface Guardian {
  id: string;
  schoolId: string;
  fullName: string;
  relationship: string;
  phone: string;
  email?: string;
  address: string;
  occupation?: string;
  studentIds: string[];
  portalUserUid?: string;
  createdAt: string;
}

export interface Employee {
  id: string;
  schoolId: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  category: 'Teaching' | 'Non-Teaching';
  roleTitle: string;
  department: string;
  qualification: string;
  contractType: 'Full-Time' | 'Part-Time' | 'Contract';
  hireDate: string;
  basicSalary: number;
  allowances: number;
  deductions: number;
  paymentMethod: 'Bank Transfer' | 'MTN MoMo' | 'Telecel Cash' | 'Cash';
  accountDetails: string;
  subjectIds: string[];
  assignedClassIds?: string[];
  status: 'active' | 'on_leave' | 'terminated';
  photoUrl?: string;
  leaveBalanceDays: number;
  lastAppraisalScore?: number;
}

export interface Exam {
  id: string;
  schoolId: string;
  academicYearId: string;
  termId: string;
  title: string;
  startDate: string;
  endDate: string;
  status: 'draft' | 'marks_entry' | 'verified' | 'approved' | 'published' | 'locked';
  showPosition: boolean;
}

export interface StudentMark {
  id: string;
  schoolId: string;
  examId: string;
  studentId: string;
  classId: string;
  subjectId: string;
  componentScores: Record<string, number>;
  totalScore: number;
  grade: string;
  remark: string;
  teacherComment?: string;
  submittedBy?: string;
  verifiedBy?: string;
  approvedBy?: string;
}

export interface FeeStructure {
  id: string;
  schoolId: string;
  name: string;
  category:
    | 'Tuition'
    | 'Admission'
    | 'Registration'
    | 'Examination'
    | 'ICT'
    | 'PTA'
    | 'Development'
    | 'Library'
    | 'Sports'
    | 'Feeding'
    | 'Transport'
    | 'Boarding'
    | 'Uniform'
    | 'Other';
  amount: number;
  classId?: string;
  boardingStatus?: 'All' | 'Day' | 'Boarding';
  termId?: string;
  academicYearId?: string;
}

export interface Invoice {
  id: string;
  schoolId: string;
  invoiceNumber: string;
  studentId: string;
  academicYearId: string;
  termId: string;
  items: { label: string; amount: number }[];
  subtotal: number;
  discount: number;
  scholarship: number;
  totalAmount: number;
  paidAmount: number;
  balance: number;
  status: 'unpaid' | 'partial' | 'paid' | 'overpaid';
  dueDate: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  schoolId: string;
  reference: string;
  providerReference?: string;
  checkoutUrl?: string;
  gatewayReason?: string;
  idempotencyKey: string;
  invoiceId: string;
  studentId: string;
  amount: number;
  method: 'Cash' | 'Bank Transfer' | 'MTN Mobile Money' | 'Telecel Cash' | 'AT Money' | 'Paystack' | 'Hubtel';
  status: 'pending' | 'verified' | 'failed' | 'reversed';
  reversedReason?: string;
  reversedBy?: string;
  receivedBy: string;
  paidAt: string;
}

export interface ChartAccount {
  id: string;
  schoolId: string;
  code: string;
  name: string;
  type: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
  balance: number;
}

export interface JournalEntry {
  id: string;
  schoolId: string;
  entryNumber: string;
  date: string;
  description: string;
  reference: string;
  lines: { accountCode: string; accountName: string; debit: number; credit: number }[];
  createdBy: string;
  createdAt: string;
}

export interface ExpenseRecord {
  id: string;
  schoolId: string;
  voucherNumber: string;
  date: string;
  category: string;
  supplierName: string;
  description: string;
  amount: number;
  paymentAccount: string;
  status: 'pending' | 'approved' | 'paid';
  approvedBy?: string;
}

export interface PayrollRun {
  id: string;
  schoolId: string;
  month: string;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  staffCount: number;
  status: 'draft' | 'approved' | 'paid';
  items: {
    employeeId: string;
    employeeName: string;
    basic: number;
    allowances: number;
    deductions: number;
    netPay: number;
    paymentMethod: string;
  }[];
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  schoolId: string;
  type: 'student' | 'staff';
  targetId: string;
  targetName: string;
  classId?: string;
  date: string;
  session: 'Morning' | 'Afternoon' | 'Full Day';
  status: 'present' | 'late' | 'absent' | 'excused';
  clockInTime?: string;
  clockOutTime?: string;
  reason?: string;
}

export interface SmsLog {
  id: string;
  schoolId: string;
  recipientCount: number;
  recipientsPreview: string;
  recipientPhone?: string;
  relatedStudentId?: string;
  relatedStaffId?: string;
  message: string;
  senderId: string;
  creditsUsed: number;
  status: 'queued' | 'delivered' | 'failed' | 'requires_credentials';
  errorReason?: string;
  category: string;
  createdAt: string;
}

export interface LibraryBook {
  id: string;
  schoolId: string;
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  category: string;
  totalCopies: number;
  availableCopies: number;
}

export interface BookIssue {
  id: string;
  schoolId: string;
  bookId: string;
  bookTitle: string;
  studentId: string;
  studentName: string;
  issuedDate: string;
  dueDate: string;
  returnedDate?: string;
  status: 'borrowed' | 'returned' | 'lost' | 'damaged';
  fineAmount: number;
}

export interface InventoryAsset {
  id: string;
  schoolId: string;
  assetCode: string;
  name: string;
  category: string;
  location: string;
  quantity: number;
  reorderLevel: number;
  unitCost: number;
  condition: 'Good' | 'Maintenance' | 'Damaged' | 'Disposed';
  supplierName: string;
  lastUpdated: string;
}

export interface TransportVehicle {
  id: string;
  schoolId: string;
  registrationNumber: string;
  model: string;
  capacity: number;
  driverName: string;
  driverPhone: string;
  routeName: string;
  termFee: number;
  assignedStudentIds: string[];
  fuelSpendMonth: number;
  status: 'active' | 'maintenance';
}

export interface BoardingHouse {
  id: string;
  schoolId: string;
  name: string;
  gender: 'Male' | 'Female' | 'Mixed';
  houseMasterName: string;
  totalBeds: number;
  occupiedBeds: number;
  termBoardingFee: number;
  assignedStudentIds: string[];
}

export interface LearningMaterial {
  id: string;
  schoolId: string;
  title: string;
  subjectId: string;
  classId: string;
  type: 'PDF Note' | 'Video Lesson' | 'Assignment' | 'Online Quiz' | 'Online Classroom';
  description: string;
  resourceUrl?: string;
  dueDate?: string;
  meetingUrl?: string;
  roomCode?: string;
  platform?: 'Google Meet' | 'Zoom' | 'Microsoft Teams' | 'Jitsi Meet' | 'School Stream';
  scheduledDate?: string;
  scheduledTime?: string;
  durationMinutes?: number;
  isVacationClass?: boolean;
  quizQuestions?: {
    id: string;
    prompt: string;
    options: string[];
    correctIndex: number;
  }[];
  createdBy: string;
  createdAt: string;
}

export interface WelfareClinicRecord {
  id: string;
  schoolId: string;
  studentId: string;
  studentName: string;
  recordType: 'Clinic Visit' | 'First Aid' | 'Discipline' | 'Commendation' | 'Counselling';
  summary: string;
  actionTaken: string;
  parentNotified: boolean;
  recordedBy: string;
  date: string;
}

export interface AuditLog {
  id: string;
  schoolId: string;
  userUid: string;
  userEmail: string;
  action: string;
  entity: string;
  recordId: string;
  summary: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  schoolId: string;
  schoolName: string;
  subject: string;
  message: string;
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'resolved';
  createdByEmail: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  schoolId: string;
  category: 'System' | 'Academic' | 'Financial' | 'Attendance' | 'Examination' | 'Subscription';
  targetRole?: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface ParentComplaint {
  id: string;
  schoolId: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  className: string;
  parentName: string;
  parentPhone: string;
  submittedByUid: string;
  submittedByEmail: string;
  recipientType?: 'admin' | 'teacher';
  targetTeacherId?: string;
  targetTeacherName?: string;
  targetTeacherRole?: string;
  category:
    | 'Academic'
    | 'Fees & Billing'
    | 'Discipline & Welfare'
    | 'Transport & Boarding'
    | 'Staff / Teaching'
    | 'General';
  subject: string;
  message: string;
  priority: 'normal' | 'urgent';
  status: 'open' | 'in_review' | 'resolved';
  adminReply?: string;
  replyByName?: string;
  replyByRole?: string;
  resolvedByEmail?: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  schoolId: string;
  channelType: 'group' | 'direct';
  channelId: string;
  channelName: string;
  senderUid: string;
  senderParticipantId: string;
  senderName: string;
  senderRole: string;
  recipientParticipantId?: string;
  recipientName?: string;
  recipientRole?: string;
  text: string;
  createdAt: string;
}

export interface PatronageLead {
  id: string;
  schoolName: string;
  schoolType: SchoolType;
  contactName: string;
  contactRole: string;
  email: string;
  phone: string;
  country: string;
  town: string;
  estimatedStudents: number;
  preferredPlan: SubscriptionPlanId;
  billingCycle: BillingCycle;
  requestedModules: ModuleKey[];
  estimatedQuoteGhs: number;
  notes?: string;
  status: 'new' | 'contacted' | 'demo_scheduled' | 'onboarded' | 'archived';
  submittedByUid?: string;
  createdAt: string;
  updatedAt?: string;
}

export type SchoolApplicationStatus =
  | 'Pending Review'
  | 'Under Review'
  | 'Approved'
  | 'Rejected'
  | 'Suspended';

export interface SchoolApplication {
  id: string;
  referenceNumber: string;
  schoolName: string;
  logoUrl?: string;
  schoolType: SchoolType;
  registrationNumber?: string;
  region: string;
  district: string;
  town: string;
  address: string;
  officialEmail: string;
  phone: string;
  headteacherName: string;
  proposedAdminName: string;
  proposedAdminEmail: string;
  proposedAdminPhone: string;
  studentCount: number;
  staffCount: number;
  additionalInfo?: string;
  termsAccepted: boolean;
  status: SchoolApplicationStatus;
  reviewNotes?: string;
  rejectionReason?: string;
  approvedSchoolId?: string;
  activationInviteId?: string;
  reviewedByUid?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ApplicationPublicStatus {
  id: string;
  referenceNumber: string;
  schoolName: string;
  status: SchoolApplicationStatus;
  statusNote?: string;
  submittedAt: string;
  updatedAt: string;
}

export interface PublicInviteMeta {
  id: string;
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  logoUrl?: string;
  role: string;
  inviteType: 'direct' | 'staff_join_link';
  status: 'pending' | 'claimed' | 'revoked';
  expiresAt?: string;
  maxUses?: number | null;
  usageCount?: number;
  requiredFields?: string[];
  createdAt: string;
}

export interface StaffApplication {
  id: string;
  schoolId: string;
  inviteId: string;
  applicantUid: string;
  fullName: string;
  gender: 'Male' | 'Female';
  dateOfBirth?: string;
  phone: string;
  email: string;
  address?: string;
  staffIdCode?: string;
  department: string;
  position: string;
  employmentCategory: 'Teaching' | 'Non-Teaching';
  qualification?: string;
  photoUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  approvedRole?: string;
  employeeId?: string;
  reviewedByEmail?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PlatformActivity {
  id: string;
  actorUid?: string;
  actorEmail?: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  schoolId?: string;
  createdAt: string;
}

export interface RequiredBookItem {
  id: string;
  title: string;
  author?: string;
  publisher?: string;
  isbn?: string;
  subjectId?: string;
  subjectName?: string;
  classId?: string;
  className?: string;
  termLabel?: string;
  estimatedPrice?: number;
  compulsory: boolean;
  notes?: string;
  addedBy?: string;
  createdAt?: string;
}

export interface ParentWardTeacherInfo {
  id: string;
  fullName: string;
  roleTitle: string;
  department: string;
  email: string;
  phone: string;
  photoUrl?: string;
  assignedClassIds: string[];
  subjectIds: string[];
  isHomeroomClassIds: string[];
}

export interface ParentWardTransportInfo {
  id: string;
  routeName: string;
  driverName: string;
  driverPhone: string;
  registrationNumber: string;
  model: string;
  termFee: number;
  studentIds: string[];
}

export interface ParentWardBoardingInfo {
  id: string;
  name: string;
  gender: 'Male' | 'Female' | 'Mixed';
  houseMasterName: string;
  termBoardingFee: number;
  studentIds: string[];
}

export interface ParentWardContextPayload {
  wardTeachers: ParentWardTeacherInfo[];
  wardWelfare: WelfareClinicRecord[];
  libraryBooks: LibraryBook[];
  wardBookIssues: BookIssue[];
  wardTransport: ParentWardTransportInfo[];
  wardBoarding: ParentWardBoardingInfo[];
}
