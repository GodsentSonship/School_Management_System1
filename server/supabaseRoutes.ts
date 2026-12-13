import crypto from 'crypto';
import type express from 'express';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import {
  GatewaySchemaMissingError,
  buildMaskedGatewayStatus,
  maskSecretValue,
  probePaymentGatewayAuth,
  resolvePaymentGatewayCredentials,
  resolvePlatformSmsCredentials,
  writeScopeSecrets,
  type StoredPaymentCredentials,
  type StoredPlatformSecrets,
} from './gatewayConfigStore';
import {
  sanitizeSenderId,
  syncAndAutoRegisterSchoolSenderId,
} from './arkeselSenderService';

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

function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code || '');
  const msg = String(e.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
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
  if (cleaned.startsWith('+2330') && cleaned.length === 14) return `+233${cleaned.slice(5)}`;
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('00') && cleaned.length > 10) return `+${cleaned.slice(2)}`;
  if (cleaned.startsWith('2330') && cleaned.length === 13) return `+233${cleaned.slice(4)}`;
  if (cleaned.startsWith('0') && cleaned.length === 10) return `+233${cleaned.slice(1)}`;
  if (cleaned.startsWith('233') && cleaned.length === 12) return `+${cleaned}`;
  return cleaned;
}

async function sendServerSms(params: {
  adminClient?: SupabaseClient;
  senderId?: string;
  recipient: string;
  message: string;
}): Promise<{ status: 'delivered' | 'requires_credentials' | 'failed'; detail: string }> {
  const creds = await resolvePlatformSmsCredentials(params.adminClient);
  const apiKey = creds.apiKey;
  const phone = normalizeSmsPhone(params.recipient);
  if (phone.length < 9 || phone.length > 16) {
    return { status: 'failed', detail: 'Invalid recipient phone number.' };
  }
  if (!apiKey) {
    return { status: 'requires_credentials', detail: 'Platform Arkesel SMS API Key is not configured.' };
  }
  const defaultEnvSender = sanitizeSenderId(creds.defaultSenderId);
  const rawSender =
    !params.senderId || (params.senderId.trim().toUpperCase() === 'EDUGAP' && defaultEnvSender)
      ? defaultEnvSender || params.senderId || 'EDUGAP'
      : params.senderId;
  const cleanSender = sanitizeSenderId(rawSender) || 'EDUGAP';
  const sandbox = creds.sandbox;

  const trySend = async (senderToUse: string) => {
    const bodyPayload: Record<string, unknown> = {
      sender: senderToUse,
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
    const rawText = await response.text();
    let data: Record<string, unknown> = {};
    try {
      data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      data = { message: rawText.slice(0, 200) };
    }
    const apiStatus = String(data.status || '').toLowerCase();
    return {
      ok: response.ok && apiStatus !== 'error' && apiStatus !== 'fail',
      httpStatus: response.status,
      data,
    };
  };

  try {
    let attempt = await trySend(cleanSender);
    if (!attempt.ok) {
      const msg = String(attempt.data.message || attempt.data.error || '').toLowerCase();
      const isSenderErr = msg.includes('sender') || msg.includes('not registered') || msg.includes('unapproved');
      if (isSenderErr && defaultEnvSender && defaultEnvSender.replace(/\s+/g, '').length >= 3 && cleanSender !== defaultEnvSender) {
        attempt = await trySend(defaultEnvSender);
      }
    }
    if (!attempt.ok) {
      return {
        status: 'failed',
        detail: String(attempt.data.message || attempt.data.error || `Arkesel status ${attempt.httpStatus}`),
      };
    }
    return { status: 'delivered', detail: sandbox ? 'Delivered (Sandbox)' : 'Delivered via Arkesel' };
  } catch (err) {
    return { status: 'failed', detail: err instanceof Error ? err.message : 'SMS dispatch error' };
  }
}

async function findPlatformOwnerStatus(adminClient: SupabaseClient): Promise<{
  ownerAccountExists: boolean;
  ownerUserId: string | null;
  ownerEmail: string;
}> {
  const configuredOwnerEmail = getPlatformOwnerEmail();

  try {
    const { data: activeAdmins } = await adminClient
      .from('platform_admins')
      .select('user_id, email, status')
      .eq('status', 'active')
      .limit(1);
    if (activeAdmins && activeAdmins.length > 0) {
      return {
        ownerAccountExists: true,
        ownerUserId: String(activeAdmins[0].user_id || ''),
        ownerEmail: String(activeAdmins[0].email || configuredOwnerEmail).toLowerCase(),
      };
    }
  } catch {
    // fallback if schema not ready
  }

  try {
    const { data: profileOwner } = await adminClient
      .from('users_profile')
      .select('uid, email, role')
      .eq('role', 'Platform Super Admin')
      .limit(1);
    if (profileOwner && profileOwner.length > 0) {
      return {
        ownerAccountExists: true,
        ownerUserId: String(profileOwner[0].uid || ''),
        ownerEmail: String(profileOwner[0].email || configuredOwnerEmail).toLowerCase(),
      };
    }
  } catch {
    // fallback if schema not ready
  }

  try {
    for (let page = 1; page <= 10; page += 1) {
      const { data: userList, error } = await adminClient.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (error || !userList?.users?.length) break;
      const matched = userList.users.find(
        (u) => (u.email || '').trim().toLowerCase() === configuredOwnerEmail
      );
      if (matched) {
        return {
          ownerAccountExists: true,
          ownerUserId: matched.id,
          ownerEmail: configuredOwnerEmail,
        };
      }
      if (userList.users.length < 200) break;
    }
  } catch {
    // ignore listUsers errors
  }

  return {
    ownerAccountExists: false,
    ownerUserId: null,
    ownerEmail: configuredOwnerEmail,
  };
}

const STAFF_INVITE_ROLES = new Set([
  'School Administrator',
  'Teacher',
  'Class Teacher',
  'Accountant',
  'Human Resource Manager',
  'Examination Officer',
  'Librarian',
  'Storekeeper',
  'Transport Manager',
  'Non-Teaching Staff',
]);

function generateTemporaryPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = `${upper}${lower}${digits}`;
  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    lower[crypto.randomInt(lower.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    digits[crypto.randomInt(digits.length)],
  ];
  for (let i = chars.length; i < 10; i += 1) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function escapeHtmlText(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function findAuthUserByEmail(
  adminClient: SupabaseClient,
  targetEmail: string
): Promise<User | null> {
  const cleanEmail = targetEmail.trim().toLowerCase();
  if (!cleanEmail) return null;
  try {
    for (let page = 1; page <= 25; page += 1) {
      const { data: userList, error } = await adminClient.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (error || !userList?.users?.length) break;
      const matched = userList.users.find(
        (u) => (u.email || '').trim().toLowerCase() === cleanEmail
      );
      if (matched) return matched;
      if (userList.users.length < 200) break;
    }
  } catch {
    // ignore lookup failures
  }
  return null;
}

type ProvisionAccountStatus =
  | 'created_with_temp_password'
  | 'updated_unactivated_with_temp_password'
  | 'existing_active_account'
  | 'existing_protected'
  | 'no_email_provided'
  | 'skipped'
  | 'failed';

async function provisionStaffAuthWithTempPassword(params: {
  adminClient: SupabaseClient;
  email?: string;
  displayName?: string;
  schoolId: string;
  inviteId: string;
  role: string;
}): Promise<{
  temporaryPassword?: string;
  accountStatus: ProvisionAccountStatus;
  userId?: string;
  detail?: string;
}> {
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      accountStatus: 'no_email_provided',
      detail: 'No email provided; user can sign up with their own email and password via the invite link.',
    };
  }
  if (cleanEmail === getPlatformOwnerEmail()) {
    return {
      accountStatus: 'existing_protected',
      detail: 'Platform Owner account retains its existing credentials.',
    };
  }

  try {
    const { data: adminRow } = await params.adminClient
      .from('platform_admins')
      .select('user_id, status')
      .eq('email', cleanEmail)
      .eq('status', 'active')
      .maybeSingle();
    if (adminRow) {
      return {
        accountStatus: 'existing_protected',
        detail: 'Platform administrator account retains its existing credentials.',
      };
    }
  } catch {
    // ignore if table unavailable
  }

  const cleanName = String(params.displayName || '').trim() || cleanEmail.split('@')[0];
  const tempPassword = generateTemporaryPassword();

  try {
    const { data: created, error: createErr } = await params.adminClient.auth.admin.createUser({
      email: cleanEmail,
      password: tempPassword,
      email_confirm: true,
      user_metadata: {
        displayName: cleanName,
        schoolId: params.schoolId,
        inviteId: params.inviteId,
        role: params.role,
        mustChangePassword: true,
      },
    });

    if (!createErr && created?.user) {
      await params.adminClient
        .from('users_profile')
        .upsert(
          {
            uid: created.user.id,
            email: cleanEmail,
            display_name: cleanName,
            role: 'Unassigned',
            school_id: '',
            status: 'active',
          },
          { onConflict: 'uid', ignoreDuplicates: true }
        );
      return {
        temporaryPassword: tempPassword,
        accountStatus: 'created_with_temp_password',
        userId: created.user.id,
        detail: 'Verified account provisioned with temporary password.',
      };
    }

    const errMsg = (createErr?.message || '').toLowerCase();
    const alreadyExists =
      errMsg.includes('already been registered') ||
      errMsg.includes('already registered') ||
      errMsg.includes('already exists') ||
      errMsg.includes('duplicate');

    if (!alreadyExists) {
      return {
        accountStatus: 'failed',
        detail: createErr?.message || 'Unable to provision auth account.',
      };
    }

    const existing = await findAuthUserByEmail(params.adminClient, cleanEmail);
    if (!existing) {
      return {
        accountStatus: 'existing_active_account',
        detail: 'Existing user account retains its current password.',
      };
    }

    const { data: activeOtherMemberships } = await params.adminClient
      .from('school_members')
      .select('school_id, status')
      .eq('uid', existing.id)
      .eq('status', 'active')
      .neq('school_id', params.schoolId)
      .limit(1);

    const hasOtherActiveSchool = Boolean(activeOtherMemberships && activeOtherMemberships.length > 0);
    const hasNeverSignedIn = !existing.email_confirmed_at || !existing.last_sign_in_at;

    if (hasNeverSignedIn && !hasOtherActiveSchool) {
      const { error: updErr } = await params.adminClient.auth.admin.updateUserById(existing.id, {
        password: tempPassword,
        email_confirm: true,
        user_metadata: {
          ...(existing.user_metadata || {}),
          displayName: cleanName || (existing.user_metadata?.displayName as string | undefined),
          schoolId: params.schoolId,
          inviteId: params.inviteId,
          role: params.role,
          mustChangePassword: true,
        },
      });
      if (!updErr) {
        await params.adminClient
          .from('users_profile')
          .upsert(
            {
              uid: existing.id,
              email: cleanEmail,
              display_name: cleanName,
              role: 'Unassigned',
              school_id: '',
              status: 'active',
            },
            { onConflict: 'uid', ignoreDuplicates: true }
          );
        return {
          temporaryPassword: tempPassword,
          accountStatus: 'updated_unactivated_with_temp_password',
          userId: existing.id,
          detail: 'Unactivated account confirmed and updated with a fresh temporary password.',
        };
      }
    }

    return {
      accountStatus: 'existing_active_account',
      userId: existing.id,
      detail: 'User already has an active EDUGAP account and can sign in using their existing password or Reset Password.',
    };
  } catch (err) {
    return {
      accountStatus: 'failed',
      detail: err instanceof Error ? err.message : 'Unable to provision auth account.',
    };
  }
}

async function dispatchPortalLinkEmail(params: {
  adminClient: SupabaseClient;
  email?: string;
  linkUrl: string;
  displayName?: string;
  schoolId?: string;
  schoolName?: string;
  role?: string;
  inviteId?: string;
  temporaryPassword?: string;
  accountStatus?: ProvisionAccountStatus;
}): Promise<{ status: 'sent' | 'skipped' | 'failed'; detail: string }> {
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { status: 'skipped', detail: 'No email address provided.' };
  }

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const resendFrom = (process.env.RESEND_FROM_EMAIL || '').trim();
  if (resendApiKey && resendFrom) {
    try {
      const safeName = escapeHtmlText(params.displayName || cleanEmail.split('@')[0]);
      const safeSchool = escapeHtmlText(params.schoolName || 'your school');
      const safeRole = escapeHtmlText(params.role || 'Staff');
      const safeEmail = escapeHtmlText(cleanEmail);
      const safeUrl = escapeHtmlText(params.linkUrl);
      const tempPwdBlock = params.temporaryPassword
        ? `<p style="margin:8px 0;"><strong>Temporary Password:</strong> <code style="background:#f1f5f9;padding:3px 8px;border-radius:4px;font-size:14px;">${escapeHtmlText(
            params.temporaryPassword
          )}</code></p><p style="margin:8px 0;color:#475569;font-size:13px;">Sign in using your Email and Temporary Password at the link below, then set your personal password inside the portal.</p>`
        : `<p style="margin:8px 0;color:#475569;font-size:13px;">Sign in via the link below using your existing password (or click Reset Password if needed).</p>`;

      const htmlBody = `
        <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
          <h2 style="margin:0 0 12px;color:#064e3b;">EDUGAP Portal Access · ${safeSchool}</h2>
          <p style="margin:0 0 12px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">You have been invited to access the <strong>${safeRole}</strong> portal for <strong>${safeSchool}</strong>.</p>
          <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:14px;margin:16px 0;">
            <p style="margin:6px 0;"><strong>Portal Email:</strong> ${safeEmail}</p>
            ${tempPwdBlock}
          </div>
          <p style="margin:18px 0;">
            <a href="${safeUrl}" style="display:inline-block;background:#065f46;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Open ${safeRole} Sign-In Portal</a>
          </p>
          <p style="margin:12px 0 0;font-size:12px;color:#64748b;">Or paste this link in your browser: ${safeUrl}</p>
        </div>
      `;

      const textBody = [
        `EDUGAP Portal Access - ${params.schoolName || 'School Portal'}`,
        `Hello ${params.displayName || cleanEmail},`,
        `You have been invited to the ${params.role || 'Staff'} portal.`,
        `Portal Sign-In Link: ${params.linkUrl}`,
        `Email: ${cleanEmail}`,
        params.temporaryPassword
          ? `Temporary Password: ${params.temporaryPassword} (Please change your password after logging in.)`
          : `Use your existing password or click Reset Password on the sign-in page.`,
      ].join('\n');

      const rRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [cleanEmail],
          subject: `${params.schoolName || 'EDUGAP'} · ${params.role || 'Portal'} Sign-In Credentials`,
          html: htmlBody,
          text: textBody,
        }),
      });
      if (rRes.ok) {
        return {
          status: 'sent',
          detail: params.temporaryPassword
            ? `Portal sign-in link & temporary password emailed to ${cleanEmail}.`
            : `Portal sign-in email sent to ${cleanEmail}.`,
        };
      }
    } catch {
      // fall back to Supabase Auth email dispatch below
    }
  }

  try {
    // When auth account was pre-provisioned with a temporary password, skip inviteUserByEmail
    // (which expects no existing confirmed user) and send a Supabase sign-in link via signInWithOtp.
    if (
      params.temporaryPassword ||
      params.accountStatus === 'existing_active_account' ||
      params.accountStatus === 'existing_protected'
    ) {
      const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
      const anon = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
      if (url && anon) {
        const ephemeralClient = createClient(url, anon, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { error: otpErr } = await ephemeralClient.auth.signInWithOtp({
          email: cleanEmail,
          options: {
            emailRedirectTo: params.linkUrl,
            shouldCreateUser: false,
          },
        });
        if (!otpErr) {
          return {
            status: 'sent',
            detail: params.temporaryPassword
              ? `Sign-in link emailed to ${cleanEmail}. Temporary password is sent via SMS (and shown for copying).`
              : `Portal sign-in email sent to ${cleanEmail}.`,
          };
        }
        return { status: 'failed', detail: otpErr.message };
      }
      return {
        status: params.temporaryPassword ? 'sent' : 'skipped',
        detail: params.temporaryPassword
          ? 'Verified account & temporary password provisioned; configure RESEND_API_KEY or VITE_SUPABASE_ANON_KEY to dispatch email.'
          : 'Supabase anon key unavailable for sign-in email.',
      };
    }

    const { error: inviteErr } = await params.adminClient.auth.admin.inviteUserByEmail(cleanEmail, {
      redirectTo: params.linkUrl,
      data: {
        displayName: params.displayName || cleanEmail.split('@')[0],
        schoolId: params.schoolId || '',
        inviteId: params.inviteId || '',
        role: params.role || '',
      },
    });
    if (!inviteErr) {
      return { status: 'sent', detail: `Portal activation email sent to ${cleanEmail}.` };
    }

    const errLower = inviteErr.message.toLowerCase();
    const alreadyExists =
      errLower.includes('already been registered') ||
      errLower.includes('already registered') ||
      errLower.includes('already exists');

    if (alreadyExists) {
      const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
      const anon = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
      if (url && anon) {
        const ephemeralClient = createClient(url, anon, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { error: otpErr } = await ephemeralClient.auth.signInWithOtp({
          email: cleanEmail,
          options: {
            emailRedirectTo: params.linkUrl,
            shouldCreateUser: false,
          },
        });
        if (!otpErr) {
          return { status: 'sent', detail: `Portal sign-in email sent to ${cleanEmail}.` };
        }
        return { status: 'failed', detail: otpErr.message };
      }
    }

    return { status: 'failed', detail: inviteErr.message };
  } catch (err) {
    return { status: 'failed', detail: err instanceof Error ? err.message : 'Email dispatch failed.' };
  }
}

export interface AuthContext {
  user: User;
  isPlatformAdmin: boolean;
  adminClient: SupabaseClient;
}

export async function authenticateBearer(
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
  const { data: activeAdmins } = await adminRes.client
    .from('platform_admins')
    .select('user_id, status')
    .eq('status', 'active')
    .limit(5);

  const hasRegisteredOwner = Boolean(activeAdmins && activeAdmins.length > 0);
  const matchesRegisteredOwner = Boolean(
    activeAdmins?.some((row) => String(row.user_id) === data.user.id)
  );
  // Single-owner guarantee: if an owner is already registered in platform_admins, ONLY that user_id is owner.
  const isPlatformAdmin = hasRegisteredOwner ? matchesRegisteredOwner : isOwnerEmail;
  return { user: data.user, isPlatformAdmin, adminClient: adminRes.client };
}

export async function verifySchoolAdminAccess(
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

export async function verifySchoolMemberAccess(
  client: SupabaseClient,
  schoolId: string,
  uid: string,
  isPlatformAdmin: boolean
): Promise<{ allowed: boolean; role?: string; linkedStudentIds?: string[]; employeeId?: string }> {
  if (isPlatformAdmin) return { allowed: true, role: 'Platform Super Admin' };
  const { data: sch } = await client
    .from('schools')
    .select('id, approved, subscription_status, owner_uid')
    .eq('id', schoolId)
    .maybeSingle();
  if (!sch || sch.approved !== true || sch.subscription_status === 'suspended') {
    return { allowed: false };
  }
  const { data: mem } = await client
    .from('school_members')
    .select('role, status, linked_student_ids, employee_id')
    .eq('school_id', schoolId)
    .eq('uid', uid)
    .maybeSingle();
  if (!mem || mem.status !== 'active') return { allowed: false };
  return {
    allowed: true,
    role: String(mem.role),
    linkedStudentIds: Array.isArray(mem.linked_student_ids)
      ? (mem.linked_student_ids as unknown[]).map((v) => String(v))
      : [],
    employeeId: mem.employee_id ? String(mem.employee_id) : undefined,
  };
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
  app.get('/api/supabase/status', async (_req, res) => {
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const anon = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
    const service = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    let ownerEmail = getPlatformOwnerEmail();
    let schemaReady = false;
    let ownerAccountExists = false;

    const adminRes = getSupabaseAdminClient();
    if (adminRes.ok && adminRes.client) {
      try {
        const { error: schemaErr } = await adminRes.client
          .from('users_profile')
          .select('uid')
          .limit(1);
        schemaReady = !schemaErr;
      } catch {
        schemaReady = false;
      }

      const ownerStatus = await findPlatformOwnerStatus(adminRes.client);
      ownerAccountExists = ownerStatus.ownerAccountExists;
      ownerEmail = ownerStatus.ownerEmail;
    }

    res.json({
      configured: Boolean(url && service),
      clientConfigured: Boolean((process.env.VITE_SUPABASE_URL || '').trim() && anon),
      serverConfigured: Boolean(url && service),
      schemaReady,
      ownerAccountExists,
      ownerEmail,
    });
  });

  // Single-Owner Lockout Guard: check whether owner initialization is still permitted
  app.post('/api/auth/owner-init-check', async (req, res) => {
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const requestedEmail = String(req.body?.email || '').trim().toLowerCase();
    const expectedOwnerEmail = getPlatformOwnerEmail();
    const ownerStatus = await findPlatformOwnerStatus(adminRes.client);

    if (ownerStatus.ownerAccountExists) {
      return res.status(403).json({
        allowed: false,
        ownerAccountExists: true,
        error: 'An application owner already exists. Creating another owner account is permanently disabled.',
      });
    }
    if (requestedEmail && requestedEmail !== expectedOwnerEmail) {
      return res.status(403).json({
        allowed: false,
        ownerAccountExists: false,
        error: `Only the designated Platform Owner email (${expectedOwnerEmail}) may initialize the owner account.`,
      });
    }
    return res.json({ allowed: true, ownerAccountExists: false });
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
      let grantOwnerRole = false;
      if (isPlatformAdmin && email.toLowerCase() === getPlatformOwnerEmail()) {
        const { data: existingOwners } = await adminClient
          .from('platform_admins')
          .select('user_id, status')
          .eq('status', 'active')
          .limit(5);
        const otherActiveOwner = existingOwners?.some((row) => String(row.user_id) !== user.id);
        if (!otherActiveOwner) {
          grantOwnerRole = true;
          await adminClient.from('platform_admins').upsert({
            user_id: user.id,
            email,
            display_name: displayName || 'Platform Super Admin',
            role: 'Platform Super Admin',
            status: 'active',
          });
        }
      }

      const { data: existingProf, error: profSelErr } = await adminClient
        .from('users_profile')
        .select('*')
        .eq('uid', user.id)
        .maybeSingle();

      if (profSelErr) {
        if (isMissingSchemaError(profSelErr)) {
          return res.status(503).json({
            code: 'SCHEMA_NOT_READY',
            error:
              'Supabase database tables are not initialized yet. Run supabase/migrations/001_edugap_schema_and_rls.sql in your Supabase SQL Editor.',
          });
        }
        throw profSelErr;
      }

      let profileRow = existingProf;
      if (!profileRow) {
        const { data: inserted, error: insErr } = await adminClient
          .from('users_profile')
          .upsert({
            uid: user.id,
            email,
            display_name: displayName,
            role: grantOwnerRole ? 'Platform Super Admin' : 'Unassigned',
            school_id: grantOwnerRole ? 'platform' : '',
            linked_student_ids: [],
            employee_id: '',
            status: 'active',
          })
          .select('*')
          .single();
        if (insErr) {
          if (isMissingSchemaError(insErr)) {
            return res.status(503).json({
              code: 'SCHEMA_NOT_READY',
              error:
                'Supabase database tables are not initialized yet. Run supabase/migrations/001_edugap_schema_and_rls.sql in your Supabase SQL Editor.',
            });
          }
          throw insErr;
        }
        profileRow = inserted;
      } else if (grantOwnerRole && profileRow.role !== 'Platform Super Admin') {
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
        smsLimit: 100,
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

      // Automatically create/register the school's Sender ID in Arkesel in the background
      const requestedSender = sanitizeSenderId(String(payload.smsSenderId || ''));
      if (requestedSender && requestedSender.replace(/\s+/g, '').length >= 3) {
        await Promise.race([
          syncAndAutoRegisterSchoolSenderId({
            adminClient,
            schoolId,
            senderId: requestedSender,
            schoolName: name,
            baseOrigin: getSafeOrigin(req),
            autoRegister: true,
          }).catch(() => null),
          new Promise((resolve) => setTimeout(resolve, 3500)),
        ]);
      }

      const { data: finalSchoolRow } = await adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle();
      return res.json({
        school: mapSchoolRowToModel((finalSchoolRow || { ...insertedSchool, data: updatedExtra }) as Record<string, unknown>),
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
      if (String(inviteRow.role) === 'Platform Super Admin' || String(inviteRow.role) === 'Owner') {
        return res.status(403).json({ error: 'Invalid role on portal invitation.' });
      }
      if (inviteRow.status === 'revoked') {
        return res.status(409).json({ error: 'This invitation link has been revoked by your School Administrator.' });
      }
      if (inviteRow.status === 'pending' && inviteRow.expires_at && new Date(String(inviteRow.expires_at)).getTime() < Date.now()) {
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

      // Returning sign-in via already-activated SMS/Email link
      if (inviteRow.status === 'claimed') {
        const claimedUid = String(inviteRow.claimed_by_uid || '').trim();
        const claimedEmail = String(inviteRow.claimed_by_email || '').trim().toLowerCase();
        const targetEmail = String(inviteRow.target_email || '').trim().toLowerCase();
        const userEmail = String(user.email || '').trim().toLowerCase();

        const matchesClaimedUser =
          (claimedUid && claimedUid === user.id) ||
          (!claimedUid && Boolean(existingMember) && String(existingMember.invite_id || '') === String(inviteRow.id)) ||
          (!claimedUid && Boolean(targetEmail) && Boolean(userEmail) && targetEmail === userEmail) ||
          (Boolean(claimedEmail) && Boolean(userEmail) && claimedEmail === userEmail && Boolean(existingMember));

        if (!matchesClaimedUser) {
          return res.status(409).json({
            error: 'This invitation link has already been activated by a different account. Sign in with the original email or request a new link.',
          });
        }
        if (existingMember?.status === 'suspended') {
          return res.status(403).json({
            error: 'Your school portal access is currently suspended. Contact your School Administrator.',
          });
        }
        if (existingMember?.status === 'pending_approval') {
          return res.status(403).json({
            error: 'Your staff account is pending School Administrator approval.',
          });
        }

        const mergedLinked = Array.from(
          new Set([
            ...(Array.isArray(existingMember?.linked_student_ids) ? (existingMember.linked_student_ids as string[]) : []),
            ...(Array.isArray(inviteRow.linked_student_ids) ? (inviteRow.linked_student_ids as string[]) : []),
          ])
        );
        const returningRole = String(existingMember?.role || inviteRow.role);
        const returningEmpId = String(existingMember?.employee_id || inviteRow.employee_id || '');
        const returningName =
          String(existingMember?.display_name || inviteRow.target_name || user.user_metadata?.displayName || '').trim() ||
          (user.email || '').split('@')[0] ||
          'Portal User';

        let savedMember = existingMember;
        if (!savedMember) {
          const { data: insertedMem, error: insMemErr } = await adminClient
            .from('school_members')
            .upsert(
              {
                id: user.id,
                school_id: schoolId,
                uid: user.id,
                email: user.email || '',
                display_name: returningName,
                phone: inviteRow.target_phone || null,
                role: returningRole,
                linked_student_ids: mergedLinked,
                employee_id: returningEmpId || null,
                invite_id: String(inviteRow.id),
                status: 'active',
              },
              { onConflict: 'school_id,uid' }
            )
            .select('*')
            .single();
          if (insMemErr) throw insMemErr;
          savedMember = insertedMem;
        }

        if (!isPlatformAdmin) {
          await adminClient
            .from('users_profile')
            .update({
              display_name: returningName,
              school_id: schoolId,
              role: returningRole,
              linked_student_ids: mergedLinked,
              employee_id: returningEmpId,
              status: 'active',
            })
            .eq('uid', user.id);
        }

        return res.json({
          returning: true,
          invite: mapInviteRowToModel(inviteRow),
          member: mapMemberRowToModel(savedMember as Record<string, unknown>),
          school: mapSchoolRowToModel(schoolRow as Record<string, unknown>),
        });
      }

      if (inviteRow.status !== 'pending') {
        return res.status(409).json({ error: 'This invite is no longer active.' });
      }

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
          usage_count: Number(inviteRow.usage_count || 0) + 1,
        })
        .eq('id', String(inviteRow.id))
        .select('*')
        .single();

      await adminClient
        .from('public_invite_meta')
        .update({
          status: 'claimed',
          usage_count: Number(inviteRow.usage_count || 0) + 1,
        })
        .eq('id', String(inviteRow.id));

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
        returning: false,
        invite: mapInviteRowToModel((updatedInvite || inviteRow) as Record<string, unknown>),
        member: mapMemberRowToModel(savedMember as Record<string, unknown>),
        school: mapSchoolRowToModel(schoolRow as Record<string, unknown>),
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to activate invite.' });
    }
  });

  // Zero-PII public lookup for /join-school/:token & /?invite=:token
  app.get('/api/public/invite/:token', async (req, res) => {
    const adminRes = getSupabaseAdminClient();
    if (!adminRes.ok || !adminRes.client) {
      return res.status(412).json({ error: adminRes.error || 'Supabase server not configured.' });
    }
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'Token required.' });

    const { data: meta, error: metaErr } = await adminRes.client
      .from('public_invite_meta')
      .select('*')
      .eq('id', token)
      .maybeSingle();

    if (metaErr && isMissingSchemaError(metaErr)) {
      return res.status(503).json({
        error: 'Database tables are not initialized yet. Run supabase/migrations/001_edugap_schema_and_rls.sql in Supabase SQL Editor.',
      });
    }
    if (meta) {
      return res.json({
        id: meta.id,
        inviteCode: meta.invite_code,
        schoolId: meta.school_id,
        schoolName: meta.school_name,
        schoolCode: meta.school_code,
        logoUrl: meta.logo_url || '',
        role: meta.default_role_hint || 'Teacher',
        inviteType: meta.invite_type,
        status: meta.status,
        expiresAt: meta.expires_at || undefined,
        maxUses: meta.max_uses ?? null,
        usageCount: meta.usage_count ?? 0,
        requiredFields: Array.isArray(meta.required_fields) ? meta.required_fields : [],
        defaultRoleHint: meta.default_role_hint || 'Teacher',
        createdAt: meta.created_at,
      });
    }

    // Zero-PII fallback lookup from portal_invites if public_invite_meta was missing
    let invRow: Record<string, unknown> | null = null;
    const { data: byId } = await adminRes.client
      .from('portal_invites')
      .select('id, invite_code, school_id, role, invite_type, status, expires_at, max_uses, usage_count, required_fields, created_at, data')
      .eq('id', token)
      .maybeSingle();
    if (byId) {
      invRow = byId as Record<string, unknown>;
    } else {
      const { data: byCode } = await adminRes.client
        .from('portal_invites')
        .select('id, invite_code, school_id, role, invite_type, status, expires_at, max_uses, usage_count, required_fields, created_at, data')
        .eq('invite_code', token)
        .maybeSingle();
      if (byCode) invRow = byCode as Record<string, unknown>;
    }

    if (!invRow) return res.status(404).json({ error: 'Invitation link not found.' });

    const { data: sch } = await adminRes.client
      .from('schools')
      .select('name, school_code, data')
      .eq('id', String(invRow.school_id))
      .maybeSingle();
    const invExtra = (invRow.data && typeof invRow.data === 'object' ? invRow.data : {}) as Record<string, unknown>;
    const schExtra = (sch?.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;

    return res.json({
      id: invRow.id,
      inviteCode: invRow.invite_code,
      schoolId: invRow.school_id,
      schoolName: String(sch?.name || invExtra.schoolName || 'EDUGAP School'),
      schoolCode: String(sch?.school_code || invExtra.schoolCode || ''),
      logoUrl: String(schExtra.logoUrl || ''),
      role: String(invRow.role || 'Teacher'),
      inviteType: invRow.invite_type || 'direct',
      status: invRow.status,
      expiresAt: invRow.expires_at || undefined,
      maxUses: invRow.max_uses ?? null,
      usageCount: invRow.usage_count ?? 0,
      requiredFields: Array.isArray(invRow.required_fields) ? invRow.required_fields : [],
      defaultRoleHint: String(invRow.role || 'Teacher'),
      createdAt: invRow.created_at,
    });
  });

  // Provision a portal invite (with automatic server-side temporary password for staff & school admin emails)
  app.post('/api/invites/provision', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { user, isPlatformAdmin, adminClient } = ctx;
    const body = (req.body || {}) as {
      schoolId?: string;
      role?: string;
      targetName?: string;
      targetPhone?: string;
      targetEmail?: string;
      linkedStudentIds?: string[];
      employeeId?: string;
      expiresInDays?: number;
      inviteType?: 'direct' | 'staff_join_link';
      maxUses?: number | null;
      requiredFields?: string[];
      appOrigin?: string;
    };

    const schoolId = String(body.schoolId || '').trim();
    const role = String(body.role || '').trim();
    const targetName = String(body.targetName || '').trim();
    const targetPhone = body.targetPhone ? String(body.targetPhone).trim() : '';
    const targetEmail = body.targetEmail ? String(body.targetEmail).trim().toLowerCase() : '';
    const inviteType = body.inviteType === 'staff_join_link' ? 'staff_join_link' : 'direct';

    if (!schoolId || !role || !targetName) {
      return res.status(400).json({ error: 'schoolId, role, and targetName are required.' });
    }
    if (role === 'Platform Super Admin' || role === 'Owner') {
      return res.status(403).json({ error: 'Owner / Platform Super Admin accounts cannot be invited via school portal invites.' });
    }

    const adminAllowed = await verifySchoolAdminAccess(adminClient, schoolId, user.id, isPlatformAdmin);
    if (!adminAllowed) {
      return res.status(403).json({ error: 'Only School Administrators or the Platform Owner may issue portal invitations.' });
    }

    try {
      const { data: schoolRow } = await adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle();
      if (!schoolRow) {
        return res.status(404).json({ error: 'School tenant not found.' });
      }
      const schoolExtra = (schoolRow.data && typeof schoolRow.data === 'object' ? schoolRow.data : {}) as Record<string, unknown>;
      const schoolName = String(schoolRow.name || schoolExtra.name || 'EDUGAP School');
      const schoolCode = String(schoolRow.school_code || schoolExtra.schoolCode || '');
      const schoolLogo = typeof schoolExtra.logoUrl === 'string' && schoolExtra.logoUrl.length <= 300000 ? schoolExtra.logoUrl : '';

      const inviteId = `${inviteType === 'staff_join_link' ? 'join' : 'inv'}_${crypto.randomBytes(5).toString('hex')}`;
      const activationCode = `EDG-${crypto.randomInt(100000, 1000000)}`;
      const expiresInDays = typeof body.expiresInDays === 'number' && body.expiresInDays > 0 ? body.expiresInDays : 14;
      const expiresAt = new Date(Date.now() + expiresInDays * 86400000).toISOString();
      const nowIso = new Date().toISOString();

      const linkedStudentIds = Array.isArray(body.linkedStudentIds)
        ? body.linkedStudentIds.map((x) => String(x)).filter(Boolean)
        : [];
      const requiredFields = Array.isArray(body.requiredFields)
        ? body.requiredFields.map((x) => String(x)).filter(Boolean)
        : [];

      const inviteData = {
        id: inviteId,
        inviteCode: inviteId,
        schoolId,
        schoolName,
        schoolCode,
        role,
        targetName,
        targetPhone: targetPhone || undefined,
        targetEmail: targetEmail || undefined,
        linkedStudentIds: linkedStudentIds.length ? linkedStudentIds : undefined,
        employeeId: body.employeeId ? String(body.employeeId).trim() : undefined,
        inviteType,
        expiresAt,
        maxUses: typeof body.maxUses === 'number' ? body.maxUses : null,
        usageCount: inviteType === 'staff_join_link' ? 0 : undefined,
        requiredFields: requiredFields.length ? requiredFields : undefined,
        activationCode,
        status: 'pending',
        createdByUid: user.id,
        createdAt: nowIso,
      };

      const { error: invErr } = await adminClient.from('portal_invites').insert({
        id: inviteId,
        invite_code: inviteId,
        school_id: schoolId,
        role,
        invite_type: inviteType,
        status: 'pending',
        target_name: targetName,
        target_phone: targetPhone || null,
        target_email: targetEmail || null,
        linked_student_ids: linkedStudentIds,
        employee_id: body.employeeId ? String(body.employeeId).trim() : null,
        expires_at: expiresAt,
        max_uses: typeof body.maxUses === 'number' ? body.maxUses : null,
        usage_count: 0,
        required_fields: requiredFields,
        activation_code: activationCode,
        created_by_uid: user.id,
        data: inviteData,
      });
      if (invErr) throw invErr;

      await adminClient.from('public_invite_meta').insert({
        id: inviteId,
        invite_code: inviteId,
        school_id: schoolId,
        school_name: schoolName,
        school_code: schoolCode,
        logo_url: schoolLogo,
        invite_type: inviteType,
        status: 'pending',
        expires_at: expiresAt,
        max_uses: typeof body.maxUses === 'number' ? body.maxUses : null,
        usage_count: 0,
        required_fields: requiredFields,
        default_role_hint: role,
      });

      const originHeader =
        typeof body.appOrigin === 'string' && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(body.appOrigin.trim())
          ? body.appOrigin.trim()
          : getSafeOrigin(req);
      const signupUrl =
        inviteType === 'staff_join_link'
          ? `${originHeader}/join-school/${inviteId}`
          : `${originHeader}/?invite=${encodeURIComponent(inviteId)}&role=${encodeURIComponent(role)}`;

      let temporaryPassword: string | undefined;
      let accountStatus: ProvisionAccountStatus = 'skipped';
      let accountDetail: string | undefined;

      if (inviteType !== 'staff_join_link' && STAFF_INVITE_ROLES.has(role)) {
        const provisioned = await provisionStaffAuthWithTempPassword({
          adminClient,
          email: targetEmail,
          displayName: targetName,
          schoolId,
          inviteId,
          role,
        });
        temporaryPassword = provisioned.temporaryPassword;
        accountStatus = provisioned.accountStatus;
        accountDetail = provisioned.detail;
      }

      let emailResult: { status: 'sent' | 'skipped' | 'failed'; detail: string } | undefined;
      if (inviteType !== 'staff_join_link' && targetEmail) {
        emailResult = await dispatchPortalLinkEmail({
          adminClient,
          email: targetEmail,
          linkUrl: signupUrl,
          displayName: targetName,
          schoolId,
          schoolName,
          role,
          inviteId,
          temporaryPassword,
          accountStatus,
        });
      }

      return res.json({
        invite: inviteData,
        signupUrl,
        temporaryPassword,
        accountStatus,
        accountDetail,
        emailResult,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to provision portal invite.',
      });
    }
  });

  // Dispatch a portal activation/sign-in link via Email for an issued invite
  app.post('/api/invites/dispatch-email', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { schoolId, inviteId, email, fullName, role, signupUrl } = (req.body || {}) as {
      schoolId?: string;
      inviteId?: string;
      email?: string;
      fullName?: string;
      role?: string;
      signupUrl?: string;
    };

    if (!schoolId || !inviteId || !email) {
      return res.status(400).json({ error: 'schoolId, inviteId, and email are required.' });
    }

    const adminAllowed = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!adminAllowed) {
      return res.status(403).json({ error: 'Only School Administrators or the Platform Owner may dispatch portal invitations.' });
    }

    const { data: inv } = await ctx.adminClient
      .from('portal_invites')
      .select('id, school_id, role, status, target_name')
      .eq('id', inviteId)
      .eq('school_id', schoolId)
      .maybeSingle();

    if (!inv || inv.status === 'revoked') {
      return res.status(404).json({ error: 'Active invitation not found for this school.' });
    }

    const { data: sch } = await ctx.adminClient
      .from('schools')
      .select('name')
      .eq('id', schoolId)
      .maybeSingle();

    const origin = getSafeOrigin(req);
    const resolvedLink =
      signupUrl && signupUrl.startsWith(origin)
        ? signupUrl
        : `${origin}/?invite=${encodeURIComponent(inviteId)}&role=${encodeURIComponent(role || String(inv.role))}`;

    const emailRes = await dispatchPortalLinkEmail({
      adminClient: ctx.adminClient,
      email,
      linkUrl: resolvedLink,
      displayName: fullName || String(inv.target_name || ''),
      schoolId,
      schoolName: sch?.name ? String(sch.name) : undefined,
      role: role || String(inv.role),
      inviteId,
    });

    return res.json({ ok: emailRes.status === 'sent', ...emailRes });
  });

  // Ensure an already-active parent has a personal portal_invites link & updated linkedStudentIds
  app.post('/api/invites/ensure-parent-link', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { schoolId, parentUid, studentId } = (req.body || {}) as {
      schoolId?: string;
      parentUid?: string;
      studentId?: string;
    };
    if (!schoolId || !parentUid || !studentId) {
      return res.status(400).json({ error: 'schoolId, parentUid, and studentId are required.' });
    }

    const adminAllowed = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!adminAllowed) {
      return res.status(403).json({ error: 'Only School Administrators or the Platform Owner may link guardians to students.' });
    }

    try {
      const { data: mem } = await ctx.adminClient
        .from('school_members')
        .select('*')
        .eq('school_id', schoolId)
        .eq('uid', parentUid)
        .maybeSingle();
      if (!mem) return res.status(404).json({ error: 'Parent membership not found.' });

      const mergedIds = Array.from(
        new Set([...(Array.isArray(mem.linked_student_ids) ? (mem.linked_student_ids as string[]) : []), studentId])
      );

      let inviteId = String(mem.invite_id || '').trim();
      const { data: existingInv } = inviteId
        ? await ctx.adminClient
            .from('portal_invites')
            .select('*')
            .eq('id', inviteId)
            .eq('school_id', schoolId)
            .maybeSingle()
        : { data: null };

      const origin = getSafeOrigin(req);
      if (existingInv && existingInv.status !== 'revoked') {
        await ctx.adminClient
          .from('portal_invites')
          .update({ linked_student_ids: mergedIds })
          .eq('id', inviteId);
      } else {
        const { data: sch } = await ctx.adminClient
          .from('schools')
          .select('id, name, school_code, data')
          .eq('id', schoolId)
          .maybeSingle();
        const schExtra = (sch?.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
        inviteId = `inv_${crypto.randomBytes(4).toString('hex')}`;
        const nowIso = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 365 * 86400000).toISOString();

        await ctx.adminClient.from('portal_invites').insert({
          id: inviteId,
          invite_code: inviteId,
          school_id: schoolId,
          role: 'Parent',
          invite_type: 'direct',
          status: 'claimed',
          target_name: String(mem.display_name || 'Parent'),
          target_phone: mem.phone || null,
          target_email: mem.email || null,
          linked_student_ids: mergedIds,
          expires_at: expiresAt,
          max_uses: 1,
          usage_count: 1,
          claimed_by_uid: String(mem.uid),
          claimed_by_email: String(mem.email || ''),
          claimed_at: nowIso,
          created_by_uid: ctx.user.id,
          data: {
            id: inviteId,
            inviteCode: inviteId,
            schoolId,
            schoolName: String(sch?.name || ''),
            schoolCode: String(sch?.school_code || ''),
            role: 'Parent',
            inviteType: 'direct',
            status: 'claimed',
            linkedStudentIds: mergedIds,
            createdAt: nowIso,
          },
        });

        await ctx.adminClient.from('public_invite_meta').insert({
          id: inviteId,
          invite_code: inviteId,
          school_id: schoolId,
          school_name: String(sch?.name || 'EDUGAP School'),
          school_code: String(sch?.school_code || ''),
          logo_url: typeof schExtra.logoUrl === 'string' && schExtra.logoUrl.length <= 300000 ? schExtra.logoUrl : '',
          invite_type: 'direct',
          status: 'claimed',
          expires_at: expiresAt,
          max_uses: 1,
          usage_count: 1,
          required_fields: [],
          default_role_hint: 'Parent',
        });
      }

      await ctx.adminClient
        .from('school_members')
        .update({ linked_student_ids: mergedIds, invite_id: inviteId })
        .eq('school_id', schoolId)
        .eq('uid', parentUid);

      await ctx.adminClient
        .from('users_profile')
        .update({ linked_student_ids: mergedIds })
        .eq('uid', parentUid);

      return res.json({
        inviteId,
        signupUrl: `${origin}/?invite=${encodeURIComponent(inviteId)}&role=Parent`,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update parent link.' });
    }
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

        const origin = getSafeOrigin(req);
        const personalInviteId = `inv_${crypto.randomBytes(4).toString('hex')}`;
        const nowIso = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 365 * 86400000).toISOString();
        const staffPortalLink = `${origin}/?invite=${encodeURIComponent(personalInviteId)}&role=${encodeURIComponent(finalRole)}`;
        const schExtra = (schoolRow?.data && typeof schoolRow.data === 'object' ? schoolRow.data : {}) as Record<string, unknown>;

        await adminClient.from('portal_invites').insert({
          id: personalInviteId,
          invite_code: personalInviteId,
          school_id: schoolId,
          role: finalRole,
          invite_type: 'direct',
          status: 'claimed',
          target_name: String(appRow.full_name || 'Staff Member'),
          target_phone: appRow.phone ? String(appRow.phone) : null,
          target_email: appRow.email ? String(appRow.email) : null,
          employee_id: empId,
          expires_at: expiresAt,
          max_uses: 1,
          usage_count: 1,
          claimed_by_uid: String(appRow.applicant_uid),
          claimed_by_email: String(appRow.email || ''),
          claimed_at: nowIso,
          created_by_uid: user.id,
          data: {
            id: personalInviteId,
            inviteCode: personalInviteId,
            schoolId,
            schoolName,
            schoolCode: String(schoolRow?.school_code || ''),
            role: finalRole,
            inviteType: 'direct',
            status: 'claimed',
            employeeId: empId,
            createdAt: nowIso,
          },
        });

        await adminClient.from('public_invite_meta').insert({
          id: personalInviteId,
          invite_code: personalInviteId,
          school_id: schoolId,
          school_name: schoolName,
          school_code: String(schoolRow?.school_code || ''),
          logo_url: typeof schExtra.logoUrl === 'string' && schExtra.logoUrl.length <= 300000 ? schExtra.logoUrl : '',
          invite_type: 'direct',
          status: 'claimed',
          expires_at: expiresAt,
          max_uses: 1,
          usage_count: 1,
          required_fields: [],
          default_role_hint: finalRole,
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
            invite_id: personalInviteId,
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
            reviewed_at: nowIso,
            data: {
              ...appData,
              status: 'approved',
              assignedRole: finalRole,
              approvedRole: finalRole,
              employeeId: empId,
              personalInviteId,
              portalLink: staffPortalLink,
            },
          })
          .eq('id', applicationId);

        const [sms, emailRes] = await Promise.all([
          sendServerSms({
            adminClient,
            senderId,
            recipient: String(appRow.phone || ''),
            message: `EDUGAP (${schoolName}): Hello ${appRow.full_name}, your account is APPROVED as ${finalRole}. Sign in via your portal link: ${staffPortalLink}`,
          }),
          dispatchPortalLinkEmail({
            adminClient,
            email: String(appRow.email || ''),
            linkUrl: staffPortalLink,
            displayName: String(appRow.full_name || ''),
            schoolId,
            role: finalRole,
            inviteId: personalInviteId,
          }),
        ]);

        return res.json({
          employeeId: empId,
          inviteId: personalInviteId,
          portalLink: staffPortalLink,
          sms,
          email: emailRes,
        });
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
          adminClient,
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
        smsLimit: 100,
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

      await adminClient.from('public_invite_meta').insert({
        id: inviteId,
        invite_code: inviteId,
        school_id: schoolId,
        school_name: String(appRow.school_name),
        school_code: schoolCode,
        logo_url: schoolData.logoUrl && schoolData.logoUrl.length <= 300000 ? schoolData.logoUrl : '',
        invite_type: 'direct',
        status: 'pending',
        expires_at: expiresAt,
        max_uses: 1,
        usage_count: 0,
        required_fields: [],
        default_role_hint: 'School Administrator',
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
          review_notes: `Approved as ${schoolCode}. Activation invite sent to School Administrator email & SMS.`,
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

      const adminProvision = await provisionStaffAuthWithTempPassword({
        adminClient,
        email: String(appRow.proposed_admin_email || ''),
        displayName: invitePayload.targetName,
        schoolId,
        inviteId,
        role: 'School Administrator',
      });

      const emailRes = await dispatchPortalLinkEmail({
        adminClient,
        email: String(appRow.proposed_admin_email || ''),
        linkUrl: activationLink,
        displayName: invitePayload.targetName,
        schoolId,
        schoolName: String(appRow.school_name),
        role: 'School Administrator',
        inviteId,
        temporaryPassword: adminProvision.temporaryPassword,
        accountStatus: adminProvision.accountStatus,
      });

      // Automatically submit the school's initial Sender ID to Arkesel in the background
      await Promise.race([
        syncAndAutoRegisterSchoolSenderId({
          adminClient,
          schoolId,
          senderId: schoolData.smsSenderId,
          schoolName: String(appRow.school_name),
          baseOrigin: origin,
          autoRegister: true,
        }).catch(() => null),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);

      const smsMessage = adminProvision.temporaryPassword
        ? `EDUGAP Approved: ${appRow.school_name} (${schoolCode}) is active! School Admin Link: ${activationLink} | Email: ${appRow.proposed_admin_email} | Temp Password: ${adminProvision.temporaryPassword} (Change password after login)`
        : `EDUGAP Approved: ${appRow.school_name} (${schoolCode}) is active! Activate School Admin portal: ${activationLink} Code: ${activationCode}`;

      const sms = await sendServerSms({
        adminClient,
        senderId: schoolData.smsSenderId,
        recipient: invitePayload.targetPhone,
        message: smsMessage,
      });

      const { data: latestSch } = await adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle();
      return res.json({
        school: mapSchoolRowToModel((latestSch || insertedSchool) as Record<string, unknown>),
        inviteId,
        activationCode,
        activationLink,
        temporaryPassword: adminProvision.temporaryPassword,
        accountStatus: adminProvision.accountStatus,
        smsStatus: sms.status,
        emailStatus: emailRes.status,
        emailDetail: emailRes.detail,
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

  // Platform Owner: Inspect masked Platform SMS API Key & Platform Billing Gateway status
  app.get('/api/admin/gateway-settings', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'Platform Owner privileges required.' });

    try {
      const [smsCreds, billingCreds] = await Promise.all([
        resolvePlatformSmsCredentials(ctx.adminClient),
        resolvePaymentGatewayCredentials({
          context: 'platform_billing',
          adminClient: ctx.adminClient,
        }),
      ]);
      return res.json({
        arkeselConfigured: Boolean(smsCreds.apiKey),
        arkeselSource: smsCreds.source,
        arkeselApiKeyMasked: maskSecretValue(smsCreds.apiKey),
        arkeselSandbox: smsCreds.sandbox,
        arkeselDefaultSenderId: smsCreds.defaultSenderId,
        billing: buildMaskedGatewayStatus(billingCreds),
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load platform gateway status.' });
    }
  });

  // Platform Owner: Save single Platform SMS API Key (Arkesel) & Platform Billing Gateway credentials
  app.post('/api/admin/gateway-settings', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'Platform Owner privileges required.' });

    const body = (req.body || {}) as Partial<StoredPlatformSecrets> & { clearFields?: string[] };
    const allowedClear = new Set([
      'arkeselApiKey',
      'arkeselDefaultSenderId',
      'paystackPublicKey',
      'paystackSecretKey',
      'hubtelClientId',
      'hubtelClientSecret',
      'hubtelPosId',
      'mtnMomoSubKey',
      'mtnMomoApiUser',
      'mtnMomoApiKey',
    ]);
    const clearFields = Array.isArray(body.clearFields)
      ? body.clearFields.filter((f) => typeof f === 'string' && allowedClear.has(f))
      : [];

    const updates: Partial<StoredPlatformSecrets> = {};
    if (typeof body.arkeselApiKey === 'string' && body.arkeselApiKey.trim()) {
      updates.arkeselApiKey = body.arkeselApiKey.trim();
    }
    if (typeof body.arkeselSandbox === 'boolean') {
      updates.arkeselSandbox = body.arkeselSandbox;
    }
    if (typeof body.arkeselDefaultSenderId === 'string') {
      const cleaned = body.arkeselDefaultSenderId.replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 11).toUpperCase();
      if (cleaned) updates.arkeselDefaultSenderId = cleaned;
    }
    if (typeof body.paystackPublicKey === 'string' && body.paystackPublicKey.trim()) {
      updates.paystackPublicKey = body.paystackPublicKey.trim();
    }
    if (typeof body.paystackSecretKey === 'string' && body.paystackSecretKey.trim()) {
      updates.paystackSecretKey = body.paystackSecretKey.trim();
    }
    if (typeof body.hubtelClientId === 'string' && body.hubtelClientId.trim()) {
      updates.hubtelClientId = body.hubtelClientId.trim();
    }
    if (typeof body.hubtelClientSecret === 'string' && body.hubtelClientSecret.trim()) {
      updates.hubtelClientSecret = body.hubtelClientSecret.trim();
    }
    if (typeof body.hubtelPosId === 'string' && body.hubtelPosId.trim()) {
      updates.hubtelPosId = body.hubtelPosId.trim();
    }
    if (typeof body.mtnMomoSubKey === 'string' && body.mtnMomoSubKey.trim()) {
      updates.mtnMomoSubKey = body.mtnMomoSubKey.trim();
    }
    if (typeof body.mtnMomoApiUser === 'string' && body.mtnMomoApiUser.trim()) {
      updates.mtnMomoApiUser = body.mtnMomoApiUser.trim();
    }
    if (typeof body.mtnMomoApiKey === 'string' && body.mtnMomoApiKey.trim()) {
      updates.mtnMomoApiKey = body.mtnMomoApiKey.trim();
    }
    if (body.mtnMomoEnvironment === 'live' || body.mtnMomoEnvironment === 'sandbox') {
      updates.mtnMomoEnvironment = body.mtnMomoEnvironment;
    }

    try {
      await writeScopeSecrets<StoredPlatformSecrets>(
        ctx.adminClient,
        'platform',
        updates,
        clearFields,
        ctx.user.email || getPlatformOwnerEmail()
      );
      await ctx.adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: ctx.user.id,
        actor_email: ctx.user.email || getPlatformOwnerEmail(),
        action: 'PLATFORM_GATEWAYS_UPDATED',
        target_type: 'platform',
        target_id: 'gateway_secrets',
        summary: 'Platform Owner updated encrypted SMS / platform billing gateway credentials.',
      });

      const [smsCreds, billingCreds] = await Promise.all([
        resolvePlatformSmsCredentials(ctx.adminClient),
        resolvePaymentGatewayCredentials({
          context: 'platform_billing',
          adminClient: ctx.adminClient,
        }),
      ]);
      return res.json({
        ok: true,
        status: {
          arkeselConfigured: Boolean(smsCreds.apiKey),
          arkeselSource: smsCreds.source,
          arkeselApiKeyMasked: maskSecretValue(smsCreds.apiKey),
          arkeselSandbox: smsCreds.sandbox,
          arkeselDefaultSenderId: smsCreds.defaultSenderId,
          billing: buildMaskedGatewayStatus(billingCreds),
        },
      });
    } catch (err) {
      if (err instanceof GatewaySchemaMissingError) {
        return res.status(503).json({ code: 'GATEWAY_SCHEMA_NOT_READY', error: err.message });
      }
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save platform gateway settings.' });
    }
  });

  // Platform Owner: Set per-school SMS credit limit & available credits
  app.post('/api/admin/schools/:schoolId/sms-quota', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;
    if (!ctx.isPlatformAdmin) return res.status(403).json({ error: 'Platform Owner privileges required.' });

    const schoolId = String(req.params.schoolId || '').trim();
    const { smsLimit, smsCredits } = req.body as { smsLimit?: number; smsCredits?: number };

    const parsedLimit = Number(smsLimit);
    if (!schoolId || !Number.isFinite(parsedLimit) || parsedLimit < 0 || parsedLimit > 5000000) {
      return res.status(400).json({ error: 'Valid non-negative smsLimit is required.' });
    }

    try {
      const { data: sch } = await ctx.adminClient
        .from('schools')
        .select('id, name, data')
        .eq('id', schoolId)
        .maybeSingle();
      if (!sch) return res.status(404).json({ error: 'School not found.' });

      const prevData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
      const cleanLimit = Math.floor(parsedLimit);
      const nextCredits =
        smsCredits !== undefined && Number.isFinite(Number(smsCredits)) && Number(smsCredits) >= 0
          ? Math.floor(Number(smsCredits))
          : Math.min(Number(prevData.smsCredits ?? cleanLimit), cleanLimit);

      const nextData = {
        ...prevData,
        smsLimit: cleanLimit,
        smsCredits: nextCredits,
        updatedAt: new Date().toISOString(),
      };

      const { error } = await ctx.adminClient
        .from('schools')
        .update({ data: nextData, updated_at: new Date().toISOString() })
        .eq('id', schoolId);
      if (error) throw error;

      await ctx.adminClient.from('platform_activities').insert({
        id: genId('act'),
        actor_uid: ctx.user.id,
        actor_email: ctx.user.email || getPlatformOwnerEmail(),
        action: 'SCHOOL_SMS_QUOTA_UPDATED',
        target_type: 'school',
        target_id: schoolId,
        summary: `Set SMS quota for ${String(sch.name)} — Limit: ${cleanLimit}, Available: ${nextCredits} credits.`,
      });

      return res.json({ ok: true, smsLimit: cleanLimit, smsCredits: nextCredits });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update school SMS quota.' });
    }
  });

  // School Member / School Admin: Read masked fee-collection payment gateway status
  app.get('/api/schools/:schoolId/payment-settings', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const [isAdmin, memberRes] = await Promise.all([
      verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
      verifySchoolMemberAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin),
    ]);
    const allowedPaymentViewerRoles = new Set(['Accountant', 'Bursar', 'Parent', 'Student']);
    if (!isAdmin && (!memberRes.allowed || !allowedPaymentViewerRoles.has(String(memberRes.role || '')))) {
      return res.status(403).json({ error: 'Only School Administrators, Finance staff, or linked fee payers may view fee gateway settings.' });
    }

    const creds = await resolvePaymentGatewayCredentials({
      context: 'school_fees',
      schoolId,
      adminClient: ctx.adminClient,
    });
    const status = buildMaskedGatewayStatus(creds);
    if (!isAdmin) {
      return res.json({
        isSchoolAdmin: false,
        paystackConfigured: status.paystackConfigured,
        paystackPublicKey: status.paystackPublicKey,
        paystackMode: status.paystackMode,
        hubtelConfigured: status.hubtelConfigured,
        mtnMomoConfigured: status.mtnMomoConfigured,
        mtnMomoEnvironment: status.mtnMomoEnvironment,
      });
    }
    return res.json({ isSchoolAdmin: true, ...status });
  });

  // School Administrator ONLY: Configure school's own online fee collection gateways (Paystack / Hubtel / MTN MoMo)
  app.post('/api/schools/:schoolId/payment-settings', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const allowed = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!allowed) {
      return res.status(403).json({ error: 'Only an active School Administrator may configure school fee payment credentials.' });
    }

    const body = (req.body || {}) as Partial<StoredPaymentCredentials> & {
      momoMerchantCode?: string;
      clearFields?: string[];
    };
    const allowedClear = new Set([
      'paystackPublicKey',
      'paystackSecretKey',
      'hubtelClientId',
      'hubtelClientSecret',
      'hubtelPosId',
      'mtnMomoSubKey',
      'mtnMomoApiUser',
      'mtnMomoApiKey',
    ]);
    const clearFields = Array.isArray(body.clearFields)
      ? body.clearFields.filter((f) => typeof f === 'string' && allowedClear.has(f))
      : [];

    const updates: Partial<StoredPaymentCredentials> = {};
    if (typeof body.paystackPublicKey === 'string' && body.paystackPublicKey.trim()) {
      updates.paystackPublicKey = body.paystackPublicKey.trim();
    }
    if (typeof body.paystackSecretKey === 'string' && body.paystackSecretKey.trim()) {
      updates.paystackSecretKey = body.paystackSecretKey.trim();
    }
    if (typeof body.hubtelClientId === 'string' && body.hubtelClientId.trim()) {
      updates.hubtelClientId = body.hubtelClientId.trim();
    }
    if (typeof body.hubtelClientSecret === 'string' && body.hubtelClientSecret.trim()) {
      updates.hubtelClientSecret = body.hubtelClientSecret.trim();
    }
    if (typeof body.hubtelPosId === 'string' && body.hubtelPosId.trim()) {
      updates.hubtelPosId = body.hubtelPosId.trim();
    }
    if (typeof body.mtnMomoSubKey === 'string' && body.mtnMomoSubKey.trim()) {
      updates.mtnMomoSubKey = body.mtnMomoSubKey.trim();
    }
    if (typeof body.mtnMomoApiUser === 'string' && body.mtnMomoApiUser.trim()) {
      updates.mtnMomoApiUser = body.mtnMomoApiUser.trim();
    }
    if (typeof body.mtnMomoApiKey === 'string' && body.mtnMomoApiKey.trim()) {
      updates.mtnMomoApiKey = body.mtnMomoApiKey.trim();
    }
    if (body.mtnMomoEnvironment === 'live' || body.mtnMomoEnvironment === 'sandbox') {
      updates.mtnMomoEnvironment = body.mtnMomoEnvironment;
    }

    try {
      const merged = await writeScopeSecrets<StoredPaymentCredentials>(
        ctx.adminClient,
        schoolId,
        updates,
        clearFields,
        ctx.user.email || ctx.user.id
      );

      // Keep ONLY non-secret public identifiers synced on schools.data
      const { data: sch } = await ctx.adminClient.from('schools').select('data').eq('id', schoolId).maybeSingle();
      if (sch) {
        const prevData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
        const nextData: Record<string, unknown> = {
          ...prevData,
          hubtelPosId: merged.hubtelPosId || '',
          paystackPublicKey: merged.paystackPublicKey || '',
          ...(typeof body.momoMerchantCode === 'string' ? { momoMerchantCode: body.momoMerchantCode.trim() } : {}),
          updatedAt: new Date().toISOString(),
        };
        await ctx.adminClient
          .from('schools')
          .update({ data: nextData, updated_at: new Date().toISOString() })
          .eq('id', schoolId);
      }

      const freshCreds = await resolvePaymentGatewayCredentials({
        context: 'school_fees',
        schoolId,
        adminClient: ctx.adminClient,
      });
      return res.json({ ok: true, status: buildMaskedGatewayStatus(freshCreds) });
    } catch (err) {
      if (err instanceof GatewaySchemaMissingError) {
        return res.status(503).json({ code: 'GATEWAY_SCHEMA_NOT_READY', error: err.message });
      }
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save school payment credentials.' });
    }
  });

  // School Administrator ONLY: Test authentication on school's own fee collection gateway
  app.post('/api/schools/:schoolId/payment-settings/test', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    const { gateway } = req.body as { gateway?: 'paystack' | 'hubtel' | 'mtnMomo' };
    if (!schoolId || (gateway !== 'paystack' && gateway !== 'hubtel' && gateway !== 'mtnMomo')) {
      return res.status(400).json({ error: 'schoolId and valid gateway (paystack | hubtel | mtnMomo) are required.' });
    }

    const allowed = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!allowed) {
      return res.status(403).json({ error: 'Only an active School Administrator may test school gateway credentials.' });
    }

    try {
      const creds = await resolvePaymentGatewayCredentials({
        context: 'school_fees',
        schoolId,
        adminClient: ctx.adminClient,
      });
      const result = await probePaymentGatewayAuth(gateway, creds);
      return res.status(result.status).json({
        configured: result.configured,
        ok: result.ok,
        gateway,
        message: result.message,
      });
    } catch (err) {
      return res.status(502).json({
        configured: true,
        ok: false,
        error: err instanceof Error ? err.message : 'Gateway auth probe failed.',
      });
    }
  });

  // School Administrator ONLY: Save SMS Sender ID & settings AND automatically register Sender ID on Arkesel in the background
  app.post('/api/schools/:schoolId/sms-settings', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = String(req.params.schoolId || '').trim();
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required.' });

    const allowed = await verifySchoolAdminAccess(ctx.adminClient, schoolId, ctx.user.id, ctx.isPlatformAdmin);
    if (!allowed) {
      return res.status(403).json({ error: 'Only an active School Administrator may configure school SMS Sender settings.' });
    }

    const { smsSenderId, smsEnabled, smsNotificationTargets } = (req.body || {}) as {
      smsSenderId?: string;
      smsEnabled?: boolean;
      smsNotificationTargets?: string[];
    };

    const cleanSender = sanitizeSenderId(smsSenderId);
    if (!cleanSender || cleanSender.replace(/\s+/g, '').length < 3) {
      return res.status(400).json({ error: 'Sender ID must be 3 to 11 alphanumeric characters.' });
    }

    try {
      const { data: sch } = await ctx.adminClient.from('schools').select('id, name, data').eq('id', schoolId).maybeSingle();
      if (!sch) return res.status(404).json({ error: 'School not found.' });

      const prevData = (sch.data && typeof sch.data === 'object' ? sch.data : {}) as Record<string, unknown>;
      const senderChanged = sanitizeSenderId(String(prevData.smsSenderId || '')) !== cleanSender;
      const nowIso = new Date().toISOString();

      const updatedData: Record<string, unknown> = {
        ...prevData,
        smsSenderId: cleanSender,
        ...(typeof smsEnabled === 'boolean' ? { smsEnabled } : {}),
        ...(Array.isArray(smsNotificationTargets) ? { smsNotificationTargets } : {}),
        ...(senderChanged ? { smsSenderStatus: 'not_registered', smsSenderApprovalAck: false } : {}),
        updatedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('schools')
        .update({ data: updatedData, updated_at: nowIso })
        .eq('id', schoolId);
      if (updErr) throw updErr;

      const syncRes = await syncAndAutoRegisterSchoolSenderId({
        adminClient: ctx.adminClient,
        schoolId,
        senderId: cleanSender,
        schoolName: String(sch.name),
        baseOrigin: getSafeOrigin(req),
        autoRegister: true,
      });

      const { data: freshRow } = await ctx.adminClient.from('schools').select('*').eq('id', schoolId).maybeSingle();
      return res.json({
        ok: true,
        school: freshRow ? mapSchoolRowToModel(freshRow as Record<string, unknown>) : undefined,
        senderSync: syncRes,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save school SMS settings.' });
    }
  });

  // Scoped Parent / Student Ward Context (strictly enforces member.linkedStudentIds for Parent/Student roles)
  app.get('/api/parent/ward-context', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId.trim() : '';
    if (!schoolId) {
      return res.status(400).json({ error: 'schoolId is required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Access denied for this school tenant.' });
    }

    const isAdminPreview = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );

    const requestedIds =
      typeof req.query.studentIds === 'string'
        ? req.query.studentIds
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
        : [];

    // Strict ward boundary: Parents & Students can ONLY inspect their own linkedStudentIds
    let scopedStudentIds = isAdminPreview
      ? requestedIds
      : (memberAccess.linkedStudentIds || []).filter(Boolean);

    try {
      const { data: studentRows, error: stuErr } = await ctx.adminClient
        .from('students')
        .select('id, data')
        .eq('school_id', schoolId);
      if (stuErr) throw stuErr;

      const allStudents = (studentRows || []).map((r) => ({
        id: String(r.id),
        data: (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>,
      }));

      if (isAdminPreview && scopedStudentIds.length === 0) {
        scopedStudentIds = allStudents.map((s) => s.id);
      }

      const allowedStudentSet = new Set(scopedStudentIds);
      const wardRows = allStudents.filter((s) => allowedStudentSet.has(s.id));
      const wardClassIds = new Set(
        wardRows.map((s) => String(s.data.classId || '')).filter(Boolean)
      );

      const [
        classesRes,
        subjectsRes,
        timetablesRes,
        employeesRes,
        welfareRes,
        booksRes,
        issuesRes,
        vehiclesRes,
        boardingRes,
      ] = await Promise.all([
        ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('subjects').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('timetables').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('employees').select('id, data, email').eq('school_id', schoolId),
        ctx.adminClient.from('welfare_records').select('id, school_id, data, created_at').eq('school_id', schoolId),
        ctx.adminClient.from('library_books').select('id, school_id, data, created_at').eq('school_id', schoolId),
        ctx.adminClient.from('book_issues').select('id, school_id, data, created_at').eq('school_id', schoolId),
        ctx.adminClient.from('vehicles').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('boarding_houses').select('id, data').eq('school_id', schoolId),
      ]);

      const homeroomTeacherMap = new Map<string, string[]>();
      (classesRes.data || []).forEach((cRow) => {
        const cid = String(cRow.id);
        if (!wardClassIds.has(cid)) return;
        const cData = (cRow.data && typeof cRow.data === 'object' ? cRow.data : {}) as Record<string, unknown>;
        const ids = new Set<string>(
          Array.isArray(cData.classTeacherIds)
            ? (cData.classTeacherIds as unknown[]).map(String)
            : []
        );
        if (cData.classTeacherId) ids.add(String(cData.classTeacherId));
        ids.forEach((tid) => {
          const list = homeroomTeacherMap.get(tid) || [];
          list.push(cid);
          homeroomTeacherMap.set(tid, list);
        });
      });

      const timetableTeacherIds = new Set<string>();
      (timetablesRes.data || []).forEach((tRow) => {
        const tData = (tRow.data && typeof tRow.data === 'object' ? tRow.data : {}) as Record<string, unknown>;
        if (wardClassIds.has(String(tData.classId || '')) && tData.teacherId) {
          timetableTeacherIds.add(String(tData.teacherId));
        }
      });

      const wardSubjectTeacherIds = new Set<string>();
      const wardSubjectIds = new Set<string>();
      (subjectsRes.data || []).forEach((sRow) => {
        const sData = (sRow.data && typeof sRow.data === 'object' ? sRow.data : {}) as Record<string, unknown>;
        const sClasses = Array.isArray(sData.classIds) ? (sData.classIds as unknown[]).map(String) : [];
        if (sClasses.length === 0 || sClasses.some((cid) => wardClassIds.has(cid))) {
          wardSubjectIds.add(String(sRow.id));
          if (sData.teacherId) wardSubjectTeacherIds.add(String(sData.teacherId));
          if (Array.isArray(sData.teacherIds)) {
            (sData.teacherIds as unknown[]).forEach((tid) => wardSubjectTeacherIds.add(String(tid)));
          }
        }
      });

      // Strictly return ONLY sanitized directory info for ward's teachers (no salary/bank/SSNIT)
      const wardTeachers = (employeesRes.data || [])
        .map((eRow) => {
          const eData = (eRow.data && typeof eRow.data === 'object' ? eRow.data : {}) as Record<string, unknown>;
          const id = String(eRow.id);
          const assignedClassIds = Array.isArray(eData.assignedClassIds)
            ? (eData.assignedClassIds as unknown[]).map(String)
            : [];
          const subjectIds = Array.isArray(eData.subjectIds)
            ? (eData.subjectIds as unknown[]).map(String)
            : [];
          const isHomeroomClassIds = homeroomTeacherMap.get(id) || [];
          const teachesWardClass =
            isHomeroomClassIds.length > 0 ||
            assignedClassIds.some((cid) => wardClassIds.has(cid)) ||
            timetableTeacherIds.has(id) ||
            wardSubjectTeacherIds.has(id) ||
            subjectIds.some((sid) => wardSubjectIds.has(sid));

          if (!teachesWardClass || eData.status === 'terminated') return null;
          return {
            id,
            fullName: String(eData.fullName || ''),
            roleTitle: String(eData.roleTitle || 'Teacher'),
            department: String(eData.department || 'Academics'),
            email: String(eData.email || eRow.email || ''),
            phone: String(eData.phone || ''),
            photoUrl: eData.photoUrl ? String(eData.photoUrl) : undefined,
            assignedClassIds,
            subjectIds,
            isHomeroomClassIds,
          };
        })
        .filter((v): v is NonNullable<typeof v> => Boolean(v));

      const mapSimpleRow = (row: Record<string, unknown>) => {
        const extra = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
        return {
          ...extra,
          id: String(row.id),
          schoolId: String(row.school_id || schoolId),
          createdAt: row.created_at ? String(row.created_at) : String(extra.createdAt || ''),
        };
      };

      const wardWelfare = (welfareRes.data || [])
        .map((r) => mapSimpleRow(r as Record<string, unknown>))
        .filter((w) => allowedStudentSet.has(String((w as Record<string, unknown>).studentId || '')));

      const libraryBooks = (booksRes.data || []).map((r) => mapSimpleRow(r as Record<string, unknown>));

      const wardBookIssues = (issuesRes.data || [])
        .map((r) => mapSimpleRow(r as Record<string, unknown>))
        .filter((b) => allowedStudentSet.has(String((b as Record<string, unknown>).studentId || '')));

      const wardTransport = (vehiclesRes.data || [])
        .map((vRow) => {
          const vData = (vRow.data && typeof vRow.data === 'object' ? vRow.data : {}) as Record<string, unknown>;
          const assigned = Array.isArray(vData.assignedStudentIds)
            ? (vData.assignedStudentIds as unknown[]).map(String).filter((sid) => allowedStudentSet.has(sid))
            : [];
          if (assigned.length === 0) return null;
          return {
            id: String(vRow.id),
            routeName: String(vData.routeName || ''),
            driverName: String(vData.driverName || ''),
            driverPhone: String(vData.driverPhone || ''),
            registrationNumber: String(vData.registrationNumber || ''),
            model: String(vData.model || ''),
            termFee: Number(vData.termFee || 0),
            studentIds: assigned,
          };
        })
        .filter((v): v is NonNullable<typeof v> => Boolean(v));

      const wardBoarding = (boardingRes.data || [])
        .map((bRow) => {
          const bData = (bRow.data && typeof bRow.data === 'object' ? bRow.data : {}) as Record<string, unknown>;
          const assigned = Array.isArray(bData.assignedStudentIds)
            ? (bData.assignedStudentIds as unknown[]).map(String).filter((sid) => allowedStudentSet.has(sid))
            : [];
          if (assigned.length === 0) return null;
          return {
            id: String(bRow.id),
            name: String(bData.name || ''),
            gender: (String(bData.gender || 'Mixed') as 'Male' | 'Female' | 'Mixed'),
            houseMasterName: String(bData.houseMasterName || ''),
            termBoardingFee: Number(bData.termBoardingFee || 0),
            studentIds: assigned,
          };
        })
        .filter((v): v is NonNullable<typeof v> => Boolean(v));

      return res.json({
        wardTeachers,
        wardWelfare,
        libraryBooks,
        wardBookIssues,
        wardTransport,
        wardBoarding,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load scoped parent ward context.',
      });
    }
  });

  // Scoped Teacher Inbox: returns parent messages addressed to this teacher or students in their assigned classes
  app.get('/api/teacher/messages', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId.trim() : '';
    const requestedTeacherId = typeof req.query.teacherId === 'string' ? req.query.teacherId.trim() : '';
    if (!schoolId) {
      return res.status(400).json({ error: 'schoolId is required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Access denied for this school tenant.' });
    }

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    const isTeacherUser = ['Teacher', 'Class Teacher'].includes(memberAccess.role || '');
    if (!isAdminUser && !isTeacherUser) {
      return res.status(403).json({ error: 'Teacher or Administrator access required.' });
    }

    try {
      const [empRes, clsRes, subRes, ttRes, stuRes, compRes] = await Promise.all([
        ctx.adminClient.from('employees').select('id, email, data').eq('school_id', schoolId),
        ctx.adminClient.from('classes').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('subjects').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('timetables').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('students').select('id, data').eq('school_id', schoolId),
        ctx.adminClient.from('complaints').select('id, school_id, data, submitted_by_uid, created_at').eq('school_id', schoolId),
      ]);

      const employees = (empRes.data || []).map((r) => ({
        id: String(r.id),
        email: String(r.email || (r.data as Record<string, unknown>)?.email || ''),
        data: (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>,
      }));

      let activeEmployee = employees.find((e) => memberAccess.employeeId && e.id === memberAccess.employeeId);
      if (!activeEmployee && ctx.user.email) {
        const lowerEmail = ctx.user.email.toLowerCase();
        activeEmployee = employees.find((e) => e.email.toLowerCase() === lowerEmail);
      }
      if (isAdminUser && requestedTeacherId) {
        activeEmployee = employees.find((e) => e.id === requestedTeacherId) || activeEmployee;
      }

      const teacherId = activeEmployee?.id || '';
      const assignedClassIds = new Set<string>(
        Array.isArray(activeEmployee?.data.assignedClassIds)
          ? (activeEmployee.data.assignedClassIds as unknown[]).map(String)
          : []
      );

      (clsRes.data || []).forEach((c) => {
        const cData = (c.data && typeof c.data === 'object' ? c.data : {}) as Record<string, unknown>;
        if (
          cData.classTeacherId === teacherId ||
          (Array.isArray(cData.classTeacherIds) && (cData.classTeacherIds as unknown[]).map(String).includes(teacherId))
        ) {
          assignedClassIds.add(String(c.id));
        }
      });
      (ttRes.data || []).forEach((t) => {
        const tData = (t.data && typeof t.data === 'object' ? t.data : {}) as Record<string, unknown>;
        if (tData.teacherId === teacherId && tData.classId) {
          assignedClassIds.add(String(tData.classId));
        }
      });
      (subRes.data || []).forEach((s) => {
        const sData = (s.data && typeof s.data === 'object' ? s.data : {}) as Record<string, unknown>;
        const empSubs = Array.isArray(activeEmployee?.data.subjectIds)
          ? (activeEmployee.data.subjectIds as unknown[]).map(String)
          : [];
        const teachesSub =
          sData.teacherId === teacherId ||
          (Array.isArray(sData.teacherIds) && (sData.teacherIds as unknown[]).map(String).includes(teacherId)) ||
          empSubs.includes(String(s.id));
        if (teachesSub && Array.isArray(sData.classIds)) {
          (sData.classIds as unknown[]).forEach((cid) => assignedClassIds.add(String(cid)));
        }
      });

      const assignedStudentIds = new Set<string>();
      (stuRes.data || []).forEach((st) => {
        const stData = (st.data && typeof st.data === 'object' ? st.data : {}) as Record<string, unknown>;
        if (assignedClassIds.has(String(stData.classId || ''))) {
          assignedStudentIds.add(String(st.id));
        }
      });

      const messages = (compRes.data || [])
        .map((row) => {
          const extra = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
          return {
            ...extra,
            id: String(row.id),
            schoolId: String(row.school_id || schoolId),
            submittedByUid: String(row.submitted_by_uid || extra.submittedByUid || ''),
            createdAt: row.created_at ? String(row.created_at) : String(extra.createdAt || ''),
          } as Record<string, unknown>;
        })
        .filter((msg) => {
          const recType = String(msg.recipientType || 'admin');
          const targetId = String(msg.targetTeacherId || '');
          const stuId = String(msg.studentId || '');
          if (recType === 'teacher' && teacherId && targetId === teacherId) return true;
          if (recType === 'teacher' && !targetId && assignedStudentIds.has(stuId)) return true;
          return false;
        })
        .sort((a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime());

      return res.json({ messages });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load teacher parent messages.',
      });
    }
  });

  // Scoped Teacher Reply to a Parent Message
  app.post('/api/teacher/messages/reply', async (req, res) => {
    const ctx = await authenticateBearer(req, res);
    if (!ctx) return;

    const { schoolId, messageId, reply, status } = (req.body || {}) as {
      schoolId?: string;
      messageId?: string;
      reply?: string;
      status?: 'open' | 'in_review' | 'resolved';
    };

    if (!schoolId || !messageId || !reply?.trim()) {
      return res.status(400).json({ error: 'schoolId, messageId, and reply are required.' });
    }

    const memberAccess = await verifySchoolMemberAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    if (!memberAccess.allowed) {
      return res.status(403).json({ error: 'Access denied for this school tenant.' });
    }

    const isAdminUser = await verifySchoolAdminAccess(
      ctx.adminClient,
      schoolId,
      ctx.user.id,
      ctx.isPlatformAdmin
    );
    const isTeacherUser = ['Teacher', 'Class Teacher'].includes(memberAccess.role || '');
    if (!isAdminUser && !isTeacherUser) {
      return res.status(403).json({ error: 'Teacher or Administrator access required.' });
    }

    try {
      const { data: row, error: fetchErr } = await ctx.adminClient
        .from('complaints')
        .select('id, data')
        .eq('id', messageId)
        .eq('school_id', schoolId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) return res.status(404).json({ error: 'Message not found.' });

      const prevData = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, unknown>;
      if (!isAdminUser) {
        if (String(prevData.recipientType || 'admin') !== 'teacher') {
          return res.status(403).json({ error: 'Only messages addressed to teachers can be answered here.' });
        }
        const targetId = String(prevData.targetTeacherId || '');
        if (targetId && memberAccess.employeeId && targetId !== memberAccess.employeeId) {
          return res.status(403).json({ error: 'This message is addressed to another teacher.' });
        }
      }

      let responderName = ctx.user.email || 'Class Teacher';
      if (memberAccess.employeeId) {
        const { data: empRow } = await ctx.adminClient
          .from('employees')
          .select('data')
          .eq('id', memberAccess.employeeId)
          .eq('school_id', schoolId)
          .maybeSingle();
        const empData = (empRow?.data && typeof empRow.data === 'object' ? empRow.data : {}) as Record<string, unknown>;
        if (empData.fullName) responderName = String(empData.fullName);
      }

      const nextStatus = status === 'open' || status === 'in_review' || status === 'resolved' ? status : 'resolved';
      const nowIso = new Date().toISOString();
      const merged = {
        ...prevData,
        status: nextStatus,
        adminReply: reply.trim(),
        replyByName: responderName,
        replyByRole: isAdminUser && !isTeacherUser ? 'School Administrator' : 'Teacher',
        resolvedByEmail: ctx.user.email || '',
        resolvedAt: nowIso,
      };

      const { error: updErr } = await ctx.adminClient
        .from('complaints')
        .update({ data: merged, updated_at: nowIso })
        .eq('id', messageId)
        .eq('school_id', schoolId);
      if (updErr) throw updErr;

      return res.json({ ok: true, message: merged });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save teacher reply.',
      });
    }
  });
}
