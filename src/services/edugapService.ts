import {
  authenticatedFetch,
  handleSupabaseError,
  isSupabaseConfigured,
  OperationType,
  supabase,
} from '../lib/supabase';
import { generateId, normalizePhoneKey, toIsoString } from '../lib/utils';
import type {
  ApplicationPublicStatus,
  AssessmentComponent,
  ClassRoom,
  GradeBand,
  Invoice,
  ModuleKey,
  PatronageLead,
  PaymentRecord,
  PlatformActivity,
  PlatformPricingRules,
  PortalInvite,
  PricingModelType,
  PublicInviteMeta,
  School,
  SchoolApplication,
  SchoolMember,
  SchoolType,
  SmsLog,
  StaffApplication,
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

export const DEFAULT_PLATFORM_PRICING_RULES: PlatformPricingRules = {
  pricingModel: 'hybrid',
  currency: 'GHS',
  perStudentMonthlyGhs: 3,
  perStudentQuarterlyGhs: 8,
  perStudentAnnualGhs: 30,
  smsCreditPriceGhs: 0.08,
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
      return {
        plans,
        pricingRules: {
          ...DEFAULT_PLATFORM_PRICING_RULES,
          ...rawRules,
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
  schools: School[];
  memberships: SchoolMember[];
}> {
  const res = await authenticatedFetch('/api/auth/sync-profile', {
    method: 'POST',
    body: JSON.stringify({ displayName }),
  });
  const payload = (await res.json()) as {
    profile?: UserProfile;
    isPlatformAdmin?: boolean;
    schools?: School[];
    memberships?: SchoolMember[];
    error?: string;
  };
  if (!res.ok || !payload.profile) {
    throw new Error(payload.error || 'Failed to synchronize Supabase session.');
  }
  return {
    profile: payload.profile,
    isPlatformAdmin: Boolean(payload.isPlatformAdmin),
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

export async function verifyPlatformOwnerSession(): Promise<{ ok: boolean; ownerEmail?: string }> {
  const res = await authenticatedFetch('/api/auth/owner-verify', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const payload = (await res.json()) as { ok?: boolean; ownerEmail?: string; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Platform Owner access denied.');
  }
  return { ok: true, ownerEmail: payload.ownerEmail };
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
}): Promise<{ status: SmsLog['status']; error?: string }> {
  const cleanedSenderId =
    (params.senderId || 'EDUGAP').replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11).toUpperCase() || 'EDUGAP';
  const validRecipients = params.recipients.map((r) => r.trim()).filter(Boolean);
  if (validRecipients.length === 0 || !params.message.trim()) {
    return { status: 'failed', error: 'No valid phone recipients supplied.' };
  }
  try {
    const res = await fetch('/api/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        senderId: cleanedSenderId,
        recipients: validRecipients,
        message: params.message.trim(),
      }),
    });
    const payload = (await res.json()) as { configured?: boolean; error?: string };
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
}): Promise<{ status: SmsLog['status']; error?: string; creditsUsed: number }> {
  const cleanedSenderId =
    (params.senderId || params.school.smsSenderId || 'EDUGAP')
      .replace(/[^a-zA-Z0-9 ]/g, '')
      .trim()
      .slice(0, 11)
      .toUpperCase() || 'EDUGAP';

  const segmentsPerMsg = Math.max(1, Math.ceil((params.logPreviewMessage || '').length / 160));
  const estimatedCredits = Math.max(1, params.logRecipientCount) * segmentsPerMsg;

  let logStatus: SmsLog['status'] = 'failed';
  let errorMsg: string | undefined;

  try {
    const res = await fetch('/api/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        senderId: cleanedSenderId,
        ...(params.messages && params.messages.length > 0
          ? { messages: params.messages }
          : { recipients: params.recipients || [], message: params.message || params.logPreviewMessage }),
      }),
    });
    const payload = (await res.json()) as { configured?: boolean; error?: string };
    logStatus = res.ok ? 'delivered' : payload.configured === false ? 'requires_credentials' : 'failed';
    if (!res.ok) {
      errorMsg = payload.error || 'SMS requires server Arkesel API key configuration.';
    }
  } catch (err) {
    logStatus = 'failed';
    errorMsg = err instanceof Error ? err.message : 'SMS gateway unreachable';
  }

  const creditsUsed = logStatus === 'delivered' ? estimatedCredits : 0;
  try {
    await createTenantRecord(params.school.id, 'smsLogs', {
      recipientCount: params.logRecipientCount,
      recipientsPreview: params.logRecipientsPreview,
      ...(params.recipientPhone ? { recipientPhone: params.recipientPhone } : {}),
      ...(params.relatedStudentId ? { relatedStudentId: params.relatedStudentId } : {}),
      ...(params.relatedStaffId ? { relatedStaffId: params.relatedStaffId } : {}),
      message: params.logPreviewMessage,
      senderId: cleanedSenderId,
      creditsUsed,
      status: logStatus,
      ...(errorMsg ? { errorReason: errorMsg.slice(0, 240) } : {}),
      category: params.category,
    });
    if (creditsUsed > 0) {
      await updateSchoolProfile(params.school.id, {
        smsCredits: Math.max(0, (params.school.smsCredits || 0) - creditsUsed),
      });
    }
  } catch (err) {
    console.warn('Could not persist SMS log:', err);
  }

  return { status: logStatus, error: errorMsg, creditsUsed };
}

// ============================================================
// INVITATIONS, PARENT AUTO-ONBOARDING & STAFF RECRUITMENT
// ============================================================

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
}): Promise<{ invite: PortalInvite; signupUrl: string; smsResult?: { status: SmsLog['status']; error?: string } }> {
  const inviteId = generateId(params.inviteType === 'staff_join_link' ? 'join' : 'inv');
  const activationCode = `EDG-${Math.floor(100000 + Math.random() * 900000)}`;
  const expiresInDays = params.expiresInDays ?? 14;
  const expiresAt = new Date(Date.now() + expiresInDays * 86400000).toISOString();
  const nowIso = new Date().toISOString();

  const inviteData: PortalInvite = {
    id: inviteId,
    inviteCode: inviteId,
    schoolId: params.school.id,
    schoolName: params.school.name,
    schoolCode: params.school.schoolCode,
    role: params.role,
    targetName: params.targetName.trim(),
    targetPhone: params.targetPhone?.trim(),
    targetEmail: params.targetEmail?.trim(),
    linkedStudentIds: params.linkedStudentIds,
    employeeId: params.employeeId?.trim(),
    inviteType: params.inviteType || 'direct',
    expiresAt,
    maxUses: params.maxUses ?? null,
    usageCount: params.inviteType === 'staff_join_link' ? 0 : undefined,
    requiredFields: params.requiredFields,
    activationCode,
    status: 'pending',
    createdByUid: params.createdByUid,
    createdAt: nowIso,
  };

  try {
    const { error } = await supabase.from('portal_invites').insert({
      id: inviteId,
      invite_code: inviteId,
      school_id: params.school.id,
      role: params.role,
      invite_type: params.inviteType || 'direct',
      status: 'pending',
      target_name: params.targetName.trim(),
      target_phone: params.targetPhone?.trim() || null,
      target_email: params.targetEmail?.trim() || null,
      linked_student_ids: params.linkedStudentIds || [],
      employee_id: params.employeeId?.trim() || null,
      expires_at: expiresAt,
      max_uses: typeof params.maxUses === 'number' ? params.maxUses : null,
      usage_count: params.inviteType === 'staff_join_link' ? 0 : 0,
      required_fields: params.requiredFields || [],
      activation_code: activationCode,
      created_by_uid: params.createdByUid,
      data: inviteData,
    });
    if (error) throw error;

    await supabase.from('public_invite_meta').insert({
      id: inviteId,
      invite_code: inviteId,
      school_id: params.school.id,
      school_name: params.school.name,
      school_code: params.school.schoolCode,
      logo_url: params.school.logoUrl && params.school.logoUrl.length <= 300000 ? params.school.logoUrl : '',
      invite_type: params.inviteType || 'direct',
      status: 'pending',
      expires_at: expiresAt,
      max_uses: typeof params.maxUses === 'number' ? params.maxUses : null,
      usage_count: 0,
      required_fields: params.requiredFields || [],
      default_role_hint: params.role,
    });
  } catch (error) {
    handleSupabaseError(error, OperationType.CREATE, `portal_invites/${inviteId}`);
  }

  const origin = params.appOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const signupUrl =
    params.inviteType === 'staff_join_link' ? `${origin}/join-school/${inviteId}` : `${origin}/?invite=${inviteId}`;

  let smsResult: { status: SmsLog['status']; error?: string } | undefined;
  if (params.sendSms && params.targetPhone?.trim()) {
    const text = `Hello ${params.targetName.trim()}, you have been invited to ${params.school.name} (${params.role} Portal) on EDUGAP. Activate via: ${signupUrl} (Code: ${inviteId})`;
    smsResult = await sendSchoolSmsDispatch({
      school: params.school,
      recipients: [params.targetPhone.trim()],
      message: text,
      category: 'portal_invite',
      logPreviewMessage: text,
      logRecipientCount: 1,
      logRecipientsPreview: params.targetPhone.trim(),
      recipientPhone: params.targetPhone.trim(),
      relatedStaffId: params.employeeId,
    });
  }

  return { invite: inviteData, signupUrl, smsResult };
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
  results?: {
    fullName: string;
    relationship: string;
    phone: string;
    inviteId: string;
    signupUrl: string;
    activationCode?: string;
    alreadyActiveParent: boolean;
    smsStatus: SmsLog['status'];
    smsError?: string;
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

    if (existingParentMember) {
      const mergedIds = Array.from(new Set([...(existingParentMember.linkedStudentIds || []), params.studentId]));
      await supabase
        .from('school_members')
        .update({ linked_student_ids: mergedIds })
        .eq('school_id', params.school.id)
        .eq('uid', existingParentMember.uid);

      const portalUrl = `${origin}/?role=Parent&school=${params.school.schoolCode}`;
      const smsText = `Dear Parent/Guardian, your ward ${params.studentFullName} has successfully been admitted to ${params.school.name}. They have been linked to your existing EDUGAP Parent Portal account. Sign in here: ${portalUrl}.`;
      const smsRes = parent.phone
        ? await sendSchoolSmsDispatch({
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
        : { status: 'failed' as const, error: 'No parent phone number provided', creditsUsed: 0 };

      results.push({
        fullName: parent.fullName,
        relationship: parent.relationship,
        phone: parent.phone,
        inviteId: existingParentMember.inviteId || '',
        signupUrl: portalUrl,
        alreadyActiveParent: true,
        smsStatus: smsRes.status,
        smsError: smsRes.error,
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

    const signupUrl = `${origin}/?invite=${inviteId}`;
    const smsText = `Dear Parent/Guardian, your ward ${params.studentFullName} has successfully been admitted to ${params.school.name}. Your EDUGAP Parent Portal account is ready. Activate here: ${signupUrl}`;
    const smsRes = parent.phone
      ? await sendSchoolSmsDispatch({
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
      : { status: 'failed' as const, error: 'No parent phone number provided', creditsUsed: 0 };

    results.push({
      fullName: parent.fullName,
      relationship: parent.relationship,
      phone: parent.phone,
      inviteId,
      signupUrl,
      activationCode,
      alreadyActiveParent: false,
      smsStatus: smsRes.status,
      smsError: smsRes.error,
    });
  }

  const primary = results[0];
  return {
    inviteId: primary?.inviteId || '',
    signupUrl: primary?.signupUrl || `${origin}/?role=Parent`,
    activationCode: primary?.activationCode,
    alreadyActiveParent: primary?.alreadyActiveParent || false,
    smsStatus: primary?.smsStatus || 'failed',
    smsError: primary?.smsError,
    results,
  };
}

export async function claimPortalInvite(params: {
  inviteId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<{ invite: PortalInvite; school: School | null; member: SchoolMember }> {
  const res = await authenticatedFetch('/api/invites/claim', {
    method: 'POST',
    body: JSON.stringify({
      inviteCode: params.inviteId,
      displayName: params.displayName,
    }),
  });
  const payload = (await res.json()) as {
    invite?: PortalInvite;
    school?: School | null;
    member?: SchoolMember;
    error?: string;
  };
  if (!res.ok || !payload.invite || !payload.member) {
    throw new Error(payload.error || 'Failed to activate portal invitation.');
  }
  return {
    invite: payload.invite,
    school: payload.school || null,
    member: payload.member,
  };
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
  const payload = (await res.json()) as { school?: School; error?: string };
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
  const payload = (await res.json()) as { ok?: boolean; error?: string };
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
}> {
  if (!params.termsAccepted) {
    throw new Error('You must accept the EDUGAP Terms and Conditions to submit an application.');
  }
  const appId = generateId('app');
  const randomCode = Math.floor(100000 + Math.random() * 900000);
  const referenceNumber = `APP-EDG-${randomCode}`;
  const nowIso = new Date().toISOString();

  const fullApp: SchoolApplication = {
    id: appId,
    referenceNumber,
    schoolName: params.schoolName.trim(),
    logoUrl: params.logoUrl || '',
    schoolType: params.schoolType,
    registrationNumber: params.registrationNumber?.trim() || '',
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
    status: 'Pending Review',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  try {
    const { error } = await supabase.from('school_applications').insert({
      id: appId,
      reference_number: referenceNumber,
      school_name: fullApp.schoolName,
      official_email: fullApp.officialEmail,
      proposed_admin_email: fullApp.proposedAdminEmail,
      status: 'Pending Review',
      data: fullApp,
    });
    if (error) throw error;

    await supabase.from('application_statuses').insert({
      id: referenceNumber,
      reference_number: referenceNumber,
      school_name: fullApp.schoolName,
      status: 'Pending Review',
    });
  } catch (error) {
    handleSupabaseError(error, OperationType.CREATE, `school_applications/${appId}`);
  }

  await recordPlatformActivity({
    action: 'SCHOOL_APPLICATION_SUBMITTED',
    targetType: 'schoolApplication',
    targetId: referenceNumber,
    summary: `New school application submitted: ${fullApp.schoolName} (${referenceNumber})`,
  });

  const smsMessage = `EDUGAP: Thank you for applying on behalf of ${fullApp.schoolName}. Your application reference number is ${referenceNumber}. Track status anytime on EDUGAP.`;
  const smsResult = await sendPlatformSmsNotification({
    senderId: 'EDUGAP',
    recipients: [fullApp.proposedAdminPhone || fullApp.phone],
    message: smsMessage,
  });

  return { application: fullApp, smsResult };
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
  activationUrl: string;
  activationCode: string;
  smsResult: { status: SmsLog['status']; error?: string };
}> {
  const res = await authenticatedFetch('/api/admin/applications/approve', {
    method: 'POST',
    body: JSON.stringify({ applicationId: params.application.id }),
  });
  const payload = (await res.json()) as {
    school?: School;
    inviteId?: string;
    activationCode?: string;
    activationLink?: string;
    smsStatus?: SmsLog['status'];
    error?: string;
  };
  if (!res.ok || !payload.school || !payload.inviteId) {
    throw new Error(payload.error || 'Failed to approve school application.');
  }
  return {
    school: payload.school,
    inviteId: payload.inviteId,
    activationUrl: payload.activationLink || '',
    activationCode: payload.activationCode || '',
    smsResult: { status: payload.smsStatus || 'requires_credentials' },
  };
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
  const payload = (await res.json()) as { ok?: boolean; error?: string };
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
  actorUid: string;
  actorEmail: string;
}) {
  const res = await authenticatedFetch('/api/admin/schools/status', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: params.school.id,
      schoolName: params.school.name,
      subscriptionStatus: params.suspend ? 'suspended' : 'active',
      reason: params.reason || '',
    }),
  });
  const payload = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to update school workspace status.');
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
    const payload = (await res.json()) as {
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
  const payload = (await res.json()) as {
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
    const res = await fetch(`/api/public/invite/${encodeURIComponent(token)}`);
    if (!res.ok) return null;
    return (await res.json()) as PublicInviteMeta;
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
  const payload = (await res.json()) as { application?: StaffApplication; error?: string };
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
}): Promise<{ employeeId: string; smsResult: { status: SmsLog['status']; error?: string } }> {
  const res = await authenticatedFetch('/api/staff/review', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: params.school.id,
      applicationId: params.application.id,
      action: 'approve',
      assignedRole: params.assignedRole,
    }),
  });
  const payload = (await res.json()) as {
    employeeId?: string;
    sms?: { status: SmsLog['status']; detail?: string };
    error?: string;
  };
  if (!res.ok || !payload.employeeId) {
    throw new Error(payload.error || 'Failed to approve staff application.');
  }
  return {
    employeeId: payload.employeeId,
    smsResult: {
      status: payload.sms?.status || 'requires_credentials',
      error: payload.sms?.detail,
    },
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
  const payload = (await res.json()) as { rejected?: boolean; error?: string };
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
  const payload = (await res.json()) as { ok?: boolean; error?: string };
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
  const payload = (await res.json()) as { ok?: boolean; message?: string; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || 'Failed to dispatch password reset email.');
  }
  return payload.message || 'Password reset email sent.';
}
