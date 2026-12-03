import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateId, normalizePhoneKey, toIsoString } from '../lib/utils';
import type {
  AcademicYear,
  AppNotification,
  AssessmentComponent,
  AttendanceRecord,
  AuditLog,
  BillingCycle,
  BoardingHouse,
  BookIssue,
  ChartAccount,
  ClassRoom,
  Employee,
  Exam,
  ExpenseRecord,
  FeeStructure,
  GradeBand,
  Guardian,
  InventoryAsset,
  Invoice,
  JournalEntry,
  LearningMaterial,
  LibraryBook,
  ModuleKey,
  PatronageLead,
  PaymentRecord,
  PayrollRun,
  PlatformPricingRules,
  PortalInvite,
  PricingModelType,
  RolePermission,
  School,
  SchoolMember,
  SchoolType,
  SmsLog,
  Student,
  StudentMark,
  Subject,
  SubscriptionPlanConfig,
  SubscriptionPlanId,
  SupportTicket,
  Term,
  TimetableSlot,
  TransportVehicle,
  UserProfile,
  WelfareClinicRecord,
} from '../types/edugap';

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

  // In hybrid or per_student mode, charge monthly rate per active module (or extra modules beyond plan)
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

function normalizeDoc<T>(id: string, raw: Record<string, unknown>): T {
  const converted: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'createdAt' || k === 'updatedAt') {
      converted[k] = toIsoString(v);
    } else {
      converted[k] = v;
    }
  }
  return converted as T;
}

export async function getPlatformConfig(): Promise<{
  plans: SubscriptionPlanConfig[];
  pricingRules: PlatformPricingRules;
  announcements: { id: string; title: string; body: string; createdAt: string }[];
  defaultTrialDays: number;
}> {
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'global'));
    if (snap.exists()) {
      const data = snap.data() as {
        plans?: SubscriptionPlanConfig[];
        pricingRules?: Partial<PlatformPricingRules>;
        announcements?: { id: string; title: string; body: string; createdAt: string }[];
        defaultTrialDays?: number;
      };
      return {
        plans: data.plans?.length ? data.plans : DEFAULT_SUBSCRIPTION_PLANS,
        pricingRules: {
          ...DEFAULT_PLATFORM_PRICING_RULES,
          ...(data.pricingRules || {}),
          moduleMonthlyPricesGhs: {
            ...DEFAULT_PLATFORM_PRICING_RULES.moduleMonthlyPricesGhs,
            ...(data.pricingRules?.moduleMonthlyPricesGhs || {}),
          },
        },
        announcements: data.announcements || [],
        defaultTrialDays: data.defaultTrialDays ?? 14,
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
  const path = 'platformConfig/global';
  try {
    await setDoc(doc(db, 'platformConfig', 'global'), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const userSyncInFlight = new Map<string, Promise<UserProfile>>();

export async function syncUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<UserProfile> {
  const inFlight = userSyncInFlight.get(params.uid);
  if (inFlight) {
    return inFlight;
  }

  const syncTask = (async (): Promise<UserProfile> => {
    const path = `users/${params.uid}`;
    try {
      const userRef = doc(db, 'users', params.uid);
      const snap = await getDoc(userRef);
      const isAdminEmail = params.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
      if (snap.exists()) {
        const existing = snap.data() as UserProfile;
        return {
          ...existing,
          createdAt: toIsoString(existing.createdAt),
          updatedAt: toIsoString(existing.updatedAt),
        };
      }

      const newProfile: Record<string, unknown> = {
        uid: params.uid,
        email: params.email,
        displayName: params.displayName || params.email.split('@')[0] || 'EDUGAP User',
        role: isAdminEmail ? 'Platform Super Admin' : 'Unassigned',
        schoolId: isAdminEmail ? 'platform' : '',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(userRef, newProfile);
      } catch (writeErr) {
        // If a concurrent listener/tab created the user document just before setDoc, return it cleanly
        const retrySnap = await getDoc(userRef).catch(() => null);
        if (retrySnap?.exists()) {
          const existing = retrySnap.data() as UserProfile;
          return {
            ...existing,
            createdAt: toIsoString(existing.createdAt),
            updatedAt: toIsoString(existing.updatedAt),
          };
        }
        throw writeErr;
      }

      if (isAdminEmail) {
        await setDoc(doc(db, 'admins', params.uid), {
          uid: params.uid,
          email: params.email,
          displayName: params.displayName || 'Platform Super Admin',
          role: 'Platform Super Admin',
          schoolId: 'platform',
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return {
        uid: params.uid,
        email: params.email,
        displayName: String(newProfile.displayName),
        role: String(newProfile.role),
        schoolId: String(newProfile.schoolId),
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  })();

  userSyncInFlight.set(params.uid, syncTask);
  try {
    return await syncTask;
  } finally {
    userSyncInFlight.delete(params.uid);
  }
}

export async function updateUserSchoolBinding(
  uid: string,
  schoolId: string,
  displayName?: string,
  role?: string
) {
  const path = `users/${uid}`;
  try {
    const updates: Record<string, unknown> = {
      schoolId,
      updatedAt: serverTimestamp(),
    };
    if (displayName) updates.displayName = displayName;
    if (role) updates.role = role;
    await updateDoc(doc(db, 'users', uid), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getSchoolMemberProfile(schoolId: string, uid: string): Promise<SchoolMember | null> {
  if (!schoolId || schoolId === 'platform' || !uid) return null;
  const path = `schools/${schoolId}/members/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'schools', schoolId, 'members', uid));
    return snap.exists() ? normalizeDoc<SchoolMember>(snap.id, snap.data()) : null;
  } catch (error) {
    console.warn(`Could not read member profile at ${path}:`, error);
    return null;
  }
}

export async function listSchoolMembers(schoolId: string): Promise<SchoolMember[]> {
  try {
    const q = query(collection(db, 'schools', schoolId, 'members'), where('schoolId', '==', schoolId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDoc<SchoolMember>(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `schools/${schoolId}/members`);
  }
}

export async function updateSchoolMemberProfile(
  schoolId: string,
  memberUid: string,
  updates: Partial<SchoolMember>
) {
  const path = `schools/${schoolId}/members/${memberUid}`;
  try {
    const { createdAt: _c, id: _i, schoolId: _s, uid: _u, ...safeUpdates } = updates as Record<string, unknown>;
    await updateDoc(doc(db, 'schools', schoolId, 'members', memberUid), safeUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function extractInviteCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('http://') || trimmed.includes('https://') || trimmed.includes('?invite=')) {
      const urlStr = trimmed.startsWith('http') ? trimmed : `https://edugap.local/${trimmed.replace(/^\/+/, '')}`;
      const u = new URL(urlStr);
      const param = u.searchParams.get('invite');
      if (param) return param.trim();
    }
  } catch {
    // fallback to raw token
  }
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function getPortalInviteById(rawInviteId: string): Promise<PortalInvite | null> {
  const inviteId = extractInviteCode(rawInviteId);
  if (!inviteId) return null;
  try {
    const snap = await getDoc(doc(db, 'portalInvites', inviteId));
    if (snap.exists()) {
      return normalizeDoc<PortalInvite>(snap.id, snap.data());
    }
    const lowerSnap = await getDoc(doc(db, 'portalInvites', inviteId.toLowerCase()));
    return lowerSnap.exists() ? normalizeDoc<PortalInvite>(lowerSnap.id, lowerSnap.data()) : null;
  } catch (error) {
    console.warn('Invite lookup failed:', error);
    return null;
  }
}

export async function listSchoolPortalInvites(schoolId: string): Promise<PortalInvite[]> {
  try {
    const q = query(collection(db, 'portalInvites'), where('schoolId', '==', schoolId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDoc<PortalInvite>(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'portalInvites');
  }
}

export async function revokePortalInvite(inviteId: string) {
  try {
    await updateDoc(doc(db, 'portalInvites', inviteId), { status: 'revoked' });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `portalInvites/${inviteId}`);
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
}): Promise<{ status: SmsLog['status']; error?: string; creditsUsed: number }> {
  const cleanedSenderId = (params.senderId || params.school.smsSenderId || 'EDUGAP')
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
    const payload = (await res.json()) as { configured?: boolean; error?: string; status?: string };
    logStatus = res.ok
      ? 'delivered'
      : payload.configured === false
        ? 'requires_credentials'
        : 'failed';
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
      message: params.logPreviewMessage,
      senderId: cleanedSenderId,
      creditsUsed,
      status: logStatus,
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
}): Promise<{ invite: PortalInvite; signupUrl: string; smsResult?: { status: SmsLog['status']; error?: string } }> {
  const inviteId = generateId('inv');
  const inviteCode = inviteId;
  const payload: Record<string, unknown> = {
    id: inviteId,
    inviteCode,
    schoolId: params.school.id,
    schoolName: params.school.name,
    schoolCode: params.school.schoolCode,
    role: params.role,
    targetName: params.targetName.trim(),
    status: 'pending',
    createdByUid: params.createdByUid,
    createdAt: serverTimestamp(),
  };
  if (params.targetPhone?.trim()) payload.targetPhone = params.targetPhone.trim();
  if (params.targetEmail?.trim()) payload.targetEmail = params.targetEmail.trim();
  if (params.linkedStudentIds && params.linkedStudentIds.length > 0) {
    payload.linkedStudentIds = params.linkedStudentIds;
  }
  if (params.employeeId?.trim()) payload.employeeId = params.employeeId.trim();

  try {
    await setDoc(doc(db, 'portalInvites', inviteId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `portalInvites/${inviteId}`);
  }

  const origin = params.appOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const signupUrl = `${origin}/?invite=${inviteId}`;

  let smsResult: { status: SmsLog['status']; error?: string } | undefined;
  if (params.sendSms && params.targetPhone?.trim()) {
    const text = `Hello ${params.targetName.trim()}, you have been invited to ${params.school.name} (${params.role} Portal) on EDUGAP. Sign up via: ${signupUrl} (Invite Code: ${inviteId})`;
    smsResult = await sendSchoolSmsDispatch({
      school: params.school,
      recipients: [params.targetPhone.trim()],
      message: text,
      category: 'portal_invite',
      logPreviewMessage: text,
      logRecipientCount: 1,
      logRecipientsPreview: params.targetPhone.trim(),
    });
  }

  const invite: PortalInvite = {
    id: inviteId,
    inviteCode,
    schoolId: params.school.id,
    schoolName: params.school.name,
    schoolCode: params.school.schoolCode,
    role: params.role,
    targetName: params.targetName.trim(),
    targetPhone: params.targetPhone?.trim(),
    targetEmail: params.targetEmail?.trim(),
    linkedStudentIds: params.linkedStudentIds,
    employeeId: params.employeeId?.trim(),
    status: 'pending',
    createdByUid: params.createdByUid,
    createdAt: new Date().toISOString(),
  };
  return { invite, signupUrl, smsResult };
}

export async function createOrUpdateParentInviteOnStudentAdmission(params: {
  school: School;
  studentId: string;
  studentFullName: string;
  className: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail?: string;
  createdByUid: string;
}): Promise<{
  inviteId: string;
  signupUrl: string;
  alreadyActiveParent: boolean;
  smsStatus: SmsLog['status'];
  smsError?: string;
}> {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const phoneKey = normalizePhoneKey(params.guardianPhone);

  // 1. Check if a Parent SchoolMember is already active in this school for the same phone or email
  let existingParentMember: SchoolMember | null = null;
  try {
    const members = await listSchoolMembers(params.school.id);
    existingParentMember =
      members.find(
        (m) =>
          m.role === 'Parent' &&
          ((phoneKey && m.phone && normalizePhoneKey(m.phone) === phoneKey) ||
            (params.guardianEmail && m.email.toLowerCase() === params.guardianEmail.toLowerCase()))
      ) || null;
  } catch {
    existingParentMember = null;
  }

  if (existingParentMember) {
    const mergedIds = Array.from(
      new Set([...(existingParentMember.linkedStudentIds || []), params.studentId])
    );
    await updateDoc(doc(db, 'schools', params.school.id, 'members', existingParentMember.uid), {
      linkedStudentIds: mergedIds,
    });
    const portalUrl = `${origin}/?role=Parent&school=${params.school.schoolCode}`;
    const smsText = `Dear ${params.guardianName}, ${params.studentFullName} (${params.className}) has been registered at ${params.school.name} and linked to your Parent Portal. Sign in at ${portalUrl} to view your children.`;
    const smsRes = await sendSchoolSmsDispatch({
      school: params.school,
      recipients: [params.guardianPhone],
      message: smsText,
      category: 'parent_child_linked',
      logPreviewMessage: smsText,
      logRecipientCount: 1,
      logRecipientsPreview: params.guardianPhone,
    });
    return {
      inviteId: existingParentMember.inviteId || '',
      signupUrl: portalUrl,
      alreadyActiveParent: true,
      smsStatus: smsRes.status,
      smsError: smsRes.error,
    };
  }

  // 2. Reuse pending Parent PortalInvite for the same phone so multi-child parents link all children
  let existingPendingInvite: PortalInvite | null = null;
  try {
    const invites = await listSchoolPortalInvites(params.school.id);
    existingPendingInvite =
      invites.find(
        (inv) =>
          inv.role === 'Parent' &&
          inv.status === 'pending' &&
          phoneKey &&
          inv.targetPhone &&
          normalizePhoneKey(inv.targetPhone) === phoneKey
      ) || null;
  } catch {
    existingPendingInvite = null;
  }

  let inviteId = '';
  if (existingPendingInvite) {
    inviteId = existingPendingInvite.id;
    const mergedIds = Array.from(
      new Set([...(existingPendingInvite.linkedStudentIds || []), params.studentId])
    );
    await updateDoc(doc(db, 'portalInvites', inviteId), {
      linkedStudentIds: mergedIds,
      targetName: params.guardianName.trim(),
      ...(params.guardianEmail?.trim() ? { targetEmail: params.guardianEmail.trim() } : {}),
    });
  } else {
    const created = await createPortalInvite({
      school: params.school,
      role: 'Parent',
      targetName: params.guardianName,
      targetPhone: params.guardianPhone,
      targetEmail: params.guardianEmail,
      linkedStudentIds: [params.studentId],
      createdByUid: params.createdByUid,
      sendSms: false,
    });
    inviteId = created.invite.id;
  }

  const signupUrl = `${origin}/?invite=${inviteId}`;
  const smsText = `Dear ${params.guardianName}, ${params.studentFullName} (${params.className}) has been registered at ${params.school.name}. Sign up to view only your child's portal: ${signupUrl} (Code: ${inviteId})`;

  const smsRes = await sendSchoolSmsDispatch({
    school: params.school,
    recipients: [params.guardianPhone],
    message: smsText,
    category: 'parent_signup_invite',
    logPreviewMessage: smsText,
    logRecipientCount: 1,
    logRecipientsPreview: params.guardianPhone,
  });

  return {
    inviteId,
    signupUrl,
    alreadyActiveParent: false,
    smsStatus: smsRes.status,
    smsError: smsRes.error,
  };
}

export async function claimPortalInvite(params: {
  inviteId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<{ invite: PortalInvite; school: School | null; member: SchoolMember }> {
  const invite = await getPortalInviteById(params.inviteId);
  if (!invite) {
    throw new Error('Invitation code or link was not found. Please request a fresh invite from your School Administrator.');
  }
  if (invite.status === 'revoked') {
    throw new Error('This portal invitation has been revoked by the School Administrator.');
  }
  if (invite.status === 'claimed' && invite.claimedByUid && invite.claimedByUid !== params.uid) {
    throw new Error('This invitation link has already been claimed by another account.');
  }

  const memberRef = doc(db, 'schools', invite.schoolId, 'members', params.uid);
  const existingMemberSnap = await getDoc(memberRef).catch(() => null);
  const existingMemberData = existingMemberSnap?.exists()
    ? (existingMemberSnap.data() as Partial<SchoolMember>)
    : null;

  if (invite.status === 'claimed' && invite.claimedByUid === params.uid && existingMemberSnap?.exists() && existingMemberData) {
    const school = await getSchoolById(invite.schoolId);
    const member: SchoolMember = {
      id: params.uid,
      schoolId: invite.schoolId,
      uid: params.uid,
      email: existingMemberData.email || params.email,
      displayName: existingMemberData.displayName || params.displayName,
      phone: existingMemberData.phone || invite.targetPhone,
      role: existingMemberData.role || invite.role,
      linkedStudentIds: existingMemberData.linkedStudentIds || invite.linkedStudentIds || [],
      employeeId: existingMemberData.employeeId || invite.employeeId,
      inviteId: invite.id,
      status: existingMemberData.status || 'active',
      createdAt: toIsoString(existingMemberData.createdAt),
    };
    return { invite, school, member };
  }

  const mergedStudentIds = Array.from(
    new Set([...(existingMemberData?.linkedStudentIds || []), ...(invite.linkedStudentIds || [])])
  );

  const batch = writeBatch(db);
  if (invite.status === 'pending') {
    batch.update(doc(db, 'portalInvites', invite.id), {
      status: 'claimed',
      claimedByUid: params.uid,
      claimedByEmail: params.email,
      claimedAt: new Date().toISOString(),
    });
  }

  const resolvedDisplayName = params.displayName || invite.targetName || params.email.split('@')[0];
  if (existingMemberSnap?.exists()) {
    batch.update(memberRef, {
      displayName: resolvedDisplayName,
      email: params.email,
      role: invite.role,
      linkedStudentIds: mergedStudentIds,
      ...(invite.employeeId ? { employeeId: invite.employeeId } : {}),
      ...(invite.targetPhone ? { phone: invite.targetPhone } : {}),
      inviteId: invite.id,
      status: 'active',
    });
  } else {
    batch.set(memberRef, {
      id: params.uid,
      schoolId: invite.schoolId,
      uid: params.uid,
      email: params.email,
      displayName: resolvedDisplayName,
      ...(invite.targetPhone ? { phone: invite.targetPhone } : {}),
      role: invite.role,
      linkedStudentIds: mergedStudentIds,
      ...(invite.employeeId ? { employeeId: invite.employeeId } : {}),
      inviteId: invite.id,
      status: 'active',
      createdAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'users', params.uid), {
    displayName: resolvedDisplayName,
    schoolId: invite.schoolId,
    role: invite.role,
    linkedStudentIds: mergedStudentIds,
    employeeId: invite.employeeId || existingMemberData?.employeeId || '',
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `portalInvites/${invite.id}`);
  }

  const school = await getSchoolById(invite.schoolId);
  const member: SchoolMember = {
    id: params.uid,
    schoolId: invite.schoolId,
    uid: params.uid,
    email: params.email,
    displayName: resolvedDisplayName,
    phone: invite.targetPhone,
    role: invite.role,
    linkedStudentIds: mergedStudentIds,
    employeeId: invite.employeeId,
    inviteId: invite.id,
    status: 'active',
    createdAt: new Date().toISOString(),
  };

  return { invite: { ...invite, status: 'claimed', claimedByUid: params.uid }, school, member };
}

export async function registerSchoolTenant(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  schoolInput: Omit<
    School,
    | 'id'
    | 'schoolCode'
    | 'ownerUid'
    | 'approved'
    | 'subscriptionStatus'
    | 'trialEndsAt'
    | 'subscriptionExpiresAt'
    | 'graceDays'
    | 'smsCredits'
    | 'createdAt'
    | 'updatedAt'
  >;
  initialSetup: {
    academicYearName: string;
    academicYearStart: string;
    academicYearEnd: string;
    termName: string;
    termStart: string;
    termEnd: string;
    reopeningDate: string;
    classes: { name: string; arms: string[]; capacity: number }[];
    subjects?: { code: string; name: string; department: string; isCore: boolean }[];
    feeTemplates: { name: string; category: FeeStructure['category']; amount: number }[];
  };
}): Promise<School> {
  const schoolId = generateId('sch');
  const schoolCode = `EDG-${params.schoolInput.country.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
  const now = new Date();
  const trialEnds = new Date(now.getTime() + 14 * 86400000).toISOString().slice(0, 10);
  const expires = new Date(now.getTime() + 30 * 86400000).toISOString().slice(0, 10);

  const yearId = generateId('yr');
  const termId = generateId('trm');

  const schoolDoc: Record<string, unknown> = {
    ...params.schoolInput,
    id: schoolId,
    schoolCode,
    ownerUid: params.ownerUid,
    approved: true,
    subscriptionStatus: 'trial',
    trialEndsAt: trialEnds,
    subscriptionExpiresAt: expires,
    graceDays: 7,
    smsCredits: 100,
    activeAcademicYearId: yearId,
    activeTermId: termId,
    reopeningDate: params.initialSetup.reopeningDate,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'schools', schoolId), schoolDoc);

    await setDoc(doc(db, 'schools', schoolId, 'members', params.ownerUid), {
      id: params.ownerUid,
      schoolId,
      uid: params.ownerUid,
      email: params.ownerEmail,
      displayName: params.ownerName || params.schoolInput.headteacherName,
      role: 'School Administrator',
      status: 'active',
      createdAt: serverTimestamp(),
    });

    const batch = writeBatch(db);

    batch.set(doc(db, 'schools', schoolId, 'academicYears', yearId), {
      id: yearId,
      schoolId,
      name: params.initialSetup.academicYearName,
      startDate: params.initialSetup.academicYearStart,
      endDate: params.initialSetup.academicYearEnd,
      isCurrent: true,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'schools', schoolId, 'terms', termId), {
      id: termId,
      schoolId,
      academicYearId: yearId,
      name: params.initialSetup.termName,
      startDate: params.initialSetup.termStart,
      endDate: params.initialSetup.termEnd,
      reopeningDate: params.initialSetup.reopeningDate,
      isCurrent: true,
      createdAt: serverTimestamp(),
    });

    params.initialSetup.classes.forEach((cls, idx) => {
      const cid = generateId('cls');
      batch.set(doc(db, 'schools', schoolId, 'classes', cid), {
        id: cid,
        schoolId,
        name: cls.name,
        levelOrder: idx + 1,
        arms: cls.arms.length ? cls.arms : ['A'],
        capacity: cls.capacity || 40,
        createdAt: serverTimestamp(),
      });
    });

    (params.initialSetup.subjects || []).forEach((subj) => {
      const sid = generateId('sub');
      batch.set(doc(db, 'schools', schoolId, 'subjects', sid), {
        id: sid,
        schoolId,
        code: subj.code,
        name: subj.name,
        department: subj.department,
        isCore: subj.isCore,
        createdAt: serverTimestamp(),
      });
    });

    params.initialSetup.feeTemplates.forEach((fee) => {
      const fid = generateId('fee');
      batch.set(doc(db, 'schools', schoolId, 'feeStructures', fid), {
        id: fid,
        schoolId,
        name: fee.name,
        category: fee.category,
        amount: fee.amount,
        boardingStatus: 'All',
        termId,
        academicYearId: yearId,
        createdAt: serverTimestamp(),
      });
    });

    // Default double-entry Chart of Accounts
    const defaultAccounts: Omit<ChartAccount, 'id' | 'schoolId'>[] = [
      { code: '1010', name: 'Cash on Hand', type: 'Asset', balance: 0 },
      { code: '1020', name: 'School Bank Account', type: 'Asset', balance: 0 },
      { code: '1030', name: 'Mobile Money Clearing (MoMo)', type: 'Asset', balance: 0 },
      { code: '1200', name: 'Accounts Receivable (Student Fees)', type: 'Asset', balance: 0 },
      { code: '2010', name: 'Accounts Payable (Suppliers)', type: 'Liability', balance: 0 },
      { code: '3010', name: 'Accumulated School Fund', type: 'Equity', balance: 0 },
      { code: '4010', name: 'Tuition & Academic Fee Income', type: 'Income', balance: 0 },
      { code: '4020', name: 'PTA, Boarding & Other Levies', type: 'Income', balance: 0 },
      { code: '5010', name: 'Staff Salaries & Payroll Expense', type: 'Expense', balance: 0 },
      { code: '5020', name: 'Utilities, Supplies & Operations', type: 'Expense', balance: 0 },
    ];
    defaultAccounts.forEach((acct) => {
      const aid = generateId('coa');
      batch.set(doc(db, 'schools', schoolId, 'chartOfAccounts', aid), {
        id: aid,
        schoolId,
        ...acct,
        createdAt: serverTimestamp(),
      });
    });

    const auditId = generateId('aud');
    batch.set(doc(db, 'schools', schoolId, 'auditLogs', auditId), {
      id: auditId,
      schoolId,
      userUid: params.ownerUid,
      userEmail: params.ownerEmail,
      action: 'SCHOOL_REGISTERED',
      entity: 'schools',
      recordId: schoolId,
      summary: `Registered tenant ${params.schoolInput.name} (${schoolCode})`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    await updateUserSchoolBinding(params.ownerUid, schoolId, params.ownerName, 'School Administrator');

    return {
      ...(schoolDoc as unknown as School),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `schools/${schoolId}`);
  }
}

export async function listAllSchoolsForAdmin(): Promise<School[]> {
  try {
    const snap = await getDocs(collection(db, 'schools'));
    return snap.docs.map((d) => normalizeDoc<School>(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'schools');
  }
}

export async function listOwnedSchools(ownerUid: string): Promise<School[]> {
  try {
    const q = query(collection(db, 'schools'), where('ownerUid', '==', ownerUid));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDoc<School>(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'schools');
  }
}

export async function getSchoolById(schoolId: string): Promise<School | null> {
  if (!schoolId || schoolId === 'platform') return null;
  try {
    const snap = await getDoc(doc(db, 'schools', schoolId));
    return snap.exists() ? normalizeDoc<School>(snap.id, snap.data()) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `schools/${schoolId}`);
  }
}

export async function updateSchoolProfile(schoolId: string, updates: Partial<School>) {
  try {
    const { createdAt: _c, id: _i, ...rest } = updates as Record<string, unknown>;
    await updateDoc(doc(db, 'schools', schoolId), {
      ...rest,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `schools/${schoolId}`);
  }
}

export async function updateSchoolCustomPrice(schoolId: string, customPriceGhs: number | null) {
  try {
    await updateDoc(doc(db, 'schools', schoolId), {
      customSubscriptionPriceGhs:
        customPriceGhs === null ? deleteField() : Math.max(0, Number(customPriceGhs)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `schools/${schoolId}`);
  }
}

export function subscribeSchoolDoc(
  schoolId: string,
  onData: (school: School | null) => void
): Unsubscribe {
  const path = `schools/${schoolId}`;
  return onSnapshot(
    doc(db, 'schools', schoolId),
    (snap) => {
      onData(snap.exists() ? normalizeDoc<School>(snap.id, snap.data()) : null);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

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
  const batch = writeBatch(db);
  rows.forEach((subj) => {
    const sid = generateId('sub');
    const payload: Record<string, unknown> = {
      id: sid,
      schoolId,
      code: subj.code,
      name: subj.name,
      department: subj.department || 'General',
      isCore: subj.isCore,
      createdAt: serverTimestamp(),
    };
    if (subj.teacherId) payload.teacherId = subj.teacherId;
    if (subj.teacherIds && subj.teacherIds.length > 0) payload.teacherIds = subj.teacherIds;
    if (subj.classIds && subj.classIds.length > 0) payload.classIds = subj.classIds;
    batch.set(doc(db, 'schools', schoolId, 'subjects', sid), payload);
  });
  try {
    await batch.commit();
    return rows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `schools/${schoolId}/subjects`);
  }
}

export function subscribeSchoolSubcollection<T>(
  schoolId: string,
  subcollection: string,
  onData: (items: T[]) => void
): Unsubscribe {
  const path = `schools/${schoolId}/${subcollection}`;
  const q = query(collection(db, 'schools', schoolId, subcollection), where('schoolId', '==', schoolId));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => normalizeDoc<T>(d.id, d.data()));
      onData(rows);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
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
  if (cleanIds.length === 0) {
    onData([]);
    return () => {};
  }

  const chunks: string[][] = [];
  for (let i = 0; i < cleanIds.length; i += 10) {
    chunks.push(cleanIds.slice(i, i + 10));
  }

  const chunkResults = new Map<number, T[]>();
  const path = `schools/${schoolId}/${subcollection}`;
  const unsubs = chunks.map((chunk, idx) => {
    const constraints = [
      where('schoolId', '==', schoolId),
      ...(extraTypeStudent ? [where('type', '==', 'student')] : []),
      where(studentField, 'in', chunk),
    ];
    const q = query(collection(db, 'schools', schoolId, subcollection), ...constraints);
    return onSnapshot(
      q,
      (snap) => {
        chunkResults.set(idx, snap.docs.map((d) => normalizeDoc<T>(d.id, d.data())));
        const merged: T[] = [];
        chunkResults.forEach((arr) => merged.push(...arr));
        onData(merged);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
  });

  return () => unsubs.forEach((u) => u());
}

export function subscribeParentComplaints<T>(
  schoolId: string,
  actorUid: string,
  canViewAllSchoolComplaints: boolean,
  onData: (items: T[]) => void
): Unsubscribe {
  const path = `schools/${schoolId}/complaints`;
  const q = canViewAllSchoolComplaints
    ? query(collection(db, 'schools', schoolId, 'complaints'), where('schoolId', '==', schoolId))
    : query(
        collection(db, 'schools', schoolId, 'complaints'),
        where('schoolId', '==', schoolId),
        where('submittedByUid', '==', actorUid)
      );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => normalizeDoc<T>(d.id, d.data()));
      onData(rows);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function createTenantRecord<T extends Record<string, unknown>>(
  schoolId: string,
  subcollection: string,
  record: T,
  customId?: string
): Promise<string> {
  const id = customId || generateId(subcollection.slice(0, 3));
  const path = `schools/${schoolId}/${subcollection}/${id}`;
  try {
    await setDoc(doc(db, 'schools', schoolId, subcollection, id), {
      ...record,
      id,
      schoolId,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTenantRecord(
  schoolId: string,
  subcollection: string,
  recordId: string,
  updates: Record<string, unknown>
) {
  const path = `schools/${schoolId}/${subcollection}/${recordId}`;
  try {
    const { createdAt: _c, id: _i, schoolId: _s, ...safeUpdates } = updates;
    await updateDoc(doc(db, 'schools', schoolId, subcollection, recordId), safeUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTenantRecord(schoolId: string, subcollection: string, recordId: string) {
  const path = `schools/${schoolId}/${subcollection}/${recordId}`;
  try {
    await deleteDoc(doc(db, 'schools', schoolId, subcollection, recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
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

// Atomic Fee Invoice Generation + Receivable Journal Entry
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

  // Post Double-Entry Journal: Debit 1200 Accounts Receivable, Credit 4010 Tuition Income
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

// Atomic Fee Payment Recording with Idempotency + Double-Entry Journal
export async function recordVerifiedFeePayment(params: {
  schoolId: string;
  invoice: Invoice;
  amount: number;
  method: PaymentRecord['method'];
  reference: string;
  idempotencyKey: string;
  receivedBy: string;
  actorUid: string;
  actorEmail: string;
  verifiedStatus: 'verified' | 'pending';
}) {
  const existingQ = query(
    collection(db, 'schools', params.schoolId, 'payments'),
    where('schoolId', '==', params.schoolId),
    where('idempotencyKey', '==', params.idempotencyKey)
  );
  const existingSnap = await getDocs(existingQ);
  if (!existingSnap.empty) {
    throw new Error('Duplicate payment reference detected. Transaction blocked by idempotency guard.');
  }

  const payId = generateId('pay');
  const invRef = doc(db, 'schools', params.schoolId, 'invoices', params.invoice.id);
  const payRef = doc(db, 'schools', params.schoolId, 'payments', payId);

  await runTransaction(db, async (tx) => {
    const invSnap = await tx.get(invRef);
    if (!invSnap.exists()) throw new Error('Invoice not found.');
    const invData = invSnap.data() as Invoice;

    tx.set(payRef, {
      id: payId,
      schoolId: params.schoolId,
      reference: params.reference,
      idempotencyKey: params.idempotencyKey,
      invoiceId: params.invoice.id,
      studentId: params.invoice.studentId,
      amount: params.amount,
      method: params.method,
      status: params.verifiedStatus,
      receivedBy: params.receivedBy,
      paidAt: new Date().toISOString(),
      createdAt: serverTimestamp(),
    });

    if (params.verifiedStatus === 'verified') {
      const nextPaid = Number(invData.paidAmount || 0) + params.amount;
      const nextBalance = Number(invData.totalAmount || 0) - nextPaid;
      const nextStatus: Invoice['status'] =
        nextBalance < 0 ? 'overpaid' : nextBalance === 0 ? 'paid' : 'partial';

      tx.update(invRef, {
        paidAmount: nextPaid,
        balance: nextBalance,
        status: nextStatus,
      });
    }
  });

  if (params.verifiedStatus === 'verified') {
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

// Strict Financial Control: Reverse Payment with Audit Trail (never silent delete)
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
  const payRef = doc(db, 'schools', params.schoolId, 'payments', params.payment.id);
  const invRef = doc(db, 'schools', params.schoolId, 'invoices', params.payment.invoiceId);

  await runTransaction(db, async (tx) => {
    const invSnap = await tx.get(invRef);
    tx.update(payRef, {
      status: 'reversed',
      reversedReason: params.reason,
      reversedBy: params.actorEmail,
    });
    if (invSnap.exists() && params.payment.status === 'verified') {
      const inv = invSnap.data() as Invoice;
      const nextPaid = Math.max(0, Number(inv.paidAmount || 0) - params.payment.amount);
      const nextBalance = Number(inv.totalAmount || 0) - nextPaid;
      const nextStatus: Invoice['status'] = nextPaid === 0 ? 'unpaid' : nextBalance <= 0 ? 'paid' : 'partial';
      tx.update(invRef, {
        paidAmount: nextPaid,
        balance: nextBalance,
        status: nextStatus,
      });
    }
  });

  if (params.payment.status === 'verified') {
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

// Support tickets across tenants
export async function listSupportTickets(schoolId?: string): Promise<SupportTicket[]> {
  try {
    const q = schoolId
      ? query(collection(db, 'supportTickets'), where('schoolId', '==', schoolId))
      : query(collection(db, 'supportTickets'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDoc<SupportTicket>(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'supportTickets');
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
    await setDoc(doc(db, 'supportTickets', id), {
      id,
      schoolId: params.schoolId,
      schoolName: params.schoolName,
      subject: params.subject,
      message: params.message,
      priority: params.priority,
      status: 'open',
      createdByUid: params.createdByUid,
      createdByEmail: params.createdByEmail,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `supportTickets/${id}`);
  }
}

export async function updateSupportTicketStatus(ticketId: string, status: SupportTicket['status']) {
  try {
    await updateDoc(doc(db, 'supportTickets', ticketId), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `supportTickets/${ticketId}`);
  }
}

// Explicit Test Sandbox Seeder for verifying multi-tenant isolation & live workflows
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

  const batch = writeBatch(db);
  let effectiveSubjects = [...subjects];
  if (effectiveSubjects.length === 0) {
    const defaults = [
      { code: 'ENG101', name: 'English Language', department: 'Languages', isCore: true },
      { code: 'MTH101', name: 'Core Mathematics', department: 'Mathematics', isCore: true },
      { code: 'SCI101', name: 'Integrated Science', department: 'Sciences', isCore: true },
    ];
    effectiveSubjects = defaults.map((d) => {
      const sid = generateId('sub');
      batch.set(doc(db, 'schools', school.id, 'subjects', sid), {
        id: sid,
        schoolId: school.id,
        ...d,
        createdAt: serverTimestamp(),
      });
      return { id: sid, schoolId: school.id, ...d };
    });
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

  sampleStudents.forEach((s) => {
    batch.set(doc(db, 'schools', school.id, 'students', s.id), { ...s, createdAt: serverTimestamp() });
  });

  const gId = generateId('grd');
  batch.set(doc(db, 'schools', school.id, 'guardians', gId), {
    id: gId,
    schoolId: school.id,
    fullName: 'Mr. Kofi Mensah',
    relationship: 'Father',
    phone: '0244123456',
    email: 'kofi.mensah@example.com',
    address: 'Plot 14, East Legon, Accra',
    occupation: 'Civil Engineer',
    studentIds: [stu1Id],
    createdAt: serverTimestamp(),
  });

  const emp1Id = generateId('emp');
  const emp2Id = generateId('emp');
  batch.set(doc(db, 'schools', school.id, 'employees', emp1Id), {
    id: emp1Id,
    schoolId: school.id,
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
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'schools', school.id, 'classes', classA.id), {
    classTeacherId: emp1Id,
  });
  batch.update(doc(db, 'schools', school.id, 'subjects', effectiveSubjects[0].id), {
    teacherId: emp1Id,
    classIds: [classA.id, ...(classB.id !== classA.id ? [classB.id] : [])],
  });
  batch.set(doc(db, 'schools', school.id, 'employees', emp2Id), {
    id: emp2Id,
    schoolId: school.id,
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
    createdAt: serverTimestamp(),
  });

  const examId = generateId('exm');
  batch.set(doc(db, 'schools', school.id, 'exams', examId), {
    id: examId,
    schoolId: school.id,
    academicYearId: school.activeAcademicYearId || '',
    termId: school.activeTermId || '',
    title: 'End of Term Examination',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    status: 'published',
    showPosition: true,
    createdAt: serverTimestamp(),
  });

  // Sample marks for Kwame & Ama
  [stu1Id, stu2Id].forEach((sid, sIdx) => {
    effectiveSubjects.slice(0, 3).forEach((subj, jIdx) => {
      const mid = generateId('mrk');
      const total = 74 + sIdx * 6 - jIdx * 4;
      const compScores: Record<string, number> = {};
      school.assessmentComponents.forEach((c) => {
        compScores[c.id] = Number(((total * c.weight) / 100).toFixed(1));
      });
      const { grade, remark } = computeGrade(total, school.gradingScale);
      batch.set(doc(db, 'schools', school.id, 'marks', mid), {
        id: mid,
        schoolId: school.id,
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
        createdAt: serverTimestamp(),
      });
    });
  });

  // Sample notification
  const notifId = generateId('ntf');
  batch.set(doc(db, 'schools', school.id, 'notifications', notifId), {
    id: notifId,
    schoolId: school.id,
    category: 'System',
    title: 'School Workspace Initialized',
    body: `Sample records created for ${school.name}. All modules are connected to Firestore.`,
    read: false,
    createdAt: serverTimestamp(),
  });

  await batch.commit();

  // Sample Invoice & Partial Payment using real accounting helpers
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
// PLATFORM SUPER ADMIN: SIGNED-UP USERS & PATRONAGE LEADS
// ============================================================

export async function listAllUsersForAdmin(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(collection(db, 'users'));
    return snap.docs
      .map((d) => normalizeDoc<UserProfile>(d.id, d.data()))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateUserStatusByAdmin(
  uid: string,
  status: 'active' | 'pending' | 'suspended'
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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
  billingCycle: BillingCycle;
  requestedModules: ModuleKey[];
  estimatedQuoteGhs: number;
  notes?: string;
  submittedByUid?: string;
}): Promise<PatronageLead> {
  const leadId = generateId('lead');
  const path = `patronageLeads/${leadId}`;
  const cleanPayload: Record<string, unknown> = {
    id: leadId,
    schoolName: params.schoolName.trim().slice(0, 180),
    schoolType: params.schoolType.slice(0, 80),
    contactName: params.contactName.trim().slice(0, 160),
    contactRole: (params.contactRole || 'Proprietor / Administrator').trim().slice(0, 80),
    email: params.email.trim().slice(0, 200),
    phone: params.phone.trim().slice(0, 40),
    country: (params.country || 'Ghana').trim().slice(0, 80),
    town: (params.town || '').trim().slice(0, 100),
    estimatedStudents: Math.max(0, Math.min(100000, Math.round(Number(params.estimatedStudents) || 0))),
    preferredPlan: params.preferredPlan,
    billingCycle: params.billingCycle,
    requestedModules: (params.requestedModules || []).slice(0, 20),
    estimatedQuoteGhs: Math.max(0, Number(params.estimatedQuoteGhs) || 0),
    status: 'new',
    createdAt: serverTimestamp(),
  };
  if (params.notes?.trim()) {
    cleanPayload.notes = params.notes.trim().slice(0, 2000);
  }
  if (params.submittedByUid?.trim()) {
    cleanPayload.submittedByUid = params.submittedByUid.trim().slice(0, 128);
  }

  try {
    await setDoc(doc(db, 'patronageLeads', leadId), cleanPayload);
    return {
      ...(cleanPayload as unknown as PatronageLead),
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listPatronageLeadsForAdmin(): Promise<PatronageLead[]> {
  try {
    const snap = await getDocs(collection(db, 'patronageLeads'));
    return snap.docs
      .map((d) => normalizeDoc<PatronageLead>(d.id, d.data()))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'patronageLeads');
  }
}

export async function updatePatronageLeadStatus(
  leadId: string,
  status: PatronageLead['status']
): Promise<void> {
  const path = `patronageLeads/${leadId}`;
  try {
    await updateDoc(doc(db, 'patronageLeads', leadId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Re-export types so callers stay clean
export type {
  AcademicYear,
  AppNotification,
  AttendanceRecord,
  AuditLog,
  BoardingHouse,
  BookIssue,
  ChartAccount,
  ClassRoom,
  Employee,
  Exam,
  ExpenseRecord,
  FeeStructure,
  Guardian,
  InventoryAsset,
  Invoice,
  JournalEntry,
  LearningMaterial,
  LibraryBook,
  PatronageLead,
  PaymentRecord,
  PayrollRun,
  PortalInvite,
  RolePermission,
  School,
  SchoolMember,
  SmsLog,
  Student,
  StudentMark,
  Subject,
  SupportTicket,
  Term,
  TimetableSlot,
  TransportVehicle,
  UserProfile,
  WelfareClinicRecord,
};
