import crypto from 'crypto';
import type express from 'express';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

const DEFAULT_OWNER_EMAIL = 'godsentbuz@gmail.com';

const DEFAULT_ASSESSMENT_COMPONENTS = [
  { id: 'cw', name: 'Classwork', weight: 15 },
  { id: 'hw', name: 'Homework', weight: 10 },
  { id: 'mid', name: 'Midterm / Project', weight: 25 },
  { id: 'exam', name: 'End of Term Exam', weight: 50 },
];

const DEFAULT_GRADING_SCALE = [
  { grade: 'A1', minScore: 80, maxScore: 100, remark: 'Excellent' },
  { grade: 'B2', minScore: 70, maxScore: 79, remark: 'Very Good' },
  { grade: 'B3', minScore: 65, maxScore: 69, remark: 'Good' },
  { grade: 'C4', minScore: 60, maxScore: 64, remark: 'Credit' },
  { grade: 'C5', minScore: 55, maxScore: 59, remark: 'Credit' },
  { grade: 'C6', minScore: 50, maxScore: 54, remark: 'Credit' },
  { grade: 'D7', minScore: 45, maxScore: 49, remark: 'Pass' },
  { grade: 'E8', minScore: 40, maxScore: 44, remark: 'Pass' },
  { grade: 'F9', minScore: 0, maxScore: 39, remark: 'Fail' },
];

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

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function getPlatformOwnerEmail(): string {
  return (process.env.PLATFORM_OWNER_EMAIL || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
}

export function getSupabaseAdminClient(): {
  ok: boolean;
  client?: SupabaseClient;
  url?: string;
  error?: string;
} {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) {
    return {
      ok: false,
      error: 'Supabase server configuration requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment secrets.',
    };
  }
  const client = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { ok: true, client, url };
}

function getSafeOrigin(req: express.Request): string {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(originHeader)) {
    return originHeader;
  }
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?/.test(appUrl) && appUrl !== 'MY_APP_URL') {
    return appUrl.replace(/\/+$/, '');
  }
  const host = typeof req.headers.host === 'string' ? req.headers.host : 'localhost:3000';
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

function normalizeSmsPhone(raw: string): string {
  const cleaned = String(raw || '').replace(/[^0-9+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('00') && cleaned.length > 10) return `+${cleaned.slice(2)}`;
  if (cleaned.startsWith('0') && cleaned.length === 10) return `+233${cleaned.slice(1)}`;
  if (cleaned.startsWith('233') && cleaned.length === 12) return `+${cleaned}`;
  return cleaned;
}

async function sendServerSms(params: {
  senderId?: string;
  recipient: string;
  message: string;
}): Promise<{ status: 'delivered' | 'requires_credentials' | 'failed'; detail: string }> {
  const apiKey = (process.env.ARKESEL_API_KEY || '').trim();
  const phone = normalizeSmsPhone(params.recipient);
  if (phone.length < 9 || phone.length > 16) {
    return { status: 'failed', detail: 'Invalid recipient phone number.' };
  }
  if (!apiKey) {
    return { status: 'requires_credentials', detail: 'ARKESEL_API_KEY is not configured.' };
  }
  const cleanSender = String(params.senderId || 'EDUGAP').replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11) || 'EDUGAP';
  const sandbox = process.env.ARKESEL_SANDBOX === 'true';
  try {
    const bodyPayload: Record<string, unknown> = {
      sender: cleanSender,
      message: params.message.slice(0, 918),
      recipients: [phone],
    };
    if (sandbox) bodyPayload.sandbox = true;
    const response = await fetch('https://sms.arkesel.com/api/v2/sms/send', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
    });
    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as { message?: string };
      return { status: 'failed', detail: errData.message || `Arkesel status ${response.status}` };
    }
    return { status: 'delivered', detail: sandbox ? 'Delivered (Sandbox)' : 'Delivered via Arkesel' };
  } catch (err) {
    return { status: 'failed', detail: err instanceof Error ? err.message : 'SMS dispatch error' };
  }
}

interface AuthContext {
  user: User;
  isPlatformAdmin: boolean;
  adminClient: SupabaseClient;
}

async function authenticateBearer(
  req: express.Request,
  res: express.Response
): Promise<AuthContext | null> {
  const adminRes = getSupabaseAdminClient();
  if (!adminRes.ok || !adminRes.client) {
    res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    return null;
  }
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication Bearer token is required.' });
    return null;
  }
  const { data, error } = await adminRes.client.auth.getUser(token);
  if (error || !data.user) {
    res.status(401).json({ error: error?.message || 'Invalid or expired Supabase session.' });
    return null;
  }
  if (!data.user.email_confirmed_at) {
    res.status(403).json({ error: 'Please verify your email address before continuing.' });
    return null;
  }

  const email = (data.user.email || '').toLowerCase();
  const isOwnerEmail = email === getPlatformOwnerEmail();
  const { data: adminRow } = await adminRes.client
    .from('platform_admins')
    .select('user_id, status')
    .eq('user_id', data.user.id)
    .maybeSingle();

  const isPlatformAdmin = isOwnerEmail || Boolean(adminRow && adminRow.status === 'active');
  return { user: data.user, isPlatformAdmin, adminClient: adminRes.client };
}

async function verifySchoolAdminAccess(
  client: SupabaseClient,
  schoolId: string,
  uid: string,
  isPlatformAdmin: boolean
): Promise<boolean> {
  if (isPlatformAdmin) return true;
  const { data: sch } = await client
    .from('schools')
    .select('id, approved, subscription_status, owner_uid')
    .eq('id', schoolId)
    .maybeSingle();
  if (!sch || sch.approved !== true || sch.subscription_status === 'suspended') {
    return false;
  }
  const { data: mem } = await client
    .from('school_members')
    .select('role, status')
    .eq('school_id', schoolId)
    .eq('uid', uid)
    .maybeSingle();
  if (!mem || mem.status !== 'active') return false;
  return [
    'School Proprietor',
    'Headteacher/Principal',
    'School Administrator',
    'Assistant Administrator',
  ].includes(String(mem.role));
}

function mapSchoolRowToModel(row: Record<string, unknown>): Record<string, unknown> {
  const extra = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
  return {
    ...extra,
    id: row.id,
    schoolCode: row.school_code,
    name: row.name,
    schoolType: row.school_type,
    ownerUid: row.owner_uid || extra.ownerUid || '',
    approved: Boolean(row.approved),
    subscriptionPlan: row.subscription_plan,
    subscriptionStatus: row.subscription_status,
    statusReason: row.status_reason ?? extra.statusReason,
    customSubscriptionPriceGhs:
      row.custom_subscription_price_ghs !== null && row.custom_subscription_price_ghs !== undefined
        ? Number(row.custom_subscription_price_ghs)
        : extra.customSubscriptionPriceGhs,
    approvalApplicationId: row.approval_application_id ?? extra.approvalApplicationId,
    adminActivationCompleted:
      row.admin_activation_completed !== undefined
        ? row.admin_activation_completed
        : extra.adminActivationCompleted,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProfileRowToModel(row: Record<string, unknown>): Record<string, unknown> {
  return {
    uid: row.uid,
    email: row.email,
    displayName: row.display_name || '',
    role: row.role || 'Unassigned',
    schoolId: row.school_id || '',
    linkedStudentIds: Array.isArray(row.linked_student_ids) ? row.linked_student_ids : [],
    employeeId: row.employee_id || '',
    status: row.status || 'active',
    mfaEnabled: Boolean(row.mfa_enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMemberRowToModel(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    schoolId: row.school_id,
    uid: row.uid,
    email: row.email,
    displayName: row.display_name || '',
    phone: row.phone || '',
    role: row.role,
    linkedStudentIds: Array.isArray(row.linked_student_ids) ? row.linked_student_ids : [],
    employeeId: row.employee_id || '',
    inviteId: row.invite_id || '',
    status: row.status || 'active',
    createdAt: row.created_at,
  };
}

function mapInviteRowToModel(row: Record<string, unknown>): Record<string, unknown> {
  const extra = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
  return {
    ...extra,
    id: row.id,
    inviteCode: row.invite_code,
    schoolId: row.school_id,
    schoolName: extra.schoolName || '',
    schoolCode: extra.schoolCode || '',
    role: row.role,
    inviteType: row.invite_type || 'direct',
    status: row.status,
    targetName: row.target_name,
    targetPhone: row.target_phone || undefined,
    targetEmail: row.target_email || undefined,
    linkedStudentIds: Array.isArray(row.linked_student_ids) ? row.linked_student_ids : [],
    employeeId: row.employee_id || undefined,
    expiresAt: row.expires_at || undefined,
    maxUses: row.max_uses ?? null,
    usageCount: row.usage_count ?? 0,
    requiredFields: Array.isArray(row.required_fields) ? row.required_fields : [],
    activationCode: row.activation_code || undefined,
    registeredEmails: Array.isArray(row.registered_emails) ? row.registered_emails : [],
    claimedByUid: row.claimed_by_uid || undefined,
    claimedByEmail: row.claimed_by_email || undefined,
    claimedAt: row.claimed_at || undefined,
    createdByUid: row.created_by_uid || '',
    createdAt: row.created_at,
  };
}

async function seedDefaultSchoolTables(
  client: SupabaseClient,
  schoolId: string,
  schoolCode: string,
  reopeningDate?: string
) {
  const now = new Date();
  const year = now.getFullYear();
  const ayId = genId('ay');
  const termId = genId('term');

  await client.from('academic_years').insert({
    id: ayId,
    school_id: schoolId,
    data: {
      id: ayId,
      schoolId,
      name: `${year}/${year + 1}`,
      startDate: `${year}-09-01`,
      endDate: `${year + 1}-07-31`,
      isCurrent: true,
    },
  });

  await client.from('terms').insert({
    id: termId,
    school_id: schoolId,
    data: {
      id: termId,
      schoolId,
      academicYearId: ayId,
      name: 'Term 1',
      startDate: `${year}-09-01`,
      endDate: `${year}-12-18`,
      reopeningDate: reopeningDate || `${year + 1}-01-08`,
      isCurrent: true,
    },
  });

  const classesToSeed = ['Basic 1', 'Basic 2', 'Basic 3', 'JHS 1'].map((name, idx) => {
    const id = genId('cls');
    return {
      id,
      school_id: schoolId,
      data: { id, schoolId, name, levelOrder: idx + 1, arms: ['A'], capacity: 40 },
    };
  });
  await client.from('classes').insert(classesToSeed);

  const coa = [
    { code: '1000', name: 'Cash at Bank & Mobile Money', category: 'Asset' },
    { code: '1100', name: 'Accounts Receivable (Student Fees)', category: 'Asset' },
    { code: '4000', name: 'Tuition & Academic Fees Income', category: 'Income' },
    { code: '5000', name: 'Staff Payroll Expense', category: 'Expense' },
    { code: '5100', name: 'Utilities & Campus Operations', category: 'Expense' },
  ].map((acct) => {
    const id = genId('coa');
    return {
      id,
      school_id: schoolId,
      data: { id, schoolId, ...acct, balance: 0 },
    };
  });
  await client.from('chart_of_accounts').insert(coa);

  const feeId = genId('fee');
  await client.from('fee_structures').insert({
    id: feeId,
    school_id: schoolId,
    data: {
      id: feeId,
      schoolId,
      name: 'Standard Term Tuition & PTA Package',
      termId,
      lines: [
        { item: 'Tuition Fee', amount: 1200 },
        { item: 'Examination & ICT Levy', amount: 150 },
        { item: 'PTA Dues', amount: 80 },
      ],
      totalAmount: 1430,
    },
  });

  const { data: curSch } = await client.from('schools').select('data').eq('id', schoolId).maybeSingle();
  const prevData = (curSch?.data && typeof curSch.data === 'object' ? curSch.data : {}) as Record<string, unknown>;
  await client
    .from('schools')
    .update({
      data: {
        ...prevData,
        activeAcademicYearId: ayId,
        activeTermId: termId,
        schoolCode,
      },
    })
    .eq('id', schoolId);

  return { ayId, termId };
}

export function registerSupabaseRoutes(
  app: express.Express,
  checkRateLimit: (key: string, maxRequests?: number, windowMs?: number) => boolean
) {
  app.get('/api/supabase/status', (_req, res) => {
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const anon = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
    const service = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    res.json({
      configured: Boolean(url && service),
      clientConfigured: Boolean((process.env.VITE_SUPABASE_URL || '').trim() && anon),
      serverConfigured: Boolean(url && service),
      ownerEmail: getPlatformOwnerEmail(),
    });
  });

  // Hydrate & synchronize authenticated Supabase user profile + schools + memberships
  app.post('/api/auth/sync-profile', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { user, isPlatformAdmin, adminClient } = ctx;
    const email = (user.email || '').trim();
    const displayName =
      String(req.body?.displayName || user.user_metadata?.displayName || user.user_metadata?.full_name || '').trim() ||
      email.split('@')[0] ||
      'EDUGAP User';

    try {
      if (isPlatformAdmin && email.toLowerCase() === getPlatformOwnerEmail()) {
        await adminClient.from('platform_admins').upsert({
          user_id: user.id,
          email,
          display_name: displayName || 'Platform Super Admin',
          role: 'Platform Super Admin',
          status: 'active',
        });
      }

      const { data: existingProf } = await adminClient
        .from('users_profile')
        .select('*')
        .eq('uid', user.id)
        .maybeSingle();

      let profileRow = existingProf;
      if (!profileRow) {
        const { data: inserted, error: insErr } = await adminClient
          .from('users_profile')
          .upsert({
            uid: user.id,
            email,
            display_name: displayName,
            role: isPlatformAdmin ? 'Platform Super Admin' : 'Unassigned',
            school_id: isPlatformAdmin ? 'platform' : '',
            linked_student_ids: [],
            employee_id: '',
            status: 'active',
          })
          .select('*')
          .single();
        if (insErr) throw insErr;
        profileRow = inserted;
      } else if (isPlatformAdmin && profileRow.role !== 'Platform Super Admin') {
        const { data: updated, error: updErr } = await adminClient
          .from('users_profile')
          .update({
            role: 'Platform Super Admin',
            school_id: 'platform',
            status: 'active',
          })
          .eq('uid', user.id)
          .select('*')
          .single();
        if (updErr) throw updErr;
        profileRow = updated;
      }

      // Fetch memberships and accessible schools
      const { data: memberRows } = await adminClient
        .from('school_members')
        .select('*')
        .eq('uid', user.id);

      let schoolRows: Record<string, unknown>[] = [];
      if (isPlatformAdmin) {
        const { data: allSch } = await adminClient
          .from('schools')
          .select('*')
          .order('created_at', { ascending: false });
        schoolRows = (allSch || []) as Record<string, unknown>[];
      } else {
        const memberSchoolIds = (memberRows || []).map((m) => String(m.school_id));
        const profileSchoolId = String(profileRow.school_id || '');
        if (profileSchoolId && profileSchoolId !== 'platform' && !memberSchoolIds.includes(profileSchoolId)) {
          memberSchoolIds.push(profileSchoolId);
        }
        const { data: owned } = await adminClient
          .from('schools')
          .select('*')
          .eq('owner_uid', user.id);
        const byId = new Map<string, Record<string, unknown>>();
        for (const r of (owned || []) as Record<string, unknown>[]) {
          byId.set(String(r.id), r);
        }
        if (memberSchoolIds.length > 0) {
          const { data: memberSchools } = await adminClient
            .from('schools')
            .select('*')
            .in('id', memberSchoolIds);
          for (const r of (memberSchools || []) as Record<string, unknown>[]) {
            byId.set(String(r.id), r);
          }
        }
        schoolRows = Array.from(byId.values());
      }

      return res.json({
        profile: mapProfileRowToModel(profileRow),
        isPlatformAdmin,
        memberships: (memberRows || []).map((m) => mapMemberRowToModel(m as Record<string, unknown>)),
        schools: schoolRows.map(mapSchoolRowToModel),
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to synchronize user profile.' });
    }
  });

  // Strict Platform Owner verification endpoint for /owner-login
  app.post('/api/auth/owner-verify', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({
        ok: false,
        error: 'Access denied: this portal is restricted to the EDUGAP Platform Owner.',
      });
    }
    return res.json({ ok: true, ownerEmail: ctx.user.email, uid: ctx.user.id });
  });

  // Register a new school tenant (during OnboardingWizard)
  app.post('/api/schools/register', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { user, isPlatformAdmin, adminClient } = ctx;
    const rawBody = (req.body || {}) as Record<string, unknown>;
    const payload =
      rawBody.schoolInput && typeof rawBody.schoolInput === 'object'
        ? (rawBody.schoolInput as Record<string, unknown>)
        : rawBody;
    const initialSetup =
      rawBody.initialSetup && typeof rawBody.initialSetup === 'object'
        ? (rawBody.initialSetup as {
            academicYearName?: string;
            academicYearStart?: string;
            academicYearEnd?: string;
            termName?: string;
            termStart?: string;
            termEnd?: string;
            reopeningDate?: string;
            classes?: { name: string; arms: string[]; capacity: number }[];
            feeTemplates?: { name?: string; label?: string; category?: string; amount: number }[];
          })
        : undefined;

    const name = String(payload.name || '').trim();
    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Valid school name is required.' });
    }

    try {
      const schoolId = genId('sch');
      const schoolCode = `SCH-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const trialDays = Number(rawBody.trialDays || payload.trialDays || 14);
      const trialEnds = new Date(Date.now() + trialDays * 86400000).toISOString();
      const nowIso = new Date().toISOString();

      const extraData = {
        ...payload,
        id: schoolId,
        schoolCode,
        approved: isPlatformAdmin,
        subscriptionStatus: isPlatformAdmin ? 'active' : 'trial',
        trialEndsAt: trialEnds,
        subscriptionExpiresAt: trialEnds,
        ownerUid: user.id,
        adminActivationCompleted: true,
        portalSetupConfigured: true,
        allowTeacherSignup: true,
        allowParentSignup: true,
        allowStudentSignup: true,
        assessmentComponents: payload.assessmentComponents || DEFAULT_ASSESSMENT_COMPONENTS,
        gradingScale: payload.gradingScale || DEFAULT_GRADING_SCALE,
        smsCredits: 100,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const { data: insertedSchool, error: schErr } = await adminClient
        .from('schools')
        .insert({
          id: schoolId,
          school_code: schoolCode,
          name,
          school_type: String(payload.schoolType || 'Primary School'),
          owner_uid: user.id,
          approved: isPlatformAdmin,
          subscription_plan: String(payload.subscriptionPlan || 'STANDARD'),
          subscription_status: isPlatformAdmin ? 'active' : 'trial',
          custom_subscription_price_ghs:
            payload.customSubscriptionPriceGhs !== undefined ? Number(payload.customSubscriptionPriceGhs) : null,
          admin_activation_completed: true,
          data: extraData,
        })
        .select('*')
        .single();
      if (schErr) throw schErr;

      const reopening = initialSetup?.reopeningDate || (typeof payload.reopeningDate === 'string' ? payload.reopeningDate : undefined);
      const seeded = await seedDefaultSchoolTables(
        adminClient,
        schoolId,
        schoolCode,
        reopening
      );

      // Seed custom classes from OnboardingWizard if supplied
      if (Array.isArray(initialSetup?.classes) && initialSetup.classes.length > 0) {
        const classRows = initialSetup.classes
          .filter((c) => c.name?.trim())
          .map((c) => {
            const cid = genId('cls');
            return {
              id: cid,
              school_id: schoolId,
              data: {
                id: cid,
                schoolId,
                name: c.name.trim(),
                arms: c.arms?.length ? c.arms : ['A'],
                capacity: Number(c.capacity) || 40,
              },
            };
          });
        if (classRows.length > 0) {
          await adminClient.from('classes').insert(classRows);
        }
      }

      // Seed initial fee template from OnboardingWizard if supplied
      if (Array.isArray(initialSetup?.feeTemplates) && initialSetup.feeTemplates.length > 0) {
        const feeRows = initialSetup.feeTemplates.map((ft) => {
          const fsId = genId('fee');
          const title = String(ft.name || ft.label || 'Term Fee');
          return {
            id: fsId,
            school_id: schoolId,
            data: {
              id: fsId,
              schoolId,
              name: title,
              category: ft.category || 'Tuition',
              amount: Number(ft.amount) || 0,
              academicYearId: seeded.ayId,
              termId: seeded.termId,
            },
          };
        });
        await adminClient.from('fee_structures').insert(feeRows);
      }

      // Update active year/term inside JSON data cleanly
      const updatedExtra = {
        ...extraData,
        activeAcademicYearId: seeded.ayId,
        activeTermId: seeded.termId,
      };
      await adminClient.from('schools').update({ data: updatedExtra }).eq('id', schoolId);

      const memberId = user.id;
      await adminClient.from('school_members').upsert({
        id: memberId,
        school_id: schoolId,
        uid: user.id,
        email: user.email || String(payload.email || ''),
        display_name: String(rawBody.ownerName || payload.proprietorName || user.user_metadata?.displayName || 'School Administrator'),
        role: 'School Administrator',
        status: 'active',
      });

      if (!isPlatformAdmin) {
        await adminClient
          .from('users_profile')
          .update({
            school_id: schoolId,
            role: 'School Administrator',
            status: 'active',
          })
          .eq('uid', user.id);
      }

      return res.json({
        school: mapSchoolRowToModel({ ...insertedSchool, data: updatedExtra }),
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create school tenant.' });
    }
  });

  // Claim a direct portal invite (Admin, Parent, Student, Teacher)
  app.post('/api/invites/claim', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { user, isPlatformAdmin, adminClient } = ctx;
    const rawCode = String(req.body?.inviteCode || '').trim();
    if (!rawCode) {
      return res.status(400).json({ error: 'Invite code or link is required.' });
    }

    try {
      let inviteRow: Record<string, unknown> | null = null;
      const { data: byId } = await adminClient
        .from('portal_invites')
        .select('*')
        .eq('id', rawCode)
        .maybeSingle();
      if (byId) {
        inviteRow = byId as Record<string, unknown>;
      } else {
        const { data: byCode } = await adminClient
          .from('portal_invites')
          .select('*')
          .eq('invite_code', rawCode)
          .limit(1)
          .maybeSingle();
        if (byCode) {
          inviteRow = byCode as Record<string, unknown>;
        } else {
          const { data: byActivation } = await adminClient
            .from('portal_invites')
            .select('*')
            .eq('activation_code', rawCode.toUpperCase())
            .eq('status', 'pending')
            .limit(1)
            .maybeSingle();
          if (byActivation) inviteRow = byActivation as Record<string, unknown>;
        }
      }

      if (!inviteRow) {
        return res.status(404).json({ error: 'Invitation code not found. Please check the link or contact your School Administrator.' });
      }
      if (inviteRow.invite_type === 'staff_join_link') {
        return res.status(400).json({
          error: 'This is a staff recruitment link. Open /join-school/' + String(inviteRow.id) + ' to submit your registration.',
        });
      }
      if (inviteRow.status !== 'pending') {
        return res.status(409).json({
          error: inviteRow.status === 'claimed' ? 'This invite has already been activated.' : 'This invite has been revoked.',
        });
      }
      if (inviteRow.expires_at && new Date(String(inviteRow.expires_at)).getTime() < Date.now()) {
        return res.status(410).json({ error: 'This invitation link has expired. Ask your School Administrator for a new one.' });
      }

      const schoolId = String(inviteRow.school_id);
      const { data: schoolRow } = await adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle();
      if (!schoolRow) {
        return res.status(404).json({ error: 'Associated school tenant was not found.' });
      }
      if (!isPlatformAdmin && (schoolRow.approved !== true || schoolRow.subscription_status === 'suspended')) {
        return res.status(403).json({ error: 'This school is pending approval or currently suspended.' });
      }

      const { data: existingMember } = await adminClient
        .from('school_members')
        .select('*')
        .eq('school_id', schoolId)
        .eq('uid', user.id)
        .maybeSingle();

      const existingLinked = Array.isArray(existingMember?.linked_student_ids)
        ? (existingMember.linked_student_ids as string[])
        : [];
      const inviteLinked = Array.isArray(inviteRow.linked_student_ids)
        ? (inviteRow.linked_student_ids as string[])
        : [];
      const mergedLinked = Array.from(new Set([...existingLinked, ...inviteLinked]));
      const memberDisplayName =
        String(req.body?.displayName || user.user_metadata?.displayName || inviteRow.target_name || '').trim() ||
        (user.email || '').split('@')[0] ||
        'Portal User';

      const { data: savedMember, error: memErr } = await adminClient
        .from('school_members')
        .upsert(
          {
            id: existingMember?.id || user.id,
            school_id: schoolId,
            uid: user.id,
            email: user.email || '',
            display_name: memberDisplayName,
            phone: inviteRow.target_phone || existingMember?.phone || null,
            role: String(inviteRow.role),
            linked_student_ids: mergedLinked,
            employee_id: inviteRow.employee_id || existingMember?.employee_id || null,
            invite_id: String(inviteRow.id),
            status: 'active',
          },
          { onConflict: 'school_id,uid' }
        )
        .select('*')
        .single();
      if (memErr) throw memErr;

      const claimedAt = new Date().toISOString();
      const { data: updatedInvite } = await adminClient
        .from('portal_invites')
        .update({
          status: 'claimed',
          claimed_by_uid: user.id,
          claimed_by_email: user.email || '',
          claimed_at: claimedAt,
        })
        .eq('id', String(inviteRow.id))
        .select('*')
        .single();

      if (!isPlatformAdmin) {
        await adminClient
          .from('users_profile')
          .update({
            display_name: memberDisplayName,
            school_id: schoolId,
            role: String(inviteRow.role),
            linked_student_ids: mergedLinked,
            employee_id: String(inviteRow.employee_id || ''),
            status: 'active',
          })
          .eq('uid', user.id);
      }

      if (inviteRow.role === 'Parent' && mergedLinked.length > 0 && user.email) {
        await adminClient
          .from('guardians')
          .update({ email: user.email })
          .eq('school_id', schoolId)
          .eq('phone', String(inviteRow.target_phone || ''));
      }

      return res.json({
        invite: mapInviteRowToModel((updatedInvite || inviteRow) as Record<string, unknown>),
        member: mapMemberRowToModel(savedMember as Record<string, unknown>),
        school: mapSchoolRowToModel(schoolRow as Record<string, unknown>),
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to activate invite.' });
    }
  });

  // Zero-PII public lookup for /join-school/:token
  app.get('/api/public/invite/:token', async (req, res) => {
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'Token required.' });

    const { data: meta } = await adminRes.client
      .from('public_invite_meta')
      .select('*')
      .eq('id', token)
      .maybeSingle();

    if (!meta) return res.status(404).json({ error: 'Invitation link not found.' });

    return res.json({
      id: meta.id,
      inviteCode: meta.invite_code,
      schoolId: meta.school_id,
      schoolName: meta.school_name,
      schoolCode: meta.school_code,
      logoUrl: meta.logo_url || '',
      inviteType: meta.invite_type,
      status: meta.status,
      expiresAt: meta.expires_at || undefined,
      maxUses: meta.max_uses ?? null,
      usageCount: meta.usage_count ?? 0,
      requiredFields: Array.isArray(meta.required_fields) ? meta.required_fields : [],
      defaultRoleHint: meta.default_role_hint || 'Teacher',
      createdAt: meta.created_at,
    });
  });

  // Submit Staff Join Application (/join-school/:token)
  app.post('/api/staff/apply', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { user, adminClient } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const token = String(body.token || '').trim();
    const fullName = String(body.fullName || '').trim();
    const phone = String(body.phone || '').trim();

    if (!token || !fullName || !phone) {
      return res.status(400).json({ error: 'Invite token, full name, and phone number are required.' });
    }

    try {
      const { data: meta } = await adminClient
        .from('public_invite_meta')
        .select('*')
        .eq('id', token)
        .maybeSingle();
      if (!meta || meta.invite_type !== 'staff_join_link') {
        return res.status(404).json({ error: 'Invalid staff registration link.' });
      }
      if (meta.status !== 'pending') {
        return res.status(409).json({ error: 'This staff join link has been revoked or deactivated.' });
      }
      if (meta.expires_at && new Date(String(meta.expires_at)).getTime() < Date.now()) {
        return res.status(410).json({ error: 'This staff join link has expired.' });
      }
      if (meta.max_uses !== null && meta.max_uses !== undefined && Number(meta.usage_count || 0) >= Number(meta.max_uses)) {
        return res.status(409).json({ error: 'This recruitment link has reached its maximum usage limit.' });
      }

      const schoolId = String(meta.school_id);
      const { data: existingMem } = await adminClient
        .from('school_members')
        .select('status')
        .eq('school_id', schoolId)
        .eq('uid', user.id)
        .maybeSingle();
      if (existingMem?.status === 'pending_approval') {
        return res.status(409).json({ error: 'You already have a pending staff registration for this school.' });
      }
      if (existingMem?.status === 'active') {
        return res.status(409).json({ error: 'You are already an active member of this school.' });
      }

      const category = body.staffCategory === 'Non-Teaching' || body.employmentCategory === 'Non-Teaching' ? 'Non-Teaching' : 'Teaching';
      const initialRole = category === 'Teaching' ? 'Teacher' : 'Non-Teaching Staff';
      const appId = genId('staffapp');
      const nowIso = new Date().toISOString();
      const dept = String(body.departmentOrSubject || body.department || 'Academics');
      const pos = String(body.position || body.requestedRole || initialRole);

      const appPayload = {
        id: appId,
        schoolId,
        inviteId: String(meta.id),
        applicantUid: user.id,
        email: user.email || '',
        fullName,
        phone,
        gender: body.gender || 'Male',
        dateOfBirth: body.dateOfBirth ? String(body.dateOfBirth) : undefined,
        staffIdCode: body.staffIdCode ? String(body.staffIdCode) : undefined,
        staffCategory: category,
        employmentCategory: category,
        department: dept,
        departmentOrSubject: dept,
        position: pos,
        requestedRole: String(body.requestedRole || initialRole),
        qualification: String(body.qualification || ''),
        address: String(body.address || ''),
        photoUrl: String(body.photoUrl || ''),
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const { error: appErr } = await adminClient.from('staff_applications').insert({
        id: appId,
        school_id: schoolId,
        invite_id: String(meta.id),
        applicant_uid: user.id,
        email: user.email || '',
        full_name: fullName,
        phone,
        status: 'pending',
        data: appPayload,
      });
      if (appErr) throw appErr;

      await adminClient.from('school_members').upsert(
        {
          id: user.id,
          school_id: schoolId,
          uid: user.id,
          email: user.email || '',
          display_name: fullName,
          phone,
          role: initialRole,
          invite_id: String(meta.id),
          status: 'pending_approval',
        },
        { onConflict: 'school_id,uid' }
      );

      if ((user.email || '').toLowerCase() !== getPlatformOwnerEmail()) {
        await adminClient
          .from('users_profile')
          .update({
            display_name: fullName,
            school_id: schoolId,
            role: initialRole,
            status: 'pending',
          })
          .eq('uid', user.id);
      }

      const nextCount = Number(meta.usage_count || 0) + 1;
      await adminClient.from('public_invite_meta').update({ usage_count: nextCount }).eq('id', String(meta.id));
      await adminClient.from('portal_invites').update({ usage_count: nextCount }).eq('id', String(meta.id));

      return res.json({ application: appPayload });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to submit staff application.' });
    }
  });

  // School Admin approves/rejects pending staff application
  app.post('/api/staff/review', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const { user, isPlatformAdmin, adminClient } = ctx;

    const { schoolId, applicationId, action, assignedRole, rejectionReason } = req.body as {
      schoolId?: string;
      applicationId?: string;
      action?: 'approve' | 'reject';
      assignedRole?: string;
      rejectionReason?: string;
    };

    if (!schoolId || !applicationId || !action) {
      return res.status(400).json({ error: 'schoolId, applicationId, and action are required.' });
    }

    const allowed = await verifySchoolAdminAccess(adminClient, schoolId, user.id, isPlatformAdmin);
    if (!allowed) {
      return res.status(403).json({ error: 'Only an active School Administrator may review staff applications.' });
    }

    try {
      const { data: appRow } = await adminClient
        .from('staff_applications')
        .select('*')
        .eq('id', applicationId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (!appRow) return res.status(404).json({ error: 'Staff application not found.' });

      const appData = (appRow.data || {}) as Record<string, unknown>;
      const { data: schoolRow } = await adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle();
      const senderId = String((schoolRow?.data as Record<string, unknown> | undefined)?.smsSenderId || schoolRow?.school_code || 'EDUGAP');
      const schoolName = String(schoolRow?.name || 'Your School');

      if (action === 'approve') {
        const finalRole = String(assignedRole || appData.requestedRole || 'Teacher');
        const empId = genId('emp');
        const staffCode = `STF-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const nameParts = String(appRow.full_name || '').trim().split(/\s+/);
        const firstName = nameParts[0] || 'Staff';
        const lastName = nameParts.slice(1).join(' ') || 'Member';
        const category =
          finalRole === 'Teacher' || finalRole === 'Class Teacher'
            ? 'Teaching'
            : appData.staffCategory === 'Teaching'
              ? 'Teaching'
              : 'Non-Teaching';

        const empData = {
          id: empId,
          schoolId,
          employeeCode: staffCode,
          staffCode,
          fullName: String(appRow.full_name || `${firstName} ${lastName}`).trim(),
          firstName,
          lastName,
          gender: appData.gender || 'Male',
          category,
          department: String(appData.department || appData.departmentOrSubject || 'Academics'),
          roleTitle: finalRole,
          phone: String(appRow.phone || ''),
          email: String(appRow.email || ''),
          photoUrl: String(appData.photoUrl || ''),
          basicSalary: 0,
          allowances: 0,
          deductions: 0,
          salaryMonthly: 0,
          paymentMethod: 'Bank Transfer',
          bankName: '',
          accountNumber: '',
          hireDate: new Date().toISOString().slice(0, 10),
          assignedClassIds: [],
          assignedSubjectIds: [],
          status: 'active',
        };

        await adminClient.from('employees').insert({
          id: empId,
          school_id: schoolId,
          email: String(appRow.email || ''),
          data: empData,
        });

        await adminClient.from('school_members').upsert(
          {
            id: String(appRow.applicant_uid),
            school_id: schoolId,
            uid: String(appRow.applicant_uid),
            email: String(appRow.email),
            display_name: String(appRow.full_name),
            phone: String(appRow.phone || ''),
            role: finalRole,
            employee_id: empId,
            invite_id: String(appRow.invite_id),
            status: 'active',
          },
          { onConflict: 'school_id,uid' }
        );

        await adminClient
          .from('users_profile')
          .update({
            role: finalRole,
            school_id: schoolId,
            employee_id: empId,
            status: 'active',
          })
          .eq('uid', String(appRow.applicant_uid));

        await adminClient
          .from('staff_applications')
          .update({
            status: 'approved',
            assigned_role: finalRole,
            reviewed_by_uid: user.id,
            reviewed_at: new Date().toISOString(),
            data: { ...appData, status: 'approved', assignedRole: finalRole, approvedRole: finalRole, employeeId: empId },
          })
          .eq('id', applicationId);

        const sms = await sendServerSms({
          senderId,
          recipient: String(appRow.phone || ''),
          message: `EDUGAP (${schoolName}): Hello ${appRow.full_name}, your staff account is APPROVED as ${finalRole}. Sign in with your verified email.`,
        });

        return res.json({ employeeId: empId, sms });
      } else {
        const cleanReason = String(rejectionReason || 'Not approved by School Administrator.');
        await adminClient
          .from('staff_applications')
          .update({
            status: 'rejected',
            rejection_reason: cleanReason,
            reviewed_by_uid: user.id,
            reviewed_at: new Date().toISOString(),
            data: { ...appData, status: 'rejected', rejectionReason: cleanReason },
          })
          .eq('id', applicationId);

        await adminClient
          .from('school_members')
          .update({ status: 'suspended' })
          .eq('school_id', schoolId)
          .eq('uid', String(appRow.applicant_uid));

        await adminClient
          .from('users_profile')
          .update({ status: 'suspended' })
          .eq('uid', String(appRow.applicant_uid));

        const sms = await sendServerSms({
          senderId,
          recipient: String(appRow.phone || ''),
          message: `EDUGAP (${schoolName}): Your staff registration request was not approved. Reason: ${cleanReason}`,
        });

        return res.json({ rejected: true, sms });
      }
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to process staff review.' });
    }
  });

  // School Admin changes role, suspends/reactivates member, or triggers Supabase password reset
  app.post('/api/staff/access', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    const { user, isPlatformAdmin, adminClient } = ctx;
    const { schoolId, memberUid, role, status, action } = req.body as {
      schoolId?: string;
      memberUid?: string;
      role?: string;
      status?: 'active' | 'suspended';
      action?: 'update' | 'reset_password';
    };

    if (!schoolId || !memberUid) {
      return res.status(400).json({ error: 'schoolId and memberUid are required.' });
    }

    const allowed = await verifySchoolAdminAccess(adminClient, schoolId, user.id, isPlatformAdmin);
    if (!allowed) {
      return res.status(403).json({ error: 'Only an active School Administrator may manage staff access.' });
    }

    try {
      const { data: mem } = await adminClient
        .from('school_members')
        .select('*')
        .eq('school_id', schoolId)
        .eq('uid', memberUid)
        .maybeSingle();
      if (!mem) return res.status(404).json({ error: 'School member not found.' });

      if (action === 'reset_password') {
        if (!mem.email) return res.status(400).json({ error: 'Member has no email address on file.' });
        const origin = getSafeOrigin(req);
        const { error: resetErr } = await adminClient.auth.resetPasswordForEmail(String(mem.email), {
          redirectTo: `${origin}/?auth_action=reset_password`,
        });
        if (resetErr) throw resetErr;
        return res.json({ ok: true, message: `Password reset email dispatched to ${mem.email}.` });
      }

      if (role === 'Platform Super Admin') {
        return res.status(403).json({ error: 'Platform Super Admin cannot be assigned at school level.' });
      }

      const memUpdate: Record<string, unknown> = {};
      const userUpdate: Record<string, unknown> = {};
      if (role) {
        memUpdate.role = role;
        userUpdate.role = role;
      }
      if (status === 'active' || status === 'suspended') {
        memUpdate.status = status;
        userUpdate.status = status;
      }

      if (Object.keys(memUpdate).length > 0) {
        await adminClient
          .from('school_members')
          .update(memUpdate)
          .eq('school_id', schoolId)
          .eq('uid', memberUid);
        await adminClient.from('users_profile').update(userUpdate).eq('uid', memberUid);
      }
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update staff access.' });
    }
  });

  // Platform Owner: Approve school application & provision tenant + admin invite
  app.post('/api/admin/applications/approve', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) {
      return res.status(403).json({ error: 'Platform Owner privileges required.' });
    }
    const { user, adminClient } = ctx;
    const { applicationId, subscriptionPlan, billingCycle, customPriceGhs } = req.body as {
      applicationId?: string;
      subscriptionPlan?: string;
      billingCycle?: string;
      customPriceGhs?: number | null;
    };
    if (!applicationId) {
      return res.status(400).json({ error: 'applicationId is required.' });
    }

    try {
      const { data: appRow } = await adminClient
        .from('school_applications')
        .select('*')
        .eq('id', applicationId)
        .maybeSingle();
      if (!appRow) return res.status(404).json({ error: 'Application not found.' });
      if (appRow.status === 'Approved' && appRow.approved_school_id) {
        return res.status(409).json({ error: 'Application has already been approved.' });
      }

      const appData = (appRow.data || {}) as Record<string, unknown>;
      const schoolId = genId('sch');
      const schoolCode = `SCH-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const inviteId = `inv_${crypto.randomBytes(4).toString('hex')}`;
      const activationCode = crypto.randomBytes(3).toString('hex').toUpperCase();
      const trialEnds = new Date(Date.now() + 14 * 86400000).toISOString();
      const origin = getSafeOrigin(req);
      const activationLink = `${origin}/?invite=${encodeURIComponent(inviteId)}&role=${encodeURIComponent('School Administrator')}&activate=admin`;
      const plan = subscriptionPlan || 'STANDARD';
      const nowIso = new Date().toISOString();

      const schoolData = {
        id: schoolId,
        schoolCode,
        name: appRow.school_name,
        schoolType: String(appData.schoolType || 'Primary School'),
        registrationNumber: String(appData.registrationNumber || ''),
        country: 'Ghana',
        region: String(appData.region || ''),
        district: String(appData.district || ''),
        town: String(appData.town || ''),
        address: String(appData.address || ''),
        email: appRow.official_email,
        phone: String(appData.phone || ''),
        proprietorName: String(appData.headteacherName || appData.proposedAdminName || ''),
        headteacherName: String(appData.headteacherName || ''),
        currency: 'GHS',
        dateFormat: 'DD/MM/YYYY',
        timezone: 'Africa/Accra',
        workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        logoUrl: String(appData.logoUrl || ''),
        primaryColor: '#064e3b',
        accentColor: '#d97706',
        subscriptionPlan: plan,
        billingCycle: billingCycle || 'quarterly',
        subscriptionStatus: 'active',
        trialEndsAt: trialEnds,
        subscriptionExpiresAt: trialEnds,
        graceDays: 7,
        approved: true,
        ownerUid: user.id,
        enabledModules: ['dashboard', 'students', 'parents', 'academics', 'examinations', 'fees', 'accounting', 'sms', 'attendance', 'hr_payroll', 'reports', 'settings'],
        assessmentComponents: DEFAULT_ASSESSMENT_COMPONENTS,
        gradingScale: DEFAULT_GRADING_SCALE,
        smsSenderId: schoolCode.replace(/[^a-zA-Z0-9]/g, '').slice(0, 11),
        smsCredits: 100,
        smsEnabled: true,
        estimatedStudentCount: Number(appData.studentCount || 100),
        customSubscriptionPriceGhs: customPriceGhs !== null && customPriceGhs !== undefined ? Number(customPriceGhs) : undefined,
        portalSetupConfigured: true,
        allowTeacherSignup: true,
        allowParentSignup: true,
        allowStudentSignup: true,
        approvalApplicationId: appRow.id,
        adminActivationCompleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const { data: insertedSchool, error: schErr } = await adminClient
        .from('schools')
        .insert({
          id: schoolId,
          school_code: schoolCode,
          name: appRow.school_name,
          school_type: String(appData.schoolType || 'Primary School'),
          owner_uid: user.id,
          approved: true,
          subscription_plan: plan,
          subscription_status: 'active',
          custom_subscription_price_ghs: customPriceGhs ?? null,
          approval_application_id: String(appRow.id),
          admin_activation_completed: false,
          data: schoolData,
        })
        .select('*')
        .single();
      if (schErr) throw schErr;

      await seedDefaultSchoolTables(adminClient, schoolId, schoolCode);

      const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
      const invitePayload = {
        id: inviteId,
        inviteCode: inviteId,
        schoolId,
        schoolName: appRow.school_name,
        schoolCode,
        role: 'School Administrator',
        targetName: String(appData.proposedAdminName || 'School Administrator'),
        targetPhone: String(appData.proposedAdminPhone || appData.phone || ''),
        targetEmail: String(appRow.proposed_admin_email || ''),
        inviteType: 'direct',
        activationCode,
        expiresAt,
        maxUses: 1,
        usageCount: 0,
        status: 'pending',
        createdByUid: user.id,
        createdAt: nowIso,
      };

      await adminClient.from('portal_invites').insert({
        id: inviteId,
        invite_code: inviteId,
        school_id: schoolId,
        role: 'School Administrator',
        invite_type: 'direct',
        status: 'pending',
        target_name: invitePayload.targetName,
        target_phone: invitePayload.targetPhone,
        target_email: invitePayload.targetEmail,
        activation_code: activationCode,
        expires_at: expiresAt,
        max_uses: 1,
        usage_count: 0,
        created_by_uid: user.id,
        data: invitePayload,
      });

      await adminClient
        .from('school_applications')
        .update({
          status: 'Approved',
          approved_school_id: schoolId,
          activation_invite_id: inviteId,
          data: {
            ...appData,
            status: 'Approved',
            approvedSchoolId: schoolId,
            activationInviteId: inviteId,
            reviewedByUid: user.id,
            reviewedAt: nowIso,
          },
        })
        .eq('id', applicationId);

      await adminClient
        .from('application_statuses')
        .update({
          status: 'Approved',
          review_notes: `Approved as ${schoolCode}. Activation invite issued to School Administrator.`,
        })
        .eq('reference_number', appRow.reference_number);

      await adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: user.id,
        actor_email: user.email || getPlatformOwnerEmail(),
        action: 'SCHOOL_APPLICATION_APPROVED',
        target_type: 'school',
        target_id: schoolId,
        summary: `Approved ${appRow.school_name} (${schoolCode}) from application ${appRow.reference_number}.`,
      });

      // Best-effort Supabase Auth admin invite email if proposed admin is not registered yet
      if (appRow.proposed_admin_email) {
        await adminClient.auth.admin
          .inviteUserByEmail(String(appRow.proposed_admin_email), {
            redirectTo: activationLink,
            data: { displayName: invitePayload.targetName, schoolId, inviteId },
          })
          .catch(() => null);
      }

      const sms = await sendServerSms({
        senderId: 'EDUGAP',
        recipient: invitePayload.targetPhone,
        message: `EDUGAP Approved: ${appRow.school_name} (${schoolCode}) is active! Activate School Admin portal: ${activationLink} Code: ${activationCode}`,
      });

      return res.json({
        school: mapSchoolRowToModel(insertedSchool as Record<string, unknown>),
        inviteId,
        activationCode,
        activationLink,
        smsStatus: sms.status,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to approve school application.' });
    }
  });

  // Platform Owner: Update application status (Under Review / Rejected)
  app.post('/api/admin/applications/status', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'Platform Owner privileges required.' });
    const { user, adminClient } = ctx;
    const { applicationId, status, reviewNotes, rejectionReason } = req.body as {
      applicationId?: string;
      status?: string;
      reviewNotes?: string;
      rejectionReason?: string;
    };
    if (!applicationId || !status) {
      return res.status(400).json({ error: 'applicationId and status are required.' });
    }

    try {
      const { data: appRow } = await adminClient
        .from('school_applications')
        .select('*')
        .eq('id', applicationId)
        .maybeSingle();
      if (!appRow) return res.status(404).json({ error: 'Application not found.' });

      const appData = (appRow.data || {}) as Record<string, unknown>;
      await adminClient
        .from('school_applications')
        .update({
          status,
          data: {
            ...appData,
            status,
            reviewNotes: reviewNotes || appData.reviewNotes || '',
            rejectionReason: rejectionReason || appData.rejectionReason || '',
            reviewedByUid: user.id,
            reviewedAt: new Date().toISOString(),
          },
        })
        .eq('id', applicationId);

      await adminClient
        .from('application_statuses')
        .update({
          status,
          review_notes: reviewNotes || null,
          rejection_reason: rejectionReason || null,
        })
        .eq('reference_number', appRow.reference_number);

      await adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: user.id,
        actor_email: user.email || getPlatformOwnerEmail(),
        action: `APPLICATION_STATUS_${status.toUpperCase().replace(/\s+/g, '_')}`,
        target_type: 'schoolApplication',
        target_id: applicationId,
        summary: `Updated ${appRow.school_name} (${appRow.reference_number}) to ${status}.`,
      });

      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update application status.' });
    }
  });

  // Platform Owner: Suspend or Reactivate School
  app.post('/api/admin/schools/status', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'Platform Owner privileges required.' });
    const { user, adminClient } = ctx;
    const { schoolId, schoolName, subscriptionStatus, reason } = req.body as {
      schoolId?: string;
      schoolName?: string;
      subscriptionStatus?: string;
      reason?: string;
    };
    if (!schoolId || !subscriptionStatus) {
      return res.status(400).json({ error: 'schoolId and subscriptionStatus are required.' });
    }
    try {
      await adminClient
        .from('schools')
        .update({
          approved: true,
          subscription_status: subscriptionStatus,
          status_reason: reason || null,
        })
        .eq('id', schoolId);

      await adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: user.id,
        actor_email: user.email || getPlatformOwnerEmail(),
        action: subscriptionStatus === 'suspended' ? 'SCHOOL_SUSPENDED' : 'SCHOOL_ACTIVATED',
        target_type: 'school',
        target_id: schoolId,
        summary: `${subscriptionStatus === 'suspended' ? 'Suspended' : 'Activated'} ${schoolName || schoolId}${reason ? ` — ${reason}` : ''}`,
      });

      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update school status.' });
    }
  });

  // Platform Owner: Suspend or Reactivate User
  app.post('/api/admin/users/status', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'Platform Owner privileges required.' });
    const { uid, status } = req.body as { uid?: string; status?: 'active' | 'suspended' };
    if (!uid || (status !== 'active' && status !== 'suspended')) {
      return res.status(400).json({ error: 'uid and valid status are required.' });
    }
    const { error } = await ctx.adminClient.from('users_profile').update({ status }).eq('uid', uid);
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ ok: true });
  });

  // Platform Owner: Aggregate counts across all schools
  app.post('/api/admin/counts', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'Platform Owner privileges required.' });
    const { adminClient } = ctx;
    try {
      const [adminsRes, staffRes, studentsRes, guardiansRes] = await Promise.all([
        adminClient
          .from('school_members')
          .select('*', { count: 'exact', head: true })
          .in('role', ['School Proprietor', 'Headteacher/Principal', 'School Administrator', 'Assistant Administrator'])
          .eq('status', 'active'),
        adminClient.from('employees').select('*', { count: 'exact', head: true }),
        adminClient.from('students').select('*', { count: 'exact', head: true }),
        adminClient.from('guardians').select('*', { count: 'exact', head: true }),
      ]);
      return res.json({
        totalAdmins: adminsRes.count || 0,
        totalStaff: staffRes.count || 0,
        totalStudents: studentsRes.count || 0,
        totalParents: guardiansRes.count || 0,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to compute platform counts.' });
    }
  });

  // Platform Owner: Conflict-safe Firestore snapshot import into Supabase PostgreSQL
  app.post('/api/admin/migrate-import', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`migrate:${ip}`, 10, 60000)) {
      return res.status(429).json({ error: 'Rate limit exceeded.' });
    }
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'Platform Owner privileges required.' });
    const { adminClient } = ctx;

    const snapshot = (req.body || {}) as {
      schools?: Record<string, unknown>[];
      users?: Record<string, unknown>[];
      schoolApplications?: Record<string, unknown>[];
      patronageLeads?: Record<string, unknown>[];
      tenantData?: Record<string, Record<string, Record<string, unknown>[]>>;
    };

    const stats = {
      schoolsImported: 0,
      usersProvisioned: 0,
      tenantRecordsImported: 0,
      warnings: [] as string[],
    };

    try {
      const uidMap = new Map<string, string>();

      // 1. Provision/map user accounts cleanly in Supabase Auth & users_profile
      if (Array.isArray(snapshot.users)) {
        for (const u of snapshot.users) {
          const email = String(u.email || '').trim().toLowerCase();
          if (!email) continue;
          const oldUid = String(u.uid || '');
          let supaUid = '';

          const { data: existingProf } = await adminClient
            .from('users_profile')
            .select('uid')
            .eq('email', email)
            .maybeSingle();

          if (existingProf?.uid) {
            supaUid = String(existingProf.uid);
          } else {
            const { data: created, error: cErr } = await adminClient.auth.admin.createUser({
              email,
              email_confirm: true,
              user_metadata: {
                displayName: u.displayName || email.split('@')[0],
                migratedFromFirestore: true,
              },
            });
            if (created?.user?.id) {
              supaUid = created.user.id;
            } else {
              // Lookup by listing page if already exists in auth.users
              const { data: listData } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
              const found = listData?.users?.find((x) => (x.email || '').toLowerCase() === email);
              if (found) supaUid = found.id;
              else if (cErr) stats.warnings.push(`User ${email}: ${cErr.message}`);
            }
          }

          if (supaUid) {
            if (oldUid) uidMap.set(oldUid, supaUid);
            await adminClient.from('users_profile').upsert({
              uid: supaUid,
              email,
              display_name: String(u.displayName || ''),
              role: String(u.role || 'Unassigned'),
              school_id: String(u.schoolId || ''),
              linked_student_ids: Array.isArray(u.linkedStudentIds) ? u.linkedStudentIds : [],
              employee_id: String(u.employeeId || ''),
              status: String(u.status || 'active'),
            });
            stats.usersProvisioned += 1;
          }
        }
      }

      // 2. Import schools
      if (Array.isArray(snapshot.schools)) {
        for (const sch of snapshot.schools) {
          const id = String(sch.id || genId('sch'));
          const ownerUid = uidMap.get(String(sch.ownerUid || '')) || ctx.user.id;
          await adminClient.from('schools').upsert({
            id,
            school_code: String(sch.schoolCode || `SCH-${id.slice(-4).toUpperCase()}`),
            name: String(sch.name || 'Imported School'),
            school_type: String(sch.schoolType || 'Primary School'),
            owner_uid: ownerUid,
            approved: Boolean(sch.approved ?? true),
            subscription_plan: String(sch.subscriptionPlan || 'STANDARD'),
            subscription_status: String(sch.subscriptionStatus || 'active'),
            status_reason: sch.statusReason ? String(sch.statusReason) : null,
            data: { ...sch, id, ownerUid },
          });
          stats.schoolsImported += 1;
        }
      }

      // 3. Import tenant collections safely
      if (snapshot.tenantData && typeof snapshot.tenantData === 'object') {
        for (const [schoolId, collectionsMap] of Object.entries(snapshot.tenantData)) {
          if (!collectionsMap || typeof collectionsMap !== 'object') continue;
          for (const [colKey, rows] of Object.entries(collectionsMap)) {
            if (!Array.isArray(rows)) continue;
            if (colKey === 'members') {
              for (const m of rows) {
                const resolvedUid = uidMap.get(String(m.uid || '')) || String(m.uid || '');
                if (!resolvedUid) continue;
                await adminClient
                  .from('school_members')
                  .upsert(
                    {
                      id: String(m.id || resolvedUid),
                      school_id: schoolId,
                      uid: resolvedUid,
                      email: String(m.email || ''),
                      display_name: String(m.displayName || ''),
                      phone: m.phone ? String(m.phone) : null,
                      role: String(m.role || 'Teacher'),
                      linked_student_ids: Array.isArray(m.linkedStudentIds) ? m.linkedStudentIds : [],
                      employee_id: m.employeeId ? String(m.employeeId) : null,
                      status: String(m.status || 'active'),
                    },
                    { onConflict: 'school_id,uid' }
                  )
                  .then(() => {
                    stats.tenantRecordsImported += 1;
                  });
              }
              continue;
            }
            const tableName = TENANT_TABLE_MAP[colKey];
            if (!tableName) continue;
            for (const item of rows) {
              const id = String(item.id || genId('rec'));
              const insertObj: Record<string, unknown> = {
                id,
                school_id: schoolId,
                data: { ...item, id, schoolId },
              };
              if (colKey === 'marks' || colKey === 'invoices' || colKey === 'payments') {
                insertObj.student_id = String(item.studentId || '');
              }
              if (colKey === 'students') {
                insertObj.student_id_code = String(item.studentIdCode || '');
              }
              if (colKey === 'attendance') {
                insertObj.target_id = String(item.targetId || '');
                insertObj.attendance_type = String(item.type || 'student');
              }
              if (colKey === 'complaints') {
                const subUid = uidMap.get(String(item.submittedByUid || ''));
                if (subUid) insertObj.submitted_by_uid = subUid;
              }
              if (colKey === 'chatMessages') {
                const sUid = uidMap.get(String(item.senderUid || ''));
                if (sUid) insertObj.sender_uid = sUid;
              }
              await adminClient.from(tableName).upsert(insertObj);
              stats.tenantRecordsImported += 1;
            }
          }
        }
      }

      return res.json({ ok: true, stats });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Migration import failed.' });
    }
  });
}
