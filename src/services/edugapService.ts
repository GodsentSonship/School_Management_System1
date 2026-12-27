import {
  authenticatedFetch,
  buildApiUrl,
  handleSupabaseError,
  isSupabaseConfigured,
  OperationType,
  parseJsonResponse,
  supabase,
} from '../lib/supabase';
import { generateId, normalizePhoneKey, toIsoString } from '../lib/utils';
import type {
  AdminSenderIdRequest,
  ApplicationPublicStatus,
  AssessmentComponent,
  AssignmentSubmission,
  AttendanceRecord,
  BillingCycle,
  ChatMessage,
  ClassRoom,
  ClassroomSlide,
  Employee,
  FeeStructure,
  GradeBand,
  Invoice,
  LearningMaterial,
  ModuleKey,
  PatronageLead,
  ParentComplaint,
  ParentWardContextPayload,
  PaymentRecord,
  PlatformActivity,
  PlatformGatewaySettingsStatus,
  PlatformPricingRules,
  PortalInvite,
  PricingModelType,
  PublicInviteMeta,
  School,
  SchoolApplication,
  SchoolMember,
  SchoolPaymentGatewayStatus,
  SchoolType,
  SmsLog,
  StaffQuery,
  StaffQueryCategory,
  StaffQuerySeverity,
  StudentEditableFieldKey,
  StudentEditRequest,
  WeeklyLessonPlan,
  SmsTopUpPackage,
  SmsTopUpRecord,
  StaffApplication,
  StaffPayslipRecord,
  Student,
  Subject,
  SubscriptionPlanConfig,
  SubscriptionPlanId,
  SubscriptionStatus,
  SupportTicket,
  UserProfile,
} from '../types/edugap';

export type Unsubscribe = () => void;

export const SUPER_ADMIN_EMAIL = 'godsentbuz@gmail.com';

export const ALL_MODULES: { key: ModuleKey; label: string }[] = [
  { key: 'dashboard', label: 'Dashboard & Analytics' },
  { key: 'students', label: 'Student Management' },
  { key: 'parents', label: 'Parents & Guardians' },
  { key: 'academics', label: 'Academic Management' },
  { key: 'examinations', label: 'Examinations & Results' },
  { key: 'fees', label: 'Student Fees & Billing' },
  { key: 'accounting', label: 'Double-Entry Accounting' },
  { key: 'sms', label: 'Bulk SMS & Comms' },
  { key: 'attendance', label: 'Attendance Tracking' },
  { key: 'hr_payroll', label: 'HR & Payroll' },
  { key: 'library', label: 'Library Management' },
  { key: 'inventory', label: 'Inventory & Assets' },
  { key: 'transport', label: 'Transport Fleet' },
  { key: 'boarding', label: 'Boarding & Houses' },
  { key: 'elearning', label: 'E-Learning & CBT' },
  { key: 'welfare_clinic', label: 'Discipline & Clinic' },
  { key: 'reports', label: 'Documents & Reports' },
  { key: 'settings', label: 'System Settings & RBAC' },
];

export const DEFAULT_SMS_TOPUP_PACKAGES: SmsTopUpPackage[] = [
  { id: 'sms_starter_500', name: 'Starter Bundle (500 SMS)', credits: 500, priceGhs: 40 },
  { id: 'sms_standard_1500', name: 'Standard Bundle (1,500 SMS)', credits: 1500, priceGhs: 110 },
  { id: 'sms_growth_5000', name: 'Campus Growth (5,000 SMS)', credits: 5000, priceGhs: 325 },
  { id: 'sms_enterprise_15000', name: 'Institution Mega (15,000 SMS)', credits: 15000, priceGhs: 900 },
];

export const DEFAULT_PRIVACY_POLICY_TITLE = 'EDUGAP Privacy Policy & Data Protection Notice';

export const DEFAULT_PRIVACY_POLICY_TEXT = `1. Multi-Tenant School Data Isolation
EDUGAP operates as a strict multi-tenant school management system managed by G’GAP Business Enterprise. Every approved institution maintains an isolated workspace for its student records, academic assessments, fee ledgers, payroll, and communications. Data belonging to one school is never shared with or visible to another school.

2. Information Collected
When you register a school or activate a staff, parent, or student account, EDUGAP collects institutional details (school name, registration code, contact address, logo) and user information (full name, verified email address, phone number, role assignments, and academic or financial records entered by authorized school officers).

3. How Information Is Used
Your information is used solely to authenticate portal logins, generate academic report cards and student ID cards, record student fee payments and receipts in Ghana Cedis, manage class classrooms and attendance, and dispatch school-authorized SMS or email notifications.

4. Role-Based Access & Security
Portal access is strictly scoped by role. Teachers access only their assigned classes and subjects; Parents view only their admitted wards; Students access their personal academic records and reopening registration; School Administrators govern their own school settings and staff approvals.

5. Data Retention & Inquiries
Authorized School Administrators and the CEO of EduGap maintain immutable audit logs for transparency. For privacy questions, account updates, or data removal requests, contact G’GAP Business Enterprise at godsentbuz@gmail.com.`;

export const DEFAULT_SECURITY_AGREEMENT_TITLE =
  'EDUGAP Security, Acknowledgement & Agreement Note';

export const DEFAULT_SECURITY_AGREEMENT_TEXT = `Please read this Security, Acknowledgement & Agreement Note carefully before creating an account or registering a school on EDUGAP (operated by G’GAP Business Enterprise).

1. Account & Credential Security
- You are responsible for maintaining the confidentiality of your login email, password, and SMS verification codes (OTP). Never share your OTP or password with unauthorized persons.
- All user accounts are verified via SMS OTP sent to your registered mobile phone number. You must provide an accurate, active phone number belonging to you or your authorized institution representative.
- Any suspicious activity, unauthorized login, or suspected compromise must be reported immediately to the CEO of EduGap (godsentbuz@gmail.com).

2. Multi-Tenant Data Isolation & Acceptable Use
- Every approved school operates in a strictly isolated tenant workspace. You agree not to attempt unauthorized access to another school's records, platform settings, or administrative endpoints.
- You agree to enter accurate and lawful institutional, staff, parent, and student data in compliance with applicable data protection laws (including Ghana Data Protection Act, 2012 – Act 843 where applicable).

3. School Registration, Review & Approval
- Creating an account does not automatically approve or activate a school tenant. After sign-up, you must submit your school registration details for review by the CEO of EduGap.
- Once approved, you will receive an SMS containing your school's unique portal link (/school/<school-name>), which you will use to sign in with your verified signup email and password.

4. SMS Sender ID, Credits & Subscription Acknowledgement
- Schools operate under the platform's central SMS gateway (Arkesel). Each school registers its own SMS Sender ID for approval and purchases SMS packages directly through the platform.
- You acknowledge that when SMS units are topped up, 85% of the purchased units are credited to your school's SMS balance in accordance with platform policy, and expired subscriptions lock portal access until reactivated.

5. Monitoring, Audit Logging & Termination
- For security and accountability, key actions (account creation, agreement acceptance, school approvals, SMS dispatches, fee updates, and role changes) are recorded in immutable audit logs.
- G’GAP Business Enterprise reserves the right to suspend or remove accounts or schools that violate this agreement, submit fraudulent information, or compromise platform security.

By clicking "I Have Read & Accept", you confirm that you have read, understood, and agreed to be bound by this Security, Acknowledgement & Agreement Note, and consent to receive an SMS OTP to verify your account.`;

export const DEFAULT_PLATFORM_PRICING_RULES: PlatformPricingRules = {
  pricingModel: 'hybrid',
  currency: 'GHS',
  perStudentMonthlyGhs: 3,
  perStudentQuarterlyGhs: 8,
  perStudentAnnualGhs: 30,
  smsCreditPriceGhs: 0.08,
  smsTopUpPackages: DEFAULT_SMS_TOPUP_PACKAGES,
  privacyPolicyTitle: DEFAULT_PRIVACY_POLICY_TITLE,
  privacyPolicyText: DEFAULT_PRIVACY_POLICY_TEXT,
  privacyPolicyUpdatedAt: '2026-01-01',
  moduleMonthlyPricesGhs: {
    dashboard: 0,
    students: 40,
    parents: 30,
    academics: 50,
    examinations: 50,
    fees: 60,
    accounting: 80,
    sms: 40,
    attendance: 35,
    hr_payroll: 70,
    library: 30,
    inventory: 30,
    transport: 40,
    boarding: 45,
    elearning: 55,
    welfare_clinic: 35,
    reports: 25,
    settings: 0,
  },
};

export const DEFAULT_SUBSCRIPTION_PLANS: SubscriptionPlanConfig[] = [
  {
    id: 'STARTER',
    name: 'STARTER',
    tagline: 'For early-stage nurseries & basic schools',
    maxStudents: 250,
    monthlyPriceGhs: 150,
    quarterlyPriceGhs: 400,
    annualPriceGhs: 1400,
    perStudentMonthlyGhs: 2.5,
    perStudentQuarterlyGhs: 7,
    perStudentAnnualGhs: 25,
    includedModules: ['dashboard', 'students', 'parents', 'academics', 'examinations', 'fees', 'attendance', 'reports', 'settings'],
  },
  {
    id: 'STANDARD',
    name: 'STANDARD',
    tagline: 'For growing primary & JHS institutions',
    maxStudents: 700,
    monthlyPriceGhs: 300,
    quarterlyPriceGhs: 850,
    annualPriceGhs: 3000,
    perStudentMonthlyGhs: 3,
    perStudentQuarterlyGhs: 8,
    perStudentAnnualGhs: 30,
    includedModules: [
      'dashboard', 'students', 'parents', 'academics', 'examinations', 'fees',
      'accounting', 'sms', 'attendance', 'hr_payroll', 'reports', 'settings',
    ],
  },
  {
    id: 'PROFESSIONAL',
    name: 'PROFESSIONAL',
    tagline: 'For senior high & multi-department schools',
    maxStudents: 2000,
    monthlyPriceGhs: 550,
    quarterlyPriceGhs: 1500,
    annualPriceGhs: 5500,
    perStudentMonthlyGhs: 3.5,
    perStudentQuarterlyGhs: 9.5,
    perStudentAnnualGhs: 35,
    includedModules: [
      'dashboard', 'students', 'parents', 'academics', 'examinations', 'fees',
      'accounting', 'sms', 'attendance', 'hr_payroll', 'library', 'inventory',
      'elearning', 'welfare_clinic', 'reports', 'settings',
    ],
  },
  {
    id: 'ENTERPRISE',
    name: 'ENTERPRISE',
    tagline: 'For colleges, universities & boarding campuses',
    maxStudents: 10000,
    monthlyPriceGhs: 950,
    quarterlyPriceGhs: 2600,
    annualPriceGhs: 9500,
    perStudentMonthlyGhs: 4,
    perStudentQuarterlyGhs: 11,
    perStudentAnnualGhs: 40,
    includedModules: ALL_MODULES.map((m) => m.key),
  },
];

export function calculateSchoolSubscriptionQuote(params: {
  plans: SubscriptionPlanConfig[];
  pricingRules: PlatformPricingRules;
  planId: SubscriptionPlanConfig['id'];
  billingCycle: 'monthly' | 'quarterly' | 'annual';
  studentCount: number;
  enabledModules: ModuleKey[];
  pricingModelOverride?: PricingModelType;
  customOverrideGhs?: number;
}) {
  const {
    plans,
    pricingRules,
    planId,
    billingCycle,
    studentCount,
    enabledModules,
    pricingModelOverride,
    customOverrideGhs,
  } = params;
  const model = pricingModelOverride || pricingRules.pricingModel || 'hybrid';
  const plan = plans.find((p) => p.id === planId);
  const safeStudents = Math.max(0, Number(studentCount) || 0);
  const cycleMonths = billingCycle === 'monthly' ? 1 : billingCycle === 'quarterly' ? 3 : 12;

  const basePlanCost =
    model === 'per_student' || planId === 'CUSTOM' || !plan
      ? 0
      : billingCycle === 'monthly'
        ? plan.monthlyPriceGhs
        : billingCycle === 'quarterly'
          ? plan.quarterlyPriceGhs
          : plan.annualPriceGhs;

  const perStudentRate =
    model === 'flat_tier'
      ? 0
      : billingCycle === 'monthly'
        ? (plan?.perStudentMonthlyGhs ?? pricingRules.perStudentMonthlyGhs)
        : billingCycle === 'quarterly'
          ? (plan?.perStudentQuarterlyGhs ?? pricingRules.perStudentQuarterlyGhs)
          : (plan?.perStudentAnnualGhs ?? pricingRules.perStudentAnnualGhs);

  const studentSeatCost = Math.round(safeStudents * perStudentRate * 100) / 100;

  const moduleMonthlySum = enabledModules.reduce((sum, modKey) => {
    const rate = Number(pricingRules.moduleMonthlyPricesGhs?.[modKey] ?? 0);
    if (model === 'flat_tier' && plan?.includedModules.includes(modKey)) {
      return sum;
    }
    return sum + rate;
  }, 0);

  const moduleCost = Math.round(moduleMonthlySum * cycleMonths * 100) / 100;
  const calculatedTotal = Math.round((basePlanCost + studentSeatCost + moduleCost) * 100) / 100;
  const finalTotal =
    typeof customOverrideGhs === 'number' && customOverrideGhs >= 0
      ? customOverrideGhs
      : calculatedTotal;

  return {
    model,
    basePlanCost,
    perStudentRate,
    studentSeatCost,
    moduleCost,
    calculatedTotal,
    finalTotal,
    isOverridden: typeof customOverrideGhs === 'number' && customOverrideGhs >= 0,
  };
}

export const DEFAULT_ASSESSMENT_COMPONENTS: AssessmentComponent[] = [
  { id: 'class_exercise', name: 'Class Exercises', weight: 10 },
  { id: 'homework', name: 'Homework', weight: 10 },
  { id: 'project', name: 'Projects', weight: 10 },
  { id: 'midterm', name: 'Midterm Exam', weight: 20 },
  { id: 'end_of_term', name: 'End of Term Exam', weight: 50 },
];

export const DEFAULT_GRADING_SCALE: GradeBand[] = [
  { grade: 'A1', minScore: 80, maxScore: 100, remark: 'Excellent' },
  { grade: 'B2', minScore: 70, maxScore: 79.99, remark: 'Very Good' },
  { grade: 'B3', minScore: 65, maxScore: 69.99, remark: 'Good' },
  { grade: 'C4', minScore: 60, maxScore: 64.99, remark: 'Credit' },
  { grade: 'C5', minScore: 55, maxScore: 59.99, remark: 'Credit' },
  { grade: 'C6', minScore: 50, maxScore: 54.99, remark: 'Credit' },
  { grade: 'D7', minScore: 45, maxScore: 49.99, remark: 'Pass' },
  { grade: 'E8', minScore: 40, maxScore: 44.99, remark: 'Pass' },
  { grade: 'F9', minScore: 0, maxScore: 39.99, remark: 'Fail' },
];

export function computeGrade(total: number, scale: GradeBand[]): { grade: string; remark: string } {
  const sorted = [...scale].sort((a, b) => b.minScore - a.minScore);
  for (const band of sorted) {
    if (total >= band.minScore && total <= band.maxScore) {
      return { grade: band.grade, remark: band.remark };
    }
  }
  const fallback = sorted[sorted.length - 1];
  return fallback ? { grade: fallback.grade, remark: fallback.remark } : { grade: 'N/A', remark: 'Unrated' };
}

const TENANT_TABLE_MAP: Record<string, string> = {
  academicYears: 'academic_years',
  terms: 'terms',
  classes: 'classes',
  subjects: 'subjects',
  timetables: 'timetables',
  students: 'students',
  guardians: 'guardians',
  employees: 'employees',
  exams: 'exams',
  marks: 'marks',
  feeStructures: 'fee_structures',
  invoices: 'invoices',
  payments: 'payments',
  chartOfAccounts: 'chart_of_accounts',
  journalEntries: 'journal_entries',
  expenses: 'expenses',
  payrollRuns: 'payroll_runs',
  attendance: 'attendance',
  smsLogs: 'sms_logs',
  libraryBooks: 'library_books',
  bookIssues: 'book_issues',
  inventory: 'inventory',
  vehicles: 'vehicles',
  boardingHouses: 'boarding_houses',
  learningMaterials: 'learning_materials',
  welfareRecords: 'welfare_records',
  notifications: 'notifications',
  auditLogs: 'audit_logs',
  rolePermissions: 'role_permissions',
  complaints: 'complaints',
  chatMessages: 'chat_messages',
};

function getSqlTableName(subcollection: string): string {
  return TENANT_TABLE_MAP[subcollection] || subcollection;
}

function mapSchoolRow(row: Record<string, unknown>): School {
  const extra = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
  return {
    ...(extra as unknown as School),
    id: String(row.id),
    schoolCode: String(row.school_code || extra.schoolCode || ''),
    name: String(row.name || extra.name || ''),
    schoolType: (row.school_type || extra.schoolType || 'Primary School') as SchoolType,
    ownerUid: String(row.owner_uid || extra.ownerUid || ''),
    approved: Boolean(row.approved),
    subscriptionPlan: (row.subscription_plan || extra.subscriptionPlan || 'STANDARD') as SubscriptionPlanId,
    subscriptionStatus: (row.subscription_status || extra.subscriptionStatus || 'trial') as SubscriptionStatus,
    statusReason: row.status_reason ? String(row.status_reason) : (extra.statusReason as string | undefined),
    customSubscriptionPriceGhs:
      row.custom_subscription_price_ghs !== null && row.custom_subscription_price_ghs !== undefined
        ? Number(row.custom_subscription_price_ghs)
        : (extra.customSubscriptionPriceGhs as number | undefined),
    approvalApplicationId: row.approval_application_id
      ? String(row.approval_application_id)
      : (extra.approvalApplicationId as string | undefined),
    adminActivationCompleted:
      row.admin_activation_completed !== undefined && row.admin_activation_completed !== null
        ? Boolean(row.admin_activation_completed)
        : (extra.adminActivationCompleted as boolean | undefined),
    assessmentComponents: Array.isArray(extra.assessmentComponents)
      ? (extra.assessmentComponents as AssessmentComponent[])
      : DEFAULT_ASSESSMENT_COMPONENTS,
    gradingScale: Array.isArray(extra.gradingScale)
      ? (extra.gradingScale as GradeBand[])
      : DEFAULT_GRADING_SCALE,
    enabledModules: Array.isArray(extra.enabledModules)
      ? (extra.enabledModules as ModuleKey[])
      : ['dashboard', 'students', 'parents', 'academics', 'examinations', 'fees', 'settings'],
    workingDays: Array.isArray(extra.workingDays)
      ? (extra.workingDays as string[])
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    currency: String(extra.currency || 'GHS'),
    dateFormat: String(extra.dateFormat || 'DD/MM/YYYY'),
    timezone: String(extra.timezone || 'Africa/Accra'),
    smsCredits: Number(extra.smsCredits ?? 100),
    smsLimit: Number(extra.smsLimit ?? Math.max(100, Number(extra.smsCredits ?? 100))),
    smsTotalUsed: Number(extra.smsTotalUsed ?? 0),
    graceDays: Number(extra.graceDays ?? 7),
    createdAt: toIsoString(row.created_at || extra.createdAt),
    updatedAt: toIsoString(row.updated_at || extra.updatedAt),
  };
}

function mapUserProfileRow(row: Record<string, unknown>): UserProfile {
  return {
    uid: String(row.uid),
    email: String(row.email || ''),
    displayName: String(row.display_name || ''),
    role: String(row.role || 'Unassigned'),
    schoolId: String(row.school_id || ''),
    linkedStudentIds: Array.isArray(row.linked_student_ids) ? (row.linked_student_ids as string[]) : [],
    employeeId: String(row.employee_id || ''),
    status: (row.status || 'active') as UserProfile['status'],
    mfaEnabled: Boolean(row.mfa_enabled),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapMemberRow(row: Record<string, unknown>): SchoolMember {
  return {
    id: String(row.id || row.uid),
    schoolId: String(row.school_id),
    uid: String(row.uid),
    email: String(row.email || ''),
    displayName: String(row.display_name || ''),
    phone: row.phone ? String(row.phone) : undefined,
    role: String(row.role || 'Teacher'),
    linkedStudentIds: Array.isArray(row.linked_student_ids) ? (row.linked_student_ids as string[]) : [],
    employeeId: row.employee_id ? String(row.employee_id) : undefined,
    inviteId: row.invite_id ? String(row.invite_id) : undefined,
    status: (row.status || 'active') as SchoolMember['status'],
    createdAt: toIsoString(row.created_at),
  };
}

function mapInviteRow(row: Record<string, unknown>): PortalInvite {
  const extra = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
  return {
    ...(extra as unknown as PortalInvite),
    id: String(row.id),
    inviteCode: String(row.invite_code || row.id),
    schoolId: String(row.school_id),
    schoolName: String(extra.schoolName || ''),
    schoolCode: String(extra.schoolCode || ''),
    role: row.role as PortalInvite['role'],
    targetName: String(row.target_name || ''),
    targetPhone: row.target_phone ? String(row.target_phone) : undefined,
    targetEmail: row.target_email ? String(row.target_email) : undefined,
    linkedStudentIds: Array.isArray(row.linked_student_ids) ? (row.linked_student_ids as string[]) : [],
    employeeId: row.employee_id ? String(row.employee_id) : undefined,
    inviteType: (row.invite_type || 'direct') as PortalInvite['inviteType'],
    expiresAt: row.expires_at ? toIsoString(row.expires_at) : undefined,
    maxUses: row.max_uses !== null && row.max_uses !== undefined ? Number(row.max_uses) : null,
    usageCount: row.usage_count !== null && row.usage_count !== undefined ? Number(row.usage_count) : 0,
    requiredFields: Array.isArray(row.required_fields) ? (row.required_fields as string[]) : [],
    activationCode: row.activation_code ? String(row.activation_code) : undefined,
    registeredEmails: Array.isArray(row.registered_emails) ? (row.registered_emails as string[]) : [],
    status: (row.status || 'pending') as PortalInvite['status'],
    claimedByUid: row.claimed_by_uid ? String(row.claimed_by_uid) : undefined,
    claimedByEmail: row.claimed_by_email ? String(row.claimed_by_email) : undefined,
    claimedAt: row.claimed_at ? toIsoString(row.claimed_at) : undefined,
    createdByUid: String(row.created_by_uid || ''),
    createdAt: toIsoString(row.created_at),
  };
}

function mapTenantRow<T>(row: Record<string, unknown>): T {
  const extra = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
  return {
    ...extra,
    id: String(row.id),
    schoolId: String(row.school_id),
    createdAt: toIsoString(row.created_at || extra.createdAt),
    ...(row.updated_at ? { updatedAt: toIsoString(row.updated_at) } : {}),
  } as unknown as T;
}

// ============================================================
// PLATFORM CONFIG & SESSION HYDRATION
// ============================================================

export async function getPlatformConfig(): Promise<{
  plans: SubscriptionPlanConfig[];
  pricingRules: PlatformPricingRules;
  announcements: { id: string; title: string; body: string; createdAt: string }[];
  defaultTrialDays: number;
}> {
  if (!isSupabaseConfigured) {
    return {
      plans: DEFAULT_SUBSCRIPTION_PLANS,
      pricingRules: DEFAULT_PLATFORM_PRICING_RULES,
      announcements: [],
      defaultTrialDays: 14,
    };
  }
  try {
    const { data } = await supabase
      .from('platform_config')
      .select('*')
      .eq('id', 'global')
      .maybeSingle();

    if (data) {
      const plans = Array.isArray(data.plans) && data.plans.length ? (data.plans as SubscriptionPlanConfig[]) : DEFAULT_SUBSCRIPTION_PLANS;
      const rawRules = (data.pricing_rules || {}) as Partial<PlatformPricingRules>;
      const rawTopUpPkgs = Array.isArray(rawRules.smsTopUpPackages) && rawRules.smsTopUpPackages.length > 0
        ? rawRules.smsTopUpPackages
        : DEFAULT_SMS_TOPUP_PACKAGES;
      return {
        plans,
        pricingRules: {
          ...DEFAULT_PLATFORM_PRICING_RULES,
          ...rawRules,
          privacyPolicyTitle: rawRules.privacyPolicyTitle?.trim() || DEFAULT_PRIVACY_POLICY_TITLE,
          privacyPolicyText: rawRules.privacyPolicyText?.trim() || DEFAULT_PRIVACY_POLICY_TEXT,
          privacyPolicyUpdatedAt: rawRules.privacyPolicyUpdatedAt || DEFAULT_PLATFORM_PRICING_RULES.privacyPolicyUpdatedAt,
          ownerWhatsAppPhone: typeof rawRules.ownerWhatsAppPhone === 'string' ? rawRules.ownerWhatsAppPhone.trim() : '',
          ownerWhatsAppUrl: typeof rawRules.ownerWhatsAppUrl === 'string' ? rawRules.ownerWhatsAppUrl.trim() : '',
          ownerPhone: typeof rawRules.ownerPhone === 'string' ? rawRules.ownerPhone.trim() : '',
          ownerEmail: typeof rawRules.ownerEmail === 'string' ? rawRules.ownerEmail.trim() : '',
          ownerLocation: typeof rawRules.ownerLocation === 'string' ? rawRules.ownerLocation.trim() : '',
          ownerMapUrl: typeof rawRules.ownerMapUrl === 'string' ? rawRules.ownerMapUrl.trim() : '',
          landingContent:
            rawRules.landingContent && typeof rawRules.landingContent === 'object'
              ? rawRules.landingContent
              : undefined,
          smsTopUpPackages: rawTopUpPkgs,
          moduleMonthlyPricesGhs: {
            ...DEFAULT_PLATFORM_PRICING_RULES.moduleMonthlyPricesGhs,
            ...(rawRules.moduleMonthlyPricesGhs || {}),
          },
        },
        announcements: Array.isArray(data.announcements)
          ? (data.announcements as { id: string; title: string; body: string; createdAt: string }[])
          : [],
        defaultTrialDays: typeof data.default_trial_days === 'number' ? data.default_trial_days : 14,
      };
    }
  } catch (err) {
    console.warn('Using default platform plan metadata:', err);
  }
  return {
    plans: DEFAULT_SUBSCRIPTION_PLANS,
    pricingRules: DEFAULT_PLATFORM_PRICING_RULES,
    announcements: [],
    defaultTrialDays: 14,
  };
}

export async function savePlatformConfig(payload: {
  plans: SubscriptionPlanConfig[];
  pricingRules?: PlatformPricingRules;
  announcements: { id: string; title: string; body: string; createdAt: string }[];
  defaultTrialDays: number;
}) {
  try {
    const { error } = await supabase.from('platform_config').upsert({
      id: 'global',
      plans: payload.plans,
      pricing_rules: payload.pricingRules || DEFAULT_PLATFORM_PRICING_RULES,
      announcements: payload.announcements,
      default_trial_days: payload.defaultTrialDays,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  } catch (error) {
    handleSupabaseError(error, OperationType.WRITE, 'platform_config/global');
  }
}

export async function hydrateSupabaseSession(displayName?: string): Promise<{
  profile: UserProfile;
  isPlatformAdmin: boolean;
  isPlatformStaff: boolean;
  platformRole: string;
  platformPermissions: string[];
  schools: School[];
  memberships: SchoolMember[];
}> {
  const res = await authenticatedFetch('/api/auth/sync-profile', {
    method: 'POST',
    body: JSON.stringify({ displayName }),
  });
  const payload = await parseJsonResponse(res) as {
    profile?: UserProfile;
    isPlatformAdmin?: boolean;
    isPlatformStaff?: boolean;
    platformRole?: string;
    platformPermissions?: string[];
    schools?: School[];
    memberships?: SchoolMember[];
    error?: string;
    code?: string;
  };
  if (!res.ok || !payload.profile) {
    const err = new Error(payload.error || 'Failed to synchronize Supabase session.') as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = payload.code;
    throw err;
  }
  return {
    profile: payload.profile,
    isPlatformAdmin: Boolean(payload.isPlatformAdmin),
    isPlatformStaff: Boolean(payload.isPlatformStaff || payload.isPlatformAdmin),
    platformRole: payload.platformRole || (payload.isPlatformAdmin ? 'Platform Super Admin' : ''),
    platformPermissions: Array.isArray(payload.platformPermissions) ? payload.platformPermissions : [],
    schools: payload.schools || [],
    memberships: payload.memberships || [],
  };
}

export async function syncUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<UserProfile> {
  const session = await hydrateSupabaseSession(params.displayName);
  return session.profile;
}

export async function verifyPlatformOwnerSession(accessCode?: string): Promise<{
  ok: boolean;
  ownerEmail?: string;
  isPlatformAdmin?: boolean;
  isPlatformStaff?: boolean;
  platformRole?: string;
  platformPermissions?: string[];
  mfaEnrolled?: boolean;
  accessCodeEnabled?: boolean;
}> {
  const res = await authenticatedFetch('/api/auth/owner-verify', {
    method: 'POST',
    body: JSON.stringify({ accessCode: accessCode || '' }),
  });
  const payload = (await parseJsonResponse(res)) as {
    ok?: boolean;
    ownerEmail?: string;
    isPlatformAdmin?: boolean;
    isPlatformStaff?: boolean;
    platformRole?: string;
    platformPermissions?: string[];
    mfaEnrolled?: boolean;
    accessCodeEnabled?: boolean;
    code?: string;
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    const err = new Error(payload.error || 'Platform Console access denied.') as Error & {
      status?: number;
      code?: string;
      mfaEnrolled?: boolean;
    };
    err.status = res.status;
    err.code = payload.code;
    err.mfaEnrolled = payload.mfaEnrolled;
    throw err;
  }
  return {
    ok: true,
    ownerEmail: payload.ownerEmail,
    isPlatformAdmin: Boolean(payload.isPlatformAdmin),
    isPlatformStaff: Boolean(payload.isPlatformStaff ?? payload.isPlatformAdmin),
    platformRole: payload.platformRole,
    platformPermissions: payload.platformPermissions,
    mfaEnrolled: payload.mfaEnrolled,
    accessCodeEnabled: payload.accessCodeEnabled,
  };
}

export async function checkOwnerInitAllowed(email?: string, accessCode?: string): Promise<{
  allowed: boolean;
  ownerAccountExists: boolean;
  error?: string;
}> {
  const res = await fetch(buildApiUrl('/api/auth/owner-init-check'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email || '', accessCode: accessCode || '' }),
  });
  const payload = (await parseJsonResponse<{
    allowed?: boolean;
    ownerAccountExists?: boolean;
    error?: string;
  }>(res, '/api/auth/owner-init-check'));
  if (!res.ok || !payload.allowed) {
    return {
      allowed: false,
      ownerAccountExists: Boolean(payload.ownerAccountExists),
      error:
        payload.error ||
        'A CEO of EduGap account already exists. Creating another CEO account is permanently disabled.',
    };
  }
  return { allowed: true, ownerAccountExists: false };
}

export async function dispatchInviteEmail(params: {
  schoolId: string;
  inviteId: string;
  email: string;
  fullName?: string;
  role?: string;
  signupUrl?: string;
}): Promise<{ status: 'sent' | 'skipped' | 'failed'; detail?: string }> {
  const cleanEmail = (params.email || '').trim();
  if (!cleanEmail) {
    return { status: 'skipped', detail: 'No email provided' };
  }
  try {
    const res = await authenticatedFetch('/api/invites/dispatch-email', {
      method: 'POST',
      body: JSON.stringify({
        schoolId: params.schoolId,
        inviteId: params.inviteId,
        email: cleanEmail,
        fullName: params.fullName,
        role: params.role,
        signupUrl: params.signupUrl,
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as {
      status?: 'sent' | 'skipped' | 'failed';
      detail?: string;
      error?: string;
    };
    if (!res.ok) {
      return { status: 'failed', detail: payload.error || payload.detail || `HTTP ${res.status}` };
    }
    return {
      status: payload.status || 'sent',
      detail: payload.detail,
    };
  } catch (err) {
    return {
      status: 'failed',
      detail: err instanceof Error ? err.message : 'Email dispatch failed',
    };
  }
}

export async function getSchoolMemberProfile(schoolId: string, uid: string): Promise<SchoolMember | null> {
  if (!isSupabaseConfigured || !schoolId || !uid) return null;
  try {
    const { data, error } = await supabase
      .from('school_members')
      .select('*')
      .eq('school_id', schoolId)
      .eq('uid', uid)
      .maybeSingle();
    if (error) throw error;
    return data ? mapMemberRow(data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function listSchoolMembers(schoolId: string): Promise<SchoolMember[]> {
  try {
    const { data, error } = await supabase
      .from('school_members')
      .select('*')
      .eq('school_id', schoolId);
    if (error) throw error;
    return (data || []).map((r) => mapMemberRow(r as Record<string, unknown>));
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, `school_members/${schoolId}`);
  }
}

export function extractInviteCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('http://') || trimmed.includes('https://') || trimmed.includes('invite=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://edugap.app/${trimmed}`);
      const param = url.searchParams.get('invite');
      if (param) return param.trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const joinMatch = url.pathname.match(/\/join-school\/([^/?#]+)/);
      if (joinMatch) return joinMatch[1].trim().replace(/[^a-zA-Z0-9_-]/g, '');
    }
  } catch {
    // fallback below
  }
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function listSchoolPortalInvites(schoolId: string): Promise<PortalInvite[]> {
  try {
    const { data, error } = await supabase
      .from('portal_invites')
      .select('*')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => mapInviteRow(r as Record<string, unknown>));
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, 'portal_invites');
  }
}

export async function revokePortalInvite(inviteId: string) {
  try {
    const { error } = await supabase.from('portal_invites').update({ status: 'revoked' }).eq('id', inviteId);
    if (error) throw error;
    await supabase.from('public_invite_meta').update({ status: 'revoked' }).eq('id', inviteId);
  } catch (error) {
    handleSupabaseError(error, OperationType.UPDATE, `portal_invites/${inviteId}`);
  }
}

// ============================================================
// ARKESEL SMS DISPATCH
// ============================================================

export async function sendPlatformSmsNotification(params: {
  recipients: string[];
  message: string;
  senderId?: string;
  applicationReference?: string;
}): Promise<{ status: SmsLog['status']; error?: string }> {
  const cleanedSenderId =
    (params.senderId || 'EDUGAP').replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11).toUpperCase() || 'EDUGAP';
  const validRecipients = params.recipients.map((r) => r.trim()).filter(Boolean);
  if (validRecipients.length === 0 || !params.message.trim()) {
    return { status: 'failed', error: 'No valid phone recipients supplied.' };
  }
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // Unauthenticated public onboarding fallback relies on applicationReference check on server
    }
    const res = await fetch(buildApiUrl('/api/sms/send'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        senderId: cleanedSenderId,
        recipients: validRecipients,
        message: params.message.trim(),
        applicationReference: params.applicationReference,
      }),
    });
    const payload = await parseJsonResponse(res) as { configured?: boolean; error?: string };
    if (res.ok) return { status: 'delivered' };
    return {
      status: payload.configured === false ? 'requires_credentials' : 'failed',
      error: payload.error || 'SMS requires server ARKESEL_API_KEY configuration.',
    };
  } catch (err) {
    return {
      status: 'failed',
      error: err instanceof Error ? err.message : 'SMS gateway unreachable',
    };
  }
}

export interface SenderSyncResponse {
  configured: boolean;
  senderId: string;
  status?: School['smsSenderStatus'];
  registered?: boolean;
  approved?: boolean;
  autoSubmitted?: boolean;
  newlyApproved?: boolean;
  verificationStatus?: string;
  defaultSenderId?: string;
  message: string;
}

export async function checkSchoolSenderIdStatus(
  schoolId: string,
  senderId: string
): Promise<SenderSyncResponse> {
  const res = await authenticatedFetch('/api/sms/sender-status', {
    method: 'POST',
    body: JSON.stringify({ schoolId, senderId }),
  });
  const data = await parseJsonResponse(res) as SenderSyncResponse & { error?: string };
  return {
    configured: Boolean(data.configured),
    senderId: data.senderId || senderId,
    registered: data.registered,
    approved: data.approved,
    newlyApproved: data.newlyApproved,
    verificationStatus: data.verificationStatus,
    defaultSenderId: data.defaultSenderId,
    message: data.message || data.error || `Sender check returned HTTP ${res.status}`,
  };
}

export async function syncSchoolSenderStatus(
  schoolId: string,
  autoRegisterIfMissing = true
): Promise<SenderSyncResponse> {
  const res = await authenticatedFetch('/api/sms/sender-sync', {
    method: 'POST',
    body: JSON.stringify({ schoolId, autoRegisterIfMissing }),
  });
  const data = await parseJsonResponse(res) as SenderSyncResponse & { error?: string };
  return {
    configured: Boolean(data.configured),
    senderId: data.senderId || '',
    status: data.status,
    registered: data.registered,
    approved: data.approved,
    autoSubmitted: data.autoSubmitted,
    newlyApproved: data.newlyApproved,
    defaultSenderId: data.defaultSenderId,
    message: data.message || data.error || `Sender sync returned HTTP ${res.status}`,
  };
}

export async function registerSchoolSenderId(
  schoolId: string,
  senderId: string,
  options?: {
    represents?: string;
    description?: string;
    authDocument?: { name: string; mimeType: string; dataUrl: string; size: number };
  }
): Promise<{
  ok: boolean;
  queuedForCeo?: boolean;
  senderId: string;
  status?: School['smsSenderStatus'];
  approved?: boolean;
  defaultSenderId?: string;
  message: string;
}> {
  const res = await authenticatedFetch('/api/sms/sender-register', {
    method: 'POST',
    body: JSON.stringify({
      schoolId,
      senderId,
      represents: options?.represents,
      description: options?.description,
      authDocument: options?.authDocument,
    }),
  });
  const data = await parseJsonResponse(res) as {
    ok?: boolean;
    queuedForCeo?: boolean;
    senderId?: string;
    status?: School['smsSenderStatus'];
    approved?: boolean;
    defaultSenderId?: string;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(data.ok),
    queuedForCeo: Boolean(data.queuedForCeo),
    senderId: data.senderId || senderId,
    status: data.status,
    approved: data.approved,
    defaultSenderId: data.defaultSenderId,
    message: data.message || data.error || `Registration returned HTTP ${res.status}`,
  };
}

export async function saveSchoolSmsSettings(
  schoolId: string,
  payload: {
    smsSenderId: string;
    smsEnabled?: boolean;
    smsNotificationTargets?: string[];
  }
): Promise<{ school?: School; senderSync: SenderSyncResponse }> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/sms-settings`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse(res) as {
    ok?: boolean;
    school?: School;
    senderSync?: SenderSyncResponse;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to save SMS Sender settings (HTTP ${res.status}).`);
  }
  return {
    school: data.school,
    senderSync: data.senderSync || {
      configured: true,
      senderId: payload.smsSenderId,
      message: `Saved Sender ID "${payload.smsSenderId}".`,
    },
  };
}

export async function sendSchoolSmsDispatch(params: {
  school: School;
  senderId?: string;
  recipients?: string[];
  message?: string;
  messages?: { recipient: string; message: string }[];
  category: string;
  logPreviewMessage: string;
  logRecipientCount: number;
  logRecipientsPreview: string;
  relatedStudentId?: string;
  relatedStaffId?: string;
  recipientPhone?: string;
}): Promise<{
  status: SmsLog['status'];
  error?: string;
  creditsUsed: number;
  limitReached?: boolean;
  arkeselDeactivated?: boolean;
  arkeselActive?: boolean;
  smsEnabled?: boolean;
  remainingCredits?: number;
  neededCredits?: number;
  smsLimit?: number;
  senderIdUsed?: string;
  fallbackApplied?: boolean;
  notice?: string;
}> {
  const cleanedSenderId =
    (params.senderId || params.school.smsSenderId || 'EDUGAP')
      .replace(/[^a-zA-Z0-9 _.-]/g, '')
      .trim()
      .slice(0, 11)
      .toUpperCase() || 'EDUGAP';

  const segmentsPerMsg = Math.max(1, Math.ceil((params.logPreviewMessage || '').length / 160));
  const estimatedCredits = Math.max(1, params.logRecipientCount) * segmentsPerMsg;

  let logStatus: SmsLog['status'] = 'failed';
  let errorMsg: string | undefined;
  let limitReached = false;
  let arkeselDeactivated: boolean | undefined;
  let arkeselActive: boolean | undefined;
  let smsEnabled: boolean | undefined;
  let remainingCredits: number | undefined;
  let neededCredits: number | undefined;
  let smsLimit: number | undefined;
  let creditsUsed = 0;
  let senderIdUsed = cleanedSenderId;
  let fallbackApplied = false;
  let dispatchNotice: string | undefined;

  try {
    const res = await authenticatedFetch('/api/sms/send', {
      method: 'POST',
      body: JSON.stringify({
        schoolId: params.school.id,
        senderId: cleanedSenderId,
        ...(params.messages && params.messages.length > 0
          ? { messages: params.messages }
          : { recipients: params.recipients || [], message: params.message || params.logPreviewMessage }),
      }),
    });
    const payload = await parseJsonResponse(res) as {
      configured?: boolean;
      code?: string;
      error?: string;
      creditsUsed?: number;
      arkeselDeactivated?: boolean;
      arkeselActive?: boolean;
      smsEnabled?: boolean;
      remainingCredits?: number;
      neededCredits?: number;
      smsLimit?: number;
      senderIdUsed?: string;
      fallbackApplied?: boolean;
      notice?: string;
    };

    if (res.status === 402 || payload.code === 'SMS_LIMIT_REACHED') {
      limitReached = true;
      logStatus = 'failed';
      arkeselDeactivated = Boolean(payload.arkeselDeactivated);
      arkeselActive = payload.arkeselActive ?? false;
      smsEnabled = payload.smsEnabled ?? false;
      remainingCredits = payload.remainingCredits ?? params.school.smsCredits;
      neededCredits = payload.neededCredits ?? estimatedCredits;
      smsLimit = payload.smsLimit ?? (params.school.smsLimit ?? 100);
      errorMsg =
        payload.error ||
        'Your school SMS limit is finished and Arkesel has been deactivated. Buy SMS credit to continue sending.';
    } else if (res.ok) {
      logStatus = 'delivered';
      creditsUsed = typeof payload.creditsUsed === 'number' ? payload.creditsUsed : estimatedCredits;
      remainingCredits = payload.remainingCredits;
      smsLimit = payload.smsLimit;
      arkeselActive = payload.arkeselActive;
      smsEnabled = payload.smsEnabled;
      arkeselDeactivated = payload.arkeselActive === false;
      senderIdUsed = payload.senderIdUsed || cleanedSenderId;
      fallbackApplied = Boolean(payload.fallbackApplied);
      dispatchNotice = payload.notice;
    } else {
      logStatus = payload.configured === false ? 'requires_credentials' : 'failed';
      errorMsg = payload.error || 'SMS requires CEO of EduGap Arkesel API key configuration.';
    }
  } catch (err) {
    logStatus = 'failed';
    errorMsg = err instanceof Error ? err.message : 'SMS gateway unreachable';
  }

  try {
    await createTenantRecord(params.school.id, 'smsLogs', {
      recipientCount: params.logRecipientCount,
      recipientsPreview: params.logRecipientsPreview,
      ...(params.recipientPhone ? { recipientPhone: params.recipientPhone } : {}),
      ...(params.relatedStudentId ? { relatedStudentId: params.relatedStudentId } : {}),
      ...(params.relatedStaffId ? { relatedStaffId: params.relatedStaffId } : {}),
      message: params.logPreviewMessage,
      senderId: senderIdUsed,
      creditsUsed,
      status: logStatus,
      ...(errorMsg ? { errorReason: errorMsg.slice(0, 240) } : {}),
      category: params.category,
    });
    // Only decrement client-side if server didn't already persist remainingCredits
    if (creditsUsed > 0 && remainingCredits === undefined) {
      await updateSchoolProfile(params.school.id, {
        smsCredits: Math.max(0, (params.school.smsCredits || 0) - creditsUsed),
        smsLimit: Math.max(0, (params.school.smsLimit ?? 100) - creditsUsed),
      });
    }
  } catch (err) {
    console.warn('Could not persist SMS log:', err);
  }

  return {
    status: logStatus,
    error: errorMsg,
    creditsUsed,
    limitReached,
    arkeselDeactivated,
    arkeselActive,
    smsEnabled,
    remainingCredits,
    neededCredits,
    smsLimit,
    senderIdUsed,
    fallbackApplied,
    notice: dispatchNotice,
  };
}

// ============================================================
// INVITATIONS, PARENT AUTO-ONBOARDING & STAFF RECRUITMENT
// ============================================================

export type ProvisionAccountStatus =
  | 'existing_signup'
  | 'created_with_temp_password'
  | 'updated_unactivated_with_temp_password'
  | 'existing_active_account'
  | 'existing_protected'
  | 'no_email_provided'
  | 'skipped'
  | 'failed';

export async function createPortalInvite(params: {
  school: School;
  role: PortalInvite['role'];
  targetName: string;
  targetPhone?: string;
  targetEmail?: string;
  linkedStudentIds?: string[];
  employeeId?: string;
  createdByUid: string;
  sendSms?: boolean;
  appOrigin?: string;
  expiresInDays?: number;
  inviteType?: 'direct' | 'staff_join_link';
  maxUses?: number | null;
  requiredFields?: string[];
  departmentName?: string;
}): Promise<{
  invite: PortalInvite;
  signupUrl: string;
  temporaryPassword?: string;
  accountStatus?: ProvisionAccountStatus;
  accountDetail?: string;
  smsResult?: { status: SmsLog['status'] | 'skipped'; detail?: string; error?: string; sandbox?: boolean };
  emailResult?: { status: 'sent' | 'skipped' | 'failed'; detail?: string };
}> {
  const origin = params.appOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const cleanEmail = params.targetEmail?.trim().toLowerCase() || '';

  const provRes = await authenticatedFetch('/api/invites/provision', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: params.school.id,
      role: params.role,
      targetName: params.targetName.trim(),
      targetPhone: params.targetPhone?.trim() || undefined,
      targetEmail: cleanEmail || undefined,
      linkedStudentIds: params.linkedStudentIds,
      employeeId: params.employeeId?.trim() || undefined,
      expiresInDays: params.expiresInDays ?? 14,
      inviteType: params.inviteType || 'direct',
      maxUses: params.maxUses ?? null,
      requiredFields: params.requiredFields,
      appOrigin: origin || undefined,
      sendSms: params.sendSms,
      departmentName: params.departmentName?.trim() || undefined,
    }),
  });

  const provPayload = (await provRes.json().catch(() => ({}))) as {
    invite?: PortalInvite;
    signupUrl?: string;
    temporaryPassword?: string;
    accountStatus?: ProvisionAccountStatus;
    accountDetail?: string;
    emailResult?: { status: 'sent' | 'skipped' | 'failed'; detail?: string };
    smsResult?: { status: SmsLog['status'] | 'skipped'; detail?: string; error?: string; sandbox?: boolean };
    error?: string;
  };

  if (!provRes.ok || !provPayload.invite) {
    throw new Error(provPayload.error || 'Failed to generate portal invitation link.');
  }

  const inviteData = provPayload.invite;
  const fallbackSlug = String(
    params.school.portalSlug || params.school.name || params.school.schoolCode || ''
  )
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  const signupUrl =
    provPayload.signupUrl ||
    (params.inviteType === 'staff_join_link'
      ? `${origin}/join-school/${inviteData.id}`
      : fallbackSlug
        ? `${origin}/school/${encodeURIComponent(fallbackSlug)}?invite=${encodeURIComponent(inviteData.id)}&role=${encodeURIComponent(params.role)}`
        : `${origin}/?invite=${inviteData.id}&role=${encodeURIComponent(params.role)}`);
  const temporaryPassword = provPayload.temporaryPassword;
  const accountStatus = provPayload.accountStatus;

  let smsResult: { status: SmsLog['status'] | 'skipped'; detail?: string; error?: string; sandbox?: boolean } | undefined;
  if (provPayload.smsResult) {
    smsResult = {
      status: provPayload.smsResult.status,
      detail: provPayload.smsResult.detail,
      sandbox: provPayload.smsResult.sandbox,
      error:
        provPayload.smsResult.error ||
        (provPayload.smsResult.status !== 'delivered' ? provPayload.smsResult.detail : undefined),
    };
  } else if (params.sendSms && params.targetPhone?.trim()) {
    const cleanName = params.targetName.trim();
    const deptSuffix = params.departmentName?.trim() ? ` for ${params.departmentName.trim()}` : '';
    const isHod = params.role === 'Departmental Head';
    const smsText = isHod
      ? temporaryPassword
        ? `Hello ${cleanName}, you have been appointed Departmental Head${deptSuffix} at ${params.school.name}. Login Link: ${signupUrl} | Email: ${cleanEmail} | Temp Password: ${temporaryPassword}. Log in to change your password and draw the academic timetable for learning.`
        : accountStatus === 'existing_active_account'
          ? `Hello ${cleanName}, you have been appointed Departmental Head${deptSuffix} at ${params.school.name}. Sign in with your existing password via ${signupUrl} and draw the academic timetable for learning.`
          : `Hello ${cleanName}, you have been appointed Departmental Head${deptSuffix} at ${params.school.name}. Sign in via ${signupUrl} and draw the academic timetable for learning.`
      : temporaryPassword
        ? `Hello ${cleanName}, your ${params.school.name} (${params.role} Portal) account on EDUGAP is ready. Sign-In Link: ${signupUrl} | Email: ${cleanEmail} | Temp Password: ${temporaryPassword} (Change password after login)`
        : accountStatus === 'existing_active_account'
          ? `Hello ${cleanName}, you have been invited to ${params.school.name} (${params.role} Portal) on EDUGAP. Sign in via your personal link using your existing password: ${signupUrl}`
          : `Hello ${cleanName}, you have been invited to ${params.school.name} (${params.role} Portal) on EDUGAP. Sign in via your personal link: ${signupUrl}`;

    const redactedPreview = temporaryPassword
      ? `Hello ${cleanName}, your ${params.school.name} (${params.role} Portal) account on EDUGAP is ready. Sign-In Link: ${signupUrl} | Email: ${cleanEmail} | Temp Password: [REDACTED]`
      : smsText;

    smsResult = await sendSchoolSmsDispatch({
      school: params.school,
      recipients: [params.targetPhone.trim()],
      message: smsText,
      category: 'portal_invite',
      logPreviewMessage: redactedPreview,
      logRecipientCount: 1,
      logRecipientsPreview: params.targetPhone.trim(),
      recipientPhone: params.targetPhone.trim(),
      relatedStaffId: params.employeeId,
    });
  }

  return {
    invite: inviteData,
    signupUrl,
    temporaryPassword,
    accountStatus,
    accountDetail: provPayload.accountDetail,
    smsResult,
    emailResult: provPayload.emailResult,
  };
}

export async function resendPortalInviteSms(params: {
  schoolId: string;
  inviteId: string;
  phone?: string;
  appOrigin?: string;
  regeneratePassword?: boolean;
}): Promise<{
  ok: boolean;
  inviteId: string;
  targetPhone?: string;
  signupUrl?: string;
  temporaryPassword?: string;
  accountStatus?: ProvisionAccountStatus;
  accountDetail?: string;
  smsResult: { status: SmsLog['status'] | 'skipped'; detail?: string; error?: string; sandbox?: boolean };
}> {
  const origin = params.appOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const res = await authenticatedFetch('/api/invites/resend-sms', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: params.schoolId,
      inviteId: params.inviteId,
      phone: params.phone?.trim() || undefined,
      appOrigin: origin || undefined,
      regeneratePassword: Boolean(params.regeneratePassword),
    }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    inviteId?: string;
    targetPhone?: string;
    signupUrl?: string;
    temporaryPassword?: string;
    accountStatus?: ProvisionAccountStatus;
    accountDetail?: string;
    smsResult?: { status: SmsLog['status'] | 'skipped'; detail?: string; error?: string; sandbox?: boolean };
    error?: string;
  };
  if (!res.ok && !payload.smsResult) {
    throw new Error(payload.error || 'Failed to resend invite SMS.');
  }
  return {
    ok: Boolean(payload.ok),
    inviteId: payload.inviteId || params.inviteId,
    targetPhone: payload.targetPhone,
    signupUrl: payload.signupUrl,
    temporaryPassword: payload.temporaryPassword,
    accountStatus: payload.accountStatus,
    accountDetail: payload.accountDetail,
    smsResult: payload.smsResult || {
      status: 'failed',
      detail: payload.error || 'SMS resend failed.',
      error: payload.error || 'SMS resend failed.',
    },
  };
}

export async function createOrUpdateParentInviteOnStudentAdmission(params: {
  school: School;
  studentId: string;
  studentFullName: string;
  className: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail?: string;
  parents?: { fullName: string; relationship: string; phone: string; email?: string }[];
  createdByUid: string;
}): Promise<{
  inviteId: string;
  signupUrl: string;
  activationCode?: string;
  alreadyActiveParent: boolean;
  smsStatus: SmsLog['status'];
  smsError?: string;
  emailStatus?: 'sent' | 'skipped' | 'failed';
  emailError?: string;
  results?: {
    fullName: string;
    relationship: string;
    phone: string;
    email?: string;
    inviteId: string;
    signupUrl: string;
    activationCode?: string;
    alreadyActiveParent: boolean;
    smsStatus: SmsLog['status'];
    smsError?: string;
    emailStatus?: 'sent' | 'skipped' | 'failed';
    emailError?: string;
  }[];
}> {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const rawList =
    params.parents && params.parents.length > 0
      ? params.parents
      : [
          {
            fullName: params.guardianName,
            relationship: 'Guardian',
            phone: params.guardianPhone,
            email: params.guardianEmail,
          },
        ];

  const dedupedParents: { fullName: string; relationship: string; phone: string; email?: string }[] = [];
  const seenKeys = new Set<string>();
  for (const p of rawList) {
    const cleanPhone = (p.phone || '').trim();
    const cleanEmail = (p.email || '').trim().toLowerCase();
    const cleanName = (p.fullName || '').trim();
    if (!cleanName || (!cleanPhone && !cleanEmail)) continue;
    const key = cleanPhone ? normalizePhoneKey(cleanPhone) : cleanEmail;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    dedupedParents.push({
      fullName: cleanName,
      relationship: p.relationship || 'Parent',
      phone: cleanPhone,
      email: cleanEmail || undefined,
    });
  }

  let members: SchoolMember[] = [];
  let invites: PortalInvite[] = [];
  try {
    [members, invites] = await Promise.all([
      listSchoolMembers(params.school.id),
      listSchoolPortalInvites(params.school.id),
    ]);
  } catch {
    members = [];
    invites = [];
  }

  const results: NonNullable<
    Awaited<ReturnType<typeof createOrUpdateParentInviteOnStudentAdmission>>['results']
  > = [];

  for (const parent of dedupedParents) {
    const phoneKey = parent.phone ? normalizePhoneKey(parent.phone) : '';
    const existingParentMember =
      members.find(
        (m) =>
          m.role === 'Parent' &&
          ((phoneKey && m.phone && normalizePhoneKey(m.phone) === phoneKey) ||
            (parent.email && m.email.toLowerCase() === parent.email))
      ) || null;

    const schoolSlugForParent = String(
      params.school.portalSlug || params.school.name || params.school.schoolCode || ''
    )
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56);
    if (existingParentMember) {
      let ensuredInviteId = existingParentMember.inviteId || '';
      let portalUrl = ensuredInviteId
        ? schoolSlugForParent
          ? `${origin}/school/${encodeURIComponent(schoolSlugForParent)}?invite=${encodeURIComponent(ensuredInviteId)}&role=Parent`
          : `${origin}/?invite=${encodeURIComponent(ensuredInviteId)}&role=Parent`
        : '';

      try {
        const ensureRes = await authenticatedFetch('/api/invites/ensure-parent-link', {
          method: 'POST',
          body: JSON.stringify({
            schoolId: params.school.id,
            parentUid: existingParentMember.uid,
            studentId: params.studentId,
          }),
        });
        if (ensureRes.ok) {
          const ensurePayload = await parseJsonResponse(ensureRes) as { inviteId?: string; signupUrl?: string };
          if (ensurePayload.inviteId) ensuredInviteId = ensurePayload.inviteId;
          if (ensurePayload.signupUrl) portalUrl = ensurePayload.signupUrl;
        }
      } catch {
        // fallback below
      }

      if (!ensuredInviteId) {
        const created = await createPortalInvite({
          school: params.school,
          role: 'Parent',
          targetName: parent.fullName,
          targetPhone: parent.phone,
          targetEmail: parent.email || existingParentMember.email,
          linkedStudentIds: [params.studentId],
          createdByUid: params.createdByUid,
          sendSms: false,
          expiresInDays: 365,
        });
        ensuredInviteId = created.invite.id;
        portalUrl = created.signupUrl;
      }

      const smsText = `Dear Parent/Guardian, your ward ${params.studentFullName} has been admitted to ${params.school.name} and linked to your Parent Portal. Sign in via your personal link: ${portalUrl}`;
      const targetEmail = parent.email || existingParentMember.email;
      const [smsRes, emailRes] = await Promise.all([
        parent.phone
          ? sendSchoolSmsDispatch({
              school: params.school,
              recipients: [parent.phone],
              message: smsText,
              category: 'parent_child_linked',
              logPreviewMessage: smsText,
              logRecipientCount: 1,
              logRecipientsPreview: parent.phone,
              recipientPhone: parent.phone,
              relatedStudentId: params.studentId,
            })
          : Promise.resolve({ status: 'failed' as const, error: 'No parent phone number provided', creditsUsed: 0 }),
        targetEmail && ensuredInviteId
          ? dispatchInviteEmail({
              schoolId: params.school.id,
              inviteId: ensuredInviteId,
              email: targetEmail,
              fullName: parent.fullName,
              role: 'Parent',
              signupUrl: portalUrl,
            })
          : Promise.resolve({ status: 'skipped' as const, detail: 'No email provided' }),
      ]);

      results.push({
        fullName: parent.fullName,
        relationship: parent.relationship,
        phone: parent.phone,
        email: targetEmail || undefined,
        inviteId: ensuredInviteId,
        signupUrl: portalUrl,
        alreadyActiveParent: true,
        smsStatus: smsRes.status,
        smsError: smsRes.error,
        emailStatus: emailRes.status,
        emailError: emailRes.status === 'failed' ? emailRes.detail : undefined,
      });
      continue;
    }

    const existingPendingInvite =
      invites.find(
        (inv) =>
          inv.role === 'Parent' &&
          inv.status === 'pending' &&
          ((phoneKey && inv.targetPhone && normalizePhoneKey(inv.targetPhone) === phoneKey) ||
            (parent.email && inv.targetEmail?.toLowerCase() === parent.email))
      ) || null;

    let inviteId = '';
    let activationCode = '';
    if (existingPendingInvite) {
      inviteId = existingPendingInvite.id;
      activationCode = existingPendingInvite.activationCode || '';
      const mergedIds = Array.from(new Set([...(existingPendingInvite.linkedStudentIds || []), params.studentId]));
      await supabase
        .from('portal_invites')
        .update({
          linked_student_ids: mergedIds,
          target_name: parent.fullName,
          ...(parent.email ? { target_email: parent.email } : {}),
        })
        .eq('id', inviteId);
    } else {
      const created = await createPortalInvite({
        school: params.school,
        role: 'Parent',
        targetName: parent.fullName,
        targetPhone: parent.phone,
        targetEmail: parent.email,
        linkedStudentIds: [params.studentId],
        createdByUid: params.createdByUid,
        sendSms: false,
        expiresInDays: 30,
      });
      inviteId = created.invite.id;
      activationCode = created.invite.activationCode || '';
    }

    const signupUrl = schoolSlugForParent
      ? `${origin}/school/${encodeURIComponent(schoolSlugForParent)}?invite=${encodeURIComponent(inviteId)}&role=Parent`
      : `${origin}/?invite=${inviteId}&role=Parent`;
    const smsText = `Dear Parent/Guardian, your ward ${params.studentFullName} has been admitted to ${params.school.name}. Register on the EDUGAP Parent Portal using your child's full name, date of birth, and this phone number: ${signupUrl}`;
    const [smsRes, emailRes] = await Promise.all([
      parent.phone
        ? sendSchoolSmsDispatch({
            school: params.school,
            recipients: [parent.phone],
            message: smsText,
            category: 'parent_signup_invite',
            logPreviewMessage: smsText,
            logRecipientCount: 1,
            logRecipientsPreview: parent.phone,
            recipientPhone: parent.phone,
            relatedStudentId: params.studentId,
          })
        : Promise.resolve({ status: 'failed' as const, error: 'No parent phone number provided', creditsUsed: 0 }),
      parent.email
        ? dispatchInviteEmail({
            schoolId: params.school.id,
            inviteId,
            email: parent.email,
            fullName: parent.fullName,
            role: 'Parent',
            signupUrl,
          })
        : Promise.resolve({ status: 'skipped' as const, detail: 'No email provided' }),
    ]);

    results.push({
      fullName: parent.fullName,
      relationship: parent.relationship,
      phone: parent.phone,
      email: parent.email,
      inviteId,
      signupUrl,
      activationCode,
      alreadyActiveParent: false,
      smsStatus: smsRes.status,
      smsError: smsRes.error,
      emailStatus: emailRes.status,
      emailError: emailRes.status === 'failed' ? emailRes.detail : undefined,
    });
  }

  const primary = results[0];
  return {
    inviteId: primary?.inviteId || '',
    signupUrl: primary?.signupUrl || '',
    activationCode: primary?.activationCode,
    alreadyActiveParent: primary?.alreadyActiveParent || false,
    smsStatus: primary?.smsStatus || 'failed',
    smsError: primary?.smsError,
    emailStatus: primary?.emailStatus,
    emailError: primary?.emailError,
    results,
  };
}

export async function claimPortalInvite(params: {
  inviteId: string;
  uid: string;
  email: string;
  displayName: string;
  parentVerification?: {
    childFullName: string;
    childDob: string;
    parentPhone: string;
  };
}): Promise<{ invite: PortalInvite; school: School | null; member: SchoolMember }> {
  const res = await authenticatedFetch('/api/invites/claim', {
    method: 'POST',
    body: JSON.stringify({
      inviteCode: params.inviteId,
      displayName: params.displayName,
      ...(params.parentVerification
        ? {
            childFullName: params.parentVerification.childFullName.trim(),
            childDob: params.parentVerification.childDob.trim(),
            parentPhone: params.parentVerification.parentPhone.trim(),
          }
        : {}),
    }),
  });
  const payload = (await parseJsonResponse(res)) as {
    invite?: PortalInvite;
    school?: School | null;
    member?: SchoolMember;
    code?: string;
    schoolId?: string;
    schoolName?: string;
    schoolCode?: string;
    expiredAt?: string | null;
    error?: string;
  };
  if (!res.ok || !payload.invite || !payload.member) {
    const err = new Error(payload.error || 'Failed to activate portal invitation.') as Error & {
      code?: string;
      status?: number;
      schoolId?: string;
      schoolName?: string;
      schoolCode?: string;
      expiredAt?: string;
    };
    err.status = res.status;
    err.code = payload.code;
    err.schoolId = payload.schoolId;
    err.schoolName = payload.schoolName;
    err.schoolCode = payload.schoolCode;
    err.expiredAt = payload.expiredAt || undefined;
    throw err;
  }
  return {
    invite: payload.invite,
    school: payload.school || null,
    member: payload.member,
  };
}

export async function requestSubscriptionReactivation(params: {
  schoolId: string;
  inviteCode?: string;
  contactName: string;
  contactEmail?: string;
  contactPhone: string;
  billingCycle: BillingCycle;
  note?: string;
}): Promise<{ ok: boolean; ticketId: string }> {
  const { data: sess } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sess.session?.access_token) {
    headers.Authorization = `Bearer ${sess.session.access_token}`;
  }
  const res = await fetch(buildApiUrl('/api/subscriptions/reactivate-request'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const payload = (await parseJsonResponse(res, '/api/subscriptions/reactivate-request')) as {
    ok?: boolean;
    ticketId?: string;
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Unable to submit reactivation request.');
  }
  return { ok: true, ticketId: payload.ticketId || '' };
}

// ============================================================
// SCHOOL TENANTS & SUBSCRIPTIONS
// ============================================================

export async function registerSchoolTenant(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName?: string;
  schoolInput: {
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
    subscriptionPlan: SubscriptionPlanId;
    billingCycle: 'monthly' | 'quarterly' | 'annual';
    enabledModules: ModuleKey[];
    estimatedStudentCount?: number;
    pricingModelApplied?: PricingModelType;
    assessmentComponents: AssessmentComponent[];
    gradingScale: GradeBand[];
    smsSenderId?: string;
    smsEnabled?: boolean;
    smsNotificationTargets?: string[];
    customSubscriptionPriceGhs?: number;
    reopeningDate?: string;
  };
  initialSetup?: {
    academicYearName?: string;
    academicYearStart?: string;
    academicYearEnd?: string;
    termName?: string;
    termStart?: string;
    termEnd?: string;
    reopeningDate?: string;
    classes?: { name: string; arms: string[]; capacity: number }[];
    subjects?: unknown[];
    feeTemplates?: { name?: string; label?: string; category?: string; amount: number }[];
  };
  trialDays?: number;
}): Promise<School> {
  const res = await authenticatedFetch('/api/schools/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const payload = await parseJsonResponse(res) as { school?: School; error?: string };
  if (!res.ok || !payload.school) {
    throw new Error(payload.error || 'Failed to register school tenant.');
  }
  return payload.school;
}

export async function listAllSchoolsForAdmin(): Promise<School[]> {
  try {
    const { data, error } = await supabase
      .from('schools')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => mapSchoolRow(r as Record<string, unknown>));
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, 'schools');
  }
}

export async function listOwnedSchools(ownerUid: string): Promise<School[]> {
  try {
    const { data, error } = await supabase
      .from('schools')
      .select('*')
      .eq('owner_uid', ownerUid);
    if (error) throw error;
    return (data || []).map((r) => mapSchoolRow(r as Record<string, unknown>));
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, 'schools');
  }
}

export async function getSchoolById(schoolId: string): Promise<School | null> {
  try {
    const { data, error } = await supabase
      .from('schools')
      .select('*')
      .eq('id', schoolId)
      .maybeSingle();
    if (error) throw error;
    return data ? mapSchoolRow(data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function updateSchoolProfile(schoolId: string, updates: Partial<School>) {
  try {
    const { data: existing } = await supabase.from('schools').select('*').eq('id', schoolId).maybeSingle();
    if (!existing) throw new Error('School record not found.');
    const prevData = (existing.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, unknown>;
    const { createdAt: _c, id: _i, ...rest } = updates as Record<string, unknown>;
    const mergedData = { ...prevData, ...rest };

    const sqlUpdate: Record<string, unknown> = {
      data: mergedData,
      updated_at: new Date().toISOString(),
    };
    if (rest.name !== undefined) sqlUpdate.name = rest.name;
    if (rest.schoolType !== undefined) sqlUpdate.school_type = rest.schoolType;
    if (rest.approved !== undefined) sqlUpdate.approved = rest.approved;
    if (rest.subscriptionPlan !== undefined) sqlUpdate.subscription_plan = rest.subscriptionPlan;
    if (rest.subscriptionStatus !== undefined) sqlUpdate.subscription_status = rest.subscriptionStatus;
    if (rest.statusReason !== undefined) sqlUpdate.status_reason = rest.statusReason;
    if (rest.adminActivationCompleted !== undefined) sqlUpdate.admin_activation_completed = rest.adminActivationCompleted;
    if (rest.customSubscriptionPriceGhs !== undefined) sqlUpdate.custom_subscription_price_ghs = rest.customSubscriptionPriceGhs;

    const { error } = await supabase.from('schools').update(sqlUpdate).eq('id', schoolId);
    if (error) throw error;
  } catch (error) {
    handleSupabaseError(error, OperationType.UPDATE, `schools/${schoolId}`);
  }
}

export async function updateSchoolCustomPrice(schoolId: string, customPriceGhs: number | null) {
  try {
    const { data: existing } = await supabase.from('schools').select('data').eq('id', schoolId).maybeSingle();
    const prevData = (existing?.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, unknown>;
    const nextData = { ...prevData };
    if (customPriceGhs === null) {
      delete nextData.customSubscriptionPriceGhs;
    } else {
      nextData.customSubscriptionPriceGhs = Math.max(0, Number(customPriceGhs));
    }

    const { error } = await supabase
      .from('schools')
      .update({
        custom_subscription_price_ghs: customPriceGhs === null ? null : Math.max(0, Number(customPriceGhs)),
        data: nextData,
      })
      .eq('id', schoolId);
    if (error) throw error;
  } catch (error) {
    handleSupabaseError(error, OperationType.UPDATE, `schools/${schoolId}`);
  }
}

export function subscribeSchoolDoc(
  schoolId: string,
  onData: (school: School | null) => void
): Unsubscribe {
  if (!isSupabaseConfigured || !schoolId) return () => {};
  let active = true;

  const fetchDoc = async () => {
    const s = await getSchoolById(schoolId);
    if (active) onData(s);
  };
  fetchDoc();

  const channel = supabase
    .channel(`school-doc-${schoolId}-${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'schools', filter: `id=eq.${schoolId}` },
      () => {
        fetchDoc();
      }
    )
    .subscribe();

  return () => {
    active = false;
    supabase.removeChannel(channel);
  };
}

// ============================================================
// TENANT SUBCOLLECTIONS & REALTIME SUBSCRIPTIONS
// ============================================================

export async function bulkCreateSubjects(
  schoolId: string,
  rows: {
    code: string;
    name: string;
    department: string;
    isCore: boolean;
    teacherId?: string;
    teacherIds?: string[];
    classIds?: string[];
  }[]
): Promise<number> {
  if (rows.length === 0) return 0;
  try {
    const inserts = rows.map((subj) => {
      const sid = generateId('sub');
      return {
        id: sid,
        school_id: schoolId,
        data: {
          id: sid,
          schoolId,
          code: subj.code,
          name: subj.name,
          department: subj.department || 'General',
          isCore: subj.isCore,
          ...(subj.teacherId ? { teacherId: subj.teacherId } : {}),
          ...(subj.teacherIds?.length ? { teacherIds: subj.teacherIds } : {}),
          ...(subj.classIds?.length ? { classIds: subj.classIds } : {}),
        },
      };
    });
    const { error } = await supabase.from('subjects').insert(inserts);
    if (error) throw error;
    return rows.length;
  } catch (error) {
    handleSupabaseError(error, OperationType.CREATE, `subjects/${schoolId}`);
  }
}

export function subscribeSchoolSubcollection<T>(
  schoolId: string,
  subcollection: string,
  onData: (items: T[]) => void
): Unsubscribe {
  if (!isSupabaseConfigured || !schoolId) {
    onData([]);
    return () => {};
  }
  const table = getSqlTableName(subcollection);
  let active = true;

  const fetchAll = async () => {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('school_id', schoolId);
    if (error) {
      console.warn(`Failed to read ${table}:`, error.message);
      return;
    }
    if (active) {
      onData((data || []).map((r) => mapTenantRow<T>(r as Record<string, unknown>)));
    }
  };

  fetchAll();

  const channel = supabase
    .channel(`sub-${table}-${schoolId}-${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `school_id=eq.${schoolId}` },
      () => {
        fetchAll();
      }
    )
    .subscribe();

  return () => {
    active = false;
    supabase.removeChannel(channel);
  };
}

export function subscribeScopedByStudentIds<T>(
  schoolId: string,
  subcollection: string,
  studentField: string,
  studentIds: string[],
  onData: (items: T[]) => void,
  extraTypeStudent = false
): Unsubscribe {
  const cleanIds = Array.from(new Set(studentIds.filter(Boolean)));
  if (!isSupabaseConfigured || !schoolId || cleanIds.length === 0) {
    onData([]);
    return () => {};
  }
  const table = getSqlTableName(subcollection);
  const sqlCol = studentField === 'id' ? 'id' : studentField === 'targetId' ? 'target_id' : 'student_id';
  let active = true;

  const fetchScoped = async () => {
    let q = supabase.from(table).select('*').eq('school_id', schoolId).in(sqlCol, cleanIds);
    if (extraTypeStudent) {
      q = q.eq('attendance_type', 'student');
    }
    const { data, error } = await q;
    if (error) {
      console.warn(`Scoped read error (${table}):`, error.message);
      return;
    }
    if (active) {
      onData((data || []).map((r) => mapTenantRow<T>(r as Record<string, unknown>)));
    }
  };

  fetchScoped();

  const channel = supabase
    .channel(`scoped-${table}-${schoolId}-${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `school_id=eq.${schoolId}` },
      () => {
        fetchScoped();
      }
    )
    .subscribe();

  return () => {
    active = false;
    supabase.removeChannel(channel);
  };
}

export function subscribeScopedByClassIds<T>(
  schoolId: string,
  subcollection: string,
  classIds: string[],
  onData: (items: T[]) => void,
  options?: {
    studentIds?: string[];
    staffSelfId?: string;
    includeOpenMaterials?: boolean;
  }
): Unsubscribe {
  const cleanClassIds = Array.from(
    new Set(classIds.map((id) => String(id || '').replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  const cleanStudentIds = Array.from(
    new Set((options?.studentIds || []).map((id) => String(id || '').replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  const cleanStaffId = options?.staffSelfId ? String(options.staffSelfId).replace(/[^a-zA-Z0-9_-]/g, '') : '';

  if (
    !isSupabaseConfigured ||
    !schoolId ||
    (cleanClassIds.length === 0 && cleanStudentIds.length === 0 && !cleanStaffId)
  ) {
    onData([]);
    return () => {};
  }

  const table = getSqlTableName(subcollection);
  let active = true;

  const fetchScoped = async () => {
    const orClauses: string[] = [];
    if (cleanClassIds.length > 0) {
      orClauses.push(`data->>classId.in.(${cleanClassIds.join(',')})`);
    }
    if (options?.includeOpenMaterials && table === 'learning_materials') {
      orClauses.push('data->>classId.is.null');
      orClauses.push('data->>classId.eq.');
    }
    if (cleanStudentIds.length > 0) {
      if (table === 'marks' || table === 'invoices' || table === 'payments') {
        orClauses.push(`student_id.in.(${cleanStudentIds.join(',')})`);
      } else if (table === 'attendance') {
        orClauses.push(`target_id.in.(${cleanStudentIds.join(',')})`);
      } else if (table === 'students') {
        orClauses.push(`id.in.(${cleanStudentIds.join(',')})`);
      }
    }
    if (cleanStaffId) {
      if (table === 'attendance') {
        orClauses.push(`target_id.eq.${cleanStaffId}`);
      } else if (table === 'timetables') {
        orClauses.push(`data->>teacherId.eq.${cleanStaffId}`);
      }
    }

    if (orClauses.length === 0) {
      if (active) onData([]);
      return;
    }

    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('school_id', schoolId)
      .or(orClauses.join(','));

    if (error) {
      console.warn(`Scoped class read error (${table}):`, error.message);
      return;
    }
    if (active) {
      onData((data || []).map((r) => mapTenantRow<T>(r as Record<string, unknown>)));
    }
  };

  fetchScoped();

  const channel = supabase
    .channel(`scoped-cls-${table}-${schoolId}-${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `school_id=eq.${schoolId}` },
      () => {
        fetchScoped();
      }
    )
    .subscribe();

  return () => {
    active = false;
    supabase.removeChannel(channel);
  };
}

export function subscribeScopedEmployees<T>(
  schoolId: string,
  onData: (items: T[]) => void,
  options?: {
    stripCompensation?: boolean;
    selfEmployeeId?: string;
    selfEmail?: string;
  }
): Unsubscribe {
  if (!isSupabaseConfigured || !schoolId) {
    onData([]);
    return () => {};
  }
  let active = true;

  const sanitizeRow = (row: Record<string, unknown>): T => {
    const mapped = mapTenantRow<Record<string, unknown>>(row);
    if (options?.stripCompensation) {
      const {
        basicSalary: _basic,
        allowances: _allow,
        bankName: _bank,
        bankAccountNumber: _acct,
        ssnitNumber: _ssnit,
        ...safeFields
      } = mapped;
      return safeFields as unknown as T;
    }
    return mapped as unknown as T;
  };

  const fetchEmployees = async () => {
    let q = supabase.from('employees').select('*').eq('school_id', schoolId);
    const cleanSelfId = options?.selfEmployeeId ? String(options.selfEmployeeId).replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const cleanSelfEmail = options?.selfEmail ? String(options.selfEmail).trim().toLowerCase() : '';
    if (cleanSelfId && cleanSelfEmail) {
      q = q.or(`id.eq.${cleanSelfId},email.ilike.${cleanSelfEmail}`);
    } else if (cleanSelfId) {
      q = q.eq('id', cleanSelfId);
    } else if (cleanSelfEmail) {
      q = q.ilike('email', cleanSelfEmail);
    }

    const { data, error } = await q;
    if (error) {
      console.warn('Scoped employees read error:', error.message);
      return;
    }

    const mappedRows = (data || []).map((r) => sanitizeRow(r as Record<string, unknown>));

    if (options?.stripCompensation && !cleanSelfId && !cleanSelfEmail) {
      try {
        const { data: pubDir, error: rpcErr } = await supabase.rpc('list_staff_directory_public', {
          p_school_id: schoolId,
        });
        if (!rpcErr && Array.isArray(pubDir)) {
          const byId = new Map<string, T>();
          pubDir.forEach((entry: Record<string, unknown>) => {
            const eid = String(entry.id || '');
            if (!eid) return;
            byId.set(eid, {
              id: eid,
              schoolId: String(entry.school_id || schoolId),
              fullName: String(entry.full_name || ''),
              roleTitle: String(entry.role_title || ''),
              category: String(entry.category || 'Teaching') as 'Teaching' | 'Non-Teaching',
              email: entry.email ? String(entry.email) : '',
              status: String(entry.status || 'active') as 'active' | 'on_leave' | 'suspended',
            } as unknown as T);
          });
          // Merge the caller's own full non-compensation employee fields (e.g. assignedClassIds, employeeCode)
          mappedRows.forEach((row) => {
            const rid = String((row as unknown as { id?: string }).id || '');
            if (rid) byId.set(rid, row);
          });
          if (active) onData(Array.from(byId.values()));
          return;
        }
      } catch {
        // Pre-migration fallback uses mappedRows directly
      }
    }

    if (active) {
      onData(mappedRows);
    }
  };

  fetchEmployees();

  const channel = supabase
    .channel(`scoped-emp-${schoolId}-${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'employees', filter: `school_id=eq.${schoolId}` },
      () => {
        fetchEmployees();
      }
    )
    .subscribe();

  return () => {
    active = false;
    supabase.removeChannel(channel);
  };
}

export function subscribeParentComplaints<T>(
  schoolId: string,
  actorUid: string,
  canViewAllSchoolComplaints: boolean,
  onData: (items: T[]) => void
): Unsubscribe {
  if (!isSupabaseConfigured || !schoolId) {
    onData([]);
    return () => {};
  }
  let active = true;

  const fetchComplaints = async () => {
    let q = supabase.from('complaints').select('*').eq('school_id', schoolId);
    if (!canViewAllSchoolComplaints) {
      q = q.eq('submitted_by_uid', actorUid);
    }
    const { data, error } = await q;
    if (error) {
      console.warn('Complaints read error:', error.message);
      return;
    }
    if (active) {
      onData((data || []).map((r) => mapTenantRow<T>(r as Record<string, unknown>)));
    }
  };

  fetchComplaints();

  const channel = supabase
    .channel(`complaints-${schoolId}-${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'complaints', filter: `school_id=eq.${schoolId}` },
      () => {
        fetchComplaints();
      }
    )
    .subscribe();

  return () => {
    active = false;
    supabase.removeChannel(channel);
  };
}

export async function createTenantRecord<T extends Record<string, unknown>>(
  schoolId: string,
  subcollection: string,
  record: T,
  customId?: string
): Promise<string> {
  const id = customId || generateId(subcollection.slice(0, 3));
  const table = getSqlTableName(subcollection);
  const fullData = { ...record, id, schoolId };
  const row: Record<string, unknown> = {
    id,
    school_id: schoolId,
    data: fullData,
  };
  if (subcollection === 'students') row.student_id_code = String(record.studentIdCode || '');
  if (subcollection === 'guardians') {
    row.phone = String(record.phone || '');
    row.email = String(record.email || '');
  }
  if (subcollection === 'employees') row.email = String(record.email || '');
  if (subcollection === 'marks' || subcollection === 'invoices' || subcollection === 'payments') {
    row.student_id = String(record.studentId || '');
  }
  if (subcollection === 'payments') row.reference = String(record.reference || '');
  if (subcollection === 'attendance') {
    row.target_id = String(record.targetId || '');
    row.attendance_type = String(record.type || 'student');
  }
  if (subcollection === 'complaints') row.submitted_by_uid = String(record.submittedByUid || '');
  if (subcollection === 'chatMessages') row.sender_uid = String(record.senderUid || '');

  try {
    const { error } = await supabase.from(table).insert(row);
    if (error) throw error;
    return id;
  } catch (error) {
    handleSupabaseError(error, OperationType.CREATE, `${table}/${id}`);
  }
}

export async function updateTenantRecord(
  schoolId: string,
  subcollection: string,
  recordId: string,
  updates: Record<string, unknown>
) {
  const table = getSqlTableName(subcollection);
  try {
    const { data: existing, error: fetchErr } = await supabase
      .from(table)
      .select('data')
      .eq('id', recordId)
      .eq('school_id', schoolId)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    const prevData = (existing?.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, unknown>;
    const { createdAt: _c, id: _i, schoolId: _s, ...safeUpdates } = updates;
    const mergedData = { ...prevData, ...safeUpdates };

    const sqlUpdates: Record<string, unknown> = {
      data: mergedData,
      updated_at: new Date().toISOString(),
    };
    if (subcollection === 'students' && safeUpdates.studentIdCode !== undefined) {
      sqlUpdates.student_id_code = safeUpdates.studentIdCode;
    }
    if (subcollection === 'guardians') {
      if (safeUpdates.phone !== undefined) sqlUpdates.phone = safeUpdates.phone;
      if (safeUpdates.email !== undefined) sqlUpdates.email = safeUpdates.email;
    }
    if (subcollection === 'employees' && safeUpdates.email !== undefined) {
      sqlUpdates.email = safeUpdates.email;
    }
    if ((subcollection === 'marks' || subcollection === 'invoices' || subcollection === 'payments') && safeUpdates.studentId !== undefined) {
      sqlUpdates.student_id = safeUpdates.studentId;
    }

    const { error } = await supabase.from(table).update(sqlUpdates).eq('id', recordId).eq('school_id', schoolId);
    if (error) throw error;
  } catch (error) {
    handleSupabaseError(error, OperationType.UPDATE, `${table}/${recordId}`);
  }
}

export async function deleteTenantRecord(schoolId: string, subcollection: string, recordId: string) {
  const table = getSqlTableName(subcollection);
  try {
    const { error } = await supabase.from(table).delete().eq('id', recordId).eq('school_id', schoolId);
    if (error) throw error;
  } catch (error) {
    handleSupabaseError(error, OperationType.DELETE, `${table}/${recordId}`);
  }
}

export async function logAuditEvent(
  schoolId: string,
  userUid: string,
  userEmail: string,
  action: string,
  entity: string,
  recordId: string,
  summary: string
) {
  await createTenantRecord(schoolId, 'auditLogs', {
    userUid,
    userEmail,
    action,
    entity,
    recordId,
    summary,
  });
}

// ============================================================
// ATOMIC FEE BILLING, PAYMENTS & DOUBLE-ENTRY ACCOUNTING
// ============================================================

export async function createStudentInvoiceWithLedger(params: {
  schoolId: string;
  student: Student;
  academicYearId: string;
  termId: string;
  items: { label: string; amount: number }[];
  discount: number;
  scholarship: number;
  dueDate: string;
  actorUid: string;
  actorEmail: string;
}) {
  const subtotal = params.items.reduce((sum, i) => sum + Number(i.amount || 0), 0);
  const totalAmount = Math.max(0, subtotal - params.discount - params.scholarship);
  const invId = generateId('inv');
  const invoiceNumber = `INV-${Date.now().toString().slice(-6)}`;

  await createTenantRecord(
    params.schoolId,
    'invoices',
    {
      invoiceNumber,
      studentId: params.student.id,
      academicYearId: params.academicYearId,
      termId: params.termId,
      items: params.items,
      subtotal,
      discount: params.discount,
      scholarship: params.scholarship,
      totalAmount,
      paidAmount: 0,
      balance: totalAmount,
      status: totalAmount === 0 ? 'paid' : 'unpaid',
      dueDate: params.dueDate,
    },
    invId
  );

  if (totalAmount > 0) {
    await createTenantRecord(params.schoolId, 'journalEntries', {
      entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString().slice(0, 10),
      description: `Fee billing ${invoiceNumber} for ${params.student.firstName} ${params.student.lastName}`,
      reference: invoiceNumber,
      lines: [
        { accountCode: '1200', accountName: 'Accounts Receivable (Student Fees)', debit: totalAmount, credit: 0 },
        { accountCode: '4010', accountName: 'Tuition & Academic Fee Income', debit: 0, credit: totalAmount },
      ],
      createdBy: params.actorEmail,
    });
  }

  await logAuditEvent(
    params.schoolId,
    params.actorUid,
    params.actorEmail,
    'INVOICE_CREATED',
    'invoices',
    invId,
    `Issued ${invoiceNumber} (${totalAmount}) to ${params.student.studentIdCode}`
  );
  return invId;
}

export async function recordVerifiedFeePayment(params: {
  schoolId: string;
  invoice: Invoice;
  amount: number;
  method: PaymentRecord['method'];
  reference: string;
  providerReference?: string;
  checkoutUrl?: string;
  gatewayReason?: string;
  idempotencyKey: string;
  receivedBy: string;
  actorUid: string;
  actorEmail: string;
  verifiedStatus: 'verified' | 'pending';
}) {
  const { data: dupRows } = await supabase
    .from('payments')
    .select('id, data')
    .eq('school_id', params.schoolId);
  const hasDup = (dupRows || []).some(
    (r) => (r.data as Record<string, unknown> | undefined)?.idempotencyKey === params.idempotencyKey
  );
  if (hasDup) {
    throw new Error('Duplicate payment reference detected. Transaction blocked by idempotency guard.');
  }

  const { data: invRow } = await supabase
    .from('invoices')
    .select('data')
    .eq('id', params.invoice.id)
    .eq('school_id', params.schoolId)
    .maybeSingle();
  if (!invRow) throw new Error('Invoice not found.');
  const invData = (invRow.data || {}) as Invoice;

  const payId = generateId('pay');
  await createTenantRecord(
    params.schoolId,
    'payments',
    {
      reference: params.reference,
      idempotencyKey: params.idempotencyKey,
      invoiceId: params.invoice.id,
      studentId: params.invoice.studentId,
      amount: params.amount,
      method: params.method,
      status: params.verifiedStatus,
      receivedBy: params.receivedBy,
      paidAt: new Date().toISOString(),
      ...(params.providerReference ? { providerReference: params.providerReference } : {}),
      ...(params.checkoutUrl ? { checkoutUrl: params.checkoutUrl } : {}),
      ...(params.gatewayReason ? { gatewayReason: params.gatewayReason } : {}),
    },
    payId
  );

  if (params.verifiedStatus === 'verified') {
    const nextPaid = Number(invData.paidAmount || 0) + params.amount;
    const nextBalance = Number(invData.totalAmount || 0) - nextPaid;
    const nextStatus: Invoice['status'] = nextBalance < 0 ? 'overpaid' : nextBalance === 0 ? 'paid' : 'partial';

    await updateTenantRecord(params.schoolId, 'invoices', params.invoice.id, {
      paidAmount: nextPaid,
      balance: nextBalance,
      status: nextStatus,
    });

    const cashCode = params.method === 'Cash' ? '1010' : params.method === 'Bank Transfer' ? '1020' : '1030';
    const cashName =
      params.method === 'Cash'
        ? 'Cash on Hand'
        : params.method === 'Bank Transfer'
          ? 'School Bank Account'
          : 'Mobile Money Clearing (MoMo)';

    await createTenantRecord(params.schoolId, 'journalEntries', {
      entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString().slice(0, 10),
      description: `Fee payment ${params.reference} (${params.method})`,
      reference: params.reference,
      lines: [
        { accountCode: cashCode, accountName: cashName, debit: params.amount, credit: 0 },
        { accountCode: '1200', accountName: 'Accounts Receivable (Student Fees)', debit: 0, credit: params.amount },
      ],
      createdBy: params.actorEmail,
    });
  }

  await logAuditEvent(
    params.schoolId,
    params.actorUid,
    params.actorEmail,
    'PAYMENT_RECORDED',
    'payments',
    payId,
    `Recorded ${params.method} payment ${params.reference} (${params.amount}) [${params.verifiedStatus}]`
  );
  return payId;
}

export async function confirmOrUpdateGatewayPayment(params: {
  schoolId: string;
  payment: PaymentRecord;
  nextStatus: 'verified' | 'failed';
  gatewayReason?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<boolean> {
  if (params.payment.status === 'verified' || params.payment.status === 'reversed') {
    return false;
  }

  const { data: payRow } = await supabase
    .from('payments')
    .select('data')
    .eq('id', params.payment.id)
    .eq('school_id', params.schoolId)
    .maybeSingle();
  if (!payRow) throw new Error('Payment record not found.');
  const curPay = payRow.data as PaymentRecord;
  if (curPay.status === 'verified' || curPay.status === 'reversed') {
    return false;
  }

  await updateTenantRecord(params.schoolId, 'payments', params.payment.id, {
    status: params.nextStatus,
    ...(params.gatewayReason ? { gatewayReason: params.gatewayReason } : {}),
  });

  let settledNow = false;
  if (params.nextStatus === 'verified') {
    const { data: invRow } = await supabase
      .from('invoices')
      .select('data')
      .eq('id', params.payment.invoiceId)
      .eq('school_id', params.schoolId)
      .maybeSingle();
    if (invRow) {
      const invData = invRow.data as Invoice;
      const nextPaid = Number(invData.paidAmount || 0) + Number(params.payment.amount || 0);
      const nextBalance = Number(invData.totalAmount || 0) - nextPaid;
      const nextInvStatus: Invoice['status'] = nextBalance < 0 ? 'overpaid' : nextBalance === 0 ? 'paid' : 'partial';

      await updateTenantRecord(params.schoolId, 'invoices', params.payment.invoiceId, {
        paidAmount: nextPaid,
        balance: nextBalance,
        status: nextInvStatus,
      });
      settledNow = true;
    }
  }

  if (settledNow) {
    const cashCode = params.payment.method === 'Cash' ? '1010' : params.payment.method === 'Bank Transfer' ? '1020' : '1030';
    const cashName =
      params.payment.method === 'Cash'
        ? 'Cash on Hand'
        : params.payment.method === 'Bank Transfer'
          ? 'School Bank Account'
          : 'Mobile Money Clearing (MoMo)';

    await createTenantRecord(params.schoolId, 'journalEntries', {
      entryNumber: `JRN-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString().slice(0, 10),
      description: `Verified gateway payment ${params.payment.reference} (${params.payment.method})`,
      reference: params.payment.reference,
      lines: [
        { accountCode: cashCode, accountName: cashName, debit: params.payment.amount, credit: 0 },
        { accountCode: '1200', accountName: 'Accounts Receivable (Student Fees)', debit: 0, credit: params.payment.amount },
      ],
      createdBy: params.actorEmail,
    });
  }

  await logAuditEvent(
    params.schoolId,
    params.actorUid,
    params.actorEmail,
    params.nextStatus === 'verified' ? 'PAYMENT_VERIFIED' : 'PAYMENT_FAILED',
    'payments',
    params.payment.id,
    `Gateway check for ${params.payment.reference}: ${params.nextStatus}${params.gatewayReason ? ` (${params.gatewayReason})` : ''}`
  );
  return settledNow;
}

export async function reverseFeePayment(params: {
  schoolId: string;
  payment: PaymentRecord;
  reason: string;
  actorUid: string;
  actorEmail: string;
}) {
  if (params.payment.status === 'reversed') {
    throw new Error('Payment has already been reversed.');
  }

  await updateTenantRecord(params.schoolId, 'payments', params.payment.id, {
    status: 'reversed',
    reversedReason: params.reason,
    reversedBy: params.actorEmail,
  });

  if (params.payment.status === 'verified') {
    const { data: invRow } = await supabase
      .from('invoices')
      .select('data')
      .eq('id', params.payment.invoiceId)
      .eq('school_id', params.schoolId)
      .maybeSingle();
    if (invRow) {
      const inv = invRow.data as Invoice;
      const nextPaid = Math.max(0, Number(inv.paidAmount || 0) - params.payment.amount);
      const nextBalance = Number(inv.totalAmount || 0) - nextPaid;
      const nextStatus: Invoice['status'] = nextPaid === 0 ? 'unpaid' : nextBalance <= 0 ? 'paid' : 'partial';
      await updateTenantRecord(params.schoolId, 'invoices', params.payment.invoiceId, {
        paidAmount: nextPaid,
        balance: nextBalance,
        status: nextStatus,
      });
    }

    await createTenantRecord(params.schoolId, 'journalEntries', {
      entryNumber: `REV-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString().slice(0, 10),
      description: `Reversal of payment ${params.payment.reference}: ${params.reason}`,
      reference: params.payment.reference,
      lines: [
        { accountCode: '1200', accountName: 'Accounts Receivable (Student Fees)', debit: params.payment.amount, credit: 0 },
        { accountCode: '1020', accountName: 'School Bank Account', debit: 0, credit: params.payment.amount },
      ],
      createdBy: params.actorEmail,
    });
  }

  await logAuditEvent(
    params.schoolId,
    params.actorUid,
    params.actorEmail,
    'PAYMENT_REVERSED',
    'payments',
    params.payment.id,
    `Reversed payment ${params.payment.reference} (${params.payment.amount}): ${params.reason}`
  );
}

// ============================================================
// SUPPORT TICKETS & TEST SANDBOX SEEDER
// ============================================================

export async function listSupportTickets(schoolId?: string): Promise<SupportTicket[]> {
  try {
    let q = supabase.from('support_tickets').select('*').order('created_at', { ascending: false });
    if (schoolId) q = q.eq('school_id', schoolId);
    const { data, error } = await q;
    if (error) throw error;
    return (data || []).map((r) => ({
      ...((r.data || {}) as SupportTicket),
      id: String(r.id),
      schoolId: String(r.school_id),
      createdByUid: String(r.created_by_uid),
      status: (r.status || 'open') as SupportTicket['status'],
      createdAt: toIsoString(r.created_at),
    }));
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, 'support_tickets');
  }
}

export async function createSupportTicket(params: {
  schoolId: string;
  schoolName: string;
  subject: string;
  message: string;
  priority: 'low' | 'medium' | 'high';
  createdByUid: string;
  createdByEmail: string;
}) {
  const id = generateId('tkt');
  try {
    const { error } = await supabase.from('support_tickets').insert({
      id,
      school_id: params.schoolId,
      created_by_uid: params.createdByUid,
      status: 'open',
      data: {
        id,
        schoolId: params.schoolId,
        schoolName: params.schoolName,
        subject: params.subject,
        message: params.message,
        priority: params.priority,
        status: 'open',
        createdByUid: params.createdByUid,
        createdByEmail: params.createdByEmail,
      },
    });
    if (error) throw error;
  } catch (error) {
    handleSupabaseError(error, OperationType.CREATE, `support_tickets/${id}`);
  }
}

export async function updateSupportTicketStatus(ticketId: string, status: SupportTicket['status']) {
  try {
    const { data: existing } = await supabase.from('support_tickets').select('data').eq('id', ticketId).maybeSingle();
    const { error } = await supabase
      .from('support_tickets')
      .update({
        status,
        data: { ...((existing?.data as Record<string, unknown>) || {}), status },
      })
      .eq('id', ticketId);
    if (error) throw error;
  } catch (error) {
    handleSupabaseError(error, OperationType.UPDATE, `support_tickets/${ticketId}`);
  }
}

export async function populateSampleTenantRecords(
  school: School,
  classes: ClassRoom[],
  subjects: Subject[],
  actorUid: string,
  actorEmail: string
) {
  const classA = classes[0];
  const classB = classes[1] || classes[0];
  if (!classA) {
    throw new Error('Create at least one class first.');
  }

  let effectiveSubjects = [...subjects];
  if (effectiveSubjects.length === 0) {
    const defaults = [
      { code: 'ENG101', name: 'English Language', department: 'Languages', isCore: true },
      { code: 'MTH101', name: 'Core Mathematics', department: 'Mathematics', isCore: true },
      { code: 'SCI101', name: 'Integrated Science', department: 'Sciences', isCore: true },
    ];
    effectiveSubjects = await Promise.all(
      defaults.map(async (d) => {
        const sid = await createTenantRecord(school.id, 'subjects', d);
        return { id: sid, schoolId: school.id, ...d };
      })
    );
  }

  const stu1Id = generateId('stu');
  const stu2Id = generateId('stu');
  const stu3Id = generateId('stu');

  const sampleStudents: Omit<Student, 'createdAt'>[] = [
    {
      id: stu1Id,
      schoolId: school.id,
      studentIdCode: `${school.schoolCode}-001`,
      firstName: 'Kwame',
      lastName: 'Mensah',
      dateOfBirth: '2011-05-14',
      gender: 'Male',
      nationality: 'Ghanaian',
      address: 'Plot 14, East Legon, Accra',
      admissionDate: '2025-09-04',
      classId: classA.id,
      classArm: classA.arms[0] || 'A',
      boardingStatus: 'Day',
      studentCategory: 'Regular',
      status: 'active',
      guardianName: 'Mr. Kofi Mensah',
      guardianPhone: '0244123456',
      guardianEmail: 'kofi.mensah@example.com',
      guardianRelationship: 'Father',
      emergencyContactName: 'Mrs. Abena Mensah',
      emergencyContactPhone: '0208987654',
      medicalNotes: 'No known allergies',
      academicHistory: [{ academicYear: '2025/2026', className: classA.name, outcome: 'Promoted' }],
    },
    {
      id: stu2Id,
      schoolId: school.id,
      studentIdCode: `${school.schoolCode}-002`,
      firstName: 'Ama',
      lastName: 'Osei-Bonsu',
      dateOfBirth: '2011-08-22',
      gender: 'Female',
      nationality: 'Ghanaian',
      address: 'Ringway Estates, Osu',
      admissionDate: '2025-09-04',
      classId: classA.id,
      classArm: classA.arms[0] || 'A',
      boardingStatus: 'Boarding',
      studentCategory: 'Regular',
      status: 'active',
      guardianName: 'Dr. Akosua Osei',
      guardianPhone: '0249554433',
      guardianEmail: 'akosua.osei@example.com',
      guardianRelationship: 'Mother',
      emergencyContactName: 'Dr. Akosua Osei',
      emergencyContactPhone: '0249554433',
      medicalNotes: 'Asthma inhaler kept with House Matron',
      academicHistory: [{ academicYear: '2025/2026', className: classA.name, outcome: 'Promoted' }],
    },
    {
      id: stu3Id,
      schoolId: school.id,
      studentIdCode: `${school.schoolCode}-003`,
      firstName: 'Yaw',
      lastName: 'Boateng',
      dateOfBirth: '2010-11-03',
      gender: 'Male',
      nationality: 'Ghanaian',
      address: 'Ahodwo, Kumasi',
      admissionDate: '2025-09-05',
      classId: classB.id,
      classArm: classB.arms[0] || 'A',
      boardingStatus: 'Day',
      studentCategory: 'Scholarship',
      status: 'active',
      guardianName: 'Mrs. Grace Boateng',
      guardianPhone: '0277112233',
      guardianRelationship: 'Mother',
      emergencyContactName: 'Mrs. Grace Boateng',
      emergencyContactPhone: '0277112233',
      academicHistory: [{ academicYear: '2025/2026', className: classB.name, outcome: 'Active' }],
    },
  ];

  await Promise.all(
    sampleStudents.map((s) => createTenantRecord(school.id, 'students', s as Record<string, unknown>, s.id))
  );

  await createTenantRecord(school.id, 'guardians', {
    fullName: 'Mr. Kofi Mensah',
    relationship: 'Father',
    phone: '0244123456',
    email: 'kofi.mensah@example.com',
    address: 'Plot 14, East Legon, Accra',
    occupation: 'Civil Engineer',
    studentIds: [stu1Id],
  });

  const emp1Id = await createTenantRecord(school.id, 'employees', {
    employeeCode: `${school.schoolCode}-STF-01`,
    fullName: 'Mr. Samuel Owusu',
    email: 's.owusu@school.edu.gh',
    phone: '0243001122',
    category: 'Teaching',
    roleTitle: 'Senior Mathematics Teacher',
    department: 'Mathematics',
    qualification: 'B.Ed Mathematics',
    contractType: 'Full-Time',
    hireDate: '2023-01-15',
    basicSalary: 3200,
    allowances: 450,
    deductions: 380,
    paymentMethod: 'Bank Transfer',
    accountDetails: 'GCB Bank · 101100239481',
    subjectIds: [effectiveSubjects[0].id],
    assignedClassIds: [classA.id],
    status: 'active',
    leaveBalanceDays: 18,
    lastAppraisalScore: 91,
  });

  await updateTenantRecord(school.id, 'classes', classA.id, { classTeacherId: emp1Id });
  await updateTenantRecord(school.id, 'subjects', effectiveSubjects[0].id, {
    teacherId: emp1Id,
    classIds: [classA.id, ...(classB.id !== classA.id ? [classB.id] : [])],
  });

  await createTenantRecord(school.id, 'employees', {
    employeeCode: `${school.schoolCode}-STF-02`,
    fullName: 'Ms. Belinda Darko',
    email: 'b.darko@school.edu.gh',
    phone: '0554889900',
    category: 'Non-Teaching',
    roleTitle: 'School Bursar',
    department: 'Finance & Accounts',
    qualification: 'BSc Accounting (ICA Part II)',
    contractType: 'Full-Time',
    hireDate: '2024-02-01',
    basicSalary: 2900,
    allowances: 400,
    deductions: 320,
    paymentMethod: 'MTN MoMo',
    accountDetails: 'MTN MoMo · 0554889900',
    subjectIds: [],
    status: 'active',
    leaveBalanceDays: 21,
    lastAppraisalScore: 94,
  });

  const examId = await createTenantRecord(school.id, 'exams', {
    academicYearId: school.activeAcademicYearId || '',
    termId: school.activeTermId || '',
    title: 'End of Term Examination',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    status: 'published',
    showPosition: true,
  });

  for (const [sIdx, sid] of [stu1Id, stu2Id].entries()) {
    for (const [jIdx, subj] of effectiveSubjects.slice(0, 3).entries()) {
      const total = 74 + sIdx * 6 - jIdx * 4;
      const compScores: Record<string, number> = {};
      school.assessmentComponents.forEach((c) => {
        compScores[c.id] = Number(((total * c.weight) / 100).toFixed(1));
      });
      const { grade, remark } = computeGrade(total, school.gradingScale);
      await createTenantRecord(school.id, 'marks', {
        examId,
        studentId: sid,
        classId: classA.id,
        subjectId: subj.id,
        componentScores: compScores,
        totalScore: total,
        grade,
        remark,
        submittedBy: actorEmail,
        approvedBy: school.headteacherName,
      });
    }
  }

  await createTenantRecord(school.id, 'notifications', {
    category: 'System',
    title: 'School Workspace Initialized',
    body: `Sample records created for ${school.name}. All modules are secured by Supabase RLS.`,
    read: false,
  });

  const invId = await createStudentInvoiceWithLedger({
    schoolId: school.id,
    student: { ...sampleStudents[0], createdAt: new Date().toISOString() },
    academicYearId: school.activeAcademicYearId || '',
    termId: school.activeTermId || '',
    items: [
      { label: 'Term Tuition Fee', amount: 1850 },
      { label: 'ICT & Laboratory Levy', amount: 250 },
      { label: 'PTA Levy', amount: 100 },
    ],
    discount: 0,
    scholarship: 0,
    dueDate: new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10),
    actorUid,
    actorEmail,
  });

  await recordVerifiedFeePayment({
    schoolId: school.id,
    invoice: {
      id: invId,
      schoolId: school.id,
      invoiceNumber: 'INV-INIT',
      studentId: stu1Id,
      academicYearId: school.activeAcademicYearId || '',
      termId: school.activeTermId || '',
      items: [],
      subtotal: 2200,
      discount: 0,
      scholarship: 0,
      totalAmount: 2200,
      paidAmount: 0,
      balance: 2200,
      status: 'unpaid',
      dueDate: new Date().toISOString().slice(0, 10),
      createdAt: new Date().toISOString(),
    },
    amount: 1200,
    method: 'MTN Mobile Money',
    reference: `MOMO-${Date.now().toString().slice(-6)}`,
    idempotencyKey: generateId('idem'),
    receivedBy: actorEmail,
    actorUid,
    actorEmail,
    verifiedStatus: 'verified',
  });
}

// ============================================================
// PLATFORM SUPER ADMIN: USERS, LEADS, APPLICATIONS & MIGRATION
// ============================================================

export async function listAllUsersForAdmin(): Promise<UserProfile[]> {
  try {
    const { data, error } = await supabase
      .from('users_profile')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => mapUserProfileRow(r as Record<string, unknown>));
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, 'users_profile');
  }
}

export async function updateUserStatusByAdmin(
  uid: string,
  status: 'active' | 'pending' | 'suspended'
): Promise<void> {
  const res = await authenticatedFetch('/api/admin/users/status', {
    method: 'POST',
    body: JSON.stringify({ uid, status }),
  });
  const payload = await parseJsonResponse(res) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to update user status.');
  }
}

export async function submitPatronageLead(params: {
  schoolName: string;
  schoolType: SchoolType;
  contactName: string;
  contactRole?: string;
  email: string;
  phone: string;
  country?: string;
  town?: string;
  estimatedStudents: number;
  preferredPlan: SubscriptionPlanId;
  billingCycle: 'monthly' | 'quarterly' | 'annual';
  requestedModules: ModuleKey[];
  estimatedQuoteGhs?: number;
  notes?: string;
  submittedByUid?: string;
}): Promise<PatronageLead> {
  const id = generateId('lead');
  const nowIso = new Date().toISOString();
  const fullData: PatronageLead = {
    id,
    schoolName: params.schoolName.trim(),
    schoolType: params.schoolType,
    contactName: params.contactName.trim(),
    contactRole: params.contactRole?.trim() || '',
    email: params.email.trim(),
    phone: params.phone.trim(),
    country: params.country?.trim() || 'Ghana',
    town: params.town?.trim() || '',
    estimatedStudents: Number(params.estimatedStudents) || 0,
    preferredPlan: params.preferredPlan,
    billingCycle: params.billingCycle,
    requestedModules: params.requestedModules,
    estimatedQuoteGhs: params.estimatedQuoteGhs ?? 0,
    notes: params.notes?.trim() || '',
    status: 'new',
    submittedByUid: params.submittedByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  try {
    const { error } = await supabase.from('patronage_leads').insert({
      id,
      school_name: fullData.schoolName,
      email: fullData.email,
      status: 'new',
      data: fullData,
    });
    if (error) throw error;
    return fullData;
  } catch (error) {
    handleSupabaseError(error, OperationType.CREATE, `patronage_leads/${id}`);
  }
}

export async function listPatronageLeadsForAdmin(): Promise<PatronageLead[]> {
  try {
    const { data, error } = await supabase
      .from('patronage_leads')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => ({
      ...((r.data || {}) as PatronageLead),
      id: String(r.id),
      status: (r.status || 'new') as PatronageLead['status'],
      createdAt: toIsoString(r.created_at),
      updatedAt: toIsoString(r.updated_at),
    }));
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, 'patronage_leads');
  }
}

export async function updatePatronageLeadStatus(
  leadId: string,
  status: PatronageLead['status']
): Promise<void> {
  try {
    const { data: existing } = await supabase.from('patronage_leads').select('data').eq('id', leadId).maybeSingle();
    const { error } = await supabase
      .from('patronage_leads')
      .update({
        status,
        data: { ...((existing?.data as Record<string, unknown>) || {}), status },
        updated_at: new Date().toISOString(),
      })
      .eq('id', leadId);
    if (error) throw error;
  } catch (error) {
    handleSupabaseError(error, OperationType.UPDATE, `patronage_leads/${leadId}`);
  }
}

export async function recordPlatformActivity(params: {
  actorUid?: string;
  actorEmail?: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  schoolId?: string;
}) {
  const id = generateId('act');
  try {
    await supabase.from('platform_activities').insert({
      id,
      actor_uid: params.actorUid || 'public',
      actor_email: params.actorEmail || 'public',
      action: params.action,
      target_type: params.targetType,
      target_id: params.targetId,
      summary: params.summary.slice(0, 400),
    });
  } catch (err) {
    console.warn('Activity log skipped:', err);
  }
}

export async function listPlatformActivities(maxRows = 25): Promise<PlatformActivity[]> {
  try {
    const { data, error } = await supabase
      .from('platform_activities')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(maxRows);
    if (error) throw error;
    return (data || []).map((r) => ({
      id: String(r.id),
      actorUid: String(r.actor_uid),
      actorEmail: String(r.actor_email),
      action: String(r.action),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      summary: String(r.summary),
      createdAt: toIsoString(r.created_at),
    }));
  } catch {
    return [];
  }
}

export async function submitSchoolApplication(params: {
  schoolName: string;
  logoUrl?: string;
  schoolType: SchoolType;
  registrationNumber?: string;
  country?: string;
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
}): Promise<{
  application: SchoolApplication;
  smsResult: { status: SmsLog['status']; error?: string };
  ownerEmailResult: { status: 'sent' | 'skipped' | 'failed'; detail: string };
}> {
  if (!params.termsAccepted) {
    throw new Error('You must accept the EDUGAP Terms and Conditions to submit an application.');
  }

  const res = await authenticatedFetch('/api/applications/submit', {
    method: 'POST',
    body: JSON.stringify({
      schoolName: params.schoolName.trim(),
      logoUrl: params.logoUrl || '',
      schoolType: params.schoolType,
      registrationNumber: params.registrationNumber?.trim() || '',
      country: params.country?.trim() || 'Ghana',
      region: params.region.trim(),
      district: params.district.trim(),
      town: params.town.trim(),
      address: params.address.trim(),
      officialEmail: params.officialEmail.trim().toLowerCase(),
      phone: params.phone.trim(),
      headteacherName: params.headteacherName.trim(),
      proposedAdminName: params.proposedAdminName.trim(),
      proposedAdminEmail: params.proposedAdminEmail.trim().toLowerCase(),
      proposedAdminPhone: params.proposedAdminPhone.trim(),
      studentCount: Math.max(0, Number(params.studentCount) || 0),
      staffCount: Math.max(0, Number(params.staffCount) || 0),
      additionalInfo: params.additionalInfo?.trim() || '',
      termsAccepted: true,
    }),
  });

  const payload = (await parseJsonResponse(res)) as {
    application?: SchoolApplication;
    smsResult?: { status: SmsLog['status']; error?: string };
    ownerEmailResult?: { status: 'sent' | 'skipped' | 'failed'; detail: string };
    error?: string;
  };

  if (!res.ok || !payload.application) {
    throw new Error(payload.error || 'Unable to submit school application.');
  }

  return {
    application: payload.application,
    smsResult: payload.smsResult || { status: 'failed', error: 'SMS status unavailable.' },
    ownerEmailResult: payload.ownerEmailResult || { status: 'skipped', detail: 'Owner email status unavailable.' },
  };
}

export async function checkSchoolApplicationStatus(
  rawReference: string
): Promise<ApplicationPublicStatus | null> {
  const ref = rawReference.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!ref) return null;
  try {
    const { data, error } = await supabase
      .from('application_statuses')
      .select('*')
      .eq('reference_number', ref)
      .maybeSingle();
    if (error || !data) return null;
    return {
      id: String(data.id),
      referenceNumber: String(data.reference_number),
      schoolName: String(data.school_name),
      status: data.status as ApplicationPublicStatus['status'],
      statusNote: data.review_notes
        ? String(data.review_notes)
        : data.rejection_reason
          ? String(data.rejection_reason)
          : undefined,
      submittedAt: toIsoString(data.submitted_at),
      updatedAt: toIsoString(data.updated_at),
    };
  } catch {
    return null;
  }
}

export async function listSchoolApplicationsForAdmin(): Promise<SchoolApplication[]> {
  try {
    const { data, error } = await supabase
      .from('school_applications')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => ({
      ...((r.data || {}) as SchoolApplication),
      id: String(r.id),
      referenceNumber: String(r.reference_number),
      status: r.status as SchoolApplication['status'],
      approvedSchoolId: r.approved_school_id ? String(r.approved_school_id) : undefined,
      activationInviteId: r.activation_invite_id ? String(r.activation_invite_id) : undefined,
      createdAt: toIsoString(r.created_at),
      updatedAt: toIsoString(r.updated_at),
    }));
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, 'school_applications');
  }
}

export async function approveSchoolApplication(params: {
  application: SchoolApplication;
  actorUid: string;
  actorEmail: string;
  origin?: string;
}): Promise<{
  school: School;
  inviteId: string;
  targetPhone?: string;
  portalSlug?: string;
  activationUrl: string;
  activationCode: string;
  temporaryPassword?: string;
  accountStatus?: ProvisionAccountStatus;
  smsResult: { status: SmsLog['status']; detail?: string; error?: string; sandbox?: boolean };
  emailStatus?: 'sent' | 'skipped' | 'failed';
  emailDetail?: string;
}> {
  const res = await authenticatedFetch('/api/admin/applications/approve', {
    method: 'POST',
    body: JSON.stringify({ applicationId: params.application.id }),
  });
  const payload = await parseJsonResponse(res) as {
    school?: School;
    inviteId?: string;
    targetPhone?: string;
    portalSlug?: string;
    activationCode?: string;
    activationLink?: string;
    temporaryPassword?: string;
    accountStatus?: ProvisionAccountStatus;
    smsStatus?: SmsLog['status'];
    smsDetail?: string;
    smsSandbox?: boolean;
    emailStatus?: 'sent' | 'skipped' | 'failed';
    emailDetail?: string;
    error?: string;
  };
  if (!res.ok || !payload.school || !payload.inviteId) {
    throw new Error(payload.error || 'Failed to approve school application.');
  }
  const smsStatus = payload.smsStatus || 'requires_credentials';
  return {
    school: payload.school,
    inviteId: payload.inviteId,
    targetPhone: payload.targetPhone,
    portalSlug: payload.portalSlug,
    activationUrl: payload.activationLink || '',
    activationCode: payload.activationCode || '',
    temporaryPassword: payload.temporaryPassword,
    accountStatus: payload.accountStatus,
    smsResult: {
      status: smsStatus,
      detail: payload.smsDetail,
      sandbox: payload.smsSandbox,
      error: smsStatus !== 'delivered' ? payload.smsDetail : undefined,
    },
    emailStatus: payload.emailStatus,
    emailDetail: payload.emailDetail,
  };
}

export interface PublicSchoolPortalMeta {
  id: string;
  name: string;
  schoolCode: string;
  portalSlug: string;
  logoUrl?: string;
  logoVersion?: string;
  hasCustomPwaIcons?: boolean;
  schoolType?: string;
  country?: string;
  region?: string;
  town?: string;
  primaryColor?: string;
  approved: boolean;
  subscriptionStatus?: SubscriptionStatus;
  subscriptionExpired?: boolean;
  expiredAt?: string;
}

export async function getPublicSchoolPortalMeta(slug: string): Promise<PublicSchoolPortalMeta | null> {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  const res = await fetch(buildApiUrl(`/api/public/school-portal/${encodeURIComponent(clean)}`));
  if (res.status === 404) return null;
  const payload = await parseJsonResponse(res, '/api/public/school-portal') as PublicSchoolPortalMeta & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || 'Unable to load school portal details.');
  }
  return payload;
}

export async function updateSchoolApplicationStatus(params: {
  application: SchoolApplication;
  status: 'Under Review' | 'Rejected' | 'Suspended';
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ smsResult?: { status: SmsLog['status']; error?: string } }> {
  const res = await authenticatedFetch('/api/admin/applications/status', {
    method: 'POST',
    body: JSON.stringify({
      applicationId: params.application.id,
      status: params.status,
      reviewNotes: params.status === 'Under Review' ? params.reason : undefined,
      rejectionReason: params.status === 'Rejected' ? params.reason : undefined,
    }),
  });
  const payload = await parseJsonResponse(res) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to update application status.');
  }

  let smsResult: { status: SmsLog['status']; error?: string } | undefined;
  const targetPhone = params.application.proposedAdminPhone || params.application.phone;
  if (targetPhone && params.reason.trim()) {
    const msg =
      params.status === 'Rejected'
        ? `EDUGAP (${params.application.referenceNumber}): Your application for ${params.application.schoolName} was declined. Reason: ${params.reason.trim()}`
        : `EDUGAP (${params.application.referenceNumber}): Review update for ${params.application.schoolName}: ${params.reason.trim()}`;
    smsResult = await sendPlatformSmsNotification({ senderId: 'EDUGAP', recipients: [targetPhone], message: msg });
  }
  return { smsResult };
}

export async function suspendOrReactivateSchool(params: {
  school: School;
  suspend: boolean;
  reason?: string;
  extendDays?: number;
  actorUid: string;
  actorEmail: string;
}): Promise<{ subscriptionExpiresAt?: string }> {
  const res = await authenticatedFetch('/api/admin/schools/status', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: params.school.id,
      schoolName: params.school.name,
      subscriptionStatus: params.suspend ? 'suspended' : 'active',
      reason: params.reason || '',
      ...(typeof params.extendDays === 'number' ? { extendDays: params.extendDays } : {}),
    }),
  });
  const payload = (await parseJsonResponse(res)) as {
    ok?: boolean;
    subscriptionExpiresAt?: string;
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to update school workspace status.');
  }
  return { subscriptionExpiresAt: payload.subscriptionExpiresAt };
}

export async function deleteSchoolByAdmin(params: {
  schoolId: string;
  confirmText: string;
  deleteExclusiveUsers?: boolean;
}): Promise<{
  deletedSchoolId: string;
  deletedSchoolName: string;
  deletedUsersCount?: number;
  deletedApplicationsCount?: number;
}> {
  const res = await authenticatedFetch(
    `/api/admin/schools/${encodeURIComponent(params.schoolId)}`,
    {
      method: 'DELETE',
      body: JSON.stringify({
        confirmText: params.confirmText,
        deleteExclusiveUsers: params.deleteExclusiveUsers !== false,
      }),
    }
  );
  const payload = (await parseJsonResponse(res)) as {
    ok?: boolean;
    deletedSchoolId?: string;
    deletedSchoolName?: string;
    deletedUsersCount?: number;
    deletedApplicationsCount?: number;
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to delete school.');
  }
  return {
    deletedSchoolId: payload.deletedSchoolId || params.schoolId,
    deletedSchoolName: payload.deletedSchoolName || '',
    deletedUsersCount: payload.deletedUsersCount || 0,
    deletedApplicationsCount: payload.deletedApplicationsCount || 0,
  };
}

export async function deleteSchoolApplicationByAdmin(params: {
  applicationId: string;
  confirmText: string;
  deleteLinkedSchool?: boolean;
  deleteExclusiveUsers?: boolean;
}): Promise<{
  deletedApplicationId: string;
  deletedSchoolName: string;
  deletedReferenceNumber: string;
  deletedLinkedSchoolId?: string | null;
  deletedUsersCount?: number;
}> {
  const res = await authenticatedFetch(
    `/api/admin/applications/${encodeURIComponent(params.applicationId)}`,
    {
      method: 'DELETE',
      body: JSON.stringify({
        confirmText: params.confirmText,
        deleteLinkedSchool: Boolean(params.deleteLinkedSchool),
        deleteExclusiveUsers: params.deleteExclusiveUsers !== false,
      }),
    }
  );
  const payload = (await parseJsonResponse(res)) as {
    ok?: boolean;
    deletedApplicationId?: string;
    deletedSchoolName?: string;
    deletedReferenceNumber?: string;
    deletedLinkedSchoolId?: string | null;
    deletedUsersCount?: number;
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to delete school registration request.');
  }
  return {
    deletedApplicationId: payload.deletedApplicationId || params.applicationId,
    deletedSchoolName: payload.deletedSchoolName || '',
    deletedReferenceNumber: payload.deletedReferenceNumber || '',
    deletedLinkedSchoolId: payload.deletedLinkedSchoolId ?? null,
    deletedUsersCount: payload.deletedUsersCount || 0,
  };
}

export async function deleteUserByAdmin(params: {
  uid: string;
  email?: string;
}): Promise<{ deletedUid: string; deletedEmail: string; deletedAuthUser: boolean }> {
  const res = await authenticatedFetch(`/api/admin/users/${encodeURIComponent(params.uid)}`, {
    method: 'DELETE',
    body: JSON.stringify({ email: params.email || '' }),
  });
  const payload = (await parseJsonResponse(res)) as {
    ok?: boolean;
    deletedUid?: string;
    deletedEmail?: string;
    deletedAuthUser?: boolean;
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to permanently delete user.');
  }
  return {
    deletedUid: payload.deletedUid || params.uid,
    deletedEmail: payload.deletedEmail || params.email || '',
    deletedAuthUser: Boolean(payload.deletedAuthUser),
  };
}

export async function deletePlatformLeadViaApi(leadId: string): Promise<void> {
  const res = await authenticatedFetch(`/api/admin/leads/${encodeURIComponent(leadId)}`, {
    method: 'DELETE',
  });
  const payload = (await parseJsonResponse(res)) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to delete patronage inquiry.');
  }
}

export async function deletePlatformTicketViaApi(ticketId: string): Promise<void> {
  const res = await authenticatedFetch(`/api/admin/tickets/${encodeURIComponent(ticketId)}`, {
    method: 'DELETE',
  });
  const payload = (await parseJsonResponse(res)) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to delete support ticket.');
  }
}

export async function deletePlatformActivityViaApi(activityId: string): Promise<void> {
  const res = await authenticatedFetch(`/api/admin/activities/${encodeURIComponent(activityId)}`, {
    method: 'DELETE',
  });
  const payload = (await parseJsonResponse(res)) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to delete activity log entry.');
  }
}

export async function clearPlatformActivitiesViaApi(): Promise<void> {
  const res = await authenticatedFetch('/api/admin/activities', {
    method: 'DELETE',
  });
  const payload = (await parseJsonResponse(res)) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to clear activity logs.');
  }
}

export async function fetchPlatformAggregateCounts(_schools: School[]): Promise<{
  totalAdmins: number;
  totalStaff: number;
  totalStudents: number;
  totalParents: number;
}> {
  try {
    const res = await authenticatedFetch('/api/admin/counts', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const payload = await parseJsonResponse(res) as {
      totalAdmins?: number;
      totalStaff?: number;
      totalStudents?: number;
      totalParents?: number;
    };
    if (!res.ok) return { totalAdmins: 0, totalStaff: 0, totalStudents: 0, totalParents: 0 };
    return {
      totalAdmins: payload.totalAdmins || 0,
      totalStaff: payload.totalStaff || 0,
      totalStudents: payload.totalStudents || 0,
      totalParents: payload.totalParents || 0,
    };
  } catch {
    return { totalAdmins: 0, totalStaff: 0, totalStudents: 0, totalParents: 0 };
  }
}

export async function importMigratedSnapshot(snapshot: Record<string, unknown>): Promise<{
  schoolsImported: number;
  usersProvisioned: number;
  tenantRecordsImported: number;
  warnings: string[];
}> {
  const res = await authenticatedFetch('/api/admin/migrate-import', {
    method: 'POST',
    body: JSON.stringify(snapshot),
  });
  const payload = await parseJsonResponse(res) as {
    ok?: boolean;
    stats?: { schoolsImported: number; usersProvisioned: number; tenantRecordsImported: number; warnings: string[] };
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.stats) {
    throw new Error(payload.error || 'Snapshot import failed.');
  }
  return payload.stats;
}

// ============================================================
// STAFF RECRUITMENT JOIN LINKS & ADMIN APPROVAL QUEUE
// ============================================================

export async function createStaffRegistrationLink(params: {
  school: School;
  defaultRole?: PortalInvite['role'];
  expiresInDays: number;
  singleUse: boolean;
  maxUses?: number | null;
  requiredFields: string[];
  createdByUid: string;
  actorEmail: string;
}): Promise<{ invite: PortalInvite; joinUrl: string }> {
  const res = await createPortalInvite({
    school: params.school,
    role: params.defaultRole || 'Teacher',
    targetName: params.singleUse ? 'Single-Use Staff Recruitment Link' : 'Open Staff Registration Link',
    createdByUid: params.createdByUid,
    sendSms: false,
    expiresInDays: params.expiresInDays,
    inviteType: 'staff_join_link',
    maxUses: params.singleUse ? 1 : (params.maxUses ?? null),
    requiredFields: params.requiredFields,
  });

  await logAuditEvent(
    params.school.id,
    params.createdByUid,
    params.actorEmail,
    'STAFF_JOIN_LINK_CREATED',
    'portalInvites',
    res.invite.id,
    `Created ${params.singleUse ? 'single-use' : 'multi-use'} staff join link (${res.invite.id})`
  );

  return { invite: res.invite, joinUrl: res.signupUrl };
}

export async function getPublicInviteMeta(rawToken: string): Promise<PublicInviteMeta | null> {
  const token = rawToken.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!token) return null;
  try {
    const res = await fetch(buildApiUrl(`/api/public/invite/${encodeURIComponent(token)}`));
    if (!res.ok) return null;
    return await parseJsonResponse(res) as PublicInviteMeta;
  } catch {
    return null;
  }
}

export async function submitStaffRegistrationApplication(params: {
  meta: PublicInviteMeta;
  applicantUid: string;
  form: {
    fullName: string;
    gender: 'Male' | 'Female';
    dateOfBirth?: string;
    phone: string;
    email: string;
    address?: string;
    staffIdCode?: string;
    staffCategory: 'Teaching' | 'Non-Teaching';
    employmentCategory?: 'Teaching' | 'Non-Teaching';
    department?: string;
    departmentOrSubject?: string;
    position?: string;
    qualification?: string;
    requestedRole?: PortalInvite['role'];
    photoUrl?: string;
  };
}): Promise<StaffApplication> {
  const res = await authenticatedFetch('/api/staff/apply', {
    method: 'POST',
    body: JSON.stringify({
      token: params.meta.id,
      ...params.form,
    }),
  });
  const payload = await parseJsonResponse(res) as { application?: StaffApplication; error?: string };
  if (!res.ok || !payload.application) {
    throw new Error(payload.error || 'Failed to submit staff application.');
  }
  return payload.application;
}

export async function listStaffApplications(schoolId: string): Promise<StaffApplication[]> {
  try {
    const { data, error } = await supabase
      .from('staff_applications')
      .select('*')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => {
      const extra = (r.data || {}) as Partial<StaffApplication> & { staffCategory?: 'Teaching' | 'Non-Teaching'; departmentOrSubject?: string; requestedRole?: string };
      return {
        ...(extra as StaffApplication),
        id: String(r.id),
        schoolId: String(r.school_id),
        inviteId: String(r.invite_id),
        applicantUid: String(r.applicant_uid),
        email: String(r.email),
        fullName: String(r.full_name),
        phone: String(r.phone),
        gender: (extra.gender || 'Male') as 'Male' | 'Female',
        employmentCategory: extra.employmentCategory || extra.staffCategory || 'Teaching',
        department: extra.department || extra.departmentOrSubject || 'Academics',
        position: extra.position || extra.requestedRole || 'Teacher',
        status: (r.status || 'pending') as StaffApplication['status'],
        approvedRole: r.assigned_role ? String(r.assigned_role) : extra.approvedRole,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : undefined,
        createdAt: toIsoString(r.created_at),
        updatedAt: toIsoString(r.updated_at),
      };
    });
  } catch (error) {
    handleSupabaseError(error, OperationType.LIST, `staff_applications/${schoolId}`);
  }
}

export async function approveStaffApplication(params: {
  school: School;
  application: StaffApplication;
  assignedRole: PortalInvite['role'];
  existingEmployeeCount: number;
  actorUid: string;
  actorEmail: string;
}): Promise<{
  employeeId: string;
  inviteId?: string;
  portalLink?: string;
  payslipLink?: string;
  noPortalLogin?: boolean;
  smsResult: { status: SmsLog['status']; error?: string };
  emailResult?: { status: 'sent' | 'skipped' | 'failed'; error?: string };
}> {
  const res = await authenticatedFetch('/api/staff/review', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: params.school.id,
      applicationId: params.application.id,
      action: 'approve',
      assignedRole: params.assignedRole,
    }),
  });
  const payload = await parseJsonResponse(res) as {
    employeeId?: string;
    inviteId?: string;
    portalLink?: string;
    payslipLink?: string;
    noPortalLogin?: boolean;
    sms?: { status: SmsLog['status']; detail?: string };
    email?: { status: 'sent' | 'skipped' | 'failed'; detail?: string };
    error?: string;
  };
  if (!res.ok || !payload.employeeId) {
    throw new Error(payload.error || 'Failed to approve staff application.');
  }
  return {
    employeeId: payload.employeeId,
    inviteId: payload.inviteId,
    portalLink: payload.portalLink,
    payslipLink: payload.payslipLink,
    noPortalLogin: Boolean(payload.noPortalLogin),
    smsResult: {
      status: payload.sms?.status || 'requires_credentials',
      error: payload.sms?.detail,
    },
    emailResult: payload.email
      ? {
          status: payload.email.status,
          error: payload.email.detail,
        }
      : undefined,
  };
}

export async function rejectStaffApplication(params: {
  school: School;
  application: StaffApplication;
  reason: string;
  actorUid: string;
  actorEmail: string;
}) {
  const res = await authenticatedFetch('/api/staff/review', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: params.school.id,
      applicationId: params.application.id,
      action: 'reject',
      rejectionReason: params.reason,
    }),
  });
  const payload = await parseJsonResponse(res) as { rejected?: boolean; error?: string };
  if (!res.ok || !payload.rejected) {
    throw new Error(payload.error || 'Failed to reject staff application.');
  }
}

export async function updateSchoolStaffAccess(params: {
  schoolId: string;
  memberUid: string;
  employeeId?: string;
  status?: 'active' | 'suspended';
  role?: string;
  actorUid: string;
  actorEmail: string;
}) {
  const res = await authenticatedFetch('/api/staff/access', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: params.schoolId,
      memberUid: params.memberUid,
      role: params.role,
      status: params.status,
      action: 'update',
    }),
  });
  const payload = await parseJsonResponse(res) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to update staff portal access.');
  }
}

export async function sendMemberPasswordResetEmail(schoolId: string, memberUid: string): Promise<string> {
  const res = await authenticatedFetch('/api/staff/access', {
    method: 'POST',
    body: JSON.stringify({
      schoolId,
      memberUid,
      action: 'reset_password',
    }),
  });
  const payload = await parseJsonResponse(res) as { ok?: boolean; message?: string; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to dispatch password reset email.');
  }
  return payload.message || 'Password reset email sent.';
}

// ============================================================
// PLATFORM GATEWAY SECRETS, PER-SCHOOL SMS QUOTA & FEE GATEWAYS
// ============================================================

export async function getPlatformGatewaySettings(): Promise<PlatformGatewaySettingsStatus> {
  const res = await authenticatedFetch('/api/admin/gateway-settings');
  const payload = await parseJsonResponse(res) as PlatformGatewaySettingsStatus & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || 'Failed to load platform gateway settings.');
  }
  return payload;
}

export async function savePlatformGatewaySettings(payload: {
  arkeselApiKey?: string;
  arkeselSandbox?: boolean;
  arkeselDefaultSenderId?: string;
  paystackPublicKey?: string;
  paystackSecretKey?: string;
  hubtelClientId?: string;
  hubtelClientSecret?: string;
  hubtelPosId?: string;
  mtnMomoSubKey?: string;
  mtnMomoApiUser?: string;
  mtnMomoApiKey?: string;
  mtnMomoEnvironment?: 'sandbox' | 'live';
  clearFields?: string[];
}): Promise<PlatformGatewaySettingsStatus> {
  const res = await authenticatedFetch('/api/admin/gateway-settings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse(res) as { ok?: boolean; status?: PlatformGatewaySettingsStatus; error?: string };
  if (!res.ok || !data.status) {
    throw new Error(data.error || 'Failed to save platform gateway credentials.');
  }
  return data.status;
}

export async function updateSchoolSmsQuota(
  schoolId: string,
  params: { smsLimit: number; smsCredits?: number }
): Promise<{ smsLimit: number; smsCredits: number; smsEnabled: boolean; smsArkeselActive: boolean }> {
  const res = await authenticatedFetch(`/api/admin/schools/${encodeURIComponent(schoolId)}/sms-quota`, {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = await parseJsonResponse(res) as {
    ok?: boolean;
    smsLimit?: number;
    smsCredits?: number;
    smsEnabled?: boolean;
    smsArkeselActive?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to update school SMS quota.');
  }
  const lim = Number(data.smsLimit ?? params.smsLimit);
  const cred = Number(data.smsCredits ?? params.smsCredits ?? 0);
  return {
    smsLimit: lim,
    smsCredits: cred,
    smsEnabled: data.smsEnabled ?? (lim > 0 && cred > 0),
    smsArkeselActive: data.smsArkeselActive ?? (lim > 0 && cred > 0),
  };
}

export async function listAdminSenderIdRequests(): Promise<AdminSenderIdRequest[]> {
  const res = await authenticatedFetch('/api/admin/sender-id-requests');
  const data = await parseJsonResponse(res) as {
    ok?: boolean;
    requests?: AdminSenderIdRequest[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to load Sender ID requests.');
  }
  return Array.isArray(data.requests) ? data.requests : [];
}

export async function fetchAdminSenderIdAuthDoc(schoolId: string): Promise<{
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
}> {
  const res = await authenticatedFetch(
    `/api/admin/sender-id-requests/${encodeURIComponent(schoolId)}/auth-doc`
  );
  const data = await parseJsonResponse(res) as {
    ok?: boolean;
    name?: string;
    mimeType?: string;
    size?: number;
    dataUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.dataUrl) {
    throw new Error(data.error || 'Unable to load Letter of Authorization.');
  }
  return {
    name: data.name || 'authorization-letter',
    mimeType: data.mimeType || 'application/octet-stream',
    size: Number(data.size || 0),
    dataUrl: data.dataUrl,
  };
}

export async function decideAdminSenderIdRequest(
  schoolId: string,
  params: { action: 'approve' | 'reject' | 'sync_arkesel'; reason?: string; senderId?: string }
): Promise<{
  ok: boolean;
  status?: string;
  senderId?: string;
  message?: string;
  senderSync?: SenderSyncResponse;
}> {
  const res = await authenticatedFetch(
    `/api/admin/sender-id-requests/${encodeURIComponent(schoolId)}/decision`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  const data = await parseJsonResponse(res) as {
    ok?: boolean;
    status?: string;
    senderId?: string;
    message?: string;
    senderSync?: SenderSyncResponse;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to update Sender ID decision.');
  }
  return {
    ok: true,
    status: data.status,
    senderId: data.senderId,
    message: data.message,
    senderSync: data.senderSync,
  };
}

export async function getSchoolPaymentSettings(
  schoolId: string
): Promise<SchoolPaymentGatewayStatus & { isSchoolAdmin: boolean }> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/payment-settings`);
  const data = await parseJsonResponse(res) as SchoolPaymentGatewayStatus & { isSchoolAdmin: boolean; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load school payment settings.');
  }
  return data;
}

export async function saveSchoolPaymentSettings(
  schoolId: string,
  payload: {
    paystackPublicKey?: string;
    paystackSecretKey?: string;
    hubtelClientId?: string;
    hubtelClientSecret?: string;
    hubtelPosId?: string;
    mtnMomoSubKey?: string;
    mtnMomoApiUser?: string;
    mtnMomoApiKey?: string;
    mtnMomoEnvironment?: 'sandbox' | 'live';
    momoMerchantCode?: string;
    clearFields?: string[];
  }
): Promise<SchoolPaymentGatewayStatus> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/payment-settings`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse(res) as { ok?: boolean; status?: SchoolPaymentGatewayStatus; error?: string };
  if (!res.ok || !data.status) {
    throw new Error(data.error || 'Failed to save school payment credentials.');
  }
  return data.status;
}

export async function testSchoolPaymentSettings(
  schoolId: string,
  gateway: 'paystack' | 'hubtel' | 'mtnMomo'
): Promise<{ ok: boolean; configured: boolean; message: string }> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/payment-settings/test`, {
    method: 'POST',
    body: JSON.stringify({ gateway }),
  });
  const data = await parseJsonResponse(res) as { ok?: boolean; configured?: boolean; message?: string; error?: string };
  return {
    ok: Boolean(data.ok),
    configured: Boolean(data.configured),
    message: data.message || data.error || `Check returned HTTP ${res.status}`,
  };
}

export async function getSmsTopUpPackages(): Promise<{
  packages: SmsTopUpPackage[];
  perSmsGhs: number;
  creditRatePercent: number;
  gateways: { paystack: boolean; hubtel: boolean; mtnMomo: boolean };
}> {
  const res = await fetch(buildApiUrl('/api/sms/topup/packages'));
  const data = await parseJsonResponse(res) as {
    packages?: SmsTopUpPackage[];
    perSmsGhs?: number;
    creditRatePercent?: number;
    gateways?: { paystack: boolean; hubtel: boolean; mtnMomo: boolean };
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to fetch SMS top-up packages.');
  }
  return {
    packages: data.packages && data.packages.length > 0 ? data.packages : DEFAULT_SMS_TOPUP_PACKAGES,
    perSmsGhs: Number(data.perSmsGhs ?? 0.08),
    creditRatePercent: Number(data.creditRatePercent ?? 85),
    gateways: data.gateways || { paystack: false, hubtel: false, mtnMomo: false },
  };
}

export async function initiateSmsTopUp(params: {
  schoolId: string;
  packageId: string;
  method: 'Paystack' | 'MTN Mobile Money' | 'Hubtel';
  phone?: string;
  email?: string;
}): Promise<{
  topupId: string;
  package: SmsTopUpPackage;
  reference: string;
  providerReference: string;
  checkoutUrl?: string;
  sandboxMode?: boolean;
  method: string;
  creditRatePercent: number;
  creditsPurchased: number;
  creditsToCredit: number;
  platformRetainedUnits: number;
}> {
  const res = await authenticatedFetch('/api/sms/topup/initiate', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = await parseJsonResponse(res) as {
    topupId?: string;
    package?: SmsTopUpPackage;
    reference?: string;
    providerReference?: string;
    checkoutUrl?: string;
    sandboxMode?: boolean;
    method?: string;
    creditRatePercent?: number;
    creditsPurchased?: number;
    creditsToCredit?: number;
    platformRetainedUnits?: number;
    error?: string;
  };
  if (!res.ok || !data.reference || !data.package) {
    throw new Error(data.error || 'Unable to initiate SMS package top-up.');
  }
  const purchased = Number(data.creditsPurchased ?? data.package.credits);
  const credited = Number(data.creditsToCredit ?? Math.floor(purchased * 0.85));
  return {
    topupId: data.topupId || data.reference,
    package: data.package,
    reference: data.reference,
    providerReference: data.providerReference || data.reference,
    checkoutUrl: data.checkoutUrl,
    sandboxMode: data.sandboxMode,
    method: data.method || params.method,
    creditRatePercent: Number(data.creditRatePercent ?? 85),
    creditsPurchased: purchased,
    creditsToCredit: credited,
    platformRetainedUnits: Number(data.platformRetainedUnits ?? Math.max(0, purchased - credited)),
  };
}

export async function verifySmsTopUp(params: {
  schoolId: string;
  reference: string;
}): Promise<{
  verified: boolean;
  transactionStatus: 'verified' | 'pending' | 'failed';
  creditsPurchased?: number;
  creditsAdded?: number;
  platformRetainedUnits?: number;
  creditRatePercent?: number;
  smsCredits?: number;
  smsLimit?: number;
  smsEnabled?: boolean;
  smsArkeselActive?: boolean;
  gatewayMessage?: string;
}> {
  const res = await authenticatedFetch('/api/sms/topup/verify', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = await parseJsonResponse(res) as {
    verified?: boolean;
    transactionStatus?: 'verified' | 'pending' | 'failed';
    creditsPurchased?: number;
    creditsAdded?: number;
    platformRetainedUnits?: number;
    creditRatePercent?: number;
    smsCredits?: number;
    smsLimit?: number;
    smsEnabled?: boolean;
    smsArkeselActive?: boolean;
    gatewayMessage?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || data.gatewayMessage || 'SMS top-up verification failed.');
  }
  return {
    verified: Boolean(data.verified),
    transactionStatus: data.transactionStatus || (data.verified ? 'verified' : 'pending'),
    creditsPurchased: data.creditsPurchased,
    creditsAdded: data.creditsAdded,
    platformRetainedUnits: data.platformRetainedUnits,
    creditRatePercent: data.creditRatePercent,
    smsCredits: data.smsCredits,
    smsLimit: data.smsLimit,
    smsEnabled: data.smsEnabled,
    smsArkeselActive: data.smsArkeselActive,
    gatewayMessage: data.gatewayMessage,
  };
}

export async function getSmsTopUpHistory(schoolId: string): Promise<SmsTopUpRecord[]> {
  const res = await authenticatedFetch(`/api/sms/topup/history?schoolId=${encodeURIComponent(schoolId)}`);
  const data = await parseJsonResponse(res) as { topups?: SmsTopUpRecord[]; error?: string };
  if (!res.ok) return [];
  return data.topups || [];
}

export async function fetchParentWardContext(
  schoolId: string,
  previewStudentIds?: string[]
): Promise<ParentWardContextPayload> {
  const params = new URLSearchParams({ schoolId });
  if (previewStudentIds && previewStudentIds.length > 0) {
    params.set('studentIds', previewStudentIds.join(','));
  }
  const res = await authenticatedFetch(`/api/parent/ward-context?${params.toString()}`);
  const data = await parseJsonResponse(res) as Partial<ParentWardContextPayload> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load parent ward context.');
  }
  return {
    wardTeachers: Array.isArray(data.wardTeachers) ? data.wardTeachers : [],
    wardWelfare: Array.isArray(data.wardWelfare) ? data.wardWelfare : [],
    libraryBooks: Array.isArray(data.libraryBooks) ? data.libraryBooks : [],
    wardBookIssues: Array.isArray(data.wardBookIssues) ? data.wardBookIssues : [],
    wardTransport: Array.isArray(data.wardTransport) ? data.wardTransport : [],
    wardBoarding: Array.isArray(data.wardBoarding) ? data.wardBoarding : [],
    feeStructures: Array.isArray(data.feeStructures) ? data.feeStructures : [],
  };
}

export async function fetchTeacherMessages(
  schoolId: string,
  teacherId?: string
): Promise<ParentComplaint[]> {
  const params = new URLSearchParams({ schoolId });
  if (teacherId) params.set('teacherId', teacherId);
  const res = await authenticatedFetch(`/api/teacher/messages?${params.toString()}`);
  const data = await parseJsonResponse(res) as { messages?: ParentComplaint[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load teacher messages.');
  }
  return Array.isArray(data.messages) ? data.messages : [];
}

export async function replyTeacherMessage(payload: {
  schoolId: string;
  messageId: string;
  reply: string;
  status: ParentComplaint['status'];
}): Promise<ParentComplaint | null> {
  const res = await authenticatedFetch('/api/teacher/messages/reply', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse(res) as { message?: ParentComplaint; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to send teacher reply.');
  }
  return data.message || null;
}

export async function updateStudentSelfProfile(payload: {
  schoolId: string;
  studentId: string;
  photoUrl?: string;
  address?: string;
  phone?: string;
  email?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  guardianPhone?: string;
  guardianEmail?: string;
  medicalNotes?: string;
}): Promise<Student> {
  const res = await authenticatedFetch('/api/student/profile', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; student?: Student; error?: string };
  if (!res.ok || !data.student) {
    throw new Error(data.error || `Failed to update student profile (HTTP ${res.status}).`);
  }
  return data.student;
}

export async function saveSchoolReopeningSettings(
  schoolId: string,
  payload: {
    reopeningDate?: string;
    reopeningRegistrationDeadline?: string;
    reopeningTermLabel?: string;
    reopeningRegistrationEnabled?: boolean;
  }
): Promise<School | undefined> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/reopening-settings`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; school?: School; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to save reopening settings (HTTP ${res.status}).`);
  }
  return data.school;
}

export async function resetSchoolReopeningRegistrations(
  schoolId: string,
  scope: 'all' | 'student',
  studentId?: string
): Promise<{ clearedCount: number }> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/reopening-reset`, {
    method: 'POST',
    body: JSON.stringify({ scope, ...(studentId ? { studentId } : {}) }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; clearedCount?: number; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to reset reopening registrations (HTTP ${res.status}).`);
  }
  return { clearedCount: Number(data.clearedCount ?? 0) };
}

export async function registerStudentForReopening(payload: {
  schoolId: string;
  studentId: string;
  boardingStatus?: 'Day' | 'Boarding';
  arrivalDate?: string;
  guardianConfirmed?: boolean;
  note?: string;
}): Promise<Student> {
  const res = await authenticatedFetch('/api/student/reopening-register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; student?: Student; error?: string };
  if (!res.ok || !data.student) {
    throw new Error(data.error || `Failed to confirm school reopening registration (HTTP ${res.status}).`);
  }
  return data.student;
}

export async function uploadTeacherMaterialFile(payload: {
  schoolId: string;
  classId?: string;
  file: File;
}): Promise<{
  attachmentUrl: string;
  attachmentName: string;
  attachmentMime: string;
  attachmentSizeBytes: number;
}> {
  const maxBytes = 6 * 1024 * 1024;
  if (payload.file.size <= 0 || payload.file.size > maxBytes) {
    throw new Error('File must be between 1 byte and 6 MB. Compress large files or attach a link.');
  }

  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Could not read the selected file from your device.'));
    reader.readAsDataURL(payload.file);
  });

  if (!base64Data) {
    throw new Error('Selected file could not be encoded for upload.');
  }

  const res = await authenticatedFetch('/api/teacher/materials/upload', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: payload.schoolId,
      classId: payload.classId,
      fileName: payload.file.name,
      mimeType: payload.file.type,
      base64Data,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentMime?: string;
    attachmentSizeBytes?: number;
    error?: string;
  };
  if (!res.ok || !data.attachmentUrl) {
    throw new Error(data.error || `File upload failed (HTTP ${res.status}).`);
  }
  return {
    attachmentUrl: data.attachmentUrl,
    attachmentName: data.attachmentName || payload.file.name,
    attachmentMime: data.attachmentMime || payload.file.type || 'application/octet-stream',
    attachmentSizeBytes: Number(data.attachmentSizeBytes ?? payload.file.size),
  };
}

export async function publishTeacherMaterial(payload: {
  schoolId: string;
  title: string;
  subjectId?: string;
  classId: string;
  type: LearningMaterial['type'];
  description?: string;
  resourceUrl?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSizeBytes?: number;
  dueDate?: string;
  maxScore?: number;
  slides?: ClassroomSlide[];
  platform?: LearningMaterial['platform'];
  meetingUrl?: string;
  roomCode?: string;
  scheduledDate?: string;
  scheduledTime?: string;
  durationMinutes?: number;
  isVacationClass?: boolean;
  quizQuestions?: LearningMaterial['quizQuestions'];
  createdBy?: string;
}): Promise<LearningMaterial> {
  const res = await authenticatedFetch('/api/teacher/materials', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    material?: LearningMaterial;
    error?: string;
  };
  if (!res.ok || !data.material) {
    throw new Error(data.error || `Failed to publish class material (HTTP ${res.status}).`);
  }
  return data.material;
}

export async function saveTeacherBoardLesson(payload: {
  schoolId: string;
  materialId: string;
  slides: ClassroomSlide[];
  summaryNotes?: string;
}): Promise<LearningMaterial> {
  const res = await authenticatedFetch(
    `/api/teacher/materials/${encodeURIComponent(payload.materialId)}/save-board`,
    {
      method: 'POST',
      body: JSON.stringify({
        schoolId: payload.schoolId,
        slides: payload.slides,
        summaryNotes: payload.summaryNotes,
      }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    material?: LearningMaterial;
    error?: string;
  };
  if (!res.ok || !data.material) {
    throw new Error(data.error || `Failed to save teaching board lesson (HTTP ${res.status}).`);
  }
  return data.material;
}

export async function uploadStudentAssignmentFile(payload: {
  schoolId: string;
  studentId: string;
  file: File;
}): Promise<{
  attachmentUrl: string;
  attachmentName: string;
  attachmentMime: string;
  attachmentSizeBytes: number;
}> {
  const maxBytes = 6 * 1024 * 1024;
  if (payload.file.size <= 0 || payload.file.size > maxBytes) {
    throw new Error('File must be between 1 byte and 6 MB.');
  }

  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Could not read the selected file from your device.'));
    reader.readAsDataURL(payload.file);
  });

  if (!base64Data) {
    throw new Error('Selected file could not be encoded for upload.');
  }

  const res = await authenticatedFetch('/api/student/assignments/upload', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: payload.schoolId,
      studentId: payload.studentId,
      fileName: payload.file.name,
      mimeType: payload.file.type,
      base64Data,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentMime?: string;
    attachmentSizeBytes?: number;
    error?: string;
  };
  if (!res.ok || !data.attachmentUrl) {
    throw new Error(data.error || `File upload failed (HTTP ${res.status}).`);
  }
  return {
    attachmentUrl: data.attachmentUrl,
    attachmentName: data.attachmentName || payload.file.name,
    attachmentMime: data.attachmentMime || payload.file.type || 'application/octet-stream',
    attachmentSizeBytes: Number(data.attachmentSizeBytes ?? payload.file.size),
  };
}

export async function submitStudentAssignment(payload: {
  schoolId: string;
  materialId: string;
  studentId: string;
  answerText: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSizeBytes?: number;
}): Promise<{ submission: AssignmentSubmission; material: LearningMaterial }> {
  const res = await authenticatedFetch(
    `/api/student/assignments/${encodeURIComponent(payload.materialId)}/submit`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    submission?: AssignmentSubmission;
    material?: LearningMaterial;
    error?: string;
  };
  if (!res.ok || !data.submission || !data.material) {
    throw new Error(data.error || `Failed to submit assignment (HTTP ${res.status}).`);
  }
  return { submission: data.submission, material: data.material };
}

export async function gradeStudentAssignment(payload: {
  schoolId: string;
  materialId: string;
  studentId: string;
  score: number;
  feedback?: string;
}): Promise<{ submission: AssignmentSubmission; material: LearningMaterial }> {
  const res = await authenticatedFetch(
    `/api/teacher/assignments/${encodeURIComponent(payload.materialId)}/grade`,
    {
      method: 'POST',
      body: JSON.stringify({
        schoolId: payload.schoolId,
        studentId: payload.studentId,
        score: payload.score,
        feedback: payload.feedback,
      }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    submission?: AssignmentSubmission;
    material?: LearningMaterial;
    error?: string;
  };
  if (!res.ok || !data.submission || !data.material) {
    throw new Error(data.error || `Failed to save score (HTTP ${res.status}).`);
  }
  return { submission: data.submission, material: data.material };
}

export async function deleteTeacherMaterial(schoolId: string, materialId: string): Promise<void> {
  const res = await authenticatedFetch(
    `/api/teacher/materials/${encodeURIComponent(materialId)}?schoolId=${encodeURIComponent(schoolId)}`,
    { method: 'DELETE' }
  );
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to delete class material (HTTP ${res.status}).`);
  }
}

export async function fetchStaffSelfPayslips(
  schoolId: string,
  employeeId?: string
): Promise<{ employee: Employee | null; payslips: StaffPayslipRecord[] }> {
  const params = new URLSearchParams({ schoolId });
  if (employeeId) params.set('employeeId', employeeId);
  const res = await authenticatedFetch(`/api/staff/payslips?${params.toString()}`);
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    employee?: Employee | null;
    payslips?: StaffPayslipRecord[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to load payslips (HTTP ${res.status}).`);
  }
  return {
    employee: data.employee ?? null,
    payslips: Array.isArray(data.payslips) ? data.payslips : [],
  };
}

export interface PublicPayslipResponse {
  school: Partial<School> & { id: string; name: string; schoolCode: string; currency: string };
  employee: Partial<Employee> & { id: string; fullName: string; roleTitle: string; category: 'Teaching' | 'Non-Teaching' };
  payslips: StaffPayslipRecord[];
}

export async function fetchPublicPayslipByToken(token: string): Promise<PublicPayslipResponse> {
  const cleanToken = encodeURIComponent(token.trim());
  const res = await fetch(buildApiUrl(`/api/public/payslip/${cleanToken}`));
  const payload = (await res.json().catch(() => ({}))) as Partial<PublicPayslipResponse> & { error?: string };
  if (!res.ok || !payload.school || !payload.employee) {
    throw new Error(payload.error || 'Could not open this payslip link.');
  }
  return {
    school: payload.school,
    employee: payload.employee,
    payslips: Array.isArray(payload.payslips) ? payload.payslips : [],
  };
}

export async function generateEmployeePayslipLink(params: {
  schoolId: string;
  employeeId: string;
  sendSms?: boolean;
  rotate?: boolean;
  month?: string;
}): Promise<{
  payslipUrl: string;
  rotated: boolean;
  sms?: { status: string; detail?: string };
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(params.schoolId)}/employees/${encodeURIComponent(params.employeeId)}/payslip-link`,
    {
      method: 'POST',
      body: JSON.stringify({
        sendSms: Boolean(params.sendSms),
        rotate: Boolean(params.rotate),
        month: params.month || '',
      }),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    payslipUrl?: string;
    rotated?: boolean;
    sms?: { status: string; detail?: string };
    error?: string;
  };
  if (!res.ok || !payload.payslipUrl) {
    throw new Error(payload.error || 'Unable to generate payslip link.');
  }
  return {
    payslipUrl: payload.payslipUrl,
    rotated: Boolean(payload.rotated),
    sms: payload.sms,
  };
}

export async function sendPayrollRunPayslipSms(params: {
  schoolId: string;
  runId: string;
  includeAll?: boolean;
}): Promise<{
  month: string;
  sentCount: number;
  skippedCount: number;
  failedCount: number;
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(params.schoolId)}/payroll-runs/${encodeURIComponent(params.runId)}/send-payslip-sms`,
    {
      method: 'POST',
      body: JSON.stringify({ includeAll: Boolean(params.includeAll) }),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    month?: string;
    sentCount?: number;
    skippedCount?: number;
    failedCount?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || 'Unable to send payslip SMS links.');
  }
  return {
    month: String(payload.month || ''),
    sentCount: Number(payload.sentCount || 0),
    skippedCount: Number(payload.skippedCount || 0),
    failedCount: Number(payload.failedCount || 0),
  };
}

export async function submitLockedClassAttendance(
  schoolId: string,
  params: {
    classId: string;
    date: string;
    session: 'Morning' | 'Afternoon' | 'Full Day';
    records: Array<{
      studentId: string;
      status: AttendanceRecord['status'];
      reason?: string;
    }>;
  }
): Promise<{
  submittedAt: string;
  submittedByName: string;
  count: number;
  records: AttendanceRecord[];
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/attendance/submit`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    submittedAt?: string;
    submittedByName?: string;
    count?: number;
    records?: AttendanceRecord[];
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Unable to submit attendance register (HTTP ${res.status}).`);
  }
  return {
    submittedAt: String(payload.submittedAt || new Date().toISOString()),
    submittedByName: String(payload.submittedByName || 'Teacher'),
    count: Number(payload.count || 0),
    records: Array.isArray(payload.records) ? payload.records : [],
  };
}

export interface ChatDirectoryParticipant {
  id: string;
  name: string;
  role: string;
  email: string;
  department: string;
  isAdmin: boolean;
}

export async function fetchChatDirectory(schoolId: string): Promise<{
  selfId: string;
  participants: ChatDirectoryParticipant[];
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/chat/directory`
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    selfId?: string;
    participants?: ChatDirectoryParticipant[];
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Unable to load staff chat directory (HTTP ${res.status}).`);
  }
  return {
    selfId: String(payload.selfId || ''),
    participants: Array.isArray(payload.participants) ? payload.participants : [],
  };
}

export async function fetchScopedChatMessages(schoolId: string): Promise<{
  selfId: string;
  messages: ChatMessage[];
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/chat/messages`
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    selfId?: string;
    messages?: ChatMessage[];
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Unable to load messages (HTTP ${res.status}).`);
  }
  return {
    selfId: String(payload.selfId || ''),
    messages: Array.isArray(payload.messages) ? payload.messages : [],
  };
}

export async function sendScopedChatMessage(
  schoolId: string,
  params: {
    channelType: 'group' | 'direct';
    channelId?: string;
    channelName?: string;
    senderParticipantId?: string;
    recipientParticipantId?: string;
    text: string;
  }
): Promise<ChatMessage> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/chat/send`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: ChatMessage;
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.message) {
    throw new Error(payload.error || `Unable to send message (HTTP ${res.status}).`);
  }
  return payload.message;
}

export async function deleteScopedChatMessage(
  schoolId: string,
  messageId: string
): Promise<void> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/chat/messages/${encodeURIComponent(messageId)}`,
    { method: 'DELETE' }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Unable to delete message (HTTP ${res.status}).`);
  }
}

export async function fetchStudentEditRequests(schoolId: string): Promise<StudentEditRequest[]> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/student-edit-requests`
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    requests?: StudentEditRequest[];
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Unable to load student edit requests (HTTP ${res.status}).`);
  }
  return Array.isArray(payload.requests) ? payload.requests : [];
}

export async function submitStudentEditRequest(
  schoolId: string,
  params: {
    studentId: string;
    proposedChanges: Partial<Pick<Student, StudentEditableFieldKey>>;
    reason: string;
  }
): Promise<StudentEditRequest> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/student-edit-requests`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    request?: StudentEditRequest;
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.request) {
    throw new Error(payload.error || `Unable to submit edit request (HTTP ${res.status}).`);
  }
  return payload.request;
}

export async function reviewStudentEditRequest(
  schoolId: string,
  requestId: string,
  decision: 'approve' | 'reject',
  reviewNote?: string
): Promise<{ request: StudentEditRequest; updatedStudent?: Student }> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/student-edit-requests/${encodeURIComponent(requestId)}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ decision, reviewNote }),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    request?: StudentEditRequest;
    updatedStudent?: Student;
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.request) {
    throw new Error(payload.error || `Unable to review edit request (HTTP ${res.status}).`);
  }
  return { request: payload.request, updatedStudent: payload.updatedStudent };
}

export async function fetchWeeklyLessonPlans(schoolId: string): Promise<WeeklyLessonPlan[]> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/lesson-plans`
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    plans?: WeeklyLessonPlan[];
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Unable to load weekly lesson plans (HTTP ${res.status}).`);
  }
  return Array.isArray(payload.plans) ? payload.plans : [];
}

export async function submitWeeklyLessonPlan(
  schoolId: string,
  params: {
    planId?: string;
    classId: string;
    subjectId?: string;
    subjectName?: string;
    weekLabel: string;
    weekStartDate: string;
    weekEndDate?: string;
    topic: string;
    objectives: string;
    activities: string;
    resources?: string;
    attachmentUrl?: string;
    attachmentName?: string;
  }
): Promise<WeeklyLessonPlan> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/lesson-plans`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    plan?: WeeklyLessonPlan;
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.plan) {
    throw new Error(payload.error || `Unable to submit lesson plan (HTTP ${res.status}).`);
  }
  return payload.plan;
}

export async function reviewWeeklyLessonPlan(
  schoolId: string,
  planId: string,
  status: 'approved' | 'needs_revision',
  headmasterComment?: string
): Promise<WeeklyLessonPlan> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/lesson-plans/${encodeURIComponent(planId)}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ status, headmasterComment }),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    plan?: WeeklyLessonPlan;
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.plan) {
    throw new Error(payload.error || `Unable to review lesson plan (HTTP ${res.status}).`);
  }
  return payload.plan;
}

export async function deleteWeeklyLessonPlan(schoolId: string, planId: string): Promise<void> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/lesson-plans/${encodeURIComponent(planId)}`,
    { method: 'DELETE' }
  );
  const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Unable to delete lesson plan (HTTP ${res.status}).`);
  }
}

export async function fetchStaffQueries(schoolId: string): Promise<StaffQuery[]> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/staff-queries`
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    queries?: StaffQuery[];
    error?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Unable to load staff queries (HTTP ${res.status}).`);
  }
  return Array.isArray(payload.queries) ? payload.queries : [];
}

export async function issueStaffQuery(
  schoolId: string,
  params: {
    targetEmployeeId: string;
    subject: string;
    category: StaffQueryCategory;
    severity: StaffQuerySeverity;
    message: string;
    dueDate?: string;
  }
): Promise<StaffQuery> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/staff-queries`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    query?: StaffQuery;
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.query) {
    throw new Error(payload.error || `Unable to send staff query (HTTP ${res.status}).`);
  }
  return payload.query;
}

export async function respondToStaffQuery(
  schoolId: string,
  queryId: string,
  staffResponse: string
): Promise<StaffQuery> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/staff-queries/${encodeURIComponent(queryId)}/respond`,
    {
      method: 'POST',
      body: JSON.stringify({ staffResponse }),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    query?: StaffQuery;
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.query) {
    throw new Error(payload.error || `Unable to submit response (HTTP ${res.status}).`);
  }
  return payload.query;
}

export async function closeStaffQuery(
  schoolId: string,
  queryId: string,
  resolutionNote?: string
): Promise<StaffQuery> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/staff-queries/${encodeURIComponent(queryId)}/close`,
    {
      method: 'POST',
      body: JSON.stringify({ resolutionNote }),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    query?: StaffQuery;
    error?: string;
  };
  if (!res.ok || !payload.ok || !payload.query) {
    throw new Error(payload.error || `Unable to close staff query (HTTP ${res.status}).`);
  }
  return payload.query;
}

export async function saveSchoolFeeConfig(
  schoolId: string,
  payload: {
    admissionFeeAmount?: number;
    admissionFeeEnabled?: boolean;
    defaultBillingCadence?: 'term' | 'daily' | 'weekly' | 'mixed';
    feeCollectionMode?: 'termly' | 'daily' | 'weekly';
    termSchoolDays?: number;
    dailyRates?: {
      tuition?: number;
      bus?: number;
      classes?: number;
      feeding?: number;
      schoolDaysPerWeek?: number;
    };
    academicYearId?: string;
    termId?: string;
  }
): Promise<{ school?: School; feeStructures?: FeeStructure[] }> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/fee-config`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    school?: School;
    feeStructures?: FeeStructure[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to update fee settings (HTTP ${res.status}).`);
  }
  return { school: data.school, feeStructures: data.feeStructures };
}

export async function createOrGetParentTermlyInvoice(payload: {
  schoolId: string;
  studentId: string;
  academicYearId?: string;
  termId?: string;
}): Promise<{ invoice: Invoice; reused: boolean }> {
  const res = await authenticatedFetch('/api/parent/ensure-termly-invoice', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    reused?: boolean;
    invoice?: Invoice;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.invoice) {
    throw new Error(data.error || `Failed to prepare termly bill (HTTP ${res.status}).`);
  }
  return { invoice: data.invoice, reused: Boolean(data.reused) };
}

export async function verifySchoolFeePayment(payload: {
  schoolId: string;
  studentId: string;
  method: PaymentRecord['method'];
  reference: string;
  providerReference?: string;
  hubtelPosId?: string;
}): Promise<{
  verified: boolean;
  transactionStatus: 'verified' | 'pending' | 'failed';
  gatewayMessage?: string;
  settledOnServer?: boolean;
  payment?: PaymentRecord;
  invoice?: Invoice;
}> {
  const res = await authenticatedFetch('/api/payments/verify', {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      context: 'school_fees',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    verified?: boolean;
    transactionStatus?: 'verified' | 'pending' | 'failed';
    gatewayMessage?: string;
    settledOnServer?: boolean;
    payment?: PaymentRecord;
    invoice?: Invoice;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || data.gatewayMessage || `Verification failed (HTTP ${res.status}).`);
  }
  return {
    verified: Boolean(data.verified),
    transactionStatus: data.transactionStatus || (data.verified ? 'verified' : 'pending'),
    gatewayMessage: data.gatewayMessage,
    settledOnServer: Boolean(data.settledOnServer),
    payment: data.payment,
    invoice: data.invoice,
  };
}

export interface FeeStructureUpsertInput {
  id?: string;
  name: string;
  category: FeeStructure['category'];
  amount: number;
  billingFrequency?: FeeStructure['billingFrequency'];
  schoolDaysPerWeek?: number;
  allowWeeklyPayment?: boolean;
  scopeType?: import('../types/edugap').FeeScopeType;
  departmentName?: string;
  classId?: string;
  classIds?: string[];
  boardingStatus?: FeeStructure['boardingStatus'];
  academicYearId?: string;
  termId?: string;
}

export async function saveFeeStructuresServer(
  schoolId: string,
  payload: FeeStructureUpsertInput | FeeStructureUpsertInput[]
): Promise<{ item: FeeStructure; items: FeeStructure[] }> {
  const body = Array.isArray(payload) ? { items: payload } : payload;
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/fee-structures`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    item?: FeeStructure;
    items?: FeeStructure[];
    error?: string;
  };
  if (!res.ok || !data.ok || !data.item) {
    throw new Error(data.error || `Failed to save fee structure (HTTP ${res.status}).`);
  }
  return { item: data.item, items: Array.isArray(data.items) ? data.items : [data.item] };
}

export async function updateFeeStructureServer(
  schoolId: string,
  feeId: string,
  payload: Partial<FeeStructureUpsertInput>
): Promise<FeeStructure> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/fee-structures/${encodeURIComponent(feeId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    item?: FeeStructure;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.item) {
    throw new Error(data.error || `Failed to update fee structure (HTTP ${res.status}).`);
  }
  return data.item;
}

export async function deleteFeeStructureServer(schoolId: string, feeId: string): Promise<void> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/fee-structures/${encodeURIComponent(feeId)}`,
    { method: 'DELETE' }
  );
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to delete fee structure (HTTP ${res.status}).`);
  }
}

export async function issueSegregatedInvoicesServer(
  schoolId: string,
  payload: {
    studentId: string;
    selectedFeeIds: string[];
    billingMode?: 'standard' | 'daily' | 'weekly' | 'custom_days';
    weeksCount?: number;
    daysCount?: number;
    discount?: number;
    scholarship?: number;
    dueDate?: string;
    academicYearId?: string;
    termId?: string;
  }
): Promise<{ invoice: Invoice; invoices: Invoice[] }> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/invoices`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    invoice?: Invoice;
    invoices?: Invoice[];
    error?: string;
  };
  if (!res.ok || !data.ok || !data.invoice) {
    throw new Error(data.error || `Failed to issue student invoice (HTTP ${res.status}).`);
  }
  return {
    invoice: data.invoice,
    invoices: Array.isArray(data.invoices) && data.invoices.length > 0 ? data.invoices : [data.invoice],
  };
}

export async function recordSegregatedPaymentServer(
  schoolId: string,
  payload: {
    invoiceId?: string;
    studentId?: string;
    feePool?: import('../types/edugap').FeePool;
    amount: number;
    method: PaymentRecord['method'];
    reference?: string;
    providerReference?: string;
    checkoutUrl?: string;
    gatewayReason?: string;
    idempotencyKey?: string;
    verifiedStatus?: 'verified' | 'pending';
    description?: string;
    billingMode?: 'daily' | 'weekly' | 'term';
    academicYearId?: string;
    termId?: string;
  }
): Promise<{ payment: PaymentRecord; invoice?: Invoice }> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/payments/record`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    payment?: PaymentRecord;
    invoice?: Invoice;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.payment) {
    throw new Error(data.error || `Failed to record payment (HTTP ${res.status}).`);
  }
  return { payment: data.payment, invoice: data.invoice };
}

export async function verifyManualPaymentServer(
  schoolId: string,
  paymentId: string
): Promise<{ settledNow: boolean; payment?: PaymentRecord; invoice?: Invoice }> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/payments/${encodeURIComponent(paymentId)}/verify-manual`,
    { method: 'POST' }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    settledNow?: boolean;
    payment?: PaymentRecord;
    invoice?: Invoice;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to confirm payment (HTTP ${res.status}).`);
  }
  return { settledNow: Boolean(data.settledNow), payment: data.payment, invoice: data.invoice };
}

export async function reverseFeePaymentServer(
  schoolId: string,
  paymentId: string,
  reason: string
): Promise<{ payment?: PaymentRecord; invoice?: Invoice }> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/payments/${encodeURIComponent(paymentId)}/reverse`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    payment?: PaymentRecord;
    invoice?: Invoice;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to reverse payment (HTTP ${res.status}).`);
  }
  return { payment: data.payment, invoice: data.invoice };
}

export async function recordSegregatedExpenseServer(
  schoolId: string,
  payload: {
    category: string;
    feePool?: import('../types/edugap').FeePool;
    supplierName?: string;
    description: string;
    amount: number;
    date?: string;
  }
): Promise<import('../types/edugap').ExpenseRecord> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/expenses`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    expense?: import('../types/edugap').ExpenseRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.expense) {
    throw new Error(data.error || `Failed to record expense voucher (HTTP ${res.status}).`);
  }
  return data.expense;
}

export async function createParentDailyWeeklyInvoices(payload: {
  schoolId: string;
  studentId: string;
  billingCadence: 'daily' | 'weekly' | 'custom_days';
  daysCount?: number;
  weeksCount?: number;
  selectedFeeIds: string[];
  includeAdmissionFee?: boolean;
  academicYearId?: string;
  termId?: string;
}): Promise<{ invoice: Invoice; invoices: Invoice[] }> {
  const res = await authenticatedFetch('/api/parent/daily-weekly-invoice', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    invoice?: Invoice;
    invoices?: Invoice[];
    error?: string;
  };
  if (!res.ok || !data.ok || !data.invoice) {
    throw new Error(data.error || `Failed to generate invoice (HTTP ${res.status}).`);
  }
  return {
    invoice: data.invoice,
    invoices: Array.isArray(data.invoices) && data.invoices.length > 0 ? data.invoices : [data.invoice],
  };
}

export async function createParentDailyWeeklyInvoice(payload: {
  schoolId: string;
  studentId: string;
  billingCadence: 'daily' | 'weekly' | 'custom_days';
  daysCount?: number;
  weeksCount?: number;
  selectedFeeIds: string[];
  includeAdmissionFee?: boolean;
  academicYearId?: string;
  termId?: string;
}): Promise<Invoice> {
  const res = await createParentDailyWeeklyInvoices(payload);
  return res.invoice;
}

export async function recordParentPendingPayment(payload: {
  schoolId: string;
  invoiceId: string;
  studentId: string;
  amount: number;
  method: PaymentRecord['method'];
  reference: string;
  providerReference?: string;
  checkoutUrl?: string;
  gatewayReason?: string;
  idempotencyKey?: string;
}): Promise<PaymentRecord> {
  const res = await authenticatedFetch('/api/parent/record-fee-payment', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    payment?: PaymentRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.payment) {
    throw new Error(data.error || `Failed to record payment (HTTP ${res.status}).`);
  }
  return data.payment;
}

export interface BiometricClockConfigResponse {
  workStartTime: string;
  lateGraceMinutes: number;
  expectedWorkDaysPerMonth: number;
  myEmployee: Employee | null;
  myTodayRecord: AttendanceRecord | null;
  biometricTerminalConfig?: {
    enabled: boolean;
    terminalName: string;
    deviceType: string;
    webhookEndpoint: string;
    keyPreview: string;
    hasKey: boolean;
    lastSyncAt?: string;
    lastSyncSummary?: string;
    updatedAt?: string;
  };
}

export async function fetchBiometricClockConfig(
  schoolId: string
): Promise<BiometricClockConfigResponse> {
  const res = await authenticatedFetch(`/api/hr/biometric-config/${encodeURIComponent(schoolId)}`);
  const data = (await res.json().catch(() => ({}))) as BiometricClockConfigResponse & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to load clock timer settings (HTTP ${res.status}).`);
  }
  return data;
}

export async function saveBiometricClockConfig(
  schoolId: string,
  payload: {
    workStartTime?: string;
    lateGraceMinutes?: number;
    expectedWorkDaysPerMonth?: number;
    enabled?: boolean;
    terminalName?: string;
    deviceType?: string;
    rotateKey?: boolean;
  }
): Promise<{
  school?: School;
  biometricTerminalConfig: NonNullable<BiometricClockConfigResponse['biometricTerminalConfig']>;
  generatedDeviceKey?: string;
}> {
  const res = await authenticatedFetch(`/api/hr/biometric-config/${encodeURIComponent(schoolId)}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    school?: School;
    biometricTerminalConfig?: BiometricClockConfigResponse['biometricTerminalConfig'];
    generatedDeviceKey?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.biometricTerminalConfig) {
    throw new Error(data.error || `Failed to update biometric config (HTTP ${res.status}).`);
  }
  return {
    school: data.school,
    biometricTerminalConfig: data.biometricTerminalConfig,
    generatedDeviceKey: data.generatedDeviceKey,
  };
}

export async function postStaffClockPunch(payload: {
  schoolId: string;
  employeeId?: string;
  action: 'clock_in' | 'clock_out';
  clockSource?: 'clock_timer' | 'biometric_terminal';
  reason?: string;
}): Promise<AttendanceRecord> {
  const res = await authenticatedFetch('/api/hr/clock-punch', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    record?: AttendanceRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.record) {
    throw new Error(data.error || `Failed to clock punch (HTTP ${res.status}).`);
  }
  return data.record;
}

export async function saveSchoolDepartments(
  schoolId: string,
  academicDepartments: import('../types/edugap').AcademicDepartmentConfig[],
  classDepartments?: Record<string, string>
): Promise<{ school?: School; academicDepartments: import('../types/edugap').AcademicDepartmentConfig[] }> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/departments`, {
    method: 'PUT',
    body: JSON.stringify({ academicDepartments, classDepartments }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    school?: School;
    academicDepartments?: import('../types/edugap').AcademicDepartmentConfig[];
    error?: string;
  };
  if (!res.ok || !data.ok || !data.academicDepartments) {
    throw new Error(data.error || `Failed to save academic departments (HTTP ${res.status}).`);
  }
  return { school: data.school, academicDepartments: data.academicDepartments };
}

export async function saveDepartmentTimetableSlot(
  schoolId: string,
  slot: {
    id?: string;
    department?: string;
    classId: string;
    arm: string;
    day: string;
    startTime: string;
    endTime: string;
    subjectId: string;
    teacherId?: string;
    room?: string;
  }
): Promise<import('../types/edugap').TimetableSlot> {
  const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/department-timetable`, {
    method: 'POST',
    body: JSON.stringify(slot),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    slot?: import('../types/edugap').TimetableSlot;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.slot) {
    throw new Error(data.error || `Failed to save timetable slot (HTTP ${res.status}).`);
  }
  return data.slot;
}

export async function deleteDepartmentTimetableSlot(schoolId: string, slotId: string): Promise<void> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/department-timetable/${encodeURIComponent(slotId)}`,
    { method: 'DELETE' }
  );
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to delete timetable slot (HTTP ${res.status}).`);
  }
}

export async function bulkSaveDepartmentTimetableSlots(
  schoolId: string,
  payload: {
    department: string;
    conflictMode: 'skip' | 'replace';
    slots: Array<{
      classId: string;
      arm: string;
      day: string;
      startTime: string;
      endTime: string;
      subjectId: string;
      teacherId?: string;
      room?: string;
    }>;
  }
): Promise<{
  savedSlots: import('../types/edugap').TimetableSlot[];
  replacedSlotIds: string[];
  skipped: Array<{ index: number; reason: string }>;
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/department-timetable/bulk`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    savedSlots?: import('../types/edugap').TimetableSlot[];
    replacedSlotIds?: string[];
    skipped?: Array<{ index: number; reason: string }>;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to import timetable periods (HTTP ${res.status}).`);
  }
  return {
    savedSlots: data.savedSlots || [],
    replacedSlotIds: data.replacedSlotIds || [],
    skipped: data.skipped || [],
  };
}

export async function saveDepartmentTimetableConfig(
  schoolId: string,
  departmentName: string,
  payload: {
    teachingMode?: import('../types/edugap').TeachingMode;
    timetablePeriods?: import('../types/edugap').TimetablePeriodTemplate[];
  }
): Promise<{
  school?: School;
  department: import('../types/edugap').AcademicDepartmentConfig;
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/departments/${encodeURIComponent(departmentName)}/timetable-config`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    school?: School;
    department?: import('../types/edugap').AcademicDepartmentConfig;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.department) {
    throw new Error(data.error || `Failed to update department timetable settings (HTTP ${res.status}).`);
  }
  return { school: data.school, department: data.department };
}

export async function submitTeacherAssignmentRequest(
  schoolId: string,
  payload: {
    department: string;
    assignmentType: 'class_teacher' | 'subject_teacher';
    action?: 'assign' | 'unassign';
    teacherId?: string;
    classId?: string;
    subjectId?: string;
    note?: string;
  }
): Promise<{
  request: import('../types/edugap').TeacherAssignmentRequest;
  school?: School;
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/teacher-assignments`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    request?: import('../types/edugap').TeacherAssignmentRequest;
    school?: School;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.request) {
    throw new Error(data.error || `Failed to submit teacher assignment request (HTTP ${res.status}).`);
  }
  return { request: data.request, school: data.school };
}

export async function reviewTeacherAssignmentRequest(
  schoolId: string,
  requestId: string,
  decision: 'approve' | 'reject',
  reviewNote?: string
): Promise<{
  request: import('../types/edugap').TeacherAssignmentRequest;
  school?: School;
}> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/teacher-assignments/${encodeURIComponent(requestId)}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ decision, reviewNote }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    request?: import('../types/edugap').TeacherAssignmentRequest;
    school?: School;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.request) {
    throw new Error(data.error || `Failed to review teacher assignment request (HTTP ${res.status}).`);
  }
  return { request: data.request, school: data.school };
}

export async function cancelTeacherAssignmentRequest(
  schoolId: string,
  requestId: string
): Promise<{ school?: School }> {
  const res = await authenticatedFetch(
    `/api/schools/${encodeURIComponent(schoolId)}/teacher-assignments/${encodeURIComponent(requestId)}`,
    { method: 'DELETE' }
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    school?: School;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to withdraw teacher assignment request (HTTP ${res.status}).`);
  }
  return { school: data.school };
}

export async function sendSignupSmsOtp(params: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  agreementAccepted: boolean;
  agreementTitle?: string;
}): Promise<{
  ok: boolean;
  phoneMasked: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  sandbox?: boolean;
  detail?: string;
}> {
  const res = await fetch(buildApiUrl('/api/auth/sms-otp/send'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    phoneMasked?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    sandbox?: boolean;
    detail?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || data.detail || `Unable to send SMS verification code (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    phoneMasked: data.phoneMasked || params.phone,
    expiresInSeconds: data.expiresInSeconds || 600,
    cooldownSeconds: data.cooldownSeconds || 60,
    sandbox: data.sandbox,
    detail: data.detail,
  };
}

export async function verifySignupSmsOtpAndCreateAccount(params: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  otp: string;
  agreementAccepted: boolean;
  agreementTitle?: string;
}): Promise<{
  ok: boolean;
  uid: string;
  email: string;
  phone: string;
}> {
  const res = await fetch(buildApiUrl('/api/auth/sms-otp/verify-signup'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    uid?: string;
    email?: string;
    phone?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.uid) {
    throw new Error(data.error || `Unable to verify SMS code (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    uid: data.uid,
    email: data.email || params.email,
    phone: data.phone || params.phone,
  };
}

export async function sendPasswordResetSmsOtp(params: {
  email: string;
  phone: string;
}): Promise<{
  ok: boolean;
  phoneMasked: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  message: string;
  sandbox?: boolean;
}> {
  const res = await fetch(buildApiUrl('/api/auth/password-reset/sms/send'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    phoneMasked?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    message?: string;
    sandbox?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Unable to send SMS reset code (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    phoneMasked: data.phoneMasked || params.phone,
    expiresInSeconds: data.expiresInSeconds || 600,
    cooldownSeconds: data.cooldownSeconds || 60,
    message:
      data.message ||
      'If an account matches that email and registered phone number, a 6-digit reset code has been sent via SMS.',
    sandbox: data.sandbox,
  };
}

export async function verifyPasswordResetSmsOtp(params: {
  email: string;
  phone: string;
  otp: string;
  newPassword: string;
}): Promise<{
  ok: boolean;
  message: string;
}> {
  const res = await fetch(buildApiUrl('/api/auth/password-reset/sms/verify'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Unable to reset password via SMS OTP (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    message:
      data.message ||
      'Your password has been updated successfully. You can now sign in with your new password.',
  };
}

// ============================================================================
// PLATFORM TEAM & ACCESS CONTROL (System Owner + Hired Platform Staff)
// ============================================================================

export async function listPlatformTeamMembers(): Promise<import('../types/edugap').PlatformTeamMember[]> {
  const res = await authenticatedFetch('/api/admin/team');
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    members?: import('../types/edugap').PlatformTeamMember[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to load platform team (HTTP ${res.status}).`);
  }
  return data.members || [];
}

export async function createPlatformTeamMember(params: {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
  role: import('../types/edugap').PlatformStaffRole;
  permissions: import('../types/edugap').PlatformPermissionKey[];
  notes?: string;
  sendSms?: boolean;
}): Promise<{
  member: import('../types/edugap').PlatformTeamMember;
  createdNewAccount: boolean;
  smsStatus: 'sent' | 'failed' | 'skipped';
  smsDetail?: string;
}> {
  const res = await authenticatedFetch('/api/admin/team', {
    method: 'POST',
    body: JSON.stringify({
      ...params,
      appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    member?: import('../types/edugap').PlatformTeamMember;
    createdNewAccount?: boolean;
    smsStatus?: 'sent' | 'failed' | 'skipped';
    smsDetail?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.member) {
    throw new Error(data.error || `Failed to add team member (HTTP ${res.status}).`);
  }
  return {
    member: data.member,
    createdNewAccount: Boolean(data.createdNewAccount),
    smsStatus: data.smsStatus || 'skipped',
    smsDetail: data.smsDetail,
  };
}

export async function updatePlatformTeamMember(
  userId: string,
  updates: {
    fullName?: string;
    phone?: string;
    role?: import('../types/edugap').PlatformStaffRole;
    permissions?: import('../types/edugap').PlatformPermissionKey[];
    status?: 'active' | 'suspended';
    notes?: string;
    newPassword?: string;
  }
): Promise<import('../types/edugap').PlatformTeamMember> {
  const res = await authenticatedFetch(`/api/admin/team/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    member?: import('../types/edugap').PlatformTeamMember;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.member) {
    throw new Error(data.error || `Failed to update team member (HTTP ${res.status}).`);
  }
  return data.member;
}

export async function removePlatformTeamMember(
  userId: string,
  deleteAccount = true
): Promise<void> {
  const res = await authenticatedFetch(
    `/api/admin/team/${encodeURIComponent(userId)}?deleteAccount=${deleteAccount ? 'true' : 'false'}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ deleteAccount }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to remove team member (HTTP ${res.status}).`);
  }
}

export async function fetchPlatformWorkspaceData(): Promise<{
  isPlatformAdmin: boolean;
  platformRole: string;
  platformPermissions: string[];
  schools: School[];
  applications: SchoolApplication[];
  users: UserProfile[];
  leads: PatronageLead[];
  tickets: SupportTicket[];
  activities: PlatformActivity[];
  aggregates: {
    totalAdmins: number;
    totalStaff: number;
    totalStudents: number;
    totalParents: number;
  };
}> {
  const res = await authenticatedFetch('/api/admin/workspace-data');
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    isPlatformAdmin?: boolean;
    platformRole?: string;
    platformPermissions?: string[];
    schools?: School[];
    applications?: SchoolApplication[];
    users?: UserProfile[];
    leads?: PatronageLead[];
    tickets?: SupportTicket[];
    activities?: PlatformActivity[];
    aggregates?: {
      totalAdmins: number;
      totalStaff: number;
      totalStudents: number;
      totalParents: number;
    };
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to load platform console data (HTTP ${res.status}).`);
  }
  return {
    isPlatformAdmin: Boolean(data.isPlatformAdmin),
    platformRole: data.platformRole || '',
    platformPermissions: Array.isArray(data.platformPermissions) ? data.platformPermissions : [],
    schools: data.schools || [],
    applications: data.applications || [],
    users: data.users || [],
    leads: data.leads || [],
    tickets: data.tickets || [],
    activities: data.activities || [],
    aggregates: data.aggregates || { totalAdmins: 0, totalStaff: 0, totalStudents: 0, totalParents: 0 },
  };
}

export async function updatePlatformLeadStatusViaApi(leadId: string, status: string): Promise<void> {
  const res = await authenticatedFetch(`/api/admin/leads/${encodeURIComponent(leadId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to update lead status (HTTP ${res.status}).`);
  }
}

export async function updatePlatformTicketStatusViaApi(ticketId: string, status: string): Promise<void> {
  const res = await authenticatedFetch(`/api/admin/tickets/${encodeURIComponent(ticketId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to update ticket status (HTTP ${res.status}).`);
  }
}

export async function savePlatformConfigViaApi(payload: {
  section: 'packages' | 'announcements' | 'privacy' | 'contact' | 'landing';
  plans?: SubscriptionPlanConfig[];
  pricingRules?: PlatformPricingRules;
  announcements?: { id: string; title: string; body: string; createdAt: string }[];
  defaultTrialDays?: number;
}): Promise<void> {
  const res = await authenticatedFetch('/api/admin/config', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to save platform configuration (HTTP ${res.status}).`);
  }
}

export async function listSchoolInvitesViaAdminApi(schoolId: string): Promise<PortalInvite[]> {
  const res = await authenticatedFetch(`/api/admin/schools/${encodeURIComponent(schoolId)}/invites`);
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; invites?: PortalInvite[]; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to load school invites (HTTP ${res.status}).`);
  }
  return data.invites || [];
}

export async function updateSchoolMetaViaAdminApi(schoolId: string, updates: Record<string, unknown>): Promise<void> {
  const res = await authenticatedFetch(`/api/admin/schools/${encodeURIComponent(schoolId)}/update-meta`, {
    method: 'POST',
    body: JSON.stringify({ updates }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to update school (HTTP ${res.status}).`);
  }
}

export async function syncSchoolPwaIcons(
  schoolId: string,
  logoUrl: string
): Promise<{ ok: boolean; pwaIcons?: School['pwaIcons'] }> {
  if (!schoolId || !logoUrl) return { ok: false };
  try {
    const { generateSchoolPwaIconSet } = await import('../lib/schoolIconGenerator');
    const iconSet = await generateSchoolPwaIconSet(logoUrl);
    if (!iconSet) return { ok: false };
    const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/pwa-icons`, {
      method: 'POST',
      body: JSON.stringify(iconSet),
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; pwaIcons?: School['pwaIcons'] };
    return { ok: Boolean(data.ok ?? true), pwaIcons: data.pwaIcons };
  } catch {
    return { ok: false };
  }
}

export async function clearSchoolPwaIcons(schoolId: string): Promise<boolean> {
  if (!schoolId) return false;
  try {
    const res = await authenticatedFetch(`/api/schools/${encodeURIComponent(schoolId)}/pwa-icons`, {
      method: 'POST',
      body: JSON.stringify({ clear: true }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function listRecruitmentApplicants(): Promise<
  import('../types/edugap').RecruitmentApplicant[]
> {
  const res = await authenticatedFetch('/api/admin/recruitment');
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    applicants?: import('../types/edugap').RecruitmentApplicant[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to load recruitment applicants (HTTP ${res.status}).`);
  }
  return Array.isArray(data.applicants) ? data.applicants : [];
}

export async function createRecruitmentApplicant(payload: {
  fullName: string;
  phone: string;
  email?: string;
  position: string;
  department?: string;
  qualification?: string;
  notes?: string;
}): Promise<import('../types/edugap').RecruitmentApplicant> {
  const res = await authenticatedFetch('/api/admin/recruitment', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    applicant?: import('../types/edugap').RecruitmentApplicant;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.applicant) {
    throw new Error(data.error || `Failed to add applicant (HTTP ${res.status}).`);
  }
  return data.applicant;
}

export async function updateRecruitmentApplicant(
  applicantId: string,
  payload: {
    fullName?: string;
    phone?: string;
    email?: string;
    position?: string;
    department?: string;
    qualification?: string;
    notes?: string;
    stage?: import('../types/edugap').RecruitmentStage;
    interviewDate?: string;
    interviewTime?: string;
    interviewVenue?: string;
    interviewNotes?: string;
    sendSms?: boolean;
  }
): Promise<{
  applicant: import('../types/edugap').RecruitmentApplicant;
  sms?: { status: string; detail?: string };
}> {
  const res = await authenticatedFetch(`/api/admin/recruitment/${encodeURIComponent(applicantId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    applicant?: import('../types/edugap').RecruitmentApplicant;
    sms?: { status: string; detail?: string };
    error?: string;
  };
  if (!res.ok || !data.ok || !data.applicant) {
    throw new Error(data.error || `Failed to update applicant (HTTP ${res.status}).`);
  }
  return { applicant: data.applicant, sms: data.sms };
}

export async function deleteRecruitmentApplicant(applicantId: string): Promise<void> {
  const res = await authenticatedFetch(`/api/admin/recruitment/${encodeURIComponent(applicantId)}`, {
    method: 'DELETE',
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to delete applicant (HTTP ${res.status}).`);
  }
}
